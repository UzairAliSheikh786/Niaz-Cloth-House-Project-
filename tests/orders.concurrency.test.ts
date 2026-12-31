import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createNchApp } from '../server/app.ts';

describe('Concurrency, Idempotency, Webhooks, PO Receiving & Refund Integrity Tests', () => {
  const tmpFile = path.join(
    os.tmpdir(),
    `nch-orders-test-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.json`
  );
  let baseUrl = '';
  let server: http.Server;
  let storeRef: ReturnType<typeof createNchApp>['store'];
  let adminBearer = '';

  beforeAll(async () => {
    delete process.env.ADMIN_USERNAME;
    delete process.env.ADMIN_PASSWORD;
    process.env.ADMIN_SESSION_SECRET = 'test-orders-secret-32-chars-minimum!';
    process.env.EASYPAISA_WEBHOOK_SECRET = 'ep_whsec_test_niaz_1970_secret';

    const { app, store } = createNchApp({
      dataFilePath: tmpFile,
      disableRateLimits: true,
    });
    storeRef = store;
    server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address() as { port: number };
    baseUrl = `http://127.0.0.1:${addr.port}`;

    const setupRes = await fetch(`${baseUrl}/api/admin/setup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'opsadmin',
        password: 'OpsPassword#1970',
        fullName: 'Ops Admin',
      }),
    });
    const setupJson = await setupRes.json();
    adminBearer = setupJson.token;
  });

  afterAll(async () => {
    delete process.env.EASYPAISA_WEBHOOK_SECRET;
    await new Promise<void>((resolve) => server.close(() => resolve()));
    if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
  });

  it('prevents concurrent overselling under Promise.all race condition', async () => {
    const product = storeRef.getSnapshot().products[1];
    // Force stock to exactly 2 suits via admin adjust
    const currentStock = product.stockQuantity ?? 10;
    await fetch(`${baseUrl}/api/inventory/adjust`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminBearer}`,
      },
      body: JSON.stringify({
        productId: product.id,
        delta: 2 - currentStock,
        note: 'Set stock to 2 for oversell test',
      }),
    });

    const payload = (name: string) => ({
      customer: {
        fullName: name,
        phone: '0300-4455667',
        address: 'House 8, Chaklala',
        city: 'Rawalpindi',
      },
      items: [{ productId: product.id, quantity: 2 }],
      paymentMethod: 'Cash on Delivery',
    });

    const [r1, r2] = await Promise.all([
      fetch(`${baseUrl}/api/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload('Race Patron 1')),
      }),
      fetch(`${baseUrl}/api/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload('Race Patron 2')),
      }),
    ]);

    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([201, 409]);

    const updatedProd = storeRef.getSnapshot().products.find((p) => p.id === product.id);
    expect(updatedProd?.stockQuantity).toBe(0);
    expect(updatedProd?.inStock).toBe(false);
  });

  it('replays duplicate order submission with same idempotencyKey without deducting stock twice', async () => {
    const product = storeRef.getSnapshot().products[2];
    const startStock = product.stockQuantity ?? 10;
    const idemKey = `idem-${Date.now()}`;
    const body = JSON.stringify({
      customer: {
        fullName: 'Idempotent Customer',
        phone: '0312-9876543',
        address: 'Sector F-10/3',
        city: 'Islamabad',
      },
      items: [{ productId: product.id, quantity: 1 }],
      paymentMethod: 'Cash on Delivery',
      idempotencyKey: idemKey,
    });

    const first = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
    });
    expect(first.status).toBe(201);
    const firstJson = await first.json();

    const replay = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
    });
    expect(replay.status).toBe(200);
    const replayJson = await replay.json();
    expect(replayJson.idempotentReplay).toBe(true);
    expect(replayJson.order.id).toBe(firstJson.order.id);

    const afterProd = storeRef.getSnapshot().products.find((p) => p.id === product.id);
    expect(afterProd?.stockQuantity).toBe(startStock - 1);
  });

  it('rejects legacy PayFast webhooks, verifies Easypaisa webhook signatures, and enforces refund caps', async () => {
    const product = storeRef.getSnapshot().products[3];
    const orderRes = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customer: {
          fullName: 'Wallet Buyer',
          phone: '0333-1112233',
          address: 'Gulberg III',
          city: 'Lahore',
        },
        items: [{ productId: product.id, quantity: 1 }],
        paymentMethod: 'EasyPaisa',
        paymentDetails: {
          senderNumber: '03331112233',
          transactionId: 'EP-TID-88991',
        },
      }),
    });
    expect(orderRes.status).toBe(201);
    const { order } = await orderRes.json();

    const webhookBody = JSON.stringify({
      orderId: order.id,
      transactionStatus: 'PAID',
      transactionId: 'EP-TXN-88991',
      amountPkr: order.total,
    });

    // Legacy PayFast provider is disabled -> 400
    const payfastRes = await fetch(`${baseUrl}/api/payments/webhook/payfast`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: webhookBody,
    });
    expect(payfastRes.status).toBe(400);

    // Bad HMAC signature on Easypaisa webhook -> 401
    const badSigRes = await fetch(`${baseUrl}/api/payments/webhook/easypaisa`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-easypaisa-signature': 'deadbeef1234',
      },
      body: webhookBody,
    });
    expect(badSigRes.status).toBe(401);

    // Reconcile the ledger transaction so we can verify refund caps
    const ledgerRes = await fetch(`${baseUrl}/api/payments/ledger`, {
      headers: { Authorization: `Bearer ${adminBearer}` },
    });
    const ledgerJson = await ledgerRes.json();
    const tx = ledgerJson.transactions.find((t: { orderId: string }) => t.orderId === order.id);
    expect(tx).toBeTruthy();

    const recRes = await fetch(`${baseUrl}/api/payments/reconcile`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminBearer}`,
      },
      body: JSON.stringify({
        transactionId: tx.id,
        status: 'Settled',
        externalReference: 'EP-TID-88991',
        verifiedAmountReceivedPkr: tx.amountPkr,
      }),
    });
    expect(recRes.status).toBe(200);

    // Refund exceeding order total must fail with 400
    const badRefund = await fetch(`${baseUrl}/api/payments/refunds`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminBearer}`,
      },
      body: JSON.stringify({
        orderId: order.id,
        amountPkr: order.total + 500,
        reason: 'Over-refund attempt',
      }),
    });
    expect(badRefund.status).toBe(400);

    // Valid partial refund succeeds
    const okRefund = await fetch(`${baseUrl}/api/payments/refunds`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminBearer}`,
      },
      body: JSON.stringify({
        orderId: order.id,
        amountPkr: 500,
        reason: 'Shipping adjustment',
      }),
    });
    expect(okRefund.status).toBe(201);
  });

  it('creates and receives supplier Purchase Orders to increment inventory stock', async () => {
    const product = storeRef.getSnapshot().products[4];
    const beforeStock = product.stockQuantity ?? 0;

    const supRes = await fetch(`${baseUrl}/api/inventory/suppliers`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminBearer}`,
      },
      body: JSON.stringify({
        name: 'Faisalabad Weaving Mills',
        city: 'Faisalabad',
        phone: '0300-7778899',
        specialty: 'Pure Boski & Karandi',
      }),
    });
    expect(supRes.status).toBe(201);
    const { supplier } = await supRes.json();

    const poRes = await fetch(`${baseUrl}/api/inventory/purchase-orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminBearer}`,
      },
      body: JSON.stringify({
        supplierId: supplier.id,
        supplierName: supplier.name,
        items: [{ productId: product.id, quantity: 5, unitCostPkr: 3500 }],
      }),
    });
    expect(poRes.status).toBe(201);
    const { purchaseOrder } = await poRes.json();

    const recvRes = await fetch(
      `${baseUrl}/api/inventory/purchase-orders/${encodeURIComponent(purchaseOrder.id)}/receive`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminBearer}`,
        },
      }
    );
    expect(recvRes.status).toBe(200);

    const afterProd = storeRef.getSnapshot().products.find((p) => p.id === product.id);
    expect(afterProd?.stockQuantity).toBe(beforeStock + 5);
  });
});
