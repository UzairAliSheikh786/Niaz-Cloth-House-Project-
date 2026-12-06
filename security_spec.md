# Firestore Security Specification — Niaz Cloth House (FCM Push Integration)

## 1. Data Invariants
1. **Subscription Ownership & Token Isolation (`/notificationSubscriptions/{userId}`)**:
   - A `NotificationSubscription` document can only exist under a document ID matching an authenticated, email-verified user's `request.auth.uid`.
   - FCM registration tokens (`fcmToken`) and user interests are PII/device-identifiers: only the owning patron (`isOwner(userId)`) or a verified administrator (`isAdmin()`) may read, list, update, or delete them.
   - `uid` and `createdAt` are immutable after creation; timestamps (`createdAt`, `updatedAt`) MUST match `request.time`.
2. **Campaign Integrity (`/pushCampaigns/{campaignId}`)**:
   - Only verified administrators (`isAdmin()`) may create, update, or delete `pushCampaigns`.
   - Public/patron reads (`get`/`list`) are strictly gated to `resource.data.status == 'dispatched'` (or `isAdmin()`), preventing drafts or scheduled internal campaigns from leaking.
3. **Personalized Notification Isolation (`/users/{userId}/notifications/{notificationId}`)**:
   - Stored as a subcollection under `/users/{userId}` so ownership derives from `{userId}` and parent `/users/{userId}` existence (`exists(...)` on `create`).
   - Every notification MUST reference a valid, existing `/pushCampaigns/{campaignId}` document (preventing orphaned/spoofed notifications).
   - Patrons may read/list only their own notifications (`resource.data.userId == request.auth.uid`) and may ONLY update `read`, `deliveredVia`, and `updatedAt` (never tampering with `title`, `body`, `discountPercent`, `userId`, or `campaignId`).
   - Verified administrators (`isAdmin()`) may create personalized notifications for matched subscribers and manage records.

## 2. The "Dirty Dozen" Adversarial Payloads (Must All Return PERMISSION_DENIED)
1. **ID Poisoning**: Creating `/notificationSubscriptions/<1.5KB-junk-id>` -> rejected by `isValidId(userId)` (`<= 128` & `^[a-zA-Z0-9_\-]+$`).
2. **Identity Spoofing**: User A creates `/notificationSubscriptions/UserB` with `uid: "UserB"` -> rejected by `isOwner(userId)`.
3. **UID Mismatch**: User A creates `/notificationSubscriptions/UserA` with `uid: "UserB"` -> rejected by `data.uid == userId`.
4. **Shadow / Ghost Field Injection**: Patron sends `{ ..., isAdminBypass: true }` on create or update -> rejected by `keys().hasOnly(...)` and `affectedKeys().hasOnly(...)`.
5. **Unbounded Array / DoW Attack**: Patron sends `preferredFabrics` with 500 strings or a 10KB string -> rejected by `.size() <= 12` and length bounds.
6. **Timestamp Forgery**: Client passes `createdAt: "2020-01-01T00:00:00Z"` or stale client `Timestamp` -> rejected by `createdAt == request.time` & `updatedAt == request.time`.
7. **Unverified Email Spoof**: User with `email: "uzairaliuzairali640@gmail.com"` and `email_verified: false` tries to create a `pushCampaigns` doc -> rejected by `email_verified == true` inside `isAdmin()` and `isVerifiedUser()`.
8. **Blanket Token Harvesting**: Non-admin patron attempts `list` on `/notificationSubscriptions` without `where('uid', '==', auth.uid)` -> rejected by `allow list: if isAdmin() || (isSignedIn() && resource.data.uid == request.auth.uid)`.
9. **Unauthorized Campaign Creation**: Regular signed-in shopper tries to create `/pushCampaigns/fake-sale` -> rejected by `isAdmin()`.
10. **Orphaned Notification Injection**: Creating `/users/{uid}/notifications/n1` with non-existent `campaignId: "nonexistent"` -> rejected by `exists(/databases/$(database)/documents/pushCampaigns/$(incoming().campaignId))`.
11. **Notification Tampering**: Patron tries to update `discountPercent: 99` or `title: "Free Bosski"` on their own `/users/{uid}/notifications/{id}` -> rejected by `affectedKeys().hasOnly(['read', 'deliveredVia', 'updatedAt'])`.
12. **Cross-User Notification Read**: User A reads `/users/UserB/notifications/n1` -> rejected by `isOwner(userId)` and `resource.data.userId == request.auth.uid`.
