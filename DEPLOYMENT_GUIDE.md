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
| `ADMIN_SESSION_SECRET` | **Yes** (32+ random chars) | Signs HMAC-SHA256 `HttpOnly` admin session cookies across restarts (`runEnvironmentValidation()` flags `FAILED` in production if shorter than 16 chars). |
| `ADMIN_USERNAME` | Optional (Env bootstrap) | Optional environment-supplied administrator username. If omitted with `ADMIN_PASSWORD`, first-run `POST /api/admin/setup` allows claiming the admin account once. |
| `ADMIN_PASSWORD` | Optional (Env bootstrap) | Optional initial administrator password override. |
| `GEMINI_API_KEY` | Recommended | Required for `/api/gemini/chat`, `/api/gemini/maps-grounding`, `/api/gemini/search-grounding`, and `/api/ai/recommend`. Without it, endpoints honestly return `503`. |
| `PAYFAST_MERCHANT_ID` & `PAYMENT_WEBHOOK_SECRET` | Optional (Card gateway) | Both must be configured to enable `Online Payment Gateway (Debit/Credit Card)` orders and HMAC-SHA256 verification on `/api/payments/webhook/:provider`. |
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
npm ci
npm test
npm run test:rules
npm run lint
npm run build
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
