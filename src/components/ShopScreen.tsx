import { useEffect, useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import {
  Check,
  Heart,
  Mail,
  MapPin,
  MessageCircle,
  Search,
  Sparkles,
  Star,
  Store,
  Truck,
} from 'lucide-react';
import { getTranslator, translateCategory } from '../i18n/translations';
import { buildFavoriteId } from '../services/marketplaceExtrasService';
import {
  FavoriteItem,
  Language,
  Offer,
  OrderMode,
  OrderRecord,
  ProductItem,
  Review,
  Shop,
} from '../types/parchi';
import {
  getCartStats,
  getShopCoverImage,
  isShopOpenForOrders,
  isValidIndian12DigitWhatsApp,
  normalizeIndianWhatsApp,
  openWhatsAppAnchor,
} from '../utils/helpers';
import {
  calculateCartOfferDiscounts,
  getOfferTimingState,
} from '../utils/istTime';
import { DefaultShopPlaceholder } from './DefaultShopPlaceholder';
import { OfferCountdownBadge } from './OfferCountdownBadge';
import { ProductCard } from './ProductCard';
import { computeReviewSummary, ReviewsSection } from './ReviewsSection';

interface ShopScreenProps {
  lang: Language;
  shop: Shop;
  cart: Record<string, number>;
  customParchi: string;
  searchQuery: string;
  orderMode: OrderMode;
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
  onChangeOrderMode: (mode: OrderMode) => void;
  onSearchChange: (q: string) => void;
  onUpdateQty: (item: ProductItem, delta: number, shop?: Shop) => void;
  onBuyNow: (item: ProductItem, shop?: Shop) => void;
  onCustomParchiChange: (val: string) => void;
  onInspectProduct: (item: ProductItem, shop?: Shop) => void;
  onProceedCheckout: () => void;
}

export function ShopScreen({
  lang,
  shop,
  cart,
  customParchi,
  searchQuery,
  orderMode,
  offers = [],
  reviews = [],
  customerOrders = [],
  currentUser = null,
  isAdmin = false,
  favorites = [],
  onToggleFavorite,
  onOpenProfile,
  onNotify,
  onChangeOrderMode,
  onSearchChange,
  onUpdateQty,
  onBuyNow,
  onCustomParchiChange,
  onInspectProduct,
  onProceedCheckout,
}: ShopScreenProps) {
  const tr = getTranslator(lang);
  const [selectedProdCat, setSelectedProdCat] = useState<string>('ALL');
  const coverUrl = getShopCoverImage(shop);
  const [coverBroken, setCoverBroken] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    setCoverBroken(false);
  }, [shop.id, coverUrl]);

  const activeShopOffers = useMemo(
    () =>
      offers.filter(
        (o) =>
          o.shopId === shop.id && getOfferTimingState(o, nowMs).status === 'active'
      ),
    [offers, shop.id, nowMs]
  );

  useEffect(() => {
    if (activeShopOffers.length === 0) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 5000);
    return () => window.clearInterval(timer);
  }, [activeShopOffers.length]);

  const q = searchQuery.trim().toLowerCase();
  const isOpen = isShopOpenForOrders(shop);

  const productCategories = useMemo(() => {
    const set = new Set<string>();
    for (const item of shop.items) {
      if (item.category?.trim()) set.add(item.category.trim());
    }
    return Array.from(set).sort();
  }, [shop.items]);

  const filteredItems = shop.items.filter((item) => {
    const matchesCat =
      selectedProdCat === 'ALL' ||
      (item.category || '').trim() === selectedProdCat;
    const matchesQuery =
      !q ||
      item.name.toLowerCase().includes(q) ||
      item.unit.toLowerCase().includes(q) ||
      (item.brand || '').toLowerCase().includes(q) ||
      (item.category || '').toLowerCase().includes(q);
    return matchesCat && matchesQuery;
  });

  const { count, lines } = getCartStats(shop, cart);
  const offerCalc = calculateCartOfferDiscounts(shop, lines, offers, nowMs);
  const hasParchi = customParchi.trim().length > 0;
  const showStickyBar = count > 0 || hasParchi;

  const ratingSummary = computeReviewSummary(reviews, 'shop', shop.id);
  const isFav = favorites.some(
    (f) => f.id === buildFavoriteId('shop', shop.id)
  );

  const waDigits = normalizeIndianWhatsApp(shop.whatsapp);
  const hasValidWa = isValidIndian12DigitWhatsApp(waDigits);

  return (
    <div className={showStickyBar ? 'pb-20 space-y-6' : 'space-y-6'}>
      {/* Shop Showcase Hero Header Card */}
      <section className="overflow-hidden rounded-3xl border border-stone-200/90 bg-white shadow-[0_2px_10px_rgba(17,28,22,0.04)]">
        <div className="grid grid-cols-1 items-stretch md:grid-cols-12">
          <div className="relative aspect-[16/9] min-h-[180px] w-full overflow-hidden bg-[#eef5f0] md:col-span-4 md:aspect-auto">
            {coverUrl && !coverBroken ? (
              <img
                key={`${shop.id}-${coverUrl}`}
                src={coverUrl}
                alt={shop.name}
                referrerPolicy="no-referrer"
                onError={() => setCoverBroken(true)}
                className="h-full w-full object-cover"
              />
            ) : (
              <DefaultShopPlaceholder
                lang={lang}
                shopName={shop.name}
                category={shop.category}
              />
            )}
          </div>

          <div className="flex flex-col justify-between gap-4 p-5 sm:p-6 md:col-span-8">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
                  <span className={isOpen ? 'text-[#14532d]' : 'text-amber-700'}>
                    {isOpen ? tr.shopOpen : tr.shopClosed}
                  </span>
                  <span aria-hidden="true" className="text-stone-300">
                    ·
                  </span>
                  <span className="text-stone-600">
                    {translateCategory(lang, shop.category)}
                  </span>
                  <span aria-hidden="true" className="text-stone-300">
                    ·
                  </span>
                  <span className="font-mono-nums text-stone-700">
                    {shop.distanceMeters}m {tr.away}
                  </span>
                  {ratingSummary.count > 0 && (
                    <>
                      <span aria-hidden="true" className="text-stone-300">
                        ·
                      </span>
                      <span className="inline-flex items-center gap-0.5 font-mono-nums text-amber-700">
                        <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-500" />
                        <span>{ratingSummary.average.toFixed(1)}</span>
                        <span className="text-stone-400">
                          ({ratingSummary.count})
                        </span>
                      </span>
                    </>
                  )}
                </div>

                <h2 className="font-display mt-1 text-xl font-bold text-stone-900 sm:text-2xl">
                  {shop.name}
                </h2>

                {shop.description && (
                  <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-stone-600">
                    {shop.description}
                  </p>
                )}

                <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-stone-500">
                  {(shop.areaName || shop.districtName || shop.landmark) && (
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="h-3.5 w-3.5 text-[#14532d]/70" />
                      {[shop.landmark, shop.villageName || shop.areaName, shop.districtName]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  )}
                  {shop.deliveryInfo && <span>{shop.deliveryInfo}</span>}
                  {shop.email && (
                    <span className="inline-flex items-center gap-1">
                      <Mail className="h-3.5 w-3.5 text-[#14532d]/70" />
                      {shop.email}
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {onToggleFavorite && (
                  <button
                    type="button"
                    onClick={() =>
                      onToggleFavorite({
                        targetType: 'shop',
                        shopId: shop.id,
                        title: shop.name,
                        subtitle:
                          [shop.villageName || shop.areaName, shop.districtName]
                            .filter(Boolean)
                            .join(', ') || shop.category,
                        imageUrl: coverUrl || undefined,
                      })
                    }
                    aria-label={isFav ? 'Remove from favorites' : 'Save to favorites'}
                    className={`flex min-h-[42px] min-w-[42px] items-center justify-center rounded-xl border transition-colors ${
                      isFav
                        ? 'border-red-200 bg-red-50 text-red-600'
                        : 'border-stone-200 bg-white text-stone-600 hover:bg-stone-50'
                    }`}
                  >
                    <Heart
                      className={`h-4 w-4 ${isFav ? 'fill-red-500 text-red-500' : ''}`}
                    />
                  </button>
                )}

                {hasValidWa && (
                  <button
                    type="button"
                    onClick={() =>
                      openWhatsAppAnchor(
                        waDigits,
                        `Hello ${shop.name}, I am browsing your store on Village Parchi.`
                      )
                    }
                    className="inline-flex min-h-[42px] shrink-0 items-center gap-1.5 rounded-xl border border-[#14532d]/25 bg-[#eef6f1] px-4 text-xs font-bold text-[#14532d] transition-colors hover:bg-[#dff0e5] whitespace-nowrap"
                  >
                    <MessageCircle className="h-4 w-4" />
                    <span>+{waDigits}</span>
                  </button>
                )}
              </div>
            </div>

            {/* Order Mode Selector inside Shop */}
            <div className="flex flex-wrap items-center gap-2 border-t border-stone-100 pt-3">
              <button
                type="button"
                onClick={() => onChangeOrderMode('delivery')}
                className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border px-3.5 text-xs font-bold transition-colors ${
                  orderMode === 'delivery'
                    ? 'border-[#14532d] bg-[#14532d] text-white'
                    : 'border-stone-200 bg-[#f5f8f6] text-stone-700 hover:border-[#14532d]/40'
                }`}
              >
                <Truck className="h-3.5 w-3.5" />
                <span>{tr.orderMethodHomeBadge}</span>
                {orderMode === 'delivery' && <Check className="h-3.5 w-3.5" />}
              </button>

              <button
                type="button"
                onClick={() => onChangeOrderMode('pickup')}
                className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border px-3.5 text-xs font-bold transition-colors ${
                  orderMode === 'pickup'
                    ? 'border-[#14532d] bg-[#14532d] text-white'
                    : 'border-stone-200 bg-[#f5f8f6] text-stone-700 hover:border-[#14532d]/40'
                }`}
              >
                <Store className="h-3.5 w-3.5" />
                <span>{tr.orderMethodDirectBadge}</span>
                {orderMode === 'pickup' && <Check className="h-3.5 w-3.5" />}
              </button>
            </div>

            {!isOpen && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-semibold text-amber-800">
                {tr.shopClosedBanner}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Active Timed Offers at this Shop (IST) */}
      {activeShopOffers.length > 0 && (
        <section className="space-y-2.5 rounded-3xl border border-emerald-200 bg-[#f2f9f5] p-4">
          <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wide text-[#14532d]">
            <Sparkles className="h-4 w-4" />
            <span>{tr.specialOffersTitle}</span>
          </div>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {activeShopOffers.map((offer) => (
              <div
                key={offer.id}
                className="flex items-start justify-between gap-3 rounded-2xl border border-emerald-200/80 bg-white p-3"
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  {offer.imageUrl && (
                    <img
                      src={offer.imageUrl}
                      alt={offer.title}
                      referrerPolicy="no-referrer"
                      className="h-12 w-12 shrink-0 rounded-xl object-cover bg-[#eef6f1]"
                    />
                  )}
                  <div className="min-w-0">
                    <p className="truncate font-display text-sm font-bold text-stone-900">
                      {lang === 'bn' && offer.titleBn ? offer.titleBn : offer.title}
                    </p>
                    {offer.productName && (
                      <p className="truncate text-[11px] font-semibold text-[#15803d]">
                        {offer.productName}
                      </p>
                    )}
                    {(offer.description || offer.minOrderAmount) && (
                      <p className="mt-0.5 text-[11px] text-stone-500">
                        {[
                          lang === 'bn' && offer.descriptionBn
                            ? offer.descriptionBn
                            : offer.description,
                          offer.minOrderAmount
                            ? `Min ₹${offer.minOrderAmount}`
                            : '',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    )}
                    <div className="mt-1.5">
                      <OfferCountdownBadge offer={offer} lang={lang} showSchedule />
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Search & Optional Product Sub-Category Filter */}
      <div className="space-y-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[#14532d]/70" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={tr.searchItemsPh}
            autoComplete="off"
            className="min-h-[48px] w-full rounded-2xl border border-stone-200 bg-white pl-11 pr-4 text-sm text-stone-900 shadow-2xs placeholder:text-stone-400 focus:border-[#14532d] focus:ring-2 focus:ring-[#14532d]/15 focus:outline-none"
          />
        </div>

        {productCategories.length > 0 && (
          <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
            <button
              type="button"
              onClick={() => setSelectedProdCat('ALL')}
              className={`min-h-[38px] rounded-xl px-4 text-xs font-bold whitespace-nowrap transition-colors ${
                selectedProdCat === 'ALL'
                  ? 'bg-[#14532d] text-white'
                  : 'border border-stone-200 bg-white text-stone-700 hover:border-[#14532d]/40'
              }`}
            >
              {tr.allCategoriesOpt}
            </button>
            {productCategories.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setSelectedProdCat(c)}
                className={`min-h-[38px] rounded-xl px-4 text-xs font-bold whitespace-nowrap transition-colors ${
                  selectedProdCat === c
                    ? 'bg-[#14532d] text-white'
                    : 'border border-stone-200 bg-white text-stone-700 hover:border-[#14532d]/40'
                }`}
              >
                {c}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Product Grid */}
      {filteredItems.length === 0 ? (
        <div className="rounded-2xl border border-stone-200 bg-white p-8 text-center text-sm text-stone-600">
          {tr.emptyItemsNote}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
          {filteredItems.map((item) => (
            <ProductCard
              key={item.id}
              lang={lang}
              item={item}
              shop={shop}
              qty={cart[item.id] || 0}
              showShopName={false}
              reviews={reviews}
              offers={offers}
              favorites={favorites}
              onToggleFavorite={onToggleFavorite}
              onInspect={onInspectProduct}
              onUpdateQty={onUpdateQty}
              onBuyNow={onBuyNow}
            />
          ))}
        </div>
      )}

      {/* Custom Parchi Free-Text Input */}
      <section className="rounded-3xl border border-dashed border-[#14532d]/35 bg-[#eef6f1]/75 p-5">
        <h3 className="font-display text-base font-bold text-stone-900">
          {tr.parchiTitle}
        </h3>
        <p className="mt-1 text-xs text-stone-600">{tr.parchiHint}</p>
        <textarea
          value={customParchi}
          onChange={(e) => onCustomParchiChange(e.target.value)}
          placeholder={tr.parchiPh}
          rows={3}
          className="mt-3 w-full rounded-2xl border border-stone-300 bg-white p-3.5 text-sm text-stone-900 placeholder:text-stone-400 focus:border-[#14532d] focus:outline-none"
        />
      </section>

      {/* Verified Store Reviews */}
      <ReviewsSection
        lang={lang}
        targetType="shop"
        shopId={shop.id}
        targetName={shop.name}
        reviews={reviews}
        customerOrders={customerOrders}
        currentUser={currentUser}
        isAdmin={isAdmin}
        onOpenProfile={onOpenProfile}
        onNotify={onNotify}
      />

      {/* Sticky Bottom Cart Bar */}
      {showStickyBar && (
        <div className="fixed bottom-0 left-0 right-0 z-40 border-t border-stone-200 bg-white/95 backdrop-blur-md">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-2.5 sm:px-6">
            <div className="min-w-0">
              <p className="truncate text-xs text-stone-600 tabular-nums">
                {tr.itemsCount(count)}
                {hasParchi ? ` + ${tr.customParchiTag}` : ''} ·{' '}
                <span className="font-semibold text-[#14532d]">
                  {orderMode === 'pickup'
                    ? tr.orderMethodDirectBadge
                    : tr.orderMethodHomeBadge}
                </span>
              </p>
              <div className="flex items-baseline gap-2">
                <p className="font-mono-nums text-lg font-extrabold text-[#14532d]">
                  {hasParchi && count === 0
                    ? tr.customParchiTag
                    : `₹${offerCalc.finalTotal}`}
                </p>
                {offerCalc.discountTotal > 0 && (
                  <span className="font-mono-nums text-xs font-bold text-[#15803d]">
                    (-₹{offerCalc.discountTotal} saved)
                  </span>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={onProceedCheckout}
              className="min-h-[44px] rounded-xl bg-[#14532d] px-4 py-2.5 text-xs font-bold text-white transition-colors hover:bg-[#0f4022] sm:px-6 sm:text-sm whitespace-nowrap shrink-0"
            >
              {tr.proceedCheckout} →
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
