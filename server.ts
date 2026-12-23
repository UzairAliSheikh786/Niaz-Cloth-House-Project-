import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { getEnvConfig, ROOT_DIR, runEnvironmentValidation, STORE_CANONICAL_METADATA } from './server/config/env.ts';
import { createNchApp } from './server/app.ts';

const { app, store } = createNchApp();

async function startServer() {
  const cfg = getEnvConfig();
  const httpServer = http.createServer(app);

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

  httpServer.listen(cfg.port, '0.0.0.0', () => {
    const validation = runEnvironmentValidation();
    console.log(
      `[NCH Server] ${STORE_CANONICAL_METADATA.name} (Est. ${STORE_CANONICAL_METADATA.founded}) listening on http://0.0.0.0:${cfg.port} [${validation.environmentMode}] | Readiness: ${validation.overallStatus} | Products: ${store.getSnapshot().products.length}`
    );
  });
}

startServer().catch((err) => {
  console.error('[NCH Server] Startup failure:', err);
  process.exit(1);
});

export { app, store };
export default app;