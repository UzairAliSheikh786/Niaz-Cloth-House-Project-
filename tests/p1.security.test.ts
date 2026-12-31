import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createNchApp } from '../server/app.ts';
import { clearRateLimitStoresForTest } from '../server/middleware/rateLimit.ts';
import { computeTotpCode } from '../server/services/mfaService.ts';
import { buildJazzCashSecureHash } from '../server/services/payments/jazzcash.ts';
import { sendDeduplicatedPaymentSms } from '../server/services/payments/smsService.ts';
import { canTransitionPaymentTxStatus, normalizeExternalTid } from '../server/services/payments/tidUtils.ts';
import { logSecurityEvent, sanitizeLogField } from '../server/services/securityLogger.ts';

function makeTempStorePath(prefix: string): string {
  return path.join(os.tmpdir(), `${prefix}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.json`);
}

async function startTempApp(options: { disableRateLimits?: boolean } = {}) {
  const tmpFile = makeTempStorePath('nch-p1');
  const { app, store } = createNchApp({
    dataFilePath: tmpFile,
    disableRateLimits: options.disableRateLimits ?? true,
  });
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as { port: number };
  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    port: addr.port,
    tmpFile,
    app,
    store,
    close: async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await store.flush();
      const dir = path.dirname(tmpFile);
      const base = path.basename(tmpFile);
      for (const f of fs.readdirSync(dir)) {
        if (f === base || f.startsWith(`${base}.corrupt.`)) {
          fs.unlinkSync(path.join(dir, f));
        }
      }
    },
  };
}

function getSampleProduct(store: { getSnapshot: () => { products: Array<{ id: string; price: number; archived?: boolean; stockQuantity?: number }> } }) {
  const prod = store.getSnapshot().products.find((p) => !p.archived && (p.stockQuantity ?? 0) >= 5);
  if (!prod) throw new Error('Expected at least one in-stock catalog product.');
  return prod;
}

function makeOrderPayload(
  productId: string,
  overrides: {
    paymentMethod?: string;
    transactionId?: string;
    senderNumber?: string;
    phone?: string;
    idempotencyKey?: string;
  } = {}
) {
  return {
    customer: {
      fullName: 'Tariq Mahmood',
      phone: overrides.phone || '03001234567',
      city: 'Rawalpindi',
      address: 'Shop 12, Saddar Bazaar, Rawalpindi',
    },
    items: [{ productId, quantity: 1 }],
    paymentMethod: overrides.paymentMethod || 'EasyPaisa',
    paymentDetails: {
      senderNumber: overrides.senderNumber || '03451234567',
      ...(overrides.transactionId ? { transactionId: overrides.transactionId } : {}),
    },
    ...(overrides.idempotencyKey ? { idempotencyKey: overrides.idempotencyKey } : {}),
  };
}

async function setupLocalAdmin(baseUrl: string, username = 'admin_p1', password = 'StrongPassword#2026!') {
  const res = await fetch(`${baseUrl}/api/admin/setup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password, fullName: 'P1 Security Admin' }),
  });
  expect(res.status).toBe(201);
  return (await res.json()) as { token: string; csrfToken: string; user: { username: string } };
}

function signEasypaisaBody(rawPayload: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(rawPayload, 'utf8').digest('hex');
}

describe('P1 Security Hardening Regression Suite', () => {
  const origEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...origEnv };
    clearRateLimitStoresForTest();
    vi.restoreAllMocks();
  });

  // =========================================================================
  // P1-01: Transaction ID (TID) Uniqueness & Duplicate Reuse Prevention
  // =========================================================================
  describe('P1-01: TID uniqueness across orders and provider families', () => {
    it('normalizes whitespace, case, and separator variants', () => {
      expect(normalizeExternalTid(' ep-123 456_789 ')).toBe('EP123456789');
      expect(normalizeExternalTid('EP123456789')).toBe('EP123456789');
    });

    it('rejects duplicate manual TID across two orders even with case/whitespace/hyphen changes', async () => {
      process.env.NODE_ENV = 'test';
      process.env.ADMIN_SESSION_SECRET = 'p1-test-session-secret-key-min-32-chars!!';
      const ctx = await startTempApp();
      try {
        const prod = getSampleProduct(ctx.store);
        const first = await fetch(`${ctx.baseUrl}/api/orders`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(makeOrderPayload(prod.id, { paymentMethod: 'EasyPaisa', transactionId: 'EP-9876 5432' })),
        });
        expect(first.status).toBe(201);

        const dup = await fetch(`${ctx.baseUrl}/api/orders`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(makeOrderPayload(prod.id, { paymentMethod: 'EasyPaisa', transactionId: 'ep98765432' })),
        });
        expect(dup.status).toBe(409);
        const dupJson = await dup.json();
        expect(dupJson.error).toBe('DUPLICATE_TRANSACTION_ID');
      } finally {
        await ctx.close();
      }
    });

    it('accepts only one order when two concurrent requests submit the same manual TID', async () => {
      process.env.NODE_ENV = 'test';
      process.env.ADMIN_SESSION_SECRET = 'p1-test-session-secret-key-min-32-chars!!';
      const ctx = await startTempApp();
      try {
        const prod = getSampleProduct(ctx.store);
        const [r1, r2] = await Promise.all([
          fetch(`${ctx.baseUrl}/api/orders`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(makeOrderPayload(prod.id, { paymentMethod: 'EasyPaisa', transactionId: 'RACE-TID-555' })),
          }),
          fetch(`${ctx.baseUrl}/api/orders`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(makeOrderPayload(prod.id, { paymentMethod: 'EasyPaisa', transactionId: 'race tid 555' })),
          }),
        ]);
        const statuses = [r1.status, r2.status].sort((a, b) => a - b);
        expect(statuses).toEqual([201, 409]);
      } finally {
        await ctx.close();
      }
    });

    it('allows the same TID string across different provider families (Easypaisa vs JazzCash)', async () => {
      process.env.NODE_ENV = 'test';
      process.env.ADMIN_SESSION_SECRET = 'p1-test-session-secret-key-min-32-chars!!';
      const ctx = await startTempApp();
      try {
        const prod = getSampleProduct(ctx.store);
        const ep = await fetch(`${ctx.baseUrl}/api/orders`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(makeOrderPayload(prod.id, { paymentMethod: 'EasyPaisa', transactionId: 'SHARED-778899' })),
        });
        expect(ep.status).toBe(201);

        const jc = await fetch(`${ctx.baseUrl}/api/orders`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(makeOrderPayload(prod.id, { paymentMethod: 'JazzCash', transactionId: 'SHARED-778899' })),
        });
        expect(jc.status).toBe(201);
      } finally {
        await ctx.close();
      }
    });

    it('rejects duplicate external reference during admin reconciliation', async () => {
      process.env.NODE_ENV = 'test';
      process.env.ADMIN_SESSION_SECRET = 'p1-test-session-secret-key-min-32-chars!!';
      delete process.env.ADMIN_USERNAME;
      delete process.env.ADMIN_PASSWORD;
      const ctx = await startTempApp();
      try {
        const admin = await setupLocalAdmin(ctx.baseUrl);
        const prod = getSampleProduct(ctx.store);

        const o1Res = await fetch(`${ctx.baseUrl}/api/orders`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(makeOrderPayload(prod.id, { paymentMethod: 'EasyPaisa', transactionId: 'REC-REF-1001' })),
        });
        const o1 = (await o1Res.json()).order;

        const o2Res = await fetch(`${ctx.baseUrl}/api/orders`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(makeOrderPayload(prod.id, { paymentMethod: 'EasyPaisa', transactionId: 'REC-REF-1002' })),
        });
        const o2 = (await o2Res.json()).order;

        const txs = ctx.store.getSnapshot().paymentTransactions;
        const tx2 = txs.find((t) => t.orderId === o2.id)!;

        const recRes = await fetch(`${ctx.baseUrl}/api/payments/reconcile`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${admin.token}`,
          },
          body: JSON.stringify({
            transactionId: tx2.id,
            targetStatus: undefined,
            status: 'Settled',
            externalReference: 'rec-ref 1001',
            verifiedAmountReceivedPkr: o2.total,
          }),
        });
        expect(recRes.status).toBe(409);
        const recJson = await recRes.json();
        expect(recJson.code).toBe('DUPLICATE_TRANSACTION_ID');
        expect(o1.id).not.toBe(o2.id);
      } finally {
        await ctx.close();
      }
    });

    it('rejects duplicate gatewayReference on Easypaisa callback settlement', async () => {
      process.env.NODE_ENV = 'test';
      process.env.ADMIN_SESSION_SECRET = 'p1-test-session-secret-key-min-32-chars!!';
      process.env.EASYPAISA_ENV = 'sandbox';
      process.env.EASYPAISA_STORE_ID = 'EP_STORE_1';
      process.env.EASYPAISA_USERNAME = 'ep_user';
      process.env.EASYPAISA_PASSWORD = 'ep_pass_value';
      process.env.EASYPAISA_WEBHOOK_SECRET = 'ep_webhook_secret_32_chars_min!!!!';

      const ctx = await startTempApp();
      try {
        const prod = getSampleProduct(ctx.store);
        let initCounter = 0;
        vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
          const url = String(input);
          if (url.includes('initiate-ma-transaction')) {
            initCounter += 1;
            return new Response(
              JSON.stringify({
                responseCode: '0008',
                responseDesc: 'PENDING',
                transactionStatus: 'PENDING',
                transactionId: `GW-INIT-${initCounter}`,
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            );
          }
          if (url.includes('inquire-transaction')) {
            const parsed = JSON.parse(String(init?.body || '{}'));
            const matchedOrder = ctx.store.getSnapshot().orders.find(
              (o) => o.paymentDetails?.merchantTxnRef === parsed.orderId
            );
            return new Response(
              JSON.stringify({
                responseCode: '0000',
                responseDesc: 'SUCCESS',
                transactionStatus: 'PAID',
                transactionId: 'SHARED-GW-TID-999',
                orderId: parsed.orderId,
                storeId: 'EP_STORE_1',
                transactionAmount: matchedOrder?.total,
                currency: 'PKR',
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            );
          }
          throw new Error(`Unexpected fetch: ${url}`);
        });

        const postJson = (urlPath: string, body: unknown, headers: Record<string, string> = {}) =>
          new Promise<{ status: number; json: any }>((resolve, reject) => {
            const raw = typeof body === 'string' ? body : JSON.stringify(body);
            const req = http.request(
              {
                hostname: '127.0.0.1',
                port: ctx.port,
                path: urlPath,
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  'Content-Length': Buffer.byteLength(raw),
                  ...headers,
                },
              },
              (res) => {
                let data = '';
                res.on('data', (c) => (data += c));
                res.on('end', () => resolve({ status: res.statusCode || 0, json: JSON.parse(data) }));
              }
            );
            req.on('error', reject);
            req.write(raw);
            req.end();
          });

        const init1 = await postJson('/api/payments/initiate', {
          gateway: 'easypaisa',
          mobileNumber: '03451234567',
          customer: { fullName: 'Buyer One', phone: '03001112222', city: 'Rawalpindi', address: 'Saddar 1' },
          items: [{ productId: prod.id, quantity: 1 }],
        });
        expect([200, 202]).toContain(init1.status);
        const ref1 = init1.json.merchantTxnRef;

        const init2 = await postJson('/api/payments/initiate', {
          gateway: 'easypaisa',
          mobileNumber: '03459998888',
          customer: { fullName: 'Buyer Two', phone: '03003334444', city: 'Rawalpindi', address: 'Saddar 2' },
          items: [{ productId: prod.id, quantity: 1 }],
        });
        expect([200, 202]).toContain(init2.status);
        const ref2 = init2.json.merchantTxnRef;

        const cb1Raw = JSON.stringify({ orderId: ref1, transactionStatus: 'PAID' });
        const cb1 = await postJson('/api/payments/easypaisa/callback', cb1Raw, {
          'x-easypaisa-signature': signEasypaisaBody(cb1Raw, process.env.EASYPAISA_WEBHOOK_SECRET!),
        });
        expect(cb1.status).toBe(200);
        expect(cb1.json.newlyPaid).toBe(true);

        const cb2Raw = JSON.stringify({ orderId: ref2, transactionStatus: 'PAID' });
        const cb2 = await postJson('/api/payments/easypaisa/callback', cb2Raw, {
          'x-easypaisa-signature': signEasypaisaBody(cb2Raw, process.env.EASYPAISA_WEBHOOK_SECRET!),
        });
        expect(cb2.status).toBe(409);
        expect(cb2.json.error).toBe('DUPLICATE_TRANSACTION_ID');
      } finally {
        await ctx.close();
      }
    });
  });

  // =========================================================================
  // P1-02: Refund Authorization, Idempotency & Race Condition Protection
  // =========================================================================
  describe('P1-02: Refund safety, caps, idempotency, and manual confirmation', () => {
    it('enforces eligibility, verified-funds cap, race safety, idempotency, and explicit confirmation', async () => {
      process.env.NODE_ENV = 'test';
      process.env.ADMIN_SESSION_SECRET = 'p1-test-session-secret-key-min-32-chars!!';
      delete process.env.ADMIN_USERNAME;
      delete process.env.ADMIN_PASSWORD;
      const ctx = await startTempApp();
      try {
        const admin = await setupLocalAdmin(ctx.baseUrl);
        const prod = getSampleProduct(ctx.store);

        // 1. COD order is NOT eligible for refund
        const codRes = await fetch(`${ctx.baseUrl}/api/orders`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(makeOrderPayload(prod.id, { paymentMethod: 'Cash on Delivery' })),
        });
        const codOrder = (await codRes.json()).order;
        const codRefund = await fetch(`${ctx.baseUrl}/api/payments/refunds`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${admin.token}` },
          body: JSON.stringify({ orderId: codOrder.id, amountPkr: 100, reason: 'Attempt COD refund' }),
        });
        expect(codRefund.status).toBe(409);

        // 2. Pending manual EasyPaisa order is NOT eligible for refund
        const epRes = await fetch(`${ctx.baseUrl}/api/orders`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(makeOrderPayload(prod.id, { paymentMethod: 'EasyPaisa', transactionId: 'REF-ELIG-1' })),
        });
        const epOrder = (await epRes.json()).order;
        const pendingRefund = await fetch(`${ctx.baseUrl}/api/payments/refunds`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${admin.token}` },
          body: JSON.stringify({ orderId: epOrder.id, amountPkr: 500, reason: 'Attempt pending refund' }),
        });
        expect(pendingRefund.status).toBe(409);

        // 3. Reconcile order to Settled/Paid with exact verified amount
        const tx = ctx.store.getSnapshot().paymentTransactions.find((t) => t.orderId === epOrder.id)!;
        const settleRes = await fetch(`${ctx.baseUrl}/api/payments/reconcile`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${admin.token}` },
          body: JSON.stringify({
            transactionId: tx.id,
            status: 'Settled',
            verifiedAmountReceivedPkr: epOrder.total,
          }),
        });
        expect(settleRes.status).toBe(200);

        // 4. Refund > verified received amount rejected
        const overRefund = await fetch(`${ctx.baseUrl}/api/payments/refunds`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${admin.token}` },
          body: JSON.stringify({ orderId: epOrder.id, amountPkr: epOrder.total + 500, reason: 'Too large' }),
        });
        expect(overRefund.status).toBe(400);

        // 5. Idempotency key returns original refund without duplication
        const idempRes1 = await fetch(`${ctx.baseUrl}/api/payments/refunds`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${admin.token}`,
            'Idempotency-Key': 'idem-ref-001',
          },
          body: JSON.stringify({ orderId: epOrder.id, amountPkr: 1000, reason: 'Partial return' }),
        });
        const idempRes2 = await fetch(`${ctx.baseUrl}/api/payments/refunds`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${admin.token}`,
            'Idempotency-Key': 'idem-ref-001',
          },
          body: JSON.stringify({ orderId: epOrder.id, amountPkr: 1000, reason: 'Partial return retry' }),
        });
        expect(idempRes1.status).toBe(201);
        expect(idempRes2.status).toBe(201);
        const r1 = (await idempRes1.json()).refund;
        const r2 = (await idempRes2.json()).refund;
        expect(r2.id).toBe(r1.id);
        expect(r1.status).toBe('Pending Manual Refund');

        // Pending manual refund must NOT mark order as Refunded / Partially Refunded
        const midOrder = ctx.store.getSnapshot().orders.find((o) => o.id === epOrder.id)!;
        expect(midOrder.paymentDetails?.paymentStatus).toBe('Paid');

        // 6. Concurrent refunds cannot exceed remaining refundable balance
        const remaining = epOrder.total - 1000;
        const [conc1, conc2] = await Promise.all([
          fetch(`${ctx.baseUrl}/api/payments/refunds`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${admin.token}` },
            body: JSON.stringify({ orderId: epOrder.id, amountPkr: remaining, reason: 'Race A' }),
          }),
          fetch(`${ctx.baseUrl}/api/payments/refunds`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${admin.token}` },
            body: JSON.stringify({ orderId: epOrder.id, amountPkr: remaining, reason: 'Race B' }),
          }),
        ]);
        expect([conc1.status, conc2.status].sort((a, b) => a - b)).toEqual([201, 400]);

        // 7. Manual confirmation transitions Pending Manual Refund -> Processed and updates order status
        const confirmRes = await fetch(`${ctx.baseUrl}/api/payments/refunds/${r1.id}/confirm`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${admin.token}` },
          body: JSON.stringify({ confirmationRef: 'BANK-REF-887766' }),
        });
        expect(confirmRes.status).toBe(200);
        const confirmed = (await confirmRes.json()).refund;
        expect(confirmed.status).toBe('Processed');
        expect(confirmed.providerConfirmed).toBe(true);
        const postOrder = ctx.store.getSnapshot().orders.find((o) => o.id === epOrder.id)!;
        expect(postOrder.paymentDetails?.paymentStatus).toBe('Partially Refunded');
      } finally {
        await ctx.close();
      }
    });
  });

  // =========================================================================
  // P1-03: Payment State Machine, Atomic Attempt History & SMS Deduplication
  // =========================================================================
  describe('P1-03: Payment state machine transitions, SMS dedupe, and Option B rules', () => {
    it('blocks illegal payment transaction state transitions', () => {
      expect(canTransitionPaymentTxStatus('Settled', 'Failed')).toBe(false);
      expect(canTransitionPaymentTxStatus('Cancelled', 'Settled')).toBe(false);
      expect(canTransitionPaymentTxStatus('Expired', 'Settled')).toBe(false);
      expect(canTransitionPaymentTxStatus('Pending Verification', 'Settled')).toBe(true);
      expect(canTransitionPaymentTxStatus('Settled', 'Refunded')).toBe(true);
    });

    it('deduplicates concurrent SMS dispatches atomically before calling the gateway', async () => {
      process.env.SMS_PROVIDER = 'veevotech';
      process.env.SMS_SENDER_ID = 'NIAZCLOTH';
      process.env.SMS_API_KEY = 'sms_test_key_value';
      const ctx = await startTempApp();
      try {
        const smsFetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
          await new Promise((r) => setTimeout(r, 30));
          return new Response(JSON.stringify({ id: 'sms-1' }), { status: 200 });
        });

        await Promise.all([
          sendDeduplicatedPaymentSms(ctx.store, {
            orderId: 'NCH-SMS-1',
            eventType: 'payment_confirmed',
            recipientPhone: '03001234567',
            amountPkr: 5000,
            paymentMethod: 'EasyPaisa',
          }),
          sendDeduplicatedPaymentSms(ctx.store, {
            orderId: 'NCH-SMS-1',
            eventType: 'payment_confirmed',
            recipientPhone: '03001234567',
            amountPkr: 5000,
            paymentMethod: 'EasyPaisa',
          }),
        ]);

        expect(smsFetchSpy).toHaveBeenCalledTimes(1);
      } finally {
        await ctx.close();
      }
    });

    it('preserves Option B discount policy (0% manual/COD)', async () => {
      process.env.NODE_ENV = 'test';
      process.env.ADMIN_SESSION_SECRET = 'p1-test-session-secret-key-min-32-chars!!';
      const ctx = await startTempApp();
      try {
        const prod = getSampleProduct(ctx.store);
        const manualRes = await fetch(`${ctx.baseUrl}/api/orders`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(makeOrderPayload(prod.id, { paymentMethod: 'EasyPaisa', transactionId: 'OPT-B-1' })),
        });
        const manualOrder = (await manualRes.json()).order;
        expect(manualOrder.advanceDiscountPercent ?? 0).toBe(0);
        expect(manualOrder.paymentDetails?.paymentStatus).toBe('Pending Verification');
      } finally {
        await ctx.close();
      }
    });
  });

  // =========================================================================
  // P1-04 & P1-05: Admin MFA, Recovery Codes & Global Session Revocation
  // =========================================================================
  describe('P1-04 & P1-05: Admin TOTP MFA lifecycle and global session revocation', () => {
    it('enforces MFA enrollment, TOTP replay defense, single-use recovery codes, and reauth on disable/reset', async () => {
      process.env.NODE_ENV = 'test';
      process.env.ADMIN_SESSION_SECRET = 'p1-test-session-secret-key-min-32-chars!!';
      process.env.ADMIN_MFA_ENCRYPTION_KEY = 'p1-dedicated-mfa-encryption-key-32-chars!!';
      delete process.env.ADMIN_USERNAME;
      delete process.env.ADMIN_PASSWORD;
      const ctx = await startTempApp();
      try {
        const password = 'StrongPassword#2026!';
        const admin = await setupLocalAdmin(ctx.baseUrl, 'mfa_admin', password);

        // Start enrollment (requires currentPassword re-authentication)
        const enrollRes = await fetch(`${ctx.baseUrl}/api/admin/mfa/enroll`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${admin.token}` },
          body: JSON.stringify({ currentPassword: password }),
        });
        expect(enrollRes.status).toBe(200);
        const { secret, otpauthUri } = await enrollRes.json();
        expect(secret).toBeTruthy();
        expect(otpauthUri).toContain('otpauth://totp/');

        // Confirm enrollment with valid TOTP
        const stepNow = Math.floor(Date.now() / 1000 / 30);
        const codeNow = computeTotpCode(secret, stepNow);
        const confirmRes = await fetch(`${ctx.baseUrl}/api/admin/mfa/confirm`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${admin.token}` },
          body: JSON.stringify({ code: codeNow }),
        });
        expect(confirmRes.status).toBe(200);
        const { recoveryCodes } = await confirmRes.json();
        expect(Array.isArray(recoveryCodes)).toBe(true);
        expect(recoveryCodes.length).toBe(8);

        // Status never exposes secret
        const statusRes = await fetch(`${ctx.baseUrl}/api/admin/mfa/status`, {
          headers: { Authorization: `Bearer ${admin.token}` },
        });
        const statusJson = await statusRes.json();
        expect(statusJson.enabled).toBe(true);
        expect(JSON.stringify(statusJson)).not.toContain(secret);

        // Re-enrollment blocked while enabled
        const reEnroll = await fetch(`${ctx.baseUrl}/api/admin/mfa/enroll`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${admin.token}` },
          body: JSON.stringify({ currentPassword: password }),
        });
        expect(reEnroll.status).toBe(409);

        // Login without MFA fails with mfaRequired
        const noMfaLogin = await fetch(`${ctx.baseUrl}/api/admin/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: 'mfa_admin', password }),
        });
        expect(noMfaLogin.status).toBe(401);
        expect((await noMfaLogin.json()).mfaRequired).toBe(true);

        // Replayed TOTP code rejected
        const replayLogin = await fetch(`${ctx.baseUrl}/api/admin/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: 'mfa_admin', password, mfaCode: codeNow }),
        });
        expect(replayLogin.status).toBe(401);

        // Next step TOTP succeeds
        const nextStepCode = computeTotpCode(secret, stepNow + 1);
        const validMfaLogin = await fetch(`${ctx.baseUrl}/api/admin/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: 'mfa_admin', password, mfaCode: nextStepCode }),
        });
        expect(validMfaLogin.status).toBe(200);

        // Single-use recovery code works once and fails on reuse
        const rec1 = await fetch(`${ctx.baseUrl}/api/admin/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: 'mfa_admin', password, recoveryCode: recoveryCodes[0] }),
        });
        expect(rec1.status).toBe(200);
        const rec2 = await fetch(`${ctx.baseUrl}/api/admin/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: 'mfa_admin', password, recoveryCode: recoveryCodes[0] }),
        });
        expect(rec2.status).toBe(401);

        // Reset MFA fails without current password
        const badReset = await fetch(`${ctx.baseUrl}/api/admin/mfa/reset`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${admin.token}` },
          body: JSON.stringify({ currentPassword: 'WrongPassword!' }),
        });
        expect(badReset.status).toBe(401);

        // Reset MFA succeeds with password and revokes prior sessions
        const goodReset = await fetch(`${ctx.baseUrl}/api/admin/mfa/reset`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${admin.token}` },
          body: JSON.stringify({ currentPassword: password }),
        });
        expect(goodReset.status).toBe(200);

        const oldVerify = await fetch(`${ctx.baseUrl}/api/admin/verify`, {
          headers: { Authorization: `Bearer ${admin.token}` },
        });
        expect(oldVerify.status).toBe(401);
      } finally {
        await ctx.close();
      }
    });

    it('revokes ALL concurrent admin sessions immediately on password change and reset', async () => {
      process.env.NODE_ENV = 'test';
      process.env.ADMIN_SESSION_SECRET = 'p1-test-session-secret-key-min-32-chars!!';
      delete process.env.ADMIN_USERNAME;
      delete process.env.ADMIN_PASSWORD;
      const ctx = await startTempApp();
      try {
        const s1 = await setupLocalAdmin(ctx.baseUrl, 'rot_admin', 'InitialPass#123!');
        const s2Res = await fetch(`${ctx.baseUrl}/api/admin/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: 'rot_admin', password: 'InitialPass#123!' }),
        });
        const s2 = await s2Res.json();

        // Unauthenticated change-password rejected
        const unauth = await fetch(`${ctx.baseUrl}/api/admin/change-password`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ currentPassword: 'InitialPass#123!', newPassword: 'RotatedPass#456!' }),
        });
        expect(unauth.status).toBe(401);

        // Rotate via s1 -> both s1 AND s2 must be revoked immediately
        const rotRes = await fetch(`${ctx.baseUrl}/api/admin/change-password`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${s1.token}` },
          body: JSON.stringify({ currentPassword: 'InitialPass#123!', newPassword: 'RotatedPass#456!' }),
        });
        expect(rotRes.status).toBe(200);
        const s3 = await rotRes.json();

        expect(
          (await fetch(`${ctx.baseUrl}/api/admin/verify`, { headers: { Authorization: `Bearer ${s1.token}` } })).status
        ).toBe(401);
        expect(
          (await fetch(`${ctx.baseUrl}/api/admin/verify`, { headers: { Authorization: `Bearer ${s2.token}` } })).status
        ).toBe(401);
        expect(
          (await fetch(`${ctx.baseUrl}/api/admin/verify`, { headers: { Authorization: `Bearer ${s3.token}` } })).status
        ).toBe(200);

        // Reset password via s3 revokes s3
        const resetRes = await fetch(`${ctx.baseUrl}/api/admin/reset-password`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${s3.token}` },
          body: JSON.stringify({ currentPassword: 'RotatedPass#456!', newPassword: 'FinalReset#789!' }),
        });
        expect(resetRes.status).toBe(200);
        expect(
          (await fetch(`${ctx.baseUrl}/api/admin/verify`, { headers: { Authorization: `Bearer ${s3.token}` } })).status
        ).toBe(401);
      } finally {
        await ctx.close();
      }
    });
  });

  // =========================================================================
  // P1-06: Security Audit Logging & Sanitization
  // =========================================================================
  describe('P1-06: Structured security audit logs and redaction', () => {
    it('strips CRLF log-injection characters and redacts sensitive metadata keys', () => {
      const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => {});
      const record = logSecurityEvent({
        event: 'admin_login_failure',
        outcome: 'failure',
        level: 'INFO',
        actor: 'admin\r\nFORGED_LOG=true',
        correlationId: 'corr-123456',
        metadata: {
          password: 'super-secret-password',
          totpCode: '123456',
          recoveryCode: 'ABCD-EFGH-IJKL',
          note: 'line1\nline2',
        },
      });
      expect(record.actor).not.toMatch(/[\r\n]/);
      expect(record.metadata?.password).toBe('[REDACTED]');
      expect(record.metadata?.totpCode).toBe('[REDACTED]');
      expect(record.metadata?.recoveryCode).toBe('[REDACTED]');
      expect(String(record.metadata?.note)).not.toMatch(/[\r\n]/);
      expect(sanitizeLogField('\u001b[31mred\u001b[0m\r\nnext')).toBe('red next');
      expect(infoSpy).toHaveBeenCalledTimes(1);
    });
  });

  // =========================================================================
  // P1-07: Fail-Closed Easypaisa Production Webhook & Explicit Currency Check
  // =========================================================================
  describe('P1-07: Callback fail-closed webhook and currency enforcement', () => {
    it('rejects Easypaisa callback in production when webhook secret is unset', async () => {
      process.env.NODE_ENV = 'production';
      process.env.ADMIN_SESSION_SECRET = 'p1-prod-session-secret-key-min-32-chars!!';
      process.env.ADMIN_MFA_ENCRYPTION_KEY = 'p1-prod-mfa-encryption-key-min-32-chars!!';
      process.env.EASYPAISA_ENV = 'production';
      process.env.EASYPAISA_STORE_ID = 'EP_LIVE_1';
      process.env.EASYPAISA_USERNAME = 'ep_live_user';
      process.env.EASYPAISA_PASSWORD = 'ep_live_password';
      delete process.env.EASYPAISA_WEBHOOK_SECRET;

      const ctx = await startTempApp();
      try {
        const res = await fetch(`${ctx.baseUrl}/api/payments/easypaisa/callback`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orderId: 'EP-TEST-1', transactionStatus: 'PAID' }),
        });
        expect(res.status).toBe(503);
        const json = await res.json();
        expect(json.error).toBe('WEBHOOK_SECRET_REQUIRED');
      } finally {
        await ctx.close();
      }
    });

    it('rejects invalid Easypaisa and JazzCash callback signatures', async () => {
      process.env.NODE_ENV = 'test';
      process.env.EASYPAISA_ENV = 'sandbox';
      process.env.EASYPAISA_STORE_ID = 'EP_STORE_1';
      process.env.EASYPAISA_USERNAME = 'ep_user';
      process.env.EASYPAISA_PASSWORD = 'ep_password';
      process.env.EASYPAISA_WEBHOOK_SECRET = 'ep_webhook_secret_32_chars_min!!!!';
      process.env.JAZZCASH_ENV = 'sandbox';
      process.env.JAZZCASH_MERCHANT_ID = 'MC12345';
      process.env.JAZZCASH_PASSWORD = 'jc_password';
      process.env.JAZZCASH_INTEGRITY_SALT = 'jc_salt_value';

      const ctx = await startTempApp();
      try {
        const epRes = await fetch(`${ctx.baseUrl}/api/payments/easypaisa/callback`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-easypaisa-signature': 'bad-sig' },
          body: JSON.stringify({ orderId: 'EP-1' }),
        });
        expect(epRes.status).toBe(401);

        const jcBody = { pp_TxnRefNo: 'JC-1', pp_SecureHash: 'deadbeef' };
        const jcRes = await fetch(`${ctx.baseUrl}/api/payments/jazzcash/callback`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(jcBody),
        });
        expect(jcRes.status).toBe(401);
        expect(buildJazzCashSecureHash({ pp_TxnRefNo: 'JC-1' }, 'jc_salt_value')).toBeTruthy();
      } finally {
        await ctx.close();
      }
    });

    it('rejects explicit non-PKR currency in Easypaisa inquiry', async () => {
      process.env.NODE_ENV = 'test';
      process.env.EASYPAISA_ENV = 'sandbox';
      process.env.EASYPAISA_STORE_ID = 'EP_STORE_1';
      process.env.EASYPAISA_USERNAME = 'ep_user';
      process.env.EASYPAISA_PASSWORD = 'ep_password';
      process.env.EASYPAISA_WEBHOOK_SECRET = 'ep_webhook_secret_32_chars_min!!!!';

      const ctx = await startTempApp();
      try {
        const prod = getSampleProduct(ctx.store);
        vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
          const url = String(input);
          if (url.includes('initiate-ma-transaction')) {
            return new Response(
              JSON.stringify({
                responseCode: '0008',
                responseDesc: 'PENDING',
                transactionStatus: 'PENDING',
                transactionId: 'GW-CUR-1',
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            );
          }
          if (url.includes('inquire-transaction')) {
            const parsed = JSON.parse(String(init?.body || '{}'));
            const matchedOrder = ctx.store.getSnapshot().orders.find(
              (o) => o.paymentDetails?.merchantTxnRef === parsed.orderId
            );
            return new Response(
              JSON.stringify({
                responseCode: '0000',
                responseDesc: 'SUCCESS',
                transactionStatus: 'PAID',
                transactionId: 'GW-USD-123',
                orderId: parsed.orderId,
                storeId: 'EP_STORE_1',
                transactionAmount: matchedOrder?.total,
                currency: 'USD',
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            );
          }
          throw new Error(`Unexpected external fetch: ${url}`);
        });

        const postJson = (urlPath: string, body: unknown, headers: Record<string, string> = {}) =>
          new Promise<{ status: number; json: any }>((resolve, reject) => {
            const raw = typeof body === 'string' ? body : JSON.stringify(body);
            const req = http.request(
              {
                hostname: '127.0.0.1',
                port: ctx.port,
                path: urlPath,
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  'Content-Length': Buffer.byteLength(raw),
                  ...headers,
                },
              },
              (res) => {
                let data = '';
                res.on('data', (c) => (data += c));
                res.on('end', () => resolve({ status: res.statusCode || 0, json: JSON.parse(data) }));
              }
            );
            req.on('error', reject);
            req.write(raw);
            req.end();
          });

        const initRes = await postJson('/api/payments/initiate', {
          gateway: 'easypaisa',
          mobileNumber: '03451234567',
          customer: { fullName: 'USD Test', phone: '03005556666', city: 'Rawalpindi', address: 'Saddar' },
          items: [{ productId: prod.id, quantity: 1 }],
        });
        const rawCb = JSON.stringify({ orderId: initRes.json.merchantTxnRef, transactionStatus: 'PAID' });
        const cbRes = await postJson('/api/payments/easypaisa/callback', rawCb, {
          'x-easypaisa-signature': signEasypaisaBody(rawCb, process.env.EASYPAISA_WEBHOOK_SECRET!),
        });
        expect(cbRes.status).toBe(422);
        expect(cbRes.json.error).toBe('CURRENCY_MISMATCH');
      } finally {
        await ctx.close();
      }
    });
  });

  // =========================================================================
  // P1-08: Firestore Security Rules Hardening (Static Verification)
  // =========================================================================
  describe('P1-08: Firestore rules static policy hardening', () => {
    it('supports custom admin claim, removes legacy admin emails, validates all list items, and restricts videoGenerations & verifiedBuyer', () => {
      const rules = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
      expect(rules).toContain('request.auth.token.admin == true');
      expect(rules).not.toContain('admin@nch.com');
      expect(rules).not.toContain('admin@niazclothhouse.com');
      expect(rules).toContain('isValidStringItem(val, 11, maxItemLen)');
      expect(rules).toContain('(!(\'verifiedBuyer\' in incoming()) || incoming().verifiedBuyer == false)');
      expect(rules).toMatch(/match \/videoGenerations\/\{videoId\}[\s\S]*?allow get: if isValidId\(videoId\) && \(isAdmin\(\) \|\| \(isSignedIn\(\) && existing\(\)\.userId == request\.auth\.uid\)\);/);
      expect(rules).toMatch(/match \/videoGenerations\/\{videoId\}[\s\S]*?allow list: if isAdmin\(\) \|\| \(isSignedIn\(\) && existing\(\)\.userId == request\.auth\.uid\);/);
    });
  });

  // =========================================================================
  // P1-09: HTTP Security Headers & Correlation IDs
  // =========================================================================
  describe('P1-09: Security headers and error response hygiene', () => {
    it('sets CSP, nosniff, referrer policy, permissions policy, X-Frame-Options DENY, and X-Request-Id on /api/* without leaking stacks', async () => {
      process.env.NODE_ENV = 'test';
      const ctx = await startTempApp();
      try {
        const res = await fetch(`${ctx.baseUrl}/api/health`);
        expect(res.headers.get('x-content-type-options')).toBe('nosniff');
        expect(res.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
        expect(res.headers.get('permissions-policy')).toContain('payment=()');
        expect(res.headers.get('x-frame-options')).toBe('DENY');
        expect(res.headers.get('content-security-policy')).toContain("default-src 'none'");
        expect(res.headers.get('x-request-id')).toBeTruthy();
        expect(res.headers.get('strict-transport-security')).toBeNull();
      } finally {
        await ctx.close();
      }
    });
  });
});
