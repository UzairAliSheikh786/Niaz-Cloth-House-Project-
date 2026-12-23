import compression from 'compression';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import {
  getEnvConfig,
  maskSecret,
  ROOT_DIR,
  runEnvironmentValidation,
  STORE_CANONICAL_METADATA,
} from './config/env.ts';
import { createAdminAuthManager, type AuthenticatedAdminRequest } from './middleware/adminAuth.ts';
import {
  adminAuthLimiter,
  aiEndpointLimiter,
  generalApiLimiter,
  orderPlacementLimiter,
  orderTrackingLimiter,
  reviewLimiter,
} from './middleware/rateLimit.ts';
import {
  apiErrorHandler,
  escapeHtml,
  privateNoStoreMiddleware,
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

function resolveBaseUrl(req: Request): string {
  const cfg = getEnvConfig();
  if (cfg.appUrl) return cfg.appUrl;
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https')
    .split(',')[0]
    .trim();
  const host = String(req.headers['x-forwarded-host'] || req.get('host') || 'localhost:3000')
    .split(',')[0]
    .trim();
  return `${proto}://${host}`;
}

export function createNchApp(options: CreateNchAppOptions = {}): { app: Express; store: PersistentStore } {
  const app = express();
  const store = new PersistentStore(options.dataFilePath);
  const auth = createAdminAuthManager(store);
  const orderService = createOrderService(store);
  const paymentService = createPaymentService(store);
  const inventoryService = createInventoryService(store);
  const geminiService = createGeminiService(store, options.geminiClient);

  app.disable('x-powered-by');
  app.use(compression({ threshold: 1024 }));
  app.use(securityHeadersMiddleware);

  // Payment webhook route parses raw buffer for HMAC verification BEFORE global JSON parser
  app.post(
    '/api/payments/webhook/:provider',
    express.raw({ type: 'application/json', limit: '256kb' }),
    async (req: Request, res: Response) => {
      try {
        const rawPayload = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : JSON.stringify(req.body || {});
        let parsedBody: any = {};
        try {
          parsedBody = Buffer.isBuffer(req.body) ? JSON.parse(rawPayload) : req.body;
        } catch {
          return res.status(400).json({ error: 'Invalid webhook JSON payload.' });
        }
        const signatureHeader = String(
          req.headers['x-webhook-signature'] || req.headers['x-payfast-signature'] || ''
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
    }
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
    const cfg = getEnvConfig();
    if (!cfg.isProduction && !baseUrl.includes('niazclothhouse.com')) {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
      return res.send(`# Staging / Preview Environment\nUser-agent: *\nDisallow: /\n`);
    }
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    return res.send(
      `User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /api/\n\nSitemap: ${baseUrl}/sitemap.xml\n`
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

  app.get('/api/exchange-rate', async (req: Request, res: Response) => {
    const force = req.query.refresh === 'true';
    const { payload, cacheStatus } = await getDailyExchangeRate(force);
    res.setHeader('X-Cache-Status', cacheStatus);
    res.setHeader('Cache-Control', 'public, max-age=1800, stale-while-revalidate=86400');
    res.json(payload);
  });

  app.get('/api/payments/gateways', (_req: Request, res: Response) => {
    res.json(paymentService.getGatewayCapabilities());
  });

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

  app.post('/api/reviews', reviewLimiter, async (req: Request, res: Response) => {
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

    const review = {
      id: `rev-${Date.now()}`,
      productId,
      authorName,
      rating,
      comment,
      city,
      createdAt: new Date().toISOString(),
      verified: false, // Only store-verified purchases set verified: true
    };

    await store.withMutation((state) => {
      state.reviews.unshift(review);
      if (state.reviews.length > 500) state.reviews.pop();
    });
    return res.status(201).json(review);
  });

  // ===================================== //
  // ORDERS & IDOR-SAFE TRACKING            //
  // ===================================== //
  const orderRateMiddleware = options.disableRateLimits ? (_r: Request, _s: Response, n: NextFunction) => n() : orderPlacementLimiter;
  const trackRateMiddleware = options.disableRateLimits ? (_r: Request, _s: Response, n: NextFunction) => n() : orderTrackingLimiter;

  app.post('/api/orders', orderRateMiddleware, async (req: Request, res: Response) => {
    try {
      const { customer, items, paymentMethod, paymentDetails, idempotencyKey, currency, fxRate, userId } =
        req.body || {};
      const result = await orderService.placeAuthoritativeOrder({
        customer,
        items,
        paymentMethod,
        paymentDetails,
        idempotencyKey,
        currency,
        fxRate,
        userId,
      });
      return res.status(result.idempotentReplay ? 200 : 201).json({
        success: true,
        idempotentReplay: result.idempotentReplay,
        message: result.idempotentReplay
          ? 'Duplicate submission prevented via idempotency key; returning original order.'
          : 'Order verified and recorded authoritatively on server.',
        order: result.order,
      });
    } catch (err) {
      if (err instanceof OrderServiceError) {
        return res.status(err.statusCode).json({ error: err.code, message: err.message });
      }
      throw err;
    }
  });

  app.get('/api/orders/track/:id', trackRateMiddleware, (req: Request, res: Response) => {
    try {
      const phone = typeof req.query.phone === 'string' ? req.query.phone : undefined;
      const summary = orderService.trackOrderSecure(req.params.id, phone);
      return res.json(summary);
    } catch (err) {
      if (err instanceof OrderServiceError) {
        return res.status(err.statusCode).json({ error: err.code, message: err.message });
      }
      throw err;
    }
  });

  // ===================================== //
  // ADMIN AUTHENTICATION & PROTECTED APIs  //
  // ===================================== //
  const authRateMiddleware = options.disableRateLimits ? (_r: Request, _s: Response, n: NextFunction) => n() : adminAuthLimiter;

  app.get('/api/admin/status', (_req: Request, res: Response) => {
    res.json(auth.getAuthStatus());
  });
  app.post('/api/admin/setup', authRateMiddleware, (req, res) => void auth.handleSetup(req, res));
  app.post('/api/admin/login', authRateMiddleware, (req, res) => void auth.handleLogin(req, res));
  app.get('/api/admin/verify', (req, res) => auth.handleVerify(req, res));
  app.post('/api/admin/change-password', auth.requireAdminAuth, (req, res) =>
    void auth.handleChangePassword(req as AuthenticatedAdminRequest, res)
  );
  app.post('/api/admin/logout', (req, res) => void auth.handleLogout(req, res));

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

  app.patch('/api/orders/:id/status', auth.requireAdminAuth, async (req: AuthenticatedAdminRequest, res: Response) => {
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
  });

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

  app.post('/api/inventory/products', auth.requireAdminAuth, async (req: AuthenticatedAdminRequest, res: Response) => {
    try {
      const product = await inventoryService.upsertProduct(req.body || {}, req.adminUser?.username || 'admin');
      res.status(201).json({ success: true, product });
    } catch (err) {
      if (err instanceof InventoryServiceError) return res.status(err.statusCode).json({ error: err.message });
      throw err;
    }
  });

  app.post('/api/inventory/adjust', auth.requireAdminAuth, async (req: AuthenticatedAdminRequest, res: Response) => {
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
  });

  app.post('/api/inventory/suppliers', auth.requireAdminAuth, async (req: Request, res: Response) => {
    try {
      const supplier = await inventoryService.addSupplier(req.body || {});
      res.status(201).json({ success: true, supplier });
    } catch (err) {
      if (err instanceof InventoryServiceError) return res.status(err.statusCode).json({ error: err.message });
      throw err;
    }
  });

  app.post('/api/inventory/purchase-orders', auth.requireAdminAuth, async (req: Request, res: Response) => {
    try {
      const po = await inventoryService.createPurchaseOrder(req.body || {});
      res.status(201).json({ success: true, purchaseOrder: po });
    } catch (err) {
      if (err instanceof InventoryServiceError) return res.status(err.statusCode).json({ error: err.message });
      throw err;
    }
  });

  app.post('/api/inventory/purchase-orders/:id/receive', auth.requireAdminAuth, async (req: AuthenticatedAdminRequest, res: Response) => {
    try {
      const po = await inventoryService.receivePurchaseOrder(req.params.id, req.adminUser?.username || 'admin');
      res.json({ success: true, purchaseOrder: po });
    } catch (err) {
      if (err instanceof InventoryServiceError) return res.status(err.statusCode).json({ error: err.message });
      throw err;
    }
  });

  app.get('/api/inventory/export.csv', auth.requireAdminAuth, (_req: Request, res: Response) => {
    const csv = inventoryService.exportInventoryCsv();
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="nch_inventory_ledger.csv"');
    res.send(csv);
  });

  app.post('/api/inventory/import-csv', auth.requireAdminAuth, async (req: AuthenticatedAdminRequest, res: Response) => {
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
  });

  // Protected: Payments Ledger, Reconciliation & Refunds
  app.get('/api/payments/ledger', auth.requireAdminAuth, (_req: Request, res: Response) => {
    const snap = store.getSnapshot();
    res.json({
      transactions: snap.paymentTransactions,
      refunds: snap.refunds,
    });
  });

  app.post('/api/payments/reconcile', auth.requireAdminAuth, async (req: AuthenticatedAdminRequest, res: Response) => {
    try {
      const targetStatus = req.body?.status;
      if (!['Settled', 'Failed', 'Pending Verification'].includes(targetStatus)) {
        return res.status(400).json({ error: 'Invalid target reconciliation status.' });
      }
      const result = await paymentService.reconcileTransaction({
        transactionId: sanitizeString(req.body?.transactionId, 128),
        targetStatus,
        externalReference: req.body?.externalReference,
        adminUsername: req.adminUser?.username || 'admin',
      });
      return res.json({ success: true, ...result });
    } catch (err) {
      if (err instanceof PaymentServiceError) return res.status(err.statusCode).json({ error: err.message });
      throw err;
    }
  });

  app.post('/api/payments/refunds', auth.requireAdminAuth, async (req: AuthenticatedAdminRequest, res: Response) => {
    try {
      const refund = await paymentService.recordRefund({
        orderId: sanitizeString(req.body?.orderId, 64),
        amountPkr: Number(req.body?.amountPkr),
        reason: sanitizeString(req.body?.reason, 240),
        adminUsername: req.adminUser?.username || 'admin',
      });
      return res.status(201).json({ success: true, refund });
    } catch (err) {
      if (err instanceof PaymentServiceError) return res.status(err.statusCode).json({ error: err.message });
      throw err;
    }
  });

  // Protected: Store Settings Update
  app.put('/api/admin/settings', auth.requireAdminAuth, async (req: Request, res: Response) => {
    const body = req.body || {};
    await store.withMutation((state) => {
      state.storeSettings = {
        ...state.storeSettings,
        ...body,
        shippingFee: Math.max(0, Number(body.shippingFee ?? state.storeSettings.shippingFee)),
        freeShippingThreshold: Math.max(
          0,
          Number(body.freeShippingThreshold ?? state.storeSettings.freeShippingThreshold)
        ),
        internationalShippingFee: Math.max(
          0,
          Number(body.internationalShippingFee ?? state.storeSettings.internationalShippingFee ?? 4500)
        ),
      };
    });
    res.json({ success: true, settings: store.getSnapshot().storeSettings });
  });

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

  app.post('/api/admin/whatsapp-sync/log', auth.requireAdminAuth, async (req: AuthenticatedAdminRequest, res: Response) => {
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
  });

  app.get('/api/diagnostics', auth.requireAdminAuth, (_req: Request, res: Response) => {
    const cfg = getEnvConfig();
    const report = runEnvironmentValidation();
    res.json({
      ...report,
      maskedSecrets: {
        GEMINI_API_KEY: maskSecret(cfg.geminiApiKey),
        ADMIN_SESSION_SECRET: maskSecret(process.env.ADMIN_SESSION_SECRET),
        PAYMENT_WEBHOOK_SECRET: maskSecret(cfg.paymentWebhookSecret),
      },
      catalogProductsCount: store.getSnapshot().products.length,
      ordersCount: store.getSnapshot().orders.length,
    });
  });

  // ===================================== //
  // REAL GEMINI AI CONCIERGE & GROUNDING   //
  // ===================================== //
  const aiLimiter = options.disableRateLimits ? (_r: Request, _s: Response, n: NextFunction) => n() : aiEndpointLimiter;

  app.post('/api/gemini/chat', aiLimiter, async (req: Request, res: Response) => {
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
  });

  app.post('/api/gemini/maps-grounding', aiLimiter, async (req: Request, res: Response) => {
    try {
      const result = await geminiService.mapsGroundingQuery(req.body?.query || 'Directions to Paris Bazaar shop');
      res.json(result);
    } catch (err) {
      if (err instanceof GeminiServiceError) {
        return res.status(err.statusCode).json({ error: err.message });
      }
      throw err;
    }
  });

  app.post('/api/gemini/search-grounding', aiLimiter, async (req: Request, res: Response) => {
    try {
      const result = await geminiService.searchGroundingQuery(req.body?.query || 'Compare pure Chinese Boski silk weights');
      res.json(result);
    } catch (err) {
      if (err instanceof GeminiServiceError) {
        return res.status(err.statusCode).json({ error: err.message });
      }
      throw err;
    }
  });

  app.post('/api/ai/recommend', aiLimiter, async (req: Request, res: Response) => {
    const result = await geminiService.recommendProducts(req.body || {});
    res.json(result);
  });

  // Unmatched API 404 handler (never leaks Express HTML)
  app.all('/api/*', (req: Request, res: Response) => {
    res.status(404).json({
      error: 'Not Found',
      path: req.path,
      message: `Endpoint '${req.path}' does not exist.`,
    });
  });

  app.use('/api', apiErrorHandler);

  return { app, store };
}
