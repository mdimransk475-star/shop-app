import { useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import {
  ArrowLeft,
  Bell,
  Car,
  ClipboardList,
  Grid2x2,
  Home,
  ShoppingBag,
  User as UserIcon,
} from 'lucide-react';
import { AdminDashboardScreen } from './components/AdminDashboardScreen';
import { formatSelectedLocationLabel } from './components/AreaSelectorControl';
import { CartDrawer } from './components/CartDrawer';
import { CategoriesScreen } from './components/CategoriesScreen';
import { CheckoutScreen } from './components/CheckoutScreen';
import { ConfirmModal } from './components/ConfirmModal';
import { CustomerOrdersScreen } from './components/CustomerOrdersScreen';
import { HomeScreen } from './components/HomeScreen';
import { NotificationsDrawer } from './components/NotificationsDrawer';
import { ProductDetailModal } from './components/ProductDetailModal';
import { ProfileScreen } from './components/ProfileScreen';
import { ShopScreen } from './components/ShopScreen';
import { ShopkeeperScreen } from './components/ShopkeeperScreen';
import { DriverPortalScreen } from './components/transport/DriverPortalScreen';
import { TransportBookingScreen } from './components/transport/TransportBookingScreen';
import { VillageLogo } from './components/VillageLogo';
import {
  DEFAULT_AREAS,
  DEFAULT_DISTRICTS,
  DEFAULT_TRANSPORT_SETTINGS,
  DEFAULT_VEHICLE_CATEGORIES,
  STORAGE_KEYS,
} from './config/appConfig';
import {
  APP_ADMIN_EMAIL,
  auth,
  checkIsAdminUser,
  EmailSignUpResult,
  formatFirebaseErrorMessage,
  isPrimaryAdminUser,
  resendVerificationEmail,
  sendPasswordResetForEmail,
  signInWithEmail,
  signInWithGoogle,
  signOutGoogle,
  signUpWithEmail,
} from './firebase';
import { getTranslator, translateCategory } from './i18n/translations';
import {
  addProductInFirestore,
  createShopInFirestore,
  deleteProductInFirestore,
  deleteShopInFirestore,
  getUserSelectedLocationFromFirestore,
  publishHomepageConfigInFirestore,
  revertHomepageDraftInFirestore,
  sanitizeId,
  saveUserSelectedLocationInFirestore,
  seedDefaultLocationsInFirestore,
  subscribeAllMarketplaceProducts,
  subscribeAreas,
  subscribeCategories,
  subscribeCustomerOrders,
  subscribeDistricts,
  subscribePublishedHomepageConfig,
  subscribeShopProducts,
  subscribeShops,
  subscribeShopsByLocation,
  subscribeUsersForAdmin,
  updateProductInFirestore,
  updateShopDetailsInFirestore,
  upsertUserProfileInFirestore,
} from './services/firestoreService';
import {
  subscribeAllOffers,
  subscribeAllReviews,
  subscribeUserFavorites,
  subscribeUserNotifications,
  toggleFavoriteInFirestore,
} from './services/marketplaceExtrasService';
import { deleteShopPhotoFromStorage } from './services/storageService';
import {
  subscribeApprovedOnlineVehicles,
  subscribeTransportSettings,
  subscribeVehicleCategories,
} from './services/transportService';
import {
  AppNotification,
  CartByShop,
  Category,
  DriverVehicle,
  FavoriteItem,
  HomepageConfig,
  Language,
  MarketplaceCategory,
  Offer,
  OrderMode,
  OrderRecord,
  ParchiByShop,
  ProductItem,
  RadiusMetersOption,
  Review,
  Screen,
  ServiceArea,
  ServiceDistrict,
  Shop,
  TransportSettings,
  UserSelectedLocation,
  VehicleCategory,
} from './types/parchi';
import {
  clearUserOrderCache,
  doesShopMatchLocation,
  getCartStats,
  getMultiShopTotals,
  isShopOpenForOrders,
  isShopVisibleToCustomers,
  isValidIndian12DigitWhatsApp,
  loadSelectedLocation,
  loadShops,
  loadUnlockedShops,
  normalizeIndianWhatsApp,
  saveSelectedLocation,
  saveShops,
  saveUnlockedShops,
} from './utils/helpers';
import { createDefaultHomepageConfig } from './utils/homepageConfig';
import {
  GeoCoords,
  hasAttemptedAutoLocationThisSession,
  markAutoLocationAttemptedThisSession,
  matchNearestServiceArea,
  requestBrowserCoordinates,
} from './utils/locationDetect';
import { createHashedPinRecord } from './utils/pinCrypto';

interface ConfirmRequest {
  message: string;
  danger?: boolean;
  onConfirm: () => void;
}

export interface SyncLocalResult {
  synced: number;
  skippedNames: string[];
  error?: string;
}

export default function App() {
  const [localShops, setLocalShops] = useState<Shop[]>(() => loadShops());
  const [firestoreShops, setFirestoreShops] = useState<Shop[]>([]);
  const [locationFirestoreShops, setLocationFirestoreShops] = useState<Shop[]>(
    []
  );
  const [marketplaceProducts, setMarketplaceProducts] = useState<ProductItem[]>(
    []
  );
  const [liveProductsByShop, setLiveProductsByShop] = useState<
    Record<string, ProductItem[]>
  >({});
  const [categories, setCategories] = useState<MarketplaceCategory[]>([]);
  const [remoteDistricts, setRemoteDistricts] = useState<ServiceDistrict[]>([]);
  const [remoteAreas, setRemoteAreas] = useState<ServiceArea[]>([]);
  const [districtsServerEmpty, setDistrictsServerEmpty] = useState(false);
  const [areasServerEmpty, setAreasServerEmpty] = useState(false);
  const autoSeedTriggeredRef = useRef(false);

  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);

  const [lang, setLang] = useState<Language>(() =>
    localStorage.getItem(STORAGE_KEYS.LANG) === 'bn' ? 'bn' : 'en'
  );
  const [selectedLocation, setSelectedLocation] =
    useState<UserSelectedLocation>(() => loadSelectedLocation());
  const [villageLocation, setVillageLocation] = useState<string>(
    () => localStorage.getItem(STORAGE_KEYS.VILLAGE_LOCATION) || ''
  );
  const [radiusMeters, setRadiusMeters] = useState<RadiusMetersOption>(() => {
    const saved = Number(localStorage.getItem(STORAGE_KEYS.RADIUS_METERS));
    return saved === 500 || saved === 2000 ? saved : 1000;
  });
  const [orderMode, setOrderMode] = useState<OrderMode>(() =>
    localStorage.getItem(STORAGE_KEYS.ORDER_MODE) === 'pickup'
      ? 'pickup'
      : 'delivery'
  );
  const [screen, setScreen] = useState<Screen>('home');
  const [selectedCategory, setSelectedCategory] = useState<Category>('All');
  const [activeShopId, setActiveShopId] = useState<string | null>(null);
  const [cartByShop, setCartByShop] = useState<CartByShop>({});
  const [parchiByShop, setParchiByShop] = useState<ParchiByShop>({});
  const [searchQuery, setSearchQuery] = useState('');
  const [cartDrawerOpen, setCartDrawerOpen] = useState(false);
  const [inspectedProduct, setInspectedProduct] = useState<{
    item: ProductItem;
    shop?: Shop;
  } | null>(null);

  const [unlockedShops, setUnlockedShops] = useState<string[]>([]);
  const [editorShopId, setEditorShopId] = useState<string | null>(null);
  const [shopkeeperStartOnboarding, setShopkeeperStartOnboarding] =
    useState(false);
  const [adminOwnerEmailByUid, setAdminOwnerEmailByUid] = useState<
    Record<string, string>
  >({});
  const prevUidRef = useRef<string | null>(null);

  const [confirmState, setConfirmState] = useState<ConfirmRequest | null>(null);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [publishedHomepageConfig, setPublishedHomepageConfig] =
    useState<HomepageConfig>(() =>
      createDefaultHomepageConfig('homepage_published')
    );
  const [previewHomepageConfig, setPreviewHomepageConfig] =
    useState<HomepageConfig | null>(null);
  const [previewActionBusy, setPreviewActionBusy] = useState(false);

  // Google Maps quota-exceeded flag + Transport real-time state
  const [mapQuotaExceeded, setMapQuotaExceeded] = useState(false);
  const [transportSettings, setTransportSettings] = useState<TransportSettings>(
    DEFAULT_TRANSPORT_SETTINGS
  );
  const [vehicleCategories, setVehicleCategories] = useState<VehicleCategory[]>(
    DEFAULT_VEHICLE_CATEGORIES
  );
  const [availableVehicles, setAvailableVehicles] = useState<DriverVehicle[]>(
    []
  );
  const [rideInitialCategoryId, setRideInitialCategoryId] = useState<
    string | null
  >(null);
  const [rideInitialSubTab, setRideInitialSubTab] = useState<
    'book' | 'history'
  >('book');

  // Marketplace Extras: Reviews, Timed Offers, Favorites, Notifications, Customer Orders & GPS
  const [reviews, setReviews] = useState<Review[]>([]);
  const [offers, setOffers] = useState<Offer[]>([]);
  const [favorites, setFavorites] = useState<FavoriteItem[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [customerOrders, setCustomerOrders] = useState<OrderRecord[]>([]);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [userCoords, setUserCoords] = useState<GeoCoords | null>(null);
  const [authRefreshTick, setAuthRefreshTick] = useState(0);
  const [toastBanner, setToastBanner] = useState<{
    msg: string;
    tone: 'info' | 'error';
  } | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const tr = getTranslator(lang);

  function showToast(msg: string, tone: 'info' | 'error' = 'info') {
    setToastBanner({ msg, tone });
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastBanner(null);
    }, 4500);
  }

  // Listen for Google Maps daily demo quota exhaustion
  useEffect(() => {
    const onQuota = () => setMapQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuota);
  }, []);

  // Firebase Auth listener + Admin check + Profile & saved location sync + Strict UID session isolation
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      const nextUid = user?.uid || null;
      const prevUid = prevUidRef.current;
      if (prevUid !== nextUid) {
        if (prevUid) {
          clearUserOrderCache(prevUid);
          setCartByShop({});
          setParchiByShop({});
        }
        prevUidRef.current = nextUid;
        setUnlockedShops(loadUnlockedShops(nextUid));
        setEditorShopId(null);
        setCustomerOrders([]);
        setFavorites([]);
        setNotifications([]);
      }
      setCurrentUser(user);
      if (user) {
        void checkIsAdminUser(user).then((flag) => setIsAdmin(flag));
        void upsertUserProfileInFirestore(
          user,
          undefined,
          localStorage.getItem(STORAGE_KEYS.CUST_NAME) || undefined
        );
        if (!localStorage.getItem(STORAGE_KEYS.SELECTED_LOCATION)) {
          void getUserSelectedLocationFromFirestore(user.uid).then(
            (cloudLoc) => {
              if (cloudLoc) {
                setSelectedLocation(cloudLoc);
                saveSelectedLocation(cloudLoc);
              }
            }
          );
        }
        if (!isPrimaryAdminUser(user)) {
          setPreviewHomepageConfig(null);
        }
      } else {
        setIsAdmin(false);
        setAdminOwnerEmailByUid({});
        setPreviewHomepageConfig(null);
        setFavorites([]);
        setNotifications([]);
        setCustomerOrders([]);
        setScreen((prev) => (prev === 'admin' ? 'home' : prev));
      }
    });
    return unsubscribe;
  }, []);

  // Admin-only read-only owner email lookup for audit visibility (no PII exposed to non-admins)
  useEffect(() => {
    if (!isAdmin) {
      setAdminOwnerEmailByUid({});
      return;
    }
    const unsubUsers = subscribeUsersForAdmin(
      (users) => {
        const lookup: Record<string, string> = {};
        for (const u of users) {
          if (u.uid && u.email) {
            lookup[u.uid] = u.email;
          }
        }
        setAdminOwnerEmailByUid(lookup);
      },
      (err) => {
        console.warn('Admin user directory lookup warning:', err.message);
      }
    );
    return unsubUsers;
  }, [isAdmin]);

  // Real-time Verified Reviews & Timed Offers subscriptions (public storefront)
  useEffect(() => {
    const unsubReviews = subscribeAllReviews(setReviews, (err) => {
      console.warn('Reviews listener warning:', err.message);
    });
    const unsubOffers = subscribeAllOffers(setOffers, (err) => {
      console.warn('Offers listener warning:', err.message);
    });
    return () => {
      unsubReviews();
      unsubOffers();
    };
  }, []);

  // Real-time User Favorites, In-App Notifications, and Verified Order History
  useEffect(() => {
    const uid = currentUser?.uid;
    if (!uid || !currentUser.emailVerified) {
      setFavorites([]);
      setNotifications([]);
      setCustomerOrders([]);
      return;
    }
    const unsubFavs = subscribeUserFavorites(uid, setFavorites, (err) => {
      console.warn('Favorites listener warning:', err.message);
    });
    const unsubNotifs = subscribeUserNotifications(
      uid,
      setNotifications,
      (err) => {
        console.warn('Notifications listener warning:', err.message);
      }
    );
    const unsubOrders = subscribeCustomerOrders(
      uid,
      setCustomerOrders,
      (err) => {
        console.warn('Customer orders listener warning:', err.message);
      }
    );
    return () => {
      unsubFavs();
      unsubNotifs();
      unsubOrders();
    };
  }, [currentUser?.uid, currentUser?.emailVerified, authRefreshTick]);

  // Auto-detect email verification when user clicks verification link and returns to tab
  useEffect(() => {
    if (!currentUser || currentUser.emailVerified) return;
    let lastCheckedAt = 0;

    async function checkVerificationStatus() {
      const now = Date.now();
      if (now - lastCheckedAt < 4000) return;
      lastCheckedAt = now;
      const activeUser = auth.currentUser;
      if (!activeUser || activeUser.emailVerified) return;
      try {
        await activeUser.reload();
        if (activeUser.emailVerified) {
          await activeUser.getIdToken(true);
          setCurrentUser(auth.currentUser);
          setAuthRefreshTick((n) => n + 1);
          void upsertUserProfileInFirestore(
            activeUser,
            undefined,
            localStorage.getItem(STORAGE_KEYS.CUST_NAME) || undefined
          );
          const flag = await checkIsAdminUser(activeUser);
          setIsAdmin(flag);
        }
      } catch {
        // ignore transient reload failures
      }
    }

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void checkVerificationStatus();
      }
    };
    const onFocus = () => {
      void checkVerificationStatus();
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [currentUser?.uid, currentUser?.emailVerified]);

  // Real-time Districts & Service Areas subscriptions
  useEffect(() => {
    const unsubDist = subscribeDistricts(
      (list, fromServerEmpty) => {
        setRemoteDistricts(list);
        setDistrictsServerEmpty(fromServerEmpty);
      },
      (err) => {
        console.warn('Districts subscription warning:', err.message);
      }
    );
    const unsubAreas = subscribeAreas(
      (list, fromServerEmpty) => {
        setRemoteAreas(list);
        setAreasServerEmpty(fromServerEmpty);
      },
      (err) => {
        console.warn('Areas subscription warning:', err.message);
      }
    );
    return () => {
      unsubDist();
      unsubAreas();
    };
  }, []);

  const effectiveDistricts = useMemo(
    () => (remoteDistricts.length > 0 ? remoteDistricts : DEFAULT_DISTRICTS),
    [remoteDistricts]
  );

  const effectiveAreas = useMemo(
    () => (remoteAreas.length > 0 ? remoteAreas : DEFAULT_AREAS),
    [remoteAreas]
  );

  const hasRemoteLocations =
    remoteDistricts.length > 0 && remoteAreas.length > 0;

  // Single-session gentle browser geolocation assist (never overwrites explicit saved choice)
  useEffect(() => {
    if (
      effectiveDistricts.length === 0 ||
      effectiveAreas.length === 0 ||
      hasAttemptedAutoLocationThisSession()
    ) {
      return;
    }
    markAutoLocationAttemptedThisSession();
    let cancelled = false;
    void requestBrowserCoordinates(5000).then((coords) => {
      if (cancelled || !coords) return;
      setUserCoords(coords);
      if (!localStorage.getItem(STORAGE_KEYS.SELECTED_LOCATION)) {
        const matched = matchNearestServiceArea(
          coords,
          effectiveDistricts,
          effectiveAreas
        );
        if (matched) {
          setSelectedLocation(matched.location);
          saveSelectedLocation(matched.location);
          const label = formatSelectedLocationLabel(
            matched.location,
            effectiveDistricts,
            effectiveAreas,
            lang
          );
          setVillageLocation(label);
          localStorage.setItem(STORAGE_KEYS.VILLAGE_LOCATION, label);
        }
      }
    });
    return () => {
      cancelled = true;
    };
  }, [effectiveDistricts, effectiveAreas, lang]);

  // Automatically initialize default West Bengal districts & areas in Firestore once when an Admin signs in
  useEffect(() => {
    if (
      isAdmin &&
      (districtsServerEmpty || areasServerEmpty) &&
      !autoSeedTriggeredRef.current
    ) {
      autoSeedTriggeredRef.current = true;
      void seedDefaultLocationsInFirestore().catch((err) => {
        console.warn('Could not auto-seed default locations:', err);
      });
    }
  }, [isAdmin, districtsServerEmpty, areasServerEmpty]);

  // Real-time published homepage configuration listener (visible to all customers)
  useEffect(() => {
    const unsubscribe = subscribePublishedHomepageConfig((cfg) => {
      setPublishedHomepageConfig(cfg);
    });
    return unsubscribe;
  }, []);

  // Real-time Transport settings, vehicle categories & approved online vehicles
  useEffect(() => {
    const unsubSettings = subscribeTransportSettings(setTransportSettings);
    const unsubCats = subscribeVehicleCategories(setVehicleCategories);
    const unsubVehicles = subscribeApprovedOnlineVehicles(setAvailableVehicles);
    return () => {
      unsubSettings();
      unsubCats();
      unsubVehicles();
    };
  }, []);

  // Real-time Firestore shops listener (full catalog for Shopkeeper, Admin & Orders)
  useEffect(() => {
    const unsubscribe = subscribeShops(
      (remoteShops) => {
        setFirestoreShops(remoteShops);
        setStorageError(null);
      },
      (err) => {
        setStorageError(formatFirebaseErrorMessage(err, lang, 'read'));
      }
    );
    return unsubscribe;
  }, [lang]);

  // Real-time Firestore location-filtered shops query for Customer Storefront
  useEffect(() => {
    const unsubscribe = subscribeShopsByLocation(
      selectedLocation.districtId,
      selectedLocation.areaId,
      (matched) => {
        setLocationFirestoreShops(matched);
      },
      (err) => {
        console.warn('Location-filtered shops warning:', err.message);
      }
    );
    return unsubscribe;
  }, [selectedLocation.districtId, selectedLocation.areaId]);

  // Real-time collectionGroup marketplace products listener for Home discovery & Search
  useEffect(() => {
    const unsubscribe = subscribeAllMarketplaceProducts(
      (products) => {
        setMarketplaceProducts(products);
      },
      (err) => {
        console.warn('Marketplace products listener warning:', err.message);
      }
    );
    return unsubscribe;
  }, []);

  // Real-time marketplace categories listener
  useEffect(() => {
    const unsubscribe = subscribeCategories((cats) => {
      setCategories(cats);
    });
    return unsubscribe;
  }, []);

  // Determine which Firestore shop's products need live synchronization right now
  const liveTargetShopId = useMemo(() => {
    const candidateId =
      screen === 'shopkeeper'
        ? editorShopId || firestoreShops[0]?.id || null
        : screen === 'shop' || screen === 'checkout'
          ? activeShopId
          : null;
    if (!candidateId) return null;
    const isRemote = firestoreShops.some((s) => s.id === candidateId);
    return isRemote ? candidateId : null;
  }, [screen, editorShopId, activeShopId, firestoreShops]);

  // Real-time Firestore products listener for the currently viewed/edited shop
  useEffect(() => {
    if (!liveTargetShopId) return;
    const unsubscribe = subscribeShopProducts(
      liveTargetShopId,
      (items) => {
        setLiveProductsByShop((prev) => ({
          ...prev,
          [liveTargetShopId]: items,
        }));
      },
      (err) => {
        setStorageError(formatFirebaseErrorMessage(err, lang, 'read'));
      }
    );
    return unsubscribe;
  }, [liveTargetShopId, lang]);

  // Group marketplace collectionGroup products by shopId as instant fallback on shop cards
  const marketplaceByShop = useMemo(() => {
    const map = new Map<string, ProductItem[]>();
    for (const p of marketplaceProducts) {
      if (!p.shopId) continue;
      const arr = map.get(p.shopId) || [];
      arr.push(p);
      map.set(p.shopId, arr);
    }
    return map;
  }, [marketplaceProducts]);

  // Merge Firestore shops with preserved localStorage shops without overwriting local data
  const shops = useMemo<Shop[]>(() => {
    const localById = new Map<string, Shop>();
    for (const ls of localShops) {
      localById.set(ls.id, ls);
    }

    const remoteIds = new Set<string>();
    const mergedRemote: Shop[] = firestoreShops.map((fs) => {
      remoteIds.add(fs.id);
      const cached = localById.get(fs.id);
      const liveItems = liveProductsByShop[fs.id];
      const groupItems = marketplaceByShop.get(fs.id);
      return {
        ...fs,
        items: liveItems ?? groupItems ?? cached?.items ?? [],
      };
    });

    const localOnly = localShops
      .filter((ls) => !remoteIds.has(ls.id))
      .map((ls) => ({ ...ls, source: 'local' as const }));

    return [...mergedRemote, ...localOnly];
  }, [firestoreShops, localShops, liveProductsByShop, marketplaceByShop]);

  // Strictly location-scoped shop list for customer storefront (zero leak outside selected district/area)
  const customerShops = useMemo<Shop[]>(() => {
    const localById = new Map<string, Shop>();
    for (const ls of localShops) {
      localById.set(ls.id, ls);
    }

    const remoteIds = new Set<string>();
    const mergedRemote: Shop[] = locationFirestoreShops
      .filter((fs) => doesShopMatchLocation(fs, selectedLocation))
      .map((fs) => {
        remoteIds.add(fs.id);
        const cached = localById.get(fs.id);
        const liveItems = liveProductsByShop[fs.id];
        const groupItems = marketplaceByShop.get(fs.id);
        return {
          ...fs,
          items: liveItems ?? groupItems ?? cached?.items ?? [],
        };
      });

    const localOnly = localShops
      .filter(
        (ls) =>
          !remoteIds.has(ls.id) &&
          ls.source !== 'firestore' &&
          doesShopMatchLocation(ls, selectedLocation)
      )
      .map((ls) => ({ ...ls, source: 'local' as const }));

    return [...mergedRemote, ...localOnly];
  }, [
    locationFirestoreShops,
    localShops,
    liveProductsByShop,
    marketplaceByShop,
    selectedLocation,
  ]);

  // Prune Firestore-backed duplicates & legacy credentials from localStorage so Firestore remains the sole source of truth
  useEffect(() => {
    const remoteSet = new Set(firestoreShops.map((fs) => fs.id));
    const pruned = localShops.filter(
      (ls) => ls.source !== 'firestore' && !ls.ownerUid && !remoteSet.has(ls.id)
    );
    if (pruned.length !== localShops.length) {
      saveShops(pruned);
      setLocalShops(pruned);
    }
  }, [firestoreShops, localShops]);

  const myEditableShops = useMemo(
    () =>
      shops.filter((s) =>
        s.ownerUid
          ? Boolean(currentUser?.uid && s.ownerUid === currentUser.uid)
          : !s.draftOwnerUid || (currentUser?.uid ? s.draftOwnerUid === currentUser.uid : false)
      ),
    [shops, currentUser?.uid]
  );

  // Keep editorShopId pointing strictly to a shop owned by the signed-in account
  useEffect(() => {
    if (myEditableShops.length === 0) {
      if (editorShopId !== null) setEditorShopId(null);
      return;
    }
    if (!editorShopId || !myEditableShops.some((s) => s.id === editorShopId)) {
      setEditorShopId(myEditableShops[0].id);
    }
  }, [myEditableShops, editorShopId]);

  // Revoke any unlockedShop entry immediately if ownership of that shop transferred away
  useEffect(() => {
    if (!currentUser?.uid || shops.length === 0) return;
    const editableIds = new Set(myEditableShops.map((s) => s.id));
    setUnlockedShops((prev) => {
      const pruned = prev.filter((id) => editableIds.has(id));
      if (pruned.length !== prev.length) {
        saveUnlockedShops(pruned, currentUser.uid);
        return pruned;
      }
      return prev;
    });
  }, [currentUser?.uid, shops.length, myEditableShops]);

  const localOnlyShops = useMemo(
    () =>
      localShops.filter(
        (ls) =>
          ls.source !== 'firestore' &&
          !ls.ownerUid &&
          !firestoreShops.some((fs) => fs.id === ls.id) &&
          (!ls.draftOwnerUid || ls.draftOwnerUid === currentUser?.uid)
      ),
    [localShops, firestoreShops, currentUser?.uid]
  );

  const allVisibleShops = useMemo(
    () => shops.filter(isShopVisibleToCustomers),
    [shops]
  );

  const unreadNotifCount = useMemo(
    () => notifications.filter((n) => !n.isRead).length,
    [notifications]
  );

  const activeShop = shops.find((s) => s.id === activeShopId) || null;
  const activeShopCart = activeShop ? cartByShop[activeShop.id] || {} : {};
  const activeShopParchi = activeShop ? parchiByShop[activeShop.id] || '' : '';
  const activeShopCartStats = getCartStats(activeShop, activeShopCart);
  const multiCartTotals = getMultiShopTotals(cartByShop, parchiByShop, shops);

  function handleChangeLanguage(nextLang: Language) {
    setLang(nextLang);
    localStorage.setItem(STORAGE_KEYS.LANG, nextLang);
  }

  function handleChangeVillageLocation(nextLoc: string) {
    setVillageLocation(nextLoc);
    localStorage.setItem(STORAGE_KEYS.VILLAGE_LOCATION, nextLoc);
  }

  function handleSelectLocation(nextLoc: UserSelectedLocation) {
    setSelectedLocation(nextLoc);
    saveSelectedLocation(nextLoc);
    const label = formatSelectedLocationLabel(
      nextLoc,
      effectiveDistricts,
      effectiveAreas,
      lang
    );
    handleChangeVillageLocation(label);
    if (currentUser) {
      void saveUserSelectedLocationInFirestore(currentUser.uid, nextLoc);
    }

    if (activeShop && !doesShopMatchLocation(activeShop, nextLoc)) {
      setActiveShopId(null);
      setInspectedProduct(null);
      if (screen === 'shop') {
        setScreen('home');
      }
    }
  }

  function handleChangeRadiusMeters(nextRadius: RadiusMetersOption) {
    setRadiusMeters(nextRadius);
    localStorage.setItem(STORAGE_KEYS.RADIUS_METERS, String(nextRadius));
  }

  function handleChangeOrderMode(nextMode: OrderMode) {
    setOrderMode(nextMode);
    localStorage.setItem(STORAGE_KEYS.ORDER_MODE, nextMode);
  }

  function persistLocalShops(nextLocal: Shop[]): boolean {
    const res = saveShops(nextLocal);
    if (!res.ok) {
      setStorageError(res.error || 'Could not save to localStorage.');
      return false;
    }
    setStorageError(null);
    setLocalShops(nextLocal);
    return true;
  }

  async function handleSignInGoogle() {
    try {
      setStorageError(null);
      await signInWithGoogle();
    } catch (err) {
      setStorageError(formatFirebaseErrorMessage(err, lang, 'auth'));
    }
  }

  async function handleSignInEmail(email: string, password: string) {
    setStorageError(null);
    await signInWithEmail(email, password);
  }

  async function handleSignUpEmail(
    email: string,
    password: string,
    displayName: string
  ): Promise<EmailSignUpResult> {
    setStorageError(null);
    const result = await signUpWithEmail(email, password, displayName);
    const cleanName = result.displayName.trim();
    const cleanEmail = (result.credential.user.email || email).trim();
    if (cleanName) {
      localStorage.setItem(STORAGE_KEYS.CUST_NAME, cleanName);
    }
    if (cleanEmail) {
      localStorage.setItem(STORAGE_KEYS.CUST_EMAIL, cleanEmail);
    }
    setCurrentUser(auth.currentUser);
    setAuthRefreshTick((n) => n + 1);
    if (auth.currentUser?.emailVerified) {
      void upsertUserProfileInFirestore(
        auth.currentUser,
        undefined,
        cleanName || undefined
      );
    }
    return result;
  }

  async function handleResetPassword(email: string) {
    setStorageError(null);
    await sendPasswordResetForEmail(email);
  }

  async function handleResendVerification() {
    if (!auth.currentUser) return;
    await resendVerificationEmail(auth.currentUser);
  }

  async function handleRefreshAuthUser() {
    if (!auth.currentUser) return;
    await auth.currentUser.reload();
    await auth.currentUser.getIdToken(true);
    setCurrentUser(auth.currentUser);
    setAuthRefreshTick((n) => n + 1);
    if (auth.currentUser.emailVerified) {
      void upsertUserProfileInFirestore(
        auth.currentUser,
        undefined,
        localStorage.getItem(STORAGE_KEYS.CUST_NAME) || undefined
      );
      const flag = await checkIsAdminUser(auth.currentUser);
      setIsAdmin(flag);
      showToast(
        lang === 'bn'
          ? 'ইমেল সফলভাবে ভেরিফাই হয়েছে!'
          : 'Email verified successfully!',
        'info'
      );
    }
  }

  async function handleToggleFavorite(input: {
    targetType: 'shop' | 'product';
    shopId: string;
    productId?: string;
    title: string;
    subtitle?: string;
    imageUrl?: string;
  }) {
    if (!currentUser) {
      showToast(
        lang === 'bn'
          ? 'পছন্দের তালিকা সেভ করতে প্রোফাইল থেকে সাইন ইন করুন।'
          : 'Sign in on Profile to save favorites across your devices.',
        'info'
      );
      return;
    }
    if (!currentUser.emailVerified) {
      showToast(tr.reviewVerifyEmailHint, 'error');
      return;
    }
    const existing = favorites.some((f) =>
      input.targetType === 'product'
        ? f.targetType === 'product' &&
          f.shopId === input.shopId &&
          f.productId === input.productId
        : f.targetType === 'shop' && f.shopId === input.shopId
    );
    try {
      const added = await toggleFavoriteInFirestore({
        userId: currentUser.uid,
        currentlyFavorited: existing,
        ...input,
      });
      showToast(
        added
          ? lang === 'bn'
            ? `"${input.title}" পছন্দে যোগ করা হয়েছে।`
            : `Saved "${input.title}" to Favorites.`
          : lang === 'bn'
            ? `"${input.title}" পছন্দ থেকে সরানো হয়েছে।`
            : `Removed "${input.title}" from Favorites.`,
        'info'
      );
    } catch (err) {
      showToast(formatFirebaseErrorMessage(err, lang, 'write'), 'error');
    }
  }

  async function handleSignOutGoogle() {
    const prevUid = currentUser?.uid;
    try {
      await signOutGoogle();
      if (prevUid) {
        clearUserOrderCache(prevUid);
        saveUnlockedShops([], prevUid);
      } else {
        clearUserOrderCache(null);
      }
      setUnlockedShops([]);
      setEditorShopId(null);
      setCustomerOrders([]);
      setFavorites([]);
      setNotifications([]);
      setCartByShop({});
      setParchiByShop({});
      setStorageError(null);
    } catch (err) {
      setStorageError(formatFirebaseErrorMessage(err, lang, 'auth'));
    }
  }

  function handleOpenShop(shopId: string) {
    setActiveShopId(shopId);
    setSearchQuery('');
    setScreen('shop');
    window.scrollTo(0, 0);
  }

  function applyCartDelta(shopId: string, itemId: string, delta: number) {
    setCartByShop((prev) => {
      const shopCart = prev[shopId] || {};
      const nextQty = (shopCart[itemId] || 0) + delta;
      const nextShopCart = { ...shopCart };
      if (nextQty <= 0) {
        delete nextShopCart[itemId];
      } else {
        nextShopCart[itemId] = nextQty;
      }
      const nextAll = { ...prev };
      if (Object.keys(nextShopCart).length === 0) {
        delete nextAll[shopId];
      } else {
        nextAll[shopId] = nextShopCart;
      }
      return nextAll;
    });
  }

  function handleUpdateProductQty(
    item: ProductItem,
    delta: number,
    targetShop?: Shop
  ) {
    const resolvedShop =
      targetShop ||
      (item.shopId ? shops.find((s) => s.id === item.shopId) : undefined) ||
      activeShop;
    if (!resolvedShop) return;
    if (!isShopOpenForOrders(resolvedShop)) return;

    applyCartDelta(resolvedShop.id, item.id, delta);
  }

  function handleBuyNow(item: ProductItem, targetShop?: Shop) {
    const resolvedShop =
      targetShop ||
      (item.shopId ? shops.find((s) => s.id === item.shopId) : undefined) ||
      activeShop;
    if (!resolvedShop) return;
    if (!isShopOpenForOrders(resolvedShop)) return;

    const currentQty = cartByShop[resolvedShop.id]?.[item.id] || 0;
    if (currentQty === 0) {
      applyCartDelta(resolvedShop.id, item.id, 1);
    }
    setActiveShopId(resolvedShop.id);
    setScreen('checkout');
    window.scrollTo(0, 0);
  }

  function handleCustomParchiChangeForActiveShop(val: string) {
    if (!activeShop) return;
    setParchiByShop((prev) => {
      const next = { ...prev };
      if (val.trim().length === 0 && !val) {
        delete next[activeShop.id];
      } else {
        next[activeShop.id] = val;
      }
      return next;
    });
  }

  function handleOpenShopkeeper(openOnboarding = false) {
    if (activeShopId && myEditableShops.some((s) => s.id === activeShopId)) {
      setEditorShopId(activeShopId);
    } else if (!editorShopId || !myEditableShops.some((s) => s.id === editorShopId)) {
      setEditorShopId(myEditableShops[0]?.id || null);
    }
    setShopkeeperStartOnboarding(openOnboarding || myEditableShops.length === 0);
    setScreen('shopkeeper');
    window.scrollTo(0, 0);
  }

  function handleUnlockShop(shopId: string) {
    const uid = currentUser?.uid;
    if (!uid) return;
    setUnlockedShops((prev) => {
      if (prev.includes(shopId)) return prev;
      const next = [...prev, shopId];
      saveUnlockedShops(next, uid);
      return next;
    });
  }

  function handleLockShop(shopId: string) {
    const uid = currentUser?.uid;
    setUnlockedShops((prev) => {
      const next = prev.filter((id) => id !== shopId);
      saveUnlockedShops(next, uid);
      return next;
    });
  }

  function handleLogoutAll() {
    setUnlockedShops([]);
    saveUnlockedShops([], currentUser?.uid);
    setScreen('home');
    window.scrollTo(0, 0);
  }

  async function handleCreateShop(newShop: Shop, pin: string): Promise<boolean> {
    if (!currentUser) {
      setStorageError(tr.signInRequiredToCreateShop);
      return false;
    }

    try {
      setStorageError(null);
      if (isAdmin && !hasRemoteLocations) {
        await seedDefaultLocationsInFirestore();
      }
      const savedId = await createShopInFirestore(newShop, pin, currentUser.uid);
      void upsertUserProfileInFirestore(currentUser, 'shopkeeper');
      persistLocalShops(
        localShops.filter((s) => s.id !== savedId && s.id !== newShop.id)
      );
      handleUnlockShop(savedId);
      setEditorShopId(savedId);
      return true;
    } catch (err) {
      setStorageError(formatFirebaseErrorMessage(err, lang, 'write'));
      return false;
    }
  }

  async function handleUpdateShopDetails(
    updated: Shop,
    newPin?: string
  ): Promise<boolean> {
    const { pin: _p, pinHash: _h, pinSalt: _s, ...cleanUpdated } = updated;
    if (updated.source === 'firestore' || updated.ownerUid) {
      if (!currentUser) {
        setStorageError(tr.signInRequiredToCreateShop);
        return false;
      }
      try {
        setStorageError(null);
        if (isAdmin && !hasRemoteLocations) {
          await seedDefaultLocationsInFirestore();
        }
        await updateShopDetailsInFirestore(cleanUpdated, newPin);
        if (localShops.some((s) => s.id === updated.id)) {
          persistLocalShops(localShops.filter((s) => s.id !== updated.id));
        }
        return true;
      } catch (err) {
        setStorageError(formatFirebaseErrorMessage(err, lang, 'write'));
        return false;
      }
    }

    let localHashedPatch: { pinHash?: string; pinSalt?: string } = {};
    if (newPin && /^\d{4,8}$/.test(newPin)) {
      const hashed = await createHashedPinRecord(newPin);
      localHashedPatch = { pinHash: hashed.pinHash, pinSalt: hashed.pinSalt };
    }
    const nextLocal = localShops.map((s) => {
      if (s.id !== updated.id) return s;
      return {
        ...cleanUpdated,
        ...(localHashedPatch.pinHash
          ? localHashedPatch
          : s.pinHash && s.pinSalt
            ? { pinHash: s.pinHash, pinSalt: s.pinSalt }
            : s.pin
              ? { pin: s.pin }
              : {}),
      };
    });
    return persistLocalShops(nextLocal);
  }

  async function handleDeleteShop(shopId: string): Promise<void> {
    const target = shops.find((s) => s.id === shopId);
    if (target?.source === 'firestore' || target?.ownerUid) {
      if (!currentUser) {
        setStorageError(tr.signInRequiredToCreateShop);
        return;
      }
      try {
        setStorageError(null);
        await deleteShopInFirestore(shopId);
      } catch (err) {
        setStorageError(formatFirebaseErrorMessage(err, lang, 'delete'));
        return;
      }
    }

    if (target?.photoStoragePath) {
      void deleteShopPhotoFromStorage(target.photoStoragePath);
    }

    const nextLocal = localShops.filter((s) => s.id !== shopId);
    persistLocalShops(nextLocal);
    handleLockShop(shopId);
    if (activeShopId === shopId) {
      setActiveShopId(null);
    }
    setCartByShop((prev) => {
      if (!prev[shopId]) return prev;
      const next = { ...prev };
      delete next[shopId];
      return next;
    });
    setParchiByShop((prev) => {
      if (!prev[shopId]) return prev;
      const next = { ...prev };
      delete next[shopId];
      return next;
    });
    const remaining = shops.filter((s) => s.id !== shopId);
    setEditorShopId(remaining[0]?.id || null);
  }

  async function handleAddProduct(
    shop: Shop,
    item: ProductItem
  ): Promise<boolean> {
    if (shop.source === 'firestore' || shop.ownerUid) {
      if (!currentUser) {
        setStorageError(tr.signInRequiredToCreateShop);
        return false;
      }
      try {
        setStorageError(null);
        await addProductInFirestore(
          shop.id,
          shop.ownerUid || currentUser.uid,
          item
        );
        return true;
      } catch (err) {
        setStorageError(formatFirebaseErrorMessage(err, lang, 'write'));
        return false;
      }
    }

    const nextLocal = localShops.map((s) =>
      s.id === shop.id ? { ...s, items: [item, ...s.items] } : s
    );
    return persistLocalShops(nextLocal);
  }

  async function handleUpdateProduct(
    shop: Shop,
    updatedItem: ProductItem
  ): Promise<boolean> {
    if (shop.source === 'firestore' || shop.ownerUid) {
      if (!currentUser) {
        setStorageError(tr.signInRequiredToCreateShop);
        return false;
      }
      try {
        setStorageError(null);
        await updateProductInFirestore(shop.id, updatedItem);
        return true;
      } catch (err) {
        setStorageError(formatFirebaseErrorMessage(err, lang, 'write'));
        return false;
      }
    }

    const nextLocal = localShops.map((s) =>
      s.id === shop.id
        ? {
            ...s,
            items: s.items.map((i) =>
              i.id === updatedItem.id ? updatedItem : i
            ),
          }
        : s
    );
    return persistLocalShops(nextLocal);
  }

  async function handleDeleteProduct(
    shop: Shop,
    productId: string
  ): Promise<boolean> {
    if (shop.source === 'firestore' || shop.ownerUid) {
      if (!currentUser) {
        setStorageError(tr.signInRequiredToCreateShop);
        return false;
      }
      try {
        setStorageError(null);
        await deleteProductInFirestore(shop.id, productId);
        return true;
      } catch (err) {
        setStorageError(formatFirebaseErrorMessage(err, lang, 'delete'));
        return false;
      }
    }

    const nextLocal = localShops.map((s) =>
      s.id === shop.id
        ? { ...s, items: s.items.filter((i) => i.id !== productId) }
        : s
    );
    return persistLocalShops(nextLocal);
  }

  async function handleSyncLocalShops(): Promise<SyncLocalResult> {
    if (!currentUser) {
      return {
        synced: 0,
        skippedNames: [],
        error: tr.signInRequiredToCreateShop,
      };
    }
    if (localOnlyShops.length === 0) {
      return { synced: 0, skippedNames: [] };
    }

    let synced = 0;
    const skippedNames: string[] = [];
    const syncedIds = new Set<string>();

    try {
      setStorageError(null);
      for (const ls of localOnlyShops) {
        const normalizedWa = normalizeIndianWhatsApp(ls.whatsapp);
        if (
          !isValidIndian12DigitWhatsApp(normalizedWa) ||
          !ls.districtId ||
          !ls.areaId
        ) {
          skippedNames.push(ls.name || ls.id);
          continue;
        }
        const pin = /^\d{4,8}$/.test(String(ls.pin || ''))
          ? String(ls.pin)
          : '';
        if (!pin) {
          skippedNames.push(ls.name || ls.id);
          continue;
        }
        const safeId = sanitizeId(ls.id, `shop-${Date.now().toString(36)}`);
        const shopToUpload: Shop = {
          ...ls,
          id: safeId,
          whatsapp: normalizedWa,
        };

        await createShopInFirestore(shopToUpload, pin, currentUser.uid);
        syncedIds.add(ls.id);
        synced += 1;
      }

      if (synced > 0) {
        persistLocalShops(localShops.filter((item) => !syncedIds.has(item.id)));
      }
      return { synced, skippedNames };
    } catch (err) {
      const msg = formatFirebaseErrorMessage(err, lang, 'sync');
      setStorageError(msg);
      return { synced, skippedNames, error: msg };
    }
  }

  async function handleClearAllShops() {
    if (currentUser) {
      const ownedRemote = firestoreShops.filter(
        (s) => s.ownerUid === currentUser.uid
      );
      for (const s of ownedRemote) {
        try {
          await deleteShopInFirestore(s.id);
        } catch (err) {
          setStorageError(formatFirebaseErrorMessage(err, lang, 'delete'));
        }
      }
    }

    const remainingLocal = localShops.filter(
      (ls) => ls.draftOwnerUid && ls.draftOwnerUid !== currentUser?.uid
    );
    persistLocalShops(remainingLocal);
    setActiveShopId(null);
    setEditorShopId(null);
    setCartByShop({});
    setParchiByShop({});
    setUnlockedShops([]);
    saveUnlockedShops([], currentUser?.uid);
    setShopkeeperStartOnboarding(true);
  }

  function handleOpenRides(
    categoryId?: string,
    subTab: 'book' | 'history' = 'book'
  ) {
    setRideInitialCategoryId(categoryId || null);
    setRideInitialSubTab(subTab);
    setScreen('rides');
    window.scrollTo(0, 0);
  }

  function handleOpenDriverPortal() {
    setScreen('driver');
    window.scrollTo(0, 0);
  }

  function handleBack() {
    if (screen === 'checkout') {
      setScreen('shop');
    } else if (screen === 'driver') {
      setScreen('rides');
    } else {
      setScreen('home');
    }
    window.scrollTo(0, 0);
  }

  const headerSubtitle =
    screen === 'home'
      ? `${tr.stripPrefix} · ${tr.stripCod}`
      : screen === 'categories'
        ? tr.categoriesSub
        : screen === 'rides'
          ? tr.ridesSub
          : screen === 'driver'
            ? tr.driverPortalSub
            : screen === 'shop' && activeShop
              ? `${translateCategory(lang, activeShop.category)} · ${activeShop.distanceMeters}m ${tr.away}`
              : screen === 'checkout'
                ? tr.checkoutSub
                : screen === 'orders'
                  ? tr.ordersSub
                  : screen === 'profile'
                    ? tr.profileSub
                    : screen === 'admin'
                      ? tr.adminSub
                      : tr.shopkeeperSub;

  const inspectedShopId =
    inspectedProduct?.shop?.id || inspectedProduct?.item.shopId || '';
  const inspectedQty =
    inspectedProduct && inspectedShopId
      ? cartByShop[inspectedShopId]?.[inspectedProduct.item.id] || 0
      : 0;

  // Hide 5-tab mobile bottom nav when ShopScreen sticky checkout bar is active so aggregate sticky height <= 15%
  const showMobileBottomNav = !(
    screen === 'shop' &&
    (activeShopCartStats.count > 0 || activeShopParchi.trim().length > 0)
  );

  return (
    <div className="flex min-h-screen flex-col bg-[#f5f8f6] text-[#111c16] pb-16 md:pb-0">
      {mapQuotaExceeded && (
        <div
          role="alert"
          className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-center text-xs font-semibold text-amber-950"
        >
          Map display paused — the preview&apos;s daily demo quota is full. Add
          your own key in project Settings (from{' '}
          <a
            href="https://console.cloud.google.com/apis/credentials"
            target="_blank"
            rel="noopener noreferrer"
            className="underline font-bold"
          >
            Google Cloud Credentials
          </a>
          ) to continue mapping.
        </div>
      )}

      {/* Three-Zone Sticky Top Header */}
      <header className="sticky top-0 z-30 w-full max-w-full border-b border-stone-200/90 bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between gap-2 px-3 min-[375px]:gap-2.5 min-[375px]:px-4 sm:px-6 md:grid md:h-16 md:grid-cols-[1fr_auto_1fr] md:gap-4">
          {/* Zone 1: Brand Wordmark / Back Button */}
          <div className="flex min-w-0 flex-1 items-center justify-start gap-1.5 sm:gap-2.5 md:flex-initial md:shrink-0">
            {screen !== 'home' && (
              <button
                type="button"
                onClick={handleBack}
                aria-label={tr.backToHome}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-stone-200 bg-white text-stone-700 transition-colors hover:bg-stone-50"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setScreen('home');
                window.scrollTo(0, 0);
              }}
              className="flex min-w-0 max-w-full items-center gap-1.5 sm:gap-2.5 text-left whitespace-nowrap md:shrink-0 focus:outline-none"
            >
              <VillageLogo className="h-7 w-7 min-[375px]:h-8 min-[375px]:w-8 shrink-0" />
              <span className="font-display min-w-0 truncate text-[13px] min-[360px]:text-sm sm:max-w-[230px] sm:text-lg font-bold tracking-tight text-[#14532d]">
                {screen === 'shop' && activeShop
                  ? activeShop.name
                  : tr.brandName}
              </span>
            </button>
          </div>

          {/* Zone 2: Centered Concise Nav Links (Desktop/Tablet) */}
          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center justify-center gap-5 text-sm font-semibold text-stone-600"
          >
            <button
              type="button"
              onClick={() => setScreen('home')}
              className={`whitespace-nowrap shrink-0 py-1 transition-colors hover:text-[#14532d] ${
                screen === 'home'
                  ? 'text-[#14532d] underline decoration-2 underline-offset-8'
                  : ''
              }`}
            >
              {tr.navMarket}
            </button>
            <button
              type="button"
              onClick={() => setScreen('categories')}
              className={`whitespace-nowrap shrink-0 py-1 transition-colors hover:text-[#14532d] ${
                screen === 'categories'
                  ? 'text-[#14532d] underline decoration-2 underline-offset-8'
                  : ''
              }`}
            >
              {tr.navCategories}
            </button>
            <button
              type="button"
              onClick={() => handleOpenRides(undefined, 'book')}
              className={`whitespace-nowrap shrink-0 py-1 transition-colors hover:text-[#14532d] ${
                screen === 'rides' || screen === 'driver'
                  ? 'text-[#14532d] underline decoration-2 underline-offset-8'
                  : ''
              }`}
            >
              {tr.navRides}
            </button>
            <button
              type="button"
              onClick={() => setScreen('orders')}
              className={`whitespace-nowrap shrink-0 py-1 transition-colors hover:text-[#14532d] ${
                screen === 'orders'
                  ? 'text-[#14532d] underline decoration-2 underline-offset-8'
                  : ''
              }`}
            >
              {tr.navOrders}
            </button>
            <button
              type="button"
              onClick={() => handleOpenShopkeeper(false)}
              className={`whitespace-nowrap shrink-0 py-1 transition-colors hover:text-[#14532d] ${
                screen === 'shopkeeper'
                  ? 'text-[#14532d] underline decoration-2 underline-offset-8'
                  : ''
              }`}
            >
              {tr.shopkeeperMode}
            </button>
            <button
              type="button"
              onClick={() => setScreen('profile')}
              className={`whitespace-nowrap shrink-0 py-1 transition-colors hover:text-[#14532d] ${
                screen === 'profile' || screen === 'admin'
                  ? 'text-[#14532d] underline decoration-2 underline-offset-8'
                  : ''
              }`}
            >
              {tr.navProfile}
            </button>
          </nav>

          {/* Zone 3: Quick Rides (Mobile) + Language Switch + Notifications + Cart CTA */}
          <div className="flex shrink-0 items-center justify-end gap-1.5 min-[390px]:gap-2">
            <button
              type="button"
              onClick={() => handleOpenRides(undefined, 'book')}
              className={`md:hidden inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-xl border px-2 min-[390px]:px-2.5 text-[11px] min-[390px]:text-xs font-bold transition-colors whitespace-nowrap ${
                screen === 'rides' || screen === 'driver'
                  ? 'border-[#14532d] bg-[#14532d] text-white'
                  : 'border-[#14532d]/25 bg-[#eef6f1] text-[#14532d]'
              }`}
            >
              <Car className="h-3.5 w-3.5 shrink-0" />
              <span>{tr.navRides}</span>
            </button>

            <div
              className="inline-flex shrink-0 items-center overflow-hidden rounded-xl border border-stone-200 bg-[#f5f8f6] p-0.5"
              role="group"
              aria-label="Language"
            >
              <button
                type="button"
                onClick={() => handleChangeLanguage('en')}
                className={`min-h-[32px] rounded-lg px-2 min-[390px]:px-2.5 text-[11px] min-[390px]:text-xs font-bold transition-colors whitespace-nowrap ${
                  lang === 'en'
                    ? 'bg-[#14532d] text-white shadow-xs'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                EN
              </button>
              <button
                type="button"
                onClick={() => handleChangeLanguage('bn')}
                className={`min-h-[32px] rounded-lg px-2 min-[390px]:px-2.5 text-[11px] min-[390px]:text-xs font-bold transition-colors whitespace-nowrap ${
                  lang === 'bn'
                    ? 'bg-[#14532d] text-white shadow-xs'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                বাংলা
              </button>
            </div>

            <button
              type="button"
              onClick={() => setNotificationsOpen(true)}
              aria-label={tr.notificationsTitle}
              className="relative flex h-11 w-11 min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border border-stone-200 bg-white text-stone-700 transition-colors hover:bg-[#eef6f1] hover:text-[#14532d] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#14532d]/30"
            >
              <Bell className="h-[18px] w-[18px]" />
              {unreadNotifCount > 0 && (
                <span className="font-mono-nums absolute right-1 top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-red-600 px-1 text-[9px] font-bold leading-none text-white">
                  {unreadNotifCount > 9 ? '9+' : unreadNotifCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setCartDrawerOpen(true)}
              className="hidden sm:inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#14532d] px-3.5 text-xs font-bold text-white shadow-xs transition-colors hover:bg-[#0f4022] whitespace-nowrap shrink-0"
            >
              <ShoppingBag className="h-4 w-4" />
              <span>{tr.navCart}</span>
              {multiCartTotals.itemCount > 0 && (
                <span className="font-mono-nums rounded-md bg-white/20 px-1.5 py-0.5 text-[11px]">
                  {multiCartTotals.itemCount}
                </span>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Container */}
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-5 sm:px-6 sm:py-7">
        {screen !== 'home' && (
          <div className="mb-5 flex flex-wrap items-baseline justify-between gap-2 border-b border-stone-200/80 pb-3">
            <h1 className="font-display text-xl font-bold tracking-tight text-stone-900 sm:text-2xl">
              {screen === 'categories'
                ? tr.categoriesTitle
                : screen === 'rides'
                  ? tr.ridesTitle
                  : screen === 'driver'
                    ? tr.driverPortalTitle
                    : screen === 'shop' && activeShop
                      ? activeShop.name
                      : screen === 'checkout'
                        ? tr.checkoutTitle
                        : screen === 'orders'
                          ? tr.ordersTitle
                          : screen === 'profile'
                            ? tr.profileTitle
                            : screen === 'admin'
                              ? tr.adminTitle
                              : tr.selectYourShop}
            </h1>
            <p className="text-xs font-medium text-stone-500">
              {headerSubtitle}
            </p>
          </div>
        )}

        {toastBanner && (
          <div
            role="status"
            className={`mb-4 rounded-2xl border px-4 py-2.5 text-xs font-semibold ${
              toastBanner.tone === 'error'
                ? 'border-red-200 bg-red-50 text-red-700'
                : 'border-emerald-200 bg-[#eef6f1] text-[#14532d]'
            }`}
          >
            {toastBanner.msg}
          </div>
        )}

        {storageError && (
          <div className="mb-5 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-700">
            {storageError}
          </div>
        )}

        {screen === 'home' && (
          <HomeScreen
            lang={lang}
            shops={customerShops}
            allVisibleShops={allVisibleShops}
            marketplaceProducts={marketplaceProducts}
            customCategories={categories}
            homepageConfig={publishedHomepageConfig}
            cartByShop={cartByShop}
            selectedCategory={selectedCategory}
            districts={effectiveDistricts}
            areas={effectiveAreas}
            selectedLocation={selectedLocation}
            radiusMeters={radiusMeters}
            orderMode={orderMode}
            userCoords={userCoords}
            onCoordsDetected={setUserCoords}
            reviews={reviews}
            offers={offers}
            favorites={favorites}
            favoritesOnly={favoritesOnly}
            onToggleFavoritesOnly={() => setFavoritesOnly((prev) => !prev)}
            onToggleFavorite={handleToggleFavorite}
            onSelectLocation={handleSelectLocation}
            onChangeRadiusMeters={handleChangeRadiusMeters}
            onChangeOrderMode={handleChangeOrderMode}
            onSelectCategory={setSelectedCategory}
            onOpenCategoriesPage={() => {
              setScreen('categories');
              window.scrollTo(0, 0);
            }}
            onOpenOrders={() => {
              setScreen('orders');
              window.scrollTo(0, 0);
            }}
            onOpenShop={handleOpenShop}
            onOpenShopkeeper={handleOpenShopkeeper}
            onInspectProduct={(item, shop) => {
              const parent =
                shop ||
                (item.shopId
                  ? customerShops.find((s) => s.id === item.shopId) ||
                    allVisibleShops.find((s) => s.id === item.shopId)
                  : undefined);
              setInspectedProduct({ item, shop: parent });
            }}
            onUpdateQty={handleUpdateProductQty}
            onBuyNow={handleBuyNow}
            transportSettings={transportSettings}
            vehicleCategories={vehicleCategories}
            availableVehicles={availableVehicles}
            onOpenRides={handleOpenRides}
            onOpenDriverPortal={handleOpenDriverPortal}
          />
        )}

        {screen === 'categories' && (
          <CategoriesScreen
            lang={lang}
            shops={customerShops}
            allVisibleShops={allVisibleShops}
            marketplaceProducts={marketplaceProducts}
            customCategories={categories}
            selectedCategory={selectedCategory}
            radiusMeters={radiusMeters}
            districts={effectiveDistricts}
            areas={effectiveAreas}
            selectedLocation={selectedLocation}
            userCoords={userCoords}
            onCoordsDetected={setUserCoords}
            reviews={reviews}
            offers={offers}
            favorites={favorites}
            onToggleFavorite={handleToggleFavorite}
            cartByShop={cartByShop}
            onSelectLocation={handleSelectLocation}
            onSelectCategory={setSelectedCategory}
            onOpenShop={handleOpenShop}
            onInspectProduct={(item, shop) => {
              const parent =
                shop ||
                (item.shopId
                  ? customerShops.find((s) => s.id === item.shopId) ||
                    allVisibleShops.find((s) => s.id === item.shopId)
                  : undefined);
              setInspectedProduct({ item, shop: parent });
            }}
            onUpdateQty={handleUpdateProductQty}
            onBuyNow={handleBuyNow}
          />
        )}

        {screen === 'shop' && activeShop && (
          <ShopScreen
            lang={lang}
            shop={activeShop}
            cart={activeShopCart}
            customParchi={activeShopParchi}
            searchQuery={searchQuery}
            orderMode={orderMode}
            offers={offers}
            reviews={reviews}
            customerOrders={customerOrders}
            currentUser={currentUser}
            isAdmin={isAdmin}
            favorites={favorites}
            onToggleFavorite={handleToggleFavorite}
            onOpenProfile={() => {
              setScreen('profile');
              window.scrollTo(0, 0);
            }}
            onNotify={showToast}
            onChangeOrderMode={handleChangeOrderMode}
            onSearchChange={setSearchQuery}
            onUpdateQty={handleUpdateProductQty}
            onBuyNow={handleBuyNow}
            onCustomParchiChange={handleCustomParchiChangeForActiveShop}
            onInspectProduct={(item, shop) =>
              setInspectedProduct({ item, shop: shop || activeShop })
            }
            onProceedCheckout={() => {
              setScreen('checkout');
              window.scrollTo(0, 0);
            }}
          />
        )}

        {screen === 'checkout' && (
          <CheckoutScreen
            lang={lang}
            shops={shops}
            cartByShop={cartByShop}
            parchiByShop={parchiByShop}
            orderMode={orderMode}
            offers={offers}
            onChangeOrderMode={handleChangeOrderMode}
            currentUser={currentUser}
            onSignInGoogle={handleSignInGoogle}
            onOpenProfile={() => {
              setScreen('profile');
              window.scrollTo(0, 0);
            }}
            onOrderComplete={(orderedShopIds) => {
              setCartByShop((prev) => {
                const next = { ...prev };
                for (const sid of orderedShopIds) delete next[sid];
                return next;
              });
              setParchiByShop((prev) => {
                const next = { ...prev };
                for (const sid of orderedShopIds) delete next[sid];
                return next;
              });
            }}
            onTrackOrders={() => {
              setScreen('orders');
              window.scrollTo(0, 0);
            }}
            onContinueShopping={() => {
              setScreen('home');
              window.scrollTo(0, 0);
            }}
          />
        )}

        {screen === 'orders' && (
          <CustomerOrdersScreen
            lang={lang}
            shops={shops}
            currentUser={currentUser}
            reviews={reviews}
            isAdmin={isAdmin}
            onSignInGoogle={handleSignInGoogle}
            onOpenProfile={() => {
              setScreen('profile');
              window.scrollTo(0, 0);
            }}
            onNotify={showToast}
            onBrowseMarket={() => {
              setScreen('home');
              window.scrollTo(0, 0);
            }}
          />
        )}

        {screen === 'profile' && (
          <ProfileScreen
            lang={lang}
            currentUser={currentUser}
            authRefreshTick={authRefreshTick}
            isAdmin={isAdmin}
            villageLocation={villageLocation}
            districts={effectiveDistricts}
            areas={effectiveAreas}
            selectedLocation={selectedLocation}
            radiusMeters={radiusMeters}
            orderMode={orderMode}
            favorites={favorites}
            onOpenShop={handleOpenShop}
            onChangeLanguage={handleChangeLanguage}
            onChangeVillageLocation={handleChangeVillageLocation}
            onSelectLocation={handleSelectLocation}
            onChangeRadiusMeters={handleChangeRadiusMeters}
            onChangeOrderMode={handleChangeOrderMode}
            onSignInGoogle={handleSignInGoogle}
            onSignInEmail={handleSignInEmail}
            onSignUpEmail={handleSignUpEmail}
            onResetPassword={handleResetPassword}
            onResendVerification={handleResendVerification}
            onRefreshAuthUser={handleRefreshAuthUser}
            onSignOutGoogle={handleSignOutGoogle}
            onOpenOrders={() => {
              setScreen('orders');
              window.scrollTo(0, 0);
            }}
            onOpenRides={(subTab) => handleOpenRides(undefined, subTab)}
            onOpenDriverPortal={handleOpenDriverPortal}
            onOpenShopkeeper={() => handleOpenShopkeeper(false)}
            onOpenAdmin={() => {
              setScreen('admin');
              window.scrollTo(0, 0);
            }}
          />
        )}

        {screen === 'rides' && (
          <TransportBookingScreen
            lang={lang}
            currentUser={currentUser}
            quotaExceeded={mapQuotaExceeded}
            transportSettings={transportSettings}
            vehicleCategories={vehicleCategories}
            availableVehicles={availableVehicles}
            initialCategoryId={rideInitialCategoryId}
            initialSubTab={rideInitialSubTab}
            onSignInGoogle={handleSignInGoogle}
            onOpenProfile={() => {
              setScreen('profile');
              window.scrollTo(0, 0);
            }}
            onOpenDriverPortal={handleOpenDriverPortal}
            onRequestConfirm={(req) => setConfirmState(req)}
          />
        )}

        {screen === 'driver' && (
          <DriverPortalScreen
            lang={lang}
            currentUser={currentUser}
            vehicleCategories={vehicleCategories}
            onSignInGoogle={handleSignInGoogle}
            onOpenProfile={() => {
              setScreen('profile');
              window.scrollTo(0, 0);
            }}
            onRequestConfirm={(req) => setConfirmState(req)}
          />
        )}

        {screen === 'shopkeeper' && (
          <ShopkeeperScreen
            lang={lang}
            shops={shops}
            categories={categories}
            offers={offers}
            districts={effectiveDistricts}
            areas={effectiveAreas}
            selectedLocation={selectedLocation}
            hasRemoteLocations={hasRemoteLocations}
            unlockedShops={unlockedShops}
            editorShopId={editorShopId}
            initialShowOnboarding={shopkeeperStartOnboarding}
            currentUser={currentUser}
            isAdmin={isAdmin}
            adminOwnerEmailByUid={adminOwnerEmailByUid}
            localOnlyCount={localOnlyShops.length}
            onSignInGoogle={handleSignInGoogle}
            onOpenProfile={() => {
              setScreen('profile');
              window.scrollTo(0, 0);
            }}
            onSignOutGoogle={handleSignOutGoogle}
            onSyncLocalShops={handleSyncLocalShops}
            onSelectEditorShop={setEditorShopId}
            onUnlockShop={handleUnlockShop}
            onLockShop={handleLockShop}
            onOpenNotifications={() => setNotificationsOpen(true)}
            onShopPinResetSuccess={(shopId) => {
              handleLockShop(shopId);
              const nextLocal = localShops.map((s) => {
                if (s.id !== shopId) return s;
                const { pin: _p, pinHash: _h, pinSalt: _s, ...rest } = s;
                return rest;
              });
              persistLocalShops(nextLocal);
            }}
            onLogoutAll={handleLogoutAll}
            onCreateShop={handleCreateShop}
            onUpdateShopDetails={handleUpdateShopDetails}
            onAddProduct={handleAddProduct}
            onUpdateProduct={handleUpdateProduct}
            onDeleteProduct={handleDeleteProduct}
            onDeleteShop={handleDeleteShop}
            onClearAllShops={handleClearAllShops}
            onRequestConfirm={(req) => setConfirmState(req)}
          />
        )}

        {screen === 'admin' && isAdmin && (
          <>
            {previewHomepageConfig && isPrimaryAdminUser(currentUser) && (
              <div className="space-y-5">
                <div className="sticky top-16 z-20 flex flex-col gap-3 rounded-2xl border-2 border-amber-400 bg-amber-50 p-3.5 shadow-md sm:flex-row sm:items-center sm:justify-between">
                  <p className="text-xs font-bold text-amber-950">
                    {tr.homepagePreviewNotice}
                  </p>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={previewActionBusy}
                      onClick={() => setPreviewHomepageConfig(null)}
                      className="min-h-[36px] rounded-xl border border-stone-300 bg-white px-3 text-xs font-bold text-stone-800 hover:bg-stone-50"
                    >
                      {tr.homepageExitPreviewBtn}
                    </button>
                    <button
                      type="button"
                      disabled={previewActionBusy}
                      onClick={() =>
                        setConfirmState({
                          message:
                            'Revert draft homepage changes back to the published homepage?',
                          danger: true,
                          onConfirm: async () => {
                            if (!currentUser) return;
                            setPreviewActionBusy(true);
                            try {
                              await revertHomepageDraftInFirestore(
                                publishedHomepageConfig,
                                currentUser
                              );
                              setPreviewHomepageConfig(null);
                            } catch (err) {
                              setStorageError(
                                formatFirebaseErrorMessage(err, lang, 'write')
                              );
                            } finally {
                              setPreviewActionBusy(false);
                            }
                          },
                        })
                      }
                      className="min-h-[36px] rounded-xl border border-red-200 bg-red-50 px-3 text-xs font-bold text-red-700 hover:bg-red-100"
                    >
                      {tr.homepageRevertBtn}
                    </button>
                    <button
                      type="button"
                      disabled={previewActionBusy}
                      onClick={async () => {
                        if (!currentUser || !previewHomepageConfig) return;
                        setPreviewActionBusy(true);
                        try {
                          await publishHomepageConfigInFirestore(
                            previewHomepageConfig,
                            currentUser
                          );
                          setPreviewHomepageConfig(null);
                        } catch (err) {
                          setStorageError(
                            formatFirebaseErrorMessage(err, lang, 'write')
                          );
                        } finally {
                          setPreviewActionBusy(false);
                        }
                      }}
                      className="min-h-[36px] rounded-xl bg-[#14532d] px-4 text-xs font-bold text-white hover:bg-[#0f4022] disabled:opacity-55"
                    >
                      {tr.homepagePublishBtn}
                    </button>
                  </div>
                </div>

                <HomeScreen
                  lang={lang}
                  shops={customerShops}
                  allVisibleShops={allVisibleShops}
                  marketplaceProducts={marketplaceProducts}
                  customCategories={categories}
                  homepageConfig={previewHomepageConfig}
                  cartByShop={cartByShop}
                  selectedCategory={selectedCategory}
                  districts={effectiveDistricts}
                  areas={effectiveAreas}
                  selectedLocation={selectedLocation}
                  radiusMeters={radiusMeters}
                  orderMode={orderMode}
                  userCoords={userCoords}
                  onCoordsDetected={setUserCoords}
                  reviews={reviews}
                  offers={offers}
                  favorites={favorites}
                  favoritesOnly={favoritesOnly}
                  onToggleFavoritesOnly={() => setFavoritesOnly((prev) => !prev)}
                  onToggleFavorite={handleToggleFavorite}
                  onSelectLocation={handleSelectLocation}
                  onChangeRadiusMeters={handleChangeRadiusMeters}
                  onChangeOrderMode={handleChangeOrderMode}
                  onSelectCategory={setSelectedCategory}
                  onOpenCategoriesPage={() => {
                    setPreviewHomepageConfig(null);
                    setScreen('categories');
                    window.scrollTo(0, 0);
                  }}
                  onOpenOrders={() => {
                    setPreviewHomepageConfig(null);
                    setScreen('orders');
                    window.scrollTo(0, 0);
                  }}
                  onOpenShop={(shopId) => {
                    setPreviewHomepageConfig(null);
                    handleOpenShop(shopId);
                  }}
                  onOpenShopkeeper={(openOnboarding) => {
                    setPreviewHomepageConfig(null);
                    handleOpenShopkeeper(openOnboarding);
                  }}
                  onInspectProduct={(item, shop) => {
                    const parent =
                      shop ||
                      (item.shopId
                        ? customerShops.find((s) => s.id === item.shopId) ||
                          allVisibleShops.find((s) => s.id === item.shopId)
                        : undefined);
                    setInspectedProduct({ item, shop: parent });
                  }}
                  onUpdateQty={handleUpdateProductQty}
                  onBuyNow={handleBuyNow}
                  transportSettings={transportSettings}
                  vehicleCategories={vehicleCategories}
                  availableVehicles={availableVehicles}
                  onOpenRides={(categoryId, subTab) => {
                    setPreviewHomepageConfig(null);
                    handleOpenRides(categoryId, subTab);
                  }}
                  onOpenDriverPortal={() => {
                    setPreviewHomepageConfig(null);
                    handleOpenDriverPortal();
                  }}
                />
              </div>
            )}

            <div
              className={
                previewHomepageConfig && isPrimaryAdminUser(currentUser)
                  ? 'hidden'
                  : ''
              }
            >
              <AdminDashboardScreen
                lang={lang}
                currentUser={currentUser}
                shops={shops}
                marketplaceProducts={marketplaceProducts}
                categories={categories}
                districts={effectiveDistricts}
                areas={effectiveAreas}
                hasRemoteLocations={hasRemoteLocations}
                publishedHomepageConfig={publishedHomepageConfig}
                transportSettings={transportSettings}
                vehicleCategories={vehicleCategories}
                offers={offers}
                reviews={reviews}
                onNotify={showToast}
                onOpenHomepagePreview={(draftCfg) => {
                  setPreviewHomepageConfig(draftCfg);
                  window.scrollTo(0, 0);
                }}
                onRequestConfirm={(req) => setConfirmState(req)}
              />
            </div>
          </>
        )}
      </main>

      {/* Clean Minimal Marketplace Footer */}
      <footer className="border-t border-stone-200/80 bg-white py-5 text-center text-xs text-stone-500">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-center gap-x-3 gap-y-1 px-4 sm:px-6">
          <span className="font-display font-bold text-[#14532d]">
            {tr.brandName}
          </span>
          <span aria-hidden="true" className="text-stone-300">
            ·
          </span>
          <span>{tr.homeDeliveryTitle}</span>
          <span aria-hidden="true" className="text-stone-300">
            ·
          </span>
          <span>{tr.directShopTitle}</span>
        </div>
      </footer>

      {/* 5-Tab Mobile Bottom Navigation Bar: Home, Categories, Cart, Orders, Profile */}
      {showMobileBottomNav && (
        <nav
          aria-label="Mobile navigation"
          className="fixed bottom-0 left-0 right-0 z-30 border-t border-stone-200 bg-white/95 backdrop-blur-md md:hidden"
        >
          <div className="grid h-14 grid-cols-5 items-center">
            <button
              type="button"
              onClick={() => {
                setScreen('home');
                window.scrollTo(0, 0);
              }}
              className={`flex h-full flex-col items-center justify-center gap-0.5 text-[10px] font-semibold ${
                screen === 'home' || screen === 'shop'
                  ? 'text-[#14532d]'
                  : 'text-stone-500'
              }`}
            >
              <Home className="h-5 w-5" />
              <span className="truncate max-w-[60px]">{tr.navMarket}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setScreen('categories');
                window.scrollTo(0, 0);
              }}
              className={`flex h-full flex-col items-center justify-center gap-0.5 text-[10px] font-semibold ${
                screen === 'categories' ? 'text-[#14532d]' : 'text-stone-500'
              }`}
            >
              <Grid2x2 className="h-5 w-5" />
              <span className="truncate max-w-[60px]">{tr.navCategories}</span>
            </button>

            <button
              type="button"
              onClick={() => setCartDrawerOpen(true)}
              className="relative flex h-full flex-col items-center justify-center gap-0.5 text-[10px] font-semibold text-[#14532d]"
            >
              <div className="relative">
                <ShoppingBag className="h-5 w-5" />
                {multiCartTotals.itemCount > 0 && (
                  <span className="font-mono-nums absolute -right-2.5 -top-1.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#14532d] px-1 text-[9px] font-bold text-white">
                    {multiCartTotals.itemCount}
                  </span>
                )}
              </div>
              <span className="truncate max-w-[60px]">{tr.navCart}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setScreen('orders');
                window.scrollTo(0, 0);
              }}
              className={`flex h-full flex-col items-center justify-center gap-0.5 text-[10px] font-semibold ${
                screen === 'orders' ? 'text-[#14532d]' : 'text-stone-500'
              }`}
            >
              <ClipboardList className="h-5 w-5" />
              <span className="truncate max-w-[60px]">{tr.navOrders}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setScreen('profile');
                window.scrollTo(0, 0);
              }}
              className={`flex h-full flex-col items-center justify-center gap-0.5 text-[10px] font-semibold ${
                screen === 'profile' ||
                screen === 'shopkeeper' ||
                screen === 'admin'
                  ? 'text-[#14532d]'
                  : 'text-stone-500'
              }`}
            >
              <UserIcon className="h-5 w-5" />
              <span className="truncate max-w-[60px]">{tr.navProfile}</span>
            </button>
          </div>
        </nav>
      )}

      {/* Product Detail Modal (PDP) */}
      <ProductDetailModal
        open={Boolean(inspectedProduct)}
        lang={lang}
        item={inspectedProduct?.item || null}
        shop={inspectedProduct?.shop || null}
        qty={inspectedQty}
        offers={offers}
        reviews={reviews}
        customerOrders={customerOrders}
        currentUser={currentUser}
        isAdmin={isAdmin}
        favorites={favorites}
        onToggleFavorite={handleToggleFavorite}
        onOpenProfile={() => {
          setInspectedProduct(null);
          setScreen('profile');
          window.scrollTo(0, 0);
        }}
        onNotify={showToast}
        onClose={() => setInspectedProduct(null)}
        onUpdateQty={handleUpdateProductQty}
        onBuyNow={handleBuyNow}
        onOpenShop={handleOpenShop}
      />

      {/* Slide-Over Cart Drawer */}
      <CartDrawer
        open={cartDrawerOpen}
        lang={lang}
        shops={shops}
        cartByShop={cartByShop}
        parchiByShop={parchiByShop}
        orderMode={orderMode}
        offers={offers}
        onChangeOrderMode={handleChangeOrderMode}
        onClose={() => setCartDrawerOpen(false)}
        onUpdateQty={handleUpdateProductQty}
        onClearShopCart={(shopId) => {
          setCartByShop((prev) => {
            const next = { ...prev };
            delete next[shopId];
            return next;
          });
          setParchiByShop((prev) => {
            const next = { ...prev };
            delete next[shopId];
            return next;
          });
        }}
        onClearAllCart={() => {
          setCartByShop({});
          setParchiByShop({});
        }}
        onProceedCheckout={() => {
          setScreen('checkout');
          window.scrollTo(0, 0);
        }}
        onOpenHome={() => {
          setScreen('home');
          window.scrollTo(0, 0);
        }}
      />

      {/* In-App Notifications Drawer */}
      <NotificationsDrawer
        open={notificationsOpen}
        onClose={() => setNotificationsOpen(false)}
        lang={lang}
        userId={currentUser?.uid}
        notifications={notifications}
        onNavigateScreen={(targetScreen) => {
          if (targetScreen === 'rides') {
            handleOpenRides(undefined, 'history');
          } else {
            setScreen(targetScreen);
            window.scrollTo(0, 0);
          }
        }}
        onNotify={showToast}
      />

      {/* Confirm Modal */}
      <ConfirmModal
        open={Boolean(confirmState)}
        title={tr.confirmTitle}
        message={confirmState?.message || ''}
        confirmLabel={tr.confirmAction}
        cancelLabel={tr.cancel}
        danger={confirmState?.danger}
        onConfirm={() => {
          const fn = confirmState?.onConfirm;
          setConfirmState(null);
          if (fn) fn();
        }}
        onCancel={() => setConfirmState(null)}
      />
    </div>
  );
}
