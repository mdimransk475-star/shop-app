import { Minus, Plus, Search, ShoppingBag } from 'lucide-react';
import { getTranslator } from '../i18n/translations';
import { Language, Shop } from '../types/parchi';
import { getCartStats } from '../utils/helpers';

interface ShopScreenProps {
  lang: Language;
  shop: Shop;
  cart: Record<string, number>;
  customParchi: string;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onUpdateQty: (itemId: string, delta: number) => void;
  onCustomParchiChange: (val: string) => void;
  onProceedCheckout: () => void;
}

export function ShopScreen({
  lang,
  shop,
  cart,
  customParchi,
  searchQuery,
  onSearchChange,
  onUpdateQty,
  onCustomParchiChange,
  onProceedCheckout,
}: ShopScreenProps) {
  const tr = getTranslator(lang);
  const q = searchQuery.trim().toLowerCase();

  const filteredItems = shop.items.filter(
    (item) =>
      item.name.toLowerCase().includes(q) || item.unit.toLowerCase().includes(q)
  );

  const { count, total } = getCartStats(shop, cart);
  const hasParchi = customParchi.trim().length > 0;
  const showStickyBar = count > 0 || hasParchi;

  return (
    <div className={showStickyBar ? 'pb-24 space-y-4' : 'space-y-4'}>
      {/* Search Box */}
      <div className="relative">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
        <input
          type="search"
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder={tr.searchItemsPh}
          autoComplete="off"
          className="min-h-[44px] w-full rounded-xl border border-stone-300 bg-white pl-10 pr-4 text-sm text-stone-900 placeholder:text-stone-400 focus:border-[#1b5e3a] focus:outline-none"
        />
      </div>

      {/* Product Grid */}
      {filteredItems.length === 0 ? (
        <div className="rounded-2xl border border-stone-200 bg-white p-6 text-center text-sm text-stone-600">
          {tr.emptyItemsNote}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4">
          {filteredItems.map((item) => {
            const qty = cart[item.id] || 0;
            const inStock = item.inStock !== false;
            const imgUrl = (item.imageUrl || '').trim();

            return (
              <div
                key={item.id}
                className="flex flex-col justify-between rounded-2xl border border-stone-200 bg-white p-3"
              >
                <div>
                  {/* Render optional compressed/URL photo ONLY when non-empty; otherwise clean minimal unit/bag block */}
                  {imgUrl ? (
                    <div className="mb-2.5 h-28 w-full overflow-hidden rounded-xl border border-stone-100 bg-stone-50">
                      <img
                        src={imgUrl}
                        alt={item.name}
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        onError={(e) => {
                          (e.currentTarget as HTMLImageElement).style.display =
                            'none';
                        }}
                        className="h-full w-full object-cover"
                      />
                    </div>
                  ) : (
                    <div className="mb-2.5 flex h-16 w-full items-center justify-center gap-2 rounded-xl border border-stone-100 bg-[#f8f7f2] px-2 text-stone-500">
                      <ShoppingBag className="h-4 w-4 shrink-0" />
                      <span className="truncate text-xs font-semibold">
                        {item.unit}
                      </span>
                    </div>
                  )}

                  <p
                    className={`text-[11px] font-semibold ${
                      inStock ? 'text-[#1b5e3a]' : 'text-red-700'
                    }`}
                  >
                    {inStock ? tr.inStock : tr.outOfStock}
                  </p>

                  <h3 className="mt-0.5 line-clamp-2 min-h-[38px] text-sm font-semibold leading-snug text-stone-900">
                    {item.name}
                  </h3>

                  <p className="mt-1 text-xs text-stone-500">{item.unit}</p>
                  <p className="mt-1 font-mono-nums text-base font-bold text-stone-900">
                    ₹{item.price}
                  </p>
                </div>

                <div className="mt-3">
                  {!inStock ? (
                    <button
                      type="button"
                      disabled
                      className="min-h-[40px] w-full cursor-not-allowed rounded-xl border border-stone-200 bg-stone-100 px-3 text-xs font-semibold text-stone-400"
                    >
                      {tr.unavailable}
                    </button>
                  ) : qty === 0 ? (
                    <button
                      type="button"
                      onClick={() => onUpdateQty(item.id, 1)}
                      className="min-h-[40px] w-full rounded-xl bg-[#ffd814] px-3 text-xs font-bold text-stone-900 transition-colors hover:bg-[#f2ca00] active:scale-[0.98]"
                    >
                      {tr.addToCart}
                    </button>
                  ) : (
                    <div className="flex min-h-[40px] items-center justify-between overflow-hidden rounded-xl border border-[#e5c100] bg-[#fffbeb]">
                      <button
                        type="button"
                        aria-label="Decrease quantity"
                        onClick={() => onUpdateQty(item.id, -1)}
                        className="flex h-[40px] w-10 items-center justify-center bg-[#ffd814] text-stone-900 hover:bg-[#f2ca00]"
                      >
                        <Minus className="h-4 w-4" />
                      </button>
                      <span className="font-mono-nums text-sm font-bold text-stone-900">
                        {qty}
                      </span>
                      <button
                        type="button"
                        aria-label="Increase quantity"
                        onClick={() => onUpdateQty(item.id, 1)}
                        className="flex h-[40px] w-10 items-center justify-center bg-[#ffd814] text-stone-900 hover:bg-[#f2ca00]"
                      >
                        <Plus className="h-4 w-4" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Custom Parchi Free-Text Input */}
      <section className="rounded-2xl border border-dashed border-[#d8c88c] bg-[#fffdf4] p-4">
        <h3 className="text-sm font-bold text-stone-900">{tr.parchiTitle}</h3>
        <p className="mt-1 text-xs text-stone-600">{tr.parchiHint}</p>
        <textarea
          value={customParchi}
          onChange={(e) => onCustomParchiChange(e.target.value)}
          placeholder={tr.parchiPh}
          rows={3}
          className="mt-2.5 w-full rounded-xl border border-[#e2d39b] bg-white p-3 text-sm text-stone-900 placeholder:text-stone-400 focus:border-[#1b5e3a] focus:outline-none"
        />
      </section>

      {/* Sticky Bottom Cart Bar */}
      {showStickyBar && (
        <div className="fixed bottom-0 left-0 right-0 z-40 border-t border-stone-200 bg-white/95 backdrop-blur-md">
          <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-4 py-2.5">
            <div className="min-w-0">
              <p className="truncate text-xs text-stone-600 tabular-nums">
                {tr.itemsCount(count)}
                {hasParchi ? ` + ${tr.customParchiTag}` : ''}
              </p>
              <p className="font-mono-nums text-lg font-extrabold text-stone-900">
                {hasParchi && count === 0 ? tr.customParchiTag : `₹${total}`}
              </p>
            </div>
            <button
              type="button"
              onClick={onProceedCheckout}
              className="min-h-[44px] rounded-xl bg-[#1b5e3a] px-6 py-2.5 text-sm font-bold text-white transition-colors hover:bg-[#14472c] whitespace-nowrap shrink-0"
            >
              {tr.proceedCheckout} →
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
