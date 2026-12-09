# Village Parchi Firestore & Storage Security Specification

## 1. Data Invariants
1. **Authenticated & Verified Writes**: No unauthenticated or unverified user can create, update, or delete any document in `/shops`, `/shops/{shopId}/secrets`, `/shops/{shopId}/products`, `/orders`, `/users`, `/categories`, or `/admins`, nor upload/delete files in Firebase Storage.
2. **Shop Ownership & Moderation**: A shop in `/shops/{shopId}` must bind `ownerUid == request.auth.uid` on creation, cannot self-assign `isFeatured: true` or override `approvalStatus`, and keeps `ownerUid` and `createdAt` immutable on updates. Only the owning shopkeeper can edit shop details/open status, and only a verified admin can set `isFeatured` or `approvalStatus`.
3. **Private Credential Isolation**: Shopkeeper PINs are stored exclusively in `/shops/{shopId}/secrets/pin` and can only be read or written by the owning shopkeeper (or verified admin). Public storefront reads never expose `pin`.
4. **Product & Shop Photo Integrity & Bounds**: A product in `/shops/{shopId}/products/{productId}` can only be created, updated, or deleted by the owner of parent `/shops/{shopId}` (or verified admin). Both legacy `imageUrl` and the `images` array (bounded `<= 8` items with validated `id`/`url` keys) as well as shop storefront `photoUrl`/`bannerUrl`/`photoStoragePath` fields are bounded (`<= 200KB` URL, `<= 300` chars path) against oversized/poisoned payloads. Storage uploads under `/shops/{ownerUid}/{shopId}/{fileName}` and `/products/{ownerUid}/{shopId}/{productId}/{fileName}` require verified owner/admin auth and valid image MIME types `<= 5 MB`.
5. **Order PII Isolation & Status Updates**: Orders in `/orders/{orderId}` can only be read (`get`/`list`) by the placing customer (`customerUid`), the target shop owner (`shopOwnerUid`), or a verified admin. On creation, `customerUid == request.auth.uid`, initial `status` is `'placed'`, and `shopOwnerUid` matches the parent shop. Only the shop owner or admin can update `status`.
6. **User Profiles & Admin Registry**: `/users/{userId}` can only be read by self or admin; self-writes cannot set `role: 'admin'` or `isBlocked: false` once suspended. Only verified admins can read/write `/admins/{adminId}` and `/categories/{categoryId}`.
7. **Primary Super Admin Homepage Control**: `/site_config/homepage_published` is publicly readable (`get`) while `/site_config/homepage_draft` is readable only by the Primary Super Admin (`mdimransk475@gmail.com`). Writes to `/site_config/*` and Storage `/homepage/*` are strictly restricted to the verified Primary Super Admin—shopkeepers, customers, and secondary admins cannot publish or alter global homepage settings.

## 2. The "Dirty Dozen" Attack Payloads (All Must Fail with PERMISSION_DENIED)
1. **Unauthenticated Shop Create**: Unauthenticated client attempts `setDoc(/shops/shop-1, ...)` -> DENIED.
2. **Owner Spoofing on Shop Create**: Signed-in user `alice` creates `/shops/shop-2` with `ownerUid: "bob"` -> DENIED.
3. **Self-Feature / Approval Bypass on Shop Create**: Signed-in user creates `/shops/shop-3` with `isFeatured: true` -> DENIED.
4. **Invalid WhatsApp Format**: Signed-in user creates `/shops/shop-4` with `whatsapp: "12345"` -> DENIED.
5. **Client Timestamp Forgery**: Signed-in user creates `/shops/shop-5` with a hardcoded past `createdAt` instead of `request.time` -> DENIED.
6. **Cross-Owner Shop Update**: User `bob` attempts to update `alice`'s shop `/shops/shop-1` -> DENIED.
7. **Shopkeeper Self-Approval Update**: User `alice` tries to change `approvalStatus` or `isFeatured` on her own shop -> DENIED.
8. **Unauthorized PIN Secret Read**: Customer `bob` attempts `getDoc(/shops/shop-1/secrets/pin)` -> DENIED.
9. **Unauthorized Product Injection**: User `bob` attempts to create a product inside `alice`'s shop `/shops/shop-1/products/p1` -> DENIED.
10. **Oversized Product Images Array**: Shop owner attempts to write > 8 images or > 200KB string in `images` -> DENIED.
11. **Customer Order Status Forgery**: Customer `bob` tries to update `/orders/ord-1` `status` to `'delivered'` -> DENIED.
12. **User Role Privilege Escalation**: Regular user `bob` attempts to write `role: 'admin'` in `/users/bob` or create `/admins/bob` -> DENIED.
