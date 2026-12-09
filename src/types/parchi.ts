export type Language = 'en' | 'bn';

export type Screen =
  | 'home'
  | 'categories'
  | 'shop'
  | 'checkout'
  | 'shopkeeper'
  | 'orders'
  | 'profile'
  | 'admin';

export type OrderMode = 'delivery' | 'pickup';

export type RadiusMetersOption = 500 | 1000 | 2000;

export type Category =
  | 'All'
  | 'Kirana'
  | 'Vegetables'
  | 'Dairy'
  | 'Medicine';

export type ShopCategory = Exclude<Category, 'All'>;

export type ShopApprovalStatus = 'approved' | 'pending' | 'rejected';

export type OrderStatus =
  | 'placed'
  | 'confirmed'
  | 'preparing'
  | 'out_for_delivery'
  | 'delivered'
  | 'cancelled';

export type UserRole = 'customer' | 'shopkeeper' | 'admin';

export interface ProductImage {
  id: string;
  url: string;
  storagePath?: string;
  isPrimary?: boolean;
  name?: string;
  sizeBytes?: number;
  contentType?: string;
  uploadedAt?: string;
}

export interface ProductItem {
  id: string;
  shopId?: string;
  ownerUid?: string;
  name: string;
  unit: string;
  price: number;
  mrp?: number;
  brand?: string;
  description?: string;
  category?: string;
  /** Legacy & primary image URL kept synced for full backward compatibility */
  imageUrl?: string;
  primaryImageUrl?: string;
  images?: ProductImage[];
  isPopular?: boolean;
  isSpecialOffer?: boolean;
  offerLabel?: string;
  inStock: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface Shop {
  id: string;
  name: string;
  category: ShopCategory;
  distanceMeters: number;
  landmark?: string;
  deliveryInfo?: string;
  whatsapp: string;
  email?: string;
  pin?: string;
  ownerUid?: string;
  itemCount?: number;
  isOpen?: boolean;
  isFeatured?: boolean;
  approvalStatus?: ShopApprovalStatus;
  description?: string;
  bannerUrl?: string;
  photoUrl?: string;
  photoStoragePath?: string;
  source?: 'firestore' | 'local';
  items: ProductItem[];
}

export interface CartLine extends ProductItem {
  qty: number;
  subtotal: number;
}

export interface CustomerDetails {
  name: string;
  phone: string;
  landmark: string;
  custEmail: string;
  shopEmail: string;
}

export interface OrderLineItem {
  name: string;
  unit: string;
  price: number;
  qty: number;
  subtotal: number;
}

export type OrderChannel = 'whatsapp' | 'copy' | 'email';

export interface OrderRecord {
  orderId: string;
  timestamp: string;
  channel: OrderChannel;
  shopId: string;
  shopName: string;
  shopOwnerUid?: string;
  customerUid?: string;
  customerName: string;
  customerPhone: string;
  customerLandmark: string;
  customerEmail: string;
  items: OrderLineItem[];
  customParchi: string;
  total: number;
  totalDisplay: string;
  fullSlip: string;
  status?: OrderStatus;
  statusUpdatedAt?: string;
  syncedToFirestore?: boolean;
}

export interface AppUserProfile {
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
  role: UserRole;
  isAdmin?: boolean;
  isBlocked?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface MarketplaceCategory {
  id: string;
  name: string;
  labelBn?: string;
  isDefault?: boolean;
}

export type BuiltinHomepageSectionKey =
  | 'location_search'
  | 'announcements'
  | 'hero_banner'
  | 'promo_banners'
  | 'order_mode'
  | 'categories'
  | 'featured_shops'
  | 'nearby_shops'
  | 'recommended_products'
  | 'special_offers';

export type HomepageSectionType =
  | 'builtin'
  | 'promo_card'
  | 'shop_spotlight'
  | 'product_collection'
  | 'announcement_block'
  | 'feature_grid';

export type HomepageCtaTarget =
  | 'shops'
  | 'categories'
  | 'orders'
  | 'shopkeeper'
  | 'offers'
  | 'custom_shop';

export interface HomepageCustomBlockItem {
  id: string;
  title: string;
  titleBn?: string;
  description?: string;
  descriptionBn?: string;
  badge?: string;
  badgeBn?: string;
}

export interface HomepageSectionConfig {
  id: string;
  type: HomepageSectionType;
  builtinKey?: BuiltinHomepageSectionKey;
  label: string;
  enabled: boolean;
  visible: boolean;
  order: number;
  title?: string;
  titleBn?: string;
  subtitle?: string;
  subtitleBn?: string;
  badgeText?: string;
  badgeTextBn?: string;
  imageUrl?: string;
  imageStoragePath?: string;
  ctaLabel?: string;
  ctaLabelBn?: string;
  ctaTarget?: HomepageCtaTarget;
  ctaShopId?: string;
  maxItems?: number;
  selectedShopIds?: string[];
  selectedProductKeys?: string[];
  customBlocks?: HomepageCustomBlockItem[];
  featureFlags?: Record<string, boolean>;
}

export interface HomepageBanner {
  id: string;
  title: string;
  titleBn?: string;
  subtitle?: string;
  subtitleBn?: string;
  badge?: string;
  badgeBn?: string;
  imageUrl: string;
  imageStoragePath?: string;
  ctaLabel?: string;
  ctaLabelBn?: string;
  ctaTarget?: HomepageCtaTarget;
  ctaShopId?: string;
  enabled: boolean;
  order: number;
  startsAt?: string;
  endsAt?: string;
}

export interface HomepageAnnouncement {
  id: string;
  title: string;
  titleBn?: string;
  message: string;
  messageBn?: string;
  badge?: string;
  badgeBn?: string;
  tone: 'green' | 'amber' | 'emerald';
  enabled: boolean;
  startsAt?: string;
  endsAt?: string;
  ctaLabel?: string;
  ctaLabelBn?: string;
  ctaTarget?: HomepageCtaTarget;
  ctaShopId?: string;
}

export interface HomepageCategorySetting {
  id: string;
  categoryKey: string;
  label?: string;
  labelBn?: string;
  imageUrl?: string;
  enabled: boolean;
  popular: boolean;
  order: number;
}

export interface HomepageHeroConfig {
  kicker?: string;
  kickerBn?: string;
  title?: string;
  titleBn?: string;
  subtitle?: string;
  subtitleBn?: string;
  imageUrl?: string;
  imageStoragePath?: string;
  primaryCtaLabel?: string;
  primaryCtaLabelBn?: string;
  secondaryCtaLabel?: string;
  secondaryCtaLabelBn?: string;
  showShopkeeperCta: boolean;
}

export interface HomepageFeatureFlags {
  showLocationSelector: boolean;
  showRadiusSelector: boolean;
  showGlobalSearch: boolean;
  showAnnouncements: boolean;
  showHeroBanner: boolean;
  showHeroShopkeeperCta: boolean;
  showPromoBanners: boolean;
  showOrderModeSelector: boolean;
  showCategoryStrip: boolean;
  showFeaturedShops: boolean;
  showNearbyShops: boolean;
  showRecommendedProducts: boolean;
  showSpecialOffers: boolean;
  customFeatures: Record<string, boolean>;
}

export interface HomepageConfig {
  id: 'homepage_published' | 'homepage_draft';
  version: number;
  hero: HomepageHeroConfig;
  features: HomepageFeatureFlags;
  sections: HomepageSectionConfig[];
  banners: HomepageBanner[];
  announcements: HomepageAnnouncement[];
  popularCategories: HomepageCategorySetting[];
  featuredShopIds: string[];
  shopVisibilityMode: 'all' | 'curated';
  visibleShopIds: string[];
  hiddenShopIds: string[];
  pinnedShopIds: string[];
  featuredProductKeys: string[];
  offerProductKeys: string[];
  offerBannerText?: string;
  offerBannerTextBn?: string;
  updatedAt?: string;
  publishedAt?: string;
  updatedByUid?: string;
  updatedByEmail?: string;
}

