# Niaz Cloth House — Architecture Review (Phase 1)

---

## 1. Current Architecture Assessment

The codebase is an E-Commerce SPA + Express Hybrid Application featuring an object-oriented domain layer (`src/core/`), React Context state orchestration (`src/context/`), Cloud Firestore real-time + offline persistence (`src/firebase.ts`, `src/firebaseSync.ts`), and an Express server (`server.ts`) serving both REST endpoints and Vite dev middleware on port `3000`.

### Structural Strengths Worth Preserving
- **OOP Domain Abstractions (`src/core/`)**: Clean separation of concerns started in `OrderState.ts`, `PaymentGateways.ts`, `ProductHierarchy.ts`, `UserHierarchy.ts`, and `PricingEngine.ts`.
- **Resilient Port 3000 & HMR Fix (`server.ts:1702-1734`)**: `DISABLE_HMR` script patch eliminates `@vite/client` `SendBeforeConnectError` crashes inside iframe previews.
- **PWA & FCM Dual-SW Isolation (`vite.config.ts:65`, `server.ts:1621-1634`)**: Workbox PWA service worker explicitly excludes `/firebase-messaging-sw.js` and `/api/` from navigation fallback, preventing SW routing collisions.
- **Daily FX & WhatsApp CSV Feeds (`server.ts:946, 1590`)**: Clean server-mediated FX caching and Meta Commerce CSV stream generation.

### Critical Architectural Deficiencies
1. **No Durable Server Persistence**: `server.ts` stores `backendOrders`, `backendReviews`, and `whatsappSyncLogs` in volatile JS module variables (`let backendOrders = [...]`), while lacking server-side durable product inventory, stock movement ledgers, suppliers, purchase orders, payment transactions, refunds, and idempotency keys. Server restart erases runtime transactions and reverts to static `INITIAL_PRODUCTS`.
2. **Split Source of Truth Between Browser Firestore & Express Backend**:
   - Browser (`AdminPage.tsx` / `ShopContext.tsx`) mutates products and orders directly in IndexedDB/Firestore client-side, while Express `server.ts` computes orders solely against static `INITIAL_PRODUCTS`. Result: products added or re-priced in Admin fail validation or get wrong prices on Express `/api/orders`!
3. **Lack of Backend Modularity (`server.ts` 1,767 lines)**: Env validation, cryptographic token engine, rate limiters, cache, FX fetcher, order logic, backups, static handlers, and Vite server live inside one file with zero separation into routes, services, middleware, or repositories.
4. **Monolithic UI Modules**:
   - `AdminPage.tsx` (5,684 lines) mixes 11+ distinct domains (auth, analytics, inventory, categories, homepage CMS, orders, users, settings, logs, backups, WhatsApp sync, FCM).
   - `CheckoutModal.tsx` (1,553 lines) mixes shipping form validation, payment instructions, fake card 3DS OTP modal, and WhatsApp dispatch.
5. **Broken Client-Server Contract on Admin Auth & AI**:
   - Admin token stored insecurely in `localStorage` & `sessionStorage` yet omitted by multiple admin `fetch()` calls (`AdminPage.tsx:509,527,754`).
   - `GeminiChatbot.tsx` calls `/api/gemini/chat` which does not exist in `server.ts`, passing non-existent model IDs (`gemini-3.8-flash`, `gemini-4-argon`).
6. **Fragmented Domain Data & Visual Language**:
   - Heritage year (`1970` vs `1977`), shop unit (`Shop # 166-C` vs `# 170`), and three colliding color palettes (`#060608` noir, `#050811/#00F0FF` cyber, `#FAF8F4` ivory) erode brand coherence and trust.

---

## 2. Target Clean Architecture

```
/
├── server.ts                         # Clean bootstrap, Vite dev/prod wiring & DISABLE_HMR patch
├── server/
│   ├── config/env.ts                 # Validated env config & scrypt password helpers
│   ├── store/persistentStore.ts      # Atomic file-backed durable ledger (/data/store.json)
│   ├── middleware/
│   │   ├── security.ts               # CSP, security headers, CORS/Origin checks, sanitized errors
│   │   ├── rateLimit.ts              # Sliding-window rate limiters + brute-force lockout
│   │   └── adminAuth.ts              # Partitioned HttpOnly cookie + HMAC Bearer verification + revocation
│   ├── services/
│   │   ├── catalogService.ts         # Paginated catalog CRUD, variants, atomic stock reservations/ledger
│   │   ├── orderService.ts           # Authoritative pricing, idempotency, state machine, immutable audit events
│   │   ├── paymentService.ts         # Modular gateways, HMAC webhook verification, refunds, reconciliation
│   │   ├── inventoryService.ts       # SKUs, low-stock alerts, suppliers, restock POs, CSV bulk import/export
│   │   ├── fxService.ts              # Daily PKR/USD FX cache
│   │   └── geminiService.ts          # Real @google/genai ('gemini-4-hydrogen') catalog-grounded concierge
│   └── routes/                       # Modular Express routers (auth, catalog, orders, payments, admin, inventory, ai)
├── src/
│   ├── core/domain/                  # Strict TypeScript contracts, OrderState machine, PricingEngine, PaymentGateways
│   ├── components/
│   │   ├── admin/                    # Decomposed modular admin console tabs & AuthGate
│   │   ├── checkout/                 # Modular checkout steps, payment gateway panels, order tracking
│   │   ├── product/                  # PDP gallery, variants, specs, reviews, related products
│   │   └── ui/                       # Unified Ivory (#FAF8F3) / Charcoal (#1F1F1F) / Gold (#D4AF37) primitives
│   └── context/                      # Cleanly separated contexts synced with authoritative server APIs
├── tests/                            # Automated unit, security regression, API integration & E2E flow tests
└── firestore.rules & firestore.rules.test.ts
```
