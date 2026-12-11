import { useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  ArrowRightLeft,
  Bell,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  LocateFixed,
  Lock,
  LogOut,
  MessageCircle,
  Plus,
  ShieldCheck,
  Tag,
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
  acceptShopOwnershipTransferInFirestore,
  cancelShopOwnershipTransferInFirestore,
  cancelShopPinResetInFirestore,
  completeShopPinResetInFirestore,
  deleteOrderInFirestore,
  initiateShopOwnershipTransferInFirestore,
  OwnershipTransferError,
  PinResetError,
  requestShopPinResetOtpInFirestore,
  subscribeIncomingOwnershipTransfers,
  subscribeOutgoingOwnershipTransfers,
  subscribeOwnerOrders,
  updateOrderStatusInFirestore,
  verifyShopPinInFirestore,
  verifyShopPinResetOtpInFirestore,
} from '../services/firestoreService';
import {
  deleteOfferInFirestore,
  saveOfferInFirestore,
  sendInAppNotificationSafe,
  toggleOfferEnabledInFirestore,
} from '../services/marketplaceExtrasService';
import {
  deleteOfferImageFromStorage,
  deleteShopPhotoFromStorage,
  uploadOfferImageToStorage,
} from '../services/storageService';
import {
  Language,
  MarketplaceCategory,
  Offer,
  OfferDiscountType,
  OfferScopeType,
  OrderRecord,
  OrderStatus,
  OwnershipTransfer,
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
import {
  formatCountdown,
  formatIstDateTime,
  formatOfferDiscountBadge,
  fromIstDateTimeLocalInput,
  getOfferTimingState,
  toIstDateTimeLocalInput,
} from '../utils/istTime';
import { requestBrowserCoordinates } from '../utils/locationDetect';
import {
  maskEmailAddress,
  verifyPinAgainstHashRecord,
} from '../utils/pinCrypto';
import { ProductImageManager } from './ProductImageManager';
import { ShopPhotoUploader } from './ShopPhotoUploader';

interface ShopkeeperScreenProps {
  lang: Language;
  shops: Shop[];
  categories: MarketplaceCategory[];
  offers?: Offer[];
  districts: ServiceDistrict[];
  areas: ServiceArea[];
  selectedLocation: UserSelectedLocation;
  hasRemoteLocations: boolean;
  unlockedShops: string[];
  editorShopId: string | null;
  initialShowOnboarding: boolean;
  currentUser: User | null;
  isAdmin: boolean;
  adminOwnerEmailByUid?: Record<string, string>;
  localOnlyCount: number;
  onSignInGoogle: () => Promise<void>;
  onOpenProfile?: () => void;
  onSignOutGoogle: () => Promise<void>;
  onSyncLocalShops: () => Promise<SyncLocalResult>;
  onSelectEditorShop: (shopId: string | null) => void;
  onUnlockShop: (shopId: string) => void;
  onLockShop: (shopId: string) => void;
  onOpenNotifications?: () => void;
  onShopPinResetSuccess?: (shopId: string) => void;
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
  offers = [],
  districts,
  areas,
  selectedLocation,
  hasRemoteLocations,
  unlockedShops,
  editorShopId,
  initialShowOnboarding,
  currentUser,
  isAdmin,
  adminOwnerEmailByUid = {},
  localOnlyCount,
  onSignInGoogle,
  onOpenProfile,
  onSignOutGoogle,
  onSyncLocalShops,
  onSelectEditorShop,
  onUnlockShop,
  onLockShop,
  onOpenNotifications,
  onShopPinResetSuccess,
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
  const myShops = useMemo(
    () =>
      shops.filter((s) =>
        s.ownerUid
          ? Boolean(currentUser?.uid && s.ownerUid === currentUser.uid)
          : !s.draftOwnerUid ||
            (currentUser?.uid ? s.draftOwnerUid === currentUser.uid : false)
      ),
    [shops, currentUser?.uid]
  );
  const hasShops = myShops.length > 0;
  const otherOwnedShops = useMemo(
    () =>
      isAdmin
        ? shops.filter((s) =>
            Boolean(s.ownerUid && s.ownerUid !== currentUser?.uid)
          )
        : [],
    [isAdmin, shops, currentUser?.uid]
  );
  const myShopsUnlockedCount = useMemo(() => {
    const ownedIds = new Set(myShops.map((s) => s.id));
    return unlockedShops.filter((id) => ownedIds.has(id)).length;
  }, [myShops, unlockedShops]);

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
  const [newShopBlockName, setNewShopBlockName] = useState('');
  const [newShopVillageName, setNewShopVillageName] = useState('');
  const [newShopLat, setNewShopLat] = useState('');
  const [newShopLng, setNewShopLng] = useState('');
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

  // Forgot Shop PIN recovery state
  const [forgotPinOpen, setForgotPinOpen] = useState(false);
  const [forgotPinStep, setForgotPinStep] = useState<
    'account' | 'otp' | 'new_pin'
  >('account');
  const [resetEmailConfirm, setResetEmailConfirm] = useState('');
  const [resetOtpInput, setResetOtpInput] = useState('');
  const [resetNewPin, setResetNewPin] = useState('');
  const [resetConfirmPin, setResetConfirmPin] = useState('');
  const [showResetNewPin, setShowResetNewPin] = useState(false);
  const [showResetConfirmPin, setShowResetConfirmPin] = useState(false);
  const [resetMaskedEmail, setResetMaskedEmail] = useState('');
  const [resetDeliveredViaEmail, setResetDeliveredViaEmail] = useState(false);
  const [resetExpiresAtMs, setResetExpiresAtMs] = useState(0);
  const [resetResendCooldownSec, setResetResendCooldownSec] = useState(0);
  const [resetNowTick, setResetNowTick] = useState(() => Date.now());
  const [resetBusy, setResetBusy] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);
  const [pinResetSuccessBanner, setPinResetSuccessBanner] = useState<
    string | null
  >(null);

  // Two-party Ownership Transfer state (incoming & outgoing)
  const [incomingTransfers, setIncomingTransfers] = useState<
    OwnershipTransfer[]
  >([]);
  const [outgoingTransfers, setOutgoingTransfers] = useState<
    OwnershipTransfer[]
  >([]);
  const [transferCodeInputs, setTransferCodeInputs] = useState<
    Record<string, string>
  >({});
  const [transferPinInputs, setTransferPinInputs] = useState<
    Record<string, string>
  >({});
  const [transferPinRequiredByShop, setTransferPinRequiredByShop] = useState<
    Record<string, boolean>
  >({});
  const [transferBusyByShop, setTransferBusyByShop] = useState<
    Record<string, boolean>
  >({});
  const [transferErrorByShop, setTransferErrorByShop] = useState<
    Record<string, string>
  >({});
  const [transferSuccessBanner, setTransferSuccessBanner] = useState<
    string | null
  >(null);

  const [outgoingRecipientEmail, setOutgoingRecipientEmail] = useState('');
  const [outgoingTransferBusy, setOutgoingTransferBusy] = useState(false);
  const [outgoingTransferError, setOutgoingTransferError] = useState<
    string | null
  >(null);
  const [outgoingGeneratedCodes, setOutgoingGeneratedCodes] = useState<
    Record<string, { code: string; toEmail: string }>
  >({});
  const [copiedTransferCode, setCopiedTransferCode] = useState(false);

  // Selected shop edit state (strictly scoped to signed-in owner's shops)
  const selectedShop =
    myShops.find((s) => s.id === editorShopId) || myShops[0] || null;
  const isExactShopOwner = Boolean(
    selectedShop?.ownerUid &&
      currentUser &&
      currentUser.emailVerified &&
      selectedShop.ownerUid === currentUser.uid
  );
  const canManageSelectedShop = selectedShop
    ? !selectedShop.ownerUid || isExactShopOwner
    : false;
  const isUnlocked = selectedShop
    ? unlockedShops.includes(selectedShop.id) && canManageSelectedShop
    : false;

  const [editShopName, setEditShopName] = useState('');
  const [editShopCategory, setEditShopCategory] =
    useState<ShopCategory>('Kirana');
  const [editShopDistrictId, setEditShopDistrictId] = useState('');
  const [editShopAreaId, setEditShopAreaId] = useState('');
  const [editShopBlockName, setEditShopBlockName] = useState('');
  const [editShopVillageName, setEditShopVillageName] = useState('');
  const [editShopLat, setEditShopLat] = useState('');
  const [editShopLng, setEditShopLng] = useState('');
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

  // Shop Timed Offers (IST) state
  const [offerDraftId, setOfferDraftId] = useState(
    () => `offer_${Date.now().toString(36)}`
  );
  const [offerTitle, setOfferTitle] = useState('');
  const [offerTitleBn, setOfferTitleBn] = useState('');
  const [offerScopeType, setOfferScopeType] = useState<OfferScopeType>('shop');
  const [offerProductId, setOfferProductId] = useState('');
  const [offerDiscountType, setOfferDiscountType] =
    useState<OfferDiscountType>('percent');
  const [offerDiscountValue, setOfferDiscountValue] = useState('10');
  const [offerMaxDiscount, setOfferMaxDiscount] = useState('');
  const [offerMinOrder, setOfferMinOrder] = useState('');
  const [offerBadgeText, setOfferBadgeText] = useState('');
  const [offerStartsAt, setOfferStartsAt] = useState(() =>
    toIstDateTimeLocalInput(new Date())
  );
  const [offerEndsAt, setOfferEndsAt] = useState(() =>
    toIstDateTimeLocalInput(new Date(Date.now() + 24 * 60 * 60 * 1000))
  );
  const [offerImageUrl, setOfferImageUrl] = useState('');
  const [offerImageStoragePath, setOfferImageStoragePath] = useState('');
  const [uploadingOfferImg, setUploadingOfferImg] = useState(false);
  const [savingOffer, setSavingOffer] = useState(false);
  const [offerBanner, setOfferBanner] = useState<BannerState | null>(null);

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

  // Real-time incoming & outgoing two-party ownership transfers
  useEffect(() => {
    if (!currentUser || !currentUser.emailVerified || !currentUser.email) {
      setIncomingTransfers([]);
      setOutgoingTransfers([]);
      return;
    }
    const unsubIn = subscribeIncomingOwnershipTransfers(
      currentUser.email,
      setIncomingTransfers,
      (err) => {
        console.warn('Incoming ownership transfers listener:', err.message);
      }
    );
    const unsubOut = subscribeOutgoingOwnershipTransfers(
      currentUser.uid,
      setOutgoingTransfers,
      (err) => {
        console.warn('Outgoing ownership transfers listener:', err.message);
      }
    );
    return () => {
      unsubIn();
      unsubOut();
    };
  }, [currentUser?.uid, currentUser?.email, currentUser?.emailVerified]);

  const activeIncomingTransfers = useMemo(
    () =>
      incomingTransfers.filter(
        (t) =>
          !t.expiresAt || new Date(t.expiresAt).getTime() > Date.now()
      ),
    [incomingTransfers]
  );

  useEffect(() => {
    setPinInput('');
    setPinError(null);
    setForgotPinOpen(false);
    setForgotPinStep('account');
    setResetEmailConfirm('');
    setResetOtpInput('');
    setResetNewPin('');
    setResetConfirmPin('');
    setShowResetNewPin(false);
    setShowResetConfirmPin(false);
    setResetError(null);
    setPinResetSuccessBanner(null);
    setResetResendCooldownSec(0);
    setOutgoingRecipientEmail('');
    setOutgoingTransferError(null);
    setCopiedTransferCode(false);
    setShopDetailsBanner(null);
    setEditorBanner(null);
    setHistoryBanner(null);
    setLocalOrders(loadOrders());

    if (selectedShop) {
      setEditShopName(selectedShop.name);
      setEditShopCategory(selectedShop.category);
      setEditShopDistrictId(selectedShop.districtId || '');
      setEditShopAreaId(selectedShop.areaId || '');
      setEditShopBlockName(selectedShop.blockName || '');
      setEditShopVillageName(selectedShop.villageName || '');
      setEditShopLat(
        typeof selectedShop.lat === 'number' && Number.isFinite(selectedShop.lat)
          ? String(selectedShop.lat)
          : ''
      );
      setEditShopLng(
        typeof selectedShop.lng === 'number' && Number.isFinite(selectedShop.lng)
          ? String(selectedShop.lng)
          : ''
      );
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
      setOfferBanner(null);
      setOfferProductId(selectedShop.items[0]?.id || '');
    }
  }, [selectedShop?.id, isUnlocked]);

  useEffect(() => {
    if (!forgotPinOpen) return;
    if (forgotPinStep !== 'otp' && resetResendCooldownSec <= 0) return;
    const timer = window.setInterval(() => {
      setResetNowTick(Date.now());
      setResetResendCooldownSec((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [forgotPinOpen, forgotPinStep, resetResendCooldownSec]);

  const newShopDistrictAreas = useMemo(
    () => enabledAreas.filter((a) => a.districtId === newShopDistrictId),
    [enabledAreas, newShopDistrictId]
  );

  const editShopDistrictAreas = useMemo(
    () => enabledAreas.filter((a) => a.districtId === editShopDistrictId),
    [enabledAreas, editShopDistrictId]
  );

  const mergedOrders = useMemo(() => {
    const ownedShopIds = new Set(myShops.map((s) => s.id));
    const byId = new Map<string, OrderRecord>();
    for (const lo of localOrders) {
      if (ownedShopIds.has(lo.shopId)) {
        byId.set(lo.orderId, lo);
      }
    }
    for (const ro of remoteOrders) {
      if (ownedShopIds.has(ro.shopId)) {
        byId.set(ro.orderId, ro);
      }
    }
    return Array.from(byId.values()).sort((a, b) =>
      (b.timestamp || '').localeCompare(a.timestamp || '')
    );
  }, [localOrders, remoteOrders, myShops]);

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

    const parsedNewLat = newShopLat.trim() ? Number(newShopLat) : undefined;
    const parsedNewLng = newShopLng.trim() ? Number(newShopLng) : undefined;
    const hasNewCoords =
      parsedNewLat !== undefined &&
      parsedNewLng !== undefined &&
      Number.isFinite(parsedNewLat) &&
      Number.isFinite(parsedNewLng) &&
      parsedNewLat >= -90 &&
      parsedNewLat <= 90 &&
      parsedNewLng >= -180 &&
      parsedNewLng <= 180;

    const newShop: Shop = {
      id: resolvedShopId,
      name: cleanName,
      category: newShopCategory,
      distanceMeters: dist,
      districtId: distObj.id,
      districtName: distObj.name,
      blockName: newShopBlockName.trim() || areaObj.blockName || '',
      areaId: areaObj.id,
      areaName: areaObj.name,
      villageName: newShopVillageName.trim() || areaObj.name,
      ...(hasNewCoords ? { lat: parsedNewLat, lng: parsedNewLng } : {}),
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
      createdByUid: currentUser.uid,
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
      setNewShopBlockName('');
      setNewShopVillageName('');
      setNewShopLat('');
      setNewShopLng('');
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
    setPinResetSuccessBanner(null);
    const entered = pinInput.trim();
    if (!entered) {
      setPinError(tr.errEnterPinFor(selectedShop.name));
      return;
    }

    if (selectedShop.ownerUid || selectedShop.source === 'firestore') {
      if (!currentUser) {
        setPinError(tr.errSignInToUnlock(selectedShop.name));
        return;
      }
      if (!canManageSelectedShop) {
        setPinError(tr.ownerMismatchNote);
        return;
      }

      setVerifyingPin(true);
      try {
        const valid = await verifyShopPinInFirestore(selectedShop.id, entered);
        if (valid) {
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

    let localMatched = false;
    if (selectedShop.pinHash && selectedShop.pinSalt) {
      localMatched = await verifyPinAgainstHashRecord(
        entered,
        selectedShop.pinHash,
        selectedShop.pinSalt
      );
    } else if (selectedShop.pin) {
      localMatched = entered === String(selectedShop.pin);
    }

    if (localMatched) {
      setPinError(null);
      setPinInput('');
      onUnlockShop(selectedShop.id);
    } else {
      setPinError(tr.errWrongPinFor(selectedShop.name));
    }
  }

  function formatPinResetError(err: unknown): string {
    if (err instanceof PinResetError) {
      switch (err.code) {
        case 'auth-required':
          return tr.forgotPinSignInErr;
        case 'email-unverified':
          return tr.forgotPinUnverifiedErr;
        case 'not-owner':
          return tr.forgotPinNotOwnerErr(selectedShop?.name || '');
        case 'email-mismatch':
          return tr.forgotPinErrEmailMismatch;
        case 'cooldown':
          return tr.forgotPinErrCooldown;
        case 'expired':
          return tr.forgotPinErrExpired;
        case 'too-many-attempts':
          return tr.forgotPinErrTooMany;
        case 'no-challenge':
        case 'invalid-state':
          return tr.forgotPinErrNoChallenge;
        case 'invalid-otp':
          return tr.forgotPinOtpPh;
        case 'invalid-pin':
          return tr.errShopPinInvalid;
        default:
          return err.message;
      }
    }
    return formatFirebaseErrorMessage(err, lang, 'write');
  }

  function handleOpenForgotPin() {
    setPinError(null);
    setPinResetSuccessBanner(null);
    setResetError(null);
    setResetOtpInput('');
    setResetNewPin('');
    setResetConfirmPin('');
    setShowResetNewPin(false);
    setShowResetConfirmPin(false);
    setForgotPinStep('account');
    setResetEmailConfirm(currentUser?.email || '');
    setForgotPinOpen(true);
  }

  async function handleBackToPinLogin() {
    if (selectedShop?.ownerUid && currentUser && selectedShop.ownerUid === currentUser.uid) {
      void cancelShopPinResetInFirestore(selectedShop.id);
    }
    setForgotPinOpen(false);
    setForgotPinStep('account');
    setResetOtpInput('');
    setResetNewPin('');
    setResetConfirmPin('');
    setResetError(null);
  }

  async function handleRequestPinResetOtp() {
    if (!selectedShop || !isExactShopOwner) return;
    const cleanEmail = resetEmailConfirm.trim();
    if (!cleanEmail) {
      setResetError(tr.forgotPinErrEmailMismatch);
      return;
    }
    setResetBusy(true);
    setResetError(null);
    try {
      const res = await requestShopPinResetOtpInFirestore(
        selectedShop.id,
        cleanEmail
      );
      setResetMaskedEmail(res.maskedEmail);
      setResetDeliveredViaEmail(res.deliveredViaEmail);
      setResetExpiresAtMs(res.expiresAtMs);
      setResetNowTick(Date.now());
      setResetResendCooldownSec(30);
      setResetOtpInput('');
      setForgotPinStep('otp');
    } catch (err) {
      setResetError(formatPinResetError(err));
    } finally {
      setResetBusy(false);
    }
  }

  async function handleVerifyPinResetOtp() {
    if (!selectedShop || !isExactShopOwner) return;
    const cleanOtp = resetOtpInput.replace(/\D/g, '').trim();
    if (!/^\d{6}$/.test(cleanOtp)) {
      setResetError(tr.forgotPinOtpPh);
      return;
    }
    setResetBusy(true);
    setResetError(null);
    try {
      const res = await verifyShopPinResetOtpInFirestore(
        selectedShop.id,
        cleanOtp
      );
      if (res.verified) {
        setResetOtpInput('');
        setResetNewPin('');
        setResetConfirmPin('');
        setForgotPinStep('new_pin');
      } else if (res.lockedOut) {
        setResetOtpInput('');
        setForgotPinStep('account');
        setResetError(tr.forgotPinErrTooMany);
      } else {
        setResetError(tr.forgotPinErrWrongOtp(res.remainingAttempts ?? 0));
      }
    } catch (err) {
      const msg = formatPinResetError(err);
      setResetError(msg);
      if (
        err instanceof PinResetError &&
        (err.code === 'expired' ||
          err.code === 'too-many-attempts' ||
          err.code === 'no-challenge')
      ) {
        setForgotPinStep('account');
      }
    } finally {
      setResetBusy(false);
    }
  }

  async function handleSaveResetNewPin() {
    if (!selectedShop || !isExactShopOwner) return;
    const cleanNew = resetNewPin.trim();
    const cleanConfirm = resetConfirmPin.trim();
    if (!/^\d{4,8}$/.test(cleanNew)) {
      setResetError(tr.errShopPinInvalid);
      return;
    }
    if (cleanNew !== cleanConfirm) {
      setResetError(tr.forgotPinMismatchErr);
      return;
    }

    setResetBusy(true);
    setResetError(null);
    try {
      await completeShopPinResetInFirestore(selectedShop.id, cleanNew);
      onShopPinResetSuccess?.(selectedShop.id);
      setPinInput('');
      setPinError(null);
      setForgotPinOpen(false);
      setForgotPinStep('account');
      setResetOtpInput('');
      setResetNewPin('');
      setResetConfirmPin('');
      setPinResetSuccessBanner(tr.forgotPinSuccessBanner(selectedShop.name));
    } catch (err) {
      setResetError(formatPinResetError(err));
      if (
        err instanceof PinResetError &&
        (err.code === 'expired' ||
          err.code === 'no-challenge' ||
          err.code === 'invalid-state')
      ) {
        setForgotPinStep('account');
      }
    } finally {
      setResetBusy(false);
    }
  }

  function formatTransferError(err: unknown): string {
    if (err instanceof OwnershipTransferError) {
      switch (err.code) {
        case 'auth-required':
          return tr.transferAuthRequiredErr;
        case 'email-unverified':
          return tr.transferEmailUnverifiedErr;
        case 'not-owner':
          return tr.transferNotOwnerErr;
        case 'not-recipient':
          return tr.transferNotRecipientErr;
        case 'expired':
          return tr.transferExpiredErr;
        case 'not-found':
          return tr.transferNotFoundErr;
        case 'too-many-attempts':
          return tr.forgotPinErrTooMany;
        case 'same-account':
          return tr.transferSameAccountErr;
        case 'invalid-email':
          return tr.transferInvalidEmailErr;
        case 'invalid-pin':
          return tr.errShopPinInvalid;
        default:
          return err.message;
      }
    }
    return formatFirebaseErrorMessage(err, lang, 'write');
  }

  async function handleInitiateTransfer() {
    if (!selectedShop || !isExactShopOwner) return;
    const cleanTarget = outgoingRecipientEmail.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanTarget)) {
      setOutgoingTransferError(tr.transferInvalidEmailErr);
      return;
    }
    if (
      currentUser?.email &&
      cleanTarget === currentUser.email.trim().toLowerCase()
    ) {
      setOutgoingTransferError(tr.transferSameAccountErr);
      return;
    }

    setOutgoingTransferBusy(true);
    setOutgoingTransferError(null);
    setCopiedTransferCode(false);
    try {
      const res = await initiateShopOwnershipTransferInFirestore(
        selectedShop.id,
        cleanTarget
      );
      setOutgoingGeneratedCodes((prev) => ({
        ...prev,
        [selectedShop.id]: { code: res.transferCode, toEmail: res.toEmail },
      }));
      setOutgoingRecipientEmail('');
    } catch (err) {
      setOutgoingTransferError(formatTransferError(err));
    } finally {
      setOutgoingTransferBusy(false);
    }
  }

  async function handleCancelTransfer(shopId: string) {
    setTransferBusyByShop((prev) => ({ ...prev, [shopId]: true }));
    try {
      await cancelShopOwnershipTransferInFirestore(shopId);
      setOutgoingGeneratedCodes((prev) => {
        const copy = { ...prev };
        delete copy[shopId];
        return copy;
      });
      setTransferErrorByShop((prev) => {
        const copy = { ...prev };
        delete copy[shopId];
        return copy;
      });
    } catch (err) {
      setOutgoingTransferError(formatTransferError(err));
    } finally {
      setTransferBusyByShop((prev) => ({ ...prev, [shopId]: false }));
    }
  }

  async function handleAcceptIncomingTransfer(transfer: OwnershipTransfer) {
    const code = (transferCodeInputs[transfer.shopId] || '').trim();
    const fallbackPin = (transferPinInputs[transfer.shopId] || '').trim();
    setTransferBusyByShop((prev) => ({ ...prev, [transfer.shopId]: true }));
    setTransferErrorByShop((prev) => {
      const copy = { ...prev };
      delete copy[transfer.shopId];
      return copy;
    });

    try {
      const res = await acceptShopOwnershipTransferInFirestore(
        transfer.shopId,
        code,
        fallbackPin || undefined
      );
      if (res.transferred) {
        setTransferPinRequiredByShop((prev) => {
          const copy = { ...prev };
          delete copy[transfer.shopId];
          return copy;
        });
        setTransferCodeInputs((prev) => {
          const copy = { ...prev };
          delete copy[transfer.shopId];
          return copy;
        });
        setTransferPinInputs((prev) => {
          const copy = { ...prev };
          delete copy[transfer.shopId];
          return copy;
        });
        setTransferSuccessBanner(tr.incomingTransferSuccess(transfer.shopName));
        onSelectEditorShop(transfer.shopId);
      } else if (res.lockedOut) {
        setTransferErrorByShop((prev) => ({
          ...prev,
          [transfer.shopId]:
            'Too many incorrect transfer code attempts. Ask the owner to generate a new code.',
        }));
      } else {
        setTransferErrorByShop((prev) => ({
          ...prev,
          [transfer.shopId]: tr.forgotPinErrWrongOtp(res.remainingAttempts ?? 0),
        }));
      }
    } catch (err) {
      if (err instanceof OwnershipTransferError && err.code === 'pin-required') {
        setTransferPinRequiredByShop((prev) => ({
          ...prev,
          [transfer.shopId]: true,
        }));
      }
      setTransferErrorByShop((prev) => ({
        ...prev,
        [transfer.shopId]: formatTransferError(err),
      }));
    } finally {
      setTransferBusyByShop((prev) => ({ ...prev, [transfer.shopId]: false }));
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

    const canChangeShopPin = !selectedShop.ownerUid || isExactShopOwner;
    const newPinRaw = canChangeShopPin ? editShopNewPin.trim() : '';
    if (newPinRaw !== '' && !/^\d{4,8}$/.test(newPinRaw)) {
      setShopDetailsBanner({ type: 'error', message: tr.errNewPinInvalid });
      return;
    }

    const previousStoragePath = selectedShop.photoStoragePath || '';
    const parsedEditLat = editShopLat.trim() ? Number(editShopLat) : undefined;
    const parsedEditLng = editShopLng.trim() ? Number(editShopLng) : undefined;
    const hasEditCoords =
      parsedEditLat !== undefined &&
      parsedEditLng !== undefined &&
      Number.isFinite(parsedEditLat) &&
      Number.isFinite(parsedEditLng) &&
      parsedEditLat >= -90 &&
      parsedEditLat <= 90 &&
      parsedEditLng >= -180 &&
      parsedEditLng <= 180;

    const updated: Shop = {
      ...selectedShop,
      name: cleanName,
      category: editShopCategory,
      distanceMeters: dist,
      districtId: distObj.id,
      districtName: distObj.name,
      blockName: editShopBlockName.trim() || areaObj.blockName || '',
      areaId: areaObj.id,
      areaName: areaObj.name,
      villageName: editShopVillageName.trim() || areaObj.name,
      ...(hasEditCoords ? { lat: parsedEditLat, lng: parsedEditLng } : {}),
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
        if (order.customerUid && currentUser) {
          void sendInAppNotificationSafe({
            recipientUid: order.customerUid,
            actorUid: currentUser.uid,
            category: 'order',
            title: `Order ${order.orderId}: ${translateOrderStatus('en', nextStatus)}`,
            titleBn: `অর্ডার ${order.orderId}: ${translateOrderStatus('bn', nextStatus)}`,
            message: `${order.shopName} updated your order status to ${translateOrderStatus('en', nextStatus)}.`,
            messageBn: `${order.shopName} আপনার অর্ডারের অবস্থা "${translateOrderStatus('bn', nextStatus)}" করেছে।`,
            targetScreen: 'orders',
            targetEntityId: order.orderId,
          });
        }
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

  async function handleCreateShopOffer() {
    if (!selectedShop || !isUnlocked) return;
    if (!currentUser || !currentUser.emailVerified) {
      setOfferBanner({
        type: 'error',
        message: tr.signInRequiredToCreateShop,
      });
      return;
    }
    const cleanTitle = offerTitle.trim();
    const numVal = Math.round(Number(offerDiscountValue));
    const startsIso = fromIstDateTimeLocalInput(offerStartsAt);
    const endsIso = fromIstDateTimeLocalInput(offerEndsAt);

    if (!cleanTitle) {
      setOfferBanner({
        type: 'error',
        message: lang === 'bn' ? 'অফারের শিরোনাম লিখুন।' : 'Please enter an offer title.',
      });
      return;
    }
    if (!Number.isFinite(numVal) || numVal <= 0) {
      setOfferBanner({
        type: 'error',
        message: lang === 'bn' ? 'সঠিক ছাড়ের পরিমাণ লিখুন।' : 'Please enter a valid discount value (> 0).',
      });
      return;
    }
    if (offerDiscountType === 'percent' && numVal > 90) {
      setOfferBanner({
        type: 'error',
        message: lang === 'bn' ? 'শতকরা ছাড় ৯০%-এর বেশি হতে পারে না।' : 'Percentage discount must be 90% or less.',
      });
      return;
    }
    if (Date.parse(endsIso) <= Date.parse(startsIso)) {
      setOfferBanner({
        type: 'error',
        message:
          lang === 'bn'
            ? 'শেষের সময় শুরুর সময়ের চেয়ে পরে হতে হবে (IST)।'
            : 'Offer end time must be after start time (IST).',
      });
      return;
    }
    if (offerScopeType === 'product' && !offerProductId) {
      setOfferBanner({
        type: 'error',
        message: lang === 'bn' ? 'একটি পণ্য নির্বাচন করুন।' : 'Select a product for product-specific offer.',
      });
      return;
    }

    const pickedProd =
      offerScopeType === 'product'
        ? selectedShop.items.find((i) => i.id === offerProductId)
        : undefined;

    setSavingOffer(true);
    setOfferBanner(null);
    try {
      await saveOfferInFirestore(
        {
          id: offerDraftId,
          shopId: selectedShop.id,
          shopName: selectedShop.name,
          shopOwnerUid: selectedShop.ownerUid || currentUser.uid,
          scopeType: offerScopeType,
          productId: pickedProd?.id,
          productName: pickedProd?.name,
          title: cleanTitle,
          titleBn: offerTitleBn.trim(),
          badgeText: offerBadgeText.trim(),
          discountType: offerDiscountType,
          discountValue: numVal,
          maxDiscountAmount: offerMaxDiscount.trim()
            ? Math.max(0, Math.round(Number(offerMaxDiscount)))
            : undefined,
          minOrderAmount: offerMinOrder.trim()
            ? Math.max(0, Math.round(Number(offerMinOrder)))
            : undefined,
          startsAt: startsIso,
          endsAt: endsIso,
          enabled: true,
          imageUrl: offerImageUrl,
          imageStoragePath: offerImageStoragePath,
          createdByUid: currentUser.uid,
        },
        false
      );
      setOfferDraftId(`offer_${Date.now().toString(36)}`);
      setOfferTitle('');
      setOfferTitleBn('');
      setOfferBadgeText('');
      setOfferDiscountValue('10');
      setOfferMaxDiscount('');
      setOfferMinOrder('');
      setOfferImageUrl('');
      setOfferImageStoragePath('');
      setOfferBanner({
        type: 'success',
        message:
          lang === 'bn'
            ? `"${cleanTitle}" অফারটি লাইভ হয়েছে!`
            : `Published timed offer "${cleanTitle}"!`,
      });
    } catch (err) {
      setOfferBanner({
        type: 'error',
        message: formatFirebaseErrorMessage(err, lang, 'write'),
      });
    } finally {
      setSavingOffer(false);
    }
  }

  const shopOffers = useMemo(
    () => (selectedShop ? offers.filter((o) => o.shopId === selectedShop.id) : []),
    [offers, selectedShop?.id]
  );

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
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onSignInGoogle}
                className="min-h-[38px] rounded-xl bg-[#14532d] px-4 text-xs font-bold text-white hover:bg-[#0f4022] whitespace-nowrap"
              >
                {tr.signInGoogleBtn}
              </button>
              {onOpenProfile && (
                <button
                  type="button"
                  onClick={onOpenProfile}
                  className="min-h-[38px] rounded-xl border border-stone-300 bg-white px-3 text-xs font-bold text-[#14532d] hover:bg-[#eef6f1] whitespace-nowrap"
                >
                  {tr.emailSignInTab} / {tr.forgotPasswordLink}
                </button>
              )}
            </div>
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

      {transferSuccessBanner && (
        <div className="rounded-xl border border-[#14532d]/25 bg-[#eef6f1] px-4 py-3 text-xs font-semibold text-[#14532d]">
          {transferSuccessBanner}
        </div>
      )}

      {/* Pending Two-Party Ownership Transfer Invites for Signed-In Recipient */}
      {activeIncomingTransfers.length > 0 && (
        <div className="space-y-3">
          {activeIncomingTransfers.map((trf) => {
            const busy = Boolean(transferBusyByShop[trf.shopId]);
            const errMsg = transferErrorByShop[trf.shopId];
            const needsPin = Boolean(transferPinRequiredByShop[trf.shopId]);
            return (
              <section
                key={trf.shopId}
                className="rounded-3xl border-2 border-[#14532d]/30 bg-[#eef6f1] p-4 shadow-xs sm:p-5"
              >
                <div className="flex items-start gap-2.5">
                  <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#14532d] text-white">
                    <ArrowRightLeft className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <h3 className="font-display text-sm font-bold text-stone-900">
                      {tr.incomingTransferTitle}: {trf.shopName}
                    </h3>
                    <p className="mt-0.5 text-xs text-stone-700">
                      {tr.incomingTransferSub(trf.shopName, trf.fromEmail)}
                    </p>
                  </div>
                </div>

                <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={transferCodeInputs[trf.shopId] || ''}
                    onChange={(e) => {
                      const val = e.target.value.replace(/\D/g, '').slice(0, 6);
                      setTransferCodeInputs((prev) => ({
                        ...prev,
                        [trf.shopId]: val,
                      }));
                    }}
                    placeholder={tr.incomingTransferCodePh}
                    className="font-mono-nums min-h-[42px] rounded-xl border border-stone-300 bg-white px-3 text-sm font-bold tracking-widest focus:border-[#14532d] focus:outline-none"
                  />
                  {needsPin && (
                    <input
                      type="password"
                      inputMode="numeric"
                      maxLength={8}
                      value={transferPinInputs[trf.shopId] || ''}
                      onChange={(e) => {
                        const val = e.target.value.replace(/\D/g, '').slice(0, 8);
                        setTransferPinInputs((prev) => ({
                          ...prev,
                          [trf.shopId]: val,
                        }));
                      }}
                      placeholder={tr.incomingTransferNewPinPh}
                      className="font-mono-nums min-h-[42px] rounded-xl border border-stone-300 bg-white px-3 text-sm focus:border-[#14532d] focus:outline-none"
                    />
                  )}
                </div>

                {errMsg && (
                  <div className="mt-2.5 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
                    {errMsg}
                  </div>
                )}

                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleAcceptIncomingTransfer(trf)}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#14532d] px-4 text-xs font-bold text-white hover:bg-[#0f4022] disabled:opacity-60"
                  >
                    {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    <span>{tr.incomingTransferAcceptBtn}</span>
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleCancelTransfer(trf.shopId)}
                    className="min-h-[40px] rounded-xl border border-stone-300 bg-white px-3.5 text-xs font-semibold text-stone-700 hover:bg-stone-50 disabled:opacity-60"
                  >
                    {tr.incomingTransferDeclineBtn}
                  </button>
                </div>
              </section>
            );
          })}
        </div>
      )}

      {/* Onboarding / Empty My Shops Banner */}
      {!hasShops && (
        <div className="space-y-1 rounded-2xl border border-[#14532d]/20 bg-[#eef6f1] px-4 py-3 text-xs text-[#14532d]">
          <p className="font-bold">{tr.myShopsEmptyTitle}</p>
          <p className="text-stone-700">{tr.myShopsEmptySub}</p>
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
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={onSignInGoogle}
                  className="min-h-[36px] rounded-lg bg-[#14532d] px-3.5 text-xs font-bold text-white hover:bg-[#0f4022] whitespace-nowrap"
                >
                  {tr.signInGoogleBtn}
                </button>
                {onOpenProfile && (
                  <button
                    type="button"
                    onClick={onOpenProfile}
                    className="min-h-[36px] rounded-lg border border-amber-300 bg-white px-3 text-xs font-bold text-[#14532d] hover:bg-[#eef6f1] whitespace-nowrap"
                  >
                    {tr.emailSignInTab} / {tr.forgotPasswordLink}
                  </button>
                )}
              </div>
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
                    setNewShopBlockName(firstArea?.blockName || '');
                    setNewShopVillageName(firstArea?.name || '');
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
                  onChange={(e) => {
                    const areaId = e.target.value;
                    setNewShopAreaId(areaId);
                    const pickedArea = enabledAreas.find((a) => a.id === areaId);
                    if (pickedArea) {
                      setNewShopBlockName(pickedArea.blockName || '');
                      setNewShopVillageName(pickedArea.name || '');
                    }
                  }}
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

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-stone-700">
                  {lang === 'bn' ? 'ব্লক / অঞ্চল (ঐচ্ছিক)' : 'Block / Subdivision (optional)'}
                </label>
                <input
                  type="text"
                  value={newShopBlockName}
                  onChange={(e) => setNewShopBlockName(e.target.value)}
                  placeholder="e.g., Sagardighi / Rampurhat"
                  className="min-h-[42px] w-full rounded-xl border border-stone-300 px-3 text-sm focus:border-[#14532d] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-stone-700">
                  {lang === 'bn' ? 'গ্রামের নাম (ঐচ্ছিক)' : 'Village / Para Name (optional)'}
                </label>
                <input
                  type="text"
                  value={newShopVillageName}
                  onChange={(e) => setNewShopVillageName(e.target.value)}
                  placeholder="e.g., Nonanaga"
                  className="min-h-[42px] w-full rounded-xl border border-stone-300 px-3 text-sm focus:border-[#14532d] focus:outline-none"
                />
              </div>
            </div>

            <div className="rounded-xl border border-stone-200 bg-[#f5f8f6] p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-stone-700">
                  {lang === 'bn' ? 'দোকানের আসল GPS স্থানাঙ্ক (ঐচ্ছিক)' : 'Real Store GPS Coordinates (optional, for distance sort)'}
                </span>
                <button
                  type="button"
                  onClick={async () => {
                    const coords = await requestBrowserCoordinates();
                    if (coords) {
                      setNewShopLat(coords.lat.toFixed(6));
                      setNewShopLng(coords.lng.toFixed(6));
                    }
                  }}
                  className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-[#14532d]/30 bg-white px-2.5 text-[11px] font-bold text-[#14532d] hover:bg-[#eef6f1]"
                >
                  <LocateFixed className="h-3.5 w-3.5" />
                  <span>{lang === 'bn' ? 'বর্তমান GPS নিন' : 'Use Current GPS'}</span>
                </button>
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <input
                  type="number"
                  step="any"
                  value={newShopLat}
                  onChange={(e) => setNewShopLat(e.target.value)}
                  placeholder="Latitude (e.g., 24.301)"
                  className="font-mono-nums min-h-[38px] rounded-xl border border-stone-300 bg-white px-3 text-xs focus:border-[#14532d] focus:outline-none"
                />
                <input
                  type="number"
                  step="any"
                  value={newShopLng}
                  onChange={(e) => setNewShopLng(e.target.value)}
                  placeholder="Longitude (e.g., 88.081)"
                  className="font-mono-nums min-h-[38px] rounded-xl border border-stone-300 bg-white px-3 text-xs focus:border-[#14532d] focus:outline-none"
                />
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
              {myShops.map((shop) => {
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
                {tr.shopsUnlockedCount(myShopsUnlockedCount)}
              </span>
            </div>

            {isExactShopOwner && currentUser?.email && (
              <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] font-medium text-[#14532d]">
                <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                <span>
                  {tr.verifiedOwnerLabel}: <strong>{currentUser.email}</strong>
                </span>
                <span className="font-mono-nums text-stone-400">
                  (UID: {selectedShop.ownerUid?.slice(0, 10)}...)
                </span>
              </div>
            )}
          </section>

          {/* Per-Shop PIN Login Card & Forgot Shop PIN Flow */}
          {!isUnlocked ? (
            <section className="rounded-3xl border border-stone-200/90 bg-white p-4 shadow-[0_2px_10px_rgba(17,28,22,0.04)] sm:p-5">
              {!forgotPinOpen ? (
                <>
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

                  {selectedShop.ownerUid && currentUser && !canManageSelectedShop && (
                    <div className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
                      {tr.ownerMismatchNote}
                    </div>
                  )}

                  {pinResetSuccessBanner && (
                    <div className="mt-3 rounded-xl border border-[#14532d]/25 bg-[#eef6f1] px-3 py-2.5 text-xs font-semibold text-[#14532d]">
                      {pinResetSuccessBanner}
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
                        onChange={(e) => {
                          setPinInput(e.target.value);
                          if (pinError) setPinError(null);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') void handlePinUnlock();
                        }}
                        placeholder={tr.enterPinPh}
                        className="font-mono-nums min-h-[44px] w-full rounded-xl border border-stone-300 px-3 text-sm focus:border-[#14532d] focus:outline-none"
                      />
                      <div className="mt-1.5 flex items-center justify-end">
                        <button
                          type="button"
                          onClick={handleOpenForgotPin}
                          className="inline-flex min-h-[32px] items-center gap-1 rounded-lg px-1.5 text-xs font-bold text-[#14532d] underline-offset-2 hover:bg-[#eef6f1] hover:underline"
                        >
                          <KeyRound className="h-3.5 w-3.5" />
                          <span>{tr.forgotShopPinLink}</span>
                        </button>
                      </div>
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
                      className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#14532d] px-4 text-sm font-bold text-white hover:bg-[#0f4022] disabled:opacity-60"
                    >
                      {verifyingPin && (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      )}
                      <span>
                        {verifyingPin ? tr.verifyingPinBtn : tr.unlockThisShop}
                      </span>
                    </button>
                  </div>
                </>
              ) : (
                <div className="space-y-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-[#eef6f1] text-[#14532d]">
                        <KeyRound className="h-4 w-4" />
                      </span>
                      <h3 className="font-display text-base font-bold text-stone-900">
                        {tr.resetShopPinTitle(selectedShop.name)}
                      </h3>
                    </div>
                    <button
                      type="button"
                      disabled={resetBusy}
                      onClick={() => void handleBackToPinLogin()}
                      className="min-h-[36px] rounded-xl border border-stone-300 bg-white px-3 text-xs font-bold text-stone-700 hover:bg-stone-50 disabled:opacity-60"
                    >
                      {tr.backToPinLogin}
                    </button>
                  </div>

                  {!selectedShop.ownerUid ? (
                    <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-xs font-semibold text-amber-900">
                      {tr.forgotPinLocalOnlyErr}
                    </div>
                  ) : !currentUser ? (
                    <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-xs font-semibold text-amber-900">
                      <p>{tr.forgotPinSignInErr}</p>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={onSignInGoogle}
                          className="min-h-[38px] rounded-xl bg-[#14532d] px-4 text-xs font-bold text-white hover:bg-[#0f4022]"
                        >
                          {tr.signInGoogleBtn}
                        </button>
                        {onOpenProfile && (
                          <button
                            type="button"
                            onClick={onOpenProfile}
                            className="min-h-[38px] rounded-xl border border-amber-300 bg-white px-3 text-xs font-bold text-[#14532d] hover:bg-[#eef6f1]"
                          >
                            {tr.emailSignInTab}
                          </button>
                        )}
                      </div>
                    </div>
                  ) : !currentUser.emailVerified ? (
                    <div className="space-y-2.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-xs font-semibold text-red-700">
                      <p>{tr.forgotPinUnverifiedErr}</p>
                      {onOpenProfile && (
                        <button
                          type="button"
                          onClick={onOpenProfile}
                          className="min-h-[36px] rounded-xl border border-red-300 bg-white px-3 text-xs font-bold text-red-700 hover:bg-red-50"
                        >
                          {tr.verifyEmailBtn}
                        </button>
                      )}
                    </div>
                  ) : selectedShop.ownerUid !== currentUser.uid ? (
                    <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-xs font-semibold text-red-700">
                      {tr.forgotPinNotOwnerErr(selectedShop.name)}
                    </div>
                  ) : (
                    <>
                      {/* Step 1: Registered Owner Account Confirmation & OTP Request */}
                      {forgotPinStep === 'account' && (
                        <div className="space-y-3">
                          <div className="flex items-start gap-2.5 rounded-xl border border-[#14532d]/20 bg-[#eef6f1] px-3.5 py-2.5 text-xs text-[#14532d]">
                            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
                            <div>
                              <p className="font-bold">
                                {tr.forgotPinVerifiedAccountLabel}
                              </p>
                              <p className="mt-0.5 font-medium break-all">
                                {currentUser.email}
                              </p>
                            </div>
                          </div>

                          <p className="text-xs text-stone-600">
                            {tr.forgotPinConfirmEmailHint(
                              maskEmailAddress(currentUser.email || '')
                            )}
                          </p>

                          <div>
                            <label
                              htmlFor="forgotPinOwnerEmail"
                              className="mb-1 block text-xs font-semibold text-stone-700"
                            >
                              {tr.forgotPinConfirmEmailLabel}
                            </label>
                            <input
                              id="forgotPinOwnerEmail"
                              type="email"
                              autoComplete="email"
                              value={resetEmailConfirm}
                              onChange={(e) => {
                                setResetEmailConfirm(e.target.value);
                                if (resetError) setResetError(null);
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  void handleRequestPinResetOtp();
                                }
                              }}
                              placeholder={tr.forgotPinEmailPh}
                              className="min-h-[44px] w-full rounded-xl border border-stone-300 px-3 text-sm focus:border-[#14532d] focus:outline-none"
                            />
                          </div>

                          {resetError && (
                            <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
                              {resetError}
                            </div>
                          )}

                          <button
                            type="button"
                            disabled={resetBusy}
                            onClick={() => void handleRequestPinResetOtp()}
                            className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#14532d] px-4 text-sm font-bold text-white hover:bg-[#0f4022] disabled:opacity-60"
                          >
                            {resetBusy && (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            )}
                            <span>
                              {resetBusy
                                ? tr.forgotPinSendingOtpBtn
                                : tr.forgotPinSendOtpBtn}
                            </span>
                          </button>
                        </div>
                      )}

                      {/* Step 2: Enter & Verify 6-Digit OTP */}
                      {forgotPinStep === 'otp' && (
                        <div className="space-y-3">
                          <div className="space-y-2 rounded-xl border border-[#14532d]/20 bg-[#eef6f1] px-3.5 py-2.5 text-xs text-[#14532d]">
                            <p className="font-semibold">
                              {tr.forgotPinOtpSentNotice(
                                resetMaskedEmail ||
                                  maskEmailAddress(currentUser.email || ''),
                                resetDeliveredViaEmail
                              )}
                            </p>
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-mono-nums text-[11px] font-bold">
                                {(() => {
                                  const remSec = Math.max(
                                    0,
                                    Math.floor(
                                      (resetExpiresAtMs - resetNowTick) / 1000
                                    )
                                  );
                                  const mm = String(
                                    Math.floor(remSec / 60)
                                  ).padStart(2, '0');
                                  const ss = String(remSec % 60).padStart(
                                    2,
                                    '0'
                                  );
                                  return tr.forgotPinExpiresIn(`${mm}:${ss}`);
                                })()}
                              </span>
                              {onOpenNotifications && (
                                <button
                                  type="button"
                                  onClick={onOpenNotifications}
                                  className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-[#14532d]/30 bg-white px-2.5 text-[11px] font-bold text-[#14532d] hover:bg-[#f5f8f6]"
                                >
                                  <Bell className="h-3.5 w-3.5" />
                                  <span>{tr.forgotPinOpenAlertsBtn}</span>
                                </button>
                              )}
                            </div>
                          </div>

                          <div>
                            <label
                              htmlFor="forgotPinOtpInput"
                              className="mb-1 block text-xs font-semibold text-stone-700"
                            >
                              {tr.forgotPinOtpLabel}
                            </label>
                            <input
                              id="forgotPinOtpInput"
                              type="text"
                              inputMode="numeric"
                              autoComplete="one-time-code"
                              maxLength={6}
                              value={resetOtpInput}
                              onChange={(e) => {
                                setResetOtpInput(
                                  e.target.value.replace(/\D/g, '').slice(0, 6)
                                );
                                if (resetError) setResetError(null);
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  void handleVerifyPinResetOtp();
                                }
                              }}
                              placeholder={tr.forgotPinOtpPh}
                              className="font-mono-nums min-h-[44px] w-full rounded-xl border border-stone-300 px-3 text-center text-base font-bold tracking-[0.35em] focus:border-[#14532d] focus:outline-none"
                            />
                          </div>

                          {resetError && (
                            <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
                              {resetError}
                            </div>
                          )}

                          <div className="flex flex-col gap-2 sm:flex-row">
                            <button
                              type="button"
                              disabled={resetBusy}
                              onClick={() => void handleVerifyPinResetOtp()}
                              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-[#14532d] px-4 text-sm font-bold text-white hover:bg-[#0f4022] disabled:opacity-60"
                            >
                              {resetBusy && (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              )}
                              <span>
                                {resetBusy
                                  ? tr.forgotPinVerifyingOtpBtn
                                  : tr.forgotPinVerifyOtpBtn}
                              </span>
                            </button>

                            <button
                              type="button"
                              disabled={resetBusy || resetResendCooldownSec > 0}
                              onClick={() => void handleRequestPinResetOtp()}
                              className="min-h-[44px] rounded-xl border border-stone-300 bg-white px-4 text-xs font-bold text-stone-700 hover:bg-stone-50 disabled:opacity-60"
                            >
                              {resetResendCooldownSec > 0
                                ? tr.forgotPinResendWait(resetResendCooldownSec)
                                : tr.forgotPinResendOtpBtn}
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Step 3: Create & Confirm New Shop PIN */}
                      {forgotPinStep === 'new_pin' && (
                        <div className="space-y-3">
                          <div className="flex items-center gap-2 rounded-xl border border-[#14532d]/20 bg-[#eef6f1] px-3.5 py-2.5 text-xs font-semibold text-[#14532d]">
                            <ShieldCheck className="h-4 w-4 shrink-0" />
                            <span>{tr.forgotPinOtpVerifiedNote}</span>
                          </div>

                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <div>
                              <label
                                htmlFor="forgotPinNewInput"
                                className="mb-1 block text-xs font-semibold text-stone-700"
                              >
                                {tr.forgotPinNewPinLabel}
                              </label>
                              <div className="relative">
                                <input
                                  id="forgotPinNewInput"
                                  type={showResetNewPin ? 'text' : 'password'}
                                  inputMode="numeric"
                                  autoComplete="new-password"
                                  maxLength={8}
                                  value={resetNewPin}
                                  onChange={(e) => {
                                    setResetNewPin(
                                      e.target.value
                                        .replace(/\D/g, '')
                                        .slice(0, 8)
                                    );
                                    if (resetError) setResetError(null);
                                  }}
                                  placeholder={tr.forgotPinNewPinPh}
                                  className="font-mono-nums min-h-[44px] w-full rounded-xl border border-stone-300 pl-3 pr-10 text-sm focus:border-[#14532d] focus:outline-none"
                                />
                                <button
                                  type="button"
                                  aria-label={
                                    showResetNewPin ? 'Hide PIN' : 'Show PIN'
                                  }
                                  onClick={() =>
                                    setShowResetNewPin((prev) => !prev)
                                  }
                                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-stone-500 hover:bg-stone-100"
                                >
                                  {showResetNewPin ? (
                                    <EyeOff className="h-4 w-4" />
                                  ) : (
                                    <Eye className="h-4 w-4" />
                                  )}
                                </button>
                              </div>
                            </div>

                            <div>
                              <label
                                htmlFor="forgotPinConfirmInput"
                                className="mb-1 block text-xs font-semibold text-stone-700"
                              >
                                {tr.forgotPinConfirmPinLabel}
                              </label>
                              <div className="relative">
                                <input
                                  id="forgotPinConfirmInput"
                                  type={
                                    showResetConfirmPin ? 'text' : 'password'
                                  }
                                  inputMode="numeric"
                                  autoComplete="new-password"
                                  maxLength={8}
                                  value={resetConfirmPin}
                                  onChange={(e) => {
                                    setResetConfirmPin(
                                      e.target.value
                                        .replace(/\D/g, '')
                                        .slice(0, 8)
                                    );
                                    if (resetError) setResetError(null);
                                  }}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      void handleSaveResetNewPin();
                                    }
                                  }}
                                  placeholder={tr.forgotPinConfirmPinPh}
                                  className="font-mono-nums min-h-[44px] w-full rounded-xl border border-stone-300 pl-3 pr-10 text-sm focus:border-[#14532d] focus:outline-none"
                                />
                                <button
                                  type="button"
                                  aria-label={
                                    showResetConfirmPin
                                      ? 'Hide PIN'
                                      : 'Show PIN'
                                  }
                                  onClick={() =>
                                    setShowResetConfirmPin((prev) => !prev)
                                  }
                                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-stone-500 hover:bg-stone-100"
                                >
                                  {showResetConfirmPin ? (
                                    <EyeOff className="h-4 w-4" />
                                  ) : (
                                    <Eye className="h-4 w-4" />
                                  )}
                                </button>
                              </div>
                            </div>
                          </div>

                          <p className="text-[11px] text-stone-500">
                            {tr.forgotPinInvalidateHint}
                          </p>

                          {resetError && (
                            <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
                              {resetError}
                            </div>
                          )}

                          <button
                            type="button"
                            disabled={resetBusy}
                            onClick={() => void handleSaveResetNewPin()}
                            className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#14532d] px-4 text-sm font-bold text-white hover:bg-[#0f4022] disabled:opacity-60"
                          >
                            {resetBusy && (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            )}
                            <span>
                              {resetBusy
                                ? tr.forgotPinSavingNewBtn
                                : tr.forgotPinSaveNewBtn}
                            </span>
                          </button>
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}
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
                          setEditShopBlockName(firstArea?.blockName || '');
                          setEditShopVillageName(firstArea?.name || '');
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
                        onChange={(e) => {
                          const areaId = e.target.value;
                          setEditShopAreaId(areaId);
                          const picked = enabledAreas.find((a) => a.id === areaId);
                          if (picked) {
                            setEditShopBlockName(picked.blockName || '');
                            setEditShopVillageName(picked.name || '');
                          }
                        }}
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
                      <label className="mb-1 block text-xs font-semibold text-stone-700">
                        {lang === 'bn' ? 'ব্লক / অঞ্চল (ঐচ্ছিক)' : 'Block / Subdivision (optional)'}
                      </label>
                      <input
                        type="text"
                        value={editShopBlockName}
                        onChange={(e) => setEditShopBlockName(e.target.value)}
                        placeholder="e.g., Sagardighi / Rampurhat"
                        className="min-h-[42px] w-full rounded-xl border border-stone-300 px-3 text-sm focus:border-[#14532d] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-stone-700">
                        {lang === 'bn' ? 'গ্রামের নাম (ঐচ্ছিক)' : 'Village / Para Name (optional)'}
                      </label>
                      <input
                        type="text"
                        value={editShopVillageName}
                        onChange={(e) => setEditShopVillageName(e.target.value)}
                        placeholder="e.g., Nonanaga"
                        className="min-h-[42px] w-full rounded-xl border border-stone-300 px-3 text-sm focus:border-[#14532d] focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="rounded-xl border border-stone-200 bg-[#f5f8f6] p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-stone-700">
                        {lang === 'bn' ? 'দোকানের GPS স্থানাঙ্ক (ঐচ্ছিক)' : 'Store GPS Coordinates (optional)'}
                      </span>
                      <button
                        type="button"
                        onClick={async () => {
                          const coords = await requestBrowserCoordinates();
                          if (coords) {
                            setEditShopLat(coords.lat.toFixed(6));
                            setEditShopLng(coords.lng.toFixed(6));
                          }
                        }}
                        className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-[#14532d]/30 bg-white px-2.5 text-[11px] font-bold text-[#14532d] hover:bg-[#eef6f1]"
                      >
                        <LocateFixed className="h-3.5 w-3.5" />
                        <span>{lang === 'bn' ? 'বর্তমান GPS নিন' : 'Use Current GPS'}</span>
                      </button>
                    </div>
                    <div className="mt-2 grid grid-cols-2 gap-2">
                      <input
                        type="number"
                        step="any"
                        value={editShopLat}
                        onChange={(e) => setEditShopLat(e.target.value)}
                        placeholder="Latitude"
                        className="font-mono-nums min-h-[38px] rounded-xl border border-stone-300 bg-white px-3 text-xs focus:border-[#14532d] focus:outline-none"
                      />
                      <input
                        type="number"
                        step="any"
                        value={editShopLng}
                        onChange={(e) => setEditShopLng(e.target.value)}
                        placeholder="Longitude"
                        className="font-mono-nums min-h-[38px] rounded-xl border border-stone-300 bg-white px-3 text-xs focus:border-[#14532d] focus:outline-none"
                      />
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
                    {(!selectedShop.ownerUid || isExactShopOwner) && (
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
                    )}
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

              {/* 1B. Ownership & Multi-Device Access + Owner-Authorized Transfer */}
              {isExactShopOwner && selectedShop.ownerUid && (
                <section className="rounded-3xl border border-stone-200/90 bg-white p-4 shadow-[0_2px_10px_rgba(17,28,22,0.04)] sm:p-5">
                  <div className="flex items-start gap-2.5">
                    <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#eef6f1] text-[#14532d]">
                      <ArrowRightLeft className="h-4 w-4" />
                    </span>
                    <div>
                      <h3 className="font-display text-base font-bold text-stone-900">
                        {tr.transferOwnershipTitle}
                      </h3>
                      <p className="mt-0.5 text-xs text-stone-600">
                        {tr.shopAccountSyncNote}
                      </p>
                    </div>
                  </div>

                  <div className="mt-3 rounded-xl border border-[#14532d]/20 bg-[#eef6f1] px-3.5 py-2.5 text-xs text-[#14532d]">
                    <p className="font-bold">
                      {tr.verifiedOwnerLabel}: {currentUser?.email}
                    </p>
                    <p className="mt-0.5 font-mono-nums text-[11px] text-stone-700">
                      Owner UID: {selectedShop.ownerUid}
                      {selectedShop.createdByUid
                        ? ` · Creator UID: ${selectedShop.createdByUid}`
                        : ''}
                    </p>
                  </div>

                  {(() => {
                    const activeOutgoing = outgoingTransfers.find(
                      (t) =>
                        t.shopId === selectedShop.id &&
                        (!t.expiresAt ||
                          new Date(t.expiresAt).getTime() > Date.now())
                    );
                    const generated = outgoingGeneratedCodes[selectedShop.id];

                    if (activeOutgoing) {
                      return (
                        <div className="mt-3 space-y-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-950">
                          <p className="font-semibold">
                            {tr.transferActiveNotice(activeOutgoing.toEmail)}
                          </p>
                          {generated && (
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono-nums rounded-xl border border-amber-300 bg-white px-3 py-1.5 text-base font-bold tracking-[0.25em] text-[#14532d]">
                                {generated.code}
                              </span>
                              <button
                                type="button"
                                onClick={async () => {
                                  const ok = await copyTextToClipboard(
                                    generated.code
                                  );
                                  if (ok) {
                                    setCopiedTransferCode(true);
                                    setTimeout(
                                      () => setCopiedTransferCode(false),
                                      2500
                                    );
                                  }
                                }}
                                className="inline-flex min-h-[36px] items-center gap-1 rounded-xl border border-stone-300 bg-white px-3 text-xs font-bold text-stone-800 hover:bg-stone-50"
                              >
                                {copiedTransferCode ? (
                                  <Check className="h-3.5 w-3.5 text-[#14532d]" />
                                ) : (
                                  <Copy className="h-3.5 w-3.5" />
                                )}
                                <span>
                                  {copiedTransferCode
                                    ? tr.transferCodeCopied
                                    : tr.transferCodeCopyBtn}
                                </span>
                              </button>
                            </div>
                          )}
                          <button
                            type="button"
                            disabled={Boolean(
                              transferBusyByShop[selectedShop.id]
                            )}
                            onClick={() =>
                              void handleCancelTransfer(selectedShop.id)
                            }
                            className="min-h-[36px] rounded-xl border border-red-200 bg-white px-3 text-xs font-bold text-red-700 hover:bg-red-50 disabled:opacity-60"
                          >
                            {tr.transferCancelBtn}
                          </button>
                        </div>
                      );
                    }

                    return (
                      <div className="mt-3 space-y-2.5">
                        <p className="text-xs text-stone-600">
                          {tr.transferOwnershipSub}
                        </p>
                        <div className="flex flex-col gap-2 sm:flex-row">
                          <input
                            type="email"
                            value={outgoingRecipientEmail}
                            onChange={(e) => {
                              setOutgoingRecipientEmail(e.target.value);
                              if (outgoingTransferError)
                                setOutgoingTransferError(null);
                            }}
                            placeholder={tr.transferRecipientEmailPh}
                            aria-label={tr.transferRecipientEmailLabel}
                            className="min-h-[42px] flex-1 rounded-xl border border-stone-300 px-3 text-sm focus:border-[#14532d] focus:outline-none"
                          />
                          <button
                            type="button"
                            disabled={outgoingTransferBusy}
                            onClick={() => void handleInitiateTransfer()}
                            className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl bg-[#14532d] px-4 text-xs font-bold text-white hover:bg-[#0f4022] disabled:opacity-60 whitespace-nowrap"
                          >
                            {outgoingTransferBusy && (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            )}
                            <span>
                              {outgoingTransferBusy
                                ? tr.transferGeneratingBtn
                                : tr.transferGenerateCodeBtn}
                            </span>
                          </button>
                        </div>
                        {outgoingTransferError && (
                          <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
                            {outgoingTransferError}
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </section>
              )}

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

              {/* 5. Shop Timed Offers & Discounts (IST) */}
              <section className="space-y-3 rounded-3xl border border-stone-200/90 bg-white p-4 shadow-[0_2px_10px_rgba(17,28,22,0.04)] sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="flex items-center gap-2 font-display text-base font-bold text-stone-900">
                      <Tag className="h-4 w-4 text-[#14532d]" />
                      <span>
                        {lang === 'bn'
                          ? '৫. সময়-সীমিত অফার ও ডিসকাউন্ট (IST)'
                          : '5. Timed Offers & Flash Deals (IST)'}
                      </span>
                    </h3>
                    <p className="mt-0.5 text-xs text-stone-500">
                      {lang === 'bn'
                        ? 'ভারতীয় সময় (IST) অনুযায়ী শুরু ও শেষ সময় দিন। মেয়াদ শেষ হলে স্বয়ংক্রিয়ভাবে বন্ধ হবে।'
                        : 'Schedule shop-wide or product discounts using India Standard Time (IST). Expired offers stop automatically.'}
                    </p>
                  </div>
                </div>

                {selectedShop.ownerUid && (
                  <div className="space-y-3 rounded-2xl border border-stone-200 bg-[#f5f8f6] p-3.5">
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-stone-700">
                          {lang === 'bn' ? 'অফার শিরোনাম *' : 'Offer Title *'}
                        </label>
                        <input
                          type="text"
                          value={offerTitle}
                          onChange={(e) => setOfferTitle(e.target.value)}
                          placeholder="e.g., Evening Fresh Vegetable Deal"
                          className="min-h-[40px] w-full rounded-xl border border-stone-300 bg-white px-3 text-xs focus:border-[#14532d] focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-stone-700">
                          {lang === 'bn' ? 'বাংলা শিরোনাম (ঐচ্ছিক)' : 'Bengali Title (optional)'}
                        </label>
                        <input
                          type="text"
                          value={offerTitleBn}
                          onChange={(e) => setOfferTitleBn(e.target.value)}
                          placeholder="যেমন: সন্ধ্যার তাজা সবজিতে ছাড়"
                          className="min-h-[40px] w-full rounded-xl border border-stone-300 bg-white px-3 text-xs focus:border-[#14532d] focus:outline-none"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-stone-700">
                          {lang === 'bn' ? 'অফারের ধরন' : 'Scope'}
                        </label>
                        <select
                          value={offerScopeType}
                          onChange={(e) =>
                            setOfferScopeType(e.target.value as OfferScopeType)
                          }
                          className="min-h-[40px] w-full rounded-xl border border-stone-300 bg-white px-3 text-xs font-semibold focus:border-[#14532d] focus:outline-none"
                        >
                          <option value="shop">
                            {lang === 'bn' ? 'পুরো দোকান' : 'Entire Shop'}
                          </option>
                          <option value="product" disabled={selectedShop.items.length === 0}>
                            {lang === 'bn' ? 'নির্দিষ্ট পণ্য' : 'Specific Product'}
                          </option>
                        </select>
                      </div>

                      {offerScopeType === 'product' && (
                        <div className="sm:col-span-2">
                          <label className="mb-1 block text-xs font-semibold text-stone-700">
                            {lang === 'bn' ? 'পণ্য নির্বাচন করুন' : 'Select Product'}
                          </label>
                          <select
                            value={offerProductId}
                            onChange={(e) => setOfferProductId(e.target.value)}
                            className="min-h-[40px] w-full rounded-xl border border-stone-300 bg-white px-3 text-xs font-semibold focus:border-[#14532d] focus:outline-none"
                          >
                            {selectedShop.items.map((item) => (
                              <option key={item.id} value={item.id}>
                                {item.name} (₹{item.price})
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-stone-700">
                          {lang === 'bn' ? 'ছাড়ের ধরন' : 'Discount Type'}
                        </label>
                        <select
                          value={offerDiscountType}
                          onChange={(e) =>
                            setOfferDiscountType(e.target.value as OfferDiscountType)
                          }
                          className="min-h-[40px] w-full rounded-xl border border-stone-300 bg-white px-3 text-xs font-semibold focus:border-[#14532d] focus:outline-none"
                        >
                          <option value="percent">% Percentage</option>
                          <option value="flat">₹ Flat Amount</option>
                        </select>
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-stone-700">
                          {offerDiscountType === 'percent' ? 'Discount (%)' : 'Discount (₹)'}
                        </label>
                        <input
                          type="number"
                          min={1}
                          value={offerDiscountValue}
                          onChange={(e) => setOfferDiscountValue(e.target.value)}
                          className="font-mono-nums min-h-[40px] w-full rounded-xl border border-stone-300 bg-white px-3 text-xs focus:border-[#14532d] focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-stone-700">
                          {lang === 'bn' ? 'সর্বোচ্চ ছাড় (₹)' : 'Max Cap (₹ opt)'}
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={offerMaxDiscount}
                          onChange={(e) => setOfferMaxDiscount(e.target.value)}
                          placeholder="e.g., 100"
                          className="font-mono-nums min-h-[40px] w-full rounded-xl border border-stone-300 bg-white px-3 text-xs focus:border-[#14532d] focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-stone-700">
                          {lang === 'bn' ? 'সর্বনিম্ন অর্ডার (₹)' : 'Min Order (₹ opt)'}
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={offerMinOrder}
                          onChange={(e) => setOfferMinOrder(e.target.value)}
                          placeholder="e.g., 199"
                          className="font-mono-nums min-h-[40px] w-full rounded-xl border border-stone-300 bg-white px-3 text-xs focus:border-[#14532d] focus:outline-none"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-stone-700">
                          {lang === 'bn' ? 'শুরু (IST)' : 'Starts (IST)'}
                        </label>
                        <input
                          type="datetime-local"
                          value={offerStartsAt}
                          onChange={(e) => setOfferStartsAt(e.target.value)}
                          className="font-mono-nums min-h-[40px] w-full rounded-xl border border-stone-300 bg-white px-2.5 text-xs focus:border-[#14532d] focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-stone-700">
                          {lang === 'bn' ? 'শেষ (IST)' : 'Ends (IST)'}
                        </label>
                        <input
                          type="datetime-local"
                          value={offerEndsAt}
                          onChange={(e) => setOfferEndsAt(e.target.value)}
                          className="font-mono-nums min-h-[40px] w-full rounded-xl border border-stone-300 bg-white px-2.5 text-xs focus:border-[#14532d] focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-stone-700">
                          {lang === 'bn' ? 'ব্যাজ টেক্সট (ঐচ্ছিক)' : 'Custom Badge (opt)'}
                        </label>
                        <input
                          type="text"
                          value={offerBadgeText}
                          onChange={(e) => setOfferBadgeText(e.target.value)}
                          maxLength={40}
                          placeholder="e.g., Flash 20% Off"
                          className="min-h-[40px] w-full rounded-xl border border-stone-300 bg-white px-3 text-xs focus:border-[#14532d] focus:outline-none"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3 text-xs font-bold text-stone-700 hover:bg-stone-50">
                        <span>
                          {uploadingOfferImg
                            ? lang === 'bn'
                              ? 'আপলোড হচ্ছে...'
                              : 'Uploading...'
                            : offerImageUrl
                              ? lang === 'bn'
                                ? 'ব্যানার বদলান'
                                : 'Replace Offer Image'
                              : lang === 'bn'
                                ? 'অফার ব্যানার (ঐচ্ছিক)'
                                : 'Upload Offer Image (opt)'}
                        </span>
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          className="hidden"
                          disabled={uploadingOfferImg}
                          onChange={async (e) => {
                            const f = e.target.files?.[0];
                            e.target.value = '';
                            if (!f || !currentUser) return;
                            setUploadingOfferImg(true);
                            setOfferBanner(null);
                            try {
                              const prevPath = offerImageStoragePath;
                              const res = await uploadOfferImageToStorage({
                                file: f,
                                ownerUid: selectedShop.ownerUid || currentUser.uid,
                                shopId: selectedShop.id,
                                offerId: offerDraftId,
                                lang,
                              });
                              if (prevPath) {
                                void deleteOfferImageFromStorage(prevPath);
                              }
                              setOfferImageUrl(res.url);
                              setOfferImageStoragePath(res.storagePath);
                            } catch (err) {
                              setOfferBanner({
                                type: 'error',
                                message: formatFirebaseErrorMessage(err, lang, 'upload'),
                              });
                            } finally {
                              setUploadingOfferImg(false);
                            }
                          }}
                        />
                      </label>

                      <button
                        type="button"
                        disabled={savingOffer || uploadingOfferImg}
                        onClick={() => void handleCreateShopOffer()}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#14532d] px-4 text-xs font-bold text-white hover:bg-[#0f4022] disabled:opacity-60"
                      >
                        <Clock className="h-3.5 w-3.5" />
                        <span>
                          {savingOffer
                            ? lang === 'bn'
                              ? 'সেভ হচ্ছে...'
                              : 'Saving...'
                            : lang === 'bn'
                              ? 'অফার প্রকাশ করুন'
                              : 'Publish Timed Offer'}
                        </span>
                      </button>
                    </div>

                    {offerBanner && (
                      <div
                        className={`rounded-xl border px-3 py-2 text-xs font-semibold ${
                          offerBanner.type === 'success'
                            ? 'border-[#14532d]/20 bg-[#eef6f1] text-[#14532d]'
                            : 'border-red-200 bg-red-50 text-red-700'
                        }`}
                      >
                        {offerBanner.message}
                      </div>
                    )}
                  </div>
                )}

                {shopOffers.length === 0 ? (
                  <p className="text-xs text-stone-500">
                    {lang === 'bn'
                      ? 'এই দোকানের কোনো সময়-সীমিত অফার নেই।'
                      : 'No timed offers created for this shop yet.'}
                  </p>
                ) : (
                  <div className="space-y-2">
                    {shopOffers.map((of) => {
                      const st = getOfferTimingState(of);
                      return (
                        <div
                          key={of.id}
                          className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-stone-200 bg-white p-3"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
                              <span
                                className={
                                  st.status === 'active'
                                    ? 'text-[#14532d]'
                                    : st.status === 'expired'
                                      ? 'text-red-700'
                                      : 'text-amber-700'
                                }
                              >
                                {st.status.toUpperCase()}
                              </span>
                              <span className="text-[#15803d]">
                                {formatOfferDiscountBadge(of, lang)}
                              </span>
                              {st.status === 'active' && (
                                <span className="font-mono-nums text-stone-600">
                                  · {formatCountdown(st.remainingMs, lang)}
                                </span>
                              )}
                            </div>
                            <p className="mt-0.5 truncate text-sm font-bold text-stone-900">
                              {lang === 'bn' && of.titleBn ? of.titleBn : of.title}
                              {of.productName ? ` · ${of.productName}` : ''}
                            </p>
                            <p className="text-[11px] text-stone-500">
                              {formatIstDateTime(of.startsAt, lang)} →{' '}
                              {formatIstDateTime(of.endsAt, lang)}
                            </p>
                          </div>

                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                void toggleOfferEnabledInFirestore(
                                  of.id,
                                  !of.enabled
                                )
                              }
                              className="min-h-[34px] rounded-lg border border-stone-300 bg-white px-2.5 text-xs font-semibold text-stone-700 hover:bg-stone-50"
                            >
                              {of.enabled
                                ? lang === 'bn'
                                  ? 'বিরতি দিন'
                                  : 'Pause'
                                : lang === 'bn'
                                  ? 'চালু করুন'
                                  : 'Enable'}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                onRequestConfirm({
                                  message: `Delete offer "${of.title}"?`,
                                  danger: true,
                                  onConfirm: async () => {
                                    await deleteOfferInFirestore(of.id);
                                    if (of.imageStoragePath) {
                                      void deleteOfferImageFromStorage(
                                        of.imageStoragePath
                                      );
                                    }
                                  },
                                })
                              }
                              className="inline-flex min-h-[34px] items-center rounded-lg border border-red-200 bg-red-50 px-2.5 text-red-700 hover:bg-red-100"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            </div>
          )}
        </>
      )}

      {/* Read-Only Admin Ownership Audit (shows shops owned by other verified accounts without allowing admin PIN/secret bypass) */}
      {isAdmin && otherOwnedShops.length > 0 && (
        <section className="rounded-3xl border border-stone-200/90 bg-white p-4 shadow-[0_2px_10px_rgba(17,28,22,0.04)] sm:p-5">
          <div className="flex items-start gap-2.5">
            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-800">
              <ShieldCheck className="h-4 w-4" />
            </span>
            <div>
              <h3 className="font-display text-sm font-bold text-stone-900">
                {tr.adminOwnershipAuditTitle}
              </h3>
              <p className="mt-0.5 text-xs text-stone-600">
                {tr.adminOwnershipAuditSub}
              </p>
            </div>
          </div>

          <div className="mt-3 space-y-2">
            {otherOwnedShops.map((s) => {
              const ownerEmail =
                s.ownerEmail ||
                (s.ownerUid && adminOwnerEmailByUid[s.ownerUid]) ||
                '';
              return (
                <div
                  key={s.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-stone-200 bg-[#f5f8f6] px-3.5 py-2.5 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-bold text-stone-900">{s.name}</p>
                    <p className="text-[11px] text-stone-600">
                      {s.areaName && s.districtName
                        ? `${s.areaName}, ${s.districtName}`
                        : s.category}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-semibold text-[#14532d]">
                      {tr.adminOwnerLabel}:{' '}
                      {ownerEmail || 'Verified Account'}
                    </p>
                    <p className="font-mono-nums text-[10px] text-stone-500">
                      UID: {s.ownerUid}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
