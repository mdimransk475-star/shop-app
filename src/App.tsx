import { useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import { ArrowLeft } from 'lucide-react';
import { ConfirmModal } from './components/ConfirmModal';
import { HomeScreen } from './components/HomeScreen';
import { ShopScreen } from './components/ShopScreen';
import { CheckoutScreen } from './components/CheckoutScreen';
import { ShopkeeperScreen } from './components/ShopkeeperScreen';
import { STORAGE_KEYS } from './config/appConfig';
import {
  APP_ADMIN_EMAIL,
  auth,
  formatFirebaseErrorMessage,
  signInWithGoogle,
  signOutGoogle,
} from './firebase';
import { getTranslator, translateCategory } from './i18n/translations';
import {
  addProductInFirestore,
  createShopInFirestore,
  deleteProductInFirestore,
  deleteShopInFirestore,
  sanitizeId,
  subscribeShopProducts,
  subscribeShops,
  updateProductInFirestore,
  updateShopDetailsInFirestore,
} from './services/firestoreService';
import {
  Category,
  Language,
  ProductItem,
  Screen,
  Shop,
} from './types/parchi';
import {
  getCartStats,
  isValidIndian12DigitWhatsApp,
  loadShops,
  loadUnlockedShops,
  normalizeIndianWhatsApp,
  saveShops,
  saveUnlockedShops,
} from './utils/helpers';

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
  const [liveProductsByShop, setLiveProductsByShop] = useState<
    Record<string, ProductItem[]>
  >({});

  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [lang, setLang] = useState<Language>(() =>
    localStorage.getItem(STORAGE_KEYS.LANG) === 'bn' ? 'bn' : 'en'
  );
  const [screen, setScreen] = useState<Screen>('home');
  const [selectedCategory, setSelectedCategory] = useState<Category>('All');
  const [activeShopId, setActiveShopId] = useState<string | null>(null);
  const [cart, setCart] = useState<Record<string, number>>({});
  const [customParchi, setCustomParchi] = useState('');
  const [searchQuery, setSearchQuery] = useState('');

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

  const tr = getTranslator(lang);

  // Firebase Auth listener
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setCurrentUser(user);
    });
    return unsubscribe;
  }, []);

  // Real-time Firestore shops listener (public storefront visible on every device)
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
      return {
        ...fs,
        pin: cached?.pin,
        items: liveItems ?? cached?.items ?? [],
      };
    });

    // Preserve ALL existing localStorage shops not yet present in Firestore
    const localOnly = localShops
      .filter((ls) => !remoteIds.has(ls.id))
      .map((ls) => ({ ...ls, source: 'local' as const }));

    return [...mergedRemote, ...localOnly];
  }, [firestoreShops, localShops, liveProductsByShop]);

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

  function handleChangeLanguage(nextLang: Language) {
    setLang(nextLang);
    localStorage.setItem(STORAGE_KEYS.LANG, nextLang);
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

  function handleUpdateQty(itemId: string, delta: number) {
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

  // Require Google Sign-In before creating a new shop (never silently save new shops only to localStorage)
  async function handleCreateShop(newShop: Shop, pin: string): Promise<boolean> {
    if (!currentUser) {
      setStorageError(tr.signInRequiredToCreateShop);
      return false;
    }

    try {
      setStorageError(null);
      const savedId = await createShopInFirestore(newShop, pin, currentUser.uid);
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

  // Safely migrate pre-existing localStorage shops to Firestore without deleting unmigrated data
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
        if (!isValidIndian12DigitWhatsApp(normalizedWa)) {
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

  function handleBack() {
    if (screen === 'checkout') {
      setScreen('shop');
    } else {
      setScreen('home');
    }
    window.scrollTo(0, 0);
  }

  const headerTitle =
    screen === 'home'
      ? tr.brandName
      : screen === 'shop' && activeShop
        ? activeShop.name
        : screen === 'checkout'
          ? tr.checkoutTitle
          : tr.shopkeeperMode;

  const headerSubtitle =
    screen === 'home'
      ? `${tr.stripPrefix} · ${tr.stripCod}`
      : screen === 'shop' && activeShop
        ? `${translateCategory(lang, activeShop.category)} · ${activeShop.distanceMeters}m ${tr.away}`
        : screen === 'checkout'
          ? tr.checkoutSub
          : tr.shopkeeperSub;

  return (
    <div className="min-h-screen bg-[#f4f3ee] text-[#141715]">
      {/* Compact Sticky Top Bar */}
      <header className="sticky top-0 z-30 border-b border-[#213328] bg-[#14221b] text-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-4 py-2.5">
          {/* Left: Back button (sub-screens) + Brand/Screen Title */}
          <div className="flex min-w-0 items-center gap-2.5">
            {screen !== 'home' && (
              <button
                type="button"
                onClick={handleBack}
                aria-label={tr.backToHome}
                className="flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-xl border border-white/15 bg-white/10 text-white hover:bg-white/20"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
            )}
            <span className="truncate text-base font-extrabold tracking-tight whitespace-nowrap">
              {headerTitle}
            </span>
          </div>

          {/* Right: Language Toggle + Shopkeeper Mode */}
          <div className="flex shrink-0 items-center gap-2">
            <div
              className="inline-flex overflow-hidden rounded-lg border border-white/20 bg-white/5"
              role="group"
              aria-label="Language"
            >
              <button
                type="button"
                onClick={() => handleChangeLanguage('en')}
                className={`min-h-[36px] px-2.5 text-xs font-bold transition-colors whitespace-nowrap ${
                  lang === 'en'
                    ? 'bg-[#ffd814] text-stone-900'
                    : 'text-stone-200 hover:text-white'
                }`}
              >
                EN
              </button>
              <button
                type="button"
                onClick={() => handleChangeLanguage('bn')}
                className={`min-h-[36px] px-2.5 text-xs font-bold transition-colors whitespace-nowrap ${
                  lang === 'bn'
                    ? 'bg-[#ffd814] text-stone-900'
                    : 'text-stone-200 hover:text-white'
                }`}
              >
                বাংলা
              </button>
            </div>

            {screen !== 'shopkeeper' && (
              <button
                type="button"
                onClick={() => handleOpenShopkeeper(false)}
                className="min-h-[36px] rounded-lg border border-[#ffd814]/80 px-3 text-xs font-bold text-[#ffd814] transition-colors hover:bg-[#ffd814]/15 whitespace-nowrap shrink-0"
              >
                {tr.shopkeeperMode}
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content Container */}
      <main className="mx-auto max-w-5xl px-4 py-4">
        {/* Contextual Page Subtitle */}
        <p className="mb-3 text-xs font-medium text-stone-600">
          {headerSubtitle}
        </p>

        {storageError && (
          <div className="mb-3 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-700">
            {storageError}
          </div>
        )}

        {screen === 'home' && (
          <HomeScreen
            lang={lang}
            shops={shops}
            selectedCategory={selectedCategory}
            onSelectCategory={setSelectedCategory}
            onOpenShop={handleOpenShop}
            onOpenShopkeeper={handleOpenShopkeeper}
          />
        )}

        {screen === 'shop' && activeShop && (
          <ShopScreen
            lang={lang}
            shop={activeShop}
            cart={cart}
            customParchi={customParchi}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            onUpdateQty={handleUpdateQty}
            onCustomParchiChange={setCustomParchi}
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
            currentUser={currentUser}
            onSignInGoogle={handleSignInGoogle}
          />
        )}

        {screen === 'shopkeeper' && (
          <ShopkeeperScreen
            lang={lang}
            shops={shops}
            unlockedShops={unlockedShops}
            editorShopId={editorShopId}
            initialShowOnboarding={shopkeeperStartOnboarding}
            currentUser={currentUser}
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
      </main>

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
