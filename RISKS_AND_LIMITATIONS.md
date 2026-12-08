# Known Risks & Operational Limitations — Niaz Cloth House

This document transparently catalogs architectural trade-offs and operational boundaries verified in the current repository.

---

## 1. Single-Process JSON Store (`PersistentStore`)
- **Current Design**: `server/store/persistentStore.ts` serializes mutations through an in-process mutex (`withMutation`) backed by `server/data/nch-database.json`.
- **Limitation**: Safe for single-instance deployments (Cloud Run `max-instances=1` with persistent disk or single VPS), **not** safe for multi-instance horizontal scaling where separate Node processes would race on local disk files.
- **Mitigation Path**: Migrate `PersistentStore` to Cloud SQL (PostgreSQL) or Firestore Admin SDK transactions before running >1 concurrent Node server instance.

## 2. Online Debit/Credit Card Checkout Requires External Credentials
- **Current Design**: `server/services/orderService.ts` returns `501 PAYMENT_GATEWAY_NOT_CONFIGURED` for `'Online Payment Gateway (Debit/Credit Card)'` unless both `PAYFAST_MERCHANT_ID` and `PAYMENT_WEBHOOK_SECRET` are provided.
- **Trade-Off**: Customers can still check out immediately via **Cash on Delivery**, **EasyPaisa**, **JazzCash**, **Direct Bank Transfer**, or **WhatsApp Direct (`0334-6565636`)**, and no unverified or simulated card payment confirmation can succeed.

## 3. Server-Side Gemini AI Features Depend on `GEMINI_API_KEY`
- **Current Design**: `server/services/geminiService.ts` returns `503` if `GEMINI_API_KEY` is unset or unreachable.
- **Trade-Off**: The UI surfaces explicit offline/unconfigured banners and fallback WhatsApp (`0334-6565636`) or GPS directions rather than fabricated answers.

## 4. Client-Side Bundle Chunk Sizes (`vite build`)
- **Observed Build Output**: `vendor-firebase` builds to `676.89 kB` (`200.95 kB` gzip) and `vendor-three` to `546.49 kB` (`136.01 kB` gzip).
- **Mitigation Applied**: `vite.config.ts` excludes `vendor-maps`, `vendor-three`, and `AdminPage` from initial `<link rel="modulepreload">` tags so visitors on standard storefront routes do not download Three.js, Google Maps, or Admin code on first paint. `vendor-firebase` still loads eagerly because `AuthContext` / `ShopContext` subscribe to Firebase Auth/Firestore.
- **Further Optimization**: Lazy-initialize Firebase Messaging or defer Firestore listeners until user interaction/route entry if further initial JS budget tightening is desired.

## 5. UX Reel Raster Assets in Precached Bundle
- **Observed Build Output**: Three large 9:16 editorial JPEGs (`ux_reel_designer_opening_*.jpg` ~728 kB, `ux_reel_printed_lawn_*.jpg` ~845 kB, `ux_reel_khaddar_lelan_*.jpg` ~853 kB) are bundled for `/ux-reel` (`UXDesignReelPage.tsx`), accounting for ~2.4 MB of the Workbox precache. They only execute/render when `/ux-reel` is opened.
