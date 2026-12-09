import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, ImageOff, ShoppingBag } from 'lucide-react';
import { ProductImage } from '../types/parchi';

interface ProductImageCarouselProps {
  images: ProductImage[];
  productName: string;
  emptyLabel: string;
  aspectClass?: string;
  showThumbnails?: boolean;
}

export function ProductImageCarousel({
  images,
  productName,
  emptyLabel,
  aspectClass = 'aspect-[4/3]',
  showThumbnails = true,
}: ProductImageCarouselProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [brokenUrls, setBrokenUrls] = useState<Record<string, boolean>>({});
  const touchStartX = useRef<number | null>(null);

  useEffect(() => {
    setActiveIndex(0);
  }, [images.length, productName]);

  const safeIndex =
    images.length > 0 ? Math.min(activeIndex, images.length - 1) : 0;
  const activeImg = images[safeIndex];
  const isBroken = activeImg ? Boolean(brokenUrls[activeImg.url]) : true;

  function goPrev() {
    if (images.length <= 1) return;
    setActiveIndex((prev) => (prev - 1 + images.length) % images.length);
  }

  function goNext() {
    if (images.length <= 1) return;
    setActiveIndex((prev) => (prev + 1) % images.length);
  }

  function handleTouchStart(e: React.TouchEvent) {
    touchStartX.current = e.touches[0]?.clientX ?? null;
  }

  function handleTouchEnd(e: React.TouchEvent) {
    if (touchStartX.current === null || images.length <= 1) return;
    const endX = e.changedTouches[0]?.clientX ?? touchStartX.current;
    const diff = touchStartX.current - endX;
    if (Math.abs(diff) > 36) {
      if (diff > 0) goNext();
      else goPrev();
    }
    touchStartX.current = null;
  }

  return (
    <div className="space-y-3">
      <div
        className={`relative w-full overflow-hidden rounded-2xl border border-stone-200 bg-[#f1f5f2] ${aspectClass}`}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft') goPrev();
          if (e.key === 'ArrowRight') goNext();
        }}
        aria-label={`${productName} image gallery`}
      >
        {activeImg && !isBroken ? (
          <img
            key={activeImg.url}
            src={activeImg.url}
            alt={`${productName} (${safeIndex + 1} of ${images.length})`}
            referrerPolicy="no-referrer"
            onError={() =>
              setBrokenUrls((prev) => ({ ...prev, [activeImg.url]: true }))
            }
            className="h-full w-full object-cover transition-opacity duration-200"
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-2 px-4 text-center text-[#14532d]/60">
            {activeImg && isBroken ? (
              <ImageOff className="h-9 w-9" />
            ) : (
              <ShoppingBag className="h-9 w-9" />
            )}
            <span className="text-xs font-semibold text-stone-600">
              {emptyLabel}
            </span>
          </div>
        )}

        {images.length > 1 && (
          <>
            <button
              type="button"
              onClick={goPrev}
              aria-label="Previous image"
              className="absolute left-2.5 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-stone-200 bg-white/90 text-stone-800 shadow-sm hover:bg-white"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={goNext}
              aria-label="Next image"
              className="absolute right-2.5 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-stone-200 bg-white/90 text-stone-800 shadow-sm hover:bg-white"
            >
              <ChevronRight className="h-5 w-5" />
            </button>

            <div className="absolute bottom-2.5 right-2.5 rounded-md bg-black/65 px-2 py-0.5 text-[11px] font-semibold text-white tabular-nums">
              {safeIndex + 1} / {images.length}
            </div>
          </>
        )}
      </div>

      {showThumbnails && images.length > 1 && (
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {images.map((img, idx) => {
            const active = idx === safeIndex;
            const thumbBroken = Boolean(brokenUrls[img.url]);
            return (
              <button
                key={img.id || `${img.url}-${idx}`}
                type="button"
                onClick={() => setActiveIndex(idx)}
                aria-label={`View photo ${idx + 1}`}
                className={`relative h-16 w-16 shrink-0 overflow-hidden rounded-xl border-2 bg-stone-50 transition-all ${
                  active
                    ? 'border-[#14532d] ring-2 ring-[#14532d]/20'
                    : 'border-stone-200 opacity-75 hover:opacity-100'
                }`}
              >
                {!thumbBroken ? (
                  <img
                    src={img.url}
                    alt={`${productName} thumbnail ${idx + 1}`}
                    referrerPolicy="no-referrer"
                    onError={() =>
                      setBrokenUrls((prev) => ({ ...prev, [img.url]: true }))
                    }
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-stone-400">
                    <ImageOff className="h-4 w-4" />
                  </div>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
