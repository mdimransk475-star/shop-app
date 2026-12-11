import { useMemo, useState } from 'react';
import { Globe, Grid2x2, MapPin, Search, X } from 'lucide-react';
import { CATEGORIES, SHOP_CATEGORY_IMAGES } from '../config/appConfig';
import { getTranslator, translateCategory } from '../i18n/translations';
import {
  CartByShop,
  Category,
  FavoriteItem,
  Language,
  MarketplaceCategory,
  Offer,
  ProductItem,
  RadiusMetersOption,
  Review,
  ServiceArea,
  ServiceDistrict,
  Shop,
  UserSelectedLocation,
} from '../types/parchi';
import {
  computeShopSortDistanceMeters,
  doesShopMatchLocation,
  isShopVisibleToCustomers,
} from '../utils/helpers';
import { GeoCoords } from '../utils/locationDetect';
import {
  AreaSelectorControl,
  formatSelectedLocationLabel,
} from './AreaSelectorControl';
import { ProductCard } from './ProductCard';
import { ShopCard } from './ShopCard';

interface CategoriesScreenProps {
  lang: Language;
  shops: Shop[];
  allVisibleShops?: Shop[];
  marketplaceProducts: ProductItem[];
  customCategories: MarketplaceCategory[];
  selectedCategory: Category;
  radiusMeters: RadiusMetersOption;
  districts: ServiceDistrict[];
  areas: ServiceArea[];
  selectedLocation: UserSelectedLocation;
  userCoords?: GeoCoords | null;
  onCoordsDetected?: (coords: GeoCoords) => void;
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
  cartByShop: CartByShop;
  onSelectLocation: (next: UserSelectedLocation) => void;
  onSelectCategory: (cat: Category) => void;
  onOpenShop: (shopId: string) => void;
  onInspectProduct: (item: ProductItem, shop?: Shop) => void;
  onUpdateQty: (item: ProductItem, delta: number, shop?: Shop) => void;
  onBuyNow: (item: ProductItem, shop?: Shop) => void;
}

export function CategoriesScreen({
  lang,
  shops,
  allVisibleShops,
  marketplaceProducts,
  customCategories,
  selectedCategory,
  radiusMeters,
  districts,
  areas,
  selectedLocation,
  userCoords,
  onCoordsDetected,
  reviews = [],
  offers = [],
  favorites = [],
  onToggleFavorite,
  cartByShop,
  onSelectLocation,
  onSelectCategory,
  onOpenShop,
  onInspectProduct,
  onUpdateQty,
  onBuyNow,
}: CategoriesScreenProps) {
  const tr = getTranslator(lang);
  const [subCategoryFilter, setSubCategoryFilter] = useState<string>('ALL');
  const [query, setQuery] = useState('');
  const [areaModalOpen, setAreaModalOpen] = useState(false);

  const selectedAreaLabel = formatSelectedLocationLabel(
    selectedLocation,
    districts,
    areas,
    lang
  );

  const shopDistanceMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of shops) {
      map.set(
        s.id,
        computeShopSortDistanceMeters(s, areas, selectedLocation, userCoords)
      );
    }
    return map;
  }, [shops, areas, selectedLocation, userCoords]);

  const nearbyShops = useMemo(() => {
    const bypassRadius = selectedLocation.districtId === 'all';
    return shops
      .filter(
        (s) =>
          doesShopMatchLocation(s, selectedLocation) &&
          (bypassRadius || Number(s.distanceMeters) <= radiusMeters) &&
          isShopVisibleToCustomers(s)
      )
      .sort((a, b) => {
        const distA = shopDistanceMap.get(a.id) ?? Number(a.distanceMeters || 0);
        const distB = shopDistanceMap.get(b.id) ?? Number(b.distanceMeters || 0);
        return distA - distB;
      });
  }, [shops, selectedLocation, radiusMeters, shopDistanceMap]);

  const allCustomerShops = useMemo(
    () => allVisibleShops || shops.filter(isShopVisibleToCustomers),
    [allVisibleShops, shops]
  );

  const activeDistrictQuickSwitches = useMemo(() => {
    const counts = new Map<string, { id: string; name: string; count: number }>();
    for (const s of allCustomerShops) {
      if (!s.districtId) continue;
      if (
        s.districtId === selectedLocation.districtId &&
        selectedLocation.areaId === 'all'
      ) {
        continue;
      }
      const distObj = districts.find((d) => d.id === s.districtId);
      const name =
        lang === 'bn' && distObj?.nameBn
          ? distObj.nameBn
          : distObj?.name || s.districtName || s.districtId;
      const existing = counts.get(s.districtId);
      if (existing) {
        existing.count += 1;
      } else {
        counts.set(s.districtId, { id: s.districtId, name, count: 1 });
      }
    }
    return Array.from(counts.values()).sort((a, b) => b.count - a.count);
  }, [
    allCustomerShops,
    districts,
    lang,
    selectedLocation.districtId,
    selectedLocation.areaId,
  ]);

  const nearbyById = useMemo(() => {
    const map = new Map<string, Shop>();
    for (const s of nearbyShops) map.set(s.id, s);
    return map;
  }, [nearbyShops]);

  const q = query.trim().toLowerCase();

  const matchingShops = useMemo(
    () =>
      nearbyShops.filter((s) => {
        const catOk =
          selectedCategory === 'All' || s.category === selectedCategory;
        const qOk =
          !q ||
          s.name.toLowerCase().includes(q) ||
          s.category.toLowerCase().includes(q) ||
          (s.areaName || '').toLowerCase().includes(q) ||
          (s.districtName || '').toLowerCase().includes(q) ||
          (s.landmark || '').toLowerCase().includes(q);
        return catOk && qOk;
      }),
    [nearbyShops, selectedCategory, q]
  );

  const matchingProducts = useMemo(() => {
    const map = new Map<string, ProductItem>();
    for (const mp of marketplaceProducts) {
      if (mp.shopId && nearbyById.has(mp.shopId)) {
        map.set(`${mp.shopId}::${mp.id}`, mp);
      }
    }
    for (const shop of nearbyShops) {
      for (const item of shop.items || []) {
        const key = `${shop.id}::${item.id}`;
        if (!map.has(key)) map.set(key, { ...item, shopId: shop.id });
      }
    }

    return Array.from(map.values()).filter((p) => {
      const parent = p.shopId ? nearbyById.get(p.shopId) : undefined;
      if (selectedCategory !== 'All' && parent?.category !== selectedCategory) {
        return false;
      }
      if (
        subCategoryFilter !== 'ALL' &&
        (p.category || '').toLowerCase() !== subCategoryFilter.toLowerCase()
      ) {
        return false;
      }
      if (q) {
        return (
          p.name.toLowerCase().includes(q) ||
          (p.brand || '').toLowerCase().includes(q) ||
          (p.category || '').toLowerCase().includes(q) ||
          p.unit.toLowerCase().includes(q) ||
          (parent?.name || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [
    marketplaceProducts,
    nearbyShops,
    nearbyById,
    selectedCategory,
    subCategoryFilter,
    q,
  ]);

  return (
    <div className="space-y-6">
      {/* Compact Selected Area Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-stone-200/80 bg-white px-3.5 py-2 shadow-2xs">
        <div className="flex min-w-0 items-center gap-2.5">
          <AreaSelectorControl
            lang={lang}
            districts={districts}
            areas={areas}
            selectedLocation={selectedLocation}
            onSelectLocation={onSelectLocation}
            onCoordsDetected={onCoordsDetected}
            externalOpen={areaModalOpen}
            onExternalOpenChange={setAreaModalOpen}
            compact
          />
          <span className="truncate text-xs text-stone-500">
            {tr.showingShopsForArea(selectedAreaLabel)}
          </span>
        </div>
        <span className="font-mono-nums text-[11px] font-bold text-[#14532d]">
          {nearbyShops.length} {tr.shopCatalogLabel}
        </span>
      </div>

      {/* Category Picker Grid */}
      <section className="rounded-3xl border border-stone-200/90 bg-white p-4 shadow-[0_2px_8px_rgba(17,28,22,0.04)] sm:p-5 space-y-4">
        <div className="relative">
          <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[#14532d]/70" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={tr.searchGlobalPh}
            className="min-h-[48px] w-full rounded-2xl border border-stone-200 bg-[#f5f8f6] pl-11 pr-10 text-sm text-stone-900 placeholder:text-stone-500 focus:border-[#14532d] focus:bg-white focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label={tr.clearSearch}
              className="absolute right-2.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-stone-500 hover:bg-stone-200/60"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-5">
          {CATEGORIES.map((cat) => {
            const active = selectedCategory === cat;
            const thumb = cat === 'All' ? null : SHOP_CATEGORY_IMAGES[cat];
            const shopCount = nearbyShops.filter((s) =>
              cat === 'All' ? true : s.category === cat
            ).length;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => {
                  onSelectCategory(cat);
                  setSubCategoryFilter('ALL');
                }}
                className={`flex items-center gap-3 rounded-2xl border p-2.5 text-left transition-all ${
                  active
                    ? 'border-[#14532d] bg-[#14532d] text-white shadow-xs'
                    : 'border-stone-200 bg-[#f5f8f6] text-stone-900 hover:border-[#14532d]/40 hover:bg-white'
                }`}
              >
                <div
                  className={`flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl ${
                    active
                      ? 'bg-white/15 text-white'
                      : 'bg-white text-[#14532d]'
                  }`}
                >
                  {thumb ? (
                    <img
                      src={thumb}
                      alt={translateCategory(lang, cat)}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <Grid2x2 className="h-5 w-5" />
                  )}
                </div>
                <div className="min-w-0">
                  <p className="truncate text-xs font-extrabold sm:text-sm">
                    {translateCategory(lang, cat)}
                  </p>
                  <p
                    className={`font-mono-nums text-[11px] ${
                      active ? 'text-emerald-100' : 'text-stone-500'
                    }`}
                  >
                    {shopCount}
                  </p>
                </div>
              </button>
            );
          })}
        </div>

        {/* Optional Marketplace Custom Product Categories */}
        {customCategories.length > 0 && (
          <div className="flex items-center gap-2 overflow-x-auto pt-1 no-scrollbar">
            <button
              type="button"
              onClick={() => setSubCategoryFilter('ALL')}
              className={`min-h-[36px] rounded-xl px-3.5 text-xs font-bold whitespace-nowrap transition-colors ${
                subCategoryFilter === 'ALL'
                  ? 'bg-[#14532d] text-white'
                  : 'border border-stone-200 bg-white text-stone-700 hover:border-[#14532d]/40'
              }`}
            >
              {tr.allCategoriesOpt}
            </button>
            {customCategories.map((c) => {
              const active = subCategoryFilter === c.name;
              const label = lang === 'bn' && c.labelBn ? c.labelBn : c.name;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setSubCategoryFilter(c.name)}
                  className={`min-h-[36px] rounded-xl px-3.5 text-xs font-bold whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-[#14532d] text-white'
                      : 'border border-stone-200 bg-white text-stone-700 hover:border-[#14532d]/40'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Matching Shops */}
      {matchingShops.length > 0 && (
        <section className="space-y-3.5">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="font-display text-lg font-bold text-stone-900">
              {tr.nearbyShopsTitle}
            </h2>
            <span className="font-mono-nums text-xs font-semibold text-stone-500">
              {matchingShops.length}
            </span>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {matchingShops.map((shop) => (
              <ShopCard
                key={shop.id}
                lang={lang}
                shop={shop}
                displayDistanceMeters={shopDistanceMap.get(shop.id)}
                reviews={reviews}
                offers={offers}
                favorites={favorites}
                onToggleFavorite={onToggleFavorite}
                onOpenShop={onOpenShop}
              />
            ))}
          </div>
        </section>
      )}

      {/* Matching Products */}
      <section className="space-y-3.5">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="font-display text-lg font-bold text-stone-900">
            {tr.popularProductsTitle}
          </h2>
          <span className="font-mono-nums text-xs font-semibold text-stone-500">
            {tr.productsCount(matchingProducts.length)}
          </span>
        </div>

        {nearbyShops.length === 0 ? (
          <div className="rounded-3xl border border-stone-200 bg-white p-8 text-center shadow-2xs">
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#eef6f1] text-[#14532d]">
              <MapPin className="h-6 w-6" />
            </div>
            <h3 className="font-display text-base font-bold text-stone-900">
              {tr.noShopsInSelectedAreaTitle(selectedAreaLabel)}
            </h3>
            <p className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-stone-600 sm:text-sm">
              {tr.noShopsInSelectedAreaGuide}
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              {allCustomerShops.length > 0 && selectedLocation.districtId !== 'all' && (
                <button
                  type="button"
                  onClick={() =>
                    onSelectLocation({
                      districtId: 'all',
                      districtName: 'All Districts',
                      areaId: 'all',
                      areaName: 'All Areas',
                    })
                  }
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#14532d] px-4 text-xs font-bold text-white hover:bg-[#0f4022]"
                >
                  <Globe className="h-3.5 w-3.5" />
                  <span>{tr.viewAllLocationsBtn(allCustomerShops.length)}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setAreaModalOpen(true)}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#14532d] bg-white px-4 text-xs font-bold text-[#14532d] hover:bg-[#eef6f1]"
              >
                <MapPin className="h-3.5 w-3.5" />
                <span>{tr.changeAreaBtn}</span>
              </button>
            </div>
            {activeDistrictQuickSwitches.length > 0 && (
              <div className="mt-4 flex flex-wrap justify-center gap-2 border-t border-stone-100 pt-3">
                {activeDistrictQuickSwitches.map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() =>
                      onSelectLocation({
                        districtId: d.id,
                        districtName: d.name,
                        areaId: 'all',
                        areaName: 'All areas',
                      })
                    }
                    className="rounded-xl border border-[#14532d]/25 bg-[#eef6f1] px-3 py-1.5 text-xs font-bold text-[#14532d] hover:bg-[#dfeee4]"
                  >
                    {d.name} ({d.count})
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : matchingProducts.length === 0 ? (
          <div className="rounded-2xl border border-stone-200 bg-white p-8 text-center text-sm text-stone-600">
            {tr.noShopsInCat(
              subCategoryFilter !== 'ALL'
                ? subCategoryFilter
                : translateCategory(lang, selectedCategory)
            )}
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
            {matchingProducts.map((item) => {
              const parent = item.shopId
                ? nearbyById.get(item.shopId)
                : undefined;
              const qty = parent ? cartByShop[parent.id]?.[item.id] || 0 : 0;
              return (
                <ProductCard
                  key={`cat-${item.shopId}-${item.id}`}
                  lang={lang}
                  item={item}
                  shop={parent}
                  qty={qty}
                  showShopName
                  reviews={reviews}
                  offers={offers}
                  favorites={favorites}
                  onToggleFavorite={onToggleFavorite}
                  onInspect={onInspectProduct}
                  onUpdateQty={onUpdateQty}
                  onBuyNow={onBuyNow}
                />
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
