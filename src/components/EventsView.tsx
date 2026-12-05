import React, { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock,
  FileText,
  Mail,
  MapPin,
  MessageSquare,
  Plus,
  Search,
  ShoppingBag,
  Smartphone,
  Sparkles,
  Ticket,
  Trash2,
  Upload,
  UserCheck,
  X,
} from 'lucide-react';
import { apiFetch, downloadReportPdf } from '../lib/api';
import { compressImageFile } from '../lib/exportUtils';
import {
  addEventTeamMemberFs,
  createAppRechargeFs,
  createCompetitorFs,
  createEventFs,
  createFarmVisitCouponFs,
  createFeedbackFs,
  createSaleFs,
  deleteEventFs,
  dispatchReportEmailFs,
  getEventBundleFs,
  isUserFullTimerOrLeader,
  listEventsFs,
  listSelectableTeamRosterFs,
  runEventReportWorkflowFs,
  saveAttendanceFs,
  saveUploadedMediaFs,
  SelectableTeamMember,
  updateEventStatusOrDetailsFs,
} from '../lib/firestoreStore';
import { getTodayIsoLocal } from '../lib/weekUtils';
import { SIDS_FARM_PRODUCTS } from '../data/sidsFarmCatalog';
import { BtlEvent, DbUser, EventAttendanceItem, NavPage, UserRole } from '../types';
import { TravelAllowanceLedger, TravelEventLauncherPanel } from './TravelRideTracker';

const EVENT_CATEGORIES = [
  'Community Activation',
  'Gym Activation',
  'Retail Store Activation',
  'Farm Visit',
  'Promotional Campaign',
  'Other',
];

const WEEKEND_DAYS = ['Friday', 'Saturday', 'Sunday'] as const;
type WeekendDay = (typeof WEEKEND_DAYS)[number];
type PlanningDay = 'Monday' | 'Wednesday' | 'Thursday' | 'Other';

const FEEDBACK_CATEGORIES = [
  'Product Quality',
  'Pricing',
  'Packaging',
  'Taste',
  'Availability',
  'Distribution',
  'Delivery',
  'Customer Service',
  'Competitor Comparison',
  'Other',
];

const MEDIA_CATEGORIES = [
  'Stall Photo',
  'Group Photo',
  'Product Sampling',
  'Customer Interaction',
  'Promotional Activity',
  'Retail Shelf',
  'Competitor Product',
  'Event Photo',
  'Event Video',
];

const SIDS_PRODUCTS = SIDS_FARM_PRODUCTS;

function formatLocalIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function addDaysIso(isoDate: string, days: number): string {
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return isoDate;
  const utc = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + days));
  return utc.toISOString().slice(0, 10);
}

function getDefaultWeekendFridayIso(): string {
  const now = new Date();
  const dow = now.getDay();
  const diffToFriday = dow === 0 ? -2 : dow === 6 ? -1 : 5 - dow;
  const target = new Date(now);
  target.setDate(now.getDate() + diffToFriday);
  return formatLocalIsoDate(target);
}

function getDefaultPlanningDay(): PlanningDay {
  const dow = new Date().getDay();
  if (dow === 1) return 'Monday';
  if (dow === 3) return 'Wednesday';
  return 'Thursday';
}

function getCurrentTimeHHMM(): string {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
}

function getWeekendDatesMap(startDate: string): Record<WeekendDay, string> {
  return {
    Friday: startDate,
    Saturday: addDaysIso(startDate, 1),
    Sunday: addDaysIso(startDate, 2),
  };
}

export const EventsListView: React.FC<{
  currentUser: DbUser;
  userRole: UserRole;
  onNavigate: (page: NavPage, eventId?: string) => void;
}> = ({ currentUser, userRole, onNavigate }) => {
  const [allEvents, setAllEvents] = useState<BtlEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [dateFilter, setDateFilter] = useState('');
  const [page, setPage] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const pageSize = 8;
  const canManageEvents = isUserFullTimerOrLeader(currentUser);

  const fetchEvents = async () => {
    setLoading(true);
    setError(null);
    try {
      const rows = await listEventsFs({
        category: categoryFilter,
        status: statusFilter,
        userRole,
        userName: currentUser.name,
      });
      setAllEvents(rows);
      setPage(1);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchEvents();
  }, [categoryFilter, statusFilter]);

  useEffect(() => {
    setPage(1);
  }, [search, dateFilter]);

  const events = useMemo(() => {
    const tokens = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return allEvents.filter((ev) => {
      if (dateFilter) {
        const matchesDate =
          ev.eventDate === dateFilter ||
          ev.endDate === dateFilter ||
          ev.plannedDate === dateFilter ||
          Boolean(ev.eventDate && ev.endDate && dateFilter >= ev.eventDate && dateFilter <= ev.endDate);
        if (!matchesDate) return false;
      }

      if (tokens.length === 0) return true;

      const formatHumanDate = (iso?: string | null) => {
        if (!iso) return '';
        const dt = new Date(`${iso.slice(0, 10)}T00:00:00`);
        if (Number.isNaN(dt.getTime())) return '';
        return [
          dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }),
          dt.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }),
          `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`,
        ].join(' ');
      };

      const haystack = [
        ev.name,
        ev.eventCode,
        ev.fmNumber,
        ev.smNumber,
        ev.location,
        ev.venueName,
        ev.pocName,
        ev.teamLeaderName,
        ...(Array.isArray(ev.assignedMemberNames) ? ev.assignedMemberNames : []),
        ev.eventDate,
        ev.endDate,
        ev.plannedDate,
        ev.planningDay,
        ...(Array.isArray(ev.weekendDays) ? ev.weekendDays : []),
        formatHumanDate(ev.eventDate),
        formatHumanDate(ev.endDate),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();

      return tokens.every((tok) => haystack.includes(tok));
    });
  }, [allEvents, search, dateFilter]);

  const hasActiveFilters = Boolean(
    search.trim() || dateFilter || categoryFilter !== 'ALL' || statusFilter !== 'ALL'
  );

  const handleResetFilters = () => {
    setSearch('');
    setDateFilter('');
    setCategoryFilter('ALL');
    setStatusFilter('ALL');
    setPage(1);
  };

  const handleDelete = async (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    try {
      await deleteEventFs(id, currentUser);
      fetchEvents();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const paginated = events.slice((page - 1) * pageSize, page * pageSize);
  const totalPages = Math.max(1, Math.ceil(events.length / pageSize));

  return (
    <div className="space-y-5">
      <div className="bg-white border border-[#E2EAE3] rounded-xl p-3.5 sm:p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2 flex-1 min-w-0">
          <div className="relative w-full sm:flex-1 sm:min-w-[240px] sm:max-w-md">
            <Search className="w-4 h-4 text-[#6B7F71] absolute left-3 top-3 sm:top-2.5 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by location, date, marketing executive, or event..."
              aria-label="Search events by location, date, or marketing executive"
              className="w-full min-h-[40px] pl-9 pr-8 py-2 border border-[#E2EAE3] rounded-lg text-xs bg-[#F8FAF8] focus:bg-white focus:outline-none focus:border-[#166534]"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Clear search"
                className="absolute right-2 top-1.5 min-h-[28px] min-w-[28px] flex items-center justify-center text-[#6B7F71] hover:text-[#111C14] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
            <div className="col-span-2 sm:col-span-1 flex items-center gap-1">
              <input
                type="date"
                value={dateFilter}
                onChange={(e) => setDateFilter(e.target.value)}
                aria-label="Filter by event date"
                className="w-full sm:w-auto min-h-[40px] px-2.5 py-2 border border-[#E2EAE3] rounded-lg text-xs bg-white font-mono text-[#111C14] focus:outline-none focus:border-[#166534]"
              />
              {dateFilter && (
                <button
                  type="button"
                  onClick={() => setDateFilter('')}
                  aria-label="Clear date filter"
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center border border-[#E2EAE3] rounded-lg text-[#6B7F71] hover:text-[#111C14] hover:bg-[#F3F7F4] cursor-pointer shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              aria-label="Filter by category"
              className="min-h-[40px] px-3 py-2 border border-[#E2EAE3] rounded-lg text-xs bg-white focus:outline-none focus:border-[#166534]"
            >
              <option value="ALL">All Categories</option>
              {EVENT_CATEGORIES.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter by status"
              className="min-h-[40px] px-3 py-2 border border-[#E2EAE3] rounded-lg text-xs bg-white focus:outline-none focus:border-[#166534]"
            >
              <option value="ALL">All Statuses</option>
              <option value="PLANNED">Planned</option>
              <option value="IN_PROGRESS">In Progress</option>
              <option value="COMPLETED">Completed</option>
              <option value="CANCELLED">Cancelled</option>
            </select>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="col-span-2 sm:col-span-1 min-h-[40px] px-3 py-2 border border-[#E2EAE3] rounded-lg text-xs font-medium text-[#526658] hover:text-[#111C14] hover:bg-[#F3F7F4] cursor-pointer whitespace-nowrap shrink-0"
              >
                Reset
              </button>
            )}
          </div>
        </div>

        {canManageEvents && (
          <button
            onClick={() => onNavigate('create-event')}
            className="flex items-center justify-center gap-2 min-h-[42px] px-4 py-2 bg-[#166534] text-white rounded-lg text-xs font-medium hover:bg-[#14532D] cursor-pointer shrink-0 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Schedule Event
          </button>
        )}
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#991B1B]">{error}</div>
      )}

      <div className="bg-white border border-[#E2EAE3] rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-xs text-[#526658]">Loading events...</div>
        ) : events.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <p className="text-sm font-medium text-[#111C14]">No events match your criteria</p>
            <div className="flex items-center justify-center gap-2">
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="px-4 py-2 border border-[#E2EAE3] text-[#111C14] rounded-lg text-xs font-medium hover:bg-[#F3F7F4] cursor-pointer"
                >
                  Clear Filters
                </button>
              )}
              {canManageEvents && (
                <button
                  onClick={() => onNavigate('create-event')}
                  className="px-4 py-2 bg-[#166534] text-white rounded-lg text-xs font-medium cursor-pointer"
                >
                  Schedule Event
                </button>
              )}
            </div>
          </div>
        ) : (
          <>
            {/* Mobile Card List */}
            <div className="md:hidden divide-y divide-[#E2EAE3] text-xs">
              {paginated.map((ev) => (
                <div
                  key={ev.id}
                  onClick={() => onNavigate('event-details', ev.id)}
                  className="p-4 space-y-2.5 active:bg-[#F8FAF8] cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="font-mono text-[#166534] font-semibold truncate">
                      {ev.eventCode}
                      {(ev.fmNumber || ev.smNumber) ? ` · FM ${ev.fmNumber || ev.smNumber}` : ''}
                    </div>
                    <span
                      className={`font-semibold shrink-0 ${
                        ev.status === 'COMPLETED'
                          ? 'text-[#16A34A]'
                          : ev.status === 'IN_PROGRESS'
                            ? 'text-[#D97706]'
                            : 'text-[#526658]'
                      }`}
                    >
                      {ev.status}
                    </span>
                  </div>

                  <div>
                    <div className="text-sm font-semibold text-[#111C14] leading-snug">{ev.name}</div>
                    <div className="text-[11px] text-[#526658] mt-0.5">
                      {ev.location} · Exec: {ev.pocName || ev.teamLeaderName}
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 pt-1 text-[11px]">
                    <div>
                      <div className="text-[#6B7F71]">Dates</div>
                      <div className="font-mono tabular-nums text-[#111C14]">
                        {ev.eventDate}
                      </div>
                    </div>
                    <div>
                      <div className="text-[#6B7F71]">Footfall</div>
                      <div className="font-mono tabular-nums font-semibold text-[#111C14]">
                        {ev.actualFootfall}
                      </div>
                    </div>
                    <div>
                      <div className="text-[#6B7F71]">Samples</div>
                      <div className="font-mono tabular-nums font-semibold text-[#111C14]">
                        {ev.samplesDistributed}
                      </div>
                    </div>
                  </div>

                  <div
                    className="flex items-center gap-2 pt-2 border-t border-[#F1F5F2]"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={() => onNavigate('event-details', ev.id)}
                      className="flex-1 min-h-[40px] px-3 py-2 bg-[#F0F7F2] text-[#166534] rounded-lg font-semibold text-center cursor-pointer"
                    >
                      Open Event
                    </button>
                    {canManageEvents && (
                      <button
                        type="button"
                        onClick={(e) => handleDelete(e, ev.id)}
                        title="Delete event"
                        aria-label={`Delete ${ev.name}`}
                        className="min-h-[40px] min-w-[44px] flex items-center justify-center border border-[#FECACA] text-[#991B1B] rounded-lg cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F8FAF8] text-[#526658] border-b border-[#E2EAE3]">
                  <tr>
                    <th className="py-3 px-4 font-medium">Event / FM #</th>
                    <th className="py-3 px-4 font-medium">Event &amp; Location</th>
                    <th className="py-3 px-4 font-medium">Marketing Executive</th>
                    <th className="py-3 px-4 font-medium">Weekend (Fri–Sun)</th>
                    <th className="py-3 px-4 font-medium text-right">Footfall</th>
                    <th className="py-3 px-4 font-medium text-right">Samples</th>
                    <th className="py-3 px-4 font-medium">Status</th>
                    <th className="py-3 px-4 font-medium">Report</th>
                    <th className="py-3 px-4 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2EAE3]">
                  {paginated.map((ev) => (
                    <tr
                      key={ev.id}
                      onClick={() => onNavigate('event-details', ev.id)}
                      className="hover:bg-[#F8FAF8] cursor-pointer transition-colors"
                    >
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-mono text-[#166534] font-medium">{ev.eventCode}</div>
                        {(ev.fmNumber || ev.smNumber) && (
                          <div className="font-mono text-[11px] text-[#526658]">FM {ev.fmNumber || ev.smNumber}</div>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-[#111C14]">{ev.name}</div>
                        <div className="text-[11px] text-[#6B7F71]">{ev.location}</div>
                      </td>
                      <td className="py-3 px-4 text-[#526658] whitespace-nowrap">{ev.pocName || ev.teamLeaderName}</td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-mono tabular-nums text-[#111C14]">
                          {ev.eventDate}
                          {ev.endDate ? ` – ${ev.endDate}` : ''}
                        </div>
                        <div className="text-[11px] text-[#6B7F71]">
                          {ev.startTime}–{ev.endTime}
                          {ev.planningDay ? ` · Planned ${ev.planningDay}` : ''}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-right">{ev.actualFootfall}</td>
                      <td className="py-3 px-4 font-mono tabular-nums text-right">{ev.samplesDistributed}</td>
                      <td className="py-3 px-4 font-medium">
                        <span
                          className={
                            ev.status === 'COMPLETED'
                              ? 'text-[#16A34A]'
                              : ev.status === 'IN_PROGRESS'
                                ? 'text-[#D97706]'
                                : 'text-[#526658]'
                          }
                        >
                          {ev.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-[#526658]">{ev.reportStatus}</td>
                      <td className="py-3 px-4 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                        <button
                          onClick={() => onNavigate('event-details', ev.id)}
                          className="text-xs font-medium text-[#166534] hover:underline mr-3 cursor-pointer"
                        >
                          Open
                        </button>
                        {canManageEvents && (
                          <button
                            onClick={(e) => handleDelete(e, ev.id)}
                            title="Delete event"
                            className="text-[#991B1B] hover:opacity-75 cursor-pointer align-middle"
                          >
                            <Trash2 className="w-3.5 h-3.5 inline" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="px-4 py-3 border-t border-[#E2EAE3] flex flex-wrap items-center justify-between gap-2 text-xs text-[#526658]">
              <span>
                Showing {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, events.length)} of {events.length}
              </span>
              <div className="flex items-center gap-2">
                <button
                  disabled={page <= 1}
                  onClick={() => setPage((p) => p - 1)}
                  className="min-h-[38px] px-3.5 py-1.5 border border-[#E2EAE3] rounded-lg disabled:opacity-40 cursor-pointer"
                >
                  Previous
                </button>
                <span className="font-mono tabular-nums">
                  {page} / {totalPages}
                </span>
                <button
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => p + 1)}
                  className="min-h-[38px] px-3.5 py-1.5 border border-[#E2EAE3] rounded-lg disabled:opacity-40 cursor-pointer"
                >
                  Next
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};

export const CreateEventView: React.FC<{
  currentUser: DbUser;
  defaultLeaderName: string;
  onCreated: (eventId: string) => void;
  onCancel: () => void;
}> = ({ currentUser, defaultLeaderName, onCreated, onCancel }) => {
  const defaultFriday = useMemo(() => getDefaultWeekendFridayIso(), []);
  const todayIso = useMemo(() => formatLocalIsoDate(new Date()), []);

  const [form, setForm] = useState({
    name: '',
    location: '',
    fmNumber: '',
    category: 'Community Activation',
    planningDay: getDefaultPlanningDay() as PlanningDay,
    plannedDate: todayIso,
    eventDate: defaultFriday,
    endDate: addDaysIso(defaultFriday, 2),
    startTime: '06:30',
    endTime: '10:30',
    venueName: '',
    targetAudience: '',
    teamLeaderName: defaultLeaderName,
    samplesDistributed: 0,
    eventBudget: 0,
    objectives: '',
    description: '',
    status: 'PLANNED',
  });
  const [selectedDays, setSelectedDays] = useState<WeekendDay[]>(['Friday', 'Saturday', 'Sunday']);
  const [roster, setRoster] = useState<SelectableTeamMember[]>([]);
  const [rosterLoading, setRosterLoading] = useState(true);
  const [selectedRosterMembers, setSelectedRosterMembers] = useState<SelectableTeamMember[]>([]);
  const [teamDropdownOpen, setTeamDropdownOpen] = useState(true);
  const [teamSearch, setTeamSearch] = useState('');
  const [teamTierFilter, setTeamTierFilter] = useState<'ALL' | 'Intern' | 'Full-Timer'>('ALL');
  const [teamMembersText, setTeamMembersText] = useState('');
  const [selectedProducts, setSelectedProducts] = useState<string[]>([
    'A2 Cow Milk (500ml)',
    'Farm Fresh Curd (400g)',
  ]);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [batchMessage, setBatchMessage] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setRosterLoading(true);
    listSelectableTeamRosterFs()
      .then((list) => {
        if (active) setRoster(list);
      })
      .catch(() => {
        if (active) setRoster([]);
      })
      .finally(() => {
        if (active) setRosterLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const filteredRoster = useMemo(() => {
    const q = teamSearch.trim().toLowerCase();
    return roster.filter((m) => {
      if (teamTierFilter !== 'ALL' && m.memberTier !== teamTierFilter) return false;
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        (m.email && m.email.toLowerCase().includes(q)) ||
        m.region.toLowerCase().includes(q)
      );
    });
  }, [roster, teamSearch, teamTierFilter]);

  const toggleRosterMember = (member: SelectableTeamMember) => {
    setSelectedRosterMembers((prev) =>
      prev.some((m) => m.id === member.id)
        ? prev.filter((m) => m.id !== member.id)
        : [...prev, member]
    );
  };

  const fullTimerPocNames = useMemo(
    () => roster.filter((m) => m.memberTier === 'Full-Timer').map((m) => m.name),
    [roster]
  );

  const weekendDates = useMemo(() => getWeekendDatesMap(form.eventDate), [form.eventDate]);

  const handleFridayDateChange = (newStart: string) => {
    setForm((prev) => ({
      ...prev,
      eventDate: newStart,
      endDate: addDaysIso(newStart, 2),
    }));
  };

  const toggleWeekendDay = (day: WeekendDay) => {
    setSelectedDays((prev) => {
      if (prev.includes(day)) {
        if (prev.length === 1) return prev;
        return prev.filter((d) => d !== day);
      }
      return WEEKEND_DAYS.filter((d) => prev.includes(d) || d === day);
    });
  };

  const toggleProduct = (prodName: string) => {
    setSelectedProducts((prev) =>
      prev.includes(prodName) ? prev.filter((p) => p !== prodName) : [...prev, prodName]
    );
  };

  const saveEventRecord = async (scheduleAnother: boolean) => {
    const customNames = teamMembersText
      .split(',')
      .map((n) => n.trim())
      .filter(Boolean);

    if (
      !form.name.trim() ||
      !form.location.trim() ||
      !form.fmNumber.trim() ||
      (selectedRosterMembers.length === 0 && customNames.length === 0)
    ) {
      setError('Please enter Event Name, Event Location, FM Number (Facility Manager), and select or enter Team Allotted.');
      return;
    }

    setSubmitting(true);
    setError(null);
    setBatchMessage(null);
    try {
      const mergedByName = new Map<
        string,
        { memberName: string; roleInEvent: string; memberEmail?: string | null }
      >();
      for (const m of selectedRosterMembers) {
        mergedByName.set(m.name.toLowerCase(), {
          memberName: m.name,
          roleInEvent: m.memberTier === 'Intern' ? 'Intern' : 'Field Executive',
          memberEmail: m.email || null,
        });
      }
      for (const customName of customNames) {
        const key = customName.toLowerCase();
        if (!mergedByName.has(key)) {
          mergedByName.set(key, { memberName: customName, roleInEvent: 'Field Executive' });
        }
      }
      const teamMembers = Array.from(mergedByName.values());

      const products = selectedProducts.map((productName) => {
        const meta = SIDS_PRODUCTS.find((p) => p.name === productName);
        return {
          productName,
          productCategory: meta?.category || 'Dairy',
          samplesAllocated: Math.round(Number(form.samplesDistributed || 0) / Math.max(1, selectedProducts.length)),
          samplesDistributed: 0,
        };
      });

      const created = await createEventFs(currentUser, {
        ...form,
        venueName: form.venueName.trim() || form.location.trim(),
        weekendDays: selectedDays,
        teamMembers,
        products,
      });

      if (scheduleAnother) {
        setBatchMessage(
          `Scheduled "${created.name}" (FM ${created.fmNumber || created.smNumber || created.eventCode}) for ${created.eventDate} – ${created.endDate || created.eventDate}.`
        );
        setForm((prev) => ({
          ...prev,
          name: '',
          location: '',
          fmNumber: '',
          venueName: '',
          objectives: '',
          description: '',
        }));
        setSelectedRosterMembers([]);
        setTeamMembersText('');
      } else {
        onCreated(created.id);
      }
    } catch (err: any) {
      setError(err.message || 'Failed to save event.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await saveEventRecord(false);
  };

  const canSchedule = isUserFullTimerOrLeader(currentUser);

  if (!canSchedule) {
    return (
      <div className="bg-white border border-[#E2EAE3] rounded-xl p-8 max-w-xl mx-auto text-center space-y-3 text-xs">
        <h2 className="text-base font-semibold text-[#111C14]">Marketing Executive Access Required</h2>
        <button
          type="button"
          onClick={onCancel}
          className="px-4 py-2 bg-[#166534] text-white rounded-lg font-medium cursor-pointer"
        >
          Back to Events
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="bg-white border border-[#E2EAE3] rounded-xl p-6 max-w-3xl mx-auto space-y-6">
      <div className="flex items-start justify-between gap-4 border-b border-[#E2EAE3] pb-4">
        <h2 className="text-base font-semibold text-[#111C14]">Schedule 3-Day Weekend Event</h2>
        <button type="button" onClick={onCancel} className="text-xs text-[#526658] hover:text-[#111C14] cursor-pointer">
          Cancel
        </button>
      </div>

      {batchMessage && (
        <div className="p-3 bg-[#F0F7F2] border border-[#BBF7D0] rounded-lg text-xs text-[#166534]">
          {batchMessage}
        </div>
      )}
      {error && (
        <div className="p-3 bg-[#FEF2F2] border border-[#FECACA] rounded-lg text-xs text-[#991B1B]">{error}</div>
      )}

      {/* Primary Thursday Scheduling Fields */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
        <div>
          <label className="block font-medium text-[#111C14] mb-1.5">Event Name *</label>
          <input
            required
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            placeholder="e.g., My Home Avatar Weekend Activation"
            className="w-full min-h-[40px] px-3 py-2 border border-[#E2EAE3] rounded-lg focus:outline-none focus:border-[#166534]"
          />
        </div>
        <div>
          <label className="block font-medium text-[#111C14] mb-1.5">Event Location *</label>
          <input
            required
            value={form.location}
            onChange={(e) => setForm({ ...form, location: e.target.value })}
            placeholder="e.g., Puppalaguda, Hyderabad"
            className="w-full min-h-[40px] px-3 py-2 border border-[#E2EAE3] rounded-lg focus:outline-none focus:border-[#166534]"
          />
        </div>
        <div>
          <label className="block font-medium text-[#111C14] mb-1.5">FM Number (Facility Manager) *</label>
          <input
            required
            value={form.fmNumber}
            onChange={(e) => setForm({ ...form, fmNumber: e.target.value })}
            placeholder="e.g., FM-1042 or Facility Manager number"
            className="w-full min-h-[40px] px-3 py-2 border border-[#E2EAE3] rounded-lg font-mono focus:outline-none focus:border-[#166534]"
          />
        </div>
        <div>
          <label className="block font-medium text-[#111C14] mb-1.5">POC (Event Point of Contact) *</label>
          <input
            required
            list="poc-roster-options"
            value={form.teamLeaderName}
            onChange={(e) => setForm({ ...form, teamLeaderName: e.target.value })}
            placeholder="Name of the team lead managing this event"
            className="w-full min-h-[40px] px-3 py-2 border border-[#E2EAE3] rounded-lg focus:outline-none focus:border-[#166534]"
          />
          <datalist id="poc-roster-options">
            {fullTimerPocNames.map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>
        </div>
        <div className="md:col-span-2 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <label className="block font-medium text-[#111C14]">
              Team Allotted * ({selectedRosterMembers.length} selected from roster)
            </label>
            <button
              type="button"
              onClick={() => setTeamDropdownOpen((o) => !o)}
              className="flex items-center gap-1 text-[11px] font-medium text-[#166534] hover:underline cursor-pointer"
            >
              {teamDropdownOpen ? 'Collapse scroll list' : 'Select Interns & Team'}
              {teamDropdownOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
          </div>

          {/* Dropdown trigger & selected chips */}
          <div
            onClick={() => !teamDropdownOpen && setTeamDropdownOpen(true)}
            className="w-full min-h-[40px] px-3 py-2 border border-[#E2EAE3] rounded-lg bg-[#FAFDFB] flex flex-wrap items-center justify-between gap-2 cursor-pointer"
          >
            <div className="flex flex-wrap items-center gap-1.5 flex-1">
              {selectedRosterMembers.length === 0 ? (
                <span className="text-[#6B7F71]">
                  Select added Interns or Marketing Executives...
                </span>
              ) : (
                selectedRosterMembers.map((m) => (
                  <span
                    key={m.id}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#EBF5ED] border border-[#BBF7D0] text-[#111C14] font-medium"
                  >
                    <span>{m.name}</span>
                    <span className="text-[10px] text-[#166534]">
                      {m.memberTier === 'Full-Timer' ? 'Marketing Executive' : m.memberTier}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleRosterMember(m);
                      }}
                      className="text-[#526658] hover:text-[#991B1B] cursor-pointer font-bold leading-none"
                      aria-label={`Remove ${m.name}`}
                    >
                      ×
                    </button>
                  </span>
                ))
              )}
            </div>
            <ChevronDown className={`w-4 h-4 text-[#526658] shrink-0 transition-transform ${teamDropdownOpen ? 'rotate-180' : ''}`} />
          </div>

          {/* Scrollable Intern & Team Picker */}
          {teamDropdownOpen && (
            <div className="border border-[#E2EAE3] rounded-lg bg-white overflow-hidden">
              <div className="p-2 border-b border-[#E2EAE3] bg-[#F8FAF8] flex flex-wrap items-center justify-between gap-2">
                <input
                  type="text"
                  value={teamSearch}
                  onChange={(e) => setTeamSearch(e.target.value)}
                  placeholder="Search added interns or executives..."
                  className="flex-1 min-w-[180px] px-2.5 py-1.5 border border-[#E2EAE3] rounded-md bg-white text-xs focus:outline-none focus:border-[#166534]"
                />
                <div className="flex items-center gap-1 p-0.5 bg-[#EAEFEA] rounded-md">
                  {(['ALL', 'Intern', 'Full-Timer'] as const).map((tier) => (
                    <button
                      key={tier}
                      type="button"
                      onClick={() => setTeamTierFilter(tier)}
                      className={`px-2.5 py-1 rounded text-[11px] font-medium cursor-pointer ${
                        teamTierFilter === tier
                          ? 'bg-white text-[#166534] shadow-xs font-semibold'
                          : 'text-[#526658] hover:text-[#111C14]'
                      }`}
                    >
                      {tier === 'ALL' ? `All (${roster.length})` : tier === 'Intern' ? 'Interns' : 'Marketing Executives'}
                    </button>
                  ))}
                </div>
              </div>

              <div className="max-h-52 overflow-y-auto divide-y divide-[#E2EAE3]">
                {rosterLoading ? (
                  <div className="p-3 text-[#526658]">Loading added interns &amp; team members...</div>
                ) : filteredRoster.length === 0 ? (
                  <div className="p-3 text-[#526658]">
                    {roster.length === 0
                      ? 'No added interns or team members yet. Add interns in Interns & Team Access or type names below.'
                      : 'No team members match your search.'}
                  </div>
                ) : (
                  filteredRoster.map((member) => {
                    const checked = selectedRosterMembers.some((s) => s.id === member.id);
                    return (
                      <label
                        key={member.id}
                        className={`flex items-center justify-between gap-3 px-3 py-2 cursor-pointer transition-colors ${
                          checked ? 'bg-[#F0F7F2]' : 'hover:bg-[#FAFDFB]'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleRosterMember(member)}
                            className="accent-[#166534] shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="font-medium text-[#111C14] truncate">{member.name}</div>
                            {member.email && (
                              <div className="text-[11px] text-[#6B7F71] truncate">{member.email}</div>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0 text-[11px]">
                          <span className="text-[#6B7F71] hidden sm:inline">{member.region}</span>
                          <span
                            className={`px-2 py-0.5 rounded font-medium ${
                              member.memberTier === 'Intern'
                                ? 'bg-[#FEF3C7] text-[#92400E]'
                                : 'bg-[#DCFCE7] text-[#166534]'
                            }`}
                          >
                            {member.memberTier === 'Full-Timer' ? 'Marketing Executive' : member.memberTier}
                          </span>
                        </div>
                      </label>
                    );
                  })
                )}
              </div>
            </div>
          )}

          <input
            value={teamMembersText}
            onChange={(e) => setTeamMembersText(e.target.value)}
            placeholder="Optional additional names (comma-separated): e.g., Guest Volunteer"
            className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg focus:outline-none focus:border-[#166534]"
          />
        </div>
      </div>

      {/* Planning Record & Fri–Sun Dates */}
      <div className="pt-5 border-t border-[#E2EAE3] space-y-4 text-xs">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div>
            <label className="block font-medium text-[#111C14] mb-1.5">Planning Day</label>
            <select
              value={form.planningDay}
              onChange={(e) => setForm({ ...form, planningDay: e.target.value as PlanningDay })}
              className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white"
            >
              <option value="Monday">Monday</option>
              <option value="Wednesday">Wednesday</option>
              <option value="Thursday">Thursday (Fixed)</option>
              <option value="Other">Other</option>
            </select>
          </div>
          <div>
            <label className="block font-medium text-[#111C14] mb-1.5">Planned Date</label>
            <input
              type="date"
              required
              value={form.plannedDate}
              onChange={(e) => setForm({ ...form, plannedDate: e.target.value })}
              className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg font-mono"
            />
          </div>
          <div>
            <label className="block font-medium text-[#111C14] mb-1.5">Friday Start *</label>
            <input
              type="date"
              required
              value={form.eventDate}
              onChange={(e) => handleFridayDateChange(e.target.value)}
              className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg font-mono"
            />
          </div>
          <div>
            <label className="block font-medium text-[#111C14] mb-1.5">Sunday End *</label>
            <input
              type="date"
              required
              value={form.endDate}
              onChange={(e) => setForm({ ...form, endDate: e.target.value })}
              className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg font-mono"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 bg-[#F3F7F4] rounded-lg">
            {WEEKEND_DAYS.map((day) => {
              const active = selectedDays.includes(day);
              return (
                <button
                  key={day}
                  type="button"
                  onClick={() => toggleWeekendDay(day)}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    active ? 'bg-white text-[#166534] shadow-xs' : 'text-[#6B7F71] hover:text-[#111C14]'
                  }`}
                >
                  {day.slice(0, 3)} · <span className="font-mono">{weekendDates[day].slice(5)}</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-3 text-xs">
            <select
              value={form.category}
              onChange={(e) => setForm({ ...form, category: e.target.value })}
              className="px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white"
            >
              {EVENT_CATEGORIES.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Collapsible Optional Details */}
      <div className="pt-4 border-t border-[#E2EAE3]">
        <button
          type="button"
          onClick={() => setShowAdvanced((s) => !s)}
          className="flex items-center gap-1.5 text-xs font-medium text-[#166534] hover:underline cursor-pointer"
        >
          {showAdvanced ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          {showAdvanced ? 'Hide optional venue, products & budget' : 'Add optional venue, products & budget'}
        </button>

        {showAdvanced && (
          <div className="mt-4 space-y-4 text-xs">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block font-medium text-[#111C14] mb-1">Venue / Society Name</label>
                <input
                  value={form.venueName}
                  onChange={(e) => setForm({ ...form, venueName: e.target.value })}
                  placeholder="Defaults to Event Location"
                  className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-[#111C14] mb-1">Event Category</label>
                <div className="px-3 py-2 border border-[#E2EAE3] rounded-lg bg-[#F8FAF8] text-[#526658]">
                  {form.category}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-medium text-[#111C14] mb-1">Start</label>
                  <input
                    type="time"
                    value={form.startTime}
                    onChange={(e) => setForm({ ...form, startTime: e.target.value })}
                    className="w-full px-2.5 py-2 border border-[#E2EAE3] rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[#111C14] mb-1">End</label>
                  <input
                    type="time"
                    value={form.endTime}
                    onChange={(e) => setForm({ ...form, endTime: e.target.value })}
                    className="w-full px-2.5 py-2 border border-[#E2EAE3] rounded-lg font-mono"
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block font-medium text-[#111C14] mb-1">Target Audience</label>
                <input
                  value={form.targetAudience}
                  onChange={(e) => setForm({ ...form, targetAudience: e.target.value })}
                  placeholder="e.g., Community families"
                  className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-[#111C14] mb-1">Samples Allocated</label>
                <input
                  type="number"
                  min={0}
                  value={form.samplesDistributed}
                  onChange={(e) => setForm({ ...form, samplesDistributed: Number(e.target.value) })}
                  className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-[#111C14] mb-1">Event Budget (INR)</label>
                <input
                  type="number"
                  min={0}
                  value={form.eventBudget}
                  onChange={(e) => setForm({ ...form, eventBudget: Number(e.target.value) })}
                  className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg font-mono"
                />
              </div>
            </div>

            <div>
              <label className="block font-medium text-[#111C14] mb-1.5">
                Products Promoted ({selectedProducts.length} selected)
              </label>
              <div className="max-h-36 overflow-y-auto border border-[#E2EAE3] rounded-lg p-2.5 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-1.5">
                {SIDS_PRODUCTS.map((p) => {
                  const active = selectedProducts.includes(p.name);
                  return (
                    <label key={p.name} className="flex items-center gap-2 px-1.5 py-1 rounded hover:bg-[#F8FAF8] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={active}
                        onChange={() => toggleProduct(p.name)}
                        className="accent-[#166534]"
                      />
                      <span className="truncate">{p.name}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block font-medium text-[#111C14] mb-1">Objectives</label>
                <textarea
                  rows={2}
                  value={form.objectives}
                  onChange={(e) => setForm({ ...form, objectives: e.target.value })}
                  placeholder="Sampling & subscription targets..."
                  className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-[#111C14] mb-1">Execution Notes</label>
                <textarea
                  rows={2}
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  placeholder="Booth setup or point-of-contact notes..."
                  className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg"
                />
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="flex flex-wrap justify-end gap-3 pt-4 border-t border-[#E2EAE3]">
        <button
          type="button"
          onClick={onCancel}
          className="px-4 py-2 border border-[#E2EAE3] rounded-lg text-xs font-medium cursor-pointer"
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={submitting}
          onClick={() => saveEventRecord(true)}
          className="px-4 py-2 border border-[#166534] text-[#166534] rounded-lg text-xs font-medium hover:bg-[#F0F7F2] cursor-pointer disabled:opacity-60 whitespace-nowrap"
        >
          {submitting ? 'Saving...' : 'Save & Schedule Another'}
        </button>
        <button
          type="submit"
          disabled={submitting}
          className="px-5 py-2 bg-[#166534] text-white rounded-lg text-xs font-medium hover:bg-[#14532D] cursor-pointer disabled:opacity-60 whitespace-nowrap"
        >
          {submitting ? 'Saving...' : 'Save Event'}
        </button>
      </div>
    </form>
  );
};

export const EventDetailsView: React.FC<{
  currentUser: DbUser;
  eventId: string;
  onBack: () => void;
}> = ({ currentUser, eventId, onBack }) => {
  const [bundle, setBundle] = useState<any>(null);
  const [tab, setTab] = useState<'overview' | 'feedback' | 'sales' | 'media' | 'competitors' | 'report'>('overview');
  const [activeDay, setActiveDay] = useState<WeekendDay>('Friday');
  const [loading, setLoading] = useState(true);
  const [runningReport, setRunningReport] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmSendReportId, setConfirmSendReportId] = useState<string | null>(null);

  // Attendance drafts keyed by `${day}::${memberName}`
  const [attDrafts, setAttDrafts] = useState<
    Record<string, { status: 'Present' | 'Late' | 'Absent' | 'Pending'; checkInTime: string; notes: string }>
  >({});
  const [savingMemberKey, setSavingMemberKey] = useState<string | null>(null);
  const [selectedMemberName, setSelectedMemberName] = useState<string | null>(null);
  const [memberDetailTab, setMemberDetailTab] = useState<'all' | 'sales' | 'feedback' | 'coupons' | 'media'>('all');
  const memberPanelRef = React.useRef<HTMLDivElement | null>(null);
  const [roster, setRoster] = useState<SelectableTeamMember[]>([]);
  const [selectedRosterId, setSelectedRosterId] = useState<string>('');
  const [newMemberName, setNewMemberName] = useState('');
  const [newMemberRole, setNewMemberRole] = useState('Field Executive');

  // Event-day Stall / Group Photo state
  const [dayPhotoCategory, setDayPhotoCategory] = useState<'Stall Photo' | 'Group Photo'>('Stall Photo');
  const [dayPhotoFiles, setDayPhotoFiles] = useState<File[]>([]);
  const [uploadingDayPhotos, setUploadingDayPhotos] = useState(false);

  // Collapsible forms for Feedback / Sales / Media / Competitors
  const [showFbForm, setShowFbForm] = useState(false);
  const [showSaleForm, setShowSaleForm] = useState(false);
  const [showMediaForm, setShowMediaForm] = useState(false);
  const [showCompForm, setShowCompForm] = useState(false);

  // Inline Feedback form
  const [fbForm, setFbForm] = useState({
    customerName: '',
    product: SIDS_PRODUCTS[0].name,
    category: 'Taste',
    feedbackText: '',
    sentiment: 'Positive' as 'Positive' | 'Negative' | 'Neutral',
    severity: 'Low' as 'Low' | 'Medium' | 'High' | 'Critical',
    followUpRequired: false,
    contactConsent: false,
    customerContact: '',
  });
  const [savingFb, setSavingFb] = useState(false);
  const [classifyingFb, setClassifyingFb] = useState(false);

  // Inline Sales form
  const [saleForm, setSaleForm] = useState({
    productName: SIDS_PRODUCTS[0].name,
    recordType: 'promotional_sale' as 'sampling' | 'promotional_sale' | 'confirmed_order',
    unitsSold: 10,
    unitPrice: SIDS_PRODUCTS[0].priceInr,
    purchasersCount: 8,
    retailerOrders: 0,
  });
  const [savingSale, setSavingSale] = useState(false);

  // Inline Farm Visit Coupon & App Recharge forms
  const [showCouponForm, setShowCouponForm] = useState(false);
  const [couponForm, setCouponForm] = useState({
    customerName: '',
    mobileNumber: '',
    couponsCount: 2,
    preferredVisitDate: getTodayIsoLocal(),
    notes: '',
  });
  const [savingCoupon, setSavingCoupon] = useState(false);

  const [showRechargeForm, setShowRechargeForm] = useState(false);
  const [rechargeForm, setRechargeForm] = useState({
    customerName: '',
    appInstalled: true,
    recharged: true,
    rechargeAmount: 1000,
    planType: '30-Day A2 Subscription',
    notes: '',
  });
  const [savingRecharge, setSavingRecharge] = useState(false);

  // Inline Media Tab form
  const [tabMediaCategory, setTabMediaCategory] = useState('Stall Photo');
  const [tabMediaDay, setTabMediaDay] = useState<string>('Friday');
  const [tabMediaFiles, setTabMediaFiles] = useState<File[]>([]);
  const [uploadingTabMedia, setUploadingTabMedia] = useState(false);

  // Inline Competitor form
  const [compForm, setCompForm] = useState({
    competitorBrand: '',
    competitorProduct: '',
    competitorPrice: 0,
    packagingSize: '500ml',
    shelfVisibility: 'Medium',
    promotionalOffers: '',
    consumerOpinion: '',
  });
  const [savingComp, setSavingComp] = useState(false);

  const loadDetails = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await getEventBundleFs(eventId, currentUser);
      setBundle(res);
      const days: string[] =
        Array.isArray(res.event?.weekendDays) && res.event.weekendDays.length > 0
          ? res.event.weekendDays
          : ['Friday', 'Saturday', 'Sunday'];
      if (!days.includes(activeDay) && WEEKEND_DAYS.includes(days[0] as WeekendDay)) {
        setActiveDay(days[0] as WeekendDay);
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setSelectedMemberName(null);
    setMemberDetailTab('all');
    loadDetails();
    if (isUserFullTimerOrLeader(currentUser)) {
      listSelectableTeamRosterFs()
        .then(setRoster)
        .catch(() => setRoster([]));
    }
  }, [eventId]);

  const handleMarkCompletedAndReport = async () => {
    setRunningReport(true);
    setStatusMsg('Generating AI intelligence report...');
    setError(null);
    try {
      await updateEventStatusOrDetailsFs(eventId, currentUser, { status: 'COMPLETED', autoTriggerReport: true });
      await loadDetails();
      setTab('report');
      setStatusMsg('Event marked COMPLETED and AI Intelligence Report generated.');
    } catch (err: any) {
      setStatusMsg(null);
      setError(err.message || 'AI report generation failed.');
      await loadDetails().catch(() => {});
    } finally {
      setRunningReport(false);
    }
  };

  const handleGenerateReportOnly = async () => {
    setRunningReport(true);
    setStatusMsg('Analyzing event records & photos...');
    setError(null);
    try {
      await runEventReportWorkflowFs(eventId, currentUser, { autoEmail: false });
      await loadDetails();
      setTab('report');
      setStatusMsg('New AI Event Intelligence Report generated.');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setRunningReport(false);
    }
  };

  const handleSendEmailConfirmed = async (reportId: string) => {
    setConfirmSendReportId(null);
    setRunningReport(true);
    setError(null);
    try {
      const target = bundle?.reports?.find((r: any) => r.id === reportId);
      if (!target) throw new Error('Report not found.');
      const res = await dispatchReportEmailFs(target, currentUser);
      await loadDetails();
      setStatusMsg(
        res.sendResult?.success
          ? `Leadership email delivered via ${res.sendResult.provider}.`
          : res.sendResult?.error || 'Email logged.'
      );
    } catch (err: any) {
      setError(err.message);
    } finally {
      setRunningReport(false);
    }
  };

  const handleSaveMemberAttendance = async (
    memberName: string,
    roleInEvent: string,
    existingRecord: EventAttendanceItem | undefined,
    overrideNow = false
  ) => {
    if (!bundle) return;
    const key = `${activeDay}::${memberName}`;
    const draft = attDrafts[key];
    const dayDates = getWeekendDatesMap(bundle.event.eventDate);
    const nextStatus = overrideNow
      ? 'Present'
      : draft?.status || existingRecord?.status || 'Present';
    const nextTime = overrideNow
      ? getCurrentTimeHHMM()
      : draft?.checkInTime || existingRecord?.checkInTime || getCurrentTimeHHMM();
    const nextNotes = draft?.notes ?? existingRecord?.notes ?? '';

    setSavingMemberKey(key);
    setError(null);
    try {
      await saveAttendanceFs(bundle.event, currentUser, {
        attendanceId: existingRecord?.id,
        eventDay: activeDay,
        attendanceDate: dayDates[activeDay],
        memberName,
        roleInEvent,
        status: nextStatus,
        checkInTime: nextTime,
        notes: nextNotes || null,
      });
      await loadDetails();
      setStatusMsg(`${memberName} marked ${nextStatus} at ${nextTime} (${activeDay}).`);
    } catch (err: any) {
      setError(err.message || 'Failed to save attendance.');
    } finally {
      setSavingMemberKey(null);
    }
  };

  const handleAddEventMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bundle) return;
    const chosen = roster.find((m) => m.id === selectedRosterId);
    const resolvedName = (chosen ? chosen.name : newMemberName).trim();
    const resolvedRole = (chosen
      ? chosen.memberTier === 'Intern'
        ? 'Intern'
        : newMemberRole || 'Field Executive'
      : newMemberRole
    ).trim();
    if (!resolvedName) return;

    setError(null);
    try {
      const added = await addEventTeamMemberFs(
        bundle.event,
        currentUser,
        resolvedName,
        resolvedRole || 'Field Executive',
        chosen?.email || null
      );
      const dayDates = getWeekendDatesMap(bundle.event.eventDate);
      await saveAttendanceFs(bundle.event, currentUser, {
        eventDay: activeDay,
        attendanceDate: dayDates[activeDay],
        memberName: added.memberName,
        roleInEvent: added.roleInEvent,
        status: 'Present',
        checkInTime: getCurrentTimeHHMM(),
      });
      setSelectedRosterId('');
      setNewMemberName('');
      setNewMemberRole('Field Executive');
      await loadDetails();
      setStatusMsg(`${added.memberName} added and checked in for ${activeDay}.`);
    } catch (err: any) {
      setError(err.message || 'Failed to add team member.');
    }
  };

  const handleUploadDayPhotos = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bundle || dayPhotoFiles.length === 0) return;
    setUploadingDayPhotos(true);
    setError(null);
    try {
      const formData = new FormData();
      formData.append('eventName', bundle.event.name);
      formData.append('eventCategory', bundle.event.category);
      formData.append('venueName', bundle.event.venueName || bundle.event.location);
      formData.append('category', dayPhotoCategory);
      formData.append('runAiAnalysis', 'true');
      for (const file of dayPhotoFiles) {
        const compressed = await compressImageFile(file);
        formData.append('files', compressed);
      }
      const uploaded = await apiFetch<{ files: any[] }>('/api/media/upload', { method: 'POST', body: formData });
      await saveUploadedMediaFs(
        currentUser,
        bundle.event,
        (uploaded.files || []).map((f: any) => ({ ...f, eventDay: activeDay }))
      );
      setDayPhotoFiles([]);
      await loadDetails();
      setStatusMsg(`${dayPhotoCategory} uploaded for ${activeDay}.`);
    } catch (err: any) {
      setError(err.message || 'Failed to upload photo.');
    } finally {
      setUploadingDayPhotos(false);
    }
  };

  const handleClassifyFb = async () => {
    if (!fbForm.feedbackText.trim()) return;
    setClassifyingFb(true);
    try {
      const res = await apiFetch<{
        category: string;
        sentiment: 'Positive' | 'Negative' | 'Neutral';
        severity: 'Low' | 'Medium' | 'High' | 'Critical';
        followUpRequired: boolean;
      }>('/api/ai/classify-feedback', {
        method: 'POST',
        body: JSON.stringify({ feedbackText: fbForm.feedbackText, product: fbForm.product }),
      });
      setFbForm((prev) => ({
        ...prev,
        category: res.category || prev.category,
        sentiment: res.sentiment || prev.sentiment,
        severity: res.severity || prev.severity,
        followUpRequired: Boolean(res.followUpRequired),
      }));
    } catch (err: any) {
      setError(err.message || 'AI classification failed.');
    } finally {
      setClassifyingFb(false);
    }
  };

  const handleSaveInlineFeedback = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bundle || !fbForm.feedbackText.trim()) return;
    setSavingFb(true);
    setError(null);
    try {
      await createFeedbackFs(currentUser, {
        ...fbForm,
        eventId: bundle.event.id,
        location: bundle.event.location,
        feedbackDate: getWeekendDatesMap(bundle.event.eventDate)[activeDay] || bundle.event.eventDate,
      });
      setFbForm((prev) => ({ ...prev, customerName: '', feedbackText: '', customerContact: '' }));
      setShowFbForm(false);
      await loadDetails();
      setStatusMsg('Customer feedback recorded.');
    } catch (err: any) {
      setError(err.message || 'Failed to save feedback.');
    } finally {
      setSavingFb(false);
    }
  };

  const handleSaveInlineSale = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bundle) return;
    setSavingSale(true);
    setError(null);
    try {
      const meta = SIDS_PRODUCTS.find((p) => p.name === saleForm.productName);
      await createSaleFs(currentUser, {
        eventId: bundle.event.id,
        productName: saleForm.productName,
        productCategory: meta?.category || 'Milk',
        recordType: saleForm.recordType,
        unitsSold: saleForm.unitsSold,
        unitPrice: saleForm.unitPrice,
        purchasersCount: saleForm.purchasersCount,
        retailerOrders: saleForm.retailerOrders,
        salesDate: getWeekendDatesMap(bundle.event.eventDate)[activeDay] || bundle.event.eventDate,
        salesLocation: bundle.event.location,
      });
      setShowSaleForm(false);
      await loadDetails();
      setStatusMsg('Sales entry recorded.');
    } catch (err: any) {
      setError(err.message || 'Failed to save sale.');
    } finally {
      setSavingSale(false);
    }
  };

  const handleSaveInlineCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bundle) return;
    setSavingCoupon(true);
    setError(null);
    try {
      await createFarmVisitCouponFs(currentUser, {
        eventId: bundle.event.id,
        ...couponForm,
        issuedDate: getWeekendDatesMap(bundle.event.eventDate)[activeDay] || getTodayIsoLocal(),
      });
      setCouponForm((p) => ({ ...p, customerName: '', mobileNumber: '', couponsCount: 2, notes: '' }));
      setShowCouponForm(false);
      await loadDetails();
      setStatusMsg('Farm visit coupon recorded.');
    } catch (err: any) {
      setError(err.message || 'Failed to save coupon.');
    } finally {
      setSavingCoupon(false);
    }
  };

  const handleSaveInlineRecharge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bundle) return;
    setSavingRecharge(true);
    setError(null);
    try {
      await createAppRechargeFs(currentUser, {
        eventId: bundle.event.id,
        ...rechargeForm,
        rechargeDate: getWeekendDatesMap(bundle.event.eventDate)[activeDay] || getTodayIsoLocal(),
      });
      setRechargeForm((p) => ({ ...p, customerName: '', rechargeAmount: 1000, notes: '' }));
      setShowRechargeForm(false);
      await loadDetails();
      setStatusMsg('App install & recharge recorded.');
    } catch (err: any) {
      setError(err.message || 'Failed to save app recharge.');
    } finally {
      setSavingRecharge(false);
    }
  };

  const handleUploadTabMedia = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bundle || tabMediaFiles.length === 0) return;
    setUploadingTabMedia(true);
    setError(null);
    try {
      const formData = new FormData();
      formData.append('eventName', bundle.event.name);
      formData.append('eventCategory', bundle.event.category);
      formData.append('venueName', bundle.event.venueName || bundle.event.location);
      formData.append('category', tabMediaCategory);
      formData.append('runAiAnalysis', 'true');
      for (const file of tabMediaFiles) {
        const compressed = await compressImageFile(file);
        formData.append('files', compressed);
      }
      const uploaded = await apiFetch<{ files: any[] }>('/api/media/upload', { method: 'POST', body: formData });
      await saveUploadedMediaFs(
        currentUser,
        bundle.event,
        (uploaded.files || []).map((f: any) => ({ ...f, eventDay: tabMediaDay || null }))
      );
      setTabMediaFiles([]);
      setShowMediaForm(false);
      await loadDetails();
      setStatusMsg('Media uploaded.');
    } catch (err: any) {
      setError(err.message || 'Media upload failed.');
    } finally {
      setUploadingTabMedia(false);
    }
  };

  const handleSaveInlineCompetitor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bundle || !compForm.competitorBrand.trim() || !compForm.competitorProduct.trim()) return;
    setSavingComp(true);
    setError(null);
    try {
      await createCompetitorFs(currentUser, {
        ...compForm,
        eventId: bundle.event.id,
        location: bundle.event.location,
      });
      setCompForm({
        competitorBrand: '',
        competitorProduct: '',
        competitorPrice: 0,
        packagingSize: '500ml',
        shelfVisibility: 'Medium',
        promotionalOffers: '',
        consumerOpinion: '',
      });
      setShowCompForm(false);
      await loadDetails();
      setStatusMsg('Competitor observation logged.');
    } catch (err: any) {
      setError(err.message || 'Failed to save competitor observation.');
    } finally {
      setSavingComp(false);
    }
  };

  if (loading) return <div className="p-8 text-xs text-[#526658]">Loading event profile...</div>;
  if (!bundle) return <div className="p-8 text-xs text-[#991B1B]">{error || 'Event not found'}</div>;

  const {
    event,
    teamMembers,
    products,
    memberDirectory = [],
    attendance = [],
    media,
    feedback,
    sales,
    trials,
    leads,
    coupons = [],
    recharges = [],
    competitors,
    reports,
    emails,
    travelTrips = [],
  } = bundle;

  const canManageEvents = isUserFullTimerOrLeader(currentUser);
  const latestReport = reports[0];
  const totalRevenue = sales.reduce((s: number, r: any) => s + Number(r.totalRevenue || 0), 0);
  const dayDates = getWeekendDatesMap(event.eventDate);
  const configuredDays: WeekendDay[] =
    Array.isArray(event.weekendDays) && event.weekendDays.length > 0
      ? event.weekendDays.filter((d: string): d is WeekendDay => WEEKEND_DAYS.includes(d as WeekendDay))
      : ['Friday', 'Saturday', 'Sunday'];
  const eventDaysList: WeekendDay[] = configuredDays.length > 0 ? configuredDays : ['Friday', 'Saturday', 'Sunday'];

  const directoryByName = new Map<string, any>();
  const directoryByEmail = new Map<string, any>();
  for (const d of memberDirectory) {
    if (d.name) directoryByName.set(String(d.name).trim().toLowerCase(), d);
    if (d.email) directoryByEmail.set(String(d.email).trim().toLowerCase(), d);
  }
  const rosterByName = new Map<string, SelectableTeamMember>();
  const rosterByEmail = new Map<string, SelectableTeamMember>();
  for (const r of roster) {
    if (r.name) rosterByName.set(String(r.name).trim().toLowerCase(), r);
    if (r.email) rosterByEmail.set(String(r.email).trim().toLowerCase(), r);
  }

  interface EnrichedRosterMember {
    memberName: string;
    roleInEvent: string;
    uid: string | null;
    email: string | null;
    memberTier: string | null;
    region: string | null;
  }

  const dayAttendance: EventAttendanceItem[] = attendance.filter((a: EventAttendanceItem) => a.eventDay === activeDay);
  const memberRosterMap = new Map<string, EnrichedRosterMember>();
  const registerRosterMember = (rawName: string, roleInEvent: string, explicitEmail?: string | null) => {
    const cleanName = String(rawName || '').trim();
    if (!cleanName) return;
    const key = cleanName.toLowerCase();
    const dirMatch =
      directoryByName.get(key) ||
      (explicitEmail ? directoryByEmail.get(explicitEmail.trim().toLowerCase()) : undefined);
    const rosMatch =
      rosterByName.get(key) ||
      (explicitEmail ? rosterByEmail.get(explicitEmail.trim().toLowerCase()) : undefined);
    const existing = memberRosterMap.get(key);
    const resolvedTier =
      existing?.memberTier ||
      dirMatch?.memberTier ||
      rosMatch?.memberTier ||
      (roleInEvent.toLowerCase().includes('intern') ? 'Intern' : null);

    memberRosterMap.set(key, {
      memberName: existing?.memberName || cleanName,
      roleInEvent: existing?.roleInEvent || roleInEvent || 'Field Executive',
      uid: existing?.uid || dirMatch?.uid || null,
      email: existing?.email || explicitEmail || dirMatch?.email || rosMatch?.email || null,
      memberTier: resolvedTier,
      region: existing?.region || dirMatch?.region || rosMatch?.region || null,
    });
  };

  for (const m of teamMembers) {
    if (m.memberName) registerRosterMember(m.memberName, m.roleInEvent || 'Field Executive');
  }
  if (event.teamLeaderName) {
    registerRosterMember(event.teamLeaderName, 'POC / Event Lead');
  }
  if (Array.isArray(event.assignedMemberNames)) {
    event.assignedMemberNames.forEach((nm: string, idx: number) => {
      const em = Array.isArray(event.assignedEmails) ? event.assignedEmails[idx] || null : null;
      registerRosterMember(nm, 'Field Member', em);
    });
  }
  for (const a of attendance) {
    registerRosterMember(a.memberName, a.roleInEvent || 'Field Executive');
  }
  const memberRoster = Array.from(memberRosterMap.values());

  const doesRecordBelongToMember = (item: any, member: EnrichedRosterMember): boolean => {
    const targetName = member.memberName.trim().toLowerCase();
    const targetEmailPrefix = member.email ? member.email.split('@')[0].trim().toLowerCase() : '';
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
      member.uid &&
      (item.actorUid === member.uid ||
        item.createdBy === member.uid ||
        item.recordedBy === member.uid ||
        item.uploadedBy === member.uid)
    ) {
      return true;
    }
    if (itemActorName && itemActorName === targetName) return true;
    return false;
  };

  const getMemberActivityBundle = (member: EnrichedRosterMember) => {
    const memberKey = member.memberName.trim().toLowerCase();
    const attByDay = eventDaysList.map((day) => {
      const rec = attendance.find(
        (a: EventAttendanceItem) => a.eventDay === day && a.memberName.trim().toLowerCase() === memberKey
      );
      return {
        day,
        date: dayDates[day],
        record: rec || null,
        status: rec?.status || 'Pending',
      };
    });

    const memberSales = sales.filter((s: any) => doesRecordBelongToMember(s, member));
    const memberFeedback = feedback.filter((f: any) => doesRecordBelongToMember(f, member));
    const memberCoupons = coupons.filter((c: any) => doesRecordBelongToMember(c, member));
    const memberRecharges = recharges.filter((r: any) => doesRecordBelongToMember(r, member));
    const memberMedia = media.filter((m: any) => doesRecordBelongToMember(m, member));
    const memberTrials = trials.filter((t: any) => doesRecordBelongToMember(t, member));
    const memberLeads = leads.filter((l: any) => doesRecordBelongToMember(l, member));
    const memberCompetitors = competitors.filter((c: any) => doesRecordBelongToMember(c, member));

    const salesRevenue = memberSales.reduce((sum: number, s: any) => sum + Number(s.totalRevenue || 0), 0);
    const unitsSold = memberSales
      .filter((s: any) => s.recordType !== 'sampling')
      .reduce((sum: number, s: any) => sum + Number(s.unitsSold || 0), 0);
    const samplingUnits = memberSales
      .filter((s: any) => s.recordType === 'sampling')
      .reduce((sum: number, s: any) => sum + Number(s.unitsSold || 0), 0);
    const purchasersCount = memberSales.reduce((sum: number, s: any) => sum + Number(s.purchasersCount || 0), 0);
    const retailerOrders = memberSales.reduce((sum: number, s: any) => sum + Number(s.retailerOrders || 0), 0);
    const totalCouponsGiven = memberCoupons.reduce((sum: number, c: any) => sum + Number(c.couponsCount || 0), 0);
    const appInstallsCount = memberRecharges.filter((r: any) => r.appInstalled).length;
    const rechargesCount = memberRecharges.filter((r: any) => r.recharged || Number(r.rechargeAmount || 0) > 0).length;
    const rechargeAmountTotal = memberRecharges.reduce((sum: number, r: any) => sum + Number(r.rechargeAmount || 0), 0);
    const daysPresent = attByDay.filter((d) => d.status === 'Present' || d.status === 'Late').length;
    const trialsTotal = memberTrials.reduce((sum: number, t: any) => sum + Number(t.trialsCount || 0), 0);
    const trialsConverted = memberTrials.reduce((sum: number, t: any) => sum + Number(t.convertedCount || 0), 0);

    return {
      member,
      attByDay,
      daysPresent,
      memberSales,
      memberFeedback,
      memberCoupons,
      memberRecharges,
      memberMedia,
      memberTrials,
      memberLeads,
      memberCompetitors,
      salesRevenue,
      unitsSold,
      samplingUnits,
      purchasersCount,
      retailerOrders,
      totalCouponsGiven,
      appInstallsCount,
      rechargesCount,
      rechargeAmountTotal,
      trialsTotal,
      trialsConverted,
    };
  };

  const selectedMember = selectedMemberName
    ? memberRoster.find((m) => m.memberName.toLowerCase() === selectedMemberName.toLowerCase()) || null
    : null;
  const selectedMemberProfile = selectedMember ? getMemberActivityBundle(selectedMember) : null;

  const dayPhotos = media.filter(
    (m: any) =>
      (m.category === 'Stall Photo' || m.category === 'Group Photo' || m.eventDay === activeDay) &&
      (!m.eventDay || m.eventDay === activeDay)
  );

  return (
    <div className="space-y-6">
      {/* Header Card */}
      <div className="bg-white border border-[#E2EAE3] rounded-xl p-4 sm:p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#526658]">
              <button onClick={onBack} className="text-[#166534] font-medium hover:underline cursor-pointer py-1">
                Events
              </button>
              <span aria-hidden="true">/</span>
              <span className="font-mono">{event.eventCode}</span>
              {(event.fmNumber || event.smNumber) && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono font-medium text-[#111C14]">FM {event.fmNumber || event.smNumber}</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span>{event.category}</span>
              <span aria-hidden="true">·</span>
              <span className="font-medium text-[#111C14]">{event.status}</span>
            </div>
            <h2 className="text-lg sm:text-xl font-bold text-[#111C14]">{event.name}</h2>
            <div className="text-xs text-[#526658] flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="inline-flex items-center gap-1">
                <MapPin className="w-3.5 h-3.5 text-[#166534]" />
                {event.location}
              </span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1 font-mono">
                <Calendar className="w-3.5 h-3.5 text-[#166534]" />
                {event.eventDate}
                {event.endDate ? ` – ${event.endDate}` : ''}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Planned {event.planningDay || 'Thursday'} ({event.plannedDate || event.eventDate})
              </span>
              <span aria-hidden="true">·</span>
              <span>POC: {event.pocName || event.teamLeaderName}</span>
            </div>
          </div>

          {canManageEvents && (
            <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2 shrink-0">
              {event.status !== 'COMPLETED' && (
                <button
                  onClick={handleMarkCompletedAndReport}
                  disabled={runningReport}
                  className="flex items-center justify-center gap-1.5 min-h-[40px] px-4 py-2 bg-[#166534] text-white rounded-lg text-xs font-medium hover:bg-[#14532D] cursor-pointer disabled:opacity-60 whitespace-nowrap"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  {runningReport ? 'Processing...' : 'Complete & Run AI Report'}
                </button>
              )}
              <button
                onClick={handleGenerateReportOnly}
                disabled={runningReport}
                className="flex items-center justify-center gap-1.5 min-h-[40px] px-4 py-2 border border-[#166534] text-[#166534] rounded-lg text-xs font-medium hover:bg-[#F0F7F2] cursor-pointer disabled:opacity-60 whitespace-nowrap"
              >
                <Sparkles className="w-4 h-4" />
                {runningReport ? 'Analyzing...' : 'Generate AI Report'}
              </button>
            </div>
          )}
        </div>

        {statusMsg && (
          <div className="p-3 rounded-lg bg-[#F0F7F2] border border-[#BBF7D0] text-xs text-[#166534]">
            {statusMsg}
          </div>
        )}
        {error && (
          <div className="p-3 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#991B1B]">
            {error}
          </div>
        )}

        {/* Clean 5-metric summary row */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-4 pt-4 border-t border-[#E2EAE3] text-xs">
          <div>
            <div className="text-[#526658]">Team Allotted</div>
            <div className="text-lg font-bold font-mono tabular-nums text-[#111C14]">{memberRoster.length}</div>
          </div>
          <div>
            <div className="text-[#526658]">Attendance Logs</div>
            <div className="text-lg font-bold font-mono tabular-nums text-[#111C14]">{attendance.length}</div>
          </div>
          <div>
            <div className="text-[#526658]">Footfall / Samples</div>
            <div className="text-lg font-bold font-mono tabular-nums text-[#111C14]">
              {event.actualFootfall} / {event.samplesDistributed}
            </div>
          </div>
          <div>
            <div className="text-[#526658]">Revenue</div>
            <div className="text-lg font-bold font-mono tabular-nums text-[#111C14]">
              INR {totalRevenue.toLocaleString('en-IN')}
            </div>
          </div>
          <div>
            <div className="text-[#526658]">Feedback / Media</div>
            <div className="text-lg font-bold font-mono tabular-nums text-[#111C14]">
              {feedback.length} / {media.length}
            </div>
          </div>
        </div>
      </div>

      {/* Single-Line Workflow Tabs */}
      <div className="border-b border-[#E2EAE3] overflow-x-auto">
        <div className="flex items-center gap-4 sm:gap-6 text-xs font-medium min-w-max">
          {[
            { id: 'overview', label: '1. Attendance & Photos' },
            { id: 'feedback', label: `2. Feedback (${feedback.length})` },
            { id: 'sales', label: `3. Sales, Coupons & App (${sales.length + coupons.length + recharges.length})` },
            { id: 'media', label: `4. Media (${media.length})` },
            { id: 'competitors', label: `5. Competitors (${competitors.length})` },
            ...(canManageEvents ? [{ id: 'report', label: `6. AI Report (${reports.length})` }] : []),
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id as any)}
              className={`min-h-[42px] pb-2.5 pt-1 border-b-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                tab === t.id
                  ? 'border-[#166534] text-[#166534] font-semibold'
                  : 'border-transparent text-[#526658] hover:text-[#111C14]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Tab 1: Event-Day Attendance with Time + Stall / Group Photo */}
      {tab === 'overview' && (
        <div className="space-y-6">
          {/* Clean Segmented Day Selector */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-1 bg-[#EAEFEA] rounded-lg w-fit">
              {eventDaysList.map((day) => {
                const isActive = activeDay === day;
                return (
                  <button
                    key={day}
                    type="button"
                    onClick={() => setActiveDay(day)}
                    className={`px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      isActive ? 'bg-white text-[#166534] shadow-xs font-semibold' : 'text-[#526658] hover:text-[#111C14]'
                    }`}
                  >
                    {day} · <span className="font-mono">{dayDates[day].slice(5)}</span>
                  </button>
                );
              })}
            </div>
            <div className="text-xs text-[#526658] font-mono tabular-nums">
              {dayAttendance.filter((a) => a.status === 'Present' || a.status === 'Late').length}/{memberRoster.length} checked in
              {' · '}
              {dayPhotos.length} photo(s) on {activeDay}
            </div>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 items-start">
            {/* Team Attendance Table */}
            <div className="bg-white border border-[#E2EAE3] rounded-xl overflow-hidden text-xs">
              <div className="px-5 py-4 border-b border-[#E2EAE3] flex items-center justify-between">
                <h3 className="text-sm font-semibold text-[#111C14]">
                  Team Attendance · {activeDay} ({dayDates[activeDay]})
                </h3>
              </div>

              {/* Mobile Attendance Cards */}
              <div className="md:hidden divide-y divide-[#E2EAE3]">
                {memberRoster.map((member) => {
                  const existingRecord = dayAttendance.find(
                    (a) => a.memberName.trim().toLowerCase() === member.memberName.trim().toLowerCase()
                  );
                  const key = `${activeDay}::${member.memberName}`;
                  const draft = attDrafts[key] || {
                    status: existingRecord?.status || 'Pending',
                    checkInTime: existingRecord?.checkInTime || event.startTime || '06:30',
                    notes: existingRecord?.notes || '',
                  };
                  const isSaving = savingMemberKey === key;
                  const isSelected =
                    selectedMember?.memberName.toLowerCase() === member.memberName.toLowerCase();
                  const previewStats = getMemberActivityBundle(member);

                  return (
                    <div
                      key={member.memberName}
                      onClick={() => {
                        const closing =
                          selectedMemberName &&
                          selectedMemberName.toLowerCase() === member.memberName.toLowerCase();
                        setSelectedMemberName(closing ? null : member.memberName);
                        if (!closing) {
                          setTimeout(() => {
                            memberPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                          }, 60);
                        }
                      }}
                      className={`p-4 space-y-3 cursor-pointer transition-colors ${
                        isSelected ? 'bg-[#F0F7F2]' : ''
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 font-semibold text-sm text-[#111C14]">
                            <span className={isSelected ? 'text-[#166534]' : ''}>{member.memberName}</span>
                            <ChevronRight
                              className={`w-4 h-4 transition-transform ${
                                isSelected ? 'text-[#166534] rotate-90' : 'text-[#8FA395]'
                              }`}
                            />
                          </div>
                          <div className="text-[11px] text-[#6B7F71]">
                            {member.roleInEvent}
                            {member.memberTier && (
                              <span>
                                {' · '}
                                {member.memberTier === 'Full-Timer' ? 'Marketing Executive' : 'Intern'}
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="text-[11px] font-mono tabular-nums text-[#526658] text-right shrink-0">
                          {previewStats.daysPresent}/{eventDaysList.length}d · {previewStats.memberFeedback.length} fb · INR{' '}
                          {previewStats.salesRevenue.toLocaleString('en-IN')}
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2" onClick={(e) => e.stopPropagation()}>
                        <select
                          value={draft.status}
                          onChange={(e) =>
                            setAttDrafts((prev) => ({
                              ...prev,
                              [key]: { ...draft, status: e.target.value as any },
                            }))
                          }
                          className="min-h-[40px] px-2.5 py-2 border border-[#E2EAE3] rounded-lg bg-white text-xs"
                        >
                          <option value="Pending">Pending</option>
                          <option value="Present">Present</option>
                          <option value="Late">Late</option>
                          <option value="Absent">Absent</option>
                        </select>
                        <div className="min-h-[40px] flex items-center gap-1.5 border border-[#E2EAE3] rounded-lg px-2.5 py-1.5 bg-[#F8FAF8]">
                          <Clock className="w-3.5 h-3.5 text-[#6B7F71] shrink-0" />
                          <input
                            type="time"
                            value={draft.checkInTime}
                            onChange={(e) =>
                              setAttDrafts((prev) => ({
                                ...prev,
                                [key]: { ...draft, checkInTime: e.target.value },
                              }))
                            }
                            className="bg-transparent font-mono text-xs w-full focus:outline-none"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          disabled={isSaving}
                          onClick={() => handleSaveMemberAttendance(member.memberName, member.roleInEvent, existingRecord, true)}
                          className="min-h-[40px] px-3 py-2 bg-[#166534] text-white rounded-lg font-medium hover:bg-[#14532D] cursor-pointer disabled:opacity-50"
                        >
                          {isSaving ? '...' : existingRecord ? 'Check In' : 'Check In Now'}
                        </button>
                        <button
                          type="button"
                          disabled={isSaving}
                          onClick={() => handleSaveMemberAttendance(member.memberName, member.roleInEvent, existingRecord, false)}
                          className="min-h-[40px] px-3 py-2 border border-[#E2EAE3] bg-white rounded-lg font-medium hover:bg-[#F3F7F4] cursor-pointer disabled:opacity-50"
                        >
                          Save
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Desktop Attendance Table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left">
                  <thead className="bg-[#F8FAF8] text-[#526658] border-b border-[#E2EAE3]">
                    <tr>
                      <th className="py-2.5 px-4 font-medium">Member</th>
                      <th className="py-2.5 px-3 font-medium">Status</th>
                      <th className="py-2.5 px-3 font-medium">Time</th>
                      <th className="py-2.5 px-4 font-medium text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2EAE3]">
                    {memberRoster.map((member) => {
                      const existingRecord = dayAttendance.find(
                        (a) => a.memberName.trim().toLowerCase() === member.memberName.trim().toLowerCase()
                      );
                      const key = `${activeDay}::${member.memberName}`;
                      const draft = attDrafts[key] || {
                        status: existingRecord?.status || 'Pending',
                        checkInTime: existingRecord?.checkInTime || event.startTime || '06:30',
                        notes: existingRecord?.notes || '',
                      };
                      const isSaving = savingMemberKey === key;
                      const isSelected =
                        selectedMember?.memberName.toLowerCase() === member.memberName.toLowerCase();
                      const previewStats = getMemberActivityBundle(member);

                      return (
                        <tr
                          key={member.memberName}
                          onClick={() => {
                            const closing =
                              selectedMemberName &&
                              selectedMemberName.toLowerCase() === member.memberName.toLowerCase();
                            setSelectedMemberName(closing ? null : member.memberName);
                            if (!closing) {
                              setTimeout(() => {
                                memberPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                              }, 60);
                            }
                          }}
                          className={`cursor-pointer transition-colors ${
                            isSelected ? 'bg-[#F0F7F2]' : 'hover:bg-[#FAFDFB]'
                          }`}
                        >
                          <td className="py-2.5 px-4">
                            <div className="flex items-center gap-1.5 font-medium text-[#111C14]">
                              <span className={isSelected ? 'text-[#166534] font-semibold' : ''}>
                                {member.memberName}
                              </span>
                              <ChevronRight
                                className={`w-3.5 h-3.5 transition-transform ${
                                  isSelected ? 'text-[#166534] rotate-90' : 'text-[#8FA395]'
                                }`}
                              />
                            </div>
                            <div className="text-[11px] text-[#6B7F71]">
                              {member.roleInEvent}
                              {member.memberTier && (
                                <span>
                                  {' · '}
                                  {member.memberTier === 'Full-Timer' ? 'Marketing Executive' : 'Intern'}
                                </span>
                              )}
                            </div>
                            <div className="mt-0.5 text-[10px] font-mono text-[#526658]">
                              {previewStats.daysPresent}/{eventDaysList.length}d · {previewStats.memberFeedback.length} fb · INR{' '}
                              {previewStats.salesRevenue.toLocaleString('en-IN')}
                            </div>
                          </td>
                          <td className="py-2.5 px-3" onClick={(e) => e.stopPropagation()}>
                            <select
                              value={draft.status}
                              onChange={(e) =>
                                setAttDrafts((prev) => ({
                                  ...prev,
                                  [key]: { ...draft, status: e.target.value as any },
                                }))
                              }
                              className="px-2 py-1.5 border border-[#E2EAE3] rounded-lg bg-white text-xs"
                            >
                              <option value="Pending">Pending</option>
                              <option value="Present">Present</option>
                              <option value="Late">Late</option>
                              <option value="Absent">Absent</option>
                            </select>
                          </td>
                          <td className="py-2.5 px-3" onClick={(e) => e.stopPropagation()}>
                            <div className="inline-flex items-center gap-1 border border-[#E2EAE3] rounded-lg px-2 py-1 bg-[#F8FAF8]">
                              <Clock className="w-3 h-3 text-[#6B7F71]" />
                              <input
                                type="time"
                                value={draft.checkInTime}
                                onChange={(e) =>
                                  setAttDrafts((prev) => ({
                                    ...prev,
                                    [key]: { ...draft, checkInTime: e.target.value },
                                  }))
                                }
                                className="bg-transparent font-mono text-xs focus:outline-none"
                              />
                            </div>
                          </td>
                          <td
                            className="py-2.5 px-4 text-right whitespace-nowrap space-x-2"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              disabled={isSaving}
                              onClick={() => handleSaveMemberAttendance(member.memberName, member.roleInEvent, existingRecord, true)}
                              className="px-2.5 py-1.5 bg-[#166534] text-white rounded-lg font-medium hover:bg-[#14532D] cursor-pointer disabled:opacity-50"
                            >
                              {isSaving ? '...' : existingRecord ? 'Check In' : 'Check In Now'}
                            </button>
                            <button
                              type="button"
                              disabled={isSaving}
                              onClick={() => handleSaveMemberAttendance(member.memberName, member.roleInEvent, existingRecord, false)}
                              className="px-2.5 py-1.5 border border-[#E2EAE3] rounded-lg font-medium hover:bg-[#F3F7F4] cursor-pointer disabled:opacity-50"
                            >
                              Save
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <form onSubmit={handleAddEventMember} className="px-4 py-3 border-t border-[#E2EAE3] bg-[#FAFDFB] flex flex-wrap gap-2">
                {roster.length > 0 && (
                  <select
                    value={selectedRosterId}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSelectedRosterId(val);
                      const picked = roster.find((m) => m.id === val);
                      if (picked) {
                        setNewMemberName('');
                        setNewMemberRole(picked.memberTier === 'Intern' ? 'Intern' : 'Field Executive');
                      }
                    }}
                    className="flex-1 min-w-[200px] px-3 py-1.5 border border-[#E2EAE3] rounded-lg bg-white text-xs"
                  >
                    <option value="">Select added intern or team member...</option>
                    {roster.some((m) => m.memberTier === 'Intern') && (
                      <optgroup label="Added Interns">
                        {roster
                          .filter((m) => m.memberTier === 'Intern')
                          .map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.name} {m.email ? `(${m.email})` : ''} · {m.region}
                            </option>
                          ))}
                      </optgroup>
                    )}
                    {roster.some((m) => m.memberTier === 'Full-Timer') && (
                      <optgroup label="Marketing Executives & POCs">
                        {roster
                          .filter((m) => m.memberTier === 'Full-Timer')
                          .map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.name} · {m.region}
                            </option>
                          ))}
                      </optgroup>
                    )}
                  </select>
                )}
                {!selectedRosterId && (
                  <input
                    value={newMemberName}
                    onChange={(e) => setNewMemberName(e.target.value)}
                    placeholder={roster.length > 0 ? 'Or type custom name...' : 'Add member name...'}
                    className="flex-1 min-w-[140px] px-3 py-1.5 border border-[#E2EAE3] rounded-lg bg-white"
                  />
                )}
                <input
                  value={newMemberRole}
                  onChange={(e) => setNewMemberRole(e.target.value)}
                  placeholder="Role"
                  className="w-32 px-3 py-1.5 border border-[#E2EAE3] rounded-lg bg-white"
                />
                <button
                  type="submit"
                  disabled={!selectedRosterId && !newMemberName.trim()}
                  className="px-3 py-1.5 border border-[#166534] text-[#166534] rounded-lg font-medium hover:bg-[#F0F7F2] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  Add &amp; Check In
                </button>
              </form>
            </div>

            {/* Stall & Group Photo Capture */}
            <div className="bg-white border border-[#E2EAE3] rounded-xl overflow-hidden text-xs">
              <div className="px-5 py-4 border-b border-[#E2EAE3] flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-[#111C14]">
                  Stall &amp; Group Photos · {activeDay}
                </h3>
                <div className="flex items-center gap-1 p-1 bg-[#F3F7F4] rounded-lg">
                  {(['Stall Photo', 'Group Photo'] as const).map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setDayPhotoCategory(cat)}
                      className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap ${
                        dayPhotoCategory === cat ? 'bg-white text-[#166534] shadow-xs font-semibold' : 'text-[#526658]'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              </div>

              <form onSubmit={handleUploadDayPhotos} className="px-5 py-3.5 border-b border-[#E2EAE3] flex flex-wrap items-center gap-2">
                <input
                  type="file"
                  multiple
                  accept="image/*"
                  capture="environment"
                  onChange={(e) => setDayPhotoFiles(Array.from(e.target.files || []))}
                  className="flex-1 min-w-[180px] text-xs file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border file:border-[#E2EAE3] file:bg-[#F8FAF8] file:text-xs file:font-medium"
                />
                <button
                  type="submit"
                  disabled={uploadingDayPhotos || dayPhotoFiles.length === 0}
                  className="flex items-center gap-1.5 px-3.5 py-2 bg-[#166534] text-white rounded-lg font-medium hover:bg-[#14532D] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  <Upload className="w-3.5 h-3.5" />
                  {uploadingDayPhotos ? 'Uploading...' : `Upload ${dayPhotoCategory}`}
                </button>
              </form>

              <div className="p-5">
                {dayPhotos.length === 0 ? (
                  <div className="py-8 text-center text-[#526658] space-y-2">
                    <Camera className="w-6 h-6 text-[#6B7F71] mx-auto" />
                    <p>No Stall Photo or Group Photo uploaded for {activeDay} yet.</p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {dayPhotos.map((m: any) => (
                      <div key={m.id} className="border border-[#E2EAE3] rounded-lg overflow-hidden">
                        {m.mediaType === 'video' ? (
                          <video src={m.fileUrl} controls className="w-full h-36 object-cover bg-[#F3F7F4]" />
                        ) : (
                          <img
                            src={m.fileUrl}
                            alt={m.fileName}
                            referrerPolicy="no-referrer"
                            className="w-full h-36 object-cover bg-[#F3F7F4]"
                          />
                        )}
                        <div className="p-2.5 flex items-center justify-between text-[11px]">
                          <span className="font-medium text-[#111C14]">{m.category}</span>
                          <span className="text-[#6B7F71]">{m.uploadedByName}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Selected Team Member Attendance & Activity Drill-Down */}
          {selectedMemberProfile && (
            <div
              ref={memberPanelRef}
              className="bg-white border-2 border-[#166534]/30 rounded-xl overflow-hidden text-xs shadow-xs"
            >
              <div className="px-5 py-4 bg-[#F4F8F4] border-b border-[#E2EAE3] flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-lg bg-[#166534] text-white flex items-center justify-center shrink-0">
                    <UserCheck className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h4 className="text-sm font-bold text-[#111C14]">
                        {selectedMemberProfile.member.memberName}
                      </h4>
                      <span className="px-2 py-0.5 rounded bg-white border border-[#DCE5DD] text-[11px] font-medium text-[#166534]">
                        {selectedMemberProfile.member.roleInEvent}
                      </span>
                      {selectedMemberProfile.member.memberTier && (
                        <span className="px-2 py-0.5 rounded bg-[#EAEFEA] text-[11px] font-medium text-[#3B5241]">
                          {selectedMemberProfile.member.memberTier === 'Full-Timer'
                            ? 'Marketing Executive'
                            : 'Intern'}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-[#526658] flex flex-wrap items-center gap-x-2 mt-0.5">
                      <span>
                        Attendance: {selectedMemberProfile.daysPresent}/{eventDaysList.length} days present
                      </span>
                      {selectedMemberProfile.member.region && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{selectedMemberProfile.member.region}</span>
                        </>
                      )}
                      {selectedMemberProfile.member.email && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono">{selectedMemberProfile.member.email}</span>
                        </>
                      )}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedMemberName(null)}
                  className="p-1.5 rounded-lg border border-[#E2EAE3] bg-white text-[#526658] hover:text-[#111C14] hover:bg-[#F3F7F4] cursor-pointer"
                  aria-label="Close member details"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 space-y-5">
                {/* 1. Multi-day Attendance Summary */}
                <div className="space-y-2">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-[#526658]">
                    Attendance Record ({eventDaysList.length} Days)
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {selectedMemberProfile.attByDay.map((d) => {
                      const badgeCls =
                        d.status === 'Present'
                          ? 'bg-[#DCFCE7] text-[#166534] border-[#BBF7D0]'
                          : d.status === 'Late'
                          ? 'bg-[#FEF3C7] text-[#92400E] border-[#FDE68A]'
                          : d.status === 'Absent'
                          ? 'bg-[#FEE2E2] text-[#991B1B] border-[#FECACA]'
                          : 'bg-[#F3F4F6] text-[#4B5563] border-[#E5E7EB]';
                      return (
                        <div
                          key={d.day}
                          className="p-3 rounded-lg border border-[#E2EAE3] bg-[#FAFDFB] space-y-1.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-[#111C14]">
                              {d.day} <span className="font-mono text-[11px] text-[#526658]">({d.date})</span>
                            </span>
                            <span className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${badgeCls}`}>
                              {d.status}
                            </span>
                          </div>
                          {d.record ? (
                            <div className="text-[11px] text-[#526658] space-y-0.5">
                              <div className="font-mono">
                                In: {d.record.checkInTime || '--:--'}
                                {d.record.checkOutTime ? ` · Out: ${d.record.checkOutTime}` : ''}
                              </div>
                              {d.record.notes && <div className="text-[#111C14]">{d.record.notes}</div>}
                              {d.record.recordedByName && (
                                <div className="text-[10px] text-[#6B7F71]">Logged by {d.record.recordedByName}</div>
                              )}
                            </div>
                          ) : (
                            <div className="text-[11px] text-[#6B7F71]">Not checked in yet</div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* 2. Member Contribution KPI Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                  <div className="p-3 rounded-lg border border-[#E2EAE3] bg-[#F8FAF8]">
                    <div className="flex items-center gap-1.5 text-[11px] text-[#526658]">
                      <ShoppingBag className="w-3.5 h-3.5 text-[#166534]" />
                      Total Sales
                    </div>
                    <div className="mt-1 text-base font-bold font-mono tabular-nums text-[#111C14]">
                      INR {selectedMemberProfile.salesRevenue.toLocaleString('en-IN')}
                    </div>
                    <div className="text-[10px] text-[#6B7F71] font-mono">
                      {selectedMemberProfile.unitsSold} units · {selectedMemberProfile.purchasersCount} buyers
                    </div>
                  </div>

                  <div className="p-3 rounded-lg border border-[#E2EAE3] bg-[#F8FAF8]">
                    <div className="flex items-center gap-1.5 text-[11px] text-[#526658]">
                      <MessageSquare className="w-3.5 h-3.5 text-[#166534]" />
                      Feedbacks Taken
                    </div>
                    <div className="mt-1 text-base font-bold font-mono tabular-nums text-[#111C14]">
                      {selectedMemberProfile.memberFeedback.length}
                    </div>
                    <div className="text-[10px] text-[#6B7F71] font-mono">
                      {selectedMemberProfile.memberFeedback.filter((f: any) => f.sentiment === 'Positive').length} pos ·{' '}
                      {selectedMemberProfile.memberFeedback.filter((f: any) => f.sentiment === 'Negative').length} neg
                    </div>
                  </div>

                  <div className="p-3 rounded-lg border border-[#E2EAE3] bg-[#F8FAF8]">
                    <div className="flex items-center gap-1.5 text-[11px] text-[#526658]">
                      <Ticket className="w-3.5 h-3.5 text-[#166534]" />
                      Farm Coupons
                    </div>
                    <div className="mt-1 text-base font-bold font-mono tabular-nums text-[#111C14]">
                      {selectedMemberProfile.totalCouponsGiven}
                    </div>
                    <div className="text-[10px] text-[#6B7F71] font-mono">
                      {selectedMemberProfile.memberCoupons.length} families
                    </div>
                  </div>

                  <div className="p-3 rounded-lg border border-[#E2EAE3] bg-[#F8FAF8]">
                    <div className="flex items-center gap-1.5 text-[11px] text-[#526658]">
                      <Smartphone className="w-3.5 h-3.5 text-[#166534]" />
                      App Recharges
                    </div>
                    <div className="mt-1 text-base font-bold font-mono tabular-nums text-[#111C14]">
                      INR {selectedMemberProfile.rechargeAmountTotal.toLocaleString('en-IN')}
                    </div>
                    <div className="text-[10px] text-[#6B7F71] font-mono">
                      {selectedMemberProfile.appInstallsCount} installs · {selectedMemberProfile.rechargesCount} paid
                    </div>
                  </div>

                  <div className="p-3 rounded-lg border border-[#E2EAE3] bg-[#F8FAF8]">
                    <div className="flex items-center gap-1.5 text-[11px] text-[#526658]">
                      <Camera className="w-3.5 h-3.5 text-[#166534]" />
                      Media &amp; Trials
                    </div>
                    <div className="mt-1 text-base font-bold font-mono tabular-nums text-[#111C14]">
                      {selectedMemberProfile.memberMedia.length} / {selectedMemberProfile.trialsTotal}
                    </div>
                    <div className="text-[10px] text-[#6B7F71] font-mono">
                      photos · {selectedMemberProfile.trialsConverted} converted
                    </div>
                  </div>

                  <div className="p-3 rounded-lg border border-[#E2EAE3] bg-[#F8FAF8]">
                    <div className="flex items-center gap-1.5 text-[11px] text-[#526658]">
                      <FileText className="w-3.5 h-3.5 text-[#166534]" />
                      Leads &amp; Comp
                    </div>
                    <div className="mt-1 text-base font-bold font-mono tabular-nums text-[#111C14]">
                      {selectedMemberProfile.memberLeads.length} / {selectedMemberProfile.memberCompetitors.length}
                    </div>
                    <div className="text-[10px] text-[#6B7F71] font-mono">
                      {selectedMemberProfile.samplingUnits} sampling units
                    </div>
                  </div>
                </div>

                {/* 3. Filter Pills for Member Activity */}
                <div className="flex flex-wrap items-center gap-1.5 border-b border-[#E2EAE3] pb-3">
                  {[
                    { id: 'all', label: 'All Activity' },
                    { id: 'sales', label: `Sales (${selectedMemberProfile.memberSales.length})` },
                    { id: 'feedback', label: `Feedbacks (${selectedMemberProfile.memberFeedback.length})` },
                    {
                      id: 'coupons',
                      label: `Coupons & App (${
                        selectedMemberProfile.memberCoupons.length + selectedMemberProfile.memberRecharges.length
                      })`,
                    },
                    {
                      id: 'media',
                      label: `Media & Field (${
                        selectedMemberProfile.memberMedia.length +
                        selectedMemberProfile.memberTrials.length +
                        selectedMemberProfile.memberLeads.length +
                        selectedMemberProfile.memberCompetitors.length
                      })`,
                    },
                  ].map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setMemberDetailTab(item.id as any)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                        memberDetailTab === item.id
                          ? 'bg-[#166534] text-white'
                          : 'bg-[#F3F7F4] text-[#526658] hover:text-[#111C14]'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>

                {/* 4. Detailed Records Grid */}
                <div className="space-y-4">
                  {/* Sales Breakdown */}
                  {(memberDetailTab === 'all' || memberDetailTab === 'sales') && (
                    <div className="space-y-2">
                      <div className="font-semibold text-[#111C14]">
                        Sales &amp; Sampling Records ({selectedMemberProfile.memberSales.length})
                      </div>
                      {selectedMemberProfile.memberSales.length === 0 ? (
                        <div className="p-3 rounded-lg border border-[#E2EAE3] text-[#6B7F71]">
                          No sales or sampling records logged by {selectedMemberProfile.member.memberName}.
                        </div>
                      ) : (
                        <div className="border border-[#E2EAE3] rounded-lg overflow-x-auto">
                          <table className="w-full text-left">
                            <thead className="bg-[#F8FAF8] text-[#526658] border-b border-[#E2EAE3]">
                              <tr>
                                <th className="py-2 px-3 font-medium">Date</th>
                                <th className="py-2 px-3 font-medium">Product</th>
                                <th className="py-2 px-3 font-medium">Type</th>
                                <th className="py-2 px-3 font-medium text-right">Units</th>
                                <th className="py-2 px-3 font-medium text-right">Buyers</th>
                                <th className="py-2 px-3 font-medium text-right">Revenue</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[#E2EAE3]">
                              {selectedMemberProfile.memberSales.map((s: any) => (
                                <tr key={s.id}>
                                  <td className="py-2 px-3 font-mono text-[#526658]">{s.salesDate}</td>
                                  <td className="py-2 px-3 font-medium text-[#111C14]">{s.productName}</td>
                                  <td className="py-2 px-3 capitalize text-[#526658]">
                                    {String(s.recordType || '').replace('_', ' ')}
                                  </td>
                                  <td className="py-2 px-3 text-right font-mono">{s.unitsSold}</td>
                                  <td className="py-2 px-3 text-right font-mono">{s.purchasersCount}</td>
                                  <td className="py-2 px-3 text-right font-mono font-semibold text-[#111C14]">
                                    INR {Number(s.totalRevenue || 0).toLocaleString('en-IN')}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Feedbacks Breakdown */}
                  {(memberDetailTab === 'all' || memberDetailTab === 'feedback') && (
                    <div className="space-y-2">
                      <div className="font-semibold text-[#111C14]">
                        Customer Feedbacks Collected ({selectedMemberProfile.memberFeedback.length})
                      </div>
                      {selectedMemberProfile.memberFeedback.length === 0 ? (
                        <div className="p-3 rounded-lg border border-[#E2EAE3] text-[#6B7F71]">
                          No customer feedback entries logged by {selectedMemberProfile.member.memberName}.
                        </div>
                      ) : (
                        <div className="border border-[#E2EAE3] rounded-lg divide-y divide-[#E2EAE3]">
                          {selectedMemberProfile.memberFeedback.map((f: any) => (
                            <div key={f.id} className="p-3 space-y-1">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="font-medium text-[#111C14]">
                                  <span className="font-mono text-[#166534]">{f.feedbackCode}</span> · {f.product} ·{' '}
                                  {f.category}
                                </span>
                                <span className="text-[11px] font-medium text-[#526658]">
                                  {f.sentiment} · {f.severity} · {f.resolutionStatus}
                                </span>
                              </div>
                              <div className="text-[#111C14]">"{f.feedbackText}"</div>
                              <div className="text-[11px] text-[#6B7F71]">
                                Customer: {f.customerName || 'Anonymous'} · Date: {f.feedbackDate}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Coupons & App Recharges Breakdown */}
                  {(memberDetailTab === 'all' || memberDetailTab === 'coupons') && (
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <div className="font-semibold text-[#111C14]">
                          Farm Visit Coupons ({selectedMemberProfile.memberCoupons.length} ·{' '}
                          {selectedMemberProfile.totalCouponsGiven} coupons)
                        </div>
                        {selectedMemberProfile.memberCoupons.length === 0 ? (
                          <div className="p-3 rounded-lg border border-[#E2EAE3] text-[#6B7F71]">
                            No farm visit coupons issued.
                          </div>
                        ) : (
                          <div className="border border-[#E2EAE3] rounded-lg divide-y divide-[#E2EAE3]">
                            {selectedMemberProfile.memberCoupons.map((c: any) => (
                              <div key={c.id} className="p-3 space-y-1">
                                <div className="flex items-center justify-between">
                                  <span className="font-medium text-[#111C14]">
                                    {c.customerName || 'Customer'} ({c.mobileMasked})
                                  </span>
                                  <span className="font-mono font-semibold text-[#166534]">
                                    {c.couponsCount} coupon(s)
                                  </span>
                                </div>
                                <div className="text-[11px] text-[#526658] font-mono">
                                  Visit: {c.preferredVisitDate} · Issued: {c.issuedDate}
                                </div>
                                {c.notes && <div className="text-[11px] text-[#526658]">{c.notes}</div>}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="space-y-2">
                        <div className="font-semibold text-[#111C14]">
                          App Installs &amp; Recharges ({selectedMemberProfile.memberRecharges.length})
                        </div>
                        {selectedMemberProfile.memberRecharges.length === 0 ? (
                          <div className="p-3 rounded-lg border border-[#E2EAE3] text-[#6B7F71]">
                            No app installs or recharges logged.
                          </div>
                        ) : (
                          <div className="border border-[#E2EAE3] rounded-lg divide-y divide-[#E2EAE3]">
                            {selectedMemberProfile.memberRecharges.map((r: any) => (
                              <div key={r.id} className="p-3 space-y-1">
                                <div className="flex items-center justify-between">
                                  <span className="font-medium text-[#111C14]">
                                    {r.customerName || 'App User'} {r.planType ? `· ${r.planType}` : ''}
                                  </span>
                                  <span className="font-mono font-semibold text-[#166534]">
                                    INR {Number(r.rechargeAmount || 0).toLocaleString('en-IN')}
                                  </span>
                                </div>
                                <div className="text-[11px] text-[#526658]">
                                  {r.appInstalled ? 'App Installed' : 'Existing User'} ·{' '}
                                  {r.recharged ? 'Recharged' : 'Install Only'} ·{' '}
                                  <span className="font-mono">{r.rechargeDate}</span>
                                </div>
                                {r.notes && <div className="text-[11px] text-[#526658]">{r.notes}</div>}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Media, Trials, Leads & Competitor Observations */}
                  {(memberDetailTab === 'all' || memberDetailTab === 'media') && (
                    <div className="space-y-4">
                      <div className="space-y-2">
                        <div className="font-semibold text-[#111C14]">
                          Photos &amp; Videos Uploaded ({selectedMemberProfile.memberMedia.length})
                        </div>
                        {selectedMemberProfile.memberMedia.length === 0 ? (
                          <div className="p-3 rounded-lg border border-[#E2EAE3] text-[#6B7F71]">
                            No photos or videos uploaded by {selectedMemberProfile.member.memberName}.
                          </div>
                        ) : (
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                            {selectedMemberProfile.memberMedia.map((m: any) => (
                              <div key={m.id} className="border border-[#E2EAE3] rounded-lg overflow-hidden">
                                {m.mediaType === 'video' ? (
                                  <video src={m.fileUrl} controls className="w-full h-32 object-cover bg-[#F3F7F4]" />
                                ) : (
                                  <img
                                    src={m.fileUrl}
                                    alt={m.fileName}
                                    referrerPolicy="no-referrer"
                                    className="w-full h-32 object-cover bg-[#F3F7F4]"
                                  />
                                )}
                                <div className="p-2 text-[11px] flex items-center justify-between gap-2">
                                  <span className="font-medium text-[#111C14] truncate">{m.category}</span>
                                  <span className="text-[#6B7F71] shrink-0">{m.eventDay || 'Event'}</span>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      {(selectedMemberProfile.memberTrials.length > 0 ||
                        selectedMemberProfile.memberLeads.length > 0 ||
                        selectedMemberProfile.memberCompetitors.length > 0) && (
                        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
                          {selectedMemberProfile.memberTrials.length > 0 && (
                            <div className="border border-[#E2EAE3] rounded-lg p-3 space-y-2">
                              <div className="font-semibold text-[#111C14]">
                                Product Trials ({selectedMemberProfile.memberTrials.length})
                              </div>
                              {selectedMemberProfile.memberTrials.map((t: any) => (
                                <div key={t.id} className="text-[11px] flex justify-between border-t border-[#F1F5F2] pt-1.5">
                                  <span className="text-[#111C14]">{t.productName}</span>
                                  <span className="font-mono text-[#526658]">
                                    {t.convertedCount}/{t.trialsCount}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}

                          {selectedMemberProfile.memberLeads.length > 0 && (
                            <div className="border border-[#E2EAE3] rounded-lg p-3 space-y-2">
                              <div className="font-semibold text-[#111C14]">
                                Leads Captured ({selectedMemberProfile.memberLeads.length})
                              </div>
                              {selectedMemberProfile.memberLeads.map((l: any) => (
                                <div key={l.id} className="text-[11px] border-t border-[#F1F5F2] pt-1.5">
                                  <div className="font-medium text-[#111C14]">{l.leadName}</div>
                                  <div className="text-[#6B7F71]">
                                    {l.leadType} · {l.status}
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}

                          {selectedMemberProfile.memberCompetitors.length > 0 && (
                            <div className="border border-[#E2EAE3] rounded-lg p-3 space-y-2">
                              <div className="font-semibold text-[#111C14]">
                                Competitor Observations ({selectedMemberProfile.memberCompetitors.length})
                              </div>
                              {selectedMemberProfile.memberCompetitors.map((c: any) => (
                                <div key={c.id} className="text-[11px] border-t border-[#F1F5F2] pt-1.5">
                                  <div className="font-medium text-[#111C14]">
                                    {c.competitorBrand} · {c.competitorProduct}
                                  </div>
                                  <div className="font-mono text-[#526658]">INR {c.competitorPrice}</div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Event Travel Tracking (Start to Event + Event Ledger) */}
          <TravelEventLauncherPanel
            currentUser={currentUser}
            events={[event]}
            trips={travelTrips}
            compactSingleEvent={event}
            title="Travel to This Event · GPS & Google Maps"
          />

          <TravelAllowanceLedger
            trips={travelTrips}
            title="Event Travel Allowances (INR 4 / km)"
            emptyText="No team travel trips logged for this event yet."
          />

          {/* Quiet Event Brief */}
          <div className="bg-white border border-[#E2EAE3] rounded-xl p-5 grid grid-cols-1 lg:grid-cols-2 gap-6 text-xs">
            <div className="space-y-2">
              <h3 className="text-sm font-semibold text-[#111C14]">Objectives &amp; Execution Notes</h3>
              <p className="text-[#111C14] leading-relaxed">{event.objectives || 'No objectives recorded.'}</p>
              <p className="text-[#526658] leading-relaxed">{event.description || 'No execution notes provided.'}</p>
              <div className="pt-2 text-[#526658]">
                Target Audience: <span className="text-[#111C14]">{event.targetAudience}</span>
                {' · '}
                Budget: <span className="font-mono text-[#111C14]">INR {event.eventBudget}</span>
              </div>
            </div>

            <div className="space-y-2">
              <h3 className="text-sm font-semibold text-[#111C14]">Promoted Products ({products.length})</h3>
              {products.length === 0 ? (
                <p className="text-[#526658]">No products tagged on this event.</p>
              ) : (
                <div className="divide-y divide-[#F1F5F2]">
                  {products.map((p: any) => (
                    <div key={p.id} className="flex justify-between py-1.5">
                      <span className="font-medium text-[#111C14]">{p.productName}</span>
                      <span className="font-mono tabular-nums text-[#526658]">
                        {p.samplesDistributed} / {p.samplesAllocated} samples
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Tab 2: Feedback Taking */}
      {tab === 'feedback' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[#111C14]">Customer Feedback ({feedback.length})</h3>
            <button
              type="button"
              onClick={() => setShowFbForm((s) => !s)}
              className="flex items-center gap-1.5 px-3.5 py-2 bg-[#166534] text-white rounded-lg text-xs font-medium hover:bg-[#14532D] cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              {showFbForm ? 'Close Form' : 'Record Feedback'}
            </button>
          </div>

          {(showFbForm || feedback.length === 0) && (
            <form onSubmit={handleSaveInlineFeedback} className="bg-white border border-[#E2EAE3] rounded-xl p-5 space-y-4 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[#111C14]">New Customer Feedback</span>
                <button
                  type="button"
                  onClick={handleClassifyFb}
                  disabled={classifyingFb || !fbForm.feedbackText.trim()}
                  className="flex items-center gap-1.5 px-3 py-1.5 border border-[#166534] text-[#166534] rounded-lg font-medium hover:bg-[#F0F7F2] disabled:opacity-50 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  {classifyingFb ? 'Classifying...' : 'Auto-Classify'}
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                <select
                  value={fbForm.product}
                  onChange={(e) => setFbForm({ ...fbForm, product: e.target.value })}
                  className="px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white"
                >
                  {SIDS_PRODUCTS.map((p) => (
                    <option key={p.name} value={p.name}>{p.name}</option>
                  ))}
                </select>
                <select
                  value={fbForm.category}
                  onChange={(e) => setFbForm({ ...fbForm, category: e.target.value })}
                  className="px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white"
                >
                  {FEEDBACK_CATEGORIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
                <select
                  value={fbForm.sentiment}
                  onChange={(e) => setFbForm({ ...fbForm, sentiment: e.target.value as any })}
                  className="px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white"
                >
                  <option value="Positive">Positive</option>
                  <option value="Neutral">Neutral</option>
                  <option value="Negative">Negative</option>
                </select>
                <select
                  value={fbForm.severity}
                  onChange={(e) => setFbForm({ ...fbForm, severity: e.target.value as any })}
                  className="px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white"
                >
                  <option value="Low">Low</option>
                  <option value="Medium">Medium</option>
                  <option value="High">High</option>
                  <option value="Critical">Critical</option>
                </select>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <input
                  value={fbForm.customerName}
                  onChange={(e) => setFbForm({ ...fbForm, customerName: e.target.value })}
                  placeholder="Customer Name (optional)"
                  className="px-3 py-2 border border-[#E2EAE3] rounded-lg"
                />
                <input
                  required
                  value={fbForm.feedbackText}
                  onChange={(e) => setFbForm({ ...fbForm, feedbackText: e.target.value })}
                  placeholder="Customer feedback, complaint, or suggestion..."
                  className="md:col-span-2 px-3 py-2 border border-[#E2EAE3] rounded-lg"
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-4">
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={fbForm.followUpRequired}
                      onChange={(e) => setFbForm({ ...fbForm, followUpRequired: e.target.checked })}
                      className="accent-[#166534]"
                    />
                    Follow-up required
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={fbForm.contactConsent}
                      onChange={(e) => setFbForm({ ...fbForm, contactConsent: e.target.checked })}
                      className="accent-[#166534]"
                    />
                    Contact consent given
                  </label>
                  {fbForm.contactConsent && (
                    <input
                      value={fbForm.customerContact}
                      onChange={(e) => setFbForm({ ...fbForm, customerContact: e.target.value })}
                      placeholder="Phone / Email (private)"
                      className="px-3 py-1.5 border border-[#E2EAE3] rounded-lg"
                    />
                  )}
                </div>
                <button
                  type="submit"
                  disabled={savingFb || !fbForm.feedbackText.trim()}
                  className="px-4 py-2 bg-[#166534] text-white rounded-lg font-medium hover:bg-[#14532D] disabled:opacity-50 cursor-pointer"
                >
                  {savingFb ? 'Saving...' : 'Save Feedback'}
                </button>
              </div>
            </form>
          )}

          {feedback.length > 0 && (
            <div className="bg-white border border-[#E2EAE3] rounded-xl divide-y divide-[#E2EAE3]">
              {feedback.map((f: any) => (
                <div key={f.id} className="p-4 text-xs space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-medium text-[#111C14]">
                      <span className="font-mono text-[#166534]">{f.feedbackCode}</span> · {f.product} · {f.category}
                    </div>
                    <div className="text-[#526658]">
                      {f.sentiment} · {f.severity} · {f.resolutionStatus}
                    </div>
                  </div>
                  <p className="text-[#111C14] leading-relaxed">"{f.feedbackText}"</p>
                  <div className="text-[11px] text-[#6B7F71]">
                    Customer: {f.customerName || 'Anonymous'} · Consent: {f.contactConsent ? 'Yes' : 'No'}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Tab 3: Sales Details */}
      {tab === 'sales' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[#111C14]">Sales &amp; Sampling ({sales.length})</h3>
            <button
              type="button"
              onClick={() => setShowSaleForm((s) => !s)}
              className="flex items-center gap-1.5 px-3.5 py-2 bg-[#166534] text-white rounded-lg text-xs font-medium hover:bg-[#14532D] cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              {showSaleForm ? 'Close Form' : 'Log Sale'}
            </button>
          </div>

          {(showSaleForm || sales.length === 0) && (
            <form onSubmit={handleSaveInlineSale} className="bg-white border border-[#E2EAE3] rounded-xl p-5 space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
                <div className="lg:col-span-2">
                  <label className="block font-medium mb-1">Product</label>
                  <select
                    value={saleForm.productName}
                    onChange={(e) => {
                      const meta = SIDS_PRODUCTS.find((p) => p.name === e.target.value);
                      setSaleForm({
                        ...saleForm,
                        productName: e.target.value,
                        unitPrice: meta?.priceInr ?? saleForm.unitPrice,
                      });
                    }}
                    className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white"
                  >
                    {SIDS_PRODUCTS.map((p) => (
                      <option key={p.name} value={p.name}>{p.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium mb-1">Type</label>
                  <select
                    value={saleForm.recordType}
                    onChange={(e) => setSaleForm({ ...saleForm, recordType: e.target.value as any })}
                    className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white"
                  >
                    <option value="promotional_sale">Promotional Sale</option>
                    <option value="confirmed_order">Confirmed Order</option>
                    <option value="sampling">Free Sampling</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium mb-1">Units</label>
                  <input
                    type="number"
                    min={0}
                    value={saleForm.unitsSold}
                    onChange={(e) => setSaleForm({ ...saleForm, unitsSold: Number(e.target.value) })}
                    className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Price (INR)</label>
                  <input
                    type="number"
                    min={0}
                    value={saleForm.unitPrice}
                    onChange={(e) => setSaleForm({ ...saleForm, unitPrice: Number(e.target.value) })}
                    className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Purchasers</label>
                  <input
                    type="number"
                    min={0}
                    value={saleForm.purchasersCount}
                    onChange={(e) => setSaleForm({ ...saleForm, purchasersCount: Number(e.target.value) })}
                    className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg font-mono"
                  />
                </div>
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={savingSale}
                  className="px-4 py-2 bg-[#166534] text-white rounded-lg font-medium hover:bg-[#14532D] disabled:opacity-50 cursor-pointer"
                >
                  {savingSale ? 'Saving...' : 'Save Sales Entry'}
                </button>
              </div>
            </form>
          )}

          {sales.length > 0 && (
            <div className="bg-white border border-[#E2EAE3] rounded-xl overflow-hidden text-xs">
              <table className="w-full text-left">
                <thead className="bg-[#F8FAF8] border-b border-[#E2EAE3] text-[#526658]">
                  <tr>
                    <th className="py-2.5 px-4">Product</th>
                    <th className="py-2.5 px-4">Type</th>
                    <th className="py-2.5 px-4 text-right">Units</th>
                    <th className="py-2.5 px-4 text-right">Revenue (INR)</th>
                    <th className="py-2.5 px-4 text-right">Purchasers</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2EAE3]">
                  {sales.map((s: any) => (
                    <tr key={s.id}>
                      <td className="py-2.5 px-4 font-medium">{s.productName}</td>
                      <td className="py-2.5 px-4 text-[#526658]">{s.recordType}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">{s.unitsSold}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">{s.totalRevenue}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">{s.purchasersCount}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Farm Visit Coupons & App Installs / Recharges */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 pt-4 border-t border-[#E2EAE3]">
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-[#111C14]">Farm Visit Coupons ({coupons.length})</h3>
                <button
                  type="button"
                  onClick={() => setShowCouponForm((s) => !s)}
                  className="flex items-center gap-1 px-3 py-1.5 border border-[#166534] text-[#166534] rounded-lg text-xs font-medium hover:bg-[#F0F7F2] cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {showCouponForm ? 'Close' : 'Issue Coupon'}
                </button>
              </div>
              {showCouponForm && (
                <form onSubmit={handleSaveInlineCoupon} className="bg-white border border-[#E2EAE3] rounded-xl p-4 space-y-2.5 text-xs">
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      required
                      type="tel"
                      value={couponForm.mobileNumber}
                      onChange={(e) => setCouponForm({ ...couponForm, mobileNumber: e.target.value })}
                      placeholder="Customer Mobile *"
                      className="px-3 py-2 border border-[#E2EAE3] rounded-lg font-mono"
                    />
                    <input
                      required
                      type="number"
                      min={1}
                      value={couponForm.couponsCount}
                      onChange={(e) => setCouponForm({ ...couponForm, couponsCount: Math.max(1, Number(e.target.value)) })}
                      placeholder="Coupons *"
                      className="px-3 py-2 border border-[#E2EAE3] rounded-lg font-mono"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      required
                      type="date"
                      value={couponForm.preferredVisitDate}
                      onChange={(e) => setCouponForm({ ...couponForm, preferredVisitDate: e.target.value })}
                      className="px-3 py-2 border border-[#E2EAE3] rounded-lg font-mono"
                    />
                    <input
                      value={couponForm.customerName}
                      onChange={(e) => setCouponForm({ ...couponForm, customerName: e.target.value })}
                      placeholder="Customer Name (optional)"
                      className="px-3 py-2 border border-[#E2EAE3] rounded-lg"
                    />
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={savingCoupon}
                      className="px-4 py-1.5 bg-[#166534] text-white rounded-lg font-medium cursor-pointer"
                    >
                      {savingCoupon ? 'Saving...' : 'Save Coupon'}
                    </button>
                  </div>
                </form>
              )}
              {coupons.length > 0 && (
                <div className="bg-white border border-[#E2EAE3] rounded-xl overflow-hidden text-xs">
                  <table className="w-full text-left">
                    <thead className="bg-[#F8FAF8] border-b border-[#E2EAE3] text-[#526658]">
                      <tr>
                        <th className="py-2 px-3">Customer</th>
                        <th className="py-2 px-3">Mobile</th>
                        <th className="py-2 px-3 text-right">Coupons</th>
                        <th className="py-2 px-3">Visit Date</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2EAE3]">
                      {coupons.map((c: any) => (
                        <tr key={c.id}>
                          <td className="py-2 px-3 font-medium">{c.customerName || 'Walk-in'}</td>
                          <td className="py-2 px-3 font-mono text-[#526658]">{c.mobileMasked}</td>
                          <td className="py-2 px-3 text-right font-mono font-semibold text-[#166534]">{c.couponsCount}</td>
                          <td className="py-2 px-3 font-mono">{c.preferredVisitDate}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-[#111C14]">App Installs &amp; Recharges ({recharges.length})</h3>
                <button
                  type="button"
                  onClick={() => setShowRechargeForm((s) => !s)}
                  className="flex items-center gap-1 px-3 py-1.5 border border-[#166534] text-[#166534] rounded-lg text-xs font-medium hover:bg-[#F0F7F2] cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {showRechargeForm ? 'Close' : 'Log App Recharge'}
                </button>
              </div>
              {showRechargeForm && (
                <form onSubmit={handleSaveInlineRecharge} className="bg-white border border-[#E2EAE3] rounded-xl p-4 space-y-2.5 text-xs">
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      value={rechargeForm.customerName}
                      onChange={(e) => setRechargeForm({ ...rechargeForm, customerName: e.target.value })}
                      placeholder="Customer Name (optional)"
                      className="px-3 py-2 border border-[#E2EAE3] rounded-lg"
                    />
                    <input
                      type="number"
                      min={0}
                      value={rechargeForm.rechargeAmount}
                      onChange={(e) => setRechargeForm({ ...rechargeForm, rechargeAmount: Number(e.target.value) })}
                      placeholder="Recharge INR"
                      className="px-3 py-2 border border-[#E2EAE3] rounded-lg font-mono"
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-3">
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={rechargeForm.appInstalled}
                          onChange={(e) => setRechargeForm({ ...rechargeForm, appInstalled: e.target.checked })}
                          className="accent-[#166534]"
                        />
                        App Installed
                      </label>
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={rechargeForm.recharged}
                          onChange={(e) => setRechargeForm({ ...rechargeForm, recharged: e.target.checked })}
                          className="accent-[#166534]"
                        />
                        Recharged
                      </label>
                    </div>
                    <button
                      type="submit"
                      disabled={savingRecharge}
                      className="px-4 py-1.5 bg-[#166534] text-white rounded-lg font-medium cursor-pointer"
                    >
                      {savingRecharge ? 'Saving...' : 'Save Recharge'}
                    </button>
                  </div>
                </form>
              )}
              {recharges.length > 0 && (
                <div className="bg-white border border-[#E2EAE3] rounded-xl overflow-hidden text-xs">
                  <table className="w-full text-left">
                    <thead className="bg-[#F8FAF8] border-b border-[#E2EAE3] text-[#526658]">
                      <tr>
                        <th className="py-2 px-3">Customer</th>
                        <th className="py-2 px-3">Status</th>
                        <th className="py-2 px-3 text-right">Amount (INR)</th>
                        <th className="py-2 px-3">Date</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2EAE3]">
                      {recharges.map((r: any) => (
                        <tr key={r.id}>
                          <td className="py-2 px-3 font-medium">{r.customerName || 'App User'}</td>
                          <td className="py-2 px-3 text-[#526658]">
                            {r.appInstalled ? 'Installed' : 'Existing'}
                            {r.recharged ? ' + Recharged' : ''}
                          </td>
                          <td className="py-2 px-3 text-right font-mono font-semibold text-[#166534]">
                            {Number(r.rechargeAmount || 0).toLocaleString('en-IN')}
                          </td>
                          <td className="py-2 px-3 font-mono">{r.rechargeDate}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Tab 4: Media */}
      {tab === 'media' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[#111C14]">Event Media ({media.length})</h3>
            <button
              type="button"
              onClick={() => setShowMediaForm((s) => !s)}
              className="flex items-center gap-1.5 px-3.5 py-2 bg-[#166534] text-white rounded-lg text-xs font-medium hover:bg-[#14532D] cursor-pointer whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              {showMediaForm ? 'Close Form' : 'Upload Media'}
            </button>
          </div>

          {(showMediaForm || media.length === 0) && (
            <form onSubmit={handleUploadTabMedia} className="bg-white border border-[#E2EAE3] rounded-xl p-5 space-y-3 text-xs">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <select
                  value={tabMediaCategory}
                  onChange={(e) => setTabMediaCategory(e.target.value)}
                  className="px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white"
                >
                  {MEDIA_CATEGORIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
                <select
                  value={tabMediaDay}
                  onChange={(e) => setTabMediaDay(e.target.value)}
                  className="px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white"
                >
                  <option value="">All Days</option>
                  {WEEKEND_DAYS.map((d) => (
                    <option key={d} value={d}>{d}</option>
                  ))}
                </select>
                <input
                  type="file"
                  multiple
                  accept="image/*,video/*"
                  capture="environment"
                  onChange={(e) => setTabMediaFiles(Array.from(e.target.files || []))}
                  className="text-xs file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border file:border-[#E2EAE3] file:bg-[#F8FAF8]"
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={uploadingTabMedia || tabMediaFiles.length === 0}
                  className="px-4 py-2 bg-[#166534] text-white rounded-lg font-medium hover:bg-[#14532D] disabled:opacity-50 cursor-pointer"
                >
                  {uploadingTabMedia ? 'Uploading...' : 'Upload'}
                </button>
              </div>
            </form>
          )}

          {media.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {media.map((m: any) => (
                <div key={m.id} className="bg-white border border-[#E2EAE3] rounded-xl overflow-hidden">
                  {m.mediaType === 'video' ? (
                    <video src={m.fileUrl} controls className="w-full h-48 object-cover bg-[#F3F7F4]" />
                  ) : (
                    <img
                      src={m.fileUrl}
                      alt={m.fileName}
                      referrerPolicy="no-referrer"
                      className="w-full h-48 object-cover bg-[#F3F7F4]"
                    />
                  )}
                  <div className="p-4 text-xs space-y-1">
                    <div className="flex justify-between items-center">
                      <span className="font-medium text-[#111C14]">{m.category}</span>
                      {m.eventDay && <span className="font-mono text-[11px] text-[#166534]">{m.eventDay}</span>}
                    </div>
                    <div className="text-[11px] text-[#526658]">By {m.uploadedByName}</div>
                    {m.aiAnalysis?.summary && (
                      <p className="text-[11px] text-[#166534] pt-1">{m.aiAnalysis.summary}</p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Tab 5: Competitors Details */}
      {tab === 'competitors' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[#111C14]">Competitor Observations ({competitors.length})</h3>
            <button
              type="button"
              onClick={() => setShowCompForm((s) => !s)}
              className="flex items-center gap-1.5 px-3.5 py-2 bg-[#166534] text-white rounded-lg text-xs font-medium hover:bg-[#14532D] cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              {showCompForm ? 'Close Form' : 'Log Competitor'}
            </button>
          </div>

          {(showCompForm || competitors.length === 0) && (
            <form onSubmit={handleSaveInlineCompetitor} className="bg-white border border-[#E2EAE3] rounded-xl p-5 space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                <input
                  required
                  value={compForm.competitorBrand}
                  onChange={(e) => setCompForm({ ...compForm, competitorBrand: e.target.value })}
                  placeholder="Competitor Brand *"
                  className="px-3 py-2 border border-[#E2EAE3] rounded-lg"
                />
                <input
                  required
                  value={compForm.competitorProduct}
                  onChange={(e) => setCompForm({ ...compForm, competitorProduct: e.target.value })}
                  placeholder="Product Name *"
                  className="px-3 py-2 border border-[#E2EAE3] rounded-lg"
                />
                <input
                  type="number"
                  min={0}
                  value={compForm.competitorPrice}
                  onChange={(e) => setCompForm({ ...compForm, competitorPrice: Number(e.target.value) })}
                  placeholder="Price (INR)"
                  className="px-3 py-2 border border-[#E2EAE3] rounded-lg font-mono"
                />
                <input
                  value={compForm.packagingSize}
                  onChange={(e) => setCompForm({ ...compForm, packagingSize: e.target.value })}
                  placeholder="Pack Size"
                  className="px-3 py-2 border border-[#E2EAE3] rounded-lg"
                />
                <select
                  value={compForm.shelfVisibility}
                  onChange={(e) => setCompForm({ ...compForm, shelfVisibility: e.target.value })}
                  className="px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white"
                >
                  <option value="High">High Visibility</option>
                  <option value="Medium">Medium Visibility</option>
                  <option value="Low">Low Visibility</option>
                  <option value="Not Applicable">Doorstep / Society</option>
                </select>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <input
                  value={compForm.promotionalOffers}
                  onChange={(e) => setCompForm({ ...compForm, promotionalOffers: e.target.value })}
                  placeholder="Promotional offers observed..."
                  className="px-3 py-2 border border-[#E2EAE3] rounded-lg"
                />
                <input
                  value={compForm.consumerOpinion}
                  onChange={(e) => setCompForm({ ...compForm, consumerOpinion: e.target.value })}
                  placeholder="Reported consumer opinion..."
                  className="px-3 py-2 border border-[#E2EAE3] rounded-lg"
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={savingComp || !compForm.competitorBrand.trim() || !compForm.competitorProduct.trim()}
                  className="px-4 py-2 bg-[#166534] text-white rounded-lg font-medium hover:bg-[#14532D] disabled:opacity-50 cursor-pointer"
                >
                  {savingComp ? 'Saving...' : 'Save Competitor Detail'}
                </button>
              </div>
            </form>
          )}

          {competitors.length > 0 && (
            <div className="bg-white border border-[#E2EAE3] rounded-xl divide-y divide-[#E2EAE3]">
              {competitors.map((c: any) => (
                <div key={c.id} className="p-4 text-xs space-y-1">
                  <div className="font-semibold text-[#111C14]">
                    {c.competitorBrand} — {c.competitorProduct} ({c.packagingSize}) · INR {c.competitorPrice}
                  </div>
                  <div className="text-[#526658]">
                    Promos: {c.promotionalOffers || 'None'} · Shelf Visibility: {c.shelfVisibility}
                  </div>
                  {c.consumerOpinion && <div className="text-[#111C14]">Consumer Opinion: {c.consumerOpinion}</div>}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Tab 6: AI Reports & Leadership Email */}
      {tab === 'report' && (
        <div className="space-y-4">
          {!latestReport ? (
            <div className="bg-white border border-[#E2EAE3] rounded-xl p-8 text-center space-y-3">
              <p className="text-sm font-medium text-[#111C14]">No AI Intelligence Report generated yet</p>
              <button
                onClick={handleGenerateReportOnly}
                disabled={runningReport}
                className="px-4 py-2 bg-[#166534] text-white rounded-lg text-xs font-medium cursor-pointer"
              >
                Generate Report Now
              </button>
            </div>
          ) : (
            <div className="bg-white border border-[#E2EAE3] rounded-xl p-6 space-y-5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2EAE3] pb-4">
                <div>
                  <div className="text-[#526658]">
                    Report v{latestReport.reportVersion} · Status: <span className="font-semibold text-[#111C14]">{latestReport.status}</span>
                  </div>
                  <h3 className="text-base font-semibold text-[#111C14] mt-1">{latestReport.title}</h3>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() =>
                      downloadReportPdf(
                        {
                          event,
                          sales,
                          feedback,
                          competitors,
                          trials,
                          leadsCount: leads.length,
                          reportData: latestReport.reportData,
                          reportVersion: latestReport.reportVersion,
                        },
                        `${event.eventCode}_Report_v${latestReport.reportVersion}.pdf`
                      )
                    }
                    className="flex items-center gap-1.5 px-3 py-2 border border-[#E2EAE3] rounded-lg font-medium hover:bg-[#F3F7F4] cursor-pointer"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    Download PDF
                  </button>
                  <button
                    onClick={() => setConfirmSendReportId(latestReport.id)}
                    className="flex items-center gap-1.5 px-3.5 py-2 bg-[#166534] text-white rounded-lg font-medium hover:bg-[#14532D] cursor-pointer"
                  >
                    <Mail className="w-3.5 h-3.5" />
                    Send Leadership Email
                  </button>
                </div>
              </div>

              <div>
                <h4 className="font-semibold text-[#111C14] mb-1">Executive Summary</h4>
                <p className="text-[#111C14] leading-relaxed">{latestReport.reportData?.summary}</p>
              </div>

              {latestReport.reportData?.missingDataFlags?.length > 0 && (
                <div className="p-3 bg-[#FFFBEB] border border-[#FDE68A] rounded-lg text-[#92400E]">
                  <div className="font-semibold mb-1">Missing Data Flags</div>
                  <ul className="list-disc pl-4 space-y-0.5">
                    {latestReport.reportData.missingDataFlags.map((flag: string, i: number) => (
                      <li key={i}>{flag}</li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-2 border-t border-[#E2EAE3]">
                <div className="space-y-2">
                  <div className="font-semibold text-[#111C14]">Business Opportunities</div>
                  <ul className="list-disc pl-4 space-y-1 text-[#526658]">
                    {(latestReport.reportData?.marketingIntelligence?.businessOpportunities || []).map((x: string, i: number) => (
                      <li key={i}>{x}</li>
                    ))}
                  </ul>
                </div>
                <div className="space-y-2">
                  <div className="font-semibold text-[#111C14]">Recommended Management Actions</div>
                  <ul className="list-disc pl-4 space-y-1 text-[#526658]">
                    {(latestReport.reportData?.marketingIntelligence?.recommendedActions || []).map((x: string, i: number) => (
                      <li key={i}>{x}</li>
                    ))}
                  </ul>
                </div>
              </div>

              {emails.length > 0 && (
                <div className="pt-2 border-t border-[#E2EAE3]">
                  <h4 className="font-semibold text-[#111C14] mb-2">Email Delivery Audit Trail</h4>
                  <div className="space-y-1.5">
                    {emails.map((em: any) => (
                      <div key={em.id} className="flex flex-wrap justify-between py-1.5 border-b border-[#E2EAE3]">
                        <span>
                          {em.deliveryStatus} via {em.provider} → {(em.recipients || []).join(', ')}
                        </span>
                        <span className="text-[#6B7F71] font-mono">{new Date(em.sentAt).toLocaleString()}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Email Send Confirmation Modal */}
      {confirmSendReportId && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-50">
          <div className="bg-white border border-[#E2EAE3] rounded-xl max-w-md w-full p-6 space-y-4 text-xs">
            <h3 className="text-base font-semibold text-[#111C14]">Confirm Leadership Email Dispatch</h3>
            <p className="text-[#526658] leading-relaxed">
              This will generate and attach the formatted PDF intelligence report for <strong>{event.name}</strong> and send it to all configured Leadership Team recipients.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => setConfirmSendReportId(null)}
                className="px-4 py-2 border border-[#E2EAE3] rounded-lg font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={() => handleSendEmailConfirmed(confirmSendReportId)}
                className="px-4 py-2 bg-[#166534] text-white rounded-lg font-medium hover:bg-[#14532D] cursor-pointer"
              >
                Send Email &amp; PDF Now
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
