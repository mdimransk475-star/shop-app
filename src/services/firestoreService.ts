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
  APP_ADMIN_EMAIL,
  auth,
  db,
  handleFirestoreError,
  OperationType,
} from '../firebase';
import {
  AppUserProfile,
  MarketplaceCategory,
  OrderRecord,
  OrderStatus,
  ProductItem,
  Shop,
  ShopApprovalStatus,
  ShopCategory,
  UserRole,
} from '../types/parchi';
import { getProductImages, syncProductImageFields } from '../utils/helpers';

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
  return {
    id: sanitizeId(shop.id, 'shop'),
    name: String(shop.name || '').trim().slice(0, 120) || 'Village Shop',
    category: normalizeCategory(shop.category),
    distanceMeters: Math.max(
      1,
      Math.min(5000, Math.round(Number(shop.distanceMeters) || 300))
    ),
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
        .map((d) => {
          const data = d.data();
          return {
            id: String(data.id || d.id),
            name: String(data.name || ''),
            category: normalizeCategory(data.category),
            distanceMeters: Number(data.distanceMeters || 300),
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
    batch.update(shopRef, {
      name: String(shop.name || '').trim().slice(0, 120),
      category: normalizeCategory(shop.category),
      distanceMeters: Math.max(
        1,
        Math.min(5000, Math.round(Number(shop.distanceMeters) || 300))
      ),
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
