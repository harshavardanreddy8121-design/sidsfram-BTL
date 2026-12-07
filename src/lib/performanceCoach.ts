import { BtlEvent, DbUser, EventAttendanceItem, NavPage } from '../types';

export type CoachingScope = 'week' | 'all';
export type PerformanceBand = 'TOP_PERFORMER' | 'ON_TRACK' | 'NEEDS_IMPROVEMENT' | 'CRITICAL_BOOST';
export type CoachingPriority = 'URGENT' | 'IMPROVE' | 'STRENGTH';
export type CoachingArea =
  | 'Feedback'
  | 'Sales'
  | 'App & Coupons'
  | 'Attendance & Events'
  | 'Overall Pace';

export interface CoachingInstruction {
  id: string;
  area: CoachingArea;
  priority: CoachingPriority;
  title: string;
  metricSummary: string;
  instruction: string;
  actionLabel: string;
  targetPage: NavPage;
  targetSection?: string;
}

export interface EvaluatedMemberMetrics {
  name: string;
  uid: string | null;
  memberTier: 'Full-Timer' | 'Intern';
  region: string;
  rank: number;
  totalMembers: number;
  tierRank: number;
  tierTotal: number;
  salesRevenue: number;
  unitsSold: number;
  purchasersCount: number;
  feedbackCount: number;
  positiveFeedback: number;
  negativeFeedback: number;
  eventsParticipated: number;
  attendanceDaysPresent: number;
  attendanceDaysLate: number;
  couponsCount: number;
  appInstallsCount: number;
  rechargeAmount: number;
  mediaCount: number;
  compositeScore: number;
}

export interface CoachingBenchmarks {
  avgFeedback: number;
  feedbackTarget: number;
  avgSales: number;
  salesTarget: number;
  avgEvents: number;
  eventsTarget: number;
  avgCoupons: number;
  couponsTarget: number;
  avgInstalls: number;
  installsTarget: number;
  avgComposite: number;
  topComposite: number;
}

export interface MemberCoachingReport {
  scope: CoachingScope;
  band: PerformanceBand;
  bandLabel: string;
  headline: string;
  summary: string;
  member: EvaluatedMemberMetrics;
  benchmarks: CoachingBenchmarks;
  instructions: CoachingInstruction[];
  urgentCount: number;
  improveCount: number;
  strengthCount: number;
}

export interface CoachingSourcePayload {
  memberDirectory?: {
    uid: string | null;
    name: string;
    roleName: string;
    memberTier: 'Full-Timer' | 'Intern';
    region: string;
  }[];
  weekEventIds?: string[];
  allEvents?: BtlEvent[];
  weekEvents?: BtlEvent[];
  sales?: any[];
  feedback?: any[];
  coupons?: any[];
  recharges?: any[];
  media?: any[];
}

export interface ParticipationSnapshotPayload {
  attendance: EventAttendanceItem[];
  teamMembers: { eventId: string; memberName: string; roleInEvent: string }[];
}

function computeAllRankedMembers(
  source: CoachingSourcePayload | undefined,
  participationSnapshot: ParticipationSnapshotPayload,
  scope: CoachingScope
): EvaluatedMemberMetrics[] {
  if (!source) return [];

  const eventsPool: BtlEvent[] = scope === 'week' ? source.weekEvents || [] : source.allEvents || [];
  const scopedEventIds = new Set(eventsPool.map((e) => e.id));
  const eventById = new Map<string, BtlEvent>((source.allEvents || []).map((e) => [e.id, e]));

  const scopedSales = (source.sales || []).filter((s) =>
    scope === 'week' ? s.inActiveWeek || scopedEventIds.has(s.eventId) : true
  );
  const scopedFeedback = (source.feedback || []).filter((f) =>
    scope === 'week' ? f.inActiveWeek || scopedEventIds.has(f.eventId) : true
  );
  const scopedCoupons = (source.coupons || []).filter((c) =>
    scope === 'week' ? c.inActiveWeek || scopedEventIds.has(c.eventId) : true
  );
  const scopedRecharges = (source.recharges || []).filter((r) =>
    scope === 'week' ? r.inActiveWeek || scopedEventIds.has(r.eventId) : true
  );
  const scopedMedia = (source.media || []).filter((m) =>
    scope === 'week' ? m.inActiveWeek || scopedEventIds.has(m.eventId) : true
  );

  const scopedAttendance = (participationSnapshot.attendance || []).filter((a) =>
    scope === 'week' ? scopedEventIds.has(a.eventId) : true
  );
  const scopedTeamMembers = (participationSnapshot.teamMembers || []).filter((tm) =>
    scope === 'week' ? scopedEventIds.has(tm.eventId) : true
  );

  const memberMap = new Map<
    string,
    { name: string; uid: string | null; memberTier: 'Full-Timer' | 'Intern'; region: string }
  >();

  const registerMember = (
    rawName: string | null | undefined,
    opts?: { uid?: string | null; tierHint?: 'Full-Timer' | 'Intern'; region?: string; roleHint?: string }
  ) => {
    const clean = String(rawName || '').trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    const existing = memberMap.get(key);
    const inferredTier: 'Full-Timer' | 'Intern' =
      opts?.tierHint ||
      (String(opts?.roleHint || '').toLowerCase().includes('intern') ? 'Intern' : 'Full-Timer');
    if (!existing) {
      memberMap.set(key, {
        name: clean,
        uid: opts?.uid || null,
        memberTier: inferredTier,
        region: opts?.region || 'Hyderabad',
      });
    } else {
      if (!existing.uid && opts?.uid) existing.uid = opts.uid;
      if (opts?.tierHint) existing.memberTier = opts.tierHint;
      if (opts?.region) existing.region = opts.region;
    }
  };

  for (const d of source.memberDirectory || []) {
    registerMember(d.name, { uid: d.uid, tierHint: d.memberTier, region: d.region });
  }
  for (const ev of eventsPool) {
    if (ev.teamLeaderName) registerMember(ev.teamLeaderName, { roleHint: 'POC' });
    if (ev.pocName) registerMember(ev.pocName, { roleHint: 'POC' });
    if (Array.isArray(ev.assignedMemberNames)) {
      for (const nm of ev.assignedMemberNames) registerMember(nm, { roleHint: 'Field Member' });
    }
  }
  for (const tm of scopedTeamMembers) {
    registerMember(tm.memberName, { roleHint: tm.roleInEvent });
  }
  for (const att of scopedAttendance) {
    registerMember(att.memberName, { roleHint: att.roleInEvent });
  }
  for (const f of scopedFeedback) {
    if (f.hasExplicitActorName && f.actorName) registerMember(f.actorName);
  }
  for (const c of scopedCoupons) {
    if (c.hasExplicitActorName && c.actorName) registerMember(c.actorName);
  }
  for (const r of scopedRecharges) {
    if (r.hasExplicitActorName && r.actorName) registerMember(r.actorName);
  }
  for (const m of scopedMedia) {
    if (m.hasExplicitActorName && m.actorName) registerMember(m.actorName);
  }

  const resolveDemoFallbackOwner = (eventId: string): string | null => {
    const ev = eventById.get(eventId);
    const owner = String(ev?.pocName || ev?.teamLeaderName || '').trim();
    return owner ? owner.toLowerCase() : null;
  };

  const baseRows: Omit<EvaluatedMemberMetrics, 'rank' | 'totalMembers' | 'tierRank' | 'tierTotal'>[] = [];

  for (const [memberKey, profile] of memberMap.entries()) {
    const evIdSet = new Set<string>();

    for (const ev of eventsPool) {
      const isLead =
        String(ev.teamLeaderName || '').trim().toLowerCase() === memberKey ||
        String(ev.pocName || '').trim().toLowerCase() === memberKey;
      const isAssigned =
        Array.isArray(ev.assignedMemberNames) &&
        ev.assignedMemberNames.some((n) => String(n || '').trim().toLowerCase() === memberKey);
      if (isLead || isAssigned) evIdSet.add(ev.id);
    }

    for (const tm of scopedTeamMembers) {
      if (tm.memberName.trim().toLowerCase() === memberKey) {
        evIdSet.add(tm.eventId);
      }
    }

    let attendanceDaysPresent = 0;
    let attendanceDaysLate = 0;
    for (const att of scopedAttendance) {
      if (att.memberName.trim().toLowerCase() !== memberKey) continue;
      evIdSet.add(att.eventId);
      if (att.status === 'Present') attendanceDaysPresent += 1;
      if (att.status === 'Late') {
        attendanceDaysPresent += 1;
        attendanceDaysLate += 1;
      }
    }

    const belongsToMember = (item: any, allowDemoFallbackToPoc: boolean): boolean => {
      const actorName = String(item.actorName || '').trim().toLowerCase();
      if (item.hasExplicitActorName && actorName) {
        return actorName === memberKey;
      }
      if (item.isDemo) {
        if (actorName && actorName === memberKey) return true;
        if (allowDemoFallbackToPoc) {
          const pocKey = resolveDemoFallbackOwner(item.eventId);
          return Boolean(pocKey && pocKey === memberKey);
        }
        return false;
      }
      if (profile.uid && item.actorUid === profile.uid) return true;
      return Boolean(actorName && actorName === memberKey);
    };

    const memberSales = scopedSales.filter((s) => belongsToMember(s, true));
    const memberFeedback = scopedFeedback.filter((f) => belongsToMember(f, true));
    const memberCoupons = scopedCoupons.filter((c) => belongsToMember(c, false));
    const memberRecharges = scopedRecharges.filter((r) => belongsToMember(r, false));
    const memberMedia = scopedMedia.filter((m) => belongsToMember(m, false));

    for (const rec of [
      ...memberSales,
      ...memberFeedback,
      ...memberCoupons,
      ...memberRecharges,
      ...memberMedia,
    ]) {
      if (rec.eventId) evIdSet.add(rec.eventId);
    }

    const salesRevenue = memberSales.reduce((sum, s) => sum + Number(s.totalRevenue || 0), 0);
    const unitsSold = memberSales
      .filter((s) => s.recordType !== 'sampling')
      .reduce((sum, s) => sum + Number(s.unitsSold || 0), 0);
    const purchasersCount = memberSales.reduce((sum, s) => sum + Number(s.purchasersCount || 0), 0);
    const feedbackCount = memberFeedback.length;
    const positiveFeedback = memberFeedback.filter((f) => f.sentiment === 'Positive').length;
    const negativeFeedback = memberFeedback.filter((f) => f.sentiment === 'Negative').length;
    const couponsCount = memberCoupons.reduce((sum, c) => sum + Number(c.couponsCount || 0), 0);
    const appInstallsCount = memberRecharges.filter((r) => r.appInstalled !== false).length;
    const rechargeAmount = memberRecharges.reduce((sum, r) => sum + Number(r.rechargeAmount || 0), 0);
    const mediaCount = memberMedia.length;
    const eventsParticipated = evIdSet.size;

    baseRows.push({
      name: profile.name,
      uid: profile.uid,
      memberTier: profile.memberTier,
      region: profile.region,
      salesRevenue,
      unitsSold,
      purchasersCount,
      feedbackCount,
      positiveFeedback,
      negativeFeedback,
      eventsParticipated,
      attendanceDaysPresent,
      attendanceDaysLate,
      couponsCount,
      appInstallsCount,
      rechargeAmount,
      mediaCount,
      compositeScore: 0,
    });
  }

  const maxSales = Math.max(1, ...baseRows.map((r) => r.salesRevenue));
  const maxFeedback = Math.max(1, ...baseRows.map((r) => r.feedbackCount));
  const maxParticipation = Math.max(
    1,
    ...baseRows.map((r) => r.eventsParticipated * 2 + r.attendanceDaysPresent)
  );

  const scored = baseRows
    .map((r) => {
      const salesNorm = r.salesRevenue / maxSales;
      const fbNorm = r.feedbackCount / maxFeedback;
      const partNorm = (r.eventsParticipated * 2 + r.attendanceDaysPresent) / maxParticipation;
      return {
        ...r,
        compositeScore: salesNorm * 0.45 + fbNorm * 0.3 + partNorm * 0.25,
      };
    })
    .sort(
      (a, b) =>
        b.compositeScore - a.compositeScore ||
        b.salesRevenue - a.salesRevenue ||
        b.feedbackCount - a.feedbackCount ||
        a.name.localeCompare(b.name)
    );

  const totalMembers = scored.length;
  const internRows = scored.filter((r) => r.memberTier === 'Intern');
  const fullRows = scored.filter((r) => r.memberTier === 'Full-Timer');

  return scored.map((r, index) => {
    const tierPool = r.memberTier === 'Intern' ? internRows : fullRows;
    const tierIndex = tierPool.findIndex((x) => x.name.toLowerCase() === r.name.toLowerCase());
    return {
      ...r,
      rank: index + 1,
      totalMembers,
      tierRank: tierIndex >= 0 ? tierIndex + 1 : index + 1,
      tierTotal: tierPool.length || totalMembers,
    };
  });
}

function buildBenchmarks(rows: EvaluatedMemberMetrics[], scope: CoachingScope): CoachingBenchmarks {
  const activePool = rows.filter(
    (r) => r.salesRevenue > 0 || r.feedbackCount > 0 || r.eventsParticipated > 0 || r.attendanceDaysPresent > 0
  );
  const pool = activePool.length > 0 ? activePool : rows;
  const n = Math.max(1, pool.length);

  const avgFeedback = pool.reduce((s, r) => s + r.feedbackCount, 0) / n;
  const avgSales = pool.reduce((s, r) => s + r.salesRevenue, 0) / n;
  const avgEvents = pool.reduce((s, r) => s + r.eventsParticipated, 0) / n;
  const avgCoupons = pool.reduce((s, r) => s + r.couponsCount, 0) / n;
  const avgInstalls = pool.reduce((s, r) => s + r.appInstallsCount, 0) / n;
  const avgComposite = pool.reduce((s, r) => s + r.compositeScore, 0) / n;
  const topComposite = Math.max(0.01, ...rows.map((r) => r.compositeScore));

  const minFeedbackTarget = scope === 'week' ? 5 : 15;
  const minSalesTarget = scope === 'week' ? 1500 : 4500;
  const minEventsTarget = scope === 'week' ? 1 : 3;
  const minCouponsTarget = scope === 'week' ? 3 : 8;
  const minInstallsTarget = scope === 'week' ? 2 : 5;

  return {
    avgFeedback: Number(avgFeedback.toFixed(1)),
    feedbackTarget: Math.max(minFeedbackTarget, Math.ceil(avgFeedback)),
    avgSales: Math.round(avgSales),
    salesTarget: Math.max(minSalesTarget, Math.round(avgSales)),
    avgEvents: Number(avgEvents.toFixed(1)),
    eventsTarget: Math.max(minEventsTarget, Math.ceil(avgEvents)),
    avgCoupons: Number(avgCoupons.toFixed(1)),
    couponsTarget: Math.max(minCouponsTarget, Math.ceil(avgCoupons)),
    avgInstalls: Number(avgInstalls.toFixed(1)),
    installsTarget: Math.max(minInstallsTarget, Math.ceil(avgInstalls)),
    avgComposite,
    topComposite,
  };
}

export function evaluateMemberPerformanceCoaching(
  source: CoachingSourcePayload | undefined,
  participationSnapshot: ParticipationSnapshotPayload,
  target: Pick<DbUser, 'uid' | 'name' | 'memberTier' | 'region'>,
  scope: CoachingScope = 'week'
): MemberCoachingReport {
  const ranked = computeAllRankedMembers(source, participationSnapshot, scope);
  const targetNameKey = (target.name || '').trim().toLowerCase();

  let member = ranked.find(
    (r) =>
      (target.uid && r.uid && r.uid === target.uid) ||
      (targetNameKey && r.name.trim().toLowerCase() === targetNameKey)
  );

  if (!member) {
    member = {
      name: target.name || 'Team Member',
      uid: target.uid || null,
      memberTier: target.memberTier === 'Intern' ? 'Intern' : 'Full-Timer',
      region: target.region || 'Hyderabad',
      rank: ranked.length + 1,
      totalMembers: ranked.length + 1,
      tierRank: ranked.filter((r) => r.memberTier === (target.memberTier === 'Intern' ? 'Intern' : 'Full-Timer')).length + 1,
      tierTotal: ranked.filter((r) => r.memberTier === (target.memberTier === 'Intern' ? 'Intern' : 'Full-Timer')).length + 1,
      salesRevenue: 0,
      unitsSold: 0,
      purchasersCount: 0,
      feedbackCount: 0,
      positiveFeedback: 0,
      negativeFeedback: 0,
      eventsParticipated: 0,
      attendanceDaysPresent: 0,
      attendanceDaysLate: 0,
      couponsCount: 0,
      appInstallsCount: 0,
      rechargeAmount: 0,
      mediaCount: 0,
      compositeScore: 0,
    };
  }

  const benchmarks = buildBenchmarks(ranked, scope);
  const isInternTarget = member.memberTier === 'Intern';
  const entryPage: NavPage = isInternTarget ? 'intern-dashboard' : 'feedback';
  const salesPage: NavPage = isInternTarget ? 'intern-dashboard' : 'sales';
  const scopeLabel = scope === 'week' ? 'this week' : 'overall';

  const instructions: CoachingInstruction[] = [];

  // 1. Feedback Collection Check
  if (member.feedbackCount === 0) {
    instructions.push({
      id: 'fb-zero',
      area: 'Feedback',
      priority: 'URGENT',
      title: 'Collect customer feedback at your stall',
      metricSummary: `0 collected ${scopeLabel} · Target: ${benchmarks.feedbackTarget}+`,
      instruction: `You have not logged any customer feedback ${scopeLabel}. During every tasting or canopy interaction, ask 2 quick questions on taste and pricing and log at least ${benchmarks.feedbackTarget} responses today to lift your feedback score.`,
      actionLabel: 'Log Feedback Now',
      targetPage: entryPage,
      targetSection: isInternTarget ? 'feedback' : undefined,
    });
  } else if (member.feedbackCount < benchmarks.feedbackTarget) {
    const gap = benchmarks.feedbackTarget - member.feedbackCount;
    instructions.push({
      id: 'fb-low',
      area: 'Feedback',
      priority: 'IMPROVE',
      title: `Increase feedback volume by ${gap} more response${gap === 1 ? '' : 's'}`,
      metricSummary: `${member.feedbackCount} collected vs ${benchmarks.feedbackTarget} target (team avg ${benchmarks.avgFeedback})`,
      instruction: `Your feedback count (${member.feedbackCount}) is below the team benchmark of ${benchmarks.feedbackTarget} ${scopeLabel}. Collect ${gap} more verified tasting reviews—especially from undecided visitors—to boost your Leader Board standing.`,
      actionLabel: 'Add More Feedback',
      targetPage: entryPage,
      targetSection: isInternTarget ? 'feedback' : undefined,
    });
  } else {
    const posRate = Math.round((member.positiveFeedback / Math.max(1, member.feedbackCount)) * 100);
    instructions.push({
      id: 'fb-strong',
      area: 'Feedback',
      priority: 'STRENGTH',
      title: 'Strong customer feedback capture',
      metricSummary: `${member.feedbackCount} collected (${posRate}% positive) · Beats target ${benchmarks.feedbackTarget}`,
      instruction: `Great consistency gathering ${member.feedbackCount} customer feedback entries ${scopeLabel}. Share negative or pricing objections clearly in notes so POCs can convert follow-ups.`,
      actionLabel: 'View Feedback Log',
      targetPage: 'feedback',
    });
  }

  // 2. Sales & Trial Conversion Check
  if (member.salesRevenue <= 0 && member.unitsSold <= 0) {
    instructions.push({
      id: 'sales-zero',
      area: 'Sales',
      priority: 'URGENT',
      title: 'Convert sampling visitors into promotional sales',
      metricSummary: `INR 0 sales ${scopeLabel} · Target: INR ${benchmarks.salesTarget.toLocaleString('en-IN')}`,
      instruction: `No promotional sales or trial orders are attributed to you ${scopeLabel}. Pitch the A2 Cow Milk or Ghee trial pack immediately after positive sampling feedback and log every purchaser under Sales Entry.`,
      actionLabel: 'Record Sale Entry',
      targetPage: salesPage,
      targetSection: isInternTarget ? 'sales' : undefined,
    });
  } else if (member.salesRevenue < benchmarks.salesTarget) {
    const deficit = Math.max(0, benchmarks.salesTarget - member.salesRevenue);
    instructions.push({
      id: 'sales-low',
      area: 'Sales',
      priority: 'IMPROVE',
      title: 'Push trial pack conversions to close sales gap',
      metricSummary: `INR ${member.salesRevenue.toLocaleString('en-IN')} (${member.unitsSold} units) vs INR ${benchmarks.salesTarget.toLocaleString('en-IN')} target`,
      instruction: `You are INR ${deficit.toLocaleString('en-IN')} behind the peer sales benchmark ${scopeLabel}. Focus on high-intent households asking about daily delivery and bundle 2+ products per order.`,
      actionLabel: 'Log Promotional Sale',
      targetPage: salesPage,
      targetSection: isInternTarget ? 'sales' : undefined,
    });
  } else {
    instructions.push({
      id: 'sales-strong',
      area: 'Sales',
      priority: 'STRENGTH',
      title: 'Above-target sales conversion',
      metricSummary: `INR ${member.salesRevenue.toLocaleString('en-IN')} across ${member.unitsSold} units`,
      instruction: `Your promotional sales revenue outperforms the team benchmark (INR ${benchmarks.salesTarget.toLocaleString('en-IN')}). Keep pairing repeat-buyers with wallet recharges for long-term retention.`,
      actionLabel: 'Open Sales Ledger',
      targetPage: 'sales',
    });
  }

  // 3. App Installs, Wallet Recharges & Farm Visit Coupons
  if (member.appInstallsCount === 0 && member.couponsCount === 0) {
    instructions.push({
      id: 'app-zero',
      area: 'App & Coupons',
      priority: 'IMPROVE',
      title: 'Drive Sid’s Farm App installs and Farm Visit coupons',
      metricSummary: `0 app installs & 0 coupons ${scopeLabel}`,
      instruction: `Help sampling customers install the Sid’s Farm app on the spot and issue Farm Visit coupons (${benchmarks.couponsTarget}+ target) to build recurring household subscriptions after the event.`,
      actionLabel: 'Log App / Coupon',
      targetPage: salesPage,
      targetSection: isInternTarget ? 'recharge' : undefined,
    });
  } else if (
    member.appInstallsCount < benchmarks.installsTarget ||
    member.couponsCount < benchmarks.couponsTarget
  ) {
    instructions.push({
      id: 'app-low',
      area: 'App & Coupons',
      priority: 'IMPROVE',
      title: 'Boost wallet recharges & coupon handoffs',
      metricSummary: `${member.appInstallsCount} installs (INR ${member.rechargeAmount.toLocaleString('en-IN')}) · ${member.couponsCount} coupons`,
      instruction: `Aim for at least ${benchmarks.installsTarget} app installs and ${benchmarks.couponsTarget} farm visit coupons ${scopeLabel}. Offer QR scan assistance while families finish tasting.`,
      actionLabel: 'Add Recharge / Coupon',
      targetPage: salesPage,
      targetSection: isInternTarget ? 'coupon' : undefined,
    });
  } else {
    instructions.push({
      id: 'app-strong',
      area: 'App & Coupons',
      priority: 'STRENGTH',
      title: 'Strong app & coupon acquisition',
      metricSummary: `${member.appInstallsCount} installs · INR ${member.rechargeAmount.toLocaleString('en-IN')} recharged · ${member.couponsCount} coupons`,
      instruction: `Excellent digital onboarding! Keep verifying phone numbers accurately so customers receive their subscription and farm visit alerts.`,
      actionLabel: 'View App & Coupons',
      targetPage: 'sales',
    });
  }

  // 4. Event Attendance & Field Punctuality
  if (member.eventsParticipated === 0 && member.attendanceDaysPresent === 0) {
    instructions.push({
      id: 'att-zero',
      area: 'Attendance & Events',
      priority: 'URGENT',
      title: 'Mark event attendance & GPS check-in',
      metricSummary: `0 events & 0 check-ins recorded ${scopeLabel}`,
      instruction: `Your attendance and event participation have not been logged ${scopeLabel}. Open Attendance on event day to submit your GPS check-in before setup starts, and confirm your event assignment with your POC.`,
      actionLabel: 'Open Attendance',
      targetPage: 'attendance',
    });
  } else if (member.attendanceDaysPresent === 0) {
    instructions.push({
      id: 'att-missing',
      area: 'Attendance & Events',
      priority: 'IMPROVE',
      title: 'Record GPS check-in at assigned events',
      metricSummary: `${member.eventsParticipated} event(s) assigned · 0 attendance check-ins`,
      instruction: `You are linked to ${member.eventsParticipated} event(s), but your GPS check-in is missing. Check in on site under Attendance so participation points count toward your Leader Board rank.`,
      actionLabel: 'Check In Now',
      targetPage: 'attendance',
    });
  } else if (member.attendanceDaysLate > 0) {
    instructions.push({
      id: 'att-late',
      area: 'Attendance & Events',
      priority: 'IMPROVE',
      title: 'Arrive 15 minutes early for stall setup',
      metricSummary: `${member.attendanceDaysPresent} check-in(s) (${member.attendanceDaysLate} late)`,
      instruction: `${member.attendanceDaysLate} check-in(s) ${scopeLabel} were marked Late. Start your GPS travel trip early so you reach the venue 15 minutes prior to morning footfall.`,
      actionLabel: 'View Attendance',
      targetPage: 'attendance',
    });
  } else {
    instructions.push({
      id: 'att-strong',
      area: 'Attendance & Events',
      priority: 'STRENGTH',
      title: 'Consistent on-time field attendance',
      metricSummary: `${member.attendanceDaysPresent} on-time check-in(s) across ${member.eventsParticipated} event(s)`,
      instruction: `Your punctuality and event presence are reliable. Also log 1–2 BTL Recce site leads near active zones when footfall slows down.`,
      actionLabel: 'Log BTL Recce',
      targetPage: 'recce',
      targetSection: 'add',
    });
  }

  // 5. Overall Composite Standing & Rank Instruction
  const urgentCount = instructions.filter((i) => i.priority === 'URGENT').length;
  const improveCount = instructions.filter((i) => i.priority === 'IMPROVE').length;
  const strengthCount = instructions.filter((i) => i.priority === 'STRENGTH').length;

  let band: PerformanceBand = 'ON_TRACK';
  let bandLabel = 'On Track';
  let headline = 'Steady output — close one gap to climb the Leader Board';
  let summary = `Ranked #${member.rank} of ${member.totalMembers} overall. Focus on the improvement actions below to break into the Top 3 podium.`;

  const scoreRatio = benchmarks.avgComposite > 0 ? member.compositeScore / benchmarks.avgComposite : 0;

  if (urgentCount >= 2 || (member.compositeScore === 0 && member.eventsParticipated === 0)) {
    band = 'CRITICAL_BOOST';
    bandLabel = 'Action Needed';
    headline = 'Immediate field activity boost needed';
    summary = `Ranked #${member.rank} of ${member.totalMembers} ${scopeLabel}. Complete the Urgent items below—starting with customer feedback and promotional sales—to raise your score above team pace.`;
  } else if (
    urgentCount === 0 &&
    improveCount === 0 &&
    (member.rank <= 3 || scoreRatio >= 1.15)
  ) {
    band = 'TOP_PERFORMER';
    bandLabel = 'Top Performer';
    headline = 'Leading output across Sales, Feedback & Attendance';
    summary = `Ranked #${member.rank} of ${member.totalMembers} (#${member.tierRank} among ${member.memberTier}s). Maintain your feedback quality and help teammates replicate your conversion flow.`;
  } else if (urgentCount > 0 || scoreRatio < 0.85) {
    band = 'NEEDS_IMPROVEMENT';
    bandLabel = 'Needs Improvement';
    headline = 'Below peer pace on key field outputs';
    summary = `Ranked #${member.rank} of ${member.totalMembers} ${scopeLabel}. Your score is trailing the team average—prioritize increasing feedback collection and converting samplings into sales.`;
  }

  const priorityOrder: Record<CoachingPriority, number> = {
    URGENT: 0,
    IMPROVE: 1,
    STRENGTH: 2,
  };
  instructions.sort((a, b) => priorityOrder[a.priority] - priorityOrder[b.priority]);

  return {
    scope,
    band,
    bandLabel,
    headline,
    summary,
    member,
    benchmarks,
    instructions,
    urgentCount,
    improveCount,
    strengthCount,
  };
}

export function listCoachingTargetMembers(
  source: CoachingSourcePayload | undefined,
  participationSnapshot: ParticipationSnapshotPayload,
  scope: CoachingScope = 'week'
): EvaluatedMemberMetrics[] {
  const ranked = computeAllRankedMembers(source, participationSnapshot, scope);
  // Put Interns first so leaders can immediately inspect Intern coaching needs, sorted lowest-to-highest score
  return [...ranked].sort((a, b) => {
    if (a.memberTier !== b.memberTier) return a.memberTier === 'Intern' ? -1 : 1;
    return a.compositeScore - b.compositeScore || a.name.localeCompare(b.name);
  });
}
