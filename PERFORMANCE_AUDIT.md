# Niaz Cloth House — Performance & Scalability Audit (Phase 1)

**Audit Targets**: Core Web Vitals (LCP ≤ 2.5s, INP ≤ 200ms, CLS ≤ 0.1), Bundle Efficiency, Asset Optimization, API Caching, and Query Pagination.

---

## 1. Current Bottlenecks & Measured Code Issues

### A. Frontend Bundle & Code Structure
1. **5,684-Line Admin Monolith (`src/pages/AdminPage.tsx`)**: Lazy-loaded via React `lazy()`, yet once opened in browser parses 289 KB of monolithic JSX, inline state objects, and re-renders every tab subtree when a single filter or toast changes.
2. **Large Customer Modals & Pages Eagerly Mounted or Bloated**:
   - `CheckoutModal.tsx` (1,553 lines), `ProductDetailPage.tsx` (1,435 lines), `ShopContext.tsx` (1,267 lines).
   - `ShopContext.tsx` broadcasts monolithic `{ products, cart, wishlist, orders, storeSettings, exchangeRate }` context value to every subscriber whenever any sub-state (e.g., search query, toast, cart quantity, FX rate) changes, causing cascading re-renders across `Header`, `ProductCard` grids, and pages.
3. **Eager 3D & Canvas Imports**:
   - Need audit across `HomePage.tsx` and `ProductDetailPage.tsx` to verify Three.js / R3F (`SilkWeaveHeroCanvas`, `Interactive3DStorefronts`, `Fabric3DInspectorModal`, `AtelierAmbient3DBackground`) do not pull `vendor-three` onto initial critical path (`resolveDependencies` in `vite.config.ts:166-171` already excludes `vendor-three` and `vendor-maps` from modulepreload, which is good, provided dynamic `React.lazy()` boundaries remain intact).
4. **Heavy Client-Side Data Serialization**:
   - `src/data/products.ts` (1,952 lines) contains 100% of detailed specs inline in the client bundle; server-side pagination + search endpoints are absent (`/api/products` does not exist for filtered/paginated backend queries alongside Firestore `productSummaries`).
5. **Base64 Image Anti-Pattern (`AdminPage.tsx:783-815`)**:
   - If `/api/admin/upload-image` fails (which currently happens for **every** admin image upload because `AdminPage.tsx:754` forgets to send `Authorization: Bearer` header!), the client converts the image into a raw base64 Data URL and stores it directly inside Firestore `products` documents — bloating Firestore reads and browser DOM decode time by megabytes per image.

### B. Images & Media Delivery (`public/images/`, `OptimizedImage.tsx`, `index.html`)
1. **Good Baseline**: `/images/opt` exists with `1376w`, `800w`, `400w` `.webp` hero variants served with `maxAge: '365d', immutable: true` (`server.ts:398-414`), and `index.html:41-49` preloads the hero LCP image with `fetchpriority="high"`.
2. **Gaps**:
   - Newly uploaded admin images save unresized raw files directly to `public/images/` without dimension guidance or AVIF/WebP priority checks.
   - Product cards need explicit intrinsic aspect ratios (`aspect-[3/4]` or `aspect-[4/5]`) and `loading="lazy"` + `decoding="async"` on below-the-fold grids to keep CLS = 0.00.

### C. API Caching, Pagination & Network Overhead (`server.ts`)
1. **Static Uncompressed 25MB JSON Body Limit (`server.ts:394`)**: Applying `25mb` JSON parser globally opens memory exhaustion / DoS vector; should default to `1mb` globally and reserve `8mb` strictly for the authenticated image upload endpoint.
2. **In-Memory Load Test Fiction (`server.ts:1405-1498`)**: Current `/api/load-test/run` measures trivial memory Map lookups rather than real API pipeline health metrics.
3. **Unpaginated Catalog / Order Fetches**: `GET /api/orders` returns full `backendOrders` array without limit/offset/filter parameters; `/api/products` server pagination is missing, forcing full catalog hydration on mobile devices.
4. **Unthrottled Search Inputs**: Need consistent `200–300ms` debouncing across `ShopPage.tsx` and `SearchModal.tsx` filters to prevent jank during fast typing (INP protection).

---

## 2. Target Metrics & Optimization Plan
- **LCP ≤ 2.5s**: Preload LCP hero WebP, split heavy non-critical routes/3D canvases, remove base64 image bloat in catalog documents, optimize font-display swap.
- **INP ≤ 200ms**: Split `ShopContext` / memoize product cards (`React.memo`), debounce catalog search/filters, paginate order & product tables (`24` products/page, `20` orders/page).
- **CLS ≤ 0.1**: Enforce fixed image aspect ratios on cards, hero container height stability, and non-shifting top bar navigation (`whitespace-nowrap`, fixed dock placement).
- **Caching**: `Cache-Control: private, no-store` on `/api/orders`, `/api/admin`, `/api/payments`; bounded LRU eviction + stale-while-revalidate on public `/api/products`, `/api/store-info`, `/api/exchange-rate`.
