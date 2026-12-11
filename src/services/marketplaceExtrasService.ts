import {
  collection,
  deleteDoc,
  doc,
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
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  AppNotification,
  FavoriteItem,
  NotificationCategory,
  Offer,
  Review,
  Screen,
} from '../types/parchi';
import { sanitizeId } from './firestoreService';

const MAX_IMAGE_LEN = 200000;

function tsToIso(val: unknown): string {
  if (!val) return '';
  if (val instanceof Timestamp) return val.toDate().toISOString();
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

// ===== 1. VERIFIED 5-STAR REVIEWS (/reviews/{reviewId}) =====

function mapDocToReview(id: string, d: Record<string, unknown>): Review {
  return {
    id: String(d.id || id),
    targetType: d.targetType === 'product' ? 'product' : 'shop',
    targetId: String(d.targetId || ''),
    shopId: String(d.shopId || ''),
    productId: d.productId ? String(d.productId) : undefined,
    orderId: String(d.orderId || ''),
    customerUid: String(d.customerUid || ''),
    customerName: String(d.customerName || 'Customer'),
    rating: Math.max(1, Math.min(5, Math.round(Number(d.rating) || 5))),
    comment: String(d.comment || ''),
    createdAt: tsToIso(d.createdAt),
    updatedAt: tsToIso(d.updatedAt),
  };
}

export function subscribeAllReviews(
  onData: (reviews: Review[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = 'reviews';
  const q = query(collection(db, path), limit(300));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => mapDocToReview(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) onError(wrapped);
      }
    }
  );
}

export async function submitVerifiedReviewInFirestore(input: {
  targetType: 'shop' | 'product';
  shopId: string;
  productId?: string;
  orderId: string;
  customerUid: string;
  customerName: string;
  rating: number;
  comment: string;
}): Promise<string> {
  const cleanOrderId = sanitizeId(input.orderId);
  const cleanShopId = sanitizeId(input.shopId);
  const cleanProductId = input.productId ? sanitizeId(input.productId) : '';
  const targetId = input.targetType === 'product' ? cleanProductId : cleanShopId;
  const reviewId = sanitizeId(
    input.targetType === 'product'
      ? `${cleanOrderId}_product_${cleanProductId}`
      : `${cleanOrderId}_shop_${cleanShopId}`
  );
  const path = `reviews/${reviewId}`;

  try {
    await setDoc(doc(db, 'reviews', reviewId), {
      id: reviewId,
      targetType: input.targetType,
      targetId,
      shopId: cleanShopId,
      ...(input.targetType === 'product' && cleanProductId
        ? { productId: cleanProductId }
        : {}),
      orderId: cleanOrderId,
      customerUid: sanitizeId(input.customerUid),
      customerName: String(input.customerName || 'Customer').trim().slice(0, 120) || 'Customer',
      rating: Math.max(1, Math.min(5, Math.round(Number(input.rating) || 5))),
      comment: String(input.comment || '').trim().slice(0, 800),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return reviewId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteReviewInFirestore(reviewId: string): Promise<void> {
  const cleanId = sanitizeId(reviewId);
  try {
    await deleteDoc(doc(db, 'reviews', cleanId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `reviews/${cleanId}`);
  }
}

// ===== 2. TIMED OFFERS & DISCOUNTS (/offers/{offerId}) =====

function mapDocToOffer(id: string, d: Record<string, unknown>): Offer {
  return {
    id: String(d.id || id),
    shopId: String(d.shopId || ''),
    shopName: String(d.shopName || ''),
    shopOwnerUid: String(d.shopOwnerUid || ''),
    scopeType: d.scopeType === 'product' ? 'product' : 'shop',
    productId: d.productId ? String(d.productId) : undefined,
    productName: d.productName ? String(d.productName) : undefined,
    title: String(d.title || ''),
    titleBn: d.titleBn ? String(d.titleBn) : undefined,
    description: d.description ? String(d.description) : undefined,
    descriptionBn: d.descriptionBn ? String(d.descriptionBn) : undefined,
    badgeText: d.badgeText ? String(d.badgeText) : undefined,
    discountType: d.discountType === 'flat' ? 'flat' : 'percent',
    discountValue: Number(d.discountValue || 0),
    maxDiscountAmount:
      typeof d.maxDiscountAmount === 'number' && d.maxDiscountAmount > 0
        ? d.maxDiscountAmount
        : undefined,
    minOrderAmount:
      typeof d.minOrderAmount === 'number' && d.minOrderAmount > 0
        ? d.minOrderAmount
        : undefined,
    startsAt: String(d.startsAt || ''),
    endsAt: String(d.endsAt || ''),
    enabled: d.enabled !== false,
    imageUrl: d.imageUrl ? String(d.imageUrl) : undefined,
    imageStoragePath: d.imageStoragePath ? String(d.imageStoragePath) : undefined,
    createdByUid: String(d.createdByUid || ''),
    createdAt: tsToIso(d.createdAt),
    updatedAt: tsToIso(d.updatedAt),
  };
}

export function subscribeAllOffers(
  onData: (offers: Offer[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = 'offers';
  const q = query(collection(db, path), limit(200));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => mapDocToOffer(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) onError(wrapped);
      }
    }
  );
}

export async function saveOfferInFirestore(
  offer: Omit<Offer, 'createdAt' | 'updatedAt'>,
  isExisting: boolean
): Promise<string> {
  const offerId = sanitizeId(
    offer.id || `offer_${offer.shopId}_${Date.now().toString(36)}`
  );
  const path = `offers/${offerId}`;
  const cleanProductId = offer.scopeType === 'product' && offer.productId ? sanitizeId(offer.productId) : '';
  const sharedFields = {
    scopeType: offer.scopeType === 'product' ? 'product' : 'shop',
    ...(cleanProductId ? { productId: cleanProductId } : {}),
    ...(offer.scopeType === 'product' && offer.productName
      ? { productName: String(offer.productName).trim().slice(0, 120) }
      : {}),
    title: String(offer.title || '').trim().slice(0, 120),
    titleBn: String(offer.titleBn || '').trim().slice(0, 120),
    description: String(offer.description || '').trim().slice(0, 400),
    descriptionBn: String(offer.descriptionBn || '').trim().slice(0, 400),
    badgeText: String(offer.badgeText || '').trim().slice(0, 40),
    discountType: offer.discountType === 'flat' ? 'flat' : 'percent',
    discountValue: Math.max(1, Math.min(100000, Math.round(Number(offer.discountValue) || 1))),
    maxDiscountAmount: Math.max(0, Math.min(100000, Math.round(Number(offer.maxDiscountAmount) || 0))),
    minOrderAmount: Math.max(0, Math.min(100000, Math.round(Number(offer.minOrderAmount) || 0))),
    startsAt: String(offer.startsAt || '').slice(0, 64),
    endsAt: String(offer.endsAt || '').slice(0, 64),
    enabled: offer.enabled !== false,
    imageUrl: String(offer.imageUrl || '').slice(0, MAX_IMAGE_LEN),
    imageStoragePath: String(offer.imageStoragePath || '').slice(0, 300),
    updatedAt: serverTimestamp(),
  };

  try {
    if (isExisting) {
      await updateDoc(doc(db, 'offers', offerId), sharedFields);
    } else {
      await setDoc(doc(db, 'offers', offerId), {
        id: offerId,
        shopId: sanitizeId(offer.shopId),
        shopName: String(offer.shopName || '').trim().slice(0, 120),
        shopOwnerUid: sanitizeId(offer.shopOwnerUid),
        createdByUid: sanitizeId(offer.createdByUid),
        ...sharedFields,
        createdAt: serverTimestamp(),
      });
    }
    return offerId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function toggleOfferEnabledInFirestore(
  offerId: string,
  enabled: boolean
): Promise<void> {
  const cleanId = sanitizeId(offerId);
  try {
    await updateDoc(doc(db, 'offers', cleanId), {
      enabled,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `offers/${cleanId}`);
  }
}

export async function deleteOfferInFirestore(offerId: string): Promise<void> {
  const cleanId = sanitizeId(offerId);
  try {
    await deleteDoc(doc(db, 'offers', cleanId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `offers/${cleanId}`);
  }
}

// ===== 3. USER FAVORITES (/users/{userId}/favorites/{favId}) =====

export function buildFavoriteId(
  targetType: 'shop' | 'product',
  shopId: string,
  productId?: string
): string {
  return targetType === 'product' && productId
    ? sanitizeId(`prod_${shopId}_${productId}`)
    : sanitizeId(`shop_${shopId}`);
}

export function subscribeUserFavorites(
  userId: string,
  onData: (favorites: FavoriteItem[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const cleanUid = sanitizeId(userId);
  const path = `users/${cleanUid}/favorites`;
  return onSnapshot(
    query(collection(db, 'users', cleanUid, 'favorites'), limit(200)),
    (snap) => {
      const list = snap.docs
        .map((d) => {
          const data = d.data() as Record<string, unknown>;
          return {
            id: String(data.id || d.id),
            userId: String(data.userId || cleanUid),
            targetType: data.targetType === 'product' ? ('product' as const) : ('shop' as const),
            shopId: String(data.shopId || ''),
            productId: data.productId ? String(data.productId) : undefined,
            title: String(data.title || ''),
            subtitle: data.subtitle ? String(data.subtitle) : undefined,
            imageUrl: data.imageUrl ? String(data.imageUrl) : undefined,
            createdAt: tsToIso(data.createdAt),
          };
        })
        .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) onError(wrapped);
      }
    }
  );
}

export async function toggleFavoriteInFirestore(input: {
  userId: string;
  currentlyFavorited: boolean;
  targetType: 'shop' | 'product';
  shopId: string;
  productId?: string;
  title: string;
  subtitle?: string;
  imageUrl?: string;
}): Promise<boolean> {
  const cleanUid = sanitizeId(input.userId);
  const favId = buildFavoriteId(input.targetType, input.shopId, input.productId);
  const path = `users/${cleanUid}/favorites/${favId}`;
  try {
    if (input.currentlyFavorited) {
      await deleteDoc(doc(db, 'users', cleanUid, 'favorites', favId));
      return false;
    }
    await setDoc(doc(db, 'users', cleanUid, 'favorites', favId), {
      id: favId,
      userId: cleanUid,
      targetType: input.targetType,
      shopId: sanitizeId(input.shopId),
      ...(input.targetType === 'product' && input.productId
        ? { productId: sanitizeId(input.productId) }
        : {}),
      title: String(input.title || '').trim().slice(0, 120) || 'Saved Item',
      subtitle: String(input.subtitle || '').trim().slice(0, 160),
      imageUrl: String(input.imageUrl || '').slice(0, MAX_IMAGE_LEN),
      createdAt: serverTimestamp(),
    });
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// ===== 4. IN-APP NOTIFICATIONS (/users/{userId}/notifications/{notifId}) =====

export function subscribeUserNotifications(
  userId: string,
  onData: (notifications: AppNotification[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const cleanUid = sanitizeId(userId);
  const path = `users/${cleanUid}/notifications`;
  return onSnapshot(
    query(collection(db, 'users', cleanUid, 'notifications'), limit(100)),
    (snap) => {
      const list = snap.docs
        .map((d) => {
          const data = d.data() as Record<string, unknown>;
          return {
            id: String(data.id || d.id),
            userId: String(data.userId || cleanUid),
            actorUid: String(data.actorUid || ''),
            category:
              data.category === 'ride' ||
              data.category === 'offer' ||
              data.category === 'system'
                ? (data.category as NotificationCategory)
                : ('order' as const),
            title: String(data.title || ''),
            titleBn: data.titleBn ? String(data.titleBn) : undefined,
            message: String(data.message || ''),
            messageBn: data.messageBn ? String(data.messageBn) : undefined,
            targetScreen: data.targetScreen ? (String(data.targetScreen) as Screen) : undefined,
            targetEntityId: data.targetEntityId ? String(data.targetEntityId) : undefined,
            isRead: Boolean(data.isRead),
            readAt: data.readAt ? String(data.readAt) : undefined,
            createdAt: tsToIso(data.createdAt),
          };
        })
        .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) onError(wrapped);
      }
    }
  );
}

/**
 * Best-effort notification writer triggered by real order/ride business actions.
 * Never throws so primary order/ride transactions don't break if recipient ID doesn't exist.
 */
export async function sendInAppNotificationSafe(input: {
  recipientUid: string;
  actorUid: string;
  category: NotificationCategory;
  title: string;
  titleBn?: string;
  message: string;
  messageBn?: string;
  targetScreen?: Screen;
  targetEntityId?: string;
}): Promise<void> {
  if (!input.recipientUid || !input.actorUid) return;
  const cleanUid = sanitizeId(input.recipientUid, '');
  const cleanActor = sanitizeId(input.actorUid, '');
  if (!cleanUid || !cleanActor) return;

  const notifId = sanitizeId(
    `notif_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`
  );
  try {
    await setDoc(doc(db, 'users', cleanUid, 'notifications', notifId), {
      id: notifId,
      userId: cleanUid,
      actorUid: cleanActor,
      category: input.category,
      title: String(input.title || '').trim().slice(0, 120),
      titleBn: String(input.titleBn || '').trim().slice(0, 120),
      message: String(input.message || '').trim().slice(0, 400),
      messageBn: String(input.messageBn || '').trim().slice(0, 400),
      targetScreen: String(input.targetScreen || '').slice(0, 40),
      targetEntityId: String(input.targetEntityId || '').slice(0, 128),
      isRead: false,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    console.warn('Non-blocking notification skipped:', err);
  }
}

export async function markNotificationReadInFirestore(
  userId: string,
  notifId: string
): Promise<void> {
  const cleanUid = sanitizeId(userId);
  const cleanId = sanitizeId(notifId);
  try {
    await updateDoc(doc(db, 'users', cleanUid, 'notifications', cleanId), {
      isRead: true,
      readAt: new Date().toISOString().slice(0, 64),
    });
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `users/${cleanUid}/notifications/${cleanId}`
    );
  }
}

export async function markAllNotificationsReadInFirestore(
  userId: string,
  unreadIds: string[]
): Promise<void> {
  if (unreadIds.length === 0) return;
  const cleanUid = sanitizeId(userId);
  const nowIso = new Date().toISOString().slice(0, 64);
  try {
    const batch = writeBatch(db);
    for (const id of unreadIds.slice(0, 100)) {
      batch.update(doc(db, 'users', cleanUid, 'notifications', sanitizeId(id)), {
        isRead: true,
        readAt: nowIso,
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${cleanUid}/notifications`);
  }
}

export async function deleteNotificationInFirestore(
  userId: string,
  notifId: string
): Promise<void> {
  const cleanUid = sanitizeId(userId);
  const cleanId = sanitizeId(notifId);
  try {
    await deleteDoc(doc(db, 'users', cleanUid, 'notifications', cleanId));
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.DELETE,
      `users/${cleanUid}/notifications/${cleanId}`
    );
  }
}
