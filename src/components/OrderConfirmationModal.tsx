import { useState } from 'react';
import {
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  MapPin,
  MessageCircle,
  Package,
  ShoppingBag,
  Sparkles,
  Store,
  Truck,
  X,
} from 'lucide-react';
import { getTranslator } from '../i18n/translations';
import { Language, OrderGroupRecord } from '../types/parchi';
import {
  copyTextToClipboard,
  formatOrderDate,
  isValidIndian12DigitWhatsApp,
  normalizeIndianWhatsApp,
  openWhatsAppAnchor,
} from '../utils/helpers';

interface OrderConfirmationModalProps {
  open: boolean;
  lang: Language;
  orderGroup: OrderGroupRecord | null;
  onTrackOrder: () => void;
  onContinueShopping: () => void;
  onClose: () => void;
}

export function OrderConfirmationModal({
  open,
  lang,
  orderGroup,
  onTrackOrder,
  onContinueShopping,
  onClose,
}: OrderConfirmationModalProps) {
  const [copiedId, setCopiedId] = useState(false);
  const [showDetails, setShowDetails] = useState(false);

  if (!open || !orderGroup) return null;

  const tr = getTranslator(lang);
  const isMultiShop = orderGroup.subOrders.length > 1;
  const shopNamesSummary =
    orderGroup.shopNames.length <= 2
      ? orderGroup.shopNames.join(', ')
      : `${orderGroup.shopNames[0]}, ${orderGroup.shopNames[1]} +${
          orderGroup.shopNames.length - 2
        }`;

  async function handleCopyId() {
    if (!orderGroup) return;
    const ok = await copyTextToClipboard(orderGroup.groupId);
    if (ok) {
      setCopiedId(true);
      window.setTimeout(() => setCopiedId(false), 2000);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 backdrop-blur-[2px] sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="order-confirmed-title"
    >
      <div className="relative flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-3xl border border-emerald-200/80 bg-white shadow-2xl">
        {/* Top Green Celebration Banner */}
        <div className="relative bg-gradient-to-br from-[#14532d] via-[#166534] to-[#15803d] px-5 pt-6 pb-5 text-white sm:px-6">
          <button
            type="button"
            onClick={onClose}
            aria-label={tr.cancel}
            className="absolute top-3.5 right-3.5 flex h-9 w-9 items-center justify-center rounded-xl bg-white/15 text-white hover:bg-white/25"
          >
            <X className="h-4 w-4" />
          </button>

          <div className="flex flex-col items-center text-center">
            <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-white text-[#14532d] shadow-lg ring-4 ring-emerald-300/35">
              <CheckCircle2 className="h-8 w-8" />
            </div>
            <h2
              id="order-confirmed-title"
              className="font-display text-xl font-extrabold tracking-tight sm:text-2xl"
            >
              {tr.orderPlacedSuccessTitle}
            </h2>
            <p className="mt-1 max-w-sm text-xs leading-relaxed text-emerald-100 sm:text-sm">
              {tr.orderPlacedSuccessSub}
            </p>
          </div>

          {/* Primary Order ID Badge */}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-white/12 px-3.5 py-2.5 backdrop-blur-xs">
            <div className="min-w-0 text-left">
              <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-200">
                {tr.orderPlacedIdLabel}
              </p>
              <p className="font-mono-nums truncate text-sm font-extrabold text-white">
                {orderGroup.groupId}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleCopyId()}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-xl bg-white px-3 text-xs font-bold text-[#14532d] hover:bg-emerald-50"
            >
              {copiedId ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-700" />
                  <span>{tr.transferCodeCopied}</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  <span>{lang === 'bn' ? 'কপি' : 'Copy'}</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Scrollable Details Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-6">
          {/* Core Summary Grid */}
          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded-2xl border border-stone-200 bg-[#f5f8f6] p-3">
              <p className="text-[11px] font-semibold text-stone-500">
                {tr.orderPlacedShopLabel(orderGroup.subOrders.length)}
              </p>
              <p className="mt-0.5 truncate text-xs font-extrabold text-stone-900 sm:text-sm">
                {shopNamesSummary}
              </p>
            </div>

            <div className="rounded-2xl border border-stone-200 bg-[#f5f8f6] p-3">
              <p className="text-[11px] font-semibold text-stone-500">
                {tr.orderPlacedItemsLabel}
              </p>
              <p className="font-mono-nums mt-0.5 text-xs font-extrabold text-stone-900 sm:text-sm">
                {tr.itemsShort(orderGroup.totalItemsCount)}
              </p>
            </div>

            <div className="rounded-2xl border border-emerald-200 bg-[#eef6f1] p-3">
              <p className="text-[11px] font-semibold text-[#14532d]">
                {tr.netPayableLabel}
              </p>
              <p className="font-mono-nums mt-0.5 text-sm font-extrabold text-[#14532d] sm:text-base">
                {orderGroup.totalDisplay}
              </p>
              {orderGroup.discountTotal > 0 && (
                <p className="mt-0.5 inline-flex items-center gap-1 text-[10px] font-bold text-[#15803d]">
                  <Sparkles className="h-3 w-3" />
                  <span>
                    {tr.offerDiscountLabel}: -₹{orderGroup.discountTotal}
                  </span>
                </p>
              )}
            </div>

            <div className="rounded-2xl border border-stone-200 bg-[#f5f8f6] p-3">
              <p className="text-[11px] font-semibold text-stone-500">
                {tr.paymentMethod}
              </p>
              <p className="mt-0.5 flex items-center gap-1 text-xs font-bold text-stone-800">
                {orderGroup.orderMode === 'pickup' ? (
                  <>
                    <Store className="h-3.5 w-3.5 shrink-0 text-[#14532d]" />
                    <span className="truncate">{tr.payAtShopLabel}</span>
                  </>
                ) : (
                  <>
                    <Truck className="h-3.5 w-3.5 shrink-0 text-[#14532d]" />
                    <span className="truncate">{tr.codLabel}</span>
                  </>
                )}
              </p>
            </div>
          </div>

          {/* Delivery / Pickup Address Box */}
          <div className="rounded-2xl border border-stone-200 bg-white p-3.5">
            <div className="flex items-start gap-2.5">
              <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[#14532d]" />
              <div className="min-w-0 flex-1 text-xs">
                <p className="font-bold text-stone-900">
                  {tr.orderPlacedDeliveryLabel} ·{' '}
                  <span className="font-normal text-stone-500">
                    {formatOrderDate(orderGroup.timestamp, lang)}
                  </span>
                </p>
                <p className="mt-1 font-semibold text-stone-800">
                  {orderGroup.customerName} · +91 {orderGroup.customerPhone}
                </p>
                <p className="text-stone-600">{orderGroup.customerLandmark}</p>
              </div>
            </div>
          </div>

          {/* Multi-shop Breakdown */}
          {isMultiShop && (
            <div className="space-y-2 rounded-2xl border border-stone-200 bg-[#fafaf9] p-3.5">
              <p className="text-xs font-extrabold text-stone-800">
                {tr.orderPlacedSubOrdersLabel}
              </p>
              <div className="space-y-2">
                {orderGroup.subOrders.map((sub) => (
                  <div
                    key={sub.orderId}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-bold text-stone-900">
                        {sub.shopName}
                      </p>
                      <p className="font-mono-nums text-[11px] text-stone-500">
                        {sub.orderId} · {tr.itemsShort(sub.itemCount)}
                      </p>
                    </div>
                    <span className="font-mono-nums font-extrabold text-[#14532d]">
                      {sub.totalDisplay}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Expandable View Order Details */}
          <div className="rounded-2xl border border-stone-200 bg-white">
            <button
              type="button"
              onClick={() => setShowDetails((v) => !v)}
              className="flex w-full min-h-[44px] items-center justify-between px-4 py-2.5 text-xs font-bold text-[#14532d] hover:bg-[#eef6f1]/60"
            >
              <span className="inline-flex items-center gap-1.5">
                <Package className="h-4 w-4" />
                <span>
                  {showDetails ? tr.hideOrderDetailsBtn : tr.viewOrderDetailsBtn}
                </span>
              </span>
              {showDetails ? (
                <ChevronUp className="h-4 w-4" />
              ) : (
                <ChevronDown className="h-4 w-4" />
              )}
            </button>

            {showDetails && (
              <div className="space-y-3 border-t border-stone-200 p-3.5 text-xs">
                {orderGroup.subOrders.map((sub) => {
                  const waDigits = normalizeIndianWhatsApp(sub.whatsapp || '');
                  const hasWa = isValidIndian12DigitWhatsApp(waDigits);
                  return (
                    <div
                      key={sub.orderId}
                      className="space-y-2 rounded-xl border border-stone-200 bg-[#f5f8f6] p-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 pb-2">
                        <div>
                          <p className="font-bold text-stone-900">{sub.shopName}</p>
                          <p className="font-mono-nums text-[11px] text-stone-500">
                            {sub.orderId}
                          </p>
                        </div>
                        <span className="font-mono-nums font-extrabold text-[#14532d]">
                          {sub.totalDisplay}
                        </span>
                      </div>

                      {sub.items.length > 0 && (
                        <div className="space-y-1">
                          {sub.items.map((item, idx) => (
                            <div
                              key={`${sub.orderId}-${idx}`}
                              className="flex items-center justify-between gap-2 text-stone-700"
                            >
                              <span>
                                {item.name} ({item.unit}) × {item.qty}
                              </span>
                              <span className="font-mono-nums font-semibold text-stone-900">
                                ₹{item.subtotal}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}

                      {sub.customParchi && (
                        <div className="rounded-lg border border-dashed border-[#14532d]/30 bg-white p-2 text-[11px] text-stone-700 whitespace-pre-wrap">
                          <span className="font-bold text-[#14532d]">
                            {tr.customParchiTag}:{' '}
                          </span>
                          {sub.customParchi}
                        </div>
                      )}

                      {hasWa && (
                        <button
                          type="button"
                          onClick={() => openWhatsAppAnchor(waDigits, sub.fullSlip)}
                          className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-emerald-300 bg-white px-3 text-[11px] font-bold text-[#14532d] hover:bg-emerald-50"
                        >
                          <MessageCircle className="h-3.5 w-3.5" />
                          <span>{tr.contactWhatsAppBtn}</span>
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Footer CTAs */}
        <div className="flex flex-col-reverse gap-2 border-t border-stone-200 bg-stone-50/70 p-4 sm:flex-row sm:px-6">
          <button
            type="button"
            onClick={onContinueShopping}
            className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl border border-stone-300 bg-white px-4 text-xs font-bold text-stone-800 hover:bg-stone-100 sm:text-sm"
          >
            <ShoppingBag className="h-4 w-4 shrink-0" />
            <span>{tr.continueShoppingBtn}</span>
          </button>
          <button
            type="button"
            onClick={onTrackOrder}
            className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-[#14532d] px-4 text-xs font-extrabold text-white shadow-sm hover:bg-[#0f4022] sm:text-sm"
          >
            <Package className="h-4 w-4 shrink-0" />
            <span>{tr.trackOrderBtn}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
