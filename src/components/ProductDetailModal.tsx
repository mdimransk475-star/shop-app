import { User } from 'firebase/auth';
import {
  Heart,
  MapPin,
  MessageCircle,
  Minus,
  Plus,
  Store,
  Truck,
  X,
  Zap,
} from 'lucide-react';
import { getTranslator, translateCategory } from '../i18n/translations';
import { buildFavoriteId } from '../services/marketplaceExtrasService';
import {
  FavoriteItem,
  Language,
  Offer,
  OrderRecord,
  ProductItem,
  Review,
  Shop,
} from '../types/parchi';
import {
  getDiscountPercent,
  getPrimaryProductImageUrl,
  getProductImages,
  isShopOpenForOrders,
  isValidIndian12DigitWhatsApp,
  normalizeIndianWhatsApp,
  openWhatsAppAnchor,
} from '../utils/helpers';
import {
  computeSingleUnitDiscount,
  getBestActiveOfferForProduct,
} from '../utils/istTime';
import { OfferCountdownBadge } from './OfferCountdownBadge';
import { ProductImageCarousel } from './ProductImageCarousel';
import { ReviewsSection } from './ReviewsSection';

interface ProductDetailModalProps {
  open: boolean;
  lang: Language;
  item: ProductItem | null;
  shop?: Shop | null;
  qty: number;
  offers?: Offer[];
  reviews?: Review[];
  customerOrders?: OrderRecord[];
  currentUser?: User | null;
  isAdmin?: boolean;
  favorites?: FavoriteItem[];
  onToggleFavorite?: (input: {
    targetType: 'shop' | 'product';
    shopId: string;
    productId?: string;
    title: string;
    subtitle?: string;
    imageUrl?: string;
  }) => void;
  onOpenProfile?: () => void;
  onNotify?: (msg: string, tone?: 'info' | 'error') => void;
  onClose: () => void;
  onUpdateQty: (item: ProductItem, delta: number, shop?: Shop) => void;
  onBuyNow?: (item: ProductItem, shop?: Shop) => void;
  onOpenShop: (shopId: string) => void;
}

export function ProductDetailModal({
  open,
  lang,
  item,
  shop,
  qty,
  offers = [],
  reviews = [],
  customerOrders = [],
  currentUser = null,
  isAdmin = false,
  favorites = [],
  onToggleFavorite,
  onOpenProfile,
  onNotify,
  onClose,
  onUpdateQty,
  onBuyNow,
  onOpenShop,
}: ProductDetailModalProps) {
  if (!open || !item) return null;

  const tr = getTranslator(lang);
  const images = getProductImages(item);
  const inStock = item.inStock !== false;
  const shopOpen = shop ? isShopOpenForOrders(shop) : true;
  const canOrder = inStock && shopOpen;
  const discountPct = getDiscountPercent(item.price, item.mrp);
  const waDigits = shop ? normalizeIndianWhatsApp(shop.whatsapp) : '';
  const hasValidWa = isValidIndian12DigitWhatsApp(waDigits);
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
  const isFav = Boolean(
    parentShopId &&
      favorites.some(
        (f) => f.id === buildFavoriteId('product', parentShopId, item.id)
      )
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 backdrop-blur-[2px] sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pdp-title"
    >
      <div className="max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-t-3xl border border-stone-200 bg-white shadow-2xl sm:rounded-3xl">
        {/* Top Modal Header */}
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-stone-100 bg-white/95 px-4 py-3 backdrop-blur-sm sm:px-6">
          <span className="font-display text-sm font-bold tracking-tight text-[#14532d]">
            {tr.productDetailsTitle}
          </span>
          <div className="flex items-center gap-1.5">
            {onToggleFavorite && parentShopId && (
              <button
                type="button"
                onClick={() =>
                  onToggleFavorite({
                    targetType: 'product',
                    shopId: parentShopId,
                    productId: item.id,
                    title: item.name,
                    subtitle: `${item.unit} · ₹${item.price}${shop ? ` · ${shop.name}` : ''}`,
                    imageUrl: getPrimaryProductImageUrl(item) || undefined,
                  })
                }
                aria-label={isFav ? 'Remove from favorites' : 'Save to favorites'}
                className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl border border-stone-200 text-stone-600 hover:bg-stone-50"
              >
                <Heart
                  className={`h-4 w-4 ${
                    isFav ? 'fill-red-500 text-red-500' : 'text-stone-600'
                  }`}
                />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label={tr.cancel}
              className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl text-stone-500 hover:bg-stone-100 hover:text-stone-900"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* 2-Column Contiguous PDP Grid */}
        <div className="grid grid-cols-1 gap-6 p-4 sm:p-6 md:grid-cols-12">
          {/* Gallery Column */}
          <div className="md:col-span-6">
            <ProductImageCarousel
              images={images}
              productName={item.name}
              emptyLabel={tr.noImageAvailable}
              aspectClass="aspect-[4/3]"
              showThumbnails
            />
          </div>

          {/* Purchase & Metadata Column */}
          <div className="flex flex-col justify-between space-y-5 md:col-span-6">
            <div className="space-y-3">
              {/* Clean text metadata */}
              <div className="flex flex-wrap items-center gap-2 text-xs text-stone-500">
                {item.brand && (
                  <>
                    <span className="font-semibold text-stone-800">
                      {item.brand}
                    </span>
                    <span aria-hidden="true">·</span>
                  </>
                )}
                {item.category && (
                  <>
                    <span>{item.category}</span>
                    <span aria-hidden="true">·</span>
                  </>
                )}
                <span>{item.unit}</span>
              </div>

              <h2
                id="pdp-title"
                className="font-display text-xl font-bold leading-snug text-stone-900 sm:text-2xl"
              >
                {item.name}
              </h2>

              {/* Price & Discount Row */}
              <div className="flex flex-wrap items-baseline gap-3">
                <span className="font-mono-nums text-2xl font-extrabold text-[#14532d]">
                  ₹{effectivePrice}
                </span>
                {offerSaving > 0 && (
                  <span className="font-mono-nums text-sm text-stone-400 line-through">
                    ₹{item.price}
                  </span>
                )}
                {discountPct > 0 && item.mrp && (
                  <>
                    <span className="font-mono-nums text-sm text-stone-400 line-through">
                      {tr.mrpLabel} ₹{item.mrp}
                    </span>
                    <span className="text-xs font-bold text-[#15803d]">
                      {tr.offPercent(discountPct)}
                    </span>
                  </>
                )}
                {item.isSpecialOffer && item.offerLabel && discountPct === 0 && (
                  <span className="text-xs font-bold text-[#15803d]">
                    {item.offerLabel}
                  </span>
                )}
              </div>

              {bestOffer && (
                <OfferCountdownBadge
                  offer={bestOffer}
                  lang={lang}
                  showSchedule
                />
              )}

              {/* Availability */}
              <p
                className={`text-xs font-semibold ${
                  !shopOpen
                    ? 'text-amber-700'
                    : inStock
                      ? 'text-[#14532d]'
                      : 'text-red-700'
                }`}
              >
                {!shopOpen
                  ? tr.shopClosedBanner
                  : inStock
                    ? tr.inStock
                    : tr.outOfStock}
              </p>

              {/* Fulfillment Summary */}
              <div className="grid grid-cols-2 gap-2 rounded-2xl border border-stone-200 bg-[#f5f8f6] p-3 text-[11px] font-semibold text-stone-700">
                <div className="flex items-center gap-1.5">
                  <Truck className="h-4 w-4 shrink-0 text-[#14532d]" />
                  <span>{tr.orderMethodHomeBadge}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <Store className="h-4 w-4 shrink-0 text-[#14532d]" />
                  <span>{tr.orderMethodDirectBadge}</span>
                </div>
              </div>

              {item.description && (
                <div className="border-t border-stone-100 pt-3">
                  <p className="text-xs font-semibold text-stone-500">
                    {tr.descriptionLabel}
                  </p>
                  <p className="mt-1 text-sm leading-relaxed text-stone-700 whitespace-pre-wrap">
                    {item.description}
                  </p>
                </div>
              )}

              {/* Shop Info Block */}
              {shop && (
                <div className="rounded-2xl border border-stone-200 bg-white p-3.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[11px] font-medium text-stone-500">
                        {tr.soldByShop}
                      </p>
                      <p className="mt-0.5 flex items-center gap-1.5 text-sm font-bold text-stone-900">
                        <Store className="h-4 w-4 shrink-0 text-[#14532d]" />
                        <span className="truncate">{shop.name}</span>
                      </p>
                      <p className="mt-1 flex items-center gap-1.5 text-xs text-stone-600">
                        <MapPin className="h-3.5 w-3.5 shrink-0 text-stone-400" />
                        <span>
                          {translateCategory(lang, shop.category)} ·{' '}
                          {shop.distanceMeters}m {tr.away}
                          {shop.landmark ? ` · ${shop.landmark}` : ''}
                        </span>
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenShop(shop.id);
                      }}
                      className="min-h-[38px] shrink-0 rounded-xl border border-stone-300 bg-[#f5f8f6] px-3 text-xs font-bold text-[#14532d] hover:bg-[#eef6f1] whitespace-nowrap"
                    >
                      {tr.visitStoreBtn}
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Action Controls */}
            <div className="space-y-2.5 border-t border-stone-100 pt-4">
              {!canOrder ? (
                <button
                  type="button"
                  disabled
                  className="min-h-[48px] w-full cursor-not-allowed rounded-xl border border-stone-200 bg-stone-100 px-4 text-sm font-semibold text-stone-400"
                >
                  {!shopOpen ? tr.shopClosed : tr.unavailable}
                </button>
              ) : (
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {qty === 0 ? (
                    <button
                      type="button"
                      onClick={() => onUpdateQty(item, 1, shop || undefined)}
                      className="min-h-[48px] w-full rounded-xl bg-[#14532d] px-4 text-sm font-bold text-white transition-colors hover:bg-[#0f4022]"
                    >
                      {tr.addToCart} — ₹{effectivePrice}
                    </button>
                  ) : (
                    <div className="flex min-h-[48px] items-center justify-between overflow-hidden rounded-xl border border-[#14532d]/30 bg-[#eef6f1]">
                      <button
                        type="button"
                        aria-label="Decrease quantity"
                        onClick={() => onUpdateQty(item, -1, shop || undefined)}
                        className="flex h-[48px] w-12 items-center justify-center bg-[#14532d] text-white hover:bg-[#0f4022]"
                      >
                        <Minus className="h-4 w-4" />
                      </button>
                      <span className="font-mono-nums text-sm font-extrabold text-[#14532d]">
                        {qty} × ₹{effectivePrice}
                      </span>
                      <button
                        type="button"
                        aria-label="Increase quantity"
                        onClick={() => onUpdateQty(item, 1, shop || undefined)}
                        className="flex h-[48px] w-12 items-center justify-center bg-[#14532d] text-white hover:bg-[#0f4022]"
                      >
                        <Plus className="h-4 w-4" />
                      </button>
                    </div>
                  )}

                  {onBuyNow && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onBuyNow(item, shop || undefined);
                      }}
                      className="flex min-h-[48px] w-full items-center justify-center gap-1.5 rounded-xl border border-[#14532d]/30 bg-[#eef6f1] px-4 text-sm font-bold text-[#14532d] hover:bg-[#dff0e5]"
                    >
                      <Zap className="h-4 w-4 shrink-0" />
                      <span>{tr.buyNowBtn}</span>
                    </button>
                  )}
                </div>
              )}

              {hasValidWa && shop && (
                <button
                  type="button"
                  onClick={() =>
                    openWhatsAppAnchor(
                      waDigits,
                      `Hello ${shop.name}, I have a question about "${item.name} (${item.unit}) - ₹${effectivePrice}" on Village Parchi.`
                    )
                  }
                  className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-stone-300 bg-white px-4 text-xs font-bold text-[#14532d] hover:bg-stone-50"
                >
                  <MessageCircle className="h-4 w-4" />
                  <span>{tr.whatsappAskBtn}</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Verified Product Reviews */}
        {parentShopId && (
          <div className="border-t border-stone-100 p-4 sm:p-6">
            <ReviewsSection
              lang={lang}
              targetType="product"
              shopId={parentShopId}
              productId={item.id}
              targetName={item.name}
              reviews={reviews}
              customerOrders={customerOrders}
              currentUser={currentUser}
              isAdmin={isAdmin}
              onOpenProfile={() => {
                onClose();
                onOpenProfile?.();
              }}
              onNotify={onNotify}
            />
          </div>
        )}
      </div>
    </div>
  );
}
