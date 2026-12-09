import { useState } from 'react';
import { User } from 'firebase/auth';
import {
  ArrowRight,
  Car,
  Check,
  ClipboardList,
  LogOut,
  MapPin,
  ShieldCheck,
  Store,
  Truck,
  User as UserIcon,
} from 'lucide-react';
import { STORAGE_KEYS } from '../config/appConfig';
import { getTranslator } from '../i18n/translations';
import {
  Language,
  OrderMode,
  RadiusMetersOption,
  ServiceArea,
  ServiceDistrict,
  UserSelectedLocation,
} from '../types/parchi';
import { AreaSelectorControl } from './AreaSelectorControl';

interface ProfileScreenProps {
  lang: Language;
  currentUser: User | null;
  isAdmin: boolean;
  villageLocation: string;
  districts: ServiceDistrict[];
  areas: ServiceArea[];
  selectedLocation: UserSelectedLocation;
  radiusMeters: RadiusMetersOption;
  orderMode: OrderMode;
  onChangeLanguage: (next: Language) => void;
  onChangeVillageLocation: (next: string) => void;
  onSelectLocation: (next: UserSelectedLocation) => void;
  onChangeRadiusMeters: (next: RadiusMetersOption) => void;
  onChangeOrderMode: (mode: OrderMode) => void;
  onSignInGoogle: () => Promise<void>;
  onSignOutGoogle: () => Promise<void>;
  onOpenOrders: () => void;
  onOpenRides: (subTab?: 'book' | 'history') => void;
  onOpenDriverPortal: () => void;
  onOpenShopkeeper: () => void;
  onOpenAdmin: () => void;
}

export function ProfileScreen({
  lang,
  currentUser,
  isAdmin,
  villageLocation,
  districts,
  areas,
  selectedLocation,
  radiusMeters,
  orderMode,
  onChangeLanguage,
  onChangeVillageLocation,
  onSelectLocation,
  onChangeRadiusMeters,
  onChangeOrderMode,
  onSignInGoogle,
  onSignOutGoogle,
  onOpenOrders,
  onOpenRides,
  onOpenDriverPortal,
  onOpenShopkeeper,
  onOpenAdmin,
}: ProfileScreenProps) {
  const tr = getTranslator(lang);

  const [name, setName] = useState(
    () => localStorage.getItem(STORAGE_KEYS.CUST_NAME) || currentUser?.displayName || ''
  );
  const [phone, setPhone] = useState(
    () => localStorage.getItem(STORAGE_KEYS.CUST_PHONE) || ''
  );
  const [landmark, setLandmark] = useState(
    () => localStorage.getItem(STORAGE_KEYS.CUST_LANDMARK) || villageLocation || ''
  );
  const [email, setEmail] = useState(
    () => localStorage.getItem(STORAGE_KEYS.CUST_EMAIL) || currentUser?.email || ''
  );
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  function handleSaveAddress() {
    localStorage.setItem(STORAGE_KEYS.CUST_NAME, name.trim());
    localStorage.setItem(
      STORAGE_KEYS.CUST_PHONE,
      phone.replace(/\D/g, '').slice(0, 10)
    );
    localStorage.setItem(STORAGE_KEYS.CUST_LANDMARK, landmark.trim());
    localStorage.setItem(STORAGE_KEYS.CUST_EMAIL, email.trim());
    if (landmark.trim()) {
      onChangeVillageLocation(landmark.trim());
    }
    setSavedNotice(tr.addressSavedMsg);
    setTimeout(() => setSavedNotice(null), 3500);
  }

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      {/* 1. Google Sign-In / Account Identity Card */}
      <section className="rounded-3xl border border-stone-200/90 bg-white p-5 shadow-2xs sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            {currentUser?.photoURL ? (
              <img
                src={currentUser.photoURL}
                alt={currentUser.displayName || 'Profile photo'}
                referrerPolicy="no-referrer"
                className="h-14 w-14 shrink-0 rounded-2xl border border-stone-200 object-cover"
              />
            ) : (
              <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-[#eef6f1] text-[#14532d]">
                <UserIcon className="h-7 w-7" />
              </div>
            )}

            <div className="min-w-0">
              <p className="text-[11px] font-semibold text-stone-500">
                {tr.accountSectionTitle}
              </p>
              <h2 className="font-display truncate text-lg font-bold text-stone-900">
                {currentUser
                  ? currentUser.displayName || currentUser.email
                  : tr.guestAccountLabel}
              </h2>
              <p className="truncate text-xs text-stone-500">
                {currentUser ? currentUser.email : tr.signInBenefitNote}
              </p>
            </div>
          </div>

          {currentUser ? (
            <button
              type="button"
              onClick={onSignOutGoogle}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-4 text-xs font-bold text-stone-700 hover:bg-stone-50 whitespace-nowrap"
            >
              <LogOut className="h-4 w-4" />
              <span>{tr.signOutBtn}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onSignInGoogle}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#14532d] px-5 text-xs font-bold text-white hover:bg-[#0f4022] whitespace-nowrap"
            >
              <span>{tr.signInGoogleBtn}</span>
            </button>
          )}
        </div>
      </section>

      <div className="grid grid-cols-1 gap-5 md:grid-cols-12">
        {/* 2. Saved Village Delivery Details */}
        <section className="rounded-3xl border border-stone-200/90 bg-white p-5 shadow-2xs md:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <MapPin className="h-4 w-4 text-[#14532d]" />
              <h3 className="font-display text-base font-bold text-stone-900">
                {tr.savedAddressTitle}
              </h3>
            </div>
            <AreaSelectorControl
              lang={lang}
              districts={districts}
              areas={areas}
              selectedLocation={selectedLocation}
              onSelectLocation={onSelectLocation}
              compact
            />
          </div>

          <div className="mt-4 space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-stone-700">
                  {tr.yourName}
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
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
                  inputMode="numeric"
                  maxLength={10}
                  value={phone}
                  onChange={(e) =>
                    setPhone(e.target.value.replace(/\D/g, '').slice(0, 10))
                  }
                  placeholder={tr.phonePh}
                  className="font-mono-nums min-h-[42px] w-full rounded-xl border border-stone-300 px-3 text-sm focus:border-[#14532d] focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-stone-700">
                {tr.landmarkLabel}
              </label>
              <input
                type="text"
                value={landmark}
                onChange={(e) => setLandmark(e.target.value)}
                placeholder={tr.landmarkPh}
                className="min-h-[42px] w-full rounded-xl border border-stone-300 px-3 text-sm focus:border-[#14532d] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-stone-700">
                {tr.custEmailLabel}
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="customer@example.com"
                className="min-h-[42px] w-full rounded-xl border border-stone-300 px-3 text-sm focus:border-[#14532d] focus:outline-none"
              />
            </div>

            {savedNotice && (
              <div className="flex items-center gap-1.5 rounded-xl border border-[#14532d]/20 bg-[#eef6f1] px-3 py-2 text-xs font-semibold text-[#14532d]">
                <Check className="h-3.5 w-3.5" />
                <span>{savedNotice}</span>
              </div>
            )}

            <button
              type="button"
              onClick={handleSaveAddress}
              className="min-h-[44px] w-full rounded-xl bg-[#14532d] px-4 text-xs font-bold text-white hover:bg-[#0f4022]"
            >
              {tr.saveAddressBtn}
            </button>
          </div>
        </section>

        {/* 3. Language, Radius & Default Order Mode Preferences */}
        <section className="space-y-4 rounded-3xl border border-stone-200/90 bg-white p-5 shadow-2xs md:col-span-5">
          <h3 className="font-display text-base font-bold text-stone-900">
            {tr.preferencesTitle}
          </h3>

          {/* Language Switch */}
          <div>
            <p className="mb-1.5 text-xs font-semibold text-stone-600">
              Language / ভাষা
            </p>
            <div className="grid grid-cols-2 gap-2 rounded-xl border border-stone-200 bg-[#f5f8f6] p-1">
              <button
                type="button"
                onClick={() => onChangeLanguage('en')}
                className={`min-h-[38px] rounded-lg text-xs font-bold transition-colors ${
                  lang === 'en'
                    ? 'bg-[#14532d] text-white'
                    : 'text-stone-700 hover:text-stone-900'
                }`}
              >
                English
              </button>
              <button
                type="button"
                onClick={() => onChangeLanguage('bn')}
                className={`min-h-[38px] rounded-lg text-xs font-bold transition-colors ${
                  lang === 'bn'
                    ? 'bg-[#14532d] text-white'
                    : 'text-stone-700 hover:text-stone-900'
                }`}
              >
                বাংলা
              </button>
            </div>
          </div>

          {/* Radius Selection */}
          <div>
            <p className="mb-1.5 text-xs font-semibold text-stone-600">
              {tr.radiusLabel}
            </p>
            <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-stone-200 bg-[#f5f8f6] p-1">
              {(
                [
                  [500, '500 m'],
                  [1000, '1 km'],
                  [2000, '2 km'],
                ] as [RadiusMetersOption, string][]
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => onChangeRadiusMeters(val)}
                  className={`min-h-[36px] rounded-lg text-xs font-bold transition-colors ${
                    radiusMeters === val
                      ? 'bg-[#14532d] text-white'
                      : 'text-stone-700 hover:text-stone-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Preferred Fulfillment Method */}
          <div>
            <p className="mb-1.5 text-xs font-semibold text-stone-600">
              {tr.orderMethodSection}
            </p>
            <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-stone-200 bg-[#f5f8f6] p-1">
              <button
                type="button"
                onClick={() => onChangeOrderMode('delivery')}
                className={`flex min-h-[38px] items-center justify-center gap-1 rounded-lg px-2 text-xs font-bold transition-colors ${
                  orderMode === 'delivery'
                    ? 'bg-[#14532d] text-white'
                    : 'text-stone-700 hover:text-stone-900'
                }`}
              >
                <Truck className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{tr.orderMethodHomeBadge}</span>
              </button>
              <button
                type="button"
                onClick={() => onChangeOrderMode('pickup')}
                className={`flex min-h-[38px] items-center justify-center gap-1 rounded-lg px-2 text-xs font-bold transition-colors ${
                  orderMode === 'pickup'
                    ? 'bg-[#14532d] text-white'
                    : 'text-stone-700 hover:text-stone-900'
                }`}
              >
                <Store className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{tr.orderMethodDirectBadge}</span>
              </button>
            </div>
          </div>
        </section>
      </div>

      {/* 4. Quick Links: Orders, Shopkeeper Portal & Admin Console */}
      <section className="space-y-3">
        <h3 className="font-display text-base font-bold text-stone-900">
          {tr.portalsTitle}
        </h3>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <button
            type="button"
            onClick={onOpenOrders}
            className="flex items-center justify-between gap-3 rounded-2xl border border-stone-200 bg-white p-4 text-left shadow-2xs transition-all hover:border-[#14532d]/45"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#eef6f1] text-[#14532d]">
                <ClipboardList className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-bold text-stone-900">
                  {tr.ordersTitle}
                </p>
                <p className="truncate text-xs text-stone-500">
                  {tr.ordersSub}
                </p>
              </div>
            </div>
            <ArrowRight className="h-4 w-4 shrink-0 text-[#14532d]" />
          </button>

          <button
            type="button"
            onClick={onOpenShopkeeper}
            className="flex items-center justify-between gap-3 rounded-2xl border border-stone-200 bg-white p-4 text-left shadow-2xs transition-all hover:border-[#14532d]/45"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#eef6f1] text-[#14532d]">
                <Store className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-bold text-stone-900">
                  {tr.selectYourShop}
                </p>
                <p className="line-clamp-1 text-xs text-stone-500">
                  {tr.shopkeeperPortalDesc}
                </p>
              </div>
            </div>
            <ArrowRight className="h-4 w-4 shrink-0 text-[#14532d]" />
          </button>

          <button
            type="button"
            onClick={() => onOpenRides('book')}
            className="flex items-center justify-between gap-3 rounded-2xl border border-stone-200 bg-white p-4 text-left shadow-2xs transition-all hover:border-[#14532d]/45"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#eef6f1] text-[#14532d]">
                <Car className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-bold text-stone-900">
                  {tr.ridesTitle}
                </p>
                <p className="line-clamp-1 text-xs text-stone-500">
                  {tr.ridesSub}
                </p>
              </div>
            </div>
            <ArrowRight className="h-4 w-4 shrink-0 text-[#14532d]" />
          </button>

          <button
            type="button"
            onClick={onOpenDriverPortal}
            className="flex items-center justify-between gap-3 rounded-2xl border border-stone-200 bg-white p-4 text-left shadow-2xs transition-all hover:border-[#14532d]/45"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#eef6f1] text-[#14532d]">
                <ShieldCheck className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-bold text-stone-900">
                  {tr.driverPortalTitle}
                </p>
                <p className="line-clamp-1 text-xs text-stone-500">
                  {tr.driverPortalSub}
                </p>
              </div>
            </div>
            <ArrowRight className="h-4 w-4 shrink-0 text-[#14532d]" />
          </button>

          {isAdmin && (
            <button
              type="button"
              onClick={onOpenAdmin}
              className="flex items-center justify-between gap-3 rounded-2xl border border-[#14532d]/30 bg-[#eef6f1]/70 p-4 text-left shadow-2xs transition-all hover:border-[#14532d] sm:col-span-2"
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#14532d] text-white">
                  <ShieldCheck className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-stone-900">
                    {tr.adminTitle}
                  </p>
                  <p className="truncate text-xs text-stone-600">
                    {tr.adminPortalDesc}
                  </p>
                </div>
              </div>
              <ArrowRight className="h-4 w-4 shrink-0 text-[#14532d]" />
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
