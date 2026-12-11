import { FormEvent, useEffect, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  ArrowRight,
  Car,
  Check,
  ClipboardList,
  Eye,
  EyeOff,
  Heart,
  Loader2,
  LogOut,
  Mail,
  MapPin,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Store,
  Truck,
  User as UserIcon,
} from 'lucide-react';
import { STORAGE_KEYS } from '../config/appConfig';
import {
  EmailSignUpResult,
  FIREBASE_PROJECT_ID,
  formatFirebaseErrorMessage,
  isEmailPasswordDisabledError,
} from '../firebase';
import { getTranslator } from '../i18n/translations';
import {
  FavoriteItem,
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
  authRefreshTick?: number;
  isAdmin: boolean;
  villageLocation: string;
  districts: ServiceDistrict[];
  areas: ServiceArea[];
  selectedLocation: UserSelectedLocation;
  radiusMeters: RadiusMetersOption;
  orderMode: OrderMode;
  favorites?: FavoriteItem[];
  onOpenShop?: (shopId: string) => void;
  onChangeLanguage: (next: Language) => void;
  onChangeVillageLocation: (next: string) => void;
  onSelectLocation: (next: UserSelectedLocation) => void;
  onChangeRadiusMeters: (next: RadiusMetersOption) => void;
  onChangeOrderMode: (mode: OrderMode) => void;
  onSignInGoogle: () => Promise<void>;
  onSignInEmail?: (email: string, password: string) => Promise<void>;
  onSignUpEmail?: (
    email: string,
    password: string,
    displayName: string
  ) => Promise<EmailSignUpResult | void>;
  onResetPassword?: (email: string) => Promise<void>;
  onResendVerification?: () => Promise<void>;
  onRefreshAuthUser?: () => Promise<void>;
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
  authRefreshTick = 0,
  isAdmin,
  villageLocation,
  districts,
  areas,
  selectedLocation,
  radiusMeters,
  orderMode,
  favorites = [],
  onOpenShop,
  onChangeLanguage,
  onChangeVillageLocation,
  onSelectLocation,
  onChangeRadiusMeters,
  onChangeOrderMode,
  onSignInGoogle,
  onSignInEmail,
  onSignUpEmail,
  onResetPassword,
  onResendVerification,
  onRefreshAuthUser,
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

  // Email Auth state
  const [authTab, setAuthTab] = useState<'signin' | 'signup' | 'forgot'>('signin');
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [showAuthPassword, setShowAuthPassword] = useState(false);
  const [authDisplayName, setAuthDisplayName] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [providerDisabledHelp, setProviderDisabledHelp] = useState(false);
  const [authFeedback, setAuthFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const emailInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setName(
      localStorage.getItem(STORAGE_KEYS.CUST_NAME) ||
        currentUser?.displayName ||
        ''
    );
    setPhone(localStorage.getItem(STORAGE_KEYS.CUST_PHONE) || '');
    setLandmark(
      localStorage.getItem(STORAGE_KEYS.CUST_LANDMARK) || villageLocation || ''
    );
    setEmail(
      localStorage.getItem(STORAGE_KEYS.CUST_EMAIL) || currentUser?.email || ''
    );
    setSavedNotice(null);
  }, [
    currentUser?.uid,
    currentUser?.displayName,
    currentUser?.email,
    currentUser?.emailVerified,
    authRefreshTick,
    villageLocation,
  ]);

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

  async function handleEmailAuthSubmit(e: FormEvent) {
    e.preventDefault();
    setAuthFeedback(null);
    setProviderDisabledHelp(false);
    const trimmedEmail = authEmail.trim();
    const trimmedName = authDisplayName.trim();
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setAuthFeedback({
        type: 'error',
        message:
          lang === 'bn'
            ? 'অনুগ্রহ করে একটি সঠিক নিবন্ধিত ইমেইল ঠিকানা লিখুন।'
            : 'Please enter a valid email address.',
      });
      return;
    }

    if (authTab === 'signup' && trimmedName.length < 2) {
      setAuthFeedback({
        type: 'error',
        message:
          lang === 'bn'
            ? 'অনুগ্রহ করে আপনার সম্পূর্ণ নাম লিখুন (কমপক্ষে ২টি অক্ষর)।'
            : 'Please enter your full name (at least 2 characters).',
      });
      return;
    }

    if (authTab !== 'forgot' && authPassword.length < 6) {
      setAuthFeedback({
        type: 'error',
        message:
          lang === 'bn'
            ? 'পাসওয়ার্ড অন্তত ৬ অক্ষরের হতে হবে।'
            : 'Password must be at least 6 characters long.',
      });
      return;
    }

    setAuthBusy(true);
    try {
      if (authTab === 'signin' && onSignInEmail) {
        await onSignInEmail(trimmedEmail, authPassword);
        setAuthFeedback({
          type: 'success',
          message:
            lang === 'bn'
              ? 'সফলভাবে সাইন ইন হয়েছে!'
              : 'Signed in successfully!',
        });
      } else if (authTab === 'signup' && onSignUpEmail) {
        const res = await onSignUpEmail(trimmedEmail, authPassword, trimmedName);
        const savedName = res?.displayName || trimmedName;
        if (res && !res.verificationEmailSent) {
          setAuthFeedback({
            type: 'success',
            message:
              lang === 'bn'
                ? `${savedName}-এর জন্য অ্যাকাউন্ট তৈরি হয়েছে, তবে ভেরিফিকেশন ইমেইল পাঠানো যায়নি। উপরে "ভেরিফিকেশন ইমেইল আবার পাঠান" বোতামে ক্লিক করুন।`
                : `Account created for ${savedName} (${trimmedEmail}), but we could not send the verification email right now. Click "Resend Verification Email" above to try again.`,
          });
        } else {
          setAuthFeedback({
            type: 'success',
            message:
              lang === 'bn'
                ? `${savedName} (${trimmedEmail})-এর জন্য অ্যাকাউন্ট তৈরি হয়েছে! আপনার ইনবক্স বা স্প্যাম ফোল্ডার থেকে ভেরিফিকেশন লিংকে ক্লিক করুন।`
                : `Account created for ${savedName} (${trimmedEmail})! Check your inbox and spam folder and click the verification link to complete your profile.`,
          });
        }
      } else if (authTab === 'forgot' && onResetPassword) {
        await onResetPassword(trimmedEmail);
        setAuthFeedback({
          type: 'success',
          message:
            lang === 'bn'
              ? `${trimmedEmail}-এ কোনো ইমেইল/পাসওয়ার্ড অ্যাকাউন্ট নিবন্ধিত থাকলে পাসওয়ার্ড রিসেট লিংক পাঠানো হয়েছে। ইনবক্স ও স্প্যাম ফোল্ডার দেখুন। (নোট: Google দিয়ে তৈরি অ্যাকাউন্টের পাসওয়ার্ড থাকে না—Google দিয়ে সাইন ইন করুন, এবং Firebase Console-এ Email/Password চালু থাকতে হবে।)`
              : `If an Email/Password account is registered for ${trimmedEmail}, a password reset link has been sent. Please check your inbox and spam folder. (Note: Google Sign-In accounts do not use a password, and Email/Password sign-in must be enabled in Firebase Console.)`,
        });
      }
    } catch (err) {
      setProviderDisabledHelp(isEmailPasswordDisabledError(err));
      setAuthFeedback({
        type: 'error',
        message: formatFirebaseErrorMessage(err, lang, 'auth'),
      });
    } finally {
      setAuthBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      {/* 1. Account Identity + Google / Email Sign-In Card */}
      <section className="space-y-4 rounded-3xl border border-stone-200/90 bg-white p-5 shadow-2xs sm:p-6">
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
              <div className="flex flex-wrap items-center gap-2">
                <p className="truncate text-xs text-stone-500">
                  {currentUser ? currentUser.email : tr.signInBenefitNote}
                </p>
                {currentUser && (
                  <span
                    className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                      currentUser.emailVerified
                        ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                        : 'bg-amber-50 text-amber-800 border border-amber-200'
                    }`}
                  >
                    {currentUser.emailVerified
                      ? lang === 'bn'
                        ? 'ভেরিফায়েড'
                        : 'Verified'
                      : lang === 'bn'
                        ? 'ভেরিফিকেশন বাকি'
                        : 'Verification Pending'}
                  </span>
                )}
              </div>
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
              onClick={() => {
                setProviderDisabledHelp(false);
                void onSignInGoogle();
              }}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#14532d] px-5 text-xs font-bold text-white hover:bg-[#0f4022] whitespace-nowrap"
            >
              <span>{tr.signInGoogleBtn}</span>
            </button>
          )}
        </div>

        {/* Unverified Email Notice */}
        {currentUser && !currentUser.emailVerified && (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
            <div className="flex items-start gap-2.5">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              <div className="flex-1 space-y-2">
                <p className="font-semibold leading-relaxed">
                  {tr.unverifiedEmailBanner}
                </p>
                <div className="flex flex-wrap gap-2">
                  {onResendVerification && (
                    <button
                      type="button"
                      disabled={authBusy}
                      onClick={async () => {
                        setAuthBusy(true);
                        try {
                          await onResendVerification();
                          setAuthFeedback({
                            type: 'success',
                            message:
                              lang === 'bn'
                                ? 'ভেরিফিকেশন লিংক আবার পাঠানো হয়েছে।'
                                : 'Verification email resent!',
                          });
                        } catch (err) {
                          setAuthFeedback({
                            type: 'error',
                            message: formatFirebaseErrorMessage(err, lang, 'auth'),
                          });
                        } finally {
                          setAuthBusy(false);
                        }
                      }}
                      className="inline-flex min-h-[34px] items-center gap-1.5 rounded-xl bg-amber-700 px-3 text-xs font-bold text-white hover:bg-amber-800"
                    >
                      <Mail className="h-3.5 w-3.5" />
                      <span>{tr.resendVerifyEmailBtn}</span>
                    </button>
                  )}
                  {onRefreshAuthUser && (
                    <button
                      type="button"
                      disabled={authBusy}
                      onClick={async () => {
                        setAuthBusy(true);
                        try {
                          await onRefreshAuthUser();
                        } finally {
                          setAuthBusy(false);
                        }
                      }}
                      className="inline-flex min-h-[34px] items-center gap-1.5 rounded-xl border border-amber-300 bg-white px-3 text-xs font-bold text-amber-900 hover:bg-amber-100"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      <span>{tr.refreshVerifyStatusBtn}</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Email & Password Sign-In / Sign-Up / Reset Password Form */}
        {!currentUser && (onSignInEmail || onSignUpEmail || onResetPassword) && (
          <div className="rounded-2xl border border-stone-200 bg-[#f8fbf9] p-4 space-y-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ['signin', tr.emailSignInTab],
                  ['signup', tr.emailSignUpTab],
                  ['forgot', tr.emailForgotTab],
                ] as const
              ).map(([tabKey, tabLabel]) => (
                <button
                  key={tabKey}
                  type="button"
                  onClick={() => {
                    setAuthTab(tabKey);
                    setAuthFeedback(null);
                    setProviderDisabledHelp(false);
                  }}
                  className={`min-h-[34px] rounded-xl px-3 text-xs font-bold transition-colors ${
                    authTab === tabKey
                      ? 'bg-[#14532d] text-white'
                      : 'border border-stone-200 bg-white text-stone-700 hover:bg-stone-50'
                  }`}
                >
                  {tabLabel}
                </button>
              ))}
            </div>

            {authTab === 'forgot' && (
              <p className="text-xs text-stone-600 leading-relaxed">
                {tr.forgotPasswordHint}
              </p>
            )}

            <form
              noValidate
              onSubmit={(e) => void handleEmailAuthSubmit(e)}
              className="grid grid-cols-1 gap-2.5 sm:grid-cols-2"
            >
              {authTab === 'signup' && (
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-semibold text-stone-700">
                    {tr.fullNameLabel}
                  </label>
                  <input
                    type="text"
                    required
                    value={authDisplayName}
                    onChange={(e) => setAuthDisplayName(e.target.value)}
                    placeholder={tr.namePh}
                    className="min-h-[40px] w-full rounded-xl border border-stone-300 bg-white px-3 text-sm focus:border-[#14532d] focus:outline-none"
                  />
                </div>
              )}

              <div className={authTab === 'forgot' ? 'sm:col-span-2' : ''}>
                <label className="mb-1 block text-xs font-semibold text-stone-700">
                  {authTab === 'forgot' ? tr.registeredEmailLabel : tr.emailLabel}
                </label>
                <input
                  ref={emailInputRef}
                  type="email"
                  required
                  value={authEmail}
                  onChange={(e) => setAuthEmail(e.target.value)}
                  placeholder="name@example.com"
                  className="min-h-[40px] w-full rounded-xl border border-stone-300 bg-white px-3 text-sm focus:border-[#14532d] focus:outline-none"
                />
              </div>

              {authTab !== 'forgot' && (
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-700">
                    {tr.passwordLabel}
                  </label>
                  <div className="relative">
                    <input
                      type={showAuthPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      value={authPassword}
                      onChange={(e) => setAuthPassword(e.target.value)}
                      placeholder="••••••"
                      className="min-h-[40px] w-full rounded-xl border border-stone-300 bg-white pr-10 pl-3 text-sm focus:border-[#14532d] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowAuthPassword((prev) => !prev)}
                      aria-label={
                        showAuthPassword ? 'Hide password' : 'Show password'
                      }
                      className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-lg p-1 text-stone-500 hover:bg-stone-100 hover:text-stone-800"
                    >
                      {showAuthPassword ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                  {authTab === 'signin' && onResetPassword && (
                    <div className="mt-1.5 flex justify-end">
                      <button
                        type="button"
                        onClick={() => {
                          setAuthTab('forgot');
                          setAuthFeedback(null);
                          setProviderDisabledHelp(false);
                          window.setTimeout(() => emailInputRef.current?.focus(), 0);
                        }}
                        className="text-xs font-bold text-[#14532d] underline-offset-4 hover:underline focus:outline-none focus:underline"
                      >
                        {tr.forgotPasswordLink}
                      </button>
                    </div>
                  )}
                </div>
              )}

              <div className="sm:col-span-2 flex flex-wrap items-center gap-2.5 pt-1">
                <button
                  type="submit"
                  disabled={authBusy}
                  className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#14532d] px-4 text-xs font-bold text-white hover:bg-[#0f4022] disabled:opacity-60"
                >
                  {authBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <Mail className="h-3.5 w-3.5" />
                  <span>
                    {authTab === 'signin'
                      ? tr.signInEmailBtn
                      : authTab === 'signup'
                        ? tr.createAccountBtn
                        : tr.sendResetEmailBtn}
                  </span>
                </button>

                {authTab === 'forgot' && (
                  <button
                    type="button"
                    disabled={authBusy}
                    onClick={() => {
                      setAuthTab('signin');
                      setAuthFeedback(null);
                    }}
                    className="inline-flex min-h-[42px] items-center rounded-xl border border-stone-300 bg-white px-4 text-xs font-bold text-stone-700 hover:bg-stone-50"
                  >
                    {tr.backToSignInBtn}
                  </button>
                )}
              </div>
            </form>
          </div>
        )}

        {authFeedback && (
          <div
            role="status"
            className={`space-y-2 rounded-2xl border px-3.5 py-3 text-xs ${
              authFeedback.type === 'success'
                ? 'border-[#14532d]/20 bg-[#eef6f1] text-[#14532d]'
                : 'border-red-200 bg-red-50 text-red-800'
            }`}
          >
            <div className="flex items-start gap-2 font-semibold">
              {authFeedback.type === 'success' ? (
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#14532d]" />
              ) : (
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />
              )}
              <span>{authFeedback.message}</span>
            </div>

            {providerDisabledHelp && authFeedback.type === 'error' && (
              <div className="rounded-xl border border-red-200/80 bg-white p-3 text-[11px] leading-relaxed text-stone-700">
                <p className="font-bold text-stone-900">
                  {lang === 'bn'
                    ? `Firebase Console-এ Email/Password চালু করার ধাপ (${FIREBASE_PROJECT_ID}):`
                    : `How to enable Email/Password in Firebase Console (${FIREBASE_PROJECT_ID}):`}
                </p>
                <ol className="mt-1.5 list-decimal space-y-1 pl-4">
                  <li>
                    {lang === 'bn'
                      ? `Firebase Console খুলুন এবং প্রজেক্ট "${FIREBASE_PROJECT_ID}" নির্বাচন করুন।`
                      : `Open Firebase Console and verify project "${FIREBASE_PROJECT_ID}" is selected.`}
                  </li>
                  <li>
                    {lang === 'bn'
                      ? 'Authentication → Sign-in method → Email/Password-এ গিয়ে Enable অন করে Save করুন।'
                      : 'Go to Authentication → Sign-in method → Email/Password, toggle Enable on, and click Save.'}
                  </li>
                  <li>
                    {lang === 'bn'
                      ? 'Authentication → Settings → User actions-এ "Enable create (sign-up)" চালু আছে কিনা দেখে Save করুন।'
                      : 'Check Authentication → Settings → User actions and confirm "Enable create (sign-up)" is enabled.'}
                  </li>
                </ol>
              </div>
            )}
          </div>
        )}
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

      {/* Saved Favorites Quick Access */}
      {favorites.length > 0 && (
        <section className="space-y-3 rounded-3xl border border-stone-200/90 bg-white p-5 shadow-2xs">
          <div className="flex items-center gap-2">
            <Heart className="h-4 w-4 fill-red-500 text-red-500" />
            <h3 className="font-display text-base font-bold text-stone-900">
              {tr.favoritesTitle} ({favorites.length})
            </h3>
          </div>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {favorites.slice(0, 8).map((fav) => (
              <button
                key={fav.id}
                type="button"
                onClick={() => onOpenShop?.(fav.shopId)}
                className="flex items-center gap-3 rounded-2xl border border-stone-200 bg-[#f8fbf9] p-2.5 text-left hover:border-[#14532d]/40"
              >
                {fav.imageUrl ? (
                  <img
                    src={fav.imageUrl}
                    alt={fav.title}
                    referrerPolicy="no-referrer"
                    className="h-11 w-11 shrink-0 rounded-xl object-cover bg-white"
                  />
                ) : (
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#eef6f1] text-[#14532d]">
                    <Heart className="h-4 w-4" />
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-bold text-stone-900">
                    {fav.title}
                  </p>
                  {fav.subtitle && (
                    <p className="truncate text-[11px] text-stone-500">
                      {fav.subtitle}
                    </p>
                  )}
                </div>
                <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[#14532d]" />
              </button>
            ))}
          </div>
        </section>
      )}

      {/* 4. Quick Links: Orders, My Ride Bookings, Shopkeeper Portal & Admin Console */}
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
            onClick={() => onOpenRides('history')}
            className="flex items-center justify-between gap-3 rounded-2xl border border-stone-200 bg-white p-4 text-left shadow-2xs transition-all hover:border-[#14532d]/45"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#eef6f1] text-[#14532d]">
                <Car className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-bold text-stone-900">
                  {lang === 'bn' ? 'আমার রাইড বুকিং' : 'My Ride Bookings'}
                </p>
                <p className="line-clamp-1 text-xs text-stone-500">
                  {lang === 'bn'
                    ? 'পূর্বের ও লাইভ রাইড স্ট্যাটাস দেখুন'
                    : 'View active trips, driver details & ride history'}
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
