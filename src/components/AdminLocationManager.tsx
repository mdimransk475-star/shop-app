import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  MapPin,
  Plus,
  RefreshCw,
  Trash2,
  XCircle,
} from 'lucide-react';
import { formatFirebaseErrorMessage } from '../firebase';
import {
  deleteDistrictInFirestore,
  deleteServiceAreaInFirestore,
  saveDistrictInFirestore,
  saveServiceAreaInFirestore,
  seedDefaultLocationsInFirestore,
  updateShopByAdminInFirestore,
} from '../services/firestoreService';
import {
  Language,
  ServiceArea,
  ServiceDistrict,
  Shop,
} from '../types/parchi';

interface AdminLocationManagerProps {
  lang: Language;
  districts: ServiceDistrict[];
  areas: ServiceArea[];
  hasRemoteLocations: boolean;
  shops: Shop[];
  onRequestConfirm: (opts: {
    message: string;
    danger?: boolean;
    onConfirm: () => void;
  }) => void;
}

export function AdminLocationManager({
  lang,
  districts,
  areas,
  hasRemoteLocations,
  shops,
  onRequestConfirm,
}: AdminLocationManagerProps) {
  const [banner, setBanner] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);

  // Add District state
  const [distName, setDistName] = useState('');
  const [distNameBn, setDistNameBn] = useState('');
  const [distState, setDistState] = useState('West Bengal');

  // Add Area state
  const [selectedDistId, setSelectedDistId] = useState<string>(
    () => districts[0]?.id || ''
  );
  const [areaName, setAreaName] = useState('');
  const [areaNameBn, setAreaNameBn] = useState('');
  const [areaBlockName, setAreaBlockName] = useState('');
  const [areaType, setAreaType] = useState<'village' | 'town' | 'area'>('village');
  const [areaPincode, setAreaPincode] = useState('');
  const [areaLat, setAreaLat] = useState('');
  const [areaLng, setAreaLng] = useState('');

  // Legacy shop assignment inline state
  const [legacyAssign, setLegacyAssign] = useState<
    Record<string, { districtId: string; areaId: string }>
  >({});

  useEffect(() => {
    if (
      districts.length > 0 &&
      (!selectedDistId || !districts.some((d) => d.id === selectedDistId))
    ) {
      setSelectedDistId(districts[0].id);
    }
  }, [districts, selectedDistId]);

  const sortedDistricts = useMemo(
    () =>
      [...districts].sort(
        (a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name)
      ),
    [districts]
  );

  const selectedDistrict = useMemo(
    () => sortedDistricts.find((d) => d.id === selectedDistId) || null,
    [sortedDistricts, selectedDistId]
  );

  const areasInSelectedDist = useMemo(
    () =>
      areas
        .filter((a) => a.districtId === selectedDistId)
        .sort(
          (a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name)
        ),
    [areas, selectedDistId]
  );

  const unassignedShops = useMemo(
    () => shops.filter((s) => !s.districtId || !s.areaId),
    [shops]
  );

  async function handleSeedDefaults() {
    setBusy(true);
    setBanner(null);
    try {
      await seedDefaultLocationsInFirestore();
      setBanner({
        type: 'success',
        message:
          lang === 'bn'
            ? 'ডিফল্ট জেলা ও এলাকাগুলো Firestore-এ সংরক্ষিত হয়েছে।'
            : 'Default West Bengal districts and local areas saved to Firestore.',
      });
    } catch (err) {
      setBanner({
        type: 'error',
        message: formatFirebaseErrorMessage(err, lang, 'write'),
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleAddDistrict() {
    const clean = distName.trim();
    if (!clean) return;
    setBusy(true);
    setBanner(null);
    try {
      const createdId = await saveDistrictInFirestore({
        id: clean.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
        name: clean,
        nameBn: distNameBn.trim(),
        state: distState.trim() || 'West Bengal',
        enabled: true,
        sortOrder: sortedDistricts.length + 1,
      });
      setDistName('');
      setDistNameBn('');
      setSelectedDistId(createdId);
      setBanner({
        type: 'success',
        message:
          lang === 'bn'
            ? `জেলা "${clean}" যোগ করা হয়েছে।`
            : `District "${clean}" added.`,
      });
    } catch (err) {
      setBanner({
        type: 'error',
        message: formatFirebaseErrorMessage(err, lang, 'write'),
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleDistrict(dist: ServiceDistrict) {
    setBusy(true);
    setBanner(null);
    try {
      await saveDistrictInFirestore({ ...dist, enabled: !dist.enabled });
      setBanner({
        type: 'success',
        message: `${dist.name} is now ${!dist.enabled ? 'Enabled' : 'Disabled'}.`,
      });
    } catch (err) {
      setBanner({
        type: 'error',
        message: formatFirebaseErrorMessage(err, lang, 'write'),
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleAddArea() {
    const clean = areaName.trim();
    if (!clean || !selectedDistrict) return;
    const parsedLat = areaLat.trim() ? Number(areaLat) : undefined;
    const parsedLng = areaLng.trim() ? Number(areaLng) : undefined;
    const hasCoords =
      typeof parsedLat === 'number' &&
      typeof parsedLng === 'number' &&
      Number.isFinite(parsedLat) &&
      Number.isFinite(parsedLng) &&
      parsedLat >= -90 &&
      parsedLat <= 90 &&
      parsedLng >= -180 &&
      parsedLng <= 180;

    setBusy(true);
    setBanner(null);
    try {
      await saveServiceAreaInFirestore({
        id: `${selectedDistrict.id}-${clean.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
        districtId: selectedDistrict.id,
        districtName: selectedDistrict.name,
        blockName: areaBlockName.trim() || undefined,
        areaType,
        name: clean,
        nameBn: areaNameBn.trim(),
        pincode: areaPincode.replace(/\D/g, '').slice(0, 6),
        ...(hasCoords ? { lat: parsedLat, lng: parsedLng } : {}),
        enabled: true,
        sortOrder: areasInSelectedDist.length + 1,
      });
      setAreaName('');
      setAreaNameBn('');
      setAreaBlockName('');
      setAreaPincode('');
      setAreaLat('');
      setAreaLng('');
      setBanner({
        type: 'success',
        message:
          lang === 'bn'
            ? `এলাকা "${clean}" (${selectedDistrict.name}) যোগ করা হয়েছে।`
            : `Added ${areaType} "${clean}" under ${selectedDistrict.name}.`,
      });
    } catch (err) {
      setBanner({
        type: 'error',
        message: formatFirebaseErrorMessage(err, lang, 'write'),
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleArea(area: ServiceArea) {
    setBusy(true);
    setBanner(null);
    try {
      await saveServiceAreaInFirestore({ ...area, enabled: !area.enabled });
      setBanner({
        type: 'success',
        message: `${area.name} is now ${!area.enabled ? 'Enabled' : 'Disabled'}.`,
      });
    } catch (err) {
      setBanner({
        type: 'error',
        message: formatFirebaseErrorMessage(err, lang, 'write'),
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleAssignLegacyShopLocation(shop: Shop) {
    const draft = legacyAssign[shop.id];
    if (!draft?.districtId || !draft?.areaId) return;
    const dist = districts.find((d) => d.id === draft.districtId && d.enabled);
    const area = areas.find(
      (a) =>
        a.id === draft.areaId &&
        a.districtId === draft.districtId &&
        a.enabled
    );
    if (!dist || !area) return;

    setBusy(true);
    setBanner(null);
    try {
      await updateShopByAdminInFirestore(shop.id, {
        districtId: dist.id,
        districtName: dist.name,
        areaId: area.id,
        areaName: area.name,
      });
      setBanner({
        type: 'success',
        message: `Assigned "${shop.name}" to ${area.name}, ${dist.name}.`,
      });
    } catch (err) {
      setBanner({
        type: 'error',
        message: formatFirebaseErrorMessage(err, lang, 'write'),
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      {banner && (
        <div
          className={`rounded-xl border px-3.5 py-2.5 text-xs font-semibold ${
            banner.type === 'success'
              ? 'border-[#14532d]/20 bg-[#eef6f1] text-[#14532d]'
              : 'border-red-200 bg-red-50 text-red-700'
          }`}
        >
          {banner.message}
        </div>
      )}

      {/* Initialize / Restore Default West Bengal Districts */}
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-[#14532d]/20 bg-[#eef6f1]/70 p-4 sm:p-5">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-xs font-bold text-[#14532d]">
            <MapPin className="h-4 w-4" />
            <span>
              {hasRemoteLocations
                ? `${sortedDistricts.length} Districts · ${areas.length} Areas in Firestore`
                : 'Firestore Locations Not Initialized Yet'}
            </span>
          </div>
          <p className="mt-1 text-xs text-stone-600">
            {lang === 'bn'
              ? 'মুর্শিদাবাদ, বীরভূম, পূর্ব বর্ধমান ও নদীয়া সহ স্থানীয় এলাকাগুলো যুক্ত বা সম্পাদনা করুন।'
              : 'Manage active districts and local villages/towns. Adding new districts or villages here makes them available across customer filters and shopkeeper forms immediately.'}
          </p>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleSeedDefaults()}
          className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl bg-[#14532d] px-4 text-xs font-bold text-white hover:bg-[#0f4022] disabled:opacity-60"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          <span>
            {hasRemoteLocations
              ? 'Sync Default Districts'
              : 'Initialize Default Districts & Areas'}
          </span>
        </button>
      </section>

      {/* Legacy Unassigned Shops Migration Helper */}
      {unassignedShops.length > 0 && (
        <section className="rounded-3xl border border-amber-300 bg-amber-50/70 p-4 space-y-3 sm:p-5">
          <div>
            <h3 className="font-display text-base font-bold text-amber-950">
              Shops Missing Location ({unassignedShops.length})
            </h3>
            <p className="mt-0.5 text-xs text-amber-900">
              Legacy shops without District & Area are hidden from customer area filters until assigned here or by their shopkeeper.
            </p>
          </div>
          <div className="space-y-2.5">
            {unassignedShops.map((shop) => {
              const draft = legacyAssign[shop.id] || {
                districtId: '',
                areaId: '',
              };
              const validAreas = areas.filter(
                (a) => a.districtId === draft.districtId && a.enabled
              );
              return (
                <div
                  key={shop.id}
                  className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-amber-200 bg-white p-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-stone-900">
                      {shop.name}
                    </p>
                    <p className="text-xs text-stone-500">
                      {shop.landmark || shop.category}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label={`District for ${shop.name}`}
                      value={draft.districtId}
                      onChange={(e) => {
                        const dId = e.target.value;
                        const firstArea = areas.find(
                          (a) => a.districtId === dId && a.enabled
                        );
                        setLegacyAssign((prev) => ({
                          ...prev,
                          [shop.id]: {
                            districtId: dId,
                            areaId: firstArea?.id || '',
                          },
                        }));
                      }}
                      className="min-h-[38px] rounded-xl border border-stone-300 bg-white px-2.5 text-xs"
                    >
                      <option value="">Select District</option>
                      {sortedDistricts
                        .filter((d) => d.enabled)
                        .map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.name}
                          </option>
                        ))}
                    </select>
                    <select
                      aria-label={`Area for ${shop.name}`}
                      value={draft.areaId}
                      disabled={!draft.districtId}
                      onChange={(e) =>
                        setLegacyAssign((prev) => ({
                          ...prev,
                          [shop.id]: {
                            ...draft,
                            areaId: e.target.value,
                          },
                        }))
                      }
                      className="min-h-[38px] rounded-xl border border-stone-300 bg-white px-2.5 text-xs disabled:bg-stone-50"
                    >
                      <option value="">Select Area</option>
                      {validAreas.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={
                        busy ||
                        !hasRemoteLocations ||
                        !draft.districtId ||
                        !draft.areaId
                      }
                      onClick={() => void handleAssignLegacyShopLocation(shop)}
                      className="min-h-[38px] rounded-xl bg-[#14532d] px-3.5 text-xs font-bold text-white hover:bg-[#0f4022] disabled:opacity-50"
                    >
                      Save Location
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Districts CRUD */}
      <section className="rounded-3xl border border-stone-200/90 bg-white p-4 shadow-[0_2px_10px_rgba(17,28,22,0.04)] space-y-4 sm:p-5">
        <h3 className="font-display text-base font-bold text-stone-900">
          1. Districts
        </h3>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
          <input
            type="text"
            value={distName}
            onChange={(e) => setDistName(e.target.value)}
            placeholder="District Name (e.g., Malda)"
            className="min-h-[40px] rounded-xl border border-stone-300 px-3 text-xs focus:border-[#14532d] focus:outline-none"
          />
          <input
            type="text"
            value={distNameBn}
            onChange={(e) => setDistNameBn(e.target.value)}
            placeholder="Bengali Name (optional)"
            className="min-h-[40px] rounded-xl border border-stone-300 px-3 text-xs focus:border-[#14532d] focus:outline-none"
          />
          <input
            type="text"
            value={distState}
            onChange={(e) => setDistState(e.target.value)}
            placeholder="State (West Bengal)"
            className="min-h-[40px] rounded-xl border border-stone-300 px-3 text-xs focus:border-[#14532d] focus:outline-none"
          />
          <button
            type="button"
            disabled={busy || !distName.trim()}
            onClick={() => void handleAddDistrict()}
            className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-[#14532d] px-4 text-xs font-bold text-white hover:bg-[#0f4022] disabled:opacity-55"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add District</span>
          </button>
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {sortedDistricts.map((dist) => {
            const areaCount = areas.filter(
              (a) => a.districtId === dist.id
            ).length;
            const active = dist.id === selectedDistId;
            return (
              <div
                key={dist.id}
                className={`flex items-center justify-between gap-2 rounded-2xl border p-3 transition-colors ${
                  active
                    ? 'border-[#14532d] bg-[#eef6f1]/60'
                    : 'border-stone-200 bg-[#f6f8f7]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setSelectedDistId(dist.id)}
                  className="min-w-0 flex-1 text-left"
                >
                  <p className="truncate text-sm font-bold text-stone-900">
                    {dist.name}
                    {dist.nameBn ? (
                      <span className="ml-1.5 text-xs font-normal text-stone-500">
                        ({dist.nameBn})
                      </span>
                    ) : null}
                  </p>
                  <p className="text-[11px] text-stone-500">
                    {dist.state || 'West Bengal'} · {areaCount} areas
                  </p>
                </button>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleToggleDistrict(dist)}
                    className={`inline-flex min-h-[32px] items-center gap-1 rounded-lg px-2.5 text-[11px] font-bold ${
                      dist.enabled
                        ? 'bg-[#14532d] text-white'
                        : 'border border-stone-300 bg-white text-stone-600'
                    }`}
                  >
                    {dist.enabled ? (
                      <CheckCircle2 className="h-3 w-3" />
                    ) : (
                      <XCircle className="h-3 w-3" />
                    )}
                    <span>{dist.enabled ? 'Active' : 'Disabled'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      onRequestConfirm({
                        message: `Delete district "${dist.name}" and all ${areaCount} of its local areas?`,
                        danger: true,
                        onConfirm: async () => {
                          try {
                            await deleteDistrictInFirestore(dist.id);
                            setBanner({
                              type: 'success',
                              message: `Deleted district "${dist.name}".`,
                            });
                          } catch (err) {
                            setBanner({
                              type: 'error',
                              message: formatFirebaseErrorMessage(
                                err,
                                lang,
                                'delete'
                              ),
                            });
                          }
                        },
                      })
                    }
                    aria-label={`Delete ${dist.name}`}
                    className="inline-flex min-h-[32px] items-center rounded-lg border border-red-200 bg-red-50 px-2 text-red-700 hover:bg-red-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Villages / Towns / Local Areas CRUD */}
      {selectedDistrict && (
        <section className="rounded-3xl border border-stone-200/90 bg-white p-4 shadow-[0_2px_10px_rgba(17,28,22,0.04)] space-y-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-base font-bold text-stone-900">
              2. Villages & Local Areas in {selectedDistrict.name}
            </h3>
            <select
              aria-label="Filter district"
              value={selectedDistId}
              onChange={(e) => setSelectedDistId(e.target.value)}
              className="min-h-[38px] rounded-xl border border-stone-300 bg-white px-3 text-xs font-semibold text-stone-800"
            >
              {sortedDistricts.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
            <input
              type="text"
              value={areaName}
              onChange={(e) => setAreaName(e.target.value)}
              placeholder={`Village / Town in ${selectedDistrict.name}`}
              className="min-h-[40px] rounded-xl border border-stone-300 px-3 text-xs focus:border-[#14532d] focus:outline-none"
            />
            <input
              type="text"
              value={areaNameBn}
              onChange={(e) => setAreaNameBn(e.target.value)}
              placeholder="Bengali Name (optional)"
              className="min-h-[40px] rounded-xl border border-stone-300 px-3 text-xs focus:border-[#14532d] focus:outline-none"
            />
            <input
              type="text"
              value={areaBlockName}
              onChange={(e) => setAreaBlockName(e.target.value)}
              placeholder="Block Name (e.g., Kandi)"
              className="min-h-[40px] rounded-xl border border-stone-300 px-3 text-xs focus:border-[#14532d] focus:outline-none"
            />
            <select
              aria-label="Area Type"
              value={areaType}
              onChange={(e) =>
                setAreaType(e.target.value as 'village' | 'town' | 'area')
              }
              className="min-h-[40px] rounded-xl border border-stone-300 bg-white px-3 text-xs font-semibold text-stone-800 focus:border-[#14532d] focus:outline-none"
            >
              <option value="village">Village</option>
              <option value="town">Town</option>
              <option value="area">Local Area</option>
            </select>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
            <input
              type="text"
              inputMode="numeric"
              maxLength={6}
              value={areaPincode}
              onChange={(e) =>
                setAreaPincode(e.target.value.replace(/\D/g, '').slice(0, 6))
              }
              placeholder="PIN Code (optional)"
              className="font-mono-nums min-h-[40px] rounded-xl border border-stone-300 px-3 text-xs focus:border-[#14532d] focus:outline-none"
            />
            <input
              type="number"
              step="any"
              value={areaLat}
              onChange={(e) => setAreaLat(e.target.value)}
              placeholder="Lat (opt e.g. 23.95)"
              className="font-mono-nums min-h-[40px] rounded-xl border border-stone-300 px-3 text-xs focus:border-[#14532d] focus:outline-none"
            />
            <input
              type="number"
              step="any"
              value={areaLng}
              onChange={(e) => setAreaLng(e.target.value)}
              placeholder="Lng (opt e.g. 88.03)"
              className="font-mono-nums min-h-[40px] rounded-xl border border-stone-300 px-3 text-xs focus:border-[#14532d] focus:outline-none"
            />
            <button
              type="button"
              disabled={busy || !areaName.trim()}
              onClick={() => void handleAddArea()}
              className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-[#14532d] px-4 text-xs font-bold text-white hover:bg-[#0f4022] disabled:opacity-55"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Area</span>
            </button>
          </div>

          {areasInSelectedDist.length === 0 ? (
            <p className="rounded-xl border border-stone-200 bg-stone-50 p-4 text-center text-xs text-stone-500">
              No areas added under {selectedDistrict.name} yet.
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {areasInSelectedDist.map((area) => (
                <div
                  key={area.id}
                  className="flex items-center justify-between gap-2 rounded-2xl border border-stone-200 bg-[#f6f8f7] p-3"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-bold text-stone-900">
                      {area.name}
                      {area.nameBn ? (
                        <span className="ml-1.5 text-xs font-normal text-stone-500">
                          ({area.nameBn})
                        </span>
                      ) : null}
                    </p>
                    <p className="font-mono-nums text-[11px] text-stone-500">
                      {[
                        area.areaType || 'area',
                        area.blockName ? `Block: ${area.blockName}` : '',
                        area.pincode ? `PIN ${area.pincode}` : '',
                        typeof area.lat === 'number' && typeof area.lng === 'number'
                          ? `${area.lat.toFixed(3)}, ${area.lng.toFixed(3)}`
                          : '',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleToggleArea(area)}
                      className={`min-h-[32px] rounded-lg px-2.5 text-[11px] font-bold ${
                        area.enabled
                          ? 'bg-[#14532d] text-white'
                          : 'border border-stone-300 bg-white text-stone-600'
                      }`}
                    >
                      {area.enabled ? 'Active' : 'Disabled'}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        onRequestConfirm({
                          message: `Delete local area "${area.name}"?`,
                          danger: true,
                          onConfirm: async () => {
                            try {
                              await deleteServiceAreaInFirestore(area.id);
                              setBanner({
                                type: 'success',
                                message: `Deleted area "${area.name}".`,
                              });
                            } catch (err) {
                              setBanner({
                                type: 'error',
                                message: formatFirebaseErrorMessage(
                                  err,
                                  lang,
                                  'delete'
                                ),
                              });
                            }
                          },
                        })
                      }
                      aria-label={`Delete ${area.name}`}
                      className="inline-flex min-h-[32px] items-center rounded-lg border border-red-200 bg-red-50 px-2 text-red-700 hover:bg-red-100"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
