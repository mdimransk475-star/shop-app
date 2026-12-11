import { STORAGE_KEYS } from '../config/appConfig';
import { ServiceArea, ServiceDistrict, UserSelectedLocation } from '../types/parchi';
import { computeGeoDistanceMeters } from './helpers';

export interface GeoCoords {
  lat: number;
  lng: number;
}

export function hasAttemptedAutoLocationThisSession(): boolean {
  try {
    return sessionStorage.getItem(STORAGE_KEYS.AUTO_LOC_ATTEMPTED) === '1';
  } catch {
    return false;
  }
}

export function markAutoLocationAttemptedThisSession(): void {
  try {
    sessionStorage.setItem(STORAGE_KEYS.AUTO_LOC_ATTEMPTED, '1');
  } catch {
    // ignore storage errors
  }
}

export function requestBrowserCoordinates(
  timeoutMs = 7000
): Promise<GeoCoords | null> {
  return new Promise((resolve) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      resolve(null);
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords?.latitude);
        const lng = Number(pos.coords?.longitude);
        if (Number.isFinite(lat) && Number.isFinite(lng) && (lat !== 0 || lng !== 0)) {
          resolve({ lat, lng });
        } else {
          resolve(null);
        }
      },
      () => resolve(null),
      {
        enableHighAccuracy: false,
        timeout: timeoutMs,
        maximumAge: 5 * 60 * 1000,
      }
    );
  });
}

/**
 * Matches browser coordinates to the nearest enabled ServiceArea that has real coordinates.
 * Never invents fake coordinates or snaps blindly across > 60 km.
 */
export function matchNearestServiceArea(
  coords: GeoCoords,
  districts: ServiceDistrict[],
  areas: ServiceArea[],
  maxDistanceMeters = 60000
): { location: UserSelectedLocation; distanceMeters: number } | null {
  let bestArea: ServiceArea | null = null;
  let bestDist = Infinity;

  for (const area of areas) {
    if (!area.enabled) continue;
    if (
      typeof area.lat !== 'number' ||
      typeof area.lng !== 'number' ||
      !Number.isFinite(area.lat) ||
      !Number.isFinite(area.lng) ||
      (area.lat === 0 && area.lng === 0)
    ) {
      continue;
    }
    const distObj = districts.find((d) => d.id === area.districtId && d.enabled);
    if (!distObj) continue;

    const meters = computeGeoDistanceMeters(
      coords.lat,
      coords.lng,
      area.lat,
      area.lng
    );
    if (meters < bestDist && meters <= maxDistanceMeters) {
      bestDist = meters;
      bestArea = area;
    }
  }

  if (!bestArea) return null;
  const distObj = districts.find((d) => d.id === bestArea!.districtId);
  return {
    location: {
      districtId: bestArea.districtId,
      districtName: distObj?.name || bestArea.districtName,
      areaId: bestArea.id,
      areaName: bestArea.name,
    },
    distanceMeters: bestDist,
  };
}
