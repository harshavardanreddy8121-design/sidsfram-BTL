import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  ExternalLink,
  Loader2,
  LocateFixed,
  LogOut,
  MapPin,
  Navigation,
  RefreshCw,
  UserCheck,
} from 'lucide-react';
import {
  AttendanceOverviewRecord,
  isUserFullTimerOrLeader,
  listAttendanceOverviewFs,
  saveAttendanceFs,
} from '../lib/firestoreStore';
import {
  captureAttendanceGeoTag,
  formatGeoDisplayAddress,
  formatMapsPinUrl,
  formatShortCoords,
} from '../lib/geoTag';
import { getTodayIsoLocal } from '../lib/weekUtils';
import { BtlEvent, DbUser, NavPage } from '../types';

type WeekendDay = 'Friday' | 'Saturday' | 'Sunday';

interface AttendanceGeoCheckInPanelProps {
  currentUser: DbUser;
  events: BtlEvent[];
  selectedEventId?: string;
  onSelectEventId?: (eventId: string) => void;
  onNavigate?: (page: NavPage, eventId?: string) => void;
  variant: 'intern' | 'executive';
  maxRows?: number;
}

function addDaysIso(isoDate: string, days: number): string {
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return isoDate;
  const utc = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + days));
  return utc.toISOString().slice(0, 10);
}

function getWeekendDatesMap(startDate: string): Record<WeekendDay, string> {
  return {
    Friday: startDate,
    Saturday: addDaysIso(startDate, 1),
    Sunday: addDaysIso(startDate, 2),
  };
}

function inferDefaultDay(ev: BtlEvent | undefined): WeekendDay {
  const today = getTodayIsoLocal();
  if (ev?.eventDate) {
    const map = getWeekendDatesMap(ev.eventDate);
    if (map.Friday === today) return 'Friday';
    if (map.Saturday === today) return 'Saturday';
    if (map.Sunday === today) return 'Sunday';
  }
  const dow = new Date().getDay();
  if (dow === 6) return 'Saturday';
  if (dow === 0) return 'Sunday';
  return 'Friday';
}

function getCurrentTimeHHMM(): string {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
}

function matchesOwnAttendance(rec: AttendanceOverviewRecord, user: DbUser): boolean {
  const myName = (user.name || '').trim().toLowerCase();
  const memberLower = (rec.memberName || '').trim().toLowerCase();
  if (myName && memberLower) {
    if (
      memberLower === myName ||
      (myName.length >= 3 && (memberLower.startsWith(`${myName} `) || myName.startsWith(`${memberLower} `)))
    ) {
      return true;
    }
  }
  const emailLocal = (user.email || '').split('@')[0]?.trim().toLowerCase();
  if (emailLocal && emailLocal.length >= 3 && memberLower === emailLocal) return true;
  if (rec.recordedBy && rec.recordedBy === user.uid && !memberLower) return true;
  return false;
}

export const AttendanceGeoCheckInPanel: React.FC<AttendanceGeoCheckInPanelProps> = ({
  currentUser,
  events,
  selectedEventId,
  onSelectEventId,
  onNavigate,
  variant,
  maxRows = 12,
}) => {
  const isFullTimer = isUserFullTimerOrLeader(currentUser);
  const [localEventId, setLocalEventId] = useState<string>('');
  const [selectedDay, setSelectedDay] = useState<WeekendDay>('Friday');
  const [records, setRecords] = useState<AttendanceOverviewRecord[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(true);
  const [busyMode, setBusyMode] = useState<'checkIn' | 'checkOut' | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [geoWarning, setGeoWarning] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showAllTeam, setShowAllTeam] = useState(variant === 'executive');

  const activeEventId = selectedEventId || localEventId || events[0]?.id || '';
  const activeEvent = useMemo(
    () => events.find((e) => e.id === activeEventId) || events[0],
    [events, activeEventId]
  );

  useEffect(() => {
    if (!localEventId && events.length > 0) {
      setLocalEventId(events[0].id);
    }
  }, [events, localEventId]);

  useEffect(() => {
    setSelectedDay(inferDefaultDay(activeEvent));
  }, [activeEvent?.id]);

  const loadAttendanceLogs = async () => {
    setLoadingLogs(true);
    try {
      const res = await listAttendanceOverviewFs(currentUser);
      setRecords(res.records || []);
    } catch {
      // keep existing logs if transient error
    } finally {
      setLoadingLogs(false);
    }
  };

  useEffect(() => {
    loadAttendanceLogs();
  }, [currentUser.uid, events.length]);

  const dayDates = useMemo(
    () => getWeekendDatesMap(activeEvent?.eventDate || getTodayIsoLocal()),
    [activeEvent?.eventDate]
  );

  const myCurrentDayRecord = useMemo(() => {
    if (!activeEvent) return undefined;
    return records.find(
      (r) =>
        r.eventId === activeEvent.id &&
        r.eventDay === selectedDay &&
        matchesOwnAttendance(r, currentUser)
    );
  }, [records, activeEvent, selectedDay, currentUser]);

  const displayedRecords = useMemo(() => {
    const activeWeekOnly = records.filter((r) => r.inActiveWeek);
    const pool = activeWeekOnly.length > 0 ? activeWeekOnly : records;
    const filtered =
      variant === 'executive' && showAllTeam
        ? pool
        : pool.filter((r) => matchesOwnAttendance(r, currentUser));
    return filtered.slice(0, maxRows);
  }, [records, variant, showAllTeam, currentUser, maxRows]);

  const handleGeoCheckInOrOut = async (mode: 'checkIn' | 'checkOut') => {
    if (!activeEvent) return;
    setBusyMode(mode);
    setErrorMsg(null);
    setStatusNotice(null);
    setGeoWarning(null);

    try {
      const { geo, error: gpsErr } = await captureAttendanceGeoTag(8000);
      if (gpsErr) setGeoWarning(gpsErr);

      const nowTime = getCurrentTimeHHMM();
      const targetName = myCurrentDayRecord?.memberName || currentUser.name || 'Field Member';
      const targetRole =
        myCurrentDayRecord?.roleInEvent ||
        (isFullTimer ? 'Field Executive' : 'Intern');

      await saveAttendanceFs(activeEvent, currentUser, {
        attendanceId: myCurrentDayRecord?.id,
        eventDay: selectedDay,
        attendanceDate: dayDates[selectedDay],
        memberName: targetName,
        roleInEvent: targetRole,
        status:
          mode === 'checkIn'
            ? 'Present'
            : myCurrentDayRecord?.status === 'Late'
            ? 'Late'
            : 'Present',
        checkInTime:
          mode === 'checkIn'
            ? nowTime
            : myCurrentDayRecord?.checkInTime || activeEvent.startTime || nowTime,
        checkOutTime:
          mode === 'checkOut'
            ? nowTime
            : myCurrentDayRecord?.checkOutTime || null,
        checkInGeo: mode === 'checkIn' && geo ? geo : undefined,
        checkOutGeo: mode === 'checkOut' && geo ? geo : undefined,
        notes: myCurrentDayRecord?.notes || null,
      });

      await loadAttendanceLogs();
      const capturedAddr = geo ? geo.address || geo.locationLabel : '';
      setStatusNotice(
        mode === 'checkIn'
          ? capturedAddr
            ? `Checked in at ${nowTime} · Address: ${capturedAddr}`
            : `Checked in at ${nowTime}`
          : capturedAddr
          ? `Checked out at ${nowTime} · Address: ${capturedAddr}`
          : `Checked out at ${nowTime}`
      );
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to record attendance.');
    } finally {
      setBusyMode(null);
    }
  };

  const eventLabel = (ev: BtlEvent) => {
    const fm = ev.fmNumber || ev.smNumber;
    return `${fm ? `FM ${fm}` : ev.eventCode} — ${ev.name}`;
  };

  return (
    <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-4 sm:p-5 space-y-4 text-xs">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#E2EAE3] dark:border-[#1B3124] pb-3.5">
        <div className="flex items-start gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-[#E8F5ED] dark:bg-[#13291E] border border-[#BBF7D0] dark:border-[#1F3D2C] flex items-center justify-center shrink-0">
            <MapPin className="w-4 h-4 text-[#0D6E47] dark:text-[#34D399]" />
          </div>
          <div>
            <h3 className="font-display text-sm sm:text-base font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
              {variant === 'executive'
                ? 'Geo-Tagged Attendance & Field Check-In Log'
                : 'My Attendance Check-In (Geo-Tagged)'}
            </h3>
            <p className="text-[11px] text-[#617869] dark:text-[#86A392]">
              {variant === 'executive'
                ? 'Check in with live GPS location and verify exact field check-in locations across your team.'
                : 'Tap Check In at the event stall — automatically records your time and live GPS location.'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {variant === 'executive' && (
            <div className="inline-flex p-0.5 rounded-lg bg-[#F3F6F3] dark:bg-[#122219] border border-[#D7E2D8] dark:border-[#1F3528]">
              <button
                type="button"
                onClick={() => setShowAllTeam(true)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer whitespace-nowrap transition-colors ${
                  showAllTeam
                    ? 'bg-[#0D6E47] dark:bg-[#10B981] text-white dark:text-[#04120B]'
                    : 'text-[#425B4B] dark:text-[#A6C0B0]'
                }`}
              >
                Team Logs
              </button>
              <button
                type="button"
                onClick={() => setShowAllTeam(false)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer whitespace-nowrap transition-colors ${
                  !showAllTeam
                    ? 'bg-[#0D6E47] dark:bg-[#10B981] text-white dark:text-[#04120B]'
                    : 'text-[#425B4B] dark:text-[#A6C0B0]'
                }`}
              >
                My Logs
              </button>
            </div>
          )}
          <button
            type="button"
            onClick={loadAttendanceLogs}
            title="Refresh attendance logs"
            aria-label="Refresh attendance logs"
            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl border border-[#D7E2D8] dark:border-[#223A2C] bg-[#FAFDFB] dark:bg-[#122219] text-[#425B4B] dark:text-[#A6C0B0] hover:border-[#0D6E47] cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingLogs ? 'animate-spin' : ''}`} />
          </button>
          {onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate('attendance')}
              className="px-3 py-1.5 min-h-[36px] rounded-xl border border-[#D7E2D8] dark:border-[#223A2C] text-[11px] font-semibold text-[#0D6E47] dark:text-[#34D399] hover:bg-[#F0F7F2] dark:hover:bg-[#13291E] cursor-pointer whitespace-nowrap"
            >
              Full Attendance
            </button>
          )}
        </div>
      </div>

      {/* 1-Tap Geo-Tagged Check-In Controls */}
      {events.length === 0 ? (
        <div className="p-4 rounded-xl border border-[#E2EAE3] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219] text-[#617869] dark:text-[#86A392]">
          No active events scheduled for this week yet.
        </div>
      ) : (
        <div className="p-3.5 sm:p-4 rounded-xl border border-[#BBF7D0] dark:border-[#1F3D2C] bg-[#F8FCF9] dark:bg-[#122219] space-y-3">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5 items-center">
            <div className="lg:col-span-5">
              <div className="flex items-center justify-between gap-2 mb-1">
                <label className="block text-[10px] font-semibold uppercase tracking-wider text-[#425B4B] dark:text-[#A6C0B0]">
                  Scheduled Event for Check-In
                </label>
                {onNavigate && activeEvent && (
                  <button
                    type="button"
                    onClick={() => onNavigate('event-details', activeEvent.id)}
                    className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#0D6E47] dark:text-[#34D399] hover:underline cursor-pointer"
                  >
                    <span>Open Event</span>
                    <ExternalLink className="w-2.5 h-2.5" />
                  </button>
                )}
              </div>
              <select
                value={activeEvent?.id || ''}
                onChange={(e) => {
                  setLocalEventId(e.target.value);
                  onSelectEventId?.(e.target.value);
                }}
                className="w-full min-h-[42px] px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#0F1C15] text-xs font-medium text-[#0C1C12] dark:text-[#ECFDF4] focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
              >
                {events.map((ev) => (
                  <option key={ev.id} value={ev.id}>
                    {eventLabel(ev)}
                  </option>
                ))}
              </select>
              {activeEvent && (
                <div className="mt-1 text-[10px] text-[#617869] dark:text-[#86A392] truncate">
                  Venue: {activeEvent.venueName && activeEvent.venueName !== activeEvent.location ? `${activeEvent.venueName}, ${activeEvent.location}` : activeEvent.location}
                </div>
              )}
            </div>

            <div className="lg:col-span-3">
              <label className="block text-[10px] font-semibold uppercase tracking-wider text-[#425B4B] dark:text-[#A6C0B0] mb-1">
                Event Day
              </label>
              <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#223A2C]">
                {(['Friday', 'Saturday', 'Sunday'] as WeekendDay[]).map((day) => (
                  <button
                    key={day}
                    type="button"
                    onClick={() => setSelectedDay(day)}
                    className={`min-h-[34px] px-1.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors ${
                      selectedDay === day
                        ? 'bg-[#0D6E47] dark:bg-[#10B981] text-white dark:text-[#04120B]'
                        : 'text-[#425B4B] dark:text-[#A6C0B0]'
                    }`}
                  >
                    {day.slice(0, 3)}
                  </button>
                ))}
              </div>
            </div>

            <div className="lg:col-span-4 flex flex-col sm:flex-row gap-2 lg:self-end">
              <button
                type="button"
                disabled={busyMode !== null || !activeEvent}
                onClick={() => handleGeoCheckInOrOut('checkIn')}
                className="flex-1 min-h-[42px] px-3.5 py-2 rounded-xl bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:hover:bg-[#059669] text-white dark:text-[#04120B] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60 whitespace-nowrap transition-colors"
              >
                {busyMode === 'checkIn' ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                    <span>Capturing Address...</span>
                  </>
                ) : (
                  <>
                    <LocateFixed className="w-4 h-4 shrink-0" />
                    <span>{myCurrentDayRecord?.checkInTime ? 'Update Check-In Address' : 'Check In (Geo-Tag)'}</span>
                  </>
                )}
              </button>

              <button
                type="button"
                disabled={busyMode !== null || !activeEvent}
                onClick={() => handleGeoCheckInOrOut('checkOut')}
                className="min-h-[42px] px-3.5 py-2 rounded-xl border border-[#0D6E47] dark:border-[#34D399] bg-white dark:bg-[#0F1C15] text-[#0D6E47] dark:text-[#34D399] hover:bg-[#F0F7F2] dark:hover:bg-[#15261D] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60 whitespace-nowrap transition-colors"
              >
                {busyMode === 'checkOut' ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                    <span>Address...</span>
                  </>
                ) : (
                  <>
                    <LogOut className="w-3.5 h-3.5 shrink-0" />
                    <span>Check Out</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Live Check-In & Geo Status Banner for Selected Event + Day */}
          <div className="flex flex-wrap items-start justify-between gap-2 pt-2 border-t border-[#D7E2D8] dark:border-[#1F3528] text-[11px]">
            {myCurrentDayRecord ? (
              <div className="space-y-1 text-[#0C1C12] dark:text-[#ECFDF4] w-full">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="inline-flex items-center gap-1 font-semibold text-[#0D6E47] dark:text-[#34D399]">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {myCurrentDayRecord.status} · {selectedDay} ({dayDates[selectedDay]})
                  </span>
                  <span className="font-mono">
                    In: {myCurrentDayRecord.checkInTime || '—'}
                    {myCurrentDayRecord.checkOutTime ? ` · Out: ${myCurrentDayRecord.checkOutTime}` : ''}
                  </span>
                </div>
                {(() => {
                  const clearAddr = formatGeoDisplayAddress({
                    address: myCurrentDayRecord.checkInAddress,
                    locationLabel: myCurrentDayRecord.checkInLocationLabel,
                    lat: myCurrentDayRecord.checkInLat,
                    lng: myCurrentDayRecord.checkInLng,
                  });
                  if (typeof myCurrentDayRecord.checkInLat === 'number' && typeof myCurrentDayRecord.checkInLng === 'number') {
                    return (
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <a
                          href={formatMapsPinUrl(myCurrentDayRecord.checkInLat, myCurrentDayRecord.checkInLng)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-start gap-1.5 text-[#0D6E47] dark:text-[#34D399] font-medium hover:underline min-w-0 flex-1"
                        >
                          <Navigation className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                          <span className="break-words leading-snug">{clearAddr}</span>
                          <ExternalLink className="w-3 h-3 mt-0.5 shrink-0" />
                        </a>
                        <span className="font-mono text-[10px] text-[#617869] dark:text-[#86A392] shrink-0">
                          {formatShortCoords(myCurrentDayRecord.checkInLat, myCurrentDayRecord.checkInLng)}
                          {myCurrentDayRecord.checkInAccuracyM ? ` ±${myCurrentDayRecord.checkInAccuracyM}m` : ''}
                        </span>
                      </div>
                    );
                  }
                  if (clearAddr) {
                    return <div className="text-[#425B4B] dark:text-[#A6C0B0] break-words">{clearAddr}</div>;
                  }
                  return (
                    <span className="text-[#617869] dark:text-[#86A392]">
                      Tap &ldquo;Update Check-In Address&rdquo; to attach live address
                    </span>
                  );
                })()}
              </div>
            ) : (
              <span className="text-[#617869] dark:text-[#86A392]">
                Not checked in yet for <strong className="text-[#0C1C12] dark:text-[#ECFDF4]">{selectedDay} ({dayDates[selectedDay]})</strong> — tap Check In to record time &amp; address.
              </span>
            )}
          </div>
        </div>
      )}

      {statusNotice && (
        <div className="p-3 rounded-xl border border-[#BBF7D0] dark:border-[#1F3D2C] bg-[#ECFDF5] dark:bg-[#13291E] text-[#065F46] dark:text-[#34D399] flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{statusNotice}</span>
        </div>
      )}

      {geoWarning && (
        <div className="p-2.5 rounded-xl border border-[#FDE68A] dark:border-[#78350F] bg-[#FFFBEB] dark:bg-[#231C0F] text-[#92400E] dark:text-[#FDE68A] text-[11px]">
          {geoWarning}
        </div>
      )}

      {errorMsg && (
        <div className="p-2.5 rounded-xl border border-[#FECACA] dark:border-[#7F1D1D] bg-[#FEF2F2] dark:bg-[#2A1215] text-[#991B1B] dark:text-[#FCA5A5]">
          {errorMsg}
        </div>
      )}

      {/* Attendance & Geo-Tag Log Table / Cards */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[#425B4B] dark:text-[#A6C0B0] flex items-center gap-1.5">
            <UserCheck className="w-3.5 h-3.5 text-[#0D6E47] dark:text-[#34D399]" />
            {variant === 'executive' && showAllTeam
              ? `Recent Team Check-In Geo-Logs (${displayedRecords.length})`
              : `My Attendance & Geo-Tag Log (${displayedRecords.length})`}
          </span>
        </div>

        {loadingLogs && displayedRecords.length === 0 ? (
          <div className="p-4 rounded-xl border border-[#E2EAE3] dark:border-[#1F3528] text-[#617869] dark:text-[#86A392]">
            Loading attendance logs...
          </div>
        ) : displayedRecords.length === 0 ? (
          <div className="p-4 rounded-xl border border-[#E2EAE3] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219] text-[#617869] dark:text-[#86A392]">
            No check-ins recorded yet. Tap <strong>Check In (Geo-Tag)</strong> above to log your time and GPS location.
          </div>
        ) : (
          <>
            {/* Mobile Cards */}
            <div className="md:hidden divide-y divide-[#E2EAE3] dark:divide-[#1F3528] border border-[#E2EAE3] dark:border-[#1F3528] rounded-xl overflow-hidden">
              {displayedRecords.map((r) => {
                const hasInGeo = typeof r.checkInLat === 'number' && typeof r.checkInLng === 'number';
                const hasOutGeo = typeof r.checkOutLat === 'number' && typeof r.checkOutLng === 'number';
                return (
                  <div key={r.id} className="p-3 space-y-1.5 bg-white dark:bg-[#0F1C15]">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-semibold text-[#0C1C12] dark:text-[#ECFDF4] truncate">
                          {r.memberName} · <span className="font-normal text-[#425B4B] dark:text-[#A6C0B0]">{r.roleInEvent}</span>
                        </div>
                        <div className="text-[11px] text-[#617869] dark:text-[#86A392] truncate">
                          {r.eventName} · {r.eventDay} ({r.attendanceDate})
                        </div>
                      </div>
                      <span className="px-2 py-0.5 rounded-md border border-[#BBF7D0] dark:border-[#1F3D2C] bg-[#ECFDF5] dark:bg-[#13291E] text-[#0D6E47] dark:text-[#34D399] font-semibold text-[10px] shrink-0">
                        {r.status}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] text-[#0C1C12] dark:text-[#ECFDF4]">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3 h-3 text-[#0D6E47] dark:text-[#34D399]" />
                        In: {r.checkInTime || '—'}
                      </span>
                      {r.checkOutTime && <span>Out: {r.checkOutTime}</span>}
                    </div>
                    {hasInGeo ? (
                      <div className="flex flex-col gap-1 text-[11px]">
                        <a
                          href={formatMapsPinUrl(r.checkInLat!, r.checkInLng!)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-start gap-1 text-[#0D6E47] dark:text-[#34D399] font-medium hover:underline"
                        >
                          <MapPin className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                          <span className="break-words leading-snug">
                            {formatGeoDisplayAddress({
                              address: r.checkInAddress,
                              locationLabel: r.checkInLocationLabel,
                              lat: r.checkInLat,
                              lng: r.checkInLng,
                            })}
                          </span>
                          <ExternalLink className="w-3 h-3 mt-0.5 shrink-0" />
                        </a>
                        <div className="font-mono text-[10px] text-[#617869] dark:text-[#86A392]">
                          GPS: {formatShortCoords(r.checkInLat!, r.checkInLng!)}
                          {r.checkInAccuracyM ? ` (±${r.checkInAccuracyM}m)` : ''}
                        </div>
                        {hasOutGeo && (
                          <a
                            href={formatMapsPinUrl(r.checkOutLat!, r.checkOutLng!)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-start gap-1 text-[#425B4B] dark:text-[#A6C0B0] hover:underline"
                          >
                            <span className="break-words leading-snug">
                              Out: {formatGeoDisplayAddress({
                                address: r.checkOutLocationLabel,
                                locationLabel: r.checkOutLocationLabel,
                                lat: r.checkOutLat,
                                lng: r.checkOutLng,
                              })}
                            </span>
                            <ExternalLink className="w-2.5 h-2.5 mt-0.5 shrink-0" />
                          </a>
                        )}
                      </div>
                    ) : r.checkInAddress || r.checkInLocationLabel ? (
                      <div className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0] break-words">
                        {r.checkInAddress || r.checkInLocationLabel}
                      </div>
                    ) : (
                      <div className="text-[11px] text-[#617869] dark:text-[#86A392]">
                        Location not geo-tagged
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto border border-[#E2EAE3] dark:border-[#1F3528] rounded-xl">
              <table className="w-full text-left">
                <thead className="bg-[#FAFDFB] dark:bg-[#122219] text-[#425B4B] dark:text-[#A6C0B0] border-b border-[#E2EAE3] dark:border-[#1F3528]">
                  <tr>
                    <th className="py-2 px-3 font-medium">Member</th>
                    <th className="py-2 px-3 font-medium">Event &amp; Day</th>
                    <th className="py-2 px-3 font-medium">Check-In / Out</th>
                    <th className="py-2 px-3 font-medium">Check-In Geo-Tag Location</th>
                    <th className="py-2 px-3 font-medium text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2EAE3] dark:divide-[#1F3528]">
                  {displayedRecords.map((r) => {
                    const hasInGeo = typeof r.checkInLat === 'number' && typeof r.checkInLng === 'number';
                    const hasOutGeo = typeof r.checkOutLat === 'number' && typeof r.checkOutLng === 'number';
                    return (
                      <tr
                        key={r.id}
                        className="hover:bg-[#FAFDFB] dark:hover:bg-[#15261D]"
                      >
                        <td className="py-2 px-3">
                          <div className="font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">{r.memberName}</div>
                          <div className="text-[10px] text-[#617869] dark:text-[#86A392]">{r.roleInEvent}</div>
                        </td>
                        <td className="py-2 px-3">
                          <div className="font-medium text-[#0C1C12] dark:text-[#ECFDF4] truncate max-w-[200px]">
                            {r.eventName}
                          </div>
                          <div className="text-[10px] font-mono text-[#617869] dark:text-[#86A392]">
                            {r.eventDay} · {r.attendanceDate}
                          </div>
                        </td>
                        <td className="py-2 px-3 font-mono whitespace-nowrap text-[#0C1C12] dark:text-[#ECFDF4]">
                          <div className="text-[#0D6E47] dark:text-[#34D399] font-semibold">
                            In: {r.checkInTime || '—'}
                          </div>
                          {r.checkOutTime && (
                            <div className="text-[10px] text-[#617869] dark:text-[#86A392]">
                              Out: {r.checkOutTime}
                            </div>
                          )}
                        </td>
                        <td className="py-2 px-3 max-w-[300px]">
                          {hasInGeo ? (
                            <div className="space-y-0.5">
                              <a
                                href={formatMapsPinUrl(r.checkInLat!, r.checkInLng!)}
                                target="_blank"
                                rel="noopener noreferrer"
                                title={formatGeoDisplayAddress({
                                  address: r.checkInAddress,
                                  locationLabel: r.checkInLocationLabel,
                                  lat: r.checkInLat,
                                  lng: r.checkInLng,
                                })}
                                className="inline-flex items-start gap-1 text-[#0D6E47] dark:text-[#34D399] font-medium hover:underline"
                              >
                                <MapPin className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                                <span className="break-words leading-snug">
                                  {formatGeoDisplayAddress({
                                    address: r.checkInAddress,
                                    locationLabel: r.checkInLocationLabel,
                                    lat: r.checkInLat,
                                    lng: r.checkInLng,
                                  })}
                                </span>
                                <ExternalLink className="w-3 h-3 mt-0.5 shrink-0" />
                              </a>
                              <div className="text-[10px] font-mono text-[#617869] dark:text-[#86A392]">
                                {formatShortCoords(r.checkInLat!, r.checkInLng!)}
                                {r.checkInAccuracyM ? ` (±${r.checkInAccuracyM}m)` : ''}
                                {hasOutGeo && (
                                  <span>
                                    {' · '}
                                    <a
                                      href={formatMapsPinUrl(r.checkOutLat!, r.checkOutLng!)}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="hover:underline"
                                    >
                                      Out pin
                                    </a>
                                  </span>
                                )}
                              </div>
                            </div>
                          ) : r.checkInAddress || r.checkInLocationLabel ? (
                            <span className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0] break-words leading-snug">
                              {r.checkInAddress || r.checkInLocationLabel}
                            </span>
                          ) : (
                            <span className="text-[11px] text-[#617869] dark:text-[#86A392]">
                              No GPS tag
                            </span>
                          )}
                        </td>
                        <td className="py-2 px-3 text-right">
                          <span className="inline-block px-2 py-0.5 rounded-md border border-[#BBF7D0] dark:border-[#1F3D2C] bg-[#ECFDF5] dark:bg-[#13291E] text-[#0D6E47] dark:text-[#34D399] font-semibold text-[10px]">
                            {r.status}
                          </span>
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
    </div>
  );
};
