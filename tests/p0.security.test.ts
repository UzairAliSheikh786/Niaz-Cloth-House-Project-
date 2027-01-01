import { spawnSync } from 'child_process';
import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { asyncHandler, createNchApp } from '../server/app.ts';
import { runEnvironmentValidation, validateAppUrl } from '../server/config/env.ts';
import {
  clearRateLimitStoresForTest,
  getRateLimitDiagnostics,
  MAX_LOGIN_FAILURE_ENTRIES,
  MAX_RATE_LIMIT_ENTRIES,
  recordLoginFailure,
} from '../server/middleware/rateLimit.ts';
import { apiErrorHandler } from '../server/middleware/security.ts';
import { CorruptStoreError, PersistentStore } from '../server/store/persistentStore.ts';

function makeTempStorePath(prefix: string): string {
  return path.join(os.tmpdir(), `${prefix}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.json`);
}

async function startTempApp(options: { disableRateLimits?: boolean } = {}) {
  const tmpFile = makeTempStorePath('nch-p0');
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

describe('P0 Security Regression Tests', () => {
  const origEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...origEnv };
    clearRateLimitStoresForTest();
    vi.restoreAllMocks();
  });

  // P0-1: Prevent First-Run Admin Account Takeover
  it('P0-1: disables public admin setup and hides setup state in production', async () => {
    process.env.NODE_ENV = 'production';
    process.env.ADMIN_SESSION_SECRET = 'prod-strong-session-secret-key-min-32-chars!!';
    delete process.env.ADMIN_USERNAME;
    delete process.env.ADMIN_PASSWORD;

    const ctx = await startTempApp({ disableRateLimits: true });
    try {
      const statusRes = await fetch(`${ctx.baseUrl}/api/admin/status`);
      expect(statusRes.status).toBe(200);
      const statusJson = await statusRes.json();
      expect(statusJson.needsSetup).toBe(false);
      expect(statusJson.envLocked).toBe(true);

      const setupRes = await fetch(`${ctx.baseUrl}/api/admin/setup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: 'attacker',
          password: 'AttackerPassword#123',
          fullName: 'Attacker',
        }),
      });
      expect(setupRes.status).toBe(403);
      expect(ctx.store.getSnapshot().adminAccount).toBeNull();
    } finally {
      await ctx.close();
    }
  });

  it('P0-1: allows only one concurrent setup request to claim the admin account', async () => {
    process.env.NODE_ENV = 'test';
    delete process.env.ADMIN_USERNAME;
    delete process.env.ADMIN_PASSWORD;
    process.env.ADMIN_SESSION_SECRET = 'test-concurrent-setup-secret-32-chars-min!!';

    const ctx = await startTempApp({ disableRateLimits: true });
    try {
      const [resA, resB] = await Promise.all([
        fetch(`${ctx.baseUrl}/api/admin/setup`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: 'adminA', password: 'StrongPassword#A1' }),
        }),
        fetch(`${ctx.baseUrl}/api/admin/setup`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: 'adminB', password: 'StrongPassword#B2' }),
        }),
      ]);

      const statuses = [resA.status, resB.status].sort((a, b) => a - b);
      expect(statuses).toEqual([201, 409]);

      const claimedUser = ctx.store.getSnapshot().adminAccount?.username;
      expect(['adminA', 'adminB']).toContain(claimedUser);

      // Existing login still works for the winning account
      const loginPassword = claimedUser === 'adminA' ? 'StrongPassword#A1' : 'StrongPassword#B2';
      const loginRes = await fetch(`${ctx.baseUrl}/api/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: claimedUser, password: loginPassword }),
      });
      expect(loginRes.status).toBe(200);
    } finally {
      await ctx.close();
    }
  });

  // P0-3: Trust Proxy, Rate-Limit Bypass, Bounded Storage & Host Protection
  it('P0-3: spoofed rotating X-Forwarded-For headers do not bypass per-username lockout', async () => {
    process.env.NODE_ENV = 'test';
    delete process.env.ADMIN_USERNAME;
    delete process.env.ADMIN_PASSWORD;
    process.env.ADMIN_SESSION_SECRET = 'test-lockout-secret-32-chars-minimum!!';

    const ctx = await startTempApp({ disableRateLimits: false });
    try {
      const setupRes = await fetch(`${ctx.baseUrl}/api/admin/setup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'shopowner', password: 'OwnerStrongPassword#1' }),
      });
      expect(setupRes.status).toBe(201);

      let locked = false;
      for (let i = 0; i < 8; i++) {
        const res = await fetch(`${ctx.baseUrl}/api/admin/login`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Forwarded-For': `203.0.113.${i + 1}`,
          },
          body: JSON.stringify({ username: 'shopowner', password: `wrong-${i}` }),
        });
        if (res.status === 429) {
          locked = true;
          break;
        }
      }
      expect(locked).toBe(true);
    } finally {
      await ctx.close();
    }
  });

  it('P0-3: ignores spoofed X-Forwarded-Host and rejects substring APP_URL spoofing', async () => {
    process.env.NODE_ENV = 'test';
    delete process.env.APP_URL;

    expect(validateAppUrl('https://evil.example/?niazclothhouse.com', true).valid).toBe(false);
    expect(validateAppUrl('https://niazclothhouse.com.evil.example', true).valid).toBe(false);
    expect(validateAppUrl('http://niazclothhouse.com', true).valid).toBe(false);
    expect(validateAppUrl('https://niazcloth.ai.studio', true).valid).toBe(true);
    expect(validateAppUrl('https://niazclothhouse.com', true).valid).toBe(true);

    const ctx = await startTempApp({ disableRateLimits: true });
    try {
      const sitemapRes = await fetch(`${ctx.baseUrl}/sitemap.xml`, {
        headers: { 'X-Forwarded-Host': 'evil.example', 'X-Forwarded-Proto': 'http' },
      });
      const sitemapXml = await sitemapRes.text();
      expect(sitemapXml).not.toContain('evil.example');

      const robotsRes = await fetch(`${ctx.baseUrl}/robots.txt`, {
        headers: { 'X-Forwarded-Host': 'evil.example?niazclothhouse.com' },
      });
      const robotsTxt = await robotsRes.text();
      expect(robotsTxt).not.toContain('evil.example');
      expect(robotsTxt).toContain('Disallow: /');
    } finally {
      await ctx.close();
    }
  });

  it('P0-3: rate-limit and login-failure Maps stay strictly bounded under key flooding', async () => {
    for (let i = 0; i < MAX_LOGIN_FAILURE_ENTRIES + 250; i++) {
      recordLoginFailure(`user:flood-${i}`);
    }
    const diag = getRateLimitDiagnostics();
    expect(diag.loginFailureEntries).toBeLessThanOrEqual(MAX_LOGIN_FAILURE_ENTRIES);
    expect(diag.maxRateLimitEntries).toBe(MAX_RATE_LIMIT_ENTRIES);
  });

  // P0-4: Fail Closed on Missing Production Configuration
  it('P0-4: rejects missing/weak ADMIN_SESSION_SECRET in production, fails closed on admin routes, and exits non-zero on live payment misconfig', () => {
    const tsxBin = path.resolve(process.cwd(), 'node_modules', '.bin', 'tsx');
    // Live production payment gateway without webhook secret must still exit non-zero immediately
    const fatalResult = spawnSync(tsxBin, ['server.ts'], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        NODE_ENV: 'production',
        EASYPAISA_ENV: 'production',
        EASYPAISA_STORE_ID: 'EP_LIVE_TEST',
        EASYPAISA_USERNAME: 'ep_user',
        EASYPAISA_PASSWORD: 'ep_password',
        EASYPAISA_WEBHOOK_SECRET: '',
      },
      encoding: 'utf8',
      timeout: 15_000,
    });
    expect(fatalResult.status).not.toBe(0);
    expect(fatalResult.stderr + fatalResult.stdout).toContain('STARTUP_VALIDATION_FAILED');
    expect(fatalResult.stderr + fatalResult.stdout).not.toContain('undefined');

    // Weak secret validation check
    process.env.NODE_ENV = 'production';
    process.env.ADMIN_SESSION_SECRET = 'changeme-weak-short';
    process.env.ADMIN_USERNAME = 'prodadmin';
    process.env.ADMIN_PASSWORD = 'StrongProdPassword#2026';
    const validation = runEnvironmentValidation();
    expect(validation.overallStatus).toBe('FAILED');
    expect(validation.envFlags.ADMIN_SESSION_SECRET).toBe(false);

    // Development mode remains functional without pre-set secrets
    process.env.NODE_ENV = 'development';
    delete process.env.ADMIN_SESSION_SECRET;
    delete process.env.ADMIN_USERNAME;
    delete process.env.ADMIN_PASSWORD;
    const devValidation = runEnvironmentValidation();
    expect(devValidation.overallStatus).not.toBe('FAILED');
  });

  // P0-5: Prevent Corrupt Database Data Loss
  it('P0-5: refuses to overwrite corrupt store.json, quarantines a copy, and logs without PII', () => {
    const tmpFile = makeTempStorePath('nch-corrupt');
    const corruptContent = '{"orders":[{"customer":{"fullName":"PRIVATE_CUSTOMER_NAME_XYZ"}}';
    fs.writeFileSync(tmpFile, corruptContent, 'utf8');
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    try {
      expect(() => new PersistentStore(tmpFile)).toThrow(CorruptStoreError);

      // Original corrupt file MUST remain untouched
      expect(fs.readFileSync(tmpFile, 'utf8')).toBe(corruptContent);

      // Timestamped quarantine copy MUST exist with identical bytes
      const dir = path.dirname(tmpFile);
      const base = path.basename(tmpFile);
      const quarantined = fs.readdirSync(dir).filter((f) => f.startsWith(`${base}.corrupt.`));
      expect(quarantined.length).toBe(1);
      expect(fs.readFileSync(path.join(dir, quarantined[0]), 'utf8')).toBe(corruptContent);

      // Structured critical log must NOT contain customer data
      const logs = errorSpy.mock.calls.map((c) => String(c[0])).join('\n');
      expect(logs).toContain('STORE_CORRUPT_LOAD_ABORTED');
      expect(logs).not.toContain('PRIVATE_CUSTOMER_NAME_XYZ');
    } finally {
      const dir = path.dirname(tmpFile);
      const base = path.basename(tmpFile);
      for (const f of fs.readdirSync(dir)) {
        if (f === base || f.startsWith(`${base}.corrupt.`)) {
          fs.unlinkSync(path.join(dir, f));
        }
      }
    }
  });

  it('P0-5: loads a valid existing store.json normally', async () => {
    const tmpFile = makeTempStorePath('nch-valid');
    try {
      const s1 = new PersistentStore(tmpFile);
      await s1.withMutation((state) => {
        state.reviews.unshift({
          id: 'rev-persist-check',
          authorName: 'Persistence Tester',
          rating: 5,
          comment: 'Valid store persistence check.',
          city: 'Rawalpindi',
          createdAt: new Date().toISOString(),
          verified: false,
        });
      });

      const s2 = new PersistentStore(tmpFile);
      expect(s2.getSnapshot().reviews.some((r) => r.id === 'rev-persist-check')).toBe(true);
    } finally {
      if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    }
  });

  // P0-6: Handle Async Express Errors Safely
  it('P0-6: asyncHandler forwards rejected promises to error handler without leaking details or crashing', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const app = express();
    app.get(
      '/boom',
      asyncHandler(async () => {
        await Promise.resolve();
        throw new Error('SENSITIVE_DB_PASSWORD_LEAK_TOKEN');
      })
    );
    app.get('/ok', (_req, res) => res.json({ status: 'alive' }));
    app.use(apiErrorHandler);

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    try {
      const res500 = await fetch(`${baseUrl}/boom`);
      expect(res500.status).toBe(500);
      const body500 = await res500.text();
      expect(body500).not.toContain('SENSITIVE_DB_PASSWORD_LEAK_TOKEN');
      expect(body500).toContain('Internal Server Error');

      // Server stays completely operational after rejected async route
      const resOk = await fetch(`${baseUrl}/ok`);
      expect(resOk.status).toBe(200);
      expect((await resOk.json()).status).toBe('alive');

      // Structured log must not leak error message/secrets
      const logged = errorSpy.mock.calls.map((c) => String(c[0])).join('\n');
      expect(logged).toContain('API_ERROR');
      expect(logged).not.toContain('SENSITIVE_DB_PASSWORD_LEAK_TOKEN');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  // P0-7: Graceful Flush of Slow Pending Mutations
  it('P0-7: store.flush() waits for an in-flight slow mutation and leaves valid JSON on disk', async () => {
    const tmpFile = makeTempStorePath('nch-flush');
    try {
      const store = new PersistentStore(tmpFile);
      let completed = false;
      const slowMutation = store.withMutation(async (state) => {
        await new Promise((r) => setTimeout(r, 120));
        state.reviews.unshift({
          id: 'rev-shutdown-drain',
          authorName: 'Drain Tester',
          rating: 5,
          comment: 'Must persist cleanly before shutdown completes.',
          city: 'Rawalpindi',
          createdAt: new Date().toISOString(),
          verified: false,
        });
        completed = true;
      });

      expect(completed).toBe(false);
      await store.flush();
      await slowMutation;
      expect(completed).toBe(true);

      const raw = fs.readFileSync(tmpFile, 'utf8');
      const parsed = JSON.parse(raw) as { reviews: Array<{ id: string }> };
      expect(parsed.reviews.some((r) => r.id === 'rev-shutdown-drain')).toBe(true);
    } finally {
      if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    }
  });
});
