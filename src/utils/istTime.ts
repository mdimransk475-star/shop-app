import { CartLine, Language, Offer, Shop } from '../types/parchi';

const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;

/**
 * Formats an ISO string or Date into "YYYY-MM-DDTHH:mm" in Asia/Kolkata (IST, UTC+5:30).
 */
export function toIstDateTimeLocalInput(input?: string | Date): string {
  const d = input instanceof Date ? input : input ? new Date(input) : new Date();
  const safeMs = Number.isNaN(d.getTime()) ? Date.now() : d.getTime();
  const istShifted = new Date(safeMs + IST_OFFSET_MS);
  const yyyy = istShifted.getUTCFullYear();
  const mm = String(istShifted.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(istShifted.getUTCDate()).padStart(2, '0');
  const hh = String(istShifted.getUTCHours()).padStart(2, '0');
  const min = String(istShifted.getUTCMinutes()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}T${hh}:${min}`;
}

/**
 * Parses a "YYYY-MM-DDTHH:mm" datetime string strictly as Asia/Kolkata (IST, +05:30)
 * and returns a standard UTC ISO string.
 */
export function fromIstDateTimeLocalInput(localStr: string): string {
  const trimmed = String(localStr || '').trim();
  if (!trimmed) return new Date().toISOString();
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(trimmed);
  if (match) {
    const [, y, m, d, hh, mm, ss] = match;
    const isoWithOffset = `${y}-${m}-${d}T${hh}:${mm}:${ss || '00'}+05:30`;
    const parsed = new Date(isoWithOffset);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toISOString();
    }
  }
  const fallback = new Date(trimmed);
  return Number.isNaN(fallback.getTime())
    ? new Date().toISOString()
    : fallback.toISOString();
}

export function formatIstDateTime(iso: string, lang: Language): string {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    const formatted = d.toLocaleString(lang === 'bn' ? 'bn-IN' : 'en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
    return `${formatted} IST`;
  } catch {
    return iso;
  }
}

export function formatCountdown(ms: number, lang: Language): string {
  const safe = Math.max(0, Math.floor(ms / 1000));
  if (safe <= 0) return lang === 'bn' ? 'মেয়াদ শেষ' : 'Expired';
  const days = Math.floor(safe / 86400);
  const hours = Math.floor((safe % 86400) / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const pad = (n: number) => String(n).padStart(2, '0');

  if (days > 0) {
    return lang === 'bn'
      ? `${days}দিন ${pad(hours)}ঘ ${pad(mins)}মি`
      : `${days}d ${pad(hours)}h ${pad(mins)}m`;
  }
  if (hours > 0) {
    return `${pad(hours)}h : ${pad(mins)}m : ${pad(secs)}s`;
  }
  return `${pad(mins)}m : ${pad(secs)}s`;
}

export interface OfferTimingState {
  status: 'active' | 'upcoming' | 'expired' | 'paused';
  remainingMs: number;
  startsInMs: number;
}

export function getOfferTimingState(
  offer: Pick<Offer, 'startsAt' | 'endsAt' | 'enabled'>,
  nowMs = Date.now()
): OfferTimingState {
  if (!offer.enabled) {
    return { status: 'paused', remainingMs: 0, startsInMs: 0 };
  }
  const startMs = Date.parse(offer.startsAt || '');
  const endMs = Date.parse(offer.endsAt || '');
  if (!Number.isFinite(endMs) || nowMs >= endMs) {
    return { status: 'expired', remainingMs: 0, startsInMs: 0 };
  }
  if (Number.isFinite(startMs) && nowMs < startMs) {
    return { status: 'upcoming', remainingMs: endMs - startMs, startsInMs: startMs - nowMs };
  }
  return { status: 'active', remainingMs: Math.max(0, endMs - nowMs), startsInMs: 0 };
}

export function formatOfferDiscountBadge(offer: Pick<Offer, 'discountType' | 'discountValue' | 'badgeText'>, lang: Language): string {
  if (offer.badgeText && offer.badgeText.trim()) return offer.badgeText.trim();
  if (offer.discountType === 'percent') {
    return lang === 'bn'
      ? `${Math.round(offer.discountValue)}% ছাড়`
      : `${Math.round(offer.discountValue)}% OFF`;
  }
  return lang === 'bn'
    ? `₹${Math.round(offer.discountValue)} ছাড়`
    : `₹${Math.round(offer.discountValue)} OFF`;
}

export function computeSingleUnitDiscount(
  unitPrice: number,
  offer: Pick<Offer, 'discountType' | 'discountValue' | 'maxDiscountAmount'>
): number {
  const safePrice = Math.max(0, Number(unitPrice || 0));
  if (safePrice <= 0) return 0;
  let savings =
    offer.discountType === 'percent'
      ? (safePrice * Number(offer.discountValue || 0)) / 100
      : Number(offer.discountValue || 0);
  if (offer.maxDiscountAmount && offer.maxDiscountAmount > 0) {
    savings = Math.min(savings, offer.maxDiscountAmount);
  }
  return Math.max(0, Math.min(safePrice, Math.round(savings)));
}

export function getBestActiveOfferForProduct(
  offers: Offer[],
  shopId: string,
  productId: string | undefined,
  unitPrice: number,
  nowMs = Date.now()
): Offer | null {
  let best: Offer | null = null;
  let bestSavings = 0;

  for (const offer of offers) {
    if (offer.shopId !== shopId) continue;
    const timing = getOfferTimingState(offer, nowMs);
    if (timing.status !== 'active') continue;

    if (offer.scopeType === 'product') {
      if (!productId || offer.productId !== productId) continue;
      if (offer.minOrderAmount && unitPrice < offer.minOrderAmount) continue;
      const savings = computeSingleUnitDiscount(unitPrice, offer);
      if (savings > bestSavings) {
        bestSavings = savings;
        best = offer;
      }
    } else if (offer.scopeType === 'shop' && (!offer.minOrderAmount || offer.minOrderAmount <= 0)) {
      const savings = computeSingleUnitDiscount(unitPrice, offer);
      if (savings > bestSavings) {
        bestSavings = savings;
        best = offer;
      }
    }
  }

  return best;
}

export function calculateCartOfferDiscounts(
  shop: Shop | null,
  lines: CartLine[],
  offers: Offer[],
  nowMs = Date.now()
): {
  subtotal: number;
  discountTotal: number;
  finalTotal: number;
  appliedOffers: Offer[];
  lineDiscounts: Record<string, number>;
} {
  const subtotal = lines.reduce((sum, l) => sum + Number(l.subtotal || 0), 0);
  if (!shop || lines.length === 0 || offers.length === 0 || subtotal <= 0) {
    return {
      subtotal,
      discountTotal: 0,
      finalTotal: subtotal,
      appliedOffers: [],
      lineDiscounts: {},
    };
  }

  const activeShopOffers = offers.filter(
    (o) => o.shopId === shop.id && getOfferTimingState(o, nowMs).status === 'active'
  );
  if (activeShopOffers.length === 0) {
    return {
      subtotal,
      discountTotal: 0,
      finalTotal: subtotal,
      appliedOffers: [],
      lineDiscounts: {},
    };
  }

  // 1) Calculate product-level savings first
  const lineDiscounts: Record<string, number> = {};
  const usedOfferMap = new Map<string, Offer>();
  let productSavingsTotal = 0;

  for (const line of lines) {
    const productOffers = activeShopOffers.filter(
      (o) => o.scopeType === 'product' && o.productId === line.id
    );
    let bestLineSaving = 0;
    let bestProductOffer: Offer | null = null;
    for (const offer of productOffers) {
      if (offer.minOrderAmount && line.subtotal < offer.minOrderAmount) continue;
      const unitSaving = computeSingleUnitDiscount(line.price, offer);
      let totalLineSaving = unitSaving * line.qty;
      if (offer.maxDiscountAmount && offer.maxDiscountAmount > 0) {
        totalLineSaving = Math.min(totalLineSaving, offer.maxDiscountAmount);
      }
      totalLineSaving = Math.min(line.subtotal, Math.round(totalLineSaving));
      if (totalLineSaving > bestLineSaving) {
        bestLineSaving = totalLineSaving;
        bestProductOffer = offer;
      }
    }
    if (bestLineSaving > 0 && bestProductOffer) {
      lineDiscounts[line.id] = bestLineSaving;
      productSavingsTotal += bestLineSaving;
      usedOfferMap.set(bestProductOffer.id, bestProductOffer);
    }
  }

  // 2) Calculate best shop-wide offer on the remaining amount after product discounts (if any), OR pick best single shop-wide vs product total
  const remainingSubtotal = Math.max(0, subtotal - productSavingsTotal);
  const shopOffers = activeShopOffers.filter((o) => o.scopeType === 'shop');
  let bestShopSaving = 0;
  let bestShopOffer: Offer | null = null;

  for (const offer of shopOffers) {
    if (offer.minOrderAmount && subtotal < offer.minOrderAmount) continue;
    let saving =
      offer.discountType === 'percent'
        ? Math.round((remainingSubtotal * offer.discountValue) / 100)
        : Math.round(offer.discountValue);
    if (offer.maxDiscountAmount && offer.maxDiscountAmount > 0) {
      saving = Math.min(saving, offer.maxDiscountAmount);
    }
    saving = Math.max(0, Math.min(remainingSubtotal, saving));
    if (saving > bestShopSaving) {
      bestShopSaving = saving;
      bestShopOffer = offer;
    }
  }

  if (bestShopOffer && bestShopSaving > 0) {
    usedOfferMap.set(bestShopOffer.id, bestShopOffer);
  }

  const discountTotal = Math.min(subtotal, Math.round(productSavingsTotal + bestShopSaving));
  const finalTotal = Math.max(0, subtotal - discountTotal);

  return {
    subtotal,
    discountTotal,
    finalTotal,
    appliedOffers: Array.from(usedOfferMap.values()),
    lineDiscounts,
  };
}
