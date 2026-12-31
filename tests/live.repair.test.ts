import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createNchApp } from '../server/app.ts';
import { INITIAL_PRODUCTS } from '../src/data/products.ts';
import { BASE_SITE_URL, STATIC_ROUTE_SEO, generateProductJSONLD, generateBreadcrumbsJSONLD } from '../src/utils/seoData.ts';

describe('Live Website & Admin Panel Repair Verification Suite', () => {
  const tmpFile = path.join(
    os.tmpdir(),
    `nch-live-repair-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.json`
  );
  let baseUrl = '';
  let server: http.Server;
  let adminBearer = '';

  beforeAll(async () => {
    delete process.env.ADMIN_USERNAME;
    delete process.env.ADMIN_PASSWORD;
    process.env.ADMIN_SESSION_SECRET = 'test-live-repair-secret-32-chars-min!';

    const { app } = createNchApp({
      dataFilePath: tmpFile,
      disableRateLimits: true,
    });
    server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address() as { port: number };
    baseUrl = `http://127.0.0.1:${addr.port}`;

    const setupRes = await fetch(`${baseUrl}/api/admin/setup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'repairadmin',
        password: 'RepairPassword#1970',
        fullName: 'Repair QA Admin',
      }),
    });
    const setupJson = await setupRes.json();
    adminBearer = setupJson.token;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
  });

  it('keeps all 33 catalog products unique and consistent with exact cut details', () => {
    expect(INITIAL_PRODUCTS.length).toBe(33);
    const ids = new Set(INITIAL_PRODUCTS.map((p) => p.id));
    const slugs = new Set(INITIAL_PRODUCTS.map((p) => p.slug));
    expect(ids.size).toBe(33);
    expect(slugs.size).toBe(33);

    const gulistan = INITIAL_PRODUCTS.find((p) => p.id === 'nch-shahi-01');
    expect(gulistan).toBeDefined();
    expect(gulistan?.cutDetails.suitPieces?.join(' ')).toContain('3.5m');

    const kamalia = INITIAL_PRODUCTS.find((p) => p.id === 'nch-010');
    expect(kamalia).toBeDefined();
    expect(kamalia?.cutDetails.length).toContain('7 Meters');

    const gulistanJsonLd = generateProductJSONLD(gulistan!);
    expect(gulistanJsonLd.offers.url).toContain('https://niazcloth.ai.studio/product/');
    expect(
      gulistanJsonLd.additionalProperty.some(
        (prop) => prop.name === 'Included Suit Pieces' && String(prop.value).includes('3.5m')
      )
    ).toBe(true);
  });

  it('standardizes domain, SEO routes, robots.txt, and sitemap.xml to niazcloth.ai.studio', async () => {
    expect(BASE_SITE_URL).toBe('https://niazcloth.ai.studio');
    expect(STATIC_ROUTE_SEO.cart.robots).toContain('noindex');
    expect(STATIC_ROUTE_SEO.checkout.robots).toContain('noindex');
    expect(STATIC_ROUTE_SEO.compare.robots).toContain('index');
    expect(STATIC_ROUTE_SEO.legal.robots).toContain('index');

    const crumbs = generateBreadcrumbsJSONLD([{ name: 'Home', path: '/' }], 'https://niazcloth.ai.studio');
    expect(crumbs.itemListElement[0].item).toBe('https://niazcloth.ai.studio/');

    const robotsText = fs.readFileSync(path.resolve(process.cwd(), 'public/robots.txt'), 'utf8');
    expect(robotsText).toContain('https://niazcloth.ai.studio/sitemap.xml');
    expect(robotsText).not.toContain('nch.com');
    expect(robotsText).toContain('Disallow: /admin');
    expect(robotsText).toContain('Disallow: /cart');
    expect(robotsText).toContain('Disallow: /checkout');
    expect(robotsText).toContain('Disallow: /track-order');
    expect(robotsText).toContain('Disallow: /api/');

    const sitemapText = fs.readFileSync(path.resolve(process.cwd(), 'public/sitemap.xml'), 'utf8');
    expect(sitemapText).not.toContain('nch.com');
    expect(sitemapText).toContain('https://niazcloth.ai.studio/');
    for (const p of INITIAL_PRODUCTS) {
      expect(sitemapText).toContain(`/product/${p.slug}`);
    }

    const addr = server.address() as { port: number };
    const body = await new Promise<string>((resolve, reject) => {
      const req = http.get(
        {
          hostname: '127.0.0.1',
          port: addr.port,
          path: '/robots.txt',
          headers: { Host: 'niazcloth.ai.studio' },
        },
        (res) => {
          expect(res.statusCode).toBe(200);
          let data = '';
          res.on('data', (chunk) => (data += chunk));
          res.on('end', () => resolve(data));
        }
      );
      req.on('error', reject);
    });
    expect(body).toContain('Allow: /');
    expect(body).toContain('Disallow: /cart');
    expect(body).toContain('Disallow: /checkout');
  });

  it('supports global sorting on GET /api/products across all 33 products', async () => {
    const res = await fetch(`${baseUrl}/api/products?limit=150&sortBy=price-asc`);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.items.length).toBe(33);
    const prices = json.items.map((p: { price: number }) => p.price);
    const sorted = [...prices].sort((a, b) => a - b);
    expect(prices).toEqual(sorted);

    const descRes = await fetch(`${baseUrl}/api/products?limit=150&sortBy=price-desc`);
    const descJson = await descRes.json();
    const descPrices = descJson.items.map((p: { price: number }) => p.price);
    expect(descPrices).toEqual([...prices].reverse());
  });

  it('persists custom free-text Fabric Type and archive/restore lifecycle', async () => {
    const createRes = await fetch(`${baseUrl}/api/inventory/products`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminBearer}`,
      },
      body: JSON.stringify({
        id: 'nch-custom-fabric-test',
        title: 'Custom Jamawar Tissue Suit',
        slug: 'custom-jamawar-tissue-suit',
        subtitle: 'Limited Edition Test',
        gender: 'Women',
        fabric: 'Raw Jamawar Tissue',
        collection: 'Festive',
        price: 9500,
        stockQuantity: 6,
        inStock: true,
        featured: false,
        newArrival: true,
        rating: 5,
        reviewsCount: 0,
        primaryImage: '/images/product_womens_lawn_chiffon_1791569231005.jpg',
        galleryImages: ['/images/product_womens_lawn_chiffon_1791569231005.jpg'],
        description: 'Custom fabric type verification article.',
        cutDetails: { length: '8.5m Total', width: '42 inches' },
        color: 'Gold',
        colorHex: '#D4AF37',
        care: { washing: 'Dry clean', shrinkage: 'None', ironing: 'Low', preservation: 'Bag' },
        heritageNotes: 'Test archive entry',
      }),
    });
    expect(createRes.status).toBe(201);
    const created = await createRes.json();
    expect(created.product.fabric).toBe('Raw Jamawar Tissue');

    // Archive product
    const archRes = await fetch(`${baseUrl}/api/inventory/products/nch-custom-fabric-test/archive`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminBearer}`,
      },
      body: JSON.stringify({ archived: true }),
    });
    expect(archRes.status).toBe(200);
    expect((await archRes.json()).product.archived).toBe(true);

    // Hidden from public catalog
    const pubRes = await fetch(`${baseUrl}/api/products?limit=200`);
    const pubJson = await pubRes.json();
    expect(pubJson.items.some((p: { id: string }) => p.id === 'nch-custom-fabric-test')).toBe(false);

    // Visible in admin includeArchived
    const adminRes = await fetch(`${baseUrl}/api/inventory/products?includeArchived=true`, {
      headers: { Authorization: `Bearer ${adminBearer}` },
    });
    const adminJson = await adminRes.json();
    expect(adminJson.items.some((p: { id: string; archived?: boolean }) => p.id === 'nch-custom-fabric-test' && p.archived)).toBe(true);

    // Restore product
    const restoreRes = await fetch(`${baseUrl}/api/inventory/products/nch-custom-fabric-test/archive`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminBearer}`,
      },
      body: JSON.stringify({ archived: false }),
    });
    expect(restoreRes.status).toBe(200);
    expect((await restoreRes.json()).product.archived).toBe(false);
  });

  it('enforces auth on manual orders, deducts stock once, and marks refunds honestly', async () => {
    const unauthRes = await fetch(`${baseUrl}/api/admin/orders/manual`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    expect(unauthRes.status).toBe(401);

    const prodRes = await fetch(`${baseUrl}/api/products/nch-001`);
    const beforeStock = (await prodRes.json()).stockQuantity ?? 0;

    const manualRes = await fetch(`${baseUrl}/api/admin/orders/manual`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminBearer}`,
      },
      body: JSON.stringify({
        customer: {
          fullName: 'Counter Buyer',
          phone: '03001234567',
          address: 'Paris Bazaar Counter',
          city: 'Rawalpindi',
          country: 'Pakistan',
        },
        items: [{ productId: 'nch-001', quantity: 1 }],
        paymentMethod: 'Cash on Delivery',
        idempotencyKey: 'manual-idem-repair-001',
      }),
    });
    expect(manualRes.status).toBe(201);
    const manualJson = await manualRes.json();
    expect(manualJson.order.id).toMatch(/^NCH-/);

    const afterStock = (await (await fetch(`${baseUrl}/api/products/nch-001`)).json()).stockQuantity;
    expect(afterStock).toBe(beforeStock - 1);

    // P1-02: Unpaid COD orders are not eligible for refund
    const unpaidRefundRes = await fetch(`${baseUrl}/api/payments/refunds`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminBearer}`,
      },
      body: JSON.stringify({
        orderId: manualJson.order.id,
        amountPkr: 500,
        reason: 'Manual adjustment test on unpaid COD',
      }),
    });
    expect(unpaidRefundRes.status).toBe(409);

    // Verified Paid order records an honest Pending Manual Refund
    const paidOrderRes = await fetch(`${baseUrl}/api/admin/orders/manual`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminBearer}`,
      },
      body: JSON.stringify({
        customer: {
          fullName: 'Counter Paid Buyer',
          phone: '03001234568',
          address: 'Paris Bazaar Counter',
          city: 'Rawalpindi',
          country: 'Pakistan',
        },
        items: [{ productId: 'nch-001', quantity: 1 }],
        paymentMethod: 'EasyPaisa',
        paymentDetails: { senderNumber: '03451234567', transactionId: 'REPAIR-PAID-001' },
        idempotencyKey: 'manual-idem-repair-paid-001',
      }),
    });
    expect(paidOrderRes.status).toBe(201);
    const paidOrder = (await paidOrderRes.json()).order;
    const ledgerRes = await fetch(`${baseUrl}/api/payments/ledger`, {
      headers: { Authorization: `Bearer ${adminBearer}` },
    });
    const ledgerJson = await ledgerRes.json();
    const tx = ledgerJson.transactions.find((t: { orderId: string; id: string }) => t.orderId === paidOrder.id);
    expect(tx).toBeTruthy();
    const settleRes = await fetch(`${baseUrl}/api/payments/reconcile`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminBearer}`,
      },
      body: JSON.stringify({
        transactionId: tx.id,
        status: 'Settled',
        verifiedAmountReceivedPkr: paidOrder.total,
      }),
    });
    expect(settleRes.status).toBe(200);

    const refundRes = await fetch(`${baseUrl}/api/payments/refunds`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminBearer}`,
      },
      body: JSON.stringify({
        orderId: paidOrder.id,
        amountPkr: 500,
        reason: 'Manual adjustment test',
      }),
    });
    expect(refundRes.status).toBe(201);
    const refundJson = await refundRes.json();
    expect(refundJson.refund.status).toBe('Pending Manual Refund');
    expect(refundJson.refund.providerConfirmed).toBe(false);
  });

  it('requires admin auth for review moderation endpoints', async () => {
    const patchUnauth = await fetch(`${baseUrl}/api/reviews/rev-missing`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ verified: true }),
    });
    expect(patchUnauth.status).toBe(401);

    const delUnauth = await fetch(`${baseUrl}/api/reviews/rev-missing`, {
      method: 'DELETE',
    });
    expect(delUnauth.status).toBe(401);

    const patchMissing = await fetch(`${baseUrl}/api/reviews/rev-missing`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminBearer}`,
      },
      body: JSON.stringify({ verified: true }),
    });
    expect(patchMissing.status).toBe(404);
  });
});
