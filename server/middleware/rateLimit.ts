import type { NextFunction, Request, Response } from 'express';

interface RateLimitBucket {
  tokens: number;
  lastRefill: number;
}

interface LockoutEntry {
  failures: number;
  lockedUntil: number;
}

const rateLimitStore = new Map<string, RateLimitBucket>();
const loginFailureMap = new Map<string, LockoutEntry>();

export function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  const raw = typeof forwarded === 'string' ? forwarded.split(',')[0] : req.socket?.remoteAddress || '127.0.0.1';
  return raw.trim();
}

export function createRateLimiter(options: { maxRequests: number; windowMs: number; tierName: string }) {
  return (req: Request, res: Response, next: NextFunction) => {
    const ip = getClientIp(req);
    const key = `${options.tierName}:${ip}`;
    const now = Date.now();
    let bucket = rateLimitStore.get(key);
    if (!bucket || now - bucket.lastRefill > options.windowMs) {
      bucket = { tokens: options.maxRequests, lastRefill: now };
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
      return res.status(429).json({
        error: 'Too Many Requests',
        message: `Rate limit exceeded for ${options.tierName}. Please retry in ${resetSeconds} seconds.`,
        retryAfter: resetSeconds,
      });
    }

    bucket.tokens -= 1;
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
  return { locked: false, retryAfterSeconds: 0 };
}

export function recordLoginFailure(key: string, maxAttempts = 6, lockoutMs = 15 * 60 * 1000): void {
  const entry = loginFailureMap.get(key) || { failures: 0, lockedUntil: 0 };
  const now = Date.now();
  if (entry.lockedUntil > 0 && entry.lockedUntil <= now) {
    entry.failures = 0;
    entry.lockedUntil = 0;
  }
  entry.failures += 1;
  if (entry.failures >= maxAttempts) {
    entry.lockedUntil = now + lockoutMs;
  }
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
