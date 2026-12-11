import { useEffect, useState } from 'react';
import {
  Minus,
  Plus,
  ShoppingBag,
  Sparkles,
  Store,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import { getTranslator } from '../i18n/translations';
import {
  CartByShop,
  Language,
  Offer,
  OrderMode,
  ParchiByShop,
  ProductItem,
  Shop,
} from '../types/parchi';
import {
  getMultiShopCartEntries,
  getPrimaryProductImageUrl,
} from '../utils/helpers';
import { calculateCartOfferDiscounts } from '../utils/istTime';

interface CartDrawerProps {
  open: boolean;
  lang: Language;
  shops: Shop[];
  cartByShop: CartByShop;
  parchiByShop: ParchiByShop;
  orderMode: OrderMode;
  offers?: Offer[];
  onChangeOrderMode: (mode: OrderMode) => void;
  onClose: () => void;
  onUpdateQty: (item: ProductItem, delta: number, shop?: Shop) => void;
  onClearShopCart: (shopId: string) => void;
  onClearAllCart: () => void;
  onProceedCheckout: () => void;
  onOpenHome: () => void;
}

export function CartDrawer({
  open,
  lang,
  shops,
  cartByShop,
  parchiByShop,
  orderMode,
  offers = [],
  onChangeOrderMode,
  onClose,
  onUpdateQty,
  onClearShopCart,
  onClearAllCart,
  onProceedCheckout,
  onOpenHome,
}: CartDrawerProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!open || offers.length === 0) return;
    setNowMs(Date.now());
    const timer = window.setInterval(() => setNowMs(Date.now()), 5000);
    return () => window.clearInterval(timer);
  }, [open, offers.length]);

  if (!open) return null;

  const tr = getTranslator(lang);
  const entries = getMultiShopCartEntries(shops, cartByShop, parchiByShop);
  const hasContent = entries.length > 0;

  let grossTotal = 0;
  let totalDiscount = 0;
  let grandFinalTotal = 0;
  let anyParchi = false;

  const enrichedEntries = entries.map((entry) => {
    const offerCalc = calculateCartOfferDiscounts(
      entry.shop,
      entry.lines,
      offers,
      nowMs
    );
    grossTotal += entry.total;
    totalDiscount += offerCalc.discountTotal;
    grandFinalTotal += offerCalc.finalTotal;
    if (entry.parchiText.length > 0) anyParchi = true;
    return { ...entry, offerCalc };
  });

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/45 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cart-drawer-title"
    >
      <div className="flex h-full w-full max-w-md flex-col bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-stone-200 px-5 py-4">
          <div className="min-w-0">
            <h2
              id="cart-drawer-title"
              className="font-display text-lg font-bold text-stone-900"
            >
              {tr.cartDrawerTitle}
            </h2>
            {hasContent && (
              <p className="truncate text-xs text-stone-500">
                {entries.length === 1
                  ? `${entries[0].shop.name} · ${entries[0].shop.distanceMeters}m ${tr.away}`
                  : tr.multiShopCartShopsCount(entries.length)}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={tr.cancel}
            className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl text-stone-500 hover:bg-stone-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {!hasContent ? (
            <div className="flex h-full flex-col items-center justify-center text-center">
              <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-[#eef6f1] text-[#14532d]">
                <ShoppingBag className="h-7 w-7" />
              </div>
              <h3 className="font-display text-base font-bold text-stone-900">
                {tr.cartEmptyTitle}
              </h3>
              <p className="mt-1.5 max-w-xs text-xs leading-relaxed text-stone-500">
                {tr.cartEmptyHint}
              </p>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenHome();
                }}
                className="mt-5 min-h-[44px] rounded-xl bg-[#14532d] px-5 text-xs font-bold text-white hover:bg-[#0f4022]"
              >
                {tr.continueShopping}
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Fulfillment Switcher */}
              <div className="grid grid-cols-2 gap-2 rounded-2xl border border-stone-200 bg-[#f5f8f6] p-1">
                <button
                  type="button"
                  onClick={() => onChangeOrderMode('delivery')}
                  className={`flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl px-2 text-xs font-bold transition-colors ${
                    orderMode === 'delivery'
                      ? 'bg-[#14532d] text-white shadow-xs'
                      : 'text-stone-700 hover:text-stone-900'
                  }`}
                >
                  <Truck className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{tr.orderMethodHomeBadge}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onChangeOrderMode('pickup')}
                  className={`flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl px-2 text-xs font-bold transition-colors ${
                    orderMode === 'pickup'
                      ? 'bg-[#14532d] text-white shadow-xs'
                      : 'text-stone-700 hover:text-stone-900'
                  }`}
                >
                  <Store className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{tr.orderMethodDirectBadge}</span>
                </button>
              </div>

              {enrichedEntries.map(({ shop, lines, parchiText, offerCalc }) => (
                <div
                  key={shop.id}
                  className="space-y-2.5 rounded-2xl border border-stone-200 bg-white p-3 shadow-2xs"
                >
                  <div className="flex items-center justify-between gap-2 border-b border-stone-100 pb-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-extrabold text-stone-900">
                        {shop.name}
                      </p>
                      <p className="text-[11px] text-stone-500">
                        {shop.distanceMeters}m {tr.away} ·{' '}
                        <span className="font-mono-nums font-bold text-[#14532d]">
                          ₹{offerCalc.finalTotal}
                        </span>
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onClearShopCart(shop.id)}
                      aria-label={`${tr.clearCartBtn} ${shop.name}`}
                      className="flex h-8 w-8 items-center justify-center rounded-lg text-stone-400 hover:bg-red-50 hover:text-red-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {lines.length > 0 && (
                    <div className="space-y-2">
                      {lines.map((line) => {
                        const thumb = getPrimaryProductImageUrl(line);
                        return (
                          <div
                            key={`${shop.id}-${line.id}`}
                            className="flex items-center gap-2.5 rounded-xl border border-stone-200/80 bg-[#f5f8f6] p-2.5"
                          >
                            <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-stone-200 bg-white text-[#14532d]/50">
                              {thumb ? (
                                <img
                                  src={thumb}
                                  alt={line.name}
                                  referrerPolicy="no-referrer"
                                  className="h-full w-full object-cover"
                                />
                              ) : (
                                <ShoppingBag className="h-4 w-4" />
                              )}
                            </div>

                            <div className="min-w-0 flex-1">
                              <p className="truncate text-xs font-bold text-stone-900 sm:text-sm">
                                {line.name}
                              </p>
                              <p className="text-[11px] text-stone-500">
                                {line.unit} · ₹{line.price}
                              </p>
                              <p className="mt-0.5 font-mono-nums text-xs font-extrabold text-[#14532d]">
                                ₹{line.subtotal}
                              </p>
                            </div>

                            <div className="flex items-center overflow-hidden rounded-xl border border-stone-300 bg-white">
                              <button
                                type="button"
                                aria-label="Decrease quantity"
                                onClick={() => onUpdateQty(line, -1, shop)}
                                className="flex h-8 w-8 items-center justify-center text-stone-700 hover:bg-stone-100"
                              >
                                <Minus className="h-3.5 w-3.5" />
                              </button>
                              <span className="font-mono-nums w-6 text-center text-xs font-bold text-stone-900">
                                {line.qty}
                              </span>
                              <button
                                type="button"
                                aria-label="Increase quantity"
                                onClick={() => onUpdateQty(line, 1, shop)}
                                className="flex h-8 w-8 items-center justify-center text-stone-700 hover:bg-stone-100"
                              >
                                <Plus className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {parchiText && (
                    <div className="rounded-xl border border-dashed border-[#14532d]/30 bg-[#eef6f1]/60 p-3 text-xs text-stone-800 whitespace-pre-wrap">
                      <p className="mb-1 font-bold text-[#14532d]">
                        {tr.customParchiTag}
                      </p>
                      {parchiText}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Footer */}
        {hasContent && (
          <div className="space-y-3 border-t border-stone-200 bg-white p-5">
            {totalDiscount > 0 && (
              <div className="space-y-1 rounded-xl border border-emerald-200 bg-[#eef6f1] px-3 py-2 text-xs">
                <div className="flex items-center justify-between text-stone-600">
                  <span>{tr.orderSummary}</span>
                  <span className="font-mono-nums">₹{grossTotal}</span>
                </div>
                <div className="flex items-center justify-between font-bold text-[#15803d]">
                  <span className="inline-flex items-center gap-1">
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>{tr.offerDiscountLabel}</span>
                  </span>
                  <span className="font-mono-nums">-₹{totalDiscount}</span>
                </div>
              </div>
            )}

            <div className="flex items-center justify-between text-base font-extrabold text-stone-900">
              <span>
                {totalDiscount > 0 ? tr.netPayableLabel : tr.orderTotal}
              </span>
              <span className="font-mono-nums text-[#14532d]">
                {anyParchi
                  ? grandFinalTotal > 0 || grossTotal > 0
                    ? `₹${grandFinalTotal} + Parchi`
                    : tr.toBeBilled
                  : `₹${grandFinalTotal}`}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClearAllCart}
                aria-label={tr.clearCartBtn}
                className="flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3 text-xs font-bold text-stone-700 hover:bg-stone-50"
              >
                <Trash2 className="h-4 w-4 shrink-0" />
                <span>{tr.clearCartBtn}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onProceedCheckout();
                }}
                className="min-h-[44px] flex-1 rounded-xl bg-[#14532d] px-4 text-xs font-bold text-white hover:bg-[#0f4022] sm:text-sm"
              >
                {tr.proceedCheckout} →
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
