import React, { useEffect, useMemo, useState } from 'react';
import { RefreshCw, Route as RouteIcon } from 'lucide-react';
import {
  getDashboardData,
  isUserFullTimerOrLeader,
  subscribeDashboardData,
  subscribeTravelTripsFs,
} from '../lib/firestoreStore';
import {
  BtlEvent,
  DbUser,
  NavPage,
  TRAVEL_RATE_PER_KM,
  TravelTripItem,
} from '../types';
import { TravelAllowanceLedger, TravelEventLauncherPanel } from './TravelRideTracker';

interface TravelAllowanceViewProps {
  currentUser: DbUser;
  onNavigate: (page: NavPage, eventId?: string) => void;
}

type TripScope = 'week' | 'all' | 'mine';

export const TravelAllowanceView: React.FC<TravelAllowanceViewProps> = ({
  currentUser,
  onNavigate,
}) => {
  const isFullTimer = isUserFullTimerOrLeader(currentUser);
  const [dashboardData, setDashboardData] = useState<any>(null);
  const [liveTrips, setLiveTrips] = useState<TravelTripItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tripScope, setTripScope] = useState<TripScope>(isFullTimer ? 'week' : 'mine');

  const refreshTravelData = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await getDashboardData();
      setDashboardData(res);
    } catch (err: any) {
      setError(err?.message || 'Unable to load travel allowance records.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setLoading(true);
    setError(null);
    const unsubDash = subscribeDashboardData(
      (res) => {
        setDashboardData(res);
        setLoading(false);
      },
      (err) => {
        setError(err?.message || 'Unable to sync travel events.');
        setLoading(false);
      }
    );
    const unsubTrips = subscribeTravelTripsFs(
      (trips) => {
        setLiveTrips(trips);
      },
      () => {
        // non-fatal; dashboard payload also carries travelTrips
      }
    );
    return () => {
      unsubDash();
      unsubTrips();
    };
  }, []);

  const scheduledEvents: BtlEvent[] = useMemo(
    () => dashboardData?.scheduledEvents || dashboardData?.weekEvents || [],
    [dashboardData]
  );

  const allTrips: TravelTripItem[] = useMemo(() => {
    if (liveTrips.length > 0) return liveTrips;
    return dashboardData?.allTravelTrips || dashboardData?.travelTrips || [];
  }, [liveTrips, dashboardData]);

  const weekTripIds = useMemo(() => {
    const list: TravelTripItem[] = dashboardData?.travelTrips || [];
    return new Set(list.map((t) => t.id));
  }, [dashboardData]);

  const filteredTrips = useMemo<TravelTripItem[]>(() => {
    const userNameLower = currentUser.name.trim().toLowerCase();
    if (tripScope === 'mine') {
      return allTrips.filter(
        (t) =>
          t.userId === currentUser.uid ||
          t.userName.trim().toLowerCase() === userNameLower
      );
    }
    if (tripScope === 'week') {
      if (weekTripIds.size > 0) {
        return allTrips.filter((t) => weekTripIds.has(t.id));
      }
      return (dashboardData?.travelTrips as TravelTripItem[]) || allTrips;
    }
    return allTrips;
  }, [allTrips, tripScope, weekTripIds, dashboardData, currentUser.uid, currentUser.name]);

  const completedInScope = useMemo(
    () => filteredTrips.filter((t) => t.status === 'COMPLETED'),
    [filteredTrips]
  );

  const activeInScope = useMemo(
    () => filteredTrips.filter((t) => t.status === 'IN_PROGRESS'),
    [filteredTrips]
  );

  const totalDistanceKm = useMemo(
    () =>
      completedInScope.reduce((sum, t) => sum + Number(t.trackedDistanceKm || 0), 0),
    [completedInScope]
  );

  const totalAllowanceInr = useMemo(
    () =>
      completedInScope.reduce((sum, t) => sum + Number(t.allowanceAmountInr || 0), 0),
    [completedInScope]
  );

  if (loading && !dashboardData) {
    return (
      <div className="space-y-5">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-24 bg-white border border-[#E2EAE3] rounded-xl animate-pulse" />
          ))}
        </div>
        <div className="h-64 bg-white border border-[#E2EAE3] rounded-xl animate-pulse" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header & Scope Controls */}
      <div className="bg-white border border-[#E2EAE3] rounded-xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-lg bg-[#F0F7F2] border border-[#DCE5DD] flex items-center justify-center shrink-0">
            <RouteIcon className="w-5 h-5 text-[#166534]" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-[#111C14]">
              Field Travel Allowance &amp; Live GPS Tracking
            </h2>
            <p className="text-xs text-[#526658] mt-0.5">
              Start GPS when leaving home for an event and turn it off upon arrival. Verified at{' '}
              <span className="font-mono font-semibold text-[#166534]">
                INR {TRAVEL_RATE_PER_KM}/km
              </span>
              .
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="flex items-center gap-1 p-1 bg-[#F3F7F4] border border-[#E2EAE3] rounded-lg">
            {(
              [
                ...(isFullTimer ? [{ id: 'week', label: 'This Week' }] : []),
                { id: 'mine', label: 'My Trips' },
                ...(isFullTimer ? [{ id: 'all', label: 'All Time' }] : []),
              ] as { id: TripScope; label: string }[]
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setTripScope(opt.id)}
                className={`px-3 py-1.5 min-h-[36px] sm:min-h-0 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap transition-colors ${
                  tripScope === opt.id
                    ? 'bg-[#166534] text-white'
                    : 'text-[#526658] hover:text-[#111C14]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={refreshTravelData}
            className="flex items-center gap-1.5 px-3 py-2 min-h-[36px] sm:min-h-0 border border-[#E2EAE3] bg-white rounded-lg text-xs font-medium text-[#111C14] hover:bg-[#F3F7F4] cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="bg-white border border-[#FECACA] rounded-xl p-4 text-xs text-[#991B1B] flex items-center justify-between gap-3">
          <span>{error}</span>
          <button
            type="button"
            onClick={refreshTravelData}
            className="px-3 py-1.5 bg-[#166534] text-white rounded-lg font-medium cursor-pointer whitespace-nowrap"
          >
            Retry
          </button>
        </div>
      )}

      {/* 4 Summary Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-white border border-[#E2EAE3] rounded-xl p-4">
          <div className="text-xs font-medium text-[#526658]">Allowance Rate</div>
          <div className="mt-2 text-xl font-bold font-mono tabular-nums text-[#111C14]">
            INR {TRAVEL_RATE_PER_KM}.00
          </div>
          <div className="mt-1 text-[11px] text-[#6B7F71]">Per verified kilometer</div>
        </div>

        <div className="bg-white border border-[#E2EAE3] rounded-xl p-4">
          <div className="text-xs font-medium text-[#526658]">Distance Tracked</div>
          <div className="mt-2 text-xl font-bold font-mono tabular-nums text-[#111C14]">
            {totalDistanceKm.toFixed(2)} km
          </div>
          <div className="mt-1 text-[11px] text-[#6B7F71]">
            {tripScope === 'mine' ? 'Your verified rides' : tripScope === 'week' ? 'Current week rides' : 'All recorded rides'}
          </div>
        </div>

        <div className="bg-white border border-[#BBF7D0] bg-[#FAFDFB] rounded-xl p-4">
          <div className="text-xs font-medium text-[#166534]">Total Travel Allowance</div>
          <div className="mt-2 text-xl font-bold font-mono tabular-nums text-[#166534]">
            INR{' '}
            {totalAllowanceInr.toLocaleString('en-IN', {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}
          </div>
          <div className="mt-1 text-[11px] text-[#526658]">Home to event venue</div>
        </div>

        <div className="bg-white border border-[#E2EAE3] rounded-xl p-4">
          <div className="text-xs font-medium text-[#526658]">Completed Trips</div>
          <div className="mt-2 text-xl font-bold font-mono tabular-nums text-[#111C14]">
            {completedInScope.length}
          </div>
          <div className="mt-1 text-[11px] text-[#6B7F71]">
            {activeInScope.length > 0
              ? `${activeInScope.length} ride currently active`
              : 'All rides finalized'}
          </div>
        </div>
      </div>

      {/* Live GPS Ride Launcher & Google Maps Navigation */}
      <TravelEventLauncherPanel
        currentUser={currentUser}
        events={scheduledEvents}
        trips={allTrips}
        onNavigate={onNavigate}
      />

      {/* Travel Allowance Ledger */}
      <TravelAllowanceLedger
        trips={filteredTrips}
        title={
          tripScope === 'mine'
            ? 'My Travel Allowance Ledger (INR 4 / km)'
            : tripScope === 'week'
            ? 'This Week Travel Allowances (INR 4 / km)'
            : 'All-Time Travel Allowances (INR 4 / km)'
        }
        emptyText="No completed or active GPS trips in this view yet. Tap 'Start to Event' above when leaving for an event."
        onOpenEvent={(evId) => onNavigate('event-details', evId)}
      />
    </div>
  );
};
