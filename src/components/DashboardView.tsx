import React, { useMemo, useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Compass,
  Copy,
  Database,
  FlaskConical,
  IndianRupee,
  MapPin,
  MessageSquare,
  Phone,
  Plus,
  ShieldAlert,
  Star,
  Target,
  Ticket,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { SIDS_FARM_PRODUCTS } from '../data/sidsFarmCatalog';
import {
  createAppRechargeFs,
  createLaunchProductReviewFs,
  createLeadFs,
  DEFAULT_LAUNCH_PRODUCTS,
  getDashboardData,
  getFeedbackContactFs,
  getFeedbackContactsMapFs,
  getPrivateContactsMapFs,
  isUserFullTimerOrLeader,
  saveLaunchCatalogConfigFs,
  seedDemoDatasetFs,
  subscribeDashboardData,
} from '../lib/firestoreStore';
import { seedDemoRecceDataFs } from '../lib/recceStore';
import { computeMemberTargetProgress } from '../lib/targetUtils';
import {
  BtlEvent,
  DbUser,
  LaunchPriceFeedback,
  LaunchProductCatalogItem,
  LaunchProductReviewItem,
  LaunchPurchaseIntent,
  MemberTier,
  NavPage,
  TargetCadence,
} from '../types';
import { HyderabadEventsRadarView } from './HyderabadEventsRadarView';
import { RegionalMetricModal, RegionalMetricKind, RegionalMetricTabOption } from './RegionalMetricModal';
import { AttendanceGeoCheckInPanel } from './AttendanceGeoCheckInPanel';
import { VoiceTextField } from './VoiceInputTools';

interface DashboardViewProps {
  currentUser: DbUser;
  onNavigate: (page: NavPage, eventId?: string, teamTier?: MemberTier) => void;
  hasDemoData?: boolean;
  onDemoChanged?: () => void;
  refreshSignal?: number;
  onScopeChange?: (scope: { weekKey: string; label: string; pastWeeksCount: number }) => void;
}

type KpiDrilldownTab = 'events' | 'reach' | 'sales' | 'feedback' | 'leads' | 'coupons' | 'launch-reviews' | 'hyderabad-events';

const CHART_GREENS = ['#166534', '#EAB308', '#16A34A', '#0F766E', '#D97706', '#64748B'];
const SENTIMENT_COLORS: Record<string, string> = {
  Positive: '#16A34A',
  Neutral: '#64748B',
  Negative: '#DC2626',
};

export const DashboardView: React.FC<DashboardViewProps> = ({
  currentUser,
  onNavigate,
  hasDemoData = false,
  onDemoChanged,
  refreshSignal = 0,
  onScopeChange,
}) => {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [demoBusy, setDemoBusy] = useState(false);
  const [demoNotice, setDemoNotice] = useState<string | null>(null);
  const [activeKpiTab, setActiveKpiTab] = useState<KpiDrilldownTab | null>(null);
  const [regionalModalMetric, setRegionalModalMetric] = useState<RegionalMetricKind | null>(null);
  const [analyticsTab, setAnalyticsTab] = useState<'daily' | 'products' | 'complaints' | 'locations'>('daily');
  const [feedbackFilter, setFeedbackFilter] = useState<'ALL' | 'Positive' | 'Neutral' | 'Negative'>('ALL');
  const [feedbackContacts, setFeedbackContacts] = useState<Record<string, string>>({});
  const [leadContacts, setLeadContacts] = useState<Record<string, string>>({});
  const [selectedFeedback, setSelectedFeedback] = useState<any | null>(null);
  const [copiedPhone, setCopiedPhone] = useState(false);
  const [leadForm, setLeadForm] = useState({
    eventId: '',
    leadName: '',
    mobileNumber: '',
    leadType: 'Stall Walk-In Lead',
    interestedProducts: SIDS_FARM_PRODUCTS[0].name,
    notes: '',
  });
  const [savingLead, setSavingLead] = useState(false);
  const [leadSuccessMsg, setLeadSuccessMsg] = useState<string | null>(null);
  const [rechargeForm, setRechargeForm] = useState({
    eventId: '',
    customerName: '',
    mobileNumber: '',
    appInstalled: true,
    recharged: true,
    rechargeAmount: 1000,
    planType: '30-Day A2 Subscription',
    notes: '',
  });
  const [savingRecharge, setSavingRecharge] = useState(false);
  const [rechargeSuccessMsg, setRechargeSuccessMsg] = useState<string | null>(null);
  const [launchForm, setLaunchForm] = useState({
    eventId: '',
    selectedProductName: DEFAULT_LAUNCH_PRODUCTS[0].name,
    customProductName: '',
    productCategory: DEFAULT_LAUNCH_PRODUCTS[0].category,
    batchCode: '',
    samplesGiven: 1,
    tasteRating: 5,
    purchaseIntent: 'Will Buy' as LaunchPurchaseIntent,
    priceFeedback: 'Worth It' as LaunchPriceFeedback,
    expectedPriceInr: '',
    sentiment: 'Positive' as 'Positive' | 'Neutral' | 'Negative',
    customerName: '',
    mobileNumber: '',
    reviewText: '',
  });
  const [savingLaunchReview, setSavingLaunchReview] = useState(false);
  const [launchSuccessMsg, setLaunchSuccessMsg] = useState<string | null>(null);
  const [launchFilterProduct, setLaunchFilterProduct] = useState<string>('ALL');
  const [newSkuName, setNewSkuName] = useState('');
  const [newSkuCategory, setNewSkuCategory] = useState('Upcoming Launch');
  const [showAddLaunchSku, setShowAddLaunchSku] = useState(false);
  const [savingLaunchSku, setSavingLaunchSku] = useState(false);
  const [showQuickRechargeOptional, setShowQuickRechargeOptional] = useState(false);
  const [showQuickLeadOptional, setShowQuickLeadOptional] = useState(false);
  const [showQuickLaunchOptional, setShowQuickLaunchOptional] = useState(false);

  const isFullTimer = isUserFullTimerOrLeader(currentUser);

  const handleLoadOneMonthMock = async () => {
    setDemoBusy(true);
    setError(null);
    setDemoNotice(null);
    try {
      const stats = await seedDemoDatasetFs(currentUser, { forceReplace: Boolean(hasDemoData) });
      const recceCount = await seedDemoRecceDataFs(currentUser, { forceReplace: Boolean(hasDemoData) }).catch(() => 0);
      setDemoNotice(
        `Loaded 1-month mock dataset (${stats?.eventsCount ?? 11} events across 5 weeks, ${stats?.salesCount ?? 30} sales, ${stats?.feedbackCount ?? 22} feedback, ${stats?.couponsCount ?? 14} coupons, ${stats?.rechargesCount ?? 16} app recharges, ${stats?.travelTripsCount ?? 12} travel legs${recceCount ? `, ${recceCount} recces` : ''}).`
      );
      await loadDashboard();
      onDemoChanged?.();
    } catch (err: any) {
      setError(err?.message || 'Unable to load 1-month mock dataset.');
    } finally {
      setDemoBusy(false);
    }
  };

  const loadDashboard = async (silent = false) => {
    if (!silent) setLoading(true);
    setError(null);
    try {
      const res = await getDashboardData();
      setData(res);
    } catch (err: any) {
      setError(err.message || 'Unable to load dashboard metrics.');
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    setLoading(true);
    setError(null);
    const unsub = subscribeDashboardData(
      (res) => {
        setData(res);
        setLoading(false);
      },
      (err) => {
        setError(err.message || 'Unable to sync dashboard metrics.');
        setLoading(false);
      }
    );
    return unsub;
  }, []);

  useEffect(() => {
    if (refreshSignal > 0) {
      loadDashboard();
    }
  }, [refreshSignal]);

  useEffect(() => {
    if (data?.activeWeek?.weekKey && onScopeChange) {
      onScopeChange({
        weekKey: String(data.activeWeek.weekKey),
        label: String(data.activeWeek.label || ''),
        pastWeeksCount: Number(data.pastWeeksCount || 0),
      });
    }
  }, [data?.activeWeek?.weekKey, data?.activeWeek?.label, data?.pastWeeksCount, onScopeChange]);

  const weekEvents: BtlEvent[] = data?.weekEvents || [];
  const weekSalesList: any[] = data?.weekSalesList || [];
  const weekRechargesList: any[] = data?.weekRechargesList || [];
  const weekFeedbackList: any[] = data?.weekFeedbackList || [];
  const weekLeadsList: any[] = data?.weekLeadsList || [];
  const weekCouponsList: any[] = data?.weekCouponsList || [];
  const weekTrialsList: any[] = data?.weekTrialsList || [];
  const weekLaunchReviewsList: LaunchProductReviewItem[] = data?.weekLaunchReviewsList || [];
  const launchCatalogProducts: LaunchProductCatalogItem[] = useMemo(() => {
    const rawList = data?.launchCatalog?.products;
    const active = Array.isArray(rawList) ? rawList.filter((p: any) => p.isActive !== false) : [];
    return active.length > 0 ? active : DEFAULT_LAUNCH_PRODUCTS;
  }, [data?.launchCatalog]);
  const productComplaints = data?.productComplaints || {
    totalComplaints: 0,
    openComplaints: 0,
    byProduct: [],
    byCategory: [],
    recentComplaints: [],
  };
  const eventScorecards: any[] = data?.eventScorecards || [];
  const weeklyFunnel = data?.weeklyFunnel || {
    footfall: 0,
    samples: 0,
    trials: 0,
    trialsConverted: 0,
    buyersCount: 0,
    appInstalls: 0,
    couponsGiven: 0,
    feedbackCount: 0,
    complaintsCount: 0,
  };
  const recentComplaintsList: any[] = productComplaints.recentComplaints || [];

  const filteredFeedbackList = useMemo(() => {
    if (feedbackFilter === 'ALL') return weekFeedbackList;
    return weekFeedbackList.filter((f) => f.sentiment === feedbackFilter);
  }, [weekFeedbackList, feedbackFilter]);

  useEffect(() => {
    const rowsToFetch =
      activeKpiTab === 'feedback'
        ? weekFeedbackList
        : activeKpiTab === null && analyticsTab === 'complaints'
        ? recentComplaintsList
        : [];
    if (rowsToFetch.length === 0) return;
    let cancelled = false;
    getFeedbackContactsMapFs(rowsToFetch, currentUser)
      .then((map) => {
        if (!cancelled) {
          setFeedbackContacts((prev) => ({
            ...prev,
            ...Object.fromEntries(map.entries()),
          }));
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [activeKpiTab, analyticsTab, weekFeedbackList, recentComplaintsList, currentUser]);

  useEffect(() => {
    if (activeKpiTab !== 'leads' || weekLeadsList.length === 0) return;
    let cancelled = false;
    getPrivateContactsMapFs('leads', weekLeadsList, currentUser)
      .then((map) => {
        if (!cancelled) {
          setLeadContacts((prev) => ({
            ...prev,
            ...Object.fromEntries(map.entries()),
          }));
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [activeKpiTab, weekLeadsList, currentUser]);

  useEffect(() => {
    if (weekEvents.length > 0 && (!leadForm.eventId || !weekEvents.some((e) => e.id === leadForm.eventId))) {
      setLeadForm((p) => ({ ...p, eventId: weekEvents[0].id }));
    }
    if (weekEvents.length > 0 && (!rechargeForm.eventId || !weekEvents.some((e) => e.id === rechargeForm.eventId))) {
      setRechargeForm((p) => ({ ...p, eventId: weekEvents[0].id }));
    }
    if (weekEvents.length > 0 && (!launchForm.eventId || !weekEvents.some((e) => e.id === launchForm.eventId))) {
      setLaunchForm((p) => ({ ...p, eventId: weekEvents[0].id }));
    }
  }, [weekEvents, leadForm.eventId, rechargeForm.eventId, launchForm.eventId]);

  const handleQuickCreateLead = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!leadForm.eventId || (!leadForm.mobileNumber.trim() && !leadForm.leadName.trim())) return;
    setSavingLead(true);
    setLeadSuccessMsg(null);
    setError(null);
    try {
      const ev = weekEvents.find((x) => x.id === leadForm.eventId);
      await createLeadFs(currentUser, {
        eventId: leadForm.eventId,
        leadName: leadForm.leadName.trim() || 'Stall Visitor',
        mobileNumber: leadForm.mobileNumber.trim(),
        contactInfo: leadForm.mobileNumber.trim(),
        contactConsent: Boolean(leadForm.mobileNumber.trim()),
        leadType: leadForm.leadType,
        interestedProducts: leadForm.interestedProducts,
        notes: leadForm.notes.trim(),
        location: ev?.location || 'Hyderabad',
      });
      setLeadForm((p) => ({ ...p, leadName: '', mobileNumber: '', notes: '' }));
      setLeadSuccessMsg('Lead captured! Ready for next customer.');
      await loadDashboard(true);
    } catch (err: any) {
      setError(err?.message || 'Failed to save collected lead.');
    } finally {
      setSavingLead(false);
    }
  };

  const handleQuickCreateRecharge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rechargeForm.eventId) return;
    setSavingRecharge(true);
    setRechargeSuccessMsg(null);
    setError(null);
    try {
      await createAppRechargeFs(currentUser, {
        eventId: rechargeForm.eventId,
        customerName: rechargeForm.customerName.trim() || undefined,
        mobileNumber: rechargeForm.mobileNumber.trim() || undefined,
        appInstalled: rechargeForm.appInstalled,
        recharged: rechargeForm.recharged,
        rechargeAmount: Math.max(0, Number(rechargeForm.rechargeAmount || 0)),
        planType: rechargeForm.planType.trim() || undefined,
        notes: rechargeForm.notes.trim() || undefined,
      });
      setRechargeForm((p) => ({
        ...p,
        customerName: '',
        mobileNumber: '',
        rechargeAmount: 1000,
        notes: '',
      }));
      setRechargeSuccessMsg('App install & recharge recorded! Ready for next customer.');
      await loadDashboard(true);
    } catch (err: any) {
      setError(err?.message || 'Failed to save app install & recharge.');
    } finally {
      setSavingRecharge(false);
    }
  };

  const handleQuickCreateLaunchReview = async (e: React.FormEvent) => {
    e.preventDefault();
    const finalName =
      launchForm.selectedProductName === '__CUSTOM__'
        ? launchForm.customProductName.trim()
        : launchForm.selectedProductName.trim();
    if (!launchForm.eventId || !finalName) return;
    const finalReviewText =
      launchForm.reviewText.trim() ||
      `${launchForm.tasteRating}/5★ taste · Intent: ${launchForm.purchaseIntent} · Price: ${launchForm.priceFeedback}`;
    setSavingLaunchReview(true);
    setLaunchSuccessMsg(null);
    setError(null);
    try {
      const ev = weekEvents.find((x) => x.id === launchForm.eventId);
      await createLaunchProductReviewFs(currentUser, {
        eventId: launchForm.eventId,
        productName: finalName,
        productCategory: launchForm.productCategory || 'Upcoming Launch',
        batchCode: launchForm.batchCode.trim() || undefined,
        samplesGiven: Math.max(1, Number(launchForm.samplesGiven || 1)),
        tasteRating: launchForm.tasteRating,
        purchaseIntent: launchForm.purchaseIntent,
        priceFeedback: launchForm.priceFeedback,
        expectedPriceInr: launchForm.expectedPriceInr ? Number(launchForm.expectedPriceInr) : null,
        sentiment: launchForm.sentiment,
        customerName: launchForm.customerName.trim() || undefined,
        mobileNumber: launchForm.mobileNumber.trim() || undefined,
        reviewText: finalReviewText,
        location: ev?.location || 'Hyderabad',
      });
      setLaunchForm((p) => ({
        ...p,
        customProductName: '',
        samplesGiven: 1,
        tasteRating: 5,
        purchaseIntent: 'Will Buy',
        priceFeedback: 'Worth It',
        expectedPriceInr: '',
        sentiment: 'Positive',
        customerName: '',
        mobileNumber: '',
        reviewText: '',
      }));
      setLaunchSuccessMsg(`Saved ${finalName} tasting! Ready for next customer.`);
      await loadDashboard(true);
    } catch (err: any) {
      setError(err?.message || 'Failed to save new launch tasting review.');
    } finally {
      setSavingLaunchReview(false);
    }
  };

  const handleAddUpcomingSku = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newSkuName.trim();
    if (!cleanName) return;
    setSavingLaunchSku(true);
    setLaunchSuccessMsg(null);
    setError(null);
    try {
      const currentList = (data?.launchCatalog?.products || DEFAULT_LAUNCH_PRODUCTS) as LaunchProductCatalogItem[];
      const newItem: LaunchProductCatalogItem = {
        id: `launch_${Date.now()}`,
        name: cleanName,
        category: newSkuCategory.trim() || 'Upcoming Launch',
        targetLaunchWindow: 'Pilot Tasting',
        isActive: true,
      };
      await saveLaunchCatalogConfigFs(currentUser, [newItem, ...currentList]);
      setLaunchForm((p) => ({
        ...p,
        selectedProductName: cleanName,
        productCategory: newItem.category,
      }));
      setNewSkuName('');
      setShowAddLaunchSku(false);
      setLaunchSuccessMsg(`Added "${cleanName}" to upcoming launch tasting products for all Interns & Executives.`);
      await loadDashboard();
    } catch (err: any) {
      setError(err?.message || 'Failed to add upcoming launch SKU.');
    } finally {
      setSavingLaunchSku(false);
    }
  };

  const handleOpenFeedbackDetail = async (f: any) => {
    const existingPhone = feedbackContacts[f.id] || null;
    setSelectedFeedback({ ...f, customerContact: existingPhone });
    if (!existingPhone && f.contactConsent) {
      const fetched = await getFeedbackContactFs(f.id);
      if (fetched) {
        setFeedbackContacts((prev) => ({ ...prev, [f.id]: fetched }));
        setSelectedFeedback((prev: any) => (prev && prev.id === f.id ? { ...prev, customerContact: fetched } : prev));
      }
    }
  };

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5">
          {Array.from({ length: 5 }).map((_, idx) => (
            <div key={idx} className="h-24 bg-white border border-[#E2EAE3] rounded-xl animate-pulse p-4" />
          ))}
        </div>
        <div className="h-72 bg-white border border-[#E2EAE3] rounded-xl animate-pulse" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="bg-white border border-[#FECACA] rounded-xl p-6 text-sm text-[#991B1B] flex items-center justify-between">
        <span>{error}</span>
        <button
          onClick={() => loadDashboard(false)}
          className="px-4 py-2 bg-[#166534] text-white rounded-lg text-xs font-medium cursor-pointer"
        >
          Retry
        </button>
      </div>
    );
  }

  const k = data.kpis;
  const tm = data.todayMetrics || {};
  const combinedSalesAndRecharge = Number(k.totalSalesGenerated || 0) + Number(k.totalRechargeAmount || 0);
  const sentimentTotal = (data.sentimentDistribution || []).reduce(
    (sum: number, item: any) => sum + Number(item.value || 0),
    0
  );

  const totalTrialsConverted = weekTrialsList.reduce(
    (sum, t) => sum + Number(t.convertedCount || 0),
    0
  );

  const kpiTabs: {
    id: KpiDrilldownTab;
    label: string;
    value: string | number;
    sub: string;
    icon: any;
  }[] = [
    {
      id: 'events',
      label: 'Events This Week',
      value: k.totalEvents,
      sub: `${k.reportsGenerated} AI report${k.reportsGenerated === 1 ? '' : 's'} ready`,
      icon: CalendarDays,
    },
    {
      id: 'reach',
      label: 'Reach & Samples',
      value: Number(k.totalConsumersReached || 0).toLocaleString('en-IN'),
      sub: `${Number(k.totalSamplesDistributed || 0).toLocaleString('en-IN')} samples · ${k.totalTrials} trials`,
      icon: Users,
    },
    {
      id: 'sales',
      label: 'Sales & App Revenue',
      value: `INR ${combinedSalesAndRecharge.toLocaleString('en-IN')}`,
      sub: `Sales INR ${Number(k.totalSalesGenerated || 0).toLocaleString('en-IN')} · App INR ${Number(k.totalRechargeAmount || 0).toLocaleString('en-IN')}`,
      icon: IndianRupee,
    },
    {
      id: 'feedback',
      label: 'Customer Feedback',
      value: k.totalFeedback,
      sub: `${k.positiveFeedback} positive · ${k.negativeFeedback} negative`,
      icon: MessageSquare,
    },
    {
      id: 'leads',
      label: 'Collecting Lead',
      value: k.totalLeadsGenerated || 0,
      sub: 'Stall walk-ins & contacts',
      icon: UserPlus,
    },
    {
      id: 'coupons',
      label: 'Farm Visit Coupons',
      value: k.totalCouponsGiven || 0,
      sub: `${k.totalCouponRecipients || 0} families · ${tm.todayCouponsGiven || 0} today`,
      icon: Ticket,
    },
    {
      id: 'launch-reviews',
      label: 'New Launch Tasting',
      value: k.totalLaunchReviews || 0,
      sub: `${k.totalLaunchSamplesGiven || 0} taste samples · ${k.avgLaunchTasteRating ? `${k.avgLaunchTasteRating}★` : 'Pre-launch'}`,
      icon: FlaskConical,
    },
  ];

  const executiveRegionalMetrics: RegionalMetricTabOption[] = [
    { id: 'events', label: 'Events' },
    { id: 'reach', label: 'Reach & Samples' },
    { id: 'sales', label: 'Sales & App Revenue' },
    { id: 'feedback', label: 'Customer Feedback' },
    { id: 'leads', label: 'Collecting Lead' },
    { id: 'coupons', label: 'Farm Coupons' },
    { id: 'launch-reviews', label: 'Launch Tasting' },
  ];

  const handleOpenRegionalDrilldown = (tabId: KpiDrilldownTab) => {
    if (tabId === 'hyderabad-events') {
      setActiveKpiTab('hyderabad-events');
      return;
    }
    setRegionalModalMetric(tabId);
  };

  return (
    <div className="space-y-5">
      {/* Executive Workspace Header & Quick Mode Tabs */}
      <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="font-display text-lg sm:text-xl font-bold text-[#0C1C12] dark:text-[#ECFDF4] tracking-tight">
              Weekly Operations &amp; Field Performance
            </h1>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-[#425B4B] dark:text-[#A6C0B0] mt-1 font-mono tabular-nums">
              <span>{data?.activeWeek?.weekKey || 'Current Week'} · {data?.activeWeek?.label || ''}</span>
              <span aria-hidden="true">·</span>
              <span>{k.totalEvents} Events</span>
              <span aria-hidden="true">·</span>
              <span>{k.totalLeadsGenerated || 0} Leads</span>
              <span aria-hidden="true">·</span>
              <span className="text-[#0D6E47] dark:text-[#34D399] font-semibold">
                INR {combinedSalesAndRecharge.toLocaleString('en-IN')} Rev
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('recce', 'add')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:text-[#04120B] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              <Compass className="w-3.5 h-3.5" />
              Add Recce
            </button>
            <button
              type="button"
              onClick={() => onNavigate('recce', 'map')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219] text-xs font-medium text-[#0C1C12] dark:text-[#ECFDF4] hover:border-[#0D6E47] cursor-pointer whitespace-nowrap"
            >
              <MapPin className="w-3.5 h-3.5 text-[#0D6E47] dark:text-[#34D399]" />
              Recce Map
            </button>
            <button
              type="button"
              onClick={() => onNavigate('recce', 'dashboard')}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-white dark:bg-[#0F1C15] text-xs font-medium text-[#0D6E47] dark:text-[#34D399] hover:border-[#0D6E47] cursor-pointer whitespace-nowrap"
            >
              All Recces <ArrowRight className="w-3.5 h-3.5" />
            </button>
            {isFullTimer && (!hasDemoData || Number(data?.pastWeeksCount || 0) < 4 || weekEvents.length < 3) && (
              <button
                type="button"
                onClick={handleLoadOneMonthMock}
                disabled={demoBusy}
                title="Load 30-day sample dataset (removable anytime in Settings)"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219] text-[#0D6E47] dark:text-[#34D399] text-xs font-semibold hover:border-[#0D6E47] cursor-pointer disabled:opacity-60 whitespace-nowrap"
              >
                <Database className="w-3.5 h-3.5" />
                {demoBusy ? 'Loading...' : hasDemoData ? 'Upgrade Mock Data' : 'Load Mock Data'}
              </button>
            )}
          </div>
        </div>

        {/* Integrated Workspace Mode Switcher */}
        <div className="pt-3 border-t border-[#D7E2D8] dark:border-[#1F3528]">
          <div className="flex items-center gap-1 p-1 bg-[#F3F6F3] dark:bg-[#15261D] border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl overflow-x-auto">
            <button
              type="button"
              onClick={() => setActiveKpiTab(null)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                activeKpiTab === null
                  ? 'bg-[#0D6E47] dark:bg-[#10B981] text-white dark:text-[#04120B]'
                  : 'text-[#425B4B] dark:text-[#A6C0B0] hover:text-[#0C1C12] dark:hover:text-[#ECFDF4]'
              }`}
            >
              Weekly Overview
            </button>
            {(
              [
                { id: 'events', label: `Events (${weekEvents.length})` },
                { id: 'reach', label: 'Reach & Trials' },
                { id: 'sales', label: 'Sales & App Recharge' },
                { id: 'leads', label: `Log Lead (${weekLeadsList.length})` },
                { id: 'feedback', label: `Feedback (${weekFeedbackList.length})` },
                { id: 'coupons', label: `Coupons (${k.totalCouponsGiven || 0})` },
                { id: 'launch-reviews', label: `Launch Tasting (${k.totalLaunchReviews || 0})` },
                { id: 'hyderabad-events', label: 'Hyderabad Events' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveKpiTab(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                  activeKpiTab === tab.id
                    ? 'bg-[#0D6E47] dark:bg-[#10B981] text-white dark:text-[#04120B] font-semibold'
                    : 'text-[#425B4B] dark:text-[#A6C0B0] hover:text-[#0C1C12] dark:hover:text-[#ECFDF4]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {demoNotice && (
        <div className="bg-[#F0F7F2] dark:bg-[#13291E] border border-[#BBF7D0] dark:border-[#1F3D2C] rounded-xl px-4 py-2.5 text-xs text-[#0D6E47] dark:text-[#34D399] flex items-center justify-between gap-2">
          <span>{demoNotice}</span>
          <button
            type="button"
            onClick={() => setDemoNotice(null)}
            className="text-[#0D6E47] dark:text-[#34D399] hover:opacity-75 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Interactive Executive KPI Cards — Balanced 4-Column Grid, Click for Regional Breakdown */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        {kpiTabs.map((card) => {
          const Icon = card.icon;
          const isModalOpen = regionalModalMetric === card.id;
          return (
            <button
              key={card.id}
              type="button"
              onClick={() => handleOpenRegionalDrilldown(card.id)}
              aria-haspopup="dialog"
              className={`text-left rounded-2xl p-4 flex flex-col justify-between gap-2.5 transition-colors cursor-pointer border ${
                isModalOpen
                  ? 'bg-[#F0F7F2] dark:bg-[#13291E] border-[#0D6E47] dark:border-[#34D399] ring-1 ring-[#0D6E47] dark:ring-[#34D399]'
                  : 'bg-white dark:bg-[#0F1C15] border-[#D7E2D8] dark:border-[#1F3528] hover:border-[#0D6E47] dark:hover:border-[#34D399] hover:bg-[#FAFDFB] dark:hover:bg-[#122219]'
              }`}
            >
              <div className="flex items-center justify-between gap-2 w-full">
                <span className="text-xs font-semibold text-[#425B4B] dark:text-[#A6C0B0]">
                  {card.label}
                </span>
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    isModalOpen ? 'text-[#0D6E47] dark:text-[#34D399]' : 'text-[#8FA395]'
                  }`}
                />
              </div>
              <div className="font-display text-2xl font-bold text-[#0C1C12] dark:text-[#ECFDF4] font-mono tabular-nums tracking-tight">
                {card.value}
              </div>
              <div className="pt-1.5 border-t border-[#E2EAE3] dark:border-[#1B3124] flex items-center justify-between gap-2 w-full">
                <span className="text-[11px] text-[#617869] dark:text-[#86A392] truncate">
                  {card.sub}
                </span>
                <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-[#0D6E47] dark:text-[#34D399] shrink-0">
                  <MapPin className="w-3 h-3" />
                  Regional
                  <ChevronRight className="w-3 h-3" />
                </span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Overview Dual Row: Assigned Team Targets (7 cols) + Hyderabad Upcoming Events (5 cols) */}
      {activeKpiTab === null && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
          <div className="xl:col-span-7">
            {(() => {
              const myNameLower = (currentUser.name || '').trim().toLowerCase();
              const matchesMe = (actorUid?: string | null, actorName?: string | null) =>
                (actorUid && actorUid === currentUser.uid) ||
                (myNameLower && String(actorName || '').trim().toLowerCase() === myNameLower);
              const matchesRow = (row: any) =>
                matchesMe(row.actorUid, row.actorName) ||
                matchesMe(row.recordedBy, row.recordedByName) ||
                matchesMe(row.createdBy, row.createdByName);

              const myFeedbackCount = (weekFeedbackList || []).filter(matchesRow).length;
              const mySalesInr = (weekSalesList || [])
                .filter(matchesRow)
                .reduce((sum: number, s: any) => sum + Number(s.totalRevenue || 0), 0);
              const myCouponsCount = (weekCouponsList || [])
                .filter(matchesRow)
                .reduce((sum: number, c: any) => sum + Number(c.couponsCount || 0), 0);
              const myLeadsCount = (weekLeadsList || []).filter(matchesRow).length;
              const myRechargesCount = (weekRechargesList || []).filter(
                (r: any) => matchesRow(r) && (Boolean(r.recharged) || Number(r.rechargeAmount || 0) > 0)
              ).length;
              const myAssignedEventsCount = weekEvents.filter((ev) => {
                const email = (currentUser.email || '').trim().toLowerCase();
                const name = (currentUser.name || '').trim().toLowerCase();
                return (
                  (email && Array.isArray(ev.assignedEmails) && ev.assignedEmails.some((em) => String(em || '').trim().toLowerCase() === email)) ||
                  (name && Array.isArray(ev.assignedMemberNames) && ev.assignedMemberNames.some((nm) => String(nm || '').trim().toLowerCase() === name))
                );
              }).length;

              const targetProgress = computeMemberTargetProgress(
                {
                  eventsParticipated: myAssignedEventsCount || weekEvents.length || 1,
                  leadsCount: myLeadsCount,
                  rechargesCount: myRechargesCount,
                  couponsCount: myCouponsCount,
                  salesRevenueInr: mySalesInr,
                  feedbackCount: myFeedbackCount,
                },
                data.teamTargets,
                undefined,
                currentUser.memberTier || currentUser.roleName || 'Full-Timer'
              );

              return (
                <div className="h-full bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-4 sm:p-5 flex flex-col justify-between gap-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#E2EAE3] dark:border-[#1B3124]">
                    <div className="flex items-center gap-2.5">
                      <Target className="w-4 h-4 text-[#0D6E47] dark:text-[#34D399] shrink-0" />
                      <div>
                        <div className="text-xs font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
                          Assigned Team Targets ({targetProgress.cadence})
                        </div>
                        <div className="text-[11px] text-[#617869] dark:text-[#86A392] font-mono tabular-nums">
                          {targetProgress.metCount}/{targetProgress.activeKpiCount} met · {targetProgress.overallPct}% attainment
                        </div>
                      </div>
                    </div>
                    <div className="w-full sm:w-40 bg-[#F3F6F3] dark:bg-[#15261D] rounded-full h-2.5 overflow-hidden border border-[#D7E2D8] dark:border-[#1F3528]">
                      <div
                        className="bg-[#0D6E47] dark:bg-[#10B981] h-full rounded-full transition-all duration-500"
                        style={{ width: `${targetProgress.overallBarPct}%` }}
                      />
                    </div>
                  </div>

                  <div className="divide-y divide-[#E2EAE3] dark:divide-[#1B3124]">
                    {targetProgress.kpis.map((kpi) => (
                      <div key={kpi.key} className="py-2.5 first:pt-0 last:pb-0 space-y-1.5">
                        <div className="flex items-center justify-between gap-3 text-xs">
                          <span className="font-medium text-[#0C1C12] dark:text-[#ECFDF4]">
                            {kpi.label}
                          </span>
                          <div className="flex items-center gap-2.5 font-mono tabular-nums">
                            <span className="text-xs font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
                              {kpi.unit === 'inr' ? `₹${kpi.achieved.toLocaleString('en-IN')}` : kpi.achieved}
                              <span className="font-normal text-[#617869] dark:text-[#86A392]">
                                {' '}/ {kpi.unit === 'inr' ? `₹${kpi.target.toLocaleString('en-IN')}` : kpi.target}
                              </span>
                            </span>
                            <span
                              className={`text-[10px] font-bold w-10 text-right ${
                                kpi.pct >= 100
                                  ? 'text-[#0D6E47] dark:text-[#34D399]'
                                  : kpi.pct >= 60
                                  ? 'text-[#B45309] dark:text-[#FBBF24]'
                                  : 'text-[#DC2626] dark:text-[#FCA5A5]'
                              }`}
                            >
                              {kpi.pct}%
                            </span>
                          </div>
                        </div>
                        <div className="w-full bg-[#EAF0EA] dark:bg-[#15261D] rounded-full h-1.5 overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              kpi.pct >= 100 ? 'bg-[#0D6E47] dark:bg-[#10B981]' : 'bg-[#D97706]'
                            }`}
                            style={{ width: `${kpi.barPct}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })()}
          </div>

          <div className="xl:col-span-5">
            <HyderabadEventsRadarView
              currentUser={currentUser}
              onNavigate={onNavigate}
              variant="strip"
              onOpenFullView={() => setActiveKpiTab('hyderabad-events')}
            />
          </div>
        </div>
      )}

      {activeKpiTab === null && (
        <AttendanceGeoCheckInPanel
          currentUser={currentUser}
          events={weekEvents}
          onNavigate={onNavigate}
          variant="executive"
        />
      )}

      {/* Interactive Tab Drilldown OR Default Weekly Performance Analytics */}
      {activeKpiTab === null ? (
        <div className="bg-white border border-[#E2EAE3] rounded-xl p-4 sm:p-5 space-y-5">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-[#E2EAE3] pb-3.5">
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <h3 className="text-sm font-semibold text-[#111C14]">Weekly Performance Analytics</h3>
                {k.weekRoi !== null && k.weekRoi !== undefined && (
                  <button
                    type="button"
                    onClick={() => setRegionalModalMetric('sales')}
                    className={`px-2 py-0.5 rounded border text-[11px] font-mono font-semibold tabular-nums cursor-pointer hover:opacity-85 ${
                      Number(k.weekRoi) >= 0
                        ? 'bg-[#E8F5ED] border-[#BFE3CD] text-[#166534]'
                        : 'bg-[#FEF2F2] border-[#FECACA] text-[#B91C1C]'
                    }`}
                  >
                    ROI {k.weekRoi}% · Regional
                  </button>
                )}
              </div>
              <p className="text-[11px] text-[#6B7F71] mt-0.5">
                Click any KPI card or conversion funnel step to view its granular regional breakdown modal.
              </p>
            </div>
            <div className="flex items-center gap-1 p-1 bg-[#F3F7F4] border border-[#E2EAE3] rounded-lg overflow-x-auto max-w-full">
              {[
                { id: 'daily', label: 'Daily & Events' },
                { id: 'products', label: 'Products & Sentiment' },
                { id: 'complaints', label: `Product Complaints (${productComplaints.totalComplaints || 0})` },
                { id: 'locations', label: 'Locations & POCs' },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setAnalyticsTab(t.id as any)}
                  className={`px-3 py-1.5 min-h-[40px] sm:min-h-0 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap transition-colors ${
                    analyticsTab === t.id
                      ? t.id === 'complaints'
                        ? 'bg-[#B91C1C] text-white'
                        : 'bg-[#166534] text-white'
                      : 'text-[#526658] hover:text-[#111C14]'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          {/* Weekly Conversion Funnel Pipeline */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
            {(() => {
              const sampleRate =
                weeklyFunnel.footfall > 0
                  ? `${((weeklyFunnel.samples / weeklyFunnel.footfall) * 100).toFixed(0)}% of reach`
                  : '0% of reach';
              const trialRate =
                weeklyFunnel.trials > 0
                  ? `${((weeklyFunnel.trialsConverted / weeklyFunnel.trials) * 100).toFixed(0)}% converted`
                  : '0% converted';
              const steps: {
                label: string;
                value: string;
                sub: string;
                tone: string;
                modalKind: RegionalMetricKind;
              }[] = [
                {
                  label: '1. Footfall',
                  value: Number(weeklyFunnel.footfall || 0).toLocaleString('en-IN'),
                  sub: `${k.totalEvents} active event${k.totalEvents === 1 ? '' : 's'}`,
                  tone: 'border-[#E2EAE3] bg-[#FAFDFB] text-[#111C14]',
                  modalKind: 'reach',
                },
                {
                  label: '2. Samples',
                  value: Number(weeklyFunnel.samples || 0).toLocaleString('en-IN'),
                  sub: sampleRate,
                  tone: 'border-[#E2EAE3] bg-[#FAFDFB] text-[#111C14]',
                  modalKind: 'reach',
                },
                {
                  label: '3. Trials',
                  value: Number(weeklyFunnel.trials || 0).toLocaleString('en-IN'),
                  sub: `${weeklyFunnel.trialsConverted || 0} converted · ${trialRate}`,
                  tone: 'border-[#E2EAE3] bg-[#FAFDFB] text-[#111C14]',
                  modalKind: 'reach',
                },
                {
                  label: '4. Paid Buyers',
                  value: Number(weeklyFunnel.buyersCount || 0).toLocaleString('en-IN'),
                  sub: `INR ${combinedSalesAndRecharge.toLocaleString('en-IN')} revenue`,
                  tone: 'border-[#BBF7D0] bg-[#F0F7F2] text-[#166534]',
                  modalKind: 'sales',
                },
                {
                  label: '5. App & Coupons',
                  value: `${weeklyFunnel.appInstalls || 0} / ${weeklyFunnel.couponsGiven || 0}`,
                  sub: `${weeklyFunnel.complaintsCount || 0} product complaints`,
                  tone: 'border-[#E2EAE3] bg-[#FAFDFB] text-[#111C14]',
                  modalKind: 'coupons',
                },
              ];
              return steps.map((step) => (
                <button
                  key={step.label}
                  type="button"
                  onClick={() => setRegionalModalMetric(step.modalKind)}
                  className={`text-left rounded-lg border p-3 hover:border-[#166534] transition-colors cursor-pointer ${step.tone}`}
                >
                  <div className="flex items-center justify-between gap-1 text-[11px] font-medium text-[#526658]">
                    <span>{step.label}</span>
                    <MapPin className="w-3 h-3 text-[#8FA395] shrink-0" />
                  </div>
                  <div className="mt-1 text-base font-bold font-mono tabular-nums">{step.value}</div>
                  <div className="mt-0.5 text-[11px] text-[#6B7F71] truncate">{step.sub}</div>
                </button>
              ));
            })()}
          </div>

          {analyticsTab === 'daily' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div>
                  <h4 className="text-xs font-semibold text-[#111C14] mb-3">Daily Reach &amp; Revenue</h4>
                  {!data.monthlyPerformance || data.monthlyPerformance.length === 0 ? (
                    <div className="h-60 border border-dashed border-[#E2EAE3] rounded-lg flex items-center justify-center text-xs text-[#6B7F71]">
                      No daily event data recorded this week yet.
                    </div>
                  ) : (
                    <div className="h-60">
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart data={data.monthlyPerformance}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#E2EAE3" />
                          <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#526658' }} />
                          <YAxis yAxisId="left" tick={{ fontSize: 11, fill: '#526658' }} />
                          <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 11, fill: '#166534' }} />
                          <Tooltip />
                          <Legend wrapperStyle={{ fontSize: 11 }} />
                          <Line yAxisId="left" type="monotone" dataKey="footfall" name="Reach" stroke="#16A34A" strokeWidth={2} />
                          <Line yAxisId="right" type="monotone" dataKey="revenue" name="Revenue (INR)" stroke="#0F3D22" strokeWidth={2} />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                </div>

                <div>
                  <h4 className="text-xs font-semibold text-[#111C14] mb-3">Community vs Gym vs Retail</h4>
                  {!data.formatComparison || data.formatComparison.length === 0 ? (
                    <div className="h-60 border border-dashed border-[#E2EAE3] rounded-lg flex items-center justify-center text-xs text-[#6B7F71]">
                      No channel comparison records for this week yet.
                    </div>
                  ) : (
                    <div className="h-60">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={data.formatComparison}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#E2EAE3" />
                          <XAxis dataKey="category" tick={{ fontSize: 10, fill: '#526658' }} />
                          <YAxis tick={{ fontSize: 11, fill: '#526658' }} />
                          <Tooltip />
                          <Legend wrapperStyle={{ fontSize: 11 }} />
                          <Bar dataKey="footfall" name="Footfall" fill="#166534" radius={[4, 4, 0, 0]} />
                          <Bar dataKey="samples" name="Samples" fill="#EAB308" radius={[4, 4, 0, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                </div>
              </div>

              {/* Event-by-Event Performance Scorecard */}
              <div className="border border-[#E2EAE3] rounded-lg overflow-hidden">
                <div className="px-4 py-2.5 bg-[#F8FAF8] border-b border-[#E2EAE3] flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-semibold text-[#111C14]">
                      Event-by-Event Performance Scorecard ({eventScorecards.length})
                    </h4>
                    <p className="text-[11px] text-[#6B7F71]">
                      Click any event to open full day logs, attendance, sales, and photo AI audits.
                    </p>
                  </div>
                  <span className="text-[11px] font-mono tabular-nums text-[#526658]">
                    Expenses INR {Number(k.totalWeekExpenses || 0).toLocaleString('en-IN')} · Travel INR{' '}
                    {Number(k.totalTravelAllowanceInr || 0).toLocaleString('en-IN')} · Samples INR{' '}
                    {Number(k.totalSamplesCostInr || 0).toLocaleString('en-IN')} ·{' '}
                    <span className={Number(k.remainingWeeklyBudgetInr || 0) >= 0 ? 'text-[#166534] font-semibold' : 'text-[#DC2626] font-semibold'}>
                      Rem Budget INR {Number(k.remainingWeeklyBudgetInr ?? 0).toLocaleString('en-IN')}
                    </span>
                  </span>
                </div>

                {eventScorecards.length === 0 ? (
                  <div className="p-6 text-center text-xs text-[#6B7F71]">
                    No events recorded in the active week yet.
                  </div>
                ) : (
                  <>
                    {/* Mobile Event Scorecard Cards */}
                    <div className="md:hidden divide-y divide-[#E2EAE3] text-xs">
                      {eventScorecards.map((ev) => (
                        <button
                          key={ev.id}
                          type="button"
                          onClick={() => onNavigate('event-details', ev.id)}
                          className="w-full text-left p-3.5 space-y-2 hover:bg-[#FAFDFB] cursor-pointer"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono font-semibold text-[#166534]">
                              {ev.eventCode}
                              {ev.fmNumber ? ` · FM ${ev.fmNumber}` : ''}
                            </span>
                            <span className="px-1.5 py-0.5 rounded border border-[#E2EAE3] bg-[#FAFDFB] text-[10px] font-medium text-[#111C14]">
                              {ev.status}
                            </span>
                          </div>
                          <div className="font-semibold text-[#111C14]">{ev.name}</div>
                          <div className="text-[11px] text-[#6B7F71]">
                            {ev.category} · {ev.location} · {ev.eventDate}
                          </div>
                          <div className="grid grid-cols-3 gap-2 pt-1 text-[11px] font-mono tabular-nums">
                            <div>
                              <span className="text-[#6B7F71] block">Reach / Samples</span>
                              <span className="font-semibold text-[#111C14]">
                                {ev.footfall} / {ev.samples}
                              </span>
                            </div>
                            <div>
                              <span className="text-[#6B7F71] block">Revenue</span>
                              <span className="font-semibold text-[#166534]">
                                INR {Number(ev.revenue || 0).toLocaleString('en-IN')}
                              </span>
                            </div>
                            <div>
                              <span className="text-[#6B7F71] block">Fb / Leads / AI</span>
                              <span className={ev.complaintsCount > 0 ? 'font-semibold text-[#DC2626]' : 'text-[#526658]'}>
                                {ev.feedbackCount || 0} fb · {ev.leadsCount || 0} ld · {ev.mistakesFlaggedCount} flags
                              </span>
                            </div>
                          </div>
                        </button>
                      ))}
                    </div>

                    {/* Desktop Event Scorecard Table */}
                    <div className="hidden md:block overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-[#F8FAF8] text-[#526658] border-b border-[#E2EAE3]">
                          <tr>
                            <th className="py-2.5 px-3 font-medium">Event</th>
                            <th className="py-2.5 px-3 font-medium text-right">Reach / Samples</th>
                            <th className="py-2.5 px-3 font-medium text-right">Sales + App Rev</th>
                            <th className="py-2.5 px-3 font-medium text-right">Conv %</th>
                            <th className="py-2.5 px-3 font-medium text-right">App / Coupons</th>
                            <th className="py-2.5 px-3 font-medium text-right">Fb / Leads</th>
                            <th className="py-2.5 px-3 font-medium text-right">Complaints</th>
                            <th className="py-2.5 px-3 font-medium text-right">Photos / Flags</th>
                            <th className="py-2.5 px-3 font-medium text-right">Expense / ROI</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#E2EAE3]">
                          {eventScorecards.map((ev) => (
                            <tr
                              key={ev.id}
                              onClick={() => onNavigate('event-details', ev.id)}
                              className="hover:bg-[#FAFDFB] cursor-pointer transition-colors"
                            >
                              <td className="py-2.5 px-3">
                                <div className="flex items-center gap-1.5">
                                  <span className="font-mono font-semibold text-[#166534]">{ev.eventCode}</span>
                                  <span className="px-1.5 py-0.5 rounded border border-[#E2EAE3] bg-[#F8FAF8] text-[10px] text-[#526658]">
                                    {ev.status}
                                  </span>
                                </div>
                                <div className="font-medium text-[#111C14] mt-0.5">{ev.name}</div>
                                <div className="text-[11px] text-[#6B7F71]">
                                  {ev.location} · {ev.eventDate}
                                </div>
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#111C14]">
                                <div className="font-semibold">{Number(ev.footfall || 0).toLocaleString('en-IN')}</div>
                                <div className="text-[11px] text-[#6B7F71]">{ev.samples} samples</div>
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                                <div className="font-bold text-[#166534]">
                                  INR {Number(ev.revenue || 0).toLocaleString('en-IN')}
                                </div>
                                <div className="text-[11px] text-[#6B7F71]">
                                  S {ev.salesRevenue} · A {ev.appRevenue}
                                </div>
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#111C14]">
                                <div className="font-semibold">{ev.conversionRatePct}%</div>
                                <div className="text-[11px] text-[#6B7F71]">{ev.unitsSold} units</div>
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#111C14]">
                                <div>{ev.appInstalls} installs</div>
                                <div className="text-[11px] text-[#6B7F71]">{ev.couponsCount} coupons</div>
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#111C14]">
                                <div>{ev.feedbackCount || 0} fb</div>
                                <div className="text-[11px] text-[#166534] font-semibold">
                                  {ev.leadsCount || 0} leads
                                </div>
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                                <span
                                  className={`inline-block px-2 py-0.5 rounded border text-[11px] font-semibold ${
                                    ev.complaintsCount > 0
                                      ? 'bg-[#FEF2F2] border-[#FECACA] text-[#DC2626]'
                                      : 'bg-[#F0F7F2] border-[#BBF7D0] text-[#166534]'
                                  }`}
                                >
                                  {ev.complaintsCount}
                                </span>
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                                <div className="text-[#111C14]">{ev.photosCount} photos</div>
                                <div
                                  className={`text-[11px] ${
                                    ev.mistakesFlaggedCount > 0 ? 'text-[#B45309] font-semibold' : 'text-[#6B7F71]'
                                  }`}
                                >
                                  {ev.mistakesFlaggedCount} mistake{ev.mistakesFlaggedCount === 1 ? '' : 's'}
                                </div>
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                                <div className="text-[#111C14] font-semibold">
                                  INR {Number(ev.expenses || 0).toLocaleString('en-IN')}
                                </div>
                                {Number(ev.budget || 0) > 0 && (
                                  <div className="text-[10px] text-[#6B7F71]">
                                    of INR {Number(ev.budget).toLocaleString('en-IN')} bgt
                                  </div>
                                )}
                                <div
                                  className={`text-[11px] font-semibold ${
                                    ev.roiPct === null
                                      ? 'text-[#6B7F71]'
                                      : ev.roiPct >= 0
                                      ? 'text-[#166534]'
                                      : 'text-[#DC2626]'
                                  }`}
                                >
                                  {ev.roiPct === null ? 'No exp.' : `${ev.roiPct}% ROI`}
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </div>
            </div>
          )}

          {analyticsTab === 'products' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                <div>
                  <h4 className="text-xs font-semibold text-[#111C14] mb-3">Product-Wise Sales Revenue</h4>
                  {!data.productSales || data.productSales.length === 0 ? (
                    <div className="h-60 border border-dashed border-[#E2EAE3] rounded-lg flex items-center justify-center text-xs text-[#6B7F71]">
                      No product sales logged this week.
                    </div>
                  ) : (
                    <div className="h-60">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={data.productSales} layout="vertical" margin={{ left: 16 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#E2EAE3" />
                          <XAxis type="number" tick={{ fontSize: 10, fill: '#526658' }} />
                          <YAxis type="category" dataKey="product" width={115} tick={{ fontSize: 10, fill: '#111C14' }} />
                          <Tooltip />
                          <Bar dataKey="revenue" name="Revenue (INR)" fill="#15803D" radius={[0, 4, 4, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                </div>

                <div>
                  <h4 className="text-xs font-semibold text-[#111C14] mb-3">Customer Sentiment Distribution</h4>
                  {sentimentTotal === 0 ? (
                    <div className="h-60 border border-dashed border-[#E2EAE3] rounded-lg flex items-center justify-center text-xs text-[#6B7F71]">
                      No customer feedback recorded this week.
                    </div>
                  ) : (
                    <div className="h-60">
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie
                            data={data.sentimentDistribution}
                            dataKey="value"
                            nameKey="name"
                            cx="50%"
                            cy="50%"
                            innerRadius={44}
                            outerRadius={76}
                            paddingAngle={2}
                          >
                            {data.sentimentDistribution.map((entry: any) => (
                              <Cell key={entry.name} fill={SENTIMENT_COLORS[entry.name] || '#166534'} />
                            ))}
                          </Pie>
                          <Tooltip />
                          <Legend wrapperStyle={{ fontSize: 11 }} />
                        </PieChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                </div>

                <div className="flex flex-col justify-between gap-3 border border-[#E2EAE3] rounded-xl p-4 bg-[#FAFDFB]">
                  <div className="space-y-3">
                    <h4 className="text-xs font-semibold text-[#111C14]">Sentiment &amp; Complaints Split</h4>
                    <div className="grid grid-cols-2 gap-2.5 text-xs">
                      <div className="p-3 rounded-lg bg-white border border-[#BBF7D0]">
                        <div className="text-[11px] text-[#526658]">Positive Taste / Praise</div>
                        <div className="mt-1 text-lg font-bold font-mono tabular-nums text-[#166534]">
                          {k.positiveFeedback || 0}
                        </div>
                      </div>
                      <div className="p-3 rounded-lg bg-white border border-[#FECACA]">
                        <div className="text-[11px] text-[#526658]">Product Complaints</div>
                        <div className="mt-1 text-lg font-bold font-mono tabular-nums text-[#DC2626]">
                          {productComplaints.totalComplaints || 0}
                        </div>
                      </div>
                    </div>
                    <p className="text-[11px] text-[#526658] leading-relaxed">
                      Product issues and negative complaints are isolated from positive taste feedback so teams can inspect quality, packaging, price, and availability gaps directly.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setAnalyticsTab('complaints')}
                    className="w-full min-h-[40px] px-3.5 py-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C] text-xs font-semibold flex items-center justify-between gap-2 hover:bg-[#FEE2E2] cursor-pointer"
                  >
                    <span className="flex items-center gap-1.5">
                      <ShieldAlert className="w-4 h-4 shrink-0" />
                      Open Dedicated Product Complaints
                    </span>
                    <ArrowRight className="w-4 h-4 shrink-0" />
                  </button>
                </div>
              </div>

              {data.productSales && data.productSales.length > 0 && (
                <div className="border border-[#E2EAE3] rounded-lg overflow-hidden">
                  <div className="px-4 py-2.5 bg-[#F8FAF8] border-b border-[#E2EAE3] text-xs font-semibold text-[#111C14]">
                    SKU-Wise Sales Breakdown
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[#FAFDFB] text-[#526658] border-b border-[#E2EAE3]">
                        <tr>
                          <th className="py-2 px-4 font-medium">Product SKU</th>
                          <th className="py-2 px-3 font-medium text-right">Units Sold</th>
                          <th className="py-2 px-3 font-medium text-right">Avg Revenue / Unit</th>
                          <th className="py-2 px-4 font-medium text-right">Total Revenue</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E2EAE3]">
                        {data.productSales.map((p: any) => {
                          const units = Number(p.units || 0);
                          const rev = Number(p.revenue || 0);
                          return (
                            <tr key={p.product} className="hover:bg-[#FAFDFB]">
                              <td className="py-2 px-4 font-medium text-[#111C14]">{p.product}</td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums text-[#526658]">
                                {units.toLocaleString('en-IN')}
                              </td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums text-[#526658]">
                                {units > 0 ? `INR ${Math.round(rev / units).toLocaleString('en-IN')}` : '-'}
                              </td>
                              <td className="py-2 px-4 text-right font-mono tabular-nums font-semibold text-[#166534]">
                                INR {rev.toLocaleString('en-IN')}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {analyticsTab === 'complaints' && (
            <div className="space-y-6">
              {/* Complaints KPI Strip */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="p-3.5 rounded-lg border border-[#FECACA] bg-[#FEF2F2]">
                  <div className="text-[11px] font-medium text-[#991B1B]">Total Complaints</div>
                  <div className="mt-1 text-lg font-bold font-mono tabular-nums text-[#B91C1C]">
                    {productComplaints.totalComplaints || 0}
                  </div>
                </div>
                <div className="p-3.5 rounded-lg border border-[#FDE68A] bg-[#FFFBEB]">
                  <div className="text-[11px] font-medium text-[#92400E]">Open Backlog</div>
                  <div className="mt-1 text-lg font-bold font-mono tabular-nums text-[#B45309]">
                    {productComplaints.openComplaints || 0}
                  </div>
                </div>
                <div className="p-3.5 rounded-lg border border-[#E2EAE3] bg-[#FAFDFB]">
                  <div className="text-[11px] text-[#526658]">Most Flagged Product</div>
                  <div className="mt-1 text-sm font-bold text-[#111C14] truncate">
                    {productComplaints.byProduct?.[0]?.product || 'None'}
                  </div>
                  <div className="text-[11px] font-mono text-[#6B7F71]">
                    {productComplaints.byProduct?.[0]?.total || 0} complaint
                    {productComplaints.byProduct?.[0]?.total === 1 ? '' : 's'}
                  </div>
                </div>
                <div className="p-3.5 rounded-lg border border-[#E2EAE3] bg-[#FAFDFB]">
                  <div className="text-[11px] text-[#526658]">Top Issue Category</div>
                  <div className="mt-1 text-sm font-bold text-[#111C14] truncate">
                    {productComplaints.byCategory?.[0]?.category || 'None'}
                  </div>
                  <div className="text-[11px] font-mono text-[#6B7F71]">
                    {productComplaints.byCategory?.[0]?.count || 0} report
                    {productComplaints.byCategory?.[0]?.count === 1 ? '' : 's'}
                  </div>
                </div>
              </div>

              {/* Complaints Charts */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div>
                  <h4 className="text-xs font-semibold text-[#111C14] mb-3 flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 text-[#DC2626]" />
                    Complaints by Product (Total vs High/Critical)
                  </h4>
                  {!productComplaints.byProduct || productComplaints.byProduct.length === 0 ? (
                    <div className="h-60 border border-dashed border-[#E2EAE3] rounded-lg flex items-center justify-center text-xs text-[#6B7F71]">
                      Zero product complaints logged in this week.
                    </div>
                  ) : (
                    <div className="h-60">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={productComplaints.byProduct} layout="vertical" margin={{ left: 16 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#E2EAE3" />
                          <XAxis type="number" allowDecimals={false} tick={{ fontSize: 10, fill: '#526658' }} />
                          <YAxis type="category" dataKey="product" width={120} tick={{ fontSize: 10, fill: '#111C14' }} />
                          <Tooltip />
                          <Legend wrapperStyle={{ fontSize: 11 }} />
                          <Bar dataKey="total" name="Total Complaints" fill="#EA580C" radius={[0, 4, 4, 0]} />
                          <Bar dataKey="highSeverityCount" name="High / Critical" fill="#DC2626" radius={[0, 4, 4, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                </div>

                <div>
                  <h4 className="text-xs font-semibold text-[#111C14] mb-3">
                    Complaints by Issue Category
                  </h4>
                  {!productComplaints.byCategory || productComplaints.byCategory.length === 0 ? (
                    <div className="h-60 border border-dashed border-[#E2EAE3] rounded-lg flex items-center justify-center text-xs text-[#6B7F71]">
                      No complaint categories recorded this week.
                    </div>
                  ) : (
                    <div className="h-60">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={productComplaints.byCategory}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#E2EAE3" />
                          <XAxis dataKey="category" tick={{ fontSize: 10, fill: '#526658' }} />
                          <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#526658' }} />
                          <Tooltip />
                          <Bar dataKey="count" name="Complaints" radius={[4, 4, 0, 0]}>
                            {productComplaints.byCategory.map((_: any, i: number) => (
                              <Cell key={i} fill={CHART_GREENS[i % CHART_GREENS.length]} />
                            ))}
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                </div>
              </div>

              {/* Product-Wise Complaint Scorecard Table */}
              {productComplaints.byProduct && productComplaints.byProduct.length > 0 && (
                <div className="border border-[#E2EAE3] rounded-lg overflow-hidden">
                  <div className="px-4 py-2.5 bg-[#F8FAF8] border-b border-[#E2EAE3] text-xs font-semibold text-[#111C14]">
                    Product-Wise Complaint Scorecard
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[#FAFDFB] text-[#526658] border-b border-[#E2EAE3]">
                        <tr>
                          <th className="py-2.5 px-4 font-medium">Product</th>
                          <th className="py-2.5 px-3 font-medium text-right">Total</th>
                          <th className="py-2.5 px-3 font-medium text-right">Negative</th>
                          <th className="py-2.5 px-3 font-medium text-right">High / Critical</th>
                          <th className="py-2.5 px-3 font-medium text-right">Open</th>
                          <th className="py-2.5 px-4 font-medium">Top Issue Category</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E2EAE3]">
                        {productComplaints.byProduct.map((item: any) => (
                          <tr key={item.product} className="hover:bg-[#FAFDFB]">
                            <td className="py-2.5 px-4 font-semibold text-[#111C14]">{item.product}</td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-[#B91C1C]">
                              {item.total}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#526658]">
                              {item.negativeCount}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#DC2626] font-semibold">
                              {item.highSeverityCount}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#B45309]">
                              {item.openCount}
                            </td>
                            <td className="py-2.5 px-4">
                              <span className="inline-block px-2 py-0.5 rounded border border-[#E2EAE3] bg-[#FAFDFB] text-[11px] font-medium text-[#111C14]">
                                {item.topCategory}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Actionable Recent Complaints Feed */}
              <div className="border border-[#E2EAE3] rounded-lg overflow-hidden">
                <div className="px-4 py-2.5 bg-[#F8FAF8] border-b border-[#E2EAE3] flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-[#111C14]">
                    Recent Product Complaints Feed ({recentComplaintsList.length})
                  </span>
                  <span className="text-[11px] text-[#6B7F71]">
                    Click any complaint to inspect customer mobile &amp; event context.
                  </span>
                </div>
                {recentComplaintsList.length === 0 ? (
                  <div className="p-6 text-center text-xs text-[#6B7F71]">
                    No product complaints logged in this week.
                  </div>
                ) : (
                  <div className="divide-y divide-[#E2EAE3] text-xs">
                    {recentComplaintsList.map((c) => {
                      const phone = feedbackContacts[c.id];
                      return (
                        <div
                          key={c.id}
                          onClick={() => handleOpenFeedbackDetail(c)}
                          className="p-3.5 hover:bg-[#FAFDFB] cursor-pointer space-y-1.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono font-semibold text-[#166534]">
                                {c.feedbackCode || 'FB'}
                              </span>
                              <span className="font-semibold text-[#111C14]">{c.product}</span>
                              <span className="px-1.5 py-0.5 rounded border border-[#E2EAE3] bg-[#F8FAF8] text-[10px] font-medium text-[#526658]">
                                {c.category}
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="px-1.5 py-0.5 rounded border border-[#FECACA] bg-[#FEF2F2] text-[10px] font-semibold text-[#B91C1C]">
                                {c.severity} · {c.resolutionStatus || 'Open'}
                              </span>
                            </div>
                          </div>
                          <p className="text-[#111C14] leading-relaxed">{c.feedbackText}</p>
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#6B7F71]">
                            <div className="flex flex-wrap items-center gap-2">
                              <span>
                                {c.customerName || 'Anonymous'} · {c.eventName || 'Event'} ({c.eventCode}) · By{' '}
                                {c.actorName}
                              </span>
                              {phone && (
                                <a
                                  href={`tel:${phone}`}
                                  onClick={(e) => e.stopPropagation()}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#E8F5ED] border border-[#BFE3CD] text-[#166534] font-mono font-semibold hover:underline"
                                >
                                  <Phone className="w-3 h-3" />
                                  {phone}
                                </a>
                              )}
                            </div>
                            <span className="font-mono tabular-nums">{c.feedbackDate}</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {analyticsTab === 'locations' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#E2EAE3]">
                <span className="text-xs text-[#526658]">
                  Inspect locality revenue, visitor footfall, leads, and conversions in a full interactive regional modal.
                </span>
                <button
                  type="button"
                  onClick={() => setRegionalModalMetric('sales')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#166534] text-white text-xs font-semibold hover:bg-[#14532D] cursor-pointer whitespace-nowrap"
                >
                  <MapPin className="w-3.5 h-3.5" />
                  Open Regional Breakdown Modal
                </button>
              </div>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div>
                <h4 className="text-xs font-semibold text-[#111C14] mb-3">Location-Wise Performance</h4>
                {!data.locationPerformance || data.locationPerformance.length === 0 ? (
                  <div className="h-60 border border-dashed border-[#E2EAE3] rounded-lg flex items-center justify-center text-xs text-[#6B7F71]">
                    No location metrics recorded this week.
                  </div>
                ) : (
                  <div className="h-60">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={data.locationPerformance}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#E2EAE3" />
                        <XAxis dataKey="location" tick={{ fontSize: 10, fill: '#526658' }} />
                        <YAxis tick={{ fontSize: 11, fill: '#526658' }} />
                        <Tooltip />
                        <Legend wrapperStyle={{ fontSize: 11 }} />
                        <Bar dataKey="revenue" name="Revenue (INR)" fill="#166534" radius={[4, 4, 0, 0]} />
                        <Bar dataKey="footfall" name="Footfall" fill="#EAB308" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>

              <div>
                <h4 className="text-xs font-semibold text-[#111C14] mb-3">POC Event Execution</h4>
                {!data.teamExecution || data.teamExecution.length === 0 ? (
                  <div className="h-60 border border-dashed border-[#E2EAE3] rounded-lg flex items-center justify-center text-xs text-[#6B7F71]">
                    No POC execution data recorded this week.
                  </div>
                ) : (
                  <div className="h-60">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={data.teamExecution}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#E2EAE3" />
                        <XAxis dataKey="leader" tick={{ fontSize: 11, fill: '#526658' }} />
                        <YAxis tick={{ fontSize: 11, fill: '#526658' }} />
                        <Tooltip />
                        <Legend wrapperStyle={{ fontSize: 11 }} />
                        <Bar dataKey="footfall" name="Footfall" fill="#0F3D22" radius={[4, 4, 0, 0]} />
                        <Bar dataKey="samples" name="Samples" fill="#16A34A" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>
            </div>
            </div>
          )}
        </div>
      ) : (
        /* Focused Single-Tab View */
        <div className="bg-white border border-[#E2EAE3] rounded-xl overflow-hidden text-xs">
          {/* Drilldown Header */}
          <div className="px-4 sm:px-5 py-3.5 border-b border-[#E2EAE3] bg-[#FAFDFB] flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setActiveKpiTab(null)}
                className="flex items-center gap-1.5 px-2.5 py-1.5 border border-[#E2EAE3] bg-white rounded-lg text-xs font-medium text-[#111C14] hover:bg-[#F3F7F4] cursor-pointer whitespace-nowrap"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Weekly Analytics
              </button>
              <h3 className="text-sm font-semibold text-[#111C14]">
                {activeKpiTab === 'events' && `Events Conducted This Week (${weekEvents.length})`}
                {activeKpiTab === 'reach' && 'Reach, Sampling & Product Trials This Week'}
                {activeKpiTab === 'sales' && 'Sales & App Wallet Revenue This Week'}
                {activeKpiTab === 'feedback' && `Customer Feedback This Week (${weekFeedbackList.length})`}
                {activeKpiTab === 'leads' && `Collecting Lead — Stall Walk-Ins (${weekLeadsList.length})`}
                {activeKpiTab === 'coupons' && `Farm Visit Coupons Issued This Week (${k.totalCouponsGiven || 0})`}
                {activeKpiTab === 'launch-reviews' && `New Launch Product Tasting & Reviews (${weekLaunchReviewsList.length})`}
                {activeKpiTab === 'hyderabad-events' && 'Upcoming Events in Hyderabad — Corporate, Kids, Marathons, Schools & Colleges'}
              </h3>
            </div>

            <div className="flex items-center gap-3">
              {activeKpiTab !== 'hyderabad-events' && (
                <button
                  type="button"
                  onClick={() => setRegionalModalMetric(activeKpiTab)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#166534] bg-white text-[#166534] text-xs font-semibold hover:bg-[#F0F7F2] cursor-pointer whitespace-nowrap"
                >
                  <MapPin className="w-3.5 h-3.5" />
                  Regional Modal
                </button>
              )}
              {activeKpiTab === 'events' && (
                <button
                  type="button"
                  onClick={() => onNavigate('events')}
                  className="text-xs font-medium text-[#166534] hover:underline flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  Open All Events <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
              {(activeKpiTab === 'sales' || activeKpiTab === 'coupons' || activeKpiTab === 'leads') && (
                <button
                  type="button"
                  onClick={() => onNavigate('sales')}
                  className="text-xs font-medium text-[#166534] hover:underline flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  Open Sales, Leads &amp; App <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
              {activeKpiTab === 'feedback' && (
                <button
                  type="button"
                  onClick={() => onNavigate('feedback')}
                  className="text-xs font-medium text-[#166534] hover:underline flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  Open Customer Feedback <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* TAB: EVENTS THIS WEEK */}
          {activeKpiTab === 'events' && (
            <div>
              {weekEvents.length === 0 ? (
                <div className="p-8 text-center text-[#526658] space-y-3">
                  <div>No BTL events scheduled or conducted in the current week yet.</div>
                  {isFullTimer && (
                    <button
                      type="button"
                      onClick={() => onNavigate('create-event')}
                      className="px-4 py-2 bg-[#166534] text-white rounded-lg font-medium cursor-pointer"
                    >
                      Schedule Event
                    </button>
                  )}
                </div>
              ) : (
                <>
                  {/* Mobile cards */}
                  <div className="md:hidden divide-y divide-[#E2EAE3]">
                    {weekEvents.map((ev) => {
                      const fmCode = ev.fmNumber || ev.smNumber;
                      return (
                        <div
                          key={ev.id}
                          onClick={() => onNavigate('event-details', ev.id)}
                          className="p-4 space-y-1.5 active:bg-[#F8FAF8] cursor-pointer"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono font-semibold text-[#166534]">
                              {ev.eventCode}
                              {fmCode ? ` · FM ${fmCode}` : ''}
                            </span>
                            <span className="font-mono text-[11px] font-medium text-[#111C14]">
                              {ev.status}
                            </span>
                          </div>
                          <div className="text-sm font-semibold text-[#111C14]">{ev.name}</div>
                          <div className="text-[11px] text-[#526658]">
                            {ev.category} · {ev.venueName || ev.location}
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#526658] font-mono tabular-nums">
                            <span>POC: {ev.pocName || ev.teamLeaderName}</span>
                            <span>
                              {ev.eventDate} · {ev.actualFootfall} reach · {ev.samplesDistributed} samples
                            </span>
                          </div>
                          {Array.isArray(ev.assignedMemberNames) && ev.assignedMemberNames.length > 0 && (
                            <div className="text-[11px] text-[#6B7F71] truncate">
                              Team: {ev.assignedMemberNames.join(', ')}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {/* Desktop table */}
                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-left">
                      <thead className="bg-[#F8FAF8] text-[#526658] border-b border-[#E2EAE3]">
                        <tr>
                          <th className="py-2.5 px-4 font-medium">Code / FM #</th>
                          <th className="py-2.5 px-4 font-medium">Event Name &amp; Channel</th>
                          <th className="py-2.5 px-4 font-medium">Location / Venue</th>
                          <th className="py-2.5 px-4 font-medium">POC &amp; Team</th>
                          <th className="py-2.5 px-4 font-medium">Date</th>
                          <th className="py-2.5 px-3 font-medium text-right">Footfall</th>
                          <th className="py-2.5 px-3 font-medium text-right">Samples</th>
                          <th className="py-2.5 px-4 font-medium">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E2EAE3]">
                        {weekEvents.map((ev) => {
                          const fmCode = ev.fmNumber || ev.smNumber;
                          return (
                            <tr
                              key={ev.id}
                              onClick={() => onNavigate('event-details', ev.id)}
                              className="hover:bg-[#F8FAF8] cursor-pointer transition-colors"
                            >
                              <td className="py-2.5 px-4 whitespace-nowrap">
                                <div className="font-mono text-[#166534] font-semibold">{ev.eventCode}</div>
                                {fmCode && <div className="font-mono text-[11px] text-[#526658]">FM {fmCode}</div>}
                              </td>
                              <td className="py-2.5 px-4">
                                <div className="font-medium text-[#111C14]">{ev.name}</div>
                                <div className="text-[11px] text-[#6B7F71]">{ev.category}</div>
                              </td>
                              <td className="py-2.5 px-4 text-[#526658]">
                                <div>{ev.location}</div>
                                {ev.venueName && ev.venueName !== ev.location && (
                                  <div className="text-[11px] text-[#6B7F71] truncate max-w-[200px]">{ev.venueName}</div>
                                )}
                              </td>
                              <td className="py-2.5 px-4 text-[#526658]">
                                <div className="font-medium text-[#111C14]">{ev.pocName || ev.teamLeaderName}</div>
                                {Array.isArray(ev.assignedMemberNames) && ev.assignedMemberNames.length > 0 && (
                                  <div className="text-[11px] text-[#6B7F71] max-w-[200px] truncate">
                                    {ev.assignedMemberNames.join(', ')}
                                  </div>
                                )}
                              </td>
                              <td className="py-2.5 px-4 font-mono tabular-nums text-[#526658] whitespace-nowrap">
                                {ev.eventDate}
                              </td>
                              <td className="py-2.5 px-3 font-mono tabular-nums text-right text-[#111C14]">
                                {Number(ev.actualFootfall || 0).toLocaleString('en-IN')}
                              </td>
                              <td className="py-2.5 px-3 font-mono tabular-nums text-right text-[#526658]">
                                {Number(ev.samplesDistributed || 0).toLocaleString('en-IN')}
                              </td>
                              <td className="py-2.5 px-4 font-medium text-[#111C14] whitespace-nowrap">
                                {ev.status}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          )}

          {/* TAB: REACH & SAMPLES */}
          {activeKpiTab === 'reach' && (
            <div className="p-4 sm:p-5 space-y-5">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="p-3.5 rounded-lg border border-[#E2EAE3] bg-[#FAFDFB]">
                  <div className="text-[11px] text-[#526658]">Consumers Reached</div>
                  <div className="mt-1 text-lg font-bold font-mono tabular-nums text-[#111C14]">
                    {Number(k.totalConsumersReached || 0).toLocaleString('en-IN')}
                  </div>
                </div>
                <div className="p-3.5 rounded-lg border border-[#E2EAE3] bg-[#FAFDFB]">
                  <div className="text-[11px] text-[#526658]">Samples Distributed</div>
                  <div className="mt-1 text-lg font-bold font-mono tabular-nums text-[#166534]">
                    {Number(k.totalSamplesDistributed || 0).toLocaleString('en-IN')}
                  </div>
                </div>
                <div className="p-3.5 rounded-lg border border-[#E2EAE3] bg-[#FAFDFB]">
                  <div className="text-[11px] text-[#526658]">Product Trials</div>
                  <div className="mt-1 text-lg font-bold font-mono tabular-nums text-[#111C14]">
                    {Number(k.totalTrials || 0).toLocaleString('en-IN')}
                  </div>
                </div>
                <div className="p-3.5 rounded-lg border border-[#E2EAE3] bg-[#FAFDFB]">
                  <div className="text-[11px] text-[#526658]">Trial Conversions</div>
                  <div className="mt-1 text-lg font-bold font-mono tabular-nums text-[#166534]">
                    {totalTrialsConverted.toLocaleString('en-IN')}
                  </div>
                </div>
              </div>

              <div>
                <h4 className="font-semibold text-[#111C14] mb-2.5">
                  Reach &amp; Sampling Breakdown by Event
                </h4>
                {weekEvents.length === 0 ? (
                  <div className="p-4 border border-[#E2EAE3] rounded-lg text-[#6B7F71]">
                    No events recorded this week yet.
                  </div>
                ) : (
                  <div className="overflow-x-auto border border-[#E2EAE3] rounded-lg">
                    <table className="w-full text-left">
                      <thead className="bg-[#F8FAF8] text-[#526658] border-b border-[#E2EAE3]">
                        <tr>
                          <th className="py-2.5 px-4 font-medium">Event</th>
                          <th className="py-2.5 px-3 font-medium">Location</th>
                          <th className="py-2.5 px-3 font-medium text-right">Footfall</th>
                          <th className="py-2.5 px-4 font-medium text-right">Samples Distributed</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E2EAE3]">
                        {weekEvents.map((ev) => (
                          <tr
                            key={ev.id}
                            onClick={() => onNavigate('event-details', ev.id)}
                            className="hover:bg-[#F8FAF8] cursor-pointer"
                          >
                            <td className="py-2.5 px-4">
                              <div className="font-medium text-[#111C14]">{ev.name}</div>
                              <div className="text-[11px] font-mono text-[#166534]">{ev.eventCode}</div>
                            </td>
                            <td className="py-2.5 px-3 text-[#526658]">{ev.location}</td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-[#111C14]">
                              {Number(ev.actualFootfall || 0).toLocaleString('en-IN')}
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[#166534] font-semibold">
                              {Number(ev.samplesDistributed || 0).toLocaleString('en-IN')}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {weekTrialsList.length > 0 && (
                <div>
                  <h4 className="font-semibold text-[#111C14] mb-2.5">
                    Logged Product Trials ({weekTrialsList.length})
                  </h4>
                  <div className="overflow-x-auto border border-[#E2EAE3] rounded-lg">
                    <table className="w-full text-left">
                      <thead className="bg-[#F8FAF8] text-[#526658] border-b border-[#E2EAE3]">
                        <tr>
                          <th className="py-2.5 px-4 font-medium">Product</th>
                          <th className="py-2.5 px-3 font-medium">Event</th>
                          <th className="py-2.5 px-3 font-medium text-right">Trials</th>
                          <th className="py-2.5 px-3 font-medium text-right">Converted</th>
                          <th className="py-2.5 px-4 font-medium text-right">Date</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E2EAE3]">
                        {weekTrialsList.map((t) => (
                          <tr key={t.id} className="hover:bg-[#FAFDFB]">
                            <td className="py-2.5 px-4 font-medium text-[#111C14]">{t.productName}</td>
                            <td className="py-2.5 px-3 text-[#526658]">{t.eventName || 'Event'}</td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#111C14]">
                              {t.trialsCount}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#166534] font-semibold">
                              {t.convertedCount}
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[#6B7F71]">
                              {t.trialDate}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB: SALES & APP REVENUE */}
          {activeKpiTab === 'sales' && (
            <div className="p-4 sm:p-5 space-y-5">
              <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
                <div className="p-3.5 rounded-lg border border-[#BBF7D0] bg-[#F0F7F2]">
                  <div className="text-[11px] text-[#166534] font-medium">Combined Revenue</div>
                  <div className="mt-1 text-lg font-bold font-mono tabular-nums text-[#166534]">
                    INR {combinedSalesAndRecharge.toLocaleString('en-IN')}
                  </div>
                </div>
                <div className="p-3.5 rounded-lg border border-[#E2EAE3] bg-[#FAFDFB]">
                  <div className="text-[11px] text-[#526658]">Direct Product Sales</div>
                  <div className="mt-1 text-lg font-bold font-mono tabular-nums text-[#111C14]">
                    INR {Number(k.totalSalesGenerated || 0).toLocaleString('en-IN')}
                  </div>
                </div>
                <div className="p-3.5 rounded-lg border border-[#E2EAE3] bg-[#FAFDFB]">
                  <div className="text-[11px] text-[#526658]">App Wallet Recharges ({Number(k.totalRechargesCount || 0)})</div>
                  <div className="mt-1 text-lg font-bold font-mono tabular-nums text-[#111C14]">
                    INR {Number(k.totalRechargeAmount || 0).toLocaleString('en-IN')}
                  </div>
                </div>
                <div className="p-3.5 rounded-lg border border-[#E2EAE3] bg-[#FAFDFB]">
                  <div className="text-[11px] text-[#526658]">App Installs</div>
                  <div className="mt-1 text-lg font-bold font-mono tabular-nums text-[#111C14]">
                    {Number(k.totalAppInstalls || 0)}
                  </div>
                </div>
                <div className="p-3.5 rounded-lg border border-[#E2EAE3] bg-[#FAFDFB]">
                  <div className="text-[11px] text-[#526658]">Remaining Weekly Budget</div>
                  <div
                    className={`mt-1 text-lg font-bold font-mono tabular-nums ${
                      Number(k.remainingWeeklyBudgetInr ?? 0) >= 0 ? 'text-[#166534]' : 'text-[#DC2626]'
                    }`}
                  >
                    INR {Number(k.remainingWeeklyBudgetInr ?? 0).toLocaleString('en-IN')}
                  </div>
                  <div className="text-[10px] text-[#6B7F71] font-mono tabular-nums">
                    Spent {Number(k.totalAllInWeekSpend || 0).toLocaleString('en-IN')} / {Number(k.allocatedWeeklyBudgetInr || 0).toLocaleString('en-IN')}
                  </div>
                </div>
              </div>

              {rechargeSuccessMsg && (
                <div className="p-3 rounded-lg border border-[#BBF7D0] bg-[#F0F7F2] text-xs text-[#166534]">
                  {rechargeSuccessMsg}
                </div>
              )}

              {/* Quick App Install & Wallet Recharge Form */}
              <form
                onSubmit={handleQuickCreateRecharge}
                className="p-4 rounded-xl border border-[#E2EAE3] bg-[#FAFDFB] space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-[#111C14]">
                      Quick App Install &amp; Wallet Recharge (1-Tap)
                    </div>
                    <div className="text-[11px] text-[#6B7F71]">
                      Pick event &amp; amount preset to log instantly.
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowQuickRechargeOptional((v) => !v)}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[#166534] cursor-pointer"
                  >
                    <span>Optional Customer &amp; Plan</span>
                    {showQuickRechargeOptional ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                  </button>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {[0, 500, 1000, 1500, 2000].map((amt) => (
                    <button
                      key={amt}
                      type="button"
                      onClick={() =>
                        setRechargeForm({
                          ...rechargeForm,
                          rechargeAmount: amt,
                          appInstalled: true,
                          recharged: amt > 0,
                        })
                      }
                      className={`min-h-[38px] px-3 py-1 rounded-lg border font-mono text-xs font-semibold cursor-pointer transition-colors ${
                        rechargeForm.rechargeAmount === amt
                          ? 'bg-[#166534] text-white border-[#166534]'
                          : 'bg-white text-[#111C14] border-[#E2EAE3]'
                      }`}
                    >
                      {amt === 0 ? '₹0 Install Only' : `₹${amt.toLocaleString('en-IN')}`}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setRechargeForm({ ...rechargeForm, appInstalled: !rechargeForm.appInstalled })}
                    className={`min-h-[38px] px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                      rechargeForm.appInstalled ? 'bg-[#E6F4EA] border-[#166534] text-[#166534]' : 'bg-white border-[#E2EAE3] text-[#6B7F71]'
                    }`}
                  >
                    {rechargeForm.appInstalled ? '✓ Installed' : 'Installed'}
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                  <select
                    required
                    value={rechargeForm.eventId}
                    onChange={(e) => setRechargeForm({ ...rechargeForm, eventId: e.target.value })}
                    className="lg:col-span-2 min-h-[42px] px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white text-xs text-[#111C14] focus:outline-none focus:border-[#166534]"
                  >
                    {weekEvents.length === 0 ? (
                      <option value="">No active week event</option>
                    ) : (
                      weekEvents.map((ev) => (
                        <option key={ev.id} value={ev.id}>
                          {ev.eventCode} — {ev.name}
                        </option>
                      ))
                    )}
                  </select>
                  <input
                    type="number"
                    min={0}
                    step={50}
                    value={rechargeForm.rechargeAmount}
                    onChange={(e) => {
                      const val = Math.max(0, Number(e.target.value));
                      setRechargeForm({ ...rechargeForm, rechargeAmount: val, recharged: val > 0 });
                    }}
                    placeholder="Recharge INR"
                    className="min-h-[42px] px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white text-xs font-mono text-[#111C14] focus:outline-none focus:border-[#166534]"
                  />
                  <button
                    type="submit"
                    disabled={savingRecharge || weekEvents.length === 0}
                    className="min-h-[42px] px-4 py-2 rounded-lg bg-[#166534] text-white text-xs font-semibold hover:bg-[#14532D] disabled:opacity-50 cursor-pointer"
                  >
                    {savingRecharge ? 'Saving...' : 'Log Recharge'}
                  </button>
                </div>
                {showQuickRechargeOptional && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
                    <VoiceTextField
                      value={rechargeForm.customerName}
                      onValueChange={(val) => setRechargeForm({ ...rechargeForm, customerName: val })}
                      placeholder="Customer Name (optional)"
                      className="px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white text-xs text-[#111C14] focus:outline-none focus:border-[#166534]"
                    />
                    <VoiceTextField
                      type="tel"
                      inputMode="tel"
                      value={rechargeForm.mobileNumber}
                      onValueChange={(val) => setRechargeForm({ ...rechargeForm, mobileNumber: val })}
                      placeholder="Mobile Number (optional)"
                      className="px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white text-xs font-mono text-[#111C14] focus:outline-none focus:border-[#166534]"
                    />
                    <VoiceTextField
                      value={rechargeForm.planType}
                      onValueChange={(val) => setRechargeForm({ ...rechargeForm, planType: val })}
                      placeholder="Plan (e.g. 30-Day A2 Subscription)"
                      className="px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white text-xs text-[#111C14] focus:outline-none focus:border-[#166534]"
                    />
                  </div>
                )}
              </form>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                {/* Product Sales Log */}
                <div className="border border-[#E2EAE3] rounded-lg overflow-hidden">
                  <div className="px-4 py-2.5 bg-[#F8FAF8] border-b border-[#E2EAE3] font-semibold text-[#111C14]">
                    Product Sales Entries ({weekSalesList.length})
                  </div>
                  {weekSalesList.length === 0 ? (
                    <div className="p-4 text-[#6B7F71]">No direct product sales recorded this week.</div>
                  ) : (
                    <div className="divide-y divide-[#E2EAE3] max-h-80 overflow-y-auto">
                      {weekSalesList.map((s) => (
                        <div
                          key={s.id}
                          onClick={() => s.eventId && onNavigate('event-details', s.eventId)}
                          className="p-3 flex items-center justify-between gap-3 hover:bg-[#FAFDFB] cursor-pointer"
                        >
                          <div className="min-w-0">
                            <div className="font-medium text-[#111C14] truncate">{s.productName}</div>
                            <div className="text-[11px] text-[#6B7F71] truncate">
                              {s.eventName || 'Event'} · {s.unitsSold} units · {s.salesDate}
                            </div>
                          </div>
                          <div className="font-mono font-bold text-[#166534] tabular-nums shrink-0">
                            INR {Number(s.totalRevenue || 0).toLocaleString('en-IN')}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* App Recharges Log */}
                <div className="border border-[#E2EAE3] rounded-lg overflow-hidden">
                  <div className="px-4 py-2.5 bg-[#F8FAF8] border-b border-[#E2EAE3] font-semibold text-[#111C14]">
                    App Wallet Recharges ({weekRechargesList.length})
                  </div>
                  {weekRechargesList.length === 0 ? (
                    <div className="p-4 text-[#6B7F71]">No app installs or recharges logged this week.</div>
                  ) : (
                    <div className="divide-y divide-[#E2EAE3] max-h-80 overflow-y-auto">
                      {weekRechargesList.map((r) => (
                        <div
                          key={r.id}
                          onClick={() => r.eventId && onNavigate('event-details', r.eventId)}
                          className="p-3 flex items-center justify-between gap-3 hover:bg-[#FAFDFB] cursor-pointer"
                        >
                          <div className="min-w-0">
                            <div className="font-medium text-[#111C14] truncate">
                              {r.customerName || 'Customer'}
                              {r.mobileMasked ? ` · ${r.mobileMasked}` : ''} ·{' '}
                              {r.appInstalled ? 'Installed' : 'Existing'}
                            </div>
                            <div className="text-[11px] text-[#6B7F71] truncate">
                              {r.eventName || 'Event'} · By {r.recordedByName} · {r.rechargeDate}
                            </div>
                          </div>
                          <div className="font-mono font-bold text-[#166534] tabular-nums shrink-0">
                            INR {Number(r.rechargeAmount || 0).toLocaleString('en-IN')}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* TAB: CUSTOMER FEEDBACK */}
          {activeKpiTab === 'feedback' && (
            <div className="p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1 p-1 bg-[#F3F7F4] border border-[#E2EAE3] rounded-lg">
                  {(['ALL', 'Positive', 'Neutral', 'Negative'] as const).map((sent) => (
                    <button
                      key={sent}
                      type="button"
                      onClick={() => setFeedbackFilter(sent)}
                      className={`px-3 py-1 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap ${
                        feedbackFilter === sent
                          ? 'bg-[#166534] text-white'
                          : 'text-[#526658] hover:text-[#111C14]'
                      }`}
                    >
                      {sent === 'ALL' ? `All (${weekFeedbackList.length})` : sent}
                    </button>
                  ))}
                </div>
                <span className="font-mono tabular-nums text-[11px] text-[#526658]">
                  {k.positiveFeedback} positive · {k.neutralFeedback || 0} neutral · {k.negativeFeedback} negative
                </span>
              </div>

              {filteredFeedbackList.length === 0 ? (
                <div className="p-6 border border-[#E2EAE3] rounded-lg text-center text-[#6B7F71]">
                  No customer feedback matching this sentiment in the current week.
                </div>
              ) : (
                <div className="divide-y divide-[#E2EAE3] border border-[#E2EAE3] rounded-lg">
                  {filteredFeedbackList.map((f) => {
                    const phone = feedbackContacts[f.id];
                    return (
                      <div
                        key={f.id}
                        onClick={() => handleOpenFeedbackDetail(f)}
                        className="p-3.5 hover:bg-[#FAFDFB] cursor-pointer space-y-1.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono font-semibold text-[#166534]">
                              {f.feedbackCode || 'FB'}
                            </span>
                            <span className="font-semibold text-[#111C14]">{f.product}</span>
                            <span className="text-[#526658]">· {f.category}</span>
                          </div>
                          <span
                            className={`font-semibold ${
                              f.sentiment === 'Positive'
                                ? 'text-[#16A34A]'
                                : f.sentiment === 'Negative'
                                ? 'text-[#DC2626]'
                                : 'text-[#526658]'
                            }`}
                          >
                            {f.sentiment} ({f.severity})
                          </span>
                        </div>
                        <p className="text-[#111C14] leading-relaxed">{f.feedbackText}</p>
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#6B7F71]">
                          <div className="flex flex-wrap items-center gap-2">
                            <span>
                              {f.customerName || 'Anonymous'} · {f.eventName || 'Event'} ({f.location}) · By {f.actorName}
                            </span>
                            {phone && (
                              <a
                                href={`tel:${phone}`}
                                onClick={(e) => e.stopPropagation()}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#E8F5ED] border border-[#BFE3CD] text-[#166534] font-mono font-semibold hover:underline"
                              >
                                <Phone className="w-3 h-3" />
                                {phone}
                              </a>
                            )}
                          </div>
                          <span className="font-mono tabular-nums">{f.feedbackDate}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* TAB: COLLECTING LEAD */}
          {activeKpiTab === 'leads' && (
            <div className="p-4 sm:p-5 space-y-5">
              {leadSuccessMsg && (
                <div className="p-3 rounded-lg border border-[#BBF7D0] bg-[#F0F7F2] text-xs text-[#166534]">
                  {leadSuccessMsg}
                </div>
              )}

              {/* Quick Collecting Lead Capture Form */}
              <form
                onSubmit={handleQuickCreateLead}
                className="p-4 rounded-xl border border-[#E2EAE3] bg-[#FAFDFB] space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-[#111C14]">
                      Quick Lead Capture (&lt;5 seconds)
                    </div>
                    <div className="text-[11px] text-[#6B7F71]">
                      Enter phone number &amp; tap Save — name is optional.
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowQuickLeadOptional((v) => !v)}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[#166534] cursor-pointer"
                  >
                    <span>Optional Product &amp; Notes</span>
                    {showQuickLeadOptional ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
                  <select
                    required
                    value={leadForm.eventId}
                    onChange={(e) => setLeadForm({ ...leadForm, eventId: e.target.value })}
                    className="lg:col-span-2 min-h-[42px] px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white text-xs text-[#111C14] focus:outline-none focus:border-[#166534]"
                  >
                    {weekEvents.length === 0 ? (
                      <option value="">No active week event</option>
                    ) : (
                      weekEvents.map((ev) => (
                        <option key={ev.id} value={ev.id}>
                          {ev.eventCode} — {ev.name}
                        </option>
                      ))
                    )}
                  </select>
                  <VoiceTextField
                    type="tel"
                    inputMode="tel"
                    value={leadForm.mobileNumber}
                    onValueChange={(val) => setLeadForm({ ...leadForm, mobileNumber: val })}
                    placeholder="Phone Number *"
                    className="min-h-[42px] px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white text-xs font-mono text-[#111C14] focus:outline-none focus:border-[#166534]"
                  />
                  <VoiceTextField
                    value={leadForm.leadName}
                    onValueChange={(val) => setLeadForm({ ...leadForm, leadName: val })}
                    placeholder="Name (optional)"
                    className="min-h-[42px] px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white text-xs text-[#111C14] focus:outline-none focus:border-[#166534]"
                  />
                  <button
                    type="submit"
                    disabled={savingLead || weekEvents.length === 0 || (!leadForm.mobileNumber.trim() && !leadForm.leadName.trim())}
                    className="min-h-[42px] px-4 py-2 rounded-lg bg-[#166534] text-white text-xs font-semibold hover:bg-[#14532D] disabled:opacity-50 cursor-pointer"
                  >
                    {savingLead ? 'Saving...' : 'Save Lead'}
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {[
                    'Stall Walk-In Lead',
                    'Consumer Subscription',
                    'Home Trial Request',
                    'Society Bulk',
                    'Retailer Inquiry',
                  ].map((lt) => (
                    <button
                      key={lt}
                      type="button"
                      onClick={() => setLeadForm({ ...leadForm, leadType: lt })}
                      className={`min-h-[34px] px-2.5 py-1 rounded-lg border text-[11px] font-medium cursor-pointer ${
                        leadForm.leadType === lt
                          ? 'bg-[#166534] text-white border-[#166534]'
                          : 'bg-white text-[#111C14] border-[#E2EAE3]'
                      }`}
                    >
                      {lt}
                    </button>
                  ))}
                </div>
                {showQuickLeadOptional && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                    <select
                      value={leadForm.interestedProducts}
                      onChange={(e) => setLeadForm({ ...leadForm, interestedProducts: e.target.value })}
                      className="px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white text-xs text-[#111C14] focus:outline-none focus:border-[#166534]"
                    >
                      {SIDS_FARM_PRODUCTS.map((p) => (
                        <option key={p.name} value={p.name}>Interested: {p.name}</option>
                      ))}
                      <option value="Multiple / General Inquiry">Interested: General Inquiry</option>
                    </select>
                    <VoiceTextField
                      value={leadForm.notes}
                      onValueChange={(val) => setLeadForm({ ...leadForm, notes: val })}
                      placeholder="Notes (optional — callback time, tower, trial)"
                      className="px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white text-xs text-[#111C14] focus:outline-none focus:border-[#166534]"
                    />
                  </div>
                )}
              </form>

              {weekLeadsList.length === 0 ? (
                <div className="p-6 border border-[#E2EAE3] rounded-lg text-center text-[#6B7F71]">
                  No stall leads captured in this week yet.
                </div>
              ) : (
                <div className="overflow-x-auto border border-[#E2EAE3] rounded-lg">
                  <table className="w-full text-left">
                    <thead className="bg-[#F8FAF8] text-[#526658] border-b border-[#E2EAE3]">
                      <tr>
                        <th className="py-2.5 px-4 font-medium">Customer</th>
                        <th className="py-2.5 px-3 font-medium">Phone</th>
                        <th className="py-2.5 px-3 font-medium">Type &amp; Product</th>
                        <th className="py-2.5 px-3 font-medium">Event</th>
                        <th className="py-2.5 px-3 font-medium">Collected By</th>
                        <th className="py-2.5 px-4 font-medium text-right">Date</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2EAE3]">
                      {weekLeadsList.map((l) => {
                        const fullPhone = leadContacts[l.id];
                        return (
                          <tr
                            key={l.id}
                            onClick={() => l.eventId && onNavigate('event-details', l.eventId)}
                            className="hover:bg-[#FAFDFB] cursor-pointer"
                          >
                            <td className="py-2.5 px-4">
                              <div className="font-semibold text-[#111C14]">{l.leadName}</div>
                              {l.notes && (
                                <div className="text-[11px] text-[#6B7F71] truncate max-w-[220px]">{l.notes}</div>
                              )}
                            </td>
                            <td className="py-2.5 px-3 font-mono text-[#166534] font-semibold">
                              {fullPhone ? (
                                <a
                                  href={`tel:${fullPhone}`}
                                  onClick={(e) => e.stopPropagation()}
                                  className="inline-flex items-center gap-1 hover:underline"
                                >
                                  <Phone className="w-3 h-3" />
                                  {fullPhone}
                                </a>
                              ) : (
                                l.mobileMasked || '—'
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-[#526658]">
                              <div>{l.leadType}</div>
                              {l.interestedProducts && (
                                <div className="text-[11px] text-[#6B7F71]">{l.interestedProducts}</div>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-[#526658]">{l.eventName || 'Event'}</td>
                            <td className="py-2.5 px-3 text-[#111C14] font-medium">{l.actorName}</td>
                            <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[#6B7F71]">
                              {l.leadDate}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* TAB: FARM VISIT COUPONS */}
          {activeKpiTab === 'coupons' && (
            <div className="p-4 sm:p-5 space-y-4">
              <div className="grid grid-cols-3 gap-3">
                <div className="p-3.5 rounded-lg border border-[#E2EAE3] bg-[#FAFDFB]">
                  <div className="text-[11px] text-[#526658]">Total Coupons</div>
                  <div className="mt-1 text-lg font-bold font-mono tabular-nums text-[#166534]">
                    {k.totalCouponsGiven || 0}
                  </div>
                </div>
                <div className="p-3.5 rounded-lg border border-[#E2EAE3] bg-[#FAFDFB]">
                  <div className="text-[11px] text-[#526658]">Families Reached</div>
                  <div className="mt-1 text-lg font-bold font-mono tabular-nums text-[#111C14]">
                    {k.totalCouponRecipients || 0}
                  </div>
                </div>
                <div className="p-3.5 rounded-lg border border-[#E2EAE3] bg-[#FAFDFB]">
                  <div className="text-[11px] text-[#526658]">Issued Today</div>
                  <div className="mt-1 text-lg font-bold font-mono tabular-nums text-[#111C14]">
                    {tm.todayCouponsGiven || 0}
                  </div>
                </div>
              </div>

              {weekCouponsList.length === 0 ? (
                <div className="p-6 border border-[#E2EAE3] rounded-lg text-center text-[#6B7F71]">
                  No Farm Visit Coupons issued this week yet.
                </div>
              ) : (
                <div className="overflow-x-auto border border-[#E2EAE3] rounded-lg">
                  <table className="w-full text-left">
                    <thead className="bg-[#F8FAF8] text-[#526658] border-b border-[#E2EAE3]">
                      <tr>
                        <th className="py-2.5 px-4 font-medium">Customer &amp; Mobile</th>
                        <th className="py-2.5 px-3 font-medium">Event</th>
                        <th className="py-2.5 px-3 font-medium text-right">Coupons</th>
                        <th className="py-2.5 px-3 font-medium">Preferred Visit Date</th>
                        <th className="py-2.5 px-4 font-medium">Logged By</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2EAE3]">
                      {weekCouponsList.map((c) => (
                        <tr
                          key={c.id}
                          onClick={() => c.eventId && onNavigate('event-details', c.eventId)}
                          className="hover:bg-[#FAFDFB] cursor-pointer"
                        >
                          <td className="py-2.5 px-4">
                            <div className="font-medium text-[#111C14]">
                              {c.customerName || 'Family'}
                            </div>
                            <div className="text-[11px] font-mono text-[#6B7F71]">{c.mobileMasked}</div>
                          </td>
                          <td className="py-2.5 px-3 text-[#526658]">{c.eventName || 'Event'}</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-[#166534]">
                            {c.couponsCount}
                          </td>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-[#111C14]">
                            {c.preferredVisitDate || c.issuedDate}
                          </td>
                          <td className="py-2.5 px-4 text-[#526658]">{c.recordedByName}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* TAB: NEW LAUNCH TASTING & PRODUCT REVIEWS */}
          {activeKpiTab === 'launch-reviews' && (
            <div className="p-4 sm:p-5 space-y-5">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="p-3.5 rounded-lg border border-[#BBF7D0] bg-[#F0F7F2]">
                  <div className="text-[11px] text-[#166534] font-medium">Taste Samples Given</div>
                  <div className="mt-1 text-lg font-bold font-mono tabular-nums text-[#166534]">
                    {k.totalLaunchSamplesGiven || 0}
                  </div>
                </div>
                <div className="p-3.5 rounded-lg border border-[#E2EAE3] bg-[#FAFDFB]">
                  <div className="text-[11px] text-[#526658]">Product Reviews Logged</div>
                  <div className="mt-1 text-lg font-bold font-mono tabular-nums text-[#111C14]">
                    {k.totalLaunchReviews || 0}
                  </div>
                </div>
                <div className="p-3.5 rounded-lg border border-[#E2EAE3] bg-[#FAFDFB]">
                  <div className="text-[11px] text-[#526658]">Avg Taste Rating</div>
                  <div className="mt-1 text-lg font-bold font-mono tabular-nums text-[#D97706]">
                    {k.avgLaunchTasteRating ? `${k.avgLaunchTasteRating} / 5 ★` : '—'}
                  </div>
                </div>
                <div className="p-3.5 rounded-lg border border-[#E2EAE3] bg-[#FAFDFB]">
                  <div className="text-[11px] text-[#526658]">Purchase Intent (&ldquo;Will Buy&rdquo;)</div>
                  <div className="mt-1 text-lg font-bold font-mono tabular-nums text-[#166534]">
                    {k.launchWillBuyPct || 0}%
                  </div>
                </div>
              </div>

              {launchSuccessMsg && (
                <div className="p-3 rounded-lg border border-[#BBF7D0] bg-[#F0F7F2] text-xs text-[#166534]">
                  {launchSuccessMsg}
                </div>
              )}

              {/* Quick Upcoming Product Add Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl border border-[#E2EAE3] bg-[#F8FAF8]">
                <div className="text-[11px] text-[#526658]">
                  Active Pre-Launch SKUs for Field Tasting:{' '}
                  <strong className="text-[#111C14]">{launchCatalogProducts.length} products</strong>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAddLaunchSku((v) => !v)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#166534] text-[#166534] bg-white text-[11px] font-semibold hover:bg-[#F0F7F2] cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {showAddLaunchSku ? 'Close New SKU Form' : 'Add Upcoming Launch Product'}
                </button>
              </div>

              {showAddLaunchSku && (
                <form
                  onSubmit={handleAddUpcomingSku}
                  className="p-3.5 rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] flex flex-wrap items-center gap-2.5"
                >
                  <VoiceTextField
                    required
                    wrapperClassName="flex-1 min-w-[220px]"
                    value={newSkuName}
                    onValueChange={setNewSkuName}
                    placeholder="Upcoming Product Name (e.g., A2 Saffron Badam Milk 200ml) *"
                    className="px-3 py-2 border border-[#D7E2D8] rounded-lg bg-white text-xs text-[#111C14] focus:outline-none focus:border-[#166534]"
                  />
                  <VoiceTextField
                    wrapperClassName="sm:w-52"
                    value={newSkuCategory}
                    onValueChange={setNewSkuCategory}
                    placeholder="Category (e.g., Beverages)"
                    className="px-3 py-2 border border-[#D7E2D8] rounded-lg bg-white text-xs text-[#111C14] focus:outline-none focus:border-[#166534]"
                  />
                  <button
                    type="submit"
                    disabled={savingLaunchSku || !newSkuName.trim()}
                    className="px-4 py-2 rounded-lg bg-[#166534] text-white text-xs font-semibold hover:bg-[#14532D] disabled:opacity-50 cursor-pointer"
                  >
                    {savingLaunchSku ? 'Adding...' : 'Publish Test SKU'}
                  </button>
                </form>
              )}

              {/* Quick Executive New-Launch Taste Sample & Review Form */}
              <form
                onSubmit={handleQuickCreateLaunchReview}
                className="p-4 rounded-xl border border-[#E2EAE3] bg-[#FAFDFB] space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-[#111C14]">
                      Quick Launch Tasting &amp; Review (3-Tap Capture)
                    </div>
                    <div className="text-[11px] text-[#6B7F71]">
                      Tap stars, intent &amp; price reaction — comment text is optional.
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowQuickLaunchOptional((v) => !v)}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[#166534] cursor-pointer"
                  >
                    <span>Optional Customer &amp; Batch</span>
                    {showQuickLaunchOptional ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  <select
                    required
                    value={launchForm.eventId}
                    onChange={(e) => setLaunchForm({ ...launchForm, eventId: e.target.value })}
                    className="min-h-[42px] px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white text-xs text-[#111C14] focus:outline-none focus:border-[#166534]"
                  >
                    {weekEvents.length === 0 ? (
                      <option value="">No active week event</option>
                    ) : (
                      weekEvents.map((ev) => (
                        <option key={ev.id} value={ev.id}>
                          {ev.eventCode} — {ev.name}
                        </option>
                      ))
                    )}
                  </select>
                  <select
                    value={launchForm.selectedProductName}
                    onChange={(e) => {
                      const val = e.target.value;
                      const matched = launchCatalogProducts.find((p) => p.name === val);
                      setLaunchForm({
                        ...launchForm,
                        selectedProductName: val,
                        productCategory: matched?.category || 'Upcoming Launch',
                      });
                    }}
                    className="min-h-[42px] px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white text-xs text-[#111C14] focus:outline-none focus:border-[#166534]"
                  >
                    {launchCatalogProducts.map((p) => (
                      <option key={p.id} value={p.name}>
                        {p.name}
                      </option>
                    ))}
                    <option value="__CUSTOM__">+ Custom Upcoming Product</option>
                  </select>
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] text-[#526658] whitespace-nowrap">Samples:</span>
                    {[1, 2, 3, 5].map((cnt) => (
                      <button
                        key={cnt}
                        type="button"
                        onClick={() => setLaunchForm({ ...launchForm, samplesGiven: cnt })}
                        className={`min-h-[38px] px-2.5 py-1 rounded-lg border font-mono text-xs font-semibold cursor-pointer ${
                          launchForm.samplesGiven === cnt
                            ? 'bg-[#166534] text-white border-[#166534]'
                            : 'bg-white text-[#111C14] border-[#E2EAE3]'
                        }`}
                      >
                        {cnt}
                      </button>
                    ))}
                  </div>
                </div>

                {launchForm.selectedProductName === '__CUSTOM__' && (
                  <VoiceTextField
                    required
                    value={launchForm.customProductName}
                    onValueChange={(val) => setLaunchForm({ ...launchForm, customProductName: val })}
                    placeholder="Custom Product Name *"
                    className="min-h-[40px] px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white text-xs text-[#111C14] focus:outline-none focus:border-[#166534]"
                  />
                )}

                <div className="grid grid-cols-1 lg:grid-cols-3 gap-2.5 items-center">
                  <div className="flex items-center gap-1 min-h-[42px] px-2.5 py-1.5 border border-[#E2EAE3] rounded-lg bg-white">
                    <span className="text-[11px] text-[#526658] mr-1">Taste:</span>
                    {[1, 2, 3, 4, 5].map((star) => (
                      <button
                        key={star}
                        type="button"
                        onClick={() =>
                          setLaunchForm({
                            ...launchForm,
                            tasteRating: star,
                            sentiment: star >= 4 ? 'Positive' : star === 3 ? 'Neutral' : 'Negative',
                          })
                        }
                        aria-label={`Rate ${star} stars`}
                        className="p-1 cursor-pointer"
                      >
                        <Star
                          className={`w-5 h-5 ${
                            star <= launchForm.tasteRating ? 'fill-[#F59E0B] text-[#F59E0B]' : 'text-[#CBD5E1]'
                          }`}
                        />
                      </button>
                    ))}
                    <span className="ml-auto font-mono font-bold text-[#111C14] text-xs">
                      {launchForm.tasteRating}/5
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-1">
                    {(['Will Buy', 'Maybe', 'Not Interested'] as LaunchPurchaseIntent[]).map((intent) => (
                      <button
                        key={intent}
                        type="button"
                        onClick={() => setLaunchForm({ ...launchForm, purchaseIntent: intent })}
                        className={`min-h-[40px] px-2 py-1.5 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                          launchForm.purchaseIntent === intent
                            ? 'bg-[#166534] text-white border-[#166534]'
                            : 'bg-white text-[#111C14] border-[#E2EAE3]'
                        }`}
                      >
                        {intent}
                      </button>
                    ))}
                  </div>
                  <div className="grid grid-cols-3 gap-1">
                    {(['Value Deal', 'Worth It', 'Slightly Expensive'] as LaunchPriceFeedback[]).map((pf) => (
                      <button
                        key={pf}
                        type="button"
                        onClick={() => setLaunchForm({ ...launchForm, priceFeedback: pf })}
                        className={`min-h-[40px] px-2 py-1.5 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                          launchForm.priceFeedback === pf
                            ? 'bg-[#166534] text-white border-[#166534]'
                            : 'bg-white text-[#111C14] border-[#E2EAE3]'
                        }`}
                      >
                        {pf === 'Slightly Expensive' ? 'Expensive' : pf}
                      </button>
                    ))}
                  </div>
                </div>

                {showQuickLaunchOptional && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <VoiceTextField
                      value={launchForm.batchCode}
                      onValueChange={(val) => setLaunchForm({ ...launchForm, batchCode: val })}
                      placeholder="Batch / Variant (optional)"
                      className="px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white text-xs text-[#111C14] focus:outline-none focus:border-[#166534]"
                    />
                    <VoiceTextField
                      value={launchForm.customerName}
                      onValueChange={(val) => setLaunchForm({ ...launchForm, customerName: val })}
                      placeholder="Customer Name (optional)"
                      className="px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white text-xs text-[#111C14] focus:outline-none focus:border-[#166534]"
                    />
                    <VoiceTextField
                      type="tel"
                      inputMode="tel"
                      value={launchForm.mobileNumber}
                      onValueChange={(val) => setLaunchForm({ ...launchForm, mobileNumber: val })}
                      placeholder="Mobile (optional)"
                      className="px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white text-xs font-mono text-[#111C14] focus:outline-none focus:border-[#166534]"
                    />
                  </div>
                )}

                <div className="flex flex-wrap gap-1.5">
                  {['Rich & creamy taste', 'Great natural flavor', 'Good sweetness', 'Kids loved it', 'Will buy regularly'].map((tag) => {
                    const active = launchForm.reviewText.includes(tag);
                    return (
                      <button
                        key={tag}
                        type="button"
                        onClick={() =>
                          setLaunchForm((p) => ({
                            ...p,
                            reviewText: active
                              ? p.reviewText.replace(tag, '').replace(/^[,\s]+|[,\s]+$/g, '').trim()
                              : p.reviewText.trim()
                              ? `${p.reviewText.trim()}, ${tag}`
                              : tag,
                          }))
                        }
                        className={`min-h-[34px] px-2.5 py-1 rounded-lg border text-[11px] font-medium cursor-pointer ${
                          active
                            ? 'bg-[#166534] text-white border-[#166534]'
                            : 'bg-white text-[#111C14] border-[#E2EAE3]'
                        }`}
                      >
                        {tag}
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-col sm:flex-row gap-2.5">
                  <VoiceTextField
                    wrapperClassName="flex-1"
                    value={launchForm.reviewText}
                    onValueChange={(val) => setLaunchForm({ ...launchForm, reviewText: val })}
                    placeholder="Optional note (auto-saved from stars & intent if left blank)"
                    className="min-h-[42px] px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white text-xs text-[#111C14] focus:outline-none focus:border-[#166534]"
                  />
                  <button
                    type="submit"
                    disabled={
                      savingLaunchReview ||
                      weekEvents.length === 0 ||
                      (launchForm.selectedProductName === '__CUSTOM__' && !launchForm.customProductName.trim())
                    }
                    className="min-h-[42px] px-4 py-2 rounded-lg bg-[#166534] text-white text-xs font-semibold hover:bg-[#14532D] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                  >
                    {savingLaunchReview ? 'Saving...' : 'Save Tasting & Review'}
                  </button>
                </div>
              </form>

              {/* Product Filter & Collected Reviews List */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold text-[#111C14]">
                  Collected Tasting Reviews ({weekLaunchReviewsList.length})
                </div>
                <select
                  value={launchFilterProduct}
                  onChange={(e) => setLaunchFilterProduct(e.target.value)}
                  className="px-3 py-1.5 rounded-lg border border-[#E2EAE3] bg-white text-xs text-[#111C14]"
                >
                  <option value="ALL">All Upcoming Products</option>
                  {Array.from(new Set(weekLaunchReviewsList.map((r) => r.productName))).map((prod) => (
                    <option key={prod} value={prod}>
                      {prod}
                    </option>
                  ))}
                </select>
              </div>

              {weekLaunchReviewsList.length === 0 ? (
                <div className="p-6 border border-[#E2EAE3] rounded-lg text-center text-[#6B7F71]">
                  No new product launch tasting reviews recorded this week yet. Log one above or have field interns submit from Quick Field Entry.
                </div>
              ) : (
                <div className="divide-y divide-[#E2EAE3] border border-[#E2EAE3] rounded-lg">
                  {weekLaunchReviewsList
                    .filter((r) => launchFilterProduct === 'ALL' || r.productName === launchFilterProduct)
                    .map((rev) => (
                      <div key={rev.id} className="p-3.5 hover:bg-[#FAFDFB] space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono font-semibold text-[#166534]">{rev.reviewCode}</span>
                            <span className="font-semibold text-[#111C14]">{rev.productName}</span>
                            {rev.batchCode && (
                              <span className="text-[11px] text-[#526658]">({rev.batchCode})</span>
                            )}
                            <span className="text-[11px] font-mono text-[#526658]">
                              · {rev.samplesGiven} sample(s)
                            </span>
                          </div>
                          <div className="flex items-center gap-2 font-mono text-[11px]">
                            <span className="font-bold text-[#D97706]">{rev.tasteRating}/5 ★</span>
                            <span
                              className={`font-semibold ${
                                rev.purchaseIntent === 'Will Buy'
                                  ? 'text-[#16A34A]'
                                  : rev.purchaseIntent === 'Not Interested'
                                    ? 'text-[#DC2626]'
                                    : 'text-[#B45309]'
                              }`}
                            >
                              {rev.purchaseIntent}
                            </span>
                            {rev.priceFeedback && (
                              <span className="text-[#526658]">· {rev.priceFeedback}</span>
                            )}
                          </div>
                        </div>
                        <p className="text-[#111C14] leading-relaxed">&ldquo;{rev.reviewText}&rdquo;</p>
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#6B7F71]">
                          <span>
                            {rev.customerName || 'Taster'}
                            {rev.mobileMasked ? ` (${rev.mobileMasked})` : ''} · {rev.eventName || 'Event'} · Logged by{' '}
                            <strong className="text-[#111C14]">{rev.recordedByName}</strong> ({rev.recordedByRole === 'Full-Timer' ? 'Executive' : 'Intern'})
                          </span>
                          <span className="font-mono tabular-nums">{rev.reviewDate}</span>
                        </div>
                      </div>
                    ))}
                </div>
              )}
            </div>
          )}

          {activeKpiTab === 'hyderabad-events' && (
            <div className="p-4 sm:p-5">
              <HyderabadEventsRadarView
                currentUser={currentUser}
                onNavigate={onNavigate}
                variant="full"
              />
            </div>
          )}
        </div>
      )}

      {selectedFeedback && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setSelectedFeedback(null)}
        >
          <div
            className="w-full max-w-md bg-white border border-[#E2EAE3] rounded-2xl shadow-xl overflow-hidden text-xs"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-[#E2EAE3] flex items-center justify-between gap-2">
              <div>
                <div className="font-mono text-[11px] font-semibold text-[#166534]">
                  {selectedFeedback.feedbackCode || 'FB'}
                </div>
                <h4 className="font-display text-sm font-bold text-[#111C14]">
                  Customer Feedback Details
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setSelectedFeedback(null)}
                className="p-1.5 rounded-lg text-[#526658] hover:bg-[#F3F7F4] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-xl bg-[#FAFDFB] border border-[#E2EAE3]">
                <div>
                  <div className="text-[11px] text-[#6B7F71]">Customer Name</div>
                  <div className="mt-0.5 font-semibold text-[#111C14]">
                    {selectedFeedback.customerName || 'Anonymous'}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[#6B7F71]">Mobile Number</div>
                  {selectedFeedback.customerContact ? (
                    <div className="mt-0.5 flex items-center gap-2 flex-wrap">
                      <a
                        href={`tel:${selectedFeedback.customerContact}`}
                        className="inline-flex items-center gap-1 font-mono font-bold text-[#166534] hover:underline"
                      >
                        <Phone className="w-3.5 h-3.5" />
                        {selectedFeedback.customerContact}
                      </a>
                      <button
                        type="button"
                        onClick={() => {
                          if (navigator.clipboard) {
                            navigator.clipboard.writeText(selectedFeedback.customerContact).catch(() => {});
                          }
                          setCopiedPhone(true);
                          setTimeout(() => setCopiedPhone(false), 1800);
                        }}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-[#E2EAE3] bg-white text-[10px] font-medium cursor-pointer"
                      >
                        {copiedPhone ? <Check className="w-3 h-3 text-[#16A34A]" /> : <Copy className="w-3 h-3" />}
                        {copiedPhone ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                  ) : (
                    <div className="mt-0.5 text-[#6B7F71]">Not provided</div>
                  )}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2.5 text-[11px]">
                <div>
                  <span className="text-[#6B7F71]">Product:</span>{' '}
                  <strong className="text-[#111C14]">{selectedFeedback.product}</strong>
                </div>
                <div>
                  <span className="text-[#6B7F71]">Category:</span>{' '}
                  <strong className="text-[#111C14]">{selectedFeedback.category}</strong>
                </div>
                <div>
                  <span className="text-[#6B7F71]">Event:</span>{' '}
                  <strong className="text-[#111C14]">{selectedFeedback.eventName || 'Event'}</strong>
                </div>
                <div>
                  <span className="text-[#6B7F71]">Recorded By:</span>{' '}
                  <strong className="text-[#111C14]">{selectedFeedback.actorName}</strong>
                </div>
              </div>
              <div className="p-3 rounded-xl bg-[#FAFDFB] border border-[#E2EAE3] text-[#111C14] leading-relaxed">
                "{selectedFeedback.feedbackText}"
              </div>
              <div className="flex items-center justify-between pt-2 border-t border-[#E2EAE3]">
                <span className="font-mono text-[11px] text-[#6B7F71]">{selectedFeedback.feedbackDate}</span>
                {selectedFeedback.eventId && (
                  <button
                    type="button"
                    onClick={() => {
                      const evId = selectedFeedback.eventId;
                      setSelectedFeedback(null);
                      onNavigate('event-details', evId);
                    }}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#166534] text-white font-semibold cursor-pointer"
                  >
                    Open Event
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      <RegionalMetricModal
        isOpen={regionalModalMetric !== null}
        metricKind={regionalModalMetric || 'sales'}
        availableMetrics={executiveRegionalMetrics}
        scopeLabel={`${data?.activeWeek?.weekKey || 'Current Week'} · ${data?.activeWeek?.label || ''}`}
        dataset={{
          events: weekEvents,
          sales: weekSalesList,
          recharges: weekRechargesList,
          leads: weekLeadsList,
          coupons: weekCouponsList,
          feedback: weekFeedbackList,
          trials: weekTrialsList,
          launchReviews: weekLaunchReviewsList,
          travelTrips: data?.travelTrips || [],
          sampleUnitCostInr: Number(k.sampleUnitCostInr ?? 25),
        }}
        onSelectMetric={(kind) => setRegionalModalMetric(kind)}
        onClose={() => setRegionalModalMetric(null)}
        onOpenEvent={(eventId) => onNavigate('event-details', eventId)}
        onOpenInlineWorkspace={(kind) => {
          const validInline: KpiDrilldownTab[] = [
            'events',
            'reach',
            'sales',
            'feedback',
            'leads',
            'coupons',
            'launch-reviews',
          ];
          if (validInline.includes(kind as KpiDrilldownTab)) {
            setActiveKpiTab(kind as KpiDrilldownTab);
          }
        }}
      />
    </div>
  );
};
