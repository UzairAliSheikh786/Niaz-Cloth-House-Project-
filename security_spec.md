# Firestore Security Specification — Niaz Cloth House

## 1. Core Data Invariants
1. **Global Safety Net**: Every unspecified path denies read and write (`match /{document=**} { allow read, write: if false; }`).
2. **Patron Profile & RBAC Integrity (`/users/{userId}`)**:
   - Only the owning patron (`isOwner(userId)`) or a verified administrator (`isAdmin()`) may `get` or `list` user documents.
   - Non-admin patrons can NEVER create a profile with elevated `role` (`'Super Administrator'` or `'Store Administrator'`) and can NEVER modify `uid`, `email`, or `role` on update.
3. **Order Ownership & Anti-Tampering (`/orders/{orderId}`)**:
   - Unauthenticated anonymous order creation in Firestore is disallowed (all guest & checkout orders route through server-authoritative `POST /api/orders`); signed-in users mirroring their own order record MUST enforce `userId == request.auth.uid`, `status == 'Pending'`, allowlisted fields (`keys().hasOnly(...)`), and may NEVER set `paymentDetails.paymentStatus == 'Paid'` or update/delete existing orders.
   - `get` and `list` on `/orders/{orderId}` strictly enforce `isAdmin() || (isSignedIn() && resource.data.userId == request.auth.uid)`.
4. **Catalog & Settings Immutability (`/products`, `/productSummaries`, `/storeSettings`)**:
   - Public `read` allowed for storefront browsing; all writes strictly require `isAdmin()`.
5. **Reviews & Consultations (`/reviews`, `/consultations`, `/videoGenerations`)**:
   - Reviews validate exact allowlisted keys, rating range `1..5`, string length bounds, and prevent non-admin callers from self-marking `verified: true`!
   - Consultations strictly enforce `userId == request.auth.uid` on read, list, and create.
6. **FCM Personalization (`/notificationSubscriptions`, `/pushCampaigns`, `/users/{uid}/notifications`)**:
   - Preserves strict Master Gate, `exists(...)` campaign check, `request.time` timestamp integrity, `isValidId(...)`, and field-level update allowlists.

## 2. The "Dirty Dozen" Adversarial Payloads (Must All Return PERMISSION_DENIED)
1. **ID Poisoning**: Creating `/orders/<1KB-junk-id>` or `/notificationSubscriptions/<junk-id>` -> rejected by `isValidId()`.
2. **Identity Spoofing (Profile)**: User A reads or overwrites `/users/UserB` -> rejected by `isOwner(userId)`.
3. **Self-Role Escalation**: Regular user writes `{ role: 'Super Administrator' }` into `/users/{ownUid}` -> rejected by role immutability & allowlist gate.
4. **Forged Client Payment Status / Total**: Customer creates `/orders/{id}` with `status: 'Delivered'` or `paymentDetails: { paymentStatus: 'Paid' }` or mismatched `userId` -> rejected by `isValidClientOrderCreate()`.
5. **Anonymous Order Tracking / Enumeration**: Unauthenticated or non-owner attempts `get` or `list` on `/orders` -> rejected.
6. **Shadow / Ghost Field Injection**: Patron sends `{ ..., isAdminBypass: true }` or `{ ..., verified: true }` to `/reviews` or `/notificationSubscriptions` -> rejected by `keys().hasOnly(...)` / `verified == false`.
7. **Unbounded Array / Denial-of-Wallet**: Sending `items` > 50 or `preferredFabrics` > 12 strings -> rejected by list `.size()` caps.
8. **Timestamp Forgery**: Client passes stale `createdAt` on `/notificationSubscriptions` or `/pushCampaigns` -> rejected by `createdAt == request.time`.
9. **Unverified Admin Email Spoof**: Account with admin email string and `email_verified: false` tries to write `/products` or `/pushCampaigns` -> rejected by `request.auth.token.email_verified == true`.
10. **Blanket Collection Scraping**: Non-admin user calls `list` on `/users` or `/consultations` without ownership filter -> rejected by `resource.data.uid == request.auth.uid` / `resource.data.userId == request.auth.uid`.
11. **Orphaned Notification Injection**: Creating `/users/{uid}/notifications/n1` referencing non-existent `campaignId` -> rejected by `exists(/databases/.../pushCampaigns/...)`.
12. **Customer Modification of Existing Order**: Customer calls `update` or `delete` on their own `/orders/{orderId}` to change `total` or `status` -> rejected by `allow update, delete: if isAdmin()`.
