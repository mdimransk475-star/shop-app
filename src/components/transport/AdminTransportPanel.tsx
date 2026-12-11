import { useEffect, useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import {
  AlertTriangle,
  Camera,
  Car,
  CheckCircle2,
  Clock,
  Eye,
  Loader2,
  Phone,
  Plus,
  Save,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  User as UserIcon,
  X,
  XCircle,
} from 'lucide-react';
import {
  DEFAULT_VEHICLE_CATEGORIES,
  RIDE_STATUS_FLOW,
} from '../../config/appConfig';
import {
  APP_ADMIN_EMAIL,
  formatFirebaseErrorMessage,
  isPrimaryAdminUser,
  isStorageBucketMissingError,
} from '../../firebase';
import { translateRideStatus } from '../../i18n/translations';
import {
  uploadTransportAssetToStorage,
  validateProductImageFile,
} from '../../services/storageService';
import {
  deleteDriverVehicleInFirestore,
  deleteRideBookingInFirestore,
  deleteVehicleCategoryInFirestore,
  saveTransportSettingsInFirestore,
  saveVehicleCategoryInFirestore,
  subscribeAllDriversForAdmin,
  subscribeAllRideBookingsForAdmin,
  subscribeAllVehiclesForAdmin,
  updateDriverApprovalByAdmin,
  updateRideByAdminInFirestore,
  updateVehicleApprovalByAdmin,
} from '../../services/transportService';
import {
  CancelCutoffStage,
  DriverProfile,
  DriverVehicle,
  Language,
  RideBooking,
  RideBookingStatus,
  TransportSettings,
  VehicleCategory,
} from '../../types/parchi';
import { compressImageFile, formatOrderDate } from '../../utils/helpers';

interface AdminTransportPanelProps {
  lang: Language;
  currentUser: User | null;
  transportSettings: TransportSettings;
  vehicleCategories: VehicleCategory[];
  drivers?: DriverProfile[];
  vehicles?: DriverVehicle[];
  onRequestConfirm: (opts: {
    message: string;
    danger?: boolean;
    onConfirm: () => void;
  }) => void;
}

type TransportAdminSubTab = 'drivers' | 'categories' | 'bookings' | 'rules';

interface RejectTarget {
  kind: 'driver' | 'vehicle';
  id: string;
  label: string;
}

interface PreviewPhoto {
  title: string;
  url: string;
}

const REJECT_PRESETS_DRIVER = [
  'Driving licence number or photo is unclear',
  'Driver profile details are incomplete',
  'Contact phone number could not be verified',
];

const REJECT_PRESETS_VEHICLE = [
  'Vehicle registration number is unclear or invalid',
  'Real vehicle photo is missing or blurry',
  'Vehicle category or seat capacity mismatch',
];

export function AdminTransportPanel({
  lang,
  currentUser,
  transportSettings,
  vehicleCategories,
  drivers: externalDrivers,
  vehicles: externalVehicles,
  onRequestConfirm,
}: AdminTransportPanelProps) {
  const isPrimaryOwner = isPrimaryAdminUser(currentUser);
  const [subTab, setSubTab] = useState<TransportAdminSubTab>('drivers');
  const [internalDrivers, setInternalDrivers] = useState<DriverProfile[]>([]);
  const [internalVehicles, setInternalVehicles] = useState<DriverVehicle[]>([]);
  const drivers = externalDrivers ?? internalDrivers;
  const vehicles = externalVehicles ?? internalVehicles;
  const [bookings, setBookings] = useState<RideBooking[]>([]);
  const [bookingFilter, setBookingFilter] = useState<
    'all' | 'active' | 'completed' | 'cancelled'
  >('all');

  const [rejectTarget, setRejectTarget] = useState<RejectTarget | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [previewPhoto, setPreviewPhoto] = useState<PreviewPhoto | null>(null);

  const [draftSettings, setDraftSettings] =
    useState<TransportSettings>(transportSettings);
  const [categoryEdits, setCategoryEdits] = useState<
    Record<string, VehicleCategory>
  >({});

  // New vehicle category quick creator
  const [newCatName, setNewCatName] = useState('');
  const [newCatNameBn, setNewCatNameBn] = useState('');
  const [newCatBase, setNewCatBase] = useState(40);
  const [newCatPerKm, setNewCatPerKm] = useState(14);
  const [newCatMin, setNewCatMin] = useState(50);
  const [newCatSeats, setNewCatSeats] = useState(4);

  const [busyId, setBusyId] = useState<string | null>(null);
  const [banner, setBanner] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  useEffect(() => {
    setDraftSettings(transportSettings);
  }, [transportSettings]);

  useEffect(() => {
    const map: Record<string, VehicleCategory> = {};
    for (const c of vehicleCategories) {
      map[c.id] = { ...c };
    }
    setCategoryEdits(map);
  }, [vehicleCategories]);

  useEffect(() => {
    const u1 = externalDrivers
      ? undefined
      : subscribeAllDriversForAdmin(
          (list) => setInternalDrivers(list),
          (err) =>
            setBanner({
              type: 'error',
              message: formatFirebaseErrorMessage(err, lang, 'read'),
            })
        );
    const u2 = externalVehicles
      ? undefined
      : subscribeAllVehiclesForAdmin(
          (list) => setInternalVehicles(list),
          (err) =>
            setBanner({
              type: 'error',
              message: formatFirebaseErrorMessage(err, lang, 'read'),
            })
        );
    const u3 = subscribeAllRideBookingsForAdmin(
      (list) => setBookings(list),
      (err) =>
        setBanner({
          type: 'error',
          message: formatFirebaseErrorMessage(err, lang, 'read'),
        })
    );
    return () => {
      if (u1) u1();
      if (u2) u2();
      u3();
    };
  }, [lang, externalDrivers, externalVehicles]);

  // Categorized driver & vehicle lists (Pending / Approved / Rejected)
  const pendingDrivers = useMemo(
    () => drivers.filter((d) => d.approvalStatus === 'pending'),
    [drivers]
  );
  const approvedDrivers = useMemo(
    () => drivers.filter((d) => d.approvalStatus === 'approved'),
    [drivers]
  );
  const rejectedDrivers = useMemo(
    () => drivers.filter((d) => d.approvalStatus === 'rejected'),
    [drivers]
  );

  const pendingVehicles = useMemo(
    () => vehicles.filter((v) => v.approvalStatus === 'pending'),
    [vehicles]
  );
  const approvedVehicles = useMemo(
    () => vehicles.filter((v) => v.approvalStatus === 'approved'),
    [vehicles]
  );
  const rejectedVehicles = useMemo(
    () => vehicles.filter((v) => v.approvalStatus === 'rejected'),
    [vehicles]
  );

  const vehiclesByDriverUid = useMemo(() => {
    const map = new Map<string, DriverVehicle[]>();
    for (const v of vehicles) {
      const arr = map.get(v.driverUid) || [];
      arr.push(v);
      map.set(v.driverUid, arr);
    }
    return map;
  }, [vehicles]);

  const stats = useMemo(() => {
    const active = bookings.filter(
      (b) => b.status !== 'completed' && b.status !== 'cancelled'
    ).length;
    const completed = bookings.filter((b) => b.status === 'completed').length;
    const cancelled = bookings.filter((b) => b.status === 'cancelled').length;
    const revenue = bookings
      .filter((b) => b.status === 'completed')
      .reduce((sum, b) => sum + Number(b.estimatedFare || 0), 0);
    return { total: bookings.length, active, completed, cancelled, revenue };
  }, [bookings]);

  const filteredBookings = useMemo(() => {
    if (bookingFilter === 'active') {
      return bookings.filter(
        (b) => b.status !== 'completed' && b.status !== 'cancelled'
      );
    }
    if (bookingFilter === 'completed') {
      return bookings.filter((b) => b.status === 'completed');
    }
    if (bookingFilter === 'cancelled') {
      return bookings.filter((b) => b.status === 'cancelled');
    }
    return bookings;
  }, [bookings, bookingFilter]);

  async function handleApproveDriver(drv: DriverProfile) {
    if (!isPrimaryOwner) {
      setBanner({
        type: 'error',
        message: `Only the Primary Super Admin (${APP_ADMIN_EMAIL}) can approve drivers.`,
      });
      return;
    }
    setBusyId(`drv-${drv.uid}`);
    setBanner(null);
    try {
      await updateDriverApprovalByAdmin(drv.uid, 'approved', '');
      setBanner({
        type: 'success',
        message:
          lang === 'bn'
            ? `ড্রাইভার ${drv.fullName} অনুমোদিত হয়েছেন — এখন তিনি বুকিং গ্রহণ করতে পারবেন।`
            : `Approved driver "${drv.fullName}". They are now eligible to go Online and receive ride bookings.`,
      });
    } catch (err) {
      setBanner({
        type: 'error',
        message: formatFirebaseErrorMessage(err, lang, 'write'),
      });
    } finally {
      setBusyId(null);
    }
  }

  async function handleApproveVehicle(veh: DriverVehicle) {
    if (!isPrimaryOwner) {
      setBanner({
        type: 'error',
        message: `Only the Primary Super Admin (${APP_ADMIN_EMAIL}) can approve vehicles.`,
      });
      return;
    }
    setBusyId(`veh-${veh.id}`);
    setBanner(null);
    try {
      await updateVehicleApprovalByAdmin(veh.id, 'approved', '');
      setBanner({
        type: 'success',
        message:
          lang === 'bn'
            ? `গাড়ি ${veh.modelName} (${veh.regNumber}) অনুমোদিত হয়েছে।`
            : `Approved vehicle ${veh.modelName} (${veh.regNumber}).`,
      });
    } catch (err) {
      setBanner({
        type: 'error',
        message: formatFirebaseErrorMessage(err, lang, 'write'),
      });
    } finally {
      setBusyId(null);
    }
  }

  function openRejectModal(target: RejectTarget) {
    if (!isPrimaryOwner) {
      setBanner({
        type: 'error',
        message: `Only the Primary Super Admin (${APP_ADMIN_EMAIL}) can reject driver or vehicle applications.`,
      });
      return;
    }
    setRejectTarget(target);
    setRejectReason('');
  }

  async function handleConfirmReject(e: React.FormEvent) {
    e.preventDefault();
    if (!rejectTarget || !isPrimaryOwner) return;
    const cleanReason = rejectReason.trim();
    if (cleanReason.length < 3) {
      setBanner({
        type: 'error',
        message:
          lang === 'bn'
            ? 'বাতিল করার কারণ লিখুন (কমপক্ষে ৩ অক্ষর)।'
            : 'Please enter a rejection reason before confirming.',
      });
      return;
    }

    const opKey =
      rejectTarget.kind === 'driver'
        ? `drv-${rejectTarget.id}`
        : `veh-${rejectTarget.id}`;
    setBusyId(opKey);
    setBanner(null);

    try {
      if (rejectTarget.kind === 'driver') {
        await updateDriverApprovalByAdmin(
          rejectTarget.id,
          'rejected',
          cleanReason
        );
        setBanner({
          type: 'success',
          message:
            lang === 'bn'
              ? `ড্রাইভার ${rejectTarget.label} প্রত্যাখ্যাত হয়েছে: ${cleanReason}`
              : `Rejected driver "${rejectTarget.label}". Reason saved: ${cleanReason}`,
        });
      } else {
        await updateVehicleApprovalByAdmin(
          rejectTarget.id,
          'rejected',
          cleanReason
        );
        setBanner({
          type: 'success',
          message:
            lang === 'bn'
              ? `গাড়ি ${rejectTarget.label} প্রত্যাখ্যাত হয়েছে: ${cleanReason}`
              : `Rejected vehicle "${rejectTarget.label}". Reason saved: ${cleanReason}`,
        });
      }
      setRejectTarget(null);
      setRejectReason('');
    } catch (err) {
      setBanner({
        type: 'error',
        message: formatFirebaseErrorMessage(err, lang, 'write'),
      });
    } finally {
      setBusyId(null);
    }
  }

  async function handleSaveCategory(cat: VehicleCategory) {
    setBusyId(cat.id);
    setBanner(null);
    try {
      await saveVehicleCategoryInFirestore(cat);
      setBanner({
        type: 'success',
        message: `Saved vehicle category "${cat.name}" (₹${cat.baseFare} + ₹${cat.perKmRate}/km).`,
      });
    } catch (err) {
      setBanner({
        type: 'error',
        message: formatFirebaseErrorMessage(err, lang, 'write'),
      });
    } finally {
      setBusyId(null);
    }
  }

  async function handleUploadCategoryImage(catId: string, file?: File) {
    if (!file) return;
    const currentCat = categoryEdits[catId];
    if (!currentCat) return;
    const errMsg = validateProductImageFile(file, lang);
    if (errMsg) {
      setBanner({ type: 'error', message: errMsg });
      return;
    }
    setBusyId(`img-${catId}`);
    setBanner(null);
    try {
      const uploaded = await uploadTransportAssetToStorage({
        file,
        kind: 'category_photo',
        categoryId: catId,
        lang,
      });
      const updatedCat: VehicleCategory = {
        ...currentCat,
        imageUrl: uploaded.url,
        imageStoragePath: uploaded.storagePath,
      };
      setCategoryEdits((prev) => ({
        ...prev,
        [catId]: updatedCat,
      }));
      await saveVehicleCategoryInFirestore(updatedCat);
      setBanner({
        type: 'success',
        message: `Uploaded and saved photo for "${currentCat.name}" across the marketplace.`,
      });
    } catch (err) {
      if (isStorageBucketMissingError(err)) {
        try {
          const compact = await compressImageFile(file, 480, 0.72);
          const updatedCat: VehicleCategory = {
            ...currentCat,
            imageUrl: compact,
            imageStoragePath: '',
          };
          setCategoryEdits((prev) => ({
            ...prev,
            [catId]: updatedCat,
          }));
          await saveVehicleCategoryInFirestore(updatedCat);
          setBanner({
            type: 'success',
            message: `Saved compact photo for "${currentCat.name}".`,
          });
        } catch (saveErr) {
          setBanner({
            type: 'error',
            message: formatFirebaseErrorMessage(saveErr, lang, 'upload'),
          });
        }
      } else {
        setBanner({
          type: 'error',
          message: formatFirebaseErrorMessage(err, lang, 'upload'),
        });
      }
    } finally {
      setBusyId(null);
    }
  }

  async function handleAddCategory() {
    const clean = newCatName.trim();
    if (!clean) return;
    const id = clean.toLowerCase().replace(/[^a-z0-9]+/g, '_');
    setBusyId('new-cat');
    try {
      await saveVehicleCategoryInFirestore({
        id,
        name: clean,
        labelBn: newCatNameBn.trim(),
        description: `${clean} village passenger transport`,
        descriptionBn: '',
        imageUrl: DEFAULT_VEHICLE_CATEGORIES[0].imageUrl,
        imageStoragePath: '',
        baseFare: newCatBase,
        perKmRate: newCatPerKm,
        minimumFare: newCatMin,
        maxPassengers: newCatSeats,
        sortOrder: Object.keys(categoryEdits).length + 1,
        enabled: true,
      });
      setNewCatName('');
      setNewCatNameBn('');
      setBanner({ type: 'success', message: `Added "${clean}".` });
    } catch (err) {
      setBanner({
        type: 'error',
        message: formatFirebaseErrorMessage(err, lang, 'write'),
      });
    } finally {
      setBusyId(null);
    }
  }

  async function handleSaveSettings() {
    if (!currentUser) return;
    setBusyId('settings');
    try {
      await saveTransportSettingsInFirestore(draftSettings, currentUser.uid);
      setBanner({
        type: 'success',
        message:
          lang === 'bn'
            ? 'ট্রান্সপোর্ট নিয়ম ও সেটিংস সেভ হয়েছে।'
            : 'Transport settings & cancellation rules updated.',
      });
    } catch (err) {
      setBanner({
        type: 'error',
        message: formatFirebaseErrorMessage(err, lang, 'write'),
      });
    } finally {
      setBusyId(null);
    }
  }

  function renderDriverCard(drv: DriverProfile) {
    const linkedVehicles = vehiclesByDriverUid.get(drv.uid) || [];
    const isBusy = busyId === `drv-${drv.uid}`;

    return (
      <div
        key={drv.uid}
        className={`rounded-2xl border bg-white p-4 shadow-2xs space-y-3 ${
          drv.approvalStatus === 'pending'
            ? 'border-amber-300 bg-amber-50/20'
            : drv.approvalStatus === 'rejected'
              ? 'border-red-200'
              : 'border-stone-200'
        }`}
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-3 min-w-0 flex-1">
            {drv.profilePhotoUrl ? (
              <button
                type="button"
                onClick={() =>
                  setPreviewPhoto({
                    title: `${drv.fullName} — Driver Photo`,
                    url: drv.profilePhotoUrl!,
                  })
                }
                className="shrink-0 overflow-hidden rounded-xl border border-stone-200 focus:outline-none"
              >
                <img
                  src={drv.profilePhotoUrl}
                  alt={drv.fullName}
                  className="h-14 w-14 object-cover"
                />
              </button>
            ) : (
              <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-[#eef6f1] text-[#14532d]">
                <UserIcon className="h-6 w-6" />
              </div>
            )}

            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold uppercase">
                <span
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 ${
                    drv.approvalStatus === 'approved'
                      ? 'bg-[#eef6f1] text-[#14532d]'
                      : drv.approvalStatus === 'rejected'
                        ? 'bg-red-50 text-red-700'
                        : 'bg-amber-100 text-amber-900'
                  }`}
                >
                  {drv.approvalStatus === 'pending' && (
                    <Clock className="h-3 w-3" />
                  )}
                  {drv.approvalStatus === 'approved' && (
                    <CheckCircle2 className="h-3 w-3" />
                  )}
                  {drv.approvalStatus === 'rejected' && (
                    <XCircle className="h-3 w-3" />
                  )}
                  <span>{drv.approvalStatus}</span>
                </span>
                <span className="text-stone-500">
                  {drv.vehicleType} · {drv.isOnline ? 'ONLINE' : 'OFFLINE'}
                </span>
              </div>

              <h4 className="font-display text-base font-bold text-stone-900">
                {drv.fullName}
              </h4>

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-stone-600">
                <span className="inline-flex items-center gap-1 font-mono-nums font-semibold text-stone-800">
                  <Phone className="h-3 w-3 text-[#14532d]" />
                  {drv.phone}
                </span>
                {drv.email && <span className="truncate">{drv.email}</span>}
              </div>

              <p className="font-mono-nums text-xs text-stone-600">
                Licence No: <strong className="text-stone-900">{drv.licenceNumber}</strong>
                {drv.createdAt ? ` · Submitted ${formatOrderDate(drv.createdAt, lang)}` : ''}
              </p>

              {linkedVehicles.length > 0 && (
                <p className="text-xs text-stone-600">
                  Registered Vehicle:{' '}
                  <strong className="text-stone-900">
                    {linkedVehicles[0].modelName} ({linkedVehicles[0].regNumber})
                  </strong>{' '}
                  —{' '}
                  <span
                    className={
                      linkedVehicles[0].approvalStatus === 'approved'
                        ? 'font-bold text-[#14532d]'
                        : linkedVehicles[0].approvalStatus === 'rejected'
                          ? 'font-bold text-red-700'
                          : 'font-bold text-amber-700'
                    }
                  >
                    {linkedVehicles[0].approvalStatus.toUpperCase()}
                  </span>
                </p>
              )}

              {drv.licencePhotoUrl && (
                <div className="pt-1 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setPreviewPhoto({
                        title: `${drv.fullName} — Driving Licence (${drv.licenceNumber})`,
                        url: drv.licencePhotoUrl!,
                      })
                    }
                    className="inline-flex min-h-[32px] items-center gap-1.5 rounded-lg border border-[#14532d]/30 bg-[#eef6f1] px-2.5 text-[11px] font-bold text-[#14532d] hover:bg-[#dfeee4]"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    <span>View Licence Photo</span>
                  </button>
                </div>
              )}

              {drv.approvalStatus === 'rejected' && drv.rejectionReason && (
                <p className="mt-1 rounded-xl border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-800">
                  Rejection Reason: {drv.rejectionReason}
                </p>
              )}
            </div>
          </div>

          {/* Primary Super Admin Approval Action Controls */}
          {isPrimaryOwner && (
            <div className="grid grid-cols-2 gap-2 sm:flex sm:shrink-0 sm:items-center">
              {drv.approvalStatus !== 'approved' && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void handleApproveDriver(drv)}
                  className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl bg-[#14532d] px-4 text-xs font-extrabold uppercase tracking-wide text-white shadow-xs transition-colors hover:bg-[#0f4022] disabled:opacity-50"
                >
                  {isBusy ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="h-4 w-4" />
                  )}
                  <span>APPROVE</span>
                </button>
              )}
              {drv.approvalStatus !== 'rejected' && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() =>
                    openRejectModal({
                      kind: 'driver',
                      id: drv.uid,
                      label: drv.fullName,
                    })
                  }
                  className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-red-300 bg-red-50 px-4 text-xs font-extrabold uppercase tracking-wide text-red-700 transition-colors hover:bg-red-100 disabled:opacity-50"
                >
                  <XCircle className="h-4 w-4" />
                  <span>REJECT</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }

  function renderVehicleCard(veh: DriverVehicle) {
    const isBusy = busyId === `veh-${veh.id}`;
    return (
      <div
        key={veh.id}
        className={`rounded-2xl border bg-white p-4 shadow-2xs space-y-3 ${
          veh.approvalStatus === 'pending'
            ? 'border-amber-300 bg-amber-50/20'
            : veh.approvalStatus === 'rejected'
              ? 'border-red-200'
              : 'border-stone-200'
        }`}
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-3 min-w-0 flex-1">
            {veh.photoUrl ? (
              <button
                type="button"
                onClick={() =>
                  setPreviewPhoto({
                    title: `${veh.modelName} (${veh.regNumber})`,
                    url: veh.photoUrl!,
                  })
                }
                className="shrink-0 overflow-hidden rounded-xl border border-stone-200 focus:outline-none"
              >
                <img
                  src={veh.photoUrl}
                  alt={veh.modelName}
                  className="h-16 w-24 object-cover"
                />
              </button>
            ) : (
              <div className="flex h-16 w-24 shrink-0 items-center justify-center rounded-xl bg-[#eef6f1] text-[#14532d]">
                <Car className="h-6 w-6" />
              </div>
            )}

            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold uppercase">
                <span
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 ${
                    veh.approvalStatus === 'approved'
                      ? 'bg-[#eef6f1] text-[#14532d]'
                      : veh.approvalStatus === 'rejected'
                        ? 'bg-red-50 text-red-700'
                        : 'bg-amber-100 text-amber-900'
                  }`}
                >
                  {veh.approvalStatus === 'pending' && (
                    <Clock className="h-3 w-3" />
                  )}
                  {veh.approvalStatus === 'approved' && (
                    <CheckCircle2 className="h-3 w-3" />
                  )}
                  {veh.approvalStatus === 'rejected' && (
                    <XCircle className="h-3 w-3" />
                  )}
                  <span>{veh.approvalStatus}</span>
                </span>
                <span className="text-stone-500">
                  {veh.vehicleType} · {veh.isAvailable ? 'ONLINE' : 'OFFLINE'}
                </span>
              </div>

              <h4 className="font-display text-base font-bold text-stone-900">
                {veh.modelName} —{' '}
                <span className="font-mono-nums text-[#14532d]">
                  {veh.regNumber}
                </span>
              </h4>

              <p className="text-xs text-stone-600">
                Driver: <strong className="text-stone-900">{veh.driverDisplayName}</strong> ·{' '}
                {veh.seats} seats
                {veh.createdAt ? ` · Submitted ${formatOrderDate(veh.createdAt, lang)}` : ''}
              </p>

              {veh.approvalStatus === 'rejected' && veh.rejectionReason && (
                <p className="mt-1 rounded-xl border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-800">
                  Rejection Reason: {veh.rejectionReason}
                </p>
              )}
            </div>
          </div>

          {isPrimaryOwner && (
            <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
              {veh.approvalStatus !== 'approved' && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void handleApproveVehicle(veh)}
                  className="inline-flex min-h-[42px] flex-1 sm:flex-initial items-center justify-center gap-1.5 rounded-xl bg-[#14532d] px-4 text-xs font-extrabold uppercase tracking-wide text-white shadow-xs transition-colors hover:bg-[#0f4022] disabled:opacity-50"
                >
                  {isBusy ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="h-4 w-4" />
                  )}
                  <span>APPROVE</span>
                </button>
              )}
              {veh.approvalStatus !== 'rejected' && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() =>
                    openRejectModal({
                      kind: 'vehicle',
                      id: veh.id,
                      label: `${veh.modelName} (${veh.regNumber})`,
                    })
                  }
                  className="inline-flex min-h-[42px] flex-1 sm:flex-initial items-center justify-center gap-1.5 rounded-xl border border-red-300 bg-red-50 px-4 text-xs font-extrabold uppercase tracking-wide text-red-700 transition-colors hover:bg-red-100 disabled:opacity-50"
                >
                  <XCircle className="h-4 w-4" />
                  <span>REJECT</span>
                </button>
              )}
              <button
                type="button"
                aria-label={`Delete vehicle ${veh.regNumber}`}
                disabled={isBusy}
                onClick={() =>
                  onRequestConfirm({
                    message: `Delete vehicle ${veh.regNumber}?`,
                    danger: true,
                    onConfirm: () => void deleteDriverVehicleInFirestore(veh.id),
                  })
                }
                className="inline-flex min-h-[42px] items-center justify-center rounded-xl border border-red-200 bg-white px-3 text-red-700 hover:bg-red-50"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* KPI Metrics Row */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-6">
        <div className="rounded-2xl border border-amber-300 bg-amber-50 p-3.5 text-center">
          <p className="font-mono-nums text-lg font-extrabold text-amber-900">
            {pendingDrivers.length + pendingVehicles.length}
          </p>
          <p className="text-[11px] font-bold text-amber-800">
            Pending Reviews
          </p>
        </div>
        <div className="rounded-2xl border border-stone-200 bg-white p-3.5 text-center">
          <p className="font-mono-nums text-lg font-extrabold text-stone-900">
            {stats.total}
          </p>
          <p className="text-[11px] text-stone-500">Total Bookings</p>
        </div>
        <div className="rounded-2xl border border-stone-200 bg-white p-3.5 text-center">
          <p className="font-mono-nums text-lg font-extrabold text-[#14532d]">
            {stats.active}
          </p>
          <p className="text-[11px] text-stone-500">Active Rides</p>
        </div>
        <div className="rounded-2xl border border-stone-200 bg-white p-3.5 text-center">
          <p className="font-mono-nums text-lg font-extrabold text-emerald-700">
            {stats.completed}
          </p>
          <p className="text-[11px] text-stone-500">Completed</p>
        </div>
        <div className="rounded-2xl border border-stone-200 bg-white p-3.5 text-center">
          <p className="font-mono-nums text-lg font-extrabold text-red-700">
            {stats.cancelled}
          </p>
          <p className="text-[11px] text-stone-500">Cancelled</p>
        </div>
        <div className="rounded-2xl border border-stone-200 bg-[#eef6f1] p-3.5 text-center">
          <p className="font-mono-nums text-lg font-extrabold text-[#14532d]">
            ₹{stats.revenue}
          </p>
          <p className="text-[11px] text-[#14532d] font-semibold">
            Completed Value
          </p>
        </div>
      </div>

      {/* Sub-navigation */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
        {(
          [
            [
              'drivers',
              `Drivers & Vehicles (${pendingDrivers.length + pendingVehicles.length} Pending)`,
            ],
            ['categories', 'Vehicle Types & Fare Rates'],
            ['bookings', `All Bookings (${bookings.length})`],
            ['rules', 'Service & Cancellation Rules'],
          ] as [TransportAdminSubTab, string][]
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setSubTab(k)}
            className={`min-h-[38px] rounded-xl px-4 text-xs font-bold whitespace-nowrap ${
              subTab === k
                ? 'bg-[#14532d] text-white'
                : 'border border-stone-200 bg-white text-stone-700 hover:bg-stone-50'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {!isPrimaryOwner && (
        <div className="flex items-start gap-2 rounded-2xl border border-amber-300 bg-amber-50 p-3.5 text-xs font-semibold text-amber-950">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
          <span>
            Approval Controls Locked: Only the authenticated Primary Super Admin (
            {APP_ADMIN_EMAIL}) can approve or reject driver and vehicle applications.
          </span>
        </div>
      )}

      {banner && (
        <div
          className={`flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-semibold ${
            banner.type === 'success'
              ? 'border-[#14532d]/20 bg-[#eef6f1] text-[#14532d]'
              : 'border-red-200 bg-red-50 text-red-700'
          }`}
        >
          {banner.type === 'success' ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          ) : (
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          )}
          <span>{banner.message}</span>
        </div>
      )}

      {/* SUBTAB 1: DRIVERS & VEHICLES VERIFICATION */}
      {subTab === 'drivers' && (
        <div className="space-y-7">
          {/* 1. PENDING DRIVERS */}
          <section
            aria-labelledby="pending-drivers-heading"
            className="space-y-3 rounded-3xl border border-amber-200 bg-amber-50/40 p-4 sm:p-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Clock className="h-5 w-5 text-amber-700" />
                <h3
                  id="pending-drivers-heading"
                  className="font-display text-base font-bold text-stone-900 sm:text-lg"
                >
                  Pending Drivers ({pendingDrivers.length})
                </h3>
              </div>
              <span className="rounded-lg bg-amber-100 px-2.5 py-1 text-[11px] font-bold text-amber-900">
                Requires Super Admin Verification
              </span>
            </div>

            {pendingDrivers.length === 0 ? (
              <p className="rounded-2xl border border-stone-200 bg-white p-5 text-xs text-stone-500">
                No pending driver applications right now.
              </p>
            ) : (
              <div className="space-y-3">
                {pendingDrivers.map((drv) => renderDriverCard(drv))}
              </div>
            )}
          </section>

          {/* 2. PENDING VEHICLES */}
          <section
            aria-labelledby="pending-vehicles-heading"
            className="space-y-3 rounded-3xl border border-amber-200 bg-amber-50/40 p-4 sm:p-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Car className="h-5 w-5 text-amber-700" />
                <h3
                  id="pending-vehicles-heading"
                  className="font-display text-base font-bold text-stone-900 sm:text-lg"
                >
                  Pending Vehicles ({pendingVehicles.length})
                </h3>
              </div>
              <span className="rounded-lg bg-amber-100 px-2.5 py-1 text-[11px] font-bold text-amber-900">
                Inspect Vehicle Photos & Reg Plates
              </span>
            </div>

            {pendingVehicles.length === 0 ? (
              <p className="rounded-2xl border border-stone-200 bg-white p-5 text-xs text-stone-500">
                No pending vehicle applications right now.
              </p>
            ) : (
              <div className="space-y-3">
                {pendingVehicles.map((veh) => renderVehicleCard(veh))}
              </div>
            )}
          </section>

          {/* 3. APPROVED APPLICATIONS (DRIVERS & VEHICLES) */}
          <section className="space-y-4 rounded-3xl border border-[#14532d]/20 bg-[#f6faf7] p-4 sm:p-5">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-[#14532d]" />
              <h3 className="font-display text-base font-bold text-stone-900 sm:text-lg">
                Approved Applications (Drivers: {approvedDrivers.length} · Vehicles:{' '}
                {approvedVehicles.length})
              </h3>
            </div>

            {approvedDrivers.length === 0 && approvedVehicles.length === 0 ? (
              <p className="rounded-2xl border border-stone-200 bg-white p-5 text-xs text-stone-500">
                No approved drivers or vehicles yet.
              </p>
            ) : (
              <div className="space-y-4">
                {approvedDrivers.length > 0 && (
                  <div className="space-y-2.5">
                    <h4 className="text-xs font-extrabold uppercase tracking-wide text-[#14532d]">
                      Approved Drivers ({approvedDrivers.length})
                    </h4>
                    <div className="space-y-2.5">
                      {approvedDrivers.map((drv) => renderDriverCard(drv))}
                    </div>
                  </div>
                )}

                {approvedVehicles.length > 0 && (
                  <div className="space-y-2.5">
                    <h4 className="text-xs font-extrabold uppercase tracking-wide text-[#14532d]">
                      Approved Vehicles ({approvedVehicles.length})
                    </h4>
                    <div className="space-y-2.5">
                      {approvedVehicles.map((veh) => renderVehicleCard(veh))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* 4. REJECTED APPLICATIONS (DRIVERS & VEHICLES) */}
          <section className="space-y-4 rounded-3xl border border-red-200 bg-red-50/30 p-4 sm:p-5">
            <div className="flex items-center gap-2">
              <XCircle className="h-5 w-5 text-red-700" />
              <h3 className="font-display text-base font-bold text-stone-900 sm:text-lg">
                Rejected Applications (Drivers: {rejectedDrivers.length} · Vehicles:{' '}
                {rejectedVehicles.length})
              </h3>
            </div>

            {rejectedDrivers.length === 0 && rejectedVehicles.length === 0 ? (
              <p className="rounded-2xl border border-stone-200 bg-white p-5 text-xs text-stone-500">
                No rejected driver or vehicle applications.
              </p>
            ) : (
              <div className="space-y-4">
                {rejectedDrivers.length > 0 && (
                  <div className="space-y-2.5">
                    <h4 className="text-xs font-extrabold uppercase tracking-wide text-red-700">
                      Rejected Drivers ({rejectedDrivers.length})
                    </h4>
                    <div className="space-y-2.5">
                      {rejectedDrivers.map((drv) => renderDriverCard(drv))}
                    </div>
                  </div>
                )}

                {rejectedVehicles.length > 0 && (
                  <div className="space-y-2.5">
                    <h4 className="text-xs font-extrabold uppercase tracking-wide text-red-700">
                      Rejected Vehicles ({rejectedVehicles.length})
                    </h4>
                    <div className="space-y-2.5">
                      {rejectedVehicles.map((veh) => renderVehicleCard(veh))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      )}

      {/* SUBTAB 2: VEHICLE CATEGORIES & FARE RATES */}
      {subTab === 'categories' && (
        <div className="space-y-4">
          {Object.values(categoryEdits)
            .sort((a, b) => a.sortOrder - b.sortOrder)
            .map((cat) => {
              const catVehicles = vehicles.filter((v) => v.vehicleType === cat.id);
              const approvedInCat = catVehicles.filter((v) => v.approvalStatus === 'approved').length;
              const onlineInCat = catVehicles.filter((v) => v.approvalStatus === 'approved' && v.isAvailable).length;
              const fallbackImg =
                DEFAULT_VEHICLE_CATEGORIES.find((d) => d.id === cat.id)?.imageUrl ||
                DEFAULT_VEHICLE_CATEGORIES[0].imageUrl;
              return (
              <div
                key={cat.id}
                className="rounded-2xl border border-stone-200 bg-white p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <img
                      src={cat.imageUrl || fallbackImg}
                      alt={cat.name}
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        if (e.currentTarget.src !== fallbackImg) {
                          e.currentTarget.src = fallbackImg;
                        }
                      }}
                      className="h-14 w-20 rounded-xl border border-stone-200 object-cover bg-[#eef6f1]"
                    />
                    <div>
                      <p className="text-sm font-bold text-stone-900">
                        {cat.name}{' '}
                        <span className="font-mono-nums text-xs text-stone-400">
                          ({cat.id})
                        </span>
                      </p>
                      <p className="font-mono-nums text-[11px] font-semibold text-stone-500">
                        Registered: {catVehicles.length} · Approved: {approvedInCat} · Online: {onlineInCat}
                      </p>
                      <label className="mt-1 inline-flex cursor-pointer items-center gap-1 text-[11px] font-bold text-[#14532d] hover:underline">
                        <Camera className="h-3.5 w-3.5" />
                        <span>
                          {busyId === `img-${cat.id}`
                            ? 'Uploading & saving...'
                            : 'Change Vehicle Photo'}
                        </span>
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) =>
                            void handleUploadCategoryImage(
                              cat.id,
                              e.target.files?.[0]
                            )
                          }
                        />
                      </label>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <label className="inline-flex items-center gap-1.5 text-xs font-bold text-stone-700">
                      <input
                        type="checkbox"
                        checked={cat.enabled}
                        onChange={(e) =>
                          setCategoryEdits((prev) => ({
                            ...prev,
                            [cat.id]: { ...cat, enabled: e.target.checked },
                          }))
                        }
                      />
                      <span>Enabled</span>
                    </label>
                    <button
                      type="button"
                      disabled={busyId === cat.id}
                      onClick={() => void handleSaveCategory(cat)}
                      className="inline-flex min-h-[36px] items-center gap-1 rounded-xl bg-[#14532d] px-3.5 text-xs font-bold text-white"
                    >
                      {busyId === cat.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Save className="h-3.5 w-3.5" />
                      )}
                      <span>Save</span>
                    </button>
                    {!DEFAULT_VEHICLE_CATEGORIES.some((d) => d.id === cat.id) && (
                      <button
                        type="button"
                        onClick={() =>
                          void deleteVehicleCategoryInFirestore(cat.id)
                        }
                        className="inline-flex min-h-[36px] items-center rounded-xl border border-red-200 bg-red-50 px-2.5 text-red-700"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-6">
                  <div className="col-span-2">
                    <label className="mb-1 block text-[11px] font-semibold text-stone-600">
                      Display Name
                    </label>
                    <input
                      type="text"
                      value={cat.name}
                      onChange={(e) =>
                        setCategoryEdits((prev) => ({
                          ...prev,
                          [cat.id]: { ...cat, name: e.target.value },
                        }))
                      }
                      className="min-h-[38px] w-full rounded-xl border border-stone-300 px-2.5 text-xs font-semibold"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-stone-600">
                      Base Fare (₹)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={cat.baseFare}
                      onChange={(e) =>
                        setCategoryEdits((prev) => ({
                          ...prev,
                          [cat.id]: {
                            ...cat,
                            baseFare: Number(e.target.value) || 0,
                          },
                        }))
                      }
                      className="font-mono-nums min-h-[38px] w-full rounded-xl border border-stone-300 px-2.5 text-xs font-bold"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-stone-600">
                      Per Km (₹)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={cat.perKmRate}
                      onChange={(e) =>
                        setCategoryEdits((prev) => ({
                          ...prev,
                          [cat.id]: {
                            ...cat,
                            perKmRate: Number(e.target.value) || 0,
                          },
                        }))
                      }
                      className="font-mono-nums min-h-[38px] w-full rounded-xl border border-stone-300 px-2.5 text-xs font-bold"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-stone-600">
                      Min Fare (₹)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={cat.minimumFare}
                      onChange={(e) =>
                        setCategoryEdits((prev) => ({
                          ...prev,
                          [cat.id]: {
                            ...cat,
                            minimumFare: Number(e.target.value) || 0,
                          },
                        }))
                      }
                      className="font-mono-nums min-h-[38px] w-full rounded-xl border border-stone-300 px-2.5 text-xs font-bold"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-stone-600">
                      Max Seats
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={25}
                      value={cat.maxPassengers}
                      onChange={(e) =>
                        setCategoryEdits((prev) => ({
                          ...prev,
                          [cat.id]: {
                            ...cat,
                            maxPassengers: Math.max(
                              1,
                              Number(e.target.value) || 4
                            ),
                          },
                        }))
                      }
                      className="font-mono-nums min-h-[38px] w-full rounded-xl border border-stone-300 px-2.5 text-xs font-bold"
                    />
                  </div>
                </div>
              </div>
              );
            })}

          {/* Add New Vehicle Category */}
          <div className="rounded-2xl border border-dashed border-stone-300 bg-[#f8faf8] p-4 space-y-3">
            <h4 className="font-display text-sm font-bold text-stone-900">
              Add New Vehicle Category
            </h4>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-6">
              <input
                type="text"
                value={newCatName}
                onChange={(e) => setNewCatName(e.target.value)}
                placeholder="Name (e.g., Pickup Tempo)"
                className="col-span-2 min-h-[38px] rounded-xl border border-stone-300 bg-white px-3 text-xs"
              />
              <input
                type="text"
                value={newCatNameBn}
                onChange={(e) => setNewCatNameBn(e.target.value)}
                placeholder="Bengali label (opt)"
                className="col-span-2 min-h-[38px] rounded-xl border border-stone-300 bg-white px-3 text-xs"
              />
              <input
                type="number"
                value={newCatBase}
                onChange={(e) => setNewCatBase(Number(e.target.value) || 0)}
                placeholder="Base ₹"
                className="min-h-[38px] rounded-xl border border-stone-300 bg-white px-2.5 text-xs"
              />
              <input
                type="number"
                value={newCatPerKm}
                onChange={(e) => setNewCatPerKm(Number(e.target.value) || 0)}
                placeholder="₹/km"
                className="min-h-[38px] rounded-xl border border-stone-300 bg-white px-2.5 text-xs"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <input
                type="number"
                value={newCatMin}
                onChange={(e) => setNewCatMin(Number(e.target.value) || 0)}
                placeholder="Min ₹"
                className="min-h-[38px] w-28 rounded-xl border border-stone-300 bg-white px-2.5 text-xs"
              />
              <input
                type="number"
                value={newCatSeats}
                onChange={(e) => setNewCatSeats(Number(e.target.value) || 4)}
                placeholder="Seats"
                className="min-h-[38px] w-24 rounded-xl border border-stone-300 bg-white px-2.5 text-xs"
              />
              <button
                type="button"
                disabled={!newCatName.trim() || busyId === 'new-cat'}
                onClick={() => void handleAddCategory()}
                className="inline-flex min-h-[38px] items-center gap-1 rounded-xl bg-[#14532d] px-4 text-xs font-bold text-white disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add Category</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SUBTAB 3: ALL RIDE BOOKINGS */}
      {subTab === 'bookings' && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {(['all', 'active', 'completed', 'cancelled'] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setBookingFilter(f)}
                className={`min-h-[34px] rounded-lg px-3 text-xs font-bold capitalize ${
                  bookingFilter === f
                    ? 'bg-[#14532d] text-white'
                    : 'border border-stone-200 bg-white text-stone-700'
                }`}
              >
                {f}
              </button>
            ))}
          </div>

          {filteredBookings.map((b) => (
            <div
              key={b.bookingId}
              className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-stone-200 bg-white p-4"
            >
              <div className="min-w-0 flex-1 space-y-0.5">
                <p className="font-mono-nums text-xs font-bold text-[#14532d]">
                  {b.bookingId} ·{' '}
                  {b.createdAt ? formatOrderDate(b.createdAt, lang) : ''} · ₹
                  {b.estimatedFare}
                </p>
                <p className="text-sm font-bold text-stone-900">
                  {b.vehicleTypeName} · {b.customerName} ({b.customerPhone})
                </p>
                <p className="text-xs text-stone-500">
                  {b.pickupLocationName} → {b.destinationLocationName} (
                  {b.distanceKm} km)
                </p>
                {b.driverName && (
                  <p className="text-xs font-semibold text-stone-700">
                    Driver: {b.driverName} ({b.vehicleRegNumber})
                  </p>
                )}
              </div>

              <div className="flex items-center gap-2">
                <select
                  aria-label="Booking status"
                  value={b.status}
                  onChange={(e) =>
                    void updateRideByAdminInFirestore(b.bookingId, {
                      status: e.target.value as RideBookingStatus,
                      ...(e.target.value === 'cancelled'
                        ? { cancelledBy: 'admin' }
                        : { cancelledBy: '', cancellationReason: '' }),
                    })
                  }
                  className="min-h-[38px] rounded-lg border border-stone-300 bg-white px-2.5 text-xs font-bold text-[#14532d]"
                >
                  {[...RIDE_STATUS_FLOW, 'cancelled' as RideBookingStatus].map(
                    (st) => (
                      <option key={st} value={st}>
                        {translateRideStatus(lang, st)}
                      </option>
                    )
                  )}
                </select>

                <button
                  type="button"
                  onClick={() =>
                    onRequestConfirm({
                      message: `Delete ride booking ${b.bookingId}?`,
                      danger: true,
                      onConfirm: () =>
                        void deleteRideBookingInFirestore(b.bookingId),
                    })
                  }
                  className="inline-flex min-h-[38px] items-center rounded-lg border border-red-200 bg-red-50 px-2.5 text-red-700"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* SUBTAB 4: SERVICE ENABLE / DISABLE & CANCELLATION RULES */}
      {subTab === 'rules' && (
        <div className="space-y-4 rounded-2xl border border-stone-200 bg-white p-5">
          <div className="flex items-center justify-between gap-4 border-b border-stone-200 pb-4">
            <div>
              <p className="font-display text-sm font-bold text-stone-900">
                Enable Ride & Transport Booking Service
              </p>
              <p className="text-xs text-stone-500">
                Turn this off to pause new passenger ride bookings globally.
              </p>
            </div>
            <input
              type="checkbox"
              checked={draftSettings.serviceEnabled}
              onChange={(e) =>
                setDraftSettings((prev) => ({
                  ...prev,
                  serviceEnabled: e.target.checked,
                }))
              }
              className="h-5 w-5 accent-[#14532d]"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-bold text-stone-700">
              Customer Cancellation Window
            </label>
            <select
              value={draftSettings.allowCustomerCancelBeforeStatus}
              onChange={(e) =>
                setDraftSettings((prev) => ({
                  ...prev,
                  allowCustomerCancelBeforeStatus: e.target
                    .value as CancelCutoffStage,
                }))
              }
              className="min-h-[42px] w-full rounded-xl border border-stone-300 bg-white px-3 text-xs font-semibold text-stone-900"
            >
              <option value="requested">
                Only while Booking Requested (Before Driver Accepts)
              </option>
              <option value="accepted">
                Up to Driver Accepted (Before Driver Starts Arriving)
              </option>
              <option value="arriving">
                Up to Driver Arriving (Anytime Before Ride Starts)
              </option>
            </select>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-stone-700">
                Cancellation Policy Note (English)
              </label>
              <textarea
                rows={3}
                value={draftSettings.cancellationNote}
                onChange={(e) =>
                  setDraftSettings((prev) => ({
                    ...prev,
                    cancellationNote: e.target.value,
                  }))
                }
                className="w-full rounded-xl border border-stone-300 p-2.5 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-stone-700">
                Cancellation Policy Note (Bengali)
              </label>
              <textarea
                rows={3}
                value={draftSettings.cancellationNoteBn || ''}
                onChange={(e) =>
                  setDraftSettings((prev) => ({
                    ...prev,
                    cancellationNoteBn: e.target.value,
                  }))
                }
                className="w-full rounded-xl border border-stone-300 p-2.5 text-xs"
              />
            </div>
          </div>

          <button
            type="button"
            disabled={busyId === 'settings'}
            onClick={() => void handleSaveSettings()}
            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#14532d] px-5 text-xs font-bold text-white"
          >
            {busyId === 'settings' ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Save className="h-4 w-4" />
            )}
            <span>Save Transport Rules</span>
          </button>
        </div>
      )}

      {/* REJECTION REASON DIALOG (No native prompt) */}
      {rejectTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="reject-modal-title"
        >
          <form
            onSubmit={(e) => void handleConfirmReject(e)}
            className="w-full max-w-md rounded-3xl border border-stone-200 bg-white p-5 shadow-xl space-y-4"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3
                  id="reject-modal-title"
                  className="font-display text-base font-bold text-stone-900"
                >
                  Reject {rejectTarget.kind === 'driver' ? 'Driver' : 'Vehicle'}{' '}
                  Application
                </h3>
                <p className="mt-0.5 text-xs font-semibold text-red-700">
                  {rejectTarget.label}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                className="flex h-8 w-8 items-center justify-center rounded-xl text-stone-400 hover:bg-stone-100 hover:text-stone-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-2">
              <p className="text-[11px] font-bold uppercase text-stone-500">
                Quick Rejection Reasons
              </p>
              <div className="flex flex-wrap gap-1.5">
                {(rejectTarget.kind === 'driver'
                  ? REJECT_PRESETS_DRIVER
                  : REJECT_PRESETS_VEHICLE
                ).map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setRejectReason(preset)}
                    className="rounded-lg border border-stone-200 bg-[#f6f8f7] px-2.5 py-1 text-left text-[11px] font-semibold text-stone-700 hover:border-red-300 hover:bg-red-50"
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold text-stone-700">
                Rejection Reason (shown to driver) *
              </label>
              <textarea
                rows={3}
                required
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="Explain why this application is rejected so the driver can fix and resubmit..."
                className="w-full rounded-xl border border-stone-300 p-3 text-xs text-stone-900 focus:border-red-500 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                className="min-h-[42px] rounded-xl border border-stone-300 bg-white text-xs font-bold text-stone-700 hover:bg-stone-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyId !== null || rejectReason.trim().length < 3}
                className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl bg-red-600 px-4 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-50"
              >
                {busyId !== null && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>Save Rejection</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* INLINE DOCUMENT / PHOTO VIEWER MODAL */}
      {previewPhoto && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setPreviewPhoto(null)}
        >
          <div
            className="w-full max-w-lg rounded-3xl border border-stone-200 bg-white p-4 shadow-2xl space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <p className="font-display text-sm font-bold text-stone-900 truncate">
                {previewPhoto.title}
              </p>
              <button
                type="button"
                onClick={() => setPreviewPhoto(null)}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-stone-100 text-stone-700 hover:bg-stone-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="overflow-hidden rounded-2xl border border-stone-200 bg-stone-50">
              <img
                src={previewPhoto.url}
                alt={previewPhoto.title}
                className="max-h-[70vh] w-full object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
