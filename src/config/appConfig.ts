import {
  Category,
  OrderStatus,
  RideBookingStatus,
  ServiceArea,
  ServiceDistrict,
  Shop,
  ShopCategory,
  TransportSettings,
  UserSelectedLocation,
  VehicleCategory,
} from '../types/parchi';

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
  SELECTED_LOCATION: 'vp_selected_location_v1',
  RADIUS_METERS: 'vp_radius_meters_v1',
  ORDER_MODE: 'vp_order_mode_v1',
  UNLOCKED_SHOPS: 'vp_unlocked_shops_session',
  AUTO_LOC_ATTEMPTED: 'vp_auto_loc_attempted_v1',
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

// ===== MULTI-DISTRICT SERVICE AREAS (Initial Catalog, Extensible via Admin Dashboard) =====

export const DEFAULT_DISTRICTS: ServiceDistrict[] = [
  {
    id: 'murshidabad',
    name: 'Murshidabad',
    nameBn: 'মুর্শিদাবাদ',
    state: 'West Bengal',
    enabled: true,
    sortOrder: 1,
  },
  {
    id: 'birbhum',
    name: 'Birbhum',
    nameBn: 'বীরভূম',
    state: 'West Bengal',
    enabled: true,
    sortOrder: 2,
  },
  {
    id: 'purba-bardhaman',
    name: 'Purba Bardhaman',
    nameBn: 'পূর্ব বর্ধমান',
    state: 'West Bengal',
    enabled: true,
    sortOrder: 3,
  },
  {
    id: 'nadia',
    name: 'Nadia',
    nameBn: 'নদীয়া',
    state: 'West Bengal',
    enabled: true,
    sortOrder: 4,
  },
];

export const DEFAULT_AREAS: ServiceArea[] = [
  // Murshidabad
  { id: 'berhampore', districtId: 'murshidabad', districtName: 'Murshidabad', blockName: 'Berhampore Sadar', areaType: 'town', name: 'Berhampore', nameBn: 'বহরমপুর', pincode: '742101', enabled: true, sortOrder: 1 },
  { id: 'lalbagh', districtId: 'murshidabad', districtName: 'Murshidabad', blockName: 'Murshidabad-Jiaganj', areaType: 'town', name: 'Lalbagh', nameBn: 'লালবাগ', pincode: '742149', enabled: true, sortOrder: 2 },
  { id: 'kandi', districtId: 'murshidabad', districtName: 'Murshidabad', blockName: 'Kandi', areaType: 'town', name: 'Kandi', nameBn: 'কান্দি', pincode: '742137', enabled: true, sortOrder: 3 },
  { id: 'beldanga', districtId: 'murshidabad', districtName: 'Murshidabad', blockName: 'Beldanga-I', areaType: 'town', name: 'Beldanga', nameBn: 'বেলডাঙ্গা', pincode: '742133', enabled: true, sortOrder: 4 },
  { id: 'jiaganj', districtId: 'murshidabad', districtName: 'Murshidabad', blockName: 'Murshidabad-Jiaganj', areaType: 'town', name: 'Jiaganj', nameBn: 'জিয়াগঞ্জ', pincode: '742123', enabled: true, sortOrder: 5 },
  { id: 'jangipur', districtId: 'murshidabad', districtName: 'Murshidabad', blockName: 'Raghunathganj-I', areaType: 'town', name: 'Jangipur', nameBn: 'জঙ্গিপুর', pincode: '742213', enabled: true, sortOrder: 6 },
  { id: 'domkal', districtId: 'murshidabad', districtName: 'Murshidabad', blockName: 'Domkal', areaType: 'town', name: 'Domkal', nameBn: 'ডোমকল', pincode: '742303', enabled: true, sortOrder: 7 },
  { id: 'nonanaga', districtId: 'murshidabad', districtName: 'Murshidabad', blockName: 'Kandi / Khargram', areaType: 'village', name: 'Nonanaga', nameBn: 'নোনাগা', pincode: '742137', enabled: true, sortOrder: 8 },
  { id: 'dhani', districtId: 'murshidabad', districtName: 'Murshidabad', blockName: 'Khargram / Kandi', areaType: 'village', name: 'Dhani', nameBn: 'ধানি', pincode: '742147', enabled: true, sortOrder: 9 },
  { id: 'panj', districtId: 'murshidabad', districtName: 'Murshidabad', blockName: 'Murshidabad Rural', areaType: 'village', name: 'Panj', nameBn: 'পাঞ্জ', pincode: '742147', enabled: true, sortOrder: 10 },
  { id: 'chandpara', districtId: 'murshidabad', districtName: 'Murshidabad', blockName: 'Kandi / Nabagram', areaType: 'village', name: 'Chandpara', nameBn: 'চাঁদপাড়া', pincode: '742184', enabled: true, sortOrder: 11 },
  // Birbhum
  { id: 'bolpur', districtId: 'birbhum', districtName: 'Birbhum', blockName: 'Bolpur-Sriniketan', areaType: 'town', name: 'Bolpur / Santiniketan', nameBn: 'বোলপুর / শান্তিনিকেতন', pincode: '731204', enabled: true, sortOrder: 1 },
  { id: 'suri', districtId: 'birbhum', districtName: 'Birbhum', blockName: 'Suri-I', areaType: 'town', name: 'Suri', nameBn: 'সিউড়ি', pincode: '731101', enabled: true, sortOrder: 2 },
  { id: 'rampurhat', districtId: 'birbhum', districtName: 'Birbhum', blockName: 'Rampurhat-I', areaType: 'town', name: 'Rampurhat', nameBn: 'রামপুরহাট', pincode: '731224', enabled: true, sortOrder: 3 },
  { id: 'sainthia', districtId: 'birbhum', districtName: 'Birbhum', blockName: 'Sainthia', areaType: 'town', name: 'Sainthia', nameBn: 'সাঁইথিয়া', pincode: '731234', enabled: true, sortOrder: 4 },
  { id: 'dubrajpur', districtId: 'birbhum', districtName: 'Birbhum', blockName: 'Dubrajpur', areaType: 'town', name: 'Dubrajpur', nameBn: 'দুবরাজপুর', pincode: '731123', enabled: true, sortOrder: 5 },
  { id: 'nalhati', districtId: 'birbhum', districtName: 'Birbhum', blockName: 'Nalhati-I', areaType: 'town', name: 'Nalhati', nameBn: 'নলহাটি', pincode: '731243', enabled: true, sortOrder: 6 },
  { id: 'jhilli', districtId: 'birbhum', districtName: 'Birbhum', blockName: 'Labpur / Sainthia', areaType: 'village', name: 'Jhilli', nameBn: 'ঝিল্লি', pincode: '731303', enabled: true, sortOrder: 7 },
  { id: 'duni', districtId: 'birbhum', districtName: 'Birbhum', blockName: 'Mayureswar / Birbhum', areaType: 'village', name: 'Duni', nameBn: 'দুনি', pincode: '731213', enabled: true, sortOrder: 8 },
  // Purba Bardhaman
  { id: 'bardhaman', districtId: 'purba-bardhaman', districtName: 'Purba Bardhaman', blockName: 'Burdwan-I', areaType: 'town', name: 'Bardhaman Town', nameBn: 'বর্ধমান শহর', pincode: '713101', enabled: true, sortOrder: 1 },
  { id: 'katwa', districtId: 'purba-bardhaman', districtName: 'Purba Bardhaman', blockName: 'Katwa-I', areaType: 'town', name: 'Katwa', nameBn: 'কাটোয়া', pincode: '713130', enabled: true, sortOrder: 2 },
  { id: 'kalna', districtId: 'purba-bardhaman', districtName: 'Purba Bardhaman', blockName: 'Kalna-I', areaType: 'town', name: 'Kalna', nameBn: 'কালনা', pincode: '713409', enabled: true, sortOrder: 3 },
  { id: 'memari', districtId: 'purba-bardhaman', districtName: 'Purba Bardhaman', blockName: 'Memari-I', areaType: 'town', name: 'Memari', nameBn: 'মেমারি', pincode: '713146', enabled: true, sortOrder: 4 },
  // Nadia
  { id: 'krishnanagar', districtId: 'nadia', districtName: 'Nadia', blockName: 'Krishnanagar-I', areaType: 'town', name: 'Krishnanagar', nameBn: 'কৃষ্ণনগর', pincode: '741101', enabled: true, sortOrder: 1 },
  { id: 'kalyani', districtId: 'nadia', districtName: 'Nadia', blockName: 'Kalyani', areaType: 'town', name: 'Kalyani', nameBn: 'কল্যাণী', pincode: '741235', enabled: true, sortOrder: 2 },
  { id: 'ranaghat', districtId: 'nadia', districtName: 'Nadia', blockName: 'Ranaghat-I', areaType: 'town', name: 'Ranaghat', nameBn: 'রানাঘাট', pincode: '741201', enabled: true, sortOrder: 3 },
  { id: 'nabadwip', districtId: 'nadia', districtName: 'Nadia', blockName: 'Nabadwip', areaType: 'town', name: 'Nabadwip', nameBn: 'নবদ্বীপ', pincode: '741302', enabled: true, sortOrder: 4 },
];

export const DEFAULT_SELECTED_LOCATION: UserSelectedLocation = {
  districtId: 'murshidabad',
  districtName: 'Murshidabad',
  areaId: 'all',
  areaName: 'All areas',
};

// ===== RIDE & TRANSPORT DEFAULTS =====

export const DEFAULT_MAP_CENTER = {
  lat: 23.2324,
  lng: 87.8615,
};

export const RIDE_STATUS_FLOW: RideBookingStatus[] = [
  'requested',
  'accepted',
  'arriving',
  'started',
  'completed',
];

export const DEFAULT_TRANSPORT_SETTINGS: TransportSettings = {
  id: 'global',
  serviceEnabled: true,
  allowCustomerCancelBeforeStatus: 'arriving',
  cancellationNote:
    'Free cancellation before the driver starts the trip. Once a ride has started, please coordinate with support or the driver.',
  cancellationNoteBn:
    'রাইড শুরু হওয়ার আগে পর্যন্ত বিনামূল্যে বুকিং বাতিল করা যাবে। রাইড শুরু হয়ে গেলে ড্রাইভার বা সাপোর্টের সাথে যোগাযোগ করুন।',
};

export const DEFAULT_VEHICLE_CATEGORIES: VehicleCategory[] = [
  {
    id: 'toto',
    name: 'Toto Booking',
    labelBn: 'টোটো বুকিং',
    description: 'Quick, eco-friendly village e-rickshaw for short local hops & bazar trips',
    descriptionBn: 'বাজার বা পাড়ার কাছাকাছি যাতায়াতের জন্য দ্রুত ও সাশ্রয়ী টোটো',
    imageUrl: '/src/assets/images/vehicle_toto_rickshaw_1796809046218.jpg',
    baseFare: 20,
    perKmRate: 10,
    minimumFare: 20,
    maxPassengers: 4,
    sortOrder: 1,
    enabled: true,
  },
  {
    id: 'auto',
    name: 'Auto Rickshaw Booking',
    labelBn: 'অটো রিকশা বুকিং',
    description: 'Fast three-wheeler auto for railway station, bus stand & nearby town travel',
    descriptionBn: 'স্টেশন, বাসস্ট্যান্ড বা কাছের শহরে দ্রুত যাওয়ার জন্য অটো রিকশা',
    imageUrl: '/src/assets/images/vehicle_auto_rickshaw_1796809047829.jpg',
    baseFare: 30,
    perKmRate: 14,
    minimumFare: 40,
    maxPassengers: 3,
    sortOrder: 2,
    enabled: true,
  },
  {
    id: 'maruti_car',
    name: 'Maruti / Car Booking',
    labelBn: 'মারুতি / গাড়ি বুকিং',
    description: 'Comfortable private hatchback car for family visits, hospital & station drops',
    descriptionBn: 'পরিবার, হাসপাতাল বা জরুরি সফরের জন্য আরামদায়ক প্রাইভেট গাড়ি',
    imageUrl: '/src/assets/images/vehicle_maruti_car_1796809046178.jpg',
    baseFare: 100,
    perKmRate: 18,
    minimumFare: 150,
    maxPassengers: 4,
    sortOrder: 3,
    enabled: true,
  },
  {
    id: 'passenger_van',
    name: 'Passenger Van Booking',
    labelBn: 'প্যাসেঞ্জার ভ্যান বুকিং',
    description: 'Spacious multi-seat passenger van for group journeys, events & family travel',
    descriptionBn: 'বেশি যাত্রী, পারিবারিক অনুষ্ঠান বা দলবদ্ধ যাতায়াতের জন্য বড় ভ্যান',
    imageUrl: '/src/assets/images/vehicle_passenger_van_1796809047059.jpg',
    baseFare: 150,
    perKmRate: 22,
    minimumFare: 220,
    maxPassengers: 8,
    sortOrder: 4,
    enabled: true,
  },
];

