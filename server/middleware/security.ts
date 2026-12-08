import type { NextFunction, Request, Response } from 'express';

export function securityHeadersMiddleware(req: Request, res: Response, next: NextFunction) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(self)');
  if (req.path.startsWith('/api/')) {
    res.setHeader('X-Frame-Options', 'DENY');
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
  const host = (req.headers['x-forwarded-host'] as string || req.get('host') || '').split(',')[0].trim().toLowerCase();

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

export function apiErrorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  console.error('[NCH API Error]', err);
  if (res.headersSent) return;
  const status = typeof (err as { status?: unknown })?.status === 'number' ? Number((err as { status: number }).status) : 500;
  if (status === 413) {
    return res.status(413).json({
      error: 'Payload Too Large',
      message: 'The submitted request payload exceeds server size limits.',
    });
  }
  if (err instanceof SyntaxError) {
    return res.status(400).json({
      error: 'Malformed JSON',
      message: 'Request body must be valid JSON.',
    });
  }
  return res.status(status >= 400 && status < 600 ? status : 500).json({
    error: status >= 500 ? 'Internal Server Error' : 'Request Error',
    message: status >= 500 ? 'An unexpected error occurred while processing the request.' : String((err as Error)?.message || 'Invalid request.'),
  });
}
