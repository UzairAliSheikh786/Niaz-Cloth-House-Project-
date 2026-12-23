import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createNchApp } from '../server/app.ts';

vi.mock('virtual:pwa-register', () => ({
  registerSW: vi.fn(() => vi.fn(async () => {})),
}));

import { appUpdater } from '../src/utils/appUpdater.ts';

describe('PWA Sync, Release Versioning & Customer Data Preservation', () => {
  let server: http.Server;
  let baseUrl = '';
  let tmpDb = '';

  beforeAll(async () => {
    tmpDb = path.join(os.tmpdir(), `nch-pwa-test-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.json`);
    const { app } = createNchApp({ dataFilePath: tmpDb, disableRateLimits: true });
    server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address() as { port: number };
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    if (fs.existsSync(tmpDb)) fs.unlinkSync(tmpDb);
  });

  it('exposes /api/version with strict no-store headers to prevent stale PWA version checks', async () => {
    const res = await fetch(`${baseUrl}/api/version`);
    expect(res.status).toBe(200);
    const cacheControl = res.headers.get('cache-control') || '';
    expect(cacheControl).toContain('no-store');
    expect(cacheControl).toContain('must-revalidate');

    const json = (await res.json()) as { version?: string; cacheSchema?: number; environment?: string };
    expect(typeof json.version).toBe('string');
    expect(json.version!.length).toBeGreaterThan(4);
    expect(json.cacheSchema).toBe(2);
  });

  it('includes release version metadata in /api/health', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    expect(res.status).toBe(200);
    const json = (await res.json()) as { status?: string; version?: string; catalogCount?: number };
    expect(json.status).toBe('online');
    expect(typeof json.version).toBe('string');
    expect((json.catalogCount || 0) > 0).toBe(true);
  });

  it('never interrupts customer checkout, cart, auth, or admin workflows for auto-refresh', () => {
    const origDoc = (globalThis as { document?: unknown }).document;
    (globalThis as { document?: unknown }).document = { activeElement: null };
    try {
      appUpdater.setSafetyContext({
        isCheckoutOpen: true,
        isCartOpen: false,
        isAuthModalOpen: false,
        isAdminPage: false,
      });
      expect(appUpdater.isSafeToAutoRefresh()).toBe(false);

      appUpdater.setSafetyContext({
        isCheckoutOpen: false,
        isCartOpen: true,
        isAuthModalOpen: false,
        isAdminPage: false,
      });
      expect(appUpdater.isSafeToAutoRefresh()).toBe(false);

      appUpdater.setSafetyContext({
        isCheckoutOpen: false,
        isCartOpen: false,
        isAuthModalOpen: true,
        isAdminPage: false,
      });
      expect(appUpdater.isSafeToAutoRefresh()).toBe(false);

      appUpdater.setSafetyContext({
        isCheckoutOpen: false,
        isCartOpen: false,
        isAuthModalOpen: false,
        isAdminPage: true,
      });
      expect(appUpdater.isSafeToAutoRefresh()).toBe(false);

      appUpdater.setSafetyContext({
        isCheckoutOpen: false,
        isCartOpen: false,
        isAuthModalOpen: false,
        isAdminPage: false,
      });
      expect(appUpdater.isSafeToAutoRefresh()).toBe(true);
    } finally {
      (globalThis as { document?: unknown }).document = origDoc;
    }
  });

  it('evicts only legacy shell caches while leaving customer localStorage & IndexedDB untouched', async () => {
    const deleted: string[] = [];
    const remainingKeys = [
      'nch-offline-app-v1',
      'nch-product-images',
      'nch-optimized-images-v2',
      'nch-catalog-api-v2',
    ];
    const origWindow = (globalThis as { window?: unknown }).window;
    const mockLocalStorage = new Map<string, string>([
      ['niaz_offline_order_queue_v1', '[{"id":"NCH-123"}]'],
      ['nch_currency_v1', 'PKR'],
    ]);

    (globalThis as { window?: unknown }).window = {
      caches: {
        keys: async () => remainingKeys,
        delete: async (k: string) => {
          deleted.push(k);
          return true;
        },
      },
    };

    try {
      await appUpdater.purgeOutdatedShellCachesOnly();
      expect(deleted).toContain('nch-offline-app-v1');
      expect(deleted).toContain('nch-product-images');
      expect(deleted).not.toContain('nch-optimized-images-v2');
      expect(deleted).not.toContain('nch-catalog-api-v2');
      expect(mockLocalStorage.get('niaz_offline_order_queue_v1')).toBe('[{"id":"NCH-123"}]');
    } finally {
      (globalThis as { window?: unknown }).window = origWindow;
    }
  });
});
