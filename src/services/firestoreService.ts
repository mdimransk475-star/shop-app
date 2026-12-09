import { User } from 'firebase/auth';
import {
  collection,
  collectionGroup,
  deleteDoc,
  doc,
  getDoc,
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
} from '../config/appConfig';
import {
  APP_ADMIN_EMAIL,
  auth,
  db,
  handleFirestoreError,
  OperationType,
} from '../firebase';
import {
  AppUserProfile,
  HomepageConfig,
  MarketplaceCategory,
  OrderRecord,
  OrderStatus,
  ProductItem,
  ServiceArea,
  ServiceDistrict,
  Shop,
  ShopApprovalStatus,
  ShopCategory,
  UserRole,
  UserSelectedLocation,
} from '../types/parchi';
import { getProductImages, syncProductImageFields } from '../utils/helpers';
import { normalizeHomepageConfig } from '../utils/homepageConfig';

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
    total: Number(data.total || 0),
    totalDisplay: String(data.totalDisplay || ''),
    fullSlip: String(data.fullSlip || ''),
    status: normalizeOrderStatus(data.status),
    statusUpdatedAt: String(
      data.statusUpdatedAt || timestampToIso(data.updatedAt) || data.timestamp || ''
    ),
    syncedToFirestore: true,
  };
}

function buildShopPayload(shop: Shop, ownerUid: string, itemCount: number) {
  const districtId = sanitizeId(shop.districtId || '', '');
  const areaId = sanitizeId(shop.areaId || '', '');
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
    ...(areaId ? { areaId } : {}),
    ...(shop.areaName
      ? { areaName: String(shop.areaName).trim().slice(0, 80) }
      : {}),
    landmark: String(shop.landmark || '').trim().slice(0, 160),
    deliveryInfo: String(shop.deliveryInfo || '').trim().slice(0, 120),
    whatsapp: String(shop.whatsapp || '').replace(/\D/g, '').slice(0, 12),
    email: String(shop.email || '').trim().slice(0, 120),
    ownerUid,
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
    areaId: data.areaId ? String(data.areaId) : '',
    areaName: data.areaName ? String(data.areaName) : '',
    landmark: String(data.landmark || ''),
    deliveryInfo: String(data.deliveryInfo || ''),
    whatsapp: String(data.whatsapp || ''),
    email: String(data.email || ''),
    ownerUid: String(data.ownerUid || ''),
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
  const q = query(collectionGroup(db, 'products'), limit(150));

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
  const path = 'orders';
  const q = query(
    collection(db, path),
    where('customerUid', '==', customerUid),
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
      pin: String(pin).trim().slice(0, 8),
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
      landmark: String(shop.landmark || '').trim().slice(0, 160),
      deliveryInfo: String(shop.deliveryInfo || '').trim().slice(0, 120),
      whatsapp: String(shop.whatsapp || '').replace(/\D/g, '').slice(0, 12),
      email: String(shop.email || '').trim().slice(0, 120),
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
      if (existingSecret.exists()) {
        batch.update(secretRef, {
          pin: newPin,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(secretRef, {
          pin: newPin,
          ownerUid: shop.ownerUid || auth.currentUser?.uid || '',
          updatedAt: serverTimestamp(),
        });
      }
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
  const path = `shops/${shopId}/secrets/pin`;
  try {
    const snap = await getDoc(doc(db, 'shops', shopId, 'secrets', 'pin'));
    if (!snap.exists()) return false;
    return String(snap.data()?.pin || '') === enteredPin.trim();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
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
      total: Math.max(0, Number(order.total || 0)),
      totalDisplay: String(order.totalDisplay || '').trim().slice(0, 120),
      fullSlip: String(order.fullSlip || '').trim().slice(0, 5000),
      status: 'placed',
      statusUpdatedAt: new Date().toISOString().slice(0, 64),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateOrderStatusInFirestore(
  orderId: string,
  status: OrderStatus
): Promise<void> {
  const path = `orders/${orderId}`;
  try {
    await updateDoc(doc(db, 'orders', orderId), {
      status,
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
  preferredRole?: 'customer' | 'shopkeeper'
): Promise<void> {
  if (!user.emailVerified) return;
  const path = `users/${user.uid}`;
  try {
    const userRef = doc(db, 'users', user.uid);
    const snap = await getDoc(userRef);
    const displayName =
      String(user.displayName || user.email?.split('@')[0] || 'User')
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
            name: String(data.name || ''),
            nameBn: String(data.nameBn || ''),
            pincode: String(data.pincode || ''),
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
  try {
    await setDoc(doc(db, 'areas', id), {
      id,
      districtId: sanitizeId(area.districtId, ''),
      districtName: String(area.districtName || '').trim().slice(0, 80),
      name: String(area.name || '').trim().slice(0, 80),
      nameBn: String(area.nameBn || '').trim().slice(0, 80),
      pincode: String(area.pincode || '').trim().slice(0, 10),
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

