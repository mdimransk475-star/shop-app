import { CATEGORIES, HERO_BANNER_IMAGE, SHOP_CATEGORY_IMAGES } from '../config/appConfig';
import {
  HomepageAnnouncement,
  HomepageBanner,
  HomepageCategorySetting,
  HomepageConfig,
  HomepageSectionConfig,
  MarketplaceCategory,
  ShopCategory,
} from '../types/parchi';

export const DEFAULT_HOMEPAGE_SECTIONS: HomepageSectionConfig[] = [
  {
    id: 'sec-location-search',
    type: 'builtin',
    builtinKey: 'location_search',
    label: 'Location Selector & Search Bar',
    enabled: true,
    visible: true,
    order: 1,
  },
  {
    id: 'sec-announcements',
    type: 'builtin',
    builtinKey: 'announcements',
    label: 'Scheduled Announcements',
    enabled: true,
    visible: true,
    order: 2,
  },
  {
    id: 'sec-hero-banner',
    type: 'builtin',
    builtinKey: 'hero_banner',
    label: 'Main Hero Promotional Banner',
    enabled: true,
    visible: true,
    order: 3,
  },
  {
    id: 'sec-promo-banners',
    type: 'builtin',
    builtinKey: 'promo_banners',
    label: 'Extra Promotional Banners',
    enabled: true,
    visible: true,
    order: 4,
  },
  {
    id: 'sec-order-mode',
    type: 'builtin',
    builtinKey: 'order_mode',
    label: 'Delivery / Direct Shop Mode',
    enabled: true,
    visible: true,
    order: 5,
  },
  {
    id: 'sec-categories',
    type: 'builtin',
    builtinKey: 'categories',
    label: 'Popular Categories Strip',
    enabled: true,
    visible: true,
    order: 6,
  },
  {
    id: 'sec-featured-shops',
    type: 'builtin',
    builtinKey: 'featured_shops',
    label: 'Featured Local Shops',
    enabled: true,
    visible: true,
    order: 7,
    maxItems: 4,
  },
  {
    id: 'sec-nearby-shops',
    type: 'builtin',
    builtinKey: 'nearby_shops',
    label: 'Nearby Shops Grid',
    enabled: true,
    visible: true,
    order: 8,
  },
  {
    id: 'sec-recommended-products',
    type: 'builtin',
    builtinKey: 'recommended_products',
    label: 'Featured & Recommended Products',
    enabled: true,
    visible: true,
    order: 9,
    maxItems: 8,
  },
  {
    id: 'sec-special-offers',
    type: 'builtin',
    builtinKey: 'special_offers',
    label: 'Homepage Offers & Deals',
    enabled: true,
    visible: true,
    order: 10,
    maxItems: 4,
  },
  {
    id: 'sec-transport-hub',
    type: 'builtin',
    builtinKey: 'transport_hub',
    label: 'A. Shopping & B. Ride & Transport Hub',
    enabled: true,
    visible: true,
    order: 4,
  },
];

export function createDefaultPopularCategories(): HomepageCategorySetting[] {
  return CATEGORIES.map((cat, idx) => ({
    id: `cat-${cat.toLowerCase()}`,
    categoryKey: cat,
    imageUrl: cat === 'All' ? '' : SHOP_CATEGORY_IMAGES[cat as ShopCategory],
    enabled: true,
    popular: true,
    order: idx + 1,
  }));
}

export function createDefaultHomepageConfig(
  id: 'homepage_published' | 'homepage_draft' = 'homepage_published'
): HomepageConfig {
  return {
    id,
    version: 1,
    hero: {
      kicker: '',
      kickerBn: '',
      title: '',
      titleBn: '',
      subtitle: '',
      subtitleBn: '',
      imageUrl: HERO_BANNER_IMAGE,
      imageStoragePath: '',
      primaryCtaLabel: '',
      primaryCtaLabelBn: '',
      secondaryCtaLabel: '',
      secondaryCtaLabelBn: '',
      showShopkeeperCta: true,
    },
    features: {
      showLocationSelector: true,
      showRadiusSelector: true,
      showGlobalSearch: true,
      showAnnouncements: true,
      showHeroBanner: true,
      showHeroShopkeeperCta: true,
      showTransportHub: true,
      showPromoBanners: true,
      showOrderModeSelector: true,
      showCategoryStrip: true,
      showFeaturedShops: true,
      showNearbyShops: true,
      showRecommendedProducts: true,
      showSpecialOffers: true,
      customFeatures: {},
    },
    sections: DEFAULT_HOMEPAGE_SECTIONS.map((s) => ({ ...s })),
    banners: [],
    announcements: [],
    popularCategories: createDefaultPopularCategories(),
    featuredShopIds: [],
    shopVisibilityMode: 'all',
    visibleShopIds: [],
    hiddenShopIds: [],
    pinnedShopIds: [],
    featuredProductKeys: [],
    offerProductKeys: [],
    offerBannerText: '',
    offerBannerTextBn: '',
  };
}

/**
 * Ensures any partial Firestore config merges safely with defaults and preserves
 * future built-in sections added in subsequent app releases.
 */
export function normalizeHomepageConfig(
  raw: Partial<HomepageConfig> | null | undefined,
  id: 'homepage_published' | 'homepage_draft' = 'homepage_published'
): HomepageConfig {
  const base = createDefaultHomepageConfig(id);
  if (!raw) return base;

  const rawSections = Array.isArray(raw.sections) ? raw.sections : [];
  const mergedSections: HomepageSectionConfig[] = [];
  const seenIds = new Set<string>();

  for (const s of rawSections) {
    if (!s || !s.id) continue;
    seenIds.add(s.id);
    const defaultMatch = DEFAULT_HOMEPAGE_SECTIONS.find(
      (d) =>
        d.id === s.id || (s.builtinKey && d.builtinKey === s.builtinKey)
    );
    mergedSections.push({
      ...(defaultMatch || {}),
      ...s,
      enabled: s.enabled !== false,
      visible: s.visible !== false,
      order: typeof s.order === 'number' ? s.order : mergedSections.length + 1,
    });
  }

  for (const def of DEFAULT_HOMEPAGE_SECTIONS) {
    const exists = mergedSections.some(
      (s) => s.id === def.id || (def.builtinKey && s.builtinKey === def.builtinKey)
    );
    if (!exists && !seenIds.has(def.id)) {
      mergedSections.push({
        ...def,
        order: mergedSections.length + 1,
      });
    }
  }

  mergedSections.sort((a, b) => a.order - b.order);

  const rawCategories = Array.isArray(raw.popularCategories)
    ? raw.popularCategories
    : [];
  const defaultCats = createDefaultPopularCategories();
  const mergedCats: HomepageCategorySetting[] =
    rawCategories.length > 0
      ? rawCategories
          .filter((c) => c && c.categoryKey)
          .map((c, idx) => ({
            id: c.id || `cat-${c.categoryKey.toLowerCase()}`,
            categoryKey: c.categoryKey,
            label: c.label || '',
            labelBn: c.labelBn || '',
            imageUrl:
              c.imageUrl ??
              defaultCats.find((d) => d.categoryKey === c.categoryKey)?.imageUrl ??
              '',
            enabled: c.enabled !== false,
            popular: c.popular !== false,
            order: typeof c.order === 'number' ? c.order : idx + 1,
          }))
      : defaultCats;

  mergedCats.sort((a, b) => a.order - b.order);

  return {
    id,
    version: typeof raw.version === 'number' ? raw.version : 1,
    hero: {
      ...base.hero,
      ...(raw.hero || {}),
      showShopkeeperCta:
        raw.hero?.showShopkeeperCta !== false &&
        raw.features?.showHeroShopkeeperCta !== false,
    },
    features: {
      ...base.features,
      ...(raw.features || {}),
      customFeatures: {
        ...(raw.features?.customFeatures || {}),
      },
    },
    sections: mergedSections,
    banners: Array.isArray(raw.banners)
      ? raw.banners
          .filter((b) => b && b.id)
          .map((b, idx) => ({
            ...b,
            enabled: b.enabled !== false,
            order: typeof b.order === 'number' ? b.order : idx + 1,
          }))
          .sort((a, b) => a.order - b.order)
      : [],
    announcements: Array.isArray(raw.announcements)
      ? raw.announcements
          .filter((a) => a && a.id)
          .map((a) => ({
            ...a,
            tone:
              a.tone === 'amber' || a.tone === 'emerald' ? a.tone : 'green',
            enabled: a.enabled !== false,
          }))
      : [],
    popularCategories: mergedCats,
    featuredShopIds: Array.isArray(raw.featuredShopIds)
      ? raw.featuredShopIds.filter(Boolean)
      : [],
    shopVisibilityMode:
      raw.shopVisibilityMode === 'curated' ? 'curated' : 'all',
    visibleShopIds: Array.isArray(raw.visibleShopIds)
      ? raw.visibleShopIds.filter(Boolean)
      : [],
    hiddenShopIds: Array.isArray(raw.hiddenShopIds)
      ? raw.hiddenShopIds.filter(Boolean)
      : [],
    pinnedShopIds: Array.isArray(raw.pinnedShopIds)
      ? raw.pinnedShopIds.filter(Boolean)
      : [],
    featuredProductKeys: Array.isArray(raw.featuredProductKeys)
      ? raw.featuredProductKeys.filter(Boolean)
      : [],
    offerProductKeys: Array.isArray(raw.offerProductKeys)
      ? raw.offerProductKeys.filter(Boolean)
      : [],
    offerBannerText: String(raw.offerBannerText || ''),
    offerBannerTextBn: String(raw.offerBannerTextBn || ''),
    updatedAt: raw.updatedAt,
    publishedAt: raw.publishedAt,
    updatedByUid: raw.updatedByUid,
    updatedByEmail: raw.updatedByEmail,
  };
}

export function isItemWithinSchedule(
  item: Pick<HomepageAnnouncement | HomepageBanner, 'enabled' | 'startsAt' | 'endsAt'>,
  nowMs = Date.now()
): boolean {
  if (!item.enabled) return false;
  if (item.startsAt) {
    const startMs = Date.parse(item.startsAt);
    if (Number.isFinite(startMs) && nowMs < startMs) return false;
  }
  if (item.endsAt) {
    const endMs = Date.parse(item.endsAt);
    if (Number.isFinite(endMs) && nowMs > endMs) return false;
  }
  return true;
}

export function getScheduleStatus(
  item: Pick<HomepageAnnouncement | HomepageBanner, 'enabled' | 'startsAt' | 'endsAt'>,
  nowMs = Date.now()
): 'disabled' | 'scheduled' | 'expired' | 'active' {
  if (!item.enabled) return 'disabled';
  if (item.startsAt) {
    const startMs = Date.parse(item.startsAt);
    if (Number.isFinite(startMs) && nowMs < startMs) return 'scheduled';
  }
  if (item.endsAt) {
    const endMs = Date.parse(item.endsAt);
    if (Number.isFinite(endMs) && nowMs > endMs) return 'expired';
  }
  return 'active';
}

export function mergeCustomCategoriesIntoSettings(
  current: HomepageCategorySetting[],
  customCategories: MarketplaceCategory[]
): HomepageCategorySetting[] {
  const existingKeys = new Set(current.map((c) => c.categoryKey));
  const merged = [...current];
  for (const mc of customCategories) {
    if (!existingKeys.has(mc.name)) {
      merged.push({
        id: `cat-${mc.id}`,
        categoryKey: mc.name,
        label: mc.name,
        labelBn: mc.labelBn || '',
        imageUrl: '',
        enabled: true,
        popular: false,
        order: merged.length + 1,
      });
    }
  }
  return merged.sort((a, b) => a.order - b.order);
}
