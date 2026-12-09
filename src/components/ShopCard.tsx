import { useEffect, useState } from 'react';
import { ArrowRight, MapPin } from 'lucide-react';
import { getTranslator, translateCategory } from '../i18n/translations';
import { Language, Shop } from '../types/parchi';
import { getShopCoverImage, isShopOpenForOrders } from '../utils/helpers';
import { DefaultShopPlaceholder } from './DefaultShopPlaceholder';

interface ShopCardProps {
  lang: Language;
  shop: Shop;
  onOpenShop: (shopId: string) => void;
}

export function ShopCard({ lang, shop, onOpenShop }: ShopCardProps) {
  const tr = getTranslator(lang);
  const coverUrl = getShopCoverImage(shop);
  const [imgBroken, setImgBroken] = useState(false);

  useEffect(() => {
    setImgBroken(false);
  }, [shop.id, coverUrl]);

  const isOpen = isShopOpenForOrders(shop);
  const count = shop.items.length || shop.itemCount || 0;
  const locationLabel = [shop.areaName, shop.districtName]
    .filter(Boolean)
    .join(', ');
  const subParts = [translateCategory(lang, shop.category)];
  if (locationLabel) subParts.push(locationLabel);
  if (shop.landmark) subParts.push(shop.landmark);

  return (
    <article className="group flex h-full flex-col justify-between overflow-hidden rounded-2xl border border-stone-200/90 bg-white shadow-[0_2px_8px_rgba(17,28,22,0.04)] transition-all duration-200 hover:-translate-y-0.5 hover:border-[#14532d]/40 hover:shadow-[0_10px_24px_rgba(20,83,45,0.09)]">
      <div>
        {/* Storefront Cover Photo */}
        <button
          type="button"
          onClick={() => onOpenShop(shop.id)}
          className="relative block aspect-[16/10] w-full overflow-hidden border-b border-stone-100 bg-[#eef5f0] text-left focus:outline-none"
        >
          {coverUrl && !imgBroken ? (
            <img
              key={`${shop.id}-${coverUrl}`}
              src={coverUrl}
              alt={shop.name}
              loading="lazy"
              referrerPolicy="no-referrer"
              onError={() => setImgBroken(true)}
              className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
            />
          ) : (
            <DefaultShopPlaceholder
              lang={lang}
              shopName={shop.name}
              category={shop.category}
              compact
            />
          )}
        </button>

        {/* Shop Identity & Clean Unboxed Metadata */}
        <div className="p-4 pb-2">
          <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold">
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
            <span aria-hidden="true" className="text-stone-300">
              ·
            </span>
            <span className="font-mono-nums text-stone-700">
              {shop.distanceMeters}m
            </span>
          </div>

          <button
            type="button"
            onClick={() => onOpenShop(shop.id)}
            className="mt-1 block w-full text-left focus:outline-none"
          >
            <h3 className="font-display truncate text-base font-bold text-stone-900 transition-colors group-hover:text-[#14532d] sm:text-lg">
              {shop.name}
            </h3>
          </button>

          <p className="mt-1 flex items-center gap-1 truncate text-xs text-stone-500">
            <MapPin className="h-3.5 w-3.5 shrink-0 text-[#14532d]/65" />
            <span className="truncate">{subParts.join(' · ')}</span>
          </p>

          {(shop.deliveryInfo || shop.description) && (
            <p className="mt-1.5 line-clamp-1 text-xs text-stone-500">
              {shop.deliveryInfo || shop.description}
            </p>
          )}
        </div>
      </div>

      {/* Footer: Item Count + View Shop CTA */}
      <div className="flex items-center justify-between gap-3 border-t border-stone-100 px-4 py-3">
        <span className="font-mono-nums text-xs font-semibold text-stone-600">
          {tr.productsCount(count)}
        </span>
        <button
          type="button"
          onClick={() => onOpenShop(shop.id)}
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#eef6f1] px-4 text-xs font-bold text-[#14532d] transition-colors group-hover:bg-[#14532d] group-hover:text-white whitespace-nowrap shrink-0"
        >
          <span>{tr.viewShopBtn}</span>
          <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
        </button>
      </div>
    </article>
  );
}
