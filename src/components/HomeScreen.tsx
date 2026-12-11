import { useMemo, useState } from 'react';
import {
  ArrowRight,
  Car,
  Check,
  Clock,
  Globe,
  Grid2x2,
  Heart,
  MapPin,
  Megaphone,
  Plus,
  Search,
  ShoppingBag,
  Sparkles,
  Store,
  Tag,
  Truck,
  X,
} from 'lucide-react';
import {
  CATEGORIES,
  DEFAULT_TRANSPORT_SETTINGS,
  DEFAULT_VEHICLE_CATEGORIES,
  HERO_BANNER_IMAGE,
  SHOP_CATEGORY_IMAGES,
} from '../config/appConfig';
import { getTranslator, translateCategory } from '../i18n/translations';
import {
  CartByShop,
  Category,
  DriverVehicle,
  FavoriteItem,
  HomepageConfig,
  HomepageCtaTarget,
  HomepageSectionConfig,
  Language,
  MarketplaceCategory,
  Offer,
  OrderMode,
  ProductItem,
  RadiusMetersOption,
  Review,
  ServiceArea,
  ServiceDistrict,
  Shop,
  TransportSettings,
  UserSelectedLocation,
  VehicleCategory,
} from '../types/parchi';
import {
  computeShopSortDistanceMeters,
  doesShopMatchLocation,
  getDiscountPercent,
  isShopOpenForOrders,
  isShopVisibleToCustomers,
} from '../utils/helpers';
import { buildFavoriteId } from '../services/marketplaceExtrasService';
import {
  createDefaultHomepageConfig,
  isItemWithinSchedule,
} from '../utils/homepageConfig';
import { getOfferTimingState } from '../utils/istTime';
import { GeoCoords } from '../utils/locationDetect';
import {
  AreaSelectorControl,
  formatSelectedLocationLabel,
} from './AreaSelectorControl';
import { OfferCountdownBadge } from './OfferCountdownBadge';
import { ProductCard } from './ProductCard';
import { ShopCard } from './ShopCard';

interface HomeScreenProps {
  lang: Language;
  shops: Shop[];
  allVisibleShops?: Shop[];
  marketplaceProducts: ProductItem[];
  customCategories?: MarketplaceCategory[];
  homepageConfig?: HomepageConfig;
  cartByShop: CartByShop;
  selectedCategory: Category;
  districts: ServiceDistrict[];
  areas: ServiceArea[];
  selectedLocation: UserSelectedLocation;
  radiusMeters: RadiusMetersOption;
  orderMode: OrderMode;
  userCoords?: GeoCoords | null;
  onCoordsDetected?: (coords: GeoCoords) => void;
  reviews?: Review[];
  offers?: Offer[];
  favorites?: FavoriteItem[];
  favoritesOnly?: boolean;
  onToggleFavoritesOnly?: () => void;
  onToggleFavorite?: (input: {
    targetType: 'shop' | 'product';
    shopId: string;
    productId?: string;
    title: string;
    subtitle?: string;
    imageUrl?: string;
  }) => void;
  onSelectLocation: (next: UserSelectedLocation) => void;
  onChangeRadiusMeters: (next: RadiusMetersOption) => void;
  onChangeOrderMode: (mode: OrderMode) => void;
  onSelectCategory: (cat: Category) => void;
  onOpenCategoriesPage: () => void;
  onOpenOrders?: () => void;
  onOpenShop: (shopId: string) => void;
  onOpenShopkeeper: (openOnboarding?: boolean) => void;
  onInspectProduct: (item: ProductItem, shop?: Shop) => void;
  onUpdateQty: (item: ProductItem, delta: number, shop?: Shop) => void;
  onBuyNow: (item: ProductItem, shop?: Shop) => void;
  transportSettings?: TransportSettings;
  vehicleCategories?: VehicleCategory[];
  availableVehicles?: DriverVehicle[];
  onOpenRides?: (categoryId?: string, subTab?: 'book' | 'history') => void;
  onOpenDriverPortal?: () => void;
}

export function HomeScreen({
  lang,
  shops,
  allVisibleShops,
  marketplaceProducts,
  customCategories = [],
  homepageConfig,
  cartByShop,
  selectedCategory,
  districts,
  areas,
  selectedLocation,
  radiusMeters,
  orderMode,
  userCoords,
  onCoordsDetected,
  reviews = [],
  offers = [],
  favorites = [],
  favoritesOnly = false,
  onToggleFavoritesOnly,
  onToggleFavorite,
  onSelectLocation,
  onChangeRadiusMeters,
  onChangeOrderMode,
  onSelectCategory,
  onOpenCategoriesPage,
  onOpenOrders,
  onOpenShop,
  onOpenShopkeeper,
  onInspectProduct,
  onUpdateQty,
  onBuyNow,
  transportSettings,
  vehicleCategories,
  availableVehicles = [],
  onOpenRides,
  onOpenDriverPortal,
}: HomeScreenProps) {
  const tr = getTranslator(lang);
  const [searchQuery, setSearchQuery] = useState('');
  const [areaModalOpen, setAreaModalOpen] = useState(false);

  const selectedAreaLabel = formatSelectedLocationLabel(
    selectedLocation,
    districts,
    areas,
    lang
  );

  const cfg = useMemo(
    () => homepageConfig || createDefaultHomepageConfig('homepage_published'),
    [homepageConfig]
  );

  const pickLang = (en?: string, bn?: string, fallback = '') => {
    if (lang === 'bn' && bn && bn.trim()) return bn.trim();
    if (en && en.trim()) return en.trim();
    if (bn && bn.trim()) return bn.trim();
    return fallback;
  };

  function triggerCta(target?: HomepageCtaTarget, shopId?: string) {
    if (target === 'custom_shop' && shopId) {
      onOpenShop(shopId);
      return;
    }
    if (target === 'categories') {
      onOpenCategoriesPage();
      return;
    }
    if (target === 'orders' && onOpenOrders) {
      onOpenOrders();
      return;
    }
    if (target === 'shopkeeper') {
      onOpenShopkeeper(true);
      return;
    }
    if (target === 'rides' && onOpenRides) {
      onOpenRides(undefined, 'book');
      return;
    }
    if (target === 'driver' && onOpenDriverPortal) {
      onOpenDriverPortal();
      return;
    }
    if (target === 'offers') {
      document
        .getElementById('special-offers-section')
        ?.scrollIntoView({ behavior: 'smooth' });
      return;
    }
    document
      .getElementById('nearby-shops')
      ?.scrollIntoView({ behavior: 'smooth' });
  }

  const favoriteIds = useMemo(
    () => new Set(favorites.map((f) => f.id)),
    [favorites]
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

  const allNearby = useMemo(() => {
    const hiddenSet = new Set(cfg.hiddenShopIds || []);
    const curatedSet = new Set(cfg.visibleShopIds || []);
    const useCurated =
      cfg.shopVisibilityMode === 'curated' && curatedSet.size > 0;
    const pinnedOrder = new Map<string, number>();
    (cfg.pinnedShopIds || []).forEach((id, idx) => pinnedOrder.set(id, idx));
    const bypassRadius = selectedLocation.districtId === 'all';

    return shops
      .filter((s) => {
        if (!doesShopMatchLocation(s, selectedLocation)) return false;
        if (!bypassRadius && Number(s.distanceMeters) > radiusMeters) return false;
        if (!isShopVisibleToCustomers(s)) return false;
        if (hiddenSet.has(s.id)) return false;
        if (useCurated && !curatedSet.has(s.id)) return false;
        if (
          favoritesOnly &&
          !favoriteIds.has(buildFavoriteId('shop', s.id)) &&
          !(s.items || []).some((it) =>
            favoriteIds.has(buildFavoriteId('product', s.id, it.id))
          )
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        const pinA = pinnedOrder.has(a.id)
          ? pinnedOrder.get(a.id)!
          : Number.MAX_SAFE_INTEGER;
        const pinB = pinnedOrder.has(b.id)
          ? pinnedOrder.get(b.id)!
          : Number.MAX_SAFE_INTEGER;
        if (pinA !== pinB) return pinA - pinB;
        const distA = shopDistanceMap.get(a.id) ?? Number(a.distanceMeters || 0);
        const distB = shopDistanceMap.get(b.id) ?? Number(b.distanceMeters || 0);
        return distA - distB;
      });
  }, [
    shops,
    selectedLocation,
    radiusMeters,
    cfg.hiddenShopIds,
    cfg.visibleShopIds,
    cfg.shopVisibilityMode,
    cfg.pinnedShopIds,
    favoritesOnly,
    favoriteIds,
    shopDistanceMap,
  ]);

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
      if (
        favoritesOnly &&
        p.shopId &&
        !favoriteIds.has(buildFavoriteId('product', p.shopId, p.id)) &&
        !favoriteIds.has(buildFavoriteId('shop', p.shopId))
      ) {
        return false;
      }
      if (selectedCategory === 'All') return true;
      const parent = p.shopId ? nearbyById.get(p.shopId) : undefined;
      return parent?.category === selectedCategory;
    });
  }, [
    marketplaceProducts,
    allNearby,
    nearbyById,
    selectedCategory,
    favoritesOnly,
    favoriteIds,
  ]);

  const productByKey = useMemo(() => {
    const map = new Map<string, ProductItem>();
    for (const p of allVisibleProducts) {
      map.set(`${p.shopId || ''}::${p.id}`, p);
    }
    return map;
  }, [allVisibleProducts]);

  const q = searchQuery.trim().toLowerCase();

  const matchingShops = useMemo(() => {
    if (!q) return [];
    return filteredNearby.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.category.toLowerCase().includes(q) ||
        (s.areaName || '').toLowerCase().includes(q) ||
        (s.districtName || '').toLowerCase().includes(q) ||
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

  const activeAnnouncements = useMemo(
    () => (cfg.announcements || []).filter((a) => isItemWithinSchedule(a)),
    [cfg.announcements]
  );

  const activeBanners = useMemo(
    () =>
      (cfg.banners || [])
        .filter((b) => isItemWithinSchedule(b))
        .sort((a, b) => a.order - b.order),
    [cfg.banners]
  );

  const categoryEntries = useMemo(() => {
    const configured = (cfg.popularCategories || [])
      .filter((c) => c.enabled)
      .sort((a, b) => a.order - b.order);

    if (configured.length === 0) {
      return CATEGORIES.map((cat) => ({
        key: cat,
        label: translateCategory(lang, cat),
        imageUrl: cat === 'All' ? '' : SHOP_CATEGORY_IMAGES[cat],
        isBuiltin: true,
      }));
    }

    return configured.map((c) => {
      const isBuiltin = (CATEGORIES as string[]).includes(c.categoryKey);
      const customMatch = customCategories.find(
        (mc) => mc.name === c.categoryKey
      );
      const fallbackLabel = isBuiltin
        ? translateCategory(lang, c.categoryKey as Category)
        : lang === 'bn' && customMatch?.labelBn
          ? customMatch.labelBn
          : c.categoryKey;
      const label = pickLang(c.label, c.labelBn, fallbackLabel);
      const imageUrl =
        c.imageUrl ||
        (isBuiltin && c.categoryKey !== 'All'
          ? SHOP_CATEGORY_IMAGES[c.categoryKey as keyof typeof SHOP_CATEGORY_IMAGES]
          : '');
      return {
        key: c.categoryKey,
        label,
        imageUrl,
        isBuiltin,
      };
    });
  }, [cfg.popularCategories, customCategories, lang]);

  function getFeaturedShopsForSection(maxItems = 4): Shop[] {
    if (cfg.featuredShopIds.length > 0) {
      const curated: Shop[] = [];
      for (const id of cfg.featuredShopIds) {
        const match = filteredNearby.find((s) => s.id === id);
        if (match) curated.push(match);
      }
      if (curated.length > 0) return curated.slice(0, maxItems);
    }
    const flagged = filteredNearby.filter((s) => s.isFeatured);
    if (flagged.length > 0) return flagged.slice(0, maxItems);
    const openOnes = filteredNearby.filter((s) => isShopOpenForOrders(s));
    return (openOnes.length > 0 ? openOnes : filteredNearby).slice(
      0,
      Math.min(2, maxItems)
    );
  }

  function getRecommendedForSection(maxItems = 8): ProductItem[] {
    if (cfg.featuredProductKeys.length > 0) {
      const curated: ProductItem[] = [];
      for (const key of cfg.featuredProductKeys) {
        const found = productByKey.get(key);
        if (found && found.inStock !== false) curated.push(found);
      }
      if (curated.length > 0) return curated.slice(0, maxItems);
    }
    const popular = allVisibleProducts.filter(
      (p) => p.inStock !== false && p.isPopular
    );
    const base =
      popular.length > 0
        ? popular
        : allVisibleProducts.filter((p) => p.inStock !== false);
    return base.slice(0, maxItems);
  }

  function getOffersForSection(maxItems = 4): ProductItem[] {
    if (cfg.offerProductKeys.length > 0) {
      const curated: ProductItem[] = [];
      for (const key of cfg.offerProductKeys) {
        const found = productByKey.get(key);
        if (found && found.inStock !== false) curated.push(found);
      }
      if (curated.length > 0) return curated.slice(0, maxItems);
    }
    return allVisibleProducts
      .filter(
        (p) =>
          p.inStock !== false &&
          (p.isSpecialOffer || getDiscountPercent(p.price, p.mrp) > 0)
      )
      .slice(0, maxItems);
  }

  function renderProductGrid(items: ProductItem[], prefix: string) {
    return (
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
        {items.map((item) => {
          const parentShop = item.shopId
            ? nearbyById.get(item.shopId)
            : undefined;
          const qty = parentShop
            ? cartByShop[parentShop.id]?.[item.id] || 0
            : 0;
          return (
            <ProductCard
              key={`${prefix}-${item.shopId}-${item.id}`}
              lang={lang}
              item={item}
              shop={parentShop}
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
    );
  }

  function renderLocationSearchSection() {
    const showRad = cfg.features.showRadiusSelector;
    const showSearch = cfg.features.showGlobalSearch;
    if (!showRad && !showSearch) return null;

    return (
      <section
        key="sec-location-search"
        className="rounded-3xl border border-stone-200/90 bg-white p-4 shadow-[0_2px_10px_rgba(17,28,22,0.04)] sm:p-5"
      >
        {showRad && (
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <p className="text-xs font-semibold text-stone-600">
              {tr.showingShopsForArea(selectedAreaLabel)}
            </p>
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
        )}

        {showSearch && (
          <div className={showRad ? 'relative mt-3.5 flex items-center gap-2' : 'relative flex items-center gap-2'}>
            <div className="relative flex-1">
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
            {onToggleFavoritesOnly && (favorites.length > 0 || favoritesOnly) && (
              <button
                type="button"
                onClick={onToggleFavoritesOnly}
                className={`inline-flex min-h-[52px] shrink-0 items-center gap-1.5 rounded-2xl border px-3.5 text-xs font-bold transition-colors whitespace-nowrap ${
                  favoritesOnly
                    ? 'border-red-300 bg-red-50 text-red-700'
                    : 'border-stone-200 bg-[#f5f8f6] text-stone-700 hover:bg-white'
                }`}
              >
                <Heart
                  className={`h-4 w-4 ${
                    favoritesOnly ? 'fill-red-600 text-red-600' : 'text-stone-500'
                  }`}
                />
                <span className="hidden sm:inline">{tr.favoritesOnlyBtn}</span>
                <span className="font-mono-nums">({favorites.length})</span>
              </button>
            )}
          </div>
        )}
      </section>
    );
  }

  const allCustomerShops = useMemo(
    () => allVisibleShops || shops.filter(isShopVisibleToCustomers),
    [allVisibleShops, shops]
  );

  const activeDistrictQuickSwitches = useMemo(() => {
    const counts = new Map<string, { id: string; name: string; count: number }>();
    for (const s of allCustomerShops) {
      if (!s.districtId) continue;
      if (s.districtId === selectedLocation.districtId && selectedLocation.areaId === 'all') {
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
  }, [allCustomerShops, districts, lang, selectedLocation.districtId, selectedLocation.areaId]);

  function renderEmptyShopNotice() {
    if (allNearby.length === 0) {
      return (
        <div
          key="empty-no-area-shops"
          className="mx-auto max-w-xl rounded-3xl border border-stone-200 bg-white p-8 text-center shadow-xs"
        >
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#eef6f1] text-[#14532d]">
            <MapPin className="h-6 w-6" />
          </div>
          <h2 className="font-display text-lg font-bold text-stone-900">
            {favoritesOnly
              ? lang === 'bn'
                ? 'এই এলাকায় কোনো সংরক্ষিত পছন্দের দোকান নেই'
                : 'No favorite shops match this location'
              : tr.noShopsInSelectedAreaTitle(selectedAreaLabel)}
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-stone-600">
            {tr.noShopsInSelectedAreaGuide}
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-2.5">
            {favoritesOnly && onToggleFavoritesOnly && (
              <button
                type="button"
                onClick={onToggleFavoritesOnly}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-red-600 px-5 text-sm font-bold text-white hover:bg-red-700 whitespace-nowrap"
              >
                <Heart className="h-4 w-4" />
                <span>{tr.clearFilterBtn}</span>
              </button>
            )}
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
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-[#14532d] px-5 text-sm font-bold text-white hover:bg-[#0f4022] whitespace-nowrap"
              >
                <Globe className="h-4 w-4" />
                <span>{tr.viewAllLocationsBtn(allCustomerShops.length)}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setAreaModalOpen(true)}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#14532d] bg-white px-5 text-sm font-bold text-[#14532d] hover:bg-[#eef6f1] whitespace-nowrap"
            >
              <MapPin className="h-4 w-4" />
              <span>{tr.changeAreaBtn}</span>
            </button>
            {shops.length > 0 && radiusMeters < 2000 && selectedLocation.districtId !== 'all' && (
              <button
                type="button"
                onClick={() => onChangeRadiusMeters(2000)}
                className="min-h-[44px] rounded-xl border border-[#14532d]/40 bg-white px-5 text-sm font-bold text-[#14532d] hover:bg-[#eef6f1] whitespace-nowrap"
              >
                {tr.radiusWithin2km}
              </button>
            )}
            <button
              type="button"
              onClick={() => onOpenShopkeeper(true)}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-stone-300 bg-white px-5 text-sm font-semibold text-stone-800 hover:bg-stone-50 whitespace-nowrap"
            >
              <Plus className="h-4 w-4" />
              <span>{tr.addNewShopBtn}</span>
            </button>
          </div>

          {activeDistrictQuickSwitches.length > 0 && (
            <div className="mt-5 border-t border-stone-100 pt-4">
              <p className="mb-2 text-xs font-semibold text-stone-500">
                {tr.quickSwitchOtherDistricts}
              </p>
              <div className="flex flex-wrap justify-center gap-2">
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
            </div>
          )}
        </div>
      );
    }

    return null;
  }

  function renderSection(sec: HomepageSectionConfig) {
    if (!sec.enabled || !sec.visible) return null;

    if (sec.type === 'builtin') {
      switch (sec.builtinKey) {
        case 'location_search':
          return renderLocationSearchSection();

        case 'announcements': {
          if (!cfg.features.showAnnouncements || activeAnnouncements.length === 0) {
            return null;
          }
          return (
            <section key={sec.id} className="space-y-2.5">
              {activeAnnouncements.map((ann) => {
                const toneClasses =
                  ann.tone === 'amber'
                    ? 'border-amber-200 bg-amber-50/90 text-amber-950'
                    : ann.tone === 'emerald'
                      ? 'border-emerald-200 bg-emerald-50/90 text-emerald-950'
                      : 'border-[#14532d]/20 bg-[#eef6f1] text-[#111c16]';
                const badgeClasses =
                  ann.tone === 'amber'
                    ? 'bg-amber-600 text-white'
                    : 'bg-[#14532d] text-white';
                const badge = pickLang(ann.badge, ann.badgeBn);
                const title = pickLang(ann.title, ann.titleBn);
                const message = pickLang(ann.message, ann.messageBn);
                const cta = pickLang(ann.ctaLabel, ann.ctaLabelBn);

                return (
                  <div
                    key={ann.id}
                    className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3 shadow-2xs ${toneClasses}`}
                  >
                    <div className="flex min-w-0 flex-1 items-start gap-3">
                      <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white/80 text-[#14532d]">
                        <Megaphone className="h-4 w-4" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          {badge && (
                            <span
                              className={`rounded-md px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${badgeClasses}`}
                            >
                              {badge}
                            </span>
                          )}
                          {title && (
                            <p className="font-display text-sm font-bold">
                              {title}
                            </p>
                          )}
                        </div>
                        {message && (
                          <p className="mt-0.5 text-xs leading-relaxed opacity-90">
                            {message}
                          </p>
                        )}
                      </div>
                    </div>
                    {cta && (
                      <button
                        type="button"
                        onClick={() => triggerCta(ann.ctaTarget, ann.ctaShopId)}
                        className="inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-xl bg-[#14532d] px-3.5 text-xs font-bold text-white hover:bg-[#0f4022] whitespace-nowrap"
                      >
                        <span>{cta}</span>
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                );
              })}
            </section>
          );
        }

        case 'hero_banner': {
          if (!cfg.features.showHeroBanner) return null;
          const heroKicker = pickLang(cfg.hero.kicker, cfg.hero.kickerBn, tr.heroKicker);
          const heroTitle = pickLang(cfg.hero.title, cfg.hero.titleBn, tr.heroTitle);
          const heroSub = pickLang(cfg.hero.subtitle, cfg.hero.subtitleBn, tr.heroSub);
          const heroImg = cfg.hero.imageUrl?.trim() || HERO_BANNER_IMAGE;
          const primaryCta = pickLang(
            cfg.hero.primaryCtaLabel,
            cfg.hero.primaryCtaLabelBn,
            tr.heroExploreBtn
          );
          const secondaryCta = pickLang(
            cfg.hero.secondaryCtaLabel,
            cfg.hero.secondaryCtaLabelBn,
            tr.heroShopkeeperBtn
          );
          const showShopkeeperBtn =
            cfg.features.showHeroShopkeeperCta && cfg.hero.showShopkeeperCta;

          return (
            <section
              key={sec.id}
              className="overflow-hidden rounded-3xl border border-stone-200/90 bg-white shadow-[0_4px_18px_rgba(17,28,22,0.05)]"
            >
              <div className="grid grid-cols-1 items-stretch lg:grid-cols-12">
                <div className="relative aspect-[16/9] w-full overflow-hidden bg-[#eef6f1] lg:order-2 lg:col-span-5 lg:aspect-auto">
                  <img
                    src={heroImg}
                    alt={heroTitle}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                </div>

                <div className="flex flex-col justify-center bg-gradient-to-br from-[#14532d] via-[#155d33] to-[#1b6d3c] p-6 text-white sm:p-8 lg:order-1 lg:col-span-7 lg:p-10">
                  <p className="text-xs font-semibold tracking-wide text-emerald-100/95">
                    {heroKicker}
                  </p>
                  <h1 className="font-display mt-2 max-w-2xl text-2xl font-bold leading-tight text-white text-balance sm:text-3xl lg:text-[2.2rem]">
                    {heroTitle}
                  </h1>
                  <p className="mt-2.5 max-w-xl text-sm leading-relaxed text-emerald-50/90">
                    {heroSub}
                  </p>

                  <div className="mt-5 flex flex-wrap items-center gap-3">
                    <a
                      href="#nearby-shops"
                      className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-white px-5 text-xs font-extrabold text-[#14532d] shadow-sm transition-colors hover:bg-emerald-50 whitespace-nowrap"
                    >
                      <span>{primaryCta}</span>
                      <ArrowRight className="h-4 w-4" />
                    </a>
                    {showShopkeeperBtn && (
                      <button
                        type="button"
                        onClick={() => onOpenShopkeeper(true)}
                        className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-white/30 bg-white/10 px-4 text-xs font-bold text-white transition-colors hover:bg-white/20 whitespace-nowrap"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>{secondaryCta}</span>
                      </button>
                    )}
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
          );
        }

        case 'promo_banners': {
          if (!cfg.features.showPromoBanners || activeBanners.length === 0) {
            return null;
          }
          return (
            <section key={sec.id} className="space-y-4">
              {activeBanners.map((b) => {
                const badge = pickLang(b.badge, b.badgeBn);
                const title = pickLang(b.title, b.titleBn);
                const sub = pickLang(b.subtitle, b.subtitleBn);
                const cta = pickLang(b.ctaLabel, b.ctaLabelBn, tr.heroExploreBtn);

                return (
                  <div
                    key={b.id}
                    className="overflow-hidden rounded-3xl border border-stone-200/90 bg-white shadow-[0_3px_14px_rgba(17,28,22,0.05)]"
                  >
                    <div className="grid grid-cols-1 items-stretch md:grid-cols-12">
                      {b.imageUrl && (
                        <div className="relative aspect-[16/9] w-full overflow-hidden bg-[#eef6f1] md:order-2 md:col-span-5 md:aspect-auto">
                          <img
                            src={b.imageUrl}
                            alt={title || 'Promotional banner'}
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover"
                          />
                        </div>
                      )}
                      <div
                        className={`flex flex-col justify-center bg-gradient-to-br from-[#eef6f1] via-white to-[#f5f8f6] p-5 sm:p-6 md:order-1 ${
                          b.imageUrl ? 'md:col-span-7' : 'md:col-span-12'
                        }`}
                      >
                        {badge && (
                          <span className="inline-flex w-fit items-center gap-1 rounded-lg bg-[#14532d] px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-white">
                            <Sparkles className="h-3 w-3" />
                            <span>{badge}</span>
                          </span>
                        )}
                        {title && (
                          <h2 className="font-display mt-2 text-lg font-bold text-stone-900 sm:text-xl">
                            {title}
                          </h2>
                        )}
                        {sub && (
                          <p className="mt-1.5 text-xs leading-relaxed text-stone-600 sm:text-sm">
                            {sub}
                          </p>
                        )}
                        {cta && (
                          <div className="mt-4">
                            <button
                              type="button"
                              onClick={() => triggerCta(b.ctaTarget, b.ctaShopId)}
                              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#14532d] px-4 text-xs font-bold text-white hover:bg-[#0f4022]"
                            >
                              <span>{cta}</span>
                              <ArrowRight className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </section>
          );
        }

        case 'order_mode': {
          if (!cfg.features.showOrderModeSelector) return null;
          const title = pickLang(sec.title, sec.titleBn, tr.orderMethodSection);
          return (
            <section key={sec.id} aria-label={title} className="space-y-3">
              <h2 className="font-display text-base font-bold text-stone-900 sm:text-lg">
                {title}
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
          );
        }

        case 'categories': {
          if (!cfg.features.showCategoryStrip || categoryEntries.length === 0) {
            return null;
          }
          const title = pickLang(sec.title, sec.titleBn, tr.categoriesTitle);
          return (
            <section key={sec.id} className="space-y-3">
              <div className="flex items-baseline justify-between gap-3">
                <h2 className="font-display text-lg font-bold text-stone-900 sm:text-xl">
                  {title}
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
                {categoryEntries.map((entry) => {
                  const active =
                    entry.isBuiltin && selectedCategory === entry.key;
                  return (
                    <button
                      key={entry.key}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => {
                        if (entry.isBuiltin) {
                          onSelectCategory(entry.key as Category);
                        } else {
                          onOpenCategoriesPage();
                        }
                      }}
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
                        {entry.imageUrl ? (
                          <img
                            src={entry.imageUrl}
                            alt={entry.label}
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <Grid2x2 className="h-5 w-5" />
                        )}
                      </div>
                      <span className="text-xs font-bold sm:text-sm">
                        {entry.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          );
        }

        case 'featured_shops': {
          if (!cfg.features.showFeaturedShops || allNearby.length === 0) {
            return null;
          }
          const featuredShops = getFeaturedShopsForSection(sec.maxItems || 4);
          if (featuredShops.length === 0) return null;
          const title = pickLang(sec.title, sec.titleBn, tr.featuredShopsTitle);
          const badge = pickLang(sec.badgeText, sec.badgeTextBn, tr.featuredTag);
          return (
            <section key={sec.id} className="space-y-4">
              <div className="flex items-baseline justify-between gap-3">
                <h2 className="font-display text-lg font-bold tracking-tight text-stone-900 sm:text-xl">
                  {title}
                </h2>
                <span className="text-xs font-semibold text-[#15803d]">
                  {badge}
                </span>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {featuredShops.map((shop) => (
                  <ShopCard
                    key={`featured-${shop.id}`}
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
          );
        }

        case 'nearby_shops': {
          if (!cfg.features.showNearbyShops || allNearby.length === 0) {
            return null;
          }
          const title = pickLang(sec.title, sec.titleBn, tr.nearbyShopsTitle);
          const list =
            sec.maxItems && sec.maxItems > 0
              ? filteredNearby.slice(0, sec.maxItems)
              : filteredNearby;
          return (
            <section key={sec.id} id="nearby-shops" className="space-y-4">
              <div className="flex items-baseline justify-between gap-3">
                <h2 className="font-display text-lg font-bold tracking-tight text-stone-900 sm:text-xl">
                  {title}
                </h2>
                <p className="font-mono-nums text-xs font-semibold text-stone-500">
                  {list.length} {tr.shopCatalogLabel}
                </p>
              </div>

              {list.length === 0 ? (
                <div className="rounded-2xl border border-stone-200 bg-white p-8 text-center text-sm text-stone-600">
                  <p>
                    {tr.noShopsInCat(translateCategory(lang, selectedCategory))}
                  </p>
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
                  {list.map((shop) => (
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
              )}
            </section>
          );
        }

        case 'recommended_products': {
          if (!cfg.features.showRecommendedProducts || allNearby.length === 0) {
            return null;
          }
          const recommendedProducts = getRecommendedForSection(sec.maxItems || 8);
          if (recommendedProducts.length === 0) return null;
          const title = pickLang(sec.title, sec.titleBn, tr.recommendedTitle);
          return (
            <section key={sec.id} className="space-y-4">
              <div className="flex items-baseline justify-between gap-3">
                <h2 className="font-display text-lg font-bold tracking-tight text-stone-900 sm:text-xl">
                  {title}
                </h2>
                <span className="font-mono-nums text-xs font-semibold text-stone-500">
                  {tr.productsCount(recommendedProducts.length)}
                </span>
              </div>
              {renderProductGrid(recommendedProducts, 'rec')}
            </section>
          );
        }

        case 'special_offers': {
          const activeTimedOffers = offers.filter(
            (o) =>
              nearbyById.has(o.shopId) &&
              getOfferTimingState(o).status === 'active'
          );
          if (!cfg.features.showSpecialOffers || allNearby.length === 0) {
            return null;
          }
          const specialOffers = getOffersForSection(sec.maxItems || 4);
          const offerBannerCopy = pickLang(
            cfg.offerBannerText,
            cfg.offerBannerTextBn
          );
          if (
            specialOffers.length === 0 &&
            activeTimedOffers.length === 0 &&
            !offerBannerCopy
          ) {
            return null;
          }
          const title = pickLang(sec.title, sec.titleBn, tr.specialOffersTitle);
          return (
            <section
              key={sec.id}
              id="special-offers-section"
              className="space-y-4"
            >
              <div className="flex items-baseline justify-between gap-3">
                <h2 className="font-display text-lg font-bold tracking-tight text-stone-900 sm:text-xl">
                  {title}
                </h2>
                <span className="font-mono-nums text-xs font-semibold text-[#15803d]">
                  {activeTimedOffers.length > 0
                    ? `${activeTimedOffers.length} ${lang === 'bn' ? 'লাইভ অফার' : 'live deals'}`
                    : tr.productsCount(specialOffers.length)}
                </span>
              </div>
              {offerBannerCopy && (
                <div className="flex items-center gap-2.5 rounded-2xl border border-[#14532d]/20 bg-[#eef6f1] px-4 py-3 text-xs font-bold text-[#14532d]">
                  <Tag className="h-4 w-4 shrink-0" />
                  <span>{offerBannerCopy}</span>
                </div>
              )}
              {activeTimedOffers.length > 0 && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {activeTimedOffers.slice(0, 6).map((offer) => (
                    <button
                      key={offer.id}
                      type="button"
                      onClick={() => onOpenShop(offer.shopId)}
                      className="group flex flex-col justify-between overflow-hidden rounded-2xl border border-emerald-200 bg-white p-3.5 text-left shadow-2xs transition-all hover:-translate-y-0.5 hover:border-[#14532d]"
                    >
                      <div className="flex items-start gap-3">
                        {offer.imageUrl ? (
                          <img
                            src={offer.imageUrl}
                            alt={offer.title}
                            referrerPolicy="no-referrer"
                            className="h-14 w-14 shrink-0 rounded-xl object-cover bg-[#eef6f1]"
                          />
                        ) : (
                          <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-[#eef6f1] text-[#14532d]">
                            <Clock className="h-6 w-6" />
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[11px] font-bold text-[#15803d]">
                            {offer.shopName}
                          </p>
                          <p className="truncate font-display text-sm font-bold text-stone-900">
                            {lang === 'bn' && offer.titleBn
                              ? offer.titleBn
                              : offer.title}
                          </p>
                          {offer.productName && (
                            <p className="truncate text-[11px] text-stone-500">
                              {offer.productName}
                            </p>
                          )}
                        </div>
                      </div>
                      <div className="mt-3 flex items-center justify-between gap-2">
                        <OfferCountdownBadge offer={offer} lang={lang} compact />
                        <span className="text-[11px] font-bold text-[#14532d] group-hover:underline">
                          {tr.viewShopBtn} →
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              )}
              {specialOffers.length > 0 &&
                renderProductGrid(specialOffers, 'offer')}
            </section>
          );
        }

        case 'transport_hub': {
          if (cfg.features.showTransportHub === false) return null;
          const tSettings = transportSettings || DEFAULT_TRANSPORT_SETTINGS;
          const activeCats = (vehicleCategories || DEFAULT_VEHICLE_CATEGORIES)
            .filter((c) => c.enabled)
            .sort((a, b) => a.sortOrder - b.sortOrder);

          return (
            <section key={sec.id} className="space-y-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="font-display text-lg font-bold tracking-tight text-stone-900 sm:text-xl">
                  {pickLang(sec.title, sec.titleBn, tr.serviceHubHeading)}
                </h2>
              </div>

              {/* Dual Service Separation: A. Shopping & B. Ride & Transport */}
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                {/* A. SHOPPING CARD */}
                <div className="flex flex-col justify-between rounded-3xl border border-stone-200/90 bg-white p-5 shadow-[0_2px_10px_rgba(17,28,22,0.04)] lg:col-span-5">
                  <div>
                    <div className="flex items-center gap-3">
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#eef6f1] text-[#14532d]">
                        <ShoppingBag className="h-5 w-5" />
                      </div>
                      <div className="min-w-0">
                        <h3 className="font-display text-base font-bold text-stone-900">
                          {tr.serviceShoppingHeading}
                        </h3>
                        <p className="text-xs text-stone-500">
                          {allNearby.length} {tr.shopCatalogLabel}
                        </p>
                      </div>
                    </div>
                    <p className="mt-3 text-xs leading-relaxed text-stone-600 sm:text-sm">
                      {tr.serviceShoppingSub}
                    </p>
                  </div>

                  <div className="mt-4 flex flex-wrap gap-2">
                    <a
                      href="#nearby-shops"
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#14532d] px-4 text-xs font-bold text-white hover:bg-[#0f4022]"
                    >
                      <span>{tr.heroExploreBtn}</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </a>
                    <button
                      type="button"
                      onClick={onOpenCategoriesPage}
                      className="min-h-[38px] rounded-xl border border-stone-200 bg-[#f5f8f6] px-3.5 text-xs font-bold text-stone-800 hover:bg-[#eef6f1]"
                    >
                      {tr.navCategories}
                    </button>
                    {onOpenOrders && (
                      <button
                        type="button"
                        onClick={onOpenOrders}
                        className="min-h-[38px] rounded-xl border border-stone-200 bg-white px-3.5 text-xs font-bold text-stone-700 hover:bg-stone-50"
                      >
                        {tr.navOrders}
                      </button>
                    )}
                  </div>
                </div>

                {/* B. RIDE & TRANSPORT CARD */}
                <div className="flex flex-col justify-between rounded-3xl border border-[#14532d]/20 bg-gradient-to-br from-[#eef6f1] via-white to-[#f6faf7] p-5 shadow-[0_2px_10px_rgba(20,83,45,0.06)] lg:col-span-7">
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-3">
                        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#14532d] text-white">
                          <Car className="h-5 w-5" />
                        </div>
                        <div>
                          <h3 className="font-display text-base font-bold text-stone-900">
                            {tr.serviceTransportHeading}
                          </h3>
                          <p className="text-xs font-semibold text-[#14532d]">
                            {tSettings.serviceEnabled
                              ? `${availableVehicles.length} ${lang === 'bn' ? 'অনলাইন গাড়ি' : 'vehicles online now'}`
                              : lang === 'bn'
                                ? 'সাময়িকভাবে বন্ধ'
                                : 'Currently paused'}
                          </p>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {onOpenRides && (
                          <button
                            type="button"
                            onClick={() => onOpenRides(undefined, 'history')}
                            className="min-h-[34px] rounded-lg border border-stone-200 bg-white px-3 text-xs font-bold text-stone-700 hover:bg-stone-50"
                          >
                            {tr.myRidesTab}
                          </button>
                        )}
                        {onOpenDriverPortal && (
                          <button
                            type="button"
                            onClick={onOpenDriverPortal}
                            className="min-h-[34px] rounded-lg border border-[#14532d]/30 bg-white px-3 text-xs font-bold text-[#14532d] hover:bg-[#eef6f1]"
                          >
                            {tr.navDriver}
                          </button>
                        )}
                      </div>
                    </div>
                    <p className="mt-3 text-xs leading-relaxed text-stone-600 sm:text-sm">
                      {tr.serviceTransportSub}
                    </p>
                  </div>

                  {tSettings.serviceEnabled && activeCats.length > 0 && (
                    <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                      {activeCats.map((cat) => {
                        const onlineCount = availableVehicles.filter(
                          (v) => v.vehicleType === cat.id
                        ).length;
                        const catTitle =
                          lang === 'bn' && cat.labelBn ? cat.labelBn : cat.name;
                        return (
                          <button
                            key={cat.id}
                            type="button"
                            onClick={() => onOpenRides?.(cat.id, 'book')}
                            className="group flex flex-col overflow-hidden rounded-2xl border border-stone-200/90 bg-white text-left transition-all hover:-translate-y-0.5 hover:border-[#14532d]"
                          >
                            <div className="relative aspect-[16/10] w-full overflow-hidden bg-[#eef6f1]">
                              <img
                                src={cat.imageUrl}
                                alt={catTitle}
                                referrerPolicy="no-referrer"
                                onError={(e) => {
                                  const fallback = DEFAULT_VEHICLE_CATEGORIES.find(
                                    (d) => d.id === cat.id
                                  )?.imageUrl;
                                  if (
                                    fallback &&
                                    (e.currentTarget as HTMLImageElement).src !== fallback
                                  ) {
                                    (e.currentTarget as HTMLImageElement).src = fallback;
                                  }
                                }}
                                className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                              />
                              {onlineCount > 0 && (
                                <span className="absolute right-1.5 top-1.5 rounded-md bg-[#14532d] px-1.5 py-0.5 font-mono-nums text-[9px] font-bold text-white shadow-xs">
                                  {onlineCount} live
                                </span>
                              )}
                            </div>
                            <div className="flex flex-1 flex-col justify-between p-2.5">
                              <div>
                                <p className="truncate font-display text-xs font-bold text-stone-900">
                                  {catTitle}
                                </p>
                                <p className="mt-0.5 font-mono-nums text-[10px] font-semibold text-[#14532d]">
                                  ₹{cat.baseFare} + ₹{cat.perKmRate}/km
                                </p>
                              </div>
                              <span className="mt-2 inline-flex items-center gap-1 text-[11px] font-extrabold text-[#14532d]">
                                <span>{tr.bookRideBtn}</span>
                                <ArrowRight className="h-3 w-3" />
                              </span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </section>
          );
        }

        default:
          return null;
      }
    }

    // Future / Dynamic Custom Sections (Extensible Section Architecture)
    const secTitle = pickLang(sec.title, sec.titleBn, sec.label);
    const secSub = pickLang(sec.subtitle, sec.subtitleBn);
    const secBadge = pickLang(sec.badgeText, sec.badgeTextBn);
    const secCta = pickLang(sec.ctaLabel, sec.ctaLabelBn);

    if (sec.type === 'shop_spotlight') {
      const ids = sec.selectedShopIds || [];
      const spotlightShops = ids
        .map((id) => nearbyById.get(id))
        .filter((s): s is Shop => Boolean(s));
      if (spotlightShops.length === 0) return null;
      return (
        <section key={sec.id} className="space-y-4">
          <div className="flex items-baseline justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-bold tracking-tight text-stone-900 sm:text-xl">
                {secTitle}
              </h2>
              {secSub && (
                <p className="mt-0.5 text-xs text-stone-500">{secSub}</p>
              )}
            </div>
            {secBadge && (
              <span className="text-xs font-semibold text-[#15803d]">
                {secBadge}
              </span>
            )}
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {spotlightShops.map((shop) => (
              <ShopCard
                key={`${sec.id}-${shop.id}`}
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
      );
    }

    if (sec.type === 'product_collection') {
      const keys = sec.selectedProductKeys || [];
      const items = keys
        .map((k) => productByKey.get(k))
        .filter((p): p is ProductItem => Boolean(p && p.inStock !== false));
      if (items.length === 0) return null;
      return (
        <section key={sec.id} className="space-y-4">
          <div className="flex items-baseline justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-bold tracking-tight text-stone-900 sm:text-xl">
                {secTitle}
              </h2>
              {secSub && (
                <p className="mt-0.5 text-xs text-stone-500">{secSub}</p>
              )}
            </div>
            {secBadge && (
              <span className="text-xs font-semibold text-[#15803d]">
                {secBadge}
              </span>
            )}
          </div>
          {renderProductGrid(items, sec.id)}
        </section>
      );
    }

    if (sec.type === 'feature_grid') {
      const blocks = sec.customBlocks || [];
      if (!secTitle && blocks.length === 0) return null;
      return (
        <section key={sec.id} className="space-y-4">
          {secTitle && (
            <div>
              <h2 className="font-display text-lg font-bold tracking-tight text-stone-900 sm:text-xl">
                {secTitle}
              </h2>
              {secSub && (
                <p className="mt-0.5 text-xs text-stone-500">{secSub}</p>
              )}
            </div>
          )}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {blocks.map((blk) => (
              <div
                key={blk.id}
                className="rounded-2xl border border-stone-200 bg-white p-4 shadow-2xs"
              >
                {pickLang(blk.badge, blk.badgeBn) && (
                  <span className="inline-block rounded-md bg-[#eef6f1] px-2 py-0.5 text-[10px] font-bold text-[#14532d]">
                    {pickLang(blk.badge, blk.badgeBn)}
                  </span>
                )}
                <h3 className="font-display mt-1.5 text-sm font-bold text-stone-900">
                  {pickLang(blk.title, blk.titleBn)}
                </h3>
                {pickLang(blk.description, blk.descriptionBn) && (
                  <p className="mt-1 text-xs leading-relaxed text-stone-600">
                    {pickLang(blk.description, blk.descriptionBn)}
                  </p>
                )}
              </div>
            ))}
          </div>
        </section>
      );
    }

    // Default custom promo_card / announcement_block
    return (
      <section
        key={sec.id}
        className="overflow-hidden rounded-3xl border border-stone-200/90 bg-white shadow-[0_3px_14px_rgba(17,28,22,0.05)]"
      >
        <div className="grid grid-cols-1 items-stretch md:grid-cols-12">
          {sec.imageUrl && (
            <div className="relative aspect-[16/9] w-full overflow-hidden bg-[#eef6f1] md:order-2 md:col-span-5 md:aspect-auto">
              <img
                src={sec.imageUrl}
                alt={secTitle}
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
            </div>
          )}
          <div
            className={`flex flex-col justify-center bg-[#f8fbf9] p-5 sm:p-6 md:order-1 ${
              sec.imageUrl ? 'md:col-span-7' : 'md:col-span-12'
            }`}
          >
            {secBadge && (
              <span className="inline-flex w-fit items-center gap-1 rounded-lg bg-[#14532d] px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-white">
                {secBadge}
              </span>
            )}
            <h2 className="font-display mt-2 text-lg font-bold text-stone-900 sm:text-xl">
              {secTitle}
            </h2>
            {secSub && (
              <p className="mt-1.5 text-xs leading-relaxed text-stone-600 sm:text-sm">
                {secSub}
              </p>
            )}
            {secCta && (
              <div className="mt-4">
                <button
                  type="button"
                  onClick={() => triggerCta(sec.ctaTarget, sec.ctaShopId)}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#14532d] px-4 text-xs font-bold text-white hover:bg-[#0f4022]"
                >
                  <span>{secCta}</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>
        </div>
      </section>
    );
  }

  const orderedSections = useMemo(
    () => [...(cfg.sections || [])].sort((a, b) => a.order - b.order),
    [cfg.sections]
  );

  // Track where to insert empty-state notice if no nearby shops exist
  const firstShopSectionIdx = orderedSections.findIndex(
    (s) =>
      s.enabled &&
      s.visible &&
      (s.builtinKey === 'featured_shops' || s.builtinKey === 'nearby_shops')
  );

  return (
    <div className="space-y-5 sm:space-y-7">
      {/* Compact Top Area Selector Bar */}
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
          {allNearby.length} {tr.shopCatalogLabel}
        </span>
      </div>

      {q ? (
        <>
          {renderLocationSearchSection()}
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
                      displayDistanceMeters={shopDistanceMap.get(shop.id)}
                      reviews={reviews}
                      offers={offers}
                      favorites={favorites}
                      onToggleFavorite={onToggleFavorite}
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
        </>
      ) : (
        <>
          {orderedSections.map((sec, idx) => {
            const node = renderSection(sec);
            const showEmptyHere =
              allNearby.length === 0 &&
              ((firstShopSectionIdx >= 0 && idx === firstShopSectionIdx) ||
                (firstShopSectionIdx < 0 && idx === orderedSections.length - 1));
            return (
              <div key={`wrap-${sec.id}`} className={node || showEmptyHere ? 'contents' : 'hidden'}>
                {node}
                {showEmptyHere && renderEmptyShopNotice()}
              </div>
            );
          })}
        </>
      )}
    </div>
  );
}
