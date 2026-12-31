import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createNchApp } from '../server/app.ts';
import { buildJazzCashSecureHash } from '../server/services/payments/jazzcash.ts';
import { pkrToPaisasString } from '../server/services/payments/types.ts';

describe('Checkout Payment Options, Configurable 3%/5% Advance Discount & Receipt Suite', () => {
  const tmpFile = path.join(
    os.tmpdir(),
    `nch-checkout-disc-test-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.json`
  );
  const originalFetch = globalThis.fetch;
  let baseUrl = '';
  let server: http.Server;
  let storeRef: ReturnType<typeof createNchApp>['store'];
  let adminBearer = '';

  const EP_WEBHOOK_SECRET = 'ep_disc_test_secret_1970';
  const JC_SALT = 'jc_disc_test_salt_1970';

  function installExternalFetchMock(
    handler: (url: string, init?: RequestInit) => Response | Promise<Response>
  ) {
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (urlStr.startsWith('http://127.0.0.1:')) {
        return originalFetch(input, init);
      }
      return handler(urlStr, init);
    }) as typeof fetch;
  }

  beforeAll(async () => {
    delete process.env.ADMIN_USERNAME;
    delete process.env.ADMIN_PASSWORD;
    delete process.env.SMS_PROVIDER;
    delete process.env.SMS_API_KEY;
    delete process.env.SMS_SENDER_ID;

    process.env.ADMIN_SESSION_SECRET = 'test-checkout-disc-secret-32-chars-ok!';
    process.env.EASYPAISA_ENV = 'sandbox';
    process.env.EASYPAISA_STORE_ID = '54321';
    process.env.EASYPAISA_USERNAME = 'nch_disc_ep';
    process.env.EASYPAISA_PASSWORD = 'nch_disc_ep_pass';
    process.env.EASYPAISA_WEBHOOK_SECRET = EP_WEBHOOK_SECRET;

    process.env.JAZZCASH_ENV = 'sandbox';
    process.env.JAZZCASH_MERCHANT_ID = 'MC54321';
    process.env.JAZZCASH_PASSWORD = 'jc_disc_password';
    process.env.JAZZCASH_INTEGRITY_SALT = JC_SALT;

    const { app, store } = createNchApp({
      dataFilePath: tmpFile,
      disableRateLimits: true,
    });
    storeRef = store;
    server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address() as { port: number };
    baseUrl = `http://127.0.0.1:${addr.port}`;

    const setupRes = await originalFetch(`${baseUrl}/api/admin/setup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'discadmin',
        password: 'DiscPassword#1970',
        fullName: 'Discount Admin',
      }),
    });
    const setupJson = await setupRes.json();
    adminBearer = setupJson.token;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    globalThis.fetch = originalFetch;
    delete process.env.EASYPAISA_STORE_ID;
    delete process.env.EASYPAISA_USERNAME;
    delete process.env.EASYPAISA_PASSWORD;
    delete process.env.EASYPAISA_WEBHOOK_SECRET;
    delete process.env.JAZZCASH_MERCHANT_ID;
    delete process.env.JAZZCASH_PASSWORD;
    delete process.env.JAZZCASH_INTEGRITY_SALT;
    await new Promise<void>((resolve) => server.close(() => resolve()));
    if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
  });

  it('Scenarios 1 & 2: creates COD order with Unpaid status, Pending order status, 0 discount, and honest not_configured SMS log', async () => {
    const product = storeRef.getSnapshot().products[0];
    const shippingFee = product.price >= 5000 ? 0 : 250;

    const res = await originalFetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        paymentMethod: 'Cash on Delivery',
        customer: {
          fullName: 'Zainab Bibi',
          phone: '0301-5551234',
          address: 'Street 7, Satellite Town',
          city: 'Rawalpindi',
        },
        items: [{ productId: product.id, quantity: 1, selectedColor: product.color }],
      }),
    });

    expect(res.status).toBe(201);
    const json = await res.json();
    const order = json.order;
    expect(order.paymentMethod).toBe('Cash on Delivery');
    expect(order.status).toBe('Pending');
    expect(order.paymentDetails.paymentStatus).toBe('COD (Pending Collection)');
    expect(order.advanceDiscountPercent).toBe(0);
    expect(order.advanceDiscountAmount).toBe(0);
    expect(order.total).toBe(product.price + shippingFee);

    // Wait briefly for non-blocking COD SMS log write
    await new Promise((r) => setTimeout(r, 50));
    const smsLog = storeRef.getSnapshot().smsLogs.find((l) => l.orderId === order.id);
    expect(smsLog).toBeDefined();
    expect(smsLog?.eventType).toBe('order_confirmed_cod');
    expect(smsLog?.status).toBe('not_configured');

    // Admin can manually mark COD cash collected and audit event is recorded
    const tx = storeRef.getSnapshot().paymentTransactions.find((t) => t.orderId === order.id)!;
    const reconRes = await originalFetch(`${baseUrl}/api/payments/reconcile`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminBearer}`,
      },
      body: JSON.stringify({ transactionId: tx.id, status: 'Settled' }),
    });
    expect(reconRes.status).toBe(200);
    const updatedOrder = storeRef.getSnapshot().orders.find((o) => o.id === order.id)!;
    expect(updatedOrder.paymentDetails?.paymentStatus).toBe('Paid');
    expect(updatedOrder.auditEvents?.some((ev) => ev.action.includes('Payment status updated'))).toBe(true);
  });

  it('Scenarios 3, 4 & 11: enforces Option B (0% discount on manual wallet TID transfers, Bank Transfer & COD), requires verifiedAmountReceivedPkr, handles underpayment/overpayment, prevents rate-change mutation, and applies 3% on API-initiated orders', async () => {
    const product = storeRef.getSnapshot().products[0];
    const subtotal = product.price;
    const shippingFee = subtotal >= 5000 ? 0 : 250;
    const expectedFullTotal = subtotal + shippingFee;
    const expectedDisc3 = Math.round(subtotal * 0.03);
    const expectedTotal3 = subtotal - expectedDisc3 + shippingFee;

    // 1. Manual Easypaisa order WITH customer-submitted TID & tampered totals -> 0% discount, immutable snapshot
    const manualEpRes = await originalFetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        paymentMethod: 'EasyPaisa',
        paymentDetails: { transactionId: 'TID-FAKE-999', senderNumber: '0345-7778899' },
        isApiGatewayInitiation: true, // client spoof attempt ignored
        subtotal: 1,
        discountTotal: 99999,
        advanceDiscountPercent: 90,
        advanceDiscountAmount: 99999,
        total: 1,
        customer: {
          fullName: 'Bilal Ahmed',
          phone: '0345-7778899',
          address: 'Commercial Market',
          city: 'Rawalpindi',
        },
        items: [{ productId: product.id, quantity: 1 }],
      }),
    });
    expect(manualEpRes.status).toBe(201);
    const manualEpOrder = (await manualEpRes.json()).order;
    expect(manualEpOrder.subtotal).toBe(subtotal);
    expect(manualEpOrder.paymentDetails.paymentStatus).toBe('Pending Verification');
    expect(manualEpOrder.advanceDiscountPercent).toBe(0);
    expect(manualEpOrder.advanceDiscountAmount).toBe(0);
    expect(manualEpOrder.advanceDiscountRateSnapshot).toBe(0);
    expect(manualEpOrder.shipping).toBe(shippingFee);
    expect(manualEpOrder.total).toBe(expectedFullTotal);
    expect(manualEpOrder.expectedAmountPkr).toBe(expectedFullTotal);
    expect(manualEpOrder.verifiedAmountReceivedPkr).toBe(0);
    expect(manualEpOrder.balanceDuePkr).toBe(expectedFullTotal);

    const manualEpTx = storeRef
      .getSnapshot()
      .paymentTransactions.find((t) => t.orderId === manualEpOrder.id)!;

    // 2. Settling manual wallet transfer without verifiedAmountReceivedPkr -> 400 VERIFIED_AMOUNT_REQUIRED
    const missingAmtRes = await originalFetch(`${baseUrl}/api/payments/reconcile`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminBearer}` },
      body: JSON.stringify({
        transactionId: manualEpTx.id,
        status: 'Settled',
        externalReference: 'EP-BANK-VERIFIED-1',
      }),
    });
    expect(missingAmtRes.status).toBe(400);
    expect((await missingAmtRes.json()).code).toBe('VERIFIED_AMOUNT_REQUIRED');

    // 3. Underpayment does NOT mark Paid and records exact balance due
    const underpaidAmt = Math.max(100, expectedFullTotal - 500);
    const underRes = await originalFetch(`${baseUrl}/api/payments/reconcile`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminBearer}` },
      body: JSON.stringify({
        transactionId: manualEpTx.id,
        status: 'Settled',
        externalReference: 'EP-PARTIAL-1',
        verifiedAmountReceivedPkr: underpaidAmt,
      }),
    });
    expect(underRes.status).toBe(200);
    const underJson = await underRes.json();
    expect(underJson.orderPaymentStatus).toBe('Partially Paid');
    expect(underJson.transaction.status).toBe('Partially Paid');
    expect(underJson.transaction.verifiedAmountReceivedPkr).toBe(underpaidAmt);
    expect(underJson.transaction.balanceDuePkr).toBe(expectedFullTotal - underpaidAmt);
    const underOrder = storeRef.getSnapshot().orders.find((o) => o.id === manualEpOrder.id)!;
    expect(underOrder.paymentDetails?.paymentStatus).toBe('Partially Paid');
    expect(underOrder.total).toBe(expectedFullTotal);
    expect(underOrder.advanceDiscountAmount).toBe(0);

    // 4. Overpayment preserves original total, records excess explicitly, and flags for admin review
    const overpaidAmt = expectedFullTotal + 300;
    const overRes = await originalFetch(`${baseUrl}/api/payments/reconcile`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminBearer}` },
      body: JSON.stringify({
        transactionId: manualEpTx.id,
        status: 'Settled',
        externalReference: 'EP-OVERPAID-1',
        verifiedAmountReceivedPkr: overpaidAmt,
      }),
    });
    expect(overRes.status).toBe(200);
    const overJson = await overRes.json();
    expect(overJson.orderPaymentStatus).toBe('Overpaid');
    expect(overJson.transaction.overpaymentFlag).toBe(true);
    expect(overJson.transaction.overpaymentPkr).toBe(300);
    expect(overJson.transaction.verifiedAmountReceivedPkr).toBe(overpaidAmt);
    expect(overJson.transaction.amountPkr).toBe(expectedFullTotal);
    const overOrder = storeRef.getSnapshot().orders.find((o) => o.id === manualEpOrder.id)!;
    expect(overOrder.total).toBe(expectedFullTotal);
    expect(overOrder.advanceDiscountAmount).toBe(0);

    // 5. Exact verified amount settles cleanly with 0% discount and immutable order.total & tx.amountPkr
    const settleRes1 = await originalFetch(`${baseUrl}/api/payments/reconcile`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminBearer}` },
      body: JSON.stringify({
        transactionId: manualEpTx.id,
        status: 'Settled',
        externalReference: 'EP-BANK-VERIFIED-1',
        verifiedAmountReceivedPkr: expectedFullTotal,
      }),
    });
    expect(settleRes1.status).toBe(200);
    const settledEp = storeRef.getSnapshot().orders.find((o) => o.id === manualEpOrder.id)!;
    expect(settledEp.paymentDetails?.paymentStatus).toBe('Paid');
    expect(settledEp.advanceDiscountPercent).toBe(0);
    expect(settledEp.advanceDiscountAmount).toBe(0);
    expect(settledEp.total).toBe(expectedFullTotal);
    expect(settledEp.verifiedAmountReceivedPkr).toBe(expectedFullTotal);
    expect(settledEp.balanceDuePkr).toBe(0);
    expect(settledEp.overpaymentPkr).toBe(0);
    const settledEpTx = storeRef.getSnapshot().paymentTransactions.find((t) => t.id === manualEpTx.id)!;
    expect(settledEpTx.amountPkr).toBe(expectedFullTotal);

    // Repeat reconcile Settled must NOT mutate financial amounts
    const settleRes2 = await originalFetch(`${baseUrl}/api/payments/reconcile`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminBearer}` },
      body: JSON.stringify({
        transactionId: manualEpTx.id,
        status: 'Settled',
        verifiedAmountReceivedPkr: expectedFullTotal,
      }),
    });
    expect(settleRes2.status).toBe(200);
    const settledEpAgain = storeRef.getSnapshot().orders.find((o) => o.id === manualEpOrder.id)!;
    expect(settledEpAgain.advanceDiscountAmount).toBe(0);
    expect(settledEpAgain.total).toBe(expectedFullTotal);

    // 6. Changing store discount rate from 3% -> 5% after order creation CANNOT change an existing manual order
    await originalFetch(`${baseUrl}/api/payments/settings`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminBearer}` },
      body: JSON.stringify({ advancePaymentDiscountEnabled: true, advancePaymentDiscountPercent: 5 }),
    });
    const manualJcRes = await originalFetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        paymentMethod: 'JazzCash',
        paymentDetails: { transactionId: 'JC-TID-10K' },
        customer: {
          fullName: 'Hina Rashid',
          phone: '0300-8889900',
          address: 'Gulberg III',
          city: 'Lahore',
        },
        items: [{ productId: product.id, quantity: 1 }],
      }),
    });
    expect(manualJcRes.status).toBe(201);
    const manualJcOrder = (await manualJcRes.json()).order;
    expect(manualJcOrder.advanceDiscountPercent).toBe(0);
    expect(manualJcOrder.advanceDiscountAmount).toBe(0);
    expect(manualJcOrder.total).toBe(expectedFullTotal);

    // Settle manual JazzCash at exact expected total even while 5% setting is active -> MUST stay 0% discount
    const manualJcTx = storeRef.getSnapshot().paymentTransactions.find((t) => t.orderId === manualJcOrder.id)!;
    const settleJcRes = await originalFetch(`${baseUrl}/api/payments/reconcile`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminBearer}` },
      body: JSON.stringify({
        transactionId: manualJcTx.id,
        status: 'Settled',
        externalReference: 'JC-VERIFIED-10K',
        verifiedAmountReceivedPkr: expectedFullTotal,
      }),
    });
    expect(settleJcRes.status).toBe(200);
    const settledJc = storeRef.getSnapshot().orders.find((o) => o.id === manualJcOrder.id)!;
    expect(settledJc.advanceDiscountPercent).toBe(0);
    expect(settledJc.advanceDiscountAmount).toBe(0);
    expect(settledJc.total).toBe(expectedFullTotal);
    expect(settledJc.verifiedAmountReceivedPkr).toBe(expectedFullTotal);

    // Direct Bank Transfer also stays 0%
    const bankRes = await originalFetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        paymentMethod: 'Direct Bank Transfer',
        customer: {
          fullName: 'Bank Buyer',
          phone: '0321-5556677',
          address: 'DHA Phase 5',
          city: 'Lahore',
        },
        items: [{ productId: product.id, quantity: 1 }],
      }),
    });
    expect(bankRes.status).toBe(201);
    const bankOrder = (await bankRes.json()).order;
    expect(bankOrder.advanceDiscountPercent).toBe(0);
    expect(bankOrder.advanceDiscountAmount).toBe(0);
    expect(bankOrder.total).toBe(expectedFullTotal);

    // Restore 3% for the API-initiated JazzCash check below
    await originalFetch(`${baseUrl}/api/payments/settings`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminBearer}` },
      body: JSON.stringify({ advancePaymentDiscountEnabled: true, advancePaymentDiscountPercent: 3 }),
    });

    // 4. API-initiated JazzCash order receives 3% discount immediately for gateway charge (stays Pending Verification until confirmed)
    installExternalFetchMock((url, init) => {
      const sent = JSON.parse(String(init?.body || '{}'));
      if (url.includes('DoMWalletTransaction')) {
        expect(sent.pp_Amount).toBe(pkrToPaisasString(expectedTotal3));
        return new Response(
          JSON.stringify({
            pp_TxnRefNo: sent.pp_TxnRefNo,
            pp_ResponseCode: '124',
            pp_ResponseMessage: 'Pending customer MPIN authorization',
            pp_Status: 'PENDING',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      throw new Error(`Unexpected external fetch: ${url}`);
    });
    const apiJcRes = await originalFetch(`${baseUrl}/api/payments/initiate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        gateway: 'jazzcash',
        mobileNumber: '0300-8889900',
        cnicLast6: '123456',
        customer: {
          fullName: 'API JazzCash Patron',
          phone: '0300-8889900',
          address: 'Gulberg III',
          city: 'Lahore',
        },
        items: [{ productId: product.id, quantity: 1 }],
      }),
    });
    expect(apiJcRes.status).toBe(202);
    const apiJcOrder = (await apiJcRes.json()).order;
    expect(apiJcOrder.advanceDiscountPercent).toBe(3);
    expect(apiJcOrder.advanceDiscountAmount).toBe(expectedDisc3);
    expect(apiJcOrder.total).toBe(expectedTotal3);
  });

  it('Scenarios 5 & 6: admin toggles rate 3% -> 5%, rejects invalid rates, and disables discount cleanly', async () => {
    const product = storeRef.getSnapshot().products[0];
    const subtotal = product.price;
    const shippingFee = subtotal >= 5000 ? 0 : 250;

    // Reject invalid discount percent (e.g. 10%)
    const badRes = await originalFetch(`${baseUrl}/api/payments/settings`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminBearer}`,
      },
      body: JSON.stringify({ advancePaymentDiscountPercent: 10 }),
    });
    expect(badRes.status).toBe(400);

    // Switch to 5%
    const set5Res = await originalFetch(`${baseUrl}/api/payments/settings`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminBearer}`,
      },
      body: JSON.stringify({
        advancePaymentDiscountEnabled: true,
        advancePaymentDiscountPercent: 5,
      }),
    });
    expect(set5Res.status).toBe(200);

    const gwRes5 = await originalFetch(`${baseUrl}/api/payments/gateways`);
    const gw5 = await gwRes5.json();
    expect(gw5.advancePaymentDiscount).toEqual({
      enabled: true,
      percent: 5,
      eligibleMethods: ['EasyPaisa', 'JazzCash'],
    });

    const expectedDisc5 = Math.round(subtotal * 0.05);
    installExternalFetchMock((url, init) => {
      const sent = JSON.parse(String(init?.body || '{}'));
      if (url.includes('easypaystg.easypaisa.com.pk')) {
        return new Response(
          JSON.stringify({
            orderId: sent.orderId,
            transactionId: 'EP-5PCT-1',
            transactionStatus: 'PENDING',
            responseCode: '0001',
            responseDesc: 'Pending customer confirmation',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      throw new Error(`Unexpected external fetch: ${url}`);
    });
    const ep5Res = await originalFetch(`${baseUrl}/api/payments/initiate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        gateway: 'easypaisa',
        mobileNumber: '0345-1112233',
        customer: {
          fullName: 'Five Percent Buyer',
          phone: '0345-1112233',
          address: 'Saddar',
          city: 'Rawalpindi',
        },
        items: [{ productId: product.id, quantity: 1 }],
      }),
    });
    const ep5 = (await ep5Res.json()).order;
    expect(ep5.advanceDiscountPercent).toBe(5);
    expect(ep5.advanceDiscountAmount).toBe(expectedDisc5);
    expect(ep5.total).toBe(subtotal - expectedDisc5 + shippingFee);

    // COD still gets 0 discount even at 5%
    const cod5Res = await originalFetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        paymentMethod: 'Cash on Delivery',
        customer: {
          fullName: 'COD No Discount',
          phone: '0345-1112244',
          address: 'Saddar',
          city: 'Rawalpindi',
        },
        items: [{ productId: product.id, quantity: 1 }],
      }),
    });
    const cod5 = (await cod5Res.json()).order;
    expect(cod5.advanceDiscountAmount).toBe(0);
    expect(cod5.total).toBe(subtotal + shippingFee);

    // Disable discount
    const offRes = await originalFetch(`${baseUrl}/api/payments/settings`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminBearer}`,
      },
      body: JSON.stringify({ advancePaymentDiscountEnabled: false }),
    });
    expect(offRes.status).toBe(200);

    installExternalFetchMock((url, init) => {
      const sent = JSON.parse(String(init?.body || '{}'));
      if (url.includes('DoMWalletTransaction')) {
        return new Response(
          JSON.stringify({
            pp_TxnRefNo: sent.pp_TxnRefNo,
            pp_ResponseCode: '124',
            pp_ResponseMessage: 'Pending',
            pp_Status: 'PENDING',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      throw new Error(`Unexpected external fetch: ${url}`);
    });
    const jcOffRes = await originalFetch(`${baseUrl}/api/payments/initiate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        gateway: 'jazzcash',
        mobileNumber: '0300-2223344',
        cnicLast6: '123456',
        customer: {
          fullName: 'Disabled Discount Buyer',
          phone: '0300-2223344',
          address: 'Model Town',
          city: 'Lahore',
        },
        items: [{ productId: product.id, quantity: 1 }],
      }),
    });
    const jcOff = (await jcOffRes.json()).order;
    expect(jcOff.advanceDiscountPercent).toBe(0);
    expect(jcOff.advanceDiscountAmount).toBe(0);
    expect(jcOff.total).toBe(subtotal + shippingFee);

    // Restore default 3% enabled for subsequent tests
    await originalFetch(`${baseUrl}/api/payments/settings`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminBearer}`,
      },
      body: JSON.stringify({
        advancePaymentDiscountEnabled: true,
        advancePaymentDiscountPercent: 3,
      }),
    });
  });

  it('Scenarios 7, 8, 9, 10 & 12: verifies gateway payment, keeps failed unpaid, prevents duplicates, locks verified gateway record from admin override, and exposes complete itemized receipt data', async () => {
    const product = storeRef.getSnapshot().products[1];
    const qty = 2;
    const subtotal = product.price * qty;
    const shippingFee = subtotal >= 5000 ? 0 : 250;
    const expectedDisc = Math.round(subtotal * 0.03);
    const expectedTotal = subtotal - expectedDisc + shippingFee;

    // 1. Failed payment stays unpaid
    installExternalFetchMock(() =>
      new Response(
        JSON.stringify({ responseCode: '0013', responseDesc: 'Insufficient balance' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    const failRes = await originalFetch(`${baseUrl}/api/payments/initiate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        gateway: 'easypaisa',
        mobileNumber: '0345-6667788',
        customer: {
          fullName: 'Failed Buyer',
          phone: '0345-6667788',
          address: 'Westridge',
          city: 'Rawalpindi',
        },
        items: [{ productId: product.id, quantity: 1 }],
      }),
    });
    expect(failRes.status).toBe(402);
    const failJson = await failRes.json();
    expect(failJson.paymentStatus).toBe('Failed');

    // 2. Verified JazzCash payment -> Paid + Confirmed + Receipt fields + Lock from manual override
    let lastTxnRef = '';
    installExternalFetchMock((url, init) => {
      const sent = JSON.parse(String(init?.body || '{}'));
      if (url.includes('DoMWalletTransaction')) {
        lastTxnRef = sent.pp_TxnRefNo;
        expect(sent.pp_Amount).toBe(pkrToPaisasString(expectedTotal));
        return new Response(
          JSON.stringify({
            pp_TxnRefNo: lastTxnRef,
            pp_ResponseCode: '124',
            pp_ResponseMessage: 'Pending customer MPIN authorization',
            pp_Status: 'PENDING',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('PaymentInquiry/Inquire')) {
        const inqPayload: Record<string, string> = {
          pp_MerchantID: 'MC54321',
          pp_ResponseCode: '000',
          pp_PaymentResponseCode: '121',
          pp_PaymentResponseMessage: 'Completed',
          pp_Status: 'Completed',
          pp_TxnRefNo: sent.pp_TxnRefNo,
          pp_Amount: pkrToPaisasString(expectedTotal),
          pp_TxnCurrency: 'PKR',
          pp_RetreivalReferenceNo: 'JC-LOCK-9988',
        };
        inqPayload.pp_SecureHash = buildJazzCashSecureHash(inqPayload, JC_SALT);
        return new Response(
          JSON.stringify(inqPayload),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      throw new Error(`Unexpected external call: ${url}`);
    });

    const jcInitRes = await originalFetch(`${baseUrl}/api/payments/initiate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        gateway: 'jazzcash',
        mobileNumber: '0300-4445566',
        cnicLast6: '654321',
        customer: {
          fullName: 'Receipt Patron',
          phone: '0300-4445566',
          address: 'F-8/2 Islamabad',
          city: 'Islamabad',
        },
        items: [{ productId: product.id, quantity: qty, selectedColor: product.color }],
      }),
    });
    expect(jcInitRes.status).toBe(202);
    const jcInit = await jcInitRes.json();

    const cbPayload: Record<string, string> = {
      pp_TxnRefNo: lastTxnRef,
      pp_BillReference: jcInit.orderId,
      pp_Amount: pkrToPaisasString(expectedTotal),
      pp_TxnCurrency: 'PKR',
      pp_ResponseCode: '000',
      pp_ResponseMessage: 'Success',
    };
    cbPayload.pp_SecureHash = buildJazzCashSecureHash(cbPayload, JC_SALT);

    const cb1 = await originalFetch(`${baseUrl}/api/payments/jazzcash/callback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cbPayload),
    });
    expect(cb1.status).toBe(200);
    const cb1Json = await cb1.json();
    expect(cb1Json.newlyPaid).toBe(true);
    expect(cb1Json.order.paymentDetails.paymentStatus).toBe('Paid');
    expect(cb1Json.order.status).toBe('Confirmed');

    // Duplicate callback -> idempotent, tx count unchanged
    const txCountBefore = storeRef
      .getSnapshot()
      .paymentTransactions.filter((t) => t.orderId === jcInit.orderId).length;
    const cb2 = await originalFetch(`${baseUrl}/api/payments/jazzcash/callback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cbPayload),
    });
    expect(cb2.status).toBe(200);
    const cb2Json = await cb2.json();
    expect(cb2Json.alreadyPaid).toBe(true);
    const txCountAfter = storeRef
      .getSnapshot()
      .paymentTransactions.filter((t) => t.orderId === jcInit.orderId).length;
    expect(txCountAfter).toBe(txCountBefore);

    // Status refresh/revisit stays Paid with matching reference
    const revisitRes = await originalFetch(
      `${baseUrl}/api/payments/status/${encodeURIComponent(jcInit.orderId)}?phone=03004445566`
    );
    expect(revisitRes.status).toBe(200);
    const revisit = await revisitRes.json();
    expect(revisit.paymentStatus).toBe('Paid');
    expect(revisit.gatewayReference).toBe('JC-LOCK-9988');

    // Manual override attempt on verified gateway transaction -> 403 VERIFIED_GATEWAY_LOCKED
    const verifiedTx = storeRef
      .getSnapshot()
      .paymentTransactions.find((t) => t.orderId === jcInit.orderId && t.status === 'Settled')!;
    const overrideRes = await originalFetch(`${baseUrl}/api/payments/reconcile`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminBearer}`,
      },
      body: JSON.stringify({ transactionId: verifiedTx.id, status: 'Failed' }),
    });
    expect(overrideRes.status).toBe(403);
    const overrideJson = await overrideRes.json();
    expect(overrideJson.code).toBe('VERIFIED_GATEWAY_LOCKED');

    // Verify receipt data integrity (exact item title, qty, unit price, subtotal, discount, shipping, total)
    const ord = cb1Json.order;
    expect(ord.items[0].product.title).toBe(product.title);
    expect(ord.items[0].product.price).toBe(product.price);
    expect(ord.items[0].quantity).toBe(qty);
    expect(ord.subtotal).toBe(subtotal);
    expect(ord.advanceDiscountPercent).toBe(3);
    expect(ord.advanceDiscountAmount).toBe(expectedDisc);
    expect(ord.shipping).toBe(shippingFee);
    expect(ord.total).toBe(expectedTotal);
    expect(ord.paymentDetails.gatewayReference).toBe('JC-LOCK-9988');

    // Verify admin ledger includes auditByOrderId for the verified order
    const ledgerRes = await originalFetch(`${baseUrl}/api/payments/ledger`, {
      headers: { Authorization: `Bearer ${adminBearer}` },
    });
    expect(ledgerRes.status).toBe(200);
    const ledger = await ledgerRes.json();
    expect(Array.isArray(ledger.auditByOrderId[jcInit.orderId])).toBe(true);
    expect(ledger.auditByOrderId[jcInit.orderId].length).toBeGreaterThanOrEqual(1);
  });
});
