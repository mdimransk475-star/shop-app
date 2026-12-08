import { Category, Shop } from '../types/parchi';

// Strict 1 km radius filter (distanceMeters <= 1000)
export const MAX_RADIUS_METERS = 1000;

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
  UNLOCKED_SHOPS: 'vp_unlocked_shops_session',
};

export const CATEGORIES: Category[] = ['All', 'Kirana', 'Vegetables', 'Dairy', 'Medicine'];
