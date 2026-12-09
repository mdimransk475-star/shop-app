export type Language = 'en' | 'bn';

export type Screen = 'home' | 'shop' | 'checkout' | 'shopkeeper';

export type Category = 'All' | 'Kirana' | 'Vegetables' | 'Dairy' | 'Medicine';

export type ShopCategory = Exclude<Category, 'All'>;

export interface ProductItem {
  id: string;
  shopId?: string;
  ownerUid?: string;
  name: string;
  unit: string;
  price: number;
  imageUrl?: string;
  inStock: boolean;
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
  syncedToFirestore?: boolean;
}
