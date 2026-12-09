import { useEffect, useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import {
  ChevronDown,
  ChevronUp,
  Copy,
  MessageCircle,
  PackageCheck,
} from 'lucide-react';
import { formatFirebaseErrorMessage } from '../firebase';
import { getTranslator, translateOrderStatus } from '../i18n/translations';
import { subscribeCustomerOrders } from '../services/firestoreService';
import { Language, OrderRecord, OrderStatus, Shop } from '../types/parchi';
import {
  copyTextToClipboard,
  formatOrderDate,
  isValidIndian12DigitWhatsApp,
  loadOrders,
  normalizeIndianWhatsApp,
  openWhatsAppAnchor,
} from '../utils/helpers';

interface CustomerOrdersScreenProps {
  lang: Language;
  shops: Shop[];
  currentUser: User | null;
  onSignInGoogle: () => Promise<void>;
  onBrowseMarket: () => void;
}

const TRACK_STEPS: OrderStatus[] = [
  'placed',
  'confirmed',
  'preparing',
  'out_for_delivery',
  'delivered',
];

export function CustomerOrdersScreen({
  lang,
  shops,
  currentUser,
  onSignInGoogle,
  onBrowseMarket,
}: CustomerOrdersScreenProps) {
  const tr = getTranslator(lang);
  const [localOrders] = useState<OrderRecord[]>(() => loadOrders());
  const [remoteOrders, setRemoteOrders] = useState<OrderRecord[]>([]);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [banner, setBanner] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  useEffect(() => {
    if (!currentUser) {
      setRemoteOrders([]);
      return;
    }
    const unsub = subscribeCustomerOrders(
      currentUser.uid,
      (orders) => setRemoteOrders(orders),
      (err) => {
        setBanner({
          type: 'error',
          message: formatFirebaseErrorMessage(err, lang, 'read'),
        });
      }
    );
    return unsub;
  }, [currentUser?.uid, lang]);

  const mergedOrders = useMemo(() => {
    const map = new Map<string, OrderRecord>();
    for (const lo of localOrders) {
      map.set(lo.orderId, lo);
    }
    for (const ro of remoteOrders) {
      map.set(ro.orderId, ro);
    }
    return Array.from(map.values()).sort((a, b) =>
      (b.timestamp || '').localeCompare(a.timestamp || '')
    );
  }, [localOrders, remoteOrders]);

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      {!currentUser && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-stone-200 bg-white px-4 py-3.5 text-xs shadow-2xs">
          <span className="flex-1 min-w-[200px] text-stone-600">
            {tr.ordersSignInHint}
          </span>
          <button
            type="button"
            onClick={onSignInGoogle}
            className="min-h-[40px] rounded-xl bg-[#14532d] px-4 text-xs font-bold text-white hover:bg-[#0f4022] whitespace-nowrap"
          >
            {tr.signInGoogleBtn}
          </button>
        </div>
      )}

      {banner && (
        <div
          className={`rounded-2xl border px-4 py-3 text-xs font-semibold ${
            banner.type === 'success'
              ? 'border-[#14532d]/20 bg-[#eef6f1] text-[#14532d]'
              : 'border-red-200 bg-red-50 text-red-700'
          }`}
        >
          {banner.message}
        </div>
      )}

      {mergedOrders.length === 0 ? (
        <div className="rounded-3xl border border-stone-200 bg-white p-8 text-center shadow-2xs">
          <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-[#eef6f1] text-[#14532d]">
            <PackageCheck className="h-7 w-7" />
          </div>
          <p className="text-sm font-semibold text-stone-700">
            {tr.noCustomerOrders}
          </p>
          <button
            type="button"
            onClick={onBrowseMarket}
            className="mt-5 min-h-[44px] rounded-xl bg-[#14532d] px-5 text-xs font-bold text-white hover:bg-[#0f4022]"
          >
            {tr.heroExploreBtn}
          </button>
        </div>
      ) : (
        <div className="space-y-3.5">
          {mergedOrders.map((order) => {
            const isExpanded = Boolean(expandedIds[order.orderId]);
            const status = order.status || 'placed';
            const stepIndex = TRACK_STEPS.indexOf(status);
            const targetShop = shops.find((s) => s.id === order.shopId);
            const waDigits = targetShop
              ? normalizeIndianWhatsApp(targetShop.whatsapp)
              : '';
            const hasWa = isValidIndian12DigitWhatsApp(waDigits);
            const itemCount = (order.items || []).reduce(
              (acc, i) => acc + Number(i.qty || 0),
              0
            );

            return (
              <article
                key={order.orderId}
                className="rounded-3xl border border-stone-200/90 bg-white p-4 shadow-2xs sm:p-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-stone-500">
                      <span className="font-mono-nums font-bold text-stone-900">
                        {order.orderId}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{formatOrderDate(order.timestamp, lang)}</span>
                    </div>
                    <h3 className="font-display mt-1 text-base font-bold text-stone-900 sm:text-lg">
                      {order.shopName}
                    </h3>
                    <p className="mt-0.5 text-xs text-stone-600">
                      {tr.itemsShort(itemCount)}
                      {order.customParchi ? ` + ${tr.customParchiTag}` : ''} ·{' '}
                      <span className="font-mono-nums font-bold text-[#14532d]">
                        {order.totalDisplay || `₹${order.total}`}
                      </span>
                    </p>
                  </div>

                  <span
                    className={`text-xs font-bold ${
                      status === 'cancelled'
                        ? 'text-red-700'
                        : status === 'delivered'
                          ? 'text-[#14532d]'
                          : 'text-[#15803d]'
                    }`}
                  >
                    {tr.orderStatusLabel}: {translateOrderStatus(lang, status)}
                  </span>
                </div>

                {/* Live Progress Tracker */}
                {status !== 'cancelled' && (
                  <div className="mt-4 grid grid-cols-5 gap-1.5">
                    {TRACK_STEPS.map((st, idx) => {
                      const reached = stepIndex >= idx;
                      return (
                        <div key={st} className="space-y-1">
                          <div
                            className={`h-1.5 w-full rounded-full ${
                              reached ? 'bg-[#14532d]' : 'bg-stone-200'
                            }`}
                          />
                          <p
                            className={`truncate text-[10px] font-semibold ${
                              reached ? 'text-[#14532d]' : 'text-stone-400'
                            }`}
                          >
                            {translateOrderStatus(lang, st)}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                )}

                {isExpanded && (
                  <pre className="mt-3 whitespace-pre-wrap rounded-2xl border border-dashed border-[#14532d]/25 bg-[#f5f8f6] p-3.5 text-xs text-stone-800 font-sans">
                    {order.fullSlip}
                  </pre>
                )}

                <div className="mt-3.5 flex flex-wrap items-center gap-2 border-t border-stone-100 pt-3">
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedIds((prev) => ({
                        ...prev,
                        [order.orderId]: !prev[order.orderId],
                      }))
                    }
                    className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-stone-300 bg-white px-3 text-xs font-semibold text-stone-800 hover:bg-stone-50"
                  >
                    {isExpanded ? (
                      <ChevronUp className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5" />
                    )}
                    <span>
                      {isExpanded ? tr.hideSlip : tr.viewFullSlip}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={async () => {
                      const ok = await copyTextToClipboard(order.fullSlip || '');
                      if (ok) {
                        setBanner({ type: 'success', message: tr.slipCopied });
                      }
                    }}
                    className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-stone-300 bg-white px-3 text-xs font-semibold text-stone-800 hover:bg-stone-50"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    <span>{tr.copySlipBtn}</span>
                  </button>

                  {hasWa && (
                    <button
                      type="button"
                      onClick={() =>
                        openWhatsAppAnchor(waDigits, order.fullSlip || '')
                      }
                      className="inline-flex min-h-[38px] items-center gap-1 rounded-xl bg-[#eef6f1] px-3 text-xs font-bold text-[#14532d] hover:bg-[#dff0e5]"
                    >
                      <MessageCircle className="h-3.5 w-3.5" />
                      <span>{tr.reopenWhatsApp}</span>
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
