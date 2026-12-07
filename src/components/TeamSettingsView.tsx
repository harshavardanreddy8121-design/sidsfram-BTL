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
  Trash2,
  UserPlus,
} from 'lucide-react';
import {
  clearDemoDatasetFs,
  deleteAccessPolicyFs,
  isUserFullTimerOrLeader,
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
import { ToastAlertItem } from './MilestoneToastContainer';
import { TeamProductivityHeatmap } from './TeamProductivityHeatmap';
import { GoogleDriveSyncPanel } from './GoogleDriveSyncPanel';
import { AccessPolicyItem, BtlEvent, DbUser, MemberTier, NotificationItem, UserRole } from '../types';

const REGIONS = ['Hyderabad', 'Bengaluru', 'Pune', 'Vijayawada', 'Other'];

export const TeamManagementView: React.FC<{
  currentUser: DbUser;
  initialOnboardingTier?: MemberTier;
}> = ({ currentUser, initialOnboardingTier }) => {
  const [users, setUsers] = useState<DbUser[]>([]);
  const [policies, setPolicies] = useState<AccessPolicyItem[]>([]);
  const [events, setEvents] = useState<BtlEvent[]>([]);

  // Marketing Executive / Intern Onboarding Form
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newRegion, setNewRegion] = useState('Hyderabad');
  const [newAssignedEvent, setNewAssignedEvent] = useState('');
  const [newNotes, setNewNotes] = useState('');
  const [newTier, setNewTier] = useState<MemberTier>(initialOnboardingTier || 'Full-Timer');
  const [newRole, setNewRole] = useState<UserRole>(
    (initialOnboardingTier || 'Full-Timer') === 'Full-Timer' ? 'Team Leader' : 'Team Member'
  );
  const [policyFilter, setPolicyFilter] = useState<'ALL' | 'Full-Timer' | 'Intern'>('ALL');

  const [loading, setLoading] = useState(true);
  const [heatmapLoading, setHeatmapLoading] = useState(true);
  const [productivityData, setProductivityData] = useState<TeamProductivityDataset | null>(null);
  const [selectedHeatmapMember, setSelectedHeatmapMember] = useState<string>(currentUser.name);
  const heatmapSectionRef = useRef<HTMLDivElement | null>(null);
  const onboardingCardRef = useRef<HTMLDivElement | null>(null);
  const [savingPolicy, setSavingPolicy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const canManageAccess = isUserFullTimerOrLeader(currentUser);
  const isAdmin = currentUser.roleName === 'Leadership Team';

  useEffect(() => {
    if (!initialOnboardingTier) return;
    setNewTier(initialOnboardingTier);
    setNewRole(initialOnboardingTier === 'Full-Timer' ? 'Team Leader' : 'Team Member');
  }, [initialOnboardingTier]);

  const selectAccountType = (tier: MemberTier) => {
    setNewTier(tier);
    setNewRole(tier === 'Full-Timer' ? 'Team Leader' : 'Team Member');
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
      const [res, pols, evs] = await Promise.all([
        listTeamMembers(),
        canManageAccess ? listAccessPoliciesFs().catch(() => []) : Promise.resolve([]),
        listEventsFs({ scope: 'all', userRole: currentUser.roleName }).catch(() => []),
      ]);
      setUsers(res.users || []);
      setPolicies(pols);
      setEvents(evs);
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
      const effectiveTier: MemberTier = newTier;
      const effectiveRole: UserRole =
        effectiveTier === 'Full-Timer'
          ? newRole === 'Leadership Team' && !isAdmin
            ? 'Team Leader'
            : newRole
          : 'Team Member';

      await upsertAccessPolicyFs(currentUser, newEmail, effectiveTier, effectiveRole, {
        name: newName,
        phone: newPhone,
        region: newRegion,
        assignedEventName: newAssignedEvent,
        notes: newNotes,
        isActive: true,
      });

      setMsg(
        effectiveTier === 'Full-Timer'
          ? `${newName.trim() || newEmail.trim().toLowerCase()} added as Marketing Executive with full dashboard access (${newEmail.trim().toLowerCase()}). They can now sign in via Marketing Executives Login.`
          : `${newName.trim() || newEmail.trim().toLowerCase()} added as Intern (${newEmail.trim().toLowerCase()}). They can now sign in via Interns Login.`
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
  const execPoliciesCount = policies.filter((p) => p.memberTier === 'Full-Timer').length;
  const internPoliciesCount = policies.filter((p) => p.memberTier === 'Intern').length;

  const filteredPolicies = useMemo(() => {
    if (policyFilter === 'ALL') return policies;
    return policies.filter((p) => p.memberTier === policyFilter);
  }, [policies, policyFilter]);

  const inputCls =
    'w-full px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white text-[#111C14] placeholder:text-[#6B7F71] focus:outline-none focus:border-[#166534] disabled:opacity-60';

  return (
    <div className="space-y-6">
      {/* Header Summary */}
      <div className="bg-white border border-[#E2EAE3] rounded-xl p-4 sm:p-5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[#111C14]">
              Team &amp; Marketing Executive Access
            </h2>
            <p className="text-xs text-[#526658] mt-0.5">
              Authorize Marketing Executives (full dashboard access) and Interns (field data entry) via their Google email.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs font-mono tabular-nums">
            <span className="px-2.5 py-1 rounded-lg border border-[#E2EAE3] bg-[#FAFDFB] text-[#166534] font-semibold">
              {execPoliciesCount} Executive{execPoliciesCount === 1 ? '' : 's'}
            </span>
            <span className="px-2.5 py-1 rounded-lg border border-[#E2EAE3] bg-[#FAFDFB] text-[#111C14]">
              {internPoliciesCount} Intern{internPoliciesCount === 1 ? '' : 's'}
            </span>
          </div>
        </div>

        {msg && (
          <div className="p-3 bg-[#F0F7F2] border border-[#BBF7D0] rounded-lg text-xs text-[#166534]">
            {msg}
          </div>
        )}
        {error && (
          <div className="p-3 bg-[#FEF2F2] border border-[#FECACA] rounded-lg text-xs text-[#991B1B]">
            {error}
          </div>
        )}
      </div>

      {/* Add Marketing Executive or Intern Account */}
      {canManageAccess && (
        <div
          ref={onboardingCardRef}
          className="bg-white border border-[#E2EAE3] rounded-xl p-4 sm:p-5 space-y-4 text-xs"
        >
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-[#E2EAE3] pb-3.5">
            <div className="flex items-center gap-2">
              <UserPlus className="w-4 h-4 text-[#166534]" />
              <h3 className="text-sm font-semibold text-[#111C14]">
                Grant Dashboard Access
              </h3>
            </div>

            {/* Account Type Selector */}
            <div className="grid grid-cols-2 gap-1.5 p-1 bg-[#F3F7F4] border border-[#E2EAE3] rounded-lg w-full md:w-auto">
              <button
                type="button"
                onClick={() => selectAccountType('Full-Timer')}
                className={`flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[38px] sm:min-h-0 rounded-md text-xs font-semibold cursor-pointer whitespace-nowrap transition-colors ${
                  newTier === 'Full-Timer'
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
                  newTier === 'Intern'
                    ? 'bg-[#166534] text-white'
                    : 'text-[#526658] hover:text-[#111C14]'
                }`}
              >
                <ClipboardList className="w-3.5 h-3.5 shrink-0" />
                <span>Add Intern</span>
              </button>
            </div>
          </div>

          <div
            className={`p-3 rounded-lg border text-[11px] ${
              newTier === 'Full-Timer'
                ? 'bg-[#F0F7F2] border-[#BBF7D0] text-[#14532D]'
                : 'bg-[#FAFDFB] border-[#E2EAE3] text-[#526658]'
            }`}
          >
            {newTier === 'Full-Timer' ? (
              <>
                <strong className="font-semibold">Marketing Executive (Full Dashboard Access):</strong>{' '}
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
                  placeholder={newTier === 'Full-Timer' ? 'e.g., Karthik Reddy' : 'e.g., Ananya Verma'}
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
                  placeholder={newTier === 'Full-Timer' ? 'executive.name@gmail.com' : 'intern.name@gmail.com'}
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

              {newTier === 'Full-Timer' ? (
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
                    : newTier === 'Full-Timer'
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
                  Authorized Accounts ({filteredPolicies.length})
                </span>
                <div className="flex items-center gap-1 p-1 bg-[#F3F7F4] border border-[#E2EAE3] rounded-lg">
                  {(
                    [
                      { id: 'ALL', label: `All (${policies.length})` },
                      { id: 'Full-Timer', label: `Executives (${execPoliciesCount})` },
                      { id: 'Intern', label: `Interns (${internPoliciesCount})` },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setPolicyFilter(tab.id)}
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
                      const hasJoined = joinedEmails.has(p.email.toLowerCase());
                      const canEditThis =
                        isAdmin || (canManageAccess && p.roleName !== 'Leadership Team');
                      const policyLabel = p.name || p.email.split('@')[0] || 'Authorized Account';
                      const isHeatmapSelected =
                        policyLabel.toLowerCase() === selectedHeatmapMember.trim().toLowerCase();
                      return (
                        <tr
                          key={p.id}
                          onClick={() => selectMemberForHeatmap(policyLabel, true)}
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
                                p.memberTier === 'Full-Timer' ? 'text-[#166534]' : 'text-[#111C14]'
                              }`}
                            >
                              {p.memberTier === 'Full-Timer'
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
            Switch any member between Marketing Executive and Intern
          </span>
        </div>
        {loading ? (
          <div className="p-8 text-center text-xs text-[#526658]">Loading team directory...</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F8FAF8] border-b border-[#E2EAE3] text-[#526658]">
                <tr>
                  <th className="py-3 px-4 font-medium">Member</th>
                  <th className="py-3 px-4 font-medium">Email</th>
                  <th className="py-3 px-4 font-medium">Region</th>
                  <th className="py-3 px-4 font-medium text-right">Events Led</th>
                  <th className="py-3 px-4 font-medium">Access Tier</th>
                  <th className="py-3 px-4 font-medium">Assigned Role</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2EAE3] text-[#111C14]">
                {users.map((u) => {
                  const isHeatmapSelected =
                    u.name.trim().toLowerCase() === selectedHeatmapMember.trim().toLowerCase();
                  const canEditRow = isAdmin || (canManageAccess && u.roleName !== 'Leadership Team');
                  return (
                    <tr
                      key={u.id}
                      onClick={() => selectMemberForHeatmap(u.name, true)}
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
                      <td className="py-3 px-4 text-right font-mono tabular-nums">{u.eventsLed ?? 0}</td>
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

  const handleSeedDemo = async () => {
    setBusy(true);
    setError(null);
    try {
      await seedDemoDatasetFs(currentUser);
      setMsg('Demo dataset loaded into cloud database.');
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
    try {
      await clearDemoDatasetFs();
      setMsg('Demo records cleared. Only your live field records remain.');
      await loadData();
      onDemoChanged();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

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
          <h3 className="text-sm font-display font-bold text-[#0C1C12] dark:text-[#ECFDF4]">Demo Dataset Controls</h3>
          <div className="flex flex-wrap gap-3">
            {!hasDemoData ? (
              <button
                onClick={handleSeedDemo}
                disabled={busy}
                className="flex items-center gap-1.5 px-4 py-2.5 bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:hover:bg-[#059669] text-white dark:text-[#04120B] rounded-xl font-semibold cursor-pointer transition-colors"
              >
                <Database className="w-3.5 h-3.5" />
                {busy ? 'Loading...' : 'Load Demo Dataset'}
              </button>
            ) : (
              (currentUser.roleName === 'Leadership Team' || currentUser.roleName === 'Team Leader') && (
                <button
                  onClick={handleClearDemo}
                  disabled={busy}
                  className="flex items-center gap-1.5 px-4 py-2.5 border border-[#FECACA] dark:border-[#7F1D1D] text-[#991B1B] dark:text-[#FCA5A5] rounded-xl font-medium cursor-pointer hover:bg-[#FEF2F2] dark:hover:bg-[#2A1215] transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  {busy ? 'Clearing...' : 'Clear Demo Dataset'}
                </button>
              )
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
