import { useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import {
  ArrowLeft,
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
  formatFirebaseErrorMessage,
  isPrimaryAdminUser,
  signInWithGoogle,
  signOutGoogle,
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
  subscribeDistricts,
  subscribePublishedHomepageConfig,
  subscribeShopProducts,
  subscribeShops,
  subscribeShopsByLocation,
  updateProductInFirestore,
  updateShopDetailsInFirestore,
  upsertUserProfileInFirestore,
} from './services/firestoreService';
import { deleteShopPhotoFromStorage } from './services/storageService';
import {
  subscribeApprovedOnlineVehicles,
  subscribeTransportSettings,
  subscribeVehicleCategories,
} from './services/transportService';
import {
  Category,
  DriverVehicle,
  HomepageConfig,
  Language,
  MarketplaceCategory,
  OrderMode,
  ProductItem,
  RadiusMetersOption,
  Screen,
  ServiceArea,
  ServiceDistrict,
  Shop,
  TransportSettings,
  UserSelectedLocation,
  VehicleCategory,
} from './types/parchi';
import {
  doesShopMatchLocation,
  getCartStats,
  isShopOpenForOrders,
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
  const [cart, setCart] = useState<Record<string, number>>({});
  const [customParchi, setCustomParchi] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [cartDrawerOpen, setCartDrawerOpen] = useState(false);
  const [inspectedProduct, setInspectedProduct] = useState<{
    item: ProductItem;
    shop?: Shop;
  } | null>(null);

  const [unlockedShops, setUnlockedShops] = useState<string[]>(() =>
    loadUnlockedShops()
  );
  const [editorShopId, setEditorShopId] = useState<string | null>(
    () => loadShops()[0]?.id || null
  );
  const [shopkeeperStartOnboarding, setShopkeeperStartOnboarding] =
    useState(false);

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

  const tr = getTranslator(lang);

  // Listen for Google Maps daily demo quota exhaustion
  useEffect(() => {
    const onQuota = () => setMapQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuota);
  }, []);

  // Firebase Auth listener + Admin check + Profile & saved location sync
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setCurrentUser(user);
      if (user) {
        void checkIsAdminUser(user).then((flag) => setIsAdmin(flag));
        void upsertUserProfileInFirestore(user);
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
        setPreviewHomepageConfig(null);
        setScreen((prev) => (prev === 'admin' ? 'home' : prev));
      }
    });
    return unsubscribe;
  }, []);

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
        pin: cached?.pin,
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
          pin: cached?.pin,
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

  // Keep editorShopId pointing to a valid shop when shops load
  useEffect(() => {
    if (
      shops.length > 0 &&
      (!editorShopId || !shops.some((s) => s.id === editorShopId))
    ) {
      setEditorShopId(shops[0].id);
    }
  }, [shops, editorShopId]);

  const localOnlyShops = useMemo(
    () =>
      localShops.filter(
        (ls) =>
          ls.source !== 'firestore' &&
          !firestoreShops.some((fs) => fs.id === ls.id)
      ),
    [localShops, firestoreShops]
  );

  const activeShop = shops.find((s) => s.id === activeShopId) || null;
  const cartStats = getCartStats(activeShop, cart);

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
      setCart({});
      setCustomParchi('');
      setInspectedProduct(null);
      if (screen === 'shop' || screen === 'checkout') {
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

  async function handleSignOutGoogle() {
    try {
      await signOutGoogle();
      setUnlockedShops([]);
      saveUnlockedShops([]);
      setStorageError(null);
    } catch (err) {
      setStorageError(formatFirebaseErrorMessage(err, lang, 'auth'));
    }
  }

  function handleOpenShop(shopId: string) {
    const { count } = getCartStats(activeShop, cart);
    const hasContent = count > 0 || customParchi.trim().length > 0;

    if (activeShopId && activeShopId !== shopId && hasContent) {
      setConfirmState({
        message: tr.confirmSwitchShop,
        danger: false,
        onConfirm: () => {
          setConfirmState(null);
          setCart({});
          setCustomParchi('');
          setActiveShopId(shopId);
          setSearchQuery('');
          setScreen('shop');
          window.scrollTo(0, 0);
        },
      });
      return;
    }

    if (activeShopId !== shopId) {
      setCart({});
      setCustomParchi('');
    }
    setActiveShopId(shopId);
    setSearchQuery('');
    setScreen('shop');
    window.scrollTo(0, 0);
  }

  function applyCartDelta(itemId: string, delta: number) {
    setCart((prev) => {
      const next = (prev[itemId] || 0) + delta;
      const copy = { ...prev };
      if (next <= 0) {
        delete copy[itemId];
      } else {
        copy[itemId] = next;
      }
      return copy;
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

    const { count } = getCartStats(activeShop, cart);
    const hasContent = count > 0 || customParchi.trim().length > 0;

    if (activeShopId && activeShopId !== resolvedShop.id && hasContent) {
      setConfirmState({
        message: tr.confirmSwitchShop,
        danger: false,
        onConfirm: () => {
          setConfirmState(null);
          setActiveShopId(resolvedShop.id);
          setCustomParchi('');
          setCart(delta > 0 ? { [item.id]: delta } : {});
        },
      });
      return;
    }

    if (activeShopId !== resolvedShop.id) {
      setActiveShopId(resolvedShop.id);
      setCustomParchi('');
      setCart(delta > 0 ? { [item.id]: delta } : {});
      return;
    }

    applyCartDelta(item.id, delta);
  }

  function handleBuyNow(item: ProductItem, targetShop?: Shop) {
    const resolvedShop =
      targetShop ||
      (item.shopId ? shops.find((s) => s.id === item.shopId) : undefined) ||
      activeShop;
    if (!resolvedShop) return;
    if (!isShopOpenForOrders(resolvedShop)) return;

    const { count } = getCartStats(activeShop, cart);
    const hasContent = count > 0 || customParchi.trim().length > 0;

    if (activeShopId && activeShopId !== resolvedShop.id && hasContent) {
      setConfirmState({
        message: tr.confirmSwitchShop,
        danger: false,
        onConfirm: () => {
          setConfirmState(null);
          setActiveShopId(resolvedShop.id);
          setCustomParchi('');
          setCart({ [item.id]: 1 });
          setScreen('checkout');
          window.scrollTo(0, 0);
        },
      });
      return;
    }

    if (activeShopId !== resolvedShop.id) {
      setActiveShopId(resolvedShop.id);
      setCustomParchi('');
      setCart({ [item.id]: 1 });
    } else if ((cart[item.id] || 0) === 0) {
      applyCartDelta(item.id, 1);
    }

    setScreen('checkout');
    window.scrollTo(0, 0);
  }

  function handleOpenShopkeeper(openOnboarding = false) {
    if (activeShopId) {
      setEditorShopId(activeShopId);
    } else if (!editorShopId && shops[0]) {
      setEditorShopId(shops[0].id);
    }
    setShopkeeperStartOnboarding(openOnboarding || shops.length === 0);
    setScreen('shopkeeper');
    window.scrollTo(0, 0);
  }

  function handleUnlockShop(shopId: string) {
    setUnlockedShops((prev) => {
      if (prev.includes(shopId)) return prev;
      const next = [...prev, shopId];
      saveUnlockedShops(next);
      return next;
    });
  }

  function handleLockShop(shopId: string) {
    setUnlockedShops((prev) => {
      const next = prev.filter((id) => id !== shopId);
      saveUnlockedShops(next);
      return next;
    });
  }

  function handleLogoutAll() {
    setUnlockedShops([]);
    saveUnlockedShops([]);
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
      const enriched: Shop = {
        ...newShop,
        id: savedId,
        pin,
        ownerUid: currentUser.uid,
        itemCount: newShop.items.length,
        source: 'firestore',
      };
      persistLocalShops([
        ...localShops.filter((s) => s.id !== savedId),
        enriched,
      ]);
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
        await updateShopDetailsInFirestore(updated, newPin);
        const nextLocal = localShops.some((s) => s.id === updated.id)
          ? localShops.map((s) =>
              s.id === updated.id
                ? { ...updated, pin: newPin || s.pin }
                : s
            )
          : [...localShops, { ...updated, pin: newPin || updated.pin }];
        persistLocalShops(nextLocal);
        return true;
      } catch (err) {
        setStorageError(formatFirebaseErrorMessage(err, lang, 'write'));
        return false;
      }
    }

    const nextLocal = localShops.map((s) =>
      s.id === updated.id ? { ...updated, pin: newPin || s.pin } : s
    );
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
      setCart({});
    }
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
    const updatedLocal = [...localShops];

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
          : '1234';
        const safeId = sanitizeId(ls.id, `shop-${Date.now().toString(36)}`);
        const shopToUpload: Shop = {
          ...ls,
          id: safeId,
          whatsapp: normalizedWa,
        };

        const savedId = await createShopInFirestore(
          shopToUpload,
          pin,
          currentUser.uid
        );
        const idx = updatedLocal.findIndex((item) => item.id === ls.id);
        if (idx >= 0) {
          updatedLocal[idx] = {
            ...updatedLocal[idx],
            id: savedId,
            whatsapp: normalizedWa,
            pin,
            ownerUid: currentUser.uid,
            source: 'firestore',
          };
        }
        synced += 1;
      }

      if (synced > 0) {
        persistLocalShops(updatedLocal);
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
        (s) =>
          s.ownerUid === currentUser.uid ||
          (currentUser.email === APP_ADMIN_EMAIL && currentUser.emailVerified)
      );
      for (const s of ownedRemote) {
        try {
          await deleteShopInFirestore(s.id);
        } catch (err) {
          setStorageError(formatFirebaseErrorMessage(err, lang, 'delete'));
        }
      }
    }

    const empty: Shop[] = [];
    persistLocalShops(empty);
    setActiveShopId(null);
    setEditorShopId(null);
    setCart({});
    setCustomParchi('');
    setUnlockedShops([]);
    saveUnlockedShops([]);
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

  const inspectedQty = inspectedProduct
    ? activeShopId ===
      (inspectedProduct.shop?.id || inspectedProduct.item.shopId)
      ? cart[inspectedProduct.item.id] || 0
      : 0
    : 0;

  // Hide 5-tab mobile bottom nav when ShopScreen sticky checkout bar is active so aggregate sticky height <= 15%
  const showMobileBottomNav = !(
    screen === 'shop' &&
    (cartStats.count > 0 || customParchi.trim().length > 0)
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
      <header className="sticky top-0 z-30 border-b border-stone-200/90 bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6 md:grid md:h-16 md:grid-cols-[1fr_auto_1fr]">
          {/* Zone 1: Brand Wordmark / Back Button */}
          <div className="flex min-w-0 items-center justify-start gap-2.5 shrink-0">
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
              className="flex min-w-0 items-center gap-2.5 text-left whitespace-nowrap shrink-0 focus:outline-none"
            >
              <VillageLogo className="h-8 w-8 shrink-0" />
              <span className="font-display truncate max-w-[140px] sm:max-w-[230px] text-base font-bold tracking-tight text-[#14532d] sm:text-lg">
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

          {/* Zone 3: Quick Rides (Mobile) + Language Switch + Cart CTA */}
          <div className="flex shrink-0 items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => handleOpenRides(undefined, 'book')}
              className={`md:hidden inline-flex min-h-[32px] items-center gap-1 rounded-xl border px-2.5 text-xs font-bold transition-colors whitespace-nowrap ${
                screen === 'rides' || screen === 'driver'
                  ? 'border-[#14532d] bg-[#14532d] text-white'
                  : 'border-[#14532d]/25 bg-[#eef6f1] text-[#14532d]'
              }`}
            >
              <Car className="h-3.5 w-3.5" />
              <span>{tr.navRides}</span>
            </button>

            <div
              className="inline-flex overflow-hidden rounded-xl border border-stone-200 bg-[#f5f8f6] p-0.5"
              role="group"
              aria-label="Language"
            >
              <button
                type="button"
                onClick={() => handleChangeLanguage('en')}
                className={`min-h-[32px] rounded-lg px-2.5 text-xs font-bold transition-colors whitespace-nowrap ${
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
                className={`min-h-[32px] rounded-lg px-2.5 text-xs font-bold transition-colors whitespace-nowrap ${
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
              onClick={() => setCartDrawerOpen(true)}
              className="hidden sm:inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#14532d] px-3.5 text-xs font-bold text-white shadow-xs transition-colors hover:bg-[#0f4022] whitespace-nowrap shrink-0"
            >
              <ShoppingBag className="h-4 w-4" />
              <span>{tr.navCart}</span>
              {cartStats.count > 0 && (
                <span className="font-mono-nums rounded-md bg-white/20 px-1.5 py-0.5 text-[11px]">
                  {cartStats.count}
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

        {storageError && (
          <div className="mb-5 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-700">
            {storageError}
          </div>
        )}

        {screen === 'home' && (
          <HomeScreen
            lang={lang}
            shops={customerShops}
            marketplaceProducts={marketplaceProducts}
            customCategories={categories}
            homepageConfig={publishedHomepageConfig}
            activeShopId={activeShopId}
            cart={cart}
            selectedCategory={selectedCategory}
            districts={effectiveDistricts}
            areas={effectiveAreas}
            selectedLocation={selectedLocation}
            radiusMeters={radiusMeters}
            orderMode={orderMode}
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
                  ? customerShops.find((s) => s.id === item.shopId)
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
            marketplaceProducts={marketplaceProducts}
            customCategories={categories}
            selectedCategory={selectedCategory}
            radiusMeters={radiusMeters}
            districts={effectiveDistricts}
            areas={effectiveAreas}
            selectedLocation={selectedLocation}
            activeShopId={activeShopId}
            cart={cart}
            onSelectLocation={handleSelectLocation}
            onSelectCategory={setSelectedCategory}
            onOpenShop={handleOpenShop}
            onInspectProduct={(item, shop) => {
              const parent =
                shop ||
                (item.shopId
                  ? customerShops.find((s) => s.id === item.shopId)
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
            cart={cart}
            customParchi={customParchi}
            searchQuery={searchQuery}
            orderMode={orderMode}
            onChangeOrderMode={handleChangeOrderMode}
            onSearchChange={setSearchQuery}
            onUpdateQty={handleUpdateProductQty}
            onBuyNow={handleBuyNow}
            onCustomParchiChange={setCustomParchi}
            onInspectProduct={(item, shop) =>
              setInspectedProduct({ item, shop: shop || activeShop })
            }
            onProceedCheckout={() => {
              setScreen('checkout');
              window.scrollTo(0, 0);
            }}
          />
        )}

        {screen === 'checkout' && activeShop && (
          <CheckoutScreen
            lang={lang}
            shop={activeShop}
            cart={cart}
            customParchi={customParchi}
            orderMode={orderMode}
            onChangeOrderMode={handleChangeOrderMode}
            currentUser={currentUser}
            onSignInGoogle={handleSignInGoogle}
          />
        )}

        {screen === 'orders' && (
          <CustomerOrdersScreen
            lang={lang}
            shops={shops}
            currentUser={currentUser}
            onSignInGoogle={handleSignInGoogle}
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
            isAdmin={isAdmin}
            villageLocation={villageLocation}
            districts={effectiveDistricts}
            areas={effectiveAreas}
            selectedLocation={selectedLocation}
            radiusMeters={radiusMeters}
            orderMode={orderMode}
            onChangeLanguage={handleChangeLanguage}
            onChangeVillageLocation={handleChangeVillageLocation}
            onSelectLocation={handleSelectLocation}
            onChangeRadiusMeters={handleChangeRadiusMeters}
            onChangeOrderMode={handleChangeOrderMode}
            onSignInGoogle={handleSignInGoogle}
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
            onRequestConfirm={(req) => setConfirmState(req)}
          />
        )}

        {screen === 'shopkeeper' && (
          <ShopkeeperScreen
            lang={lang}
            shops={shops}
            categories={categories}
            districts={effectiveDistricts}
            areas={effectiveAreas}
            selectedLocation={selectedLocation}
            hasRemoteLocations={hasRemoteLocations}
            unlockedShops={unlockedShops}
            editorShopId={editorShopId}
            initialShowOnboarding={shopkeeperStartOnboarding}
            currentUser={currentUser}
            isAdmin={isAdmin}
            localOnlyCount={localOnlyShops.length}
            onSignInGoogle={handleSignInGoogle}
            onSignOutGoogle={handleSignOutGoogle}
            onSyncLocalShops={handleSyncLocalShops}
            onSelectEditorShop={setEditorShopId}
            onUnlockShop={handleUnlockShop}
            onLockShop={handleLockShop}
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
                  marketplaceProducts={marketplaceProducts}
                  customCategories={categories}
                  homepageConfig={previewHomepageConfig}
                  activeShopId={activeShopId}
                  cart={cart}
                  selectedCategory={selectedCategory}
                  districts={effectiveDistricts}
                  areas={effectiveAreas}
                  selectedLocation={selectedLocation}
                  radiusMeters={radiusMeters}
                  orderMode={orderMode}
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
                        ? customerShops.find((s) => s.id === item.shopId)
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
                {cartStats.count > 0 && (
                  <span className="font-mono-nums absolute -right-2.5 -top-1.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#14532d] px-1 text-[9px] font-bold text-white">
                    {cartStats.count}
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
        onClose={() => setInspectedProduct(null)}
        onUpdateQty={handleUpdateProductQty}
        onBuyNow={handleBuyNow}
        onOpenShop={handleOpenShop}
      />

      {/* Slide-Over Cart Drawer */}
      <CartDrawer
        open={cartDrawerOpen}
        lang={lang}
        shop={activeShop}
        cart={cart}
        customParchi={customParchi}
        orderMode={orderMode}
        onChangeOrderMode={handleChangeOrderMode}
        onClose={() => setCartDrawerOpen(false)}
        onUpdateQty={handleUpdateProductQty}
        onClearCart={() => {
          setCart({});
          setCustomParchi('');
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
