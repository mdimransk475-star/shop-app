import { FormEvent, useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import {
  CheckCircle2,
  Loader2,
  MessageSquarePlus,
  ShieldCheck,
  Star,
  Trash2,
} from 'lucide-react';
import { getTranslator } from '../i18n/translations';
import {
  deleteReviewInFirestore,
  submitVerifiedReviewInFirestore,
} from '../services/marketplaceExtrasService';
import { Language, OrderRecord, Review } from '../types/parchi';
import { formatOrderDate } from '../utils/helpers';

interface ReviewsSectionProps {
  lang: Language;
  targetType: 'shop' | 'product';
  shopId: string;
  productId?: string;
  targetName: string;
  reviews: Review[];
  customerOrders: OrderRecord[];
  currentUser: User | null;
  isAdmin?: boolean;
  onOpenProfile?: () => void;
  onNotify?: (msg: string, tone?: 'info' | 'error') => void;
}

export function computeReviewSummary(
  reviews: Review[],
  targetType: 'shop' | 'product',
  shopId: string,
  productId?: string
): { average: number; count: number } {
  const matched = reviews.filter(
    (r) =>
      r.targetType === targetType &&
      r.shopId === shopId &&
      (targetType === 'shop' ? true : r.productId === productId)
  );
  if (matched.length === 0) return { average: 0, count: 0 };
  const sum = matched.reduce((acc, r) => acc + Number(r.rating || 0), 0);
  return {
    average: Math.round((sum / matched.length) * 10) / 10,
    count: matched.length,
  };
}

export function ReviewsSection({
  lang,
  targetType,
  shopId,
  productId,
  targetName,
  reviews,
  customerOrders,
  currentUser,
  isAdmin = false,
  onOpenProfile,
  onNotify,
}: ReviewsSectionProps) {
  const tr = getTranslator(lang);
  const [rating, setRating] = useState<number>(5);
  const [comment, setComment] = useState('');
  const [selectedOrderId, setSelectedOrderId] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const targetReviews = useMemo(
    () =>
      reviews.filter(
        (r) =>
          r.targetType === targetType &&
          r.shopId === shopId &&
          (targetType === 'shop' ? true : r.productId === productId)
      ),
    [reviews, targetType, shopId, productId]
  );

  const summary = useMemo(() => {
    if (targetReviews.length === 0) {
      return { average: 0, count: 0, dist: [0, 0, 0, 0, 0] };
    }
    const dist = [0, 0, 0, 0, 0];
    let sum = 0;
    for (const r of targetReviews) {
      const clamped = Math.max(1, Math.min(5, Math.round(r.rating || 5)));
      dist[5 - clamped] += 1;
      sum += clamped;
    }
    return {
      average: Math.round((sum / targetReviews.length) * 10) / 10,
      count: targetReviews.length,
      dist,
    };
  }, [targetReviews]);

  const alreadyReviewedOrderIds = useMemo(
    () => new Set(targetReviews.map((r) => r.orderId)),
    [targetReviews]
  );

  const eligibleOrders = useMemo(() => {
    if (!currentUser) return [];
    return customerOrders.filter(
      (o) =>
        Boolean(o.syncedToFirestore) &&
        o.customerUid === currentUser.uid &&
        o.shopId === shopId &&
        o.status !== 'cancelled' &&
        !alreadyReviewedOrderIds.has(o.orderId)
    );
  }, [customerOrders, currentUser, shopId, alreadyReviewedOrderIds]);

  const effectiveOrderId =
    eligibleOrders.find((o) => o.orderId === selectedOrderId)?.orderId ||
    eligibleOrders[0]?.orderId ||
    '';

  async function handleSubmitReview(e: FormEvent) {
    e.preventDefault();
    if (!currentUser || !currentUser.emailVerified || !effectiveOrderId) return;
    setSubmitting(true);
    try {
      await submitVerifiedReviewInFirestore({
        targetType,
        shopId,
        productId,
        orderId: effectiveOrderId,
        customerUid: currentUser.uid,
        customerName:
          currentUser.displayName?.trim() ||
          currentUser.email?.split('@')[0] ||
          'Verified Customer',
        rating,
        comment,
      });
      setComment('');
      setRating(5);
      onNotify?.(
        lang === 'bn'
          ? 'আপনার যাচাইকৃত রিভিউ প্রকাশিত হয়েছে!'
          : 'Your verified review has been published!',
        'info'
      );
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Could not submit review. Please try again.';
      onNotify?.(msg, 'error');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDeleteReview(id: string) {
    setDeletingId(id);
    try {
      await deleteReviewInFirestore(id);
      setConfirmDeleteId(null);
      onNotify?.(
        lang === 'bn' ? 'রিভিউ মুছে ফেলা হয়েছে।' : 'Review deleted.',
        'info'
      );
    } catch (err) {
      onNotify?.(
        err instanceof Error ? err.message : 'Failed to delete review.',
        'error'
      );
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <section className="rounded-3xl border border-stone-200 bg-white p-5 shadow-2xs space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-base font-bold text-stone-900 sm:text-lg">
            {tr.verifiedReviewsTitle}
          </h3>
          <p className="text-xs text-stone-500">
            {lang === 'bn'
              ? `${targetName}-এর জন্য ক্রেতাদের প্রকৃত মতামত`
              : `Verified customer ratings for ${targetName}`}
          </p>
        </div>
        {summary.count > 0 && (
          <div className="flex items-center gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-3 py-1.5">
            <Star className="h-4 w-4 fill-amber-500 text-amber-500" />
            <span className="font-mono-nums text-sm font-extrabold text-amber-950">
              {summary.average.toFixed(1)}
            </span>
            <span className="text-xs font-semibold text-amber-800">
              ({summary.count})
            </span>
          </div>
        )}
      </div>

      {/* Star Breakdown Bar */}
      {summary.count > 0 && (
        <div className="grid grid-cols-1 gap-1.5 rounded-2xl border border-stone-100 bg-[#f6f8f7] p-3.5 sm:grid-cols-5 sm:gap-3">
          {[5, 4, 3, 2, 1].map((star, idx) => {
            const count = summary.dist[idx] || 0;
            const pct = Math.round((count / summary.count) * 100);
            return (
              <div key={star} className="flex items-center gap-2 text-xs">
                <span className="w-7 font-mono-nums font-bold text-stone-700">
                  {star}★
                </span>
                <div className="h-2 flex-1 overflow-hidden rounded-full bg-stone-200">
                  <div
                    className="h-full rounded-full bg-amber-500 transition-all"
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <span className="w-6 text-right font-mono-nums text-[11px] text-stone-500">
                  {count}
                </span>
              </div>
            );
          })}
        </div>
      )}

      {/* Write Verified Review Form */}
      <div className="rounded-2xl border border-stone-200 bg-[#f8fbf9] p-4">
        {!currentUser ? (
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-stone-600">
            <span>{tr.reviewSignInHint}</span>
            {onOpenProfile && (
              <button
                type="button"
                onClick={onOpenProfile}
                className="rounded-xl bg-[#14532d] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#0f4022]"
              >
                {tr.navProfile}
              </button>
            )}
          </div>
        ) : !currentUser.emailVerified ? (
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-amber-800">
            <span>{tr.reviewVerifyEmailHint}</span>
            {onOpenProfile && (
              <button
                type="button"
                onClick={onOpenProfile}
                className="rounded-xl bg-amber-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-amber-800"
              >
                {tr.verifyEmailBtn}
              </button>
            )}
          </div>
        ) : eligibleOrders.length === 0 ? (
          <p className="flex items-center gap-2 text-xs font-medium text-stone-600">
            <ShieldCheck className="h-4 w-4 shrink-0 text-[#14532d]" />
            <span>{tr.reviewRequiresOrderHint}</span>
          </p>
        ) : (
          <form onSubmit={(e) => void handleSubmitReview(e)} className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#14532d]">
                <MessageSquarePlus className="h-4 w-4" />
                <span>{tr.writeReviewTitle}</span>
              </span>

              <select
                value={effectiveOrderId}
                onChange={(e) => setSelectedOrderId(e.target.value)}
                aria-label={tr.selectOrderForReview}
                className="min-h-[34px] rounded-xl border border-stone-200 bg-white px-2.5 text-xs font-semibold text-stone-800 focus:border-[#14532d] focus:outline-none"
              >
                {eligibleOrders.map((o) => (
                  <option key={o.orderId} value={o.orderId}>
                    {o.orderId} · {formatOrderDate(o.timestamp, lang)}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-1.5">
              {[1, 2, 3, 4, 5].map((starVal) => (
                <button
                  key={starVal}
                  type="button"
                  onClick={() => setRating(starVal)}
                  aria-label={`${starVal} stars`}
                  className="rounded-lg p-1 transition-transform hover:scale-110"
                >
                  <Star
                    className={`h-6 w-6 ${
                      starVal <= rating
                        ? 'fill-amber-400 text-amber-500'
                        : 'text-stone-300'
                    }`}
                  />
                </button>
              ))}
              <span className="ml-2 font-mono-nums text-xs font-bold text-stone-700">
                {rating} / 5
              </span>
            </div>

            <textarea
              rows={2}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder={tr.reviewCommentPh}
              maxLength={800}
              className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs text-stone-900 placeholder:text-stone-400 focus:border-[#14532d] focus:outline-none sm:text-sm"
            />

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#14532d] px-4 text-xs font-bold text-white hover:bg-[#0f4022] disabled:opacity-60"
            >
              {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>{tr.submitReviewBtn}</span>
            </button>
          </form>
        )}
      </div>

      {/* Reviews List */}
      {targetReviews.length === 0 ? (
        <p className="py-2 text-center text-xs text-stone-500">
          {tr.noReviewsYet}
        </p>
      ) : (
        <div className="space-y-2.5">
          {targetReviews.map((rev) => (
            <div
              key={rev.id}
              className="rounded-2xl border border-stone-200/80 bg-white p-3.5"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold text-stone-900">
                      {rev.customerName}
                    </span>
                    <span className="inline-flex items-center gap-0.5 rounded-md bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-[#14532d]">
                      <CheckCircle2 className="h-3 w-3" />
                      <span>{tr.verifiedBuyerBadge}</span>
                    </span>
                    <span className="font-mono-nums text-[10px] text-stone-400">
                      #{rev.orderId}
                    </span>
                  </div>
                  <div className="mt-1 flex items-center gap-0.5">
                    {[1, 2, 3, 4, 5].map((s) => (
                      <Star
                        key={s}
                        className={`h-3.5 w-3.5 ${
                          s <= rev.rating
                            ? 'fill-amber-400 text-amber-500'
                            : 'text-stone-200'
                        }`}
                      />
                    ))}
                    {rev.createdAt && (
                      <span className="ml-2 text-[10px] text-stone-400">
                        {formatOrderDate(rev.createdAt, lang)}
                      </span>
                    )}
                  </div>
                </div>

                {isAdmin && (
                  <div className="shrink-0">
                    {confirmDeleteId === rev.id ? (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={deletingId === rev.id}
                          onClick={() => void handleDeleteReview(rev.id)}
                          className="rounded-lg bg-red-600 px-2 py-1 text-[10px] font-bold text-white"
                        >
                          {deletingId === rev.id ? '...' : tr.confirmAction}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="rounded-lg border border-stone-200 px-2 py-1 text-[10px] font-semibold text-stone-600"
                        >
                          {tr.cancel}
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(rev.id)}
                        aria-label={tr.deleteBtn}
                        className="rounded-lg p-1.5 text-stone-400 hover:bg-red-50 hover:text-red-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                )}
              </div>

              {rev.comment && (
                <p className="mt-2 whitespace-pre-line text-xs leading-relaxed text-stone-700">
                  {rev.comment}
                </p>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
