import { useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import {
  ArrowRight,
  ArrowRightLeft,
  CheckCircle2,
  Clock,
  KeyRound,
  Plus,
  Search,
  ShieldCheck,
  Star,
  Tag,
  Trash2,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import { ORDER_STATUS_FLOW } from '../config/appConfig';
import {
  APP_ADMIN_EMAIL,
  formatFirebaseErrorMessage,
  isPrimaryAdminUser,
} from '../firebase';
import {
  getTranslator,
  translateCategory,
  translateOrderStatus,
} from '../i18n/translations';
import {
  cancelShopOwnershipTransferInFirestore,
  deleteCategoryInFirestore,
  deleteOrderInFirestore,
  deleteProductInFirestore,
  deleteShopInFirestore,
  initiateShopOwnershipTransferInFirestore,
  OwnershipTransferError,
  saveCategoryInFirestore,
  subscribeAllOrdersForAdmin,
  subscribeUsersForAdmin,
  updateOrderStatusInFirestore,
  updateProductInFirestore,
  updateShopByAdminInFirestore,
  updateUserByAdminInFirestore,
} from '../services/firestoreService';
import {
  deleteOfferInFirestore,
  deleteReviewInFirestore,
  saveOfferInFirestore,
  toggleOfferEnabledInFirestore,
} from '../services/marketplaceExtrasService';
import {
  deleteOfferImageFromStorage,
  uploadOfferImageToStorage,
} from '../services/storageService';
import {
  subscribeAllDriversForAdmin,
  subscribeAllVehiclesForAdmin,
} from '../services/transportService';
import {
  AppUserProfile,
  DriverProfile,
  DriverVehicle,
  HomepageConfig,
  Language,
  MarketplaceCategory,
  Offer,
  OfferDiscountType,
  OfferScopeType,
  OrderRecord,
  OrderStatus,
  ProductItem,
  Review,
  ServiceArea,
  ServiceDistrict,
  Shop,
  TransportSettings,
  UserRole,
  VehicleCategory,
} from '../types/parchi';
import { formatOrderDate } from '../utils/helpers';
import {
  formatIstDateTime,
  fromIstDateTimeLocalInput,
  toIstDateTimeLocalInput,
} from '../utils/istTime';
import { AdminLocationManager } from './AdminLocationManager';
import { HomepageManagerPanel } from './HomepageManagerPanel';
import { OfferCountdownBadge } from './OfferCountdownBadge';
import { AdminTransportPanel } from './transport/AdminTransportPanel';

interface AdminDashboardScreenProps {
  lang: Language;
  currentUser: User | null;
  shops: Shop[];
  marketplaceProducts: ProductItem[];
  categories: MarketplaceCategory[];
  districts: ServiceDistrict[];
  areas: ServiceArea[];
  hasRemoteLocations: boolean;
  publishedHomepageConfig: HomepageConfig;
  transportSettings: TransportSettings;
  vehicleCategories: VehicleCategory[];
  offers?: Offer[];
  reviews?: Review[];
  onNotify?: (msg: string, tone?: 'info' | 'error') => void;
  onOpenHomepagePreview: (draft: HomepageConfig) => void;
  onRequestConfirm: (opts: {
    message: string;
    danger?: boolean;
    onConfirm: () => void;
  }) => void;
}

type AdminTab =
  | 'shops'
  | 'products'
  | 'offers'
  | 'reviews'
  | 'orders'
  | 'locations'
  | 'transport'
  | 'users'
  | 'homepage';

export function AdminDashboardScreen({
  lang,
  currentUser,
  shops,
  marketplaceProducts,
  categories,
  districts,
  areas,
  hasRemoteLocations,
  publishedHomepageConfig,
  transportSettings,
  vehicleCategories,
  offers = [],
  reviews = [],
  onNotify,
  onOpenHomepagePreview,
  onRequestConfirm,
}: AdminDashboardScreenProps) {
  const tr = getTranslator(lang);
  const isPrimaryOwner = isPrimaryAdminUser(currentUser);
  const [tab, setTab] = useState<AdminTab>('shops');
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [users, setUsers] = useState<AppUserProfile[]>([]);
  const [drivers, setDrivers] = useState<DriverProfile[]>([]);
  const [vehicles, setVehicles] = useState<DriverVehicle[]>([]);
  const [catName, setCatName] = useState('');
  const [catNameBn, setCatNameBn] = useState('');
  const [banner, setBanner] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  // Admin Timed Offers builder state
  const [offerShopId, setOfferShopId] = useState('');
  const [offerScope, setOfferScope] = useState<OfferScopeType>('shop');
  const [offerProductId, setOfferProductId] = useState('');
  const [offerTitle, setOfferTitle] = useState('');
  const [offerTitleBn, setOfferTitleBn] = useState('');
  const [offerDesc, setOfferDesc] = useState('');
  const [offerBadge, setOfferBadge] = useState('');
  const [offerDiscountType, setOfferDiscountType] =
    useState<OfferDiscountType>('percent');
  const [offerDiscountValue, setOfferDiscountValue] = useState('10');
  const [offerMaxDiscount, setOfferMaxDiscount] = useState('');
  const [offerMinOrder, setOfferMinOrder] = useState('');
  const [offerStartsAtIst, setOfferStartsAtIst] = useState(() =>
    toIstDateTimeLocalInput(new Date())
  );
  const [offerEndsAtIst, setOfferEndsAtIst] = useState(() =>
    toIstDateTimeLocalInput(new Date(Date.now() + 24 * 60 * 60 * 1000))
  );
  const [offerImageUrl, setOfferImageUrl] = useState('');
  const [offerImagePath, setOfferImagePath] = useState('');
  const [offerUploading, setOfferUploading] = useState(false);
  const [offerSaving, setOfferSaving] = useState(false);

  // Admin Reviews moderation state
  const [reviewQuery, setReviewQuery] = useState('');
  const [reviewShopFilter, setReviewShopFilter] = useState('all');

  // Admin Shop Ownership Transfer state
  const [transferShopId, setTransferShopId] = useState<string | null>(null);
  const [transferEmail, setTransferEmail] = useState('');
  const [transferBusy, setTransferBusy] = useState(false);
  const [transferGeneratedByShop, setTransferGeneratedByShop] = useState<
    Record<string, { code: string; toEmail: string }>
  >({});

  useEffect(() => {
    const unsubOrders = subscribeAllOrdersForAdmin(
      (list) => setOrders(list),
      (err) =>
        setBanner({
          type: 'error',
          message: formatFirebaseErrorMessage(err, lang, 'read'),
        })
    );
    const unsubUsers = subscribeUsersForAdmin(
      (list) => setUsers(list),
      (err) =>
        setBanner({
          type: 'error',
          message: formatFirebaseErrorMessage(err, lang, 'read'),
        })
    );
    const unsubDrivers = subscribeAllDriversForAdmin(
      (list) => setDrivers(list),
      (err) =>
        setBanner({
          type: 'error',
          message: formatFirebaseErrorMessage(err, lang, 'read'),
        })
    );
    const unsubVehicles = subscribeAllVehiclesForAdmin(
      (list) => setVehicles(list),
      (err) =>
        setBanner({
          type: 'error',
          message: formatFirebaseErrorMessage(err, lang, 'read'),
        })
    );
    return () => {
      unsubOrders();
      unsubUsers();
      unsubDrivers();
      unsubVehicles();
    };
  }, [lang]);

  const pendingDriversCount = drivers.filter(
    (d) => d.approvalStatus === 'pending'
  ).length;
  const pendingVehiclesCount = vehicles.filter(
    (v) => v.approvalStatus === 'pending'
  ).length;
  const totalPendingTransport = pendingDriversCount + pendingVehiclesCount;

  async function handleShopModeration(
    shop: Shop,
    patch: Parameters<typeof updateShopByAdminInFirestore>[1],
    feedback: string
  ) {
    try {
      await updateShopByAdminInFirestore(shop.id, patch);
      setBanner({ type: 'success', message: feedback });
    } catch (err) {
      setBanner({
        type: 'error',
        message: formatFirebaseErrorMessage(err, lang, 'write'),
      });
    }
  }

  async function handleAdminInitiateTransfer(shop: Shop) {
    const cleanTarget = transferEmail.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanTarget)) {
      setBanner({ type: 'error', message: tr.transferInvalidEmailErr });
      return;
    }
    setTransferBusy(true);
    try {
      const res = await initiateShopOwnershipTransferInFirestore(
        shop.id,
        cleanTarget
      );
      setTransferGeneratedByShop((prev) => ({
        ...prev,
        [shop.id]: { code: res.transferCode, toEmail: res.toEmail },
      }));
      setTransferEmail('');
      setBanner({
        type: 'success',
        message: `Generated 6-digit Transfer Code ${res.transferCode} for "${shop.name}" → ${res.toEmail}.`,
      });
    } catch (err) {
      let message = formatFirebaseErrorMessage(err, lang, 'write');
      if (err instanceof OwnershipTransferError) {
        if (err.code === 'same-account') message = tr.transferSameAccountErr;
        else if (err.code === 'invalid-email') message = tr.transferInvalidEmailErr;
        else if (err.code === 'not-owner') message = tr.transferNotOwnerErr;
        else if (err.code === 'auth-required') message = tr.transferAuthRequiredErr;
        else if (err.code === 'email-unverified') message = tr.transferEmailUnverifiedErr;
        else message = err.message;
      }
      setBanner({ type: 'error', message });
    } finally {
      setTransferBusy(false);
    }
  }

  async function handleAdminCancelTransfer(shopId: string) {
    setTransferBusy(true);
    try {
      await cancelShopOwnershipTransferInFirestore(shopId);
      setTransferGeneratedByShop((prev) => {
        const next = { ...prev };
        delete next[shopId];
        return next;
      });
      setBanner({ type: 'success', message: 'Pending ownership transfer cancelled.' });
    } catch (err) {
      setBanner({
        type: 'error',
        message: formatFirebaseErrorMessage(err, lang, 'delete'),
      });
    } finally {
      setTransferBusy(false);
    }
  }

  async function handleAddCategory() {
    const name = catName.trim();
    if (!name) return;
    try {
      await saveCategoryInFirestore({
        id: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
        name,
        labelBn: catNameBn.trim(),
      });
      setCatName('');
      setCatNameBn('');
      setBanner({
        type: 'success',
        message:
          lang === 'bn'
            ? `"${name}" বিভাগ যোগ করা হয়েছে।`
            : `Category "${name}" saved.`,
      });
    } catch (err) {
      setBanner({
        type: 'error',
        message: formatFirebaseErrorMessage(err, lang, 'write'),
      });
    }
  }

  async function handleToggleProductFlag(
    prod: ProductItem,
    patch: Partial<ProductItem>
  ) {
    if (!prod.shopId) return;
    try {
      await updateProductInFirestore(prod.shopId, { ...prod, ...patch });
      setBanner({
        type: 'success',
        message:
          lang === 'bn'
            ? `"${prod.name}" আপডেট হয়েছে।`
            : `Updated "${prod.name}".`,
      });
    } catch (err) {
      setBanner({
        type: 'error',
        message: formatFirebaseErrorMessage(err, lang, 'write'),
      });
    }
  }

  async function handleAdminOrderStatus(
    orderId: string,
    status: OrderStatus
  ) {
    try {
      await updateOrderStatusInFirestore(orderId, status);
      setBanner({
        type: 'success',
        message: `Order ${orderId} -> ${translateOrderStatus(lang, status)}`,
      });
    } catch (err) {
      setBanner({
        type: 'error',
        message: formatFirebaseErrorMessage(err, lang, 'write'),
      });
    }
  }

  async function handleUserUpdate(
    user: AppUserProfile,
    patch: { role?: UserRole; isBlocked?: boolean }
  ) {
    try {
      await updateUserByAdminInFirestore(user.uid, patch, user.email);
      setBanner({
        type: 'success',
        message: `Updated ${user.email}.`,
      });
    } catch (err) {
      setBanner({
        type: 'error',
        message: formatFirebaseErrorMessage(err, lang, 'write'),
      });
    }
  }

  const effectiveOfferShop =
    shops.find((s) => s.id === (offerShopId || shops[0]?.id)) || null;

  const selectedShopProducts = effectiveOfferShop
    ? effectiveOfferShop.items.length > 0
      ? effectiveOfferShop.items
      : marketplaceProducts.filter((p) => p.shopId === effectiveOfferShop.id)
    : [];

  async function handleUploadOfferBanner(file: File) {
    if (!currentUser || !effectiveOfferShop) return;
    setOfferUploading(true);
    try {
      const tempId = `adm_${Date.now().toString(36)}`;
      const uploaded = await uploadOfferImageToStorage({
        file,
        ownerUid: currentUser.uid,
        shopId: effectiveOfferShop.id,
        offerId: tempId,
        lang,
      });
      if (offerImagePath) {
        void deleteOfferImageFromStorage(offerImagePath);
      }
      setOfferImageUrl(uploaded.url);
      setOfferImagePath(uploaded.storagePath);
    } catch (err) {
      const msg = formatFirebaseErrorMessage(err, lang, 'upload');
      setBanner({ type: 'error', message: msg });
      onNotify?.(msg, 'error');
    } finally {
      setOfferUploading(false);
    }
  }

  async function handleCreateAdminOffer() {
    if (!currentUser || !effectiveOfferShop) {
      setBanner({
        type: 'error',
        message: 'Select a target shop before saving a timed offer.',
      });
      return;
    }
    const title = offerTitle.trim();
    if (!title) {
      setBanner({
        type: 'error',
        message: 'Offer title is required.',
      });
      return;
    }
    const discountVal = Math.round(Number(offerDiscountValue) || 0);
    if (discountVal <= 0) {
      setBanner({
        type: 'error',
        message: 'Discount value must be greater than 0.',
      });
      return;
    }
    if (offerScope === 'product' && !offerProductId) {
      setBanner({
        type: 'error',
        message: 'Select a specific product for product-level offers.',
      });
      return;
    }

    const startsIso = fromIstDateTimeLocalInput(offerStartsAtIst);
    const endsIso = fromIstDateTimeLocalInput(offerEndsAtIst);
    if (Date.parse(endsIso) <= Date.parse(startsIso)) {
      setBanner({
        type: 'error',
        message: 'Offer end time (IST) must be after the start time.',
      });
      return;
    }

    const chosenProd =
      offerScope === 'product'
        ? selectedShopProducts.find((p) => p.id === offerProductId)
        : undefined;

    setOfferSaving(true);
    try {
      await saveOfferInFirestore(
        {
          id: `offer_${effectiveOfferShop.id}_${Date.now().toString(36)}`,
          shopId: effectiveOfferShop.id,
          shopName: effectiveOfferShop.name,
          shopOwnerUid: effectiveOfferShop.ownerUid || currentUser.uid,
          createdByUid: currentUser.uid,
          scopeType: offerScope,
          productId: chosenProd?.id,
          productName: chosenProd?.name,
          title,
          titleBn: offerTitleBn.trim() || undefined,
          description: offerDesc.trim() || undefined,
          badgeText: offerBadge.trim() || undefined,
          discountType: offerDiscountType,
          discountValue: discountVal,
          maxDiscountAmount: Number(offerMaxDiscount) > 0 ? Number(offerMaxDiscount) : undefined,
          minOrderAmount: Number(offerMinOrder) > 0 ? Number(offerMinOrder) : undefined,
          startsAt: startsIso,
          endsAt: endsIso,
          enabled: true,
          imageUrl: offerImageUrl || undefined,
          imageStoragePath: offerImagePath || undefined,
        },
        false
      );
      setOfferTitle('');
      setOfferTitleBn('');
      setOfferDesc('');
      setOfferBadge('');
      setOfferImageUrl('');
      setOfferImagePath('');
      setBanner({
        type: 'success',
        message: `Published timed offer "${title}" for ${effectiveOfferShop.name}.`,
      });
      onNotify?.(`Published timed offer "${title}".`, 'info');
    } catch (err) {
      setBanner({
        type: 'error',
        message: formatFirebaseErrorMessage(err, lang, 'write'),
      });
    } finally {
      setOfferSaving(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* Header Summary */}
      <section className="rounded-3xl border border-stone-200/90 bg-white p-5 shadow-[0_2px_10px_rgba(17,28,22,0.04)]">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
          <div>
            <div className="flex items-center gap-2 text-xs font-bold text-[#14532d]">
              <ShieldCheck className="h-4 w-4" />
              <span>{currentUser?.email}</span>
            </div>
            <h2 className="font-display mt-1 text-lg font-bold text-stone-900 sm:text-xl">
              {tr.adminTitle}
            </h2>
            <p className="text-xs text-stone-500">{tr.adminSub}</p>
          </div>

          <div className="grid grid-cols-2 gap-3 text-center sm:grid-cols-4">
            <div className="rounded-xl border border-stone-200 bg-[#f6f8f7] px-4 py-2.5">
              <p className="font-mono-nums text-base font-extrabold text-stone-900">
                {shops.length}
              </p>
              <p className="text-[11px] text-stone-500">{tr.adminTabShops}</p>
            </div>
            <div className="rounded-xl border border-stone-200 bg-[#f6f8f7] px-4 py-2.5">
              <p className="font-mono-nums text-base font-extrabold text-stone-900">
                {marketplaceProducts.length}
              </p>
              <p className="text-[11px] text-stone-500">Items</p>
            </div>
            <div className="rounded-xl border border-stone-200 bg-[#f6f8f7] px-4 py-2.5">
              <p className="font-mono-nums text-base font-extrabold text-stone-900">
                {orders.length}
              </p>
              <p className="text-[11px] text-stone-500">{tr.adminTabOrders}</p>
            </div>
            <div className="rounded-xl border border-stone-200 bg-[#f6f8f7] px-4 py-2.5">
              <p className="font-mono-nums text-base font-extrabold text-stone-900">
                {users.length}
              </p>
              <p className="text-[11px] text-stone-500">{tr.adminTabUsers}</p>
            </div>
          </div>
        </div>
      </section>

      {/* Urgent Pending Driver / Vehicle Review Notification Banner */}
      {totalPendingTransport > 0 && tab !== 'transport' && (
        <section className="flex flex-col justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 shadow-2xs sm:flex-row sm:items-center">
          <div className="flex items-start gap-2.5">
            <Clock className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
            <div>
              <p className="text-xs font-extrabold uppercase tracking-wide text-amber-900">
                {lang === 'bn'
                  ? `অপেক্ষমান ড্রাইভার ও গাড়ি অনুমোদন: ${pendingDriversCount} জন ড্রাইভার, ${pendingVehiclesCount}টি গাড়ি`
                  : `Pending Transport Reviews: ${pendingDriversCount} Driver${
                      pendingDriversCount === 1 ? '' : 's'
                    }, ${pendingVehiclesCount} Vehicle${
                      pendingVehiclesCount === 1 ? '' : 's'
                    }`}
              </p>
              <p className="mt-0.5 text-xs text-amber-800">
                {lang === 'bn'
                  ? 'অনুমোদন বা বাতিল করতে নিচের বাটনে ক্লিক করে Transport বিভাগে যান।'
                  : 'Open Transport Management to inspect licence documents and approve or reject applications.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setTab('transport')}
            className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-amber-700 px-4 text-xs font-bold text-white transition-colors hover:bg-amber-800"
          >
            <span>
              {lang === 'bn'
                ? 'ড্রাইভার ও গাড়ি যাচাই করুন'
                : 'Review Pending Drivers & Vehicles'}
            </span>
            <ArrowRight className="h-4 w-4" />
          </button>
        </section>
      )}

      {/* Admin Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
        {(
          [
            ['shops', tr.adminTabShops],
            ['locations', tr.adminTabLocations],
            ['products', tr.adminTabProducts],
            [
              'offers',
              offers.length > 0
                ? `${tr.adminTabOffers} (${offers.length})`
                : tr.adminTabOffers,
            ],
            [
              'reviews',
              reviews.length > 0
                ? `${tr.adminTabReviews} (${reviews.length})`
                : tr.adminTabReviews,
            ],
            ['orders', tr.adminTabOrders],
            [
              'transport',
              totalPendingTransport > 0
                ? `${tr.adminTabTransport} (${totalPendingTransport} Pending)`
                : tr.adminTabTransport,
            ],
            ['users', tr.adminTabUsers],
            ...(isPrimaryOwner
              ? ([['homepage', tr.adminTabHomepage]] as [AdminTab, string][])
              : []),
          ] as [AdminTab, string][]
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`min-h-[40px] rounded-xl px-4 text-xs font-bold whitespace-nowrap ${
              tab === key
                ? 'bg-[#14532d] text-white'
                : key === 'transport' && totalPendingTransport > 0
                  ? 'border border-amber-400 bg-amber-50 text-amber-900 hover:bg-amber-100'
                  : 'border border-stone-200 bg-white text-stone-700 hover:bg-stone-50'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {banner && (
        <div
          className={`rounded-xl border px-3.5 py-2.5 text-xs font-semibold ${
            banner.type === 'success'
              ? 'border-[#14532d]/20 bg-[#eef6f1] text-[#14532d]'
              : 'border-red-200 bg-red-50 text-red-700'
          }`}
        >
          {banner.message}
        </div>
      )}

      {/* TAB 1: SHOPS MANAGEMENT */}
      {tab === 'shops' && (
        <div className="space-y-3">
          {shops.map((shop) => {
            const approval = shop.approvalStatus || 'approved';
            const isOpen = shop.isOpen !== false;
            const ownerUser = shop.ownerUid
              ? users.find((u) => u.uid === shop.ownerUid)
              : undefined;
            return (
              <div
                key={shop.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-stone-200 bg-white p-4"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold">
                    <span
                      className={
                        approval === 'approved'
                          ? 'text-[#14532d]'
                          : approval === 'rejected'
                            ? 'text-red-700'
                            : 'text-amber-700'
                      }
                    >
                      {approval.toUpperCase()}
                    </span>
                    <span aria-hidden="true" className="text-stone-300">
                      ·
                    </span>
                    <span className={isOpen ? 'text-[#14532d]' : 'text-amber-700'}>
                      {isOpen ? tr.shopOpen : tr.shopClosed}
                    </span>
                    {shop.isFeatured && (
                      <>
                        <span aria-hidden="true" className="text-stone-300">
                          ·
                        </span>
                        <span className="text-[#15803d]">{tr.featuredTag}</span>
                      </>
                    )}
                  </div>
                  <h3 className="font-display mt-0.5 text-base font-bold text-stone-900">
                    {shop.name}
                  </h3>
                  <p className="text-xs text-stone-500">
                    {translateCategory(lang, shop.category)} ·{' '}
                    {shop.areaName && shop.districtName
                      ? `${shop.areaName}, ${shop.districtName} · `
                      : 'Location unassigned · '}
                    {shop.distanceMeters}m · +{shop.whatsapp} ·{' '}
                    {tr.productsCount(shop.items.length || shop.itemCount || 0)}
                  </p>
                  <p className="mt-0.5 text-[11px] font-medium text-stone-600">
                    {tr.adminOwnerLabel}:{' '}
                    <span className="font-semibold text-[#14532d]">
                      {shop.ownerEmail ||
                        ownerUser?.email ||
                        (shop.ownerUid ? 'Verified Account' : 'Local Draft')}
                    </span>
                    {shop.ownerUid && (
                      <span className="font-mono-nums text-stone-400">
                        {' '}
                        ({shop.ownerUid})
                      </span>
                    )}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {approval !== 'approved' && (
                    <button
                      type="button"
                      onClick={() =>
                        void handleShopModeration(
                          shop,
                          { approvalStatus: 'approved' },
                          `Approved "${shop.name}".`
                        )
                      }
                      className="inline-flex min-h-[36px] items-center gap-1 rounded-lg bg-[#14532d] px-3 text-xs font-bold text-white hover:bg-[#0f4022]"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>{tr.approveBtn}</span>
                    </button>
                  )}
                  {approval !== 'rejected' && (
                    <button
                      type="button"
                      onClick={() =>
                        void handleShopModeration(
                          shop,
                          { approvalStatus: 'rejected' },
                          `Rejected "${shop.name}".`
                        )
                      }
                      className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-3 text-xs font-bold text-amber-800 hover:bg-amber-100"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      <span>{tr.rejectBtn}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      void handleShopModeration(
                        shop,
                        { isFeatured: !shop.isFeatured },
                        shop.isFeatured
                          ? `Removed featured flag from "${shop.name}".`
                          : `Featured "${shop.name}" on Home.`
                      )
                    }
                    className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-stone-300 bg-white px-3 text-xs font-bold text-stone-800 hover:bg-stone-50"
                  >
                    <Star className="h-3.5 w-3.5" />
                    <span>
                      {shop.isFeatured ? tr.unfeatureBtn : tr.featureBtn}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void handleShopModeration(
                        shop,
                        { isOpen: !isOpen },
                        `${shop.name} is now ${!isOpen ? 'Open' : 'Closed'}.`
                      )
                    }
                    className="min-h-[36px] rounded-lg border border-stone-300 bg-white px-3 text-xs font-semibold text-stone-700 hover:bg-stone-50"
                  >
                    {isOpen ? tr.shopClosed : tr.shopOpen}
                  </button>
                  {shop.ownerUid && (
                    <button
                      type="button"
                      onClick={() => {
                        setTransferShopId((prev) =>
                          prev === shop.id ? null : shop.id
                        );
                        setTransferEmail('');
                      }}
                      className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-stone-300 bg-white px-3 text-xs font-semibold text-[#14532d] hover:bg-[#eef6f1]"
                    >
                      <ArrowRightLeft className="h-3.5 w-3.5" />
                      <span>{tr.transferOwnershipTitle}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      onRequestConfirm({
                        message: tr.confirmDeleteShop(shop.name),
                        danger: true,
                        onConfirm: async () => {
                          try {
                            await deleteShopInFirestore(shop.id);
                            setBanner({
                              type: 'success',
                              message: `Deleted "${shop.name}".`,
                            });
                          } catch (err) {
                            setBanner({
                              type: 'error',
                              message: formatFirebaseErrorMessage(
                                err,
                                lang,
                                'delete'
                              ),
                            });
                          }
                        },
                      })
                    }
                    className="inline-flex min-h-[36px] items-center rounded-lg border border-red-200 bg-red-50 px-2.5 text-red-700 hover:bg-red-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>

                {transferShopId === shop.id && (
                  <div className="mt-2 w-full rounded-xl border border-stone-200 bg-[#f5f8f6] p-3 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="email"
                        value={transferEmail}
                        onChange={(e) => setTransferEmail(e.target.value)}
                        placeholder={tr.transferRecipientEmailPh}
                        className="min-h-[38px] min-w-[200px] flex-1 rounded-lg border border-stone-300 bg-white px-3 text-xs focus:border-[#14532d] focus:outline-none"
                      />
                      <button
                        type="button"
                        disabled={transferBusy}
                        onClick={() => void handleAdminInitiateTransfer(shop)}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#14532d] px-3.5 text-xs font-bold text-white hover:bg-[#0f4022] disabled:opacity-50"
                      >
                        <KeyRound className="h-3.5 w-3.5" />
                        <span>{tr.transferGenerateCodeBtn}</span>
                      </button>
                    </div>
                    {transferGeneratedByShop[shop.id] && (
                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-white px-3 py-2">
                        <span className="text-stone-700">
                          {lang === 'bn' ? 'ট্রান্সফার কোড' : 'Transfer Code'}:{' '}
                          <strong className="font-mono-nums text-sm text-[#14532d]">
                            {transferGeneratedByShop[shop.id].code}
                          </strong>{' '}
                          → {transferGeneratedByShop[shop.id].toEmail}
                        </span>
                        <button
                          type="button"
                          disabled={transferBusy}
                          onClick={() => void handleAdminCancelTransfer(shop.id)}
                          className="text-[11px] font-bold text-red-700 hover:underline"
                        >
                          {tr.transferCancelBtn}
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* TAB 2: PRODUCTS & CATEGORIES */}
      {tab === 'products' && (
        <div className="space-y-5">
          {/* Categories Management */}
          <section className="rounded-3xl border border-stone-200/90 bg-white p-4 shadow-[0_2px_10px_rgba(17,28,22,0.04)] space-y-3 sm:p-5">
            <h3 className="font-display text-base font-bold text-stone-900">
              {tr.prodCatLabel}
            </h3>
            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                value={catName}
                onChange={(e) => setCatName(e.target.value)}
                placeholder="English name (e.g., Snacks & Tea)"
                className="min-h-[40px] flex-1 min-w-[180px] rounded-xl border border-stone-300 px-3 text-xs focus:border-[#14532d] focus:outline-none"
              />
              <input
                type="text"
                value={catNameBn}
                onChange={(e) => setCatNameBn(e.target.value)}
                placeholder="Bengali label (optional)"
                className="min-h-[40px] flex-1 min-w-[160px] rounded-xl border border-stone-300 px-3 text-xs focus:border-[#14532d] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => void handleAddCategory()}
                className="inline-flex min-h-[40px] items-center gap-1 rounded-xl bg-[#14532d] px-4 text-xs font-bold text-white hover:bg-[#0f4022]"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{tr.addCategoryBtn}</span>
              </button>
            </div>

            {categories.length > 0 && (
              <div className="flex flex-wrap gap-2 pt-1">
                {categories.map((c) => (
                  <div
                    key={c.id}
                    className="inline-flex items-center gap-2 rounded-lg border border-stone-200 bg-[#f6f8f7] px-3 py-1.5 text-xs font-semibold text-stone-800"
                  >
                    <span>
                      {c.name}
                      {c.labelBn ? ` (${c.labelBn})` : ''}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        void deleteCategoryInFirestore(c.id).catch((err) =>
                          setBanner({
                            type: 'error',
                            message: formatFirebaseErrorMessage(
                              err,
                              lang,
                              'delete'
                            ),
                          })
                        )
                      }
                      aria-label={`Delete ${c.name}`}
                      className="text-red-600 hover:text-red-800"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* All Products Table/List */}
          <div className="space-y-2.5">
            {marketplaceProducts.map((prod) => {
              const parentShop = shops.find((s) => s.id === prod.shopId);
              return (
                <div
                  key={`${prod.shopId}-${prod.id}`}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-stone-200 bg-white p-3.5"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold text-stone-900">
                      {prod.name}{' '}
                      <span className="font-mono-nums font-semibold text-[#14532d]">
                        ₹{prod.price}
                      </span>
                    </p>
                    <p className="text-xs text-stone-500">
                      {parentShop?.name || prod.shopId} · {prod.unit}
                      {prod.category ? ` · ${prod.category}` : ''}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        void handleToggleProductFlag(prod, {
                          isPopular: !prod.isPopular,
                        })
                      }
                      className={`min-h-[34px] rounded-lg px-2.5 text-xs font-semibold ${
                        prod.isPopular
                          ? 'bg-[#14532d] text-white'
                          : 'border border-stone-300 bg-white text-stone-700'
                      }`}
                    >
                      {tr.isPopularCheck}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void handleToggleProductFlag(prod, {
                          isSpecialOffer: !prod.isSpecialOffer,
                        })
                      }
                      className={`min-h-[34px] rounded-lg px-2.5 text-xs font-semibold ${
                        prod.isSpecialOffer
                          ? 'bg-[#14532d] text-white'
                          : 'border border-stone-300 bg-white text-stone-700'
                      }`}
                    >
                      {tr.isSpecialOfferCheck}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void handleToggleProductFlag(prod, {
                          inStock: prod.inStock === false,
                        })
                      }
                      className="min-h-[34px] rounded-lg border border-stone-300 bg-white px-2.5 text-xs font-semibold text-stone-700"
                    >
                      {prod.inStock === false ? tr.outOfStock : tr.inStock}
                    </button>
                    {prod.shopId && (
                      <button
                        type="button"
                        onClick={() =>
                          onRequestConfirm({
                            message: tr.confirmDeleteItem(
                              prod.name,
                              parentShop?.name || prod.shopId || ''
                            ),
                            danger: true,
                            onConfirm: async () => {
                              try {
                                await deleteProductInFirestore(
                                  prod.shopId!,
                                  prod.id
                                );
                                setBanner({
                                  type: 'success',
                                  message: `Deleted "${prod.name}".`,
                                });
                              } catch (err) {
                                setBanner({
                                  type: 'error',
                                  message: formatFirebaseErrorMessage(
                                    err,
                                    lang,
                                    'delete'
                                  ),
                                });
                              }
                            },
                          })
                        }
                        className="inline-flex min-h-[34px] items-center rounded-lg border border-red-200 bg-red-50 px-2.5 text-red-700 hover:bg-red-100"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB: TIMED OFFERS MANAGEMENT */}
      {tab === 'offers' && (
        <div className="space-y-5">
          <section className="rounded-3xl border border-stone-200/90 bg-white p-4 shadow-[0_2px_10px_rgba(17,28,22,0.04)] space-y-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Tag className="h-4 w-4 text-[#14532d]" />
                <h3 className="font-display text-base font-bold text-stone-900">
                  Create IST Timed Offer (Shop or Product)
                </h3>
              </div>
              <span className="rounded-lg bg-[#eef6f1] px-2.5 py-1 text-[11px] font-bold text-[#14532d]">
                Asia/Kolkata (IST +05:30)
              </span>
            </div>

            {shops.length === 0 ? (
              <p className="text-xs text-stone-500">
                No shops registered yet. Create or sync a shop first.
              </p>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-stone-600">
                    Target Shop
                  </label>
                  <select
                    value={effectiveOfferShop?.id || ''}
                    onChange={(e) => {
                      setOfferShopId(e.target.value);
                      setOfferProductId('');
                    }}
                    className="min-h-[40px] w-full rounded-xl border border-stone-300 bg-white px-3 text-xs font-semibold text-stone-900 focus:border-[#14532d] focus:outline-none"
                  >
                    {shops.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.areaName || s.districtName || s.id})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-bold text-stone-600">
                    Applies To
                  </label>
                  <select
                    value={offerScope}
                    onChange={(e) =>
                      setOfferScope(e.target.value as OfferScopeType)
                    }
                    className="min-h-[40px] w-full rounded-xl border border-stone-300 bg-white px-3 text-xs font-semibold text-stone-900 focus:border-[#14532d] focus:outline-none"
                  >
                    <option value="shop">Entire Shop</option>
                    <option value="product">Specific Product</option>
                  </select>
                </div>

                {offerScope === 'product' && (
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-stone-600">
                      Select Product
                    </label>
                    <select
                      value={offerProductId}
                      onChange={(e) => setOfferProductId(e.target.value)}
                      className="min-h-[40px] w-full rounded-xl border border-stone-300 bg-white px-3 text-xs font-semibold text-stone-900 focus:border-[#14532d] focus:outline-none"
                    >
                      <option value="">Choose item...</option>
                      {selectedShopProducts.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} (₹{p.price})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <label className="mb-1 block text-[11px] font-bold text-stone-600">
                    Offer Title *
                  </label>
                  <input
                    type="text"
                    value={offerTitle}
                    onChange={(e) => setOfferTitle(e.target.value)}
                    placeholder="e.g., Weekend Fresh Grocery Sale"
                    className="min-h-[40px] w-full rounded-xl border border-stone-300 px-3 text-xs focus:border-[#14532d] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-bold text-stone-600">
                    Bengali Title (optional)
                  </label>
                  <input
                    type="text"
                    value={offerTitleBn}
                    onChange={(e) => setOfferTitleBn(e.target.value)}
                    placeholder="e.g., সাপ্তাহিক তাজা বাজার ছাড়"
                    className="min-h-[40px] w-full rounded-xl border border-stone-300 px-3 text-xs focus:border-[#14532d] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-bold text-stone-600">
                    Short Badge Label (optional)
                  </label>
                  <input
                    type="text"
                    value={offerBadge}
                    onChange={(e) => setOfferBadge(e.target.value)}
                    placeholder="e.g., 15% OFF / FLASH"
                    className="min-h-[40px] w-full rounded-xl border border-stone-300 px-3 text-xs focus:border-[#14532d] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-bold text-stone-600">
                    Discount Type & Amount *
                  </label>
                  <div className="flex gap-2">
                    <select
                      value={offerDiscountType}
                      onChange={(e) =>
                        setOfferDiscountType(
                          e.target.value as OfferDiscountType
                        )
                      }
                      className="min-h-[40px] rounded-xl border border-stone-300 bg-white px-2.5 text-xs font-semibold text-stone-900 focus:border-[#14532d] focus:outline-none"
                    >
                      <option value="percent">% Off</option>
                      <option value="flat">₹ Flat Off</option>
                    </select>
                    <input
                      type="number"
                      min="1"
                      value={offerDiscountValue}
                      onChange={(e) => setOfferDiscountValue(e.target.value)}
                      className="min-h-[40px] flex-1 rounded-xl border border-stone-300 px-3 font-mono-nums text-xs focus:border-[#14532d] focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-bold text-stone-600">
                    Min Order ₹ / Max Discount ₹
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="number"
                      min="0"
                      value={offerMinOrder}
                      onChange={(e) => setOfferMinOrder(e.target.value)}
                      placeholder="Min ₹0"
                      className="min-h-[40px] w-1/2 rounded-xl border border-stone-300 px-3 font-mono-nums text-xs focus:border-[#14532d] focus:outline-none"
                    />
                    <input
                      type="number"
                      min="0"
                      value={offerMaxDiscount}
                      onChange={(e) => setOfferMaxDiscount(e.target.value)}
                      placeholder="Cap ₹ (opt)"
                      className="min-h-[40px] w-1/2 rounded-xl border border-stone-300 px-3 font-mono-nums text-xs focus:border-[#14532d] focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-bold text-stone-600">
                    Starts At (IST +05:30) *
                  </label>
                  <input
                    type="datetime-local"
                    value={offerStartsAtIst}
                    onChange={(e) => setOfferStartsAtIst(e.target.value)}
                    className="min-h-[40px] w-full rounded-xl border border-stone-300 px-3 font-mono-nums text-xs focus:border-[#14532d] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-bold text-stone-600">
                    Ends At (IST +05:30) *
                  </label>
                  <input
                    type="datetime-local"
                    value={offerEndsAtIst}
                    onChange={(e) => setOfferEndsAtIst(e.target.value)}
                    className="min-h-[40px] w-full rounded-xl border border-stone-300 px-3 font-mono-nums text-xs focus:border-[#14532d] focus:outline-none"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="mb-1 block text-[11px] font-bold text-stone-600">
                    Description / Terms (optional)
                  </label>
                  <input
                    type="text"
                    value={offerDesc}
                    onChange={(e) => setOfferDesc(e.target.value)}
                    placeholder="Valid on home delivery and pickup orders."
                    className="min-h-[40px] w-full rounded-xl border border-stone-300 px-3 text-xs focus:border-[#14532d] focus:outline-none"
                  />
                </div>

                <div className="sm:col-span-2 lg:col-span-3 flex flex-wrap items-center justify-between gap-3 pt-1">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <label className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-xl border border-stone-300 bg-[#f6f8f7] px-3 text-xs font-bold text-stone-800 hover:bg-stone-100">
                      <Upload className="h-3.5 w-3.5 text-[#14532d]" />
                      <span>
                        {offerUploading
                          ? 'Uploading banner...'
                          : offerImageUrl
                            ? 'Replace Banner Photo'
                            : 'Upload Offer Banner (Optional)'}
                      </span>
                      <input
                        type="file"
                        accept="image/*"
                        className="sr-only"
                        disabled={offerUploading}
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          e.target.value = '';
                          if (file) void handleUploadOfferBanner(file);
                        }}
                      />
                    </label>
                    {offerImageUrl && (
                      <div className="relative h-10 w-16 overflow-hidden rounded-lg border border-stone-200">
                        <img
                          src={offerImageUrl}
                          alt="Offer preview"
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            if (offerImagePath) {
                              void deleteOfferImageFromStorage(offerImagePath);
                            }
                            setOfferImageUrl('');
                            setOfferImagePath('');
                          }}
                          aria-label="Remove offer image"
                          className="absolute right-0.5 top-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-black/65 text-white"
                        >
                          <X className="h-2.5 w-2.5" />
                        </button>
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={offerSaving || offerUploading}
                    onClick={() => void handleCreateAdminOffer()}
                    className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#14532d] px-5 text-xs font-bold text-white shadow-xs hover:bg-[#0f4022] disabled:opacity-55"
                  >
                    <Plus className="h-4 w-4" />
                    <span>
                      {offerSaving ? 'Publishing...' : 'Publish Timed Offer'}
                    </span>
                  </button>
                </div>
              </div>
            )}
          </section>

          <div className="space-y-2.5">
            {offers.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-stone-300 bg-white p-6 text-center text-xs text-stone-500">
                No timed offers created yet. Shop owners or the Primary Admin
                can publish time-limited offers above.
              </div>
            ) : (
              offers.map((offer) => (
                <div
                  key={offer.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-stone-200 bg-white p-4"
                >
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    {offer.imageUrl && (
                      <img
                        src={offer.imageUrl}
                        alt={offer.title}
                        referrerPolicy="no-referrer"
                        className="h-14 w-20 shrink-0 rounded-xl border border-stone-200 object-cover"
                      />
                    )}
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-stone-900">
                          {offer.title}
                        </span>
                        <OfferCountdownBadge offer={offer} lang={lang} />
                      </div>
                      <p className="text-xs text-stone-600">
                        <strong>{offer.shopName || offer.shopId}</strong> ·{' '}
                        {offer.scopeType === 'product'
                          ? `Item: ${offer.productName || offer.productId}`
                          : 'Storewide'}
                        {offer.minOrderAmount
                          ? ` · Min order ₹${offer.minOrderAmount}`
                          : ''}
                        {offer.maxDiscountAmount
                          ? ` · Cap ₹${offer.maxDiscountAmount}`
                          : ''}
                      </p>
                      <p className="font-mono-nums text-[11px] text-stone-500">
                        {formatIstDateTime(offer.startsAt, lang)} →{' '}
                        {formatIstDateTime(offer.endsAt, lang)}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        void toggleOfferEnabledInFirestore(
                          offer.id,
                          !offer.enabled
                        )
                          .then(() =>
                            setBanner({
                              type: 'success',
                              message: `${offer.enabled ? 'Paused' : 'Enabled'} offer "${offer.title}".`,
                            })
                          )
                          .catch((err) =>
                            setBanner({
                              type: 'error',
                              message: formatFirebaseErrorMessage(
                                err,
                                lang,
                                'write'
                              ),
                            })
                          )
                      }
                      className={`min-h-[36px] rounded-lg px-3 text-xs font-bold ${
                        offer.enabled
                          ? 'border border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'
                          : 'bg-[#14532d] text-white hover:bg-[#0f4022]'
                      }`}
                    >
                      {offer.enabled ? 'Pause' : 'Enable'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onRequestConfirm({
                          message: `Delete offer "${offer.title}"?`,
                          danger: true,
                          onConfirm: async () => {
                            try {
                              await deleteOfferInFirestore(offer.id);
                              if (offer.imageStoragePath) {
                                void deleteOfferImageFromStorage(
                                  offer.imageStoragePath
                                );
                              }
                              setBanner({
                                type: 'success',
                                message: `Deleted offer "${offer.title}".`,
                              });
                            } catch (err) {
                              setBanner({
                                type: 'error',
                                message: formatFirebaseErrorMessage(
                                  err,
                                  lang,
                                  'delete'
                                ),
                              });
                            }
                          },
                        })
                      }
                      aria-label={`Delete offer ${offer.title}`}
                      className="inline-flex min-h-[36px] items-center rounded-lg border border-red-200 bg-red-50 px-2.5 text-red-700 hover:bg-red-100"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB: VERIFIED REVIEWS MODERATION */}
      {tab === 'reviews' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2.5 rounded-2xl border border-stone-200 bg-white p-3.5">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
              <input
                type="text"
                value={reviewQuery}
                onChange={(e) => setReviewQuery(e.target.value)}
                placeholder="Search customer, order ID, or comment..."
                className="min-h-[38px] w-full rounded-xl border border-stone-300 pl-9 pr-3 text-xs focus:border-[#14532d] focus:outline-none"
              />
            </div>
            <select
              aria-label="Filter reviews by shop"
              value={reviewShopFilter}
              onChange={(e) => setReviewShopFilter(e.target.value)}
              className="min-h-[38px] rounded-xl border border-stone-300 bg-white px-3 text-xs font-semibold text-stone-800 focus:border-[#14532d] focus:outline-none"
            >
              <option value="all">All Shops ({reviews.length})</option>
              {shops.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-2.5">
            {(() => {
              const q = reviewQuery.trim().toLowerCase();
              const filteredReviews = reviews.filter((r) => {
                if (
                  reviewShopFilter !== 'all' &&
                  r.shopId !== reviewShopFilter
                ) {
                  return false;
                }
                if (!q) return true;
                return (
                  r.customerName.toLowerCase().includes(q) ||
                  r.comment.toLowerCase().includes(q) ||
                  r.orderId.toLowerCase().includes(q) ||
                  r.shopId.toLowerCase().includes(q)
                );
              });

              if (filteredReviews.length === 0) {
                return (
                  <div className="rounded-2xl border border-dashed border-stone-300 bg-white p-6 text-center text-xs text-stone-500">
                    No matching verified reviews found.
                  </div>
                );
              }

              return filteredReviews.map((rev) => {
                const parentShop = shops.find((s) => s.id === rev.shopId);
                const parentProd =
                  rev.targetType === 'product' && rev.productId
                    ? marketplaceProducts.find(
                        (p) =>
                          p.id === rev.productId && p.shopId === rev.shopId
                      )
                    : undefined;
                return (
                  <div
                    key={rev.id}
                    className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-stone-200 bg-white p-4"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 border border-amber-200 px-2 py-0.5 text-xs font-extrabold text-amber-800">
                          <Star className="h-3.5 w-3.5 fill-amber-500 text-amber-500" />
                          <span>{rev.rating}/5</span>
                        </span>
                        <span className="text-xs font-bold text-stone-900">
                          {rev.customerName}
                        </span>
                        <span className="rounded-md bg-[#eef6f1] px-2 py-0.5 text-[10px] font-bold text-[#14532d]">
                          {tr.verifiedBuyerBadge}
                        </span>
                        <span className="font-mono-nums text-[11px] text-stone-500">
                          Order #{rev.orderId}
                        </span>
                      </div>
                      <p className="text-xs font-semibold text-stone-600">
                        {parentShop?.name || rev.shopId}
                        {rev.targetType === 'product'
                          ? ` · Product: ${parentProd?.name || rev.productId}`
                          : ' · Shop Review'}
                      </p>
                      {rev.comment && (
                        <p className="text-xs text-stone-700">{rev.comment}</p>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        onRequestConfirm({
                          message: `Delete review by ${rev.customerName} on order ${rev.orderId}?`,
                          danger: true,
                          onConfirm: async () => {
                            try {
                              await deleteReviewInFirestore(rev.id);
                              setBanner({
                                type: 'success',
                                message: `Deleted review ${rev.id}.`,
                              });
                            } catch (err) {
                              setBanner({
                                type: 'error',
                                message: formatFirebaseErrorMessage(
                                  err,
                                  lang,
                                  'delete'
                                ),
                              });
                            }
                          },
                        })
                      }
                      aria-label={`Delete review ${rev.id}`}
                      className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-3 text-xs font-bold text-red-700 hover:bg-red-100"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Delete</span>
                    </button>
                  </div>
                );
              });
            })()}
          </div>
        </div>
      )}

      {/* TAB 3: ORDERS MANAGEMENT */}
      {tab === 'orders' && (
        <div className="space-y-3">
          {orders.map((order) => (
            <div
              key={order.orderId}
              className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-stone-200 bg-white p-4"
            >
              <div className="min-w-0 flex-1">
                <p className="font-mono-nums text-xs font-bold text-[#14532d]">
                  {order.orderId} · {formatOrderDate(order.timestamp, lang)}
                </p>
                <p className="mt-0.5 text-sm font-bold text-stone-900">
                  {order.shopName} ← {order.customerName} ({order.customerPhone})
                </p>
                <p className="text-xs text-stone-500">
                  {order.customerLandmark} · {order.totalDisplay}
                </p>
              </div>

              <div className="flex items-center gap-2">
                <select
                  aria-label="Order status"
                  value={order.status || 'placed'}
                  onChange={(e) =>
                    void handleAdminOrderStatus(
                      order.orderId,
                      e.target.value as OrderStatus
                    )
                  }
                  className="min-h-[38px] rounded-lg border border-stone-300 bg-white px-2.5 text-xs font-bold text-[#14532d]"
                >
                  {ORDER_STATUS_FLOW.map((st) => (
                    <option key={st} value={st}>
                      {translateOrderStatus(lang, st)}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() =>
                    onRequestConfirm({
                      message: tr.confirmDeleteOrder,
                      danger: true,
                      onConfirm: async () => {
                        try {
                          await deleteOrderInFirestore(order.orderId);
                          setBanner({
                            type: 'success',
                            message: `Deleted order ${order.orderId}.`,
                          });
                        } catch (err) {
                          setBanner({
                            type: 'error',
                            message: formatFirebaseErrorMessage(
                              err,
                              lang,
                              'delete'
                            ),
                          });
                        }
                      },
                    })
                  }
                  className="inline-flex min-h-[38px] items-center rounded-lg border border-red-200 bg-red-50 px-2.5 text-red-700 hover:bg-red-100"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* TAB 4: USERS MANAGEMENT */}
      {tab === 'users' && (
        <div className="space-y-3">
          {users.map((u) => {
            const isPrimary = u.email === APP_ADMIN_EMAIL;
            return (
              <div
                key={u.uid}
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-stone-200 bg-white p-4"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-stone-900">
                    {u.displayName}{' '}
                    <span className="text-xs font-normal text-stone-500">
                      ({u.email})
                    </span>
                  </p>
                  <p className="mt-0.5 text-xs text-stone-500">
                    Role: <strong className="text-stone-800">{u.role}</strong> ·{' '}
                    {u.isBlocked ? (
                      <span className="font-bold text-red-700">Blocked</span>
                    ) : (
                      <span className="font-semibold text-[#14532d]">Active</span>
                    )}
                  </p>
                </div>

                {!isPrimary && (
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label="User role"
                      value={u.role}
                      onChange={(e) =>
                        void handleUserUpdate(u, {
                          role: e.target.value as UserRole,
                        })
                      }
                      className="min-h-[36px] rounded-lg border border-stone-300 bg-white px-2.5 text-xs font-semibold text-stone-800"
                    >
                      <option value="customer">customer</option>
                      <option value="shopkeeper">shopkeeper</option>
                      <option value="admin">admin</option>
                    </select>
                    <button
                      type="button"
                      onClick={() =>
                        void handleUserUpdate(u, { isBlocked: !u.isBlocked })
                      }
                      className={`min-h-[36px] rounded-lg px-3 text-xs font-bold ${
                        u.isBlocked
                          ? 'bg-[#14532d] text-white'
                          : 'border border-red-200 bg-red-50 text-red-700 hover:bg-red-100'
                      }`}
                    >
                      {u.isBlocked ? tr.unblockBtn : tr.blockBtn}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* TAB: LOCATIONS & DISTRICTS MANAGEMENT */}
      {tab === 'locations' && (
        <AdminLocationManager
          lang={lang}
          districts={districts}
          areas={areas}
          hasRemoteLocations={hasRemoteLocations}
          shops={shops}
          onRequestConfirm={onRequestConfirm}
        />
      )}

      {/* TAB: TRANSPORT MANAGEMENT */}
      {tab === 'transport' && (
        <AdminTransportPanel
          lang={lang}
          currentUser={currentUser}
          transportSettings={transportSettings}
          vehicleCategories={vehicleCategories}
          drivers={drivers}
          vehicles={vehicles}
          onRequestConfirm={onRequestConfirm}
        />
      )}

      {/* TAB 5: PRIMARY SUPER ADMIN HOMEPAGE CONTROL */}
      {tab === 'homepage' && isPrimaryOwner && (
        <HomepageManagerPanel
          lang={lang}
          currentUser={currentUser}
          publishedConfig={publishedHomepageConfig}
          shops={shops}
          marketplaceProducts={marketplaceProducts}
          categories={categories}
          onOpenLivePreview={onOpenHomepagePreview}
          onRequestConfirm={onRequestConfirm}
        />
      )}
    </div>
  );
}
