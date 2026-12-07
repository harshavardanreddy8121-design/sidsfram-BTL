import React, { useEffect, useMemo, useState } from 'react';
import {
  AdvancedMarker,
  Map as GoogleMap,
  Pin,
} from '@vis.gl/react-google-maps';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertCircle,
  ArrowRight,
  Building2,
  CalendarPlus,
  CheckCircle2,
  ClipboardCheck,
  Compass,
  Download,
  Dumbbell,
  Edit3,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  LayoutDashboard,
  ListChecks,
  Loader2,
  Lock,
  Map as MapIcon,
  MapPin,
  PlusCircle,
  Search,
  ShieldCheck,
  Store,
  Trash2,
  X,
  XCircle,
  Zap,
} from 'lucide-react';
import {
  exportRowsToCsv,
  exportRowsToExcel,
  exportRowsToPdf,
} from '../../lib/exportUtils';
import { isUserFullTimerOrLeader, listTeamMembers } from '../../lib/firestoreStore';
import {
  canUserAccessRecceFinance,
  clearDemoRecceDataFs,
  convertRecceToEventFs,
  deleteBtlRecceFs,
  getReccePaymentDetailsFs,
  isUserLeadershipOrAdmin,
  listFinanceAccessGrantsFs,
  listFinanceExportRowsFs,
  reviewBtlRecceApprovalFs,
  saveReccePaymentDetailsFs,
  seedDemoRecceDataFs,
  setFinanceAccessGrantFs,
  subscribeBtlReccesFs,
} from '../../lib/recceStore';
import { getTodayIsoLocal } from '../../lib/weekUtils';
import {
  BtlRecceItem,
  DbUser,
  FinanceAccessGrantItem,
  MemberTier,
  NavPage,
  RecceApprovalStatus,
  RecceCategory,
  ReccePaymentDetails,
} from '../../types';
import { DriveMediaImg } from '../DriveMediaImg';
import { RecceFormView } from './RecceFormView';
import { RecceMapDashboard } from './RecceMapDashboard';

export type RecceSectionTab =
  | 'dashboard'
  | 'add'
  | 'records'
  | 'map'
  | 'approvals'
  | 'reports';

interface BtlRecceWorkspaceProps {
  currentUser: DbUser;
  onNavigate: (page: NavPage, eventId?: string, teamTier?: MemberTier) => void;
  initialSection?: RecceSectionTab;
}

const APPROVAL_STYLES: Record<RecceApprovalStatus, string> = {
  APPROVED: 'bg-[#DCFCE7] text-[#166534] border-[#BBF7D0]',
  PENDING: 'bg-[#FEF3C7] text-[#92400E] border-[#FDE68A]',
  CHANGES_REQUESTED: 'bg-[#FFEDD5] text-[#9A3412] border-[#FED7AA]',
  REJECTED: 'bg-[#FEE2E2] text-[#991B1B] border-[#FECACA]',
};

const CATEGORY_DOTS: Record<RecceCategory, string> = {
  Community: '#2563EB',
  Gym: '#16A34A',
  'Retail Store': '#EA580C',
};

function isMapsKeyConfigured(): boolean {
  const key = String(import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '').trim();
  return Boolean(key && !key.startsWith('MY_'));
}

function formatLocationSourceLabel(source?: string | null): string {
  if (source === 'GPS') return 'Live GPS';
  if (source === 'PLACE_SEARCH') return 'Place Search';
  return 'Map Pin';
}

export const BtlRecceWorkspace: React.FC<BtlRecceWorkspaceProps> = ({
  currentUser,
  onNavigate,
  initialSection = 'dashboard',
}) => {
  const isFullTimer = isUserFullTimerOrLeader(currentUser);
  const isLeadership = isUserLeadershipOrAdmin(currentUser);

  const [section, setSection] = useState<RecceSectionTab>(() =>
    isFullTimer
      ? initialSection
      : initialSection === 'records' || initialSection === 'map'
      ? initialSection
      : 'add'
  );
  const effectiveSection: RecceSectionTab = isFullTimer
    ? section
    : section === 'records' || section === 'map'
    ? section
    : 'add';

  const [recces, setRecces] = useState<BtlRecceItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [canAccessFinance, setCanAccessFinance] = useState(false);

  // Edit state
  const [editingRecce, setEditingRecce] = useState<BtlRecceItem | null>(null);

  // Records filters
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState<'ALL' | RecceCategory>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | RecceApprovalStatus>('ALL');
  const [cityFilter, setCityFilter] = useState('ALL');

  // Detail inspector modal
  const [inspectRecce, setInspectRecce] = useState<BtlRecceItem | null>(null);
  const [inspectBank, setInspectBank] = useState<ReccePaymentDetails | null>(null);
  const [loadingInspectBank, setLoadingInspectBank] = useState(false);
  const [bankEditMode, setBankEditMode] = useState(false);
  const [bankEditForm, setBankEditForm] = useState<ReccePaymentDetails>({});
  const [savingBankEdit, setSavingBankEdit] = useState(false);

  // Delete confirmation modal
  const [confirmDeleteRecce, setConfirmDeleteRecce] = useState<BtlRecceItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Convert to Event modal
  const [convertRecce, setConvertRecce] = useState<BtlRecceItem | null>(null);
  const [convertForm, setConvertForm] = useState({
    eventDate: getTodayIsoLocal(),
    endDate: getTodayIsoLocal(),
    startTime: '06:30',
    endTime: '10:30',
    teamLeaderName: currentUser.name,
  });
  const [converting, setConverting] = useState(false);

  // Approvals state
  const [approvalNotesById, setApprovalNotesById] = useState<Record<string, string>>({});
  const [reviewingId, setReviewingId] = useState<string | null>(null);

  // Finance access management (Leadership only)
  const [execUsers, setExecUsers] = useState<DbUser[]>([]);
  const [financeGrants, setFinanceGrants] = useState<FinanceAccessGrantItem[]>([]);
  const [togglingFinanceUid, setTogglingFinanceUid] = useState<string | null>(null);

  // Export busy state
  const [exportingFinance, setExportingFinance] = useState(false);

  // Recce-only sample data busy state
  const [sampleBusy, setSampleBusy] = useState(false);
  const demoReccesCount = useMemo(() => recces.filter((r) => r.isDemo).length, [recces]);

  const handleLoadSampleRecces = async () => {
    setSampleBusy(true);
    setError(null);
    setNotice(null);
    try {
      const count = await seedDemoRecceDataFs(currentUser);
      setNotice(
        count > 0
          ? `Loaded ${count} sample BTL Recce locations (Communities, Gyms & Retail Stores) across Hyderabad. Explore Dashboard, Map, Approvals & Exports!`
          : 'Sample Recce records are already loaded.'
      );
    } catch (err: any) {
      setError(err?.message || 'Unable to load sample recce data.');
    } finally {
      setSampleBusy(false);
    }
  };

  const handleClearSampleRecces = async () => {
    setSampleBusy(true);
    setError(null);
    setNotice(null);
    try {
      const count = await clearDemoRecceDataFs(currentUser, recces);
      setNotice(`Cleared ${count} sample BTL Recce record(s).`);
    } catch (err: any) {
      setError(err?.message || 'Unable to clear sample recce data.');
    } finally {
      setSampleBusy(false);
    }
  };

  useEffect(() => {
    canUserAccessRecceFinance(currentUser)
      .then((ok) => setCanAccessFinance(ok))
      .catch(() => setCanAccessFinance(false));
  }, [currentUser.uid, currentUser.roleName]);

  useEffect(() => {
    setLoading(true);
    setError(null);
    const unsub = subscribeBtlReccesFs(
      currentUser,
      (items) => {
        setRecces(items);
        setLoading(false);
      },
      (err) => {
        setError(err.message || 'Unable to load BTL Recce records.');
        setLoading(false);
      }
    );
    return unsub;
  }, [currentUser.uid, currentUser.roleName, currentUser.memberTier]);

  useEffect(() => {
    if (!isLeadership || section !== 'approvals') return;
    Promise.all([listTeamMembers(), listFinanceAccessGrantsFs().catch(() => [])])
      .then(([teamRes, grants]) => {
        setExecUsers(
          teamRes.users.filter(
            (u) => u.isActive && u.memberTier === 'Full-Timer' && u.roleName !== 'Leadership Team'
          )
        );
        setFinanceGrants(grants);
      })
      .catch(() => {});
  }, [isLeadership, section]);

  // Fetch restricted bank details ONLY when authorized user opens inspector
  useEffect(() => {
    setInspectBank(null);
    setBankEditMode(false);
    if (!inspectRecce || !canAccessFinance || !inspectRecce.hasRestrictedBankDetails) {
      return;
    }
    let cancelled = false;
    setLoadingInspectBank(true);
    getReccePaymentDetailsFs(inspectRecce.id)
      .then((details) => {
        if (!cancelled) {
          setInspectBank(details);
          setBankEditForm(details || {});
        }
      })
      .catch(() => {
        if (!cancelled) setInspectBank(null);
      })
      .finally(() => {
        if (!cancelled) setLoadingInspectBank(false);
      });
    return () => {
      cancelled = true;
    };
  }, [inspectRecce?.id, inspectRecce?.hasRestrictedBankDetails, canAccessFinance]);

  const cities = useMemo(
    () => Array.from(new Set(recces.map((r) => r.city).filter(Boolean))).sort(),
    [recces]
  );

  const filteredRecces = useMemo(() => {
    const q = search.trim().toLowerCase();
    return recces.filter((r) => {
      if (catFilter !== 'ALL' && r.category !== catFilter) return false;
      if (statusFilter !== 'ALL' && r.approvalStatus !== statusFilter) return false;
      if (cityFilter !== 'ALL' && r.city !== cityFilter) return false;
      if (q) {
        const hay = `${r.recceCode} ${r.locationName} ${r.area} ${r.city} ${r.contactPersonName} ${r.conductedByName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [recces, search, catFilter, statusFilter, cityFilter]);

  const metrics = useMemo(() => {
    const communities = recces.filter((r) => r.category === 'Community');
    const gyms = recces.filter((r) => r.category === 'Gym');
    const retails = recces.filter((r) => r.category === 'Retail Store');
    const approved = recces.filter((r) => r.approvalStatus === 'APPROVED');
    const pending = recces.filter(
      (r) => r.approvalStatus === 'PENDING' || r.approvalStatus === 'CHANGES_REQUESTED'
    );
    const converted = recces.filter((r) => Boolean(r.convertedEventId));
    const occValues = communities
      .map((c) => c.occupancyPercent)
      .filter((v): v is number => v !== null && v !== undefined && Number.isFinite(v));
    const avgOcc =
      occValues.length > 0
        ? Number((occValues.reduce((s, n) => s + n, 0) / occValues.length).toFixed(1))
        : 0;
    const totalFlatsPipeline = communities.reduce((s, c) => s + Number(c.occupiedFlats || 0), 0);

    const byCategory = [
      { name: 'Community', count: communities.length, fill: '#2563EB' },
      { name: 'Gym', count: gyms.length, fill: '#16A34A' },
      { name: 'Retail Store', count: retails.length, fill: '#EA580C' },
    ];

    const cityCounts = new Map<string, number>();
    recces.forEach((r) => {
      const c = r.city || 'Other';
      cityCounts.set(c, (cityCounts.get(c) || 0) + 1);
    });
    const byCity = Array.from(cityCounts.entries())
      .map(([city, count]) => ({ city, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 6);

    return {
      total: recces.length,
      approvedCount: approved.length,
      pendingCount: pending.length,
      convertedCount: converted.length,
      avgOcc,
      totalFlatsPipeline,
      communitiesCount: communities.length,
      gymsCount: gyms.length,
      retailsCount: retails.length,
      byCategory,
      byCity,
    };
  }, [recces]);

  const approvalQueue = useMemo(() => {
    if (isFullTimer) return recces;
    return recces.filter((r) => r.conductedByUid === currentUser.uid || r.createdBy === currentUser.uid);
  }, [recces, isFullTimer, currentUser.uid]);

  const canEditRecce = (r: BtlRecceItem) =>
    isFullTimer ||
    (r.createdBy === currentUser.uid &&
      (r.approvalStatus === 'PENDING' || r.approvalStatus === 'CHANGES_REQUESTED'));

  const canDeleteRecce = (r: BtlRecceItem) =>
    isFullTimer || (r.createdBy === currentUser.uid && r.approvalStatus === 'PENDING');

  const handleReviewDecision = async (
    recce: BtlRecceItem,
    decision: 'APPROVED' | 'CHANGES_REQUESTED' | 'REJECTED'
  ) => {
    setReviewingId(recce.id);
    setError(null);
    setNotice(null);
    try {
      await reviewBtlRecceApprovalFs(
        currentUser,
        recce,
        decision,
        approvalNotesById[recce.id] || ''
      );
      setNotice(`${recce.locationName} marked ${decision}.`);
    } catch (err: any) {
      setError(err?.message || 'Unable to update approval status.');
    } finally {
      setReviewingId(null);
    }
  };

  const handleDeleteConfirmed = async () => {
    if (!confirmDeleteRecce) return;
    setDeleting(true);
    setError(null);
    try {
      await deleteBtlRecceFs(currentUser, confirmDeleteRecce);
      if (inspectRecce?.id === confirmDeleteRecce.id) setInspectRecce(null);
      setNotice(`Deleted recce ${confirmDeleteRecce.recceCode}.`);
      setConfirmDeleteRecce(null);
    } catch (err: any) {
      setError(err?.message || 'Failed to delete recce.');
    } finally {
      setDeleting(false);
    }
  };

  const handleConvertSubmit = async () => {
    if (!convertRecce) return;
    setConverting(true);
    setError(null);
    try {
      const created = await convertRecceToEventFs(currentUser, convertRecce, convertForm);
      setNotice(`Event ${created.eventCode} scheduled from ${convertRecce.locationName}.`);
      setConvertRecce(null);
      setInspectRecce(null);
      onNavigate('event-details', created.id);
    } catch (err: any) {
      setError(err?.message || 'Failed to convert recce into BTL event.');
    } finally {
      setConverting(false);
    }
  };

  const handleToggleFinanceGrant = async (target: DbUser, enable: boolean) => {
    setTogglingFinanceUid(target.uid);
    setError(null);
    try {
      await setFinanceAccessGrantFs(
        currentUser,
        { uid: target.uid, email: target.email, name: target.name },
        enable
      );
      const updated = await listFinanceAccessGrantsFs();
      setFinanceGrants(updated);
      setNotice(
        enable
          ? `Granted Finance Payment Details access to ${target.name}.`
          : `Revoked Finance Payment Details access from ${target.name}.`
      );
    } catch (err: any) {
      setError(err?.message || 'Failed to update Finance access.');
    } finally {
      setTogglingFinanceUid(null);
    }
  };

  const handleSaveBankEdit = async () => {
    if (!inspectRecce) return;
    setSavingBankEdit(true);
    setError(null);
    try {
      await saveReccePaymentDetailsFs(currentUser, inspectRecce.id, bankEditForm);
      const refreshed = await getReccePaymentDetailsFs(inspectRecce.id);
      setInspectBank(refreshed);
      setBankEditMode(false);
      setNotice(`Updated restricted payment vault for ${inspectRecce.locationName}.`);
    } catch (err: any) {
      setError(err?.message || 'Unable to save bank details.');
    } finally {
      setSavingBankEdit(false);
    }
  };

  // Standard operational export (STRICTLY NO BANK DETAILS)
  const buildOperationalExportRows = (list: BtlRecceItem[]) =>
    list.map((r) => ({
      'Recce Code': r.recceCode,
      Category: r.category,
      'Location Name': r.locationName,
      'FM / Branch': r.fmNumber || r.branchName || '',
      'Contact Person': r.contactPersonName,
      'Contact Number': r.contactNumber || '',
      Area: r.area,
      City: r.city,
      'PIN Code': r.pinCode || '',
      Latitude: r.latitude,
      Longitude: r.longitude,
      'Recce Date': r.recceDate,
      'Conducted By': r.conductedByName,
      'Assigned Executive': r.assignedExecutiveName || '',
      'Approval Status': r.approvalStatus,
      'Total Flats': r.totalFlats ?? '',
      'Occupied Flats': r.occupiedFlats ?? '',
      'Vacant Flats': r.vacantFlats ?? '',
      'Occupancy %': r.occupancyPercent ?? '',
      'Daily Footfall': r.estimatedDailyFootfall ?? '',
      'Stall Available': r.stallSpaceAvailable ? 'Yes' : 'No',
      Dimensions: r.stallDimensionsText || '',
      Placement: r.stallPlacement || '',
      'Electricity Available': r.electricityAvailable ? 'Yes' : 'No',
      'Commercial Status': r.commercialStatus || '',
      'Rental Quote (INR)': r.stallRentalCharges ?? '',
      'Security Deposit (INR)': r.securityDeposit ?? '',
      Remarks: r.remarks || '',
    }));

  const handleFinanceExport = async (format: 'csv' | 'excel' | 'pdf') => {
    setExportingFinance(true);
    setError(null);
    try {
      const rows = await listFinanceExportRowsFs(currentUser, filteredRecces);
      if (rows.length === 0) {
        setError('No recce records to export.');
        return;
      }
      const stamp = getTodayIsoLocal();
      if (format === 'csv') {
        exportRowsToCsv(`SidsFarm_BTL_Recce_Finance_${stamp}`, rows);
      } else if (format === 'excel') {
        exportRowsToExcel(`SidsFarm_BTL_Recce_Finance_${stamp}`, 'Finance Payment Details', rows);
      } else {
        exportRowsToPdf(
          `SidsFarm_BTL_Recce_Finance_${stamp}`,
          'BTL Recce Finance & Payment Export',
          rows
        );
      }
      setNotice(`Exported ${rows.length} finance & payment record(s) (${format.toUpperCase()}).`);
    } catch (err: any) {
      setError(err?.message || 'Finance export failed.');
    } finally {
      setExportingFinance(false);
    }
  };

  const SECTION_TABS: { id: RecceSectionTab; label: string; icon: any; badge?: number }[] = isFullTimer
    ? [
        { id: 'dashboard', label: 'Recce Dashboard', icon: LayoutDashboard },
        { id: 'add', label: editingRecce ? 'Edit Recce' : 'Add New Recce', icon: PlusCircle },
        { id: 'records', label: 'All Recce Records', icon: ListChecks, badge: recces.length },
        { id: 'map', label: 'Recce Map', icon: MapIcon },
        {
          id: 'approvals',
          label: 'Recce Approvals',
          icon: ClipboardCheck,
          badge: metrics.pendingCount > 0 ? metrics.pendingCount : undefined,
        },
        { id: 'reports', label: 'Recce Reports & Export', icon: FileSpreadsheet },
      ]
    : [
        { id: 'add', label: editingRecce ? 'Edit My Recce' : 'Add New Recce', icon: PlusCircle },
        { id: 'records', label: 'My Collected Data', icon: ListChecks, badge: recces.length },
        { id: 'map', label: 'My Collection Map', icon: MapIcon },
      ];

  return (
    <div className="space-y-5">
      {/* Workspace Header & Navigation Pills */}
      <div className="bg-white border border-[#E2EAE3] rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Compass className="w-5 h-5 text-[#166534]" />
              <h2 className="text-lg font-semibold text-[#111C14]">
                {isFullTimer ? 'BTL Recce Management' : 'BTL Recce Data Collection'}
              </h2>
            </div>
            <p className="text-xs text-[#526658] mt-0.5">
              {isFullTimer
                ? 'Site scouting, occupancy & footfall evaluation, Google Maps pinning, approvals, and restricted finance controls.'
                : 'Field data collection access (Intern) · Collect site details and view only your own collected records (how collected, what, and where).'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {isFullTimer && canAccessFinance && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#F0FDF4] border border-[#BBF7D0] text-[11px] font-medium text-[#166534]">
                <ShieldCheck className="w-3.5 h-3.5" /> Finance Vault Enabled
              </span>
            )}
            {isFullTimer &&
              (demoReccesCount === 0 ? (
                <button
                  type="button"
                  disabled={sampleBusy}
                  onClick={handleLoadSampleRecces}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#E2EAE3] bg-[#F8FAF8] text-xs font-medium text-[#111C14] hover:bg-[#F0F7F2] disabled:opacity-60 cursor-pointer whitespace-nowrap"
                >
                  {sampleBusy ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Zap className="w-3.5 h-3.5 text-[#166534]" />
                  )}
                  Load Sample Data
                </button>
              ) : (
                <button
                  type="button"
                  disabled={sampleBusy}
                  onClick={handleClearSampleRecces}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] text-xs font-medium text-[#92400E] hover:bg-[#FEF3C7] disabled:opacity-60 cursor-pointer whitespace-nowrap"
                >
                  {sampleBusy ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="w-3.5 h-3.5" />
                  )}
                  Clear Sample ({demoReccesCount})
                </button>
              ))}
            <button
              type="button"
              onClick={() => {
                setEditingRecce(null);
                setSection('add');
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#166534] text-white text-xs font-medium hover:bg-[#14532D] cursor-pointer whitespace-nowrap"
            >
              <PlusCircle className="w-3.5 h-3.5" />
              Add New Recce
            </button>
          </div>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {SECTION_TABS.map((t) => {
            const Icon = t.icon;
            const active = effectiveSection === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  if (t.id !== 'add') setEditingRecce(null);
                  setSection(t.id);
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'bg-[#0F3D22] text-[#FDE047] border-[#0F3D22]'
                    : 'bg-[#F8FAF8] text-[#111C14] border-[#E2EAE3] hover:bg-[#F0F7F2]'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{t.label}</span>
                {t.badge !== undefined && (
                  <span
                    className={`px-1.5 py-0.2 rounded text-[10px] font-mono ${
                      active ? 'bg-white/15 text-white' : 'bg-[#E2EAE3] text-[#111C14]'
                    }`}
                  >
                    {t.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#991B1B] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
          <button onClick={() => setError(null)} className="text-[#991B1B] cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {notice && (
        <div className="p-3.5 rounded-xl bg-[#F0FDF4] border border-[#BBF7D0] text-xs text-[#166534] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{notice}</span>
          </div>
          <button onClick={() => setNotice(null)} className="text-[#166534] cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-24 rounded-xl bg-white border border-[#E2EAE3] animate-pulse" />
          ))}
        </div>
      ) : (
        <>
          {/* 1. RECCE DASHBOARD (Full-Timer / Leadership only) */}
          {isFullTimer && effectiveSection === 'dashboard' && (
            <div className="space-y-5">
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3.5">
                {[
                  {
                    label: 'Total Recces',
                    val: metrics.total,
                    sub: `${metrics.communitiesCount} Comm · ${metrics.gymsCount} Gym · ${metrics.retailsCount} Retail`,
                  },
                  {
                    label: 'Approved Sites',
                    val: metrics.approvedCount,
                    sub: 'Ready for activation',
                  },
                  {
                    label: 'Pending Review',
                    val: metrics.pendingCount,
                    sub: 'Awaiting executive sign-off',
                  },
                  {
                    label: 'Avg Occupancy %',
                    val: `${metrics.avgOcc}%`,
                    sub: 'Across communities',
                  },
                  {
                    label: 'Occupied Flats Pool',
                    val: metrics.totalFlatsPipeline.toLocaleString('en-IN'),
                    sub: 'Reachable households',
                  },
                  {
                    label: 'Converted Events',
                    val: metrics.convertedCount,
                    sub: 'Scheduled on BTL calendar',
                  },
                ].map((kpi) => (
                  <div
                    key={kpi.label}
                    className="bg-white border border-[#E2EAE3] rounded-xl p-4 flex flex-col justify-between"
                  >
                    <div className="text-[11px] font-medium text-[#526658]">{kpi.label}</div>
                    <div className="text-2xl font-bold font-mono tabular-nums text-[#111C14] mt-1">
                      {kpi.val}
                    </div>
                    <div className="text-[11px] text-[#526658] mt-1 truncate">{kpi.sub}</div>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                {/* Category Breakdown Chart */}
                <div className="bg-white border border-[#E2EAE3] rounded-xl p-5">
                  <h3 className="text-sm font-semibold text-[#111C14] mb-1">
                    Recces by Location Category
                  </h3>
                  <p className="text-[11px] text-[#526658] mb-4">
                    Blue: Communities · Green: Gyms · Orange: Retail Stores
                  </p>
                  <div className="h-52">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={metrics.byCategory}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#E2EAE3" />
                        <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#526658' }} />
                        <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#526658' }} />
                        <Tooltip />
                        <Bar dataKey="count" radius={[6, 6, 0, 0]}>
                          {metrics.byCategory.map((entry) => (
                            <Cell key={entry.name} fill={entry.fill} />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                {/* City Spread */}
                <div className="bg-white border border-[#E2EAE3] rounded-xl p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-[#111C14]">Top Cities Scouted</h3>
                    <button
                      type="button"
                      onClick={() => setSection('map')}
                      className="text-xs text-[#166534] font-medium hover:underline cursor-pointer"
                    >
                      Open Map →
                    </button>
                  </div>
                  {metrics.byCity.length === 0 ? (
                    <div className="text-xs text-[#526658] py-8 text-center">
                      No cities logged yet. Add your first recce to build territory coverage.
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {metrics.byCity.map((c) => {
                        const pct = metrics.total > 0 ? Math.round((c.count / metrics.total) * 100) : 0;
                        return (
                          <div key={c.city} className="space-y-1 text-xs">
                            <div className="flex justify-between">
                              <span className="font-medium text-[#111C14]">{c.city}</span>
                              <span className="font-mono text-[#526658]">
                                {c.count} ({pct}%)
                              </span>
                            </div>
                            <div className="h-2 rounded-full bg-[#F3F7F4] overflow-hidden">
                              <div
                                className="h-full bg-[#166534] rounded-full"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Recent Recces */}
                <div className="bg-white border border-[#E2EAE3] rounded-xl p-5 flex flex-col">
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="text-sm font-semibold text-[#111C14]">Recent Recce Logs</h3>
                    <button
                      type="button"
                      onClick={() => setSection('records')}
                      className="text-xs text-[#166534] font-medium hover:underline cursor-pointer"
                    >
                      View All →
                    </button>
                  </div>
                  {recces.length === 0 ? (
                    <div className="flex-1 flex flex-col items-center justify-center text-center py-6 space-y-2">
                      <MapPin className="w-6 h-6 text-[#166534] opacity-60" />
                      <p className="text-xs text-[#526658]">
                        No location recces submitted yet.
                      </p>
                      <div className="flex flex-wrap items-center justify-center gap-2">
                        <button
                          type="button"
                          onClick={() => setSection('add')}
                          className="px-3 py-1.5 rounded-lg bg-[#166534] text-white text-xs font-medium cursor-pointer"
                        >
                          + Create First Recce
                        </button>
                        <button
                          type="button"
                          disabled={sampleBusy}
                          onClick={handleLoadSampleRecces}
                          className="px-3 py-1.5 rounded-lg border border-[#E2EAE3] bg-[#F8FAF8] text-[#111C14] text-xs font-medium hover:bg-[#F0F7F2] disabled:opacity-60 cursor-pointer"
                        >
                          {sampleBusy ? 'Loading...' : 'Load Sample Recces'}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="divide-y divide-[#E2EAE3] text-xs">
                      {recces.slice(0, 5).map((r) => (
                        <div
                          key={r.id}
                          onClick={() => setInspectRecce(r)}
                          className="py-2.5 flex items-center justify-between gap-2 cursor-pointer hover:bg-[#F8FAF8] px-1 rounded"
                        >
                          <div className="min-w-0">
                            <div className="font-medium text-[#111C14] truncate flex items-center gap-1.5">
                              <span
                                className="w-2 h-2 rounded-full shrink-0"
                                style={{ backgroundColor: CATEGORY_DOTS[r.category] }}
                              />
                              <span className="truncate">{r.locationName}</span>
                            </div>
                            <div className="text-[11px] text-[#526658] truncate">
                              {r.area}, {r.city} · {r.recceDate}
                            </div>
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded border text-[10px] font-medium shrink-0 ${
                              APPROVAL_STYLES[r.approvalStatus]
                            }`}
                          >
                            {r.approvalStatus}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* 2. ADD / EDIT RECCE */}
          {effectiveSection === 'add' && (
            <RecceFormView
              currentUser={currentUser}
              canAccessFinance={isFullTimer && canAccessFinance}
              editingRecce={editingRecce}
              onSaved={(saved) => {
                setNotice(
                  editingRecce
                    ? `Updated ${editingRecce.locationName}.`
                    : `Saved recce ${saved?.recceCode || ''} successfully.`
                );
                setEditingRecce(null);
                setSection('records');
              }}
              onCancel={() => {
                setEditingRecce(null);
                setSection('records');
              }}
            />
          )}

          {/* 3. RECCE RECORDS (Full team for Full-Timers; own collected data only for Interns) */}
          {effectiveSection === 'records' && (
            <div className="space-y-4">
              {!isFullTimer && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div className="bg-white border border-[#E2EAE3] rounded-xl p-3.5">
                    <div className="text-[11px] text-[#526658]">Collected by You</div>
                    <div className="text-xl font-bold font-mono text-[#111C14] mt-0.5">
                      {recces.length} site{recces.length === 1 ? '' : 's'}
                    </div>
                    <div className="text-[11px] text-[#526658] mt-0.5">
                      {metrics.communitiesCount} Comm · {metrics.gymsCount} Gym · {metrics.retailsCount} Retail
                    </div>
                  </div>
                  <div className="bg-white border border-[#E2EAE3] rounded-xl p-3.5">
                    <div className="text-[11px] text-[#526658]">How Captured (Live GPS)</div>
                    <div className="text-xl font-bold font-mono text-[#166534] mt-0.5">
                      {recces.filter((r) => r.locationSource === 'GPS').length} / {recces.length}
                    </div>
                    <div className="text-[11px] text-[#526658] mt-0.5">
                      Remaining captured via Place Search / Map Pin
                    </div>
                  </div>
                  <div className="bg-white border border-[#E2EAE3] rounded-xl p-3.5">
                    <div className="text-[11px] text-[#526658]">Review Progress</div>
                    <div className="text-xl font-bold font-mono text-[#111C14] mt-0.5">
                      {metrics.approvedCount} approved · {metrics.pendingCount} pending
                    </div>
                    <div className="text-[11px] text-[#526658] mt-0.5">
                      Visible only for sites you personally scouted
                    </div>
                  </div>
                </div>
              )}

              <div className="bg-white border border-[#E2EAE3] rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-[#526658] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search name, code, area, POC..."
                    className="w-full pl-9 pr-3 py-2 border border-[#E2EAE3] rounded-lg focus:outline-none focus:border-[#166534]"
                  />
                </div>
                <select
                  value={catFilter}
                  onChange={(e) => setCatFilter(e.target.value as any)}
                  className="px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white"
                >
                  <option value="ALL">All Categories</option>
                  <option value="Community">Community</option>
                  <option value="Gym">Gym</option>
                  <option value="Retail Store">Retail Store</option>
                </select>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as any)}
                  className="px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white"
                >
                  <option value="ALL">All Approval Statuses</option>
                  <option value="APPROVED">Approved</option>
                  <option value="PENDING">Pending</option>
                  <option value="CHANGES_REQUESTED">Changes Requested</option>
                  <option value="REJECTED">Rejected</option>
                </select>
                <select
                  value={cityFilter}
                  onChange={(e) => setCityFilter(e.target.value)}
                  className="px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white"
                >
                  <option value="ALL">All Cities</option>
                  {cities.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              {filteredRecces.length === 0 ? (
                <div className="bg-white border border-[#E2EAE3] rounded-xl p-10 text-center space-y-2 text-xs text-[#526658]">
                  <p>No recce records match your filters.</p>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingRecce(null);
                      setSection('add');
                    }}
                    className="px-4 py-2 rounded-lg bg-[#166534] text-white font-medium cursor-pointer"
                  >
                    + Add New Recce
                  </button>
                </div>
              ) : (
                <div className="bg-white border border-[#E2EAE3] rounded-xl overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead className="bg-[#F8FAF8] border-b border-[#E2EAE3] text-[11px] text-[#526658]">
                        <tr>
                          <th className="py-3 px-4 font-semibold">What (Location & Code)</th>
                          <th className="py-3 px-4 font-semibold">Category</th>
                          <th className="py-3 px-4 font-semibold">Where (Address & Coords)</th>
                          <th className="py-3 px-4 font-semibold">Scale / Reach</th>
                          <th className="py-3 px-4 font-semibold">Stall, Power & Quote</th>
                          <th className="py-3 px-4 font-semibold">Who & How Collected</th>
                          <th className="py-3 px-4 font-semibold">Status</th>
                          <th className="py-3 px-4 font-semibold text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E2EAE3]">
                        {filteredRecces.map((r) => (
                          <tr key={r.id} className="hover:bg-[#F8FAF8]">
                            <td className="py-3 px-4">
                              <div className="font-semibold text-[#111C14] flex items-center gap-1.5">
                                <span>{r.locationName}</span>
                                {r.isDemo && (
                                  <span className="px-1.5 py-0.5 rounded bg-[#FEF3C7] text-[#92400E] border border-[#FDE68A] text-[9px] font-mono uppercase">
                                    Sample
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] font-mono text-[#526658]">
                                {r.recceCode} · {r.photoUrls.length} photo{r.photoUrls.length === 1 ? '' : 's'}
                              </div>
                            </td>
                            <td className="py-3 px-4">
                              <span className="inline-flex items-center gap-1.5 font-medium text-[#111C14]">
                                <span
                                  className="w-2 h-2 rounded-full"
                                  style={{ backgroundColor: CATEGORY_DOTS[r.category] }}
                                />
                                {r.category}
                              </span>
                            </td>
                            <td className="py-3 px-4 max-w-[220px]">
                              <div className="text-[#111C14] font-medium">
                                {r.area}, {r.city}
                              </div>
                              <div className="text-[11px] text-[#526658] truncate" title={r.fullAddress}>
                                {r.fullAddress}
                              </div>
                              <div className="text-[10px] font-mono text-[#526658]">
                                {r.latitude.toFixed(4)}, {r.longitude.toFixed(4)}
                              </div>
                            </td>
                            <td className="py-3 px-4 font-mono tabular-nums">
                              {r.category === 'Community' ? (
                                <div>
                                  <div className="font-semibold text-[#166534]">
                                    {r.occupancyPercent !== null && r.occupancyPercent !== undefined
                                      ? `${r.occupancyPercent}% occ`
                                      : '—'}
                                  </div>
                                  <div className="text-[11px] text-[#526658]">
                                    {r.occupiedFlats ?? '—'}/{r.totalFlats ?? '—'} flats
                                  </div>
                                </div>
                              ) : (
                                <div>
                                  <div className="font-semibold text-[#111C14]">
                                    {r.estimatedDailyFootfall
                                      ? `${r.estimatedDailyFootfall}/day`
                                      : '—'}
                                  </div>
                                  <div className="text-[11px] text-[#526658]">
                                    {r.storeType || (r.membershipEstimate ? `${r.membershipEstimate} members` : 'Est. footfall')}
                                  </div>
                                </div>
                              )}
                            </td>
                            <td className="py-3 px-4">
                              <div className="text-[#111C14]">
                                {r.stallSpaceAvailable ? 'Stall OK' : 'No Stall'} ·{' '}
                                {r.electricityAvailable ? 'Power OK' : 'No Power'}
                              </div>
                              <div className="text-[11px] text-[#526658] font-mono">
                                {r.commercialStatus || '—'}
                                {r.stallRentalCharges ? ` · INR ${r.stallRentalCharges.toLocaleString('en-IN')}` : ''}
                              </div>
                            </td>
                            <td className="py-3 px-4">
                              <div className="text-[#111C14] font-medium">{r.conductedByName}</div>
                              <div className="text-[11px] text-[#526658]">
                                {r.conductedByTier} · {r.recceDate}
                              </div>
                              <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded bg-[#F0F7F2] border border-[#BBF7D0] text-[10px] font-medium text-[#166534]">
                                {formatLocationSourceLabel(r.locationSource)}
                              </span>
                            </td>
                            <td className="py-3 px-4">
                              <span
                                className={`inline-block px-2 py-0.5 rounded border text-[10px] font-semibold ${
                                  APPROVAL_STYLES[r.approvalStatus]
                                }`}
                              >
                                {r.approvalStatus}
                              </span>
                            </td>
                            <td className="py-3 px-4 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setInspectRecce(r)}
                                  className="px-2.5 py-1 rounded border border-[#E2EAE3] bg-white hover:bg-[#F3F7F4] font-medium text-[#111C14] cursor-pointer"
                                >
                                  View
                                </button>
                                {canEditRecce(r) && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingRecce(r);
                                      setSection('add');
                                    }}
                                    className="p-1.5 rounded border border-[#E2EAE3] bg-white hover:bg-[#F3F7F4] text-[#166534] cursor-pointer"
                                    title="Edit recce"
                                  >
                                    <Edit3 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                                {canDeleteRecce(r) && (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteRecce(r)}
                                    className="p-1.5 rounded border border-[#FECACA] bg-white hover:bg-[#FEF2F2] text-[#DC2626] cursor-pointer"
                                    title="Delete recce"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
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

          {/* 4. RECCE MAP */}
          {effectiveSection === 'map' && (
            <RecceMapDashboard recces={recces} onSelectRecce={(r) => setInspectRecce(r)} />
          )}

          {/* 5. RECCE APPROVALS (Full-Timer / Leadership only) */}
          {isFullTimer && effectiveSection === 'approvals' && (
            <div className="space-y-5">
              {!isFullTimer && (
                <div className="p-3.5 rounded-xl bg-[#EFF6FF] border border-[#BFDBFE] text-xs text-[#1E40AF]">
                  Intern View: Showing approval progress for locations you scouted. Approvals and rejections are completed by Marketing Executives, Team Leaders, or Leadership.
                </div>
              )}

              <div className="space-y-3">
                {approvalQueue.length === 0 ? (
                  <div className="bg-white border border-[#E2EAE3] rounded-xl p-8 text-center text-xs text-[#526658]">
                    No recces in the approval queue.
                  </div>
                ) : (
                  approvalQueue.map((r) => (
                    <div
                      key={r.id}
                      className="bg-white border border-[#E2EAE3] rounded-xl p-4 sm:p-5 space-y-3 text-xs"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className="w-2.5 h-2.5 rounded-full"
                              style={{ backgroundColor: CATEGORY_DOTS[r.category] }}
                            />
                            <span className="font-semibold text-sm text-[#111C14]">
                              {r.locationName}
                            </span>
                            <span className="font-mono text-[11px] text-[#526658]">
                              ({r.recceCode})
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${
                                APPROVAL_STYLES[r.approvalStatus]
                              }`}
                            >
                              {r.approvalStatus}
                            </span>
                          </div>
                          <div className="text-[11px] text-[#526658] mt-1">
                            {r.category} · {r.area}, {r.city} · Conducted by{' '}
                            <strong className="text-[#111C14]">{r.conductedByName}</strong> on{' '}
                            {r.recceDate}
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setInspectRecce(r)}
                            className="px-3 py-1.5 rounded-lg border border-[#E2EAE3] hover:bg-[#F3F7F4] font-medium cursor-pointer"
                          >
                            Inspect Full Recce
                          </button>
                          {isFullTimer && r.approvalStatus === 'APPROVED' && !r.convertedEventId && (
                            <button
                              type="button"
                              onClick={() => setConvertRecce(r)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#166534] text-white font-medium hover:bg-[#14532D] cursor-pointer"
                            >
                              <CalendarPlus className="w-3.5 h-3.5" />
                              Create BTL Event
                            </button>
                          )}
                          {r.convertedEventId && (
                            <button
                              type="button"
                              onClick={() => onNavigate('event-details', r.convertedEventId!)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#F0FDF4] border border-[#BBF7D0] text-[#166534] font-medium cursor-pointer"
                            >
                              View Event <ArrowRight className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 bg-[#F8FAF8] p-3 rounded-lg border border-[#E2EAE3] text-[11px]">
                        <div>
                          <span className="text-[#526658]">Scale / Footfall: </span>
                          <strong className="font-mono text-[#111C14]">
                            {r.category === 'Community'
                              ? `${r.occupiedFlats ?? '—'}/${r.totalFlats ?? '—'} (${r.occupancyPercent ?? '—'}%)`
                              : `${r.estimatedDailyFootfall ?? '—'}/day`}
                          </strong>
                        </div>
                        <div>
                          <span className="text-[#526658]">Stall Space: </span>
                          <strong className="text-[#111C14]">
                            {r.stallSpaceAvailable ? 'Yes' : 'No'} ({r.stallPlacement || '—'})
                          </strong>
                        </div>
                        <div>
                          <span className="text-[#526658]">Power: </span>
                          <strong className="text-[#111C14]">
                            {r.electricityAvailable ? 'Available' : 'No'}
                          </strong>
                        </div>
                        <div>
                          <span className="text-[#526658]">Quote: </span>
                          <strong className="font-mono text-[#111C14]">
                            {r.commercialStatus || '—'}{' '}
                            {r.stallRentalCharges ? `· INR ${r.stallRentalCharges}` : ''}
                          </strong>
                        </div>
                      </div>

                      {r.approvalNotes && (
                        <div className="text-[11px] bg-[#FFFBEB] border border-[#FDE68A] rounded-lg px-3 py-2 text-[#78350F]">
                          <strong>Reviewer Notes ({r.approvedByName || 'Reviewer'}):</strong>{' '}
                          {r.approvalNotes}
                        </div>
                      )}

                      {isFullTimer && (
                        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-1">
                          <input
                            type="text"
                            value={approvalNotesById[r.id] ?? ''}
                            onChange={(e) =>
                              setApprovalNotesById((prev) => ({ ...prev, [r.id]: e.target.value }))
                            }
                            placeholder="Add approval / rejection / change request notes..."
                            className="flex-1 px-3 py-2 border border-[#E2EAE3] rounded-lg focus:outline-none focus:border-[#166534]"
                          />
                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            <button
                              type="button"
                              disabled={reviewingId === r.id}
                              onClick={() => handleReviewDecision(r, 'APPROVED')}
                              className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-[#166534] text-white font-medium hover:bg-[#14532D] disabled:opacity-50 cursor-pointer"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Approve
                            </button>
                            <button
                              type="button"
                              disabled={reviewingId === r.id}
                              onClick={() => handleReviewDecision(r, 'CHANGES_REQUESTED')}
                              className="px-3 py-2 rounded-lg border border-[#FDBA74] bg-[#FFF7ED] text-[#9A3412] font-medium hover:bg-[#FFEDD5] disabled:opacity-50 cursor-pointer"
                            >
                              Request Changes
                            </button>
                            <button
                              type="button"
                              disabled={reviewingId === r.id}
                              onClick={() => handleReviewDecision(r, 'REJECTED')}
                              className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] text-[#991B1B] font-medium hover:bg-[#FEE2E2] disabled:opacity-50 cursor-pointer"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              Reject
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>

              {/* Leadership Finance & Banking Vault Access Management */}
              {isLeadership && (
                <div className="bg-white border border-[#E2EAE3] rounded-xl p-5 space-y-3">
                  <div className="flex items-start gap-2">
                    <ShieldCheck className="w-5 h-5 text-[#166534] shrink-0 mt-0.5" />
                    <div>
                      <h4 className="text-sm font-semibold text-[#111C14]">
                        Finance & Banking Payment Access Control (Leadership Only)
                      </h4>
                      <p className="text-xs text-[#526658] mt-0.5">
                        Leadership Team members always have access. Explicitly authorize trusted Marketing Executives below to view or export stored vendor bank account details.
                      </p>
                    </div>
                  </div>
                  {execUsers.length === 0 ? (
                    <div className="text-xs text-[#526658]">
                      No non-leadership Full-Timer Marketing Executives registered yet.
                    </div>
                  ) : (
                    <div className="divide-y divide-[#E2EAE3] border border-[#E2EAE3] rounded-lg">
                      {execUsers.map((u) => {
                        const grant = financeGrants.find((g) => g.uid === u.uid);
                        const active = Boolean(grant?.isActive);
                        return (
                          <div
                            key={u.uid}
                            className="px-4 py-3 flex items-center justify-between gap-3 text-xs"
                          >
                            <div>
                              <div className="font-medium text-[#111C14]">{u.name}</div>
                              <div className="text-[11px] text-[#526658]">
                                {u.roleName} · {u.region || 'Hyderabad'}
                              </div>
                            </div>
                            <button
                              type="button"
                              disabled={togglingFinanceUid === u.uid}
                              onClick={() => handleToggleFinanceGrant(u, !active)}
                              className={`px-3 py-1.5 rounded-lg font-medium border cursor-pointer ${
                                active
                                  ? 'bg-[#DCFCE7] border-[#BBF7D0] text-[#166534]'
                                  : 'bg-white border-[#E2EAE3] text-[#526658] hover:bg-[#F3F7F4]'
                              }`}
                            >
                              {togglingFinanceUid === u.uid
                                ? 'Updating...'
                                : active
                                ? 'Finance Authorized ✓'
                                : 'Grant Finance Access'}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* 6. RECCE REPORTS & EXPORT (Full-Timer / Leadership only) */}
          {isFullTimer && effectiveSection === 'reports' && (
            <div className="space-y-5">
              {/* Operational Export (Strictly excludes bank details) */}
              <div className="bg-white border border-[#E2EAE3] rounded-xl p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="text-base font-semibold text-[#111C14]">
                      Operational Recce Reports & Export
                    </h3>
                    <p className="text-xs text-[#526658] mt-0.5">
                      Export location inventory, community occupancy %, footfall, stall specs, electricity readiness, and non-sensitive commercial quotes across {filteredRecces.length} filtered record(s). Bank account details are automatically excluded.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={filteredRecces.length === 0}
                      onClick={() =>
                        exportRowsToCsv(
                          `SidsFarm_BTL_Recce_Operational_${getTodayIsoLocal()}`,
                          buildOperationalExportRows(filteredRecces)
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#E2EAE3] bg-white hover:bg-[#F3F7F4] text-xs font-medium text-[#111C14] disabled:opacity-50 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" /> CSV
                    </button>
                    <button
                      type="button"
                      disabled={filteredRecces.length === 0}
                      onClick={() =>
                        exportRowsToExcel(
                          `SidsFarm_BTL_Recce_Operational_${getTodayIsoLocal()}`,
                          'Recce Operational Data',
                          buildOperationalExportRows(filteredRecces)
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#166534] bg-[#F0F7F2] hover:bg-[#DCFCE7] text-xs font-medium text-[#166534] disabled:opacity-50 cursor-pointer"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5" /> Excel (.xlsx)
                    </button>
                    <button
                      type="button"
                      disabled={filteredRecces.length === 0}
                      onClick={() =>
                        exportRowsToPdf(
                          `SidsFarm_BTL_Recce_Operational_${getTodayIsoLocal()}`,
                          'BTL Recce Operational Summary',
                          buildOperationalExportRows(filteredRecces)
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#166534] text-white hover:bg-[#14532D] text-xs font-medium disabled:opacity-50 cursor-pointer"
                    >
                      <FileText className="w-3.5 h-3.5" /> PDF Summary
                    </button>
                  </div>
                </div>

                {/* Quick Summary Table by Category */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs pt-2 border-t border-[#E2EAE3]">
                  {(['Community', 'Gym', 'Retail Store'] as RecceCategory[]).map((cat) => {
                    const list = recces.filter((r) => r.category === cat);
                    const appCount = list.filter((r) => r.approvalStatus === 'APPROVED').length;
                    const avgRent = (() => {
                      const rents = list
                        .map((r) => r.stallRentalCharges)
                        .filter((v): v is number => v !== null && v !== undefined && v > 0);
                      return rents.length
                        ? Math.round(rents.reduce((s, n) => s + n, 0) / rents.length)
                        : 0;
                    })();
                    return (
                      <div
                        key={cat}
                        className="p-3.5 rounded-lg border border-[#E2EAE3] bg-[#F8FAF8] space-y-1"
                      >
                        <div className="font-semibold text-[#111C14] flex items-center gap-1.5">
                          <span
                            className="w-2.5 h-2.5 rounded-full"
                            style={{ backgroundColor: CATEGORY_DOTS[cat] }}
                          />
                          {cat}
                        </div>
                        <div className="text-[#526658]">
                          Total: <strong className="text-[#111C14] font-mono">{list.length}</strong> · Approved:{' '}
                          <strong className="text-[#166534] font-mono">{appCount}</strong>
                        </div>
                        <div className="text-[#526658]">
                          Avg Quoted Rental:{' '}
                          <strong className="text-[#111C14] font-mono">
                            INR {avgRent.toLocaleString('en-IN')}
                          </strong>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Restricted Finance & Payment Export */}
              {canAccessFinance ? (
                <div className="bg-[#FFFBEB] border border-[#FDE68A] rounded-xl p-5 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5">
                      <ShieldCheck className="w-5 h-5 text-[#B45309] shrink-0 mt-0.5" />
                      <div>
                        <h3 className="text-sm font-semibold text-[#78350F]">
                          Authorized Finance & Banking Payment Export
                        </h3>
                        <p className="text-xs text-[#92400E] mt-0.5">
                          Restricted export including Account Holder Name, Bank Name, Account Number, IFSC Code, UPI ID, GST Details, Payment Terms, and Due Dates. Every export is recorded in the security audit trail.
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={exportingFinance || filteredRecces.length === 0}
                        onClick={() => handleFinanceExport('csv')}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#FCD34D] bg-white hover:bg-[#FEF3C7] text-xs font-medium text-[#78350F] disabled:opacity-50 cursor-pointer"
                      >
                        {exportingFinance ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                        Finance CSV
                      </button>
                      <button
                        type="button"
                        disabled={exportingFinance || filteredRecces.length === 0}
                        onClick={() => handleFinanceExport('excel')}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#B45309] text-white hover:bg-[#92400E] text-xs font-medium disabled:opacity-50 cursor-pointer"
                      >
                        <FileSpreadsheet className="w-3.5 h-3.5" />
                        Finance Excel (.xlsx)
                      </button>
                      <button
                        type="button"
                        disabled={exportingFinance || filteredRecces.length === 0}
                        onClick={() => handleFinanceExport('pdf')}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#B45309] bg-white hover:bg-[#FEF3C7] text-xs font-medium text-[#B45309] disabled:opacity-50 cursor-pointer"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        Finance PDF
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="bg-white border border-[#E2EAE3] rounded-xl p-5 flex items-center gap-3 text-xs text-[#526658]">
                  <Lock className="w-5 h-5 text-[#92400E] shrink-0" />
                  <div>
                    <div className="font-semibold text-[#111C14]">
                      Finance & Banking Payment Export Restricted
                    </div>
                    <p className="mt-0.5">
                      Vendor bank account numbers, IFSC codes, UPI IDs, and GST payment exports are accessible only to authorized Leadership & Finance users.
                    </p>
                  </div>
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* DETAIL INSPECTOR MODAL */}
      {inspectRecce && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-3 sm:p-5 overflow-y-auto">
          <div className="bg-white border border-[#E2EAE3] rounded-xl max-w-4xl w-full max-h-[90vh] flex flex-col overflow-hidden shadow-xl">
            <div className="px-5 py-4 border-b border-[#E2EAE3] flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: CATEGORY_DOTS[inspectRecce.category] }}
                  />
                  <h3 className="text-base font-semibold text-[#111C14] truncate">
                    {inspectRecce.locationName}
                  </h3>
                  <span
                    className={`px-2 py-0.5 rounded border text-[10px] font-semibold shrink-0 ${
                      APPROVAL_STYLES[inspectRecce.approvalStatus]
                    }`}
                  >
                    {inspectRecce.approvalStatus}
                  </span>
                </div>
                <div className="text-[11px] font-mono text-[#526658] mt-0.5">
                  {inspectRecce.recceCode} · {inspectRecce.category} · {inspectRecce.area},{' '}
                  {inspectRecce.city}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setInspectRecce(null)}
                className="p-1.5 rounded-lg hover:bg-[#F3F7F4] cursor-pointer"
              >
                <X className="w-5 h-5 text-[#526658]" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5 text-xs">
              {/* Mini Map + Location Info */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="rounded-xl overflow-hidden border border-[#E2EAE3] h-52 bg-[#F8FAF8]">
                  {isMapsKeyConfigured() ? (
                    <GoogleMap
                      defaultCenter={{ lat: inspectRecce.latitude, lng: inspectRecce.longitude }}
                      defaultZoom={15}
                      mapId="DEMO_MAP_ID"
                      internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
                      streetViewControl={false}
                      mapTypeControl={false}
                    >
                      <AdvancedMarker
                        position={{ lat: inspectRecce.latitude, lng: inspectRecce.longitude }}
                        title={inspectRecce.locationName}
                      >
                        <Pin
                          background={CATEGORY_DOTS[inspectRecce.category]}
                          borderColor="#111C14"
                          glyphColor="#FFFFFF"
                        />
                      </AdvancedMarker>
                    </GoogleMap>
                  ) : (
                    <div className="h-full flex items-center justify-center text-[#526658]">
                      Coords: {inspectRecce.latitude}, {inspectRecce.longitude}
                    </div>
                  )}
                </div>

                <div className="space-y-2.5 bg-[#F8FAF8] p-4 rounded-xl border border-[#E2EAE3]">
                  <div className="font-semibold text-[#111C14]">Who, How Collected & Where</div>
                  <div>
                    <span className="text-[#526658]">Who Collected: </span>
                    <span className="font-medium text-[#111C14]">
                      {inspectRecce.conductedByName} ({inspectRecce.conductedByTier}) on{' '}
                      {inspectRecce.recceDate}
                    </span>
                  </div>
                  <div>
                    <span className="text-[#526658]">How Collected: </span>
                    <span className="inline-block px-2 py-0.5 rounded bg-[#F0F7F2] border border-[#BBF7D0] text-[11px] font-medium text-[#166534]">
                      {formatLocationSourceLabel(inspectRecce.locationSource)}
                    </span>
                    {inspectRecce.gpsAccuracyMeters ? (
                      <span className="text-[#526658] font-mono text-[11px] ml-1.5">
                        (±{inspectRecce.gpsAccuracyMeters}m)
                      </span>
                    ) : null}
                  </div>
                  <div>
                    <span className="text-[#526658]">Where (Address): </span>
                    <span className="text-[#111C14]">{inspectRecce.fullAddress}</span>
                    {inspectRecce.pinCode ? ` (${inspectRecce.pinCode})` : ''}
                  </div>
                  <div>
                    <span className="text-[#526658]">Area & City: </span>
                    <span className="text-[#111C14]">
                      {inspectRecce.area}, {inspectRecce.city}
                    </span>
                  </div>
                  <div>
                    <span className="text-[#526658]">POC / Manager: </span>
                    <span className="font-medium text-[#111C14]">
                      {inspectRecce.contactPersonName}
                    </span>
                    {inspectRecce.contactNumber ? ` · ${inspectRecce.contactNumber}` : ''}
                  </div>
                  <div className="font-mono text-[11px] text-[#526658]">
                    GPS: {inspectRecce.latitude.toFixed(6)}, {inspectRecce.longitude.toFixed(6)}
                  </div>
                  <a
                    href={`https://www.google.com/maps/search/?api=1&query=${inspectRecce.latitude},${inspectRecce.longitude}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[#166534] font-medium hover:underline"
                  >
                    Open in Google Maps <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              </div>

              {/* Metrics & Stall Summary */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {inspectRecce.category === 'Community' ? (
                  <>
                    <div className="p-3 rounded-lg border border-[#E2EAE3]">
                      <div className="text-[11px] text-[#526658]">Total Flats</div>
                      <div className="text-base font-bold font-mono">{inspectRecce.totalFlats ?? '—'}</div>
                    </div>
                    <div className="p-3 rounded-lg border border-[#E2EAE3]">
                      <div className="text-[11px] text-[#526658]">Occupied / Vacant</div>
                      <div className="text-base font-bold font-mono">
                        {inspectRecce.occupiedFlats ?? '—'} / {inspectRecce.vacantFlats ?? '—'}
                      </div>
                    </div>
                    <div className="p-3 rounded-lg border border-[#BBF7D0] bg-[#F0FDF4]">
                      <div className="text-[11px] text-[#166534]">Occupancy %</div>
                      <div className="text-base font-bold font-mono text-[#166534]">
                        {inspectRecce.occupancyPercent ?? '—'}%
                      </div>
                    </div>
                    <div className="p-3 rounded-lg border border-[#E2EAE3]">
                      <div className="text-[11px] text-[#526658]">Category / Towers</div>
                      <div className="text-sm font-semibold">
                        {inspectRecce.communityCategory || '—'} · {inspectRecce.towersCount ?? '—'} towers
                      </div>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="p-3 rounded-lg border border-[#E2EAE3]">
                      <div className="text-[11px] text-[#526658]">Est. Daily Footfall</div>
                      <div className="text-base font-bold font-mono">
                        {inspectRecce.estimatedDailyFootfall?.toLocaleString('en-IN') ?? '—'}
                      </div>
                    </div>
                    <div className="p-3 rounded-lg border border-[#E2EAE3]">
                      <div className="text-[11px] text-[#526658]">
                        {inspectRecce.category === 'Gym' ? 'Membership Est.' : 'Store Type'}
                      </div>
                      <div className="text-sm font-semibold">
                        {inspectRecce.category === 'Gym'
                          ? inspectRecce.membershipEstimate ?? '—'
                          : inspectRecce.storeType || '—'}
                      </div>
                    </div>
                  </>
                )}
                <div className="p-3 rounded-lg border border-[#E2EAE3]">
                  <div className="text-[11px] text-[#526658]">Stall & Placement</div>
                  <div className="text-sm font-semibold">
                    {inspectRecce.stallSpaceAvailable ? 'Available' : 'No'} ·{' '}
                    {inspectRecce.stallPlacement || '—'} ({inspectRecce.stallDimensionsText || '—'})
                  </div>
                </div>
                <div className="p-3 rounded-lg border border-[#E2EAE3]">
                  <div className="text-[11px] text-[#526658]">Commercial Quote</div>
                  <div className="text-sm font-semibold font-mono">
                    {inspectRecce.commercialStatus || '—'}{' '}
                    {inspectRecce.stallRentalCharges
                      ? `· INR ${inspectRecce.stallRentalCharges.toLocaleString('en-IN')}`
                      : ''}
                  </div>
                </div>
              </div>

              {/* Facilities & Remarks */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-[#F8FAF8] p-4 rounded-xl border border-[#E2EAE3]">
                <div className="space-y-1.5">
                  <div className="font-semibold text-[#111C14]">Electricity & Site Facilities</div>
                  <div>
                    Electricity: <strong>{inspectRecce.electricityAvailable ? 'Yes' : 'No'}</strong> ·
                    Provided by Venue:{' '}
                    <strong>{inspectRecce.electricityProvidedByCommunity ? 'Yes' : 'No'}</strong> ·
                    Socket Near Stall:{' '}
                    <strong>{inspectRecce.powerSocketNearStall ? 'Yes' : 'No'}</strong>
                  </div>
                  <div>
                    Water: <strong>{inspectRecce.waterAvailability ? 'Yes' : 'No'}</strong> · Rain Shelter:{' '}
                    <strong>{inspectRecce.rainProtection ? 'Yes' : 'No'}</strong> · Parking:{' '}
                    <strong>{inspectRecce.parkingAvailability ? 'Yes' : 'No'}</strong>
                  </div>
                  {inspectRecce.additionalElectricityCharges && (
                    <div>Electricity Charges: {inspectRecce.additionalElectricityCharges}</div>
                  )}
                  {inspectRecce.otherFacilities && (
                    <div>Other Facilities: {inspectRecce.otherFacilities}</div>
                  )}
                </div>
                <div className="space-y-1.5">
                  <div className="font-semibold text-[#111C14]">Permissions & Field Remarks</div>
                  <div>Permission Status: {inspectRecce.permissionStatus || '—'}</div>
                  <div>
                    Branding: <strong>{inspectRecce.brandingPermission ? 'Allowed' : 'No'}</strong>
                    {inspectRecce.category === 'Community' &&
                      ` · Canopy: ${inspectRecce.canopyPermission ? 'Allowed' : 'No'}`}
                    {inspectRecce.category === 'Retail Store' &&
                      ` · Sampling: ${inspectRecce.samplingPermission ? 'Allowed' : 'No'} · Display: ${
                        inspectRecce.productDisplayPermission ? 'Allowed' : 'No'
                      }`}
                  </div>
                  {inspectRecce.remarks && (
                    <div className="text-[#526658] pt-1">{inspectRecce.remarks}</div>
                  )}
                </div>
              </div>

              {/* Photos */}
              {inspectRecce.photoUrls.length > 0 && (
                <div className="space-y-2">
                  <div className="font-semibold text-[#111C14]">
                    Site Photos ({inspectRecce.photoUrls.length})
                  </div>
                  <div className="grid grid-cols-3 sm:grid-cols-5 gap-2.5">
                    {inspectRecce.photoUrls.map((url, idx) => (
                      <a
                        key={`${url}-${idx}`}
                        href={url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="rounded-lg overflow-hidden border border-[#E2EAE3] aspect-square block bg-[#F8FAF8]"
                      >
                        <DriveMediaImg
                          fileUrl={url}
                          driveWebViewLink={inspectRecce.photoDriveLinks?.[idx] || null}
                          alt={`Site photo ${idx + 1}`}
                          className="w-full h-full object-cover"
                        />
                      </a>
                    ))}
                  </div>
                </div>
              )}

              {/* Restricted Bank Details Panel (Hidden from Intern Data Collection view) */}
              {isFullTimer && (
              <div className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-semibold text-[#78350F]">
                    {canAccessFinance ? (
                      <ShieldCheck className="w-4 h-4 text-[#166534]" />
                    ) : (
                      <Lock className="w-4 h-4 text-[#B45309]" />
                    )}
                    <span>Restricted Banking & Payment Vault</span>
                  </div>
                  {canAccessFinance && !bankEditMode && (
                    <button
                      type="button"
                      onClick={() => setBankEditMode(true)}
                      className="px-2.5 py-1 rounded border border-[#FCD34D] bg-white text-[11px] font-medium text-[#78350F] hover:bg-[#FEF3C7] cursor-pointer"
                    >
                      {inspectBank ? 'Edit Bank Details' : 'Add Bank Details'}
                    </button>
                  )}
                </div>

                {!canAccessFinance ? (
                  <p className="text-[11px] text-[#92400E]">
                    Access Restricted: Bank account numbers, IFSC codes, UPI IDs, and GST payment details are locked and viewable only by explicitly authorized Management & Finance users.
                  </p>
                ) : loadingInspectBank ? (
                  <p className="text-[11px] text-[#92400E]">Loading banking details...</p>
                ) : bankEditMode ? (
                  <div className="space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                      <input
                        type="text"
                        value={bankEditForm.accountHolderName || ''}
                        onChange={(e) =>
                          setBankEditForm({ ...bankEditForm, accountHolderName: e.target.value })
                        }
                        placeholder="Account Holder Name"
                        className="px-2.5 py-1.5 bg-white border border-[#FDE68A] rounded"
                      />
                      <input
                        type="text"
                        value={bankEditForm.bankName || ''}
                        onChange={(e) =>
                          setBankEditForm({ ...bankEditForm, bankName: e.target.value })
                        }
                        placeholder="Bank Name"
                        className="px-2.5 py-1.5 bg-white border border-[#FDE68A] rounded"
                      />
                      <input
                        type="text"
                        value={bankEditForm.accountNumber || ''}
                        onChange={(e) =>
                          setBankEditForm({ ...bankEditForm, accountNumber: e.target.value })
                        }
                        placeholder="Account Number"
                        className="px-2.5 py-1.5 bg-white border border-[#FDE68A] rounded font-mono"
                      />
                      <input
                        type="text"
                        value={bankEditForm.ifscCode || ''}
                        onChange={(e) =>
                          setBankEditForm({
                            ...bankEditForm,
                            ifscCode: e.target.value.toUpperCase(),
                          })
                        }
                        placeholder="IFSC Code"
                        className="px-2.5 py-1.5 bg-white border border-[#FDE68A] rounded font-mono uppercase"
                      />
                      <input
                        type="text"
                        value={bankEditForm.upiId || ''}
                        onChange={(e) =>
                          setBankEditForm({ ...bankEditForm, upiId: e.target.value })
                        }
                        placeholder="UPI ID"
                        className="px-2.5 py-1.5 bg-white border border-[#FDE68A] rounded"
                      />
                      <input
                        type="text"
                        value={bankEditForm.gstDetails || ''}
                        onChange={(e) =>
                          setBankEditForm({
                            ...bankEditForm,
                            gstDetails: e.target.value.toUpperCase(),
                          })
                        }
                        placeholder="GST Number"
                        className="px-2.5 py-1.5 bg-white border border-[#FDE68A] rounded font-mono uppercase"
                      />
                      <input
                        type="date"
                        value={bankEditForm.paymentDueDate || ''}
                        onChange={(e) =>
                          setBankEditForm({ ...bankEditForm, paymentDueDate: e.target.value })
                        }
                        className="px-2.5 py-1.5 bg-white border border-[#FDE68A] rounded"
                      />
                      <input
                        type="text"
                        value={bankEditForm.paymentTerms || ''}
                        onChange={(e) =>
                          setBankEditForm({ ...bankEditForm, paymentTerms: e.target.value })
                        }
                        placeholder="Payment Terms"
                        className="px-2.5 py-1.5 bg-white border border-[#FDE68A] rounded"
                      />
                    </div>
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setBankEditMode(false)}
                        className="px-3 py-1.5 rounded border border-[#E2EAE3] bg-white cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={savingBankEdit}
                        onClick={handleSaveBankEdit}
                        className="px-3 py-1.5 rounded bg-[#166534] text-white font-medium cursor-pointer"
                      >
                        {savingBankEdit ? 'Saving...' : 'Save Bank Details'}
                      </button>
                    </div>
                  </div>
                ) : !inspectBank ? (
                  <p className="text-[11px] text-[#92400E]">
                    No banking details recorded for this site yet.
                  </p>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-[11px]">
                    <div>
                      <div className="text-[#92400E]">Account Holder</div>
                      <div className="font-semibold text-[#111C14]">
                        {inspectBank.accountHolderName || '—'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[#92400E]">Bank Name</div>
                      <div className="font-semibold text-[#111C14]">
                        {inspectBank.bankName || '—'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[#92400E]">Account Number</div>
                      <div className="font-semibold font-mono text-[#111C14]">
                        {inspectBank.accountNumber || '—'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[#92400E]">IFSC Code</div>
                      <div className="font-semibold font-mono text-[#111C14]">
                        {inspectBank.ifscCode || '—'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[#92400E]">UPI ID</div>
                      <div className="font-semibold text-[#111C14]">
                        {inspectBank.upiId || '—'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[#92400E]">GST Details</div>
                      <div className="font-semibold font-mono text-[#111C14]">
                        {inspectBank.gstDetails || '—'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[#92400E]">Payment Due Date</div>
                      <div className="font-semibold font-mono text-[#111C14]">
                        {inspectBank.paymentDueDate || '—'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[#92400E]">Terms</div>
                      <div className="font-semibold text-[#111C14]">
                        {inspectBank.paymentTerms || '—'}
                      </div>
                    </div>
                  </div>
                )}
              </div>
              )}
            </div>

            <div className="px-5 py-3.5 border-t border-[#E2EAE3] bg-[#F8FAF8] flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2">
                {canEditRecce(inspectRecce) && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = inspectRecce;
                      setInspectRecce(null);
                      setEditingRecce(target);
                      setSection('add');
                    }}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#E2EAE3] bg-white hover:bg-[#F3F7F4] font-medium cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" /> Edit Recce
                  </button>
                )}
                {isFullTimer && inspectRecce.approvalStatus === 'APPROVED' && !inspectRecce.convertedEventId && (
                  <button
                    type="button"
                    onClick={() => setConvertRecce(inspectRecce)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#166534] text-white font-medium hover:bg-[#14532D] cursor-pointer"
                  >
                    <CalendarPlus className="w-3.5 h-3.5" /> Convert to BTL Event
                  </button>
                )}
                {inspectRecce.convertedEventId && (
                  <button
                    type="button"
                    onClick={() => {
                      const evId = inspectRecce.convertedEventId!;
                      setInspectRecce(null);
                      onNavigate('event-details', evId);
                    }}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#F0FDF4] border border-[#BBF7D0] text-[#166534] font-medium cursor-pointer"
                  >
                    Open Linked Event <ArrowRight className="w-3 h-3" />
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => setInspectRecce(null)}
                className="px-4 py-1.5 rounded-lg border border-[#E2EAE3] bg-white font-medium cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* DELETE CONFIRMATION MODAL */}
      {confirmDeleteRecce && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white border border-[#E2EAE3] rounded-xl max-w-md w-full p-5 space-y-4 text-xs shadow-xl">
            <h4 className="text-sm font-semibold text-[#991B1B]">Delete Recce Record?</h4>
            <p className="text-[#526658]">
              This will permanently remove <strong>{confirmDeleteRecce.locationName}</strong> (
              {confirmDeleteRecce.recceCode}).
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteRecce(null)}
                className="px-3.5 py-2 rounded-lg border border-[#E2EAE3] font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleDeleteConfirmed}
                className="px-4 py-2 rounded-lg bg-[#DC2626] text-white font-medium cursor-pointer disabled:opacity-50"
              >
                {deleting ? 'Deleting...' : 'Delete Permanently'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CONVERT APPROVED RECCE TO EVENT MODAL */}
      {convertRecce && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white border border-[#E2EAE3] rounded-xl max-w-md w-full p-5 space-y-4 text-xs shadow-xl">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-semibold text-[#111C14]">
                Convert Approved Recce to BTL Event
              </h4>
              <button onClick={() => setConvertRecce(null)} className="cursor-pointer">
                <X className="w-4 h-4 text-[#526658]" />
              </button>
            </div>
            <p className="text-[#526658]">
              Pre-fills venue, category, location, and rental budget from{' '}
              <strong className="text-[#111C14]">{convertRecce.locationName}</strong>.
            </p>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-medium text-[#526658] mb-1">Start Date</label>
                <input
                  type="date"
                  value={convertForm.eventDate}
                  onChange={(e) => setConvertForm({ ...convertForm, eventDate: e.target.value })}
                  className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-[#526658] mb-1">End Date</label>
                <input
                  type="date"
                  value={convertForm.endDate}
                  onChange={(e) => setConvertForm({ ...convertForm, endDate: e.target.value })}
                  className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-[#526658] mb-1">Start Time</label>
                <input
                  type="time"
                  value={convertForm.startTime}
                  onChange={(e) => setConvertForm({ ...convertForm, startTime: e.target.value })}
                  className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-[#526658] mb-1">End Time</label>
                <input
                  type="time"
                  value={convertForm.endTime}
                  onChange={(e) => setConvertForm({ ...convertForm, endTime: e.target.value })}
                  className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg"
                />
              </div>
            </div>
            <div>
              <label className="block font-medium text-[#526658] mb-1">Assigned POC / Leader</label>
              <input
                type="text"
                value={convertForm.teamLeaderName}
                onChange={(e) => setConvertForm({ ...convertForm, teamLeaderName: e.target.value })}
                className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg"
              />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setConvertRecce(null)}
                className="px-3.5 py-2 rounded-lg border border-[#E2EAE3] font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={converting}
                onClick={handleConvertSubmit}
                className="px-4 py-2 rounded-lg bg-[#166534] text-white font-medium hover:bg-[#14532D] cursor-pointer disabled:opacity-50"
              >
                {converting ? 'Creating Event...' : 'Create BTL Event'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
