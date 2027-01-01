import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createNchApp } from '../server/app.ts';
import { clearRateLimitStoresForTest } from '../server/middleware/rateLimit.ts';
import { computeTotpCode } from '../server/services/mfaService.ts';
import {
  AdminMfaRequiredError,
  clearInMemoryAdminTokens,
  loginAdminSession,
} from '../src/utils/adminApi.ts';

function makeTempStorePath(prefix: string): string {
  return path.join(os.tmpdir(), `${prefix}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.json`);
}

async function startTempApp() {
  const tmpFile = makeTempStorePath('nch-p0-4-mfa');
  const { app, store } = createNchApp({
    dataFilePath: tmpFile,
    disableRateLimits: true,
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

function saveAndRestoreEnv(keys: string[]) {
  const snapshot: Record<string, string | undefined> = {};
  for (const k of keys) {
    snapshot[k] = process.env[k];
  }
  return () => {
    for (const k of keys) {
      if (snapshot[k] === undefined) delete process.env[k];
      else process.env[k] = snapshot[k];
    }
  };
}

function authHeaders(token: string, csrf?: string): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
    ...(csrf ? { 'X-CSRF-Token': csrf } : {}),
  };
}

describe('P0 #4 — Admin MFA Login Flow & Accurate Status', () => {
  const ENV_KEYS = ['ADMIN_USERNAME', 'ADMIN_PASSWORD', 'ADMIN_SESSION_SECRET', 'ADMIN_MFA_ENCRYPTION_KEY'];
  let restoreEnv: (() => void) | null = null;

  afterEach(() => {
    clearInMemoryAdminTokens();
    clearRateLimitStoresForTest();
    vi.restoreAllMocks();
    if (restoreEnv) {
      restoreEnv();
      restoreEnv = null;
    }
  });

  it('reports accurate mfaEnabled status for env-configured admins before enrollment, after enrollment, and after disable', async () => {
    restoreEnv = saveAndRestoreEnv(ENV_KEYS);
    process.env.ADMIN_USERNAME = 'envowner';
    process.env.ADMIN_PASSWORD = 'EnvOwner!StrongPassword2027';
    process.env.ADMIN_SESSION_SECRET = crypto.randomBytes(32).toString('hex');
    process.env.ADMIN_MFA_ENCRYPTION_KEY = crypto.randomBytes(32).toString('hex');

    const srv = await startTempApp();
    try {
      // Initially disabled
      const st0 = await fetch(`${srv.baseUrl}/api/admin/status`).then((r) => r.json());
      expect(st0.configured).toBe(true);
      expect(st0.envLocked).toBe(true);
      expect(st0.mfaEnabled).toBe(false);

      // Login & enroll MFA
      const login1 = await fetch(`${srv.baseUrl}/api/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: 'envowner',
          password: 'EnvOwner!StrongPassword2027',
        }),
      }).then((r) => r.json());
      expect(login1.success).toBe(true);

      const enroll = await fetch(`${srv.baseUrl}/api/admin/mfa/enroll`, {
        method: 'POST',
        headers: authHeaders(login1.token, login1.csrfToken),
        body: JSON.stringify({ currentPassword: 'EnvOwner!StrongPassword2027' }),
      }).then((r) => r.json());
      expect(enroll.success).toBe(true);
      expect(typeof enroll.secret).toBe('string');

      const stepNow = Math.floor(Date.now() / 1000 / 30);
      const confirmCode = computeTotpCode(enroll.secret, stepNow);
      const confirmRes = await fetch(`${srv.baseUrl}/api/admin/mfa/confirm`, {
        method: 'POST',
        headers: authHeaders(login1.token, login1.csrfToken),
        body: JSON.stringify({ code: confirmCode }),
      }).then((r) => r.json());
      expect(confirmRes.success).toBe(true);
      expect(Array.isArray(confirmRes.recoveryCodes)).toBe(true);
      expect(confirmRes.recoveryCodes.length).toBe(8);

      // Status MUST now accurately reflect mfaEnabled: true even when envLocked is true
      const st1 = await fetch(`${srv.baseUrl}/api/admin/status`).then((r) => r.json());
      expect(st1.envLocked).toBe(true);
      expect(st1.mfaEnabled).toBe(true);

      // Disable MFA using a recovery code (since current TOTP step was just used on confirm)
      const disableRes = await fetch(`${srv.baseUrl}/api/admin/mfa/disable`, {
        method: 'POST',
        headers: authHeaders(login1.token, login1.csrfToken),
        body: JSON.stringify({
          currentPassword: 'EnvOwner!StrongPassword2027',
          recoveryCode: confirmRes.recoveryCodes[0],
        }),
      });
      expect(disableRes.status).toBe(200);

      // Status accurately returns false after disable and prior session is revoked
      const st2 = await fetch(`${srv.baseUrl}/api/admin/status`).then((r) => r.json());
      expect(st2.mfaEnabled).toBe(false);

      const verifyAfterDisable = await fetch(`${srv.baseUrl}/api/admin/verify`, {
        headers: { Authorization: `Bearer ${login1.token}` },
      });
      expect(verifyAfterDisable.status).toBe(401);
    } finally {
      await srv.close();
    }
  });

  it('rejects password-only, invalid, malformed, expired, replayed TOTP codes and enforces single-use hashed recovery codes', async () => {
    restoreEnv = saveAndRestoreEnv(ENV_KEYS);
    delete process.env.ADMIN_USERNAME;
    delete process.env.ADMIN_PASSWORD;
    process.env.ADMIN_SESSION_SECRET = crypto.randomBytes(32).toString('hex');
    process.env.ADMIN_MFA_ENCRYPTION_KEY = crypto.randomBytes(32).toString('hex');

    const srv = await startTempApp();
    try {
      // Setup local admin account
      const setup = await fetch(`${srv.baseUrl}/api/admin/setup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: 'mfaadmin',
          password: 'LocalAdmin!StrongPassword2027',
          fullName: 'MFA Test Admin',
        }),
      }).then((r) => r.json());
      expect(setup.success).toBe(true);

      // Enroll & confirm MFA
      const enroll = await fetch(`${srv.baseUrl}/api/admin/mfa/enroll`, {
        method: 'POST',
        headers: authHeaders(setup.token, setup.csrfToken),
        body: JSON.stringify({ currentPassword: 'LocalAdmin!StrongPassword2027' }),
      }).then((r) => r.json());
      expect(enroll.success).toBe(true);

      const baseStep = Math.floor(Date.now() / 1000 / 30);
      const enrollConfirm = await fetch(`${srv.baseUrl}/api/admin/mfa/confirm`, {
        method: 'POST',
        headers: authHeaders(setup.token, setup.csrfToken),
        body: JSON.stringify({ code: computeTotpCode(enroll.secret, baseStep - 1) }),
      }).then((r) => r.json());
      expect(enrollConfirm.success).toBe(true);
      const recoveryCodes: string[] = enrollConfirm.recoveryCodes;

      // Verify recovery codes are hashed at rest (no plaintext stored)
      const persisted = fs.readFileSync(srv.tmpFile, 'utf8');
      for (const rc of recoveryCodes) {
        expect(persisted).not.toContain(rc);
        expect(persisted).not.toContain(rc.replace(/-/g, ''));
      }
      expect(persisted).not.toContain(enroll.secret);

      // Password-only login must return 401 with mfaRequired: true and NO cookie/token
      const pwOnlyRes = await fetch(`${srv.baseUrl}/api/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: 'mfaadmin',
          password: 'LocalAdmin!StrongPassword2027',
        }),
      });
      const pwOnly = await pwOnlyRes.json();
      expect(pwOnlyRes.status).toBe(401);
      expect(pwOnly.mfaRequired).toBe(true);
      expect(pwOnly.token).toBeUndefined();
      expect(pwOnlyRes.headers.get('set-cookie')).toBeNull();

      // Invalid, malformed, and expired (2+ steps old) TOTP codes must be rejected
      const expiredCode = computeTotpCode(enroll.secret, baseStep - 2);
      for (const badCode of ['000000', 'abc123', '12345', expiredCode]) {
        const res = await fetch(`${srv.baseUrl}/api/admin/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            username: 'mfaadmin',
            password: 'LocalAdmin!StrongPassword2027',
            mfaCode: badCode,
          }),
        });
        const body = await res.json();
        expect(res.status).toBe(401);
        expect(body.mfaRequired).toBe(true);
        expect(body.token).toBeUndefined();
      }

      // Simultaneous invalid mfaCode + valid recoveryCode MUST be rejected (no bypass)
      const bypassRes = await fetch(`${srv.baseUrl}/api/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: 'mfaadmin',
          password: 'LocalAdmin!StrongPassword2027',
          mfaCode: '000000',
          recoveryCode: recoveryCodes[0],
        }),
      });
      expect(bypassRes.status).toBe(401);

      // 5 failed MFA attempts above must trigger temporary MFA lockout (429)
      const lockoutRes = await fetch(`${srv.baseUrl}/api/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: 'mfaadmin',
          password: 'LocalAdmin!StrongPassword2027',
          mfaCode: computeTotpCode(enroll.secret, baseStep),
        }),
      });
      expect(lockoutRes.status).toBe(429);

      // Reset test lockout window so we can test valid TOTP & recovery-code concurrency
      clearRateLimitStoresForTest();

      // Concurrent valid TOTP login using current step: strictly 1 succeeds, others rejected as replayed
      const currentCode = computeTotpCode(enroll.secret, baseStep);
      const concurrentTotp = await Promise.all(
        Array.from({ length: 4 }, () =>
          fetch(`${srv.baseUrl}/api/admin/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              username: 'mfaadmin',
              password: 'LocalAdmin!StrongPassword2027',
              mfaCode: currentCode,
            }),
          }).then(async (r) => ({ status: r.status, body: await r.json(), cookie: r.headers.get('set-cookie') }))
        )
      );
      const totpSuccesses = concurrentTotp.filter((r) => r.status === 200);
      const totpFailures = concurrentTotp.filter((r) => r.status === 401);
      expect(totpSuccesses).toHaveLength(1);
      expect(totpFailures).toHaveLength(3);
      expect(totpSuccesses[0].cookie).toContain('HttpOnly');

      // Issued token grants access to /api/admin/verify
      const verifyOk = await fetch(`${srv.baseUrl}/api/admin/verify`, {
        headers: { Authorization: `Bearer ${totpSuccesses[0].body.token}` },
      });
      expect(verifyOk.status).toBe(200);

      // Replaying the same TOTP code sequentially is still rejected
      const replayRes = await fetch(`${srv.baseUrl}/api/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: 'mfaadmin',
          password: 'LocalAdmin!StrongPassword2027',
          mfaCode: currentCode,
        }),
      });
      expect(replayRes.status).toBe(401);
      expect((await replayRes.json()).mfaRequired).toBe(true);

      // Concurrent single-use recovery code login: strictly 1 succeeds, others rejected
      const concurrentRecovery = await Promise.all(
        Array.from({ length: 4 }, () =>
          fetch(`${srv.baseUrl}/api/admin/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              username: 'mfaadmin',
              password: 'LocalAdmin!StrongPassword2027',
              recoveryCode: recoveryCodes[0],
            }),
          }).then(async (r) => ({ status: r.status, body: await r.json() }))
        )
      );
      expect(concurrentRecovery.filter((r) => r.status === 200)).toHaveLength(1);
      expect(concurrentRecovery.filter((r) => r.status === 401)).toHaveLength(3);

      // Reusing consumed recovery code sequentially fails
      const reuseRes = await fetch(`${srv.baseUrl}/api/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: 'mfaadmin',
          password: 'LocalAdmin!StrongPassword2027',
          recoveryCode: recoveryCodes[0],
        }),
      });
      expect(reuseRes.status).toBe(401);
      expect((await reuseRes.json()).mfaRequired).toBe(true);
    } finally {
      await srv.close();
    }
  });

  it('client loginAdminSession throws AdminMfaRequiredError, sends one second factor at a time, and never writes tokens to web storage', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const localSetItem = vi.fn();
    const sessionSetItem = vi.fn();
    vi.stubGlobal('localStorage', { setItem: localSetItem, removeItem: vi.fn(), getItem: vi.fn() });
    vi.stubGlobal('sessionStorage', { setItem: sessionSetItem, removeItem: vi.fn(), getItem: vi.fn() });

    // Step 1: server demands MFA
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          mfaRequired: true,
          error: 'Multi-factor authentication code is required.',
        }),
        { status: 401, headers: { 'Content-Type': 'application/json' } }
      )
    );
    await expect(loginAdminSession('admin', 'StrongPassword123!')).rejects.toBeInstanceOf(
      AdminMfaRequiredError
    );

    // Step 2: client sends both fields in options -> only mfaCode is transmitted
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          token: 'tok-mem-only',
          csrfToken: 'csrf-mem-only',
          user: { username: 'admin', fullName: 'Owner', role: 'Store Administrator' },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    const result = await loginAdminSession('admin', 'StrongPassword123!', {
      mfaCode: '123 456',
      recoveryCode: 'ABCD-EFGH-JKLM',
    });
    expect(result.csrfToken).toBe('csrf-mem-only');
    const sentBody = JSON.parse(String(fetchMock.mock.calls[1][1]?.body || '{}'));
    expect(sentBody.mfaCode).toBe('123456');
    expect(sentBody.recoveryCode).toBeUndefined();

    // Zero writes to localStorage or sessionStorage
    expect(localSetItem).not.toHaveBeenCalled();
    expect(sessionSetItem).not.toHaveBeenCalled();

    // Recovery code path sends only recoveryCode
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          token: 'tok-rec',
          csrfToken: 'csrf-rec',
          user: { username: 'admin', fullName: 'Owner', role: 'Store Administrator' },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    await loginAdminSession('admin', 'StrongPassword123!', {
      recoveryCode: '  ABCD-EFGH-JKLM  ',
    });
    const sentRecBody = JSON.parse(String(fetchMock.mock.calls[2][1]?.body || '{}'));
    expect(sentRecBody.recoveryCode).toBe('ABCD-EFGH-JKLM');
    expect(sentRecBody.mfaCode).toBeUndefined();
  });
});
