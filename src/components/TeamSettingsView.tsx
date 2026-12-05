import React, { useEffect, useRef, useState } from 'react';
import { Bell, Check, ChevronRight, Database, PauseCircle, PlayCircle, Plus, Trash2, UserPlus } from 'lucide-react';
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
import { AccessPolicyItem, BtlEvent, DbUser, MemberTier, NotificationItem, UserRole } from '../types';

const REGIONS = ['Hyderabad', 'Bengaluru', 'Pune', 'Vijayawada', 'Other'];

export const TeamManagementView: React.FC<{ currentUser: DbUser }> = ({ currentUser }) => {
  const [users, setUsers] = useState<DbUser[]>([]);
  const [policies, setPolicies] = useState<AccessPolicyItem[]>([]);
  const [events, setEvents] = useState<BtlEvent[]>([]);

  // Intern / Member Onboarding Form
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newRegion, setNewRegion] = useState('Hyderabad');
  const [newAssignedEvent, setNewAssignedEvent] = useState('');
  const [newNotes, setNewNotes] = useState('');
  const [newTier, setNewTier] = useState<MemberTier>('Intern');
  const [newRole, setNewRole] = useState<UserRole>('Team Member');

  const [loading, setLoading] = useState(true);
  const [heatmapLoading, setHeatmapLoading] = useState(true);
  const [productivityData, setProductivityData] = useState<TeamProductivityDataset | null>(null);
  const [selectedHeatmapMember, setSelectedHeatmapMember] = useState<string>(currentUser.name);
  const heatmapSectionRef = useRef<HTMLDivElement | null>(null);
  const [savingPolicy, setSavingPolicy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const canManageLeaders = currentUser.roleName === 'Leadership Team' || currentUser.roleName === 'Team Leader';
  const canOnboardInterns = isUserFullTimerOrLeader(currentUser);
  const isAdmin = currentUser.roleName === 'Leadership Team';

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
        canOnboardInterns ? listAccessPoliciesFs().catch(() => []) : Promise.resolve([]),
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
      await updateMemberRole(currentUser, user.id, nextRole, undefined, undefined, nextTier || user.memberTier);
      setMsg(`Updated ${user.name} (${nextTier || user.memberTier} · ${nextRole}).`);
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
      const effectiveTier: MemberTier = canManageLeaders ? newTier : 'Intern';
      const effectiveRole: UserRole =
        canManageLeaders && effectiveTier === 'Full-Timer' ? newRole : 'Team Member';

      await upsertAccessPolicyFs(currentUser, newEmail, effectiveTier, effectiveRole, {
        name: newName,
        phone: newPhone,
        region: newRegion,
        assignedEventName: newAssignedEvent,
        notes: newNotes,
        isActive: true,
      });

      setMsg(
        `${newName.trim() || newEmail.trim().toLowerCase()} added as ${effectiveTier === 'Full-Timer' ? 'Marketing Executive' : 'Intern'} (${newEmail.trim().toLowerCase()}).`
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

  return (
    <div className="space-y-6">
      <div className="bg-white border border-[#E2EAE3] rounded-xl p-5">
        <h2 className="text-base font-semibold text-[#111C14]">Interns &amp; Team Access</h2>
        {msg && <div className="mt-3 p-3 bg-[#F0F7F2] border border-[#BBF7D0] rounded-lg text-xs text-[#166534]">{msg}</div>}
        {error && <div className="mt-3 p-3 bg-[#FEF2F2] border border-[#FECACA] rounded-lg text-xs text-[#991B1B]">{error}</div>}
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

      {/* Add Intern / Team Account & Details */}
      {canOnboardInterns && (
        <div className="bg-white border border-[#E2EAE3] rounded-xl p-5 space-y-4 text-xs">
          <div className="flex items-center gap-2">
            <UserPlus className="w-4 h-4 text-[#166534]" />
            <h3 className="text-sm font-semibold text-[#111C14]">
              {canManageLeaders ? 'Add Intern or Marketing Executive Account' : 'Add Intern Account'}
            </h3>
          </div>

          <form onSubmit={handleAddPolicy} className="space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="block font-medium text-[#111C14] mb-1">Full Name *</label>
                <input
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="e.g., Ananya Verma"
                  className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-[#111C14] mb-1">Google Email ID *</label>
                <input
                  type="email"
                  required
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  placeholder="intern.name@gmail.com"
                  className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-[#111C14] mb-1">Mobile Number</label>
                <input
                  type="tel"
                  value={newPhone}
                  onChange={(e) => setNewPhone(e.target.value)}
                  placeholder="10-digit mobile number"
                  className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
              <div className="md:col-span-2">
                <label className="block font-medium text-[#111C14] mb-1">Hub / Region</label>
                <select
                  value={newRegion}
                  onChange={(e) => setNewRegion(e.target.value)}
                  className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white"
                >
                  {REGIONS.map((r) => (
                    <option key={r} value={r}>{r}</option>
                  ))}
                </select>
              </div>
              <div className="md:col-span-3">
                <label className="block font-medium text-[#111C14] mb-1">Assigned Event (optional)</label>
                <select
                  value={newAssignedEvent}
                  onChange={(e) => setNewAssignedEvent(e.target.value)}
                  className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white"
                >
                  <option value="">All Active Hub Events</option>
                  {events.slice(0, 20).map((ev) => (
                    <option key={ev.id} value={ev.name}>
                      {ev.fmNumber || ev.smNumber ? `FM ${ev.fmNumber || ev.smNumber} — ` : ''}{ev.name}
                    </option>
                  ))}
                </select>
              </div>
              {canManageLeaders ? (
                <>
                  <div className="md:col-span-2">
                    <label className="block font-medium text-[#111C14] mb-1">Access Tier</label>
                    <select
                      value={newTier}
                      onChange={(e) => {
                        const t = e.target.value as MemberTier;
                        setNewTier(t);
                        if (t === 'Intern') setNewRole('Team Member');
                      }}
                      className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white"
                    >
                      <option value="Intern">Intern (Data Entry)</option>
                      <option value="Full-Timer">Marketing Executive (Full Access)</option>
                    </select>
                  </div>
                  <div className="md:col-span-3">
                    <label className="block font-medium text-[#111C14] mb-1">Assigned Role</label>
                    <select
                      value={newTier === 'Intern' ? 'Team Member' : newRole}
                      disabled={newTier === 'Intern'}
                      onChange={(e) => setNewRole(e.target.value as UserRole)}
                      className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white disabled:bg-[#F8FAF8]"
                    >
                      <option value="Team Member">Team Member</option>
                      <option value="Team Leader">Team Leader (POC)</option>
                      {isAdmin && <option value="Leadership Team">Leadership Team</option>}
                    </select>
                  </div>
                </>
              ) : (
                <div className="md:col-span-5">
                  <label className="block font-medium text-[#111C14] mb-1">Notes / College / Batch (optional)</label>
                  <input
                    value={newNotes}
                    onChange={(e) => setNewNotes(e.target.value)}
                    placeholder="e.g., Weekend activation batch"
                    className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg"
                  />
                </div>
              )}
              <div className="md:col-span-2">
                <button
                  type="submit"
                  disabled={savingPolicy}
                  className="w-full flex items-center justify-center gap-1.5 px-4 py-2 bg-[#166534] text-white rounded-lg font-medium hover:bg-[#14532D] cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {savingPolicy ? 'Saving...' : 'Grant Access'}
                </button>
              </div>
            </div>
          </form>

          {policies.length > 0 && (
            <div className="border border-[#E2EAE3] rounded-lg overflow-x-auto">
              <table className="w-full text-left">
                <thead className="bg-[#F8FAF8] border-b border-[#E2EAE3] text-[#526658]">
                  <tr>
                    <th className="py-2.5 px-3 font-medium">Name &amp; Details</th>
                    <th className="py-2.5 px-3 font-medium">Email ID</th>
                    <th className="py-2.5 px-3 font-medium">Mobile / Hub</th>
                    <th className="py-2.5 px-3 font-medium">Access Tier</th>
                    <th className="py-2.5 px-3 font-medium">Status</th>
                    <th className="py-2.5 px-3 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2EAE3]">
                  {policies.map((p) => {
                    const active = p.isActive !== false;
                    const hasJoined = joinedEmails.has(p.email.toLowerCase());
                    const canEditThis = canManageLeaders || p.memberTier === 'Intern';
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
                          <span className="font-medium text-[#166534]">
                            {p.memberTier === 'Full-Timer' ? 'Marketing Executive' : p.memberTier}
                          </span>
                          <div className="text-[11px] text-[#6B7F71]">{p.roleName}</div>
                        </td>
                        <td className="py-2.5 px-3">
                          <span
                            className={`font-medium ${
                              !active ? 'text-[#991B1B]' : hasJoined ? 'text-[#166534]' : 'text-[#92400E]'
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
          )}
        </div>
      )}

      <div className="bg-white border border-[#E2EAE3] rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-xs text-[#526658]">Loading team directory...</div>
        ) : (
          <table className="w-full text-left text-xs">
            <thead className="bg-[#F8FAF8] border-b border-[#E2EAE3] text-[#526658]">
              <tr>
                <th className="py-3 px-4 font-medium">Member</th>
                <th className="py-3 px-4 font-medium">Email</th>
                <th className="py-3 px-4 font-medium">Region</th>
                <th className="py-3 px-4 font-medium text-right">Events Led</th>
                <th className="py-3 px-4 font-medium">Member Tier</th>
                <th className="py-3 px-4 font-medium">Assigned Role</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2EAE3]">
              {users.map((u) => {
                const isHeatmapSelected =
                  u.name.trim().toLowerCase() === selectedHeatmapMember.trim().toLowerCase();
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
                      {canManageLeaders ? (
                        <select
                          value={u.memberTier || 'Intern'}
                          onChange={(e) => handleRoleChange(u, u.roleName, e.target.value as MemberTier)}
                          className="px-2.5 py-1.5 border border-[#E2EAE3] rounded-lg bg-white text-xs"
                        >
                          <option value="Full-Timer">Marketing Executive</option>
                          <option value="Intern">Intern</option>
                        </select>
                      ) : (
                        <span className="font-medium text-[#111C14]">
                          {u.memberTier === 'Full-Timer' ? 'Marketing Executive' : 'Intern'}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4" onClick={(e) => e.stopPropagation()}>
                      {canManageLeaders ? (
                        <select
                          value={u.roleName}
                          onChange={(e) => handleRoleChange(u, e.target.value as UserRole, u.memberTier)}
                          className="px-2.5 py-1.5 border border-[#E2EAE3] rounded-lg bg-white text-xs"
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
        )}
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
      {msg && <div className="p-3 bg-[#F0F7F2] border border-[#BBF7D0] rounded-lg text-[#166534]">{msg}</div>}
      {error && <div className="p-3 bg-[#FEF2F2] border border-[#FECACA] rounded-lg text-[#991B1B]">{error}</div>}

      {/* Account & Demo Environment Controls */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-[#E2EAE3] rounded-xl p-5 space-y-2">
          <h3 className="text-sm font-semibold text-[#111C14]">Account Profile</h3>
          <div className="flex justify-between py-1.5 border-b border-[#F1F5F2]">
            <span className="text-[#526658]">Name</span>
            <span className="font-medium text-[#111C14]">{currentUser.name}</span>
          </div>
          <div className="flex justify-between py-1.5 border-b border-[#F1F5F2]">
            <span className="text-[#526658]">Email</span>
            <span className="font-medium text-[#111C14]">{currentUser.email}</span>
          </div>
          <div className="flex justify-between py-1.5 border-b border-[#F1F5F2]">
            <span className="text-[#526658]">Access Tier</span>
            <span className="font-semibold text-[#111C14]">
              {currentUser.memberTier === 'Full-Timer' ? 'Marketing Executive' : 'Intern'}
            </span>
          </div>
          <div className="flex justify-between py-1.5">
            <span className="text-[#526658]">Active RBAC Role</span>
            <span className="font-semibold text-[#166534]">{currentUser.roleName}</span>
          </div>
        </div>

        <div className="bg-white border border-[#E2EAE3] rounded-xl p-5 space-y-3">
          <h3 className="text-sm font-semibold text-[#111C14]">Demo Dataset Controls</h3>
          <div className="flex flex-wrap gap-3">
            {!hasDemoData ? (
              <button
                onClick={handleSeedDemo}
                disabled={busy}
                className="flex items-center gap-1.5 px-4 py-2 bg-[#166534] text-white rounded-lg font-medium cursor-pointer"
              >
                <Database className="w-3.5 h-3.5" />
                {busy ? 'Loading...' : 'Load Demo Dataset'}
              </button>
            ) : (
              (currentUser.roleName === 'Leadership Team' || currentUser.roleName === 'Team Leader') && (
                <button
                  onClick={handleClearDemo}
                  disabled={busy}
                  className="flex items-center gap-1.5 px-4 py-2 border border-[#FECACA] text-[#991B1B] rounded-lg font-medium cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  {busy ? 'Clearing...' : 'Clear Demo Dataset'}
                </button>
              )
            )}
          </div>
        </div>
      </div>

      {/* Notifications Log */}
      <div className="bg-white border border-[#E2EAE3] rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#E2EAE3] flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-[#111C14]">System &amp; Milestone Notifications</h3>
            <div className="text-[11px] text-[#6B7F71] mt-0.5">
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
                className="flex items-center gap-1.5 px-3 py-1.5 border border-[#166534] text-[#166534] rounded-lg text-xs font-medium hover:bg-[#F0F7F2] cursor-pointer whitespace-nowrap"
              >
                <Bell className="w-3.5 h-3.5" />
                Preview Milestone Toast
              </button>
            )}
            <button
              onClick={handleMarkAllRead}
              className="flex items-center gap-1 text-xs font-medium text-[#166534] hover:underline cursor-pointer whitespace-nowrap"
            >
              <Check className="w-3.5 h-3.5" />
              Mark All Read
            </button>
          </div>
        </div>
        <div className="divide-y divide-[#E2EAE3]">
          {notifications.length === 0 ? (
            <div className="p-6 text-[#526658]">No notifications.</div>
          ) : (
            notifications.map((n) => (
              <div key={n.id} className={`p-4 flex justify-between gap-4 ${!n.isRead ? 'bg-[#F8FAF8]' : ''}`}>
                <div>
                  <div className="font-semibold text-[#111C14]">{n.title}</div>
                  <div className="text-[#526658] mt-0.5">{n.message}</div>
                </div>
                <span className="font-mono text-[11px] text-[#6B7F71] whitespace-nowrap">
                  {new Date(n.createdAt).toLocaleDateString()}
                </span>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Audit Trail */}
      {auditLogs.length > 0 && (
        <div className="bg-white border border-[#E2EAE3] rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#E2EAE3] text-sm font-semibold text-[#111C14]">
            Security &amp; Workflow Audit Trail
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="bg-[#F8FAF8] border-b border-[#E2EAE3] text-[#526658]">
                <tr>
                  <th className="py-2.5 px-4">Timestamp</th>
                  <th className="py-2.5 px-4">User</th>
                  <th className="py-2.5 px-4">Role</th>
                  <th className="py-2.5 px-4">Action</th>
                  <th className="py-2.5 px-4">Entity</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2EAE3]">
                {auditLogs.slice(0, 25).map((l) => (
                  <tr key={l.id}>
                    <td className="py-2 px-4 font-mono text-[11px] text-[#526658]">
                      {new Date(l.createdAt).toLocaleString()}
                    </td>
                    <td className="py-2 px-4">{l.userEmail}</td>
                    <td className="py-2 px-4 text-[#526658]">{l.userRole}</td>
                    <td className="py-2 px-4 font-mono text-[#166534]">{l.action}</td>
                    <td className="py-2 px-4 text-[#526658]">{l.entityType}</td>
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
