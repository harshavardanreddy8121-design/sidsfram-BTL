import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Users } from 'lucide-react';
import { BtlEvent, EventAttendanceItem, NavPage } from '../types';

export type LeaderboardScope = 'week' | 'all';
export type LeaderboardTierFilter = 'all' | 'Full-Timer' | 'Intern';
export type LeaderboardSortKey = 'overall' | 'sales' | 'feedback' | 'participation';

interface LeaderboardMemberProfile {
  uid: string | null;
  name: string;
  roleName: string;
  memberTier: 'Full-Timer' | 'Intern';
  region: string;
}

interface LeaderboardSourcePayload {
  memberDirectory?: LeaderboardMemberProfile[];
  weekEventIds?: string[];
  allEvents?: BtlEvent[];
  weekEvents?: BtlEvent[];
  sales?: any[];
  feedback?: any[];
  coupons?: any[];
  recharges?: any[];
  media?: any[];
}

interface EventPerformanceLeaderboardProps {
  source: LeaderboardSourcePayload | undefined;
  participationSnapshot: {
    attendance: EventAttendanceItem[];
    teamMembers: { eventId: string; memberName: string; roleInEvent: string }[];
  };
  activeWeekLabel?: string;
  onNavigate: (page: NavPage, eventId?: string) => void;
}

interface RankedMemberRow {
  name: string;
  uid: string | null;
  memberTier: 'Full-Timer' | 'Intern';
  region: string;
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
  rechargeAmount: number;
  mediaCount: number;
  participatedEvents: { id: string; eventCode: string; name: string; eventDate: string; status: string }[];
  compositeScore: number;
}

export const EventPerformanceLeaderboard: React.FC<EventPerformanceLeaderboardProps> = ({
  source,
  participationSnapshot,
  activeWeekLabel,
  onNavigate,
}) => {
  const [scope, setScope] = useState<LeaderboardScope>('week');
  const [tierFilter, setTierFilter] = useState<LeaderboardTierFilter>('all');
  const [sortBy, setSortBy] = useState<LeaderboardSortKey>('overall');
  const [expandedMember, setExpandedMember] = useState<string | null>(null);

  const rankedMembers = useMemo<RankedMemberRow[]>(() => {
    if (!source) return [];

    const eventsPool: BtlEvent[] = scope === 'week' ? source.weekEvents || [] : source.allEvents || [];
    const scopedEventIds = new Set(eventsPool.map((e) => e.id));
    const eventById = new Map<string, BtlEvent>(
      (source.allEvents || []).map((e) => [e.id, e])
    );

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

    // Build canonical member roster keyed by lowercase name
    const memberMap = new Map<
      string,
      {
        name: string;
        uid: string | null;
        memberTier: 'Full-Timer' | 'Intern';
        region: string;
      }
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
      registerMember(d.name, {
        uid: d.uid,
        tierHint: d.memberTier,
        region: d.region,
      });
    }

    for (const ev of eventsPool) {
      if (ev.teamLeaderName) registerMember(ev.teamLeaderName, { roleHint: 'POC / Event Lead' });
      if (ev.pocName) registerMember(ev.pocName, { roleHint: 'POC' });
      if (Array.isArray(ev.assignedMemberNames)) {
        for (const nm of ev.assignedMemberNames) {
          registerMember(nm, { roleHint: 'Field Member' });
        }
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

    const rows: RankedMemberRow[] = [];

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
      const rechargeAmount = memberRecharges.reduce((sum, r) => sum + Number(r.rechargeAmount || 0), 0);
      const mediaCount = memberMedia.length;

      const participatedEvents = Array.from(evIdSet)
        .map((id) => eventById.get(id))
        .filter((ev): ev is BtlEvent => Boolean(ev))
        .sort((a, b) => String(b.eventDate || '').localeCompare(String(a.eventDate || '')))
        .map((ev) => ({
          id: ev.id,
          eventCode: ev.eventCode,
          name: ev.name,
          eventDate: ev.eventDate,
          status: ev.status,
        }));

      const eventsParticipated = participatedEvents.length;

      rows.push({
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
        rechargeAmount,
        mediaCount,
        participatedEvents,
        compositeScore: 0,
      });
    }

    const filteredByTier =
      tierFilter === 'all' ? rows : rows.filter((r) => r.memberTier === tierFilter);

    // Normalize relative ranks (0..1) across the 3 requested pillars so Overall ranking is transparent & balanced
    const maxSales = Math.max(1, ...filteredByTier.map((r) => r.salesRevenue));
    const maxFeedback = Math.max(1, ...filteredByTier.map((r) => r.feedbackCount));
    const maxParticipation = Math.max(
      1,
      ...filteredByTier.map((r) => r.eventsParticipated * 2 + r.attendanceDaysPresent)
    );

    const scored = filteredByTier.map((r) => {
      const salesNorm = r.salesRevenue / maxSales;
      const fbNorm = r.feedbackCount / maxFeedback;
      const partNorm = (r.eventsParticipated * 2 + r.attendanceDaysPresent) / maxParticipation;
      return {
        ...r,
        compositeScore: salesNorm * 0.45 + fbNorm * 0.3 + partNorm * 0.25,
      };
    });

    return scored.sort((a, b) => {
      if (sortBy === 'sales') {
        return (
          b.salesRevenue - a.salesRevenue ||
          b.unitsSold - a.unitsSold ||
          b.feedbackCount - a.feedbackCount ||
          a.name.localeCompare(b.name)
        );
      }
      if (sortBy === 'feedback') {
        return (
          b.feedbackCount - a.feedbackCount ||
          b.positiveFeedback - a.positiveFeedback ||
          b.salesRevenue - a.salesRevenue ||
          a.name.localeCompare(b.name)
        );
      }
      if (sortBy === 'participation') {
        return (
          b.eventsParticipated - a.eventsParticipated ||
          b.attendanceDaysPresent - a.attendanceDaysPresent ||
          b.salesRevenue - a.salesRevenue ||
          a.name.localeCompare(b.name)
        );
      }
      return (
        b.compositeScore - a.compositeScore ||
        b.salesRevenue - a.salesRevenue ||
        b.feedbackCount - a.feedbackCount ||
        b.eventsParticipated - a.eventsParticipated ||
        a.name.localeCompare(b.name)
      );
    });
  }, [source, participationSnapshot, scope, tierFilter, sortBy]);

  const maxBarValue = useMemo(() => {
    if (rankedMembers.length === 0) return 1;
    if (sortBy === 'sales') return Math.max(1, ...rankedMembers.map((r) => r.salesRevenue));
    if (sortBy === 'feedback') return Math.max(1, ...rankedMembers.map((r) => r.feedbackCount));
    if (sortBy === 'participation') {
      return Math.max(1, ...rankedMembers.map((r) => r.eventsParticipated));
    }
    return Math.max(0.01, ...rankedMembers.map((r) => r.compositeScore));
  }, [rankedMembers, sortBy]);

  const getRowProgressPct = (row: RankedMemberRow): number => {
    const val =
      sortBy === 'sales'
        ? row.salesRevenue
        : sortBy === 'feedback'
        ? row.feedbackCount
        : sortBy === 'participation'
        ? row.eventsParticipated
        : row.compositeScore;
    if (val <= 0) return 0;
    return Math.max(6, Math.round((val / maxBarValue) * 100));
  };

  const topThree = rankedMembers.slice(0, 3);

  return (
    <div className="bg-white border border-[#E2EAE3] rounded-xl overflow-hidden text-xs">
      {/* Header Toolbar */}
      <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-[#E2EAE3] flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="space-y-0.5">
          <h3 className="text-sm font-semibold text-[#111C14]">Event Performance Leaderboard</h3>
          <div className="text-[11px] text-[#526658]">
            {scope === 'week' ? activeWeekLabel || 'Current Week' : 'All Recorded Events'}
            {' · '}
            <span className="font-mono tabular-nums">{rankedMembers.length}</span> team member(s) ranked
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Scope Switcher */}
          <div className="flex items-center gap-0.5 p-1 bg-[#EAEFEA] rounded-lg max-w-full overflow-x-auto">
            {(
              [
                { id: 'week', label: 'This Week' },
                { id: 'all', label: 'All Time' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setScope(opt.id)}
                className={`px-2.5 py-1.5 sm:py-1 min-h-[36px] sm:min-h-0 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  scope === opt.id
                    ? 'bg-white text-[#166534] shadow-xs font-semibold'
                    : 'text-[#526658] hover:text-[#111C14]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Tier Filter */}
          <div className="flex items-center gap-0.5 p-1 bg-[#F3F7F4] rounded-lg max-w-full overflow-x-auto">
            {(
              [
                { id: 'all', label: 'All Team' },
                { id: 'Full-Timer', label: 'Marketing Execs' },
                { id: 'Intern', label: 'Interns' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setTierFilter(opt.id)}
                className={`px-2.5 py-1.5 sm:py-1 min-h-[36px] sm:min-h-0 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  tierFilter === opt.id
                    ? 'bg-white text-[#166534] shadow-xs font-semibold'
                    : 'text-[#526658] hover:text-[#111C14]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Sort Criteria */}
          <div className="flex items-center gap-0.5 p-1 bg-[#F3F7F4] rounded-lg max-w-full overflow-x-auto">
            {(
              [
                { id: 'overall', label: 'Overall' },
                { id: 'sales', label: 'Total Sales' },
                { id: 'feedback', label: 'Feedback' },
                { id: 'participation', label: 'Events' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setSortBy(opt.id)}
                className={`px-2.5 py-1.5 sm:py-1 min-h-[36px] sm:min-h-0 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  sortBy === opt.id
                    ? 'bg-[#166534] text-white font-semibold'
                    : 'text-[#526658] hover:text-[#111C14]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {rankedMembers.length === 0 ? (
        <div className="p-8 text-center text-[#526658] space-y-2">
          <Users className="w-6 h-6 text-[#6B7F71] mx-auto" />
          <div>
            No team performance records found for{' '}
            {scope === 'week' ? 'the current week' : 'all events'}.
          </div>
          {scope === 'week' && (
            <button
              type="button"
              onClick={() => setScope('all')}
              className="px-3.5 py-2 border border-[#166534] text-[#166534] rounded-lg text-xs font-medium hover:bg-[#F0F7F2] cursor-pointer min-h-[40px]"
            >
              View All-Time Leaderboard
            </button>
          )}
        </div>
      ) : (
        <div className="divide-y divide-[#E2EAE3]">
          {/* Top 3 Performers Strip */}
          {topThree.length > 0 && (
            <div className="p-3.5 sm:p-4 bg-[#FAFDFB] grid grid-cols-1 md:grid-cols-3 gap-3">
              {topThree.map((member, index) => (
                <button
                  key={member.name}
                  type="button"
                  onClick={() =>
                    setExpandedMember((prev) => (prev === member.name ? null : member.name))
                  }
                  className="text-left p-3.5 rounded-lg border border-[#E2EAE3] bg-white hover:border-[#166534] active:bg-[#F8FAF8] transition-colors cursor-pointer space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-[#166534] tabular-nums">
                          #{index + 1}
                        </span>
                        <span className="font-semibold text-[#111C14] truncate">{member.name}</span>
                      </div>
                      <div className="text-[11px] text-[#6B7F71] mt-0.5">
                        {member.memberTier === 'Full-Timer' ? 'Marketing Executive' : 'Intern'}
                        {' · '}
                        {member.region}
                      </div>
                    </div>
                    <span className="font-mono font-bold text-sm text-[#111C14] tabular-nums shrink-0">
                      INR {member.salesRevenue.toLocaleString('en-IN')}
                    </span>
                  </div>

                  <div className="pt-2 border-t border-[#F1F5F2] grid grid-cols-3 gap-2 text-[11px]">
                    <div>
                      <div className="text-[#6B7F71]">Units Sold</div>
                      <div className="font-mono font-semibold text-[#111C14] tabular-nums">
                        {member.unitsSold}
                      </div>
                    </div>
                    <div>
                      <div className="text-[#6B7F71]">Feedbacks</div>
                      <div className="font-mono font-semibold text-[#111C14] tabular-nums">
                        {member.feedbackCount}
                      </div>
                    </div>
                    <div>
                      <div className="text-[#6B7F71]">Events</div>
                      <div className="font-mono font-semibold text-[#111C14] tabular-nums">
                        {member.eventsParticipated}
                        {member.attendanceDaysPresent > 0 ? ` (${member.attendanceDaysPresent}d)` : ''}
                      </div>
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}

          {/* Mobile Ranked Cards */}
          <div className="md:hidden divide-y divide-[#E2EAE3]">
            {rankedMembers.map((row, idx) => {
              const isExpanded = expandedMember === row.name;
              const pct = getRowProgressPct(row);
              return (
                <div key={row.name} className={isExpanded ? 'bg-[#F0F7F2]/60' : 'bg-white'}>
                  <button
                    type="button"
                    onClick={() => setExpandedMember(isExpanded ? null : row.name)}
                    className="w-full text-left p-4 space-y-2.5 active:bg-[#F8FAF8] cursor-pointer"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono font-bold text-[#166534] tabular-nums">
                            #{idx + 1}
                          </span>
                          <span className="font-semibold text-[#111C14] truncate">{row.name}</span>
                          {isExpanded ? (
                            <ChevronDown className="w-3.5 h-3.5 text-[#166534] shrink-0" />
                          ) : (
                            <ChevronRight className="w-3.5 h-3.5 text-[#8FA395] shrink-0" />
                          )}
                        </div>
                        <div className="text-[11px] text-[#6B7F71] mt-0.5">
                          {row.memberTier === 'Full-Timer' ? 'Marketing Executive' : 'Intern'}
                          {' · '}
                          {row.region}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="font-mono font-bold text-[#111C14] tabular-nums">
                          INR {row.salesRevenue.toLocaleString('en-IN')}
                        </div>
                        <div className="text-[11px] font-mono tabular-nums text-[#6B7F71]">
                          {row.unitsSold} units · {row.purchasersCount} buyers
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-[11px]">
                      <div className="bg-[#FAFDFB] border border-[#E2EAE3] rounded-md px-2.5 py-1.5">
                        <div className="text-[#6B7F71]">Events &amp; Attendance</div>
                        <div className="font-mono font-semibold text-[#111C14] tabular-nums">
                          {row.eventsParticipated} event{row.eventsParticipated === 1 ? '' : 's'} ·{' '}
                          {row.attendanceDaysPresent} check-in{row.attendanceDaysPresent === 1 ? '' : 's'}
                        </div>
                      </div>
                      <div className="bg-[#FAFDFB] border border-[#E2EAE3] rounded-md px-2.5 py-1.5">
                        <div className="text-[#6B7F71]">Feedback Collected</div>
                        <div className="font-mono font-semibold text-[#111C14] tabular-nums">
                          {row.feedbackCount} ({row.positiveFeedback} pos · {row.negativeFeedback} neg)
                        </div>
                      </div>
                    </div>

                    <div className="h-1.5 rounded-sm bg-[#F1F5F2] overflow-hidden">
                      <div
                        className={`h-full rounded-sm ${idx === 0 ? 'bg-[#166534]' : 'bg-[#22C55E]'}`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </button>

                  {isExpanded && (
                    <div className="px-4 pb-4 space-y-3">
                      <div className="space-y-1.5">
                        <div className="text-[11px] font-semibold text-[#526658]">
                          Events Participated ({row.participatedEvents.length})
                        </div>
                        {row.participatedEvents.length === 0 ? (
                          <div className="text-[11px] text-[#6B7F71]">
                            No event participations recorded in this scope.
                          </div>
                        ) : (
                          <div className="divide-y divide-[#E2EAE3] border border-[#E2EAE3] rounded-lg bg-white">
                            {row.participatedEvents.map((ev) => (
                              <button
                                key={ev.id}
                                type="button"
                                onClick={() => onNavigate('event-details', ev.id)}
                                className="w-full text-left px-3 py-2.5 min-h-[40px] flex items-center justify-between gap-2 active:bg-[#F8FAF8] cursor-pointer"
                              >
                                <div className="min-w-0 truncate">
                                  <span className="font-mono text-[#166534] mr-2">{ev.eventCode}</span>
                                  <span className="font-medium text-[#111C14]">{ev.name}</span>
                                </div>
                                <span className="font-mono text-[11px] text-[#6B7F71] shrink-0">
                                  {ev.eventDate}
                                </span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="border border-[#E2EAE3] rounded-lg bg-white p-3 space-y-1.5 text-[11px]">
                        <div className="flex justify-between">
                          <span className="text-[#526658]">Farm Visit Coupons</span>
                          <span className="font-mono font-semibold text-[#111C14] tabular-nums">
                            {row.couponsCount}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-[#526658]">App Wallet Recharges</span>
                          <span className="font-mono font-semibold text-[#111C14] tabular-nums">
                            INR {row.rechargeAmount.toLocaleString('en-IN')}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-[#526658]">Photos &amp; Videos Uploaded</span>
                          <span className="font-mono font-semibold text-[#111C14] tabular-nums">
                            {row.mediaCount}
                          </span>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Desktop Ranked Table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left">
              <thead className="bg-[#F8FAF8] text-[#526658] border-b border-[#E2EAE3]">
                <tr>
                  <th className="py-2.5 px-4 font-medium w-14">Rank</th>
                  <th className="py-2.5 px-4 font-medium">Team Member</th>
                  <th className="py-2.5 px-3 font-medium text-right">
                    <button
                      type="button"
                      onClick={() => setSortBy('participation')}
                      className={`font-medium hover:text-[#166534] cursor-pointer ${
                        sortBy === 'participation' ? 'text-[#166534] font-semibold' : ''
                      }`}
                    >
                      Events &amp; Attendance
                    </button>
                  </th>
                  <th className="py-2.5 px-3 font-medium text-right">
                    <button
                      type="button"
                      onClick={() => setSortBy('feedback')}
                      className={`font-medium hover:text-[#166534] cursor-pointer ${
                        sortBy === 'feedback' ? 'text-[#166534] font-semibold' : ''
                      }`}
                    >
                      Feedback Collected
                    </button>
                  </th>
                  <th className="py-2.5 px-3 font-medium text-right">
                    <button
                      type="button"
                      onClick={() => setSortBy('sales')}
                      className={`font-medium hover:text-[#166534] cursor-pointer ${
                        sortBy === 'sales' ? 'text-[#166534] font-semibold' : ''
                      }`}
                    >
                      Total Sales
                    </button>
                  </th>
                  <th className="py-2.5 px-4 font-medium w-36">Relative Pace</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2EAE3]">
                {rankedMembers.map((row, idx) => {
                  const isExpanded = expandedMember === row.name;
                  const pct = getRowProgressPct(row);
                  return (
                    <React.Fragment key={row.name}>
                      <tr
                        onClick={() => setExpandedMember(isExpanded ? null : row.name)}
                        className={`cursor-pointer transition-colors ${
                          isExpanded ? 'bg-[#F0F7F2]' : 'hover:bg-[#FAFDFB]'
                        }`}
                      >
                        <td className="py-3 px-4 font-mono font-bold tabular-nums text-[#166534]">
                          #{idx + 1}
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-1.5 font-medium text-[#111C14]">
                            <span>{row.name}</span>
                            {isExpanded ? (
                              <ChevronDown className="w-3.5 h-3.5 text-[#166534]" />
                            ) : (
                              <ChevronRight className="w-3.5 h-3.5 text-[#8FA395]" />
                            )}
                          </div>
                          <div className="text-[11px] text-[#6B7F71]">
                            {row.memberTier === 'Full-Timer' ? 'Marketing Executive' : 'Intern'}
                            {' · '}
                            {row.region}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums">
                          <div className="font-semibold text-[#111C14]">
                            {row.eventsParticipated} event{row.eventsParticipated === 1 ? '' : 's'}
                          </div>
                          <div className="text-[11px] text-[#6B7F71]">
                            {row.attendanceDaysPresent} check-in{row.attendanceDaysPresent === 1 ? '' : 's'}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums">
                          <div className="font-semibold text-[#111C14]">{row.feedbackCount}</div>
                          <div className="text-[11px] text-[#6B7F71]">
                            {row.positiveFeedback} pos · {row.negativeFeedback} neg
                          </div>
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums">
                          <div className="font-semibold text-[#111C14]">
                            INR {row.salesRevenue.toLocaleString('en-IN')}
                          </div>
                          <div className="text-[11px] text-[#6B7F71]">
                            {row.unitsSold} units · {row.purchasersCount} buyers
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="h-2 rounded-sm bg-[#F1F5F2] overflow-hidden">
                            <div
                              className={`h-full rounded-sm ${idx === 0 ? 'bg-[#166534]' : 'bg-[#22C55E]'}`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </td>
                      </tr>

                      {isExpanded && (
                        <tr className="bg-[#FAFDFB]">
                          <td colSpan={6} className="px-5 py-4 border-t border-[#E2EAE3]">
                            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                              <div className="lg:col-span-7 space-y-2">
                                <div className="text-[11px] font-semibold text-[#526658]">
                                  Events Participated ({row.participatedEvents.length})
                                </div>
                                {row.participatedEvents.length === 0 ? (
                                  <div className="text-[11px] text-[#6B7F71]">
                                    No event participations recorded in this scope.
                                  </div>
                                ) : (
                                  <div className="divide-y divide-[#E2EAE3] border border-[#E2EAE3] rounded-lg bg-white">
                                    {row.participatedEvents.map((ev) => (
                                      <div
                                        key={ev.id}
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          onNavigate('event-details', ev.id);
                                        }}
                                        className="px-3 py-2 flex items-center justify-between gap-2 hover:bg-[#F8FAF8] cursor-pointer"
                                      >
                                        <div className="min-w-0 truncate">
                                          <span className="font-mono text-[#166534] mr-2">{ev.eventCode}</span>
                                          <span className="font-medium text-[#111C14]">{ev.name}</span>
                                        </div>
                                        <span className="font-mono text-[11px] text-[#6B7F71] shrink-0">
                                          {ev.eventDate} · {ev.status}
                                        </span>
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>

                              <div className="lg:col-span-5 space-y-2">
                                <div className="text-[11px] font-semibold text-[#526658]">
                                  Additional Field Outputs
                                </div>
                                <div className="border border-[#E2EAE3] rounded-lg bg-white p-3 space-y-1.5 text-[11px]">
                                  <div className="flex justify-between">
                                    <span className="text-[#526658]">Farm Visit Coupons</span>
                                    <span className="font-mono font-semibold text-[#111C14] tabular-nums">
                                      {row.couponsCount}
                                    </span>
                                  </div>
                                  <div className="flex justify-between">
                                    <span className="text-[#526658]">App Wallet Recharges</span>
                                    <span className="font-mono font-semibold text-[#111C14] tabular-nums">
                                      INR {row.rechargeAmount.toLocaleString('en-IN')}
                                    </span>
                                  </div>
                                  <div className="flex justify-between">
                                    <span className="text-[#526658]">Photos &amp; Videos Uploaded</span>
                                    <span className="font-mono font-semibold text-[#111C14] tabular-nums">
                                      {row.mediaCount}
                                    </span>
                                  </div>
                                </div>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
