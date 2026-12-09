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
  Upload,
} from 'lucide-react';
import { MAX_RADIUS_METERS } from '../config/appConfig';
import type { SyncLocalResult } from '../App';
import { APP_ADMIN_EMAIL, formatFirebaseErrorMessage } from '../firebase';
import { getTranslator, translateCategory } from '../i18n/translations';
import {
  deleteOrderInFirestore,
  subscribeOwnerOrders,
  verifyShopPinInFirestore,
} from '../services/firestoreService';
import {
  Language,
  OrderRecord,
  ProductItem,
  Shop,
  ShopCategory,
} from '../types/parchi';
import {
  compressImageFile,
  copyTextToClipboard,
  formatOrderDate,
  isValidIndian12DigitWhatsApp,
  loadOrders,
  normalizeIndianWhatsApp,
  openWhatsAppAnchor,
  saveOrders,
} from '../utils/helpers';

interface ShopkeeperScreenProps {
  lang: Language;
  shops: Shop[];
  unlockedShops: string[];
  editorShopId: string | null;
  initialShowOnboarding: boolean;
  currentUser: User | null;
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
      <p className="mt-1 text-[11px] font-semibold text-[#1b5e3a]">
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
  shopName: string;
  onSaveItem: (updatedItem: ProductItem) => Promise<void>;
  onDeleteItem: (item: ProductItem) => void;
  onImageError: (msg: string) => void;
  onImageReady: (msg: string) => void;
}

function EditorProductRow({
  lang,
  item,
  onSaveItem,
  onDeleteItem,
  onImageError,
  onImageReady,
}: EditorProductRowProps) {
  const tr = getTranslator(lang);
  const [name, setName] = useState(item.name);
  const [unit, setUnit] = useState(item.unit);
  const [price, setPrice] = useState(String(item.price));
  const [imageData, setImageData] = useState(item.imageUrl || '');
  const [inStock, setInStock] = useState(item.inStock !== false);
  const [saving, setSaving] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setName(item.name);
    setUnit(item.unit);
    setPrice(String(item.price));
    setImageData(item.imageUrl || '');
    setInStock(item.inStock !== false);
  }, [item]);

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageFile(file, 300, 0.7);
      setImageData(compressed);
      onImageReady(
        lang === 'bn'
          ? 'ছবি কম্প্রেস হয়েছে। সেভ করতে "পরিবর্তন সেভ করুন" ক্লিক করুন।'
          : 'Photo compressed & ready. Click Save Changes to store.'
      );
    } catch (err) {
      onImageError(
        err instanceof Error ? err.message : 'Could not process image.'
      );
    }
  }

  async function handleSave() {
    const cleanName = name.trim();
    const cleanUnit = unit.trim();
    const numPrice = Number(price);

    if (!cleanName || !cleanUnit || !Number.isFinite(numPrice) || numPrice <= 0) {
      onImageError(
        lang === 'bn'
          ? 'সঠিক নাম, ওজন এবং দাম (> ০) দিন।'
          : 'Enter valid Product Name, Unit, and positive Price.'
      );
      return;
    }

    setSaving(true);
    try {
      await onSaveItem({
        ...item,
        name: cleanName,
        unit: cleanUnit,
        price: Math.round(numPrice),
        imageUrl: imageData.trim(),
        inStock,
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="rounded-2xl border border-stone-200 bg-white p-4">
      <div className="space-y-2.5">
        <div>
          <label className="mb-1 block text-xs font-semibold text-stone-700">
            {tr.prodNameLabel}
          </label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="min-h-[42px] w-full rounded-xl border border-stone-300 px-3 text-sm focus:border-[#1b5e3a] focus:outline-none"
          />
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className="mb-1 block text-xs font-semibold text-stone-700">
              {tr.unitLabel}
            </label>
            <input
              type="text"
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
              className="min-h-[42px] w-full rounded-xl border border-stone-300 px-3 text-sm focus:border-[#1b5e3a] focus:outline-none"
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
              className="font-mono-nums min-h-[42px] w-full rounded-xl border border-stone-300 px-3 text-sm focus:border-[#1b5e3a] focus:outline-none"
            />
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold text-stone-700">
            {tr.uploadPhotoLabel}
          </label>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            onChange={handleFileChange}
            className="w-full rounded-xl border border-stone-300 bg-stone-50 px-2.5 py-2 text-xs text-stone-700 file:mr-3 file:rounded-lg file:border-0 file:bg-stone-200 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-stone-800"
          />

          <div className="mt-2 flex items-center gap-3">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-stone-200 bg-stone-50 text-[10px] font-medium text-stone-400">
              {imageData ? (
                <img
                  src={imageData}
                  alt={name}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
              ) : (
                <span>No Photo</span>
              )}
            </div>

            <div className="min-w-0 flex-1 space-y-1.5">
              <input
                type="url"
                value={imageData.startsWith('data:') ? '' : imageData}
                onChange={(e) => setImageData(e.target.value.trim())}
                placeholder={tr.pasteUrlPh}
                className="min-h-[38px] w-full rounded-xl border border-stone-300 px-3 text-xs focus:border-[#1b5e3a] focus:outline-none"
              />
              {imageData && (
                <button
                  type="button"
                  onClick={() => {
                    setImageData('');
                    if (fileRef.current) fileRef.current.value = '';
                  }}
                  className="rounded-lg border border-stone-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-stone-700 hover:bg-stone-50"
                >
                  {tr.removeImage}
                </button>
              )}
            </div>
          </div>
        </div>

        <label className="flex min-h-[40px] cursor-pointer items-center gap-2 text-xs font-semibold text-stone-800">
          <input
            type="checkbox"
            checked={inStock}
            onChange={(e) => setInStock(e.target.checked)}
            className="h-4 w-4 accent-[#1b5e3a]"
          />
          <span>{tr.inStock}</span>
        </label>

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
            className="min-h-[40px] rounded-xl bg-[#14221b] px-4 py-2 text-xs font-bold text-white hover:bg-[#1e3328] disabled:opacity-60"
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
  unlockedShops,
  editorShopId,
  initialShowOnboarding,
  currentUser,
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

  const [showAddShopForm, setShowAddShopForm] = useState(
    () => !hasShops || initialShowOnboarding
  );
  const [syncingLocal, setSyncingLocal] = useState(false);
  const [syncBanner, setSyncBanner] = useState<BannerState | null>(null);

  // Add My Shop form state
  const [newShopName, setNewShopName] = useState('');
  const [newShopCategory, setNewShopCategory] =
    useState<ShopCategory>('Kirana');
  const [newShopDistance, setNewShopDistance] = useState('300');
  const [newShopLandmark, setNewShopLandmark] = useState('');
  const [newShopDelivery, setNewShopDelivery] = useState('');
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
        (selectedShop.ownerUid === currentUser.uid ||
          (currentUser.email === APP_ADMIN_EMAIL &&
            currentUser.emailVerified)))
    : false;
  const isUnlocked = selectedShop
    ? unlockedShops.includes(selectedShop.id) && isOwnerOrAdmin
    : false;

  const [editShopName, setEditShopName] = useState('');
  const [editShopCategory, setEditShopCategory] =
    useState<ShopCategory>('Kirana');
  const [editShopDistance, setEditShopDistance] = useState('300');
  const [editShopLandmark, setEditShopLandmark] = useState('');
  const [editShopDelivery, setEditShopDelivery] = useState('');
  const [editShopWhatsapp, setEditShopWhatsapp] = useState('');
  const [editShopEmail, setEditShopEmail] = useState('');
  const [editShopNewPin, setEditShopNewPin] = useState('');
  const [shopDetailsBanner, setShopDetailsBanner] =
    useState<BannerState | null>(null);
  const [savingShopDetails, setSavingShopDetails] = useState(false);

  // Add new product state
  const [newItemName, setNewItemName] = useState('');
  const [newItemUnit, setNewItemUnit] = useState('');
  const [newItemPrice, setNewItemPrice] = useState('');
  const [newItemImageData, setNewItemImageData] = useState('');
  const [newItemInStock, setNewItemInStock] = useState(true);
  const [addingProduct, setAddingProduct] = useState(false);
  const [editorBanner, setEditorBanner] = useState<BannerState | null>(null);
  const newItemFileRef = useRef<HTMLInputElement>(null);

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
      setEditShopDistance(String(selectedShop.distanceMeters));
      setEditShopLandmark(selectedShop.landmark || '');
      setEditShopDelivery(selectedShop.deliveryInfo || '');
      setEditShopWhatsapp(
        String(selectedShop.whatsapp || '')
          .replace(/\D/g, '')
          .slice(0, 12)
      );
      setEditShopEmail(selectedShop.email || '');
      setEditShopNewPin('');
    }
  }, [selectedShop?.id, isUnlocked]);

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

    setNewShopWhatsapp(normalizedWa.slice(0, 12));

    if (!cleanName) {
      setNewShopBanner({
        type: 'error',
        message: tr.errShopNameEmpty,
      });
      return;
    }
    if (!Number.isFinite(dist) || dist <= 0) {
      setNewShopBanner({
        type: 'error',
        message: tr.errShopDistInvalid,
      });
      return;
    }
    if (!isValidIndian12DigitWhatsApp(normalizedWa)) {
      setNewShopBanner({
        type: 'error',
        message: tr.errShopWaInvalid,
      });
      return;
    }
    if (!/^\d{4,8}$/.test(cleanPin)) {
      setNewShopBanner({
        type: 'error',
        message: tr.errShopPinInvalid,
      });
      return;
    }

    const slug =
      cleanName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'shop';

    const newShop: Shop = {
      id: `${slug}-${Date.now().toString(36)}`,
      name: cleanName,
      category: newShopCategory,
      distanceMeters: dist,
      landmark: newShopLandmark.trim(),
      deliveryInfo: newShopDelivery.trim() || 'Free delivery · 15-20 mins',
      whatsapp: normalizedWa,
      email: newShopEmail.trim(),
      pin: cleanPin,
      items: [],
    };

    setCreatingShop(true);
    try {
      const ok = await onCreateShop(newShop, cleanPin);
      if (!ok) return;

      setNewShopName('');
      setNewShopDistance('300');
      setNewShopLandmark('');
      setNewShopDelivery('');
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
        if (valid || (selectedShop.pin && entered === String(selectedShop.pin))) {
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
    setEditShopWhatsapp(normalizedWa.slice(0, 12));

    if (!cleanName) {
      setShopDetailsBanner({
        type: 'error',
        message: tr.errShopNameEmpty,
      });
      return;
    }
    if (!Number.isFinite(dist) || dist <= 0) {
      setShopDetailsBanner({
        type: 'error',
        message: tr.errShopDistInvalid,
      });
      return;
    }

    if (!isValidIndian12DigitWhatsApp(normalizedWa)) {
      setShopDetailsBanner({
        type: 'error',
        message: tr.errShopWaInvalid,
      });
      return;
    }

    const newPinRaw = editShopNewPin.trim();
    if (newPinRaw !== '' && !/^\d{4,8}$/.test(newPinRaw)) {
      setShopDetailsBanner({
        type: 'error',
        message: tr.errNewPinInvalid,
      });
      return;
    }

    const updated: Shop = {
      ...selectedShop,
      name: cleanName,
      category: editShopCategory,
      distanceMeters: dist,
      landmark: editShopLandmark.trim(),
      deliveryInfo: editShopDelivery.trim() || 'Free delivery · 20 mins',
      whatsapp: normalizedWa,
      email: editShopEmail.trim(),
    };

    setSavingShopDetails(true);
    try {
      if (await onUpdateShopDetails(updated, newPinRaw || undefined)) {
        setEditShopNewPin('');
        setShopDetailsBanner({
          type: 'success',
          message:
            lang === 'bn'
              ? `সেভ হয়েছে! ${updated.name} (${updated.distanceMeters}m) WhatsApp: ${normalizedWa}`
              : `Saved! ${updated.name} (${updated.distanceMeters}m) WhatsApp set to ${normalizedWa}${
                  newPinRaw ? ' & new PIN' : ''
                } and synced for Checkout.`,
        });
      }
    } finally {
      setSavingShopDetails(false);
    }
  }

  async function handleNewItemFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageFile(file, 300, 0.7);
      setNewItemImageData(compressed);
      setEditorBanner(null);
    } catch (err) {
      setEditorBanner({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to load image.',
      });
    }
  }

  async function handleAddProduct() {
    if (!selectedShop || !isUnlocked) return;
    const cleanName = newItemName.trim();
    const cleanUnit = newItemUnit.trim();
    const numPrice = Number(newItemPrice);

    if (!cleanName || !cleanUnit || !Number.isFinite(numPrice) || numPrice <= 0) {
      setEditorBanner({
        type: 'error',
        message: tr.errProductFieldsInvalid,
      });
      return;
    }

    const newItem: ProductItem = {
      id: `item_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      shopId: selectedShop.id,
      ownerUid: selectedShop.ownerUid || currentUser?.uid,
      name: cleanName,
      unit: cleanUnit,
      price: Math.round(numPrice),
      imageUrl: newItemImageData.trim(),
      inStock: newItemInStock,
    };

    setAddingProduct(true);
    try {
      if (await onAddProduct(selectedShop, newItem)) {
        setNewItemName('');
        setNewItemUnit('');
        setNewItemPrice('');
        setNewItemImageData('');
        setNewItemInStock(true);
        if (newItemFileRef.current) newItemFileRef.current.value = '';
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

  const visibleOrders = selectedShop
    ? showAllUnlockedOrders
      ? mergedOrders.filter((o) => unlockedShops.includes(o.shopId))
      : mergedOrders.filter((o) => o.shopId === selectedShop.id)
    : [];

  return (
    <div className="space-y-4">
      {/* Top Bar: Portal Title + Add My Shop Button */}
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-bold text-stone-700">
          {tr.selectYourShop}
        </h2>
        <button
          type="button"
          onClick={() => {
            setNewShopBanner(null);
            setShowAddShopForm((prev) => (!hasShops ? true : !prev));
          }}
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#ffd814] px-3.5 py-2 text-xs font-bold text-stone-900 hover:bg-[#f2ca00] whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" />
          <span>{tr.addNewShopBtn}</span>
        </button>
      </div>

      {/* Firebase Google Auth & Local Sync Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-stone-200 bg-white px-4 py-3 text-xs">
        {currentUser ? (
          <>
            <span className="font-semibold text-[#1b5e3a]">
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
                  className="min-h-[36px] rounded-lg bg-[#1b5e3a] px-3 text-xs font-bold text-white hover:bg-[#14472c] disabled:opacity-60"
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
              className="min-h-[38px] rounded-xl bg-[#14221b] px-4 text-xs font-bold text-white hover:bg-[#1e3328] whitespace-nowrap"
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
              ? 'border-[#cce5cc] bg-[#eef7ee] text-[#1b5e3a]'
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
        <div className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-xs font-medium text-blue-900">
          {tr.noShopsOnboarding}
        </div>
      )}

      {/* Self-Onboarding Card: Add My Shop */}
      {showAddShopForm && (
        <section className="rounded-2xl border border-stone-200 bg-white p-4 sm:p-5">
          <h3 className="text-base font-bold text-stone-900">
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
                className="min-h-[36px] rounded-lg bg-[#14221b] px-3.5 text-xs font-bold text-white hover:bg-[#1e3328] whitespace-nowrap"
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
                className="min-h-[44px] w-full rounded-xl border border-stone-300 px-3 text-sm focus:border-[#1b5e3a] focus:outline-none"
              />
            </div>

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
                  className="min-h-[44px] w-full rounded-xl border border-stone-300 bg-white px-3 text-sm focus:border-[#1b5e3a] focus:outline-none"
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
                  className="font-mono-nums min-h-[44px] w-full rounded-xl border border-stone-300 px-3 text-sm focus:border-[#1b5e3a] focus:outline-none"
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
                  className="min-h-[44px] w-full rounded-xl border border-stone-300 px-3 text-sm focus:border-[#1b5e3a] focus:outline-none"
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
                  className="min-h-[44px] w-full rounded-xl border border-stone-300 px-3 text-sm focus:border-[#1b5e3a] focus:outline-none"
                />
              </div>
            </div>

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
                className="font-mono-nums min-h-[44px] w-full rounded-xl border border-stone-300 px-3 text-sm focus:border-[#1b5e3a] focus:outline-none"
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
                  className="font-mono-nums min-h-[44px] w-full rounded-xl border border-stone-300 px-3 text-sm focus:border-[#1b5e3a] focus:outline-none"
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
                  className="min-h-[44px] w-full rounded-xl border border-stone-300 px-3 text-sm focus:border-[#1b5e3a] focus:outline-none"
                />
              </div>
            </div>

            {newShopBanner && (
              <div
                className={`rounded-xl border px-3 py-2 text-xs font-semibold ${
                  newShopBanner.type === 'error'
                    ? 'border-red-200 bg-red-50 text-red-700'
                    : 'border-[#cce5cc] bg-[#eef7ee] text-[#1b5e3a]'
                }`}
              >
                {newShopBanner.message}
              </div>
            )}

            <div className="flex items-center justify-end gap-2.5 pt-1">
              {hasShops && (
                <button
                  type="button"
                  onClick={() => setShowAddShopForm(false)}
                  className="min-h-[44px] rounded-xl border border-stone-300 bg-white px-4 text-xs font-bold text-stone-700 hover:bg-stone-50"
                >
                  {tr.cancel}
                </button>
              )}
              <button
                type="button"
                disabled={creatingShop}
                onClick={handleCreateShopSubmit}
                className="min-h-[44px] rounded-xl bg-[#1b5e3a] px-5 text-xs font-bold text-white hover:bg-[#14472c] disabled:opacity-60"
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
          <section className="rounded-2xl border border-stone-200 bg-white p-4">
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
              className="min-h-[44px] w-full rounded-xl border border-stone-300 bg-white px-3 text-sm font-medium text-stone-900 focus:border-[#1b5e3a] focus:outline-none"
            >
              {shops.map((shop) => {
                const rangeText =
                  shop.distanceMeters <= MAX_RADIUS_METERS
                    ? `${shop.distanceMeters}m`
                    : `${shop.distanceMeters}m (>1 km hidden)`;
                const statusTag = unlockedShops.includes(shop.id)
                  ? tr.unlocked
                  : tr.pinRequired;
                return (
                  <option key={shop.id} value={shop.id}>
                    {shop.name} ({rangeText}) — {statusTag}
                  </option>
                );
              })}
            </select>

            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span
                className={`inline-flex items-center gap-1.5 font-bold ${
                  isUnlocked ? 'text-[#1b5e3a]' : 'text-red-700'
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
            <section className="rounded-2xl border border-stone-200 bg-white p-4 sm:p-5">
              <h3 className="text-base font-bold text-stone-900">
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
                    className="font-mono-nums min-h-[44px] w-full rounded-xl border border-stone-300 px-3 text-sm focus:border-[#1b5e3a] focus:outline-none"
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
                  className="min-h-[44px] w-full rounded-xl bg-[#14221b] px-4 text-sm font-bold text-white hover:bg-[#1e3328] disabled:opacity-60"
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

              {/* 1. Edit Shop Details, WhatsApp & PIN */}
              <section className="rounded-2xl border border-stone-200 bg-white p-4 sm:p-5">
                <h3 className="text-sm font-bold text-stone-900">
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
                      className="min-h-[44px] w-full rounded-xl border border-stone-300 px-3 text-sm focus:border-[#1b5e3a] focus:outline-none"
                    />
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
                        className="min-h-[44px] w-full rounded-xl border border-stone-300 bg-white px-3 text-sm focus:border-[#1b5e3a] focus:outline-none"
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
                        className="font-mono-nums min-h-[44px] w-full rounded-xl border border-stone-300 px-3 text-sm focus:border-[#1b5e3a] focus:outline-none"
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
                        className="min-h-[44px] w-full rounded-xl border border-stone-300 px-3 text-sm focus:border-[#1b5e3a] focus:outline-none"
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
                        className="min-h-[44px] w-full rounded-xl border border-stone-300 px-3 text-sm focus:border-[#1b5e3a] focus:outline-none"
                      />
                    </div>
                  </div>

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
                      className="font-mono-nums min-h-[44px] w-full rounded-xl border border-stone-300 px-3 text-sm focus:border-[#1b5e3a] focus:outline-none"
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
                        className="min-h-[44px] w-full rounded-xl border border-stone-300 px-3 text-sm focus:border-[#1b5e3a] focus:outline-none"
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
                        className="font-mono-nums min-h-[44px] w-full rounded-xl border border-stone-300 px-3 text-sm focus:border-[#1b5e3a] focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1">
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
                      className="min-h-[44px] rounded-xl bg-[#14221b] px-5 text-xs font-bold text-white hover:bg-[#1e3328] disabled:opacity-60"
                    >
                      {tr.saveShopDetailsBtn}
                    </button>
                  </div>

                  {shopDetailsBanner && (
                    <div
                      className={`rounded-xl border px-3 py-2 text-xs font-semibold ${
                        shopDetailsBanner.type === 'success'
                          ? 'border-[#cce5cc] bg-[#eef7ee] text-[#1b5e3a]'
                          : 'border-red-200 bg-red-50 text-red-700'
                      }`}
                    >
                      {shopDetailsBanner.message}
                    </div>
                  )}
                </div>
              </section>

              {/* 2. Add New Product */}
              <section className="rounded-2xl border border-stone-200 bg-white p-4 sm:p-5">
                <h3 className="text-sm font-bold text-stone-900">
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
                      className="min-h-[44px] w-full rounded-xl border border-stone-300 px-3 text-sm focus:border-[#1b5e3a] focus:outline-none"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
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
                        className="min-h-[44px] w-full rounded-xl border border-stone-300 px-3 text-sm focus:border-[#1b5e3a] focus:outline-none"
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
                        className="font-mono-nums min-h-[44px] w-full rounded-xl border border-stone-300 px-3 text-sm focus:border-[#1b5e3a] focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="newItemFile"
                      className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-stone-700"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      <span>{tr.uploadPhotoLabel}</span>
                    </label>
                    <input
                      ref={newItemFileRef}
                      id="newItemFile"
                      type="file"
                      accept="image/*"
                      onChange={handleNewItemFile}
                      className="w-full rounded-xl border border-stone-300 bg-stone-50 px-2.5 py-2 text-xs text-stone-700 file:mr-3 file:rounded-lg file:border-0 file:bg-stone-200 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-stone-800"
                    />

                    <div className="mt-2 flex items-center gap-3">
                      <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-stone-200 bg-stone-50 text-[10px] font-medium text-stone-400">
                        {newItemImageData ? (
                          <img
                            src={newItemImageData}
                            alt="Preview"
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <span>No Photo</span>
                        )}
                      </div>
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <input
                          type="url"
                          value={
                            newItemImageData.startsWith('data:')
                              ? ''
                              : newItemImageData
                          }
                          onChange={(e) =>
                            setNewItemImageData(e.target.value.trim())
                          }
                          placeholder={tr.pasteUrlPh}
                          className="min-h-[40px] w-full rounded-xl border border-stone-300 px-3 text-xs focus:border-[#1b5e3a] focus:outline-none"
                        />
                        {newItemImageData && (
                          <button
                            type="button"
                            onClick={() => {
                              setNewItemImageData('');
                              if (newItemFileRef.current)
                                newItemFileRef.current.value = '';
                            }}
                            className="rounded-lg border border-stone-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-stone-700 hover:bg-stone-50"
                          >
                            {tr.clearImage}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  <label className="flex min-h-[40px] cursor-pointer items-center gap-2 text-xs font-semibold text-stone-800">
                    <input
                      type="checkbox"
                      checked={newItemInStock}
                      onChange={(e) => setNewItemInStock(e.target.checked)}
                      className="h-4 w-4 accent-[#1b5e3a]"
                    />
                    <span>{tr.inStockCheck}</span>
                  </label>

                  <button
                    type="button"
                    disabled={addingProduct}
                    onClick={handleAddProduct}
                    className="min-h-[44px] w-full rounded-xl bg-[#ffd814] px-4 text-sm font-bold text-stone-900 hover:bg-[#f2ca00] disabled:opacity-60"
                  >
                    {tr.addProductBtn}
                  </button>
                </div>
              </section>

              {editorBanner && (
                <div
                  className={`rounded-xl border px-3.5 py-2.5 text-xs font-semibold ${
                    editorBanner.type === 'success'
                      ? 'border-[#cce5cc] bg-[#eef7ee] text-[#1b5e3a]'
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
                <h3 className="text-sm font-bold text-stone-900">
                  {tr.secEditProducts(selectedShop.items.length)}
                </h3>

                {selectedShop.items.length === 0 ? (
                  <div className="rounded-2xl border border-stone-200 bg-white p-6 text-center text-sm text-stone-500">
                    {tr.noProductsYet}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    {selectedShop.items.map((item) => (
                      <EditorProductRow
                        key={item.id}
                        lang={lang}
                        item={item}
                        shopName={selectedShop.name}
                        onImageError={(msg) =>
                          setEditorBanner({ type: 'error', message: msg })
                        }
                        onImageReady={(msg) =>
                          setEditorBanner({ type: 'info', message: msg })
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

              {/* 4. Past Parchi Slips / Order History */}
              <section ref={historySectionRef} className="space-y-3">
                <h3 className="text-sm font-bold text-stone-900">
                  {tr.secOrderHistory}
                </h3>

                <div className="rounded-2xl border border-stone-200 bg-white p-4">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <label className="flex min-h-[40px] cursor-pointer items-center gap-2 text-xs font-semibold text-stone-700">
                      <input
                        type="checkbox"
                        checked={showAllUnlockedOrders}
                        onChange={(e) =>
                          setShowAllUnlockedOrders(e.target.checked)
                        }
                        className="h-4 w-4 accent-[#1b5e3a]"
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
                          ? 'border-[#cce5cc] bg-[#eef7ee] text-[#1b5e3a]'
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
                            className="rounded-xl border border-stone-200 bg-[#fcfcfa] p-3.5"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="text-sm font-bold text-stone-900">
                                  {order.customerName}{' '}
                                  <span className="font-mono-nums font-normal text-stone-600">
                                    ({order.customerPhone})
                                  </span>
                                </p>
                                <p className="mt-0.5 text-[11px] text-stone-500 font-mono-nums">
                                  {order.orderId} ·{' '}
                                  {formatOrderDate(order.timestamp, lang)}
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

                              <span
                                className={`shrink-0 text-[11px] font-bold ${
                                  order.channel === 'whatsapp'
                                    ? 'text-[#1b5e3a]'
                                    : 'text-blue-700'
                                }`}
                              >
                                {channelLabel}
                              </span>
                            </div>

                            {isExpanded && (
                              <pre className="mt-2.5 whitespace-pre-wrap rounded-xl border border-dashed border-[#d8c88c] bg-[#fffdf4] p-3 text-xs text-stone-800 font-sans">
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
                                className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[#cce5cc] bg-[#eef7ee] px-2.5 text-xs font-bold text-[#1b5e3a] hover:bg-[#dff1e0]"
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
