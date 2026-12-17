import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Baby,
  Briefcase,
  CalendarDays,
  Compass,
  ExternalLink,
  Footprints,
  GraduationCap,
  MapPin,
  PlusCircle,
  RefreshCw,
  Search,
  Sparkles,
  Store,
  Target,
  Ticket,
  Users,
  Utensils,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import {
  getHyderabadEventsFeedFs,
  IncomingHyderabadEventsScanPayload,
  saveHyderabadEventsScanFs,
  subscribeHyderabadEventsFeedFs,
  updateHyderabadEventBtlStatusFs,
} from '../lib/firestoreStore';
import {
  DbUser,
  HyderabadBtlFlagStatus,
  HyderabadEventCategory,
  HyderabadEventsFeedSnapshot,
  HyderabadUpcomingEventItem,
  NavPage,
} from '../types';
import { VoiceMicButton } from './VoiceInputTools';

interface HyderabadEventsRadarViewProps {
  currentUser: DbUser;
  onNavigate?: (page: NavPage, sectionOrId?: string) => void;
  variant?: 'full' | 'strip';
  onOpenFullView?: () => void;
}

const CATEGORY_OPTIONS: ('All' | HyderabadEventCategory)[] = [
  'All',
  'Corporate & Tech',
  'Kids & Family',
  'Marathon & Fitness',
  'Schools, Colleges & Universities',
  'Food & Lifestyle',
  'Community & Cultural',
  'Other',
];

const HYD_AREA_OPTIONS: string[] = [
  'All Hyderabad',
  'Hitec City / Madhapur',
  'Gachibowli / Financial Dist',
  'Jubilee / Banjara Hills',
  'Necklace Rd / Central',
  'Secunderabad / North',
  'Kukatpally / Miyapur',
  'Kokapet / Narsingi',
  'East / Airport Corridor',
];

const BTL_STATUS_OPTIONS: HyderabadBtlFlagStatus[] = [
  'New',
  'Shortlisted',
  'Recce Assigned',
  'Stall Planned',
  'Skipped',
];

function formatRelativeTime(iso: string | null): string {
  if (!iso) return 'Not scanned yet';
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return iso;
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 15) return 'Just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return new Date(ts).toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getCategoryIcon(category: HyderabadEventCategory) {
  switch (category) {
    case 'Corporate & Tech':
      return Briefcase;
    case 'Kids & Family':
      return Baby;
    case 'Marathon & Fitness':
      return Footprints;
    case 'Schools, Colleges & Universities':
      return GraduationCap;
    case 'Food & Lifestyle':
      return Utensils;
    case 'Community & Cultural':
      return Store;
    default:
      return CalendarDays;
  }
}

export const HyderabadEventsRadarView: React.FC<HyderabadEventsRadarViewProps> = ({
  currentUser,
  onNavigate,
  variant = 'full',
  onOpenFullView,
}) => {
  const [snapshot, setSnapshot] = useState<HyderabadEventsFeedSnapshot>({
    lastScannedAt: null,
    lastScannedBy: null,
    citySummary: '',
    scanCount: 0,
    webSources: [],
    events: [],
  });
  const [loadingInitial, setLoadingInitial] = useState(true);
  const [isScanning, setIsScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);

  // Filters
  const [selectedCategory, setSelectedCategory] = useState<'All' | HyderabadEventCategory>('All');
  const [selectedArea, setSelectedArea] = useState<string>('All Hyderabad');
  const [shortlistedOnly, setShortlistedOnly] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [focusQuery, setFocusQuery] = useState('');
  const [savingFlagId, setSavingFlagId] = useState<string | null>(null);
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState('');

  const scanningRef = useRef(false);
  const initialAutoScannedRef = useRef(false);

  const isLeadership = currentUser.roleName === 'Leadership Team';
  const isExecutive =
    !isLeadership && (currentUser.memberTier === 'Full-Timer' || currentUser.roleName === 'Team Leader');

  const runLiveScan = useCallback(
    async (opts?: { overrideFocus?: string; overrideCategory?: string; overrideArea?: string; force?: boolean }) => {
      if (scanningRef.current) return;
      scanningRef.current = true;
      setIsScanning(true);
      setScanError(null);
      try {
        const queryText = opts?.overrideFocus !== undefined ? opts.overrideFocus : focusQuery;
        const catText = opts?.overrideCategory !== undefined ? opts.overrideCategory : selectedCategory;
        const areaText = opts?.overrideArea !== undefined ? opts.overrideArea : selectedArea;

        const payload = await apiFetch<IncomingHyderabadEventsScanPayload>('/api/ai/hyderabad-events', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            focusQuery: queryText.trim() || undefined,
            categoryFocus: catText !== 'All' ? catText : undefined,
            areaFocus: areaText !== 'All Hyderabad' ? areaText : undefined,
            force: Boolean(opts?.force),
          }),
        });

        const saved = await saveHyderabadEventsScanFs(currentUser, payload);
        setSnapshot(saved);
      } catch (err: any) {
        setScanError(String(err?.message || 'Unable to scan upcoming Hyderabad events right now.'));
      } finally {
        scanningRef.current = false;
        setIsScanning(false);
      }
    },
    [currentUser, focusQuery, selectedArea, selectedCategory]
  );

  useEffect(() => {
    let cancelled = false;
    setLoadingInitial(true);

    getHyderabadEventsFeedFs()
      .then((loaded) => {
        if (cancelled) return;
        setSnapshot(loaded);
        if (
          variant === 'full' &&
          !initialAutoScannedRef.current &&
          (!loaded.lastScannedAt || loaded.events.length === 0)
        ) {
          initialAutoScannedRef.current = true;
          void runLiveScan();
        }
      })
      .catch((err: any) => {
        if (!cancelled) {
          setScanError(err?.message || 'Failed to load Hyderabad events radar.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingInitial(false);
      });

    const unsub = subscribeHyderabadEventsFeedFs(
      (liveSnap) => {
        if (!cancelled) {
          setSnapshot(liveSnap);
          setLoadingInitial(false);
        }
      },
      () => {
        // Real-time stream errors degrade gracefully to manual fetch
      }
    );

    return () => {
      cancelled = true;
      unsub();
    };
  }, [variant, runLiveScan]);

  const counts = useMemo(() => {
    const all = snapshot.events || [];
    return {
      total: all.length,
      corporate: all.filter((e) => e.category === 'Corporate & Tech').length,
      kids: all.filter((e) => e.category === 'Kids & Family').length,
      marathons: all.filter((e) => e.category === 'Marathon & Fitness').length,
      schoolsColleges: all.filter((e) => e.category === 'Schools, Colleges & Universities').length,
      food: all.filter((e) => e.category === 'Food & Lifestyle').length,
      cultural: all.filter((e) => e.category === 'Community & Cultural' || e.category === 'Other').length,
      shortlisted: all.filter(
        (e) => e.btlStatus === 'Shortlisted' || e.btlStatus === 'Recce Assigned' || e.btlStatus === 'Stall Planned'
      ).length,
    };
  }, [snapshot.events]);

  const filteredEvents = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return (snapshot.events || []).filter((ev) => {
      if (selectedCategory !== 'All' && ev.category !== selectedCategory) return false;
      if (selectedArea !== 'All Hyderabad' && ev.area !== selectedArea) return false;
      if (
        shortlistedOnly &&
        ev.btlStatus !== 'Shortlisted' &&
        ev.btlStatus !== 'Recce Assigned' &&
        ev.btlStatus !== 'Stall Planned'
      ) {
        return false;
      }
      if (q) {
        const hay = `${ev.title} ${ev.venue} ${ev.area} ${ev.category} ${ev.organizer} ${ev.audienceFit} ${ev.summary} ${ev.btlPitchIdea}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [snapshot.events, selectedCategory, selectedArea, shortlistedOnly, searchText]);

  const handleUpdateBtlStatus = async (
    ev: HyderabadUpcomingEventItem,
    nextStatus: HyderabadBtlFlagStatus,
    nextNotes?: string
  ) => {
    setSavingFlagId(ev.id);
    try {
      const updated = await updateHyderabadEventBtlStatusFs(currentUser, ev.id, nextStatus, nextNotes);
      setSnapshot(updated);
      if (nextNotes !== undefined) {
        setEditingNoteId(null);
      }
    } catch (err: any) {
      setScanError(err?.message || 'Unable to update BTL scouting status.');
    } finally {
      setSavingFlagId(null);
    }
  };

  // Compact strip banner for embedding inside role overview dashboards
  if (variant === 'strip') {
    const previewEvents = filteredEvents.slice(0, 4);
    return (
      <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 border-b border-[#E2EAE3] dark:border-[#1F3528] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-0.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
              <MapPin className="w-4 h-4 text-[#0D6E47] dark:text-[#34D399] shrink-0" />
              <span>Hyderabad Upcoming Events</span>
              <span className="font-mono text-[11px] font-normal text-[#617869] dark:text-[#86A392]">
                · Updated {formatRelativeTime(snapshot.lastScannedAt)}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-[#425B4B] dark:text-[#A6C0B0] font-mono tabular-nums">
              <span>{counts.total} tracked</span>
              <span aria-hidden="true">·</span>
              <span>Corporate {counts.corporate}</span>
              <span aria-hidden="true">·</span>
              <span>Kids {counts.kids}</span>
              <span aria-hidden="true">·</span>
              <span>Marathons {counts.marathons}</span>
              <span aria-hidden="true">·</span>
              <span>Campuses {counts.schoolsColleges}</span>
              <span aria-hidden="true">·</span>
              <span className="text-[#0D6E47] dark:text-[#34D399] font-semibold">Shortlisted {counts.shortlisted}</span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={isScanning}
              onClick={() => void runLiveScan({ force: true })}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#D7E2D8] dark:border-[#223A2C] bg-[#FAFDFB] dark:bg-[#122219] text-xs font-medium text-[#0C1C12] dark:text-[#ECFDF4] hover:border-[#0D6E47] cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isScanning ? 'animate-spin' : ''}`} />
              <span>{isScanning ? 'Scanning...' : 'Scan'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (onOpenFullView) onOpenFullView();
                else onNavigate?.('hyderabad-events');
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:text-[#04120B] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              <CalendarDays className="w-3.5 h-3.5" />
              <span>View All ({counts.total})</span>
            </button>
          </div>
        </div>

        {scanError && (
          <div className="mx-4 mt-3 p-2.5 rounded-lg border border-[#FECACA] dark:border-[#7F1D1D] bg-[#FEF2F2] dark:bg-[#2A1215] text-xs text-[#991B1B] dark:text-[#FCA5A5]">
            {scanError}
          </div>
        )}

        {loadingInitial ? (
          <div className="divide-y divide-[#E2EAE3] dark:divide-[#1F3528]">
            {[1, 2, 3].map((idx) => (
              <div key={idx} className="px-4 sm:px-5 py-3 flex items-center justify-between gap-3">
                <div className="h-4 w-2/3 rounded bg-[#F3F6F3] dark:bg-[#15261D] animate-pulse" />
                <div className="h-4 w-20 rounded bg-[#F3F6F3] dark:bg-[#15261D] animate-pulse" />
              </div>
            ))}
          </div>
        ) : previewEvents.length === 0 ? (
          <div className="px-4 sm:px-5 py-5 text-xs text-[#617869] dark:text-[#86A392] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <span>
              No Hyderabad events loaded yet. Scan to pull upcoming corporate expos, kids carnivals, marathons, and school or college fests.
            </span>
            <button
              type="button"
              disabled={isScanning}
              onClick={() => void runLiveScan()}
              className="px-3.5 py-1.5 rounded-lg bg-[#0D6E47] text-white font-semibold cursor-pointer whitespace-nowrap self-start sm:self-auto"
            >
              {isScanning ? 'Scanning...' : 'Scan Hyderabad Now'}
            </button>
          </div>
        ) : (
          <div className="divide-y divide-[#E2EAE3] dark:divide-[#1F3528]">
            {previewEvents.map((ev) => {
              const Icon = getCategoryIcon(ev.category);
              return (
                <div
                  key={ev.id}
                  className="px-4 sm:px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-[#FAFDFB] dark:hover:bg-[#122219] transition-colors"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#617869] dark:text-[#86A392]">
                      <span className="inline-flex items-center gap-1 font-medium text-[#0D6E47] dark:text-[#34D399]">
                        <Icon className="w-3 h-3 shrink-0" />
                        {ev.category}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{ev.area}</span>
                      {ev.btlStatus && ev.btlStatus !== 'New' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-semibold text-[#D97706] dark:text-[#FBBF24]">{ev.btlStatus}</span>
                        </>
                      )}
                    </div>
                    <div className="text-xs font-semibold text-[#0C1C12] dark:text-[#ECFDF4] truncate">
                      {ev.title}
                    </div>
                    <div className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0] truncate">
                      {ev.venue}
                    </div>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-4 shrink-0 text-[11px]">
                    <span className="font-mono tabular-nums text-[#425B4B] dark:text-[#A6C0B0]">
                      {ev.eventDateText}
                    </span>
                    <a
                      href={ev.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-semibold text-[#0D6E47] dark:text-[#34D399] hover:underline whitespace-nowrap"
                    >
                      Source <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5 text-xs">
      {/* Header & Live Scan Bar */}
      <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold text-[#0D6E47] dark:text-[#34D399]">
              <MapPin className="w-4 h-4" />
              <span>Hyderabad Upcoming Events &amp; Activation Radar</span>
              <span className="font-mono font-normal text-[#617869] dark:text-[#86A392]">
                · Synced across Leadership, Executives &amp; Interns · Last scan {formatRelativeTime(snapshot.lastScannedAt)}
              </span>
            </div>
            <h1 className="font-display text-lg sm:text-xl font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
              All Upcoming Hyderabad Events — Corporate, Kids, Marathons, Schools &amp; Colleges
            </h1>
            <p className="text-xs text-[#425B4B] dark:text-[#A6C0B0] max-w-3xl">
              Discover live upcoming public &amp; campus events across HITEX, HICC, T-Hub, Gachibowli, Necklace Road, Jubilee Hills, Secunderabad, schools, colleges, universities &amp; gated communities. Shortlist venues or assign Recce &amp; BTL stalls in real time.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={isScanning}
              onClick={() => void runLiveScan({ force: true })}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:text-[#04120B] text-white font-semibold cursor-pointer disabled:opacity-60 whitespace-nowrap shadow-xs"
            >
              <RefreshCw className={`w-4 h-4 ${isScanning ? 'animate-spin' : ''}`} />
              <span>{isScanning ? 'Scanning Live Web...' : 'Scan Live Hyderabad Events'}</span>
            </button>
          </div>
        </div>

        {/* Targeted Search Input + Scan Trigger */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void runLiveScan({ overrideFocus: focusQuery, force: true });
          }}
          className="grid grid-cols-1 md:grid-cols-12 gap-2.5 pt-2 border-t border-[#E2EAE3] dark:border-[#1F3528]"
        >
          <div className="md:col-span-5 flex items-center gap-1.5">
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 text-[#617869] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                data-has-voice="true"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder="Filter by event, HITEX, school, college, university, marathon..."
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-[#D7E2D8] dark:border-[#223A2C] bg-[#FAFDFB] dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] focus:outline-none focus:border-[#0D6E47]"
              />
            </div>
            <VoiceMicButton
              value={searchText}
              onValueChange={setSearchText}
              mode="search"
              size="sm"
              ariaLabel="Voice search Hyderabad events"
            />
          </div>
          <div className="md:col-span-3">
            <select
              value={selectedArea}
              onChange={(e) => setSelectedArea(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-[#D7E2D8] dark:border-[#223A2C] bg-[#FAFDFB] dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] focus:outline-none focus:border-[#0D6E47]"
            >
              {HYD_AREA_OPTIONS.map((area) => (
                <option key={area} value={area}>
                  {area}
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-4 flex items-center gap-1.5">
            <input
              type="text"
              data-has-voice="true"
              value={focusQuery}
              onChange={(e) => setFocusQuery(e.target.value)}
              placeholder="Live scan focus (e.g. Oakridge school, BITS/IIIT fest)"
              className="flex-1 min-w-0 px-3 py-2 rounded-xl border border-[#D7E2D8] dark:border-[#223A2C] bg-white dark:bg-[#0F1C15] text-[#0C1C12] dark:text-[#ECFDF4] focus:outline-none focus:border-[#0D6E47]"
            />
            <VoiceMicButton
              value={focusQuery}
              onValueChange={setFocusQuery}
              mode="search"
              size="sm"
              ariaLabel="Speak targeted scan focus"
            />
            <button
              type="submit"
              disabled={isScanning}
              className="px-3.5 py-2 rounded-xl border border-[#0D6E47] dark:border-[#34D399] text-[#0D6E47] dark:text-[#34D399] font-semibold hover:bg-[#F0F7F2] dark:hover:bg-[#15261D] cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              Targeted Scan
            </button>
          </div>
        </form>

        {/* Category Filter Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex flex-wrap items-center gap-1.5">
            {CATEGORY_OPTIONS.map((cat) => {
              const catCount =
                cat === 'All'
                  ? counts.total
                  : snapshot.events.filter((e) => e.category === cat).length;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                    selectedCategory === cat
                      ? 'bg-[#0D6E47] dark:bg-[#10B981] text-white dark:text-[#04120B]'
                      : 'border border-[#D7E2D8] dark:border-[#223A2C] bg-[#FAFDFB] dark:bg-[#122219] text-[#425B4B] dark:text-[#A6C0B0] hover:text-[#0C1C12] dark:hover:text-[#ECFDF4]'
                  }`}
                >
                  {cat} <span className="font-mono tabular-nums opacity-80">({catCount})</span>
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={() => setShortlistedOnly((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer border transition-colors ${
              shortlistedOnly
                ? 'bg-[#FEF3C7] dark:bg-[#2E2208] border-[#F59E0B] text-[#92400E] dark:text-[#FBBF24]'
                : 'border-[#D7E2D8] dark:border-[#223A2C] bg-white dark:bg-[#0F1C15] text-[#425B4B] dark:text-[#A6C0B0]'
            }`}
          >
            <Target className="w-3.5 h-3.5" />
            <span>Shortlisted &amp; Planned ({counts.shortlisted})</span>
          </button>
        </div>

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3 pt-2">
          <div className="p-3 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219]">
            <div className="text-[11px] text-[#617869] dark:text-[#86A392]">Total Events</div>
            <div className="text-lg font-mono font-bold tabular-nums text-[#0C1C12] dark:text-[#ECFDF4]">
              {counts.total}
            </div>
          </div>
          <div className="p-3 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219]">
            <div className="text-[11px] text-[#617869] dark:text-[#86A392]">Corporate &amp; Tech</div>
            <div className="text-lg font-mono font-bold tabular-nums text-[#0D6E47] dark:text-[#34D399]">
              {counts.corporate}
            </div>
          </div>
          <div className="p-3 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219]">
            <div className="text-[11px] text-[#617869] dark:text-[#86A392]">Kids &amp; Family</div>
            <div className="text-lg font-mono font-bold tabular-nums text-[#D97706] dark:text-[#FBBF24]">
              {counts.kids}
            </div>
          </div>
          <div className="p-3 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219]">
            <div className="text-[11px] text-[#617869] dark:text-[#86A392]">Marathons &amp; Runs</div>
            <div className="text-lg font-mono font-bold tabular-nums text-[#0284C7] dark:text-[#38BDF8]">
              {counts.marathons}
            </div>
          </div>
          <div className="p-3 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219]">
            <div className="text-[11px] text-[#617869] dark:text-[#86A392]">Schools &amp; Colleges</div>
            <div className="text-lg font-mono font-bold tabular-nums text-[#0F766E] dark:text-[#2DD4BF]">
              {counts.schoolsColleges}
            </div>
          </div>
          <div className="p-3 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219]">
            <div className="text-[11px] text-[#617869] dark:text-[#86A392]">Food &amp; Lifestyle</div>
            <div className="text-lg font-mono font-bold tabular-nums text-[#7C3AED] dark:text-[#A78BFA]">
              {counts.food}
            </div>
          </div>
          <div className="p-3 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219]">
            <div className="text-[11px] text-[#617869] dark:text-[#86A392]">Shortlisted BTL</div>
            <div className="text-lg font-mono font-bold tabular-nums text-[#0D6E47] dark:text-[#34D399]">
              {counts.shortlisted}
            </div>
          </div>
        </div>
      </div>

      {scanError && (
        <div className="p-4 rounded-2xl border border-[#FECACA] dark:border-[#7F1D1D] bg-[#FEF2F2] dark:bg-[#2A1215] text-xs text-[#991B1B] dark:text-[#FCA5A5] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <span>{scanError}</span>
          <button
            type="button"
            onClick={() => void runLiveScan({ force: true })}
            className="px-3 py-1.5 rounded-lg border border-[#FCA5A5] font-semibold hover:bg-white/60 cursor-pointer self-start sm:self-auto"
          >
            Retry Scan
          </button>
        </div>
      )}

      {snapshot.citySummary && (
        <div className="bg-[#FAFDFB] dark:bg-[#122219] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-4 space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold text-[#0D6E47] dark:text-[#34D399]">
            <span className="inline-flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5" />
              Hyderabad City Opportunity Briefing
            </span>
            <span className="font-mono font-normal text-[#617869] dark:text-[#86A392]">
              {snapshot.rssHeadlineCount ? `${snapshot.rssHeadlineCount} live web signals` : ''}
              {snapshot.lastScannedBy ? ` · Scanned by ${snapshot.lastScannedBy}` : ''}
            </span>
          </div>
          <p className="text-xs text-[#0C1C12] dark:text-[#ECFDF4] leading-relaxed">{snapshot.citySummary}</p>
        </div>
      )}

      {/* Event Cards Grid */}
      {loadingInitial ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {[1, 2, 3, 4].map((idx) => (
            <div
              key={idx}
              className="h-52 rounded-2xl bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] animate-pulse"
            />
          ))}
        </div>
      ) : filteredEvents.length === 0 ? (
        <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-10 text-center space-y-3">
          <CalendarDays className="w-8 h-8 mx-auto text-[#0D6E47] dark:text-[#34D399]" />
          <div className="font-display text-sm font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
            {snapshot.events.length === 0
              ? 'No Hyderabad Events Discovered Yet'
              : 'No Events Match Current Filters'}
          </div>
          <p className="text-xs text-[#617869] dark:text-[#86A392] max-w-md mx-auto">
            {snapshot.events.length === 0
              ? 'Run a live web scan to pull upcoming corporate conferences, kids carnivals, marathons, schools, colleges, universities, and lifestyle markets in Hyderabad.'
              : 'Try clearing the category, area, or search filter, or run a targeted live scan above.'}
          </p>
          <div className="flex flex-wrap justify-center gap-2 pt-1">
            {snapshot.events.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setSelectedCategory('All');
                  setSelectedArea('All Hyderabad');
                  setShortlistedOnly(false);
                  setSearchText('');
                }}
                className="px-4 py-2 rounded-xl border border-[#D7E2D8] dark:border-[#223A2C] font-semibold text-[#0C1C12] dark:text-[#ECFDF4] cursor-pointer"
              >
                Clear Filters
              </button>
            )}
            <button
              type="button"
              disabled={isScanning}
              onClick={() => void runLiveScan({ overrideCategory: selectedCategory, force: true })}
              className="px-4 py-2 rounded-xl bg-[#0D6E47] text-white font-semibold cursor-pointer disabled:opacity-50"
            >
              {isScanning
                ? 'Scanning...'
                : selectedCategory !== 'All'
                ? `Scan ${selectedCategory} Now`
                : 'Scan Live Hyderabad Events'}
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {filteredEvents.map((ev) => {
            const Icon = getCategoryIcon(ev.category);
            const currentStatus: HyderabadBtlFlagStatus = ev.btlStatus || 'New';
            const isHighlighted =
              currentStatus === 'Shortlisted' ||
              currentStatus === 'Recce Assigned' ||
              currentStatus === 'Stall Planned';

            return (
              <div
                key={ev.id}
                className={`rounded-2xl border p-4 sm:p-5 flex flex-col justify-between gap-4 transition-colors ${
                  isHighlighted
                    ? 'bg-[#F8FCF9] dark:bg-[#13291E] border-[#0D6E47] dark:border-[#34D399]'
                    : 'bg-white dark:bg-[#0F1C15] border-[#D7E2D8] dark:border-[#1F3528]'
                }`}
              >
                <div className="space-y-3">
                  {/* Top metadata line */}
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <div className="flex flex-wrap items-center gap-2 font-semibold text-[#0D6E47] dark:text-[#34D399]">
                      <Icon className="w-3.5 h-3.5 shrink-0" />
                      <span>{ev.category}</span>
                      <span className="text-[#617869] dark:text-[#86A392] font-normal">· {ev.area}</span>
                      {ev.isNew && (
                        <span className="font-mono text-[#D97706] dark:text-[#FBBF24]">· NEW</span>
                      )}
                    </div>
                    <div className="font-mono font-semibold tabular-nums text-[#0C1C12] dark:text-[#ECFDF4]">
                      {ev.eventDateText}
                      {ev.timeWindow && ev.timeWindow !== 'Check listing' ? ` · ${ev.timeWindow}` : ''}
                    </div>
                  </div>

                  {/* Title & Venue */}
                  <div>
                    <h2 className="font-display text-sm sm:text-base font-bold text-[#0C1C12] dark:text-[#ECFDF4] leading-snug">
                      {ev.title}
                    </h2>
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">
                      <span className="inline-flex items-center gap-1 font-medium text-[#0C1C12] dark:text-[#ECFDF4]">
                        <MapPin className="w-3.5 h-3.5 text-[#0D6E47] dark:text-[#34D399] shrink-0" />
                        {ev.venue}
                      </span>
                      {ev.organizer && <span>Host: {ev.organizer}</span>}
                    </div>
                  </div>

                  {/* Summary */}
                  <p className="text-xs text-[#425B4B] dark:text-[#A6C0B0] leading-relaxed">
                    {ev.summary}
                  </p>

                  {/* Audience, Footfall & Sid's Farm BTL Pitch */}
                  <div className="pt-2.5 border-t border-[#E2EAE3] dark:border-[#1F3528] space-y-1.5 text-[11px]">
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[#425B4B] dark:text-[#A6C0B0]">
                      <span className="inline-flex items-center gap-1">
                        <Users className="w-3.5 h-3.5 text-[#0D6E47] dark:text-[#34D399]" />
                        <strong className="text-[#0C1C12] dark:text-[#ECFDF4]">Crowd:</strong> {ev.expectedFootfall}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Ticket className="w-3.5 h-3.5 text-[#D97706]" />
                        <strong className="text-[#0C1C12] dark:text-[#ECFDF4]">Entry:</strong> {ev.entryType}
                      </span>
                      <span>
                        <strong className="text-[#0C1C12] dark:text-[#ECFDF4]">Audience:</strong> {ev.audienceFit}
                      </span>
                    </div>
                    <div className="text-[#0C1C12] dark:text-[#ECFDF4]">
                      <span className="font-semibold text-[#0D6E47] dark:text-[#34D399]">Sid&apos;s Farm BTL Angle: </span>
                      {ev.btlPitchIdea}
                    </div>
                  </div>

                  {/* Shared Team BTL Note / Flag Info */}
                  {(ev.btlNotes || ev.flaggedByName) && editingNoteId !== ev.id && (
                    <div className="p-2.5 rounded-xl bg-[#FAFDFB] dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#223A2C] text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                          Team Status: {currentStatus}
                          {ev.flaggedByName ? ` (${ev.flaggedByName} · ${ev.flaggedByRole || 'Team'})` : ''}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingNoteId(ev.id);
                            setNoteDraft(ev.btlNotes || '');
                          }}
                          className="text-[#0D6E47] dark:text-[#34D399] font-semibold hover:underline cursor-pointer"
                        >
                          Edit Note
                        </button>
                      </div>
                      {ev.btlNotes && <div className="mt-1 text-[#0C1C12] dark:text-[#ECFDF4]">{ev.btlNotes}</div>}
                    </div>
                  )}

                  {editingNoteId === ev.id && (
                    <div className="flex items-center gap-2 pt-1">
                      <input
                        type="text"
                        value={noteDraft}
                        onChange={(e) => setNoteDraft(e.target.value)}
                        placeholder="Add organizer contact, stall rent, or recce note for all roles..."
                        className="flex-1 px-3 py-1.5 rounded-lg border border-[#D7E2D8] dark:border-[#223A2C] bg-white dark:bg-[#0F1C15] text-xs text-[#0C1C12] dark:text-[#ECFDF4]"
                      />
                      <button
                        type="button"
                        disabled={savingFlagId === ev.id}
                        onClick={() => void handleUpdateBtlStatus(ev, currentStatus, noteDraft)}
                        className="px-3 py-1.5 rounded-lg bg-[#0D6E47] text-white font-semibold cursor-pointer"
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingNoteId(null)}
                        className="px-2.5 py-1.5 rounded-lg border border-[#D7E2D8] dark:border-[#223A2C] text-[#425B4B] dark:text-[#A6C0B0] cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  )}
                </div>

                {/* Action Footer (shared BTL status + role actions + source link) */}
                <div className="pt-3 border-t border-[#E2EAE3] dark:border-[#1F3528] flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label={`BTL Status for ${ev.title}`}
                      disabled={savingFlagId === ev.id}
                      value={currentStatus}
                      onChange={(e) =>
                        void handleUpdateBtlStatus(ev, e.target.value as HyderabadBtlFlagStatus)
                      }
                      className="px-2.5 py-1.5 rounded-lg border border-[#D7E2D8] dark:border-[#223A2C] bg-white dark:bg-[#122219] text-[11px] font-semibold text-[#0C1C12] dark:text-[#ECFDF4] cursor-pointer"
                    >
                      {BTL_STATUS_OPTIONS.map((st) => (
                        <option key={st} value={st}>
                          Status: {st}
                        </option>
                      ))}
                    </select>
                    {editingNoteId !== ev.id && !ev.btlNotes && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingNoteId(ev.id);
                          setNoteDraft('');
                        }}
                        className="px-2.5 py-1.5 rounded-lg border border-[#D7E2D8] dark:border-[#223A2C] text-[11px] font-medium text-[#425B4B] dark:text-[#A6C0B0] hover:text-[#0C1C12] dark:hover:text-[#ECFDF4] cursor-pointer"
                      >
                        + Add Note
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {!isLeadership && onNavigate && (
                      <button
                        type="button"
                        onClick={() => onNavigate('recce', 'add')}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#0D6E47] dark:border-[#34D399] text-[#0D6E47] dark:text-[#34D399] text-[11px] font-semibold hover:bg-[#F0F7F2] dark:hover:bg-[#15261D] cursor-pointer"
                      >
                        <Compass className="w-3.5 h-3.5" />
                        Scout Recce
                      </button>
                    )}
                    {isExecutive && onNavigate && (
                      <button
                        type="button"
                        onClick={() => onNavigate('create-event')}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0D6E47] hover:bg-[#095436] text-white text-[11px] font-semibold cursor-pointer"
                      >
                        <PlusCircle className="w-3.5 h-3.5" />
                        Create BTL Event
                      </button>
                    )}
                    <a
                      href={ev.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#D7E2D8] dark:border-[#223A2C] bg-[#FAFDFB] dark:bg-[#122219] text-[11px] font-semibold text-[#0C1C12] dark:text-[#ECFDF4] hover:border-[#0D6E47]"
                    >
                      <span>{ev.sourceTitle || 'Event Source'}</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Grounded Web Sources Footer */}
      {snapshot.webSources && snapshot.webSources.length > 0 && (
        <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-4 space-y-2">
          <div className="text-[11px] font-semibold text-[#425B4B] dark:text-[#A6C0B0]">
            Verified External Event &amp; News Sources ({snapshot.webSources.length})
          </div>
          <div className="flex flex-wrap gap-2">
            {snapshot.webSources.slice(0, 14).map((src) => (
              <a
                key={src.url}
                href={src.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#E2EAE3] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219] text-[11px] text-[#425B4B] dark:text-[#A6C0B0] hover:text-[#0D6E47] dark:hover:text-[#34D399]"
              >
                <span className="truncate max-w-[220px]">{src.domain}</span>
                <ExternalLink className="w-3 h-3 shrink-0" />
              </a>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
