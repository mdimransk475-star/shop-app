import { useEffect, useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import {
  Ban,
  ChevronDown,
  ChevronUp,
  Copy,
  Loader2,
  MessageCircle,
  PackageCheck,
  Star,
} from 'lucide-react';
import { formatFirebaseErrorMessage } from '../firebase';
import { getTranslator, translateOrderStatus } from '../i18n/translations';
import {
  cancelOrderByCustomerInFirestore,
  subscribeCustomerOrders,
} from '../services/firestoreService';
import { sendInAppNotificationSafe } from '../services/marketplaceExtrasService';
import { Language, OrderRecord, OrderStatus, Review, Shop } from '../types/parchi';
import {
  copyTextToClipboard,
  formatOrderDate,
  isValidIndian12DigitWhatsApp,
  loadOrders,
  normalizeIndianWhatsApp,
  openWhatsAppAnchor,
} from '../utils/helpers';
import { ReviewsSection } from './ReviewsSection';

interface CustomerOrdersScreenProps {
  lang: Language;
  shops: Shop[];
  currentUser: User | null;
  reviews?: Review[];
  isAdmin?: boolean;
  onSignInGoogle: () => Promise<void>;
  onBrowseMarket: () => void;
  onOpenProfile?: () => void;
  onNotify?: (msg: string, tone?: 'info' | 'error') => void;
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
  reviews = [],
  isAdmin = false,
  onSignInGoogle,
  onBrowseMarket,
  onOpenProfile,
  onNotify,
}: CustomerOrdersScreenProps) {
  const tr = getTranslator(lang);
  const [localOrders, setLocalOrders] = useState<OrderRecord[]>(() =>
    loadOrders(currentUser?.uid)
  );
  const [remoteOrders, setRemoteOrders] = useState<OrderRecord[]>([]);
  const [ordersLoading, setOrdersLoading] = useState<boolean>(
    Boolean(currentUser?.uid && currentUser.emailVerified)
  );
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [cancellingOrderId, setCancellingOrderId] = useState<string | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancellingBusy, setCancellingBusy] = useState(false);
  const [reviewOrderId, setReviewOrderId] = useState<string | null>(null);
  const [reviewTargetProductId, setReviewTargetProductId] = useState<string>('');
  const [banner, setBanner] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  useEffect(() => {
    setExpandedIds({});
    setCancellingOrderId(null);
    setCancelReason('');
    setReviewOrderId(null);
    setBanner(null);

    if (!currentUser) {
      setRemoteOrders([]);
      setLocalOrders(loadOrders(null));
      setOrdersLoading(false);
      return;
    }

    setLocalOrders(loadOrders(currentUser.uid));
    setRemoteOrders([]);

    if (!currentUser.emailVerified) {
      setOrdersLoading(false);
      return;
    }

    setOrdersLoading(true);
    const unsub = subscribeCustomerOrders(
      currentUser.uid,
      (orders) => {
        setRemoteOrders(orders);
        setOrdersLoading(false);
      },
      (err) => {
        setOrdersLoading(false);
        setBanner({
          type: 'error',
          message: formatFirebaseErrorMessage(err, lang, 'read'),
        });
      }
    );
    return unsub;
  }, [currentUser?.uid, currentUser?.emailVerified, lang]);

  const mergedOrders = useMemo(() => {
    const activeUid = currentUser?.uid || null;
    const map = new Map<string, OrderRecord>();
    for (const lo of localOrders) {
      if (activeUid ? lo.customerUid === activeUid : !lo.customerUid) {
        map.set(lo.orderId, lo);
      }
    }
    if (activeUid) {
      for (const ro of remoteOrders) {
        if (ro.customerUid === activeUid) {
          map.set(ro.orderId, ro);
        }
      }
    }
    return Array.from(map.values()).sort((a, b) =>
      (b.timestamp || '').localeCompare(a.timestamp || '')
    );
  }, [localOrders, remoteOrders, currentUser?.uid]);

  async function handleConfirmCancelOrder(order: OrderRecord) {
    if (!currentUser) return;
    setCancellingBusy(true);
    try {
      await cancelOrderByCustomerInFirestore(order.orderId, cancelReason);
      if (order.shopOwnerUid) {
        void sendInAppNotificationSafe({
          recipientUid: order.shopOwnerUid,
          actorUid: currentUser.uid,
          category: 'order',
          title: `Order ${order.orderId} Cancelled`,
          titleBn: `অর্ডার ${order.orderId} বাতিল হয়েছে`,
          message: `${order.customerName} cancelled this order${
            cancelReason.trim() ? `: ${cancelReason.trim()}` : '.'
          }`,
          messageBn: `${order.customerName} এই অর্ডারটি বাতিল করেছেন।`,
          targetScreen: 'shopkeeper',
          targetEntityId: order.orderId,
        });
      }
      setCancellingOrderId(null);
      setCancelReason('');
      setBanner({
        type: 'success',
        message:
          lang === 'bn'
            ? `অর্ডার ${order.orderId} বাতিল করা হয়েছে।`
            : `Order ${order.orderId} has been cancelled.`,
      });
    } catch (err) {
      setBanner({
        type: 'error',
        message: formatFirebaseErrorMessage(err, lang, 'write'),
      });
    } finally {
      setCancellingBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      {!currentUser && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-stone-200 bg-white px-4 py-3.5 text-xs shadow-2xs">
          <span className="flex-1 min-w-[200px] text-stone-600">
            {tr.ordersSignInHint}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onSignInGoogle}
              className="min-h-[40px] rounded-xl bg-[#14532d] px-4 text-xs font-bold text-white hover:bg-[#0f4022] whitespace-nowrap"
            >
              {tr.signInGoogleBtn}
            </button>
            {onOpenProfile && (
              <button
                type="button"
                onClick={onOpenProfile}
                className="min-h-[40px] rounded-xl border border-stone-300 bg-white px-3.5 text-xs font-bold text-[#14532d] hover:bg-[#eef6f1] whitespace-nowrap"
              >
                {tr.emailSignInTab} / {tr.forgotPasswordLink}
              </button>
            )}
          </div>
        </div>
      )}

      {currentUser && !currentUser.emailVerified && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-semibold text-amber-900">
          <span>{tr.reviewVerifyEmailHint}</span>
          {onOpenProfile && (
            <button
              type="button"
              onClick={onOpenProfile}
              className="min-h-[36px] rounded-xl bg-amber-900 px-3.5 text-xs font-bold text-white hover:bg-amber-950 whitespace-nowrap"
            >
              {tr.navProfile}
            </button>
          )}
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

      {ordersLoading && mergedOrders.length === 0 ? (
        <div className="rounded-3xl border border-stone-200 bg-white p-8 text-center shadow-2xs">
          <Loader2 className="mx-auto mb-3 h-7 w-7 animate-spin text-[#14532d]" />
          <p className="text-xs font-semibold text-stone-600">
            {lang === 'bn'
              ? 'আপনার অর্ডার ইতিহাস লোড হচ্ছে...'
              : 'Loading your order history...'}
          </p>
        </div>
      ) : mergedOrders.length === 0 ? (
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
                      {order.parentOrderId && (
                        <span className="font-mono-nums rounded-md bg-[#eef6f1] px-1.5 py-0.5 text-[10px] font-bold text-[#14532d]">
                          #{order.parentOrderId}
                        </span>
                      )}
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
                      {order.discountTotal && order.discountTotal > 0 ? (
                        <span className="ml-1.5 font-mono-nums text-[11px] font-bold text-[#15803d]">
                          (-₹{order.discountTotal} saved)
                        </span>
                      ) : null}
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

                {status === 'cancelled' && order.cancellationReason && (
                  <p className="mt-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                    {order.cancelledBy ? `[${order.cancelledBy}] ` : ''}
                    {order.cancellationReason}
                  </p>
                )}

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

                {/* Inline Customer Cancellation Reason Box */}
                {cancellingOrderId === order.orderId && (
                  <div className="mt-3 space-y-2 rounded-2xl border border-red-200 bg-red-50/70 p-3.5">
                    <input
                      type="text"
                      value={cancelReason}
                      onChange={(e) => setCancelReason(e.target.value)}
                      placeholder={tr.cancelOrderReasonPh}
                      maxLength={250}
                      className="min-h-[40px] w-full rounded-xl border border-red-200 bg-white px-3 text-xs text-stone-900 focus:border-red-500 focus:outline-none"
                    />
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={cancellingBusy}
                        onClick={() => void handleConfirmCancelOrder(order)}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-red-600 px-3.5 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-60"
                      >
                        {cancellingBusy && (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        )}
                        <span>{tr.confirmCancelOrderBtn}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setCancellingOrderId(null);
                          setCancelReason('');
                        }}
                        className="min-h-[36px] rounded-xl border border-stone-300 bg-white px-3 text-xs font-semibold text-stone-700"
                      >
                        {tr.cancel}
                      </button>
                    </div>
                  </div>
                )}

                {/* Inline Verified Review Panel */}
                {reviewOrderId === order.orderId && (
                  <div className="mt-3 space-y-3 border-t border-stone-100 pt-3">
                    {targetShop && targetShop.items.length > 0 && (
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-semibold text-stone-600">
                          {lang === 'bn' ? 'রিভিউ বিষয়:' : 'Review target:'}
                        </span>
                        <select
                          value={reviewTargetProductId}
                          onChange={(e) => setReviewTargetProductId(e.target.value)}
                          className="min-h-[34px] rounded-xl border border-stone-300 bg-white px-2.5 text-xs font-semibold text-stone-800"
                        >
                          <option value="">
                            {order.shopName} ({lang === 'bn' ? 'সম্পূর্ণ দোকান' : 'Store'})
                          </option>
                          {targetShop.items.map((it) => (
                            <option key={it.id} value={it.id}>
                              {it.name} ({it.unit})
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                    <ReviewsSection
                      lang={lang}
                      targetType={reviewTargetProductId ? 'product' : 'shop'}
                      shopId={order.shopId}
                      productId={reviewTargetProductId || undefined}
                      targetName={
                        reviewTargetProductId
                          ? targetShop?.items.find((i) => i.id === reviewTargetProductId)?.name ||
                            order.shopName
                          : order.shopName
                      }
                      reviews={reviews}
                      customerOrders={mergedOrders}
                      currentUser={currentUser}
                      isAdmin={isAdmin}
                      onOpenProfile={onOpenProfile}
                      onNotify={onNotify}
                    />
                  </div>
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

                  {order.syncedToFirestore &&
                    currentUser &&
                    order.customerUid === currentUser.uid &&
                    (status === 'placed' || status === 'confirmed') && (
                      <button
                        type="button"
                        onClick={() => {
                          setCancellingOrderId(order.orderId);
                          setCancelReason('');
                        }}
                        className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-red-200 bg-red-50 px-3 text-xs font-bold text-red-700 hover:bg-red-100"
                      >
                        <Ban className="h-3.5 w-3.5" />
                        <span>{tr.cancelOrderBtn}</span>
                      </button>
                    )}

                  {order.syncedToFirestore &&
                    currentUser &&
                    order.customerUid === currentUser.uid &&
                    status !== 'cancelled' && (
                      <button
                        type="button"
                        onClick={() => {
                          setReviewTargetProductId('');
                          setReviewOrderId((prev) =>
                            prev === order.orderId ? null : order.orderId
                          );
                        }}
                        className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-amber-200 bg-amber-50 px-3 text-xs font-bold text-amber-800 hover:bg-amber-100"
                      >
                        <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-500" />
                        <span>
                          {lang === 'bn' ? 'রেটিং দিন' : 'Rate & Review'}
                        </span>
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
