import { apiFetch } from './api';

export interface CapturedGeoTag {
  lat: number;
  lng: number;
  accuracyM: number | null;
  locationLabel: string;
  address: string | null;
  capturedAt: string;
}

export function formatShortCoords(lat: number, lng: number): string {
  return `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
}

export function formatMapsPinUrl(lat: number, lng: number): string {
  return `https://www.google.com/maps?q=${encodeURIComponent(`${lat},${lng}`)}`;
}

export function isCoordinateOnlyLabel(value?: string | null): boolean {
  const s = String(value || '').trim();
  if (!s) return true;
  return /^(GPS\s*)?-?\d+(\.\d+)?\s*,\s*-?\d+(\.\d+)?$/i.test(s);
}

export function formatGeoDisplayAddress(rec: {
  address?: string | null;
  locationLabel?: string | null;
  lat?: number | null;
  lng?: number | null;
}): string {
  const addr = String(rec.address || '').trim();
  if (addr && !isCoordinateOnlyLabel(addr)) return addr;
  const label = String(rec.locationLabel || '').trim();
  if (label && !isCoordinateOnlyLabel(label)) return label;
  if (typeof rec.lat === 'number' && typeof rec.lng === 'number') {
    return `GPS ${formatShortCoords(rec.lat, rec.lng)}`;
  }
  return '';
}

async function tryReverseGeocode(lat: number, lng: number): Promise<{
  label: string | null;
  address: string | null;
}> {
  // 1. Authenticated backend endpoint (Google Maps Geocoding -> OSM Nominatim -> BigDataCloud)
  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 5500);
    try {
      const data = await apiFetch<{
        available: boolean;
        formattedAddress: string;
        area: string;
        city: string;
        pinCode: string;
      }>(`/api/maps/reverse-geocode?lat=${encodeURIComponent(lat)}&lng=${encodeURIComponent(lng)}`, {
        signal: controller.signal,
      });
      if (data?.available) {
        const formatted = String(data.formattedAddress || '').trim();
        const fallbackAreaCity = [data.area, data.city, data.pinCode]
          .filter((x) => typeof x === 'string' && x.trim().length > 0)
          .join(', ');
        const fullAddress = (formatted || fallbackAreaCity).slice(0, 300) || null;
        const shortLabel =
          (formatted ? formatted.slice(0, 140) : fallbackAreaCity.slice(0, 140)) || null;
        if (fullAddress || shortLabel) {
          return { label: shortLabel, address: fullAddress };
        }
      }
    } finally {
      window.clearTimeout(timer);
    }
  } catch {
    // Fall back to direct browser reverse geocoding below
  }

  // 2. Direct client-side OpenStreetMap / BigDataCloud fallback
  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 4000);
    try {
      const resp = await fetch(
        `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${encodeURIComponent(
          lat
        )}&longitude=${encodeURIComponent(lng)}&localityLanguage=en`,
        { signal: controller.signal }
      );
      if (resp.ok) {
        const bdc = await resp.json();
        const parts = Array.from(
          new Set(
            [bdc?.locality, bdc?.city, bdc?.principalSubdivision, bdc?.postcode]
              .map((x) => String(x || '').trim())
              .filter(Boolean)
          )
        );
        if (parts.length > 0) {
          const fullAddress = parts.join(', ').slice(0, 260);
          return { label: fullAddress.slice(0, 140), address: fullAddress };
        }
      }
    } finally {
      window.clearTimeout(timer);
    }
  } catch {
    // Final coordinate fallback handled by caller
  }

  return { label: null, address: null };
}

export async function captureAttendanceGeoTag(timeoutMs = 9000): Promise<{
  geo: CapturedGeoTag | null;
  error: string | null;
}> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return {
      geo: null,
      error: 'Browser GPS is unavailable on this device; saved timestamp without coordinates.',
    };
  }

  try {
    const pos = await new Promise<GeolocationPosition>((resolve, reject) => {
      navigator.geolocation.getCurrentPosition(resolve, reject, {
        enableHighAccuracy: true,
        timeout: timeoutMs,
        maximumAge: 15000,
      });
    });

    const lat = Number(pos.coords.latitude.toFixed(6));
    const lng = Number(pos.coords.longitude.toFixed(6));
    const accuracyM = Number.isFinite(pos.coords.accuracy) ? Math.round(pos.coords.accuracy) : null;
    const capturedAt = new Date().toISOString();

    const rev = await tryReverseGeocode(lat, lng);
    const locationLabel = rev.address || rev.label || `GPS ${formatShortCoords(lat, lng)}`;

    return {
      geo: {
        lat,
        lng,
        accuracyM,
        locationLabel,
        address: rev.address,
        capturedAt,
      },
      error: null,
    };
  } catch (err: any) {
    const denied = err?.code === 1;
    return {
      geo: null,
      error: denied
        ? 'Location permission was blocked. Allow GPS in browser settings to record check-in address.'
        : 'GPS signal timed out indoors; check-in time was saved without address.',
    };
  }
}
