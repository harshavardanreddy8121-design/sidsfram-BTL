import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Clock,
  ExternalLink,
  Globe,
  Pause,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Search,
  Sparkles,
  TrendingUp,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import {
  DEFAULT_MARKET_RADAR_BRANDS,
  getMarketRadarFeedFs,
  IncomingMarketRadarScanPayload,
  saveMarketRadarScanFs,
  updateTrackedRadarBrandsFs,
} from '../lib/firestoreStore';
import { DbUser, MarketRadarFeedSnapshot, MarketRadarPlatform } from '../types';

interface MarketRadarViewProps {
  currentUser: DbUser;
  onScanMetaChange?: (meta: {
    lastScannedAt: string | null;
    newUpdatesCount: number;
    totalUpdatesCount: number;
    autoScanEnabled: boolean;
    isScanning: boolean;
  }) => void;
}

const SCAN_INTERVAL_SECONDS = 60;

const PLATFORM_OPTIONS: ('All Sources' | MarketRadarPlatform)[] = [
  'All Sources',
  'LinkedIn',
  'Instagram',
  'YouTube',
  'Quick-Commerce',
  'Web News',
  'X / Twitter',
];

function formatCountdown(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

function formatRelativeTime(iso: string | null): string {
  if (!iso) return 'Not scanned yet';
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return iso;
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 10) return 'Just now';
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

export const MarketRadarView: React.FC<MarketRadarViewProps> = ({
  currentUser,
  onScanMetaChange,
}) => {
  const [snapshot, setSnapshot] = useState<MarketRadarFeedSnapshot>({
    trackedBrands: [...DEFAULT_MARKET_RADAR_BRANDS],
    lastScannedAt: null,
    lastScannedBy: null,
    marketSummary: '',
    scanCount: 0,
    brandStrategies: [],
    trendPulse: [],
    webSources: [],
    updates: [],
  });
  const [loadingInitial, setLoadingInitial] = useState(true);
  const [isScanning, setIsScanning] = useState(false);
  const [autoScanEnabled, setAutoScanEnabled] = useState(true);
  const [secondsRemaining, setSecondsRemaining] = useState(SCAN_INTERVAL_SECONDS);
  const [scanError, setScanError] = useState<string | null>(null);
  const [isTabVisible, setIsTabVisible] = useState<boolean>(
    typeof document !== 'undefined' ? !document.hidden : true
  );

  // Filters & interactive query state
  const [selectedBrand, setSelectedBrand] = useState<string>('ALL');
  const [selectedPlatform, setSelectedPlatform] = useState<'All Sources' | MarketRadarPlatform>(
    'All Sources'
  );
  const [newOnly, setNewOnly] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [focusTopic, setFocusTopic] = useState('');
  const [newBrandInput, setNewBrandInput] = useState('');
  const [savingBrand, setSavingBrand] = useState(false);
  const [, setClockTick] = useState(0);

  const scanningRef = useRef(false);
  const trackedBrandsRef = useRef<string[]>(snapshot.trackedBrands);
  const focusTopicRef = useRef<string>(focusTopic);
  const initialAutoScannedRef = useRef(false);

  useEffect(() => {
    trackedBrandsRef.current = snapshot.trackedBrands;
  }, [snapshot.trackedBrands]);

  useEffect(() => {
    focusTopicRef.current = focusTopic;
  }, [focusTopic]);

  const newUpdatesCount = useMemo(
    () => snapshot.updates.filter((u) => u.isNew).length,
    [snapshot.updates]
  );

  useEffect(() => {
    onScanMetaChange?.({
      lastScannedAt: snapshot.lastScannedAt,
      newUpdatesCount,
      totalUpdatesCount: snapshot.updates.length,
      autoScanEnabled,
      isScanning,
    });
  }, [
    snapshot.lastScannedAt,
    newUpdatesCount,
    snapshot.updates.length,
    autoScanEnabled,
    isScanning,
    onScanMetaChange,
  ]);

  // Refresh relative timestamps every 15s cleanly
  useEffect(() => {
    const id = setInterval(() => setClockTick((t) => t + 1), 15000);
    return () => clearInterval(id);
  }, []);

  // Track tab visibility so background tabs don't burn AI/Firestore quota
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onVisibility = () => setIsTabVisible(!document.hidden);
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  const runLiveScan = useCallback(
    async (overrideTopic?: string, overrideBrands?: string[], forceScan = false) => {
      if (scanningRef.current) return;
      scanningRef.current = true;
      setIsScanning(true);
      setScanError(null);

      try {
        const activeBrands =
          overrideBrands && overrideBrands.length > 0
            ? overrideBrands
            : trackedBrandsRef.current;
        const activeTopic =
          typeof overrideTopic === 'string' ? overrideTopic : focusTopicRef.current;

        const payload = await apiFetch<IncomingMarketRadarScanPayload>('/api/ai/market-pulse', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            brands: activeBrands,
            platforms: [
              'LinkedIn',
              'Instagram',
              'YouTube',
              'Quick-Commerce',
              'Web News',
              'X / Twitter',
            ],
            focusTopic: activeTopic.trim() || undefined,
            force: forceScan,
          }),
        });

        const saved = await saveMarketRadarScanFs(
          currentUser,
          payload,
          activeBrands
        );
        setSnapshot(saved);
        setSecondsRemaining(SCAN_INTERVAL_SECONDS);
      } catch (err: any) {
        const msg = String(
          err?.message || 'Unable to scan external social and web channels right now.'
        );
        if (err?.status === 429 || /rate limit|quota/i.test(msg)) {
          setAutoScanEnabled(false);
        }
        setScanError(msg);
      } finally {
        scanningRef.current = false;
        setIsScanning(false);
      }
    },
    [currentUser]
  );

  // Load persisted snapshot on mount and trigger first scan if empty
  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoadingInitial(true);
      try {
        const loaded = await getMarketRadarFeedFs();
        if (cancelled) return;
        setSnapshot(loaded);
        trackedBrandsRef.current = loaded.trackedBrands;

        if (
          !initialAutoScannedRef.current &&
          (!loaded.lastScannedAt || loaded.updates.length === 0)
        ) {
          initialAutoScannedRef.current = true;
          void runLiveScan('', loaded.trackedBrands);
        }
      } catch (err: any) {
        if (!cancelled) {
          setScanError(err?.message || 'Failed to load Market Radar history.');
        }
      } finally {
        if (!cancelled) setLoadingInitial(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [runLiveScan]);

  // 1-minute continuous auto-analysis timer (pauses when OFF or tab hidden)
  useEffect(() => {
    if (!autoScanEnabled || !isTabVisible || loadingInitial) return;
    const timer = setInterval(() => {
      if (scanningRef.current) return;
      setSecondsRemaining((prev) => {
        if (prev <= 1) {
          void runLiveScan();
          return SCAN_INTERVAL_SECONDS;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [autoScanEnabled, isTabVisible, loadingInitial, runLiveScan]);

  const handleAddBrand = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newBrandInput.trim();
    if (!cleaned || savingBrand) return;
    if (
      snapshot.trackedBrands.some(
        (b) => b.toLowerCase() === cleaned.toLowerCase()
      )
    ) {
      setSelectedBrand(
        snapshot.trackedBrands.find((b) => b.toLowerCase() === cleaned.toLowerCase()) ||
          'ALL'
      );
      setNewBrandInput('');
      return;
    }

    setSavingBrand(true);
    try {
      const next = await updateTrackedRadarBrandsFs(currentUser, [
        ...snapshot.trackedBrands,
        cleaned,
      ]);
      setSnapshot((prev) => ({ ...prev, trackedBrands: next }));
      setNewBrandInput('');
      setSelectedBrand(cleaned);
    } finally {
      setSavingBrand(false);
    }
  };

  const handleRemoveBrand = async (brandToRemove: string) => {
    if (snapshot.trackedBrands.length <= 1 || savingBrand) return;
    setSavingBrand(true);
    try {
      const filtered = snapshot.trackedBrands.filter((b) => b !== brandToRemove);
      const next = await updateTrackedRadarBrandsFs(currentUser, filtered);
      setSnapshot((prev) => ({ ...prev, trackedBrands: next }));
      if (selectedBrand === brandToRemove) setSelectedBrand('ALL');
    } finally {
      setSavingBrand(false);
    }
  };

  const filteredUpdates = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return snapshot.updates.filter((item) => {
      if (
        selectedBrand !== 'ALL' &&
        !item.brand.toLowerCase().includes(selectedBrand.toLowerCase()) &&
        !`${item.title} ${item.summary}`.toLowerCase().includes(selectedBrand.toLowerCase())
      ) {
        return false;
      }
      if (selectedPlatform !== 'All Sources' && item.platform !== selectedPlatform) {
        return false;
      }
      if (newOnly && !item.isNew) {
        return false;
      }
      if (q) {
        const hay = `${item.brand} ${item.platform} ${item.updateType} ${item.title} ${item.summary} ${item.marketingTakeaway}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [snapshot.updates, selectedBrand, selectedPlatform, newOnly, searchText]);

  const orderedStrategies = useMemo(() => {
    const priorityOrder = ['akshayakalpa', 'amul', 'country delight', 'heritage', 'milky mist', 'provilac'];
    const base = [...snapshot.brandStrategies].sort((a, b) => {
      const ai = priorityOrder.findIndex((p) => a.brand.toLowerCase().includes(p));
      const bi = priorityOrder.findIndex((p) => b.brand.toLowerCase().includes(p));
      const ar = ai === -1 ? 99 : ai;
      const br = bi === -1 ? 99 : bi;
      return ar - br;
    });
    if (selectedBrand === 'ALL') return base;
    return base.filter((s) =>
      s.brand.toLowerCase().includes(selectedBrand.toLowerCase())
    );
  }, [snapshot.brandStrategies, selectedBrand]);

  const platformCounts = useMemo(() => {
    const map: Record<string, number> = { 'All Sources': snapshot.updates.length };
    for (const u of snapshot.updates) {
      map[u.platform] = (map[u.platform] || 0) + 1;
    }
    return map;
  }, [snapshot.updates]);

  return (
    <div className="space-y-5 text-xs">
      {/* Scanner Control & Strict Source Isolation Bar */}
      <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-medium text-[#0D6E47] dark:text-[#34D399]">
              <Globe className="w-3.5 h-3.5 shrink-0" />
              <span>External Social &amp; Web Competitive Intelligence</span>
              <span aria-hidden="true" className="text-[#8FA496]">·</span>
              <span className="text-[#425B4B] dark:text-[#A6C0B0]">
                Zero Internal BTL Event Data
              </span>
            </div>
            <h2 className="font-display text-base sm:text-lg font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
              Live Dairy Industry Social &amp; Market Radar
            </h2>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-[#425B4B] dark:text-[#A6C0B0] font-mono tabular-nums">
              <span>Last scanned: {formatRelativeTime(snapshot.lastScannedAt)}</span>
              <span aria-hidden="true">·</span>
              <span>{snapshot.scanCount} scans</span>
              <span aria-hidden="true">·</span>
              <span>{snapshot.updates.length} updates indexed</span>
              {newUpdatesCount > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-[#0D6E47] dark:text-[#34D399] font-semibold">
                    {newUpdatesCount} newly detected
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Real Live 1-Minute Scanner Status & Toggle */}
            <button
              type="button"
              onClick={() => {
                setAutoScanEnabled((prev) => !prev);
                setSecondsRemaining(SCAN_INTERVAL_SECONDS);
              }}
              className={`inline-flex items-center gap-2 px-3 py-2 rounded-xl border font-medium cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                autoScanEnabled
                  ? 'border-[#0D6E47]/40 dark:border-[#10B981]/40 bg-[#F0F7F2] dark:bg-[#15261D] text-[#0D6E47] dark:text-[#34D399]'
                  : 'border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219] text-[#425B4B] dark:text-[#A6C0B0]'
              }`}
              title="Toggle automatic 1-minute social & web scanning"
            >
              {autoScanEnabled ? (
                <span className="relative flex h-2 w-2 shrink-0" aria-hidden="true">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#10B981] opacity-75" />
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-[#0D6E47] dark:bg-[#10B981]" />
                </span>
              ) : (
                <Pause className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>{autoScanEnabled ? 'Auto-Scan (1m)' : 'Auto-Scan Paused'}</span>
              <span className="font-mono tabular-nums text-[11px] opacity-85">
                {autoScanEnabled
                  ? isTabVisible
                    ? formatCountdown(secondsRemaining)
                    : 'Tab Idle'
                  : 'OFF'}
              </span>
              {!autoScanEnabled && <Play className="w-3 h-3 shrink-0" />}
            </button>

            <button
              type="button"
              disabled={isScanning}
              onClick={() => void runLiveScan(undefined, undefined, true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:hover:bg-[#34D399] dark:text-[#04120B] text-white font-semibold cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0 transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${isScanning ? 'animate-spin' : ''}`} />
              <span>{isScanning ? 'Scanning Social & Web...' : 'Scan Social & Web Now'}</span>
            </button>
          </div>
        </div>

        {scanError && (
          <div className="px-3.5 py-2.5 rounded-xl border border-[#FCA5A5] dark:border-[#7F1D1D] bg-[#FEF2F2] dark:bg-[#2A1215] text-[#991B1B] dark:text-[#FCA5A5] flex items-center justify-between gap-3">
            <span>{scanError}</span>
            <button
              type="button"
              onClick={() => setScanError(null)}
              className="text-[11px] font-semibold underline cursor-pointer shrink-0 whitespace-nowrap"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Watchlist Brands + Custom Focus Query */}
        <div className="pt-3 border-t border-[#D7E2D8] dark:border-[#1F3528] space-y-3">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setSelectedBrand('ALL')}
                className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                  selectedBrand === 'ALL'
                    ? 'bg-[#0D6E47] dark:bg-[#10B981] text-white dark:text-[#04120B]'
                    : 'bg-[#F3F6F3] dark:bg-[#15261D] text-[#425B4B] dark:text-[#A6C0B0] hover:text-[#0C1C12] dark:hover:text-[#ECFDF4]'
                }`}
              >
                All Brands ({snapshot.trackedBrands.length})
              </button>

              {snapshot.trackedBrands.map((brand) => {
                const active = selectedBrand === brand;
                return (
                  <div
                    key={brand}
                    className={`inline-flex items-center rounded-lg text-[11px] font-semibold transition-colors ${
                      active
                        ? 'bg-[#0D6E47] dark:bg-[#10B981] text-white dark:text-[#04120B]'
                        : 'bg-[#F3F6F3] dark:bg-[#15261D] text-[#0C1C12] dark:text-[#ECFDF4]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedBrand(active ? 'ALL' : brand)}
                      className="pl-2.5 pr-1.5 py-1.5 cursor-pointer whitespace-nowrap"
                    >
                      {brand}
                    </button>
                    {snapshot.trackedBrands.length > 1 && (
                      <button
                        type="button"
                        onClick={() => void handleRemoveBrand(brand)}
                        aria-label={`Remove ${brand} from watchlist`}
                        className="pr-2 pl-0.5 py-1.5 opacity-65 hover:opacity-100 cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            <form onSubmit={handleAddBrand} className="flex items-center gap-1.5 shrink-0">
              <input
                type="text"
                value={newBrandInput}
                onChange={(e) => setNewBrandInput(e.target.value)}
                placeholder="Track another dairy brand..."
                className="w-44 sm:w-48 px-2.5 py-1.5 rounded-lg border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] placeholder:text-[#617869] text-[11px]"
              />
              <button
                type="submit"
                disabled={savingBrand || !newBrandInput.trim()}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#D7E2D8] dark:border-[#1F3528] bg-white dark:bg-[#15261D] text-[#0C1C12] dark:text-[#ECFDF4] hover:border-[#0D6E47] font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Brand</span>
              </button>
            </form>
          </div>

          {/* Platform Filters + Topic Search + Live Focus Query */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[#F3F6F3] dark:bg-[#15261D] border border-[#D7E2D8] dark:border-[#1F3528]">
              {PLATFORM_OPTIONS.map((platform) => {
                const active = selectedPlatform === platform;
                const count = platformCounts[platform] || 0;
                return (
                  <button
                    key={platform}
                    type="button"
                    onClick={() => setSelectedPlatform(platform)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                      active
                        ? 'bg-[#0D6E47] dark:bg-[#10B981] text-white dark:text-[#04120B]'
                        : 'text-[#425B4B] dark:text-[#A6C0B0] hover:text-[#0C1C12] dark:hover:text-[#ECFDF4]'
                    }`}
                  >
                    {platform}
                    {count > 0 && (
                      <span className="ml-1 font-mono tabular-nums opacity-80">
                        ({count})
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#617869] absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  placeholder="Filter loaded updates..."
                  className="pl-8 pr-2.5 py-1.5 w-44 sm:w-48 rounded-lg border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] placeholder:text-[#617869] text-[11px]"
                />
              </div>

              <button
                type="button"
                onClick={() => setNewOnly((v) => !v)}
                className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold cursor-pointer whitespace-nowrap shrink-0 ${
                  newOnly
                    ? 'border-[#0D6E47] dark:border-[#10B981] bg-[#0D6E47] dark:bg-[#10B981] text-white dark:text-[#04120B]'
                    : 'border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219] text-[#425B4B] dark:text-[#A6C0B0]'
                }`}
              >
                New Only ({newUpdatesCount})
              </button>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void runLiveScan(focusTopic, undefined, true);
                }}
                className="flex items-center gap-1.5"
              >
                <input
                  type="text"
                  value={focusTopic}
                  onChange={(e) => setFocusTopic(e.target.value)}
                  placeholder="Search live web topic (e.g. protein launch)..."
                  className="px-2.5 py-1.5 w-52 sm:w-60 rounded-lg border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] placeholder:text-[#617869] text-[11px]"
                />
                <button
                  type="submit"
                  disabled={isScanning}
                  className="px-2.5 py-1.5 rounded-lg bg-[#0C1C12] dark:bg-[#ECFDF4] text-white dark:text-[#04120B] font-semibold cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
                >
                  Deep Search
                </button>
              </form>
            </div>
          </div>
        </div>
      </div>

      {/* Executive Market Synthesis & Coverage Metrics */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-8 bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-4 sm:p-5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[11px] font-semibold text-[#0D6E47] dark:text-[#34D399]">
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
              <span>External Competitive Market Synthesis</span>
            </div>
            {snapshot.modelVersion && (
              <span className="text-[11px] font-mono text-[#617869] dark:text-[#86A392]">
                {snapshot.modelVersion.includes('live-web-rss')
                  ? 'Live Web & Social RSS'
                  : 'Grounded Web Search'}
              </span>
            )}
          </div>
          {loadingInitial || (isScanning && !snapshot.marketSummary) ? (
            <div className="space-y-2 py-2 animate-pulse">
              <div className="h-3.5 bg-[#E7EFE9] dark:bg-[#193022] rounded w-11/12" />
              <div className="h-3.5 bg-[#E7EFE9] dark:bg-[#193022] rounded w-4/5" />
              <div className="h-3.5 bg-[#E7EFE9] dark:bg-[#193022] rounded w-2/3" />
            </div>
          ) : (
            <p className="text-[13px] leading-relaxed text-[#0C1C12] dark:text-[#ECFDF4]">
              {snapshot.marketSummary ||
                'Click "Scan Social & Web Now" to fetch live LinkedIn, Instagram, YouTube, and market news intelligence across Akshayakalpa Organic, Amul, and peer dairy brands.'}
            </p>
          )}
        </div>

        <div className="lg:col-span-4 bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-4 sm:p-5 grid grid-cols-2 gap-4">
          <div>
            <div className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">Tracked Brands</div>
            <div className="font-display text-2xl font-bold text-[#0C1C12] dark:text-[#ECFDF4] font-mono tabular-nums mt-0.5">
              {snapshot.trackedBrands.length}
            </div>
            <div className="text-[11px] text-[#617869] dark:text-[#86A392] mt-0.5">
              Akshayakalpa, Amul + peers
            </div>
          </div>
          <div>
            <div className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">Social &amp; Web Feed</div>
            <div className="font-display text-2xl font-bold text-[#0C1C12] dark:text-[#ECFDF4] font-mono tabular-nums mt-0.5">
              {snapshot.updates.length}
            </div>
            <div className="text-[11px] text-[#0D6E47] dark:text-[#34D399] font-medium mt-0.5 tabular-nums">
              {newUpdatesCount} new this scan
            </div>
          </div>
          <div>
            <div className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">Active Trends</div>
            <div className="font-display text-2xl font-bold text-[#0C1C12] dark:text-[#ECFDF4] font-mono tabular-nums mt-0.5">
              {snapshot.trendPulse.length}
            </div>
            <div className="text-[11px] text-[#617869] dark:text-[#86A392] mt-0.5">
              Category &amp; format shifts
            </div>
          </div>
          <div>
            <div className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">Verified Sources</div>
            <div className="font-display text-2xl font-bold text-[#0C1C12] dark:text-[#ECFDF4] font-mono tabular-nums mt-0.5">
              {snapshot.webSources.length}
            </div>
            <div className="text-[11px] text-[#617869] dark:text-[#86A392] mt-0.5">
              Public links &amp; RSS
            </div>
          </div>
        </div>
      </div>

      {/* Competitor Social & Brand Strategy Tracker */}
      <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-sm sm:text-base font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
              Competitor Strategy Tracker (Akshayakalpa, Amul &amp; Dairy Peers)
            </h3>
            <p className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">
              Recent public moves across LinkedIn leadership posts, Instagram campaigns, YouTube films, and retail launches.
            </p>
          </div>
          <span className="text-[11px] font-mono tabular-nums text-[#617869] dark:text-[#86A392]">
            {orderedStrategies.length} brands analyzed
          </span>
        </div>

        {orderedStrategies.length === 0 ? (
          <div className="py-8 text-center text-[#425B4B] dark:text-[#A6C0B0] border-t border-[#D7E2D8] dark:border-[#1F3528]">
            {isScanning
              ? 'Scanning LinkedIn, Instagram, YouTube, and dairy market portals...'
              : 'No brand breakdown captured yet for the selected filter.'}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {orderedStrategies.map((b) => (
              <div
                key={b.brand}
                className="p-4 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219] flex flex-col justify-between gap-3"
              >
                <div className="space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <h4 className="font-display text-sm font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
                      {b.brand}
                    </h4>
                    {b.primaryChannels.length > 0 && (
                      <span className="text-[11px] font-medium text-[#0D6E47] dark:text-[#34D399] text-right">
                        {b.primaryChannels.join(' · ')}
                      </span>
                    )}
                  </div>
                  <p className="text-[12px] font-semibold text-[#173323] dark:text-[#D1FAE5]">
                    {b.headline}
                  </p>
                  <p className="text-[12px] leading-relaxed text-[#425B4B] dark:text-[#A6C0B0]">
                    {b.activeCampaignOrMove}
                  </p>
                </div>

                <div className="pt-2.5 border-t border-[#D7E2D8] dark:border-[#1F3528] text-[11px] text-[#0C1C12] dark:text-[#ECFDF4]">
                  <span className="font-semibold text-[#0D6E47] dark:text-[#34D399]">
                    Sid&apos;s Farm Takeaway:{' '}
                  </span>
                  <span className="text-[#425B4B] dark:text-[#A6C0B0]">
                    {b.threatOrOpportunity}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Live Social & Web Updates Feed */}
      <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-4 sm:p-5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Radio className="w-4 h-4 text-[#0D6E47] dark:text-[#34D399] shrink-0" />
            <h3 className="font-display text-sm sm:text-base font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
              Live Social &amp; Market Updates Feed
            </h3>
          </div>
          <div className="flex items-center gap-2 text-[11px] font-mono tabular-nums text-[#425B4B] dark:text-[#A6C0B0]">
            <span>Showing {filteredUpdates.length} of {snapshot.updates.length} updates</span>
          </div>
        </div>

        {filteredUpdates.length === 0 ? (
          <div className="py-10 text-center text-[#425B4B] dark:text-[#A6C0B0] border-t border-[#D7E2D8] dark:border-[#1F3528]">
            {isScanning
              ? 'Scanning external LinkedIn, Instagram, YouTube, and quick-commerce sources...'
              : 'No external updates match the current brand/platform filter.'}
          </div>
        ) : (
          <div className="divide-y divide-[#D7E2D8] dark:divide-[#1F3528] border-t border-[#D7E2D8] dark:border-[#1F3528]">
            {filteredUpdates.map((item) => (
              <article
                key={item.id}
                className="py-4 first:pt-3.5 last:pb-1 flex flex-col lg:flex-row lg:items-start justify-between gap-3"
              >
                <div className="space-y-1.5 flex-1 min-w-0">
                  {/* Unboxed clean typographic metadata line with dot separators */}
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px]">
                    <span className="font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
                      {item.brand}
                    </span>
                    <span aria-hidden="true" className="text-[#8FA496]">·</span>
                    <span className="font-semibold text-[#0D6E47] dark:text-[#34D399]">
                      {item.platform}
                    </span>
                    <span aria-hidden="true" className="text-[#8FA496]">·</span>
                    <span className="text-[#425B4B] dark:text-[#A6C0B0]">
                      {item.updateType}
                    </span>
                    <span aria-hidden="true" className="text-[#8FA496]">·</span>
                    <span className="inline-flex items-center gap-1 text-[#617869] dark:text-[#86A392] font-mono tabular-nums">
                      <Clock className="w-3 h-3" />
                      {item.publishedHint}
                    </span>
                    {item.priority === 'High' && (
                      <>
                        <span aria-hidden="true" className="text-[#8FA496]">·</span>
                        <span className="font-semibold text-[#B45309] dark:text-[#FBBF24]">
                          High Priority
                        </span>
                      </>
                    )}
                    {item.isNew && (
                      <>
                        <span aria-hidden="true" className="text-[#8FA496]">·</span>
                        <span className="font-bold text-[#0D6E47] dark:text-[#34D399]">
                          New Discovery
                        </span>
                      </>
                    )}
                  </div>

                  <h4 className="font-display text-sm font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
                    {item.title}
                  </h4>

                  <p className="text-[12px] leading-relaxed text-[#425B4B] dark:text-[#A6C0B0]">
                    {item.summary}
                  </p>

                  {item.marketingTakeaway && (
                    <p className="text-[11px] text-[#0C1C12] dark:text-[#ECFDF4]">
                      <span className="font-semibold text-[#0D6E47] dark:text-[#34D399]">
                        Actionable Angle:{' '}
                      </span>
                      {item.marketingTakeaway}
                    </p>
                  )}
                </div>

                <div className="lg:text-right shrink-0 flex lg:flex-col items-center lg:items-end justify-between gap-2 pt-1 lg:pt-0">
                  <a
                    href={item.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219] text-[#0D6E47] dark:text-[#34D399] hover:border-[#0D6E47] font-semibold whitespace-nowrap shrink-0"
                  >
                    <span className="max-w-[160px] truncate">{item.sourceTitle || 'View Source'}</span>
                    <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                  </a>
                  <span className="text-[10px] font-mono tabular-nums text-[#617869] dark:text-[#86A392]">
                    Indexed {formatRelativeTime(item.firstSeenAt)}
                  </span>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>

      {/* Industry Trends & Verified Search Grounding Sources */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-4 sm:p-5 space-y-3">
          <div className="flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-[#0D6E47] dark:text-[#34D399] shrink-0" />
            <h3 className="font-display text-sm sm:text-base font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
              Emerging Dairy &amp; Clean-Label Market Trends
            </h3>
          </div>

          {snapshot.trendPulse.length === 0 ? (
            <div className="py-6 text-[#425B4B] dark:text-[#A6C0B0] border-t border-[#D7E2D8] dark:border-[#1F3528]">
              Trends will populate after the live scan completes.
            </div>
          ) : (
            <div className="divide-y divide-[#D7E2D8] dark:divide-[#1F3528] border-t border-[#D7E2D8] dark:border-[#1F3528]">
              {snapshot.trendPulse.map((trend, idx) => (
                <div key={`${trend.trendTitle}-${idx}`} className="py-3 first:pt-3 last:pb-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-x-2 text-[11px]">
                    <span className="font-semibold text-[#0D6E47] dark:text-[#34D399]">
                      {trend.category}
                    </span>
                    {trend.brandsInvolved.length > 0 && (
                      <>
                        <span aria-hidden="true" className="text-[#8FA496]">·</span>
                        <span className="text-[#425B4B] dark:text-[#A6C0B0]">
                          {trend.brandsInvolved.join(', ')}
                        </span>
                      </>
                    )}
                  </div>
                  <h4 className="font-display text-sm font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
                    {trend.trendTitle}
                  </h4>
                  <p className="text-[12px] text-[#425B4B] dark:text-[#A6C0B0] leading-relaxed">
                    {trend.description}
                  </p>
                  <p className="text-[11px] text-[#0C1C12] dark:text-[#ECFDF4]">
                    <span className="font-semibold text-[#0D6E47] dark:text-[#34D399]">
                      Recommended Counter-Move:{' '}
                    </span>
                    {trend.sidsFarmAction}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-5 bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Globe className="w-4 h-4 text-[#0D6E47] dark:text-[#34D399] shrink-0" />
              <h3 className="font-display text-sm sm:text-base font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
                Verified Search &amp; News Grounding
              </h3>
            </div>
            <span className="text-[11px] font-mono tabular-nums text-[#617869] dark:text-[#86A392]">
              {snapshot.webSources.length} URLs
            </span>
          </div>

          {snapshot.searchQueries && snapshot.searchQueries.length > 0 && (
            <div className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0] bg-[#FAFDFB] dark:bg-[#122219] border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl p-3">
              <span className="font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                Live queries run:{' '}
              </span>
              {snapshot.searchQueries.join(' · ')}
            </div>
          )}

          {snapshot.webSources.length === 0 ? (
            <div className="py-6 text-[#425B4B] dark:text-[#A6C0B0] border-t border-[#D7E2D8] dark:border-[#1F3528]">
              External URLs retrieved from Google Search and dairy news RSS appear here after scanning.
            </div>
          ) : (
            <ul className="divide-y divide-[#D7E2D8] dark:divide-[#1F3528] border-t border-[#D7E2D8] dark:border-[#1F3528] max-h-[380px] overflow-y-auto">
              {snapshot.webSources.map((src, idx) => (
                <li key={`${src.url}-${idx}`} className="py-2.5">
                  <a
                    href={src.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="group flex items-start justify-between gap-2 text-[#0C1C12] dark:text-[#ECFDF4] hover:text-[#0D6E47] dark:hover:text-[#34D399]"
                  >
                    <div className="min-w-0">
                      <div className="text-[12px] font-medium line-clamp-2 group-hover:underline">
                        {src.title}
                      </div>
                      <div className="text-[10px] font-mono text-[#617869] dark:text-[#86A392] truncate">
                        {src.domain}
                      </div>
                    </div>
                    <ExternalLink className="w-3.5 h-3.5 shrink-0 mt-0.5 opacity-70 group-hover:opacity-100" />
                  </a>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
};
