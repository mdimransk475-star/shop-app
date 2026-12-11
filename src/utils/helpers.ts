import {
  DEFAULT_SELECTED_LOCATION,
  DEFAULT_SHOPS,
  EMAILJS_CONFIG,
  MAX_PRODUCT_IMAGES,
  STORAGE_KEYS,
} from '../config/appConfig';
import {
  CartByShop,
  CartLine,
  CustomerDetails,
  Language,
  OrderChannel,
  OrderMode,
  OrderRecord,
  OrderStatus,
  ParchiByShop,
  ProductImage,
  ProductItem,
  ServiceArea,
  Shop,
  UserSelectedLocation,
} from '../types/parchi';

declare global {
  interface Window {
    emailjs?: {
      init: (opts: { publicKey: string }) => void;
      send: (
        serviceId: string,
        templateId: string,
        templateParams: Record<string, string>
      ) => Promise<unknown>;
    };
  }
}

export function loadShops(): Shop[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.SHOPS);
    if (raw !== null) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed;
      }
    }
  } catch (err) {
    console.warn('Could not read shops from localStorage:', err);
  }
  return JSON.parse(JSON.stringify(DEFAULT_SHOPS));
}

export function saveShops(shops: Shop[]): { ok: boolean; error?: string } {
  try {
    localStorage.setItem(STORAGE_KEYS.SHOPS, JSON.stringify(shops));
    return { ok: true };
  } catch (err) {
    console.warn('localStorage quota or save error:', err);
    return {
      ok: false,
      error: 'Storage limit reached! Try removing or using smaller product images.',
    };
  }
}

export function getOrdersStorageKey(uid?: string | null): string {
  const cleanUid = typeof uid === 'string' ? uid.trim() : '';
  return cleanUid
    ? `${STORAGE_KEYS.ORDERS}_${cleanUid}`
    : `${STORAGE_KEYS.ORDERS}_guest`;
}

export function loadOrders(uid?: string | null): OrderRecord[] {
  try {
    const cleanUid = typeof uid === 'string' ? uid.trim() : '';
    // Scrub legacy unscoped orders key so unattributed cached orders never leak across accounts
    if (localStorage.getItem(STORAGE_KEYS.ORDERS) !== null) {
      localStorage.removeItem(STORAGE_KEYS.ORDERS);
    }
    const raw = localStorage.getItem(getOrdersStorageKey(cleanUid));
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.filter((entry: OrderRecord) =>
          cleanUid
            ? Boolean(entry && entry.customerUid === cleanUid)
            : Boolean(entry && !entry.customerUid)
        );
      }
    }
  } catch (err) {
    console.warn('Could not load orders:', err);
  }
  return [];
}

export function saveOrders(
  orders: OrderRecord[],
  uid?: string | null
): boolean {
  try {
    const cleanUid = typeof uid === 'string' ? uid.trim() : '';
    if (localStorage.getItem(STORAGE_KEYS.ORDERS) !== null) {
      localStorage.removeItem(STORAGE_KEYS.ORDERS);
    }
    const scoped = orders.filter((entry) =>
      cleanUid ? entry.customerUid === cleanUid : !entry.customerUid
    );
    localStorage.setItem(getOrdersStorageKey(cleanUid), JSON.stringify(scoped));
    return true;
  } catch (err) {
    console.warn('Could not save orders:', err);
    return false;
  }
}

export function clearUserOrderCache(uid?: string | null): void {
  try {
    const cleanUid = typeof uid === 'string' ? uid.trim() : '';
    if (cleanUid) {
      localStorage.removeItem(getOrdersStorageKey(cleanUid));
    }
    // Always scrub legacy unkeyed orders & user-specific cached checkout/customer order details
    localStorage.removeItem(STORAGE_KEYS.ORDERS);
    localStorage.removeItem(STORAGE_KEYS.CUST_NAME);
    localStorage.removeItem(STORAGE_KEYS.CUST_PHONE);
    localStorage.removeItem(STORAGE_KEYS.CUST_LANDMARK);
    localStorage.removeItem(STORAGE_KEYS.CUST_EMAIL);
  } catch {
    // ignore localStorage errors
  }
}

export function loadUnlockedShops(uid?: string | null): string[] {
  try {
    sessionStorage.removeItem(STORAGE_KEYS.UNLOCKED_SHOPS);
    if (!uid) return [];
    const raw = sessionStorage.getItem(`${STORAGE_KEYS.UNLOCKED_SHOPS}_${uid}`);
    if (raw) {
      const arr = JSON.parse(raw);
      if (Array.isArray(arr)) return arr;
    }
  } catch {
    // ignore sessionStorage error
  }
  return [];
}

export function saveUnlockedShops(ids: string[], uid?: string | null): void {
  try {
    sessionStorage.removeItem(STORAGE_KEYS.UNLOCKED_SHOPS);
    if (!uid) return;
    sessionStorage.setItem(
      `${STORAGE_KEYS.UNLOCKED_SHOPS}_${uid}`,
      JSON.stringify(ids)
    );
  } catch {
    // ignore sessionStorage error
  }
}

export function loadSelectedLocation(): UserSelectedLocation {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.SELECTED_LOCATION);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<UserSelectedLocation>;
      if (
        parsed &&
        typeof parsed.districtId === 'string' &&
        parsed.districtId.trim() &&
        typeof parsed.districtName === 'string' &&
        parsed.districtName.trim() &&
        typeof parsed.areaId === 'string' &&
        parsed.areaId.trim() &&
        typeof parsed.areaName === 'string' &&
        parsed.areaName.trim()
      ) {
        return {
          districtId: parsed.districtId.trim(),
          districtName: parsed.districtName.trim(),
          areaId: parsed.areaId.trim(),
          areaName: parsed.areaName.trim(),
        };
      }
    }
  } catch {
    // ignore localStorage error
  }
  return DEFAULT_SELECTED_LOCATION;
}

export function saveSelectedLocation(loc: UserSelectedLocation): void {
  try {
    localStorage.setItem(STORAGE_KEYS.SELECTED_LOCATION, JSON.stringify(loc));
  } catch {
    // ignore localStorage error
  }
}

export function doesShopMatchLocation(
  shop: Shop,
  loc: UserSelectedLocation | null | undefined
): boolean {
  if (!loc || !loc.districtId) return false;
  if (loc.districtId === 'all') return true;
  if (!shop.districtId || !shop.areaId) return false;
  if (shop.districtId !== loc.districtId) return false;
  if (loc.areaId && loc.areaId !== 'all' && shop.areaId !== loc.areaId) {
    return false;
  }
  return true;
}

export function computeGeoDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return Math.round(2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

export function computeShopSortDistanceMeters(
  shop: Shop,
  areas: ServiceArea[],
  selectedLocation: UserSelectedLocation | null | undefined,
  userCoords?: { lat: number; lng: number } | null
): number {
  const hasShopCoords =
    typeof shop.lat === 'number' &&
    typeof shop.lng === 'number' &&
    Number.isFinite(shop.lat) &&
    Number.isFinite(shop.lng) &&
    (shop.lat !== 0 || shop.lng !== 0);

  if (hasShopCoords && userCoords && Number.isFinite(userCoords.lat) && Number.isFinite(userCoords.lng)) {
    return Math.max(50, computeGeoDistanceMeters(userCoords.lat, userCoords.lng, shop.lat!, shop.lng!));
  }
  if (hasShopCoords && selectedLocation && selectedLocation.areaId && selectedLocation.areaId !== 'all') {
    const selectedArea = areas.find((a) => a.id === selectedLocation.areaId);
    if (
      selectedArea &&
      typeof selectedArea.lat === 'number' &&
      typeof selectedArea.lng === 'number' &&
      Number.isFinite(selectedArea.lat) &&
      Number.isFinite(selectedArea.lng)
    ) {
      return Math.max(50, computeGeoDistanceMeters(selectedArea.lat, selectedArea.lng, shop.lat!, shop.lng!));
    }
  }
  return Math.max(1, Number(shop.distanceMeters || 300));
}

export function normalizeIndianWhatsApp(raw: string): string {
  let digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('0')) {
    digits = digits.slice(1);
  }
  if (digits.length === 10) {
    digits = '91' + digits;
  }
  return digits;
}

export function isValidIndian12DigitWhatsApp(digits: string): boolean {
  return /^91\d{10}$/.test(String(digits || ''));
}

export function compressImageFile(
  file: File,
  maxWidth = 360,
  quality = 0.74
): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file) {
      reject(new Error('Please select a valid image file.'));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.onload = (e) => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file.'));
      img.onload = () => {
        const largest = Math.max(img.width, img.height);
        const scale = largest > maxWidth ? maxWidth / largest : 1;
        const targetW = Math.max(1, Math.round(img.width * scale));
        const targetH = Math.max(1, Math.round(img.height * scale));

        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas compression unavailable.'));
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, targetW, targetH);
        ctx.drawImage(img, 0, 0, targetW, targetH);

        let dataUrl = canvas.toDataURL('image/jpeg', quality);
        if (dataUrl.length > 65000) {
          dataUrl = canvas.toDataURL('image/jpeg', 0.56);
        }
        if (dataUrl.length > 65000) {
          dataUrl = canvas.toDataURL('image/jpeg', 0.42);
        }
        resolve(dataUrl);
      };
      img.src = String(e.target?.result || '');
    };
    reader.readAsDataURL(file);
  });
}

/**
 * Backward-compatible product image list resolver.
 * Supports products with `images[]` as well as legacy products that only have `imageUrl` or `primaryImageUrl`.
 */
export function getProductImages(item: ProductItem): ProductImage[] {
  const list: ProductImage[] = [];
  const seenUrls = new Set<string>();

  if (Array.isArray(item.images)) {
    for (const img of item.images) {
      const cleanUrl = String(img?.url || '').trim();
      if (!cleanUrl || seenUrls.has(cleanUrl)) continue;
      seenUrls.add(cleanUrl);
      list.push({
        id: String(img.id || `img_${list.length}`),
        url: cleanUrl,
        ...(img.storagePath ? { storagePath: img.storagePath } : {}),
        isPrimary: Boolean(img.isPrimary),
        ...(img.name ? { name: img.name } : {}),
        ...(typeof img.sizeBytes === 'number' ? { sizeBytes: img.sizeBytes } : {}),
        ...(img.contentType ? { contentType: img.contentType } : {}),
        ...(img.uploadedAt ? { uploadedAt: img.uploadedAt } : {}),
      });
    }
  }

  const fallbackPrimary = String(
    item.primaryImageUrl || item.imageUrl || ''
  ).trim();
  if (fallbackPrimary && !seenUrls.has(fallbackPrimary)) {
    list.unshift({
      id: 'legacy-primary',
      url: fallbackPrimary,
      isPrimary: true,
    });
  }

  if (list.length > 0) {
    const hasPrimaryFlag = list.some((img) => img.isPrimary);
    if (!hasPrimaryFlag) {
      list[0] = { ...list[0], isPrimary: true };
    } else {
      const primaryIdx = list.findIndex((img) => img.isPrimary);
      if (primaryIdx > 0) {
        const [primaryItem] = list.splice(primaryIdx, 1);
        list.unshift(primaryItem);
      }
    }
  }

  return list.slice(0, MAX_PRODUCT_IMAGES);
}

export function getPrimaryProductImageUrl(item: ProductItem): string {
  const imgs = getProductImages(item);
  if (imgs.length > 0) return imgs[0].url;
  return String(item.primaryImageUrl || item.imageUrl || '').trim();
}

export function syncProductImageFields(rawImages: ProductImage[]): {
  images: ProductImage[];
  primaryImageUrl: string;
  imageUrl: string;
} {
  const cleaned: ProductImage[] = [];
  const seen = new Set<string>();
  for (const img of rawImages.slice(0, MAX_PRODUCT_IMAGES)) {
    const url = String(img?.url || '').trim();
    if (!url || seen.has(url)) continue;
    seen.add(url);
    cleaned.push({
      id: String(img.id || `img_${cleaned.length}_${Date.now().toString(36)}`).slice(0, 128),
      url: url.slice(0, 200000),
      ...(img.storagePath ? { storagePath: String(img.storagePath).slice(0, 300) } : {}),
      isPrimary: Boolean(img.isPrimary),
      ...(img.name ? { name: String(img.name).slice(0, 80) } : {}),
      ...(typeof img.sizeBytes === 'number' ? { sizeBytes: Math.max(0, Math.round(img.sizeBytes)) } : {}),
      ...(img.contentType ? { contentType: String(img.contentType).slice(0, 60) } : {}),
      ...(img.uploadedAt ? { uploadedAt: String(img.uploadedAt).slice(0, 64) } : {}),
    });
  }

  if (cleaned.length === 0) {
    return { images: [], primaryImageUrl: '', imageUrl: '' };
  }

  let primaryIdx = cleaned.findIndex((i) => i.isPrimary);
  if (primaryIdx < 0) primaryIdx = 0;

  const normalized = cleaned.map((img, idx) => ({
    ...img,
    isPrimary: idx === primaryIdx,
  }));

  if (primaryIdx > 0) {
    const [picked] = normalized.splice(primaryIdx, 1);
    normalized.unshift(picked);
  }

  const primaryUrl = normalized[0].url;
  return {
    images: normalized,
    primaryImageUrl: primaryUrl,
    imageUrl: primaryUrl,
  };
}

export function getDiscountPercent(price: number, mrp?: number): number {
  const selling = Number(price || 0);
  const original = Number(mrp || 0);
  if (!Number.isFinite(selling) || !Number.isFinite(original) || original <= selling || original <= 0) {
    return 0;
  }
  return Math.round(((original - selling) / original) * 100);
}

export function isShopVisibleToCustomers(shop: Shop): boolean {
  return shop.approvalStatus !== 'rejected' && shop.approvalStatus !== 'pending';
}

export function isShopOpenForOrders(shop: Shop): boolean {
  return shop.isOpen !== false;
}

export function getCartStats(
  shop: Shop | null,
  cart: Record<string, number>
): { count: number; total: number; lines: CartLine[] } {
  if (!shop) return { count: 0, total: 0, lines: [] };

  let count = 0;
  let total = 0;
  const lines: CartLine[] = [];

  for (const item of shop.items) {
    const qty = cart[item.id] || 0;
    if (qty > 0 && item.inStock !== false) {
      const subtotal = qty * Number(item.price);
      count += qty;
      total += subtotal;
      lines.push({ ...item, qty, subtotal });
    }
  }
  return { count, total, lines };
}

export interface MultiShopCartEntry {
  shop: Shop;
  lines: CartLine[];
  count: number;
  total: number;
  parchiText: string;
}

export function getMultiShopCartEntries(
  shops: Shop[],
  cartByShop: CartByShop,
  parchiByShop: ParchiByShop
): MultiShopCartEntry[] {
  const entries: MultiShopCartEntry[] = [];
  const shopIds = new Set<string>([
    ...Object.keys(cartByShop || {}),
    ...Object.keys(parchiByShop || {}),
  ]);

  for (const shop of shops) {
    if (!shopIds.has(shop.id)) continue;
    const stats = getCartStats(shop, cartByShop[shop.id] || {});
    const parchiText = String(parchiByShop[shop.id] || '').trim();
    if (stats.count > 0 || parchiText.length > 0) {
      entries.push({
        shop,
        lines: stats.lines,
        count: stats.count,
        total: stats.total,
        parchiText,
      });
    }
  }
  return entries;
}

export function getMultiShopTotals(
  cartByShop: CartByShop,
  parchiByShop: ParchiByShop,
  shops: Shop[]
): {
  shopCount: number;
  itemCount: number;
  total: number;
  hasParchi: boolean;
  entries: MultiShopCartEntry[];
} {
  const entries = getMultiShopCartEntries(shops, cartByShop, parchiByShop);
  let itemCount = 0;
  let total = 0;
  let hasParchi = false;
  for (const e of entries) {
    itemCount += e.count;
    total += e.total;
    if (e.parchiText.length > 0) hasParchi = true;
  }
  return {
    shopCount: entries.length,
    itemCount,
    total,
    hasParchi,
    entries,
  };
}

export function generateUniqueOrderId(prefix = 'VP', suffixIdx?: number): string {
  const cleanPrefix =
    String(prefix || 'VP')
      .replace(/[^a-zA-Z0-9]/g, '')
      .toUpperCase() || 'VP';
  const ts = Date.now().toString(36).toUpperCase();
  let rand = '';
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.getRandomValues) {
    const bytes = new Uint8Array(3);
    globalThis.crypto.getRandomValues(bytes);
    rand = Array.from(bytes, (b) => b.toString(36).padStart(2, '0'))
      .join('')
      .slice(0, 4)
      .toUpperCase();
  } else {
    rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  }
  const idxPart =
    typeof suffixIdx === 'number' && Number.isFinite(suffixIdx)
      ? `-${suffixIdx + 1}`
      : '';
  return `${cleanPrefix}-${ts}-${rand}${idxPart}`;
}

export function getShopCoverImage(shop: Shop): string {
  return String(shop.photoUrl || shop.bannerUrl || '').trim();
}

export function buildOrderSlip(
  shop: Shop,
  lines: CartLine[],
  total: number,
  customParchi: string,
  customer: CustomerDetails,
  orderMode: OrderMode = 'delivery',
  offerSummary?: { discountTotal?: number; appliedOfferIds?: string[]; appliedOfferTitles?: string[] }
) {
  const parchiText = customParchi.trim();
  const discountTotal = Math.max(0, Math.min(total, Math.round(Number(offerSummary?.discountTotal || 0))));
  const netTotal = Math.max(0, Math.round(total - discountTotal));
  const appliedOfferIds = offerSummary?.appliedOfferIds || [];

  const itemLinesText =
    lines.length > 0
      ? lines
          .map(
            (l, idx) =>
              `${idx + 1}. ${l.name} (${l.unit}) x ${l.qty} = ₹${l.subtotal}`
          )
          .join('\n')
      : '';

  const fulfillmentLabel =
    orderMode === 'pickup'
      ? 'Direct Shop Order (Self-Pickup / Direct Counter)'
      : 'Village Parchi Home Delivery';

  let msg = `*NEW VILLAGE PARCHI ORDER*\n`;
  msg += `*Shop:* ${shop.name}\n`;
  msg += `*Order Type:* ${fulfillmentLabel}\n\n`;

  if (itemLinesText) {
    msg += `*Items:*\n${itemLinesText}\n\n`;
  }
  if (parchiText) {
    msg += `*Custom Parchi:*\n${parchiText}\n\n`;
  }

  if (discountTotal > 0) {
    msg += `*Items Subtotal:* ₹${total}\n`;
    msg += `*Offer Discount:* -₹${discountTotal}${
      offerSummary?.appliedOfferTitles?.length
        ? ` (${offerSummary.appliedOfferTitles.join(', ')})`
        : ''
    }\n`;
  }

  const totalDisplay =
    netTotal > 0 || total > 0
      ? parchiText
        ? `₹${netTotal} + Custom Parchi`
        : `₹${netTotal}`
      : 'As per Custom Parchi';

  msg += `*Order Total:* ${totalDisplay}\n`;
  msg += `*Payment:* ${orderMode === 'pickup' ? 'Pay at Shop Counter / Cash' : 'Cash on Delivery (COD)'}\n\n`;
  msg += `*Customer Details:*\n`;
  msg += `Name: ${customer.name}\n`;
  msg += `Phone: ${customer.phone}\n`;
  msg += `${orderMode === 'pickup' ? 'Pickup Note / Para' : 'Landmark'}: ${customer.landmark}`;
  if (customer.custEmail) {
    msg += `\nEmail: ${customer.custEmail}`;
  }

  return {
    msg,
    itemLinesText,
    parchiText,
    totalDisplay,
    total: netTotal,
    subtotal: total,
    discountTotal,
    appliedOfferIds,
    lines,
    shop,
  };
}

export function recordOrderToHistory(
  customer: CustomerDetails,
  orderData: ReturnType<typeof buildOrderSlip>,
  channel: OrderChannel,
  uid?: string | null,
  options?: { orderId?: string; parentOrderId?: string }
): OrderRecord {
  const cleanUid = typeof uid === 'string' ? uid.trim() : '';
  const orders = loadOrders(cleanUid);
  const resolvedOrderId = options?.orderId
    ? String(options.orderId).trim()
    : generateUniqueOrderId('VP');
  const entry: OrderRecord = {
    orderId: resolvedOrderId,
    ...(options?.parentOrderId
      ? { parentOrderId: String(options.parentOrderId).trim() }
      : {}),
    timestamp: new Date().toISOString(),
    channel,
    shopId: orderData.shop.id,
    shopName: orderData.shop.name,
    ...(orderData.shop.ownerUid ? { shopOwnerUid: orderData.shop.ownerUid } : {}),
    ...(cleanUid ? { customerUid: cleanUid } : {}),
    customerName: customer.name,
    customerPhone: customer.phone,
    customerLandmark: customer.landmark,
    customerEmail: customer.custEmail || '',
    items: orderData.lines.map((l) => ({
      name: l.name,
      unit: l.unit,
      price: Number(l.price),
      qty: Number(l.qty),
      subtotal: Number(l.subtotal),
    })),
    customParchi: orderData.parchiText || '',
    discountTotal: Number(orderData.discountTotal || 0),
    appliedOfferIds: orderData.appliedOfferIds || [],
    total: Number(orderData.total || 0),
    totalDisplay: orderData.totalDisplay,
    fullSlip: orderData.msg,
    status: 'placed' as OrderStatus,
    statusUpdatedAt: new Date().toISOString(),
  };
  const deduped = orders.filter((o) => o.orderId !== resolvedOrderId);
  deduped.unshift(entry);
  if (deduped.length > 200) deduped.length = 200;
  saveOrders(deduped, cleanUid);
  return entry;
}

export function openWhatsAppAnchor(waNumber: string, messageText: string): void {
  const waUrl = `https://wa.me/${waNumber}?text=${encodeURIComponent(messageText)}`;
  const anchor = document.createElement('a');
  anchor.href = waUrl;
  anchor.target = '_blank';
  anchor.rel = 'noopener noreferrer';
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
}

function copyTextFallback(text: string): boolean {
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.left = '-9999px';
  document.body.appendChild(ta);
  ta.select();
  let copied = false;
  try {
    copied = document.execCommand('copy');
  } catch {
    copied = false;
  }
  document.body.removeChild(ta);
  return copied;
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      return copyTextFallback(text);
    }
  }
  return copyTextFallback(text);
}

export function formatOrderDate(isoStr: string, lang: Language): string {
  try {
    const d = new Date(isoStr);
    return d.toLocaleString(lang === 'bn' ? 'bn-IN' : 'en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return isoStr || '';
  }
}

export function isEmailJsConfigured(): boolean {
  return (
    Boolean(EMAILJS_CONFIG.publicKey) &&
    !EMAILJS_CONFIG.publicKey.startsWith('YOUR_') &&
    Boolean(EMAILJS_CONFIG.serviceId) &&
    !EMAILJS_CONFIG.serviceId.startsWith('YOUR_') &&
    Boolean(EMAILJS_CONFIG.templateId) &&
    !EMAILJS_CONFIG.templateId.startsWith('YOUR_')
  );
}
