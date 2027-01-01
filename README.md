# Niaz Cloth House — Est. 1970

**"Dress To Impress"** — Authentic Pakistani unstitched fabrics & menswear suiting curated in **Shop # 166-C, Paris Bazaar, Moti Bazar, Committee Chowk, Rawalpindi, Punjab 46000, Pakistan** (`0334-6565636`).

---

## Core Capabilities

- **Curated Fabric Catalog & Faceted Discovery**: Women's embroidered/printed lawn, silk, karandi, and linen alongside men's authentic 8-Pound Chinese Boski Silk, Latha cotton, Egyptian Giza cotton, wash-and-wear, and winter khaddar—complete with side-by-side comparison (`/compare`) and 3D drape inspection (`Fabric3DInspectorModal`).
- **Dual-Currency Live FX (`PKR` / `USD`)**: Floating currency dock (`FloatingCurrencyDock`) synced with server-cached daily market rates (`/api/exchange-rate`) without crowding the navigation bar.
- **Authoritative Server Checkout & Tracking**: Server-computed catalog totals, active promotions, domestic/international shipping, atomic mutex stock deduction, idempotency keys, offline order queueing, and phone-verified order tracking (`/track-order`, `/api/orders/track/:id`). Supports **Cash on Delivery**, **EasyPaisa**, **JazzCash**, **Direct Bank Transfer**, **WhatsApp Direct**, and HMAC-webhook-verified card gateways when configured.
- **Retail Operations Admin (`/admin`)**: Protected by `scrypt`-hashed credentials, `HttpOnly` signed cookies, CSRF origin/token checks, login rate limiting, and inactivity timeout—featuring Inventory, Stock Ledger, Suppliers & Purchase Orders, Orders (8-stage state machine), Payments/Refunds, Pricing/Promos, Patron Reviews, FCM Campaigns, and **Meta Commerce WhatsApp Catalog CSV Sync** (`/api/catalog/whatsapp.csv`).
- **Firebase Cloud Messaging & PWA**: Installable Workbox PWA (`dist/sw.js`, `manifest.json`) + isolated FCM background worker (`/firebase-messaging-sw.js`) for personalized fabric arrival and seasonal sale alerts.
- **Gemini AI Fabric Concierge & Grounding**: Server-side `@google/genai` integration (`gemini-4-hydrogen`) grounded in live catalog stock and Paris Bazaar shop metadata, with transparent offline/WhatsApp fallbacks when unconfigured.
- **9:16 UX Design Reel (`/ux-reel`)**: Interactive showcase of essential storefront UI states.

---

## Tech Stack

- **Frontend**: React 19, TypeScript, Tailwind CSS v4, Lucide Icons, Three.js / `@react-three/fiber`, `@vis.gl/react-google-maps`, `vite-plugin-pwa`
- **Backend**: Express 4 on Node 22 (`node server.ts` native TypeScript execution), `@google/genai`, atomic JSON store + backup snapshots
- **Cloud Services**: Firebase Authentication, Cloud Firestore (strict schema & RBAC rules in `firestore.rules`), Firebase Cloud Messaging
- **Testing & Linting**: Vitest (`tests/*.test.ts`), `eslint firestore.rules`, `tsc --noEmit`

---

## Quick Start

1. **Install dependencies** (from authoritative `bun.lock`):
   ```bash
   bun install --frozen-lockfile
   ```
2. **Configure environment variables**:
   Copy `.env.example` to `.env` and populate required secrets (`ADMIN_SESSION_SECRET`, `ADMIN_MFA_ENCRYPTION_KEY`, `GEMINI_API_KEY`, optional `APP_URL`, `VITE_FIREBASE_VAPID_KEY`, and sandbox-only `EASYPAISA_*` / `JAZZCASH_*` / `SMS_*` settings). Automated wallet payments stay disabled until live merchant credentials and official gateway specs are confirmed.
3. **Run development server** (port `3000`):
   ```bash
   bun run dev
   ```
4. **Verify tests, rules, dependency audit, types, production build, and release smoke checks**:
   ```bash
   bun run test
   bun run test:rules
   bun run audit:deps
   bun run lint
   bun run build
   bun run verify:release
   ```
5. **Run production server**:
   ```bash
   NODE_ENV=production PORT=8080 bun run start
   ```

---

## Documentation Index

- `COMPLETE_AUDIT.md` — Initial repository audit
- `SECURITY_AUDIT.md` — Vulnerability findings & hardening baseline
- `PERFORMANCE_AUDIT.md` — Bundle & runtime audit
- `ARCHITECTURE_REVIEW.md` — Modular domain & service architecture
- `IMPLEMENTATION_ROADMAP.md` — Phased delivery roadmap
- `walkthrough.md` — Implemented changes, Security Summary & PoC verification
- `DEPLOYMENT_GUIDE.md` — Production environment & deployment steps
- `BACKUP_AND_RECOVERY.md` — Snapshot, restoration & key-rotation runbook
- `PRODUCTION_READINESS_CHECKLIST.md` — Pre-launch verification gates
- `PERFORMANCE_REPORT.md` — Measured Vite chunk sizes & HTTP/SW caching report
- `RISKS_AND_LIMITATIONS.md` — Known boundaries & scaling notes

## Search Keywords

ecommerce, e-commerce, clothing-store, fashion-store, online-clothing-store, retail-website, fashion-ecommerce, apparel-commerce, product-catalog, product-management, inventory-management, stock-management, shopping-cart, checkout, order-management, customer-management, admin-dashboard, react, react19, typescript, tailwind-css, nodejs, express, firebase, firestore, firebase-authentication, progressive-web-app, pwa, web-push-notifications, whatsapp-catalog, google-gemini, ai-shopping-assistant, easypaisa, jazzcash, rawalpindi-business
