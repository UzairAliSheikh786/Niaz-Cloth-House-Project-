# Performance & Build Report — Niaz Cloth House

All metrics below are taken directly from actual `vite build` output and implemented caching/bundle architecture in this workspace.

---

## 1. Production Build Output (`vite build`)

- **Build Tool**: Vite v8.3.4 (`npm run build`)
- **Modules Transformed**: `1,785` modules
- **Build Duration**: `2.22s`
- **PWA Output**: Workbox `generateSW` precached `148` entries (`11,501.97 KiB`), outputting `dist/sw.js` and `dist/manifest.json`.

### Key Generated Chunks (`dist/assets/`)

| Chunk | Raw Size | Gzip Size | Loading Strategy |
| :--- | :--- | :--- | :--- |
| `index-*.css` | `140.96 kB` | `24.02 kB` | CSS code-split global stylesheet |
| `index-*.js` (Core SPA shell) | `207.64 kB` | `46.66 kB` | Initial route entry |
| `vendor-react-*.js` | `395.43 kB` | `120.68 kB` | Core React 19 runtime chunk |
| `vendor-icons-*.js` | `49.18 kB` | `17.18 kB` | Tree-shaken Lucide icons |
| `ShopContext-*.js` | `40.34 kB` | `13.42 kB` | Store state, currency FX, cart & catalog pagination |
| `ProductDetailPage-*.js` | `82.79 kB` | `17.33 kB` | Lazy route chunk (modular gallery/specs/reviews/related) |
| `ShopPage-*.js` | `38.94 kB` | `6.57 kB` | Lazy route chunk with faceted filtering |
| `AdminPage-*.js` | `220.26 kB` | `38.50 kB` | Lazy route chunk + excluded from `modulepreload` |
| `vendor-three-*.js` | `546.49 kB` | `136.01 kB` | Lazy 3D chunks + excluded from `modulepreload` |
| `vendor-maps-*.js` | `58.97 kB` | `18.65 kB` | Lazy Maps chunk + excluded from `modulepreload` |
| `vendor-firebase-*.js` | `676.89 kB` | `200.95 kB` | Shared Auth / Firestore / FCM SDK |

---

## 2. Implemented Runtime & Network Optimizations

1. **Module Preload Exclusion (`vite.config.ts`)**:
   - `build.modulePreload.resolveDependencies` filters out `vendor-maps`, `vendor-three`, and `AdminPage` so standard storefront patrons do not preload Three.js, Maps, or the Admin dashboard before navigating to them.
2. **Route & Modal Code Splitting (`src/App.tsx`)**:
   - Secondary pages (`ShopPage`, `ProductDetailPage`, `AdminPage`, `LocationPage`, `LegalPage`, `ComparePage`, `UXDesignReelPage`, `OrderTrackingPage`, `NotFoundPage`) and heavy modals (`InteractiveStoreMapModal`, `Fabric3DInspectorModal`, `GeminiChatbot`, `MapsGroundingAssistant`, `SearchGroundingAssistant`) are code-split cleanly.
3. **Server Compression & HTTP Caching (`server.ts`, `server/app.ts`)**:
   - `compression` middleware compresses HTTP JSON/HTML/JS responses cleanly.
   - `/assets/*` serves `Cache-Control: public, max-age=31536000, immutable`.
   - `/images/*` serves `Cache-Control: public, max-age=604800, stale-while-revalidate=86400` with explicit `.avif` and `.webp` MIME types.
   - Public catalog (`GET /api/products`) serves `public, max-age=60, stale-while-revalidate=300` and `/api/exchange-rate` caches daily PKR/USD rates server-side (`X-Cache-Status`) with `public, max-age=1800, stale-while-revalidate=86400`.
   - Private endpoints (`/api/orders`, `/api/admin`, `/api/inventory`, `/api/payments`, `/api/diagnostics`) strictly set `Cache-Control: private, no-store, no-cache, must-revalidate`.
4. **Workbox Offline & Cache-First Strategy (`vite.config.ts`)**:
   - `CacheFirst` for `/images/*` (max 250 entries, 30 days) and Google Fonts (365 days).
   - `StaleWhileRevalidate` for `/api/store-info` and `/api/exchange-rate`.
   - API calls (`/api/*`) and `/firebase-messaging-sw.js` are excluded from Workbox navigation fallback (`navigateFallbackDenylist`).
5. **Load Benchmark Harness**:
   - `npm run test:load` (`scripts/load-test.ts`) provides a ready benchmark harness against a running server (`PORT=3000`). *(Note: standalone load-test execution against a separate long-lived dev process was not part of the unit test CI batch in this workspace.)*
