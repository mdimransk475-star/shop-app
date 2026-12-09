import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AdvancedMarker,
  APILoadingStatus,
  APIProvider,
  Map as GoogleMap,
  MapMouseEvent,
  Pin,
  useApiLoadingStatus,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import { Crosshair, Loader2, MapPin, Navigation, Search, X } from 'lucide-react';
import { DEFAULT_MAP_CENTER } from '../../config/appConfig';
import { computeHaversineKm } from '../../services/transportService';
import { Language, LatLngPoint } from '../../types/parchi';

const GOOGLE_MAPS_API_KEY =
  (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined)?.trim() || '';

export interface LocationSelection {
  label: string;
  point: LatLngPoint;
}

export interface RouteMetrics {
  distanceKm: number;
  durationMinutes: number;
  source: 'google_routes' | 'estimated';
}

interface InteractiveRouteMapProps {
  lang: Language;
  quotaExceeded: boolean;
  pickup: LocationSelection | null;
  destination: LocationSelection | null;
  onChangePickup: (next: LocationSelection) => void;
  onChangeDestination: (next: LocationSelection) => void;
  onRouteMetrics: (metrics: RouteMetrics | null) => void;
}

function serializePoint(pt: LatLngPoint | null): string {
  if (!pt) return '';
  return `${pt.lat.toFixed(6)},${pt.lng.toFixed(6)}`;
}

function usePlaceAutocomplete(
  inputString: string,
  enabled: boolean
): {
  suggestions: google.maps.places.AutocompleteSuggestion[];
  isLoading: boolean;
  error: Error | null;
  retry: () => void;
  resetSession: () => void;
} {
  const placesLib = useMapsLibrary('places');
  const sessionTokenRef =
    useRef<google.maps.places.AutocompleteSessionToken | null>(null);
  const lastFetchedKeyRef = useRef<string | null>(null);
  const [suggestions, setSuggestions] = useState<
    google.maps.places.AutocompleteSuggestion[]
  >([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  const trimmed = inputString.trim();

  useEffect(() => {
    if (!enabled || !placesLib) return;

    if (trimmed.length < 2) {
      lastFetchedKeyRef.current = null;
      setSuggestions((prev) => (prev.length > 0 ? [] : prev));
      setError(null);
      setIsLoading(false);
      return;
    }

    const requestKey = `${trimmed}::IN::${retryCount}`;
    if (lastFetchedKeyRef.current === requestKey) return;

    let cancelled = false;
    let completed = false;

    const timerId = window.setTimeout(() => {
      if (cancelled) return;
      lastFetchedKeyRef.current = requestKey;

      const { AutocompleteSessionToken, AutocompleteSuggestion } = placesLib;
      if (!sessionTokenRef.current) {
        sessionTokenRef.current = new AutocompleteSessionToken();
      }

      const request: google.maps.places.AutocompleteRequest = {
        input: trimmed,
        includedRegionCodes: ['in'],
        sessionToken: sessionTokenRef.current,
      };

      setIsLoading(true);
      setError(null);

      AutocompleteSuggestion.fetchAutocompleteSuggestions(request)
        .then((res) => {
          if (cancelled) return;
          completed = true;
          setSuggestions(res.suggestions || []);
          setIsLoading(false);
        })
        .catch((err: unknown) => {
          if (cancelled) return;
          completed = true;
          setSuggestions([]);
          setIsLoading(false);
          setError(err instanceof Error ? err : new Error(String(err)));
        });
    }, 320);

    return () => {
      cancelled = true;
      window.clearTimeout(timerId);
      if (!completed) {
        if (lastFetchedKeyRef.current === requestKey) {
          lastFetchedKeyRef.current = null;
        }
        setIsLoading(false);
      }
    };
  }, [placesLib, enabled, trimmed, retryCount]);

  const retry = useCallback(() => {
    lastFetchedKeyRef.current = null;
    setError(null);
    setRetryCount((c) => c + 1);
  }, []);

  const resetSession = useCallback(() => {
    sessionTokenRef.current = null;
    lastFetchedKeyRef.current = null;
    setError(null);
    setSuggestions([]);
    setIsLoading(false);
  }, []);

  return { suggestions, isLoading, error, retry, resetSession };
}

function PlaceSearchInput({
  lang,
  label,
  value,
  placeholder,
  pinColorClass,
  onSelectLocation,
  onManualTextChange,
}: {
  lang: Language;
  label: string;
  value: string;
  placeholder: string;
  pinColorClass: string;
  onSelectLocation: (loc: LocationSelection) => void;
  onManualTextChange: (text: string) => void;
}) {
  const placesLib = useMapsLibrary('places');
  const [queryText, setQueryText] = useState(value);
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    setQueryText(value);
  }, [value]);

  const { suggestions, isLoading, error, retry, resetSession } =
    usePlaceAutocomplete(queryText, focused);

  async function handleSelectSuggestion(
    suggestion: google.maps.places.AutocompleteSuggestion
  ) {
    if (!placesLib || !suggestion.placePrediction) return;
    const place = suggestion.placePrediction.toPlace();
    const fallbackLabel = suggestion.placePrediction.text.text;
    try {
      await place.fetchFields({
        fields: ['displayName', 'formattedAddress', 'location'],
      });
      const loc = place.location;
      if (loc) {
        const displayLabel =
          place.formattedAddress || place.displayName || fallbackLabel;
        setQueryText(displayLabel);
        setFocused(false);
        resetSession();
        onSelectLocation({
          label: displayLabel,
          point: { lat: loc.lat(), lng: loc.lng() },
        });
      }
    } catch (err) {
      console.error('Place detail fetch halted:', err);
    }
  }

  return (
    <div className="relative">
      <label className="mb-1 flex items-center gap-1.5 text-xs font-bold text-stone-700">
        <span className={`inline-block h-2.5 w-2.5 rounded-full ${pinColorClass}`} />
        <span>{label}</span>
      </label>
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
        <input
          type="text"
          value={queryText}
          onFocus={() => setFocused(true)}
          onBlur={() => {
            window.setTimeout(() => setFocused(false), 180);
          }}
          onChange={(e) => {
            setQueryText(e.target.value);
            onManualTextChange(e.target.value);
          }}
          placeholder={placeholder}
          className="min-h-[42px] w-full rounded-xl border border-stone-300 bg-white pl-9 pr-9 text-xs font-medium text-stone-900 placeholder:text-stone-400 focus:border-[#14532d] focus:outline-none sm:text-sm"
        />
        {queryText && (
          <button
            type="button"
            onClick={() => {
              setQueryText('');
              onManualTextChange('');
              resetSession();
            }}
            aria-label={lang === 'bn' ? 'মুছুন' : 'Clear'}
            className="absolute right-2.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg text-stone-400 hover:bg-stone-100 hover:text-stone-700"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {focused && (isLoading || suggestions.length > 0 || error) && (
        <div className="absolute left-0 right-0 z-20 mt-1 max-h-56 overflow-y-auto rounded-xl border border-stone-200 bg-white p-1 shadow-lg">
          {isLoading && (
            <div className="flex items-center gap-2 px-3 py-2 text-xs text-stone-500">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#14532d]" />
              <span>{lang === 'bn' ? 'লোকেশন খোঁজা হচ্ছে...' : 'Searching locations...'}</span>
            </div>
          )}
          {error && (
            <div className="flex items-center justify-between gap-2 px-3 py-2 text-xs text-amber-800">
              <span>{lang === 'bn' ? 'সার্চ করা যায়নি, ম্যাপে ট্যাপ করুন' : 'Search unavailable — tap map pin instead'}</span>
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  retry();
                }}
                className="font-bold text-[#14532d] underline"
              >
                {lang === 'bn' ? 'আবার চেষ্টা' : 'Retry'}
              </button>
            </div>
          )}
          {suggestions.map((s) => {
            const pred = s.placePrediction;
            if (!pred) return null;
            return (
              <button
                key={pred.placeId || pred.text.text}
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  void handleSelectSuggestion(s);
                }}
                className="flex w-full items-start gap-2 rounded-lg px-3 py-2 text-left text-xs text-stone-800 hover:bg-[#eef6f1]"
              >
                <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#14532d]" />
                <span className="line-clamp-2">{pred.text.text}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

type ComputeRoutesPromise = ReturnType<
  typeof google.maps.routes.Route.computeRoutes
>;

function RouteOverlayAndSummary({
  pickup,
  destination,
  onMetrics,
}: {
  pickup: LatLngPoint | null;
  destination: LatLngPoint | null;
  onMetrics: (m: RouteMetrics | null) => void;
}) {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');
  const polylinesRef = useRef<google.maps.Polyline[]>([]);
  const lastKeyRef = useRef<string | null>(null);
  const inFlightRef = useRef<{ key: string; promise: ComputeRoutesPromise } | null>(
    null
  );
  const onMetricsRef = useRef(onMetrics);
  const pickupRef = useRef(pickup);
  const destRef = useRef(destination);

  useEffect(() => {
    onMetricsRef.current = onMetrics;
    pickupRef.current = pickup;
    destRef.current = destination;
  });

  const originKey = serializePoint(pickup);
  const destKey = serializePoint(destination);

  useEffect(() => {
    if (!originKey || !destKey) {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
      lastKeyRef.current = null;
      inFlightRef.current = null;
      onMetricsRef.current(null);
      return;
    }

    const originPt = pickupRef.current;
    const destPt = destRef.current;
    if (!originPt || !destPt) return;

    const fallbackKm = computeHaversineKm(originPt, destPt);
    const fallbackMinutes = Math.max(4, Math.round((fallbackKm / 24) * 60));

    if (!routesLib || !map) {
      onMetricsRef.current({
        distanceKm: fallbackKm,
        durationMinutes: fallbackMinutes,
        source: 'estimated',
      });
      return;
    }

    const reqKey = `${originKey}->${destKey}`;
    if (lastKeyRef.current === reqKey) {
      polylinesRef.current.forEach((p) => {
        if (p.getMap() !== map) p.setMap(map);
      });
      return;
    }

    let cancelled = false;
    let activePromise: ComputeRoutesPromise;

    if (inFlightRef.current?.key === reqKey) {
      activePromise = inFlightRef.current.promise;
    } else {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
      lastKeyRef.current = null;

      activePromise = routesLib.Route.computeRoutes({
        origin: { lat: originPt.lat, lng: originPt.lng },
        destination: { lat: destPt.lat, lng: destPt.lng },
        travelMode: 'DRIVING',
        fields: ['path', 'distanceMeters', 'durationMillis', 'viewport'],
      });
      inFlightRef.current = { key: reqKey, promise: activePromise };
    }

    activePromise
      .then(({ routes }) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === reqKey) {
          inFlightRef.current = null;
        }
        lastKeyRef.current = reqKey;

        if (!routes || routes.length === 0) {
          onMetricsRef.current({
            distanceKm: fallbackKm,
            durationMinutes: fallbackMinutes,
            source: 'estimated',
          });
          return;
        }

        const primaryRoute = routes[0];
        const newPolylines = primaryRoute.createPolylines();
        newPolylines.forEach((polyline: google.maps.Polyline) => {
          polyline.setOptions({
            strokeColor: '#14532d',
            strokeWeight: 5,
            strokeOpacity: 0.9,
          });
          polyline.setMap(map);
        });
        polylinesRef.current = newPolylines;

        if (primaryRoute.viewport) {
          map.fitBounds(primaryRoute.viewport);
        }

        const distKm = primaryRoute.distanceMeters
          ? Math.max(0.5, Math.round((primaryRoute.distanceMeters / 1000) * 10) / 10)
          : fallbackKm;
        const mins = primaryRoute.durationMillis
          ? Math.max(3, Math.round(primaryRoute.durationMillis / 60000))
          : fallbackMinutes;

        onMetricsRef.current({
          distanceKm: distKm,
          durationMinutes: mins,
          source: 'google_routes',
        });
      })
      .catch(() => {
        if (cancelled) return;
        if (inFlightRef.current?.key === reqKey) {
          inFlightRef.current = null;
        }
        // Latch failed key so identical inputs do not auto-retry
        lastKeyRef.current = reqKey;
        onMetricsRef.current({
          distanceKm: fallbackKm,
          durationMinutes: fallbackMinutes,
          source: 'estimated',
        });
      });

    return () => {
      cancelled = true;
    };
  }, [routesLib, map, originKey, destKey]);

  useEffect(() => {
    return () => {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
    };
  }, []);

  return null;
}

function InteractiveGoogleMapCanvas({
  lang,
  pickup,
  destination,
  onChangePickup,
  onChangeDestination,
  onRouteMetrics,
}: Omit<InteractiveRouteMapProps, 'quotaExceeded'>) {
  const status = useApiLoadingStatus();
  const [activePinMode, setActivePinMode] = useState<'pickup' | 'destination'>(
    'pickup'
  );
  const [gpsBusy, setGpsBusy] = useState(false);

  const handleMapClick = useCallback(
    (ev: MapMouseEvent) => {
      const latLng = ev.detail.latLng;
      if (!latLng) return;
      const point = {
        lat: Number(latLng.lat.toFixed(6)),
        lng: Number(latLng.lng.toFixed(6)),
      };
      const coordLabel = `Pin (${point.lat.toFixed(4)}, ${point.lng.toFixed(4)})`;

      if (activePinMode === 'pickup') {
        onChangePickup({
          label: pickup?.label && !pickup.label.startsWith('Pin (') ? pickup.label : coordLabel,
          point,
        });
        if (!destination) {
          setActivePinMode('destination');
        }
      } else {
        onChangeDestination({
          label:
            destination?.label && !destination.label.startsWith('Pin (')
              ? destination.label
              : coordLabel,
          point,
        });
      }
    },
    [activePinMode, pickup, destination, onChangePickup, onChangeDestination]
  );

  function handleUseMyLocation() {
    if (!navigator.geolocation) return;
    setGpsBusy(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const pt = {
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
        };
        onChangePickup({
          label:
            lang === 'bn'
              ? `আমার বর্তমান অবস্থান (${pt.lat.toFixed(4)}, ${pt.lng.toFixed(4)})`
              : `My Current Location (${pt.lat.toFixed(4)}, ${pt.lng.toFixed(4)})`,
          point: pt,
        });
        setActivePinMode('destination');
        setGpsBusy(false);
      },
      () => {
        setGpsBusy(false);
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  }

  const mapCenter =
    pickup?.point || destination?.point || DEFAULT_MAP_CENTER;

  return (
    <div className="space-y-3">
      {/* Location Search Inputs (Google Places New Autocomplete) */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <PlaceSearchInput
          lang={lang}
          label={lang === 'bn' ? 'পিকআপ লোকেশন খুঁজুন' : 'Pickup Location Search'}
          value={pickup?.label || ''}
          placeholder={
            lang === 'bn'
              ? 'গ্রাম, মোড় বা স্টেশনের নাম লিখুন...'
              : 'Search village, bazaar or station...'
          }
          pinColorClass="bg-[#15803d]"
          onSelectLocation={(loc) => {
            onChangePickup(loc);
            if (!destination) setActivePinMode('destination');
          }}
          onManualTextChange={(txt) => {
            onChangePickup({
              label: txt,
              point: pickup?.point || DEFAULT_MAP_CENTER,
            });
          }}
        />

        <PlaceSearchInput
          lang={lang}
          label={
            lang === 'bn'
              ? 'গন্তব্য (Destination) খুঁজুন'
              : 'Destination Location Search'
          }
          value={destination?.label || ''}
          placeholder={
            lang === 'bn'
              ? 'কোথায় যাবেন লিখুন...'
              : 'Search drop-off point...'
          }
          pinColorClass="bg-amber-600"
          onSelectLocation={(loc) => onChangeDestination(loc)}
          onManualTextChange={(txt) => {
            onChangeDestination({
              label: txt,
              point: destination?.point || {
                lat: DEFAULT_MAP_CENTER.lat + 0.015,
                lng: DEFAULT_MAP_CENTER.lng + 0.015,
              },
            });
          }}
        />
      </div>

      {/* Interactive Pin Mode Bar + GPS */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-stone-200 bg-[#f6f8f7] p-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setActivePinMode('pickup')}
            className={`min-h-[34px] rounded-lg px-3 text-xs font-bold transition-colors ${
              activePinMode === 'pickup'
                ? 'bg-[#14532d] text-white'
                : 'bg-white text-stone-700 border border-stone-200'
            }`}
          >
            {lang === 'bn' ? 'ম্যাপে পিকআপ পিন বসান' : 'Tap Map: Set Pickup'}
          </button>
          <button
            type="button"
            onClick={() => setActivePinMode('destination')}
            className={`min-h-[34px] rounded-lg px-3 text-xs font-bold transition-colors ${
              activePinMode === 'destination'
                ? 'bg-amber-600 text-white'
                : 'bg-white text-stone-700 border border-stone-200'
            }`}
          >
            {lang === 'bn'
              ? 'ম্যাপে গন্তব্য পিন বসান'
              : 'Tap Map: Set Destination'}
          </button>
        </div>

        <button
          type="button"
          onClick={handleUseMyLocation}
          disabled={gpsBusy}
          className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-[#14532d]/30 bg-white px-3 text-xs font-bold text-[#14532d] hover:bg-[#eef6f1] disabled:opacity-60"
        >
          {gpsBusy ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Crosshair className="h-3.5 w-3.5" />
          )}
          <span>
            {lang === 'bn' ? 'আমার GPS লোকেশন' : 'Use My GPS Location'}
          </span>
        </button>
      </div>

      {/* Explicit-Height Map Canvas */}
      {status === APILoadingStatus.FAILED ||
      status === APILoadingStatus.AUTH_FAILURE ? (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
          {lang === 'bn'
            ? 'Google Maps এখন লোড করা যায়নি। আপনি উপরের ঠিকানা ও আনুমানিক দূরত্ব ব্যবহার করে বুকিং সম্পূর্ণ করতে পারেন।'
            : 'Interactive map is temporarily unavailable. You can still enter Pickup & Destination names below to confirm your booking.'}
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-stone-200 bg-stone-100 shadow-2xs">
          <div className="h-[300px] w-full sm:h-[360px]">
            <GoogleMap
              mapId="DEMO_MAP_ID"
              defaultCenter={mapCenter}
              defaultZoom={13}
              gestureHandling="greedy"
              streetViewControl={false}
              mapTypeControl={false}
              onClick={handleMapClick}
              internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
              className="h-full w-full"
            >
              {pickup && (
                <AdvancedMarker
                  position={pickup.point}
                  draggable
                  onDragEnd={(ev) => {
                    const ll = ev.latLng;
                    if (!ll) return;
                    const pt = {
                      lat: Number(ll.lat().toFixed(6)),
                      lng: Number(ll.lng().toFixed(6)),
                    };
                    onChangePickup({
                      label:
                        pickup.label && !pickup.label.startsWith('Pin (')
                          ? pickup.label
                          : `Pin (${pt.lat.toFixed(4)}, ${pt.lng.toFixed(4)})`,
                      point: pt,
                    });
                  }}
                  title="Pickup Location"
                >
                  <Pin
                    background="#14532d"
                    borderColor="#0f3d21"
                    glyphColor="#ffffff"
                    scale={1.15}
                  />
                </AdvancedMarker>
              )}

              {destination && (
                <AdvancedMarker
                  position={destination.point}
                  draggable
                  onDragEnd={(ev) => {
                    const ll = ev.latLng;
                    if (!ll) return;
                    const pt = {
                      lat: Number(ll.lat().toFixed(6)),
                      lng: Number(ll.lng().toFixed(6)),
                    };
                    onChangeDestination({
                      label:
                        destination.label && !destination.label.startsWith('Pin (')
                          ? destination.label
                          : `Pin (${pt.lat.toFixed(4)}, ${pt.lng.toFixed(4)})`,
                      point: pt,
                    });
                  }}
                  title="Destination Location"
                >
                  <Pin
                    background="#d97706"
                    borderColor="#92400e"
                    glyphColor="#ffffff"
                    scale={1.15}
                  />
                </AdvancedMarker>
              )}

              <RouteOverlayAndSummary
                pickup={pickup?.point || null}
                destination={destination?.point || null}
                onMetrics={onRouteMetrics}
              />
            </GoogleMap>
          </div>
          <div className="flex items-center justify-between bg-white px-3 py-1.5 text-[11px] text-stone-500 border-t border-stone-200">
            <span>
              {lang === 'bn'
                ? 'সবুজ পিন = পিকআপ · কমলা পিন = গন্তব্য (টেনে সরানো যাবে)'
                : 'Green pin = Pickup · Amber pin = Destination (drag pins to adjust)'}
            </span>
            <span className="font-semibold text-stone-600">Google Maps</span>
          </div>
        </div>
      )}
    </div>
  );
}

export function InteractiveRouteMap({
  lang,
  quotaExceeded,
  pickup,
  destination,
  onChangePickup,
  onChangeDestination,
  onRouteMetrics,
}: InteractiveRouteMapProps) {
  const [manualKm, setManualKm] = useState(3);

  const canRenderGoogleMap = Boolean(GOOGLE_MAPS_API_KEY) && !quotaExceeded;

  useEffect(() => {
    if (canRenderGoogleMap) return;
    if (pickup && destination) {
      const km =
        pickup.point && destination.point &&
        (pickup.point.lat !== destination.point.lat ||
          pickup.point.lng !== destination.point.lng)
          ? computeHaversineKm(pickup.point, destination.point)
          : Math.max(0.5, manualKm);
      onRouteMetrics({
        distanceKm: km,
        durationMinutes: Math.max(5, Math.round((km / 24) * 60)),
        source: 'estimated',
      });
    } else {
      onRouteMetrics(null);
    }
  }, [canRenderGoogleMap, pickup, destination, manualKm, onRouteMetrics]);

  if (!canRenderGoogleMap) {
    return (
      <div className="space-y-3 rounded-2xl border border-stone-200 bg-[#f6f8f7] p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-bold text-stone-700">
              {lang === 'bn' ? 'পিকআপ এলাকা / পয়েন্ট' : 'Pickup Area / Landmark'}
            </label>
            <input
              type="text"
              value={pickup?.label || ''}
              onChange={(e) =>
                onChangePickup({
                  label: e.target.value,
                  point: pickup?.point || DEFAULT_MAP_CENTER,
                })
              }
              placeholder={
                lang === 'bn' ? 'যেমন: বটতলা মোড়' : 'e.g., Bottola More'
              }
              className="min-h-[42px] w-full rounded-xl border border-stone-300 bg-white px-3 text-xs font-medium text-stone-900 focus:border-[#14532d] focus:outline-none sm:text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-bold text-stone-700">
              {lang === 'bn' ? 'গন্তব্য এলাকা / পয়েন্ট' : 'Destination Area / Point'}
            </label>
            <input
              type="text"
              value={destination?.label || ''}
              onChange={(e) =>
                onChangeDestination({
                  label: e.target.value,
                  point: destination?.point || {
                    lat: DEFAULT_MAP_CENTER.lat + 0.02,
                    lng: DEFAULT_MAP_CENTER.lng + 0.02,
                  },
                })
              }
              placeholder={
                lang === 'bn' ? 'যেমন: রেল স্টেশন' : 'e.g., Railway Station'
              }
              className="min-h-[42px] w-full rounded-xl border border-stone-300 bg-white px-3 text-xs font-medium text-stone-900 focus:border-[#14532d] focus:outline-none sm:text-sm"
            />
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <span className="inline-flex items-center gap-1.5 text-xs text-stone-600">
            <Navigation className="h-3.5 w-3.5 text-[#14532d]" />
            <span>
              {lang === 'bn'
                ? 'আনুমানিক দূরত্ব (কিমি):'
                : 'Approx Distance (km):'}
            </span>
          </span>
          <input
            type="number"
            min={0.5}
            max={120}
            step={0.5}
            value={manualKm}
            onChange={(e) =>
              setManualKm(Math.max(0.5, Math.min(120, Number(e.target.value) || 1)))
            }
            className="font-mono-nums min-h-[38px] w-24 rounded-xl border border-stone-300 bg-white px-3 text-xs font-bold text-stone-900"
          />
        </div>
      </div>
    );
  }

  return (
    <APIProvider
      apiKey={GOOGLE_MAPS_API_KEY}
      libraries={['marker', 'places', 'routes']}
      language={lang === 'bn' ? 'bn' : 'en'}
      region="IN"
    >
      <InteractiveGoogleMapCanvas
        lang={lang}
        pickup={pickup}
        destination={destination}
        onChangePickup={onChangePickup}
        onChangeDestination={onChangeDestination}
        onRouteMetrics={onRouteMetrics}
      />
    </APIProvider>
  );
}
