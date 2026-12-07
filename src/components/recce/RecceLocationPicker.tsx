import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AdvancedMarker,
  Map as GoogleMap,
  Pin,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  Loader2,
  LocateFixed,
  MapPin,
  Search,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { RecceCategory, RecceLocationSource } from '../../types';

export interface RecceLocationValue {
  latitude: number | null;
  longitude: number | null;
  fullAddress: string;
  area: string;
  city: string;
  pinCode: string;
  googlePlaceId: string | null;
  gpsAccuracyMeters: number | null;
  locationCapturedAt: string | null;
  locationSource: RecceLocationSource;
}

interface RecceLocationPickerProps {
  value: RecceLocationValue;
  category: RecceCategory;
  onChange: (next: RecceLocationValue) => void;
}

const DEFAULT_CENTER: google.maps.LatLngLiteral = { lat: 17.385, lng: 78.4867 }; // Hyderabad default viewport center

const CATEGORY_PIN_COLORS: Record<RecceCategory, { background: string; border: string }> = {
  Community: { background: '#2563EB', border: '#1E40AF' },
  Gym: { background: '#16A34A', border: '#14532D' },
  'Retail Store': { background: '#EA580C', border: '#9A3412' },
};

function isMapsKeyConfigured(): boolean {
  const key = String(import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '').trim();
  return Boolean(key && !key.startsWith('MY_'));
}

interface PlaceSuggestionItem {
  id: string;
  mainText: string;
  secondaryText: string;
  prediction: google.maps.places.PlacePrediction;
}

const MapViewportController: React.FC<{
  target: google.maps.LatLngLiteral | null;
  zoom?: number;
}> = ({ target, zoom = 16 }) => {
  const map = useMap();
  const lastCenteredRef = useRef<string>('');

  useEffect(() => {
    if (!map || !target) return;
    const key = `${target.lat.toFixed(6)},${target.lng.toFixed(6)}`;
    if (lastCenteredRef.current === key) return;
    lastCenteredRef.current = key;
    map.panTo(target);
    if ((map.getZoom() ?? 0) < 14) {
      map.setZoom(zoom);
    }
  }, [map, target?.lat, target?.lng, zoom]);

  return null;
};

function extractAddressParts(components: google.maps.places.AddressComponent[] | undefined): {
  area: string;
  city: string;
  pinCode: string;
} {
  if (!Array.isArray(components)) return { area: '', city: '', pinCode: '' };
  const findByTypes = (...types: string[]) => {
    for (const t of types) {
      const comp = components.find((c) => Array.isArray(c.types) && c.types.includes(t));
      if (comp?.longText) return comp.longText;
    }
    return '';
  };
  return {
    area: findByTypes('sublocality_level_1', 'sublocality_level_2', 'sublocality', 'neighborhood', 'route'),
    city: findByTypes('locality', 'administrative_area_level_2', 'administrative_area_level_1'),
    pinCode: findByTypes('postal_code'),
  };
}

const PlacesLibraryBridge: React.FC<{
  onReady: (lib: google.maps.PlacesLibrary | null) => void;
}> = ({ onReady }) => {
  const placesLib = useMapsLibrary('places');
  useEffect(() => {
    onReady(placesLib);
  }, [placesLib, onReady]);
  return null;
};

export const RecceLocationPicker: React.FC<RecceLocationPickerProps> = ({
  value,
  category,
  onChange,
}) => {
  const mapsReady = isMapsKeyConfigured();
  const [placesLib, setPlacesLib] = useState<google.maps.PlacesLibrary | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [suggestions, setSuggestions] = useState<PlaceSuggestionItem[]>([]);
  const [searchingPlaces, setSearchingPlaces] = useState(false);
  const [capturingGps, setCapturingGps] = useState(false);
  const [reverseLoading, setReverseLoading] = useState(false);
  const [locError, setLocError] = useState<string | null>(null);
  const [locNotice, setLocNotice] = useState<string | null>(null);

  const sessionTokenRef = useRef<google.maps.places.AutocompleteSessionToken | null>(null);
  const valueRef = useRef(value);
  useEffect(() => {
    valueRef.current = value;
  }, [value]);

  const pinStyle = CATEGORY_PIN_COLORS[category] || CATEGORY_PIN_COLORS.Community;
  const hasCoordinates =
    value.latitude !== null &&
    value.longitude !== null &&
    Number.isFinite(value.latitude) &&
    Number.isFinite(value.longitude);

  const markerPosition: google.maps.LatLngLiteral | null = hasCoordinates
    ? { lat: Number(value.latitude), lng: Number(value.longitude) }
    : null;

  const reverseEnrichCoordinates = useCallback(
    async (
      lat: number,
      lng: number,
      source: RecceLocationSource,
      gpsAccuracyMeters: number | null = null
    ) => {
      const nowIso = new Date().toISOString();
      const baseNext: RecceLocationValue = {
        ...valueRef.current,
        latitude: Number(lat.toFixed(6)),
        longitude: Number(lng.toFixed(6)),
        gpsAccuracyMeters,
        locationCapturedAt: nowIso,
        locationSource: source,
      };
      onChange(baseNext);

      setReverseLoading(true);
      try {
        const res = await apiFetch<{
          available: boolean;
          formattedAddress: string;
          area: string;
          city: string;
          pinCode: string;
          placeId: string | null;
        }>(`/api/maps/reverse-geocode?lat=${encodeURIComponent(lat)}&lng=${encodeURIComponent(lng)}`);
        if (res.available) {
          onChange({
            ...baseNext,
            fullAddress: res.formattedAddress || baseNext.fullAddress,
            area: res.area || baseNext.area,
            city: res.city || baseNext.city,
            pinCode: res.pinCode || baseNext.pinCode,
            googlePlaceId: res.placeId || baseNext.googlePlaceId,
          });
        }
      } catch {
        // Keep exact coordinates; user can enter/refine address fields manually
      } finally {
        setReverseLoading(false);
      }
    },
    [onChange]
  );

  // Debounced Places Autocomplete (New API)
  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (!placesLib || trimmed.length < 3) {
      setSuggestions([]);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setSearchingPlaces(true);
      try {
        if (!sessionTokenRef.current) {
          sessionTokenRef.current = new placesLib.AutocompleteSessionToken();
        }
        const { suggestions: raw } = await placesLib.AutocompleteSuggestion.fetchAutocompleteSuggestions({
          input: trimmed,
          sessionToken: sessionTokenRef.current,
          includedRegionCodes: ['in'],
        });
        if (cancelled) return;
        const mapped: PlaceSuggestionItem[] = (raw || [])
          .map((s) => s.placePrediction)
          .filter((p): p is google.maps.places.PlacePrediction => Boolean(p))
          .slice(0, 6)
          .map((p) => ({
            id: p.placeId || p.text.toString(),
            mainText: p.mainText?.toString() || p.text.toString(),
            secondaryText: p.secondaryText?.toString() || '',
            prediction: p,
          }));
        setSuggestions(mapped);
      } catch {
        if (!cancelled) setSuggestions([]);
      } finally {
        if (!cancelled) setSearchingPlaces(false);
      }
    }, 350);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [placesLib, searchQuery]);

  const handleSelectPrediction = async (item: PlaceSuggestionItem) => {
    setLocError(null);
    setLocNotice(null);
    setSuggestions([]);
    setSearchingPlaces(true);
    try {
      const place = item.prediction.toPlace();
      await place.fetchFields({
        fields: ['displayName', 'formattedAddress', 'location', 'addressComponents', 'id'],
      });
      sessionTokenRef.current = null;
      const loc = place.location;
      if (!loc) {
        setLocError('Selected place did not include map coordinates. Click on the map to pin manually.');
        return;
      }
      const lat = typeof loc.lat === 'function' ? loc.lat() : Number((loc as any).lat);
      const lng = typeof loc.lng === 'function' ? loc.lng() : Number((loc as any).lng);
      const parts = extractAddressParts(place.addressComponents);
      const nowIso = new Date().toISOString();

      onChange({
        ...valueRef.current,
        latitude: Number(lat.toFixed(6)),
        longitude: Number(lng.toFixed(6)),
        fullAddress: place.formattedAddress || item.mainText || valueRef.current.fullAddress,
        area: parts.area || valueRef.current.area,
        city: parts.city || valueRef.current.city,
        pinCode: parts.pinCode || valueRef.current.pinCode,
        googlePlaceId: place.id || item.prediction.placeId || null,
        gpsAccuracyMeters: null,
        locationCapturedAt: nowIso,
        locationSource: 'PLACE_SEARCH',
      });
      setSearchQuery(place.displayName ? `${place.displayName}` : item.mainText);
      setLocNotice('Location selected from Google Places. You can drag the pin to fine-tune the exact entrance.');
    } catch (err: any) {
      setLocError(err?.message || 'Unable to load place details. Please click on the map to pin manually.');
    } finally {
      setSearchingPlaces(false);
    }
  };

  const handleTextSearchSubmit = async () => {
    const q = searchQuery.trim();
    if (!q || !placesLib) return;
    setLocError(null);
    setLocNotice(null);
    setSearchingPlaces(true);
    try {
      const { places } = await placesLib.Place.searchByText({
        textQuery: q,
        fields: ['displayName', 'formattedAddress', 'location', 'addressComponents', 'id'],
        maxResultCount: 1,
        region: 'in',
      });
      const first = places?.[0];
      if (!first?.location) {
        setLocError('No matching location found. Try refining the query or click directly on the map.');
        return;
      }
      const lat = first.location.lat();
      const lng = first.location.lng();
      const parts = extractAddressParts(first.addressComponents);
      onChange({
        ...valueRef.current,
        latitude: Number(lat.toFixed(6)),
        longitude: Number(lng.toFixed(6)),
        fullAddress: first.formattedAddress || q,
        area: parts.area || valueRef.current.area,
        city: parts.city || valueRef.current.city,
        pinCode: parts.pinCode || valueRef.current.pinCode,
        googlePlaceId: first.id || null,
        gpsAccuracyMeters: null,
        locationCapturedAt: new Date().toISOString(),
        locationSource: 'PLACE_SEARCH',
      });
      setSuggestions([]);
      setLocNotice('Place pinned from search. Drag marker if needed to adjust the exact spot.');
    } catch (err: any) {
      setLocError(err?.message || 'Place search failed. Use map click or GPS capture.');
    } finally {
      setSearchingPlaces(false);
    }
  };

  const handleCaptureGps = () => {
    setLocError(null);
    setLocNotice(null);
    if (!navigator.geolocation) {
      setLocError('Geolocation is not supported in this browser. Search or click the map to pin location.');
      return;
    }
    setCapturingGps(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        setCapturingGps(false);
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        const accuracy = Number.isFinite(pos.coords.accuracy) ? Math.round(pos.coords.accuracy) : null;
        await reverseEnrichCoordinates(lat, lng, 'GPS', accuracy);
        setLocNotice(
          accuracy
            ? `Live GPS coordinates captured (±${accuracy}m accuracy).`
            : 'Live GPS coordinates captured.'
        );
      },
      (err) => {
        setCapturingGps(false);
        if (err.code === err.PERMISSION_DENIED) {
          setLocError(
            'GPS permission was denied. Please enable location permission or search/pin the location manually on the map.'
          );
        } else {
          setLocError(
            'Unable to acquire GPS fix. Please use Google Places search or click on the map to select the location.'
          );
        }
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
    );
  };

  return (
    <div className="space-y-3 rounded-xl border border-[#E2EAE3] bg-[#F8FAF8] p-4">
      {mapsReady && <PlacesLibraryBridge onReady={setPlacesLib} />}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-xs font-semibold text-[#111C14] flex items-center gap-1.5">
            <MapPin className="w-4 h-4 text-[#166534]" />
            Google Maps Location Capture (GPS or Manual Pin)
          </h4>
          <p className="text-[11px] text-[#526658] mt-0.5">
            Capture live GPS at the site, search by community/gym/store name, or click/drag the pin on the map.
          </p>
        </div>

        <button
          type="button"
          onClick={handleCaptureGps}
          disabled={capturingGps}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#166534] text-white text-xs font-medium hover:bg-[#14532D] disabled:opacity-60 cursor-pointer whitespace-nowrap shrink-0"
        >
          {capturingGps ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <LocateFixed className="w-3.5 h-3.5" />
          )}
          {capturingGps ? 'Capturing GPS...' : 'Capture Current Location'}
        </button>
      </div>

      {/* Place Search Bar */}
      <div className="relative">
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-[#526658] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleTextSearchSubmit();
                }
              }}
              placeholder={
                mapsReady
                  ? `Search ${category.toLowerCase()} name, landmark, or area in India...`
                  : 'Google Maps key missing — click Capture Current Location or enter coordinates'
              }
              className="w-full pl-9 pr-3 py-2 text-xs bg-white border border-[#E2EAE3] rounded-lg focus:outline-none focus:border-[#166534]"
            />
          </div>
          <button
            type="button"
            onClick={handleTextSearchSubmit}
            disabled={!mapsReady || searchingPlaces || !searchQuery.trim()}
            className="px-3 py-2 rounded-lg border border-[#E2EAE3] bg-white text-xs font-medium text-[#111C14] hover:bg-[#F3F7F4] disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
          >
            {searchingPlaces ? 'Searching...' : 'Find Place'}
          </button>
        </div>

        {suggestions.length > 0 && (
          <div className="absolute z-30 left-0 right-0 mt-1 bg-white border border-[#E2EAE3] rounded-lg shadow-lg max-h-60 overflow-y-auto divide-y divide-[#E2EAE3]">
            {suggestions.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectPrediction(item)}
                className="w-full text-left px-3 py-2.5 hover:bg-[#F3F9F4] text-xs cursor-pointer"
              >
                <div className="font-medium text-[#111C14]">{item.mainText}</div>
                {item.secondaryText && (
                  <div className="text-[11px] text-[#526658] mt-0.5">{item.secondaryText}</div>
                )}
              </button>
            ))}
          </div>
        )}
      </div>

      {locError && (
        <div className="flex items-start gap-2 p-2.5 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-[11px] text-[#991B1B]">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{locError}</span>
        </div>
      )}

      {locNotice && !locError && (
        <div className="flex items-start gap-2 p-2.5 rounded-lg bg-[#F0FDF4] border border-[#BBF7D0] text-[11px] text-[#166534]">
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          <span>
            {locNotice}
            {reverseLoading ? ' Fetching address details...' : ''}
          </span>
        </div>
      )}

      {/* Interactive Map Picker */}
      {mapsReady ? (
        <div className="rounded-xl overflow-hidden border border-[#E2EAE3] bg-white">
          <div className="h-72 sm:h-80 w-full relative">
            <GoogleMap
              defaultCenter={markerPosition || DEFAULT_CENTER}
              defaultZoom={markerPosition ? 16 : 12}
              mapId="DEMO_MAP_ID"
              internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
              gestureHandling="greedy"
              streetViewControl={false}
              mapTypeControl={false}
              onClick={(ev) => {
                const latLng = ev.detail?.latLng;
                if (!latLng) return;
                setLocError(null);
                setLocNotice('Map pin placed manually. Drag the pin anytime to refine.');
                reverseEnrichCoordinates(latLng.lat, latLng.lng, 'MANUAL_PIN', null);
              }}
            >
              <MapViewportController target={markerPosition} />
              {markerPosition && (
                <AdvancedMarker
                  position={markerPosition}
                  draggable
                  title={`${category} Pin (drag to adjust)`}
                  onDragEnd={(ev) => {
                    const ll = ev.latLng;
                    if (!ll) return;
                    const lat = typeof ll.lat === 'function' ? ll.lat() : Number((ll as any).lat);
                    const lng = typeof ll.lng === 'function' ? ll.lng() : Number((ll as any).lng);
                    setLocError(null);
                    setLocNotice('Pin repositioned manually.');
                    reverseEnrichCoordinates(lat, lng, 'MANUAL_PIN', null);
                  }}
                >
                  <Pin
                    background={pinStyle.background}
                    borderColor={pinStyle.border}
                    glyphColor="#FFFFFF"
                  />
                </AdvancedMarker>
              )}
            </GoogleMap>
          </div>
          <div className="px-3 py-2 bg-[#F8FAF8] border-t border-[#E2EAE3] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#526658]">
            <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums">
              <span>
                Lat:{' '}
                <strong className="text-[#111C14]">
                  {hasCoordinates ? Number(value.latitude).toFixed(6) : 'Not captured'}
                </strong>
              </span>
              <span>
                Lng:{' '}
                <strong className="text-[#111C14]">
                  {hasCoordinates ? Number(value.longitude).toFixed(6) : 'Not captured'}
                </strong>
              </span>
              {value.gpsAccuracyMeters !== null && (
                <span>
                  Accuracy: <strong className="text-[#166534]">±{value.gpsAccuracyMeters}m</strong>
                </span>
              )}
              <span>
                Source: <strong className="text-[#111C14]">{value.locationSource}</strong>
              </span>
            </div>
            {hasCoordinates && (
              <a
                href={`https://www.google.com/maps/search/?api=1&query=${value.latitude},${value.longitude}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[#166534] font-medium hover:underline"
              >
                Open in Google Maps <ExternalLink className="w-3 h-3" />
              </a>
            )}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 bg-white p-3 rounded-lg border border-[#E2EAE3]">
          <div>
            <label className="block text-[11px] font-medium text-[#526658] mb-1">Latitude *</label>
            <input
              type="number"
              step="0.000001"
              value={value.latitude ?? ''}
              onChange={(e) =>
                onChange({
                  ...value,
                  latitude: e.target.value === '' ? null : Number(e.target.value),
                  locationSource: 'MANUAL_PIN',
                  locationCapturedAt: new Date().toISOString(),
                })
              }
              placeholder="e.g. 17.4435"
              className="w-full px-3 py-2 text-xs border border-[#E2EAE3] rounded-lg font-mono"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-[#526658] mb-1">Longitude *</label>
            <input
              type="number"
              step="0.000001"
              value={value.longitude ?? ''}
              onChange={(e) =>
                onChange({
                  ...value,
                  longitude: e.target.value === '' ? null : Number(e.target.value),
                  locationSource: 'MANUAL_PIN',
                  locationCapturedAt: new Date().toISOString(),
                })
              }
              placeholder="e.g. 78.3772"
              className="w-full px-3 py-2 text-xs border border-[#E2EAE3] rounded-lg font-mono"
            />
          </div>
        </div>
      )}
    </div>
  );
};
