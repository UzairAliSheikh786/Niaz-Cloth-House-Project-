import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { fileURLToPath } from 'url';
import { defineConfig, type Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function resolveBuildMetadata() {
  const buildTime = new Date().toISOString();
  const gitSha = (process.env.GITHUB_SHA || process.env.SHORT_SHA || '').trim().slice(0, 8);
  const revision = (process.env.K_REVISION || '').trim();
  const stamp = buildTime.replace(/[-:TZ.]/g, '').slice(0, 14);
  const buildVersion = gitSha ? `nch-${stamp}-${gitSha}` : revision ? `nch-${stamp}-${revision.slice(-6)}` : `nch-${stamp}`;
  return { buildVersion, buildTime };
}

function nchReleaseManifestPlugin(buildVersion: string, buildTime: string): Plugin {
  return {
    name: 'nch-release-manifest',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'version.json',
        source: JSON.stringify(
          {
            version: buildVersion,
            buildTime,
            app: 'Niaz Cloth House',
            cacheSchema: 2,
          },
          null,
          2
        ),
      });
    },
  };
}

export default defineConfig(() => {
  const { buildVersion, buildTime } = resolveBuildMetadata();

  return {
    define: {
      __NCH_BUILD_VERSION__: JSON.stringify(buildVersion),
      __NCH_BUILD_TIME__: JSON.stringify(buildTime),
    },
    plugins: [
      react(),
      tailwindcss(),
      nchReleaseManifestPlugin(buildVersion, buildTime),
      VitePWA({
        registerType: 'prompt',
        manifestFilename: 'manifest.json',
        includeAssets: [
          'favicon.ico',
          'icon.svg',
          'apple-touch-icon.png',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'pwa-maskable-512x512.png',
        ],
        manifest: {
          id: '/',
          name: 'Niaz Cloth House | Est. 1970',
          short_name: 'Niaz Cloth',
          description:
            'Authentic Pakistani unstitched fabrics since 1970. Pure Chinese Boski silk, luxury unstitched lawn, and bespoke gents suiting.',
          start_url: '/',
          scope: '/',
          display: 'standalone',
          orientation: 'portrait-primary',
          theme_color: '#060608',
          background_color: '#060608',
          categories: ['shopping', 'lifestyle', 'business'],
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
          shortcuts: [
            {
              name: "Men's Boski & Suiting",
              short_name: "Men's",
              description: 'Browse pure Chinese Boski and gents fabrics',
              url: '/shop?gender=Men',
              icons: [{ src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' }],
            },
            {
              name: "Women's Luxury Lawn",
              short_name: "Women's",
              description: 'Explore embroidered lawn and chiffon cuts',
              url: '/shop?gender=Women',
              icons: [{ src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' }],
            },
            {
              name: 'Store Management',
              short_name: 'Shop Admin',
              description: 'Manager order & inventory dashboard',
              url: '/admin',
              icons: [{ src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' }],
            },
          ],
        },
        workbox: {
          cleanupOutdatedCaches: true,
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
          globPatterns: ['**/*.{js,css,html,ico,png,svg,webp,avif,woff,woff2}'],
          globIgnores: ['**/firebase-messaging-sw.js', '**/version.json'],
          navigateFallback: '/index.html',
          navigateFallbackDenylist: [/^\/api\//, /^\/firebase-messaging-sw\.js/, /^\/version\.json$/],
          runtimeCaching: [
            {
              urlPattern: /\/images\/opt\/.*\.(?:webp|avif|png|jpg|jpeg|svg)$/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'nch-optimized-images-v2',
                expiration: {
                  maxEntries: 250,
                  maxAgeSeconds: 60 * 60 * 24 * 30,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /\/images\/.*\.(?:webp|avif|png|jpg|jpeg|svg)$/i,
              handler: 'StaleWhileRevalidate',
              options: {
                cacheName: 'nch-product-images-v2',
                expiration: {
                  maxEntries: 200,
                  maxAgeSeconds: 60 * 60 * 24 * 7,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /\/api\/products/i,
              handler: 'NetworkFirst',
              options: {
                cacheName: 'nch-catalog-api-v2',
                networkTimeoutSeconds: 4,
                expiration: {
                  maxEntries: 40,
                  maxAgeSeconds: 60 * 60 * 24 * 3,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /\/api\/store-info$/i,
              handler: 'NetworkFirst',
              options: {
                cacheName: 'nch-store-metadata-v2',
                networkTimeoutSeconds: 3,
                expiration: {
                  maxEntries: 5,
                  maxAgeSeconds: 60 * 60 * 24 * 7,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /\/api\/exchange-rate/i,
              handler: 'NetworkFirst',
              options: {
                cacheName: 'nch-exchange-rate-v2',
                networkTimeoutSeconds: 3,
                expiration: {
                  maxEntries: 3,
                  maxAgeSeconds: 60 * 60 * 24 * 7,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 20,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: true,
          type: 'module',
          navigateFallback: 'index.html',
          navigateFallbackAllowlist: [/^\/$/],
        },
      }),
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, 'src'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      ws: process.env.DISABLE_HMR === 'true' ? false : undefined,
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
    build: {
      target: 'es2020',
      cssCodeSplit: true,
      chunkSizeWarningLimit: 600,
      modulePreload: {
        resolveDependencies: (_filename, deps) => {
          return deps.filter(
            (dep) =>
              !dep.includes('vendor-maps') &&
              !dep.includes('vendor-three') &&
              !dep.includes('AdminPage')
          );
        },
      },
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (!id.includes('node_modules')) return;
            if (id.includes('react-dom') || id.includes('/react/') || id.includes('scheduler')) {
              return 'vendor-react';
            }
            if (id.includes('firebase') || id.includes('@firebase')) {
              return 'vendor-firebase';
            }
            if (id.includes('three') || id.includes('@react-three')) {
              return 'vendor-three';
            }
            if (id.includes('@vis.gl/react-google-maps')) {
              return 'vendor-maps';
            }
            if (id.includes('lucide-react')) {
              return 'vendor-icons';
            }
          },
        },
      },
    },
  };
});

