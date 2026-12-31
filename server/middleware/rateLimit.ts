import type { NextFunction, Request, Response } from 'express';
import { getRequestCorrelationId, logSecurityEvent } from '../services/securityLogger.ts';

interface RateLimitBucket {
  tokens: number;
  lastRefill: number;
  windowMs: number;
}

interface LockoutEntry {
  failures: number;
  lockedUntil: number;
  lastSeen: number;
}

export const MAX_RATE_LIMIT_ENTRIES = 10_000;
export const MAX_LOGIN_FAILURE_ENTRIES = 5_000;
const LOCKOUT_RETENTION_MS = 30 * 60 * 1000;

const rateLimitStore = new Map<string, RateLimitBucket>();
const loginFailureMap = new Map<string, LockoutEntry>();

function pruneRateLimitStore(now: number): void {
  for (const [k, v] of rateLimitStore) {
    if (now - v.lastRefill > v.windowMs) {
      rateLimitStore.delete(k);
    }
  }
  while (rateLimitStore.size >= MAX_RATE_LIMIT_ENTRIES) {
    const oldestKey = rateLimitStore.keys().next().value;
    if (oldestKey === undefined) break;
    rateLimitStore.delete(oldestKey);
  }
}

function pruneLoginFailureMap(now: number): void {
  for (const [k, v] of loginFailureMap) {
    const lockExpired = v.lockedUntil === 0 || v.lockedUntil <= now;
    if (lockExpired && now - v.lastSeen > LOCKOUT_RETENTION_MS) {
      loginFailureMap.delete(k);
    }
  }
  while (loginFailureMap.size >= MAX_LOGIN_FAILURE_ENTRIES) {
    const oldestKey = loginFailureMap.keys().next().value;
    if (oldestKey === undefined) break;
    loginFailureMap.delete(oldestKey);
  }
}

export function getRateLimitDiagnostics() {
  return {
    rateLimitEntries: rateLimitStore.size,
    loginFailureEntries: loginFailureMap.size,
    maxRateLimitEntries: MAX_RATE_LIMIT_ENTRIES,
    maxLoginFailureEntries: MAX_LOGIN_FAILURE_ENTRIES,
  };
}

export function clearRateLimitStoresForTest(): void {
  rateLimitStore.clear();
  loginFailureMap.clear();
}

export function getClientIp(req: Request): string {
  // Rely strictly on Express proxy-verified req.ip (never parse client-supplied X-Forwarded-For manually)
  const ip = req.ip || req.socket?.remoteAddress || '127.0.0.1';
  return String(ip).trim();
}

export function createRateLimiter(options: { maxRequests: number; windowMs: number; tierName: string }) {
  return (req: Request, res: Response, next: NextFunction) => {
    const ip = getClientIp(req);
    const key = `${options.tierName}:${ip}`;
    const now = Date.now();
    if (rateLimitStore.size >= MAX_RATE_LIMIT_ENTRIES) {
      pruneRateLimitStore(now);
    }
    let bucket = rateLimitStore.get(key);
    if (!bucket || now - bucket.lastRefill > options.windowMs) {
      bucket = { tokens: options.maxRequests, lastRefill: now, windowMs: options.windowMs };
    } else {
      const elapsed = now - bucket.lastRefill;
      const refill = Math.floor((elapsed / options.windowMs) * options.maxRequests);
      if (refill > 0) {
        bucket.tokens = Math.min(options.maxRequests, bucket.tokens + refill);
        bucket.lastRefill = now;
      }
    }

    const resetSeconds = Math.max(1, Math.ceil((bucket.lastRefill + options.windowMs - now) / 1000));
    const remaining = Math.max(0, bucket.tokens - 1);
    res.setHeader('X-RateLimit-Limit', options.maxRequests);
    res.setHeader('X-RateLimit-Remaining', remaining);
    res.setHeader('X-RateLimit-Reset', resetSeconds);

    if (bucket.tokens <= 0) {
      res.setHeader('Retry-After', resetSeconds);
      logSecurityEvent({
        event: 'rate_limit_exceeded',
        outcome: 'blocked',
        level: 'WARN',
        actor: 'anonymous',
        correlationId: getRequestCorrelationId(req),
        ip,
        method: req.method,
        path: req.path,
        reason: `Rate limit exceeded for ${options.tierName}.`,
        metadata: { tier: options.tierName, retryAfter: resetSeconds },
      });
      return res.status(429).json({
        error: 'Too Many Requests',
        message: `Rate limit exceeded for ${options.tierName}. Please retry in ${resetSeconds} seconds.`,
        retryAfter: resetSeconds,
      });
    }

    bucket.tokens -= 1;
    // Refresh insertion order for bounded LRU eviction
    rateLimitStore.delete(key);
    rateLimitStore.set(key, bucket);
    next();
  };
}

export function checkLoginLockout(key: string): { locked: boolean; retryAfterSeconds: number } {
  const entry = loginFailureMap.get(key);
  if (!entry) return { locked: false, retryAfterSeconds: 0 };
  const now = Date.now();
  if (entry.lockedUntil > now) {
    return { locked: true, retryAfterSeconds: Math.max(1, Math.ceil((entry.lockedUntil - now) / 1000)) };
  }
  if (entry.lockedUntil > 0 && entry.lockedUntil <= now) {
    loginFailureMap.delete(key);
  }
  return { locked: false, retryAfterSeconds: 0 };
}

export function recordLoginFailure(key: string, maxAttempts = 6, lockoutMs = 15 * 60 * 1000): void {
  const now = Date.now();
  if (loginFailureMap.size >= MAX_LOGIN_FAILURE_ENTRIES) {
    pruneLoginFailureMap(now);
  }
  const entry = loginFailureMap.get(key) || { failures: 0, lockedUntil: 0, lastSeen: now };
  if (entry.lockedUntil > 0 && entry.lockedUntil <= now) {
    entry.failures = 0;
    entry.lockedUntil = 0;
  }
  entry.failures += 1;
  entry.lastSeen = now;
  if (entry.failures >= maxAttempts) {
    entry.lockedUntil = now + lockoutMs;
  }
  loginFailureMap.delete(key);
  loginFailureMap.set(key, entry);
}

export function clearLoginFailures(key: string): void {
  loginFailureMap.delete(key);
}

export const generalApiLimiter = createRateLimiter({ maxRequests: 150, windowMs: 60_000, tierName: 'General-API' });
export const orderPlacementLimiter = createRateLimiter({ maxRequests: 25, windowMs: 5 * 60_000, tierName: 'Checkout' });
export const orderTrackingLimiter = createRateLimiter({ maxRequests: 30, windowMs: 60_000, tierName: 'Order-Tracking' });
export const aiEndpointLimiter = createRateLimiter({ maxRequests: 25, windowMs: 60_000, tierName: 'AI-Concierge' });
export const reviewLimiter = createRateLimiter({ maxRequests: 12, windowMs: 10 * 60_000, tierName: 'Reviews' });
export const adminAuthLimiter = createRateLimiter({ maxRequests: 20, windowMs: 15 * 60_000, tierName: 'Admin-Auth' });
export const passwordChangeLimiter = createRateLimiter({ maxRequests: 10, windowMs: 15 * 60_000, tierName: 'Admin-Password-Change' });
export const mfaVerifyLimiter = createRateLimiter({ maxRequests: 10, windowMs: 15 * 60_000, tierName: 'Admin-MFA-Verify' });
export const jazzCashCallbackLimiter = createRateLimiter({ maxRequests: 30, windowMs: 60_000, tierName: 'JazzCash-Callback' });
export const easypaisaCallbackLimiter = createRateLimiter({ maxRequests: 30, windowMs: 60_000, tierName: 'Easypaisa-Callback' });
export const paymentWebhookLimiter = createRateLimiter({ maxRequests: 30, windowMs: 60_000, tierName: 'Payment-Webhook' });
