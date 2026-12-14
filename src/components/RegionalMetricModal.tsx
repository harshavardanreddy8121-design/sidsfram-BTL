import React, { useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  Download,
  FlaskConical,
  IndianRupee,
  MapPin,
  MessageSquare,
  Search,
  Smartphone,
  Target,
  Ticket,
  TrendingUp,
  UserPlus,
  Users,
  Wallet,
  X,
  Zap,
} from 'lucide-react';
import { BtlEvent, LaunchProductReviewItem } from '../types';

export type RegionalMetricKind =
  | 'events'
  | 'reach'
  | 'sales'
  | 'feedback'
  | 'leads'
  | 'coupons'
  | 'launch-reviews'
  | 'cac'
  | 'sampling'
  | 'budget'
  | 'roi'
  | 'installations'
  | 'recharges'
  | 'footfall';

export interface RegionalMetricTabOption {
  id: RegionalMetricKind;
  label: string;
}

export interface RegionalMetricDataset {
  events: BtlEvent[];
  sales: any[];
  recharges: any[];
  leads: any[];
  coupons: any[];
  feedback: any[];
  trials: any[];
  launchReviews?: LaunchProductReviewItem[];
  travelTrips?: any[];
  sampleUnitCostInr?: number;
}

interface RegionalMetricModalProps {
  isOpen: boolean;
  metricKind: RegionalMetricKind;
  availableMetrics: RegionalMetricTabOption[];
  scopeLabel: string;
  dataset: RegionalMetricDataset;
  onSelectMetric: (kind: RegionalMetricKind) => void;
  onClose: () => void;
  onOpenEvent: (eventId: string) => void;
  onOpenInlineWorkspace?: (kind: RegionalMetricKind) => void;
}

interface ParsedGeo {
  locality: string;
  region: string;
  key: string;
}

const HYD_ZONES = [
  'puppalaguda',
  'kokapet',
  'nallagandla',
  'jubilee hills',
  'banjara hills',
  'madhapur',
  'kondapur',
  'gachibowli',
  'raidurg',
  'kphb',
  'miyapur',
  'manikonda',
  'hitech',
  'hi-tech',
  'secunderabad',
  'begumpet',
  'kompally',
  'uppal',
  'lb nagar',
  'tellapur',
  'financial district',
  'bachupally',
  'pragathi nagar',
  'attapur',
  'hyderabad',
];

const BLR_ZONES = [
  'indiranagar',
  'koramangala',
  'whitefield',
  'hsr',
  'jayanagar',
  'jp nagar',
  'bellandur',
  'marathahalli',
  'yelahanka',
  'malleshwaram',
  'bengaluru',
  'bangalore',
];

const TELANGANA_ZONES = ['shadnagar', 'warangal', 'karimnagar', 'nizamabad', 'khammam', 'telangana'];

function parseRegionAndLocality(rawLocation: string | undefined | null): ParsedGeo {
  const clean = String(rawLocation || '').trim();
  if (!clean) {
    return { locality: 'Unassigned Locality', region: 'Other Region', key: 'unassigned_locality|other_region' };
  }
  const parts = clean
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);

  if (parts.length >= 2) {
    const locality = parts[0];
    const region = parts[parts.length - 1];
    return {
      locality,
      region,
      key: `${locality.toLowerCase()}|${region.toLowerCase()}`,
    };
  }

  const lower = clean.toLowerCase();
  if (HYD_ZONES.some((z) => lower.includes(z))) {
    return {
      locality: clean,
      region: 'Hyderabad',
      key: `${lower}|hyderabad`,
    };
  }
  if (BLR_ZONES.some((z) => lower.includes(z))) {
    return {
      locality: clean,
      region: 'Bengaluru',
      key: `${lower}|bengaluru`,
    };
  }
  if (TELANGANA_ZONES.some((z) => lower.includes(z))) {
    return {
      locality: clean,
      region: 'Telangana',
      key: `${lower}|telangana`,
    };
  }

  return {
    locality: clean,
    region: clean,
    key: `${lower}|${lower}`,
  };
}

interface LocalityEventRow {
  id: string;
  eventCode: string;
  name: string;
  venueName: string;
  category: string;
  eventDate: string;
  status: string;
  pocName: string;
  footfall: number;
  samples: number;
  trialsCount: number;
  trialsConverted: number;
  salesRevenue: number;
  rechargeRevenue: number;
  combinedRevenue: number;
  unitsSold: number;
  appInstalls: number;
  rechargesCount: number;
  leadsCount: number;
  convertedLeadsCount: number;
  couponsCount: number;
  couponFamilies: number;
  feedbackCount: number;
  positiveFeedback: number;
  negativeFeedback: number;
  neutralFeedback: number;
  complaintsCount: number;
  launchReviewsCount: number;
  launchSamplesGiven: number;
  launchTasteRatingAvg: number | null;
  launchWillBuyCount: number;
  budgetInr: number;
  directSpendInr: number;
  travelSpendInr: number;
  sampleCostInr: number;
  allInSpendInr: number;
  verifiedConversions: number;
  trueCacInr: number | null;
  netRoiPct: number | null;
  samplingToSubPct: number;
  costPerLeadInr: number | null;
}

interface LocalityAggregate extends Omit<LocalityEventRow, 'id' | 'eventCode' | 'name' | 'venueName' | 'category' | 'eventDate' | 'status' | 'pocName'> {
  key: string;
  locality: string;
  region: string;
  eventsCount: number;
  completedEventsCount: number;
  reportsReadyCount: number;
  events: LocalityEventRow[];
  primaryValue: number;
  sharePct: number;
}

interface MetricDescriptor {
  title: string;
  subtitle: string;
  unitLabel: string;
  icon: any;
  primaryChartName: string;
  secondaryChartName?: string;
}

const METRIC_META: Record<RegionalMetricKind, MetricDescriptor> = {
  events: {
    title: 'Events Conducted — Regional Breakdown',
    subtitle: 'Zone and locality density across active, planned, and completed BTL activations.',
    unitLabel: 'Events',
    icon: CalendarDays,
    primaryChartName: 'Events',
    secondaryChartName: 'Completed',
  },
  reach: {
    title: 'Reach, Samples & Trials — Regional Breakdown',
    subtitle: 'Consumer footfall intercepted, tasting samples distributed, and trial conversions by locality.',
    unitLabel: 'Consumers Reached',
    icon: Users,
    primaryChartName: 'Footfall',
    secondaryChartName: 'Samples',
  },
  sales: {
    title: 'Sales & App Revenue — Regional Breakdown',
    subtitle: 'Direct stall product revenue and Sid\'s Farm app wallet recharges across localities.',
    unitLabel: 'Revenue (INR)',
    icon: IndianRupee,
    primaryChartName: 'Direct Sales (INR)',
    secondaryChartName: 'App Recharges (INR)',
  },
  feedback: {
    title: 'Customer Feedback & Sentiment — Regional Breakdown',
    subtitle: 'Sentiment distribution and isolated product complaints grouped by event locality.',
    unitLabel: 'Feedback Entries',
    icon: MessageSquare,
    primaryChartName: 'Positive',
    secondaryChartName: 'Negative / Complaints',
  },
  leads: {
    title: 'Stall Leads Pipeline — Regional Breakdown',
    subtitle: 'Walk-in consumer leads collected, conversion velocity, and lead share by locality.',
    unitLabel: 'Leads',
    icon: UserPlus,
    primaryChartName: 'Total Leads',
    secondaryChartName: 'Converted',
  },
  coupons: {
    title: 'Farm Visit Coupons — Regional Breakdown',
    subtitle: 'Farm visit invitation coupons distributed and participating families across localities.',
    unitLabel: 'Coupons',
    icon: Ticket,
    primaryChartName: 'Coupons Issued',
    secondaryChartName: 'Families Reached',
  },
  'launch-reviews': {
    title: 'New Launch Product Tasting — Regional Breakdown',
    subtitle: 'Pre-launch sample volume, taste ratings, and purchase intent across test localities.',
    unitLabel: 'Tasting Reviews',
    icon: FlaskConical,
    primaryChartName: 'Taste Samples',
    secondaryChartName: 'Reviews Logged',
  },
  cac: {
    title: 'True BTL CAC — Regional Efficiency Breakdown',
    subtitle: 'All-in acquisition cost (event spend + travel + samples) per verified conversion by locality.',
    unitLabel: 'True CAC (INR)',
    icon: Target,
    primaryChartName: 'True CAC (INR)',
    secondaryChartName: 'Conversions',
  },
  sampling: {
    title: 'Sampling → Subscription — Regional Funnel Breakdown',
    subtitle: 'Tasting-to-subscription conversion rate and paid subscriber output by locality.',
    unitLabel: 'Conversion %',
    icon: TrendingUp,
    primaryChartName: 'Subscriptions',
    secondaryChartName: 'Conv %',
  },
  budget: {
    title: 'Budget Utilization & Spend — Regional Breakdown',
    subtitle: 'All-in field spend, direct event expenses, travel allowance, and budget variance by locality.',
    unitLabel: 'All-In Spend (INR)',
    icon: Wallet,
    primaryChartName: 'Direct Spend (INR)',
    secondaryChartName: 'Travel + Samples (INR)',
  },
  roi: {
    title: 'Aggregated Event ROI — Regional P&L Breakdown',
    subtitle: 'Net return on investment and combined revenue vs all-in spend across regions.',
    unitLabel: 'Net ROI %',
    icon: TrendingUp,
    primaryChartName: 'Combined Revenue (INR)',
    secondaryChartName: 'All-In Spend (INR)',
  },
  installations: {
    title: 'App Installations — Regional Acquisition Breakdown',
    subtitle: 'Field-assisted Sid\'s Farm app installs and recharge follow-through by locality.',
    unitLabel: 'App Installs',
    icon: Smartphone,
    primaryChartName: 'App Installs',
    secondaryChartName: 'Paid Recharges',
  },
  recharges: {
    title: 'Wallet Recharges — Regional Revenue Breakdown',
    subtitle: 'Paid wallet recharges count, total INR loaded, and average ticket size by locality.',
    unitLabel: 'Recharge Revenue (INR)',
    icon: Zap,
    primaryChartName: 'Recharge INR',
    secondaryChartName: 'Recharges Count',
  },
  footfall: {
    title: 'Stall Footfall — Regional Traffic Breakdown',
    subtitle: 'Consumer footfall volume and sampling capture rate across BTL zones and localities.',
    unitLabel: 'Total Footfall',
    icon: Users,
    primaryChartName: 'Footfall',
    secondaryChartName: 'Samples',
  },
};

function formatInr(val: number): string {
  return `₹${Math.round(Number(val || 0)).toLocaleString('en-IN')}`;
}

export const RegionalMetricModal: React.FC<RegionalMetricModalProps> = ({
  isOpen,
  metricKind,
  availableMetrics,
  scopeLabel,
  dataset,
  onSelectMetric,
  onClose,
  onOpenEvent,
  onOpenInlineWorkspace,
}) => {
  const [regionFilter, setRegionFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [sortBy, setSortBy] = useState<'primary' | 'share' | 'events' | 'name'>('primary');
  const [selectedLocalityKey, setSelectedLocalityKey] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setSelectedLocalityKey(null);
  }, [isOpen, metricKind]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const sampleUnitCostInr = Math.max(0, Number(dataset.sampleUnitCostInr ?? 25));

  const isComplaintFeedback = (f: any): boolean => {
    if (!f) return false;
    if (f.sentiment === 'Negative' || f.severity === 'High' || f.severity === 'Critical') return true;
    const cat = String(f.category || '');
    return (
      f.sentiment !== 'Positive' &&
      ['Product Quality', 'Packaging', 'Availability', 'Distribution', 'Delivery', 'Customer Service', 'Pricing'].includes(cat)
    );
  };

  // Aggregate event-level and locality-level rows cleanly from real data
  const { localitiesAll, regionsList } = useMemo(() => {
    const eventsById = new Map<string, BtlEvent>(dataset.events.map((e) => [e.id, e]));
    const localityMap = new Map<string, LocalityAggregate>();
    const eventRowById = new Map<string, LocalityEventRow>();

    const ensureLocality = (rawLocation: string | undefined | null): LocalityAggregate => {
      const geo = parseRegionAndLocality(rawLocation);
      const existing = localityMap.get(geo.key);
      if (existing) return existing;
      const fresh: LocalityAggregate = {
        key: geo.key,
        locality: geo.locality,
        region: geo.region,
        eventsCount: 0,
        completedEventsCount: 0,
        reportsReadyCount: 0,
        events: [],
        footfall: 0,
        samples: 0,
        trialsCount: 0,
        trialsConverted: 0,
        salesRevenue: 0,
        rechargeRevenue: 0,
        combinedRevenue: 0,
        unitsSold: 0,
        appInstalls: 0,
        rechargesCount: 0,
        leadsCount: 0,
        convertedLeadsCount: 0,
        couponsCount: 0,
        couponFamilies: 0,
        feedbackCount: 0,
        positiveFeedback: 0,
        negativeFeedback: 0,
        neutralFeedback: 0,
        complaintsCount: 0,
        launchReviewsCount: 0,
        launchSamplesGiven: 0,
        launchTasteRatingAvg: null,
        launchWillBuyCount: 0,
        budgetInr: 0,
        directSpendInr: 0,
        travelSpendInr: 0,
        sampleCostInr: 0,
        allInSpendInr: 0,
        verifiedConversions: 0,
        trueCacInr: null,
        netRoiPct: null,
        samplingToSubPct: 0,
        costPerLeadInr: null,
        primaryValue: 0,
        sharePct: 0,
      };
      localityMap.set(geo.key, fresh);
      return fresh;
    };

    for (const ev of dataset.events) {
      const locAgg = ensureLocality(ev.location);
      const directSpend = Math.max(
        Number(ev.eventExpenses || 0),
        Number(ev.communityFeeInr || 0) + Number(ev.porterCostInr || 0) + Number(ev.miscExpenseInr || 0)
      );
      const samples = Math.max(0, Number(ev.samplesDistributed || 0));
      const sampleCost = samples * sampleUnitCostInr;

      const evRow: LocalityEventRow = {
        id: ev.id,
        eventCode: ev.eventCode || 'EVT',
        name: ev.name || 'BTL Activation',
        venueName: ev.venueName || ev.location || '',
        category: ev.category || 'Community Activation',
        eventDate: String(ev.eventDate || '').slice(0, 10),
        status: ev.status || 'PLANNED',
        pocName: ev.pocName || ev.teamLeaderName || 'Team Leader',
        footfall: Math.max(0, Number(ev.actualFootfall || 0)),
        samples,
        trialsCount: 0,
        trialsConverted: 0,
        salesRevenue: 0,
        rechargeRevenue: 0,
        combinedRevenue: 0,
        unitsSold: 0,
        appInstalls: 0,
        rechargesCount: 0,
        leadsCount: 0,
        convertedLeadsCount: 0,
        couponsCount: 0,
        couponFamilies: 0,
        feedbackCount: 0,
        positiveFeedback: 0,
        negativeFeedback: 0,
        neutralFeedback: 0,
        complaintsCount: 0,
        launchReviewsCount: 0,
        launchSamplesGiven: 0,
        launchTasteRatingAvg: null,
        launchWillBuyCount: 0,
        budgetInr: Math.max(0, Number(ev.eventBudget || 0)),
        directSpendInr: directSpend,
        travelSpendInr: 0,
        sampleCostInr: sampleCost,
        allInSpendInr: directSpend + sampleCost,
        verifiedConversions: 0,
        trueCacInr: null,
        netRoiPct: null,
        samplingToSubPct: 0,
        costPerLeadInr: null,
      };

      eventRowById.set(ev.id, evRow);
      locAgg.events.push(evRow);
      locAgg.eventsCount += 1;
      if (ev.status === 'COMPLETED') locAgg.completedEventsCount += 1;
      if (ev.reportStatus === 'COMPLETED' || ev.reportStatus === 'GENERATED') locAgg.reportsReadyCount += 1;
      locAgg.footfall += evRow.footfall;
      locAgg.samples += evRow.samples;
      locAgg.budgetInr += evRow.budgetInr;
      locAgg.directSpendInr += evRow.directSpendInr;
      locAgg.sampleCostInr += evRow.sampleCostInr;
    }

    const resolveGeoAndEvent = (eventId?: string, explicitLoc?: string) => {
      const evRow = eventId ? eventRowById.get(eventId) : undefined;
      const ev = eventId ? eventsById.get(eventId) : undefined;
      const locAgg = ensureLocality(ev?.location || explicitLoc);
      return { locAgg, evRow };
    };

    const evSalesBuyers = new Map<string, number>();
    const locSalesBuyers = new Map<string, number>();

    for (const s of dataset.sales || []) {
      const { locAgg, evRow } = resolveGeoAndEvent(s.eventId, s.salesLocation);
      const rev = Math.max(0, Number(s.totalRevenue || 0));
      const units = s.recordType === 'sampling' ? 0 : Math.max(0, Number(s.unitsSold || 0));
      const buyers = s.recordType === 'sampling' ? 0 : Math.max(0, Number(s.purchasersCount || 0));
      locAgg.salesRevenue += rev;
      locAgg.unitsSold += units;
      locSalesBuyers.set(locAgg.key, (locSalesBuyers.get(locAgg.key) || 0) + buyers);
      if (evRow) {
        evRow.salesRevenue += rev;
        evRow.unitsSold += units;
        evSalesBuyers.set(evRow.id, (evSalesBuyers.get(evRow.id) || 0) + buyers);
      }
    }

    for (const r of dataset.recharges || []) {
      const { locAgg, evRow } = resolveGeoAndEvent(r.eventId);
      const installed = Boolean(r.appInstalled);
      const recharged = Boolean(r.recharged) || Number(r.rechargeAmount || 0) > 0;
      const amt = Math.max(0, Number(r.rechargeAmount || 0));
      if (installed) locAgg.appInstalls += 1;
      if (recharged) locAgg.rechargesCount += 1;
      locAgg.rechargeRevenue += amt;
      if (evRow) {
        if (installed) evRow.appInstalls += 1;
        if (recharged) evRow.rechargesCount += 1;
        evRow.rechargeRevenue += amt;
      }
    }

    for (const l of dataset.leads || []) {
      const { locAgg, evRow } = resolveGeoAndEvent(l.eventId, l.location);
      const isConv = l.status === 'Converted';
      locAgg.leadsCount += 1;
      if (isConv) locAgg.convertedLeadsCount += 1;
      if (evRow) {
        evRow.leadsCount += 1;
        if (isConv) evRow.convertedLeadsCount += 1;
      }
    }

    for (const c of dataset.coupons || []) {
      const { locAgg, evRow } = resolveGeoAndEvent(c.eventId);
      const cnt = Math.max(0, Number(c.couponsCount || 0));
      locAgg.couponsCount += cnt;
      locAgg.couponFamilies += 1;
      if (evRow) {
        evRow.couponsCount += cnt;
        evRow.couponFamilies += 1;
      }
    }

    for (const f of dataset.feedback || []) {
      const { locAgg, evRow } = resolveGeoAndEvent(f.eventId, f.location);
      const isComp = isComplaintFeedback(f);
      locAgg.feedbackCount += 1;
      if (f.sentiment === 'Positive') locAgg.positiveFeedback += 1;
      else if (f.sentiment === 'Negative') locAgg.negativeFeedback += 1;
      else locAgg.neutralFeedback += 1;
      if (isComp) locAgg.complaintsCount += 1;
      if (evRow) {
        evRow.feedbackCount += 1;
        if (f.sentiment === 'Positive') evRow.positiveFeedback += 1;
        else if (f.sentiment === 'Negative') evRow.negativeFeedback += 1;
        else evRow.neutralFeedback += 1;
        if (isComp) evRow.complaintsCount += 1;
      }
    }

    for (const t of dataset.trials || []) {
      const { locAgg, evRow } = resolveGeoAndEvent(t.eventId);
      const tc = Math.max(0, Number(t.trialsCount || 0));
      const cv = Math.max(0, Number(t.convertedCount || 0));
      locAgg.trialsCount += tc;
      locAgg.trialsConverted += cv;
      if (evRow) {
        evRow.trialsCount += tc;
        evRow.trialsConverted += cv;
      }
    }

    const locRatingSum = new Map<string, number>();
    const evRatingSum = new Map<string, number>();
    for (const rev of dataset.launchReviews || []) {
      const { locAgg, evRow } = resolveGeoAndEvent(rev.eventId, rev.location);
      const samplesGiven = Math.max(1, Number(rev.samplesGiven || 1));
      const rating = Math.max(1, Math.min(5, Number(rev.tasteRating || 4)));
      const willBuy = rev.purchaseIntent === 'Will Buy' ? 1 : 0;
      locAgg.launchReviewsCount += 1;
      locAgg.launchSamplesGiven += samplesGiven;
      locAgg.launchWillBuyCount += willBuy;
      locRatingSum.set(locAgg.key, (locRatingSum.get(locAgg.key) || 0) + rating);
      if (evRow) {
        evRow.launchReviewsCount += 1;
        evRow.launchSamplesGiven += samplesGiven;
        evRow.launchWillBuyCount += willBuy;
        evRatingSum.set(evRow.id, (evRatingSum.get(evRow.id) || 0) + rating);
      }
    }

    for (const trip of dataset.travelTrips || []) {
      if (trip.status !== 'COMPLETED') continue;
      const { locAgg, evRow } = resolveGeoAndEvent(trip.eventId, trip.eventLocation);
      const amt = Math.max(0, Number(trip.allowanceAmountInr || 0));
      locAgg.travelSpendInr += amt;
      if (evRow) evRow.travelSpendInr += amt;
    }

    const finalizeRow = (
      row: LocalityEventRow | LocalityAggregate,
      buyers: number,
      ratingSumVal: number
    ) => {
      row.combinedRevenue = Math.round(row.salesRevenue + row.rechargeRevenue);
      row.allInSpendInr = Math.round(row.directSpendInr + row.travelSpendInr + row.sampleCostInr);
      const subs = Math.max(
        row.rechargesCount + row.convertedLeadsCount,
        row.trialsConverted > 0 ? row.trialsConverted : buyers
      );
      row.verifiedConversions = subs;
      row.trueCacInr = row.verifiedConversions > 0 ? Math.round(row.allInSpendInr / row.verifiedConversions) : null;
      row.netRoiPct =
        row.allInSpendInr > 0
          ? Number((((row.combinedRevenue - row.allInSpendInr) / row.allInSpendInr) * 100).toFixed(1))
          : row.combinedRevenue > 0
          ? 100
          : null;
      const denom = Math.max(row.samples, row.trialsCount) || row.footfall;
      row.samplingToSubPct = denom > 0 ? Number(((subs / denom) * 100).toFixed(1)) : 0;
      const leadAndInstalls = row.leadsCount + row.appInstalls;
      row.costPerLeadInr = leadAndInstalls > 0 ? Math.round(row.allInSpendInr / leadAndInstalls) : null;
      row.launchTasteRatingAvg =
        row.launchReviewsCount > 0 ? Number((ratingSumVal / row.launchReviewsCount).toFixed(1)) : null;
    };

    const list = Array.from(localityMap.values());
    for (const loc of list) {
      for (const evRow of loc.events) {
        finalizeRow(evRow, evSalesBuyers.get(evRow.id) || 0, evRatingSum.get(evRow.id) || 0);
      }
      finalizeRow(loc, locSalesBuyers.get(loc.key) || 0, locRatingSum.get(loc.key) || 0);
      loc.events.sort((a, b) => b.eventDate.localeCompare(a.eventDate));
    }

    const regionsSet = new Set<string>();
    for (const loc of list) regionsSet.add(loc.region);

    return {
      localitiesAll: list,
      regionsList: Array.from(regionsSet).sort((a, b) => a.localeCompare(b)),
    };
  }, [dataset, sampleUnitCostInr]);

  const getMetricValue = (loc: LocalityEventRow | LocalityAggregate, kind: RegionalMetricKind): number => {
    switch (kind) {
      case 'events':
        return 'eventsCount' in loc ? loc.eventsCount : 1;
      case 'reach':
      case 'footfall':
        return loc.footfall;
      case 'sales':
        return loc.combinedRevenue;
      case 'feedback':
        return loc.feedbackCount;
      case 'leads':
        return loc.leadsCount;
      case 'coupons':
        return loc.couponsCount;
      case 'launch-reviews':
        return loc.launchReviewsCount;
      case 'cac':
        return loc.trueCacInr ?? 0;
      case 'sampling':
        return loc.samplingToSubPct;
      case 'budget':
        return loc.allInSpendInr;
      case 'roi':
        return loc.netRoiPct ?? 0;
      case 'installations':
        return loc.appInstalls;
      case 'recharges':
        return loc.rechargeRevenue;
      default:
        return 0;
    }
  };

  // Apply Region filter + Share calculation + Search + Sort
  const { filteredLocalities, totalPrimarySum, regionRollups } = useMemo(() => {
    const regionMap = new Map<
      string,
      { region: string; localities: number; events: number; primarySum: number; revenue: number; footfall: number }
    >();
    for (const loc of localitiesAll) {
      const val = getMetricValue(loc, metricKind);
      const cur = regionMap.get(loc.region) || {
        region: loc.region,
        localities: 0,
        events: 0,
        primarySum: 0,
        revenue: 0,
        footfall: 0,
      };
      cur.localities += 1;
      cur.events += loc.eventsCount;
      cur.primarySum += val;
      cur.revenue += loc.combinedRevenue;
      cur.footfall += loc.footfall;
      regionMap.set(loc.region, cur);
    }

    const regionScoped =
      regionFilter === 'ALL' ? localitiesAll : localitiesAll.filter((l) => l.region === regionFilter);

    const shareDenominator = regionScoped.reduce((sum, l) => sum + Math.max(0, getMetricValue(l, metricKind)), 0);

    const withShares = regionScoped.map((loc) => {
      const primaryValue = getMetricValue(loc, metricKind);
      const sharePct =
        shareDenominator > 0 ? Math.round((Math.max(0, primaryValue) / shareDenominator) * 100) : 0;
      return {
        ...loc,
        primaryValue,
        sharePct,
      };
    });

    const needle = searchQuery.trim().toLowerCase();
    const searched = needle
      ? withShares.filter(
          (l) =>
            l.locality.toLowerCase().includes(needle) ||
            l.region.toLowerCase().includes(needle) ||
            l.events.some(
              (ev) =>
                ev.name.toLowerCase().includes(needle) ||
                ev.eventCode.toLowerCase().includes(needle) ||
                ev.venueName.toLowerCase().includes(needle) ||
                ev.pocName.toLowerCase().includes(needle)
            )
        )
      : withShares;

    const sorted = [...searched].sort((a, b) => {
      if (sortBy === 'name') return a.locality.localeCompare(b.locality);
      if (sortBy === 'events') return b.eventsCount - a.eventsCount || b.primaryValue - a.primaryValue;
      if (sortBy === 'share') return b.sharePct - a.sharePct || b.primaryValue - a.primaryValue;
      if (metricKind === 'cac') {
        const av = a.trueCacInr ?? 9999999;
        const bv = b.trueCacInr ?? 9999999;
        return av - bv;
      }
      return b.primaryValue - a.primaryValue || b.footfall - a.footfall;
    });

    return {
      filteredLocalities: sorted,
      totalPrimarySum: shareDenominator,
      regionRollups: Array.from(regionMap.values()).sort((a, b) => b.primarySum - a.primarySum),
    };
  }, [localitiesAll, regionFilter, searchQuery, sortBy, metricKind]);

  const selectedLocality = useMemo(
    () => (selectedLocalityKey ? filteredLocalities.find((l) => l.key === selectedLocalityKey) || null : null),
    [selectedLocalityKey, filteredLocalities]
  );

  // Summary headline KPIs for modal top strip
  const summaryStats = useMemo(() => {
    const scopeList =
      regionFilter === 'ALL' ? localitiesAll : localitiesAll.filter((l) => l.region === regionFilter);
    const totalEvents = scopeList.reduce((s, l) => s + l.eventsCount, 0);
    const totalFootfall = scopeList.reduce((s, l) => s + l.footfall, 0);
    const totalSamples = scopeList.reduce((s, l) => s + l.samples, 0);
    const totalRev = scopeList.reduce((s, l) => s + l.combinedRevenue, 0);
    const totalSpend = scopeList.reduce((s, l) => s + l.allInSpendInr, 0);
    const totalConv = scopeList.reduce((s, l) => s + l.verifiedConversions, 0);
    const totalLeads = scopeList.reduce((s, l) => s + l.leadsCount, 0);
    const totalInstalls = scopeList.reduce((s, l) => s + l.appInstalls, 0);
    const totalRecharges = scopeList.reduce((s, l) => s + l.rechargesCount, 0);
    const totalRechargeAmt = scopeList.reduce((s, l) => s + l.rechargeRevenue, 0);
    const totalCoupons = scopeList.reduce((s, l) => s + l.couponsCount, 0);
    const totalFeedback = scopeList.reduce((s, l) => s + l.feedbackCount, 0);
    const positiveFeedback = scopeList.reduce((s, l) => s + l.positiveFeedback, 0);
    const totalLaunchRev = scopeList.reduce((s, l) => s + l.launchReviewsCount, 0);
    const totalLaunchSmp = scopeList.reduce((s, l) => s + l.launchSamplesGiven, 0);
    const totalLaunchWillBuy = scopeList.reduce((s, l) => s + l.launchWillBuyCount, 0);

    let headlineValue = '0';
    let benchmarkLabel = 'Efficiency';
    let benchmarkValue = '—';

    switch (metricKind) {
      case 'events':
        headlineValue = `${totalEvents} Events`;
        benchmarkLabel = 'Avg Reach / Event';
        benchmarkValue = totalEvents > 0 ? Math.round(totalFootfall / totalEvents).toLocaleString('en-IN') : '0';
        break;
      case 'reach':
      case 'footfall':
        headlineValue = totalFootfall.toLocaleString('en-IN');
        benchmarkLabel = 'Sample Capture Rate';
        benchmarkValue =
          totalFootfall > 0 ? `${Math.round((totalSamples / totalFootfall) * 100)}% sampled` : '0%';
        break;
      case 'sales':
        headlineValue = formatInr(totalRev);
        benchmarkLabel = 'Direct vs App Mix';
        benchmarkValue =
          totalRev > 0
            ? `${Math.round(((totalRev - totalRechargeAmt) / totalRev) * 100)}% / ${Math.round((totalRechargeAmt / totalRev) * 100)}%`
            : '0% / 0%';
        break;
      case 'feedback':
        headlineValue = `${totalFeedback} Entries`;
        benchmarkLabel = 'Positive Sentiment';
        benchmarkValue =
          totalFeedback > 0 ? `${Math.round((positiveFeedback / totalFeedback) * 100)}% positive` : '—';
        break;
      case 'leads':
        headlineValue = `${totalLeads} Leads`;
        benchmarkLabel = 'Lead Capture / Footfall';
        benchmarkValue = totalFootfall > 0 ? `${((totalLeads / totalFootfall) * 100).toFixed(1)}%` : '0%';
        break;
      case 'coupons':
        headlineValue = `${totalCoupons} Coupons`;
        benchmarkLabel = 'Families Reached';
        benchmarkValue = `${scopeList.reduce((s, l) => s + l.couponFamilies, 0)} families`;
        break;
      case 'launch-reviews':
        headlineValue = `${totalLaunchRev} Reviews`;
        benchmarkLabel = 'Purchase Intent';
        benchmarkValue =
          totalLaunchRev > 0
            ? `${Math.round((totalLaunchWillBuy / totalLaunchRev) * 100)}% Will Buy (${totalLaunchSmp} smp)`
            : '—';
        break;
      case 'cac':
        headlineValue = totalConv > 0 ? formatInr(totalSpend / totalConv) : '—';
        benchmarkLabel = 'All-In Spend / Conv';
        benchmarkValue = `${formatInr(totalSpend)} · ${totalConv} conv`;
        break;
      case 'sampling': {
        const denom = Math.max(totalSamples, totalFootfall);
        headlineValue = denom > 0 ? `${((totalConv / denom) * 100).toFixed(1)}%` : '0.0%';
        benchmarkLabel = 'Subs / Sampling Base';
        benchmarkValue = `${totalConv} / ${denom.toLocaleString('en-IN')}`;
        break;
      }
      case 'budget':
        headlineValue = formatInr(totalSpend);
        benchmarkLabel = 'Direct Event Bills';
        benchmarkValue = formatInr(scopeList.reduce((s, l) => s + l.directSpendInr, 0));
        break;
      case 'roi': {
        const netRoi = totalSpend > 0 ? (((totalRev - totalSpend) / totalSpend) * 100).toFixed(1) : '0.0';
        headlineValue = `${Number(netRoi) >= 0 ? `+${netRoi}%` : `${netRoi}%`}`;
        benchmarkLabel = 'Net Contribution';
        const net = totalRev - totalSpend;
        benchmarkValue = net >= 0 ? `+${formatInr(net)}` : `-${formatInr(Math.abs(net))}`;
        break;
      }
      case 'installations':
        headlineValue = `${totalInstalls} Installs`;
        benchmarkLabel = 'Install → Recharge';
        benchmarkValue =
          totalInstalls > 0 ? `${Math.round((totalRecharges / totalInstalls) * 100)}%` : '0%';
        break;
      case 'recharges':
        headlineValue = formatInr(totalRechargeAmt);
        benchmarkLabel = 'Avg Recharge Ticket';
        benchmarkValue =
          totalRecharges > 0 ? `${formatInr(totalRechargeAmt / totalRecharges)} (${totalRecharges} tx)` : '—';
        break;
    }

    const sortedBest = [...scopeList].sort((a, b) => {
      if (metricKind === 'cac') {
        const av = a.trueCacInr ?? 9999999;
        const bv = b.trueCacInr ?? 9999999;
        return av - bv;
      }
      return getMetricValue(b, metricKind) - getMetricValue(a, metricKind);
    });
    const topLoc = sortedBest[0];

    let topLocalityText = 'No activity yet';
    if (topLoc) {
      const topVal = getMetricValue(topLoc, metricKind);
      const formattedTop =
        ['sales', 'budget', 'recharges', 'cac'].includes(metricKind)
          ? formatInr(topVal)
          : ['sampling', 'roi'].includes(metricKind)
          ? `${topVal}%`
          : topVal.toLocaleString('en-IN');
      topLocalityText = `${topLoc.locality} · ${formattedTop}`;
    }

    return {
      headlineValue,
      regionsCount: new Set(scopeList.map((l) => l.region)).size,
      localitiesCount: scopeList.length,
      topLocalityText,
      benchmarkLabel,
      benchmarkValue,
    };
  }, [localitiesAll, regionFilter, metricKind]);

  // Chart data adapted for active metric
  const chartData = useMemo(() => {
    return filteredLocalities.slice(0, 10).map((loc) => {
      const label = loc.locality.length > 16 ? `${loc.locality.slice(0, 14)}..` : loc.locality;
      switch (metricKind) {
        case 'events':
          return { key: loc.key, name: label, primary: loc.eventsCount, secondary: loc.completedEventsCount };
        case 'reach':
        case 'footfall':
          return { key: loc.key, name: label, primary: loc.footfall, secondary: loc.samples };
        case 'sales':
          return { key: loc.key, name: label, primary: Math.round(loc.salesRevenue), secondary: Math.round(loc.rechargeRevenue) };
        case 'feedback':
          return { key: loc.key, name: label, primary: loc.positiveFeedback, secondary: loc.complaintsCount };
        case 'leads':
          return { key: loc.key, name: label, primary: loc.leadsCount, secondary: loc.convertedLeadsCount };
        case 'coupons':
          return { key: loc.key, name: label, primary: loc.couponsCount, secondary: loc.couponFamilies };
        case 'launch-reviews':
          return { key: loc.key, name: label, primary: loc.launchSamplesGiven, secondary: loc.launchReviewsCount };
        case 'cac':
          return { key: loc.key, name: label, primary: loc.trueCacInr || 0, secondary: loc.verifiedConversions };
        case 'sampling':
          return { key: loc.key, name: label, primary: loc.verifiedConversions, secondary: loc.samplingToSubPct };
        case 'budget':
          return {
            key: loc.key,
            name: label,
            primary: Math.round(loc.directSpendInr),
            secondary: Math.round(loc.travelSpendInr + loc.sampleCostInr),
          };
        case 'roi':
          return { key: loc.key, name: label, primary: Math.round(loc.combinedRevenue), secondary: Math.round(loc.allInSpendInr) };
        case 'installations':
          return { key: loc.key, name: label, primary: loc.appInstalls, secondary: loc.rechargesCount };
        case 'recharges':
          return { key: loc.key, name: label, primary: Math.round(loc.rechargeRevenue), secondary: loc.rechargesCount };
        default:
          return { key: loc.key, name: label, primary: loc.primaryValue, secondary: 0 };
      }
    });
  }, [filteredLocalities, metricKind]);

  const handleExportRegionalCsv = () => {
    const headers = [
      'Region',
      'Locality',
      'Events',
      'Footfall',
      'Samples',
      'Direct Sales (INR)',
      'App Recharges Count',
      'App Recharges (INR)',
      'Combined Revenue (INR)',
      'App Installs',
      'Leads',
      'Converted Leads',
      'Farm Coupons',
      'Feedback Total',
      'Positive Feedback',
      'Complaints',
      'Launch Reviews',
      'Launch Taste Samples',
      'All-In Spend (INR)',
      'Verified Conversions',
      'True CAC (INR)',
      'Net ROI %',
      'Share %',
    ];
    const escapeCell = (v: unknown) => {
      const s = String(v ?? '');
      return s.includes(',') || s.includes('"') || s.includes('\n') ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const rows = filteredLocalities.map((l) => [
      l.region,
      l.locality,
      l.eventsCount,
      l.footfall,
      l.samples,
      Math.round(l.salesRevenue),
      l.rechargesCount,
      Math.round(l.rechargeRevenue),
      l.combinedRevenue,
      l.appInstalls,
      l.leadsCount,
      l.convertedLeadsCount,
      l.couponsCount,
      l.feedbackCount,
      l.positiveFeedback,
      l.complaintsCount,
      l.launchReviewsCount,
      l.launchSamplesGiven,
      l.allInSpendInr,
      l.verifiedConversions,
      l.trueCacInr ?? '',
      l.netRoiPct ?? '',
      l.sharePct,
    ]);
    const csv = [headers.join(','), ...rows.map((r) => r.map(escapeCell).join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sids-farm-regional-${metricKind}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!isOpen) return null;

  const meta = METRIC_META[metricKind];
  const MetaIcon = meta.icon;

  const formatPrimaryDisplay = (loc: LocalityAggregate | LocalityEventRow) => {
    const val = getMetricValue(loc, metricKind);
    if (['sales', 'budget', 'recharges'].includes(metricKind)) return formatInr(val);
    if (metricKind === 'cac') return loc.trueCacInr !== null ? formatInr(loc.trueCacInr) : '—';
    if (metricKind === 'sampling') return `${loc.samplingToSubPct}%`;
    if (metricKind === 'roi') {
      if (loc.netRoiPct === null) return '—';
      return loc.netRoiPct >= 0 ? `+${loc.netRoiPct}%` : `${loc.netRoiPct}%`;
    }
    return val.toLocaleString('en-IN');
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="regional-drilldown-title"
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 lg:p-6 overflow-y-auto"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-5xl max-h-[92vh] bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl shadow-2xl flex flex-col overflow-hidden text-xs"
      >
        {/* Top Modal Header */}
        <div className="px-4 sm:px-6 py-4 border-b border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219] flex flex-col gap-3 shrink-0">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-[#E8F5ED] dark:bg-[#163124] border border-[#BBF7D0] dark:border-[#1F3D2C] flex items-center justify-center text-[#166534] dark:text-[#34D399] shrink-0">
                <MetaIcon className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#526658] dark:text-[#A6C0B0]">
                  <span className="inline-flex items-center gap-1 font-semibold text-[#166534] dark:text-[#34D399]">
                    <MapPin className="w-3 h-3" />
                    Regional Drilldown
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{scopeLabel}</span>
                </div>
                <h3
                  id="regional-drilldown-title"
                  className="font-display text-base sm:text-lg font-bold text-[#0C1C12] dark:text-[#ECFDF4] leading-snug"
                >
                  {meta.title}
                </h3>
                <p className="text-[11px] text-[#526658] dark:text-[#A6C0B0] mt-0.5">{meta.subtitle}</p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {onOpenInlineWorkspace && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenInlineWorkspace(metricKind);
                  }}
                  className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] sm:min-h-0 rounded-lg border border-[#166534] dark:border-[#34D399] bg-white dark:bg-[#0F1C15] text-[#166534] dark:text-[#34D399] text-[11px] font-semibold hover:bg-[#F0F7F2] dark:hover:bg-[#15261D] cursor-pointer whitespace-nowrap"
                >
                  Log / Full Entries
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={handleExportRegionalCsv}
                disabled={filteredLocalities.length === 0}
                className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] sm:min-h-0 rounded-lg border border-[#D7E2D8] dark:border-[#1F3528] bg-white dark:bg-[#0F1C15] text-[#0C1C12] dark:text-[#ECFDF4] text-[11px] font-medium hover:bg-[#F3F7F4] dark:hover:bg-[#15261D] cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5 text-[#166534] dark:text-[#34D399]" />
                <span className="hidden sm:inline">Export CSV</span>
              </button>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close regional breakdown modal"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg border border-[#D7E2D8] dark:border-[#1F3528] bg-white dark:bg-[#0F1C15] text-[#526658] dark:text-[#A6C0B0] hover:text-[#0C1C12] dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Interactive Metric Switcher Bar */}
          {availableMetrics.length > 1 && (
            <div className="flex items-center gap-1 p-1 bg-[#F3F7F4] dark:bg-[#0C1610] border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl overflow-x-auto">
              {availableMetrics.map((m) => {
                const active = m.id === metricKind;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => onSelectMetric(m.id)}
                    className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                      active
                        ? 'bg-[#166534] dark:bg-[#10B981] text-white dark:text-[#04120B] shadow-xs'
                        : 'text-[#526658] dark:text-[#A6C0B0] hover:text-[#0C1C12] dark:hover:text-white'
                    }`}
                  >
                    {m.label}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Scrollable Modal Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
          {/* 4 Headline Regional Summary Cells */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="p-3.5 rounded-xl border border-[#BBF7D0] dark:border-[#1F3D2C] bg-[#F0F7F2] dark:bg-[#13291E]">
              <div className="text-[11px] font-medium text-[#166534] dark:text-[#34D399]">Scope Total</div>
              <div className="mt-1 font-display text-lg sm:text-xl font-bold font-mono tabular-nums text-[#0C1C12] dark:text-[#ECFDF4]">
                {summaryStats.headlineValue}
              </div>
              <div className="mt-0.5 text-[11px] text-[#425B4B] dark:text-[#A6C0B0] truncate">
                {regionFilter === 'ALL' ? 'All active regions' : `${regionFilter} only`}
              </div>
            </div>

            <div className="p-3.5 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219]">
              <div className="text-[11px] text-[#526658] dark:text-[#A6C0B0]">Geographic Footprint</div>
              <div className="mt-1 font-display text-lg sm:text-xl font-bold font-mono tabular-nums text-[#0C1C12] dark:text-[#ECFDF4]">
                {summaryStats.localitiesCount} Localit{summaryStats.localitiesCount === 1 ? 'y' : 'ies'}
              </div>
              <div className="mt-0.5 text-[11px] text-[#617869] dark:text-[#7C9887]">
                Across {summaryStats.regionsCount} region{summaryStats.regionsCount === 1 ? '' : 's'}
              </div>
            </div>

            <div className="p-3.5 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219]">
              <div className="text-[11px] text-[#526658] dark:text-[#A6C0B0]">Top Performing Locality</div>
              <div className="mt-1 text-sm font-bold text-[#0C1C12] dark:text-[#ECFDF4] truncate">
                {summaryStats.topLocalityText}
              </div>
              <div className="mt-0.5 text-[11px] text-[#617869] dark:text-[#7C9887]">
                Click row below to inspect venues
              </div>
            </div>

            <div className="p-3.5 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219]">
              <div className="text-[11px] text-[#526658] dark:text-[#A6C0B0]">{summaryStats.benchmarkLabel}</div>
              <div className="mt-1 font-display text-lg sm:text-xl font-bold font-mono tabular-nums text-[#166534] dark:text-[#34D399]">
                {summaryStats.benchmarkValue}
              </div>
              <div className="mt-0.5 text-[11px] text-[#617869] dark:text-[#7C9887]">Weighted scope benchmark</div>
            </div>
          </div>

          {/* Drill-in Locality Detail Breadcrumb View OR Full Regional View */}
          {selectedLocality ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#D7E2D8] dark:border-[#1F3528]">
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => setSelectedLocalityKey(null)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] font-semibold hover:bg-[#F0F7F2] dark:hover:bg-[#15261D] cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    All Localities
                  </button>
                  <div>
                    <h4 className="font-display text-sm font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
                      {selectedLocality.locality}
                      <span className="font-normal text-[#526658] dark:text-[#A6C0B0]">
                        {' '}· {selectedLocality.region}
                      </span>
                    </h4>
                    <div className="text-[11px] text-[#617869] dark:text-[#7C9887] font-mono tabular-nums">
                      {selectedLocality.eventsCount} event{selectedLocality.eventsCount === 1 ? '' : 's'} ·{' '}
                      {selectedLocality.footfall.toLocaleString('en-IN')} reach ·{' '}
                      {formatInr(selectedLocality.combinedRevenue)} revenue · {selectedLocality.sharePct}% share
                    </div>
                  </div>
                </div>
                <div className="font-mono font-bold text-sm text-[#166534] dark:text-[#34D399] tabular-nums">
                  {meta.unitLabel}: {formatPrimaryDisplay(selectedLocality)}
                </div>
              </div>

              {/* Venue / Event Breakdown inside Selected Locality */}
              {selectedLocality.events.length === 0 ? (
                <div className="p-6 border border-dashed border-[#D7E2D8] dark:border-[#1F3528] rounded-xl text-center text-[#526658] dark:text-[#A6C0B0]">
                  Activity records in {selectedLocality.locality} are not linked to an active event document.
                </div>
              ) : (
                <div className="border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl overflow-hidden">
                  <div className="px-4 py-2.5 bg-[#FAFDFB] dark:bg-[#122219] border-b border-[#D7E2D8] dark:border-[#1F3528] flex items-center justify-between">
                    <span className="font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                      Events &amp; Venues in {selectedLocality.locality} ({selectedLocality.events.length})
                    </span>
                    <span className="text-[11px] text-[#617869] dark:text-[#7C9887]">
                      Click any event to open full execution log
                    </span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[#FAFDFB] dark:bg-[#122219] border-b border-[#D7E2D8] dark:border-[#1F3528] text-[#526658] dark:text-[#A6C0B0]">
                        <tr>
                          <th className="py-2.5 px-3 font-medium">Event &amp; Venue</th>
                          <th className="py-2.5 px-3 font-medium">POC &amp; Date</th>
                          <th className="py-2.5 px-3 font-medium text-right">Reach / Samples</th>
                          <th className="py-2.5 px-3 font-medium text-right">Revenue (Sales+App)</th>
                          <th className="py-2.5 px-3 font-medium text-right">Installs / Rechg</th>
                          <th className="py-2.5 px-3 font-medium text-right">Leads / Fb / Cpn</th>
                          <th className="py-2.5 px-3 font-medium text-right">All-In Spend</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#D7E2D8] dark:divide-[#1F3528]">
                        {selectedLocality.events.map((ev) => (
                          <tr
                            key={ev.id}
                            onClick={() => {
                              onClose();
                              onOpenEvent(ev.id);
                            }}
                            className="hover:bg-[#FAFDFB] dark:hover:bg-[#15261D] cursor-pointer transition-colors"
                          >
                            <td className="py-2.5 px-3">
                              <div className="flex items-center gap-1.5 font-mono text-[11px] text-[#166534] dark:text-[#34D399] font-semibold">
                                <span>{ev.eventCode}</span>
                                <span aria-hidden="true">·</span>
                                <span className="text-[#526658] dark:text-[#A6C0B0] font-normal">{ev.status}</span>
                              </div>
                              <div className="font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">{ev.name}</div>
                              <div className="text-[11px] text-[#617869] dark:text-[#7C9887]">
                                {ev.venueName} · {ev.category}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 text-[#425B4B] dark:text-[#A6C0B0]">
                              <div className="font-medium text-[#0C1C12] dark:text-[#ECFDF4]">{ev.pocName}</div>
                              <div className="font-mono text-[11px] tabular-nums">{ev.eventDate}</div>
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                              <div className="font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                                {ev.footfall.toLocaleString('en-IN')}
                              </div>
                              <div className="text-[11px] text-[#617869] dark:text-[#7C9887]">
                                {ev.samples.toLocaleString('en-IN')} smp
                              </div>
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                              <div className="font-bold text-[#166534] dark:text-[#34D399]">
                                {formatInr(ev.combinedRevenue)}
                              </div>
                              <div className="text-[11px] text-[#617869] dark:text-[#7C9887]">
                                S {formatInr(ev.salesRevenue)} · A {formatInr(ev.rechargeRevenue)}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                              <div className="text-[#0C1C12] dark:text-[#ECFDF4]">{ev.appInstalls} inst</div>
                              <div className="text-[11px] text-[#617869] dark:text-[#7C9887]">{ev.rechargesCount} rchg</div>
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#425B4B] dark:text-[#A6C0B0]">
                              <div>
                                {ev.leadsCount} ld · {ev.feedbackCount} fb
                              </div>
                              <div className="text-[11px] text-[#617869] dark:text-[#7C9887]">
                                {ev.couponsCount} cpn{ev.launchReviewsCount > 0 ? ` · ${ev.launchReviewsCount} npr` : ''}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                              <div className="font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                                {formatInr(ev.allInSpendInr)}
                              </div>
                              {ev.netRoiPct !== null && (
                                <div
                                  className={`text-[11px] font-semibold ${
                                    ev.netRoiPct >= 0
                                      ? 'text-[#166534] dark:text-[#34D399]'
                                      : 'text-[#DC2626] dark:text-[#FCA5A5]'
                                  }`}
                                >
                                  {ev.netRoiPct >= 0 ? `+${ev.netRoiPct}%` : `${ev.netRoiPct}%`} ROI
                                </div>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <>
              {/* Region Filter & Search Toolbar */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-1 p-1 bg-[#F3F7F4] dark:bg-[#0C1610] border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl overflow-x-auto max-w-full">
                  <button
                    type="button"
                    onClick={() => setRegionFilter('ALL')}
                    className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                      regionFilter === 'ALL'
                        ? 'bg-[#166534] dark:bg-[#10B981] text-white dark:text-[#04120B]'
                        : 'text-[#526658] dark:text-[#A6C0B0] hover:text-[#0C1C12] dark:hover:text-white'
                    }`}
                  >
                    All Regions ({localitiesAll.length})
                  </button>
                  {regionsList.map((reg) => {
                    const regInfo = regionRollups.find((r) => r.region === reg);
                    return (
                      <button
                        key={reg}
                        type="button"
                        onClick={() => setRegionFilter(reg)}
                        className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                          regionFilter === reg
                            ? 'bg-[#166534] dark:bg-[#10B981] text-white dark:text-[#04120B]'
                            : 'text-[#526658] dark:text-[#A6C0B0] hover:text-[#0C1C12] dark:hover:text-white'
                        }`}
                      >
                        {reg} ({regInfo?.localities || 0})
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center gap-2">
                  <div className="relative flex-1 sm:w-56">
                    <Search className="w-3.5 h-3.5 text-[#617869] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Filter locality, venue, POC..."
                      className="w-full pl-8 pr-3 py-1.5 border border-[#D7E2D8] dark:border-[#1F3528] rounded-lg bg-white dark:bg-[#0C1610] text-xs text-[#0C1C12] dark:text-[#ECFDF4] focus:outline-none focus:border-[#166534]"
                    />
                  </div>
                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as any)}
                    className="px-2.5 py-1.5 border border-[#D7E2D8] dark:border-[#1F3528] rounded-lg bg-white dark:bg-[#0C1610] text-xs text-[#0C1C12] dark:text-[#ECFDF4]"
                  >
                    <option value="primary">Sort: Highest Metric</option>
                    <option value="share">Sort: Regional Share %</option>
                    <option value="events">Sort: Events Count</option>
                    <option value="name">Sort: Locality A–Z</option>
                  </select>
                </div>
              </div>

              {/* City / Region Rollup Strip (when >1 regions exist) */}
              {regionRollups.length > 1 && regionFilter === 'ALL' && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {regionRollups.slice(0, 6).map((reg) => {
                    const regSharePct =
                      totalPrimarySum > 0
                        ? Math.round((Math.max(0, reg.primarySum) / totalPrimarySum) * 100)
                        : 0;
                    return (
                      <button
                        key={reg.region}
                        type="button"
                        onClick={() => setRegionFilter(reg.region)}
                        className="text-left p-3.5 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219] hover:border-[#166534] dark:hover:border-[#34D399] cursor-pointer transition-colors"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">{reg.region}</span>
                          <span className="font-mono text-[11px] font-semibold text-[#166534] dark:text-[#34D399] tabular-nums">
                            {regSharePct}% share
                          </span>
                        </div>
                        <div className="mt-1 text-[11px] text-[#526658] dark:text-[#A6C0B0] font-mono tabular-nums">
                          {reg.localities} localit{reg.localities === 1 ? 'y' : 'ies'} · {reg.events} evt ·{' '}
                          {reg.footfall.toLocaleString('en-IN')} reach · {formatInr(reg.revenue)}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Empty / Filtered Empty / Populated Content */}
              {filteredLocalities.length === 0 ? (
                <div className="p-8 border border-dashed border-[#D7E2D8] dark:border-[#1F3528] rounded-xl text-center space-y-2.5">
                  <div className="text-sm font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                    {localitiesAll.length === 0
                      ? 'No regional activity recorded in this window yet'
                      : 'No localities match your current search or region filter'}
                  </div>
                  <p className="text-[11px] text-[#526658] dark:text-[#A6C0B0]">
                    {localitiesAll.length === 0
                      ? 'Schedule or log a BTL event to populate regional performance breakdowns.'
                      : 'Reset filters to inspect all active zones and localities.'}
                  </p>
                  {(searchQuery || regionFilter !== 'ALL') && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        setRegionFilter('ALL');
                      }}
                      className="px-3.5 py-1.5 rounded-lg bg-[#166534] text-white text-xs font-semibold cursor-pointer"
                    >
                      Clear Filter
                    </button>
                  )}
                </div>
              ) : (
                <>
                  {/* Regional Bar Chart */}
                  <div className="border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl p-4 bg-[#FAFDFB] dark:bg-[#122219]">
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                      <h4 className="text-xs font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                        Locality Comparison — {meta.primaryChartName}
                        {meta.secondaryChartName ? ` vs ${meta.secondaryChartName}` : ''}
                      </h4>
                      <span className="text-[11px] text-[#617869] dark:text-[#7C9887]">
                        Top {chartData.length} localities · Click any row below to inspect events
                      </span>
                    </div>
                    <div className="h-60">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={chartData} margin={{ top: 4, right: 12, left: 0, bottom: 8 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#E2EAE3" />
                          <XAxis dataKey="name" tick={{ fontSize: 10, fill: '#526658' }} />
                          <YAxis tick={{ fontSize: 10, fill: '#526658' }} />
                          <Tooltip />
                          <Legend wrapperStyle={{ fontSize: 11 }} />
                          <Bar
                            dataKey="primary"
                            name={meta.primaryChartName}
                            fill="#166534"
                            radius={[4, 4, 0, 0]}
                          />
                          {meta.secondaryChartName && (
                            <Bar
                              dataKey="secondary"
                              name={meta.secondaryChartName}
                              fill={metricKind === 'feedback' ? '#DC2626' : '#EAB308'}
                              radius={[4, 4, 0, 0]}
                            />
                          )}
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>

                  {/* Mobile Locality Cards */}
                  <div className="md:hidden divide-y divide-[#D7E2D8] dark:divide-[#1F3528] border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl overflow-hidden">
                    {filteredLocalities.map((loc) => (
                      <button
                        key={loc.key}
                        type="button"
                        onClick={() => setSelectedLocalityKey(loc.key)}
                        className="w-full text-left p-3.5 hover:bg-[#FAFDFB] dark:hover:bg-[#15261D] space-y-2 cursor-pointer"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <div className="font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">{loc.locality}</div>
                            <div className="text-[11px] text-[#617869] dark:text-[#7C9887]">
                              {loc.region} · {loc.eventsCount} evt
                            </div>
                          </div>
                          <div className="text-right font-mono tabular-nums">
                            <div className="font-bold text-[#166534] dark:text-[#34D399]">
                              {formatPrimaryDisplay(loc)}
                            </div>
                            <div className="text-[10px] text-[#617869] dark:text-[#7C9887]">{loc.sharePct}% share</div>
                          </div>
                        </div>
                        <div className="h-1.5 w-full bg-[#EAF0EA] dark:bg-[#15261D] rounded-full overflow-hidden">
                          <div
                            className="h-full bg-[#166534] dark:bg-[#10B981] rounded-full"
                            style={{ width: `${Math.min(100, loc.sharePct)}%` }}
                          />
                        </div>
                      </button>
                    ))}
                  </div>

                  {/* Desktop Granular Locality Scorecard Table */}
                  <div className="hidden md:block border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl overflow-hidden">
                    <div className="px-4 py-2.5 bg-[#FAFDFB] dark:bg-[#122219] border-b border-[#D7E2D8] dark:border-[#1F3528] flex items-center justify-between">
                      <span className="font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                        Granular Locality Scorecard ({filteredLocalities.length})
                      </span>
                      <span className="text-[11px] text-[#617869] dark:text-[#7C9887]">
                        Click any locality row to inspect events &amp; venues
                      </span>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-[#FAFDFB] dark:bg-[#122219] border-b border-[#D7E2D8] dark:border-[#1F3528] text-[#526658] dark:text-[#A6C0B0]">
                          <tr>
                            <th className="py-2.5 px-4 font-medium">Locality / Region</th>
                            <th className="py-2.5 px-3 font-medium text-right">Events</th>
                            <th className="py-2.5 px-3 font-medium text-right">{meta.unitLabel}</th>
                            <th className="py-2.5 px-3 font-medium w-32">Regional Share</th>
                            <th className="py-2.5 px-3 font-medium text-right">Reach / Samples</th>
                            <th className="py-2.5 px-3 font-medium text-right">Sales + App Rev</th>
                            <th className="py-2.5 px-3 font-medium text-right">Installs / Rechg</th>
                            <th className="py-2.5 px-4 font-medium text-right">Leads / Fb / Cpn</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#D7E2D8] dark:divide-[#1F3528]">
                          {filteredLocalities.map((loc) => (
                            <tr
                              key={loc.key}
                              onClick={() => setSelectedLocalityKey(loc.key)}
                              className="hover:bg-[#FAFDFB] dark:hover:bg-[#15261D] cursor-pointer transition-colors"
                            >
                              <td className="py-2.5 px-4">
                                <div className="font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">{loc.locality}</div>
                                <div className="text-[11px] text-[#617869] dark:text-[#7C9887]">{loc.region}</div>
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#0C1C12] dark:text-[#ECFDF4]">
                                {loc.eventsCount}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-[#166534] dark:text-[#34D399]">
                                {formatPrimaryDisplay(loc)}
                              </td>
                              <td className="py-2.5 px-3">
                                <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums">
                                  <div className="flex-1 h-1.5 bg-[#EAF0EA] dark:bg-[#15261D] rounded-full overflow-hidden">
                                    <div
                                      className="h-full bg-[#166534] dark:bg-[#10B981] rounded-full"
                                      style={{ width: `${Math.min(100, loc.sharePct)}%` }}
                                    />
                                  </div>
                                  <span className="w-8 text-right text-[#425B4B] dark:text-[#A6C0B0]">
                                    {loc.sharePct}%
                                  </span>
                                </div>
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                                <div className="text-[#0C1C12] dark:text-[#ECFDF4]">
                                  {loc.footfall.toLocaleString('en-IN')}
                                </div>
                                <div className="text-[11px] text-[#617869] dark:text-[#7C9887]">
                                  {loc.samples.toLocaleString('en-IN')} smp
                                </div>
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                                <div className="font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                                  {formatInr(loc.combinedRevenue)}
                                </div>
                                <div className="text-[11px] text-[#617869] dark:text-[#7C9887]">
                                  S {formatInr(loc.salesRevenue)} · A {formatInr(loc.rechargeRevenue)}
                                </div>
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                                <div className="text-[#0C1C12] dark:text-[#ECFDF4]">{loc.appInstalls} inst</div>
                                <div className="text-[11px] text-[#617869] dark:text-[#7C9887]">
                                  {loc.rechargesCount} rchg
                                </div>
                              </td>
                              <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[#425B4B] dark:text-[#A6C0B0]">
                                <div>
                                  {loc.leadsCount} ld · {loc.feedbackCount} fb
                                </div>
                                <div className="text-[11px] text-[#617869] dark:text-[#7C9887]">
                                  {loc.couponsCount} cpn
                                  {loc.complaintsCount > 0 ? ` · ${loc.complaintsCount} comp` : ''}
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
