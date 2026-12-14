import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  Archive,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Award,
  BarChart3,
  Calculator,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  CreditCard,
  Database,
  Download,
  Edit3,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Filter,
  Flame,
  FlaskConical,
  MapPin,
  Plus,
  Radio,
  Receipt,
  RefreshCw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Target,
  TrendingDown,
  TrendingUp,
  Trophy,
  UserPlus,
  Users,
  X,
  Zap,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { exportRowsToCsv, exportRowsToExcel, exportRowsToPdf } from '../lib/exportUtils';
import {
  DEFAULT_LEADERSHIP_KPR_SPECS,
  getLeadershipCommandDataFs,
  LeadershipCommandDataset,
  saveLeadershipBudgetConfigFs,
  saveTeamTargetsConfigFs,
  seedDemoDatasetFs,
  subscribeLeadershipCommandDataFs,
  upsertLeadershipKprTargetFs,
} from '../lib/firestoreStore';
import { exportReportToGoogleSheetsWithCharts } from '../lib/googleSheetsExport';
import { seedDemoRecceDataFs } from '../lib/recceStore';
import { getTodayIsoLocal, getWeekBounds } from '../lib/weekUtils';
import { computeMemberTargetProgress, DEFAULT_TEAM_TARGETS } from '../lib/targetUtils';
import {
  BtlEvent,
  DbUser,
  KprMetricKey,
  LeadershipBudgetConfig,
  LeadershipKprTarget,
  MemberTier,
  NavPage,
  TargetCadence,
  TeamTargetsConfig,
} from '../types';
import {
  MemberActivityInspectorModal,
  MemberActivityRecord,
} from './MemberActivityInspectorModal';
import { LaunchProductReviewsTracker } from './LaunchProductReviewsTracker';
import { MarketRadarView } from './MarketRadarView';
import {
  RegionalMetricKind,
  RegionalMetricModal,
  RegionalMetricTabOption,
} from './RegionalMetricModal';

interface LeadershipDashboardViewProps {
  currentUser: DbUser;
  onNavigate: (page: NavPage, eventId?: string, teamTier?: MemberTier) => void;
  hasDemoData?: boolean;
  onDemoChanged?: () => void;
  refreshSignal?: number;
}

type DateRangePreset = 'This Week' | 'This Month' | 'Last Quarter' | 'Custom';
type CategoryFilter = 'All' | 'Gated Community' | 'Gym/Fitness' | 'Retail' | 'Corporate';
type ActivityScopeFilter = 'COMPLETED' | 'ALL' | 'ACTIVE';
type MatrixSortKey = 'date' | 'cost' | 'footfall' | 'samples' | 'conversions' | 'cpc' | 'roiScore' | 'netRoiPct';
type IntelligenceLens = 'customer' | 'product' | 'location' | 'team';
type TrendGranularity = 'daily' | 'weekly' | 'monthly';
type LeadershipKpiTab =
  | 'cac'
  | 'sampling'
  | 'budget'
  | 'roi'
  | 'installations'
  | 'recharges'
  | 'leads'
  | 'footfall';

interface FounderBriefResponse {
  modelVersion: string;
  generatedAt: string;
  headline: string;
  biggestWins: string[];
  budgetLeaks: string[];
  territoryShifts: string[];
  productAndCustomerPulse: string[];
  dataGaps: string[];
}

function addDaysIso(isoDate: string, deltaDays: number): string {
  const parts = isoDate.slice(0, 10).split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return isoDate;
  const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + deltaDays));
  return d.toISOString().slice(0, 10);
}

function diffDaysInclusive(startIso: string, endIso: string): number {
  const s = new Date(`${startIso.slice(0, 10)}T00:00:00Z`).getTime();
  const e = new Date(`${endIso.slice(0, 10)}T00:00:00Z`).getTime();
  if (Number.isNaN(s) || Number.isNaN(e) || e < s) return 1;
  return Math.max(1, Math.round((e - s) / 86400000) + 1);
}

function mapEventCategoryBucket(rawCategory: string): Exclude<CategoryFilter, 'All'> {
  const c = String(rawCategory || '').toLowerCase();
  if (c.includes('community') || c.includes('apartment')) return 'Gated Community';
  if (c.includes('gym') || c.includes('fitness')) return 'Gym/Fitness';
  if (c.includes('retail') || c.includes('store')) return 'Retail';
  return 'Corporate';
}

function formatInrCompact(val: number): string {
  const n = Math.round(Number(val || 0));
  return `₹${n.toLocaleString('en-IN')}`;
}

function formatShortInr(val: number): string {
  const n = Number(val || 0);
  if (Math.abs(n) >= 100000) return `₹${(n / 100000).toFixed(1)}L`;
  if (Math.abs(n) >= 1000) return `₹${(n / 1000).toFixed(1)}k`;
  return `₹${Math.round(n)}`;
}

function getRecordDate(
  evMap: Map<string, BtlEvent>,
  explicitDate: string | undefined,
  eventId: string | undefined,
  createdAt?: string
): string {
  if (explicitDate && /^\d{4}-\d{2}-\d{2}/.test(explicitDate)) return explicitDate.slice(0, 10);
  if (eventId && evMap.has(eventId)) return String(evMap.get(eventId)!.eventDate || '').slice(0, 10);
  return String(createdAt || '').slice(0, 10);
}

const MiniSparkline: React.FC<{ values: number[]; stroke?: string }> = ({
  values,
  stroke = '#0D6E47',
}) => {
  if (values.length < 2) {
    return (
      <svg viewBox="0 0 100 26" className="w-24 h-6 shrink-0" aria-hidden="true">
        <line x1="2" y1="13" x2="98" y2="13" stroke={stroke} strokeWidth="2" strokeDasharray="3 3" opacity={0.45} />
      </svg>
    );
  }
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = Math.max(1, max - min);
  const points = values.map((v, idx) => {
    const x = 4 + (idx / (values.length - 1)) * 92;
    const y = 22 - ((v - min) / range) * 18;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  return (
    <svg viewBox="0 0 100 26" className="w-24 h-6 shrink-0" aria-hidden="true">
      <polyline
        fill="none"
        stroke={stroke}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={points.join(' ')}
      />
    </svg>
  );
};

const CircularGauge: React.FC<{
  pct: number;
  size?: number;
  strokeWidth?: number;
  color: string;
  label?: string;
}> = ({ pct, size = 48, strokeWidth = 5, color, label }) => {
  const clamped = Math.max(0, Math.min(100, pct));
  const r = (size - strokeWidth) / 2;
  const c = 2 * Math.PI * r;
  const offset = c - (clamped / 100) * c;
  return (
    <div className="relative inline-flex items-center justify-center shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden="true">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          className="text-[#E2EAE3] dark:text-[#1B3124]"
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={offset}
        />
      </svg>
      {label !== undefined && (
        <span className="absolute text-[10px] font-mono font-bold tabular-nums text-[#0C1C12] dark:text-[#ECFDF4]">
          {label}
        </span>
      )}
    </div>
  );
};

export const LeadershipDashboardView: React.FC<LeadershipDashboardViewProps> = ({
  currentUser,
  onNavigate,
  hasDemoData = false,
  onDemoChanged,
  refreshSignal = 0,
}) => {
  const todayIso = getTodayIsoLocal();
  const currentWeek = useMemo(() => getWeekBounds(todayIso), [todayIso]);

  const [dataset, setDataset] = useState<LeadershipCommandDataset | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [sheetResultUrl, setSheetResultUrl] = useState<string | null>(null);
  const [workspaceMode, setWorkspaceMode] = useState<'btl' | 'target-leaderboard' | 'team-targets' | 'product-reviews' | 'market-radar'>('btl');

  // Field Force & Intern Target Clearance Leaderboard filter state
  const [targetClearanceFilter, setTargetClearanceFilter] = useState<'all' | 'cleared' | 'on_track' | 'at_risk'>('all');
  const [leaderboardTierFilter, setLeaderboardTierFilter] = useState<'all' | 'intern' | 'executive'>('all');
  const [leaderboardCadence, setLeaderboardCadence] = useState<TargetCadence | 'active'>('active');
  const [leaderboardSortKey, setLeaderboardSortKey] = useState<'overall' | 'recharges' | 'leads' | 'installs' | 'sales' | 'events'>('overall');
  const [leaderboardSearch, setLeaderboardSearch] = useState('');

  const [targetCadenceForm, setTargetCadenceForm] = useState<TargetCadence>('Weekly');
  const [applyInternsForm, setApplyInternsForm] = useState(true);
  const [applyExecsForm, setApplyExecsForm] = useState(true);
  const [perEventForm, setPerEventForm] = useState(DEFAULT_TEAM_TARGETS.perEvent);
  const [weeklyForm, setWeeklyForm] = useState(DEFAULT_TEAM_TARGETS.weekly);
  const [monthlyForm, setMonthlyForm] = useState(DEFAULT_TEAM_TARGETS.monthly);
  const [overallMonthForm, setOverallMonthForm] = useState(DEFAULT_TEAM_TARGETS.overallMonth);
  const [targetNotesForm, setTargetNotesForm] = useState(DEFAULT_TEAM_TARGETS.notes || '');
  const [savingTargets, setSavingTargets] = useState(false);
  const [targetMsg, setTargetMsg] = useState<string | null>(null);

  useEffect(() => {
    if (dataset?.teamTargets) {
      const cfg = dataset.teamTargets;
      setTargetCadenceForm(cfg.activeCadence);
      setApplyInternsForm(cfg.applyToInterns !== false);
      setApplyExecsForm(cfg.applyToExecutives !== false);
      setPerEventForm(cfg.perEvent);
      setWeeklyForm(cfg.weekly);
      setMonthlyForm(cfg.monthly);
      setOverallMonthForm(cfg.overallMonth);
      setTargetNotesForm(cfg.notes || '');
    }
  }, [dataset?.teamTargets]);

  const handleSaveTeamTargets = async () => {
    setSavingTargets(true);
    setError(null);
    setTargetMsg(null);
    try {
      await saveTeamTargetsConfigFs(currentUser, {
        activeCadence: targetCadenceForm,
        applyToInterns: applyInternsForm,
        applyToExecutives: applyExecsForm,
        perEvent: perEventForm,
        weekly: weeklyForm,
        monthly: monthlyForm,
        overallMonth: overallMonthForm,
        notes: targetNotesForm,
      });
      setTargetMsg('Global team targets successfully saved and applied to all Interns and Marketing Executives.');
    } catch (err: any) {
      setError(err?.message || 'Failed to save team targets.');
    } finally {
      setSavingTargets(false);
    }
  };

  // Global Timeframe & Filter Bar state
  const [datePreset, setDatePreset] = useState<DateRangePreset>('This Month');
  const [customStartDate, setCustomStartDate] = useState<string>(() => addDaysIso(todayIso, -29));
  const [customEndDate, setCustomEndDate] = useState<string>(todayIso);
  const [activityScope, setActivityScope] = useState<ActivityScopeFilter>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('All');
  const [localityFilter, setLocalityFilter] = useState<string>('ALL');
  const [trendGranularity, setTrendGranularity] = useState<TrendGranularity>('weekly');

  // Budget & Sample Cost calibration drawer
  const [showBudgetEditor, setShowBudgetEditor] = useState(false);
  const [budgetDraft, setBudgetDraft] = useState<LeadershipBudgetConfig>({
    allocatedBudgetInr: 250000,
    sampleUnitCostInr: 25,
    periodLabel: 'Monthly BTL Allocation',
  });
  const [savingBudget, setSavingBudget] = useState(false);

  // KPR inline editing state
  const [editingKprId, setEditingKprId] = useState<string | null>(null);
  const [kprDraft, setKprDraft] = useState<LeadershipKprTarget | null>(null);
  const [savingKpr, setSavingKpr] = useState(false);
  const [showAddKprForm, setShowAddKprForm] = useState(false);
  const [newKprDraft, setNewKprDraft] = useState<Omit<LeadershipKprTarget, 'id'>>({
    objective: '',
    metricKey: 'new_subscribers',
    ownerName: 'BTL Growth Team',
    period: 'Monthly',
    targetValue: 100,
    weightPct: 10,
    unit: 'subscribers',
    recommendedAction: '',
  });

  // Matrix search & sort state
  const [matrixSearch, setMatrixSearch] = useState('');
  const [matrixSortKey, setMatrixSortKey] = useState<MatrixSortKey>('roiScore');
  const [matrixSortDir, setMatrixSortDir] = useState<'asc' | 'desc'>('desc');

  // Interactive KPI Drilldown Tab & Ground Intelligence visual lens
  const [activeKpiTab, setActiveKpiTab] = useState<LeadershipKpiTab | null>(null);
  const [regionalModalMetric, setRegionalModalMetric] = useState<RegionalMetricKind | null>(null);
  const [intelligenceLens, setIntelligenceLens] = useState<IntelligenceLens>('customer');
  const [selectedEventInsightId, setSelectedEventInsightId] = useState<string | null>(null);
  const [inspectedTeamMember, setInspectedTeamMember] = useState<MemberActivityRecord | null>(null);

  const leadershipRegionalMetrics: RegionalMetricTabOption[] = useMemo(
    () => [
      { id: 'cac', label: 'True BTL CAC' },
      { id: 'sampling', label: 'Sampling → Sub' },
      { id: 'budget', label: 'Budget Utilization' },
      { id: 'roi', label: 'Aggregated ROI' },
      { id: 'installations', label: 'Installations' },
      { id: 'recharges', label: 'Recharges' },
      { id: 'leads', label: 'Total Leads' },
      { id: 'footfall', label: 'Total Footfall' },
    ],
    []
  );

  // AI Founder Brief state
  const [aiBrief, setAiBrief] = useState<FounderBriefResponse | null>(null);
  const [aiBriefLoading, setAiBriefLoading] = useState(false);
  const [aiBriefError, setAiBriefError] = useState<string | null>(null);

  // Export busy flag
  const [exportBusy, setExportBusy] = useState<string | null>(null);
  const [demoBusy, setDemoBusy] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await getLeadershipCommandDataFs();
      setDataset(res);
      setBudgetDraft(res.budgetConfig);
    } catch (err: any) {
      setError(err?.message || 'Unable to load Leadership analytics.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    setError(null);
    const unsub = subscribeLeadershipCommandDataFs(
      (res) => {
        if (!active) return;
        setDataset(res);
        setBudgetDraft((prev) => (showBudgetEditor ? prev : res.budgetConfig));
        setLoading(false);
      },
      (err) => {
        if (!active) return;
        setError(err?.message || 'Unable to stream live Leadership analytics.');
        setLoading(false);
      }
    );
    return () => {
      active = false;
      unsub();
    };
  }, [refreshSignal]);

  useEffect(() => {
    if (datePreset === 'This Week') setTrendGranularity('daily');
    else if (datePreset === 'This Month') setTrendGranularity('weekly');
    else if (datePreset === 'Last Quarter') setTrendGranularity('monthly');
  }, [datePreset]);

  const activeWindow = useMemo(() => {
    let startDate = currentWeek.startDate;
    let endDate = currentWeek.endDate;
    const latestEnd = currentWeek.endDate > todayIso ? currentWeek.endDate : todayIso;
    if (datePreset === 'This Month') {
      startDate = addDaysIso(todayIso, -29);
      endDate = latestEnd;
    } else if (datePreset === 'Last Quarter') {
      startDate = addDaysIso(todayIso, -89);
      endDate = latestEnd;
    } else if (datePreset === 'Custom') {
      startDate = customStartDate <= customEndDate ? customStartDate : customEndDate;
      endDate = customEndDate >= customStartDate ? customEndDate : customStartDate;
    }
    const spanDays = diffDaysInclusive(startDate, endDate);
    const prevEndDate = addDaysIso(startDate, -1);
    const prevStartDate = addDaysIso(prevEndDate, -(spanDays - 1));
    return {
      startDate,
      endDate,
      prevStartDate,
      prevEndDate,
      spanDays,
      label: `${datePreset} (${startDate} to ${endDate})`,
    };
  }, [datePreset, customStartDate, customEndDate, currentWeek, todayIso]);

  const localityOptions = useMemo(() => {
    if (!dataset) return [];
    const set = new Set<string>();
    for (const ev of dataset.events) {
      if (ev.location?.trim()) set.add(ev.location.trim());
    }
    for (const rec of dataset.recces) {
      if (rec.area?.trim()) set.add(String(rec.area).trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [dataset]);

  const computeWindowStats = useCallback(
    (startDate: string, endDate: string, scopeOverride?: ActivityScopeFilter) => {
      if (!dataset) return null;
      const effectiveScope = scopeOverride ?? activityScope;
      const evMap = new Map<string, BtlEvent>(dataset.events.map((e) => [e.id, e]));
      const inRange = (d: string) => Boolean(d && d >= startDate && d <= endDate);

      const matchesBaseFilters = (ev: BtlEvent) => {
        const evStart = String(ev.eventDate || '').slice(0, 10);
        const evEnd = String(ev.endDate || ev.eventDate || '').slice(0, 10);
        if (!evStart || evStart > endDate || evEnd < startDate) return false;
        if (categoryFilter !== 'All' && mapEventCategoryBucket(ev.category) !== categoryFilter) {
          return false;
        }
        if (
          localityFilter !== 'ALL' &&
          ev.location.trim().toLowerCase() !== localityFilter.trim().toLowerCase()
        ) {
          return false;
        }
        return true;
      };

      const matchesScope = (ev: BtlEvent) => {
        if (effectiveScope === 'COMPLETED') return ev.status === 'COMPLETED';
        if (effectiveScope === 'ACTIVE') return ev.status !== 'COMPLETED';
        return true;
      };

      const windowEventsAllScopes = dataset.events.filter(matchesBaseFilters);
      const completedWindowCount = windowEventsAllScopes.filter((e) => e.status === 'COMPLETED').length;
      const activeWindowCount = windowEventsAllScopes.filter((e) => e.status !== 'COMPLETED').length;
      const filteredEvents = windowEventsAllScopes.filter(matchesScope);
      const filteredEventIds = new Set(filteredEvents.map((e) => e.id));

      const belongsToFilteredEvent = (evId: string | undefined, recDate: string) => {
        if (!evId) return false;
        if (filteredEventIds.has(evId)) return true;
        const parentEv = evMap.get(evId);
        if (!parentEv || !matchesScope(parentEv)) return false;
        if (categoryFilter !== 'All' && mapEventCategoryBucket(parentEv.category) !== categoryFilter) {
          return false;
        }
        if (
          localityFilter !== 'ALL' &&
          parentEv.location.trim().toLowerCase() !== localityFilter.trim().toLowerCase()
        ) {
          return false;
        }
        return inRange(recDate);
      };

      const sales = dataset.sales.filter((s) =>
        belongsToFilteredEvent(s.eventId, getRecordDate(evMap, s.salesDate, s.eventId, (s as any).createdAt))
      );
      const trials = dataset.trials.filter((t) =>
        belongsToFilteredEvent(t.eventId, getRecordDate(evMap, t.trialDate, t.eventId, t.createdAt))
      );
      const leads = dataset.leads.filter((l) =>
        belongsToFilteredEvent(l.eventId, getRecordDate(evMap, (l as any).leadDate, l.eventId, l.createdAt))
      );
      const feedback = dataset.feedback.filter((f) =>
        belongsToFilteredEvent(f.eventId, getRecordDate(evMap, f.feedbackDate, f.eventId, f.createdAt))
      );
      const coupons = dataset.coupons.filter((c) =>
        belongsToFilteredEvent(c.eventId, getRecordDate(evMap, c.issuedDate, c.eventId, c.createdAt))
      );
      const recharges = dataset.recharges.filter((r) =>
        belongsToFilteredEvent(r.eventId, getRecordDate(evMap, r.rechargeDate, r.eventId, r.createdAt))
      );
      const competitors = dataset.competitors.filter((c) =>
        belongsToFilteredEvent(c.eventId, getRecordDate(evMap, undefined, c.eventId, c.createdAt))
      );
      const travelTrips = dataset.travelTrips.filter(
        (t) =>
          t.status === 'COMPLETED' &&
          belongsToFilteredEvent(t.eventId, getRecordDate(evMap, t.tripDate, t.eventId, t.startedAtIso))
      );
      const attendance = dataset.attendance.filter((a) =>
        belongsToFilteredEvent(a.eventId, getRecordDate(evMap, a.attendanceDate, a.eventId, a.createdAt))
      );

      const sampleUnitCost = Number(dataset.budgetConfig?.sampleUnitCostInr ?? 25);

      const travelSpendInr = travelTrips.reduce((s, t) => s + Number(t.allowanceAmountInr || 0), 0);
      const totalSamples = filteredEvents.reduce((s, e) => s + Number(e.samplesDistributed || 0), 0);
      const sampleCostInr = totalSamples * sampleUnitCost;

      const totalFootfall = filteredEvents.reduce((s, e) => s + Number(e.actualFootfall || 0), 0);
      const totalAppInstalls = recharges.filter((r) => Boolean(r.appInstalled)).length;
      const totalPaidRecharges = recharges.filter(
        (r) => Boolean(r.recharged) || Number(r.rechargeAmount || 0) > 0
      ).length;
      const totalRechargeRevenue = recharges.reduce((s, r) => s + Number(r.rechargeAmount || 0), 0);
      const totalSalesRevenue = sales.reduce((s, r) => s + Number(r.totalRevenue || 0), 0);
      const totalCombinedRevenue = totalSalesRevenue + totalRechargeRevenue;

      const trialTastings = trials.reduce((s, t) => s + Number(t.trialsCount || 0), 0);
      const trialConversions = trials.reduce((s, t) => s + Number(t.convertedCount || 0), 0);
      const salesPurchasers = sales
        .filter((s) => s.recordType !== 'sampling')
        .reduce((sum, s) => sum + Number(s.purchasersCount || 0), 0);
      const convertedLeadsCount = leads.filter((l) => l.status === 'Converted').length;

      let allocatedEventBudgetSum = 0;
      let communityFeeSpendInr = 0;
      let porterSpendInr = 0;
      let miscSpendInr = 0;
      let eventSpendInr = 0;

      const eventConversionStats = new Map<
        string,
        {
          budgetInr: number;
          communityFeeInr: number;
          porterCostInr: number;
          miscInr: number;
          spendInr: number;
          travelInr: number;
          sampleCostInr: number;
          totalCostInr: number;
          leadsCount: number;
          installsCount: number;
          subscriptionsCount: number;
          conversions: number;
          revenueInr: number;
          tastings: number;
          posFb: number;
          negFb: number;
          hasSlips: boolean;
        }
      >();

      for (const ev of filteredEvents) {
        const evSales = sales.filter((s) => s.eventId === ev.id);
        const evTrials = trials.filter((t) => t.eventId === ev.id);
        const evLeads = leads.filter((l) => l.eventId === ev.id);
        const evRecharges = recharges.filter((r) => r.eventId === ev.id);
        const evTravel = travelTrips.filter((t) => t.eventId === ev.id);
        const evFb = feedback.filter((f) => f.eventId === ev.id);

        const evBudget = Number(ev.eventBudget || 0);
        const evCommunityFee = Number(ev.communityFeeInr || 0);
        const evPorterCost = Number(ev.porterCostInr || 0);
        const evMiscExplicit = Number(ev.miscExpenseInr || 0);
        const itemizedSum = evCommunityFee + evPorterCost + evMiscExplicit;
        const evRawExpense = Number(ev.eventExpenses || 0);
        const evUnallocatedLegacy = Math.max(0, evRawExpense - itemizedSum);
        const evMiscTotal = evMiscExplicit + evUnallocatedLegacy;
        const evExpense = Math.max(evRawExpense, itemizedSum);

        allocatedEventBudgetSum += evBudget;
        communityFeeSpendInr += evCommunityFee;
        porterSpendInr += evPorterCost;
        miscSpendInr += evMiscTotal;
        eventSpendInr += evExpense;

        const evTravelCost = evTravel.reduce((s, t) => s + Number(t.allowanceAmountInr || 0), 0);
        const evSampleCost = Number(ev.samplesDistributed || 0) * sampleUnitCost;
        const evTotalCost = evExpense + evTravelCost + evSampleCost;

        const evInstalls = evRecharges.filter((r) => Boolean(r.appInstalled)).length;
        const evSubs = evRecharges.filter(
          (r) => Boolean(r.recharged) || Number(r.rechargeAmount || 0) > 0
        ).length;
        const evTrialConv = evTrials.reduce((s, t) => s + Number(t.convertedCount || 0), 0);
        const evTrialTotal = evTrials.reduce((s, t) => s + Number(t.trialsCount || 0), 0);
        const evBuyers = evSales
          .filter((s) => s.recordType !== 'sampling')
          .reduce((s, r) => s + Number(r.purchasersCount || 0), 0);
        const evLeadConv = evLeads.filter((l) => l.status === 'Converted').length;

        const evConv = Math.max(evSubs + evLeadConv, evTrialConv > 0 ? evTrialConv : evBuyers);
        const evRev =
          evSales.reduce((s, r) => s + Number(r.totalRevenue || 0), 0) +
          evRecharges.reduce((s, r) => s + Number(r.rechargeAmount || 0), 0);

        const posFb = evFb.filter((f) => f.sentiment === 'Positive').length;
        const negFb = evFb.filter((f) => f.sentiment === 'Negative').length;
        const hasSlips = Boolean(ev.communitySlipUrl) || Boolean(ev.closingSlipUrls && ev.closingSlipUrls.length > 0);

        eventConversionStats.set(ev.id, {
          budgetInr: evBudget,
          communityFeeInr: evCommunityFee,
          porterCostInr: evPorterCost,
          miscInr: evMiscTotal,
          spendInr: evExpense,
          travelInr: evTravelCost,
          sampleCostInr: evSampleCost,
          totalCostInr: evTotalCost,
          leadsCount: evLeads.length + evInstalls,
          installsCount: evInstalls,
          subscriptionsCount: evSubs,
          conversions: evConv,
          revenueInr: evRev,
          tastings: Math.max(Number(ev.samplesDistributed || 0), evTrialTotal),
          posFb,
          negFb,
          hasSlips,
        });
      }

      const totalBtlSpendInr = eventSpendInr + travelSpendInr + sampleCostInr;

      const eventConversionsSum = Array.from(eventConversionStats.values()).reduce(
        (sum, x) => sum + x.conversions,
        0
      );
      const totalLeadsAndInstalls = leads.length + totalAppInstalls;
      const totalSubscriptions = Math.max(
        totalPaidRecharges + convertedLeadsCount,
        trialConversions > 0 ? trialConversions : salesPurchasers
      );
      const totalVerifiedConversions = Math.max(eventConversionsSum, totalSubscriptions);
      const tastingBase = Math.max(totalSamples, trialTastings);
      const samplingConversionDenominator = tastingBase > 0 ? tastingBase : totalFootfall;

      const trueCacInr =
        totalVerifiedConversions > 0 ? totalBtlSpendInr / totalVerifiedConversions : null;
      const costPerLeadInr =
        totalLeadsAndInstalls > 0 ? totalBtlSpendInr / totalLeadsAndInstalls : null;
      const samplingToSubPct =
        samplingConversionDenominator > 0
          ? (totalSubscriptions / samplingConversionDenominator) * 100
          : 0;

      const uniqueSocieties = new Set(
        filteredEvents.map((e) => String(e.venueName || e.location || '').trim().toLowerCase()).filter(Boolean)
      ).size;

      const directRoiPct =
        eventSpendInr > 0
          ? Number((((totalCombinedRevenue - eventSpendInr) / eventSpendInr) * 100).toFixed(1))
          : totalCombinedRevenue > 0
          ? 100
          : 0;
      const allInRoiPct =
        totalBtlSpendInr > 0
          ? Number((((totalCombinedRevenue - totalBtlSpendInr) / totalBtlSpendInr) * 100).toFixed(1))
          : totalCombinedRevenue > 0
          ? 100
          : 0;
      const budgetedEventsDirectSpendInr = filteredEvents
        .filter((e) => Number(e.eventBudget || 0) > 0)
        .reduce((sum, e) => sum + (eventConversionStats.get(e.id)?.spendInr || 0), 0);
      const settledEventsCount = filteredEvents.filter(
        (e) => e.status === 'COMPLETED' || Boolean(e.closedAtIso)
      ).length;
      const slipsAuditCount = Array.from(eventConversionStats.values()).filter((x) => x.hasSlips).length;

      return {
        filteredEvents,
        completedWindowCount,
        activeWindowCount,
        settledEventsCount,
        slipsAuditCount,
        eventConversionStats,
        sales,
        trials,
        leads,
        feedback,
        coupons,
        recharges,
        competitors,
        travelTrips,
        attendance,
        allocatedEventBudgetSum,
        budgetedEventsDirectSpendInr,
        communityFeeSpendInr,
        porterSpendInr,
        miscSpendInr,
        eventSpendInr,
        travelSpendInr,
        sampleCostInr,
        totalBtlSpendInr,
        totalFootfall,
        totalSamples,
        tastingBase,
        totalAppInstalls,
        totalLeadsAndInstalls,
        totalPaidRecharges,
        totalSubscriptions,
        totalVerifiedConversions,
        totalSalesRevenue,
        totalRechargeRevenue,
        totalCombinedRevenue,
        trueCacInr,
        costPerLeadInr,
        samplingToSubPct,
        directRoiPct,
        allInRoiPct,
        uniqueSocieties,
      };
    },
    [dataset, activityScope, categoryFilter, localityFilter]
  );

  const currentStats = useMemo(
    () => computeWindowStats(activeWindow.startDate, activeWindow.endDate),
    [computeWindowStats, activeWindow.startDate, activeWindow.endDate]
  );

  const prevStats = useMemo(
    () => computeWindowStats(activeWindow.prevStartDate, activeWindow.prevEndDate),
    [computeWindowStats, activeWindow.prevStartDate, activeWindow.prevEndDate]
  );

  // Daily / Weekly / Monthly Time-Series Performance Analytics
  const trendSeries = useMemo(() => {
    if (!currentStats) return [];
    const buckets = new Map<
      string,
      {
        key: string;
        label: string;
        events: number;
        footfall: number;
        samples: number;
        leads: number;
        conversions: number;
        spendInr: number;
        revenueInr: number;
      }
    >();

    const getBucketInfo = (isoDate: string) => {
      const clean = isoDate.slice(0, 10);
      if (trendGranularity === 'daily') {
        return { key: clean, label: clean.slice(5) };
      }
      if (trendGranularity === 'weekly') {
        const wk = getWeekBounds(clean);
        return { key: wk.startDate, label: `Wk ${wk.startDate.slice(5)}` };
      }
      const ym = clean.slice(0, 7);
      const dt = new Date(`${ym}-01T00:00:00Z`);
      const label = Number.isNaN(dt.getTime())
        ? ym
        : dt.toLocaleDateString('en-US', { month: 'short', year: '2-digit', timeZone: 'UTC' });
      return { key: ym, label };
    };

    for (const ev of currentStats.filteredEvents) {
      const dateStr = String(ev.eventDate || '').slice(0, 10);
      if (!dateStr) continue;
      const { key, label } = getBucketInfo(dateStr);
      const cur = buckets.get(key) || {
        key,
        label,
        events: 0,
        footfall: 0,
        samples: 0,
        leads: 0,
        conversions: 0,
        spendInr: 0,
        revenueInr: 0,
      };
      const st = currentStats.eventConversionStats.get(ev.id);
      cur.events += 1;
      cur.footfall += Number(ev.actualFootfall || 0);
      cur.samples += Number(ev.samplesDistributed || 0);
      if (st) {
        cur.leads += st.leadsCount;
        cur.conversions += st.conversions;
        cur.spendInr += st.totalCostInr;
        cur.revenueInr += st.revenueInr;
      }
      buckets.set(key, cur);
    }

    return Array.from(buckets.values())
      .sort((a, b) => a.key.localeCompare(b.key))
      .map((b) => ({
        ...b,
        spendInr: Math.round(b.spendInr),
        revenueInr: Math.round(b.revenueInr),
        cacInr: b.conversions > 0 ? Math.round(b.spendInr / b.conversions) : 0,
      }));
  }, [currentStats, trendGranularity]);

  // Chronological CAC sparkline across filtered events
  const cacSparkline = useMemo(() => {
    if (!currentStats) return [];
    const sorted = [...currentStats.filteredEvents].sort((a, b) =>
      String(a.eventDate || '').localeCompare(String(b.eventDate || ''))
    );
    const pts: number[] = [];
    for (const ev of sorted) {
      const st = currentStats.eventConversionStats.get(ev.id);
      if (st && st.conversions > 0) {
        pts.push(Math.round(st.totalCostInr / st.conversions));
      }
    }
    return pts.slice(-14);
  }, [currentStats]);

  // Cost & Revenue Mix Donut Data (itemized across Community Fee, Porter Logistics, Misc, Travel & Samples)
  const costCompositionData = useMemo(() => {
    if (!currentStats) return [];
    return [
      { name: 'Community Fees', value: Math.round(currentStats.communityFeeSpendInr), color: '#0D6E47' },
      { name: 'Porter Logistics', value: Math.round(currentStats.porterSpendInr), color: '#059669' },
      { name: 'Misc & Venue', value: Math.round(currentStats.miscSpendInr), color: '#65A30D' },
      { name: 'Travel Allowance', value: Math.round(currentStats.travelSpendInr), color: '#D97706' },
      { name: 'Sample Cost', value: Math.round(currentStats.sampleCostInr), color: '#2563EB' },
    ].filter((x) => x.value > 0);
  }, [currentStats]);

  const revenueMixData = useMemo(() => {
    if (!currentStats) return [];
    return [
      { name: 'Product Sales', value: Math.round(currentStats.totalSalesRevenue), color: '#0D6E47' },
      { name: 'App Recharges', value: Math.round(currentStats.totalRechargeRevenue), color: '#10B981' },
    ].filter((x) => x.value > 0);
  }, [currentStats]);

  // KPR Target vs Actual computation
  const kprRows = useMemo(() => {
    const targets = dataset?.kprTargets?.length
      ? dataset.kprTargets
      : DEFAULT_LEADERSHIP_KPR_SPECS.map((k) => ({ ...k }));

    if (!currentStats) return [];

    const scaleFactor =
      datePreset === 'This Week' ? 0.25 : datePreset === 'Last Quarter' ? 3 : 1;

    return targets.map((t) => {
      let actual = 0;
      const isInverse = t.metricKey === 'cost_per_lead';
      switch (t.metricKey) {
        case 'new_subscribers':
          actual = currentStats.totalVerifiedConversions;
          break;
        case 'events_executed':
          actual = currentStats.filteredEvents.length;
          break;
        case 'societies_covered':
          actual = currentStats.uniqueSocieties;
          break;
        case 'cost_per_lead':
          actual = currentStats.costPerLeadInr !== null ? Math.round(currentStats.costPerLeadInr) : 0;
          break;
        case 'sampling_conversion_pct':
          actual = Number(currentStats.samplingToSubPct.toFixed(1));
          break;
        case 'total_revenue_inr':
          actual = Math.round(currentStats.totalCombinedRevenue);
          break;
        case 'app_installs':
          actual = currentStats.totalAppInstalls;
          break;
        default:
          actual = currentStats.totalVerifiedConversions;
      }

      const periodTarget =
        isInverse || t.metricKey === 'sampling_conversion_pct'
          ? t.targetValue
          : Math.max(1, Math.round(t.targetValue * (t.period === 'Monthly' ? scaleFactor : 1)));

      let attainmentPct = 0;
      if (isInverse) {
        attainmentPct =
          actual > 0 && periodTarget > 0
            ? Math.min(130, Math.round((periodTarget / actual) * 100))
            : actual === 0
            ? 0
            : 100;
      } else {
        attainmentPct = periodTarget > 0 ? Math.round((actual / periodTarget) * 100) : 0;
      }

      const pacing: 'Green' | 'Amber' | 'Red' =
        attainmentPct >= 85 ? 'Green' : attainmentPct >= 60 ? 'Amber' : 'Red';
      const pacingLabel =
        pacing === 'Green' ? 'On Pace' : pacing === 'Amber' ? 'At Risk' : 'Behind';

      return {
        ...t,
        effectiveTarget: periodTarget,
        actual,
        isInverse,
        attainmentPct,
        pacing,
        pacingLabel,
      };
    });
  }, [dataset?.kprTargets, currentStats, datePreset]);

  const kprAttainmentScore = useMemo(() => {
    if (kprRows.length === 0) return 0;
    const totalWeight = kprRows.reduce((s, r) => s + Math.max(1, Number(r.weightPct || 0)), 0);
    if (totalWeight <= 0) return 0;
    const weighted = kprRows.reduce(
      (s, r) => s + Math.min(120, r.attainmentPct) * Math.max(1, Number(r.weightPct || 0)),
      0
    );
    return Math.round(weighted / totalWeight);
  }, [kprRows]);

  // Budget Utilization (Per-Event Scheduled Budgets + Global Period Cap)
  const allocatedPeriodBudgetInr = useMemo(() => {
    const base = Number(dataset?.budgetConfig?.allocatedBudgetInr || 250000);
    if (datePreset === 'This Week') return Math.round(base * 0.25);
    if (datePreset === 'Last Quarter') return Math.round(base * 3);
    if (datePreset === 'Custom') return Math.round((base / 30) * activeWindow.spanDays);
    return base;
  }, [dataset?.budgetConfig?.allocatedBudgetInr, datePreset, activeWindow.spanDays]);

  const scheduledBudgetSumInr = currentStats?.allocatedEventBudgetSum || 0;
  const scheduledBudgetSpendInr = currentStats?.budgetedEventsDirectSpendInr || 0;
  const scheduledBudgetUtilizationPct =
    scheduledBudgetSumInr > 0
      ? Math.round((scheduledBudgetSpendInr / scheduledBudgetSumInr) * 100)
      : null;

  const periodBudgetUtilizationPct =
    allocatedPeriodBudgetInr > 0 && currentStats
      ? Math.round((currentStats.totalBtlSpendInr / allocatedPeriodBudgetInr) * 100)
      : 0;
  const remainingPeriodBudgetInr = currentStats
    ? Math.round(allocatedPeriodBudgetInr - currentStats.totalBtlSpendInr)
    : allocatedPeriodBudgetInr;

  const primaryBudgetPct = periodBudgetUtilizationPct;

  const burnStatus: { label: 'On Track' | 'Watch' | 'Over Budget'; tone: 'green' | 'amber' | 'red' } =
    primaryBudgetPct > 100
      ? { label: 'Over Budget', tone: 'red' }
      : primaryBudgetPct >= 85
      ? { label: 'Watch', tone: 'amber' }
      : { label: 'On Track', tone: 'green' };

  // Channel ROI comparison data
  const channelData = useMemo(() => {
    if (!currentStats) return [];
    const buckets: Exclude<CategoryFilter, 'All'>[] = [
      'Gated Community',
      'Gym/Fitness',
      'Retail',
      'Corporate',
    ];
    return buckets.map((bucket) => {
      const evs = currentStats.filteredEvents.filter(
        (e) => mapEventCategoryBucket(e.category) === bucket
      );
      let spendInr = 0;
      let leadsCount = 0;
      let conversions = 0;
      let revenueInr = 0;
      let footfall = 0;
      for (const ev of evs) {
        const st = currentStats.eventConversionStats.get(ev.id);
        footfall += Number(ev.actualFootfall || 0);
        if (st) {
          spendInr += st.totalCostInr;
          leadsCount += st.leadsCount;
          conversions += st.conversions;
          revenueInr += st.revenueInr;
        }
      }
      return {
        channel: bucket,
        shortLabel:
          bucket === 'Gated Community'
            ? 'Gated Comm.'
            : bucket === 'Gym/Fitness'
            ? 'Gym / Fit'
            : bucket,
        events: evs.length,
        footfall,
        spendInr: Math.round(spendInr),
        leads: leadsCount,
        conversions,
        revenueInr: Math.round(revenueInr),
        cacInr: conversions > 0 ? Math.round(spendInr / conversions) : null,
        roiPct: spendInr > 0 ? Math.round(((revenueInr - spendInr) / spendInr) * 100) : 0,
      };
    });
  }, [currentStats]);

  // Funnel stages
  const funnelStages = useMemo(() => {
    if (!currentStats) return [];
    const footfall = currentStats.totalFootfall;
    const tastings = currentStats.tastingBase;
    const leads = currentStats.totalLeadsAndInstalls;
    const subscriptions = currentStats.totalSubscriptions;

    const top = Math.max(footfall, tastings, leads, subscriptions, 1);
    return [
      {
        label: '1. Footfall',
        fullLabel: 'Total Footfall',
        value: footfall,
        pctOfTop: Math.min(100, Math.round((footfall / top) * 100)),
        stepConvPct: 100,
        dropoffCount: 0,
        fill: '#0F3D22',
      },
      {
        label: '2. Samples',
        fullLabel: 'Product Tastings / Samples',
        value: tastings,
        pctOfTop: Math.min(100, Math.round((tastings / top) * 100)),
        stepConvPct: footfall > 0 ? Math.min(100, Math.round((tastings / footfall) * 100)) : 0,
        dropoffCount: Math.max(0, footfall - tastings),
        fill: '#0D6E47',
      },
      {
        label: '3. Leads/App',
        fullLabel: 'App Installs & Leads',
        value: leads,
        pctOfTop: Math.min(100, Math.round((leads / top) * 100)),
        stepConvPct: tastings > 0 ? Math.min(100, Math.round((leads / tastings) * 100)) : 0,
        dropoffCount: Math.max(0, tastings - leads),
        fill: '#10B981',
      },
      {
        label: '4. Paid Subs',
        fullLabel: 'Paid Subscriptions & Orders',
        value: subscriptions,
        pctOfTop: Math.min(100, Math.round((subscriptions / top) * 100)),
        stepConvPct: leads > 0 ? Math.min(100, Math.round((subscriptions / leads) * 100)) : 0,
        dropoffCount: Math.max(0, leads - subscriptions),
        fill: '#D97706',
      },
    ];
  }, [currentStats]);

  // Master Measurable Events Matrix
  const matrixRows = useMemo(() => {
    if (!currentStats) return [];
    const rawRows = currentStats.filteredEvents.map((ev) => {
      const st = currentStats.eventConversionStats.get(ev.id) || {
        budgetInr: Number(ev.eventBudget || 0),
        communityFeeInr: Number(ev.communityFeeInr || 0),
        porterCostInr: Number(ev.porterCostInr || 0),
        miscInr: Number(ev.miscExpenseInr || 0),
        spendInr: Number(ev.eventExpenses || 0),
        travelInr: 0,
        sampleCostInr: 0,
        totalCostInr: Number(ev.eventExpenses || 0),
        conversions: 0,
        revenueInr: 0,
        tastings: Number(ev.samplesDistributed || 0),
        posFb: 0,
        negFb: 0,
        hasSlips: false,
      };
      const totalCost = Math.round(st.totalCostInr);
      const conversions = st.conversions;
      const cpc = conversions > 0 ? Math.round(totalCost / conversions) : null;
      const netRoiPct =
        totalCost > 0 ? Math.round(((st.revenueInr - totalCost) / totalCost) * 100) : st.revenueInr > 0 ? 100 : 0;
      const convFactor = conversions * 12;
      const roiScore = Math.max(-100, Math.round(netRoiPct * 0.65 + convFactor * 0.35));

      return {
        id: ev.id,
        eventCode: ev.eventCode,
        eventName: ev.name,
        category: mapEventCategoryBucket(ev.category),
        date: String(ev.eventDate || '').slice(0, 10),
        locality: ev.location || 'Hyderabad',
        leadExecutive: ev.pocName || ev.teamLeaderName || 'Team Leader',
        status: ev.status,
        budgetInr: Math.round(st.budgetInr),
        communityFeeInr: Math.round(st.communityFeeInr),
        porterCostInr: Math.round(st.porterCostInr),
        miscInr: Math.round(st.miscInr),
        directSpendInr: Math.round(st.spendInr),
        travelInr: Math.round(st.travelInr),
        sampleCostInr: Math.round(st.sampleCostInr),
        totalCost,
        footfall: Number(ev.actualFootfall || 0),
        samples: Number(ev.samplesDistributed || 0),
        conversions,
        revenueInr: Math.round(st.revenueInr),
        netRoiPct,
        cpc,
        roiScore,
        posFb: st.posFb,
        negFb: st.negFb,
        hasSlips: st.hasSlips,
      };
    });

    const outlierById = new Map<string, 'top' | 'bottom'>();
    if (rawRows.length >= 3) {
      const sortedByScore = [...rawRows].sort((a, b) => b.roiScore - a.roiScore);
      const bucketCount = Math.max(1, Math.ceil(sortedByScore.length * 0.1));
      for (let i = 0; i < bucketCount; i++) {
        outlierById.set(sortedByScore[i].id, 'top');
      }
      for (let i = 0; i < bucketCount; i++) {
        const candidate = sortedByScore[sortedByScore.length - 1 - i];
        if (!outlierById.has(candidate.id)) {
          outlierById.set(candidate.id, 'bottom');
        }
      }
    }

    const needle = matrixSearch.trim().toLowerCase();
    const searched = needle
      ? rawRows.filter(
          (r) =>
            r.eventName.toLowerCase().includes(needle) ||
            r.eventCode.toLowerCase().includes(needle) ||
            r.locality.toLowerCase().includes(needle) ||
            r.leadExecutive.toLowerCase().includes(needle)
        )
      : rawRows;

    return searched
      .map((r) => ({ ...r, outlier: outlierById.get(r.id) || null }))
      .sort((a, b) => {
        const mult = matrixSortDir === 'asc' ? 1 : -1;
        if (matrixSortKey === 'date') return a.date.localeCompare(b.date) * mult;
        if (matrixSortKey === 'cpc') {
          const av = a.cpc ?? 9999999;
          const bv = b.cpc ?? 9999999;
          return (av - bv) * mult;
        }
        if (matrixSortKey === 'cost') return (a.totalCost - b.totalCost) * mult;
        return ((a[matrixSortKey] as number) - (b[matrixSortKey] as number)) * mult;
      });
  }, [currentStats, matrixSearch, matrixSortKey, matrixSortDir]);

  // Locality performance + Recce pipeline integration
  const localityRows = useMemo(() => {
    if (!currentStats || !dataset) return [];
    const map = new Map<
      string,
      {
        locality: string;
        events: number;
        footfall: number;
        conversions: number;
        spendInr: number;
        revenueInr: number;
        recceApproved: number;
        recceActivated: number;
        reccePending: number;
      }
    >();

    for (const ev of currentStats.filteredEvents) {
      const loc = (ev.location || 'Hyderabad').trim();
      const key = loc.toLowerCase();
      const cur = map.get(key) || {
        locality: loc,
        events: 0,
        footfall: 0,
        conversions: 0,
        spendInr: 0,
        revenueInr: 0,
        recceApproved: 0,
        recceActivated: 0,
        reccePending: 0,
      };
      const st = currentStats.eventConversionStats.get(ev.id);
      cur.events += 1;
      cur.footfall += Number(ev.actualFootfall || 0);
      if (st) {
        cur.conversions += st.conversions;
        cur.spendInr += st.totalCostInr;
        cur.revenueInr += st.revenueInr;
      }
      map.set(key, cur);
    }

    for (const rec of dataset.recces) {
      const loc = String(rec.area || rec.city || '').trim();
      if (!loc) continue;
      if (localityFilter !== 'ALL' && loc.toLowerCase() !== localityFilter.trim().toLowerCase()) continue;
      const key = loc.toLowerCase();
      const cur = map.get(key) || {
        locality: loc,
        events: 0,
        footfall: 0,
        conversions: 0,
        spendInr: 0,
        revenueInr: 0,
        recceApproved: 0,
        recceActivated: 0,
        reccePending: 0,
      };
      if (rec.convertedEventId) cur.recceActivated += 1;
      else if (rec.approvalStatus === 'APPROVED') cur.recceApproved += 1;
      else if (rec.approvalStatus === 'PENDING' || rec.approvalStatus === 'CHANGES_REQUESTED') cur.reccePending += 1;
      map.set(key, cur);
    }

    return Array.from(map.values())
      .map((r) => ({
        ...r,
        shortName: r.locality.length > 14 ? `${r.locality.slice(0, 12)}..` : r.locality,
        spendInr: Math.round(r.spendInr),
        revenueInr: Math.round(r.revenueInr),
        conversionDensityPct: r.footfall > 0 ? Number(((r.conversions / r.footfall) * 100).toFixed(1)) : 0,
        cacInr: r.conversions > 0 ? Math.round(r.spendInr / r.conversions) : null,
        cacChartVal: r.conversions > 0 ? Math.round(r.spendInr / r.conversions) : 0,
      }))
      .sort((a, b) => b.conversions - a.conversions || b.recceApproved - a.recceApproved);
  }, [currentStats, dataset, localityFilter]);

  // Team Capital Efficiency Summary
  const teamEfficiency = useMemo(() => {
    if (!currentStats || !dataset) {
      return {
        activeExecsCount: 0,
        conversionsPerExec: 0,
        travelToRevenuePct: 0,
        travelPerConversionInr: null as number | null,
        attendanceRatePct: 0,
        execLeaderboard: [] as {
          name: string;
          shortName: string;
          events: number;
          conversions: number;
          spendInr: number;
          cacInr: number | null;
        }[],
      };
    }

    const execMap = new Map<string, { name: string; events: number; conversions: number; spendInr: number }>();
    for (const ev of currentStats.filteredEvents) {
      const execName = (ev.pocName || ev.teamLeaderName || 'Team Leader').trim();
      const cur = execMap.get(execName.toLowerCase()) || {
        name: execName,
        events: 0,
        conversions: 0,
        spendInr: 0,
      };
      const st = currentStats.eventConversionStats.get(ev.id);
      cur.events += 1;
      if (st) {
        cur.conversions += st.conversions;
        cur.spendInr += st.totalCostInr;
      }
      execMap.set(execName.toLowerCase(), cur);
    }

    const fullTimersCount = Math.max(
      execMap.size,
      dataset.teamDirectory.filter((m) => m.memberTier === 'Full-Timer').length
    );
    const presentAttendance = currentStats.attendance.filter(
      (a) => a.status === 'Present' || a.status === 'Late'
    ).length;
    const attendanceRatePct =
      currentStats.attendance.length > 0
        ? Math.round((presentAttendance / currentStats.attendance.length) * 100)
        : 0;

    return {
      activeExecsCount: fullTimersCount,
      conversionsPerExec:
        fullTimersCount > 0 ? Number((currentStats.totalVerifiedConversions / fullTimersCount).toFixed(1)) : 0,
      travelToRevenuePct:
        currentStats.totalCombinedRevenue > 0
          ? Number(((currentStats.travelSpendInr / currentStats.totalCombinedRevenue) * 100).toFixed(1))
          : 0,
      travelPerConversionInr:
        currentStats.totalVerifiedConversions > 0
          ? Math.round(currentStats.travelSpendInr / currentStats.totalVerifiedConversions)
          : null,
      attendanceRatePct,
      execLeaderboard: Array.from(execMap.values())
        .map((x) => ({
          ...x,
          shortName: x.name.split(' ')[0] || x.name,
          spendInr: Math.round(x.spendInr),
          cacInr: x.conversions > 0 ? Math.round(x.spendInr / x.conversions) : null,
        }))
        .sort((a, b) => b.conversions - a.conversions)
        .slice(0, 6),
    };
  }, [currentStats, dataset]);

  const memberActivityRoster = useMemo<MemberActivityRecord[]>(() => {
    if (!currentStats || !dataset) return [];
    const evMap = new Map<string, BtlEvent>(currentStats.filteredEvents.map((e) => [e.id, e]));
    const allEventsMap = new Map<string, BtlEvent>(dataset.events.map((e) => [e.id, e]));
    const memberMap = new Map<
      string,
      { name: string; uid: string | null; memberTier: 'Full-Timer' | 'Intern'; region: string }
    >();

    const register = (
      rawName: string | undefined | null,
      opts?: { uid?: string | null; memberTier?: 'Full-Timer' | 'Intern'; region?: string; roleHint?: string }
    ) => {
      const clean = String(rawName || '').trim();
      if (!clean) return;
      const key = clean.toLowerCase();
      const existing = memberMap.get(key);
      const tier: 'Full-Timer' | 'Intern' =
        opts?.memberTier ||
        (String(opts?.roleHint || '').toLowerCase().includes('intern') ? 'Intern' : 'Full-Timer');
      if (!existing) {
        memberMap.set(key, {
          name: clean,
          uid: opts?.uid || null,
          memberTier: tier,
          region: opts?.region || 'Hyderabad',
        });
      } else {
        if (!existing.uid && opts?.uid) existing.uid = opts.uid;
        if (opts?.memberTier) existing.memberTier = opts.memberTier;
      }
    };

    for (const d of dataset.teamDirectory || []) {
      register(d.name, { uid: d.uid, memberTier: d.memberTier, region: d.region });
    }
    for (const ev of currentStats.filteredEvents) {
      if (ev.teamLeaderName) register(ev.teamLeaderName, { roleHint: 'POC' });
      if (ev.pocName) register(ev.pocName, { roleHint: 'POC' });
      if (Array.isArray(ev.assignedMemberNames)) {
        for (const nm of ev.assignedMemberNames) register(nm, { roleHint: 'Field' });
      }
    }
    for (const att of currentStats.attendance) {
      register(att.memberName, { roleHint: att.roleInEvent });
    }

    const uidToName = new Map<string, string>();
    for (const d of dataset.teamDirectory || []) {
      if (d.uid && d.name) uidToName.set(d.uid, d.name.trim().toLowerCase());
    }

    const records: MemberActivityRecord[] = [];
    for (const [key, prof] of memberMap.entries()) {
      const evIds = new Set<string>();
      for (const ev of currentStats.filteredEvents) {
        const isLead =
          String(ev.teamLeaderName || '').trim().toLowerCase() === key ||
          String(ev.pocName || '').trim().toLowerCase() === key;
        const isAssigned =
          Array.isArray(ev.assignedMemberNames) &&
          ev.assignedMemberNames.some((n) => String(n || '').trim().toLowerCase() === key);
        if (isLead || isAssigned) evIds.add(ev.id);
      }

      let attendanceDaysPresent = 0;
      let attendanceDaysLate = 0;
      for (const att of currentStats.attendance) {
        if (att.memberName.trim().toLowerCase() !== key) continue;
        evIds.add(att.eventId);
        if (att.status === 'Present') attendanceDaysPresent += 1;
        if (att.status === 'Late') {
          attendanceDaysPresent += 1;
          attendanceDaysLate += 1;
        }
      }

      const belongs = (item: any, explicitName?: string | null): boolean => {
        const uid = item.recordedBy || item.createdBy || item.actorUid;
        if (prof.uid && uid && uid === prof.uid) return true;
        if (uid && uidToName.get(uid) === key) return true;
        const exp = String(explicitName || '').trim().toLowerCase();
        if (exp) return exp === key;
        const recByName = String(item.recordedByName || '').trim().toLowerCase();
        if (recByName) return recByName === key;
        return false;
      };

      const mSales = currentStats.sales.filter((s: any) => {
        if (belongs(s)) return true;
        const ev = evMap.get(s.eventId) || allEventsMap.get(s.eventId);
        return String(ev?.pocName || ev?.teamLeaderName || '').trim().toLowerCase() === key;
      });
      const mFeedback = currentStats.feedback.filter((f) => belongs(f, f.assignedMemberName));
      const mLeads = currentStats.leads.filter((l: any) => belongs(l));
      const mCoupons = currentStats.coupons.filter((c) => belongs(c, c.recordedByName));
      const mRecharges = currentStats.recharges.filter((r) => belongs(r, r.recordedByName));
      const mMedia = (dataset.media || []).filter(
        (m: any) => (evMap.has(m.eventId) || allEventsMap.has(m.eventId)) && belongs(m, m.uploadedByName)
      );

      for (const rec of [...mSales, ...mFeedback, ...mLeads, ...mCoupons, ...mRecharges, ...mMedia]) {
        if (rec.eventId && (evMap.has(rec.eventId) || allEventsMap.has(rec.eventId))) evIds.add(rec.eventId);
      }

      const participatedEvents = Array.from(evIds)
        .map((id) => evMap.get(id) || allEventsMap.get(id))
        .filter((ev): ev is BtlEvent => Boolean(ev))
        .sort((a, b) => String(b.eventDate || '').localeCompare(String(a.eventDate || '')))
        .map((ev) => ({
          id: ev.id,
          eventCode: ev.eventCode,
          name: ev.name,
          eventDate: ev.eventDate,
          status: ev.status,
          location: ev.location,
        }));

      const salesRevenue = mSales.reduce((s, x) => s + Number(x.totalRevenue || 0), 0);
      const unitsSold = mSales
        .filter((x) => x.recordType !== 'sampling')
        .reduce((s, x) => s + Number(x.unitsSold || 0), 0);
      const feedbackCount = mFeedback.length;
      const positiveFeedback = mFeedback.filter((f) => f.sentiment === 'Positive').length;
      const negativeFeedback = mFeedback.filter((f) => f.sentiment === 'Negative').length;
      const neutralFeedback = Math.max(0, feedbackCount - positiveFeedback - negativeFeedback);
      const rechargesCount = mRecharges.filter(
        (r) => Boolean(r.recharged) || Number(r.rechargeAmount || 0) > 0
      ).length;
      const appInstallsCount = mRecharges.filter((r) => Boolean(r.appInstalled)).length;
      const rechargeAmount = mRecharges.reduce((s, r) => s + Number(r.rechargeAmount || 0), 0);
      const couponsCount = mCoupons.reduce((s, c) => s + Number(c.couponsCount || 0), 0);

      records.push({
        name: prof.name,
        uid: prof.uid,
        memberTier: prof.memberTier,
        region: prof.region,
        scopeLabel: activeWindow.label,
        eventsParticipated: participatedEvents.length,
        attendanceDaysPresent,
        attendanceDaysLate,
        rechargesCount,
        appInstallsCount,
        rechargeAmount,
        leadsCount: mLeads.length,
        feedbackCount,
        positiveFeedback,
        negativeFeedback,
        neutralFeedback,
        salesRevenue,
        unitsSold,
        couponsCount,
        mediaCount: mMedia.length,
        participatedEvents,
        recentRecharges: mRecharges.map((r) => {
          const ev = evMap.get(r.eventId) || allEventsMap.get(r.eventId);
          return {
            id: r.id,
            eventCode: ev?.eventCode,
            eventName: ev?.name,
            customerName: r.customerName || 'App Subscriber',
            mobileMasked: r.mobileMasked || '',
            rechargeAmount: Number(r.rechargeAmount || 0),
            appInstalled: Boolean(r.appInstalled),
            recharged: Boolean(r.recharged),
            date: String(r.rechargeDate || r.createdAt || '').slice(0, 10),
          };
        }),
        recentLeads: mLeads.map((l: any) => {
          const ev = evMap.get(l.eventId) || allEventsMap.get(l.eventId);
          return {
            id: l.id,
            eventCode: ev?.eventCode,
            eventName: ev?.name,
            leadName: l.leadName || 'Walk-in Visitor',
            leadType: l.leadType || 'Consumer Subscription',
            mobileMasked: l.mobileMasked || '',
            interestedProducts: l.interestedProducts || '',
            status: l.status || 'New',
            date: String(l.leadDate || l.createdAt || '').slice(0, 10),
          };
        }),
        recentFeedbacks: mFeedback.map((f) => {
          const ev = evMap.get(f.eventId) || allEventsMap.get(f.eventId);
          return {
            id: f.id,
            eventCode: ev?.eventCode,
            eventName: ev?.name,
            feedbackCode: f.feedbackCode,
            customerName: f.customerName || 'Walk-in Customer',
            sentiment: f.sentiment || 'Positive',
            product: f.product || '',
            feedbackText: f.feedbackText || '',
            date: String(f.feedbackDate || f.createdAt || '').slice(0, 10),
          };
        }),
      });
    }

    return records.sort(
      (a, b) =>
        b.eventsParticipated - a.eventsParticipated ||
        b.rechargesCount + b.leadsCount + b.feedbackCount - (a.rechargesCount + a.leadsCount + a.feedbackCount) ||
        a.name.localeCompare(b.name)
    );
  }, [currentStats, dataset, activeWindow.label]);

  // Digital Ground Intelligence datasets (Customer, Product, Competitor)
  const fourPillarPulse = useMemo(() => {
    if (!currentStats) return null;
    const posFb = currentStats.feedback.filter((f) => f.sentiment === 'Positive').length;
    const neuFb = currentStats.feedback.filter((f) => f.sentiment === 'Neutral').length;
    const negFb = currentStats.feedback.filter((f) => f.sentiment === 'Negative').length;
    const openComplaints = currentStats.feedback.filter(
      (f) =>
        (f.sentiment === 'Negative' || f.severity === 'High' || f.severity === 'Critical') &&
        f.resolutionStatus !== 'Resolved' &&
        f.resolutionStatus !== 'Closed'
    );

    const sentimentChartData = [
      { name: 'Positive', value: posFb, color: '#0D6E47' },
      { name: 'Neutral', value: neuFb, color: '#D97706' },
      { name: 'Negative', value: negFb, color: '#DC2626' },
    ].filter((s) => s.value > 0);

    const catMap = new Map<string, { category: string; positive: number; issues: number }>();
    for (const f of currentStats.feedback) {
      const cat = String(f.category || 'Product').trim();
      const cur = catMap.get(cat) || { category: cat, positive: 0, issues: 0 };
      if (f.sentiment === 'Positive') cur.positive += 1;
      else cur.issues += 1;
      catMap.set(cat, cur);
    }
    const feedbackCategoryData = Array.from(catMap.values())
      .sort((a, b) => b.positive + b.issues - (a.positive + a.issues))
      .slice(0, 6);

    const productMap = new Map<
      string,
      { name: string; shortName: string; revenue: number; units: number; complaints: number }
    >();
    for (const s of currentStats.sales) {
      if (s.recordType === 'sampling') continue;
      const cur = productMap.get(s.productName) || {
        name: s.productName,
        shortName: s.productName.length > 16 ? `${s.productName.slice(0, 14)}..` : s.productName,
        revenue: 0,
        units: 0,
        complaints: 0,
      };
      cur.revenue += Number(s.totalRevenue || 0);
      cur.units += Number(s.unitsSold || 0);
      productMap.set(s.productName, cur);
    }
    for (const f of currentStats.feedback) {
      if (f.sentiment === 'Negative') {
        const cur = productMap.get(f.product) || {
          name: f.product,
          shortName: f.product.length > 16 ? `${f.product.slice(0, 14)}..` : f.product,
          revenue: 0,
          units: 0,
          complaints: 0,
        };
        cur.complaints += 1;
        productMap.set(f.product, cur);
      }
    }

    const compBrandCounts = new Map<string, { brand: string; mentions: number; sampleNote: string }>();
    for (const c of currentStats.competitors) {
      const cur = compBrandCounts.get(c.competitorBrand) || {
        brand: c.competitorBrand,
        mentions: 0,
        sampleNote: String(c.consumerOpinion || c.promotionalOffers || '').trim(),
      };
      cur.mentions += 1;
      compBrandCounts.set(c.competitorBrand, cur);
    }

    return {
      posFb,
      neuFb,
      negFb,
      totalFb: currentStats.feedback.length,
      sentimentChartData,
      feedbackCategoryData,
      openComplaints: openComplaints.slice(0, 5),
      topProducts: Array.from(productMap.values())
        .sort((a, b) => b.revenue - a.revenue)
        .slice(0, 6)
        .map((p) => ({ ...p, revenue: Math.round(p.revenue) })),
      competitors: Array.from(compBrandCounts.values())
        .sort((a, b) => b.mentions - a.mentions)
        .slice(0, 6),
    };
  }, [currentStats]);

  // Consolidated cross-event market intelligence learnings (answers Founder Pitch core question across N events)
  const consolidatedLearnings = useMemo(() => {
    if (!currentStats || !fourPillarPulse) return null;
    const negRows = currentStats.feedback.filter((f) => f.sentiment === 'Negative');
    const objByProd = new Map<string, { product: string; count: number; quote: string }>();
    for (const f of negRows) {
      const prod = String(f.product || 'General').trim();
      const cur = objByProd.get(prod) || { product: prod, count: 0, quote: f.feedbackText };
      cur.count += 1;
      objByProd.set(prod, cur);
    }
    const topObjection = Array.from(objByProd.values()).sort((a, b) => b.count - a.count)[0] || null;
    const topSku = fourPillarPulse.topProducts[0] || null;
    const topComp = fourPillarPulse.competitors[0] || null;
    const settledEventsCount = currentStats.filteredEvents.filter(
      (e) => e.status === 'COMPLETED' || Boolean(e.closedAtIso)
    ).length;

    return {
      eventsCount: currentStats.filteredEvents.length,
      settledEventsCount,
      posFb: fourPillarPulse.posFb,
      negFb: fourPillarPulse.negFb,
      topObjection,
      topSku,
      topComp,
    };
  }, [currentStats, fourPillarPulse]);

  // Read-only Executive Event Intelligence summary for modal inspection
  const selectedEventInsight = useMemo(() => {
    if (!selectedEventInsightId || !currentStats) return null;
    const ev = currentStats.filteredEvents.find((e) => e.id === selectedEventInsightId);
    if (!ev) return null;
    const st = currentStats.eventConversionStats.get(ev.id) || {
      budgetInr: Number(ev.eventBudget || 0),
      communityFeeInr: Number(ev.communityFeeInr || 0),
      porterCostInr: Number(ev.porterCostInr || 0),
      miscInr: Number(ev.miscExpenseInr || 0),
      spendInr: Number(ev.eventExpenses || 0),
      travelInr: 0,
      sampleCostInr: 0,
      totalCostInr: Number(ev.eventExpenses || 0),
      leadsCount: 0,
      installsCount: 0,
      subscriptionsCount: 0,
      conversions: 0,
      revenueInr: 0,
      tastings: Number(ev.samplesDistributed || 0),
      posFb: 0,
      negFb: 0,
      hasSlips: false,
    };
    const evFeedback = currentStats.feedback.filter((f) => f.eventId === ev.id);
    const evCompetitors = currentStats.competitors.filter((c) => c.eventId === ev.id);
    const evSales = currentStats.sales.filter((s) => s.eventId === ev.id);
    const skuMap = new Map<string, { name: string; revenue: number; units: number }>();
    for (const s of evSales) {
      const cur = skuMap.get(s.productName) || { name: s.productName, revenue: 0, units: 0 };
      cur.revenue += Number(s.totalRevenue || 0);
      cur.units += Number(s.unitsSold || 0);
      skuMap.set(s.productName, cur);
    }
    const totalCost = Math.round(st.totalCostInr);
    const rev = Math.round(st.revenueInr);
    const netRoiPct = totalCost > 0 ? Math.round(((rev - totalCost) / totalCost) * 100) : rev > 0 ? 100 : 0;
    const cacInr = st.conversions > 0 ? Math.round(totalCost / st.conversions) : null;
    const budgetVarianceInr = st.budgetInr > 0 ? Math.round(st.budgetInr - st.spendInr) : null;

    return {
      event: ev,
      category: mapEventCategoryBucket(ev.category),
      stats: st,
      totalCost,
      revenue: rev,
      netRoiPct,
      cacInr,
      budgetVarianceInr,
      posFeedback: evFeedback.filter((f) => f.sentiment === 'Positive').length,
      negFeedback: evFeedback.filter((f) => f.sentiment === 'Negative').length,
      feedbackHighlights: evFeedback.slice(0, 6),
      competitors: evCompetitors.slice(0, 4),
      topSkus: Array.from(skuMap.values()).sort((a, b) => b.revenue - a.revenue).slice(0, 5),
    };
  }, [selectedEventInsightId, currentStats]);

  // Trigger AI Founder Brief
  const handleGenerateBrief = async () => {
    if (!currentStats) return;
    setAiBriefLoading(true);
    setAiBriefError(null);
    try {
      const sortedTop = [...matrixRows].sort((a, b) => b.roiScore - a.roiScore).slice(0, 3);
      const sortedBottom = [...matrixRows].sort((a, b) => a.roiScore - b.roiScore).slice(0, 3);
      const payload = {
        timeframeLabel: activeWindow.label,
        activityScope,
        categoryFilter,
        localityFilter,
        kpis: {
          eventsCount: currentStats.filteredEvents.length,
          completedEventsCount: currentStats.completedWindowCount,
          totalFootfall: currentStats.totalFootfall,
          totalSamples: currentStats.totalSamples,
          totalLeads: currentStats.totalLeadsAndInstalls,
          totalConversions: currentStats.totalVerifiedConversions,
          totalRevenueInr: Math.round(currentStats.totalCombinedRevenue),
          allocatedEventBudgetSumInr: Math.round(currentStats.allocatedEventBudgetSum),
          scheduledBudgetUtilizationPct,
          communityFeeSpendInr: Math.round(currentStats.communityFeeSpendInr),
          porterSpendInr: Math.round(currentStats.porterSpendInr),
          miscSpendInr: Math.round(currentStats.miscSpendInr),
          totalSpendInr: Math.round(currentStats.totalBtlSpendInr),
          travelSpendInr: Math.round(currentStats.travelSpendInr),
          sampleCostInr: Math.round(currentStats.sampleCostInr),
          trueCacInr: currentStats.trueCacInr !== null ? Math.round(currentStats.trueCacInr) : null,
          allInRoiPct: currentStats.allInRoiPct,
          directRoiPct: currentStats.directRoiPct,
          samplingConversionPct: Number(currentStats.samplingToSubPct.toFixed(1)),
          kprAttainmentPct: kprAttainmentScore,
        },
        channels: channelData,
        topLocalities: localityRows.slice(0, 6),
        topEvents: sortedTop.map((e) => ({
          name: e.eventName,
          locality: e.locality,
          spendInr: e.totalCost,
          communityFeeInr: e.communityFeeInr,
          porterCostInr: e.porterCostInr,
          conversions: e.conversions,
          roiScore: e.roiScore,
        })),
        bottomEvents: sortedBottom.map((e) => ({
          name: e.eventName,
          locality: e.locality,
          spendInr: e.totalCost,
          conversions: e.conversions,
          cpcInr: e.cpc,
        })),
        feedbackHighlights: {
          total: currentStats.feedback.length,
          positive: fourPillarPulse?.posFb || 0,
          negative: fourPillarPulse?.negFb || 0,
          topProducts: (fourPillarPulse?.topProducts || []).map(
            (p) => `${p.name} (₹${Math.round(p.revenue).toLocaleString('en-IN')}, ${p.complaints} issues)`
          ),
          topComplaints: (fourPillarPulse?.openComplaints || []).map(
            (c) => `${c.product}: ${c.feedbackText.slice(0, 90)}`
          ),
          topCompetitors: (fourPillarPulse?.competitors || []).map(
            (c) => `${c.brand} (${c.mentions} mentions${c.sampleNote ? `: ${c.sampleNote.slice(0, 60)}` : ''})`
          ),
        },
      };
      const res = await apiFetch<FounderBriefResponse>('/api/ai/founder-brief', {
        method: 'POST',
        body: JSON.stringify({ payload }),
      });
      setAiBrief(res);
    } catch (err: any) {
      setAiBriefError(err?.message || 'Unable to generate Founder Weekly Briefing right now.');
    } finally {
      setAiBriefLoading(false);
    }
  };

  // KPR handlers
  const handleStartEditKpr = (row: (typeof kprRows)[number]) => {
    setEditingKprId(row.id);
    setKprDraft({
      id: row.id,
      objective: row.objective,
      metricKey: row.metricKey,
      ownerName: row.ownerName,
      period: row.period,
      targetValue: row.targetValue,
      weightPct: row.weightPct,
      unit: row.unit,
      recommendedAction: row.recommendedAction,
    });
  };

  const handleSaveKpr = async () => {
    if (!kprDraft) return;
    setSavingKpr(true);
    setError(null);
    try {
      const saved = await upsertLeadershipKprTargetFs(currentUser, kprDraft);
      setDataset((prev) => {
        if (!prev) return prev;
        const exists = prev.kprTargets.some((k) => k.id === saved.id);
        return {
          ...prev,
          kprTargets: exists
            ? prev.kprTargets.map((k) => (k.id === saved.id ? saved : k))
            : [...prev.kprTargets, saved],
        };
      });
      setEditingKprId(null);
      setKprDraft(null);
      setNotice(`Saved KPR target for "${saved.objective}".`);
    } catch (err: any) {
      setError(err?.message || 'Failed to save KPR target.');
    } finally {
      setSavingKpr(false);
    }
  };

  const handleAddCustomKpr = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newKprDraft.objective.trim()) return;
    setSavingKpr(true);
    setError(null);
    try {
      const customId = `kpr_${Date.now()}`;
      const saved = await upsertLeadershipKprTargetFs(currentUser, {
        id: customId,
        ...newKprDraft,
      });
      setDataset((prev) =>
        prev
          ? {
              ...prev,
              kprTargets: [...prev.kprTargets, saved],
            }
          : prev
      );
      setShowAddKprForm(false);
      setNewKprDraft({
        objective: '',
        metricKey: 'new_subscribers',
        ownerName: 'BTL Growth Team',
        period: 'Monthly',
        targetValue: 100,
        weightPct: 10,
        unit: 'subscribers',
        recommendedAction: '',
      });
      setNotice(`Added KPR "${saved.objective}" to Firestore.`);
    } catch (err: any) {
      setError(err?.message || 'Failed to add custom KPR.');
    } finally {
      setSavingKpr(false);
    }
  };

  const handleSaveBudget = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingBudget(true);
    setError(null);
    try {
      const saved = await saveLeadershipBudgetConfigFs(currentUser, budgetDraft);
      setDataset((prev) => (prev ? { ...prev, budgetConfig: saved } : prev));
      setShowBudgetEditor(false);
      setNotice('Updated Leadership BTL Budget & Sample Cost settings.');
    } catch (err: any) {
      setError(err?.message || 'Failed to save budget settings.');
    } finally {
      setSavingBudget(false);
    }
  };

  const handleLoadDemoDataset = async () => {
    setDemoBusy(true);
    setError(null);
    try {
      await seedDemoDatasetFs(currentUser, { forceReplace: Boolean(hasDemoData) });
      await seedDemoRecceDataFs(currentUser, { forceReplace: Boolean(hasDemoData) }).catch(() => 0);
      await loadData();
      onDemoChanged?.();
      setNotice('1-Month BTL & Recce sample dataset refreshed.');
    } catch (err: any) {
      setError(err?.message || 'Failed to seed sample dataset.');
    } finally {
      setDemoBusy(false);
    }
  };

  const toggleMatrixSort = (key: MatrixSortKey) => {
    if (matrixSortKey === key) {
      setMatrixSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
    } else {
      setMatrixSortKey(key);
      setMatrixSortDir(key === 'cpc' ? 'asc' : 'desc');
    }
  };

  const buildExportSheets = () => {
    const eventsSheet = matrixRows.map((r) => ({
      'Event Name': r.eventName,
      'Event Code': r.eventCode,
      Date: r.date,
      Category: r.category,
      Locality: r.locality,
      'Lead Executive': r.leadExecutive,
      Status: r.status,
      'Allocated Budget (INR)': r.budgetInr,
      'Community Fee (INR)': r.communityFeeInr,
      'Porter Cost (INR)': r.porterCostInr,
      'Misc & Venue Cost (INR)': r.miscInr,
      'Travel Allowance (INR)': r.travelInr,
      'Sample Units Cost (INR)': r.sampleCostInr,
      'Total Cost (INR)': r.totalCost,
      Footfall: r.footfall,
      Samples: r.samples,
      Conversions: r.conversions,
      'Revenue (INR)': r.revenueInr,
      'Net ROI %': r.netRoiPct,
      'Cost Per Conversion (INR)': r.cpc ?? 'N/A',
      'ROI Score': r.roiScore,
      'Positive Reviews': r.posFb,
      'Negative Reviews': r.negFb,
      Tier: r.outlier === 'top' ? 'Top 10%' : r.outlier === 'bottom' ? 'Bottom 10%' : 'Standard',
    }));

    const kprSheet = kprRows.map((k) => ({
      'KPR Objective': k.objective,
      Owner: k.ownerName,
      Period: k.period,
      Target: k.effectiveTarget,
      Actual: k.actual,
      Unit: k.unit,
      'Attainment %': k.attainmentPct,
      Status: k.pacingLabel,
      'Recommended Action': k.recommendedAction,
    }));

    const channelsSheet = channelData.map((c) => ({
      Channel: c.channel,
      Events: c.events,
      'Spend (INR)': c.spendInr,
      Leads: c.leads,
      Conversions: c.conversions,
      'Revenue (INR)': c.revenueInr,
      'True CAC (INR)': c.cacInr ?? 'N/A',
      'ROI %': c.roiPct,
    }));

    const localitySheet = localityRows.map((l) => ({
      Locality: l.locality,
      Events: l.events,
      Footfall: l.footfall,
      Conversions: l.conversions,
      'Conversion Density %': l.conversionDensityPct,
      'Spend (INR)': l.spendInr,
      'CAC (INR)': l.cacInr ?? 'N/A',
      'Recces Approved': l.recceApproved,
      'Recces Activated': l.recceActivated,
      'Recces Pending': l.reccePending,
    }));

    return { eventsSheet, kprSheet, channelsSheet, localitySheet };
  };

  const handleExport = async (format: 'csv' | 'excel' | 'pdf' | 'sheets') => {
    const { eventsSheet, kprSheet, channelsSheet, localitySheet } = buildExportSheets();
    if (eventsSheet.length === 0 && kprSheet.length === 0) {
      setError('No records match the current filters to export.');
      return;
    }
    const primaryRows = eventsSheet.length > 0 ? eventsSheet : kprSheet;
    const stamp = todayIso;
    setExportBusy(format);
    setError(null);
    try {
      if (format === 'csv') {
        exportRowsToCsv(`SidsFarm_Leadership_Events_${stamp}`, primaryRows);
      } else if (format === 'excel') {
        await exportRowsToExcel(
          `SidsFarm_Leadership_Pack_${stamp}`,
          'Events ROI Matrix',
          primaryRows,
          {
            'KPR Tracker': kprSheet,
            'Channel ROI': channelsSheet,
            'Locality Breakdown': localitySheet,
          },
          {
            title: 'Sid’s Farm BTL Leadership Analytics Report',
            scope: activeWindow.label,
            filters: { Category: categoryFilter, Locality: localityFilter },
          }
        );
      } else if (format === 'pdf') {
        exportRowsToPdf(
          `SidsFarm_Leadership_Summary_${stamp}`,
          'Leadership BTL Analytics Pack',
          primaryRows,
          {
            scope: `${activeWindow.label} · ${categoryFilter} · ${localityFilter}`,
          }
        );
      } else {
        const res = await exportReportToGoogleSheetsWithCharts(
          `Leadership Analytics (${datePreset})`,
          primaryRows,
          {
            'KPR Tracker': kprSheet,
            'Channel ROI': channelsSheet,
            'Locality Breakdown': localitySheet,
          },
          { filters: { Window: activeWindow.label, Category: categoryFilter, Locality: localityFilter } }
        );
        setSheetResultUrl(res.spreadsheetUrl);
        setNotice(`Google Sheet created with live charts: ${res.title}`);
      }
    } catch (err: any) {
      setError(err?.message || 'Export failed.');
    } finally {
      setExportBusy(null);
    }
  };

  // Period-over-period deltas
  const cacDelta = useMemo(() => {
    if (!currentStats?.trueCacInr || !prevStats?.trueCacInr) return null;
    const pct = ((currentStats.trueCacInr - prevStats.trueCacInr) / prevStats.trueCacInr) * 100;
    return Number(pct.toFixed(1));
  }, [currentStats?.trueCacInr, prevStats?.trueCacInr]);

  const samplingConvDelta = useMemo(() => {
    if (!currentStats || !prevStats || prevStats.samplingToSubPct <= 0) return null;
    const diff = currentStats.samplingToSubPct - prevStats.samplingToSubPct;
    return Number(diff.toFixed(1));
  }, [currentStats, prevStats]);

  const roiDelta = useMemo(() => {
    if (!currentStats || !prevStats || prevStats.filteredEvents.length === 0) return null;
    const diff = currentStats.allInRoiPct - prevStats.allInRoiPct;
    return Number(diff.toFixed(1));
  }, [currentStats, prevStats]);

  // Operational Field Metric deltas (Installations, Recharges, Leads, Footfall)
  const installsDelta = useMemo(() => {
    if (!currentStats || !prevStats || prevStats.totalAppInstalls <= 0) return null;
    const diff = ((currentStats.totalAppInstalls - prevStats.totalAppInstalls) / prevStats.totalAppInstalls) * 100;
    return Number(diff.toFixed(1));
  }, [currentStats, prevStats]);

  const rechargesDelta = useMemo(() => {
    if (!currentStats || !prevStats || prevStats.totalPaidRecharges <= 0) return null;
    const diff = ((currentStats.totalPaidRecharges - prevStats.totalPaidRecharges) / prevStats.totalPaidRecharges) * 100;
    return Number(diff.toFixed(1));
  }, [currentStats, prevStats]);

  const leadsDelta = useMemo(() => {
    if (!currentStats || !prevStats || prevStats.leads.length <= 0) return null;
    const diff = ((currentStats.leads.length - prevStats.leads.length) / prevStats.leads.length) * 100;
    return Number(diff.toFixed(1));
  }, [currentStats, prevStats]);

  const footfallDelta = useMemo(() => {
    if (!currentStats || !prevStats || prevStats.totalFootfall <= 0) return null;
    const diff = ((currentStats.totalFootfall - prevStats.totalFootfall) / prevStats.totalFootfall) * 100;
    return Number(diff.toFixed(1));
  }, [currentStats, prevStats]);

  const avgRechargeTicketInr =
    currentStats && currentStats.totalPaidRecharges > 0
      ? Math.round(currentStats.totalRechargeRevenue / currentStats.totalPaidRecharges)
      : 0;

  const installToRechargeConvPct =
    currentStats && currentStats.totalAppInstalls > 0
      ? Math.round((currentStats.totalPaidRecharges / currentStats.totalAppInstalls) * 100)
      : 0;

  const footfallToSamplingPct =
    currentStats && currentStats.totalFootfall > 0
      ? Math.round((currentStats.totalSamples / currentStats.totalFootfall) * 100)
      : 0;

  const avgFootfallPerEvent =
    currentStats && currentStats.filteredEvents.length > 0
      ? Math.round(currentStats.totalFootfall / currentStats.filteredEvents.length)
      : 0;

  const operationalSparklines = useMemo(() => {
    if (!currentStats) return { installs: [], recharges: [], leads: [], footfall: [] };
    const sorted = [...currentStats.filteredEvents].sort((a, b) =>
      String(a.eventDate || '').localeCompare(String(b.eventDate || ''))
    );
    const installs: number[] = [];
    const recharges: number[] = [];
    const leads: number[] = [];
    const footfall: number[] = [];
    for (const ev of sorted) {
      const st = currentStats.eventConversionStats.get(ev.id);
      installs.push(st?.installsCount || 0);
      recharges.push(st?.subscriptionsCount || 0);
      leads.push(st?.leadsCount || 0);
      footfall.push(Number(ev.actualFootfall || 0));
    }
    return {
      installs: installs.slice(-14),
      recharges: recharges.slice(-14),
      leads: leads.slice(-14),
      footfall: footfall.slice(-14),
    };
  }, [currentStats]);

  // Target Leaderboard Rows with exact targets, actuals, and clearance statuses
  const targetLeaderboardRows = useMemo(() => {
    if (!memberActivityRoster || !dataset) return [];

    const effectiveCadence =
      leaderboardCadence === 'active'
        ? dataset.teamTargets?.activeCadence || 'Weekly'
        : leaderboardCadence;

    const rows = memberActivityRoster.map((m) => {
      const targetProgress = computeMemberTargetProgress(
        {
          eventsParticipated: m.eventsParticipated,
          leadsCount: m.leadsCount,
          rechargesCount: m.rechargesCount,
          couponsCount: m.couponsCount,
          salesRevenueInr: m.salesRevenue,
          feedbackCount: m.feedbackCount,
        },
        dataset.teamTargets,
        effectiveCadence,
        m.memberTier
      );

      const rechargesTarget = targetProgress.targets.rechargesTarget;
      const leadsTarget = targetProgress.targets.leadsTarget;
      const salesTarget = targetProgress.targets.salesInrTarget;
      const couponsTarget = targetProgress.targets.couponsTarget;
      const eventsTarget = targetProgress.targets.eventsTarget;

      const rechargesPct = rechargesTarget > 0 ? Math.round((m.rechargesCount / rechargesTarget) * 100) : 0;
      const leadsPct = leadsTarget > 0 ? Math.round((m.leadsCount / leadsTarget) * 100) : 0;
      const salesPct = salesTarget > 0 ? Math.round((m.salesRevenue / salesTarget) * 100) : 0;
      const couponsPct = couponsTarget > 0 ? Math.round((m.couponsCount / couponsTarget) * 100) : 0;
      const eventsPct = eventsTarget > 0 ? Math.round((m.eventsParticipated / eventsTarget) * 100) : 0;

      const isCleared = targetProgress.overallPct >= 100 || (rechargesPct >= 100 && leadsPct >= 100);
      const isOnTrack = !isCleared && targetProgress.overallPct >= 75;
      const isAtRisk = !isCleared && !isOnTrack;

      const clearanceStatus: 'cleared' | 'on_track' | 'at_risk' = isCleared
        ? 'cleared'
        : isOnTrack
        ? 'on_track'
        : 'at_risk';

      return {
        ...m,
        targetProgress,
        effectiveCadence,
        rechargesTarget,
        leadsTarget,
        salesTarget,
        couponsTarget,
        eventsTarget,
        rechargesPct,
        leadsPct,
        salesPct,
        couponsPct,
        eventsPct,
        isCleared,
        clearanceStatus,
        overallPct: targetProgress.overallPct,
        metGoalsCount: targetProgress.metCount,
        totalGoalsCount: targetProgress.activeKpiCount,
      };
    });

    let filtered = rows;
    if (leaderboardTierFilter === 'intern') {
      filtered = filtered.filter((r) => r.memberTier === 'Intern');
    } else if (leaderboardTierFilter === 'executive') {
      filtered = filtered.filter((r) => r.memberTier !== 'Intern');
    }

    if (targetClearanceFilter === 'cleared') {
      filtered = filtered.filter((r) => r.isCleared);
    } else if (targetClearanceFilter === 'on_track') {
      filtered = filtered.filter((r) => r.clearanceStatus === 'on_track');
    } else if (targetClearanceFilter === 'at_risk') {
      filtered = filtered.filter((r) => r.clearanceStatus === 'at_risk');
    }

    if (leaderboardSearch.trim()) {
      const q = leaderboardSearch.trim().toLowerCase();
      filtered = filtered.filter(
        (r) =>
          r.name.toLowerCase().includes(q) ||
          r.region.toLowerCase().includes(q)
      );
    }

    return filtered.sort((a, b) => {
      if (leaderboardSortKey === 'recharges') return b.rechargesCount - a.rechargesCount;
      if (leaderboardSortKey === 'leads') return b.leadsCount - a.leadsCount;
      if (leaderboardSortKey === 'installs') return b.appInstallsCount - a.appInstallsCount;
      if (leaderboardSortKey === 'sales') return b.salesRevenue - a.salesRevenue;
      if (leaderboardSortKey === 'events') return b.eventsParticipated - a.eventsParticipated;
      return b.overallPct - a.overallPct || b.rechargesCount - a.rechargesCount || b.leadsCount - a.leadsCount;
    });
  }, [
    memberActivityRoster,
    dataset?.teamTargets,
    leaderboardCadence,
    leaderboardTierFilter,
    targetClearanceFilter,
    leaderboardSortKey,
    leaderboardSearch,
  ]);

  const internTargetStats = useMemo(() => {
    if (!memberActivityRoster || !dataset) {
      return {
        totalInterns: 0,
        clearedInternsCount: 0,
        clearedInternsPct: 0,
        totalExecs: 0,
        clearedExecsCount: 0,
        totalInternRecharges: 0,
        totalInternRechargeAmount: 0,
        totalInternLeads: 0,
        totalInternInstalls: 0,
        topIntern: null as any,
      };
    }

    const effectiveCadence = dataset.teamTargets?.activeCadence || 'Weekly';
    const interns = memberActivityRoster.filter((m) => m.memberTier === 'Intern');
    const execs = memberActivityRoster.filter((m) => m.memberTier !== 'Intern');

    let clearedInterns = 0;
    let totalInternRecharges = 0;
    let totalInternRechargeAmount = 0;
    let totalInternLeads = 0;
    let totalInternInstalls = 0;
    let topIntern: any = null;
    let highestPct = -1;

    for (const intern of interns) {
      const tp = computeMemberTargetProgress(
        {
          eventsParticipated: intern.eventsParticipated,
          leadsCount: intern.leadsCount,
          rechargesCount: intern.rechargesCount,
          couponsCount: intern.couponsCount,
          salesRevenueInr: intern.salesRevenue,
          feedbackCount: intern.feedbackCount,
        },
        dataset.teamTargets,
        effectiveCadence,
        'Intern'
      );
      totalInternRecharges += intern.rechargesCount;
      totalInternRechargeAmount += intern.rechargeAmount;
      totalInternLeads += intern.leadsCount;
      totalInternInstalls += intern.appInstallsCount;

      if (tp.overallPct >= 100) clearedInterns += 1;
      if (tp.overallPct > highestPct) {
        highestPct = tp.overallPct;
        topIntern = {
          name: intern.name,
          pct: tp.overallPct,
          recharges: intern.rechargesCount,
          leads: intern.leadsCount,
        };
      }
    }

    let clearedExecs = 0;
    for (const exec of execs) {
      const tp = computeMemberTargetProgress(
        {
          eventsParticipated: exec.eventsParticipated,
          leadsCount: exec.leadsCount,
          rechargesCount: exec.rechargesCount,
          couponsCount: exec.couponsCount,
          salesRevenueInr: exec.salesRevenue,
          feedbackCount: exec.feedbackCount,
        },
        dataset.teamTargets,
        effectiveCadence,
        'Full-Timer'
      );
      if (tp.overallPct >= 100) clearedExecs += 1;
    }

    return {
      totalInterns: interns.length,
      clearedInternsCount: clearedInterns,
      clearedInternsPct: interns.length > 0 ? Math.round((clearedInterns / interns.length) * 100) : 0,
      totalExecs: execs.length,
      clearedExecsCount: clearedExecs,
      totalInternRecharges,
      totalInternRechargeAmount,
      totalInternLeads,
      totalInternInstalls,
      topIntern,
    };
  }, [memberActivityRoster, dataset?.teamTargets]);

  if (loading && !dataset) {
    return (
      <div className="space-y-5 animate-pulse">
        <div className="h-28 rounded-2xl bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528]" />
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-36 rounded-2xl bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528]" />
          ))}
        </div>
        <div className="h-80 rounded-2xl bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528]" />
      </div>
    );
  }

  const netRoiOverallPct = currentStats ? Math.round(currentStats.allInRoiPct) : 0;
  const directRoiOverallPct = currentStats ? Math.round(currentStats.directRoiPct) : 0;
  const netReturnInr = currentStats
    ? Math.round(currentStats.totalCombinedRevenue - currentStats.totalBtlSpendInr)
    : 0;

  const eventSpendSharePct =
    currentStats && currentStats.totalBtlSpendInr > 0
      ? Math.round((currentStats.eventSpendInr / currentStats.totalBtlSpendInr) * 100)
      : 0;
  const travelSpendSharePct =
    currentStats && currentStats.totalBtlSpendInr > 0
      ? Math.round((currentStats.travelSpendInr / currentStats.totalBtlSpendInr) * 100)
      : 0;
  const sampleSpendSharePct =
    currentStats && currentStats.totalBtlSpendInr > 0
      ? Math.max(0, 100 - eventSpendSharePct - travelSpendSharePct)
      : 0;
  const porterShareOfDirectPct =
    currentStats && currentStats.eventSpendInr > 0
      ? Math.round((currentStats.porterSpendInr / currentStats.eventSpendInr) * 100)
      : 0;
  const avgPorterPerEventInr =
    currentStats && currentStats.filteredEvents.length > 0
      ? Math.round(currentStats.porterSpendInr / currentStats.filteredEvents.length)
      : 0;

  const handleExportTargetLeaderboard = (format: 'csv' | 'excel' | 'pdf') => {
    const rows = targetLeaderboardRows.map((r, idx) => ({
      Rank: idx + 1,
      Name: r.name,
      Tier: r.memberTier,
      Region: r.region,
      'Target Clearance': r.isCleared ? 'Cleared' : r.clearanceStatus === 'on_track' ? 'On Track' : 'Behind',
      'Overall Attainment %': `${r.overallPct}%`,
      'Goals Met': `${r.metGoalsCount}/${r.totalGoalsCount}`,
      'Recharges Done': r.rechargesCount,
      'Recharges Target': r.rechargesTarget,
      'Recharge Revenue INR': r.rechargeAmount,
      'Leads Taken': r.leadsCount,
      'Leads Target': r.leadsTarget,
      'App Installs': r.appInstallsCount,
      'Coupons Issued': r.couponsCount,
      'Sales INR': r.salesRevenue,
      'Sales Target INR': r.salesTarget,
      'Events Attended': r.eventsParticipated,
    }));

    if (format === 'csv') {
      exportRowsToCsv(`Target_Leaderboard_${getTodayIsoLocal()}`, rows);
    } else if (format === 'excel') {
      exportRowsToExcel(`Target_Leaderboard_${getTodayIsoLocal()}`, 'Leaderboard', rows);
    } else if (format === 'pdf') {
      exportRowsToPdf(`Target_Leaderboard_${getTodayIsoLocal()}`, 'Target Clearance Leaderboard', rows);
    }
  };

  const renderTargetClearanceLeaderboard = (isStandalone = false) => {
    const effectiveCadence =
      leaderboardCadence === 'active'
        ? dataset?.teamTargets?.activeCadence || 'Weekly'
        : leaderboardCadence;

    return (
      <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl overflow-hidden shadow-xs">
        {/* Leaderboard Header */}
        <div className="px-4 sm:px-5 py-4 border-b border-[#D7E2D8] dark:border-[#1F3528] flex flex-col xl:flex-row xl:items-center justify-between gap-3 bg-[#FAFDFB] dark:bg-[#122219]">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#E8F5ED] dark:bg-[#153021] border border-[#BBF7D0] dark:border-[#1F3D2C] flex items-center justify-center text-[#0D6E47] dark:text-[#34D399] shrink-0">
              <Trophy className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="font-display text-sm sm:text-base font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
                  Field Force &amp; Intern Target Clearance Leaderboard
                </h2>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#E8F5ED] dark:bg-[#153021] text-[#0D6E47] dark:text-[#34D399] border border-[#BBF7D0] dark:border-[#1F3D2C]">
                  {targetLeaderboardRows.length} Field Members
                </span>
              </div>
              <p className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">
                Track which intern &amp; executive cleared their targets, what activities they logged (recharges, leads, installs), and exact achievement percentages.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setWorkspaceMode('team-targets')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#0D6E47] dark:border-[#34D399] text-[#0D6E47] dark:text-[#34D399] hover:bg-[#F0F7F2] dark:hover:bg-[#15261D] font-semibold text-xs cursor-pointer transition-colors"
            >
              <Target className="w-3.5 h-3.5" />
              <span>Configure Target Quotas</span>
            </button>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => handleExportTargetLeaderboard('csv')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#D7E2D8] dark:border-[#1F3528] bg-white dark:bg-[#0F1C15] text-[#425B4B] dark:text-[#A6C0B0] hover:text-[#0C1C12] text-xs font-medium cursor-pointer"
                title="Export CSV"
              >
                <Download className="w-3 h-3" />
                <span>CSV</span>
              </button>
              <button
                type="button"
                onClick={() => handleExportTargetLeaderboard('excel')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#D7E2D8] dark:border-[#1F3528] bg-white dark:bg-[#0F1C15] text-[#425B4B] dark:text-[#A6C0B0] hover:text-[#0C1C12] text-xs font-medium cursor-pointer"
                title="Export Excel"
              >
                <FileSpreadsheet className="w-3 h-3 text-[#0D6E47]" />
                <span>Excel</span>
              </button>
            </div>
          </div>
        </div>

        {/* 4-Card Target Clearance Summary Ribbon */}
        <div className="p-4 sm:p-5 bg-[#F8FAF8] dark:bg-[#0D1812] border-b border-[#D7E2D8] dark:border-[#1F3528]">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {/* Card 1: Intern Clearance Rate */}
            <div className="p-3.5 rounded-xl bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] flex items-center justify-between gap-3">
              <div>
                <span className="text-[11px] font-semibold text-[#425B4B] dark:text-[#A6C0B0]">
                  Interns Cleared Targets
                </span>
                <div className="font-display text-xl sm:text-2xl font-bold font-mono tabular-nums text-[#0D6E47] dark:text-[#34D399] mt-0.5">
                  {internTargetStats.clearedInternsCount} / {internTargetStats.totalInterns}
                </div>
                <div className="text-[10px] font-mono text-[#617869] dark:text-[#7C9887]">
                  {internTargetStats.clearedInternsPct}% clearance rate ({effectiveCadence})
                </div>
              </div>
              <CircularGauge
                pct={internTargetStats.clearedInternsPct}
                size={44}
                strokeWidth={4.5}
                color="#0D6E47"
                label={`${internTargetStats.clearedInternsPct}%`}
              />
            </div>

            {/* Card 2: Executive Clearance Rate */}
            <div className="p-3.5 rounded-xl bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] flex items-center justify-between gap-3">
              <div>
                <span className="text-[11px] font-semibold text-[#425B4B] dark:text-[#A6C0B0]">
                  Executives Cleared Targets
                </span>
                <div className="font-display text-xl sm:text-2xl font-bold font-mono tabular-nums text-[#0C1C12] dark:text-[#ECFDF4] mt-0.5">
                  {internTargetStats.clearedExecsCount} / {internTargetStats.totalExecs}
                </div>
                <div className="text-[10px] font-mono text-[#617869] dark:text-[#7C9887]">
                  {internTargetStats.totalExecs > 0
                    ? `${Math.round((internTargetStats.clearedExecsCount / internTargetStats.totalExecs) * 100)}% clearance rate`
                    : 'No executives'}
                </div>
              </div>
              <CircularGauge
                pct={internTargetStats.totalExecs > 0 ? Math.round((internTargetStats.clearedExecsCount / internTargetStats.totalExecs) * 100) : 0}
                size={44}
                strokeWidth={4.5}
                color="#2563EB"
                label={`${internTargetStats.totalExecs > 0 ? Math.round((internTargetStats.clearedExecsCount / internTargetStats.totalExecs) * 100) : 0}%`}
              />
            </div>

            {/* Card 3: Total Intern Recharges Volume */}
            <div className="p-3.5 rounded-xl bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] flex flex-col justify-between gap-1">
              <span className="text-[11px] font-semibold text-[#425B4B] dark:text-[#A6C0B0]">
                Intern Recharges Volume
              </span>
              <div className="font-display text-xl sm:text-2xl font-bold font-mono tabular-nums text-[#D97706] dark:text-[#FBBF24]">
                {internTargetStats.totalInternRecharges} <span className="text-xs font-normal text-[#425B4B] dark:text-[#A6C0B0]">recharges</span>
              </div>
              <div className="flex items-center justify-between text-[10px] font-mono tabular-nums text-[#617869] dark:text-[#7C9887]">
                <span>{formatInrCompact(internTargetStats.totalInternRechargeAmount)} rev</span>
                <span>{internTargetStats.totalInternLeads} leads</span>
              </div>
            </div>

            {/* Card 4: Top Performing Intern */}
            <div className="p-3.5 rounded-xl bg-[#F0FDF4] dark:bg-[#13291E] border border-[#BBF7D0] dark:border-[#1F3D2C] flex flex-col justify-between gap-1">
              <div className="flex items-center justify-between gap-1">
                <span className="text-[11px] font-semibold text-[#0D6E47] dark:text-[#34D399] flex items-center gap-1">
                  <Flame className="w-3.5 h-3.5 text-[#D97706]" />
                  Top Target Overachiever
                </span>
                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#0D6E47] text-white">
                  Rank #1
                </span>
              </div>
              <div className="font-display text-base font-bold text-[#0C1C12] dark:text-[#ECFDF4] truncate mt-0.5">
                {internTargetStats.topIntern?.name || 'Awaiting entries'}
              </div>
              <div className="text-[10px] font-mono text-[#0D6E47] dark:text-[#34D399] font-semibold">
                {internTargetStats.topIntern
                  ? `${internTargetStats.topIntern.pct}% Achieved · ${internTargetStats.topIntern.recharges} rch · ${internTargetStats.topIntern.leads} leads`
                  : 'Field champion'}
              </div>
            </div>
          </div>
        </div>

        {/* Filters & Control Toolbar */}
        <div className="p-4 border-b border-[#D7E2D8] dark:border-[#1F3528] flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {/* Target Clearance Status Filter */}
            <div className="flex items-center gap-1 p-1 bg-[#F3F6F3] dark:bg-[#15261D] border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl">
              {(
                [
                  { id: 'all', label: 'All Members' },
                  { id: 'cleared', label: '🎯 Target Cleared (100%+)' },
                  { id: 'on_track', label: '⚡ On Track (75-99%)' },
                  { id: 'at_risk', label: '⏳ Behind (<75%)' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setTargetClearanceFilter(f.id)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap transition-colors ${
                    targetClearanceFilter === f.id
                      ? 'bg-[#0D6E47] dark:bg-[#10B981] text-white dark:text-[#04120B] shadow-xs'
                      : 'text-[#425B4B] dark:text-[#A6C0B0] hover:text-[#0C1C12]'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            {/* Role Filter */}
            <div className="flex items-center gap-1 p-1 bg-[#F3F6F3] dark:bg-[#15261D] border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl">
              {(
                [
                  { id: 'all', label: 'All Tiers' },
                  { id: 'intern', label: 'Interns Only' },
                  { id: 'executive', label: 'Executives Only' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setLeaderboardTierFilter(t.id)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap transition-colors ${
                    leaderboardTierFilter === t.id
                      ? 'bg-white dark:bg-[#193023] text-[#0D6E47] dark:text-[#34D399] shadow-xs'
                      : 'text-[#425B4B] dark:text-[#A6C0B0] hover:text-[#0C1C12]'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Cadence Selector */}
            <div className="flex items-center gap-1.5">
              <label className="text-[11px] font-medium text-[#425B4B] dark:text-[#A6C0B0]">Cadence:</label>
              <select
                value={leaderboardCadence}
                onChange={(e) => setLeaderboardCadence(e.target.value as any)}
                className="px-2.5 py-1 rounded-lg border border-[#D7E2D8] dark:border-[#1F3528] bg-white dark:bg-[#15261D] text-[#0C1C12] dark:text-[#ECFDF4] text-xs font-medium"
              >
                <option value="active">Active ({dataset?.teamTargets?.activeCadence || 'Weekly'})</option>
                <option value="Weekly">Weekly Target</option>
                <option value="Monthly">Monthly Target</option>
                <option value="Per Event">Per Event Target</option>
                <option value="Overall Month">Overall Month Target</option>
              </select>
            </div>

            {/* Sort Selector */}
            <div className="flex items-center gap-1.5">
              <label className="text-[11px] font-medium text-[#425B4B] dark:text-[#A6C0B0]">Sort:</label>
              <select
                value={leaderboardSortKey}
                onChange={(e) => setLeaderboardSortKey(e.target.value as any)}
                className="px-2.5 py-1 rounded-lg border border-[#D7E2D8] dark:border-[#1F3528] bg-white dark:bg-[#15261D] text-[#0C1C12] dark:text-[#ECFDF4] text-xs font-medium"
              >
                <option value="overall">Target Attainment %</option>
                <option value="recharges">Recharges Done</option>
                <option value="leads">Leads Collected</option>
                <option value="installs">App Installs</option>
                <option value="sales">Sales Revenue</option>
                <option value="events">Events Attended</option>
              </select>
            </div>

            {/* Search Input */}
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[#617869]" />
              <input
                type="text"
                placeholder="Search intern / executive..."
                value={leaderboardSearch}
                onChange={(e) => setLeaderboardSearch(e.target.value)}
                className="pl-8 pr-2.5 py-1 rounded-lg border border-[#D7E2D8] dark:border-[#1F3528] bg-white dark:bg-[#15261D] text-[#0C1C12] dark:text-[#ECFDF4] text-xs w-44 focus:w-56 transition-all"
              />
              {leaderboardSearch && (
                <button
                  type="button"
                  onClick={() => setLeaderboardSearch('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-[#617869] hover:text-[#0C1C12]"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Leaderboard Table / Cards */}
        {targetLeaderboardRows.length === 0 ? (
          <div className="p-8 text-center space-y-2">
            <div className="w-10 h-10 rounded-full bg-[#F3F6F3] dark:bg-[#15261D] flex items-center justify-center mx-auto text-[#617869]">
              <Target className="w-5 h-5" />
            </div>
            <div className="text-sm font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
              No team members match the selected target criteria
            </div>
            <p className="text-xs text-[#617869] dark:text-[#86A392]">
              Try changing the target clearance filter to "All Members" or clear your search query.
            </p>
            <button
              type="button"
              onClick={() => {
                setTargetClearanceFilter('all');
                setLeaderboardTierFilter('all');
                setLeaderboardSearch('');
              }}
              className="mt-2 px-3 py-1.5 rounded-lg bg-[#0D6E47] text-white font-semibold text-xs cursor-pointer inline-flex items-center gap-1.5"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Reset Filters</span>
            </button>
          </div>
        ) : (
          <div className="divide-y divide-[#E2EAE3] dark:divide-[#1B3124]">
            {targetLeaderboardRows.map((r, idx) => {
              const rank = idx + 1;
              const rankBadge =
                rank === 1 ? '🥇 #1' : rank === 2 ? '🥈 #2' : rank === 3 ? '🥉 #3' : `#${rank}`;

              return (
                <div
                  key={r.name}
                  className="p-4 sm:p-5 hover:bg-[#FAFDFB] dark:hover:bg-[#122219] transition-colors flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                >
                  {/* Left Column: Member Info & Target Status */}
                  <div className="flex items-start sm:items-center gap-3.5 min-w-0 lg:w-1/3">
                    <span
                      className={`font-mono font-bold text-xs sm:text-sm px-2.5 py-1 rounded-lg shrink-0 ${
                        rank === 1
                          ? 'bg-[#FEF3C7] dark:bg-[#2A2008] text-[#B45309] dark:text-[#FBBF24] border border-[#FDE68A]'
                          : rank === 2
                          ? 'bg-[#F1F5F9] dark:bg-[#1E293B] text-[#475569] dark:text-[#CBD5E1] border border-[#E2E8F0]'
                          : rank === 3
                          ? 'bg-[#FFEDD5] dark:bg-[#2A1608] text-[#C2410C] dark:text-[#FDBA74] border border-[#FED7AA]'
                          : 'bg-[#F3F6F3] dark:bg-[#15261D] text-[#617869] dark:text-[#86A392]'
                      }`}
                    >
                      {rankBadge}
                    </span>

                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-display text-sm font-bold text-[#0C1C12] dark:text-[#ECFDF4] truncate">
                          {r.name}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full font-bold text-[10px] shrink-0 ${
                            r.memberTier === 'Intern'
                              ? 'bg-[#EDE9FE] dark:bg-[#2E1065] text-[#7C3AED] dark:text-[#C4B5FD] border border-[#DDD6FE] dark:border-[#4C1D95]'
                              : 'bg-[#E0F2FE] dark:bg-[#082F49] text-[#0284C7] dark:text-[#7DD3FC] border border-[#BAE6FD] dark:border-[#075985]'
                          }`}
                        >
                          {r.memberTier === 'Intern' ? 'Intern' : 'Executive'}
                        </span>
                        <span className="text-[10px] text-[#617869] dark:text-[#7C9887] font-medium">
                          {r.region}
                        </span>
                      </div>

                      {/* Status pill & Goals count */}
                      <div className="flex flex-wrap items-center gap-2">
                        {r.isCleared ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#E8F5ED] dark:bg-[#153021] text-[#0D6E47] dark:text-[#34D399] border border-[#A7F3D0] dark:border-[#065F46]">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Target Cleared ({r.overallPct}%)
                          </span>
                        ) : r.clearanceStatus === 'on_track' ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#FEF3C7] dark:bg-[#2A2008] text-[#B45309] dark:text-[#FBBF24] border border-[#FDE68A] dark:border-[#4B390E]">
                            <TrendingUp className="w-3.5 h-3.5" />
                            On Track ({r.overallPct}%)
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#F1F5F9] dark:bg-[#1E293B] text-[#64748B] dark:text-[#94A3B8] border border-[#CBD5E1] dark:border-[#334155]">
                            <Clock className="w-3.5 h-3.5" />
                            Behind Target ({r.overallPct}%)
                          </span>
                        )}
                        <span className="text-[11px] font-mono text-[#425B4B] dark:text-[#A6C0B0]">
                          {r.metGoalsCount} of {r.totalGoalsCount} KPI goals met
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Middle Column: "Which intern did what" breakdown grid */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 lg:w-1/2">
                    {/* KPI 1: Recharges */}
                    <div className="p-2.5 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-white dark:bg-[#0F1C15] space-y-1">
                      <div className="flex items-center justify-between text-[10px] text-[#425B4B] dark:text-[#A6C0B0]">
                        <span className="flex items-center gap-1 font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                          <Zap className="w-3 h-3 text-[#D97706]" />
                          Recharges
                        </span>
                        <span className={`font-mono font-bold ${r.rechargesPct >= 100 ? 'text-[#0D6E47] dark:text-[#34D399]' : 'text-[#617869]'}`}>
                          {r.rechargesPct}%
                        </span>
                      </div>
                      <div className="flex items-baseline justify-between text-xs font-mono font-bold">
                        <span className={r.rechargesCount >= r.rechargesTarget ? 'text-[#0D6E47] dark:text-[#34D399]' : 'text-[#0C1C12] dark:text-[#ECFDF4]'}>
                          {r.rechargesCount} <span className="text-[10px] font-normal text-[#617869]">/ {r.rechargesTarget}</span>
                        </span>
                        <span className="text-[10px] font-normal text-[#617869]">
                          {formatShortInr(r.rechargeAmount)}
                        </span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-[#EAF0EA] dark:bg-[#15261D] overflow-hidden">
                        <div
                          className={`h-full rounded-full ${r.rechargesPct >= 100 ? 'bg-[#0D6E47]' : r.rechargesPct >= 75 ? 'bg-[#D97706]' : 'bg-[#DC2626]'}`}
                          style={{ width: `${Math.min(100, r.rechargesPct)}%` }}
                        />
                      </div>
                    </div>

                    {/* KPI 2: Leads */}
                    <div className="p-2.5 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-white dark:bg-[#0F1C15] space-y-1">
                      <div className="flex items-center justify-between text-[10px] text-[#425B4B] dark:text-[#A6C0B0]">
                        <span className="flex items-center gap-1 font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                          <UserPlus className="w-3 h-3 text-[#2563EB]" />
                          Leads
                        </span>
                        <span className={`font-mono font-bold ${r.leadsPct >= 100 ? 'text-[#0D6E47] dark:text-[#34D399]' : 'text-[#617869]'}`}>
                          {r.leadsPct}%
                        </span>
                      </div>
                      <div className="flex items-baseline justify-between text-xs font-mono font-bold">
                        <span className={r.leadsCount >= r.leadsTarget ? 'text-[#0D6E47] dark:text-[#34D399]' : 'text-[#0C1C12] dark:text-[#ECFDF4]'}>
                          {r.leadsCount} <span className="text-[10px] font-normal text-[#617869]">/ {r.leadsTarget}</span>
                        </span>
                        <span className="text-[10px] font-normal text-[#617869]">
                          {r.appInstallsCount} inst
                        </span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-[#EAF0EA] dark:bg-[#15261D] overflow-hidden">
                        <div
                          className={`h-full rounded-full ${r.leadsPct >= 100 ? 'bg-[#2563EB]' : r.leadsPct >= 75 ? 'bg-[#D97706]' : 'bg-[#DC2626]'}`}
                          style={{ width: `${Math.min(100, r.leadsPct)}%` }}
                        />
                      </div>
                    </div>

                    {/* KPI 3: Sales Revenue */}
                    <div className="p-2.5 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-white dark:bg-[#0F1C15] space-y-1">
                      <div className="flex items-center justify-between text-[10px] text-[#425B4B] dark:text-[#A6C0B0]">
                        <span className="flex items-center gap-1 font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                          <CreditCard className="w-3 h-3 text-[#059669]" />
                          Sales Rev
                        </span>
                        <span className={`font-mono font-bold ${r.salesPct >= 100 ? 'text-[#0D6E47] dark:text-[#34D399]' : 'text-[#617869]'}`}>
                          {r.salesPct}%
                        </span>
                      </div>
                      <div className="flex items-baseline justify-between text-xs font-mono font-bold">
                        <span className={r.salesRevenue >= r.salesTarget ? 'text-[#0D6E47] dark:text-[#34D399]' : 'text-[#0C1C12] dark:text-[#ECFDF4]'}>
                          {formatShortInr(r.salesRevenue)}
                        </span>
                        <span className="text-[10px] font-normal text-[#617869]">
                          tgt {formatShortInr(r.salesTarget)}
                        </span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-[#EAF0EA] dark:bg-[#15261D] overflow-hidden">
                        <div
                          className={`h-full rounded-full ${r.salesPct >= 100 ? 'bg-[#059669]' : r.salesPct >= 75 ? 'bg-[#D97706]' : 'bg-[#DC2626]'}`}
                          style={{ width: `${Math.min(100, r.salesPct)}%` }}
                        />
                      </div>
                    </div>

                    {/* KPI 4: Events & Engagement */}
                    <div className="p-2.5 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-white dark:bg-[#0F1C15] space-y-1">
                      <div className="flex items-center justify-between text-[10px] text-[#425B4B] dark:text-[#A6C0B0]">
                        <span className="font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">Events &amp; Cpn</span>
                        <span className="font-mono text-[10px] text-[#617869]">{r.couponsCount} cpn</span>
                      </div>
                      <div className="flex items-baseline justify-between text-xs font-mono font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
                        <span>{r.eventsParticipated} evts</span>
                        <span className="text-[10px] font-normal text-[#617869]">{r.feedbackCount} fb</span>
                      </div>
                      <div className="text-[10px] font-mono text-[#0D6E47] dark:text-[#34D399] truncate">
                        {r.attendanceDaysPresent} days present
                      </div>
                    </div>
                  </div>

                  {/* Right Column: Inspect Activity Button */}
                  <div className="flex items-center justify-end gap-2 lg:w-1/6 shrink-0">
                    <button
                      type="button"
                      onClick={() => setInspectedTeamMember(r)}
                      className="w-full sm:w-auto px-3.5 py-2 rounded-xl bg-white dark:bg-[#15261D] border border-[#0D6E47] dark:border-[#34D399] text-[#0D6E47] dark:text-[#34D399] hover:bg-[#F0F7F2] dark:hover:bg-[#1A3828] font-semibold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer shadow-2xs transition-colors"
                    >
                      <span>Inspect Activity</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-6 text-xs">
      {/* Executive Header & Global Filter Toolbar */}
      <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-[11px] font-medium text-[#0D6E47] dark:text-[#34D399]">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Leadership Office Portal · Performance Analytics</span>
            </div>
            <h1 className="font-display text-lg sm:text-xl font-bold text-[#0C1C12] dark:text-[#ECFDF4] mt-0.5 text-balance">
              BTL Performance Metrics, Event ROI &amp; Field Intelligence
            </h1>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-[#425B4B] dark:text-[#A6C0B0] mt-0.5 font-mono tabular-nums">
              <span>{activeWindow.startDate} to {activeWindow.endDate}</span>
              <span aria-hidden="true">·</span>
              <span>{currentStats?.filteredEvents.length ?? 0} Events</span>
              <span aria-hidden="true">·</span>
              <span>{currentStats?.totalVerifiedConversions ?? 0} Conversions</span>
              <span aria-hidden="true">·</span>
              <span>Net ROI {netRoiOverallPct >= 0 ? `+${netRoiOverallPct}%` : `${netRoiOverallPct}%`}</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigate('leadership-board')}
              className="inline-flex items-center gap-1.5 px-3 py-2 border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl bg-[#FAFDFB] dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] hover:border-[#0D6E47] font-medium cursor-pointer whitespace-nowrap"
            >
              <Trophy className="w-3.5 h-3.5 text-[#0D6E47] dark:text-[#34D399]" />
              <span>Leader Board</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('ai-insights')}
              className="inline-flex items-center gap-1.5 px-3 py-2 border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl bg-[#FAFDFB] dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] hover:border-[#0D6E47] font-medium cursor-pointer whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#0D6E47] dark:text-[#34D399]" />
              <span>AI Insights</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('reports')}
              className="inline-flex items-center gap-1.5 px-3 py-2 border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl bg-[#FAFDFB] dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] hover:border-[#0D6E47] font-medium cursor-pointer whitespace-nowrap"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-[#0D6E47] dark:text-[#34D399]" />
              <span>Reports</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('archive')}
              className="inline-flex items-center gap-1.5 px-3 py-2 border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl bg-[#FAFDFB] dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] hover:border-[#0D6E47] font-medium cursor-pointer whitespace-nowrap"
            >
              <Archive className="w-3.5 h-3.5 text-[#0D6E47] dark:text-[#34D399]" />
              <span>Archive</span>
            </button>

            <div className="h-5 w-px bg-[#D7E2D8] dark:bg-[#1F3528] hidden sm:block" />

            {workspaceMode === 'btl' && (
              <>
                <button
                  type="button"
                  disabled={exportBusy !== null}
                  onClick={() => handleExport('pdf')}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:text-[#04120B] text-white font-semibold cursor-pointer disabled:opacity-60 whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{exportBusy === 'pdf' ? 'Exporting...' : 'Export PDF'}</span>
                </button>
                <button
                  type="button"
                  disabled={exportBusy !== null}
                  onClick={() => handleExport('excel')}
                  className="inline-flex items-center gap-1.5 px-3 py-2 border border-[#0D6E47] dark:border-[#34D399] rounded-xl text-[#0D6E47] dark:text-[#34D399] hover:bg-[#F0F7F2] dark:hover:bg-[#15261D] font-semibold cursor-pointer disabled:opacity-60 whitespace-nowrap"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>{exportBusy === 'excel' ? 'Building...' : 'Excel Pack'}</span>
                </button>
                <button
                  type="button"
                  disabled={exportBusy !== null}
                  onClick={() => handleExport('sheets')}
                  className="inline-flex items-center gap-1.5 px-3 py-2 border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl text-[#0C1C12] dark:text-[#ECFDF4] hover:border-[#0D6E47] font-medium cursor-pointer disabled:opacity-60 whitespace-nowrap"
                >
                  <span>{exportBusy === 'sheets' ? 'Creating Sheet...' : 'Google Sheets'}</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Leadership Workspace Mode Switcher */}
        <div className="pt-3 border-t border-[#D7E2D8] dark:border-[#1F3528] flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#F3F6F3] dark:bg-[#15261D] border border-[#D7E2D8] dark:border-[#1F3528] overflow-x-auto max-w-full">
            <button
              type="button"
              onClick={() => setWorkspaceMode('btl')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                workspaceMode === 'btl'
                  ? 'bg-[#0D6E47] dark:bg-[#10B981] text-white dark:text-[#04120B]'
                  : 'text-[#425B4B] dark:text-[#A6C0B0] hover:text-[#0C1C12] dark:hover:text-[#ECFDF4]'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5 shrink-0" />
              <span>BTL Performance &amp; ROI</span>
            </button>
            <button
              type="button"
              onClick={() => setWorkspaceMode('target-leaderboard')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                workspaceMode === 'target-leaderboard'
                  ? 'bg-[#0D6E47] dark:bg-[#10B981] text-white dark:text-[#04120B]'
                  : 'text-[#425B4B] dark:text-[#A6C0B0] hover:text-[#0C1C12] dark:hover:text-[#ECFDF4]'
              }`}
            >
              <Trophy className="w-3.5 h-3.5 shrink-0" />
              <span>Target Clearance Leaderboard</span>
            </button>
            <button
              type="button"
              onClick={() => setWorkspaceMode('team-targets')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                workspaceMode === 'team-targets'
                  ? 'bg-[#0D6E47] dark:bg-[#10B981] text-white dark:text-[#04120B]'
                  : 'text-[#425B4B] dark:text-[#A6C0B0] hover:text-[#0C1C12] dark:hover:text-[#ECFDF4]'
              }`}
            >
              <Target className="w-3.5 h-3.5 shrink-0" />
              <span>Team &amp; Event Targets</span>
            </button>
            <button
              type="button"
              onClick={() => setWorkspaceMode('product-reviews')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                workspaceMode === 'product-reviews'
                  ? 'bg-[#0D6E47] dark:bg-[#10B981] text-white dark:text-[#04120B]'
                  : 'text-[#425B4B] dark:text-[#A6C0B0] hover:text-[#0C1C12] dark:hover:text-[#ECFDF4]'
              }`}
            >
              <FlaskConical className="w-3.5 h-3.5 shrink-0" />
              <span>
                Product Launch Reviews
                {dataset?.launchReviews?.length ? ` (${dataset.launchReviews.length})` : ''}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setWorkspaceMode('market-radar')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                workspaceMode === 'market-radar'
                  ? 'bg-[#0D6E47] dark:bg-[#10B981] text-white dark:text-[#04120B]'
                  : 'text-[#425B4B] dark:text-[#A6C0B0] hover:text-[#0C1C12] dark:hover:text-[#ECFDF4]'
              }`}
            >
              <Radio className="w-3.5 h-3.5 shrink-0" />
              <span>Social &amp; Market Radar (Live 1m)</span>
            </button>
          </div>
          <span className="text-[11px] text-[#617869] dark:text-[#86A392]">
            {workspaceMode === 'market-radar'
              ? 'External web & social intelligence · Akshayakalpa, Amul & dairy market'
              : workspaceMode === 'product-reviews'
              ? 'New product pre-launch taste sampling counts, ratings & consumer reviews'
              : workspaceMode === 'team-targets'
              ? 'Global team targets, lead quotas, recharge goals & single-click apply'
              : workspaceMode === 'target-leaderboard'
              ? 'Track intern & executive target clearances, recharges, and field achievements'
              : 'Internal BTL activation ROI, KPR targets & field conversions'}
          </span>
        </div>

        {/* Global Timeframe & Filter Bar */}
        {workspaceMode === 'btl' && (
        <>
        <div className="pt-3 border-t border-[#D7E2D8] dark:border-[#1F3528] flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 p-1 rounded-xl bg-[#F3F6F3] dark:bg-[#15261D] border border-[#D7E2D8] dark:border-[#1F3528]">
            {(['This Week', 'This Month', 'Last Quarter', 'Custom'] as DateRangePreset[]).map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setDatePreset(preset)}
                className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer whitespace-nowrap transition-colors ${
                  datePreset === preset
                    ? 'bg-[#0D6E47] dark:bg-[#10B981] text-white dark:text-[#04120B]'
                    : 'text-[#425B4B] dark:text-[#A6C0B0] hover:text-[#0C1C12]'
                }`}
              >
                {preset}
              </button>
            ))}
          </div>

          {datePreset === 'Custom' && (
            <div className="flex items-center gap-2">
              <input
                type="date"
                value={customStartDate}
                onChange={(e) => setCustomStartDate(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg border border-[#D7E2D8] dark:border-[#1F3528] bg-white dark:bg-[#0F1C15] text-[#0C1C12] dark:text-[#ECFDF4] font-mono text-[11px]"
              />
              <span className="text-[#425B4B]">to</span>
              <input
                type="date"
                value={customEndDate}
                onChange={(e) => setCustomEndDate(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg border border-[#D7E2D8] dark:border-[#1F3528] bg-white dark:bg-[#0F1C15] text-[#0C1C12] dark:text-[#ECFDF4] font-mono text-[11px]"
              />
            </div>
          )}

          <div className="flex items-center gap-1 p-1 rounded-xl bg-[#F3F6F3] dark:bg-[#15261D] border border-[#D7E2D8] dark:border-[#1F3528]">
            {(
              [
                { id: 'COMPLETED', label: 'Completed BTL' },
                { id: 'ALL', label: 'All Activities' },
                { id: 'ACTIVE', label: 'Active & Planned' },
              ] as { id: ActivityScopeFilter; label: string }[]
            ).map((sc) => (
              <button
                key={sc.id}
                type="button"
                onClick={() => setActivityScope(sc.id)}
                className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer whitespace-nowrap transition-colors ${
                  activityScope === sc.id
                    ? 'bg-[#0D6E47] dark:bg-[#10B981] text-white dark:text-[#04120B]'
                    : 'text-[#425B4B] dark:text-[#A6C0B0] hover:text-[#0C1C12]'
                }`}
              >
                {sc.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5">
            <label className="text-[11px] font-medium text-[#425B4B] dark:text-[#A6C0B0]">Category</label>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as CategoryFilter)}
              className="px-3 py-1.5 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-white dark:bg-[#15261D] text-[#0C1C12] dark:text-[#ECFDF4] font-medium"
            >
              <option value="All">All Categories</option>
              <option value="Gated Community">Gated Community</option>
              <option value="Gym/Fitness">Gym/Fitness</option>
              <option value="Retail">Retail</option>
              <option value="Corporate">Corporate / Pop-ups</option>
            </select>
          </div>

          <div className="flex items-center gap-1.5">
            <label className="text-[11px] font-medium text-[#425B4B] dark:text-[#A6C0B0]">Locality</label>
            <select
              value={localityFilter}
              onChange={(e) => setLocalityFilter(e.target.value)}
              className="px-3 py-1.5 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-white dark:bg-[#15261D] text-[#0C1C12] dark:text-[#ECFDF4] font-medium"
            >
              <option value="ALL">All Localities ({localityOptions.length})</option>
              {localityOptions.map((loc) => (
                <option key={loc} value={loc}>
                  {loc}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={() => setShowBudgetEditor((v) => !v)}
            className="ml-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] hover:border-[#0D6E47] font-medium cursor-pointer whitespace-nowrap"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-[#0D6E47] dark:text-[#34D399]" />
            <span>Budget &amp; Sample Cost</span>
          </button>
        </div>

        {showBudgetEditor && (
          <form
            onSubmit={handleSaveBudget}
            className="p-3.5 rounded-xl bg-[#FAFDFB] dark:bg-[#122219] border border-[#D7E2D8] dark:border-[#1F3528] grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
          >
            <div>
              <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">
                Monthly BTL Budget Allocation (₹)
              </label>
              <input
                type="number"
                min={0}
                value={budgetDraft.allocatedBudgetInr}
                onChange={(e) =>
                  setBudgetDraft((p) => ({ ...p, allocatedBudgetInr: Number(e.target.value || 0) }))
                }
                className="w-full px-3 py-1.5 rounded-lg border border-[#D7E2D8] dark:border-[#1F3528] bg-white dark:bg-[#0F1C15] font-mono"
              />
            </div>
            <div>
              <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">
                Sample Cost Per Unit (₹)
              </label>
              <input
                type="number"
                min={0}
                value={budgetDraft.sampleUnitCostInr}
                onChange={(e) =>
                  setBudgetDraft((p) => ({ ...p, sampleUnitCostInr: Number(e.target.value || 0) }))
                }
                className="w-full px-3 py-1.5 rounded-lg border border-[#D7E2D8] dark:border-[#1F3528] bg-white dark:bg-[#0F1C15] font-mono"
              />
            </div>
            <div>
              <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">
                Allocation Cycle Label
              </label>
              <input
                type="text"
                value={budgetDraft.periodLabel}
                onChange={(e) => setBudgetDraft((p) => ({ ...p, periodLabel: e.target.value }))}
                className="w-full px-3 py-1.5 rounded-lg border border-[#D7E2D8] dark:border-[#1F3528] bg-white dark:bg-[#0F1C15]"
              />
            </div>
            <div className="flex gap-2">
              <button
                type="submit"
                disabled={savingBudget}
                className="flex-1 py-2 px-3 rounded-lg bg-[#0D6E47] text-white font-semibold cursor-pointer disabled:opacity-60"
              >
                {savingBudget ? 'Saving...' : 'Save Budget'}
              </button>
              <button
                type="button"
                onClick={() => setShowBudgetEditor(false)}
                className="py-2 px-3 rounded-lg border border-[#D7E2D8] dark:border-[#1F3528] cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </form>
        )}
        </>
        )}

        {notice && (
          <div className="p-3 rounded-xl bg-[#F0F7F2] dark:bg-[#13291E] border border-[#BBF7D0] dark:border-[#1F3D2C] text-[#0D6E47] dark:text-[#34D399] flex flex-wrap items-center justify-between gap-2">
            <span>{notice}</span>
            <div className="flex items-center gap-2">
              {sheetResultUrl && (
                <a
                  href={sheetResultUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#0D6E47] text-white rounded-lg font-semibold"
                >
                  Open Google Sheet
                </a>
              )}
              <button
                type="button"
                onClick={() => {
                  setNotice(null);
                  setSheetResultUrl(null);
                }}
                className="cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
        {error && (
          <div className="p-3 rounded-xl bg-[#FEF2F2] dark:bg-[#2A1215] border border-[#FECACA] dark:border-[#7F1D1D] text-[#991B1B] dark:text-[#FCA5A5] flex items-center justify-between gap-2">
            <span>{error}</span>
            <button type="button" onClick={() => setError(null)} className="cursor-pointer">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {workspaceMode === 'market-radar' ? (
        <MarketRadarView currentUser={currentUser} />
      ) : workspaceMode === 'team-targets' ? (
        <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-[#D7E2D8] dark:border-[#1F3528]">
            <div>
              <div className="flex items-center gap-2 text-[11px] font-semibold text-[#0D6E47] dark:text-[#34D399]">
                <Target className="w-4 h-4" />
                <span>Global Team &amp; Event Targets</span>
              </div>
              <h2 className="font-display text-base font-bold text-[#0C1C12] dark:text-[#ECFDF4] mt-0.5">
                Set Operational Targets for All Interns &amp; Marketing Executives
              </h2>
              <p className="text-xs text-[#425B4B] dark:text-[#A6C0B0]">
                Configure target cadences, lead goals, recharge quotas, coupon targets, and sales targets. Clicking single-click apply instantly updates team dashboards and fieldwork calculations.
              </p>
            </div>
            <button
              type="button"
              disabled={savingTargets}
              onClick={handleSaveTeamTargets}
              className="px-5 py-2.5 rounded-xl bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:text-[#04120B] text-white font-semibold cursor-pointer disabled:opacity-60 whitespace-nowrap shadow-sm"
            >
              {savingTargets ? 'Saving & Applying...' : 'Save & Apply Global Targets'}
            </button>
          </div>

          {targetMsg && (
            <div className="p-3.5 rounded-xl bg-[#F0F7F2] dark:bg-[#13291E] border border-[#BBF7D0] dark:border-[#1F3D2C] text-[#0D6E47] dark:text-[#34D399] flex items-center justify-between gap-2">
              <span>{targetMsg}</span>
              <button type="button" onClick={() => setTargetMsg(null)} className="cursor-pointer">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            <div className="space-y-2">
              <label className="block font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                Active Target Cadence
              </label>
              <select
                value={targetCadenceForm}
                onChange={(e) => setTargetCadenceForm(e.target.value as TargetCadence)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-white dark:bg-[#15261D] text-[#0C1C12] dark:text-[#ECFDF4] font-medium"
              >
                <option value="Per Event">Per Event Target</option>
                <option value="Weekly">Weekly Target</option>
                <option value="Monthly">Monthly Target</option>
                <option value="Overall Month">Overall Month Target</option>
              </select>
              <p className="text-[11px] text-[#617869] dark:text-[#86A392]">
                Determines how team performance is benchmarked across fieldwork.
              </p>
            </div>

            <div className="space-y-3 md:col-span-2 p-4 rounded-xl bg-[#FAFDFB] dark:bg-[#122219] border border-[#D7E2D8] dark:border-[#1F3528]">
              <span className="block font-semibold text-[#0C1C12] dark:text-[#ECFDF4] mb-2">
                Applicable Team Tiers
              </span>
              <div className="flex flex-wrap items-center gap-6">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={applyInternsForm}
                    onChange={(e) => setApplyInternsForm(e.target.checked)}
                    className="w-4 h-4 rounded text-[#0D6E47] focus:ring-[#0D6E47]"
                  />
                  <span className="font-medium text-[#0C1C12] dark:text-[#ECFDF4]">
                    Apply to All Interns
                  </span>
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={applyExecsForm}
                    onChange={(e) => setApplyExecsForm(e.target.checked)}
                    className="w-4 h-4 rounded text-[#0D6E47] focus:ring-[#0D6E47]"
                  />
                  <span className="font-medium text-[#0C1C12] dark:text-[#ECFDF4]">
                    Apply to All Marketing Executives
                  </span>
                </label>
              </div>
            </div>
          </div>

          <div className="space-y-4 pt-4 border-t border-[#D7E2D8] dark:border-[#1F3528]">
            <h3 className="font-display font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
              Target Metrics for Cadence: {targetCadenceForm}
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
              <div>
                <label className="block font-medium text-[#425B4B] dark:text-[#A6C0B0] mb-1">
                  Leads Target
                </label>
                <input
                  type="number"
                  min={0}
                  value={
                    targetCadenceForm === 'Per Event'
                      ? perEventForm.leadsTarget
                      : targetCadenceForm === 'Weekly'
                      ? weeklyForm.leadsTarget
                      : targetCadenceForm === 'Monthly'
                      ? monthlyForm.leadsTarget
                      : overallMonthForm.leadsTarget
                  }
                  onChange={(e) => {
                    const val = Number(e.target.value || 0);
                    if (targetCadenceForm === 'Per Event') setPerEventForm((p) => ({ ...p, leadsTarget: val }));
                    else if (targetCadenceForm === 'Weekly') setWeeklyForm((p) => ({ ...p, leadsTarget: val }));
                    else if (targetCadenceForm === 'Monthly') setMonthlyForm((p) => ({ ...p, leadsTarget: val }));
                    else setOverallMonthForm((p) => ({ ...p, leadsTarget: val }));
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-white dark:bg-[#0F1C15] font-mono font-semibold"
                />
              </div>

              <div>
                <label className="block font-medium text-[#425B4B] dark:text-[#A6C0B0] mb-1">
                  App Recharges Target
                </label>
                <input
                  type="number"
                  min={0}
                  value={
                    targetCadenceForm === 'Per Event'
                      ? perEventForm.rechargesTarget
                      : targetCadenceForm === 'Weekly'
                      ? weeklyForm.rechargesTarget
                      : targetCadenceForm === 'Monthly'
                      ? monthlyForm.rechargesTarget
                      : overallMonthForm.rechargesTarget
                  }
                  onChange={(e) => {
                    const val = Number(e.target.value || 0);
                    if (targetCadenceForm === 'Per Event') setPerEventForm((p) => ({ ...p, rechargesTarget: val }));
                    else if (targetCadenceForm === 'Weekly') setWeeklyForm((p) => ({ ...p, rechargesTarget: val }));
                    else if (targetCadenceForm === 'Monthly') setMonthlyForm((p) => ({ ...p, rechargesTarget: val }));
                    else setOverallMonthForm((p) => ({ ...p, rechargesTarget: val }));
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-white dark:bg-[#0F1C15] font-mono font-semibold"
                />
              </div>

              <div>
                <label className="block font-medium text-[#425B4B] dark:text-[#A6C0B0] mb-1">
                  Coupons Target
                </label>
                <input
                  type="number"
                  min={0}
                  value={
                    targetCadenceForm === 'Per Event'
                      ? perEventForm.couponsTarget
                      : targetCadenceForm === 'Weekly'
                      ? weeklyForm.couponsTarget
                      : targetCadenceForm === 'Monthly'
                      ? monthlyForm.couponsTarget
                      : overallMonthForm.couponsTarget
                  }
                  onChange={(e) => {
                    const val = Number(e.target.value || 0);
                    if (targetCadenceForm === 'Per Event') setPerEventForm((p) => ({ ...p, couponsTarget: val }));
                    else if (targetCadenceForm === 'Weekly') setWeeklyForm((p) => ({ ...p, couponsTarget: val }));
                    else if (targetCadenceForm === 'Monthly') setMonthlyForm((p) => ({ ...p, couponsTarget: val }));
                    else setOverallMonthForm((p) => ({ ...p, couponsTarget: val }));
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-white dark:bg-[#0F1C15] font-mono font-semibold"
                />
              </div>

              <div>
                <label className="block font-medium text-[#425B4B] dark:text-[#A6C0B0] mb-1">
                  Sales Revenue (₹)
                </label>
                <input
                  type="number"
                  min={0}
                  value={
                    targetCadenceForm === 'Per Event'
                      ? perEventForm.salesInrTarget
                      : targetCadenceForm === 'Weekly'
                      ? weeklyForm.salesInrTarget
                      : targetCadenceForm === 'Monthly'
                      ? monthlyForm.salesInrTarget
                      : overallMonthForm.salesInrTarget
                  }
                  onChange={(e) => {
                    const val = Number(e.target.value || 0);
                    if (targetCadenceForm === 'Per Event') setPerEventForm((p) => ({ ...p, salesInrTarget: val }));
                    else if (targetCadenceForm === 'Weekly') setWeeklyForm((p) => ({ ...p, salesInrTarget: val }));
                    else if (targetCadenceForm === 'Monthly') setMonthlyForm((p) => ({ ...p, salesInrTarget: val }));
                    else setOverallMonthForm((p) => ({ ...p, salesInrTarget: val }));
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-white dark:bg-[#0F1C15] font-mono font-semibold"
                />
              </div>

              <div>
                <label className="block font-medium text-[#425B4B] dark:text-[#A6C0B0] mb-1">
                  Events / Fieldwork
                </label>
                <input
                  type="number"
                  min={0}
                  value={
                    targetCadenceForm === 'Per Event'
                      ? perEventForm.eventsTarget
                      : targetCadenceForm === 'Weekly'
                      ? weeklyForm.eventsTarget
                      : targetCadenceForm === 'Monthly'
                      ? monthlyForm.eventsTarget
                      : overallMonthForm.eventsTarget
                  }
                  onChange={(e) => {
                    const val = Number(e.target.value || 0);
                    if (targetCadenceForm === 'Per Event') setPerEventForm((p) => ({ ...p, eventsTarget: val }));
                    else if (targetCadenceForm === 'Weekly') setWeeklyForm((p) => ({ ...p, eventsTarget: val }));
                    else if (targetCadenceForm === 'Monthly') setMonthlyForm((p) => ({ ...p, eventsTarget: val }));
                    else setOverallMonthForm((p) => ({ ...p, eventsTarget: val }));
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-white dark:bg-[#0F1C15] font-mono font-semibold"
                />
              </div>
            </div>
          </div>

          <div className="space-y-2 pt-2">
            <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4]">
              Leadership Target Notes &amp; Guidelines for Field Teams
            </label>
            <textarea
              rows={2}
              value={targetNotesForm}
              onChange={(e) => setTargetNotesForm(e.target.value)}
              placeholder="e.g. Focus on stall leads, wallet recharges, farm visit coupons, and live trial conversions."
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-white dark:bg-[#0F1C15] text-[#0C1C12] dark:text-[#ECFDF4]"
            />
          </div>

          <div className="flex justify-end pt-4 border-t border-[#D7E2D8] dark:border-[#1F3528]">
            <button
              type="button"
              disabled={savingTargets}
              onClick={handleSaveTeamTargets}
              className="px-6 py-2.5 rounded-xl bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:text-[#04120B] text-white font-semibold cursor-pointer disabled:opacity-60 shadow-sm"
            >
              {savingTargets ? 'Saving & Applying...' : 'Save & Apply Global Team Targets'}
            </button>
          </div>
        </div>
      ) : workspaceMode === 'product-reviews' ? (
        <LaunchProductReviewsTracker
          currentUser={currentUser}
          reviews={dataset?.launchReviews || []}
          launchCatalogConfig={
            dataset?.launchCatalogConfig || { products: [] }
          }
          events={dataset?.events || []}
          onCatalogSaved={loadData}
        />
      ) : workspaceMode === 'target-leaderboard' ? (
        renderTargetClearanceLeaderboard(true)
      ) : (
        <>
      {/* Empty state if database has 0 events */}
      {dataset && dataset.events.length === 0 && (
        <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-8 text-center space-y-3">
          <Database className="w-8 h-8 mx-auto text-[#0D6E47] dark:text-[#34D399]" />
          <h2 className="font-display text-base font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
            No BTL Event Data Found Yet
          </h2>
          <p className="text-xs text-[#425B4B] dark:text-[#A6C0B0] max-w-md mx-auto">
            No field data has been synchronized yet. Load the 1-month Sid&apos;s Farm sample dataset to preview True CAC, KPR gauges, and visual performance analytics.
          </p>
          <div className="flex justify-center gap-3 pt-1">
            <button
              type="button"
              onClick={loadData}
              className="px-4 py-2 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] text-[#0C1C12] dark:text-[#ECFDF4] font-semibold cursor-pointer"
            >
              Refresh Analytics
            </button>
            <button
              type="button"
              disabled={demoBusy}
              onClick={handleLoadDemoDataset}
              className="px-4 py-2 rounded-xl bg-[#0D6E47] text-white font-semibold cursor-pointer disabled:opacity-60"
            >
              {demoBusy ? 'Loading Dataset...' : 'Load 1-Month Mock Dataset'}
            </button>
          </div>
        </div>
      )}

      {/* Helpful prompt if Completed Only filter has 0 closed events in current window */}
      {dataset &&
        dataset.events.length > 0 &&
        activityScope === 'COMPLETED' &&
        (currentStats?.filteredEvents.length ?? 0) === 0 &&
        (currentStats?.activeWindowCount ?? 0) > 0 && (
          <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="text-xs font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                No closed/completed events found in {datePreset} yet
              </div>
              <div className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">
                There are {currentStats?.activeWindowCount} active or planned events in this window. Switch to All Activities to preview in-flight spend and revenue.
              </div>
            </div>
            <button
              type="button"
              onClick={() => setActivityScope('ALL')}
              className="px-3.5 py-2 rounded-xl bg-[#0D6E47] text-white font-semibold cursor-pointer whitespace-nowrap shrink-0"
            >
              Show All Activities
            </button>
          </div>
        )}

      {/* 1. Primary Executive KPI Strip (Interactive Tabs: True CAC, Sampling Conv, Budget Utilization, Event ROI) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {/* KPI Tab 1: True BTL CAC */}
        <div
          role="button"
          tabIndex={0}
          aria-pressed={activeKpiTab === 'cac'}
          onClick={() => setActiveKpiTab((prev) => (prev === 'cac' ? null : 'cac'))}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setActiveKpiTab((prev) => (prev === 'cac' ? null : 'cac'));
            }
          }}
          className={`text-left rounded-2xl p-4 sm:p-5 flex flex-col justify-between gap-3 border transition-colors cursor-pointer ${
            activeKpiTab === 'cac'
              ? 'bg-[#F3FAF5] dark:bg-[#13291E] border-[#0D6E47] dark:border-[#34D399] ring-1 ring-[#0D6E47] dark:ring-[#34D399]'
              : 'bg-white dark:bg-[#0F1C15] border-[#D7E2D8] dark:border-[#1F3528] hover:border-[#0D6E47] dark:hover:border-[#34D399]'
          }`}
        >
          <div className="flex items-center justify-between gap-2 w-full">
            <span className="text-[11px] font-semibold text-[#425B4B] dark:text-[#A6C0B0]">
              True BTL CAC
            </span>
            {cacDelta !== null ? (
              <span
                className={`inline-flex items-center gap-1 font-mono text-[11px] font-semibold tabular-nums ${
                  cacDelta <= 0
                    ? 'text-[#0D6E47] dark:text-[#34D399]'
                    : 'text-[#DC2626] dark:text-[#FCA5A5]'
                }`}
              >
                {cacDelta <= 0 ? <TrendingDown className="w-3 h-3" /> : <TrendingUp className="w-3 h-3" />}
                {cacDelta > 0 ? `+${cacDelta}%` : `${cacDelta}%`} vs prior
              </span>
            ) : (
              <span className="text-[11px] font-mono text-[#617869] dark:text-[#7C9887]">All-in CAC</span>
            )}
          </div>

          <div className="flex items-end justify-between gap-3 w-full">
            <div className="font-display text-2xl sm:text-3xl font-bold font-mono tabular-nums text-[#0C1C12] dark:text-[#ECFDF4]">
              {currentStats?.trueCacInr !== null && currentStats?.trueCacInr !== undefined
                ? formatInrCompact(currentStats.trueCacInr)
                : '—'}
            </div>
            <MiniSparkline
              values={cacSparkline}
              stroke={cacDelta !== null && cacDelta > 0 ? '#DC2626' : '#0D6E47'}
            />
          </div>

          <div className="space-y-1.5 w-full">
            <div className="h-1.5 w-full rounded-full overflow-hidden flex bg-[#EAF0EA] dark:bg-[#15261D]">
              <div className="bg-[#0D6E47]" style={{ width: `${eventSpendSharePct}%` }} title={`Direct Event: ${eventSpendSharePct}%`} />
              <div className="bg-[#D97706]" style={{ width: `${travelSpendSharePct}%` }} title={`Travel: ${travelSpendSharePct}%`} />
              <div className="bg-[#2563EB]" style={{ width: `${sampleSpendSharePct}%` }} title={`Samples: ${sampleSpendSharePct}%`} />
            </div>
            <div className="flex items-center justify-between gap-2 text-[10px] font-mono tabular-nums text-[#425B4B] dark:text-[#A6C0B0]">
              <span>Evt {eventSpendSharePct}% · Trv {travelSpendSharePct}% · Smp {sampleSpendSharePct}%</span>
              <div className="inline-flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setRegionalModalMetric('cac');
                  }}
                  aria-haspopup="dialog"
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219] text-[#0D6E47] dark:text-[#34D399] font-sans font-semibold hover:border-[#0D6E47] cursor-pointer"
                >
                  <MapPin className="w-2.5 h-2.5" />
                  Regional
                </button>
                <span className="inline-flex items-center gap-0.5 font-sans font-semibold text-[#0D6E47] dark:text-[#34D399]">
                  {activeKpiTab === 'cac' ? 'Hide' : `${currentStats?.totalVerifiedConversions || 0} conv`}
                  <ChevronRight className={`w-3 h-3 transition-transform ${activeKpiTab === 'cac' ? 'rotate-90' : ''}`} />
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* KPI Tab 2: Sampling-to-Subscription Conversion */}
        <div
          role="button"
          tabIndex={0}
          aria-pressed={activeKpiTab === 'sampling'}
          onClick={() => setActiveKpiTab((prev) => (prev === 'sampling' ? null : 'sampling'))}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setActiveKpiTab((prev) => (prev === 'sampling' ? null : 'sampling'));
            }
          }}
          className={`text-left rounded-2xl p-4 sm:p-5 flex flex-col justify-between gap-3 border transition-colors cursor-pointer ${
            activeKpiTab === 'sampling'
              ? 'bg-[#F3FAF5] dark:bg-[#13291E] border-[#0D6E47] dark:border-[#34D399] ring-1 ring-[#0D6E47] dark:ring-[#34D399]'
              : 'bg-white dark:bg-[#0F1C15] border-[#D7E2D8] dark:border-[#1F3528] hover:border-[#0D6E47] dark:hover:border-[#34D399]'
          }`}
        >
          <div className="flex items-center justify-between gap-2 w-full">
            <span className="text-[11px] font-semibold text-[#425B4B] dark:text-[#A6C0B0]">
              Sampling → Subscription
            </span>
            {samplingConvDelta !== null ? (
              <span
                className={`inline-flex items-center gap-1 font-mono text-[11px] font-semibold tabular-nums ${
                  samplingConvDelta >= 0
                    ? 'text-[#0D6E47] dark:text-[#34D399]'
                    : 'text-[#DC2626] dark:text-[#FCA5A5]'
                }`}
              >
                {samplingConvDelta >= 0 ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
                {samplingConvDelta > 0 ? `+${samplingConvDelta}pp` : `${samplingConvDelta}pp`} vs prior
              </span>
            ) : (
              <span className="text-[11px] font-mono text-[#617869] dark:text-[#7C9887]">Conversion rate</span>
            )}
          </div>

          <div className="flex items-center justify-between gap-3 w-full">
            <div className="font-display text-2xl sm:text-3xl font-bold font-mono tabular-nums text-[#0C1C12] dark:text-[#ECFDF4]">
              {(currentStats?.samplingToSubPct ?? 0).toFixed(1)}%
            </div>
            <CircularGauge
              pct={Math.min(100, currentStats?.samplingToSubPct ?? 0)}
              color="#0D6E47"
              label={`${Math.round(currentStats?.samplingToSubPct ?? 0)}%`}
            />
          </div>

          <div className="flex items-center justify-between gap-2 text-[11px] text-[#425B4B] dark:text-[#A6C0B0] font-mono tabular-nums pt-1 border-t border-[#E2EAE3] dark:border-[#1B3124] w-full">
            <span className="truncate">{currentStats?.totalSubscriptions ?? 0} subs / {(currentStats?.tastingBase || currentStats?.totalFootfall || 0).toLocaleString('en-IN')} {currentStats?.tastingBase ? 'smp' : 'ff'}</span>
            <div className="inline-flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setRegionalModalMetric('sampling');
                }}
                aria-haspopup="dialog"
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219] text-[#0D6E47] dark:text-[#34D399] font-sans text-[10px] font-semibold hover:border-[#0D6E47] cursor-pointer"
              >
                <MapPin className="w-2.5 h-2.5" />
                Regional
              </button>
              <span className="inline-flex items-center gap-0.5 font-sans font-semibold text-[#0D6E47] dark:text-[#34D399]">
                {activeKpiTab === 'sampling' ? 'Hide' : 'Funnel'}
                <ChevronRight className={`w-3 h-3 transition-transform ${activeKpiTab === 'sampling' ? 'rotate-90' : ''}`} />
              </span>
            </div>
          </div>
        </div>

        {/* KPI Tab 3: Budget Utilization */}
        <div
          role="button"
          tabIndex={0}
          aria-pressed={activeKpiTab === 'budget'}
          onClick={() => setActiveKpiTab((prev) => (prev === 'budget' ? null : 'budget'))}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setActiveKpiTab((prev) => (prev === 'budget' ? null : 'budget'));
            }
          }}
          className={`text-left rounded-2xl p-4 sm:p-5 flex flex-col justify-between gap-3 border transition-colors cursor-pointer ${
            activeKpiTab === 'budget'
              ? 'bg-[#F3FAF5] dark:bg-[#13291E] border-[#0D6E47] dark:border-[#34D399] ring-1 ring-[#0D6E47] dark:ring-[#34D399]'
              : 'bg-white dark:bg-[#0F1C15] border-[#D7E2D8] dark:border-[#1F3528] hover:border-[#0D6E47] dark:hover:border-[#34D399]'
          }`}
        >
          <div className="flex items-center justify-between gap-2 w-full">
            <span className="text-[11px] font-semibold text-[#425B4B] dark:text-[#A6C0B0]">
              Period Budget Utilization
            </span>
            <span
              className={`font-mono text-[11px] font-semibold tabular-nums ${
                burnStatus.tone === 'green'
                  ? 'text-[#0D6E47] dark:text-[#34D399]'
                  : burnStatus.tone === 'amber'
                  ? 'text-[#B45309] dark:text-[#FBBF24]'
                  : 'text-[#DC2626] dark:text-[#FCA5A5]'
              }`}
            >
              {burnStatus.label} · {primaryBudgetPct}%
            </span>
          </div>

          <div className="font-display text-2xl sm:text-3xl font-bold font-mono tabular-nums text-[#0C1C12] dark:text-[#ECFDF4] w-full">
            {formatShortInr(currentStats?.totalBtlSpendInr || 0)}
            <span className="text-xs font-normal text-[#425B4B] dark:text-[#A6C0B0]">
              {' '}/ {formatShortInr(allocatedPeriodBudgetInr)}
            </span>
          </div>

          <div className="space-y-1.5 w-full">
            <div className="h-2 w-full rounded-full bg-[#EAF0EA] dark:bg-[#15261D] overflow-hidden">
              <div
                className={`h-full rounded-full ${
                  burnStatus.tone === 'green'
                    ? 'bg-[#0D6E47] dark:bg-[#10B981]'
                    : burnStatus.tone === 'amber'
                    ? 'bg-[#D97706]'
                    : 'bg-[#DC2626]'
                }`}
                style={{ width: `${Math.min(100, primaryBudgetPct)}%` }}
              />
            </div>
            <div className="flex items-center justify-between gap-2 text-[11px] text-[#425B4B] dark:text-[#A6C0B0] font-mono tabular-nums">
              <span className="truncate">
                {remainingPeriodBudgetInr >= 0
                  ? `Rem ${formatShortInr(remainingPeriodBudgetInr)}`
                  : `Over ${formatShortInr(Math.abs(remainingPeriodBudgetInr))}`}
                {scheduledBudgetUtilizationPct !== null ? ` · Evt ${scheduledBudgetUtilizationPct}%` : ''}
              </span>
              <div className="inline-flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setRegionalModalMetric('budget');
                  }}
                  aria-haspopup="dialog"
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219] text-[#0D6E47] dark:text-[#34D399] font-sans text-[10px] font-semibold hover:border-[#0D6E47] cursor-pointer"
                >
                  <MapPin className="w-2.5 h-2.5" />
                  Regional
                </button>
                <span className="inline-flex items-center gap-0.5 font-sans font-semibold text-[#0D6E47] dark:text-[#34D399]">
                  {activeKpiTab === 'budget' ? 'Hide' : 'Breakdown'}
                  <ChevronRight className={`w-3 h-3 transition-transform ${activeKpiTab === 'budget' ? 'rotate-90' : ''}`} />
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* KPI Tab 4: Aggregated Event ROI */}
        <div
          role="button"
          tabIndex={0}
          aria-pressed={activeKpiTab === 'roi'}
          onClick={() => setActiveKpiTab((prev) => (prev === 'roi' ? null : 'roi'))}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setActiveKpiTab((prev) => (prev === 'roi' ? null : 'roi'));
            }
          }}
          className={`text-left rounded-2xl p-4 sm:p-5 flex flex-col justify-between gap-3 border transition-colors cursor-pointer ${
            activeKpiTab === 'roi'
              ? 'bg-[#F3FAF5] dark:bg-[#13291E] border-[#0D6E47] dark:border-[#34D399] ring-1 ring-[#0D6E47] dark:ring-[#34D399]'
              : 'bg-white dark:bg-[#0F1C15] border-[#D7E2D8] dark:border-[#1F3528] hover:border-[#0D6E47] dark:hover:border-[#34D399]'
          }`}
        >
          <div className="flex items-center justify-between gap-2 w-full">
            <span className="text-[11px] font-semibold text-[#425B4B] dark:text-[#A6C0B0]">
              Aggregated Event ROI
            </span>
            {roiDelta !== null ? (
              <span
                className={`inline-flex items-center gap-1 font-mono text-[11px] font-semibold tabular-nums ${
                  roiDelta >= 0
                    ? 'text-[#0D6E47] dark:text-[#34D399]'
                    : 'text-[#DC2626] dark:text-[#FCA5A5]'
                }`}
              >
                {roiDelta >= 0 ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
                {roiDelta > 0 ? `+${roiDelta}pp` : `${roiDelta}pp`}
              </span>
            ) : (
              <span className="text-[11px] font-mono text-[#617869] dark:text-[#7C9887]">
                {activityScope === 'COMPLETED' ? 'Completed BTL' : 'All-In Net'}
              </span>
            )}
          </div>

          <div className="flex items-baseline justify-between gap-2 w-full">
            <div
              className={`font-display text-2xl sm:text-3xl font-bold font-mono tabular-nums ${
                netRoiOverallPct >= 0
                  ? 'text-[#0D6E47] dark:text-[#34D399]'
                  : 'text-[#DC2626] dark:text-[#FCA5A5]'
              }`}
            >
              {netRoiOverallPct >= 0 ? `+${netRoiOverallPct}%` : `${netRoiOverallPct}%`}
            </div>
            <span className="font-mono text-xs font-semibold tabular-nums text-[#0C1C12] dark:text-[#ECFDF4]">
              {netReturnInr >= 0 ? `+${formatShortInr(netReturnInr)}` : `-${formatShortInr(Math.abs(netReturnInr))}`} net
            </span>
          </div>

          <div className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums pt-1 border-t border-[#E2EAE3] dark:border-[#1B3124] text-[#425B4B] dark:text-[#A6C0B0] w-full">
            <span className="truncate">Rev {formatShortInr(currentStats?.totalCombinedRevenue || 0)} · Dir {directRoiOverallPct >= 0 ? `+${directRoiOverallPct}%` : `${directRoiOverallPct}%`}</span>
            <div className="inline-flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setRegionalModalMetric('roi');
                }}
                aria-haspopup="dialog"
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219] text-[#0D6E47] dark:text-[#34D399] font-sans text-[10px] font-semibold hover:border-[#0D6E47] cursor-pointer"
              >
                <MapPin className="w-2.5 h-2.5" />
                Regional
              </button>
              <span className="inline-flex items-center gap-0.5 font-sans font-semibold text-[#0D6E47] dark:text-[#34D399]">
                {activeKpiTab === 'roi' ? 'Hide' : 'P&L'}
                <ChevronRight className={`w-3 h-3 transition-transform ${activeKpiTab === 'roi' ? 'rotate-90' : ''}`} />
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* 1A. Small KPI Metric Tabs (Total Installations, Total Recharges, Total Leads, Total Footfall) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {/* Small Tab 1: Total Installations */}
        <div
          role="button"
          tabIndex={0}
          aria-pressed={activeKpiTab === 'installations'}
          onClick={() => setActiveKpiTab((prev) => (prev === 'installations' ? null : 'installations'))}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setActiveKpiTab((prev) => (prev === 'installations' ? null : 'installations'));
            }
          }}
          className={`text-left rounded-xl p-3 sm:p-3.5 flex flex-col justify-between gap-2 border transition-all cursor-pointer relative overflow-hidden ${
            activeKpiTab === 'installations'
              ? 'bg-[#F3FAF5] dark:bg-[#13291E] border-[#0D6E47] dark:border-[#34D399] ring-2 ring-[#0D6E47] dark:ring-[#34D399] shadow-xs'
              : 'bg-white dark:bg-[#0F1C15] border-[#D7E2D8] dark:border-[#1F3528] hover:border-[#0D6E47] dark:hover:border-[#34D399]'
          }`}
        >
          <div className="flex items-center justify-between gap-1.5 w-full">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#425B4B] dark:text-[#A6C0B0]">
              <Smartphone className="w-3.5 h-3.5 text-[#0D6E47] dark:text-[#34D399]" />
              Total Installations
            </span>
            {installsDelta !== null ? (
              <span
                className={`inline-flex items-center gap-0.5 font-mono text-[10px] font-semibold tabular-nums ${
                  installsDelta >= 0 ? 'text-[#0D6E47] dark:text-[#34D399]' : 'text-[#DC2626] dark:text-[#FCA5A5]'
                }`}
              >
                {installsDelta >= 0 ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
                {installsDelta > 0 ? `+${installsDelta}%` : `${installsDelta}%`}
              </span>
            ) : (
              <span className="text-[10px] font-mono text-[#617869] dark:text-[#7C9887]">App Installs</span>
            )}
          </div>

          <div className="flex items-end justify-between gap-2 w-full">
            <div className="font-display text-xl sm:text-2xl font-bold font-mono tabular-nums text-[#0C1C12] dark:text-[#ECFDF4]">
              {(currentStats?.totalAppInstalls ?? 0).toLocaleString('en-IN')}
            </div>
            <MiniSparkline
              values={operationalSparklines.installs}
              stroke={activeKpiTab === 'installations' ? '#10B981' : '#0D6E47'}
            />
          </div>

          <div className="flex items-center justify-between gap-1.5 text-[10px] font-mono tabular-nums pt-1 border-t border-[#E2EAE3] dark:border-[#1B3124] text-[#425B4B] dark:text-[#A6C0B0] w-full">
            <span className="truncate">{installToRechargeConvPct}% recharged</span>
            <div className="inline-flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setRegionalModalMetric('installations');
                }}
                aria-haspopup="dialog"
                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219] text-[#0D6E47] dark:text-[#34D399] font-sans font-semibold hover:border-[#0D6E47] cursor-pointer"
              >
                <MapPin className="w-2.5 h-2.5" />
                Regional
              </button>
              <span className="inline-flex items-center gap-0.5 font-sans font-semibold text-[#0D6E47] dark:text-[#34D399]">
                {activeKpiTab === 'installations' ? 'Hide' : 'Details'}
                <ChevronRight className={`w-3 h-3 transition-transform ${activeKpiTab === 'installations' ? 'rotate-90' : ''}`} />
              </span>
            </div>
          </div>
        </div>

        {/* Small Tab 2: Total Recharges */}
        <div
          role="button"
          tabIndex={0}
          aria-pressed={activeKpiTab === 'recharges'}
          onClick={() => setActiveKpiTab((prev) => (prev === 'recharges' ? null : 'recharges'))}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setActiveKpiTab((prev) => (prev === 'recharges' ? null : 'recharges'));
            }
          }}
          className={`text-left rounded-xl p-3 sm:p-3.5 flex flex-col justify-between gap-2 border transition-all cursor-pointer relative overflow-hidden ${
            activeKpiTab === 'recharges'
              ? 'bg-[#F3FAF5] dark:bg-[#13291E] border-[#0D6E47] dark:border-[#34D399] ring-2 ring-[#0D6E47] dark:ring-[#34D399] shadow-xs'
              : 'bg-white dark:bg-[#0F1C15] border-[#D7E2D8] dark:border-[#1F3528] hover:border-[#0D6E47] dark:hover:border-[#34D399]'
          }`}
        >
          <div className="flex items-center justify-between gap-1.5 w-full">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#425B4B] dark:text-[#A6C0B0]">
              <Zap className="w-3.5 h-3.5 text-[#D97706] dark:text-[#FBBF24]" />
              Total Recharges
            </span>
            {rechargesDelta !== null ? (
              <span
                className={`inline-flex items-center gap-0.5 font-mono text-[10px] font-semibold tabular-nums ${
                  rechargesDelta >= 0 ? 'text-[#0D6E47] dark:text-[#34D399]' : 'text-[#DC2626] dark:text-[#FCA5A5]'
                }`}
              >
                {rechargesDelta >= 0 ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
                {rechargesDelta > 0 ? `+${rechargesDelta}%` : `${rechargesDelta}%`}
              </span>
            ) : (
              <span className="text-[10px] font-mono text-[#617869] dark:text-[#7C9887]">Wallet Subs</span>
            )}
          </div>

          <div className="flex items-end justify-between gap-2 w-full">
            <div>
              <div className="font-display text-xl sm:text-2xl font-bold font-mono tabular-nums text-[#0C1C12] dark:text-[#ECFDF4]">
                {(currentStats?.totalPaidRecharges ?? 0).toLocaleString('en-IN')}
              </div>
              <div className="text-[10px] font-mono text-[#0D6E47] dark:text-[#34D399] font-semibold">
                {formatShortInr(currentStats?.totalRechargeRevenue || 0)} rev
              </div>
            </div>
            <MiniSparkline
              values={operationalSparklines.recharges}
              stroke="#D97706"
            />
          </div>

          <div className="flex items-center justify-between gap-1.5 text-[10px] font-mono tabular-nums pt-1 border-t border-[#E2EAE3] dark:border-[#1B3124] text-[#425B4B] dark:text-[#A6C0B0] w-full">
            <span className="truncate">Avg {formatInrCompact(avgRechargeTicketInr)}</span>
            <div className="inline-flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setRegionalModalMetric('recharges');
                }}
                aria-haspopup="dialog"
                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219] text-[#0D6E47] dark:text-[#34D399] font-sans font-semibold hover:border-[#0D6E47] cursor-pointer"
              >
                <MapPin className="w-2.5 h-2.5" />
                Regional
              </button>
              <span className="inline-flex items-center gap-0.5 font-sans font-semibold text-[#0D6E47] dark:text-[#34D399]">
                {activeKpiTab === 'recharges' ? 'Hide' : 'Details'}
                <ChevronRight className={`w-3 h-3 transition-transform ${activeKpiTab === 'recharges' ? 'rotate-90' : ''}`} />
              </span>
            </div>
          </div>
        </div>

        {/* Small Tab 3: Total Leads */}
        <div
          role="button"
          tabIndex={0}
          aria-pressed={activeKpiTab === 'leads'}
          onClick={() => setActiveKpiTab((prev) => (prev === 'leads' ? null : 'leads'))}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setActiveKpiTab((prev) => (prev === 'leads' ? null : 'leads'));
            }
          }}
          className={`text-left rounded-xl p-3 sm:p-3.5 flex flex-col justify-between gap-2 border transition-all cursor-pointer relative overflow-hidden ${
            activeKpiTab === 'leads'
              ? 'bg-[#F3FAF5] dark:bg-[#13291E] border-[#0D6E47] dark:border-[#34D399] ring-2 ring-[#0D6E47] dark:ring-[#34D399] shadow-xs'
              : 'bg-white dark:bg-[#0F1C15] border-[#D7E2D8] dark:border-[#1F3528] hover:border-[#0D6E47] dark:hover:border-[#34D399]'
          }`}
        >
          <div className="flex items-center justify-between gap-1.5 w-full">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#425B4B] dark:text-[#A6C0B0]">
              <UserPlus className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#60A5FA]" />
              Total Leads
            </span>
            {leadsDelta !== null ? (
              <span
                className={`inline-flex items-center gap-0.5 font-mono text-[10px] font-semibold tabular-nums ${
                  leadsDelta >= 0 ? 'text-[#0D6E47] dark:text-[#34D399]' : 'text-[#DC2626] dark:text-[#FCA5A5]'
                }`}
              >
                {leadsDelta >= 0 ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
                {leadsDelta > 0 ? `+${leadsDelta}%` : `${leadsDelta}%`}
              </span>
            ) : (
              <span className="text-[10px] font-mono text-[#617869] dark:text-[#7C9887]">Prospects</span>
            )}
          </div>

          <div className="flex items-end justify-between gap-2 w-full">
            <div>
              <div className="font-display text-xl sm:text-2xl font-bold font-mono tabular-nums text-[#0C1C12] dark:text-[#ECFDF4]">
                {(currentStats?.leads.length ?? 0).toLocaleString('en-IN')}
              </div>
              <div className="text-[10px] font-mono text-[#425B4B] dark:text-[#A6C0B0]">
                {currentStats?.leads.filter(l => l.status === 'Converted').length || 0} converted
              </div>
            </div>
            <MiniSparkline
              values={operationalSparklines.leads}
              stroke="#2563EB"
            />
          </div>

          <div className="flex items-center justify-between gap-1.5 text-[10px] font-mono tabular-nums pt-1 border-t border-[#E2EAE3] dark:border-[#1B3124] text-[#425B4B] dark:text-[#A6C0B0] w-full">
            <span className="truncate">CPL {currentStats && currentStats.costPerLeadInr !== null ? formatInrCompact(currentStats.costPerLeadInr) : '—'}</span>
            <div className="inline-flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setRegionalModalMetric('leads');
                }}
                aria-haspopup="dialog"
                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219] text-[#0D6E47] dark:text-[#34D399] font-sans font-semibold hover:border-[#0D6E47] cursor-pointer"
              >
                <MapPin className="w-2.5 h-2.5" />
                Regional
              </button>
              <span className="inline-flex items-center gap-0.5 font-sans font-semibold text-[#0D6E47] dark:text-[#34D399]">
                {activeKpiTab === 'leads' ? 'Hide' : 'Details'}
                <ChevronRight className={`w-3 h-3 transition-transform ${activeKpiTab === 'leads' ? 'rotate-90' : ''}`} />
              </span>
            </div>
          </div>
        </div>

        {/* Small Tab 4: Total Footfall */}
        <div
          role="button"
          tabIndex={0}
          aria-pressed={activeKpiTab === 'footfall'}
          onClick={() => setActiveKpiTab((prev) => (prev === 'footfall' ? null : 'footfall'))}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setActiveKpiTab((prev) => (prev === 'footfall' ? null : 'footfall'));
            }
          }}
          className={`text-left rounded-xl p-3 sm:p-3.5 flex flex-col justify-between gap-2 border transition-all cursor-pointer relative overflow-hidden ${
            activeKpiTab === 'footfall'
              ? 'bg-[#F3FAF5] dark:bg-[#13291E] border-[#0D6E47] dark:border-[#34D399] ring-2 ring-[#0D6E47] dark:ring-[#34D399] shadow-xs'
              : 'bg-white dark:bg-[#0F1C15] border-[#D7E2D8] dark:border-[#1F3528] hover:border-[#0D6E47] dark:hover:border-[#34D399]'
          }`}
        >
          <div className="flex items-center justify-between gap-1.5 w-full">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#425B4B] dark:text-[#A6C0B0]">
              <Users className="w-3.5 h-3.5 text-[#059669] dark:text-[#34D399]" />
              Total Footfall
            </span>
            {footfallDelta !== null ? (
              <span
                className={`inline-flex items-center gap-0.5 font-mono text-[10px] font-semibold tabular-nums ${
                  footfallDelta >= 0 ? 'text-[#0D6E47] dark:text-[#34D399]' : 'text-[#DC2626] dark:text-[#FCA5A5]'
                }`}
              >
                {footfallDelta >= 0 ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
                {footfallDelta > 0 ? `+${footfallDelta}%` : `${footfallDelta}%`}
              </span>
            ) : (
              <span className="text-[10px] font-mono text-[#617869] dark:text-[#7C9887]">Visitors</span>
            )}
          </div>

          <div className="flex items-end justify-between gap-2 w-full">
            <div>
              <div className="font-display text-xl sm:text-2xl font-bold font-mono tabular-nums text-[#0C1C12] dark:text-[#ECFDF4]">
                {(currentStats?.totalFootfall ?? 0).toLocaleString('en-IN')}
              </div>
              <div className="text-[10px] font-mono text-[#425B4B] dark:text-[#A6C0B0]">
                Avg {avgFootfallPerEvent.toLocaleString('en-IN')} / evt
              </div>
            </div>
            <MiniSparkline
              values={operationalSparklines.footfall}
              stroke="#059669"
            />
          </div>

          <div className="flex items-center justify-between gap-1.5 text-[10px] font-mono tabular-nums pt-1 border-t border-[#E2EAE3] dark:border-[#1B3124] text-[#425B4B] dark:text-[#A6C0B0] w-full">
            <span className="truncate">{footfallToSamplingPct}% sampled</span>
            <div className="inline-flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setRegionalModalMetric('footfall');
                }}
                aria-haspopup="dialog"
                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219] text-[#0D6E47] dark:text-[#34D399] font-sans font-semibold hover:border-[#0D6E47] cursor-pointer"
              >
                <MapPin className="w-2.5 h-2.5" />
                Regional
              </button>
              <span className="inline-flex items-center gap-0.5 font-sans font-semibold text-[#0D6E47] dark:text-[#34D399]">
                {activeKpiTab === 'footfall' ? 'Hide' : 'Details'}
                <ChevronRight className={`w-3 h-3 transition-transform ${activeKpiTab === 'footfall' ? 'rotate-90' : ''}`} />
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Interactive KPI Deep-Dive Panel */}
      {activeKpiTab && currentStats && (
        <div className="bg-white dark:bg-[#0F1C15] border border-[#0D6E47] dark:border-[#34D399] rounded-2xl overflow-hidden shadow-xs">
          {/* Deep-Dive Top Bar with Switcher */}
          <div className="px-4 sm:px-5 py-3.5 bg-[#FAFDFB] dark:bg-[#122219] border-b border-[#D7E2D8] dark:border-[#1F3528] flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Calculator className="w-4 h-4 text-[#0D6E47] dark:text-[#34D399] shrink-0" />
              <div>
                <h3 className="font-display text-sm font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
                  {activeKpiTab === 'cac'
                    ? 'True BTL Customer Acquisition Cost (CAC) — In-Depth Breakdown'
                    : activeKpiTab === 'sampling'
                    ? 'Sampling → Subscription Conversion Funnel & SKU Analysis'
                    : activeKpiTab === 'budget'
                    ? 'Period & Event Budget Utilization Audit'
                    : activeKpiTab === 'roi'
                    ? 'Aggregated Event ROI & Net P&L Breakdown'
                    : activeKpiTab === 'installations'
                    ? 'Total App Installations — In-Depth Acquisition Breakdown'
                    : activeKpiTab === 'recharges'
                    ? 'Total Customer Wallet Recharges — Revenue & Frequency Breakdown'
                    : activeKpiTab === 'leads'
                    ? 'Total Leads Collected — Quality & Conversion Pipeline'
                    : 'Total Stall Footfall & Visitor Engagement Velocity'}
                </h3>
                <p className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">
                  {activeKpiTab === 'cac'
                    ? 'What True BTL CAC is: (Direct Event Spend + Travel Allowance + Sample Cost) ÷ Verified New Subscriptions & Trial Purchases.'
                    : activeKpiTab === 'sampling'
                    ? 'Measures how effectively stall product tastings & walk-in engagement convert into leads, app installs, and paid subscriptions.'
                    : activeKpiTab === 'budget'
                    ? 'Compares actual direct venue/logistics/misc bills against per-event approved budgets and overall period BTL budget cap.'
                    : activeKpiTab === 'roi'
                    ? 'Tracks combined revenue (Promotional Sales + App Wallet Recharges) relative to direct event expenses and all-in field spend.'
                    : activeKpiTab === 'installations'
                    ? 'Tracks organic and field-assisted Sid\'s Farm app downloads, customer activations, and install-to-first-recharge conversion.'
                    : activeKpiTab === 'recharges'
                    ? 'Tracks Sid\'s Farm app wallet recharges logged at field stalls by interns and executives, ticket size distribution, and repeat revenue.'
                    : activeKpiTab === 'leads'
                    ? 'Measures consumer leads acquired at stalls across gated communities, gyms, and corporate offices, pipeline status, and CPL.'
                    : 'Tracks aggregate residential and retail visitor traffic intercepted by Sid\'s Farm field teams at event stalls.'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'cac', label: 'True CAC' },
                  { id: 'sampling', label: 'Sampling Conv' },
                  { id: 'budget', label: 'Budget Burn' },
                  { id: 'roi', label: 'Event ROI' },
                  { id: 'installations', label: 'Installations' },
                  { id: 'recharges', label: 'Recharges' },
                  { id: 'leads', label: 'Leads' },
                  { id: 'footfall', label: 'Footfall' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveKpiTab(tab.id)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors ${
                    activeKpiTab === tab.id
                      ? 'bg-[#0D6E47] dark:bg-[#10B981] text-white dark:text-[#04120B]'
                      : 'bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] text-[#425B4B] dark:text-[#A6C0B0] hover:border-[#0D6E47]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setRegionalModalMetric(activeKpiTab)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#0D6E47] dark:border-[#34D399] bg-white dark:bg-[#0F1C15] text-[#0D6E47] dark:text-[#34D399] text-[11px] font-semibold hover:bg-[#F3FAF5] dark:hover:bg-[#13291E] cursor-pointer"
              >
                <MapPin className="w-3 h-3" />
                Regional Modal
              </button>
              <button
                type="button"
                onClick={() => setActiveKpiTab(null)}
                aria-label="Close KPI deep dive"
                className="p-1.5 rounded-lg border border-[#D7E2D8] dark:border-[#1F3528] bg-white dark:bg-[#0F1C15] text-[#425B4B] dark:text-[#A6C0B0] hover:text-[#0C1C12] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Panel Body 1: True BTL CAC Deep Dive */}
          {activeKpiTab === 'cac' && (() => {
            const directCacInr =
              currentStats.totalVerifiedConversions > 0
                ? Math.round(currentStats.eventSpendInr / currentStats.totalVerifiedConversions)
                : null;
            const totalSpend = Math.max(1, currentStats.totalBtlSpendInr);
            const conv = currentStats.totalVerifiedConversions;
            const costComponents = [
              { label: 'Community & Venue Fees', amount: currentStats.communityFeeSpendInr, color: 'bg-[#0D6E47]' },
              { label: 'Porter & Logistics', amount: currentStats.porterSpendInr, color: 'bg-[#059669]' },
              { label: 'Misc & Setup Bills', amount: currentStats.miscSpendInr, color: 'bg-[#65A30D]' },
              { label: 'Team Travel Allowance', amount: currentStats.travelSpendInr, color: 'bg-[#D97706]' },
              {
                label: `Sample Cost (₹${Number(dataset?.budgetConfig?.sampleUnitCostInr ?? 25)} × ${currentStats.totalSamples.toLocaleString('en-IN')})`,
                amount: currentStats.sampleCostInr,
                color: 'bg-[#2563EB]',
              },
            ];
            return (
              <div className="p-4 sm:p-5 space-y-5">
                {/* Equation Summary Strip */}
                <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
                  <div className="p-3.5 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219]">
                    <div className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">All-In BTL Spend</div>
                    <div className="font-mono font-bold text-lg text-[#0C1C12] dark:text-[#ECFDF4] tabular-nums mt-0.5">
                      {formatInrCompact(currentStats.totalBtlSpendInr)}
                    </div>
                    <div className="text-[10px] text-[#617869] dark:text-[#7C9887]">Event + Travel + Samples</div>
                  </div>
                  <div className="p-3.5 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219]">
                    <div className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">Verified Conversions</div>
                    <div className="font-mono font-bold text-lg text-[#0D6E47] dark:text-[#34D399] tabular-nums mt-0.5">
                      {conv.toLocaleString('en-IN')}
                    </div>
                    <div className="text-[10px] text-[#617869] dark:text-[#7C9887]">
                      {currentStats.totalPaidRecharges} recharges · {currentStats.totalSubscriptions} subs
                    </div>
                  </div>
                  <div className="p-3.5 rounded-xl border border-[#BBF7D0] dark:border-[#1F3D2C] bg-[#F0FDF4] dark:bg-[#13291E]">
                    <div className="text-[11px] text-[#0D6E47] dark:text-[#34D399] font-semibold">True All-In CAC</div>
                    <div className="font-mono font-bold text-lg text-[#0D6E47] dark:text-[#34D399] tabular-nums mt-0.5">
                      {currentStats.trueCacInr !== null ? formatInrCompact(currentStats.trueCacInr) : '—'}
                    </div>
                    <div className="text-[10px] text-[#425B4B] dark:text-[#A6C0B0]">
                      Direct-only CAC: {directCacInr !== null ? formatInrCompact(directCacInr) : '—'}
                    </div>
                  </div>
                  <div className="p-3.5 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219]">
                    <div className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">Cost Per Lead / Install</div>
                    <div className="font-mono font-bold text-lg text-[#0C1C12] dark:text-[#ECFDF4] tabular-nums mt-0.5">
                      {currentStats.costPerLeadInr !== null ? formatInrCompact(currentStats.costPerLeadInr) : '—'}
                    </div>
                    <div className="text-[10px] text-[#617869] dark:text-[#7C9887]">
                      {currentStats.leads.length} stall leads + {currentStats.totalAppInstalls} installs
                    </div>
                  </div>
                  <div className="p-3.5 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219]">
                    <div className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0] flex items-center gap-1">
                      <UserPlus className="w-3 h-3 text-[#0D6E47] dark:text-[#34D399]" />
                      Stall Leads Collected
                    </div>
                    <div className="font-mono font-bold text-lg text-[#0C1C12] dark:text-[#ECFDF4] tabular-nums mt-0.5">
                      {currentStats.leads.length}
                    </div>
                    <div className="text-[10px] text-[#617869] dark:text-[#7C9887]">
                      {currentStats.leads.filter((l) => l.status === 'Converted').length} converted leads
                    </div>
                  </div>
                </div>

                {/* 5-Component Cost Stack + Channel Comparison */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                  <div className="lg:col-span-5 border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl p-4 space-y-3">
                    <div className="text-xs font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
                      What Makes Up Your True CAC
                    </div>
                    <div className="space-y-2.5">
                      {costComponents.map((c) => {
                        const pct = currentStats.totalBtlSpendInr > 0 ? Math.round((c.amount / totalSpend) * 100) : 0;
                        const perConv = conv > 0 ? Math.round(c.amount / conv) : null;
                        return (
                          <div key={c.label} className="space-y-1">
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="text-[#425B4B] dark:text-[#A6C0B0]">{c.label}</span>
                              <span className="font-mono font-semibold text-[#0C1C12] dark:text-[#ECFDF4] tabular-nums">
                                {formatInrCompact(c.amount)} ({pct}%)
                                {perConv !== null ? ` · ₹${perConv}/conv` : ''}
                              </span>
                            </div>
                            <div className="h-1.5 w-full rounded-full bg-[#EAF0EA] dark:bg-[#15261D] overflow-hidden">
                              <div className={`h-full rounded-full ${c.color}`} style={{ width: `${Math.min(100, pct)}%` }} />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <div className="lg:col-span-7 border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl overflow-hidden">
                    <div className="px-4 py-2.5 bg-[#FAFDFB] dark:bg-[#122219] border-b border-[#D7E2D8] dark:border-[#1F3528] flex items-center justify-between">
                      <span className="text-xs font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
                        Channel &amp; Top Event CAC Breakdown
                      </span>
                      <span className="text-[11px] text-[#617869] dark:text-[#7C9887]">
                        Click any event row to inspect details
                      </span>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-[11px]">
                        <thead className="bg-[#FAFDFB] dark:bg-[#122219] border-b border-[#D7E2D8] dark:border-[#1F3528] text-[#425B4B] dark:text-[#A6C0B0]">
                          <tr>
                            <th className="py-2 px-3 font-medium">Channel</th>
                            <th className="py-2 px-3 font-medium text-right">Events</th>
                            <th className="py-2 px-3 font-medium text-right">All-In Spend</th>
                            <th className="py-2 px-3 font-medium text-right">Conv</th>
                            <th className="py-2 px-3 font-medium text-right">True CAC</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#D7E2D8] dark:divide-[#1F3528]">
                          {channelData.map((ch) => (
                            <tr key={ch.channel}>
                              <td className="py-2 px-3 font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">{ch.channel}</td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums">{ch.events}</td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums">{formatInrCompact(ch.spendInr)}</td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums text-[#0D6E47] dark:text-[#34D399] font-semibold">{ch.conversions}</td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums font-bold">
                                {ch.cacInr !== null ? formatInrCompact(ch.cacInr) : '—'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    {matrixRows.length > 0 && (
                      <div className="border-t border-[#D7E2D8] dark:border-[#1F3528] divide-y divide-[#D7E2D8] dark:divide-[#1F3528]">
                        {[...matrixRows]
                          .filter((r) => r.cpc !== null)
                          .sort((a, b) => (a.cpc || 999999) - (b.cpc || 999999))
                          .slice(0, 4)
                          .map((r) => (
                            <button
                              key={r.id}
                              type="button"
                              onClick={() => setSelectedEventInsightId(r.id)}
                              className="w-full px-3 py-2 flex items-center justify-between gap-2 text-[11px] hover:bg-[#FAFDFB] dark:hover:bg-[#15261D] cursor-pointer"
                            >
                              <span className="truncate font-medium text-[#0C1C12] dark:text-[#ECFDF4]">
                                <span className="font-mono text-[#0D6E47] dark:text-[#34D399] mr-1.5">{r.eventCode}</span>
                                {r.eventName} ({r.locality})
                              </span>
                              <span className="font-mono tabular-nums shrink-0 text-[#0D6E47] dark:text-[#34D399] font-bold">
                                CAC {formatInrCompact(r.cpc || 0)} · {r.conversions} conv
                              </span>
                            </button>
                          ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })()}

          {/* Panel Body 2: Sampling-to-Subscription Conversion Deep Dive */}
          {activeKpiTab === 'sampling' && (() => {
            const skuStats = new Map<string, { product: string; units: number; buyers: number; revenue: number }>();
            for (const s of currentStats.sales) {
              if (s.recordType === 'sampling') continue;
              const cur = skuStats.get(s.productName) || { product: s.productName, units: 0, buyers: 0, revenue: 0 };
              cur.units += Number(s.unitsSold || 0);
              cur.buyers += Number(s.purchasersCount || 0);
              cur.revenue += Number(s.totalRevenue || 0);
              skuStats.set(s.productName, cur);
            }
            const topSkus = Array.from(skuStats.values()).sort((a, b) => b.revenue - a.revenue).slice(0, 6);
            const trialTastings = currentStats.trials.reduce((s, t) => s + Number(t.trialsCount || 0), 0);
            const trialConv = currentStats.trials.reduce((s, t) => s + Number(t.convertedCount || 0), 0);

            return (
              <div className="p-4 sm:p-5 space-y-5">
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="p-3.5 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219]">
                    <div className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">Samples / Tastings Given</div>
                    <div className="font-mono font-bold text-lg text-[#0C1C12] dark:text-[#ECFDF4] tabular-nums mt-0.5">
                      {(currentStats.tastingBase || currentStats.totalFootfall).toLocaleString('en-IN')}
                    </div>
                    <div className="text-[10px] text-[#617869] dark:text-[#7C9887]">
                      {currentStats.totalFootfall.toLocaleString('en-IN')} footfall · {trialTastings} trial logs
                    </div>
                  </div>
                  <div className="p-3.5 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219]">
                    <div className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">Leads + App Installs</div>
                    <div className="font-mono font-bold text-lg text-[#0C1C12] dark:text-[#ECFDF4] tabular-nums mt-0.5">
                      {currentStats.totalLeadsAndInstalls.toLocaleString('en-IN')}
                    </div>
                    <div className="text-[10px] text-[#617869] dark:text-[#7C9887]">
                      {currentStats.leads.length} stall leads · {currentStats.totalAppInstalls} installs
                    </div>
                  </div>
                  <div className="p-3.5 rounded-xl border border-[#BBF7D0] dark:border-[#1F3D2C] bg-[#F0FDF4] dark:bg-[#13291E]">
                    <div className="text-[11px] text-[#0D6E47] dark:text-[#34D399] font-semibold">Paid Subs &amp; Trial Orders</div>
                    <div className="font-mono font-bold text-lg text-[#0D6E47] dark:text-[#34D399] tabular-nums mt-0.5">
                      {currentStats.totalSubscriptions.toLocaleString('en-IN')}
                    </div>
                    <div className="text-[10px] text-[#425B4B] dark:text-[#A6C0B0]">
                      {currentStats.totalPaidRecharges} app recharges · {trialConv} trial orders
                    </div>
                  </div>
                  <div className="p-3.5 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219]">
                    <div className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">Farm Visit Coupons</div>
                    <div className="font-mono font-bold text-lg text-[#0C1C12] dark:text-[#ECFDF4] tabular-nums mt-0.5">
                      {currentStats.coupons.reduce((s, c) => s + Number(c.couponsCount || 0), 0)}
                    </div>
                    <div className="text-[10px] text-[#617869] dark:text-[#7C9887]">
                      {currentStats.coupons.length} families invited
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                  <div className="lg:col-span-6 border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl overflow-hidden">
                    <div className="px-4 py-2.5 bg-[#FAFDFB] dark:bg-[#122219] border-b border-[#D7E2D8] dark:border-[#1F3528] text-xs font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
                      Step-by-Step Conversion Funnel Audit
                    </div>
                    <table className="w-full text-left text-[11px]">
                      <thead className="bg-[#FAFDFB] dark:bg-[#122219] border-b border-[#D7E2D8] dark:border-[#1F3528] text-[#425B4B] dark:text-[#A6C0B0]">
                        <tr>
                          <th className="py-2 px-3 font-medium">Stage</th>
                          <th className="py-2 px-3 font-medium text-right">Count</th>
                          <th className="py-2 px-3 font-medium text-right">Step Conv %</th>
                          <th className="py-2 px-3 font-medium text-right">Drop-off</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#D7E2D8] dark:divide-[#1F3528]">
                        {funnelStages.map((st) => (
                          <tr key={st.label}>
                            <td className="py-2 px-3 font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">{st.fullLabel}</td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums font-bold">{st.value.toLocaleString('en-IN')}</td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums text-[#0D6E47] dark:text-[#34D399] font-semibold">
                              {st.stepConvPct}%
                            </td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums text-[#617869] dark:text-[#7C9887]">
                              {st.dropoffCount > 0 ? `-${st.dropoffCount.toLocaleString('en-IN')}` : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="lg:col-span-6 border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl overflow-hidden">
                    <div className="px-4 py-2.5 bg-[#FAFDFB] dark:bg-[#122219] border-b border-[#D7E2D8] dark:border-[#1F3528] text-xs font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
                      Product Conversion Leaders (From Sampling &amp; Sales)
                    </div>
                    {topSkus.length === 0 ? (
                      <div className="p-4 text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">
                        No direct SKU sales logged in this filtered window yet.
                      </div>
                    ) : (
                      <table className="w-full text-left text-[11px]">
                        <thead className="bg-[#FAFDFB] dark:bg-[#122219] border-b border-[#D7E2D8] dark:border-[#1F3528] text-[#425B4B] dark:text-[#A6C0B0]">
                          <tr>
                            <th className="py-2 px-3 font-medium">Product SKU</th>
                            <th className="py-2 px-3 font-medium text-right">Units</th>
                            <th className="py-2 px-3 font-medium text-right">Buyers</th>
                            <th className="py-2 px-3 font-medium text-right">Revenue</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#D7E2D8] dark:divide-[#1F3528]">
                          {topSkus.map((sku) => (
                            <tr key={sku.product}>
                              <td className="py-2 px-3 font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">{sku.product}</td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums">{sku.units}</td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums">{sku.buyers}</td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold text-[#0D6E47] dark:text-[#34D399]">
                                {formatInrCompact(sku.revenue)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                </div>
              </div>
            );
          })()}

          {/* Panel Body 3: Period & Event Budget Utilization Deep Dive */}
          {activeKpiTab === 'budget' && (
            <div className="p-4 sm:p-5 space-y-5">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="p-3.5 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219]">
                  <div className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">Approved Event Budgets</div>
                  <div className="font-mono font-bold text-lg text-[#0C1C12] dark:text-[#ECFDF4] tabular-nums mt-0.5">
                    {formatInrCompact(scheduledBudgetSumInr)}
                  </div>
                  <div className="text-[10px] text-[#617869] dark:text-[#7C9887]">
                    All event bills: {formatInrCompact(currentStats.eventSpendInr)} · Budgeted: {formatInrCompact(scheduledBudgetSpendInr)} ({scheduledBudgetUtilizationPct ?? 0}%)
                  </div>
                </div>
                <div className="p-3.5 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219]">
                  <div className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">Period BTL Budget Cap</div>
                  <div className="font-mono font-bold text-lg text-[#0C1C12] dark:text-[#ECFDF4] tabular-nums mt-0.5">
                    {formatInrCompact(allocatedPeriodBudgetInr)}
                  </div>
                  <div className="text-[10px] text-[#617869] dark:text-[#7C9887]">
                    All-in spend: {formatInrCompact(currentStats.totalBtlSpendInr)} ({periodBudgetUtilizationPct}%) · Trv {formatInrCompact(currentStats.travelSpendInr)} + Smp {formatInrCompact(currentStats.sampleCostInr)}
                  </div>
                </div>
                <div className="p-3.5 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219]">
                  <div className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">Remaining Cap Headroom</div>
                  <div
                    className={`font-mono font-bold text-lg tabular-nums mt-0.5 ${
                      allocatedPeriodBudgetInr - currentStats.totalBtlSpendInr >= 0
                        ? 'text-[#0D6E47] dark:text-[#34D399]'
                        : 'text-[#DC2626] dark:text-[#FCA5A5]'
                    }`}
                  >
                    {formatInrCompact(Math.abs(allocatedPeriodBudgetInr - currentStats.totalBtlSpendInr))}
                  </div>
                  <div className="text-[10px] text-[#617869] dark:text-[#7C9887]">
                    {allocatedPeriodBudgetInr - currentStats.totalBtlSpendInr >= 0 ? 'Remaining under cap' : 'Over period cap'}
                  </div>
                </div>
                <div className="p-3.5 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219] flex flex-col justify-between gap-2">
                  <div>
                    <div className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">Bill &amp; Slip Audit</div>
                    <div className="font-mono font-bold text-lg text-[#0C1C12] dark:text-[#ECFDF4] tabular-nums mt-0.5">
                      {currentStats.slipsAuditCount} / {currentStats.filteredEvents.length}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowBudgetEditor(true)}
                    className="text-[11px] font-semibold text-[#0D6E47] dark:text-[#34D399] hover:underline text-left cursor-pointer"
                  >
                    Configure Budget &amp; Sample Cost →
                  </button>
                </div>
              </div>

              <div className="border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl overflow-hidden">
                <div className="px-4 py-2.5 bg-[#FAFDFB] dark:bg-[#122219] border-b border-[#D7E2D8] dark:border-[#1F3528] flex items-center justify-between">
                  <span className="text-xs font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
                    Event-by-Event Budget vs. Actual Expense Audit
                  </span>
                  <span className="text-[11px] text-[#617869] dark:text-[#7C9887]">
                    Click an event to inspect bills, Porter logistics &amp; slips
                  </span>
                </div>
                {matrixRows.length === 0 ? (
                  <div className="p-4 text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">
                    No events recorded in the current filter window.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-[11px]">
                      <thead className="bg-[#FAFDFB] dark:bg-[#122219] border-b border-[#D7E2D8] dark:border-[#1F3528] text-[#425B4B] dark:text-[#A6C0B0]">
                        <tr>
                          <th className="py-2 px-3 font-medium">Event</th>
                          <th className="py-2 px-3 font-medium text-right">Budget</th>
                          <th className="py-2 px-3 font-medium text-right">Venue Fee</th>
                          <th className="py-2 px-3 font-medium text-right">Porter</th>
                          <th className="py-2 px-3 font-medium text-right">Direct Total</th>
                          <th className="py-2 px-3 font-medium text-right">Travel+Smp</th>
                          <th className="py-2 px-3 font-medium text-right">Variance</th>
                          <th className="py-2 px-3 font-medium text-right">Slips</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#D7E2D8] dark:divide-[#1F3528]">
                        {matrixRows.slice(0, 10).map((ev) => {
                          const variance = ev.budgetInr > 0 ? ev.budgetInr - ev.directSpendInr : null;
                          return (
                            <tr
                              key={ev.id}
                              onClick={() => setSelectedEventInsightId(ev.id)}
                              className="hover:bg-[#FAFDFB] dark:hover:bg-[#15261D] cursor-pointer"
                            >
                              <td className="py-2 px-3">
                                <span className="font-mono text-[#0D6E47] dark:text-[#34D399] mr-1.5">{ev.eventCode}</span>
                                <span className="font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">{ev.eventName}</span>
                              </td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums">
                                {ev.budgetInr > 0 ? formatInrCompact(ev.budgetInr) : '—'}
                              </td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums">{formatInrCompact(ev.communityFeeInr)}</td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums">{formatInrCompact(ev.porterCostInr)}</td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold">{formatInrCompact(ev.directSpendInr)}</td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums text-[#617869] dark:text-[#7C9887]">
                                {formatInrCompact(ev.travelInr + ev.sampleCostInr)}
                              </td>
                              <td
                                className={`py-2 px-3 text-right font-mono tabular-nums font-semibold ${
                                  variance === null
                                    ? 'text-[#617869]'
                                    : variance >= 0
                                    ? 'text-[#0D6E47] dark:text-[#34D399]'
                                    : 'text-[#DC2626] dark:text-[#FCA5A5]'
                                }`}
                              >
                                {variance === null ? '—' : variance >= 0 ? `+${formatInrCompact(variance)}` : `-${formatInrCompact(Math.abs(variance))}`}
                              </td>
                              <td className="py-2 px-3 text-right font-mono">
                                {ev.hasSlips ? (
                                  <span className="text-[#0D6E47] dark:text-[#34D399] font-semibold">Verified</span>
                                ) : (
                                  <span className="text-[#B45309] dark:text-[#FBBF24]">Pending</span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Panel Body 4: Aggregated Event ROI Deep Dive */}
          {activeKpiTab === 'roi' && (
            <div className="p-4 sm:p-5 space-y-5">
              <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
                <div className="p-3.5 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219]">
                  <div className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">Direct Product Sales</div>
                  <div className="font-mono font-bold text-lg text-[#0C1C12] dark:text-[#ECFDF4] tabular-nums mt-0.5">
                    {formatInrCompact(currentStats.totalSalesRevenue)}
                  </div>
                  <div className="text-[10px] text-[#617869] dark:text-[#7C9887]">Stall promo &amp; orders</div>
                </div>
                <div className="p-3.5 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219]">
                  <div className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">App Wallet Recharges</div>
                  <div className="font-mono font-bold text-lg text-[#0D6E47] dark:text-[#34D399] tabular-nums mt-0.5">
                    {formatInrCompact(currentStats.totalRechargeRevenue)}
                  </div>
                  <div className="text-[10px] text-[#617869] dark:text-[#7C9887]">{currentStats.totalPaidRecharges} paid subscriptions</div>
                </div>
                <div className="p-3.5 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219]">
                  <div className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">Direct Event ROI</div>
                  <div
                    className={`font-mono font-bold text-lg tabular-nums mt-0.5 ${
                      directRoiOverallPct >= 0
                        ? 'text-[#0D6E47] dark:text-[#34D399]'
                        : 'text-[#DC2626] dark:text-[#FCA5A5]'
                    }`}
                  >
                    {directRoiOverallPct >= 0 ? `+${directRoiOverallPct}%` : `${directRoiOverallPct}%`}
                  </div>
                  <div className="text-[10px] text-[#617869] dark:text-[#7C9887]">vs Direct spend {formatShortInr(currentStats.eventSpendInr)}</div>
                </div>
                <div className="p-3.5 rounded-xl border border-[#BBF7D0] dark:border-[#1F3D2C] bg-[#F0FDF4] dark:bg-[#13291E]">
                  <div className="text-[11px] text-[#0D6E47] dark:text-[#34D399] font-semibold">All-In Net ROI</div>
                  <div
                    className={`font-mono font-bold text-lg tabular-nums mt-0.5 ${
                      netRoiOverallPct >= 0
                        ? 'text-[#0D6E47] dark:text-[#34D399]'
                        : 'text-[#DC2626] dark:text-[#FCA5A5]'
                    }`}
                  >
                    {netRoiOverallPct >= 0 ? `+${netRoiOverallPct}%` : `${netRoiOverallPct}%`}
                  </div>
                  <div className="text-[10px] text-[#425B4B] dark:text-[#A6C0B0]">vs All-In {formatShortInr(currentStats.totalBtlSpendInr)}</div>
                </div>
                <div className="p-3.5 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219]">
                  <div className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">Net Contribution (P&amp;L)</div>
                  <div
                    className={`font-mono font-bold text-lg tabular-nums mt-0.5 ${
                      netReturnInr >= 0
                        ? 'text-[#0D6E47] dark:text-[#34D399]'
                        : 'text-[#DC2626] dark:text-[#FCA5A5]'
                    }`}
                  >
                    {netReturnInr >= 0 ? `+${formatInrCompact(netReturnInr)}` : `-${formatInrCompact(Math.abs(netReturnInr))}`}
                  </div>
                  <div className="text-[10px] text-[#617869] dark:text-[#7C9887]">Rev minus All-In Spend</div>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                <div className="lg:col-span-5 border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl overflow-hidden">
                  <div className="px-4 py-2.5 bg-[#FAFDFB] dark:bg-[#122219] border-b border-[#D7E2D8] dark:border-[#1F3528] text-xs font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
                    ROI by Activation Channel
                  </div>
                  <table className="w-full text-left text-[11px]">
                    <thead className="bg-[#FAFDFB] dark:bg-[#122219] border-b border-[#D7E2D8] dark:border-[#1F3528] text-[#425B4B] dark:text-[#A6C0B0]">
                      <tr>
                        <th className="py-2 px-3 font-medium">Channel</th>
                        <th className="py-2 px-3 font-medium text-right">Spend</th>
                        <th className="py-2 px-3 font-medium text-right">Revenue</th>
                        <th className="py-2 px-3 font-medium text-right">ROI %</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#D7E2D8] dark:divide-[#1F3528]">
                      {channelData.map((ch) => (
                        <tr key={ch.channel}>
                          <td className="py-2 px-3 font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">{ch.channel}</td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums">{formatInrCompact(ch.spendInr)}</td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums text-[#0D6E47] dark:text-[#34D399] font-semibold">
                            {formatInrCompact(ch.revenueInr)}
                          </td>
                          <td
                            className={`py-2 px-3 text-right font-mono tabular-nums font-bold ${
                              ch.roiPct >= 0 ? 'text-[#0D6E47] dark:text-[#34D399]' : 'text-[#DC2626] dark:text-[#FCA5A5]'
                            }`}
                          >
                            {ch.roiPct >= 0 ? `+${ch.roiPct}%` : `${ch.roiPct}%`}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="lg:col-span-7 border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl overflow-hidden">
                  <div className="px-4 py-2.5 bg-[#FAFDFB] dark:bg-[#122219] border-b border-[#D7E2D8] dark:border-[#1F3528] flex items-center justify-between">
                    <span className="text-xs font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
                      Event P&amp;L Leaderboard (Click Event for Full Summary)
                    </span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-[11px]">
                      <thead className="bg-[#FAFDFB] dark:bg-[#122219] border-b border-[#D7E2D8] dark:border-[#1F3528] text-[#425B4B] dark:text-[#A6C0B0]">
                        <tr>
                          <th className="py-2 px-3 font-medium">Event</th>
                          <th className="py-2 px-3 font-medium text-right">All-In Cost</th>
                          <th className="py-2 px-3 font-medium text-right">Combined Rev</th>
                          <th className="py-2 px-3 font-medium text-right">Net P&amp;L</th>
                          <th className="py-2 px-3 font-medium text-right">ROI %</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#D7E2D8] dark:divide-[#1F3528]">
                        {[...matrixRows]
                          .sort((a, b) => b.netRoiPct - a.netRoiPct)
                          .slice(0, 6)
                          .map((ev) => {
                            const netPnl = ev.revenueInr - ev.totalCost;
                            return (
                              <tr
                                key={ev.id}
                                onClick={() => setSelectedEventInsightId(ev.id)}
                                className="hover:bg-[#FAFDFB] dark:hover:bg-[#15261D] cursor-pointer"
                              >
                                <td className="py-2 px-3">
                                  <span className="font-mono text-[#0D6E47] dark:text-[#34D399] mr-1.5">{ev.eventCode}</span>
                                  <span className="font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">{ev.eventName}</span>
                                </td>
                                <td className="py-2 px-3 text-right font-mono tabular-nums">{formatInrCompact(ev.totalCost)}</td>
                                <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold">{formatInrCompact(ev.revenueInr)}</td>
                                <td
                                  className={`py-2 px-3 text-right font-mono tabular-nums font-semibold ${
                                    netPnl >= 0 ? 'text-[#0D6E47] dark:text-[#34D399]' : 'text-[#DC2626] dark:text-[#FCA5A5]'
                                  }`}
                                >
                                  {netPnl >= 0 ? `+${formatInrCompact(netPnl)}` : `-${formatInrCompact(Math.abs(netPnl))}`}
                                </td>
                                <td
                                  className={`py-2 px-3 text-right font-mono tabular-nums font-bold ${
                                    ev.netRoiPct >= 0 ? 'text-[#0D6E47] dark:text-[#34D399]' : 'text-[#DC2626] dark:text-[#FCA5A5]'
                                  }`}
                                >
                                  {ev.netRoiPct >= 0 ? `+${ev.netRoiPct}%` : `${ev.netRoiPct}%`}
                                </td>
                              </tr>
                            );
                          })}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Panel Body 5: Total Installations Deep Dive */}
          {activeKpiTab === 'installations' && (() => {
            const installsPerChannel = channelData.map((ch) => {
              const evs = currentStats.filteredEvents.filter(
                (e) => mapEventCategoryBucket(e.category) === ch.channel
              );
              const installs = evs.reduce(
                (sum, e) => sum + (currentStats.eventConversionStats.get(e.id)?.installsCount || 0),
                0
              );
              return { channel: ch.channel, installs };
            });

            const topInstallMembers = [...memberActivityRoster]
              .filter((m) => m.appInstallsCount > 0)
              .sort((a, b) => b.appInstallsCount - a.appInstallsCount)
              .slice(0, 6);

            const topInstallEvents = [...matrixRows]
              .map((r) => ({
                id: r.id,
                eventCode: r.eventCode,
                eventName: r.eventName,
                locality: r.locality,
                category: r.category,
                leadExecutive: r.leadExecutive,
                installs: currentStats.eventConversionStats.get(r.id)?.installsCount || 0,
              }))
              .filter((e) => e.installs > 0)
              .sort((a, b) => b.installs - a.installs)
              .slice(0, 5);

            return (
              <div className="p-4 sm:p-5 space-y-5">
                {/* 4-Card Metric Summary */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="p-3.5 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219]">
                    <div className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0] flex items-center gap-1.5">
                      <Smartphone className="w-3.5 h-3.5 text-[#0D6E47] dark:text-[#34D399]" />
                      Total App Installations
                    </div>
                    <div className="font-mono font-bold text-lg text-[#0C1C12] dark:text-[#ECFDF4] tabular-nums mt-0.5">
                      {currentStats.totalAppInstalls.toLocaleString('en-IN')}
                    </div>
                    <div className="text-[10px] text-[#617869] dark:text-[#7C9887]">Verified field downloads</div>
                  </div>
                  <div className="p-3.5 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219]">
                    <div className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">Install / Footfall Ratio</div>
                    <div className="font-mono font-bold text-lg text-[#0D6E47] dark:text-[#34D399] tabular-nums mt-0.5">
                      {currentStats.totalFootfall > 0
                        ? `${((currentStats.totalAppInstalls / currentStats.totalFootfall) * 100).toFixed(1)}%`
                        : '0%'}
                    </div>
                    <div className="text-[10px] text-[#617869] dark:text-[#7C9887]">
                      of {currentStats.totalFootfall.toLocaleString('en-IN')} stall visitors
                    </div>
                  </div>
                  <div className="p-3.5 rounded-xl border border-[#BBF7D0] dark:border-[#1F3D2C] bg-[#F0FDF4] dark:bg-[#13291E]">
                    <div className="text-[11px] text-[#0D6E47] dark:text-[#34D399] font-semibold">Install → Recharge Conv</div>
                    <div className="font-mono font-bold text-lg text-[#0D6E47] dark:text-[#34D399] tabular-nums mt-0.5">
                      {installToRechargeConvPct}%
                    </div>
                    <div className="text-[10px] text-[#425B4B] dark:text-[#A6C0B0]">
                      {currentStats.totalPaidRecharges} paid subscribers
                    </div>
                  </div>
                  <div className="p-3.5 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219]">
                    <div className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">Cost Per Installation</div>
                    <div className="font-mono font-bold text-lg text-[#0C1C12] dark:text-[#ECFDF4] tabular-nums mt-0.5">
                      {currentStats.totalAppInstalls > 0
                        ? formatInrCompact(currentStats.totalBtlSpendInr / currentStats.totalAppInstalls)
                        : '—'}
                    </div>
                    <div className="text-[10px] text-[#617869] dark:text-[#7C9887]">All-In BTL spend basis</div>
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                  {/* Left: Installs by Venue Category */}
                  <div className="lg:col-span-6 border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
                        Installations by Activation Channel
                      </span>
                      <span className="text-[11px] font-mono text-[#0D6E47] dark:text-[#34D399]">
                        {currentStats.totalAppInstalls} installs total
                      </span>
                    </div>
                    <div className="space-y-3">
                      {installsPerChannel.map((ch) => {
                        const pct = currentStats.totalAppInstalls > 0
                          ? Math.round((ch.installs / currentStats.totalAppInstalls) * 100)
                          : 0;
                        return (
                          <div key={ch.channel} className="space-y-1">
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="font-medium text-[#0C1C12] dark:text-[#ECFDF4]">{ch.channel}</span>
                              <span className="font-mono font-semibold tabular-nums text-[#425B4B] dark:text-[#A6C0B0]">
                                {ch.installs} ({pct}%)
                              </span>
                            </div>
                            <div className="h-2 w-full rounded-full bg-[#EAF0EA] dark:bg-[#15261D] overflow-hidden">
                              <div
                                className="h-full rounded-full bg-[#0D6E47] dark:bg-[#10B981]"
                                style={{ width: `${Math.min(100, pct)}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Right: Top Field Members & Interns Driving App Installs */}
                  <div className="lg:col-span-6 border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl overflow-hidden">
                    <div className="px-4 py-2.5 bg-[#FAFDFB] dark:bg-[#122219] border-b border-[#D7E2D8] dark:border-[#1F3528] flex items-center justify-between">
                      <span className="text-xs font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
                        Top Field Members &amp; Interns Driving Installs
                      </span>
                      <span className="text-[11px] text-[#617869] dark:text-[#7C9887]">
                        Click to inspect member
                      </span>
                    </div>
                    <div className="divide-y divide-[#D7E2D8] dark:divide-[#1F3528]">
                      {topInstallMembers.length === 0 ? (
                        <div className="p-4 text-center text-[#617869]">No individual install records logged yet</div>
                      ) : (
                        topInstallMembers.map((m) => (
                          <button
                            key={m.name}
                            type="button"
                            onClick={() => setInspectedTeamMember(m)}
                            className="w-full px-4 py-2.5 flex items-center justify-between gap-3 hover:bg-[#FAFDFB] dark:hover:bg-[#15261D] text-left cursor-pointer transition-colors"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="font-semibold text-[#0C1C12] dark:text-[#ECFDF4] truncate">{m.name}</span>
                              <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[#E8F5ED] dark:bg-[#153021] text-[#0D6E47] dark:text-[#34D399] shrink-0">
                                {m.memberTier === 'Intern' ? 'Intern' : 'Executive'}
                              </span>
                            </div>
                            <div className="flex items-center gap-3 shrink-0">
                              <span className="font-mono text-xs font-bold text-[#0D6E47] dark:text-[#34D399] tabular-nums">
                                {m.appInstallsCount} installs
                              </span>
                              <ChevronRight className="w-3.5 h-3.5 text-[#617869]" />
                            </div>
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                </div>

                {/* Top Events Producing Installs */}
                {topInstallEvents.length > 0 && (
                  <div className="border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl overflow-hidden">
                    <div className="px-4 py-2.5 bg-[#FAFDFB] dark:bg-[#122219] border-b border-[#D7E2D8] dark:border-[#1F3528] text-xs font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
                      Top Events Producing App Downloads
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-[11px]">
                        <thead className="bg-[#FAFDFB] dark:bg-[#122219] border-b border-[#D7E2D8] dark:border-[#1F3528] text-[#425B4B] dark:text-[#A6C0B0]">
                          <tr>
                            <th className="py-2 px-3 font-medium">Event Code &amp; Name</th>
                            <th className="py-2 px-3 font-medium">Category</th>
                            <th className="py-2 px-3 font-medium">Locality</th>
                            <th className="py-2 px-3 font-medium">Lead Executive</th>
                            <th className="py-2 px-3 font-medium text-right">App Installs</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#D7E2D8] dark:divide-[#1F3528]">
                          {topInstallEvents.map((ev) => (
                            <tr
                              key={ev.id}
                              onClick={() => setSelectedEventInsightId(ev.id)}
                              className="hover:bg-[#FAFDFB] dark:hover:bg-[#15261D] cursor-pointer"
                            >
                              <td className="py-2 px-3">
                                <span className="font-mono text-[#0D6E47] dark:text-[#34D399] mr-1.5">{ev.eventCode}</span>
                                <span className="font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">{ev.eventName}</span>
                              </td>
                              <td className="py-2 px-3 text-[#425B4B] dark:text-[#A6C0B0]">{ev.category}</td>
                              <td className="py-2 px-3 text-[#425B4B] dark:text-[#A6C0B0]">{ev.locality}</td>
                              <td className="py-2 px-3 text-[#425B4B] dark:text-[#A6C0B0]">{ev.leadExecutive}</td>
                              <td className="py-2 px-3 text-right font-mono font-bold text-[#0D6E47] dark:text-[#34D399] tabular-nums">
                                {ev.installs}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            );
          })()}

          {/* Panel Body 6: Total Recharges Deep Dive */}
          {activeKpiTab === 'recharges' && (() => {
            const tiers = [
              { label: '₹100 to ₹499 (Trial Wallet)', min: 100, max: 499, color: 'bg-[#65A30D]' },
              { label: '₹500 to ₹999 (Weekly Delivery)', min: 500, max: 999, color: 'bg-[#0D6E47]' },
              { label: '₹1,000+ (Monthly Sub)', min: 1000, max: Infinity, color: 'bg-[#059669]' },
            ];

            const tierCounts = tiers.map((t) => {
              const matched = currentStats.recharges.filter((r) => {
                const amt = Number(r.rechargeAmount || 0);
                return amt >= t.min && amt <= t.max;
              });
              const sum = matched.reduce((s, r) => s + Number(r.rechargeAmount || 0), 0);
              return { ...t, count: matched.length, sum };
            });

            const topRechargeMembers = [...memberActivityRoster]
              .filter((m) => m.rechargesCount > 0)
              .sort((a, b) => b.rechargeAmount - a.rechargeAmount || b.rechargesCount - a.rechargesCount)
              .slice(0, 6);

            const recentRechargesList = currentStats.recharges.slice(-8).reverse();

            return (
              <div className="p-4 sm:p-5 space-y-5">
                {/* 4-Card Metric Summary */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="p-3.5 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219]">
                    <div className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0] flex items-center gap-1.5">
                      <Zap className="w-3.5 h-3.5 text-[#D97706] dark:text-[#FBBF24]" />
                      Total Recharges Count
                    </div>
                    <div className="font-mono font-bold text-lg text-[#0C1C12] dark:text-[#ECFDF4] tabular-nums mt-0.5">
                      {currentStats.totalPaidRecharges.toLocaleString('en-IN')}
                    </div>
                    <div className="text-[10px] text-[#617869] dark:text-[#7C9887]">Field wallet activations</div>
                  </div>
                  <div className="p-3.5 rounded-xl border border-[#BBF7D0] dark:border-[#1F3D2C] bg-[#F0FDF4] dark:bg-[#13291E]">
                    <div className="text-[11px] text-[#0D6E47] dark:text-[#34D399] font-semibold">Total Recharge Revenue</div>
                    <div className="font-mono font-bold text-lg text-[#0D6E47] dark:text-[#34D399] tabular-nums mt-0.5">
                      {formatInrCompact(currentStats.totalRechargeRevenue)}
                    </div>
                    <div className="text-[10px] text-[#425B4B] dark:text-[#A6C0B0]">
                      {currentStats.totalCombinedRevenue > 0
                        ? `${Math.round((currentStats.totalRechargeRevenue / currentStats.totalCombinedRevenue) * 100)}% of total revenue`
                        : ''}
                    </div>
                  </div>
                  <div className="p-3.5 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219]">
                    <div className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">Average Ticket Size</div>
                    <div className="font-mono font-bold text-lg text-[#0C1C12] dark:text-[#ECFDF4] tabular-nums mt-0.5">
                      {formatInrCompact(avgRechargeTicketInr)}
                    </div>
                    <div className="text-[10px] text-[#617869] dark:text-[#7C9887]">Per recharge transaction</div>
                  </div>
                  <div className="p-3.5 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219]">
                    <div className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">Avg Recharges / Event</div>
                    <div className="font-mono font-bold text-lg text-[#0C1C12] dark:text-[#ECFDF4] tabular-nums mt-0.5">
                      {currentStats.filteredEvents.length > 0
                        ? (currentStats.totalPaidRecharges / currentStats.filteredEvents.length).toFixed(1)
                        : '0'}
                    </div>
                    <div className="text-[10px] text-[#617869] dark:text-[#7C9887]">
                      across {currentStats.filteredEvents.length} events
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                  {/* Left: Recharge Amount Buckets */}
                  <div className="lg:col-span-5 border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl p-4 space-y-3">
                    <div className="text-xs font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
                      Recharge Amount Distribution
                    </div>
                    <div className="space-y-3">
                      {tierCounts.map((tc) => {
                        const pct = currentStats.totalPaidRecharges > 0
                          ? Math.round((tc.count / currentStats.totalPaidRecharges) * 100)
                          : 0;
                        return (
                          <div key={tc.label} className="space-y-1">
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="text-[#425B4B] dark:text-[#A6C0B0]">{tc.label}</span>
                              <span className="font-mono font-semibold text-[#0C1C12] dark:text-[#ECFDF4] tabular-nums">
                                {tc.count} subs ({formatInrCompact(tc.sum)})
                              </span>
                            </div>
                            <div className="h-2 w-full rounded-full bg-[#EAF0EA] dark:bg-[#15261D] overflow-hidden">
                              <div className={`h-full rounded-full ${tc.color}`} style={{ width: `${Math.min(100, pct)}%` }} />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Right: Interns & Executives Leading Recharges */}
                  <div className="lg:col-span-7 border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl overflow-hidden">
                    <div className="px-4 py-2.5 bg-[#FAFDFB] dark:bg-[#122219] border-b border-[#D7E2D8] dark:border-[#1F3528] flex items-center justify-between">
                      <span className="text-xs font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
                        Top Field Members by Wallet Recharges
                      </span>
                      <span className="text-[11px] text-[#617869] dark:text-[#7C9887]">
                        Track which intern &amp; executive clears recharge targets
                      </span>
                    </div>
                    <div className="divide-y divide-[#D7E2D8] dark:divide-[#1F3528]">
                      {topRechargeMembers.length === 0 ? (
                        <div className="p-4 text-center text-[#617869]">No recharge entries recorded yet</div>
                      ) : (
                        topRechargeMembers.map((m) => (
                          <button
                            key={m.name}
                            type="button"
                            onClick={() => setInspectedTeamMember(m)}
                            className="w-full px-4 py-2.5 flex items-center justify-between gap-3 hover:bg-[#FAFDFB] dark:hover:bg-[#15261D] text-left cursor-pointer transition-colors"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="font-semibold text-[#0C1C12] dark:text-[#ECFDF4] truncate">{m.name}</span>
                              <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[#E8F5ED] dark:bg-[#153021] text-[#0D6E47] dark:text-[#34D399] shrink-0">
                                {m.memberTier === 'Intern' ? 'Intern' : 'Executive'}
                              </span>
                            </div>
                            <div className="flex items-center gap-4 shrink-0">
                              <span className="font-mono text-xs font-bold text-[#0D6E47] dark:text-[#34D399] tabular-nums">
                                {m.rechargesCount} recharges ({formatInrCompact(m.rechargeAmount)})
                              </span>
                              <ChevronRight className="w-3.5 h-3.5 text-[#617869]" />
                            </div>
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                </div>

                {/* Recent Recharges Log */}
                {recentRechargesList.length > 0 && (
                  <div className="border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl overflow-hidden">
                    <div className="px-4 py-2.5 bg-[#FAFDFB] dark:bg-[#122219] border-b border-[#D7E2D8] dark:border-[#1F3528] text-xs font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
                      Recent Verified App Recharges
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-[11px]">
                        <thead className="bg-[#FAFDFB] dark:bg-[#122219] border-b border-[#D7E2D8] dark:border-[#1F3528] text-[#425B4B] dark:text-[#A6C0B0]">
                          <tr>
                            <th className="py-2 px-3 font-medium">Customer</th>
                            <th className="py-2 px-3 font-medium">Recorded By</th>
                            <th className="py-2 px-3 font-medium">Date</th>
                            <th className="py-2 px-3 font-medium text-right">Recharge Amount</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#D7E2D8] dark:divide-[#1F3528]">
                          {recentRechargesList.map((r) => (
                            <tr key={r.id} className="hover:bg-[#FAFDFB] dark:hover:bg-[#15261D]">
                              <td className="py-2 px-3">
                                <span className="font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">{r.customerName || 'Subscriber'}</span>
                                {r.mobileMasked && <span className="text-[#617869] dark:text-[#7C9887] ml-1.5 font-mono">({r.mobileMasked})</span>}
                              </td>
                              <td className="py-2 px-3 text-[#425B4B] dark:text-[#A6C0B0] font-medium">{r.recordedByName || 'Field Team'}</td>
                              <td className="py-2 px-3 font-mono text-[#617869] dark:text-[#7C9887]">{r.rechargeDate || '—'}</td>
                              <td className="py-2 px-3 text-right font-mono font-bold text-[#0D6E47] dark:text-[#34D399] tabular-nums">
                                {formatInrCompact(r.rechargeAmount || 0)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            );
          })()}

          {/* Panel Body 7: Total Leads Deep Dive */}
          {activeKpiTab === 'leads' && (() => {
            const statusCounts = [
              { status: 'New', count: currentStats.leads.filter((l) => l.status === 'New').length, color: 'bg-[#2563EB]' },
              { status: 'Contacted', count: currentStats.leads.filter((l) => l.status === 'Contacted').length, color: 'bg-[#D97706]' },
              { status: 'Converted', count: currentStats.leads.filter((l) => l.status === 'Converted').length, color: 'bg-[#0D6E47]' },
              { status: 'Dropped', count: currentStats.leads.filter((l) => l.status === 'Dropped').length, color: 'bg-[#DC2626]' },
            ];

            const topLeadMembers = [...memberActivityRoster]
              .filter((m) => m.leadsCount > 0)
              .sort((a, b) => b.leadsCount - a.leadsCount)
              .slice(0, 6);

            return (
              <div className="p-4 sm:p-5 space-y-5">
                {/* 4-Card Metric Summary */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="p-3.5 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219]">
                    <div className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0] flex items-center gap-1.5">
                      <UserPlus className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#60A5FA]" />
                      Total Leads Collected
                    </div>
                    <div className="font-mono font-bold text-lg text-[#0C1C12] dark:text-[#ECFDF4] tabular-nums mt-0.5">
                      {currentStats.leads.length.toLocaleString('en-IN')}
                    </div>
                    <div className="text-[10px] text-[#617869] dark:text-[#7C9887]">Prospect contact records</div>
                  </div>
                  <div className="p-3.5 rounded-xl border border-[#BBF7D0] dark:border-[#1F3D2C] bg-[#F0FDF4] dark:bg-[#13291E]">
                    <div className="text-[11px] text-[#0D6E47] dark:text-[#34D399] font-semibold">Converted Leads</div>
                    <div className="font-mono font-bold text-lg text-[#0D6E47] dark:text-[#34D399] tabular-nums mt-0.5">
                      {currentStats.leads.filter((l) => l.status === 'Converted').length}
                    </div>
                    <div className="text-[10px] text-[#425B4B] dark:text-[#A6C0B0]">
                      {currentStats.leads.length > 0
                        ? `${Math.round((currentStats.leads.filter((l) => l.status === 'Converted').length / currentStats.leads.length) * 100)}% lead conversion rate`
                        : '0%'}
                    </div>
                  </div>
                  <div className="p-3.5 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219]">
                    <div className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">Cost Per Lead (CPL)</div>
                    <div className="font-mono font-bold text-lg text-[#0C1C12] dark:text-[#ECFDF4] tabular-nums mt-0.5">
                      {currentStats.costPerLeadInr !== null ? formatInrCompact(currentStats.costPerLeadInr) : '—'}
                    </div>
                    <div className="text-[10px] text-[#617869] dark:text-[#7C9887]">All-In BTL spend ÷ leads</div>
                  </div>
                  <div className="p-3.5 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219]">
                    <div className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">Avg Leads / Event</div>
                    <div className="font-mono font-bold text-lg text-[#0C1C12] dark:text-[#ECFDF4] tabular-nums mt-0.5">
                      {currentStats.filteredEvents.length > 0
                        ? (currentStats.leads.length / currentStats.filteredEvents.length).toFixed(1)
                        : '0'}
                    </div>
                    <div className="text-[10px] text-[#617869] dark:text-[#7C9887]">
                      across {currentStats.filteredEvents.length} events
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                  {/* Left: Lead Status Pipeline */}
                  <div className="lg:col-span-5 border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl p-4 space-y-3">
                    <div className="text-xs font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
                      Lead Qualification Pipeline
                    </div>
                    <div className="space-y-3">
                      {statusCounts.map((sc) => {
                        const pct = currentStats.leads.length > 0
                          ? Math.round((sc.count / currentStats.leads.length) * 100)
                          : 0;
                        return (
                          <div key={sc.status} className="space-y-1">
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="text-[#425B4B] dark:text-[#A6C0B0]">{sc.status}</span>
                              <span className="font-mono font-semibold text-[#0C1C12] dark:text-[#ECFDF4] tabular-nums">
                                {sc.count} ({pct}%)
                              </span>
                            </div>
                            <div className="h-2 w-full rounded-full bg-[#EAF0EA] dark:bg-[#15261D] overflow-hidden">
                              <div className={`h-full rounded-full ${sc.color}`} style={{ width: `${Math.min(100, pct)}%` }} />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Right: Field Members Leading Lead Generation */}
                  <div className="lg:col-span-7 border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl overflow-hidden">
                    <div className="px-4 py-2.5 bg-[#FAFDFB] dark:bg-[#122219] border-b border-[#D7E2D8] dark:border-[#1F3528] flex items-center justify-between">
                      <span className="text-xs font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
                        Top Field Members &amp; Interns by Leads Acquired
                      </span>
                      <span className="text-[11px] text-[#617869] dark:text-[#7C9887]">
                        Track who cleared lead targets
                      </span>
                    </div>
                    <div className="divide-y divide-[#D7E2D8] dark:divide-[#1F3528]">
                      {topLeadMembers.length === 0 ? (
                        <div className="p-4 text-center text-[#617869]">No lead records logged yet</div>
                      ) : (
                        topLeadMembers.map((m) => (
                          <button
                            key={m.name}
                            type="button"
                            onClick={() => setInspectedTeamMember(m)}
                            className="w-full px-4 py-2.5 flex items-center justify-between gap-3 hover:bg-[#FAFDFB] dark:hover:bg-[#15261D] text-left cursor-pointer transition-colors"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="font-semibold text-[#0C1C12] dark:text-[#ECFDF4] truncate">{m.name}</span>
                              <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[#E8F5ED] dark:bg-[#153021] text-[#0D6E47] dark:text-[#34D399] shrink-0">
                                {m.memberTier === 'Intern' ? 'Intern' : 'Executive'}
                              </span>
                            </div>
                            <div className="flex items-center gap-4 shrink-0">
                              <span className="font-mono text-xs font-bold text-[#0D6E47] dark:text-[#34D399] tabular-nums">
                                {m.leadsCount} leads taken
                              </span>
                              <ChevronRight className="w-3.5 h-3.5 text-[#617869]" />
                            </div>
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })()}

          {/* Panel Body 8: Total Footfall Deep Dive */}
          {activeKpiTab === 'footfall' && (() => {
            const footfallByCategory = channelData.map((ch) => ({
              category: ch.channel,
              footfall: ch.footfall,
              events: ch.events,
              avgPerEvent: ch.events > 0 ? Math.round(ch.footfall / ch.events) : 0,
            }));

            const topFootfallEvents = [...matrixRows]
              .sort((a, b) => b.footfall - a.footfall)
              .slice(0, 6);

            return (
              <div className="p-4 sm:p-5 space-y-5">
                {/* 4-Card Metric Summary */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="p-3.5 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219]">
                    <div className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0] flex items-center gap-1.5">
                      <Users className="w-3.5 h-3.5 text-[#059669] dark:text-[#34D399]" />
                      Total Footfall
                    </div>
                    <div className="font-mono font-bold text-lg text-[#0C1C12] dark:text-[#ECFDF4] tabular-nums mt-0.5">
                      {currentStats.totalFootfall.toLocaleString('en-IN')}
                    </div>
                    <div className="text-[10px] text-[#617869] dark:text-[#7C9887]">Verified stall visitors</div>
                  </div>
                  <div className="p-3.5 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219]">
                    <div className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">Avg Footfall per Event</div>
                    <div className="font-mono font-bold text-lg text-[#0C1C12] dark:text-[#ECFDF4] tabular-nums mt-0.5">
                      {avgFootfallPerEvent.toLocaleString('en-IN')}
                    </div>
                    <div className="text-[10px] text-[#617869] dark:text-[#7C9887]">
                      across {currentStats.filteredEvents.length} events
                    </div>
                  </div>
                  <div className="p-3.5 rounded-xl border border-[#BBF7D0] dark:border-[#1F3D2C] bg-[#F0FDF4] dark:bg-[#13291E]">
                    <div className="text-[11px] text-[#0D6E47] dark:text-[#34D399] font-semibold">Tasting Engagement Rate</div>
                    <div className="font-mono font-bold text-lg text-[#0D6E47] dark:text-[#34D399] tabular-nums mt-0.5">
                      {footfallToSamplingPct}%
                    </div>
                    <div className="text-[10px] text-[#425B4B] dark:text-[#A6C0B0]">
                      {currentStats.totalSamples.toLocaleString('en-IN')} samples distributed
                    </div>
                  </div>
                  <div className="p-3.5 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219]">
                    <div className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">Footfall → Subscription %</div>
                    <div className="font-mono font-bold text-lg text-[#0C1C12] dark:text-[#ECFDF4] tabular-nums mt-0.5">
                      {currentStats.totalFootfall > 0
                        ? `${((currentStats.totalSubscriptions / currentStats.totalFootfall) * 100).toFixed(1)}%`
                        : '0%'}
                    </div>
                    <div className="text-[10px] text-[#617869] dark:text-[#7C9887]">
                      {currentStats.totalSubscriptions} paid subscribers
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                  {/* Left: Category Footfall Table */}
                  <div className="lg:col-span-5 border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl overflow-hidden">
                    <div className="px-4 py-2.5 bg-[#FAFDFB] dark:bg-[#122219] border-b border-[#D7E2D8] dark:border-[#1F3528] text-xs font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
                      Footfall by Venue Type
                    </div>
                    <table className="w-full text-left text-[11px]">
                      <thead className="bg-[#FAFDFB] dark:bg-[#122219] border-b border-[#D7E2D8] dark:border-[#1F3528] text-[#425B4B] dark:text-[#A6C0B0]">
                        <tr>
                          <th className="py-2 px-3 font-medium">Category</th>
                          <th className="py-2 px-3 font-medium text-right">Events</th>
                          <th className="py-2 px-3 font-medium text-right">Total Footfall</th>
                          <th className="py-2 px-3 font-medium text-right">Avg / Evt</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#D7E2D8] dark:divide-[#1F3528]">
                        {footfallByCategory.map((c) => (
                          <tr key={c.category}>
                            <td className="py-2 px-3 font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">{c.category}</td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums">{c.events}</td>
                            <td className="py-2 px-3 text-right font-mono font-bold text-[#0D6E47] dark:text-[#34D399] tabular-nums">
                              {c.footfall.toLocaleString('en-IN')}
                            </td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums">{c.avgPerEvent.toLocaleString('en-IN')}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Right: Top Events by Footfall */}
                  <div className="lg:col-span-7 border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl overflow-hidden">
                    <div className="px-4 py-2.5 bg-[#FAFDFB] dark:bg-[#122219] border-b border-[#D7E2D8] dark:border-[#1F3528] flex items-center justify-between">
                      <span className="text-xs font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
                        Top Footfall Locations &amp; Events
                      </span>
                      <span className="text-[11px] text-[#617869] dark:text-[#7C9887]">Click to inspect</span>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-[11px]">
                        <thead className="bg-[#FAFDFB] dark:bg-[#122219] border-b border-[#D7E2D8] dark:border-[#1F3528] text-[#425B4B] dark:text-[#A6C0B0]">
                          <tr>
                            <th className="py-2 px-3 font-medium">Event &amp; Venue</th>
                            <th className="py-2 px-3 font-medium">Category</th>
                            <th className="py-2 px-3 font-medium text-right">Samples</th>
                            <th className="py-2 px-3 font-medium text-right">Footfall</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#D7E2D8] dark:divide-[#1F3528]">
                          {topFootfallEvents.map((ev) => (
                            <tr
                              key={ev.id}
                              onClick={() => setSelectedEventInsightId(ev.id)}
                              className="hover:bg-[#FAFDFB] dark:hover:bg-[#15261D] cursor-pointer"
                            >
                              <td className="py-2 px-3">
                                <span className="font-mono text-[#0D6E47] dark:text-[#34D399] mr-1.5">{ev.eventCode}</span>
                                <span className="font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">{ev.eventName}</span>
                                <div className="text-[10px] text-[#617869] dark:text-[#7C9887]">{ev.locality}</div>
                              </td>
                              <td className="py-2 px-3 text-[#425B4B] dark:text-[#A6C0B0]">{ev.category}</td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums">{ev.samples.toLocaleString('en-IN')}</td>
                              <td className="py-2 px-3 text-right font-mono font-bold text-[#0D6E47] dark:text-[#34D399] tabular-nums">
                                {ev.footfall.toLocaleString('en-IN')}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              </div>
            );
          })()}
        </div>
      )}

      {/* 1B. Completed Activity Spend Breakdown (Porter Logistics, Venue Fees, Travel/Samples & KPR Attainment) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {/* Card A: Porter & Logistics Expenses */}
        <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-4 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-[#425B4B] dark:text-[#A6C0B0]">
              Porter Expenses (Logistics)
            </span>
            <span className="text-[11px] font-mono tabular-nums text-[#0D6E47] dark:text-[#34D399]">
              {porterShareOfDirectPct}% of direct spend
            </span>
          </div>
          <div className="font-display text-xl sm:text-2xl font-bold font-mono tabular-nums text-[#0C1C12] dark:text-[#ECFDF4]">
            {formatInrCompact(currentStats?.porterSpendInr || 0)}
          </div>
          <div className="flex items-center justify-between text-[11px] font-mono tabular-nums pt-1 border-t border-[#E2EAE3] dark:border-[#1B3124] text-[#425B4B] dark:text-[#A6C0B0]">
            <span>Avg {formatInrCompact(avgPorterPerEventInr)} / event</span>
            <span>{currentStats?.filteredEvents.length ?? 0} activities</span>
          </div>
        </div>

        {/* Card B: Community Fees, Misc & Settlement Audit */}
        <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-4 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-[#425B4B] dark:text-[#A6C0B0]">
              Venue Fees &amp; Direct Spend
            </span>
            <span className="text-[11px] font-mono tabular-nums text-[#425B4B] dark:text-[#A6C0B0]">
              {currentStats?.slipsAuditCount ?? 0}/{currentStats?.filteredEvents.length ?? 0} w/ slips
            </span>
          </div>
          <div className="font-display text-xl sm:text-2xl font-bold font-mono tabular-nums text-[#0C1C12] dark:text-[#ECFDF4]">
            {formatInrCompact(currentStats?.eventSpendInr || 0)}
          </div>
          <div className="flex items-center justify-between text-[11px] font-mono tabular-nums pt-1 border-t border-[#E2EAE3] dark:border-[#1B3124] text-[#425B4B] dark:text-[#A6C0B0]">
            <span>Comm {formatShortInr(currentStats?.communityFeeSpendInr || 0)}</span>
            <span>Misc {formatShortInr(currentStats?.miscSpendInr || 0)}</span>
          </div>
        </div>

        {/* Card C: All-In BTL Spend Stack (Direct + Travel + Samples) */}
        <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-4 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-[#425B4B] dark:text-[#A6C0B0]">
              All-In BTL Cost Stack
            </span>
            <span className="text-[11px] font-mono tabular-nums text-[#B45309] dark:text-[#FBBF24]">
              Travel {formatShortInr(currentStats?.travelSpendInr || 0)}
            </span>
          </div>
          <div className="font-display text-xl sm:text-2xl font-bold font-mono tabular-nums text-[#0C1C12] dark:text-[#ECFDF4]">
            {formatInrCompact(currentStats?.totalBtlSpendInr || 0)}
          </div>
          <div className="flex items-center justify-between text-[11px] font-mono tabular-nums pt-1 border-t border-[#E2EAE3] dark:border-[#1B3124] text-[#425B4B] dark:text-[#A6C0B0]">
            <span>Samples {formatShortInr(currentStats?.sampleCostInr || 0)}</span>
            <span>{(currentStats?.totalSamples || 0).toLocaleString('en-IN')} units</span>
          </div>
        </div>

        {/* Card D: KPR Goal Attainment Score + Ring */}
        <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-4 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-[#425B4B] dark:text-[#A6C0B0]">
              KPR Attainment
            </span>
            <span
              className={`font-mono text-[11px] font-semibold tabular-nums ${
                kprAttainmentScore >= 85
                  ? 'text-[#0D6E47] dark:text-[#34D399]'
                  : kprAttainmentScore >= 60
                  ? 'text-[#B45309] dark:text-[#FBBF24]'
                  : 'text-[#DC2626] dark:text-[#FCA5A5]'
              }`}
            >
              {kprRows.filter((r) => r.pacing === 'Green').length}/{kprRows.length} On Pace
            </span>
          </div>

          <div className="flex items-center justify-between gap-3">
            <div className="font-display text-xl sm:text-2xl font-bold font-mono tabular-nums text-[#0C1C12] dark:text-[#ECFDF4]">
              {kprAttainmentScore}%
            </div>
            <CircularGauge
              pct={kprAttainmentScore}
              size={42}
              strokeWidth={4.5}
              color={kprAttainmentScore >= 85 ? '#0D6E47' : kprAttainmentScore >= 60 ? '#D97706' : '#DC2626'}
              label={`${kprAttainmentScore}%`}
            />
          </div>

          <div className="flex items-center justify-between text-[11px] font-mono tabular-nums pt-1 border-t border-[#E2EAE3] dark:border-[#1B3124] text-[#425B4B] dark:text-[#A6C0B0]">
            <span className="text-[#0D6E47] dark:text-[#34D399]">{kprRows.filter((r) => r.pacing === 'Green').length} Pace</span>
            <span className="text-[#B45309] dark:text-[#FBBF24]">{kprRows.filter((r) => r.pacing === 'Amber').length} Risk</span>
            <span className="text-[#DC2626] dark:text-[#FCA5A5]">{kprRows.filter((r) => r.pacing === 'Red').length} Behind</span>
          </div>
        </div>
      </div>

      {/* 2. Daily / Weekly / Monthly Performance Trends & Financial Mix Analytics */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-8 bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-[#0D6E47] dark:text-[#34D399]" />
              <div>
                <h2 className="font-display text-sm font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
                  Time-Series Performance Analytics (Revenue, Spend &amp; Conversions)
                </h2>
                <p className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">
                  Compare daily, weekly, and monthly event economics across active filters
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1 p-1 rounded-xl bg-[#F3F6F3] dark:bg-[#15261D] border border-[#D7E2D8] dark:border-[#1F3528]">
              {(['daily', 'weekly', 'monthly'] as TrendGranularity[]).map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => setTrendGranularity(g)}
                  className={`px-3 py-1 rounded-lg text-[11px] font-semibold capitalize cursor-pointer whitespace-nowrap ${
                    trendGranularity === g
                      ? 'bg-[#0D6E47] dark:bg-[#10B981] text-white dark:text-[#04120B]'
                      : 'text-[#425B4B] dark:text-[#A6C0B0]'
                  }`}
                >
                  {g}
                </button>
              ))}
            </div>
          </div>

          <div className="h-64 w-full">
            {trendSeries.length === 0 ? (
              <div className="h-full flex items-center justify-center text-[#617869] dark:text-[#7C9887]">
                No timeline data in the selected window.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={trendSeries} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#D7E2D8" opacity={0.5} />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#425B4B' }} />
                  <YAxis yAxisId="left" tick={{ fontSize: 11, fill: '#425B4B' }} tickFormatter={(v) => formatShortInr(Number(v))} />
                  <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 11, fill: '#DC2626' }} />
                  <Tooltip
                    formatter={(value: any, name: any) =>
                      String(name).includes('Revenue') || String(name).includes('Spend')
                        ? formatInrCompact(Number(value))
                        : value
                    }
                    contentStyle={{ borderRadius: '12px', border: '1px solid #D7E2D8', fontSize: '11px' }}
                  />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                  <Bar yAxisId="left" dataKey="revenueInr" name="Revenue (₹)" fill="#0D6E47" radius={[5, 5, 0, 0]} />
                  <Bar yAxisId="left" dataKey="spendInr" name="Total Spend (₹)" fill="#D97706" radius={[5, 5, 0, 0]} />
                  <Line
                    yAxisId="right"
                    type="monotone"
                    dataKey="conversions"
                    name="Verified Conversions"
                    stroke="#DC2626"
                    strokeWidth={2.5}
                    dot={{ r: 3.5 }}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-3 border-t border-[#D7E2D8] dark:border-[#1F3528] font-mono tabular-nums">
            <div>
              <div className="text-[10px] font-sans text-[#425B4B] dark:text-[#A6C0B0]">Total Footfall</div>
              <div className="text-sm font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
                {(currentStats?.totalFootfall || 0).toLocaleString('en-IN')}
              </div>
            </div>
            <div>
              <div className="text-[10px] font-sans text-[#425B4B] dark:text-[#A6C0B0]">Samples Distributed</div>
              <div className="text-sm font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
                {(currentStats?.totalSamples || 0).toLocaleString('en-IN')}
              </div>
            </div>
            <div>
              <div className="text-[10px] font-sans text-[#425B4B] dark:text-[#A6C0B0]">Cost Per Lead</div>
              <div className="text-sm font-bold text-[#0D6E47] dark:text-[#34D399]">
                {currentStats?.costPerLeadInr !== null && currentStats?.costPerLeadInr !== undefined
                  ? formatInrCompact(currentStats.costPerLeadInr)
                  : '—'}
              </div>
            </div>
            <div>
              <div className="text-[10px] font-sans text-[#425B4B] dark:text-[#A6C0B0]">Combined Revenue</div>
              <div className="text-sm font-bold text-[#0D6E47] dark:text-[#34D399]">
                {formatInrCompact(currentStats?.totalCombinedRevenue || 0)}
              </div>
            </div>
          </div>
        </div>

        {/* Revenue & Cost Composition Donuts */}
        <div className="lg:col-span-4 bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-4 sm:p-5 flex flex-col justify-between gap-4">
          <div>
            <h2 className="font-display text-sm font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
              Financial Mix Breakdown
            </h2>
            <p className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">
              Revenue sources &amp; BTL spend allocation
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3 items-center">
            <div className="flex flex-col items-center">
              <div className="h-32 w-full">
                {revenueMixData.length === 0 ? (
                  <div className="h-full flex items-center justify-center text-[11px] text-[#617869]">No revenue</div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={revenueMixData}
                        dataKey="value"
                        nameKey="name"
                        innerRadius={26}
                        outerRadius={44}
                        paddingAngle={3}
                      >
                        {revenueMixData.map((entry) => (
                          <Cell key={entry.name} fill={entry.color} />
                        ))}
                      </Pie>
                      <Tooltip formatter={(val: any) => formatInrCompact(Number(val))} />
                    </PieChart>
                  </ResponsiveContainer>
                )}
              </div>
              <span className="text-[11px] font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">Revenue Split</span>
            </div>

            <div className="flex flex-col items-center">
              <div className="h-32 w-full">
                {costCompositionData.length === 0 ? (
                  <div className="h-full flex items-center justify-center text-[11px] text-[#617869]">No spend</div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={costCompositionData}
                        dataKey="value"
                        nameKey="name"
                        innerRadius={26}
                        outerRadius={44}
                        paddingAngle={3}
                      >
                        {costCompositionData.map((entry) => (
                          <Cell key={entry.name} fill={entry.color} />
                        ))}
                      </Pie>
                      <Tooltip formatter={(val: any) => formatInrCompact(Number(val))} />
                    </PieChart>
                  </ResponsiveContainer>
                )}
              </div>
              <span className="text-[11px] font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">Cost Split</span>
            </div>
          </div>

          <div className="divide-y divide-[#E2EAE3] dark:divide-[#1B3124] border-t border-[#D7E2D8] dark:border-[#1F3528] text-[11px]">
            <div className="py-1.5 flex items-center justify-between font-mono tabular-nums">
              <span className="font-sans text-[#425B4B] dark:text-[#A6C0B0]">Sales / App Recharges</span>
              <span className="font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                {formatShortInr(currentStats?.totalSalesRevenue || 0)} / {formatShortInr(currentStats?.totalRechargeRevenue || 0)}
              </span>
            </div>
            <div className="py-1.5 flex items-center justify-between font-mono tabular-nums">
              <span className="font-sans text-[#425B4B] dark:text-[#A6C0B0]">Community Booking Fees</span>
              <span className="font-semibold text-[#0D6E47] dark:text-[#34D399]">
                {formatInrCompact(currentStats?.communityFeeSpendInr || 0)}
              </span>
            </div>
            <div className="py-1.5 flex items-center justify-between font-mono tabular-nums">
              <span className="font-sans text-[#425B4B] dark:text-[#A6C0B0]">Porter &amp; Goods Logistics</span>
              <span className="font-semibold text-[#059669] dark:text-[#34D399]">
                {formatInrCompact(currentStats?.porterSpendInr || 0)}
              </span>
            </div>
            <div className="py-1.5 flex items-center justify-between font-mono tabular-nums">
              <span className="font-sans text-[#425B4B] dark:text-[#A6C0B0]">Misc &amp; Venue Spend</span>
              <span className="font-semibold text-[#65A30D] dark:text-[#A3E635]">
                {formatInrCompact(currentStats?.miscSpendInr || 0)}
              </span>
            </div>
            <div className="py-1.5 flex items-center justify-between font-mono tabular-nums">
              <span className="font-sans text-[#425B4B] dark:text-[#A6C0B0]">Travel Allowances</span>
              <span className="font-semibold text-[#B45309] dark:text-[#FBBF24]">
                {formatInrCompact(currentStats?.travelSpendInr || 0)}
              </span>
            </div>
            <div className="pt-1.5 flex items-center justify-between font-mono tabular-nums">
              <span className="font-sans text-[#425B4B] dark:text-[#A6C0B0]">Sample Units Cost</span>
              <span className="font-semibold text-[#2563EB] dark:text-[#60A5FA]">
                {formatInrCompact(currentStats?.sampleCostInr || 0)}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* 3. Channel ROI & Visual Conversion Funnel */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-4 sm:p-5 space-y-4">
          <div>
            <h2 className="font-display text-sm font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
              Channel ROI Comparison (Spend vs. Leads &amp; Conversions)
            </h2>
            <p className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">
              Gated Communities, Gyms, Retail Stores &amp; Corporate Activations
            </p>
          </div>

          <div className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={channelData} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#D7E2D8" opacity={0.5} />
                <XAxis dataKey="shortLabel" tick={{ fontSize: 11, fill: '#425B4B' }} />
                <YAxis yAxisId="left" tick={{ fontSize: 11, fill: '#425B4B' }} tickFormatter={(v) => formatShortInr(Number(v))} />
                <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 11, fill: '#0D6E47' }} />
                <Tooltip
                  formatter={(val: any, name: any) =>
                    String(name).includes('Spend') ? formatInrCompact(Number(val)) : val
                  }
                  contentStyle={{ borderRadius: '12px', border: '1px solid #D7E2D8', fontSize: '11px' }}
                />
                <Legend wrapperStyle={{ fontSize: '11px' }} />
                <Bar yAxisId="left" dataKey="spendInr" name="Total Spend (₹)" fill="#0D6E47" radius={[6, 6, 0, 0]} />
                <Bar yAxisId="right" dataKey="leads" name="Leads & Installs" fill="#FACC15" radius={[6, 6, 0, 0]} />
                <Line
                  yAxisId="right"
                  type="monotone"
                  dataKey="conversions"
                  name="Verified Conversions"
                  stroke="#DC2626"
                  strokeWidth={2.5}
                  dot={{ r: 4 }}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>

          {/* Flat hairline channel comparison strip with ROI bars */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-3 border-t border-[#D7E2D8] dark:border-[#1F3528]">
            {channelData.map((ch) => (
              <div key={ch.channel} className="space-y-1.5">
                <div className="flex items-center justify-between gap-1">
                  <span className="font-semibold text-[#0C1C12] dark:text-[#ECFDF4] truncate">{ch.shortLabel}</span>
                  <span
                    className={`font-mono text-[11px] font-bold tabular-nums ${
                      ch.roiPct >= 0 ? 'text-[#0D6E47] dark:text-[#34D399]' : 'text-[#DC2626] dark:text-[#FCA5A5]'
                    }`}
                  >
                    {ch.roiPct >= 0 ? `+${ch.roiPct}%` : `${ch.roiPct}%`}
                  </span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-[#EAF0EA] dark:bg-[#15261D] overflow-hidden">
                  <div
                    className={ch.roiPct >= 0 ? 'h-full bg-[#0D6E47] dark:bg-[#10B981]' : 'h-full bg-[#DC2626]'}
                    style={{ width: `${Math.min(100, Math.max(8, Math.abs(ch.roiPct)))}%` }}
                  />
                </div>
                <div className="text-[10px] text-[#425B4B] dark:text-[#A6C0B0] font-mono tabular-nums">
                  {ch.events} ev · CAC {ch.cacInr !== null ? formatInrCompact(ch.cacInr) : '—'}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Visual Funnel Chart & Step Conversion Breakdown */}
        <div className="lg:col-span-5 bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-4 sm:p-5 space-y-4">
          <div>
            <h2 className="font-display text-sm font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
              Conversion Funnel &amp; Drop-off Chart
            </h2>
            <p className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">
              Stage-by-stage volume from stall footfall to paid subscription
            </p>
          </div>

          <div className="h-48 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={funnelStages} layout="vertical" margin={{ top: 4, right: 20, left: 6, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#D7E2D8" opacity={0.45} horizontal={false} />
                <XAxis type="number" tick={{ fontSize: 10, fill: '#425B4B' }} />
                <YAxis type="category" dataKey="label" width={88} tick={{ fontSize: 11, fill: '#0C1C12' }} />
                <Tooltip contentStyle={{ borderRadius: '12px', border: '1px solid #D7E2D8', fontSize: '11px' }} />
                <Bar dataKey="value" name="People" radius={[0, 6, 6, 0]}>
                  {funnelStages.map((st) => (
                    <Cell key={st.label} fill={st.fill} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>

          <div className="divide-y divide-[#E2EAE3] dark:divide-[#1B3124] border-t border-[#D7E2D8] dark:border-[#1F3528]">
            {funnelStages.map((stage, idx) => (
              <div key={stage.label} className="py-1.5 flex items-center justify-between text-[11px] font-mono tabular-nums">
                <span className="font-sans font-medium text-[#0C1C12] dark:text-[#ECFDF4]">{stage.fullLabel}</span>
                <div className="flex items-center gap-3">
                  <span className="font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
                    {stage.value.toLocaleString('en-IN')}
                  </span>
                  {idx > 0 && (
                    <span className="text-[#0D6E47] dark:text-[#34D399] w-16 text-right">
                      {stage.stepConvPct}% step
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* 4. Ground-Level BTL Intelligence Visual Analytics */}
      <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-sm font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
              Ground-Level BTL Intelligence Analytics
            </h2>
            <p className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">
              Visual breakdown of customer sentiment, product SKUs, competitor pressure, territory recce &amp; field team execution
            </p>
          </div>
          <div className="flex flex-wrap gap-1 p-1 rounded-xl bg-[#F3F6F3] dark:bg-[#15261D] border border-[#D7E2D8] dark:border-[#1F3528]">
            {(
              [
                { id: 'customer', label: '1. Customer Pulse' },
                { id: 'product', label: '2. Product & Competitors' },
                { id: 'location', label: '3. Territory & Recce' },
                { id: 'team', label: '4. Field Force' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setIntelligenceLens(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer whitespace-nowrap ${
                  intelligenceLens === tab.id
                    ? 'bg-[#0D6E47] dark:bg-[#10B981] text-white dark:text-[#04120B]'
                    : 'text-[#425B4B] dark:text-[#A6C0B0]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Consolidated Cross-Event Learnings Strip */}
        {consolidatedLearnings && consolidatedLearnings.eventsCount > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 p-3.5 rounded-xl bg-[#FAFDFB] dark:bg-[#122219] border border-[#D7E2D8] dark:border-[#1F3528]">
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wide text-[#425B4B] dark:text-[#A6C0B0]">
                Consolidated Learnings ({consolidatedLearnings.eventsCount} Events)
              </div>
              <div className="text-xs font-bold text-[#0C1C12] dark:text-[#ECFDF4] mt-0.5 font-mono tabular-nums">
                {consolidatedLearnings.posFb} Positive · {consolidatedLearnings.negFb} Negative
              </div>
              <div className="text-[10px] text-[#617869] dark:text-[#7C9887]">
                {consolidatedLearnings.settledEventsCount}/{consolidatedLearnings.eventsCount} events settled &amp; closed
              </div>
            </div>
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wide text-[#DC2626] dark:text-[#FCA5A5]">
                Top Objection / Negative Theme
              </div>
              <div className="text-xs font-bold text-[#0C1C12] dark:text-[#ECFDF4] mt-0.5 truncate">
                {consolidatedLearnings.topObjection
                  ? `${consolidatedLearnings.topObjection.product} (${consolidatedLearnings.topObjection.count}x)`
                  : 'Zero recurring complaints'}
              </div>
              <div className="text-[10px] text-[#425B4B] dark:text-[#A6C0B0] truncate">
                {consolidatedLearnings.topObjection
                  ? consolidatedLearnings.topObjection.quote
                  : 'Strong product acceptance in active window'}
              </div>
            </div>
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wide text-[#0D6E47] dark:text-[#34D399]">
                Leading SKU Winner
              </div>
              <div className="text-xs font-bold text-[#0C1C12] dark:text-[#ECFDF4] mt-0.5 truncate">
                {consolidatedLearnings.topSku ? consolidatedLearnings.topSku.name : 'No SKU revenue yet'}
              </div>
              <div className="text-[10px] text-[#425B4B] dark:text-[#A6C0B0] font-mono tabular-nums">
                {consolidatedLearnings.topSku
                  ? `${formatInrCompact(consolidatedLearnings.topSku.revenue)} · ${consolidatedLearnings.topSku.units} units`
                  : 'Awaiting field sales'}
              </div>
            </div>
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wide text-[#B45309] dark:text-[#FBBF24]">
                Primary Competitor Pressure
              </div>
              <div className="text-xs font-bold text-[#0C1C12] dark:text-[#ECFDF4] mt-0.5 truncate">
                {consolidatedLearnings.topComp
                  ? `${consolidatedLearnings.topComp.brand} (${consolidatedLearnings.topComp.mentions} sightings)`
                  : 'No competitor sightings'}
              </div>
              <div className="text-[10px] text-[#425B4B] dark:text-[#A6C0B0] truncate">
                {consolidatedLearnings.topComp?.sampleNote || 'No objection notes logged'}
              </div>
            </div>
          </div>
        )}

        {/* Lens 1: Customer Sentiment Donut + Feedback Categories Chart + Objections */}
        {intelligenceLens === 'customer' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 pt-2 border-t border-[#E2EAE3] dark:border-[#1B3124]">
            <div className="lg:col-span-3 flex flex-col justify-between">
              <div className="text-[11px] font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                Sentiment Share ({fourPillarPulse?.totalFb ?? 0} logs)
              </div>
              <div className="h-44 w-full">
                {(fourPillarPulse?.sentimentChartData || []).length === 0 ? (
                  <div className="h-full flex items-center justify-center text-[#617869]">No feedback logged</div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={fourPillarPulse?.sentimentChartData || []}
                        dataKey="value"
                        nameKey="name"
                        innerRadius={36}
                        outerRadius={60}
                        paddingAngle={3}
                      >
                        {(fourPillarPulse?.sentimentChartData || []).map((s) => (
                          <Cell key={s.name} fill={s.color} />
                        ))}
                      </Pie>
                      <Tooltip />
                      <Legend wrapperStyle={{ fontSize: '11px' }} />
                    </PieChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>

            <div className="lg:col-span-5 space-y-2">
              <div className="text-[11px] font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                Feedback Volume by Topic Category
              </div>
              <div className="h-48 w-full">
                {(fourPillarPulse?.feedbackCategoryData || []).length === 0 ? (
                  <div className="h-full flex items-center justify-center text-[#617869]">No topic breakdown yet</div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={fourPillarPulse?.feedbackCategoryData || []} margin={{ top: 6, right: 10, left: -12, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#D7E2D8" opacity={0.45} />
                      <XAxis dataKey="category" tick={{ fontSize: 10, fill: '#425B4B' }} />
                      <YAxis tick={{ fontSize: 10, fill: '#425B4B' }} />
                      <Tooltip contentStyle={{ borderRadius: '12px', border: '1px solid #D7E2D8', fontSize: '11px' }} />
                      <Legend wrapperStyle={{ fontSize: '11px' }} />
                      <Bar dataKey="positive" name="Positive" stackId="fb" fill="#0D6E47" />
                      <Bar dataKey="issues" name="Neutral / Issues" stackId="fb" fill="#DC2626" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>

            <div className="lg:col-span-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                  Unresolved Quality Escalations
                </span>
                <button
                  type="button"
                  onClick={() => onNavigate('ai-insights')}
                  className="text-[11px] font-semibold text-[#0D6E47] dark:text-[#34D399] hover:underline cursor-pointer"
                >
                  AI Sentiment Summary →
                </button>
              </div>
              {fourPillarPulse && fourPillarPulse.openComplaints.length > 0 ? (
                <div className="divide-y divide-[#E2EAE3] dark:divide-[#1B3124]">
                  {fourPillarPulse.openComplaints.map((c) => (
                    <div key={c.id} className="py-2 text-[11px] flex items-start justify-between gap-2">
                      <div className="text-[#0C1C12] dark:text-[#ECFDF4]">
                        <span className="font-semibold text-[#DC2626] dark:text-[#FCA5A5]">{c.product}</span>
                        <span className="text-[#617869] mx-1">·</span>
                        <span>{c.feedbackText}</span>
                      </div>
                      <span className="font-mono text-[10px] shrink-0 text-[#425B4B] dark:text-[#A6C0B0]">{c.location}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="py-6 text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">
                  No unresolved negative or high-severity customer complaints in this window.
                </div>
              )}
            </div>
          </div>
        )}

        {/* Lens 2: Product SKUs Revenue Chart + Competitor Mentions Chart */}
        {intelligenceLens === 'product' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 pt-2 border-t border-[#E2EAE3] dark:border-[#1B3124]">
            <div className="lg:col-span-7 space-y-2">
              <div className="text-[11px] font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                SKU Revenue Performance &amp; Quality Issues
              </div>
              <div className="h-56 w-full">
                {(fourPillarPulse?.topProducts || []).length === 0 ? (
                  <div className="h-full flex items-center justify-center text-[#617869]">No SKU sales logged in window</div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={fourPillarPulse?.topProducts || []} layout="vertical" margin={{ top: 6, right: 20, left: 10, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#D7E2D8" opacity={0.45} horizontal={false} />
                      <XAxis type="number" tick={{ fontSize: 10, fill: '#425B4B' }} tickFormatter={(v) => formatShortInr(Number(v))} />
                      <YAxis type="category" dataKey="shortName" width={110} tick={{ fontSize: 10, fill: '#0C1C12' }} />
                      <Tooltip formatter={(val: any, name: any) => (String(name).includes('Revenue') ? formatInrCompact(Number(val)) : val)} />
                      <Bar dataKey="revenue" name="SKU Revenue (₹)" fill="#0D6E47" radius={[0, 5, 5, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>

            <div className="lg:col-span-5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                  Competitor Field Sightings
                </span>
                <span className="text-[11px] font-mono text-[#425B4B] dark:text-[#A6C0B0] tabular-nums">
                  {fourPillarPulse?.competitors.length ?? 0} brands tracked
                </span>
              </div>
              <div className="h-44 w-full">
                {(fourPillarPulse?.competitors || []).length === 0 ? (
                  <div className="h-full flex items-center justify-center text-[#617869]">No competitor sightings logged</div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={fourPillarPulse?.competitors || []} margin={{ top: 6, right: 10, left: -16, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#D7E2D8" opacity={0.45} />
                      <XAxis dataKey="brand" tick={{ fontSize: 10, fill: '#425B4B' }} />
                      <YAxis tick={{ fontSize: 10, fill: '#425B4B' }} allowDecimals={false} />
                      <Tooltip contentStyle={{ borderRadius: '12px', border: '1px solid #D7E2D8', fontSize: '11px' }} />
                      <Bar dataKey="mentions" name="Field Sightings" fill="#D97706" radius={[5, 5, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </div>
              {(fourPillarPulse?.competitors || []).slice(0, 2).map((c) => (
                <div key={c.brand} className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0] truncate">
                  <strong className="text-[#0C1C12] dark:text-[#ECFDF4]">{c.brand}:</strong> {c.sampleNote || 'Observed on ground'}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Lens 3: Territory Conversions vs CAC & Recce Pipeline Stacked Chart */}
        {intelligenceLens === 'location' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 pt-2 border-t border-[#E2EAE3] dark:border-[#1B3124]">
            <div className="lg:col-span-6 space-y-2">
              <div className="text-[11px] font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                Locality Conversions vs. CAC (₹)
              </div>
              <div className="h-56 w-full">
                {localityRows.length === 0 ? (
                  <div className="h-full flex items-center justify-center text-[#617869]">No locality metrics yet</div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={localityRows.slice(0, 7)} margin={{ top: 6, right: 10, left: -12, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#D7E2D8" opacity={0.45} />
                      <XAxis dataKey="shortName" tick={{ fontSize: 10, fill: '#425B4B' }} />
                      <YAxis yAxisId="left" tick={{ fontSize: 10, fill: '#0D6E47' }} />
                      <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 10, fill: '#DC2626' }} tickFormatter={(v) => formatShortInr(Number(v))} />
                      <Tooltip />
                      <Legend wrapperStyle={{ fontSize: '11px' }} />
                      <Bar yAxisId="left" dataKey="conversions" name="Conversions" fill="#0D6E47" radius={[5, 5, 0, 0]} />
                      <Line yAxisId="right" type="monotone" dataKey="cacChartVal" name="CAC (₹)" stroke="#DC2626" strokeWidth={2} />
                    </ComposedChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>

            <div className="lg:col-span-6 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                  BTL Recce Pipeline Readiness by Locality
                </span>
                <span className="text-[11px] font-mono text-[#0D6E47] dark:text-[#34D399] tabular-nums">
                  {localityRows.reduce((s, l) => s + l.recceApproved, 0)} Ready · {localityRows.reduce((s, l) => s + l.recceActivated, 0)} Active
                </span>
              </div>
              <div className="h-56 w-full">
                {localityRows.length === 0 ? (
                  <div className="h-full flex items-center justify-center text-[#617869]">No recce pipeline records</div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={localityRows.slice(0, 7)} margin={{ top: 6, right: 10, left: -12, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#D7E2D8" opacity={0.45} />
                      <XAxis dataKey="shortName" tick={{ fontSize: 10, fill: '#425B4B' }} />
                      <YAxis tick={{ fontSize: 10, fill: '#425B4B' }} allowDecimals={false} />
                      <Tooltip />
                      <Legend wrapperStyle={{ fontSize: '11px' }} />
                      <Bar dataKey="recceActivated" name="Activated Events" stackId="rec" fill="#0D6E47" />
                      <Bar dataKey="recceApproved" name="Approved Ready" stackId="rec" fill="#10B981" />
                      <Bar dataKey="reccePending" name="Pending Approval" stackId="rec" fill="#D97706" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Lens 4: Field Force Exec Comparison Chart + Productivity Gauges */}
        {intelligenceLens === 'team' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 pt-2 border-t border-[#E2EAE3] dark:border-[#1B3124]">
            <div className="lg:col-span-7 space-y-2">
              <div className="text-[11px] font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                Executive Conversions vs. Events Executed
              </div>
              <div className="h-56 w-full">
                {teamEfficiency.execLeaderboard.length === 0 ? (
                  <div className="h-full flex items-center justify-center text-[#617869]">No executive activity logged in window</div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={teamEfficiency.execLeaderboard} margin={{ top: 6, right: 10, left: -12, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#D7E2D8" opacity={0.45} />
                      <XAxis dataKey="shortName" tick={{ fontSize: 11, fill: '#425B4B' }} />
                      <YAxis yAxisId="left" tick={{ fontSize: 10, fill: '#0D6E47' }} />
                      <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 10, fill: '#2563EB' }} allowDecimals={false} />
                      <Tooltip />
                      <Legend wrapperStyle={{ fontSize: '11px' }} />
                      <Bar yAxisId="left" dataKey="conversions" name="Verified Conversions" fill="#0D6E47" radius={[5, 5, 0, 0]} />
                      <Line yAxisId="right" type="monotone" dataKey="events" name="Events Executed" stroke="#2563EB" strokeWidth={2.5} />
                    </ComposedChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>

            <div className="lg:col-span-5 flex flex-col justify-between gap-4">
              <div className="grid grid-cols-3 gap-3 items-center pt-1">
                <div className="flex flex-col items-center text-center gap-1.5">
                  <CircularGauge
                    pct={teamEfficiency.attendanceRatePct}
                    size={58}
                    color="#0D6E47"
                    label={`${teamEfficiency.attendanceRatePct}%`}
                  />
                  <span className="text-[11px] font-medium text-[#425B4B] dark:text-[#A6C0B0]">Attendance</span>
                </div>
                <div className="text-center">
                  <div className="font-display text-2xl font-bold font-mono tabular-nums text-[#0D6E47] dark:text-[#34D399]">
                    {teamEfficiency.conversionsPerExec}
                  </div>
                  <div className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">Conv / Exec</div>
                </div>
                <div className="text-center">
                  <div className="font-display text-2xl font-bold font-mono tabular-nums text-[#0C1C12] dark:text-[#ECFDF4]">
                    {teamEfficiency.travelToRevenuePct}%
                  </div>
                  <div className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">Travel / Rev</div>
                </div>
              </div>

              <div className="divide-y divide-[#E2EAE3] dark:divide-[#1B3124] border-t border-[#D7E2D8] dark:border-[#1F3528]">
                <button
                  type="button"
                  onClick={() => onNavigate('leadership-board', 'heatmap')}
                  className="w-full flex items-center justify-between py-2.5 text-[#0C1C12] dark:text-[#ECFDF4] hover:text-[#0D6E47] font-semibold cursor-pointer"
                >
                  <span>Open Team Productivity Heatmap</span>
                  <ChevronRight className="w-4 h-4 text-[#0D6E47]" />
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('leadership-board', 'rankings')}
                  className="w-full flex items-center justify-between py-2.5 text-[#0C1C12] dark:text-[#ECFDF4] hover:text-[#0D6E47] font-semibold cursor-pointer"
                >
                  <span>Open Event Performance Leaderboard</span>
                  <ChevronRight className="w-4 h-4 text-[#0D6E47]" />
                </button>
              </div>
            </div>

            {/* Interactive Team & Intern Activity Breakdown Strip */}
            {memberActivityRoster.length > 0 && (
              <div className="lg:col-span-12 pt-4 border-t border-[#E2EAE3] dark:border-[#1B3124] space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                    Team &amp; Intern Activity Breakdown (Click Any Member to Inspect Events, Recharges, Leads &amp; Feedback)
                  </span>
                  <span className="text-[11px] font-mono text-[#617869] dark:text-[#7C9887]">
                    {memberActivityRoster.length} members
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                  {memberActivityRoster.slice(0, 8).map((m) => (
                    <button
                      key={m.name}
                      type="button"
                      onClick={() => setInspectedTeamMember(m)}
                      className="text-left p-3 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219] hover:border-[#0D6E47] dark:hover:border-[#34D399] transition-colors cursor-pointer space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[#0C1C12] dark:text-[#ECFDF4] truncate">{m.name}</span>
                        <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[#E8F5ED] dark:bg-[#153021] text-[#0D6E47] dark:text-[#34D399] shrink-0">
                          {m.memberTier === 'Intern' ? 'Intern' : 'Exec'}
                        </span>
                      </div>
                      <div className="grid grid-cols-4 gap-1 text-[10px] font-mono tabular-nums text-[#425B4B] dark:text-[#A6C0B0]">
                        <div>
                          <div>Evt</div>
                          <div className="font-bold text-[#0C1C12] dark:text-[#ECFDF4]">{m.eventsParticipated}</div>
                        </div>
                        <div>
                          <div>Rch</div>
                          <div className="font-bold text-[#0D6E47] dark:text-[#34D399]">{m.rechargesCount}</div>
                        </div>
                        <div>
                          <div>Lead</div>
                          <div className="font-bold text-[#0C1C12] dark:text-[#ECFDF4]">{m.leadsCount}</div>
                        </div>
                        <div>
                          <div>Fb</div>
                          <div className="font-bold text-[#0C1C12] dark:text-[#ECFDF4]">{m.feedbackCount}</div>
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Target Clearance & Intern Achievement Leaderboard */}
      {renderTargetClearanceLeaderboard(false)}

      {/* 5. KPR Progress & Editable Targets with Visual Attainment Bars */}
      <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 border-b border-[#D7E2D8] dark:border-[#1F3528] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Target className="w-4 h-4 text-[#0D6E47] dark:text-[#34D399]" />
            <div>
              <h2 className="font-display text-sm font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
                KPR Progress &amp; Editable Leadership Targets
              </h2>
              <p className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">
                Visual goal attainment pacing across quarterly and monthly benchmarks
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowAddKprForm((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#0D6E47] dark:border-[#34D399] text-[#0D6E47] dark:text-[#34D399] hover:bg-[#F0F7F2] dark:hover:bg-[#15261D] font-semibold cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add KPR</span>
          </button>
        </div>

        {showAddKprForm && (
          <form
            onSubmit={handleAddCustomKpr}
            className="p-4 bg-[#FAFDFB] dark:bg-[#122219] border-b border-[#D7E2D8] dark:border-[#1F3528] grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end"
          >
            <div className="md:col-span-3">
              <label className="block font-medium mb-1">KPR Objective *</label>
              <input
                required
                value={newKprDraft.objective}
                onChange={(e) => setNewKprDraft((p) => ({ ...p, objective: e.target.value }))}
                placeholder="e.g., Monthly App Installs"
                className="w-full px-2.5 py-1.5 rounded-lg border border-[#D7E2D8] dark:border-[#1F3528] bg-white dark:bg-[#0F1C15]"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block font-medium mb-1">Tracked Metric</label>
              <select
                value={newKprDraft.metricKey}
                onChange={(e) => setNewKprDraft((p) => ({ ...p, metricKey: e.target.value as KprMetricKey }))}
                className="w-full px-2.5 py-1.5 rounded-lg border border-[#D7E2D8] dark:border-[#1F3528] bg-white dark:bg-[#0F1C15]"
              >
                <option value="new_subscribers">New Subscribers</option>
                <option value="events_executed">Events Executed</option>
                <option value="societies_covered">Societies Covered</option>
                <option value="cost_per_lead">Cost Per Lead (INR)</option>
                <option value="sampling_conversion_pct">Sampling Conv %</option>
                <option value="total_revenue_inr">Revenue (INR)</option>
                <option value="app_installs">App Installs</option>
              </select>
            </div>
            <div className="md:col-span-2">
              <label className="block font-medium mb-1">Owner</label>
              <input
                required
                value={newKprDraft.ownerName}
                onChange={(e) => setNewKprDraft((p) => ({ ...p, ownerName: e.target.value }))}
                className="w-full px-2.5 py-1.5 rounded-lg border border-[#D7E2D8] dark:border-[#1F3528] bg-white dark:bg-[#0F1C15]"
              />
            </div>
            <div className="md:col-span-1">
              <label className="block font-medium mb-1">Target</label>
              <input
                type="number"
                min={0}
                required
                value={newKprDraft.targetValue}
                onChange={(e) => setNewKprDraft((p) => ({ ...p, targetValue: Number(e.target.value || 0) }))}
                className="w-full px-2.5 py-1.5 rounded-lg border border-[#D7E2D8] dark:border-[#1F3528] bg-white dark:bg-[#0F1C15] font-mono"
              />
            </div>
            <div className="md:col-span-1">
              <label className="block font-medium mb-1">Wt %</label>
              <input
                type="number"
                min={1}
                max={100}
                required
                value={newKprDraft.weightPct}
                onChange={(e) => setNewKprDraft((p) => ({ ...p, weightPct: Number(e.target.value || 0) }))}
                className="w-full px-2.5 py-1.5 rounded-lg border border-[#D7E2D8] dark:border-[#1F3528] bg-white dark:bg-[#0F1C15] font-mono"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block font-medium mb-1">Recommended Action</label>
              <input
                value={newKprDraft.recommendedAction}
                onChange={(e) => setNewKprDraft((p) => ({ ...p, recommendedAction: e.target.value }))}
                placeholder="Action owner guidance..."
                className="w-full px-2.5 py-1.5 rounded-lg border border-[#D7E2D8] dark:border-[#1F3528] bg-white dark:bg-[#0F1C15]"
              />
            </div>
            <div className="md:col-span-1 flex gap-1">
              <button
                type="submit"
                disabled={savingKpr}
                className="flex-1 py-1.5 px-2.5 rounded-lg bg-[#0D6E47] text-white font-semibold cursor-pointer"
              >
                Add
              </button>
            </div>
          </form>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead className="bg-[#FAFDFB] dark:bg-[#122219] border-b border-[#D7E2D8] dark:border-[#1F3528] text-[#425B4B] dark:text-[#A6C0B0]">
              <tr>
                <th className="py-2.5 px-4 font-semibold">KPR Objective</th>
                <th className="py-2.5 px-4 font-semibold">Owner</th>
                <th className="py-2.5 px-4 font-semibold text-right">Target</th>
                <th className="py-2.5 px-4 font-semibold text-right">Actual</th>
                <th className="py-2.5 px-4 font-semibold min-w-[160px]">Attainment</th>
                <th className="py-2.5 px-4 font-semibold">Pacing</th>
                <th className="py-2.5 px-4 font-semibold">Recommended Action</th>
                <th className="py-2.5 px-4 font-semibold text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#D7E2D8] dark:divide-[#1F3528] text-[#0C1C12] dark:text-[#ECFDF4]">
              {kprRows.map((row) => {
                const isEditing = editingKprId === row.id && kprDraft;
                const barColor =
                  row.pacing === 'Green'
                    ? 'bg-[#0D6E47] dark:bg-[#10B981]'
                    : row.pacing === 'Amber'
                    ? 'bg-[#D97706]'
                    : 'bg-[#DC2626]';
                return (
                  <tr key={row.id} className="hover:bg-[#FAFDFB] dark:hover:bg-[#122219]">
                    <td className="py-3 px-4 font-semibold">
                      {isEditing ? (
                        <input
                          value={kprDraft.objective}
                          onChange={(e) => setKprDraft((p) => (p ? { ...p, objective: e.target.value } : p))}
                          className="w-full px-2 py-1 rounded border border-[#0D6E47] bg-white dark:bg-[#0F1C15]"
                        />
                      ) : (
                        <div>
                          <div>{row.objective}</div>
                          <div className="text-[10px] font-normal text-[#617869] dark:text-[#7C9887] font-mono">
                            {row.period} · Weight {row.weightPct}%
                          </div>
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-[#425B4B] dark:text-[#A6C0B0]">
                      {isEditing ? (
                        <input
                          value={kprDraft.ownerName}
                          onChange={(e) => setKprDraft((p) => (p ? { ...p, ownerName: e.target.value } : p))}
                          className="w-full px-2 py-1 rounded border border-[#0D6E47] bg-white dark:bg-[#0F1C15]"
                        />
                      ) : (
                        row.ownerName
                      )}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {isEditing ? (
                        <input
                          type="number"
                          min={0}
                          value={kprDraft.targetValue}
                          onChange={(e) =>
                            setKprDraft((p) => (p ? { ...p, targetValue: Number(e.target.value || 0) } : p))
                          }
                          className="w-24 px-2 py-1 rounded border border-[#0D6E47] bg-white dark:bg-[#0F1C15] text-right font-mono"
                        />
                      ) : (
                        <span>
                          {row.unit === 'INR' ? formatInrCompact(row.effectiveTarget) : row.effectiveTarget.toLocaleString('en-IN')}{' '}
                          {row.unit !== 'INR' ? row.unit : ''}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-semibold tabular-nums">
                      {row.unit === 'INR' ? formatInrCompact(row.actual) : row.actual.toLocaleString('en-IN')}
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-2.5">
                        <div className="flex-1 h-2 rounded-full bg-[#EAF0EA] dark:bg-[#15261D] overflow-hidden">
                          <div
                            className={`h-full rounded-full ${barColor}`}
                            style={{ width: `${Math.min(100, Math.max(4, row.attainmentPct))}%` }}
                          />
                        </div>
                        <span className="font-mono font-bold tabular-nums w-10 text-right">
                          {row.attainmentPct}%
                        </span>
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`text-[11px] font-semibold ${
                          row.pacing === 'Green'
                            ? 'text-[#0D6E47] dark:text-[#34D399]'
                            : row.pacing === 'Amber'
                            ? 'text-[#B45309] dark:text-[#FBBF24]'
                            : 'text-[#DC2626] dark:text-[#FCA5A5]'
                        }`}
                      >
                        {row.pacingLabel}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-[#425B4B] dark:text-[#A6C0B0] max-w-xs">
                      {isEditing ? (
                        <input
                          value={kprDraft.recommendedAction}
                          onChange={(e) =>
                            setKprDraft((p) => (p ? { ...p, recommendedAction: e.target.value } : p))
                          }
                          className="w-full px-2 py-1 rounded border border-[#0D6E47] bg-white dark:bg-[#0F1C15]"
                        />
                      ) : (
                        row.recommendedAction
                      )}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      {isEditing ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={savingKpr}
                            onClick={handleSaveKpr}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0D6E47] text-white font-semibold cursor-pointer"
                          >
                            <Check className="w-3 h-3" />
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingKprId(null);
                              setKprDraft(null);
                            }}
                            className="px-2 py-1 rounded-lg border border-[#D7E2D8] dark:border-[#1F3528] cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleStartEditKpr(row)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#D7E2D8] dark:border-[#1F3528] hover:border-[#0D6E47] text-[#0D6E47] dark:text-[#34D399] font-medium cursor-pointer"
                        >
                          <Edit3 className="w-3 h-3" />
                          Edit
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* 6. Master Measurable Events Matrix */}
      <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 border-b border-[#D7E2D8] dark:border-[#1F3528] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-sm font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
              Master Measurable Events Matrix ({matrixRows.length})
            </h2>
            <p className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">
              Top 10% ROI outliers highlighted in emerald · Bottom 10% underperformers flagged in crimson
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#617869] absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={matrixSearch}
                onChange={(e) => setMatrixSearch(e.target.value)}
                placeholder="Search event, locality, executive..."
                className="pl-8 pr-3 py-1.5 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] w-60"
              />
            </div>
            <button
              type="button"
              onClick={() => handleExport('csv')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219] hover:border-[#0D6E47] font-semibold cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-[#0D6E47] dark:text-[#34D399]" />
              <span>Export CSV</span>
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead className="bg-[#FAFDFB] dark:bg-[#122219] border-b border-[#D7E2D8] dark:border-[#1F3528] text-[#425B4B] dark:text-[#A6C0B0]">
              <tr>
                <th className="py-2.5 px-4 font-semibold">Event Name</th>
                <th className="py-2.5 px-3 font-semibold">
                  <button type="button" onClick={() => toggleMatrixSort('date')} className="inline-flex items-center gap-1 cursor-pointer">
                    <span>Date</span>
                    <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-2.5 px-3 font-semibold">Locality</th>
                <th className="py-2.5 px-3 font-semibold">Lead Executive</th>
                <th className="py-2.5 px-3 font-semibold text-right">
                  <button type="button" onClick={() => toggleMatrixSort('cost')} className="inline-flex items-center gap-1 cursor-pointer">
                    <span>Total Cost (₹)</span>
                    <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-2.5 px-3 font-semibold text-right">
                  <button type="button" onClick={() => toggleMatrixSort('footfall')} className="inline-flex items-center gap-1 cursor-pointer">
                    <span>Footfall</span>
                    <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-2.5 px-3 font-semibold text-right">
                  <button type="button" onClick={() => toggleMatrixSort('samples')} className="inline-flex items-center gap-1 cursor-pointer">
                    <span>Samples</span>
                    <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-2.5 px-3 font-semibold text-right">
                  <button type="button" onClick={() => toggleMatrixSort('conversions')} className="inline-flex items-center gap-1 cursor-pointer">
                    <span>Conversions</span>
                    <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-2.5 px-3 font-semibold text-right">
                  <button type="button" onClick={() => toggleMatrixSort('cpc')} className="inline-flex items-center gap-1 cursor-pointer">
                    <span>Cost / Conv (₹)</span>
                    <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-2.5 px-4 font-semibold text-right">
                  <button type="button" onClick={() => toggleMatrixSort('roiScore')} className="inline-flex items-center gap-1 cursor-pointer">
                    <span>ROI Score</span>
                    {matrixSortKey === 'roiScore' ? (
                      matrixSortDir === 'desc' ? <ArrowDown className="w-3 h-3" /> : <ArrowUp className="w-3 h-3" />
                    ) : (
                      <ArrowUpDown className="w-3 h-3" />
                    )}
                  </button>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#D7E2D8] dark:divide-[#1F3528] text-[#0C1C12] dark:text-[#ECFDF4]">
              {matrixRows.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-8 text-center text-[#425B4B] dark:text-[#A6C0B0]">
                    No events match the active timeframe, category, or locality filter.
                  </td>
                </tr>
              ) : (
                matrixRows.map((row) => (
                  <tr
                    key={row.id}
                    onClick={() => setSelectedEventInsightId(row.id)}
                    className={`cursor-pointer transition-colors ${
                      row.outlier === 'top'
                        ? 'bg-[#ECFDF5] dark:bg-[#0D2A1D] hover:bg-[#DCFCE7] dark:hover:bg-[#113524]'
                        : row.outlier === 'bottom'
                        ? 'bg-[#FEF2F2] dark:bg-[#2A1215] hover:bg-[#FEE2E2] dark:hover:bg-[#38181C]'
                        : 'hover:bg-[#FAFDFB] dark:hover:bg-[#122219]'
                    }`}
                  >
                    <td className="py-2.5 px-4">
                      <div className="flex items-center gap-2 font-semibold">
                        <span className="truncate max-w-[200px]">{row.eventName}</span>
                        {row.outlier === 'top' && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-[#0D6E47] text-white shrink-0">
                            Top 10%
                          </span>
                        )}
                        {row.outlier === 'bottom' && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-[#DC2626] text-white shrink-0">
                            Bottom 10%
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] text-[#617869] dark:text-[#7C9887] font-mono flex items-center gap-1.5">
                        <span>{row.eventCode} · {row.category} · {row.status === 'COMPLETED' ? 'Completed' : row.status === 'IN_PROGRESS' ? 'Live' : 'Planned'}</span>
                        {row.hasSlips && (
                          <span className="inline-flex items-center gap-0.5 text-[#0D6E47] dark:text-[#34D399]" title="Payment / closing slips attached">
                            <Receipt className="w-3 h-3" />
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums whitespace-nowrap">{row.date}</td>
                    <td className="py-2.5 px-3">{row.locality}</td>
                    <td className="py-2.5 px-3 text-[#425B4B] dark:text-[#A6C0B0]">{row.leadExecutive}</td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      <div className="font-semibold">{formatInrCompact(row.totalCost)}</div>
                      {(row.communityFeeInr > 0 || row.porterCostInr > 0 || row.miscInr > 0) && (
                        <div className="text-[10px] text-[#617869] dark:text-[#7C9887] whitespace-nowrap">
                          C {formatShortInr(row.communityFeeInr)} · P {formatShortInr(row.porterCostInr)} · M {formatShortInr(row.miscInr)}
                        </div>
                      )}
                      {row.budgetInr > 0 && (
                        <div className="text-[10px] text-[#425B4B] dark:text-[#A6C0B0]">
                          Bgt {formatShortInr(row.budgetInr)}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">{row.footfall.toLocaleString('en-IN')}</td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">{row.samples.toLocaleString('en-IN')}</td>
                    <td className="py-2.5 px-3 text-right font-mono font-semibold tabular-nums">
                      <div>{row.conversions}</div>
                      {row.revenueInr > 0 && (
                        <div className="text-[10px] font-normal text-[#0D6E47] dark:text-[#34D399]">
                          {formatShortInr(row.revenueInr)}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {row.cpc !== null ? formatInrCompact(row.cpc) : '—'}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono font-bold tabular-nums">
                      <span
                        className={
                          row.roiScore >= 40
                            ? 'text-[#0D6E47] dark:text-[#34D399]'
                            : row.roiScore < 0
                            ? 'text-[#DC2626] dark:text-[#FCA5A5]'
                            : ''
                        }
                      >
                        {row.roiScore}
                      </span>
                      <div className="text-[10px] font-normal text-[#425B4B] dark:text-[#A6C0B0]">
                        {row.netRoiPct >= 0 ? `+${row.netRoiPct}%` : `${row.netRoiPct}%`} ROI
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* 7. Locality Scorecard & AI Founder's Weekly Briefing */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className="xl:col-span-7 bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl overflow-hidden flex flex-col">
          <div className="px-4 sm:px-5 py-3.5 border-b border-[#D7E2D8] dark:border-[#1F3528] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <MapPin className="w-4 h-4 text-[#0D6E47] dark:text-[#34D399]" />
              <div>
                <h2 className="font-display text-sm font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
                  Locality Scorecard &amp; Recce Readiness
                </h2>
                <p className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">
                  Conversion density, CAC &amp; site pipeline across active neighborhoods
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-mono font-semibold text-[#0D6E47] dark:text-[#34D399] tabular-nums">
                {localityRows.reduce((s, l) => s + l.recceApproved, 0)} Ready · {localityRows.reduce((s, l) => s + l.recceActivated, 0)} Active
              </span>
              <button
                type="button"
                onClick={() => setRegionalModalMetric('roi')}
                aria-haspopup="dialog"
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#0D6E47] dark:border-[#34D399] bg-[#FAFDFB] dark:bg-[#122219] text-[#0D6E47] dark:text-[#34D399] text-[11px] font-semibold hover:bg-[#F3FAF5] dark:hover:bg-[#13291E] cursor-pointer"
              >
                <MapPin className="w-3 h-3" />
                Regional Modal
              </button>
            </div>
          </div>
          <div className="overflow-x-auto flex-1">
            <table className="w-full text-left">
              <thead className="bg-[#FAFDFB] dark:bg-[#122219] border-b border-[#D7E2D8] dark:border-[#1F3528] text-[#425B4B] dark:text-[#A6C0B0]">
                <tr>
                  <th className="py-2.5 px-4 font-semibold">Locality</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Conv.</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Density</th>
                  <th className="py-2.5 px-3 font-semibold text-right">CAC</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Recce Pipeline</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#D7E2D8] dark:divide-[#1F3528]">
                {localityRows.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-6 text-center text-[#425B4B]">
                      No locality data yet.
                    </td>
                  </tr>
                ) : (
                  localityRows.slice(0, 8).map((loc) => (
                    <tr key={loc.locality} className="hover:bg-[#FAFDFB] dark:hover:bg-[#122219]">
                      <td className="py-2.5 px-4 font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                        <div>{loc.locality}</div>
                        <div className="text-[10px] font-normal text-[#617869] font-mono">{loc.events} events</div>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-semibold tabular-nums">{loc.conversions}</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">{loc.conversionDensityPct}%</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        {loc.cacInr !== null ? formatInrCompact(loc.cacInr) : '—'}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono text-[11px] whitespace-nowrap">
                        <span className="text-[#0D6E47] dark:text-[#34D399] font-semibold">{loc.recceApproved} Appr</span>
                        {' · '}
                        <span className="text-[#0C1C12] dark:text-[#ECFDF4]">{loc.recceActivated} Act</span>
                        {' · '}
                        <span className="text-[#B45309] dark:text-[#FBBF24]">{loc.reccePending} Pend</span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* AI Decision Brief */}
        <div className="xl:col-span-5 bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-4 sm:p-5 flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#0D6E47] dark:text-[#34D399]">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Founder&apos;s Weekly Briefing</span>
                </div>
                <h2 className="font-display text-sm font-bold text-[#0C1C12] dark:text-[#ECFDF4] mt-0.5">
                  AI Decision Brief
                </h2>
              </div>
              <button
                type="button"
                disabled={aiBriefLoading || !currentStats}
                onClick={handleGenerateBrief}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:text-[#04120B] text-white font-semibold cursor-pointer disabled:opacity-60 shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${aiBriefLoading ? 'animate-spin' : ''}`} />
                <span>{aiBriefLoading ? 'Synthesizing...' : aiBrief ? 'Refresh Brief' : 'Generate Brief'}</span>
              </button>
            </div>

            {aiBriefError && (
              <div className="p-3 rounded-xl bg-[#FEF2F2] dark:bg-[#2A1215] border border-[#FECACA] dark:border-[#7F1D1D] text-[#991B1B] dark:text-[#FCA5A5] flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{aiBriefError}</span>
              </div>
            )}

            {!aiBrief && !aiBriefLoading && !aiBriefError && (
              <div className="py-3 border-t border-[#E2EAE3] dark:border-[#1B3124] text-[#425B4B] dark:text-[#A6C0B0] space-y-2 leading-relaxed">
                <p>
                  Click <strong>Generate Brief</strong> to synthesize an executive briefing grounded in your active filters ({activeWindow.label}):
                </p>
                <ul className="list-disc pl-4 space-y-1 text-[11px]">
                  <li>Biggest Wins across top-converting channels &amp; events</li>
                  <li>Budget Leaks, high-CAC pockets &amp; funnel drop-offs</li>
                  <li>Recommended Territory &amp; Recce activation shifts</li>
                </ul>
              </div>
            )}

            {aiBrief && (
              <div className="space-y-3 pt-2 border-t border-[#E2EAE3] dark:border-[#1B3124]">
                <div className="p-3 rounded-xl bg-[#ECFDF5] dark:bg-[#0D2A1D] font-medium text-[#0C1C12] dark:text-[#ECFDF4] leading-relaxed">
                  {aiBrief.headline}
                </div>

                <div className="space-y-2.5">
                  <div>
                    <div className="text-[11px] font-bold text-[#0D6E47] dark:text-[#34D399]">
                      1. Biggest Wins
                    </div>
                    <ul className="mt-1 space-y-1 text-[11px] text-[#0C1C12] dark:text-[#ECFDF4] list-disc pl-4">
                      {aiBrief.biggestWins.map((b, i) => (
                        <li key={i}>{b}</li>
                      ))}
                    </ul>
                  </div>

                  <div>
                    <div className="text-[11px] font-bold text-[#DC2626] dark:text-[#FCA5A5]">
                      2. Budget Leaks &amp; Drop-Offs
                    </div>
                    <ul className="mt-1 space-y-1 text-[11px] text-[#0C1C12] dark:text-[#ECFDF4] list-disc pl-4">
                      {aiBrief.budgetLeaks.map((b, i) => (
                        <li key={i}>{b}</li>
                      ))}
                    </ul>
                  </div>

                  <div>
                    <div className="text-[11px] font-bold text-[#B45309] dark:text-[#FBBF24]">
                      3. Recommended Territory Shifts
                    </div>
                    <ul className="mt-1 space-y-1 text-[11px] text-[#0C1C12] dark:text-[#ECFDF4] list-disc pl-4">
                      {aiBrief.territoryShifts.map((b, i) => (
                        <li key={i}>{b}</li>
                      ))}
                    </ul>
                  </div>

                  {aiBrief.dataGaps.length > 0 && (
                    <div className="text-[10px] text-[#617869] dark:text-[#7C9887] border-t border-[#E2EAE3] dark:border-[#1F3528] pt-2">
                      Data Notes: {aiBrief.dataGaps.join(' · ')}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="flex items-center justify-between text-[10px] font-mono text-[#617869] dark:text-[#7C9887] border-t border-[#D7E2D8] dark:border-[#1F3528] pt-2">
            <span className="inline-flex items-center gap-1">
              <Users className="w-3 h-3" />
              {teamEfficiency.activeExecsCount} Field Execs
            </span>
            {aiBrief && <span>Updated {new Date(aiBrief.generatedAt).toLocaleTimeString()}</span>}
          </div>
        </div>
      </div>

      {/* Read-Only Executive Event Intelligence & ROI Modal */}
      {selectedEventInsight && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setSelectedEventInsightId(null)}
        >
          <div
            className="w-full max-w-2xl bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl overflow-hidden shadow-xl max-h-[90vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-[#D7E2D8] dark:border-[#1F3528] flex items-start justify-between gap-3">
              <div>
                <div className="text-[11px] font-medium text-[#0D6E47] dark:text-[#34D399]">
                  Event ROI &amp; Field Intelligence Breakdown
                </div>
                <h3 className="font-display text-base font-bold text-[#0C1C12] dark:text-[#ECFDF4] mt-0.5">
                  {selectedEventInsight.event.name}
                </h3>
                <div className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0] font-mono mt-0.5">
                  {selectedEventInsight.event.eventCode} · {selectedEventInsight.category} · {selectedEventInsight.event.location} · {selectedEventInsight.event.eventDate}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedEventInsightId(null)}
                aria-label="Close breakdown"
                className="p-1.5 rounded-lg border border-[#D7E2D8] dark:border-[#1F3528] text-[#425B4B] dark:text-[#A6C0B0] hover:text-[#0C1C12] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-5 overflow-y-auto">
              {/* ROI Financial Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono tabular-nums">
                <div>
                  <div className="text-[10px] font-sans text-[#425B4B] dark:text-[#A6C0B0]">Total Spend</div>
                  <div className="text-base font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
                    {formatInrCompact(selectedEventInsight.totalCost)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-sans text-[#425B4B] dark:text-[#A6C0B0]">Revenue</div>
                  <div className="text-base font-bold text-[#0D6E47] dark:text-[#34D399]">
                    {formatInrCompact(selectedEventInsight.revenue)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-sans text-[#425B4B] dark:text-[#A6C0B0]">True CAC</div>
                  <div className="text-base font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
                    {selectedEventInsight.cacInr !== null ? formatInrCompact(selectedEventInsight.cacInr) : '—'}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-sans text-[#425B4B] dark:text-[#A6C0B0]">Net ROI</div>
                  <div
                    className={`text-base font-bold ${
                      selectedEventInsight.netRoiPct >= 0
                        ? 'text-[#0D6E47] dark:text-[#34D399]'
                        : 'text-[#DC2626] dark:text-[#FCA5A5]'
                    }`}
                  >
                    {selectedEventInsight.netRoiPct >= 0
                      ? `+${selectedEventInsight.netRoiPct}%`
                      : `${selectedEventInsight.netRoiPct}%`}
                  </div>
                </div>
              </div>

              {/* Itemized Budget, Expenses & Payment Slips Audit */}
              <div className="p-3.5 rounded-xl bg-[#FAFDFB] dark:bg-[#122219] border border-[#D7E2D8] dark:border-[#1F3528] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                    Itemized Budget &amp; Expense Settlement
                  </span>
                  <div className="flex items-center gap-2 font-mono text-[10px] tabular-nums">
                    {selectedEventInsight.stats.budgetInr > 0 && (
                      <span className="text-[#425B4B] dark:text-[#A6C0B0]">
                        Budget: {formatInrCompact(selectedEventInsight.stats.budgetInr)}
                      </span>
                    )}
                    {selectedEventInsight.budgetVarianceInr !== null && (
                      <span
                        className={`font-semibold ${
                          selectedEventInsight.budgetVarianceInr >= 0
                            ? 'text-[#0D6E47] dark:text-[#34D399]'
                            : 'text-[#DC2626] dark:text-[#FCA5A5]'
                        }`}
                      >
                        {selectedEventInsight.budgetVarianceInr >= 0
                          ? `Under by ${formatInrCompact(selectedEventInsight.budgetVarianceInr)}`
                          : `Over by ${formatInrCompact(Math.abs(selectedEventInsight.budgetVarianceInr))}`}
                      </span>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 font-mono tabular-nums text-[11px]">
                  <div>
                    <div className="text-[10px] font-sans text-[#617869] dark:text-[#7C9887]">Community Fee</div>
                    <div className="font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                      {formatInrCompact(selectedEventInsight.stats.communityFeeInr)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-sans text-[#617869] dark:text-[#7C9887]">Porter Cost</div>
                    <div className="font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                      {formatInrCompact(selectedEventInsight.stats.porterCostInr)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-sans text-[#617869] dark:text-[#7C9887]">Misc &amp; Venue</div>
                    <div className="font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                      {formatInrCompact(selectedEventInsight.stats.miscInr)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-sans text-[#617869] dark:text-[#7C9887]">Team Travel</div>
                    <div className="font-semibold text-[#B45309] dark:text-[#FBBF24]">
                      {formatInrCompact(selectedEventInsight.stats.travelInr)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-sans text-[#617869] dark:text-[#7C9887]">Samples Cost</div>
                    <div className="font-semibold text-[#2563EB] dark:text-[#60A5FA]">
                      {formatInrCompact(selectedEventInsight.stats.sampleCostInr)}
                    </div>
                  </div>
                </div>

                {selectedEventInsight.event.expenseNotes && (
                  <div className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0] pt-2 border-t border-[#E2EAE3] dark:border-[#1B3124]">
                    <strong className="text-[#0C1C12] dark:text-[#ECFDF4]">Expense Notes:</strong>{' '}
                    {selectedEventInsight.event.expenseNotes}
                  </div>
                )}

                {(selectedEventInsight.event.communitySlipUrl ||
                  (selectedEventInsight.event.closingSlipUrls &&
                    selectedEventInsight.event.closingSlipUrls.length > 0) ||
                  selectedEventInsight.event.closedAtIso) && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#E2EAE3] dark:border-[#1B3124]">
                    <div className="flex flex-wrap items-center gap-2">
                      {selectedEventInsight.event.communitySlipUrl && (
                        <a
                          href={selectedEventInsight.event.communitySlipUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] text-[11px] font-semibold text-[#0D6E47] dark:text-[#34D399] hover:border-[#0D6E47]"
                        >
                          <FileText className="w-3 h-3" />
                          <span>{selectedEventInsight.event.communitySlipName || 'Community Payment Slip'}</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                      {(selectedEventInsight.event.closingSlipUrls || []).map((url, idx) => (
                        <a
                          key={url}
                          href={url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] text-[11px] font-semibold text-[#0D6E47] dark:text-[#34D399] hover:border-[#0D6E47]"
                        >
                          <Receipt className="w-3 h-3" />
                          <span>Closing Slip {idx + 1}</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      ))}
                    </div>
                    {selectedEventInsight.event.closedAtIso && (
                      <span className="text-[10px] font-mono text-[#617869] dark:text-[#7C9887]">
                        Settled by {selectedEventInsight.event.closedByName || 'Executive'} ·{' '}
                        {selectedEventInsight.event.closedAtIso.slice(0, 10)}
                      </span>
                    )}
                  </div>
                )}
              </div>

              {/* Funnel & Cost Composition */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-[#E2EAE3] dark:border-[#1B3124] font-mono tabular-nums">
                <div>
                  <div className="text-[10px] font-sans text-[#425B4B] dark:text-[#A6C0B0]">Footfall</div>
                  <div className="text-sm font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                    {Number(selectedEventInsight.event.actualFootfall || 0).toLocaleString('en-IN')}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-sans text-[#425B4B] dark:text-[#A6C0B0]">Tastings / Samples</div>
                  <div className="text-sm font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                    {selectedEventInsight.stats.tastings.toLocaleString('en-IN')}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-sans text-[#425B4B] dark:text-[#A6C0B0]">Leads &amp; Installs</div>
                  <div className="text-sm font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                    {selectedEventInsight.stats.leadsCount}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-sans text-[#425B4B] dark:text-[#A6C0B0]">Verified Conversions</div>
                  <div className="text-sm font-semibold text-[#0D6E47] dark:text-[#34D399]">
                    {selectedEventInsight.stats.conversions}
                  </div>
                </div>
              </div>

              {/* SKU & Sentiment Intelligence */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-[#E2EAE3] dark:border-[#1B3124]">
                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                    Top SKU Performance
                  </div>
                  {selectedEventInsight.topSkus.length === 0 ? (
                    <div className="text-[11px] text-[#617869]">No SKU sales recorded for this event.</div>
                  ) : (
                    <div className="divide-y divide-[#E2EAE3] dark:divide-[#1B3124]">
                      {selectedEventInsight.topSkus.map((sku) => (
                        <div key={sku.name} className="py-1.5 flex justify-between text-[11px] font-mono tabular-nums">
                          <span className="font-sans text-[#0C1C12] dark:text-[#ECFDF4]">{sku.name}</span>
                          <span className="text-[#0D6E47] dark:text-[#34D399] font-semibold">
                            {formatInrCompact(sku.revenue)} · {sku.units}u
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                      Voice of Customer &amp; Competition
                    </span>
                    <span className="text-[10px] font-mono text-[#425B4B] dark:text-[#A6C0B0]">
                      +{selectedEventInsight.posFeedback} / -{selectedEventInsight.negFeedback}
                    </span>
                  </div>
                  {selectedEventInsight.feedbackHighlights.length === 0 &&
                  selectedEventInsight.competitors.length === 0 ? (
                    <div className="text-[11px] text-[#617869]">No feedback or competitor notes captured.</div>
                  ) : (
                    <div className="space-y-1.5 text-[11px]">
                      {selectedEventInsight.feedbackHighlights.map((fb) => (
                        <div
                          key={fb.id}
                          className={
                            fb.sentiment === 'Negative'
                              ? 'text-[#991B1B] dark:text-[#FCA5A5]'
                              : 'text-[#425B4B] dark:text-[#A6C0B0]'
                          }
                        >
                          <strong className={fb.sentiment === 'Negative' ? 'text-[#DC2626] dark:text-[#FCA5A5]' : 'text-[#0C1C12] dark:text-[#ECFDF4]'}>
                            [{fb.sentiment}] {fb.product}:
                          </strong>{' '}
                          {fb.feedbackText}
                        </div>
                      ))}
                      {selectedEventInsight.competitors.map((comp) => (
                        <div key={comp.id} className="text-[#B45309] dark:text-[#FBBF24]">
                          <strong>Competitor ({comp.competitorBrand}):</strong>{' '}
                          {comp.consumerOpinion || comp.promotionalOffers || 'Observed at venue'}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      <MemberActivityInspectorModal
        member={inspectedTeamMember}
        onClose={() => setInspectedTeamMember(null)}
        hideOperationalLinks={true}
      />

      {currentStats && (
        <RegionalMetricModal
          isOpen={regionalModalMetric !== null}
          metricKind={regionalModalMetric || 'cac'}
          availableMetrics={leadershipRegionalMetrics}
          scopeLabel={`${activeWindow.label}${categoryFilter !== 'All' ? ` · ${categoryFilter}` : ''}${
            localityFilter !== 'ALL' ? ` · ${localityFilter}` : ''
          }`}
          dataset={{
            events: currentStats.filteredEvents,
            sales: currentStats.sales,
            recharges: currentStats.recharges,
            leads: currentStats.leads,
            coupons: currentStats.coupons,
            feedback: currentStats.feedback,
            trials: currentStats.trials,
            launchReviews: (dataset?.launchReviews || []).filter((rev) => {
              const evIds = new Set(currentStats.filteredEvents.map((ev) => ev.id));
              if (rev.eventId) return evIds.has(rev.eventId);
              const d = String(rev.reviewDate || rev.createdAt || '').slice(0, 10);
              return d >= activeWindow.startDate && d <= activeWindow.endDate;
            }),
            travelTrips: currentStats.travelTrips,
            sampleUnitCostInr: Number(dataset?.budgetConfig?.sampleUnitCostInr ?? 25),
          }}
          onSelectMetric={(kind) => setRegionalModalMetric(kind)}
          onClose={() => setRegionalModalMetric(null)}
          onOpenEvent={(eventId) => {
            setRegionalModalMetric(null);
            setSelectedEventInsightId(eventId);
          }}
          onOpenInlineWorkspace={(kind) => {
            const validLeadershipTabs: LeadershipKpiTab[] = [
              'cac',
              'sampling',
              'budget',
              'roi',
              'installations',
              'recharges',
              'leads',
              'footfall',
            ];
            if (validLeadershipTabs.includes(kind as LeadershipKpiTab)) {
              setActiveKpiTab(kind as LeadershipKpiTab);
            }
          }}
        />
      )}
        </>
      )}
    </div>
  );
};
