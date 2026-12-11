import { useEffect, useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import {
  Camera,
  Car,
  CheckCircle2,
  Clock,
  FileCheck2,
  Loader2,
  MapPin,
  Phone,
  Power,
  ShieldAlert,
  ShieldCheck,
  User as UserIcon,
  XCircle,
} from 'lucide-react';
import {
  formatFirebaseErrorMessage,
  isStorageBucketMissingError,
} from '../../firebase';
import { getTranslator, translateRideStatus } from '../../i18n/translations';
import {
  deleteTransportAssetFromStorage,
  uploadTransportAssetToStorage,
  validateProductImageFile,
} from '../../services/storageService';
import { sendInAppNotificationSafe } from '../../services/marketplaceExtrasService';
import {
  acceptRideRequestByDriver,
  calculateDriverVehicleFare,
  saveDriverVehicleInFirestore,
  subscribeDriverAssignedRides,
  subscribeDriverOwnVehicles,
  subscribeMyDriverProfile,
  subscribeOpenRideRequestsForDriver,
  updateRideStatusByDriver,
  upsertDriverProfileInFirestore,
} from '../../services/transportService';
import {
  DriverProfile,
  DriverVehicle,
  Language,
  RideBooking,
  VehicleCategory,
} from '../../types/parchi';
import { compressImageFile, formatOrderDate } from '../../utils/helpers';
import { RideTrackingStepper } from './RideTrackingStepper';

interface DriverPortalScreenProps {
  lang: Language;
  currentUser: User | null;
  vehicleCategories: VehicleCategory[];
  onSignInGoogle: () => Promise<void>;
  onOpenProfile?: () => void;
  onRequestConfirm: (opts: {
    message: string;
    danger?: boolean;
    onConfirm: () => void;
  }) => void;
}

type DriverTab = 'requests' | 'trips' | 'profile';

export function DriverPortalScreen({
  lang,
  currentUser,
  vehicleCategories,
  onSignInGoogle,
  onOpenProfile,
  onRequestConfirm,
}: DriverPortalScreenProps) {
  const tr = getTranslator(lang);
  const [driverProfile, setDriverProfile] = useState<DriverProfile | null>(null);
  const [myVehicles, setMyVehicles] = useState<DriverVehicle[]>([]);
  const [openRequests, setOpenRequests] = useState<RideBooking[]>([]);
  const [assignedRides, setAssignedRides] = useState<RideBooking[]>([]);
  const [tab, setTab] = useState<DriverTab>('requests');

  // Registration / Edit form state
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [licenceNumber, setLicenceNumber] = useState('');
  const [vehicleType, setVehicleType] = useState('toto');
  const [profilePhotoUrl, setProfilePhotoUrl] = useState('');
  const [profilePhotoPath, setProfilePhotoPath] = useState('');
  const [licencePhotoUrl, setLicencePhotoUrl] = useState('');
  const [licencePhotoPath, setLicencePhotoPath] = useState('');

  // Primary vehicle form state
  const [modelName, setModelName] = useState('');
  const [regNumber, setRegNumber] = useState('');
  const [seats, setSeats] = useState(4);
  const [vehiclePhotoUrl, setVehiclePhotoUrl] = useState('');
  const [vehiclePhotoPath, setVehiclePhotoPath] = useState('');
  // Optional driver fare overrides & extra charges
  const [customBaseFareInput, setCustomBaseFareInput] = useState('');
  const [customPerKmInput, setCustomPerKmInput] = useState('');
  const [customMinFareInput, setCustomMinFareInput] = useState('');
  const [extraChargeInput, setExtraChargeInput] = useState('');
  const [extraChargeLabelInput, setExtraChargeLabelInput] = useState('');

  const [uploadingField, setUploadingField] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  useEffect(() => {
    if (!currentUser) {
      setDriverProfile(null);
      setMyVehicles([]);
      setOpenRequests([]);
      setAssignedRides([]);
      return;
    }

    const unsubProfile = subscribeMyDriverProfile(currentUser.uid, (prof) => {
      setDriverProfile(prof);
      if (prof) {
        setFullName(prof.fullName);
        setPhone(prof.phone);
        setLicenceNumber(prof.licenceNumber);
        setVehicleType(prof.vehicleType);
        setProfilePhotoUrl(prof.profilePhotoUrl || '');
        setProfilePhotoPath(prof.profilePhotoStoragePath || '');
        setLicencePhotoUrl(prof.licencePhotoUrl || '');
        setLicencePhotoPath(prof.licencePhotoStoragePath || '');
      } else {
        setFullName((prev) => prev || currentUser.displayName || '');
      }
    });

    const unsubVehicles = subscribeDriverOwnVehicles(
      currentUser.uid,
      (list) => {
        setMyVehicles(list);
        const first = list[0];
        if (first) {
          setModelName(first.modelName);
          setRegNumber(first.regNumber);
          setSeats(first.seats);
          setVehiclePhotoUrl(first.photoUrl || '');
          setVehiclePhotoPath(first.photoStoragePath || '');
          setCustomBaseFareInput(
            typeof first.customBaseFare === 'number' ? String(first.customBaseFare) : ''
          );
          setCustomPerKmInput(
            typeof first.customPerKmRate === 'number' ? String(first.customPerKmRate) : ''
          );
          setCustomMinFareInput(
            typeof first.customMinimumFare === 'number' ? String(first.customMinimumFare) : ''
          );
          setExtraChargeInput(
            typeof first.extraChargeAmount === 'number' ? String(first.extraChargeAmount) : ''
          );
          setExtraChargeLabelInput(first.extraChargeLabel || '');
        }
      }
    );

    const unsubAssigned = subscribeDriverAssignedRides(
      currentUser.uid,
      (list) => setAssignedRides(list),
      (err) =>
        setBanner({
          type: 'error',
          message: formatFirebaseErrorMessage(err, lang, 'read'),
        })
    );

    return () => {
      unsubProfile();
      unsubVehicles();
      unsubAssigned();
    };
  }, [currentUser, lang]);

  // Only approved drivers can query open requested bookings (enforced by Firestore rules)
  useEffect(() => {
    if (!currentUser || driverProfile?.approvalStatus !== 'approved') {
      setOpenRequests([]);
      return;
    }
    const unsub = subscribeOpenRideRequestsForDriver(
      (list) => setOpenRequests(list),
      (err) =>
        setBanner({
          type: 'error',
          message: formatFirebaseErrorMessage(err, lang, 'read'),
        })
    );
    return unsub;
  }, [currentUser, driverProfile?.approvalStatus, lang]);

  // Default new drivers straight to Profile & Vehicle registration tab
  useEffect(() => {
    if (currentUser && driverProfile === null) {
      setTab('profile');
    }
  }, [currentUser, driverProfile]);

  const primaryVehicle = myVehicles[0] || null;

  const matchingRequests = useMemo(() => {
    if (!driverProfile) return [];
    return openRequests.filter((r) => {
      if (r.vehicleType !== driverProfile.vehicleType) return false;
      if (
        r.requestedVehicleId &&
        primaryVehicle &&
        r.requestedVehicleId !== primaryVehicle.id
      ) {
        return false;
      }
      return true;
    });
  }, [openRequests, driverProfile, primaryVehicle]);

  const completedRides = useMemo(
    () => assignedRides.filter((r) => r.status === 'completed'),
    [assignedRides]
  );

  const totalEarnings = useMemo(
    () => completedRides.reduce((sum, r) => sum + Number(r.estimatedFare || 0), 0),
    [completedRides]
  );

  async function handleUploadImage(
    file: File | undefined,
    kind: 'driver_profile' | 'driver_licence' | 'vehicle_photo'
  ) {
    if (!file || !currentUser) return;
    const errMsg = validateProductImageFile(file, lang);
    if (errMsg) {
      setBanner({ type: 'error', message: errMsg });
      return;
    }

    setUploadingField(kind);
    setBanner(null);
    const vehicleId =
      primaryVehicle?.id || `veh_${currentUser.uid.slice(0, 20)}`;

    try {
      const uploaded = await uploadTransportAssetToStorage({
        file,
        kind,
        driverUid: currentUser.uid,
        vehicleId,
        lang,
      });

      if (kind === 'driver_profile') {
        if (profilePhotoPath) void deleteTransportAssetFromStorage(profilePhotoPath);
        setProfilePhotoUrl(uploaded.url);
        setProfilePhotoPath(uploaded.storagePath);
      } else if (kind === 'driver_licence') {
        if (licencePhotoPath) void deleteTransportAssetFromStorage(licencePhotoPath);
        setLicencePhotoUrl(uploaded.url);
        setLicencePhotoPath(uploaded.storagePath);
      } else {
        if (vehiclePhotoPath) void deleteTransportAssetFromStorage(vehiclePhotoPath);
        setVehiclePhotoUrl(uploaded.url);
        setVehiclePhotoPath(uploaded.storagePath);
      }
    } catch (err) {
      if (isStorageBucketMissingError(err)) {
        try {
          const compact = await compressImageFile(file, 480, 0.72);
          if (kind === 'driver_profile') {
            setProfilePhotoUrl(compact);
            setProfilePhotoPath('');
          } else if (kind === 'driver_licence') {
            setLicencePhotoUrl(compact);
            setLicencePhotoPath('');
          } else {
            setVehiclePhotoUrl(compact);
            setVehiclePhotoPath('');
          }
          setBanner({
            type: 'success',
            message:
              lang === 'bn'
                ? 'ছবি কম্প্যাক্ট মোডে প্রস্তুত হয়েছে — এখন প্রোফাইল সেভ করুন।'
                : 'Photo compressed and attached cleanly — click Save Driver Profile below.',
          });
        } catch (compErr) {
          setBanner({
            type: 'error',
            message: formatFirebaseErrorMessage(compErr, lang, 'upload'),
          });
        }
      } else {
        setBanner({
          type: 'error',
          message: formatFirebaseErrorMessage(err, lang, 'upload'),
        });
      }
    } finally {
      setUploadingField(null);
    }
  }

  async function handleSaveRegistration(e: React.FormEvent) {
    e.preventDefault();
    if (!currentUser) return;

    const cleanName = fullName.trim();
    const cleanPhone = phone.replace(/\D/g, '');
    const cleanLicence = licenceNumber.trim();
    const cleanModel = modelName.trim();
    const cleanReg = regNumber.trim().toUpperCase();

    if (!cleanName || !/^\d{10}$/.test(cleanPhone) || cleanLicence.length < 3) {
      setBanner({
        type: 'error',
        message:
          lang === 'bn'
            ? 'সঠিক নাম, ১০ সংখ্যার মোবাইল নম্বর এবং ড্রাইভিং লাইসেন্স নম্বর দিন।'
            : 'Please enter full name, a valid 10-digit phone number, and your driving licence number.',
      });
      return;
    }
    if (!cleanModel || cleanReg.length < 2) {
      setBanner({
        type: 'error',
        message:
          lang === 'bn'
            ? 'গাড়ির মডেল এবং রেজিস্ট্রেশন নম্বর দিন।'
            : 'Please enter your vehicle model name and registration plate number.',
      });
      return;
    }

    setBusy(true);
    setBanner(null);
    try {
      const resubmitDriver = driverProfile?.approvalStatus === 'rejected';
      await upsertDriverProfileInFirestore(
        {
          uid: currentUser.uid,
          fullName: cleanName,
          phone: cleanPhone,
          email: currentUser.email || '',
          profilePhotoUrl,
          profilePhotoStoragePath: profilePhotoPath,
          licenceNumber: cleanLicence,
          licencePhotoUrl,
          licencePhotoStoragePath: licencePhotoPath,
          vehicleType,
          isOnline: resubmitDriver ? false : (driverProfile?.isOnline ?? false),
        },
        Boolean(driverProfile),
        resubmitDriver
      );

      const parsedBase = customBaseFareInput.trim() ? Number(customBaseFareInput) : undefined;
      const parsedPerKm = customPerKmInput.trim() ? Number(customPerKmInput) : undefined;
      const parsedMin = customMinFareInput.trim() ? Number(customMinFareInput) : undefined;
      const parsedExtra = extraChargeInput.trim() ? Number(extraChargeInput) : undefined;

      const vehId =
        primaryVehicle?.id || `veh_${currentUser.uid.slice(0, 20)}`;
      const resubmitVehicle = primaryVehicle?.approvalStatus === 'rejected';
      await saveDriverVehicleInFirestore(
        {
          id: vehId,
          driverUid: currentUser.uid,
          driverDisplayName: cleanName,
          driverPhone: cleanPhone,
          driverPhotoUrl: profilePhotoUrl,
          vehicleType,
          modelName: cleanModel,
          regNumber: cleanReg,
          seats: Math.max(1, Math.min(25, seats)),
          photoUrl: vehiclePhotoUrl,
          photoStoragePath: vehiclePhotoPath,
          customBaseFare: Number.isFinite(parsedBase) ? parsedBase : undefined,
          customPerKmRate: Number.isFinite(parsedPerKm) ? parsedPerKm : undefined,
          customMinimumFare: Number.isFinite(parsedMin) ? parsedMin : undefined,
          extraChargeAmount: Number.isFinite(parsedExtra) ? parsedExtra : undefined,
          extraChargeLabel: extraChargeLabelInput.trim() || undefined,
          isAvailable: resubmitVehicle ? false : Boolean(driverProfile?.isOnline),
        },
        Boolean(primaryVehicle),
        resubmitVehicle
      );

      setBanner({
        type: 'success',
        message: driverProfile
          ? lang === 'bn'
            ? 'ড্রাইভার প্রোফাইল এবং গাড়ির তথ্য আপডেট হয়েছে!'
            : 'Driver profile & vehicle details updated!'
          : lang === 'bn'
            ? 'নিবন্ধন জমা হয়েছে! অ্যাডমিন অনুমোদনের পর আপনি রাইড গ্রহণ করতে পারবেন।'
            : 'Driver registration submitted! Once approved by the Owner/Admin, you can go Online and accept rides.',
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

  async function handleToggleOnline() {
    if (!currentUser || !driverProfile || !primaryVehicle) return;
    if (driverProfile.approvalStatus !== 'approved') {
      setBanner({
        type: 'error',
        message:
          lang === 'bn'
            ? 'অনলাইন হতে হলে আগে অ্যাডমিন অনুমোদন প্রয়োজন।'
            : 'Your driver account must be approved by the Admin before going Online.',
      });
      return;
    }
    if (primaryVehicle.approvalStatus !== 'approved') {
      setBanner({
        type: 'error',
        message:
          lang === 'bn'
            ? `আপনার গাড়ি (${primaryVehicle.regNumber}) এখনও অ্যাডমিন অনুমোদিত হয়নি।`
            : `Your vehicle (${primaryVehicle.regNumber}) must be approved by the Super Admin before going Online.`,
      });
      return;
    }

    const nextOnline = !driverProfile.isOnline;
    setBusy(true);
    try {
      await upsertDriverProfileInFirestore(
        {
          ...driverProfile,
          isOnline: nextOnline,
        },
        true
      );
      await saveDriverVehicleInFirestore(
        {
          ...primaryVehicle,
          driverPhone: primaryVehicle.driverPhone || driverProfile.phone,
          isAvailable: nextOnline,
        },
        true
      );
      setBanner({
        type: 'success',
        message: nextOnline
          ? lang === 'bn'
            ? 'আপনি এখন অনলাইন — ক্রেতারা আপনার গাড়ি দেখতে পারবেন।'
            : 'You are now ONLINE — customers can see your vehicle and send ride requests.'
          : lang === 'bn'
            ? 'আপনি এখন অফলাইন।'
            : 'You are now OFFLINE.',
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

  async function handleAcceptRide(ride: RideBooking) {
    if (!driverProfile || !primaryVehicle || !currentUser) return;
    setBusy(true);
    setBanner(null);
    try {
      await acceptRideRequestByDriver(ride.bookingId, driverProfile, primaryVehicle);
      void sendInAppNotificationSafe({
        recipientUid: ride.customerUid,
        actorUid: currentUser.uid,
        category: 'ride',
        title: `Driver Accepted: ${driverProfile.fullName}`,
        titleBn: `ড্রাইভার রাইড গ্রহণ করেছেন: ${driverProfile.fullName}`,
        message: `${primaryVehicle.modelName} (${primaryVehicle.regNumber}) accepted booking ${ride.bookingId}.`,
        messageBn: `${primaryVehicle.modelName} (${primaryVehicle.regNumber}) আপনার বুকিং ${ride.bookingId} গ্রহণ করেছেন।`,
        targetScreen: 'rides',
        targetEntityId: ride.bookingId,
      });
      setBanner({
        type: 'success',
        message:
          lang === 'bn'
            ? `রাইড ${ride.bookingId} গৃহীত হয়েছে! "আমার ট্রিপ" ট্যাবে স্ট্যাটাস আপডেট করুন।`
            : `Accepted ride ${ride.bookingId}! Progress the trip under Active & History.`,
      });
      setTab('trips');
    } catch (err) {
      setBanner({
        type: 'error',
        message: formatFirebaseErrorMessage(err, lang, 'write'),
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleProgressRide(
    ride: RideBooking,
    nextStatus: 'arriving' | 'started' | 'completed' | 'cancelled'
  ) {
    if (!currentUser) return;
    setBusy(true);
    setBanner(null);
    try {
      await updateRideStatusByDriver(ride.bookingId, nextStatus);
      void sendInAppNotificationSafe({
        recipientUid: ride.customerUid,
        actorUid: currentUser.uid,
        category: 'ride',
        title: `Ride ${translateRideStatus('en', nextStatus)}`,
        titleBn: `রাইড আপডেট: ${translateRideStatus('bn', nextStatus)}`,
        message: `Booking ${ride.bookingId} (${ride.pickupLocationName} → ${ride.destinationLocationName}) is now ${translateRideStatus('en', nextStatus)}.`,
        messageBn: `বুকিং ${ride.bookingId} এখন "${translateRideStatus('bn', nextStatus)}" পর্যায়ে আছে।`,
        targetScreen: 'rides',
        targetEntityId: ride.bookingId,
      });
      setBanner({
        type: 'success',
        message: `${ride.bookingId} → ${translateRideStatus(lang, nextStatus)}`,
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

  if (!currentUser) {
    return (
      <div className="mx-auto max-w-xl rounded-3xl border border-stone-200 bg-white p-8 text-center shadow-2xs">
        <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#eef6f1] text-[#14532d]">
          <Car className="h-6 w-6" />
        </div>
        <h2 className="font-display text-lg font-bold text-stone-900">
          {tr.driverPortalTitle}
        </h2>
        <p className="mt-1.5 text-xs leading-relaxed text-stone-600">
          {lang === 'bn'
            ? 'ড্রাইভার হিসেবে নিবন্ধন করতে বা রাইড রিকোয়েস্ট পেতে Google দিয়ে সাইন ইন করুন।'
            : 'Sign in with Google to register as a verified Toto, Auto, Car, or Van driver and manage rides.'}
        </p>
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
          <button
            type="button"
            onClick={onSignInGoogle}
            className="min-h-[44px] rounded-xl bg-[#14532d] px-6 text-xs font-bold text-white hover:bg-[#0f4022]"
          >
            {tr.signInGoogleBtn}
          </button>
          {onOpenProfile && (
            <button
              type="button"
              onClick={onOpenProfile}
              className="min-h-[44px] rounded-xl border border-stone-300 bg-white px-5 text-xs font-bold text-[#14532d] hover:bg-[#eef6f1]"
            >
              {tr.emailSignInTab} / {tr.forgotPasswordLink}
            </button>
          )}
        </div>
      </div>
    );
  }

  const approval = driverProfile?.approvalStatus || 'pending';

  return (
    <div className="space-y-5">
      {/* Driver Status Header */}
      <section className="rounded-3xl border border-stone-200/90 bg-white p-5 shadow-[0_2px_10px_rgba(17,28,22,0.04)]">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div className="flex items-center gap-3.5 min-w-0">
            {driverProfile?.profilePhotoUrl ? (
              <img
                src={driverProfile.profilePhotoUrl}
                alt={driverProfile.fullName}
                className="h-14 w-14 shrink-0 rounded-2xl border border-stone-200 object-cover"
              />
            ) : (
              <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-[#eef6f1] text-[#14532d]">
                <UserIcon className="h-7 w-7" />
              </div>
            )}
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
                {driverProfile ? (
                  approval === 'approved' ? (
                    <span className="inline-flex items-center gap-1 text-[#14532d]">
                      <ShieldCheck className="h-3.5 w-3.5" />
                      {lang === 'bn' ? 'অনুমোদিত ড্রাইভার' : 'APPROVED DRIVER'}
                    </span>
                  ) : approval === 'rejected' ? (
                    <span className="inline-flex items-center gap-1 text-red-700">
                      <XCircle className="h-3.5 w-3.5" />
                      {lang === 'bn' ? 'প্রত্যাখ্যাত' : 'REJECTED'}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-amber-700">
                      <Clock className="h-3.5 w-3.5" />
                      {lang === 'bn' ? 'অ্যাডমিন অনুমোদনের অপেক্ষায়' : 'PENDING ADMIN APPROVAL'}
                    </span>
                  )
                ) : (
                  <span className="text-stone-500">
                    {lang === 'bn' ? 'নতুন ড্রাইভার নিবন্ধন' : 'NEW DRIVER REGISTRATION'}
                  </span>
                )}
              </div>
              <h2 className="font-display truncate text-lg font-bold text-stone-900">
                {driverProfile?.fullName || currentUser.displayName || currentUser.email}
              </h2>
              <p className="font-mono-nums text-xs text-stone-500">
                {completedRides.length} {lang === 'bn' ? 'টি সম্পন্ন ট্রিপ' : 'completed rides'} ·{' '}
                ₹{totalEarnings} {lang === 'bn' ? 'মোট আয়' : 'earnings'}
              </p>
            </div>
          </div>

          {driverProfile && primaryVehicle && (
            <button
              type="button"
              disabled={busy || approval !== 'approved'}
              onClick={() => void handleToggleOnline()}
              className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl px-5 text-xs font-bold transition-colors disabled:opacity-50 ${
                driverProfile.isOnline
                  ? 'bg-[#14532d] text-white hover:bg-[#0f4022]'
                  : 'border border-stone-300 bg-white text-stone-700 hover:bg-stone-50'
              }`}
            >
              <Power className="h-4 w-4" />
              <span>
                {driverProfile.isOnline
                  ? lang === 'bn'
                    ? 'অনলাইন (চালু)'
                    : 'ONLINE · Accepting Rides'
                  : lang === 'bn'
                    ? 'অফলাইন (বন্ধ)'
                    : 'OFFLINE · Go Online'}
              </span>
            </button>
          )}
        </div>

        {driverProfile && approval !== 'approved' && (
          <div
            className={`mt-4 flex items-start gap-2 rounded-2xl border p-3 text-xs font-semibold ${
              approval === 'rejected'
                ? 'border-red-200 bg-red-50 text-red-800'
                : 'border-amber-200 bg-amber-50 text-amber-900'
            }`}
          >
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              {approval === 'rejected'
                ? `${
                    lang === 'bn' ? 'অনুমোদন বাতিল হয়েছে:' : 'Verification rejected:'
                  } ${driverProfile.rejectionReason || 'Please check documents and re-save to resubmit for approval.'}`
                : lang === 'bn'
                  ? 'আপনার ড্রাইভিং লাইসেন্স ও গাড়ির তথ্য যাচাইয়ের জন্য অ্যাডমিনের কাছে পাঠানো হয়েছে। অনুমোদন পেলে রাইড রিকোয়েস্ট দেখতে পাবেন।'
                  : 'Your driving licence & vehicle photos are under review by the Primary Super Admin. Incoming ride requests unlock immediately upon approval.'}
            </span>
          </div>
        )}

        {primaryVehicle && primaryVehicle.approvalStatus !== 'approved' && (
          <div
            className={`mt-2.5 flex items-start gap-2 rounded-2xl border p-3 text-xs font-semibold ${
              primaryVehicle.approvalStatus === 'rejected'
                ? 'border-red-200 bg-red-50 text-red-800'
                : 'border-amber-200 bg-amber-50 text-amber-900'
            }`}
          >
            <Car className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              {primaryVehicle.approvalStatus === 'rejected'
                ? `${
                    lang === 'bn' ? 'গাড়ির অনুমোদন বাতিল:' : 'Vehicle rejected:'
                  } ${primaryVehicle.rejectionReason || 'Please update vehicle details/photo and re-save.'}`
                : lang === 'bn'
                  ? `গাড়ি (${primaryVehicle.regNumber}) অ্যাডমিন অনুমোদনের অপেক্ষায় আছে।`
                  : `Vehicle (${primaryVehicle.regNumber}) is pending Super Admin approval before customers can select it.`}
            </span>
          </div>
        )}
      </section>

      {/* Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
        {(
          [
            [
              'requests',
              `${lang === 'bn' ? 'নতুন রাইড রিকোয়েস্ট' : 'Incoming Requests'} (${matchingRequests.length})`,
            ],
            [
              'trips',
              `${lang === 'bn' ? 'সক্রিয় ও ট্রিপ হিস্ট্রি' : 'Active & Trip History'} (${assignedRides.length})`,
            ],
            ['profile', lang === 'bn' ? 'প্রোফাইল ও গাড়ি' : 'Profile & Vehicle'],
          ] as [DriverTab, string][]
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`min-h-[40px] rounded-xl px-4 text-xs font-bold whitespace-nowrap ${
              tab === key
                ? 'bg-[#14532d] text-white'
                : 'border border-stone-200 bg-white text-stone-700 hover:bg-stone-50'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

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

      {/* TAB 1: INCOMING RIDE REQUESTS */}
      {tab === 'requests' && (
        <section className="space-y-3">
          {approval !== 'approved' ? (
            <div className="rounded-3xl border border-stone-200 bg-white p-8 text-center text-xs text-stone-600">
              {lang === 'bn'
                ? 'অ্যাডমিন আপনার ড্রাইভার প্রোফাইল ও গাড়ি অনুমোদন করার পর এখানে রাইড রিকোয়েস্ট আসবে।'
                : 'Incoming passenger ride requests appear here after the Admin approves your driver profile & vehicle.'}
            </div>
          ) : matchingRequests.length === 0 ? (
            <div className="rounded-3xl border border-stone-200 bg-white p-8 text-center text-xs text-stone-600">
              {lang === 'bn'
                ? 'এই মুহূর্তে আপনার গাড়ির ধরনে কোনো নতুন রাইড রিকোয়েস্ট নেই।'
                : 'No pending ride requests for your vehicle type right now. Keep Online toggled on!'}
            </div>
          ) : (
            matchingRequests.map((ride) => (
              <div
                key={ride.bookingId}
                className="rounded-3xl border border-stone-200/90 bg-white p-4 shadow-[0_2px_10px_rgba(17,28,22,0.04)] space-y-3 sm:p-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-mono-nums text-xs font-bold text-[#14532d]">
                      {ride.bookingId} · {ride.distanceKm} km · {ride.passengers}{' '}
                      {lang === 'bn' ? 'জন' : 'pax'}
                    </p>
                    <h3 className="font-display text-base font-bold text-stone-900">
                      {ride.customerName}
                    </h3>
                  </div>
                  <span className="font-mono-nums text-lg font-extrabold text-[#14532d]">
                    ₹{ride.estimatedFare}
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-2 rounded-2xl bg-[#f7faf8] p-3 text-xs sm:grid-cols-2">
                  <p>
                    <strong className="text-[#14532d]">
                      {lang === 'bn' ? 'পিকআপ:' : 'Pickup:'}
                    </strong>{' '}
                    {ride.pickupLocationName} ({ride.pickupAddress})
                  </p>
                  <p>
                    <strong className="text-amber-700">
                      {lang === 'bn' ? 'গন্তব্য:' : 'Drop:'}
                    </strong>{' '}
                    {ride.destinationLocationName} ({ride.destinationAddress})
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs text-stone-500">
                    {ride.scheduleMode === 'later' && ride.scheduledFor
                      ? `${lang === 'bn' ? 'সিডিউল:' : 'Scheduled:'} ${formatOrderDate(
                          ride.scheduledFor,
                          lang
                        )}`
                      : lang === 'bn'
                        ? 'এখনই পিকআপ'
                        : 'Immediate Pickup'}
                  </span>
                  <button
                    type="button"
                    disabled={busy || !primaryVehicle}
                    onClick={() => void handleAcceptRide(ride)}
                    className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#14532d] px-5 text-xs font-bold text-white hover:bg-[#0f4022] disabled:opacity-50"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    <span>
                      {lang === 'bn' ? 'রাইড গ্রহণ করুন' : 'Accept Ride'}
                    </span>
                  </button>
                </div>
              </div>
            ))
          )}
        </section>
      )}

      {/* TAB 2: ACTIVE & TRIP HISTORY */}
      {tab === 'trips' && (
        <section className="space-y-3">
          {assignedRides.length === 0 ? (
            <div className="rounded-3xl border border-stone-200 bg-white p-8 text-center text-xs text-stone-600">
              {lang === 'bn'
                ? 'এখনও কোনো ট্রিপ গ্রহণ করা হয়নি।'
                : 'No accepted or completed rides yet.'}
            </div>
          ) : (
            assignedRides.map((ride) => (
              <div
                key={ride.bookingId}
                className="rounded-3xl border border-stone-200/90 bg-white p-4 shadow-[0_2px_10px_rgba(17,28,22,0.04)] space-y-3 sm:p-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-mono-nums text-xs font-bold text-[#14532d]">
                      {ride.bookingId} · {ride.distanceKm} km
                    </p>
                    <h3 className="font-display text-base font-bold text-stone-900">
                      {ride.customerName} · {ride.customerPhone}
                    </h3>
                  </div>
                  <div className="flex items-center gap-2">
                    <a
                      href={`tel:+91${ride.customerPhone}`}
                      className="inline-flex min-h-[36px] items-center gap-1 rounded-xl border border-[#14532d] px-3 text-xs font-bold text-[#14532d]"
                    >
                      <Phone className="h-3.5 w-3.5" />
                      <span>{lang === 'bn' ? 'কল' : 'Call'}</span>
                    </a>
                    <span className="font-mono-nums text-base font-extrabold text-[#14532d]">
                      ₹{ride.estimatedFare}
                    </span>
                  </div>
                </div>

                <RideTrackingStepper lang={lang} status={ride.status} />

                <div className="grid grid-cols-1 gap-2 rounded-2xl bg-[#f7faf8] p-3 text-xs sm:grid-cols-2">
                  <p className="flex items-start gap-1.5">
                    <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#14532d]" />
                    <span>
                      <strong>{ride.pickupLocationName}</strong> — {ride.pickupAddress}
                    </span>
                  </p>
                  <p className="flex items-start gap-1.5">
                    <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                    <span>
                      <strong>{ride.destinationLocationName}</strong> —{' '}
                      {ride.destinationAddress}
                    </span>
                  </p>
                </div>

                {/* Driver Ride Status Action Controls */}
                {ride.status !== 'completed' && ride.status !== 'cancelled' && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <div className="flex flex-wrap gap-2">
                      {ride.status === 'accepted' && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void handleProgressRide(ride, 'arriving')
                          }
                          className="min-h-[38px] rounded-xl bg-[#14532d] px-4 text-xs font-bold text-white"
                        >
                          {lang === 'bn'
                            ? 'পিকআপের পথে (Arriving)'
                            : 'Mark Driver Arriving'}
                        </button>
                      )}
                      {(ride.status === 'accepted' ||
                        ride.status === 'arriving') && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void handleProgressRide(ride, 'started')
                          }
                          className="min-h-[38px] rounded-xl bg-emerald-700 px-4 text-xs font-bold text-white"
                        >
                          {lang === 'bn' ? 'রাইড শুরু করুন' : 'Start Ride'}
                        </button>
                      )}
                      {ride.status === 'started' && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void handleProgressRide(ride, 'completed')
                          }
                          className="min-h-[38px] rounded-xl bg-[#14532d] px-4 text-xs font-bold text-white"
                        >
                          {lang === 'bn'
                            ? 'রাইড সম্পন্ন করুন'
                            : 'Complete Ride'}
                        </button>
                      )}
                    </div>

                    {ride.status !== 'started' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          onRequestConfirm({
                            message:
                              lang === 'bn'
                                ? 'এই রাইডটি বাতিল করবেন?'
                                : 'Cancel this assigned ride?',
                            danger: true,
                            onConfirm: () =>
                              void handleProgressRide(ride, 'cancelled'),
                          })
                        }
                        className="min-h-[36px] rounded-xl border border-red-200 bg-red-50 px-3 text-xs font-bold text-red-700"
                      >
                        {tr.cancel}
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))
          )}
        </section>
      )}

      {/* TAB 3: PROFILE & VEHICLE REGISTRATION */}
      {tab === 'profile' && (
        <form
          onSubmit={(e) => void handleSaveRegistration(e)}
          className="space-y-5 rounded-3xl border border-stone-200/90 bg-white p-5 shadow-[0_2px_10px_rgba(17,28,22,0.04)]"
        >
          <div>
            <h3 className="font-display text-base font-bold text-stone-900">
              {lang === 'bn'
                ? 'ড্রাইভার পরিচয় ও লাইসেন্স যাচাইকরণ'
                : 'Driver Identity & Licence Verification'}
            </h3>
            <p className="text-xs text-stone-500">
              {lang === 'bn'
                ? 'আপনার লাইসেন্সের ছবি কেবল অ্যাডমিন যাচাইয়ের জন্য দেখবেন — ক্রেতাদের কাছে গোপন থাকবে।'
                : 'Your licence number and verification photo are private to you and the Admin.'}
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-stone-700">
                {lang === 'bn' ? 'পূর্ণ নাম *' : 'Driver Full Name *'}
              </label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="min-h-[42px] w-full rounded-xl border border-stone-300 px-3 text-sm focus:border-[#14532d] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-stone-700">
                {lang === 'bn' ? 'মোবাইল নম্বর (১০ সংখ্যা) *' : 'Mobile Number (10 digits) *'}
              </label>
              <input
                type="tel"
                required
                inputMode="numeric"
                maxLength={10}
                value={phone}
                onChange={(e) =>
                  setPhone(e.target.value.replace(/\D/g, '').slice(0, 10))
                }
                className="font-mono-nums min-h-[42px] w-full rounded-xl border border-stone-300 px-3 text-sm focus:border-[#14532d] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-stone-700">
                {lang === 'bn' ? 'ড্রাইভিং লাইসেন্স নম্বর *' : 'Driving Licence Number *'}
              </label>
              <input
                type="text"
                required
                value={licenceNumber}
                onChange={(e) => setLicenceNumber(e.target.value.toUpperCase())}
                placeholder="WB-65-20210045123"
                className="font-mono-nums min-h-[42px] w-full rounded-xl border border-stone-300 px-3 text-sm focus:border-[#14532d] focus:outline-none"
              />
            </div>
          </div>

          {/* Photo Uploads: Driver Avatar + Licence Photo */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="rounded-2xl border border-stone-200 bg-[#f8faf8] p-3.5 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-stone-800">
                  {lang === 'bn' ? 'ড্রাইভারের প্রোফাইল ছবি' : 'Driver Profile Photo'}
                </span>
                {uploadingField === 'driver_profile' && (
                  <Loader2 className="h-4 w-4 animate-spin text-[#14532d]" />
                )}
              </div>
              {profilePhotoUrl && (
                <img
                  src={profilePhotoUrl}
                  alt="Driver preview"
                  className="h-24 w-24 rounded-xl border border-stone-200 object-cover"
                />
              )}
              <label className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-xl border border-[#14532d] bg-white px-3.5 text-xs font-bold text-[#14532d] hover:bg-[#eef6f1]">
                <Camera className="h-4 w-4" />
                <span>
                  {profilePhotoUrl
                    ? lang === 'bn'
                      ? 'প্রোফাইল ছবি বদলান'
                      : 'Change Photo'
                    : lang === 'bn'
                      ? 'প্রোফাইল ছবি আপলোড'
                      : 'Upload Driver Photo'}
                </span>
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) =>
                    void handleUploadImage(
                      e.target.files?.[0],
                      'driver_profile'
                    )
                  }
                />
              </label>
            </div>

            <div className="rounded-2xl border border-stone-200 bg-[#f8faf8] p-3.5 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-stone-800">
                  {lang === 'bn'
                    ? 'ড্রাইভিং লাইসেন্সের ছবি'
                    : 'Driving Licence Document Photo'}
                </span>
                {uploadingField === 'driver_licence' && (
                  <Loader2 className="h-4 w-4 animate-spin text-[#14532d]" />
                )}
              </div>
              {licencePhotoUrl && (
                <img
                  src={licencePhotoUrl}
                  alt="Licence preview"
                  className="h-24 w-36 rounded-xl border border-stone-200 object-cover"
                />
              )}
              <label className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-xl border border-[#14532d] bg-white px-3.5 text-xs font-bold text-[#14532d] hover:bg-[#eef6f1]">
                <FileCheck2 className="h-4 w-4" />
                <span>
                  {licencePhotoUrl
                    ? lang === 'bn'
                      ? 'লাইসেন্স বদলান'
                      : 'Replace Licence Photo'
                    : lang === 'bn'
                      ? 'লাইসেন্স আপলোড করুন'
                      : 'Upload Licence Photo'}
                </span>
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) =>
                    void handleUploadImage(
                      e.target.files?.[0],
                      'driver_licence'
                    )
                  }
                />
              </label>
            </div>
          </div>

          <hr className="border-stone-200" />

          {/* Vehicle Information */}
          <div>
            <h3 className="font-display text-base font-bold text-stone-900">
              {lang === 'bn'
                ? 'আপনার গাড়ির তথ্য ও আসল ছবি'
                : 'Vehicle Registration & Real Vehicle Photo'}
            </h3>
            <p className="text-xs text-stone-500">
              {lang === 'bn'
                ? 'ক্রেতারা বুকিংয়ের সময় আপনার আপলোড করা আসল গাড়ির ছবি ও নম্বর দেখতে পাবেন।'
                : 'Customers see your real vehicle photo, model, seats, and registration plate.'}
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <div>
              <label className="mb-1 block text-xs font-semibold text-stone-700">
                {lang === 'bn' ? 'গাড়ির ধরন *' : 'Vehicle Type *'}
              </label>
              <select
                value={vehicleType}
                onChange={(e) => setVehicleType(e.target.value)}
                className="min-h-[42px] w-full rounded-xl border border-stone-300 bg-white px-3 text-sm font-semibold focus:border-[#14532d] focus:outline-none"
              >
                {vehicleCategories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {lang === 'bn' && c.labelBn ? c.labelBn : c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-stone-700">
                {lang === 'bn' ? 'গাড়ির মডেল *' : 'Vehicle Model *'}
              </label>
              <input
                type="text"
                required
                value={modelName}
                onChange={(e) => setModelName(e.target.value)}
                placeholder="e.g., Bajaj RE / WagonR"
                className="min-h-[42px] w-full rounded-xl border border-stone-300 px-3 text-sm focus:border-[#14532d] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-stone-700">
                {lang === 'bn' ? 'রেজিস্ট্রেশন নম্বর *' : 'Reg Number *'}
              </label>
              <input
                type="text"
                required
                value={regNumber}
                onChange={(e) => setRegNumber(e.target.value.toUpperCase())}
                placeholder="WB 65 C 4812"
                className="font-mono-nums min-h-[42px] w-full rounded-xl border border-stone-300 px-3 text-sm focus:border-[#14532d] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-stone-700">
                {lang === 'bn' ? 'যাত্রী সিট সংখ্যা *' : 'Passenger Seats *'}
              </label>
              <input
                type="number"
                min={1}
                max={25}
                value={seats}
                onChange={(e) =>
                  setSeats(Math.max(1, Math.min(25, Number(e.target.value) || 4)))
                }
                className="font-mono-nums min-h-[42px] w-full rounded-xl border border-stone-300 px-3 text-sm focus:border-[#14532d] focus:outline-none"
              />
            </div>
          </div>

          <div className="rounded-2xl border border-stone-200 bg-[#f8faf8] p-3.5 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-stone-800">
                {lang === 'bn' ? 'আসল গাড়ির ছবি' : 'Real Vehicle Photo'}
              </span>
              {uploadingField === 'vehicle_photo' && (
                <Loader2 className="h-4 w-4 animate-spin text-[#14532d]" />
              )}
            </div>
            {vehiclePhotoUrl && (
              <img
                src={vehiclePhotoUrl}
                alt="Vehicle preview"
                className="h-32 w-48 rounded-xl border border-stone-200 object-cover"
              />
            )}
            <label className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-xl border border-[#14532d] bg-white px-3.5 text-xs font-bold text-[#14532d] hover:bg-[#eef6f1]">
              <Camera className="h-4 w-4" />
              <span>
                {vehiclePhotoUrl
                  ? lang === 'bn'
                    ? 'গাড়ির ছবি বদলান'
                    : 'Replace Vehicle Photo'
                  : lang === 'bn'
                    ? 'গাড়ির ছবি আপলোড করুন'
                    : 'Upload Vehicle Photo'}
              </span>
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) =>
                  void handleUploadImage(e.target.files?.[0], 'vehicle_photo')
                }
              />
            </label>
          </div>

          {/* Optional Custom Driver Pricing & Extra Charges */}
          {(() => {
            const activeCat =
              vehicleCategories.find((c) => c.id === vehicleType) ||
              vehicleCategories[0];
            const previewFare = activeCat
              ? calculateDriverVehicleFare(3, activeCat, {
                  customBaseFare: customBaseFareInput.trim()
                    ? Number(customBaseFareInput)
                    : undefined,
                  customPerKmRate: customPerKmInput.trim()
                    ? Number(customPerKmInput)
                    : undefined,
                  customMinimumFare: customMinFareInput.trim()
                    ? Number(customMinFareInput)
                    : undefined,
                  extraChargeAmount: extraChargeInput.trim()
                    ? Number(extraChargeInput)
                    : undefined,
                  extraChargeLabel: extraChargeLabelInput.trim() || undefined,
                })
              : null;

            return (
              <div className="rounded-2xl border border-stone-200 bg-[#f8faf8] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-bold text-stone-900">
                      {lang === 'bn'
                        ? 'নিজস্ব ভাড়ার হার ও অতিরিক্ত চার্জ (ঐচ্ছিক)'
                        : 'Optional Custom Fare Rates & Extra Charges'}
                    </h4>
                    <p className="text-[11px] text-stone-500">
                      {lang === 'bn'
                        ? 'খালি রাখলে স্ট্যান্ডার্ড ক্যাটাগরি ভাড়া প্রযোজ্য হবে।'
                        : 'Leave blank to use default category rates. Customers see your exact estimated fare when comparing drivers.'}
                    </p>
                  </div>
                  {previewFare && (
                    <span className="font-mono-nums rounded-lg bg-[#eef6f1] px-2.5 py-1 text-xs font-bold text-[#14532d]">
                      3 km Est: ₹{previewFare.estimatedFare}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-stone-600">
                      Base Fare (₹)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={50000}
                      value={customBaseFareInput}
                      onChange={(e) => setCustomBaseFareInput(e.target.value)}
                      placeholder={activeCat ? `Def: ₹${activeCat.baseFare}` : 'Default'}
                      className="font-mono-nums min-h-[38px] w-full rounded-xl border border-stone-300 bg-white px-2.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-stone-600">
                      Per Km (₹)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={5000}
                      value={customPerKmInput}
                      onChange={(e) => setCustomPerKmInput(e.target.value)}
                      placeholder={activeCat ? `Def: ₹${activeCat.perKmRate}` : 'Default'}
                      className="font-mono-nums min-h-[38px] w-full rounded-xl border border-stone-300 bg-white px-2.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-stone-600">
                      Min Fare (₹)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={50000}
                      value={customMinFareInput}
                      onChange={(e) => setCustomMinFareInput(e.target.value)}
                      placeholder={activeCat ? `Def: ₹${activeCat.minimumFare}` : 'Default'}
                      className="font-mono-nums min-h-[38px] w-full rounded-xl border border-stone-300 bg-white px-2.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-stone-600">
                      Extra Charge (₹)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={20000}
                      value={extraChargeInput}
                      onChange={(e) => setExtraChargeInput(e.target.value)}
                      placeholder="0"
                      className="font-mono-nums min-h-[38px] w-full rounded-xl border border-stone-300 bg-white px-2.5 text-xs"
                    />
                  </div>
                  <div className="col-span-2 sm:col-span-1">
                    <label className="mb-1 block text-[11px] font-semibold text-stone-600">
                      Extra Reason
                    </label>
                    <input
                      type="text"
                      maxLength={80}
                      value={extraChargeLabelInput}
                      onChange={(e) => setExtraChargeLabelInput(e.target.value)}
                      placeholder="Luggage / Night"
                      className="min-h-[38px] w-full rounded-xl border border-stone-300 bg-white px-2.5 text-xs"
                    />
                  </div>
                </div>
              </div>
            );
          })()}

          <button
            type="submit"
            disabled={busy || Boolean(uploadingField)}
            className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-2xl bg-[#14532d] px-6 text-sm font-bold text-white hover:bg-[#0f4022] disabled:opacity-55"
          >
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            <span>
              {driverProfile
                ? lang === 'bn'
                  ? 'ড্রাইভার ও গাড়ির তথ্য আপডেট করুন'
                  : 'Update Driver & Vehicle Profile'
                : lang === 'bn'
                  ? 'ড্রাইভার নিবন্ধন জমা দিন'
                  : 'Submit Driver Registration'}
            </span>
          </button>
        </form>
      )}
    </div>
  );
}
