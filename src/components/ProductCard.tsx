import { useEffect, useState } from 'react';
import {
  Heart,
  ImageOff,
  Minus,
  Plus,
  ShoppingBag,
  Star,
  Zap,
} from 'lucide-react';
import { getTranslator } from '../i18n/translations';
import { buildFavoriteId } from '../services/marketplaceExtrasService';
import {
  FavoriteItem,
  Language,
  Offer,
  ProductItem,
  Review,
  Shop,
} from '../types/parchi';
import {
  getDiscountPercent,
  getPrimaryProductImageUrl,
  getProductImages,
  isShopOpenForOrders,
} from '../utils/helpers';
import {
  computeSingleUnitDiscount,
  getBestActiveOfferForProduct,
} from '../utils/istTime';
import { OfferCountdownBadge } from './OfferCountdownBadge';
import { computeReviewSummary } from './ReviewsSection';

interface ProductCardProps {
  lang: Language;
  item: ProductItem;
  shop?: Shop;
  qty: number;
  showShopName?: boolean;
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
  onInspect: (item: ProductItem, shop?: Shop) => void;
  onUpdateQty?: (item: ProductItem, delta: number, shop?: Shop) => void;
  onBuyNow?: (item: ProductItem, shop?: Shop) => void;
}

export function ProductCard({
  lang,
  item,
  shop,
  qty,
  showShopName = true,
  reviews = [],
  offers = [],
  favorites = [],
  onToggleFavorite,
  onInspect,
  onUpdateQty,
  onBuyNow,
}: ProductCardProps) {
  const tr = getTranslator(lang);
  const primaryUrl = getPrimaryProductImageUrl(item);
  const [imgBroken, setImgBroken] = useState(false);

  useEffect(() => {
    setImgBroken(false);
  }, [primaryUrl]);

  const allImages = getProductImages(item);
  const inStock = item.inStock !== false;
  const shopOpen = shop ? isShopOpenForOrders(shop) : true;
  const canOrder = inStock && shopOpen;
  const discountPct = getDiscountPercent(item.price, item.mrp);
  const parentShopId = shop?.id || item.shopId || '';
  const bestOffer = getBestActiveOfferForProduct(
    offers,
    parentShopId,
    item.id,
    item.price
  );
  const offerSaving = bestOffer
    ? computeSingleUnitDiscount(item.price, bestOffer)
    : 0;
  const effectivePrice = Math.max(0, item.price - offerSaving);
  const strikePrice =
    offerSaving > 0 ? item.price : discountPct > 0 && item.mrp ? item.mrp : 0;

  const ratingSummary = computeReviewSummary(
    reviews,
    'product',
    parentShopId,
    item.id
  );
  const isFav = Boolean(
    parentShopId &&
      favorites.some(
        (f) => f.id === buildFavoriteId('product', parentShopId, item.id)
      )
  );

  return (
    <article className="group flex h-full flex-col justify-between overflow-hidden rounded-2xl border border-stone-200/90 bg-white shadow-[0_2px_6px_rgba(17,28,22,0.04)] transition-all duration-200 hover:-translate-y-0.5 hover:border-[#14532d]/40 hover:shadow-[0_10px_22px_rgba(20,83,45,0.08)]">
      <div>
        {/* Uniform 4:3 Product Media */}
        <div className="relative">
          <button
            type="button"
            onClick={() => onInspect(item, shop)}
            className="relative block aspect-[4/3] w-full overflow-hidden border-b border-stone-100 bg-[#f4f7f5] text-left focus:outline-none"
          >
            {primaryUrl && !imgBroken ? (
              <img
                src={primaryUrl}
                alt={item.name}
                loading="lazy"
                referrerPolicy="no-referrer"
                onError={() => setImgBroken(true)}
                className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
              />
            ) : (
              <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 px-3 text-[#14532d]/45">
                {primaryUrl && imgBroken ? (
                  <ImageOff className="h-7 w-7" />
                ) : (
                  <ShoppingBag className="h-7 w-7" />
                )}
                <span className="max-w-full truncate text-[11px] font-medium text-stone-500">
                  {item.unit}
                </span>
              </div>
            )}

            {allImages.length > 1 && (
              <span className="absolute bottom-2 right-2 rounded-md bg-black/65 px-1.5 py-0.5 text-[10px] font-semibold text-white tabular-nums backdrop-blur-xs">
                {tr.photosCount(allImages.length)}
              </span>
            )}
          </button>

          {onToggleFavorite && parentShopId && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleFavorite({
                  targetType: 'product',
                  shopId: parentShopId,
                  productId: item.id,
                  title: item.name,
                  subtitle: `${item.unit} · ₹${item.price}${shop ? ` · ${shop.name}` : ''}`,
                  imageUrl: primaryUrl || undefined,
                });
              }}
              aria-label={isFav ? 'Remove from favorites' : 'Save to favorites'}
              className="absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-full bg-white/90 text-stone-700 shadow-xs transition-transform hover:scale-105"
            >
              <Heart
                className={`h-3.5 w-3.5 ${
                  isFav ? 'fill-red-500 text-red-500' : 'text-stone-600'
                }`}
              />
            </button>
          )}
        </div>

        {/* Clean Metadata & Pricing */}
        <div className="p-3.5 pb-0">
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span
              className={`truncate font-semibold ${
                !shopOpen
                  ? 'text-amber-700'
                  : inStock
                    ? 'text-[#14532d]'
                    : 'text-red-700'
              }`}
            >
              {!shopOpen
                ? tr.shopClosed
                : inStock
                  ? tr.inStock
                  : tr.outOfStock}
            </span>

            {ratingSummary.count > 0 ? (
              <span className="inline-flex shrink-0 items-center gap-0.5 font-mono-nums font-bold text-amber-700">
                <Star className="h-3 w-3 fill-amber-400 text-amber-500" />
                <span>{ratingSummary.average.toFixed(1)}</span>
                <span className="text-stone-400">({ratingSummary.count})</span>
              </span>
            ) : (
              (discountPct > 0 || item.offerLabel) && (
                <span className="shrink-0 font-bold text-[#15803d]">
                  {discountPct > 0 ? tr.offPercent(discountPct) : item.offerLabel}
                </span>
              )
            )}
          </div>

          <button
            type="button"
            onClick={() => onInspect(item, shop)}
            className="mt-1 block w-full text-left focus:outline-none"
          >
            <h3 className="line-clamp-2 min-h-[2.45rem] text-sm font-bold leading-snug text-stone-900 transition-colors group-hover:text-[#14532d]">
              {item.name}
            </h3>
          </button>

          <p className="mt-0.5 truncate text-xs text-stone-500">
            {[item.brand, item.unit].filter(Boolean).join(' · ')}
          </p>

          {showShopName && shop && (
            <p className="mt-0.5 truncate text-[11px] font-medium text-stone-500">
              {shop.name} · {shop.distanceMeters}m
            </p>
          )}

          {bestOffer && (
            <div className="mt-1.5">
              <OfferCountdownBadge offer={bestOffer} lang={lang} compact />
            </div>
          )}

          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-mono-nums text-base font-extrabold text-[#14532d]">
              ₹{effectivePrice}
            </span>
            {strikePrice > effectivePrice && (
              <span className="font-mono-nums text-xs text-stone-400 line-through">
                ₹{strikePrice}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Add to Cart + Buy Now Actions */}
      <div className="p-3.5 pt-3">
        {!canOrder || !onUpdateQty ? (
          <button
            type="button"
            onClick={() => onInspect(item, shop)}
            className="min-h-[40px] w-full rounded-xl border border-stone-200 bg-stone-100 px-3 text-xs font-semibold text-stone-600 hover:bg-stone-200/70"
          >
            {!shopOpen
              ? tr.shopClosed
              : !inStock
                ? tr.unavailable
                : tr.viewDetails}
          </button>
        ) : qty === 0 ? (
          <div className="grid grid-cols-1 gap-1.5">
            <button
              type="button"
              onClick={() => onUpdateQty(item, 1, shop)}
              className="min-h-[38px] w-full rounded-xl bg-[#14532d] px-3 text-xs font-bold text-white transition-colors hover:bg-[#0f4022] active:scale-[0.98]"
            >
              {tr.addToCart}
            </button>
            {onBuyNow && (
              <button
                type="button"
                onClick={() => onBuyNow(item, shop)}
                className="inline-flex min-h-[36px] w-full items-center justify-center gap-1 rounded-xl border border-[#14532d]/25 bg-[#eef6f1] px-3 text-xs font-bold text-[#14532d] transition-colors hover:bg-[#dff0e5] active:scale-[0.98]"
              >
                <Zap className="h-3.5 w-3.5 shrink-0" />
                <span>{tr.buyNowBtn}</span>
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-2">
            <div className="flex min-h-[40px] items-center justify-between overflow-hidden rounded-xl border border-[#14532d]/25 bg-[#eef6f1]">
              <button
                type="button"
                aria-label="Decrease quantity"
                onClick={() => onUpdateQty(item, -1, shop)}
                className="flex h-[40px] w-10 items-center justify-center bg-[#14532d] text-white transition-colors hover:bg-[#0f4022]"
              >
                <Minus className="h-4 w-4" />
              </button>
              <span className="font-mono-nums text-sm font-bold text-[#14532d]">
                {qty}
              </span>
              <button
                type="button"
                aria-label="Increase quantity"
                onClick={() => onUpdateQty(item, 1, shop)}
                className="flex h-[40px] w-10 items-center justify-center bg-[#14532d] text-white transition-colors hover:bg-[#0f4022]"
              >
                <Plus className="h-4 w-4" />
              </button>
            </div>
            {onBuyNow && (
              <button
                type="button"
                onClick={() => onBuyNow(item, shop)}
                className="inline-flex min-h-[36px] w-full items-center justify-center gap-1 rounded-xl border border-[#14532d]/25 bg-white px-3 text-xs font-bold text-[#14532d] transition-colors hover:bg-[#eef6f1] whitespace-nowrap"
              >
                <Zap className="h-3.5 w-3.5 shrink-0" />
                <span>{tr.buyNowBtn}</span>
              </button>
            )}
          </div>
        )}
      </div>
    </article>
  );
}
