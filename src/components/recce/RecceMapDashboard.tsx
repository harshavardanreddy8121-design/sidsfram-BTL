import React, { useEffect, useMemo, useState } from 'react';
import {
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useAdvancedMarkerRef,
  useMap,
} from '@vis.gl/react-google-maps';
import {
  Building2,
  CheckCircle2,
  Compass,
  Dumbbell,
  ExternalLink,
  MapPin,
  Maximize2,
  Search,
  Store,
  Zap,
} from 'lucide-react';
import { BtlRecceItem, RecceApprovalStatus, RecceCategory } from '../../types';

interface RecceMapDashboardProps {
  recces: BtlRecceItem[];
  onSelectRecce: (recce: BtlRecceItem) => void;
}

const DEFAULT_CENTER: google.maps.LatLngLiteral = { lat: 17.385, lng: 78.4867 };

const CATEGORY_COLORS: Record<
  RecceCategory,
  { background: string; border: string; badgeBg: string; badgeText: string }
> = {
  Community: {
    background: '#2563EB',
    border: '#1E40AF',
    badgeBg: 'bg-[#EFF6FF]',
    badgeText: 'text-[#1D4ED8]',
  },
  Gym: {
    background: '#16A34A',
    border: '#14532D',
    badgeBg: 'bg-[#F0FDF4]',
    badgeText: 'text-[#15803D]',
  },
  'Retail Store': {
    background: '#EA580C',
    border: '#9A3412',
    badgeBg: 'bg-[#FFF7ED]',
    badgeText: 'text-[#C2410C]',
  },
};

function isMapsKeyConfigured(): boolean {
  const key = String(import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '').trim();
  return Boolean(key && !key.startsWith('MY_'));
}

const MapBoundsSync: React.FC<{
  recces: BtlRecceItem[];
  focusedRecce: BtlRecceItem | null;
  fitSignal: number;
}> = ({ recces, focusedRecce, fitSignal }) => {
  const map = useMap();

  useEffect(() => {
    if (!map || !focusedRecce) return;
    if (Number.isFinite(focusedRecce.latitude) && Number.isFinite(focusedRecce.longitude)) {
      map.panTo({ lat: focusedRecce.latitude, lng: focusedRecce.longitude });
      if ((map.getZoom() ?? 0) < 14) {
        map.setZoom(15);
      }
    }
  }, [map, focusedRecce?.id]);

  useEffect(() => {
    if (!map || recces.length === 0) return;
    const valid = recces.filter(
      (r) => Number.isFinite(r.latitude) && Number.isFinite(r.longitude) && (r.latitude !== 0 || r.longitude !== 0)
    );
    if (valid.length === 0) return;
    if (valid.length === 1) {
      map.panTo({ lat: valid[0].latitude, lng: valid[0].longitude });
      map.setZoom(15);
      return;
    }
    const bounds = new google.maps.LatLngBounds();
    valid.forEach((r) => bounds.extend({ lat: r.latitude, lng: r.longitude }));
    map.fitBounds(bounds, 48);
  }, [map, fitSignal]);

  return null;
};

const ReccePinMarker: React.FC<{
  recce: BtlRecceItem;
  isSelected: boolean;
  onClick: () => void;
  onCloseInfo: () => void;
  onOpenDetails: () => void;
}> = ({ recce, isSelected, onClick, onCloseInfo, onOpenDetails }) => {
  const [markerRef, marker] = useAdvancedMarkerRef();
  const colors = CATEGORY_COLORS[recce.category] || CATEGORY_COLORS.Community;

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={{ lat: recce.latitude, lng: recce.longitude }}
        title={`${recce.locationName} (${recce.category})`}
        onClick={onClick}
      >
        <Pin
          background={colors.background}
          borderColor={colors.border}
          glyphColor="#FFFFFF"
          scale={isSelected ? 1.2 : 1}
        />
      </AdvancedMarker>

      {isSelected && marker && (
        <InfoWindow anchor={marker} onCloseClick={onCloseInfo}>
          <div className="min-w-[230px] max-w-[280px] p-1 space-y-2 text-xs text-[#111C14]">
            <div className="flex items-start justify-between gap-2">
              <div>
                <span
                  className={`inline-block px-2 py-0.5 rounded text-[10px] font-semibold ${colors.badgeBg} ${colors.badgeText}`}
                >
                  {recce.category}
                </span>
                <h4 className="font-semibold text-sm text-[#111C14] mt-1 leading-snug">
                  {recce.locationName}
                </h4>
                <p className="text-[11px] text-[#526658]">
                  {recce.area}, {recce.city}
                </p>
                {recce.fullAddress && (
                  <p className="text-[10px] text-[#526658] line-clamp-1">{recce.fullAddress}</p>
                )}
              </div>
            </div>

            <div className="text-[10px] text-[#526658] bg-[#F0F7F2] px-2 py-1 rounded border border-[#BBF7D0]">
              Collected by <strong className="text-[#111C14]">{recce.conductedByName}</strong> ·{' '}
              {recce.locationSource === 'GPS'
                ? 'Live GPS'
                : recce.locationSource === 'PLACE_SEARCH'
                ? 'Place Search'
                : 'Map Pin'}{' '}
              · {recce.recceDate}
            </div>

            <div className="grid grid-cols-2 gap-1.5 text-[11px] bg-[#F8FAF8] p-2 rounded border border-[#E2EAE3]">
              {recce.category === 'Community' ? (
                <>
                  <div>
                    <div className="text-[#526658]">Occupancy</div>
                    <div className="font-semibold font-mono">
                      {recce.occupancyPercent !== null && recce.occupancyPercent !== undefined
                        ? `${recce.occupancyPercent}%`
                        : '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[#526658]">Flats (Occ/Tot)</div>
                    <div className="font-semibold font-mono">
                      {recce.occupiedFlats ?? '—'}/{recce.totalFlats ?? '—'}
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <div className="text-[#526658]">Daily Footfall</div>
                    <div className="font-semibold font-mono">
                      {recce.estimatedDailyFootfall?.toLocaleString('en-IN') ?? '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[#526658]">Commercial</div>
                    <div className="font-semibold">{recce.commercialStatus || '—'}</div>
                  </div>
                </>
              )}
              <div>
                <div className="text-[#526658]">Stall Space</div>
                <div className="font-semibold">{recce.stallSpaceAvailable ? 'Yes' : 'No'}</div>
              </div>
              <div>
                <div className="text-[#526658]">Status</div>
                <div className="font-semibold">{recce.approvalStatus}</div>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 pt-0.5">
              <a
                href={`https://www.google.com/maps/search/?api=1&query=${recce.latitude},${recce.longitude}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[11px] text-[#526658] hover:text-[#166534]"
              >
                Maps <ExternalLink className="w-3 h-3" />
              </a>
              <button
                type="button"
                onClick={onOpenDetails}
                className="px-2.5 py-1 rounded bg-[#166534] text-white text-[11px] font-medium hover:bg-[#14532D] cursor-pointer"
              >
                View Full Details
              </button>
            </div>
          </div>
        </InfoWindow>
      )}
    </>
  );
};

export const RecceMapDashboard: React.FC<RecceMapDashboardProps> = ({
  recces,
  onSelectRecce,
}) => {
  const mapsReady = isMapsKeyConfigured();
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState<'ALL' | RecceCategory>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | RecceApprovalStatus>('ALL');
  const [cityFilter, setCityFilter] = useState('ALL');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [fitSignal, setFitSignal] = useState(1);

  const cities = useMemo(
    () => Array.from(new Set(recces.map((r) => r.city).filter(Boolean))).sort(),
    [recces]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return recces.filter((r) => {
      if (catFilter !== 'ALL' && r.category !== catFilter) return false;
      if (statusFilter !== 'ALL' && r.approvalStatus !== statusFilter) return false;
      if (cityFilter !== 'ALL' && r.city !== cityFilter) return false;
      if (q) {
        const hay = `${r.recceCode} ${r.locationName} ${r.area} ${r.city} ${r.contactPersonName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [recces, search, catFilter, statusFilter, cityFilter]);

  const mappable = useMemo(
    () =>
      filtered.filter(
        (r) => Number.isFinite(r.latitude) && Number.isFinite(r.longitude) && (r.latitude !== 0 || r.longitude !== 0)
      ),
    [filtered]
  );

  const selectedRecce = useMemo(
    () => mappable.find((r) => r.id === selectedId) || null,
    [mappable, selectedId]
  );

  return (
    <div className="space-y-4">
      {/* Map Controls & Legend */}
      <div className="bg-white border border-[#E2EAE3] rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { id: 'ALL', label: `All (${recces.length})` },
                {
                  id: 'Community',
                  label: `Communities (${recces.filter((r) => r.category === 'Community').length})`,
                  dot: '#2563EB',
                },
                {
                  id: 'Gym',
                  label: `Gyms (${recces.filter((r) => r.category === 'Gym').length})`,
                  dot: '#16A34A',
                },
                {
                  id: 'Retail Store',
                  label: `Retail Stores (${recces.filter((r) => r.category === 'Retail Store').length})`,
                  dot: '#EA580C',
                },
              ] as const
            ).map((btn) => {
              const active = catFilter === btn.id;
              return (
                <button
                  key={btn.id}
                  type="button"
                  onClick={() => setCatFilter(btn.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer transition-colors ${
                    active
                      ? 'bg-[#166534] text-white border-[#166534]'
                      : 'bg-white text-[#111C14] border-[#E2EAE3] hover:bg-[#F3F7F4]'
                  }`}
                >
                  {'dot' in btn && (
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: active ? '#FACC15' : btn.dot }}
                    />
                  )}
                  <span>{btn.label}</span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => {
              setSelectedId(null);
              setFitSignal((s) => s + 1);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E2EAE3] bg-[#F8FAF8] text-xs font-medium text-[#111C14] hover:bg-[#F3F7F4] cursor-pointer"
          >
            <Maximize2 className="w-3.5 h-3.5 text-[#166534]" />
            Fit All Pins ({mappable.length})
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#526658] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search site, area, or recce code..."
              className="w-full pl-9 pr-3 py-2 border border-[#E2EAE3] rounded-lg focus:outline-none focus:border-[#166534]"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as any)}
            className="px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white"
          >
            <option value="ALL">All Approval Statuses</option>
            <option value="APPROVED">Approved Only</option>
            <option value="PENDING">Pending Review</option>
            <option value="CHANGES_REQUESTED">Changes Requested</option>
            <option value="REJECTED">Rejected</option>
          </select>
          <select
            value={cityFilter}
            onChange={(e) => setCityFilter(e.target.value)}
            className="px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white"
          >
            <option value="ALL">All Cities</option>
            {cities.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Map + Synchronized Sidebar List */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 bg-white border border-[#E2EAE3] rounded-xl overflow-hidden">
          {mapsReady ? (
            <div className="h-[400px] lg:h-[540px] w-full relative">
              <GoogleMap
                defaultCenter={
                  mappable[0]
                    ? { lat: mappable[0].latitude, lng: mappable[0].longitude }
                    : DEFAULT_CENTER
                }
                defaultZoom={12}
                mapId="DEMO_MAP_ID"
                internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
                gestureHandling="greedy"
                streetViewControl={false}
              >
                <MapBoundsSync recces={mappable} focusedRecce={selectedRecce} fitSignal={fitSignal} />
                {mappable.map((recce) => (
                  <ReccePinMarker
                    key={recce.id}
                    recce={recce}
                    isSelected={selectedId === recce.id}
                    onClick={() => setSelectedId(recce.id)}
                    onCloseInfo={() => setSelectedId(null)}
                    onOpenDetails={() => onSelectRecce(recce)}
                  />
                ))}
              </GoogleMap>
            </div>
          ) : (
            <div className="h-[400px] flex flex-col items-center justify-center p-6 text-center text-xs text-[#526658]">
              <Compass className="w-8 h-8 text-[#166534] mb-2 opacity-70" />
              <div className="font-semibold text-[#111C14]">Google Maps Key Not Configured</div>
              <p className="mt-1 max-w-sm">
                Configure <code className="font-mono">VITE_GOOGLE_MAPS_API_KEY</code> to render interactive territory markers. You can still inspect all {mappable.length} geolocated recces from the list.
              </p>
            </div>
          )}
        </div>

        <div className="bg-white border border-[#E2EAE3] rounded-xl flex flex-col max-h-[540px]">
          <div className="px-4 py-3 border-b border-[#E2EAE3] flex items-center justify-between text-xs">
            <span className="font-semibold text-[#111C14]">
              Mapped Locations ({mappable.length})
            </span>
            <span className="text-[11px] text-[#526658]">Click to focus pin</span>
          </div>
          <div className="flex-1 overflow-y-auto divide-y divide-[#E2EAE3]">
            {mappable.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#526658]">
                No recce locations match your current filters.
              </div>
            ) : (
              mappable.map((r) => {
                const active = selectedId === r.id;
                const colors = CATEGORY_COLORS[r.category] || CATEGORY_COLORS.Community;
                const Icon =
                  r.category === 'Community'
                    ? Building2
                    : r.category === 'Gym'
                    ? Dumbbell
                    : Store;
                return (
                  <div
                    key={r.id}
                    onClick={() => setSelectedId(r.id)}
                    className={`p-3.5 text-xs cursor-pointer transition-colors ${
                      active ? 'bg-[#F0FDF4]' : 'hover:bg-[#F8FAF8]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2 min-w-0">
                        <span
                          className={`p-1.5 rounded-lg shrink-0 ${colors.badgeBg} ${colors.badgeText}`}
                        >
                          <Icon className="w-3.5 h-3.5" />
                        </span>
                        <div className="min-w-0">
                          <div className="font-semibold text-[#111C14] truncate">
                            {r.locationName}
                          </div>
                          <div className="text-[11px] text-[#526658] truncate">
                            {r.area}, {r.city} · {r.conductedByName} ({r.recceDate})
                          </div>
                        </div>
                      </div>
                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#F3F7F4] text-[#526658] shrink-0">
                        {r.approvalStatus}
                      </span>
                    </div>

                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#526658]">
                      <div className="flex items-center gap-2.5">
                        {r.category === 'Community' ? (
                          <span className="font-mono text-[#111C14]">
                            {r.occupancyPercent !== null && r.occupancyPercent !== undefined
                              ? `${r.occupancyPercent}% occ`
                              : '—'}
                          </span>
                        ) : (
                          <span className="font-mono text-[#111C14]">
                            {r.estimatedDailyFootfall
                              ? `${r.estimatedDailyFootfall}/day`
                              : 'Footfall N/A'}
                          </span>
                        )}
                        {r.electricityAvailable && (
                          <span className="inline-flex items-center gap-0.5 text-[#166534]">
                            <Zap className="w-3 h-3" /> Power
                          </span>
                        )}
                        {r.stallSpaceAvailable && (
                          <span className="inline-flex items-center gap-0.5 text-[#166534]">
                            <CheckCircle2 className="w-3 h-3" /> Stall
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectRecce(r);
                        }}
                        className="text-[#166534] font-medium hover:underline cursor-pointer"
                      >
                        Inspect →
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
