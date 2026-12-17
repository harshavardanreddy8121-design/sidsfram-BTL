import React, { useEffect, useMemo, useState } from 'react';
import {
  CalendarDays,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Download,
  ExternalLink,
  MapPin,
  RefreshCw,
  Search,
  UserCheck,
  Users,
  XCircle,
} from 'lucide-react';
import { exportRowsToCsv } from '../lib/exportUtils';
import { formatGeoDisplayAddress, formatMapsPinUrl, formatShortCoords } from '../lib/geoTag';
import {
  AttendanceOverviewDataset,
  AttendanceOverviewRecord,
  isUserFullTimerOrLeader,
  listAttendanceOverviewFs,
} from '../lib/firestoreStore';
import { BtlEvent, DbUser, NavPage } from '../types';

interface AttendanceViewProps {
  currentUser: DbUser;
  onNavigate: (page: NavPage, eventId?: string) => void;
}

const STATUS_BADGE: Record<string, string> = {
  Present: 'bg-[#DCFCE7] text-[#166534] border-[#BBF7D0]',
  Late: 'bg-[#FEF3C7] text-[#92400E] border-[#FDE68A]',
  Absent: 'bg-[#FEE2E2] text-[#991B1B] border-[#FECACA]',
  Pending: 'bg-[#F3F7F4] text-[#526658] border-[#E2EAE3]',
};

const formatEventRef = (ev: Pick<BtlEvent, 'fmNumber' | 'smNumber' | 'eventCode'>) => {
  const fm = ev.fmNumber || ev.smNumber;
  return fm ? `FM ${fm}` : ev.eventCode;
};

export const AttendanceView: React.FC<AttendanceViewProps> = ({ currentUser, onNavigate }) => {
  const isFullTimer = isUserFullTimerOrLeader(currentUser);
  const [dataset, setDataset] = useState<AttendanceOverviewDataset | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [scope, setScope] = useState<'week' | 'all'>('week');
  const [execTab, setExecTab] = useState<'event-wise' | 'overall'>('event-wise');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'Present' | 'Late' | 'Absent' | 'Pending'>('ALL');
  const [search, setSearch] = useState('');

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await listAttendanceOverviewFs(currentUser);
      setDataset(res);
    } catch (err: any) {
      setError(err?.message || 'Unable to load attendance records.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [currentUser.uid]);

  const scopedEvents = useMemo(() => {
    const list = dataset?.events || [];
    if (scope === 'all') return list;
    return list.filter((e) => e.inActiveWeek);
  }, [dataset, scope]);

  const scopedRecords = useMemo(() => {
    const list = dataset?.records || [];
    return list.filter((r) => {
      if (scope === 'week' && !r.inActiveWeek) return false;
      if (statusFilter !== 'ALL' && r.status !== statusFilter) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        const hay = [
          r.eventName,
          r.eventCode,
          r.fmNumber,
          r.eventLocation,
          r.memberName,
          r.roleInEvent,
          r.attendanceDate,
          r.eventDay,
          r.status,
          r.checkInTime,
          r.checkInLocationLabel,
          r.checkInAddress,
          r.checkOutLocationLabel,
          r.notes,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [dataset, scope, statusFilter, search]);

  const filteredEventsWithAttendance = useMemo(() => {
    const q = search.trim().toLowerCase();
    const byEvent = new Map<string, AttendanceOverviewRecord[]>();
    for (const r of scopedRecords) {
      if (!byEvent.has(r.eventId)) byEvent.set(r.eventId, []);
      byEvent.get(r.eventId)!.push(r);
    }

    return scopedEvents
      .map((ev) => ({
        event: ev,
        records: (byEvent.get(ev.id) || []).sort((a, b) =>
          String(a.attendanceDate || '').localeCompare(String(b.attendanceDate || '')) ||
          String(a.checkInTime || '').localeCompare(String(b.checkInTime || ''))
        ),
      }))
      .filter(({ event, records }) => {
        if (statusFilter !== 'ALL') {
          return records.length > 0;
        }
        if (q) {
          if (records.length > 0) return true;
          const evHay = [
            event.name,
            event.eventCode,
            event.fmNumber,
            event.smNumber,
            event.location,
            event.eventDate,
            event.pocName,
            event.teamLeaderName,
          ]
            .filter(Boolean)
            .join(' ')
            .toLowerCase();
          return evHay.includes(q);
        }
        return true;
      });
  }, [scopedEvents, scopedRecords, search, statusFilter]);

  const memberSummaries = useMemo(() => {
    const map = new Map<
      string,
      {
        memberName: string;
        roleInEvent: string;
        eventIds: Set<string>;
        present: number;
        late: number;
        absent: number;
        pending: number;
        totalLogs: number;
        lastCheckInTime: string;
        lastDate: string;
        lastEventName: string;
      }
    >();

    for (const r of scopedRecords) {
      const clean = r.memberName.trim() || 'Team Member';
      const key = clean.toLowerCase();
      if (!map.has(key)) {
        map.set(key, {
          memberName: clean,
          roleInEvent: r.roleInEvent || 'Field Member',
          eventIds: new Set<string>(),
          present: 0,
          late: 0,
          absent: 0,
          pending: 0,
          totalLogs: 0,
          lastCheckInTime: '',
          lastDate: '',
          lastEventName: '',
        });
      }
      const item = map.get(key)!;
      item.eventIds.add(r.eventId);
      item.totalLogs += 1;
      if (r.status === 'Present') item.present += 1;
      else if (r.status === 'Late') item.late += 1;
      else if (r.status === 'Absent') item.absent += 1;
      else item.pending += 1;

      const cmpDate = `${r.attendanceDate || r.eventDate || ''} ${r.checkInTime || ''}`;
      const curDate = `${item.lastDate} ${item.lastCheckInTime}`;
      if (!item.lastDate || cmpDate > curDate) {
        item.lastDate = r.attendanceDate || r.eventDate || '';
        item.lastCheckInTime = r.checkInTime || '';
        item.lastEventName = r.eventName;
      }
    }

    return Array.from(map.values()).sort(
      (a, b) => b.present + b.late - (a.present + a.late) || a.memberName.localeCompare(b.memberName)
    );
  }, [scopedRecords]);

  const stats = useMemo(() => {
    const present = scopedRecords.filter((r) => r.status === 'Present').length;
    const late = scopedRecords.filter((r) => r.status === 'Late').length;
    const absent = scopedRecords.filter((r) => r.status === 'Absent').length;
    const checkedIn = present + late;
    const markedTotal = present + late + absent;
    const rate = markedTotal > 0 ? Math.round((checkedIn / markedTotal) * 100) : 0;
    const eventsWithAttendance = new Set(scopedRecords.map((r) => r.eventId)).size;
    return {
      totalEvents: scopedEvents.length,
      eventsWithAttendance,
      present,
      late,
      absent,
      checkedIn,
      rate,
      uniqueMembers: memberSummaries.length,
    };
  }, [scopedEvents, scopedRecords, memberSummaries]);

  const handleExportCsv = () => {
    if (scopedRecords.length === 0) return;
    const rows = scopedRecords.map((r) => ({
      Event: r.eventName,
      Code: formatEventRef({ fmNumber: r.fmNumber, eventCode: r.eventCode }),
      Location: r.eventLocation,
      EventDate: r.eventDate,
      Day: r.eventDay,
      AttendanceDate: r.attendanceDate,
      Member: r.memberName,
      Role: r.roleInEvent,
      Status: r.status,
      CheckInTime: r.checkInTime || '-',
      CheckInLocation: r.checkInLocationLabel || r.checkInAddress || '-',
      CheckInCoordinates:
        r.checkInLat != null && r.checkInLng != null
          ? `${r.checkInLat.toFixed(6)}, ${r.checkInLng.toFixed(6)}`
          : '-',
      CheckOutTime: r.checkOutTime || '-',
      CheckOutLocation: r.checkOutLocationLabel || '-',
      CheckOutCoordinates:
        r.checkOutLat != null && r.checkOutLng != null
          ? `${r.checkOutLat.toFixed(6)}, ${r.checkOutLng.toFixed(6)}`
          : '-',
      RecordedBy: r.recordedByName || '-',
      Notes: r.notes || '',
    }));
    exportRowsToCsv(`sidsfarm_attendance_${scope}`, rows);
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-24 bg-white border border-[#E2EAE3] rounded-xl animate-pulse" />
          ))}
        </div>
        <div className="h-64 bg-white border border-[#E2EAE3] rounded-xl animate-pulse" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="bg-white border border-[#FECACA] rounded-xl p-6 text-xs text-[#991B1B] flex items-center justify-between">
        <span>{error}</span>
        <button
          type="button"
          onClick={loadData}
          className="px-4 py-2 bg-[#166534] text-white rounded-lg font-medium cursor-pointer"
        >
          Retry
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6 text-xs">
      {/* Summary KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-white border border-[#E2EAE3] rounded-xl p-4">
          <div className="flex items-center justify-between text-[#526658]">
            <span>{isFullTimer ? 'Overall Check-Ins' : 'My Present Days'}</span>
            <UserCheck className="w-4 h-4 text-[#166534]" />
          </div>
          <div className="mt-2 text-xl font-bold font-mono tabular-nums text-[#111C14]">
            {stats.checkedIn}
          </div>
          <div className="mt-1 text-[11px] text-[#6B7F71]">
            {stats.present} present · {stats.late} late
          </div>
        </div>

        <div className="bg-white border border-[#E2EAE3] rounded-xl p-4">
          <div className="flex items-center justify-between text-[#526658]">
            <span>Attendance Rate</span>
            <CheckCircle2 className="w-4 h-4 text-[#16A34A]" />
          </div>
          <div className="mt-2 text-xl font-bold font-mono tabular-nums text-[#166534]">
            {stats.rate}%
          </div>
          <div className="mt-1 text-[11px] text-[#6B7F71]">
            {stats.absent} absent marked
          </div>
        </div>

        <div className="bg-white border border-[#E2EAE3] rounded-xl p-4">
          <div className="flex items-center justify-between text-[#526658]">
            <span>{isFullTimer ? 'Events Covered' : 'My Events'}</span>
            <CalendarDays className="w-4 h-4 text-[#166534]" />
          </div>
          <div className="mt-2 text-xl font-bold font-mono tabular-nums text-[#111C14]">
            {isFullTimer ? `${stats.eventsWithAttendance}/${stats.totalEvents}` : stats.totalEvents}
          </div>
          <div className="mt-1 text-[11px] text-[#6B7F71]">
            {scope === 'week' ? dataset?.activeWeek?.label || 'Current Week' : 'All recorded events'}
          </div>
        </div>

        <div className="bg-white border border-[#E2EAE3] rounded-xl p-4">
          <div className="flex items-center justify-between text-[#526658]">
            <span>{isFullTimer ? 'Team Members' : 'Recorded Logs'}</span>
            <Users className="w-4 h-4 text-[#166534]" />
          </div>
          <div className="mt-2 text-xl font-bold font-mono tabular-nums text-[#111C14]">
            {isFullTimer ? stats.uniqueMembers : scopedRecords.length}
          </div>
          <div className="mt-1 text-[11px] text-[#6B7F71]">
            {isFullTimer ? 'With attendance logs' : 'Days logged across events'}
          </div>
        </div>
      </div>

      {/* Controls & Filters */}
      <div className="bg-white border border-[#E2EAE3] rounded-xl p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {isFullTimer && (
              <div className="inline-flex p-1 bg-[#F3F7F4] border border-[#E2EAE3] rounded-lg">
                <button
                  type="button"
                  onClick={() => setExecTab('event-wise')}
                  className={`px-3 py-1.5 rounded-md font-medium cursor-pointer transition-colors ${
                    execTab === 'event-wise'
                      ? 'bg-[#166534] text-white'
                      : 'text-[#526658] hover:text-[#111C14]'
                  }`}
                >
                  Event-Wise Attendance
                </button>
                <button
                  type="button"
                  onClick={() => setExecTab('overall')}
                  className={`px-3 py-1.5 rounded-md font-medium cursor-pointer transition-colors ${
                    execTab === 'overall'
                      ? 'bg-[#166534] text-white'
                      : 'text-[#526658] hover:text-[#111C14]'
                  }`}
                >
                  Overall Member Attendance
                </button>
              </div>
            )}

            <div className="inline-flex p-1 bg-[#F3F7F4] border border-[#E2EAE3] rounded-lg">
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
                  className={`px-3 py-1.5 rounded-md font-medium cursor-pointer ${
                    scope === opt.id ? 'bg-white text-[#166534] shadow-xs font-semibold' : 'text-[#526658]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 sm:w-64 min-w-[200px]">
              <Search className="w-3.5 h-3.5 text-[#8FA395] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={isFullTimer ? 'Search event, member, location, date...' : 'Search my events or date...'}
                className="w-full pl-8 pr-3 py-2 border border-[#E2EAE3] rounded-lg bg-white text-[#111C14] focus:outline-none focus:border-[#166534]"
              />
            </div>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as any)}
              className="px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white text-[#111C14] focus:outline-none focus:border-[#166534]"
            >
              <option value="ALL">All Statuses</option>
              <option value="Present">Present</option>
              <option value="Late">Late</option>
              <option value="Absent">Absent</option>
              <option value="Pending">Pending</option>
            </select>

            <button
              type="button"
              onClick={loadData}
              className="inline-flex items-center gap-1.5 px-3 py-2 border border-[#E2EAE3] rounded-lg hover:bg-[#F3F7F4] text-[#111C14] font-medium cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Refresh
            </button>

            {isFullTimer && (
              <button
                type="button"
                onClick={handleExportCsv}
                disabled={scopedRecords.length === 0}
                className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#166534] text-white rounded-lg hover:bg-[#14532D] font-medium cursor-pointer disabled:opacity-40"
              >
                <Download className="w-3.5 h-3.5" />
                CSV
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Executive Overall Member Attendance Tab */}
      {isFullTimer && execTab === 'overall' && (
        <div className="bg-white border border-[#E2EAE3] rounded-xl overflow-hidden">
          <div className="px-4 sm:px-5 py-3.5 border-b border-[#E2EAE3] flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ClipboardCheck className="w-4 h-4 text-[#166534]" />
              <h3 className="text-sm font-semibold text-[#111C14]">
                Overall Attendance Summary ({memberSummaries.length} Members)
              </h3>
            </div>
            <span className="text-[11px] text-[#6B7F71]">
              {scope === 'week' ? 'Current Week' : 'All Time'}
            </span>
          </div>

          {memberSummaries.length === 0 ? (
            <div className="p-8 text-center text-[#526658]">
              No attendance records logged for this filter yet. Open any event to mark team check-ins.
            </div>
          ) : (
            <>
              {/* Mobile Cards */}
              <div className="md:hidden divide-y divide-[#E2EAE3]">
                {memberSummaries.map((m) => {
                  const marked = m.present + m.late + m.absent;
                  const pct = marked > 0 ? Math.round(((m.present + m.late) / marked) * 100) : 0;
                  return (
                    <div key={m.memberName} className="p-4 space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="font-semibold text-sm text-[#111C14]">{m.memberName}</div>
                          <div className="text-[11px] text-[#526658]">{m.roleInEvent}</div>
                        </div>
                        <span className="px-2 py-0.5 rounded-md bg-[#F0F7F2] text-[#166534] font-mono font-semibold">
                          {pct}%
                        </span>
                      </div>
                      <div className="grid grid-cols-4 gap-2 text-center bg-[#FAFDFB] border border-[#E2EAE3] rounded-lg p-2">
                        <div>
                          <div className="text-[10px] text-[#6B7F71]">Events</div>
                          <div className="font-mono font-semibold text-[#111C14]">{m.eventIds.size}</div>
                        </div>
                        <div>
                          <div className="text-[10px] text-[#166534]">Present</div>
                          <div className="font-mono font-semibold text-[#166534]">{m.present}</div>
                        </div>
                        <div>
                          <div className="text-[10px] text-[#92400E]">Late</div>
                          <div className="font-mono font-semibold text-[#92400E]">{m.late}</div>
                        </div>
                        <div>
                          <div className="text-[10px] text-[#991B1B]">Absent</div>
                          <div className="font-mono font-semibold text-[#991B1B]">{m.absent}</div>
                        </div>
                      </div>
                      <div className="text-[11px] text-[#526658] flex items-center justify-between gap-2">
                        <span className="truncate">Latest: {m.lastEventName}</span>
                        <span className="font-mono shrink-0">
                          {m.lastDate} {m.lastCheckInTime ? `· ${m.lastCheckInTime}` : ''}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Desktop Table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left">
                  <thead className="bg-[#F8FAF8] text-[#526658] border-b border-[#E2EAE3]">
                    <tr>
                      <th className="py-3 px-4 font-medium">Team Member</th>
                      <th className="py-3 px-3 font-medium">Role</th>
                      <th className="py-3 px-3 font-medium text-right">Events</th>
                      <th className="py-3 px-3 font-medium text-right">Present</th>
                      <th className="py-3 px-3 font-medium text-right">Late</th>
                      <th className="py-3 px-3 font-medium text-right">Absent</th>
                      <th className="py-3 px-3 font-medium text-right">Rate</th>
                      <th className="py-3 px-4 font-medium">Latest Check-In</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2EAE3]">
                    {memberSummaries.map((m) => {
                      const marked = m.present + m.late + m.absent;
                      const pct = marked > 0 ? Math.round(((m.present + m.late) / marked) * 100) : 0;
                      return (
                        <tr key={m.memberName} className="hover:bg-[#FAFDFB]">
                          <td className="py-3 px-4 font-semibold text-[#111C14]">{m.memberName}</td>
                          <td className="py-3 px-3 text-[#526658]">{m.roleInEvent}</td>
                          <td className="py-3 px-3 text-right font-mono tabular-nums">{m.eventIds.size}</td>
                          <td className="py-3 px-3 text-right font-mono tabular-nums text-[#166534] font-semibold">
                            {m.present}
                          </td>
                          <td className="py-3 px-3 text-right font-mono tabular-nums text-[#92400E]">{m.late}</td>
                          <td className="py-3 px-3 text-right font-mono tabular-nums text-[#991B1B]">{m.absent}</td>
                          <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-[#166534]">
                            {pct}%
                          </td>
                          <td className="py-3 px-4 text-[#526658]">
                            <div className="font-medium text-[#111C14] truncate max-w-[220px]">
                              {m.lastEventName}
                            </div>
                            <div className="text-[11px] font-mono">
                              {m.lastDate}
                              {m.lastCheckInTime ? ` at ${m.lastCheckInTime}` : ''}
                            </div>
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

      {/* Event-Wise Attendance (Default for Marketing Executives & Personal Events+Attendance for Interns) */}
      {(!isFullTimer || execTab === 'event-wise') && (
        <div className="space-y-4">
          {filteredEventsWithAttendance.length === 0 ? (
            <div className="bg-white border border-[#E2EAE3] rounded-xl p-8 text-center space-y-2">
              <div className="text-sm font-semibold text-[#111C14]">
                {isFullTimer ? 'No attendance records found' : 'No assigned events or attendance logs yet'}
              </div>
              <p className="text-xs text-[#526658]">
                {isFullTimer
                  ? 'Open a scheduled event to record team check-in times and attendance, or switch to All Time.'
                  : 'Once you are assigned to an event or your attendance is recorded, your events and check-in times will appear here.'}
              </p>
            </div>
          ) : (
            filteredEventsWithAttendance.map(({ event, records }) => {
              const presentCnt = records.filter((r) => r.status === 'Present').length;
              const lateCnt = records.filter((r) => r.status === 'Late').length;
              const absentCnt = records.filter((r) => r.status === 'Absent').length;

              return (
                <div
                  key={event.id}
                  className="bg-white border border-[#E2EAE3] rounded-xl overflow-hidden"
                >
                  {/* Event Header */}
                  <div className="px-4 sm:px-5 py-3.5 bg-[#FAFDFB] border-b border-[#E2EAE3] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="px-2 py-0.5 rounded bg-[#F0F7F2] border border-[#BBF7D0] text-[#166534] font-mono font-semibold text-[11px]">
                          {formatEventRef(event)}
                        </span>
                        <h3 className="text-sm font-semibold text-[#111C14] truncate">{event.name}</h3>
                        <span className="px-2 py-0.5 rounded bg-white border border-[#E2EAE3] text-[11px] text-[#526658]">
                          {event.status}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#526658]">
                        <span className="inline-flex items-center gap-1">
                          <CalendarDays className="w-3.5 h-3.5 text-[#166534]" />
                          {event.eventDate}
                          {event.endDate && event.endDate !== event.eventDate ? ` to ${event.endDate}` : ''}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5 text-[#166534]" />
                          {event.location}
                        </span>
                        {event.pocName && <span>POC: {event.pocName}</span>}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-white border border-[#E2EAE3] text-[11px] font-mono">
                        <span className="text-[#166534] font-semibold">{presentCnt} Present</span>
                        {lateCnt > 0 && <span className="text-[#92400E]">{lateCnt} Late</span>}
                        {absentCnt > 0 && <span className="text-[#991B1B]">{absentCnt} Absent</span>}
                      </div>
                      <button
                        type="button"
                        onClick={() => onNavigate('event-details', event.id)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#166534] text-[#166534] bg-white hover:bg-[#F0F7F2] font-medium cursor-pointer"
                      >
                        <span>Open Event</span>
                        <ExternalLink className="w-3 h-3" />
                      </button>
                    </div>
                  </div>

                  {/* Event Attendance Rows */}
                  {records.length === 0 ? (
                    <div className="px-4 sm:px-5 py-4 text-[#6B7F71] flex items-center justify-between gap-2">
                      <span>
                        {isFullTimer
                          ? 'No attendance recorded for this event yet.'
                          : 'Your attendance has not been marked for this event yet.'}
                      </span>
                      <button
                        type="button"
                        onClick={() => onNavigate('event-details', event.id)}
                        className="text-[#166534] font-medium hover:underline cursor-pointer shrink-0"
                      >
                        Record Attendance
                      </button>
                    </div>
                  ) : (
                    <>
                      {/* Mobile View */}
                      <div className="md:hidden divide-y divide-[#E2EAE3]">
                        {records.map((r) => (
                          <div key={r.id} className="p-4 space-y-2">
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <div className="font-semibold text-[#111C14]">{r.memberName}</div>
                                <div className="text-[11px] text-[#526658]">
                                  {r.roleInEvent} · {r.eventDay} ({r.attendanceDate})
                                </div>
                              </div>
                              <span
                                className={`px-2 py-0.5 rounded-md border font-medium text-[11px] ${
                                  STATUS_BADGE[r.status] || STATUS_BADGE.Pending
                                }`}
                              >
                                {r.status}
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono text-[#111C14]">
                              <span className="inline-flex items-center gap-1">
                                <Clock className="w-3.5 h-3.5 text-[#166534]" />
                                In: {r.checkInTime || '—'}
                              </span>
                              {r.checkOutTime && <span>Out: {r.checkOutTime}</span>}
                              {r.recordedByName && (
                                <span className="font-sans text-[#6B7F71]">By {r.recordedByName}</span>
                              )}
                            </div>
                            {(r.checkInAddress || r.checkInLocationLabel || r.checkInLat != null) && (
                              <div className="flex flex-col gap-1 text-[11px]">
                                {(() => {
                                  const clearAddr = formatGeoDisplayAddress({
                                    address: r.checkInAddress,
                                    locationLabel: r.checkInLocationLabel,
                                    lat: r.checkInLat,
                                    lng: r.checkInLng,
                                  });
                                  if (r.checkInLat != null && r.checkInLng != null) {
                                    return (
                                      <a
                                        href={formatMapsPinUrl(r.checkInLat, r.checkInLng)}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-start gap-1.5 px-2.5 py-1 rounded-lg bg-[#E8F5ED] border border-[#BBF7D0] text-[#166534] font-medium hover:underline"
                                      >
                                        <MapPin className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                                        <span className="break-words leading-snug">{clearAddr}</span>
                                        <ExternalLink className="w-3 h-3 mt-0.5 shrink-0" />
                                      </a>
                                    );
                                  }
                                  return (
                                    <span className="inline-flex items-start gap-1 text-[#526658]">
                                      <MapPin className="w-3.5 h-3.5 mt-0.5 shrink-0 text-[#166534]" />
                                      <span className="break-words leading-snug">{clearAddr}</span>
                                    </span>
                                  );
                                })()}
                                {r.checkOutLat != null && r.checkOutLng != null && (
                                  <a
                                    href={formatMapsPinUrl(r.checkOutLat, r.checkOutLng)}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-start gap-1 text-[#526658] hover:underline"
                                  >
                                    <MapPin className="w-3 h-3 mt-0.5 shrink-0" />
                                    <span className="break-words leading-snug">
                                      Out: {formatGeoDisplayAddress({
                                        address: r.checkOutLocationLabel,
                                        locationLabel: r.checkOutLocationLabel,
                                        lat: r.checkOutLat,
                                        lng: r.checkOutLng,
                                      })}
                                    </span>
                                  </a>
                                )}
                              </div>
                            )}
                            {r.notes && <div className="text-[11px] text-[#526658]">{r.notes}</div>}
                          </div>
                        ))}
                      </div>

                      {/* Desktop Table */}
                      <div className="hidden md:block overflow-x-auto">
                        <table className="w-full text-left">
                          <thead className="bg-white text-[#526658] border-b border-[#E2EAE3]">
                            <tr>
                              <th className="py-2.5 px-4 font-medium">Member</th>
                              <th className="py-2.5 px-3 font-medium">Role</th>
                              <th className="py-2.5 px-3 font-medium">Day &amp; Date</th>
                              <th className="py-2.5 px-3 font-medium">Check-In Time</th>
                              <th className="py-2.5 px-3 font-medium">Check-Out</th>
                              <th className="py-2.5 px-3 font-medium">Location (Geo-Tag)</th>
                              <th className="py-2.5 px-3 font-medium">Status</th>
                              <th className="py-2.5 px-3 font-medium">Recorded By</th>
                              <th className="py-2.5 px-4 font-medium">Notes</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#E2EAE3]">
                            {records.map((r) => (
                              <tr key={r.id} className="hover:bg-[#FAFDFB]">
                                <td className="py-2.5 px-4 font-semibold text-[#111C14]">{r.memberName}</td>
                                <td className="py-2.5 px-3 text-[#526658]">{r.roleInEvent}</td>
                                <td className="py-2.5 px-3 font-mono text-[#111C14] whitespace-nowrap">
                                  {r.eventDay} · {r.attendanceDate}
                                </td>
                                <td className="py-2.5 px-3 font-mono text-[#166534] font-semibold whitespace-nowrap">
                                  <span className="inline-flex items-center gap-1">
                                    <Clock className="w-3.5 h-3.5 shrink-0" />
                                    {r.checkInTime || '—'}
                                  </span>
                                </td>
                                <td className="py-2.5 px-3 font-mono text-[#526658] whitespace-nowrap">
                                  {r.checkOutTime || '—'}
                                </td>
                                <td className="py-2.5 px-3 text-[11px] max-w-[300px]">
                                  {r.checkInLat != null && r.checkInLng != null ? (
                                    <div className="space-y-0.5">
                                      <a
                                        href={formatMapsPinUrl(r.checkInLat, r.checkInLng)}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-start gap-1 text-[#166534] font-medium hover:underline"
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
                                      <div className="font-mono text-[10px] text-[#6B7F71]">
                                        {formatShortCoords(r.checkInLat, r.checkInLng)}
                                        {r.checkInAccuracyM ? ` · ±${r.checkInAccuracyM}m` : ''}
                                      </div>
                                      {r.checkOutLat != null && r.checkOutLng != null && (
                                        <a
                                          href={formatMapsPinUrl(r.checkOutLat, r.checkOutLng)}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="inline-flex items-start gap-1 text-[10px] text-[#526658] hover:underline"
                                        >
                                          <span className="break-words leading-snug">
                                            Out: {formatGeoDisplayAddress({
                                              address: r.checkOutLocationLabel,
                                              locationLabel: r.checkOutLocationLabel,
                                              lat: r.checkOutLat,
                                              lng: r.checkOutLng,
                                            })}
                                          </span>
                                        </a>
                                      )}
                                    </div>
                                  ) : r.checkInAddress || r.checkInLocationLabel ? (
                                    <span className="inline-flex items-start gap-1 text-[#526658]">
                                      <MapPin className="w-3.5 h-3.5 mt-0.5 shrink-0 text-[#166534]" />
                                      <span className="break-words leading-snug">{r.checkInAddress || r.checkInLocationLabel}</span>
                                    </span>
                                  ) : (
                                    <span className="text-[#94A398]">—</span>
                                  )}
                                </td>
                                <td className="py-2.5 px-3">
                                  <span
                                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border font-medium text-[11px] ${
                                      STATUS_BADGE[r.status] || STATUS_BADGE.Pending
                                    }`}
                                  >
                                    {r.status === 'Absent' && <XCircle className="w-3 h-3" />}
                                    {(r.status === 'Present' || r.status === 'Late') && (
                                      <CheckCircle2 className="w-3 h-3" />
                                    )}
                                    {r.status}
                                  </span>
                                </td>
                                <td className="py-2.5 px-3 text-[#526658]">{r.recordedByName || '—'}</td>
                                <td className="py-2.5 px-4 text-[#526658] max-w-[240px] truncate">
                                  {r.notes || '—'}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
};
