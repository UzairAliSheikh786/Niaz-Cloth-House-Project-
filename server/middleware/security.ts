import type { NextFunction, Request, Response } from 'express';
import { getEnvConfig, isAllowedAppHost } from '../config/env.ts';
import { getRequestCorrelationId, requestCorrelationMiddleware, sanitizeLogField } from '../services/securityLogger.ts';

export { getRequestCorrelationId, requestCorrelationMiddleware };

const API_CSP = "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";

const DOCUMENT_CSP = [
  "default-src 'self'",
  "script-src 'self' https://maps.googleapis.com https://maps.gstatic.com https://apis.google.com https://www.gstatic.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' data: https://fonts.gstatic.com",
  "img-src 'self' data: blob: https:",
  "connect-src 'self' https://*.googleapis.com https://*.firebaseio.com https://*.firebaseapp.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://firestore.googleapis.com https://fcm.googleapis.com https://firebaseinstallations.googleapis.com https://open.er-api.com https://api.exchangerate-api.com",
  "frame-src 'self' https://*.firebaseapp.com https://accounts.google.com https://www.google.com",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

function getCleanHostname(rawHost: string | undefined): string {
  const first = String(rawHost || '').split(',')[0].trim().toLowerCase();
  if (!first) return '';
  try {
    return new URL(`http://${first}`).hostname.toLowerCase();
  } catch {
    return '';
  }
}

export function securityHeadersMiddleware(req: Request, res: Response, next: NextFunction) {
  const cfg = getEnvConfig();
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(self), payment=()');

  if (req.path.startsWith('/api/')) {
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Content-Security-Policy', API_CSP);
  } else {
    // Enforce frame-ancestors 'none' in production while allowing preview iframe embedding in non-prod.
    const docCsp = cfg.isProduction
      ? `${DOCUMENT_CSP}; frame-ancestors 'none'`
      : DOCUMENT_CSP;
    res.setHeader('Content-Security-Policy', docCsp);
    if (cfg.isProduction) {
      res.setHeader('X-Frame-Options', 'DENY');
    }
  }

  // Emit HSTS only on verified HTTPS production hosts (never on localhost or untrusted Host headers)
  const hostname = getCleanHostname(req.get('host'));
  if (cfg.isProduction && req.secure && hostname && isAllowedAppHost(hostname)) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }

  next();
}

export function privateNoStoreMiddleware(_req: Request, res: Response, next: NextFunction) {
  res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate');
  res.setHeader('Pragma', 'no-cache');
  next();
}

export function isSameOriginRequest(req: Request): boolean {
  const origin = (req.headers.origin || '').trim();
  const referer = (req.headers.referer || '').trim();
  // Rely on proxy-verified host (Express only reads X-Forwarded-Host when trust proxy is enabled)
  const host = String(req.get('host') || '').split(',')[0].trim().toLowerCase();

  if (!origin && !referer) {
    // Direct non-browser API test clients without cookie tampering vectors allow Bearer auth cleanly
    return true;
  }

  try {
    if (origin) {
      const originHost = new URL(origin).host.toLowerCase();
      return originHost === host;
    }
    if (referer) {
      const refHost = new URL(referer).host.toLowerCase();
      return refHost === host;
    }
  } catch {
    return false;
  }
  return false;
}

export function sanitizeString(val: unknown, maxLen = 300): string {
  return String(val ?? '')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .trim()
    .slice(0, maxLen);
}

export function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeClientErrorMessage(rawMessage: string): string {
  const cleaned = sanitizeLogField(rawMessage, 220);
  if (!cleaned) return 'Invalid request.';
  // Never expose filesystem paths, stack frames, or internal module details
  if (
    /(\/app\/|\/server\/|\/src\/|\/home\/|\/tmp\/|\/var\/|\/usr\/|\/etc\/|\/opt\/|\/root\/|node_modules|[A-Za-z]:\\|\bat\s+\S+\s*\()/i.test(
      cleaned
    )
  ) {
    return 'Invalid request.';
  }
  return cleaned;
}

export function apiErrorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  const rawStatus = typeof (err as { status?: unknown })?.status === 'number' ? Number((err as { status: number }).status) : 500;
  const status = rawStatus >= 400 && rawStatus < 600 ? rawStatus : 500;
  const errorName = err instanceof Error ? sanitizeLogField(err.name, 64) : 'UnknownError';
  const correlationId = getRequestCorrelationId(req);

  // Structured error logging without request bodies, cookies, headers, PII, stack traces, or secrets
  const errorPayload = {
    logType: 'SECURITY_AUDIT',
    level: status >= 500 ? 'ERROR' : 'WARN',
    event: 'api_error',
    code: 'API_ERROR',
    timestamp: new Date().toISOString(),
    correlationId,
    method: sanitizeLogField(req.method, 12),
    path: sanitizeLogField(req.path, 160),
    status,
    errorName,
  };
  if (status >= 500) {
    console.error(JSON.stringify(errorPayload));
  } else {
    console.info(JSON.stringify(errorPayload));
  }
  if (res.headersSent) return;
  res.setHeader('X-Request-Id', correlationId);
  if (status === 413) {
    return res.status(413).json({
      error: 'Payload Too Large',
      message: 'The submitted request payload exceeds server size limits.',
      requestId: correlationId,
    });
  }
  if (err instanceof SyntaxError) {
    return res.status(400).json({
      error: 'Malformed JSON',
      message: 'Request body must be valid JSON.',
      requestId: correlationId,
    });
  }
  return res.status(status).json({
    error: status >= 500 ? 'Internal Server Error' : 'Request Error',
    message:
      status >= 500
        ? 'An unexpected error occurred while processing the request.'
        : sanitizeClientErrorMessage(String((err as Error)?.message || 'Invalid request.')),
    requestId: correlationId,
  });
}
