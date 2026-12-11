import { User } from 'firebase/auth';
import {
  collection,
  collectionGroup,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  increment,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  Unsubscribe,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  DEFAULT_AREAS,
  DEFAULT_DISTRICTS,
  EMAILJS_CONFIG,
} from '../config/appConfig';
import {
  APP_ADMIN_EMAIL,
  auth,
  checkIsAdminUser,
  db,
  handleFirestoreError,
  OperationType,
} from '../firebase';
import {
  AppUserProfile,
  HomepageConfig,
  MarketplaceCategory,
  OrderChannel,
  OrderGroupRecord,
  OrderGroupSubOrderSummary,
  OrderMode,
  OrderRecord,
  OrderStatus,
  OwnershipTransfer,
  ProductItem,
  ServiceArea,
  ServiceDistrict,
  Shop,
  ShopApprovalStatus,
  ShopCategory,
  UserRole,
  UserSelectedLocation,
} from '../types/parchi';
import {
  generateUniqueOrderId,
  getProductImages,
  isEmailJsConfigured,
  syncProductImageFields,
} from '../utils/helpers';
import { normalizeHomepageConfig } from '../utils/homepageConfig';
import {
  createHashedOtpRecord,
  createHashedPinRecord,
  generateNumericOtp,
  maskEmailAddress,
  verifyOtpAgainstHashRecord,
  verifyPinAgainstHashRecord,
} from '../utils/pinCrypto';

const MAX_IMAGE_LEN = 200000;
const VALID_CATEGORIES: ShopCategory[] = [
  'Kirana',
  'Vegetables',
  'Dairy',
  'Medicine',
];
const VALID_ORDER_STATUSES: OrderStatus[] = [
  'placed',
  'confirmed',
  'preparing',
  'out_for_delivery',
  'delivered',
  'cancelled',
];

export function sanitizeId(raw: string, fallback = 'id'): string {
  const cleaned = String(raw || '')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 128);
  return cleaned || fallback;
}

function normalizeCategory(raw: unknown): ShopCategory {
  return VALID_CATEGORIES.includes(raw as ShopCategory)
    ? (raw as ShopCategory)
    : 'Kirana';
}

function normalizeApprovalStatus(raw: unknown): ShopApprovalStatus {
  if (raw === 'pending' || raw === 'rejected' || raw === 'approved') {
    return raw;
  }
  return 'approved';
}

function normalizeOrderStatus(raw: unknown): OrderStatus {
  return VALID_ORDER_STATUSES.includes(raw as OrderStatus)
    ? (raw as OrderStatus)
    : 'placed';
}

function timestampToIso(val: unknown): string {
  if (!val) return '';
  if (val instanceof Timestamp) {
    return val.toDate().toISOString();
  }
  if (typeof val === 'string') return val;
  if (
    typeof val === 'object' &&
    'toDate' in val &&
    typeof (val as { toDate: () => Date }).toDate === 'function'
  ) {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  return '';
}

function mapDocToProduct(
  docId: string,
  fallbackShopId: string,
  data: Record<string, unknown>
): ProductItem {
  const base: ProductItem = {
    id: String(data.id || docId),
    shopId: String(data.shopId || fallbackShopId),
    ownerUid: String(data.ownerUid || ''),
    name: String(data.name || ''),
    unit: String(data.unit || ''),
    price: Number(data.price || 0),
    mrp: typeof data.mrp === 'number' && data.mrp > 0 ? data.mrp : undefined,
    brand: data.brand ? String(data.brand) : undefined,
    description: data.description ? String(data.description) : undefined,
    category: data.category ? String(data.category) : undefined,
    imageUrl: data.imageUrl ? String(data.imageUrl) : '',
    primaryImageUrl: data.primaryImageUrl
      ? String(data.primaryImageUrl)
      : undefined,
    images: Array.isArray(data.images) ? (data.images as ProductItem['images']) : undefined,
    isPopular: Boolean(data.isPopular),
    isSpecialOffer: Boolean(data.isSpecialOffer),
    offerLabel: data.offerLabel ? String(data.offerLabel) : undefined,
    inStock: data.inStock !== false,
    createdAt: timestampToIso(data.createdAt),
    updatedAt: timestampToIso(data.updatedAt),
  };

  const resolvedImages = getProductImages(base);
  const primaryUrl = resolvedImages[0]?.url || base.imageUrl || '';
  return {
    ...base,
    imageUrl: primaryUrl,
    primaryImageUrl: primaryUrl,
    images: resolvedImages,
  };
}

function mapDocToOrder(docId: string, data: Record<string, unknown>): OrderRecord {
  return {
    orderId: String(data.orderId || docId),
    ...(data.parentOrderId ? { parentOrderId: String(data.parentOrderId) } : {}),
    timestamp: String(data.timestamp || ''),
    channel: (data.channel as OrderRecord['channel']) || 'whatsapp',
    shopId: String(data.shopId || ''),
    shopName: String(data.shopName || ''),
    shopOwnerUid: String(data.shopOwnerUid || ''),
    customerUid: String(data.customerUid || ''),
    customerName: String(data.customerName || ''),
    customerPhone: String(data.customerPhone || ''),
    customerLandmark: String(data.customerLandmark || ''),
    customerEmail: String(data.customerEmail || ''),
    items: Array.isArray(data.items)
      ? (data.items as OrderRecord['items'])
      : [],
    customParchi: String(data.customParchi || ''),
    discountTotal:
      typeof data.discountTotal === 'number' ? data.discountTotal : 0,
    appliedOfferIds: Array.isArray(data.appliedOfferIds)
      ? (data.appliedOfferIds as string[])
      : [],
    total: Number(data.total || 0),
    totalDisplay: String(data.totalDisplay || ''),
    fullSlip: String(data.fullSlip || ''),
    status: normalizeOrderStatus(data.status),
    cancelledBy:
      data.cancelledBy === 'customer' ||
      data.cancelledBy === 'shopkeeper' ||
      data.cancelledBy === 'admin'
        ? data.cancelledBy
        : '',
    cancellationReason: String(data.cancellationReason || ''),
    statusUpdatedAt: String(
      data.statusUpdatedAt || timestampToIso(data.updatedAt) || data.timestamp || ''
    ),
    syncedToFirestore: true,
  };
}

function buildShopPayload(shop: Shop, ownerUid: string, itemCount: number) {
  const districtId = sanitizeId(shop.districtId || '', '');
  const areaId = sanitizeId(shop.areaId || '', '');
  const optionalGeo: Record<string, unknown> = {};
  if (typeof shop.lat === 'number' && Number.isFinite(shop.lat) && shop.lat >= -90 && shop.lat <= 90) {
    optionalGeo.lat = shop.lat;
  }
  if (typeof shop.lng === 'number' && Number.isFinite(shop.lng) && shop.lng >= -180 && shop.lng <= 180) {
    optionalGeo.lng = shop.lng;
  }
  const resolvedOwnerEmail = String(
    shop.ownerEmail ||
      (auth.currentUser?.uid === ownerUid ? auth.currentUser.email || '' : '')
  )
    .trim()
    .toLowerCase()
    .slice(0, 160);
  return {
    id: sanitizeId(shop.id, 'shop'),
    name: String(shop.name || '').trim().slice(0, 120) || 'Village Shop',
    category: normalizeCategory(shop.category),
    distanceMeters: Math.max(
      1,
      Math.min(5000, Math.round(Number(shop.distanceMeters) || 300))
    ),
    ...(districtId ? { districtId } : {}),
    ...(shop.districtName
      ? { districtName: String(shop.districtName).trim().slice(0, 80) }
      : {}),
    ...(shop.blockName !== undefined
      ? { blockName: String(shop.blockName || '').trim().slice(0, 80) }
      : {}),
    ...(areaId ? { areaId } : {}),
    ...(shop.areaName
      ? { areaName: String(shop.areaName).trim().slice(0, 80) }
      : {}),
    ...(shop.villageName !== undefined
      ? { villageName: String(shop.villageName || '').trim().slice(0, 80) }
      : {}),
    ...optionalGeo,
    landmark: String(shop.landmark || '').trim().slice(0, 160),
    deliveryInfo: String(shop.deliveryInfo || '').trim().slice(0, 120),
    whatsapp: String(shop.whatsapp || '').replace(/\D/g, '').slice(0, 12),
    email: String(shop.email || '').trim().slice(0, 120),
    ownerUid,
    ...(resolvedOwnerEmail ? { ownerEmail: resolvedOwnerEmail } : {}),
    createdByUid: sanitizeId(shop.createdByUid || ownerUid, ownerUid),
    itemCount: Math.max(0, Math.min(5000, Math.round(itemCount))),
    isOpen: shop.isOpen !== false,
    isFeatured: Boolean(shop.isFeatured),
    approvalStatus: normalizeApprovalStatus(shop.approvalStatus),
    description: String(shop.description || '').trim().slice(0, 400),
    bannerUrl: String(shop.photoUrl || shop.bannerUrl || '').trim().slice(0, MAX_IMAGE_LEN),
    photoUrl: String(shop.photoUrl || shop.bannerUrl || '').trim().slice(0, MAX_IMAGE_LEN),
    photoStoragePath: String(shop.photoStoragePath || '').trim().slice(0, 300),
  };
}

function buildProductPayload(
  shopId: string,
  ownerUid: string,
  item: ProductItem
) {
  const existingOrSynced = syncProductImageFields(getProductImages(item));
  if (existingOrSynced.imageUrl.length > MAX_IMAGE_LEN) {
    throw new Error(
      'Product image exceeds 200KB limit. Please upload via Storage or use a smaller photo.'
    );
  }
  return {
    id: sanitizeId(item.id, 'item'),
    shopId: sanitizeId(shopId, 'shop'),
    ownerUid,
    name: String(item.name || '').trim().slice(0, 120),
    unit: String(item.unit || '').trim().slice(0, 60),
    price: Math.max(1, Math.min(1000000, Math.round(Number(item.price) || 1))),
    mrp:
      item.mrp && Number(item.mrp) > 0
        ? Math.max(0, Math.min(1000000, Math.round(Number(item.mrp))))
        : 0,
    brand: String(item.brand || '').trim().slice(0, 80),
    description: String(item.description || '').trim().slice(0, 600),
    category: String(item.category || '').trim().slice(0, 60),
    imageUrl: existingOrSynced.imageUrl,
    primaryImageUrl: existingOrSynced.primaryImageUrl,
    images: existingOrSynced.images,
    isPopular: Boolean(item.isPopular),
    isSpecialOffer: Boolean(item.isSpecialOffer),
    offerLabel: String(item.offerLabel || '').trim().slice(0, 40),
    inStock: item.inStock !== false,
  };
}

function mapDocToShop(docId: string, data: Record<string, unknown>): Shop {
  return {
    id: String(data.id || docId),
    name: String(data.name || ''),
    category: normalizeCategory(data.category),
    distanceMeters: Number(data.distanceMeters || 300),
    districtId: data.districtId ? String(data.districtId) : '',
    districtName: data.districtName ? String(data.districtName) : '',
    blockName: data.blockName ? String(data.blockName) : '',
    areaId: data.areaId ? String(data.areaId) : '',
    areaName: data.areaName ? String(data.areaName) : '',
    villageName: data.villageName ? String(data.villageName) : '',
    lat: typeof data.lat === 'number' ? data.lat : undefined,
    lng: typeof data.lng === 'number' ? data.lng : undefined,
    landmark: String(data.landmark || ''),
    deliveryInfo: String(data.deliveryInfo || ''),
    whatsapp: String(data.whatsapp || ''),
    email: String(data.email || ''),
    ownerUid: String(data.ownerUid || ''),
    ownerEmail: data.ownerEmail ? String(data.ownerEmail) : '',
    createdByUid: data.createdByUid ? String(data.createdByUid) : '',
    itemCount: Number(data.itemCount || 0),
    isOpen: data.isOpen !== false,
    isFeatured: Boolean(data.isFeatured),
    approvalStatus: normalizeApprovalStatus(data.approvalStatus),
    description: String(data.description || ''),
    bannerUrl: String(data.photoUrl || data.bannerUrl || ''),
    photoUrl: String(data.photoUrl || data.bannerUrl || ''),
    photoStoragePath: String(data.photoStoragePath || ''),
    source: 'firestore' as const,
    items: [],
  };
}

export function subscribeShops(
  onData: (shops: Shop[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = 'shops';
  const q = query(collection(db, path), limit(100));

  return onSnapshot(
    q,
    (snapshot) => {
      const next: Shop[] = snapshot.docs
        .map((d) => mapDocToShop(d.id, d.data()))
        .sort((a, b) => a.distanceMeters - b.distanceMeters);
      onData(next);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) {
          onError(wrapped);
        }
      }
    }
  );
}

export function subscribeShopsByLocation(
  districtId: string,
  areaId: string,
  onData: (shops: Shop[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const cleanDistrictId = sanitizeId(districtId, '');
  if (!cleanDistrictId) {
    onData([]);
    return () => {};
  }

  const path = `shops(district=${cleanDistrictId})`;
  const q = query(
    collection(db, 'shops'),
    where('districtId', '==', cleanDistrictId),
    limit(100)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const next: Shop[] = snapshot.docs
        .map((d) => mapDocToShop(d.id, d.data()))
        .filter((s) => {
          if (s.districtId !== cleanDistrictId || !s.areaId) return false;
          if (areaId && areaId !== 'all' && s.areaId !== areaId) return false;
          return true;
        })
        .sort((a, b) => a.distanceMeters - b.distanceMeters);
      onData(next);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) {
          onError(wrapped);
        }
      }
    }
  );
}

export function subscribeShopProducts(
  shopId: string,
  onData: (items: ProductItem[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = `shops/${shopId}/products`;
  const q = query(collection(db, 'shops', shopId, 'products'), limit(200));

  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs
        .map((d) => mapDocToProduct(d.id, shopId, d.data()))
        .sort((a, b) => a.name.localeCompare(b.name));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) {
          onError(wrapped);
        }
      }
    }
  );
}

/**
 * Streams products across all shops for Home discovery (Popular, Latest, Special Offers, Global Search).
 */
export function subscribeAllMarketplaceProducts(
  onData: (products: ProductItem[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = 'products(collectionGroup)';
  const q = query(collectionGroup(db, 'products'), limit(300));

  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs
        .map((d) => {
          const parentShopId = d.ref.parent.parent?.id || '';
          return mapDocToProduct(d.id, parentShopId, d.data());
        })
        .sort((a, b) =>
          (b.updatedAt || b.createdAt || '').localeCompare(
            a.updatedAt || a.createdAt || ''
          )
        );
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) {
          onError(wrapped);
        }
      }
    }
  );
}

export function subscribeOwnerOrders(
  ownerUid: string,
  onData: (orders: OrderRecord[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = 'orders';
  const q = query(
    collection(db, path),
    where('shopOwnerUid', '==', ownerUid),
    limit(100)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const orders = snapshot.docs
        .map((d) => mapDocToOrder(d.id, d.data()))
        .sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || ''));
      onData(orders);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) {
          onError(wrapped);
        }
      }
    }
  );
}

export function subscribeCustomerOrders(
  customerUid: string,
  onData: (orders: OrderRecord[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const cleanUid = String(customerUid || '').trim();
  if (!cleanUid) {
    onData([]);
    return () => {};
  }
  const path = 'orders';
  const q = query(
    collection(db, path),
    where('customerUid', '==', cleanUid),
    limit(100)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const orders = snapshot.docs
        .map((d) => mapDocToOrder(d.id, d.data()))
        .filter((o) => o.customerUid === cleanUid)
        .sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || ''));
      onData(orders);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) {
          onError(wrapped);
        }
      }
    }
  );
}

export function subscribeAllOrdersForAdmin(
  onData: (orders: OrderRecord[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = 'orders';
  const q = query(collection(db, path), limit(200));

  return onSnapshot(
    q,
    (snapshot) => {
      const orders = snapshot.docs
        .map((d) => mapDocToOrder(d.id, d.data()))
        .sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || ''));
      onData(orders);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) {
          onError(wrapped);
        }
      }
    }
  );
}

export async function createShopInFirestore(
  shop: Shop,
  pin: string,
  ownerUid: string
): Promise<string> {
  const shopId = sanitizeId(shop.id, `shop-${Date.now().toString(36)}`);
  const path = `shops/${shopId}`;
  try {
    const cleanPin = String(pin || '').trim();
    if (!/^\d{4,8}$/.test(cleanPin)) {
      throw new Error('Shopkeeper PIN must be 4 to 8 digits.');
    }
    const hashedPin = await createHashedPinRecord(cleanPin);

    const batch = writeBatch(db);
    const shopRef = doc(db, 'shops', shopId);
    const secretRef = doc(db, 'shops', shopId, 'secrets', 'pin');

    const validItems = shop.items.slice(0, 200);
    const shopPayload = buildShopPayload(shop, ownerUid, validItems.length);
    // Respect security rule: regular users always create with isFeatured=false and approvalStatus='approved'
    batch.set(shopRef, {
      ...shopPayload,
      id: shopId,
      isFeatured: false,
      approvalStatus: 'approved',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(secretRef, {
      ...hashedPin,
      ownerUid,
      updatedAt: serverTimestamp(),
    });

    for (const item of validItems) {
      const prodId = sanitizeId(
        item.id,
        `item-${Math.floor(Math.random() * 10000)}`
      );
      const prodRef = doc(db, 'shops', shopId, 'products', prodId);
      batch.set(prodRef, {
        ...buildProductPayload(shopId, ownerUid, { ...item, id: prodId }),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
    return shopId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateShopDetailsInFirestore(
  shop: Shop,
  newPin?: string
): Promise<void> {
  const path = `shops/${shop.id}`;
  try {
    const batch = writeBatch(db);
    const shopRef = doc(db, 'shops', shop.id);
    const cleanDistrictId = sanitizeId(shop.districtId || '', '');
    const cleanAreaId = sanitizeId(shop.areaId || '', '');
    const resolvedOwnerEmail = String(
      shop.ownerEmail ||
        (auth.currentUser?.uid === shop.ownerUid ? auth.currentUser?.email || '' : '')
    )
      .trim()
      .toLowerCase()
      .slice(0, 160);
    batch.update(shopRef, {
      name: String(shop.name || '').trim().slice(0, 120),
      category: normalizeCategory(shop.category),
      distanceMeters: Math.max(
        1,
        Math.min(5000, Math.round(Number(shop.distanceMeters) || 300))
      ),
      ...(cleanDistrictId && shop.districtName && cleanAreaId && shop.areaName
        ? {
            districtId: cleanDistrictId,
            districtName: String(shop.districtName).trim().slice(0, 80),
            areaId: cleanAreaId,
            areaName: String(shop.areaName).trim().slice(0, 80),
          }
        : {}),
      ...(shop.blockName !== undefined
        ? { blockName: String(shop.blockName || '').trim().slice(0, 80) }
        : {}),
      ...(shop.villageName !== undefined
        ? { villageName: String(shop.villageName || '').trim().slice(0, 80) }
        : {}),
      ...(typeof shop.lat === 'number' && Number.isFinite(shop.lat) && shop.lat >= -90 && shop.lat <= 90
        ? { lat: shop.lat }
        : {}),
      ...(typeof shop.lng === 'number' && Number.isFinite(shop.lng) && shop.lng >= -180 && shop.lng <= 180
        ? { lng: shop.lng }
        : {}),
      landmark: String(shop.landmark || '').trim().slice(0, 160),
      deliveryInfo: String(shop.deliveryInfo || '').trim().slice(0, 120),
      whatsapp: String(shop.whatsapp || '').replace(/\D/g, '').slice(0, 12),
      email: String(shop.email || '').trim().slice(0, 120),
      ...(resolvedOwnerEmail ? { ownerEmail: resolvedOwnerEmail } : {}),
      ...(!shop.createdByUid && shop.ownerUid
        ? { createdByUid: sanitizeId(shop.ownerUid, shop.ownerUid) }
        : {}),
      isOpen: shop.isOpen !== false,
      description: String(shop.description || '').trim().slice(0, 400),
      bannerUrl: String(shop.photoUrl || shop.bannerUrl || '').trim().slice(0, MAX_IMAGE_LEN),
      photoUrl: String(shop.photoUrl || shop.bannerUrl || '').trim().slice(0, MAX_IMAGE_LEN),
      photoStoragePath: String(shop.photoStoragePath || '').trim().slice(0, 300),
      updatedAt: serverTimestamp(),
    });

    if (newPin && /^\d{4,8}$/.test(newPin)) {
      const secretRef = doc(db, 'shops', shop.id, 'secrets', 'pin');
      const existingSecret = await getDoc(secretRef);
      const hashedPin = await createHashedPinRecord(newPin);
      const targetOwnerUid = existingSecret.exists()
        ? String(existingSecret.data()?.ownerUid || shop.ownerUid || auth.currentUser?.uid || '')
        : String(shop.ownerUid || auth.currentUser?.uid || '');
      batch.set(secretRef, {
        ...hashedPin,
        ownerUid: targetOwnerUid,
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateShopByAdminInFirestore(
  shopId: string,
  patch: {
    approvalStatus?: ShopApprovalStatus;
    isFeatured?: boolean;
    isOpen?: boolean;
    category?: ShopCategory;
    districtId?: string;
    districtName?: string;
    areaId?: string;
    areaName?: string;
  }
): Promise<void> {
  const path = `shops/${shopId}`;
  try {
    await updateDoc(doc(db, 'shops', shopId), {
      ...patch,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function verifyShopPinInFirestore(
  shopId: string,
  enteredPin: string
): Promise<boolean> {
  const cleanEntered = String(enteredPin || '').trim();
  if (!cleanEntered) return false;
  const path = `shops/${shopId}/secrets/pin`;
  try {
    const secretRef = doc(db, 'shops', shopId, 'secrets', 'pin');
    const snap = await getDocFromServer(secretRef);
    if (!snap.exists()) return false;
    const data = snap.data();

    if (typeof data?.pinHash === 'string' && typeof data?.pinSalt === 'string') {
      return await verifyPinAgainstHashRecord(
        cleanEntered,
        data.pinHash,
        data.pinSalt
      );
    }

    if (typeof data?.pin === 'string' && data.pin.length > 0) {
      const matched = String(data.pin) === cleanEntered;
      if (
        matched &&
        auth.currentUser?.uid &&
        auth.currentUser.emailVerified &&
        auth.currentUser.uid === data.ownerUid
      ) {
        try {
          const hashedPin = await createHashedPinRecord(cleanEntered);
          await setDoc(secretRef, {
            ...hashedPin,
            ownerUid: String(data.ownerUid),
            updatedAt: serverTimestamp(),
          });
        } catch {
          // Non-fatal: keep unlock successful even if background hash upgrade fails
        }
      }
      return matched;
    }

    return false;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export type PinResetErrorCode =
  | 'auth-required'
  | 'email-unverified'
  | 'not-owner'
  | 'email-mismatch'
  | 'shop-not-found'
  | 'cooldown'
  | 'no-challenge'
  | 'invalid-state'
  | 'expired'
  | 'too-many-attempts'
  | 'invalid-otp'
  | 'invalid-pin';

export class PinResetError extends Error {
  code: PinResetErrorCode;
  constructor(code: PinResetErrorCode, message: string) {
    super(message);
    this.name = 'PinResetError';
    this.code = code;
  }
}

const PIN_RESET_TTL_MS = 10 * 60 * 1000;
const PIN_RESET_COOLDOWN_MS = 25 * 1000;
const PIN_RESET_MAX_ATTEMPTS = 5;

function getPinOtpNotificationId(shopId: string): string {
  return `pin_otp_${sanitizeId(shopId, 'shop')}`.slice(0, 128);
}

async function deletePinOtpNotificationBestEffort(
  uid: string,
  shopId: string
): Promise<void> {
  try {
    await deleteDoc(
      doc(db, 'users', uid, 'notifications', getPinOtpNotificationId(shopId))
    );
  } catch {
    // Non-fatal cleanup
  }
}

export async function requestShopPinResetOtpInFirestore(
  shopId: string,
  enteredOwnerEmail: string
): Promise<{
  maskedEmail: string;
  expiresAtMs: number;
  deliveredViaEmail: boolean;
}> {
  const user = auth.currentUser;
  if (!user) {
    throw new PinResetError(
      'auth-required',
      'Please sign in with the shop owner account first.'
    );
  }
  if (!user.emailVerified || !user.email) {
    throw new PinResetError(
      'email-unverified',
      'Your account email must be verified before resetting the Shop PIN.'
    );
  }

  const shopSnap = await getDocFromServer(doc(db, 'shops', shopId));
  if (!shopSnap.exists()) {
    throw new PinResetError('shop-not-found', 'Shop record was not found.');
  }
  const shopData = shopSnap.data();
  if (String(shopData?.ownerUid || '') !== user.uid) {
    throw new PinResetError(
      'not-owner',
      'Only the verified owner of this shop can reset its PIN.'
    );
  }

  const registeredEmail = user.email.trim().toLowerCase();
  const submittedEmail = String(enteredOwnerEmail || '').trim().toLowerCase();
  if (!submittedEmail || submittedEmail !== registeredEmail) {
    throw new PinResetError(
      'email-mismatch',
      'Entered email does not match this shop owner account.'
    );
  }

  const pinResetRef = doc(db, 'shops', shopId, 'secrets', 'pin_reset');
  const existingReset = await getDocFromServer(pinResetRef);
  if (existingReset.exists()) {
    const existingData = existingReset.data();
    const createdAtTs = existingData?.createdAt;
    if (
      createdAtTs instanceof Timestamp &&
      Date.now() - createdAtTs.toMillis() < PIN_RESET_COOLDOWN_MS
    ) {
      throw new PinResetError(
        'cooldown',
        'Please wait a few seconds before requesting another OTP.'
      );
    }
    await deleteDoc(pinResetRef);
  }

  const otp = generateNumericOtp(6);
  const { otpHash, otpSalt } = await createHashedOtpRecord(otp);
  const expiresAtMs = Date.now() + PIN_RESET_TTL_MS;

  await setDoc(pinResetRef, {
    shopId,
    ownerUid: user.uid,
    ownerEmail: registeredEmail.slice(0, 160),
    otpHash,
    otpSalt,
    attempts: 0,
    maxAttempts: PIN_RESET_MAX_ATTEMPTS,
    status: 'pending',
    expiresAt: Timestamp.fromMillis(expiresAtMs),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  const shopName = String(shopData?.name || 'Your Shop').slice(0, 80);
  let deliveredViaEmail = false;

  if (
    isEmailJsConfigured() &&
    typeof window !== 'undefined' &&
    window.emailjs
  ) {
    try {
      window.emailjs.init({ publicKey: EMAILJS_CONFIG.publicKey });
      await window.emailjs.send(
        EMAILJS_CONFIG.serviceId,
        EMAILJS_CONFIG.templateId,
        {
          to_email: user.email,
          shop_name: shopName,
          customer_name: user.displayName || 'Shop Owner',
          order_total: `OTP: ${otp}`,
          full_parchi_slip: `Village Parchi Shop PIN Reset OTP for ${shopName}: ${otp}. Valid for 10 minutes. Never share this code.`,
        }
      );
      deliveredViaEmail = true;
    } catch {
      deliveredViaEmail = false;
    }
  }

  // Also deliver to the owner's private cross-device Firebase Security Alerts inbox
  // (readable strictly by request.auth.uid == ownerUid and auto-deleted once verified/expired)
  const notifId = getPinOtpNotificationId(shopId);
  await deletePinOtpNotificationBestEffort(user.uid, shopId);
  try {
    await setDoc(doc(db, 'users', user.uid, 'notifications', notifId), {
      id: notifId,
      userId: user.uid,
      actorUid: user.uid,
      category: 'system',
      title: `Shop PIN Reset OTP — ${shopName}`.slice(0, 120),
      titleBn: `দোকানের পিন রিসেট OTP — ${shopName}`.slice(0, 120),
      message:
        `Your 6-digit verification code for "${shopName}" is ${otp}. Valid for 10 minutes. Do not share this code.`.slice(
          0,
          400
        ),
      messageBn:
        `"${shopName}"-এর পিন রিসেট করার ৬ সংখ্যার OTP কোড হলো ${otp}। এটি ১০ মিনিট কার্যকর থাকবে। কোডটি কারও সাথে শেয়ার করবেন না।`.slice(
          0,
          400
        ),
      targetScreen: 'shopkeeper',
      targetEntityId: shopId,
      isRead: false,
      createdAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal if user notifications profile isn't initialized
  }

  return {
    maskedEmail: maskEmailAddress(user.email),
    expiresAtMs,
    deliveredViaEmail,
  };
}

export async function verifyShopPinResetOtpInFirestore(
  shopId: string,
  enteredOtp: string
): Promise<{
  verified: boolean;
  remainingAttempts?: number;
  lockedOut?: boolean;
}> {
  const user = auth.currentUser;
  if (!user) {
    throw new PinResetError(
      'auth-required',
      'Please sign in with the shop owner account first.'
    );
  }
  if (!user.emailVerified) {
    throw new PinResetError(
      'email-unverified',
      'Your account email must be verified.'
    );
  }

  const cleanOtp = String(enteredOtp || '').replace(/\D/g, '').trim();
  if (!/^\d{6}$/.test(cleanOtp)) {
    throw new PinResetError('invalid-otp', 'Please enter the 6-digit OTP code.');
  }

  const shopSnap = await getDocFromServer(doc(db, 'shops', shopId));
  if (!shopSnap.exists()) {
    throw new PinResetError('shop-not-found', 'Shop record was not found.');
  }
  if (String(shopSnap.data()?.ownerUid || '') !== user.uid) {
    throw new PinResetError(
      'not-owner',
      'Only the verified owner of this shop can verify its PIN reset OTP.'
    );
  }

  const pinResetRef = doc(db, 'shops', shopId, 'secrets', 'pin_reset');
  const snap = await getDocFromServer(pinResetRef);
  if (!snap.exists()) {
    throw new PinResetError(
      'no-challenge',
      'No active OTP verification request found. Please request a new OTP.'
    );
  }

  const data = snap.data();
  if (String(data?.ownerUid || '') !== user.uid) {
    throw new PinResetError(
      'not-owner',
      'Only the verified owner of this shop can reset its PIN.'
    );
  }
  if (data?.status !== 'pending') {
    throw new PinResetError(
      'invalid-state',
      'This OTP has already been used or invalidated. Please request a new OTP.'
    );
  }

  const expiresAtTs = data?.expiresAt;
  if (!(expiresAtTs instanceof Timestamp) || expiresAtTs.toMillis() < Date.now()) {
    await deleteDoc(pinResetRef).catch(() => {});
    await deletePinOtpNotificationBestEffort(user.uid, shopId);
    throw new PinResetError(
      'expired',
      'This OTP has expired. Please request a new verification code.'
    );
  }

  const currentAttempts = Number(data?.attempts || 0);
  const maxAttempts = Number(data?.maxAttempts || PIN_RESET_MAX_ATTEMPTS);
  if (currentAttempts >= maxAttempts) {
    await deleteDoc(pinResetRef).catch(() => {});
    await deletePinOtpNotificationBestEffort(user.uid, shopId);
    throw new PinResetError(
      'too-many-attempts',
      'Too many incorrect OTP attempts. Please request a new OTP.'
    );
  }

  const isMatch = await verifyOtpAgainstHashRecord(
    cleanOtp,
    String(data?.otpHash || ''),
    String(data?.otpSalt || '')
  );

  if (!isMatch) {
    const nextAttempts = currentAttempts + 1;
    if (nextAttempts >= maxAttempts) {
      await deleteDoc(pinResetRef).catch(() => {});
      await deletePinOtpNotificationBestEffort(user.uid, shopId);
      return { verified: false, remainingAttempts: 0, lockedOut: true };
    }
    await updateDoc(pinResetRef, {
      attempts: nextAttempts,
      updatedAt: serverTimestamp(),
    });
    return {
      verified: false,
      remainingAttempts: maxAttempts - nextAttempts,
      lockedOut: false,
    };
  }

  await updateDoc(pinResetRef, {
    status: 'verified',
    verifiedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  await deletePinOtpNotificationBestEffort(user.uid, shopId);

  return { verified: true };
}

export async function completeShopPinResetInFirestore(
  shopId: string,
  newPin: string
): Promise<void> {
  const user = auth.currentUser;
  if (!user) {
    throw new PinResetError(
      'auth-required',
      'Please sign in with the shop owner account first.'
    );
  }
  if (!user.emailVerified) {
    throw new PinResetError(
      'email-unverified',
      'Your account email must be verified.'
    );
  }

  const cleanNewPin = String(newPin || '').trim();
  if (!/^\d{4,8}$/.test(cleanNewPin)) {
    throw new PinResetError(
      'invalid-pin',
      'New Shop PIN must be 4 to 8 digits.'
    );
  }

  const shopSnap = await getDocFromServer(doc(db, 'shops', shopId));
  if (!shopSnap.exists()) {
    throw new PinResetError('shop-not-found', 'Shop record was not found.');
  }
  if (String(shopSnap.data()?.ownerUid || '') !== user.uid) {
    throw new PinResetError(
      'not-owner',
      'Only the verified owner of this shop can reset its PIN.'
    );
  }

  const pinResetRef = doc(db, 'shops', shopId, 'secrets', 'pin_reset');
  const resetSnap = await getDocFromServer(pinResetRef);
  if (!resetSnap.exists()) {
    throw new PinResetError(
      'no-challenge',
      'Verification session not found. Please complete OTP verification again.'
    );
  }
  const resetData = resetSnap.data();
  if (
    String(resetData?.ownerUid || '') !== user.uid ||
    resetData?.status !== 'verified'
  ) {
    throw new PinResetError(
      'invalid-state',
      'OTP verification is incomplete. Please verify your OTP first.'
    );
  }
  const expiresAtTs = resetData?.expiresAt;
  if (!(expiresAtTs instanceof Timestamp) || expiresAtTs.toMillis() < Date.now()) {
    await deleteDoc(pinResetRef).catch(() => {});
    throw new PinResetError(
      'expired',
      'Verification session expired. Please request a new OTP.'
    );
  }

  const hashedPin = await createHashedPinRecord(cleanNewPin);
  const batch = writeBatch(db);
  batch.set(doc(db, 'shops', shopId, 'secrets', 'pin'), {
    ...hashedPin,
    ownerUid: user.uid,
    updatedAt: serverTimestamp(),
  });
  batch.delete(pinResetRef);
  await batch.commit();

  await deletePinOtpNotificationBestEffort(user.uid, shopId);
}

export async function cancelShopPinResetInFirestore(
  shopId: string
): Promise<void> {
  const user = auth.currentUser;
  if (!user || !shopId) return;
  try {
    await deleteDoc(doc(db, 'shops', shopId, 'secrets', 'pin_reset'));
  } catch {
    // Non-fatal
  }
  await deletePinOtpNotificationBestEffort(user.uid, shopId);
}

// ===== TWO-PARTY OWNER-AUTHORIZED SHOP OWNERSHIP TRANSFER =====

export type OwnershipTransferErrorCode =
  | 'auth-required'
  | 'email-unverified'
  | 'not-owner'
  | 'shop-not-found'
  | 'invalid-email'
  | 'same-account'
  | 'not-found'
  | 'not-recipient'
  | 'expired'
  | 'too-many-attempts'
  | 'invalid-code'
  | 'pin-required'
  | 'invalid-pin';

export class OwnershipTransferError extends Error {
  code: OwnershipTransferErrorCode;
  constructor(code: OwnershipTransferErrorCode, message: string) {
    super(message);
    this.name = 'OwnershipTransferError';
    this.code = code;
  }
}

const OWNERSHIP_TRANSFER_TTL_MS = 23 * 60 * 60 * 1000;
const OWNERSHIP_TRANSFER_MAX_ATTEMPTS = 5;

function mapDocToOwnershipTransfer(
  docId: string,
  data: Record<string, unknown>
): OwnershipTransfer {
  return {
    shopId: String(data.shopId || docId),
    shopName: String(data.shopName || ''),
    fromUid: String(data.fromUid || ''),
    fromEmail: String(data.fromEmail || ''),
    toEmail: String(data.toEmail || ''),
    attempts: Number(data.attempts || 0),
    maxAttempts: Number(data.maxAttempts || OWNERSHIP_TRANSFER_MAX_ATTEMPTS),
    expiresAt: timestampToIso(data.expiresAt),
    createdAt: timestampToIso(data.createdAt),
    updatedAt: timestampToIso(data.updatedAt),
  };
}

export function subscribeIncomingOwnershipTransfers(
  recipientEmail: string,
  onData: (transfers: OwnershipTransfer[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const cleanEmail = String(recipientEmail || '').trim().toLowerCase();
  if (!cleanEmail) {
    onData([]);
    return () => {};
  }
  const path = 'ownership_transfers';
  const q = query(
    collection(db, path),
    where('toEmail', '==', cleanEmail),
    limit(25)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs
        .map((d) => mapDocToOwnershipTransfer(d.id, d.data()))
        .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) {
          onError(wrapped);
        }
      }
    }
  );
}

export function subscribeOutgoingOwnershipTransfers(
  ownerUid: string,
  onData: (transfers: OwnershipTransfer[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  if (!ownerUid) {
    onData([]);
    return () => {};
  }
  const path = 'ownership_transfers';
  const q = query(
    collection(db, path),
    where('fromUid', '==', ownerUid),
    limit(25)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs
        .map((d) => mapDocToOwnershipTransfer(d.id, d.data()))
        .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) {
          onError(wrapped);
        }
      }
    }
  );
}

export async function initiateShopOwnershipTransferInFirestore(
  shopId: string,
  recipientEmail: string
): Promise<{
  transferCode: string;
  toEmail: string;
  expiresAtMs: number;
}> {
  const user = auth.currentUser;
  if (!user) {
    throw new OwnershipTransferError(
      'auth-required',
      'Sign in with the current shop owner account first.'
    );
  }
  if (!user.emailVerified || !user.email) {
    throw new OwnershipTransferError(
      'email-unverified',
      'Your account email must be verified before transferring ownership.'
    );
  }

  const callerEmail = user.email.trim().toLowerCase();
  const toEmail = String(recipientEmail || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(toEmail) || toEmail.length > 160) {
    throw new OwnershipTransferError(
      'invalid-email',
      'Enter a valid destination email address.'
    );
  }

  const shopSnap = await getDocFromServer(doc(db, 'shops', shopId));
  if (!shopSnap.exists()) {
    throw new OwnershipTransferError('shop-not-found', 'Shop record not found.');
  }
  const shopData = shopSnap.data();
  const shopOwnerUid = String(shopData?.ownerUid || '');
  const isOwner = shopOwnerUid === user.uid;
  const isAdmin = isOwner ? false : await checkIsAdminUser(user);
  if (!isOwner && !isAdmin) {
    throw new OwnershipTransferError(
      'not-owner',
      'Only the verified current owner of this shop can transfer ownership.'
    );
  }

  const shopOwnerEmail = String(
    shopData?.ownerEmail || (isOwner ? callerEmail : '')
  )
    .trim()
    .toLowerCase();

  if (
    (shopOwnerEmail && toEmail === shopOwnerEmail) ||
    (isOwner && toEmail === callerEmail)
  ) {
    throw new OwnershipTransferError(
      'same-account',
      'Destination email must belong to a different account.'
    );
  }

  const transferRef = doc(db, 'ownership_transfers', shopId);
  try {
    const existingTransfer = await getDocFromServer(transferRef);
    if (existingTransfer.exists()) {
      await deleteDoc(transferRef);
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.toLowerCase().includes('permission')) {
      throw err;
    }
  }

  const transferCode = generateNumericOtp(6);
  const { otpHash, otpSalt } = await createHashedOtpRecord(transferCode);
  const expiresAtMs = Date.now() + OWNERSHIP_TRANSFER_TTL_MS;

  await setDoc(transferRef, {
    shopId,
    shopName: String(shopData?.name || 'Village Shop').trim().slice(0, 120),
    fromUid: shopOwnerUid || user.uid,
    fromEmail: (shopOwnerEmail || callerEmail).slice(0, 160),
    toEmail: toEmail.slice(0, 160),
    codeHash: otpHash,
    codeSalt: otpSalt,
    attempts: 0,
    maxAttempts: OWNERSHIP_TRANSFER_MAX_ATTEMPTS,
    expiresAt: Timestamp.fromMillis(expiresAtMs),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  return {
    transferCode,
    toEmail,
    expiresAtMs,
  };
}

export async function cancelShopOwnershipTransferInFirestore(
  shopId: string
): Promise<void> {
  if (!auth.currentUser || !shopId) return;
  try {
    await deleteDoc(doc(db, 'ownership_transfers', shopId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `ownership_transfers/${shopId}`);
  }
}

export async function acceptShopOwnershipTransferInFirestore(
  shopId: string,
  enteredCode: string,
  fallbackPinIfLegacyMissing?: string
): Promise<{
  transferred: boolean;
  preservedExistingPin?: boolean;
  remainingAttempts?: number;
  lockedOut?: boolean;
}> {
  const user = auth.currentUser;
  if (!user) {
    throw new OwnershipTransferError(
      'auth-required',
      'Sign in with the recipient account first.'
    );
  }
  if (!user.emailVerified || !user.email) {
    throw new OwnershipTransferError(
      'email-unverified',
      'Your recipient account email must be verified first.'
    );
  }

  const cleanCode = String(enteredCode || '').replace(/\D/g, '').trim();
  if (!/^\d{6}$/.test(cleanCode)) {
    throw new OwnershipTransferError(
      'invalid-code',
      'Enter the 6-digit Transfer Code provided by the current shop owner.'
    );
  }

  const transferRef = doc(db, 'ownership_transfers', shopId);
  const transferSnap = await getDocFromServer(transferRef);
  if (!transferSnap.exists()) {
    throw new OwnershipTransferError(
      'not-found',
      'No active ownership transfer found for this shop.'
    );
  }

  const tData = transferSnap.data();
  const currentEmail = user.email.trim().toLowerCase();
  if (String(tData?.toEmail || '').toLowerCase() !== currentEmail) {
    throw new OwnershipTransferError(
      'not-recipient',
      'Only the invited recipient email can accept this transfer.'
    );
  }

  const expiresAtTs = tData?.expiresAt;
  if (!(expiresAtTs instanceof Timestamp) || expiresAtTs.toMillis() < Date.now()) {
    await deleteDoc(transferRef).catch(() => {});
    throw new OwnershipTransferError(
      'expired',
      'This transfer invite has expired. Ask the current owner to generate a new code.'
    );
  }

  const attempts = Number(tData?.attempts || 0);
  const maxAttempts = Number(tData?.maxAttempts || OWNERSHIP_TRANSFER_MAX_ATTEMPTS);
  if (attempts >= maxAttempts) {
    await deleteDoc(transferRef).catch(() => {});
    throw new OwnershipTransferError(
      'too-many-attempts',
      'Too many incorrect transfer code attempts. Ask the owner to generate a new code.'
    );
  }

  const shopRef = doc(db, 'shops', shopId);
  const shopSnap = await getDocFromServer(shopRef);
  if (!shopSnap.exists()) {
    throw new OwnershipTransferError('shop-not-found', 'Shop record not found.');
  }
  const shopData = shopSnap.data();
  if (String(shopData?.ownerUid || '') !== String(tData?.fromUid || '')) {
    throw new OwnershipTransferError(
      'not-found',
      'Shop ownership changed before transfer could complete.'
    );
  }

  const isMatch = await verifyOtpAgainstHashRecord(
    cleanCode,
    String(tData?.codeHash || ''),
    String(tData?.codeSalt || '')
  );

  if (!isMatch) {
    const nextAttempts = attempts + 1;
    if (nextAttempts >= maxAttempts) {
      await deleteDoc(transferRef).catch(() => {});
      return { transferred: false, remainingAttempts: 0, lockedOut: true };
    }
    await updateDoc(transferRef, {
      attempts: nextAttempts,
      updatedAt: serverTimestamp(),
    });
    return {
      transferred: false,
      remainingAttempts: maxAttempts - nextAttempts,
      lockedOut: false,
    };
  }

  const pinRef = doc(db, 'shops', shopId, 'secrets', 'pin');
  const pinSnap = await getDocFromServer(pinRef);
  const pinData = pinSnap.exists() ? pinSnap.data() : undefined;
  const hasValidHashedPin = Boolean(
    pinData &&
      typeof pinData.pinHash === 'string' &&
      /^[a-f0-9]{64}$/.test(pinData.pinHash) &&
      typeof pinData.pinSalt === 'string' &&
      /^[a-f0-9]{32}$/.test(pinData.pinSalt) &&
      pinData.pinAlgo === 'PBKDF2-SHA256-100000' &&
      pinData.pinVersion === 2
  );

  const cleanFallbackPin = String(fallbackPinIfLegacyMissing || '').trim();
  if (!hasValidHashedPin) {
    if (!cleanFallbackPin) {
      throw new OwnershipTransferError(
        'pin-required',
        'Please set a 4 to 8 digit Shop PIN to complete this transfer.'
      );
    }
    if (!/^\d{4,8}$/.test(cleanFallbackPin)) {
      throw new OwnershipTransferError(
        'invalid-pin',
        'Shop PIN must be 4 to 8 digits.'
      );
    }
  }

  const batch = writeBatch(db);
  batch.update(shopRef, {
    ownerUid: user.uid,
    ownerEmail: currentEmail.slice(0, 160),
    updatedAt: serverTimestamp(),
  });

  if (hasValidHashedPin) {
    batch.update(pinRef, {
      ownerUid: user.uid,
      updatedAt: serverTimestamp(),
    });
  } else {
    const hashedPin = await createHashedPinRecord(cleanFallbackPin);
    batch.set(pinRef, {
      ...hashedPin,
      ownerUid: user.uid,
      updatedAt: serverTimestamp(),
    });
  }

  batch.delete(transferRef);
  await batch.commit();

  return {
    transferred: true,
    preservedExistingPin: hasValidHashedPin,
  };
}

export async function deleteShopInFirestore(shopId: string): Promise<void> {
  const path = `shops/${shopId}`;
  try {
    const productsSnap = await getDocs(
      query(collection(db, 'shops', shopId, 'products'), limit(400))
    );
    const batch = writeBatch(db);
    productsSnap.docs.forEach((d) => {
      batch.delete(d.ref);
    });
    batch.delete(doc(db, 'shops', shopId, 'secrets', 'pin'));
    batch.delete(doc(db, 'shops', shopId, 'secrets', 'pin_reset'));
    batch.delete(doc(db, 'shops', shopId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function addProductInFirestore(
  shopId: string,
  ownerUid: string,
  item: ProductItem
): Promise<void> {
  const prodId = sanitizeId(item.id, 'item');
  const path = `shops/${shopId}/products/${prodId}`;
  try {
    const payload = buildProductPayload(shopId, ownerUid, {
      ...item,
      id: prodId,
    });
    const batch = writeBatch(db);
    batch.set(doc(db, 'shops', shopId, 'products', prodId), {
      ...payload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'shops', shopId), {
      itemCount: increment(1),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateProductInFirestore(
  shopId: string,
  item: ProductItem
): Promise<void> {
  const path = `shops/${shopId}/products/${item.id}`;
  try {
    const syncedImages = syncProductImageFields(getProductImages(item));
    if (syncedImages.imageUrl.length > MAX_IMAGE_LEN) {
      throw new Error('Product image exceeds 200KB limit.');
    }
    const batch = writeBatch(db);
    batch.update(doc(db, 'shops', shopId, 'products', item.id), {
      name: String(item.name || '').trim().slice(0, 120),
      unit: String(item.unit || '').trim().slice(0, 60),
      price: Math.max(1, Math.min(1000000, Math.round(Number(item.price) || 1))),
      mrp:
        item.mrp && Number(item.mrp) > 0
          ? Math.max(0, Math.min(1000000, Math.round(Number(item.mrp))))
          : 0,
      brand: String(item.brand || '').trim().slice(0, 80),
      description: String(item.description || '').trim().slice(0, 600),
      category: String(item.category || '').trim().slice(0, 60),
      imageUrl: syncedImages.imageUrl,
      primaryImageUrl: syncedImages.primaryImageUrl,
      images: syncedImages.images,
      isPopular: Boolean(item.isPopular),
      isSpecialOffer: Boolean(item.isSpecialOffer),
      offerLabel: String(item.offerLabel || '').trim().slice(0, 40),
      inStock: item.inStock !== false,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteProductInFirestore(
  shopId: string,
  productId: string
): Promise<void> {
  const path = `shops/${shopId}/products/${productId}`;
  try {
    const shopRef = doc(db, 'shops', shopId);
    const shopSnap = await getDoc(shopRef);
    const currentCount = Number(shopSnap.data()?.itemCount || 0);
    const nextCount = Math.max(0, currentCount - 1);

    const batch = writeBatch(db);
    batch.delete(doc(db, 'shops', shopId, 'products', productId));
    batch.update(shopRef, {
      itemCount: nextCount,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveOrderToFirestore(
  order: OrderRecord,
  shopOwnerUid: string,
  customerUid: string
): Promise<void> {
  const orderDocId = sanitizeId(order.orderId, `VP-${Date.now()}`);
  const path = `orders/${orderDocId}`;
  try {
    await setDoc(doc(db, 'orders', orderDocId), {
      orderId: orderDocId,
      ...(order.parentOrderId
        ? { parentOrderId: sanitizeId(order.parentOrderId) }
        : {}),
      timestamp: order.timestamp.slice(0, 64),
      channel: order.channel,
      shopId: sanitizeId(order.shopId, 'shop'),
      shopName: String(order.shopName || '').trim().slice(0, 120),
      shopOwnerUid,
      customerUid,
      customerName: String(order.customerName || '').trim().slice(0, 120),
      customerPhone: String(order.customerPhone || '')
        .replace(/\D/g, '')
        .slice(-10),
      customerLandmark: String(order.customerLandmark || '').trim().slice(0, 200),
      customerEmail: String(order.customerEmail || '').trim().slice(0, 120),
      items: order.items.slice(0, 50).map((line) => ({
        name: String(line.name || '').trim().slice(0, 120),
        unit: String(line.unit || '').trim().slice(0, 60),
        price: Number(line.price || 0),
        qty: Math.max(1, Math.round(Number(line.qty) || 1)),
        subtotal: Number(line.subtotal || 0),
      })),
      customParchi: String(order.customParchi || '').trim().slice(0, 2000),
      discountTotal: Math.max(0, Math.round(Number(order.discountTotal || 0))),
      appliedOfferIds: (order.appliedOfferIds || []).slice(0, 30).map((id) => sanitizeId(id)),
      total: Math.max(0, Number(order.total || 0)),
      totalDisplay: String(order.totalDisplay || '').trim().slice(0, 120),
      fullSlip: String(order.fullSlip || '').trim().slice(0, 5000),
      status: 'placed',
      cancelledBy: '',
      cancellationReason: '',
      statusUpdatedAt: new Date().toISOString().slice(0, 64),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export interface PlaceOrderShopInput {
  shop: Shop;
  orderData: {
    msg: string;
    parchiText: string;
    totalDisplay: string;
    total: number;
    subtotal: number;
    discountTotal: number;
    appliedOfferIds: string[];
    lines: {
      name: string;
      unit: string;
      price: number;
      qty: number;
      subtotal: number;
    }[];
  };
}

export async function placeOrdersInFirestore(params: {
  customerUid: string;
  customerName: string;
  customerPhone: string;
  customerLandmark: string;
  customerEmail: string;
  orderMode: OrderMode;
  channel?: OrderChannel;
  shopOrders: PlaceOrderShopInput[];
}): Promise<{
  group: OrderGroupRecord;
  orders: OrderRecord[];
}> {
  const {
    customerUid,
    customerName,
    customerPhone,
    customerLandmark,
    customerEmail,
    orderMode,
    channel = 'app',
    shopOrders,
  } = params;

  if (!customerUid) {
    throw new Error('Verified sign-in is required to place orders.');
  }
  if (!Array.isArray(shopOrders) || shopOrders.length === 0) {
    throw new Error('Your cart is empty.');
  }

  const nowIso = new Date().toISOString().slice(0, 64);
  const isMultiShop = shopOrders.length > 1;
  const groupId = sanitizeId(
    isMultiShop ? generateUniqueOrderId('VPG') : generateUniqueOrderId('VP')
  );

  const cleanPhone = String(customerPhone || '').replace(/\D/g, '').slice(-10);
  const cleanName = String(customerName || '').trim().slice(0, 120);
  const cleanLandmark = String(customerLandmark || '').trim().slice(0, 200);
  const cleanEmail = String(customerEmail || '').trim().slice(0, 120);

  const batch = writeBatch(db);
  const createdOrders: OrderRecord[] = [];
  const subOrderSummaries: OrderGroupSubOrderSummary[] = [];

  let totalItemsCount = 0;
  let totalSubtotal = 0;
  let totalDiscount = 0;
  let grandTotal = 0;
  let hasCustomParchi = false;

  shopOrders.forEach((entry, idx) => {
    const cleanShopId = sanitizeId(entry.shop.id, 'shop');
    const cleanShopOwnerUid = String(entry.shop.ownerUid || '').trim();
    if (!cleanShopOwnerUid) {
      throw new Error(
        `Shop "${entry.shop.name}" is not yet synced with a verified shopkeeper account.`
      );
    }

    const orderDocId = sanitizeId(
      isMultiShop ? generateUniqueOrderId('VP', idx) : groupId
    );
    const items = entry.orderData.lines.slice(0, 50).map((line) => ({
      name: String(line.name || '').trim().slice(0, 120),
      unit: String(line.unit || '').trim().slice(0, 60),
      price: Number(line.price || 0),
      qty: Math.max(1, Math.round(Number(line.qty) || 1)),
      subtotal: Number(line.subtotal || 0),
    }));

    const itemCount = items.reduce((sum, l) => sum + l.qty, 0);
    const subtotal = Math.max(0, Number(entry.orderData.subtotal || 0));
    const discountTotal = Math.max(
      0,
      Math.round(Number(entry.orderData.discountTotal || 0))
    );
    const netTotal = Math.max(0, Number(entry.orderData.total || 0));
    const appliedOfferIds = (entry.orderData.appliedOfferIds || [])
      .slice(0, 30)
      .map((id) => sanitizeId(id));
    const customParchi = String(entry.orderData.parchiText || '').trim().slice(0, 2000);
    const totalDisplay = String(entry.orderData.totalDisplay || '').trim().slice(0, 120);
    const fullSlip = String(entry.orderData.msg || '').trim().slice(0, 5000);
    const cleanShopName = String(entry.shop.name || '').trim().slice(0, 120);

    if (customParchi) hasCustomParchi = true;
    totalItemsCount += itemCount;
    totalSubtotal += subtotal;
    totalDiscount += discountTotal;
    grandTotal += netTotal;

    const orderPayload: Record<string, unknown> = {
      orderId: orderDocId,
      ...(isMultiShop ? { parentOrderId: groupId } : {}),
      timestamp: nowIso,
      channel,
      shopId: cleanShopId,
      shopName: cleanShopName,
      shopOwnerUid: cleanShopOwnerUid,
      customerUid,
      customerName: cleanName,
      customerPhone: cleanPhone,
      customerLandmark: cleanLandmark,
      customerEmail: cleanEmail,
      items,
      customParchi,
      discountTotal,
      appliedOfferIds,
      total: netTotal,
      totalDisplay,
      fullSlip,
      status: 'placed',
      cancelledBy: '',
      cancellationReason: '',
      statusUpdatedAt: nowIso,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    batch.set(doc(db, 'orders', orderDocId), orderPayload);

    createdOrders.push({
      orderId: orderDocId,
      ...(isMultiShop ? { parentOrderId: groupId } : {}),
      timestamp: nowIso,
      channel,
      shopId: cleanShopId,
      shopName: cleanShopName,
      shopOwnerUid: cleanShopOwnerUid,
      customerUid,
      customerName: cleanName,
      customerPhone: cleanPhone,
      customerLandmark: cleanLandmark,
      customerEmail: cleanEmail,
      items,
      customParchi,
      discountTotal,
      appliedOfferIds,
      total: netTotal,
      totalDisplay,
      fullSlip,
      status: 'placed',
      cancelledBy: '',
      cancellationReason: '',
      statusUpdatedAt: nowIso,
      syncedToFirestore: true,
    });

    subOrderSummaries.push({
      orderId: orderDocId,
      shopId: cleanShopId,
      shopName: cleanShopName,
      whatsapp: entry.shop.whatsapp || '',
      itemCount,
      subtotal,
      discountTotal,
      total: netTotal,
      totalDisplay,
      customParchi,
      items,
      fullSlip,
    });
  });

  const groupTotalDisplay =
    grandTotal > 0 || totalSubtotal > 0
      ? hasCustomParchi
        ? `₹${Math.round(grandTotal)} + Custom Parchi`
        : `₹${Math.round(grandTotal)}`
      : 'As per Custom Parchi';

  const group: OrderGroupRecord = {
    groupId,
    timestamp: nowIso,
    customerUid,
    customerName: cleanName,
    customerPhone: cleanPhone,
    customerLandmark: cleanLandmark,
    customerEmail: cleanEmail,
    orderMode,
    shopIds: subOrderSummaries.map((s) => s.shopId),
    shopNames: subOrderSummaries.map((s) => s.shopName),
    subOrderIds: subOrderSummaries.map((s) => s.orderId),
    subOrders: subOrderSummaries,
    totalItemsCount,
    subtotal: Math.round(totalSubtotal),
    discountTotal: Math.round(totalDiscount),
    grandTotal: Math.round(grandTotal),
    totalDisplay: groupTotalDisplay,
  };

  if (isMultiShop) {
    batch.set(doc(db, 'order_groups', groupId), {
      groupId,
      timestamp: nowIso,
      customerUid,
      customerName: cleanName,
      customerPhone: cleanPhone,
      customerLandmark: cleanLandmark,
      customerEmail: cleanEmail,
      orderMode,
      shopIds: group.shopIds,
      shopNames: group.shopNames,
      subOrderIds: group.subOrderIds,
      totalItemsCount: group.totalItemsCount,
      subtotal: group.subtotal,
      discountTotal: group.discountTotal,
      grandTotal: group.grandTotal,
      totalDisplay: group.totalDisplay,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.CREATE,
      isMultiShop ? `order_groups/${groupId}` : `orders/${groupId}`
    );
  }

  return { group, orders: createdOrders };
}

export async function updateOrderStatusInFirestore(
  orderId: string,
  status: OrderStatus,
  cancellationReason = '',
  cancelledByRole: 'shopkeeper' | 'admin' = 'shopkeeper'
): Promise<void> {
  const path = `orders/${orderId}`;
  try {
    await updateDoc(doc(db, 'orders', orderId), {
      status,
      ...(status === 'cancelled'
        ? {
            cancelledBy: cancelledByRole,
            cancellationReason: String(cancellationReason || '').trim().slice(0, 300),
          }
        : {}),
      statusUpdatedAt: new Date().toISOString().slice(0, 64),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function cancelOrderByCustomerInFirestore(
  orderId: string,
  reason = ''
): Promise<void> {
  const path = `orders/${orderId}`;
  try {
    await updateDoc(doc(db, 'orders', orderId), {
      status: 'cancelled',
      cancelledBy: 'customer',
      cancellationReason: String(reason || 'Cancelled by customer').trim().slice(0, 300),
      statusUpdatedAt: new Date().toISOString().slice(0, 64),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteOrderInFirestore(orderId: string): Promise<void> {
  const path = `orders/${orderId}`;
  try {
    await deleteDoc(doc(db, 'orders', orderId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function upsertUserProfileInFirestore(
  user: User,
  preferredRole?: 'customer' | 'shopkeeper',
  fallbackDisplayName?: string
): Promise<void> {
  if (!user.emailVerified) return;
  const path = `users/${user.uid}`;
  try {
    const userRef = doc(db, 'users', user.uid);
    const snap = await getDoc(userRef);
    const displayName =
      String(
        user.displayName ||
          fallbackDisplayName ||
          user.email?.split('@')[0] ||
          'User'
      )
        .trim()
        .slice(0, 120) || 'User';
    const photoURL = String(user.photoURL || '').trim().slice(0, 1000);

    if (!snap.exists()) {
      const initialRole: UserRole =
        preferredRole ||
        (user.email === APP_ADMIN_EMAIL ? 'shopkeeper' : 'customer');
      await setDoc(userRef, {
        uid: user.uid,
        email: String(user.email || '').slice(0, 160),
        displayName,
        photoURL,
        role: initialRole,
        isBlocked: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const existingRole = snap.data()?.role;
      const nextRole =
        preferredRole && existingRole !== 'admin'
          ? preferredRole
          : existingRole === 'shopkeeper'
            ? 'shopkeeper'
            : 'customer';
      if (existingRole !== 'admin') {
        await updateDoc(userRef, {
          displayName,
          photoURL,
          role: nextRole,
          updatedAt: serverTimestamp(),
        });
      } else {
        await updateDoc(userRef, {
          displayName,
          photoURL,
          updatedAt: serverTimestamp(),
        });
      }
    }
  } catch (err) {
    // Non-blocking profile sync — never break sign-in flow if rules restrict blocked user
    console.warn('Could not sync user profile:', err);
  }
}

export function subscribeUsersForAdmin(
  onData: (users: AppUserProfile[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = 'users';
  const q = query(collection(db, path), limit(200));

  return onSnapshot(
    q,
    (snapshot) => {
      const list: AppUserProfile[] = snapshot.docs
        .map((d) => {
          const data = d.data();
          return {
            uid: String(data.uid || d.id),
            email: String(data.email || ''),
            displayName: String(data.displayName || ''),
            photoURL: String(data.photoURL || ''),
            role: (data.role as UserRole) || 'customer',
            isBlocked: Boolean(data.isBlocked),
            createdAt: timestampToIso(data.createdAt),
            updatedAt: timestampToIso(data.updatedAt),
          };
        })
        .sort((a, b) => a.email.localeCompare(b.email));
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) {
          onError(wrapped);
        }
      }
    }
  );
}

export async function updateUserByAdminInFirestore(
  targetUid: string,
  patch: { role?: UserRole; isBlocked?: boolean },
  targetEmail?: string
): Promise<void> {
  const path = `users/${targetUid}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'users', targetUid), {
      ...patch,
      updatedAt: serverTimestamp(),
    });
    if (patch.role === 'admin' && targetEmail) {
      batch.set(doc(db, 'admins', targetUid), {
        uid: targetUid,
        email: targetEmail.slice(0, 160),
        grantedAt: serverTimestamp(),
      });
    } else if (patch.role && patch.role !== 'admin') {
      batch.delete(doc(db, 'admins', targetUid));
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeCategories(
  onData: (categories: MarketplaceCategory[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = 'categories';
  const q = query(collection(db, path), limit(50));

  return onSnapshot(
    q,
    (snapshot) => {
      const list: MarketplaceCategory[] = snapshot.docs
        .map((d) => {
          const data = d.data();
          return {
            id: String(data.id || d.id),
            name: String(data.name || ''),
            labelBn: data.labelBn ? String(data.labelBn) : '',
          };
        })
        .sort((a, b) => a.name.localeCompare(b.name));
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) {
          onError(wrapped);
        }
      }
    }
  );
}

export async function saveCategoryInFirestore(
  cat: MarketplaceCategory
): Promise<void> {
  const id = sanitizeId(cat.id || cat.name.toLowerCase(), `cat-${Date.now()}`);
  const path = `categories/${id}`;
  try {
    await setDoc(doc(db, 'categories', id), {
      id,
      name: String(cat.name || '').trim().slice(0, 60),
      labelBn: String(cat.labelBn || '').trim().slice(0, 60),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteCategoryInFirestore(catId: string): Promise<void> {
  const path = `categories/${catId}`;
  try {
    await deleteDoc(doc(db, 'categories', catId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ===== MULTI-DISTRICT & SERVICE AREA SUBSCRIPTIONS & ADMIN CRUD =====

export function subscribeDistricts(
  onData: (districts: ServiceDistrict[], fromServerEmpty: boolean) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = 'districts';
  const q = query(collection(db, path), limit(100));

  return onSnapshot(
    q,
    (snapshot) => {
      const list: ServiceDistrict[] = snapshot.docs
        .map((d) => {
          const data = d.data();
          return {
            id: String(data.id || d.id),
            name: String(data.name || ''),
            nameBn: String(data.nameBn || ''),
            state: String(data.state || 'West Bengal'),
            enabled: data.enabled !== false,
            sortOrder: Number(data.sortOrder || 0),
            updatedAt: timestampToIso(data.updatedAt),
          };
        })
        .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
      onData(list, snapshot.empty && !snapshot.metadata.fromCache);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) {
          onError(wrapped);
        }
      }
    }
  );
}

export function subscribeAreas(
  onData: (areas: ServiceArea[], fromServerEmpty: boolean) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = 'areas';
  const q = query(collection(db, path), limit(300));

  return onSnapshot(
    q,
    (snapshot) => {
      const list: ServiceArea[] = snapshot.docs
        .map((d) => {
          const data = d.data();
          return {
            id: String(data.id || d.id),
            districtId: String(data.districtId || ''),
            districtName: String(data.districtName || ''),
            blockName: data.blockName ? String(data.blockName) : '',
            blockNameBn: data.blockNameBn ? String(data.blockNameBn) : '',
            areaType:
              data.areaType === 'village' || data.areaType === 'town'
                ? data.areaType
                : 'area',
            name: String(data.name || ''),
            nameBn: String(data.nameBn || ''),
            pincode: String(data.pincode || ''),
            lat: typeof data.lat === 'number' ? data.lat : undefined,
            lng: typeof data.lng === 'number' ? data.lng : undefined,
            enabled: data.enabled !== false,
            sortOrder: Number(data.sortOrder || 0),
            updatedAt: timestampToIso(data.updatedAt),
          };
        })
        .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
      onData(list, snapshot.empty && !snapshot.metadata.fromCache);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) {
          onError(wrapped);
        }
      }
    }
  );
}

export async function saveDistrictInFirestore(
  district: ServiceDistrict
): Promise<string> {
  const id = sanitizeId(
    district.id || district.name.toLowerCase(),
    `dist-${Date.now()}`
  );
  const path = `districts/${id}`;
  try {
    await setDoc(doc(db, 'districts', id), {
      id,
      name: String(district.name || '').trim().slice(0, 80),
      nameBn: String(district.nameBn || '').trim().slice(0, 80),
      state: String(district.state || 'West Bengal').trim().slice(0, 80),
      enabled: district.enabled !== false,
      sortOrder: Math.max(0, Math.min(1000, Math.round(district.sortOrder || 0))),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteDistrictInFirestore(
  districtId: string
): Promise<void> {
  const path = `districts/${districtId}`;
  try {
    const areaSnap = await getDocs(
      query(
        collection(db, 'areas'),
        where('districtId', '==', districtId),
        limit(300)
      )
    );
    const batch = writeBatch(db);
    areaSnap.docs.forEach((d) => batch.delete(d.ref));
    batch.delete(doc(db, 'districts', districtId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveServiceAreaInFirestore(
  area: ServiceArea
): Promise<string> {
  const id = sanitizeId(
    area.id || `${area.districtId}-${area.name.toLowerCase()}`,
    `area-${Date.now()}`
  );
  const path = `areas/${id}`;
  const optionalCoords: Record<string, unknown> = {};
  if (typeof area.lat === 'number' && Number.isFinite(area.lat) && area.lat >= -90 && area.lat <= 90) {
    optionalCoords.lat = area.lat;
  }
  if (typeof area.lng === 'number' && Number.isFinite(area.lng) && area.lng >= -180 && area.lng <= 180) {
    optionalCoords.lng = area.lng;
  }
  try {
    await setDoc(doc(db, 'areas', id), {
      id,
      districtId: sanitizeId(area.districtId, ''),
      districtName: String(area.districtName || '').trim().slice(0, 80),
      blockName: String(area.blockName || '').trim().slice(0, 80),
      blockNameBn: String(area.blockNameBn || '').trim().slice(0, 80),
      areaType:
        area.areaType === 'village' || area.areaType === 'town'
          ? area.areaType
          : 'area',
      name: String(area.name || '').trim().slice(0, 80),
      nameBn: String(area.nameBn || '').trim().slice(0, 80),
      pincode: String(area.pincode || '').trim().slice(0, 10),
      ...optionalCoords,
      enabled: area.enabled !== false,
      sortOrder: Math.max(0, Math.min(1000, Math.round(area.sortOrder || 0))),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteServiceAreaInFirestore(areaId: string): Promise<void> {
  const path = `areas/${areaId}`;
  try {
    await deleteDoc(doc(db, 'areas', areaId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function seedDefaultLocationsInFirestore(): Promise<void> {
  const path = 'districts(seed)';
  try {
    const distBatch = writeBatch(db);
    for (const dist of DEFAULT_DISTRICTS) {
      distBatch.set(doc(db, 'districts', dist.id), {
        id: dist.id,
        name: dist.name,
        nameBn: dist.nameBn || '',
        state: dist.state || 'West Bengal',
        enabled: dist.enabled,
        sortOrder: dist.sortOrder,
        updatedAt: serverTimestamp(),
      });
    }
    await distBatch.commit();

    const areaBatch = writeBatch(db);
    for (const area of DEFAULT_AREAS) {
      areaBatch.set(doc(db, 'areas', area.id), {
        id: area.id,
        districtId: area.districtId,
        districtName: area.districtName,
        blockName: area.blockName || '',
        blockNameBn: area.blockNameBn || '',
        areaType: area.areaType || 'area',
        name: area.name,
        nameBn: area.nameBn || '',
        pincode: area.pincode || '',
        enabled: area.enabled,
        sortOrder: area.sortOrder,
        updatedAt: serverTimestamp(),
      });
    }
    await areaBatch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveUserSelectedLocationInFirestore(
  uid: string,
  loc: UserSelectedLocation
): Promise<void> {
  if (!uid) return;
  try {
    const userRef = doc(db, 'users', uid);
    const snap = await getDoc(userRef);
    if (!snap.exists()) return;
    await updateDoc(userRef, {
      selectedLocation: {
        districtId: sanitizeId(loc.districtId, 'murshidabad'),
        districtName: String(loc.districtName || '').trim().slice(0, 80),
        areaId: sanitizeId(loc.areaId, 'all'),
        areaName: String(loc.areaName || 'All areas').trim().slice(0, 80),
      },
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    console.warn('Could not sync user selectedLocation:', err);
  }
}

export async function getUserSelectedLocationFromFirestore(
  uid: string
): Promise<UserSelectedLocation | null> {
  if (!uid) return null;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return null;
    const raw = snap.data()?.selectedLocation as
      | Partial<UserSelectedLocation>
      | undefined;
    if (
      raw &&
      typeof raw.districtId === 'string' &&
      raw.districtId &&
      typeof raw.districtName === 'string' &&
      raw.districtName &&
      typeof raw.areaId === 'string' &&
      raw.areaId &&
      typeof raw.areaName === 'string' &&
      raw.areaName
    ) {
      return {
        districtId: raw.districtId,
        districtName: raw.districtName,
        areaId: raw.areaId,
        areaName: raw.areaName,
      };
    }
  } catch {
    // non-fatal
  }
  return null;
}

function sanitizeHomepagePayload(
  raw: HomepageConfig,
  docId: 'homepage_published' | 'homepage_draft',
  user: User,
  publishedAtIso?: string
) {
  const normalized = normalizeHomepageConfig(raw, docId);
  const safeUrl = (v: string | undefined) =>
    String(v || '').trim().slice(0, MAX_IMAGE_LEN);
  const safeStr = (v: string | undefined, max = 240) =>
    String(v || '').trim().slice(0, max);

  const sections = normalized.sections.slice(0, 40).map((s, idx) => ({
    id: sanitizeId(s.id, `sec-${idx + 1}`),
    type: s.type,
    builtinKey: s.builtinKey || '',
    label: safeStr(s.label, 100) || `Section ${idx + 1}`,
    enabled: s.enabled !== false,
    visible: s.visible !== false,
    order: idx + 1,
    title: safeStr(s.title, 140),
    titleBn: safeStr(s.titleBn, 140),
    subtitle: safeStr(s.subtitle, 240),
    subtitleBn: safeStr(s.subtitleBn, 240),
    badgeText: safeStr(s.badgeText, 60),
    badgeTextBn: safeStr(s.badgeTextBn, 60),
    imageUrl: safeUrl(s.imageUrl),
    imageStoragePath: safeStr(s.imageStoragePath, 300),
    ctaLabel: safeStr(s.ctaLabel, 60),
    ctaLabelBn: safeStr(s.ctaLabelBn, 60),
    ctaTarget: s.ctaTarget || 'shops',
    ctaShopId: safeStr(s.ctaShopId, 128),
    maxItems:
      typeof s.maxItems === 'number' && s.maxItems > 0
        ? Math.min(40, Math.round(s.maxItems))
        : 0,
    selectedShopIds: (s.selectedShopIds || []).slice(0, 50).map((id) => sanitizeId(id, 'shop')),
    selectedProductKeys: (s.selectedProductKeys || []).slice(0, 50).map((k) => safeStr(k, 256)),
    customBlocks: (s.customBlocks || []).slice(0, 12).map((b, bIdx) => ({
      id: sanitizeId(b.id, `blk-${bIdx + 1}`),
      title: safeStr(b.title, 120),
      titleBn: safeStr(b.titleBn, 120),
      description: safeStr(b.description, 240),
      descriptionBn: safeStr(b.descriptionBn, 240),
      badge: safeStr(b.badge, 40),
      badgeBn: safeStr(b.badgeBn, 40),
    })),
    featureFlags: s.featureFlags || {},
  }));

  const banners = normalized.banners.slice(0, 20).map((b, idx) => ({
    id: sanitizeId(b.id, `banner-${idx + 1}`),
    title: safeStr(b.title, 140),
    titleBn: safeStr(b.titleBn, 140),
    subtitle: safeStr(b.subtitle, 240),
    subtitleBn: safeStr(b.subtitleBn, 240),
    badge: safeStr(b.badge, 60),
    badgeBn: safeStr(b.badgeBn, 60),
    imageUrl: safeUrl(b.imageUrl),
    imageStoragePath: safeStr(b.imageStoragePath, 300),
    ctaLabel: safeStr(b.ctaLabel, 60),
    ctaLabelBn: safeStr(b.ctaLabelBn, 60),
    ctaTarget: b.ctaTarget || 'shops',
    ctaShopId: safeStr(b.ctaShopId, 128),
    enabled: b.enabled !== false,
    order: idx + 1,
    startsAt: safeStr(b.startsAt, 64),
    endsAt: safeStr(b.endsAt, 64),
  }));

  const announcements = normalized.announcements.slice(0, 30).map((a, idx) => ({
    id: sanitizeId(a.id, `ann-${idx + 1}`),
    title: safeStr(a.title, 120),
    titleBn: safeStr(a.titleBn, 120),
    message: safeStr(a.message, 320),
    messageBn: safeStr(a.messageBn, 320),
    badge: safeStr(a.badge, 48),
    badgeBn: safeStr(a.badgeBn, 48),
    tone: a.tone === 'amber' || a.tone === 'emerald' ? a.tone : 'green',
    enabled: a.enabled !== false,
    startsAt: safeStr(a.startsAt, 64),
    endsAt: safeStr(a.endsAt, 64),
    ctaLabel: safeStr(a.ctaLabel, 60),
    ctaLabelBn: safeStr(a.ctaLabelBn, 60),
    ctaTarget: a.ctaTarget || 'shops',
    ctaShopId: safeStr(a.ctaShopId, 128),
  }));

  const popularCategories = normalized.popularCategories.slice(0, 40).map((c, idx) => ({
    id: sanitizeId(c.id, `cat-${idx + 1}`),
    categoryKey: safeStr(c.categoryKey, 60) || 'All',
    label: safeStr(c.label, 60),
    labelBn: safeStr(c.labelBn, 60),
    imageUrl: safeUrl(c.imageUrl),
    enabled: c.enabled !== false,
    popular: c.popular !== false,
    order: idx + 1,
  }));

  const cleanCustomFeatures: Record<string, boolean> = {};
  for (const [k, v] of Object.entries(normalized.features.customFeatures || {}).slice(0, 30)) {
    const key = sanitizeId(k, 'feat');
    cleanCustomFeatures[key] = Boolean(v);
  }

  return {
    id: docId,
    version: Math.max(1, Math.min(1000, Math.round(normalized.version || 1))),
    hero: {
      kicker: safeStr(normalized.hero.kicker, 120),
      kickerBn: safeStr(normalized.hero.kickerBn, 120),
      title: safeStr(normalized.hero.title, 200),
      titleBn: safeStr(normalized.hero.titleBn, 200),
      subtitle: safeStr(normalized.hero.subtitle, 320),
      subtitleBn: safeStr(normalized.hero.subtitleBn, 320),
      imageUrl: safeUrl(normalized.hero.imageUrl),
      imageStoragePath: safeStr(normalized.hero.imageStoragePath, 300),
      primaryCtaLabel: safeStr(normalized.hero.primaryCtaLabel, 60),
      primaryCtaLabelBn: safeStr(normalized.hero.primaryCtaLabelBn, 60),
      secondaryCtaLabel: safeStr(normalized.hero.secondaryCtaLabel, 60),
      secondaryCtaLabelBn: safeStr(normalized.hero.secondaryCtaLabelBn, 60),
      showShopkeeperCta: normalized.hero.showShopkeeperCta !== false,
    },
    features: {
      showLocationSelector: normalized.features.showLocationSelector !== false,
      showRadiusSelector: normalized.features.showRadiusSelector !== false,
      showGlobalSearch: normalized.features.showGlobalSearch !== false,
      showAnnouncements: normalized.features.showAnnouncements !== false,
      showHeroBanner: normalized.features.showHeroBanner !== false,
      showHeroShopkeeperCta: normalized.features.showHeroShopkeeperCta !== false,
      showPromoBanners: normalized.features.showPromoBanners !== false,
      showOrderModeSelector: normalized.features.showOrderModeSelector !== false,
      showCategoryStrip: normalized.features.showCategoryStrip !== false,
      showFeaturedShops: normalized.features.showFeaturedShops !== false,
      showNearbyShops: normalized.features.showNearbyShops !== false,
      showRecommendedProducts: normalized.features.showRecommendedProducts !== false,
      showSpecialOffers: normalized.features.showSpecialOffers !== false,
      customFeatures: cleanCustomFeatures,
    },
    sections,
    banners,
    announcements,
    popularCategories,
    featuredShopIds: normalized.featuredShopIds.slice(0, 100).map((id) => safeStr(id, 128)),
    shopVisibilityMode: normalized.shopVisibilityMode,
    visibleShopIds: normalized.visibleShopIds.slice(0, 100).map((id) => safeStr(id, 128)),
    hiddenShopIds: normalized.hiddenShopIds.slice(0, 100).map((id) => safeStr(id, 128)),
    pinnedShopIds: normalized.pinnedShopIds.slice(0, 100).map((id) => safeStr(id, 128)),
    featuredProductKeys: normalized.featuredProductKeys.slice(0, 100).map((k) => safeStr(k, 256)),
    offerProductKeys: normalized.offerProductKeys.slice(0, 100).map((k) => safeStr(k, 256)),
    offerBannerText: safeStr(normalized.offerBannerText, 240),
    offerBannerTextBn: safeStr(normalized.offerBannerTextBn, 240),
    publishedAt: safeStr(publishedAtIso ?? normalized.publishedAt, 64),
    updatedByUid: user.uid,
    updatedByEmail: String(user.email || '').slice(0, 160),
    updatedAt: serverTimestamp(),
  };
}

export function subscribePublishedHomepageConfig(
  onData: (config: HomepageConfig) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = 'site_config/homepage_published';
  return onSnapshot(
    doc(db, 'site_config', 'homepage_published'),
    (snap) => {
      if (!snap.exists()) {
        onData(normalizeHomepageConfig(null, 'homepage_published'));
        return;
      }
      const data = snap.data() as Partial<HomepageConfig> & { updatedAt?: unknown };
      onData(
        normalizeHomepageConfig(
          {
            ...data,
            updatedAt: timestampToIso(data.updatedAt),
          },
          'homepage_published'
        )
      );
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) {
          onError(wrapped);
        }
      }
    }
  );
}

export function subscribeDraftHomepageConfig(
  onData: (config: HomepageConfig | null) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = 'site_config/homepage_draft';
  return onSnapshot(
    doc(db, 'site_config', 'homepage_draft'),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      const data = snap.data() as Partial<HomepageConfig> & { updatedAt?: unknown };
      onData(
        normalizeHomepageConfig(
          {
            ...data,
            updatedAt: timestampToIso(data.updatedAt),
          },
          'homepage_draft'
        )
      );
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) {
          onError(wrapped);
        }
      }
    }
  );
}

export async function saveHomepageDraftInFirestore(
  config: HomepageConfig,
  user: User
): Promise<void> {
  const path = 'site_config/homepage_draft';
  try {
    const payload = sanitizeHomepagePayload(config, 'homepage_draft', user);
    await setDoc(doc(db, 'site_config', 'homepage_draft'), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function publishHomepageConfigInFirestore(
  config: HomepageConfig,
  user: User
): Promise<string> {
  const path = 'site_config/homepage_published';
  try {
    const nowIso = new Date().toISOString().slice(0, 64);
    const nextVersion = Math.max(1, (config.version || 1) + 1);
    const versionedConfig: HomepageConfig = {
      ...config,
      version: nextVersion,
    };

    const batch = writeBatch(db);
    batch.set(
      doc(db, 'site_config', 'homepage_published'),
      sanitizeHomepagePayload(versionedConfig, 'homepage_published', user, nowIso)
    );
    batch.set(
      doc(db, 'site_config', 'homepage_draft'),
      sanitizeHomepagePayload(versionedConfig, 'homepage_draft', user, nowIso)
    );
    await batch.commit();
    return nowIso;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function revertHomepageDraftInFirestore(
  publishedConfig: HomepageConfig,
  user: User
): Promise<void> {
  const path = 'site_config/homepage_draft';
  try {
    const payload = sanitizeHomepagePayload(
      publishedConfig,
      'homepage_draft',
      user,
      publishedConfig.publishedAt
    );
    await setDoc(doc(db, 'site_config', 'homepage_draft'), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

