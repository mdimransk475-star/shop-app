import { useEffect, useState } from 'react';
import { ArrowRight, Heart, MapPin, Star } from 'lucide-react';
import { getTranslator, translateCategory } from '../i18n/translations';
import { buildFavoriteId } from '../services/marketplaceExtrasService';
import { FavoriteItem, Language, Offer, Review, Shop } from '../types/parchi';
import {
  getShopCoverImage,
  isShopOpenForOrders,
} from '../utils/helpers';
import { getOfferTimingState } from '../utils/istTime';
import { DefaultShopPlaceholder } from './DefaultShopPlaceholder';
import { OfferCountdownBadge } from './OfferCountdownBadge';
import { computeReviewSummary } from './ReviewsSection';

interface ShopCardProps {
  lang: Language;
  shop: Shop;
  displayDistanceMeters?: number;
  reviews?: Review[];
  offers?: Offer[];
  favorites?: FavoriteItem[];
  onToggleFavorite?: (input: {
    targetType: 'shop' | 'product';
    shopId: string;
    productId?: string;
    title: string;
    subtitle?: string;
    imageUrl?: string;
  }) => void;
  onOpenShop: (shopId: string) => void;
}

export function ShopCard({
  lang,
  shop,
  displayDistanceMeters,
  reviews = [],
  offers = [],
  favorites = [],
  onToggleFavorite,
  onOpenShop,
}: ShopCardProps) {
  const tr = getTranslator(lang);
  const coverUrl = getShopCoverImage(shop);
  const [imgBroken, setImgBroken] = useState(false);

  useEffect(() => {
    setImgBroken(false);
  }, [shop.id, coverUrl]);

  const isOpen = isShopOpenForOrders(shop);
  const count = shop.items.length || shop.itemCount || 0;
  const distMeters =
    typeof displayDistanceMeters === 'number'
      ? displayDistanceMeters
      : shop.distanceMeters;
  const distLabel =
    distMeters >= 1000
      ? `${(distMeters / 1000).toFixed(1)} km`
      : `${Math.round(distMeters)} m`;
  const locationLabel = [shop.villageName || shop.areaName, shop.districtName]
    .filter(Boolean)
    .join(', ');
  const subParts = [translateCategory(lang, shop.category)];
  if (locationLabel) subParts.push(locationLabel);
  if (shop.landmark) subParts.push(shop.landmark);

  const ratingSummary = computeReviewSummary(reviews, 'shop', shop.id);
  const activeOffer =
    offers.find(
      (o) =>
        o.shopId === shop.id &&
        o.scopeType === 'shop' &&
        getOfferTimingState(o).status === 'active'
    ) ||
    offers.find(
      (o) => o.shopId === shop.id && getOfferTimingState(o).status === 'active'
    ) ||
    null;

  const isFav = favorites.some(
    (f) => f.id === buildFavoriteId('shop', shop.id)
  );

  return (
    <article className="group flex h-full flex-col justify-between overflow-hidden rounded-2xl border border-stone-200/90 bg-white shadow-[0_2px_8px_rgba(17,28,22,0.04)] transition-all duration-200 hover:-translate-y-0.5 hover:border-[#14532d]/40 hover:shadow-[0_10px_24px_rgba(20,83,45,0.09)]">
      <div>
        {/* Storefront Cover Photo */}
        <div className="relative">
          <button
            type="button"
            onClick={() => onOpenShop(shop.id)}
            className="relative block aspect-[16/10] w-full overflow-hidden border-b border-stone-100 bg-[#eef5f0] text-left focus:outline-none"
          >
            {coverUrl && !imgBroken ? (
              <img
                key={`${shop.id}-${coverUrl}`}
                src={coverUrl}
                alt={shop.name}
                loading="lazy"
                referrerPolicy="no-referrer"
                onError={() => setImgBroken(true)}
                className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
              />
            ) : (
              <DefaultShopPlaceholder
                lang={lang}
                shopName={shop.name}
                category={shop.category}
                compact
              />
            )}
          </button>

          {onToggleFavorite && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleFavorite({
                  targetType: 'shop',
                  shopId: shop.id,
                  title: shop.name,
                  subtitle: locationLabel || shop.category,
                  imageUrl: coverUrl || undefined,
                });
              }}
              aria-label={isFav ? 'Remove from favorites' : 'Save to favorites'}
              className="absolute right-2.5 top-2.5 flex h-8 w-8 items-center justify-center rounded-full bg-white/90 text-stone-700 shadow-xs transition-transform hover:scale-105"
            >
              <Heart
                className={`h-4 w-4 ${
                  isFav ? 'fill-red-500 text-red-500' : 'text-stone-600'
                }`}
              />
            </button>
          )}
        </div>

        {/* Shop Identity & Clean Unboxed Metadata */}
        <div className="p-4 pb-2">
          <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold">
            <span className={isOpen ? 'text-[#14532d]' : 'text-amber-700'}>
              {isOpen ? tr.shopOpen : tr.shopClosed}
            </span>
            {shop.isFeatured && (
              <>
                <span aria-hidden="true" className="text-stone-300">
                  ·
                </span>
                <span className="text-[#15803d]">{tr.featuredTag}</span>
              </>
            )}
            <span aria-hidden="true" className="text-stone-300">
              ·
            </span>
            <span className="font-mono-nums text-stone-700">{distLabel}</span>
            {ratingSummary.count > 0 && (
              <>
                <span aria-hidden="true" className="text-stone-300">
                  ·
                </span>
                <span className="inline-flex items-center gap-0.5 font-mono-nums text-amber-700">
                  <Star className="h-3 w-3 fill-amber-400 text-amber-500" />
                  <span>{ratingSummary.average.toFixed(1)}</span>
                  <span className="text-stone-400">({ratingSummary.count})</span>
                </span>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={() => onOpenShop(shop.id)}
            className="mt-1 block w-full text-left focus:outline-none"
          >
            <h3 className="font-display truncate text-base font-bold text-stone-900 transition-colors group-hover:text-[#14532d] sm:text-lg">
              {shop.name}
            </h3>
          </button>

          <p className="mt-1 flex items-center gap-1 truncate text-xs text-stone-500">
            <MapPin className="h-3.5 w-3.5 shrink-0 text-[#14532d]/65" />
            <span className="truncate">{subParts.join(' · ')}</span>
          </p>

          {(shop.deliveryInfo || shop.description) && (
            <p className="mt-1.5 line-clamp-1 text-xs text-stone-500">
              {shop.deliveryInfo || shop.description}
            </p>
          )}

          {activeOffer && (
            <div className="mt-2">
              <OfferCountdownBadge offer={activeOffer} lang={lang} compact />
            </div>
          )}
        </div>
      </div>

      {/* Footer: Item Count + View Shop CTA */}
      <div className="flex items-center justify-between gap-3 border-t border-stone-100 px-4 py-3">
        <span className="font-mono-nums text-xs font-semibold text-stone-600">
          {tr.productsCount(count)}
        </span>
        <button
          type="button"
          onClick={() => onOpenShop(shop.id)}
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#eef6f1] px-4 text-xs font-bold text-[#14532d] transition-colors group-hover:bg-[#14532d] group-hover:text-white whitespace-nowrap shrink-0"
        >
          <span>{tr.viewShopBtn}</span>
          <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
        </button>
      </div>
    </article>
  );
}
