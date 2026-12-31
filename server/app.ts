import compression from 'compression';
import express, { type Express, type NextFunction, type Request, type RequestHandler, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import {
  ALLOWED_PUBLIC_HOSTS,
  getEnvConfig,
  isAllowedAppHost,
  maskSecret,
  ROOT_DIR,
  runEnvironmentValidation,
  STORE_CANONICAL_METADATA,
  timingSafeCompare,
} from './config/env.ts';
import { createAdminAuthManager, type AuthenticatedAdminRequest } from './middleware/adminAuth.ts';
import {
  adminAuthLimiter,
  aiEndpointLimiter,
  easypaisaCallbackLimiter,
  generalApiLimiter,
  jazzCashCallbackLimiter,
  mfaVerifyLimiter,
  orderPlacementLimiter,
  orderTrackingLimiter,
  passwordChangeLimiter,
  paymentWebhookLimiter,
  reviewLimiter,
} from './middleware/rateLimit.ts';
import {
  apiErrorHandler,
  escapeHtml,
  getRequestCorrelationId,
  privateNoStoreMiddleware,
  requestCorrelationMiddleware,
  sanitizeString,
  securityHeadersMiddleware,
} from './middleware/security.ts';
import { getDailyExchangeRate } from './services/fxService.ts';
import { createGeminiService, GeminiServiceError, type GeminiClientLike } from './services/geminiService.ts';
import { createInventoryService, InventoryServiceError } from './services/inventoryService.ts';
import { createOrderService, OrderServiceError } from './services/orderService.ts';
import { createPaymentService, PaymentServiceError } from './services/paymentService.ts';
import { PersistentStore } from './store/persistentStore.ts';
import { generateMetaCommerceCatalogCsv } from '../src/utils/whatsappCatalogSync.ts';
import type { OrderStatus } from '../src/types.ts';

export interface CreateNchAppOptions {
  dataFilePath?: string;
  geminiClient?: GeminiClientLike;
  disableRateLimits?: boolean;
}

const MAX_UPLOAD_BINARY_BYTES = 5 * 1024 * 1024; // 5 MB

function detectSafeImageFormat(buf: Buffer): 'png' | 'jpg' | 'webp' | null {
  if (buf.length < 12) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return 'png';
  }
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'jpg';
  }
  // WEBP: RIFF....WEBP
  if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') {
    return 'webp';
  }
  return null;
}

export function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown> | unknown
): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

function extractCleanHostname(rawHostHeader: string | undefined): string {
  const first = String(rawHostHeader || '').split(',')[0].trim().toLowerCase();
  if (!first) return '';
  try {
    return new URL(`http://${first}`).hostname.toLowerCase();
  } catch {
    return '';
  }
}

function resolveBaseUrl(req: Request): string {
  const cfg = getEnvConfig();
  if (cfg.appUrl) return cfg.appUrl;
  // Never trust client-supplied X-Forwarded-Host / X-Forwarded-Proto headers
  const cleanHost = extractCleanHostname(req.get('host'));
  if (cleanHost && isAllowedAppHost(cleanHost)) {
    return `https://${cleanHost}`;
  }
  return cfg.isProduction ? 'https://niazcloth.ai.studio' : `http://localhost:${cfg.port}`;
}

export function createNchApp(options: CreateNchAppOptions = {}): {
  app: Express;
  store: PersistentStore;
  orderService: ReturnType<typeof createOrderService>;
} {
  const app = express();
  const cfg = getEnvConfig();
  const store = new PersistentStore(options.dataFilePath);
  const auth = createAdminAuthManager(store);
  const orderService = createOrderService(store);
  const paymentService = createPaymentService(store);
  const inventoryService = createInventoryService(store);
  const geminiService = createGeminiService(store, options.geminiClient);

  // Cloud Run sits behind a single trusted Google Front End proxy hop.
  // In local dev/test, disable proxy header trust so req.ip reflects the socket peer address.
  const trustProxyEnv = (process.env.TRUST_PROXY || '').trim().toLowerCase();
  if (trustProxyEnv === 'false' || trustProxyEnv === '0') {
    app.set('trust proxy', false);
  } else if (/^\d+$/.test(trustProxyEnv)) {
    app.set('trust proxy', Number(trustProxyEnv));
  } else {
    app.set('trust proxy', cfg.isProduction ? 1 : false);
  }

  app.disable('x-powered-by');
  app.use(requestCorrelationMiddleware);
  app.use(compression({ threshold: 1024 }));
  app.use(securityHeadersMiddleware);

  // Route-scoped rate limiters for callback/webhook endpoints mounted before global JSON parser
  const epCallbackRateMiddleware = options.disableRateLimits
    ? (_r: Request, _s: Response, n: NextFunction) => n()
    : easypaisaCallbackLimiter;
  const webhookRateMiddleware = options.disableRateLimits
    ? (_r: Request, _s: Response, n: NextFunction) => n()
    : paymentWebhookLimiter;

  // Easypaisa callback/IPN route parses raw body for HMAC verification BEFORE global JSON parser
  app.post(
    '/api/payments/easypaisa/callback',
    privateNoStoreMiddleware,
    epCallbackRateMiddleware,
    express.raw({ type: 'application/json', limit: '256kb' }),
    asyncHandler(async (req: Request, res: Response) => {
      try {
        const rawPayload = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : JSON.stringify(req.body || {});
        let parsedBody: Record<string, unknown> = {};
        try {
          parsedBody = Buffer.isBuffer(req.body) ? JSON.parse(rawPayload) : (req.body || {});
        } catch {
          return res.status(400).json({ error: 'Invalid Easypaisa callback JSON payload.' });
        }
        const signatureHeader = String(
          req.headers['x-easypaisa-signature'] ||
            req.headers['x-webhook-signature'] ||
            ''
        );
        const result = await paymentService.processEasypaisaCallback({
          rawPayload,
          signatureHeader,
          body: parsedBody,
          correlationId: getRequestCorrelationId(req),
        });
        return res.json({ success: true, ...result });
      } catch (err) {
        if (err instanceof PaymentServiceError) {
          return res.status(err.statusCode).json({ error: err.code, message: err.message });
        }
        return res.status(500).json({ error: 'Easypaisa callback processing failed.' });
      }
    })
  );

  // Payment webhook route parses raw buffer for HMAC verification BEFORE global JSON parser
  app.post(
    '/api/payments/webhook/:provider',
    privateNoStoreMiddleware,
    webhookRateMiddleware,
    express.raw({ type: 'application/json', limit: '256kb' }),
    asyncHandler(async (req: Request, res: Response) => {
      try {
        const rawPayload = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : JSON.stringify(req.body || {});
        let parsedBody: any = {};
        try {
          parsedBody = Buffer.isBuffer(req.body) ? JSON.parse(rawPayload) : req.body;
        } catch {
          return res.status(400).json({ error: 'Invalid webhook JSON payload.' });
        }
        const signatureHeader = String(
          req.headers['x-webhook-signature'] ||
            req.headers['x-easypaisa-signature'] ||
            ''
        );
        const result = await paymentService.processSignedWebhook({
          provider: sanitizeString(req.params.provider, 40),
          rawPayload,
          signatureHeader,
          body: parsedBody,
        });
        return res.json({ success: true, ...result });
      } catch (err) {
        if (err instanceof PaymentServiceError) {
          return res.status(err.statusCode).json({ error: err.message });
        }
        return res.status(500).json({ error: 'Webhook processing failed.' });
      }
    })
  );

  // Route-scoped larger JSON limit strictly for image uploads
  app.use('/api/admin/upload-image', express.json({ limit: '8mb' }));

  // Global safe 1MB JSON limit for all remaining endpoints
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true, limit: '1mb' }));

  // Static images with safe content-type headers & no-sniff
  const publicImagesDir = path.resolve(ROOT_DIR, 'public', 'images');
  app.use(
    '/images/opt',
    express.static(path.join(publicImagesDir, 'opt'), {
      maxAge: '365d',
      immutable: true,
      etag: true,
      lastModified: true,
      setHeaders: (res: Response, filePath: string) => {
        if (filePath.endsWith('.avif')) res.setHeader('Content-Type', 'image/avif');
        else if (filePath.endsWith('.webp')) res.setHeader('Content-Type', 'image/webp');
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      },
    })
  );

  const imageStaticOptions = {
    maxAge: '7d',
    etag: true,
    lastModified: true,
    setHeaders: (res: Response, filePath: string) => {
      if (filePath.endsWith('.avif')) res.setHeader('Content-Type', 'image/avif');
      else if (filePath.endsWith('.webp')) res.setHeader('Content-Type', 'image/webp');
      res.setHeader('Cache-Control', 'public, max-age=604800, stale-while-revalidate=86400');
    },
  };
  app.use('/images', express.static(publicImagesDir, imageStaticOptions));
  app.use('/src/assets/images', express.static(publicImagesDir, imageStaticOptions));

  // Public PWA icons & metadata
  app.get('/icon.svg', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'public, max-age=604800, stale-while-revalidate=86400');
    res.sendFile(path.resolve(ROOT_DIR, 'public', 'icon.svg'));
  });
  app.get('/favicon.ico', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'public, max-age=604800, stale-while-revalidate=86400');
    res.sendFile(path.resolve(ROOT_DIR, 'public', 'favicon.ico'));
  });

  // Dynamic XML sitemap grounded in current host & active catalog slugs
  app.get('/sitemap.xml', (req: Request, res: Response) => {
    const baseUrl = resolveBaseUrl(req);
    const today = new Date().toISOString().slice(0, 10);
    const activeProducts = store.getSnapshot().products.filter((p) => !p.archived);
    const staticRoutes = [
      { loc: '/', changefreq: 'daily', priority: '1.0' },
      { loc: '/shop', changefreq: 'daily', priority: '0.9' },
      { loc: '/location', changefreq: 'monthly', priority: '0.8' },
      { loc: '/compare', changefreq: 'weekly', priority: '0.6' },
      { loc: '/legal', changefreq: 'monthly', priority: '0.4' },
    ];
    const urlEntries = [
      ...staticRoutes.map(
        (r) =>
          `  <url>\n    <loc>${escapeHtml(baseUrl + r.loc)}</loc>\n    <lastmod>${today}</lastmod>\n    <changefreq>${r.changefreq}</changefreq>\n    <priority>${r.priority}</priority>\n  </url>`
      ),
      ...activeProducts.map(
        (p) =>
          `  <url>\n    <loc>${escapeHtml(`${baseUrl}/product/${encodeURIComponent(p.slug || p.id)}`)}</loc>\n    <lastmod>${today}</lastmod>\n    <changefreq>weekly</changefreq>\n    <priority>0.8</priority>\n  </url>`
      ),
    ];

    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urlEntries.join('\n')}\n</urlset>`;
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600, s-maxage=86400');
    res.send(xml);
  });

  // Environment-aware robots.txt
  app.get('/robots.txt', (req: Request, res: Response) => {
    const baseUrl = resolveBaseUrl(req);
    const reqHost = extractCleanHostname(req.get('host'));
    let baseHost = '';
    try {
      baseHost = new URL(baseUrl).hostname.toLowerCase();
    } catch {
      baseHost = '';
    }
    const currentCfg = getEnvConfig();
    const isLivePublicHost =
      currentCfg.isProduction ||
      ALLOWED_PUBLIC_HOSTS.has(baseHost) ||
      ALLOWED_PUBLIC_HOSTS.has(reqHost);
    if (!isLivePublicHost) {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
      return res.send(`# Staging / Preview Environment\nUser-agent: *\nDisallow: /\n`);
    }
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    return res.send(
      `User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /cart\nDisallow: /checkout\nDisallow: /track-order\nDisallow: /api/\n\nSitemap: ${baseUrl}/sitemap.xml\n`
    );
  });

  // Safe Google Search Console verification endpoint (strict hex token + HTML escaping)
  app.get('/google:token.html', (req: Request, res: Response) => {
    const token = String(req.params.token || '');
    if (!/^[a-fA-F0-9]{8,64}$/.test(token)) {
      return res.status(400).type('text/plain').send('Invalid verification token format.');
    }
    const safeToken = escapeHtml(token);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.send(`google-site-verification: google${safeToken}.html`);
  });

  // FCM service worker isolation route
  app.get('/firebase-messaging-sw.js', (_req: Request, res: Response) => {
    const candidates = [
      path.resolve(ROOT_DIR, 'public', 'firebase-messaging-sw.js'),
      path.resolve(ROOT_DIR, 'dist', 'firebase-messaging-sw.js'),
    ];
    const target = candidates.find((p) => fs.existsSync(p));
    if (!target) {
      return res.status(404).type('application/javascript').send('// FCM SW not found');
    }
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, must-revalidate');
    res.setHeader('Service-Worker-Allowed', '/firebase-cloud-messaging-push-scope');
    return res.sendFile(target);
  });

  // Apply general rate limit and private no-store headers on API routes
  if (!options.disableRateLimits) {
    app.use('/api', generalApiLimiter);
  }
  app.use(
    ['/api/orders', '/api/admin', '/api/inventory', '/api/payments', '/api/diagnostics', '/api/cache'],
    privateNoStoreMiddleware
  );

  // ===================================== //
  // PUBLIC HEALTH, VERSION, METADATA & FX  //
  // ===================================== //
  const devBootVersion = `dev-${new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 14)}`;
  const readReleaseMetadata = () => {
    const cfg = getEnvConfig();
    const distVersionPath = path.resolve(ROOT_DIR, 'dist', 'version.json');
    if (fs.existsSync(distVersionPath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(distVersionPath, 'utf8'));
        return {
          version: String(parsed.version || devBootVersion),
          buildTime: String(parsed.buildTime || new Date().toISOString()),
          cacheSchema: Number(parsed.cacheSchema || 2),
          environment: cfg.isProduction ? 'production' : 'development',
        };
      } catch {
        // Fallback below
      }
    }
    return {
      version: devBootVersion,
      buildTime: new Date().toISOString(),
      cacheSchema: 2,
      environment: cfg.isProduction ? 'production' : 'development',
    };
  };

  app.get('/api/version', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.json(readReleaseMetadata());
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    const report = runEnvironmentValidation();
    const snap = store.getSnapshot();
    const release = readReleaseMetadata();
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      status: 'online',
      readiness: report.overallStatus,
      environmentMode: report.environmentMode,
      version: release.version,
      buildTime: release.buildTime,
      store: STORE_CANONICAL_METADATA.name,
      founded: STORE_CANONICAL_METADATA.founded,
      catalogCount: snap.products.filter((p) => !p.archived).length,
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/store-info', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.json({
      ...STORE_CANONICAL_METADATA,
      settings: store.getSnapshot().storeSettings,
    });
  });

  app.get('/api/exchange-rate', asyncHandler(async (req: Request, res: Response) => {
    const force = req.query.refresh === 'true';
    const { payload, cacheStatus } = await getDailyExchangeRate(force);
    res.setHeader('X-Cache-Status', cacheStatus);
    res.setHeader('Cache-Control', 'public, max-age=1800, stale-while-revalidate=86400');
    res.json(payload);
  }));

  app.get('/api/payments/gateways', (_req: Request, res: Response) => {
    res.json(paymentService.getGatewayCapabilities());
  });

  // JazzCash IPN / return callback (rate-limited; accepts JSON or application/x-www-form-urlencoded)
  const jcCallbackRateMiddleware = options.disableRateLimits
    ? (_r: Request, _s: Response, n: NextFunction) => n()
    : jazzCashCallbackLimiter;
  app.post('/api/payments/jazzcash/callback', jcCallbackRateMiddleware, asyncHandler(async (req: Request, res: Response) => {
    try {
      const result = await paymentService.processJazzCashCallback(
        (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>,
        getRequestCorrelationId(req)
      );
      return res.json({ success: true, ...result });
    } catch (err) {
      if (err instanceof PaymentServiceError) {
        return res.status(err.statusCode).json({ error: err.code, message: err.message });
      }
      return res.status(500).json({ error: 'JazzCash callback processing failed.' });
    }
  }));

  // ===================================== //
  // PUBLIC CATALOG & WHATSAPP FEED         //
  // ===================================== //
  app.get('/api/products', (req: Request, res: Response) => {
    const result = inventoryService.queryProducts({
      page: Number(req.query.page) || 1,
      limit: Number(req.query.limit) || 24,
      gender: typeof req.query.gender === 'string' ? req.query.gender : undefined,
      fabric: typeof req.query.fabric === 'string' ? req.query.fabric : undefined,
      season: typeof req.query.season === 'string' ? req.query.season : undefined,
      search: typeof req.query.search === 'string' ? req.query.search : undefined,
      sortBy: typeof req.query.sortBy === 'string' ? req.query.sortBy : undefined,
      inStockOnly: req.query.inStockOnly === 'true',
      includeArchived: false,
    });
    res.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
    res.json(result);
  });

  app.get('/api/products/:idOrSlug', (req: Request, res: Response) => {
    const needle = sanitizeString(req.params.idOrSlug, 160);
    const product = store
      .getSnapshot()
      .products.find((p) => !p.archived && (p.id === needle || p.slug === needle || p.sku === needle));
    if (!product) {
      return res.status(404).json({ error: 'Product not found.' });
    }
    res.setHeader('Cache-Control', 'public, max-age=120');
    return res.json(product);
  });

  app.get('/api/catalog/whatsapp.csv', (req: Request, res: Response) => {
    const baseUrl = resolveBaseUrl(req);
    const activeProducts = store.getSnapshot().products.filter((p) => !p.archived);
    const csv = generateMetaCommerceCatalogCsv(activeProducts, baseUrl);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="niaz_whatsapp_catalog_feed.csv"');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.send(`\uFEFF${csv}`);
  });

  // ===================================== //
  // PUBLIC REVIEWS (RATE-LIMITED)          //
  // ===================================== //
  app.get('/api/reviews', (req: Request, res: Response) => {
    const productId = typeof req.query.productId === 'string' ? sanitizeString(req.query.productId, 128) : '';
    const all = store.getSnapshot().reviews;
    const list = productId ? all.filter((r) => !r.productId || r.productId === productId) : all;
    res.setHeader('Cache-Control', 'public, max-age=120');
    res.json(list);
  });

  app.post('/api/reviews', reviewLimiter, asyncHandler(async (req: Request, res: Response) => {
    const authorName = sanitizeString(req.body?.authorName, 80);
    const comment = sanitizeString(req.body?.comment, 800);
    const city = sanitizeString(req.body?.city || 'Rawalpindi', 60);
    const productId = req.body?.productId ? sanitizeString(req.body.productId, 128) : undefined;
    const rating = Math.round(Number(req.body?.rating));

    if (authorName.length < 2 || comment.length < 5 || !Number.isFinite(rating) || rating < 1 || rating > 5) {
      return res.status(400).json({
        error: 'Author name (2+ chars), rating (1-5), and comment (5+ chars) are required.',
      });
    }

    if (productId) {
      const exists = store.getSnapshot().products.some((p) => !p.archived && p.id === productId);
      if (!exists) {
        return res.status(404).json({ error: 'Referenced product does not exist.' });
      }
    }

    const review = {
      id: `rev-${Date.now()}`,
      productId,
      authorName,
      rating,
      comment,
      city,
      createdAt: new Date().toISOString(),
      verified: false, // Only store-verified purchases set verified: true
      verifiedBuyer: false,
    };

    await store.withMutation((state) => {
      state.reviews.unshift(review);
      if (state.reviews.length > 500) state.reviews.pop();
    });
    return res.status(201).json(review);
  }));

  // ===================================== //
  // ORDERS & IDOR-SAFE TRACKING            //
  // ===================================== //
  const orderRateMiddleware = options.disableRateLimits ? (_r: Request, _s: Response, n: NextFunction) => n() : orderPlacementLimiter;
  const trackRateMiddleware = options.disableRateLimits ? (_r: Request, _s: Response, n: NextFunction) => n() : orderTrackingLimiter;

  app.post('/api/orders', orderRateMiddleware, asyncHandler(async (req: Request, res: Response) => {
    try {
      const { customer, items, paymentMethod, paymentDetails, idempotencyKey, currency, fxRate } =
        req.body || {};
      const result = await orderService.placeAuthoritativeOrder({
        customer,
        items,
        paymentMethod,
        paymentDetails,
        idempotencyKey,
        currency,
        fxRate,
        correlationId: getRequestCorrelationId(req),
      });
      return res.status(result.idempotentReplay ? 200 : 201).json({
        success: true,
        idempotentReplay: result.idempotentReplay,
        message: result.idempotentReplay
          ? 'Duplicate submission prevented via idempotency key; returning original order.'
          : 'Order verified and recorded authoritatively on server.',
        order: result.order,
        trackingToken: result.trackingToken,
      });
    } catch (err) {
      if (err instanceof OrderServiceError) {
        return res.status(err.statusCode).json({ error: err.code, message: err.message });
      }
      throw err;
    }
  }));

  app.get('/api/orders/track/:id', trackRateMiddleware, (req: Request, res: Response) => {
    try {
      const phone = typeof req.query.phone === 'string' ? req.query.phone : undefined;
      const trackingToken =
        typeof req.query.trackingToken === 'string'
          ? req.query.trackingToken
          : typeof req.query.token === 'string'
          ? req.query.token
          : typeof req.headers['x-tracking-token'] === 'string'
          ? req.headers['x-tracking-token']
          : undefined;
      const summary = orderService.trackOrderSecure(req.params.id, phone, trackingToken);
      return res.json(summary);
    } catch (err) {
      if (err instanceof OrderServiceError) {
        return res.status(err.statusCode).json({ error: err.code, message: err.message });
      }
      throw err;
    }
  });

  // Public rate-limited Easypaisa / JazzCash initiation & retry (never trusts client totals or accepts MPIN/OTP)
  app.post('/api/payments/initiate', orderRateMiddleware, asyncHandler(async (req: Request, res: Response) => {
    try {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const rawGateway = sanitizeString(body.gateway, 32).toLowerCase();
      if (rawGateway !== 'easypaisa' && rawGateway !== 'jazzcash') {
        return res.status(400).json({
          error: 'INVALID_GATEWAY',
          message: 'Gateway must be "easypaisa" or "jazzcash".',
        });
      }

      // Check forbidden wallet secret fields before creating any order
      const forbiddenFields = ['mpin', 'pin', 'walletPin', 'wallet_pin', 'otp', 'oneTimePassword', 'secretPin'];
      const foundForbidden = forbiddenFields.find((f) => f in body);
      if (foundForbidden) {
        return res.status(400).json({
          error: 'FORBIDDEN_WALLET_SECRET',
          message: `Security error: '${foundForbidden}' must never be submitted on this website. Approve payment exclusively in your official Easypaisa or JazzCash mobile prompt.`,
        });
      }

      const mobileNumber = sanitizeString(body.mobileNumber, 32);
      const cnicLast6 = body.cnicLast6 ? sanitizeString(body.cnicLast6, 12) : undefined;
      let orderId = body.orderId ? sanitizeString(body.orderId, 64) : '';
      let phoneForCheck = body.phone ? sanitizeString(body.phone, 32) : '';

      // If no orderId supplied, atomically create authoritative order first (server calculates PKR total & reserves stock once)
      const correlationId = getRequestCorrelationId(req);
      let trackingToken: string | undefined;
      if (!orderId) {
        const { customer, items, idempotencyKey, currency, fxRate } = body as any;
        const created = await orderService.placeAuthoritativeOrder({
          customer,
          items,
          paymentMethod: rawGateway === 'easypaisa' ? 'EasyPaisa' : 'JazzCash',
          paymentDetails: { senderNumber: mobileNumber },
          idempotencyKey,
          currency,
          fxRate,
          correlationId,
          isApiGatewayInitiation: true,
        });
        orderId = created.order.id;
        phoneForCheck = created.order.customer.phone;
        trackingToken = created.trackingToken;
      }

      const initResult = await paymentService.initiateWalletPayment({
        orderId,
        phone: phoneForCheck,
        gateway: rawGateway,
        mobileNumber,
        cnicLast6,
        rawBody: body,
        correlationId,
      });

      const httpStatus = initResult.outcome === 'paid' ? 200 : initResult.outcome === 'pending' || initResult.outcome === 'timeout' ? 202 : 402;
      return res.status(httpStatus).json({
        success: initResult.outcome === 'paid' || initResult.outcome === 'pending' || initResult.outcome === 'timeout',
        trackingToken,
        ...initResult,
      });
    } catch (err) {
      if (err instanceof OrderServiceError) {
        return res.status(err.statusCode).json({ error: err.code, message: err.message });
      }
      if (err instanceof PaymentServiceError) {
        return res.status(err.statusCode).json({ error: err.code, message: err.message });
      }
      throw err;
    }
  }));

  // IDOR-safe phone-verified payment status polling / live provider inquiry
  app.get('/api/payments/status/:orderId', trackRateMiddleware, asyncHandler(async (req: Request, res: Response) => {
    try {
      const phone = typeof req.query.phone === 'string' ? req.query.phone : undefined;
      const trackingToken =
        typeof req.query.trackingToken === 'string'
          ? req.query.trackingToken
          : typeof req.query.token === 'string'
          ? req.query.token
          : typeof req.headers['x-tracking-token'] === 'string'
          ? req.headers['x-tracking-token']
          : undefined;
      const shouldVerify = req.query.verify === 'true';
      const orderIdParam = sanitizeString(req.params.orderId, 64);
      const tokenMatches = trackingToken ? orderService.verifyTrackingToken(orderIdParam, trackingToken) : false;

      if (!shouldVerify) {
        const order = store.getSnapshot().orders.find((o) => o.id === orderIdParam);
        // Uniform 403 prevents order-ID enumeration.
        if (!order) {
          return res.status(403).json({ error: 'VERIFICATION_FAILED', message: 'Order not found or verification failed.' });
        }
        const cleanPhone = String(phone || '').replace(/\D/g, '');
        const suffix = cleanPhone.length >= 7 ? cleanPhone.slice(-7) : '';
        const orderDigits = String(order.customer?.phone || '').replace(/\D/g, '');
        const phoneMatches =
          Boolean(suffix) &&
          orderDigits.length >= 7 &&
          timingSafeCompare(orderDigits.slice(-7), suffix);
        if (!tokenMatches && !phoneMatches) {
          return res.status(403).json({ error: 'VERIFICATION_FAILED', message: 'Order not found or verification failed.' });
        }
        return res.json({
          orderId: order.id,
          orderStatus: order.status,
          paymentMethod: order.paymentMethod,
          paymentStatus: order.paymentDetails?.paymentStatus || 'Pending Verification',
          merchantTxnRef: order.paymentDetails?.merchantTxnRef,
          gatewayReference: order.paymentDetails?.gatewayReference,
          gatewayProvider: order.paymentDetails?.gatewayProvider,
          gatewayEnvironment: order.paymentDetails?.gatewayEnvironment,
          amountPkr: order.total,
          expectedAmountPkr: order.expectedAmountPkr ?? order.total,
          verifiedAmountReceivedPkr: order.verifiedAmountReceivedPkr ?? order.paymentDetails?.verifiedAmountReceivedPkr ?? 0,
          balanceDuePkr: order.balanceDuePkr ?? order.paymentDetails?.balanceDuePkr,
          overpaymentPkr: order.overpaymentPkr ?? order.paymentDetails?.overpaymentPkr ?? 0,
          overpaymentFlag: order.paymentDetails?.overpaymentFlag ?? false,
          paidAt: order.paymentDetails?.paidAt,
          date: order.date,
          responseCode: order.paymentDetails?.gatewayResponseCode,
          responseMessage: order.paymentDetails?.gatewayResponseMessage,
          smsNotification: order.paymentDetails?.smsNotification,
          mismatchFlag: order.paymentDetails?.mismatchFlag,
          mismatchReason: order.paymentDetails?.mismatchReason,
          inquiryPerformed: false,
        });
      }
      const status = await paymentService.inquireAndSyncOrderPayment({
        orderId: orderIdParam,
        phone,
        skipPhoneCheck: tokenMatches,
        actor: 'customer:status-check',
        correlationId: getRequestCorrelationId(req),
      });
      return res.json(status);
    } catch (err) {
      if (err instanceof PaymentServiceError) {
        return res.status(err.statusCode).json({ error: err.code, message: err.message });
      }
      throw err;
    }
  }));

  // ===================================== //
  // ADMIN AUTHENTICATION & PROTECTED APIs  //
  // ===================================== //
  const authRateMiddleware = options.disableRateLimits ? (_r: Request, _s: Response, n: NextFunction) => n() : adminAuthLimiter;
  const passwordRateMiddleware = options.disableRateLimits ? (_r: Request, _s: Response, n: NextFunction) => n() : passwordChangeLimiter;
  const mfaRateMiddleware = options.disableRateLimits ? (_r: Request, _s: Response, n: NextFunction) => n() : mfaVerifyLimiter;

  app.get('/api/admin/status', (_req: Request, res: Response) => {
    res.json(auth.getAuthStatus());
  });
  app.post('/api/admin/setup', authRateMiddleware, asyncHandler((req, res) => auth.handleSetup(req, res)));
  app.post('/api/admin/login', authRateMiddleware, asyncHandler((req, res) => auth.handleLogin(req, res)));
  app.get('/api/admin/verify', (req, res) => auth.handleVerify(req, res));
  app.get('/api/admin/mfa/status', auth.requireAdminAuth, (req, res) =>
    auth.handleMfaStatus(req as AuthenticatedAdminRequest, res)
  );
  app.post('/api/admin/mfa/enroll', auth.requireAdminAuth, asyncHandler((req, res) =>
    auth.handleMfaEnroll(req as AuthenticatedAdminRequest, res)
  ));
  app.post('/api/admin/mfa/confirm', auth.requireAdminAuth, mfaRateMiddleware, asyncHandler((req, res) =>
    auth.handleMfaConfirm(req as AuthenticatedAdminRequest, res)
  ));
  app.post('/api/admin/mfa/disable', auth.requireAdminAuth, mfaRateMiddleware, asyncHandler((req, res) =>
    auth.handleMfaDisable(req as AuthenticatedAdminRequest, res)
  ));
  app.post('/api/admin/mfa/reset', auth.requireAdminAuth, passwordRateMiddleware, asyncHandler((req, res) =>
    auth.handleMfaReset(req as AuthenticatedAdminRequest, res)
  ));
  app.post('/api/admin/change-password', auth.requireAdminAuth, passwordRateMiddleware, asyncHandler((req, res) =>
    auth.handleChangePassword(req as AuthenticatedAdminRequest, res)
  ));
  app.post('/api/admin/reset-password', auth.requireAdminAuth, passwordRateMiddleware, asyncHandler((req, res) =>
    auth.handleResetPassword(req as AuthenticatedAdminRequest, res)
  ));
  app.post('/api/admin/logout', asyncHandler((req, res) => auth.handleLogout(req, res)));

  // Protected: Admin Orders List + Status Transitions
  app.get('/api/orders', auth.requireAdminAuth, (req: Request, res: Response) => {
    const snap = store.getSnapshot();
    const statusFilter = typeof req.query.status === 'string' ? req.query.status : '';
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 100));
    const filtered = statusFilter && statusFilter !== 'All'
      ? snap.orders.filter((o) => o.status === statusFilter)
      : snap.orders;
    if (req.query.paginated === 'true') {
      const start = (page - 1) * limit;
      return res.json({
        items: filtered.slice(start, start + limit),
        total: filtered.length,
        page,
        limit,
      });
    }
    return res.json(filtered);
  });

  // Protected: Authoritative counter/phone order creation
  app.post('/api/admin/orders/manual', auth.requireAdminAuth, asyncHandler(async (req: Request, res: Response) => {
    try {
      const { customer, items, paymentMethod, paymentDetails, idempotencyKey } = req.body || {};
      const result = await orderService.placeAuthoritativeOrder({
        customer,
        items,
        paymentMethod,
        paymentDetails,
        idempotencyKey,
        correlationId: getRequestCorrelationId(req),
      });
      return res.status(result.idempotentReplay ? 200 : 201).json({
        success: true,
        order: result.order,
        trackingToken: result.trackingToken,
      });
    } catch (err) {
      if (err instanceof OrderServiceError) {
        return res.status(err.statusCode).json({ error: err.code, message: err.message });
      }
      throw err;
    }
  }));

  // Protected: Expire abandoned unpaid online order reservations and restore stock atomically
  app.post('/api/admin/orders/expire-pending', auth.requireAdminAuth, asyncHandler(async (req: AuthenticatedAdminRequest, res: Response) => {
    const maxAgeMinutes = req.body?.maxAgeMinutes !== undefined ? Number(req.body.maxAgeMinutes) : 60;
    const summary = await orderService.expireAbandonedPendingOrders({
      maxAgeMinutes: Number.isFinite(maxAgeMinutes) ? maxAgeMinutes : 60,
      actor: `admin:${req.adminUser?.username || 'admin'}`,
    });
    return res.json({ success: true, ...summary });
  }));

  app.patch('/api/orders/:id/status', auth.requireAdminAuth, asyncHandler(async (req: AuthenticatedAdminRequest, res: Response) => {
    try {
      const nextStatus = sanitizeString(req.body?.status, 32) as OrderStatus;
      const note = typeof req.body?.note === 'string' ? req.body.note : undefined;
      const updated = await orderService.transitionOrderStatus(
        req.params.id,
        nextStatus,
        req.adminUser?.username || 'admin',
        note
      );
      return res.json({ success: true, order: updated });
    } catch (err) {
      if (err instanceof OrderServiceError) {
        return res.status(err.statusCode).json({ error: err.code, message: err.message });
      }
      throw err;
    }
  }));

  // Protected: Strict Safe Image Upload (PNG/JPEG/WebP only + magic bytes + 5MB cap + path confinement)
  app.post('/api/admin/upload-image', auth.requireAdminAuth, (req: Request, res: Response) => {
    try {
      const { imageData, filename } = req.body || {};
      if (typeof imageData !== 'string' || !imageData) {
        return res.status(400).json({ error: 'No image data provided.' });
      }
      const match = imageData.match(/^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=]+)$/i);
      if (!match) {
        return res.status(415).json({
          error: 'Unsupported Image Format',
          message: 'Only base64-encoded PNG, JPEG, or WebP images are permitted.',
        });
      }
      const declaredType = match[1].toLowerCase() === 'jpeg' ? 'jpg' : match[1].toLowerCase();
      const decoded = Buffer.from(match[2], 'base64');
      if (decoded.length === 0 || decoded.length > MAX_UPLOAD_BINARY_BYTES) {
        return res.status(413).json({
          error: 'Image Too Large',
          message: 'Decoded image must be between 1 byte and 5 MB.',
        });
      }
      const actualFormat = detectSafeImageFormat(decoded);
      if (!actualFormat || (actualFormat !== declaredType && !(declaredType === 'jpg' && actualFormat === 'jpg'))) {
        return res.status(415).json({
          error: 'Invalid Binary Signature',
          message: 'Uploaded binary header does not match a valid PNG, JPEG, or WebP image.',
        });
      }

      const safeBase = sanitizeString(filename || 'fabric', 40)
        .replace(/\.[^.]+$/, '')
        .replace(/[^a-zA-Z0-9_-]/g, '_') || 'fabric';
      const newFileName = `${safeBase}_${Date.now()}.${actualFormat}`;

      const allowedRoot = path.resolve(ROOT_DIR, 'public', 'images');
      if (!fs.existsSync(allowedRoot)) fs.mkdirSync(allowedRoot, { recursive: true });
      const destPath = path.resolve(allowedRoot, newFileName);
      if (!destPath.startsWith(allowedRoot + path.sep)) {
        return res.status(403).json({ error: 'Forbidden path.' });
      }
      fs.writeFileSync(destPath, decoded);
      return res.status(201).json({ success: true, url: `/images/${newFileName}`, filename: newFileName });
    } catch {
      return res.status(500).json({ error: 'Failed to store uploaded image.' });
    }
  });

  // Protected: Admin Inventory, Suppliers, POs & Bulk CSV
  app.get('/api/inventory/overview', auth.requireAdminAuth, (_req: Request, res: Response) => {
    const snap = store.getSnapshot();
    const active = snap.products.filter((p) => !p.archived);
    const lowStock = active.filter(
      (p) => (p.stockQuantity ?? 0) <= (p.lowStockThreshold ?? 5)
    );
    const totalInventoryRetailValue = active.reduce(
      (sum, p) => sum + p.price * Math.max(0, p.stockQuantity ?? 0),
      0
    );
    const totalInventoryCostValue = active.reduce(
      (sum, p) => sum + (p.costPrice ?? Math.round(p.price * 0.68)) * Math.max(0, p.stockQuantity ?? 0),
      0
    );
    res.json({
      productsCount: active.length,
      totalUnitsInStock: active.reduce((sum, p) => sum + Math.max(0, p.stockQuantity ?? 0), 0),
      lowStockCount: lowStock.length,
      lowStockProducts: lowStock,
      totalInventoryRetailValue,
      totalInventoryCostValue,
      projectedGrossMarginPkr: totalInventoryRetailValue - totalInventoryCostValue,
      stockMovements: snap.stockMovements.slice(0, 100),
      suppliers: snap.suppliers,
      purchaseOrders: snap.purchaseOrders,
    });
  });

  app.get('/api/inventory/products', auth.requireAdminAuth, (req: Request, res: Response) => {
    const result = inventoryService.queryProducts({
      page: Number(req.query.page) || 1,
      limit: Number(req.query.limit) || 200,
      includeArchived: req.query.includeArchived !== 'false',
      search: typeof req.query.search === 'string' ? req.query.search : undefined,
      gender: typeof req.query.gender === 'string' ? req.query.gender : undefined,
    });
    res.json(result);
  });

  app.post('/api/inventory/products', auth.requireAdminAuth, asyncHandler(async (req: AuthenticatedAdminRequest, res: Response) => {
    try {
      const product = await inventoryService.upsertProduct(req.body || {}, req.adminUser?.username || 'admin');
      res.status(201).json({ success: true, product });
    } catch (err) {
      if (err instanceof InventoryServiceError) return res.status(err.statusCode).json({ error: err.message });
      throw err;
    }
  }));

  app.patch('/api/inventory/products/:id/archive', auth.requireAdminAuth, asyncHandler(async (req: AuthenticatedAdminRequest, res: Response) => {
    try {
      const archived = req.body?.archived !== false;
      const product = await inventoryService.setProductArchived(
        sanitizeString(req.params.id, 128),
        archived,
        req.adminUser?.username || 'admin'
      );
      res.json({ success: true, product });
    } catch (err) {
      if (err instanceof InventoryServiceError) return res.status(err.statusCode).json({ error: err.message });
      throw err;
    }
  }));

  // Protected: Admin review moderation (verify/delete)
  app.patch('/api/reviews/:id', auth.requireAdminAuth, asyncHandler(async (req: Request, res: Response) => {
    const id = sanitizeString(req.params.id, 128);
    let updated: any = null;
    await store.withMutation((state) => {
      const rev = state.reviews.find((r) => r.id === id);
      if (!rev) return;
      if (typeof req.body?.verified === 'boolean') rev.verified = req.body.verified;
      updated = rev;
    });
    if (!updated) return res.status(404).json({ error: 'Review not found.' });
    return res.json({ success: true, review: updated });
  }));

  app.delete('/api/reviews/:id', auth.requireAdminAuth, asyncHandler(async (req: Request, res: Response) => {
    const id = sanitizeString(req.params.id, 128);
    let removed = false;
    await store.withMutation((state) => {
      const before = state.reviews.length;
      state.reviews = state.reviews.filter((r) => r.id !== id);
      removed = state.reviews.length < before;
    });
    if (!removed) return res.status(404).json({ error: 'Review not found.' });
    return res.json({ success: true });
  }));

  app.post('/api/inventory/adjust', auth.requireAdminAuth, asyncHandler(async (req: AuthenticatedAdminRequest, res: Response) => {
    try {
      const result = await inventoryService.adjustStock({
        productId: sanitizeString(req.body?.productId, 128),
        delta: Number(req.body?.delta),
        note: sanitizeString(req.body?.note || 'Manual adjustment', 200),
        actor: req.adminUser?.username || 'admin',
      });
      res.json({ success: true, ...result });
    } catch (err) {
      if (err instanceof InventoryServiceError) return res.status(err.statusCode).json({ error: err.message });
      throw err;
    }
  }));

  app.post('/api/inventory/suppliers', auth.requireAdminAuth, asyncHandler(async (req: Request, res: Response) => {
    try {
      const supplier = await inventoryService.addSupplier(req.body || {});
      res.status(201).json({ success: true, supplier });
    } catch (err) {
      if (err instanceof InventoryServiceError) return res.status(err.statusCode).json({ error: err.message });
      throw err;
    }
  }));

  app.post('/api/inventory/purchase-orders', auth.requireAdminAuth, asyncHandler(async (req: Request, res: Response) => {
    try {
      const po = await inventoryService.createPurchaseOrder(req.body || {});
      res.status(201).json({ success: true, purchaseOrder: po });
    } catch (err) {
      if (err instanceof InventoryServiceError) return res.status(err.statusCode).json({ error: err.message });
      throw err;
    }
  }));

  app.post('/api/inventory/purchase-orders/:id/receive', auth.requireAdminAuth, asyncHandler(async (req: AuthenticatedAdminRequest, res: Response) => {
    try {
      const po = await inventoryService.receivePurchaseOrder(req.params.id, req.adminUser?.username || 'admin');
      res.json({ success: true, purchaseOrder: po });
    } catch (err) {
      if (err instanceof InventoryServiceError) return res.status(err.statusCode).json({ error: err.message });
      throw err;
    }
  }));

  app.get('/api/inventory/export.csv', auth.requireAdminAuth, (_req: Request, res: Response) => {
    const csv = inventoryService.exportInventoryCsv();
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="nch_inventory_ledger.csv"');
    res.send(csv);
  });

  app.post('/api/inventory/import-csv', auth.requireAdminAuth, asyncHandler(async (req: AuthenticatedAdminRequest, res: Response) => {
    try {
      const result = await inventoryService.importStockCsvUpdates(
        String(req.body?.csvText || ''),
        req.adminUser?.username || 'admin'
      );
      res.json({ success: true, ...result });
    } catch (err) {
      if (err instanceof InventoryServiceError) return res.status(err.statusCode).json({ error: err.message });
      throw err;
    }
  }));

  // Protected: Payments Ledger, Reconciliation & Refunds
  app.get('/api/payments/ledger', auth.requireAdminAuth, (_req: Request, res: Response) => {
    const snap = store.getSnapshot();
    const auditByOrderId: Record<string, typeof snap.orders[number]['auditEvents']> = {};
    for (const order of snap.orders) {
      if (order.auditEvents && order.auditEvents.length > 0) {
        auditByOrderId[order.id] = order.auditEvents;
      }
    }
    res.json({
      transactions: snap.paymentTransactions,
      refunds: snap.refunds,
      smsLogs: snap.smsLogs.slice(0, 100),
      auditByOrderId,
      reconciliationSummary: paymentService.getReconciliationSummary(),
      capabilities: paymentService.getGatewayCapabilities(),
    });
  });

  app.get('/api/payments/reconciliation', auth.requireAdminAuth, (_req: Request, res: Response) => {
    const snap = store.getSnapshot();
    res.json({
      summary: paymentService.getReconciliationSummary(),
      mismatches: snap.paymentTransactions.filter((t) => Boolean(t.mismatchFlag)),
      pending: snap.paymentTransactions.filter((t) => t.status === 'Pending Verification'),
      failed: snap.paymentTransactions.filter(
        (t) => t.status === 'Failed' || t.status === 'Cancelled' || t.status === 'Expired'
      ),
    });
  });

  app.post('/api/payments/inquire', auth.requireAdminAuth, asyncHandler(async (req: AuthenticatedAdminRequest, res: Response) => {
    try {
      const orderId = sanitizeString(req.body?.orderId, 64);
      if (!orderId) {
        return res.status(400).json({ error: 'orderId is required.' });
      }
      const result = await paymentService.inquireAndSyncOrderPayment({
        orderId,
        skipPhoneCheck: true,
        actor: `admin:${req.adminUser?.username || 'admin'}`,
        correlationId: getRequestCorrelationId(req),
      });
      return res.json({ success: true, ...result });
    } catch (err) {
      if (err instanceof PaymentServiceError) {
        return res.status(err.statusCode).json({ error: err.code, message: err.message });
      }
      throw err;
    }
  }));

  app.patch('/api/payments/settings', auth.requireAdminAuth, asyncHandler(async (req: Request, res: Response) => {
    const body = req.body || {};
    const updates: { advancePaymentDiscountEnabled?: boolean; advancePaymentDiscountPercent?: 3 | 5 } = {};
    if (typeof body.advancePaymentDiscountEnabled === 'boolean') {
      updates.advancePaymentDiscountEnabled = body.advancePaymentDiscountEnabled;
    }
    if (body.advancePaymentDiscountPercent !== undefined) {
      const pct = Number(body.advancePaymentDiscountPercent);
      if (pct !== 3 && pct !== 5) {
        return res.status(400).json({
          error: 'INVALID_DISCOUNT_PERCENT',
          message: 'Advance payment discount rate must be strictly 3% or 5%.',
        });
      }
      updates.advancePaymentDiscountPercent = pct;
    }
    await store.withMutation((state) => {
      state.storeSettings = {
        ...state.storeSettings,
        ...updates,
      };
    });
    const settings = store.getSnapshot().storeSettings;
    return res.json({
      success: true,
      advancePaymentDiscount: {
        enabled: settings.advancePaymentDiscountEnabled !== false,
        percent: Number(settings.advancePaymentDiscountPercent) === 5 ? 5 : 3,
      },
      settings,
    });
  }));

  app.post('/api/payments/reconcile', auth.requireAdminAuth, asyncHandler(async (req: AuthenticatedAdminRequest, res: Response) => {
    try {
      const targetStatus = req.body?.status;
      if (!['Settled', 'Failed', 'Pending Verification'].includes(targetStatus)) {
        return res.status(400).json({ error: 'Invalid target reconciliation status.' });
      }
      const rawReceived = req.body?.verifiedAmountReceivedPkr;
      const verifiedAmountReceivedPkr =
        rawReceived !== undefined && rawReceived !== null && rawReceived !== ''
          ? Number(rawReceived)
          : undefined;
      const result = await paymentService.reconcileTransaction({
        transactionId: sanitizeString(req.body?.transactionId, 128),
        targetStatus,
        externalReference: req.body?.externalReference,
        verifiedAmountReceivedPkr,
        adminUsername: req.adminUser?.username || 'admin',
        correlationId: getRequestCorrelationId(req),
      });
      return res.json({ success: true, ...result });
    } catch (err) {
      if (err instanceof PaymentServiceError) {
        return res.status(err.statusCode).json({ error: err.message, code: err.code });
      }
      throw err;
    }
  }));

  app.post('/api/payments/refunds', auth.requireAdminAuth, asyncHandler(async (req: AuthenticatedAdminRequest, res: Response) => {
    try {
      const headerIdem = req.headers['idempotency-key'];
      const idempotencyKey =
        typeof req.body?.idempotencyKey === 'string'
          ? req.body.idempotencyKey
          : typeof headerIdem === 'string'
            ? headerIdem
            : undefined;
      const refund = await paymentService.recordRefund({
        orderId: sanitizeString(req.body?.orderId, 64),
        amountPkr: Number(req.body?.amountPkr),
        reason: sanitizeString(req.body?.reason, 240),
        adminUsername: req.adminUser?.username || 'admin',
        idempotencyKey,
        correlationId: getRequestCorrelationId(req),
      });
      return res.status(201).json({ success: true, refund });
    } catch (err) {
      if (err instanceof PaymentServiceError) {
        return res.status(err.statusCode).json({ error: err.message, code: err.code });
      }
      throw err;
    }
  }));

  app.post('/api/payments/refunds/:id/confirm', auth.requireAdminAuth, asyncHandler(async (req: AuthenticatedAdminRequest, res: Response) => {
    try {
      const refund = await paymentService.confirmManualRefund({
        refundId: sanitizeString(req.params.id, 128),
        adminUsername: req.adminUser?.username || 'admin',
        confirmationRef: sanitizeString(req.body?.confirmationRef, 120),
        correlationId: getRequestCorrelationId(req),
      });
      return res.json({ success: true, refund });
    } catch (err) {
      if (err instanceof PaymentServiceError) {
        return res.status(err.statusCode).json({ error: err.message, code: err.code });
      }
      throw err;
    }
  }));

  // Protected: Store Settings Update (explicit field allowlist to prevent mass assignment)
  app.put('/api/admin/settings', auth.requireAdminAuth, asyncHandler(async (req: Request, res: Response) => {
    const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
    if (body.advancePaymentDiscountPercent !== undefined) {
      const pct = Number(body.advancePaymentDiscountPercent);
      if (pct !== 3 && pct !== 5) {
        return res.status(400).json({
          error: 'INVALID_DISCOUNT_PERCENT',
          message: 'Advance payment discount rate must be strictly 3% or 5%.',
        });
      }
    }
    await store.withMutation((state) => {
      const cur = state.storeSettings;
      const safePromotions = Array.isArray(body.promotions)
        ? body.promotions
            .filter((p): p is Record<string, unknown> => Boolean(p && typeof p === 'object'))
            .slice(0, 20)
            .map((p) => ({
              id: sanitizeString(p.id, 64) || `promo-${Date.now()}`,
              title: sanitizeString(p.title, 120),
              discountPercent: Math.max(0, Math.min(80, Number(p.discountPercent) || 0)),
              startDate: sanitizeString(p.startDate, 40),
              endDate: sanitizeString(p.endDate, 40),
              active: Boolean(p.active),
            }))
            .filter((p) => p.title.length > 0)
        : cur.promotions;

      const parseFee = (raw: unknown, fallback: number) => {
        if (raw === undefined || raw === null || raw === '') return fallback;
        const n = Number(raw);
        return Number.isFinite(n) && n >= 0 ? Math.min(100000, n) : fallback;
      };

      state.storeSettings = {
        storeName: body.storeName !== undefined ? sanitizeString(body.storeName, 120) || cur.storeName : cur.storeName,
        tagline: body.tagline !== undefined ? sanitizeString(body.tagline, 180) : cur.tagline,
        phone: body.phone !== undefined ? sanitizeString(body.phone, 40) : cur.phone,
        whatsapp: body.whatsapp !== undefined ? sanitizeString(body.whatsapp, 40) : cur.whatsapp,
        address: body.address !== undefined ? sanitizeString(body.address, 260) : cur.address,
        announcementText:
          body.announcementText !== undefined ? sanitizeString(body.announcementText, 280) : cur.announcementText,
        easypaisaNumber:
          body.easypaisaNumber !== undefined ? sanitizeString(body.easypaisaNumber, 40) : cur.easypaisaNumber,
        easypaisaTitle:
          body.easypaisaTitle !== undefined ? sanitizeString(body.easypaisaTitle, 120) : cur.easypaisaTitle,
        jazzcashNumber:
          body.jazzcashNumber !== undefined ? sanitizeString(body.jazzcashNumber, 40) : cur.jazzcashNumber,
        jazzcashTitle:
          body.jazzcashTitle !== undefined ? sanitizeString(body.jazzcashTitle, 120) : cur.jazzcashTitle,
        shippingFee: parseFee(body.shippingFee, cur.shippingFee),
        freeShippingThreshold: parseFee(body.freeShippingThreshold, cur.freeShippingThreshold),
        internationalShippingFee: parseFee(body.internationalShippingFee, cur.internationalShippingFee ?? 4500),
        advancePaymentDiscountEnabled:
          typeof body.advancePaymentDiscountEnabled === 'boolean'
            ? body.advancePaymentDiscountEnabled
            : cur.advancePaymentDiscountEnabled !== false,
        advancePaymentDiscountPercent:
          body.advancePaymentDiscountPercent !== undefined
            ? (Number(body.advancePaymentDiscountPercent) === 5 ? 5 : 3)
            : (Number(cur.advancePaymentDiscountPercent) === 5 ? 5 : 3),
        heroAnnouncement:
          body.heroAnnouncement !== undefined ? sanitizeString(body.heroAnnouncement, 220) : cur.heroAnnouncement,
        promotions: safePromotions,
      };
    });
    res.json({ success: true, settings: store.getSnapshot().storeSettings });
  }));

  // Protected: Backups, WhatsApp Sync Logs & System Diagnostics
  app.get('/api/admin/backups', auth.requireAdminAuth, (_req: Request, res: Response) => {
    const backups = store.getSnapshot().backups;
    res.json({ success: true, count: backups.length, backups });
  });

  app.post('/api/admin/backups/create', auth.requireAdminAuth, (_req: Request, res: Response) => {
    const backup = store.createBackupSnapshot();
    res.status(201).json({ success: true, message: 'Database backup snapshot persisted to disk.', backup });
  });

  app.get('/api/admin/whatsapp-sync/log', auth.requireAdminAuth, (_req: Request, res: Response) => {
    res.json({ logs: store.getSnapshot().whatsappSyncLogs });
  });

  app.post('/api/admin/whatsapp-sync/log', auth.requireAdminAuth, asyncHandler(async (req: AuthenticatedAdminRequest, res: Response) => {
    const body = req.body || {};
    const entry = {
      id: `wa-sync-${Date.now()}`,
      timestamp: new Date().toISOString(),
      adminName: sanitizeString(body.adminName || req.adminUser?.fullName || 'Store Administrator', 80),
      format: sanitizeString(body.format || 'meta-csv', 40),
      itemCount: Number(body.itemCount) || store.getSnapshot().products.length,
      targetPhone: sanitizeString(body.targetPhone || STORE_CANONICAL_METADATA.contact.whatsapp, 40),
      status: sanitizeString(body.status || 'Dispatched', 40),
    };
    await store.withMutation((state) => {
      state.whatsappSyncLogs.unshift(entry);
      if (state.whatsappSyncLogs.length > 50) state.whatsappSyncLogs.pop();
    });
    res.json({ success: true, entry });
  }));

  app.get('/api/diagnostics', auth.requireAdminAuth, (_req: Request, res: Response) => {
    const cfg = getEnvConfig();
    const report = runEnvironmentValidation();
    res.json({
      ...report,
      maskedSecrets: {
        GEMINI_API_KEY: maskSecret(cfg.geminiApiKey),
        ADMIN_SESSION_SECRET: maskSecret(process.env.ADMIN_SESSION_SECRET),
        EASYPAISA_ENV: cfg.easypaisa.env,
        EASYPAISA_STORE_ID: maskSecret(cfg.easypaisa.storeId),
        EASYPAISA_USERNAME: maskSecret(cfg.easypaisa.username),
        EASYPAISA_PASSWORD: maskSecret(cfg.easypaisa.password),
        EASYPAISA_ACCOUNT_NUM: cfg.easypaisa.accountNum
          ? maskSecret(cfg.easypaisa.accountNum)
          : '[OPTIONAL - NOT SET]',
        EASYPAISA_WEBHOOK_SECRET: cfg.easypaisa.webhookSecret
          ? maskSecret(cfg.easypaisa.webhookSecret)
          : '[OPTIONAL - NOT SET]',
        EASYPAISA_REFUND_ENABLED: String(cfg.easypaisa.refundEnabled),
        JAZZCASH_ENV: cfg.jazzcash.env,
        JAZZCASH_MERCHANT_ID: maskSecret(cfg.jazzcash.merchantId),
        JAZZCASH_PASSWORD: maskSecret(cfg.jazzcash.password),
        JAZZCASH_INTEGRITY_SALT: maskSecret(cfg.jazzcash.integritySalt),
        JAZZCASH_RETURN_URL: cfg.jazzcash.returnUrl ? cfg.jazzcash.returnUrl : '[OPTIONAL - NOT SET]',
        JAZZCASH_REFUND_ENABLED: String(cfg.jazzcash.refundEnabled),
        SMS_API_KEY: maskSecret(cfg.sms.apiKey),
      },
      catalogProductsCount: store.getSnapshot().products.length,
      ordersCount: store.getSnapshot().orders.length,
    });
  });

  // ===================================== //
  // REAL GEMINI AI CONCIERGE & GROUNDING   //
  // ===================================== //
  const aiLimiter = options.disableRateLimits ? (_r: Request, _s: Response, n: NextFunction) => n() : aiEndpointLimiter;

  app.post('/api/gemini/chat', aiLimiter, asyncHandler(async (req: Request, res: Response) => {
    try {
      let message = typeof req.body?.message === 'string' ? req.body.message : '';
      let history = Array.isArray(req.body?.history) ? req.body.history : [];

      if (!message && Array.isArray(req.body?.messages) && req.body.messages.length > 0) {
        const msgs = req.body.messages as Array<{ role: string; text: string }>;
        const lastUserIdx = [...msgs].reverse().findIndex((m) => m.role === 'user');
        if (lastUserIdx !== -1) {
          const idx = msgs.length - 1 - lastUserIdx;
          message = String(msgs[idx]?.text || '');
          history = msgs.slice(0, idx);
        }
      }

      const result = await geminiService.chatConcierge({
        message,
        history,
        model: typeof req.body?.model === 'string' ? req.body.model : undefined,
        useSearch: Boolean(req.body?.useSearch),
      });
      res.json({
        ...result,
        text: result.reply,
        modelUsed: result.model,
      });
    } catch (err) {
      if (err instanceof GeminiServiceError) {
        return res.status(err.statusCode).json({ error: err.message });
      }
      throw err;
    }
  }));

  app.post('/api/gemini/maps-grounding', aiLimiter, asyncHandler(async (req: Request, res: Response) => {
    try {
      const result = await geminiService.mapsGroundingQuery(
        req.body?.query || 'Directions to Paris Bazaar shop',
        {
          latitude: req.body?.latitude,
          longitude: req.body?.longitude,
        }
      );
      res.json(result);
    } catch (err) {
      if (err instanceof GeminiServiceError) {
        return res.status(err.statusCode).json({ error: err.message });
      }
      throw err;
    }
  }));

  app.post('/api/gemini/search-grounding', aiLimiter, asyncHandler(async (req: Request, res: Response) => {
    try {
      const result = await geminiService.searchGroundingQuery(req.body?.query || 'Compare pure Chinese Boski silk weights');
      res.json(result);
    } catch (err) {
      if (err instanceof GeminiServiceError) {
        return res.status(err.statusCode).json({ error: err.message });
      }
      throw err;
    }
  }));

  app.post('/api/ai/recommend', aiLimiter, asyncHandler(async (req: Request, res: Response) => {
    const result = await geminiService.recommendProducts(req.body || {});
    res.json(result);
  }));

  // Unmatched API 404 handler (never leaks Express HTML)
  app.all('/api/*', (req: Request, res: Response) => {
    res.status(404).json({
      error: 'Not Found',
      path: req.path,
      message: `Endpoint '${req.path}' does not exist.`,
    });
  });

  app.use('/api', apiErrorHandler);

  return { app, store, orderService };
}
