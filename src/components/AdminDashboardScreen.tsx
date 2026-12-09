import { useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  Plus,
  ShieldCheck,
  Star,
  Trash2,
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
  deleteCategoryInFirestore,
  deleteOrderInFirestore,
  deleteProductInFirestore,
  deleteShopInFirestore,
  saveCategoryInFirestore,
  subscribeAllOrdersForAdmin,
  subscribeUsersForAdmin,
  updateOrderStatusInFirestore,
  updateProductInFirestore,
  updateShopByAdminInFirestore,
  updateUserByAdminInFirestore,
} from '../services/firestoreService';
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
  OrderRecord,
  OrderStatus,
  ProductItem,
  ServiceArea,
  ServiceDistrict,
  Shop,
  TransportSettings,
  UserRole,
  VehicleCategory,
} from '../types/parchi';
import { formatOrderDate } from '../utils/helpers';
import { AdminLocationManager } from './AdminLocationManager';
import { HomepageManagerPanel } from './HomepageManagerPanel';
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
