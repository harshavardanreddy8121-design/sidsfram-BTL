import React, { useEffect, useMemo, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react';
import { TeamProductivityDataset } from '../lib/firestoreStore';
import { getTodayIsoLocal, getWeekBounds } from '../lib/weekUtils';

type HeatmapWindowWeeks = 8 | 12 | 26;
type HeatmapMetricLens = 'all' | 'participation' | 'sales' | 'feedback' | 'coupons';

interface TeamProductivityHeatmapProps {
  dataset: TeamProductivityDataset | null;
  loading: boolean;
  selectedMemberName: string;
  onSelectMember: (name: string) => void;
  onRefresh?: () => void;
}

interface DayBucket {
  date: string;
  dowIndex: number; // 0 = Mon .. 6 = Sun
  isToday: boolean;
  isFuture: boolean;
  assignedEvents: { id: string; name: string; eventCode: string; status: string }[];
  attendanceRecords: {
    eventName: string;
    status: 'Present' | 'Late' | 'Absent' | 'Pending';
    checkInTime: string;
    checkOutTime?: string | null;
  }[];
  salesRevenue: number;
  unitsSold: number;
  purchasersCount: number;
  samplingUnits: number;
  feedbackCount: number;
  positiveFeedbackCount: number;
  negativeFeedbackCount: number;
  couponsCount: number;
  couponEntries: number;
  appInstalls: number;
  rechargesCount: number;
  rechargeAmount: number;
  mediaCount: number;
  trialsCount: number;
  trialsConverted: number;
  leadsCount: number;
  competitorsCount: number;
}

const WEEKDAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function addUtcDays(isoDate: string, deltaDays: number): string {
  const clean = String(isoDate || '').slice(0, 10);
  const parts = clean.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return clean;
  const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + deltaDays));
  return d.toISOString().slice(0, 10);
}

function formatReadableDate(isoDate: string): string {
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return isoDate;
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  const dow = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][dt.getUTCDay()];
  const mon = SHORT_MONTHS[dt.getUTCMonth()];
  const day = String(dt.getUTCDate()).padStart(2, '0');
  return `${dow}, ${mon} ${day}, ${dt.getUTCFullYear()}`;
}

function expandEventSpanDates(startIso: string, endIso?: string | null): string[] {
  const start = String(startIso || '').trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) return [];
  const endRaw = String(endIso || start).trim().slice(0, 10);
  const end = /^\d{4}-\d{2}-\d{2}$/.test(endRaw) && endRaw >= start ? endRaw : start;
  const out: string[] = [];
  for (let i = 0; i < 7; i++) {
    const d = addUtcDays(start, i);
    out.push(d);
    if (d >= end) break;
  }
  return out;
}

export const TeamProductivityHeatmap: React.FC<TeamProductivityHeatmapProps> = ({
  dataset,
  loading,
  selectedMemberName,
  onSelectMember,
  onRefresh,
}) => {
  const [windowWeeks, setWindowWeeks] = useState<HeatmapWindowWeeks>(12);
  const [metricLens, setMetricLens] = useState<HeatmapMetricLens>('all');
  const [weekOffset, setWeekOffset] = useState<number>(0); // 0 = ending current week, >0 = earlier windows
  const [hoveredDate, setHoveredDate] = useState<string | null>(null);
  const [pinnedDate, setPinnedDate] = useState<string | null>(null);

  const todayIso = getTodayIsoLocal();
  const currentWeek = useMemo(() => getWeekBounds(todayIso), [todayIso]);

  const members = dataset?.directoryMembers || [];
  const selectedMember = useMemo(() => {
    if (members.length === 0) return null;
    const found = members.find((m) => m.name.toLowerCase() === selectedMemberName.trim().toLowerCase());
    return found || members[0];
  }, [members, selectedMemberName]);

  const calendarMatrix = useMemo(() => {
    const anchorMonday = addUtcDays(currentWeek.startDate, -weekOffset * 7);
    const startMonday = addUtcDays(anchorMonday, -(windowWeeks - 1) * 7);
    const endSunday = addUtcDays(anchorMonday, 6);

    const createEmptyBucket = (date: string, dowIndex: number): DayBucket => ({
      date,
      dowIndex,
      isToday: date === todayIso,
      isFuture: date > todayIso,
      assignedEvents: [],
      attendanceRecords: [],
      salesRevenue: 0,
      unitsSold: 0,
      purchasersCount: 0,
      samplingUnits: 0,
      feedbackCount: 0,
      positiveFeedbackCount: 0,
      negativeFeedbackCount: 0,
      couponsCount: 0,
      couponEntries: 0,
      appInstalls: 0,
      rechargesCount: 0,
      rechargeAmount: 0,
      mediaCount: 0,
      trialsCount: 0,
      trialsConverted: 0,
      leadsCount: 0,
      competitorsCount: 0,
    });

    const dayMap = new Map<string, DayBucket>();
    const weeks: { weekStart: string; monthLabel: string; days: DayBucket[] }[] = [];

    let lastMonth = '';
    for (let w = 0; w < windowWeeks; w++) {
      const weekStart = addUtcDays(startMonday, w * 7);
      const monthIdx = Number(weekStart.slice(5, 7)) - 1;
      const monthName = SHORT_MONTHS[monthIdx] || '';
      const monthLabel = monthName !== lastMonth ? monthName : '';
      if (monthName) lastMonth = monthName;

      const days: DayBucket[] = [];
      for (let d = 0; d < 7; d++) {
        const iso = addUtcDays(weekStart, d);
        const bucket = createEmptyBucket(iso, d);
        dayMap.set(iso, bucket);
        days.push(bucket);
      }
      weeks.push({ weekStart, monthLabel, days });
    }

    if (!dataset || !selectedMember) {
      return { weeks, dayMap, startMonday, endSunday };
    }

    const targetName = selectedMember.name.trim().toLowerCase();
    const targetEmail = (selectedMember.email || '').trim().toLowerCase();
    const targetEmailPrefix = targetEmail ? targetEmail.split('@')[0].trim() : '';
    const targetUid = selectedMember.uid;

    const belongsToSelected = (item: any): boolean => {
      const itemActorName = String(
        item.actorName || item.recordedByName || item.assignedMemberName || item.uploadedByName || ''
      )
        .trim()
        .toLowerCase();

      if (item.hasExplicitActorName && itemActorName) {
        if (itemActorName === targetName) return true;
        if (targetEmailPrefix && itemActorName === targetEmailPrefix) return true;
        return false;
      }
      if (item.isDemo) {
        return Boolean(itemActorName && itemActorName === targetName);
      }
      if (
        targetUid &&
        (item.actorUid === targetUid ||
          item.createdBy === targetUid ||
          item.recordedBy === targetUid ||
          item.uploadedBy === targetUid)
      ) {
        return true;
      }
      if (itemActorName && itemActorName === targetName) return true;
      return false;
    };

    const assignedEventIds = new Set<string>();
    for (const tm of dataset.eventTeamMembers) {
      if (tm.memberName.trim().toLowerCase() === targetName) {
        assignedEventIds.add(tm.eventId);
      }
    }
    for (const att of dataset.attendance) {
      if (att.memberName.trim().toLowerCase() === targetName) {
        assignedEventIds.add(att.eventId);
      }
    }

    for (const ev of dataset.events) {
      const isLeader = String(ev.teamLeaderName || '').trim().toLowerCase() === targetName;
      const isInNames =
        Array.isArray(ev.assignedMemberNames) &&
        ev.assignedMemberNames.some((n) => String(n || '').trim().toLowerCase() === targetName);
      const isInEmails =
        Boolean(targetEmail) &&
        Array.isArray(ev.assignedEmails) &&
        ev.assignedEmails.some((e) => String(e || '').trim().toLowerCase() === targetEmail);

      if (isLeader || isInNames || isInEmails || assignedEventIds.has(ev.id)) {
        const spanDates = expandEventSpanDates(ev.eventDate, ev.endDate);
        for (const dt of spanDates) {
          const b = dayMap.get(dt);
          if (b && !b.assignedEvents.some((x) => x.id === ev.id)) {
            b.assignedEvents.push({
              id: ev.id,
              name: ev.name,
              eventCode: ev.eventCode,
              status: ev.status,
            });
          }
        }
      }
    }

    for (const att of dataset.attendance) {
      if (att.memberName.trim().toLowerCase() !== targetName) continue;
      const dt = String(att.attendanceDate || '').trim().slice(0, 10);
      const b = dayMap.get(dt);
      if (b) {
        b.attendanceRecords.push({
          eventName: att.eventName || att.eventCode || 'Event',
          status: att.status,
          checkInTime: att.checkInTime,
          checkOutTime: att.checkOutTime,
        });
      }
    }

    for (const s of dataset.sales) {
      if (!belongsToSelected(s)) continue;
      const b = dayMap.get(s.activityDate);
      if (!b) continue;
      if (s.recordType === 'sampling') {
        b.samplingUnits += Number(s.unitsSold || 0);
      } else {
        b.salesRevenue += Number(s.totalRevenue || 0);
        b.unitsSold += Number(s.unitsSold || 0);
      }
      b.purchasersCount += Number(s.purchasersCount || 0);
    }

    for (const f of dataset.feedback) {
      if (!belongsToSelected(f)) continue;
      const b = dayMap.get(f.activityDate);
      if (!b) continue;
      b.feedbackCount += 1;
      if (f.sentiment === 'Positive') b.positiveFeedbackCount += 1;
      if (f.sentiment === 'Negative') b.negativeFeedbackCount += 1;
    }

    for (const c of dataset.coupons) {
      if (!belongsToSelected(c)) continue;
      const b = dayMap.get(c.activityDate);
      if (!b) continue;
      b.couponEntries += 1;
      b.couponsCount += Number(c.couponsCount || 0);
    }

    for (const r of dataset.recharges) {
      if (!belongsToSelected(r)) continue;
      const b = dayMap.get(r.activityDate);
      if (!b) continue;
      if (r.appInstalled) b.appInstalls += 1;
      if (r.recharged || Number(r.rechargeAmount || 0) > 0) b.rechargesCount += 1;
      b.rechargeAmount += Number(r.rechargeAmount || 0);
    }

    for (const m of dataset.media) {
      if (!belongsToSelected(m)) continue;
      const b = dayMap.get(m.activityDate);
      if (b) b.mediaCount += 1;
    }

    for (const t of dataset.trials) {
      if (!belongsToSelected(t)) continue;
      const b = dayMap.get(t.activityDate);
      if (b) {
        b.trialsCount += Number(t.trialsCount || 0);
        b.trialsConverted += Number(t.convertedCount || 0);
      }
    }

    for (const l of dataset.leads) {
      if (!belongsToSelected(l)) continue;
      const b = dayMap.get(l.activityDate);
      if (b) b.leadsCount += 1;
    }

    for (const c of dataset.competitors) {
      if (!belongsToSelected(c)) continue;
      const b = dayMap.get(c.activityDate);
      if (b) b.competitorsCount += 1;
    }

    return { weeks, dayMap, startMonday, endSunday };
  }, [dataset, selectedMember, currentWeek.startDate, windowWeeks, weekOffset, todayIso]);

  const computeRawScore = (b: DayBucket, lens: HeatmapMetricLens): number => {
    const presentCount = b.attendanceRecords.filter((a) => a.status === 'Present' || a.status === 'Late').length;
    if (lens === 'participation') {
      if (presentCount > 0) return 2 + presentCount;
      if (b.attendanceRecords.some((a) => a.status === 'Absent')) return 0.5;
      if (b.assignedEvents.length > 0) return 1;
      return 0;
    }
    if (lens === 'sales') {
      return b.salesRevenue > 0 ? b.salesRevenue : b.unitsSold * 50 + b.samplingUnits * 10;
    }
    if (lens === 'feedback') {
      return b.feedbackCount + b.leadsCount + b.competitorsCount + (b.trialsCount > 0 ? 1 : 0);
    }
    if (lens === 'coupons') {
      return b.couponsCount + b.rechargesCount * 2 + b.appInstalls;
    }
    // 'all': balanced weighted index of field participation and outputs
    const salesWeight = b.salesRevenue > 0 ? Math.min(6, Math.ceil(b.salesRevenue / 2500)) : 0;
    const activityCount =
      b.feedbackCount +
      b.couponsCount +
      b.rechargesCount +
      b.appInstalls +
      b.mediaCount +
      b.leadsCount +
      b.competitorsCount +
      (b.trialsCount > 0 ? 1 : 0);
    return presentCount * 2 + (b.assignedEvents.length > 0 ? 1 : 0) + salesWeight + activityCount;
  };

  const allDays = useMemo(
    () => calendarMatrix.weeks.flatMap((w) => w.days),
    [calendarMatrix.weeks]
  );

  const maxLensValue = useMemo(() => {
    let maxVal = 0;
    for (const b of allDays) {
      const s = computeRawScore(b, metricLens);
      if (s > maxVal) maxVal = s;
    }
    if (metricLens === 'sales') return Math.max(maxVal, 5000);
    if (metricLens === 'participation') return Math.max(maxVal, 3);
    if (metricLens === 'feedback') return Math.max(maxVal, 4);
    if (metricLens === 'coupons') return Math.max(maxVal, 6);
    return Math.max(maxVal, 8);
  }, [allDays, metricLens]);

  const getIntensityLevel = (b: DayBucket): 0 | 1 | 2 | 3 | 4 => {
    const val = computeRawScore(b, metricLens);
    if (val <= 0) return 0;
    if (metricLens === 'participation') {
      const hasPresent = b.attendanceRecords.some((a) => a.status === 'Present');
      const hasLate = b.attendanceRecords.some((a) => a.status === 'Late');
      const hasAbsent = b.attendanceRecords.some((a) => a.status === 'Absent');
      if (hasPresent) return 4;
      if (hasLate) return 3;
      if (hasAbsent) return 1;
      if (b.assignedEvents.length > 0) return 2;
      return 0;
    }
    const ratio = val / maxLensValue;
    if (ratio >= 0.72) return 4;
    if (ratio >= 0.44) return 3;
    if (ratio >= 0.2) return 2;
    return 1;
  };

  const windowSummary = useMemo(() => {
    let activeDays = 0;
    let presentDays = 0;
    let scheduledEventDays = 0;
    let totalSalesRevenue = 0;
    let totalUnitsSold = 0;
    let totalFeedback = 0;
    let totalCoupons = 0;
    let totalRechargeAmount = 0;
    let totalAppInstalls = 0;
    let totalMedia = 0;
    let bestDay: DayBucket | null = null;
    let bestScore = 0;

    const dowBuckets = WEEKDAY_LABELS.map((label, idx) => ({
      label,
      idx,
      activeDays: 0,
      outputs: 0,
      revenue: 0,
    }));

    for (const b of allDays) {
      const score = computeRawScore(b, 'all');
      const isPresent = b.attendanceRecords.some((a) => a.status === 'Present' || a.status === 'Late');
      const hasOutput =
        b.salesRevenue > 0 ||
        b.unitsSold > 0 ||
        b.samplingUnits > 0 ||
        b.feedbackCount > 0 ||
        b.couponsCount > 0 ||
        b.appInstalls > 0 ||
        b.rechargesCount > 0 ||
        b.mediaCount > 0 ||
        b.trialsCount > 0 ||
        b.leadsCount > 0 ||
        b.competitorsCount > 0;

      if (b.assignedEvents.length > 0) scheduledEventDays += 1;
      if (isPresent) presentDays += 1;
      if (isPresent || hasOutput) {
        activeDays += 1;
        dowBuckets[b.dowIndex].activeDays += 1;
      }

      const dayOutputs =
        b.feedbackCount +
        b.couponEntries +
        b.rechargesCount +
        b.appInstalls +
        b.mediaCount +
        b.leadsCount +
        b.competitorsCount +
        (b.unitsSold > 0 ? 1 : 0);
      dowBuckets[b.dowIndex].outputs += dayOutputs;
      dowBuckets[b.dowIndex].revenue += b.salesRevenue;

      totalSalesRevenue += b.salesRevenue;
      totalUnitsSold += b.unitsSold;
      totalFeedback += b.feedbackCount;
      totalCoupons += b.couponsCount;
      totalRechargeAmount += b.rechargeAmount;
      totalAppInstalls += b.appInstalls;
      totalMedia += b.mediaCount;

      if (score > bestScore) {
        bestScore = score;
        bestDay = b;
      }
    }

    const maxDowActivity = Math.max(
      1,
      ...dowBuckets.map((d) => d.outputs + d.activeDays + Math.round(d.revenue / 2500))
    );

    return {
      activeDays,
      presentDays,
      scheduledEventDays,
      totalSalesRevenue,
      totalUnitsSold,
      totalFeedback,
      totalCoupons,
      totalRechargeAmount,
      totalAppInstalls,
      totalMedia,
      bestDay,
      dowBuckets,
      maxDowActivity,
    };
  }, [allDays]);

  // Reset pinned date to most recent active day when switching member or time window
  useEffect(() => {
    const recentActive = [...allDays]
      .reverse()
      .find((b) => computeRawScore(b, 'all') > 0);
    setPinnedDate(recentActive?.date || (calendarMatrix.dayMap.has(todayIso) ? todayIso : allDays[allDays.length - 1]?.date || null));
  }, [selectedMember?.name, windowWeeks, weekOffset]);

  const activeInspectDate = hoveredDate || pinnedDate;
  const inspectedBucket = activeInspectDate ? calendarMatrix.dayMap.get(activeInspectDate) || null : null;

  const getCellStyle = (b: DayBucket): string => {
    const level = getIntensityLevel(b);
    const hasAbsentOnly =
      metricLens === 'participation' &&
      b.attendanceRecords.some((a) => a.status === 'Absent') &&
      !b.attendanceRecords.some((a) => a.status === 'Present' || a.status === 'Late');

    if (hasAbsentOnly) {
      return 'bg-[#FEE2E2] dark:bg-[#451A1E] border-[#FCA5A5] dark:border-[#991B1B]';
    }
    if (level === 0) {
      if (b.isFuture) return 'bg-[#FAF9F4] dark:bg-[#0B150F] border-[#ECEFEA] dark:border-[#182B20]';
      return 'bg-[#F1F5F2] dark:bg-[#13241A] border-[#D7E2D8] dark:border-[#1F3528]';
    }
    if (level === 1) return 'bg-[#DCFCE7] dark:bg-[#143D28] border-[#BBF7D0] dark:border-[#1D5437]';
    if (level === 2) return 'bg-[#86EFAC] dark:bg-[#16653E] border-[#4ADE80] dark:border-[#228B56]';
    if (level === 3) return 'bg-[#22C55E] dark:bg-[#059669] border-[#16A34A] dark:border-[#10B981]';
    return 'bg-[#0D6E47] dark:bg-[#10B981] border-[#095436] dark:border-[#34D399]';
  };

  return (
    <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl overflow-hidden text-xs">
      {/* Header Toolbar */}
      <div className="px-4 sm:px-5 py-4 border-b border-[#D7E2D8] dark:border-[#1F3528] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-display text-sm font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
              Team Member Productivity Heatmap
            </h3>
            {selectedMember && (
              <span className="text-xs text-[#425B4B] dark:text-[#A6C0B0]">
                <span aria-hidden="true">·</span>{' '}
                {selectedMember.memberTier === 'Full-Timer' ? 'Marketing Executive' : 'Intern'}
                {' · '}
                {selectedMember.region}
              </span>
            )}
          </div>
          <div className="text-[11px] font-mono tabular-nums text-[#425B4B] dark:text-[#A6C0B0]">
            {calendarMatrix.startMonday} to {calendarMatrix.endSunday} ({windowWeeks} weeks)
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Member Selector */}
          <select
            aria-label="Select team member for productivity heatmap"
            value={selectedMember?.name || ''}
            onChange={(e) => onSelectMember(e.target.value)}
            disabled={loading || members.length === 0}
            className="min-w-[200px] max-w-[260px] px-3 py-1.5 min-h-[38px] border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-xs font-medium text-[#0C1C12] dark:text-[#ECFDF4] focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
          >
            {members.length === 0 ? (
              <option value="">No team members</option>
            ) : (
              members.map((m) => (
                <option key={m.name} value={m.name}>
                  {m.name} · {m.memberTier === 'Full-Timer' ? 'Marketing Executive' : 'Intern'}
                </option>
              ))
            )}
          </select>

          {/* Time Window Segmented Control */}
          <div className="flex items-center gap-0.5 p-1 bg-[#EAEFEA] dark:bg-[#122219] border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl">
            {([8, 12, 26] as HeatmapWindowWeeks[]).map((w) => (
              <button
                key={w}
                type="button"
                onClick={() => {
                  setWindowWeeks(w);
                  setWeekOffset(0);
                }}
                className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  windowWeeks === w
                    ? 'bg-white dark:bg-[#193023] text-[#0D6E47] dark:text-[#34D399] shadow-xs font-semibold'
                    : 'text-[#425B4B] dark:text-[#A6C0B0] hover:text-[#0C1C12] dark:hover:text-[#ECFDF4]'
                }`}
              >
                {w}W
              </button>
            ))}
          </div>

          {/* Window Pagination */}
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setWeekOffset((o) => o + 4)}
              title="Previous 4 weeks"
              className="p-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#425B4B] dark:text-[#A6C0B0] hover:text-[#0C1C12] dark:hover:text-[#ECFDF4] hover:bg-[#F8FAF8] dark:hover:bg-[#15261D] cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={weekOffset === 0}
              onClick={() => setWeekOffset((o) => Math.max(0, o - 4))}
              title="Next 4 weeks"
              className="p-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#425B4B] dark:text-[#A6C0B0] hover:text-[#0C1C12] dark:hover:text-[#ECFDF4] hover:bg-[#F8FAF8] dark:hover:bg-[#15261D] disabled:opacity-40 cursor-pointer"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
            {onRefresh && (
              <button
                type="button"
                onClick={onRefresh}
                disabled={loading}
                title="Refresh productivity data"
                className="p-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#425B4B] dark:text-[#A6C0B0] hover:text-[#0D6E47] dark:hover:text-[#34D399] hover:bg-[#F8FAF8] dark:hover:bg-[#15261D] disabled:opacity-40 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              </button>
            )}
          </div>
        </div>
      </div>

      {loading && !dataset ? (
        <div className="p-6 space-y-4">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-16 rounded-xl bg-[#F4F7F4] dark:bg-[#122219] animate-pulse" />
            ))}
          </div>
          <div className="h-36 rounded-xl bg-[#F4F7F4] dark:bg-[#122219] animate-pulse" />
        </div>
      ) : !selectedMember ? (
        <div className="p-8 text-center text-[#425B4B] dark:text-[#A6C0B0]">
          No team members found yet. Add team members above to track daily field productivity.
        </div>
      ) : (
        <div className="p-4 sm:p-5 space-y-5">
          {/* 4-Column Member KPI Summary Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="p-3.5 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219]">
              <div className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">Active Field Days</div>
              <div className="mt-1 text-lg font-bold font-mono tabular-nums text-[#0C1C12] dark:text-[#ECFDF4]">
                {windowSummary.activeDays}
                <span className="text-xs font-normal text-[#617869] dark:text-[#7C9887]"> / {windowWeeks * 7}d</span>
              </div>
              <div className="mt-0.5 text-[11px] font-mono tabular-nums text-[#425B4B] dark:text-[#A6C0B0]">
                {windowSummary.presentDays} check-ins · {windowSummary.scheduledEventDays} event days
              </div>
            </div>

            <div className="p-3.5 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219]">
              <div className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">Sales Revenue</div>
              <div className="mt-1 text-lg font-bold font-mono tabular-nums text-[#0C1C12] dark:text-[#ECFDF4]">
                INR {windowSummary.totalSalesRevenue.toLocaleString('en-IN')}
              </div>
              <div className="mt-0.5 text-[11px] font-mono tabular-nums text-[#425B4B] dark:text-[#A6C0B0]">
                {windowSummary.totalUnitsSold.toLocaleString('en-IN')} units sold
              </div>
            </div>

            <div className="p-3.5 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219]">
              <div className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">Feedback &amp; Farm Coupons</div>
              <div className="mt-1 text-lg font-bold font-mono tabular-nums text-[#0C1C12] dark:text-[#ECFDF4]">
                {windowSummary.totalFeedback} / {windowSummary.totalCoupons}
              </div>
              <div className="mt-0.5 text-[11px] font-mono tabular-nums text-[#425B4B] dark:text-[#A6C0B0]">
                feedbacks · coupons issued
              </div>
            </div>

            <div className="p-3.5 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219]">
              <div className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">App Recharges &amp; Media</div>
              <div className="mt-1 text-lg font-bold font-mono tabular-nums text-[#0C1C12] dark:text-[#ECFDF4]">
                INR {windowSummary.totalRechargeAmount.toLocaleString('en-IN')}
              </div>
              <div className="mt-0.5 text-[11px] font-mono tabular-nums text-[#425B4B] dark:text-[#A6C0B0]">
                {windowSummary.totalAppInstalls} installs · {windowSummary.totalMedia} photos
              </div>
            </div>
          </div>

          {/* Metric Lens Selector & Intensity Legend */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1 p-1 bg-[#F3F6F3] dark:bg-[#122219] border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl w-fit">
              {[
                { id: 'all', label: 'All Productivity' },
                { id: 'participation', label: 'Event Participation' },
                { id: 'sales', label: 'Sales Revenue' },
                { id: 'feedback', label: 'Feedback & Field' },
                { id: 'coupons', label: 'Coupons & App' },
              ].map((lens) => (
                <button
                  key={lens.id}
                  type="button"
                  onClick={() => setMetricLens(lens.id as HeatmapMetricLens)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    metricLens === lens.id
                      ? 'bg-white dark:bg-[#193023] text-[#0D6E47] dark:text-[#34D399] shadow-xs font-semibold'
                      : 'text-[#425B4B] dark:text-[#A6C0B0] hover:text-[#0C1C12] dark:hover:text-[#ECFDF4]'
                  }`}
                >
                  {lens.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2 text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">
              <span>Less</span>
              <span className="w-3.5 h-3.5 rounded-[3px] border border-[#D7E2D8] dark:border-[#1F3528] bg-[#F1F5F2] dark:bg-[#13241A] inline-block" />
              <span className="w-3.5 h-3.5 rounded-[3px] border border-[#BBF7D0] dark:border-[#1D5437] bg-[#DCFCE7] dark:bg-[#143D28] inline-block" />
              <span className="w-3.5 h-3.5 rounded-[3px] border border-[#4ADE80] dark:border-[#228B56] bg-[#86EFAC] dark:bg-[#16653E] inline-block" />
              <span className="w-3.5 h-3.5 rounded-[3px] border border-[#16A34A] dark:border-[#10B981] bg-[#22C55E] dark:bg-[#059669] inline-block" />
              <span className="w-3.5 h-3.5 rounded-[3px] border border-[#095436] dark:border-[#34D399] bg-[#0D6E47] dark:bg-[#10B981] inline-block" />
              <span>More</span>
            </div>
          </div>

          {/* Main Heatmap + Weekday Pattern Grid */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
            {/* Calendar Heatmap Matrix */}
            <div className="xl:col-span-8 border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl p-4 bg-[#FAFDFB] dark:bg-[#122219] overflow-x-auto">
              <div className="min-w-[460px]">
                {/* Month Headers Row */}
                <div className="flex items-center mb-1.5 pl-9">
                  <div
                    className="grid gap-1.5 flex-1"
                    style={{ gridTemplateColumns: `repeat(${windowWeeks}, minmax(0, 1fr))` }}
                  >
                    {calendarMatrix.weeks.map((wk) => (
                      <div
                        key={wk.weekStart}
                        className="text-[10px] font-medium text-[#425B4B] dark:text-[#A6C0B0] truncate h-4 leading-4"
                      >
                        {wk.monthLabel}
                      </div>
                    ))}
                  </div>
                </div>

                {/* Weekday Rows (Mon -> Sun) */}
                <div className="flex items-stretch gap-2">
                  <div className="w-7 flex flex-col justify-between gap-1.5 shrink-0 py-0.5">
                    {WEEKDAY_LABELS.map((dayLabel, idx) => (
                      <div
                        key={dayLabel}
                        className={`text-[10px] leading-none flex items-center h-5 sm:h-6 ${
                          idx >= 4
                            ? 'font-semibold text-[#0D6E47] dark:text-[#34D399]'
                            : 'text-[#617869] dark:text-[#7C9887]'
                        }`}
                      >
                        {dayLabel}
                      </div>
                    ))}
                  </div>

                  <div
                    className="grid gap-1.5 flex-1"
                    style={{ gridTemplateColumns: `repeat(${windowWeeks}, minmax(0, 1fr))` }}
                  >
                    {calendarMatrix.weeks.map((wk) => (
                      <div key={wk.weekStart} className="flex flex-col gap-1.5">
                        {wk.days.map((b) => {
                          const isSelected = pinnedDate === b.date;
                          const hasScheduled = b.assignedEvents.length > 0;
                          const tooltip = `${formatReadableDate(b.date)} · Revenue INR ${b.salesRevenue.toLocaleString(
                            'en-IN'
                          )} · ${b.feedbackCount} feedback · ${b.couponsCount} coupons · ${b.rechargesCount} recharges`;

                          return (
                            <button
                              key={b.date}
                              type="button"
                              title={tooltip}
                              aria-label={tooltip}
                              onMouseEnter={() => setHoveredDate(b.date)}
                              onMouseLeave={() => setHoveredDate(null)}
                              onFocus={() => setHoveredDate(b.date)}
                              onBlur={() => setHoveredDate(null)}
                              onClick={() => setPinnedDate(b.date)}
                              className={`relative h-5 sm:h-6 w-full rounded-[3px] border transition-transform duration-150 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0D6E47] dark:focus-visible:ring-[#34D399] ${getCellStyle(
                                b
                              )} ${
                                isSelected
                                  ? 'ring-2 ring-[#0C1C12] dark:ring-[#FACC15] ring-offset-1 dark:ring-offset-[#122219] z-10'
                                  : b.isToday
                                  ? 'ring-1 ring-[#0D6E47] dark:ring-[#34D399]'
                                  : 'hover:scale-[1.08]'
                              } ${
                                hasScheduled && getIntensityLevel(b) === 0
                                  ? 'border-dashed border-[#0D6E47]/50 dark:border-[#34D399]/50'
                                  : ''
                              }`}
                            />
                          );
                        })}
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Quiet Live Hover / Active Readout Bar */}
              <div className="mt-3 pt-2.5 border-t border-[#D7E2D8] dark:border-[#1F3528] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">
                {inspectedBucket ? (
                  <>
                    <span className="font-medium text-[#0C1C12] dark:text-[#ECFDF4]">
                      {formatReadableDate(inspectedBucket.date)}
                      {inspectedBucket.isToday ? ' (Today)' : ''}
                    </span>
                    <span className="font-mono tabular-nums">
                      {inspectedBucket.attendanceRecords[0]?.status ||
                        (inspectedBucket.assignedEvents.length > 0 ? 'Scheduled' : 'No Shift')}{' '}
                      · INR {inspectedBucket.salesRevenue.toLocaleString('en-IN')} · {inspectedBucket.feedbackCount} fb ·{' '}
                      {inspectedBucket.couponsCount} cpn · INR {inspectedBucket.rechargeAmount.toLocaleString('en-IN')} app
                    </span>
                  </>
                ) : (
                  <span>Select any day cell to inspect participation and recorded outputs.</span>
                )}
              </div>
            </div>

            {/* Day-of-Week Output Rhythm */}
            <div className="xl:col-span-4 border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl p-4 bg-white dark:bg-[#122219] space-y-3">
              <div className="flex items-center justify-between">
                <div className="font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">Day-of-Week Rhythm</div>
                <div className="text-[11px] text-[#617869] dark:text-[#7C9887] font-mono tabular-nums">
                  {windowWeeks}W split
                </div>
              </div>

              <div className="space-y-2">
                {windowSummary.dowBuckets.map((d) => {
                  const score = d.outputs + d.activeDays + Math.round(d.revenue / 2500);
                  const pct = score > 0 ? Math.max(8, Math.round((score / windowSummary.maxDowActivity) * 100)) : 0;
                  return (
                    <div key={d.label} className="space-y-1">
                      <div className="flex items-center justify-between text-[11px]">
                        <span
                          className={
                            d.idx >= 4
                              ? 'font-semibold text-[#0D6E47] dark:text-[#34D399]'
                              : 'text-[#425B4B] dark:text-[#A6C0B0]'
                          }
                        >
                          {d.label}
                        </span>
                        <span className="font-mono tabular-nums text-[#425B4B] dark:text-[#A6C0B0]">
                          {d.activeDays}d · INR {d.revenue.toLocaleString('en-IN')}
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-[#E8EFE8] dark:bg-[#1A2E22] overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            d.idx >= 4
                              ? 'bg-[#0D6E47] dark:bg-[#10B981]'
                              : 'bg-[#4ADE80] dark:bg-[#34D399]'
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>

              {windowSummary.bestDay && (
                <div className="pt-2.5 border-t border-[#D7E2D8] dark:border-[#1F3528] flex items-center justify-between text-[11px]">
                  <span className="text-[#425B4B] dark:text-[#A6C0B0]">Peak Output Day</span>
                  <button
                    type="button"
                    onClick={() => setPinnedDate(windowSummary.bestDay!.date)}
                    className="font-mono font-semibold text-[#0D6E47] dark:text-[#34D399] hover:underline cursor-pointer"
                  >
                    {windowSummary.bestDay.date}
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Selected Day Detailed Inspector */}
          {inspectedBucket && (
            <div className="border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl p-4 bg-white dark:bg-[#122219] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#D7E2D8] dark:border-[#1F3528]">
                <div className="flex items-center gap-2">
                  <CalendarDays className="w-4 h-4 text-[#0D6E47] dark:text-[#34D399]" />
                  <span className="font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                    {selectedMember.name} · {formatReadableDate(inspectedBucket.date)}
                  </span>
                </div>
                <div className="text-[11px] font-mono tabular-nums text-[#425B4B] dark:text-[#A6C0B0]">
                  {inspectedBucket.assignedEvents.length} event(s) · {inspectedBucket.attendanceRecords.length}{' '}
                  attendance log(s)
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {/* Attendance & Event Participation */}
                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold text-[#425B4B] dark:text-[#A6C0B0]">
                    Event Participation &amp; Attendance
                  </div>
                  {inspectedBucket.attendanceRecords.length === 0 && inspectedBucket.assignedEvents.length === 0 ? (
                    <div className="text-[11px] text-[#617869] dark:text-[#7C9887]">
                      No event shift or check-in recorded on this date.
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      {inspectedBucket.attendanceRecords.map((a, idx) => (
                        <div
                          key={idx}
                          className="text-[11px] text-[#0C1C12] dark:text-[#ECFDF4] flex items-center justify-between gap-2"
                        >
                          <span className="truncate font-medium">{a.eventName}</span>
                          <span className="font-mono shrink-0 text-[#0D6E47] dark:text-[#34D399]">
                            {a.status} ({a.checkInTime || '--:--'})
                          </span>
                        </div>
                      ))}
                      {inspectedBucket.assignedEvents
                        .filter(
                          (ev) =>
                            !inspectedBucket.attendanceRecords.some((a) => a.eventName === ev.name)
                        )
                        .map((ev) => (
                          <div
                            key={ev.id}
                            className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0] flex items-center justify-between gap-2"
                          >
                            <span className="truncate">{ev.name}</span>
                            <span className="font-mono shrink-0">{ev.status}</span>
                          </div>
                        ))}
                    </div>
                  )}
                </div>

                {/* Sales & Sampling */}
                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold text-[#425B4B] dark:text-[#A6C0B0]">Sales &amp; Trials</div>
                  <div className="grid grid-cols-2 gap-y-1 text-[11px]">
                    <span className="text-[#425B4B] dark:text-[#A6C0B0]">Revenue</span>
                    <span className="text-right font-mono font-semibold text-[#0C1C12] dark:text-[#ECFDF4] tabular-nums">
                      INR {inspectedBucket.salesRevenue.toLocaleString('en-IN')}
                    </span>
                    <span className="text-[#425B4B] dark:text-[#A6C0B0]">Units / Buyers</span>
                    <span className="text-right font-mono text-[#0C1C12] dark:text-[#ECFDF4] tabular-nums">
                      {inspectedBucket.unitsSold} / {inspectedBucket.purchasersCount}
                    </span>
                    <span className="text-[#425B4B] dark:text-[#A6C0B0]">Sampling / Trials</span>
                    <span className="text-right font-mono text-[#0C1C12] dark:text-[#ECFDF4] tabular-nums">
                      {inspectedBucket.samplingUnits} / {inspectedBucket.trialsCount}
                    </span>
                  </div>
                </div>

                {/* Field Captures (Feedback, Coupons, App, Media) */}
                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold text-[#425B4B] dark:text-[#A6C0B0]">Field Captures</div>
                  <div className="grid grid-cols-2 gap-y-1 text-[11px]">
                    <span className="text-[#425B4B] dark:text-[#A6C0B0]">Customer Feedback</span>
                    <span className="text-right font-mono font-semibold text-[#0C1C12] dark:text-[#ECFDF4] tabular-nums">
                      {inspectedBucket.feedbackCount} ({inspectedBucket.positiveFeedbackCount} pos /{' '}
                      {inspectedBucket.negativeFeedbackCount} neg)
                    </span>
                    <span className="text-[#425B4B] dark:text-[#A6C0B0]">Farm Visit Coupons</span>
                    <span className="text-right font-mono text-[#0C1C12] dark:text-[#ECFDF4] tabular-nums">
                      {inspectedBucket.couponsCount} ({inspectedBucket.couponEntries} families)
                    </span>
                    <span className="text-[#425B4B] dark:text-[#A6C0B0]">App Installs / Recharges</span>
                    <span className="text-right font-mono text-[#0C1C12] dark:text-[#ECFDF4] tabular-nums">
                      {inspectedBucket.appInstalls} / INR {inspectedBucket.rechargeAmount.toLocaleString('en-IN')}
                    </span>
                    <span className="text-[#425B4B] dark:text-[#A6C0B0]">Media / Leads / Comp</span>
                    <span className="text-right font-mono text-[#0C1C12] dark:text-[#ECFDF4] tabular-nums">
                      {inspectedBucket.mediaCount} / {inspectedBucket.leadsCount} / {inspectedBucket.competitorsCount}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
