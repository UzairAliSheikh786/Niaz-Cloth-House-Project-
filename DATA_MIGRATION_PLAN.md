# Niaz Cloth House — Data Consistency & Migration Plan

**Document Version**: 1.0  
**Target Environment**: Cloud Firestore (`ai-studio-niazclothhousehe-2f3e4db8-6c1d-431a-acbf-143f22a9756b`)  
**Scope**: Product Pricing Architecture, Immutable Order Snapshots, Store Settings

---

## 1. Principles of Non-Destructive Data Preservation
1. **Never delete or overwrite existing products**: All initial product records (`nch-001` through `nch-024` and any user-created items) must retain their existing IDs, cuts, images, and descriptions.
2. **Backward-Compatible Schema Extensions**: Any new fields (such as `cuttingCharge`, `promotionId`, `serverPriceHash`) are added as optional properties with deterministic fallback defaults.
3. **Immutable Historical Orders**: Changes to current product prices must never alter past order records or reporting. Each order stores an immutable price snapshot at the moment of checkout.

---

## 2. Schema Enhancements

### A. Product Pricing Model
```typescript
export interface ProductPricing {
  sellingPrice: number;            // Current active selling price in PKR (authoritative)
  originalPrice?: number;         // Original MSRP, displayed only if an active promotion exists
  cuttingCharge?: number;         // Special cutting fee for custom lengths (default: 0)
  discountPercentage?: number;    // Computed strictly from active store promotions
  promotionId?: string;           // ID of the store promotion currently applied
}
```

### B. Immutable Order Item Snapshot
```typescript
export interface OrderItemSnapshot {
  productId: string;
  productTitle: string;
  fabric: string;
  unitPrice: number;              // Price at time of order creation
  quantity: number;
  selectedColor?: string;
  selectedDesign?: string;
  designAdditionalPrice: number;  // Surcharge at time of order creation
  itemSubtotal: number;           // (unitPrice + designAdditionalPrice) * quantity
}
```

### C. Store Settings Document (`/storeSettings/config`)
Stores the administrator-controlled pricing and operational parameters:
```typescript
export interface StoreSettingsDocument {
  storeName: string;              // "Niaz Cloth House"
  tagline: string;                // "Dress to Impress"
  foundedYear: number;            // 1970
  phone: string;                  // "0334-6565636"
  whatsapp: string;               // "0334-6565636"
  address: string;                // "Paris Bazaar, Rawalpindi, Pakistan"
  businessHours: string;          // "Monday - Sunday, 10:00 AM - 9:00 PM PKT"
  shippingFee: number;            // 250 PKR
  freeShippingThreshold: number;  // 5000 PKR
  promotions: Array<{
    id: string;
    title: string;
    discountPercent: number;
    startDate: string;
    endDate: string;
    active: boolean;
  }>;
}
```

---

## 3. Migration & Rollback Procedures

### Step 1: Pre-Migration Backup Snapshot
Before applying schema updates:
- An automated backup snapshot of all active collections is exported via the `/api/admin/backups/create` endpoint.
- File saved with timestamp: `nch-backup-[timestamp].json`.

### Step 2: In-Memory / Client Sync Compatibility
- Frontend `ShopContext` gracefully checks for both flat `price` and nested `pricing.sellingPrice`.
- If `pricing` object is absent, `price` is used seamlessly.

### Step 3: Rollback Plan
- If any migration step fails, the system reverts to legacy field reads (`product.price`, `order.total`).
- No destructive dropping of fields or documents.

---

## 4. Planned PostgreSQL Migration Schema (`PersistentStoreContract` v3)

The authoritative server store (`server/store/persistentStore.ts`) defines the `PersistentStoreContract` interface so production can migrate from local JSON (`server/data/nch-database.json`, version `3`) to managed PostgreSQL (e.g., Cloud SQL) without rewriting domain services.

> **Important**: No PostgreSQL client packages (`pg`, `drizzle-orm`) are installed and no paid database is provisioned in this workspace. Provisioning requires explicit owner approval.

| Table Name | Maps From `StoreDatabaseState` | Primary Key / Notes |
| :--- | :--- | :--- |
| `products` | `products` | `id TEXT PRIMARY KEY`, pricing/stock columns, `archived BOOLEAN`, `payload JSONB` |
| `orders` | `orders` | `id TEXT PRIMARY KEY`, `status`, `payment_status`, `total_pkr`, `paid_amount_pkr`, `created_at`, `payload JSONB` |
| `payment_transactions` | `orders[].paymentTransactions` & `paymentTransactions` | `id TEXT PRIMARY KEY`, `order_id REFERENCES orders`, `merchant_txn_ref UNIQUE`, `normalized_external_tid UNIQUE`, `status` |
| `refunds` | `refunds` | `id TEXT PRIMARY KEY`, `order_id REFERENCES orders`, `manual_confirm_ref UNIQUE`, `amount_pkr`, `status` |
| `stock_movements` | `stockMovements` | `id TEXT PRIMARY KEY`, `product_id REFERENCES products`, `order_id`, `type`, `quantity_delta`, `created_at` |
| `suppliers` | `suppliers` | `id TEXT PRIMARY KEY`, `status`, `payload JSONB` |
| `purchase_orders` | `purchaseOrders` | `id TEXT PRIMARY KEY`, `supplier_id REFERENCES suppliers`, `status`, `payload JSONB` |
| `reviews` | `reviews` | `id TEXT PRIMARY KEY`, `product_id REFERENCES products`, `verified BOOLEAN`, `rating`, `created_at` |
| `store_settings` | `storeSettings` | `id INT PRIMARY KEY DEFAULT 1`, `payload JSONB`, `updated_at` |
| `idempotency_records` | `idempotencyRecords` | `key TEXT PRIMARY KEY`, `order_id`, `created_at` (30-day retention) |
| `refund_idempotency_records` | `refundIdempotencyRecords` | `key TEXT PRIMARY KEY`, `refund_id`, `order_id`, `created_at` (30-day retention) |
| `sms_logs` | `smsLogs` | `id TEXT PRIMARY KEY`, `order_id`, `dedupe_key`, `status`, `created_at` |
| `confirmed_sms_dedupe_keys` | `confirmedSmsDedupeKeys` | `dedupe_key TEXT PRIMARY KEY`, `created_at` (never evicted by `sms_logs` cap) |
| `callback_replay_nonces` | `callbackReplayNonces` | `nonce_hash TEXT PRIMARY KEY`, `expires_at TIMESTAMPTZ` |
| `revoked_admin_jtis` | `revokedAdminJtis` | `jti TEXT PRIMARY KEY`, `expires_at TIMESTAMPTZ` |
| `whatsapp_sync_logs` | `whatsappSyncLogs` | `id TEXT PRIMARY KEY`, `timestamp`, `item_count`, `status` |
| `backups_meta` | `backups` | `id TEXT PRIMARY KEY`, `file_name`, `timestamp`, `record_counts JSONB` |
| `admin_account` | `adminAccount` | `username TEXT PRIMARY KEY`, `password_hash`, `session_version`, `mfa_enabled`, `mfa_secret_encrypted` |
| `env_admin_security_state` | `envAdminSecurityState` | `username TEXT PRIMARY KEY`, `session_version`, `mfa_enabled`, `mfa_secret_encrypted`, `mfa_last_used_step`, `mfa_recovery_code_hashes JSONB`, `updated_at` |

### Cutover & Rollback Steps
1. Create a verified snapshot via `POST /api/admin/backups/create` (written atomically with `fsync` + `0o600` permissions).
2. Run a one-shot idempotent importer inserting each collection inside a single PostgreSQL transaction, verifying row counts match `recordCounts` and `SUM(orders.total_pkr)` matches the snapshot.
3. Wrap stock deduction, TID uniqueness, MFA single-use verification, and callback replay insertion in SQL transactions (`SELECT ... FOR UPDATE` / `UNIQUE` constraints).
4. Keep the pre-cutover JSON snapshot untouched for rollback until multi-day production verification completes.

