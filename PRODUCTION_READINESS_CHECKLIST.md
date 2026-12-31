# Production Readiness Checklist — Niaz Cloth House

Verify every gate below before promoting a build to production traffic.

---

## 1. Environment & Secrets
- [ ] `NODE_ENV=production` is set.
- [ ] `APP_URL` is set to the canonical `https://` storefront domain.
- [ ] `ADMIN_SESSION_SECRET` is configured with at least 32 cryptographically random characters.
- [ ] `ADMIN_MFA_ENCRYPTION_KEY` is configured with a **separate** 32+ character secret in Secret Manager (no fallback to `ADMIN_SESSION_SECRET`).
- [ ] `/api/health` returns `"readiness": "HEALTHY"` (or expected status if optional integrations are omitted).
- [ ] `GEMINI_API_KEY` is configured on the server (never prefixed with `VITE_` or exposed in client code).
- [ ] Automated Easypaisa/JazzCash/SMS integrations remain disabled or sandboxed until live merchant credentials and official specs are verified.

## 2. Authentication, Authorization & Rules
- [ ] First-run `/admin` account has been claimed (`POST /api/admin/setup`) or configured securely with a strong password (`10+` characters).
- [ ] Verified `GET /api/orders`, `GET /api/inventory/overview`, and `GET /api/diagnostics` return `401` when unauthenticated.
- [ ] Verified CSRF token + `SameSite=Lax` + `HttpOnly` cookie checks block cross-origin/missing-CSRF admin mutations (`403`).
- [ ] Verified `npm run test:rules` (`eslint firestore.rules`) passes with 0 errors and latest rules are deployed to database `ai-studio-niazclothhousehe-2f3e4db8-6c1d-431a-acbf-143f22a9756b`.

## 3. Commerce, Stock & Financial Integrity
- [ ] Verified `POST /api/orders` computes subtotal, promotions, and shipping authoritatively on the server (ignoring client totals).
- [ ] Verified concurrent checkout attempts cannot oversell stock (`409 INSUFFICIENT_STOCK`).
- [ ] Verified `GET /api/orders/track/:id` rejects missing/mismatched phone verification (`400`/`403`) and strips customer street address/full phone/email from responses.
- [ ] Verified official store details match across UI, sitemap, CSV export, and legal footer: **Shop # 166-C, Paris Bazaar, Moti Bazar, Committee Chowk, Rawalpindi** | Phone / WhatsApp / EasyPaisa / JazzCash: **0334-6565636**.

## 4. Build, Automated Tests & SEO/PWA
- [ ] `bun run test` — all test suites passing (including `tests/hardening.verification.test.ts`).
- [ ] `bun run lint` (`tsc --noEmit`) — zero TypeScript errors.
- [ ] `bun run audit:deps` — no unresolved high/critical dependency advisories.
- [ ] `bun run build` — completes cleanly (`dist/sw.js` and `dist/manifest.json` generated).
- [ ] `bun run verify:release` — passes all dist, header, health, and server pricing checks.
- [ ] `GET /robots.txt` permits crawling and references `Sitemap: <APP_URL>/sitemap.xml` under `NODE_ENV=production`.
- [ ] `GET /firebase-messaging-sw.js` serves `application/javascript` with `Service-Worker-Allowed: /firebase-cloud-messaging-push-scope`.
- [ ] `GET /api/catalog/whatsapp.csv` downloads valid UTF-8 CSV with active product URLs pointing to `APP_URL`.

## 5. Backups & Operations
- [ ] Persistent storage volume covers `server/data/` (`nch-database.json` + `backups/`) and `public/images/`.
- [ ] `POST /api/admin/backups/create` tested from `/admin` Settings/Overview or API.
- [ ] Off-host backup schedule confirmed (see `BACKUP_AND_RECOVERY.md`).
