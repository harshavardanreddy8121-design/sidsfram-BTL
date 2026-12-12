import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Award,
  BarChart3,
  CheckCircle2,
  Compass,
  MapPin,
  Target,
  TrendingUp,
  Trophy,
  Users,
} from 'lucide-react';
import {
  getDashboardData,
  isUserFullTimerOrLeader,
  listEventParticipationSnapshotFs,
  listTeamProductivityDataFs,
  subscribeDashboardData,
  TeamProductivityDataset,
} from '../lib/firestoreStore';
import {
  CoachingPriority,
  CoachingScope,
  evaluateMemberPerformanceCoaching,
  listCoachingTargetMembers,
  PerformanceBand,
} from '../lib/performanceCoach';
import { BtlEvent, DbUser, EventAttendanceItem, NavPage } from '../types';
import { EventPerformanceLeaderboard } from './EventPerformanceLeaderboard';
import {
  MemberActivityInspectorModal,
  MemberActivityRecord,
} from './MemberActivityInspectorModal';
import { TeamProductivityHeatmap } from './TeamProductivityHeatmap';

export type BoardTab = 'rankings' | 'heatmap' | 'scorecards' | 'instructions';

interface LeadershipBoardViewProps {
  currentUser: DbUser;
  onNavigate: (page: NavPage, eventId?: string) => void;
  initialTab?: BoardTab;
  hideOperationalLinks?: boolean;
}

type PodiumScope = 'week' | 'all';

interface PodiumEntry extends MemberActivityRecord {
  compositeScore: number;
}

export const LeadershipBoardView: React.FC<LeadershipBoardViewProps> = ({
  currentUser,
  onNavigate,
  initialTab = 'rankings',
  hideOperationalLinks = false,
}) => {
  const isFullTimer = isUserFullTimerOrLeader(currentUser);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [boardTab, setBoardTab] = useState<BoardTab>(initialTab);
  const [podiumScope, setPodiumScope] = useState<PodiumScope>('week');
  const [coachingScope, setCoachingScope] = useState<CoachingScope>('week');
  const [coachTargetKey, setCoachTargetKey] = useState<string>('');
  const [inspectedPodiumMember, setInspectedPodiumMember] = useState<MemberActivityRecord | null>(null);

  const [participationSnapshot, setParticipationSnapshot] = useState<{
    attendance: EventAttendanceItem[];
    teamMembers: { eventId: string; memberName: string; roleInEvent: string }[];
  }>({ attendance: [], teamMembers: [] });

  const [productivityData, setProductivityData] = useState<TeamProductivityDataset | null>(null);
  const [heatmapLoading, setHeatmapLoading] = useState(false);
  const [selectedMemberName, setSelectedMemberName] = useState('');

  useEffect(() => {
    setBoardTab(initialTab);
  }, [initialTab]);

  const loadBoard = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await getDashboardData();
      setData(res);
      const ids = ((res?.leaderboardSource?.allEvents || []) as BtlEvent[]).map((e) => e.id);
      if (ids.length > 0) {
        const snap = await listEventParticipationSnapshotFs(ids).catch(() => ({
          attendance: [] as EventAttendanceItem[],
          teamMembers: [] as { eventId: string; memberName: string; roleInEvent: string }[],
        }));
        setParticipationSnapshot(snap);
      }
    } catch (err: any) {
      setError(err?.message || 'Unable to load leader board metrics.');
    } finally {
      setLoading(false);
    }
  };

  const loadHeatmap = async () => {
    setHeatmapLoading(true);
    try {
      const ds = await listTeamProductivityDataFs(currentUser);
      setProductivityData(ds);
      if (!selectedMemberName && ds.directoryMembers.length > 0) {
        setSelectedMemberName(ds.directoryMembers[0].name);
      }
    } catch {
      // handled cleanly by empty state
    } finally {
      setHeatmapLoading(false);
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
        setError(err?.message || 'Unable to sync leader board.');
        setLoading(false);
      }
    );
    return unsub;
  }, []);

  const eventIdsKey = ((data?.leaderboardSource?.allEvents || []) as BtlEvent[])
    .map((e) => e.id)
    .join(',');

  useEffect(() => {
    if (!eventIdsKey) {
      setParticipationSnapshot({ attendance: [], teamMembers: [] });
      return;
    }
    let cancelled = false;
    const ids = eventIdsKey.split(',').filter(Boolean);
    listEventParticipationSnapshotFs(ids)
      .then((snap) => {
        if (!cancelled) setParticipationSnapshot(snap);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [eventIdsKey]);

  useEffect(() => {
    if (boardTab === 'heatmap' && !productivityData && !heatmapLoading) {
      loadHeatmap();
    }
  }, [boardTab]);

  // Compute Top-3 Podium cleanly from the shared leaderboardSource
  const topPodium = useMemo<PodiumEntry[]>(() => {
    const src = data?.leaderboardSource;
    if (!src) return [];

    const eventsPool: BtlEvent[] = podiumScope === 'week' ? src.weekEvents || [] : src.allEvents || [];
    const scopedIds = new Set(eventsPool.map((e) => e.id));
    const eventById = new Map<string, BtlEvent>((src.allEvents || []).map((e: BtlEvent) => [e.id, e]));

    const memberMap = new Map<
      string,
      { name: string; uid: string | null; memberTier: 'Full-Timer' | 'Intern'; region: string }
    >();

    const register = (
      rawName: string | null | undefined,
      opts?: { uid?: string | null; tierHint?: 'Full-Timer' | 'Intern'; region?: string; roleHint?: string }
    ) => {
      const clean = String(rawName || '').trim();
      if (!clean) return;
      const key = clean.toLowerCase();
      const existing = memberMap.get(key);
      const tier: 'Full-Timer' | 'Intern' =
        opts?.tierHint ||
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
        if (opts?.tierHint) existing.memberTier = opts.tierHint;
        if (opts?.region) existing.region = opts.region;
      }
    };

    for (const d of src.memberDirectory || []) {
      register(d.name, { uid: d.uid, tierHint: d.memberTier, region: d.region });
    }
    for (const ev of eventsPool) {
      if (ev.teamLeaderName) register(ev.teamLeaderName, { roleHint: 'POC' });
      if (ev.pocName) register(ev.pocName, { roleHint: 'POC' });
      if (Array.isArray(ev.assignedMemberNames)) {
        for (const nm of ev.assignedMemberNames) register(nm, { roleHint: 'Field' });
      }
    }
    for (const tm of participationSnapshot.teamMembers || []) {
      if (podiumScope === 'all' || scopedIds.has(tm.eventId)) {
        register(tm.memberName, { roleHint: tm.roleInEvent });
      }
    }
    for (const att of participationSnapshot.attendance || []) {
      if (podiumScope === 'all' || scopedIds.has(att.eventId)) {
        register(att.memberName, { roleHint: att.roleInEvent });
      }
    }

    const scopedSales = (src.sales || []).filter((s: any) =>
      podiumScope === 'week' ? s.inActiveWeek || scopedIds.has(s.eventId) : true
    );
    const scopedFeedback = (src.feedback || []).filter((f: any) =>
      podiumScope === 'week' ? f.inActiveWeek || scopedIds.has(f.eventId) : true
    );
    const scopedLeads = (src.leads || []).filter((l: any) =>
      podiumScope === 'week' ? l.inActiveWeek || scopedIds.has(l.eventId) : true
    );
    const scopedCoupons = (src.coupons || []).filter((c: any) =>
      podiumScope === 'week' ? c.inActiveWeek || scopedIds.has(c.eventId) : true
    );
    const scopedRecharges = (src.recharges || []).filter((r: any) =>
      podiumScope === 'week' ? r.inActiveWeek || scopedIds.has(r.eventId) : true
    );
    const scopedMedia = (src.media || []).filter((m: any) =>
      podiumScope === 'week' ? m.inActiveWeek || scopedIds.has(m.eventId) : true
    );

    const rows: PodiumEntry[] = [];
    for (const [key, prof] of memberMap.entries()) {
      const evIds = new Set<string>();
      for (const ev of eventsPool) {
        const isLead =
          String(ev.teamLeaderName || '').trim().toLowerCase() === key ||
          String(ev.pocName || '').trim().toLowerCase() === key;
        const isAssigned =
          Array.isArray(ev.assignedMemberNames) &&
          ev.assignedMemberNames.some((n) => String(n || '').trim().toLowerCase() === key);
        if (isLead || isAssigned) evIds.add(ev.id);
      }
      let checkIns = 0;
      let lateIns = 0;
      for (const att of participationSnapshot.attendance || []) {
        if (podiumScope === 'week' && !scopedIds.has(att.eventId)) continue;
        if (att.memberName.trim().toLowerCase() === key) {
          evIds.add(att.eventId);
          if (att.status === 'Present') checkIns += 1;
          if (att.status === 'Late') {
            checkIns += 1;
            lateIns += 1;
          }
        }
      }

      const belongs = (item: any, fallbackPoc: boolean): boolean => {
        const actor = String(item.actorName || '').trim().toLowerCase();
        if (item.hasExplicitActorName && actor) return actor === key;
        if (item.isDemo) {
          if (actor && actor === key) return true;
          if (fallbackPoc) {
            const ev = eventById.get(item.eventId);
            const owner = String(ev?.pocName || ev?.teamLeaderName || '').trim().toLowerCase();
            return Boolean(owner && owner === key);
          }
          return false;
        }
        if (prof.uid && item.actorUid === prof.uid) return true;
        return Boolean(actor && actor === key);
      };

      const mSales = scopedSales.filter((s: any) => belongs(s, true));
      const mFeedback = scopedFeedback.filter((f: any) => belongs(f, true));
      const mLeads = scopedLeads.filter((l: any) => belongs(l, false));
      const mCoupons = scopedCoupons.filter((c: any) => belongs(c, false));
      const mRecharges = scopedRecharges.filter((r: any) => belongs(r, false));
      const mMedia = scopedMedia.filter((m: any) => belongs(m, false));

      for (const r of [...mSales, ...mFeedback, ...mLeads, ...mCoupons, ...mRecharges, ...mMedia]) {
        if (r.eventId) evIds.add(r.eventId);
      }

      const salesRevenue = mSales.reduce((s: number, x: any) => s + Number(x.totalRevenue || 0), 0);
      const unitsSold = mSales
        .filter((x: any) => x.recordType !== 'sampling')
        .reduce((s: number, x: any) => s + Number(x.unitsSold || 0), 0);
      const feedbackCount = mFeedback.length;
      const positiveFeedback = mFeedback.filter((f: any) => f.sentiment === 'Positive').length;
      const negativeFeedback = mFeedback.filter((f: any) => f.sentiment === 'Negative').length;
      const neutralFeedback = Math.max(0, feedbackCount - positiveFeedback - negativeFeedback);
      const leadsCount = mLeads.length;
      const couponsCount = mCoupons.reduce((s: number, c: any) => s + Number(c.couponsCount || 0), 0);
      const rechargesCount = mRecharges.filter(
        (r: any) => Boolean(r.recharged) || Number(r.rechargeAmount || 0) > 0
      ).length;
      const appInstallsCount = mRecharges.filter((r: any) => Boolean(r.appInstalled)).length;
      const rechargeAmount = mRecharges.reduce((s: number, r: any) => s + Number(r.rechargeAmount || 0), 0);
      const mediaCount = mMedia.length;
      const participatedEvents = Array.from(evIds)
        .map((id) => eventById.get(id))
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

      rows.push({
        name: prof.name,
        uid: prof.uid,
        memberTier: prof.memberTier,
        region: prof.region,
        scopeLabel: podiumScope === 'week' ? 'Current Week' : 'All Time',
        salesRevenue,
        unitsSold,
        feedbackCount,
        positiveFeedback,
        negativeFeedback,
        neutralFeedback,
        leadsCount,
        couponsCount,
        rechargesCount,
        appInstallsCount,
        rechargeAmount,
        mediaCount,
        eventsParticipated: participatedEvents.length,
        attendanceDaysPresent: checkIns,
        attendanceDaysLate: lateIns,
        participatedEvents,
        recentRecharges: mRecharges.map((r: any) => {
          const ev = eventById.get(r.eventId);
          return {
            id: r.id,
            eventCode: ev?.eventCode,
            eventName: ev?.name,
            customerName: r.customerName || 'App Subscriber',
            mobileMasked: r.mobileMasked || '',
            rechargeAmount: Number(r.rechargeAmount || 0),
            appInstalled: Boolean(r.appInstalled),
            recharged: Boolean(r.recharged),
            date: String(r.date || '').slice(0, 10),
          };
        }),
        recentLeads: mLeads.map((l: any) => {
          const ev = eventById.get(l.eventId);
          return {
            id: l.id,
            eventCode: ev?.eventCode,
            eventName: ev?.name,
            leadName: l.leadName || 'Walk-in Visitor',
            leadType: l.leadType || 'Consumer Subscription',
            mobileMasked: l.mobileMasked || '',
            interestedProducts: l.interestedProducts || '',
            status: l.status || 'New',
            date: String(l.date || '').slice(0, 10),
          };
        }),
        recentFeedbacks: mFeedback.map((f: any) => {
          const ev = eventById.get(f.eventId);
          return {
            id: f.id,
            eventCode: ev?.eventCode,
            eventName: ev?.name,
            feedbackCode: f.feedbackCode,
            customerName: f.customerName || 'Walk-in Customer',
            sentiment: f.sentiment || 'Positive',
            product: f.product || '',
            feedbackText: f.feedbackText || '',
            date: String(f.feedbackDate || '').slice(0, 10),
          };
        }),
        compositeScore:
          salesRevenue * 0.45 +
          (feedbackCount + leadsCount) * 350 +
          (participatedEvents.length * 2 + checkIns) * 250,
      });
    }

    return rows
      .sort(
        (a, b) =>
          b.compositeScore - a.compositeScore ||
          b.salesRevenue - a.salesRevenue ||
          b.feedbackCount - a.feedbackCount ||
          a.name.localeCompare(b.name)
      )
      .slice(0, 3);
  }, [data, participationSnapshot, podiumScope]);

  const coachingRoster = useMemo(() => {
    return listCoachingTargetMembers(data?.leaderboardSource, participationSnapshot, coachingScope);
  }, [data, participationSnapshot, coachingScope]);

  useEffect(() => {
    if (!isFullTimer) return;
    if (!coachTargetKey && coachingRoster.length > 0) {
      const firstIntern = coachingRoster.find((m) => m.memberTier === 'Intern');
      setCoachTargetKey((firstIntern || coachingRoster[0]).name);
    }
  }, [isFullTimer, coachTargetKey, coachingRoster]);

  const selfCoachingReport = useMemo(() => {
    if (!data?.leaderboardSource) return null;
    return evaluateMemberPerformanceCoaching(
      data.leaderboardSource,
      participationSnapshot,
      currentUser,
      coachingScope
    );
  }, [data, participationSnapshot, currentUser, coachingScope]);

  const inspectedReport = useMemo(() => {
    if (!data?.leaderboardSource) return null;
    if (!isFullTimer) return selfCoachingReport;
    const picked = coachingRoster.find(
      (m) => m.name.toLowerCase() === coachTargetKey.trim().toLowerCase()
    );
    if (!picked) return selfCoachingReport;
    return evaluateMemberPerformanceCoaching(
      data.leaderboardSource,
      participationSnapshot,
      {
        uid: picked.uid || '',
        name: picked.name,
        memberTier: picked.memberTier,
        region: picked.region,
      },
      coachingScope
    );
  }, [data, participationSnapshot, isFullTimer, selfCoachingReport, coachingRoster, coachTargetKey, currentUser, coachingScope]);

  const bandTheme = (band: PerformanceBand) => {
    switch (band) {
      case 'TOP_PERFORMER':
        return {
          wrap: 'border-[#BBF7D0] bg-[#F0FDF4]',
          badge: 'bg-[#166534] text-white',
        };
      case 'ON_TRACK':
        return {
          wrap: 'border-[#D7E2D8] bg-[#FAFDFB]',
          badge: 'bg-[#0F766E] text-white',
        };
      case 'NEEDS_IMPROVEMENT':
        return {
          wrap: 'border-[#FDE68A] bg-[#FFFBEB]',
          badge: 'bg-[#B45309] text-white',
        };
      case 'CRITICAL_BOOST':
        return {
          wrap: 'border-[#FECACA] bg-[#FEF2F2]',
          badge: 'bg-[#B91C1C] text-white',
        };
    }
  };

  const priorityStyle = (priority: CoachingPriority) => {
    switch (priority) {
      case 'URGENT':
        return {
          card: 'border-[#FECACA] bg-[#FEF2F2]/70',
          tag: 'bg-[#DC2626] text-white',
          label: 'Urgent Action',
        };
      case 'IMPROVE':
        return {
          card: 'border-[#FDE68A] bg-[#FFFBEB]/80',
          tag: 'bg-[#D97706] text-white',
          label: 'Needs Focus',
        };
      case 'STRENGTH':
        return {
          card: 'border-[#BBF7D0] bg-[#F0FDF4]/70',
          tag: 'bg-[#166534] text-white',
          label: 'Doing Well',
        };
    }
  };

  if (loading && !data) {
    return (
      <div className="space-y-5">
        <div className="h-44 bg-[#0F3D22]/15 rounded-xl animate-pulse" />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-36 bg-white border border-[#E2EAE3] rounded-xl animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="bg-white border border-[#FECACA] rounded-xl p-6 text-xs text-[#991B1B] flex items-center justify-between">
        <span>{error}</span>
        <button
          type="button"
          onClick={loadBoard}
          className="px-4 py-2 bg-[#166534] text-white rounded-lg font-medium cursor-pointer"
        >
          Retry
        </button>
      </div>
    );
  }

  const selfActionCount =
    (selfCoachingReport?.urgentCount || 0) + (selfCoachingReport?.improveCount || 0);

  return (
    <div className="space-y-6">
      {/* Board Sub-Navigation Tabs */}
      <div className="bg-white border border-[#E2EAE3] rounded-xl p-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1 overflow-x-auto max-w-full">
          {[
            { id: 'rankings', label: 'Team Rankings & Podium', icon: Trophy },
            { id: 'instructions', label: 'Performance Instructions', icon: Target, badge: selfActionCount },
            { id: 'heatmap', label: 'Member Productivity Heatmap', icon: BarChart3 },
            { id: 'scorecards', label: 'Hub & POC Scorecards', icon: MapPin },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = boardTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setBoardTab(tab.id as BoardTab)}
                className={`flex items-center gap-2 px-3.5 py-2 min-h-[40px] sm:min-h-0 rounded-lg text-xs font-medium cursor-pointer whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-[#166534] text-white font-semibold'
                    : 'text-[#526658] hover:bg-[#F3F7F4] hover:text-[#111C14]'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{tab.label}</span>
                {typeof tab.badge === 'number' && tab.badge > 0 && (
                  <span
                    className={`px-1.5 py-0.5 rounded-md font-mono text-[10px] font-bold ${
                      active ? 'bg-white text-[#166534]' : 'bg-[#FEF3C7] text-[#92400E]'
                    }`}
                  >
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {boardTab === 'rankings' && (
            <div className="flex items-center gap-1 p-1 bg-[#F3F7F4] border border-[#E2EAE3] rounded-lg">
              {(
                [
                  { id: 'week', label: 'Podium: This Week' },
                  { id: 'all', label: 'Podium: All Time' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setPodiumScope(opt.id)}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap ${
                    podiumScope === opt.id
                      ? 'bg-white text-[#166534] shadow-xs font-semibold'
                      : 'text-[#526658] hover:text-[#111C14]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}
          {!hideOperationalLinks && (
            <button
              type="button"
              onClick={() => onNavigate('recce', isFullTimer ? 'approvals' : 'add')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#166534] bg-[#F0F7F2] text-xs font-medium text-[#166534] hover:bg-[#DCFCE7] cursor-pointer whitespace-nowrap"
            >
              <Compass className="w-3.5 h-3.5 shrink-0" />
              {isFullTimer ? 'BTL Recce Approvals & Map' : 'BTL Recce Data Collection'}
            </button>
          )}
        </div>
      </div>

      {/* Tab 1: Podium + Full Leaderboard */}
      {boardTab === 'rankings' && (
        <div className="space-y-6">
          {/* Personal Standing & Coaching Alert Banner */}
          {selfCoachingReport && (
            <div
              className={`rounded-xl border p-4 flex flex-col md:flex-row md:items-center justify-between gap-4 ${
                bandTheme(selfCoachingReport.band).wrap
              }`}
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`px-2 py-0.5 rounded-md text-[10px] font-semibold uppercase tracking-wide ${
                      bandTheme(selfCoachingReport.band).badge
                    }`}
                  >
                    {selfCoachingReport.bandLabel}
                  </span>
                  <span className="text-xs font-semibold text-[#111C14]">
                    Your Standing: Rank #{selfCoachingReport.member.rank} of{' '}
                    {selfCoachingReport.member.totalMembers}
                  </span>
                  <span className="text-[11px] font-mono text-[#526658]">
                    · Feedback {selfCoachingReport.member.feedbackCount}/
                    {selfCoachingReport.benchmarks.feedbackTarget} · Sales INR{' '}
                    {selfCoachingReport.member.salesRevenue.toLocaleString('en-IN')}
                  </span>
                </div>
                <p className="text-xs text-[#374B3D]">
                  {selfCoachingReport.instructions[0]?.title || selfCoachingReport.headline} —{' '}
                  {selfCoachingReport.instructions[0]?.metricSummary || selfCoachingReport.summary}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBoardTab('instructions')}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#166534] hover:bg-[#14532D] text-white text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
              >
                <Target className="w-3.5 h-3.5" />
                View My Performance Instructions
              </button>
            </div>
          )}

          {/* Executive Top-3 Podium */}
          <div className="bg-white border border-[#E2EAE3] rounded-xl p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Award className="w-4 h-4 text-[#166534]" />
                <h3 className="text-sm font-semibold text-[#111C14]">
                  Top 3 Leader Board ({podiumScope === 'week' ? 'Current Week' : 'All Time'})
                </h3>
              </div>
              <span className="text-[11px] text-[#6B7F71]">
                Weighted across Sales, Feedback &amp; Participation
              </span>
            </div>

            {topPodium.length === 0 ? (
              <div className="p-6 border border-dashed border-[#E2EAE3] rounded-lg text-center text-xs text-[#6B7F71]">
                No performer standings recorded for this scope yet. Switch podium scope to All Time or log field outputs.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {topPodium.map((member, index) => {
                  const isFirst = index === 0;
                  return (
                    <button
                      type="button"
                      key={member.name}
                      onClick={() => setInspectedPodiumMember(member)}
                      className={`text-left rounded-xl p-4 border flex flex-col justify-between gap-3 cursor-pointer transition-colors ${
                        isFirst
                          ? 'border-[#EAB308] bg-[#FFFDF2] hover:border-[#CA8A04]'
                          : 'border-[#E2EAE3] bg-[#FAFDFB] hover:border-[#166534]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2 w-full">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span
                              className={`w-7 h-7 rounded-lg flex items-center justify-center font-mono font-bold text-xs shrink-0 ${
                                isFirst
                                  ? 'bg-[#FACC15] text-[#111C14]'
                                  : 'bg-[#0F3D22] text-white'
                              }`}
                            >
                              #{index + 1}
                            </span>
                            <div className="min-w-0">
                              <div className="font-semibold text-sm text-[#111C14] truncate">
                                {member.name}
                              </div>
                              <div className="text-[11px] text-[#526658]">
                                {member.memberTier === 'Full-Timer'
                                  ? 'Marketing Executive'
                                  : 'Intern'}{' '}
                                · {member.region}
                              </div>
                            </div>
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="text-[10px] text-[#6B7F71]">Sales Revenue</div>
                          <div className="font-mono font-bold text-sm text-[#166534] tabular-nums">
                            INR {member.salesRevenue.toLocaleString('en-IN')}
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-4 gap-2 pt-3 border-t border-[#E2EAE3] text-[11px] w-full">
                        <div>
                          <div className="text-[#6B7F71]">Events</div>
                          <div className="font-mono font-semibold text-[#111C14] tabular-nums">
                            {member.eventsParticipated}
                          </div>
                        </div>
                        <div>
                          <div className="text-[#6B7F71]">Recharges</div>
                          <div className="font-mono font-semibold text-[#166534] tabular-nums">
                            {member.rechargesCount}
                          </div>
                        </div>
                        <div>
                          <div className="text-[#6B7F71]">Leads</div>
                          <div className="font-mono font-semibold text-[#111C14] tabular-nums">
                            {member.leadsCount}
                          </div>
                        </div>
                        <div>
                          <div className="text-[#6B7F71]">Feedback</div>
                          <div className="font-mono font-semibold text-[#111C14] tabular-nums">
                            {member.feedbackCount}
                          </div>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Interactive Full Leaderboard */}
          <EventPerformanceLeaderboard
            source={data?.leaderboardSource}
            participationSnapshot={participationSnapshot}
            activeWeekLabel={data?.activeWeek?.label}
            onNavigate={onNavigate}
            hideOperationalLinks={hideOperationalLinks}
          />
        </div>
      )}

      {/* Tab 2: Performance-Based Coaching Instructions */}
      {boardTab === 'instructions' && inspectedReport && (
        <div className="space-y-5">
          {/* Controls Row */}
          <div className="bg-white border border-[#E2EAE3] rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-[#111C14] flex items-center gap-2">
                <Target className="w-4 h-4 text-[#166534]" />
                Performance-Based Field Instructions
              </h3>
              <p className="text-xs text-[#526658] mt-0.5">
                Live coaching actions tailored from collected feedback, sales conversion, app installs, coupons, and attendance.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 p-1 bg-[#F3F7F4] border border-[#E2EAE3] rounded-lg">
                {(
                  [
                    { id: 'week', label: 'This Week' },
                    { id: 'all', label: 'All Time' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setCoachingScope(opt.id)}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap ${
                      coachingScope === opt.id
                        ? 'bg-white text-[#166534] shadow-xs font-semibold'
                        : 'text-[#526658] hover:text-[#111C14]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {isFullTimer && coachingRoster.length > 0 && (
                <div className="flex items-center gap-2">
                  <select
                    value={coachTargetKey}
                    onChange={(e) => setCoachTargetKey(e.target.value)}
                    className="px-3 py-1.5 border border-[#D7E2D8] rounded-lg bg-white text-xs text-[#111C14] font-medium focus:outline-none focus:border-[#166534]"
                  >
                    {coachingRoster.map((m) => (
                      <option key={m.name} value={m.name}>
                        {m.name} ({m.memberTier} · #{m.rank})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => setCoachTargetKey(currentUser.name)}
                    className="px-2.5 py-1.5 border border-[#D7E2D8] rounded-lg text-xs font-medium text-[#166534] hover:bg-[#F3F7F4] cursor-pointer whitespace-nowrap"
                  >
                    My Own
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Performance Summary Banner */}
          <div
            className={`rounded-xl border p-5 space-y-4 ${
              bandTheme(inspectedReport.band).wrap
            }`}
          >
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold uppercase tracking-wide ${
                      bandTheme(inspectedReport.band).badge
                    }`}
                  >
                    {inspectedReport.bandLabel}
                  </span>
                  <span className="text-sm font-bold text-[#111C14]">
                    {inspectedReport.member.name}
                  </span>
                  <span className="text-xs text-[#526658]">
                    ({inspectedReport.member.memberTier} · {inspectedReport.member.region})
                  </span>
                </div>
                <h4 className="text-base font-bold text-[#111C14] pt-1">
                  {inspectedReport.headline}
                </h4>
                <p className="text-xs text-[#374B3D] leading-relaxed">
                  {inspectedReport.summary}
                </p>
              </div>

              <div className="flex items-center gap-3 shrink-0 bg-white/80 border border-[#E2EAE3] rounded-xl px-4 py-2.5">
                <div className="text-center">
                  <div className="text-[10px] text-[#6B7F71] uppercase">Overall Rank</div>
                  <div className="font-mono font-bold text-lg text-[#166534] tabular-nums">
                    #{inspectedReport.member.rank}
                    <span className="text-xs font-normal text-[#6B7F71]">
                      /{inspectedReport.member.totalMembers}
                    </span>
                  </div>
                </div>
                <div className="w-px h-8 bg-[#E2EAE3]" />
                <div className="text-center">
                  <div className="text-[10px] text-[#6B7F71] uppercase">
                    {inspectedReport.member.memberTier} Rank
                  </div>
                  <div className="font-mono font-bold text-lg text-[#111C14] tabular-nums">
                    #{inspectedReport.member.tierRank}
                    <span className="text-xs font-normal text-[#6B7F71]">
                      /{inspectedReport.member.tierTotal}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* 4 KPI vs Target Gauges */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
              {[
                {
                  label: 'Feedback Collected',
                  actual: inspectedReport.member.feedbackCount,
                  target: inspectedReport.benchmarks.feedbackTarget,
                  display: `${inspectedReport.member.feedbackCount} / ${inspectedReport.benchmarks.feedbackTarget}`,
                  sub: `Team avg: ${inspectedReport.benchmarks.avgFeedback}`,
                },
                {
                  label: 'Promotional Sales',
                  actual: inspectedReport.member.salesRevenue,
                  target: inspectedReport.benchmarks.salesTarget,
                  display: `INR ${inspectedReport.member.salesRevenue.toLocaleString('en-IN')}`,
                  sub: `Target: INR ${inspectedReport.benchmarks.salesTarget.toLocaleString('en-IN')}`,
                },
                {
                  label: 'Coupons & App Installs',
                  actual:
                    inspectedReport.member.couponsCount +
                    inspectedReport.member.appInstallsCount,
                  target:
                    inspectedReport.benchmarks.couponsTarget +
                    inspectedReport.benchmarks.installsTarget,
                  display: `${inspectedReport.member.appInstallsCount} app · ${inspectedReport.member.couponsCount} cpn`,
                  sub: `Target: ${inspectedReport.benchmarks.installsTarget} app + ${inspectedReport.benchmarks.couponsTarget} cpn`,
                },
                {
                  label: 'Events & Check-Ins',
                  actual:
                    inspectedReport.member.eventsParticipated +
                    inspectedReport.member.attendanceDaysPresent,
                  target: Math.max(2, inspectedReport.benchmarks.eventsTarget * 2),
                  display: `${inspectedReport.member.eventsParticipated} evt · ${inspectedReport.member.attendanceDaysPresent} chk`,
                  sub:
                    inspectedReport.member.attendanceDaysLate > 0
                      ? `${inspectedReport.member.attendanceDaysLate} late check-in(s)`
                      : 'On-time attendance tracked',
                },
              ].map((kpi) => {
                const pct = Math.min(
                  100,
                  Math.round((kpi.actual / Math.max(1, kpi.target)) * 100)
                );
                const met = pct >= 100;
                return (
                  <div
                    key={kpi.label}
                    className="bg-white border border-[#E2EAE3] rounded-xl p-3 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-medium text-[#526658]">{kpi.label}</span>
                      <span
                        className={`font-mono font-semibold ${
                          met ? 'text-[#166534]' : 'text-[#B45309]'
                        }`}
                      >
                        {pct}%
                      </span>
                    </div>
                    <div className="font-mono font-bold text-sm text-[#111C14] tabular-nums">
                      {kpi.display}
                    </div>
                    <div className="h-1.5 bg-[#E2EAE3] rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${
                          met ? 'bg-[#166534]' : pct >= 50 ? 'bg-[#D97706]' : 'bg-[#DC2626]'
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <div className="text-[10px] text-[#6B7F71]">{kpi.sub}</div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Prioritized Instruction Cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {inspectedReport.instructions.map((item) => {
              const st = priorityStyle(item.priority);
              return (
                <div
                  key={item.id}
                  className={`rounded-xl border p-4 flex flex-col justify-between gap-3 ${st.card}`}
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-semibold uppercase tracking-wide ${st.tag}`}
                        >
                          {st.label}
                        </span>
                        <span className="text-[11px] font-semibold text-[#526658]">
                          {item.area}
                        </span>
                      </div>
                      {item.priority === 'URGENT' ? (
                        <AlertTriangle className="w-4 h-4 text-[#DC2626] shrink-0" />
                      ) : item.priority === 'IMPROVE' ? (
                        <TrendingUp className="w-4 h-4 text-[#D97706] shrink-0" />
                      ) : (
                        <CheckCircle2 className="w-4 h-4 text-[#166534] shrink-0" />
                      )}
                    </div>

                    <h4 className="text-sm font-bold text-[#111C14]">{item.title}</h4>
                    <div className="text-[11px] font-mono text-[#526658]">
                      {item.metricSummary}
                    </div>
                    <p className="text-xs text-[#2B3D30] leading-relaxed">
                      {item.instruction}
                    </p>
                  </div>

                  {!hideOperationalLinks && (
                    <div className="pt-2 border-t border-black/5 flex items-center justify-end">
                      <button
                        type="button"
                        onClick={() => onNavigate(item.targetPage, item.targetSection)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-[#D7E2D8] hover:border-[#166534] text-xs font-semibold text-[#166534] cursor-pointer transition-colors"
                      >
                        <span>{item.actionLabel}</span>
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Tab 3: Member Productivity Heatmap */}
      {boardTab === 'heatmap' && (
        <TeamProductivityHeatmap
          dataset={productivityData}
          loading={heatmapLoading}
          selectedMemberName={selectedMemberName}
          onSelectMember={setSelectedMemberName}
          onRefresh={loadHeatmap}
        />
      )}

      {/* Tab 4: Hub & POC Scorecards */}
      {boardTab === 'scorecards' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 text-xs">
          {/* Hub / Location Scorecard */}
          <div className="bg-white border border-[#E2EAE3] rounded-xl overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-[#E2EAE3] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <MapPin className="w-4 h-4 text-[#166534]" />
                <h3 className="text-sm font-semibold text-[#111C14]">Hub &amp; Zone Scorecard</h3>
              </div>
              <span className="font-mono text-[11px] text-[#6B7F71]">
                {(data?.locationPerformance || []).length} zone(s)
              </span>
            </div>
            {!data?.locationPerformance || data.locationPerformance.length === 0 ? (
              <div className="p-6 text-[#526658]">No zone performance logged this week yet.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left">
                  <thead className="bg-[#F8FAF8] text-[#526658] border-b border-[#E2EAE3]">
                    <tr>
                      <th className="py-2.5 px-4 font-medium">Location / Zone</th>
                      <th className="py-2.5 px-3 font-medium text-right">Events</th>
                      <th className="py-2.5 px-3 font-medium text-right">Footfall</th>
                      <th className="py-2.5 px-4 font-medium text-right">Revenue</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2EAE3]">
                    {data.locationPerformance.map((loc: any) => (
                      <tr key={loc.location} className="hover:bg-[#FAFDFB]">
                        <td className="py-2.5 px-4 font-medium text-[#111C14]">{loc.location}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#526658]">
                          {loc.events}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#111C14]">
                          {Number(loc.footfall || 0).toLocaleString('en-IN')}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-[#166534]">
                          INR {Number(loc.revenue || 0).toLocaleString('en-IN')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* POC Execution Scorecard */}
          <div className="bg-white border border-[#E2EAE3] rounded-xl overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-[#E2EAE3] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-[#166534]" />
                <h3 className="text-sm font-semibold text-[#111C14]">POC Execution Scorecard</h3>
              </div>
              <span className="font-mono text-[11px] text-[#6B7F71]">
                {(data?.teamExecution || []).length} POC(s)
              </span>
            </div>
            {!data?.teamExecution || data.teamExecution.length === 0 ? (
              <div className="p-6 text-[#526658]">No POC execution records logged this week yet.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left">
                  <thead className="bg-[#F8FAF8] text-[#526658] border-b border-[#E2EAE3]">
                    <tr>
                      <th className="py-2.5 px-4 font-medium">POC Name</th>
                      <th className="py-2.5 px-3 font-medium text-right">Events</th>
                      <th className="py-2.5 px-3 font-medium text-right">Done</th>
                      <th className="py-2.5 px-3 font-medium text-right">Footfall</th>
                      <th className="py-2.5 px-4 font-medium text-right">Samples</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2EAE3]">
                    {data.teamExecution.map((poc: any) => (
                      <tr key={poc.leader} className="hover:bg-[#FAFDFB]">
                        <td className="py-2.5 px-4 font-medium text-[#111C14]">{poc.leader}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#526658]">
                          {poc.events}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#166534] font-semibold">
                          {poc.completed}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#111C14]">
                          {Number(poc.footfall || 0).toLocaleString('en-IN')}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[#526658]">
                          {Number(poc.samples || 0).toLocaleString('en-IN')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
      <MemberActivityInspectorModal
        member={inspectedPodiumMember}
        onClose={() => setInspectedPodiumMember(null)}
        onNavigate={onNavigate}
        hideOperationalLinks={hideOperationalLinks}
      />
    </div>
  );
};
