import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  Globe,
  Loader2,
  LocateFixed,
  MapPin,
  Search,
  X,
} from 'lucide-react';
import { getTranslator } from '../i18n/translations';
import {
  Language,
  ServiceArea,
  ServiceDistrict,
  UserSelectedLocation,
} from '../types/parchi';
import {
  GeoCoords,
  matchNearestServiceArea,
  requestBrowserCoordinates,
} from '../utils/locationDetect';

interface AreaSelectorControlProps {
  lang: Language;
  districts: ServiceDistrict[];
  areas: ServiceArea[];
  selectedLocation: UserSelectedLocation;
  onSelectLocation: (next: UserSelectedLocation) => void;
  onCoordsDetected?: (coords: GeoCoords) => void;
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
  if (loc.districtId === 'all') {
    return lang === 'bn' ? 'সব জেলা ও এলাকা' : 'All Locations';
  }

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
  onCoordsDetected,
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
    selectedLocation.districtId === 'all'
      ? enabledDistricts[0]?.id || ''
      : selectedLocation.districtId
  );
  const [selectedBlock, setSelectedBlock] = useState<string>('ALL');
  const [search, setSearch] = useState('');
  const [locating, setLocating] = useState(false);
  const [locHint, setLocHint] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setBrowsingDistrictId(
        enabledDistricts.some((d) => d.id === selectedLocation.districtId)
          ? selectedLocation.districtId
          : enabledDistricts[0]?.id || ''
      );
      setSelectedBlock('ALL');
      setSearch('');
      setLocHint(null);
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
            (a.blockName || '').toLowerCase().includes(q) ||
            (a.pincode || '').includes(q))
      );
      return distMatch || hasMatchingChild;
    });
  }, [enabledDistricts, enabledAreas, q]);

  const blocksForActiveDistrict = useMemo(() => {
    const targetId = activeDistrict?.id || browsingDistrictId;
    const set = new Set<string>();
    for (const a of enabledAreas) {
      if (a.districtId === targetId && a.blockName && a.blockName.trim()) {
        set.add(a.blockName.trim());
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [enabledAreas, activeDistrict, browsingDistrictId]);

  const areasForActiveDistrict = useMemo(() => {
    const targetId = activeDistrict?.id || browsingDistrictId;
    let list = enabledAreas.filter((a) => a.districtId === targetId);
    if (selectedBlock !== 'ALL') {
      list = list.filter((a) => (a.blockName || '').trim() === selectedBlock);
    }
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
        (a.blockName || '').toLowerCase().includes(q) ||
        (a.pincode || '').includes(q)
    );
  }, [enabledAreas, activeDistrict, browsingDistrictId, selectedBlock, q]);

  // Direct cross-district typeahead hits when searching village/PIN directly
  const globalAreaMatches = useMemo(() => {
    if (q.length < 2) return [];
    return enabledAreas
      .filter(
        (a) =>
          a.name.toLowerCase().includes(q) ||
          (a.nameBn || '').toLowerCase().includes(q) ||
          (a.blockName || '').toLowerCase().includes(q) ||
          (a.pincode || '').includes(q)
      )
      .slice(0, 8);
  }, [enabledAreas, q]);

  const displayLabel = formatSelectedLocationLabel(
    selectedLocation,
    districts,
    areas,
    lang
  );

  function pickAllLocations() {
    onSelectLocation({
      districtId: 'all',
      districtName: 'All Districts',
      areaId: 'all',
      areaName: 'All Areas',
    });
    setOpen(false);
  }

  function pickArea(dist: ServiceDistrict, area?: ServiceArea) {
    onSelectLocation({
      districtId: dist.id,
      districtName: dist.name,
      areaId: area ? area.id : 'all',
      areaName: area ? area.name : 'All areas',
    });
    setOpen(false);
  }

  async function handleDetectLocation() {
    setLocating(true);
    setLocHint(null);
    const coords = await requestBrowserCoordinates();
    setLocating(false);
    if (!coords) {
      setLocHint(
        lang === 'bn'
          ? 'লোকেশন অ্যাক্সেস পাওয়া যায়নি — অনুগ্রহ করে তালিকা থেকে জেলা ও গ্রাম বাছাই করুন।'
          : 'GPS unavailable or denied — please choose your District & Village below.'
      );
      return;
    }
    onCoordsDetected?.(coords);
    const matched = matchNearestServiceArea(coords, districts, areas);
    if (matched) {
      onSelectLocation(matched.location);
      setOpen(false);
    } else {
      setLocHint(
        lang === 'bn'
          ? 'আপনার GPS লোকেশন পাওয়া গেছে (দূরত্ব নির্ধারণে ব্যবহৃত হবে)। অনুগ্রহ করে গ্রাম বা "সব জেলা" বেছে নিন।'
          : 'GPS saved for shop distance sorting! Select your village or "All Locations" below.'
      );
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={tr.changeAreaBtn}
        className={`inline-flex items-center gap-1.5 rounded-xl border border-[#14532d]/25 bg-[#eef6f1] text-[#14532d] font-bold transition-colors hover:border-[#14532d]/45 hover:bg-[#e1efe6] focus:outline-none focus:ring-2 focus:ring-[#14532d]/25 whitespace-nowrap ${
          compact
            ? 'min-h-[34px] px-2.5 py-1 text-xs'
            : 'min-h-[40px] px-3.5 py-1.5 text-xs sm:text-sm'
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
            className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border border-stone-200 bg-white shadow-2xl sm:rounded-3xl"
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

            {/* Search Filter & Action Bar */}
            <div className="space-y-2.5 border-b border-stone-100 px-5 py-3">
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

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={locating}
                  onClick={() => void handleDetectLocation()}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-xl border border-[#14532d]/30 bg-[#eef6f1] px-3 text-xs font-bold text-[#14532d] hover:bg-[#e1efe6] disabled:opacity-60"
                >
                  {locating ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <LocateFixed className="h-3.5 w-3.5" />
                  )}
                  <span>
                    {lang === 'bn' ? 'আমার লোকেশন ধরুন' : 'Detect My Location'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={pickAllLocations}
                  className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition-colors ${
                    selectedLocation.districtId === 'all'
                      ? 'border-[#14532d] bg-[#14532d] text-white'
                      : 'border-stone-200 bg-white text-stone-700 hover:bg-stone-50'
                  }`}
                >
                  <Globe className="h-3.5 w-3.5" />
                  <span>
                    {lang === 'bn' ? 'সব জেলা ও গ্রাম দেখুন' : 'All Districts'}
                  </span>
                </button>
              </div>

              {locHint && (
                <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-medium text-amber-900">
                  {locHint}
                </p>
              )}
            </div>

            {/* District -> Block -> Area Picker Body */}
            <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
              {/* Quick Typeahead Results across all West Bengal districts */}
              {globalAreaMatches.length > 0 && (
                <div>
                  <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-[#14532d]">
                    {lang === 'bn' ? 'দ্রুত অনুসন্ধান ফলাফল' : 'Quick Village Matches'}
                  </p>
                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    {globalAreaMatches.map((area) => {
                      const dist = enabledDistricts.find(
                        (d) => d.id === area.districtId
                      );
                      if (!dist) return null;
                      const label =
                        lang === 'bn' && area.nameBn ? area.nameBn : area.name;
                      const distLabel =
                        lang === 'bn' && dist.nameBn ? dist.nameBn : dist.name;
                      return (
                        <button
                          key={`quick-${area.id}`}
                          type="button"
                          onClick={() => pickArea(dist, area)}
                          className="flex items-center justify-between gap-2 rounded-xl border border-[#14532d]/25 bg-[#eef6f1]/60 px-3 py-2 text-left text-xs font-semibold text-stone-900 hover:bg-[#eef6f1]"
                        >
                          <div className="min-w-0">
                            <p className="truncate font-bold">{label}</p>
                            <p className="truncate text-[10px] text-stone-500">
                              {area.blockName ? `${area.blockName} · ` : ''}
                              {distLabel}
                              {area.pincode ? ` · ${area.pincode}` : ''}
                            </p>
                          </div>
                          <MapPin className="h-3.5 w-3.5 shrink-0 text-[#14532d]" />
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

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
                          onClick={() => {
                            setBrowsingDistrictId(dist.id);
                            setSelectedBlock('ALL');
                          }}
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

              {/* Step 2: Optional Block Filter + Villages / Towns / Local Areas */}
              {activeDistrict && (
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-bold text-stone-700">
                      {tr.selectVillageStep}
                    </p>
                    {blocksForActiveDistrict.length > 0 && (
                      <select
                        aria-label={lang === 'bn' ? 'ব্লক বাছাই' : 'Filter by Block'}
                        value={selectedBlock}
                        onChange={(e) => setSelectedBlock(e.target.value)}
                        className="min-h-[32px] rounded-lg border border-stone-300 bg-white px-2 text-[11px] font-semibold text-stone-700 focus:border-[#14532d] focus:outline-none"
                      >
                        <option value="ALL">
                          {lang === 'bn' ? 'সব ব্লক' : 'All Blocks'}
                        </option>
                        {blocksForActiveDistrict.map((blk) => (
                          <option key={blk} value={blk}>
                            {blk}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>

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
                        const metaParts: string[] = [];
                        if (area.blockName) metaParts.push(area.blockName);
                        if (area.areaType) {
                          metaParts.push(
                            area.areaType === 'village'
                              ? lang === 'bn'
                                ? 'গ্রাম'
                                : 'Village'
                              : area.areaType === 'town'
                                ? lang === 'bn'
                                  ? 'শহর'
                                  : 'Town'
                                : lang === 'bn'
                                  ? 'এলাকা'
                                  : 'Area'
                          );
                        }
                        if (area.pincode) metaParts.push(`PIN ${area.pincode}`);

                        return (
                          <button
                            key={area.id}
                            type="button"
                            onClick={() => pickArea(activeDistrict, area)}
                            className={`flex min-h-[44px] items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs font-semibold transition-colors ${
                              isSelected
                                ? 'border-[#14532d] bg-[#eef6f1] font-bold text-[#14532d]'
                                : 'border-stone-200 bg-white text-stone-800 hover:border-[#14532d]/40 hover:bg-[#f6f8f7]'
                            }`}
                          >
                            <div className="min-w-0">
                              <p className="truncate">{label}</p>
                              {metaParts.length > 0 && (
                                <p className="truncate font-mono-nums text-[10px] text-stone-400">
                                  {metaParts.join(' · ')}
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

