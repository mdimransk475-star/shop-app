import { Store } from 'lucide-react';
import { translateCategory } from '../i18n/translations';
import { Language, ShopCategory } from '../types/parchi';

interface DefaultShopPlaceholderProps {
  lang: Language;
  shopName?: string;
  category?: ShopCategory;
  className?: string;
  compact?: boolean;
}

export function DefaultShopPlaceholder({
  lang,
  shopName,
  category = 'Kirana',
  className = '',
  compact = false,
}: DefaultShopPlaceholderProps) {
  const initial = (shopName || '').trim().charAt(0).toUpperCase();

  return (
    <div
      className={`relative flex h-full w-full flex-col items-center justify-center overflow-hidden bg-gradient-to-br from-[#eef6f1] via-[#e4f1e9] to-[#d6eada] text-[#14532d] select-none ${className}`}
    >
      {/* Subtle architectural awning stripe accent */}
      <div
        aria-hidden="true"
        className="absolute inset-x-0 top-0 h-2 bg-gradient-to-r from-[#14532d]/85 via-[#1b6d3c]/80 to-[#14532d]/85"
      />

      <div
        className={`flex items-center justify-center rounded-2xl border border-[#14532d]/15 bg-white/90 text-[#14532d] shadow-xs ${
          compact ? 'h-11 w-11' : 'h-14 w-14'
        }`}
      >
        <Store className={compact ? 'h-5 w-5' : 'h-7 w-7'} />
      </div>

      <div className="mt-2.5 flex max-w-[85%] flex-col items-center text-center">
        {shopName && !compact && (
          <span className="font-display line-clamp-1 text-sm font-bold text-[#14532d]">
            {shopName}
          </span>
        )}
        <span className="mt-0.5 inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#14532d]/80">
          {initial && compact && (
            <span className="font-mono-nums font-bold">{initial} ·</span>
          )}
          <span>{translateCategory(lang, category)}</span>
        </span>
      </div>
    </div>
  );
}
