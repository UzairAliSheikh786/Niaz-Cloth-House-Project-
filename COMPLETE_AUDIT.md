# Niaz Cloth House — Complete Codebase Audit (Phase 1)

**Brand**: Niaz Cloth House (Est. 1970 — *"Dress To Impress"*)  
**Flagship**: Shop # 166-C, Paris Bazaar, Moti Bazar, Committee Chowk, Rawalpindi, Punjab 46000, Pakistan (`0334-6565636`)  
**Total Application Source Size**: 35,969 lines across `src/` and `server.ts`

---

## 1. Repository & Runtime Stack Inventory

| Layer | Technology / Version | Location | Verified Reality |
|---|---|---|---|
| Frontend Framework | React `19.0.1`, React DOM `19.0.1`, TypeScript `^7.0.2` | `package.json`, `src/main.tsx` | Active Vite SPA using React contexts (`AuthContext`, `ShopContext`, `ReviewContext`, `NotificationContext`, `NavigationContext`). |
| Build & Bundling | Vite `8.3.0`, `@vitejs/plugin-react` `6.1.1`, `vite-plugin-pwa` `2.0.0`, Tailwind CSS `^4.3.3` | `vite.config.ts`, `src/index.css` | Manual chunking splits `vendor-react`, `vendor-firebase`, `vendor-three`, `vendor-maps`, `vendor-icons`. Workbox SW precaches assets and caches `/images/`, `/api/store-info`, `/api/exchange-rate`, and Google Fonts. |
| Backend Runtime | Express `4.21.2`, `tsx` `4.21.0`, `compression` `1.8.2`, `dotenv` `17.2.3` | `server.ts` | Port `3000` in dev with Vite middleware + `DISABLE_HMR` `/@vite/client` WebSocket patch; `npm run start` runs `node server.ts` which fails on older Node without TS loader/type-stripping or compilation. |
| Database & Push | `firebase` `13.0.0`, Firestore named DB `ai-studio-niazclothhousehe-2f3e4db8-6c1d-431a-acbf-143f22a9756b` (`master-starlight-tv4kj`) | `firebase-applet-config.json`, `firestore.rules`, `src/firebase.ts`, `public/firebase-messaging-sw.js` | Offline `persistentLocalCache` + multi-tab manager enabled; FCM web push SW + personalization preferences implemented. No Firebase Admin SDK configured on Express server (`mode: 'client-sdk-aligned'`). |
| AI SDK | `@google/genai` `2.4.0` | `package.json`, `server.ts:10`, `src/components/GeminiChatbot.tsx` | **Outdated SDK & broken integration**: `@google/genai` `2.4.0` predates newer Gemini 4 models; `GeminiChatbot.tsx` posts to `/api/gemini/chat` which **does not exist** in `server.ts`, while `/api/gemini/maps-grounding` and `/api/gemini/search-grounding` return hardcoded static JSON stubs (`server.ts:1388-1400`). |
| 3D Graphics | `three` `0.186.1`, `@react-three/fiber` `9.8.2`, `@react-three/drei` `10.7.9` | `src/components/3d/*` | 6 Three.js / WebGL modules (`SilkWeaveHeroCanvas`, `Interactive3DStorefronts`, `Fabric3DInspectorModal`, `FabricSwatch3DViewer`, `AtelierAmbient3DBackground`, `Card3DWrapper`). |
| Maps | `@vis.gl/react-google-maps` `1.10.2` | `src/components/InteractiveStoreMapModal.tsx`, `src/pages/LocationPage.tsx` | Used alongside direct Google Maps external directions links for Paris Bazaar, Rawalpindi. |
| Testing | `scripts/load-test.ts` (`test:load`) | `package.json:13`, `scripts/load-test.ts` | **Zero automated unit, integration, security, rules, or E2E tests exist.** No test runner (`vitest`/`jest`) installed. |

---

## 2. Genuine Functional Features vs. Simulated / Broken / Hardcoded Features

### A. Confirmed Real & Working Features
1. **Daily Market PKR ↔ USD Exchange Rate (`server.ts:946-1039`, `src/utils/currency.ts`, `src/components/FloatingCurrencyDock.tsx`)**: Real live multi-provider fetch (`open.er-api.com` primary, jsDelivr `@fawazahmed0/currency-api` fallback) with 6-hour server cache, fallback rate (`278.5`), and clean side-rail toggle preserving navbar width.
2. **WhatsApp / Meta Commerce Catalog Export (`server.ts:1589-1600`, `src/utils/whatsappCatalogSync.ts`, `src/components/WhatsAppCatalogSyncModal.tsx`)**: Generates RFC-4180 UTF-8 BOM CSV (`GET /api/catalog/whatsapp.csv`) and formatted text catalog for WhatsApp Business Catalog import.
3. **Firebase Cloud Messaging Preferences & Push UI (`src/firebase.ts:47-168`, `src/context/NotificationContext.tsx`, `src/components/PushNotificationPanel.tsx`, `src/components/admin/AdminFcmCampaignsTab.tsx`, `public/firebase-messaging-sw.js`)**: Real browser Notification API permission flow, FCM token retrieval (when `VITE_FIREBASE_VAPID_KEY` is supplied), preference targeting (`preferredGenders`, `preferredFabrics`, `preferredSeasons`), and Firestore rule enforcement for `/notificationSubscriptions`, `/pushCampaigns`, and `/users/{uid}/notifications`.
4. **Authentic Textile Catalog (`src/data/products.ts` — 1,952 lines)**: Detailed men's and women's Pakistani unstitched fabrics (8lb/10lb Chinese Boski, Wash & Wear, Combed Cotton Latha, Kamalia Khaddar, Printed & Embroidered Lawn, Chiffon).
5. **UX Design Tutorial Reel (`/ux-reel`, `src/pages/UXDesignReelPage.tsx`, `src/components/ux-reel/UXStatePhoneMockups.tsx`)**: Interactive 10-state vertical showcase with audio cues.
6. **Vite HMR `DISABLE_HMR` Workaround (`server.ts:1702-1734`)**: Prevents `SendBeforeConnectError` in AI Studio iframe previews.

### B. Simulated, Stubbed, Hardcoded, or Incomplete Features (Must Be Fixed)
1. **Simulated Card Checkout & Client-Trusting Payment Status (`src/components/CheckoutModal.tsx`, `src/context/ShopContext.tsx`, `server.ts:1258-1353`)**:
   - UI exposes a `"Fill Demo Card (4242)"` button and client-side OTP (`"849201"`) that fabricates `{ paymentStatus: 'Paid', authCode: 'AUTH-...' }` in the browser.
   - `server.ts` does not validate payment transactions, track refunds, reconcile payments, or protect against fake client payment claims.
2. **Volatile In-Memory Order & Review Storage (`server.ts:655-718`, `1258-1386`)**:
   - `backendOrders` starts with 2 hardcoded mock records (`Tariq Mehmood` `NCH-1977-1042`, `Kaleemullah Danish` `NCH-1977-1041`) and loses all newly submitted API orders upon server restart.
   - `POST /api/orders` checks only static `INITIAL_PRODUCTS` (misses admin-added products), never checks `inStock` or stock quantities, performs no atomic inventory deduction, accepts no idempotency key, and supports only 4 statuses (`Pending`, `Processing`, `Shipped`, `Delivered`) with no audit log.
3. **Broken AI Concierge & Hardcoded Grounding Routes (`src/components/GeminiChatbot.tsx`, `server.ts:1388-1400`)**:
   - `GeminiChatbot.tsx:37` displays selectable phantom models (`gemini-3.8-flash`, `gemini-3.1-flash-lite`, `gemini-4-argon`) and posts to `/api/gemini/chat`, which returns `404 Not Found` because no `/api/gemini/chat` handler exists in `server.ts`.
   - `POST /api/gemini/maps-grounding` and `POST /api/gemini/search-grounding` ignore `req.body` completely and return hardcoded JSON responses without invoking `@google/genai`.
4. **Simulated Admin Password Change (`src/pages/AdminPage.tsx:406`)**:
   - `handleChangePasswordSubmit` shows a toast without persisting or changing credentials on the server.
5. **Simulated Load Benchmark (`server.ts:1405-1498`)**:
   - `POST /api/load-test/run` loops `getFromCache('store_metadata_info')` in memory rather than exercising real route latency/HTTP throughput.
6. **Hardcoded / Conflicting Store Heritage Metadata**:
   - Founding year mixes `1970` and `1977` (`metadata.json:3`, `LegalPage.tsx:240,482`, `products.ts:217,227,1927`, `AdminPage.tsx:604`, `firebase-blueprint.json:23`, `seoData.ts:18-19`).
   - Store shop number mixes `Shop # 166-C` and `Shop # 170` (`LocationPage.tsx:37`, `Footer.tsx:85`, `GoogleMapsNavigationAgent.ts:42`, `GeminiChatbot.tsx:45`, `LegalPage.tsx:108,244`, `seoData.ts:138-139`).
   - Production URLs hardcode `https://nch.com` (`index.html:20,31,116`, `public/robots.txt`, `public/sitemap.xml`) and contain `<meta name="google-site-verification" content="GSC_VERIFICATION_TOKEN_PLACEHOLDER" />` (`index.html:24`).

---

## 3. Oversized Files, Duplication & Architectural Weaknesses

| File | Line Count | Assessment |
|---|---|---|
| `src/pages/AdminPage.tsx` | 5,684 lines | Monolithic component combining login gate, raw `localStorage` session logic, product CRUD, image base64 uploads, order fulfillment, customer CRUD, homepage CMS, performance telemetry, cache control, backups, and mixed dark/cyan/white themes. |
| `src/data/products.ts` | 1,952 lines | Mixed catalog data + editorial heritage content; lacks true SKU stock thresholds, supplier links, and variant-level stock records. |
| `server.ts` | 1,767 lines | Single file holding env checks, Express app, rate limiters, cache, mock orders, backups, static asset routing, load tests, and Vite SSR glue. |
| `src/components/CheckoutModal.tsx` | 1,553 lines | Oversized modal with simulated card OTP alongside WhatsApp/COD/EasyPaisa/JazzCash logic and duplicate form state. |
| `src/pages/ProductDetailPage.tsx` | 1,435 lines | Combines PDP gallery, zoom, 3D modal launch, cutting rules, spec tables, reviews, and related items without clean modular subcomponents. |
| `src/context/ShopContext.tsx` | 1,267 lines | Tightly couples catalog state, cart, wishlist, exchange rate, search, order placement, Firestore listeners, and IndexedDB caching. |

### Duplicated Functionality Found
- **IndexedDB Wrapper Duplication**: Both `src/utils/indexedDB.ts` (398 lines) and `src/core/storage/IndexedDBStore.ts` (390 lines) exist in parallel.
- **Conflicting Theme Systems (3-Way Split)**:
  1. Noir & Gold (`#060608` + `#D4AF37`) in `index.css`, `HomePage.tsx`, `Header.tsx`, `Footer.tsx`, `ShopPage.tsx`.
  2. Cyber Neon (`#050811` + `#00F0FF` glow shadows) + Light Slate (`#FFFFFF`/`#E2E8F0`) mixed inconsistently inside `AdminPage.tsx` (e.g., lines `2554`, `2628`, `2933`, `3032`).
  3. Luxury Ivory/Gold (`#FAF8F4` + `#1F1F1F` + `#D4AF37`) in `UXDesignReelPage.tsx` and parts of `CheckoutModal.tsx`.

---

## 4. Environment & Secrets Audit (Zero Secret Values Exposed)
- `.env.example` defines `GEMINI_API_KEY`, `APP_URL`, `ADMIN_USERNAME`, `ADMIN_PASSWORD`, `ADMIN_SESSION_SECRET`, and `VITE_FIREBASE_VAPID_KEY`.
- `firebase-applet-config.json` contains standard public Firebase web config + named Firestore DB ID.
- If `ADMIN_USERNAME` / `ADMIN_PASSWORD` are unset on boot, `/api/admin/login` currently returns `503 Service Unavailable` with no controlled first-run admin bootstrap mechanism.
- `server.ts:485-570` (`evaluateStartupDiagnostics`) writes diagnostic details to disk (`startup-diagnostic.log`) on unauthenticated requests to `GET /api/diagnostics` and exposes env presence flags publicly.
