import { useMemo, useState } from 'react';
import {
  ArrowRight,
  Check,
  Grid2x2,
  MapPin,
  Plus,
  Search,
  Store,
  Truck,
  X,
} from 'lucide-react';
import {
  CATEGORIES,
  HERO_BANNER_IMAGE,
  SHOP_CATEGORY_IMAGES,
} from '../config/appConfig';
import { getTranslator, translateCategory } from '../i18n/translations';
import {
  Category,
  Language,
  OrderMode,
  ProductItem,
  RadiusMetersOption,
  Shop,
} from '../types/parchi';
import {
  getDiscountPercent,
  isShopOpenForOrders,
  isShopVisibleToCustomers,
} from '../utils/helpers';
import { ProductCard } from './ProductCard';
import { ShopCard } from './ShopCard';

interface HomeScreenProps {
  lang: Language;
  shops: Shop[];
  marketplaceProducts: ProductItem[];
  activeShopId: string | null;
  cart: Record<string, number>;
  selectedCategory: Category;
  villageLocation: string;
  radiusMeters: RadiusMetersOption;
  orderMode: OrderMode;
  onChangeVillageLocation: (next: string) => void;
  onChangeRadiusMeters: (next: RadiusMetersOption) => void;
  onChangeOrderMode: (mode: OrderMode) => void;
  onSelectCategory: (cat: Category) => void;
  onOpenCategoriesPage: () => void;
  onOpenShop: (shopId: string) => void;
  onOpenShopkeeper: (openOnboarding?: boolean) => void;
  onInspectProduct: (item: ProductItem, shop?: Shop) => void;
  onUpdateQty: (item: ProductItem, delta: number, shop?: Shop) => void;
  onBuyNow: (item: ProductItem, shop?: Shop) => void;
}

export function HomeScreen({
  lang,
  shops,
  marketplaceProducts,
  activeShopId,
  cart,
  selectedCategory,
  villageLocation,
  radiusMeters,
  orderMode,
  onChangeVillageLocation,
  onChangeRadiusMeters,
  onChangeOrderMode,
  onSelectCategory,
  onOpenCategoriesPage,
  onOpenShop,
  onOpenShopkeeper,
  onInspectProduct,
  onUpdateQty,
  onBuyNow,
}: HomeScreenProps) {
  const tr = getTranslator(lang);
  const [searchQuery, setSearchQuery] = useState('');
  const [editingLocation, setEditingLocation] = useState(false);
  const [draftLocation, setDraftLocation] = useState(villageLocation);

  const allNearby = useMemo(
    () =>
      shops
        .filter(
          (s) =>
            Number(s.distanceMeters) <= radiusMeters &&
            isShopVisibleToCustomers(s)
        )
        .sort((a, b) => a.distanceMeters - b.distanceMeters),
    [shops, radiusMeters]
  );

  const nearbyById = useMemo(() => {
    const map = new Map<string, Shop>();
    for (const s of allNearby) map.set(s.id, s);
    return map;
  }, [allNearby]);

  const filteredNearby = useMemo(
    () =>
      allNearby.filter((shop) =>
        selectedCategory === 'All' ? true : shop.category === selectedCategory
      ),
    [allNearby, selectedCategory]
  );

  const allVisibleProducts = useMemo(() => {
    const map = new Map<string, ProductItem>();
    for (const mp of marketplaceProducts) {
      if (mp.shopId && nearbyById.has(mp.shopId)) {
        map.set(`${mp.shopId}::${mp.id}`, mp);
      }
    }
    for (const shop of allNearby) {
      for (const item of shop.items || []) {
        const key = `${shop.id}::${item.id}`;
        if (!map.has(key)) {
          map.set(key, { ...item, shopId: shop.id });
        }
      }
    }
    return Array.from(map.values()).filter((p) => {
      if (selectedCategory === 'All') return true;
      const parent = p.shopId ? nearbyById.get(p.shopId) : undefined;
      return parent?.category === selectedCategory;
    });
  }, [marketplaceProducts, allNearby, nearbyById, selectedCategory]);

  const q = searchQuery.trim().toLowerCase();

  const matchingShops = useMemo(() => {
    if (!q) return [];
    return filteredNearby.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.category.toLowerCase().includes(q) ||
        (s.landmark || '').toLowerCase().includes(q) ||
        (s.description || '').toLowerCase().includes(q)
    );
  }, [filteredNearby, q]);

  const matchingProducts = useMemo(() => {
    if (!q) return [];
    return allVisibleProducts.filter((p) => {
      const parent = p.shopId ? nearbyById.get(p.shopId) : undefined;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.brand || '').toLowerCase().includes(q) ||
        (p.category || '').toLowerCase().includes(q) ||
        p.unit.toLowerCase().includes(q) ||
        (p.description || '').toLowerCase().includes(q) ||
        (parent?.name || '').toLowerCase().includes(q)
      );
    });
  }, [allVisibleProducts, nearbyById, q]);

  // Dedicated Featured Local Shops section
  const featuredShops = useMemo(() => {
    const flagged = filteredNearby.filter((s) => s.isFeatured);
    if (flagged.length > 0) return flagged.slice(0, 4);
    const openOnes = filteredNearby.filter((s) => isShopOpenForOrders(s));
    return (openOnes.length > 0 ? openOnes : filteredNearby).slice(0, 2);
  }, [filteredNearby]);

  const specialOffers = useMemo(
    () =>
      allVisibleProducts
        .filter(
          (p) =>
            p.inStock !== false &&
            (p.isSpecialOffer || getDiscountPercent(p.price, p.mrp) > 0)
        )
        .slice(0, 4),
    [allVisibleProducts]
  );

  const recommendedProducts = useMemo(() => {
    const popular = allVisibleProducts.filter(
      (p) => p.inStock !== false && p.isPopular
    );
    const base =
      popular.length > 0
        ? popular
        : allVisibleProducts.filter((p) => p.inStock !== false);
    return base.slice(0, 8);
  }, [allVisibleProducts]);

  function saveLocationInline() {
    const trimmed = draftLocation.trim();
    if (trimmed) {
      onChangeVillageLocation(trimmed);
    }
    setEditingLocation(false);
  }

  function renderProductGrid(items: ProductItem[], prefix: string) {
    return (
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
        {items.map((item) => {
          const parentShop = item.shopId
            ? nearbyById.get(item.shopId)
            : undefined;
          const qty =
            parentShop && activeShopId === parentShop.id
              ? cart[item.id] || 0
              : 0;
          return (
            <ProductCard
              key={`${prefix}-${item.shopId}-${item.id}`}
              lang={lang}
              item={item}
              shop={parentShop}
              qty={qty}
              showShopName
              onInspect={onInspectProduct}
              onUpdateQty={onUpdateQty}
              onBuyNow={onBuyNow}
            />
          );
        })}
      </div>
    );
  }

  return (
    <div className="space-y-7 sm:space-y-9">
      {/* 1. Location Selector + Large Marketplace Search Bar */}
      <section className="rounded-3xl border border-stone-200/90 bg-white p-4 shadow-[0_2px_10px_rgba(17,28,22,0.04)] sm:p-5">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          {/* Village Location Selector */}
          <div className="min-w-0 flex-1">
            {!editingLocation ? (
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#eef6f1] text-[#14532d]">
                  <MapPin className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold text-stone-500">
                    {tr.deliveringToLabel}
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate text-sm font-extrabold text-stone-900">
                      {villageLocation || tr.defaultLocationName}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setDraftLocation(
                          villageLocation || tr.defaultLocationName
                        );
                        setEditingLocation(true);
                      }}
                      className="text-xs font-bold text-[#14532d] hover:underline whitespace-nowrap"
                    >
                      {tr.changeLocationBtn}
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={draftLocation}
                  onChange={(e) => setDraftLocation(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') saveLocationInline();
                  }}
                  placeholder={tr.locationPlaceholder}
                  className="min-h-[42px] flex-1 min-w-[180px] rounded-xl border border-stone-300 bg-white px-3 text-sm text-stone-900 focus:border-[#14532d] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={saveLocationInline}
                  className="inline-flex min-h-[42px] items-center gap-1 rounded-xl bg-[#14532d] px-4 text-xs font-bold text-white hover:bg-[#0f4022]"
                >
                  <Check className="h-3.5 w-3.5" />
                  <span>{tr.saveLocationBtn}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setEditingLocation(false)}
                  className="min-h-[42px] rounded-xl border border-stone-200 bg-white px-3 text-xs font-semibold text-stone-600 hover:bg-stone-50"
                >
                  {tr.cancel}
                </button>
              </div>
            )}
          </div>

          {/* Radius Selector */}
          <div
            className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-stone-200 bg-[#f5f8f6] p-1"
            role="group"
            aria-label={tr.radiusLabel}
          >
            {(
              [
                [500, tr.radiusWithin500],
                [1000, tr.radiusWithin1km],
                [2000, tr.radiusWithin2km],
              ] as [RadiusMetersOption, string][]
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => onChangeRadiusMeters(val)}
                className={`min-h-[34px] rounded-lg px-2.5 text-xs font-bold transition-colors whitespace-nowrap ${
                  radiusMeters === val
                    ? 'bg-[#14532d] text-white shadow-xs'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Large Marketplace Search Bar */}
        <div className="relative mt-3.5">
          <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[#14532d]/70" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={tr.searchGlobalPh}
            autoComplete="off"
            className="min-h-[52px] w-full rounded-2xl border border-stone-200 bg-[#f5f8f6] pl-12 pr-11 text-sm font-medium text-stone-900 placeholder:text-stone-500 transition-colors focus:border-[#14532d] focus:bg-white focus:ring-2 focus:ring-[#14532d]/15 focus:outline-none sm:text-base"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label={tr.clearSearch}
              className="absolute right-3 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-xl text-stone-500 hover:bg-stone-200/70"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </section>

      {/* Search Results View (immediately accessible when typing) */}
      {q ? (
        <section className="space-y-7">
          <div className="flex items-center justify-between border-b border-stone-200 pb-3">
            <h2 className="font-display text-lg font-bold text-stone-900 sm:text-xl">
              {tr.searchResultsTitle(
                matchingShops.length + matchingProducts.length
              )}
            </h2>
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="text-xs font-bold text-[#14532d] hover:underline"
            >
              {tr.clearSearch}
            </button>
          </div>

          {matchingShops.length > 0 && (
            <div className="space-y-3.5">
              <h3 className="text-sm font-bold text-stone-700">
                {tr.nearbyShopsTitle}
              </h3>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {matchingShops.map((shop) => (
                  <ShopCard
                    key={shop.id}
                    lang={lang}
                    shop={shop}
                    onOpenShop={onOpenShop}
                  />
                ))}
              </div>
            </div>
          )}

          {matchingProducts.length > 0 && (
            <div className="space-y-3.5">
              <h3 className="text-sm font-bold text-stone-700">
                {tr.popularProductsTitle}
              </h3>
              {renderProductGrid(matchingProducts, 'search')}
            </div>
          )}

          {matchingShops.length === 0 && matchingProducts.length === 0 && (
            <div className="rounded-2xl border border-stone-200 bg-white p-8 text-center text-sm text-stone-600">
              {tr.noShopsInCat(searchQuery)}
            </div>
          )}
        </section>
      ) : (
        <>
          {/* 2. Premium Vegetable & Grocery Promotional Banner */}
          <section className="overflow-hidden rounded-3xl border border-stone-200/90 bg-white shadow-[0_4px_18px_rgba(17,28,22,0.05)]">
            <div className="grid grid-cols-1 items-stretch lg:grid-cols-12">
              <div className="relative aspect-[16/9] w-full overflow-hidden bg-[#eef6f1] lg:order-2 lg:col-span-5 lg:aspect-auto">
                <img
                  src={HERO_BANNER_IMAGE}
                  alt="Fresh Indian farm vegetables, greens, rice grains, and pulses basket"
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
              </div>

              <div className="flex flex-col justify-center bg-gradient-to-br from-[#14532d] via-[#155d33] to-[#1b6d3c] p-6 text-white sm:p-8 lg:order-1 lg:col-span-7 lg:p-10">
                <p className="text-xs font-semibold tracking-wide text-emerald-100/95">
                  {tr.heroKicker}
                </p>
                <h1 className="font-display mt-2 max-w-2xl text-2xl font-bold leading-tight text-white text-balance sm:text-3xl lg:text-[2.2rem]">
                  {tr.heroTitle}
                </h1>
                <p className="mt-2.5 max-w-xl text-sm leading-relaxed text-emerald-50/90">
                  {tr.heroSub}
                </p>

                <div className="mt-5 flex flex-wrap items-center gap-3">
                  <a
                    href="#nearby-shops"
                    className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-white px-5 text-xs font-extrabold text-[#14532d] shadow-sm transition-colors hover:bg-emerald-50 whitespace-nowrap"
                  >
                    <span>{tr.heroExploreBtn}</span>
                    <ArrowRight className="h-4 w-4" />
                  </a>
                  <button
                    type="button"
                    onClick={() => onOpenShopkeeper(true)}
                    className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-white/30 bg-white/10 px-4 text-xs font-bold text-white transition-colors hover:bg-white/20 whitespace-nowrap"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>{tr.heroShopkeeperBtn}</span>
                  </button>
                </div>

                <div className="mt-5 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-white/15 pt-3.5 text-xs font-medium text-emerald-100/90">
                  <span>{tr.stripPrefix}</span>
                  <span aria-hidden="true" className="text-white/40">
                    ·
                  </span>
                  <span>{tr.stripCod}</span>
                  <span aria-hidden="true" className="text-white/40">
                    ·
                  </span>
                  <span className="font-mono-nums">
                    {tr.shopsSectionSubtitle(radiusMeters)} ({allNearby.length})
                  </span>
                </div>
              </div>
            </div>
          </section>

          {/* 3. Clear Shopping & Delivery Entry Points */}
          <section aria-label={tr.orderMethodSection} className="space-y-3">
            <h2 className="font-display text-base font-bold text-stone-900 sm:text-lg">
              {tr.orderMethodSection}
            </h2>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => onChangeOrderMode('delivery')}
                className={`flex items-center gap-4 rounded-2xl border p-4 text-left transition-all ${
                  orderMode === 'delivery'
                    ? 'border-[#14532d] bg-[#eef6f1] shadow-xs'
                    : 'border-stone-200 bg-white hover:border-[#14532d]/40'
                }`}
              >
                <div
                  className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ${
                    orderMode === 'delivery'
                      ? 'bg-[#14532d] text-white'
                      : 'bg-[#f5f8f6] text-[#14532d]'
                  }`}
                >
                  <Truck className="h-6 w-6" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-display text-sm font-bold text-stone-900 sm:text-base">
                      {tr.homeDeliveryTitle}
                    </span>
                    {orderMode === 'delivery' && (
                      <Check className="h-4 w-4 shrink-0 text-[#14532d]" />
                    )}
                  </div>
                  <p className="mt-0.5 text-xs text-stone-600">
                    {tr.homeDeliveryDesc}
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => onChangeOrderMode('pickup')}
                className={`flex items-center gap-4 rounded-2xl border p-4 text-left transition-all ${
                  orderMode === 'pickup'
                    ? 'border-[#14532d] bg-[#eef6f1] shadow-xs'
                    : 'border-stone-200 bg-white hover:border-[#14532d]/40'
                }`}
              >
                <div
                  className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ${
                    orderMode === 'pickup'
                      ? 'bg-[#14532d] text-white'
                      : 'bg-[#f5f8f6] text-[#14532d]'
                  }`}
                >
                  <Store className="h-6 w-6" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-display text-sm font-bold text-stone-900 sm:text-base">
                      {tr.directShopTitle}
                    </span>
                    {orderMode === 'pickup' && (
                      <Check className="h-4 w-4 shrink-0 text-[#14532d]" />
                    )}
                  </div>
                  <p className="mt-0.5 text-xs text-stone-600">
                    {tr.directShopDesc}
                  </p>
                </div>
              </button>
            </div>
          </section>

          {/* 4. Horizontally Scrollable Visual Product Categories */}
          <section className="space-y-3">
            <div className="flex items-baseline justify-between gap-3">
              <h2 className="font-display text-lg font-bold text-stone-900 sm:text-xl">
                {tr.categoriesTitle}
              </h2>
              <button
                type="button"
                onClick={onOpenCategoriesPage}
                className="text-xs font-bold text-[#14532d] hover:underline whitespace-nowrap"
              >
                {tr.viewDetails} →
              </button>
            </div>

            <div
              className="flex items-stretch gap-3 overflow-x-auto pb-2 no-scrollbar"
              role="tablist"
              aria-label="Product and shop categories"
            >
              {CATEGORIES.map((cat) => {
                const active = selectedCategory === cat;
                const thumbUrl =
                  cat === 'All' ? null : SHOP_CATEGORY_IMAGES[cat];
                return (
                  <button
                    key={cat}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => onSelectCategory(cat)}
                    className={`flex min-w-[116px] shrink-0 items-center gap-2.5 rounded-2xl border p-2.5 pr-4 text-left transition-all whitespace-nowrap ${
                      active
                        ? 'border-[#14532d] bg-[#14532d] text-white shadow-sm'
                        : 'border-stone-200 bg-white text-stone-800 hover:border-[#14532d]/45'
                    }`}
                  >
                    <div
                      className={`flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-xl ${
                        active
                          ? 'bg-white/15 text-white'
                          : 'bg-[#eef6f1] text-[#14532d]'
                      }`}
                    >
                      {thumbUrl ? (
                        <img
                          src={thumbUrl}
                          alt={translateCategory(lang, cat)}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <Grid2x2 className="h-5 w-5" />
                      )}
                    </div>
                    <span className="text-xs font-bold sm:text-sm">
                      {translateCategory(lang, cat)}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Empty State Checks */}
          {shops.length === 0 ? (
            <div className="mx-auto max-w-xl rounded-3xl border border-stone-200 bg-white p-8 text-center shadow-xs">
              <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#eef6f1] text-[#14532d]">
                <Store className="h-6 w-6" />
              </div>
              <h2 className="font-display text-lg font-bold text-stone-900">
                {tr.noShopsTitle}
              </h2>
              <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-stone-600">
                {tr.noShopsGuide}
              </p>
              <button
                type="button"
                onClick={() => onOpenShopkeeper(true)}
                className="mt-5 inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[#14532d] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#0f4022] whitespace-nowrap"
              >
                <Plus className="h-4 w-4" />
                <span>{tr.noShopsCta}</span>
              </button>
            </div>
          ) : allNearby.length === 0 ? (
            <div className="mx-auto max-w-xl rounded-3xl border border-stone-200 bg-white p-8 text-center shadow-xs">
              <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-50 text-amber-700">
                <MapPin className="h-6 w-6" />
              </div>
              <h2 className="font-display text-lg font-bold text-stone-900">
                {tr.noShopsWithin1kmTitle}
              </h2>
              <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-stone-600">
                {tr.noShopsWithin1kmGuide}
              </p>
              <div className="mt-5 flex flex-wrap justify-center gap-2.5">
                {radiusMeters < 2000 && (
                  <button
                    type="button"
                    onClick={() => onChangeRadiusMeters(2000)}
                    className="min-h-[44px] rounded-xl border border-[#14532d] bg-white px-5 text-sm font-bold text-[#14532d] hover:bg-[#eef6f1]"
                  >
                    {tr.radiusWithin2km}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onOpenShopkeeper(false)}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-[#14532d] px-5 text-sm font-semibold text-white hover:bg-[#0f4022]"
                >
                  {tr.shopkeeperMode}
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-9">
              {/* 5. Separate Featured Local Shops Section */}
              {featuredShops.length > 0 && (
                <section className="space-y-4">
                  <div className="flex items-baseline justify-between gap-3">
                    <h2 className="font-display text-lg font-bold tracking-tight text-stone-900 sm:text-xl">
                      {tr.featuredShopsTitle}
                    </h2>
                    <span className="text-xs font-semibold text-[#15803d]">
                      {tr.featuredTag}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    {featuredShops.map((shop) => (
                      <ShopCard
                        key={`featured-${shop.id}`}
                        lang={lang}
                        shop={shop}
                        onOpenShop={onOpenShop}
                      />
                    ))}
                  </div>
                </section>
              )}

              {/* 6. Separate Nearby Shops Section */}
              <section id="nearby-shops" className="space-y-4">
                <div className="flex items-baseline justify-between gap-3">
                  <h2 className="font-display text-lg font-bold tracking-tight text-stone-900 sm:text-xl">
                    {tr.nearbyShopsTitle}
                  </h2>
                  <p className="font-mono-nums text-xs font-semibold text-stone-500">
                    {filteredNearby.length} {tr.shopCatalogLabel}
                  </p>
                </div>

                {filteredNearby.length === 0 ? (
                  <div className="rounded-2xl border border-stone-200 bg-white p-8 text-center text-sm text-stone-600">
                    <p>{tr.noShopsInCat(translateCategory(lang, selectedCategory))}</p>
                    <button
                      type="button"
                      onClick={() => onSelectCategory('All')}
                      className="mt-3 text-xs font-bold text-[#14532d] hover:underline"
                    >
                      {tr.clearFilterBtn}
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    {filteredNearby.map((shop) => (
                      <ShopCard
                        key={shop.id}
                        lang={lang}
                        shop={shop}
                        onOpenShop={onOpenShop}
                      />
                    ))}
                  </div>
                )}
              </section>

              {/* 7. Product Recommendations */}
              {recommendedProducts.length > 0 && (
                <section className="space-y-4">
                  <div className="flex items-baseline justify-between gap-3">
                    <h2 className="font-display text-lg font-bold tracking-tight text-stone-900 sm:text-xl">
                      {tr.recommendedTitle}
                    </h2>
                    <span className="font-mono-nums text-xs font-semibold text-stone-500">
                      {tr.productsCount(recommendedProducts.length)}
                    </span>
                  </div>
                  {renderProductGrid(recommendedProducts, 'rec')}
                </section>
              )}

              {/* Special Offers & Deals (shown if offers exist) */}
              {specialOffers.length > 0 && (
                <section className="space-y-4">
                  <div className="flex items-baseline justify-between gap-3">
                    <h2 className="font-display text-lg font-bold tracking-tight text-stone-900 sm:text-xl">
                      {tr.specialOffersTitle}
                    </h2>
                    <span className="font-mono-nums text-xs font-semibold text-[#15803d]">
                      {tr.productsCount(specialOffers.length)}
                    </span>
                  </div>
                  {renderProductGrid(specialOffers, 'offer')}
                </section>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
