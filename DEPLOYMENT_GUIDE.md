# Niaz Cloth House — Production Deployment Guide

This guide covers building, configuring, and running **Niaz Cloth House** (`node server.ts` + Vite SPA + Firebase Firestore/FCM) in staging and production environments.

---

## 1. Prerequisites

- **Node.js**: v22.x (uses native TypeScript stripping for `node server.ts` per `"start": "node server.ts"` in `package.json`).
- **npm**: v10+
- **Firebase Project**: `master-starlight-tv4kj` (named Firestore database `ai-studio-niazclothhousehe-2f3e4db8-6c1d-431a-acbf-143f22a9756b` configured in `firebase-applet-config.json`).

---

## 2. Environment Variables (`.env` / Platform Secrets)

Reference `.env.example` for all supported variables. Never commit `.env` or secret values to version control.

| Variable | Required in Production | Purpose |
| :--- | :--- | :--- |
| `NODE_ENV` | **Yes** (`production`) | Enables static `dist/` serving, immutable asset caching, production `robots.txt` indexing, and strict environment readiness validation. |
| `PORT` | Recommended (`8080` default in prod, `3000` in dev) | HTTP bind port for Express server (`server.ts`). |
| `APP_URL` | **Yes** | Canonical origin URL (e.g., `https://niazclothhouse.com`) used for `sitemap.xml`, `robots.txt`, and Meta Commerce `/api/catalog/whatsapp.csv` product links. |
| `ADMIN_SESSION_SECRET` | **Yes** (32+ random chars) | Signs HMAC-SHA256 `HttpOnly` admin session cookies and order tracking tokens across restarts (`runEnvironmentValidation()` flags `FAILED` in production if missing/weak). |
| `ADMIN_MFA_ENCRYPTION_KEY` | **Yes** (32+ random chars) | Dedicated AES-256-GCM key for encrypting admin TOTP MFA secrets at rest. **Never falls back** to `ADMIN_SESSION_SECRET`; `runEnvironmentValidation()` returns `FAILED` in production if missing or weak. |
| `ADMIN_USERNAME` | Optional (Env bootstrap) | Optional environment-supplied administrator username. Env-configured admins keep password verification locked to host secrets while supporting persistent `sessionVersion` and TOTP MFA via `envAdminSecurityState`. |
| `ADMIN_PASSWORD` | Optional (Env bootstrap) | Optional initial administrator password override. |
| `GEMINI_API_KEY` | Recommended | Required for `/api/gemini/chat`, `/api/gemini/maps-grounding`, `/api/gemini/search-grounding`, and `/api/ai/recommend`. Without it, endpoints honestly return `503`. |
| `EASYPAISA_*` / `JAZZCASH_*` / `SMS_*` | Optional (Keep disabled until approved) | Keep automated wallet/SMS gateways disabled or in `sandbox` until live merchant credentials and official specs are approved. |
| `VITE_FIREBASE_VAPID_KEY` | Optional (FCM Web Push) | Public VAPID key from Firebase Console (`Cloud Messaging`) passed at build time (`vite build`) for Web Push token registration. |
| `DISABLE_HMR` | AI Studio / Container Preview | Set `true` in non-HMR container previews so `vite.config.ts` and `server.ts` suppress WebSocket HMR connections. |

Generate strong secrets safely:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

---

## 3. Build & Pre-Deploy Verification

Run these commands cleanly before every release:

```bash
bun install --frozen-lockfile
bun run test
bun run test:rules
bun run audit:deps
bun run lint
bun run build
bun run verify:release
```

- `npm run build` outputs the production client bundle and PWA files (`dist/index.html`, `dist/manifest.json`, `dist/sw.js`, `dist/assets/*`).
- Deploy Firestore rules whenever `firestore.rules` changes (via Firebase CLI or AI Studio `deploy_firebase`).

---

## 4. Starting the Production Server

```bash
NODE_ENV=production PORT=8080 npm start
```

(`npm start` executes `node server.ts`.)

Verify server readiness after startup:

```bash
curl -s http://localhost:8080/api/health
```

- Confirm `"status": "online"` and `"readiness": "HEALTHY"` (or `"DEGRADED"` only if optional keys like `GEMINI_API_KEY` are intentionally omitted).
- Confirm `GET /robots.txt` serves `Allow: /` and `Sitemap:` when `NODE_ENV=production`.
- Confirm `GET /sitemap.xml` includes active catalog `/product/<slug>` URLs matching `APP_URL`.

---

## 5. Reverse Proxy & Persistent Disk Notes

1. **Reverse Proxy**: Terminate TLS at Cloud Run, Nginx, or Cloudflare (`trust proxy` is set to `1` in `server/app.ts` so `req.protocol` and client IPs for rate limiting resolve accurately via `X-Forwarded-*` headers).
2. **Persistent Data Volume**: Server state (`server/data/nch-database.json`), automated backups (`server/data/backups/`), and uploaded admin swatches (`public/images/`) reside on local filesystem paths. Mount a persistent disk volume or migrate `PersistentStore` to a shared database before scaling beyond 1 server replica (see `RISKS_AND_LIMITATIONS.md`).
3. **Google Maps Platform Key**: Check `src/components/InteractiveStoreMapModal.tsx` / `LocationPage.tsx` and confirm referrer restrictions on Google Cloud Console allow only your production domains plus localhost/preview URLs.

---

## 6. Automated CI/CD & Installed PWA Synchronization

Every push to `main` runs `.github/workflows/ci-cd-production.yml`:

1. **Pre-Deploy Safety Gate (`validate`)**: Runs `npm ci`, `npm run lint`, `npm test`, `npm run test:rules`, `npm run build`, and `npm run verify:release` (`scripts/verify-deployment.ts --local`). Broken builds are blocked before touching production.
2. **Cloud Run Deployment & Auto-Rollback (`deploy-cloud-run`)**: Builds and pushes the production container (`Dockerfile`), deploys a new Cloud Run revision, verifies the live domain (`--url`), and automatically routes traffic back to the previous healthy revision if live verification fails.
3. **Decoupled Firestore Rules (`deploy-firestore-rules`)**: Only runs when `firestore.rules` or `firestore.indexes.json` changes, ensuring frontend updates never touch customer database records.
4. **Installed PWA Synchronization (`src/utils/appUpdater.ts` + `src/components/PWAUpdatePrompt.tsx`)**:
   - `vite.config.ts` stamps each release (`dist/version.json`) and configures Workbox (`cleanupOutdatedCaches: true`, `NetworkFirst` for `/api/*`, `StaleWhileRevalidate` for product images).
   - `server.ts` serves `sw.js`, `manifest.json`, `version.json`, and `index.html` with `Cache-Control: no-cache, no-store, must-revalidate` so existing installed PWAs always detect new releases on launch, tab focus, or reconnect.
   - Updates apply automatically on cold launch when safe, or display a non-intrusive **New Collection Update Ready** banner if the customer is in Checkout, Cart, Login, or Admin—preserving authentication, cart, wishlist, and IndexedDB data without uninstalling.

### Required One-Time GitHub Repository Setup

Because this repository requires external GitHub and Google Cloud credentials to execute cloud deployments:

1. Initialize and push to your authoritative GitHub repository (`main` branch).
2. Configure **GitHub Repository Variables**:
   - `GCP_PROJECT_ID` (your Google Cloud project ID)
   - `CLOUD_RUN_SERVICE` (your Cloud Run service name)
   - `GCP_REGION` (e.g., `asia-southeast1`)
   - `ARTIFACT_REPO` (Artifact Registry repository name, default `niaz-cloth-house`)
   - `APP_URL` (your canonical live domain, e.g., `https://niazclothhouse.com`)
3. Configure **GitHub Repository Secrets**:
   - `GCP_WORKLOAD_IDENTITY_PROVIDER` & `GCP_SERVICE_ACCOUNT` (OIDC authentication to GCP)
   - `VITE_FIREBASE_VAPID_KEY` (Web Push certificate key from Firebase Console)
   - `FIREBASE_TOKEN` (optional, for automatic `firestore.rules` sync on rule changes)
4. Ensure `ADMIN_SESSION_SECRET`, `ADMIN_MFA_ENCRYPTION_KEY`, and `GEMINI_API_KEY` exist in Google Cloud Secret Manager (referenced by `deploy-cloud-run`). Optional variable `FIREBASE_PROJECT_ID` overrides `GCP_PROJECT_ID` for Firestore rules deployment.

