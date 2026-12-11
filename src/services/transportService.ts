import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  Unsubscribe,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  DEFAULT_TRANSPORT_SETTINGS,
  DEFAULT_VEHICLE_CATEGORIES,
} from '../config/appConfig';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  DriverApprovalStatus,
  DriverProfile,
  DriverVehicle,
  RideBooking,
  RideBookingStatus,
  TransportSettings,
  VehicleCategory,
} from '../types/parchi';
import { sanitizeId } from './firestoreService';

const MAX_IMAGE_LEN = 200000;

function tsToIso(val: unknown): string {
  if (!val) return '';
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'string') return val;
  if (
    typeof val === 'object' &&
    'toDate' in val &&
    typeof (val as { toDate: () => Date }).toDate === 'function'
  ) {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  return '';
}

function normalizeApproval(raw: unknown): DriverApprovalStatus {
  if (raw === 'approved' || raw === 'rejected') return raw;
  return 'pending';
}

function normalizeRideStatus(raw: unknown): RideBookingStatus {
  if (
    raw === 'accepted' ||
    raw === 'arriving' ||
    raw === 'started' ||
    raw === 'completed' ||
    raw === 'cancelled'
  ) {
    return raw;
  }
  return 'requested';
}

export function calculateEstimatedFare(
  distanceKm: number,
  category: Pick<VehicleCategory, 'baseFare' | 'perKmRate' | 'minimumFare'>
): { estimatedFare: number; fareSummary: string } {
  const safeKm = Math.max(0.5, Math.round(distanceKm * 10) / 10);
  const raw = Math.round(category.baseFare + safeKm * category.perKmRate);
  const finalFare = Math.max(Math.round(category.minimumFare || 0), raw);
  const fareSummary = `₹${category.baseFare} base + ${safeKm} km × ₹${category.perKmRate}/km${
    finalFare > raw ? ` (Min ₹${category.minimumFare})` : ''
  }`;
  return { estimatedFare: finalFare, fareSummary };
}

export function calculateDriverVehicleFare(
  distanceKm: number,
  category: Pick<VehicleCategory, 'baseFare' | 'perKmRate' | 'minimumFare'>,
  vehicle?: Pick<
    DriverVehicle,
    | 'customBaseFare'
    | 'customPerKmRate'
    | 'customMinimumFare'
    | 'extraChargeAmount'
    | 'extraChargeLabel'
  > | null
): {
  estimatedFare: number;
  fareSummary: string;
  baseFareUsed: number;
  perKmRateUsed: number;
  minimumFareUsed: number;
  extraChargeAmount: number;
  extraChargeLabel: string;
  usesCustomPricing: boolean;
} {
  const safeKm = Math.max(0.5, Math.round(distanceKm * 10) / 10);
  const hasCustomBase = typeof vehicle?.customBaseFare === 'number' && vehicle.customBaseFare >= 0;
  const hasCustomRate = typeof vehicle?.customPerKmRate === 'number' && vehicle.customPerKmRate >= 0;
  const hasCustomMin = typeof vehicle?.customMinimumFare === 'number' && vehicle.customMinimumFare >= 0;
  const extraChargeAmount =
    typeof vehicle?.extraChargeAmount === 'number' && vehicle.extraChargeAmount > 0
      ? Math.round(vehicle.extraChargeAmount)
      : 0;
  const extraChargeLabel = String(vehicle?.extraChargeLabel || '').trim();

  const baseFareUsed = hasCustomBase ? Math.round(vehicle!.customBaseFare!) : Math.round(category.baseFare);
  const perKmRateUsed = hasCustomRate ? Math.round(vehicle!.customPerKmRate!) : Math.round(category.perKmRate);
  const minimumFareUsed = hasCustomMin ? Math.round(vehicle!.customMinimumFare!) : Math.round(category.minimumFare || 0);

  const rawSubtotal = Math.round(baseFareUsed + safeKm * perKmRateUsed);
  const baseWithMin = Math.max(minimumFareUsed, rawSubtotal);
  const estimatedFare = Math.round(baseWithMin + extraChargeAmount);
  const usesCustomPricing =
    hasCustomBase || hasCustomRate || hasCustomMin || extraChargeAmount > 0;

  let fareSummary = `₹${baseFareUsed} base + ${safeKm} km × ₹${perKmRateUsed}/km`;
  if (baseWithMin > rawSubtotal) {
    fareSummary += ` (Min ₹${minimumFareUsed})`;
  }
  if (extraChargeAmount > 0) {
    fareSummary += ` + ₹${extraChargeAmount}${extraChargeLabel ? ` (${extraChargeLabel})` : ' extra'}`;
  }

  return {
    estimatedFare,
    fareSummary,
    baseFareUsed,
    perKmRateUsed,
    minimumFareUsed,
    extraChargeAmount,
    extraChargeLabel,
    usesCustomPricing,
  };
}

export function computeHaversineKm(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number }
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLon = Math.sin(dLon / 2);
  const h =
    sinLat * sinLat +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLon * sinLon;
  const straightKm = 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
  // Village road winding factor ~1.25x straight-line distance
  return Math.max(0.5, Math.round(straightKm * 1.25 * 10) / 10);
}

export function canCustomerCancelRide(
  status: RideBookingStatus,
  settings: TransportSettings
): boolean {
  if (status === 'started' || status === 'completed' || status === 'cancelled') {
    return false;
  }
  const cutoff = settings.allowCustomerCancelBeforeStatus || 'arriving';
  if (cutoff === 'requested') return status === 'requested';
  if (cutoff === 'accepted') return status === 'requested' || status === 'accepted';
  return status === 'requested' || status === 'accepted' || status === 'arriving';
}

// ===== TRANSPORT SETTINGS =====

export function subscribeTransportSettings(
  onUpdate: (settings: TransportSettings) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const ref = doc(db, 'transport_settings', 'global');
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onUpdate(DEFAULT_TRANSPORT_SETTINGS);
        return;
      }
      const d = snap.data() as Record<string, unknown>;
      onUpdate({
        id: 'global',
        serviceEnabled: d.serviceEnabled !== false,
        allowCustomerCancelBeforeStatus:
          d.allowCustomerCancelBeforeStatus === 'requested' ||
          d.allowCustomerCancelBeforeStatus === 'accepted'
            ? d.allowCustomerCancelBeforeStatus
            : 'arriving',
        cancellationNote: String(
          d.cancellationNote || DEFAULT_TRANSPORT_SETTINGS.cancellationNote
        ),
        cancellationNoteBn: String(
          d.cancellationNoteBn || DEFAULT_TRANSPORT_SETTINGS.cancellationNoteBn
        ),
        updatedByUid: String(d.updatedByUid || ''),
        updatedAt: tsToIso(d.updatedAt),
      });
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

export async function saveTransportSettingsInFirestore(
  settings: TransportSettings,
  adminUid: string
): Promise<void> {
  const ref = doc(db, 'transport_settings', 'global');
  try {
    await setDoc(ref, {
      id: 'global',
      serviceEnabled: settings.serviceEnabled !== false,
      allowCustomerCancelBeforeStatus:
        settings.allowCustomerCancelBeforeStatus || 'arriving',
      cancellationNote: String(settings.cancellationNote || '').slice(0, 500),
      cancellationNoteBn: String(settings.cancellationNoteBn || '').slice(0, 500),
      updatedByUid: sanitizeId(adminUid),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'transport_settings/global');
  }
}

// ===== VEHICLE CATEGORIES & FARE RATES =====

export function subscribeVehicleCategories(
  onUpdate: (cats: VehicleCategory[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  return onSnapshot(
    collection(db, 'vehicle_categories'),
    (snap) => {
      if (snap.empty) {
        onUpdate(DEFAULT_VEHICLE_CATEGORIES);
        return;
      }
      const byId = new Map<string, VehicleCategory>();
      for (const def of DEFAULT_VEHICLE_CATEGORIES) {
        byId.set(def.id, def);
      }
      for (const docSnap of snap.docs) {
        const d = docSnap.data() as Record<string, unknown>;
        const id = String(d.id || docSnap.id);
        const fallback = byId.get(id);
        byId.set(id, {
          id,
          name: String(d.name || fallback?.name || id),
          labelBn: String(d.labelBn || fallback?.labelBn || ''),
          description: String(d.description || fallback?.description || ''),
          descriptionBn: String(d.descriptionBn || fallback?.descriptionBn || ''),
          imageUrl: String(d.imageUrl || fallback?.imageUrl || ''),
          imageStoragePath: String(d.imageStoragePath || ''),
          baseFare: Number(d.baseFare ?? fallback?.baseFare ?? 20),
          perKmRate: Number(d.perKmRate ?? fallback?.perKmRate ?? 10),
          minimumFare: Number(d.minimumFare ?? fallback?.minimumFare ?? 20),
          maxPassengers: Number(d.maxPassengers ?? fallback?.maxPassengers ?? 4),
          sortOrder: Number(d.sortOrder ?? fallback?.sortOrder ?? 10),
          enabled: d.enabled !== false,
          updatedAt: tsToIso(d.updatedAt),
        });
      }
      const sorted = Array.from(byId.values()).sort(
        (a, b) => a.sortOrder - b.sortOrder
      );
      onUpdate(sorted);
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

export async function saveVehicleCategoryInFirestore(
  cat: VehicleCategory
): Promise<void> {
  const cleanId = sanitizeId(cat.id || cat.name.toLowerCase(), 'vehcat');
  const ref = doc(db, 'vehicle_categories', cleanId);
  try {
    await setDoc(ref, {
      id: cleanId,
      name: String(cat.name || '').trim().slice(0, 80),
      labelBn: String(cat.labelBn || '').trim().slice(0, 80),
      description: String(cat.description || '').trim().slice(0, 300),
      descriptionBn: String(cat.descriptionBn || '').trim().slice(0, 300),
      imageUrl: String(cat.imageUrl || '').slice(0, MAX_IMAGE_LEN),
      imageStoragePath: String(cat.imageStoragePath || '').slice(0, 300),
      baseFare: Math.max(0, Math.round(Number(cat.baseFare || 0))),
      perKmRate: Math.max(0, Math.round(Number(cat.perKmRate || 0))),
      minimumFare: Math.max(0, Math.round(Number(cat.minimumFare || 0))),
      maxPassengers: Math.max(1, Math.min(25, Math.round(Number(cat.maxPassengers || 4)))),
      sortOrder: Math.max(0, Math.min(100, Math.round(Number(cat.sortOrder || 1)))),
      enabled: cat.enabled !== false,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.WRITE,
      `vehicle_categories/${cleanId}`
    );
  }
}

export async function deleteVehicleCategoryInFirestore(
  categoryId: string
): Promise<void> {
  const cleanId = sanitizeId(categoryId);
  try {
    await deleteDoc(doc(db, 'vehicle_categories', cleanId));
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.DELETE,
      `vehicle_categories/${cleanId}`
    );
  }
}

// ===== DRIVERS (Verification PII Protected) =====

function mapDocToDriver(uid: string, d: Record<string, unknown>): DriverProfile {
  return {
    uid: String(d.uid || uid),
    fullName: String(d.fullName || ''),
    phone: String(d.phone || ''),
    email: String(d.email || ''),
    profilePhotoUrl: String(d.profilePhotoUrl || ''),
    profilePhotoStoragePath: String(d.profilePhotoStoragePath || ''),
    licenceNumber: String(d.licenceNumber || ''),
    licencePhotoUrl: String(d.licencePhotoUrl || ''),
    licencePhotoStoragePath: String(d.licencePhotoStoragePath || ''),
    vehicleType: String(d.vehicleType || 'toto'),
    approvalStatus: normalizeApproval(d.approvalStatus),
    rejectionReason: String(d.rejectionReason || ''),
    isOnline: Boolean(d.isOnline),
    createdAt: tsToIso(d.createdAt),
    updatedAt: tsToIso(d.updatedAt),
  };
}

export function subscribeMyDriverProfile(
  driverUid: string,
  onUpdate: (profile: DriverProfile | null) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const cleanUid = sanitizeId(driverUid);
  return onSnapshot(
    doc(db, 'drivers', cleanUid),
    (snap) => {
      if (!snap.exists()) {
        onUpdate(null);
        return;
      }
      onUpdate(
        mapDocToDriver(snap.id, snap.data() as Record<string, unknown>)
      );
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

export function subscribeAllDriversForAdmin(
  onUpdate: (drivers: DriverProfile[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  return onSnapshot(
    collection(db, 'drivers'),
    (snap) => {
      const list = snap.docs
        .map((d) => mapDocToDriver(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      onUpdate(list);
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

export async function upsertDriverProfileInFirestore(
  profile: Omit<DriverProfile, 'approvalStatus' | 'rejectionReason' | 'createdAt' | 'updatedAt'>,
  isExisting: boolean,
  resubmitAsPending = false
): Promise<void> {
  const cleanUid = sanitizeId(profile.uid);
  const ref = doc(db, 'drivers', cleanUid);
  const digits = String(profile.phone || '').replace(/\D/g, '').slice(-10);

  try {
    if (isExisting) {
      await updateDoc(ref, {
        fullName: String(profile.fullName || '').trim().slice(0, 120),
        phone: digits,
        email: String(profile.email || '').trim().slice(0, 160),
        profilePhotoUrl: String(profile.profilePhotoUrl || '').slice(0, MAX_IMAGE_LEN),
        profilePhotoStoragePath: String(profile.profilePhotoStoragePath || '').slice(0, 300),
        licenceNumber: String(profile.licenceNumber || '').trim().slice(0, 60),
        licencePhotoUrl: String(profile.licencePhotoUrl || '').slice(0, MAX_IMAGE_LEN),
        licencePhotoStoragePath: String(profile.licencePhotoStoragePath || '').slice(0, 300),
        vehicleType: String(profile.vehicleType || 'toto').slice(0, 64),
        ...(resubmitAsPending
          ? {
              approvalStatus: 'pending',
              rejectionReason: '',
              isOnline: false,
            }
          : { isOnline: Boolean(profile.isOnline) }),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        uid: cleanUid,
        fullName: String(profile.fullName || '').trim().slice(0, 120),
        phone: digits,
        email: String(profile.email || '').trim().slice(0, 160),
        profilePhotoUrl: String(profile.profilePhotoUrl || '').slice(0, MAX_IMAGE_LEN),
        profilePhotoStoragePath: String(profile.profilePhotoStoragePath || '').slice(0, 300),
        licenceNumber: String(profile.licenceNumber || '').trim().slice(0, 60),
        licencePhotoUrl: String(profile.licencePhotoUrl || '').slice(0, MAX_IMAGE_LEN),
        licencePhotoStoragePath: String(profile.licencePhotoStoragePath || '').slice(0, 300),
        vehicleType: String(profile.vehicleType || 'toto').slice(0, 64),
        approvalStatus: 'pending',
        rejectionReason: '',
        isOnline: Boolean(profile.isOnline),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `drivers/${cleanUid}`);
  }
}

export async function updateDriverApprovalByAdmin(
  driverUid: string,
  approvalStatus: DriverApprovalStatus,
  rejectionReason = ''
): Promise<void> {
  const cleanUid = sanitizeId(driverUid);
  try {
    await updateDoc(doc(db, 'drivers', cleanUid), {
      approvalStatus,
      rejectionReason: String(rejectionReason || '').slice(0, 300),
      ...(approvalStatus !== 'approved' ? { isOnline: false } : {}),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `drivers/${cleanUid}`);
  }
}

// ===== VEHICLES (Publicly Browsable Verified Vehicles) =====

function mapDocToVehicle(id: string, d: Record<string, unknown>): DriverVehicle {
  return {
    id: String(d.id || id),
    driverUid: String(d.driverUid || ''),
    driverDisplayName: String(d.driverDisplayName || ''),
    driverPhone: d.driverPhone ? String(d.driverPhone) : undefined,
    driverPhotoUrl: String(d.driverPhotoUrl || ''),
    vehicleType: String(d.vehicleType || 'toto'),
    modelName: String(d.modelName || ''),
    regNumber: String(d.regNumber || ''),
    seats: Number(d.seats || 4),
    photoUrl: String(d.photoUrl || ''),
    photoStoragePath: String(d.photoStoragePath || ''),
    customBaseFare:
      typeof d.customBaseFare === 'number' && d.customBaseFare >= 0
        ? d.customBaseFare
        : undefined,
    customPerKmRate:
      typeof d.customPerKmRate === 'number' && d.customPerKmRate >= 0
        ? d.customPerKmRate
        : undefined,
    customMinimumFare:
      typeof d.customMinimumFare === 'number' && d.customMinimumFare >= 0
        ? d.customMinimumFare
        : undefined,
    extraChargeAmount:
      typeof d.extraChargeAmount === 'number' && d.extraChargeAmount > 0
        ? d.extraChargeAmount
        : undefined,
    extraChargeLabel: d.extraChargeLabel ? String(d.extraChargeLabel) : undefined,
    isAvailable: Boolean(d.isAvailable),
    approvalStatus: normalizeApproval(d.approvalStatus),
    rejectionReason: String(d.rejectionReason || ''),
    createdAt: tsToIso(d.createdAt),
    updatedAt: tsToIso(d.updatedAt),
  };
}

export function subscribeApprovedOnlineVehicles(
  onUpdate: (vehicles: DriverVehicle[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const q = query(
    collection(db, 'vehicles'),
    where('approvalStatus', '==', 'approved')
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => mapDocToVehicle(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => {
          if (a.isAvailable !== b.isAvailable) {
            return a.isAvailable ? -1 : 1;
          }
          return (b.updatedAt || b.createdAt || '').localeCompare(
            a.updatedAt || a.createdAt || ''
          );
        });
      onUpdate(list);
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

export function subscribeDriverOwnVehicles(
  driverUid: string,
  onUpdate: (vehicles: DriverVehicle[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const cleanUid = sanitizeId(driverUid);
  const q = query(
    collection(db, 'vehicles'),
    where('driverUid', '==', cleanUid)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) =>
        mapDocToVehicle(d.id, d.data() as Record<string, unknown>)
      );
      onUpdate(list);
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

export function subscribeAllVehiclesForAdmin(
  onUpdate: (vehicles: DriverVehicle[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  return onSnapshot(
    collection(db, 'vehicles'),
    (snap) => {
      const list = snap.docs
        .map((d) => mapDocToVehicle(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      onUpdate(list);
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

export async function saveDriverVehicleInFirestore(
  vehicle: Omit<DriverVehicle, 'approvalStatus' | 'rejectionReason' | 'createdAt' | 'updatedAt'>,
  isExisting: boolean,
  resubmitAsPending = false
): Promise<string> {
  const cleanId = sanitizeId(
    vehicle.id || `veh_${vehicle.driverUid}_${Date.now().toString(36)}`
  );
  const ref = doc(db, 'vehicles', cleanId);
  const cleanPhone = String(vehicle.driverPhone || '').replace(/\D/g, '').slice(-10);
  const optionalPricing: Record<string, unknown> = {};
  if (typeof vehicle.customBaseFare === 'number' && Number.isFinite(vehicle.customBaseFare) && vehicle.customBaseFare >= 0) {
    optionalPricing.customBaseFare = Math.min(50000, Math.round(vehicle.customBaseFare));
  } else if (isExisting) {
    optionalPricing.customBaseFare = deleteField();
  }
  if (typeof vehicle.customPerKmRate === 'number' && Number.isFinite(vehicle.customPerKmRate) && vehicle.customPerKmRate >= 0) {
    optionalPricing.customPerKmRate = Math.min(5000, Math.round(vehicle.customPerKmRate));
  } else if (isExisting) {
    optionalPricing.customPerKmRate = deleteField();
  }
  if (typeof vehicle.customMinimumFare === 'number' && Number.isFinite(vehicle.customMinimumFare) && vehicle.customMinimumFare >= 0) {
    optionalPricing.customMinimumFare = Math.min(50000, Math.round(vehicle.customMinimumFare));
  } else if (isExisting) {
    optionalPricing.customMinimumFare = deleteField();
  }
  if (typeof vehicle.extraChargeAmount === 'number' && Number.isFinite(vehicle.extraChargeAmount) && vehicle.extraChargeAmount > 0) {
    optionalPricing.extraChargeAmount = Math.min(20000, Math.round(vehicle.extraChargeAmount));
  } else if (isExisting) {
    optionalPricing.extraChargeAmount = deleteField();
  }
  if (vehicle.extraChargeLabel !== undefined && String(vehicle.extraChargeLabel).trim()) {
    optionalPricing.extraChargeLabel = String(vehicle.extraChargeLabel).trim().slice(0, 80);
  } else if (isExisting) {
    optionalPricing.extraChargeLabel = deleteField();
  }

  try {
    if (isExisting) {
      await updateDoc(ref, {
        driverDisplayName: String(vehicle.driverDisplayName || '').trim().slice(0, 120),
        ...(cleanPhone ? { driverPhone: cleanPhone } : {}),
        driverPhotoUrl: String(vehicle.driverPhotoUrl || '').slice(0, MAX_IMAGE_LEN),
        vehicleType: String(vehicle.vehicleType || 'toto').slice(0, 64),
        modelName: String(vehicle.modelName || '').trim().slice(0, 100),
        regNumber: String(vehicle.regNumber || '').trim().toUpperCase().slice(0, 32),
        seats: Math.max(1, Math.min(25, Math.round(Number(vehicle.seats || 4)))),
        photoUrl: String(vehicle.photoUrl || '').slice(0, MAX_IMAGE_LEN),
        photoStoragePath: String(vehicle.photoStoragePath || '').slice(0, 300),
        ...optionalPricing,
        ...(resubmitAsPending
          ? {
              approvalStatus: 'pending',
              rejectionReason: '',
              isAvailable: false,
            }
          : { isAvailable: Boolean(vehicle.isAvailable) }),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        id: cleanId,
        driverUid: sanitizeId(vehicle.driverUid),
        driverDisplayName: String(vehicle.driverDisplayName || '').trim().slice(0, 120),
        ...(cleanPhone ? { driverPhone: cleanPhone } : {}),
        driverPhotoUrl: String(vehicle.driverPhotoUrl || '').slice(0, MAX_IMAGE_LEN),
        vehicleType: String(vehicle.vehicleType || 'toto').slice(0, 64),
        modelName: String(vehicle.modelName || '').trim().slice(0, 100),
        regNumber: String(vehicle.regNumber || '').trim().toUpperCase().slice(0, 32),
        seats: Math.max(1, Math.min(25, Math.round(Number(vehicle.seats || 4)))),
        photoUrl: String(vehicle.photoUrl || '').slice(0, MAX_IMAGE_LEN),
        photoStoragePath: String(vehicle.photoStoragePath || '').slice(0, 300),
        ...optionalPricing,
        isAvailable: Boolean(vehicle.isAvailable),
        approvalStatus: 'pending',
        rejectionReason: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return cleanId;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `vehicles/${cleanId}`);
  }
}

export async function updateVehicleApprovalByAdmin(
  vehicleId: string,
  approvalStatus: DriverApprovalStatus,
  rejectionReason = ''
): Promise<void> {
  const cleanId = sanitizeId(vehicleId);
  try {
    await updateDoc(doc(db, 'vehicles', cleanId), {
      approvalStatus,
      rejectionReason:
        approvalStatus === 'rejected'
          ? String(rejectionReason || '').trim().slice(0, 300)
          : '',
      ...(approvalStatus !== 'approved' ? { isAvailable: false } : {}),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `vehicles/${cleanId}`);
  }
}

export async function deleteDriverVehicleInFirestore(
  vehicleId: string
): Promise<void> {
  const cleanId = sanitizeId(vehicleId);
  try {
    await deleteDoc(doc(db, 'vehicles', cleanId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `vehicles/${cleanId}`);
  }
}

// ===== RIDE BOOKINGS & REAL-TIME TRACKING =====

function mapDocToRide(id: string, d: Record<string, unknown>): RideBooking {
  return {
    bookingId: String(d.bookingId || id),
    customerUid: String(d.customerUid || ''),
    customerName: String(d.customerName || ''),
    customerPhone: String(d.customerPhone || ''),
    vehicleType: String(d.vehicleType || 'toto'),
    vehicleTypeName: String(d.vehicleTypeName || ''),
    requestedVehicleId: String(d.requestedVehicleId || ''),
    pickupLocationName: String(d.pickupLocationName || ''),
    pickupAddress: String(d.pickupAddress || ''),
    pickupLat: Number(d.pickupLat || 0),
    pickupLng: Number(d.pickupLng || 0),
    destinationLocationName: String(d.destinationLocationName || ''),
    destinationAddress: String(d.destinationAddress || ''),
    destinationLat: Number(d.destinationLat || 0),
    destinationLng: Number(d.destinationLng || 0),
    distanceKm: Number(d.distanceKm || 1),
    durationMinutes: Number(d.durationMinutes || 10),
    estimatedFare: Number(d.estimatedFare || 0),
    fareSummary: String(d.fareSummary || ''),
    passengers: Number(d.passengers || 1),
    scheduleMode: d.scheduleMode === 'later' ? 'later' : 'now',
    scheduledFor: String(d.scheduledFor || ''),
    notes: String(d.notes || ''),
    status: normalizeRideStatus(d.status),
    driverUid: String(d.driverUid || ''),
    driverName: String(d.driverName || ''),
    driverPhone: String(d.driverPhone || ''),
    vehicleId: String(d.vehicleId || ''),
    vehicleModel: String(d.vehicleModel || ''),
    vehicleRegNumber: String(d.vehicleRegNumber || ''),
    vehiclePhotoUrl: String(d.vehiclePhotoUrl || ''),
    cancelledBy:
      d.cancelledBy === 'customer' ||
      d.cancelledBy === 'driver' ||
      d.cancelledBy === 'admin'
        ? d.cancelledBy
        : '',
    cancellationReason: String(d.cancellationReason || ''),
    statusUpdatedAt: String(d.statusUpdatedAt || ''),
    createdAt: tsToIso(d.createdAt),
    updatedAt: tsToIso(d.updatedAt),
  };
}

export function subscribeCustomerRideBookings(
  customerUid: string,
  onUpdate: (rides: RideBooking[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const cleanUid = sanitizeId(customerUid);
  const q = query(
    collection(db, 'ride_bookings'),
    where('customerUid', '==', cleanUid)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => mapDocToRide(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      onUpdate(list);
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

export function subscribeOpenRideRequestsForDriver(
  onUpdate: (rides: RideBooking[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const q = query(
    collection(db, 'ride_bookings'),
    where('status', '==', 'requested')
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => mapDocToRide(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      onUpdate(list);
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

export function subscribeDriverAssignedRides(
  driverUid: string,
  onUpdate: (rides: RideBooking[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const cleanUid = sanitizeId(driverUid);
  const q = query(
    collection(db, 'ride_bookings'),
    where('driverUid', '==', cleanUid)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => mapDocToRide(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      onUpdate(list);
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

export function subscribeAllRideBookingsForAdmin(
  onUpdate: (rides: RideBooking[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  return onSnapshot(
    collection(db, 'ride_bookings'),
    (snap) => {
      const list = snap.docs
        .map((d) => mapDocToRide(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      onUpdate(list);
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

export async function createRideBookingInFirestore(
  input: Omit<
    RideBooking,
    | 'bookingId'
    | 'status'
    | 'driverUid'
    | 'driverName'
    | 'driverPhone'
    | 'vehicleId'
    | 'vehicleModel'
    | 'vehicleRegNumber'
    | 'vehiclePhotoUrl'
    | 'cancelledBy'
    | 'cancellationReason'
    | 'statusUpdatedAt'
    | 'createdAt'
    | 'updatedAt'
  >
): Promise<string> {
  const bookingId = sanitizeId(
    `VP-RIDE-${Date.now().toString(36).toUpperCase()}-${Math.random()
      .toString(36)
      .slice(2, 5)
      .toUpperCase()}`
  );
  const nowIso = new Date().toISOString();
  const digits = String(input.customerPhone || '').replace(/\D/g, '').slice(-10);

  try {
    await setDoc(doc(db, 'ride_bookings', bookingId), {
      bookingId,
      customerUid: sanitizeId(input.customerUid),
      customerName: String(input.customerName || '').trim().slice(0, 120),
      customerPhone: digits,
      vehicleType: String(input.vehicleType || 'toto').slice(0, 64),
      vehicleTypeName: String(input.vehicleTypeName || '').trim().slice(0, 80),
      requestedVehicleId: String(input.requestedVehicleId || '').slice(0, 128),
      pickupLocationName: String(input.pickupLocationName || '').trim().slice(0, 200),
      pickupAddress: String(input.pickupAddress || '').trim().slice(0, 240),
      pickupLat: Number(input.pickupLat),
      pickupLng: Number(input.pickupLng),
      destinationLocationName: String(input.destinationLocationName || '').trim().slice(0, 200),
      destinationAddress: String(input.destinationAddress || '').trim().slice(0, 240),
      destinationLat: Number(input.destinationLat),
      destinationLng: Number(input.destinationLng),
      distanceKm: Math.max(0.5, Math.min(500, Number(input.distanceKm || 1))),
      durationMinutes: Math.max(1, Math.min(1440, Math.round(Number(input.durationMinutes || 10)))),
      estimatedFare: Math.max(0, Math.round(Number(input.estimatedFare || 0))),
      fareSummary: String(input.fareSummary || '').trim().slice(0, 200),
      passengers: Math.max(1, Math.min(25, Math.round(Number(input.passengers || 1)))),
      scheduleMode: input.scheduleMode === 'later' ? 'later' : 'now',
      scheduledFor: String(input.scheduledFor || '').slice(0, 64),
      notes: String(input.notes || '').trim().slice(0, 400),
      status: 'requested',
      driverUid: '',
      driverName: '',
      driverPhone: '',
      vehicleId: '',
      vehicleModel: '',
      vehicleRegNumber: '',
      vehiclePhotoUrl: '',
      cancelledBy: '',
      cancellationReason: '',
      statusUpdatedAt: nowIso,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return bookingId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `ride_bookings/${bookingId}`);
  }
}

export async function acceptRideRequestByDriver(
  bookingId: string,
  driver: DriverProfile,
  vehicle: DriverVehicle
): Promise<void> {
  const cleanId = sanitizeId(bookingId);
  try {
    await updateDoc(doc(db, 'ride_bookings', cleanId), {
      status: 'accepted',
      driverUid: sanitizeId(driver.uid),
      driverName: String(driver.fullName || '').trim().slice(0, 120),
      driverPhone: String(driver.phone || '').replace(/\D/g, '').slice(-10),
      vehicleId: sanitizeId(vehicle.id),
      vehicleModel: String(vehicle.modelName || '').trim().slice(0, 100),
      vehicleRegNumber: String(vehicle.regNumber || '').trim().toUpperCase().slice(0, 32),
      vehiclePhotoUrl: String(vehicle.photoUrl || '').slice(0, MAX_IMAGE_LEN),
      statusUpdatedAt: new Date().toISOString(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `ride_bookings/${cleanId}`);
  }
}

export async function updateRideStatusByDriver(
  bookingId: string,
  nextStatus: 'arriving' | 'started' | 'completed' | 'cancelled',
  cancellationReason = ''
): Promise<void> {
  const cleanId = sanitizeId(bookingId);
  try {
    await updateDoc(doc(db, 'ride_bookings', cleanId), {
      status: nextStatus,
      cancelledBy: nextStatus === 'cancelled' ? 'driver' : '',
      cancellationReason:
        nextStatus === 'cancelled'
          ? String(cancellationReason || 'Cancelled by driver').slice(0, 300)
          : '',
      statusUpdatedAt: new Date().toISOString(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `ride_bookings/${cleanId}`);
  }
}

export async function cancelRideBookingInFirestore(
  bookingId: string,
  cancelledBy: 'customer' | 'admin',
  reason = ''
): Promise<void> {
  const cleanId = sanitizeId(bookingId);
  try {
    await updateDoc(doc(db, 'ride_bookings', cleanId), {
      status: 'cancelled',
      cancelledBy,
      cancellationReason: String(reason || '').trim().slice(0, 300),
      statusUpdatedAt: new Date().toISOString(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `ride_bookings/${cleanId}`);
  }
}

export async function updateRideByAdminInFirestore(
  bookingId: string,
  patch: Partial<
    Pick<
      RideBooking,
      | 'status'
      | 'estimatedFare'
      | 'fareSummary'
      | 'cancelledBy'
      | 'cancellationReason'
      | 'driverUid'
      | 'driverName'
      | 'driverPhone'
      | 'vehicleId'
      | 'vehicleModel'
      | 'vehicleRegNumber'
      | 'vehiclePhotoUrl'
    >
  >
): Promise<void> {
  const cleanId = sanitizeId(bookingId);
  try {
    await updateDoc(doc(db, 'ride_bookings', cleanId), {
      ...patch,
      statusUpdatedAt: new Date().toISOString(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `ride_bookings/${cleanId}`);
  }
}

export async function deleteRideBookingInFirestore(
  bookingId: string
): Promise<void> {
  const cleanId = sanitizeId(bookingId);
  try {
    await deleteDoc(doc(db, 'ride_bookings', cleanId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `ride_bookings/${cleanId}`);
  }
}
