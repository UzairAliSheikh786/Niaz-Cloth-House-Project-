import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createNchApp } from '../server/app.ts';
import { getEnvConfig, runEnvironmentValidation } from '../server/config/env.ts';
import { clearRateLimitStoresForTest } from '../server/middleware/rateLimit.ts';
import { securityHeadersMiddleware } from '../server/middleware/security.ts';
import { computeTotpCode } from '../server/services/mfaService.ts';
import { initiateEasypaisaMA, inquireEasypaisaTransaction } from '../server/services/payments/easypaisa.ts';
import { sendDeduplicatedPaymentSms } from '../server/services/payments/smsService.ts';
import { canTransitionPaymentTxStatus } from '../server/services/payments/tidUtils.ts';
import { logSecurityEvent, requestCorrelationMiddleware } from '../server/services/securityLogger.ts';
import { PersistentStore } from '../server/store/persistentStore.ts';

function makeTempStorePath(prefix: string): string {
  return path.join(os.tmpdir(), `${prefix}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.json`);
}

function cleanupTempStore(filePath: string) {
  const dir = path.dirname(filePath);
  const base = path.basename(filePath);
  if (fs.existsSync(dir)) {
    for (const f of fs.readdirSync(dir)) {
      if (f === base || f.startsWith(`${base}.corrupt.`)) {
        try {
          fs.unlinkSync(path.join(dir, f));
        } catch {
          // ignore
        }
      }
    }
  }
  const backupDir = path.join(dir, 'backups');
  if (fs.existsSync(backupDir) && backupDir.includes('nch-hardening-dir-')) {
    fs.rmSync(backupDir, { recursive: true, force: true });
  }
}

async function startTempApp(options: { disableRateLimits?: boolean } = {}) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nch-hardening-dir-'));
  const tmpFile = path.join(tmpDir, 'nch-database.json');
  const { app, store, orderService } = createNchApp({
    dataFilePath: tmpFile,
    disableRateLimits: options.disableRateLimits ?? true,
  });
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as { port: number };
  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    tmpDir,
    tmpFile,
    app,
    store,
    orderService,
    close: async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await store.flush();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    },
  };
}

function getSampleProduct(store: PersistentStore) {
  const prod = store.getSnapshot().products.find((p) => !p.archived && (p.stockQuantity ?? 0) >= 5);
  if (!prod) throw new Error('Expected at least one in-stock catalog product.');
  return prod;
}

async function setupLocalAdmin(baseUrl: string, username = 'hard_admin', password = 'StrongPassword#2026!') {
  const res = await fetch(`${baseUrl}/api/admin/setup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password, fullName: 'Hardening Admin' }),
  });
  expect(res.status).toBe(201);
  return (await res.json()) as { token: string; csrfToken: string };
}

function signEasypaisaBody(rawPayload: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(rawPayload, 'utf8').digest('hex');
}

describe('Production Hardening Verification Suite', () => {
  const origEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...origEnv };
    clearRateLimitStoresForTest();
    vi.restoreAllMocks();
  });

  it('rolls back in-memory state when PersistentStore.withMutation throws', async () => {
    const tmpFile = makeTempStorePath('nch-rollback');
    const store = new PersistentStore(tmpFile);
    try {
      const beforeOrderCount = store.getSnapshot().orders.length;
      const beforeSettingsName = store.getSnapshot().storeSettings.storeName;

      await expect(
        store.withMutation((state) => {
          state.storeSettings.storeName = 'CORRUPTED_NAME';
          state.orders.push({ id: 'FAKE-ROLLBACK' } as any);
          throw new Error('simulated mutation failure');
        })
      ).rejects.toThrow('simulated mutation failure');

      expect(store.getSnapshot().storeSettings.storeName).toBe(beforeSettingsName);
      expect(store.getSnapshot().orders.length).toBe(beforeOrderCount);
    } finally {
      await store.flush();
      cleanupTempStore(tmpFile);
    }
  });

  it('retains confirmedSmsDedupeKeys even after >1000 smsLogs entries are capped', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nch-sms-dir-'));
    const store = new PersistentStore(path.join(tmpDir, 'nch-database.json'));
    try {
      process.env.SMS_PROVIDER = 'none';
      const dedupeKey = 'NCH-70-SMS00001:payment_confirmed';

      await store.withMutation((state) => {
        state.confirmedSmsDedupeKeys.push(dedupeKey);
        state.smsLogs.push({
          id: 'sms-orig',
          orderId: 'NCH-70-SMS00001',
          eventType: 'payment_confirmed',
          recipientMasked: '****4567',
          dedupeKey,
          provider: 'veevotech',
          status: 'confirmed',
          messagePreview: 'Confirmed',
          createdAt: new Date().toISOString(),
        });
        for (let i = 0; i < 1050; i++) {
          state.smsLogs.push({
            id: `sms-filler-${i}`,
            orderId: `NCH-70-FILL${i}`,
            eventType: 'payment_confirmed',
            recipientMasked: '****0000',
            dedupeKey: `filler:${i}`,
            provider: 'none',
            status: 'not_configured',
            messagePreview: 'filler',
            createdAt: new Date().toISOString(),
          });
        }
      });

      expect(store.getSnapshot().smsLogs.length).toBeLessThanOrEqual(1000);
      expect(store.getSnapshot().confirmedSmsDedupeKeys).toContain(dedupeKey);

      const second = await sendDeduplicatedPaymentSms(store, {
        orderId: 'NCH-70-SMS00001',
        eventType: 'payment_confirmed',
        recipientPhone: '03001234567',
        amountPkr: 4500,
        paymentMethod: 'EasyPaisa',
        transactionRef: 'TX-DEDUPE-1',
      });
      expect(second.status).toBe('confirmed');
    } finally {
      await store.flush();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('includes complete operational/security collections in backup snapshot with 0600 permissions', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nch-backup-dir-'));
    const dbPath = path.join(tmpDir, 'nch-database.json');
    const store = new PersistentStore(dbPath);
    try {
      await store.withMutation((state) => {
        state.confirmedSmsDedupeKeys.push('NCH-70-BK1:confirmed:TX1');
        state.callbackReplayNonces['nonce-hash-1'] = Date.now() + 60000;
        state.revokedAdminJtis['jti-1'] = Date.now() + 60000;
        state.idempotencyRecords.push({ key: 'idemp-bk-1', orderId: 'NCH-70-BK1', createdAt: new Date().toISOString() });
        state.refundIdempotencyRecords.push({
          key: 'ref-idemp-1',
          refundId: 'ref-1',
          orderId: 'NCH-70-BK1',
          createdAt: new Date().toISOString(),
        });
        state.envAdminSecurityState = {
          username: 'env_owner',
          sessionVersion: 3,
          updatedAt: new Date().toISOString(),
        };
      });

      const meta = store.createBackupSnapshot();
      const backupFile = path.join(tmpDir, 'backups', meta.fileName);
      expect(fs.existsSync(backupFile)).toBe(true);

      const mode = fs.statSync(backupFile).mode & 0o777;
      expect(mode).toBe(0o600);

      const parsed = JSON.parse(fs.readFileSync(backupFile, 'utf8'));
      expect(parsed.state).toHaveProperty('adminAccount');
      expect(parsed.state.envAdminSecurityState?.sessionVersion).toBe(3);
      expect(parsed.state.confirmedSmsDedupeKeys).toContain('NCH-70-BK1:confirmed:TX1');
      expect(parsed.state.callbackReplayNonces['nonce-hash-1']).toBeGreaterThan(0);
      expect(parsed.state.revokedAdminJtis['jti-1']).toBeGreaterThan(0);
      expect(parsed.state.idempotencyRecords.length).toBe(1);
      expect(parsed.state.refundIdempotencyRecords.length).toBe(1);
      expect(Array.isArray(parsed.state.smsLogs)).toBe(true);
    } finally {
      await store.flush();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('requires dedicated ADMIN_MFA_ENCRYPTION_KEY in production with zero fallback to ADMIN_SESSION_SECRET', () => {
    process.env.NODE_ENV = 'production';
    process.env.ADMIN_SESSION_SECRET = 'strong-production-session-secret-32-chars!!';
    delete process.env.ADMIN_MFA_ENCRYPTION_KEY;

    const cfg = getEnvConfig();
    expect(cfg.hasDedicatedMfaEncryptionKey).toBe(false);
    expect(cfg.mfaEncryptionKey).toBe('');

    const validation = runEnvironmentValidation();
    expect(validation.overallStatus).toBe('FAILED');
    expect(validation.errors.some((e) => e.includes('ADMIN_MFA_ENCRYPTION_KEY'))).toBe(true);
  });

  it('supports persistent sessionVersion and TOTP MFA for env-configured production admins', async () => {
    process.env.NODE_ENV = 'test';
    process.env.ADMIN_USERNAME = 'env_admin';
    process.env.ADMIN_PASSWORD = 'EnvStrongPassword#2026!';
    process.env.ADMIN_SESSION_SECRET = 'env-admin-session-secret-min-32-chars!!!!';
    process.env.ADMIN_MFA_ENCRYPTION_KEY = 'env-admin-mfa-encryption-key-min-32-chars';

    const ctx = await startTempApp();
    try {
      const login1 = await fetch(`${ctx.baseUrl}/api/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'env_admin', password: 'EnvStrongPassword#2026!' }),
      });
      expect(login1.status).toBe(200);
      const { token: token1 } = await login1.json();

      // Enroll requires currentPassword
      const enrollMissing = await fetch(`${ctx.baseUrl}/api/admin/mfa/enroll`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token1}` },
        body: JSON.stringify({}),
      });
      expect(enrollMissing.status).toBe(400);

      const enrollWrong = await fetch(`${ctx.baseUrl}/api/admin/mfa/enroll`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token1}` },
        body: JSON.stringify({ currentPassword: 'WrongPassword!' }),
      });
      expect(enrollWrong.status).toBe(401);

      const enrollOk = await fetch(`${ctx.baseUrl}/api/admin/mfa/enroll`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token1}` },
        body: JSON.stringify({ currentPassword: 'EnvStrongPassword#2026!' }),
      });
      expect(enrollOk.status).toBe(200);
      const { secret } = await enrollOk.json();

      const stepNow = Math.floor(Date.now() / 1000 / 30);
      const confirmRes = await fetch(`${ctx.baseUrl}/api/admin/mfa/confirm`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token1}` },
        body: JSON.stringify({ code: computeTotpCode(secret, stepNow) }),
      });
      expect(confirmRes.status).toBe(200);
      const { recoveryCodes } = await confirmRes.json();

      // Env admin login now enforces MFA
      const loginNoMfa = await fetch(`${ctx.baseUrl}/api/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'env_admin', password: 'EnvStrongPassword#2026!' }),
      });
      expect(loginNoMfa.status).toBe(401);
      expect((await loginNoMfa.json()).mfaRequired).toBe(true);

      // Login with recovery code succeeds
      const loginMfa = await fetch(`${ctx.baseUrl}/api/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: 'env_admin',
          password: 'EnvStrongPassword#2026!',
          recoveryCode: recoveryCodes[0],
        }),
      });
      expect(loginMfa.status).toBe(200);
      const { token: token2 } = await loginMfa.json();

      // Concurrent disable with the same recovery code yields [200, 409]
      const [d1, d2] = await Promise.all([
        fetch(`${ctx.baseUrl}/api/admin/mfa/disable`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token2}` },
          body: JSON.stringify({
            currentPassword: 'EnvStrongPassword#2026!',
            recoveryCode: recoveryCodes[1],
          }),
        }),
        fetch(`${ctx.baseUrl}/api/admin/mfa/disable`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token2}` },
          body: JSON.stringify({
            currentPassword: 'EnvStrongPassword#2026!',
            recoveryCode: recoveryCodes[1],
          }),
        }),
      ]);
      const disableStatuses = [d1.status, d2.status].sort();
      expect(disableStatuses[0]).toBe(200);
      expect([401, 409]).toContain(disableStatuses[1]);

      // Prior sessions revoked via persistent envAdminSecurityState.sessionVersion
      expect(ctx.store.getSnapshot().envAdminSecurityState?.sessionVersion).toBeGreaterThan(1);
      const verifyOld = await fetch(`${ctx.baseUrl}/api/admin/verify`, {
        headers: { Authorization: `Bearer ${token1}` },
      });
      expect(verifyOld.status).toBe(401);
    } finally {
      await ctx.close();
    }
  });

  it('enforces per-account lockout on /api/admin/mfa/reset after repeated wrong passwords', async () => {
    process.env.NODE_ENV = 'test';
    process.env.ADMIN_SESSION_SECRET = 'lockout-test-session-secret-32-chars!!!!!';
    process.env.ADMIN_MFA_ENCRYPTION_KEY = 'lockout-test-mfa-encryption-key-32-chars!';
    delete process.env.ADMIN_USERNAME;
    delete process.env.ADMIN_PASSWORD;

    const ctx = await startTempApp();
    try {
      const admin = await setupLocalAdmin(ctx.baseUrl, 'lockout_admin', 'StrongPassword#2026!');
      let lastStatus = 0;
      for (let i = 0; i < 6; i++) {
        const res = await fetch(`${ctx.baseUrl}/api/admin/mfa/reset`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${admin.token}` },
          body: JSON.stringify({ currentPassword: 'WrongPassword!' }),
        });
        lastStatus = res.status;
      }
      expect(lastStatus).toBe(429);
    } finally {
      await ctx.close();
    }
  });

  it('treats bare Easypaisa responseCode 0000 without explicit PAID/SETTLED status as pending', async () => {
    process.env.EASYPAISA_ENV = 'sandbox';
    process.env.EASYPAISA_STORE_ID = 'EP_STORE_TEST';
    process.env.EASYPAISA_USERNAME = 'ep_user';
    process.env.EASYPAISA_PASSWORD = 'ep_password';

    vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      new Response(
        JSON.stringify({
          responseCode: '0000',
          orderId: 'NCH-EP-0000',
          storeId: 'EP_STORE_TEST',
          transactionAmount: '5000.00',
          currency: 'PKR',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const initRes = await initiateEasypaisaMA({
      merchantTxnRef: 'NCH-EP-0000',
      amountPkr: 5000,
      mobileAccountNo: '03451234567',
    });
    expect(initRes.outcome).toBe('pending');

    const inqRes = await inquireEasypaisaTransaction('NCH-EP-0000');
    expect(inqRes.outcome).toBe('pending');
  });

  it('rejects Easypaisa callback missing currency and duplicate replay on unpaid orders', async () => {
    process.env.NODE_ENV = 'test';
    process.env.ADMIN_SESSION_SECRET = 'callback-test-session-secret-32-chars!!!!';
    process.env.EASYPAISA_ENV = 'sandbox';
    process.env.EASYPAISA_STORE_ID = 'EP_STORE_CB';
    process.env.EASYPAISA_USERNAME = 'ep_user';
    process.env.EASYPAISA_PASSWORD = 'ep_password';
    process.env.EASYPAISA_WEBHOOK_SECRET = 'ep_webhook_secret_32_chars_min!!!!';

    const ctx = await startTempApp();
    try {
      const prod = getSampleProduct(ctx.store);
      const created = await ctx.orderService.placeAuthoritativeOrder({
        customer: { fullName: 'Callback Tester', phone: '03001234567', city: 'Rawalpindi', address: 'Paris Bazaar' },
        items: [{ productId: prod.id, quantity: 1 }],
        paymentMethod: 'EasyPaisa',
        isApiGatewayInitiation: true,
      });

      const txRef = `EP-CB-${Date.now()}`;
      await ctx.store.withMutation((state) => {
        const tx = state.paymentTransactions.find((t) => t.orderId === created.order.id);
        if (tx) {
          tx.merchantTxnRef = txRef;
          tx.provider = 'Easypaisa REST API v4';
        }
      });
      const origFetch = globalThis.fetch;
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
        const url = String(input);
        if (url.includes('easypaystg.easypaisa.com.pk')) {
          return new Response(
            JSON.stringify({
              orderId: txRef,
              storeId: 'EP_STORE_CB',
              transactionId: 'EP-TXN-NO-CURR',
              transactionStatus: 'PAID',
              responseCode: '0000',
              transactionAmount: created.order.total.toFixed(2),
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return origFetch(input, init);
      });

      const missingCurrPayload = JSON.stringify({
        orderId: txRef,
        storeId: 'EP_STORE_CB',
        transactionStatus: 'PAID',
        responseCode: '0000',
        transactionAmount: created.order.total.toFixed(2),
      });
      const r1 = await fetch(`${ctx.baseUrl}/api/payments/easypaisa/callback`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-easypaisa-signature': signEasypaisaBody(missingCurrPayload, process.env.EASYPAISA_WEBHOOK_SECRET),
        },
        body: missingCurrPayload,
      });
      expect(r1.status).toBe(422);
      expect((await r1.json()).error).toBe('CURRENCY_MISMATCH');

      // Replaying the exact same signed payload on an unpaid order is rejected with 409
      const r2 = await fetch(`${ctx.baseUrl}/api/payments/easypaisa/callback`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-easypaisa-signature': signEasypaisaBody(missingCurrPayload, process.env.EASYPAISA_WEBHOOK_SECRET),
        },
        body: missingCurrPayload,
      });
      expect(r2.status).toBe(409);
      expect((await r2.json()).error).toBe('DUPLICATE_CALLBACK_REPLAY');
    } finally {
      await ctx.close();
    }
  });

  it('prevents Partially Paid -> Failed transition and unmatched merchantTxnRef fallback', async () => {
    expect(canTransitionPaymentTxStatus('Partially Paid', 'Failed')).toBe(false);
    expect(canTransitionPaymentTxStatus('Partially Paid', 'Settled')).toBe(true);

    const ctx = await startTempApp();
    try {
      const prod = getSampleProduct(ctx.store);
      const created = await ctx.orderService.placeAuthoritativeOrder({
        customer: { fullName: 'Unmatched Ref Tester', phone: '03001234567', city: 'Rawalpindi', address: 'Paris Bazaar' },
        items: [{ productId: prod.id, quantity: 1 }],
        paymentMethod: 'EasyPaisa',
        isApiGatewayInitiation: true,
      });
      const origTxStatus = ctx.store
        .getSnapshot()
        .paymentTransactions.find((t) => t.orderId === created.order.id)?.status;
      expect(origTxStatus).toBeDefined();

      // Call callback for an unrelated/unmatched merchantTxnRef
      const payload = JSON.stringify({
        orderId: created.order.id,
        merchantTxnRef: 'UNMATCHED-REF-999',
        storeId: 'EP_STORE_CB',
        transactionStatus: 'PAID',
        responseCode: '0000',
        transactionAmount: created.order.total.toFixed(2),
        currency: 'PKR',
      });
      process.env.EASYPAISA_STORE_ID = 'EP_STORE_CB';
      process.env.EASYPAISA_WEBHOOK_SECRET = 'ep_webhook_secret_32_chars_min!!!!';
      await fetch(`${ctx.baseUrl}/api/payments/easypaisa/callback`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-easypaisa-signature': signEasypaisaBody(payload, process.env.EASYPAISA_WEBHOOK_SECRET),
        },
        body: payload,
      });

      const refreshedStatus = ctx.store
        .getSnapshot()
        .paymentTransactions.find((t) => t.orderId === created.order.id)?.status;
      expect(refreshedStatus).toBe(origTxStatus);
    } finally {
      await ctx.close();
    }
  });

  it('supports HMAC trackingToken and returns uniform 403 on track and payment status endpoints', async () => {
    process.env.ADMIN_SESSION_SECRET = 'tracking-token-secret-key-min-32-chars!!';
    const ctx = await startTempApp();
    try {
      const prod = getSampleProduct(ctx.store);
      const orderRes = await fetch(`${ctx.baseUrl}/api/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customer: { fullName: 'Token Patron', phone: '03009876543', city: 'Lahore', address: 'Model Town' },
          items: [{ productId: prod.id, quantity: 1 }],
          paymentMethod: 'Cash on Delivery',
        }),
      });
      expect(orderRes.status).toBe(201);
      const { order, trackingToken } = await orderRes.json();
      expect(trackingToken).toBeTruthy();

      const okTrack = await fetch(
        `${ctx.baseUrl}/api/orders/track/${order.id}?trackingToken=${encodeURIComponent(trackingToken)}`
      );
      expect(okTrack.status).toBe(200);

      const tamperedTrack = await fetch(
        `${ctx.baseUrl}/api/orders/track/${order.id}?trackingToken=${encodeURIComponent(`${trackingToken}x`)}`
      );
      const missingTrack = await fetch(
        `${ctx.baseUrl}/api/orders/track/NCH-70-DEADBEEF?trackingToken=${encodeURIComponent(trackingToken)}`
      );
      expect(tamperedTrack.status).toBe(403);
      expect(missingTrack.status).toBe(403);
      expect((await tamperedTrack.json()).error).toBe((await missingTrack.json()).error);

      const wrongStatus = await fetch(`${ctx.baseUrl}/api/payments/status/${order.id}?phone=1111`);
      const missingStatus = await fetch(`${ctx.baseUrl}/api/payments/status/NCH-70-DEADBEEF?phone=1111`);
      expect(wrongStatus.status).toBe(403);
      expect(missingStatus.status).toBe(403);
      expect((await wrongStatus.json()).error).toBe((await missingStatus.json()).error);
    } finally {
      await ctx.close();
    }
  });

  it('expires abandoned unpaid online orders and restocks inventory while skipping COD and paid orders', async () => {
    const ctx = await startTempApp();
    try {
      const prod = getSampleProduct(ctx.store);
      const initialStock = prod.stockQuantity ?? 10;

      const online = await ctx.orderService.placeAuthoritativeOrder({
        customer: { fullName: 'Online Pending', phone: '03001111111', city: 'Rawalpindi', address: 'Raja Bazar' },
        items: [{ productId: prod.id, quantity: 2 }],
        paymentMethod: 'EasyPaisa',
        isApiGatewayInitiation: true,
      });
      const cod = await ctx.orderService.placeAuthoritativeOrder({
        customer: { fullName: 'COD Safe', phone: '03002222222', city: 'Rawalpindi', address: 'Saddar' },
        items: [{ productId: prod.id, quantity: 1 }],
        paymentMethod: 'Cash on Delivery',
      });

      const oldIso = new Date(Date.now() - 120 * 60 * 1000).toISOString();
      await ctx.store.withMutation((state) => {
        const o1 = state.orders.find((o) => o.id === online.order.id)!;
        const o2 = state.orders.find((o) => o.id === cod.order.id)!;
        o1.date = oldIso;
        o2.date = oldIso;
      });

      const sweep = await ctx.orderService.expireAbandonedPendingOrders({ maxAgeMinutes: 60, actor: 'test-sweeper' });
      expect(sweep.expiredCount).toBe(1);
      expect(sweep.expiredOrderIds).toContain(online.order.id);
      expect(sweep.expiredOrderIds).not.toContain(cod.order.id);

      const refreshedOnline = ctx.store.getSnapshot().orders.find((o) => o.id === online.order.id)!;
      const refreshedCod = ctx.store.getSnapshot().orders.find((o) => o.id === cod.order.id)!;
      expect(refreshedOnline.status).toBe('Cancelled');
      expect(refreshedOnline.paymentDetails?.paymentStatus).toBe('Expired');
      expect(refreshedCod.status).not.toBe('Cancelled');

      const refreshedProd = ctx.store.getSnapshot().products.find((p) => p.id === prod.id)!;
      expect(refreshedProd.stockQuantity).toBe(initialStock - 1);
      expect(
        ctx.store
          .getSnapshot()
          .stockMovements.some((m) => m.referenceId === online.order.id && m.type === 'cancel_restock' && m.delta === 2)
      ).toBe(true);
    } finally {
      await ctx.close();
    }
  });

  it('blocks mass assignment on settings/products, forces unverified reviews, and checks product existence', async () => {
    delete process.env.ADMIN_USERNAME;
    delete process.env.ADMIN_PASSWORD;
    const ctx = await startTempApp();
    try {
      const admin = await setupLocalAdmin(ctx.baseUrl, 'mass_admin', 'StrongPassword#2026!');

      const settingsRes = await fetch(`${ctx.baseUrl}/api/admin/settings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${admin.token}` },
        body: JSON.stringify({
          storeName: 'Niaz Cloth House',
          injectedEvilField: 'should-not-persist',
          __proto__: { polluted: true },
        }),
      });
      expect(settingsRes.status).toBe(200);
      expect((ctx.store.getSnapshot().storeSettings as any).injectedEvilField).toBeUndefined();

      const prodRes = await fetch(`${ctx.baseUrl}/api/inventory/products`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${admin.token}` },
        body: JSON.stringify({
          title: 'Test Allowlist Fabric',
          price: 4500,
          category: 'Men',
          fabric: 'Boski',
          injectedProductFlag: 'bad',
        }),
      });
      expect([200, 201]).toContain(prodRes.status);
      const createdProd = await prodRes.json();
      const storedProd = ctx.store.getSnapshot().products.find((p) => p.id === (createdProd.product?.id || createdProd.id));
      expect((storedProd as any)?.injectedProductFlag).toBeUndefined();

      const badReview = await fetch(`${ctx.baseUrl}/api/reviews`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ productId: 'non-existent-id', authorName: 'Ali', rating: 5, comment: 'Great!' }),
      });
      expect(badReview.status).toBe(404);

      const prod = getSampleProduct(ctx.store);
      const okReview = await fetch(`${ctx.baseUrl}/api/reviews`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          productId: prod.id,
          authorName: 'Ali',
          rating: 5,
          comment: 'Very soft fabric',
          verified: true,
          verifiedBuyer: true,
        }),
      });
      expect(okReview.status).toBe(201);
      const reviewJson = await okReview.json();
      expect(reviewJson.verified).toBe(false);
      expect(reviewJson.verifiedBuyer).toBe(false);
    } finally {
      await ctx.close();
    }
  });

  it('prevents duplicate manual refund reference reuse and logs flagged on repeat confirmation', async () => {
    delete process.env.ADMIN_USERNAME;
    delete process.env.ADMIN_PASSWORD;
    const ctx = await startTempApp();
    try {
      const admin = await setupLocalAdmin(ctx.baseUrl, 'refund_admin', 'StrongPassword#2026!');
      const prod = getSampleProduct(ctx.store);
      const orderA = await ctx.orderService.placeAuthoritativeOrder({
        customer: { fullName: 'Refund A', phone: '03001112223', city: 'Rawalpindi', address: 'Paris Bazaar' },
        items: [{ productId: prod.id, quantity: 1 }],
        paymentMethod: 'EasyPaisa',
        isApiGatewayInitiation: true,
      });
      const orderB = await ctx.orderService.placeAuthoritativeOrder({
        customer: { fullName: 'Refund B', phone: '03001112224', city: 'Rawalpindi', address: 'Paris Bazaar' },
        items: [{ productId: prod.id, quantity: 1 }],
        paymentMethod: 'EasyPaisa',
        isApiGatewayInitiation: true,
      });

      await ctx.store.withMutation((state) => {
        for (const oid of [orderA.order.id, orderB.order.id]) {
          const o = state.orders.find((x) => x.id === oid)!;
          o.status = 'Confirmed';
          o.verifiedAmountReceivedPkr = o.total;
          o.paymentDetails = {
            ...(o.paymentDetails || {}),
            paymentStatus: 'Paid',
            verifiedAmountReceivedPkr: o.total,
          };
          const tx = state.paymentTransactions.find((t) => t.orderId === oid);
          if (tx) {
            tx.status = 'Settled';
            tx.amountPkr = o.total;
            tx.verifiedAmountReceivedPkr = o.total;
          }
        }
      });

      const reqA = await fetch(`${ctx.baseUrl}/api/payments/refunds`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${admin.token}` },
        body: JSON.stringify({
          orderId: orderA.order.id,
          amountPkr: orderA.order.total,
          reason: 'Customer request',
          idempotencyKey: 'ref-a-1',
        }),
      });
      expect(reqA.status).toBe(201);
      const { refund: refundA } = await reqA.json();

      const reqB = await fetch(`${ctx.baseUrl}/api/payments/refunds`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${admin.token}` },
        body: JSON.stringify({
          orderId: orderB.order.id,
          amountPkr: orderB.order.total,
          reason: 'Customer request',
          idempotencyKey: 'ref-b-1',
        }),
      });
      expect(reqB.status).toBe(201);
      const { refund: refundB } = await reqB.json();

      const confA = await fetch(`${ctx.baseUrl}/api/payments/refunds/${refundA.id}/confirm`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${admin.token}` },
        body: JSON.stringify({ confirmationRef: 'BANK-REF-777' }),
      });
      expect(confA.status).toBe(200);

      // Reusing BANK-REF-777 on refundB must fail with 409
      const dupRef = await fetch(`${ctx.baseUrl}/api/payments/refunds/${refundB.id}/confirm`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${admin.token}` },
        body: JSON.stringify({ confirmationRef: 'bank-ref-777' }),
      });
      expect(dupRef.status).toBe(409);

      // Re-confirming refundA with a different ref must emit flagged/WARN (logged via console.info as structured JSON)
      const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => {});
      const reConf = await fetch(`${ctx.baseUrl}/api/payments/refunds/${refundA.id}/confirm`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${admin.token}` },
        body: JSON.stringify({ confirmationRef: 'BANK-REF-DIFFERENT' }),
      });
      expect(reConf.status).toBe(200);
      const flaggedLog = infoSpy.mock.calls
        .map((c) => String(c[0] || ''))
        .find((line) => line.includes('"event":"refund_outcome"'));
      expect(flaggedLog).toBeTruthy();
      expect(flaggedLog).toContain('"level":"WARN"');
      expect(flaggedLog).toContain('"outcome":"flagged"');
      expect(flaggedLog).not.toContain('BANK-REF-DIFFERENT');
    } finally {
      await ctx.close();
    }
  });

  it('enforces strict CSP without unsafe-inline scripts, clean index.html, and logger redaction rules', () => {
    const html = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');
    expect(html).not.toMatch(/onload\s*=/i);
    expect(html).toContain('/pwa-init.js');
    // Allow non-executable JSON-LD structured data while forbidding inline executable <script> tags
    expect(html).not.toMatch(/<script(?![^>]*\bsrc=)(?![^>]*type=["']application\/ld\+json["'])[^>]*>/i);

    process.env.NODE_ENV = 'production';
    const headers: Record<string, string> = {};
    securityHeadersMiddleware(
      { path: '/', secure: true, get: () => 'niazclothhouse.com' } as any,
      { setHeader: (k: string, v: string) => { headers[k] = v; } } as any,
      () => {}
    );
    const csp = headers['Content-Security-Policy'] || '';
    const scriptSrc = csp.split(';').find((d) => d.trim().startsWith('script-src')) || '';
    expect(scriptSrc).not.toContain("'unsafe-inline'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(headers['X-Frame-Options']).toBe('DENY');

    // Logger preserves recoveryCodesRemaining, redacts Bearer/JWT/CNIC, and rejects non-UUID X-Request-Id
    const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => {});
    const record = logSecurityEvent({
      event: 'admin_mfa_recovery_used',
      outcome: 'success',
      correlationId: 'not-a-uuid',
      metadata: {
        recoveryCodesRemaining: 7,
        note: 'Authorization Bearer abc.def.ghi token eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3OCJ9.c2lnbmF0dXJl cnic 37405-1234567-1',
      },
    });
    expect(record.correlationId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-/);
    expect(record.metadata?.recoveryCodesRemaining).toBe(7);
    expect(String(record.metadata?.note)).not.toContain('abc.def.ghi');
    expect(String(record.metadata?.note)).not.toContain('eyJhbGciOiJIUzI1NiJ9');
    expect(String(record.metadata?.note)).not.toContain('37405-1234567-1');
    expect(infoSpy).toHaveBeenCalledTimes(1);

    const reqMock: any = { headers: { 'x-request-id': 'bad-injected-id' } };
    const resMock: any = { setHeader: vi.fn() };
    requestCorrelationMiddleware(reqMock, resMock, () => {});
    expect(reqMock.correlationId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-/);
  });
});
