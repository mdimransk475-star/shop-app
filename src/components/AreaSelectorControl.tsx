import { useEffect, useMemo, useState } from 'react';
import { Check, ChevronDown, MapPin, Search, X } from 'lucide-react';
import { getTranslator } from '../i18n/translations';
import {
  Language,
  ServiceArea,
  ServiceDistrict,
  UserSelectedLocation,
} from '../types/parchi';

interface AreaSelectorControlProps {
  lang: Language;
  districts: ServiceDistrict[];
  areas: ServiceArea[];
  selectedLocation: UserSelectedLocation;
  onSelectLocation: (next: UserSelectedLocation) => void;
  compact?: boolean;
  /** Controlled open trigger optional for external "Change Area" buttons */
  externalOpen?: boolean;
  onExternalOpenChange?: (open: boolean) => void;
}

export function formatSelectedLocationLabel(
  loc: UserSelectedLocation,
  districts: ServiceDistrict[],
  areas: ServiceArea[],
  lang: Language
): string {
  const distObj = districts.find((d) => d.id === loc.districtId);
  const distName =
    lang === 'bn' && distObj?.nameBn
      ? distObj.nameBn
      : distObj?.name || loc.districtName;

  if (!loc.areaId || loc.areaId === 'all') {
    return distName;
  }

  const areaObj = areas.find((a) => a.id === loc.areaId);
  const areaName =
    lang === 'bn' && areaObj?.nameBn
      ? areaObj.nameBn
      : areaObj?.name || loc.areaName;

  return `${areaName}, ${distName}`;
}

export function AreaSelectorControl({
  lang,
  districts,
  areas,
  selectedLocation,
  onSelectLocation,
  compact = true,
  externalOpen,
  onExternalOpenChange,
}: AreaSelectorControlProps) {
  const tr = getTranslator(lang);
  const [internalOpen, setInternalOpen] = useState(false);
  const isOpen =
    typeof externalOpen === 'boolean' ? externalOpen : internalOpen;

  const setOpen = (next: boolean) => {
    if (onExternalOpenChange) {
      onExternalOpenChange(next);
    } else {
      setInternalOpen(next);
    }
  };

  const enabledDistricts = useMemo(
    () =>
      districts
        .filter((d) => d.enabled)
        .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name)),
    [districts]
  );

  const enabledAreas = useMemo(
    () =>
      areas
        .filter((a) => a.enabled)
        .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name)),
    [areas]
  );

  const [browsingDistrictId, setBrowsingDistrictId] = useState<string>(
    selectedLocation.districtId
  );
  const [search, setSearch] = useState('');

  useEffect(() => {
    if (isOpen) {
      setBrowsingDistrictId(
        enabledDistricts.some((d) => d.id === selectedLocation.districtId)
          ? selectedLocation.districtId
          : enabledDistricts[0]?.id || selectedLocation.districtId
      );
      setSearch('');
    }
  }, [isOpen, selectedLocation.districtId, enabledDistricts]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen]);

  const activeDistrict = useMemo(
    () =>
      enabledDistricts.find((d) => d.id === browsingDistrictId) ||
      enabledDistricts[0] ||
      null,
    [enabledDistricts, browsingDistrictId]
  );

  const q = search.trim().toLowerCase();

  const filteredDistricts = useMemo(() => {
    if (!q) return enabledDistricts;
    return enabledDistricts.filter((d) => {
      const distMatch =
        d.name.toLowerCase().includes(q) ||
        (d.nameBn || '').toLowerCase().includes(q);
      const hasMatchingChild = enabledAreas.some(
        (a) =>
          a.districtId === d.id &&
          (a.name.toLowerCase().includes(q) ||
            (a.nameBn || '').toLowerCase().includes(q) ||
            (a.pincode || '').includes(q))
      );
      return distMatch || hasMatchingChild;
    });
  }, [enabledDistricts, enabledAreas, q]);

  const areasForActiveDistrict = useMemo(() => {
    const targetId = activeDistrict?.id || browsingDistrictId;
    const list = enabledAreas.filter((a) => a.districtId === targetId);
    if (!q) return list;
    const distMatches =
      activeDistrict &&
      (activeDistrict.name.toLowerCase().includes(q) ||
        (activeDistrict.nameBn || '').toLowerCase().includes(q));
    if (distMatches) return list;
    return list.filter(
      (a) =>
        a.name.toLowerCase().includes(q) ||
        (a.nameBn || '').toLowerCase().includes(q) ||
        (a.pincode || '').includes(q)
    );
  }, [enabledAreas, activeDistrict, browsingDistrictId, q]);

  const displayLabel = formatSelectedLocationLabel(
    selectedLocation,
    districts,
    areas,
    lang
  );

  function pickArea(dist: ServiceDistrict, area?: ServiceArea) {
    onSelectLocation({
      districtId: dist.id,
      districtName: dist.name,
      areaId: area ? area.id : 'all',
      areaName: area ? area.name : 'All areas',
    });
    setOpen(false);
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={tr.changeAreaBtn}
        className={`inline-flex items-center gap-1.5 rounded-xl border border-[#14532d]/25 bg-[#eef6f1] text-[#14532d] font-bold transition-colors hover:border-[#14532d]/45 hover:bg-[#e1efe6] focus:outline-none focus:ring-2 focus:ring-[#14532d]/25 whitespace-nowrap ${
          compact ? 'min-h-[34px] px-2.5 py-1 text-xs' : 'min-h-[40px] px-3.5 py-1.5 text-xs sm:text-sm'
        }`}
      >
        <MapPin className="h-3.5 w-3.5 shrink-0 text-[#14532d]" />
        <span className="truncate max-w-[160px] sm:max-w-[250px]">
          {displayLabel}
        </span>
        <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-75" />
      </button>

      {isOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
          onClick={() => setOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="area-selector-title"
        >
          <div
            className="flex max-h-[88vh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border border-stone-200 bg-white shadow-2xl sm:rounded-3xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="flex items-start justify-between gap-3 border-b border-stone-200 px-5 py-4">
              <div>
                <h2
                  id="area-selector-title"
                  className="font-display text-base font-bold text-stone-900 sm:text-lg"
                >
                  {tr.selectAreaModalTitle}
                </h2>
                <p className="mt-0.5 text-xs text-stone-500">
                  {tr.selectAreaModalSub}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label={tr.cancel}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-stone-200 text-stone-600 hover:bg-stone-50"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Search Filter */}
            <div className="border-b border-stone-100 px-5 py-3">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#14532d]/70" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={tr.searchAreaPh}
                  className="min-h-[42px] w-full rounded-xl border border-stone-200 bg-[#f5f8f6] pl-10 pr-9 text-sm text-stone-900 placeholder:text-stone-500 focus:border-[#14532d] focus:bg-white focus:outline-none"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    aria-label={tr.clearSearch}
                    className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg text-stone-500 hover:bg-stone-200/70"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* District & Area Picker Body */}
            <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
              {/* Step 1: Districts */}
              <div>
                <p className="mb-2 text-xs font-bold text-stone-700">
                  {tr.selectDistrictStep}
                </p>
                {filteredDistricts.length === 0 ? (
                  <p className="rounded-xl border border-stone-200 bg-stone-50 px-3 py-3 text-xs text-stone-500">
                    {tr.noAreasMatchSearch}
                  </p>
                ) : (
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {filteredDistricts.map((dist) => {
                      const active = activeDistrict?.id === dist.id;
                      const label =
                        lang === 'bn' && dist.nameBn ? dist.nameBn : dist.name;
                      const count = enabledAreas.filter(
                        (a) => a.districtId === dist.id
                      ).length;
                      return (
                        <button
                          key={dist.id}
                          type="button"
                          onClick={() => setBrowsingDistrictId(dist.id)}
                          className={`flex flex-col items-start rounded-xl border px-3 py-2.5 text-left transition-all ${
                            active
                              ? 'border-[#14532d] bg-[#14532d] text-white shadow-xs'
                              : 'border-stone-200 bg-[#f6f8f7] text-stone-800 hover:border-[#14532d]/45 hover:bg-white'
                          }`}
                        >
                          <span className="truncate w-full text-xs font-bold sm:text-sm">
                            {label}
                          </span>
                          <span
                            className={`mt-0.5 text-[10px] font-medium ${
                              active ? 'text-emerald-100' : 'text-stone-500'
                            }`}
                          >
                            {count} {lang === 'bn' ? 'এলাকা' : 'areas'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Step 2: Villages / Towns / Local Areas in selected district */}
              {activeDistrict && (
                <div>
                  <p className="mb-2 text-xs font-bold text-stone-700">
                    {tr.selectVillageStep}
                  </p>
                  <div className="space-y-1.5">
                    {/* District-wide All Areas Option */}
                    <button
                      type="button"
                      onClick={() => pickArea(activeDistrict)}
                      className={`flex min-h-[42px] w-full items-center justify-between gap-2 rounded-xl border px-3.5 py-2 text-left text-xs font-bold transition-colors sm:text-sm ${
                        selectedLocation.districtId === activeDistrict.id &&
                        selectedLocation.areaId === 'all'
                          ? 'border-[#14532d] bg-[#eef6f1] text-[#14532d]'
                          : 'border-stone-200 bg-white text-stone-800 hover:border-[#14532d]/40 hover:bg-[#f6f8f7]'
                      }`}
                    >
                      <span>
                        {tr.allAreasInDistrict(
                          lang === 'bn' && activeDistrict.nameBn
                            ? activeDistrict.nameBn
                            : activeDistrict.name
                        )}
                      </span>
                      {selectedLocation.districtId === activeDistrict.id &&
                        selectedLocation.areaId === 'all' && (
                          <Check className="h-4 w-4 shrink-0 text-[#14532d]" />
                        )}
                    </button>

                    {/* Individual Villages / Towns */}
                    <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                      {areasForActiveDistrict.map((area) => {
                        const isSelected =
                          selectedLocation.districtId === activeDistrict.id &&
                          selectedLocation.areaId === area.id;
                        const label =
                          lang === 'bn' && area.nameBn ? area.nameBn : area.name;
                        return (
                          <button
                            key={area.id}
                            type="button"
                            onClick={() => pickArea(activeDistrict, area)}
                            className={`flex min-h-[42px] items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs font-semibold transition-colors ${
                              isSelected
                                ? 'border-[#14532d] bg-[#eef6f1] font-bold text-[#14532d]'
                                : 'border-stone-200 bg-white text-stone-800 hover:border-[#14532d]/40 hover:bg-[#f6f8f7]'
                            }`}
                          >
                            <div className="min-w-0">
                              <p className="truncate">{label}</p>
                              {area.pincode && (
                                <p className="font-mono-nums text-[10px] text-stone-400">
                                  PIN {area.pincode}
                                </p>
                              )}
                            </div>
                            {isSelected && (
                              <Check className="h-4 w-4 shrink-0 text-[#14532d]" />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
