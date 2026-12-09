import { useEffect, useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import {
  ArrowDown,
  ArrowUp,
  CalendarClock,
  CheckCircle2,
  Eye,
  EyeOff,
  ImagePlus,
  LayoutGrid,
  Loader2,
  Lock,
  Megaphone,
  Package,
  Plus,
  RotateCcw,
  Save,
  Sliders,
  Sparkles,
  Store,
  Tag,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import { HERO_BANNER_IMAGE } from '../config/appConfig';
import {
  APP_ADMIN_EMAIL,
  formatFirebaseErrorMessage,
  isPrimaryAdminUser,
  isStorageBucketMissingError,
} from '../firebase';
import { getTranslator } from '../i18n/translations';
import {
  publishHomepageConfigInFirestore,
  revertHomepageDraftInFirestore,
  saveHomepageDraftInFirestore,
  subscribeDraftHomepageConfig,
} from '../services/firestoreService';
import {
  deleteHomepageImageFromStorage,
  uploadHomepageImageToStorage,
  validateProductImageFile,
} from '../services/storageService';
import {
  HomepageAnnouncement,
  HomepageBanner,
  HomepageConfig,
  HomepageCtaTarget,
  HomepageFeatureFlags,
  HomepageSectionConfig,
  HomepageSectionType,
  Language,
  MarketplaceCategory,
  ProductItem,
  Shop,
} from '../types/parchi';
import { compressImageFile } from '../utils/helpers';
import {
  getScheduleStatus,
  mergeCustomCategoriesIntoSettings,
  normalizeHomepageConfig,
} from '../utils/homepageConfig';

interface HomepageManagerPanelProps {
  lang: Language;
  currentUser: User | null;
  publishedConfig: HomepageConfig;
  shops: Shop[];
  marketplaceProducts: ProductItem[];
  categories: MarketplaceCategory[];
  onOpenLivePreview: (draft: HomepageConfig) => void;
  onRequestConfirm: (opts: {
    message: string;
    danger?: boolean;
    onConfirm: () => void;
  }) => void;
}

type ManagerSubTab =
  | 'sections'
  | 'banners'
  | 'announcements'
  | 'shops_cats'
  | 'products_offers'
  | 'features';

const CTA_TARGETS: [HomepageCtaTarget, string][] = [
  ['shops', 'Nearby Shops Section'],
  ['offers', 'Special Offers Section'],
  ['categories', 'Categories Page'],
  ['orders', 'Customer Orders Page'],
  ['rides', 'Ride & Transport Booking Page'],
  ['driver', 'Driver Portal'],
  ['shopkeeper', 'Shopkeeper Portal'],
  ['custom_shop', 'Specific Shop Page'],
];

const BUILTIN_FEATURE_LABELS: [keyof Omit<HomepageFeatureFlags, 'customFeatures'>, string][] = [
  ['showLocationSelector', 'Village Location Selector'],
  ['showRadiusSelector', 'Delivery Radius Switch (500m / 1km / 2km)'],
  ['showGlobalSearch', 'Global Product & Shop Search Bar'],
  ['showAnnouncements', 'Scheduled Promotional Announcements'],
  ['showHeroBanner', 'Main Hero Promotional Banner'],
  ['showHeroShopkeeperCta', '"Add My Shop" CTA Button inside Hero'],
  ['showTransportHub', 'A. Shopping & B. Ride & Transport Service Hub'],
  ['showPromoBanners', 'Additional Promotional Banners'],
  ['showOrderModeSelector', 'Home Delivery vs Direct Shop Selector'],
  ['showCategoryStrip', 'Popular Categories Strip'],
  ['showFeaturedShops', 'Featured Local Shops Section'],
  ['showNearbyShops', 'Nearby Local Shops Section'],
  ['showRecommendedProducts', 'Featured & Recommended Products'],
  ['showSpecialOffers', 'Homepage Offers & Deals Section'],
];

function toDatetimeLocalValue(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

function fromDatetimeLocalValue(val: string): string {
  if (!val) return '';
  const d = new Date(val);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString();
}

export function HomepageManagerPanel({
  lang,
  currentUser,
  publishedConfig,
  shops,
  marketplaceProducts,
  categories,
  onOpenLivePreview,
  onRequestConfirm,
}: HomepageManagerPanelProps) {
  const tr = getTranslator(lang);
  const isPrimaryOwner = isPrimaryAdminUser(currentUser);

  const [subTab, setSubTab] = useState<ManagerSubTab>('sections');
  const [draft, setDraft] = useState<HomepageConfig>(() =>
    normalizeHomepageConfig(publishedConfig, 'homepage_draft')
  );
  const [remoteDraftLoaded, setRemoteDraftLoaded] = useState(false);
  const [hasLocalEdits, setHasLocalEdits] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [reverting, setReverting] = useState(false);
  const [uploadingAssetKey, setUploadingAssetKey] = useState<string | null>(
    null
  );
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error' | 'info';
    message: string;
  } | null>(null);

  // Add future custom section state
  const [newSecType, setNewSecType] =
    useState<HomepageSectionType>('promo_card');
  const [newSecLabel, setNewSecLabel] = useState('');
  const [newSecTitle, setNewSecTitle] = useState('');
  const [newSecSubtitle, setNewSecSubtitle] = useState('');

  // Add future custom feature flag state
  const [newFeatureKey, setNewFeatureKey] = useState('');

  // Product picker filter
  const [productPickerQuery, setProductPickerQuery] = useState('');

  useEffect(() => {
    if (!isPrimaryOwner) return;
    const unsub = subscribeDraftHomepageConfig(
      (remoteDraft) => {
        setRemoteDraftLoaded(true);
        if (remoteDraft) {
          setDraft(remoteDraft);
        } else {
          setDraft(normalizeHomepageConfig(publishedConfig, 'homepage_draft'));
        }
        setHasLocalEdits(false);
      },
      (err) => {
        setFeedback({
          type: 'error',
          message: formatFirebaseErrorMessage(err, lang, 'read'),
        });
      }
    );
    return unsub;
  }, [isPrimaryOwner, lang]);

  // If no draft document exists yet in Firestore, sync with published updates cleanly
  useEffect(() => {
    if (remoteDraftLoaded && !hasLocalEdits) {
      // Keep popularCategories merged with any newly created Firestore categories
      setDraft((prev) => ({
        ...prev,
        popularCategories: mergeCustomCategoriesIntoSettings(
          prev.popularCategories,
          categories
        ),
      }));
    }
  }, [categories, remoteDraftLoaded, hasLocalEdits]);

  const draftHasUnpublishedDiff = useMemo(() => {
    const stripMeta = (c: HomepageConfig) =>
      JSON.stringify({
        ...c,
        id: 'cmp',
        version: 0,
        updatedAt: '',
        publishedAt: '',
        updatedByUid: '',
        updatedByEmail: '',
      });
    return stripMeta(draft) !== stripMeta(publishedConfig);
  }, [draft, publishedConfig]);

  function updateDraft(updater: (prev: HomepageConfig) => HomepageConfig) {
    setDraft((prev) => {
      const next = updater(prev);
      return next;
    });
    setHasLocalEdits(true);
    setFeedback(null);
  }

  async function handleImageUpload(
    file: File,
    assetKey: string,
    previousStoragePath: string | undefined,
    onResult: (url: string, storagePath: string) => void
  ) {
    const errMsg = validateProductImageFile(file, lang);
    if (errMsg) {
      setFeedback({ type: 'error', message: errMsg });
      return;
    }

    setUploadingAssetKey(assetKey);
    setFeedback(null);
    try {
      const res = await uploadHomepageImageToStorage({
        file,
        assetKey,
        lang,
      });
      if (previousStoragePath && previousStoragePath !== res.storagePath) {
        void deleteHomepageImageFromStorage(previousStoragePath);
      }
      onResult(res.url, res.storagePath);
      setFeedback({
        type: 'success',
        message: 'Image uploaded! Remember to Save Draft or Publish Changes.',
      });
    } catch (err) {
      if (isStorageBucketMissingError(err)) {
        try {
          const compact = await compressImageFile(file, 720, 0.78);
          if (compact.length <= 180000) {
            onResult(compact, '');
            setFeedback({
              type: 'info',
              message:
                'Firebase Storage bucket is not initialized yet — saved compressed image inline for Firestore.',
            });
            return;
          }
        } catch {
          // fall through to standard error
        }
      }
      setFeedback({
        type: 'error',
        message: formatFirebaseErrorMessage(err, lang, 'upload'),
      });
    } finally {
      setUploadingAssetKey(null);
    }
  }

  async function handleSaveDraft() {
    if (!currentUser || !isPrimaryOwner) return;
    setSavingDraft(true);
    setFeedback(null);
    try {
      await saveHomepageDraftInFirestore(draft, currentUser);
      setHasLocalEdits(false);
      setFeedback({
        type: 'success',
        message: 'Homepage draft saved to Firestore (not yet live to customers).',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: formatFirebaseErrorMessage(err, lang, 'write'),
      });
    } finally {
      setSavingDraft(false);
    }
  }

  async function handlePublish() {
    if (!currentUser || !isPrimaryOwner) return;
    setPublishing(true);
    setFeedback(null);
    try {
      const publishedAt = await publishHomepageConfigInFirestore(
        draft,
        currentUser
      );
      setDraft((prev) => ({
        ...prev,
        version: (prev.version || 1) + 1,
        publishedAt,
      }));
      setHasLocalEdits(false);
      setFeedback({
        type: 'success',
        message: 'Homepage published! All customers now see these live changes.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: formatFirebaseErrorMessage(err, lang, 'write'),
      });
    } finally {
      setPublishing(false);
    }
  }

  function handleRevert() {
    if (!currentUser || !isPrimaryOwner) return;
    onRequestConfirm({
      message:
        'Revert all unpublished homepage draft changes back to the currently live published homepage?',
      danger: true,
      onConfirm: async () => {
        setReverting(true);
        setFeedback(null);
        try {
          const resetConfig = normalizeHomepageConfig(
            publishedConfig,
            'homepage_draft'
          );
          await revertHomepageDraftInFirestore(publishedConfig, currentUser);
          setDraft(resetConfig);
          setHasLocalEdits(false);
          setFeedback({
            type: 'info',
            message: 'Draft reverted to the live published homepage.',
          });
        } catch (err) {
          setFeedback({
            type: 'error',
            message: formatFirebaseErrorMessage(err, lang, 'write'),
          });
        } finally {
          setReverting(false);
        }
      },
    });
  }

  function moveSection(index: number, delta: -1 | 1) {
    updateDraft((prev) => {
      const list = [...prev.sections].sort((a, b) => a.order - b.order);
      const target = index + delta;
      if (target < 0 || target >= list.length) return prev;
      [list[index], list[target]] = [list[target], list[index]];
      return {
        ...prev,
        sections: list.map((s, idx) => ({ ...s, order: idx + 1 })),
      };
    });
  }

  function handleAddFutureSection() {
    const label = newSecLabel.trim() || newSecTitle.trim();
    if (!label) {
      setFeedback({
        type: 'error',
        message: 'Enter a section label or title first.',
      });
      return;
    }
    const id = `sec-${Date.now().toString(36)}`;
    const newSec: HomepageSectionConfig = {
      id,
      type: newSecType,
      label,
      enabled: true,
      visible: true,
      order: draft.sections.length + 1,
      title: newSecTitle.trim() || label,
      titleBn: '',
      subtitle: newSecSubtitle.trim(),
      subtitleBn: '',
      badgeText: newSecType === 'promo_card' ? 'NEW' : '',
      ctaLabel: newSecType === 'promo_card' ? 'Explore Now' : '',
      ctaTarget: 'shops',
      selectedShopIds: [],
      selectedProductKeys: [],
      customBlocks:
        newSecType === 'feature_grid'
          ? [
              {
                id: `blk-${Date.now().toString(36)}`,
                title: 'Highlight Card 1',
                description: 'Edit this highlight description anytime.',
                badge: 'Featured',
              },
            ]
          : [],
    };
    updateDraft((prev) => ({
      ...prev,
      sections: [...prev.sections, newSec],
    }));
    setNewSecLabel('');
    setNewSecTitle('');
    setNewSecSubtitle('');
    setFeedback({
      type: 'success',
      message: `Added future section "${label}". Preview or Publish when ready.`,
    });
  }

  function moveBanner(index: number, delta: -1 | 1) {
    updateDraft((prev) => {
      const list = [...prev.banners].sort((a, b) => a.order - b.order);
      const target = index + delta;
      if (target < 0 || target >= list.length) return prev;
      [list[index], list[target]] = [list[target], list[index]];
      return {
        ...prev,
        banners: list.map((b, idx) => ({ ...b, order: idx + 1 })),
      };
    });
  }

  function moveCategory(index: number, delta: -1 | 1) {
    updateDraft((prev) => {
      const list = [...prev.popularCategories].sort(
        (a, b) => a.order - b.order
      );
      const target = index + delta;
      if (target < 0 || target >= list.length) return prev;
      [list[index], list[target]] = [list[target], list[index]];
      return {
        ...prev,
        popularCategories: list.map((c, idx) => ({ ...c, order: idx + 1 })),
      };
    });
  }

  function toggleArrayItem(arr: string[], item: string): string[] {
    return arr.includes(item) ? arr.filter((x) => x !== item) : [...arr, item];
  }

  function moveArrayItem(arr: string[], index: number, delta: -1 | 1): string[] {
    const next = [...arr];
    const target = index + delta;
    if (target < 0 || target >= next.length) return arr;
    [next[index], next[target]] = [next[target], next[index]];
    return next;
  }

  if (!isPrimaryOwner) {
    return (
      <section className="rounded-3xl border border-amber-200 bg-amber-50 p-6 text-center">
        <Lock className="mx-auto h-8 w-8 text-amber-700" />
        <h3 className="font-display mt-2 text-base font-bold text-amber-950">
          Primary Super Admin Access Only
        </h3>
        <p className="mx-auto mt-1 max-w-lg text-xs leading-relaxed text-amber-900">
          Only the Primary Super Admin ({APP_ADMIN_EMAIL}) can view, edit,
          preview, or publish global homepage settings.
        </p>
      </section>
    );
  }

  const sortedSections = [...draft.sections].sort((a, b) => a.order - b.order);
  const sortedBanners = [...draft.banners].sort((a, b) => a.order - b.order);
  const sortedCategories = mergeCustomCategoriesIntoSettings(
    draft.popularCategories,
    categories
  );

  const searchableProducts = marketplaceProducts.filter((p) => {
    const q = productPickerQuery.trim().toLowerCase();
    if (!q) return true;
    const parent = shops.find((s) => s.id === p.shopId);
    return (
      p.name.toLowerCase().includes(q) ||
      (parent?.name || '').toLowerCase().includes(q) ||
      (p.category || '').toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-5">
      {/* Owner Control Header + Publish / Preview / Revert Toolbar */}
      <section className="rounded-3xl border border-[#14532d]/20 bg-white p-4 shadow-[0_2px_12px_rgba(20,83,45,0.06)] sm:p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-lg bg-[#eef6f1] px-2.5 py-1 text-[11px] font-bold text-[#14532d]">
                <Lock className="h-3 w-3" />
                <span>Primary Super Admin</span>
              </span>
              <span
                className={`rounded-lg px-2.5 py-1 text-[11px] font-bold ${
                  hasLocalEdits || draftHasUnpublishedDiff
                    ? 'bg-amber-100 text-amber-900'
                    : 'bg-emerald-100 text-[#14532d]'
                }`}
              >
                {hasLocalEdits || draftHasUnpublishedDiff
                  ? 'Unpublished Draft Changes'
                  : `Live Published (v${publishedConfig.version || 1})`}
              </span>
            </div>
            <p className="mt-2 text-xs text-stone-600">
              {tr.homepageOwnerOnlyBanner}
            </p>
            {publishedConfig.publishedAt && (
              <p className="mt-1 font-mono-nums text-[11px] text-stone-400">
                Last published:{' '}
                {new Date(publishedConfig.publishedAt).toLocaleString()}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onOpenLivePreview(draft)}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#14532d]/30 bg-[#eef6f1] px-3.5 text-xs font-bold text-[#14532d] hover:bg-[#dfeee4] whitespace-nowrap"
            >
              <Eye className="h-4 w-4" />
              <span>{tr.homepagePreviewBtn}</span>
            </button>

            <button
              type="button"
              disabled={savingDraft || publishing || reverting}
              onClick={() => void handleSaveDraft()}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3.5 text-xs font-bold text-stone-800 hover:bg-stone-50 disabled:opacity-55 whitespace-nowrap"
            >
              {savingDraft ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Save className="h-4 w-4" />
              )}
              <span>{tr.homepageSaveDraftBtn}</span>
            </button>

            <button
              type="button"
              disabled={reverting || publishing}
              onClick={handleRevert}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3.5 text-xs font-bold text-red-700 hover:bg-red-100 disabled:opacity-55 whitespace-nowrap"
            >
              <RotateCcw className="h-4 w-4" />
              <span>{tr.homepageRevertBtn}</span>
            </button>

            <button
              type="button"
              disabled={publishing || savingDraft}
              onClick={() => void handlePublish()}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#14532d] px-4 text-xs font-bold text-white shadow-xs hover:bg-[#0f4022] disabled:opacity-55 whitespace-nowrap"
            >
              {publishing ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <UploadCloud className="h-4 w-4" />
              )}
              <span>{tr.homepagePublishBtn}</span>
            </button>
          </div>
        </div>

        {feedback && (
          <div
            className={`mt-3 rounded-xl border px-3.5 py-2.5 text-xs font-semibold ${
              feedback.type === 'success'
                ? 'border-[#14532d]/20 bg-[#eef6f1] text-[#14532d]'
                : feedback.type === 'info'
                  ? 'border-amber-200 bg-amber-50 text-amber-900'
                  : 'border-red-200 bg-red-50 text-red-700'
            }`}
          >
            {feedback.message}
          </div>
        )}
      </section>

      {/* Sub-Navigation Pills */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
        {(
          [
            ['sections', 'Sections & Future Layout', LayoutGrid],
            ['banners', 'Hero & Promo Banners', ImagePlus],
            ['announcements', 'Announcements & Schedule', Megaphone],
            ['shops_cats', 'Shops & Categories', Store],
            ['products_offers', 'Products & Offers', Package],
            ['features', 'Feature Toggles', Sliders],
          ] as [ManagerSubTab, string, typeof LayoutGrid][]
        ).map(([key, label, Icon]) => (
          <button
            key={key}
            type="button"
            onClick={() => setSubTab(key)}
            className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-bold whitespace-nowrap transition-colors ${
              subTab === key
                ? 'bg-[#14532d] text-white'
                : 'border border-stone-200 bg-white text-stone-700 hover:bg-stone-50'
            }`}
          >
            <Icon className="h-3.5 w-3.5" />
            <span>{label}</span>
          </button>
        ))}
      </div>

      {/* SUBTAB 1: SECTIONS ORDER, VISIBILITY & FUTURE SECTIONS */}
      {subTab === 'sections' && (
        <div className="space-y-4">
          <div className="space-y-2.5">
            {sortedSections.map((sec, idx) => (
              <div
                key={sec.id}
                className="rounded-2xl border border-stone-200 bg-white p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="font-mono-nums flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#eef6f1] text-xs font-bold text-[#14532d]">
                      #{idx + 1}
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-stone-900 truncate">
                        {sec.label}
                      </p>
                      <p className="text-[11px] text-stone-500">
                        {sec.type === 'builtin'
                          ? `Built-in · ${sec.builtinKey}`
                          : `Future Custom Section · ${sec.type}`}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveSection(idx, -1)}
                      aria-label="Move section up"
                      className="flex h-8 w-8 items-center justify-center rounded-lg border border-stone-200 bg-white text-stone-700 hover:bg-stone-50 disabled:opacity-40"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === sortedSections.length - 1}
                      onClick={() => moveSection(idx, 1)}
                      aria-label="Move section down"
                      className="flex h-8 w-8 items-center justify-center rounded-lg border border-stone-200 bg-white text-stone-700 hover:bg-stone-50 disabled:opacity-40"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        updateDraft((prev) => ({
                          ...prev,
                          sections: prev.sections.map((s) =>
                            s.id === sec.id ? { ...s, visible: !s.visible } : s
                          ),
                        }))
                      }
                      className={`inline-flex min-h-[32px] items-center gap-1 rounded-lg px-2.5 text-xs font-bold ${
                        sec.visible
                          ? 'bg-[#eef6f1] text-[#14532d]'
                          : 'border border-stone-200 bg-stone-50 text-stone-500'
                      }`}
                    >
                      {sec.visible ? (
                        <Eye className="h-3.5 w-3.5" />
                      ) : (
                        <EyeOff className="h-3.5 w-3.5" />
                      )}
                      <span>{sec.visible ? 'Shown' : 'Hidden'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        updateDraft((prev) => ({
                          ...prev,
                          sections: prev.sections.map((s) =>
                            s.id === sec.id ? { ...s, enabled: !s.enabled } : s
                          ),
                        }))
                      }
                      className={`min-h-[32px] rounded-lg px-2.5 text-xs font-bold ${
                        sec.enabled
                          ? 'bg-[#14532d] text-white'
                          : 'border border-red-200 bg-red-50 text-red-700'
                      }`}
                    >
                      {sec.enabled ? 'Enabled' : 'Disabled'}
                    </button>

                    {sec.type !== 'builtin' && (
                      <button
                        type="button"
                        onClick={() =>
                          updateDraft((prev) => ({
                            ...prev,
                            sections: prev.sections
                              .filter((s) => s.id !== sec.id)
                              .map((s, i) => ({ ...s, order: i + 1 })),
                          }))
                        }
                        aria-label="Delete custom section"
                        className="flex h-8 w-8 items-center justify-center rounded-lg border border-red-200 bg-red-50 text-red-700 hover:bg-red-100"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Section Overrides & Custom Section Content */}
                <div className="grid grid-cols-1 gap-2.5 border-t border-stone-100 pt-3 sm:grid-cols-2 lg:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-stone-600">
                      Section Heading Override (EN)
                    </label>
                    <input
                      type="text"
                      value={sec.title || ''}
                      onChange={(e) =>
                        updateDraft((prev) => ({
                          ...prev,
                          sections: prev.sections.map((s) =>
                            s.id === sec.id ? { ...s, title: e.target.value } : s
                          ),
                        }))
                      }
                      placeholder="Default heading"
                      className="min-h-[36px] w-full rounded-lg border border-stone-300 px-2.5 text-xs focus:border-[#14532d] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-stone-600">
                      Section Heading Override (বাংলা)
                    </label>
                    <input
                      type="text"
                      value={sec.titleBn || ''}
                      onChange={(e) =>
                        updateDraft((prev) => ({
                          ...prev,
                          sections: prev.sections.map((s) =>
                            s.id === sec.id
                              ? { ...s, titleBn: e.target.value }
                              : s
                          ),
                        }))
                      }
                      placeholder="ডিফল্ট শিরোনাম"
                      className="min-h-[36px] w-full rounded-lg border border-stone-300 px-2.5 text-xs focus:border-[#14532d] focus:outline-none"
                    />
                  </div>

                  {(sec.builtinKey === 'featured_shops' ||
                    sec.builtinKey === 'nearby_shops' ||
                    sec.builtinKey === 'recommended_products' ||
                    sec.builtinKey === 'special_offers') && (
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-stone-600">
                        Max Items Shown (0 = default/all)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={40}
                        value={sec.maxItems ?? 0}
                        onChange={(e) =>
                          updateDraft((prev) => ({
                            ...prev,
                            sections: prev.sections.map((s) =>
                              s.id === sec.id
                                ? { ...s, maxItems: Number(e.target.value) || 0 }
                                : s
                            ),
                          }))
                        }
                        className="font-mono-nums min-h-[36px] w-full rounded-lg border border-stone-300 px-2.5 text-xs focus:border-[#14532d] focus:outline-none"
                      />
                    </div>
                  )}

                  {sec.type !== 'builtin' && (
                    <>
                      <div>
                        <label className="mb-1 block text-[11px] font-semibold text-stone-600">
                          Subtitle / Copy (EN)
                        </label>
                        <input
                          type="text"
                          value={sec.subtitle || ''}
                          onChange={(e) =>
                            updateDraft((prev) => ({
                              ...prev,
                              sections: prev.sections.map((s) =>
                                s.id === sec.id
                                  ? { ...s, subtitle: e.target.value }
                                  : s
                              ),
                            }))
                          }
                          className="min-h-[36px] w-full rounded-lg border border-stone-300 px-2.5 text-xs focus:border-[#14532d] focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] font-semibold text-stone-600">
                          CTA Button Label & Target
                        </label>
                        <div className="flex gap-1.5">
                          <input
                            type="text"
                            value={sec.ctaLabel || ''}
                            onChange={(e) =>
                              updateDraft((prev) => ({
                                ...prev,
                                sections: prev.sections.map((s) =>
                                  s.id === sec.id
                                    ? { ...s, ctaLabel: e.target.value }
                                    : s
                                ),
                              }))
                            }
                            placeholder="Explore"
                            className="min-h-[36px] flex-1 rounded-lg border border-stone-300 px-2.5 text-xs"
                          />
                          <select
                            value={sec.ctaTarget || 'shops'}
                            onChange={(e) =>
                              updateDraft((prev) => ({
                                ...prev,
                                sections: prev.sections.map((s) =>
                                  s.id === sec.id
                                    ? {
                                        ...s,
                                        ctaTarget: e.target
                                          .value as HomepageCtaTarget,
                                      }
                                    : s
                                ),
                              }))
                            }
                            className="min-h-[36px] rounded-lg border border-stone-300 bg-white px-2 text-xs"
                          >
                            {CTA_TARGETS.map(([val, lbl]) => (
                              <option key={val} value={val}>
                                {lbl}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] font-semibold text-stone-600">
                          Optional Section Image
                        </label>
                        <div className="flex items-center gap-2">
                          <label className="inline-flex min-h-[36px] cursor-pointer items-center gap-1 rounded-lg bg-[#eef6f1] px-3 text-xs font-bold text-[#14532d] hover:bg-[#dfeee4]">
                            <ImagePlus className="h-3.5 w-3.5" />
                            <span>
                              {uploadingAssetKey === sec.id
                                ? 'Uploading...'
                                : 'Upload Image'}
                            </span>
                            <input
                              type="file"
                              accept="image/jpeg,image/png,image/webp,image/gif"
                              className="hidden"
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                e.target.value = '';
                                if (!f) return;
                                void handleImageUpload(
                                  f,
                                  sec.id,
                                  sec.imageStoragePath,
                                  (url, storagePath) =>
                                    updateDraft((prev) => ({
                                      ...prev,
                                      sections: prev.sections.map((s) =>
                                        s.id === sec.id
                                          ? {
                                              ...s,
                                              imageUrl: url,
                                              imageStoragePath: storagePath,
                                            }
                                          : s
                                      ),
                                    }))
                                );
                              }}
                            />
                          </label>
                          {sec.imageUrl && (
                            <button
                              type="button"
                              onClick={() =>
                                updateDraft((prev) => ({
                                  ...prev,
                                  sections: prev.sections.map((s) =>
                                    s.id === sec.id
                                      ? { ...s, imageUrl: '', imageStoragePath: '' }
                                      : s
                                  ),
                                }))
                              }
                              className="text-xs font-semibold text-red-600 hover:underline"
                            >
                              Remove
                            </button>
                          )}
                        </div>
                      </div>
                    </>
                  )}
                </div>

                {/* Shop Spotlight / Product Collection Pickers for Custom Future Sections */}
                {sec.type === 'shop_spotlight' && (
                  <div className="border-t border-stone-100 pt-2.5">
                    <p className="mb-1.5 text-[11px] font-bold text-stone-700">
                      Select Shops for "{sec.label}" Spotlight:
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {shops.map((sh) => {
                        const selected = (sec.selectedShopIds || []).includes(
                          sh.id
                        );
                        return (
                          <button
                            key={sh.id}
                            type="button"
                            onClick={() =>
                              updateDraft((prev) => ({
                                ...prev,
                                sections: prev.sections.map((s) =>
                                  s.id === sec.id
                                    ? {
                                        ...s,
                                        selectedShopIds: toggleArrayItem(
                                          s.selectedShopIds || [],
                                          sh.id
                                        ),
                                      }
                                    : s
                                ),
                              }))
                            }
                            className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${
                              selected
                                ? 'bg-[#14532d] text-white'
                                : 'border border-stone-200 bg-stone-50 text-stone-700'
                            }`}
                          >
                            {sh.name}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {sec.type === 'product_collection' && (
                  <div className="border-t border-stone-100 pt-2.5">
                    <p className="mb-1.5 text-[11px] font-bold text-stone-700">
                      Select Products for "{sec.label}" Collection:
                    </p>
                    <div className="flex max-h-32 flex-wrap gap-1.5 overflow-y-auto">
                      {marketplaceProducts.slice(0, 60).map((pr) => {
                        const key = `${pr.shopId || ''}::${pr.id}`;
                        const selected = (
                          sec.selectedProductKeys || []
                        ).includes(key);
                        return (
                          <button
                            key={key}
                            type="button"
                            onClick={() =>
                              updateDraft((prev) => ({
                                ...prev,
                                sections: prev.sections.map((s) =>
                                  s.id === sec.id
                                    ? {
                                        ...s,
                                        selectedProductKeys: toggleArrayItem(
                                          s.selectedProductKeys || [],
                                          key
                                        ),
                                      }
                                    : s
                                ),
                              }))
                            }
                            className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${
                              selected
                                ? 'bg-[#14532d] text-white'
                                : 'border border-stone-200 bg-stone-50 text-stone-700'
                            }`}
                          >
                            {pr.name} (₹{pr.price})
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {sec.type === 'feature_grid' && (
                  <div className="space-y-2 border-t border-stone-100 pt-2.5">
                    <div className="flex items-center justify-between">
                      <p className="text-[11px] font-bold text-stone-700">
                        Feature Highlight Cards ({(sec.customBlocks || []).length})
                      </p>
                      <button
                        type="button"
                        onClick={() =>
                          updateDraft((prev) => ({
                            ...prev,
                            sections: prev.sections.map((s) =>
                              s.id === sec.id
                                ? {
                                    ...s,
                                    customBlocks: [
                                      ...(s.customBlocks || []),
                                      {
                                        id: `blk-${Date.now().toString(36)}`,
                                        title: 'New Feature Card',
                                        description: 'Details here',
                                        badge: 'Highlight',
                                      },
                                    ],
                                  }
                                : s
                            ),
                          }))
                        }
                        className="inline-flex items-center gap-1 rounded-lg bg-[#eef6f1] px-2.5 py-1 text-[11px] font-bold text-[#14532d]"
                      >
                        <Plus className="h-3 w-3" />
                        <span>Add Card</span>
                      </button>
                    </div>
                    {(sec.customBlocks || []).map((blk) => (
                      <div
                        key={blk.id}
                        className="grid grid-cols-1 gap-2 rounded-xl border border-stone-200 bg-stone-50 p-2.5 sm:grid-cols-3"
                      >
                        <input
                          type="text"
                          value={blk.title}
                          onChange={(e) =>
                            updateDraft((prev) => ({
                              ...prev,
                              sections: prev.sections.map((s) =>
                                s.id === sec.id
                                  ? {
                                      ...s,
                                      customBlocks: (s.customBlocks || []).map(
                                        (b) =>
                                          b.id === blk.id
                                            ? { ...b, title: e.target.value }
                                            : b
                                      ),
                                    }
                                  : s
                              ),
                            }))
                          }
                          placeholder="Card title"
                          className="min-h-[34px] rounded-lg border border-stone-300 bg-white px-2 text-xs"
                        />
                        <input
                          type="text"
                          value={blk.description || ''}
                          onChange={(e) =>
                            updateDraft((prev) => ({
                              ...prev,
                              sections: prev.sections.map((s) =>
                                s.id === sec.id
                                  ? {
                                      ...s,
                                      customBlocks: (s.customBlocks || []).map(
                                        (b) =>
                                          b.id === blk.id
                                            ? { ...b, description: e.target.value }
                                            : b
                                      ),
                                    }
                                  : s
                              ),
                            }))
                          }
                          placeholder="Card description"
                          className="min-h-[34px] rounded-lg border border-stone-300 bg-white px-2 text-xs"
                        />
                        <div className="flex gap-1.5">
                          <input
                            type="text"
                            value={blk.badge || ''}
                            onChange={(e) =>
                              updateDraft((prev) => ({
                                ...prev,
                                sections: prev.sections.map((s) =>
                                  s.id === sec.id
                                    ? {
                                        ...s,
                                        customBlocks: (s.customBlocks || []).map(
                                          (b) =>
                                            b.id === blk.id
                                              ? { ...b, badge: e.target.value }
                                              : b
                                        ),
                                      }
                                    : s
                                ),
                              }))
                            }
                            placeholder="Badge"
                            className="min-h-[34px] flex-1 rounded-lg border border-stone-300 bg-white px-2 text-xs"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              updateDraft((prev) => ({
                                ...prev,
                                sections: prev.sections.map((s) =>
                                  s.id === sec.id
                                    ? {
                                        ...s,
                                        customBlocks: (
                                          s.customBlocks || []
                                        ).filter((b) => b.id !== blk.id),
                                      }
                                    : s
                                ),
                              }))
                            }
                            className="rounded-lg border border-red-200 bg-red-50 px-2 text-red-700"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>

          {/* Add Future Custom Homepage Section */}
          <section className="rounded-3xl border border-dashed border-[#14532d]/35 bg-[#eef6f1]/60 p-4 sm:p-5 space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold text-[#14532d]">
              <Sparkles className="h-4 w-4" />
              <span>Add Future / Custom Homepage Section (No Code Needed)</span>
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
              <select
                value={newSecType}
                onChange={(e) =>
                  setNewSecType(e.target.value as HomepageSectionType)
                }
                className="min-h-[40px] rounded-xl border border-stone-300 bg-white px-3 text-xs font-semibold"
              >
                <option value="promo_card">Promotional Highlight Card</option>
                <option value="shop_spotlight">Curated Shop Spotlight</option>
                <option value="product_collection">
                  Curated Product Collection
                </option>
                <option value="feature_grid">Feature Highlights Grid</option>
                <option value="announcement_block">Announcement Block</option>
              </select>
              <input
                type="text"
                value={newSecLabel}
                onChange={(e) => setNewSecLabel(e.target.value)}
                placeholder="Internal section name (e.g., Monsoon Deals)"
                className="min-h-[40px] rounded-xl border border-stone-300 bg-white px-3 text-xs"
              />
              <input
                type="text"
                value={newSecTitle}
                onChange={(e) => setNewSecTitle(e.target.value)}
                placeholder="Customer heading (e.g., Fresh Monsoon Specials)"
                className="min-h-[40px] rounded-xl border border-stone-300 bg-white px-3 text-xs"
              />
              <button
                type="button"
                onClick={handleAddFutureSection}
                className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-[#14532d] px-4 text-xs font-bold text-white hover:bg-[#0f4022]"
              >
                <Plus className="h-4 w-4" />
                <span>Add Section to Homepage</span>
              </button>
            </div>
          </section>
        </div>
      )}

      {/* SUBTAB 2: HERO BANNER & PROMO BANNERS */}
      {subTab === 'banners' && (
        <div className="space-y-5">
          {/* Main Hero Banner Editor */}
          <section className="rounded-3xl border border-stone-200 bg-white p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display text-base font-bold text-stone-900">
                Main Hero Promotional Banner
              </h3>
              <button
                type="button"
                onClick={() =>
                  updateDraft((prev) => ({
                    ...prev,
                    hero: {
                      ...prev.hero,
                      imageUrl: HERO_BANNER_IMAGE,
                      imageStoragePath: '',
                    },
                  }))
                }
                className="text-xs font-bold text-[#14532d] hover:underline"
              >
                Reset Default Hero Image
              </button>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
              <div className="md:col-span-5 space-y-2.5">
                <div className="aspect-[16/10] w-full overflow-hidden rounded-2xl border border-stone-200 bg-[#eef6f1]">
                  <img
                    src={draft.hero.imageUrl || HERO_BANNER_IMAGE}
                    alt="Hero banner preview"
                    className="h-full w-full object-cover"
                  />
                </div>
                <div className="flex flex-wrap gap-2">
                  <label className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-xl bg-[#14532d] px-3.5 text-xs font-bold text-white hover:bg-[#0f4022]">
                    <ImagePlus className="h-4 w-4" />
                    <span>
                      {uploadingAssetKey === 'hero'
                        ? 'Uploading...'
                        : 'Upload Hero Banner Image'}
                    </span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/gif"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = '';
                        if (!f) return;
                        void handleImageUpload(
                          f,
                          'hero',
                          draft.hero.imageStoragePath,
                          (url, storagePath) =>
                            updateDraft((prev) => ({
                              ...prev,
                              hero: {
                                ...prev.hero,
                                imageUrl: url,
                                imageStoragePath: storagePath,
                              },
                            }))
                        );
                      }}
                    />
                  </label>
                </div>
              </div>

              <div className="md:col-span-7 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-stone-600">
                    Kicker Tag (EN)
                  </label>
                  <input
                    type="text"
                    value={draft.hero.kicker || ''}
                    onChange={(e) =>
                      updateDraft((prev) => ({
                        ...prev,
                        hero: { ...prev.hero, kicker: e.target.value },
                      }))
                    }
                    placeholder={tr.heroKicker}
                    className="min-h-[38px] w-full rounded-xl border border-stone-300 px-3 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-stone-600">
                    Kicker Tag (বাংলা)
                  </label>
                  <input
                    type="text"
                    value={draft.hero.kickerBn || ''}
                    onChange={(e) =>
                      updateDraft((prev) => ({
                        ...prev,
                        hero: { ...prev.hero, kickerBn: e.target.value },
                      }))
                    }
                    placeholder="ডিফল্ট বাংলা কিকার"
                    className="min-h-[38px] w-full rounded-xl border border-stone-300 px-3 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-stone-600">
                    Hero Headline (EN)
                  </label>
                  <input
                    type="text"
                    value={draft.hero.title || ''}
                    onChange={(e) =>
                      updateDraft((prev) => ({
                        ...prev,
                        hero: { ...prev.hero, title: e.target.value },
                      }))
                    }
                    placeholder={tr.heroTitle}
                    className="min-h-[38px] w-full rounded-xl border border-stone-300 px-3 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-stone-600">
                    Hero Headline (বাংলা)
                  </label>
                  <input
                    type="text"
                    value={draft.hero.titleBn || ''}
                    onChange={(e) =>
                      updateDraft((prev) => ({
                        ...prev,
                        hero: { ...prev.hero, titleBn: e.target.value },
                      }))
                    }
                    placeholder="বাংলা শিরোনাম"
                    className="min-h-[38px] w-full rounded-xl border border-stone-300 px-3 text-xs"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-[11px] font-semibold text-stone-600">
                    Hero Subtitle (EN)
                  </label>
                  <textarea
                    rows={2}
                    value={draft.hero.subtitle || ''}
                    onChange={(e) =>
                      updateDraft((prev) => ({
                        ...prev,
                        hero: { ...prev.hero, subtitle: e.target.value },
                      }))
                    }
                    placeholder={tr.heroSub}
                    className="w-full rounded-xl border border-stone-300 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-stone-600">
                    Primary CTA Label (EN)
                  </label>
                  <input
                    type="text"
                    value={draft.hero.primaryCtaLabel || ''}
                    onChange={(e) =>
                      updateDraft((prev) => ({
                        ...prev,
                        hero: { ...prev.hero, primaryCtaLabel: e.target.value },
                      }))
                    }
                    placeholder={tr.heroExploreBtn}
                    className="min-h-[38px] w-full rounded-xl border border-stone-300 px-3 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-stone-600">
                    Secondary CTA Label (EN)
                  </label>
                  <input
                    type="text"
                    value={draft.hero.secondaryCtaLabel || ''}
                    onChange={(e) =>
                      updateDraft((prev) => ({
                        ...prev,
                        hero: {
                          ...prev.hero,
                          secondaryCtaLabel: e.target.value,
                        },
                      }))
                    }
                    placeholder={tr.heroShopkeeperBtn}
                    className="min-h-[38px] w-full rounded-xl border border-stone-300 px-3 text-xs"
                  />
                </div>
              </div>
            </div>
          </section>

          {/* Extra Promotional Banners */}
          <section className="rounded-3xl border border-stone-200 bg-white p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-base font-bold text-stone-900">
                  Additional Promotional Banners ({sortedBanners.length})
                </h3>
                <p className="text-xs text-stone-500">
                  Add, reorder, schedule, and upload custom images for homepage
                  promotional banners.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  const newBanner: HomepageBanner = {
                    id: `banner-${Date.now().toString(36)}`,
                    title: 'Village Weekly Fresh Offer',
                    subtitle: 'Fresh farm vegetables & grocery deals delivered within 1 km.',
                    badge: 'PROMO',
                    imageUrl: HERO_BANNER_IMAGE,
                    ctaLabel: 'Browse Offers',
                    ctaTarget: 'offers',
                    enabled: true,
                    order: draft.banners.length + 1,
                  };
                  updateDraft((prev) => ({
                    ...prev,
                    banners: [...prev.banners, newBanner],
                  }));
                }}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#14532d] px-3.5 text-xs font-bold text-white hover:bg-[#0f4022]"
              >
                <Plus className="h-4 w-4" />
                <span>Add Promo Banner</span>
              </button>
            </div>

            {sortedBanners.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-stone-200 p-6 text-center text-xs text-stone-500">
                No extra promotional banners yet. Click "Add Promo Banner" to
                create one.
              </p>
            ) : (
              <div className="space-y-3">
                {sortedBanners.map((b, idx) => {
                  const schedStatus = getScheduleStatus(b);
                  return (
                    <div
                      key={b.id}
                      className="rounded-2xl border border-stone-200 bg-[#f8faf9] p-4 space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="font-mono-nums rounded-lg bg-[#eef6f1] px-2 py-1 text-xs font-bold text-[#14532d]">
                            #{idx + 1}
                          </span>
                          <span className="text-sm font-bold text-stone-900">
                            {b.title || 'Untitled Banner'}
                          </span>
                          <span
                            className={`rounded-md px-2 py-0.5 text-[10px] font-bold uppercase ${
                              schedStatus === 'active'
                                ? 'bg-emerald-100 text-[#14532d]'
                                : schedStatus === 'scheduled'
                                  ? 'bg-blue-100 text-blue-800'
                                  : 'bg-stone-200 text-stone-600'
                            }`}
                          >
                            {schedStatus}
                          </span>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => moveBanner(idx, -1)}
                            className="flex h-8 w-8 items-center justify-center rounded-lg border border-stone-200 bg-white disabled:opacity-40"
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === sortedBanners.length - 1}
                            onClick={() => moveBanner(idx, 1)}
                            className="flex h-8 w-8 items-center justify-center rounded-lg border border-stone-200 bg-white disabled:opacity-40"
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              updateDraft((prev) => ({
                                ...prev,
                                banners: prev.banners.map((x) =>
                                  x.id === b.id
                                    ? { ...x, enabled: !x.enabled }
                                    : x
                                ),
                              }))
                            }
                            className={`min-h-[32px] rounded-lg px-2.5 text-xs font-bold ${
                              b.enabled
                                ? 'bg-[#14532d] text-white'
                                : 'border border-stone-300 bg-white text-stone-600'
                            }`}
                          >
                            {b.enabled ? 'Active' : 'Disabled'}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (b.imageStoragePath) {
                                void deleteHomepageImageFromStorage(
                                  b.imageStoragePath
                                );
                              }
                              updateDraft((prev) => ({
                                ...prev,
                                banners: prev.banners
                                  .filter((x) => x.id !== b.id)
                                  .map((x, i) => ({ ...x, order: i + 1 })),
                              }));
                            }}
                            className="flex h-8 w-8 items-center justify-center rounded-lg border border-red-200 bg-red-50 text-red-700"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
                        <div className="md:col-span-4 space-y-2">
                          <div className="aspect-[16/10] w-full overflow-hidden rounded-xl border border-stone-200 bg-white">
                            {b.imageUrl ? (
                              <img
                                src={b.imageUrl}
                                alt={b.title}
                                className="h-full w-full object-cover"
                              />
                            ) : null}
                          </div>
                          <label className="inline-flex min-h-[36px] w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-[#14532d] px-3 text-xs font-bold text-white hover:bg-[#0f4022]">
                            <ImagePlus className="h-3.5 w-3.5" />
                            <span>
                              {uploadingAssetKey === b.id
                                ? 'Uploading...'
                                : 'Upload Banner Image'}
                            </span>
                            <input
                              type="file"
                              accept="image/jpeg,image/png,image/webp,image/gif"
                              className="hidden"
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                e.target.value = '';
                                if (!f) return;
                                void handleImageUpload(
                                  f,
                                  b.id,
                                  b.imageStoragePath,
                                  (url, storagePath) =>
                                    updateDraft((prev) => ({
                                      ...prev,
                                      banners: prev.banners.map((x) =>
                                        x.id === b.id
                                          ? {
                                              ...x,
                                              imageUrl: url,
                                              imageStoragePath: storagePath,
                                            }
                                          : x
                                      ),
                                    }))
                                );
                              }}
                            />
                          </label>
                        </div>

                        <div className="md:col-span-8 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                          <input
                            type="text"
                            value={b.title}
                            onChange={(e) =>
                              updateDraft((prev) => ({
                                ...prev,
                                banners: prev.banners.map((x) =>
                                  x.id === b.id
                                    ? { ...x, title: e.target.value }
                                    : x
                                ),
                              }))
                            }
                            placeholder="Banner title (EN)"
                            className="min-h-[36px] rounded-xl border border-stone-300 bg-white px-3 text-xs"
                          />
                          <input
                            type="text"
                            value={b.titleBn || ''}
                            onChange={(e) =>
                              updateDraft((prev) => ({
                                ...prev,
                                banners: prev.banners.map((x) =>
                                  x.id === b.id
                                    ? { ...x, titleBn: e.target.value }
                                    : x
                                ),
                              }))
                            }
                            placeholder="Banner title (বাংলা)"
                            className="min-h-[36px] rounded-xl border border-stone-300 bg-white px-3 text-xs"
                          />
                          <input
                            type="text"
                            value={b.subtitle || ''}
                            onChange={(e) =>
                              updateDraft((prev) => ({
                                ...prev,
                                banners: prev.banners.map((x) =>
                                  x.id === b.id
                                    ? { ...x, subtitle: e.target.value }
                                    : x
                                ),
                              }))
                            }
                            placeholder="Subtitle (EN)"
                            className="min-h-[36px] rounded-xl border border-stone-300 bg-white px-3 text-xs sm:col-span-2"
                          />
                          <input
                            type="text"
                            value={b.badge || ''}
                            onChange={(e) =>
                              updateDraft((prev) => ({
                                ...prev,
                                banners: prev.banners.map((x) =>
                                  x.id === b.id
                                    ? { ...x, badge: e.target.value }
                                    : x
                                ),
                              }))
                            }
                            placeholder="Badge (e.g., WEEKEND DEAL)"
                            className="min-h-[36px] rounded-xl border border-stone-300 bg-white px-3 text-xs"
                          />
                          <div className="flex gap-1.5">
                            <input
                              type="text"
                              value={b.ctaLabel || ''}
                              onChange={(e) =>
                                updateDraft((prev) => ({
                                  ...prev,
                                  banners: prev.banners.map((x) =>
                                    x.id === b.id
                                      ? { ...x, ctaLabel: e.target.value }
                                      : x
                                  ),
                                }))
                              }
                              placeholder="CTA text"
                              className="min-h-[36px] flex-1 rounded-xl border border-stone-300 bg-white px-3 text-xs"
                            />
                            <select
                              value={b.ctaTarget || 'shops'}
                              onChange={(e) =>
                                updateDraft((prev) => ({
                                  ...prev,
                                  banners: prev.banners.map((x) =>
                                    x.id === b.id
                                      ? {
                                          ...x,
                                          ctaTarget: e.target
                                            .value as HomepageCtaTarget,
                                        }
                                      : x
                                  ),
                                }))
                              }
                              className="min-h-[36px] rounded-xl border border-stone-300 bg-white px-2 text-xs"
                            >
                              {CTA_TARGETS.map(([val, lbl]) => (
                                <option key={val} value={val}>
                                  {lbl}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="mb-0.5 block text-[10px] font-semibold text-stone-500">
                              Start Schedule (optional)
                            </label>
                            <input
                              type="datetime-local"
                              value={toDatetimeLocalValue(b.startsAt)}
                              onChange={(e) =>
                                updateDraft((prev) => ({
                                  ...prev,
                                  banners: prev.banners.map((x) =>
                                    x.id === b.id
                                      ? {
                                          ...x,
                                          startsAt: fromDatetimeLocalValue(
                                            e.target.value
                                          ),
                                        }
                                      : x
                                  ),
                                }))
                              }
                              className="min-h-[34px] w-full rounded-xl border border-stone-300 bg-white px-2.5 text-xs"
                            />
                          </div>
                          <div>
                            <label className="mb-0.5 block text-[10px] font-semibold text-stone-500">
                              End Schedule (optional)
                            </label>
                            <input
                              type="datetime-local"
                              value={toDatetimeLocalValue(b.endsAt)}
                              onChange={(e) =>
                                updateDraft((prev) => ({
                                  ...prev,
                                  banners: prev.banners.map((x) =>
                                    x.id === b.id
                                      ? {
                                          ...x,
                                          endsAt: fromDatetimeLocalValue(
                                            e.target.value
                                          ),
                                        }
                                      : x
                                  ),
                                }))
                              }
                              className="min-h-[34px] w-full rounded-xl border border-stone-300 bg-white px-2.5 text-xs"
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* SUBTAB 3: PROMOTIONAL ANNOUNCEMENTS & SCHEDULER */}
      {subTab === 'announcements' && (
        <section className="rounded-3xl border border-stone-200 bg-white p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-base font-bold text-stone-900">
                Promotional Announcements ({draft.announcements.length})
              </h3>
              <p className="text-xs text-stone-500">
                Schedule village delivery notices, festival offers, or flash
                announcements to show automatically within your chosen dates.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                const ann: HomepageAnnouncement = {
                  id: `ann-${Date.now().toString(36)}`,
                  title: 'Free Village Delivery Today',
                  message:
                    'Order groceries & fresh vegetables before 7 PM for same-hour delivery.',
                  badge: 'NOTICE',
                  tone: 'green',
                  enabled: true,
                  ctaTarget: 'shops',
                };
                updateDraft((prev) => ({
                  ...prev,
                  announcements: [ann, ...prev.announcements],
                }));
              }}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#14532d] px-3.5 text-xs font-bold text-white hover:bg-[#0f4022]"
            >
              <Plus className="h-4 w-4" />
              <span>Add Announcement</span>
            </button>
          </div>

          {draft.announcements.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-stone-200 p-6 text-center text-xs text-stone-500">
              No announcements configured. Click "Add Announcement" to schedule
              a notice on the homepage.
            </div>
          ) : (
            <div className="space-y-3">
              {draft.announcements.map((ann) => {
                const status = getScheduleStatus(ann);
                return (
                  <div
                    key={ann.id}
                    className="rounded-2xl border border-stone-200 bg-[#f8faf9] p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <CalendarClock className="h-4 w-4 text-[#14532d]" />
                        <span className="text-sm font-bold text-stone-900">
                          {ann.title || 'Announcement'}
                        </span>
                        <span
                          className={`rounded-md px-2 py-0.5 text-[10px] font-bold uppercase ${
                            status === 'active'
                              ? 'bg-emerald-100 text-[#14532d]'
                              : status === 'scheduled'
                                ? 'bg-blue-100 text-blue-800'
                                : status === 'expired'
                                  ? 'bg-amber-100 text-amber-800'
                                  : 'bg-stone-200 text-stone-600'
                          }`}
                        >
                          {status}
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        <select
                          value={ann.tone}
                          onChange={(e) =>
                            updateDraft((prev) => ({
                              ...prev,
                              announcements: prev.announcements.map((x) =>
                                x.id === ann.id
                                  ? {
                                      ...x,
                                      tone: e.target
                                        .value as HomepageAnnouncement['tone'],
                                    }
                                  : x
                              ),
                            }))
                          }
                          className="min-h-[32px] rounded-lg border border-stone-300 bg-white px-2 text-xs font-semibold"
                        >
                          <option value="green">Green Theme</option>
                          <option value="emerald">Emerald Theme</option>
                          <option value="amber">Amber Highlight</option>
                        </select>
                        <button
                          type="button"
                          onClick={() =>
                            updateDraft((prev) => ({
                              ...prev,
                              announcements: prev.announcements.map((x) =>
                                x.id === ann.id
                                  ? { ...x, enabled: !x.enabled }
                                  : x
                              ),
                            }))
                          }
                          className={`min-h-[32px] rounded-lg px-2.5 text-xs font-bold ${
                            ann.enabled
                              ? 'bg-[#14532d] text-white'
                              : 'border border-stone-300 bg-white text-stone-600'
                          }`}
                        >
                          {ann.enabled ? 'Enabled' : 'Disabled'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            updateDraft((prev) => ({
                              ...prev,
                              announcements: prev.announcements.filter(
                                (x) => x.id !== ann.id
                              ),
                            }))
                          }
                          className="flex h-8 w-8 items-center justify-center rounded-lg border border-red-200 bg-red-50 text-red-700"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      <input
                        type="text"
                        value={ann.title}
                        onChange={(e) =>
                          updateDraft((prev) => ({
                            ...prev,
                            announcements: prev.announcements.map((x) =>
                              x.id === ann.id
                                ? { ...x, title: e.target.value }
                                : x
                            ),
                          }))
                        }
                        placeholder="Announcement title (EN)"
                        className="min-h-[36px] rounded-xl border border-stone-300 bg-white px-3 text-xs"
                      />
                      <input
                        type="text"
                        value={ann.titleBn || ''}
                        onChange={(e) =>
                          updateDraft((prev) => ({
                            ...prev,
                            announcements: prev.announcements.map((x) =>
                              x.id === ann.id
                                ? { ...x, titleBn: e.target.value }
                                : x
                            ),
                          }))
                        }
                        placeholder="Announcement title (বাংলা)"
                        className="min-h-[36px] rounded-xl border border-stone-300 bg-white px-3 text-xs"
                      />
                      <textarea
                        rows={2}
                        value={ann.message}
                        onChange={(e) =>
                          updateDraft((prev) => ({
                            ...prev,
                            announcements: prev.announcements.map((x) =>
                              x.id === ann.id
                                ? { ...x, message: e.target.value }
                                : x
                            ),
                          }))
                        }
                        placeholder="Announcement message (EN)"
                        className="rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs"
                      />
                      <textarea
                        rows={2}
                        value={ann.messageBn || ''}
                        onChange={(e) =>
                          updateDraft((prev) => ({
                            ...prev,
                            announcements: prev.announcements.map((x) =>
                              x.id === ann.id
                                ? { ...x, messageBn: e.target.value }
                                : x
                            ),
                          }))
                        }
                        placeholder="Announcement message (বাংলা)"
                        className="rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs"
                      />
                      <input
                        type="text"
                        value={ann.badge || ''}
                        onChange={(e) =>
                          updateDraft((prev) => ({
                            ...prev,
                            announcements: prev.announcements.map((x) =>
                              x.id === ann.id
                                ? { ...x, badge: e.target.value }
                                : x
                            ),
                          }))
                        }
                        placeholder="Badge (e.g., OFFER / ALERT)"
                        className="min-h-[36px] rounded-xl border border-stone-300 bg-white px-3 text-xs"
                      />
                      <div className="flex gap-1.5">
                        <input
                          type="text"
                          value={ann.ctaLabel || ''}
                          onChange={(e) =>
                            updateDraft((prev) => ({
                              ...prev,
                              announcements: prev.announcements.map((x) =>
                                x.id === ann.id
                                  ? { ...x, ctaLabel: e.target.value }
                                  : x
                              ),
                            }))
                          }
                          placeholder="Optional CTA button"
                          className="min-h-[36px] flex-1 rounded-xl border border-stone-300 bg-white px-3 text-xs"
                        />
                        <select
                          value={ann.ctaTarget || 'shops'}
                          onChange={(e) =>
                            updateDraft((prev) => ({
                              ...prev,
                              announcements: prev.announcements.map((x) =>
                                x.id === ann.id
                                  ? {
                                      ...x,
                                      ctaTarget: e.target
                                        .value as HomepageCtaTarget,
                                    }
                                  : x
                              ),
                            }))
                          }
                          className="min-h-[36px] rounded-xl border border-stone-300 bg-white px-2 text-xs"
                        >
                          {CTA_TARGETS.map(([val, lbl]) => (
                            <option key={val} value={val}>
                              {lbl}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="mb-0.5 block text-[10px] font-semibold text-stone-500">
                          Start Date/Time (optional)
                        </label>
                        <input
                          type="datetime-local"
                          value={toDatetimeLocalValue(ann.startsAt)}
                          onChange={(e) =>
                            updateDraft((prev) => ({
                              ...prev,
                              announcements: prev.announcements.map((x) =>
                                x.id === ann.id
                                  ? {
                                      ...x,
                                      startsAt: fromDatetimeLocalValue(
                                        e.target.value
                                      ),
                                    }
                                  : x
                              ),
                            }))
                          }
                          className="min-h-[34px] w-full rounded-xl border border-stone-300 bg-white px-2.5 text-xs"
                        />
                      </div>
                      <div>
                        <label className="mb-0.5 block text-[10px] font-semibold text-stone-500">
                          End Date/Time (optional)
                        </label>
                        <input
                          type="datetime-local"
                          value={toDatetimeLocalValue(ann.endsAt)}
                          onChange={(e) =>
                            updateDraft((prev) => ({
                              ...prev,
                              announcements: prev.announcements.map((x) =>
                                x.id === ann.id
                                  ? {
                                      ...x,
                                      endsAt: fromDatetimeLocalValue(
                                        e.target.value
                                      ),
                                    }
                                  : x
                              ),
                            }))
                          }
                          className="min-h-[34px] w-full rounded-xl border border-stone-300 bg-white px-2.5 text-xs"
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* SUBTAB 4: FEATURED SHOPS, HOMEPAGE SHOP VISIBILITY & POPULAR CATEGORIES */}
      {subTab === 'shops_cats' && (
        <div className="space-y-5">
          {/* Featured Local Shops Priority */}
          <section className="rounded-3xl border border-stone-200 bg-white p-4 sm:p-5 space-y-3">
            <h3 className="font-display text-base font-bold text-stone-900">
              Featured Local Shops on Homepage ({draft.featuredShopIds.length}{' '}
              curated)
            </h3>
            <p className="text-xs text-stone-500">
              Select which shops appear in Featured Local Shops and control their
              exact order. If none are selected here, shops marked Featured or
              currently open are shown automatically.
            </p>

            {draft.featuredShopIds.length > 0 && (
              <div className="space-y-1.5 rounded-2xl border border-[#14532d]/20 bg-[#eef6f1]/60 p-3">
                <p className="text-[11px] font-bold text-[#14532d]">
                  Curated Featured Priority Order:
                </p>
                {draft.featuredShopIds.map((id, idx) => {
                  const sh = shops.find((s) => s.id === id);
                  if (!sh) return null;
                  return (
                    <div
                      key={id}
                      className="flex items-center justify-between gap-2 rounded-xl bg-white px-3 py-2 text-xs"
                    >
                      <span className="font-bold text-stone-800">
                        #{idx + 1} · {sh.name} ({sh.distanceMeters}m)
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() =>
                            updateDraft((prev) => ({
                              ...prev,
                              featuredShopIds: moveArrayItem(
                                prev.featuredShopIds,
                                idx,
                                -1
                              ),
                            }))
                          }
                          className="rounded border border-stone-200 p-1 disabled:opacity-40"
                        >
                          <ArrowUp className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === draft.featuredShopIds.length - 1}
                          onClick={() =>
                            updateDraft((prev) => ({
                              ...prev,
                              featuredShopIds: moveArrayItem(
                                prev.featuredShopIds,
                                idx,
                                1
                              ),
                            }))
                          }
                          className="rounded border border-stone-200 p-1 disabled:opacity-40"
                        >
                          <ArrowDown className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            updateDraft((prev) => ({
                              ...prev,
                              featuredShopIds: prev.featuredShopIds.filter(
                                (x) => x !== id
                              ),
                            }))
                          }
                          className="rounded bg-red-50 px-2 py-1 font-semibold text-red-700"
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {shops.map((sh) => {
                const isCuratedFeatured = draft.featuredShopIds.includes(sh.id);
                const isHidden = draft.hiddenShopIds.includes(sh.id);
                const isPinned = draft.pinnedShopIds.includes(sh.id);
                const isVisibleInCurated = draft.visibleShopIds.includes(sh.id);

                return (
                  <div
                    key={sh.id}
                    className="flex flex-col justify-between gap-2 rounded-2xl border border-stone-200 bg-[#f8faf9] p-3"
                  >
                    <div>
                      <p className="text-sm font-bold text-stone-900">
                        {sh.name}
                      </p>
                      <p className="text-[11px] text-stone-500">
                        {sh.category} · {sh.distanceMeters}m
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          updateDraft((prev) => ({
                            ...prev,
                            featuredShopIds: toggleArrayItem(
                              prev.featuredShopIds,
                              sh.id
                            ),
                          }))
                        }
                        className={`rounded-lg px-2.5 py-1 text-[11px] font-bold ${
                          isCuratedFeatured
                            ? 'bg-[#14532d] text-white'
                            : 'border border-stone-300 bg-white text-stone-700'
                        }`}
                      >
                        {isCuratedFeatured ? '✓ Featured' : '+ Feature'}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          updateDraft((prev) => ({
                            ...prev,
                            pinnedShopIds: toggleArrayItem(
                              prev.pinnedShopIds,
                              sh.id
                            ),
                          }))
                        }
                        className={`rounded-lg px-2.5 py-1 text-[11px] font-bold ${
                          isPinned
                            ? 'bg-emerald-700 text-white'
                            : 'border border-stone-300 bg-white text-stone-700'
                        }`}
                      >
                        {isPinned ? 'Pinned Top' : 'Pin Top'}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          updateDraft((prev) => ({
                            ...prev,
                            hiddenShopIds: toggleArrayItem(
                              prev.hiddenShopIds,
                              sh.id
                            ),
                          }))
                        }
                        className={`rounded-lg px-2.5 py-1 text-[11px] font-bold ${
                          isHidden
                            ? 'bg-red-600 text-white'
                            : 'border border-stone-300 bg-white text-stone-700'
                        }`}
                      >
                        {isHidden ? 'Hidden on Home' : 'Hide on Home'}
                      </button>
                      {draft.shopVisibilityMode === 'curated' && (
                        <button
                          type="button"
                          onClick={() =>
                            updateDraft((prev) => ({
                              ...prev,
                              visibleShopIds: toggleArrayItem(
                                prev.visibleShopIds,
                                sh.id
                              ),
                            }))
                          }
                          className={`rounded-lg px-2.5 py-1 text-[11px] font-bold ${
                            isVisibleInCurated
                              ? 'bg-[#14532d] text-white'
                              : 'border border-stone-300 bg-white text-stone-700'
                          }`}
                        >
                          {isVisibleInCurated
                            ? '✓ Allowed in Curated'
                            : 'Allow in Curated'}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Shop Visibility Mode */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-stone-200 bg-[#f6f8f7] p-3.5">
              <div>
                <p className="text-xs font-bold text-stone-900">
                  Homepage Shop Selection Mode
                </p>
                <p className="text-[11px] text-stone-500">
                  Choose whether the homepage displays all approved nearby shops
                  or only the shops you explicitly allow above.
                </p>
              </div>
              <select
                value={draft.shopVisibilityMode}
                onChange={(e) =>
                  updateDraft((prev) => ({
                    ...prev,
                    shopVisibilityMode: e.target.value as 'all' | 'curated',
                  }))
                }
                className="min-h-[38px] rounded-xl border border-stone-300 bg-white px-3 text-xs font-bold text-[#14532d]"
              >
                <option value="all">Show All Approved Shops (minus hidden)</option>
                <option value="curated">
                  Show Only Selected Curated Shops
                </option>
              </select>
            </div>
          </section>

          {/* Popular Categories Order & Visibility */}
          <section className="rounded-3xl border border-stone-200 bg-white p-4 sm:p-5 space-y-3">
            <h3 className="font-display text-base font-bold text-stone-900">
              Popular Categories on Homepage
            </h3>
            <div className="space-y-2">
              {sortedCategories.map((cat, idx) => (
                <div
                  key={cat.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-stone-200 bg-[#f8faf9] p-3"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-mono-nums rounded-lg bg-[#eef6f1] px-2 py-1 text-xs font-bold text-[#14532d]">
                      #{idx + 1}
                    </span>
                    <span className="text-sm font-bold text-stone-900">
                      {cat.categoryKey}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={cat.label || ''}
                      onChange={(e) =>
                        updateDraft((prev) => ({
                          ...prev,
                          popularCategories: sortedCategories.map((c) =>
                            c.id === cat.id
                              ? { ...c, label: e.target.value }
                              : c
                          ),
                        }))
                      }
                      placeholder="Custom EN label"
                      className="min-h-[32px] w-32 rounded-lg border border-stone-300 bg-white px-2 text-xs"
                    />
                    <input
                      type="text"
                      value={cat.labelBn || ''}
                      onChange={(e) =>
                        updateDraft((prev) => ({
                          ...prev,
                          popularCategories: sortedCategories.map((c) =>
                            c.id === cat.id
                              ? { ...c, labelBn: e.target.value }
                              : c
                          ),
                        }))
                      }
                      placeholder="বাংলা লেবেল"
                      className="min-h-[32px] w-32 rounded-lg border border-stone-300 bg-white px-2 text-xs"
                    />
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveCategory(idx, -1)}
                      className="rounded border border-stone-200 bg-white p-1.5 disabled:opacity-40"
                    >
                      <ArrowUp className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === sortedCategories.length - 1}
                      onClick={() => moveCategory(idx, 1)}
                      className="rounded border border-stone-200 bg-white p-1.5 disabled:opacity-40"
                    >
                      <ArrowDown className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateDraft((prev) => ({
                          ...prev,
                          popularCategories: sortedCategories.map((c) =>
                            c.id === cat.id ? { ...c, enabled: !c.enabled } : c
                          ),
                        }))
                      }
                      className={`min-h-[32px] rounded-lg px-2.5 text-xs font-bold ${
                        cat.enabled
                          ? 'bg-[#14532d] text-white'
                          : 'border border-stone-300 bg-white text-stone-500'
                      }`}
                    >
                      {cat.enabled ? 'Visible' : 'Hidden'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* SUBTAB 5: FEATURED PRODUCTS & HOMEPAGE OFFERS */}
      {subTab === 'products_offers' && (
        <div className="space-y-5">
          {/* Offer Promotional Strip Copy */}
          <section className="rounded-3xl border border-stone-200 bg-white p-4 sm:p-5 space-y-3">
            <div className="flex items-center gap-2">
              <Tag className="h-4 w-4 text-[#14532d]" />
              <h3 className="font-display text-base font-bold text-stone-900">
                Homepage Promotional Offer Strip
              </h3>
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <input
                type="text"
                value={draft.offerBannerText || ''}
                onChange={(e) =>
                  updateDraft((prev) => ({
                    ...prev,
                    offerBannerText: e.target.value,
                  }))
                }
                placeholder="Offer highlight copy (EN, e.g., Up to 20% off fresh village staples today!)"
                className="min-h-[40px] rounded-xl border border-stone-300 px-3 text-xs"
              />
              <input
                type="text"
                value={draft.offerBannerTextBn || ''}
                onChange={(e) =>
                  updateDraft((prev) => ({
                    ...prev,
                    offerBannerTextBn: e.target.value,
                  }))
                }
                placeholder="অফার বার্তা (বাংলা, ঐচ্ছিক)"
                className="min-h-[40px] rounded-xl border border-stone-300 px-3 text-xs"
              />
            </div>
          </section>

          {/* Product Selector for Recommended & Offer Sections */}
          <section className="rounded-3xl border border-stone-200 bg-white p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-base font-bold text-stone-900">
                  Curate Featured Products & Special Offers
                </h3>
                <p className="text-xs text-stone-500">
                  Selected: {draft.featuredProductKeys.length} Featured ·{' '}
                  {draft.offerProductKeys.length} Offer items (leave empty to
                  use automatic popular/offer product flags).
                </p>
              </div>
              <input
                type="search"
                value={productPickerQuery}
                onChange={(e) => setProductPickerQuery(e.target.value)}
                placeholder="Filter products or shop..."
                className="min-h-[38px] w-full sm:w-64 rounded-xl border border-stone-300 px-3 text-xs"
              />
            </div>

            <div className="max-h-96 space-y-2 overflow-y-auto pr-1">
              {searchableProducts.slice(0, 80).map((prod) => {
                const key = `${prod.shopId || ''}::${prod.id}`;
                const parent = shops.find((s) => s.id === prod.shopId);
                const isFeat = draft.featuredProductKeys.includes(key);
                const isOffer = draft.offerProductKeys.includes(key);

                return (
                  <div
                    key={key}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-stone-200 bg-[#f8faf9] p-3"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold text-stone-900 truncate">
                        {prod.name}{' '}
                        <span className="font-mono-nums text-[#14532d]">
                          ₹{prod.price}
                        </span>
                      </p>
                      <p className="text-[11px] text-stone-500 truncate">
                        {parent?.name || prod.shopId} · {prod.unit}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          updateDraft((prev) => ({
                            ...prev,
                            featuredProductKeys: toggleArrayItem(
                              prev.featuredProductKeys,
                              key
                            ),
                          }))
                        }
                        className={`rounded-lg px-2.5 py-1 text-[11px] font-bold ${
                          isFeat
                            ? 'bg-[#14532d] text-white'
                            : 'border border-stone-300 bg-white text-stone-700'
                        }`}
                      >
                        {isFeat ? '✓ Recommended' : '+ Recommend'}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          updateDraft((prev) => ({
                            ...prev,
                            offerProductKeys: toggleArrayItem(
                              prev.offerProductKeys,
                              key
                            ),
                          }))
                        }
                        className={`rounded-lg px-2.5 py-1 text-[11px] font-bold ${
                          isOffer
                            ? 'bg-emerald-700 text-white'
                            : 'border border-stone-300 bg-white text-stone-700'
                        }`}
                      >
                        {isOffer ? '✓ Homepage Offer' : '+ Offer'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {/* SUBTAB 6: INDIVIDUAL FEATURE TOGGLES & FUTURE FEATURE FLAGS */}
      {subTab === 'features' && (
        <div className="space-y-5">
          <section className="rounded-3xl border border-stone-200 bg-white p-4 sm:p-5 space-y-3">
            <h3 className="font-display text-base font-bold text-stone-900">
              Enable / Disable Individual Homepage Features
            </h3>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {BUILTIN_FEATURE_LABELS.map(([key, label]) => {
                const enabled = draft.features[key];
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() =>
                      updateDraft((prev) => ({
                        ...prev,
                        features: {
                          ...prev.features,
                          [key]: !prev.features[key],
                        },
                        hero:
                          key === 'showHeroShopkeeperCta'
                            ? {
                                ...prev.hero,
                                showShopkeeperCta: !prev.features[key],
                              }
                            : prev.hero,
                      }))
                    }
                    className={`flex items-center justify-between gap-3 rounded-2xl border p-3.5 text-left transition-colors ${
                      enabled
                        ? 'border-[#14532d]/30 bg-[#eef6f1]/70'
                        : 'border-stone-200 bg-stone-50'
                    }`}
                  >
                    <span className="text-xs font-bold text-stone-900">
                      {label}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold ${
                        enabled
                          ? 'bg-[#14532d] text-white'
                          : 'bg-stone-200 text-stone-600'
                      }`}
                    >
                      {enabled ? (
                        <CheckCircle2 className="h-3 w-3" />
                      ) : null}
                      <span>{enabled ? 'ON' : 'OFF'}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Extensible Future Feature Flags */}
          <section className="rounded-3xl border border-stone-200 bg-white p-4 sm:p-5 space-y-3">
            <h3 className="font-display text-base font-bold text-stone-900">
              Future Feature Flags (Extensible Controls)
            </h3>
            <p className="text-xs text-stone-500">
              Define and toggle custom feature keys stored in Firestore so
              future homepage features can be rolled out or disabled remotely.
            </p>
            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                value={newFeatureKey}
                onChange={(e) => setNewFeatureKey(e.target.value)}
                placeholder="Feature key (e.g., festival_fest_mode)"
                className="min-h-[38px] flex-1 min-w-[200px] rounded-xl border border-stone-300 px-3 text-xs"
              />
              <button
                type="button"
                onClick={() => {
                  const key = newFeatureKey
                    .trim()
                    .toLowerCase()
                    .replace(/[^a-z0-9_-]+/g, '_');
                  if (!key) return;
                  updateDraft((prev) => ({
                    ...prev,
                    features: {
                      ...prev.features,
                      customFeatures: {
                        ...prev.features.customFeatures,
                        [key]: true,
                      },
                    },
                  }));
                  setNewFeatureKey('');
                }}
                className="inline-flex min-h-[38px] items-center gap-1 rounded-xl bg-[#14532d] px-4 text-xs font-bold text-white"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add Feature Flag</span>
              </button>
            </div>

            {Object.keys(draft.features.customFeatures || {}).length > 0 && (
              <div className="flex flex-wrap gap-2 pt-1">
                {Object.entries(draft.features.customFeatures).map(
                  ([key, val]) => (
                    <div
                      key={key}
                      className="inline-flex items-center gap-2 rounded-xl border border-stone-200 bg-[#f8faf9] px-3 py-1.5 text-xs"
                    >
                      <span className="font-mono-nums font-bold text-stone-800">
                        {key}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          updateDraft((prev) => ({
                            ...prev,
                            features: {
                              ...prev.features,
                              customFeatures: {
                                ...prev.features.customFeatures,
                                [key]: !val,
                              },
                            },
                          }))
                        }
                        className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${
                          val
                            ? 'bg-[#14532d] text-white'
                            : 'bg-stone-200 text-stone-600'
                        }`}
                      >
                        {val ? 'ON' : 'OFF'}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          updateDraft((prev) => {
                            const copy = { ...prev.features.customFeatures };
                            delete copy[key];
                            return {
                              ...prev,
                              features: {
                                ...prev.features,
                                customFeatures: copy,
                              },
                            };
                          })
                        }
                        className="text-red-600 hover:text-red-800"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  )
                )}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
