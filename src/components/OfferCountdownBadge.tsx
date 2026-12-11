import { useEffect, useRef, useState } from 'react';
import { Clock, Sparkles } from 'lucide-react';
import { Language, Offer } from '../types/parchi';
import {
  formatCountdown,
  formatIstDateTime,
  formatOfferDiscountBadge,
  getOfferTimingState,
} from '../utils/istTime';

interface OfferCountdownBadgeProps {
  offer: Offer;
  lang: Language;
  compact?: boolean;
  showSchedule?: boolean;
  onExpired?: () => void;
}

export function OfferCountdownBadge({
  offer,
  lang,
  compact = false,
  showSchedule = false,
  onExpired,
}: OfferCountdownBadgeProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const firedExpiredRef = useRef(false);

  useEffect(() => {
    setNowMs(Date.now());
    firedExpiredRef.current = false;
  }, [offer.id, offer.startsAt, offer.endsAt, offer.enabled]);

  const timing = getOfferTimingState(offer, nowMs);

  useEffect(() => {
    if (timing.status === 'expired' && !firedExpiredRef.current) {
      firedExpiredRef.current = true;
      onExpired?.();
      return;
    }
    if (timing.status !== 'active' && timing.status !== 'upcoming') {
      return;
    }
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [timing.status, onExpired]);

  const badgeText = formatOfferDiscountBadge(offer, lang);

  if (timing.status === 'paused') {
    return (
      <span className="inline-flex items-center gap-1 rounded-md bg-stone-100 px-2 py-0.5 text-[10px] font-bold text-stone-600">
        {lang === 'bn' ? 'সাময়িক বন্ধ' : 'Paused'}
      </span>
    );
  }

  if (timing.status === 'expired') {
    return (
      <span className="inline-flex items-center gap-1 rounded-md bg-red-50 px-2 py-0.5 text-[10px] font-bold text-red-700 border border-red-200">
        <Clock className="h-3 w-3 shrink-0" />
        <span>{lang === 'bn' ? 'অফারের মেয়াদ শেষ' : 'Expired'}</span>
      </span>
    );
  }

  if (timing.status === 'upcoming') {
    return (
      <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800 border border-amber-200">
        <Clock className="h-3 w-3 shrink-0" />
        <span className="font-mono-nums">
          {lang === 'bn' ? 'শুরু: ' : 'Starts in '}
          {formatCountdown(timing.startsInMs, lang)}
        </span>
      </span>
    );
  }

  if (compact) {
    return (
      <span className="inline-flex items-center gap-1 rounded-md bg-[#14532d] px-1.5 py-0.5 text-[10px] font-bold text-white shadow-2xs">
        <Sparkles className="h-2.5 w-2.5 shrink-0" />
        <span>{badgeText}</span>
        <span aria-hidden="true" className="opacity-60">
          ·
        </span>
        <span className="font-mono-nums">
          {formatCountdown(timing.remainingMs, lang)}
        </span>
      </span>
    );
  }

  return (
    <div className="inline-flex flex-wrap items-center gap-1.5 rounded-lg border border-emerald-200 bg-[#eef6f1] px-2.5 py-1 text-[11px] font-bold text-[#14532d]">
      <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#15803d]" />
      <span>{badgeText}</span>
      <span className="inline-flex items-center gap-1 rounded-md bg-white px-1.5 py-0.5 font-mono-nums text-[10px] text-[#14532d] border border-emerald-200">
        <Clock className="h-3 w-3 shrink-0" />
        <span>
          {lang === 'bn' ? 'বাকি ' : 'Ends '}
          {formatCountdown(timing.remainingMs, lang)}
        </span>
      </span>
      {showSchedule && offer.endsAt && (
        <span className="text-[10px] font-medium text-stone-600">
          ({formatIstDateTime(offer.endsAt, lang)})
        </span>
      )}
    </div>
  );
}
