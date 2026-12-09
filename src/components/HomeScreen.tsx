import { ChevronRight, MapPin, Plus, Store } from 'lucide-react';
import { CATEGORIES, MAX_RADIUS_METERS } from '../config/appConfig';
import { getTranslator, translateCategory } from '../i18n/translations';
import { Category, Language, Shop } from '../types/parchi';

interface HomeScreenProps {
  lang: Language;
  shops: Shop[];
  selectedCategory: Category;
  onSelectCategory: (cat: Category) => void;
  onOpenShop: (shopId: string) => void;
  onOpenShopkeeper: (openOnboarding?: boolean) => void;
}

export function HomeScreen({
  lang,
  shops,
  selectedCategory,
  onSelectCategory,
  onOpenShop,
  onOpenShopkeeper,
}: HomeScreenProps) {
  const tr = getTranslator(lang);

  const allNearby = shops
    .filter((s) => Number(s.distanceMeters) <= MAX_RADIUS_METERS)
    .sort((a, b) => a.distanceMeters - b.distanceMeters);

  const filteredNearby = allNearby.filter((shop) =>
    selectedCategory === 'All' ? true : shop.category === selectedCategory
  );

  return (
    <div className="space-y-4">
      {/* Category Filter Tabs */}
      <div
        className="flex items-center gap-2 overflow-x-auto pb-1"
        role="tablist"
        aria-label="Shop categories"
      >
        {CATEGORIES.map((cat) => {
          const active = selectedCategory === cat;
          return (
            <button
              key={cat}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onSelectCategory(cat)}
              className={`min-h-[40px] rounded-xl px-4 py-2 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-[#14221b] text-white'
                  : 'border border-stone-300 bg-white text-stone-800 hover:bg-stone-50'
              }`}
            >
              {translateCategory(lang, cat)}
            </button>
          );
        })}
      </div>

      {/* Section Count */}
      <div className="flex items-center justify-between">
        <p className="text-xs font-semibold text-stone-600 tabular-nums">
          {tr.shopsWithin1km(filteredNearby.length)}
        </p>
      </div>

      {/* Case A: Zero shops added anywhere yet */}
      {shops.length === 0 ? (
        <div className="rounded-2xl border border-stone-200 bg-white p-6 text-center shadow-xs">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#eef6f0] text-[#1b5e3a]">
            <Store className="h-6 w-6" />
          </div>
          <h2 className="text-lg font-bold text-stone-900">{tr.noShopsTitle}</h2>
          <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-stone-600">
            {tr.noShopsGuide}
          </p>
          <button
            type="button"
            onClick={() => onOpenShopkeeper(true)}
            className="mt-5 inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[#1b5e3a] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#14472c] whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            <span>{tr.noShopsCta}</span>
          </button>
        </div>
      ) : allNearby.length === 0 ? (
        /* Case B: Shops exist, but all are > 1000m */
        <div className="rounded-2xl border border-stone-200 bg-white p-6 text-center shadow-xs">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-50 text-amber-700">
            <MapPin className="h-6 w-6" />
          </div>
          <h2 className="text-lg font-bold text-stone-900">
            {tr.noShopsWithin1kmTitle}
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-stone-600">
            {tr.noShopsWithin1kmGuide}
          </p>
          <button
            type="button"
            onClick={() => onOpenShopkeeper(false)}
            className="mt-5 inline-flex min-h-[44px] items-center justify-center rounded-xl bg-[#14221b] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#1d3127] whitespace-nowrap"
          >
            {tr.shopkeeperMode}
          </button>
        </div>
      ) : filteredNearby.length === 0 ? (
        /* Case C: No shops in selected category */
        <div className="rounded-2xl border border-stone-200 bg-white p-6 text-center text-sm text-stone-600">
          {tr.noShopsInCat(translateCategory(lang, selectedCategory))}
        </div>
      ) : (
        /* Shops Grid (1 col mobile, 2 cols tablet/desktop) */
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {filteredNearby.map((shop) => {
            const metaParts = [translateCategory(lang, shop.category)];
            if (shop.landmark) metaParts.push(shop.landmark);
            if (shop.deliveryInfo) metaParts.push(shop.deliveryInfo);

            return (
              <button
                key={shop.id}
                type="button"
                onClick={() => onOpenShop(shop.id)}
                className="group flex w-full items-center justify-between gap-4 rounded-2xl border border-stone-200 bg-white p-4 text-left transition-colors hover:border-[#1b5e3a]/50 hover:bg-[#fafcf9] min-h-[76px]"
              >
                <div className="min-w-0 flex-1">
                  <h3 className="truncate text-base font-bold text-stone-900">
                    {shop.name}
                  </h3>
                  <p className="mt-1 truncate text-xs text-stone-600">
                    {metaParts.join(' · ')}
                  </p>
                  <p className="mt-1.5 text-xs font-medium text-[#1b5e3a] tabular-nums">
                    {tr.productsCount(shop.items.length || shop.itemCount || 0)}
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <span className="font-mono-nums text-sm font-bold text-stone-900">
                    {shop.distanceMeters}m
                  </span>
                  <ChevronRight className="h-4 w-4 text-stone-400 transition-transform group-hover:translate-x-0.5 group-hover:text-[#1b5e3a]" />
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
