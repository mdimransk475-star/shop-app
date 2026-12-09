# Village Parchi Firestore Security Specification

## 1. Data Invariants
1. **Authenticated & Verified Writes**: No unauthenticated or unverified user can create, update, or delete any document in `/shops`, `/shops/{shopId}/secrets`, `/shops/{shopId}/products`, or `/orders`.
2. **Shop Ownership**: A shop in `/shops/{shopId}` must bind `ownerUid == request.auth.uid` on creation and keep `ownerUid` and `createdAt` immutable on updates. Only the owning shopkeeper (or verified admin) can modify or delete the shop.
3. **Private Credential Isolation**: Shopkeeper PINs are stored exclusively in `/shops/{shopId}/secrets/pin` and can only be read or written by the owning shopkeeper (or verified admin). Public storefront reads never expose `pin`.
4. **Product Relational Integrity**: A product in `/shops/{shopId}/products/{productId}` can only be created, updated, or deleted by the owner of parent `/shops/{shopId}` (or verified admin), and `shopId` and `ownerUid` must match the parent shop and remain immutable.
5. **Order PII Isolation & Relational Consistency**: Orders in `/orders/{orderId}` contain customer PII (`customerPhone`, `customerLandmark`, `customerEmail`) and can only be read (`get`/`list`) by the placing customer (`customerUid == request.auth.uid`), the target shop owner (`shopOwnerUid == request.auth.uid`), or a verified admin. On creation, `customerUid == request.auth.uid`, the target shop must exist, and `shopOwnerUid` must match the parent shop's `ownerUid`.
6. **Strict Field Allowlists & Payload Bounds**: Every create and update enforces strict `hasAll`/`hasOnly`/`affectedKeys().hasOnly(...)` checks, type checks, string length bounds, ID regex (`^[a-zA-Z0-9_\-]+$`), bounded arrays (`items.size() <= 50`), and server-time timestamps (`request.time`).

## 2. The "Dirty Dozen" Attack Payloads (All Must Fail with PERMISSION_DENIED)
1. **Unauthenticated Shop Create**: Unauthenticated client attempts `setDoc(/shops/shop-1, ...)` -> DENIED.
2. **Owner Spoofing on Shop Create**: Signed-in user `alice` creates `/shops/shop-2` with `ownerUid: "bob"` -> DENIED.
3. **Ghost / Shadow Field on Shop Create**: Signed-in user creates `/shops/shop-3` with extra field `isAdminVerified: true` -> DENIED.
4. **Invalid WhatsApp Format**: Signed-in user creates `/shops/shop-4` with `whatsapp: "12345"` -> DENIED.
5. **Client Timestamp Forgery**: Signed-in user creates `/shops/shop-5` with a hardcoded past `createdAt` instead of `request.time` -> DENIED.
6. **Cross-Owner Shop Update**: User `bob` attempts to update `alice`'s shop `/shops/shop-1` -> DENIED.
7. **Immutable Owner Tampering**: User `alice` updates her own shop and tries to reassign `ownerUid` or `createdAt` -> DENIED.
8. **Unauthorized PIN Secret Read**: Customer `bob` attempts `getDoc(/shops/shop-1/secrets/pin)` -> DENIED.
9. **Unauthorized Product Injection**: User `bob` attempts to create a product inside `alice`'s shop `/shops/shop-1/products/p1` -> DENIED.
10. **Image Payload Exhaustion (Denial of Wallet)**: Shop owner attempts to write a 500KB `imageUrl` string (> 200,000 chars) on a product -> DENIED.
11. **Order Owner Spoofing / Orphaned Shop**: Customer `bob` creates an order targeting non-existent `shopId: "fake"` or sets `shopOwnerUid: "bob"` instead of `alice` -> DENIED.
12. **Unscoped Order List / PII Scraping**: Customer `bob` runs an unrestricted `collection('orders')` query without `where('customerUid', '==', bob)` or `where('shopOwnerUid', '==', bob)` -> DENIED.
