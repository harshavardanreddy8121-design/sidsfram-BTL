import type {
  BtlEvent,
  EventTargetConfig,
  TargetCadence,
  TargetMetricSet,
  TeamTargetsConfig,
} from '../types';

export const TARGET_CADENCES: TargetCadence[] = [
  'Per Event',
  'Weekly',
  'Monthly',
  'Overall Month',
];

export const DEFAULT_TEAM_TARGETS: TeamTargetsConfig = {
  activeCadence: 'Weekly',
  applyToInterns: true,
  applyToExecutives: true,
  perEvent: {
    leadsTarget: 10,
    rechargesTarget: 5,
    couponsTarget: 8,
    salesInrTarget: 5000,
    eventsTarget: 1,
  },
  weekly: {
    leadsTarget: 25,
    rechargesTarget: 10,
    couponsTarget: 15,
    salesInrTarget: 12000,
    eventsTarget: 2,
  },
  monthly: {
    leadsTarget: 80,
    rechargesTarget: 35,
    couponsTarget: 50,
    salesInrTarget: 45000,
    eventsTarget: 6,
  },
  overallMonth: {
    leadsTarget: 100,
    rechargesTarget: 40,
    couponsTarget: 60,
    salesInrTarget: 55000,
    eventsTarget: 8,
  },
  notes: 'Focus on stall leads, wallet recharges, farm visit coupons, and live trial conversions.',
};

const clampNonNeg = (val: unknown, fallback = 0, max = 100_000_000): number => {
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return Math.min(max, Math.round(n));
};

export function sanitizeTargetMetricSet(
  raw: Partial<TargetMetricSet> | null | undefined,
  fallback: TargetMetricSet
): TargetMetricSet {
  return {
    leadsTarget: clampNonNeg(raw?.leadsTarget, fallback.leadsTarget, 1_000_000),
    rechargesTarget: clampNonNeg(raw?.rechargesTarget, fallback.rechargesTarget, 1_000_000),
    couponsTarget: clampNonNeg(raw?.couponsTarget, fallback.couponsTarget, 1_000_000),
    salesInrTarget: clampNonNeg(raw?.salesInrTarget, fallback.salesInrTarget, 100_000_000),
    eventsTarget: clampNonNeg(raw?.eventsTarget, fallback.eventsTarget, 10_000),
  };
}

export function normalizeTargetCadence(val: unknown, fallback: TargetCadence = 'Weekly'): TargetCadence {
  return TARGET_CADENCES.includes(val as TargetCadence) ? (val as TargetCadence) : fallback;
}

export function normalizeTeamTargetsConfig(raw: any): TeamTargetsConfig {
  if (!raw || typeof raw !== 'object') {
    return {
      ...DEFAULT_TEAM_TARGETS,
      perEvent: { ...DEFAULT_TEAM_TARGETS.perEvent },
      weekly: { ...DEFAULT_TEAM_TARGETS.weekly },
      monthly: { ...DEFAULT_TEAM_TARGETS.monthly },
      overallMonth: { ...DEFAULT_TEAM_TARGETS.overallMonth },
    };
  }
  return {
    activeCadence: normalizeTargetCadence(raw.activeCadence, DEFAULT_TEAM_TARGETS.activeCadence),
    applyToInterns: raw.applyToInterns !== false,
    applyToExecutives: raw.applyToExecutives !== false,
    perEvent: sanitizeTargetMetricSet(raw.perEvent, DEFAULT_TEAM_TARGETS.perEvent),
    weekly: sanitizeTargetMetricSet(raw.weekly, DEFAULT_TEAM_TARGETS.weekly),
    monthly: sanitizeTargetMetricSet(raw.monthly, DEFAULT_TEAM_TARGETS.monthly),
    overallMonth: sanitizeTargetMetricSet(raw.overallMonth, DEFAULT_TEAM_TARGETS.overallMonth),
    notes: typeof raw.notes === 'string' ? raw.notes.slice(0, 400) : DEFAULT_TEAM_TARGETS.notes,
    updatedBy: raw.updatedBy ? String(raw.updatedBy) : undefined,
    updatedByName: raw.updatedByName ? String(raw.updatedByName) : undefined,
    updatedAt: raw.updatedAt ? String(raw.updatedAt) : undefined,
  };
}

export function sanitizeEventTargetConfig(
  raw: Partial<EventTargetConfig> | null | undefined,
  assignedByName?: string
): EventTargetConfig | null {
  if (!raw || typeof raw !== 'object') return null;
  const leadsTarget = clampNonNeg(raw.leadsTarget, 0, 1_000_000);
  const rechargesTarget = clampNonNeg(raw.rechargesTarget, 0, 1_000_000);
  const couponsTarget = clampNonNeg(raw.couponsTarget, 0, 1_000_000);
  const salesInrTarget = clampNonNeg(raw.salesInrTarget, 0, 100_000_000);
  const feedbacksTarget = clampNonNeg(raw.feedbacksTarget, 0, 1_000_000);
  if (
    leadsTarget === 0 &&
    rechargesTarget === 0 &&
    couponsTarget === 0 &&
    salesInrTarget === 0 &&
    feedbacksTarget === 0
  ) {
    return null;
  }
  return {
    cadence: normalizeTargetCadence(raw.cadence, 'Per Event'),
    leadsTarget,
    rechargesTarget,
    couponsTarget,
    salesInrTarget,
    feedbacksTarget,
    assignedByName: (raw.assignedByName || assignedByName || '').slice(0, 120) || undefined,
    updatedAt: new Date().toISOString(),
  };
}

export function getCadenceTargets(config: TeamTargetsConfig, cadence?: TargetCadence): TargetMetricSet {
  const c = cadence || config.activeCadence;
  if (c === 'Per Event') return config.perEvent;
  if (c === 'Monthly') return config.monthly;
  if (c === 'Overall Month') return config.overallMonth;
  return config.weekly;
}

export function isTargetApplicableToTier(
  config: TeamTargetsConfig | null | undefined,
  memberTier: 'Leadership' | 'Full-Timer' | 'Intern' | string
): boolean {
  if (!config) return true;
  const lower = String(memberTier || '').toLowerCase();
  if (lower.includes('intern') || lower.includes('member')) return config.applyToInterns !== false;
  if (
    lower.includes('exec') ||
    lower.includes('full') ||
    lower.includes('leader') ||
    lower.includes('manager') ||
    lower.includes('tier')
  ) {
    return config.applyToExecutives !== false;
  }
  return true;
}

export interface MemberActualStatsInput {
  eventsParticipated: number;
  leadsCount: number;
  rechargesCount: number;
  couponsCount: number;
  salesRevenueInr: number;
  feedbackCount?: number;
}

export interface KpiProgressItem {
  key: 'events' | 'leads' | 'recharges' | 'coupons' | 'sales';
  label: string;
  achieved: number;
  totalAchieved: number;
  target: number;
  pct: number;
  barPct: number;
  unit: 'count' | 'inr';
  isPerEventAvg: boolean;
}

export interface MemberTargetProgressResult {
  cadence: TargetCadence;
  applies: boolean;
  targets: TargetMetricSet;
  kpis: KpiProgressItem[];
  overallPct: number;
  overallBarPct: number;
  metCount: number;
  activeKpiCount: number;
}

export function computeMemberTargetProgress(
  stats: MemberActualStatsInput,
  config: TeamTargetsConfig | null | undefined,
  cadenceOverride?: TargetCadence,
  memberTier: 'Leadership' | 'Full-Timer' | 'Intern' | string = 'Intern'
): MemberTargetProgressResult {
  const safeConfig = normalizeTeamTargetsConfig(config);
  const cadence = cadenceOverride || safeConfig.activeCadence;
  const targets = getCadenceTargets(safeConfig, cadence);
  const applies = isTargetApplicableToTier(safeConfig, memberTier);

  const isPerEvent = cadence === 'Per Event';
  const eventDivisor = isPerEvent ? Math.max(1, Number(stats.eventsParticipated || 0)) : 1;

  const buildItem = (
    key: KpiProgressItem['key'],
    label: string,
    totalVal: number,
    targetVal: number,
    unit: 'count' | 'inr',
    divideByEvents: boolean
  ): KpiProgressItem => {
    const cleanTotal = Math.max(0, Number(totalVal || 0));
    const achieved = divideByEvents
      ? Number((cleanTotal / eventDivisor).toFixed(unit === 'inr' ? 0 : 1))
      : cleanTotal;
    const target = Math.max(0, Number(targetVal || 0));
    const pct = target > 0 ? Math.round((achieved / target) * 100) : 0;
    return {
      key,
      label,
      achieved,
      totalAchieved: cleanTotal,
      target,
      pct,
      barPct: Math.min(100, Math.max(0, pct)),
      unit,
      isPerEventAvg: divideByEvents,
    };
  };

  const kpis: KpiProgressItem[] = [
    buildItem(
      'leads',
      isPerEvent ? 'Leads / Event' : 'Leads Taken',
      stats.leadsCount,
      targets.leadsTarget,
      'count',
      isPerEvent && stats.eventsParticipated > 0
    ),
    buildItem(
      'recharges',
      isPerEvent ? 'Recharges / Event' : 'App Recharges',
      stats.rechargesCount,
      targets.rechargesTarget,
      'count',
      isPerEvent && stats.eventsParticipated > 0
    ),
    buildItem(
      'coupons',
      isPerEvent ? 'Coupons / Event' : 'Coupons Issued',
      stats.couponsCount,
      targets.couponsTarget,
      'count',
      isPerEvent && stats.eventsParticipated > 0
    ),
    buildItem(
      'sales',
      isPerEvent ? 'Sales / Event' : 'Sales Revenue',
      stats.salesRevenueInr,
      targets.salesInrTarget,
      'inr',
      isPerEvent && stats.eventsParticipated > 0
    ),
    buildItem(
      'events',
      'Events Attended',
      stats.eventsParticipated,
      targets.eventsTarget,
      'count',
      false
    ),
  ];

  const activeKpis = kpis.filter((k) => k.target > 0);
  const overallPct =
    activeKpis.length > 0
      ? Math.round(activeKpis.reduce((sum, k) => sum + k.pct, 0) / activeKpis.length)
      : 0;
  const metCount = activeKpis.filter((k) => k.pct >= 100).length;

  return {
    cadence,
    applies,
    targets,
    kpis,
    overallPct,
    overallBarPct: Math.min(100, Math.max(0, overallPct)),
    metCount,
    activeKpiCount: activeKpis.length,
  };
}

export interface EventTargetProgressItem {
  key: 'leads' | 'recharges' | 'coupons' | 'sales' | 'feedbacks';
  label: string;
  achieved: number;
  target: number;
  pct: number;
  barPct: number;
  unit: 'count' | 'inr';
}

export function computeEventTargetProgress(
  event: Partial<BtlEvent> | null | undefined,
  actuals: {
    leadsCount: number;
    rechargesCount: number;
    couponsCount: number;
    salesRevenueInr: number;
    feedbackCount: number;
  },
  fallbackTeamTargets?: TeamTargetsConfig | null
): {
  source: 'event' | 'global';
  cadence: TargetCadence;
  items: EventTargetProgressItem[];
  overallPct: number;
} {
  const custom = event?.eventTargets || null;
  const globalCfg = normalizeTeamTargetsConfig(fallbackTeamTargets);
  const source: 'event' | 'global' = custom ? 'event' : 'global';
  const cadence: TargetCadence = custom?.cadence || 'Per Event';

  const leadsTarget = custom ? Number(custom.leadsTarget || 0) : globalCfg.perEvent.leadsTarget;
  const rechargesTarget = custom ? Number(custom.rechargesTarget || 0) : globalCfg.perEvent.rechargesTarget;
  const couponsTarget = custom ? Number(custom.couponsTarget || 0) : globalCfg.perEvent.couponsTarget;
  const salesTarget = custom ? Number(custom.salesInrTarget || 0) : globalCfg.perEvent.salesInrTarget;
  const feedbacksTarget = custom ? Number(custom.feedbacksTarget || 0) : 0;

  const mk = (
    key: EventTargetProgressItem['key'],
    label: string,
    achieved: number,
    target: number,
    unit: 'count' | 'inr' = 'count'
  ): EventTargetProgressItem => {
    const cleanAchieved = Math.max(0, Number(achieved || 0));
    const cleanTarget = Math.max(0, Number(target || 0));
    const pct = cleanTarget > 0 ? Math.round((cleanAchieved / cleanTarget) * 100) : 0;
    return {
      key,
      label,
      achieved: cleanAchieved,
      target: cleanTarget,
      pct,
      barPct: Math.min(100, Math.max(0, pct)),
      unit,
    };
  };

  const items: EventTargetProgressItem[] = [
    mk('leads', 'Leads Target', actuals.leadsCount, leadsTarget),
    mk('recharges', 'App Recharges', actuals.rechargesCount, rechargesTarget),
    mk('coupons', 'Farm Visit Coupons', actuals.couponsCount, couponsTarget),
    mk('sales', 'Sales Revenue', actuals.salesRevenueInr, salesTarget, 'inr'),
    ...(feedbacksTarget > 0 ? [mk('feedbacks', 'Feedbacks', actuals.feedbackCount, feedbacksTarget)] : []),
  ];

  const active = items.filter((i) => i.target > 0);
  const overallPct =
    active.length > 0 ? Math.round(active.reduce((s, i) => s + i.pct, 0) / active.length) : 0;

  return { source, cadence, items, overallPct };
}
