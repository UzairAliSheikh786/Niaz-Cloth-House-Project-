# Niaz Cloth House — Engineering Transformation Walkthrough

This walkthrough documents the production engineering hardening, architectural refactoring, storefront luxury unification, and verification results completed for **Niaz Cloth House (Est. 1970)** — *"Dress To Impress"*, **Shop # 166-C, Paris Bazaar, Moti Bazar, Committee Chowk, Rawalpindi, Punjab 46000, Pakistan** (`0334-6565636`).

---

## Preserved & Enhanced Core Features

All existing signature capabilities remain active and integrated into the hardened architecture:

- **WhatsApp Catalog Sync**: `src/components/WhatsAppCatalogSyncModal.tsx` paired with server-side `/api/catalog/whatsapp.csv` (UTF-8 BOM Meta Commerce feed grounded in active non-archived stock and canonical `APP_URL`/request host).
- **Floating Currency & Live Daily FX**: `src/components/FloatingCurrencyDock.tsx` and `src/components/CurrencyConverterToggle.tsx` kept off the main navigation bar, backed by server-side `/api/exchange-rate` with caching and manual/automatic daily market refresh.
- **9:16 Interactive UX Design Reel**: Preserved cleanly on `/ux-reel` (`src/pages/UXDesignReelPage.tsx`).
- **Firebase Cloud Messaging (FCM)**: `public/firebase-messaging-sw.js` isolated under scope `/firebase-cloud-messaging-push-scope`, `src/context/NotificationContext.tsx`, `src/components/PushNotificationPanel.tsx`, and `src/components/admin/AdminFcmCampaignsTab.tsx` backed by strict schema-validated Firestore rules.
- **Three.js Interactive Showcase**: `src/components/3d/Interactive3DStorefronts.tsx`, `src/components/3d/Fabric3DInspectorModal.tsx`, and `src/components/3d/AtelierAmbient3DBackground.tsx` loaded via dedicated `vendor-three` split chunks.
- **AI Studio `DISABLE_HMR` Protection**: Preserved in `server.ts` (`/@vite/client` WebSocket patch when `DISABLE_HMR=true`) and `vite.config.ts`.

---

## Architecture, Storefront & Backend Improvements

1. **Authoritative Server Persistence & Domain State Machine**:
   - `server/app.ts`, `server/store/persistentStore.ts`, `server/services/orderService.ts`, `server/services/inventoryService.ts`, and `server/services/paymentService.ts` persist products, stock movements, suppliers, purchase orders, orders, transactions, refunds, and backups atomically using mutex-serialized writes (`withMutation`).
   - `src/core/domain/OrderState.ts` (`DomainOrder`) enforces valid transitions across `'Pending'`, `'Confirmed'`, `'Processing'`, `'Shipped'`, `'Delivered'`, `'Cancelled'`, `'Failed'`, and `'Returned'`. Cancellations/returns automatically restock catalog items and append `StockMovementRecord` entries.
   - `src/core/domain/PricingEngine.ts` computes authoritative catalog line totals, promotions, and domestic/international shipping exclusively on the server (`POST /api/orders`), ignoring client-supplied `price`, `subtotal`, or `total`.
2. **Modular Admin & Product Detail Architecture**:
   - `src/pages/AdminPage.tsx` orchestrates modular tabs under `src/components/admin/`: `AdminInventoryTab.tsx`, `AdminStockLedgerTab.tsx`, `AdminSuppliersTab.tsx`, `AdminOrdersTab.tsx`, `AdminPaymentsRefundsTab.tsx`, `AdminPricingPromosTab.tsx`, `AdminUsersReviewsTab.tsx`, `AdminFcmCampaignsTab.tsx`, and `AdminSettingsTab.tsx`.
   - `src/pages/ProductDetailPage.tsx` delegates cleanly to `src/components/product/ProductGallery.tsx`, `ProductSpecsTable.tsx`, `ProductReviewsSection.tsx`, and `RelatedProductsStrip.tsx`, honoring live `stockQuantity` limits and syncing with `Fabric3DInspectorModal`.
3. **Unified Ivory / White / Charcoal / Gold Design System**:
   - Storefront pages (`HomePage.tsx`, `ShopPage.tsx`, `ProductDetailPage.tsx`, `OrderTrackingPage.tsx`, `LocationPage.tsx`, `LegalPage.tsx`, `NotFoundPage.tsx`, `ComparePage.tsx`), checkout/cart modals, cookie notice, and Gemini AI drawers all use Warm Ivory (`#FAF8F3`), Crisp White (`#FFFFFF`), Charcoal (`#1F1F1F`), and Heritage Gold (`#D4AF37` / `#9A7B2C`) with consistent canonical shop metadata (`Shop # 166-C`).
4. **Honest Gemini AI Concierge & Grounding (`@google/genai`)**:
   - `server/services/geminiService.ts` exposes `/api/gemini/chat`, `/api/gemini/maps-grounding`, `/api/gemini/search-grounding`, and `/api/ai/recommend` using `gemini-4-hydrogen` grounded in live store catalog items and `STORE_CANONICAL_METADATA`.
   - When `GEMINI_API_KEY` is absent or the upstream SDK fails, endpoints return explicit `503` JSON errors; frontend assistants (`GeminiChatbot.tsx`, `MapsGroundingAssistant.tsx`, `SearchGroundingAssistant.tsx`) surface honest offline/error notices and WhatsApp (`0334-6565636`) / GPS fallbacks without fabricated AI replies.

---

# Security Summary

- **Administrator Authentication & Session Revocation (`server/middleware/auth.ts`, `src/utils/adminApi.ts`)**:
  - Passwords hashed using Node `crypto.scryptSync` (`scrypt:salt:hash`) and compared with `crypto.timingSafeEqual`.
  - First-run claim (`POST /api/admin/setup`) returns `409 Conflict` once an administrator exists.
  - Sessions use signed tokens stored in an `HttpOnly`, `SameSite=Lax`, path-scoped cookie (`nch_admin_session`)—no admin token is stored in browser `localStorage` or `sessionStorage`.
  - `POST /api/admin/logout` adds the session `jti` to a persisted server revocation set and clears the cookie.
  - All admin cookie mutations verify matching `Origin`/`Referer` host headers and a constant-time-compared `X-CSRF-Token` header (`isSameOriginRequest` + CSRF middleware).
  - Brute-force protection (`server/middleware/rateLimit.ts`) throttles repeated failed login attempts with `429 Too Many Requests`.
- **Order Access & Payment Integrity**:
  - `GET /api/orders` requires an authenticated admin session (`401` otherwise).
  - `GET /api/orders/track/:id` requires matching `phone` verification (7+ trailing digits across customer phone or WhatsApp) and omits street address, email, and full phone number from responses.
  - `POST /api/orders` rejects `Online Payment Gateway (Debit/Credit Card)` with `501 PAYMENT_GATEWAY_NOT_CONFIGURED` unless `PAYFAST_MERCHANT_ID` and `PAYMENT_WEBHOOK_SECRET` are set.
  - `POST /api/payments/webhook/:provider` requires valid HMAC-SHA256 signature verification (`x-webhook-signature`) before marking orders `Confirmed` / `Paid`.
- **Upload & XSS Protection (`server/app.ts`, `server/middleware/security.ts`)**:
  - `POST /api/admin/upload-image` rejects SVG (`415`) and verifies binary magic headers (`PNG`, `JPEG`, `WebP`) before writing sanitized filenames into `public/images`.
  - `GET /google:token.html` validates strict hex format (`^[a-fA-F0-9]{8,64}$`), returning `400` on invalid tokens and HTML-escaping output.
  - All API routes set `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, `X-Frame-Options: DENY`, and `Cache-Control: private, no-store` on transactional/admin paths.
- **Firestore Least-Privilege Rules (`firestore.rules`)**:
  - Root deny-all (`allow read, write: if false;`), verified email requirement for privilege/notification mutations, `isAdmin()` restricted to `uzairaliuzairali640@gmail.com` (`email_verified == true`) or `/admins/{uid}`, user-scoped order read/create ownership (`request.auth.uid`), and strict field whitelisting.

---

## PoC Verification

All checks below were executed directly against the repository build and running Express app (`tests/*.test.ts`, `eslint firestore.rules`, `tsc --noEmit`, `vite build`, and `node server.ts`).

| Verification Scenario | Input / Request | Expected Outcome | Actual Observed Result |
| :--- | :--- | :--- | :--- |
| **Unauthenticated Admin Access** | `GET /api/orders`, `GET /api/inventory/overview`, `GET /api/diagnostics` without cookie/Bearer | HTTP `401 Unauthorized` | **Passed** (`tests/security.api.test.ts` — 401 on all three) |
| **CSRF & Session Revocation** | `POST /api/inventory/adjust` with cookie but no `X-CSRF-Token`; then `POST /api/admin/logout` followed by `GET /api/orders` | `403` without CSRF, `200` with matching CSRF, `401` post-logout | **Passed** (`tests/security.api.test.ts`) |
| **Client Price Tampering** | `POST /api/orders` submitting `items: [{ productId, quantity: 1, price: 1 }], subtotal: 1, total: 1` | Server ignores client prices; `order.subtotal === product.price` | **Passed** (`tests/security.api.test.ts`) |
| **Order Tracking IDOR Guard** | `GET /api/orders/track/:id` with missing phone, wrong phone (`03009999999`), matching phone (`03341122334`) | `400` missing phone, `403` wrong phone, `200` PII-free summary on match | **Passed** (`tests/security.api.test.ts`) |
| **Unconfigured Card Gateway** | `POST /api/orders` with `paymentMethod: 'Online Payment Gateway (Debit/Credit Card)'` & unset PayFast vars | HTTP `501` explicit gateway-unconfigured error | **Passed** (`tests/security.api.test.ts`) |
| **Upload & Reflected XSS Guard** | `POST /api/admin/upload-image` with SVG & shell script pretending `image/png`; `GET /google%3Cscript%3Ealert(1)%3C%2Fscript%3E.html` | `415` on SVG/spoofed PNG; `201` on genuine PNG signature; `400` on XSS token | **Passed** (`tests/security.api.test.ts`) |
| **Login Brute-Force Lockout** | 7 consecutive failed `POST /api/admin/login` attempts with rate limit enabled | HTTP `429` throttling triggered | **Passed** (`tests/security.api.test.ts`) |
| **Concurrent Oversell Mutex** | Parallel `Promise.all` submitting two 2-unit orders when stock is `2` | Exactly `[201, 409]`, final stock `0`, `inStock === false` | **Passed** (`tests/orders.concurrency.test.ts`) |
| **Idempotency Replay & HMAC Webhook** | Duplicate `POST /api/orders` with identical `idempotencyKey`; invalid vs valid HMAC `x-webhook-signature`; refund > order total | `200 idempotentReplay: true` (stock deducted once); `401` bad sig, `200 Settled` valid sig; `400` over-refund | **Passed** (`tests/orders.concurrency.test.ts`) |
| **Missing Gemini Key Honesty & Grounding** | `POST /api/gemini/chat` without `GEMINI_API_KEY`; then with mocked client (`gemini-4-hydrogen`) | `503` mentioning `GEMINI_API_KEY`; `200` with catalog/address grounded system instruction | **Passed** (`tests/ai.and.rules.test.ts`) |
| **Full Validation Commands** | `npm test`, `npm run test:rules`, `npm run lint`, `npm run build`, `PORT=3998 NODE_ENV=production timeout 3s node server.ts` | Zero errors across Vitest, Firestore rules ESLint, `tsc`, Vite/PWA build, and Node 22 native TS boot | **Passed**: 4/4 test files (18/18 tests), `eslint firestore.rules` exit 0, `tsc --noEmit` exit 0, `vite build` 1785 modules + Workbox SW in `2.22s`, Node 22 boot listening cleanly on port `3998` |

---

## P1 Security Hardening Summary & Verification

- **Transaction ID Uniqueness (`server/services/payments/tidUtils.ts`, `orderService.ts`, `paymentService.ts`)**: Normalized provider-scoped TIDs reject duplicate manual submissions, admin reconciliation references, and API gateway references with `409 DUPLICATE_TRANSACTION_ID` across different orders in the same provider family.
- **Refund Authorization, Caps & Confirmation (`server/services/paymentService.ts`, `server/app.ts`)**: Only verified `Paid`, `Partially Refunded`, or `Overpaid` orders are eligible; refunds are atomically reserved before any gateway call, capped strictly against `verifiedAmountReceivedPkr`, protected by idempotency keys (`refundIdempotencyRecords`), and never mark orders `Refunded` until confirmed externally (`POST /api/payments/refunds/:id/confirm`).
- **Payment State Machine, Callbacks & SMS Deduplication (`server/services/payments/easypaisa.ts`, `smsService.ts`, `paymentService.ts`)**: Illegal status downgrades are blocked, retry attempts preserve history as separate records, Easypaisa callbacks fail closed in production without `EASYPAISA_WEBHOOK_SECRET`, explicit non-PKR inquiry currencies return `422 CURRENCY_MISMATCH`, and concurrent SMS sends reserve `dedupeKey` atomically before calling the gateway.
- **Admin TOTP MFA & Global Session Revocation (`server/services/mfaService.ts`, `server/middleware/adminAuth.ts`, `server/config/env.ts`)**: Pure Node `crypto` RFC 6238 TOTP with AES-256-GCM encrypted secrets, replay protection (`mfaLastUsedStep`), 8 hashed single-use recovery codes, password-reauthenticated disable/reset, and `sessionVersion` increments that immediately invalidate all active admin tokens on password change/reset or MFA disable/reset.
- **Structured Security Logging, Headers & Firestore Rules (`server/services/securityLogger.ts`, `server/middleware/security.ts`, `server/middleware/rateLimit.ts`, `firestore.rules`, `src/context/ReviewContext.tsx`)**: Added sanitized single-line JSON `SECURITY_AUDIT` logging with correlation IDs and redaction; added CSP, conditional production-only HSTS, tightened `Permissions-Policy`, and sanitized 4xx/5xx messages; added `request.auth.token.admin == true` custom-claim support, removed legacy hardcoded admin emails, validated bounded string lists element-by-element, restricted `videoGenerations` reads to owners/admins, and blocked customer-writable `verifiedBuyer: true`.

| P1 Verification Check | Observed Result |
| :--- | :--- |
| `tsc --noEmit` | **Passed** (0 errors) |
| `vite build` (`compile_applet`) | **Passed** |
| `bun run test` (Vitest) | **Passed** (12/12 test files, 85/85 tests including `tests/p1.security.test.ts` and updated `tests/live.repair.test.ts`) |
| `bun run test:rules` (`eslint firestore.rules`) | **Passed** (0 errors) |
| `bun run audit:deps` (`bun audit --audit-level=high`) | **Passed** (0 high/critical vulnerabilities across 798 packages; 4 below `--audit-level=high`) |
| `bun run verify:release` | **Passed** (20/20 checks) |
| Firebase Emulator Runtime Rules Execution | **Not executed** — Java runtime (`java`) is not installed in this container |
