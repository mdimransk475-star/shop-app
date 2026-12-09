import {
  collection,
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
  Unsubscribe,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import { OrderRecord, ProductItem, Shop, ShopCategory } from '../types/parchi';

const MAX_IMAGE_LEN = 200000;
const VALID_CATEGORIES: ShopCategory[] = [
  'Kirana',
  'Vegetables',
  'Dairy',
  'Medicine',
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
  };
}

function buildProductPayload(
  shopId: string,
  ownerUid: string,
  item: ProductItem
) {
  const safeImage = String(item.imageUrl || '').trim();
  if (safeImage.length > MAX_IMAGE_LEN) {
    throw new Error(
      'Product image exceeds 200KB limit. Please use a smaller photo.'
    );
  }
  return {
    id: sanitizeId(item.id, 'item'),
    shopId: sanitizeId(shopId, 'shop'),
    ownerUid,
    name: String(item.name || '').trim().slice(0, 120),
    unit: String(item.unit || '').trim().slice(0, 60),
    price: Math.max(1, Math.min(1000000, Math.round(Number(item.price) || 1))),
    imageUrl: safeImage,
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
      const items: ProductItem[] = snapshot.docs
        .map((d) => {
          const data = d.data();
          return {
            id: String(data.id || d.id),
            shopId: String(data.shopId || shopId),
            ownerUid: String(data.ownerUid || ''),
            name: String(data.name || ''),
            unit: String(data.unit || ''),
            price: Number(data.price || 0),
            imageUrl: String(data.imageUrl || ''),
            inStock: data.inStock !== false,
          };
        })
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
      const orders: OrderRecord[] = snapshot.docs
        .map((d) => {
          const data = d.data();
          return {
            orderId: String(data.orderId || d.id),
            timestamp: String(data.timestamp || ''),
            channel: data.channel || 'whatsapp',
            shopId: String(data.shopId || ''),
            shopName: String(data.shopName || ''),
            shopOwnerUid: String(data.shopOwnerUid || ''),
            customerUid: String(data.customerUid || ''),
            customerName: String(data.customerName || ''),
            customerPhone: String(data.customerPhone || ''),
            customerLandmark: String(data.customerLandmark || ''),
            customerEmail: String(data.customerEmail || ''),
            items: Array.isArray(data.items) ? data.items : [],
            customParchi: String(data.customParchi || ''),
            total: Number(data.total || 0),
            totalDisplay: String(data.totalDisplay || ''),
            fullSlip: String(data.fullSlip || ''),
            syncedToFirestore: true,
          };
        })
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
    batch.set(shopRef, {
      ...buildShopPayload(shop, ownerUid, validItems.length),
      id: shopId,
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
    const safeImage = String(item.imageUrl || '').trim();
    if (safeImage.length > MAX_IMAGE_LEN) {
      throw new Error('Product image exceeds 200KB limit.');
    }
    const batch = writeBatch(db);
    batch.update(doc(db, 'shops', shopId, 'products', item.id), {
      name: String(item.name || '').trim().slice(0, 120),
      unit: String(item.unit || '').trim().slice(0, 60),
      price: Math.max(1, Math.min(1000000, Math.round(Number(item.price) || 1))),
      imageUrl: safeImage,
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
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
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
