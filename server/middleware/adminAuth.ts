import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import {
  getEnvConfig,
  hashPassword,
  timingSafeCompare,
  verifyPassword,
} from '../config/env.ts';
import {
  buildOtpAuthUri,
  decryptMfaSecret,
  encryptMfaSecret,
  findMatchingRecoveryCodeIndex,
  generateRecoveryCodes,
  generateTotpSecret,
  verifyTotpCode,
} from '../services/mfaService.ts';
import { getRequestCorrelationId, logSecurityEvent } from '../services/securityLogger.ts';
import type { PersistentStore } from '../store/persistentStore.ts';
import {
  checkLoginLockout,
  clearLoginFailures,
  getClientIp,
  recordLoginFailure,
} from './rateLimit.ts';
import { isSameOriginRequest, sanitizeString } from './security.ts';

export const ADMIN_COOKIE_NAME = 'nch_admin_session';
const PENDING_MFA_TTL_MS = 10 * 60 * 1000; // 10-minute enrollment confirmation window

export interface AdminSessionPayload {
  jti: string;
  csrf: string;
  username: string;
  role: string;
  fullName: string;
  sv: number;
  iat: number;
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
  const cfg = getEnvConfig();
  return cfg.isProduction || req.secure;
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
  function getSecurityTargetReadonly() {
    const cfg = getEnvConfig();
    const snap = store.getSnapshot();
    const envConfigured = Boolean(cfg.adminUsername && cfg.adminPassword);
    if (envConfigured) {
      if (
        snap.envAdminSecurityState &&
        snap.envAdminSecurityState.username === cfg.adminUsername
      ) {
        return snap.envAdminSecurityState;
      }
      return null;
    }
    return snap.adminAccount;
  }

  function ensureMutableSecurityTarget(
    state: ReturnType<PersistentStore['getSnapshot']>,
    cfg: ReturnType<typeof getEnvConfig>
  ) {
    const envConfigured = Boolean(cfg.adminUsername && cfg.adminPassword);
    if (envConfigured) {
      if (
        !state.envAdminSecurityState ||
        state.envAdminSecurityState.username !== cfg.adminUsername
      ) {
        state.envAdminSecurityState = {
          username: cfg.adminUsername,
          sessionVersion: 1,
          updatedAt: new Date().toISOString(),
        };
      }
      return state.envAdminSecurityState;
    }
    return state.adminAccount;
  }

  function verifyCurrentAdminPassword(
    candidatePassword: string,
    cfg: ReturnType<typeof getEnvConfig>,
    localAccount: ReturnType<PersistentStore['getSnapshot']>['adminAccount']
  ): boolean {
    if (!candidatePassword) return false;
    const envConfigured = Boolean(cfg.adminUsername && cfg.adminPassword);
    if (envConfigured) {
      return timingSafeCompare(candidatePassword, cfg.adminPassword);
    }
    if (!localAccount) return false;
    return verifyPassword(candidatePassword, localAccount.passwordHash);
  }

  function getCurrentSessionVersion(): number {
    const target = getSecurityTargetReadonly();
    const sv = target?.sessionVersion;
    return typeof sv === 'number' && Number.isInteger(sv) && sv >= 1 ? sv : 1;
  }

  function generateToken(
    username: string,
    fullName: string,
    role: string,
    sessionVersion?: number
  ): AdminSessionPayload & { token: string } {
    const cfg = getEnvConfig();
    if (!cfg.sessionKey) {
      throw new Error('ADMIN_SESSION_SECRET is not configured.');
    }
    const now = Date.now();
    const sv =
      typeof sessionVersion === 'number' && Number.isInteger(sessionVersion) && sessionVersion >= 1
        ? sessionVersion
        : getCurrentSessionVersion();
    const payload: AdminSessionPayload = {
      jti: crypto.randomUUID(),
      csrf: crypto.randomBytes(16).toString('hex'),
      username,
      fullName,
      role,
      sv,
      iat: now,
      exp: now + 12 * 60 * 60 * 1000, // 12-hour session expiration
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
      if (!cfg.sessionKey) return null;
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
      const tokenSv = typeof payload.sv === 'number' ? payload.sv : 1;
      if (tokenSv !== getCurrentSessionVersion()) {
        return null;
      }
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
    const ip = getClientIp(req);
    const correlationId = getRequestCorrelationId(req);
    const { token, source } = extractTokenFromRequest(req);
    if (!token) {
      logSecurityEvent({
        event: 'authorization_failure',
        outcome: 'blocked',
        level: 'WARN',
        actor: 'anonymous',
        correlationId,
        ip,
        method: req.method,
        path: req.path,
        reason: 'Missing administrator session token.',
      });
      return res.status(401).json({
        error: 'Unauthorized',
        message: 'Administrator session is required.',
      });
    }

    const payload = verifyToken(token);
    if (!payload) {
      logSecurityEvent({
        event: 'authorization_failure',
        outcome: 'blocked',
        level: 'WARN',
        actor: 'anonymous',
        correlationId,
        ip,
        method: req.method,
        path: req.path,
        reason: 'Invalid, expired, or revoked administrator session token.',
      });
      return res.status(401).json({
        error: 'Unauthorized',
        message: 'Administrator session is invalid, expired, or has been revoked.',
      });
    }

    // Strict CSRF + Origin protection when cookie auth is used on mutating requests
    const isMutating = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method.toUpperCase());
    if (source === 'cookie' && isMutating) {
      if (!isSameOriginRequest(req)) {
        logSecurityEvent({
          event: 'csrf_validation_failure',
          outcome: 'blocked',
          level: 'WARN',
          actor: payload.username,
          correlationId,
          ip,
          method: req.method,
          path: req.path,
          reason: 'Cross-origin cookie mutation rejected.',
        });
        return res.status(403).json({
          error: 'Forbidden',
          message: 'Cross-origin cookie mutation rejected.',
        });
      }
      const csrfHeader = String(req.headers['x-csrf-token'] || '');
      if (!csrfHeader || !timingSafeCompare(csrfHeader, payload.csrf)) {
        logSecurityEvent({
          event: 'csrf_validation_failure',
          outcome: 'blocked',
          level: 'WARN',
          actor: payload.username,
          correlationId,
          ip,
          method: req.method,
          path: req.path,
          reason: 'Missing or invalid CSRF security token.',
        });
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
    if (cfg.isProduction) {
      // Do not advertise setup windows or credential source details in production
      return {
        configured,
        needsSetup: false,
        envLocked: true,
        mfaEnabled: envConfigured ? false : Boolean(localAccount?.mfaEnabled),
      };
    }
    return {
      configured,
      needsSetup: !configured,
      envLocked: envConfigured,
      mfaEnabled: envConfigured ? false : Boolean(localAccount?.mfaEnabled),
    };
  }

  async function handleSetup(req: Request, res: Response) {
    const cfg = getEnvConfig();
    const ip = getClientIp(req);
    const correlationId = getRequestCorrelationId(req);

    if (cfg.isProduction) {
      logSecurityEvent({
        event: 'admin_setup_attempt',
        outcome: 'blocked',
        level: 'WARN',
        actor: 'anonymous',
        correlationId,
        ip,
        method: req.method,
        path: req.path,
        reason: 'Setup blocked in production.',
      });
      return res.status(403).json({
        success: false,
        error: 'Public administrator setup is disabled in production.',
      });
    }
    if (cfg.adminUsername && cfg.adminPassword) {
      logSecurityEvent({
        event: 'admin_setup_attempt',
        outcome: 'blocked',
        level: 'WARN',
        actor: 'anonymous',
        correlationId,
        ip,
        method: req.method,
        path: req.path,
        reason: 'Environment administrator credentials already configured.',
      });
      return res.status(409).json({
        success: false,
        error: 'Environment administrator credentials are already configured.',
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
    // Atomically re-check and claim inside the mutation queue to prevent concurrent setup races
    const outcome = await store.withMutation((state) => {
      const currentCfg = getEnvConfig();
      if (currentCfg.isProduction) {
        return 'prod_disabled' as const;
      }
      if (currentCfg.adminUsername && currentCfg.adminPassword) {
        return 'env_configured' as const;
      }
      if (state.adminAccount) {
        return 'already_claimed' as const;
      }
      const nowIso = new Date().toISOString();
      state.adminAccount = {
        username,
        passwordHash,
        fullName,
        role: 'Store Administrator',
        updatedAt: nowIso,
        sessionVersion: 1,
        passwordChangedAt: nowIso,
        mfaEnabled: false,
      };
      return 'claimed' as const;
    });

    if (outcome === 'prod_disabled') {
      logSecurityEvent({
        event: 'admin_setup_attempt',
        outcome: 'blocked',
        level: 'WARN',
        actor: username,
        correlationId,
        ip,
        method: req.method,
        path: req.path,
        reason: 'Setup blocked in production.',
      });
      return res.status(403).json({
        success: false,
        error: 'Public administrator setup is disabled in production.',
      });
    }
    if (outcome === 'env_configured') {
      logSecurityEvent({
        event: 'admin_setup_attempt',
        outcome: 'blocked',
        level: 'WARN',
        actor: username,
        correlationId,
        ip,
        method: req.method,
        path: req.path,
        reason: 'Environment administrator credentials already configured.',
      });
      return res.status(409).json({
        success: false,
        error: 'Environment administrator credentials are already configured.',
      });
    }
    if (outcome === 'already_claimed') {
      logSecurityEvent({
        event: 'admin_setup_attempt',
        outcome: 'blocked',
        level: 'WARN',
        actor: username,
        correlationId,
        ip,
        method: req.method,
        path: req.path,
        reason: 'Initial administrator account already claimed.',
      });
      return res.status(409).json({
        success: false,
        error: 'Initial administrator account has already been claimed.',
      });
    }

    logSecurityEvent({
      event: 'admin_setup_attempt',
      outcome: 'success',
      level: 'INFO',
      actor: username,
      correlationId,
      ip,
      method: req.method,
      path: req.path,
      reason: 'Initial administrator account created.',
    });

    const issued = generateToken(username, fullName, 'Store Administrator', 1);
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
    const correlationId = getRequestCorrelationId(req);
    const inputUser = sanitizeString(req.body?.username, 80);
    const inputPass = String(req.body?.password || '');
    const mfaCode = req.body?.mfaCode !== undefined ? sanitizeString(req.body.mfaCode, 16) : '';
    const recoveryCode = req.body?.recoveryCode !== undefined ? sanitizeString(req.body.recoveryCode, 32) : '';
    const normalizedUser = inputUser.toLowerCase();
    const ipUserLockKey = `${ip}:${normalizedUser}`;
    const userLockKey = `user:${normalizedUser}`;
    const mfaLockKey = `mfa:${normalizedUser}`;

    const ipUserLock = checkLoginLockout(ipUserLockKey);
    const userLock = normalizedUser ? checkLoginLockout(userLockKey) : { locked: false, retryAfterSeconds: 0 };
    if (ipUserLock.locked || userLock.locked) {
      const retryAfter = Math.max(ipUserLock.retryAfterSeconds, userLock.retryAfterSeconds);
      res.setHeader('Retry-After', retryAfter);
      logSecurityEvent({
        event: 'admin_login_lockout',
        outcome: 'blocked',
        level: 'WARN',
        actor: inputUser || 'anonymous',
        correlationId,
        ip,
        method: req.method,
        path: req.path,
        reason: `Account locked out for ${retryAfter}s.`,
      });
      return res.status(429).json({
        success: false,
        error: `Account temporarily locked due to repeated failed attempts. Retry in ${retryAfter}s.`,
      });
    }

    if (!inputUser || !inputPass) {
      return res.status(400).json({ success: false, error: 'Please provide both username and password.' });
    }

    const cfg = getEnvConfig();
    if (!cfg.sessionKey) {
      return res.status(503).json({
        success: false,
        error: 'Administrator service is unavailable.',
      });
    }
    const envConfigured = Boolean(cfg.adminUsername && cfg.adminPassword);
    const localAccount = store.getSnapshot().adminAccount;

    if (!envConfigured && !localAccount) {
      return res.status(503).json(
        cfg.isProduction
          ? {
              success: false,
              error: 'Administrator service is unavailable.',
            }
          : {
              success: false,
              needsSetup: true,
              error: 'Administrator credentials have not been set up yet. Complete initial setup first.',
            }
      );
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
      recordLoginFailure(ipUserLockKey);
      if (normalizedUser) {
        recordLoginFailure(userLockKey);
      }
      logSecurityEvent({
        event: 'admin_login_failure',
        outcome: 'failure',
        level: 'WARN',
        actor: inputUser,
        correlationId,
        ip,
        method: req.method,
        path: req.path,
        reason: 'Invalid username or password.',
      });
      return res.status(401).json({
        success: false,
        error: 'Invalid administrator username or password.',
      });
    }

    // Second-factor enforcement when TOTP MFA is enabled (both env-configured production and local admin accounts)
    const mfaTarget = getSecurityTargetReadonly();
    if (mfaTarget?.mfaEnabled) {
      const mfaLock = checkLoginLockout(mfaLockKey);
      if (mfaLock.locked) {
        res.setHeader('Retry-After', mfaLock.retryAfterSeconds);
        logSecurityEvent({
          event: 'admin_login_lockout',
          outcome: 'blocked',
          level: 'WARN',
          actor: resolvedUser,
          correlationId,
          ip,
          method: req.method,
          path: req.path,
          reason: `MFA locked out for ${mfaLock.retryAfterSeconds}s.`,
        });
        return res.status(429).json({
          success: false,
          error: `MFA verification temporarily locked due to repeated failed attempts. Retry in ${mfaLock.retryAfterSeconds}s.`,
        });
      }

      if (!mfaCode && !recoveryCode) {
        return res.status(401).json({
          success: false,
          mfaRequired: true,
          error: 'Multi-factor authentication code is required.',
        });
      }

      if (mfaCode) {
        if (!mfaTarget.mfaSecretEncrypted || !cfg.mfaEncryptionKey) {
          logSecurityEvent({
            event: 'admin_mfa_failure',
            outcome: 'failure',
            level: 'ERROR',
            actor: resolvedUser,
            correlationId,
            ip,
            method: req.method,
            path: req.path,
            reason: 'MFA secret unavailable for verification.',
          });
          return res.status(503).json({
            success: false,
            error: 'MFA verification service is unavailable.',
          });
        }

        let plainSecret = '';
        try {
          plainSecret = decryptMfaSecret(mfaTarget.mfaSecretEncrypted, cfg.mfaEncryptionKey);
        } catch {
          logSecurityEvent({
            event: 'admin_mfa_failure',
            outcome: 'failure',
            level: 'ERROR',
            actor: resolvedUser,
            correlationId,
            ip,
            method: req.method,
            path: req.path,
            reason: 'Failed to decrypt MFA secret.',
          });
          return res.status(503).json({
            success: false,
            error: 'MFA verification service is unavailable.',
          });
        }

        const verifyResult = await store.withMutation((state) => {
          const target = ensureMutableSecurityTarget(state, cfg);
          if (!target || !target.mfaEnabled) return { valid: false as const, replayed: false };
          const check = verifyTotpCode(plainSecret, mfaCode, { lastUsedStep: target.mfaLastUsedStep });
          if (check.valid && typeof check.matchedStep === 'number') {
            target.mfaLastUsedStep = check.matchedStep;
            return { valid: true as const, replayed: false };
          }
          return { valid: false as const, replayed: Boolean(check.replayed) };
        });

        if (!verifyResult.valid) {
          recordLoginFailure(mfaLockKey, 5, 15 * 60 * 1000);
          logSecurityEvent({
            event: 'admin_mfa_failure',
            outcome: 'failure',
            level: 'WARN',
            actor: resolvedUser,
            correlationId,
            ip,
            method: req.method,
            path: req.path,
            reason: verifyResult.replayed ? 'Replayed TOTP code rejected.' : 'Invalid TOTP code.',
          });
          return res.status(401).json({
            success: false,
            mfaRequired: true,
            error: verifyResult.replayed
              ? 'This verification code has already been used. Wait for the next code.'
              : 'Invalid multi-factor authentication code.',
          });
        }

        clearLoginFailures(mfaLockKey);
        logSecurityEvent({
          event: 'admin_mfa_success',
          outcome: 'success',
          level: 'INFO',
          actor: resolvedUser,
          correlationId,
          ip,
          method: req.method,
          path: req.path,
          reason: 'TOTP verification succeeded.',
        });
      } else if (recoveryCode) {
        const consumed = await store.withMutation((state) => {
          const target = ensureMutableSecurityTarget(state, cfg);
          if (!target || !target.mfaEnabled || !Array.isArray(target.mfaRecoveryCodeHashes)) {
            return { ok: false, remaining: 0 };
          }
          const idx = findMatchingRecoveryCodeIndex(recoveryCode, target.mfaRecoveryCodeHashes);
          if (idx === -1) return { ok: false, remaining: target.mfaRecoveryCodeHashes.length };
          target.mfaRecoveryCodeHashes.splice(idx, 1);
          return { ok: true, remaining: target.mfaRecoveryCodeHashes.length };
        });

        if (!consumed.ok) {
          recordLoginFailure(mfaLockKey, 5, 15 * 60 * 1000);
          logSecurityEvent({
            event: 'admin_mfa_failure',
            outcome: 'failure',
            level: 'WARN',
            actor: resolvedUser,
            correlationId,
            ip,
            method: req.method,
            path: req.path,
            reason: 'Invalid or already-used recovery code.',
          });
          return res.status(401).json({
            success: false,
            mfaRequired: true,
            error: 'Invalid or already-used recovery code.',
          });
        }

        clearLoginFailures(mfaLockKey);
        logSecurityEvent({
          event: 'admin_mfa_recovery_used',
          outcome: 'success',
          level: 'WARN',
          actor: resolvedUser,
          correlationId,
          ip,
          method: req.method,
          path: req.path,
          reason: 'Single-use recovery code consumed.',
          metadata: { recoveryCodesRemaining: consumed.remaining },
        });
        logSecurityEvent({
          event: 'admin_mfa_success',
          outcome: 'success',
          level: 'INFO',
          actor: resolvedUser,
          correlationId,
          ip,
          method: req.method,
          path: req.path,
          reason: 'Recovery code login succeeded.',
        });
      }
    }

    clearLoginFailures(ipUserLockKey);
    if (normalizedUser) {
      clearLoginFailures(userLockKey);
    }

    const issued = generateToken(resolvedUser, resolvedFullName, resolvedRole);
    setAdminSessionCookie(req, res, issued.token, 12 * 3600);
    logSecurityEvent({
      event: 'admin_login_success',
      outcome: 'success',
      level: 'INFO',
      actor: resolvedUser,
      correlationId,
      ip,
      method: req.method,
      path: req.path,
    });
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

  function handleMfaStatus(_req: AuthenticatedAdminRequest, res: Response) {
    const cfg = getEnvConfig();
    const envConfigured = Boolean(cfg.adminUsername && cfg.adminPassword);
    const target = getSecurityTargetReadonly();
    return res.json({
      enabled: Boolean(target?.mfaEnabled),
      envLocked: false,
      passwordEnvLocked: envConfigured,
      enrolledAt: target?.mfaEnrolledAt || null,
      recoveryCodesRemaining: Array.isArray(target?.mfaRecoveryCodeHashes)
        ? target.mfaRecoveryCodeHashes.length
        : 0,
    });
  }

  async function handleMfaEnroll(req: AuthenticatedAdminRequest, res: Response) {
    const cfg = getEnvConfig();
    const ip = getClientIp(req);
    const correlationId = getRequestCorrelationId(req);
    if (!cfg.mfaEncryptionKey) {
      return res.status(503).json({
        success: false,
        error: 'MFA encryption key is not configured on this server.',
      });
    }

    const currentPassword = String(req.body?.currentPassword || '');
    if (!currentPassword) {
      return res.status(400).json({
        success: false,
        error: 'Current password reauthentication is required to enroll MFA.',
      });
    }

    const acctName = (req.adminUser?.username || cfg.adminUsername || 'admin').toLowerCase();
    const reauthLockKey = `reauth:${acctName}`;
    const lockCheck = checkLoginLockout(reauthLockKey);
    if (lockCheck.locked) {
      res.setHeader('Retry-After', lockCheck.retryAfterSeconds);
      return res.status(429).json({
        success: false,
        error: `Too many failed verification attempts. Retry in ${lockCheck.retryAfterSeconds}s.`,
      });
    }

    const localAccount = store.getSnapshot().adminAccount;
    if (!verifyCurrentAdminPassword(currentPassword, cfg, localAccount)) {
      recordLoginFailure(reauthLockKey, 5, 15 * 60 * 1000);
      logSecurityEvent({
        event: 'admin_mfa_failure',
        outcome: 'failure',
        level: 'WARN',
        actor: req.adminUser?.username || acctName,
        correlationId,
        ip,
        method: req.method,
        path: req.path,
        reason: 'MFA enroll failed password reauthentication.',
      });
      return res.status(401).json({ success: false, error: 'Current password verification failed.' });
    }
    clearLoginFailures(reauthLockKey);

    const secret = generateTotpSecret();
    const encrypted = encryptMfaSecret(secret, cfg.mfaEncryptionKey);
    const outcome = await store.withMutation((state) => {
      const target = ensureMutableSecurityTarget(state, cfg);
      if (!target) return { status: 'no_account' as const };
      if (target.mfaEnabled) return { status: 'already_enabled' as const };
      target.mfaPendingSecretEncrypted = encrypted;
      target.mfaPendingCreatedAt = new Date().toISOString();
      target.updatedAt = new Date().toISOString();
      return { status: 'pending' as const, username: target.username };
    });

    if (outcome.status === 'no_account') {
      return res.status(404).json({ success: false, error: 'Administrator account not found.' });
    }
    if (outcome.status === 'already_enabled') {
      return res.status(409).json({
        success: false,
        error: 'MFA is already enabled. Disable or reset MFA with password reauthentication before re-enrolling.',
      });
    }

    const otpauthUri = buildOtpAuthUri(outcome.username, secret);
    return res.json({
      success: true,
      secret,
      otpauthUri,
      issuer: 'Niaz Cloth House',
    });
  }

  async function handleMfaConfirm(req: AuthenticatedAdminRequest, res: Response) {
    const cfg = getEnvConfig();
    const ip = getClientIp(req);
    const correlationId = getRequestCorrelationId(req);
    const code = sanitizeString(req.body?.code || req.body?.mfaCode, 16);
    if (!code) {
      return res.status(400).json({ success: false, error: 'A 6-digit verification code is required.' });
    }
    if (!cfg.mfaEncryptionKey) {
      return res.status(503).json({ success: false, error: 'MFA encryption key is not configured.' });
    }

    const { plainCodes, hashedCodes } = generateRecoveryCodes(8);
    const nowIso = new Date().toISOString();

    const result = await store.withMutation((state) => {
      const target = ensureMutableSecurityTarget(state, cfg);
      if (!target) return { status: 'no_account' as const };
      if (target.mfaEnabled) return { status: 'already_enabled' as const };
      if (!target.mfaPendingSecretEncrypted || !target.mfaPendingCreatedAt) {
        return { status: 'no_pending' as const };
      }
      const createdMs = Date.parse(target.mfaPendingCreatedAt);
      if (!Number.isFinite(createdMs) || Date.now() - createdMs > PENDING_MFA_TTL_MS) {
        target.mfaPendingSecretEncrypted = undefined;
        target.mfaPendingCreatedAt = undefined;
        return { status: 'expired' as const };
      }

      let pendingSecret = '';
      try {
        pendingSecret = decryptMfaSecret(target.mfaPendingSecretEncrypted, cfg.mfaEncryptionKey);
      } catch {
        return { status: 'decrypt_error' as const };
      }

      const check = verifyTotpCode(pendingSecret, code);
      if (!check.valid || typeof check.matchedStep !== 'number') {
        return { status: 'invalid_code' as const, username: target.username };
      }

      target.mfaEnabled = true;
      target.mfaSecretEncrypted = target.mfaPendingSecretEncrypted;
      target.mfaPendingSecretEncrypted = undefined;
      target.mfaPendingCreatedAt = undefined;
      target.mfaEnrolledAt = nowIso;
      target.mfaLastUsedStep = check.matchedStep;
      target.mfaRecoveryCodeHashes = hashedCodes;
      target.updatedAt = nowIso;
      return { status: 'enabled' as const, username: target.username };
    });

    if (result.status === 'no_account') {
      return res.status(404).json({ success: false, error: 'Administrator account not found.' });
    }
    if (result.status === 'already_enabled') {
      return res.status(409).json({ success: false, error: 'MFA is already enabled.' });
    }
    if (result.status === 'no_pending') {
      return res.status(400).json({ success: false, error: 'No pending MFA enrollment found. Start enrollment first.' });
    }
    if (result.status === 'expired') {
      return res.status(400).json({ success: false, error: 'Pending MFA enrollment has expired. Start enrollment again.' });
    }
    if (result.status === 'decrypt_error') {
      return res.status(500).json({ success: false, error: 'Failed to decrypt pending MFA secret.' });
    }
    if (result.status === 'invalid_code') {
      logSecurityEvent({
        event: 'admin_mfa_failure',
        outcome: 'failure',
        level: 'WARN',
        actor: req.adminUser?.username || result.username,
        correlationId,
        ip,
        method: req.method,
        path: req.path,
        reason: 'Invalid TOTP confirmation code during MFA enrollment.',
      });
      return res.status(401).json({ success: false, error: 'Invalid verification code.' });
    }

    logSecurityEvent({
      event: 'admin_mfa_enrolled',
      outcome: 'success',
      level: 'INFO',
      actor: req.adminUser?.username || result.username,
      correlationId,
      ip,
      method: req.method,
      path: req.path,
      reason: 'TOTP MFA enabled with 8 single-use recovery codes.',
    });

    return res.json({
      success: true,
      enabled: true,
      enrolledAt: nowIso,
      recoveryCodes: plainCodes,
      message: 'MFA enabled. Store these single-use recovery codes securely; they will not be shown again.',
    });
  }

  async function handleMfaDisable(req: AuthenticatedAdminRequest, res: Response) {
    const cfg = getEnvConfig();
    const ip = getClientIp(req);
    const correlationId = getRequestCorrelationId(req);

    const currentPassword = String(req.body?.currentPassword || '');
    const mfaCode = sanitizeString(req.body?.mfaCode || req.body?.code, 16);
    const recoveryCode = sanitizeString(req.body?.recoveryCode, 32);
    if (!currentPassword || (!mfaCode && !recoveryCode)) {
      return res.status(400).json({
        success: false,
        error: 'Current password and a valid MFA code or recovery code are required.',
      });
    }

    const acctName = (req.adminUser?.username || cfg.adminUsername || 'admin').toLowerCase();
    const reauthLockKey = `reauth:${acctName}`;
    const lockCheck = checkLoginLockout(reauthLockKey);
    if (lockCheck.locked) {
      res.setHeader('Retry-After', lockCheck.retryAfterSeconds);
      return res.status(429).json({
        success: false,
        error: `Too many failed verification attempts. Retry in ${lockCheck.retryAfterSeconds}s.`,
      });
    }

    const localAccount = store.getSnapshot().adminAccount;
    if (!verifyCurrentAdminPassword(currentPassword, cfg, localAccount)) {
      recordLoginFailure(reauthLockKey, 5, 15 * 60 * 1000);
      logSecurityEvent({
        event: 'admin_mfa_failure',
        outcome: 'failure',
        level: 'WARN',
        actor: req.adminUser?.username || acctName,
        correlationId,
        ip,
        method: req.method,
        path: req.path,
        reason: 'MFA disable failed password reauthentication.',
      });
      return res.status(401).json({ success: false, error: 'Current password verification failed.' });
    }

    // Atomically verify factor, prevent concurrent replay/double-disable, clear MFA, and revoke sessions.
    const outcome = await store.withMutation((state) => {
      const target = ensureMutableSecurityTarget(state, cfg);
      if (!target || !target.mfaEnabled) {
        return { status: 'not_enabled' as const };
      }

      let factorVerified = false;
      let matchedStep: number | undefined;
      if (mfaCode && target.mfaSecretEncrypted && cfg.mfaEncryptionKey) {
        try {
          const plainSecret = decryptMfaSecret(target.mfaSecretEncrypted, cfg.mfaEncryptionKey);
          const check = verifyTotpCode(plainSecret, mfaCode, { lastUsedStep: target.mfaLastUsedStep });
          factorVerified = check.valid;
          matchedStep = check.matchedStep;
        } catch {
          factorVerified = false;
        }
      } else if (recoveryCode && Array.isArray(target.mfaRecoveryCodeHashes)) {
        const idx = findMatchingRecoveryCodeIndex(recoveryCode, target.mfaRecoveryCodeHashes);
        if (idx !== -1) {
          target.mfaRecoveryCodeHashes.splice(idx, 1);
          factorVerified = true;
        }
      }

      if (!factorVerified) {
        return { status: 'invalid_factor' as const, username: target.username };
      }

      target.mfaEnabled = false;
      target.mfaSecretEncrypted = undefined;
      target.mfaPendingSecretEncrypted = undefined;
      target.mfaPendingCreatedAt = undefined;
      target.mfaEnrolledAt = undefined;
      target.mfaLastUsedStep = matchedStep;
      target.mfaRecoveryCodeHashes = [];
      target.sessionVersion = (typeof target.sessionVersion === 'number' ? target.sessionVersion : 1) + 1;
      target.updatedAt = new Date().toISOString();
      if (req.adminUser) {
        state.revokedAdminJtis[req.adminUser.jti] = req.adminUser.exp;
      }
      return {
        status: 'disabled' as const,
        username: target.username,
        nextSv: target.sessionVersion,
      };
    });

    if (outcome.status === 'not_enabled') {
      return res.status(409).json({ success: false, error: 'MFA is not currently enabled.' });
    }
    if (outcome.status === 'invalid_factor') {
      recordLoginFailure(reauthLockKey, 5, 15 * 60 * 1000);
      logSecurityEvent({
        event: 'admin_mfa_failure',
        outcome: 'failure',
        level: 'WARN',
        actor: req.adminUser?.username || outcome.username,
        correlationId,
        ip,
        method: req.method,
        path: req.path,
        reason: 'MFA disable failed second-factor verification.',
      });
      return res.status(401).json({ success: false, error: 'Invalid MFA or recovery code.' });
    }

    clearLoginFailures(reauthLockKey);
    logSecurityEvent({
      event: 'admin_mfa_disabled',
      outcome: 'success',
      level: 'WARN',
      actor: req.adminUser?.username || outcome.username,
      correlationId,
      ip,
      method: req.method,
      path: req.path,
      reason: 'MFA disabled after password + factor reauthentication.',
    });
    logSecurityEvent({
      event: 'admin_session_revoked',
      outcome: 'success',
      level: 'INFO',
      actor: req.adminUser?.username || outcome.username,
      correlationId,
      ip,
      method: req.method,
      path: req.path,
      reason: 'All admin sessions revoked due to MFA disable.',
      metadata: { sessionVersion: outcome.nextSv },
    });

    const issuedFullName = req.adminUser?.fullName || localAccount?.fullName || 'Haji Niaz Ahmad';
    const issuedRole = req.adminUser?.role || localAccount?.role || 'Store Administrator';
    const issued = generateToken(outcome.username, issuedFullName, issuedRole, outcome.nextSv);
    setAdminSessionCookie(req, res, issued.token, 12 * 3600);
    return res.json({
      success: true,
      enabled: false,
      token: issued.token,
      csrfToken: issued.csrf,
      message: 'MFA disabled and all prior sessions revoked.',
    });
  }

  async function handleMfaReset(req: AuthenticatedAdminRequest, res: Response) {
    const cfg = getEnvConfig();
    const ip = getClientIp(req);
    const correlationId = getRequestCorrelationId(req);

    const currentPassword = String(req.body?.currentPassword || '');
    if (!currentPassword) {
      return res.status(400).json({
        success: false,
        error: 'Current password reauthentication is required to reset MFA.',
      });
    }

    const acctName = (req.adminUser?.username || cfg.adminUsername || 'admin').toLowerCase();
    const reauthLockKey = `reauth:${acctName}`;
    const lockCheck = checkLoginLockout(reauthLockKey);
    if (lockCheck.locked) {
      res.setHeader('Retry-After', lockCheck.retryAfterSeconds);
      return res.status(429).json({
        success: false,
        error: `Too many failed verification attempts. Retry in ${lockCheck.retryAfterSeconds}s.`,
      });
    }

    const localAccount = store.getSnapshot().adminAccount;
    if (!verifyCurrentAdminPassword(currentPassword, cfg, localAccount)) {
      recordLoginFailure(reauthLockKey, 5, 15 * 60 * 1000);
      logSecurityEvent({
        event: 'admin_mfa_failure',
        outcome: 'failure',
        level: 'WARN',
        actor: req.adminUser?.username || acctName,
        correlationId,
        ip,
        method: req.method,
        path: req.path,
        reason: 'MFA reset failed password reauthentication.',
      });
      return res.status(401).json({ success: false, error: 'Current password verification failed.' });
    }
    clearLoginFailures(reauthLockKey);

    const outcome = await store.withMutation((state) => {
      const target = ensureMutableSecurityTarget(state, cfg);
      if (!target) return { username: acctName, nextSv: 1 };
      target.mfaEnabled = false;
      target.mfaSecretEncrypted = undefined;
      target.mfaPendingSecretEncrypted = undefined;
      target.mfaPendingCreatedAt = undefined;
      target.mfaEnrolledAt = undefined;
      target.mfaLastUsedStep = undefined;
      target.mfaRecoveryCodeHashes = [];
      target.sessionVersion = (typeof target.sessionVersion === 'number' ? target.sessionVersion : 1) + 1;
      target.updatedAt = new Date().toISOString();
      if (req.adminUser) {
        state.revokedAdminJtis[req.adminUser.jti] = req.adminUser.exp;
      }
      return { username: target.username, nextSv: target.sessionVersion };
    });

    logSecurityEvent({
      event: 'admin_mfa_reset',
      outcome: 'success',
      level: 'WARN',
      actor: req.adminUser?.username || outcome.username,
      correlationId,
      ip,
      method: req.method,
      path: req.path,
      reason: 'MFA reset after password reauthentication.',
    });
    logSecurityEvent({
      event: 'admin_session_revoked',
      outcome: 'success',
      level: 'INFO',
      actor: req.adminUser?.username || outcome.username,
      correlationId,
      ip,
      method: req.method,
      path: req.path,
      reason: 'All admin sessions revoked due to MFA reset.',
      metadata: { sessionVersion: outcome.nextSv },
    });

    const issuedFullName = req.adminUser?.fullName || localAccount?.fullName || 'Haji Niaz Ahmad';
    const issuedRole = req.adminUser?.role || localAccount?.role || 'Store Administrator';
    const issued = generateToken(outcome.username, issuedFullName, issuedRole, outcome.nextSv);
    setAdminSessionCookie(req, res, issued.token, 12 * 3600);
    return res.json({
      success: true,
      enabled: false,
      token: issued.token,
      csrfToken: issued.csrf,
      message: 'MFA reset and all prior sessions revoked.',
    });
  }

  async function rotatePasswordInternal(
    req: AuthenticatedAdminRequest,
    res: Response,
    eventType: 'admin_password_change' | 'admin_password_reset'
  ) {
    const cfg = getEnvConfig();
    const ip = getClientIp(req);
    const correlationId = getRequestCorrelationId(req);

    if (cfg.adminUsername && cfg.adminPassword) {
      return res.status(409).json({
        success: false,
        error: 'Credentials are managed via environment variables in this deployment. Update ADMIN_PASSWORD in host secrets.',
      });
    }

    const currentPassword = String(req.body?.currentPassword || '');
    const newPassword = String(req.body?.newPassword || '');
    const minLen = cfg.isProduction ? 12 : 8;
    if (!currentPassword || newPassword.length < minLen) {
      return res.status(400).json({
        success: false,
        error: `Current password and a ${minLen}+ character new password are required.`,
      });
    }

    const acctName = (req.adminUser?.username || 'admin').toLowerCase();
    const reauthLockKey = `reauth:${acctName}`;
    const lockCheck = checkLoginLockout(reauthLockKey);
    if (lockCheck.locked) {
      res.setHeader('Retry-After', lockCheck.retryAfterSeconds);
      return res.status(429).json({
        success: false,
        error: `Too many failed verification attempts. Retry in ${lockCheck.retryAfterSeconds}s.`,
      });
    }

    const account = store.getSnapshot().adminAccount;
    if (!account || !verifyPassword(currentPassword, account.passwordHash)) {
      recordLoginFailure(reauthLockKey, 5, 15 * 60 * 1000);
      logSecurityEvent({
        event: eventType,
        outcome: 'failure',
        level: 'WARN',
        actor: req.adminUser?.username || 'admin',
        correlationId,
        ip,
        method: req.method,
        path: req.path,
        reason: 'Current password verification failed.',
      });
      return res.status(401).json({
        success: false,
        error: 'Current password verification failed.',
      });
    }
    clearLoginFailures(reauthLockKey);

    const nextHash = hashPassword(newPassword);
    const nowIso = new Date().toISOString();
    const nextSv = await store.withMutation((state) => {
      if (state.adminAccount) {
        state.adminAccount.passwordHash = nextHash;
        state.adminAccount.updatedAt = nowIso;
        state.adminAccount.passwordChangedAt = nowIso;
        state.adminAccount.sessionVersion =
          (typeof state.adminAccount.sessionVersion === 'number' ? state.adminAccount.sessionVersion : 1) + 1;
      }
      // Revoke active JTI immediately as defense-in-depth alongside global sessionVersion bump
      if (req.adminUser) {
        state.revokedAdminJtis[req.adminUser.jti] = req.adminUser.exp;
      }
      return state.adminAccount?.sessionVersion ?? 1;
    });

    logSecurityEvent({
      event: eventType,
      outcome: 'success',
      level: 'INFO',
      actor: req.adminUser?.username || account.username,
      correlationId,
      ip,
      method: req.method,
      path: req.path,
      reason: 'Administrator password rotated.',
    });
    logSecurityEvent({
      event: 'admin_session_revoked',
      outcome: 'success',
      level: 'INFO',
      actor: req.adminUser?.username || account.username,
      correlationId,
      ip,
      method: req.method,
      path: req.path,
      reason: 'All prior admin sessions revoked via sessionVersion increment.',
      metadata: { sessionVersion: nextSv },
    });

    const issued = generateToken(account.username, account.fullName, account.role, nextSv);
    setAdminSessionCookie(req, res, issued.token, 12 * 3600);
    return res.json({
      success: true,
      message: 'Administrator password updated cleanly and all previous sessions revoked.',
      token: issued.token,
      csrfToken: issued.csrf,
    });
  }

  async function handleChangePassword(req: AuthenticatedAdminRequest, res: Response) {
    return rotatePasswordInternal(req, res, 'admin_password_change');
  }

  async function handleResetPassword(req: AuthenticatedAdminRequest, res: Response) {
    return rotatePasswordInternal(req, res, 'admin_password_reset');
  }

  async function handleLogout(req: Request, res: Response) {
    const ip = getClientIp(req);
    const correlationId = getRequestCorrelationId(req);
    const { token } = extractTokenFromRequest(req);
    let actor = 'anonymous';
    if (token) {
      const payload = verifyToken(token);
      if (payload) {
        actor = payload.username;
        await store.withMutation((state) => {
          state.revokedAdminJtis[payload.jti] = payload.exp;
        });
        logSecurityEvent({
          event: 'admin_session_revoked',
          outcome: 'success',
          level: 'INFO',
          actor,
          correlationId,
          ip,
          method: req.method,
          path: req.path,
          reason: 'Session revoked on logout.',
        });
      }
    }
    logSecurityEvent({
      event: 'admin_logout',
      outcome: 'success',
      level: 'INFO',
      actor,
      correlationId,
      ip,
      method: req.method,
      path: req.path,
    });
    clearAdminSessionCookie(req, res);
    return res.json({ success: true, message: 'Administrator session terminated and revoked.' });
  }

  return {
    requireAdminAuth,
    getAuthStatus,
    handleSetup,
    handleLogin,
    handleVerify,
    handleMfaStatus,
    handleMfaEnroll,
    handleMfaConfirm,
    handleMfaDisable,
    handleMfaReset,
    handleChangePassword,
    handleResetPassword,
    handleLogout,
    generateToken,
    verifyToken,
  };
}
