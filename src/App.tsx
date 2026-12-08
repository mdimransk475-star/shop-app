import { useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { ConfirmModal } from './components/ConfirmModal';
import { HomeScreen } from './components/HomeScreen';
import { ShopScreen } from './components/ShopScreen';
import { CheckoutScreen } from './components/CheckoutScreen';
import { ShopkeeperScreen } from './components/ShopkeeperScreen';
import { DEFAULT_SHOPS, STORAGE_KEYS } from './config/appConfig';
import { getTranslator, translateCategory } from './i18n/translations';
import { Category, Language, Screen, Shop } from './types/parchi';
import {
  getCartStats,
  loadShops,
  loadUnlockedShops,
  saveShops,
  saveUnlockedShops,
} from './utils/helpers';

interface ConfirmRequest {
  message: string;
  danger?: boolean;
  onConfirm: () => void;
}

export default function App() {
  const [shops, setShops] = useState<Shop[]>(() => loadShops());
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
  const activeShop = shops.find((s) => s.id === activeShopId) || null;

  function handleChangeLanguage(nextLang: Language) {
    setLang(nextLang);
    localStorage.setItem(STORAGE_KEYS.LANG, nextLang);
  }

  function persistNextShops(nextShops: Shop[]): boolean {
    const res = saveShops(nextShops);
    if (!res.ok) {
      setStorageError(res.error || 'Could not save to localStorage.');
      return false;
    }
    setStorageError(null);
    setShops(nextShops);
    return true;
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

  function handleCreateShop(newShop: Shop): boolean {
    const nextShops = [...shops, newShop];
    if (!persistNextShops(nextShops)) return false;
    handleUnlockShop(newShop.id);
    setEditorShopId(newShop.id);
    return true;
  }

  function handleUpdateShop(updated: Shop): boolean {
    const nextShops = shops.map((s) => (s.id === updated.id ? updated : s));
    return persistNextShops(nextShops);
  }

  function handleDeleteShop(shopId: string) {
    const nextShops = shops.filter((s) => s.id !== shopId);
    persistNextShops(nextShops);
    handleLockShop(shopId);
    if (activeShopId === shopId) {
      setActiveShopId(null);
      setCart({});
    }
    setEditorShopId(nextShops[0]?.id || null);
  }

  function handleClearAllShops() {
    const empty = JSON.parse(JSON.stringify(DEFAULT_SHOPS)) as Shop[];
    persistNextShops(empty);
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
          />
        )}

        {screen === 'shopkeeper' && (
          <ShopkeeperScreen
            lang={lang}
            shops={shops}
            unlockedShops={unlockedShops}
            editorShopId={editorShopId}
            initialShowOnboarding={shopkeeperStartOnboarding}
            onSelectEditorShop={setEditorShopId}
            onUnlockShop={handleUnlockShop}
            onLockShop={handleLockShop}
            onLogoutAll={handleLogoutAll}
            onCreateShop={handleCreateShop}
            onUpdateShop={handleUpdateShop}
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
