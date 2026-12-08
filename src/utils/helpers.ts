import {
  DEFAULT_SHOPS,
  EMAILJS_CONFIG,
  STORAGE_KEYS,
} from '../config/appConfig';
import {
  CartLine,
  CustomerDetails,
  Language,
  OrderChannel,
  OrderRecord,
  Shop,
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

export function loadOrders(): OrderRecord[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.ORDERS);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch (err) {
    console.warn('Could not load orders:', err);
  }
  return [];
}

export function saveOrders(orders: OrderRecord[]): boolean {
  try {
    localStorage.setItem(STORAGE_KEYS.ORDERS, JSON.stringify(orders));
    return true;
  } catch (err) {
    console.warn('Could not save orders:', err);
    return false;
  }
}

export function loadUnlockedShops(): string[] {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEYS.UNLOCKED_SHOPS);
    if (raw) {
      const arr = JSON.parse(raw);
      if (Array.isArray(arr)) return arr;
    }
  } catch {
    // ignore sessionStorage error
  }
  return [];
}

export function saveUnlockedShops(ids: string[]): void {
  try {
    sessionStorage.setItem(STORAGE_KEYS.UNLOCKED_SHOPS, JSON.stringify(ids));
  } catch {
    // ignore sessionStorage error
  }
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
  maxWidth = 300,
  quality = 0.7
): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file || !file.type.startsWith('image/')) {
      reject(new Error('Please select a valid image file.'));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.onload = (e) => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file.'));
      img.onload = () => {
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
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

        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = String(e.target?.result || '');
    };
    reader.readAsDataURL(file);
  });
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

export function buildOrderSlip(
  shop: Shop,
  lines: CartLine[],
  total: number,
  customParchi: string,
  customer: CustomerDetails
) {
  const parchiText = customParchi.trim();
  const itemLinesText =
    lines.length > 0
      ? lines
          .map(
            (l, idx) =>
              `${idx + 1}. ${l.name} (${l.unit}) x ${l.qty} = ₹${l.subtotal}`
          )
          .join('\n')
      : '';

  let msg = `*NEW VILLAGE PARCHI ORDER*\n`;
  msg += `*Shop:* ${shop.name}\n\n`;

  if (itemLinesText) {
    msg += `*Items:*\n${itemLinesText}\n\n`;
  }
  if (parchiText) {
    msg += `*Custom Parchi:*\n${parchiText}\n\n`;
  }

  const totalDisplay =
    total > 0
      ? parchiText
        ? `₹${total} + Custom Parchi`
        : `₹${total}`
      : 'As per Custom Parchi';

  msg += `*Order Total:* ${totalDisplay}\n`;
  msg += `*Payment:* Cash on Delivery (COD)\n\n`;
  msg += `*Customer Details:*\n`;
  msg += `Name: ${customer.name}\n`;
  msg += `Phone: ${customer.phone}\n`;
  msg += `Landmark: ${customer.landmark}`;
  if (customer.custEmail) {
    msg += `\nEmail: ${customer.custEmail}`;
  }

  return { msg, itemLinesText, parchiText, totalDisplay, total, lines, shop };
}

export function recordOrderToHistory(
  customer: CustomerDetails,
  orderData: ReturnType<typeof buildOrderSlip>,
  channel: OrderChannel
): OrderRecord {
  const orders = loadOrders();
  const entry: OrderRecord = {
    orderId: 'VP-' + Date.now().toString(36).toUpperCase(),
    timestamp: new Date().toISOString(),
    channel,
    shopId: orderData.shop.id,
    shopName: orderData.shop.name,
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
    total: Number(orderData.total || 0),
    totalDisplay: orderData.totalDisplay,
    fullSlip: orderData.msg,
  };
  orders.unshift(entry);
  if (orders.length > 200) orders.length = 200;
  saveOrders(orders);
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
