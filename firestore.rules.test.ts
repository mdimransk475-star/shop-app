/**
 * Payload-First Security Test Suite Specification for Village Parchi Firestore Rules.
 * Run against Firebase Local Emulator Suite (@firebase/rules-unit-testing) when testing rules locally.
 */
export interface DirtyDozenCase {
  id: number;
  name: string;
  actorUid: string | null;
  operation: 'create' | 'update' | 'get' | 'list' | 'delete';
  path: string;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_CASES: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Unauthenticated shop creation',
    actorUid: null,
    operation: 'create',
    path: 'shops/shop-unauth',
    payload: { name: 'Fake Shop' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Owner UID spoofing on shop creation',
    actorUid: 'alice',
    operation: 'create',
    path: 'shops/shop-spoof',
    payload: { id: 'shop-spoof', ownerUid: 'bob', whatsapp: '918391812861' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Ghost field injection on shop creation',
    actorUid: 'alice',
    operation: 'create',
    path: 'shops/shop-ghost',
    payload: { id: 'shop-ghost', ownerUid: 'alice', isAdminVerified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Invalid WhatsApp format on shop creation',
    actorUid: 'alice',
    operation: 'create',
    path: 'shops/shop-bad-wa',
    payload: { id: 'shop-bad-wa', ownerUid: 'alice', whatsapp: '12345' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Forged createdAt timestamp',
    actorUid: 'alice',
    operation: 'create',
    path: 'shops/shop-bad-time',
    payload: { id: 'shop-bad-time', ownerUid: 'alice', createdAt: '2020-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Cross-owner shop update',
    actorUid: 'bob',
    operation: 'update',
    path: 'shops/shop-alice',
    payload: { name: 'Hijacked Shop' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Immutable ownerUid mutation on update',
    actorUid: 'alice',
    operation: 'update',
    path: 'shops/shop-alice',
    payload: { ownerUid: 'bob' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Unauthorized read of shopkeeper PIN secret',
    actorUid: 'bob',
    operation: 'get',
    path: 'shops/shop-alice/secrets/pin',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Unauthorized product creation in another shop',
    actorUid: 'bob',
    operation: 'create',
    path: 'shops/shop-alice/products/prod-1',
    payload: { id: 'prod-1', shopId: 'shop-alice', ownerUid: 'bob', name: 'Item' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Oversized imageUrl payload (>200KB)',
    actorUid: 'alice',
    operation: 'create',
    path: 'shops/shop-alice/products/prod-huge',
    payload: { id: 'prod-huge', shopId: 'shop-alice', ownerUid: 'alice', imageUrl: 'x'.repeat(250000) },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Order referencing spoofed shopOwnerUid or missing shop',
    actorUid: 'bob',
    operation: 'create',
    path: 'orders/ord-1',
    payload: { orderId: 'VP-1', shopId: 'shop-alice', shopOwnerUid: 'bob', customerUid: 'bob' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Unscoped list query on orders collection',
    actorUid: 'bob',
    operation: 'list',
    path: 'orders',
    expected: 'PERMISSION_DENIED',
  },
];
