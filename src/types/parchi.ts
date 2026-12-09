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
