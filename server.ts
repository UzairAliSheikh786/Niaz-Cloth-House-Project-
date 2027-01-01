import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { getEnvConfig, ROOT_DIR, runEnvironmentValidation, STORE_CANONICAL_METADATA } from './server/config/env.ts';
import { createNchApp } from './server/app.ts';
import type { PersistentStore } from './server/store/persistentStore.ts';

function logStructured(level: 'INFO' | 'WARN' | 'ERROR' | 'CRITICAL', event: string, data: Record<string, unknown> = {}) {
  const line = JSON.stringify({
    level,
    event,
    timestamp: new Date().toISOString(),
    ...data,
  });
  if (level === 'ERROR' || level === 'CRITICAL') console.error(line);
  else if (level === 'WARN') console.warn(line);
  else console.log(line);
}

export async function gracefulShutdown(
  signal: string,
  httpServer: http.Server,
  targetStore: PersistentStore,
  timeoutMs = 15_000
): Promise<{ success: boolean; timedOut: boolean }> {
  logStructured('INFO', 'SHUTDOWN_INITIATED', { signal, timeoutMs });
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const work = (async () => {
    // Stop accepting new HTTP connections and allow active requests to finish
    await new Promise<void>((resolve) => {
      if (!httpServer.listening) {
        resolve();
        return;
      }
      httpServer.close((err) => {
        if (err) {
          logStructured('ERROR', 'HTTP_SERVER_CLOSE_ERROR', {
            errorName: err.name,
            errorMessage: err.message,
          });
        }
        resolve();
      });
      if (typeof httpServer.closeIdleConnections === 'function') {
        httpServer.closeIdleConnections();
      }
    });

    // Wait for pending persistent-store mutations to complete cleanly
    await targetStore.flush();
  })();

  const timeoutPromise = new Promise<void>((resolve) => {
    timer = setTimeout(() => {
      timedOut = true;
      logStructured('CRITICAL', 'SHUTDOWN_TIMEOUT', { signal, timeoutMs });
      resolve();
    }, timeoutMs);
    if (typeof timer.unref === 'function') timer.unref();
  });

  try {
    await Promise.race([work, timeoutPromise]);
  } catch (err) {
    logStructured('CRITICAL', 'SHUTDOWN_ERROR', {
      signal,
      errorName: err instanceof Error ? err.name : 'UnknownError',
      errorMessage: err instanceof Error ? err.message : 'Shutdown failure',
    });
    return { success: false, timedOut };
  } finally {
    if (timer) clearTimeout(timer);
  }

  logStructured(timedOut ? 'WARN' : 'INFO', 'SHUTDOWN_COMPLETE', { signal, timedOut });
  return { success: !timedOut, timedOut };
}

const { app, store, orderService } = createNchApp();
let isShuttingDown = false;
let activeHttpServer: http.Server | null = null;
let reservationExpiryTimer: ReturnType<typeof setInterval> | null = null;

function registerProcessHandlers(httpServer: http.Server, targetStore: PersistentStore) {
  const triggerShutdown = (signal: string) => {
    if (isShuttingDown) return;
    isShuttingDown = true;
    if (reservationExpiryTimer) {
      clearInterval(reservationExpiryTimer);
      reservationExpiryTimer = null;
    }
    void gracefulShutdown(signal, httpServer, targetStore).then(({ success }) => {
      process.exit(success ? 0 : 1);
    });
  };

  process.on('SIGTERM', () => triggerShutdown('SIGTERM'));
  process.on('SIGINT', () => triggerShutdown('SIGINT'));

  process.on('unhandledRejection', (reason) => {
    logStructured('CRITICAL', 'UNHANDLED_REJECTION', {
      errorName: reason instanceof Error ? reason.name : typeof reason,
      errorMessage: reason instanceof Error ? reason.message : 'Unhandled promise rejection',
    });
  });

  process.on('uncaughtException', (err) => {
    logStructured('CRITICAL', 'UNCAUGHT_EXCEPTION', {
      errorName: err.name,
      errorMessage: err.message,
    });
    if (!isShuttingDown) {
      isShuttingDown = true;
      void gracefulShutdown('uncaughtException', httpServer, targetStore, 5_000).finally(() => {
        process.exit(1);
      });
    }
  });
}

async function startServer() {
  const cfg = getEnvConfig();
  const validation = runEnvironmentValidation();

  // Fail closed in production before binding port on structural or live-payment config failures.
  // When only admin secrets (ADMIN_SESSION_SECRET, ADMIN_MFA_ENCRYPTION_KEY, ADMIN_USERNAME,
  // ADMIN_PASSWORD) or APP_URL allowlist are unconfigured in managed Cloud Run deployments, log
  // CRITICAL STARTUP_VALIDATION_FAILED, keep /api/admin/* and MFA strictly fail-closed (no fallback
  // secrets), report readiness='FAILED' on /api/health, and still bind PORT for the public storefront.
  if (cfg.isProduction && validation.overallStatus === 'FAILED') {
    const fatalErrors = validation.errors.filter(
      (err) =>
        !err.includes('ADMIN_SESSION_SECRET') &&
        !err.includes('ADMIN_MFA_ENCRYPTION_KEY') &&
        !err.includes('ADMIN_USERNAME') &&
        !err.includes('ADMIN_PASSWORD') &&
        !err.includes('Invalid APP_URL')
    );
    const line = JSON.stringify({
      level: 'CRITICAL',
      event: fatalErrors.length > 0 ? 'STARTUP_VALIDATION_FAILED' : 'ADMIN_SECURITY_DEGRADED_BOOT',
      timestamp: new Date().toISOString(),
      environmentMode: validation.environmentMode,
      errors: validation.errors,
    });
    if (fatalErrors.length > 0) {
      process.stderr.write(`${line}\n`, () => {
        process.exit(1);
      });
      return;
    }
    process.stderr.write(`${line}\n`);
  }

  const httpServer = http.createServer(app);
  activeHttpServer = httpServer;
  registerProcessHandlers(httpServer, store);

  if (cfg.isProduction) {
    const distDir = path.resolve(ROOT_DIR, 'dist');
    const isVolatileShellAsset = (filePath: string) => {
      const normalized = filePath.replace(/\\/g, '/');
      const base = path.posix.basename(normalized);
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

    app.use(
      '/assets',
      express.static(path.join(distDir, 'assets'), {
        maxAge: '365d',
        immutable: true,
        etag: true,
      })
    );
    app.use(
      express.static(distDir, {
        maxAge: '1h',
        etag: true,
        setHeaders: (res: Response, filePath: string) => {
          if (filePath.endsWith('.avif')) {
            res.setHeader('Content-Type', 'image/avif');
          } else if (filePath.endsWith('.webp')) {
            res.setHeader('Content-Type', 'image/webp');
          }
          if (isVolatileShellAsset(filePath)) {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
            res.setHeader('Pragma', 'no-cache');
            res.setHeader('Expires', '0');
          }
        },
      })
    );
    app.get('*', (_req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const disableHmr = cfg.disableHmr;
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: disableHmr ? false : { server: httpServer },
        ws: disableHmr ? false : { server: httpServer },
        watch: disableHmr ? null : {},
      },
      appType: 'spa',
    });

    if (disableHmr) {
      let cachedPatchedViteClient: string | null = null;
      app.get('/@vite/client', async (_req: Request, res: Response, next: NextFunction) => {
        try {
          if (!cachedPatchedViteClient) {
            const result = await vite.transformRequest('/@vite/client');
            if (!result?.code) return next();
            cachedPatchedViteClient = result.code
              .replace(
                'transport.connect(createHMRHandler(handleMessage));',
                '/* HMR WebSocket disabled when DISABLE_HMR=true */'
              )
              .replace('setupForwardConsoleHandler(transport, forwardConsole);', '')
              .replace('else throw new SendBeforeConnectError("send was called before connect");', 'else return;')
              .replace(
                'else throw new SendBeforeConnectError("invoke was called before connect");',
                'else return undefined;'
              );
          }
          res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
          res.setHeader('Cache-Control', 'no-store');
          return res.end(cachedPatchedViteClient);
        } catch {
          return next();
        }
      });
    }

    app.use(vite.middlewares);

    app.get('*', async (req: Request, res: Response, next: NextFunction) => {
      if (req.originalUrl.startsWith('/api')) {
        return next();
      }
      try {
        const url = req.originalUrl;
        let template = fs.readFileSync(path.resolve(ROOT_DIR, 'index.html'), 'utf-8');
        template = await vite.transformIndexHtml(url, template);
        res.status(200).setHeader('Content-Type', 'text/html').end(template);
      } catch (e: unknown) {
        vite.ssrFixStacktrace(e as Error);
        next(e);
      }
    });
  }

  // Periodically expire abandoned unpaid online order reservations (default: 60 min TTL)
  if (cfg.nodeEnv !== 'test') {
    const expiryIntervalMs = 15 * 60 * 1000;
    reservationExpiryTimer = setInterval(() => {
      if (isShuttingDown) return;
      void orderService
        .expireAbandonedPendingOrders({ maxAgeMinutes: 60, actor: 'system:reservation-expiry' })
        .then((res) => {
          if (res.expiredCount > 0) {
            logStructured('INFO', 'ABANDONED_ORDERS_EXPIRED', res);
          }
        })
        .catch((err) => {
          logStructured('WARN', 'ABANDONED_ORDER_EXPIRY_ERROR', {
            errorName: err instanceof Error ? err.name : 'UnknownError',
          });
        });
    }, expiryIntervalMs);
    if (typeof reservationExpiryTimer.unref === 'function') {
      reservationExpiryTimer.unref();
    }
  }

  httpServer.listen(cfg.port, '0.0.0.0', () => {
    console.log(
      `[NCH Server] ${STORE_CANONICAL_METADATA.name} (Est. ${STORE_CANONICAL_METADATA.founded}) listening on http://0.0.0.0:${cfg.port} [${validation.environmentMode}] | Readiness: ${validation.overallStatus} | Products: ${store.getSnapshot().products.length}`
    );
  });
}

startServer().catch((err) => {
  logStructured('CRITICAL', 'STARTUP_FAILURE', {
    errorName: err instanceof Error ? err.name : 'UnknownError',
    errorMessage: err instanceof Error ? err.message : 'Fatal startup error',
  });
  process.exit(1);
});

export { activeHttpServer, app, store };
export default app;