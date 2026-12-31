# Backup & Recovery Guide — Niaz Cloth House

This document describes how operational data, catalog state, orders, uploaded images, and Firestore records are persisted and recovered.

---

## 1. Data Persistence Topology

| Store / Asset | Path / Location | Source of Truth For |
| :--- | :--- | :--- |
| **Authoritative Server Store** | `server/data/nch-database.json` (schema v3) | Catalog products, stock quantities, `stockMovements` ledger (capped at 2000), suppliers, purchase orders, authoritative customer orders, `paymentTransactions`, `refunds`, `idempotencyRecords` / `refundIdempotencyRecords` (30-day retention), `smsLogs`, independent `confirmedSmsDedupeKeys`, `callbackReplayNonces`, `revokedAdminJtis`, `reviews`, `storeSettings`, `whatsappSyncLogs`, `adminAccount`, and `envAdminSecurityState`. |
| **Timestamped JSON Backups** | `server/data/backups/` | Atomic (`tmp` + `fsync` + `0o600` + `rename`) snapshots managed by `PersistentStore.createBackupSnapshot()` (`server/store/persistentStore.ts`), preserving full operational and security state (`adminAccount`, `envAdminSecurityState`, `smsLogs`, `confirmedSmsDedupeKeys`, `idempotencyRecords`, `refundIdempotencyRecords`, `callbackReplayNonces`, `revokedAdminJtis`). |
| **Uploaded Fabric Media** | `public/images/` | Optimized local fabric photography (`webp`, `avif`, `png`, `jpg`) + admin-uploaded swatch images via `POST /api/admin/upload-image`. |
| **Firebase Firestore** | Named DB: `ai-studio-niazclothhousehe-2f3e4db8-6c1d-431a-acbf-143f22a9756b` | User profiles (`/users/{uid}`), FCM subscriptions (`/notificationSubscriptions/{uid}`), push campaigns (`/pushCampaigns/{id}`), patron notifications (`/users/{uid}/notifications/{id}`), and synced patron orders/reviews. |
| **Browser Client Resilience** | IndexedDB (`cart`, `preferences`, `recentlyViewed`) + `localStorage` (`niaz_offline_order_queue_v1`) | Offline cart preservation and honest offline checkout queuing (replayed idempotently to `POST /api/orders` on reconnect). |

---

## 2. Creating Backups

### Automated & On-Demand API Snapshot
Signed-in administrators can trigger or list on-disk database snapshots:

- `GET /api/admin/backups` — lists persisted backup files and timestamps.
- `POST /api/admin/backups/create` — creates an immediate atomic `0o600` snapshot of `nch-database.json` (including all security/replay/MFA/idempotency collections) under `server/data/backups/`.

### Off-Host Volume Backup (Recommended Daily Cron / Cloud Snapshot)
Back up the following paths together cleanly while writes are quiescent or via filesystem snapshot:
1. `server/data/nch-database.json`
2. `server/data/backups/`
3. `public/images/`

Verify backup integrity with Node before archiving off-host:

```bash
node -e "JSON.parse(require('fs').readFileSync('server/data/nch-database.json', 'utf8')); console.log('JSON valid');"
```

---

## 3. Recovery Procedures

### A. Restoring Server Store from Snapshot
1. Stop the active `node server.ts` process cleanly so no concurrent `withMutation` write occurs.
2. Copy the current corrupted or stale `server/data/nch-database.json` aside (e.g., `cp server/data/nch-database.json server/data/nch-database.corrupt.bak`).
3. Inspect the target snapshot in `server/data/backups/` and validate JSON structure (`node -e "JSON.parse(...)"`).
4. Replace `server/data/nch-database.json` with the validated backup file.
5. Restart `NODE_ENV=production PORT=8080 npm start` and verify:
   - `GET /api/health` returns `"status": "online"` and expected `catalogCount`.
   - Admin login (`POST /api/admin/login`) succeeds and `GET /api/orders` + `GET /api/inventory/overview` show restored order IDs and stock levels.

### B. Admin Credential Lockout / Secret Rotation Recovery
- **Forgot Admin Password**: Set `ADMIN_USERNAME` and `ADMIN_PASSWORD` temporarily in environment configuration, restart the server, sign in to `/admin`, update credentials cleanly via password change, and remove plaintext env overrides if using the persisted `scrypt` store.
- **Session Secret Compromise**: Rotate `ADMIN_SESSION_SECRET` (new 32+ hex string) and restart `node server.ts`. All existing signed cookies immediately fail HMAC verification and require fresh authentication.

### C. Firestore Data Export
Enable scheduled managed exports on Firebase Project `master-starlight-tv4kj` for database `ai-studio-niazclothhousehe-2f3e4db8-6c1d-431a-acbf-143f22a9756b` via GCP Firestore scheduled backups to cover patron profiles, FCM tokens, and push campaigns.
