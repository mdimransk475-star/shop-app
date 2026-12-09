import { useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  ChevronDown,
  ChevronUp,
  Copy,
  Lock,
  LogOut,
  MessageCircle,
  Plus,
  Trash2,
  Unlock,
} from 'lucide-react';
import { MAX_RADIUS_METERS, ORDER_STATUS_FLOW } from '../config/appConfig';
import type { SyncLocalResult } from '../App';
import { formatFirebaseErrorMessage } from '../firebase';
import {
  getTranslator,
  translateCategory,
  translateOrderStatus,
} from '../i18n/translations';
import {
  deleteOrderInFirestore,
  subscribeOwnerOrders,
  updateOrderStatusInFirestore,
  verifyShopPinInFirestore,
} from '../services/firestoreService';
import { deleteShopPhotoFromStorage } from '../services/storageService';
import {
  Language,
  MarketplaceCategory,
  OrderRecord,
  OrderStatus,
  ProductImage,
  ProductItem,
  ServiceArea,
  ServiceDistrict,
  Shop,
  ShopCategory,
  UserSelectedLocation,
} from '../types/parchi';
import {
  copyTextToClipboard,
  formatOrderDate,
  getProductImages,
  isValidIndian12DigitWhatsApp,
  loadOrders,
  normalizeIndianWhatsApp,
  openWhatsAppAnchor,
  saveOrders,
  syncProductImageFields,
} from '../utils/helpers';
import { ProductImageManager } from './ProductImageManager';
import { ShopPhotoUploader } from './ShopPhotoUploader';

interface ShopkeeperScreenProps {
  lang: Language;
  shops: Shop[];
  categories: MarketplaceCategory[];
  districts: ServiceDistrict[];
  areas: ServiceArea[];
  selectedLocation: UserSelectedLocation;
  hasRemoteLocations: boolean;
  unlockedShops: string[];
  editorShopId: string | null;
  initialShowOnboarding: boolean;
  currentUser: User | null;
  isAdmin: boolean;
  localOnlyCount: number;
  onSignInGoogle: () => Promise<void>;
  onSignOutGoogle: () => Promise<void>;
  onSyncLocalShops: () => Promise<SyncLocalResult>;
  onSelectEditorShop: (shopId: string | null) => void;
  onUnlockShop: (shopId: string) => void;
  onLockShop: (shopId: string) => void;
  onLogoutAll: () => void;
  onCreateShop: (shop: Shop, pin: string) => Promise<boolean>;
  onUpdateShopDetails: (updated: Shop, newPin?: string) => Promise<boolean>;
  onAddProduct: (shop: Shop, item: ProductItem) => Promise<boolean>;
  onUpdateProduct: (shop: Shop, updatedItem: ProductItem) => Promise<boolean>;
  onDeleteProduct: (shop: Shop, productId: string) => Promise<boolean>;
  onDeleteShop: (shopId: string) => Promise<void>;
  onClearAllShops: () => Promise<void>;
  onRequestConfirm: (opts: {
    message: string;
    danger?: boolean;
    onConfirm: () => void;
  }) => void;
}

interface BannerState {
  type: 'success' | 'info' | 'error';
  message: string;
}

const SHOP_CATEGORIES: ShopCategory[] = [
  'Kirana',
  'Vegetables',
  'Dairy',
  'Medicine',
];

function WhatsAppHint({ digits }: { digits: string }) {
  if (!digits) {
    return (
      <p className="mt-1 text-[11px] text-stone-500">
        Enter 12 digits starting with <strong>91</strong> (e.g.,{' '}
        <strong>918391812861</strong>). Non-digits are removed automatically;
        10-digit numbers auto-add 91.
      </p>
    );
  }
  if (digits.length === 10) {
    return (
      <p className="mt-1 text-[11px] text-stone-600">
        10 digits entered — will normalize to{' '}
        <strong className="font-mono-nums">91{digits}</strong> (12 digits).
      </p>
    );
  }
  if (isValidIndian12DigitWhatsApp(digits)) {
    return (
      <p className="mt-1 text-[11px] font-semibold text-[#14532d]">
        Valid 12-digit Indian WhatsApp number:{' '}
        <span className="font-mono-nums">+{digits}</span>
      </p>
    );
  }
  return (
    <p className="mt-1 text-[11px] text-amber-700">
      Currently {digits.length} digit{digits.length === 1 ? '' : 's'}. Needs 12
      digits starting with <strong>91</strong> (e.g., 918391812861).
    </p>
  );
}

interface EditorProductRowProps {
  lang: Language;
  item: ProductItem;
  shop: Shop;
  categories: MarketplaceCategory[];
  currentUser: User | null;
  onSaveItem: (updatedItem: ProductItem) => Promise<void>;
  onDeleteItem: (item: ProductItem) => void;
  onFeedback: (type: 'error' | 'info' | 'success', msg: string) => void;
}

function EditorProductRow({
  lang,
  item,
  shop,
  categories,
  currentUser,
  onSaveItem,
  onDeleteItem,
  onFeedback,
}: EditorProductRowProps) {
  const tr = getTranslator(lang);
  const [name, setName] = useState(item.name);
  const [brand, setBrand] = useState(item.brand || '');
  const [category, setCategory] = useState(item.category || '');
  const [unit, setUnit] = useState(item.unit);
  const [price, setPrice] = useState(String(item.price));
  const [mrp, setMrp] = useState(item.mrp ? String(item.mrp) : '');
  const [description, setDescription] = useState(item.description || '');
  const [images, setImages] = useState<ProductImage[]>(() =>
    getProductImages(item)
  );
  const [inStock, setInStock] = useState(item.inStock !== false);
  const [isPopular, setIsPopular] = useState(Boolean(item.isPopular));
  const [isSpecialOffer, setIsSpecialOffer] = useState(
    Boolean(item.isSpecialOffer)
  );
  const [offerLabel, setOfferLabel] = useState(item.offerLabel || '');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setName(item.name);
    setBrand(item.brand || '');
    setCategory(item.category || '');
    setUnit(item.unit);
    setPrice(String(item.price));
    setMrp(item.mrp ? String(item.mrp) : '');
    setDescription(item.description || '');
    setImages(getProductImages(item));
    setInStock(item.inStock !== false);
    setIsPopular(Boolean(item.isPopular));
    setIsSpecialOffer(Boolean(item.isSpecialOffer));
    setOfferLabel(item.offerLabel || '');
  }, [item.id, item.updatedAt]);

  async function handleSave() {
    const cleanName = name.trim();
    const cleanUnit = unit.trim();
    const numPrice = Number(price);
    const numMrp = mrp.trim() ? Number(mrp) : 0;

    if (
      !cleanName ||
      !cleanUnit ||
      !Number.isFinite(numPrice) ||
      numPrice <= 0
    ) {
      onFeedback('error', tr.errProductFieldsInvalid);
      return;
    }

    const syncedImgs = syncProductImageFields(images);

    setSaving(true);
    try {
      await onSaveItem({
        ...item,
        name: cleanName,
        brand: brand.trim(),
        category: category.trim(),
        unit: cleanUnit,
        price: Math.round(numPrice),
        mrp: numMrp > 0 ? Math.round(numMrp) : undefined,
        description: description.trim(),
        images: syncedImgs.images,
        primaryImageUrl: syncedImgs.primaryImageUrl,
        imageUrl: syncedImgs.imageUrl,
        inStock,
        isPopular,
        isSpecialOffer,
        offerLabel: offerLabel.trim(),
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="rounded-2xl border border-stone-200 bg-white p-4">
      <div className="space-y-3">
        <div>
          <label className="mb-1 block text-xs font-semibold text-stone-700">
            {tr.prodNameLabel}
          </label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="min-h-[42px] w-full rounded-xl border border-stone-300 px-3 text-sm focus:border-[#14532d] focus:outline-none"
          />
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-semibold text-stone-700">
              {tr.prodBrandLabel}
            </label>
            <input
              type="text"
              value={brand}
              onChange={(e) => setBrand(e.target.value)}
              placeholder={tr.prodBrandPh}
              className="min-h-[42px] w-full rounded-xl border border-stone-300 px-3 text-sm focus:border-[#14532d] focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-stone-700">
              {tr.prodCatLabel}
            </label>
            <input
              type="text"
              list={`prod-cats-${item.id}`}
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              placeholder={tr.prodCatPh}
              className="min-h-[42px] w-full rounded-xl border border-stone-300 px-3 text-sm focus:border-[#14532d] focus:outline-none"
            />
            <datalist id={`prod-cats-${item.id}`}>
              {categories.map((c) => (
                <option key={c.id} value={c.name} />
              ))}
            </datalist>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-semibold text-stone-700">
              {tr.unitLabel}
            </label>
            <input
              type="text"
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
              className="min-h-[42px] w-full rounded-xl border border-stone-300 px-3 text-sm focus:border-[#14532d] focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-stone-700">
              {tr.priceLabel}
            </label>
            <input
              type="number"
              min={1}
              step={1}
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              className="font-mono-nums min-h-[42px] w-full rounded-xl border border-stone-300 px-3 text-sm focus:border-[#14532d] focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-stone-700">
              {tr.mrpInputLabel}
            </label>
            <input
              type="number"
              min={0}
              step={1}
              value={mrp}
              onChange={(e) => setMrp(e.target.value)}
              placeholder={tr.mrpPh}
              className="font-mono-nums min-h-[42px] w-full rounded-xl border border-stone-300 px-3 text-sm focus:border-[#14532d] focus:outline-none"
            />
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold text-stone-700">
            {tr.prodDescLabel}
          </label>
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={2}
            placeholder={tr.prodDescPh}
            className="w-full rounded-xl border border-stone-300 px-3 py-2 text-xs focus:border-[#14532d] focus:outline-none"
          />
        </div>

        {/* Multi-Image Manager */}
        <ProductImageManager
          lang={lang}
          ownerUid={shop.ownerUid || currentUser?.uid}
          shopId={shop.id}
          productId={item.id}
          isFirestoreBacked={Boolean(
            shop.source === 'firestore' || shop.ownerUid
          )}
          isAuthenticated={Boolean(currentUser)}
          images={images}
          onChange={setImages}
          onFeedback={onFeedback}
        />

        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs font-semibold text-stone-800">
          <label className="flex min-h-[36px] cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={inStock}
              onChange={(e) => setInStock(e.target.checked)}
              className="h-4 w-4 accent-[#14532d]"
            />
            <span>{tr.inStock}</span>
          </label>
          <label className="flex min-h-[36px] cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={isPopular}
              onChange={(e) => setIsPopular(e.target.checked)}
              className="h-4 w-4 accent-[#14532d]"
            />
            <span>{tr.isPopularCheck}</span>
          </label>
          <label className="flex min-h-[36px] cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={isSpecialOffer}
              onChange={(e) => setIsSpecialOffer(e.target.checked)}
              className="h-4 w-4 accent-[#14532d]"
            />
            <span>{tr.isSpecialOfferCheck}</span>
          </label>
        </div>

        {isSpecialOffer && (
          <div>
            <label className="mb-1 block text-xs font-semibold text-stone-700">
              {tr.offerLabelInput}
            </label>
            <input
              type="text"
              value={offerLabel}
              onChange={(e) => setOfferLabel(e.target.value)}
              placeholder={tr.offerLabelPh}
              maxLength={40}
              className="min-h-[38px] w-full rounded-xl border border-stone-300 px-3 text-xs focus:border-[#14532d] focus:outline-none"
            />
          </div>
        )}

        <div className="flex items-center justify-between gap-2 pt-1">
          <button
            type="button"
            onClick={() => onDeleteItem(item)}
            className="min-h-[40px] rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-bold text-red-700 hover:bg-red-100"
          >
            {tr.deleteBtn}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="min-h-[40px] rounded-xl bg-[#14532d] px-4 py-2 text-xs font-bold text-white hover:bg-[#0f4022] disabled:opacity-60"
          >
            {tr.saveChanges}
          </button>
        </div>
      </div>
    </div>
  );
}

export function ShopkeeperScreen({
  lang,
  shops,
  categories,
  districts,
  areas,
  selectedLocation,
  hasRemoteLocations,
  unlockedShops,
  editorShopId,
  initialShowOnboarding,
  currentUser,
  isAdmin,
  localOnlyCount,
  onSignInGoogle,
  onSignOutGoogle,
  onSyncLocalShops,
  onSelectEditorShop,
  onUnlockShop,
  onLockShop,
  onLogoutAll,
  onCreateShop,
  onUpdateShopDetails,
  onAddProduct,
  onUpdateProduct,
  onDeleteProduct,
  onDeleteShop,
  onClearAllShops,
  onRequestConfirm,
}: ShopkeeperScreenProps) {
  const tr = getTranslator(lang);
  const hasShops = shops.length > 0;

  const enabledDistricts = useMemo(
    () =>
      districts
        .filter((d) => d.enabled)
        .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name)),
    [districts]
  );

  const enabledAreas = useMemo(
    () =>
      areas
        .filter((a) => a.enabled)
        .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name)),
    [areas]
  );

  const [showAddShopForm, setShowAddShopForm] = useState(
    () => !hasShops || initialShowOnboarding
  );
  const [syncingLocal, setSyncingLocal] = useState(false);
  const [syncBanner, setSyncBanner] = useState<BannerState | null>(null);

  // Add My Shop form state
  const [newShopDraftId, setNewShopDraftId] = useState(
    () => `shop-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
  );
  const [newShopName, setNewShopName] = useState('');
  const [newShopCategory, setNewShopCategory] =
    useState<ShopCategory>('Kirana');
  const [newShopDistrictId, setNewShopDistrictId] = useState<string>(
    () => selectedLocation.districtId || enabledDistricts[0]?.id || ''
  );
  const [newShopAreaId, setNewShopAreaId] = useState<string>(() => {
    if (
      selectedLocation.areaId &&
      selectedLocation.areaId !== 'all' &&
      enabledAreas.some(
        (a) =>
          a.id === selectedLocation.areaId &&
          a.districtId === selectedLocation.districtId
      )
    ) {
      return selectedLocation.areaId;
    }
    return '';
  });
  const [newShopDistance, setNewShopDistance] = useState('300');
  const [newShopLandmark, setNewShopLandmark] = useState('');
  const [newShopDelivery, setNewShopDelivery] = useState('');
  const [newShopDescription, setNewShopDescription] = useState('');
  const [newShopPhotoUrl, setNewShopPhotoUrl] = useState('');
  const [newShopPhotoStoragePath, setNewShopPhotoStoragePath] = useState('');
  const [newShopIsOpen, setNewShopIsOpen] = useState(true);
  const [newShopWhatsapp, setNewShopWhatsapp] = useState('');
  const [newShopPin, setNewShopPin] = useState('');
  const [newShopEmail, setNewShopEmail] = useState('');
  const [newShopBanner, setNewShopBanner] = useState<BannerState | null>(null);
  const [creatingShop, setCreatingShop] = useState(false);

  // PIN login state
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);
  const [verifyingPin, setVerifyingPin] = useState(false);

  // Selected shop edit state
  const selectedShop =
    shops.find((s) => s.id === editorShopId) || shops[0] || null;
  const isOwnerOrAdmin = selectedShop
    ? !selectedShop.ownerUid ||
      (currentUser !== null &&
        (selectedShop.ownerUid === currentUser.uid || isAdmin))
    : false;
  const isUnlocked = selectedShop
    ? unlockedShops.includes(selectedShop.id) && isOwnerOrAdmin
    : false;

  const [editShopName, setEditShopName] = useState('');
  const [editShopCategory, setEditShopCategory] =
    useState<ShopCategory>('Kirana');
  const [editShopDistrictId, setEditShopDistrictId] = useState('');
  const [editShopAreaId, setEditShopAreaId] = useState('');
  const [editShopDistance, setEditShopDistance] = useState('300');
  const [editShopLandmark, setEditShopLandmark] = useState('');
  const [editShopDelivery, setEditShopDelivery] = useState('');
  const [editShopDescription, setEditShopDescription] = useState('');
  const [editShopPhotoUrl, setEditShopPhotoUrl] = useState('');
  const [editShopPhotoStoragePath, setEditShopPhotoStoragePath] = useState('');
  const [editShopIsOpen, setEditShopIsOpen] = useState(true);
  const [editShopWhatsapp, setEditShopWhatsapp] = useState('');
  const [editShopEmail, setEditShopEmail] = useState('');
  const [editShopNewPin, setEditShopNewPin] = useState('');
  const [shopDetailsBanner, setShopDetailsBanner] =
    useState<BannerState | null>(null);
  const [savingShopDetails, setSavingShopDetails] = useState(false);

  // Add new product state
  const [draftProductId, setDraftProductId] = useState(
    () => `item_${Date.now()}_${Math.floor(Math.random() * 1000)}`
  );
  const [newItemName, setNewItemName] = useState('');
  const [newItemBrand, setNewItemBrand] = useState('');
  const [newItemCategory, setNewItemCategory] = useState('');
  const [newItemUnit, setNewItemUnit] = useState('');
  const [newItemPrice, setNewItemPrice] = useState('');
  const [newItemMrp, setNewItemMrp] = useState('');
  const [newItemDescription, setNewItemDescription] = useState('');
  const [newItemImages, setNewItemImages] = useState<ProductImage[]>([]);
  const [newItemInStock, setNewItemInStock] = useState(true);
  const [newItemPopular, setNewItemPopular] = useState(false);
  const [newItemSpecialOffer, setNewItemSpecialOffer] = useState(false);
  const [newItemOfferLabel, setNewItemOfferLabel] = useState('');
  const [addingProduct, setAddingProduct] = useState(false);
  const [editorBanner, setEditorBanner] = useState<BannerState | null>(null);

  // Order history state (localStorage + real-time Firestore orders)
  const [localOrders, setLocalOrders] = useState<OrderRecord[]>(() =>
    loadOrders()
  );
  const [remoteOrders, setRemoteOrders] = useState<OrderRecord[]>([]);
  const [showAllUnlockedOrders, setShowAllUnlockedOrders] = useState(false);
  const [expandedOrderIds, setExpandedOrderIds] = useState<
    Record<string, boolean>
  >({});
  const [historyBanner, setHistoryBanner] = useState<BannerState | null>(null);
  const historySectionRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!hasShops) {
      setShowAddShopForm(true);
    }
  }, [hasShops]);

  // Real-time owner orders subscription from Firestore
  useEffect(() => {
    if (!currentUser) {
      setRemoteOrders([]);
      return;
    }
    const unsubscribe = subscribeOwnerOrders(
      currentUser.uid,
      (orders) => {
        setRemoteOrders(orders);
      },
      (err) => {
        setHistoryBanner({
          type: 'error',
          message: formatFirebaseErrorMessage(err, lang, 'read'),
        });
      }
    );
    return unsubscribe;
  }, [currentUser?.uid, lang]);

  useEffect(() => {
    setPinInput('');
    setPinError(null);
    setShopDetailsBanner(null);
    setEditorBanner(null);
    setHistoryBanner(null);
    setLocalOrders(loadOrders());

    if (selectedShop) {
      setEditShopName(selectedShop.name);
      setEditShopCategory(selectedShop.category);
      setEditShopDistrictId(selectedShop.districtId || '');
      setEditShopAreaId(selectedShop.areaId || '');
      setEditShopDistance(String(selectedShop.distanceMeters));
      setEditShopLandmark(selectedShop.landmark || '');
      setEditShopDelivery(selectedShop.deliveryInfo || '');
      setEditShopDescription(selectedShop.description || '');
      setEditShopPhotoUrl(
        selectedShop.photoUrl || selectedShop.bannerUrl || ''
      );
      setEditShopPhotoStoragePath(selectedShop.photoStoragePath || '');
      setEditShopIsOpen(selectedShop.isOpen !== false);
      setEditShopWhatsapp(
        String(selectedShop.whatsapp || '')
          .replace(/\D/g, '')
          .slice(0, 12)
      );
      setEditShopEmail(selectedShop.email || '');
      setEditShopNewPin('');
    }
  }, [selectedShop?.id, isUnlocked]);

  const newShopDistrictAreas = useMemo(
    () => enabledAreas.filter((a) => a.districtId === newShopDistrictId),
    [enabledAreas, newShopDistrictId]
  );

  const editShopDistrictAreas = useMemo(
    () => enabledAreas.filter((a) => a.districtId === editShopDistrictId),
    [enabledAreas, editShopDistrictId]
  );

  const mergedOrders = useMemo(() => {
    const byId = new Map<string, OrderRecord>();
    for (const lo of localOrders) {
      byId.set(lo.orderId, lo);
    }
    for (const ro of remoteOrders) {
      byId.set(ro.orderId, ro);
    }
    return Array.from(byId.values()).sort((a, b) =>
      (b.timestamp || '').localeCompare(a.timestamp || '')
    );
  }, [localOrders, remoteOrders]);

  async function handleCreateShopSubmit() {
    if (!currentUser) {
      setNewShopBanner({
        type: 'error',
        message: tr.signInRequiredToCreateShop,
      });
      return;
    }

    const cleanName = newShopName.trim();
    const dist = Math.round(Number(newShopDistance));
    const normalizedWa = normalizeIndianWhatsApp(newShopWhatsapp);
    const cleanPin = newShopPin.trim();
    const distObj = enabledDistricts.find((d) => d.id === newShopDistrictId);
    const areaObj = enabledAreas.find(
      (a) => a.id === newShopAreaId && a.districtId === newShopDistrictId
    );

    setNewShopWhatsapp(normalizedWa.slice(0, 12));

    if (!cleanName) {
      setNewShopBanner({ type: 'error', message: tr.errShopNameEmpty });
      return;
    }
    if (!distObj || !areaObj) {
      setNewShopBanner({ type: 'error', message: tr.errShopLocationRequired });
      return;
    }
    if (!hasRemoteLocations && !isAdmin) {
      setNewShopBanner({ type: 'error', message: tr.locationsNotSyncedWarning });
      return;
    }
    if (!Number.isFinite(dist) || dist <= 0) {
      setNewShopBanner({ type: 'error', message: tr.errShopDistInvalid });
      return;
    }
    if (!isValidIndian12DigitWhatsApp(normalizedWa)) {
      setNewShopBanner({ type: 'error', message: tr.errShopWaInvalid });
      return;
    }
    if (!/^\d{4,8}$/.test(cleanPin)) {
      setNewShopBanner({ type: 'error', message: tr.errShopPinInvalid });
      return;
    }

    const slug =
      cleanName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'shop';

    const resolvedShopId = newShopPhotoUrl
      ? newShopDraftId
      : `${slug}-${Date.now().toString(36)}`;

    const newShop: Shop = {
      id: resolvedShopId,
      name: cleanName,
      category: newShopCategory,
      distanceMeters: dist,
      districtId: distObj.id,
      districtName: distObj.name,
      areaId: areaObj.id,
      areaName: areaObj.name,
      landmark: newShopLandmark.trim(),
      deliveryInfo: newShopDelivery.trim() || 'Free delivery · 15-20 mins',
      description: newShopDescription.trim(),
      bannerUrl: newShopPhotoUrl,
      photoUrl: newShopPhotoUrl,
      photoStoragePath: newShopPhotoStoragePath,
      isOpen: newShopIsOpen,
      approvalStatus: 'approved',
      whatsapp: normalizedWa,
      email: newShopEmail.trim(),
      pin: cleanPin,
      items: [],
    };

    setCreatingShop(true);
    try {
      const ok = await onCreateShop(newShop, cleanPin);
      if (!ok) return;

      setNewShopDraftId(
        `shop-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
      );
      setNewShopName('');
      setNewShopDistance('300');
      setNewShopLandmark('');
      setNewShopDelivery('');
      setNewShopDescription('');
      setNewShopPhotoUrl('');
      setNewShopPhotoStoragePath('');
      setNewShopIsOpen(true);
      setNewShopWhatsapp('');
      setNewShopPin('');
      setNewShopEmail('');
      setNewShopBanner(null);
      setShowAddShopForm(false);

      const visibilityNote =
        newShop.distanceMeters <= MAX_RADIUS_METERS
          ? lang === 'bn'
            ? 'হোম স্ক্রিনে দেখা যাবে (১ কিমির মধ্যে)।'
            : 'Visible on Home screen (within 1 km).'
          : lang === 'bn'
            ? 'নোট: ১০০০ মিটারের বেশি হওয়ায় ১ কিমি ফিল্টারে লুকানো থাকবে।'
            : 'Note: > 1000 m is hidden by the 1 km radius filter.';
      setShopDetailsBanner({
        type: 'success',
        message:
          lang === 'bn'
            ? `"${newShop.name}" Firestore-এ তৈরি ও আনলক হয়েছে! ${visibilityNote} নিচে পণ্য যোগ করুন।`
            : `Created & unlocked "${newShop.name}" in Firestore! ${visibilityNote} Add your products below.`,
      });
    } finally {
      setCreatingShop(false);
    }
  }

  async function handlePinUnlock() {
    if (!selectedShop) return;
    const entered = pinInput.trim();
    if (!entered) {
      setPinError(tr.errEnterPinFor(selectedShop.name));
      return;
    }

    if (selectedShop.ownerUid) {
      if (!currentUser) {
        setPinError(tr.errSignInToUnlock(selectedShop.name));
        return;
      }
      if (!isOwnerOrAdmin) {
        setPinError(tr.ownerMismatchNote);
        return;
      }

      setVerifyingPin(true);
      try {
        const valid = await verifyShopPinInFirestore(selectedShop.id, entered);
        if (
          valid ||
          (selectedShop.pin && entered === String(selectedShop.pin))
        ) {
          setPinError(null);
          setPinInput('');
          onUnlockShop(selectedShop.id);
        } else {
          setPinError(tr.errWrongPinFor(selectedShop.name));
        }
      } catch (err) {
        setPinError(formatFirebaseErrorMessage(err, lang, 'read'));
      } finally {
        setVerifyingPin(false);
      }
      return;
    }

    if (entered === String(selectedShop.pin)) {
      setPinError(null);
      setPinInput('');
      onUnlockShop(selectedShop.id);
    } else {
      setPinError(tr.errWrongPinFor(selectedShop.name));
    }
  }

  async function handleSaveShopDetails() {
    if (!selectedShop || !isUnlocked) return;
    const cleanName = editShopName.trim();
    const dist = Math.round(Number(editShopDistance));
    const normalizedWa = normalizeIndianWhatsApp(editShopWhatsapp);
    const distObj = enabledDistricts.find((d) => d.id === editShopDistrictId);
    const areaObj = enabledAreas.find(
      (a) => a.id === editShopAreaId && a.districtId === editShopDistrictId
    );
    setEditShopWhatsapp(normalizedWa.slice(0, 12));

    if (!cleanName) {
      setShopDetailsBanner({ type: 'error', message: tr.errShopNameEmpty });
      return;
    }
    if (!distObj || !areaObj) {
      setShopDetailsBanner({
        type: 'error',
        message: tr.errShopLocationRequired,
      });
      return;
    }
    if (!hasRemoteLocations && !isAdmin) {
      setShopDetailsBanner({
        type: 'error',
        message: tr.locationsNotSyncedWarning,
      });
      return;
    }
    if (!Number.isFinite(dist) || dist <= 0) {
      setShopDetailsBanner({ type: 'error', message: tr.errShopDistInvalid });
      return;
    }

    if (!isValidIndian12DigitWhatsApp(normalizedWa)) {
      setShopDetailsBanner({ type: 'error', message: tr.errShopWaInvalid });
      return;
    }

    const newPinRaw = editShopNewPin.trim();
    if (newPinRaw !== '' && !/^\d{4,8}$/.test(newPinRaw)) {
      setShopDetailsBanner({ type: 'error', message: tr.errNewPinInvalid });
      return;
    }

    const previousStoragePath = selectedShop.photoStoragePath || '';
    const updated: Shop = {
      ...selectedShop,
      name: cleanName,
      category: editShopCategory,
      distanceMeters: dist,
      districtId: distObj.id,
      districtName: distObj.name,
      areaId: areaObj.id,
      areaName: areaObj.name,
      landmark: editShopLandmark.trim(),
      deliveryInfo: editShopDelivery.trim() || 'Free delivery · 20 mins',
      description: editShopDescription.trim(),
      bannerUrl: editShopPhotoUrl,
      photoUrl: editShopPhotoUrl,
      photoStoragePath: editShopPhotoStoragePath,
      isOpen: editShopIsOpen,
      whatsapp: normalizedWa,
      email: editShopEmail.trim(),
    };

    setSavingShopDetails(true);
    try {
      if (await onUpdateShopDetails(updated, newPinRaw || undefined)) {
        if (
          previousStoragePath &&
          previousStoragePath !== editShopPhotoStoragePath
        ) {
          void deleteShopPhotoFromStorage(previousStoragePath);
        }
        setEditShopNewPin('');
        setShopDetailsBanner({
          type: 'success',
          message:
            lang === 'bn'
              ? `সেভ হয়েছে! ${updated.name} (${updated.distanceMeters}m) · ${
                  updated.isOpen ? tr.shopOpen : tr.shopClosed
                }`
              : `Saved! ${updated.name} (${updated.distanceMeters}m) · ${
                  updated.isOpen ? tr.shopOpen : tr.shopClosed
                }${newPinRaw ? ' & new PIN' : ''}.`,
        });
      }
    } finally {
      setSavingShopDetails(false);
    }
  }

  async function handleAddProduct() {
    if (!selectedShop || !isUnlocked) return;
    const cleanName = newItemName.trim();
    const cleanUnit = newItemUnit.trim();
    const numPrice = Number(newItemPrice);
    const numMrp = newItemMrp.trim() ? Number(newItemMrp) : 0;

    if (
      !cleanName ||
      !cleanUnit ||
      !Number.isFinite(numPrice) ||
      numPrice <= 0
    ) {
      setEditorBanner({
        type: 'error',
        message: tr.errProductFieldsInvalid,
      });
      return;
    }

    const syncedImgs = syncProductImageFields(newItemImages);

    const newItem: ProductItem = {
      id: draftProductId,
      shopId: selectedShop.id,
      ownerUid: selectedShop.ownerUid || currentUser?.uid,
      name: cleanName,
      brand: newItemBrand.trim(),
      category: newItemCategory.trim(),
      unit: cleanUnit,
      price: Math.round(numPrice),
      mrp: numMrp > 0 ? Math.round(numMrp) : undefined,
      description: newItemDescription.trim(),
      images: syncedImgs.images,
      primaryImageUrl: syncedImgs.primaryImageUrl,
      imageUrl: syncedImgs.imageUrl,
      inStock: newItemInStock,
      isPopular: newItemPopular,
      isSpecialOffer: newItemSpecialOffer,
      offerLabel: newItemOfferLabel.trim(),
    };

    setAddingProduct(true);
    try {
      if (await onAddProduct(selectedShop, newItem)) {
        setDraftProductId(
          `item_${Date.now()}_${Math.floor(Math.random() * 1000)}`
        );
        setNewItemName('');
        setNewItemBrand('');
        setNewItemCategory('');
        setNewItemUnit('');
        setNewItemPrice('');
        setNewItemMrp('');
        setNewItemDescription('');
        setNewItemImages([]);
        setNewItemInStock(true);
        setNewItemPopular(false);
        setNewItemSpecialOffer(false);
        setNewItemOfferLabel('');
        setEditorBanner({
          type: 'success',
          message:
            lang === 'bn'
              ? `"${newItem.name}" ${selectedShop.name}-এ যোগ করা হয়েছে!`
              : `Added "${newItem.name}" to ${selectedShop.name}!`,
        });
      }
    } finally {
      setAddingProduct(false);
    }
  }

  async function handleOrderStatusChange(
    order: OrderRecord,
    nextStatus: OrderStatus
  ) {
    if (order.syncedToFirestore) {
      try {
        await updateOrderStatusInFirestore(order.orderId, nextStatus);
        setHistoryBanner({
          type: 'success',
          message:
            lang === 'bn'
              ? `অর্ডার ${order.orderId} আপডেট হয়েছে: ${translateOrderStatus(lang, nextStatus)}`
              : `Order ${order.orderId} updated to ${translateOrderStatus(lang, nextStatus)}.`,
        });
      } catch (err) {
        setHistoryBanner({
          type: 'error',
          message: formatFirebaseErrorMessage(err, lang, 'write'),
        });
      }
    }
    const localUpdated = loadOrders().map((o) =>
      o.orderId === order.orderId
        ? {
            ...o,
            status: nextStatus,
            statusUpdatedAt: new Date().toISOString(),
          }
        : o
    );
    saveOrders(localUpdated);
    setLocalOrders(localUpdated);
  }

  const visibleOrders = selectedShop
    ? showAllUnlockedOrders
      ? mergedOrders.filter((o) => unlockedShops.includes(o.shopId))
      : mergedOrders.filter((o) => o.shopId === selectedShop.id)
    : [];

  return (
    <div className="space-y-4">
      {/* Top Bar: Portal Title + Add My Shop Button */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-base font-bold text-stone-900 sm:text-lg">
          {tr.selectYourShop}
        </h2>
        <button
          type="button"
          onClick={() => {
            setNewShopBanner(null);
            setShowAddShopForm((prev) => (!hasShops ? true : !prev));
          }}
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#14532d] px-4 py-2 text-xs font-bold text-white shadow-xs hover:bg-[#0f4022] whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" />
          <span>{tr.addNewShopBtn}</span>
        </button>
      </div>

      {/* Firebase Google Auth & Local Sync Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-3xl border border-stone-200/90 bg-white px-4 py-3.5 text-xs shadow-[0_2px_10px_rgba(17,28,22,0.04)]">
        {currentUser ? (
          <>
            <span className="font-semibold text-[#14532d]">
              {tr.signedInAs(currentUser.email || currentUser.uid)}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              {localOnlyCount > 0 && (
                <button
                  type="button"
                  disabled={syncingLocal}
                  onClick={async () => {
                    setSyncingLocal(true);
                    setSyncBanner(null);
                    try {
                      const res = await onSyncLocalShops();
                      if (res.error) {
                        setSyncBanner({ type: 'error', message: res.error });
                      } else if (res.skippedNames.length > 0) {
                        setSyncBanner({
                          type: 'info',
                          message: tr.syncLocalShopsPartial(
                            res.synced,
                            res.skippedNames.join(', ')
                          ),
                        });
                      } else if (res.synced > 0) {
                        setSyncBanner({
                          type: 'success',
                          message: tr.syncLocalShopsSuccess(res.synced),
                        });
                      }
                    } finally {
                      setSyncingLocal(false);
                    }
                  }}
                  className="min-h-[36px] rounded-lg bg-[#14532d] px-3 text-xs font-bold text-white hover:bg-[#0f4022] disabled:opacity-60"
                >
                  {tr.syncLocalShopsBtn(localOnlyCount)}
                </button>
              )}
              <button
                type="button"
                onClick={onSignOutGoogle}
                className="min-h-[36px] rounded-lg border border-stone-300 bg-white px-3 text-xs font-semibold text-stone-700 hover:bg-stone-50"
              >
                {tr.signOutBtn}
              </button>
            </div>
          </>
        ) : (
          <>
            <span className="flex-1 min-w-[200px] text-stone-600">
              {tr.cloudSyncNotice}
            </span>
            <button
              type="button"
              onClick={onSignInGoogle}
              className="min-h-[38px] rounded-xl bg-[#14532d] px-4 text-xs font-bold text-white hover:bg-[#0f4022] whitespace-nowrap"
            >
              {tr.signInGoogleBtn}
            </button>
          </>
        )}
      </div>

      {syncBanner && (
        <div
          className={`rounded-xl border px-3.5 py-2.5 text-xs font-semibold ${
            syncBanner.type === 'success'
              ? 'border-[#14532d]/20 bg-[#eef6f1] text-[#14532d]'
              : syncBanner.type === 'error'
                ? 'border-red-200 bg-red-50 text-red-700'
                : 'border-amber-200 bg-amber-50 text-amber-800'
          }`}
        >
          {syncBanner.message}
        </div>
      )}

      {/* Onboarding Banner when 0 shops exist */}
      {!hasShops && (
        <div className="rounded-xl border border-[#14532d]/20 bg-[#eef6f1] px-4 py-3 text-xs font-medium text-[#14532d]">
          {tr.noShopsOnboarding}
        </div>
      )}

      {/* Self-Onboarding Card: Add My Shop */}
      {showAddShopForm && (
        <section className="rounded-3xl border border-stone-200/90 bg-white p-4 shadow-[0_2px_10px_rgba(17,28,22,0.04)] sm:p-5">
          <h3 className="font-display text-base font-bold text-stone-900">
            {tr.registerNewShop}
          </h3>

          {!currentUser && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-semibold text-amber-900">
              <span className="flex-1 min-w-[180px]">
                {tr.signInRequiredToCreateShop}
              </span>
              <button
                type="button"
                onClick={onSignInGoogle}
                className="min-h-[36px] rounded-lg bg-[#14532d] px-3.5 text-xs font-bold text-white hover:bg-[#0f4022] whitespace-nowrap"
              >
                {tr.signInGoogleBtn}
              </button>
            </div>
          )}

          <div className="mt-3 space-y-3">
            <div>
              <label
                htmlFor="newShopName"
                className="mb-1 block text-xs font-semibold text-stone-700"
              >
                {tr.shopNameLabel}
              </label>
              <input
                id="newShopName"
                type="text"
                value={newShopName}
                onChange={(e) => setNewShopName(e.target.value)}
                placeholder={tr.shopNamePh}
                className="min-h-[44px] w-full rounded-xl border border-stone-300 px-3 text-sm focus:border-[#14532d] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="newShopDistrict"
                  className="mb-1 block text-xs font-semibold text-stone-700"
                >
                  {tr.shopDistrictLabel}
                </label>
                <select
                  id="newShopDistrict"
                  value={newShopDistrictId}
                  onChange={(e) => {
                    const nextDist = e.target.value;
                    setNewShopDistrictId(nextDist);
                    const firstArea = enabledAreas.find(
                      (a) => a.districtId === nextDist
                    );
                    setNewShopAreaId(firstArea?.id || '');
                  }}
                  className="min-h-[44px] w-full rounded-xl border border-stone-300 bg-white px-3 text-sm focus:border-[#14532d] focus:outline-none"
                >
                  <option value="">{tr.selectDistrictPh}</option>
                  {enabledDistricts.map((d) => (
                    <option key={d.id} value={d.id}>
                      {lang === 'bn' && d.nameBn ? `${d.nameBn} (${d.name})` : d.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label
                  htmlFor="newShopArea"
                  className="mb-1 block text-xs font-semibold text-stone-700"
                >
                  {tr.shopAreaLabel}
                </label>
                <select
                  id="newShopArea"
                  value={newShopAreaId}
                  onChange={(e) => setNewShopAreaId(e.target.value)}
                  disabled={!newShopDistrictId || newShopDistrictAreas.length === 0}
                  className="min-h-[44px] w-full rounded-xl border border-stone-300 bg-white px-3 text-sm focus:border-[#14532d] focus:outline-none disabled:bg-stone-50"
                >
                  <option value="">{tr.selectAreaPh}</option>
                  {newShopDistrictAreas.map((a) => (
                    <option key={a.id} value={a.id}>
                      {lang === 'bn' && a.nameBn ? `${a.nameBn} (${a.name})` : a.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {!hasRemoteLocations && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
                {lang === 'bn'
                  ? 'নোট: Firestore লোকেশন তালিকা এখনও সেটআপ হয়নি। অ্যাডমিন কনসোল → Locations থেকে জেলা/এলাকা প্রকাশ করলে নতুন দোকান সেভ হবে।'
                  : 'Note: Service districts in Firestore are not initialized yet. An Admin must publish locations in Admin Console → Locations before saving new Firestore shops.'}
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="newShopCategory"
                  className="mb-1 block text-xs font-semibold text-stone-700"
                >
                  {tr.categoryLabel}
                </label>
                <select
                  id="newShopCategory"
                  value={newShopCategory}
                  onChange={(e) =>
                    setNewShopCategory(e.target.value as ShopCategory)
                  }
                  className="min-h-[44px] w-full rounded-xl border border-stone-300 bg-white px-3 text-sm focus:border-[#14532d] focus:outline-none"
                >
                  {SHOP_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {translateCategory(lang, c)}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label
                  htmlFor="newShopDistance"
                  className="mb-1 block text-xs font-semibold text-stone-700"
                >
                  {tr.distanceLabel}
                </label>
                <input
                  id="newShopDistance"
                  type="number"
                  min={1}
                  max={5000}
                  value={newShopDistance}
                  onChange={(e) => setNewShopDistance(e.target.value)}
                  className="font-mono-nums min-h-[44px] w-full rounded-xl border border-stone-300 px-3 text-sm focus:border-[#14532d] focus:outline-none"
                />
              </div>
            </div>

            <p className="text-[11px] text-stone-500">{tr.newShopDistHint}</p>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="newShopLandmark"
                  className="mb-1 block text-xs font-semibold text-stone-700"
                >
                  {tr.landmarkOptLabel}
                </label>
                <input
                  id="newShopLandmark"
                  type="text"
                  value={newShopLandmark}
                  onChange={(e) => setNewShopLandmark(e.target.value)}
                  placeholder={tr.shopLandmarkPh}
                  className="min-h-[44px] w-full rounded-xl border border-stone-300 px-3 text-sm focus:border-[#14532d] focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="newShopDelivery"
                  className="mb-1 block text-xs font-semibold text-stone-700"
                >
                  {tr.deliveryInfoLabel}
                </label>
                <input
                  id="newShopDelivery"
                  type="text"
                  value={newShopDelivery}
                  onChange={(e) => setNewShopDelivery(e.target.value)}
                  placeholder={tr.deliveryInfoPh}
                  className="min-h-[44px] w-full rounded-xl border border-stone-300 px-3 text-sm focus:border-[#14532d] focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="newShopDescription"
                className="mb-1 block text-xs font-semibold text-stone-700"
              >
                {tr.shopDescLabel}
              </label>
              <textarea
                id="newShopDescription"
                value={newShopDescription}
                onChange={(e) => setNewShopDescription(e.target.value)}
                rows={2}
                placeholder={tr.shopDescPh}
                className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm focus:border-[#14532d] focus:outline-none"
              />
            </div>

            <ShopPhotoUploader
              lang={lang}
              ownerUid={currentUser?.uid}
              shopId={newShopDraftId}
              shopName={newShopName}
              category={newShopCategory}
              isFirestoreBacked={true}
              isAuthenticated={Boolean(currentUser)}
              photoUrl={newShopPhotoUrl}
              photoStoragePath={newShopPhotoStoragePath}
              hasUnsavedChanges={Boolean(newShopPhotoUrl)}
              onChange={({ photoUrl, photoStoragePath }) => {
                if (
                  newShopPhotoStoragePath &&
                  newShopPhotoStoragePath !== photoStoragePath
                ) {
                  void deleteShopPhotoFromStorage(newShopPhotoStoragePath);
                }
                setNewShopPhotoUrl(photoUrl);
                setNewShopPhotoStoragePath(photoStoragePath);
              }}
              onFeedback={(type, message) => setNewShopBanner({ type, message })}
            />

            <label className="flex min-h-[38px] cursor-pointer items-center gap-2 text-xs font-semibold text-stone-800">
              <input
                type="checkbox"
                checked={newShopIsOpen}
                onChange={(e) => setNewShopIsOpen(e.target.checked)}
                className="h-4 w-4 accent-[#14532d]"
              />
              <span>{tr.shopOpenStatusLabel}</span>
            </label>

            <div>
              <label
                htmlFor="newShopWhatsapp"
                className="mb-1 block text-xs font-semibold text-stone-700"
              >
                {tr.wa12Label}
              </label>
              <input
                id="newShopWhatsapp"
                type="tel"
                inputMode="numeric"
                autoComplete="off"
                value={newShopWhatsapp}
                onChange={(e) => {
                  const cleaned = e.target.value
                    .replace(/\D/g, '')
                    .slice(0, 12);
                  setNewShopWhatsapp(cleaned);
                  setNewShopBanner(null);
                }}
                onBlur={() =>
                  setNewShopWhatsapp(
                    normalizeIndianWhatsApp(newShopWhatsapp).slice(0, 12)
                  )
                }
                placeholder="e.g., 918391812861"
                className="font-mono-nums min-h-[44px] w-full rounded-xl border border-stone-300 px-3 text-sm focus:border-[#14532d] focus:outline-none"
              />
              <WhatsAppHint digits={newShopWhatsapp} />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="newShopPin"
                  className="mb-1 block text-xs font-semibold text-stone-700"
                >
                  {tr.shopPinCreateLabel}
                </label>
                <input
                  id="newShopPin"
                  type="password"
                  inputMode="numeric"
                  maxLength={8}
                  value={newShopPin}
                  onChange={(e) =>
                    setNewShopPin(e.target.value.replace(/\D/g, '').slice(0, 8))
                  }
                  placeholder={tr.shopPinPh}
                  className="font-mono-nums min-h-[44px] w-full rounded-xl border border-stone-300 px-3 text-sm focus:border-[#14532d] focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="newShopEmail"
                  className="mb-1 block text-xs font-semibold text-stone-700"
                >
                  {tr.shopEmailOptLabel}
                </label>
                <input
                  id="newShopEmail"
                  type="email"
                  value={newShopEmail}
                  onChange={(e) => setNewShopEmail(e.target.value)}
                  placeholder="shop@example.com"
                  className="min-h-[44px] w-full rounded-xl border border-stone-300 px-3 text-sm focus:border-[#14532d] focus:outline-none"
                />
              </div>
            </div>

            {newShopBanner && (
              <div
                className={`rounded-xl border px-3 py-2 text-xs font-semibold ${
                  newShopBanner.type === 'error'
                    ? 'border-red-200 bg-red-50 text-red-700'
                    : 'border-[#14532d]/20 bg-[#eef6f1] text-[#14532d]'
                }`}
              >
                {newShopBanner.message}
              </div>
            )}

            <div className="flex items-center justify-end gap-2.5 pt-1">
              {hasShops && (
                <button
                  type="button"
                  onClick={() => {
                    if (newShopPhotoStoragePath) {
                      void deleteShopPhotoFromStorage(newShopPhotoStoragePath);
                    }
                    setNewShopPhotoUrl('');
                    setNewShopPhotoStoragePath('');
                    setNewShopDraftId(
                      `shop-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
                    );
                    setShowAddShopForm(false);
                  }}
                  className="min-h-[44px] rounded-xl border border-stone-300 bg-white px-4 text-xs font-bold text-stone-700 hover:bg-stone-50"
                >
                  {tr.cancel}
                </button>
              )}
              <button
                type="button"
                disabled={creatingShop}
                onClick={handleCreateShopSubmit}
                className="min-h-[44px] rounded-xl bg-[#14532d] px-5 text-xs font-bold text-white hover:bg-[#0f4022] disabled:opacity-60"
              >
                {tr.createUnlockShop}
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Existing Shops Selector + Per-Shop PIN Lock/Editor */}
      {hasShops && selectedShop && (
        <>
          <section className="rounded-3xl border border-stone-200/90 bg-white p-4 shadow-[0_2px_10px_rgba(17,28,22,0.04)] sm:p-5">
            <label
              htmlFor="editorShopSelect"
              className="mb-1 block text-xs font-semibold text-stone-700"
            >
              {tr.storeLabel}
            </label>
            <select
              id="editorShopSelect"
              value={selectedShop.id}
              onChange={(e) => onSelectEditorShop(e.target.value)}
              className="min-h-[44px] w-full rounded-xl border border-stone-300 bg-white px-3 text-sm font-medium text-stone-900 focus:border-[#14532d] focus:outline-none"
            >
              {shops.map((shop) => {
                const rangeText =
                  shop.distanceMeters <= MAX_RADIUS_METERS
                    ? `${shop.distanceMeters}m`
                    : `${shop.distanceMeters}m (>1 km hidden)`;
                const locTag =
                  shop.areaName && shop.districtName
                    ? `${shop.areaName}, ${shop.districtName}`
                    : lang === 'bn'
                      ? 'এলাকা সেট করা নেই'
                      : 'Location missing';
                const statusTag = unlockedShops.includes(shop.id)
                  ? tr.unlocked
                  : tr.pinRequired;
                return (
                  <option key={shop.id} value={shop.id}>
                    {shop.name} ({locTag} · {rangeText}) — {statusTag}
                  </option>
                );
              })}
            </select>

            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span
                className={`inline-flex items-center gap-1.5 font-bold ${
                  isUnlocked ? 'text-[#14532d]' : 'text-red-700'
                }`}
              >
                {isUnlocked ? (
                  <Unlock className="h-3.5 w-3.5" />
                ) : (
                  <Lock className="h-3.5 w-3.5" />
                )}
                <span>
                  {isUnlocked ? tr.unlocked : tr.locked}: {selectedShop.name}
                </span>
                {!selectedShop.ownerUid && (
                  <span className="ml-1 text-[11px] font-medium text-stone-500">
                    ({tr.localOnlyBadge})
                  </span>
                )}
              </span>
              <span className="text-stone-500 tabular-nums">
                {tr.shopsUnlockedCount(unlockedShops.length)}
              </span>
            </div>
          </section>

          {/* Per-Shop PIN Login Card */}
          {!isUnlocked ? (
            <section className="rounded-3xl border border-stone-200/90 bg-white p-4 shadow-[0_2px_10px_rgba(17,28,22,0.04)] sm:p-5">
              <h3 className="font-display text-base font-bold text-stone-900">
                {tr.unlockTitle(selectedShop.name)}
              </h3>
              <p className="mt-1 text-xs text-stone-600">
                {tr.unlockHint(selectedShop.name)}
              </p>

              {selectedShop.ownerUid && !currentUser && (
                <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800">
                  {tr.cloudSyncNotice}
                </div>
              )}

              {selectedShop.ownerUid && currentUser && !isOwnerOrAdmin && (
                <div className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
                  {tr.ownerMismatchNote}
                </div>
              )}

              <div className="mt-3 space-y-3">
                <div>
                  <label
                    htmlFor="shopkeeperPinInput"
                    className="mb-1 block text-xs font-semibold text-stone-700"
                  >
                    {tr.shopPinLabel}
                  </label>
                  <input
                    id="shopkeeperPinInput"
                    type="password"
                    inputMode="numeric"
                    maxLength={8}
                    value={pinInput}
                    onChange={(e) => setPinInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void handlePinUnlock();
                    }}
                    placeholder={tr.enterPinPh}
                    className="font-mono-nums min-h-[44px] w-full rounded-xl border border-stone-300 px-3 text-sm focus:border-[#14532d] focus:outline-none"
                  />
                </div>

                {pinError && (
                  <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
                    {pinError}
                  </div>
                )}

                <button
                  type="button"
                  disabled={verifyingPin}
                  onClick={handlePinUnlock}
                  className="min-h-[44px] w-full rounded-xl bg-[#14532d] px-4 text-sm font-bold text-white hover:bg-[#0f4022] disabled:opacity-60"
                >
                  {tr.unlockThisShop}
                </button>
              </div>
            </section>
          ) : (
            /* Authenticated Shop Editor View */
            <div className="space-y-5">
              {/* Session Action Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() =>
                    historySectionRef.current?.scrollIntoView({
                      behavior: 'smooth',
                    })
                  }
                  className="min-h-[40px] rounded-xl border border-stone-300 bg-white px-3 text-xs font-bold text-stone-800 hover:bg-stone-50"
                >
                  {tr.orderHistoryJump(visibleOrders.length)}
                </button>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onLockShop(selectedShop.id)}
                    className="min-h-[40px] rounded-xl border border-stone-300 bg-white px-3 text-xs font-bold text-stone-800 hover:bg-stone-50"
                  >
                    {tr.lockShop}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onRequestConfirm({
                        message: tr.confirmClearAllShops,
                        danger: true,
                        onConfirm: () => void onClearAllShops(),
                      })
                    }
                    className="min-h-[40px] rounded-xl border border-stone-300 bg-white px-3 text-xs font-bold text-stone-800 hover:bg-stone-50"
                  >
                    {tr.clearAllShops}
                  </button>
                  <button
                    type="button"
                    onClick={onLogoutAll}
                    className="inline-flex min-h-[40px] items-center gap-1 rounded-xl border border-red-200 bg-red-50 px-3 text-xs font-bold text-red-700 hover:bg-red-100"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    <span>{tr.logoutAll}</span>
                  </button>
                </div>
              </div>

              {/* 1. Edit Shop Details, Open Status, WhatsApp & PIN */}
              <section className="rounded-3xl border border-stone-200/90 bg-white p-4 shadow-[0_2px_10px_rgba(17,28,22,0.04)] sm:p-5">
                <h3 className="font-display text-base font-bold text-stone-900">
                  {tr.secShopDetails}
                </h3>

                <div className="mt-3 space-y-3">
                  <div>
                    <label
                      htmlFor="editShopName"
                      className="mb-1 block text-xs font-semibold text-stone-700"
                    >
                      {tr.shopNameLabel}
                    </label>
                    <input
                      id="editShopName"
                      type="text"
                      value={editShopName}
                      onChange={(e) => setEditShopName(e.target.value)}
                      className="min-h-[44px] w-full rounded-xl border border-stone-300 px-3 text-sm focus:border-[#14532d] focus:outline-none"
                    />
                  </div>

                  {(!selectedShop.districtId || !selectedShop.areaId) && (
                    <div className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs font-semibold text-amber-900">
                      {tr.legacyShopLocationMissing}
                    </div>
                  )}

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="editShopDistrict"
                        className="mb-1 block text-xs font-semibold text-stone-700"
                      >
                        {tr.shopDistrictLabel}
                      </label>
                      <select
                        id="editShopDistrict"
                        value={editShopDistrictId}
                        onChange={(e) => {
                          const nextDist = e.target.value;
                          setEditShopDistrictId(nextDist);
                          const firstArea = enabledAreas.find(
                            (a) => a.districtId === nextDist
                          );
                          setEditShopAreaId(firstArea?.id || '');
                        }}
                        className="min-h-[44px] w-full rounded-xl border border-stone-300 bg-white px-3 text-sm focus:border-[#14532d] focus:outline-none"
                      >
                        <option value="">{tr.selectDistrictPh}</option>
                        {enabledDistricts.map((d) => (
                          <option key={d.id} value={d.id}>
                            {lang === 'bn' && d.nameBn
                              ? `${d.nameBn} (${d.name})`
                              : d.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label
                        htmlFor="editShopArea"
                        className="mb-1 block text-xs font-semibold text-stone-700"
                      >
                        {tr.shopAreaLabel}
                      </label>
                      <select
                        id="editShopArea"
                        value={editShopAreaId}
                        onChange={(e) => setEditShopAreaId(e.target.value)}
                        disabled={
                          !editShopDistrictId ||
                          editShopDistrictAreas.length === 0
                        }
                        className="min-h-[44px] w-full rounded-xl border border-stone-300 bg-white px-3 text-sm focus:border-[#14532d] focus:outline-none disabled:bg-stone-50"
                      >
                        <option value="">{tr.selectAreaPh}</option>
                        {editShopDistrictAreas.map((a) => (
                          <option key={a.id} value={a.id}>
                            {lang === 'bn' && a.nameBn
                              ? `${a.nameBn} (${a.name})`
                              : a.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="editShopCategory"
                        className="mb-1 block text-xs font-semibold text-stone-700"
                      >
                        {tr.categoryLabel}
                      </label>
                      <select
                        id="editShopCategory"
                        value={editShopCategory}
                        onChange={(e) =>
                          setEditShopCategory(e.target.value as ShopCategory)
                        }
                        className="min-h-[44px] w-full rounded-xl border border-stone-300 bg-white px-3 text-sm focus:border-[#14532d] focus:outline-none"
                      >
                        {SHOP_CATEGORIES.map((c) => (
                          <option key={c} value={c}>
                            {translateCategory(lang, c)}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label
                        htmlFor="editShopDist"
                        className="mb-1 block text-xs font-semibold text-stone-700"
                      >
                        {tr.distanceLabel}
                      </label>
                      <input
                        id="editShopDist"
                        type="number"
                        min={1}
                        max={5000}
                        value={editShopDistance}
                        onChange={(e) => setEditShopDistance(e.target.value)}
                        className="font-mono-nums min-h-[44px] w-full rounded-xl border border-stone-300 px-3 text-sm focus:border-[#14532d] focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="editShopLandmark"
                        className="mb-1 block text-xs font-semibold text-stone-700"
                      >
                        {tr.landmarkOptLabel}
                      </label>
                      <input
                        id="editShopLandmark"
                        type="text"
                        value={editShopLandmark}
                        onChange={(e) => setEditShopLandmark(e.target.value)}
                        placeholder={tr.shopLandmarkPh}
                        className="min-h-[44px] w-full rounded-xl border border-stone-300 px-3 text-sm focus:border-[#14532d] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="editShopDelivery"
                        className="mb-1 block text-xs font-semibold text-stone-700"
                      >
                        {tr.deliveryInfoLabel}
                      </label>
                      <input
                        id="editShopDelivery"
                        type="text"
                        value={editShopDelivery}
                        onChange={(e) => setEditShopDelivery(e.target.value)}
                        placeholder={tr.deliveryInfoPh}
                        className="min-h-[44px] w-full rounded-xl border border-stone-300 px-3 text-sm focus:border-[#14532d] focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="editShopDescription"
                      className="mb-1 block text-xs font-semibold text-stone-700"
                    >
                      {tr.shopDescLabel}
                    </label>
                    <textarea
                      id="editShopDescription"
                      value={editShopDescription}
                      onChange={(e) => setEditShopDescription(e.target.value)}
                      rows={2}
                      placeholder={tr.shopDescPh}
                      className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm focus:border-[#14532d] focus:outline-none"
                    />
                  </div>

                  <ShopPhotoUploader
                    lang={lang}
                    ownerUid={selectedShop.ownerUid || currentUser?.uid}
                    shopId={selectedShop.id}
                    shopName={editShopName || selectedShop.name}
                    category={editShopCategory}
                    isFirestoreBacked={Boolean(
                      selectedShop.source === 'firestore' ||
                        selectedShop.ownerUid
                    )}
                    isAuthenticated={Boolean(currentUser)}
                    photoUrl={editShopPhotoUrl}
                    photoStoragePath={editShopPhotoStoragePath}
                    hasUnsavedChanges={
                      editShopPhotoUrl !==
                      (selectedShop.photoUrl || selectedShop.bannerUrl || '')
                    }
                    onChange={({ photoUrl, photoStoragePath }) => {
                      const savedPath = selectedShop.photoStoragePath || '';
                      if (
                        editShopPhotoStoragePath &&
                        editShopPhotoStoragePath !== savedPath &&
                        editShopPhotoStoragePath !== photoStoragePath
                      ) {
                        void deleteShopPhotoFromStorage(
                          editShopPhotoStoragePath
                        );
                      }
                      setEditShopPhotoUrl(photoUrl);
                      setEditShopPhotoStoragePath(photoStoragePath);
                    }}
                    onFeedback={(type, message) =>
                      setShopDetailsBanner({ type, message })
                    }
                  />

                  <label className="flex min-h-[38px] cursor-pointer items-center gap-2 text-xs font-semibold text-stone-800">
                    <input
                      type="checkbox"
                      checked={editShopIsOpen}
                      onChange={(e) => setEditShopIsOpen(e.target.checked)}
                      className="h-4 w-4 accent-[#14532d]"
                    />
                    <span>{tr.shopOpenStatusLabel}</span>
                  </label>

                  <div>
                    <label
                      htmlFor="editShopWhatsapp"
                      className="mb-1 block text-xs font-semibold text-stone-700"
                    >
                      {tr.wa12Label}
                    </label>
                    <input
                      id="editShopWhatsapp"
                      type="tel"
                      inputMode="numeric"
                      autoComplete="off"
                      value={editShopWhatsapp}
                      onChange={(e) => {
                        const cleaned = e.target.value
                          .replace(/\D/g, '')
                          .slice(0, 12);
                        setEditShopWhatsapp(cleaned);
                        setShopDetailsBanner(null);
                      }}
                      onBlur={() =>
                        setEditShopWhatsapp(
                          normalizeIndianWhatsApp(editShopWhatsapp).slice(0, 12)
                        )
                      }
                      placeholder="e.g., 918391812861"
                      className="font-mono-nums min-h-[44px] w-full rounded-xl border border-stone-300 px-3 text-sm focus:border-[#14532d] focus:outline-none"
                    />
                    <WhatsAppHint digits={editShopWhatsapp} />
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="editShopEmail"
                        className="mb-1 block text-xs font-semibold text-stone-700"
                      >
                        {tr.shopEmailOptLabel}
                      </label>
                      <input
                        id="editShopEmail"
                        type="email"
                        value={editShopEmail}
                        onChange={(e) => setEditShopEmail(e.target.value)}
                        placeholder="shop@example.com"
                        className="min-h-[44px] w-full rounded-xl border border-stone-300 px-3 text-sm focus:border-[#14532d] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="editShopNewPin"
                        className="mb-1 block text-xs font-semibold text-stone-700"
                      >
                        {tr.newPinOpt}
                      </label>
                      <input
                        id="editShopNewPin"
                        type="password"
                        inputMode="numeric"
                        maxLength={8}
                        value={editShopNewPin}
                        onChange={(e) =>
                          setEditShopNewPin(
                            e.target.value.replace(/\D/g, '').slice(0, 8)
                          )
                        }
                        placeholder={tr.newPinPh}
                        className="font-mono-nums min-h-[44px] w-full rounded-xl border border-stone-300 px-3 text-sm focus:border-[#14532d] focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() =>
                        onRequestConfirm({
                          message: tr.confirmDeleteShop(selectedShop.name),
                          danger: true,
                          onConfirm: () => void onDeleteShop(selectedShop.id),
                        })
                      }
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-4 text-xs font-bold text-red-700 hover:bg-red-100"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>{tr.deleteShopBtn}</span>
                    </button>

                    <button
                      type="button"
                      disabled={savingShopDetails}
                      onClick={handleSaveShopDetails}
                      className="min-h-[44px] rounded-xl bg-[#14532d] px-5 text-xs font-bold text-white hover:bg-[#0f4022] disabled:opacity-60"
                    >
                      {tr.saveShopDetailsBtn}
                    </button>
                  </div>

                  {shopDetailsBanner && (
                    <div
                      className={`rounded-xl border px-3 py-2 text-xs font-semibold ${
                        shopDetailsBanner.type === 'success'
                          ? 'border-[#14532d]/20 bg-[#eef6f1] text-[#14532d]'
                          : 'border-red-200 bg-red-50 text-red-700'
                      }`}
                    >
                      {shopDetailsBanner.message}
                    </div>
                  )}
                </div>
              </section>

              {/* 2. Add New Product */}
              <section className="rounded-3xl border border-stone-200/90 bg-white p-4 shadow-[0_2px_10px_rgba(17,28,22,0.04)] sm:p-5">
                <h3 className="font-display text-base font-bold text-stone-900">
                  {tr.secAddProduct}
                </h3>

                <div className="mt-3 space-y-3">
                  <div>
                    <label
                      htmlFor="newItemName"
                      className="mb-1 block text-xs font-semibold text-stone-700"
                    >
                      {tr.prodNameLabel}
                    </label>
                    <input
                      id="newItemName"
                      type="text"
                      value={newItemName}
                      onChange={(e) => setNewItemName(e.target.value)}
                      placeholder={tr.prodNamePh}
                      className="min-h-[44px] w-full rounded-xl border border-stone-300 px-3 text-sm focus:border-[#14532d] focus:outline-none"
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="newItemBrand"
                        className="mb-1 block text-xs font-semibold text-stone-700"
                      >
                        {tr.prodBrandLabel}
                      </label>
                      <input
                        id="newItemBrand"
                        type="text"
                        value={newItemBrand}
                        onChange={(e) => setNewItemBrand(e.target.value)}
                        placeholder={tr.prodBrandPh}
                        className="min-h-[44px] w-full rounded-xl border border-stone-300 px-3 text-sm focus:border-[#14532d] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="newItemCategory"
                        className="mb-1 block text-xs font-semibold text-stone-700"
                      >
                        {tr.prodCatLabel}
                      </label>
                      <input
                        id="newItemCategory"
                        list="new-item-cats"
                        type="text"
                        value={newItemCategory}
                        onChange={(e) => setNewItemCategory(e.target.value)}
                        placeholder={tr.prodCatPh}
                        className="min-h-[44px] w-full rounded-xl border border-stone-300 px-3 text-sm focus:border-[#14532d] focus:outline-none"
                      />
                      <datalist id="new-item-cats">
                        {categories.map((c) => (
                          <option key={c.id} value={c.name} />
                        ))}
                      </datalist>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div>
                      <label
                        htmlFor="newItemUnit"
                        className="mb-1 block text-xs font-semibold text-stone-700"
                      >
                        {tr.unitLabel}
                      </label>
                      <input
                        id="newItemUnit"
                        type="text"
                        value={newItemUnit}
                        onChange={(e) => setNewItemUnit(e.target.value)}
                        placeholder={tr.unitPh}
                        className="min-h-[44px] w-full rounded-xl border border-stone-300 px-3 text-sm focus:border-[#14532d] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="newItemPrice"
                        className="mb-1 block text-xs font-semibold text-stone-700"
                      >
                        {tr.priceLabel}
                      </label>
                      <input
                        id="newItemPrice"
                        type="number"
                        min={1}
                        step={1}
                        value={newItemPrice}
                        onChange={(e) => setNewItemPrice(e.target.value)}
                        placeholder={tr.pricePh}
                        className="font-mono-nums min-h-[44px] w-full rounded-xl border border-stone-300 px-3 text-sm focus:border-[#14532d] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="newItemMrp"
                        className="mb-1 block text-xs font-semibold text-stone-700"
                      >
                        {tr.mrpInputLabel}
                      </label>
                      <input
                        id="newItemMrp"
                        type="number"
                        min={0}
                        step={1}
                        value={newItemMrp}
                        onChange={(e) => setNewItemMrp(e.target.value)}
                        placeholder={tr.mrpPh}
                        className="font-mono-nums min-h-[44px] w-full rounded-xl border border-stone-300 px-3 text-sm focus:border-[#14532d] focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="newItemDesc"
                      className="mb-1 block text-xs font-semibold text-stone-700"
                    >
                      {tr.prodDescLabel}
                    </label>
                    <textarea
                      id="newItemDesc"
                      value={newItemDescription}
                      onChange={(e) => setNewItemDescription(e.target.value)}
                      rows={2}
                      placeholder={tr.prodDescPh}
                      className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm focus:border-[#14532d] focus:outline-none"
                    />
                  </div>

                  <ProductImageManager
                    lang={lang}
                    ownerUid={selectedShop.ownerUid || currentUser?.uid}
                    shopId={selectedShop.id}
                    productId={draftProductId}
                    isFirestoreBacked={Boolean(
                      selectedShop.source === 'firestore' ||
                        selectedShop.ownerUid
                    )}
                    isAuthenticated={Boolean(currentUser)}
                    images={newItemImages}
                    onChange={setNewItemImages}
                    onFeedback={(type, message) =>
                      setEditorBanner({ type, message })
                    }
                  />

                  <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs font-semibold text-stone-800">
                    <label className="flex min-h-[38px] cursor-pointer items-center gap-2">
                      <input
                        type="checkbox"
                        checked={newItemInStock}
                        onChange={(e) => setNewItemInStock(e.target.checked)}
                        className="h-4 w-4 accent-[#14532d]"
                      />
                      <span>{tr.inStockCheck}</span>
                    </label>
                    <label className="flex min-h-[38px] cursor-pointer items-center gap-2">
                      <input
                        type="checkbox"
                        checked={newItemPopular}
                        onChange={(e) => setNewItemPopular(e.target.checked)}
                        className="h-4 w-4 accent-[#14532d]"
                      />
                      <span>{tr.isPopularCheck}</span>
                    </label>
                    <label className="flex min-h-[38px] cursor-pointer items-center gap-2">
                      <input
                        type="checkbox"
                        checked={newItemSpecialOffer}
                        onChange={(e) =>
                          setNewItemSpecialOffer(e.target.checked)
                        }
                        className="h-4 w-4 accent-[#14532d]"
                      />
                      <span>{tr.isSpecialOfferCheck}</span>
                    </label>
                  </div>

                  {newItemSpecialOffer && (
                    <div>
                      <label
                        htmlFor="newItemOfferLabel"
                        className="mb-1 block text-xs font-semibold text-stone-700"
                      >
                        {tr.offerLabelInput}
                      </label>
                      <input
                        id="newItemOfferLabel"
                        type="text"
                        value={newItemOfferLabel}
                        onChange={(e) => setNewItemOfferLabel(e.target.value)}
                        placeholder={tr.offerLabelPh}
                        maxLength={40}
                        className="min-h-[40px] w-full rounded-xl border border-stone-300 px-3 text-sm focus:border-[#14532d] focus:outline-none"
                      />
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={addingProduct}
                    onClick={handleAddProduct}
                    className="min-h-[44px] w-full rounded-xl bg-[#14532d] px-4 text-sm font-bold text-white hover:bg-[#0f4022] disabled:opacity-60"
                  >
                    {tr.addProductBtn}
                  </button>
                </div>
              </section>

              {editorBanner && (
                <div
                  className={`rounded-xl border px-3.5 py-2.5 text-xs font-semibold ${
                    editorBanner.type === 'success'
                      ? 'border-[#14532d]/20 bg-[#eef6f1] text-[#14532d]'
                      : editorBanner.type === 'error'
                        ? 'border-red-200 bg-red-50 text-red-700'
                        : 'border-blue-200 bg-blue-50 text-blue-800'
                  }`}
                >
                  {editorBanner.message}
                </div>
              )}

              {/* 3. Edit / Delete Products */}
              <section className="space-y-3">
                <h3 className="font-display text-base font-bold text-stone-900">
                  {tr.secEditProducts(selectedShop.items.length)}
                </h3>

                {selectedShop.items.length === 0 ? (
                  <div className="rounded-3xl border border-stone-200/90 bg-white p-6 text-center text-sm text-stone-500">
                    {tr.noProductsYet}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    {selectedShop.items.map((item) => (
                      <EditorProductRow
                        key={item.id}
                        lang={lang}
                        item={item}
                        shop={selectedShop}
                        categories={categories}
                        currentUser={currentUser}
                        onFeedback={(type, message) =>
                          setEditorBanner({ type, message })
                        }
                        onSaveItem={async (updatedItem) => {
                          if (await onUpdateProduct(selectedShop, updatedItem)) {
                            setEditorBanner({
                              type: 'success',
                              message:
                                lang === 'bn'
                                  ? `"${updatedItem.name}" সেভ হয়েছে।`
                                  : `Saved "${updatedItem.name}".`,
                            });
                          }
                        }}
                        onDeleteItem={(target) =>
                          onRequestConfirm({
                            message: tr.confirmDeleteItem(
                              target.name,
                              selectedShop.name
                            ),
                            danger: true,
                            onConfirm: async () => {
                              if (
                                await onDeleteProduct(selectedShop, target.id)
                              ) {
                                setEditorBanner({
                                  type: 'info',
                                  message:
                                    lang === 'bn'
                                      ? `"${target.name}" মুছে ফেলা হয়েছে।`
                                      : `Deleted "${target.name}".`,
                                });
                              }
                            },
                          })
                        }
                      />
                    ))}
                  </div>
                )}
              </section>

              {/* 4. Past Parchi Slips / Order Management */}
              <section ref={historySectionRef} className="space-y-3">
                <h3 className="font-display text-base font-bold text-stone-900">
                  {tr.secOrderHistory}
                </h3>

                <div className="rounded-3xl border border-stone-200/90 bg-white p-4 shadow-[0_2px_10px_rgba(17,28,22,0.04)] sm:p-5">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <label className="flex min-h-[40px] cursor-pointer items-center gap-2 text-xs font-semibold text-stone-700">
                      <input
                        type="checkbox"
                        checked={showAllUnlockedOrders}
                        onChange={(e) =>
                          setShowAllUnlockedOrders(e.target.checked)
                        }
                        className="h-4 w-4 accent-[#14532d]"
                      />
                      <span>{tr.showAllUnlocked}</span>
                    </label>

                    <button
                      type="button"
                      onClick={() =>
                        onRequestConfirm({
                          message: tr.confirmClearHistory,
                          danger: true,
                          onConfirm: async () => {
                            const toDeleteRemote = visibleOrders.filter(
                              (o) => o.syncedToFirestore
                            );
                            for (const ro of toDeleteRemote) {
                              try {
                                await deleteOrderInFirestore(ro.orderId);
                              } catch (err) {
                                setHistoryBanner({
                                  type: 'error',
                                  message: formatFirebaseErrorMessage(
                                    err,
                                    lang,
                                    'delete'
                                  ),
                                });
                              }
                            }
                            const all = loadOrders();
                            const remaining = showAllUnlockedOrders
                              ? all.filter(
                                  (o) => !unlockedShops.includes(o.shopId)
                                )
                              : all.filter((o) => o.shopId !== selectedShop.id);
                            saveOrders(remaining);
                            setLocalOrders(remaining);
                            setHistoryBanner({
                              type: 'info',
                              message: tr.historyCleared,
                            });
                          },
                        })
                      }
                      className="min-h-[40px] rounded-xl border border-red-200 bg-red-50 px-3.5 text-xs font-bold text-red-700 hover:bg-red-100"
                    >
                      {tr.clearHistory}
                    </button>
                  </div>

                  {historyBanner && (
                    <div
                      className={`mb-3 rounded-xl border px-3 py-2 text-xs font-semibold ${
                        historyBanner.type === 'success'
                          ? 'border-[#14532d]/20 bg-[#eef6f1] text-[#14532d]'
                          : historyBanner.type === 'error'
                            ? 'border-red-200 bg-red-50 text-red-700'
                            : 'border-blue-200 bg-blue-50 text-blue-800'
                      }`}
                    >
                      {historyBanner.message}
                    </div>
                  )}

                  {visibleOrders.length === 0 ? (
                    <div className="rounded-xl border border-stone-100 bg-stone-50 p-6 text-center text-xs text-stone-500">
                      {tr.noOrdersYet}
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {visibleOrders.map((order) => {
                        const isExpanded = Boolean(
                          expandedOrderIds[order.orderId]
                        );
                        const itemCount = (order.items || []).reduce(
                          (acc, i) => acc + Number(i.qty || 0),
                          0
                        );
                        const parchiFlag = order.customParchi
                          ? ` + ${tr.customParchiTag}`
                          : '';
                        const channelLabel =
                          order.channel === 'whatsapp'
                            ? tr.channelWa
                            : order.channel === 'copy'
                              ? tr.channelCopy
                              : tr.channelEmail;

                        return (
                          <div
                            key={order.orderId}
                            className="rounded-xl border border-stone-200 bg-[#f6f8f7] p-3.5"
                          >
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="text-sm font-bold text-stone-900">
                                  {order.customerName}{' '}
                                  <span className="font-mono-nums font-normal text-stone-600">
                                    ({order.customerPhone})
                                  </span>
                                </p>
                                <p className="mt-0.5 text-[11px] text-stone-500 font-mono-nums">
                                  {order.orderId} ·{' '}
                                  {formatOrderDate(order.timestamp, lang)} ·{' '}
                                  {channelLabel}
                                </p>
                                <p className="mt-0.5 text-xs text-stone-600">
                                  {order.shopName} · {order.customerLandmark}
                                </p>
                                <p className="mt-1 text-xs font-bold text-stone-900 tabular-nums">
                                  {tr.itemsShort(itemCount)}
                                  {parchiFlag} ·{' '}
                                  {order.totalDisplay || `₹${order.total}`}
                                </p>
                              </div>

                              <select
                                aria-label="Order status"
                                value={order.status || 'placed'}
                                onChange={(e) =>
                                  void handleOrderStatusChange(
                                    order,
                                    e.target.value as OrderStatus
                                  )
                                }
                                className="min-h-[36px] rounded-lg border border-stone-300 bg-white px-2.5 text-xs font-bold text-[#14532d] focus:border-[#14532d] focus:outline-none"
                              >
                                {ORDER_STATUS_FLOW.map((st) => (
                                  <option key={st} value={st}>
                                    {translateOrderStatus(lang, st)}
                                  </option>
                                ))}
                              </select>
                            </div>

                            {isExpanded && (
                              <pre className="mt-2.5 whitespace-pre-wrap rounded-xl border border-dashed border-[#14532d]/25 bg-white p-3 text-xs text-stone-800 font-sans">
                                {order.fullSlip}
                              </pre>
                            )}

                            <div className="mt-3 flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedOrderIds((prev) => ({
                                    ...prev,
                                    [order.orderId]: !prev[order.orderId],
                                  }))
                                }
                                className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-stone-300 bg-white px-2.5 text-xs font-semibold text-stone-800 hover:bg-stone-50"
                              >
                                {isExpanded ? (
                                  <ChevronUp className="h-3.5 w-3.5" />
                                ) : (
                                  <ChevronDown className="h-3.5 w-3.5" />
                                )}
                                <span>
                                  {isExpanded ? tr.hideSlip : tr.viewFullSlip}
                                </span>
                              </button>

                              <button
                                type="button"
                                onClick={async () => {
                                  const ok = await copyTextToClipboard(
                                    order.fullSlip || ''
                                  );
                                  if (ok) {
                                    setHistoryBanner({
                                      type: 'success',
                                      message: tr.slipCopied,
                                    });
                                  }
                                }}
                                className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-stone-300 bg-white px-2.5 text-xs font-semibold text-stone-800 hover:bg-stone-50"
                              >
                                <Copy className="h-3.5 w-3.5" />
                                <span>{tr.copySlipBtn}</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => {
                                  const targetShop =
                                    shops.find((s) => s.id === order.shopId) ||
                                    selectedShop;
                                  const waNumber = normalizeIndianWhatsApp(
                                    targetShop.whatsapp
                                  );
                                  if (
                                    !isValidIndian12DigitWhatsApp(waNumber)
                                  ) {
                                    setHistoryBanner({
                                      type: 'error',
                                      message: tr.errNoValidWa,
                                    });
                                    return;
                                  }
                                  openWhatsAppAnchor(
                                    waNumber,
                                    order.fullSlip || ''
                                  );
                                }}
                                className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[#14532d]/25 bg-[#eef6f1] px-2.5 text-xs font-bold text-[#14532d] hover:bg-[#dff0e5]"
                              >
                                <MessageCircle className="h-3.5 w-3.5" />
                                <span>{tr.reopenWhatsApp}</span>
                              </button>

                              <button
                                type="button"
                                onClick={() =>
                                  onRequestConfirm({
                                    message: tr.confirmDeleteOrder,
                                    danger: true,
                                    onConfirm: async () => {
                                      if (order.syncedToFirestore) {
                                        try {
                                          await deleteOrderInFirestore(
                                            order.orderId
                                          );
                                        } catch (err) {
                                          setHistoryBanner({
                                            type: 'error',
                                            message: formatFirebaseErrorMessage(
                                              err,
                                              lang,
                                              'delete'
                                            ),
                                          });
                                        }
                                      }
                                      const remaining = loadOrders().filter(
                                        (o) => o.orderId !== order.orderId
                                      );
                                      saveOrders(remaining);
                                      setLocalOrders(remaining);
                                    },
                                  })
                                }
                                className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 text-xs font-semibold text-red-700 hover:bg-red-100"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                <span>{tr.deleteBtn}</span>
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </section>
            </div>
          )}
        </>
      )}
    </div>
  );
}
