import { useEffect, useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import {
  CalendarClock,
  Car,
  CheckCircle2,
  Clock,
  Loader2,
  MapPin,
  MessageCircle,
  Navigation,
  Phone,
  ShieldAlert,
  User as UserIcon,
  Users,
  XCircle,
} from 'lucide-react';
import {
  DEFAULT_MAP_CENTER,
  DEFAULT_VEHICLE_CATEGORIES,
  STORAGE_KEYS,
} from '../../config/appConfig';
import { formatFirebaseErrorMessage } from '../../firebase';
import { getTranslator, translateRideStatus } from '../../i18n/translations';
import { sendInAppNotificationSafe } from '../../services/marketplaceExtrasService';
import {
  calculateDriverVehicleFare,
  cancelRideBookingInFirestore,
  canCustomerCancelRide,
  createRideBookingInFirestore,
  subscribeCustomerRideBookings,
} from '../../services/transportService';
import {
  DriverVehicle,
  Language,
  RideBooking,
  TransportSettings,
  VehicleCategory,
} from '../../types/parchi';
import { formatOrderDate } from '../../utils/helpers';
import {
  InteractiveRouteMap,
  LocationSelection,
  RouteMetrics,
} from './InteractiveRouteMap';
import { RideTrackingStepper } from './RideTrackingStepper';

interface TransportBookingScreenProps {
  lang: Language;
  currentUser: User | null;
  quotaExceeded: boolean;
  transportSettings: TransportSettings;
  vehicleCategories: VehicleCategory[];
  availableVehicles: DriverVehicle[];
  initialCategoryId?: string | null;
  initialSubTab?: 'book' | 'history';
  onSignInGoogle: () => Promise<void>;
  onOpenProfile?: () => void;
  onOpenDriverPortal: () => void;
  onRequestConfirm: (opts: {
    message: string;
    danger?: boolean;
    onConfirm: () => void;
  }) => void;
}

export function TransportBookingScreen({
  lang,
  currentUser,
  quotaExceeded,
  transportSettings,
  vehicleCategories,
  availableVehicles,
  initialCategoryId,
  initialSubTab = 'book',
  onSignInGoogle,
  onOpenProfile,
  onOpenDriverPortal,
  onRequestConfirm,
}: TransportBookingScreenProps) {
  const tr = getTranslator(lang);
  const enabledCategories = useMemo(
    () =>
      vehicleCategories
        .filter((c) => c.enabled)
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [vehicleCategories]
  );

  const [subTab, setSubTab] = useState<'book' | 'history'>(initialSubTab);
  const [selectedCatId, setSelectedCatId] = useState<string>(
    () =>
      (initialCategoryId &&
        enabledCategories.find((c) => c.id === initialCategoryId)?.id) ||
      enabledCategories[0]?.id ||
      'toto'
  );
  const [preferredVehicleId, setPreferredVehicleId] = useState<string>('');

  const [pickup, setPickup] = useState<LocationSelection | null>(() => {
    const savedLoc = localStorage.getItem(STORAGE_KEYS.VILLAGE_LOCATION) || '';
    return savedLoc
      ? { label: savedLoc, point: DEFAULT_MAP_CENTER }
      : null;
  });
  const [pickupAddress, setPickupAddress] = useState(
    () => localStorage.getItem(STORAGE_KEYS.CUST_LANDMARK) || ''
  );
  const [destination, setDestination] = useState<LocationSelection | null>(null);
  const [destinationAddress, setDestinationAddress] = useState('');
  const [routeMetrics, setRouteMetrics] = useState<RouteMetrics | null>(null);

  const [passengers, setPassengers] = useState(1);
  const [scheduleMode, setScheduleMode] = useState<'now' | 'later'>('now');
  const [scheduledFor, setScheduledFor] = useState('');
  const [customerName, setCustomerName] = useState(
    () =>
      localStorage.getItem(STORAGE_KEYS.CUST_NAME) ||
      currentUser?.displayName ||
      ''
  );
  const [customerPhone, setCustomerPhone] = useState(
    () => localStorage.getItem(STORAGE_KEYS.CUST_PHONE) || ''
  );
  const [notes, setNotes] = useState('');

  const [myRides, setMyRides] = useState<RideBooking[]>([]);
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  useEffect(() => {
    if (
      initialCategoryId &&
      enabledCategories.some((c) => c.id === initialCategoryId)
    ) {
      setSelectedCatId(initialCategoryId);
      setPreferredVehicleId('');
    }
  }, [initialCategoryId, enabledCategories]);

  useEffect(() => {
    if (
      enabledCategories.length > 0 &&
      !enabledCategories.some((c) => c.id === selectedCatId)
    ) {
      setSelectedCatId(enabledCategories[0].id);
    }
  }, [enabledCategories, selectedCatId]);

  useEffect(() => {
    setCustomerName(
      localStorage.getItem(STORAGE_KEYS.CUST_NAME) ||
        currentUser?.displayName ||
        ''
    );
    setCustomerPhone(localStorage.getItem(STORAGE_KEYS.CUST_PHONE) || '');
    setPickupAddress(localStorage.getItem(STORAGE_KEYS.CUST_LANDMARK) || '');

    if (!currentUser) {
      setMyRides([]);
      return;
    }
    setMyRides([]);
    const unsub = subscribeCustomerRideBookings(
      currentUser.uid,
      (list) => setMyRides(list),
      (err) =>
        setBanner({
          type: 'error',
          message: formatFirebaseErrorMessage(err, lang, 'read'),
        })
    );
    return unsub;
  }, [currentUser?.uid, currentUser?.displayName, lang]);

  const activeCategory = useMemo(
    () =>
      enabledCategories.find((c) => c.id === selectedCatId) ||
      enabledCategories[0] ||
      null,
    [enabledCategories, selectedCatId]
  );

  const matchingApprovedVehicles = useMemo(
    () =>
      availableVehicles.filter(
        (v) => v.vehicleType === (activeCategory?.id || selectedCatId)
      ),
    [availableVehicles, activeCategory, selectedCatId]
  );

  const selectedVehicle = useMemo(
    () =>
      matchingApprovedVehicles.find((v) => v.id === preferredVehicleId) || null,
    [matchingApprovedVehicles, preferredVehicleId]
  );

  const effectiveMaxPassengers = useMemo(
    () =>
      Math.max(
        1,
        Math.min(
          activeCategory?.maxPassengers || 8,
          selectedVehicle?.seats || activeCategory?.maxPassengers || 8
        )
      ),
    [activeCategory, selectedVehicle]
  );

  useEffect(() => {
    if (passengers > effectiveMaxPassengers) {
      setPassengers(effectiveMaxPassengers);
    }
  }, [passengers, effectiveMaxPassengers]);

  const fareCalc = useMemo(() => {
    if (!activeCategory || !routeMetrics) return null;
    return calculateDriverVehicleFare(
      routeMetrics.distanceKm,
      activeCategory,
      selectedVehicle
    );
  }, [activeCategory, routeMetrics, selectedVehicle]);

  async function handleConfirmBooking(e: React.FormEvent) {
    e.preventDefault();
    if (!currentUser) {
      setBanner({
        type: 'error',
        message:
          lang === 'bn'
            ? 'রাইড বুক করতে আগে Google অ্যাকাউন্ট দিয়ে সাইন ইন করুন।'
            : 'Please sign in with Google first to book a ride.',
      });
      return;
    }
    if (!transportSettings.serviceEnabled) {
      setBanner({
        type: 'error',
        message:
          lang === 'bn'
            ? 'এই মুহূর্তে রাইড ও ট্রান্সপোর্ট পরিষেবা সাময়িকভাবে বন্ধ আছে।'
            : 'Ride & Transport booking service is temporarily paused by the administrator.',
      });
      return;
    }
    if (!activeCategory) return;

    const cleanName = customerName.trim();
    const cleanPhone = customerPhone.replace(/\D/g, '');
    const cleanPickupLabel = pickup?.label.trim() || '';
    const cleanDestLabel = destination?.label.trim() || '';
    const cleanPickupAddr = pickupAddress.trim() || cleanPickupLabel;
    const cleanDestAddr = destinationAddress.trim() || cleanDestLabel;

    if (!cleanName || !/^\d{10}$/.test(cleanPhone)) {
      setBanner({
        type: 'error',
        message:
          lang === 'bn'
            ? 'সঠিক নাম এবং ১০ সংখ্যার মোবাইল নম্বর দিন।'
            : 'Please enter your name and a valid 10-digit mobile number.',
      });
      return;
    }
    if (!cleanPickupLabel || !cleanDestLabel || !pickup || !destination) {
      setBanner({
        type: 'error',
        message:
          lang === 'bn'
            ? 'অনুগ্রহ করে পিকআপ ও গন্তব্য লোকেশন নির্বাচন করুন।'
            : 'Please select both Pickup and Destination locations.',
      });
      return;
    }
    if (scheduleMode === 'later' && !scheduledFor) {
      setBanner({
        type: 'error',
        message:
          lang === 'bn'
            ? 'পরবর্তী সময়ের বুকিংয়ের জন্য তারিখ ও সময় নির্বাচন করুন।'
            : 'Please pick a date and time for your scheduled ride.',
      });
      return;
    }

    const metrics = routeMetrics || {
      distanceKm: 1.5,
      durationMinutes: 6,
      source: 'estimated' as const,
    };
    const fare = calculateDriverVehicleFare(
      metrics.distanceKm,
      activeCategory,
      selectedVehicle
    );

    setBusy(true);
    setBanner(null);
    try {
      localStorage.setItem(STORAGE_KEYS.CUST_NAME, cleanName);
      localStorage.setItem(STORAGE_KEYS.CUST_PHONE, cleanPhone);
      if (cleanPickupAddr) {
        localStorage.setItem(STORAGE_KEYS.CUST_LANDMARK, cleanPickupAddr);
      }

      const id = await createRideBookingInFirestore({
        customerUid: currentUser.uid,
        customerName: cleanName,
        customerPhone: cleanPhone,
        vehicleType: activeCategory.id,
        vehicleTypeName:
          lang === 'bn' && activeCategory.labelBn
            ? activeCategory.labelBn
            : activeCategory.name,
        requestedVehicleId: preferredVehicleId,
        pickupLocationName: cleanPickupLabel,
        pickupAddress: cleanPickupAddr,
        pickupLat: pickup.point.lat,
        pickupLng: pickup.point.lng,
        destinationLocationName: cleanDestLabel,
        destinationAddress: cleanDestAddr,
        destinationLat: destination.point.lat,
        destinationLng: destination.point.lng,
        distanceKm: metrics.distanceKm,
        durationMinutes: metrics.durationMinutes,
        estimatedFare: fare.estimatedFare,
        fareSummary: fare.fareSummary,
        passengers: Math.max(1, Math.min(effectiveMaxPassengers, passengers)),
        scheduleMode,
        scheduledFor: scheduleMode === 'later' ? scheduledFor : '',
        notes: notes.trim(),
      });

      if (selectedVehicle?.driverUid && selectedVehicle.driverUid !== currentUser.uid) {
        void sendInAppNotificationSafe({
          recipientUid: selectedVehicle.driverUid,
          actorUid: currentUser.uid,
          category: 'ride',
          title: `New Ride Request (${id})`,
          titleBn: `নতুন রাইড রিকোয়েস্ট (${id})`,
          message: `${cleanName} requested ${selectedVehicle.modelName}: ${cleanPickupLabel} → ${cleanDestLabel} (Est. ₹${fare.estimatedFare}).`,
          messageBn: `${cleanName} আপনার গাড়ি (${selectedVehicle.regNumber}) রিকোয়েস্ট করেছেন: ${cleanPickupLabel} → ${cleanDestLabel} (আনুমানিক ₹${fare.estimatedFare})।`,
          targetScreen: 'driver',
          targetEntityId: id,
        });
      }

      setBanner({
        type: 'success',
        message:
          lang === 'bn'
            ? `বুকিং নিশ্চিত হয়েছে (${id})! অনুমোদিত ড্রাইভার গ্রহণ করলে সাথে সাথে স্ট্যাটাস আপডেট হবে।`
            : `Ride requested (${id})! You will see driver details live as soon as a verified driver accepts.`,
      });
      setSubTab('history');
      window.scrollTo(0, 0);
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
      {/* Header Bar + Sub-tabs (Completely separate from Shopping cart/orders) */}
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-stone-200/90 bg-white p-4 shadow-[0_2px_10px_rgba(17,28,22,0.04)] sm:px-6">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSubTab('book')}
            className={`min-h-[40px] rounded-xl px-4 text-xs font-bold transition-colors ${
              subTab === 'book'
                ? 'bg-[#14532d] text-white'
                : 'border border-stone-200 bg-[#f6f8f7] text-stone-700 hover:bg-stone-100'
            }`}
          >
            {tr.newBookingTab}
          </button>
          <button
            type="button"
            onClick={() => setSubTab('history')}
            className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-4 text-xs font-bold transition-colors ${
              subTab === 'history'
                ? 'bg-[#14532d] text-white'
                : 'border border-stone-200 bg-[#f6f8f7] text-stone-700 hover:bg-stone-100'
            }`}
          >
            <span>{tr.myRidesTab}</span>
            {myRides.length > 0 && (
              <span className="font-mono-nums rounded-md bg-black/15 px-1.5 py-0.5 text-[10px]">
                {myRides.length}
              </span>
            )}
          </button>
        </div>

        <button
          type="button"
          onClick={onOpenDriverPortal}
          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#14532d]/30 bg-[#eef6f1] px-3.5 text-xs font-bold text-[#14532d] hover:bg-[#e1efe6]"
        >
          <Car className="h-4 w-4" />
          <span>
            {lang === 'bn'
              ? 'ড্রাইভার পার্টনার পোর্টাল'
              : 'Are you a Driver? Driver Portal'}
          </span>
        </button>
      </section>

      {!transportSettings.serviceEnabled && (
        <div className="flex items-center gap-2.5 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs font-bold text-amber-900">
          <ShieldAlert className="h-4 w-4 shrink-0" />
          <span>
            {lang === 'bn'
              ? 'অ্যাডমিন সাময়িকভাবে নতুন রাইড বুকিং বন্ধ রেখেছেন।'
              : 'New ride bookings are currently paused by the marketplace administrator.'}
          </span>
        </div>
      )}

      {banner && (
        <div
          className={`flex items-start gap-2 rounded-2xl border px-4 py-3 text-xs font-semibold ${
            banner.type === 'success'
              ? 'border-[#14532d]/20 bg-[#eef6f1] text-[#14532d]'
              : 'border-red-200 bg-red-50 text-red-700'
          }`}
        >
          {banner.type === 'success' ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          ) : (
            <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
          )}
          <span>{banner.message}</span>
        </div>
      )}

      {/* SUB-TAB 1: BOOK VEHICLE */}
      {subTab === 'book' && (
        <form onSubmit={(e) => void handleConfirmBooking(e)} className="space-y-5">
          {/* Step 1: Select Vehicle Type */}
          <section className="rounded-3xl border border-stone-200/90 bg-white p-4 shadow-[0_2px_10px_rgba(17,28,22,0.04)] sm:p-5">
            <h2 className="font-display text-base font-bold text-stone-900 sm:text-lg">
              {lang === 'bn'
                ? '১. গাড়ির ধরন নির্বাচন করুন'
                : '1. Select Vehicle Type'}
            </h2>
            <p className="mt-0.5 text-xs text-stone-500">
              {lang === 'bn'
                ? 'প্রতিটি গাড়ির বেস ভাড়া এবং প্রতি কিমি রেট নিচে দেওয়া আছে।'
                : 'Choose Toto, Auto, Maruti/Car, or Passenger Van with transparent rates.'}
            </p>

            <div className="mt-3.5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {enabledCategories.map((cat) => {
                const selected = activeCategory?.id === cat.id;
                const catVehicles = availableVehicles.filter(
                  (v) => v.vehicleType === cat.id
                );
                const onlineCount = catVehicles.filter((v) => v.isAvailable).length;
                const totalCount = catVehicles.length;
                const fallbackCatImg =
                  DEFAULT_VEHICLE_CATEGORIES.find((d) => d.id === cat.id)?.imageUrl ||
                  DEFAULT_VEHICLE_CATEGORIES[0].imageUrl;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => {
                      setSelectedCatId(cat.id);
                      setPreferredVehicleId('');
                      if (passengers > cat.maxPassengers) {
                        setPassengers(cat.maxPassengers);
                      }
                    }}
                    className={`flex flex-col overflow-hidden rounded-2xl border text-left transition-all ${
                      selected
                        ? 'border-[#14532d] bg-[#eef6f1] ring-2 ring-[#14532d]/20'
                        : 'border-stone-200 bg-white hover:border-[#14532d]/45'
                    }`}
                  >
                    <div className="relative aspect-[16/10] w-full overflow-hidden bg-[#eef6f1]">
                      <img
                        src={cat.imageUrl || fallbackCatImg}
                        alt={cat.name}
                        referrerPolicy="no-referrer"
                        onError={(e) => {
                          if (e.currentTarget.src !== fallbackCatImg) {
                            e.currentTarget.src = fallbackCatImg;
                          }
                        }}
                        className="h-full w-full object-cover"
                      />
                      <span
                        className={`font-mono-nums absolute right-2 top-2 rounded-md px-2 py-0.5 text-[10px] font-bold ${
                          onlineCount > 0
                            ? 'bg-[#14532d] text-white'
                            : totalCount > 0
                              ? 'bg-stone-800/85 text-white'
                              : 'bg-white/90 text-stone-700'
                        }`}
                      >
                        {onlineCount > 0
                          ? lang === 'bn'
                            ? `${onlineCount}টি অনলাইন / ${totalCount}টি`
                            : `${onlineCount} Online · ${totalCount} Total`
                          : totalCount > 0
                            ? lang === 'bn'
                              ? `${totalCount}টি অফলাইন`
                              : `${totalCount} Registered (Offline)`
                            : lang === 'bn'
                              ? 'অন-ডিমান্ড'
                              : 'On Request'}
                      </span>
                    </div>
                    <div className="flex flex-1 flex-col justify-between p-3">
                      <div>
                        <p className="font-display text-sm font-bold text-stone-900">
                          {lang === 'bn' && cat.labelBn ? cat.labelBn : cat.name}
                        </p>
                        <p className="mt-0.5 line-clamp-2 text-[11px] text-stone-500">
                          {lang === 'bn' && cat.descriptionBn
                            ? cat.descriptionBn
                            : cat.description}
                        </p>
                      </div>
                      <div className="mt-2.5 flex items-center justify-between border-t border-stone-200/70 pt-2 text-[11px] font-bold text-[#14532d]">
                        <span className="font-mono-nums">
                          ₹{cat.baseFare} + ₹{cat.perKmRate}/km
                        </span>
                        <span className="inline-flex items-center gap-0.5 text-stone-600">
                          <Users className="h-3 w-3" /> {cat.maxPassengers}
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Step 2: Interactive Route Map & Pickup/Destination Locations */}
          <section className="rounded-3xl border border-stone-200/90 bg-white p-4 shadow-[0_2px_10px_rgba(17,28,22,0.04)] sm:p-5 space-y-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <h2 className="font-display text-base font-bold text-stone-900 sm:text-lg">
                  {lang === 'bn'
                    ? '২. পিকআপ ও গন্তব্য লোকেশন নির্ধারণ করুন'
                    : '2. Pickup & Destination Route'}
                </h2>
                <p className="text-xs text-stone-500">
                  {lang === 'bn'
                    ? 'সার্চ করুন বা ম্যাপে ট্যাপ করে পিন বসান — দূরত্ব ও আনুমানিক ভাড়া সাথে সাথে দেখাবে।'
                    : 'Search or tap the interactive map to place Pickup & Destination pins and preview route distance.'}
                </p>
              </div>

              {routeMetrics && fareCalc && (
                <div className="rounded-xl border border-[#14532d]/25 bg-[#eef6f1] px-3.5 py-2 text-right">
                  <p className="font-mono-nums text-xs font-bold text-[#14532d]">
                    {routeMetrics.distanceKm} km · ~{routeMetrics.durationMinutes}{' '}
                    {lang === 'bn' ? 'মিনিট' : 'mins'}
                  </p>
                  <p className="font-mono-nums text-base font-extrabold text-[#14532d]">
                    {lang === 'bn' ? 'আনুমানিক ভাড়া: ' : 'Est. Fare: '}₹
                    {fareCalc.estimatedFare}
                  </p>
                </div>
              )}
            </div>

            <InteractiveRouteMap
              lang={lang}
              quotaExceeded={quotaExceeded}
              pickup={pickup}
              destination={destination}
              onChangePickup={setPickup}
              onChangeDestination={setDestination}
              onRouteMetrics={setRouteMetrics}
            />

            {/* Detailed Pickup & Destination Address Inputs */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 pt-1">
              <div>
                <label className="mb-1 block text-xs font-semibold text-stone-700">
                  {lang === 'bn'
                    ? 'বিস্তারিত পিকআপ ঠিকানা / ল্যান্ডমার্ক *'
                    : 'Detailed Pickup Address / House Landmark *'}
                </label>
                <input
                  type="text"
                  required
                  value={pickupAddress}
                  onChange={(e) => setPickupAddress(e.target.value)}
                  placeholder={
                    lang === 'bn'
                      ? 'যেমন: উত্তরপাড়া শিবমন্দিরের সামনে'
                      : 'e.g., Near Shib Mandir Gate, Uttar Para'
                  }
                  className="min-h-[42px] w-full rounded-xl border border-stone-300 px-3 text-sm focus:border-[#14532d] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-stone-700">
                  {lang === 'bn'
                    ? 'বিস্তারিত গন্তব্য ঠিকানা *'
                    : 'Detailed Destination Address *'}
                </label>
                <input
                  type="text"
                  required
                  value={destinationAddress}
                  onChange={(e) => setDestinationAddress(e.target.value)}
                  placeholder={
                    lang === 'bn'
                      ? 'যেমন: ১ নম্বর প্ল্যাটফর্ম গেট, স্টেশন'
                      : 'e.g., Platform No. 1 Main Gate'
                  }
                  className="min-h-[42px] w-full rounded-xl border border-stone-300 px-3 text-sm focus:border-[#14532d] focus:outline-none"
                />
              </div>
            </div>
          </section>

          {/* Step 3: Approved Vehicles Showcase & Driver Fare Comparison */}
          <section className="rounded-3xl border border-stone-200/90 bg-white p-4 shadow-[0_2px_10px_rgba(17,28,22,0.04)] sm:p-5 space-y-3">
            {(() => {
              const onlineMatching = matchingApprovedVehicles.filter((v) => v.isAvailable).length;
              const compareKm = routeMetrics?.distanceKm || 2;
              const faresById = new Map<string, ReturnType<typeof calculateDriverVehicleFare>>();
              let minFare = Infinity;
              if (activeCategory) {
                for (const v of matchingApprovedVehicles) {
                  const res = calculateDriverVehicleFare(compareKm, activeCategory, v);
                  faresById.set(v.id, res);
                  if (res.estimatedFare < minFare) minFare = res.estimatedFare;
                }
              }
              const catFallbackImg =
                DEFAULT_VEHICLE_CATEGORIES.find((d) => d.id === activeCategory?.id)
                  ?.imageUrl || DEFAULT_VEHICLE_CATEGORIES[0].imageUrl;

              return (
                <>
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <div>
                      <h2 className="font-display text-base font-bold text-stone-900 sm:text-lg">
                        {lang === 'bn'
                          ? '৩. অনুমোদিত গাড়ি, ড্রাইভার ও ভাড়ার তুলনা'
                          : '3. Approved Vehicles & Driver Fare Comparison'}
                      </h2>
                      <p className="text-[11px] text-stone-500">
                        {lang === 'bn'
                          ? 'পছন্দমতো গাড়ি নির্বাচন করুন অথবা সবার জন্য ওপেন রিকোয়েস্ট পাঠান।'
                          : `Showing all approved vehicles (${compareKm} km fare comparison). Select a preferred driver or leave unselected for any driver.`}
                      </p>
                    </div>
                    <span className="font-mono-nums text-xs font-semibold text-[#14532d]">
                      {onlineMatching} {lang === 'bn' ? 'অনলাইন' : 'Online'} ·{' '}
                      {matchingApprovedVehicles.length}{' '}
                      {lang === 'bn' ? 'টি অনুমোদিত গাড়ি' : 'Approved'}
                    </span>
                  </div>

                  {matchingApprovedVehicles.length === 0 ? (
                    <div className="rounded-2xl border border-stone-200 bg-[#f7faf8] p-4 text-xs text-stone-600">
                      {lang === 'bn'
                        ? 'এই ক্যাটাগরিতে এখনও কোনো অনুমোদিত গাড়ি যুক্ত হয়নি, তবে রিকোয়েস্ট পাঠালে অ্যাডমিন/ড্রাইভার দেখতে পাবেন।'
                        : 'No approved vehicles registered in this category yet. You can still submit a booking request.'}
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                      {matchingApprovedVehicles.map((v) => {
                        const chosen = preferredVehicleId === v.id;
                        const cleanPhone = (v.driverPhone || '').replace(/\D/g, '').slice(-10);
                        const hasPhone = /^\d{10}$/.test(cleanPhone);
                        const vFare = faresById.get(v.id);
                        const isLowest =
                          matchingApprovedVehicles.length > 1 &&
                          vFare &&
                          vFare.estimatedFare === minFare;
                        return (
                          <div
                            key={v.id}
                            role="button"
                            tabIndex={0}
                            onClick={() =>
                              setPreferredVehicleId((prev) =>
                                prev === v.id ? '' : v.id
                              )
                            }
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                setPreferredVehicleId((prev) =>
                                  prev === v.id ? '' : v.id
                                );
                              }
                            }}
                            className={`flex flex-col justify-between gap-2.5 rounded-2xl border p-3.5 text-left transition-all cursor-pointer ${
                              chosen
                                ? 'border-[#14532d] bg-[#eef6f1] ring-2 ring-[#14532d]/20'
                                : 'border-stone-200 bg-white hover:border-[#14532d]/45'
                            }`}
                          >
                            <div className="flex items-start gap-3">
                              <div className="h-16 w-20 shrink-0 overflow-hidden rounded-xl bg-[#eef6f1] border border-stone-200/80">
                                <img
                                  src={v.photoUrl || activeCategory?.imageUrl || catFallbackImg}
                                  alt={v.modelName}
                                  referrerPolicy="no-referrer"
                                  onError={(e) => {
                                    if (e.currentTarget.src !== catFallbackImg) {
                                      e.currentTarget.src = catFallbackImg;
                                    }
                                  }}
                                  className="h-full w-full object-cover"
                                />
                              </div>
                              <div className="min-w-0 flex-1 space-y-0.5">
                                <div className="flex flex-wrap items-center justify-between gap-1">
                                  <span
                                    className={`inline-flex items-center rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                                      v.isAvailable
                                        ? 'bg-[#14532d] text-white'
                                        : 'bg-stone-200 text-stone-700'
                                    }`}
                                  >
                                    {v.isAvailable
                                      ? lang === 'bn'
                                        ? 'অনলাইন'
                                        : 'ONLINE'
                                      : lang === 'bn'
                                        ? 'অফলাইন'
                                        : 'OFFLINE'}
                                  </span>
                                  {isLowest && (
                                    <span className="rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">
                                      {lang === 'bn' ? 'সর্বনিম্ন ভাড়া' : 'Lowest Fare'}
                                    </span>
                                  )}
                                </div>
                                <p className="truncate text-sm font-bold text-stone-900">
                                  {v.modelName}
                                </p>
                                <p className="font-mono-nums text-xs font-bold text-[#14532d]">
                                  {v.regNumber}
                                </p>
                                <p className="truncate text-[11px] text-stone-500">
                                  {v.driverDisplayName} · {v.seats}{' '}
                                  {lang === 'bn' ? 'সিট' : 'seats'}
                                </p>
                              </div>
                            </div>

                            {vFare && (
                              <div className="rounded-xl border border-stone-200/80 bg-[#f8faf8] px-2.5 py-2 text-[11px]">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-semibold text-stone-600">
                                    {compareKm} km {lang === 'bn' ? 'আনুমানিক' : 'Est.'}
                                  </span>
                                  <span className="font-mono-nums text-sm font-extrabold text-[#14532d]">
                                    ₹{vFare.estimatedFare}
                                  </span>
                                </div>
                                <p className="mt-0.5 truncate text-[10px] text-stone-500">
                                  ₹{vFare.baseFareUsed} + ₹{vFare.perKmRateUsed}/km
                                  {vFare.extraChargeAmount > 0
                                    ? ` + ₹${vFare.extraChargeAmount} ${vFare.extraChargeLabel || 'extra'}`
                                    : ''}
                                </p>
                              </div>
                            )}

                            <div className="flex items-center justify-between gap-2 pt-0.5">
                              {hasPhone ? (
                                <a
                                  href={`tel:+91${cleanPhone}`}
                                  onClick={(e) => e.stopPropagation()}
                                  className="inline-flex min-h-[34px] items-center gap-1 rounded-xl border border-[#14532d] bg-white px-3 text-[11px] font-bold text-[#14532d] hover:bg-[#eef6f1]"
                                >
                                  <Phone className="h-3 w-3" />
                                  <span>{lang === 'bn' ? 'ড্রাইভারকে কল' : 'Call Driver'}</span>
                                </a>
                              ) : (
                                <span className="text-[10px] text-stone-400">
                                  {lang === 'bn'
                                    ? 'অ্যাকসেপ্টের পর কল নম্বর দেখাবে'
                                    : 'Phone shown on accept'}
                                </span>
                              )}
                              <span
                                className={`text-[11px] font-bold ${
                                  chosen ? 'text-[#14532d]' : 'text-stone-500'
                                }`}
                              >
                                {chosen
                                  ? lang === 'bn'
                                    ? 'নির্বাচিত ✓'
                                    : 'Selected ✓'
                                  : lang === 'bn'
                                    ? 'বাছাই করুন'
                                    : 'Select'}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              );
            })()}
          </section>

          {/* Step 4: Passengers, Timing (Now / Later) & Passenger Details + Fare Breakdown */}
          <section className="rounded-3xl border border-stone-200/90 bg-white p-4 shadow-[0_2px_10px_rgba(17,28,22,0.04)] sm:p-5 space-y-4">
            <h2 className="font-display text-base font-bold text-stone-900 sm:text-lg">
              {lang === 'bn'
                ? '৪. যাত্রী সংখ্যা, সময় ও বুকিং নিশ্চিত করুন'
                : '4. Passengers, Timing & Confirm'}
            </h2>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              {/* Passenger Count */}
              <div>
                <label className="mb-1 block text-xs font-semibold text-stone-700">
                  {lang === 'bn' ? 'যাত্রী সংখ্যা' : 'Passenger Count'}
                  {selectedVehicle && (
                    <span className="ml-1 text-[10px] font-normal text-stone-500">
                      (max {effectiveMaxPassengers} seats)
                    </span>
                  )}
                </label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPassengers((p) => Math.max(1, p - 1))}
                    className="h-10 w-10 rounded-xl border border-stone-300 bg-white text-base font-bold text-stone-800 hover:bg-stone-50"
                  >
                    −
                  </button>
                  <span className="font-mono-nums flex-1 text-center text-base font-extrabold text-stone-900">
                    {passengers} / {effectiveMaxPassengers}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setPassengers((p) =>
                        Math.min(effectiveMaxPassengers, p + 1)
                      )
                    }
                    className="h-10 w-10 rounded-xl border border-stone-300 bg-white text-base font-bold text-stone-800 hover:bg-stone-50"
                  >
                    +
                  </button>
                </div>
              </div>

              {/* Now vs Schedule for Later */}
              <div>
                <label className="mb-1 block text-xs font-semibold text-stone-700">
                  {lang === 'bn' ? 'রাইডের সময়' : 'Pickup Timing'}
                </label>
                <div className="grid grid-cols-2 gap-2 rounded-xl border border-stone-200 bg-[#f6f8f7] p-1">
                  <button
                    type="button"
                    onClick={() => setScheduleMode('now')}
                    className={`inline-flex min-h-[36px] items-center justify-center gap-1 rounded-lg text-xs font-bold ${
                      scheduleMode === 'now'
                        ? 'bg-[#14532d] text-white'
                        : 'text-stone-700'
                    }`}
                  >
                    <Clock className="h-3.5 w-3.5" />
                    <span>{lang === 'bn' ? 'এখনই' : 'Now'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setScheduleMode('later')}
                    className={`inline-flex min-h-[36px] items-center justify-center gap-1 rounded-lg text-xs font-bold ${
                      scheduleMode === 'later'
                        ? 'bg-[#14532d] text-white'
                        : 'text-stone-700'
                    }`}
                  >
                    <CalendarClock className="h-3.5 w-3.5" />
                    <span>{lang === 'bn' ? 'পরে সিডিউল' : 'Schedule'}</span>
                  </button>
                </div>
              </div>

              {scheduleMode === 'later' && (
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-700">
                    {lang === 'bn' ? 'তারিখ ও সময় *' : 'Scheduled Date & Time *'}
                  </label>
                  <input
                    type="datetime-local"
                    required
                    value={scheduledFor}
                    onChange={(e) => setScheduledFor(e.target.value)}
                    className="min-h-[42px] w-full rounded-xl border border-stone-300 px-3 text-xs font-semibold text-stone-900 focus:border-[#14532d] focus:outline-none"
                  />
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-stone-700">
                  {tr.yourName}
                </label>
                <input
                  type="text"
                  required
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder={tr.namePh}
                  className="min-h-[42px] w-full rounded-xl border border-stone-300 px-3 text-sm focus:border-[#14532d] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-stone-700">
                  {tr.mobileNumber}
                </label>
                <input
                  type="tel"
                  required
                  inputMode="numeric"
                  maxLength={10}
                  value={customerPhone}
                  onChange={(e) =>
                    setCustomerPhone(e.target.value.replace(/\D/g, '').slice(0, 10))
                  }
                  placeholder={tr.phonePh}
                  className="font-mono-nums min-h-[42px] w-full rounded-xl border border-stone-300 px-3 text-sm focus:border-[#14532d] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-stone-700">
                  {lang === 'bn' ? 'অতিরিক্ত নোট (ঐচ্ছিক)' : 'Driver Note (Optional)'}
                </label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={
                    lang === 'bn'
                      ? 'যেমন: সাথে ব্যাগ বা রোগী আছে'
                      : 'e.g., Extra luggage or senior citizen'
                  }
                  className="min-h-[42px] w-full rounded-xl border border-stone-300 px-3 text-sm focus:border-[#14532d] focus:outline-none"
                />
              </div>
            </div>

            {/* Transparent Fare & Cancellation Policy Box */}
            <div className="rounded-2xl border border-[#14532d]/20 bg-[#eef6f1] p-4 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#14532d]">
                  {lang === 'bn' ? 'আনুমানিক ভাড়ার হিসাব' : 'Fare Breakdown'}
                </span>
                {fareCalc ? (
                  <span className="font-mono-nums text-lg font-extrabold text-[#14532d]">
                    ₹{fareCalc.estimatedFare}
                  </span>
                ) : (
                  <span className="text-xs font-semibold text-stone-600">
                    {lang === 'bn'
                      ? 'পিকআপ ও গন্তব্য বাছাই করলে ভাড়া দেখাবে'
                      : 'Select pickup & destination to view fare'}
                  </span>
                )}
              </div>
              {fareCalc && routeMetrics && (
                <p className="font-mono-nums text-xs text-stone-700">
                  {routeMetrics.distanceKm} km · {fareCalc.fareSummary}
                </p>
              )}
              <p className="text-[11px] text-stone-600 pt-1">
                {lang === 'bn' && transportSettings.cancellationNoteBn
                  ? transportSettings.cancellationNoteBn
                  : transportSettings.cancellationNote}
              </p>
            </div>

            {!currentUser ? (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4">
                <p className="text-xs font-bold text-amber-900">
                  {lang === 'bn'
                    ? 'রাইড বুক করতে এবং লাইভ ড্রাইভার ট্র্যাকিং পেতে সাইন ইন করুন।'
                    : 'Sign in to confirm your ride booking and track your driver live.'}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={onSignInGoogle}
                    className="min-h-[42px] rounded-xl bg-[#14532d] px-5 text-xs font-bold text-white hover:bg-[#0f4022]"
                  >
                    {tr.signInGoogleBtn}
                  </button>
                  {onOpenProfile && (
                    <button
                      type="button"
                      onClick={onOpenProfile}
                      className="min-h-[42px] rounded-xl border border-amber-300 bg-white px-4 text-xs font-bold text-[#14532d] hover:bg-[#eef6f1]"
                    >
                      {tr.emailSignInTab} / {tr.forgotPasswordLink}
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <button
                type="submit"
                disabled={busy || !transportSettings.serviceEnabled}
                className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl bg-[#14532d] px-6 text-sm font-bold text-white shadow-sm hover:bg-[#0f4022] disabled:opacity-55"
              >
                {busy ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Navigation className="h-4 w-4" />
                )}
                <span>
                  {fareCalc
                    ? lang === 'bn'
                      ? `বুকিং নিশ্চিত করুন · ₹${fareCalc.estimatedFare}`
                      : `Confirm Ride Booking · Est. ₹${fareCalc.estimatedFare}`
                    : lang === 'bn'
                      ? 'রাইড বুকিং নিশ্চিত করুন'
                      : 'Confirm Ride Booking'}
                </span>
              </button>
            )}
          </section>
        </form>
      )}

      {/* SUB-TAB 2: MY RIDES & LIVE TRACKING */}
      {subTab === 'history' && (
        <section className="space-y-4">
          {!currentUser ? (
            <div className="rounded-3xl border border-stone-200 bg-white p-8 text-center">
              <p className="text-sm font-semibold text-stone-700">
                {lang === 'bn'
                  ? 'আপনার রাইডের ইতিহাস দেখতে সাইন ইন করুন।'
                  : 'Sign in to view and track your ride bookings.'}
              </p>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={onSignInGoogle}
                  className="min-h-[42px] rounded-xl bg-[#14532d] px-5 text-xs font-bold text-white hover:bg-[#0f4022]"
                >
                  {tr.signInGoogleBtn}
                </button>
                {onOpenProfile && (
                  <button
                    type="button"
                    onClick={onOpenProfile}
                    className="min-h-[42px] rounded-xl border border-stone-300 bg-white px-4 text-xs font-bold text-[#14532d] hover:bg-[#eef6f1]"
                  >
                    {tr.emailSignInTab} / {tr.forgotPasswordLink}
                  </button>
                )}
              </div>
            </div>
          ) : myRides.length === 0 ? (
            <div className="rounded-3xl border border-stone-200 bg-white p-8 text-center">
              <Car className="mx-auto h-10 w-10 text-[#14532d]" />
              <h3 className="font-display mt-3 text-base font-bold text-stone-900">
                {lang === 'bn' ? 'এখনও কোনো রাইড বুক করা হয়নি' : 'No Ride Bookings Yet'}
              </h3>
              <p className="mt-1 text-xs text-stone-500">
                {lang === 'bn'
                  ? 'টোটো, অটো, গাড়ি বা ভ্যান বুক করে এখানে লাইভ স্ট্যাটাস দেখুন।'
                  : 'Book a Toto, Auto, Maruti/Car, or Passenger Van and track driver progress live here.'}
              </p>
              <button
                type="button"
                onClick={() => setSubTab('book')}
                className="mt-4 min-h-[40px] rounded-xl bg-[#14532d] px-5 text-xs font-bold text-white"
              >
                {tr.bookRideBtn}
              </button>
            </div>
          ) : (
            myRides.map((ride) => {
              const cancellable = canCustomerCancelRide(
                ride.status,
                transportSettings
              );
              const waDigits =
                ride.driverPhone && ride.driverPhone.length === 10
                  ? `91${ride.driverPhone}`
                  : '';

              return (
                <article
                  key={ride.bookingId}
                  className="rounded-3xl border border-stone-200/90 bg-white p-4 shadow-[0_2px_10px_rgba(17,28,22,0.04)] space-y-3.5 sm:p-5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="font-mono-nums text-xs font-bold text-[#14532d]">
                        {ride.bookingId} ·{' '}
                        {ride.createdAt
                          ? formatOrderDate(ride.createdAt, lang)
                          : ''}
                      </p>
                      <h3 className="font-display text-base font-bold text-stone-900">
                        {ride.vehicleTypeName} · {ride.passengers}{' '}
                        {lang === 'bn' ? 'জন যাত্রী' : 'passenger(s)'}
                      </h3>
                    </div>

                    <div className="text-right">
                      <span className="font-mono-nums text-lg font-extrabold text-[#14532d]">
                        ₹{ride.estimatedFare}
                      </span>
                      <p className="font-mono-nums text-[11px] text-stone-500">
                        {ride.distanceKm} km · ~{ride.durationMinutes} min
                      </p>
                    </div>
                  </div>

                  {/* Visual 5-stage or Cancelled Stepper */}
                  <RideTrackingStepper lang={lang} status={ride.status} />

                  {/* Route Details */}
                  <div className="grid grid-cols-1 gap-2 rounded-2xl border border-stone-200 bg-[#fafcfa] p-3 text-xs sm:grid-cols-2">
                    <div className="flex items-start gap-2">
                      <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[#15803d]" />
                      <div>
                        <p className="font-bold text-stone-800">
                          {lang === 'bn' ? 'পিকআপ:' : 'Pickup:'}{' '}
                          {ride.pickupLocationName}
                        </p>
                        <p className="text-stone-500">{ride.pickupAddress}</p>
                      </div>
                    </div>
                    <div className="flex items-start gap-2">
                      <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                      <div>
                        <p className="font-bold text-stone-800">
                          {lang === 'bn' ? 'গন্তব্য:' : 'Drop-off:'}{' '}
                          {ride.destinationLocationName}
                        </p>
                        <p className="text-stone-500">{ride.destinationAddress}</p>
                      </div>
                    </div>
                  </div>

                  {/* Assigned Driver & Vehicle Details (Shown after driver acceptance) */}
                  {ride.driverUid ? (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#14532d]/20 bg-[#eef6f1] p-3.5">
                      <div className="flex items-center gap-3 min-w-0">
                        {ride.vehiclePhotoUrl ? (
                          <img
                            src={ride.vehiclePhotoUrl}
                            alt={ride.vehicleModel || 'Vehicle'}
                            className="h-14 w-16 shrink-0 rounded-xl border border-white object-cover"
                          />
                        ) : (
                          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-white text-[#14532d]">
                            <UserIcon className="h-6 w-6" />
                          </div>
                        )}
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-[#14532d]">
                            {lang === 'bn'
                              ? 'নিযুক্ত ড্রাইভার ও গাড়ি'
                              : 'Assigned Driver & Vehicle'}
                          </p>
                          <p className="truncate text-sm font-bold text-stone-900">
                            {ride.driverName} · {ride.vehicleModel}
                          </p>
                          <p className="font-mono-nums text-xs font-bold text-stone-700">
                            Reg: {ride.vehicleRegNumber} · {ride.driverPhone}
                          </p>
                        </div>
                      </div>

                      {ride.driverPhone && (
                        <div className="flex items-center gap-2">
                          <a
                            href={`tel:+91${ride.driverPhone}`}
                            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#14532d] px-3.5 text-xs font-bold text-white hover:bg-[#0f4022]"
                          >
                            <Phone className="h-3.5 w-3.5" />
                            <span>{lang === 'bn' ? 'কল করুন' : 'Call'}</span>
                          </a>
                          {waDigits && (
                            <a
                              href={`https://wa.me/${waDigits}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#14532d] bg-white px-3.5 text-xs font-bold text-[#14532d] hover:bg-stone-50"
                            >
                              <MessageCircle className="h-3.5 w-3.5" />
                              <span>WhatsApp</span>
                            </a>
                          )}
                        </div>
                      )}
                    </div>
                  ) : (
                    ride.status === 'requested' && (
                      <p className="text-xs font-medium text-stone-500">
                        {lang === 'bn'
                          ? 'ড্রাইভারের অনুমোদনের অপেক্ষায় আছে — অনুমোদিত ড্রাইভার গ্রহণ করলেই নাম, গাড়ির নম্বর ও ফোন নম্বর দেখাবে।'
                          : 'Waiting for an approved driver to accept — driver & vehicle registration details appear here once assigned.'}
                      </p>
                    )
                  )}

                  {/* Footer Row: Schedule info + Cancellation Action */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                    <span className="text-stone-500">
                      {ride.scheduleMode === 'later' && ride.scheduledFor
                        ? `${lang === 'bn' ? 'সিডিউল:' : 'Scheduled:'} ${formatOrderDate(
                            ride.scheduledFor,
                            lang
                          )}`
                        : `${lang === 'bn' ? 'তাৎক্ষণিক রাইড' : 'Immediate Pickup'} · ${translateRideStatus(
                            lang,
                            ride.status
                          )}`}
                    </span>

                    {cancellable && (
                      <button
                        type="button"
                        onClick={() =>
                          onRequestConfirm({
                            message:
                              lang === 'bn'
                                ? 'আপনি কি এই রাইড বুকিংটি বাতিল করতে চান?'
                                : 'Cancel this ride booking?',
                            danger: true,
                            onConfirm: async () => {
                              try {
                                await cancelRideBookingInFirestore(
                                  ride.bookingId,
                                  'customer',
                                  'Cancelled by customer'
                                );
                                if (ride.driverUid && currentUser) {
                                  void sendInAppNotificationSafe({
                                    recipientUid: ride.driverUid,
                                    actorUid: currentUser.uid,
                                    category: 'ride',
                                    title: `Ride Cancelled (${ride.bookingId})`,
                                    titleBn: `রাইড বাতিল (${ride.bookingId})`,
                                    message: `${ride.customerName} cancelled booking ${ride.bookingId}.`,
                                    messageBn: `${ride.customerName} বুকিং ${ride.bookingId} বাতিল করেছেন।`,
                                    targetScreen: 'driver',
                                    targetEntityId: ride.bookingId,
                                  });
                                }
                              } catch (err) {
                                setBanner({
                                  type: 'error',
                                  message: formatFirebaseErrorMessage(
                                    err,
                                    lang,
                                    'write'
                                  ),
                                });
                              }
                            },
                          })
                        }
                        className="min-h-[36px] rounded-xl border border-red-200 bg-red-50 px-3.5 text-xs font-bold text-red-700 hover:bg-red-100"
                      >
                        {lang === 'bn' ? 'বুকিং বাতিল করুন' : 'Cancel Ride'}
                      </button>
                    )}
                  </div>
                </article>
              );
            })
          )}
        </section>
      )}
    </div>
  );
}
