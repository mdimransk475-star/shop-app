import { Category, OrderStatus, Shop, ShopCategory } from '../types/parchi';

// Default 1 km radius filter (distanceMeters <= 1000)
export const MAX_RADIUS_METERS = 1000;

// Maximum images allowed per product
export const MAX_PRODUCT_IMAGES = 8;

// No pre-filled/hardcoded demo shops — village shopkeepers self-onboard via Shopkeeper Mode -> Add My Shop
export const DEFAULT_SHOPS: Shop[] = [];

export const EMAILJS_CONFIG = {
  publicKey: 'YOUR_EMAILJS_PUBLIC_KEY',
  serviceId: 'YOUR_SERVICE_ID',
  templateId: 'YOUR_TEMPLATE_ID',
};

export const STORAGE_KEYS = {
  SHOPS: 'village_parchi_shops_v3',
  ORDERS: 'village_parchi_orders_v1',
  LANG: 'vp_lang_v1',
  CUST_NAME: 'vp_cust_name',
  CUST_PHONE: 'vp_cust_phone',
  CUST_LANDMARK: 'vp_cust_landmark',
  CUST_EMAIL: 'vp_cust_email',
  VILLAGE_LOCATION: 'vp_village_location_v1',
  RADIUS_METERS: 'vp_radius_meters_v1',
  ORDER_MODE: 'vp_order_mode_v1',
  UNLOCKED_SHOPS: 'vp_unlocked_shops_session',
};

export const CATEGORIES: Category[] = [
  'All',
  'Kirana',
  'Vegetables',
  'Dairy',
  'Medicine',
];

export const ORDER_STATUS_FLOW: OrderStatus[] = [
  'placed',
  'confirmed',
  'preparing',
  'out_for_delivery',
  'delivered',
  'cancelled',
];

export const HERO_BANNER_IMAGE =
  '/src/assets/images/promo_grocery_basket_1796794262374.jpg';

export const SHOP_CATEGORY_IMAGES: Record<ShopCategory, string> = {
  Kirana: '/src/assets/images/shop_kirana_store_1796794263374.jpg',
  Vegetables: '/src/assets/images/shop_vegetables_market_1796794264792.jpg',
  Dairy: '/src/assets/images/shop_dairy_fresh_1796794263948.jpg',
  Medicine: '/src/assets/images/shop_medicine_care_1796794265144.jpg',
};
