import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';

export type SecurityEventType =
  | 'admin_login_success'
  | 'admin_login_failure'
  | 'admin_login_lockout'
  | 'admin_mfa_success'
  | 'admin_mfa_failure'
  | 'admin_mfa_enrolled'
  | 'admin_mfa_disabled'
  | 'admin_mfa_reset'
  | 'admin_mfa_recovery_used'
  | 'admin_setup_attempt'
  | 'admin_password_change'
  | 'admin_password_reset'
  | 'admin_session_revoked'
  | 'admin_logout'
  | 'csrf_validation_failure'
  | 'invalid_callback_signature'
  | 'payment_mismatch'
  | 'duplicate_tid_attempt'
  | 'refund_request'
  | 'refund_outcome'
  | 'authorization_failure'
  | 'rate_limit_exceeded'
  | 'production_config_failure';

export type SecurityEventOutcome = 'success' | 'failure' | 'blocked' | 'flagged';
export type SecurityLogLevel = 'INFO' | 'WARN' | 'ERROR' | 'CRITICAL';

export interface SecurityEventInput {
  event: SecurityEventType;
  outcome: SecurityEventOutcome;
  level?: SecurityLogLevel;
  actor?: string;
  correlationId?: string;
  ip?: string;
  method?: string;
  path?: string;
  reason?: string;
  orderId?: string;
  provider?: string;
  amountPkr?: number;
  metadata?: Record<string, string | number | boolean | null | undefined>;
}

export interface SecurityEventRecord {
  logType: 'SECURITY_AUDIT';
  level: SecurityLogLevel;
  event: SecurityEventType;
  outcome: SecurityEventOutcome;
  timestamp: string;
  correlationId: string;
  actor: string;
  ip?: string;
  method?: string;
  path?: string;
  reason?: string;
  orderId?: string;
  provider?: string;
  amountPkr?: number;
  metadata?: Record<string, string | number | boolean | null>;
}

const SENSITIVE_KEY_PATTERN =
  /pass(word)?|secret|token|csrf|cookie|auth(orization)?|mpin|pin\b|otp|totp|recovery(?!codes?remaining\b)|mfa_?secret|api_?key|integrity_?salt|private_?key|card|cvv|cnic|signature|hash/i;

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function redactSensitiveValues(raw: string): string {
  return raw
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [REDACTED]')
    .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, '[REDACTED_JWT]')
    .replace(/\b\d{5}-\d{7}-\d\b/g, '[REDACTED_CNIC]');
}

/**
 * Strips CR, LF, tabs, ANSI escapes, and other control characters to prevent log forging/injection.
 */
export function sanitizeLogField(raw: unknown, maxLen = 180): string {
  const cleaned = String(raw ?? '')
    .replace(/\u001b\[[0-9;]*[A-Za-z]/g, '')
    .replace(/[\u0000-\u001F\u007F\u2028\u2029]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return redactSensitiveValues(cleaned).slice(0, maxLen);
}

function sanitizeCorrelationId(raw: unknown): string {
  const cleaned = String(raw ?? '').trim();
  return UUID_REGEX.test(cleaned) ? cleaned.toLowerCase() : crypto.randomUUID();
}

function sanitizeMetadata(
  meta?: Record<string, string | number | boolean | null | undefined>
): Record<string, string | number | boolean | null> | undefined {
  if (!meta) return undefined;
  const safe: Record<string, string | number | boolean | null> = {};
  for (const [k, v] of Object.entries(meta)) {
    const cleanKey = sanitizeLogField(k, 48);
    if (!cleanKey) continue;
    if (SENSITIVE_KEY_PATTERN.test(cleanKey)) {
      safe[cleanKey] = '[REDACTED]';
      continue;
    }
    if (v === null || v === undefined) {
      safe[cleanKey] = null;
    } else if (typeof v === 'boolean') {
      safe[cleanKey] = v;
    } else if (typeof v === 'number') {
      safe[cleanKey] = Number.isFinite(v) ? v : null;
    } else {
      safe[cleanKey] = sanitizeLogField(v, 160);
    }
  }
  return Object.keys(safe).length > 0 ? safe : undefined;
}

export interface RequestWithCorrelation extends Request {
  correlationId?: string;
}

export function getRequestCorrelationId(req?: Request): string {
  if (!req) return crypto.randomUUID();
  const r = req as RequestWithCorrelation;
  if (r.correlationId) return r.correlationId;
  const headerVal = req.headers?.['x-request-id'] || req.headers?.['x-correlation-id'];
  const cid = headerVal ? sanitizeCorrelationId(Array.isArray(headerVal) ? headerVal[0] : headerVal) : crypto.randomUUID();
  r.correlationId = cid;
  return cid;
}

export function requestCorrelationMiddleware(req: Request, res: Response, next: NextFunction): void {
  const cid = getRequestCorrelationId(req);
  res.setHeader('X-Request-Id', cid);
  next();
}

export function logSecurityEvent(input: SecurityEventInput): SecurityEventRecord {
  const level: SecurityLogLevel =
    input.level ||
    (input.outcome === 'success' ? 'INFO' : input.outcome === 'flagged' ? 'WARN' : 'WARN');

  const record: SecurityEventRecord = {
    logType: 'SECURITY_AUDIT',
    level,
    event: input.event,
    outcome: input.outcome,
    timestamp: new Date().toISOString(),
    correlationId: sanitizeCorrelationId(input.correlationId),
    actor: sanitizeLogField(input.actor || 'anonymous', 80),
  };

  if (input.ip) record.ip = sanitizeLogField(input.ip, 64);
  if (input.method) record.method = sanitizeLogField(input.method, 12).toUpperCase();
  if (input.path) record.path = sanitizeLogField(input.path, 160);
  if (input.reason) record.reason = sanitizeLogField(input.reason, 200);
  if (input.orderId) record.orderId = sanitizeLogField(input.orderId, 64);
  if (input.provider) record.provider = sanitizeLogField(input.provider, 64);
  if (typeof input.amountPkr === 'number' && Number.isFinite(input.amountPkr)) {
    record.amountPkr = Number(input.amountPkr.toFixed(2));
  }
  const safeMeta = sanitizeMetadata(input.metadata);
  if (safeMeta) record.metadata = safeMeta;

  // Structured single-line JSON for Cloud Run / Cloud Logging ingestion.
  // Note: stdout/stderr is ephemeral unless shipped to a durable log sink (Cloud Logging / SIEM).
  const serialized = JSON.stringify(record);
  if (level === 'ERROR' || level === 'CRITICAL') {
    console.error(serialized);
  } else {
    console.info(serialized);
  }

  return record;
}
