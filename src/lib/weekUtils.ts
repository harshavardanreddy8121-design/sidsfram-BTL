export interface WeekBounds {
  weekKey: string;
  startDate: string; // YYYY-MM-DD (Monday)
  endDate: string;   // YYYY-MM-DD (Sunday)
  label: string;
}

export function getTodayIsoLocal(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseIsoUtc(isoDate: string): Date | null {
  const clean = String(isoDate || '').trim().slice(0, 10);
  const parts = clean.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return null;
  return new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
}

function formatUtcIso(d: Date): string {
  return d.toISOString().slice(0, 10);
}

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatHumanSpan(startIso: string, endIso: string): string {
  const s = parseIsoUtc(startIso);
  const e = parseIsoUtc(endIso);
  if (!s || !e) return `${startIso} – ${endIso}`;
  const sMon = SHORT_MONTHS[s.getUTCMonth()];
  const eMon = SHORT_MONTHS[e.getUTCMonth()];
  const sDay = String(s.getUTCDate()).padStart(2, '0');
  const eDay = String(e.getUTCDate()).padStart(2, '0');
  const eYear = e.getUTCFullYear();
  if (s.getUTCFullYear() === e.getUTCFullYear() && sMon === eMon) {
    return `${sMon} ${sDay} – ${eDay}, ${eYear}`;
  }
  return `${sMon} ${sDay} – ${eMon} ${eDay}, ${eYear}`;
}

/**
 * Computes Monday–Sunday ISO week bounds and canonical ISO weekKey (YYYY-Www).
 */
export function getWeekBounds(dateStr?: string | null): WeekBounds {
  const target = parseIsoUtc(dateStr || getTodayIsoLocal()) || parseIsoUtc(getTodayIsoLocal())!;
  // UTC day: 0=Sun, 1=Mon, ... 6=Sat -> Monday offset
  const dow = target.getUTCDay();
  const diffToMon = dow === 0 ? -6 : 1 - dow;
  const monday = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth(), target.getUTCDate() + diffToMon));
  const sunday = new Date(Date.UTC(monday.getUTCFullYear(), monday.getUTCMonth(), monday.getUTCDate() + 6));

  // ISO week number via Thursday of this week
  const thursday = new Date(Date.UTC(monday.getUTCFullYear(), monday.getUTCMonth(), monday.getUTCDate() + 3));
  const isoYear = thursday.getUTCFullYear();
  const jan1 = new Date(Date.UTC(isoYear, 0, 1));
  const dayOfYear = Math.floor((thursday.getTime() - jan1.getTime()) / 86400000) + 1;
  const weekNum = Math.ceil(dayOfYear / 7);
  const weekKey = `${isoYear}-W${String(weekNum).padStart(2, '0')}`;

  const startDate = formatUtcIso(monday);
  const endDate = formatUtcIso(sunday);
  return {
    weekKey,
    startDate,
    endDate,
    label: formatHumanSpan(startDate, endDate),
  };
}

export function getWeekBoundsFromKey(weekKey: string): WeekBounds | null {
  const m = /^(\d{4})-W(\d{2})$/.exec(String(weekKey || '').trim());
  if (!m) return null;
  const year = Number(m[1]);
  const week = Number(m[2]);
  if (Number.isNaN(year) || Number.isNaN(week) || week < 1 || week > 53) return null;
  const jan4 = new Date(Date.UTC(year, 0, 4));
  const jan4Dow = jan4.getUTCDay() || 7;
  const week1Monday = new Date(Date.UTC(year, 0, 4 - (jan4Dow - 1)));
  const targetMonday = new Date(week1Monday.getTime() + (week - 1) * 7 * 86400000);
  return getWeekBounds(formatUtcIso(targetMonday));
}

export function isDateInWeek(dateStr: string | null | undefined, bounds: WeekBounds): boolean {
  const iso = String(dateStr || '').trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  return iso >= bounds.startDate && iso <= bounds.endDate;
}

export function isEventInWeek(
  ev: { eventDate?: string | null; endDate?: string | null; weekKey?: string | null },
  bounds: WeekBounds
): boolean {
  if (ev.weekKey && ev.weekKey === bounds.weekKey) return true;
  const start = String(ev.eventDate || '').trim().slice(0, 10);
  const end = String(ev.endDate || ev.eventDate || '').trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) return false;
  const effectiveEnd = /^\d{4}-\d{2}-\d{2}$/.test(end) ? end : start;
  return start <= bounds.endDate && effectiveEnd >= bounds.startDate;
}

export function collectPastWeeks(dates: (string | null | undefined)[], currentWeekKey: string): WeekBounds[] {
  const map = new Map<string, WeekBounds>();
  for (const d of dates) {
    const clean = String(d || '').trim().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) continue;
    const wb = getWeekBounds(clean);
    if (wb.weekKey !== currentWeekKey) {
      map.set(wb.weekKey, wb);
    }
  }
  return Array.from(map.values()).sort((a, b) => b.startDate.localeCompare(a.startDate));
}
