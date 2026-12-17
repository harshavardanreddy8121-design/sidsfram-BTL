import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Calendar,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock,
  Cloud,
  Copy,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  IndianRupee,
  Loader2,
  LocateFixed,
  Mail,
  MapPin,
  MessageSquare,
  Navigation,
  Phone,
  Plus,
  Receipt,
  Search,
  ShoppingBag,
  Smartphone,
  Sparkles,
  Ticket,
  Trash2,
  Truck,
  Upload,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { apiFetch, downloadReportPdf } from '../lib/api';
import { exportRowsToExcel } from '../lib/exportUtils';
import { exportReportToGoogleSheetsWithCharts, GoogleSheetExportResult } from '../lib/googleSheetsExport';
import { ensureGmailAccessToken } from '../lib/firebase';
import { uploadMediaFilesWithAutoDrive } from '../lib/mediaUpload';
import {
  addEventTeamMemberFs,
  analyzeMediaItemFs,
  analyzePendingMediaBatchFs,
  createAppRechargeFs,
  createCompetitorFs,
  createEventFs,
  createFarmVisitCouponFs,
  createFeedbackFs,
  createLeadFs,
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
  syncEventDataToDriveFs,
  updateEventStatusOrDetailsFs,
} from '../lib/firestoreStore';
import { getTodayIsoLocal } from '../lib/weekUtils';
import {
  captureAttendanceGeoTag,
  formatGeoDisplayAddress,
  formatMapsPinUrl,
  formatShortCoords,
} from '../lib/geoTag';
import { SIDS_FARM_PRODUCTS } from '../data/sidsFarmCatalog';
import { BtlEvent, DbUser, EventAttendanceItem, NavPage, UserRole } from '../types';
import { DriveMediaImg } from './DriveMediaImg';
import { TravelAllowanceLedger, TravelEventLauncherPanel } from './TravelRideTracker';
import { VoiceMicButton, VoiceTextField } from './VoiceInputTools';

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

function getDefaultEventDateIso(): string {
  return formatLocalIsoDate(new Date());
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
      <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-3.5 sm:p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2 flex-1 min-w-0">
          <div className="flex items-center gap-1.5 w-full sm:flex-1 sm:min-w-[260px] sm:max-w-md">
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 text-[#617869] dark:text-[#7C9887] absolute left-3 top-3 sm:top-2.5 pointer-events-none" />
              <input
                type="text"
                data-has-voice="true"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by location, date, marketing executive, or event..."
                aria-label="Search events by location, date, or marketing executive"
                className="w-full min-h-[40px] pl-9 pr-8 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl text-xs bg-[#FAFDFB] dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] placeholder:text-[#617869] dark:placeholder:text-[#7C9887] focus:bg-white dark:focus:bg-[#15261D] focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  aria-label="Clear search"
                  className="absolute right-2 top-1.5 min-h-[28px] min-w-[28px] flex items-center justify-center text-[#617869] dark:text-[#7C9887] hover:text-[#0C1C12] dark:hover:text-[#ECFDF4] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <VoiceMicButton
              value={search}
              onValueChange={setSearch}
              mode="search"
              ariaLabel="Voice search events"
            />
          </div>

          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
            <div className="col-span-2 sm:col-span-1 flex items-center gap-1">
              <input
                type="date"
                value={dateFilter}
                onChange={(e) => setDateFilter(e.target.value)}
                aria-label="Filter by event date"
                className="w-full sm:w-auto min-h-[40px] px-2.5 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl text-xs bg-white dark:bg-[#122219] font-mono tabular-nums text-[#0C1C12] dark:text-[#ECFDF4] focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
              />
              {dateFilter && (
                <button
                  type="button"
                  onClick={() => setDateFilter('')}
                  aria-label="Clear date filter"
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl text-[#617869] dark:text-[#7C9887] hover:text-[#0C1C12] dark:hover:text-[#ECFDF4] hover:bg-[#FAFDFB] dark:hover:bg-[#15261D] cursor-pointer shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              aria-label="Filter by category"
              className="min-h-[40px] px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl text-xs bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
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
              className="min-h-[40px] px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl text-xs bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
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
                className="col-span-2 sm:col-span-1 min-h-[40px] px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl text-xs font-medium text-[#425B4B] dark:text-[#A6C0B0] hover:text-[#0C1C12] dark:hover:text-[#ECFDF4] hover:bg-[#FAFDFB] dark:hover:bg-[#15261D] cursor-pointer whitespace-nowrap shrink-0"
              >
                Reset
              </button>
            )}
          </div>
        </div>

        {canManageEvents && (
          <button
            onClick={() => onNavigate('create-event')}
            className="flex items-center justify-center gap-2 min-h-[42px] px-4 py-2 bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:hover:bg-[#059669] text-white dark:text-[#04120B] rounded-xl text-xs font-semibold transition-colors cursor-pointer shrink-0 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Schedule Event
          </button>
        )}
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-[#FEF2F2] dark:bg-[#2A1215] border border-[#FECACA] dark:border-[#7F1D1D] text-xs text-[#991B1B] dark:text-[#FCA5A5]">{error}</div>
      )}

      <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-xs text-[#425B4B] dark:text-[#A6C0B0]">Loading events...</div>
        ) : events.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <p className="font-display text-sm font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">No events match your criteria</p>
            <div className="flex items-center justify-center gap-2">
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="px-4 py-2 border border-[#D7E2D8] dark:border-[#223A2C] text-[#0C1C12] dark:text-[#ECFDF4] rounded-xl text-xs font-medium hover:bg-[#FAFDFB] dark:hover:bg-[#15261D] cursor-pointer"
                >
                  Clear Filters
                </button>
              )}
              {canManageEvents && (
                <button
                  onClick={() => onNavigate('create-event')}
                  className="px-4 py-2 bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:hover:bg-[#059669] text-white dark:text-[#04120B] rounded-xl text-xs font-semibold cursor-pointer"
                >
                  Schedule Event
                </button>
              )}
            </div>
          </div>
        ) : (
          <>
            {/* Mobile Card List */}
            <div className="md:hidden divide-y divide-[#D7E2D8] dark:divide-[#1F3528] text-xs">
              {paginated.map((ev) => (
                <div
                  key={ev.id}
                  onClick={() => onNavigate('event-details', ev.id)}
                  className="p-4 space-y-2.5 active:bg-[#FAFDFB] dark:active:bg-[#15261D] cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="font-mono text-[#0D6E47] dark:text-[#34D399] font-semibold truncate">
                      {ev.eventCode}
                      {(ev.fmNumber || ev.smNumber) ? ` · FM ${ev.fmNumber || ev.smNumber}` : ''}
                    </div>
                    <span
                      className={`font-semibold shrink-0 ${
                        ev.status === 'COMPLETED'
                          ? 'text-[#0D6E47] dark:text-[#34D399]'
                          : ev.status === 'IN_PROGRESS'
                            ? 'text-[#B45309] dark:text-[#FBBF24]'
                            : 'text-[#425B4B] dark:text-[#A6C0B0]'
                      }`}
                    >
                      {ev.status}
                    </span>
                  </div>

                  <div>
                    <div className="font-display text-sm font-semibold text-[#0C1C12] dark:text-[#ECFDF4] leading-snug">{ev.name}</div>
                    <div className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0] mt-0.5">
                      {ev.location} · Exec: {ev.pocName || ev.teamLeaderName}
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 pt-1 text-[11px]">
                    <div>
                      <div className="text-[#617869] dark:text-[#7C9887]">Dates</div>
                      <div className="font-mono tabular-nums text-[#0C1C12] dark:text-[#ECFDF4]">
                        {ev.eventDate}
                      </div>
                    </div>
                    <div>
                      <div className="text-[#617869] dark:text-[#7C9887]">Footfall</div>
                      <div className="font-mono tabular-nums font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                        {ev.actualFootfall}
                      </div>
                    </div>
                    <div>
                      <div className="text-[#617869] dark:text-[#7C9887]">Samples</div>
                      <div className="font-mono tabular-nums font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                        {ev.samplesDistributed}
                      </div>
                    </div>
                  </div>

                  <div
                    className="flex items-center gap-2 pt-2 border-t border-[#E6EEE7] dark:border-[#1B2F24]"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={() => onNavigate('event-details', ev.id)}
                      className="flex-1 min-h-[40px] px-3 py-2 bg-[#F0F7F2] dark:bg-[#13291E] text-[#0D6E47] dark:text-[#34D399] rounded-xl font-semibold text-center cursor-pointer"
                    >
                      Open Event
                    </button>
                    {canManageEvents && (
                      <button
                        type="button"
                        onClick={(e) => handleDelete(e, ev.id)}
                        title="Delete event"
                        aria-label={`Delete ${ev.name}`}
                        className="min-h-[40px] min-w-[44px] flex items-center justify-center border border-[#FECACA] dark:border-[#7F1D1D] text-[#991B1B] dark:text-[#FCA5A5] rounded-xl cursor-pointer"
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
                <thead className="bg-[#FAFDFB] dark:bg-[#122219] text-[#425B4B] dark:text-[#A6C0B0] border-b border-[#D7E2D8] dark:border-[#1F3528]">
                  <tr>
                    <th className="py-3 px-4 font-medium">Event / FM #</th>
                    <th className="py-3 px-4 font-medium">Event &amp; Location</th>
                    <th className="py-3 px-4 font-medium">Marketing Executive</th>
                    <th className="py-3 px-4 font-medium">Weekend (Fri–Sun)</th>
                    <th className="py-3 px-4 font-medium text-right">Footfall</th>
                    <th className="py-3 px-4 font-medium text-right">Samples</th>
                    {canManageEvents && <th className="py-3 px-4 font-medium text-right">Spend / Budget</th>}
                    <th className="py-3 px-4 font-medium">Status</th>
                    <th className="py-3 px-4 font-medium">Report</th>
                    <th className="py-3 px-4 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#D7E2D8] dark:divide-[#1F3528]">
                  {paginated.map((ev) => (
                    <tr
                      key={ev.id}
                      onClick={() => onNavigate('event-details', ev.id)}
                      className="hover:bg-[#FAFDFB] dark:hover:bg-[#15261D] cursor-pointer transition-colors"
                    >
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-mono text-[#0D6E47] dark:text-[#34D399] font-medium">{ev.eventCode}</div>
                        {(ev.fmNumber || ev.smNumber) && (
                          <div className="font-mono text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">FM {ev.fmNumber || ev.smNumber}</div>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-[#0C1C12] dark:text-[#ECFDF4]">{ev.name}</div>
                        <div className="text-[11px] text-[#617869] dark:text-[#7C9887]">{ev.location}</div>
                      </td>
                      <td className="py-3 px-4 text-[#425B4B] dark:text-[#A6C0B0] whitespace-nowrap">{ev.pocName || ev.teamLeaderName}</td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-mono tabular-nums text-[#0C1C12] dark:text-[#ECFDF4]">
                          {ev.eventDate}
                          {ev.endDate ? ` – ${ev.endDate}` : ''}
                        </div>
                        <div className="text-[11px] text-[#617869] dark:text-[#7C9887]">
                          {ev.startTime}–{ev.endTime}
                          {ev.planningDay ? ` · Planned ${ev.planningDay}` : ''}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-right text-[#0C1C12] dark:text-[#ECFDF4]">{ev.actualFootfall}</td>
                      <td className="py-3 px-4 font-mono tabular-nums text-right text-[#0C1C12] dark:text-[#ECFDF4]">{ev.samplesDistributed}</td>
                      {canManageEvents && (
                        <td className="py-3 px-4 font-mono tabular-nums text-right whitespace-nowrap">
                          <div className="text-[#0C1C12] dark:text-[#ECFDF4] font-semibold">
                            INR {Number(ev.eventExpenses || 0).toLocaleString('en-IN')}
                          </div>
                          {Number(ev.eventBudget || 0) > 0 && (
                            <div className="text-[10px] text-[#617869] dark:text-[#7C9887]">
                              of INR {Number(ev.eventBudget).toLocaleString('en-IN')}
                            </div>
                          )}
                        </td>
                      )}
                      <td className="py-3 px-4 font-medium">
                        <span
                          className={
                            ev.status === 'COMPLETED'
                              ? 'text-[#0D6E47] dark:text-[#34D399]'
                              : ev.status === 'IN_PROGRESS'
                                ? 'text-[#B45309] dark:text-[#FBBF24]'
                                : 'text-[#425B4B] dark:text-[#A6C0B0]'
                          }
                        >
                          {ev.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-[#425B4B] dark:text-[#A6C0B0]">{ev.reportStatus}</td>
                      <td className="py-3 px-4 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                        <button
                          onClick={() => onNavigate('event-details', ev.id)}
                          className="text-xs font-medium text-[#0D6E47] dark:text-[#34D399] hover:underline mr-3 cursor-pointer"
                        >
                          Open
                        </button>
                        {canManageEvents && (
                          <button
                            onClick={(e) => handleDelete(e, ev.id)}
                            title="Delete event"
                            className="text-[#991B1B] dark:text-[#FCA5A5] hover:opacity-75 cursor-pointer align-middle"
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
            <div className="px-4 py-3 border-t border-[#D7E2D8] dark:border-[#1F3528] flex flex-wrap items-center justify-between gap-2 text-xs text-[#425B4B] dark:text-[#A6C0B0]">
              <span>
                Showing {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, events.length)} of {events.length}
              </span>
              <div className="flex items-center gap-2">
                <button
                  disabled={page <= 1}
                  onClick={() => setPage((p) => p - 1)}
                  className="min-h-[38px] px-3.5 py-1.5 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl text-[#0C1C12] dark:text-[#ECFDF4] hover:bg-[#FAFDFB] dark:hover:bg-[#15261D] disabled:opacity-40 cursor-pointer"
                >
                  Previous
                </button>
                <span className="font-mono tabular-nums">
                  {page} / {totalPages}
                </span>
                <button
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => p + 1)}
                  className="min-h-[38px] px-3.5 py-1.5 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl text-[#0C1C12] dark:text-[#ECFDF4] hover:bg-[#FAFDFB] dark:hover:bg-[#15261D] disabled:opacity-40 cursor-pointer"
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
  const defaultEventDate = useMemo(() => getDefaultEventDateIso(), []);
  const todayIso = useMemo(() => formatLocalIsoDate(new Date()), []);

  const [form, setForm] = useState({
    name: '',
    location: '',
    fmNumber: '',
    category: 'Community Activation',
    planningDay: getDefaultPlanningDay() as PlanningDay,
    plannedDate: todayIso,
    eventDate: defaultEventDate,
    endDate: addDaysIso(defaultEventDate, 2),
    startTime: '06:30',
    endTime: '10:30',
    venueName: '',
    targetAudience: '',
    teamLeaderName: defaultLeaderName,
    samplesDistributed: 0,
    eventBudget: 0,
    communityFeeInr: 0,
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

  const handleStartDateChange = (newStart: string) => {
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
          eventBudget: 0,
          communityFeeInr: 0,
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
      <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-8 max-w-xl mx-auto text-center space-y-3 text-xs">
        <h2 className="font-display text-base font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">Marketing Executive Access Required</h2>
        <button
          type="button"
          onClick={onCancel}
          className="px-4 py-2 bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:hover:bg-[#059669] text-white dark:text-[#04120B] rounded-xl font-semibold cursor-pointer"
        >
          Back to Events
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-5 sm:p-6 max-w-3xl mx-auto space-y-6">
      <div className="flex items-start justify-between gap-4 border-b border-[#D7E2D8] dark:border-[#1F3528] pb-4">
        <h2 className="font-display text-base sm:text-lg font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">Schedule 3-Day Weekend Event</h2>
        <button type="button" onClick={onCancel} className="text-xs text-[#425B4B] dark:text-[#A6C0B0] hover:text-[#0C1C12] dark:hover:text-[#ECFDF4] cursor-pointer">
          Cancel
        </button>
      </div>

      {batchMessage && (
        <div className="p-3 bg-[#F0F7F2] dark:bg-[#13291E] border border-[#BBF7D0] dark:border-[#1F3D2C] rounded-xl text-xs text-[#0D6E47] dark:text-[#34D399]">
          {batchMessage}
        </div>
      )}
      {error && (
        <div className="p-3 bg-[#FEF2F2] dark:bg-[#2A1215] border border-[#FECACA] dark:border-[#7F1D1D] rounded-xl text-xs text-[#991B1B] dark:text-[#FCA5A5]">{error}</div>
      )}

      {/* Primary Thursday Scheduling Fields */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
        <div>
          <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1.5">Event Name *</label>
          <VoiceTextField
            required
            value={form.name}
            onValueChange={(val) => setForm({ ...form, name: val })}
            placeholder="e.g., My Home Avatar Weekend Activation"
            className="min-h-[40px] px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] placeholder:text-[#617869] dark:placeholder:text-[#7C9887] focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
          />
        </div>
        <div>
          <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1.5">Event Location *</label>
          <VoiceTextField
            required
            value={form.location}
            onValueChange={(val) => setForm({ ...form, location: val })}
            placeholder="e.g., Puppalaguda, Hyderabad"
            className="min-h-[40px] px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] placeholder:text-[#617869] dark:placeholder:text-[#7C9887] focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
          />
        </div>
        <div>
          <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1.5">FM Number (Facility Manager) *</label>
          <VoiceTextField
            required
            value={form.fmNumber}
            onValueChange={(val) => setForm({ ...form, fmNumber: val })}
            placeholder="e.g., FM-1042 or Facility Manager number"
            className="min-h-[40px] px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] placeholder:text-[#617869] dark:placeholder:text-[#7C9887] font-mono focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
          />
        </div>
        <div>
          <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1.5">POC (Event Point of Contact) *</label>
          <VoiceTextField
            required
            list="poc-roster-options"
            value={form.teamLeaderName}
            onValueChange={(val) => setForm({ ...form, teamLeaderName: val })}
            placeholder="Name of the team lead managing this event"
            className="min-h-[40px] px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] placeholder:text-[#617869] dark:placeholder:text-[#7C9887] focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
          />
          <datalist id="poc-roster-options">
            {fullTimerPocNames.map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>
        </div>
        <div className="md:col-span-2 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4]">
              Team Allotted * ({selectedRosterMembers.length} selected from roster)
            </label>
            <button
              type="button"
              onClick={() => setTeamDropdownOpen((o) => !o)}
              className="flex items-center gap-1 text-[11px] font-medium text-[#0D6E47] dark:text-[#34D399] hover:underline cursor-pointer"
            >
              {teamDropdownOpen ? 'Collapse scroll list' : 'Select Interns & Team'}
              {teamDropdownOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
          </div>

          {/* Dropdown trigger & selected chips */}
          <div
            onClick={() => !teamDropdownOpen && setTeamDropdownOpen(true)}
            className="w-full min-h-[40px] px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-[#FAFDFB] dark:bg-[#122219] flex flex-wrap items-center justify-between gap-2 cursor-pointer"
          >
            <div className="flex flex-wrap items-center gap-1.5 flex-1">
              {selectedRosterMembers.length === 0 ? (
                <span className="text-[#617869] dark:text-[#7C9887]">
                  Select added Interns or Marketing Executives...
                </span>
              ) : (
                selectedRosterMembers.map((m) => (
                  <span
                    key={m.id}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#EBF5ED] dark:bg-[#13291E] border border-[#BBF7D0] dark:border-[#1F3D2C] text-[#0C1C12] dark:text-[#ECFDF4] font-medium"
                  >
                    <span>{m.name}</span>
                    <span className="text-[10px] text-[#0D6E47] dark:text-[#34D399]">
                      {m.memberTier === 'Full-Timer' ? 'Marketing Executive' : m.memberTier}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleRosterMember(m);
                      }}
                      className="text-[#425B4B] dark:text-[#A6C0B0] hover:text-[#991B1B] dark:hover:text-[#FCA5A5] cursor-pointer font-bold leading-none"
                      aria-label={`Remove ${m.name}`}
                    >
                      ×
                    </button>
                  </span>
                ))
              )}
            </div>
            <ChevronDown className={`w-4 h-4 text-[#425B4B] dark:text-[#A6C0B0] shrink-0 transition-transform ${teamDropdownOpen ? 'rotate-180' : ''}`} />
          </div>

          {/* Scrollable Intern & Team Picker */}
          {teamDropdownOpen && (
            <div className="border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl bg-white dark:bg-[#0F1C15] overflow-hidden">
              <div className="p-2 border-b border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219] flex flex-wrap items-center justify-between gap-2">
                <input
                  type="text"
                  value={teamSearch}
                  onChange={(e) => setTeamSearch(e.target.value)}
                  placeholder="Search added interns or executives..."
                  className="flex-1 min-w-[180px] px-2.5 py-1.5 border border-[#D7E2D8] dark:border-[#223A2C] rounded-lg bg-white dark:bg-[#0F1C15] text-xs text-[#0C1C12] dark:text-[#ECFDF4] placeholder:text-[#617869] dark:placeholder:text-[#7C9887] focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
                />
                <div className="flex items-center gap-1 p-0.5 bg-[#E8F0E9] dark:bg-[#0B1610] rounded-lg">
                  {(['ALL', 'Intern', 'Full-Timer'] as const).map((tier) => (
                    <button
                      key={tier}
                      type="button"
                      onClick={() => setTeamTierFilter(tier)}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-medium cursor-pointer transition-colors ${
                        teamTierFilter === tier
                          ? 'bg-white dark:bg-[#1B3124] text-[#0D6E47] dark:text-[#34D399] shadow-xs font-semibold'
                          : 'text-[#425B4B] dark:text-[#A6C0B0] hover:text-[#0C1C12] dark:hover:text-[#ECFDF4]'
                      }`}
                    >
                      {tier === 'ALL' ? `All (${roster.length})` : tier === 'Intern' ? 'Interns' : 'Marketing Executives'}
                    </button>
                  ))}
                </div>
              </div>

              <div className="max-h-52 overflow-y-auto divide-y divide-[#D7E2D8] dark:divide-[#1F3528]">
                {rosterLoading ? (
                  <div className="p-3 text-[#425B4B] dark:text-[#A6C0B0]">Loading added interns &amp; team members...</div>
                ) : filteredRoster.length === 0 ? (
                  <div className="p-3 text-[#425B4B] dark:text-[#A6C0B0]">
                    {roster.length === 0
                      ? 'No added interns or executives yet. Add team members in Team & Executive Access or type names below.'
                      : 'No team members match your search.'}
                  </div>
                ) : (
                  filteredRoster.map((member) => {
                    const checked = selectedRosterMembers.some((s) => s.id === member.id);
                    return (
                      <label
                        key={member.id}
                        className={`flex items-center justify-between gap-3 px-3 py-2 cursor-pointer transition-colors ${
                          checked ? 'bg-[#F0F7F2] dark:bg-[#13291E]' : 'hover:bg-[#FAFDFB] dark:hover:bg-[#15261D]'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleRosterMember(member)}
                            className="accent-[#0D6E47] dark:accent-[#10B981] shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="font-medium text-[#0C1C12] dark:text-[#ECFDF4] truncate">{member.name}</div>
                            {member.email && (
                              <div className="text-[11px] text-[#617869] dark:text-[#7C9887] truncate">{member.email}</div>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0 text-[11px]">
                          <span className="text-[#617869] dark:text-[#7C9887] hidden sm:inline">{member.region}</span>
                          <span
                            className={`px-2 py-0.5 rounded-md font-medium ${
                              member.memberTier === 'Intern'
                                ? 'bg-[#FEF3C7] dark:bg-[#241A08] text-[#92400E] dark:text-[#FDE68A]'
                                : 'bg-[#DCFCE7] dark:bg-[#13291E] text-[#0D6E47] dark:text-[#34D399]'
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
            className="w-full px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] placeholder:text-[#617869] dark:placeholder:text-[#7C9887] focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
          />
        </div>
      </div>

      {/* Planning Record & Fri–Sun Dates */}
      <div className="pt-5 border-t border-[#D7E2D8] dark:border-[#1F3528] space-y-4 text-xs">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div>
            <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1.5">Planning Day</label>
            <select
              value={form.planningDay}
              onChange={(e) => setForm({ ...form, planningDay: e.target.value as PlanningDay })}
              className="w-full px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
            >
              <option value="Monday">Monday</option>
              <option value="Wednesday">Wednesday</option>
              <option value="Thursday">Thursday (Fixed)</option>
              <option value="Other">Other</option>
            </select>
          </div>
          <div>
            <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1.5">Planned Date</label>
            <input
              type="date"
              required
              value={form.plannedDate}
              onChange={(e) => setForm({ ...form, plannedDate: e.target.value })}
              className="w-full px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] font-mono tabular-nums focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
            />
          </div>
          <div>
            <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1.5">
              Start Date *{' '}
              <span className="text-[#0D6E47] dark:text-[#34D399] font-semibold">
                ({form.eventDate ? new Date(`${form.eventDate}T00:00:00`).toLocaleDateString('en-US', { weekday: 'long' }) : ''})
              </span>
            </label>
            <input
              type="date"
              required
              value={form.eventDate}
              onChange={(e) => handleStartDateChange(e.target.value)}
              className="w-full px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] font-mono tabular-nums focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
            />
          </div>
          <div>
            <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1.5">
              End Date *{' '}
              <span className="text-[#0D6E47] dark:text-[#34D399] font-semibold">
                ({form.endDate ? new Date(`${form.endDate}T00:00:00`).toLocaleDateString('en-US', { weekday: 'long' }) : ''})
              </span>
            </label>
            <input
              type="date"
              required
              value={form.endDate}
              onChange={(e) => setForm({ ...form, endDate: e.target.value })}
              className="w-full px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] font-mono tabular-nums focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 bg-[#E8F0E9] dark:bg-[#122219] rounded-xl">
            {WEEKEND_DAYS.map((day) => {
              const active = selectedDays.includes(day);
              return (
                <button
                  key={day}
                  type="button"
                  onClick={() => toggleWeekendDay(day)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-white dark:bg-[#1B3124] text-[#0D6E47] dark:text-[#34D399] shadow-xs font-semibold'
                      : 'text-[#617869] dark:text-[#7C9887] hover:text-[#0C1C12] dark:hover:text-[#ECFDF4]'
                  }`}
                >
                  {day.slice(0, 3)} · <span className="font-mono tabular-nums">{weekendDates[day].slice(5)}</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-3 text-xs">
            <select
              value={form.category}
              onChange={(e) => setForm({ ...form, category: e.target.value })}
              className="px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
            >
              {EVENT_CATEGORIES.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Executive Budget & Community Venue Booking Payment */}
      <div className="pt-5 border-t border-[#D7E2D8] dark:border-[#1F3528] space-y-3 text-xs">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-sm font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
              Event Budget &amp; Community Booking Payment
            </h3>
            <p className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">
              Enter allocated budget, fee paid to the community/society, and attach payment slip before launch.
            </p>
          </div>
          {(form.eventBudget > 0 || form.communityFeeInr > 0) && (
            <span className="font-mono text-[11px] font-semibold text-[#0D6E47] dark:text-[#34D399] tabular-nums">
              {form.eventBudget > 0
                ? `Remaining: INR ${Math.max(0, form.eventBudget - form.communityFeeInr).toLocaleString('en-IN')}`
                : `Advance: INR ${form.communityFeeInr.toLocaleString('en-IN')}`}
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1.5">
              Allocated Event Budget (INR)
            </label>
            <input
              type="number"
              min={0}
              value={form.eventBudget}
              onChange={(e) => setForm({ ...form, eventBudget: Math.max(0, Number(e.target.value || 0)) })}
              placeholder="e.g., 20000"
              className="w-full min-h-[40px] px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] font-mono tabular-nums focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
            />
          </div>

          <div>
            <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1.5">
              Community / Venue Fee (INR)
            </label>
            <input
              type="number"
              min={0}
              value={form.communityFeeInr}
              onChange={(e) => setForm({ ...form, communityFeeInr: Math.max(0, Number(e.target.value || 0)) })}
              placeholder="Amount for venue/community"
              className="w-full min-h-[40px] px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] font-mono tabular-nums focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
            />
          </div>
        </div>
        <p className="text-xs text-[#52796F] dark:text-[#94A3B8] italic mt-1.5">
          Note: Payment slips and closing expense bills are uploaded at the time of closing the event.
        </p>
      </div>

      {/* Collapsible Optional Details */}
      <div className="pt-4 border-t border-[#D7E2D8] dark:border-[#1F3528]">
        <button
          type="button"
          onClick={() => setShowAdvanced((s) => !s)}
          className="flex items-center gap-1.5 text-xs font-medium text-[#0D6E47] dark:text-[#34D399] hover:underline cursor-pointer"
        >
          {showAdvanced ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          {showAdvanced ? 'Hide optional venue, products & timing' : 'Add optional venue, products & timing'}
        </button>

        {showAdvanced && (
          <div className="mt-4 space-y-4 text-xs">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Venue / Society Name</label>
                <input
                  value={form.venueName}
                  onChange={(e) => setForm({ ...form, venueName: e.target.value })}
                  placeholder="Defaults to Event Location"
                  className="w-full px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] placeholder:text-[#617869] dark:placeholder:text-[#7C9887] focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
                />
              </div>
              <div>
                <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Event Category</label>
                <div className="px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-[#FAFDFB] dark:bg-[#122219] text-[#425B4B] dark:text-[#A6C0B0]">
                  {form.category}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Start</label>
                  <input
                    type="time"
                    value={form.startTime}
                    onChange={(e) => setForm({ ...form, startTime: e.target.value })}
                    className="w-full px-2.5 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] font-mono focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">End</label>
                  <input
                    type="time"
                    value={form.endTime}
                    onChange={(e) => setForm({ ...form, endTime: e.target.value })}
                    className="w-full px-2.5 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] font-mono focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Target Audience</label>
                <input
                  value={form.targetAudience}
                  onChange={(e) => setForm({ ...form, targetAudience: e.target.value })}
                  placeholder="e.g., Community families"
                  className="w-full px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] placeholder:text-[#617869] dark:placeholder:text-[#7C9887] focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
                />
              </div>
              <div>
                <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Samples Allocated</label>
                <input
                  type="number"
                  min={0}
                  value={form.samplesDistributed}
                  onChange={(e) => setForm({ ...form, samplesDistributed: Math.max(0, Number(e.target.value || 0)) })}
                  className="w-full px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] font-mono tabular-nums focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
                />
              </div>
            </div>

            <div>
              <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1.5">
                Products Promoted ({selectedProducts.length} selected)
              </label>
              <div className="max-h-36 overflow-y-auto border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl bg-[#FAFDFB] dark:bg-[#122219] p-2.5 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-1.5">
                {SIDS_PRODUCTS.map((p) => {
                  const active = selectedProducts.includes(p.name);
                  return (
                    <label key={p.name} className="flex items-center gap-2 px-1.5 py-1 rounded-lg hover:bg-white dark:hover:bg-[#15261D] text-[#0C1C12] dark:text-[#ECFDF4] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={active}
                        onChange={() => toggleProduct(p.name)}
                        className="accent-[#0D6E47] dark:accent-[#10B981]"
                      />
                      <span className="truncate">{p.name}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Objectives</label>
                <textarea
                  rows={2}
                  value={form.objectives}
                  onChange={(e) => setForm({ ...form, objectives: e.target.value })}
                  placeholder="Sampling & subscription targets..."
                  className="w-full px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] placeholder:text-[#617869] dark:placeholder:text-[#7C9887] focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
                />
              </div>
              <div>
                <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Execution Notes</label>
                <textarea
                  rows={2}
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  placeholder="Booth setup or point-of-contact notes..."
                  className="w-full px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] placeholder:text-[#617869] dark:placeholder:text-[#7C9887] focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
                />
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="flex flex-wrap justify-end gap-3 pt-4 border-t border-[#D7E2D8] dark:border-[#1F3528]">
        <button
          type="button"
          onClick={onCancel}
          className="px-4 py-2 border border-[#D7E2D8] dark:border-[#223A2C] text-[#0C1C12] dark:text-[#ECFDF4] hover:bg-[#FAFDFB] dark:hover:bg-[#15261D] rounded-xl text-xs font-medium cursor-pointer"
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={submitting}
          onClick={() => saveEventRecord(true)}
          className="px-4 py-2 border border-[#0D6E47] dark:border-[#34D399] text-[#0D6E47] dark:text-[#34D399] rounded-xl text-xs font-medium hover:bg-[#F0F7F2] dark:hover:bg-[#15261D] cursor-pointer disabled:opacity-60 whitespace-nowrap"
        >
          {submitting ? 'Saving...' : 'Save & Schedule Another'}
        </button>
        <button
          type="submit"
          disabled={submitting}
          className="px-5 py-2 bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:hover:bg-[#059669] text-white dark:text-[#04120B] rounded-xl text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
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
  const [tab, setTab] = useState<'overview' | 'feedback' | 'sales' | 'leads' | 'media' | 'competitors' | 'settlement' | 'report'>('overview');
  const [activeDay, setActiveDay] = useState<WeekendDay>('Friday');
  const [loading, setLoading] = useState(true);
  const [runningReport, setRunningReport] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmSendReportId, setConfirmSendReportId] = useState<string | null>(null);
  const [showClosingModal, setShowClosingModal] = useState(false);
  const [closeAutoReport, setCloseAutoReport] = useState(true);
  const [savingExpense, setSavingExpense] = useState(false);
  const [uploadingCommunitySlip, setUploadingCommunitySlip] = useState(false);
  const [uploadingClosingSlips, setUploadingClosingSlips] = useState(false);
  const [expenseForm, setExpenseForm] = useState({
    eventBudget: 0,
    communityFeeInr: 0,
    communitySlipUrl: '',
    communitySlipName: '',
    porterCostInr: 0,
    miscExpenseInr: 0,
    expenseNotes: '',
    closingSlipUrls: [] as string[],
    actualFootfall: 0,
    samplesDistributed: 0,
  });

  // Attendance drafts keyed by `${day}::${memberName}`
  const [attDrafts, setAttDrafts] = useState<
    Record<
      string,
      { status: 'Present' | 'Late' | 'Absent' | 'Pending'; checkInTime: string; checkOutTime: string; notes: string }
    >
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
  const [selectedEventFeedback, setSelectedEventFeedback] = useState<any | null>(null);
  const [copiedFbPhone, setCopiedFbPhone] = useState(false);

  // Inline Sales form
  const [saleForm, setSaleForm] = useState({
    customerName: '',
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
    mobileNumber: '',
    appInstalled: true,
    recharged: true,
    rechargeAmount: 1000,
    planType: '30-Day A2 Subscription',
    notes: '',
  });
  const [savingRecharge, setSavingRecharge] = useState(false);

  // Inline Collecting Lead form
  const [showLeadForm, setShowLeadForm] = useState(false);
  const [leadForm, setLeadForm] = useState({
    leadName: '',
    mobileNumber: '',
    leadType: 'Stall Walk-In Lead',
    interestedProducts: SIDS_PRODUCTS[0].name,
    notes: '',
  });
  const [savingLead, setSavingLead] = useState(false);

  // Inline Media Tab form
  const [tabMediaCategory, setTabMediaCategory] = useState('Stall Photo');
  const [tabMediaDay, setTabMediaDay] = useState<string>('Friday');
  const [tabMediaFiles, setTabMediaFiles] = useState<File[]>([]);
  const [uploadingTabMedia, setUploadingTabMedia] = useState(false);
  const [analyzingMediaId, setAnalyzingMediaId] = useState<string | null>(null);
  const [batchAnalyzingMedia, setBatchAnalyzingMedia] = useState(false);
  const [batchAnalyzeProgress, setBatchAnalyzeProgress] = useState<string | null>(null);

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
  const [eventSheetResult, setEventSheetResult] = useState<GoogleSheetExportResult | null>(null);
  const [exportingEventSheet, setExportingEventSheet] = useState(false);
  const [syncingEventDrive, setSyncingEventDrive] = useState(false);
  const [eventDriveLinks, setEventDriveLinks] = useState<{ folderUrl?: string | null; sheetUrl?: string | null } | null>(null);
  const [mailFallbackInfo, setMailFallbackInfo] = useState<{ mailtoHref: string; message: string } | null>(null);

  const loadDetails = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await getEventBundleFs(eventId, currentUser);
      if (!res) {
        setBundle(null);
        return;
      }
      setBundle(res);
      if (res.event) {
        const legacyUnallocated = Math.max(
          0,
          Number(res.event.eventExpenses || 0) -
            (Number(res.event.communityFeeInr || 0) +
              Number(res.event.porterCostInr || 0) +
              Number(res.event.miscExpenseInr || 0))
        );
        setExpenseForm({
          eventBudget: Number(res.event.eventBudget || 0),
          communityFeeInr: Number(res.event.communityFeeInr || 0),
          communitySlipUrl: String(res.event.communitySlipUrl || ''),
          communitySlipName: String(res.event.communitySlipName || ''),
          porterCostInr: Number(res.event.porterCostInr || 0),
          miscExpenseInr: Number(res.event.miscExpenseInr || 0) + legacyUnallocated,
          expenseNotes: String(res.event.expenseNotes || ''),
          closingSlipUrls: Array.isArray(res.event.closingSlipUrls) ? res.event.closingSlipUrls : [],
          actualFootfall: Number(res.event.actualFootfall || 0),
          samplesDistributed: Number(res.event.samplesDistributed || 0),
        });
      }
      const days: string[] =
        Array.isArray(res.event?.weekendDays) && res.event.weekendDays.length > 0
          ? res.event.weekendDays
          : ['Friday', 'Saturday', 'Sunday'];
      if (res.event?.eventDate) {
        const dates = getWeekendDatesMap(res.event.eventDate);
        const today = getTodayIsoLocal();
        const todayMatchedDay = (['Friday', 'Saturday', 'Sunday'] as WeekendDay[]).find(
          (d) => days.includes(d) && dates[d] === today
        );
        if (todayMatchedDay) {
          setActiveDay(todayMatchedDay);
        } else if (!days.includes(activeDay) && WEEKEND_DAYS.includes(days[0] as WeekendDay)) {
          setActiveDay(days[0] as WeekendDay);
        }
      } else if (!days.includes(activeDay) && WEEKEND_DAYS.includes(days[0] as WeekendDay)) {
        setActiveDay(days[0] as WeekendDay);
      }
    } catch (err: any) {
      let msg = String(err?.message || 'Unable to load event details.');
      try {
        const parsed = JSON.parse(msg);
        if (parsed && typeof parsed.error === 'string') {
          msg = parsed.error;
        }
      } catch {
        // plain error message
      }
      setError(msg);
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

  const uploadSettlementFile = async (file: File, slipCategory: string) => {
    if (!bundle) throw new Error('Event not loaded');
    const res = await uploadMediaFilesWithAutoDrive([file], {
      eventName: bundle.event.name,
      eventCode: bundle.event.eventCode || '',
      eventCategory: bundle.event.category,
      venueName: bundle.event.venueName || bundle.event.location,
      category: slipCategory,
      mediaSubfolder: 'bills',
      runAiAnalysis: false,
      syncToDrive: true,
    });
    const first = res.files?.[0];
    if (!first?.fileUrl) throw new Error('Slip upload did not return a URL.');
    if (res.driveEventFolderLink) {
      setEventDriveLinks((prev) => ({ ...prev, folderUrl: res.driveEventFolderLink }));
    }
    return {
      url: first.driveWebViewLink || first.fileUrl,
      name: first.fileName || file.name,
      driveSynced: Boolean(first.driveFileId),
      driveWarning: res.driveWarnings[0] || null,
    };
  };

  const handleUploadEventCommunitySlip = async (file: File | undefined) => {
    if (!file) return;
    setUploadingCommunitySlip(true);
    setError(null);
    try {
      const res = await uploadSettlementFile(file, 'Community Payment Slip');
      setExpenseForm((p) => ({ ...p, communitySlipUrl: res.url, communitySlipName: res.name }));
      setStatusMsg(
        res.driveSynced
          ? `Community payment slip uploaded straight to Google Drive (${bundle?.event.name} / Bills & Receipts). Save expense draft or close event to store.`
          : `Community payment slip attached locally${res.driveWarning ? ` (${res.driveWarning})` : ''}. Save expense draft or close event to store.`
      );
    } catch (err: any) {
      setError(err?.message || 'Failed to upload community payment slip.');
    } finally {
      setUploadingCommunitySlip(false);
    }
  };

  const handleUploadClosingSlips = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setUploadingClosingSlips(true);
    setError(null);
    try {
      const selected = Array.from(fileList).slice(0, 5);
      const res = await uploadMediaFilesWithAutoDrive(selected, {
        eventName: bundle?.event.name || 'BTL Event',
        eventCode: bundle?.event.eventCode || '',
        eventCategory: bundle?.event.category || '',
        venueName: bundle?.event.venueName || bundle?.event.location || '',
        category: 'Porter & Event Closing Slip',
        mediaSubfolder: 'bills',
        runAiAnalysis: false,
        syncToDrive: true,
      });
      const newUrls = (res.files || []).map((f) => f.driveWebViewLink || f.fileUrl).filter(Boolean);
      if (res.driveEventFolderLink) {
        setEventDriveLinks((prev) => ({ ...prev, folderUrl: res.driveEventFolderLink }));
      }
      setExpenseForm((p) => ({
        ...p,
        closingSlipUrls: [...p.closingSlipUrls, ...newUrls].slice(0, 10),
      }));
      setStatusMsg(
        res.driveSyncedCount > 0
          ? `Attached ${newUrls.length} closing receipt(s) and saved directly to Google Drive (${bundle?.event.name} / Bills & Receipts).`
          : `Attached ${newUrls.length} closing receipt(s)${res.driveWarnings[0] ? ` (${res.driveWarnings[0]})` : ''}.`
      );
    } catch (err: any) {
      setError(err?.message || 'Failed to upload closing slips.');
    } finally {
      setUploadingClosingSlips(false);
    }
  };

  const handleSaveExpenseDraft = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!bundle) return;
    setSavingExpense(true);
    setError(null);
    setStatusMsg(null);
    try {
      await updateEventStatusOrDetailsFs(eventId, currentUser, {
        eventBudget: expenseForm.eventBudget,
        communityFeeInr: expenseForm.communityFeeInr,
        communitySlipUrl: expenseForm.communitySlipUrl || null,
        communitySlipName: expenseForm.communitySlipName || null,
        porterCostInr: expenseForm.porterCostInr,
        miscExpenseInr: expenseForm.miscExpenseInr,
        expenseNotes: expenseForm.expenseNotes || null,
        closingSlipUrls: expenseForm.closingSlipUrls,
        actualFootfall: expenseForm.actualFootfall,
        samplesDistributed: expenseForm.samplesDistributed,
      });
      await loadDetails();
      setStatusMsg('Event budget & itemized expense breakdown saved.');
    } catch (err: any) {
      setError(err?.message || 'Failed to save event expenses.');
    } finally {
      setSavingExpense(false);
    }
  };

  const handleFinalizeClosing = async () => {
    if (!bundle) return;
    setRunningReport(true);
    setStatusMsg(closeAutoReport ? 'Closing event, settling budget & generating AI report...' : 'Closing event & settling final budget...');
    setError(null);
    try {
      await updateEventStatusOrDetailsFs(eventId, currentUser, {
        eventBudget: expenseForm.eventBudget,
        communityFeeInr: expenseForm.communityFeeInr,
        communitySlipUrl: expenseForm.communitySlipUrl || null,
        communitySlipName: expenseForm.communitySlipName || null,
        porterCostInr: expenseForm.porterCostInr,
        miscExpenseInr: expenseForm.miscExpenseInr,
        expenseNotes: expenseForm.expenseNotes || null,
        closingSlipUrls: expenseForm.closingSlipUrls,
        actualFootfall: expenseForm.actualFootfall,
        samplesDistributed: expenseForm.samplesDistributed,
        closeEvent: true,
        autoTriggerReport: closeAutoReport,
      });
      setShowClosingModal(false);
      await loadDetails();
      setTab('settlement');
      setStatusMsg(
        closeAutoReport
          ? 'Event closed with full expense settlement and AI Intelligence Report generated.'
          : 'Event closed and final budget vs. spend summary saved.'
      );
    } catch (err: any) {
      setStatusMsg(null);
      setError(err?.message || 'Failed to close event.');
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

  const handleSyncEventToDrive = async () => {
    setSyncingEventDrive(true);
    setError(null);
    setStatusMsg(null);
    try {
      const res = await syncEventDataToDriveFs(eventId, currentUser, { promptAuth: true });
      if (res?.synced) {
        setEventDriveLinks({ folderUrl: res.eventFolderLink, sheetUrl: res.xlsxLink });
        setStatusMsg(
          `All event data (${bundle?.event.name}) synced to Google Drive folder.`
        );
      } else {
        setError('Google Drive sync could not complete without Google authorization.');
      }
    } catch (err: any) {
      setError(err?.message || 'Failed syncing event data to Google Drive.');
    } finally {
      setSyncingEventDrive(false);
    }
  };

  const handleSendEmailConfirmed = async (reportId: string) => {
    setConfirmSendReportId(null);
    setRunningReport(true);
    setError(null);
    setMailFallbackInfo(null);
    try {
      const target = bundle?.reports?.find((r: any) => r.id === reportId);
      if (!target) throw new Error('Report not found.');

      let authWarning: string | null = null;
      try {
        await ensureGmailAccessToken();
      } catch (authErr: any) {
        authWarning = authErr?.message || 'Gmail authorization unavailable right now.';
      }

      const res = await dispatchReportEmailFs(target, currentUser);
      await loadDetails();

      if (res.sendResult?.success) {
        setStatusMsg(`Leadership email delivered via ${res.sendResult.provider}.`);
      } else {
        const recipientsList = Array.isArray(res.recipients) ? res.recipients : [];
        const toAddress = recipientsList.join(',');
        const subjectText = encodeURIComponent(String(target.emailSubject || `${bundle?.event?.name || 'BTL Event'} Intelligence Report`));
        const bodyText = encodeURIComponent(String(target.emailBody || '').slice(0, 1800));
        const mailtoHref = `mailto:${encodeURIComponent(toAddress)}?subject=${subjectText}&body=${bodyText}`;
        const infoMsg = authWarning || res.sendResult?.error || 'Direct Gmail sending is waiting for authorization or configured recipients.';
        setMailFallbackInfo({ mailtoHref, message: infoMsg });
        setStatusMsg(infoMsg);
      }
    } catch (err: any) {
      setError(err?.message || 'Unable to process email dispatch.');
    } finally {
      setRunningReport(false);
    }
  };

  const handleSaveMemberAttendance = async (
    memberName: string,
    roleInEvent: string,
    existingRecord: EventAttendanceItem | undefined,
    mode: 'checkIn' | 'checkOut' | 'save' = 'save'
  ) => {
    if (!bundle) return;
    const key = `${activeDay}::${memberName}`;
    const draft = attDrafts[key];
    const dayDates = getWeekendDatesMap(bundle.event.eventDate);
    const nowTime = getCurrentTimeHHMM();

    const currentStatus = draft?.status || existingRecord?.status || 'Present';
    const nextStatus =
      mode === 'checkIn'
        ? 'Present'
        : mode === 'checkOut'
        ? currentStatus === 'Pending' || currentStatus === 'Absent'
          ? 'Present'
          : currentStatus
        : currentStatus;

    const nextCheckInTime =
      mode === 'checkIn'
        ? nowTime
        : draft?.checkInTime || existingRecord?.checkInTime || bundle.event.startTime || nowTime;

    const nextCheckOutTime =
      mode === 'checkOut'
        ? nowTime
        : draft?.checkOutTime !== undefined
        ? draft.checkOutTime
        : existingRecord?.checkOutTime || '';

    const nextNotes = draft?.notes ?? existingRecord?.notes ?? '';

    setSavingMemberKey(key);
    setError(null);
    try {
      const geoRes =
        mode === 'checkIn' || mode === 'checkOut' ? await captureAttendanceGeoTag(8000) : null;

      await saveAttendanceFs(bundle.event, currentUser, {
        attendanceId: existingRecord?.id,
        eventDay: activeDay,
        attendanceDate: dayDates[activeDay],
        memberName,
        roleInEvent,
        status: nextStatus,
        checkInTime: nextCheckInTime,
        checkOutTime: nextCheckOutTime || null,
        notes: nextNotes || null,
        checkInGeo: mode === 'checkIn' ? geoRes?.geo || null : undefined,
        checkOutGeo: mode === 'checkOut' ? geoRes?.geo || null : undefined,
      });
      setAttDrafts((prev) => ({
        ...prev,
        [key]: {
          status: nextStatus,
          checkInTime: nextCheckInTime,
          checkOutTime: nextCheckOutTime,
          notes: nextNotes,
        },
      }));
      await loadDetails();
      const geoSuffix = geoRes?.geo
        ? ` · Location: ${geoRes.geo.address || geoRes.geo.locationLabel || formatShortCoords(geoRes.geo.lat, geoRes.geo.lng)}`
        : geoRes?.error
        ? ` · GPS unavailable (${geoRes.error})`
        : '';
      setStatusMsg(
        mode === 'checkOut'
          ? `${memberName} checked out at ${nextCheckOutTime} (${activeDay})${geoSuffix}.`
          : `${memberName} marked ${nextStatus} at ${nextCheckInTime} (${activeDay})${geoSuffix}.`
      );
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
      const geoRes = await captureAttendanceGeoTag(8000);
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
        checkInGeo: geoRes.geo || null,
      });
      setSelectedRosterId('');
      setNewMemberName('');
      setNewMemberRole('Field Executive');
      await loadDetails();
      const geoSuffix = geoRes.geo
        ? ` · Location: ${geoRes.geo.address || geoRes.geo.locationLabel || formatShortCoords(geoRes.geo.lat, geoRes.geo.lng)}`
        : '';
      setStatusMsg(`${added.memberName} added and checked in for ${activeDay}${geoSuffix}.`);
    } catch (err: any) {
      setError(err.message || 'Failed to add team member.');
    }
  };

  const handleUploadDayPhotos = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bundle || dayPhotoFiles.length === 0) return;
    setUploadingDayPhotos(true);
    setError(null);
    setStatusMsg(null);
    try {
      const uploaded = await uploadMediaFilesWithAutoDrive(dayPhotoFiles, {
        eventName: bundle.event.name,
        eventCode: bundle.event.eventCode || '',
        eventCategory: bundle.event.category,
        venueName: bundle.event.venueName || bundle.event.location,
        category: dayPhotoCategory,
        mediaSubfolder: 'photos',
        runAiAnalysis: true,
        syncToDrive: true,
      });

      const savedItems = await saveUploadedMediaFs(
        currentUser,
        bundle.event,
        uploaded.files.map((f) => ({ ...f, eventDay: activeDay }))
      );

      const pendingImages = savedItems.filter((item) => item.mediaType === 'image' && !item.aiAnalysis?.summary);
      let retryErrors: string[] = [];
      if (pendingImages.length > 0) {
        const retryRes = await analyzePendingMediaBatchFs(pendingImages);
        retryErrors = retryRes.errors;
      }

      if (uploaded.driveEventFolderLink) {
        setEventDriveLinks((prev) => ({ ...prev, folderUrl: uploaded.driveEventFolderLink }));
      }
      setDayPhotoFiles([]);
      await loadDetails();
      const driveNote =
        uploaded.driveSyncedCount > 0
          ? ` (${uploaded.driveSyncedCount} saved straight to Google Drive folder "${bundle.event.name}")`
          : uploaded.driveWarnings[0]
          ? ` (Drive note: ${uploaded.driveWarnings[0]})`
          : '';
      if (retryErrors.length > 0) {
        setError(`${dayPhotoCategory} uploaded for ${activeDay}${driveNote}, but ${retryErrors.length} photo(s) failed AI analysis: ${retryErrors[0]}`);
      } else {
        setStatusMsg(`${savedItems.length} ${dayPhotoCategory}(s) uploaded and analyzed by AI for ${activeDay}${driveNote}.`);
      }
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
      setFbForm((prev) => ({ ...prev, customerName: '', feedbackText: '', customerContact: '', contactConsent: false }));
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
        customerName: saleForm.customerName,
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
      setSaleForm((p) => ({ ...p, customerName: '' }));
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
      setRechargeForm((p) => ({ ...p, customerName: '', mobileNumber: '', rechargeAmount: 1000, notes: '' }));
      setShowRechargeForm(false);
      await loadDetails();
      setStatusMsg('App install & recharge recorded.');
    } catch (err: any) {
      setError(err.message || 'Failed to save app recharge.');
    } finally {
      setSavingRecharge(false);
    }
  };

  const handleSaveInlineLead = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bundle || !leadForm.leadName.trim() || !leadForm.mobileNumber.trim()) return;
    setSavingLead(true);
    setError(null);
    try {
      await createLeadFs(currentUser, {
        eventId: bundle.event.id,
        leadName: leadForm.leadName.trim(),
        mobileNumber: leadForm.mobileNumber.trim(),
        contactInfo: leadForm.mobileNumber.trim(),
        contactConsent: true,
        leadType: leadForm.leadType,
        interestedProducts: leadForm.interestedProducts,
        notes: leadForm.notes.trim(),
        location: bundle.event.location,
        leadDate: getWeekendDatesMap(bundle.event.eventDate)[activeDay] || bundle.event.eventDate,
      });
      setLeadForm((p) => ({ ...p, leadName: '', mobileNumber: '', notes: '' }));
      setShowLeadForm(false);
      await loadDetails();
      setStatusMsg('Lead captured for this event.');
    } catch (err: any) {
      setError(err?.message || 'Failed to save lead.');
    } finally {
      setSavingLead(false);
    }
  };

  const handleUploadTabMedia = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bundle || tabMediaFiles.length === 0) return;
    setUploadingTabMedia(true);
    setError(null);
    setStatusMsg(null);
    try {
      const isBillCat = /bill|slip|receipt|invoice/i.test(tabMediaCategory);
      const uploaded = await uploadMediaFilesWithAutoDrive(tabMediaFiles, {
        eventName: bundle.event.name,
        eventCode: bundle.event.eventCode || '',
        eventCategory: bundle.event.category,
        venueName: bundle.event.venueName || bundle.event.location,
        category: tabMediaCategory,
        mediaSubfolder: isBillCat ? 'bills' : 'photos',
        runAiAnalysis: !isBillCat,
        syncToDrive: true,
      });

      const savedItems = await saveUploadedMediaFs(
        currentUser,
        bundle.event,
        uploaded.files.map((f) => ({ ...f, eventDay: tabMediaDay || null }))
      );

      const pendingImages = isBillCat
        ? []
        : savedItems.filter((item) => item.mediaType === 'image' && !item.aiAnalysis?.summary);
      let retryErrors: string[] = [];
      if (pendingImages.length > 0) {
        const retryRes = await analyzePendingMediaBatchFs(pendingImages);
        retryErrors = retryRes.errors;
      }

      if (uploaded.driveEventFolderLink) {
        setEventDriveLinks((prev) => ({ ...prev, folderUrl: uploaded.driveEventFolderLink }));
      }
      setTabMediaFiles([]);
      setShowMediaForm(false);
      await loadDetails();
      const driveNote =
        uploaded.driveSyncedCount > 0
          ? ` (${uploaded.driveSyncedCount} saved straight to Google Drive folder "${bundle.event.name}")`
          : uploaded.driveWarnings[0]
          ? ` (Drive note: ${uploaded.driveWarnings[0]})`
          : '';
      if (retryErrors.length > 0) {
        setError(`Uploaded ${savedItems.length} file(s)${driveNote}, but ${retryErrors.length} photo(s) failed AI analysis: ${retryErrors[0]}`);
      } else {
        setStatusMsg(`${savedItems.length} media file(s) uploaded${isBillCat ? '' : ' and analyzed by AI'}${driveNote}.`);
      }
    } catch (err: any) {
      setError(err.message || 'Media upload failed.');
    } finally {
      setUploadingTabMedia(false);
    }
  };

  const handleAnalyzeSingleMedia = async (item: any) => {
    if (!bundle || !item) return;
    setAnalyzingMediaId(item.id);
    setError(null);
    setStatusMsg(null);
    try {
      await analyzeMediaItemFs({
        ...item,
        eventName: bundle.event.name,
        eventCode: bundle.event.eventCode,
        eventLocation: bundle.event.location || bundle.event.venueName,
      });
      await loadDetails();
      setStatusMsg(`AI visual inspection completed for ${item.fileName || item.category}.`);
    } catch (err: any) {
      setError(err.message || 'AI photo analysis failed.');
    } finally {
      setAnalyzingMediaId(null);
    }
  };

  const handleAnalyzePendingMedia = async (targetItems: any[]) => {
    if (!bundle) return;
    const enriched = targetItems
      .filter((m: any) => m.mediaType === 'image' && (!m.aiAnalysis || !m.aiAnalysis.summary))
      .map((m: any) => ({
        ...m,
        eventName: bundle.event.name,
        eventCode: bundle.event.eventCode,
        eventLocation: bundle.event.location || bundle.event.venueName,
      }));
    if (enriched.length === 0) return;

    setBatchAnalyzingMedia(true);
    setError(null);
    setStatusMsg(null);
    try {
      const res = await analyzePendingMediaBatchFs(enriched, (done, total) => {
        setBatchAnalyzeProgress(`Analyzing ${done} / ${total}...`);
      });
      await loadDetails();
      if (res.failedCount > 0) {
        setError(`Analyzed ${res.analyzedCount} photo(s), ${res.failedCount} failed: ${res.errors[0] || 'Check Gemini API key or image file.'}`);
      } else {
        setStatusMsg(`AI visual inspection completed for all ${res.analyzedCount} photo(s).`);
      }
    } catch (err: any) {
      setError(err.message || 'Batch AI photo analysis failed.');
    } finally {
      setBatchAnalyzingMedia(false);
      setBatchAnalyzeProgress(null);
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

  if (loading) {
    return (
      <div className="p-8 text-xs text-[#425B4B] dark:text-[#A6C0B0]">
        Loading event profile...
      </div>
    );
  }
  if (!bundle) {
    return (
      <div className="max-w-xl mx-auto mt-6 bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-6 sm:p-8 text-center space-y-4">
        <div className="w-11 h-11 rounded-full bg-[#FEF2F2] dark:bg-[#2A1215] border border-[#FECACA] dark:border-[#7F1D1D] flex items-center justify-center mx-auto text-[#991B1B] dark:text-[#FCA5A5]">
          <AlertCircle className="w-5 h-5" />
        </div>
        <div className="space-y-1.5">
          <h3 className="font-display text-lg font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
            {error ? 'Unable to Open Event' : 'Event Not Found'}
          </h3>
          <p className="text-xs text-[#425B4B] dark:text-[#A6C0B0] leading-relaxed">
            {error || 'This event may have been deleted or removed from the workspace schedule.'}
          </p>
        </div>
        <div className="pt-1 flex justify-center">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-2 min-h-[42px] px-5 py-2.5 bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:hover:bg-[#059669] text-white dark:text-[#04120B] rounded-xl text-xs font-semibold cursor-pointer transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to Events
          </button>
        </div>
      </div>
    );
  }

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
  const canEditSettlement = canManageEvents && (event.status !== 'COMPLETED' || currentUser.roleName === 'Leadership Team');
  const latestReport = reports[0];
  const totalSalesRevenue = sales.reduce((s: number, r: any) => s + Number(r.totalRevenue || 0), 0);
  const totalRechargeRevenue = recharges.reduce((s: number, r: any) => s + Number(r.rechargeAmount || 0), 0);
  const totalRevenue = totalSalesRevenue + totalRechargeRevenue;
  const totalTravelAllowanceInr = travelTrips.reduce((s: number, t: any) => s + Number(t.allowanceAmountInr || 0), 0);
  const totalUnitsSold = sales
    .filter((s: any) => s.recordType !== 'sampling')
    .reduce((sum: number, s: any) => sum + Number(s.unitsSold || 0), 0);
  const directExpenseDraftTotal =
    Math.max(0, Number(expenseForm.communityFeeInr || 0)) +
    Math.max(0, Number(expenseForm.porterCostInr || 0)) +
    Math.max(0, Number(expenseForm.miscExpenseInr || 0));
  const settledDirectExpenseTotal = Math.max(
    Number(event.eventExpenses || 0),
    Number(event.communityFeeInr || 0) + Number(event.porterCostInr || 0) + Number(event.miscExpenseInr || 0)
  );
  const grandTotalSpendInr = (canEditSettlement ? directExpenseDraftTotal : settledDirectExpenseTotal) + totalTravelAllowanceInr;
  const activeBudgetInr = canEditSettlement ? Number(expenseForm.eventBudget || 0) : Number(event.eventBudget || 0);
  const budgetVarianceInr = activeBudgetInr > 0 ? activeBudgetInr - (canEditSettlement ? directExpenseDraftTotal : settledDirectExpenseTotal) : 0;
  const settlementRoiPct =
    grandTotalSpendInr > 0
      ? Math.round(((totalRevenue - grandTotalSpendInr) / grandTotalSpendInr) * 100)
      : totalRevenue > 0
      ? 100
      : 0;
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

  const isCurrentUserRosterMember = (member: {
    memberName: string;
    uid?: string | null;
    email?: string | null;
  }): boolean => {
    const myEmail = String(currentUser.email || '').trim().toLowerCase();
    const myName = String(currentUser.name || '').trim().toLowerCase();
    const mEmail = String(member.email || '').trim().toLowerCase();
    if (myEmail && mEmail && mEmail === myEmail) return true;
    if (member.uid && currentUser.uid && member.uid === currentUser.uid) return true;
    const mName = String(member.memberName || '').trim().toLowerCase();
    if (
      myName &&
      mName &&
      (mName === myName || (myName.length >= 3 && (mName.startsWith(`${myName} `) || myName.startsWith(`${mName} `))))
    ) {
      return true;
    }
    const emailLocal = myEmail.split('@')[0]?.trim().toLowerCase();
    if (emailLocal && emailLocal.length >= 3 && mName === emailLocal) return true;
    return false;
  };

  const visibleAttendanceRoster: EnrichedRosterMember[] = canManageEvents
    ? memberRoster
    : (() => {
        const ownMatches = memberRoster.filter((m) => isCurrentUserRosterMember(m));
        if (ownMatches.length > 0) return ownMatches;
        return [
          {
            memberName: currentUser.name || 'Intern',
            roleInEvent: 'Intern',
            uid: currentUser.uid,
            email: currentUser.email || null,
            memberTier: 'Intern',
            region: currentUser.region || null,
          },
        ];
      })();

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
    const purchasersCount = memberSales
      .filter((s: any) => s.recordType !== 'sampling')
      .reduce((sum: number, s: any) => sum + Number(s.purchasersCount || 0), 0);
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
    ? visibleAttendanceRoster.find((m) => m.memberName.toLowerCase() === selectedMemberName.toLowerCase()) || null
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
      <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-4 sm:p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#425B4B] dark:text-[#A6C0B0]">
              <button onClick={onBack} className="text-[#0D6E47] dark:text-[#34D399] font-medium hover:underline cursor-pointer py-1">
                Events
              </button>
              <span aria-hidden="true">/</span>
              <span className="font-mono">{event.eventCode}</span>
              {(event.fmNumber || event.smNumber) && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono font-medium text-[#0C1C12] dark:text-[#ECFDF4]">FM {event.fmNumber || event.smNumber}</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span>{event.category}</span>
              <span aria-hidden="true">·</span>
              <span className="font-medium text-[#0C1C12] dark:text-[#ECFDF4]">{event.status}</span>
            </div>
            <h2 className="font-display text-lg sm:text-xl font-bold text-[#0C1C12] dark:text-[#ECFDF4]">{event.name}</h2>
            <div className="text-xs text-[#425B4B] dark:text-[#A6C0B0] flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="inline-flex items-center gap-1">
                <MapPin className="w-3.5 h-3.5 text-[#0D6E47] dark:text-[#34D399]" />
                {event.location}
              </span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                <Calendar className="w-3.5 h-3.5 text-[#0D6E47] dark:text-[#34D399]" />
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
              <button
                type="button"
                onClick={() => setTab('settlement')}
                className="flex items-center justify-center gap-1.5 min-h-[40px] px-4 py-2 border border-[#D7E2D8] dark:border-[#223A2C] text-[#0C1C12] dark:text-[#ECFDF4] rounded-xl text-xs font-semibold hover:bg-[#FAFDFB] dark:hover:bg-[#15261D] transition-colors cursor-pointer whitespace-nowrap"
              >
                <Receipt className="w-4 h-4 text-[#0D6E47] dark:text-[#34D399]" />
                {event.status === 'COMPLETED' ? 'View Expense Settlement' : 'Log Event Expenses'}
              </button>
              {event.status !== 'COMPLETED' && (
                <button
                  onClick={() => setShowClosingModal(true)}
                  disabled={runningReport}
                  className="flex items-center justify-center gap-1.5 min-h-[40px] px-4 py-2 bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:hover:bg-[#059669] text-white dark:text-[#04120B] rounded-xl text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  {runningReport ? 'Closing...' : 'Close Event & Settle'}
                </button>
              )}
              <button
                onClick={handleGenerateReportOnly}
                disabled={runningReport}
                className="flex items-center justify-center gap-1.5 min-h-[40px] px-4 py-2 border border-[#0D6E47] dark:border-[#34D399] text-[#0D6E47] dark:text-[#34D399] rounded-xl text-xs font-medium hover:bg-[#F0F7F2] dark:hover:bg-[#15261D] transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
              >
                <Sparkles className="w-4 h-4" />
                {runningReport ? 'Analyzing...' : 'Generate AI Report'}
              </button>
              <button
                type="button"
                onClick={handleSyncEventToDrive}
                disabled={syncingEventDrive}
                className="flex items-center justify-center gap-1.5 min-h-[40px] px-4 py-2 border border-[#D7E2D8] dark:border-[#223A2C] text-[#0C1C12] dark:text-[#ECFDF4] rounded-xl text-xs font-semibold hover:bg-[#FAFDFB] dark:hover:bg-[#15261D] transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
              >
                <Cloud className="w-4 h-4 text-[#0D6E47] dark:text-[#34D399]" />
                {syncingEventDrive ? 'Syncing Drive...' : 'Sync Event to Drive'}
              </button>
            </div>
          )}
        </div>

        {(statusMsg || eventDriveLinks || mailFallbackInfo) && (
          <div className="p-3 rounded-xl bg-[#F0F7F2] dark:bg-[#13291E] border border-[#BBF7D0] dark:border-[#1F3D2C] text-xs text-[#0D6E47] dark:text-[#34D399] flex flex-wrap items-center justify-between gap-2">
            <span>{statusMsg || mailFallbackInfo?.message || 'Google Drive folder updated.'}</span>
            <div className="flex flex-wrap items-center gap-2">
              {eventDriveLinks?.folderUrl && (
                <a
                  href={eventDriveLinks.folderUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#0D6E47] text-white rounded-lg font-semibold"
                >
                  <ExternalLink className="w-3 h-3" />
                  Open Event Drive Folder
                </a>
              )}
              {eventDriveLinks?.sheetUrl && (
                <a
                  href={eventDriveLinks.sheetUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-1 border border-[#0D6E47] text-[#0D6E47] dark:text-[#34D399] rounded-lg font-semibold"
                >
                  <FileSpreadsheet className="w-3 h-3" />
                  Event Data Sheet
                </a>
              )}
              {mailFallbackInfo?.mailtoHref && (
                <a
                  href={mailFallbackInfo.mailtoHref}
                  className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#0D6E47] text-white rounded-lg font-semibold"
                >
                  <Mail className="w-3 h-3" />
                  Open in Mail App
                </a>
              )}
            </div>
          </div>
        )}
        {error && (
          <div className="p-3 rounded-xl bg-[#FEF2F2] dark:bg-[#2A1215] border border-[#FECACA] dark:border-[#7F1D1D] text-xs text-[#991B1B] dark:text-[#FCA5A5]">
            {error}
          </div>
        )}

        {/* Clean 5-metric summary row */}
        <div className={`grid grid-cols-2 ${canManageEvents ? 'sm:grid-cols-6' : 'sm:grid-cols-5'} gap-4 pt-4 border-t border-[#D7E2D8] dark:border-[#1F3528] text-xs`}>
          <div>
            <div className="text-[#425B4B] dark:text-[#A6C0B0]">Team Allotted</div>
            <div className="text-lg font-bold font-mono tabular-nums text-[#0C1C12] dark:text-[#ECFDF4]">{memberRoster.length}</div>
          </div>
          <div>
            <div className="text-[#425B4B] dark:text-[#A6C0B0]">
              {canManageEvents ? 'Attendance Logs' : 'My Attendance Logs'}
            </div>
            <div className="text-lg font-bold font-mono tabular-nums text-[#0C1C12] dark:text-[#ECFDF4]">
              {canManageEvents
                ? attendance.length
                : attendance.filter((a: EventAttendanceItem) =>
                    isCurrentUserRosterMember({ memberName: a.memberName })
                  ).length}
            </div>
          </div>
          <div>
            <div className="text-[#425B4B] dark:text-[#A6C0B0]">Footfall / Samples</div>
            <div className="text-lg font-bold font-mono tabular-nums text-[#0C1C12] dark:text-[#ECFDF4]">
              {event.actualFootfall} / {event.samplesDistributed}
            </div>
          </div>
          <div>
            <div className="text-[#425B4B] dark:text-[#A6C0B0]">Total Revenue</div>
            <div className="text-lg font-bold font-mono tabular-nums text-[#0C1C12] dark:text-[#ECFDF4]">
              INR {totalRevenue.toLocaleString('en-IN')}
            </div>
          </div>
          <div>
            <div className="text-[#425B4B] dark:text-[#A6C0B0]">Feedback / Media</div>
            <div className="text-lg font-bold font-mono tabular-nums text-[#0C1C12] dark:text-[#ECFDF4]">
              {feedback.length} / {media.length}
            </div>
          </div>
          {canManageEvents && (
            <div>
              <div className="text-[#425B4B] dark:text-[#A6C0B0]">Spend / Budget</div>
              <div className="text-lg font-bold font-mono tabular-nums text-[#0D6E47] dark:text-[#34D399]">
                INR {settledDirectExpenseTotal.toLocaleString('en-IN')}
                {Number(event.eventBudget || 0) > 0 && (
                  <span className="text-[11px] font-normal text-[#617869] dark:text-[#7C9887]">
                    {' '}/ {Number(event.eventBudget).toLocaleString('en-IN')}
                  </span>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Quick Scheduled Event Self Check-In Banner */}
      {(() => {
        const myRosterMatch = visibleAttendanceRoster.find((m) => isCurrentUserRosterMember(m));
        const myDayRec = dayAttendance.find((a) =>
          isCurrentUserRosterMember({ memberName: a.memberName })
        );
        const targetMemberName = myDayRec?.memberName || myRosterMatch?.memberName || currentUser.name || 'Field Member';
        const targetRole = myDayRec?.roleInEvent || myRosterMatch?.roleInEvent || (canManageEvents ? 'Field Executive' : 'Intern');
        const isSelfSaving = savingMemberKey === `${activeDay}::${targetMemberName}`;
        const clearInAddress = myDayRec
          ? formatGeoDisplayAddress({
              address: myDayRec.checkInAddress,
              locationLabel: myDayRec.checkInLocationLabel,
              lat: myDayRec.checkInLat,
              lng: myDayRec.checkInLng,
            })
          : '';
        const scheduledVenue = event.venueName && event.venueName !== event.location
          ? `${event.venueName}, ${event.location}`
          : event.location;

        return (
          <div className="bg-[#F8FCF9] dark:bg-[#112118] border border-[#BBF7D0] dark:border-[#1F3D2C] rounded-2xl p-4 sm:p-5 space-y-3 text-xs">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 font-display text-sm font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                    <LocateFixed className="w-4 h-4 text-[#0D6E47] dark:text-[#34D399] shrink-0" />
                    Check In at Scheduled Event · {activeDay} ({dayDates[activeDay]})
                  </span>
                  {myDayRec?.checkInTime && (
                    <span className="px-2 py-0.5 rounded-md border border-[#BBF7D0] dark:border-[#1F3D2C] bg-[#DCFCE7] dark:bg-[#13291E] text-[#0D6E47] dark:text-[#34D399] font-mono text-[11px] font-semibold">
                      Checked In {myDayRec.checkInTime}
                      {myDayRec.checkOutTime ? ` · Out ${myDayRec.checkOutTime}` : ''}
                    </span>
                  )}
                </div>
                <div className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0] break-words">
                  Scheduled Venue: <strong className="text-[#0C1C12] dark:text-[#ECFDF4]">{scheduledVenue}</strong>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <div className="flex items-center gap-1 p-1 rounded-xl bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#223A2C]">
                  {eventDaysList.map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setActiveDay(d)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer ${
                        activeDay === d
                          ? 'bg-[#0D6E47] dark:bg-[#10B981] text-white dark:text-[#04120B]'
                          : 'text-[#425B4B] dark:text-[#A6C0B0]'
                      }`}
                    >
                      {d.slice(0, 3)}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  disabled={isSelfSaving}
                  onClick={() => handleSaveMemberAttendance(targetMemberName, targetRole, myDayRec, 'checkIn')}
                  className="min-h-[42px] px-4 py-2 bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:hover:bg-[#059669] text-white dark:text-[#04120B] rounded-xl font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 whitespace-nowrap"
                >
                  {isSelfSaving ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                      <span>Capturing Address...</span>
                    </>
                  ) : (
                    <>
                      <LocateFixed className="w-4 h-4 shrink-0" />
                      <span>{myDayRec?.checkInTime ? 'Re-Capture Check-In Address' : 'Check In Here (Capture Address)'}</span>
                    </>
                  )}
                </button>
                {myDayRec?.checkInTime && (
                  <button
                    type="button"
                    disabled={isSelfSaving}
                    onClick={() => handleSaveMemberAttendance(targetMemberName, targetRole, myDayRec, 'checkOut')}
                    className="min-h-[42px] px-3.5 py-2 border border-[#0D6E47] dark:border-[#34D399] bg-white dark:bg-[#0F1C15] text-[#0D6E47] dark:text-[#34D399] hover:bg-[#F0F7F2] dark:hover:bg-[#15261D] rounded-xl font-semibold cursor-pointer disabled:opacity-60 whitespace-nowrap"
                  >
                    {isSelfSaving ? '...' : 'Check Out'}
                  </button>
                )}
              </div>
            </div>

            {clearInAddress && (
              <div className="pt-2.5 border-t border-[#D7E2D8] dark:border-[#1F3528] flex flex-wrap items-start justify-between gap-2 text-[11px]">
                <div className="flex items-start gap-1.5 text-[#0C1C12] dark:text-[#ECFDF4] min-w-0 flex-1">
                  <Navigation className="w-3.5 h-3.5 text-[#0D6E47] dark:text-[#34D399] mt-0.5 shrink-0" />
                  <div className="space-y-0.5 min-w-0">
                    <div className="font-medium break-words leading-snug">{clearInAddress}</div>
                    {myDayRec?.checkInLat != null && myDayRec?.checkInLng != null && (
                      <div className="font-mono text-[10px] text-[#617869] dark:text-[#86A392]">
                        GPS: {formatShortCoords(myDayRec.checkInLat, myDayRec.checkInLng)}
                        {myDayRec.checkInAccuracyM ? ` · ±${myDayRec.checkInAccuracyM}m` : ''}
                      </div>
                    )}
                  </div>
                </div>
                {myDayRec?.checkInLat != null && myDayRec?.checkInLng != null && (
                  <a
                    href={formatMapsPinUrl(myDayRec.checkInLat, myDayRec.checkInLng)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#BBF7D0] dark:border-[#1F3D2C] bg-white dark:bg-[#0F1C15] text-[#0D6E47] dark:text-[#34D399] font-semibold hover:underline shrink-0"
                  >
                    <span>Open Map Pin</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
            )}
          </div>
        );
      })()}

      {/* Single-Line Workflow Tabs */}
      <div className="border-b border-[#D7E2D8] dark:border-[#1F3528] overflow-x-auto">
        <div className="flex items-center gap-4 sm:gap-6 text-xs font-medium min-w-max">
          {[
            { id: 'overview', label: '1. Attendance & Photos' },
            { id: 'feedback', label: `2. Feedback (${feedback.length})` },
            { id: 'sales', label: `3. Sales, Coupons & App (${sales.length + coupons.length + recharges.length})` },
            { id: 'leads', label: `4. Collecting Lead (${leads.length})` },
            { id: 'media', label: `5. Media (${media.length})` },
            { id: 'competitors', label: `6. Competitors (${competitors.length})` },
            ...(canManageEvents
              ? [
                  { id: 'settlement', label: '7. Budget & Closing Settlement' },
                  { id: 'report', label: `8. AI Report (${reports.length})` },
                ]
              : []),
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id as any)}
              className={`min-h-[42px] pb-2.5 pt-1 border-b-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                tab === t.id
                  ? 'border-[#0D6E47] dark:border-[#34D399] text-[#0D6E47] dark:text-[#34D399] font-semibold'
                  : 'border-transparent text-[#425B4B] dark:text-[#A6C0B0] hover:text-[#0C1C12] dark:hover:text-[#ECFDF4]'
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
            <div className="flex items-center gap-1 p-1 bg-[#E8F0E9] dark:bg-[#122219] rounded-xl w-fit">
              {eventDaysList.map((day) => {
                const isActive = activeDay === day;
                return (
                  <button
                    key={day}
                    type="button"
                    onClick={() => setActiveDay(day)}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      isActive
                        ? 'bg-white dark:bg-[#1B3124] text-[#0D6E47] dark:text-[#34D399] shadow-xs font-semibold'
                        : 'text-[#425B4B] dark:text-[#A6C0B0] hover:text-[#0C1C12] dark:hover:text-[#ECFDF4]'
                    }`}
                  >
                    {day} · <span className="font-mono tabular-nums">{dayDates[day].slice(5)}</span>
                  </button>
                );
              })}
            </div>
            <div className="text-xs text-[#425B4B] dark:text-[#A6C0B0] font-mono tabular-nums">
              {canManageEvents
                ? `${dayAttendance.filter((a) => a.status === 'Present' || a.status === 'Late').length}/${memberRoster.length} checked in`
                : dayAttendance.some(
                    (a) =>
                      isCurrentUserRosterMember({ memberName: a.memberName }) &&
                      (a.status === 'Present' || a.status === 'Late')
                  )
                ? 'Checked in today'
                : 'Not checked in yet'}
              {' · '}
              {dayPhotos.length} photo(s) on {activeDay}
            </div>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 items-start">
            {/* Team / Self Attendance Table */}
            <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl overflow-hidden text-xs">
              <div className="px-5 py-4 border-b border-[#D7E2D8] dark:border-[#1F3528] flex items-center justify-between">
                <h3 className="font-display text-sm font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                  {canManageEvents ? 'Team Attendance' : 'My Attendance'} · {activeDay} ({dayDates[activeDay]})
                </h3>
              </div>

              {/* Mobile Attendance Cards */}
              <div className="md:hidden divide-y divide-[#D7E2D8] dark:divide-[#1F3528]">
                {visibleAttendanceRoster.map((member) => {
                  const existingRecord = dayAttendance.find(
                    (a) => a.memberName.trim().toLowerCase() === member.memberName.trim().toLowerCase()
                  );
                  const key = `${activeDay}::${member.memberName}`;
                  const draft = attDrafts[key] || {
                    status: existingRecord?.status || 'Pending',
                    checkInTime: existingRecord?.checkInTime || event.startTime || '06:30',
                    checkOutTime: existingRecord?.checkOutTime || '',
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
                        isSelected ? 'bg-[#F0F7F2] dark:bg-[#13291E]' : ''
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 font-semibold text-sm text-[#0C1C12] dark:text-[#ECFDF4]">
                            <span className={isSelected ? 'text-[#0D6E47] dark:text-[#34D399]' : ''}>{member.memberName}</span>
                            <ChevronRight
                              className={`w-4 h-4 transition-transform ${
                                isSelected ? 'text-[#0D6E47] dark:text-[#34D399] rotate-90' : 'text-[#617869] dark:text-[#7C9887]'
                              }`}
                            />
                          </div>
                          <div className="text-[11px] text-[#617869] dark:text-[#7C9887]">
                            {member.roleInEvent}
                            {member.memberTier && (
                              <span>
                                {' · '}
                                {member.memberTier === 'Full-Timer' ? 'Marketing Executive' : 'Intern'}
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="text-[11px] font-mono tabular-nums text-[#425B4B] dark:text-[#A6C0B0] text-right shrink-0">
                          {previewStats.daysPresent}/{eventDaysList.length}d · {previewStats.memberFeedback.length} fb · INR{' '}
                          {previewStats.salesRevenue.toLocaleString('en-IN')}
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-2" onClick={(e) => e.stopPropagation()}>
                        <select
                          value={draft.status}
                          onChange={(e) =>
                            setAttDrafts((prev) => ({
                              ...prev,
                              [key]: { ...draft, status: e.target.value as any },
                            }))
                          }
                          className="min-h-[40px] px-2 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] text-xs focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
                        >
                          <option value="Pending">Pending</option>
                          <option value="Present">Present</option>
                          <option value="Late">Late</option>
                          <option value="Absent">Absent</option>
                        </select>
                        <div className="min-h-[40px] flex flex-col justify-center border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl px-2 py-1 bg-[#FAFDFB] dark:bg-[#122219]">
                          <span className="text-[9px] uppercase text-[#617869] dark:text-[#7C9887] leading-none">In</span>
                          <input
                            type="time"
                            value={draft.checkInTime}
                            onChange={(e) =>
                              setAttDrafts((prev) => ({
                                ...prev,
                                [key]: { ...draft, checkInTime: e.target.value },
                              }))
                            }
                            className="bg-transparent font-mono text-xs text-[#0C1C12] dark:text-[#ECFDF4] w-full focus:outline-none"
                          />
                        </div>
                        <div className="min-h-[40px] flex flex-col justify-center border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl px-2 py-1 bg-[#FAFDFB] dark:bg-[#122219]">
                          <span className="text-[9px] uppercase text-[#617869] dark:text-[#7C9887] leading-none">Out</span>
                          <input
                            type="time"
                            value={draft.checkOutTime}
                            onChange={(e) =>
                              setAttDrafts((prev) => ({
                                ...prev,
                                [key]: { ...draft, checkOutTime: e.target.value },
                              }))
                            }
                            className="bg-transparent font-mono text-xs text-[#0C1C12] dark:text-[#ECFDF4] w-full focus:outline-none"
                          />
                        </div>
                      </div>

                      {existingRecord &&
                        (existingRecord.checkInAddress || existingRecord.checkInLocationLabel || existingRecord.checkInLat != null) && (
                          <div
                            className="flex flex-col gap-1.5 text-[11px]"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {(() => {
                              const addrText = formatGeoDisplayAddress({
                                address: existingRecord.checkInAddress,
                                locationLabel: existingRecord.checkInLocationLabel,
                                lat: existingRecord.checkInLat,
                                lng: existingRecord.checkInLng,
                              });
                              if (existingRecord.checkInLat != null && existingRecord.checkInLng != null) {
                                return (
                                  <a
                                    href={formatMapsPinUrl(existingRecord.checkInLat, existingRecord.checkInLng)}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-start gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#F0F7F2] dark:bg-[#13291E] border border-[#BBF7D0] dark:border-[#1F3D2C] text-[#0D6E47] dark:text-[#34D399] font-medium hover:underline"
                                  >
                                    <MapPin className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                                    <span className="break-words leading-snug">{addrText}</span>
                                    <ExternalLink className="w-3 h-3 mt-0.5 shrink-0" />
                                  </a>
                                );
                              }
                              return (
                                <span className="inline-flex items-start gap-1 text-[#425B4B] dark:text-[#A6C0B0]">
                                  <MapPin className="w-3 h-3 mt-0.5 shrink-0" />
                                  <span className="break-words leading-snug">{addrText}</span>
                                </span>
                              );
                            })()}
                            {existingRecord.checkOutLat != null && existingRecord.checkOutLng != null && (
                              <a
                                href={formatMapsPinUrl(existingRecord.checkOutLat, existingRecord.checkOutLng)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-start gap-1 text-[#425B4B] dark:text-[#A6C0B0] hover:underline"
                              >
                                <MapPin className="w-3 h-3 mt-0.5 shrink-0" />
                                <span className="break-words leading-snug">
                                  Out: {formatGeoDisplayAddress({
                                    address: existingRecord.checkOutLocationLabel,
                                    locationLabel: existingRecord.checkOutLocationLabel,
                                    lat: existingRecord.checkOutLat,
                                    lng: existingRecord.checkOutLng,
                                  })}
                                </span>
                              </a>
                            )}
                          </div>
                        )}

                      <div className="grid grid-cols-3 gap-2" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          disabled={isSaving}
                          onClick={() => handleSaveMemberAttendance(member.memberName, member.roleInEvent, existingRecord, 'checkIn')}
                          className="min-h-[40px] px-2.5 py-2 bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:hover:bg-[#059669] text-white dark:text-[#04120B] rounded-xl font-semibold cursor-pointer disabled:opacity-50"
                        >
                          {isSaving ? '...' : 'Check In'}
                        </button>
                        <button
                          type="button"
                          disabled={isSaving}
                          onClick={() => handleSaveMemberAttendance(member.memberName, member.roleInEvent, existingRecord, 'checkOut')}
                          className="min-h-[40px] px-2.5 py-2 border border-[#0D6E47] dark:border-[#34D399] text-[#0D6E47] dark:text-[#34D399] bg-white dark:bg-[#0F1C15] rounded-xl font-semibold hover:bg-[#F0F7F2] dark:hover:bg-[#15261D] cursor-pointer disabled:opacity-50"
                        >
                          {isSaving ? '...' : 'Check Out'}
                        </button>
                        <button
                          type="button"
                          disabled={isSaving}
                          onClick={() => handleSaveMemberAttendance(member.memberName, member.roleInEvent, existingRecord, 'save')}
                          className="min-h-[40px] px-2.5 py-2 border border-[#D7E2D8] dark:border-[#223A2C] bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] rounded-xl font-medium hover:bg-[#FAFDFB] dark:hover:bg-[#15261D] cursor-pointer disabled:opacity-50"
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
                  <thead className="bg-[#FAFDFB] dark:bg-[#122219] text-[#425B4B] dark:text-[#A6C0B0] border-b border-[#D7E2D8] dark:border-[#1F3528]">
                    <tr>
                      <th className="py-2.5 px-4 font-medium">Member</th>
                      <th className="py-2.5 px-3 font-medium">Status</th>
                      <th className="py-2.5 px-3 font-medium">Check In</th>
                      <th className="py-2.5 px-3 font-medium">Check Out</th>
                      <th className="py-2.5 px-4 font-medium text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#D7E2D8] dark:divide-[#1F3528]">
                    {visibleAttendanceRoster.map((member) => {
                      const existingRecord = dayAttendance.find(
                        (a) => a.memberName.trim().toLowerCase() === member.memberName.trim().toLowerCase()
                      );
                      const key = `${activeDay}::${member.memberName}`;
                      const draft = attDrafts[key] || {
                        status: existingRecord?.status || 'Pending',
                        checkInTime: existingRecord?.checkInTime || event.startTime || '06:30',
                        checkOutTime: existingRecord?.checkOutTime || '',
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
                            isSelected ? 'bg-[#F0F7F2] dark:bg-[#13291E]' : 'hover:bg-[#FAFDFB] dark:hover:bg-[#15261D]'
                          }`}
                        >
                          <td className="py-2.5 px-4">
                            <div className="flex items-center gap-1.5 font-medium text-[#0C1C12] dark:text-[#ECFDF4]">
                              <span className={isSelected ? 'text-[#0D6E47] dark:text-[#34D399] font-semibold' : ''}>
                                {member.memberName}
                              </span>
                              <ChevronRight
                                className={`w-3.5 h-3.5 transition-transform ${
                                  isSelected ? 'text-[#0D6E47] dark:text-[#34D399] rotate-90' : 'text-[#617869] dark:text-[#7C9887]'
                                }`}
                              />
                            </div>
                            <div className="text-[11px] text-[#617869] dark:text-[#7C9887]">
                              {member.roleInEvent}
                              {member.memberTier && (
                                <span>
                                  {' · '}
                                  {member.memberTier === 'Full-Timer' ? 'Marketing Executive' : 'Intern'}
                                </span>
                              )}
                            </div>
                            <div className="mt-0.5 text-[10px] font-mono tabular-nums text-[#425B4B] dark:text-[#A6C0B0]">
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
                              className="px-2 py-1.5 border border-[#D7E2D8] dark:border-[#223A2C] rounded-lg bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] text-xs focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
                            >
                              <option value="Pending">Pending</option>
                              <option value="Present">Present</option>
                              <option value="Late">Late</option>
                              <option value="Absent">Absent</option>
                            </select>
                          </td>
                          <td className="py-2.5 px-3" onClick={(e) => e.stopPropagation()}>
                            <div className="space-y-1">
                              <div className="inline-flex items-center gap-1 border border-[#D7E2D8] dark:border-[#223A2C] rounded-lg px-2 py-1 bg-[#FAFDFB] dark:bg-[#122219]">
                                <Clock className="w-3 h-3 text-[#617869] dark:text-[#7C9887]" />
                                <input
                                  type="time"
                                  value={draft.checkInTime}
                                  onChange={(e) =>
                                    setAttDrafts((prev) => ({
                                      ...prev,
                                      [key]: { ...draft, checkInTime: e.target.value },
                                    }))
                                  }
                                  className="bg-transparent font-mono text-xs text-[#0C1C12] dark:text-[#ECFDF4] focus:outline-none"
                                />
                              </div>
                              {existingRecord &&
                                (existingRecord.checkInAddress || existingRecord.checkInLocationLabel || existingRecord.checkInLat != null) && (
                                  <div className="text-[11px] max-w-[240px]">
                                    {(() => {
                                      const addrText = formatGeoDisplayAddress({
                                        address: existingRecord.checkInAddress,
                                        locationLabel: existingRecord.checkInLocationLabel,
                                        lat: existingRecord.checkInLat,
                                        lng: existingRecord.checkInLng,
                                      });
                                      if (existingRecord.checkInLat != null && existingRecord.checkInLng != null) {
                                        return (
                                          <a
                                            href={formatMapsPinUrl(existingRecord.checkInLat, existingRecord.checkInLng)}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            title={addrText}
                                            className="inline-flex items-start gap-1 text-[#0D6E47] dark:text-[#34D399] hover:underline"
                                          >
                                            <MapPin className="w-3 h-3 mt-0.5 shrink-0" />
                                            <span className="break-words leading-snug">{addrText}</span>
                                          </a>
                                        );
                                      }
                                      return (
                                        <span className="inline-flex items-start gap-1 text-[#617869] dark:text-[#7C9887]">
                                          <MapPin className="w-3 h-3 mt-0.5 shrink-0" />
                                          <span className="break-words leading-snug">{addrText}</span>
                                        </span>
                                      );
                                    })()}
                                  </div>
                                )}
                            </div>
                          </td>
                          <td className="py-2.5 px-3" onClick={(e) => e.stopPropagation()}>
                            <div className="space-y-1">
                              <div className="inline-flex items-center gap-1 border border-[#D7E2D8] dark:border-[#223A2C] rounded-lg px-2 py-1 bg-[#FAFDFB] dark:bg-[#122219]">
                                <Clock className="w-3 h-3 text-[#617869] dark:text-[#7C9887]" />
                                <input
                                  type="time"
                                  value={draft.checkOutTime}
                                  onChange={(e) =>
                                    setAttDrafts((prev) => ({
                                      ...prev,
                                      [key]: { ...draft, checkOutTime: e.target.value },
                                    }))
                                  }
                                  className="bg-transparent font-mono text-xs text-[#0C1C12] dark:text-[#ECFDF4] focus:outline-none"
                                />
                              </div>
                              {existingRecord &&
                                (existingRecord.checkOutLocationLabel || existingRecord.checkOutLat != null) && (
                                  <div className="text-[10px]">
                                    {existingRecord.checkOutLat != null && existingRecord.checkOutLng != null ? (
                                      <a
                                        href={formatMapsPinUrl(existingRecord.checkOutLat, existingRecord.checkOutLng)}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-1 text-[#425B4B] dark:text-[#A6C0B0] hover:underline"
                                      >
                                        <MapPin className="w-3 h-3 shrink-0" />
                                        <span className="truncate max-w-[150px]">
                                          {existingRecord.checkOutLocationLabel ||
                                            formatShortCoords(existingRecord.checkOutLat, existingRecord.checkOutLng)}
                                        </span>
                                      </a>
                                    ) : (
                                      <span className="inline-flex items-center gap-1 text-[#617869] dark:text-[#7C9887]">
                                        <MapPin className="w-3 h-3 shrink-0" />
                                        <span className="truncate max-w-[150px]">
                                          {existingRecord.checkOutLocationLabel}
                                        </span>
                                      </span>
                                    )}
                                  </div>
                                )}
                            </div>
                          </td>
                          <td
                            className="py-2.5 px-4 text-right whitespace-nowrap space-x-1.5"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              disabled={isSaving}
                              onClick={() => handleSaveMemberAttendance(member.memberName, member.roleInEvent, existingRecord, 'checkIn')}
                              className="px-2.5 py-1.5 bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:hover:bg-[#059669] text-white dark:text-[#04120B] rounded-lg font-semibold cursor-pointer disabled:opacity-50"
                            >
                              {isSaving ? '...' : 'Check In'}
                            </button>
                            <button
                              type="button"
                              disabled={isSaving}
                              onClick={() => handleSaveMemberAttendance(member.memberName, member.roleInEvent, existingRecord, 'checkOut')}
                              className="px-2.5 py-1.5 border border-[#0D6E47] dark:border-[#34D399] text-[#0D6E47] dark:text-[#34D399] rounded-lg font-semibold hover:bg-[#F0F7F2] dark:hover:bg-[#15261D] cursor-pointer disabled:opacity-50"
                            >
                              {isSaving ? '...' : 'Check Out'}
                            </button>
                            <button
                              type="button"
                              disabled={isSaving}
                              onClick={() => handleSaveMemberAttendance(member.memberName, member.roleInEvent, existingRecord, 'save')}
                              className="px-2.5 py-1.5 border border-[#D7E2D8] dark:border-[#223A2C] text-[#0C1C12] dark:text-[#ECFDF4] rounded-lg font-medium hover:bg-[#FAFDFB] dark:hover:bg-[#15261D] cursor-pointer disabled:opacity-50"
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

              {canManageEvents && (
                <form onSubmit={handleAddEventMember} className="px-4 py-3 border-t border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219] flex flex-wrap gap-2">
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
                      className="flex-1 min-w-[200px] px-3 py-1.5 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#0F1C15] text-[#0C1C12] dark:text-[#ECFDF4] text-xs focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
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
                      className="flex-1 min-w-[140px] px-3 py-1.5 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#0F1C15] text-[#0C1C12] dark:text-[#ECFDF4] placeholder:text-[#617869] dark:placeholder:text-[#7C9887] focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
                    />
                  )}
                  <input
                    value={newMemberRole}
                    onChange={(e) => setNewMemberRole(e.target.value)}
                    placeholder="Role"
                    className="w-32 px-3 py-1.5 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#0F1C15] text-[#0C1C12] dark:text-[#ECFDF4] placeholder:text-[#617869] dark:placeholder:text-[#7C9887] focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
                  />
                  <button
                    type="submit"
                    disabled={!selectedRosterId && !newMemberName.trim()}
                    className="px-3 py-1.5 border border-[#0D6E47] dark:border-[#34D399] text-[#0D6E47] dark:text-[#34D399] rounded-xl font-medium hover:bg-[#F0F7F2] dark:hover:bg-[#15261D] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                  >
                    Add &amp; Check In
                  </button>
                </form>
              )}
            </div>

            {/* Stall & Group Photo Capture */}
            <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl overflow-hidden text-xs">
              <div className="px-5 py-4 border-b border-[#D7E2D8] dark:border-[#1F3528] flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-display text-sm font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                  Stall &amp; Group Photos · {activeDay}
                </h3>
                <div className="flex flex-wrap items-center gap-2">
                  {dayPhotos.some((m: any) => m.mediaType === 'image' && !m.aiAnalysis?.summary) && (
                    <button
                      type="button"
                      onClick={() => handleAnalyzePendingMedia(dayPhotos)}
                      disabled={batchAnalyzingMedia}
                      className="flex items-center gap-1 px-2.5 py-1.5 bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:hover:bg-[#059669] text-white dark:text-[#04120B] rounded-lg text-[11px] font-semibold disabled:opacity-50 cursor-pointer whitespace-nowrap"
                    >
                      <Sparkles className="w-3 h-3" />
                      {batchAnalyzingMedia
                        ? (batchAnalyzeProgress || 'Analyzing...')
                        : `Analyze Pending (${dayPhotos.filter((m: any) => m.mediaType === 'image' && !m.aiAnalysis?.summary).length})`}
                    </button>
                  )}
                  <div className="flex items-center gap-1 p-1 bg-[#E8F0E9] dark:bg-[#122219] rounded-xl">
                    {(['Stall Photo', 'Group Photo'] as const).map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setDayPhotoCategory(cat)}
                        className={`px-2.5 py-1 rounded-lg text-xs font-medium cursor-pointer whitespace-nowrap transition-colors ${
                          dayPhotoCategory === cat
                            ? 'bg-white dark:bg-[#1B3124] text-[#0D6E47] dark:text-[#34D399] shadow-xs font-semibold'
                            : 'text-[#425B4B] dark:text-[#A6C0B0]'
                        }`}
                      >
                        {cat}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <form onSubmit={handleUploadDayPhotos} className="px-5 py-3.5 border-b border-[#D7E2D8] dark:border-[#1F3528] flex flex-wrap items-center gap-2">
                <input
                  type="file"
                  multiple
                  accept="image/*"
                  capture="environment"
                  onChange={(e) => setDayPhotoFiles(Array.from(e.target.files || []))}
                  className="flex-1 min-w-[180px] text-xs text-[#425B4B] dark:text-[#A6C0B0] file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border file:border-[#D7E2D8] dark:file:border-[#223A2C] file:bg-[#FAFDFB] dark:file:bg-[#15261D] file:text-[#0C1C12] dark:file:text-[#ECFDF4] file:text-xs file:font-medium"
                />
                <button
                  type="submit"
                  disabled={uploadingDayPhotos || dayPhotoFiles.length === 0}
                  className="flex items-center gap-1.5 px-3.5 py-2 bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:hover:bg-[#059669] text-white dark:text-[#04120B] rounded-xl font-semibold disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  <Upload className="w-3.5 h-3.5" />
                  {uploadingDayPhotos ? 'Uploading & Analyzing...' : `Upload ${dayPhotoCategory}`}
                </button>
              </form>

              <div className="p-5">
                {dayPhotos.length === 0 ? (
                  <div className="py-8 text-center text-[#425B4B] dark:text-[#A6C0B0] space-y-2">
                    <Camera className="w-6 h-6 text-[#617869] dark:text-[#7C9887] mx-auto" />
                    <p>No Stall Photo or Group Photo uploaded for {activeDay} yet.</p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {dayPhotos.map((m: any) => (
                      <div key={m.id} className="border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl overflow-hidden bg-[#FAFDFB] dark:bg-[#122219] flex flex-col">
                        {m.mediaType === 'video' ? (
                          <video src={m.fileUrl} controls className="w-full h-36 object-cover bg-[#E8F0E9] dark:bg-[#0B1610]" />
                        ) : (
                          <DriveMediaImg
                            fileUrl={m.fileUrl}
                            alt={m.fileName}
                            driveFileId={m.driveFileId}
                            driveWebViewLink={m.driveWebViewLink}
                            className="w-full h-36 object-cover bg-[#E8F0E9] dark:bg-[#0B1610]"
                          />
                        )}
                        <div className="p-2.5 space-y-1.5 flex-1 flex flex-col justify-between">
                          <div className="flex items-center justify-between gap-2 text-[11px]">
                            <span className="font-medium text-[#0C1C12] dark:text-[#ECFDF4]">{m.category}</span>
                            <div className="flex items-center gap-2 shrink-0">
                              {m.driveWebViewLink && (
                                <a
                                  href={m.driveWebViewLink}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-0.5 text-[#0D6E47] dark:text-[#34D399] font-medium hover:underline"
                                >
                                  <Cloud className="w-3 h-3" />
                                  Drive
                                </a>
                              )}
                              <span className="text-[#617869] dark:text-[#7C9887]">{m.uploadedByName}</span>
                            </div>
                          </div>
                          {m.aiAnalysis?.summary ? (
                            <div className="space-y-1.5 text-[11px]">
                              <p className="text-[#0D6E47] dark:text-[#34D399] leading-snug">
                                {m.aiAnalysis.summary}
                              </p>
                              {Array.isArray(m.aiAnalysis.arrangementMistakes) && m.aiAnalysis.arrangementMistakes.length > 0 && (
                                <div className="p-1.5 rounded bg-[#FEF2F2] dark:bg-[#2A1215] border border-[#FECACA] dark:border-[#7F1D1D] text-[#991B1B] dark:text-[#FCA5A5]">
                                  <div className="font-semibold">Mistakes Flagged:</div>
                                  <ul className="list-disc pl-3.5">
                                    {m.aiAnalysis.arrangementMistakes.map((mistake: string, idx: number) => (
                                      <li key={idx}>{mistake}</li>
                                    ))}
                                  </ul>
                                </div>
                              )}
                              {m.aiAnalysis.attireCompliance && (
                                <div className="text-[#425B4B] dark:text-[#A6C0B0]">
                                  <span className="font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">Attire:</span> {m.aiAnalysis.attireCompliance}
                                  {m.aiAnalysis.tshirtCheck ? ` · T-Shirt: ${m.aiAnalysis.tshirtCheck}` : ''}
                                  {m.aiAnalysis.idCardCheck ? ` · ID: ${m.aiAnalysis.idCardCheck}` : ''}
                                  {m.aiAnalysis.footwearCheck ? ` · Shoes: ${m.aiAnalysis.footwearCheck}` : ''}
                                </div>
                              )}
                            </div>
                          ) : (
                            m.mediaType === 'image' && (
                              <button
                                type="button"
                                onClick={() => handleAnalyzeSingleMedia(m)}
                                disabled={analyzingMediaId === m.id || batchAnalyzingMedia}
                                className="w-full flex items-center justify-center gap-1 px-2 py-1.5 border border-[#0D6E47] dark:border-[#34D399] text-[#0D6E47] dark:text-[#34D399] rounded-lg text-[11px] font-medium hover:bg-[#F0F7F2] dark:hover:bg-[#15261D] disabled:opacity-50 cursor-pointer"
                              >
                                <Sparkles className="w-3 h-3" />
                                {analyzingMediaId === m.id ? 'Analyzing...' : 'Run AI Analysis'}
                              </button>
                            )
                          )}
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
              className="bg-white dark:bg-[#0F1C15] border-2 border-[#0D6E47]/30 dark:border-[#34D399]/30 rounded-2xl overflow-hidden text-xs shadow-xs"
            >
              <div className="px-5 py-4 bg-[#FAFDFB] dark:bg-[#122219] border-b border-[#D7E2D8] dark:border-[#1F3528] flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-[#0D6E47] dark:bg-[#10B981] text-white dark:text-[#04120B] flex items-center justify-center shrink-0">
                    <UserCheck className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h4 className="font-display text-sm font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
                        {selectedMemberProfile.member.memberName}
                      </h4>
                      <span className="px-2 py-0.5 rounded-md bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#223A2C] text-[11px] font-medium text-[#0D6E47] dark:text-[#34D399]">
                        {selectedMemberProfile.member.roleInEvent}
                      </span>
                      {selectedMemberProfile.member.memberTier && (
                        <span className="px-2 py-0.5 rounded-md bg-[#E8F0E9] dark:bg-[#15261D] text-[11px] font-medium text-[#425B4B] dark:text-[#A6C0B0]">
                          {selectedMemberProfile.member.memberTier === 'Full-Timer'
                            ? 'Marketing Executive'
                            : 'Intern'}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0] flex flex-wrap items-center gap-x-2 mt-0.5">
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
                  className="p-1.5 rounded-xl border border-[#D7E2D8] dark:border-[#223A2C] bg-white dark:bg-[#0F1C15] text-[#425B4B] dark:text-[#A6C0B0] hover:text-[#0C1C12] dark:hover:text-[#ECFDF4] hover:bg-[#FAFDFB] dark:hover:bg-[#15261D] cursor-pointer"
                  aria-label="Close member details"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 space-y-5">
                {/* 1. Multi-day Attendance Summary */}
                <div className="space-y-2">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-[#425B4B] dark:text-[#A6C0B0]">
                    Attendance Record ({eventDaysList.length} Days)
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {selectedMemberProfile.attByDay.map((d) => {
                      const badgeCls =
                        d.status === 'Present'
                          ? 'bg-[#DCFCE7] dark:bg-[#13291E] text-[#0D6E47] dark:text-[#34D399] border-[#BBF7D0] dark:border-[#1F3D2C]'
                          : d.status === 'Late'
                          ? 'bg-[#FEF3C7] dark:bg-[#241A08] text-[#92400E] dark:text-[#FDE68A] border-[#FDE68A] dark:border-[#92400E]'
                          : d.status === 'Absent'
                          ? 'bg-[#FEE2E2] dark:bg-[#2A1215] text-[#991B1B] dark:text-[#FCA5A5] border-[#FECACA] dark:border-[#7F1D1D]'
                          : 'bg-[#F3F4F6] dark:bg-[#15261D] text-[#425B4B] dark:text-[#A6C0B0] border-[#D7E2D8] dark:border-[#223A2C]';
                      return (
                        <div
                          key={d.day}
                          className="p-3 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219] space-y-1.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                              {d.day} <span className="font-mono text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">({d.date})</span>
                            </span>
                            <span className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold ${badgeCls}`}>
                              {d.status}
                            </span>
                          </div>
                          {d.record ? (
                            <div className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0] space-y-1">
                              <div className="font-mono tabular-nums">
                                In: {d.record.checkInTime || '--:--'}
                                {d.record.checkOutTime ? ` · Out: ${d.record.checkOutTime}` : ''}
                              </div>
                              {(d.record.checkInAddress || d.record.checkInLocationLabel || d.record.checkInLat != null) && (
                                <div>
                                  {(() => {
                                    const addrText = formatGeoDisplayAddress({
                                      address: d.record.checkInAddress,
                                      locationLabel: d.record.checkInLocationLabel,
                                      lat: d.record.checkInLat,
                                      lng: d.record.checkInLng,
                                    });
                                    if (d.record.checkInLat != null && d.record.checkInLng != null) {
                                      return (
                                        <a
                                          href={formatMapsPinUrl(d.record.checkInLat, d.record.checkInLng)}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="inline-flex items-start gap-1 text-[#0D6E47] dark:text-[#34D399] font-medium hover:underline"
                                        >
                                          <MapPin className="w-3 h-3 mt-0.5 shrink-0" />
                                          <span className="break-words leading-snug">{addrText}</span>
                                          <ExternalLink className="w-2.5 h-2.5 mt-0.5 shrink-0" />
                                        </a>
                                      );
                                    }
                                    return (
                                      <span className="inline-flex items-start gap-1">
                                        <MapPin className="w-3 h-3 mt-0.5 shrink-0" />
                                        <span className="break-words leading-snug">{addrText}</span>
                                      </span>
                                    );
                                  })()}
                                </div>
                              )}
                              {d.record.notes && <div className="text-[#0C1C12] dark:text-[#ECFDF4]">{d.record.notes}</div>}
                              {d.record.recordedByName && (
                                <div className="text-[10px] text-[#617869] dark:text-[#7C9887]">Logged by {d.record.recordedByName}</div>
                              )}
                            </div>
                          ) : (
                            <div className="text-[11px] text-[#617869] dark:text-[#7C9887]">Not checked in yet</div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* 2. Member Contribution KPI Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                  <div className="p-3 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219]">
                    <div className="flex items-center gap-1.5 text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">
                      <ShoppingBag className="w-3.5 h-3.5 text-[#0D6E47] dark:text-[#34D399]" />
                      Total Sales
                    </div>
                    <div className="mt-1 text-base font-bold font-mono tabular-nums text-[#0C1C12] dark:text-[#ECFDF4]">
                      INR {selectedMemberProfile.salesRevenue.toLocaleString('en-IN')}
                    </div>
                    <div className="text-[10px] text-[#617869] dark:text-[#7C9887] font-mono tabular-nums">
                      {selectedMemberProfile.unitsSold} units · {selectedMemberProfile.purchasersCount} buyers
                    </div>
                  </div>

                  <div className="p-3 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219]">
                    <div className="flex items-center gap-1.5 text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">
                      <MessageSquare className="w-3.5 h-3.5 text-[#0D6E47] dark:text-[#34D399]" />
                      Feedbacks Taken
                    </div>
                    <div className="mt-1 text-base font-bold font-mono tabular-nums text-[#0C1C12] dark:text-[#ECFDF4]">
                      {selectedMemberProfile.memberFeedback.length}
                    </div>
                    <div className="text-[10px] text-[#617869] dark:text-[#7C9887] font-mono tabular-nums">
                      {selectedMemberProfile.memberFeedback.filter((f: any) => f.sentiment === 'Positive').length} pos ·{' '}
                      {selectedMemberProfile.memberFeedback.filter((f: any) => f.sentiment === 'Negative').length} neg
                    </div>
                  </div>

                  <div className="p-3 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219]">
                    <div className="flex items-center gap-1.5 text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">
                      <Ticket className="w-3.5 h-3.5 text-[#0D6E47] dark:text-[#34D399]" />
                      Farm Coupons
                    </div>
                    <div className="mt-1 text-base font-bold font-mono tabular-nums text-[#0C1C12] dark:text-[#ECFDF4]">
                      {selectedMemberProfile.totalCouponsGiven}
                    </div>
                    <div className="text-[10px] text-[#617869] dark:text-[#7C9887] font-mono tabular-nums">
                      {selectedMemberProfile.memberCoupons.length} families
                    </div>
                  </div>

                  <div className="p-3 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219]">
                    <div className="flex items-center gap-1.5 text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">
                      <Smartphone className="w-3.5 h-3.5 text-[#0D6E47] dark:text-[#34D399]" />
                      App Recharges
                    </div>
                    <div className="mt-1 text-base font-bold font-mono tabular-nums text-[#0C1C12] dark:text-[#ECFDF4]">
                      INR {selectedMemberProfile.rechargeAmountTotal.toLocaleString('en-IN')}
                    </div>
                    <div className="text-[10px] text-[#617869] dark:text-[#7C9887] font-mono tabular-nums">
                      {selectedMemberProfile.appInstallsCount} installs · {selectedMemberProfile.rechargesCount} paid
                    </div>
                  </div>

                  <div className="p-3 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219]">
                    <div className="flex items-center gap-1.5 text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">
                      <Camera className="w-3.5 h-3.5 text-[#0D6E47] dark:text-[#34D399]" />
                      Media &amp; Trials
                    </div>
                    <div className="mt-1 text-base font-bold font-mono tabular-nums text-[#0C1C12] dark:text-[#ECFDF4]">
                      {selectedMemberProfile.memberMedia.length} / {selectedMemberProfile.trialsTotal}
                    </div>
                    <div className="text-[10px] text-[#617869] dark:text-[#7C9887] font-mono tabular-nums">
                      photos · {selectedMemberProfile.trialsConverted} converted
                    </div>
                  </div>

                  <div className="p-3 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219]">
                    <div className="flex items-center gap-1.5 text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">
                      <UserPlus className="w-3.5 h-3.5 text-[#0D6E47] dark:text-[#34D399]" />
                      Leads Taken
                    </div>
                    <div className="mt-1 text-base font-bold font-mono tabular-nums text-[#0C1C12] dark:text-[#ECFDF4]">
                      {selectedMemberProfile.memberLeads.length}
                    </div>
                    <div className="text-[10px] text-[#617869] dark:text-[#7C9887] font-mono tabular-nums">
                      {selectedMemberProfile.memberCompetitors.length} comp · {selectedMemberProfile.samplingUnits} sampling
                    </div>
                  </div>
                </div>

                {/* 3. Filter Tabs for Member Activity */}
                <div className="flex flex-wrap items-center gap-1.5 border-b border-[#D7E2D8] dark:border-[#1F3528] pb-3">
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
                      className={`px-3 py-1.5 rounded-xl text-xs font-medium cursor-pointer transition-colors ${
                        memberDetailTab === item.id
                          ? 'bg-[#0D6E47] dark:bg-[#10B981] text-white dark:text-[#04120B] font-semibold'
                          : 'bg-[#E8F0E9] dark:bg-[#122219] text-[#425B4B] dark:text-[#A6C0B0] hover:text-[#0C1C12] dark:hover:text-[#ECFDF4]'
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
                      <div className="font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                        Sales &amp; Sampling Records ({selectedMemberProfile.memberSales.length})
                      </div>
                      {selectedMemberProfile.memberSales.length === 0 ? (
                        <div className="p-3 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] text-[#617869] dark:text-[#7C9887]">
                          No sales or sampling records logged by {selectedMemberProfile.member.memberName}.
                        </div>
                      ) : (
                        <div className="border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl overflow-x-auto">
                          <table className="w-full text-left">
                            <thead className="bg-[#FAFDFB] dark:bg-[#122219] text-[#425B4B] dark:text-[#A6C0B0] border-b border-[#D7E2D8] dark:border-[#1F3528]">
                              <tr>
                                <th className="py-2 px-3 font-medium">Date</th>
                                <th className="py-2 px-3 font-medium">Product</th>
                                <th className="py-2 px-3 font-medium">Type</th>
                                <th className="py-2 px-3 font-medium text-right">Units</th>
                                <th className="py-2 px-3 font-medium text-right">Buyers</th>
                                <th className="py-2 px-3 font-medium text-right">Revenue</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[#D7E2D8] dark:divide-[#1F3528]">
                              {selectedMemberProfile.memberSales.map((s: any) => (
                                <tr key={s.id} className="hover:bg-[#FAFDFB] dark:hover:bg-[#15261D]">
                                  <td className="py-2 px-3 font-mono tabular-nums text-[#425B4B] dark:text-[#A6C0B0]">{s.salesDate}</td>
                                  <td className="py-2 px-3 font-medium text-[#0C1C12] dark:text-[#ECFDF4]">{s.productName}</td>
                                  <td className="py-2 px-3 capitalize text-[#425B4B] dark:text-[#A6C0B0]">
                                    {String(s.recordType || '').replace('_', ' ')}
                                  </td>
                                  <td className="py-2 px-3 text-right font-mono tabular-nums text-[#0C1C12] dark:text-[#ECFDF4]">{s.unitsSold}</td>
                                  <td className="py-2 px-3 text-right font-mono tabular-nums text-[#0C1C12] dark:text-[#ECFDF4]">{s.purchasersCount}</td>
                                  <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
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
                      <div className="font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                        Customer Feedbacks Collected ({selectedMemberProfile.memberFeedback.length})
                      </div>
                      {selectedMemberProfile.memberFeedback.length === 0 ? (
                        <div className="p-3 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] text-[#617869] dark:text-[#7C9887]">
                          No customer feedback entries logged by {selectedMemberProfile.member.memberName}.
                        </div>
                      ) : (
                        <div className="border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl divide-y divide-[#D7E2D8] dark:divide-[#1F3528]">
                          {selectedMemberProfile.memberFeedback.map((f: any) => (
                            <div key={f.id} className="p-3 space-y-1">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="font-medium text-[#0C1C12] dark:text-[#ECFDF4]">
                                  <span className="font-mono text-[#0D6E47] dark:text-[#34D399]">{f.feedbackCode}</span> · {f.product} ·{' '}
                                  {f.category}
                                </span>
                                <span className="text-[11px] font-medium text-[#425B4B] dark:text-[#A6C0B0]">
                                  {f.sentiment} · {f.severity} · {f.resolutionStatus}
                                </span>
                              </div>
                              <div className="text-[#0C1C12] dark:text-[#ECFDF4]">"{f.feedbackText}"</div>
                              <div className="text-[11px] text-[#617869] dark:text-[#7C9887]">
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
                        <div className="font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                          Farm Visit Coupons ({selectedMemberProfile.memberCoupons.length} ·{' '}
                          {selectedMemberProfile.totalCouponsGiven} coupons)
                        </div>
                        {selectedMemberProfile.memberCoupons.length === 0 ? (
                          <div className="p-3 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] text-[#617869] dark:text-[#7C9887]">
                            No farm visit coupons issued.
                          </div>
                        ) : (
                          <div className="border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl divide-y divide-[#D7E2D8] dark:divide-[#1F3528]">
                            {selectedMemberProfile.memberCoupons.map((c: any) => (
                              <div key={c.id} className="p-3 space-y-1">
                                <div className="flex items-center justify-between">
                                  <span className="font-medium text-[#0C1C12] dark:text-[#ECFDF4]">
                                    {c.customerName || 'Customer'} ({c.mobileMasked})
                                  </span>
                                  <span className="font-mono tabular-nums font-semibold text-[#0D6E47] dark:text-[#34D399]">
                                    {c.couponsCount} coupon(s)
                                  </span>
                                </div>
                                <div className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0] font-mono tabular-nums">
                                  Visit: {c.preferredVisitDate} · Issued: {c.issuedDate}
                                </div>
                                {c.notes && <div className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">{c.notes}</div>}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="space-y-2">
                        <div className="font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                          App Installs &amp; Recharges ({selectedMemberProfile.memberRecharges.length})
                        </div>
                        {selectedMemberProfile.memberRecharges.length === 0 ? (
                          <div className="p-3 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] text-[#617869] dark:text-[#7C9887]">
                            No app installs or recharges logged.
                          </div>
                        ) : (
                          <div className="border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl divide-y divide-[#D7E2D8] dark:divide-[#1F3528]">
                            {selectedMemberProfile.memberRecharges.map((r: any) => (
                              <div key={r.id} className="p-3 space-y-1">
                                <div className="flex items-center justify-between">
                                  <span className="font-medium text-[#0C1C12] dark:text-[#ECFDF4]">
                                    {r.customerName || 'App User'} {r.planType ? `· ${r.planType}` : ''}
                                  </span>
                                  <span className="font-mono tabular-nums font-semibold text-[#0D6E47] dark:text-[#34D399]">
                                    INR {Number(r.rechargeAmount || 0).toLocaleString('en-IN')}
                                  </span>
                                </div>
                                <div className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">
                                  {r.appInstalled ? 'App Installed' : 'Existing User'} ·{' '}
                                  {r.recharged ? 'Recharged' : 'Install Only'} ·{' '}
                                  <span className="font-mono tabular-nums">{r.rechargeDate}</span>
                                </div>
                                {r.notes && <div className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">{r.notes}</div>}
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
                        <div className="font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                          Photos &amp; Videos Uploaded ({selectedMemberProfile.memberMedia.length})
                        </div>
                        {selectedMemberProfile.memberMedia.length === 0 ? (
                          <div className="p-3 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] text-[#617869] dark:text-[#7C9887]">
                            No photos or videos uploaded by {selectedMemberProfile.member.memberName}.
                          </div>
                        ) : (
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                            {selectedMemberProfile.memberMedia.map((m: any) => (
                              <div key={m.id} className="border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl overflow-hidden bg-[#FAFDFB] dark:bg-[#122219]">
                                {m.mediaType === 'video' ? (
                                  <video src={m.fileUrl} controls className="w-full h-32 object-cover bg-[#E8F0E9] dark:bg-[#0B1610]" />
                                ) : (
                                  <DriveMediaImg
                                    fileUrl={m.fileUrl}
                                    alt={m.fileName}
                                    driveFileId={m.driveFileId}
                                    driveWebViewLink={m.driveWebViewLink}
                                    className="w-full h-32 object-cover bg-[#E8F0E9] dark:bg-[#0B1610]"
                                  />
                                )}
                                <div className="p-2 text-[11px] flex items-center justify-between gap-2">
                                  <span className="font-medium text-[#0C1C12] dark:text-[#ECFDF4] truncate">{m.category}</span>
                                  <span className="text-[#617869] dark:text-[#7C9887] shrink-0">{m.eventDay || 'Event'}</span>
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
                            <div className="border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl p-3 space-y-2 bg-[#FAFDFB] dark:bg-[#122219]">
                              <div className="font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                                Product Trials ({selectedMemberProfile.memberTrials.length})
                              </div>
                              {selectedMemberProfile.memberTrials.map((t: any) => (
                                <div key={t.id} className="text-[11px] flex justify-between border-t border-[#D7E2D8] dark:border-[#1F3528] pt-1.5">
                                  <span className="text-[#0C1C12] dark:text-[#ECFDF4]">{t.productName}</span>
                                  <span className="font-mono tabular-nums text-[#425B4B] dark:text-[#A6C0B0]">
                                    {t.convertedCount}/{t.trialsCount}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}

                          {selectedMemberProfile.memberLeads.length > 0 && (
                            <div className="border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl p-3 space-y-2 bg-[#FAFDFB] dark:bg-[#122219]">
                              <div className="font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                                Leads Captured ({selectedMemberProfile.memberLeads.length})
                              </div>
                              {selectedMemberProfile.memberLeads.map((l: any) => (
                                <div key={l.id} className="text-[11px] border-t border-[#D7E2D8] dark:border-[#1F3528] pt-1.5">
                                  <div className="font-medium text-[#0C1C12] dark:text-[#ECFDF4]">{l.leadName}</div>
                                  <div className="text-[#617869] dark:text-[#7C9887]">
                                    {l.leadType} · {l.status}
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}

                          {selectedMemberProfile.memberCompetitors.length > 0 && (
                            <div className="border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl p-3 space-y-2 bg-[#FAFDFB] dark:bg-[#122219]">
                              <div className="font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                                Competitor Observations ({selectedMemberProfile.memberCompetitors.length})
                              </div>
                              {selectedMemberProfile.memberCompetitors.map((c: any) => (
                                <div key={c.id} className="text-[11px] border-t border-[#D7E2D8] dark:border-[#1F3528] pt-1.5">
                                  <div className="font-medium text-[#0C1C12] dark:text-[#ECFDF4]">
                                    {c.competitorBrand} · {c.competitorProduct}
                                  </div>
                                  <div className="font-mono tabular-nums text-[#425B4B] dark:text-[#A6C0B0]">INR {c.competitorPrice}</div>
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
          <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-5 grid grid-cols-1 lg:grid-cols-2 gap-6 text-xs">
            <div className="space-y-2">
              <h3 className="font-display text-sm font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">Objectives &amp; Execution Notes</h3>
              <p className="text-[#0C1C12] dark:text-[#ECFDF4] leading-relaxed">{event.objectives || 'No objectives recorded.'}</p>
              <p className="text-[#425B4B] dark:text-[#A6C0B0] leading-relaxed">{event.description || 'No execution notes provided.'}</p>
              <div className="pt-2 text-[#425B4B] dark:text-[#A6C0B0]">
                Target Audience: <span className="text-[#0C1C12] dark:text-[#ECFDF4]">{event.targetAudience}</span>
                {' · '}
                Budget: <span className="font-mono tabular-nums text-[#0C1C12] dark:text-[#ECFDF4]">INR {event.eventBudget}</span>
              </div>
            </div>

            <div className="space-y-2">
              <h3 className="font-display text-sm font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">Promoted Products ({products.length})</h3>
              {products.length === 0 ? (
                <p className="text-[#425B4B] dark:text-[#A6C0B0]">No products tagged on this event.</p>
              ) : (
                <div className="divide-y divide-[#D7E2D8] dark:divide-[#1F3528]">
                  {products.map((p: any) => (
                    <div key={p.id} className="flex justify-between py-1.5">
                      <span className="font-medium text-[#0C1C12] dark:text-[#ECFDF4]">{p.productName}</span>
                      <span className="font-mono tabular-nums text-[#425B4B] dark:text-[#A6C0B0]">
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
            <h3 className="font-display text-sm font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">Customer Feedback ({feedback.length})</h3>
            <button
              type="button"
              onClick={() => setShowFbForm((s) => !s)}
              className="flex items-center gap-1.5 px-3.5 py-2 bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:hover:bg-[#059669] text-white dark:text-[#04120B] rounded-xl text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              {showFbForm ? 'Close Form' : 'Record Feedback'}
            </button>
          </div>

          {(showFbForm || feedback.length === 0) && (
            <form onSubmit={handleSaveInlineFeedback} className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-5 space-y-4 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-display font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">New Customer Feedback</span>
                <button
                  type="button"
                  onClick={handleClassifyFb}
                  disabled={classifyingFb || !fbForm.feedbackText.trim()}
                  className="flex items-center gap-1.5 px-3 py-1.5 border border-[#0D6E47] dark:border-[#34D399] text-[#0D6E47] dark:text-[#34D399] rounded-xl font-medium hover:bg-[#F0F7F2] dark:hover:bg-[#15261D] disabled:opacity-50 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  {classifyingFb ? 'Classifying...' : 'Auto-Classify'}
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                <select
                  value={fbForm.product}
                  onChange={(e) => setFbForm({ ...fbForm, product: e.target.value })}
                  className="px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
                >
                  {SIDS_PRODUCTS.map((p) => (
                    <option key={p.name} value={p.name}>{p.name}</option>
                  ))}
                </select>
                <select
                  value={fbForm.category}
                  onChange={(e) => setFbForm({ ...fbForm, category: e.target.value })}
                  className="px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
                >
                  {FEEDBACK_CATEGORIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
                <select
                  value={fbForm.sentiment}
                  onChange={(e) => setFbForm({ ...fbForm, sentiment: e.target.value as any })}
                  className="px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
                >
                  <option value="Positive">Positive</option>
                  <option value="Neutral">Neutral</option>
                  <option value="Negative">Negative</option>
                </select>
                <select
                  value={fbForm.severity}
                  onChange={(e) => setFbForm({ ...fbForm, severity: e.target.value as any })}
                  className="px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
                >
                  <option value="Low">Low</option>
                  <option value="Medium">Medium</option>
                  <option value="High">High</option>
                  <option value="Critical">Critical</option>
                </select>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <VoiceTextField
                  value={fbForm.customerName}
                  onValueChange={(val) => setFbForm({ ...fbForm, customerName: val })}
                  placeholder="Customer Name (optional)"
                  className="px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] placeholder:text-[#617869] dark:placeholder:text-[#7C9887] focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
                />
                <VoiceTextField
                  type="tel"
                  value={fbForm.customerContact}
                  onValueChange={(val) => {
                    setFbForm({
                      ...fbForm,
                      customerContact: val,
                      contactConsent: val.trim().length > 0 ? true : fbForm.contactConsent,
                    });
                  }}
                  placeholder="Customer Mobile Number (optional)"
                  className="px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] font-mono placeholder:font-sans placeholder:text-[#617869] dark:placeholder:text-[#7C9887] focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
                />
              </div>
              <VoiceTextField
                required
                value={fbForm.feedbackText}
                onValueChange={(val) => setFbForm({ ...fbForm, feedbackText: val })}
                placeholder="Customer feedback, complaint, or suggestion..."
                className="px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] placeholder:text-[#617869] dark:placeholder:text-[#7C9887] focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
              />
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-4 text-[#0C1C12] dark:text-[#ECFDF4]">
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={fbForm.followUpRequired}
                      onChange={(e) => setFbForm({ ...fbForm, followUpRequired: e.target.checked })}
                      className="accent-[#0D6E47] dark:accent-[#10B981]"
                    />
                    Follow-up required
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={fbForm.contactConsent}
                      onChange={(e) => setFbForm({ ...fbForm, contactConsent: e.target.checked })}
                      className="accent-[#0D6E47] dark:accent-[#10B981]"
                    />
                    Contact consent given
                  </label>
                </div>
                <button
                  type="submit"
                  disabled={savingFb || !fbForm.feedbackText.trim()}
                  className="px-4 py-2 bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:hover:bg-[#059669] text-white dark:text-[#04120B] rounded-xl font-semibold disabled:opacity-50 cursor-pointer"
                >
                  {savingFb ? 'Saving...' : 'Save Feedback'}
                </button>
              </div>
            </form>
          )}

          {feedback.length > 0 && (
            <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl divide-y divide-[#D7E2D8] dark:divide-[#1F3528]">
              {feedback.map((f: any) => (
                <div
                  key={f.id}
                  onClick={() => setSelectedEventFeedback(f)}
                  className="p-4 text-xs space-y-1.5 hover:bg-[#FAFDFB] dark:hover:bg-[#122219] cursor-pointer transition-colors"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-medium text-[#0C1C12] dark:text-[#ECFDF4]">
                      <span className="font-mono text-[#0D6E47] dark:text-[#34D399]">{f.feedbackCode}</span> · {f.product} · {f.category}
                    </div>
                    <div className="text-[#425B4B] dark:text-[#A6C0B0]">
                      {f.sentiment} · {f.severity} · {f.resolutionStatus}
                    </div>
                  </div>
                  <p className="text-[#0C1C12] dark:text-[#ECFDF4] leading-relaxed">"{f.feedbackText}"</p>
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#617869] dark:text-[#7C9887]">
                    <span>
                      Customer: <strong className="text-[#0C1C12] dark:text-[#ECFDF4]">{f.customerName || 'Anonymous'}</strong>
                    </span>
                    {f.customerContact && (
                      <a
                        href={`tel:${f.customerContact}`}
                        onClick={(e) => e.stopPropagation()}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#E8F5ED] dark:bg-[#132E20] border border-[#BFE3CD] dark:border-[#235239] text-[#0D6E47] dark:text-[#34D399] font-mono font-semibold hover:underline"
                      >
                        <Phone className="w-3 h-3" />
                        {f.customerContact}
                      </a>
                    )}
                    <span>· Consent: {f.contactConsent ? 'Yes' : 'No'}</span>
                  </div>
                </div>
              ))}
            </div>
          )}

          {selectedEventFeedback && (
            <div
              className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
              onClick={() => setSelectedEventFeedback(null)}
            >
              <div
                className="w-full max-w-md bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl shadow-xl overflow-hidden text-xs"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="px-5 py-3.5 border-b border-[#D7E2D8] dark:border-[#1F3528] flex items-center justify-between gap-2">
                  <div>
                    <div className="font-mono text-[11px] font-semibold text-[#0D6E47] dark:text-[#34D399]">
                      {selectedEventFeedback.feedbackCode}
                    </div>
                    <h4 className="font-display text-sm font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
                      Customer Feedback Details
                    </h4>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedEventFeedback(null)}
                    className="p-1.5 rounded-lg text-[#425B4B] dark:text-[#A6C0B0] hover:bg-[#F0F7F2] dark:hover:bg-[#15261D] cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="p-5 space-y-3.5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-xl bg-[#FAFDFB] dark:bg-[#122219] border border-[#D7E2D8] dark:border-[#1F3528]">
                    <div>
                      <div className="text-[11px] text-[#617869] dark:text-[#7C9887]">Customer Name</div>
                      <div className="mt-0.5 font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                        {selectedEventFeedback.customerName || 'Anonymous'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-[#617869] dark:text-[#7C9887]">Mobile Number</div>
                      {selectedEventFeedback.customerContact ? (
                        <div className="mt-0.5 flex items-center gap-2 flex-wrap">
                          <a
                            href={`tel:${selectedEventFeedback.customerContact}`}
                            className="inline-flex items-center gap-1 font-mono font-bold text-[#0D6E47] dark:text-[#34D399] hover:underline"
                          >
                            <Phone className="w-3.5 h-3.5" />
                            {selectedEventFeedback.customerContact}
                          </a>
                          <button
                            type="button"
                            onClick={() => {
                              if (navigator.clipboard) {
                                navigator.clipboard.writeText(selectedEventFeedback.customerContact).catch(() => {});
                              }
                              setCopiedFbPhone(true);
                              setTimeout(() => setCopiedFbPhone(false), 1800);
                            }}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-[#D7E2D8] dark:border-[#223A2C] bg-white dark:bg-[#0F1C15] text-[10px] font-medium cursor-pointer"
                          >
                            {copiedFbPhone ? <Check className="w-3 h-3 text-[#16A34A]" /> : <Copy className="w-3 h-3" />}
                            {copiedFbPhone ? 'Copied' : 'Copy'}
                          </button>
                        </div>
                      ) : (
                        <div className="mt-0.5 text-[#617869] dark:text-[#7C9887]">Not provided</div>
                      )}
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3 text-[11px]">
                    <div>
                      <span className="text-[#617869] dark:text-[#7C9887]">Product:</span>{' '}
                      <strong className="text-[#0C1C12] dark:text-[#ECFDF4]">{selectedEventFeedback.product}</strong>
                    </div>
                    <div>
                      <span className="text-[#617869] dark:text-[#7C9887]">Category:</span>{' '}
                      <strong className="text-[#0C1C12] dark:text-[#ECFDF4]">{selectedEventFeedback.category}</strong>
                    </div>
                    <div>
                      <span className="text-[#617869] dark:text-[#7C9887]">Sentiment:</span>{' '}
                      <strong className="text-[#0C1C12] dark:text-[#ECFDF4]">
                        {selectedEventFeedback.sentiment} ({selectedEventFeedback.severity})
                      </strong>
                    </div>
                    <div>
                      <span className="text-[#617869] dark:text-[#7C9887]">Recorded By:</span>{' '}
                      <strong className="text-[#0C1C12] dark:text-[#ECFDF4]">{selectedEventFeedback.actorName || 'Field Team'}</strong>
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-[#FAFDFB] dark:bg-[#122219] border border-[#D7E2D8] dark:border-[#1F3528] text-[#0C1C12] dark:text-[#ECFDF4] leading-relaxed">
                    "{selectedEventFeedback.feedbackText}"
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Tab 3: Sales Details */}
      {tab === 'sales' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">Sales &amp; Sampling ({sales.length})</h3>
            <button
              type="button"
              onClick={() => setShowSaleForm((s) => !s)}
              className="flex items-center gap-1.5 px-3.5 py-2 bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:hover:bg-[#059669] text-white dark:text-[#04120B] rounded-xl text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              {showSaleForm ? 'Close Form' : 'Log Sale'}
            </button>
          </div>

          {(showSaleForm || sales.length === 0) && (
            <form onSubmit={handleSaveInlineSale} className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-5 space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
                <div className="lg:col-span-2">
                  <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Customer Name (optional)</label>
                  <input
                    value={saleForm.customerName}
                    onChange={(e) => setSaleForm({ ...saleForm, customerName: e.target.value })}
                    placeholder="e.g., Ananya Sharma (adds to footfall)"
                    className="w-full px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] placeholder:text-[#617869] dark:placeholder:text-[#7C9887] focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
                  />
                </div>
                <div className="lg:col-span-2">
                  <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Product</label>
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
                    className="w-full px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
                  >
                    {SIDS_PRODUCTS.map((p) => (
                      <option key={p.name} value={p.name}>{p.name}</option>
                    ))}
                  </select>
                </div>
                <div className="lg:col-span-2">
                  <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Type</label>
                  <select
                    value={saleForm.recordType}
                    onChange={(e) => setSaleForm({ ...saleForm, recordType: e.target.value as any })}
                    className="w-full px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
                  >
                    <option value="promotional_sale">Promotional Sale</option>
                    <option value="confirmed_order">Confirmed Order</option>
                    <option value="sampling">Free Sampling</option>
                  </select>
                </div>
                <div className="lg:col-span-2">
                  <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Units</label>
                  <input
                    type="number"
                    min={0}
                    value={saleForm.unitsSold}
                    onChange={(e) => setSaleForm({ ...saleForm, unitsSold: Number(e.target.value) })}
                    className="w-full px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] font-mono tabular-nums focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
                  />
                </div>
                <div className="lg:col-span-2">
                  <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Price (INR)</label>
                  <input
                    type="number"
                    min={0}
                    value={saleForm.unitPrice}
                    onChange={(e) => setSaleForm({ ...saleForm, unitPrice: Number(e.target.value) })}
                    className="w-full px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] font-mono tabular-nums focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
                  />
                </div>
                <div className="lg:col-span-2">
                  <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Purchasers</label>
                  <input
                    type="number"
                    min={0}
                    value={saleForm.purchasersCount}
                    onChange={(e) => setSaleForm({ ...saleForm, purchasersCount: Number(e.target.value) })}
                    className="w-full px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] font-mono tabular-nums focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
                  />
                </div>
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={savingSale}
                  className="px-4 py-2 bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:hover:bg-[#059669] text-white dark:text-[#04120B] rounded-xl font-semibold disabled:opacity-50 cursor-pointer"
                >
                  {savingSale ? 'Saving...' : 'Save Sales Entry'}
                </button>
              </div>
            </form>
          )}

          {sales.length > 0 && (
            <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl overflow-hidden text-xs">
              <table className="w-full text-left">
                <thead className="bg-[#FAFDFB] dark:bg-[#122219] border-b border-[#D7E2D8] dark:border-[#1F3528] text-[#425B4B] dark:text-[#A6C0B0]">
                  <tr>
                    <th className="py-2.5 px-4 font-medium">Product</th>
                    <th className="py-2.5 px-4 font-medium">Type</th>
                    <th className="py-2.5 px-4 font-medium text-right">Units</th>
                    <th className="py-2.5 px-4 font-medium text-right">Revenue (INR)</th>
                    <th className="py-2.5 px-4 font-medium text-right">Purchasers</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#D7E2D8] dark:divide-[#1F3528]">
                  {sales.map((s: any) => (
                    <tr key={s.id} className="hover:bg-[#FAFDFB] dark:hover:bg-[#15261D]">
                      <td className="py-2.5 px-4 font-medium text-[#0C1C12] dark:text-[#ECFDF4]">
                        <div>{s.productName}</div>
                        {s.customerName && (
                          <div className="text-[11px] text-[#0D6E47] dark:text-[#34D399]">Customer: {s.customerName}</div>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-[#425B4B] dark:text-[#A6C0B0]">{s.recordType}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[#0C1C12] dark:text-[#ECFDF4]">{s.unitsSold}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[#0C1C12] dark:text-[#ECFDF4]">{s.totalRevenue}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[#0C1C12] dark:text-[#ECFDF4]">{s.purchasersCount}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Farm Visit Coupons & App Installs / Recharges */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 pt-4 border-t border-[#D7E2D8] dark:border-[#1F3528]">
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-sm font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">Farm Visit Coupons ({coupons.length})</h3>
                <button
                  type="button"
                  onClick={() => setShowCouponForm((s) => !s)}
                  className="flex items-center gap-1 px-3 py-1.5 border border-[#0D6E47] dark:border-[#34D399] text-[#0D6E47] dark:text-[#34D399] rounded-xl text-xs font-medium hover:bg-[#F0F7F2] dark:hover:bg-[#15261D] cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {showCouponForm ? 'Close' : 'Issue Coupon'}
                </button>
              </div>
              {showCouponForm && (
                <form onSubmit={handleSaveInlineCoupon} className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-4 space-y-2.5 text-xs">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <VoiceTextField
                      required
                      type="tel"
                      value={couponForm.mobileNumber}
                      onValueChange={(val) => setCouponForm({ ...couponForm, mobileNumber: val })}
                      placeholder="Customer Mobile *"
                      className="px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] placeholder:text-[#617869] dark:placeholder:text-[#7C9887] font-mono focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
                    />
                    <input
                      required
                      type="number"
                      min={1}
                      value={couponForm.couponsCount}
                      onChange={(e) => setCouponForm({ ...couponForm, couponsCount: Math.max(1, Number(e.target.value)) })}
                      placeholder="Coupons *"
                      className="px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] placeholder:text-[#617869] dark:placeholder:text-[#7C9887] font-mono tabular-nums focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      required
                      type="date"
                      value={couponForm.preferredVisitDate}
                      onChange={(e) => setCouponForm({ ...couponForm, preferredVisitDate: e.target.value })}
                      className="px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] font-mono tabular-nums focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
                    />
                    <VoiceTextField
                      value={couponForm.customerName}
                      onValueChange={(val) => setCouponForm({ ...couponForm, customerName: val })}
                      placeholder="Customer Name (optional)"
                      className="px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] placeholder:text-[#617869] dark:placeholder:text-[#7C9887] focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
                    />
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={savingCoupon}
                      className="px-4 py-1.5 bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:hover:bg-[#059669] text-white dark:text-[#04120B] rounded-xl font-semibold cursor-pointer"
                    >
                      {savingCoupon ? 'Saving...' : 'Save Coupon'}
                    </button>
                  </div>
                </form>
              )}
              {coupons.length > 0 && (
                <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl overflow-hidden text-xs">
                  <table className="w-full text-left">
                    <thead className="bg-[#FAFDFB] dark:bg-[#122219] border-b border-[#D7E2D8] dark:border-[#1F3528] text-[#425B4B] dark:text-[#A6C0B0]">
                      <tr>
                        <th className="py-2 px-3 font-medium">Customer</th>
                        <th className="py-2 px-3 font-medium">Mobile</th>
                        <th className="py-2 px-3 font-medium text-right">Coupons</th>
                        <th className="py-2 px-3 font-medium">Visit Date</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#D7E2D8] dark:divide-[#1F3528]">
                      {coupons.map((c: any) => (
                        <tr key={c.id} className="hover:bg-[#FAFDFB] dark:hover:bg-[#15261D]">
                          <td className="py-2 px-3 font-medium text-[#0C1C12] dark:text-[#ECFDF4]">{c.customerName || 'Walk-in'}</td>
                          <td className="py-2 px-3 font-mono text-[#0D6E47] dark:text-[#34D399] font-semibold">
                            {c.fullMobile || c.mobileMasked}
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold text-[#0D6E47] dark:text-[#34D399]">{c.couponsCount}</td>
                          <td className="py-2 px-3 font-mono tabular-nums text-[#0C1C12] dark:text-[#ECFDF4]">{c.preferredVisitDate}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-sm font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">App Installs &amp; Recharges ({recharges.length})</h3>
                <button
                  type="button"
                  onClick={() => setShowRechargeForm((s) => !s)}
                  className="flex items-center gap-1 px-3 py-1.5 border border-[#0D6E47] dark:border-[#34D399] text-[#0D6E47] dark:text-[#34D399] rounded-xl text-xs font-medium hover:bg-[#F0F7F2] dark:hover:bg-[#15261D] cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {showRechargeForm ? 'Close' : 'Log App Recharge'}
                </button>
              </div>
              {showRechargeForm && (
                <form onSubmit={handleSaveInlineRecharge} className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-4 space-y-2.5 text-xs">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <VoiceTextField
                      value={rechargeForm.customerName}
                      onValueChange={(val) => setRechargeForm({ ...rechargeForm, customerName: val })}
                      placeholder="Customer Name (optional)"
                      className="px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] placeholder:text-[#617869] dark:placeholder:text-[#7C9887] focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
                    />
                    <VoiceTextField
                      type="tel"
                      value={rechargeForm.mobileNumber}
                      onValueChange={(val) => setRechargeForm({ ...rechargeForm, mobileNumber: val })}
                      placeholder="Customer Mobile (optional)"
                      className="px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] placeholder:text-[#617869] dark:placeholder:text-[#7C9887] font-mono focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
                    />
                    <input
                      type="number"
                      min={0}
                      value={rechargeForm.rechargeAmount}
                      onChange={(e) => setRechargeForm({ ...rechargeForm, rechargeAmount: Number(e.target.value) })}
                      placeholder="Recharge INR"
                      className="px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] placeholder:text-[#617869] dark:placeholder:text-[#7C9887] font-mono tabular-nums focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-3 text-[#0C1C12] dark:text-[#ECFDF4]">
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={rechargeForm.appInstalled}
                          onChange={(e) => setRechargeForm({ ...rechargeForm, appInstalled: e.target.checked })}
                          className="accent-[#0D6E47] dark:accent-[#10B981]"
                        />
                        App Installed
                      </label>
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={rechargeForm.recharged}
                          onChange={(e) => setRechargeForm({ ...rechargeForm, recharged: e.target.checked })}
                          className="accent-[#0D6E47] dark:accent-[#10B981]"
                        />
                        Recharged
                      </label>
                    </div>
                    <button
                      type="submit"
                      disabled={savingRecharge}
                      className="px-4 py-1.5 bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:hover:bg-[#059669] text-white dark:text-[#04120B] rounded-xl font-semibold cursor-pointer"
                    >
                      {savingRecharge ? 'Saving...' : 'Save Recharge'}
                    </button>
                  </div>
                </form>
              )}
              {recharges.length > 0 && (
                <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl overflow-hidden text-xs">
                  <table className="w-full text-left">
                    <thead className="bg-[#FAFDFB] dark:bg-[#122219] border-b border-[#D7E2D8] dark:border-[#1F3528] text-[#425B4B] dark:text-[#A6C0B0]">
                      <tr>
                        <th className="py-2 px-3 font-medium">Customer</th>
                        <th className="py-2 px-3 font-medium">Status</th>
                        <th className="py-2 px-3 font-medium text-right">Amount (INR)</th>
                        <th className="py-2 px-3 font-medium">Date</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#D7E2D8] dark:divide-[#1F3528]">
                      {recharges.map((r: any) => (
                        <tr key={r.id} className="hover:bg-[#FAFDFB] dark:hover:bg-[#15261D]">
                          <td className="py-2 px-3 font-medium text-[#0C1C12] dark:text-[#ECFDF4]">
                            <div>{r.customerName || 'App User'}</div>
                            {(r.fullMobile || r.mobileMasked) && (
                              <div className="text-[11px] font-mono text-[#0D6E47] dark:text-[#34D399]">
                                {r.fullMobile || r.mobileMasked}
                              </div>
                            )}
                          </td>
                          <td className="py-2 px-3 text-[#425B4B] dark:text-[#A6C0B0]">
                            {r.appInstalled ? 'Installed' : 'Existing'}
                            {r.recharged ? ' + Recharged' : ''}
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold text-[#0D6E47] dark:text-[#34D399]">
                            {Number(r.rechargeAmount || 0).toLocaleString('en-IN')}
                          </td>
                          <td className="py-2 px-3 font-mono tabular-nums text-[#0C1C12] dark:text-[#ECFDF4]">{r.rechargeDate}</td>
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

      {/* Tab 4: Collecting Lead */}
      {tab === 'leads' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-display text-sm font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                Collecting Lead — Stall Walk-Ins ({leads.length})
              </h3>
              <p className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">
                Capture contact details when a stall visitor shares their number without purchasing or submitting formal feedback.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowLeadForm((s) => !s)}
              className="flex items-center gap-1.5 px-3.5 py-2 bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:hover:bg-[#059669] text-white dark:text-[#04120B] rounded-xl text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              {showLeadForm ? 'Close Form' : 'Collect Lead'}
            </button>
          </div>

          {(showLeadForm || leads.length === 0) && (
            <form
              onSubmit={handleSaveInlineLead}
              className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-5 space-y-4 text-xs"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Customer Name *</label>
                  <VoiceTextField
                    required
                    value={leadForm.leadName}
                    onValueChange={(val) => setLeadForm({ ...leadForm, leadName: val })}
                    placeholder="e.g., Ramesh Kumar"
                    className="px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] placeholder:text-[#617869] dark:placeholder:text-[#7C9887] focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Phone Number *</label>
                  <VoiceTextField
                    required
                    type="tel"
                    value={leadForm.mobileNumber}
                    onValueChange={(val) => setLeadForm({ ...leadForm, mobileNumber: val })}
                    placeholder="10-digit mobile number"
                    className="px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] placeholder:text-[#617869] dark:placeholder:text-[#7C9887] font-mono focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Lead Type</label>
                  <select
                    value={leadForm.leadType}
                    onChange={(e) => setLeadForm({ ...leadForm, leadType: e.target.value })}
                    className="w-full px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
                  >
                    <option value="Stall Walk-In Lead">Stall Walk-In Lead</option>
                    <option value="Consumer Subscription">Consumer Subscription</option>
                    <option value="Home Trial Request">Home Trial Request</option>
                    <option value="Society Bulk">Society Bulk</option>
                    <option value="Retailer Inquiry">Retailer Inquiry</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Interested Product</label>
                  <select
                    value={leadForm.interestedProducts}
                    onChange={(e) => setLeadForm({ ...leadForm, interestedProducts: e.target.value })}
                    className="w-full px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
                  >
                    {SIDS_PRODUCTS.map((p) => (
                      <option key={p.name} value={p.name}>{p.name}</option>
                    ))}
                    <option value="Multiple / General Inquiry">Multiple / General Inquiry</option>
                  </select>
                </div>
              </div>
              <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                <VoiceTextField
                  wrapperClassName="flex-1"
                  value={leadForm.notes}
                  onValueChange={(val) => setLeadForm({ ...leadForm, notes: val })}
                  placeholder="Optional conversation notes (e.g., flat number, prefers morning callback)..."
                  className="px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] placeholder:text-[#617869] dark:placeholder:text-[#7C9887] focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
                />
                <button
                  type="submit"
                  disabled={savingLead || !leadForm.leadName.trim() || !leadForm.mobileNumber.trim()}
                  className="px-4 py-2 bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:hover:bg-[#059669] text-white dark:text-[#04120B] rounded-xl font-semibold disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  {savingLead ? 'Saving...' : 'Save Collected Lead'}
                </button>
              </div>
            </form>
          )}

          {leads.length > 0 && (
            <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl overflow-hidden text-xs">
              <div className="overflow-x-auto">
                <table className="w-full text-left">
                  <thead className="bg-[#FAFDFB] dark:bg-[#122219] border-b border-[#D7E2D8] dark:border-[#1F3528] text-[#425B4B] dark:text-[#A6C0B0]">
                    <tr>
                      <th className="py-2.5 px-4 font-medium">Customer</th>
                      <th className="py-2.5 px-3 font-medium">Phone</th>
                      <th className="py-2.5 px-3 font-medium">Type &amp; Product</th>
                      <th className="py-2.5 px-3 font-medium">Notes</th>
                      <th className="py-2.5 px-3 font-medium">Collected By</th>
                      <th className="py-2.5 px-4 font-medium text-right">Date</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#D7E2D8] dark:divide-[#1F3528]">
                    {leads.map((l: any) => (
                      <tr key={l.id} className="hover:bg-[#FAFDFB] dark:hover:bg-[#15261D]">
                        <td className="py-2.5 px-4 font-medium text-[#0C1C12] dark:text-[#ECFDF4]">{l.leadName}</td>
                        <td className="py-2.5 px-3 font-mono font-semibold text-[#0D6E47] dark:text-[#34D399]">
                          {l.fullMobile || l.mobileMasked || '—'}
                        </td>
                        <td className="py-2.5 px-3 text-[#425B4B] dark:text-[#A6C0B0]">
                          <div>{l.leadType}</div>
                          {l.interestedProducts && (
                            <div className="text-[11px] text-[#617869] dark:text-[#7C9887]">{l.interestedProducts}</div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-[#425B4B] dark:text-[#A6C0B0] max-w-[220px] truncate">
                          {l.notes || '—'}
                        </td>
                        <td className="py-2.5 px-3 text-[#0C1C12] dark:text-[#ECFDF4]">{l.actorName || 'Field Team'}</td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[#425B4B] dark:text-[#A6C0B0]">
                          {l.leadDate || (l.createdAt ? String(l.createdAt).slice(0, 10) : '—')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Tab 5: Media */}
      {tab === 'media' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-sm font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">Event Media ({media.length})</h3>
              {media.some((m: any) => m.mediaType === 'image' && !m.aiAnalysis?.summary) && (
                <p className="text-[11px] text-[#B45309] dark:text-[#FBBF24]">
                  {media.filter((m: any) => m.mediaType === 'image' && !m.aiAnalysis?.summary).length} photo(s) pending AI visual inspection
                </p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {media.some((m: any) => m.mediaType === 'image' && !m.aiAnalysis?.summary) && (
                <button
                  type="button"
                  onClick={() => handleAnalyzePendingMedia(media)}
                  disabled={batchAnalyzingMedia}
                  className="flex items-center gap-1.5 px-3.5 py-2 border border-[#0D6E47] dark:border-[#34D399] text-[#0D6E47] dark:text-[#34D399] hover:bg-[#F0F7F2] dark:hover:bg-[#15261D] rounded-xl text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  {batchAnalyzingMedia
                    ? (batchAnalyzeProgress || 'Analyzing All...')
                    : `Analyze All Pending (${media.filter((m: any) => m.mediaType === 'image' && !m.aiAnalysis?.summary).length})`}
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowMediaForm((s) => !s)}
                className="flex items-center gap-1.5 px-3.5 py-2 bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:hover:bg-[#059669] text-white dark:text-[#04120B] rounded-xl text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5" />
                {showMediaForm ? 'Close Form' : 'Upload Media'}
              </button>
            </div>
          </div>

          {(showMediaForm || media.length === 0) && (
            <form onSubmit={handleUploadTabMedia} className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-5 space-y-3 text-xs">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <select
                  value={tabMediaCategory}
                  onChange={(e) => setTabMediaCategory(e.target.value)}
                  className="px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
                >
                  {MEDIA_CATEGORIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
                <select
                  value={tabMediaDay}
                  onChange={(e) => setTabMediaDay(e.target.value)}
                  className="px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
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
                  className="text-xs text-[#425B4B] dark:text-[#A6C0B0] file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border file:border-[#D7E2D8] dark:file:border-[#223A2C] file:bg-[#FAFDFB] dark:file:bg-[#15261D] file:text-[#0C1C12] dark:file:text-[#ECFDF4] file:font-medium"
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={uploadingTabMedia || tabMediaFiles.length === 0}
                  className="px-4 py-2 bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:hover:bg-[#059669] text-white dark:text-[#04120B] rounded-xl font-semibold disabled:opacity-50 cursor-pointer"
                >
                  {uploadingTabMedia ? 'Uploading & Analyzing...' : 'Upload'}
                </button>
              </div>
            </form>
          )}

          {media.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {media.map((m: any) => (
                <div key={m.id} className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl overflow-hidden flex flex-col">
                  {m.mediaType === 'video' ? (
                    <video src={m.fileUrl} controls className="w-full h-48 object-cover bg-[#E8F0E9] dark:bg-[#0B1610]" />
                  ) : (
                    <DriveMediaImg
                      fileUrl={m.fileUrl}
                      alt={m.fileName}
                      driveFileId={m.driveFileId}
                      driveWebViewLink={m.driveWebViewLink}
                      className="w-full h-48 object-cover bg-[#E8F0E9] dark:bg-[#0B1610]"
                    />
                  )}
                  <div className="p-4 text-xs space-y-2 flex-1 flex flex-col justify-between">
                    <div className="space-y-1">
                      <div className="flex justify-between items-center">
                        <span className="font-medium text-[#0C1C12] dark:text-[#ECFDF4]">{m.category}</span>
                        {m.eventDay && <span className="font-mono text-[11px] text-[#0D6E47] dark:text-[#34D399]">{m.eventDay}</span>}
                      </div>
                      <div className="flex items-center justify-between gap-2 text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">
                        <span>By {m.uploadedByName}</span>
                        {m.driveWebViewLink ? (
                          <a
                            href={m.driveWebViewLink}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[#0D6E47] dark:text-[#34D399] font-medium hover:underline"
                          >
                            <Cloud className="w-3 h-3" />
                            Drive
                            <ExternalLink className="w-2.5 h-2.5" />
                          </a>
                        ) : (
                          <span className="text-[10px] text-[#B45309] dark:text-[#FBBF24]">Local only</span>
                        )}
                      </div>
                    </div>
                    {m.aiAnalysis?.summary ? (
                      <div className="p-2.5 bg-[#FAFDFB] dark:bg-[#122219] border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl space-y-1.5 text-[11px] text-[#0C1C12] dark:text-[#ECFDF4]">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-[#0D6E47] dark:text-[#34D399]">AI Compliance Audit</span>
                          {m.aiAnalysis.attireCompliance && (
                            <span className="px-1.5 py-0.5 rounded bg-[#E8F5ED] dark:bg-[#163826] text-[#0D6E47] dark:text-[#34D399] font-medium text-[10px]">
                              {m.aiAnalysis.attireCompliance}
                            </span>
                          )}
                        </div>
                        <p className="text-[#425B4B] dark:text-[#A6C0B0] leading-relaxed">{m.aiAnalysis.summary}</p>
                        {Array.isArray(m.aiAnalysis.arrangementMistakes) && m.aiAnalysis.arrangementMistakes.length > 0 ? (
                          <div className="p-2 rounded-lg bg-[#FEF2F2] dark:bg-[#2A1215] border border-[#FECACA] dark:border-[#7F1D1D] text-[#991B1B] dark:text-[#FCA5A5]">
                            <div className="font-semibold">Arrangement Mistakes Flagged</div>
                            <ul className="list-disc pl-3.5 mt-0.5 space-y-0.5">
                              {m.aiAnalysis.arrangementMistakes.map((mistake: string, idx: number) => (
                                <li key={idx}>{mistake}</li>
                              ))}
                            </ul>
                          </div>
                        ) : (
                          m.aiAnalysis.arrangementMistakes && (
                            <div className="text-[#0D6E47] dark:text-[#34D399] font-medium">
                              Stall setup verified cleanly — no arrangement mistakes.
                            </div>
                          )
                        )}
                        {(m.aiAnalysis.tshirtCheck || m.aiAnalysis.idCardCheck || m.aiAnalysis.footwearCheck) && (
                          <div className="space-y-0.5 text-[#425B4B] dark:text-[#A6C0B0]">
                            {m.aiAnalysis.tshirtCheck && (
                              <div><span className="font-medium text-[#0C1C12] dark:text-[#ECFDF4]">Yellow T-Shirt:</span> {m.aiAnalysis.tshirtCheck}</div>
                            )}
                            {m.aiAnalysis.idCardCheck && (
                              <div><span className="font-medium text-[#0C1C12] dark:text-[#ECFDF4]">ID Card:</span> {m.aiAnalysis.idCardCheck}</div>
                            )}
                            {m.aiAnalysis.footwearCheck && (
                              <div><span className="font-medium text-[#0C1C12] dark:text-[#ECFDF4]">Shoes:</span> {m.aiAnalysis.footwearCheck}</div>
                            )}
                            {m.aiAnalysis.interactionQuality && (
                              <div><span className="font-medium text-[#0C1C12] dark:text-[#ECFDF4]">Interaction:</span> {m.aiAnalysis.interactionQuality}</div>
                            )}
                          </div>
                        )}
                        {m.aiAnalysis.brandingVisibility && (
                          <div><span className="font-medium">Branding:</span> {m.aiAnalysis.brandingVisibility}</div>
                        )}
                        {m.aiAnalysis.displayQuality && (
                          <div><span className="font-medium">Display:</span> {m.aiAnalysis.displayQuality}</div>
                        )}
                      </div>
                    ) : (
                      m.mediaType === 'image' && (
                        <button
                          type="button"
                          onClick={() => handleAnalyzeSingleMedia(m)}
                          disabled={analyzingMediaId === m.id || batchAnalyzingMedia}
                          className="w-full flex items-center justify-center gap-1.5 px-3 py-2 border border-[#0D6E47] dark:border-[#34D399] text-[#0D6E47] dark:text-[#34D399] rounded-xl font-medium hover:bg-[#F0F7F2] dark:hover:bg-[#15261D] disabled:opacity-50 cursor-pointer transition-colors"
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                          {analyzingMediaId === m.id ? 'Analyzing Photo...' : 'Run AI Visual Analysis'}
                        </button>
                      )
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
            <h3 className="font-display text-sm font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">Competitor Observations ({competitors.length})</h3>
            <button
              type="button"
              onClick={() => setShowCompForm((s) => !s)}
              className="flex items-center gap-1.5 px-3.5 py-2 bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:hover:bg-[#059669] text-white dark:text-[#04120B] rounded-xl text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              {showCompForm ? 'Close Form' : 'Log Competitor'}
            </button>
          </div>

          {(showCompForm || competitors.length === 0) && (
            <form onSubmit={handleSaveInlineCompetitor} className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-5 space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                <input
                  required
                  value={compForm.competitorBrand}
                  onChange={(e) => setCompForm({ ...compForm, competitorBrand: e.target.value })}
                  placeholder="Competitor Brand *"
                  className="px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] placeholder:text-[#617869] dark:placeholder:text-[#7C9887] focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
                />
                <input
                  required
                  value={compForm.competitorProduct}
                  onChange={(e) => setCompForm({ ...compForm, competitorProduct: e.target.value })}
                  placeholder="Product Name *"
                  className="px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] placeholder:text-[#617869] dark:placeholder:text-[#7C9887] focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
                />
                <input
                  type="number"
                  min={0}
                  value={compForm.competitorPrice}
                  onChange={(e) => setCompForm({ ...compForm, competitorPrice: Number(e.target.value) })}
                  placeholder="Price (INR)"
                  className="px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] placeholder:text-[#617869] dark:placeholder:text-[#7C9887] font-mono tabular-nums focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
                />
                <input
                  value={compForm.packagingSize}
                  onChange={(e) => setCompForm({ ...compForm, packagingSize: e.target.value })}
                  placeholder="Pack Size"
                  className="px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] placeholder:text-[#617869] dark:placeholder:text-[#7C9887] focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
                />
                <select
                  value={compForm.shelfVisibility}
                  onChange={(e) => setCompForm({ ...compForm, shelfVisibility: e.target.value })}
                  className="px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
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
                  className="px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] placeholder:text-[#617869] dark:placeholder:text-[#7C9887] focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
                />
                <input
                  value={compForm.consumerOpinion}
                  onChange={(e) => setCompForm({ ...compForm, consumerOpinion: e.target.value })}
                  placeholder="Reported consumer opinion..."
                  className="px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] placeholder:text-[#617869] dark:placeholder:text-[#7C9887] focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={savingComp || !compForm.competitorBrand.trim() || !compForm.competitorProduct.trim()}
                  className="px-4 py-2 bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:hover:bg-[#059669] text-white dark:text-[#04120B] rounded-xl font-semibold disabled:opacity-50 cursor-pointer"
                >
                  {savingComp ? 'Saving...' : 'Save Competitor Detail'}
                </button>
              </div>
            </form>
          )}

          {competitors.length > 0 && (
            <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl divide-y divide-[#D7E2D8] dark:divide-[#1F3528]">
              {competitors.map((c: any) => (
                <div key={c.id} className="p-4 text-xs space-y-1">
                  <div className="font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                    {c.competitorBrand} — {c.competitorProduct} ({c.packagingSize}) · <span className="font-mono tabular-nums">INR {c.competitorPrice}</span>
                  </div>
                  <div className="text-[#425B4B] dark:text-[#A6C0B0]">
                    Promos: {c.promotionalOffers || 'None'} · Shelf Visibility: {c.shelfVisibility}
                  </div>
                  {c.consumerOpinion && <div className="text-[#0C1C12] dark:text-[#ECFDF4]">Consumer Opinion: {c.consumerOpinion}</div>}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Tab 6: Budget, Itemized Expenses & Event Closing Settlement (Executives / Leadership only) */}
      {canManageEvents && tab === 'settlement' && (
        <div className="space-y-6 text-xs">
          {/* Executive Financial Outcome Summary */}
          <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#D7E2D8] dark:border-[#1F3528] pb-3.5">
              <div>
                <h3 className="font-display text-sm sm:text-base font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
                  Event Budget, Itemized Expenses &amp; Outcome Summary
                </h3>
                <p className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">
                  Track community payment, Porter transport from marketing room to event venue, miscellaneous spend, and final net ROI.
                </p>
              </div>
              {event.status === 'COMPLETED' && (
                <span className="px-3 py-1 rounded-xl bg-[#ECFDF5] dark:bg-[#0D2A1D] border border-[#BBF7D0] dark:border-[#1F3D2C] text-[#0D6E47] dark:text-[#34D399] font-semibold">
                  Settled &amp; Closed {event.closedByName ? `by ${event.closedByName}` : ''}
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 font-mono tabular-nums">
              <div className="p-3 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219]">
                <div className="font-sans text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">Allocated Budget</div>
                <div className="mt-1 text-base font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
                  INR {activeBudgetInr.toLocaleString('en-IN')}
                </div>
              </div>
              <div className="p-3 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219]">
                <div className="font-sans text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">Direct Event Spend</div>
                <div className="mt-1 text-base font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
                  INR {(canEditSettlement ? directExpenseDraftTotal : settledDirectExpenseTotal).toLocaleString('en-IN')}
                </div>
                <div className="font-sans text-[10px] text-[#617869] dark:text-[#7C9887]">
                  Comm + Porter + Misc
                </div>
              </div>
              <div className="p-3 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219]">
                <div className="font-sans text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">Team Travel Allowance</div>
                <div className="mt-1 text-base font-bold text-[#B45309] dark:text-[#FBBF24]">
                  INR {Math.round(totalTravelAllowanceInr).toLocaleString('en-IN')}
                </div>
                <div className="font-sans text-[10px] text-[#617869] dark:text-[#7C9887]">
                  {travelTrips.length} GPS trip(s)
                </div>
              </div>
              <div className="p-3 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219]">
                <div className="font-sans text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">Budget Variance</div>
                <div
                  className={`mt-1 text-base font-bold ${
                    activeBudgetInr === 0
                      ? 'text-[#425B4B] dark:text-[#A6C0B0]'
                      : budgetVarianceInr >= 0
                      ? 'text-[#0D6E47] dark:text-[#34D399]'
                      : 'text-[#DC2626] dark:text-[#FCA5A5]'
                  }`}
                >
                  {activeBudgetInr === 0
                    ? '—'
                    : budgetVarianceInr >= 0
                    ? `+INR ${budgetVarianceInr.toLocaleString('en-IN')}`
                    : `-INR ${Math.abs(budgetVarianceInr).toLocaleString('en-IN')}`}
                </div>
                <div className="font-sans text-[10px] text-[#617869] dark:text-[#7C9887]">
                  {activeBudgetInr === 0 ? 'No ceiling set' : budgetVarianceInr >= 0 ? 'Under budget' : 'Over budget'}
                </div>
              </div>
              <div className="p-3 rounded-xl border border-[#BBF7D0] dark:border-[#1F3D2C] bg-[#F0F7F2] dark:bg-[#13291E]">
                <div className="font-sans text-[11px] text-[#0D6E47] dark:text-[#34D399]">Total Event Revenue</div>
                <div className="mt-1 text-base font-bold text-[#0D6E47] dark:text-[#34D399]">
                  INR {totalRevenue.toLocaleString('en-IN')}
                </div>
                <div className="font-sans text-[10px] text-[#425B4B] dark:text-[#A6C0B0]">
                  {totalUnitsSold} units + {recharges.length} recharges
                </div>
              </div>
              <div className="p-3 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219]">
                <div className="font-sans text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">Net Event ROI</div>
                <div
                  className={`mt-1 text-base font-bold ${
                    settlementRoiPct >= 0
                      ? 'text-[#0D6E47] dark:text-[#34D399]'
                      : 'text-[#DC2626] dark:text-[#FCA5A5]'
                  }`}
                >
                  {settlementRoiPct >= 0 ? `+${settlementRoiPct}%` : `${settlementRoiPct}%`}
                </div>
                <div className="font-sans text-[10px] text-[#617869] dark:text-[#7C9887]">
                  All-in spend INR {Math.round(grandTotalSpendInr).toLocaleString('en-IN')}
                </div>
              </div>
            </div>
          </div>

          {/* Itemized Expense Entry / Review Form */}
          <form
            onSubmit={handleSaveExpenseDraft}
            className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-5 space-y-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="font-display text-sm font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                Itemized Expenses &amp; Payment Receipts
              </h4>
              {!canEditSettlement && (
                <span className="text-[11px] font-medium text-[#425B4B] dark:text-[#A6C0B0]">
                  Read-only post-closure settlement (Leadership override enabled)
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1.5">
                  Allocated Budget (INR)
                </label>
                <input
                  type="number"
                  min={0}
                  disabled={!canEditSettlement}
                  value={expenseForm.eventBudget}
                  onChange={(e) =>
                    setExpenseForm((p) => ({ ...p, eventBudget: Math.max(0, Number(e.target.value || 0)) }))
                  }
                  className="w-full min-h-[40px] px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] font-mono tabular-nums disabled:opacity-65"
                />
              </div>

              <div>
                <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1.5">
                  Community / Venue Fee Paid (INR)
                </label>
                <input
                  type="number"
                  min={0}
                  disabled={!canEditSettlement}
                  value={expenseForm.communityFeeInr}
                  onChange={(e) =>
                    setExpenseForm((p) => ({ ...p, communityFeeInr: Math.max(0, Number(e.target.value || 0)) }))
                  }
                  className="w-full min-h-[40px] px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] font-mono tabular-nums disabled:opacity-65"
                />
              </div>

              <div>
                <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1.5">
                  Porter Cost (Marketing Room → Venue) (INR)
                </label>
                <input
                  type="number"
                  min={0}
                  disabled={!canEditSettlement}
                  value={expenseForm.porterCostInr}
                  onChange={(e) =>
                    setExpenseForm((p) => ({ ...p, porterCostInr: Math.max(0, Number(e.target.value || 0)) }))
                  }
                  className="w-full min-h-[40px] px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] font-mono tabular-nums disabled:opacity-65"
                />
              </div>

              <div>
                <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1.5">
                  Miscellaneous Expenses (INR)
                </label>
                <input
                  type="number"
                  min={0}
                  disabled={!canEditSettlement}
                  value={expenseForm.miscExpenseInr}
                  onChange={(e) =>
                    setExpenseForm((p) => ({ ...p, miscExpenseInr: Math.max(0, Number(e.target.value || 0)) }))
                  }
                  className="w-full min-h-[40px] px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] font-mono tabular-nums disabled:opacity-65"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1.5">
                  Verified Event Footfall
                </label>
                <input
                  type="number"
                  min={0}
                  disabled={!canEditSettlement}
                  value={expenseForm.actualFootfall}
                  onChange={(e) =>
                    setExpenseForm((p) => ({ ...p, actualFootfall: Math.max(0, Number(e.target.value || 0)) }))
                  }
                  className="w-full min-h-[40px] px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] font-mono tabular-nums disabled:opacity-65"
                />
              </div>

              <div>
                <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1.5">
                  Final Samples Distributed
                </label>
                <input
                  type="number"
                  min={0}
                  disabled={!canEditSettlement}
                  value={expenseForm.samplesDistributed}
                  onChange={(e) =>
                    setExpenseForm((p) => ({ ...p, samplesDistributed: Math.max(0, Number(e.target.value || 0)) }))
                  }
                  className="w-full min-h-[40px] px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] font-mono tabular-nums disabled:opacity-65"
                />
              </div>

              <div className="md:col-span-2">
                <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1.5">
                  Expense Notes (Porter trips, ice, consumables, society receipt IDs)
                </label>
                <input
                  disabled={!canEditSettlement}
                  value={expenseForm.expenseNotes}
                  onChange={(e) => setExpenseForm((p) => ({ ...p, expenseNotes: e.target.value }))}
                  placeholder="e.g., Porter pickup + drop, society stall rent, ice cubes & cups..."
                  className="w-full min-h-[40px] px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] disabled:opacity-65"
                />
              </div>
            </div>

            {/* Slips & Closing Receipts Row */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-[#E2EAE3] dark:border-[#1B3124]">
              <div className="space-y-2">
                <div className="font-medium text-[#0C1C12] dark:text-[#ECFDF4]">Community Booking Payment Slip</div>
                <div className="flex flex-wrap items-center gap-2">
                  {expenseForm.communitySlipUrl ? (
                    <a
                      href={expenseForm.communitySlipUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#BBF7D0] dark:border-[#1F3D2C] bg-[#F0F7F2] dark:bg-[#13291E] text-[#0D6E47] dark:text-[#34D399] font-semibold"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      {expenseForm.communitySlipName || 'View Community Slip'}
                    </a>
                  ) : (
                    <span className="text-[#617869] dark:text-[#7C9887]">No community payment slip uploaded yet.</span>
                  )}
                  {canEditSettlement && (
                    <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-dashed border-[#0D6E47] dark:border-[#34D399] text-[#0D6E47] dark:text-[#34D399] font-medium cursor-pointer hover:bg-[#F0F7F2] dark:hover:bg-[#15261D]">
                      <Upload className="w-3.5 h-3.5" />
                      {uploadingCommunitySlip ? 'Uploading...' : expenseForm.communitySlipUrl ? 'Replace Slip' : 'Upload Slip'}
                      <input
                        type="file"
                        accept="image/*,application/pdf"
                        disabled={uploadingCommunitySlip}
                        onChange={(e) => {
                          handleUploadEventCommunitySlip(e.target.files?.[0]);
                          e.target.value = '';
                        }}
                        className="sr-only"
                      />
                    </label>
                  )}
                </div>
              </div>

              <div className="space-y-2">
                <div className="font-medium text-[#0C1C12] dark:text-[#ECFDF4]">
                  Closing Expense Receipts / Porter Slips ({expenseForm.closingSlipUrls.length}/10)
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {expenseForm.closingSlipUrls.map((url, idx) => (
                    <span
                      key={`${url}-${idx}`}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#D7E2D8] dark:border-[#223A2C] bg-[#FAFDFB] dark:bg-[#122219]"
                    >
                      <a
                        href={url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[#0D6E47] dark:text-[#34D399] font-semibold inline-flex items-center gap-1"
                      >
                        <ExternalLink className="w-3 h-3" />
                        Slip #{idx + 1}
                      </a>
                      {canEditSettlement && (
                        <button
                          type="button"
                          onClick={() =>
                            setExpenseForm((p) => ({
                              ...p,
                              closingSlipUrls: p.closingSlipUrls.filter((_, i) => i !== idx),
                            }))
                          }
                          aria-label={`Remove closing slip ${idx + 1}`}
                          className="text-[#991B1B] dark:text-[#FCA5A5] cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </span>
                  ))}
                  {canEditSettlement && expenseForm.closingSlipUrls.length < 10 && (
                    <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-dashed border-[#0D6E47] dark:border-[#34D399] text-[#0D6E47] dark:text-[#34D399] font-medium cursor-pointer hover:bg-[#F0F7F2] dark:hover:bg-[#15261D]">
                      <Upload className="w-3.5 h-3.5" />
                      {uploadingClosingSlips ? 'Uploading...' : 'Add Porter / Expense Slips'}
                      <input
                        type="file"
                        multiple
                        accept="image/*,application/pdf"
                        disabled={uploadingClosingSlips}
                        onChange={(e) => {
                          handleUploadClosingSlips(e.target.files);
                          e.target.value = '';
                        }}
                        className="sr-only"
                      />
                    </label>
                  )}
                </div>
              </div>
            </div>

            {canEditSettlement && (
              <div className="flex flex-wrap justify-end gap-2.5 pt-3 border-t border-[#D7E2D8] dark:border-[#1F3528]">
                <button
                  type="submit"
                  disabled={savingExpense || runningReport}
                  className="px-4 py-2 border border-[#0D6E47] dark:border-[#34D399] text-[#0D6E47] dark:text-[#34D399] rounded-xl font-semibold hover:bg-[#F0F7F2] dark:hover:bg-[#15261D] cursor-pointer disabled:opacity-50"
                >
                  {savingExpense ? 'Saving Draft...' : 'Save Expense Draft'}
                </button>
                {event.status !== 'COMPLETED' && (
                  <button
                    type="button"
                    disabled={savingExpense || runningReport}
                    onClick={() => setShowClosingModal(true)}
                    className="inline-flex items-center gap-1.5 px-5 py-2 bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:hover:bg-[#059669] text-white dark:text-[#04120B] rounded-xl font-semibold cursor-pointer disabled:opacity-50"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    Close Event &amp; Finalize Settlement
                  </button>
                )}
              </div>
            )}
          </form>

          {/* Products Sold & Field Execution Results Tagged to This Event */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl overflow-hidden">
              <div className="px-4 py-3 border-b border-[#D7E2D8] dark:border-[#1F3528] flex items-center justify-between">
                <h4 className="font-display text-sm font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                  Products Sold &amp; App Recharges ({sales.length + recharges.length})
                </h4>
                <span className="font-mono font-bold text-[#0D6E47] dark:text-[#34D399]">
                  INR {totalRevenue.toLocaleString('en-IN')}
                </span>
              </div>
              {sales.length === 0 && recharges.length === 0 ? (
                <div className="p-6 text-center text-[#617869] dark:text-[#7C9887]">
                  No sales or app recharge entries logged yet for this event.
                </div>
              ) : (
                <div className="divide-y divide-[#D7E2D8] dark:divide-[#1F3528] max-h-64 overflow-y-auto">
                  {sales.map((s: any) => (
                    <div key={s.id} className="px-4 py-2.5 flex items-center justify-between gap-2">
                      <div>
                        <div className="font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">{s.productName}</div>
                        <div className="text-[11px] text-[#617869] dark:text-[#7C9887]">
                          {s.unitsSold} units · {s.purchasersCount} buyers
                        </div>
                      </div>
                      <span className="font-mono font-bold text-[#0D6E47] dark:text-[#34D399]">
                        INR {Number(s.totalRevenue || 0).toLocaleString('en-IN')}
                      </span>
                    </div>
                  ))}
                  {recharges.map((r: any) => (
                    <div key={r.id} className="px-4 py-2.5 flex items-center justify-between gap-2">
                      <div>
                        <div className="font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                          App Wallet Recharge ({r.customerName || 'Customer'})
                        </div>
                        <div className="text-[11px] text-[#617869] dark:text-[#7C9887]">{r.planType || 'Subscription'}</div>
                      </div>
                      <span className="font-mono font-bold text-[#0D6E47] dark:text-[#34D399]">
                        INR {Number(r.rechargeAmount || 0).toLocaleString('en-IN')}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-4 space-y-3">
              <h4 className="font-display text-sm font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                Customer Feedback, Team &amp; Coupons Tagged
              </h4>
              <div className="grid grid-cols-3 gap-3 font-mono tabular-nums">
                <div className="p-2.5 rounded-xl bg-[#F0F7F2] dark:bg-[#13291E]">
                  <div className="font-sans text-[10px] text-[#0D6E47] dark:text-[#34D399]">Positive Feedback</div>
                  <div className="text-base font-bold text-[#0D6E47] dark:text-[#34D399]">
                    {feedback.filter((f: any) => f.sentiment === 'Positive').length}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-[#FEF2F2] dark:bg-[#2A1215]">
                  <div className="font-sans text-[10px] text-[#991B1B] dark:text-[#FCA5A5]">Negative / Issues</div>
                  <div className="text-base font-bold text-[#DC2626] dark:text-[#FCA5A5]">
                    {feedback.filter((f: any) => f.sentiment === 'Negative').length}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-[#FAFDFB] dark:bg-[#122219] border border-[#D7E2D8] dark:border-[#1F3528]">
                  <div className="font-sans text-[10px] text-[#425B4B] dark:text-[#A6C0B0]">Coupons / Team</div>
                  <div className="text-base font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
                    {coupons.reduce((s: number, c: any) => s + Number(c.couponsCount || 0), 0)} / {memberRoster.length}
                  </div>
                </div>
              </div>
              <div className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0] space-y-1">
                <div>
                  Team Present Logs: <strong className="text-[#0C1C12] dark:text-[#ECFDF4]">{attendance.filter((a: any) => a.status === 'Present' || a.status === 'Late').length}</strong> · Media Uploaded:{' '}
                  <strong className="text-[#0C1C12] dark:text-[#ECFDF4]">{media.length}</strong> · Competitor Notes:{' '}
                  <strong className="text-[#0C1C12] dark:text-[#ECFDF4]">{competitors.length}</strong>
                </div>
                {expenseForm.expenseNotes && (
                  <div className="p-2.5 rounded-xl bg-[#FAFDFB] dark:bg-[#122219] border border-[#D7E2D8] dark:border-[#1F3528] text-[#0C1C12] dark:text-[#ECFDF4]">
                    <strong>Expense Notes:</strong> {expenseForm.expenseNotes}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tab 7: AI Reports & Leadership Email */}
      {canManageEvents && tab === 'report' && (
        <div className="space-y-4">
          {!latestReport ? (
            <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-8 text-center space-y-3">
              <p className="font-display text-sm font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">No AI Intelligence Report generated yet</p>
              <button
                onClick={handleGenerateReportOnly}
                disabled={runningReport}
                className="px-4 py-2 bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:hover:bg-[#059669] text-white dark:text-[#04120B] rounded-xl text-xs font-semibold cursor-pointer"
              >
                Generate Report Now
              </button>
            </div>
          ) : (
            <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-5 sm:p-6 space-y-5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#D7E2D8] dark:border-[#1F3528] pb-4">
                <div>
                  <div className="text-[#425B4B] dark:text-[#A6C0B0]">
                    Report v{latestReport.reportVersion} · Status: <span className="font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">{latestReport.status}</span>
                  </div>
                  <h3 className="font-display text-base font-semibold text-[#0C1C12] dark:text-[#ECFDF4] mt-1">{latestReport.title}</h3>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      setExportingEventSheet(true);
                      setError(null);
                      setEventSheetResult(null);
                      try {
                        const salesRows = (sales || []).map((s: any) => ({
                          Product: s.productName,
                          UnitsSold: Number(s.unitsSold || 0),
                          UnitPriceINR: Number(s.unitPrice || 0),
                          TotalRevenueINR: Number(s.totalRevenue || 0),
                          Category: s.productCategory || 'Dairy',
                        }));
                        const feedbackRows = (feedback || []).map((f: any) => ({
                          CustomerName: f.customerName || 'Anonymous',
                          Sentiment: f.sentiment,
                          Severity: f.severity,
                          Product: f.product,
                          Feedback: f.feedbackText,
                        }));
                        const trialRows = (trials || []).map((t: any) => ({
                          Product: t.productName,
                          TrialsConducted: Number(t.trialsCount || 0),
                          PurchasesConverted: Number(t.convertedCount || 0),
                        }));
                        const leadRows = (leads || []).map((l: any) => ({
                          Name: l.leadName,
                          Type: l.leadType,
                          Location: l.location,
                          InterestedIn: l.interestedProducts,
                          Status: l.status,
                        }));
                        const competitorRows = (competitors || []).map((c: any) => ({
                          Brand: c.competitorBrand,
                          Product: c.competitorProduct,
                          PriceINR: Number(c.competitorPrice || 0),
                          Offers: c.promotionalOffers || '',
                        }));
                        const baseRows = salesRows.length > 0 ? salesRows : feedbackRows;
                        const res = await exportReportToGoogleSheetsWithCharts(
                          `${event.name || event.eventCode} v${latestReport.reportVersion}`,
                          baseRows,
                          {
                            'Sales & Sampling': salesRows,
                            'Customer Feedback': feedbackRows,
                            'Product Trials': trialRows,
                            'Leads & Enquiries': leadRows,
                            Competitors: competitorRows,
                          },
                          {
                            filters: {
                              EventCode: event.eventCode,
                              Date: event.eventDate || '',
                              Location: event.venueName || event.location || '',
                            },
                            eventFolder: {
                              eventName: event.name || event.eventCode,
                              eventCode: event.eventCode || '',
                            },
                          }
                        );
                        setEventSheetResult(res);
                        if (res.eventFolderLink) {
                          setEventDriveLinks((prev) => ({ ...prev, folderUrl: res.eventFolderLink }));
                        }
                      } catch (err: any) {
                        setError(err?.message || 'Failed exporting event to Google Sheets.');
                      } finally {
                        setExportingEventSheet(false);
                      }
                    }}
                    disabled={exportingEventSheet}
                    className="flex items-center gap-1.5 px-3 py-2 bg-[#16A34A] hover:bg-[#15803D] text-white rounded-xl font-medium cursor-pointer disabled:opacity-50"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    {exportingEventSheet ? 'Creating Sheet...' : 'Google Sheets (Charts)'}
                  </button>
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
                    className="flex items-center gap-1.5 px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] text-[#0C1C12] dark:text-[#ECFDF4] rounded-xl font-medium hover:bg-[#FAFDFB] dark:hover:bg-[#15261D] cursor-pointer"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    Download PDF (Charts)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const salesRows = (sales || []).map((s: any) => ({
                        Product: s.productName,
                        UnitsSold: Number(s.unitsSold || 0),
                        UnitPriceINR: Number(s.unitPrice || 0),
                        TotalRevenueINR: Number(s.totalRevenue || 0),
                        Category: s.productCategory || 'Dairy',
                      }));
                      const feedbackRows = (feedback || []).map((f: any) => ({
                        CustomerName: f.customerName || 'Anonymous',
                        Sentiment: f.sentiment,
                        Severity: f.severity,
                        Product: f.product,
                        Feedback: f.feedbackText,
                      }));
                      const competitorRows = (competitors || []).map((c: any) => ({
                        Brand: c.competitorBrand,
                        Product: c.competitorProduct,
                        PriceINR: Number(c.competitorPrice || 0),
                        Observations: c.consumerOpinion || c.promotionalOffers || '',
                      }));
                      const trialRows = (trials || []).map((t: any) => ({
                        Product: t.productName,
                        TrialsConducted: Number(t.trialsCount || 0),
                        PurchasesConverted: Number(t.convertedCount || 0),
                      }));
                      const leadRows = (leads || []).map((l: any) => ({
                        Name: l.leadName,
                        Type: l.leadType,
                        Location: l.location,
                        InterestedIn: l.interestedProducts,
                        Status: l.status,
                      }));
                      const multiSheets: Record<string, Record<string, any>[]> = {
                        'Sales & Sampling': salesRows.length > 0 ? salesRows : [{ Note: 'No sales logged' }],
                        'Customer Feedback': feedbackRows.length > 0 ? feedbackRows : [{ Note: 'No feedback logged' }],
                        'Product Trials': trialRows.length > 0 ? trialRows : [{ Note: 'No trials logged' }],
                        'Leads & Enquiries': leadRows.length > 0 ? leadRows : [{ Note: 'No leads logged' }],
                        'Competitor Intel': competitorRows.length > 0 ? competitorRows : [{ Note: 'No competitor intel logged' }],
                      };
                      exportRowsToExcel(
                        `${event.eventCode}_Visual_Intelligence_v${latestReport.reportVersion}`,
                        'Visual Dashboard',
                        salesRows.length > 0 ? salesRows : feedbackRows,
                        multiSheets,
                        {
                          title: `${event.name || event.eventCode} BTL Intelligence Report`,
                          filters: {
                            EventCode: event.eventCode,
                            Date: event.eventDate || '',
                            Location: event.venueName || event.location || '',
                          },
                        }
                      );
                    }}
                    className="flex items-center gap-1.5 px-3 py-2 border border-[#0D6E47] text-[#0D6E47] dark:text-[#34D399] rounded-xl font-medium hover:bg-[#F0F7F2] dark:hover:bg-[#15261D] cursor-pointer"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    Excel (.xlsx + Charts)
                  </button>
                  <button
                    onClick={() => setConfirmSendReportId(latestReport.id)}
                    className="flex items-center gap-1.5 px-3.5 py-2 bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:hover:bg-[#059669] text-white dark:text-[#04120B] rounded-xl font-semibold cursor-pointer"
                  >
                    <Mail className="w-3.5 h-3.5" />
                    Send Leadership Email
                  </button>
                </div>
              </div>

              {eventSheetResult && (
                <div className="p-3 bg-[#F0F7F2] dark:bg-[#13291E] border border-[#86EFAC] dark:border-[#1F3D2C] rounded-xl flex flex-wrap items-center justify-between gap-3">
                  <span className="font-medium text-[#0D6E47] dark:text-[#34D399]">
                    Google Sheet created with {eventSheetResult.chartsCreated} native interactive charts!
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    {eventSheetResult.eventFolderLink && (
                      <a
                        href={eventSheetResult.eventFolderLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-3 py-1.5 border border-[#0D6E47] text-[#0D6E47] dark:text-[#34D399] rounded-lg font-semibold"
                      >
                        <Cloud className="w-3 h-3" />
                        Event Drive Folder
                      </a>
                    )}
                    <a
                      href={eventSheetResult.spreadsheetUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-3 py-1.5 bg-[#0D6E47] text-white rounded-lg font-semibold"
                    >
                      <ExternalLink className="w-3 h-3" />
                      Open Google Sheet
                    </a>
                  </div>
                </div>
              )}

              <div>
                <h4 className="font-display font-semibold text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Executive Summary</h4>
                <p className="text-[#0C1C12] dark:text-[#ECFDF4] leading-relaxed">{latestReport.reportData?.summary}</p>
              </div>

              {latestReport.reportData?.missingDataFlags?.length > 0 && (
                <div className="p-3 bg-[#FFFBEB] dark:bg-[#241A08] border border-[#FDE68A] dark:border-[#92400E] rounded-xl text-[#92400E] dark:text-[#FDE68A]">
                  <div className="font-semibold mb-1">Missing Data Flags</div>
                  <ul className="list-disc pl-4 space-y-0.5">
                    {latestReport.reportData.missingDataFlags.map((flag: string, i: number) => (
                      <li key={i}>{flag}</li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-2 border-t border-[#D7E2D8] dark:border-[#1F3528]">
                <div className="space-y-2">
                  <div className="font-display font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">Business Opportunities</div>
                  <ul className="list-disc pl-4 space-y-1 text-[#425B4B] dark:text-[#A6C0B0]">
                    {(latestReport.reportData?.marketingIntelligence?.businessOpportunities || []).map((x: string, i: number) => (
                      <li key={i}>{x}</li>
                    ))}
                  </ul>
                </div>
                <div className="space-y-2">
                  <div className="font-display font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">Recommended Management Actions</div>
                  <ul className="list-disc pl-4 space-y-1 text-[#425B4B] dark:text-[#A6C0B0]">
                    {(latestReport.reportData?.marketingIntelligence?.recommendedActions || []).map((x: string, i: number) => (
                      <li key={i}>{x}</li>
                    ))}
                  </ul>
                </div>
              </div>

              {emails.length > 0 && (
                <div className="pt-2 border-t border-[#D7E2D8] dark:border-[#1F3528]">
                  <h4 className="font-display font-semibold text-[#0C1C12] dark:text-[#ECFDF4] mb-2">Email Delivery Audit Trail</h4>
                  <div className="space-y-1.5">
                    {emails.map((em: any) => (
                      <div key={em.id} className="flex flex-wrap justify-between py-1.5 border-b border-[#D7E2D8] dark:border-[#1F3528] text-[#0C1C12] dark:text-[#ECFDF4]">
                        <span>
                          {em.deliveryStatus} via {em.provider} → {(em.recipients || []).join(', ')}
                        </span>
                        <span className="text-[#617869] dark:text-[#7C9887] font-mono tabular-nums">{new Date(em.sentAt).toLocaleString()}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Event Closing & Expense Settlement Modal (Executives / Leadership only) */}
      {showClosingModal && canManageEvents && (
        <div
          className="fixed inset-0 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4 z-50"
          onClick={() => !runningReport && setShowClosingModal(false)}
        >
          <div
            className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-5 text-xs shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-[#D7E2D8] dark:border-[#1F3528] pb-3.5">
              <div>
                <div className="text-[11px] font-semibold text-[#0D6E47] dark:text-[#34D399]">
                  Final Event Closing &amp; Financial Settlement
                </div>
                <h3 className="font-display text-base sm:text-lg font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
                  {event.name} ({event.eventCode})
                </h3>
              </div>
              <button
                type="button"
                disabled={runningReport}
                onClick={() => setShowClosingModal(false)}
                className="p-1.5 rounded-lg border border-[#D7E2D8] dark:border-[#1F3528] text-[#425B4B] dark:text-[#A6C0B0] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">
                  Allocated Budget (INR)
                </label>
                <input
                  type="number"
                  min={0}
                  value={expenseForm.eventBudget}
                  onChange={(e) =>
                    setExpenseForm((p) => ({ ...p, eventBudget: Math.max(0, Number(e.target.value || 0)) }))
                  }
                  className="w-full px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] font-mono tabular-nums text-[#0C1C12] dark:text-[#ECFDF4]"
                />
              </div>
              <div>
                <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">
                  Community / Venue Fee Paid (INR)
                </label>
                <input
                  type="number"
                  min={0}
                  value={expenseForm.communityFeeInr}
                  onChange={(e) =>
                    setExpenseForm((p) => ({ ...p, communityFeeInr: Math.max(0, Number(e.target.value || 0)) }))
                  }
                  className="w-full px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] font-mono tabular-nums text-[#0C1C12] dark:text-[#ECFDF4]"
                />
              </div>
              <div>
                <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">
                  Porter Cost (Marketing Room → Venue) (INR)
                </label>
                <input
                  type="number"
                  min={0}
                  value={expenseForm.porterCostInr}
                  onChange={(e) =>
                    setExpenseForm((p) => ({ ...p, porterCostInr: Math.max(0, Number(e.target.value || 0)) }))
                  }
                  className="w-full px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] font-mono tabular-nums text-[#0C1C12] dark:text-[#ECFDF4]"
                />
              </div>
              <div>
                <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">
                  Miscellaneous Expenses (INR)
                </label>
                <input
                  type="number"
                  min={0}
                  value={expenseForm.miscExpenseInr}
                  onChange={(e) =>
                    setExpenseForm((p) => ({ ...p, miscExpenseInr: Math.max(0, Number(e.target.value || 0)) }))
                  }
                  className="w-full px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] font-mono tabular-nums text-[#0C1C12] dark:text-[#ECFDF4]"
                />
              </div>
              <div>
                <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">
                  Final Verified Footfall
                </label>
                <input
                  type="number"
                  min={0}
                  value={expenseForm.actualFootfall}
                  onChange={(e) =>
                    setExpenseForm((p) => ({ ...p, actualFootfall: Math.max(0, Number(e.target.value || 0)) }))
                  }
                  className="w-full px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] font-mono tabular-nums text-[#0C1C12] dark:text-[#ECFDF4]"
                />
              </div>
              <div>
                <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">
                  Final Samples Distributed
                </label>
                <input
                  type="number"
                  min={0}
                  value={expenseForm.samplesDistributed}
                  onChange={(e) =>
                    setExpenseForm((p) => ({ ...p, samplesDistributed: Math.max(0, Number(e.target.value || 0)) }))
                  }
                  className="w-full px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] font-mono tabular-nums text-[#0C1C12] dark:text-[#ECFDF4]"
                />
              </div>
            </div>

            <div>
              <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">
                Expense Notes &amp; Closing Receipts ({expenseForm.closingSlipUrls.length} attached)
              </label>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  value={expenseForm.expenseNotes}
                  onChange={(e) => setExpenseForm((p) => ({ ...p, expenseNotes: e.target.value }))}
                  placeholder="Optional Porter / misc expense notes..."
                  className="flex-1 px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4]"
                />
                <label className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-dashed border-[#0D6E47] dark:border-[#34D399] text-[#0D6E47] dark:text-[#34D399] font-medium cursor-pointer whitespace-nowrap">
                  <Upload className="w-3.5 h-3.5" />
                  {uploadingClosingSlips ? 'Uploading...' : 'Attach Closing Slips'}
                  <input
                    type="file"
                    multiple
                    accept="image/*,application/pdf"
                    disabled={uploadingClosingSlips}
                    onChange={(e) => {
                      handleUploadClosingSlips(e.target.files);
                      e.target.value = '';
                    }}
                    className="sr-only"
                  />
                </label>
              </div>
            </div>

            {/* Live Budget vs Spend & Result Calculation Card */}
            <div className="p-4 rounded-xl bg-[#FAFDFB] dark:bg-[#122219] border border-[#D7E2D8] dark:border-[#1F3528] space-y-2.5">
              <div className="font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                Calculated Budget vs. Spend &amp; Event Result
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 font-mono tabular-nums text-[11px]">
                <div>
                  <span className="font-sans text-[#617869] block">Community + Porter + Misc</span>
                  <strong className="text-[#0C1C12] dark:text-[#ECFDF4]">
                    INR {directExpenseDraftTotal.toLocaleString('en-IN')}
                  </strong>
                </div>
                <div>
                  <span className="font-sans text-[#617869] block">Team Travel Allowances</span>
                  <strong className="text-[#B45309] dark:text-[#FBBF24]">
                    INR {Math.round(totalTravelAllowanceInr).toLocaleString('en-IN')}
                  </strong>
                </div>
                <div>
                  <span className="font-sans text-[#617869] block">All-In Event Spend</span>
                  <strong className="text-[#0C1C12] dark:text-[#ECFDF4]">
                    INR {Math.round(grandTotalSpendInr).toLocaleString('en-IN')}
                  </strong>
                </div>
                <div>
                  <span className="font-sans text-[#617869] block">Products Sold / Sales + App</span>
                  <strong className="text-[#0D6E47] dark:text-[#34D399]">
                    {totalUnitsSold} u · INR {totalRevenue.toLocaleString('en-IN')}
                  </strong>
                </div>
                <div>
                  <span className="font-sans text-[#617869] block">Feedback Logged</span>
                  <strong className="text-[#0C1C12] dark:text-[#ECFDF4]">
                    +{feedback.filter((f: any) => f.sentiment === 'Positive').length} / -{feedback.filter((f: any) => f.sentiment === 'Negative').length}
                  </strong>
                </div>
                <div>
                  <span className="font-sans text-[#617869] block">Net Event ROI</span>
                  <strong
                    className={
                      settlementRoiPct >= 0
                        ? 'text-[#0D6E47] dark:text-[#34D399]'
                        : 'text-[#DC2626] dark:text-[#FCA5A5]'
                    }
                  >
                    {settlementRoiPct >= 0 ? `+${settlementRoiPct}%` : `${settlementRoiPct}%`}
                  </strong>
                </div>
              </div>
            </div>

            <label className="flex items-center gap-2 text-[#0C1C12] dark:text-[#ECFDF4] cursor-pointer">
              <input
                type="checkbox"
                checked={closeAutoReport}
                onChange={(e) => setCloseAutoReport(e.target.checked)}
                className="accent-[#0D6E47] dark:accent-[#10B981]"
              />
              <span>Automatically generate AI Intelligence Report &amp; notify Leadership Team on close</span>
            </label>

            <div className="flex justify-end gap-2.5 pt-2 border-t border-[#D7E2D8] dark:border-[#1F3528]">
              <button
                type="button"
                disabled={runningReport}
                onClick={() => setShowClosingModal(false)}
                className="px-4 py-2 border border-[#D7E2D8] dark:border-[#223A2C] text-[#0C1C12] dark:text-[#ECFDF4] rounded-xl font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={runningReport || uploadingClosingSlips}
                onClick={handleFinalizeClosing}
                className="inline-flex items-center gap-1.5 px-5 py-2 bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:hover:bg-[#059669] text-white dark:text-[#04120B] rounded-xl font-semibold cursor-pointer disabled:opacity-60"
              >
                <CheckCircle2 className="w-4 h-4" />
                {runningReport ? 'Finalizing & Closing...' : 'Confirm Close & Finalize Settlement'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Email Send Confirmation Modal */}
      {confirmSendReportId && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl max-w-md w-full p-6 space-y-4 text-xs shadow-xl">
            <h3 className="font-display text-base font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">Confirm Leadership Email Dispatch</h3>
            <p className="text-[#425B4B] dark:text-[#A6C0B0] leading-relaxed">
              This will generate and attach the formatted PDF intelligence report for <strong className="text-[#0C1C12] dark:text-[#ECFDF4]">{event.name}</strong> and send it to all configured Leadership Team recipients.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => setConfirmSendReportId(null)}
                className="px-4 py-2 border border-[#D7E2D8] dark:border-[#223A2C] text-[#0C1C12] dark:text-[#ECFDF4] hover:bg-[#FAFDFB] dark:hover:bg-[#15261D] rounded-xl font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={() => handleSendEmailConfirmed(confirmSendReportId)}
                className="px-4 py-2 bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:hover:bg-[#059669] text-white dark:text-[#04120B] rounded-xl font-semibold cursor-pointer"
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
