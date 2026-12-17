import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  Briefcase,
  Check,
  ChevronRight,
  ClipboardList,
  Database,
  PauseCircle,
  PlayCircle,
  Plus,
  RefreshCw,
  Share2,
  ShieldCheck,
  Trash2,
  UserPlus,
} from 'lucide-react';
import {
  clearDemoDatasetFs,
  deleteAccessPolicyFs,
  getTeamTargetsConfigFs,
  isUserFullTimerOrLeader,
  isUserLeadership,
  listAccessPoliciesFs,
  listAuditLogsFs,
  listEventsFs,
  listNotificationsFs,
  listTeamMembers,
  listTeamProductivityDataFs,
  markAllNotificationsReadFs,
  seedDemoDatasetFs,
  setAccessPolicyActiveFs,
  TeamProductivityDataset,
  updateMemberRole,
  upsertAccessPolicyFs,
} from '../lib/firestoreStore';
import { seedDemoRecceDataFs } from '../lib/recceStore';
import { ToastAlertItem } from './MilestoneToastContainer';
import {
  MemberActivityInspectorModal,
  MemberActivityRecord,
} from './MemberActivityInspectorModal';
import { TeamProductivityHeatmap } from './TeamProductivityHeatmap';
import { GoogleDriveSyncPanel } from './GoogleDriveSyncPanel';
import { ShareAppModal } from './ShareAppModal';
import {
  AccessPolicyItem,
  BtlEvent,
  DbUser,
  MemberTier,
  NotificationItem,
  TeamTargetsConfig,
  UserRole,
} from '../types';

const REGIONS = ['Hyderabad', 'Bengaluru', 'Pune', 'Vijayawada', 'Other'];

export type AccountOnboardingType = 'Leadership' | 'Full-Timer' | 'Intern';

export const TeamManagementView: React.FC<{
  currentUser: DbUser;
  initialOnboardingTier?: MemberTier;
  initialAccountType?: AccountOnboardingType;
  allowLeadershipManagement?: boolean;
}> = ({ currentUser, initialOnboardingTier, initialAccountType, allowLeadershipManagement = false }) => {
  const [users, setUsers] = useState<DbUser[]>([]);
  const [policies, setPolicies] = useState<AccessPolicyItem[]>([]);
  const [events, setEvents] = useState<BtlEvent[]>([]);

  const isAdmin = Boolean(allowLeadershipManagement && isUserLeadership(currentUser));
  const resolvedInitialType: AccountOnboardingType = !isAdmin
    ? 'Intern'
    : initialAccountType === 'Leadership'
    ? 'Leadership'
    : initialAccountType === 'Intern' || initialOnboardingTier === 'Intern'
    ? 'Intern'
    : 'Full-Timer';

  // Leadership / Marketing Executive / Intern Onboarding Form
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newRegion, setNewRegion] = useState('Hyderabad');
  const [newAssignedEvent, setNewAssignedEvent] = useState('');
  const [newNotes, setNewNotes] = useState('');
  const [accountType, setAccountType] = useState<AccountOnboardingType>(resolvedInitialType);
  const [newTier, setNewTier] = useState<MemberTier>(resolvedInitialType === 'Intern' ? 'Intern' : 'Full-Timer');
  const [newRole, setNewRole] = useState<UserRole>(
    resolvedInitialType === 'Leadership'
      ? 'Leadership Team'
      : resolvedInitialType === 'Full-Timer'
      ? 'Team Leader'
      : 'Team Member'
  );
  const [policyFilter, setPolicyFilter] = useState<'ALL' | 'Leadership' | 'Full-Timer' | 'Intern'>('ALL');

  const [loading, setLoading] = useState(true);
  const [heatmapLoading, setHeatmapLoading] = useState(true);
  const [productivityData, setProductivityData] = useState<TeamProductivityDataset | null>(null);
  const [teamTargets, setTeamTargets] = useState<TeamTargetsConfig | null>(null);
  const [selectedHeatmapMember, setSelectedHeatmapMember] = useState<string>(currentUser.name);
  const [inspectedMember, setInspectedMember] = useState<MemberActivityRecord | null>(null);
  const heatmapSectionRef = useRef<HTMLDivElement | null>(null);
  const onboardingCardRef = useRef<HTMLDivElement | null>(null);
  const [savingPolicy, setSavingPolicy] = useState(false);
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const canManageAccess = isUserFullTimerOrLeader(currentUser);

  useEffect(() => {
    if (!isAdmin) {
      selectAccountType('Intern');
      return;
    }
    if (initialAccountType) {
      selectAccountType(initialAccountType);
      return;
    }
    if (!initialOnboardingTier) return;
    selectAccountType(initialOnboardingTier === 'Intern' ? 'Intern' : 'Full-Timer');
  }, [initialOnboardingTier, initialAccountType, isAdmin]);

  const selectAccountType = (type: AccountOnboardingType) => {
    const safeType: AccountOnboardingType = !isAdmin ? 'Intern' : type;
    setAccountType(safeType);
    if (safeType === 'Leadership') {
      setNewTier('Full-Timer');
      setNewRole('Leadership Team');
    } else if (safeType === 'Full-Timer') {
      setNewTier('Full-Timer');
      setNewRole('Team Leader');
    } else {
      setNewTier('Intern');
      setNewRole('Team Member');
    }
    setError(null);
  };

  const loadProductivity = async () => {
    setHeatmapLoading(true);
    try {
      const prod = await listTeamProductivityDataFs(currentUser);
      setProductivityData(prod);
      if (prod?.directoryMembers?.length > 0) {
        setSelectedHeatmapMember((prev) => {
          const exists = prod.directoryMembers.some(
            (m) => m.name.toLowerCase() === String(prev || '').trim().toLowerCase()
          );
          if (exists) return prev;
          return prod.directoryMembers[0].name;
        });
      }
    } catch {
      // keep existing dataset if productivity fetch hits transient error
    } finally {
      setHeatmapLoading(false);
    }
  };

  const loadTeam = async () => {
    setLoading(true);
    try {
      const [res, pols, evs, tgtCfg] = await Promise.all([
        listTeamMembers(),
        canManageAccess ? listAccessPoliciesFs().catch(() => []) : Promise.resolve([]),
        listEventsFs({ scope: 'all', userRole: currentUser.roleName }).catch(() => []),
        getTeamTargetsConfigFs().catch(() => null),
      ]);
      setUsers(res.users || []);
      setPolicies(pols);
      setEvents(evs);
      if (tgtCfg) setTeamTargets(tgtCfg);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTeam();
    loadProductivity();
  }, []);

  const selectMemberForHeatmap = (memberName: string, shouldScroll = false) => {
    if (!memberName.trim()) return;
    setSelectedHeatmapMember(memberName);
    if (shouldScroll) {
      setTimeout(() => {
        heatmapSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }, 40);
    }
  };

  const buildMemberActivityRecord = useMemo(() => {
    return (profile: {
      name: string;
      uid?: string | null;
      email?: string | null;
      memberTier: 'Full-Timer' | 'Intern' | 'Leadership';
      roleLabel?: string;
      region?: string;
    }): MemberActivityRecord => {
      const cleanName = String(profile.name || '').trim();
      const key = cleanName.toLowerCase();
      const emailPrefix = profile.email ? String(profile.email).split('@')[0].trim().toLowerCase() : '';
      const ds = productivityData;
      const evMap = new Map<string, BtlEvent>((ds?.events || events).map((e) => [e.id, e]));

      const matchesName = (raw: string | undefined | null): boolean => {
        const clean = String(raw || '').trim().toLowerCase();
        if (!clean) return false;
        return clean === key || (Boolean(emailPrefix) && clean === emailPrefix);
      };

      const belongs = (item: any, allowDemoFallbackToPoc: boolean): boolean => {
        const actor = String(item.actorName || '').trim().toLowerCase();
        if (item.hasExplicitActorName && actor) return matchesName(actor);
        if (item.isDemo) {
          if (actor && matchesName(actor)) return true;
          if (allowDemoFallbackToPoc) {
            const ev = evMap.get(item.eventId);
            const owner = String(ev?.pocName || ev?.teamLeaderName || '').trim();
            return Boolean(owner && matchesName(owner));
          }
          return false;
        }
        if (profile.uid && item.actorUid === profile.uid) return true;
        return Boolean(actor && matchesName(actor));
      };

      const evIdSet = new Set<string>();
      for (const ev of ds?.events || events) {
        const isLead = matchesName(ev.teamLeaderName) || matchesName(ev.pocName);
        const isAssigned =
          (Array.isArray(ev.assignedMemberNames) && ev.assignedMemberNames.some((n) => matchesName(n))) ||
          (Boolean(profile.email) &&
            Array.isArray(ev.assignedEmails) &&
            ev.assignedEmails.some((em) => String(em || '').trim().toLowerCase() === String(profile.email).trim().toLowerCase()));
        if (isLead || isAssigned) evIdSet.add(ev.id);
      }

      for (const tm of ds?.eventTeamMembers || []) {
        if (matchesName(tm.memberName)) evIdSet.add(tm.eventId);
      }

      let attendanceDaysPresent = 0;
      let attendanceDaysLate = 0;
      for (const att of ds?.attendance || []) {
        if (!matchesName(att.memberName)) continue;
        evIdSet.add(att.eventId);
        if (att.status === 'Present') attendanceDaysPresent += 1;
        if (att.status === 'Late') {
          attendanceDaysPresent += 1;
          attendanceDaysLate += 1;
        }
      }

      const mSales = (ds?.sales || []).filter((s) => belongs(s, true));
      const mFeedback = (ds?.feedback || []).filter((f) => belongs(f, true));
      const mLeads = (ds?.leads || []).filter((l) => belongs(l, false));
      const mCoupons = (ds?.coupons || []).filter((c) => belongs(c, false));
      const mRecharges = (ds?.recharges || []).filter((r) => belongs(r, false));
      const mMedia = (ds?.media || []).filter((m) => belongs(m, false));

      for (const rec of [...mSales, ...mFeedback, ...mLeads, ...mCoupons, ...mRecharges, ...mMedia]) {
        if (rec.eventId) evIdSet.add(rec.eventId);
      }

      const participatedEvents = Array.from(evIdSet)
        .map((id) => evMap.get(id))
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

      const salesRevenue = mSales.reduce((s: number, x: any) => s + Number(x.totalRevenue || 0), 0);
      const unitsSold = mSales
        .filter((x: any) => x.recordType !== 'sampling')
        .reduce((s: number, x: any) => s + Number(x.unitsSold || 0), 0);
      const feedbackCount = mFeedback.length;
      const positiveFeedback = mFeedback.filter((f: any) => f.sentiment === 'Positive').length;
      const negativeFeedback = mFeedback.filter((f: any) => f.sentiment === 'Negative').length;
      const neutralFeedback = Math.max(0, feedbackCount - positiveFeedback - negativeFeedback);
      const rechargesCount = mRecharges.filter(
        (r: any) => Boolean(r.recharged) || Number(r.rechargeAmount || 0) > 0
      ).length;
      const appInstallsCount = mRecharges.filter((r: any) => Boolean(r.appInstalled)).length;
      const rechargeAmount = mRecharges.reduce((s: number, r: any) => s + Number(r.rechargeAmount || 0), 0);
      const couponsCount = mCoupons.reduce((s: number, c: any) => s + Number(c.couponsCount || 0), 0);

      return {
        name: cleanName,
        uid: profile.uid || null,
        email: profile.email || undefined,
        memberTier: profile.memberTier,
        roleLabel: profile.roleLabel,
        region: profile.region || 'Hyderabad',
        scopeLabel: 'All Recorded Activity',
        eventsParticipated: participatedEvents.length,
        attendanceDaysPresent,
        attendanceDaysLate,
        rechargesCount,
        appInstallsCount,
        rechargeAmount,
        leadsCount: mLeads.length,
        feedbackCount,
        positiveFeedback,
        negativeFeedback,
        neutralFeedback,
        salesRevenue,
        unitsSold,
        couponsCount,
        mediaCount: mMedia.length,
        participatedEvents,
        recentRecharges: mRecharges.map((r: any) => {
          const ev = evMap.get(r.eventId);
          return {
            id: r.id,
            eventCode: ev?.eventCode,
            eventName: r.eventName || ev?.name,
            customerName: r.customerName || 'App Subscriber',
            mobileMasked: r.mobileMasked || '',
            rechargeAmount: Number(r.rechargeAmount || 0),
            appInstalled: Boolean(r.appInstalled),
            recharged: Boolean(r.recharged),
            date: String(r.activityDate || r.rechargeDate || '').slice(0, 10),
          };
        }),
        recentLeads: mLeads.map((l: any) => {
          const ev = evMap.get(l.eventId);
          return {
            id: l.id,
            eventCode: ev?.eventCode,
            eventName: l.eventName || ev?.name,
            leadName: l.leadName || 'Walk-in Visitor',
            leadType: l.leadType || 'Consumer Subscription',
            mobileMasked: l.mobileMasked || '',
            interestedProducts: l.interestedProducts || '',
            status: l.status || 'New',
            date: String(l.activityDate || l.leadDate || '').slice(0, 10),
          };
        }),
        recentFeedbacks: mFeedback.map((f: any) => {
          const ev = evMap.get(f.eventId);
          return {
            id: f.id,
            eventCode: ev?.eventCode,
            eventName: f.eventName || ev?.name,
            feedbackCode: f.feedbackCode,
            customerName: f.customerName || 'Walk-in Customer',
            sentiment: f.sentiment || 'Positive',
            product: f.product || '',
            feedbackText: f.feedbackText || '',
            date: String(f.activityDate || f.feedbackDate || '').slice(0, 10),
          };
        }),
      };
    };
  }, [productivityData, events]);

  const handleRoleChange = async (user: DbUser, nextRole: UserRole, nextTier?: MemberTier) => {
    setError(null);
    setMsg(null);
    try {
      const targetTier = nextTier || user.memberTier || 'Intern';
      await updateMemberRole(currentUser, user.id, nextRole, undefined, undefined, targetTier);
      setMsg(
        `Updated ${user.name} (${targetTier === 'Full-Timer' ? 'Marketing Executive' : 'Intern'} · ${nextRole}).`
      );
      await loadTeam();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleAddPolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newEmail.trim()) return;
    setSavingPolicy(true);
    setError(null);
    setMsg(null);
    try {
      const effectiveTier: MemberTier = !isAdmin
        ? 'Intern'
        : accountType === 'Intern'
        ? 'Intern'
        : 'Full-Timer';
      const effectiveRole: UserRole = !isAdmin
        ? 'Team Member'
        : accountType === 'Leadership'
        ? 'Leadership Team'
        : accountType === 'Full-Timer'
        ? newRole
        : 'Team Member';

      await upsertAccessPolicyFs(currentUser, newEmail, effectiveTier, effectiveRole, {
        name: newName,
        phone: newPhone,
        region: newRegion,
        assignedEventName: newAssignedEvent,
        notes: newNotes,
        isActive: true,
      });

      const cleanEmail = newEmail.trim().toLowerCase();
      const label = newName.trim() || cleanEmail;
      setMsg(
        effectiveRole === 'Leadership Team'
          ? `${label} added to Leadership Team (${cleanEmail}). They can now sign in via Leadership Login.`
          : effectiveTier === 'Full-Timer'
          ? `${label} added as Marketing Executive with full dashboard access (${cleanEmail}). They can now sign in via Executives Login.`
          : `${label} added as Intern (${cleanEmail}). They can now sign in via Interns Login.`
      );
      setNewName('');
      setNewEmail('');
      setNewPhone('');
      setNewAssignedEvent('');
      setNewNotes('');
      await Promise.all([loadTeam(), loadProductivity()]);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSavingPolicy(false);
    }
  };

  const handleToggleActive = async (p: AccessPolicyItem) => {
    setError(null);
    setMsg(null);
    try {
      const next = p.isActive === false;
      await setAccessPolicyActiveFs(currentUser, p.id, next);
      setMsg(`${p.name || p.email} access ${next ? 'activated' : 'paused'}.`);
      await loadTeam();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleDeletePolicy = async (id: string) => {
    setError(null);
    try {
      await deleteAccessPolicyFs(currentUser, id);
      await loadTeam();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const joinedEmails = new Set(users.map((u) => (u.email || '').toLowerCase()));
  const leadershipPoliciesCount = policies.filter((p) => p.roleName === 'Leadership Team').length;
  const execPoliciesCount = policies.filter((p) => p.memberTier === 'Full-Timer' && p.roleName !== 'Leadership Team').length;
  const internPoliciesCount = policies.filter((p) => p.memberTier === 'Intern').length;

  const filteredPolicies = useMemo(() => {
    const visiblePolicies = isAdmin
      ? policies
      : policies.filter((p) => p.memberTier === 'Intern' && p.roleName === 'Team Member');
    if (policyFilter === 'ALL') return visiblePolicies;
    if (policyFilter === 'Leadership') return visiblePolicies.filter((p) => p.roleName === 'Leadership Team');
    if (policyFilter === 'Full-Timer') return visiblePolicies.filter((p) => p.memberTier === 'Full-Timer' && p.roleName !== 'Leadership Team');
    return visiblePolicies.filter((p) => p.memberTier === 'Intern');
  }, [policies, policyFilter, isAdmin]);

  const inputCls =
    'w-full px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white text-[#111C14] placeholder:text-[#6B7F71] focus:outline-none focus:border-[#166534] disabled:opacity-60';

  return (
    <div className="space-y-6">
      {/* Header Summary */}
      <div className="bg-white border border-[#E2EAE3] rounded-xl p-4 sm:p-5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[#111C14]">
              {isAdmin ? 'Team, Leadership & Executive Access' : 'Intern Access Management'}
            </h2>
            <p className="text-xs text-[#526658] mt-0.5">
              {isAdmin
                ? 'Authorize Leadership Team (office analytics & KPR targets), Marketing Executives (field ops), and Interns (data entry) via their Google email.'
                : 'Add and manage field Interns via Google email. Adding Marketing Executives and Leadership Team members is restricted to Leadership.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs font-mono tabular-nums">
            {isAdmin && (
              <>
                <span className="px-2.5 py-1 rounded-lg border border-[#BBF7D0] bg-[#F0FDF4] text-[#14532D] font-semibold">
                  {leadershipPoliciesCount} Leadership
                </span>
                <span className="px-2.5 py-1 rounded-lg border border-[#E2EAE3] bg-[#FAFDFB] text-[#166534] font-semibold">
                  {execPoliciesCount} Executive{execPoliciesCount === 1 ? '' : 's'}
                </span>
              </>
            )}
            <span className="px-2.5 py-1 rounded-lg border border-[#E2EAE3] bg-[#FAFDFB] text-[#111C14]">
              {internPoliciesCount} Intern{internPoliciesCount === 1 ? '' : 's'}
            </span>
            <button
              type="button"
              onClick={() => setShareModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0D6E47] hover:bg-[#095436] text-white font-sans font-semibold cursor-pointer transition-colors"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>Share Full-Screen Link</span>
            </button>
          </div>
        </div>

        {msg && (
          <div className="p-3 bg-[#F0F7F2] border border-[#BBF7D0] rounded-lg text-xs text-[#166534] flex flex-wrap items-center justify-between gap-2">
            <span>{msg}</span>
            <button
              type="button"
              onClick={() => setShareModalOpen(true)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white border border-[#86EFAC] text-[#166534] font-semibold hover:bg-[#ECFDF5] cursor-pointer"
            >
              <Share2 className="w-3 h-3" />
              <span>Copy Full-Screen App Link</span>
            </button>
          </div>
        )}
        {error && (
          <div className="p-3 bg-[#FEF2F2] border border-[#FECACA] rounded-lg text-xs text-[#991B1B]">
            {error}
          </div>
        )}
        <ShareAppModal
          open={shareModalOpen}
          onClose={() => setShareModalOpen(false)}
          defaultPortal={
            accountType === 'Leadership'
              ? 'leadership'
              : accountType === 'Full-Timer'
              ? 'full-timer'
              : 'intern'
          }
        />
      </div>

      {/* Add Leadership / Marketing Executive (Leadership Only) or Intern Account */}
      {canManageAccess && (
        <div
          ref={onboardingCardRef}
          className="bg-white border border-[#E2EAE3] rounded-xl p-4 sm:p-5 space-y-4 text-xs"
        >
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-[#E2EAE3] pb-3.5">
            <div className="flex items-center gap-2">
              <UserPlus className="w-4 h-4 text-[#166534]" />
              <h3 className="text-sm font-semibold text-[#111C14]">
                {isAdmin ? 'Grant Dashboard Access' : 'Add Field Intern Access'}
              </h3>
            </div>

            {isAdmin ? (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 p-1 bg-[#F3F7F4] border border-[#E2EAE3] rounded-lg w-full md:w-auto">
                <button
                  type="button"
                  onClick={() => selectAccountType('Leadership')}
                  className={`flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[38px] sm:min-h-0 rounded-md text-xs font-semibold cursor-pointer whitespace-nowrap transition-colors ${
                    accountType === 'Leadership'
                      ? 'bg-[#0F3D22] text-[#FDE047]'
                      : 'text-[#526658] hover:text-[#111C14]'
                  }`}
                >
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                  <span>Add Leadership</span>
                </button>
                <button
                  type="button"
                  onClick={() => selectAccountType('Full-Timer')}
                  className={`flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[38px] sm:min-h-0 rounded-md text-xs font-semibold cursor-pointer whitespace-nowrap transition-colors ${
                    accountType === 'Full-Timer'
                      ? 'bg-[#166534] text-white'
                      : 'text-[#526658] hover:text-[#111C14]'
                  }`}
                >
                  <Briefcase className="w-3.5 h-3.5 shrink-0" />
                  <span>Add Marketing Executive</span>
                </button>
                <button
                  type="button"
                  onClick={() => selectAccountType('Intern')}
                  className={`flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[38px] sm:min-h-0 rounded-md text-xs font-semibold cursor-pointer whitespace-nowrap transition-colors ${
                    accountType === 'Intern'
                      ? 'bg-[#166534] text-white'
                      : 'text-[#526658] hover:text-[#111C14]'
                  }`}
                >
                  <ClipboardList className="w-3.5 h-3.5 shrink-0" />
                  <span>Add Intern</span>
                </button>
              </div>
            ) : (
              <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#F0F7F2] border border-[#BBF7D0] text-[#166534] text-xs font-semibold whitespace-nowrap">
                <ClipboardList className="w-3.5 h-3.5 shrink-0" />
                <span>Intern Provisioning Only</span>
              </div>
            )}
          </div>

          <div
            className={`p-3 rounded-lg border text-[11px] ${
              accountType === 'Leadership'
                ? 'bg-[#ECFDF5] border-[#86EFAC] text-[#0F3D22]'
                : accountType === 'Full-Timer'
                ? 'bg-[#F0F7F2] border-[#BBF7D0] text-[#14532D]'
                : 'bg-[#FAFDFB] border-[#E2EAE3] text-[#526658]'
            }`}
          >
            {accountType === 'Leadership' ? (
              <>
                <strong className="font-semibold">Leadership Team (Executive &amp; Strategy Command Access):</strong>{' '}
                Grants dedicated access to the Leadership Command Dashboard (True BTL CAC, editable KPR targets, Channel ROI, Territory efficiency, Founder Brief, and Finance/RBAC) via the{' '}
                <strong>Leadership</strong> login portal.
              </>
            ) : accountType === 'Full-Timer' ? (
              <>
                <strong className="font-semibold">Marketing Executive (Full Operations Access):</strong>{' '}
                Grants complete access to Marketing Executives Dashboard, Leader Board, Travel Allowance, Event Scheduling, AI Insights, Reports, Email Automation, and Team Access via the{' '}
                <strong>Executives</strong> login portal.
              </>
            ) : (
              <>
                <strong className="font-semibold">Intern (Field Data Entry Access):</strong>{' '}
                Grants focused access to Intern Data Entry, Travel Allowance (INR 4/km), Assigned Events, Photos, Customer Feedback, Sales &amp; Farm Visit Coupons via the{' '}
                <strong>Interns</strong> login portal.
              </>
            )}
          </div>

          <form onSubmit={handleAddPolicy} className="space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="block font-medium text-[#111C14] mb-1">Full Name *</label>
                <input
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder={
                    accountType === 'Leadership'
                      ? 'e.g., Harsha Reddy'
                      : accountType === 'Full-Timer'
                      ? 'e.g., Karthik Reddy'
                      : 'e.g., Ananya Verma'
                  }
                  className={inputCls}
                />
              </div>
              <div>
                <label className="block font-medium text-[#111C14] mb-1">Google Email ID *</label>
                <input
                  type="email"
                  required
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  placeholder={
                    accountType === 'Leadership'
                      ? 'leader.name@gmail.com'
                      : accountType === 'Full-Timer'
                      ? 'executive.name@gmail.com'
                      : 'intern.name@gmail.com'
                  }
                  className={inputCls}
                />
              </div>
              <div>
                <label className="block font-medium text-[#111C14] mb-1">Mobile Number</label>
                <input
                  type="tel"
                  value={newPhone}
                  onChange={(e) => setNewPhone(e.target.value)}
                  placeholder="10-digit mobile number"
                  className={`${inputCls} font-mono`}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
              <div className="md:col-span-2">
                <label className="block font-medium text-[#111C14] mb-1">Hub / Region</label>
                <select value={newRegion} onChange={(e) => setNewRegion(e.target.value)} className={inputCls}>
                  {REGIONS.map((r) => (
                    <option key={r} value={r}>{r}</option>
                  ))}
                </select>
              </div>
              <div className="md:col-span-3">
                <label className="block font-medium text-[#111C14] mb-1">Assigned Event (optional)</label>
                <select value={newAssignedEvent} onChange={(e) => setNewAssignedEvent(e.target.value)} className={inputCls}>
                  <option value="">All Active Hub Events</option>
                  {events.slice(0, 20).map((ev) => (
                    <option key={ev.id} value={ev.name}>
                      {ev.fmNumber || ev.smNumber ? `FM ${ev.fmNumber || ev.smNumber} — ` : ''}{ev.name}
                    </option>
                  ))}
                </select>
              </div>

              {accountType === 'Leadership' ? (
                <div className="md:col-span-4">
                  <label className="block font-medium text-[#111C14] mb-1">Leadership Role &amp; Portal</label>
                  <div className="px-3 py-2 border border-[#BBF7D0] bg-[#F0FDF4] rounded-lg text-[#14532D] font-semibold">
                    Leadership Team — Command Portal &amp; Admin
                  </div>
                </div>
              ) : accountType === 'Full-Timer' ? (
                <div className="md:col-span-4">
                  <label className="block font-medium text-[#111C14] mb-1">Executive Permission Level</label>
                  <select
                    value={newRole}
                    onChange={(e) => setNewRole(e.target.value as UserRole)}
                    className={inputCls}
                  >
                    <option value="Team Leader">Marketing Executive — Full Dashboard Access (Team Leader)</option>
                    <option value="Team Member">Marketing Executive — Standard Access (Team Member)</option>
                    {isAdmin && <option value="Leadership Team">Leadership Team — Admin Access</option>}
                  </select>
                </div>
              ) : (
                <div className="md:col-span-4">
                  <label className="block font-medium text-[#111C14] mb-1">Notes / College / Batch (optional)</label>
                  <input
                    value={newNotes}
                    onChange={(e) => setNewNotes(e.target.value)}
                    placeholder="e.g., Weekend activation batch"
                    className={inputCls}
                  />
                </div>
              )}

              <div className="md:col-span-3">
                <button
                  type="submit"
                  disabled={savingPolicy}
                  className="w-full min-h-[38px] flex items-center justify-center gap-1.5 px-4 py-2 bg-[#166534] hover:bg-[#14532D] text-white rounded-lg font-semibold cursor-pointer whitespace-nowrap transition-colors"
                >
                  <Plus className="w-3.5 h-3.5 shrink-0" />
                  {savingPolicy
                    ? 'Saving...'
                    : accountType === 'Leadership'
                    ? 'Add Leadership Access'
                    : accountType === 'Full-Timer'
                    ? 'Add Marketing Executive'
                    : 'Add Intern'}
                </button>
              </div>
            </div>
          </form>

          {policies.length > 0 && (
            <div className="space-y-3 pt-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-[#111C14]">
                  {isAdmin ? `Authorized Accounts (${filteredPolicies.length})` : `Authorized Interns (${filteredPolicies.length})`}
                </span>
                {isAdmin && (
                  <div className="flex flex-wrap items-center gap-1 p-1 bg-[#F3F7F4] border border-[#E2EAE3] rounded-lg">
                    {(
                      [
                        { id: 'ALL', label: `All (${policies.length})` },
                        { id: 'Leadership', label: `Leadership (${leadershipPoliciesCount})` },
                        { id: 'Full-Timer', label: `Executives (${execPoliciesCount})` },
                        { id: 'Intern', label: `Interns (${internPoliciesCount})` },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setPolicyFilter(tab.id as any)}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-medium cursor-pointer whitespace-nowrap ${
                          policyFilter === tab.id
                            ? 'bg-white text-[#166534] shadow-xs font-semibold'
                            : 'text-[#526658] hover:text-[#111C14]'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="border border-[#E2EAE3] rounded-lg overflow-x-auto">
                <table className="w-full text-left">
                  <thead className="bg-[#F8FAF8] border-b border-[#E2EAE3] text-[#526658]">
                    <tr>
                      <th className="py-2.5 px-3 font-medium">Name &amp; Details</th>
                      <th className="py-2.5 px-3 font-medium">Email ID</th>
                      <th className="py-2.5 px-3 font-medium">Mobile / Hub</th>
                      <th className="py-2.5 px-3 font-medium">Access Level</th>
                      <th className="py-2.5 px-3 font-medium">Status</th>
                      <th className="py-2.5 px-3 font-medium text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2EAE3]">
                    {filteredPolicies.map((p) => {
                      const active = p.isActive !== false;
                      const matchedUser = users.find(
                        (u) => (u.email || '').toLowerCase() === p.email.toLowerCase()
                      );
                      const hasJoined = Boolean(matchedUser);
                      const isInternPolicy = p.memberTier === 'Intern' && p.roleName === 'Team Member';
                      const canEditThis = isAdmin || (canManageAccess && isInternPolicy);
                      const policyLabel = p.name || p.email.split('@')[0] || 'Authorized Account';
                      const isHeatmapSelected =
                        policyLabel.toLowerCase() === selectedHeatmapMember.trim().toLowerCase();
                      const activityRec = buildMemberActivityRecord({
                        name: matchedUser?.name || policyLabel,
                        uid: matchedUser?.id || null,
                        email: p.email,
                        memberTier:
                          p.roleName === 'Leadership Team'
                            ? 'Leadership'
                            : p.memberTier === 'Full-Timer'
                            ? 'Full-Timer'
                            : 'Intern',
                        roleLabel: p.roleName,
                        region: p.region || 'Hyderabad',
                      });
                      return (
                        <tr
                          key={p.id}
                          onClick={() => {
                            selectMemberForHeatmap(activityRec.name, false);
                            setInspectedMember(activityRec);
                          }}
                          className={`cursor-pointer transition-colors ${
                            isHeatmapSelected ? 'bg-[#F0F7F2]' : 'hover:bg-[#FAFDFB]'
                          }`}
                        >
                          <td className="py-2.5 px-3">
                            <div className="flex items-center gap-1 font-medium text-[#111C14]">
                              <span className={isHeatmapSelected ? 'text-[#166534] font-semibold' : ''}>
                                {p.name || 'Authorized Account'}
                              </span>
                              <ChevronRight
                                className={`w-3.5 h-3.5 ${
                                  isHeatmapSelected ? 'text-[#166534]' : 'text-[#8FA395]'
                                }`}
                              />
                            </div>
                            <div className="text-[11px] font-mono text-[#166534] tabular-nums mt-0.5">
                              {activityRec.eventsParticipated} evt · {activityRec.rechargesCount} rch · {activityRec.leadsCount} lead · {activityRec.feedbackCount} fb
                            </div>
                            {(p.assignedEventName || p.notes) && (
                              <div className="text-[11px] text-[#6B7F71]">
                                {[p.assignedEventName, p.notes].filter(Boolean).join(' · ')}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-[#111C14]">{p.email}</td>
                          <td className="py-2.5 px-3 text-[#526658]">
                            <div className="font-mono">{p.phone || '—'}</div>
                            <div className="text-[11px]">{p.region || 'Hyderabad'}</div>
                          </td>
                          <td className="py-2.5 px-3">
                            <span
                              className={`font-semibold ${
                                p.roleName === 'Leadership Team'
                                  ? 'text-[#0F3D22]'
                                  : p.memberTier === 'Full-Timer'
                                  ? 'text-[#166534]'
                                  : 'text-[#111C14]'
                              }`}
                            >
                              {p.roleName === 'Leadership Team'
                                ? 'Leadership Team (Command Portal)'
                                : p.memberTier === 'Full-Timer'
                                ? 'Marketing Executive (Full Access)'
                                : 'Intern (Data Entry)'}
                            </span>
                            <div className="text-[11px] text-[#6B7F71]">{p.roleName}</div>
                          </td>
                          <td className="py-2.5 px-3">
                            <span
                              className={`font-medium ${
                                !active
                                  ? 'text-[#991B1B]'
                                  : hasJoined
                                  ? 'text-[#166534]'
                                  : 'text-[#92400E]'
                              }`}
                            >
                              {!active ? 'Paused' : hasJoined ? 'Active · Signed In' : 'Ready for Login'}
                            </span>
                          </td>
                          <td
                            className="py-2.5 px-3 text-right whitespace-nowrap space-x-2"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {canEditThis && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleToggleActive(p)}
                                  className="text-[#166534] hover:opacity-75 cursor-pointer"
                                  title={active ? 'Pause access' : 'Activate access'}
                                >
                                  {active ? (
                                    <PauseCircle className="w-4 h-4 inline" />
                                  ) : (
                                    <PlayCircle className="w-4 h-4 inline" />
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeletePolicy(p.id)}
                                  className="text-[#991B1B] hover:opacity-75 cursor-pointer"
                                  title="Remove policy"
                                >
                                  <Trash2 className="w-3.5 h-3.5 inline" />
                                </button>
                              </>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Signed-In Team Directory */}
      <div className="bg-white border border-[#E2EAE3] rounded-xl overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 border-b border-[#E2EAE3] flex items-center justify-between text-xs">
          <h3 className="text-sm font-semibold text-[#111C14]">
            Active Signed-In Team Directory ({users.length})
          </h3>
          <span className="text-[11px] text-[#6B7F71]">
            {isAdmin
              ? 'Leadership can promote or switch members across Leadership, Marketing Executive, and Intern'
              : 'Read-only for Executives & Leadership · Only Leadership can change Executive/Leadership roles'}
          </span>
        </div>
        {loading ? (
          <div className="p-8 text-center text-xs text-[#526658]">Loading team directory...</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F8FAF8] border-b border-[#E2EAE3] text-[#526658]">
                <tr>
                  <th className="py-3 px-4 font-medium">Member (Click to Inspect)</th>
                  <th className="py-3 px-4 font-medium">Email</th>
                  <th className="py-3 px-4 font-medium">Region</th>
                  <th className="py-3 px-4 font-medium text-right">Events · Rch · Leads · Fb</th>
                  <th className="py-3 px-4 font-medium">Access Tier</th>
                  <th className="py-3 px-4 font-medium">Assigned Role</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2EAE3] text-[#111C14]">
                {users.map((u) => {
                  const isHeatmapSelected =
                    u.name.trim().toLowerCase() === selectedHeatmapMember.trim().toLowerCase();
                  const canEditRow = isAdmin;
                  const activityRec = buildMemberActivityRecord({
                    name: u.name,
                    uid: u.id,
                    email: u.email,
                    memberTier:
                      u.roleName === 'Leadership Team'
                        ? 'Leadership'
                        : u.memberTier === 'Full-Timer'
                        ? 'Full-Timer'
                        : 'Intern',
                    roleLabel: u.roleName,
                    region: u.region || 'Hyderabad',
                  });
                  return (
                    <tr
                      key={u.id}
                      onClick={() => {
                        selectMemberForHeatmap(u.name, false);
                        setInspectedMember(activityRec);
                      }}
                      className={`cursor-pointer transition-colors ${
                        isHeatmapSelected ? 'bg-[#F0F7F2]' : 'hover:bg-[#FAFDFB]'
                      }`}
                    >
                      <td className="py-3 px-4 font-medium text-[#111C14]">
                        <div className="flex items-center gap-1.5">
                          <span className={isHeatmapSelected ? 'text-[#166534] font-semibold' : ''}>{u.name}</span>
                          <ChevronRight
                            className={`w-3.5 h-3.5 ${
                              isHeatmapSelected ? 'text-[#166534]' : 'text-[#8FA395]'
                            }`}
                          />
                        </div>
                      </td>
                      <td className="py-3 px-4 text-[#526658]">{u.email}</td>
                      <td className="py-3 px-4 text-[#526658]">{u.region || 'Hyderabad'}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                        <span className="font-semibold text-[#111C14]">{activityRec.eventsParticipated}</span> evt ·{' '}
                        <span className="font-semibold text-[#166534]">{activityRec.rechargesCount}</span> rch ·{' '}
                        <span className="font-semibold text-[#111C14]">{activityRec.leadsCount}</span> lead ·{' '}
                        <span className="font-semibold text-[#111C14]">{activityRec.feedbackCount}</span> fb
                      </td>
                      <td className="py-3 px-4" onClick={(e) => e.stopPropagation()}>
                        {canEditRow ? (
                          <select
                            value={u.memberTier || 'Intern'}
                            onChange={(e) => {
                              const nextTier = e.target.value as MemberTier;
                              const nextRole =
                                nextTier === 'Full-Timer' && u.roleName === 'Team Member'
                                  ? 'Team Leader'
                                  : nextTier === 'Intern'
                                  ? 'Team Member'
                                  : u.roleName;
                              handleRoleChange(u, nextRole, nextTier);
                            }}
                            className="px-2.5 py-1.5 border border-[#E2EAE3] rounded-lg bg-white text-[#111C14] text-xs"
                          >
                            <option value="Full-Timer">Marketing Executive (Full Access)</option>
                            <option value="Intern">Intern (Data Entry)</option>
                          </select>
                        ) : (
                          <span className="font-medium text-[#111C14]">
                            {u.memberTier === 'Full-Timer' ? 'Marketing Executive' : 'Intern'}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4" onClick={(e) => e.stopPropagation()}>
                        {canEditRow ? (
                          <select
                            value={u.roleName}
                            onChange={(e) => handleRoleChange(u, e.target.value as UserRole, u.memberTier)}
                            className="px-2.5 py-1.5 border border-[#E2EAE3] rounded-lg bg-white text-[#111C14] text-xs"
                          >
                            <option value="Team Member">Team Member</option>
                            <option value="Team Leader">Team Leader</option>
                            {isAdmin && <option value="Leadership Team">Leadership Team</option>}
                          </select>
                        ) : (
                          <span className="font-medium text-[#166534]">{u.roleName}</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Team Member Daily Productivity Heatmap */}
      <div ref={heatmapSectionRef}>
        <TeamProductivityHeatmap
          dataset={productivityData}
          loading={heatmapLoading}
          selectedMemberName={selectedHeatmapMember}
          onSelectMember={(name) => selectMemberForHeatmap(name, false)}
          onRefresh={loadProductivity}
        />
      </div>

      <MemberActivityInspectorModal
        member={inspectedMember}
        onClose={() => setInspectedMember(null)}
        hideOperationalLinks={true}
        teamTargets={teamTargets}
      />
    </div>
  );
};

export const SettingsView: React.FC<{
  currentUser: DbUser;
  hasDemoData: boolean;
  onDemoChanged: () => void;
  onPreviewToast?: (toast: ToastAlertItem) => void;
}> = ({ currentUser, hasDemoData, onDemoChanged, onPreviewToast }) => {
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const [error, setError] = useState<string | null>(null);

  const loadData = async () => {
    try {
      const notifs = await listNotificationsFs();
      setNotifications(notifs);
      if (currentUser.roleName === 'Leadership Team' || currentUser.roleName === 'Team Leader') {
        const logs = await listAuditLogsFs();
        setAuditLogs(logs || []);
      }
    } catch (err: any) {
      setError(err.message);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleMarkAllRead = async () => {
    await markAllNotificationsReadFs();
    await loadData();
    onDemoChanged();
  };

  const handleSeedDemo = async (forceReplace = false) => {
    setBusy(true);
    setError(null);
    setMsg(null);
    try {
      const stats = await seedDemoDatasetFs(currentUser, { forceReplace });
      const recceCount = await seedDemoRecceDataFs(currentUser, { forceReplace }).catch(() => 0);
      setMsg(
        `1-Month Mock Dataset loaded (${stats?.eventsCount ?? 11} Events across 5 weeks, ${stats?.salesCount ?? 30} Sales, ${stats?.feedbackCount ?? 22} Feedback, ${stats?.couponsCount ?? 14} Coupons, ${stats?.rechargesCount ?? 16} App Recharges, ${stats?.attendanceCount ?? 25} Attendance, ${stats?.travelTripsCount ?? 12} Travel Trips, ${stats?.reportsCount ?? 6} Reports${recceCount ? `, ${recceCount} Recces` : ''}).`
      );
      await loadData();
      onDemoChanged();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleClearDemo = async () => {
    setBusy(true);
    setError(null);
    setMsg(null);
    try {
      await clearDemoDatasetFs();
      setMsg('All mock records cleared (Events, Sales, Feedback, Attendance, Travel, AI Reports & BTL Recces).');
      await loadData();
      onDemoChanged();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const isLeaderOrExec =
    currentUser.roleName === 'Leadership Team' ||
    currentUser.roleName === 'Team Leader' ||
    currentUser.memberTier === 'Full-Timer';

  return (
    <div className="space-y-6 text-xs">
      {msg && (
        <div className="p-3 bg-[#F0F7F2] dark:bg-[#13291E] border border-[#BBF7D0] dark:border-[#1F3D2C] rounded-xl text-[#0D6E47] dark:text-[#34D399]">
          {msg}
        </div>
      )}
      {error && (
        <div className="p-3 bg-[#FEF2F2] dark:bg-[#2A1215] border border-[#FECACA] dark:border-[#7F1D1D] rounded-xl text-[#991B1B] dark:text-[#FCA5A5]">
          {error}
        </div>
      )}

      {/* Account & Demo Environment Controls */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-5 space-y-2">
          <h3 className="text-sm font-display font-bold text-[#0C1C12] dark:text-[#ECFDF4]">Account Profile</h3>
          <div className="flex justify-between py-1.5 border-b border-[#F1F5F2] dark:border-[#1F3528]">
            <span className="text-[#425B4B] dark:text-[#A6C0B0]">Name</span>
            <span className="font-medium text-[#0C1C12] dark:text-[#ECFDF4]">{currentUser.name}</span>
          </div>
          <div className="flex justify-between py-1.5 border-b border-[#F1F5F2] dark:border-[#1F3528]">
            <span className="text-[#425B4B] dark:text-[#A6C0B0]">Email</span>
            <span className="font-medium text-[#0C1C12] dark:text-[#ECFDF4]">{currentUser.email}</span>
          </div>
          <div className="flex justify-between py-1.5 border-b border-[#F1F5F2] dark:border-[#1F3528]">
            <span className="text-[#425B4B] dark:text-[#A6C0B0]">Access Tier</span>
            <span className="font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
              {currentUser.memberTier === 'Full-Timer' ? 'Marketing Executive' : 'Intern'}
            </span>
          </div>
          <div className="flex justify-between py-1.5">
            <span className="text-[#425B4B] dark:text-[#A6C0B0]">Active RBAC Role</span>
            <span className="font-semibold text-[#0D6E47] dark:text-[#34D399]">{currentUser.roleName}</span>
          </div>
        </div>

        <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-5 space-y-3">
          <h3 className="text-sm font-display font-bold text-[#0C1C12] dark:text-[#ECFDF4]">1-Month Mock Dataset Controls</h3>
          <p className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0] leading-relaxed">
            Populate 30 days (5 weeks) of realistic Sid&apos;s Farm events (This Week &amp; Past Weeks), footfall, sales, farm visit coupons, app recharges, feedback, attendance, travel allowance trips, competitors, AI reports, and BTL recces. Tagged safely as demo data for 1-click cleanup.
          </p>
          <div className="flex flex-wrap gap-3">
            {isLeaderOrExec && (
              <button
                onClick={() => handleSeedDemo(hasDemoData)}
                disabled={busy}
                className="flex items-center gap-1.5 px-4 py-2.5 bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:hover:bg-[#059669] text-white dark:text-[#04120B] rounded-xl font-semibold cursor-pointer transition-colors disabled:opacity-60"
              >
                {hasDemoData ? <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} /> : <Database className="w-3.5 h-3.5" />}
                {busy
                  ? 'Seeding 1-Month Data...'
                  : hasDemoData
                  ? 'Load / Refresh 1-Month Mock Data'
                  : 'Load 1-Month Mock Dataset'}
              </button>
            )}
            {hasDemoData && isLeaderOrExec && (
              <button
                onClick={handleClearDemo}
                disabled={busy}
                className="flex items-center gap-1.5 px-4 py-2.5 border border-[#FECACA] dark:border-[#7F1D1D] text-[#991B1B] dark:text-[#FCA5A5] rounded-xl font-medium cursor-pointer hover:bg-[#FEF2F2] dark:hover:bg-[#2A1215] transition-colors disabled:opacity-60"
              >
                <Trash2 className="w-3.5 h-3.5" />
                {busy ? 'Clearing...' : 'Clear Mock Dataset'}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Google Drive Photo Archive & Data Backup */}
      <GoogleDriveSyncPanel currentUser={currentUser} />

      {/* Notifications Log */}
      <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#D7E2D8] dark:border-[#1F3528] flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-display font-bold text-[#0C1C12] dark:text-[#ECFDF4]">System &amp; Milestone Notifications</h3>
            <div className="text-[11px] text-[#617869] dark:text-[#7C9887] mt-0.5">
              Live toast triggers: New Sales Record · Event Revenue (INR 5k+) · Intern Feedback Volume (5 / 10 / 25+) · Coupons &amp; App Recharges
            </div>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            {onPreviewToast && (
              <button
                type="button"
                onClick={() =>
                  onPreviewToast({
                    id: `preview_${Date.now()}`,
                    type: 'MILESTONE_NEW_SALES_RECORD',
                    title: 'New Sales Record: INR 14,500 — BTL-LIVE',
                    message: `${currentUser.name} logged a milestone entry surpassing the previous event benchmark.`,
                    severity: 'success',
                    isRead: false,
                    isPreview: true,
                    createdAt: new Date().toISOString(),
                  })
                }
                className="flex items-center gap-1.5 px-3 py-1.5 border border-[#0D6E47] dark:border-[#34D399] text-[#0D6E47] dark:text-[#34D399] rounded-xl text-xs font-medium hover:bg-[#F0F7F2] dark:hover:bg-[#15261D] cursor-pointer whitespace-nowrap transition-colors"
              >
                <Bell className="w-3.5 h-3.5" />
                Preview Milestone Toast
              </button>
            )}
            <button
              onClick={handleMarkAllRead}
              className="flex items-center gap-1 text-xs font-medium text-[#0D6E47] dark:text-[#34D399] hover:underline cursor-pointer whitespace-nowrap"
            >
              <Check className="w-3.5 h-3.5" />
              Mark All Read
            </button>
          </div>
        </div>
        <div className="divide-y divide-[#D7E2D8] dark:divide-[#1F3528]">
          {notifications.length === 0 ? (
            <div className="p-6 text-[#425B4B] dark:text-[#A6C0B0]">No notifications.</div>
          ) : (
            notifications.map((n) => (
              <div key={n.id} className={`p-4 flex justify-between gap-4 ${!n.isRead ? 'bg-[#FAFDFB] dark:bg-[#122219]' : ''}`}>
                <div>
                  <div className="font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">{n.title}</div>
                  <div className="text-[#425B4B] dark:text-[#A6C0B0] mt-0.5">{n.message}</div>
                </div>
                <span className="font-mono text-[11px] text-[#617869] dark:text-[#7C9887] whitespace-nowrap">
                  {new Date(n.createdAt).toLocaleDateString()}
                </span>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Audit Trail */}
      {auditLogs.length > 0 && (
        <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#D7E2D8] dark:border-[#1F3528] text-sm font-display font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
            Security &amp; Workflow Audit Trail
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="bg-[#FAFDFB] dark:bg-[#122219] border-b border-[#D7E2D8] dark:border-[#1F3528] text-[#425B4B] dark:text-[#A6C0B0]">
                <tr>
                  <th className="py-2.5 px-4">Timestamp</th>
                  <th className="py-2.5 px-4">User</th>
                  <th className="py-2.5 px-4">Role</th>
                  <th className="py-2.5 px-4">Action</th>
                  <th className="py-2.5 px-4">Entity</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#D7E2D8] dark:divide-[#1F3528] text-[#0C1C12] dark:text-[#ECFDF4]">
                {auditLogs.slice(0, 25).map((l) => (
                  <tr key={l.id}>
                    <td className="py-2 px-4 font-mono text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">
                      {new Date(l.createdAt).toLocaleString()}
                    </td>
                    <td className="py-2 px-4">{l.userEmail}</td>
                    <td className="py-2 px-4 text-[#425B4B] dark:text-[#A6C0B0]">{l.userRole}</td>
                    <td className="py-2 px-4 font-mono text-[#0D6E47] dark:text-[#34D399]">{l.action}</td>
                    <td className="py-2 px-4 text-[#425B4B] dark:text-[#A6C0B0]">{l.entityType}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
