import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AdvancedMarker,
  Map as GoogleMap,
  Pin,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  ExternalLink,
  LocateFixed,
  MapPin,
  Navigation,
  Route as RouteIcon,
  Square,
  X,
} from 'lucide-react';
import {
  cancelTravelTripFs,
  completeTravelTripFs,
  haversineDistanceKm,
  startTravelTripFs,
  updateTravelTripRouteFs,
} from '../lib/firestoreStore';
import { getTodayIsoLocal } from '../lib/weekUtils';
import {
  BtlEvent,
  DbUser,
  NavPage,
  TRAVEL_RATE_PER_KM,
  TravelTripItem,
  TravelVerificationMethod,
} from '../types';

interface GpsPoint {
  lat: number;
  lng: number;
  timestamp: number;
  accuracy?: number;
}

interface StoredRideState {
  tripId: string;
  points: GpsPoint[];
  gpsTrackedKm: number;
  routeDistanceKm: number | null;
}

const RIDE_STORAGE_PREFIX = 'sidsfarm_ride_';

function loadStoredRide(tripId: string): StoredRideState | null {
  try {
    const raw = localStorage.getItem(`${RIDE_STORAGE_PREFIX}${tripId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && parsed.tripId === tripId && Array.isArray(parsed.points)) {
      return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function saveStoredRide(state: StoredRideState) {
  try {
    localStorage.setItem(`${RIDE_STORAGE_PREFIX}${state.tripId}`, JSON.stringify(state));
  } catch {
    // ignore storage errors
  }
}

function clearStoredRide(tripId: string) {
  try {
    localStorage.removeItem(`${RIDE_STORAGE_PREFIX}${tripId}`);
  } catch {
    // ignore storage errors
  }
}

function isMapsApiKeyConfigured(): boolean {
  const key = String(import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '').trim();
  return Boolean(key && !key.startsWith('MY_'));
}

function formatDestinationQuery(ev: Pick<BtlEvent, 'venueName' | 'location'>): string {
  const venue = String(ev.venueName || '').trim();
  const loc = String(ev.location || '').trim();
  if (venue && loc && !venue.toLowerCase().includes(loc.toLowerCase())) {
    return `${venue}, ${loc}`;
  }
  return venue || loc || 'Hyderabad, Telangana';
}

function isEventScheduledForDate(ev: BtlEvent, isoDate: string): boolean {
  const start = String(ev.eventDate || '').trim().slice(0, 10);
  const end = String(ev.endDate || ev.eventDate || '').trim().slice(0, 10);
  if (!start) return false;
  return isoDate >= start && isoDate <= (end || start);
}

interface RouteMetrics {
  distanceMeters: number;
  durationMillis: number;
  destinationCoord?: google.maps.LatLngLiteral;
}

type ComputeRoutesPromise = ReturnType<typeof google.maps.routes.Route.computeRoutes>;

const ActiveRouteLayer: React.FC<{
  origin: google.maps.LatLngLiteral;
  destinationAddress: string;
  gpsPoints: GpsPoint[];
  currentCoord: google.maps.LatLngLiteral | null;
  onRouteResolved: (metrics: RouteMetrics) => void;
  onRouteError: (message: string) => void;
}> = ({
  origin,
  destinationAddress,
  gpsPoints,
  currentCoord,
  onRouteResolved,
  onRouteError,
}) => {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');
  const polylinesRef = useRef<google.maps.Polyline[]>([]);
  const gpsPolylineRef = useRef<google.maps.Polyline | null>(null);
  const lastFetchedKeyRef = useRef<string | null>(null);
  const inFlightRef = useRef<{ key: string; promise: ComputeRoutesPromise } | null>(null);
  const onResolvedRef = useRef(onRouteResolved);
  const onErrorRef = useRef(onRouteError);

  const [destMarkerCoord, setDestMarkerCoord] = useState<google.maps.LatLngLiteral | null>(null);

  useEffect(() => {
    onResolvedRef.current = onRouteResolved;
    onErrorRef.current = onRouteError;
  });

  const originLat = origin.lat;
  const originLng = origin.lng;
  const destKey = destinationAddress.trim();

  useEffect(() => {
    if (!routesLib || !map || !destKey) {
      polylinesRef.current.forEach((p) => p.setMap(null));
      return;
    }

    const requestKey = `${originLat.toFixed(5)},${originLng.toFixed(5)}->${destKey}:DRIVING`;
    if (lastFetchedKeyRef.current === requestKey) {
      polylinesRef.current.forEach((p) => {
        if (p.getMap() !== map) p.setMap(map);
      });
      return;
    }

    let cancelled = false;
    const reusesInFlight = inFlightRef.current?.key === requestKey;
    let activePromise: ComputeRoutesPromise;

    if (reusesInFlight && inFlightRef.current) {
      activePromise = inFlightRef.current.promise;
    } else {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
      lastFetchedKeyRef.current = null;

      const request: google.maps.routes.ComputeRoutesRequest = {
        origin: { lat: originLat, lng: originLng },
        destination: destKey,
        travelMode: 'DRIVING',
        fields: ['path', 'distanceMeters', 'durationMillis', 'viewport'],
      };

      activePromise = routesLib.Route.computeRoutes(request);
      inFlightRef.current = { key: requestKey, promise: activePromise };
    }

    activePromise
      .then(({ routes }) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current = null;
        }
        lastFetchedKeyRef.current = requestKey;
        if (!routes || routes.length === 0) {
          onErrorRef.current('Unable to resolve driving route to event venue.');
          return;
        }

        const primaryRoute = routes[0];
        const newPolylines = primaryRoute.createPolylines();
        newPolylines.forEach((polyline: google.maps.Polyline) => {
          polyline.setOptions({
            strokeColor: '#166534',
            strokeOpacity: 0.9,
            strokeWeight: 5,
          });
          polyline.setMap(map);
        });
        polylinesRef.current = newPolylines;

        if (primaryRoute.viewport) {
          map.fitBounds(primaryRoute.viewport);
        }

        let resolvedDest: google.maps.LatLngLiteral | undefined;
        const pathPts = primaryRoute.path;
        if (Array.isArray(pathPts) && pathPts.length > 0) {
          const lastPt = pathPts[pathPts.length - 1] as any;
          const lat = typeof lastPt.lat === 'function' ? lastPt.lat() : Number(lastPt.lat);
          const lng = typeof lastPt.lng === 'function' ? lastPt.lng() : Number(lastPt.lng);
          if (!Number.isNaN(lat) && !Number.isNaN(lng)) {
            resolvedDest = { lat, lng };
            setDestMarkerCoord(resolvedDest);
          }
        }

        onResolvedRef.current({
          distanceMeters: primaryRoute.distanceMeters ?? 0,
          durationMillis: primaryRoute.durationMillis ?? 0,
          destinationCoord: resolvedDest,
        });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current = null;
        }
        lastFetchedKeyRef.current = requestKey;
        const errMsg = err instanceof Error ? err.message : String(err || '');
        if (
          errMsg.includes('RESOURCE_EXHAUSTED') ||
          errMsg.includes('OVER_QUERY_LIMIT') ||
          errMsg.includes('QuotaExceeded') ||
          errMsg.includes('429')
        ) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        console.error('Route computation failed:', err);
        onErrorRef.current(
          err instanceof Error ? err.message : 'Unable to compute Google Maps route.'
        );
      });

    return () => {
      cancelled = true;
    };
  }, [routesLib, map, originLat, originLng, destKey]);

  // Draw live GPS breadcrumb path in amber so rider sees tracked trail
  useEffect(() => {
    if (!map) return;
    if (gpsPoints.length < 2) {
      if (gpsPolylineRef.current) gpsPolylineRef.current.setMap(null);
      return;
    }
    const pathCoords = gpsPoints.map((pt) => ({ lat: pt.lat, lng: pt.lng }));
    if (!gpsPolylineRef.current) {
      gpsPolylineRef.current = new google.maps.Polyline({
        path: pathCoords,
        strokeColor: '#EAB308',
        strokeOpacity: 0.95,
        strokeWeight: 4,
      });
    } else {
      gpsPolylineRef.current.setPath(pathCoords);
    }
    if (gpsPolylineRef.current.getMap() !== map) {
      gpsPolylineRef.current.setMap(map);
    }
  }, [map, gpsPoints]);

  useEffect(() => {
    return () => {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
      if (gpsPolylineRef.current) {
        gpsPolylineRef.current.setMap(null);
        gpsPolylineRef.current = null;
      }
    };
  }, []);

  return (
    <>
      <AdvancedMarker position={origin} title="Home / Ride Start">
        <Pin background="#0F3D22" borderColor="#FFFFFF" glyphColor="#FDE047" />
      </AdvancedMarker>
      {currentCoord && (
        <AdvancedMarker position={currentCoord} title="Current Live Location">
          <Pin background="#EAB308" borderColor="#111C14" glyphColor="#111C14" />
        </AdvancedMarker>
      )}
      {destMarkerCoord && (
        <AdvancedMarker position={destMarkerCoord} title={destinationAddress}>
          <Pin background="#16A34A" borderColor="#FFFFFF" glyphColor="#FFFFFF" />
        </AdvancedMarker>
      )}
    </>
  );
};

interface TravelEventLauncherPanelProps {
  currentUser: DbUser;
  events: BtlEvent[];
  trips: TravelTripItem[];
  onNavigate?: (page: NavPage, eventId?: string) => void;
  title?: string;
  compactSingleEvent?: BtlEvent | null;
}

export const TravelEventLauncherPanel: React.FC<TravelEventLauncherPanelProps> = ({
  currentUser,
  events,
  trips,
  onNavigate,
  title,
  compactSingleEvent = null,
}) => {
  const todayIso = getTodayIsoLocal();
  const [startingEventId, setStartingEventId] = useState<string | null>(null);
  const [endingTrip, setEndingTrip] = useState(false);
  const [gpsActive, setGpsActive] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [gpsBlockedByPolicy, setGpsBlockedByPolicy] = useState(false);
  const [lastAttemptedEvent, setLastAttemptedEvent] = useState<BtlEvent | null>(null);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [completionReceipt, setCompletionReceipt] = useState<{
    eventName: string;
    trackedDistanceKm: number;
    allowanceAmountInr: number;
    method: TravelVerificationMethod;
  } | null>(null);

  const [gpsPoints, setGpsPoints] = useState<GpsPoint[]>([]);
  const [gpsTrackedKm, setGpsTrackedKm] = useState<number>(0);
  const [routeSummary, setRouteSummary] = useState<{
    distanceKm: number;
    durationMins: number;
    destinationCoord?: google.maps.LatLngLiteral;
  } | null>(null);
  const [currentAccuracyMeters, setCurrentAccuracyMeters] = useState<number | null>(null);

  const watchIdRef = useRef<number | null>(null);
  const pointsRef = useRef<GpsPoint[]>([]);
  const trackedKmRef = useRef<number>(0);
  const routeSyncedTripRef = useRef<string | null>(null);

  const activeTrip = useMemo(
    () =>
      trips.find(
        (t) =>
          t.status === 'IN_PROGRESS' &&
          (t.userId === currentUser.uid ||
            t.userName.trim().toLowerCase() === currentUser.name.trim().toLowerCase())
      ) || null,
    [trips, currentUser.uid, currentUser.name]
  );

  const stopGpsWatch = () => {
    if (watchIdRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    setGpsActive(false);
  };

  // Restore or start GPS watch whenever an IN_PROGRESS trip is active for this user
  useEffect(() => {
    if (!activeTrip) {
      stopGpsWatch();
      pointsRef.current = [];
      trackedKmRef.current = 0;
      setGpsPoints([]);
      setGpsTrackedKm(0);
      setRouteSummary(null);
      setRouteError(null);
      return;
    }

    const restored = loadStoredRide(activeTrip.id);
    if (restored && restored.points.length > 0) {
      pointsRef.current = restored.points;
      trackedKmRef.current = restored.gpsTrackedKm;
      setGpsPoints(restored.points);
      setGpsTrackedKm(restored.gpsTrackedKm);
      if (restored.routeDistanceKm && !routeSummary) {
        setRouteSummary({ distanceKm: restored.routeDistanceKm, durationMins: 0 });
      }
    } else {
      const initialPt: GpsPoint = {
        lat: activeTrip.startLat,
        lng: activeTrip.startLng,
        timestamp: Date.parse(activeTrip.startedAtIso) || Date.now(),
      };
      pointsRef.current = [initialPt];
      trackedKmRef.current = Number(activeTrip.gpsTrackedKm || 0);
      setGpsPoints([initialPt]);
      setGpsTrackedKm(trackedKmRef.current);
      saveStoredRide({
        tripId: activeTrip.id,
        points: [initialPt],
        gpsTrackedKm: trackedKmRef.current,
        routeDistanceKm: activeTrip.routeDistanceKm ?? null,
      });
    }

    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsError('Location services are unavailable on this browser.');
      return;
    }

    setGpsError(null);
    setGpsActive(true);
    const id = navigator.geolocation.watchPosition(
      (pos) => {
        const nextPt: GpsPoint = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          timestamp: pos.timestamp || Date.now(),
          accuracy: pos.coords.accuracy,
        };
        setCurrentAccuracyMeters(Math.round(pos.coords.accuracy || 0));
        setGpsError(null);

        const prevPts = pointsRef.current;
        const lastPt = prevPts[prevPts.length - 1];
        if (!lastPt) {
          pointsRef.current = [nextPt];
          setGpsPoints([nextPt]);
          return;
        }

        // Ignore high-noise readings (>120m inaccuracy) unless first move
        if (pos.coords.accuracy && pos.coords.accuracy > 120 && prevPts.length > 1) {
          return;
        }

        const segKm = haversineDistanceKm(lastPt.lat, lastPt.lng, nextPt.lat, nextPt.lng);
        const dtHours = Math.max(0.0005, (nextPt.timestamp - lastPt.timestamp) / 3600000);
        const speedKmh = segKm / dtHours;

        // Ignore micro-jitter (<15m) and impossible GPS jumps (>160 km/h)
        if (segKm >= 0.015 && speedKmh <= 160) {
          const updatedKm = Number((trackedKmRef.current + segKm).toFixed(3));
          const updatedPts = [...prevPts, nextPt];
          pointsRef.current = updatedPts;
          trackedKmRef.current = updatedKm;
          setGpsPoints(updatedPts);
          setGpsTrackedKm(updatedKm);
          saveStoredRide({
            tripId: activeTrip.id,
            points: updatedPts.slice(-800),
            gpsTrackedKm: updatedKm,
            routeDistanceKm: activeTrip.routeDistanceKm ?? routeSummary?.distanceKm ?? null,
          });
        }
      },
      (err) => {
        if (err.code === 1) {
          setGpsError('Location permission denied. Enable GPS access to calculate travel allowance.');
          setGpsActive(false);
        } else {
          setGpsError('Waiting for stable GPS fix...');
        }
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 5000 }
    );
    watchIdRef.current = id;

    return () => {
      if (watchIdRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
      setGpsActive(false);
    };
  }, [activeTrip?.id]);

  const acquireCurrentPosition = async (): Promise<GeolocationPosition> => {
    const requestPos = (options: PositionOptions) =>
      new Promise<GeolocationPosition>((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(resolve, reject, options);
      });

    try {
      return await requestPos({
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 15000,
      });
    } catch (err: any) {
      // Only fall back to coarse network/Wi-Fi location when GPS hardware timed out or is unavailable
      if (err?.code === 2 || err?.code === 3) {
        return await requestPos({
          enableHighAccuracy: false,
          timeout: 10000,
          maximumAge: 60000,
        });
      }
      throw err;
    }
  };

  const handleStartToEvent = async (ev: BtlEvent) => {
    setCompletionReceipt(null);
    setGpsError(null);
    setGpsBlockedByPolicy(false);
    setLastAttemptedEvent(ev);
    setRouteError(null);

    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsError('GPS Location is not supported by this browser.');
      return;
    }

    setStartingEventId(ev.id);
    try {
      const pos = await acquireCurrentPosition();

      const created = await startTravelTripFs(currentUser, ev, {
        startLat: pos.coords.latitude,
        startLng: pos.coords.longitude,
      });

      const startPt: GpsPoint = {
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        timestamp: Date.now(),
        accuracy: pos.coords.accuracy,
      };
      saveStoredRide({
        tripId: created.id,
        points: [startPt],
        gpsTrackedKm: 0,
        routeDistanceKm: null,
      });
      setLastAttemptedEvent(null);
    } catch (err: any) {
      const rawMsg = String(err?.message || '').toLowerCase();
      const policyDenied =
        rawMsg.includes('permissions policy') ||
        rawMsg.includes('feature policy') ||
        rawMsg.includes('disabled in this document');

      if (policyDenied) {
        setGpsBlockedByPolicy(true);
        setGpsError(
          'Location is blocked inside this embedded preview frame. Reload the page or open the app directly in your mobile/desktop browser tab to enable GPS.'
        );
      } else if (err?.code === 1) {
        setGpsError(
          'Location permission is blocked in your browser. Allow Location in your browser site settings (lock icon in the address bar) and tap Retry.'
        );
      } else {
        setGpsError(
          err?.message || 'Unable to lock starting GPS location. Turn on device GPS and retry.'
        );
      }
    } finally {
      setStartingEventId(null);
    }
  };

  const handleRouteResolved = (metrics: RouteMetrics) => {
    const distanceKm = Number((metrics.distanceMeters / 1000).toFixed(2));
    const durationMins = Math.max(1, Math.round(metrics.durationMillis / 60000));
    setRouteSummary({
      distanceKm,
      durationMins,
      destinationCoord: metrics.destinationCoord,
    });
    setRouteError(null);

    if (activeTrip && routeSyncedTripRef.current !== activeTrip.id) {
      routeSyncedTripRef.current = activeTrip.id;
      saveStoredRide({
        tripId: activeTrip.id,
        points: pointsRef.current,
        gpsTrackedKm: trackedKmRef.current,
        routeDistanceKm: distanceKm,
      });
      updateTravelTripRouteFs(activeTrip.id, {
        routeDistanceKm: distanceKm,
        gpsTrackedKm: trackedKmRef.current,
        trackedPointsCount: pointsRef.current.length,
      }).catch(() => {});
    }
  };

  const handleEndRideReached = async () => {
    if (!activeTrip) return;
    setEndingTrip(true);
    setGpsError(null);

    try {
      let endLat = pointsRef.current[pointsRef.current.length - 1]?.lat ?? activeTrip.startLat;
      let endLng = pointsRef.current[pointsRef.current.length - 1]?.lng ?? activeTrip.startLng;

      if (typeof navigator !== 'undefined' && navigator.geolocation) {
        try {
          const finalPos = await new Promise<GeolocationPosition>((resolve, reject) => {
            navigator.geolocation.getCurrentPosition(resolve, reject, {
              enableHighAccuracy: true,
              timeout: 10000,
              maximumAge: 5000,
            });
          });
          endLat = finalPos.coords.latitude;
          endLng = finalPos.coords.longitude;
        } catch {
          // fall back to latest watchPosition coordinate if GPS lock times out indoors
        }
      }

      // Immediately switch GPS tracking OFF upon reaching event
      stopGpsWatch();

      const lastPt = pointsRef.current[pointsRef.current.length - 1];
      let finalGpsKm = trackedKmRef.current;
      let finalPointsCount = pointsRef.current.length;
      if (lastPt) {
        const tailSeg = haversineDistanceKm(lastPt.lat, lastPt.lng, endLat, endLng);
        if (tailSeg >= 0.015 && tailSeg <= 100) {
          finalGpsKm = Number((finalGpsKm + tailSeg).toFixed(2));
          finalPointsCount += 1;
        }
      }

      const directMovedKm = haversineDistanceKm(activeTrip.startLat, activeTrip.startLng, endLat, endLng);
      const expectedRouteKm = routeSummary?.distanceKm ?? activeTrip.routeDistanceKm ?? null;

      let verifiedKm = 0;
      let verificationMethod: TravelVerificationMethod = 'GPS_LIVE';
      let verificationNote = '';

      if (directMovedKm < 0.08 && finalGpsKm < 0.1) {
        verifiedKm = 0;
        verificationMethod = 'GPS_LIVE';
        verificationNote = 'Start and arrival GPS points are within 80m (0.00 km counted).';
      } else if (finalGpsKm >= 0.1) {
        if (expectedRouteKm && expectedRouteKm > 0) {
          if (finalGpsKm > expectedRouteKm * 1.25) {
            verifiedKm = Number((expectedRouteKm * 1.2).toFixed(2));
            verificationMethod = 'ROUTE_VERIFIED';
            verificationNote = `GPS distance (${finalGpsKm.toFixed(2)} km) aligned to verified Google route (${expectedRouteKm.toFixed(2)} km).`;
          } else if (finalGpsKm < expectedRouteKm * 0.6 && directMovedKm >= 0.25) {
            verifiedKm = Number(expectedRouteKm.toFixed(2));
            verificationMethod = 'ROUTE_VERIFIED';
            verificationNote = `Route verified via Google Maps (${expectedRouteKm.toFixed(2)} km) after background navigation.`;
          } else {
            verifiedKm = Number(finalGpsKm.toFixed(2));
            verificationMethod = 'GPS_LIVE';
            verificationNote = `Live GPS tracked commute (${verifiedKm.toFixed(2)} km).`;
          }
        } else {
          verifiedKm = Number(finalGpsKm.toFixed(2));
          verificationMethod = 'GPS_LIVE';
          verificationNote = `Live GPS tracked commute (${verifiedKm.toFixed(2)} km).`;
        }
      } else {
        verifiedKm =
          expectedRouteKm && expectedRouteKm > 0
            ? Number(expectedRouteKm.toFixed(2))
            : Number((directMovedKm * 1.2).toFixed(2));
        verificationMethod = 'ROUTE_VERIFIED';
        verificationNote = `Verified point-to-point arrival (${verifiedKm.toFixed(2)} km).`;
      }

      const result = await completeTravelTripFs(activeTrip.id, currentUser, {
        endLat,
        endLng,
        routeDistanceKm: expectedRouteKm,
        gpsTrackedKm: finalGpsKm,
        trackedDistanceKm: verifiedKm,
        trackedPointsCount: finalPointsCount,
        verificationMethod,
        notes: verificationNote,
      });

      clearStoredRide(activeTrip.id);
      setCompletionReceipt({
        eventName: activeTrip.eventName,
        trackedDistanceKm: result.trackedDistanceKm,
        allowanceAmountInr: result.allowanceAmountInr,
        method: verificationMethod,
      });
    } catch (err: any) {
      setGpsError(err?.message || 'Failed to complete ride and save allowance.');
    } finally {
      setEndingTrip(false);
    }
  };

  const handleCancelActiveRide = async () => {
    if (!activeTrip) return;
    stopGpsWatch();
    try {
      await cancelTravelTripFs(activeTrip.id, currentUser, 'Ride cancelled by member');
      clearStoredRide(activeTrip.id);
    } catch (err: any) {
      setGpsError(err?.message || 'Failed to cancel active ride.');
    }
  };

  const todayAndScheduledEvents = useMemo(() => {
    if (compactSingleEvent) return [compactSingleEvent];
    const activeOnly = events.filter((e) => e.status !== 'CANCELLED');
    const todayMatches = activeOnly.filter((e) => isEventScheduledForDate(e, todayIso));
    if (todayMatches.length > 0) return todayMatches;
    return activeOnly.filter((e) => e.status !== 'COMPLETED').slice(0, 6);
  }, [events, todayIso, compactSingleEvent]);

  const isShowingTodayExact = useMemo(() => {
    if (compactSingleEvent) return isEventScheduledForDate(compactSingleEvent, todayIso);
    return events.some((e) => e.status !== 'CANCELLED' && isEventScheduledForDate(e, todayIso));
  }, [events, todayIso, compactSingleEvent]);

  const activeTripEvent = activeTrip
    ? events.find((e) => e.id === activeTrip.eventId) || null
    : null;
  const activeDestination = activeTripEvent
    ? formatDestinationQuery(activeTripEvent)
    : activeTrip?.eventLocation || '';
  const latestPoint = gpsPoints[gpsPoints.length - 1] || null;
  const currentCoord = latestPoint ? { lat: latestPoint.lat, lng: latestPoint.lng } : null;
  const startCoord = activeTrip ? { lat: activeTrip.startLat, lng: activeTrip.startLng } : null;
  const previewKm =
    gpsTrackedKm >= 0.08
      ? gpsTrackedKm
      : routeSummary?.distanceKm ?? activeTrip?.routeDistanceKm ?? 0;
  const estimatedAllowance = (previewKm * TRAVEL_RATE_PER_KM).toFixed(2);
  const mapsConfigured = isMapsApiKeyConfigured();

  const googleMapsNavUrl = activeTrip
    ? `https://www.google.com/maps/dir/?api=1&origin=${activeTrip.startLat},${activeTrip.startLng}&destination=${encodeURIComponent(
        activeDestination
      )}&travelmode=driving`
    : '#';

  return (
    <div className="bg-white border border-[#E2EAE3] rounded-xl overflow-hidden text-xs">
      {/* Header */}
      <div className="px-4 sm:px-5 py-3.5 border-b border-[#E2EAE3] flex flex-wrap items-center justify-between gap-2 bg-[#FAFDFB]">
        <div className="flex items-center gap-2">
          <Navigation className="w-4 h-4 text-[#166534] shrink-0" />
          <h3 className="text-sm font-semibold text-[#111C14]">
            {title ||
              (activeTrip
                ? 'Active Ride to Event · Live GPS Tracking'
                : isShowingTodayExact
                ? "Today's Events · Travel & Route"
                : 'Scheduled Events · Travel & Route')}
          </h3>
        </div>
        <div className="flex items-center gap-2 font-mono text-[11px]">
          <span className="px-2 py-0.5 border border-[#DCE5DD] rounded bg-white text-[#166534] font-semibold">
            INR {TRAVEL_RATE_PER_KM} / km
          </span>
          <span
            className={`px-2 py-0.5 border rounded font-semibold ${
              gpsActive
                ? 'border-[#BBF7D0] bg-[#DCFCE7] text-[#166534]'
                : 'border-[#E2EAE3] bg-[#F8FAF8] text-[#526658]'
            }`}
          >
            {gpsActive ? 'GPS ON' : 'GPS OFF'}
          </span>
        </div>
      </div>

      {/* Completion Receipt */}
      {completionReceipt && (
        <div className="mx-4 mt-4 p-4 rounded-xl border border-[#BBF7D0] bg-[#F0F7F2] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="w-4 h-4 text-[#166534] mt-0.5 shrink-0" />
            <div>
              <div className="font-semibold text-[#111C14] text-xs sm:text-sm">
                Reached Event · GPS Location Turned Off
              </div>
              <div className="text-[#166534] font-mono tabular-nums mt-0.5">
                {completionReceipt.eventName}:{' '}
                <strong>{completionReceipt.trackedDistanceKm.toFixed(2)} km</strong> × INR{' '}
                {TRAVEL_RATE_PER_KM}/km ={' '}
                <strong>INR {completionReceipt.allowanceAmountInr.toFixed(2)}</strong>
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setCompletionReceipt(null)}
            className="self-end sm:self-center p-1.5 rounded-lg border border-[#BBF7D0] bg-white text-[#166534] cursor-pointer"
            aria-label="Dismiss travel receipt"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {gpsError && (
        <div className="mx-4 mt-4 p-3.5 rounded-lg border border-[#FECACA] bg-[#FEF2F2] text-[#991B1B] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{gpsError}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {gpsBlockedByPolicy && typeof window !== 'undefined' && (
              <a
                href={window.location.href}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#166534] text-white rounded-md font-medium hover:bg-[#14532D] whitespace-nowrap"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Open in Browser Tab
              </a>
            )}
            {lastAttemptedEvent && !activeTrip && (
              <button
                type="button"
                onClick={() => handleStartToEvent(lastAttemptedEvent)}
                disabled={Boolean(startingEventId)}
                className="min-h-[36px] px-3 py-1.5 border border-[#FCA5A5] bg-white text-[#991B1B] rounded-md font-medium hover:bg-[#FEE2E2] cursor-pointer whitespace-nowrap"
              >
                Retry Location
              </button>
            )}
          </div>
        </div>
      )}

      {/* Active Ride View with Google Map + End Ride */}
      {activeTrip && startCoord ? (
        <div className="p-4 sm:p-5 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 p-3.5 rounded-xl border border-[#BBF7D0] bg-[#F8FCF9]">
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono font-semibold text-[#166534]">{activeTrip.eventCode}</span>
                <span className="font-semibold text-sm text-[#111C14] truncate">{activeTrip.eventName}</span>
              </div>
              <div className="text-[#526658] flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="inline-flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5 text-[#166534]" />
                  {activeDestination}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  Started{' '}
                  {new Date(activeTrip.startedAtIso).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
                {currentAccuracyMeters !== null && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">Accuracy ±{currentAccuracyMeters}m</span>
                  </>
                )}
              </div>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
              <a
                href={googleMapsNavUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[44px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 border border-[#166534] text-[#166534] bg-white rounded-lg font-medium hover:bg-[#F0F7F2] whitespace-nowrap"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Navigate in Google Maps
              </a>
              <button
                type="button"
                onClick={handleEndRideReached}
                disabled={endingTrip}
                className="min-h-[44px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-[#DC2626] text-white rounded-lg font-semibold hover:bg-[#B91C1C] cursor-pointer disabled:opacity-60 whitespace-nowrap"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                {endingTrip ? 'Calculating Distance...' : 'Reached Event · Off Location & End Ride'}
              </button>
              <button
                type="button"
                onClick={handleCancelActiveRide}
                disabled={endingTrip}
                className="min-h-[44px] sm:min-h-0 px-3 py-2 border border-[#E2EAE3] bg-white text-[#526658] rounded-lg font-medium hover:bg-[#F3F7F4] cursor-pointer whitespace-nowrap"
              >
                Cancel
              </button>
            </div>
          </div>

          {/* Live Distance & Allowance Metrics */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-3 rounded-lg border border-[#E2EAE3] bg-[#F8FAF8]">
              <div className="text-[11px] text-[#526658]">Google Route Distance</div>
              <div className="mt-1 text-base font-bold font-mono tabular-nums text-[#111C14]">
                {routeSummary?.distanceKm !== undefined
                  ? `${routeSummary.distanceKm.toFixed(2)} km`
                  : activeTrip.routeDistanceKm !== null && activeTrip.routeDistanceKm !== undefined
                  ? `${activeTrip.routeDistanceKm.toFixed(2)} km`
                  : 'Calculating...'}
              </div>
              {routeSummary?.durationMins ? (
                <div className="text-[10px] text-[#6B7F71] font-mono">
                  Est. {routeSummary.durationMins} mins drive
                </div>
              ) : null}
            </div>

            <div className="p-3 rounded-lg border border-[#E2EAE3] bg-[#F8FAF8]">
              <div className="text-[11px] text-[#526658]">Live GPS Traveled</div>
              <div className="mt-1 text-base font-bold font-mono tabular-nums text-[#166534]">
                {gpsTrackedKm.toFixed(2)} km
              </div>
              <div className="text-[10px] text-[#6B7F71] font-mono">
                {gpsPoints.length} GPS point{gpsPoints.length === 1 ? '' : 's'}
              </div>
            </div>

            <div className="p-3 rounded-lg border border-[#E2EAE3] bg-[#F8FAF8]">
              <div className="text-[11px] text-[#526658]">Allowance Rate</div>
              <div className="mt-1 text-base font-bold font-mono tabular-nums text-[#111C14]">
                INR {TRAVEL_RATE_PER_KM}.00 / km
              </div>
              <div className="text-[10px] text-[#6B7F71]">Home to Event Venue</div>
            </div>

            <div className="p-3 rounded-lg border border-[#BBF7D0] bg-[#F0F7F2]">
              <div className="text-[11px] text-[#166534] font-medium">Estimated Allowance</div>
              <div className="mt-1 text-base font-bold font-mono tabular-nums text-[#166534]">
                INR {estimatedAllowance}
              </div>
              <div className="text-[10px] text-[#526658]">Finalized on End Ride</div>
            </div>
          </div>

          {routeError && (
            <div className="p-2.5 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] text-[#92400E] text-[11px]">
              {routeError} — GPS distance tracking continues normally.
            </div>
          )}

          {/* Embedded Google Map */}
          {mapsConfigured ? (
            <div className="h-64 sm:h-80 w-full rounded-xl overflow-hidden border border-[#E2EAE3]">
              <GoogleMap
                defaultCenter={currentCoord || startCoord}
                defaultZoom={13}
                mapId="DEMO_MAP_ID"
                gestureHandling="greedy"
                streetViewControl={false}
                mapTypeControl={false}
                internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
              >
                <ActiveRouteLayer
                  origin={startCoord}
                  destinationAddress={activeDestination}
                  gpsPoints={gpsPoints}
                  currentCoord={currentCoord}
                  onRouteResolved={handleRouteResolved}
                  onRouteError={setRouteError}
                />
              </GoogleMap>
            </div>
          ) : (
            <div className="p-4 rounded-xl border border-[#E2EAE3] bg-[#F8FAF8] text-[#526658] flex items-center justify-between gap-3">
              <span>Google Maps preview unavailable; live GPS distance tracking is active.</span>
              <a
                href={googleMapsNavUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3 py-1.5 bg-[#166534] text-white rounded-lg font-medium whitespace-nowrap"
              >
                Open Maps
              </a>
            </div>
          )}
        </div>
      ) : (
        /* Event Cards with "Start to Event" Button */
        <div className="p-4">
          {todayAndScheduledEvents.length === 0 ? (
            <div className="p-4 bg-[#F8FAF8] border border-[#E2EAE3] rounded-lg text-[#526658]">
              No active events scheduled yet.
            </div>
          ) : (
            <div className={`grid grid-cols-1 ${compactSingleEvent ? '' : 'md:grid-cols-2'} gap-3`}>
              {todayAndScheduledEvents.map((ev) => {
                const isToday = isEventScheduledForDate(ev, todayIso);
                const myCompletedTrip = trips.find(
                  (t) =>
                    t.eventId === ev.id &&
                    t.status === 'COMPLETED' &&
                    (t.userId === currentUser.uid ||
                      t.userName.trim().toLowerCase() === currentUser.name.trim().toLowerCase())
                );
                const isStarting = startingEventId === ev.id;

                return (
                  <div
                    key={ev.id}
                    className={`p-3.5 sm:p-4 rounded-xl border flex flex-col justify-between gap-3 ${
                      isToday ? 'border-[#BBF7D0] bg-[#F8FCF9]' : 'border-[#E2EAE3] bg-white'
                    }`}
                  >
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-semibold text-[#166534]">
                          {ev.fmNumber || ev.smNumber ? `FM ${ev.fmNumber || ev.smNumber}` : ev.eventCode}
                        </span>
                        <span className="font-mono text-[11px] text-[#526658]">
                          {isToday ? 'Today · ' : ''}
                          {ev.eventDate}
                          {ev.endDate && ev.endDate !== ev.eventDate ? ` – ${ev.endDate}` : ''}
                        </span>
                      </div>
                      <div className="text-sm font-semibold text-[#111C14]">{ev.name}</div>
                      <div className="text-[#526658] flex items-center gap-1.5">
                        <MapPin className="w-3.5 h-3.5 text-[#166534] shrink-0" />
                        <span className="truncate">{formatDestinationQuery(ev)}</span>
                      </div>
                      {myCompletedTrip && (
                        <div className="mt-1.5 px-2.5 py-1.5 rounded-lg border border-[#BBF7D0] bg-white text-[11px] font-mono tabular-nums text-[#166534]">
                          Logged: {myCompletedTrip.trackedDistanceKm.toFixed(2)} km · INR{' '}
                          {myCompletedTrip.allowanceAmountInr.toFixed(2)}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-2 pt-2 border-t border-[#E2EAE3]">
                      <button
                        type="button"
                        onClick={() => handleStartToEvent(ev)}
                        disabled={Boolean(startingEventId)}
                        className="flex-1 min-h-[44px] sm:min-h-0 flex items-center justify-center gap-1.5 px-3.5 py-2 bg-[#166534] text-white rounded-lg font-semibold hover:bg-[#14532D] cursor-pointer disabled:opacity-60 whitespace-nowrap"
                      >
                        <LocateFixed className="w-3.5 h-3.5" />
                        {isStarting
                          ? 'Turning On Location...'
                          : myCompletedTrip
                          ? 'Start Another Trip'
                          : 'Start to Event'}
                      </button>
                      {onNavigate && !compactSingleEvent && (
                        <button
                          type="button"
                          onClick={() => onNavigate('event-details', ev.id)}
                          className="min-h-[44px] sm:min-h-0 px-3 py-2 border border-[#E2EAE3] bg-white text-[#111C14] rounded-lg font-medium hover:bg-[#F3F7F4] cursor-pointer whitespace-nowrap"
                        >
                          Open
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

interface TravelAllowanceLedgerProps {
  trips: TravelTripItem[];
  title?: string;
  emptyText?: string;
  onOpenEvent?: (eventId: string) => void;
}

export const TravelAllowanceLedger: React.FC<TravelAllowanceLedgerProps> = ({
  trips,
  title = 'Travel Allowances (INR 4 / km)',
  emptyText = 'No GPS-tracked trips recorded yet.',
  onOpenEvent,
}) => {
  const completedTrips = trips.filter((t) => t.status === 'COMPLETED');
  const activeTrips = trips.filter((t) => t.status === 'IN_PROGRESS');
  const totalKm = completedTrips.reduce((sum, t) => sum + Number(t.trackedDistanceKm || 0), 0);
  const totalAllowance = completedTrips.reduce((sum, t) => sum + Number(t.allowanceAmountInr || 0), 0);

  return (
    <div className="bg-white border border-[#E2EAE3] rounded-xl overflow-hidden text-xs">
      <div className="px-4 sm:px-5 py-3.5 border-b border-[#E2EAE3] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <RouteIcon className="w-4 h-4 text-[#166534] shrink-0" />
          <h3 className="text-sm font-semibold text-[#111C14]">
            {title} ({completedTrips.length})
          </h3>
        </div>
        <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums text-[11px]">
          {activeTrips.length > 0 && (
            <span className="text-[#92400E] font-semibold">
              {activeTrips.length} En Route
            </span>
          )}
          <span className="text-[#526658]">{totalKm.toFixed(2)} km total</span>
          <span className="font-bold text-[#166534]">
            Total: INR {totalAllowance.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </span>
        </div>
      </div>

      {trips.length === 0 ? (
        <div className="p-6 text-[#526658] flex items-center gap-2">
          <CalendarDays className="w-4 h-4 text-[#6B7F71]" />
          <span>{emptyText}</span>
        </div>
      ) : (
        <>
          {/* Mobile Cards */}
          <div className="md:hidden divide-y divide-[#E2EAE3]">
            {trips.slice(0, 20).map((t) => (
              <div
                key={t.id}
                onClick={() => onOpenEvent?.(t.eventId)}
                className={`p-3.5 space-y-1.5 ${onOpenEvent ? 'cursor-pointer active:bg-[#F8FAF8]' : ''}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-semibold text-[#111C14] truncate">
                      {t.userName} ·{' '}
                      <span className="text-[#526658] font-normal">
                        {t.userTier === 'Full-Timer' ? 'Marketing Executive' : 'Intern'}
                      </span>
                    </div>
                    <div className="text-[11px] text-[#6B7F71] truncate">{t.eventName}</div>
                  </div>
                  <span className="font-mono tabular-nums font-bold text-[#166534] shrink-0">
                    {t.status === 'IN_PROGRESS'
                      ? 'En Route'
                      : t.status === 'CANCELLED'
                      ? 'Cancelled'
                      : `INR ${t.allowanceAmountInr.toFixed(2)}`}
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-[#526658]">
                  <span>
                    {t.trackedDistanceKm.toFixed(2)} km × INR {t.ratePerKm}/km
                  </span>
                  <span>{t.tripDate}</span>
                </div>
              </div>
            ))}
          </div>

          {/* Desktop Table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left">
              <thead className="bg-[#F8FAF8] text-[#526658] border-b border-[#E2EAE3]">
                <tr>
                  <th className="py-2.5 px-4 font-medium">Team Member</th>
                  <th className="py-2.5 px-3 font-medium">Event &amp; Venue</th>
                  <th className="py-2.5 px-3 font-medium">Date</th>
                  <th className="py-2.5 px-3 font-medium">Status</th>
                  <th className="py-2.5 px-3 font-medium text-right">Distance (km)</th>
                  <th className="py-2.5 px-3 font-medium text-right">Rate</th>
                  <th className="py-2.5 px-4 font-medium text-right">Total Allowance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2EAE3]">
                {trips.slice(0, 25).map((t) => (
                  <tr
                    key={t.id}
                    onClick={() => onOpenEvent?.(t.eventId)}
                    className={onOpenEvent ? 'hover:bg-[#F8FAF8] cursor-pointer' : ''}
                  >
                    <td className="py-2.5 px-4">
                      <div className="font-medium text-[#111C14]">{t.userName}</div>
                      <div className="text-[11px] text-[#6B7F71]">
                        {t.userTier === 'Full-Timer' ? 'Marketing Executive' : 'Intern'}
                      </div>
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="font-medium text-[#111C14]">{t.eventName}</div>
                      <div className="text-[11px] text-[#6B7F71] truncate max-w-[240px]">
                        {t.eventLocation}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-[#526658]">{t.tripDate}</td>
                    <td className="py-2.5 px-3 font-mono text-[11px]">
                      <span
                        className={
                          t.status === 'COMPLETED'
                            ? 'text-[#166534] font-semibold'
                            : t.status === 'IN_PROGRESS'
                            ? 'text-[#92400E] font-semibold'
                            : 'text-[#6B7F71]'
                        }
                      >
                        {t.status}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#111C14]">
                      {t.trackedDistanceKm.toFixed(2)} km
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#526658]">
                      INR {t.ratePerKm}/km
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-bold text-[#166534]">
                      INR {t.allowanceAmountInr.toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
};
