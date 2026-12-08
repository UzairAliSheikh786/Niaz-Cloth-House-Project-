import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createNchApp } from '../server/app.ts';

async function startTestServer(options: { disableRateLimits?: boolean } = {}) {
  const tmpFile = path.join(
    os.tmpdir(),
    `nch-sec-test-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.json`
  );
  const { app, store } = createNchApp({
    dataFilePath: tmpFile,
    disableRateLimits: options.disableRateLimits ?? true,
  });
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as { port: number };
  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    tmpFile,
    store,
    close: async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    },
  };
}

describe('Security Integration Tests: Auth, CSRF, IDOR, Server Pricing & Uploads', () => {
  let ctx: Awaited<ReturnType<typeof startTestServer>>;
  const uploadedCleanupPaths: string[] = [];
  let adminCookie = '';
  let adminCsrf = '';

  beforeAll(async () => {
    delete process.env.ADMIN_USERNAME;
    delete process.env.ADMIN_PASSWORD;
    delete process.env.PAYFAST_MERCHANT_ID;
    delete process.env.PAYMENT_WEBHOOK_SECRET;
    process.env.ADMIN_SESSION_SECRET = 'test-session-secret-key-min-32-chars!!';
    ctx = await startTestServer({ disableRateLimits: true });
  });

  afterAll(async () => {
    for (const p of uploadedCleanupPaths) {
      if (fs.existsSync(p)) fs.unlinkSync(p);
    }
    await ctx.close();
  });

  it('rejects unauthenticated access to protected admin APIs with 401', async () => {
    const ordersRes = await fetch(`${ctx.baseUrl}/api/orders`);
    expect(ordersRes.status).toBe(401);

    const invRes = await fetch(`${ctx.baseUrl}/api/inventory/overview`);
    expect(invRes.status).toBe(401);

    const diagRes = await fetch(`${ctx.baseUrl}/api/diagnostics`);
    expect(diagRes.status).toBe(401);
  });

  it('claims initial admin account, sets HttpOnly cookie, enforces CSRF, and revokes on logout', async () => {
    const setupRes = await fetch(`${ctx.baseUrl}/api/admin/setup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'uzairadmin',
        password: 'StrongPassword#1970',
        fullName: 'Uzair Admin',
      }),
    });
    expect(setupRes.status).toBe(201);
    const setupJson = await setupRes.json();
    expect(setupJson.success).toBe(true);
    expect(typeof setupJson.csrfToken).toBe('string');
    const setCookieHeader = setupRes.headers.get('set-cookie') || '';
    expect(setCookieHeader.toLowerCase()).toContain('httponly');
    adminCookie = setCookieHeader.split(';')[0];
    adminCsrf = setupJson.csrfToken;

    // Duplicate setup must return 409
    const dupRes = await fetch(`${ctx.baseUrl}/api/admin/setup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'attacker', password: 'Password123' }),
    });
    expect(dupRes.status).toBe(409);

    // Cookie mutation without X-CSRF-Token must fail with 403
    const noCsrfRes = await fetch(`${ctx.baseUrl}/api/inventory/adjust`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: adminCookie,
        Origin: ctx.baseUrl,
      },
      body: JSON.stringify({ productId: 'nch-shahi-01', delta: 1, note: 'No CSRF test' }),
    });
    expect(noCsrfRes.status).toBe(403);

    // Cookie mutation WITH matching X-CSRF-Token and Origin must succeed
    const withCsrfRes = await fetch(`${ctx.baseUrl}/api/inventory/adjust`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: adminCookie,
        'X-CSRF-Token': adminCsrf,
        Origin: ctx.baseUrl,
      },
      body: JSON.stringify({ productId: 'nch-shahi-01', delta: 1, note: 'Valid CSRF test' }),
    });
    expect(withCsrfRes.status).toBe(200);

    // Logout must revoke session token immediately
    const logoutRes = await fetch(`${ctx.baseUrl}/api/admin/logout`, {
      method: 'POST',
      headers: { Cookie: adminCookie },
    });
    expect(logoutRes.status).toBe(200);

    const postLogoutRes = await fetch(`${ctx.baseUrl}/api/orders`, {
      headers: { Cookie: adminCookie },
    });
    expect(postLogoutRes.status).toBe(401);

    // Re-login cleanly for remaining tests
    const loginRes = await fetch(`${ctx.baseUrl}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'uzairadmin', password: 'StrongPassword#1970' }),
    });
    expect(loginRes.status).toBe(200);
    const loginJson = await loginRes.json();
    adminCookie = (loginRes.headers.get('set-cookie') || '').split(';')[0];
    adminCsrf = loginJson.csrfToken;
  });

  it('prevents IDOR order tracking lookups and computes prices authoritatively on the server', async () => {
    const product = ctx.store.getSnapshot().products[0];
    const orderRes = await fetch(`${ctx.baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customer: {
          fullName: 'Saad Khan',
          phone: '0334-1122334',
          address: 'Street 9, Chaklala Scheme III',
          city: 'Rawalpindi',
        },
        items: [
          {
            productId: product.id,
            quantity: 1,
            price: 1, // Attempted price tampering (PKR 1)
          },
        ],
        paymentMethod: 'Cash on Delivery',
        subtotal: 1,
        total: 1,
      }),
    });
    expect(orderRes.status).toBe(201);
    const orderJson = await orderRes.json();
    // Server must ignore PKR 1 tampering and use authoritative catalog price
    expect(orderJson.order.subtotal).toBe(product.price);
    expect(orderJson.order.total).toBeGreaterThanOrEqual(product.price);

    const orderId = orderJson.order.id;

    // Missing phone -> 400 VERIFICATION_REQUIRED
    const trackNoPhone = await fetch(`${ctx.baseUrl}/api/orders/track/${encodeURIComponent(orderId)}`);
    expect(trackNoPhone.status).toBe(400);

    // Wrong phone -> 403
    const trackWrongPhone = await fetch(
      `${ctx.baseUrl}/api/orders/track/${encodeURIComponent(orderId)}?phone=03009999999`
    );
    expect(trackWrongPhone.status).toBe(403);

    // Matching phone -> 200 with PII stripped (no full address or phone leaked)
    const trackOk = await fetch(
      `${ctx.baseUrl}/api/orders/track/${encodeURIComponent(orderId)}?phone=03341122334`
    );
    expect(trackOk.status).toBe(200);
    const trackData = await trackOk.json();
    expect(trackData.id).toBe(orderId);
    expect(trackData.city).toBe('Rawalpindi');
    expect((trackData as any).customer).toBeUndefined();
  });

  it('rejects unconfigured online Credit/Debit Card orders with 501', async () => {
    const product = ctx.store.getSnapshot().products[0];
    const cardRes = await fetch(`${ctx.baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customer: {
          fullName: 'Bilal Tariq',
          phone: '0321-5566778',
          address: 'Phase 7 Bahria Town',
          city: 'Rawalpindi',
        },
        items: [{ productId: product.id, quantity: 1 }],
        paymentMethod: 'Online Payment Gateway (Debit/Credit Card)',
      }),
    });
    expect(cardRes.status).toBe(501);
  });

  it('blocks SVG/spoofed uploads and reflected XSS tokens, accepts genuine PNG magic bytes', async () => {
    // Reject SVG payload
    const svgBase64 = Buffer.from('<svg onload="alert(1)"></svg>').toString('base64');
    const svgRes = await fetch(`${ctx.baseUrl}/api/admin/upload-image`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: adminCookie,
        'X-CSRF-Token': adminCsrf,
        Origin: ctx.baseUrl,
      },
      body: JSON.stringify({
        imageData: `data:image/svg+xml;base64,${svgBase64}`,
        filename: '../../evil.svg',
      }),
    });
    expect(svgRes.status).toBe(415);

    // Reject disguised executable bytes claiming image/png
    const fakePngBase64 = Buffer.from('#!/bin/sh\necho pwned\n').toString('base64');
    const spoofRes = await fetch(`${ctx.baseUrl}/api/admin/upload-image`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: adminCookie,
        'X-CSRF-Token': adminCsrf,
        Origin: ctx.baseUrl,
      },
      body: JSON.stringify({
        imageData: `data:image/png;base64,${fakePngBase64}`,
        filename: 'spoof.png',
      }),
    });
    expect(spoofRes.status).toBe(415);

    // Accept genuine PNG magic signature
    const genuinePngHeader = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    ]);
    const validRes = await fetch(`${ctx.baseUrl}/api/admin/upload-image`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: adminCookie,
        'X-CSRF-Token': adminCsrf,
        Origin: ctx.baseUrl,
      },
      body: JSON.stringify({
        imageData: `data:image/png;base64,${genuinePngHeader.toString('base64')}`,
        filename: '../../../valid_swatch.png',
      }),
    });
    expect(validRes.status).toBe(201);
    const validJson = await validRes.json();
    expect(validJson.filename).not.toContain('..');
    uploadedCleanupPaths.push(path.resolve(process.cwd(), 'public', 'images', validJson.filename));

    // Reject reflected XSS in /google:token.html (encoded so Express matches single :token segment)
    const xssRes = await fetch(`${ctx.baseUrl}/google${encodeURIComponent('<script>alert(1)</script>')}.html`);
    expect(xssRes.status).toBe(400);
  });

  it('enforces brute-force lockout / rate limiting on repeated wrong admin logins', async () => {
    const rateCtx = await startTestServer({ disableRateLimits: false });
    try {
      await fetch(`${rateCtx.baseUrl}/api/admin/setup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'locktest', password: 'StrongPassword123' }),
      });

      let got429 = false;
      for (let i = 0; i < 7; i++) {
        const res = await fetch(`${rateCtx.baseUrl}/api/admin/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: 'locktest', password: 'wrong-password' }),
        });
        if (res.status === 429) {
          got429 = true;
          break;
        }
      }
      expect(got429).toBe(true);
    } finally {
      await rateCtx.close();
    }
  });
});
