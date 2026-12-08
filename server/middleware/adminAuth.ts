import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import {
  getEnvConfig,
  hashPassword,
  timingSafeCompare,
  verifyPassword,
} from '../config/env.ts';
import type { PersistentStore } from '../store/persistentStore.ts';
import {
  checkLoginLockout,
  clearLoginFailures,
  getClientIp,
  recordLoginFailure,
} from './rateLimit.ts';
import { isSameOriginRequest, sanitizeString } from './security.ts';

export const ADMIN_COOKIE_NAME = 'nch_admin_session';

export interface AdminSessionPayload {
  jti: string;
  csrf: string;
  username: string;
  role: string;
  fullName: string;
  exp: number;
}

export interface AuthenticatedAdminRequest extends Request {
  adminUser?: AdminSessionPayload;
}

function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.cookie;
  if (!header) return {};
  const result: Record<string, string> = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const name = part.slice(0, idx).trim();
      const val = part.slice(idx + 1).trim();
      try {
        result[name] = decodeURIComponent(val);
      } catch {
        result[name] = val;
      }
    }
  }
  return result;
}

function isSecureTransport(req: Request): boolean {
  const xfProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  return req.secure || xfProto === 'https';
}

export function setAdminSessionCookie(req: Request, res: Response, token: string, maxAgeSeconds: number): void {
  const secure = isSecureTransport(req);
  const parts = [
    `${ADMIN_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (secure) {
    parts.push('SameSite=None', 'Secure', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function clearAdminSessionCookie(req: Request, res: Response): void {
  const secure = isSecureTransport(req);
  const parts = [
    `${ADMIN_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
  ];
  if (secure) {
    parts.push('SameSite=None', 'Secure', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function createAdminAuthManager(store: PersistentStore) {
  function generateToken(username: string, fullName: string, role: string): AdminSessionPayload & { token: string } {
    const cfg = getEnvConfig();
    const payload: AdminSessionPayload = {
      jti: crypto.randomUUID(),
      csrf: crypto.randomBytes(16).toString('hex'),
      username,
      fullName,
      role,
      exp: Date.now() + 12 * 60 * 60 * 1000, // 12-hour session expiration
    };
    const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const signature = crypto.createHmac('sha256', cfg.sessionKey).update(encoded).digest('base64url');
    return {
      ...payload,
      token: `${encoded}.${signature}`,
    };
  }

  function verifyToken(token: string): AdminSessionPayload | null {
    try {
      const cfg = getEnvConfig();
      const parts = token.split('.');
      if (parts.length !== 2) return null;
      const [encoded, signature] = parts;
      const expected = crypto.createHmac('sha256', cfg.sessionKey).update(encoded).digest('base64url');
      if (!timingSafeCompare(signature, expected)) return null;
      const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as AdminSessionPayload;
      if (!payload || !payload.jti || !payload.username || Date.now() > payload.exp) {
        return null;
      }
      const revoked = store.getSnapshot().revokedAdminJtis[payload.jti];
      if (revoked) return null;
      return payload;
    } catch {
      return null;
    }
  }

  function extractTokenFromRequest(req: Request): { token: string | null; source: 'bearer' | 'cookie' | null } {
    const authHeader = String(req.headers.authorization || '');
    if (authHeader.startsWith('Bearer ')) {
      const token = authHeader.slice(7).trim();
      if (token) return { token, source: 'bearer' };
    }
    const cookies = parseCookies(req);
    if (cookies[ADMIN_COOKIE_NAME]) {
      return { token: cookies[ADMIN_COOKIE_NAME], source: 'cookie' };
    }
    return { token: null, source: null };
  }

  function requireAdminAuth(req: AuthenticatedAdminRequest, res: Response, next: NextFunction) {
    const { token, source } = extractTokenFromRequest(req);
    if (!token) {
      return res.status(401).json({
        error: 'Unauthorized',
        message: 'Administrator session is required.',
      });
    }

    const payload = verifyToken(token);
    if (!payload) {
      return res.status(401).json({
        error: 'Unauthorized',
        message: 'Administrator session is invalid, expired, or has been revoked.',
      });
    }

    // Strict CSRF + Origin protection when cookie auth is used on mutating requests
    const isMutating = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method.toUpperCase());
    if (source === 'cookie' && isMutating) {
      if (!isSameOriginRequest(req)) {
        return res.status(403).json({
          error: 'Forbidden',
          message: 'Cross-origin cookie mutation rejected.',
        });
      }
      const csrfHeader = String(req.headers['x-csrf-token'] || '');
      if (!csrfHeader || !timingSafeCompare(csrfHeader, payload.csrf)) {
        return res.status(403).json({
          error: 'Forbidden',
          message: 'Missing or invalid CSRF security token.',
        });
      }
    }

    req.adminUser = payload;
    next();
  }

  function getAuthStatus() {
    const cfg = getEnvConfig();
    const envConfigured = Boolean(cfg.adminUsername && cfg.adminPassword);
    const localAccount = store.getSnapshot().adminAccount;
    const configured = envConfigured || Boolean(localAccount);
    return {
      configured,
      needsSetup: !configured,
      envLocked: envConfigured,
    };
  }

  async function handleSetup(req: Request, res: Response) {
    const cfg = getEnvConfig();
    if (cfg.adminUsername && cfg.adminPassword) {
      return res.status(409).json({
        success: false,
        error: 'Environment administrator credentials are already configured.',
      });
    }
    if (store.getSnapshot().adminAccount) {
      return res.status(409).json({
        success: false,
        error: 'Initial administrator account has already been claimed.',
      });
    }

    const username = sanitizeString(req.body?.username, 60);
    const password = String(req.body?.password || '');
    const fullName = sanitizeString(req.body?.fullName || 'Haji Niaz Ahmad', 80);

    if (username.length < 3 || !/^[a-zA-Z0-9._@-]+$/.test(username)) {
      return res.status(400).json({
        success: false,
        error: 'Username must be at least 3 characters (letters, digits, ., _, @, -).',
      });
    }
    if (password.length < 8) {
      return res.status(400).json({
        success: false,
        error: 'Password must be at least 8 characters long.',
      });
    }

    const passwordHash = hashPassword(password);
    await store.withMutation((state) => {
      state.adminAccount = {
        username,
        passwordHash,
        fullName,
        role: 'Store Administrator',
        updatedAt: new Date().toISOString(),
      };
    });

    const issued = generateToken(username, fullName, 'Store Administrator');
    setAdminSessionCookie(req, res, issued.token, 12 * 3600);
    return res.status(201).json({
      success: true,
      message: 'Initial administrator credentials created securely.',
      token: issued.token,
      csrfToken: issued.csrf,
      user: { username: issued.username, fullName: issued.fullName, role: issued.role },
    });
  }

  async function handleLogin(req: Request, res: Response) {
    const ip = getClientIp(req);
    const inputUser = sanitizeString(req.body?.username, 80);
    const inputPass = String(req.body?.password || '');
    const lockKey = `${ip}:${inputUser.toLowerCase()}`;

    const lock = checkLoginLockout(lockKey);
    if (lock.locked) {
      res.setHeader('Retry-After', lock.retryAfterSeconds);
      return res.status(429).json({
        success: false,
        error: `Account temporarily locked due to repeated failed attempts. Retry in ${lock.retryAfterSeconds}s.`,
      });
    }

    if (!inputUser || !inputPass) {
      return res.status(400).json({ success: false, error: 'Please provide both username and password.' });
    }

    const cfg = getEnvConfig();
    const envConfigured = Boolean(cfg.adminUsername && cfg.adminPassword);
    const localAccount = store.getSnapshot().adminAccount;

    if (!envConfigured && !localAccount) {
      return res.status(503).json({
        success: false,
        needsSetup: true,
        error: 'Administrator credentials have not been set up yet. Complete initial setup first.',
      });
    }

    let valid = false;
    let resolvedUser = 'admin';
    let resolvedFullName = 'Haji Niaz Ahmad';
    let resolvedRole = 'Store Administrator';

    if (envConfigured) {
      valid = timingSafeCompare(inputUser, cfg.adminUsername) && timingSafeCompare(inputPass, cfg.adminPassword);
      resolvedUser = cfg.adminUsername;
    } else if (localAccount) {
      valid =
        timingSafeCompare(inputUser, localAccount.username) &&
        verifyPassword(inputPass, localAccount.passwordHash);
      resolvedUser = localAccount.username;
      resolvedFullName = localAccount.fullName;
      resolvedRole = localAccount.role;
    }

    if (!valid) {
      recordLoginFailure(lockKey);
      return res.status(401).json({
        success: false,
        error: 'Invalid administrator username or password.',
      });
    }

    clearLoginFailures(lockKey);
    const issued = generateToken(resolvedUser, resolvedFullName, resolvedRole);
    setAdminSessionCookie(req, res, issued.token, 12 * 3600);
    return res.json({
      success: true,
      message: 'Authentication successful',
      token: issued.token,
      csrfToken: issued.csrf,
      user: {
        username: issued.username,
        fullName: issued.fullName,
        role: issued.role,
      },
    });
  }

  function handleVerify(req: Request, res: Response) {
    const { token } = extractTokenFromRequest(req);
    if (!token) {
      return res.status(401).json({ authenticated: false, error: 'No session active.' });
    }
    const payload = verifyToken(token);
    if (!payload) {
      clearAdminSessionCookie(req, res);
      return res.status(401).json({ authenticated: false, error: 'Session expired or revoked.' });
    }
    return res.json({
      authenticated: true,
      csrfToken: payload.csrf,
      user: {
        username: payload.username,
        fullName: payload.fullName,
        role: payload.role,
      },
    });
  }

  async function handleChangePassword(req: AuthenticatedAdminRequest, res: Response) {
    const cfg = getEnvConfig();
    if (cfg.adminUsername && cfg.adminPassword) {
      return res.status(409).json({
        success: false,
        error: 'Credentials are managed via environment variables in this deployment. Update ADMIN_PASSWORD in host secrets.',
      });
    }

    const currentPassword = String(req.body?.currentPassword || '');
    const newPassword = String(req.body?.newPassword || '');
    if (!currentPassword || newPassword.length < 8) {
      return res.status(400).json({
        success: false,
        error: 'Current password and an 8+ character new password are required.',
      });
    }

    const account = store.getSnapshot().adminAccount;
    if (!account || !verifyPassword(currentPassword, account.passwordHash)) {
      return res.status(401).json({
        success: false,
        error: 'Current password verification failed.',
      });
    }

    const nextHash = hashPassword(newPassword);
    await store.withMutation((state) => {
      if (state.adminAccount) {
        state.adminAccount.passwordHash = nextHash;
        state.adminAccount.updatedAt = new Date().toISOString();
      }
      // Revoke active session token on password rotation
      if (req.adminUser) {
        state.revokedAdminJtis[req.adminUser.jti] = req.adminUser.exp;
      }
    });

    const issued = generateToken(account.username, account.fullName, account.role);
    setAdminSessionCookie(req, res, issued.token, 12 * 3600);
    return res.json({
      success: true,
      message: 'Administrator password updated cleanly and previous tokens revoked.',
      token: issued.token,
      csrfToken: issued.csrf,
    });
  }

  async function handleLogout(req: Request, res: Response) {
    const { token } = extractTokenFromRequest(req);
    if (token) {
      const payload = verifyToken(token);
      if (payload) {
        await store.withMutation((state) => {
          state.revokedAdminJtis[payload.jti] = payload.exp;
        });
      }
    }
    clearAdminSessionCookie(req, res);
    return res.json({ success: true, message: 'Administrator session terminated and revoked.' });
  }

  return {
    requireAdminAuth,
    getAuthStatus,
    handleSetup,
    handleLogin,
    handleVerify,
    handleChangePassword,
    handleLogout,
    generateToken,
    verifyToken,
  };
}
