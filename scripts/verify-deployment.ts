import assert from 'assert';
import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import express from 'express';
import { createNchApp } from '../server/app.ts';
import { ROOT_DIR } from '../server/config/env.ts';

interface CheckResult {
  name: string;
  passed: boolean;
  detail: string;
}

const results: CheckResult[] = [];

function record(name: string, passed: boolean, detail: string) {
  results.push({ name, passed, detail });
  const icon = passed ? 'PASS' : 'FAIL';
  console.log(`[${icon}] ${name}: ${detail}`);
}

async function assertDistArtifacts(): Promise<{ version: string }> {
  const distDir = path.resolve(ROOT_DIR, 'dist');
  const required = ['index.html', 'manifest.json', 'sw.js', 'version.json', 'firebase-messaging-sw.js'];

  for (const file of required) {
    const full = path.join(distDir, file);
    const exists = fs.existsSync(full);
    record(`dist/${file}`, exists, exists ? `present (${fs.statSync(full).size} bytes)` : 'MISSING');
    if (!exists) {
      throw new Error(`Missing required build artifact: dist/${file}. Run npm run build first.`);
    }
  }

  const versionJson = JSON.parse(fs.readFileSync(path.join(distDir, 'version.json'), 'utf8')) as {
    version?: string;
    buildTime?: string;
  };
  assert(typeof versionJson.version === 'string' && versionJson.version.length > 0, 'Invalid dist/version.json');
  const manifestJson = JSON.parse(fs.readFileSync(path.join(distDir, 'manifest.json'), 'utf8')) as {
    short_name?: string;
    icons?: unknown[];
  };
  assert(manifestJson.short_name === 'Niaz Cloth', 'Manifest short_name mismatch');
  assert(Array.isArray(manifestJson.icons) && manifestJson.icons.length >= 3, 'Manifest icons missing');

  record(
    'Manifest & Version JSON schema',
    true,
    `version=${versionJson.version}, icons=${manifestJson.icons.length}`
  );
  return { version: versionJson.version };
}

async function verifyHttpTarget(baseUrl: string, expectedVersion?: string, isLocal = false) {
  // 1. /api/health
  const healthRes = await fetch(`${baseUrl}/api/health`);
  const healthBody = (await healthRes.json()) as {
    status?: string;
    catalogCount?: number;
    version?: string;
  };
  record(
    'GET /api/health',
    healthRes.status === 200 && healthBody.status === 'online' && (healthBody.catalogCount || 0) > 0,
    `status=${healthRes.status}, state=${healthBody.status}, catalog=${healthBody.catalogCount}, version=${healthBody.version}`
  );

  // 2. /api/version no-store & version match
  const verRes = await fetch(`${baseUrl}/api/version`);
  const verCache = verRes.headers.get('cache-control') || '';
  const verBody = (await verRes.json()) as { version?: string; environment?: string };
  const verMatch = !expectedVersion || verBody.version === expectedVersion;
  record(
    'GET /api/version',
    verRes.status === 200 && verCache.includes('no-store') && verMatch,
    `status=${verRes.status}, cache="${verCache}", version=${verBody.version}`
  );

  // 3. Volatile PWA shell assets must NEVER be cached indefinitely
  for (const shellPath of ['/', '/sw.js', '/manifest.json', '/firebase-messaging-sw.js', '/version.json']) {
    const res = await fetch(`${baseUrl}${shellPath}`);
    const cc = (res.headers.get('cache-control') || '').toLowerCase();
    const noStale = cc.includes('no-cache') || cc.includes('no-store');
    record(
      `No-stale header ${shellPath}`,
      res.status === 200 && noStale,
      `status=${res.status}, cache-control="${cc}"`
    );
  }

  // 4. Key SPA routes return HTML 200 cleanly
  for (const route of ['/shop', '/track-order', '/location', '/admin']) {
    const res = await fetch(`${baseUrl}${route}`);
    const html = await res.text();
    const ok = res.status === 200 && html.includes('Niaz Cloth House');
    record(`SPA route ${route}`, ok, `status=${res.status}`);
  }

  // 5. Public catalog & auth protection checks
  const prodRes = await fetch(`${baseUrl}/api/products`);
  const prodJson = (await prodRes.json()) as { items?: unknown[]; total?: number };
  record(
    'GET /api/products',
    prodRes.status === 200 && Array.isArray(prodJson.items) && prodJson.items.length > 0,
    `status=${prodRes.status}, items=${prodJson.items?.length ?? 0}`
  );

  const unauthOrdersRes = await fetch(`${baseUrl}/api/orders`);
  record(
    'Admin route guard /api/orders',
    unauthOrdersRes.status === 401,
    `unauthenticated status=${unauthOrdersRes.status} (expected 401)`
  );

  // 6. Local-only end-to-end order safety & idempotency check (skipped against live DB)
  if (isLocal && Array.isArray(prodJson.items) && prodJson.items.length > 0) {
    const firstProd =
      (prodJson.items as Array<{ id: string; price: number; inStock?: boolean; stockQuantity?: number }>).find(
        (p) => p.inStock !== false && (p.stockQuantity ?? 1) > 0
      ) || (prodJson.items[0] as { id: string; price: number });
    const idempKey = `verify-${Date.now()}`;
    const orderRes = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customer: {
          fullName: 'Release Verification Check',
          phone: '0300-1234567',
          address: '166-C Paris Bazaar',
          city: 'Rawalpindi',
        },
        items: [{ productId: firstProd.id, quantity: 1 }],
        paymentMethod: 'Cash on Delivery',
        idempotencyKey: idempKey,
      }),
    });
    const orderJson = (await orderRes.json()) as { success?: boolean; order?: { total?: number } };
    record(
      'POST /api/orders (server pricing smoke check)',
      orderRes.status === 201 && Boolean(orderJson.success) && (orderJson.order?.total || 0) >= firstProd.price,
      `status=${orderRes.status}, computedTotal=${orderJson.order?.total}`
    );
  }
}

async function runLocalVerification() {
  const { version } = await assertDistArtifacts();
  const prevNodeEnv = process.env.NODE_ENV;
  const prevSecret = process.env.ADMIN_SESSION_SECRET;
  const prevMfaKey = process.env.ADMIN_MFA_ENCRYPTION_KEY;
  process.env.NODE_ENV = 'production';
  process.env.ADMIN_SESSION_SECRET =
    process.env.ADMIN_SESSION_SECRET || 'verify-release-secret-min-32-characters!!';
  process.env.ADMIN_MFA_ENCRYPTION_KEY =
    process.env.ADMIN_MFA_ENCRYPTION_KEY || 'verify-release-mfa-key-min-32-characters!!';

  const tmpDb = path.join(os.tmpdir(), `nch-verify-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.json`);
  const { app } = createNchApp({ dataFilePath: tmpDb, disableRateLimits: true });

  const distDir = path.resolve(ROOT_DIR, 'dist');
  const isVolatile = (filePath: string) => {
    const base = path.posix.basename(filePath.replace(/\\/g, '/'));
    return (
      base === 'index.html' ||
      base === 'sw.js' ||
      base === 'registerSW.js' ||
      base === 'manifest.json' ||
      base === 'manifest.webmanifest' ||
      base === 'version.json' ||
      base === 'firebase-messaging-sw.js' ||
      /^workbox-[a-zA-Z0-9._-]+\.js$/.test(base)
    );
  };

  app.use('/assets', express.static(path.join(distDir, 'assets'), { maxAge: '365d', immutable: true }));
  app.use(
    express.static(distDir, {
      maxAge: '1h',
      setHeaders: (res, filePath) => {
        if (isVolatile(filePath)) {
          res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        }
      },
    })
  );
  app.get('*', (_req, res) => {
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.sendFile(path.join(distDir, 'index.html'));
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    await verifyHttpTarget(baseUrl, version, true);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    if (fs.existsSync(tmpDb)) fs.unlinkSync(tmpDb);
    process.env.NODE_ENV = prevNodeEnv;
    process.env.ADMIN_SESSION_SECRET = prevSecret;
    if (prevMfaKey === undefined) {
      delete process.env.ADMIN_MFA_ENCRYPTION_KEY;
    } else {
      process.env.ADMIN_MFA_ENCRYPTION_KEY = prevMfaKey;
    }
  }
}

async function main() {
  const urlArg = process.argv.find((a) => a.startsWith('--url='));
  const targetUrl = urlArg ? urlArg.replace('--url=', '').replace(/\/+$/, '') : '';

  if (targetUrl) {
    console.log(`[Verify Release] Checking live deployment URL: ${targetUrl}`);
    await verifyHttpTarget(targetUrl, undefined, false);
  } else {
    console.log('[Verify Release] Checking local production build artifacts & Express server...');
    await runLocalVerification();
  }

  const failed = results.filter((r) => !r.passed);
  console.log(`\nSummary: ${results.length - failed.length}/${results.length} checks passed.`);
  if (failed.length > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('[Verify Release] Fatal verification error:', err);
  process.exit(1);
});
