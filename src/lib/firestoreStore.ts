import { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { writeOneMonthDemoDataset } from './demoDatasetSeeder';
import { SIDS_FARM_PRODUCTS } from '../data/sidsFarmCatalog';
import { apiFetch } from './api';
import {
  auth,
  db,
  ensureGoogleDriveAccessToken,
  getGoogleWorkspaceAccessToken,
  handleFirestoreError,
  OperationType,
} from './firebase';
import {
  AccessPolicyItem,
  AppRechargeItem,
  BtlEvent,
  CompetitorItem,
  DbUser,
  EventAttendanceItem,
  EventTargetConfig,
  FarmVisitCouponItem,
  FeedbackItem,
  HyderabadBtlFlagStatus,
  HyderabadEventCategory,
  HyderabadEventsFeedSnapshot,
  HyderabadUpcomingEventItem,
  KprMetricKey,
  LaunchCatalogConfig,
  LaunchPriceFeedback,
  LaunchProductCatalogItem,
  LaunchProductReviewItem,
  LaunchPurchaseIntent,
  LeadershipBudgetConfig,
  LeadershipKprTarget,
  MarketRadarBrandInsight,
  MarketRadarFeedSnapshot,
  MarketRadarTrend,
  MarketRadarUpdateItem,
  MarketRadarWebSource,
  MediaItem,
  MemberTier,
  NotificationItem,
  SalesRecord,
  TRAVEL_RATE_PER_KM,
  TargetCadence,
  TeamTargetsConfig,
  TravelTripDirection,
  TravelTripItem,
  TravelVerificationMethod,
  UserRole,
} from '../types';
import {
  DEFAULT_TEAM_TARGETS,
  normalizeTeamTargetsConfig,
  sanitizeEventTargetConfig,
  sanitizeTargetMetricSet,
} from './targetUtils';
import {
  collectPastWeeks,
  getTodayIsoLocal,
  getWeekBounds,
  getWeekBoundsFromKey,
  isDateInWeek,
  isEventInWeek,
  WeekBounds,
} from './weekUtils';

export const BOOTSTRAP_ADMIN_EMAIL = '';
export const BOOTSTRAP_ADMIN_EMAILS: string[] = [];

export function isBootstrapEmail(email?: string | null): boolean {
  return false;
}

const DEFAULT_EMAIL_SETTINGS = {
  recipients: [] as string[],
  ccRecipients: [] as string[],
  autoSendOnComplete: true,
  senderDisplayName: 'Sids Farm BTL Marketing Team',
  subjectTemplate: 'Sids Farm BTL Intelligence Report – [Event Name] – [Event Date]',
  includePdfAttachment: true,
  customGreeting: 'Dear Leadership Team,',
  customClosing: 'Regards,\nSids Farm BTL Marketing Team.',
};

export const ROLE_DEFINITIONS = [
  {
    id: 'role-team-member',
    name: 'Team Member',
    description:
      'Create new event records, upload photos & videos, enter customer feedback, record sampling/sales & competitor observations, and track report status.',
  },
  {
    id: 'role-team-leader',
    name: 'Team Leader',
    description:
      'View all team activities, monitor event execution & pending submissions, review customer feedback, view sales/conversion reports, and manage event records.',
  },
  {
    id: 'role-leadership-team',
    name: 'Leadership Team',
    description:
      'Full executive dashboard access, consolidated intelligence, recurring complaints & competitor monitoring, AI chat, PDF/Excel reports, email settings, and RBAC.',
  },
];

function toIso(val: unknown): string {
  if (!val) return new Date().toISOString();
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'object' && val !== null && 'seconds' in val) {
    return new Date(Number((val as any).seconds) * 1000).toISOString();
  }
  return String(val);
}

function trunc(val: unknown, maxLen: number): string {
  return String(val ?? '').trim().slice(0, maxLen);
}

function toPlainMap(val: unknown, fallback: Record<string, unknown> = {}): Record<string, unknown> {
  if (!val || typeof val !== 'object' || Array.isArray(val)) return { ...fallback };
  try {
    const clean = JSON.parse(JSON.stringify(val));
    if (clean && typeof clean === 'object' && !Array.isArray(clean)) return clean;
  } catch {
    // ignore non-serializable input
  }
  return { ...fallback };
}

function makeId(prefix = ''): string {
  const raw = doc(collection(db, 'events')).id;
  return prefix ? `${prefix}_${raw}` : raw;
}

function isBootstrapUser(user?: User | null): boolean {
  const u = user ?? auth.currentUser;
  return Boolean(u && isBootstrapEmail(u.email) && u.emailVerified);
}

export function emailToPolicyId(email: string): string {
  return String(email || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '_');
}

export function maskMobileNumber(mobile: string): string {
  const digits = String(mobile || '').replace(/\D/g, '');
  if (digits.length >= 4) {
    return `••••••${digits.slice(-4)}`;
  }
  const trimmed = String(mobile || '').trim();
  return trimmed.length > 2 ? `••••${trimmed.slice(-2)}` : '••••';
}

export function isUserLeadership(user: DbUser | null | undefined): boolean {
  if (!user) return false;
  return user.roleName === 'Leadership Team';
}

export function isUserFullTimerOrLeader(user: DbUser | null | undefined): boolean {
  if (!user) return false;
  if (user.roleName === 'Leadership Team' || user.roleName === 'Team Leader') return true;
  return user.memberTier === 'Full-Timer';
}

let cachedUserIsFullTimer = false;
let cachedUserIsActive = false;

export function requireCurrentUser(): User {
  const u = auth.currentUser;
  if (!u) {
    cachedUserIsFullTimer = false;
    cachedUserIsActive = false;
    throw new Error('Authentication required. Please sign in.');
  }
  return u;
}

export async function queryScoped<T extends Record<string, any>>(colName: string): Promise<(T & { id: string })[]> {
  const u = requireCurrentUser();
  try {
    const canReadAllTeamDocs = isBootstrapUser(u) || cachedUserIsFullTimer;
    const canReadAllEvents = colName === 'events' && cachedUserIsActive;
    if (canReadAllTeamDocs || canReadAllEvents) {
      const snap = await getDocs(collection(db, colName));
      return snap.docs.map((d) => ({ id: d.id, ...(d.data() as T) }));
    }

    const [ownSnap, demoSnap] = await Promise.all([
      getDocs(query(collection(db, colName), where('authorizedUids', 'array-contains', u.uid))),
      getDocs(query(collection(db, colName), where('isDemo', '==', true))),
    ]);
    const map = new Map<string, T & { id: string }>();
    for (const d of [...ownSnap.docs, ...demoSnap.docs]) {
      map.set(d.id, { id: d.id, ...(d.data() as T) });
    }
    return Array.from(map.values());
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, colName);
  }
}

export async function getTeamAuthorizedUids(currentUid: string): Promise<string[]> {
  const effectiveUid = auth.currentUser?.uid || currentUid;
  const isValidDocId = (v: string) => v.length >= 1 && v.length <= 128 && /^[a-zA-Z0-9_\-]+$/.test(v);
  try {
    const snap = isBootstrapUser()
      ? await getDocs(collection(db, 'team_directory'))
      : await getDocs(query(collection(db, 'team_directory'), where('isActive', '==', true)));
    const uids = new Set<string>(isValidDocId(effectiveUid) ? [effectiveUid] : []);
    for (const d of snap.docs) {
      if (uids.size >= 25) break;
      if (isValidDocId(d.id)) {
        uids.add(d.id);
      }
    }
    return uids.size > 0 ? Array.from(uids) : [effectiveUid];
  } catch {
    return [effectiveUid];
  }
}

export async function logAuditFs(
  user: DbUser,
  action: string,
  entityType: string,
  entityId: string,
  details: Record<string, unknown> = {},
  isDemo = false
) {
  const id = makeId('audit');
  const effectiveUid = auth.currentUser?.uid || user.uid;
  try {
    await setDoc(doc(db, 'audit_logs', id), {
      userId: effectiveUid,
      userEmail: trunc(user.email, 200),
      userRole: trunc(user.roleName, 60),
      action: trunc(action, 100),
      entityType: trunc(entityType, 80),
      entityId: trunc(entityId, 128),
      details,
      isDemo,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    console.warn('Audit log skipped:', err);
  }
}

// ---------------- USER SYNC & RBAC ----------------

export async function syncCurrentUser(): Promise<{
  user: DbUser;
  unreadNotifications: number;
  hasDemoData: boolean;
}> {
  return withExponentialBackoff(
    async () => {
      const u = requireCurrentUser();
  const userRef = doc(db, 'users', u.uid);
  const dirRef = doc(db, 'team_directory', u.uid);
  const bootstrap = isBootstrapUser(u);

  let userData: DbUser;
  const email = trunc(u.email || `${u.uid}@sidsfarm.local`, 200);
  const policyId = emailToPolicyId(email);
  let policyData: {
    roleName: UserRole;
    memberTier: MemberTier;
    name?: string | null;
    phone?: string | null;
    region?: string | null;
    isActive: boolean;
  } | null = null;

  if (!bootstrap && policyId) {
    try {
      const pSnap = await getDoc(doc(db, 'access_policies', policyId));
      if (pSnap.exists()) {
        const pd = pSnap.data();
        policyData = {
          roleName: (pd.roleName as UserRole) || 'Team Member',
          memberTier: (pd.memberTier as MemberTier) || 'Intern',
          name: pd.name ? trunc(pd.name, 120) : null,
          phone: pd.phone ? trunc(pd.phone, 40) : null,
          region: pd.region ? trunc(pd.region, 120) : null,
          isActive: pd.isActive !== false,
        };
      }
    } catch {
      // ignore policy lookup failure
    }
  }

  if (!bootstrap && policyData && !policyData.isActive) {
    cachedUserIsFullTimer = false;
    cachedUserIsActive = false;
    throw new Error(
      `Access paused for ${email}. Ask a Marketing Executive or Team Leader to re-enable your account in Team & Executive Access.`
    );
  }

  try {
    const snap = await getDoc(userRef);

    if (!snap.exists()) {
      const assignedRole: UserRole = bootstrap
        ? 'Leadership Team'
        : policyData?.roleName || 'Team Member';
      const assignedTier: MemberTier = bootstrap
        ? 'Full-Timer'
        : policyData?.memberTier || (assignedRole !== 'Team Member' ? 'Full-Timer' : 'Intern');
      const displayName = trunc(
        policyData?.name || u.displayName || u.email?.split('@')[0] || 'Team Member',
        120
      );
      const assignedPhone = policyData?.phone ? trunc(policyData.phone, 40) : null;
      const assignedRegion = trunc(policyData?.region || 'Hyderabad', 120);

      await setDoc(userRef, {
        uid: u.uid,
        email,
        name: displayName,
        roleName: assignedRole,
        memberTier: assignedTier,
        phone: assignedPhone,
        region: assignedRegion,
        isActive: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await setDoc(dirRef, {
        uid: u.uid,
        name: displayName,
        roleName: assignedRole,
        memberTier: assignedTier,
        region: assignedRegion,
        isActive: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (bootstrap) {
        await setDoc(doc(db, 'admins', u.uid), {
          uid: u.uid,
          email,
          grantedBy: u.uid,
          createdAt: serverTimestamp(),
        });
      }

      userData = {
        id: u.uid,
        uid: u.uid,
        email,
        name: displayName,
        roleName: assignedRole,
        memberTier: assignedTier,
        phone: assignedPhone,
        region: assignedRegion,
        isActive: true,
      };
    } else {
      const d = snap.data();
      let resolvedRole = d.roleName as UserRole;
      let resolvedTier: MemberTier =
        (d.memberTier as MemberTier) ||
        policyData?.memberTier ||
        (resolvedRole === 'Leadership Team' || resolvedRole === 'Team Leader' || bootstrap ? 'Full-Timer' : 'Intern');
      let resolvedName = String(d.name || u.displayName || 'Team Member');
      let resolvedRegion = String(d.region || 'Hyderabad');
      let resolvedPhone = d.phone ?? null;

      if (!bootstrap && policyData && policyData.isActive) {
        const nextName = policyData.name || resolvedName;
        const nextRegion = policyData.region || resolvedRegion;
        const nextPhone = policyData.phone ?? resolvedPhone;
        const needsRoleSync =
          policyData.roleName !== resolvedRole || policyData.memberTier !== resolvedTier;
        const needsProfileSync =
          nextName !== resolvedName || nextRegion !== resolvedRegion || nextPhone !== resolvedPhone;

        if (needsRoleSync || needsProfileSync) {
          try {
            await updateDoc(userRef, {
              roleName: policyData.roleName,
              memberTier: policyData.memberTier,
              name: trunc(nextName, 120),
              region: trunc(nextRegion, 120),
              phone: nextPhone ? trunc(nextPhone, 40) : null,
              isActive: true,
              updatedAt: serverTimestamp(),
            });
            await updateDoc(dirRef, {
              roleName: policyData.roleName,
              memberTier: policyData.memberTier,
              name: trunc(nextName, 120),
              region: trunc(nextRegion, 120),
              isActive: true,
              updatedAt: serverTimestamp(),
            }).catch(() => {});
            resolvedRole = policyData.roleName;
            resolvedTier = policyData.memberTier;
            resolvedName = nextName;
            resolvedRegion = nextRegion;
            resolvedPhone = nextPhone;
          } catch {
            // keep existing profile if policy sync update is restricted
          }
        }
      }

      userData = {
        id: snap.id,
        uid: d.uid,
        email: d.email,
        name: resolvedName,
        roleName: resolvedRole,
        memberTier: resolvedTier,
        phone: resolvedPhone,
        region: resolvedRegion,
        isActive: Boolean(d.isActive),
      };

      const dirSnap = await getDoc(dirRef);
      if (!dirSnap.exists()) {
        await setDoc(dirRef, {
          uid: u.uid,
          name: trunc(userData.name, 120),
          roleName: userData.roleName,
          memberTier: resolvedTier,
          region: userData.region || 'Hyderabad',
          isActive: userData.isActive,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      if (bootstrap && userData.roleName === 'Leadership Team') {
        const adminSnap = await getDoc(doc(db, 'admins', u.uid));
        if (!adminSnap.exists()) {
          await setDoc(doc(db, 'admins', u.uid), {
            uid: u.uid,
            email: trunc(userData.email, 200),
            grantedBy: u.uid,
            createdAt: serverTimestamp(),
          });
        }
      }
    }
  } catch (error: any) {
    if (error?.message && String(error.message).includes('Access not granted yet')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `users/${u.uid}`);
  }

  if (!userData.isActive) {
    cachedUserIsFullTimer = false;
    cachedUserIsActive = false;
    throw new Error('Account is deactivated. Contact Leadership Team.');
  }

  cachedUserIsFullTimer = isUserFullTimerOrLeader(userData);
  cachedUserIsActive = userData.isActive;

  const [allNotifs, allEvents] = await Promise.all([
    queryScoped<any>('notifications'),
    queryScoped<any>('events'),
  ]);

  return {
    user: userData,
    unreadNotifications: allNotifs.filter((n) => !n.isRead).length,
    hasDemoData: allEvents.some((e) => e.isDemo === true),
  };
    },
    { maxRetries: 4, initialDelayMs: 600 }
  );
}

export async function listTeamMembers(): Promise<{ users: DbUser[]; roles: typeof ROLE_DEFINITIONS }> {
  const u = requireCurrentUser();
  try {
    const [dirSnap, eventsList] = await Promise.all([
      isBootstrapUser(u)
        ? getDocs(collection(db, 'team_directory'))
        : getDocs(query(collection(db, 'team_directory'), where('isActive', '==', true))),
      queryScoped<any>('events'),
    ]);

    let emailMap = new Map<string, string>();
    if (isBootstrapUser(u)) {
      const usersSnap = await getDocs(collection(db, 'users'));
      emailMap = new Map(usersSnap.docs.map((d) => [d.id, String(d.data().email || '')]));
    }

    const users: DbUser[] = dirSnap.docs.map((d) => {
      const data = d.data();
      const led = eventsList.filter((e) => e.teamLeaderId === d.id || e.teamLeaderName === data.name);
      const roleName = data.roleName as UserRole;
      const memberTier: MemberTier =
        (data.memberTier as MemberTier) ||
        (roleName === 'Leadership Team' || roleName === 'Team Leader' ? 'Full-Timer' : 'Intern');
      return {
        id: d.id,
        uid: data.uid,
        email: emailMap.get(d.id) || (d.id === u.uid ? u.email || '' : 'Verified Team Member'),
        name: data.name,
        roleName,
        memberTier,
        region: data.region || 'Hyderabad',
        isActive: Boolean(data.isActive),
        eventsLed: led.length,
        completedEvents: led.filter((e) => e.status === 'COMPLETED').length,
      };
    });

    return { users, roles: ROLE_DEFINITIONS };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'team_directory');
  }
}

export async function updateMemberRole(
  currentUser: DbUser,
  targetUid: string,
  roleName: UserRole,
  region?: string,
  isActive?: boolean,
  memberTier?: MemberTier
) {
  try {
    const dirRef = doc(db, 'team_directory', targetUid);
    const dirSnap = await getDoc(dirRef);
    if (!dirSnap.exists()) throw new Error('Team member not found.');

    const prevData = dirSnap.data();
    const prevRole = (prevData.roleName as UserRole) || 'Team Member';
    const prevTier: MemberTier =
      (prevData.memberTier as MemberTier) ||
      (prevRole === 'Leadership Team' || prevRole === 'Team Leader' ? 'Full-Timer' : 'Intern');

    const nextActive = isActive !== undefined ? isActive : Boolean(prevData.isActive);
    const nextRegion = region !== undefined ? trunc(region, 120) : prevData.region || 'Hyderabad';
    const nextTier: MemberTier =
      memberTier ||
      prevTier ||
      (roleName === 'Leadership Team' || roleName === 'Team Leader' ? 'Full-Timer' : 'Intern');

    const callerIsLeadership = isUserLeadership(currentUser);
    if (!callerIsLeadership) {
      if (
        prevTier !== 'Intern' ||
        prevRole !== 'Team Member' ||
        nextTier !== 'Intern' ||
        roleName !== 'Team Member'
      ) {
        throw new Error('Only Leadership can add, promote, or modify Marketing Executives and Leadership accounts.');
      }
    }

    await updateDoc(dirRef, {
      roleName,
      memberTier: nextTier,
      region: nextRegion,
      isActive: nextActive,
      updatedAt: serverTimestamp(),
    });

    const userRef = doc(db, 'users', targetUid);
    const userSnap = await getDoc(userRef).catch(() => null);
    if (userSnap && userSnap.exists()) {
      await updateDoc(userRef, {
        roleName,
        memberTier: nextTier,
        region: nextRegion,
        isActive: nextActive,
        updatedAt: serverTimestamp(),
      }).catch(() => {});

      const email = String(userSnap.data().email || '').trim().toLowerCase();
      if (email && email.includes('@')) {
        const pid = emailToPolicyId(email);
        const polRef = doc(db, 'access_policies', pid);
        const existingPol = await getDoc(polRef).catch(() => null);
        if (existingPol && existingPol.exists()) {
          await updateDoc(polRef, {
            memberTier: nextTier,
            roleName,
            region: nextRegion,
            isActive: nextActive,
            assignedBy: currentUser.uid,
            updatedAt: serverTimestamp(),
          }).catch(() => {});
        } else {
          await setDoc(polRef, {
            email: trunc(email, 200),
            name: trunc(userSnap.data().name || '', 120) || null,
            region: nextRegion,
            memberTier: nextTier,
            roleName,
            isActive: nextActive,
            assignedBy: currentUser.uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          }).catch(() => {});
        }
      }

      if (isBootstrapUser()) {
        const adminRef = doc(db, 'admins', targetUid);
        if (roleName === 'Leadership Team') {
          await setDoc(adminRef, {
            uid: targetUid,
            email: trunc(userSnap.data().email, 200),
            grantedBy: currentUser.uid,
            createdAt: serverTimestamp(),
          });
        } else {
          const existingAdmin = await getDoc(adminRef);
          if (existingAdmin.exists() && targetUid !== currentUser.uid) {
            await deleteDoc(adminRef);
          }
        }
      }
    }

    await logAuditFs(currentUser, 'UPDATE_USER_ROLE', 'user', targetUid, {
      roleName,
      memberTier: nextTier,
      isActive: nextActive,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `team_directory/${targetUid}`);
  }
}

export async function listAccessPoliciesFs(): Promise<AccessPolicyItem[]> {
  try {
    const snap = await getDocs(collection(db, 'access_policies'));
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          email: data.email,
          name: data.name ?? null,
          phone: data.phone ?? null,
          region: data.region ?? null,
          assignedEventName: data.assignedEventName ?? null,
          notes: data.notes ?? null,
          memberTier: data.memberTier as MemberTier,
          roleName: data.roleName as UserRole,
          isActive: data.isActive !== false,
          assignedBy: data.assignedBy,
          createdAt: toIso(data.createdAt),
          updatedAt: toIso(data.updatedAt),
        };
      })
      .sort((a, b) => a.email.localeCompare(b.email));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'access_policies');
  }
}

export async function upsertAccessPolicyFs(
  currentUser: DbUser,
  email: string,
  memberTier: MemberTier,
  roleName: UserRole,
  details?: {
    name?: string | null;
    phone?: string | null;
    region?: string | null;
    assignedEventName?: string | null;
    notes?: string | null;
    isActive?: boolean;
  }
) {
  const callerIsLeadership = isUserLeadership(currentUser);
  if (!callerIsLeadership && (memberTier !== 'Intern' || roleName !== 'Team Member')) {
    throw new Error('Only Leadership can add or modify Marketing Executives and Leadership accounts.');
  }

  const cleanEmail = trunc(email.trim().toLowerCase(), 200);
  if (!cleanEmail || !cleanEmail.includes('@')) {
    throw new Error('Please enter a valid email address.');
  }
  const policyId = emailToPolicyId(cleanEmail);
  const cleanName = details?.name?.trim() ? trunc(details.name, 120) : null;
  const cleanPhone = details?.phone?.trim() ? trunc(details.phone, 40) : null;
  const cleanRegion = details?.region?.trim() ? trunc(details.region, 120) : null;
  const cleanAssignedEvent = details?.assignedEventName?.trim()
    ? trunc(details.assignedEventName, 200)
    : null;
  const cleanNotes = details?.notes?.trim() ? trunc(details.notes, 400) : null;
  const nextActive = details?.isActive !== undefined ? Boolean(details.isActive) : true;

  try {
    const ref = doc(db, 'access_policies', policyId);
    const existing = await getDoc(ref);
    if (existing.exists()) {
      const prev = existing.data();
      if (!callerIsLeadership && (prev.memberTier !== 'Intern' || prev.roleName !== 'Team Member')) {
        throw new Error('Only Leadership can modify Marketing Executive or Leadership access.');
      }
      await updateDoc(ref, {
        memberTier,
        roleName,
        name: cleanName ?? prev.name ?? null,
        phone: cleanPhone ?? prev.phone ?? null,
        region: cleanRegion ?? prev.region ?? null,
        assignedEventName: cleanAssignedEvent ?? prev.assignedEventName ?? null,
        notes: cleanNotes ?? prev.notes ?? null,
        isActive: nextActive,
        assignedBy: currentUser.uid,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        email: cleanEmail,
        name: cleanName,
        phone: cleanPhone,
        region: cleanRegion,
        assignedEventName: cleanAssignedEvent,
        notes: cleanNotes,
        memberTier,
        roleName,
        isActive: nextActive,
        assignedBy: currentUser.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await logAuditFs(currentUser, 'UPSERT_ACCESS_POLICY', 'access_policy', policyId, {
      email: cleanEmail,
      name: cleanName,
      memberTier,
      roleName,
      isActive: nextActive,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `access_policies/${policyId}`);
  }
}

export async function setAccessPolicyActiveFs(
  currentUser: DbUser,
  policyId: string,
  isActive: boolean
) {
  try {
    const ref = doc(db, 'access_policies', policyId);
    if (!isUserLeadership(currentUser)) {
      const snap = await getDoc(ref);
      const data = snap.exists() ? snap.data() : null;
      if (data && (data.memberTier !== 'Intern' || data.roleName !== 'Team Member')) {
        throw new Error('Only Leadership can pause or activate Marketing Executive and Leadership access.');
      }
    }
    await updateDoc(ref, {
      isActive,
      assignedBy: currentUser.uid,
      updatedAt: serverTimestamp(),
    });
    await logAuditFs(currentUser, 'TOGGLE_ACCESS_POLICY', 'access_policy', policyId, { isActive });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `access_policies/${policyId}`);
  }
}

export async function deleteAccessPolicyFs(currentUser: DbUser, policyId: string) {
  try {
    const ref = doc(db, 'access_policies', policyId);
    if (!isUserLeadership(currentUser)) {
      const snap = await getDoc(ref);
      const data = snap.exists() ? snap.data() : null;
      if (data && (data.memberTier !== 'Intern' || data.roleName !== 'Team Member')) {
        throw new Error('Only Leadership can remove Marketing Executive or Leadership access.');
      }
    }
    await deleteDoc(ref);
    await logAuditFs(currentUser, 'DELETE_ACCESS_POLICY', 'access_policy', policyId);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `access_policies/${policyId}`);
  }
}

export interface SelectableTeamMember {
  id: string;
  name: string;
  email: string | null;
  memberTier: MemberTier;
  roleName: UserRole;
  region: string;
  source: 'invited' | 'active';
}

export async function listSelectableTeamRosterFs(): Promise<SelectableTeamMember[]> {
  requireCurrentUser();
  const [polSnap, dirSnap] = await Promise.all([
    getDocs(collection(db, 'access_policies')).catch(() => ({ docs: [] as any[] })),
    getDocs(query(collection(db, 'team_directory'), where('isActive', '==', true))).catch(() => ({
      docs: [] as any[],
    })),
  ]);

  const byKey = new Map<string, SelectableTeamMember>();
  const seenNames = new Set<string>();

  for (const d of polSnap.docs) {
    const data = d.data();
    if (data.isActive === false) continue;
    const email = String(data.email || '').trim().toLowerCase();
    const rawName = String(data.name || '').trim();
    const displayName = rawName || (email ? email.split('@')[0] : 'Team Member');
    const nameKey = displayName.toLowerCase();
    const memberTier: MemberTier = data.memberTier === 'Full-Timer' ? 'Full-Timer' : 'Intern';
    const roleName = (data.roleName as UserRole) || 'Team Member';

    seenNames.add(nameKey);
    byKey.set(email || d.id, {
      id: `pol:${d.id}`,
      name: displayName,
      email: email || null,
      memberTier,
      roleName,
      region: String(data.region || 'Hyderabad'),
      source: 'invited',
    });
  }

  for (const d of dirSnap.docs) {
    const data = d.data();
    const displayName = String(data.name || '').trim();
    if (!displayName) continue;
    const nameKey = displayName.toLowerCase();
    const roleName = (data.roleName as UserRole) || 'Team Member';
    const memberTier: MemberTier =
      (data.memberTier as MemberTier) ||
      (roleName === 'Leadership Team' || roleName === 'Team Leader' ? 'Full-Timer' : 'Intern');

    if (seenNames.has(nameKey)) {
      for (const existing of byKey.values()) {
        if (existing.name.toLowerCase() === nameKey) {
          existing.source = 'active';
          break;
        }
      }
      continue;
    }

    seenNames.add(nameKey);
    byKey.set(`dir:${d.id}`, {
      id: `dir:${d.id}`,
      name: displayName,
      email: null,
      memberTier,
      roleName,
      region: String(data.region || 'Hyderabad'),
      source: 'active',
    });
  }

  return Array.from(byKey.values()).sort((a, b) => {
    if (a.memberTier !== b.memberTier) {
      return a.memberTier === 'Intern' ? -1 : 1;
    }
    return a.name.localeCompare(b.name);
  });
}

// ---------------- DASHBOARD AGGREGATION & LIVE SYNC ----------------

interface DashboardMemberProfile {
  uid: string;
  name: string;
  roleName: UserRole;
  memberTier: MemberTier;
  region: string;
}

export const DEFAULT_LAUNCH_PRODUCTS: LaunchProductCatalogItem[] = [
  {
    id: 'launch_a2_bilona_ghee',
    name: 'A2 Bilona Cultured Ghee (Test Batch)',
    category: 'Cultured Ghee',
    targetLaunchWindow: 'Launching Next Month',
    targetPriceInr: 950,
    isActive: true,
  },
  {
    id: 'launch_probiotic_lassi',
    name: 'Probiotic High-Protein Lassi',
    category: 'Probiotic Beverages',
    targetLaunchWindow: 'Pilot Tasting',
    targetPriceInr: 60,
    isActive: true,
  },
  {
    id: 'launch_ragi_cocoa_shake',
    name: 'Ragi Cocoa A2 Milk Shake',
    category: 'Flavoured A2 Milk',
    targetLaunchWindow: 'Pre-Launch Trial',
    targetPriceInr: 45,
    isActive: true,
  },
  {
    id: 'launch_clay_pot_malai_dahi',
    name: 'A2 Malai Dahi (Clay Pot)',
    category: 'Cultured Dairy',
    targetLaunchWindow: 'Upcoming SKU',
    targetPriceInr: 75,
    isActive: true,
  },
  {
    id: 'launch_cold_brew_milk',
    name: 'Farm-Fresh Cold Brew Coffee Milk',
    category: 'Dairy Beverages',
    targetLaunchWindow: 'Pilot Tasting',
    targetPriceInr: 70,
    isActive: true,
  },
];

export function normalizeLaunchCatalogConfig(raw?: Partial<LaunchCatalogConfig> | null): LaunchCatalogConfig {
  const list = Array.isArray(raw?.products) && raw.products.length > 0
    ? raw.products
        .map((p, idx) => ({
          id: trunc(p?.id || `launch_sku_${idx}`, 80) || `launch_sku_${idx}`,
          name: trunc(p?.name || '', 160),
          category: trunc(p?.category || 'Upcoming Launch', 80) || 'Upcoming Launch',
          targetLaunchWindow: trunc(p?.targetLaunchWindow || 'Pre-Launch Trial', 60) || 'Pre-Launch Trial',
          targetPriceInr:
            p?.targetPriceInr !== undefined && p?.targetPriceInr !== null && Number(p.targetPriceInr) > 0
              ? Math.round(Number(p.targetPriceInr))
              : null,
          isActive: p?.isActive !== false,
        }))
        .filter((p) => Boolean(p.name))
        .slice(0, 30)
    : DEFAULT_LAUNCH_PRODUCTS.map((p) => ({ ...p }));

  return {
    products: list.length > 0 ? list : DEFAULT_LAUNCH_PRODUCTS.map((p) => ({ ...p })),
    updatedBy: raw?.updatedBy ? String(raw.updatedBy) : undefined,
    updatedByName: raw?.updatedByName ? String(raw.updatedByName) : undefined,
    updatedAt: raw?.updatedAt ? String(raw.updatedAt) : undefined,
  };
}

interface DashboardRawInputs {
  allEventsRaw: any[];
  allFeedback: any[];
  allSales: any[];
  allTrials: any[];
  allLeads: any[];
  allCompetitors: any[];
  allReports: any[];
  allCoupons: any[];
  allRecharges: any[];
  allLaunchReviews?: any[];
  allMedia?: any[];
  allTravelTrips?: any[];
  memberNameByUid?: Map<string, string>;
  memberDirectory?: DashboardMemberProfile[];
  teamTargets?: TeamTargetsConfig;
  budgetConfig?: LeadershipBudgetConfig;
  launchCatalogConfig?: LaunchCatalogConfig;
}

export function computeEventEffectiveFootfall(
  event: { id: string; actualFootfall?: number },
  sources: {
    feedback?: any[];
    sales?: any[];
    recharges?: any[];
    coupons?: any[];
    leads?: any[];
    trials?: any[];
  }
): number {
  const evId = event.id;
  const manual = Math.max(0, Number(event.actualFootfall || 0));
  const namedVisitors = new Set<string>();
  let unnamedCount = 0;

  const registerPerson = (rawName: unknown) => {
    const clean = String(rawName || '').trim().toLowerCase();
    if (clean && clean !== 'anonymous' && clean !== 'walk-in' && clean !== 'app user') {
      namedVisitors.add(clean);
    } else {
      unnamedCount += 1;
    }
  };

  for (const f of sources.feedback || []) {
    if (f.eventId === evId) registerPerson(f.customerName);
  }
  for (const r of sources.recharges || []) {
    if (r.eventId === evId) registerPerson(r.customerName);
  }
  for (const c of sources.coupons || []) {
    if (c.eventId === evId) registerPerson(c.customerName);
  }
  for (const l of sources.leads || []) {
    if (l.eventId === evId) registerPerson(l.leadName);
  }
  for (const s of sources.sales || []) {
    if (s.eventId !== evId) continue;
    const clean = String(s.customerName || '').trim().toLowerCase();
    if (clean && clean !== 'anonymous' && clean !== 'walk-in') {
      namedVisitors.add(clean);
    } else {
      const buyers = Number(s.purchasersCount || 0);
      unnamedCount += buyers > 0 ? buyers : Number(s.unitsSold || 0) > 0 ? 1 : 0;
    }
  }

  let trialsSum = 0;
  for (const t of sources.trials || []) {
    if (t.eventId === evId) trialsSum += Math.max(0, Number(t.trialsCount || 0));
  }

  const recordedFootfall = namedVisitors.size + unnamedCount;
  return Math.max(manual, recordedFootfall, trialsSum);
}

export function computeEventEffectiveSamples(
  event: { id: string; samplesDistributed?: number },
  sales: any[] = []
): number {
  const manual = Math.max(0, Number(event.samplesDistributed || 0));
  let samplingUnits = 0;
  for (const s of sales) {
    if (s.eventId === event.id && s.recordType === 'sampling') {
      samplingUnits += Math.max(0, Number(s.unitsSold || 0));
    }
  }
  return Math.max(manual, samplingUnits);
}

export function resolveEventDirectSpend(e: {
  eventExpenses?: number;
  communityFeeInr?: number;
  porterCostInr?: number;
  miscExpenseInr?: number;
}): number {
  const itemized =
    Math.max(0, Number(e.communityFeeInr || 0)) +
    Math.max(0, Number(e.porterCostInr || 0)) +
    Math.max(0, Number(e.miscExpenseInr || 0));
  return Math.max(Math.max(0, Number(e.eventExpenses || 0)), itemized);
}

export function computeDashboardPayload(raw: DashboardRawInputs, targetWeekKey?: string) {
  const {
    allEventsRaw,
    allFeedback,
    allSales,
    allTrials,
    allLeads,
    allCompetitors,
    allReports,
    allCoupons,
    allRecharges,
    allLaunchReviews = [],
    allMedia = [],
    allTravelTrips = [],
    memberNameByUid = new Map<string, string>(),
    memberDirectory = [],
    teamTargets = normalizeTeamTargetsConfig(DEFAULT_TEAM_TARGETS),
    budgetConfig = { allocatedBudgetInr: 250000, sampleUnitCostInr: 25, periodLabel: 'Monthly BTL Allocation' },
    launchCatalogConfig = normalizeLaunchCatalogConfig(null),
  } = raw;

  const todayIso = getTodayIsoLocal();
  const currentWeek = getWeekBounds(todayIso);
  const activeWeek: WeekBounds = (targetWeekKey ? getWeekBoundsFromKey(targetWeekKey) : null) || currentWeek;

  const baseEventsAllTime: BtlEvent[] = allEventsRaw
    .map((e) => ({ ...e, createdAt: toIso(e.createdAt) }))
    .sort((a, b) => String(b.eventDate || '').localeCompare(String(a.eventDate || '')));

  const rawEventIds = new Set(baseEventsAllTime.map((e) => e.id));
  const hasLiveEvent = (r: any) => Boolean(r?.eventId && rawEventIds.has(r.eventId));
  const liveFeedback = allFeedback.filter(hasLiveEvent);
  const liveSales = allSales.filter(hasLiveEvent);
  const liveTrials = allTrials.filter(hasLiveEvent);
  const liveLeads = allLeads.filter(hasLiveEvent);
  const liveCompetitors = allCompetitors.filter(hasLiveEvent);
  const liveReports = allReports.filter(hasLiveEvent);
  const liveCoupons = allCoupons.filter(hasLiveEvent);
  const liveRecharges = allRecharges.filter(hasLiveEvent);
  const liveLaunchReviews = allLaunchReviews.filter(hasLiveEvent);
  const liveMedia = allMedia.filter(hasLiveEvent);
  const liveTravelTrips = allTravelTrips.filter(hasLiveEvent);

  const footfallSources = {
    feedback: liveFeedback,
    sales: liveSales,
    recharges: liveRecharges,
    coupons: liveCoupons,
    leads: liveLeads,
    trials: liveTrials,
  };

  const allEventsAllTime: BtlEvent[] = baseEventsAllTime.map((e) => ({
    ...e,
    actualFootfall: computeEventEffectiveFootfall(e, footfallSources),
    samplesDistributed: computeEventEffectiveSamples(e, liveSales),
    eventExpenses: resolveEventDirectSpend(e),
  }));

  const allEventById = new Map<string, BtlEvent>(allEventsAllTime.map((e) => [e.id, e]));

  const pastWeeks = collectPastWeeks(
    [
      ...allEventsAllTime.map((e) => e.eventDate),
      ...liveSales.map((s) => s.salesDate),
      ...liveFeedback.map((f) => f.feedbackDate),
      ...liveCoupons.map((c) => c.issuedDate),
      ...liveRecharges.map((r) => r.rechargeDate),
    ],
    currentWeek.weekKey
  );

  // Strict weekly isolation: only include records belonging to activeWeek (default = current week)
  const allEvents = allEventsAllTime.filter((e) => isEventInWeek(e, activeWeek));
  const weekEventIds = new Set(allEvents.map((e) => e.id));

  const resolveRecordDate = (explicitDate: string | undefined, eventId: string | undefined, createdAt: unknown): string => {
    if (explicitDate && /^\d{4}-\d{2}-\d{2}/.test(explicitDate)) return explicitDate.slice(0, 10);
    if (eventId && allEventById.has(eventId)) return String(allEventById.get(eventId)!.eventDate || '').slice(0, 10);
    return toIso(createdAt).slice(0, 10);
  };

  const weekFeedback = liveFeedback.filter((f) => isDateInWeek(resolveRecordDate(f.feedbackDate, f.eventId, f.createdAt), activeWeek));
  const weekSales = liveSales.filter((s) => isDateInWeek(resolveRecordDate(s.salesDate, s.eventId, s.createdAt), activeWeek));
  const weekTrials = liveTrials.filter((t) => isDateInWeek(resolveRecordDate(t.trialDate, t.eventId, t.createdAt), activeWeek));
  const weekCoupons = liveCoupons.filter(
    (c) => c.weekKey === activeWeek.weekKey || isDateInWeek(resolveRecordDate(c.issuedDate, c.eventId, c.createdAt), activeWeek)
  );
  const weekRecharges = liveRecharges.filter(
    (r) => r.weekKey === activeWeek.weekKey || isDateInWeek(resolveRecordDate(r.rechargeDate, r.eventId, r.createdAt), activeWeek)
  );
  const weekLeads = liveLeads.filter((l) =>
    (l.eventId && weekEventIds.has(l.eventId)) || isDateInWeek(toIso(l.createdAt).slice(0, 10), activeWeek)
  );
  const weekCompetitors = liveCompetitors.filter((c) =>
    (c.eventId && weekEventIds.has(c.eventId)) || isDateInWeek(toIso(c.createdAt).slice(0, 10), activeWeek)
  );
  const weekReports = liveReports.filter((r) =>
    (r.eventId && weekEventIds.has(r.eventId)) || isDateInWeek(toIso(r.createdAt).slice(0, 10), activeWeek)
  );
  const weekMedia = liveMedia.filter((m) =>
    (m.eventId && weekEventIds.has(m.eventId)) || isDateInWeek(toIso(m.uploadedAt).slice(0, 10), activeWeek)
  );
  const weekLaunchReviews = liveLaunchReviews.filter(
    (r) =>
      r.weekKey === activeWeek.weekKey ||
      isDateInWeek(resolveRecordDate(r.reviewDate, r.eventId, r.createdAt), activeWeek)
  );
  const normalizedTravelTrips: TravelTripItem[] = liveTravelTrips
    .map((t) => ({
      ...t,
      startedAtIso: t.startedAtIso || toIso(t.startedAt),
      endedAtIso: t.endedAtIso || null,
      gpsTrackedKm: Number(t.gpsTrackedKm || 0),
      trackedDistanceKm: Number(t.trackedDistanceKm || 0),
      trackedPointsCount: Number(t.trackedPointsCount || 0),
      routeDistanceKm: t.routeDistanceKm !== undefined && t.routeDistanceKm !== null ? Number(t.routeDistanceKm) : null,
      ratePerKm: Number(t.ratePerKm || TRAVEL_RATE_PER_KM),
      allowanceAmountInr: Number(t.allowanceAmountInr || 0),
    }))
    .sort((a, b) => String(b.startedAtIso || '').localeCompare(String(a.startedAtIso || '')));

  const weekTravelTrips = normalizedTravelTrips.filter(
    (t) => t.status === 'IN_PROGRESS' || isDateInWeek(t.tripDate || t.startedAtIso.slice(0, 10), activeWeek)
  );
  const completedWeekTrips = weekTravelTrips.filter((t) => t.status === 'COMPLETED');
  const totalTravelKm = Number(
    completedWeekTrips.reduce((sum, t) => sum + Number(t.trackedDistanceKm || 0), 0).toFixed(2)
  );
  const totalTravelAllowanceInr = Math.round(
    completedWeekTrips.reduce((sum, t) => sum + Number(t.allowanceAmountInr || 0), 0) * 100
  ) / 100;

  const totalEvents = allEvents.length;
  const totalConsumersReached = allEvents.reduce((s, e) => s + Number(e.actualFootfall || 0), 0);
  const totalSamplesDistributed = allEvents.reduce((s, e) => s + Number(e.samplesDistributed || 0), 0);
  const totalFeedback = weekFeedback.length;
  const positiveFeedback = weekFeedback.filter((f) => f.sentiment === 'Positive').length;
  const negativeFeedback = weekFeedback.filter((f) => f.sentiment === 'Negative').length;
  const neutralFeedback = weekFeedback.filter((f) => f.sentiment === 'Neutral').length;
  const totalSalesGenerated = weekSales.reduce((s, r) => s + Number(r.totalRevenue || 0), 0);
  const totalLeadsGenerated = weekLeads.length;
  const consumerIssuesCount = weekFeedback.filter(
    (f) => f.sentiment === 'Negative' || f.severity === 'High' || f.severity === 'Critical'
  ).length;

  const totalCouponsGiven = weekCoupons.reduce((s, c) => s + Number(c.couponsCount || 0), 0);
  const totalCouponRecipients = weekCoupons.length;
  const totalAppInstalls = weekRecharges.filter((r) => Boolean(r.appInstalled)).length;
  const totalRechargesCount = weekRecharges.filter((r) => Boolean(r.recharged) || Number(r.rechargeAmount || 0) > 0).length;
  const totalRechargeAmount = weekRecharges.reduce((s, r) => s + Number(r.rechargeAmount || 0), 0);

  const totalLaunchReviews = weekLaunchReviews.length;
  const totalLaunchSamplesGiven = weekLaunchReviews.reduce(
    (s, r) => s + Math.max(1, Number(r.samplesGiven || 1)),
    0
  );
  const avgLaunchTasteRating =
    totalLaunchReviews > 0
      ? Number(
          (
            weekLaunchReviews.reduce((s, r) => s + Math.max(1, Math.min(5, Number(r.tasteRating || 4))), 0) /
            totalLaunchReviews
          ).toFixed(1)
        )
      : 0;
  const launchWillBuyPct =
    totalLaunchReviews > 0
      ? Math.round(
          (weekLaunchReviews.filter((r) => r.purchaseIntent === 'Will Buy').length / totalLaunchReviews) * 100
        )
      : 0;

  const totalWeekExpenses = allEvents.reduce((s, e) => s + Number(e.eventExpenses || 0), 0);
  const sampleUnitCostInr = Math.max(0, Number(budgetConfig?.sampleUnitCostInr ?? 25));
  const totalSamplesCostInr = Math.round(totalSamplesDistributed * sampleUnitCostInr);
  const totalAllInWeekSpend = Math.round((totalWeekExpenses + totalTravelAllowanceInr + totalSamplesCostInr) * 100) / 100;
  const allocatedMonthlyBudgetInr = Math.max(0, Number(budgetConfig?.allocatedBudgetInr ?? 250000));
  const allocatedWeeklyBudgetInr = Math.round(allocatedMonthlyBudgetInr * 0.25);
  const remainingWeeklyBudgetInr = Math.round((allocatedWeeklyBudgetInr - totalAllInWeekSpend) * 100) / 100;
  const allocatedScheduledEventBudget = allEvents.reduce((s, e) => s + Number(e.eventBudget || 0), 0);
  const remainingScheduledEventBudget = allocatedScheduledEventBudget - totalWeekExpenses;
  const weekCombinedValue = totalSalesGenerated + totalRechargeAmount;
  const weekRoi = totalWeekExpenses > 0 ? Number((((weekCombinedValue - totalWeekExpenses) / totalWeekExpenses) * 100).toFixed(1)) : null;

  const todaySalesRev = weekSales
    .filter((s) => String(s.salesDate || '').slice(0, 10) === todayIso)
    .reduce((s, r) => s + Number(r.totalRevenue || 0), 0);
  const todayRechargeAmt = weekRecharges
    .filter((r) => String(r.rechargeDate || '').slice(0, 10) === todayIso)
    .reduce((s, r) => s + Number(r.rechargeAmount || 0), 0);
  const todayCoupons = weekCoupons
    .filter((c) => String(c.issuedDate || '').slice(0, 10) === todayIso)
    .reduce((s, c) => s + Number(c.couponsCount || 0), 0);
  const todayInstalls = weekRecharges.filter(
    (r) => String(r.rechargeDate || '').slice(0, 10) === todayIso && Boolean(r.appInstalled)
  ).length;
  const todayEventsActive = allEvents.filter((e) => {
    const s = String(e.eventDate || '').slice(0, 10);
    const end = String(e.endDate || e.eventDate || '').slice(0, 10);
    return s && todayIso >= s && todayIso <= (end || s);
  });
  const todayEventsCost = todayEventsActive.reduce((sum, e) => {
    const daysCount = Math.max(1, Array.isArray(e.weekendDays) && e.weekendDays.length ? e.weekendDays.length : 1);
    return sum + Number(e.eventExpenses || 0) / daysCount;
  }, 0);
  const todayTotalValue = todaySalesRev + todayRechargeAmt;
  const todayRoi = todayEventsCost > 0 ? Number((((todayTotalValue - todayEventsCost) / todayEventsCost) * 100).toFixed(1)) : null;

  const categoryMap = new Map<string, { category: string; events: number; footfall: number; samples: number; revenue: number }>();
  const eventCategoryById = new Map<string, string>();
  const eventLocationById = new Map<string, string>();

  for (const e of allEvents) {
    eventCategoryById.set(e.id, e.category);
    eventLocationById.set(e.id, e.location);
    const cur = categoryMap.get(e.category) || { category: e.category, events: 0, footfall: 0, samples: 0, revenue: 0 };
    cur.events += 1;
    cur.footfall += Number(e.actualFootfall || 0);
    cur.samples += Number(e.samplesDistributed || 0);
    categoryMap.set(e.category, cur);
  }

  for (const s of weekSales) {
    const cat = eventCategoryById.get(s.eventId) || allEventById.get(s.eventId)?.category || 'Other';
    const cur = categoryMap.get(cat);
    if (cur) cur.revenue += Number(s.totalRevenue || 0);
  }
  for (const r of weekRecharges) {
    const cat = eventCategoryById.get(r.eventId) || allEventById.get(r.eventId)?.category || 'Other';
    const cur = categoryMap.get(cat);
    if (cur) cur.revenue += Number(r.rechargeAmount || 0);
  }

  const dailyMap = new Map<string, { month: string; events: number; footfall: number; revenue: number; samples: number }>();
  for (const e of allEvents) {
    const dKey = String(e.eventDate || '').slice(5, 10) || 'Day';
    const cur = dailyMap.get(dKey) || { month: dKey, events: 0, footfall: 0, revenue: 0, samples: 0 };
    cur.events += 1;
    cur.footfall += Number(e.actualFootfall || 0);
    cur.samples += Number(e.samplesDistributed || 0);
    dailyMap.set(dKey, cur);
  }
  for (const s of weekSales) {
    const dKey = resolveRecordDate(s.salesDate, s.eventId, s.createdAt).slice(5, 10) || 'Day';
    const cur = dailyMap.get(dKey) || { month: dKey, events: 0, footfall: 0, revenue: 0, samples: 0 };
    cur.revenue += Number(s.totalRevenue || 0);
    dailyMap.set(dKey, cur);
  }
  for (const r of weekRecharges) {
    const dKey = resolveRecordDate(r.rechargeDate, r.eventId, r.createdAt).slice(5, 10) || 'Day';
    const cur = dailyMap.get(dKey) || { month: dKey, events: 0, footfall: 0, revenue: 0, samples: 0 };
    cur.revenue += Number(r.rechargeAmount || 0);
    dailyMap.set(dKey, cur);
  }

  const productSalesMap = new Map<string, { product: string; revenue: number; units: number }>();
  for (const s of weekSales) {
    if (s.recordType === 'sampling') continue;
    const cur = productSalesMap.get(s.productName) || { product: s.productName, revenue: 0, units: 0 };
    cur.revenue += Number(s.totalRevenue || 0);
    cur.units += Number(s.unitsSold || 0);
    productSalesMap.set(s.productName, cur);
  }

  const issueMap = new Map<string, number>();
  const COMPLAINT_CATEGORIES = new Set([
    'Product Quality',
    'Packaging',
    'Availability',
    'Distribution',
    'Delivery',
    'Customer Service',
    'Pricing',
  ]);
  const isComplaintFeedback = (f: any): boolean => {
    if (!f) return false;
    if (f.sentiment === 'Negative' || f.severity === 'High' || f.severity === 'Critical') return true;
    if (f.sentiment !== 'Positive' && COMPLAINT_CATEGORIES.has(String(f.category || ''))) return true;
    return false;
  };

  type ComplaintProdAgg = {
    product: string;
    total: number;
    negativeCount: number;
    highSeverityCount: number;
    openCount: number;
    categories: Map<string, number>;
    samples: any[];
  };
  const complaintByProductMap = new Map<string, ComplaintProdAgg>();
  const complaintByCategoryMap = new Map<string, number>();
  const recentComplaintsList: any[] = [];

  for (const f of weekFeedback) {
    if (f.sentiment === 'Negative' || f.severity !== 'Low') {
      issueMap.set(f.category, (issueMap.get(f.category) || 0) + 1);
    }
    if (isComplaintFeedback(f)) {
      const prodName = String(f.product || 'General Dairy SKU').trim();
      const catName = String(f.category || 'Other').trim();
      complaintByCategoryMap.set(catName, (complaintByCategoryMap.get(catName) || 0) + 1);

      const cur = complaintByProductMap.get(prodName) || {
        product: prodName,
        total: 0,
        negativeCount: 0,
        highSeverityCount: 0,
        openCount: 0,
        categories: new Map<string, number>(),
        samples: [],
      };
      cur.total += 1;
      if (f.sentiment === 'Negative') cur.negativeCount += 1;
      if (f.severity === 'High' || f.severity === 'Critical') cur.highSeverityCount += 1;
      if ((f.resolutionStatus || 'Open') !== 'Closed' && (f.resolutionStatus || 'Open') !== 'Resolved') {
        cur.openCount += 1;
      }
      cur.categories.set(catName, (cur.categories.get(catName) || 0) + 1);

      const evObj = allEventById.get(f.eventId);
      const mappedItem = {
        id: f.id,
        feedbackCode: f.feedbackCode,
        eventId: f.eventId,
        eventName: evObj?.name || 'Event',
        eventCode: evObj?.eventCode || '',
        product: prodName,
        category: catName,
        sentiment: f.sentiment,
        severity: f.severity,
        resolutionStatus: f.resolutionStatus || 'Open',
        feedbackText: f.feedbackText,
        customerName: f.customerName || null,
        contactConsent: Boolean(f.contactConsent),
        createdBy: f.createdBy || null,
        feedbackDate: resolveRecordDate(f.feedbackDate, f.eventId, f.createdAt),
        actorName: f.assignedMemberName || (f.createdBy ? memberNameByUid.get(f.createdBy) : null) || 'Field Team',
      };
      if (cur.samples.length < 6) cur.samples.push(mappedItem);
      complaintByProductMap.set(prodName, cur);
      recentComplaintsList.push(mappedItem);
    }
  }

  const locationMap = new Map<string, { location: string; events: number; footfall: number; revenue: number; issues: number }>();
  for (const e of allEvents) {
    const cur = locationMap.get(e.location) || { location: e.location, events: 0, footfall: 0, revenue: 0, issues: 0 };
    cur.events += 1;
    cur.footfall += Number(e.actualFootfall || 0);
    locationMap.set(e.location, cur);
  }
  for (const s of weekSales) {
    const loc = eventLocationById.get(s.eventId) || s.salesLocation;
    const cur = locationMap.get(loc);
    if (cur) cur.revenue += Number(s.totalRevenue || 0);
  }
  for (const r of weekRecharges) {
    const loc = eventLocationById.get(r.eventId);
    const cur = loc ? locationMap.get(loc) : undefined;
    if (cur) cur.revenue += Number(r.rechargeAmount || 0);
  }
  for (const f of weekFeedback) {
    if (f.sentiment === 'Negative') {
      const cur = locationMap.get(f.location);
      if (cur) cur.issues += 1;
    }
  }

  const teamExecMap = new Map<string, { leader: string; events: number; footfall: number; samples: number; completed: number }>();
  for (const e of allEvents) {
    const poc = e.pocName || e.teamLeaderName;
    const cur = teamExecMap.get(poc) || {
      leader: poc,
      events: 0,
      footfall: 0,
      samples: 0,
      completed: 0,
    };
    cur.events += 1;
    cur.footfall += Number(e.actualFootfall || 0);
    cur.samples += Number(e.samplesDistributed || 0);
    if (e.status === 'COMPLETED') cur.completed += 1;
    teamExecMap.set(poc, cur);
  }

  const liveActivityFeed = [
    ...weekFeedback.map((f) => ({
      id: `fb-${f.id}`,
      type: 'Feedback' as const,
      eventId: f.eventId,
      eventName: allEventById.get(f.eventId)?.name || 'Event',
      actorName: f.assignedMemberName || memberNameByUid.get(f.createdBy) || 'Field Team',
      summary: `${f.product} · ${f.sentiment} (${f.category}): "${String(f.feedbackText || '').slice(0, 80)}"`,
      timestamp: toIso(f.createdAt),
    })),
    ...weekSales.map((s) => ({
      id: `sale-${s.id}`,
      type: 'Sale' as const,
      eventId: s.eventId,
      eventName: allEventById.get(s.eventId)?.name || 'Event',
      actorName: memberNameByUid.get(s.createdBy) || 'Field Team',
      summary: `${s.productName} · ${s.unitsSold} units · INR ${Number(s.totalRevenue || 0).toLocaleString('en-IN')}`,
      timestamp: toIso(s.createdAt),
    })),
    ...weekRecharges.map((r) => ({
      id: `rch-${r.id}`,
      type: 'App Recharge' as const,
      eventId: r.eventId,
      eventName: allEventById.get(r.eventId)?.name || 'Event',
      actorName: r.recordedByName || memberNameByUid.get(r.createdBy) || 'Field Team',
      summary: `${r.customerName || 'Customer'} · ${r.appInstalled ? 'App Installed' : 'Existing'} · INR ${Number(r.rechargeAmount || 0).toLocaleString('en-IN')}`,
      timestamp: toIso(r.createdAt),
    })),
    ...weekCoupons.map((c) => ({
      id: `cpn-${c.id}`,
      type: 'Farm Coupon' as const,
      eventId: c.eventId,
      eventName: allEventById.get(c.eventId)?.name || 'Event',
      actorName: c.recordedByName || memberNameByUid.get(c.createdBy) || 'Field Team',
      summary: `${c.couponsCount} coupon(s) · ${c.customerName || 'Family'} (${c.mobileMasked}) · Visit ${c.preferredVisitDate}`,
      timestamp: toIso(c.createdAt),
    })),
    ...weekLeads.map((l) => ({
      id: `lead-${l.id}`,
      type: 'Lead' as const,
      eventId: l.eventId,
      eventName: allEventById.get(l.eventId)?.name || 'Event',
      actorName: l.recordedByName || memberNameByUid.get(l.recordedBy || l.createdBy) || 'Field Team',
      summary: `${l.leadName || 'Walk-in Lead'} · ${l.leadType || 'Lead'}${l.mobileMasked ? ` · ${l.mobileMasked}` : ''}`,
      timestamp: toIso(l.createdAt),
    })),
    ...weekMedia.map((m) => ({
      id: `med-${m.id}`,
      type: 'Photo' as const,
      eventId: m.eventId,
      eventName: allEventById.get(m.eventId)?.name || 'Event',
      actorName: m.uploadedByName || memberNameByUid.get(m.createdBy) || 'Field Team',
      summary: `${m.category}${m.eventDay ? ` (${m.eventDay})` : ''} · ${m.fileName}`,
      timestamp: toIso(m.uploadedAt),
    })),
    ...completedWeekTrips.map((t) => ({
      id: `trv-${t.id}`,
      type: 'Travel Allowance' as const,
      eventId: t.eventId,
      eventName: t.eventName || allEventById.get(t.eventId)?.name || 'Event',
      actorName: t.userName || memberNameByUid.get(t.userId) || 'Field Team',
      summary: `${Number(t.trackedDistanceKm || 0).toFixed(2)} km @ INR ${TRAVEL_RATE_PER_KM}/km · INR ${Number(t.allowanceAmountInr || 0).toFixed(2)}`,
      timestamp: t.endedAtIso || t.startedAtIso,
    })),
    ...weekLaunchReviews.map((r) => ({
      id: `npr-${r.id}`,
      type: 'Launch Tasting' as const,
      eventId: r.eventId,
      eventName: allEventById.get(r.eventId)?.name || 'Event',
      actorName: r.recordedByName || memberNameByUid.get(r.recordedBy || r.createdBy) || 'Field Team',
      summary: `${r.productName} · ${r.samplesGiven || 1} sample(s) · ${r.tasteRating}/5★ (${r.purchaseIntent})`,
      timestamp: toIso(r.createdAt),
    })),
  ]
    .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
    .slice(0, 15);

  const eventScorecards = allEvents.map((e) => {
    const evSales = weekSales.filter((s) => s.eventId === e.id);
    const evRecharges = weekRecharges.filter((r) => r.eventId === e.id);
    const evCoupons = weekCoupons.filter((c) => c.eventId === e.id);
    const evFb = weekFeedback.filter((f) => f.eventId === e.id);
    const evLeads = weekLeads.filter((l) => l.eventId === e.id);
    const evTrials = weekTrials.filter((t) => t.eventId === e.id);
    const evMedia = weekMedia.filter((m) => m.eventId === e.id);

    const salesRev = evSales.reduce((s, r) => s + Number(r.totalRevenue || 0), 0);
    const appRev = evRecharges.reduce((s, r) => s + Number(r.rechargeAmount || 0), 0);
    const combinedRev = salesRev + appRev;
    const unitsSold = evSales
      .filter((s) => s.recordType !== 'sampling')
      .reduce((s, r) => s + Number(r.unitsSold || 0), 0);
    const trialsCount = evTrials.reduce((s, t) => s + Number(t.trialsCount || 0), 0);
    const trialsConverted = evTrials.reduce((s, t) => s + Number(t.convertedCount || 0), 0);
    const expenses = Number(e.eventExpenses || 0);
    const complaintsCount = evFb.filter((f) => isComplaintFeedback(f)).length;
    const mistakesFlaggedCount = evMedia.reduce(
      (sum, m) => sum + (Array.isArray(m?.aiAnalysis?.arrangementMistakes) ? m.aiAnalysis.arrangementMistakes.length : 0),
      0
    );
    const conversionBase = trialsCount > 0 ? trialsCount : Number(e.samplesDistributed || 0);
    const conversionsNum = trialsCount > 0 ? trialsConverted : evSales.reduce((s, r) => s + Number(r.purchasersCount || 0), 0);

    return {
      id: e.id,
      eventCode: e.eventCode,
      fmNumber: e.fmNumber || e.smNumber || null,
      name: e.name,
      category: e.category,
      location: e.location,
      eventDate: e.eventDate,
      status: e.status,
      footfall: Number(e.actualFootfall || 0),
      samples: Number(e.samplesDistributed || 0),
      salesRevenue: salesRev,
      appRevenue: appRev,
      revenue: combinedRev,
      unitsSold,
      ordersCount: evSales.filter((s) => s.recordType !== 'sampling').length,
      couponsCount: evCoupons.reduce((s, c) => s + Number(c.couponsCount || 0), 0),
      appInstalls: evRecharges.filter((r) => Boolean(r.appInstalled)).length,
      feedbackCount: evFb.length,
      leadsCount: evLeads.length,
      positiveFeedback: evFb.filter((f) => f.sentiment === 'Positive').length,
      complaintsCount,
      trialsCount,
      trialsConverted,
      conversionRatePct: conversionBase > 0 ? Number(((conversionsNum / conversionBase) * 100).toFixed(1)) : 0,
      budget: Number(e.eventBudget || 0),
      communityFeeInr: Number(e.communityFeeInr || 0),
      porterCostInr: Number(e.porterCostInr || 0),
      miscExpenseInr: Number(e.miscExpenseInr || 0),
      budgetVariance: Number(e.eventBudget || 0) - expenses,
      expenses,
      roiPct: expenses > 0 ? Number((((combinedRev - expenses) / expenses) * 100).toFixed(1)) : null,
      photosCount: evMedia.length,
      mistakesFlaggedCount,
    };
  });

  const weeklyFunnel = {
    footfall: totalConsumersReached,
    samples: totalSamplesDistributed,
    trials: weekTrials.reduce((s, t) => s + Number(t.trialsCount || 0), 0),
    trialsConverted: weekTrials.reduce((s, t) => s + Number(t.convertedCount || 0), 0),
    buyersCount: weekSales
      .filter((s) => s.recordType !== 'sampling')
      .reduce((s, r) => s + Number(r.purchasersCount || 0), 0),
    appInstalls: totalAppInstalls,
    couponsGiven: totalCouponsGiven,
    feedbackCount: totalFeedback,
    complaintsCount: recentComplaintsList.length,
  };

  const productComplaints = {
    totalComplaints: recentComplaintsList.length,
    openComplaints: recentComplaintsList.filter(
      (c) => (c.resolutionStatus || 'Open') !== 'Closed' && (c.resolutionStatus || 'Open') !== 'Resolved'
    ).length,
    byProduct: Array.from(complaintByProductMap.values())
      .map((item) => {
        const categories = Array.from(item.categories.entries())
          .map(([category, count]) => ({ category, count }))
          .sort((a, b) => b.count - a.count);
        return {
          product: item.product,
          total: item.total,
          negativeCount: item.negativeCount,
          highSeverityCount: item.highSeverityCount,
          openCount: item.openCount,
          topCategory: categories[0]?.category || 'Other',
          categories,
          samples: item.samples,
        };
      })
      .sort((a, b) => b.total - a.total || b.highSeverityCount - a.highSeverityCount),
    byCategory: Array.from(complaintByCategoryMap.entries())
      .map(([category, count]) => ({ category, count }))
      .sort((a, b) => b.count - a.count),
    recentComplaints: recentComplaintsList
      .sort((a, b) => b.feedbackDate.localeCompare(a.feedbackDate))
      .slice(0, 40),
  };

  return {
    activeWeek,
    currentWeek,
    pastWeeksCount: pastWeeks.length,
    todayIso,
    kpis: {
      totalEvents,
      totalConsumersReached,
      totalSamplesDistributed,
      totalFeedback,
      positiveFeedback,
      negativeFeedback,
      neutralFeedback,
      totalSalesGenerated,
      totalLeadsGenerated,
      consumerIssuesCount,
      reportsGenerated: weekReports.length,
      competitorMentions: weekCompetitors.length,
      totalTrials: weekTrials.reduce((s, t) => s + Number(t.trialsCount || 0), 0),
      totalCouponsGiven,
      totalCouponRecipients,
      totalAppInstalls,
      totalRechargesCount,
      totalRechargeAmount,
      totalWeekExpenses,
      sampleUnitCostInr,
      totalSamplesCostInr,
      totalAllInWeekSpend,
      allocatedMonthlyBudgetInr,
      allocatedWeeklyBudgetInr,
      remainingWeeklyBudgetInr,
      allocatedScheduledEventBudget,
      remainingScheduledEventBudget,
      weekRoi,
      totalTravelKm,
      totalTravelAllowanceInr,
      completedTravelTrips: completedWeekTrips.length,
      totalLaunchReviews,
      totalLaunchSamplesGiven,
      avgLaunchTasteRating,
      launchWillBuyPct,
    },
    todayMetrics: {
      todayIso,
      todaySalesRevenue: todaySalesRev,
      todayRechargeAmount: todayRechargeAmt,
      todayExpenses: Math.round(todayEventsCost),
      todayRoi,
      todayCouponsGiven: todayCoupons,
      todayAppInstalls: todayInstalls,
      activeEventsToday: todayEventsActive.length,
    },
    eventsByCategory: Array.from(categoryMap.values()),
    monthlyPerformance: Array.from(dailyMap.values()).sort((a, b) => a.month.localeCompare(b.month)),
    formatComparison: Array.from(categoryMap.values()).filter((c) =>
      ['Community Activation', 'Gym Activation', 'Retail Store Activation'].includes(c.category)
    ),
    productSales: Array.from(productSalesMap.values()).sort((a, b) => b.revenue - a.revenue),
    sentimentDistribution: [
      { name: 'Positive', value: positiveFeedback },
      { name: 'Neutral', value: neutralFeedback },
      { name: 'Negative', value: negativeFeedback },
    ],
    topIssues: Array.from(issueMap.entries())
      .map(([category, count]) => ({ category, count }))
      .sort((a, b) => b.count - a.count),
    productComplaints,
    eventScorecards,
    weeklyFunnel,
    locationPerformance: Array.from(locationMap.values()).sort((a, b) => b.revenue - a.revenue),
    teamExecution: Array.from(teamExecMap.values()).sort((a, b) => b.events - a.events),
    recentEvents: allEvents.slice(0, 6),
    weekEvents: allEvents,
    weekSalesList: weekSales
      .map((s) => {
        const actorUid = s.createdBy || null;
        const actorName = (actorUid ? memberNameByUid.get(actorUid) : null) || 'Field Team';
        return {
          id: s.id,
          eventId: s.eventId,
          eventName: allEventById.get(s.eventId)?.name || '',
          eventCode: allEventById.get(s.eventId)?.eventCode || '',
          productName: s.productName,
          productCategory: s.productCategory,
          recordType: s.recordType,
          unitsSold: Number(s.unitsSold || 0),
          unitPrice: Number(s.unitPrice || 0),
          totalRevenue: Number(s.totalRevenue || 0),
          purchasersCount: Number(s.purchasersCount || 0),
          salesDate: resolveRecordDate(s.salesDate, s.eventId, s.createdAt),
          salesLocation: s.salesLocation || allEventById.get(s.eventId)?.location || '',
          createdBy: actorUid,
          actorUid,
          actorName,
        };
      })
      .sort((a, b) => b.salesDate.localeCompare(a.salesDate)),
    weekFeedbackList: weekFeedback
      .map((f) => ({
        id: f.id,
        feedbackCode: f.feedbackCode,
        eventId: f.eventId,
        eventName: allEventById.get(f.eventId)?.name || '',
        eventCode: allEventById.get(f.eventId)?.eventCode || '',
        customerName: f.customerName || null,
        contactConsent: Boolean(f.contactConsent),
        followUpRequired: Boolean(f.followUpRequired),
        product: f.product,
        category: f.category,
        sentiment: f.sentiment,
        severity: f.severity,
        feedbackText: f.feedbackText,
        location: f.location || allEventById.get(f.eventId)?.location || '',
        feedbackDate: resolveRecordDate(f.feedbackDate, f.eventId, f.createdAt),
        resolutionStatus: f.resolutionStatus || 'Open',
        resolutionNotes: f.resolutionNotes || null,
        createdBy: f.createdBy || null,
        actorUid: f.createdBy || null,
        actorName: f.assignedMemberName || (f.createdBy ? memberNameByUid.get(f.createdBy) : null) || 'Field Team',
      }))
      .sort((a, b) => b.feedbackDate.localeCompare(a.feedbackDate)),
    weekCouponsList: weekCoupons
      .map((c) => {
        const actorUid = c.recordedBy || c.createdBy || null;
        const resolvedName = c.recordedByName || (actorUid ? memberNameByUid.get(actorUid) : null) || 'Field Team';
        return {
          id: c.id,
          eventId: c.eventId,
          eventName: allEventById.get(c.eventId)?.name || '',
          eventCode: allEventById.get(c.eventId)?.eventCode || '',
          customerName: c.customerName || null,
          mobileMasked: c.mobileMasked || '••••',
          couponsCount: Number(c.couponsCount || 0),
          preferredVisitDate: c.preferredVisitDate || '',
          issuedDate: resolveRecordDate(c.issuedDate, c.eventId, c.createdAt),
          notes: c.notes || null,
          createdBy: c.createdBy || actorUid,
          recordedBy: c.recordedBy || actorUid,
          actorUid,
          actorName: resolvedName,
          recordedByName: resolvedName,
          createdAt: toIso(c.createdAt),
        };
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    weekRechargesList: weekRecharges
      .map((r) => {
        const actorUid = r.recordedBy || r.createdBy || null;
        const resolvedName = r.recordedByName || (actorUid ? memberNameByUid.get(actorUid) : null) || 'Field Team';
        return {
          id: r.id,
          eventId: r.eventId,
          eventName: allEventById.get(r.eventId)?.name || '',
          eventCode: allEventById.get(r.eventId)?.eventCode || '',
          customerName: r.customerName || null,
          mobileMasked: r.mobileMasked || null,
          contactConsent: Boolean(r.contactConsent),
          appInstalled: Boolean(r.appInstalled),
          recharged: Boolean(r.recharged),
          rechargeAmount: Number(r.rechargeAmount || 0),
          planType: r.planType || null,
          rechargeDate: resolveRecordDate(r.rechargeDate, r.eventId, r.createdAt),
          createdBy: r.createdBy || actorUid,
          recordedBy: r.recordedBy || actorUid,
          actorUid,
          actorName: resolvedName,
          recordedByName: resolvedName,
          createdAt: toIso(r.createdAt),
        };
      })
      .sort((a, b) => b.rechargeDate.localeCompare(a.rechargeDate)),
    weekLeadsList: weekLeads
      .map((l) => ({
        id: l.id,
        eventId: l.eventId,
        eventName: allEventById.get(l.eventId)?.name || '',
        eventCode: allEventById.get(l.eventId)?.eventCode || '',
        leadName: l.leadName || 'Walk-in Lead',
        leadType: l.leadType || 'Stall Walk-In Lead',
        mobileMasked: l.mobileMasked || null,
        contactConsent: Boolean(l.contactConsent),
        interestedProducts: l.interestedProducts || '',
        notes: l.notes || null,
        location: l.location || allEventById.get(l.eventId)?.location || '',
        status: l.status || 'New',
        leadDate: resolveRecordDate(l.leadDate, l.eventId, l.createdAt),
        recordedBy: l.recordedBy || l.createdBy || null,
        actorName:
          l.recordedByName ||
          (l.recordedBy ? memberNameByUid.get(l.recordedBy) : null) ||
          (l.createdBy ? memberNameByUid.get(l.createdBy) : null) ||
          'Field Team',
        createdAt: toIso(l.createdAt),
      }))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    weekTrialsList: weekTrials
      .map((t) => ({
        id: t.id,
        eventId: t.eventId,
        eventName: allEventById.get(t.eventId)?.name || '',
        productName: t.productName,
        trialsCount: Number(t.trialsCount || 0),
        convertedCount: Number(t.convertedCount || 0),
        trialDate: resolveRecordDate(t.trialDate, t.eventId, t.createdAt),
      }))
      .sort((a, b) => b.trialDate.localeCompare(a.trialDate)),
    weekLaunchReviewsList: weekLaunchReviews
      .map((r) => {
        const actorUid = r.recordedBy || r.createdBy || null;
        const resolvedName = r.recordedByName || (actorUid ? memberNameByUid.get(actorUid) : null) || 'Field Team';
        return {
          id: r.id,
          reviewCode: r.reviewCode || 'NPR',
          eventId: r.eventId,
          eventName: allEventById.get(r.eventId)?.name || '',
          eventCode: allEventById.get(r.eventId)?.eventCode || '',
          weekKey: r.weekKey || activeWeek.weekKey,
          productName: r.productName || 'New Launch Product',
          productCategory: r.productCategory || 'Upcoming Launch',
          batchCode: r.batchCode || null,
          samplesGiven: Math.max(1, Number(r.samplesGiven || 1)),
          tasteRating: Math.max(1, Math.min(5, Number(r.tasteRating || 4))),
          aromaTextureRating: r.aromaTextureRating ? Number(r.aromaTextureRating) : null,
          packagingRating: r.packagingRating ? Number(r.packagingRating) : null,
          purchaseIntent: (r.purchaseIntent || 'Maybe') as LaunchPurchaseIntent,
          priceFeedback: (r.priceFeedback || null) as LaunchPriceFeedback | null,
          expectedPriceInr: r.expectedPriceInr !== undefined && r.expectedPriceInr !== null ? Number(r.expectedPriceInr) : null,
          sentiment: (r.sentiment || 'Positive') as 'Positive' | 'Neutral' | 'Negative',
          customerName: r.customerName || null,
          mobileMasked: r.mobileMasked || null,
          contactConsent: Boolean(r.contactConsent),
          reviewText: r.reviewText || '',
          location: r.location || allEventById.get(r.eventId)?.location || '',
          reviewDate: resolveRecordDate(r.reviewDate, r.eventId, r.createdAt),
          recordedBy: actorUid || '',
          recordedByName: resolvedName,
          recordedByRole: (r.recordedByRole === 'Full-Timer' ? 'Full-Timer' : 'Intern') as MemberTier,
          isDemo: Boolean(r.isDemo),
          createdAt: toIso(r.createdAt),
        } as LaunchProductReviewItem;
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    launchCatalog: launchCatalogConfig,
    scheduledEvents: allEventsAllTime.filter((e) => e.status !== 'CANCELLED'),
    travelTrips: weekTravelTrips,
    allTravelTrips: normalizedTravelTrips,
    recentCoupons: weekCoupons
      .map((c) => ({ ...c, eventName: allEventById.get(c.eventId)?.name || '', createdAt: toIso(c.createdAt) }))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 10),
    recentRecharges: weekRecharges
      .map((r) => ({ ...r, eventName: allEventById.get(r.eventId)?.name || '', createdAt: toIso(r.createdAt) }))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 10),
    recentMedia: weekMedia
      .map((m) => ({ ...m, eventName: allEventById.get(m.eventId)?.name || '', uploadedAt: toIso(m.uploadedAt) }))
      .sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt))
      .slice(0, 8),
    liveActivityFeed,
    leaderboardSource: {
      memberDirectory,
      weekEventIds: Array.from(weekEventIds),
      allEvents: allEventsAllTime,
      weekEvents: allEvents,
      sales: liveSales.map((s) => ({
        id: s.id,
        eventId: s.eventId,
        productName: s.productName || '',
        customerName: s.customerName || null,
        totalRevenue: Number(s.totalRevenue || 0),
        unitsSold: Number(s.unitsSold || 0),
        purchasersCount: Number(s.purchasersCount || 0),
        recordType: s.recordType,
        isDemo: Boolean(s.isDemo),
        actorUid: s.createdBy || null,
        actorName: (s.createdBy ? memberNameByUid.get(s.createdBy) : null) || null,
        hasExplicitActorName: false,
        date: resolveRecordDate(s.salesDate, s.eventId, s.createdAt),
        inActiveWeek: isDateInWeek(resolveRecordDate(s.salesDate, s.eventId, s.createdAt), activeWeek),
      })),
      feedback: liveFeedback.map((f) => ({
        id: f.id,
        eventId: f.eventId,
        feedbackCode: f.feedbackCode || '',
        customerName: f.customerName || null,
        product: f.product || '',
        category: f.category || '',
        feedbackText: f.feedbackText || '',
        sentiment: f.sentiment,
        isDemo: Boolean(f.isDemo),
        actorUid: f.createdBy || null,
        actorName: f.assignedMemberName || (f.createdBy ? memberNameByUid.get(f.createdBy) : null) || null,
        hasExplicitActorName: Boolean(f.assignedMemberName),
        date: resolveRecordDate(f.feedbackDate, f.eventId, f.createdAt),
        inActiveWeek: isDateInWeek(resolveRecordDate(f.feedbackDate, f.eventId, f.createdAt), activeWeek),
      })),
      coupons: liveCoupons.map((c) => ({
        id: c.id,
        eventId: c.eventId,
        couponsCount: Number(c.couponsCount || 0),
        isDemo: Boolean(c.isDemo),
        actorUid: c.recordedBy || c.createdBy || null,
        actorName: c.recordedByName || (c.recordedBy ? memberNameByUid.get(c.recordedBy) : null) || null,
        hasExplicitActorName: Boolean(c.recordedByName),
        inActiveWeek:
          c.weekKey === activeWeek.weekKey ||
          isDateInWeek(resolveRecordDate(c.issuedDate, c.eventId, c.createdAt), activeWeek),
      })),
      recharges: liveRecharges.map((r) => ({
        id: r.id,
        eventId: r.eventId,
        customerName: r.customerName || null,
        mobileMasked: r.mobileMasked || null,
        planType: r.planType || null,
        appInstalled: Boolean(r.appInstalled),
        recharged: Boolean(r.recharged || Number(r.rechargeAmount || 0) > 0),
        rechargeAmount: Number(r.rechargeAmount || 0),
        isDemo: Boolean(r.isDemo),
        actorUid: r.recordedBy || r.createdBy || null,
        actorName: r.recordedByName || (r.recordedBy ? memberNameByUid.get(r.recordedBy) : null) || null,
        hasExplicitActorName: Boolean(r.recordedByName),
        date: resolveRecordDate(r.rechargeDate, r.eventId, r.createdAt),
        inActiveWeek:
          r.weekKey === activeWeek.weekKey ||
          isDateInWeek(resolveRecordDate(r.rechargeDate, r.eventId, r.createdAt), activeWeek),
      })),
      leads: liveLeads.map((l) => {
        const lDate = resolveRecordDate(l.leadDate, l.eventId, l.createdAt);
        return {
          id: l.id,
          eventId: l.eventId,
          leadName: l.leadName || 'Walk-in Lead',
          leadType: l.leadType || 'Stall Walk-In Lead',
          mobileMasked: l.mobileMasked || null,
          interestedProducts: l.interestedProducts || '',
          status: l.status || 'New',
          isDemo: Boolean(l.isDemo),
          actorUid: l.recordedBy || l.createdBy || null,
          actorName:
            l.recordedByName ||
            (l.recordedBy ? memberNameByUid.get(l.recordedBy) : null) ||
            (l.createdBy ? memberNameByUid.get(l.createdBy) : null) ||
            null,
          hasExplicitActorName: Boolean(l.recordedByName),
          date: lDate,
          inActiveWeek: (l.eventId && weekEventIds.has(l.eventId)) || isDateInWeek(lDate, activeWeek),
        };
      }),
      media: liveMedia.map((m) => ({
        id: m.id,
        eventId: m.eventId,
        isDemo: Boolean(m.isDemo),
        actorUid: m.uploadedBy || m.createdBy || null,
        actorName: m.uploadedByName || (m.uploadedBy ? memberNameByUid.get(m.uploadedBy) : null) || null,
        hasExplicitActorName: Boolean(m.uploadedByName),
          inActiveWeek:
            (m.eventId && weekEventIds.has(m.eventId)) ||
            isDateInWeek(toIso(m.uploadedAt).slice(0, 10), activeWeek),
        })),
      },
      teamTargets,
    };
}

function buildDirectoryProfilesFromDocs(docs: any[]): DashboardMemberProfile[] {
  return docs
    .map((d: any) => {
      const data = d.data() || {};
      const roleName = (data.roleName as UserRole) || 'Team Member';
      const memberTier: MemberTier =
        (data.memberTier as MemberTier) ||
        (roleName === 'Leadership Team' || roleName === 'Team Leader' ? 'Full-Timer' : 'Intern');
      return {
        uid: String(data.uid || d.id),
        name: String(data.name || '').trim(),
        roleName,
        memberTier,
        region: String(data.region || 'Hyderabad'),
      };
    })
    .filter((m) => Boolean(m.name));
}

export async function listEventParticipationSnapshotFs(eventIds: string[]) {
  const uniqueIds = Array.from(new Set(eventIds.filter(Boolean))).slice(0, 40);
  if (uniqueIds.length === 0) {
    return {
      attendance: [] as EventAttendanceItem[],
      teamMembers: [] as { eventId: string; memberName: string; roleInEvent: string }[],
    };
  }
  const results = await Promise.all(
    uniqueIds.map(async (evId) => {
      const [attSnap, tmSnap] = await Promise.all([
        getDocs(collection(db, 'events', evId, 'attendance')).catch(() => ({ docs: [] as any[] })),
        getDocs(collection(db, 'events', evId, 'team_members')).catch(() => ({ docs: [] as any[] })),
      ]);
      return { evId, attSnap, tmSnap };
    })
  );

  const attendance: EventAttendanceItem[] = [];
  const teamMembers: { eventId: string; memberName: string; roleInEvent: string }[] = [];
  for (const { evId, attSnap, tmSnap } of results) {
    for (const d of attSnap.docs) {
      attendance.push({ id: d.id, ...(d.data() as any) } as EventAttendanceItem);
    }
    for (const d of tmSnap.docs) {
      const data = d.data() as any;
      if (data.memberName) {
        teamMembers.push({
          eventId: evId,
          memberName: String(data.memberName).trim(),
          roleInEvent: String(data.roleInEvent || 'Field Member'),
        });
      }
    }
  }
  return { attendance, teamMembers };
}

export async function getDashboardData(targetWeekKey?: string) {
  const [
    allEventsRaw,
    allFeedback,
    allSales,
    allTrials,
    allLeads,
    allCompetitors,
    allReports,
    allCoupons,
    allRecharges,
    allLaunchReviews,
    allMedia,
    allTravelTrips,
    dirSnap,
    teamTargets,
    budgetConfig,
    launchCatalogConfig,
  ] = await Promise.all([
    queryScoped<any>('events'),
    queryScoped<any>('customer_feedback'),
    queryScoped<any>('sales_records'),
    queryScoped<any>('product_trials'),
    queryScoped<any>('leads'),
    queryScoped<any>('competitor_observations'),
    queryScoped<any>('event_reports'),
    queryScoped<any>('farm_visit_coupons'),
    queryScoped<any>('app_recharges'),
    queryScoped<any>('launch_product_reviews').catch(() => [] as any[]),
    queryScoped<any>('event_media'),
    queryScoped<any>('travel_trips').catch(() => [] as any[]),
    getDocs(query(collection(db, 'team_directory'), where('isActive', '==', true))).catch(() => ({ docs: [] as any[] })),
    getTeamTargetsConfigFs(),
    getLeadershipBudgetConfigFs(),
    getLaunchCatalogConfigFs(),
  ]);

  const memberNameByUid = new Map<string, string>(
    dirSnap.docs.map((d: any) => [d.id, String(d.data()?.name || '')])
  );
  const memberDirectory = buildDirectoryProfilesFromDocs(dirSnap.docs);

  return computeDashboardPayload(
    {
      allEventsRaw,
      allFeedback,
      allSales,
      allTrials,
      allLeads,
      allCompetitors,
      allReports,
      allCoupons,
      allRecharges,
      allLaunchReviews,
      allMedia,
      allTravelTrips,
      memberNameByUid,
      memberDirectory,
      teamTargets,
      budgetConfig,
      launchCatalogConfig,
    },
    targetWeekKey
  );
}

export function subscribeDashboardData(
  onData: (payload: ReturnType<typeof computeDashboardPayload>) => void,
  onError?: (err: Error) => void,
  targetWeekKey?: string
): () => void {
  const u = requireCurrentUser();
  const canReadAllTeamDocs = isBootstrapUser(u) || cachedUserIsFullTimer;

  const state: {
    events: any[];
    customer_feedback: any[];
    sales_records: any[];
    product_trials: any[];
    leads: any[];
    competitor_observations: any[];
    event_reports: any[];
    farm_visit_coupons: any[];
    app_recharges: any[];
    launch_product_reviews: any[];
    event_media: any[];
    travel_trips: any[];
    memberNameByUid: Map<string, string>;
    memberDirectory: DashboardMemberProfile[];
    teamTargets: TeamTargetsConfig;
    budgetConfig: LeadershipBudgetConfig;
    launchCatalogConfig: LaunchCatalogConfig;
  } = {
    events: [],
    customer_feedback: [],
    sales_records: [],
    product_trials: [],
    leads: [],
    competitor_observations: [],
    event_reports: [],
    farm_visit_coupons: [],
    app_recharges: [],
    launch_product_reviews: [],
    event_media: [],
    travel_trips: [],
    memberNameByUid: new Map(),
    memberDirectory: [],
    teamTargets: normalizeTeamTargetsConfig(DEFAULT_TEAM_TARGETS),
    budgetConfig: { allocatedBudgetInr: 250000, sampleUnitCostInr: 25, periodLabel: 'Monthly BTL Allocation' },
    launchCatalogConfig: normalizeLaunchCatalogConfig(null),
  };

  let timer: ReturnType<typeof setTimeout> | null = null;
  const emit = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      onData(
        computeDashboardPayload(
          {
            allEventsRaw: state.events,
            allFeedback: state.customer_feedback,
            allSales: state.sales_records,
            allTrials: state.product_trials,
            allLeads: state.leads,
            allCompetitors: state.competitor_observations,
            allReports: state.event_reports,
            allCoupons: state.farm_visit_coupons,
            allRecharges: state.app_recharges,
            allLaunchReviews: state.launch_product_reviews,
            allMedia: state.event_media,
            allTravelTrips: state.travel_trips,
            memberNameByUid: state.memberNameByUid,
            memberDirectory: state.memberDirectory,
            teamTargets: state.teamTargets,
            budgetConfig: state.budgetConfig,
            launchCatalogConfig: state.launchCatalogConfig,
          },
          targetWeekKey
        )
      );
    }, 50);
  };

  const unsubs: (() => void)[] = [];
  const colNames = [
    'events',
    'customer_feedback',
    'sales_records',
    'product_trials',
    'leads',
    'competitor_observations',
    'event_reports',
    'farm_visit_coupons',
    'app_recharges',
    'launch_product_reviews',
    'event_media',
    'travel_trips',
  ] as const;

  const handleErr = (colName: string) => (err: any) => {
    try {
      handleFirestoreError(err, OperationType.LIST, colName);
    } catch (wrapped: any) {
      if (onError) onError(wrapped);
    }
  };

  for (const colName of colNames) {
    const readFull = canReadAllTeamDocs || (colName === 'events' && cachedUserIsActive);
    if (readFull) {
      unsubs.push(
        onSnapshot(
          collection(db, colName),
          (snap) => {
            (state as any)[colName] = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
            emit();
          },
          handleErr(colName)
        )
      );
    } else {
      let ownDocs: any[] = [];
      let demoDocs: any[] = [];
      const mergeAndEmit = () => {
        const m = new Map<string, any>();
        for (const d of [...ownDocs, ...demoDocs]) m.set(d.id, d);
        (state as any)[colName] = Array.from(m.values());
        emit();
      };
      unsubs.push(
        onSnapshot(
          query(collection(db, colName), where('authorizedUids', 'array-contains', u.uid)),
          (snap) => {
            ownDocs = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
            mergeAndEmit();
          },
          handleErr(colName)
        )
      );
      unsubs.push(
        onSnapshot(
          query(collection(db, colName), where('isDemo', '==', true)),
          (snap) => {
            demoDocs = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
            mergeAndEmit();
          },
          handleErr(colName)
        )
      );
    }
  }

  unsubs.push(
    onSnapshot(
      query(collection(db, 'team_directory'), where('isActive', '==', true)),
      (snap) => {
        state.memberNameByUid = new Map(snap.docs.map((d) => [d.id, String(d.data()?.name || '')]));
        state.memberDirectory = buildDirectoryProfilesFromDocs(snap.docs);
        emit();
      },
      () => {
        // non-fatal
      }
    )
  );

  unsubs.push(
    onSnapshot(
      doc(db, 'settings', 'team_targets'),
      (snap) => {
        if (snap.exists()) {
          const d = snap.data() as any;
          state.teamTargets = normalizeTeamTargetsConfig({
            ...d,
            updatedAt: d.updatedAt ? toIso(d.updatedAt) : undefined,
          });
        } else {
          state.teamTargets = normalizeTeamTargetsConfig(DEFAULT_TEAM_TARGETS);
        }
        emit();
      },
      () => {
        // non-fatal
      }
    )
  );

  unsubs.push(
    onSnapshot(
      doc(db, 'settings', 'leadership_budget'),
      (snap) => {
        if (snap.exists()) {
          const d = snap.data() as any;
          state.budgetConfig = {
            allocatedBudgetInr: Math.max(0, Number(d.allocatedBudgetInr ?? 250000)),
            sampleUnitCostInr: Math.max(0, Number(d.sampleUnitCostInr ?? 25)),
            periodLabel: String(d.periodLabel || 'Monthly BTL Allocation'),
          };
        } else {
          state.budgetConfig = {
            allocatedBudgetInr: 250000,
            sampleUnitCostInr: 25,
            periodLabel: 'Monthly BTL Allocation',
          };
        }
        emit();
      },
      () => {
        // non-fatal
      }
    )
  );

  unsubs.push(
    onSnapshot(
      doc(db, 'settings', 'launch_products'),
      (snap) => {
        if (snap.exists()) {
          const d = snap.data() as any;
          state.launchCatalogConfig = normalizeLaunchCatalogConfig({
            ...d,
            updatedAt: d.updatedAt ? toIso(d.updatedAt) : undefined,
          });
        } else {
          state.launchCatalogConfig = normalizeLaunchCatalogConfig(null);
        }
        emit();
      },
      () => {
        // non-fatal
      }
    )
  );

  return () => {
    if (timer) clearTimeout(timer);
    for (const unsub of unsubs) unsub();
  };
}

// ---------------- EVENTS CRUD ----------------

export async function listEventsFs(filters?: {
  category?: string;
  status?: string;
  search?: string;
  scope?: string;
  userRole?: UserRole;
  userName?: string;
}): Promise<BtlEvent[]> {
  const u = requireCurrentUser();
  const [rows, fbRows, saleRows, rechargeRows, couponRows, leadRows, trialRows] = await Promise.all([
    queryScoped<any>('events'),
    queryScoped<any>('customer_feedback').catch(() => [] as any[]),
    queryScoped<any>('sales_records').catch(() => [] as any[]),
    queryScoped<any>('app_recharges').catch(() => [] as any[]),
    queryScoped<any>('farm_visit_coupons').catch(() => [] as any[]),
    queryScoped<any>('leads').catch(() => [] as any[]),
    queryScoped<any>('product_trials').catch(() => [] as any[]),
  ]);
  const footfallSources = {
    feedback: fbRows,
    sales: saleRows,
    recharges: rechargeRows,
    coupons: couponRows,
    leads: leadRows,
    trials: trialRows,
  };
  let filtered: BtlEvent[] = rows
    .map((e) => ({
      ...e,
      actualFootfall: computeEventEffectiveFootfall(e, footfallSources),
      samplesDistributed: computeEventEffectiveSamples(e, saleRows),
      eventExpenses: resolveEventDirectSpend(e),
      createdAt: toIso(e.createdAt),
    }))
    .sort((a, b) => String(b.eventDate || '').localeCompare(String(a.eventDate || '')));

  if (filters?.userRole === 'Team Member' && filters?.scope !== 'all') {
    const emailLower = String(u.email || '').trim().toLowerCase();
    const displayLower = String(u.displayName || '').trim().toLowerCase();
    const userNameLower = String(filters.userName || '').trim().toLowerCase();
    filtered = filtered.filter((e: any) => {
      const assignedEmails: string[] = Array.isArray(e.assignedEmails) ? e.assignedEmails : [];
      const assignedNames: string[] = Array.isArray(e.assignedMemberNames) ? e.assignedMemberNames : [];
      const isAssigned =
        (emailLower && assignedEmails.some((x) => String(x).toLowerCase() === emailLower)) ||
        (displayLower && assignedNames.some((x) => String(x).toLowerCase() === displayLower)) ||
        (userNameLower && assignedNames.some((x) => String(x).toLowerCase() === userNameLower));
      return isAssigned || e.createdBy === u.uid || e.isDemo || (assignedEmails.length === 0 && assignedNames.length === 0);
    });
  }
  if (filters?.category && filters.category !== 'ALL') {
    filtered = filtered.filter((e) => e.category === filters.category);
  }
  if (filters?.status && filters.status !== 'ALL') {
    filtered = filtered.filter((e) => e.status === filters.status);
  }
  if (filters?.search?.trim()) {
    const tokens = filters.search.trim().toLowerCase().split(/\s+/).filter(Boolean);
    filtered = filtered.filter((e) => {
      const haystack = [
        e.name,
        e.eventCode,
        e.fmNumber,
        e.smNumber,
        e.location,
        e.venueName,
        e.pocName,
        e.teamLeaderName,
        ...(Array.isArray(e.assignedMemberNames) ? e.assignedMemberNames : []),
        e.eventDate,
        e.endDate,
        e.plannedDate,
        e.planningDay,
        ...(Array.isArray(e.weekendDays) ? e.weekendDays : []),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return tokens.every((tok) => haystack.includes(tok));
    });
  }
  return filtered;
}

export async function createEventFs(
  currentUser: DbUser,
  body: {
    name: string;
    fmNumber?: string;
    smNumber?: string;
    category: string;
    eventDate: string;
    endDate?: string;
    weekendDays?: string[];
    planningDay?: 'Monday' | 'Wednesday' | 'Thursday' | 'Other';
    plannedDate?: string;
    startTime?: string;
    endTime?: string;
    location: string;
    venueName?: string;
    targetAudience?: string;
    actualFootfall?: number;
    teamLeaderName?: string;
    pocName?: string;
    samplesDistributed?: number;
    eventBudget?: number;
    eventExpenses?: number;
    communityFeeInr?: number;
    communitySlipUrl?: string | null;
    communitySlipName?: string | null;
    porterCostInr?: number;
    miscExpenseInr?: number;
    expenseNotes?: string | null;
    objectives?: string;
    description?: string;
    eventTargets?: Partial<EventTargetConfig> | null;
    status?: string;
    teamMembers?: { memberName: string; roleInEvent?: string; memberEmail?: string | null }[];
    products?: { productName: string; productCategory?: string; samplesAllocated?: number; samplesDistributed?: number }[];
  }
): Promise<BtlEvent> {
  const safeNonNeg = (val: unknown, fallback = 0): number => {
    const n = Number(val);
    return Number.isFinite(n) && n >= 0 ? n : fallback;
  };

  const u = requireCurrentUser();
  let nextNum = 1;
  try {
    const existingEvents = await queryScoped<any>('events');
    nextNum = existingEvents.length + 1;
  } catch {
    nextNum = 1;
  }
  const cleanEventDate = trunc(body.eventDate || getTodayIsoLocal(), 20) || getTodayIsoLocal();
  const yearMatch = cleanEventDate.match(/\d{4}/);
  const year = yearMatch ? yearMatch[0] : '2026';
  const randHex = Math.floor(1000 + Math.random() * 9000).toString(16).toUpperCase();
  const eventCode = `SF-BTL-${year}-${String(nextNum).padStart(3, '0')}-${randHex}`;

  const eventId = makeId('ev');
  const authorizedUids = await getTeamAuthorizedUids(u.uid);

  const weekendDays =
    Array.isArray(body.weekendDays) && body.weekendDays.length > 0
      ? body.weekendDays.slice(0, 7).map((d) => trunc(d, 30)).filter(Boolean)
      : ['Friday', 'Saturday', 'Sunday'];

  const safeLocation = trunc(body.location, 160) || 'Hyderabad';
  const safeVenue = trunc(body.venueName?.trim() || safeLocation, 200) || safeLocation;
  const safeName = trunc(body.name, 200) || `${safeVenue} BTL Activation`;
  const leadOrPoc =
    trunc(
      body.pocName?.trim() || body.teamLeaderName?.trim() || currentUser.name || currentUser.email || 'Team Leader',
      120
    ) || 'Team Leader';
  const weekKey = getWeekBounds(cleanEventDate).weekKey;

  const assignedMemberNames = Array.from(
    new Set(
      (body.teamMembers || [])
        .map((m) => trunc(m?.memberName, 120))
        .filter(Boolean)
    )
  ).slice(0, 30);

  const assignedEmails = Array.from(
    new Set(
      (body.teamMembers || [])
        .map((m) => String(m?.memberEmail || '').trim().toLowerCase())
        .filter((em) => em.includes('@'))
        .map((em) => trunc(em, 200))
    )
  ).slice(0, 30);

  const resolvedFmNumber = body.fmNumber?.trim() || body.smNumber?.trim() || '';
  const communityFeeInr = safeNonNeg(body.communityFeeInr, 0);
  const porterCostInr = safeNonNeg(body.porterCostInr, 0);
  const miscExpenseInr = safeNonNeg(body.miscExpenseInr, 0);
  const itemizedSum = communityFeeInr + porterCostInr + miscExpenseInr;
  const resolvedExpenses = Math.max(safeNonNeg(body.eventExpenses, itemizedSum), itemizedSum);

  const allowedCategories = [
    'Community Activation',
    'Gym Activation',
    'Retail Store Activation',
    'Farm Visit',
    'Promotional Campaign',
    'Other',
  ];
  const safeCategory = allowedCategories.includes(String(body.category || ''))
    ? String(body.category)
    : 'Community Activation';

  const allowedStatuses = ['PLANNED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'];
  const safeStatus = allowedStatuses.includes(String(body.status || 'PLANNED'))
    ? String(body.status || 'PLANNED')
    : 'PLANNED';

  const eventPayload = {
    eventCode,
    fmNumber: resolvedFmNumber ? trunc(resolvedFmNumber, 64) : null,
    name: safeName,
    category: safeCategory,
    eventDate: cleanEventDate,
    endDate: body.endDate?.trim() ? trunc(body.endDate, 20) : null,
    weekendDays: weekendDays.length > 0 ? weekendDays : ['Friday', 'Saturday', 'Sunday'],
    planningDay:
      body.planningDay && ['Monday', 'Wednesday', 'Thursday', 'Other'].includes(body.planningDay)
        ? body.planningDay
        : 'Thursday',
    plannedDate: body.plannedDate?.trim() ? trunc(body.plannedDate, 20) : getTodayIsoLocal(),
    startTime: trunc(body.startTime || '06:30', 16) || '06:30',
    endTime: trunc(body.endTime || '10:30', 16) || '10:30',
    location: safeLocation,
    venueName: safeVenue,
    targetAudience: trunc(body.targetAudience || 'Community families', 300),
    actualFootfall: safeNonNeg(body.actualFootfall, 0),
    teamLeaderId: u.uid,
    teamLeaderName: leadOrPoc,
    pocName: leadOrPoc,
    assignedMemberNames,
    assignedEmails,
    weekKey,
    samplesDistributed: safeNonNeg(body.samplesDistributed, 0),
    eventBudget: safeNonNeg(body.eventBudget, 0),
    eventExpenses: resolvedExpenses,
    communityFeeInr,
    communitySlipUrl: body.communitySlipUrl ? trunc(body.communitySlipUrl, 1000) : null,
    communitySlipName: body.communitySlipName ? trunc(body.communitySlipName, 200) : null,
    porterCostInr,
    miscExpenseInr,
    expenseNotes: body.expenseNotes ? trunc(body.expenseNotes, 2000) : null,
    closingSlipUrls: [] as string[],
    closedAtIso: null as string | null,
    closedByName: null as string | null,
    objectives: trunc(body.objectives || '', 2000),
    description: trunc(body.description || '', 4000),
    eventTargets: sanitizeEventTargetConfig(body.eventTargets, currentUser.name || currentUser.email),
    status: safeStatus,
    reportStatus: 'PENDING',
    isDemo: false,
    createdBy: u.uid,
    authorizedUids,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'events', eventId), eventPayload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `events/${eventId}`);
  }

  if (Array.isArray(body.teamMembers)) {
    for (const m of body.teamMembers.filter((x) => x?.memberName?.trim())) {
      const mid = makeId('tm');
      try {
        await setDoc(doc(db, 'events', eventId, 'team_members', mid), {
          eventId,
          memberName: trunc(m.memberName, 120),
          roleInEvent: trunc(m.roleInEvent || 'Field Executive', 100) || 'Field Executive',
          isDemo: false,
          createdBy: u.uid,
          authorizedUids,
          createdAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, `events/${eventId}/team_members/${mid}`);
      }
    }
  }

  if (Array.isArray(body.products)) {
    for (const p of body.products.filter((x) => x?.productName?.trim())) {
      const pid = makeId('prod');
      try {
        await setDoc(doc(db, 'events', eventId, 'products', pid), {
          eventId,
          productName: trunc(p.productName, 160),
          productCategory: trunc(p.productCategory || 'Milk', 80) || 'Milk',
          samplesAllocated: safeNonNeg(p.samplesAllocated, 0),
          samplesDistributed: safeNonNeg(p.samplesDistributed, 0),
          isDemo: false,
          createdBy: u.uid,
          authorizedUids,
          createdAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, `events/${eventId}/products/${pid}`);
      }
    }
  }

  const notifId = makeId('notif');
  const dateSpan = eventPayload.endDate
    ? `${eventPayload.eventDate} to ${eventPayload.endDate}`
    : eventPayload.eventDate;
  const fmTag = eventPayload.fmNumber ? ` (FM ${eventPayload.fmNumber})` : '';
  try {
    await setDoc(doc(db, 'notifications', notifId), {
      targetRole: 'Team Leader',
      eventId,
      type: 'NEW_EVENT_CREATED',
      title: trunc(`Weekend Event Scheduled — ${eventCode}${fmTag}`, 200),
      message: trunc(
        `${eventPayload.name} fixed for ${dateSpan} at ${eventPayload.location}. Planned on ${eventPayload.planningDay} (${eventPayload.plannedDate}).`,
        1000
      ),
      severity: 'info',
      isRead: false,
      isDemo: false,
      createdBy: u.uid,
      authorizedUids,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `notifications/${notifId}`);
  }

  await logAuditFs(currentUser, 'CREATE_EVENT', 'event', eventId, {
    eventCode,
    fmNumber: eventPayload.fmNumber,
  });

  return {
    ...(eventPayload as any),
    id: eventId,
    createdAt: new Date().toISOString(),
  };
}

export async function getEventBundleFs(eventId: string, currentUser: DbUser) {
  const u = requireCurrentUser();
  const fullTimer = isUserFullTimerOrLeader(currentUser);
  if (!eventId || !/^[a-zA-Z0-9_\-]+$/.test(eventId)) {
    return null;
  }
  try {
    const evSnap = await getDoc(doc(db, 'events', eventId));
    if (!evSnap.exists()) return null;
    const event = { id: evSnap.id, ...evSnap.data(), createdAt: toIso(evSnap.data().createdAt) } as BtlEvent;

    const [
      tmSnap,
      prodSnap,
      attSnap,
      dirSnap,
      polSnap,
      allMedia,
      allFb,
      allSales,
      allTrials,
      allLeads,
      allCoupons,
      allRecharges,
      allComp,
      allAnalyses,
      allReports,
      allEmails,
      allTravelTrips,
    ] = await Promise.all([
      getDocs(collection(db, 'events', eventId, 'team_members')).catch(() => ({ docs: [] as any[] })),
      getDocs(collection(db, 'events', eventId, 'products')).catch(() => ({ docs: [] as any[] })),
      getDocs(collection(db, 'events', eventId, 'attendance')).catch(() => ({ docs: [] as any[] })),
      getDocs(query(collection(db, 'team_directory'), where('isActive', '==', true))).catch(() => ({ docs: [] as any[] })),
      isUserFullTimerOrLeader(currentUser)
        ? getDocs(collection(db, 'access_policies')).catch(() => ({ docs: [] as any[] }))
        : Promise.resolve({ docs: [] as any[] }),
      queryScoped<any>('event_media'),
      queryScoped<any>('customer_feedback'),
      queryScoped<any>('sales_records'),
      queryScoped<any>('product_trials'),
      queryScoped<any>('leads'),
      queryScoped<any>('farm_visit_coupons'),
      queryScoped<any>('app_recharges'),
      queryScoped<any>('competitor_observations'),
      queryScoped<any>('ai_analyses'),
      queryScoped<any>('event_reports'),
      queryScoped<any>('email_logs'),
      queryScoped<any>('travel_trips').catch(() => [] as any[]),
    ]);

    const policyByName = new Map<string, { email: string; memberTier: MemberTier; region: string }>();
    for (const p of polSnap.docs) {
      const pd = p.data() as any;
      const pEmail = String(pd.email || '').trim().toLowerCase();
      const pName = String(pd.name || (pEmail ? pEmail.split('@')[0] : '')).trim().toLowerCase();
      if (pName) {
        policyByName.set(pName, {
          email: pEmail,
          memberTier: pd.memberTier === 'Full-Timer' ? 'Full-Timer' : 'Intern',
          region: String(pd.region || 'Hyderabad'),
        });
      }
    }

    const uidToMember = new Map<
      string,
      { uid: string; name: string; roleName: UserRole; memberTier: MemberTier; region: string; email?: string | null }
    >();
    for (const d of dirSnap.docs) {
      const data = d.data() as any;
      const uid = String(data.uid || d.id);
      const name = String(data.name || '').trim();
      if (!name) continue;
      const roleName = (data.roleName as UserRole) || 'Team Member';
      const memberTier: MemberTier =
        (data.memberTier as MemberTier) ||
        (roleName === 'Leadership Team' || roleName === 'Team Leader' ? 'Full-Timer' : 'Intern');
      const pol = policyByName.get(name.toLowerCase());
      uidToMember.set(uid, {
        uid,
        name,
        roleName,
        memberTier,
        region: String(data.region || pol?.region || 'Hyderabad'),
        email: pol?.email || null,
      });
    }
    if (currentUser?.uid && !uidToMember.has(currentUser.uid)) {
      uidToMember.set(currentUser.uid, {
        uid: currentUser.uid,
        name: currentUser.name,
        roleName: currentUser.roleName,
        memberTier:
          currentUser.memberTier ||
          (isUserFullTimerOrLeader(currentUser) ? 'Full-Timer' : 'Intern'),
        region: String(currentUser.region || 'Hyderabad'),
        email: currentUser.email || null,
      });
    }

    const memberDirectory = Array.from(uidToMember.values());
    const filterByEv = (arr: any[]) => arr.filter((x) => x.eventId === eventId);
    const dayOrder: Record<string, number> = { Friday: 1, Saturday: 2, Sunday: 3 };

    const attendance: EventAttendanceItem[] = attSnap.docs
      .map((d) => {
        const data = d.data() as any;
        return {
          id: d.id,
          ...data,
          createdAt: toIso(data.createdAt),
          updatedAt: toIso(data.updatedAt),
        } as EventAttendanceItem;
      })
      .filter((a) => fullTimer || matchesUserIdentityForAttendance(a, currentUser, u.displayName))
      .sort((a, b) => {
        const dDiff = (dayOrder[a.eventDay] || 9) - (dayOrder[b.eventDay] || 9);
        return dDiff !== 0 ? dDiff : a.memberName.localeCompare(b.memberName);
      });

    const eventFeedbackRows = filterByEv(allFb);
    const eventSalesRows = filterByEv(allSales);
    const eventTrialsRows = filterByEv(allTrials);
    const eventLeadsRows = filterByEv(allLeads);
    const eventCouponsRows = filterByEv(allCoupons);
    const eventRechargesRows = filterByEv(allRecharges);
    const effectiveFootfall = computeEventEffectiveFootfall(event, {
      feedback: eventFeedbackRows,
      sales: eventSalesRows,
      trials: eventTrialsRows,
      leads: eventLeadsRows,
      coupons: eventCouponsRows,
      recharges: eventRechargesRows,
    });
    event.actualFootfall = effectiveFootfall;
    event.samplesDistributed = computeEventEffectiveSamples(event, eventSalesRows);
    event.eventExpenses = resolveEventDirectSpend(event);

    const [feedbackContacts, couponContacts, rechargeContacts, leadContacts] = await Promise.all([
      getFeedbackContactsMapFs(eventFeedbackRows, currentUser),
      getPrivateContactsMapFs('farm_visit_coupons', eventCouponsRows, currentUser),
      getPrivateContactsMapFs('app_recharges', eventRechargesRows, currentUser),
      getPrivateContactsMapFs('leads', eventLeadsRows, currentUser),
    ]);

    return {
      event,
      teamMembers: tmSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
      products: prodSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
      memberDirectory,
      attendance,
      media: filterByEv(allMedia)
        .map((m) => {
          const actorUid = m.uploadedBy || m.createdBy || null;
          return {
            ...m,
            actorUid,
            actorName: m.uploadedByName || (actorUid ? uidToMember.get(actorUid)?.name : null) || null,
            hasExplicitActorName: Boolean(m.uploadedByName),
            uploadedAt: toIso(m.uploadedAt),
          };
        })
        .sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt)),
      feedback: eventFeedbackRows
        .map((f) => {
          const actorUid = f.createdBy || null;
          return {
            ...f,
            actorUid,
            actorName: f.assignedMemberName || (actorUid ? uidToMember.get(actorUid)?.name : null) || null,
            hasExplicitActorName: Boolean(f.assignedMemberName),
            customerContact: feedbackContacts.get(f.id) || null,
            createdAt: toIso(f.createdAt),
          };
        })
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      sales: filterByEv(allSales).map((s) => {
        const actorUid = s.createdBy || null;
        return {
          ...s,
          actorUid,
          actorName: (actorUid ? uidToMember.get(actorUid)?.name : null) || null,
          hasExplicitActorName: false,
          createdAt: toIso(s.createdAt),
        };
      }),
      trials: filterByEv(allTrials).map((t) => {
        const actorUid = t.createdBy || null;
        return {
          ...t,
          actorUid,
          actorName: (actorUid ? uidToMember.get(actorUid)?.name : null) || null,
          hasExplicitActorName: false,
          createdAt: toIso(t.createdAt),
        };
      }),
      leads: eventLeadsRows
        .map((l) => {
          const actorUid = l.recordedBy || l.createdBy || null;
          return {
            ...l,
            fullMobile: leadContacts.get(l.id) || null,
            actorUid,
            actorName: l.recordedByName || (actorUid ? uidToMember.get(actorUid)?.name : null) || null,
            hasExplicitActorName: Boolean(l.recordedByName),
            createdAt: toIso(l.createdAt),
          };
        })
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      coupons: filterByEv(allCoupons)
        .map((c) => {
          const actorUid = c.recordedBy || c.createdBy || null;
          return {
            ...c,
            fullMobile: couponContacts.get(c.id) || null,
            actorUid,
            actorName: c.recordedByName || (actorUid ? uidToMember.get(actorUid)?.name : null) || null,
            hasExplicitActorName: Boolean(c.recordedByName),
            createdAt: toIso(c.createdAt),
          };
        })
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      recharges: filterByEv(allRecharges)
        .map((r) => {
          const actorUid = r.recordedBy || r.createdBy || null;
          return {
            ...r,
            fullMobile: rechargeContacts.get(r.id) || null,
            actorUid,
            actorName: r.recordedByName || (actorUid ? uidToMember.get(actorUid)?.name : null) || null,
            hasExplicitActorName: Boolean(r.recordedByName),
            createdAt: toIso(r.createdAt),
          };
        })
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      competitors: filterByEv(allComp).map((c) => {
        const actorUid = c.createdBy || null;
        return {
          ...c,
          actorUid,
          actorName: c.recordedByName || (actorUid ? uidToMember.get(actorUid)?.name : null) || null,
          hasExplicitActorName: Boolean(c.recordedByName),
          createdAt: toIso(c.createdAt),
        };
      }),
      analyses: filterByEv(allAnalyses)
        .map((a) => ({ ...a, createdAt: toIso(a.createdAt) }))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      reports: filterByEv(allReports)
        .map((r) => ({ ...r, createdAt: toIso(r.createdAt) }))
        .sort((a, b) => Number(b.reportVersion || 0) - Number(a.reportVersion || 0)),
      emails: filterByEv(allEmails)
        .map((e) => ({ ...e, sentAt: toIso(e.sentAt) }))
        .sort((a, b) => b.sentAt.localeCompare(a.sentAt)),
      travelTrips: filterByEv(allTravelTrips)
        .map((t) => ({
          ...t,
          startedAtIso: t.startedAtIso || toIso(t.startedAt),
          endedAtIso: t.endedAtIso || null,
          gpsTrackedKm: Number(t.gpsTrackedKm || 0),
          trackedDistanceKm: Number(t.trackedDistanceKm || 0),
          trackedPointsCount: Number(t.trackedPointsCount || 0),
          routeDistanceKm: t.routeDistanceKm !== undefined && t.routeDistanceKm !== null ? Number(t.routeDistanceKm) : null,
          ratePerKm: Number(t.ratePerKm || TRAVEL_RATE_PER_KM),
          allowanceAmountInr: Number(t.allowanceAmountInr || 0),
        }))
        .sort((a, b) => String(b.startedAtIso || '').localeCompare(String(a.startedAtIso || ''))),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `events/${eventId}`);
  }
}

export async function updateEventStatusOrDetailsFs(
  eventId: string,
  currentUser: DbUser,
  updates: {
    status?: string;
    autoTriggerReport?: boolean;
    eventBudget?: number;
    communityFeeInr?: number;
    communitySlipUrl?: string | null;
    communitySlipName?: string | null;
    porterCostInr?: number;
    miscExpenseInr?: number;
    eventExpenses?: number;
    expenseNotes?: string | null;
    closingSlipUrls?: string[] | null;
    actualFootfall?: number;
    samplesDistributed?: number;
    eventTargets?: Partial<EventTargetConfig> | null;
    closeEvent?: boolean;
  }
) {
  const safeNonNeg = (val: unknown, fallback = 0): number => {
    const n = Number(val);
    return Number.isFinite(n) && n >= 0 ? n : fallback;
  };
  let prev: any = null;
  let nextStatus: string | undefined;
  let patch: Record<string, any> = { updatedAt: serverTimestamp() };
  try {
    const evRef = doc(db, 'events', eventId);
    const snap = await getDoc(evRef);
    if (!snap.exists()) throw new Error('Event not found');
    prev = snap.data();

    nextStatus = updates.closeEvent ? 'COMPLETED' : updates.status ? trunc(updates.status, 40) : undefined;
    if (nextStatus) patch.status = nextStatus;

    if (updates.eventBudget !== undefined) {
      patch.eventBudget = safeNonNeg(updates.eventBudget, 0);
    }
    if (updates.actualFootfall !== undefined) {
      patch.actualFootfall = safeNonNeg(updates.actualFootfall, 0);
    }
    if (updates.samplesDistributed !== undefined) {
      patch.samplesDistributed = safeNonNeg(updates.samplesDistributed, 0);
    }
    if (updates.communitySlipUrl !== undefined) {
      patch.communitySlipUrl = updates.communitySlipUrl ? trunc(updates.communitySlipUrl, 1000) : null;
    }
    if (updates.communitySlipName !== undefined) {
      patch.communitySlipName = updates.communitySlipName ? trunc(updates.communitySlipName, 200) : null;
    }
    if (updates.expenseNotes !== undefined) {
      patch.expenseNotes = updates.expenseNotes ? trunc(updates.expenseNotes, 2000) : null;
    }
    if (updates.closingSlipUrls !== undefined) {
      patch.closingSlipUrls = Array.isArray(updates.closingSlipUrls)
        ? updates.closingSlipUrls.map((u) => trunc(u, 1000)).filter(Boolean).slice(0, 10)
        : [];
    }
    if (updates.eventTargets !== undefined) {
      patch.eventTargets = sanitizeEventTargetConfig(
        updates.eventTargets,
        currentUser.name || currentUser.email
      );
    }

    const hasExpenseComponentUpdate =
      updates.communityFeeInr !== undefined ||
      updates.porterCostInr !== undefined ||
      updates.miscExpenseInr !== undefined;

    if (hasExpenseComponentUpdate) {
      const nextCommunity = safeNonNeg(updates.communityFeeInr ?? prev.communityFeeInr, 0);
      const nextPorter = safeNonNeg(updates.porterCostInr ?? prev.porterCostInr, 0);
      const nextMisc = safeNonNeg(updates.miscExpenseInr ?? prev.miscExpenseInr, 0);
      patch.communityFeeInr = nextCommunity;
      patch.porterCostInr = nextPorter;
      patch.miscExpenseInr = nextMisc;
      patch.eventExpenses =
        updates.eventExpenses !== undefined
          ? safeNonNeg(updates.eventExpenses, nextCommunity + nextPorter + nextMisc)
          : nextCommunity + nextPorter + nextMisc;
    } else if (updates.eventExpenses !== undefined) {
      patch.eventExpenses = safeNonNeg(updates.eventExpenses, 0);
    }

    if (nextStatus === 'COMPLETED' && prev.status !== 'COMPLETED') {
      patch.closedAtIso = new Date().toISOString();
      patch.closedByName = trunc(currentUser.name || currentUser.email || 'Executive', 120) || 'Executive';
    }

    await updateDoc(evRef, patch);
    await logAuditFs(currentUser, 'UPDATE_EVENT', 'event', eventId, {
      status: patch.status || prev.status,
      eventExpenses: patch.eventExpenses ?? prev.eventExpenses ?? 0,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `events/${eventId}`);
  }

  if (nextStatus === 'COMPLETED' && prev && prev.status !== 'COMPLETED') {
    const authorizedUids = await getTeamAuthorizedUids(currentUser.uid);
    const nid = makeId('notif');
    try {
      await setDoc(doc(db, 'notifications', nid), {
        targetRole: 'ALL',
        eventId,
        type: 'EVENT_COMPLETED',
        title: trunc(`Event Closed & Settled — ${prev.eventCode}`, 200),
        message: trunc(
          `${prev.name} closed by ${currentUser.name} (Total Spend INR ${Number(patch.eventExpenses ?? prev.eventExpenses ?? 0).toLocaleString('en-IN')}).`,
          1000
        ),
        severity: 'info',
        isRead: false,
        isDemo: Boolean(prev.isDemo),
        createdBy: currentUser.uid,
        authorizedUids,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `notifications/${nid}`);
    }
  }

  const finalStatus = updates.closeEvent ? 'COMPLETED' : updates.status;
  if (finalStatus === 'COMPLETED' && prev && prev.status !== 'COMPLETED' && updates.autoTriggerReport !== false) {
    const wfResult = await runEventReportWorkflowFs(eventId, currentUser, { autoEmail: true });
    return wfResult;
  }
  if (getGoogleWorkspaceAccessToken()) {
    syncEventDataToDriveFs(eventId, currentUser, { silent: true }).catch(() => {});
  }
  return null;
}

const EVENT_LINKED_COLLECTIONS = [
  'customer_feedback',
  'leads',
  'farm_visit_coupons',
  'sales_records',
  'product_trials',
  'app_recharges',
  'competitor_observations',
  'event_media',
  'ai_analyses',
  'event_reports',
  'email_logs',
  'travel_trips',
  'notifications',
] as const;

const PRIVATE_CONTACT_COLLECTIONS = new Set(['customer_feedback', 'leads', 'farm_visit_coupons', 'app_recharges']);

async function deleteDocRefsInBatches(refs: any[]) {
  const CHUNK_SIZE = 400;
  for (let i = 0; i < refs.length; i += CHUNK_SIZE) {
    const batch = writeBatch(db);
    for (const ref of refs.slice(i, i + CHUNK_SIZE)) {
      batch.delete(ref);
    }
    await batch.commit();
  }
}

export async function deleteEventFs(eventId: string, currentUser: DbUser) {
  try {
    const [tms, prods, atts] = await Promise.all([
      getDocs(collection(db, 'events', eventId, 'team_members')).catch(() => ({ docs: [] as any[] })),
      getDocs(collection(db, 'events', eventId, 'products')).catch(() => ({ docs: [] as any[] })),
      getDocs(collection(db, 'events', eventId, 'attendance')).catch(() => ({ docs: [] as any[] })),
    ]);

    const linkedSnaps = await Promise.all(
      EVENT_LINKED_COLLECTIONS.map(async (colName) => {
        const snap = await getDocs(query(collection(db, colName), where('eventId', '==', eventId))).catch(
          () => ({ docs: [] as any[] })
        );
        return { colName, docs: snap.docs };
      })
    );

    // Delete optional private/contact subdocs first so no orphaned PII remains
    await Promise.all(
      linkedSnaps.flatMap(({ colName, docs }) =>
        PRIVATE_CONTACT_COLLECTIONS.has(colName)
          ? docs.map((d: any) =>
              deleteDoc(doc(db, colName, d.id, 'private', 'contact')).catch(() => {})
            )
          : []
      )
    );

    const refsToDelete: any[] = [
      ...tms.docs.map((d: any) => d.ref),
      ...prods.docs.map((d: any) => d.ref),
      ...atts.docs.map((d: any) => d.ref),
      ...linkedSnaps.flatMap(({ docs }) => docs.map((d: any) => d.ref)),
    ];

    if (refsToDelete.length > 0) {
      await deleteDocRefsInBatches(refsToDelete);
    }

    await deleteDoc(doc(db, 'events', eventId));
    await logAuditFs(currentUser, 'DELETE_EVENT', 'event', eventId, {
      cascadeDeletedCount: refsToDelete.length,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `events/${eventId}`);
  }
}

let orphanPurgePromise: Promise<number> | null = null;
let orphanPurgeDone = false;

export async function purgeOrphanedEventRecordsFs(): Promise<number> {
  if (orphanPurgeDone) return 0;
  if (orphanPurgePromise) return orphanPurgePromise;

  orphanPurgePromise = (async () => {
    try {
      const evRows = await queryScoped<any>('events');
      const liveEventIds = new Set(evRows.map((e) => e.id));

      const colResults = await Promise.all(
        EVENT_LINKED_COLLECTIONS.map(async (colName) => {
          const rows = await queryScoped<any>(colName).catch(() => [] as any[]);
          return {
            colName,
            orphans: rows.filter((r) => Boolean(r.eventId) && !liveEventIds.has(r.eventId)),
          };
        })
      );

      await Promise.all(
        colResults.flatMap(({ colName, orphans }) =>
          PRIVATE_CONTACT_COLLECTIONS.has(colName)
            ? orphans.map((r) => deleteDoc(doc(db, colName, r.id, 'private', 'contact')).catch(() => {}))
            : []
        )
      );

      const orphanRefs = colResults.flatMap(({ colName, orphans }) =>
        orphans.map((r) => doc(db, colName, r.id))
      );

      if (orphanRefs.length > 0) {
        await deleteDocRefsInBatches(orphanRefs);
      }

      orphanPurgeDone = true;
      return orphanRefs.length;
    } catch {
      return 0;
    } finally {
      orphanPurgePromise = null;
    }
  })();

  return orphanPurgePromise;
}

export async function addEventTeamMemberFs(
  event: BtlEvent,
  currentUser: DbUser,
  memberName: string,
  roleInEvent = 'Field Executive',
  memberEmail?: string | null
) {
  const u = requireCurrentUser();
  if (!isUserFullTimerOrLeader(currentUser)) {
    throw new Error('Only Marketing Executives and Leadership Team can add members to an event roster.');
  }
  const id = makeId('tm');
  const authorizedUids = await getTeamAuthorizedUids(u.uid);
  const cleanName = trunc(memberName, 120);
  const cleanRole = trunc(roleInEvent || 'Field Executive', 100);
  const cleanEmail = memberEmail?.trim() ? trunc(memberEmail.trim().toLowerCase(), 200) : null;
  try {
    await setDoc(doc(db, 'events', event.id, 'team_members', id), {
      eventId: event.id,
      memberName: cleanName,
      roleInEvent: cleanRole,
      isDemo: Boolean(event.isDemo),
      createdBy: u.uid,
      authorizedUids,
      createdAt: serverTimestamp(),
    });

    // Keep parent event assignment lists synchronized so the Intern sees this event right away
    try {
      const nextNames = Array.from(
        new Set([...(event.assignedMemberNames || []), cleanName].filter(Boolean))
      ).slice(0, 30);
      const nextEmails = Array.from(
        new Set([...(event.assignedEmails || []), ...(cleanEmail ? [cleanEmail] : [])].filter(Boolean))
      ).slice(0, 30);
      await updateDoc(doc(db, 'events', event.id), {
        assignedMemberNames: nextNames,
        assignedEmails: nextEmails,
        updatedAt: serverTimestamp(),
      });
    } catch {
      // non-fatal if caller cannot update parent event
    }

    await logAuditFs(currentUser, 'ADD_EVENT_TEAM_MEMBER', 'event_team_member', id, {
      eventId: event.id,
      memberName: cleanName,
    });
    return { id, eventId: event.id, memberName: cleanName, roleInEvent: cleanRole };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `events/${event.id}/team_members/${id}`);
  }
}

export interface AttendanceGeoInput {
  lat: number;
  lng: number;
  accuracyM?: number | null;
  locationLabel?: string | null;
  address?: string | null;
  capturedAt?: string | null;
}

export async function saveAttendanceFs(
  event: BtlEvent,
  currentUser: DbUser,
  entry: {
    attendanceId?: string;
    eventDay: 'Friday' | 'Saturday' | 'Sunday';
    attendanceDate: string;
    memberName: string;
    roleInEvent: string;
    status: 'Present' | 'Late' | 'Absent' | 'Pending';
    checkInTime: string;
    checkOutTime?: string | null;
    checkInGeo?: AttendanceGeoInput | null;
    checkOutGeo?: AttendanceGeoInput | null;
    notes?: string | null;
  }
): Promise<EventAttendanceItem> {
  const u = requireCurrentUser();
  if (
    !isUserFullTimerOrLeader(currentUser) &&
    !matchesUserIdentityForAttendance({ memberName: entry.memberName }, currentUser, u.displayName)
  ) {
    throw new Error('Interns can only mark or update their own attendance.');
  }
  const authorizedUids = await getTeamAuthorizedUids(u.uid);

  const buildGeoFields = (prefix: 'checkIn' | 'checkOut', geo: AttendanceGeoInput | null | undefined) => {
    if (!geo || !Number.isFinite(geo.lat) || !Number.isFinite(geo.lng)) return {};
    const lat = Number(geo.lat.toFixed(6));
    const lng = Number(geo.lng.toFixed(6));
    const acc = geo.accuracyM !== undefined && geo.accuracyM !== null && Number.isFinite(geo.accuracyM)
      ? Math.round(geo.accuracyM)
      : null;
    const label = geo.locationLabel?.trim() ? trunc(geo.locationLabel.trim(), 160) : `GPS ${lat.toFixed(4)}, ${lng.toFixed(4)}`;
    if (prefix === 'checkIn') {
      return {
        checkInLat: lat,
        checkInLng: lng,
        checkInAccuracyM: acc,
        checkInLocationLabel: label,
        checkInAddress: geo.address?.trim() ? trunc(geo.address.trim(), 280) : null,
        checkInCapturedAt: geo.capturedAt ? trunc(geo.capturedAt, 40) : new Date().toISOString(),
      };
    }
    return {
      checkOutLat: lat,
      checkOutLng: lng,
      checkOutAccuracyM: acc,
      checkOutLocationLabel: label,
    };
  };

  if (entry.attendanceId) {
    const attRef = doc(db, 'events', event.id, 'attendance', entry.attendanceId);
    const inGeoFields = buildGeoFields('checkIn', entry.checkInGeo);
    const outGeoFields = buildGeoFields('checkOut', entry.checkOutGeo);
    const updatePayload: Record<string, any> = {
      status: entry.status,
      checkInTime: trunc(entry.checkInTime || '', 16),
      checkOutTime: entry.checkOutTime?.trim() ? trunc(entry.checkOutTime, 16) : null,
      notes: entry.notes?.trim() ? trunc(entry.notes, 400) : null,
      recordedBy: u.uid,
      recordedByName: trunc(currentUser.name, 120),
      updatedAt: serverTimestamp(),
      ...inGeoFields,
      ...outGeoFields,
    };
    try {
      await updateDoc(attRef, updatePayload);
      await logAuditFs(currentUser, 'UPDATE_ATTENDANCE', 'event_attendance', entry.attendanceId, {
        eventId: event.id,
        eventDay: entry.eventDay,
        memberName: entry.memberName,
        status: entry.status,
        checkInTime: updatePayload.checkInTime,
        checkInLocationLabel: (inGeoFields as any).checkInLocationLabel || null,
        checkOutLocationLabel: (outGeoFields as any).checkOutLocationLabel || null,
      });
      return {
        id: entry.attendanceId,
        eventId: event.id,
        eventDay: entry.eventDay,
        attendanceDate: trunc(entry.attendanceDate, 20),
        memberName: trunc(entry.memberName, 120),
        roleInEvent: trunc(entry.roleInEvent || 'Field Executive', 100),
        status: entry.status,
        checkInTime: updatePayload.checkInTime,
        checkOutTime: updatePayload.checkOutTime,
        ...inGeoFields,
        ...outGeoFields,
        notes: updatePayload.notes,
        recordedBy: u.uid,
        recordedByName: trunc(currentUser.name, 120),
        isDemo: Boolean(event.isDemo),
        updatedAt: new Date().toISOString(),
      };
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `events/${event.id}/attendance/${entry.attendanceId}`);
    }
  }

  const id = makeId('att');
  const inGeoFields = buildGeoFields('checkIn', entry.checkInGeo);
  const outGeoFields = buildGeoFields('checkOut', entry.checkOutGeo);
  const createPayload = {
    eventId: event.id,
    eventDay: entry.eventDay,
    attendanceDate: trunc(entry.attendanceDate, 20),
    memberName: trunc(entry.memberName, 120),
    roleInEvent: trunc(entry.roleInEvent || 'Field Executive', 100),
    status: entry.status,
    checkInTime: trunc(entry.checkInTime || '', 16),
    checkOutTime: entry.checkOutTime?.trim() ? trunc(entry.checkOutTime, 16) : null,
    checkInLat: null,
    checkInLng: null,
    checkInAccuracyM: null,
    checkInLocationLabel: null,
    checkInAddress: null,
    checkInCapturedAt: null,
    checkOutLat: null,
    checkOutLng: null,
    checkOutAccuracyM: null,
    checkOutLocationLabel: null,
    ...inGeoFields,
    ...outGeoFields,
    notes: entry.notes?.trim() ? trunc(entry.notes, 400) : null,
    recordedBy: u.uid,
    recordedByName: trunc(currentUser.name, 120),
    isDemo: Boolean(event.isDemo),
    createdBy: u.uid,
    authorizedUids,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'events', event.id, 'attendance', id), createPayload);
    await logAuditFs(currentUser, 'RECORD_ATTENDANCE', 'event_attendance', id, {
      eventId: event.id,
      eventDay: entry.eventDay,
      memberName: createPayload.memberName,
      status: entry.status,
      checkInTime: createPayload.checkInTime,
      checkInLocationLabel: createPayload.checkInLocationLabel,
    });
    return {
      ...(createPayload as any),
      id,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `events/${event.id}/attendance/${id}`);
  }
}

// ---------------- 10-STEP AI EVENT REPORT & EMAIL WORKFLOW ----------------

export async function getEmailSettingsFs(): Promise<typeof DEFAULT_EMAIL_SETTINGS> {
  try {
    const snap = await getDoc(doc(db, 'settings', 'email_automation'));
    if (!snap.exists()) return { ...DEFAULT_EMAIL_SETTINGS };
    const d = snap.data();
    return {
      recipients: Array.isArray(d.recipients) ? d.recipients : DEFAULT_EMAIL_SETTINGS.recipients,
      ccRecipients: Array.isArray(d.ccRecipients) ? d.ccRecipients : [],
      autoSendOnComplete: d.autoSendOnComplete !== false,
      senderDisplayName: d.senderDisplayName || DEFAULT_EMAIL_SETTINGS.senderDisplayName,
      subjectTemplate: d.subjectTemplate || DEFAULT_EMAIL_SETTINGS.subjectTemplate,
      includePdfAttachment: d.includePdfAttachment !== false,
      customGreeting: d.customGreeting || DEFAULT_EMAIL_SETTINGS.customGreeting,
      customClosing: d.customClosing || DEFAULT_EMAIL_SETTINGS.customClosing,
    };
  } catch {
    return { ...DEFAULT_EMAIL_SETTINGS };
  }
}

export async function saveEmailSettingsFs(currentUser: DbUser, value: typeof DEFAULT_EMAIL_SETTINGS) {
  const u = requireCurrentUser();
  try {
    await setDoc(doc(db, 'settings', 'email_automation'), {
      recipients: (value.recipients || []).slice(0, 25).map((r) => trunc(r, 200)),
      ccRecipients: (value.ccRecipients || []).slice(0, 25).map((r) => trunc(r, 200)),
      autoSendOnComplete: Boolean(value.autoSendOnComplete),
      senderDisplayName: trunc(value.senderDisplayName || DEFAULT_EMAIL_SETTINGS.senderDisplayName, 120),
      subjectTemplate: trunc(value.subjectTemplate || DEFAULT_EMAIL_SETTINGS.subjectTemplate, 200),
      includePdfAttachment: Boolean(value.includePdfAttachment),
      customGreeting: trunc(value.customGreeting || DEFAULT_EMAIL_SETTINGS.customGreeting, 500),
      customClosing: trunc(value.customClosing || DEFAULT_EMAIL_SETTINGS.customClosing, 500),
      updatedBy: u.uid,
      updatedAt: serverTimestamp(),
    });
    await logAuditFs(currentUser, 'UPDATE_EMAIL_SETTINGS', 'settings', 'email_automation');
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'settings/email_automation');
  }
}

export async function runEventReportWorkflowFs(
  eventId: string,
  currentUser: DbUser,
  options: { autoEmail?: boolean } = {}
) {
  requireCurrentUser();
  const bundle = await getEventBundleFs(eventId, currentUser);
  if (!bundle) {
    throw new Error('Event not found — it may have been deleted or refreshed.');
  }
  const emailCfg = await getEmailSettingsFs();
  const nextVersion = (bundle.reports[0]?.reportVersion ?? 0) + 1;
  const shouldAutoEmail = options.autoEmail ?? emailCfg.autoSendOnComplete;

  const aiResp = await apiFetch<{
    modelVersion: string;
    aiResult: any;
    mediaUpdates: { id: string; aiAnalysis: any }[];
    missingFlags: string[];
    emailSubject: string;
    emailBody: string;
    sendResult: any;
  }>('/api/ai/event-report', {
    method: 'POST',
    body: JSON.stringify({
      event: bundle.event,
      teamMembers: bundle.teamMembers,
      attendance: bundle.attendance,
      products: bundle.products,
      feedback: bundle.feedback,
      sales: bundle.sales,
      trials: bundle.trials,
      leads: bundle.leads,
      competitors: bundle.competitors,
      media: bundle.media,
      nextVersion,
      emailSettings: emailCfg,
      autoEmail: shouldAutoEmail,
    }),
  });

  const u = requireCurrentUser();
  const authorizedUids = await getTeamAuthorizedUids(u.uid);

  // Update photo analyses if computed
  for (const upd of aiResp.mediaUpdates || []) {
    try {
      await updateDoc(doc(db, 'event_media', upd.id), {
        aiAnalysis: upd.aiAnalysis,
        updatedAt: serverTimestamp(),
      });
    } catch {
      // ignore if user cannot update media owned by another
    }
  }

  const safeSummary = trunc(aiResp.aiResult?.summary || 'Analysis completed.', 4000) || 'Analysis completed.';
  const safeModelVersion = trunc(aiResp.modelVersion || 'gemini-4-hydrogen', 80) || 'gemini-4-hydrogen';
  const safeMissingFlags = (Array.isArray(aiResp.missingFlags) ? aiResp.missingFlags : [])
    .map((f) => trunc(f, 300))
    .filter(Boolean)
    .slice(0, 20);
  const safeSubject =
    trunc(aiResp.emailSubject || `Sids Farm BTL Intelligence Report – ${bundle.event.name || bundle.event.eventCode}`, 240) ||
    'Sids Farm BTL Intelligence Report';
  const safeBody = trunc(aiResp.emailBody || safeSummary, 12000) || safeSummary;

  // Save AI analysis
  const analysisId = makeId('ai');
  try {
    await setDoc(doc(db, 'ai_analyses', analysisId), {
      eventId,
      eventCode: trunc(bundle.event.eventCode, 64),
      eventName: trunc(bundle.event.name, 200),
      analysisType: 'EVENT',
      modelVersion: safeModelVersion,
      summary: safeSummary,
      customerIntelligence: toPlainMap(aiResp.aiResult?.customerIntelligence),
      productIntelligence: toPlainMap(aiResp.aiResult?.productIntelligence),
      locationIntelligence: toPlainMap(aiResp.aiResult?.locationIntelligence),
      competitorIntelligence: toPlainMap(aiResp.aiResult?.competitorIntelligence),
      marketingIntelligence: toPlainMap(aiResp.aiResult?.marketingIntelligence),
      missingDataFlags: safeMissingFlags,
      isDemo: Boolean(bundle.event.isDemo),
      createdBy: u.uid,
      authorizedUids,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `ai_analyses/${analysisId}`);
  }

  // Save Event Report
  const reportId = makeId('rep');
  const sendResult = aiResp.sendResult;
  const finalStatus =
    shouldAutoEmail && sendResult
      ? sendResult.success
        ? 'EMAILED'
        : sendResult.status === 'PENDING_AUTH'
          ? 'GENERATED'
          : 'FAILED'
      : 'GENERATED';

  try {
    await setDoc(doc(db, 'event_reports', reportId), {
      eventId,
      eventCode: trunc(bundle.event.eventCode, 64),
      eventName: trunc(bundle.event.name, 200),
      aiAnalysisId: analysisId,
      reportVersion: nextVersion,
      idempotencyKey: trunc(`report-${eventId}-v${nextVersion}-${Date.now()}`, 128),
      title: safeSubject,
      reportData: toPlainMap(aiResp.aiResult, { summary: safeSummary, missingDataFlags: safeMissingFlags }),
      emailSubject: safeSubject,
      emailBody: safeBody,
      status: finalStatus,
      generatedBy: u.uid,
      isDemo: Boolean(bundle.event.isDemo),
      createdBy: u.uid,
      authorizedUids,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await updateDoc(doc(db, 'events', eventId), {
      reportStatus: finalStatus,
      updatedAt: serverTimestamp(),
    });

    const nid1 = makeId('notif');
    await setDoc(doc(db, 'notifications', nid1), {
      targetRole: 'Leadership Team',
      eventId,
      type: 'AI_REPORT_GENERATED',
      title: trunc(`AI Intelligence Report Ready — ${bundle.event.eventCode}`, 200),
      message: trunc(
        `Report v${nextVersion} generated for ${bundle.event.name}.${
          safeMissingFlags.length > 0 ? ` (${safeMissingFlags.length} missing data note(s))` : ''
        }`,
        1000
      ),
      severity: safeMissingFlags.length > 0 ? 'warning' : 'success',
      isRead: false,
      isDemo: Boolean(bundle.event.isDemo),
      createdBy: u.uid,
      authorizedUids,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    if (shouldAutoEmail && sendResult) {
      const logId = makeId('email');
      await setDoc(doc(db, 'email_logs', logId), {
        reportId,
        eventId,
        eventCode: trunc(bundle.event.eventCode, 64),
        recipients: (emailCfg.recipients || []).slice(0, 25).map((r) => trunc(r, 200)),
        ccRecipients: (emailCfg.ccRecipients || []).slice(0, 25).map((r) => trunc(r, 200)),
        subject: safeSubject,
        deliveryStatus: sendResult.status,
        provider: trunc(sendResult.provider || 'none', 40) || 'none',
        failureReason: sendResult.error ? trunc(sendResult.error, 1000) : null,
        idempotencyKey: trunc(`email-${reportId}-v${nextVersion}`, 128),
        sentBy: u.uid,
        isDemo: Boolean(bundle.event.isDemo),
        createdBy: u.uid,
        authorizedUids,
        sentAt: serverTimestamp(),
      });
    }

    await logAuditFs(currentUser, 'GENERATE_EVENT_REPORT', 'event_report', reportId, {
      eventId,
      version: nextVersion,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `event_reports/${reportId}`);
  }

  if (getGoogleWorkspaceAccessToken()) {
    syncEventDataToDriveFs(eventId, currentUser, { silent: true }).catch(() => {});
  }

  return { reportId, status: finalStatus, sendResult };
}

export async function dispatchReportEmailFs(report: any, currentUser: DbUser) {
  requireCurrentUser();
  const bundle = await getEventBundleFs(report.eventId, currentUser);
  if (!bundle) {
    throw new Error('Event not found — it may have been deleted or refreshed.');
  }
  const emailCfg = await getEmailSettingsFs();
  if (!Array.isArray(emailCfg.recipients) || emailCfg.recipients.length === 0) {
    return {
      recipients: [] as string[],
      sendResult: {
        success: false,
        status: 'PENDING_AUTH',
        provider: 'none',
        error: 'No leadership email recipients configured yet. Add recipients under Reports & Email → Automation Settings, or open your Mail App.',
      },
    };
  }

  const res = await apiFetch<{ sendResult: any }>('/api/reports/send-email', {
    method: 'POST',
    body: JSON.stringify({
      to: emailCfg.recipients,
      cc: emailCfg.ccRecipients,
      subject: report.emailSubject,
      bodyText: report.emailBody,
      senderName: emailCfg.senderDisplayName,
      includePdfAttachment: emailCfg.includePdfAttachment,
      event: bundle.event,
      sales: bundle.sales,
      feedback: bundle.feedback,
      competitors: bundle.competitors,
      trials: bundle.trials,
      leadsCount: bundle.leads.length,
      reportData: report.reportData,
      reportVersion: report.reportVersion,
    }),
  });

  const u = requireCurrentUser();
  const sendResult = res.sendResult;
  const authorizedUids = await getTeamAuthorizedUids(u.uid);
  const logId = makeId('email');

  try {
    await setDoc(doc(db, 'email_logs', logId), {
      reportId: report.id,
      eventId: report.eventId,
      eventCode: trunc(bundle.event.eventCode, 64),
      recipients: (emailCfg.recipients || []).slice(0, 25).map((r) => trunc(r, 200)),
      ccRecipients: (emailCfg.ccRecipients || []).slice(0, 25).map((r) => trunc(r, 200)),
      subject: trunc(report.emailSubject, 240),
      deliveryStatus: sendResult.status,
      provider: trunc(sendResult.provider || 'none', 40),
      failureReason: sendResult.error ? trunc(sendResult.error, 1000) : null,
      idempotencyKey: trunc(`email-${report.id}-${Date.now()}`, 128),
      sentBy: u.uid,
      isDemo: Boolean(bundle.event.isDemo),
      createdBy: u.uid,
      authorizedUids,
      sentAt: serverTimestamp(),
    });

    if (sendResult.success) {
      await updateDoc(doc(db, 'event_reports', report.id), {
        status: 'EMAILED',
        updatedAt: serverTimestamp(),
      });
      await updateDoc(doc(db, 'events', report.eventId), {
        reportStatus: 'EMAILED',
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `email_logs/${logId}`);
  }

  return { recipients: emailCfg.recipients || [], sendResult };
}

// ---------------- MEDIA GALLERY ----------------

export async function listMediaFs(): Promise<MediaItem[]> {
  const [mediaRows, eventRows] = await Promise.all([queryScoped<any>('event_media'), queryScoped<any>('events')]);
  const evMap = new Map(eventRows.map((e) => [e.id, e]));
  return mediaRows
    .filter((m) => Boolean(m.eventId && evMap.has(m.eventId)))
    .map((m) => {
      const ev = evMap.get(m.eventId);
      return {
        ...m,
        eventName: ev?.name || 'Event',
        eventCode: ev?.eventCode || '',
        eventLocation: ev?.location || '',
        uploadedAt: toIso(m.uploadedAt),
      } as MediaItem;
    })
    .sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt));
}

/**
 * Executes an asynchronous function with exponential backoff and jitter.
 * Designed to seamlessly survive intermittent network dropouts, HTTP 5xx glitches,
 * or transient permission sync latency.
 */
export async function withExponentialBackoff<T>(
  fn: (attempt: number) => Promise<T>,
  options: {
    maxRetries?: number;
    initialDelayMs?: number;
    maxDelayMs?: number;
    factor?: number;
    onRetry?: (attempt: number, delayMs: number, error: any) => void;
  } = {}
): Promise<T> {
  const {
    maxRetries = 3,
    initialDelayMs = 600,
    maxDelayMs = 6000,
    factor = 2,
    onRetry,
  } = options;

  let attempt = 0;
  while (true) {
    try {
      return await fn(attempt);
    } catch (err: any) {
      attempt++;
      if (attempt > maxRetries) {
        throw err;
      }
      const rawDelay = initialDelayMs * Math.pow(factor, attempt - 1);
      const jitter = Math.random() * 200;
      const delay = Math.min(rawDelay + jitter, maxDelayMs);
      onRetry?.(attempt, delay, err);
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
}

export async function saveUploadedMediaFs(
  currentUser: DbUser,
  event: BtlEvent,
  uploadedFiles: {
    eventDay?: string | null;
    mediaType: 'image' | 'video' | 'document';
    category: string;
    fileName: string;
    mimeType: string;
    fileUrl: string;
    fileSize: number;
    driveFileId?: string | null;
    driveWebViewLink?: string | null;
    driveFolderId?: string | null;
    driveOwnerEmail?: string | null;
    driveSyncedAt?: string | null;
    aiAnalysis?: any;
  }[],
  onProgress?: (savedCount: number, total: number, retryNotice?: string) => void
): Promise<MediaItem[]> {
  const authUser = auth.currentUser;
  const effectiveUid = authUser?.uid || currentUser.uid;
  const effectiveName = authUser?.displayName || currentUser.name || 'Marketing Executive';

  // Ensure effectiveUid is included and clamp authorizedUids to max 25 to strictly comply with rules
  const rawUids = await getTeamAuthorizedUids(effectiveUid);
  const uidsSet = new Set<string>([
    effectiveUid,
    ...rawUids.filter((x) => typeof x === 'string' && x.length > 0 && x.length <= 128),
  ]);
  const authorizedUids = Array.from(uidsSet).slice(0, 25);

  const savedItems: MediaItem[] = [];
  for (let idx = 0; idx < uploadedFiles.length; idx++) {
    const f = uploadedFiles[idx];
    const id = makeId('med');
    const docData = {
      eventId: event.id,
      eventDay: f.eventDay ? trunc(f.eventDay, 20) : null,
      mediaType: f.mediaType,
      category: trunc(f.category, 80),
      fileName: trunc(f.fileName, 240),
      mimeType: trunc(f.mimeType, 100),
      fileUrl: trunc(f.fileUrl, 500),
      fileSize: Math.max(0, Number(f.fileSize || 0)),
      driveFileId: f.driveFileId ? trunc(f.driveFileId, 200) : null,
      driveWebViewLink: f.driveWebViewLink ? trunc(f.driveWebViewLink, 600) : null,
      driveFolderId: f.driveFolderId ? trunc(f.driveFolderId, 200) : null,
      driveOwnerEmail: f.driveOwnerEmail ? trunc(f.driveOwnerEmail, 200) : null,
      driveSyncedAt: f.driveSyncedAt ? trunc(f.driveSyncedAt, 60) : null,
      uploadedBy: effectiveUid,
      uploadedByName: trunc(effectiveName, 120),
      aiAnalysis: f.aiAnalysis || null,
      isDemo: Boolean(event.isDemo),
      createdBy: effectiveUid,
      authorizedUids,
      uploadedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    try {
      // Exponential backoff retry mechanism for Firestore document persistence
      await withExponentialBackoff(
        async () => {
          await setDoc(doc(db, 'event_media', id), docData);
        },
        {
          maxRetries: 3,
          initialDelayMs: 600,
          onRetry: (attempt, delayMs, err) => {
            // Proactively refresh auth token on retry to ensure fresh claims and resolve transient token staleness
            auth.currentUser?.getIdToken(true).catch(() => {});
            console.warn(
              `Transient media save error for ${f.fileName} (attempt ${attempt}/3). Retrying in ${Math.round(
                delayMs
              )}ms...`,
              err?.message
            );
            onProgress?.(savedItems.length, uploadedFiles.length, `Retrying record save (${attempt}/3)...`);
          },
        }
      );

      savedItems.push({
        id,
        eventId: event.id,
        eventDay: docData.eventDay,
        mediaType: f.mediaType,
        category: docData.category,
        fileName: docData.fileName,
        mimeType: docData.mimeType,
        fileUrl: docData.fileUrl,
        fileSize: docData.fileSize,
        driveFileId: docData.driveFileId,
        driveWebViewLink: docData.driveWebViewLink,
        driveFolderId: docData.driveFolderId,
        driveOwnerEmail: docData.driveOwnerEmail,
        driveSyncedAt: docData.driveSyncedAt,
        uploadedByName: docData.uploadedByName,
        aiAnalysis: docData.aiAnalysis,
        uploadedAt: new Date().toISOString(),
        eventName: event.name,
        eventCode: event.eventCode,
        eventLocation: event.location,
      });
      onProgress?.(savedItems.length, uploadedFiles.length);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `event_media/${id}`);
    }
  }

  await logAuditFs(currentUser, 'UPLOAD_MEDIA', 'event_media', event.id, { count: uploadedFiles.length });
  return savedItems;
}

async function fetchImageUrlAsBase64(fileUrl: string): Promise<{ base64: string; mimeType: string } | null> {
  if (typeof window === 'undefined' || !fileUrl) return null;
  try {
    const resp = await fetch(fileUrl);
    if (!resp.ok) return null;
    const blob = await resp.blob();
    const base64 = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Failed to read image blob.'));
      reader.readAsDataURL(blob);
    });
    return { base64, mimeType: blob.type || 'image/jpeg' };
  } catch {
    return null;
  }
}

export async function analyzeMediaItemFs(item: MediaItem) {
  let res: { aiAnalysis: any };
  try {
    res = await apiFetch<{ aiAnalysis: any }>('/api/media/analyze', {
      method: 'POST',
      body: JSON.stringify({
        fileUrl: item.fileUrl,
        driveFileId: item.driveFileId || null,
        mimeType: item.mimeType,
        eventName: item.eventName || 'BTL Event',
        category: 'Community Activation',
        venueName: item.eventLocation || 'Field Venue',
        mediaCategory: item.category,
      }),
    });
  } catch (err: any) {
    const msg = String(err?.message || '');
    if (/not found on storage/i.test(msg) && item.fileUrl) {
      const fallback = await fetchImageUrlAsBase64(item.fileUrl);
      if (!fallback?.base64) throw err;
      res = await apiFetch<{ aiAnalysis: any }>('/api/media/analyze', {
        method: 'POST',
        body: JSON.stringify({
          fileUrl: item.fileUrl,
          driveFileId: item.driveFileId || null,
          imageBase64: fallback.base64,
          mimeType: fallback.mimeType || item.mimeType || 'image/jpeg',
          eventName: item.eventName || 'BTL Event',
          category: 'Community Activation',
          venueName: item.eventLocation || 'Field Venue',
          mediaCategory: item.category,
        }),
      });
    } else {
      throw err;
    }
  }
  try {
    await updateDoc(doc(db, 'event_media', item.id), {
      aiAnalysis: res.aiAnalysis,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `event_media/${item.id}`);
  }
  return res.aiAnalysis;
}

export async function analyzePendingMediaBatchFs(
  items: MediaItem[],
  onProgress?: (completed: number, total: number) => void
): Promise<{ analyzedCount: number; failedCount: number; errors: string[] }> {
  const pending = items.filter((m) => m.mediaType === 'image' && (!m.aiAnalysis || !m.aiAnalysis.summary));
  if (pending.length === 0) {
    return { analyzedCount: 0, failedCount: 0, errors: [] };
  }

  let completed = 0;
  let analyzedCount = 0;
  let failedCount = 0;
  const errors: string[] = [];
  const CHUNK_SIZE = 5;

  onProgress?.(0, pending.length);

  for (let start = 0; start < pending.length; start += CHUNK_SIZE) {
    const chunk = pending.slice(start, start + CHUNK_SIZE);
    try {
      const batchResp = await apiFetch<{
        results: { id: string; aiAnalysis: any; error: string | null }[];
      }>('/api/media/analyze-batch', {
        method: 'POST',
        body: JSON.stringify({
          items: chunk.map((target) => ({
            id: target.id,
            fileUrl: target.fileUrl,
            driveFileId: target.driveFileId || null,
            mimeType: target.mimeType,
            fileName: target.fileName,
            eventName: target.eventName || 'BTL Event',
            category: 'Community Activation',
            venueName: target.eventLocation || 'Field Venue',
            mediaCategory: target.category,
          })),
        }),
      });

      const retryMissingItems: MediaItem[] = [];
      for (const row of batchResp.results || []) {
        const target = chunk.find((c) => c.id === row.id);
        if (!target) continue;
        if (row.aiAnalysis) {
          try {
            await updateDoc(doc(db, 'event_media', target.id), {
              aiAnalysis: row.aiAnalysis,
              updatedAt: serverTimestamp(),
            });
            analyzedCount += 1;
          } catch (err: any) {
            failedCount += 1;
            errors.push(`${target.fileName || target.category}: ${String(err?.message || 'Failed to save AI analysis')}`);
          }
        } else if (row.error && /not found on storage/i.test(row.error) && target.fileUrl) {
          retryMissingItems.push(target);
        } else {
          failedCount += 1;
          errors.push(`${target.fileName || target.category}: ${row.error || 'AI analysis failed'}`);
        }
      }

      if (retryMissingItems.length > 0) {
        const withBase64 = await Promise.all(
          retryMissingItems.map(async (target) => {
            const fallback = await fetchImageUrlAsBase64(target.fileUrl);
            return { target, fallback };
          })
        );
        const validFallbacks = withBase64.filter((x) => Boolean(x.fallback?.base64));
        if (validFallbacks.length > 0) {
          const fallbackResp = await apiFetch<{
            results: { id: string; aiAnalysis: any; error: string | null }[];
          }>('/api/media/analyze-batch', {
            method: 'POST',
            body: JSON.stringify({
              items: validFallbacks.map(({ target, fallback }) => ({
                id: target.id,
                fileUrl: target.fileUrl,
                driveFileId: target.driveFileId || null,
                imageBase64: fallback!.base64,
                mimeType: fallback!.mimeType || target.mimeType || 'image/jpeg',
                fileName: target.fileName,
                eventName: target.eventName || 'BTL Event',
                category: 'Community Activation',
                venueName: target.eventLocation || 'Field Venue',
                mediaCategory: target.category,
              })),
            }),
          });
          for (const row of fallbackResp.results || []) {
            const target = validFallbacks.find((v) => v.target.id === row.id)?.target;
            if (!target) continue;
            if (row.aiAnalysis) {
              await updateDoc(doc(db, 'event_media', target.id), {
                aiAnalysis: row.aiAnalysis,
                updatedAt: serverTimestamp(),
              });
              analyzedCount += 1;
            } else {
              failedCount += 1;
              errors.push(`${target.fileName || target.category}: ${row.error || 'AI analysis failed'}`);
            }
          }
        }
        for (const missing of withBase64.filter((x) => !x.fallback?.base64)) {
          failedCount += 1;
          errors.push(`${missing.target.fileName || missing.target.category}: Image file not found on storage.`);
        }
      }
    } catch (err: any) {
      const msg = String(err?.message || 'Batch AI analysis failed');
      failedCount += chunk.length;
      errors.push(msg);
      if (/quota|429/i.test(msg)) {
        const remaining = pending.length - (start + chunk.length);
        if (remaining > 0) failedCount += remaining;
        onProgress?.(pending.length, pending.length);
        break;
      }
    }

    completed += chunk.length;
    onProgress?.(completed, pending.length);
  }

  return { analyzedCount, failedCount, errors };
}

// ---------------- CUSTOMER FEEDBACK ----------------

export async function getPrivateContactFs(
  colName: 'customer_feedback' | 'farm_visit_coupons' | 'app_recharges' | 'leads',
  docId: string
): Promise<string | null> {
  if (!docId) return null;
  try {
    const snap = await getDoc(doc(db, colName, docId, 'private', 'contact'));
    if (!snap.exists()) return null;
    const val = String((snap.data() as any)?.contactValue || '').trim();
    return val || null;
  } catch {
    return null;
  }
}

export async function getPrivateContactsMapFs(
  colName: 'customer_feedback' | 'farm_visit_coupons' | 'app_recharges' | 'leads',
  rows: { id: string; contactConsent?: boolean; mobileMasked?: string | null; createdBy?: string | null; recordedBy?: string | null }[],
  currentUser?: DbUser
): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  const u = auth.currentUser;
  if (!u || rows.length === 0) return map;
  const canReadAllContacts =
    isBootstrapUser(u) ||
    cachedUserIsFullTimer ||
    (currentUser ? isUserFullTimerOrLeader(currentUser) : false);

  const targets = rows
    .filter((r) => {
      const hasPrivateDoc =
        colName === 'farm_visit_coupons'
          ? Boolean(r.mobileMasked || r.contactConsent)
          : Boolean(r.contactConsent || r.mobileMasked);
      const isCreator = r.createdBy === u.uid || r.recordedBy === u.uid;
      return Boolean(r.id && hasPrivateDoc && (canReadAllContacts || isCreator));
    })
    .slice(0, 200);

  if (targets.length === 0) return map;

  const entries = await Promise.all(
    targets.map(async (r) => {
      const val = await getPrivateContactFs(colName, r.id);
      return [r.id, val] as const;
    })
  );
  for (const [id, val] of entries) {
    if (val) map.set(id, val);
  }
  return map;
}

export async function getFeedbackContactFs(feedbackId: string): Promise<string | null> {
  return getPrivateContactFs('customer_feedback', feedbackId);
}

export async function getFeedbackContactsMapFs(
  feedbackRows: { id: string; contactConsent?: boolean; createdBy?: string | null }[],
  currentUser?: DbUser
): Promise<Map<string, string>> {
  return getPrivateContactsMapFs('customer_feedback', feedbackRows, currentUser);
}

export async function listFeedbackFs(): Promise<FeedbackItem[]> {
  const [fbRows, eventRows] = await Promise.all([queryScoped<any>('customer_feedback'), queryScoped<any>('events')]);
  const evMap = new Map(eventRows.map((e) => [e.id, e]));
  const validRows = fbRows.filter((f) => Boolean(f.eventId && evMap.has(f.eventId)));
  const contactsMap = await getFeedbackContactsMapFs(validRows);
  return validRows
    .map((f) => {
      const ev = evMap.get(f.eventId);
      return {
        ...f,
        customerContact: contactsMap.get(f.id) || null,
        eventName: ev?.name || '',
        eventCode: ev?.eventCode || '',
        createdAt: toIso(f.createdAt),
      } as FeedbackItem & { createdAt: string };
    })
    .sort((a: any, b: any) => b.createdAt.localeCompare(a.createdAt));
}

export async function createFeedbackFs(currentUser: DbUser, b: any) {
  const u = requireCurrentUser();
  const id = makeId('fb');
  const authorizedUids = await getTeamAuthorizedUids(u.uid);
  const year = String(b.feedbackDate || '2026').slice(0, 4);
  const rand = Math.floor(100 + Math.random() * 899);
  const code = `FB-${year}-${rand}-${id.slice(-3).toUpperCase()}`;
  const cleanContact = b.customerContact ? String(b.customerContact).trim() : '';
  const consent = Boolean(b.contactConsent || cleanContact.length > 0);

  try {
    await setDoc(doc(db, 'customer_feedback', id), {
      feedbackCode: code,
      eventId: b.eventId,
      customerName: b.customerName ? trunc(b.customerName, 120) : null,
      contactConsent: consent,
      location: trunc(b.location || '', 160),
      product: trunc(b.product, 160),
      feedbackDate: trunc(b.feedbackDate || getTodayIsoLocal(), 20),
      category: trunc(b.category, 80),
      feedbackText: trunc(b.feedbackText, 2000),
      sentiment: b.sentiment,
      severity: b.severity || 'Low',
      followUpRequired: Boolean(b.followUpRequired),
      assignedMemberName: trunc(b.assignedMemberName || currentUser.name, 120),
      resolutionStatus: b.followUpRequired ? 'Open' : 'Closed',
      resolutionNotes: b.resolutionNotes ? trunc(b.resolutionNotes, 1000) : null,
      isDemo: false,
      createdBy: u.uid,
      authorizedUids,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    if (consent && cleanContact.length > 0) {
      await setDoc(doc(db, 'customer_feedback', id, 'private', 'contact'), {
        ownerUid: u.uid,
        contactValue: trunc(cleanContact, 160),
        contactConsent: true,
        createdAt: serverTimestamp(),
      });
    }

    if (b.sentiment === 'Negative' || b.severity === 'High' || b.severity === 'Critical') {
      const nid = makeId('notif');
      await setDoc(doc(db, 'notifications', nid), {
        targetRole: 'Team Leader',
        eventId: b.eventId,
        type: b.severity === 'Critical' || b.severity === 'High' ? 'HIGH_SEVERITY_COMPLAINT' : 'NEGATIVE_FEEDBACK',
        title: trunc(`${b.severity} ${b.sentiment} Feedback — ${b.product}`, 200),
        message: trunc(`${code} (${b.category}): "${String(b.feedbackText).slice(0, 120)}"`, 1000),
        severity: b.severity === 'Critical' || b.severity === 'High' ? 'critical' : 'warning',
        isRead: false,
        isDemo: false,
        createdBy: u.uid,
        authorizedUids,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await logAuditFs(currentUser, 'CREATE_FEEDBACK', 'customer_feedback', id, { code });

    // Milestone detection for Leadership Team toast alerts
    try {
      const [evSnap, allFb] = await Promise.all([
        getDoc(doc(db, 'events', b.eventId)).catch(() => null),
        queryScoped<any>('customer_feedback').catch(() => []),
      ]);
      const evData = evSnap && evSnap.exists() ? (evSnap.data() as any) : null;
      const eventName = evData?.name || 'Active BTL Event';
      const eventCode = evData?.eventCode || b.eventId;
      const isIntern =
        (currentUser.memberTier || (isUserFullTimerOrLeader(currentUser) ? 'Full-Timer' : 'Intern')) ===
        'Intern';
      const actorNameLower = String(currentUser.name || '').trim().toLowerCase();

      const mergedFb = allFb.some((f) => f.id === id)
        ? allFb
        : [
            ...allFb,
            {
              id,
              eventId: b.eventId,
              createdBy: u.uid,
              assignedMemberName: currentUser.name,
              sentiment: b.sentiment,
            },
          ];

      const eventFb = mergedFb.filter((f) => f.eventId === b.eventId);
      const memberEventFb = eventFb.filter(
        (f) =>
          f.createdBy === u.uid ||
          (actorNameLower && String(f.assignedMemberName || '').trim().toLowerCase() === actorNameLower)
      );

      const internThresholds = [5, 10, 15, 25, 40, 50, 75, 100];
      const eventThresholds = [10, 25, 50, 100];

      if (isIntern && internThresholds.includes(memberEventFb.length)) {
        const posCount = memberEventFb.filter((f) => f.sentiment === 'Positive').length;
        const posPct = Math.round((posCount / memberEventFb.length) * 100);
        const mid = makeId('notif');
        await setDoc(doc(db, 'notifications', mid), {
          targetRole: 'Leadership Team',
          eventId: b.eventId,
          type: 'MILESTONE_INTERN_FEEDBACK_VOLUME',
          title: trunc(`Intern Feedback Milestone: ${memberEventFb.length} Logged — ${currentUser.name}`, 200),
          message: trunc(
            `Intern ${currentUser.name} collected ${memberEventFb.length} customer feedback entries (${posPct}% positive) at ${eventName} (${eventCode}).`,
            1000
          ),
          severity: 'success',
          isRead: false,
          isDemo: false,
          createdBy: u.uid,
          authorizedUids,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else if (eventThresholds.includes(eventFb.length)) {
        const mid = makeId('notif');
        await setDoc(doc(db, 'notifications', mid), {
          targetRole: 'Leadership Team',
          eventId: b.eventId,
          type: 'MILESTONE_EVENT_FEEDBACK_VOLUME',
          title: trunc(`Feedback Volume Milestone: ${eventFb.length} Responses — ${eventCode}`, 200),
          message: trunc(
            `${eventName} reached ${eventFb.length} consumer feedback entries (latest collected by ${currentUser.name}).`,
            1000
          ),
          severity: 'success',
          isRead: false,
          isDemo: false,
          createdBy: u.uid,
          authorizedUids,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch {
      // Never block primary feedback logging if milestone computation encounters a scoped read restriction
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `customer_feedback/${id}`);
  }
}

export async function updateFeedbackResolutionFs(id: string, resolutionStatus: string) {
  try {
    await updateDoc(doc(db, 'customer_feedback', id), {
      resolutionStatus,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `customer_feedback/${id}`);
  }
}

// ---------------- SALES, TRIALS & LEADS ----------------

export async function getSalesAnalyticsFs() {
  const [salesRows, trialRows, leadRows, eventRows, rechargeRows, travelRows] = await Promise.all([
    queryScoped<any>('sales_records'),
    queryScoped<any>('product_trials'),
    queryScoped<any>('leads'),
    queryScoped<any>('events'),
    queryScoped<any>('app_recharges').catch(() => [] as any[]),
    queryScoped<any>('travel_trips').catch(() => [] as any[]),
  ]);

  const rawEvMap = new Map(eventRows.map((e) => [e.id, e]));
  const liveTrials = trialRows.filter((t) => Boolean(t.eventId && rawEvMap.has(t.eventId)));
  const liveLeads = leadRows.filter((l) => Boolean(l.eventId && rawEvMap.has(l.eventId)));
  const liveRecharges = rechargeRows.filter((r) => Boolean(r.eventId && rawEvMap.has(r.eventId)));
  const liveCompletedTrips = travelRows.filter(
    (t) => Boolean(t.eventId && rawEvMap.has(t.eventId)) && t.status === 'COMPLETED'
  );

  const sales: SalesRecord[] = salesRows
    .filter((s) => Boolean(s.eventId && rawEvMap.has(s.eventId)))
    .map((s) => {
      const ev = rawEvMap.get(s.eventId);
      return {
        ...s,
        eventName: ev?.name || '',
        eventCategory: ev?.category || 'Other',
      } as SalesRecord;
    })
    .sort((a, b) => String(b.salesDate || '').localeCompare(String(a.salesDate || '')));

  const effectiveEvents = eventRows.map((e) => ({
    ...e,
    samplesDistributed: computeEventEffectiveSamples(e, sales),
    eventExpenses: resolveEventDirectSpend(e),
  }));
  const evMap = new Map(effectiveEvents.map((e) => [e.id, e]));

  const salesRevenue = sales.reduce((s, r) => s + Number(r.totalRevenue || 0), 0);
  const appRechargeRevenue = liveRecharges.reduce((s, r) => s + Number(r.rechargeAmount || 0), 0);
  const totalRevenue = salesRevenue + appRechargeRevenue;
  const totalUnitsSold = sales
    .filter((r) => r.recordType !== 'sampling')
    .reduce((s, r) => s + Number(r.unitsSold || 0), 0);
  const totalPurchasers = sales
    .filter((r) => r.recordType !== 'sampling')
    .reduce((s, r) => s + Number(r.purchasersCount || 0), 0);
  const totalSamples = effectiveEvents.reduce((s, e) => s + Number(e.samplesDistributed || 0), 0);
  const totalExpenses = effectiveEvents.reduce((s, e) => s + Number(e.eventExpenses || 0), 0);
  const travelAllowanceInr = liveCompletedTrips.reduce((s, t) => s + Number(t.allowanceAmountInr || 0), 0);
  const totalAllInSpend = totalExpenses + travelAllowanceInr;
  const totalTrials = liveTrials.reduce((s, t) => s + Number(t.trialsCount || 0), 0);
  const totalConverted = liveTrials.reduce((s, t) => s + Number(t.convertedCount || 0), 0);

  const channelMap = new Map<string, { channel: string; revenue: number; samples: number; units: number }>();
  for (const e of effectiveEvents) {
    const cur = channelMap.get(e.category) || { channel: e.category, revenue: 0, samples: 0, units: 0 };
    cur.samples += Number(e.samplesDistributed || 0);
    channelMap.set(e.category, cur);
  }
  for (const s of sales) {
    const ch = s.eventCategory || 'Other';
    const cur = channelMap.get(ch) || { channel: ch, revenue: 0, samples: 0, units: 0 };
    cur.revenue += Number(s.totalRevenue || 0);
    if (s.recordType !== 'sampling') {
      cur.units += Number(s.unitsSold || 0);
    }
    channelMap.set(ch, cur);
  }
  for (const r of liveRecharges) {
    const ev = evMap.get(r.eventId);
    const ch = ev?.category || 'Other';
    const cur = channelMap.get(ch) || { channel: ch, revenue: 0, samples: 0, units: 0 };
    cur.revenue += Number(r.rechargeAmount || 0);
    channelMap.set(ch, cur);
  }

  return {
    sales,
    trials: liveTrials,
    leads: liveLeads,
    metrics: {
      totalRevenue,
      salesRevenue,
      appRechargeRevenue,
      totalUnitsSold,
      totalPurchasers,
      totalExpenses,
      travelAllowanceInr,
      totalAllInSpend,
      avgRevenuePerEvent: effectiveEvents.length ? Math.round(totalRevenue / effectiveEvents.length) : 0,
      samplingToPurchaseConversion: totalSamples > 0 ? Number(((totalPurchasers / totalSamples) * 100).toFixed(1)) : 0,
      trialToPurchaseConversion: totalTrials > 0 ? Number(((totalConverted / totalTrials) * 100).toFixed(1)) : 0,
      leadsPerEvent: effectiveEvents.length ? Number((liveLeads.length / effectiveEvents.length).toFixed(1)) : 0,
      eventRoi: totalExpenses > 0 ? Number((((totalRevenue - totalExpenses) / totalExpenses) * 100).toFixed(1)) : null,
      allInRoi: totalAllInSpend > 0 ? Number((((totalRevenue - totalAllInSpend) / totalAllInSpend) * 100).toFixed(1)) : null,
    },
    channelComparison: Array.from(channelMap.values()),
  };
}

export async function createSaleFs(currentUser: DbUser, b: any) {
  const u = requireCurrentUser();
  const id = makeId('sale');
  const authorizedUids = await getTeamAuthorizedUids(u.uid);
  const units = Math.max(0, Number(b.unitsSold || 0));
  const price = Math.max(0, Number(b.unitPrice || 0));
  const discount = Math.max(0, Math.min(100, Number(b.discountPercent || 0)));

  const itemsList = Array.isArray(b.items) && b.items.length > 0
    ? b.items.map((it: any) => {
        const itUnits = Math.max(0, Number(it.unitsSold || 0));
        const itPrice = Math.max(0, Number(it.unitPrice || 0));
        const itDisc = Math.max(0, Math.min(100, Number(it.discountPercent || 0)));
        const itRev = b.recordType === 'sampling' ? 0 : itUnits * itPrice * (1 - itDisc / 100);
        return {
          productName: trunc(it.productName, 160),
          productCategory: trunc(it.productCategory || 'Dairy', 80),
          unitsSold: itUnits,
          unitPrice: itPrice,
          discountPercent: itDisc,
          totalRevenue: itRev,
        };
      })
    : [];

  const totalRevenue = itemsList.length > 0
    ? itemsList.reduce((sum: number, item: any) => sum + item.totalRevenue, 0)
    : (b.recordType === 'sampling' ? 0 : units * price * (1 - discount / 100));

  try {
    await setDoc(doc(db, 'sales_records', id), {
      eventId: b.eventId,
      customerName: b.customerName?.trim() ? trunc(b.customerName, 120) : null,
      productName: itemsList.length > 0 ? trunc(itemsList.map((i: any) => i.productName).join(', '), 160) : trunc(b.productName, 160),
      productCategory: itemsList.length > 0 ? trunc(itemsList[0].productCategory, 80) : trunc(b.productCategory || 'Milk', 80),
      recordType: b.recordType,
      unitsSold: itemsList.length > 0 ? itemsList.reduce((s: number, i: any) => s + i.unitsSold, 0) : units,
      unitPrice: price,
      discountPercent: discount,
      totalRevenue,
      items: itemsList.length > 0 ? itemsList : null,
      purchasersCount: Math.max(0, Number(b.purchasersCount || 1)),
      retailerOrders: Math.max(0, Number(b.retailerOrders || 0)),
      salesDate: trunc(b.salesDate || getTodayIsoLocal(), 20),
      salesLocation: trunc(b.salesLocation || '', 160),
      isDemo: false,
      createdBy: u.uid,
      authorizedUids,
      createdAt: serverTimestamp(),
    });
    await logAuditFs(currentUser, 'CREATE_SALE', 'sales_record', id);

    // Milestone detection for Leadership Team toast alerts
    if (b.recordType !== 'sampling') {
      const newRevenue = units * price;
      try {
        const [evSnap, allSales, existingNotifs] = await Promise.all([
          getDoc(doc(db, 'events', b.eventId)).catch(() => null),
          queryScoped<any>('sales_records').catch(() => []),
          queryScoped<any>('notifications').catch(() => []),
        ]);
        const evData = evSnap && evSnap.exists() ? (evSnap.data() as any) : null;
        const eventName = evData?.name || 'Active BTL Event';
        const eventCode = evData?.eventCode || b.eventId;
        const actorRoleLabel =
          (currentUser.memberTier || (isUserFullTimerOrLeader(currentUser) ? 'Full-Timer' : 'Intern')) ===
          'Intern'
            ? 'Intern'
            : 'Marketing Executive';

        const priorSales = allSales.filter((s) => s.id !== id && Number(s.totalRevenue || 0) > 0);
        const maxPriorSingleSale = priorSales.reduce(
          (mx, s) => Math.max(mx, Number(s.totalRevenue || 0)),
          0
        );

        let firedNewRecord = false;
        if (
          newRevenue > 0 &&
          ((priorSales.length > 0 && newRevenue > maxPriorSingleSale) ||
            (priorSales.length === 0 && newRevenue >= 2000))
        ) {
          firedNewRecord = true;
          const mid = makeId('notif');
          const recordContext =
            maxPriorSingleSale > 0
              ? `surpassing the previous best of INR ${maxPriorSingleSale.toLocaleString('en-IN')}`
              : 'setting the first high-value single-entry benchmark';
          await setDoc(doc(db, 'notifications', mid), {
            targetRole: 'Leadership Team',
            eventId: b.eventId,
            type: 'MILESTONE_NEW_SALES_RECORD',
            title: trunc(`New Sales Record: INR ${newRevenue.toLocaleString('en-IN')} — ${eventCode}`, 200),
            message: trunc(
              `${currentUser.name} (${actorRoleLabel}) logged INR ${newRevenue.toLocaleString('en-IN')} (${units} units of ${b.productName}) at ${eventName}, ${recordContext}.`,
              1000
            ),
            severity: 'success',
            isRead: false,
            isDemo: false,
            createdBy: u.uid,
            authorizedUids,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        // Check cumulative event sales revenue thresholds
        const prevEventRev = allSales
          .filter((s) => s.id !== id && s.eventId === b.eventId)
          .reduce((sum, s) => sum + Number(s.totalRevenue || 0), 0);
        const newEventRev = prevEventRev + newRevenue;
        const revThresholds = [5000, 10000, 25000, 50000, 100000];
        const crossed = revThresholds.filter((t) => prevEventRev < t && newEventRev >= t);
        const highestCrossed = crossed.length > 0 ? crossed[crossed.length - 1] : null;
        if (highestCrossed) {
          const thresholdStr = highestCrossed.toLocaleString('en-IN');
          const alreadyNotified = existingNotifs.some(
            (n) =>
              n.eventId === b.eventId &&
              n.type === 'MILESTONE_EVENT_REVENUE' &&
              String(n.title || '').includes(thresholdStr)
          );
          if (!alreadyNotified) {
            const mid = makeId('notif');
            await setDoc(doc(db, 'notifications', mid), {
              targetRole: 'Leadership Team',
              eventId: b.eventId,
              type: 'MILESTONE_EVENT_REVENUE',
              title: trunc(`Event Revenue Milestone: INR ${thresholdStr}+ — ${eventCode}`, 200),
              message: trunc(
                `${eventName} crossed INR ${newEventRev.toLocaleString('en-IN')} in total sales after ${currentUser.name}'s latest ${b.productName} entry.`,
                1000
              ),
              severity: 'success',
              isRead: false,
              isDemo: false,
              createdBy: u.uid,
              authorizedUids,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        } else if (!firedNewRecord && b.recordType === 'confirmed_order' && units >= 25) {
          const mid = makeId('notif');
          await setDoc(doc(db, 'notifications', mid), {
            targetRole: 'Leadership Team',
            eventId: b.eventId,
            type: 'MILESTONE_CONFIRMED_ORDER',
            title: trunc(`Bulk Order Milestone: ${units} Units — ${eventCode}`, 200),
            message: trunc(
              `${currentUser.name} (${actorRoleLabel}) closed a confirmed order of ${units} units (${b.productName}, INR ${newRevenue.toLocaleString('en-IN')}) at ${eventName}.`,
              1000
            ),
            severity: 'success',
            isRead: false,
            isDemo: false,
            createdBy: u.uid,
            authorizedUids,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      } catch {
        // Non-blocking milestone check
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `sales_records/${id}`);
  }
}

export async function createTrialFs(currentUser: DbUser, b: any) {
  const u = requireCurrentUser();
  const id = makeId('trial');
  const authorizedUids = await getTeamAuthorizedUids(u.uid);
  try {
    await setDoc(doc(db, 'product_trials', id), {
      eventId: b.eventId,
      productName: trunc(b.productName, 160),
      trialsCount: Math.max(0, Number(b.trialsCount || 0)),
      convertedCount: Math.max(0, Number(b.convertedCount || 0)),
      trialDate: trunc(b.trialDate || getTodayIsoLocal(), 20),
      isDemo: false,
      createdBy: u.uid,
      authorizedUids,
      createdAt: serverTimestamp(),
    });
    await logAuditFs(currentUser, 'CREATE_TRIAL', 'product_trial', id);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `product_trials/${id}`);
  }
}

export async function createLeadFs(currentUser: DbUser, b: any) {
  const u = requireCurrentUser();
  const id = makeId('lead');
  const authorizedUids = await getTeamAuthorizedUids(u.uid);
  const cleanPhone = String(b.mobileNumber || b.contactInfo || '').trim();
  const consent = b.contactConsent !== undefined ? Boolean(b.contactConsent) : Boolean(cleanPhone);
  const recorderName = trunc(currentUser.name || u.email || 'Team Member', 120);
  const leadDate = trunc(b.leadDate || getTodayIsoLocal(), 20);
  try {
    await setDoc(doc(db, 'leads', id), {
      eventId: b.eventId,
      leadName: trunc(b.leadName || b.customerName || 'Walk-in Lead', 160),
      leadType: trunc(b.leadType || 'Stall Walk-In Lead', 80),
      contactConsent: consent,
      mobileMasked: cleanPhone ? maskMobileNumber(cleanPhone) : null,
      location: trunc(b.location || '', 160),
      interestedProducts: trunc(b.interestedProducts || '', 300),
      notes: b.notes && String(b.notes).trim() ? trunc(b.notes, 400) : null,
      leadDate,
      recordedBy: u.uid,
      recordedByName: recorderName,
      status: 'New',
      isDemo: false,
      createdBy: u.uid,
      authorizedUids,
      createdAt: serverTimestamp(),
    });
    if (consent && cleanPhone) {
      await setDoc(doc(db, 'leads', id, 'private', 'contact'), {
        ownerUid: u.uid,
        contactValue: trunc(cleanPhone, 160),
        contactConsent: true,
        createdAt: serverTimestamp(),
      });
    }
    await logAuditFs(currentUser, 'CREATE_LEAD', 'lead', id);
    return { id };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `leads/${id}`);
  }
}

// ---------------- FARM VISIT COUPONS & APP RECHARGES ----------------

export async function listFarmVisitCouponsFs(): Promise<FarmVisitCouponItem[]> {
  const [rows, evRows] = await Promise.all([queryScoped<any>('farm_visit_coupons'), queryScoped<any>('events')]);
  const evMap = new Map(evRows.map((e) => [e.id, e]));
  const liveRows = rows.filter((c) => Boolean(c.eventId && evMap.has(c.eventId)));
  const contactsMap = await getPrivateContactsMapFs('farm_visit_coupons', liveRows);
  return liveRows
    .map((c) => {
      const ev = evMap.get(c.eventId);
      return {
        ...c,
        fullMobile: contactsMap.get(c.id) || null,
        eventName: ev?.name || '',
        eventCode: ev?.eventCode || '',
        createdAt: toIso(c.createdAt),
      } as FarmVisitCouponItem;
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function createFarmVisitCouponFs(
  currentUser: DbUser,
  b: {
    eventId: string;
    customerName?: string;
    mobileNumber: string;
    couponsCount: number;
    preferredVisitDate: string;
    issuedDate?: string;
    notes?: string;
  }
) {
  const u = requireCurrentUser();
  const cleanMobile = String(b.mobileNumber || '').trim();
  if (!cleanMobile || cleanMobile.length < 6) {
    throw new Error('Please enter a valid customer mobile number.');
  }
  const id = makeId('cpn');
  const authorizedUids = await getTeamAuthorizedUids(u.uid);
  const issuedDate = trunc(b.issuedDate || getTodayIsoLocal(), 20);
  const weekKey = getWeekBounds(issuedDate).weekKey;
  const mobileMasked = maskMobileNumber(cleanMobile);

  try {
    await setDoc(doc(db, 'farm_visit_coupons', id), {
      eventId: b.eventId,
      weekKey,
      customerName: b.customerName?.trim() ? trunc(b.customerName, 120) : null,
      mobileMasked,
      couponsCount: Math.max(1, Number(b.couponsCount || 1)),
      preferredVisitDate: trunc(b.preferredVisitDate || issuedDate, 20),
      issuedDate,
      notes: b.notes?.trim() ? trunc(b.notes, 400) : null,
      recordedBy: u.uid,
      recordedByName: trunc(currentUser.name, 120),
      isDemo: false,
      createdBy: u.uid,
      authorizedUids,
      createdAt: serverTimestamp(),
    });

    await setDoc(doc(db, 'farm_visit_coupons', id, 'private', 'contact'), {
      ownerUid: u.uid,
      contactValue: trunc(cleanMobile, 160),
      contactConsent: true,
      createdAt: serverTimestamp(),
    });

    await logAuditFs(currentUser, 'ISSUE_FARM_VISIT_COUPON', 'farm_visit_coupon', id, {
      eventId: b.eventId,
      couponsCount: Math.max(1, Number(b.couponsCount || 1)),
    });

    try {
      const [evSnap, allCoupons, existingNotifs] = await Promise.all([
        getDoc(doc(db, 'events', b.eventId)).catch(() => null),
        queryScoped<any>('farm_visit_coupons').catch(() => []),
        queryScoped<any>('notifications').catch(() => []),
      ]);
      const evData = evSnap && evSnap.exists() ? (evSnap.data() as any) : null;
      const eventName = evData?.name || 'Active BTL Event';
      const eventCode = evData?.eventCode || b.eventId;
      const addedCount = Math.max(1, Number(b.couponsCount || 1));
      const prevCoupons = allCoupons
        .filter((c) => c.id !== id && c.eventId === b.eventId)
        .reduce((sum, c) => sum + Number(c.couponsCount || 0), 0);
      const newCouponsTotal = prevCoupons + addedCount;
      const couponThresholds = [25, 50, 100, 200];
      const crossed = couponThresholds.filter((t) => prevCoupons < t && newCouponsTotal >= t);
      const highest = crossed.length > 0 ? crossed[crossed.length - 1] : null;
      if (highest) {
        const alreadyNotified = existingNotifs.some(
          (n) =>
            n.eventId === b.eventId &&
            n.type === 'MILESTONE_COUPONS_VOLUME' &&
            String(n.title || '').includes(`${highest}+`)
        );
        if (!alreadyNotified) {
          const mid = makeId('notif');
          await setDoc(doc(db, 'notifications', mid), {
            targetRole: 'Leadership Team',
            eventId: b.eventId,
            type: 'MILESTONE_COUPONS_VOLUME',
            title: trunc(`Farm Coupons Milestone: ${highest}+ Issued — ${eventCode}`, 200),
            message: trunc(
              `${eventName} reached ${newCouponsTotal} farm visit coupons distributed (latest ${addedCount} issued by ${currentUser.name}).`,
              1000
            ),
            severity: 'success',
            isRead: false,
            isDemo: false,
            createdBy: u.uid,
            authorizedUids,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }
    } catch {
      // Non-blocking milestone check
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `farm_visit_coupons/${id}`);
  }
}

export async function listAppRechargesFs(): Promise<AppRechargeItem[]> {
  const [rows, evRows] = await Promise.all([queryScoped<any>('app_recharges'), queryScoped<any>('events')]);
  const evMap = new Map(evRows.map((e) => [e.id, e]));
  const liveRows = rows.filter((r) => Boolean(r.eventId && evMap.has(r.eventId)));
  const contactsMap = await getPrivateContactsMapFs('app_recharges', liveRows);
  return liveRows
    .map((r) => {
      const ev = evMap.get(r.eventId);
      return {
        ...r,
        fullMobile: contactsMap.get(r.id) || null,
        eventName: ev?.name || '',
        eventCode: ev?.eventCode || '',
        createdAt: toIso(r.createdAt),
      } as AppRechargeItem;
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function createAppRechargeFs(
  currentUser: DbUser,
  b: {
    eventId: string;
    customerName?: string;
    mobileNumber?: string;
    appInstalled: boolean;
    recharged: boolean;
    rechargeAmount: number;
    planType?: string;
    couponCodeGiven?: string;
    rechargeDate?: string;
    notes?: string;
  }
) {
  const u = requireCurrentUser();
  const id = makeId('rch');
  const authorizedUids = await getTeamAuthorizedUids(u.uid);
  const rechargeDate = trunc(b.rechargeDate || getTodayIsoLocal(), 20);
  const weekKey = getWeekBounds(rechargeDate).weekKey;
  const amount = Math.max(0, Number(b.rechargeAmount || 0));
  const cleanMobile = String(b.mobileNumber || '').trim();
  const hasMobile = cleanMobile.length >= 6;
  const mobileMasked = hasMobile ? maskMobileNumber(cleanMobile) : null;

  try {
    await setDoc(doc(db, 'app_recharges', id), {
      eventId: b.eventId,
      weekKey,
      customerName: b.customerName?.trim() ? trunc(b.customerName, 120) : null,
      mobileMasked,
      contactConsent: hasMobile,
      appInstalled: Boolean(b.appInstalled),
      recharged: Boolean(b.recharged || amount > 0),
      rechargeAmount: amount,
      planType: b.planType?.trim() ? trunc(b.planType, 80) : null,
      couponCodeGiven: b.couponCodeGiven?.trim() ? trunc(b.couponCodeGiven, 40) : null,
      rechargeDate,
      notes: b.notes?.trim() ? trunc(b.notes, 400) : null,
      recordedBy: u.uid,
      recordedByName: trunc(currentUser.name, 120),
      isDemo: false,
      createdBy: u.uid,
      authorizedUids,
      createdAt: serverTimestamp(),
    });

    if (hasMobile) {
      await setDoc(doc(db, 'app_recharges', id, 'private', 'contact'), {
        ownerUid: u.uid,
        contactValue: trunc(cleanMobile, 160),
        contactConsent: true,
        createdAt: serverTimestamp(),
      });
    }

    await logAuditFs(currentUser, 'RECORD_APP_RECHARGE', 'app_recharge', id, {
      eventId: b.eventId,
      rechargeAmount: amount,
    });

    if (amount > 0) {
      try {
        const [evSnap, allRecharges, existingNotifs] = await Promise.all([
          getDoc(doc(db, 'events', b.eventId)).catch(() => null),
          queryScoped<any>('app_recharges').catch(() => []),
          queryScoped<any>('notifications').catch(() => []),
        ]);
        const evData = evSnap && evSnap.exists() ? (evSnap.data() as any) : null;
        const eventName = evData?.name || 'Active BTL Event';
        const eventCode = evData?.eventCode || b.eventId;
        const prevTotal = allRecharges
          .filter((r) => r.id !== id && r.eventId === b.eventId)
          .reduce((sum, r) => sum + Number(r.rechargeAmount || 0), 0);
        const newTotal = prevTotal + amount;
        const rechargeThresholds = [2500, 5000, 10000, 25000];
        const crossed = rechargeThresholds.filter((t) => prevTotal < t && newTotal >= t);
        const highest = crossed.length > 0 ? crossed[crossed.length - 1] : null;
        if (highest) {
          const thresholdStr = highest.toLocaleString('en-IN');
          const alreadyNotified = existingNotifs.some(
            (n) =>
              n.eventId === b.eventId &&
              n.type === 'MILESTONE_APP_RECHARGE_VOLUME' &&
              String(n.title || '').includes(thresholdStr)
          );
          if (!alreadyNotified) {
            const mid = makeId('notif');
            await setDoc(doc(db, 'notifications', mid), {
              targetRole: 'Leadership Team',
              eventId: b.eventId,
              type: 'MILESTONE_APP_RECHARGE_VOLUME',
              title: trunc(`App Recharges Milestone: INR ${thresholdStr}+ — ${eventCode}`, 200),
              message: trunc(
                `${eventName} crossed INR ${newTotal.toLocaleString('en-IN')} in Sid's Farm app wallet recharges (latest INR ${amount.toLocaleString('en-IN')} by ${currentUser.name}).`,
                1000
              ),
              severity: 'success',
              isRead: false,
              isDemo: false,
              createdBy: u.uid,
              authorizedUids,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        }
      } catch {
        // Non-blocking milestone check
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `app_recharges/${id}`);
  }
}

export async function getLaunchCatalogConfigFs(): Promise<LaunchCatalogConfig> {
  requireCurrentUser();
  try {
    const snap = await getDoc(doc(db, 'settings', 'launch_products'));
    if (!snap.exists()) return normalizeLaunchCatalogConfig(null);
    const d = snap.data() as any;
    return normalizeLaunchCatalogConfig({
      ...d,
      updatedAt: d.updatedAt ? toIso(d.updatedAt) : undefined,
    });
  } catch {
    return normalizeLaunchCatalogConfig(null);
  }
}

export async function saveLaunchCatalogConfigFs(
  currentUser: DbUser,
  products: LaunchProductCatalogItem[]
): Promise<LaunchCatalogConfig> {
  const u = requireCurrentUser();
  if (!isUserFullTimerOrLeader(currentUser)) {
    throw new Error('Only Executives or Leadership can update upcoming launch products.');
  }
  const normalized = normalizeLaunchCatalogConfig({ products });
  const ref = doc(db, 'settings', 'launch_products');
  const payload = {
    products: normalized.products,
    updatedBy: u.uid,
    updatedByName: trunc(currentUser.name || currentUser.email || 'Team', 120) || 'Team',
    updatedAt: serverTimestamp(),
  };
  try {
    const existing = await getDoc(ref);
    if (existing.exists()) {
      await updateDoc(ref, payload);
    } else {
      await setDoc(ref, payload);
    }
    await logAuditFs(currentUser, 'UPDATE_LAUNCH_CATALOG', 'settings', 'launch_products', {
      count: normalized.products.length,
    });
    return {
      ...normalized,
      updatedBy: u.uid,
      updatedByName: payload.updatedByName,
      updatedAt: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'settings/launch_products');
  }
}

export async function createLaunchProductReviewFs(
  currentUser: DbUser,
  b: {
    eventId: string;
    productName: string;
    productCategory?: string;
    batchCode?: string;
    samplesGiven: number;
    tasteRating: number;
    aromaTextureRating?: number;
    packagingRating?: number;
    purchaseIntent: LaunchPurchaseIntent;
    priceFeedback?: LaunchPriceFeedback;
    expectedPriceInr?: number | null;
    sentiment?: 'Positive' | 'Neutral' | 'Negative';
    customerName?: string;
    mobileNumber?: string;
    reviewText: string;
    location?: string;
    reviewDate?: string;
  }
): Promise<LaunchProductReviewItem> {
  const u = requireCurrentUser();
  const id = makeId('npr');
  const authorizedUids = await getTeamAuthorizedUids(u.uid);
  const reviewDate = trunc(b.reviewDate || getTodayIsoLocal(), 20);
  const weekKey = getWeekBounds(reviewDate).weekKey;
  const year = reviewDate.slice(0, 4) || '2026';
  const rand = Math.floor(100 + Math.random() * 899);
  const reviewCode = `NPR-${year}-${rand}-${id.slice(-3).toUpperCase()}`;
  const samplesGiven = Math.max(1, Math.min(500, Math.round(Number(b.samplesGiven || 1))));
  const tasteRating = Math.max(1, Math.min(5, Math.round(Number(b.tasteRating || 4))));
  const aromaTextureRating = b.aromaTextureRating
    ? Math.max(1, Math.min(5, Math.round(Number(b.aromaTextureRating))))
    : null;
  const packagingRating = b.packagingRating
    ? Math.max(1, Math.min(5, Math.round(Number(b.packagingRating))))
    : null;
  const purchaseIntent: LaunchPurchaseIntent = ['Will Buy', 'Maybe', 'Not Interested'].includes(b.purchaseIntent)
    ? b.purchaseIntent
    : 'Maybe';
  const priceFeedback: LaunchPriceFeedback | null =
    b.priceFeedback && ['Value Deal', 'Worth It', 'Slightly Expensive'].includes(b.priceFeedback)
      ? b.priceFeedback
      : null;
  const derivedSentiment: 'Positive' | 'Neutral' | 'Negative' =
    b.sentiment && ['Positive', 'Neutral', 'Negative'].includes(b.sentiment)
      ? b.sentiment
      : tasteRating >= 4
        ? 'Positive'
        : tasteRating === 3
          ? 'Neutral'
          : 'Negative';
  const cleanMobile = String(b.mobileNumber || '').trim();
  const hasMobile = cleanMobile.length >= 6;
  const mobileMasked = hasMobile ? maskMobileNumber(cleanMobile) : null;
  const recordedByRole: MemberTier =
    currentUser.memberTier || (isUserFullTimerOrLeader(currentUser) ? 'Full-Timer' : 'Intern');
  const recordedByName = trunc(currentUser.name || currentUser.email || 'Field Member', 120) || 'Field Member';
  const productName = trunc(b.productName, 160);
  const reviewText = trunc(b.reviewText, 2000);
  const expectedPriceInr =
    b.expectedPriceInr !== undefined && b.expectedPriceInr !== null && Number(b.expectedPriceInr) > 0
      ? Math.round(Number(b.expectedPriceInr))
      : null;

  try {
    await setDoc(doc(db, 'launch_product_reviews', id), {
      reviewCode,
      eventId: b.eventId,
      weekKey,
      productName,
      productCategory: trunc(b.productCategory || 'Upcoming Launch', 80) || 'Upcoming Launch',
      batchCode: b.batchCode?.trim() ? trunc(b.batchCode, 60) : null,
      samplesGiven,
      tasteRating,
      aromaTextureRating,
      packagingRating,
      purchaseIntent,
      priceFeedback,
      expectedPriceInr,
      sentiment: derivedSentiment,
      customerName: b.customerName?.trim() ? trunc(b.customerName, 120) : null,
      mobileMasked,
      contactConsent: hasMobile,
      reviewText,
      location: trunc(b.location || '', 160),
      reviewDate,
      recordedBy: u.uid,
      recordedByName,
      recordedByRole,
      isDemo: false,
      createdBy: u.uid,
      authorizedUids,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    if (hasMobile) {
      await setDoc(doc(db, 'launch_product_reviews', id, 'private', 'contact'), {
        ownerUid: u.uid,
        contactValue: trunc(cleanMobile, 160),
        contactConsent: true,
        createdAt: serverTimestamp(),
      });
    }

    await logAuditFs(currentUser, 'CREATE_LAUNCH_PRODUCT_REVIEW', 'launch_product_reviews', id, {
      reviewCode,
      productName,
      tasteRating,
      samplesGiven,
      purchaseIntent,
    });

    try {
      const nid = makeId('notif');
      await setDoc(doc(db, 'notifications', nid), {
        targetRole: 'Leadership Team',
        eventId: b.eventId,
        type: tasteRating <= 2 ? 'LAUNCH_TASTING_LOW_RATING' : 'LAUNCH_TASTING_REVIEW',
        title: trunc(
          `New Launch Tasting (${tasteRating}★ · ${purchaseIntent}) — ${productName}`,
          200
        ),
        message: trunc(
          `${recordedByName} (${recordedByRole}) gave ${samplesGiven} taste sample(s): "${reviewText.slice(0, 140)}"`,
          1000
        ),
        severity: tasteRating <= 2 ? 'warning' : 'info',
        isRead: false,
        isDemo: false,
        createdBy: u.uid,
        authorizedUids,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Non-blocking notification
    }

    return {
      id,
      reviewCode,
      eventId: b.eventId,
      weekKey,
      productName,
      productCategory: b.productCategory || 'Upcoming Launch',
      batchCode: b.batchCode?.trim() || null,
      samplesGiven,
      tasteRating,
      aromaTextureRating,
      packagingRating,
      purchaseIntent,
      priceFeedback,
      expectedPriceInr,
      sentiment: derivedSentiment,
      customerName: b.customerName?.trim() || null,
      mobileMasked,
      contactConsent: hasMobile,
      reviewText,
      location: trunc(b.location || '', 160),
      reviewDate,
      recordedBy: u.uid,
      recordedByName,
      recordedByRole,
      isDemo: false,
      createdAt: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `launch_product_reviews/${id}`);
  }
}

export async function searchPastWeeksArchiveFs(params?: { weekKey?: string; search?: string }) {
  const [allEventsRaw, allFeedback, allSales, allCoupons, allRecharges, allLeads, allTrials] = await Promise.all([
    queryScoped<any>('events'),
    queryScoped<any>('customer_feedback'),
    queryScoped<any>('sales_records'),
    queryScoped<any>('farm_visit_coupons'),
    queryScoped<any>('app_recharges'),
    queryScoped<any>('leads').catch(() => [] as any[]),
    queryScoped<any>('product_trials').catch(() => [] as any[]),
  ]);

  const currentWeek = getWeekBounds(getTodayIsoLocal());
  const rawIds = new Set(allEventsRaw.map((e) => e.id));
  const liveSales = allSales.filter((s) => Boolean(s.eventId && rawIds.has(s.eventId)));
  const liveFeedback = allFeedback.filter((f) => Boolean(f.eventId && rawIds.has(f.eventId)));
  const liveCoupons = allCoupons.filter((c) => Boolean(c.eventId && rawIds.has(c.eventId)));
  const liveRecharges = allRecharges.filter((r) => Boolean(r.eventId && rawIds.has(r.eventId)));
  const liveLeads = allLeads.filter((l) => Boolean(l.eventId && rawIds.has(l.eventId)));
  const liveTrials = allTrials.filter((t) => Boolean(t.eventId && rawIds.has(t.eventId)));
  const archiveSources = {
    feedback: liveFeedback,
    sales: liveSales,
    coupons: liveCoupons,
    recharges: liveRecharges,
    leads: liveLeads,
    trials: liveTrials,
  };

  const allEvents: BtlEvent[] = allEventsRaw
    .map((e) => ({
      ...e,
      actualFootfall: computeEventEffectiveFootfall(e, archiveSources),
      samplesDistributed: computeEventEffectiveSamples(e, liveSales),
      eventExpenses: resolveEventDirectSpend(e),
      createdAt: toIso(e.createdAt),
    }))
    .sort((a, b) => String(b.eventDate || '').localeCompare(String(a.eventDate || '')));
  const evMap = new Map<string, BtlEvent>(allEvents.map((e) => [e.id, e]));

  const pastWeeks = collectPastWeeks(
    [
      ...allEvents.map((e) => e.eventDate),
      ...liveSales.map((s) => s.salesDate),
      ...liveFeedback.map((f) => f.feedbackDate),
      ...liveCoupons.map((c) => c.issuedDate),
      ...liveRecharges.map((r) => r.rechargeDate),
    ],
    currentWeek.weekKey
  );

  const selectedBounds =
    params?.weekKey && params.weekKey !== 'ALL' ? getWeekBoundsFromKey(params.weekKey) : null;

  const isInTargetPast = (dateStr: string | null | undefined, weekKeyProp?: string | null) => {
    const clean = String(dateStr || '').trim().slice(0, 10);
    if (selectedBounds) {
      return weekKeyProp === selectedBounds.weekKey || isDateInWeek(clean, selectedBounds);
    }
    if (weekKeyProp && weekKeyProp === currentWeek.weekKey) return false;
    if (clean && isDateInWeek(clean, currentWeek)) return false;
    return Boolean(clean || weekKeyProp);
  };

  let events = allEvents.filter((e) => {
    if (selectedBounds) return isEventInWeek(e, selectedBounds);
    return !isEventInWeek(e, currentWeek);
  });
  let sales = liveSales
    .map((s) => ({
      ...s,
      eventName: evMap.get(s.eventId)?.name || '',
      fmNumber: evMap.get(s.eventId)?.fmNumber || evMap.get(s.eventId)?.smNumber || '',
    }))
    .filter((s) => isInTargetPast(s.salesDate));
  let feedback = liveFeedback
    .map((f) => ({ ...f, eventName: evMap.get(f.eventId)?.name || '', createdAt: toIso(f.createdAt) }))
    .filter((f) => isInTargetPast(f.feedbackDate));
  let coupons = liveCoupons
    .map((c) => ({ ...c, eventName: evMap.get(c.eventId)?.name || '', createdAt: toIso(c.createdAt) }))
    .filter((c) => isInTargetPast(c.issuedDate, c.weekKey));
  let recharges = liveRecharges
    .map((r) => ({ ...r, eventName: evMap.get(r.eventId)?.name || '', createdAt: toIso(r.createdAt) }))
    .filter((r) => isInTargetPast(r.rechargeDate, r.weekKey));

  const q = String(params?.search || '').trim().toLowerCase();
  if (q) {
    events = events.filter(
      (e) =>
        e.name.toLowerCase().includes(q) ||
        e.eventCode.toLowerCase().includes(q) ||
        (e.fmNumber || e.smNumber || '').toLowerCase().includes(q) ||
        e.location.toLowerCase().includes(q) ||
        (e.pocName || e.teamLeaderName || '').toLowerCase().includes(q)
    );
    sales = sales.filter(
      (s) =>
        s.productName.toLowerCase().includes(q) ||
        s.eventName.toLowerCase().includes(q) ||
        (s.fmNumber || '').toLowerCase().includes(q) ||
        (s.salesLocation || '').toLowerCase().includes(q)
    );
    feedback = feedback.filter(
      (f) =>
        f.feedbackText.toLowerCase().includes(q) ||
        f.product.toLowerCase().includes(q) ||
        f.eventName.toLowerCase().includes(q) ||
        (f.location || '').toLowerCase().includes(q)
    );
    coupons = coupons.filter(
      (c) =>
        (c.customerName || '').toLowerCase().includes(q) ||
        c.mobileMasked.toLowerCase().includes(q) ||
        c.eventName.toLowerCase().includes(q) ||
        (c.recordedByName || '').toLowerCase().includes(q)
    );
    recharges = recharges.filter(
      (r) =>
        (r.customerName || '').toLowerCase().includes(q) ||
        r.eventName.toLowerCase().includes(q) ||
        (r.planType || '').toLowerCase().includes(q) ||
        (r.recordedByName || '').toLowerCase().includes(q)
    );
  }

  const totalRevenue = sales.reduce((sum, s) => sum + Number(s.totalRevenue || 0), 0);
  const totalExpenses = events.reduce((sum, e) => sum + Number(e.eventExpenses || 0), 0);
  const totalRechargeAmt = recharges.reduce((sum, r) => sum + Number(r.rechargeAmount || 0), 0);
  const totalCoupons = coupons.reduce((sum, c) => sum + Number(c.couponsCount || 0), 0);
  const totalFootfall = events.reduce((sum, e) => sum + Number(e.actualFootfall || 0), 0);
  const totalSamples = events.reduce((sum, e) => sum + Number(e.samplesDistributed || 0), 0);
  const combinedVal = totalRevenue + totalRechargeAmt;
  const roi = totalExpenses > 0 ? Number((((combinedVal - totalExpenses) / totalExpenses) * 100).toFixed(1)) : null;

  const dailyMap = new Map<string, { month: string; footfall: number; revenue: number }>();
  const categoryMap = new Map<string, { category: string; footfall: number; samples: number }>();

  events.forEach((ev) => {
    const dt = String(ev.eventDate || 'Other').slice(0, 10);
    const salesRev = sales.filter((s) => s.eventId === ev.id).reduce((sum, s) => sum + Number(s.totalRevenue || 0), 0);
    const rechargeRev = recharges
      .filter((r) => r.eventId === ev.id)
      .reduce((sum, r) => sum + Number(r.rechargeAmount || 0), 0);
    const existing = dailyMap.get(dt) || { month: dt, footfall: 0, revenue: 0 };
    existing.footfall += Number(ev.actualFootfall || 0);
    existing.revenue += salesRev + rechargeRev;
    dailyMap.set(dt, existing);

    const cat = ev.category || 'Community Activation';
    const catExisting = categoryMap.get(cat) || { category: cat, footfall: 0, samples: 0 };
    catExisting.footfall += Number(ev.actualFootfall || 0);
    catExisting.samples += Number(ev.samplesDistributed || 0);
    categoryMap.set(cat, catExisting);
  });

  const monthlyPerformance = Array.from(dailyMap.values()).sort((a, b) => a.month.localeCompare(b.month));
  const formatComparison = Array.from(categoryMap.values()).filter((c) =>
    ['Community Activation', 'Gym Activation', 'Retail Store Activation'].includes(c.category)
  );

  const complaintCategories = [
    'Product Quality',
    'Packaging',
    'Availability',
    'Distribution',
    'Delivery',
    'Customer Service',
    'Pricing',
  ];
  const isComplaintFb = (f: any) =>
    f.sentiment === 'Negative' ||
    f.severity === 'High' ||
    f.severity === 'Critical' ||
    (f.sentiment !== 'Positive' && complaintCategories.includes(String(f.category || '')));

  const pastTrials = liveTrials.filter((t) => isInTargetPast(t.trialDate));

  const weeklyFunnel = {
    footfall: totalFootfall,
    samples: totalSamples,
    trials: pastTrials.reduce((s, t) => s + Number(t.trialsCount || 0), 0),
    trialsConverted: pastTrials.reduce((s, t) => s + Number(t.convertedCount || 0), 0),
    buyersCount: sales
      .filter((s) => s.recordType !== 'sampling')
      .reduce((sum, s) => sum + Number(s.purchasersCount || 0), 0),
    appInstalls: recharges.filter((r) => r.appInstalled).length,
    couponsGiven: totalCoupons,
    feedbackCount: feedback.length,
    complaintsCount: feedback.filter(isComplaintFb).length,
  };

  const eventScorecards = events.map((ev) => {
    const evSales = sales.filter((s) => s.eventId === ev.id);
    const rev = evSales.reduce((s, r) => s + Number(r.totalRevenue || 0), 0);
    const units = evSales
      .filter((r) => r.recordType !== 'sampling')
      .reduce((s, r) => s + Number(r.unitsSold || 0), 0);
    const evBuyers = evSales
      .filter((r) => r.recordType !== 'sampling')
      .reduce((s, r) => s + Number(r.purchasersCount || 0), 0);
    const evTrials = pastTrials.filter((t) => t.eventId === ev.id);
    const evTrialsTotal = evTrials.reduce((s, t) => s + Number(t.trialsCount || 0), 0);
    const evTrialsConverted = evTrials.reduce((s, t) => s + Number(t.convertedCount || 0), 0);
    const evRecharges = recharges.filter((r) => r.eventId === ev.id);
    const appInstalls = evRecharges.filter((r) => r.appInstalled).length;
    const appRev = evRecharges.reduce((s, r) => s + Number(r.rechargeAmount || 0), 0);
    const cCount = coupons.filter((c) => c.eventId === ev.id).reduce((s, c) => s + Number(c.couponsCount || 0), 0);
    const fCount = feedback.filter((f) => f.eventId === ev.id && isComplaintFb(f)).length;
    const totalRev = rev + appRev;
    const foot = Number(ev.actualFootfall || 0);
    const samp = Number(ev.samplesDistributed || 0);
    const expenses = Number(ev.eventExpenses || 0);
    const convPct =
      evTrialsTotal > 0
        ? ((evTrialsConverted / evTrialsTotal) * 100).toFixed(1)
        : Math.max(samp, foot) > 0
        ? ((evBuyers / Math.max(samp, foot)) * 100).toFixed(1)
        : '0.0';
    const roiPct = expenses > 0 ? Number((((totalRev - expenses) / expenses) * 100).toFixed(1)) : totalRev > 0 ? 100 : 0;
    return {
      id: ev.id,
      eventCode: ev.eventCode,
      name: ev.name,
      category: ev.category,
      location: ev.location,
      eventDate: ev.eventDate,
      status: ev.status,
      fmNumber: ev.fmNumber || ev.smNumber || '',
      footfall: foot,
      samples: samp,
      revenue: totalRev,
      salesRevenue: rev,
      appRevenue: appRev,
      unitsSold: units,
      conversionRatePct: convPct,
      appInstalls,
      couponsCount: cCount,
      complaintsCount: fCount,
      mistakesFlaggedCount: 0,
      budget: Number(ev.eventBudget || 0),
      communityFeeInr: Number(ev.communityFeeInr || 0),
      porterCostInr: Number(ev.porterCostInr || 0),
      miscExpenseInr: Number(ev.miscExpenseInr || 0),
      expenses,
      roiPct,
    };
  });

  const productSalesMap = new Map<string, { product: string; revenue: number; units: number }>();
  sales
    .filter((s) => s.recordType !== 'sampling')
    .forEach((s) => {
      const prod = s.productName || 'Sids Farm Product';
      const existing = productSalesMap.get(prod) || { product: prod, revenue: 0, units: 0 };
      existing.revenue += Number(s.totalRevenue || 0);
      existing.units += Number(s.unitsSold || 0);
      productSalesMap.set(prod, existing);
    });
  const productSales = Array.from(productSalesMap.values()).sort((a, b) => b.revenue - a.revenue);

  const positiveFeedback = feedback.filter((f) => f.sentiment === 'Positive').length;
  const neutralFeedback = feedback.filter((f) => f.sentiment === 'Neutral').length;
  const negativeFeedback = feedback.filter((f) => f.sentiment === 'Negative').length;
  const sentimentDistribution = [
    { name: 'Positive', value: positiveFeedback },
    { name: 'Neutral', value: neutralFeedback },
    { name: 'Negative', value: negativeFeedback },
  ];

  const complaintByProductMap = new Map<string, { product: string; total: number; highSeverityCount: number; openCount: number; topIssue: string }>();
  const complaintByCategoryMap = new Map<string, number>();
  const complaintRows = feedback.filter(isComplaintFb);
  complaintRows.forEach((f) => {
    const prod = f.product || 'General';
    const isHigh = f.severity === 'High' || f.severity === 'Critical';
    const isOpen = f.resolutionStatus !== 'Resolved' && f.resolutionStatus !== 'Closed';
    const existing = complaintByProductMap.get(prod) || { product: prod, total: 0, highSeverityCount: 0, openCount: 0, topIssue: f.category || 'Quality' };
    existing.total += 1;
    if (isHigh) existing.highSeverityCount += 1;
    if (isOpen) existing.openCount += 1;
    complaintByProductMap.set(prod, existing);

    const cat = f.category || 'General';
    complaintByCategoryMap.set(cat, (complaintByCategoryMap.get(cat) || 0) + 1);
  });
  const productComplaints = {
    totalComplaints: complaintRows.length,
    openComplaints: complaintRows.filter((f) => f.resolutionStatus !== 'Resolved' && f.resolutionStatus !== 'Closed').length,
    byProduct: Array.from(complaintByProductMap.values()).sort((a, b) => b.total - a.total),
    byCategory: Array.from(complaintByCategoryMap.entries()).map(([category, count]) => ({ category, count })).sort((a, b) => b.count - a.count),
  };

  const locationMap = new Map<string, { location: string; revenue: number; footfall: number }>();
  events.forEach((ev) => {
    const loc = ev.location || 'Field Venue';
    const salesRev = sales.filter((s) => s.eventId === ev.id).reduce((sum, s) => sum + Number(s.totalRevenue || 0), 0);
    const rechargeRev = recharges
      .filter((r) => r.eventId === ev.id)
      .reduce((sum, r) => sum + Number(r.rechargeAmount || 0), 0);
    const existing = locationMap.get(loc) || { location: loc, revenue: 0, footfall: 0 };
    existing.revenue += salesRev + rechargeRev;
    existing.footfall += Number(ev.actualFootfall || 0);
    locationMap.set(loc, existing);
  });
  const locationPerformance = Array.from(locationMap.values()).sort((a, b) => b.revenue - a.revenue);

  const teamExecMap = new Map<string, { leader: string; events: number; completed: number; footfall: number; samples: number }>();
  events.forEach((ev) => {
    const leader = ev.teamLeaderName || ev.pocName || 'Field Executive';
    const existing = teamExecMap.get(leader) || { leader, events: 0, completed: 0, footfall: 0, samples: 0 };
    existing.events += 1;
    if (ev.status === 'COMPLETED') existing.completed += 1;
    existing.footfall += Number(ev.actualFootfall || 0);
    existing.samples += Number(ev.samplesDistributed || 0);
    teamExecMap.set(leader, existing);
  });
  const teamExecution = Array.from(teamExecMap.values()).sort((a, b) => b.events - a.events);

  return {
    currentWeek,
    pastWeeks,
    selectedWeek: selectedBounds,
    summary: {
      eventsCount: events.length,
      totalFootfall,
      totalSamples,
      totalRevenue,
      totalRechargeAmt,
      totalCoupons,
      feedbackCount: feedback.length,
      appInstalls: recharges.filter((r) => r.appInstalled).length,
      roi,
    },
    events,
    sales,
    feedback,
    coupons,
    recharges,
    monthlyPerformance,
    formatComparison,
    weeklyFunnel,
    eventScorecards,
    productSales,
    sentimentDistribution,
    productComplaints,
    locationPerformance,
    teamExecution,
  };
}

// ---------------- COMPETITORS ----------------

export async function listCompetitorsFs(): Promise<CompetitorItem[]> {
  const [compRows, evRows] = await Promise.all([queryScoped<any>('competitor_observations'), queryScoped<any>('events')]);
  const evMap = new Map(evRows.map((e) => [e.id, e]));
  return compRows
    .filter((c) => Boolean(c.eventId && evMap.has(c.eventId)))
    .map((c) => {
      const ev = evMap.get(c.eventId);
      return {
        ...c,
        eventName: ev?.name || '',
        eventCode: ev?.eventCode || '',
        createdAt: toIso(c.createdAt),
      } as CompetitorItem;
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function createCompetitorFs(currentUser: DbUser, b: any) {
  const u = requireCurrentUser();
  const id = makeId('comp');
  const authorizedUids = await getTeamAuthorizedUids(u.uid);
  try {
    await setDoc(doc(db, 'competitor_observations', id), {
      eventId: b.eventId,
      competitorBrand: trunc(b.competitorBrand, 120),
      competitorProduct: trunc(b.competitorProduct, 160),
      competitorPrice: Math.max(0, Number(b.competitorPrice || 0)),
      packagingSize: trunc(b.packagingSize || '500ml', 60),
      promotionalOffers: b.promotionalOffers ? trunc(b.promotionalOffers, 400) : null,
      shelfVisibility: trunc(b.shelfVisibility || 'Medium', 60),
      consumerOpinion: b.consumerOpinion ? trunc(b.consumerOpinion, 1000) : null,
      competitorActivities: b.competitorActivities ? trunc(b.competitorActivities, 400) : null,
      location: trunc(b.location || '', 160),
      recordedByName: trunc(currentUser.name, 120),
      isDemo: false,
      createdBy: u.uid,
      authorizedUids,
      createdAt: serverTimestamp(),
    });
    await logAuditFs(currentUser, 'CREATE_COMPETITOR', 'competitor_observation', id);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `competitor_observations/${id}`);
  }
}

// ---------------- AI INSIGHTS & CHAT ----------------

export async function getAiInsightsFs() {
  const [analyses, evRows] = await Promise.all([queryScoped<any>('ai_analyses'), queryScoped<any>('events')]);
  const evIds = new Set(evRows.map((e) => e.id));
  const sorted = analyses
    .filter((a) => a.analysisType === 'CROSS_EVENT' || Boolean(a.eventId && evIds.has(a.eventId)))
    .map((a) => ({ ...a, createdAt: toIso(a.createdAt) }))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return {
    crossEventInsight: sorted.find((a) => a.analysisType === 'CROSS_EVENT') || null,
    eventAnalyses: sorted.filter((a) => a.analysisType === 'EVENT'),
  };
}

export async function refreshCrossEventInsightsFs(currentUser: DbUser) {
  requireCurrentUser();
  const [rawEvents, rawFeedback, rawSales, rawCompetitors, rawCoupons, rawRecharges, rawLeads, rawTrials, rawMedia] =
    await Promise.all([
      queryScoped<any>('events'),
      queryScoped<any>('customer_feedback'),
      queryScoped<any>('sales_records'),
      queryScoped<any>('competitor_observations'),
      queryScoped<any>('farm_visit_coupons').catch(() => [] as any[]),
      queryScoped<any>('app_recharges').catch(() => [] as any[]),
      queryScoped<any>('leads').catch(() => [] as any[]),
      queryScoped<any>('product_trials').catch(() => [] as any[]),
      queryScoped<any>('event_media').catch(() => [] as any[]),
    ]);
  const evIds = new Set(rawEvents.map((e) => e.id));
  const evMap = new Map(rawEvents.map((e) => [e.id, e]));
  const feedback = rawFeedback.filter((f) => Boolean(f.eventId && evIds.has(f.eventId)));
  const sales = rawSales.filter((s) => Boolean(s.eventId && evIds.has(s.eventId)));
  const competitors = rawCompetitors.filter((c) => Boolean(c.eventId && evIds.has(c.eventId)));
  let liveMedia = rawMedia.filter((m) => Boolean(m.eventId && evIds.has(m.eventId)));

  // Automatically inspect pending uploaded event images so visualMediaIntelligence includes them
  const pendingImages = liveMedia
    .filter((m) => m.mediaType === 'image' && (!m.aiAnalysis || !m.aiAnalysis.summary))
    .slice(0, 15)
    .map((m) => ({
      ...m,
      eventName: evMap.get(m.eventId)?.name || '',
      eventCode: evMap.get(m.eventId)?.eventCode || '',
      eventLocation: evMap.get(m.eventId)?.location || evMap.get(m.eventId)?.venueName || '',
    }));
  if (pendingImages.length > 0) {
    try {
      const batchRes = await analyzePendingMediaBatchFs(pendingImages);
      if (batchRes.analyzedCount > 0) {
        const refreshedMedia = await queryScoped<any>('event_media').catch(() => liveMedia);
        liveMedia = refreshedMedia.filter((m) => Boolean(m.eventId && evIds.has(m.eventId)));
      }
    } catch {
      // Non-blocking: synthesize with any already-analyzed media
    }
  }

  const insightSources = {
    feedback,
    sales,
    coupons: rawCoupons.filter((c) => Boolean(c.eventId && evIds.has(c.eventId))),
    recharges: rawRecharges.filter((r) => Boolean(r.eventId && evIds.has(r.eventId))),
    leads: rawLeads.filter((l) => Boolean(l.eventId && evIds.has(l.eventId))),
    trials: rawTrials.filter((t) => Boolean(t.eventId && evIds.has(t.eventId))),
  };
  const events = rawEvents.map((e) => ({
    ...e,
    actualFootfall: computeEventEffectiveFootfall(e, insightSources),
  }));

  const sanitizedMedia = liveMedia.slice(0, 45).map((m) => ({
    eventId: m.eventId,
    eventName: evMap.get(m.eventId)?.name || '',
    category: m.category,
    eventDay: m.eventDay || null,
    aiAnalysis: m.aiAnalysis || null,
  }));

  const res = await apiFetch<{ modelVersion: string; insights: any }>('/api/ai/insights', {
    method: 'POST',
    body: JSON.stringify({ events, feedback, sales, competitors, media: sanitizedMedia }),
  });

  const u = requireCurrentUser();
  const id = makeId('ai');
  const authorizedUids = await getTeamAuthorizedUids(u.uid);
  const insights = res?.insights && typeof res.insights === 'object' ? res.insights : {};
  const safeModelVersion = trunc(res?.modelVersion || 'gemini-4-hydrogen', 80) || 'gemini-4-hydrogen';
  const safeSummary =
    trunc(insights.executiveSummary || 'Cross-event synthesis complete.', 4000) ||
    'Cross-event synthesis complete.';
  const safeRecs = Array.isArray(insights.marketingRecommendations)
    ? insights.marketingRecommendations.map((r: any) => trunc(r, 500)).filter(Boolean).slice(0, 25)
    : [];

  try {
    await setDoc(doc(db, 'ai_analyses', id), {
      eventId: null,
      eventCode: null,
      eventName: null,
      analysisType: 'CROSS_EVENT',
      modelVersion: safeModelVersion,
      summary: safeSummary,
      customerIntelligence: toPlainMap(insights.customerIntelligence),
      productIntelligence: toPlainMap(insights.productIntelligence),
      locationIntelligence: toPlainMap(insights.locationIntelligence),
      competitorIntelligence: toPlainMap(insights.competitorIntelligence),
      visualMediaIntelligence: toPlainMap(insights.visualMediaIntelligence),
      marketingIntelligence: { recommendedActions: safeRecs },
      missingDataFlags: [],
      isDemo: false,
      createdBy: u.uid,
      authorizedUids,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `ai_analyses/${id}`);
  }

  return {
    id,
    analysisType: 'CROSS_EVENT',
    modelVersion: safeModelVersion,
    summary: safeSummary,
    customerIntelligence: toPlainMap(insights.customerIntelligence),
    productIntelligence: toPlainMap(insights.productIntelligence),
    locationIntelligence: toPlainMap(insights.locationIntelligence),
    competitorIntelligence: toPlainMap(insights.competitorIntelligence),
    visualMediaIntelligence: toPlainMap(insights.visualMediaIntelligence),
    marketingIntelligence: { recommendedActions: safeRecs },
    createdAt: new Date().toISOString(),
  };
}

export async function askLeadershipAiChatFs(
  question: string,
  history: { role: 'user' | 'assistant'; text: string }[]
) {
  const [events, feedback, sales, competitors, trials, leads, coupons, recharges, travelTrips] =
    await Promise.all([
      queryScoped<any>('events').catch(() => [] as any[]),
      queryScoped<any>('customer_feedback').catch(() => [] as any[]),
      queryScoped<any>('sales_records').catch(() => [] as any[]),
      queryScoped<any>('competitor_observations').catch(() => [] as any[]),
      queryScoped<any>('product_trials').catch(() => [] as any[]),
      queryScoped<any>('leads').catch(() => [] as any[]),
      queryScoped<any>('farm_visit_coupons').catch(() => [] as any[]),
      queryScoped<any>('app_recharges').catch(() => [] as any[]),
      queryScoped<any>('travel_trips').catch(() => [] as any[]),
    ]);

  const evIdSet = new Set(events.map((e) => e.id));
  const liveFeedback = feedback.filter((f) => Boolean(f.eventId && evIdSet.has(f.eventId)));
  const liveSales = sales.filter((s) => Boolean(s.eventId && evIdSet.has(s.eventId)));
  const liveCompetitors = competitors.filter((c) => Boolean(c.eventId && evIdSet.has(c.eventId)));
  const liveTrials = trials.filter((t) => Boolean(t.eventId && evIdSet.has(t.eventId)));
  const liveLeads = leads.filter((l) => Boolean(l.eventId && evIdSet.has(l.eventId)));
  const liveCoupons = coupons.filter((c) => Boolean(c.eventId && evIdSet.has(c.eventId)));
  const liveRecharges = recharges.filter((r) => Boolean(r.eventId && evIdSet.has(r.eventId)));
  const liveTrips = travelTrips.filter((t) => Boolean(t.eventId && evIdSet.has(t.eventId)));

  const compactSources = {
    feedback: liveFeedback,
    sales: liveSales,
    trials: liveTrials,
    leads: liveLeads,
    coupons: liveCoupons,
    recharges: liveRecharges,
  };

  const compactEvents = events.map((e) => ({
    id: e.id,
    eventCode: e.eventCode,
    fmNumber: e.fmNumber || e.smNumber || null,
    name: e.name,
    category: e.category,
    eventDate: e.eventDate,
    endDate: e.endDate || null,
    location: e.location,
    venueName: e.venueName,
    pocName: e.pocName || e.teamLeaderName,
    assignedMemberNames: e.assignedMemberNames || [],
    actualFootfall: computeEventEffectiveFootfall(e, compactSources),
    samplesDistributed: Number(e.samplesDistributed || 0),
    eventBudget: Number(e.eventBudget || 0),
    communityFeeInr: Number(e.communityFeeInr || 0),
    porterCostInr: Number(e.porterCostInr || 0),
    miscExpenseInr: Number(e.miscExpenseInr || 0),
    eventExpenses: Number(e.eventExpenses || 0),
    status: e.status,
  }));

  const compactFeedback = liveFeedback.map((f) => ({
    feedbackCode: f.feedbackCode,
    eventId: f.eventId,
    location: f.location,
    product: f.product,
    feedbackDate: f.feedbackDate,
    category: f.category,
    sentiment: f.sentiment,
    severity: f.severity,
    feedbackText: f.feedbackText,
    assignedMemberName: f.assignedMemberName || null,
  }));

  const compactSales = liveSales.map((s) => ({
    eventId: s.eventId,
    productName: s.productName,
    productCategory: s.productCategory,
    recordType: s.recordType,
    unitsSold: Number(s.unitsSold || 0),
    unitPrice: Number(s.unitPrice || 0),
    totalRevenue: Number(s.totalRevenue || 0),
    purchasersCount: Number(s.purchasersCount || 0),
    salesDate: s.salesDate,
    salesLocation: s.salesLocation,
  }));

  const compactCompetitors = liveCompetitors.map((c) => ({
    eventId: c.eventId,
    competitorBrand: c.competitorBrand,
    competitorProduct: c.competitorProduct,
    competitorPrice: c.competitorPrice,
    packagingSize: c.packagingSize,
    promotionalOffers: c.promotionalOffers,
    shelfVisibility: c.shelfVisibility,
    consumerOpinion: c.consumerOpinion,
    location: c.location,
  }));

  const compactTrials = liveTrials.map((t) => ({
    eventId: t.eventId,
    productName: t.productName,
    trialsCount: Number(t.trialsCount || 0),
    convertedCount: Number(t.convertedCount || 0),
    trialDate: t.trialDate,
  }));

  const compactCoupons = liveCoupons.map((c) => ({
    eventId: c.eventId,
    couponsCount: Number(c.couponsCount || 0),
    issuedDate: c.issuedDate,
    preferredVisitDate: c.preferredVisitDate,
    recordedByName: c.recordedByName,
  }));

  const compactRecharges = liveRecharges.map((r) => ({
    eventId: r.eventId,
    appInstalled: Boolean(r.appInstalled),
    recharged: Boolean(r.recharged),
    rechargeAmount: Number(r.rechargeAmount || 0),
    planType: r.planType,
    rechargeDate: r.rechargeDate,
    recordedByName: r.recordedByName,
  }));

  const compactTrips = liveTrips.map((t) => ({
    eventCode: t.eventCode,
    eventName: t.eventName,
    userName: t.userName,
    userTier: t.userTier,
    tripDate: t.tripDate,
    status: t.status,
    trackedDistanceKm: Number(t.trackedDistanceKm || 0),
    allowanceAmountInr: Number(t.allowanceAmountInr || 0),
  }));

  return await apiFetch('/api/ai/chat', {
    method: 'POST',
    body: JSON.stringify({
      question,
      history,
      dbContext: {
        events: compactEvents,
        feedback: compactFeedback,
        sales: compactSales,
        competitors: compactCompetitors,
        trials: compactTrials,
        leadsCount: liveLeads.length,
        coupons: compactCoupons,
        recharges: compactRecharges,
        travelTrips: compactTrips,
      },
    }),
  });
}

// ---------------- REPORTS & EXPORTS ----------------

export async function listReportsAndEmailLogsFs() {
  const [reportsRaw, emailLogsRaw, eventRows] = await Promise.all([
    queryScoped<any>('event_reports'),
    queryScoped<any>('email_logs'),
    queryScoped<any>('events'),
  ]);
  const evIds = new Set(eventRows.map((e) => e.id));

  return {
    reports: reportsRaw
      .filter((r) => Boolean(r.eventId && evIds.has(r.eventId)))
      .map((r) => ({ ...r, createdAt: toIso(r.createdAt) }))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    emailLogs: emailLogsRaw
      .filter((e) => Boolean(e.eventId && evIds.has(e.eventId)))
      .map((e) => ({ ...e, sentAt: toIso(e.sentAt) }))
      .sort((a, b) => b.sentAt.localeCompare(a.sentAt)),
  };
}

export async function getExportRowsFs(type: string, eventId?: string | null): Promise<Record<string, any>[]> {
  const [rawEvents, rawFeedback, rawSales, rawCompetitors, rawLeads, rawCoupons, rawRecharges, rawTrials] =
    await Promise.all([
      queryScoped<any>('events'),
      queryScoped<any>('customer_feedback'),
      queryScoped<any>('sales_records'),
      queryScoped<any>('competitor_observations'),
      queryScoped<any>('leads'),
      queryScoped<any>('farm_visit_coupons').catch(() => [] as any[]),
      queryScoped<any>('app_recharges').catch(() => [] as any[]),
      queryScoped<any>('product_trials').catch(() => [] as any[]),
    ]);

  const rawEvIds = new Set(rawEvents.map((e) => e.id));
  const matchEventFilter = (r: any) => !eventId || r.eventId === eventId;
  const allFeedback = rawFeedback.filter((f) => Boolean(f.eventId && rawEvIds.has(f.eventId) && matchEventFilter(f)));
  const allSales = rawSales.filter((s) => Boolean(s.eventId && rawEvIds.has(s.eventId) && matchEventFilter(s)));
  const allCompetitors = rawCompetitors.filter((c) => Boolean(c.eventId && rawEvIds.has(c.eventId) && matchEventFilter(c)));
  const allLeads = rawLeads.filter((l) => Boolean(l.eventId && rawEvIds.has(l.eventId) && matchEventFilter(l)));
  const allCoupons = rawCoupons.filter((c) => Boolean(c.eventId && rawEvIds.has(c.eventId) && matchEventFilter(c)));
  const allRecharges = rawRecharges.filter((r) => Boolean(r.eventId && rawEvIds.has(r.eventId) && matchEventFilter(r)));
  const allTrials = rawTrials.filter((t) => Boolean(t.eventId && rawEvIds.has(t.eventId) && matchEventFilter(t)));

  const exportSources = {
    feedback: allFeedback,
    sales: allSales,
    leads: allLeads,
    coupons: allCoupons,
    recharges: allRecharges,
    trials: allTrials,
  };
  const sortedEvents = [...rawEvents]
    .map((e) => ({
      ...e,
      actualFootfall: computeEventEffectiveFootfall(e, exportSources),
      samplesDistributed: computeEventEffectiveSamples(e, allSales),
      eventExpenses: resolveEventDirectSpend(e),
    }))
    .sort((a, b) => String(b.eventDate || '').localeCompare(String(a.eventDate || '')));
  const eventMap = new Map(sortedEvents.map((e) => [e.id, e]));

  if (type === 'Customer Feedback Report') {
    const fbContacts = await getPrivateContactsMapFs('customer_feedback', allFeedback);
    return allFeedback.map((f) => ({
      Code: f.feedbackCode,
      Event: eventMap.get(f.eventId)?.name || '',
      EventCode: eventMap.get(f.eventId)?.eventCode || '',
      Date: f.feedbackDate,
      Location: f.location,
      CustomerName: f.customerName || 'Anonymous',
      CustomerPhone: fbContacts.get(f.id) || (f.contactConsent ? 'Protected' : '-'),
      Product: f.product,
      Category: f.category,
      Sentiment: f.sentiment,
      Severity: f.severity,
      Status: f.resolutionStatus,
      RecordedBy: f.assignedMemberName || '',
      Feedback: f.feedbackText,
    }));
  }
  if (type === 'Farm Visit Coupons Report') {
    const cpnContacts = await getPrivateContactsMapFs('farm_visit_coupons', allCoupons);
    return allCoupons.map((c) => ({
      Event: eventMap.get(c.eventId)?.name || '',
      EventCode: eventMap.get(c.eventId)?.eventCode || '',
      CustomerName: c.customerName || 'Walk-in Family',
      CustomerPhone: cpnContacts.get(c.id) || c.mobileMasked || '-',
      CouponsGiven: Number(c.couponsCount || 0),
      PreferredVisitDate: c.preferredVisitDate || '',
      IssuedDate: c.issuedDate || '',
      RecordedBy: c.recordedByName || '',
      Notes: c.notes || '-',
    }));
  }
  if (type === 'App Installs & Recharges Report') {
    const rchContacts = await getPrivateContactsMapFs('app_recharges', allRecharges);
    return allRecharges.map((r) => ({
      Event: eventMap.get(r.eventId)?.name || '',
      EventCode: eventMap.get(r.eventId)?.eventCode || '',
      CustomerName: r.customerName || 'App Subscriber',
      CustomerPhone: rchContacts.get(r.id) || r.mobileMasked || '-',
      AppInstalled: r.appInstalled ? 'Yes' : 'No',
      Recharged: r.recharged ? 'Yes' : 'No',
      RechargeAmountINR: Number(r.rechargeAmount || 0),
      PlanType: r.planType || '-',
      RechargeDate: r.rechargeDate || '',
      RecordedBy: r.recordedByName || '',
      Notes: r.notes || '-',
    }));
  }
  if (type === 'Product Performance Report' || type === 'Product-Wise Full Data Report') {
    type ProdRow = {
      Product: string;
      Category: string;
      EventsCount: number;
      UnitsSold: number;
      SamplingUnits: number;
      RevenueINR: number;
      TrialsCount: number;
      TrialsConverted: number;
      TotalFeedback: number;
      PositiveFeedback: number;
      ComplaintsCount: number;
      CompetitorMentions: number;
      _events: Set<string>;
    };
    const map = new Map<string, ProdRow>();
    const ensureProd = (name: string, cat?: string): ProdRow => {
      const clean = String(name || 'Other').trim();
      const catalogMatch = SIDS_FARM_PRODUCTS.find((p) => p.name.toLowerCase() === clean.toLowerCase());
      const existing = map.get(clean);
      if (existing) return existing;
      const created: ProdRow = {
        Product: clean,
        Category: cat || catalogMatch?.category || 'Dairy',
        EventsCount: 0,
        UnitsSold: 0,
        SamplingUnits: 0,
        RevenueINR: 0,
        TrialsCount: 0,
        TrialsConverted: 0,
        TotalFeedback: 0,
        PositiveFeedback: 0,
        ComplaintsCount: 0,
        CompetitorMentions: 0,
        _events: new Set<string>(),
      };
      map.set(clean, created);
      return created;
    };

    for (const s of allSales) {
      const cur = ensureProd(s.productName, s.productCategory);
      if (s.eventId) cur._events.add(s.eventId);
      if (s.recordType === 'sampling') {
        cur.SamplingUnits += Number(s.unitsSold || 0);
      } else {
        cur.UnitsSold += Number(s.unitsSold || 0);
        cur.RevenueINR += Number(s.totalRevenue || 0);
      }
    }
    for (const t of allTrials) {
      const cur = ensureProd(t.productName);
      if (t.eventId) cur._events.add(t.eventId);
      cur.TrialsCount += Number(t.trialsCount || 0);
      cur.TrialsConverted += Number(t.convertedCount || 0);
    }
    for (const f of allFeedback) {
      const cur = ensureProd(f.product);
      if (f.eventId) cur._events.add(f.eventId);
      cur.TotalFeedback += 1;
      if (f.sentiment === 'Positive') cur.PositiveFeedback += 1;
      if (
        f.sentiment === 'Negative' ||
        f.severity === 'High' ||
        f.severity === 'Critical' ||
        (f.sentiment !== 'Positive' &&
          ['Product Quality', 'Packaging', 'Availability', 'Distribution', 'Delivery', 'Customer Service', 'Pricing'].includes(
            String(f.category || '')
          ))
      ) {
        cur.ComplaintsCount += 1;
      }
    }
    for (const c of allCompetitors) {
      const cur = ensureProd(c.competitorProduct || 'Competitor Dairy');
      if (c.eventId) cur._events.add(c.eventId);
      cur.CompetitorMentions += 1;
    }

    return Array.from(map.values())
      .map(({ _events, ...rest }) => ({
        ...rest,
        EventsCount: _events.size,
      }))
      .sort((a, b) => b.RevenueINR - a.RevenueINR || b.TotalFeedback - a.TotalFeedback);
  }
  if (type === 'Competitor Intelligence Report') {
    return allCompetitors.map((c) => ({
      Event: eventMap.get(c.eventId)?.name || '',
      Location: c.location,
      Brand: c.competitorBrand,
      Product: c.competitorProduct,
      PriceINR: c.competitorPrice,
      PackSize: c.packagingSize,
      ShelfVisibility: c.shelfVisibility,
      Offers: c.promotionalOffers || '-',
      ConsumerOpinion: c.consumerOpinion || '-',
    }));
  }
  if (type === 'Location-wise Performance Report') {
    const map = new Map<
      string,
      { Location: string; Events: number; Footfall: number; Samples: number; RevenueINR: number; PorterINR: number; TotalSpendINR: number }
    >();
    for (const e of sortedEvents) {
      const cur = map.get(e.location) || {
        Location: e.location,
        Events: 0,
        Footfall: 0,
        Samples: 0,
        RevenueINR: 0,
        PorterINR: 0,
        TotalSpendINR: 0,
      };
      cur.Events += 1;
      cur.Footfall += Number(e.actualFootfall || 0);
      cur.Samples += Number(e.samplesDistributed || 0);
      cur.PorterINR += Number(e.porterCostInr || 0);
      cur.TotalSpendINR += Number(e.eventExpenses || 0);
      map.set(e.location, cur);
    }
    for (const s of allSales) {
      const loc = eventMap.get(s.eventId)?.location || s.salesLocation;
      const cur = map.get(loc);
      if (cur) cur.RevenueINR += Number(s.totalRevenue || 0);
    }
    for (const r of allRecharges) {
      const loc = eventMap.get(r.eventId)?.location;
      if (!loc) continue;
      const cur = map.get(loc);
      if (cur) cur.RevenueINR += Number(r.rechargeAmount || 0);
    }
    return Array.from(map.values()).map((row) => ({
      ...row,
      ROI_Pct: row.TotalSpendINR > 0 ? Number((((row.RevenueINR - row.TotalSpendINR) / row.TotalSpendINR) * 100).toFixed(1)) : 0,
    }));
  }
  if (type === 'Team Performance Report') {
    const map = new Map<string, { TeamLeader: string; EventsLed: number; Completed: number; FootfallReached: number; SamplesDistributed: number }>();
    for (const e of sortedEvents) {
      const cur = map.get(e.teamLeaderName) || {
        TeamLeader: e.teamLeaderName,
        EventsLed: 0,
        Completed: 0,
        FootfallReached: 0,
        SamplesDistributed: 0,
      };
      cur.EventsLed += 1;
      if (e.status === 'COMPLETED') cur.Completed += 1;
      cur.FootfallReached += Number(e.actualFootfall || 0);
      cur.SamplesDistributed += Number(e.samplesDistributed || 0);
      map.set(e.teamLeaderName, cur);
    }
    return Array.from(map.values());
  }

  const targetEvents = eventId ? sortedEvents.filter((e) => e.id === eventId) : sortedEvents;
  return targetEvents.map((e) => {
    const evSales = allSales.filter((s) => s.eventId === e.id);
    const evRecharges = allRecharges.filter((r) => r.eventId === e.id);
    const evFb = allFeedback.filter((f) => f.eventId === e.id);
    const evLeads = allLeads.filter((l) => l.eventId === e.id);
    const combinedRev =
      evSales.reduce((s, r) => s + Number(r.totalRevenue || 0), 0) +
      evRecharges.reduce((s, r) => s + Number(r.rechargeAmount || 0), 0);
    return {
      EventCode: e.eventCode,
      EventName: e.name,
      Category: e.category,
      Date: e.eventDate,
      Location: e.location,
      Venue: e.venueName,
      Status: e.status,
      Footfall: e.actualFootfall,
      Samples: e.samplesDistributed,
      RevenueINR: combinedRev,
      BudgetINR: Number(e.eventBudget || 0),
      CommunityFeeINR: Number(e.communityFeeInr || 0),
      PorterINR: Number(e.porterCostInr || 0),
      MiscINR: Number(e.miscExpenseInr || 0),
      TotalSpendINR: Number(e.eventExpenses || 0),
      Leads: evLeads.length,
      FeedbackCount: evFb.length,
      ReportStatus: e.reportStatus,
    };
  });
}

export async function getProductDrilldownFs(productQuery?: string) {
  const [rawEvents, rawSales, rawTrials, rawFeedback, rawCompetitors] = await Promise.all([
    queryScoped<any>('events'),
    queryScoped<any>('sales_records'),
    queryScoped<any>('product_trials'),
    queryScoped<any>('customer_feedback'),
    queryScoped<any>('competitor_observations'),
  ]);

  const evMap = new Map(rawEvents.map((e) => [e.id, e]));
  const liveSales = rawSales.filter((s) => Boolean(s.eventId && evMap.has(s.eventId)));
  const liveTrials = rawTrials.filter((t) => Boolean(t.eventId && evMap.has(t.eventId)));
  const liveFeedback = rawFeedback.filter((f) => Boolean(f.eventId && evMap.has(f.eventId)));
  const liveCompetitors = rawCompetitors.filter((c) => Boolean(c.eventId && evMap.has(c.eventId)));

  const productOptionsSet = new Set<string>(SIDS_FARM_PRODUCTS.map((p) => p.name));
  liveSales.forEach((s) => s.productName && productOptionsSet.add(String(s.productName).trim()));
  liveTrials.forEach((t) => t.productName && productOptionsSet.add(String(t.productName).trim()));
  liveFeedback.forEach((f) => f.product && productOptionsSet.add(String(f.product).trim()));
  const availableProducts = Array.from(productOptionsSet);

  const q = String(productQuery || '').trim().toLowerCase();
  const matchesProduct = (val: unknown) => {
    const clean = String(val || '').trim().toLowerCase();
    if (!q) return false;
    return clean === q || clean.includes(q);
  };

  if (!q) {
    return {
      availableProducts,
      summary: null,
      salesRows: [],
      trialRows: [],
      feedbackRows: [],
      competitorRows: [],
      exportRows: [],
    };
  }

  const matchedSales = liveSales
    .filter((s) => matchesProduct(s.productName))
    .map((s) => ({
      ...s,
      eventName: evMap.get(s.eventId)?.name || '',
      eventCode: evMap.get(s.eventId)?.eventCode || '',
    }))
    .sort((a, b) => String(b.salesDate || '').localeCompare(String(a.salesDate || '')));

  const matchedTrials = liveTrials
    .filter((t) => matchesProduct(t.productName))
    .map((t) => ({
      ...t,
      eventName: evMap.get(t.eventId)?.name || '',
      eventCode: evMap.get(t.eventId)?.eventCode || '',
    }))
    .sort((a, b) => String(b.trialDate || '').localeCompare(String(a.trialDate || '')));

  const matchedFeedbackRaw = liveFeedback.filter((f) => matchesProduct(f.product));
  const fbContacts = await getPrivateContactsMapFs('customer_feedback', matchedFeedbackRaw);
  const matchedFeedback = matchedFeedbackRaw
    .map((f) => ({
      ...f,
      customerPhone: fbContacts.get(f.id) || (f.contactConsent ? 'Protected' : null),
      eventName: evMap.get(f.eventId)?.name || '',
      eventCode: evMap.get(f.eventId)?.eventCode || '',
    }))
    .sort((a, b) => String(b.feedbackDate || '').localeCompare(String(a.feedbackDate || '')));

  const matchedCompetitors = liveCompetitors
    .filter((c) => matchesProduct(c.competitorProduct) || matchesProduct(c.consumerOpinion))
    .map((c) => ({
      ...c,
      eventName: evMap.get(c.eventId)?.name || '',
      eventCode: evMap.get(c.eventId)?.eventCode || '',
    }));

  const unitsSold = matchedSales
    .filter((s) => s.recordType !== 'sampling')
    .reduce((sum, s) => sum + Number(s.unitsSold || 0), 0);
  const samplingUnits = matchedSales
    .filter((s) => s.recordType === 'sampling')
    .reduce((sum, s) => sum + Number(s.unitsSold || 0), 0);
  const revenueInr = matchedSales.reduce((sum, s) => sum + Number(s.totalRevenue || 0), 0);
  const purchasersCount = matchedSales.reduce((sum, s) => sum + Number(s.purchasersCount || 0), 0);
  const trialsCount = matchedTrials.reduce((sum, t) => sum + Number(t.trialsCount || 0), 0);
  const trialsConverted = matchedTrials.reduce((sum, t) => sum + Number(t.convertedCount || 0), 0);
  const positiveCount = matchedFeedback.filter((f) => f.sentiment === 'Positive').length;
  const complaintsCount = matchedFeedback.filter(
    (f) =>
      f.sentiment === 'Negative' ||
      f.severity === 'High' ||
      f.severity === 'Critical' ||
      (f.sentiment !== 'Positive' &&
        ['Product Quality', 'Packaging', 'Availability', 'Distribution', 'Delivery', 'Customer Service', 'Pricing'].includes(
          String(f.category || '')
        ))
  ).length;
  const eventIdSet = new Set([
    ...matchedSales.map((s) => s.eventId),
    ...matchedTrials.map((t) => t.eventId),
    ...matchedFeedback.map((f) => f.eventId),
  ]);

  const exportRows: Record<string, any>[] = [
    ...matchedSales.map((s) => ({
      RecordType: `Sale (${s.recordType})`,
      Product: s.productName,
      Date: s.salesDate,
      Event: s.eventName,
      EventCode: s.eventCode,
      Location: s.salesLocation,
      CustomerName: s.customerName || '-',
      CustomerPhone: '-',
      Units: Number(s.unitsSold || 0),
      RevenueINR: Number(s.totalRevenue || 0),
      SentimentOrStatus: s.recordType,
      Details: `${s.unitsSold} units @ INR ${s.unitPrice} (${s.purchasersCount} purchasers)`,
    })),
    ...matchedFeedback.map((f) => ({
      RecordType: 'Customer Feedback',
      Product: f.product,
      Date: f.feedbackDate,
      Event: f.eventName,
      EventCode: f.eventCode,
      Location: f.location,
      CustomerName: f.customerName || 'Anonymous',
      CustomerPhone: f.customerPhone || '-',
      Units: 0,
      RevenueINR: 0,
      SentimentOrStatus: `${f.sentiment} (${f.severity}) · ${f.category}`,
      Details: f.feedbackText,
    })),
    ...matchedTrials.map((t) => ({
      RecordType: 'Product Trial',
      Product: t.productName,
      Date: t.trialDate,
      Event: t.eventName,
      EventCode: t.eventCode,
      Location: evMap.get(t.eventId)?.location || '-',
      CustomerName: '-',
      CustomerPhone: '-',
      Units: Number(t.trialsCount || 0),
      RevenueINR: 0,
      SentimentOrStatus: `${t.convertedCount} converted`,
      Details: `${t.trialsCount} trials, ${t.convertedCount} purchased`,
    })),
    ...matchedCompetitors.map((c) => ({
      RecordType: 'Competitor Mention',
      Product: c.competitorProduct,
      Date: evMap.get(c.eventId)?.eventDate || '-',
      Event: c.eventName,
      EventCode: c.eventCode,
      Location: c.location,
      CustomerName: c.competitorBrand,
      CustomerPhone: '-',
      Units: 0,
      RevenueINR: Number(c.competitorPrice || 0),
      SentimentOrStatus: c.shelfVisibility,
      Details: c.consumerOpinion || c.promotionalOffers || '-',
    })),
  ];

  return {
    availableProducts,
    summary: {
      query: productQuery?.trim() || '',
      unitsSold,
      samplingUnits,
      revenueInr,
      purchasersCount,
      trialsCount,
      trialsConverted,
      conversionRatePct: trialsCount > 0 ? Number(((trialsConverted / trialsCount) * 100).toFixed(1)) : 0,
      feedbackCount: matchedFeedback.length,
      positiveCount,
      complaintsCount,
      eventsCount: eventIdSet.size,
      competitorCount: matchedCompetitors.length,
    },
    salesRows: matchedSales,
    trialRows: matchedTrials,
    feedbackRows: matchedFeedback,
    competitorRows: matchedCompetitors,
    exportRows,
  };
}

// ---------------- NOTIFICATIONS & AUDIT LOGS ----------------

export async function listNotificationsFs(): Promise<NotificationItem[]> {
  const rows = await queryScoped<any>('notifications');
  return rows
    .map((n) => ({ ...n, createdAt: toIso(n.createdAt) } as NotificationItem))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 50);
}

export function subscribeUnreadNotificationsCount(onCount: (count: number) => void): () => void {
  const u = auth.currentUser;
  if (!u) return () => {};
  const readAll = isBootstrapUser(u) || cachedUserIsFullTimer;
  if (readAll) {
    return onSnapshot(
      collection(db, 'notifications'),
      (snap) => {
        onCount(snap.docs.filter((d) => !d.data()?.isRead).length);
      },
      () => {}
    );
  }
  return onSnapshot(
    query(collection(db, 'notifications'), where('authorizedUids', 'array-contains', u.uid)),
    (snap) => {
      onCount(snap.docs.filter((d) => !d.data()?.isRead).length);
    },
    () => {}
  );
}

export function subscribeLeadershipNotificationsFeed(
  onNewNotification: (item: NotificationItem) => void
): () => void {
  const u = auth.currentUser;
  if (!u) return () => {};
  const readAll = isBootstrapUser(u) || cachedUserIsFullTimer;
  if (!readAll) return () => {};

  let initialized = false;
  const seenIds = new Set<string>();

  return onSnapshot(
    collection(db, 'notifications'),
    (snap) => {
      if (!initialized) {
        for (const d of snap.docs) {
          seenIds.add(d.id);
        }
        initialized = true;
        return;
      }

      for (const change of snap.docChanges()) {
        if (change.type !== 'added') continue;
        if (seenIds.has(change.doc.id)) continue;
        seenIds.add(change.doc.id);

        const raw = change.doc.data() || {};
        if (raw.isRead || raw.isDemo) continue;

        const item: NotificationItem = {
          id: change.doc.id,
          eventId: raw.eventId || null,
          type: String(raw.type || 'ALERT'),
          title: String(raw.title || 'Milestone Reached'),
          message: String(raw.message || ''),
          severity: raw.severity || 'info',
          isRead: Boolean(raw.isRead),
          createdAt: toIso(raw.createdAt),
        };
        onNewNotification(item);
      }
    },
    () => {}
  );
}

export async function markNotificationReadFs(id: string) {
  requireCurrentUser();
  try {
    await updateDoc(doc(db, 'notifications', id), {
      isRead: true,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `notifications/${id}`);
  }
}

export async function markAllNotificationsReadFs() {
  const rows = await listNotificationsFs();
  for (const n of rows.filter((x) => !x.isRead)) {
    try {
      await updateDoc(doc(db, 'notifications', n.id), {
        isRead: true,
        updatedAt: serverTimestamp(),
      });
    } catch {
      // skip if user lacks permission on someone else's alert
    }
  }
}

export async function listAuditLogsFs() {
  const u = requireCurrentUser();
  try {
    const snap = isBootstrapUser(u)
      ? await getDocs(collection(db, 'audit_logs'))
      : await getDocs(query(collection(db, 'audit_logs'), where('userId', '==', u.uid)));
    return snap.docs
      .map((d) => ({ id: d.id, ...d.data(), createdAt: toIso(d.data().createdAt) }))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 100);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'audit_logs');
  }
}

// ---------------- DEMO DATASET SEED & CLEAR ----------------

export interface SeedDemoDatasetResponse {
  alreadySeeded: boolean;
  eventsCount: number;
  salesCount?: number;
  feedbackCount?: number;
  trialsCount?: number;
  couponsCount?: number;
  rechargesCount?: number;
  leadsCount?: number;
  competitorsCount?: number;
  attendanceCount?: number;
  travelTripsCount?: number;
  reportsCount?: number;
}

export const DEMO_BOOTSTRAP_VERSION = 'v2_full_1m';

let seedDemoInFlight: Promise<SeedDemoDatasetResponse> | null = null;

export async function seedDemoDatasetFs(
  currentUser: DbUser,
  options?: { forceReplace?: boolean }
): Promise<SeedDemoDatasetResponse> {
  if (!isUserFullTimerOrLeader(currentUser)) {
    throw new Error('Only Marketing Executives, Team Leaders, or Leadership can load mock datasets.');
  }

  if (seedDemoInFlight) {
    return seedDemoInFlight;
  }

  const runSeed = async (): Promise<SeedDemoDatasetResponse> => {
    const existingEvents = await queryScoped<any>('events');
    const existingDemoEvents = existingEvents.filter((e) => e.isDemo === true);
    if (existingDemoEvents.length >= 11 && !options?.forceReplace) {
      const bootSnap = await getDoc(doc(db, 'settings', 'demo_bootstrap')).catch(() => null);
      const bootData = bootSnap?.exists() ? bootSnap.data() : null;
      if (bootData?.initialized === true && bootData?.version === DEMO_BOOTSTRAP_VERSION) {
        return { alreadySeeded: true, eventsCount: existingDemoEvents.length };
      }
    }

    // Always clean up any partial, legacy, or previously seeded demo records before writing fresh records
    await clearDemoDatasetFs({ keepBootstrapState: true });

    const u = requireCurrentUser();
    const authorizedUids = await getTeamAuthorizedUids(u.uid);

    try {
      const stats = await writeOneMonthDemoDataset({
        uid: u.uid,
        currentUser,
        authorizedUids,
      });
      await setDoc(doc(db, 'settings', 'demo_bootstrap'), {
        initialized: true,
        version: DEMO_BOOTSTRAP_VERSION,
        clearedByUser: false,
        seededBy: u.uid,
        updatedAt: serverTimestamp(),
      }).catch(() => {});
      await logAuditFs(currentUser, 'SEED_ONE_MONTH_DEMO_DATASET', 'system', 'demo', { ...stats }, true);
      return { alreadySeeded: false, ...stats };
    } catch (error) {
      const stepPath = String((error as any)?.batchStep || 'demo_seed');
      handleFirestoreError(error, OperationType.WRITE, stepPath);
    }
  };

  seedDemoInFlight = runSeed().finally(() => {
    seedDemoInFlight = null;
  });
  return seedDemoInFlight;
}

export async function clearDemoDatasetFs(options?: { keepBootstrapState?: boolean }) {
  const collections = [
    'travel_trips',
    'email_logs',
    'event_reports',
    'ai_analyses',
    'notifications',
    'competitor_observations',
    'app_recharges',
    'farm_visit_coupons',
    'leads',
    'product_trials',
    'sales_records',
    'customer_feedback',
    'event_media',
    'btl_recces',
    'events',
  ];

  for (const colName of collections) {
    const rows = await queryScoped<any>(colName).catch(() => []);
    for (const r of rows.filter((x) => x.isDemo === true)) {
      try {
        if (colName === 'events') {
          const [tms, prods, atts] = await Promise.all([
            getDocs(collection(db, 'events', r.id, 'team_members')).catch(() => ({ docs: [] as any[] })),
            getDocs(collection(db, 'events', r.id, 'products')).catch(() => ({ docs: [] as any[] })),
            getDocs(collection(db, 'events', r.id, 'attendance')).catch(() => ({ docs: [] as any[] })),
          ]);
          for (const d of tms.docs) await deleteDoc(d.ref).catch(() => {});
          for (const d of prods.docs) await deleteDoc(d.ref).catch(() => {});
          for (const d of atts.docs) await deleteDoc(d.ref).catch(() => {});
        } else if (colName === 'btl_recces') {
          await deleteDoc(doc(db, 'btl_recces', r.id, 'restricted_payment', 'bank_details')).catch(() => {});
        } else if (PRIVATE_CONTACT_COLLECTIONS.has(colName)) {
          await deleteDoc(doc(db, colName, r.id, 'private', 'contact')).catch(() => {});
        }
        await deleteDoc(doc(db, colName, r.id));
      } catch (err) {
        console.warn(`Failed deleting demo doc ${colName}/${r.id}:`, err);
      }
    }
  }

  // Also sweep any orphaned subcollections left by earlier deterministic IDs (legacy v1/v2 runs)
  const legacyEventIds = Array.from({ length: 15 }, (_, i) => `demo_ev_${i + 1}`);
  await Promise.all(
    legacyEventIds.map(async (evId) => {
      const [tms, prods, atts] = await Promise.all([
        getDocs(collection(db, 'events', evId, 'team_members')).catch(() => ({ docs: [] as any[] })),
        getDocs(collection(db, 'events', evId, 'products')).catch(() => ({ docs: [] as any[] })),
        getDocs(collection(db, 'events', evId, 'attendance')).catch(() => ({ docs: [] as any[] })),
      ]);
      for (const d of tms.docs) await deleteDoc(d.ref).catch(() => {});
      for (const d of prods.docs) await deleteDoc(d.ref).catch(() => {});
      for (const d of atts.docs) await deleteDoc(d.ref).catch(() => {});
      await deleteDoc(doc(db, 'events', evId)).catch(() => {});
    })
  ).catch(() => {});

  const legacyPrivateGroups: { col: string; prefix: string; max: number }[] = [
    { col: 'customer_feedback', prefix: 'demo_fb_', max: 30 },
    { col: 'farm_visit_coupons', prefix: 'demo_cpn_', max: 20 },
    { col: 'app_recharges', prefix: 'demo_rch_', max: 20 },
    { col: 'leads', prefix: 'demo_l', max: 20 },
  ];
  await Promise.all(
    legacyPrivateGroups.flatMap(({ col, prefix, max }) =>
      Array.from({ length: max }, (_, i) =>
        deleteDoc(doc(db, col, `${prefix}${i + 1}`, 'private', 'contact')).catch(() => {})
      )
    )
  ).catch(() => {});

  if (!options?.keepBootstrapState) {
    const u = auth.currentUser;
    if (u) {
      await setDoc(doc(db, 'settings', 'demo_bootstrap'), {
        initialized: false,
        version: DEMO_BOOTSTRAP_VERSION,
        clearedByUser: true,
        seededBy: u.uid,
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    }
  }
}

export async function ensureOneMonthDemoBootstrapFs(
  currentUser: DbUser
): Promise<{ seeded: boolean; eventsCount?: number }> {
  if (!isUserFullTimerOrLeader(currentUser)) {
    return { seeded: false };
  }
  requireCurrentUser();
  const sentinelRef = doc(db, 'settings', 'demo_bootstrap');
  try {
    const snap = await getDoc(sentinelRef);
    if (snap.exists()) {
      const d = snap.data() || {};
      if (d.clearedByUser === true) {
        return { seeded: false };
      }
      if (d.version === DEMO_BOOTSTRAP_VERSION && d.initialized === true) {
        return { seeded: false };
      }
    }
    const res = await seedDemoDatasetFs(currentUser, { forceReplace: true });
    return { seeded: !res.alreadySeeded, eventsCount: res.eventsCount };
  } catch (err) {
    console.warn('Auto 1-month demo bootstrap skipped:', err);
    return { seeded: false };
  }
}

export interface TeamProductivityDataset {
  directoryMembers: {
    uid: string | null;
    name: string;
    email: string | null;
    roleName: UserRole;
    memberTier: MemberTier;
    region: string;
    source: 'active' | 'invited' | 'event';
  }[];
  events: BtlEvent[];
  eventTeamMembers: { eventId: string; memberName: string; roleInEvent: string }[];
  attendance: (EventAttendanceItem & { eventName?: string; eventCode?: string })[];
  feedback: any[];
  sales: any[];
  coupons: any[];
  recharges: any[];
  media: any[];
  trials: any[];
  leads: any[];
  competitors: any[];
}

export async function listTeamProductivityDataFs(currentUser: DbUser): Promise<TeamProductivityDataset> {
  try {
    const [
      allEventsRaw,
      allFeedback,
      allSales,
      allCoupons,
      allRecharges,
      allMedia,
      allTrials,
      allLeads,
      allComp,
      dirSnap,
      polSnap,
    ] = await Promise.all([
      queryScoped<any>('events'),
      queryScoped<any>('customer_feedback'),
      queryScoped<any>('sales_records'),
      queryScoped<any>('farm_visit_coupons'),
      queryScoped<any>('app_recharges'),
      queryScoped<any>('event_media'),
      queryScoped<any>('product_trials'),
      queryScoped<any>('leads'),
      queryScoped<any>('competitor_observations'),
      getDocs(query(collection(db, 'team_directory'), where('isActive', '==', true))).catch(() => ({ docs: [] as any[] })),
      isUserFullTimerOrLeader(currentUser)
        ? getDocs(collection(db, 'access_policies')).catch(() => ({ docs: [] as any[] }))
        : Promise.resolve({ docs: [] as any[] }),
    ]);

    const events: BtlEvent[] = allEventsRaw
      .map((e) => ({ ...e, createdAt: toIso(e.createdAt) } as BtlEvent))
      .sort((a, b) => String(b.eventDate || '').localeCompare(String(a.eventDate || '')));

    const evMap = new Map<string, BtlEvent>(events.map((e) => [e.id, e]));
    const hasEvent = (r: any) => Boolean(r?.eventId && evMap.has(r.eventId));
    const liveFeedback = allFeedback.filter(hasEvent);
    const liveSales = allSales.filter(hasEvent);
    const liveCoupons = allCoupons.filter(hasEvent);
    const liveRecharges = allRecharges.filter(hasEvent);
    const liveMedia = allMedia.filter(hasEvent);
    const liveTrials = allTrials.filter(hasEvent);
    const liveLeads = allLeads.filter(hasEvent);
    const liveComp = allComp.filter(hasEvent);

    const scopedEvents = events.slice(0, 40);
    const subResults = await Promise.all(
      scopedEvents.map(async (ev) => {
        const [attSnap, tmSnap] = await Promise.all([
          getDocs(collection(db, 'events', ev.id, 'attendance')).catch(() => ({ docs: [] as any[] })),
          getDocs(collection(db, 'events', ev.id, 'team_members')).catch(() => ({ docs: [] as any[] })),
        ]);
        return { ev, attSnap, tmSnap };
      })
    );

    const attendance: (EventAttendanceItem & { eventName?: string; eventCode?: string })[] = [];
    const eventTeamMembers: { eventId: string; memberName: string; roleInEvent: string }[] = [];

    for (const { ev, attSnap, tmSnap } of subResults) {
      for (const d of attSnap.docs) {
        const data = d.data() as any;
        attendance.push({
          id: d.id,
          ...data,
          eventName: ev.name,
          eventCode: ev.eventCode,
          createdAt: toIso(data.createdAt),
          updatedAt: toIso(data.updatedAt),
        });
      }
      for (const d of tmSnap.docs) {
        const data = d.data() as any;
        if (data.memberName) {
          eventTeamMembers.push({
            eventId: ev.id,
            memberName: String(data.memberName).trim(),
            roleInEvent: String(data.roleInEvent || 'Field Member'),
          });
        }
      }
    }

    const policyByName = new Map<
      string,
      { email: string; name: string; memberTier: MemberTier; roleName: UserRole; region: string }
    >();
    for (const p of polSnap.docs) {
      const pd = p.data() as any;
      if (pd.isActive === false) continue;
      const pEmail = String(pd.email || '').trim().toLowerCase();
      const pName = String(pd.name || (pEmail ? pEmail.split('@')[0] : '')).trim();
      if (pName) {
        policyByName.set(pName.toLowerCase(), {
          email: pEmail,
          name: pName,
          memberTier: pd.memberTier === 'Full-Timer' ? 'Full-Timer' : 'Intern',
          roleName: (pd.roleName as UserRole) || 'Team Member',
          region: String(pd.region || 'Hyderabad'),
        });
      }
    }

    const uidToMember = new Map<
      string,
      { uid: string; name: string; roleName: UserRole; memberTier: MemberTier; region: string; email?: string | null }
    >();
    const memberByKey = new Map<
      string,
      TeamProductivityDataset['directoryMembers'][number]
    >();

    for (const d of dirSnap.docs) {
      const data = d.data() as any;
      const uid = String(data.uid || d.id);
      const name = String(data.name || '').trim();
      if (!name) continue;
      const roleName = (data.roleName as UserRole) || 'Team Member';
      const memberTier: MemberTier =
        (data.memberTier as MemberTier) ||
        (roleName === 'Leadership Team' || roleName === 'Team Leader' ? 'Full-Timer' : 'Intern');
      const pol = policyByName.get(name.toLowerCase());
      const email = pol?.email || (uid === currentUser.uid ? currentUser.email : null);
      const region = String(data.region || pol?.region || 'Hyderabad');

      uidToMember.set(uid, { uid, name, roleName, memberTier, region, email });
      memberByKey.set(name.toLowerCase(), {
        uid,
        name,
        email,
        roleName,
        memberTier,
        region,
        source: 'active',
      });
    }

    if (currentUser?.uid && !uidToMember.has(currentUser.uid)) {
      uidToMember.set(currentUser.uid, {
        uid: currentUser.uid,
        name: currentUser.name,
        roleName: currentUser.roleName,
        memberTier:
          currentUser.memberTier || (isUserFullTimerOrLeader(currentUser) ? 'Full-Timer' : 'Intern'),
        region: String(currentUser.region || 'Hyderabad'),
        email: currentUser.email || null,
      });
      if (!memberByKey.has(currentUser.name.toLowerCase())) {
        memberByKey.set(currentUser.name.toLowerCase(), {
          uid: currentUser.uid,
          name: currentUser.name,
          email: currentUser.email || null,
          roleName: currentUser.roleName,
          memberTier:
            currentUser.memberTier || (isUserFullTimerOrLeader(currentUser) ? 'Full-Timer' : 'Intern'),
          region: String(currentUser.region || 'Hyderabad'),
          source: 'active',
        });
      }
    }

    for (const [k, pol] of policyByName.entries()) {
      if (!memberByKey.has(k)) {
        memberByKey.set(k, {
          uid: null,
          name: pol.name,
          email: pol.email,
          roleName: pol.roleName,
          memberTier: pol.memberTier,
          region: pol.region,
          source: 'invited',
        });
      }
    }

    const ensureRosterName = (rawName: string | null | undefined, roleHint?: string) => {
      const clean = String(rawName || '').trim();
      if (!clean) return;
      const k = clean.toLowerCase();
      if (!memberByKey.has(k)) {
        const isIntern = String(roleHint || '').toLowerCase().includes('intern');
        const isLeader = String(roleHint || '').toLowerCase().includes('poc') || String(roleHint || '').toLowerCase().includes('lead');
        memberByKey.set(k, {
          uid: null,
          name: clean,
          email: null,
          roleName: isLeader ? 'Team Leader' : 'Team Member',
          memberTier: isIntern ? 'Intern' : 'Full-Timer',
          region: 'Hyderabad',
          source: 'event',
        });
      }
    };

    for (const tm of eventTeamMembers) ensureRosterName(tm.memberName, tm.roleInEvent);
    for (const att of attendance) ensureRosterName(att.memberName, att.roleInEvent);
    for (const ev of events) {
      ensureRosterName(ev.teamLeaderName, 'POC / Event Lead');
      if (Array.isArray(ev.assignedMemberNames)) {
        for (const nm of ev.assignedMemberNames) ensureRosterName(nm, 'Field Member');
      }
    }

    const resolveDemoOrIsoDate = (explicitDate: string | null | undefined, createdIso: string, eventId: string, isDemo?: boolean) => {
      const cleanExplicit = String(explicitDate || '').trim().slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(cleanExplicit)) return cleanExplicit;
      if (isDemo) {
        const ev = evMap.get(eventId);
        if (ev?.eventDate && /^\d{4}-\d{2}-\d{2}$/.test(ev.eventDate.slice(0, 10))) {
          return ev.eventDate.slice(0, 10);
        }
      }
      return createdIso.slice(0, 10);
    };

    return {
      directoryMembers: Array.from(memberByKey.values()).sort((a, b) => a.name.localeCompare(b.name)),
      events,
      eventTeamMembers,
      attendance,
      feedback: liveFeedback.map((f) => {
        const actorUid = f.createdBy || null;
        const createdIso = toIso(f.createdAt);
        return {
          ...f,
          actorUid,
          actorName: f.assignedMemberName || (actorUid ? uidToMember.get(actorUid)?.name : null) || null,
          hasExplicitActorName: Boolean(f.assignedMemberName),
          activityDate: resolveDemoOrIsoDate(f.feedbackDate, createdIso, f.eventId, f.isDemo),
          eventName: evMap.get(f.eventId)?.name || '',
          createdAt: createdIso,
        };
      }),
      sales: liveSales.map((s) => {
        const actorUid = s.createdBy || null;
        const createdIso = toIso(s.createdAt);
        return {
          ...s,
          actorUid,
          actorName: (actorUid ? uidToMember.get(actorUid)?.name : null) || null,
          hasExplicitActorName: false,
          activityDate: resolveDemoOrIsoDate(s.salesDate, createdIso, s.eventId, s.isDemo),
          eventName: evMap.get(s.eventId)?.name || '',
          createdAt: createdIso,
        };
      }),
      coupons: liveCoupons.map((c) => {
        const actorUid = c.recordedBy || c.createdBy || null;
        const createdIso = toIso(c.createdAt);
        return {
          ...c,
          actorUid,
          actorName: c.recordedByName || (actorUid ? uidToMember.get(actorUid)?.name : null) || null,
          hasExplicitActorName: Boolean(c.recordedByName),
          activityDate: resolveDemoOrIsoDate(c.issuedDate, createdIso, c.eventId, c.isDemo),
          eventName: evMap.get(c.eventId)?.name || '',
          createdAt: createdIso,
        };
      }),
      recharges: liveRecharges.map((r) => {
        const actorUid = r.recordedBy || r.createdBy || null;
        const createdIso = toIso(r.createdAt);
        return {
          ...r,
          actorUid,
          actorName: r.recordedByName || (actorUid ? uidToMember.get(actorUid)?.name : null) || null,
          hasExplicitActorName: Boolean(r.recordedByName),
          activityDate: resolveDemoOrIsoDate(r.rechargeDate, createdIso, r.eventId, r.isDemo),
          eventName: evMap.get(r.eventId)?.name || '',
          createdAt: createdIso,
        };
      }),
      media: liveMedia.map((m) => {
        const actorUid = m.uploadedBy || m.createdBy || null;
        const uploadedIso = toIso(m.uploadedAt);
        return {
          ...m,
          actorUid,
          actorName: m.uploadedByName || (actorUid ? uidToMember.get(actorUid)?.name : null) || null,
          hasExplicitActorName: Boolean(m.uploadedByName),
          activityDate: resolveDemoOrIsoDate(null, uploadedIso, m.eventId, m.isDemo),
          eventName: evMap.get(m.eventId)?.name || '',
          uploadedAt: uploadedIso,
        };
      }),
      trials: liveTrials.map((t) => {
        const actorUid = t.createdBy || null;
        const createdIso = toIso(t.createdAt);
        return {
          ...t,
          actorUid,
          actorName: (actorUid ? uidToMember.get(actorUid)?.name : null) || null,
          hasExplicitActorName: false,
          activityDate: resolveDemoOrIsoDate(t.trialDate, createdIso, t.eventId, t.isDemo),
          eventName: evMap.get(t.eventId)?.name || '',
          createdAt: createdIso,
        };
      }),
      leads: liveLeads.map((l) => {
        const actorUid = l.recordedBy || l.createdBy || null;
        const createdIso = toIso(l.createdAt);
        return {
          ...l,
          actorUid,
          actorName: l.recordedByName || (actorUid ? uidToMember.get(actorUid)?.name : null) || null,
          hasExplicitActorName: Boolean(l.recordedByName),
          activityDate: resolveDemoOrIsoDate(l.leadDate, createdIso, l.eventId, l.isDemo),
          eventName: evMap.get(l.eventId)?.name || '',
          createdAt: createdIso,
        };
      }),
      competitors: liveComp.map((c) => {
        const actorUid = c.createdBy || null;
        const createdIso = toIso(c.createdAt);
        return {
          ...c,
          actorUid,
          actorName: c.recordedByName || (actorUid ? uidToMember.get(actorUid)?.name : null) || null,
          hasExplicitActorName: Boolean(c.recordedByName),
          activityDate: resolveDemoOrIsoDate(null, createdIso, c.eventId, c.isDemo),
          eventName: evMap.get(c.eventId)?.name || '',
          createdAt: createdIso,
        };
      }),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'team_productivity');
  }
}

// ---------------- GPS-TRACKED TRAVEL ALLOWANCE (INR 4 / KM) ----------------

export function haversineDistanceKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

function clampLat(v: number): number {
  return Math.max(-90, Math.min(90, Number(v) || 0));
}

function clampLng(v: number): number {
  return Math.max(-180, Math.min(180, Number(v) || 0));
}

export async function startTravelTripFs(
  currentUser: DbUser,
  event: Pick<BtlEvent, 'id' | 'eventCode' | 'fmNumber' | 'smNumber' | 'name' | 'location' | 'venueName'>,
  payload: {
    startLat: number;
    startLng: number;
    tripDirection?: TravelTripDirection;
    routeDistanceKm?: number | null;
    notes?: string | null;
  }
): Promise<TravelTripItem> {
  const u = requireCurrentUser();
  const id = makeId('trv');
  const authorizedUids = await getTeamAuthorizedUids(u.uid);
  const resolvedTier: MemberTier =
    currentUser.memberTier === 'Full-Timer' || isUserFullTimerOrLeader(currentUser) ? 'Full-Timer' : 'Intern';
  const startedAtIso = new Date().toISOString();
  const tripDate = getTodayIsoLocal();
  const tripDirection: TravelTripDirection = payload.tripDirection === 'TO_HOME' ? 'TO_HOME' : 'TO_EVENT';
  const fmCode = event.fmNumber || event.smNumber;
  const cleanCode = trunc(fmCode ? `FM ${fmCode}` : event.eventCode, 64);
  const cleanLocation = trunc(
    event.venueName && event.venueName !== event.location
      ? `${event.venueName}, ${event.location}`
      : event.location,
    200
  );
  const docData = {
    eventId: trunc(event.id, 128),
    eventCode: cleanCode,
    eventName: trunc(event.name, 200),
    eventLocation: cleanLocation,
    tripDate,
    tripDirection,
    userId: u.uid,
    userName: trunc(currentUser.name, 120),
    userTier: resolvedTier,
    status: 'IN_PROGRESS' as const,
    startLat: clampLat(payload.startLat),
    startLng: clampLng(payload.startLng),
    endLat: null,
    endLng: null,
    routeDistanceKm:
      payload.routeDistanceKm !== undefined && payload.routeDistanceKm !== null
        ? Math.max(0, Math.min(500, Number(payload.routeDistanceKm.toFixed(2))))
        : null,
    gpsTrackedKm: 0,
    trackedDistanceKm: 0,
    trackedPointsCount: 1,
    ratePerKm: TRAVEL_RATE_PER_KM,
    allowanceAmountInr: 0,
    verificationMethod: 'GPS_LIVE' as const,
    startedAtIso,
    endedAtIso: null,
    notes: payload.notes ? trunc(payload.notes, 400) : null,
    isDemo: false,
    createdBy: u.uid,
    authorizedUids,
    startedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'travel_trips', id), docData);
    await logAuditFs(currentUser, 'START_TRAVEL_TRIP', 'travel_trip', id, {
      eventId: event.id,
      eventName: event.name,
      tripDirection,
      startLat: docData.startLat,
      startLng: docData.startLng,
    });
    return {
      id,
      ...docData,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `travel_trips/${id}`);
  }
}

export async function updateTravelTripRouteFs(
  tripId: string,
  payload: { routeDistanceKm: number | null; gpsTrackedKm?: number; trackedPointsCount?: number }
) {
  requireCurrentUser();
  try {
    const updatePayload: Record<string, unknown> = {
      routeDistanceKm:
        payload.routeDistanceKm !== null
          ? Math.max(0, Math.min(500, Number(payload.routeDistanceKm.toFixed(2))))
          : null,
      updatedAt: serverTimestamp(),
    };
    if (payload.gpsTrackedKm !== undefined) {
      updatePayload.gpsTrackedKm = Math.max(0, Math.min(500, Number(payload.gpsTrackedKm.toFixed(2))));
    }
    if (payload.trackedPointsCount !== undefined) {
      updatePayload.trackedPointsCount = Math.max(0, Math.min(20000, Math.round(payload.trackedPointsCount)));
    }
    await updateDoc(doc(db, 'travel_trips', tripId), updatePayload);
  } catch (error) {
    console.warn('Route metadata checkpoint skipped:', error);
  }
}

export async function completeTravelTripFs(
  tripId: string,
  currentUser: DbUser,
  payload: {
    endLat: number;
    endLng: number;
    routeDistanceKm?: number | null;
    gpsTrackedKm: number;
    trackedDistanceKm: number;
    trackedPointsCount: number;
    verificationMethod: TravelVerificationMethod;
    notes?: string | null;
  }
): Promise<{ trackedDistanceKm: number; allowanceAmountInr: number }> {
  requireCurrentUser();
  const cleanTrackedKm = Math.max(0, Math.min(500, Number(payload.trackedDistanceKm.toFixed(2))));
  const cleanGpsKm = Math.max(0, Math.min(500, Number(payload.gpsTrackedKm.toFixed(2))));
  const cleanRouteKm =
    payload.routeDistanceKm !== undefined && payload.routeDistanceKm !== null
      ? Math.max(0, Math.min(500, Number(payload.routeDistanceKm.toFixed(2))))
      : null;
  const allowanceAmountInr = Math.min(5000, Math.round(cleanTrackedKm * TRAVEL_RATE_PER_KM * 100) / 100);
  const endedAtIso = new Date().toISOString();

  try {
    await updateDoc(doc(db, 'travel_trips', tripId), {
      endLat: clampLat(payload.endLat),
      endLng: clampLng(payload.endLng),
      routeDistanceKm: cleanRouteKm,
      gpsTrackedKm: cleanGpsKm,
      trackedDistanceKm: cleanTrackedKm,
      trackedPointsCount: Math.max(0, Math.min(20000, Math.round(payload.trackedPointsCount))),
      allowanceAmountInr,
      status: 'COMPLETED',
      verificationMethod: payload.verificationMethod,
      endedAtIso,
      notes: payload.notes ? trunc(payload.notes, 400) : null,
      updatedAt: serverTimestamp(),
    });
    await logAuditFs(currentUser, 'COMPLETE_TRAVEL_TRIP', 'travel_trip', tripId, {
      trackedDistanceKm: cleanTrackedKm,
      gpsTrackedKm: cleanGpsKm,
      routeDistanceKm: cleanRouteKm,
      allowanceAmountInr,
      ratePerKm: TRAVEL_RATE_PER_KM,
    });
    return { trackedDistanceKm: cleanTrackedKm, allowanceAmountInr };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `travel_trips/${tripId}`);
  }
}

export async function cancelTravelTripFs(tripId: string, currentUser: DbUser, reason?: string) {
  requireCurrentUser();
  try {
    await updateDoc(doc(db, 'travel_trips', tripId), {
      status: 'CANCELLED',
      endedAtIso: new Date().toISOString(),
      trackedDistanceKm: 0,
      allowanceAmountInr: 0,
      notes: reason ? trunc(reason, 400) : 'Ride cancelled before arrival',
      updatedAt: serverTimestamp(),
    });
    await logAuditFs(currentUser, 'CANCEL_TRAVEL_TRIP', 'travel_trip', tripId, { reason: reason || 'Cancelled' });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `travel_trips/${tripId}`);
  }
}

export function subscribeTravelTripsFs(
  onData: (trips: TravelTripItem[]) => void,
  onError?: (err: Error) => void
): () => void {
  const u = requireCurrentUser();
  const canReadAllTeamDocs = isBootstrapUser(u) || cachedUserIsFullTimer;
  const mapTrip = (id: string, d: any): TravelTripItem => ({
    id,
    ...d,
    startedAtIso: d.startedAtIso || toIso(d.startedAt),
    endedAtIso: d.endedAtIso || null,
    gpsTrackedKm: Number(d.gpsTrackedKm || 0),
    trackedDistanceKm: Number(d.trackedDistanceKm || 0),
    trackedPointsCount: Number(d.trackedPointsCount || 0),
    routeDistanceKm: d.routeDistanceKm !== undefined && d.routeDistanceKm !== null ? Number(d.routeDistanceKm) : null,
    ratePerKm: Number(d.ratePerKm || TRAVEL_RATE_PER_KM),
    allowanceAmountInr: Number(d.allowanceAmountInr || 0),
  });

  if (canReadAllTeamDocs) {
    return onSnapshot(
      collection(db, 'travel_trips'),
      (snap) => {
        const items = snap.docs
          .map((d) => mapTrip(d.id, d.data()))
          .sort((a, b) => String(b.startedAtIso || '').localeCompare(String(a.startedAtIso || '')));
        onData(items);
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, 'travel_trips');
        } catch (wrapped: any) {
          onError?.(wrapped);
        }
      }
    );
  }

  let ownTrips: TravelTripItem[] = [];
  let demoTrips: TravelTripItem[] = [];
  const emit = () => {
    const map = new Map<string, TravelTripItem>();
    for (const t of [...ownTrips, ...demoTrips]) map.set(t.id, t);
    onData(
      Array.from(map.values()).sort((a, b) => String(b.startedAtIso || '').localeCompare(String(a.startedAtIso || '')))
    );
  };

  const unsub1 = onSnapshot(
    query(collection(db, 'travel_trips'), where('authorizedUids', 'array-contains', u.uid)),
    (snap) => {
      ownTrips = snap.docs.map((d) => mapTrip(d.id, d.data()));
      emit();
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, 'travel_trips');
      } catch (wrapped: any) {
        onError?.(wrapped);
      }
    }
  );
  const unsub2 = onSnapshot(
    query(collection(db, 'travel_trips'), where('isDemo', '==', true)),
    (snap) => {
      demoTrips = snap.docs.map((d) => mapTrip(d.id, d.data()));
      emit();
    },
    () => {}
  );
  return () => {
    unsub1();
    unsub2();
  };
}

// ---------------- DEDICATED ATTENDANCE OVERVIEW ----------------

export interface AttendanceOverviewRecord extends EventAttendanceItem {
  eventName: string;
  eventCode: string;
  fmNumber?: string | null;
  eventDate: string;
  eventEndDate?: string | null;
  eventLocation: string;
  eventStatus: string;
  inActiveWeek: boolean;
}

export interface AttendanceOverviewDataset {
  activeWeek: WeekBounds;
  events: (BtlEvent & { inActiveWeek: boolean })[];
  records: AttendanceOverviewRecord[];
  isFullTimer: boolean;
}

function matchesUserIdentityForAttendance(
  att: Partial<EventAttendanceItem>,
  user: DbUser,
  authDisplayName?: string | null
): boolean {
  const memberLower = String(att.memberName || '').trim().toLowerCase();
  if (!memberLower) {
    return att.recordedBy === user.uid;
  }
  const candidates = new Set<string>();
  const userName = String(user.name || '').trim().toLowerCase();
  if (userName) candidates.add(userName);
  const disp = String(authDisplayName || '').trim().toLowerCase();
  if (disp) candidates.add(disp);
  const emailLocal = String(user.email || '').split('@')[0]?.trim().toLowerCase();
  if (emailLocal && emailLocal.length >= 3) candidates.add(emailLocal);

  if (candidates.has(memberLower)) return true;
  for (const c of candidates) {
    if (c.length >= 3 && (memberLower === c || memberLower.startsWith(`${c} `) || c.startsWith(`${memberLower} `))) {
      return true;
    }
  }
  return false;
}

const isEventAssignedToMember = (ev: BtlEvent, user: DbUser, authDisplayName?: string | null): boolean => {
  const email = String(user.email || '').trim().toLowerCase();
  const userName = String(user.name || '').trim().toLowerCase();
  const disp = String(authDisplayName || '').trim().toLowerCase();
  if (
    email &&
    Array.isArray(ev.assignedEmails) &&
    ev.assignedEmails.some((em) => String(em || '').trim().toLowerCase() === email)
  ) {
    return true;
  }
  if (
    Array.isArray(ev.assignedMemberNames) &&
    ev.assignedMemberNames.some((nm) => {
      const clean = String(nm || '').trim().toLowerCase();
      return Boolean(clean && ((userName && clean === userName) || (disp && clean === disp)));
    })
  ) {
    return true;
  }
  return false;
};

export async function listAttendanceOverviewFs(currentUser: DbUser): Promise<AttendanceOverviewDataset> {
  const u = requireCurrentUser();
  const fullTimer = isUserFullTimerOrLeader(currentUser);
  const activeWeek = getWeekBounds(getTodayIsoLocal());

  const allEventsRaw = await queryScoped<any>('events');
  const sortedEvents: (BtlEvent & { inActiveWeek: boolean })[] = allEventsRaw
    .map((e) => {
      const mapped = { ...e, createdAt: toIso(e.createdAt) } as BtlEvent;
      return {
        ...mapped,
        inActiveWeek: isEventInWeek(mapped, activeWeek),
      };
    })
    .sort((a, b) => String(b.eventDate || '').localeCompare(String(a.eventDate || '')));

  const candidateEvents = fullTimer
    ? sortedEvents.slice(0, 50)
    : sortedEvents.filter(
        (ev, idx) =>
          isEventAssignedToMember(ev, currentUser, u.displayName) ||
          (ev as any).createdBy === u.uid ||
          idx < 35
      ).slice(0, 50);

  const subSnaps = await Promise.all(
    candidateEvents.map(async (ev) => {
      const snap = await getDocs(query(collection(db, 'events', ev.id, 'attendance'), limit(100))).catch(
        () => ({ docs: [] as any[] })
      );
      return { ev, docs: snap.docs };
    })
  );

  const records: AttendanceOverviewRecord[] = [];
  const eventsWithOwnAttendance = new Set<string>();

  for (const { ev, docs } of subSnaps) {
    for (const d of docs) {
      const raw = d.data() as any;
      const item: AttendanceOverviewRecord = {
        id: d.id,
        eventId: ev.id,
        eventDay: raw.eventDay || 'Friday',
        attendanceDate: String(raw.attendanceDate || ev.eventDate || ''),
        memberName: String(raw.memberName || '').trim(),
        roleInEvent: String(raw.roleInEvent || 'Field Executive'),
        status: raw.status || 'Pending',
        checkInTime: String(raw.checkInTime || ''),
        checkOutTime: raw.checkOutTime || null,
        checkInLat: typeof raw.checkInLat === 'number' ? raw.checkInLat : null,
        checkInLng: typeof raw.checkInLng === 'number' ? raw.checkInLng : null,
        checkInAccuracyM: typeof raw.checkInAccuracyM === 'number' ? raw.checkInAccuracyM : null,
        checkInLocationLabel: raw.checkInLocationLabel || null,
        checkInAddress: raw.checkInAddress || null,
        checkInCapturedAt: raw.checkInCapturedAt || null,
        checkOutLat: typeof raw.checkOutLat === 'number' ? raw.checkOutLat : null,
        checkOutLng: typeof raw.checkOutLng === 'number' ? raw.checkOutLng : null,
        checkOutAccuracyM: typeof raw.checkOutAccuracyM === 'number' ? raw.checkOutAccuracyM : null,
        checkOutLocationLabel: raw.checkOutLocationLabel || null,
        notes: raw.notes || null,
        recordedBy: String(raw.recordedBy || ''),
        recordedByName: String(raw.recordedByName || ''),
        isDemo: Boolean(raw.isDemo ?? ev.isDemo),
        createdAt: toIso(raw.createdAt),
        updatedAt: toIso(raw.updatedAt),
        eventName: ev.name,
        eventCode: ev.eventCode,
        fmNumber: ev.fmNumber || ev.smNumber || null,
        eventDate: ev.eventDate,
        eventEndDate: ev.endDate || null,
        eventLocation: ev.location,
        eventStatus: ev.status,
        inActiveWeek: ev.inActiveWeek || isDateInWeek(raw.attendanceDate, activeWeek),
      };

      if (fullTimer || matchesUserIdentityForAttendance(item, currentUser, u.displayName)) {
        records.push(item);
        eventsWithOwnAttendance.add(ev.id);
      }
    }
  }

  records.sort(
    (a, b) =>
      String(b.attendanceDate || b.eventDate || '').localeCompare(String(a.attendanceDate || a.eventDate || '')) ||
      String(b.checkInTime || '').localeCompare(String(a.checkInTime || ''))
  );

  const visibleEvents = fullTimer
    ? candidateEvents
    : sortedEvents.filter(
        (ev) =>
          isEventAssignedToMember(ev, currentUser, u.displayName) ||
          (ev as any).createdBy === u.uid ||
          eventsWithOwnAttendance.has(ev.id)
      );

  return {
    activeWeek,
    events: visibleEvents,
    records,
    isFullTimer: fullTimer,
  };
}

// ---------------- GOOGLE DRIVE PHOTO TRANSFER & DATA BACKUP ----------------

export interface LocalUploadFileInfo {
  fileName: string;
  fileUrl: string;
  mimeType: string;
  sizeBytes: number;
  modifiedAt: string;
}

export async function fetchLocalUploadFilesFs(): Promise<{
  files: LocalUploadFileInfo[];
  totalBytes: number;
}> {
  return await apiFetch<{ files: LocalUploadFileInfo[]; totalBytes: number }>('/api/drive/local-files');
}

export async function syncEventDataToDriveFs(
  eventId: string,
  currentUser: DbUser,
  options?: { silent?: boolean; promptAuth?: boolean }
): Promise<{
  synced: boolean;
  ownerEmail?: string;
  eventFolderLink?: string;
  dataFolderLink?: string;
  xlsxLink?: string;
  jsonLink?: string;
} | null> {
  let token = getGoogleWorkspaceAccessToken();
  if (!token && options?.promptAuth) {
    token = await ensureGoogleDriveAccessToken();
  }
  if (!token) {
    if (options?.silent) return null;
    throw new Error('Google Drive authorization was cancelled or blocked. Check OAuth Test Users or reconnect Google Drive.');
  }

  const bundle = await getEventBundleFs(eventId, currentUser);
  if (!bundle) {
    if (options?.silent) return null;
    throw new Error('Event not found.');
  }

  try {
    const res = await apiFetch<{
      ownerEmail?: string;
      eventFolderLink?: string;
      dataFolderLink?: string;
      xlsxFile?: { webViewLink?: string };
      jsonFile?: { webViewLink?: string };
    }>('/api/drive/sync-event-data', {
      method: 'POST',
      body: JSON.stringify({
        snapshot: {
          exportedAt: new Date().toISOString(),
          exportedByEmail: currentUser.email,
          exportedByName: currentUser.name,
          event: bundle.event,
          attendance: bundle.attendance,
          sales: bundle.sales,
          feedback: bundle.feedback,
          leads: bundle.leads,
          coupons: bundle.coupons,
          recharges: bundle.recharges,
          trials: bundle.trials,
          competitors: bundle.competitors,
          travelTrips: bundle.travelTrips,
          media: bundle.media,
          reports: bundle.reports,
        },
      }),
    });

    return {
      synced: true,
      ownerEmail: res.ownerEmail,
      eventFolderLink: res.eventFolderLink,
      dataFolderLink: res.dataFolderLink,
      xlsxLink: res.xlsxFile?.webViewLink,
      jsonLink: res.jsonFile?.webViewLink,
    };
  } catch (err) {
    if (options?.silent) return null;
    throw err;
  }
}

export async function syncPhotosToGoogleDriveFs(
  currentUser: DbUser,
  mediaItems: MediaItem[],
  unlinkedLocalFiles: LocalUploadFileInfo[],
  onProgress?: (completed: number, total: number) => void
): Promise<{
  syncedCount: number;
  failedCount: number;
  ownerEmail: string;
  rootFolderLink?: string;
  photosFolderLink?: string;
  errors: string[];
}> {
  const pendingDocs = mediaItems.filter(
    (m) => !m.driveFileId && Boolean(m.fileUrl) && !String(m.fileUrl).startsWith('/src/assets/')
  );
  const knownFileUrls = new Set(mediaItems.map((m) => String(m.fileUrl || '').trim()));
  const unlinkedQueue = (unlinkedLocalFiles || []).filter(
    (f) => f.fileUrl && !knownFileUrls.has(String(f.fileUrl).trim())
  );

  type QueueItem = {
    id?: string;
    fileUrl: string;
    fileName: string;
    mimeType: string;
    eventCode?: string;
    eventName?: string;
    category?: string;
  };

  const queue: QueueItem[] = [
    ...pendingDocs.map((m) => ({
      id: m.id,
      fileUrl: m.fileUrl,
      fileName: m.fileName || 'btl_photo.jpg',
      mimeType: m.mimeType || 'image/jpeg',
      eventCode: m.eventCode || '',
      eventName: m.eventName || 'BTL Event',
      category: m.category || 'Event Photo',
    })),
    ...unlinkedQueue.map((f) => ({
      fileUrl: f.fileUrl,
      fileName: f.fileName,
      mimeType: f.mimeType || 'image/jpeg',
      eventCode: '',
      eventName: 'Unlinked & Legacy Photos',
      category: 'Legacy Photo',
    })),
  ];

  if (queue.length === 0) {
    return {
      syncedCount: 0,
      failedCount: 0,
      ownerEmail: currentUser.email,
      errors: [],
    };
  }

  let syncedCount = 0;
  let failedCount = 0;
  let completed = 0;
  let ownerEmail = currentUser.email;
  let rootFolderLink: string | undefined;
  let photosFolderLink: string | undefined;
  const errors: string[] = [];
  const CHUNK_SIZE = 10;

  onProgress?.(0, queue.length);

  for (let i = 0; i < queue.length; i += CHUNK_SIZE) {
    const chunk = queue.slice(i, i + CHUNK_SIZE);
    const resp = await apiFetch<{
      syncedCount: number;
      failedCount: number;
      ownerEmail?: string;
      rootFolderLink?: string;
      photosFolderLink?: string;
      results: {
        id?: string;
        fileUrl: string;
        fileName: string;
        success: boolean;
        driveFileId?: string;
        driveWebViewLink?: string;
        driveFolderId?: string;
        driveOwnerEmail?: string;
        driveSyncedAt?: string;
        error?: string;
      }[];
    }>('/api/drive/sync-photos', {
      method: 'POST',
      body: JSON.stringify({ items: chunk }),
    });

    if (resp.ownerEmail) ownerEmail = resp.ownerEmail;
    if (resp.rootFolderLink) rootFolderLink = resp.rootFolderLink;
    if (resp.photosFolderLink) photosFolderLink = resp.photosFolderLink;

    for (const row of resp.results || []) {
      if (row.success && row.driveFileId) {
        syncedCount += 1;
        if (row.id) {
          try {
            await updateDoc(doc(db, 'event_media', row.id), {
              driveFileId: trunc(row.driveFileId, 200),
              driveWebViewLink: trunc(row.driveWebViewLink || '', 600),
              driveFolderId: trunc(row.driveFolderId || '', 200),
              driveOwnerEmail: trunc(row.driveOwnerEmail || ownerEmail, 200),
              driveSyncedAt: trunc(row.driveSyncedAt || new Date().toISOString(), 60),
              updatedAt: serverTimestamp(),
            });
          } catch {
            // Do not fail completed Drive upload if Firestore doc metadata update hits transient error
          }
        }
      } else {
        failedCount += 1;
        if (row.error) errors.push(`${row.fileName}: ${row.error}`);
      }
    }

    completed += chunk.length;
    onProgress?.(Math.min(completed, queue.length), queue.length);
  }

  await logAuditFs(currentUser, 'SYNC_MEDIA_TO_DRIVE', 'event_media', 'batch', {
    syncedCount,
    failedCount,
    ownerEmail,
  });

  return {
    syncedCount,
    failedCount,
    ownerEmail,
    rootFolderLink,
    photosFolderLink,
    errors,
  };
}

export async function backupAllBtlDataToGoogleDriveFs(
  currentUser: DbUser,
  options?: { shareEmails?: string[]; shareRootFolder?: boolean }
): Promise<{
  ownerEmail: string;
  rootFolderId: string;
  rootFolderLink: string;
  backupsFolderId: string;
  backupsFolderLink: string;
  jsonFile: { id: string; name: string; webViewLink: string };
  xlsxFile: { id: string; name: string; webViewLink: string };
  shareResults: { email: string; shared: boolean; error?: string }[];
  recordCounts: {
    events: number;
    sales: number;
    feedback: number;
    coupons: number;
    recharges: number;
    media: number;
    travelTrips: number;
  };
}> {
  const [
    eventsRaw,
    salesRaw,
    feedbackRaw,
    couponsRaw,
    rechargesRaw,
    trialsRaw,
    leadsRaw,
    competitorsRaw,
    mediaRaw,
    reportsRaw,
    travelTripsRaw,
  ] = await Promise.all([
    queryScoped<any>('events'),
    queryScoped<any>('sales_records'),
    queryScoped<any>('customer_feedback'),
    queryScoped<any>('farm_visit_coupons'),
    queryScoped<any>('app_recharges'),
    queryScoped<any>('product_trials'),
    queryScoped<any>('leads'),
    queryScoped<any>('competitor_observations'),
    queryScoped<any>('event_media'),
    queryScoped<any>('event_reports'),
    queryScoped<any>('travel_trips'),
  ]);

  const evMap = new Map<string, any>(eventsRaw.map((e) => [e.id, e]));
  const [fbContacts, cpnContacts, rchContacts, leadContacts] = await Promise.all([
    getPrivateContactsMapFs('customer_feedback', feedbackRaw, currentUser),
    getPrivateContactsMapFs('farm_visit_coupons', couponsRaw, currentUser),
    getPrivateContactsMapFs('app_recharges', rechargesRaw, currentUser),
    getPrivateContactsMapFs('leads', leadsRaw, currentUser),
  ]);

  const attSnaps = await Promise.all(
    eventsRaw.slice(0, 80).map(async (ev) => {
      const snap = await getDocs(query(collection(db, 'events', ev.id, 'attendance'), limit(100))).catch(
        () => ({ docs: [] as any[] })
      );
      return snap.docs.map((d) => {
        const raw = d.data() as any;
        return {
          id: d.id,
          eventId: ev.id,
          eventCode: ev.eventCode || '',
          eventName: ev.name || '',
          ...raw,
          createdAt: toIso(raw.createdAt),
          updatedAt: toIso(raw.updatedAt),
        };
      });
    })
  );
  const attendance = attSnaps.flat();

  const events = eventsRaw.map((e) => ({ ...e, createdAt: toIso(e.createdAt), updatedAt: toIso(e.updatedAt) }));
  const sales = salesRaw.map((s) => ({
    ...s,
    eventName: evMap.get(s.eventId)?.name || '',
    eventCode: evMap.get(s.eventId)?.eventCode || '',
    createdAt: toIso(s.createdAt),
  }));
  const feedback = feedbackRaw.map((f) => ({
    ...f,
    customerContact: fbContacts.get(f.id) || null,
    eventName: evMap.get(f.eventId)?.name || '',
    eventCode: evMap.get(f.eventId)?.eventCode || '',
    createdAt: toIso(f.createdAt),
    updatedAt: toIso(f.updatedAt),
  }));
  const coupons = couponsRaw.map((c) => ({
    ...c,
    fullMobile: cpnContacts.get(c.id) || null,
    eventName: evMap.get(c.eventId)?.name || '',
    eventCode: evMap.get(c.eventId)?.eventCode || '',
    createdAt: toIso(c.createdAt),
  }));
  const recharges = rechargesRaw.map((r) => ({
    ...r,
    fullMobile: rchContacts.get(r.id) || null,
    eventName: evMap.get(r.eventId)?.name || '',
    eventCode: evMap.get(r.eventId)?.eventCode || '',
    createdAt: toIso(r.createdAt),
  }));
  const trials = trialsRaw.map((t) => ({
    ...t,
    eventName: evMap.get(t.eventId)?.name || '',
    createdAt: toIso(t.createdAt),
  }));
  const leads = leadsRaw.map((l) => ({
    ...l,
    contactInfo: leadContacts.get(l.id) || null,
    eventName: evMap.get(l.eventId)?.name || '',
    createdAt: toIso(l.createdAt),
  }));
  const competitors = competitorsRaw.map((c) => ({
    ...c,
    eventName: evMap.get(c.eventId)?.name || '',
    createdAt: toIso(c.createdAt),
  }));
  const media = mediaRaw.map((m) => ({
    ...m,
    eventName: evMap.get(m.eventId)?.name || 'Archived / Unlinked Event',
    eventCode: evMap.get(m.eventId)?.eventCode || '',
    uploadedAt: toIso(m.uploadedAt),
    updatedAt: toIso(m.updatedAt),
  }));
  const reports = reportsRaw.map((r) => ({
    ...r,
    eventName: evMap.get(r.eventId)?.name || '',
    eventCode: evMap.get(r.eventId)?.eventCode || r.eventCode || '',
    createdAt: toIso(r.createdAt),
  }));
  const travelTrips = travelTripsRaw.map((t) => ({
    ...t,
    startedAtIso: toIso(t.startedAtIso || t.createdAt),
    endedAtIso: toIso(t.endedAtIso),
  }));

  const resp = await apiFetch<any>('/api/drive/backup-data', {
    method: 'POST',
    body: JSON.stringify({
      snapshot: {
        exportedAt: new Date().toISOString(),
        exportedByEmail: currentUser.email,
        exportedByName: currentUser.name,
        events,
        attendance,
        sales,
        feedback,
        coupons,
        recharges,
        trials,
        leads,
        competitors,
        travelTrips,
        media,
        reports,
      },
      shareEmails: options?.shareEmails || [],
      shareRootFolder: Boolean(options?.shareRootFolder),
    }),
  });

  await logAuditFs(currentUser, 'BACKUP_DATA_TO_DRIVE', 'drive_backup', resp.xlsxFile?.id || 'backup', {
    eventsCount: events.length,
    mediaCount: media.length,
    sharedWith: options?.shareEmails || [],
  });

  return {
    ...resp,
    recordCounts: {
      events: events.length,
      sales: sales.length,
      feedback: feedback.length,
      coupons: coupons.length,
      recharges: recharges.length,
      media: media.length,
      travelTrips: travelTrips.length,
    },
  };
}

export async function shareGoogleDriveBtlFolderFs(
  currentUser: DbUser,
  emails: string[],
  fileId?: string,
  role: 'reader' | 'writer' = 'reader'
): Promise<{
  folderId: string;
  folderLink: string;
  shareResults: { email: string; shared: boolean; permissionId?: string; error?: string }[];
}> {
  const res = await apiFetch<any>('/api/drive/share', {
    method: 'POST',
    body: JSON.stringify({ emails, fileId, role }),
  });
  await logAuditFs(currentUser, 'SHARE_DRIVE_FOLDER', 'drive_folder', res.folderId || 'root', {
    emails,
    role,
  });
  return res;
}

// ---------------- LEADERSHIP COMMAND CENTER, KPR TARGETS & BUDGET ----------------

export const DEFAULT_LEADERSHIP_BUDGET: LeadershipBudgetConfig = {
  allocatedBudgetInr: 250000,
  sampleUnitCostInr: 25,
  periodLabel: 'Monthly BTL Allocation',
};

export const DEFAULT_LEADERSHIP_KPR_SPECS: Omit<LeadershipKprTarget, 'createdBy' | 'updatedBy' | 'createdAt' | 'updatedAt'>[] = [
  {
    id: 'kpr_new_subscribers',
    objective: 'New Paid Subscribers & App Recharges',
    metricKey: 'new_subscribers',
    ownerName: 'Growth & App Team',
    period: 'Monthly',
    targetValue: 180,
    weightPct: 35,
    unit: 'subscribers',
    recommendedAction: 'Prioritize gated community activations with live app recharge onboarding at stalls.',
  },
  {
    id: 'kpr_events_executed',
    objective: 'BTL Activations Executed',
    metricKey: 'events_executed',
    ownerName: 'Field Ops Leaders',
    period: 'Monthly',
    targetValue: 16,
    weightPct: 25,
    unit: 'events',
    recommendedAction: 'Keep Fri–Sun weekend activation cadence at 4+ events per week.',
  },
  {
    id: 'kpr_societies_covered',
    objective: 'Unique Localities & Societies Covered',
    metricKey: 'societies_covered',
    ownerName: 'Recce & Expansion Team',
    period: 'Monthly',
    targetValue: 14,
    weightPct: 20,
    unit: 'societies',
    recommendedAction: 'Convert approved community recces in high-occupancy clusters first.',
  },
  {
    id: 'kpr_cost_per_lead',
    objective: 'Cost Per Lead Ceiling (Lower is Better)',
    metricKey: 'cost_per_lead',
    ownerName: 'BTL Capital Efficiency',
    period: 'Monthly',
    targetValue: 350,
    weightPct: 20,
    unit: 'INR',
    recommendedAction: 'Reallocate budget away from low-footfall stalls with CPC > ₹750.',
  },
];

export interface LeadershipCommandDataset {
  events: BtlEvent[];
  sales: SalesRecord[];
  trials: any[];
  leads: any[];
  feedback: FeedbackItem[];
  coupons: FarmVisitCouponItem[];
  recharges: AppRechargeItem[];
  competitors: CompetitorItem[];
  media: MediaItem[];
  travelTrips: TravelTripItem[];
  attendance: (EventAttendanceItem & { eventName?: string; eventCode?: string })[];
  recces: any[];
  launchReviews: LaunchProductReviewItem[];
  launchCatalogConfig: LaunchCatalogConfig;
  teamDirectory: { uid: string; name: string; roleName: UserRole; memberTier: MemberTier; region: string; isActive: boolean }[];
  kprTargets: LeadershipKprTarget[];
  budgetConfig: LeadershipBudgetConfig;
  teamTargets: TeamTargetsConfig;
}

export async function getTeamTargetsConfigFs(): Promise<TeamTargetsConfig> {
  requireCurrentUser();
  try {
    const snap = await getDoc(doc(db, 'settings', 'team_targets'));
    if (!snap.exists()) return normalizeTeamTargetsConfig(DEFAULT_TEAM_TARGETS);
    const d = snap.data() as any;
    return normalizeTeamTargetsConfig({
      ...d,
      updatedAt: d.updatedAt ? toIso(d.updatedAt) : undefined,
    });
  } catch {
    return normalizeTeamTargetsConfig(DEFAULT_TEAM_TARGETS);
  }
}

export async function saveTeamTargetsConfigFs(
  currentUser: DbUser,
  config: Omit<TeamTargetsConfig, 'updatedBy' | 'updatedByName' | 'updatedAt'>
): Promise<TeamTargetsConfig> {
  const u = requireCurrentUser();
  if (!isUserLeadership(currentUser)) {
    throw new Error('Only Leadership can update and apply global team targets.');
  }
  const ref = doc(db, 'settings', 'team_targets');
  const activeCadence: TargetCadence = ['Per Event', 'Weekly', 'Monthly', 'Overall Month'].includes(
    config.activeCadence
  )
    ? config.activeCadence
    : 'Weekly';
  const payload = {
    activeCadence,
    applyToInterns: config.applyToInterns !== false,
    applyToExecutives: config.applyToExecutives !== false,
    perEvent: sanitizeTargetMetricSet(config.perEvent, DEFAULT_TEAM_TARGETS.perEvent),
    weekly: sanitizeTargetMetricSet(config.weekly, DEFAULT_TEAM_TARGETS.weekly),
    monthly: sanitizeTargetMetricSet(config.monthly, DEFAULT_TEAM_TARGETS.monthly),
    overallMonth: sanitizeTargetMetricSet(config.overallMonth, DEFAULT_TEAM_TARGETS.overallMonth),
    notes: trunc(config.notes || '', 400),
    updatedBy: u.uid,
    updatedByName: trunc(currentUser.name || currentUser.email || 'Leadership', 120) || 'Leadership',
    updatedAt: serverTimestamp(),
  };
  try {
    const existing = await getDoc(ref);
    if (existing.exists()) {
      await updateDoc(ref, payload);
    } else {
      await setDoc(ref, payload);
    }
    await logAuditFs(currentUser, 'UPDATE_TEAM_TARGETS', 'settings', 'team_targets', {
      activeCadence: payload.activeCadence,
      applyToInterns: payload.applyToInterns,
      applyToExecutives: payload.applyToExecutives,
    });
    return {
      ...payload,
      updatedAt: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'settings/team_targets');
  }
}

export async function getLeadershipBudgetConfigFs(): Promise<LeadershipBudgetConfig> {
  requireCurrentUser();
  try {
    const snap = await getDoc(doc(db, 'settings', 'leadership_budget'));
    if (!snap.exists()) return { ...DEFAULT_LEADERSHIP_BUDGET };
    const d = snap.data() as any;
    return {
      allocatedBudgetInr: Math.max(0, Number(d.allocatedBudgetInr ?? DEFAULT_LEADERSHIP_BUDGET.allocatedBudgetInr)),
      sampleUnitCostInr: Math.max(0, Number(d.sampleUnitCostInr ?? DEFAULT_LEADERSHIP_BUDGET.sampleUnitCostInr)),
      periodLabel: String(d.periodLabel || DEFAULT_LEADERSHIP_BUDGET.periodLabel),
      updatedBy: d.updatedBy ? String(d.updatedBy) : undefined,
      updatedAt: d.updatedAt ? toIso(d.updatedAt) : undefined,
    };
  } catch {
    return { ...DEFAULT_LEADERSHIP_BUDGET };
  }
}

export async function saveLeadershipBudgetConfigFs(
  currentUser: DbUser,
  config: Pick<LeadershipBudgetConfig, 'allocatedBudgetInr' | 'sampleUnitCostInr' | 'periodLabel'>
): Promise<LeadershipBudgetConfig> {
  const u = requireCurrentUser();
  const ref = doc(db, 'settings', 'leadership_budget');
  const payload = {
    allocatedBudgetInr: Math.max(0, Math.min(100000000, Math.round(Number(config.allocatedBudgetInr) || 0))),
    sampleUnitCostInr: Math.max(0, Math.min(10000, Math.round(Number(config.sampleUnitCostInr) || 0))),
    periodLabel: trunc(config.periodLabel || 'Monthly BTL Allocation', 80),
    updatedBy: u.uid,
    updatedAt: serverTimestamp(),
  };
  try {
    const existing = await getDoc(ref);
    if (existing.exists()) {
      await updateDoc(ref, payload);
    } else {
      await setDoc(ref, payload);
    }
    await logAuditFs(currentUser, 'UPDATE_LEADERSHIP_BUDGET', 'settings', 'leadership_budget', {
      allocatedBudgetInr: payload.allocatedBudgetInr,
      sampleUnitCostInr: payload.sampleUnitCostInr,
    });
    return {
      allocatedBudgetInr: payload.allocatedBudgetInr,
      sampleUnitCostInr: payload.sampleUnitCostInr,
      periodLabel: payload.periodLabel,
      updatedBy: u.uid,
      updatedAt: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'settings/leadership_budget');
  }
}

export async function listLeadershipKprTargetsFs(): Promise<LeadershipKprTarget[]> {
  requireCurrentUser();
  try {
    const snap = await getDocs(collection(db, 'kpr_targets'));
    if (snap.empty) {
      return DEFAULT_LEADERSHIP_KPR_SPECS.map((k) => ({ ...k }));
    }
    return snap.docs.map((d) => {
      const raw = d.data() as any;
      return {
        id: d.id,
        objective: String(raw.objective || ''),
        metricKey: (raw.metricKey as KprMetricKey) || 'custom',
        ownerName: String(raw.ownerName || 'BTL Team'),
        period: (raw.period as 'Weekly' | 'Monthly' | 'Quarterly') || 'Monthly',
        targetValue: Number(raw.targetValue || 0),
        weightPct: Number(raw.weightPct || 0),
        unit: String(raw.unit || 'units'),
        recommendedAction: String(raw.recommendedAction || ''),
        createdBy: raw.createdBy ? String(raw.createdBy) : undefined,
        updatedBy: raw.updatedBy ? String(raw.updatedBy) : undefined,
        createdAt: raw.createdAt ? toIso(raw.createdAt) : undefined,
        updatedAt: raw.updatedAt ? toIso(raw.updatedAt) : undefined,
      };
    });
  } catch {
    return DEFAULT_LEADERSHIP_KPR_SPECS.map((k) => ({ ...k }));
  }
}

export async function upsertLeadershipKprTargetFs(
  currentUser: DbUser,
  target: LeadershipKprTarget
): Promise<LeadershipKprTarget> {
  const u = requireCurrentUser();
  const safeId = trunc(target.id || makeId('kpr'), 128).replace(/[^a-zA-Z0-9_-]/g, '_');
  const ref = doc(db, 'kpr_targets', safeId);
  try {
    const existing = await getDoc(ref);
    const baseFields = {
      objective: trunc(target.objective, 160),
      metricKey: target.metricKey,
      ownerName: trunc(target.ownerName, 120),
      period: target.period,
      targetValue: Math.max(0, Math.min(100000000, Number(target.targetValue) || 0)),
      weightPct: Math.max(0, Math.min(100, Number(target.weightPct) || 0)),
      unit: trunc(target.unit || 'units', 40),
      recommendedAction: trunc(target.recommendedAction || '', 500),
      updatedBy: u.uid,
      updatedAt: serverTimestamp(),
    };
    if (existing.exists()) {
      await updateDoc(ref, baseFields);
    } else {
      await setDoc(ref, {
        ...baseFields,
        createdBy: u.uid,
        createdAt: serverTimestamp(),
      });
    }
    await logAuditFs(currentUser, 'UPSERT_KPR_TARGET', 'kpr_target', safeId, {
      objective: baseFields.objective,
      targetValue: baseFields.targetValue,
    });
    return {
      ...target,
      id: safeId,
      objective: baseFields.objective,
      ownerName: baseFields.ownerName,
      targetValue: baseFields.targetValue,
      weightPct: baseFields.weightPct,
      unit: baseFields.unit,
      recommendedAction: baseFields.recommendedAction,
      updatedBy: u.uid,
      updatedAt: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `kpr_targets/${safeId}`);
  }
}

export async function getLeadershipCommandDataFs(): Promise<LeadershipCommandDataset> {
  requireCurrentUser();
  try {
    const [
      eventsRaw,
      salesRaw,
      trialsRaw,
      leadsRaw,
      feedbackRaw,
      couponsRaw,
      rechargesRaw,
      competitorsRaw,
      mediaRaw,
      travelTripsRaw,
      launchReviewsRaw,
      reccesSnap,
      dirSnap,
      kprTargets,
      budgetConfig,
      teamTargets,
      launchCatalogConfig,
    ] = await Promise.all([
      queryScoped<any>('events'),
      queryScoped<any>('sales_records'),
      queryScoped<any>('product_trials'),
      queryScoped<any>('leads'),
      queryScoped<any>('customer_feedback'),
      queryScoped<any>('farm_visit_coupons'),
      queryScoped<any>('app_recharges'),
      queryScoped<any>('competitor_observations'),
      queryScoped<any>('event_media'),
      queryScoped<any>('travel_trips'),
      queryScoped<any>('launch_product_reviews').catch(() => [] as any[]),
      getDocs(collection(db, 'btl_recces')).catch(() => ({ docs: [] as any[] })),
      getDocs(query(collection(db, 'team_directory'), where('isActive', '==', true))).catch(() => ({ docs: [] as any[] })),
      listLeadershipKprTargetsFs(),
      getLeadershipBudgetConfigFs(),
      getTeamTargetsConfigFs(),
      getLaunchCatalogConfigFs(),
    ]);

    const baseEvents: BtlEvent[] = eventsRaw
      .map((e) => ({ ...e, createdAt: toIso(e.createdAt) } as BtlEvent))
      .sort((a, b) => String(b.eventDate || '').localeCompare(String(a.eventDate || '')));

    const liveEventIds = new Set(baseEvents.map((e) => e.id));
    const evMap = new Map<string, BtlEvent>(baseEvents.map((e) => [e.id, e]));
    const hasLiveEvent = (r: any) => Boolean(r?.eventId && liveEventIds.has(r.eventId));

    const sales: SalesRecord[] = salesRaw.filter(hasLiveEvent).map((s) => ({
      ...s,
      eventName: evMap.get(s.eventId)?.name || '',
      eventCategory: evMap.get(s.eventId)?.category || '',
      createdAt: toIso(s.createdAt),
    }));
    const trials = trialsRaw.filter(hasLiveEvent).map((t) => ({ ...t, createdAt: toIso(t.createdAt) }));
    const leads = leadsRaw.filter(hasLiveEvent).map((l) => ({ ...l, createdAt: toIso(l.createdAt) }));
    const feedback: FeedbackItem[] = feedbackRaw.filter(hasLiveEvent).map((f) => ({
      ...f,
      eventName: evMap.get(f.eventId)?.name || '',
      eventCode: evMap.get(f.eventId)?.eventCode || '',
      createdAt: toIso(f.createdAt),
    }));
    const coupons: FarmVisitCouponItem[] = couponsRaw.filter(hasLiveEvent).map((c) => ({
      ...c,
      eventName: evMap.get(c.eventId)?.name || '',
      eventCode: evMap.get(c.eventId)?.eventCode || '',
      createdAt: toIso(c.createdAt),
    }));
    const recharges: AppRechargeItem[] = rechargesRaw.filter(hasLiveEvent).map((r) => ({
      ...r,
      eventName: evMap.get(r.eventId)?.name || '',
      eventCode: evMap.get(r.eventId)?.eventCode || '',
      createdAt: toIso(r.createdAt),
    }));
    const competitors: CompetitorItem[] = competitorsRaw.filter(hasLiveEvent).map((c) => ({
      ...c,
      eventName: evMap.get(c.eventId)?.name || '',
      eventCode: evMap.get(c.eventId)?.eventCode || '',
      createdAt: toIso(c.createdAt),
    }));
    const media: MediaItem[] = mediaRaw.filter(hasLiveEvent).map((m) => ({
      ...m,
      eventName: evMap.get(m.eventId)?.name || '',
      eventCode: evMap.get(m.eventId)?.eventCode || '',
      uploadedAt: toIso(m.uploadedAt),
    }));
    const travelTrips: TravelTripItem[] = travelTripsRaw.filter(hasLiveEvent).map((t) => ({
      ...t,
      startedAtIso: t.startedAtIso || toIso(t.startedAt),
      endedAtIso: t.endedAtIso || null,
      trackedDistanceKm: Number(t.trackedDistanceKm || 0),
      allowanceAmountInr: Number(t.allowanceAmountInr || 0),
    }));

    const footfallSources = { feedback, sales, recharges, coupons, leads, trials };
    const events: BtlEvent[] = baseEvents.map((e) => ({
      ...e,
      actualFootfall: computeEventEffectiveFootfall(e, footfallSources),
      samplesDistributed: computeEventEffectiveSamples(e, sales),
      eventExpenses: resolveEventDirectSpend(e),
    }));

    // Fetch per-event attendance in parallel (capped cleanly at 50 recent events)
    const attSnaps = await Promise.all(
      events.slice(0, 50).map(async (ev) => {
        const snap = await getDocs(collection(db, 'events', ev.id, 'attendance')).catch(() => ({
          docs: [] as any[],
        }));
        return snap.docs.map((d) => {
          const raw = d.data() as any;
          return {
            id: d.id,
            eventId: ev.id,
            eventName: ev.name,
            eventCode: ev.eventCode,
            ...raw,
            createdAt: toIso(raw.createdAt),
            updatedAt: toIso(raw.updatedAt),
          };
        });
      })
    );
    const attendance = attSnaps.flat();

    const recces = reccesSnap.docs.map((d) => {
      const raw = d.data() as any;
      return {
        id: d.id,
        ...raw,
        createdAt: toIso(raw.createdAt),
        updatedAt: toIso(raw.updatedAt),
      };
    });

    const teamDirectory = dirSnap.docs.map((d) => {
      const raw = d.data() as any;
      const roleName = (raw.roleName as UserRole) || 'Team Member';
      return {
        uid: String(raw.uid || d.id),
        name: String(raw.name || 'Team Member'),
        roleName,
        memberTier:
          (raw.memberTier as MemberTier) ||
          (roleName === 'Leadership Team' || roleName === 'Team Leader' ? 'Full-Timer' : 'Intern'),
        region: String(raw.region || 'Hyderabad'),
        isActive: raw.isActive !== false,
      };
    });

    const launchReviews: LaunchProductReviewItem[] = launchReviewsRaw
      .filter(hasLiveEvent)
      .map((r) => {
        const ev = evMap.get(r.eventId);
        return {
          id: r.id,
          reviewCode: r.reviewCode || 'NPR',
          eventId: r.eventId,
          eventName: ev?.name || '',
          eventCode: ev?.eventCode || '',
          weekKey: r.weekKey || '',
          productName: r.productName || 'New Launch Product',
          productCategory: r.productCategory || 'Upcoming Launch',
          batchCode: r.batchCode || null,
          samplesGiven: Math.max(1, Number(r.samplesGiven || 1)),
          tasteRating: Math.max(1, Math.min(5, Number(r.tasteRating || 4))),
          aromaTextureRating: r.aromaTextureRating ? Number(r.aromaTextureRating) : null,
          packagingRating: r.packagingRating ? Number(r.packagingRating) : null,
          purchaseIntent: (r.purchaseIntent || 'Maybe') as LaunchPurchaseIntent,
          priceFeedback: (r.priceFeedback || null) as LaunchPriceFeedback | null,
          expectedPriceInr:
            r.expectedPriceInr !== undefined && r.expectedPriceInr !== null ? Number(r.expectedPriceInr) : null,
          sentiment: (r.sentiment || 'Positive') as 'Positive' | 'Neutral' | 'Negative',
          customerName: r.customerName || null,
          mobileMasked: r.mobileMasked || null,
          contactConsent: Boolean(r.contactConsent),
          reviewText: r.reviewText || '',
          location: r.location || ev?.location || '',
          reviewDate: String(r.reviewDate || ev?.eventDate || '').slice(0, 10),
          recordedBy: r.recordedBy || r.createdBy || '',
          recordedByName: r.recordedByName || 'Field Team',
          recordedByRole: (r.recordedByRole === 'Full-Timer' ? 'Full-Timer' : 'Intern') as MemberTier,
          isDemo: Boolean(r.isDemo),
          createdAt: toIso(r.createdAt),
        };
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    return {
      events,
      sales,
      trials,
      leads,
      feedback,
      coupons,
      recharges,
      competitors,
      media,
      travelTrips,
      attendance,
      recces,
      launchReviews,
      launchCatalogConfig,
      teamDirectory,
      kprTargets,
      budgetConfig,
      teamTargets,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'events');
  }
}

export function subscribeLeadershipCommandDataFs(
  onData: (dataset: LeadershipCommandDataset) => void,
  onError?: (err: Error) => void
): () => void {
  const u = requireCurrentUser();
  const canReadAllTeamDocs = isBootstrapUser(u) || cachedUserIsFullTimer;

  let disposed = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let inFlight = false;
  let queued = false;

  const triggerSync = async (immediate = false) => {
    if (disposed) return;
    if (!immediate) {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        void triggerSync(true);
      }, 250);
      return;
    }
    if (inFlight) {
      queued = true;
      return;
    }
    inFlight = true;
    try {
      const data = await getLeadershipCommandDataFs();
      if (!disposed) onData(data);
    } catch (err: any) {
      if (!disposed && onError) {
        onError(err instanceof Error ? err : new Error(String(err?.message || 'Leadership live sync failed')));
      }
    } finally {
      inFlight = false;
      if (queued && !disposed) {
        queued = false;
        void triggerSync(true);
      }
    }
  };

  void triggerSync(true);

  const unsubs: (() => void)[] = [];
  const watchedCols = [
    'events',
    'sales_records',
    'product_trials',
    'leads',
    'customer_feedback',
    'farm_visit_coupons',
    'app_recharges',
    'launch_product_reviews',
    'competitor_observations',
    'event_media',
    'travel_trips',
  ] as const;

  for (const colName of watchedCols) {
    const readFull = canReadAllTeamDocs || (colName === 'events' && cachedUserIsActive);
    if (readFull) {
      let initialized = false;
      unsubs.push(
        onSnapshot(
          collection(db, colName),
          () => {
            if (!initialized) {
              initialized = true;
              return;
            }
            void triggerSync(false);
          },
          () => {
            // Keep existing live stream healthy if an optional sub-listener fails
          }
        )
      );
    } else {
      let ownInit = false;
      let demoInit = false;
      unsubs.push(
        onSnapshot(
          query(collection(db, colName), where('authorizedUids', 'array-contains', u.uid)),
          () => {
            if (!ownInit) {
              ownInit = true;
              return;
            }
            void triggerSync(false);
          },
          () => {}
        )
      );
      unsubs.push(
        onSnapshot(
          query(collection(db, colName), where('isDemo', '==', true)),
          () => {
            if (!demoInit) {
              demoInit = true;
              return;
            }
            void triggerSync(false);
          },
          () => {}
        )
      );
    }
  }

  for (const metaCol of ['btl_recces', 'kpr_targets'] as const) {
    let metaInit = false;
    unsubs.push(
      onSnapshot(
        collection(db, metaCol),
        () => {
          if (!metaInit) {
            metaInit = true;
            return;
          }
          void triggerSync(false);
        },
        () => {}
      )
    );
  }

  let dirInit = false;
  unsubs.push(
    onSnapshot(
      query(collection(db, 'team_directory'), where('isActive', '==', true)),
      () => {
        if (!dirInit) {
          dirInit = true;
          return;
        }
        void triggerSync(false);
      },
      () => {}
    )
  );

  let budgetDocInit = false;
  unsubs.push(
    onSnapshot(
      doc(db, 'settings', 'leadership_budget'),
      () => {
        if (!budgetDocInit) {
          budgetDocInit = true;
          return;
        }
        void triggerSync(false);
      },
      () => {}
    )
  );

  let targetsDocInit = false;
  unsubs.push(
    onSnapshot(
      doc(db, 'settings', 'team_targets'),
      () => {
        if (!targetsDocInit) {
          targetsDocInit = true;
          return;
        }
        void triggerSync(false);
      },
      () => {}
    )
  );

  let launchDocInit = false;
  unsubs.push(
    onSnapshot(
      doc(db, 'settings', 'launch_products'),
      () => {
        if (!launchDocInit) {
          launchDocInit = true;
          return;
        }
        void triggerSync(false);
      },
      () => {}
    )
  );

  return () => {
    disposed = true;
    if (timer) clearTimeout(timer);
    unsubs.forEach((fn) => fn());
  };
}

export const DEFAULT_MARKET_RADAR_BRANDS: string[] = [
  'Akshayakalpa Organic',
  'Amul',
  'Country Delight',
  'Heritage Foods',
  'Milky Mist',
  'Provilac',
  'Dodla Dairy',
];

const MARKET_RADAR_DOC_PATH = 'market_radar_feeds';
const MARKET_RADAR_DOC_ID = 'global_dairy_radar';

export interface IncomingMarketRadarScanPayload {
  modelVersion?: string;
  scannedAt: string;
  marketSummary: string;
  rssHeadlineCount?: number;
  searchQueries?: string[];
  brandStrategies: MarketRadarBrandInsight[];
  trendPulse: MarketRadarTrend[];
  webSources: MarketRadarWebSource[];
  updates: MarketRadarUpdateItem[];
}

function createEmptyMarketRadarSnapshot(trackedBrands?: string[]): MarketRadarFeedSnapshot {
  return {
    trackedBrands:
      trackedBrands && trackedBrands.length > 0 ? trackedBrands.slice(0, 15) : [...DEFAULT_MARKET_RADAR_BRANDS],
    lastScannedAt: null,
    lastScannedBy: null,
    modelVersion: undefined,
    marketSummary: '',
    scanCount: 0,
    rssHeadlineCount: 0,
    searchQueries: [],
    brandStrategies: [],
    trendPulse: [],
    webSources: [],
    updates: [],
  };
}

export async function getMarketRadarFeedFs(): Promise<MarketRadarFeedSnapshot> {
  requireCurrentUser();
  const ref = doc(db, MARKET_RADAR_DOC_PATH, MARKET_RADAR_DOC_ID);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      return createEmptyMarketRadarSnapshot();
    }
    const d = snap.data() as Record<string, any>;
    const trackedBrands =
      Array.isArray(d.trackedBrands) && d.trackedBrands.length > 0
        ? d.trackedBrands.map((b: unknown) => trunc(b, 80)).filter(Boolean).slice(0, 15)
        : [...DEFAULT_MARKET_RADAR_BRANDS];

    return {
      trackedBrands,
      lastScannedAt: d.lastScannedAt ? String(d.lastScannedAt) : null,
      lastScannedBy: d.lastScannedBy ? String(d.lastScannedBy) : null,
      modelVersion: d.modelVersion ? String(d.modelVersion) : undefined,
      marketSummary: String(d.marketSummary || ''),
      scanCount: Number(d.scanCount || 0),
      rssHeadlineCount: Number(d.rssHeadlineCount || 0),
      searchQueries: Array.isArray(d.searchQueries)
        ? d.searchQueries.map((q: unknown) => trunc(q, 140)).filter(Boolean).slice(0, 12)
        : [],
      brandStrategies: Array.isArray(d.brandStrategies) ? d.brandStrategies : [],
      trendPulse: Array.isArray(d.trendPulse) ? d.trendPulse : [],
      webSources: Array.isArray(d.webSources) ? d.webSources : [],
      updates: Array.isArray(d.updates) ? d.updates : [],
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `${MARKET_RADAR_DOC_PATH}/${MARKET_RADAR_DOC_ID}`);
    return createEmptyMarketRadarSnapshot();
  }
}

export async function updateTrackedRadarBrandsFs(
  currentUser: DbUser,
  brands: string[]
): Promise<string[]> {
  requireCurrentUser();
  const cleanBrands = Array.from(
    new Set(brands.map((b) => trunc(b, 80).trim()).filter(Boolean))
  ).slice(0, 15);
  const nextBrands = cleanBrands.length > 0 ? cleanBrands : [...DEFAULT_MARKET_RADAR_BRANDS];
  const ref = doc(db, MARKET_RADAR_DOC_PATH, MARKET_RADAR_DOC_ID);
  try {
    const existing = await getMarketRadarFeedFs();
    const nowIso = new Date().toISOString();
    await setDoc(
      ref,
      {
        trackedBrands: nextBrands,
        lastScannedAt: existing.lastScannedAt,
        lastScannedBy: existing.lastScannedBy || trunc(currentUser.name || currentUser.email, 120),
        modelVersion: existing.modelVersion || null,
        marketSummary: trunc(existing.marketSummary, 2000),
        scanCount: Number(existing.scanCount || 0),
        rssHeadlineCount: Number(existing.rssHeadlineCount || 0),
        searchQueries: (existing.searchQueries || []).slice(0, 12),
        brandStrategies: (existing.brandStrategies || []).slice(0, 12),
        trendPulse: (existing.trendPulse || []).slice(0, 8),
        webSources: (existing.webSources || []).slice(0, 18),
        updates: (existing.updates || []).slice(0, 50),
        updatedAt: nowIso,
      },
      { merge: true }
    );
    return nextBrands;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `${MARKET_RADAR_DOC_PATH}/${MARKET_RADAR_DOC_ID}`);
    return nextBrands;
  }
}

export async function saveMarketRadarScanFs(
  currentUser: DbUser,
  incoming: IncomingMarketRadarScanPayload,
  trackedBrands?: string[]
): Promise<MarketRadarFeedSnapshot> {
  requireCurrentUser();
  const existing = await getMarketRadarFeedFs();
  const nowIso = incoming.scannedAt || new Date().toISOString();

  const existingById = new Map<string, MarketRadarUpdateItem>();
  for (const item of existing.updates) {
    if (item && item.id) {
      existingById.set(item.id, { ...item, isNew: false });
    }
  }

  let newDiscoveriesCount = 0;
  for (const rawItem of incoming.updates || []) {
    if (!rawItem || !rawItem.id) continue;
    const prev = existingById.get(rawItem.id);
    if (prev) {
      existingById.set(rawItem.id, {
        ...prev,
        ...rawItem,
        title: trunc(rawItem.title, 220),
        summary: trunc(rawItem.summary, 600),
        marketingTakeaway: trunc(rawItem.marketingTakeaway, 320),
        sourceTitle: trunc(rawItem.sourceTitle, 120),
        sourceUrl: trunc(rawItem.sourceUrl, 600),
        publishedHint: trunc(rawItem.publishedHint, 64),
        firstSeenAt: prev.firstSeenAt || nowIso,
        lastSeenAt: nowIso,
        isNew: false,
      });
    } else {
      newDiscoveriesCount += 1;
      existingById.set(rawItem.id, {
        ...rawItem,
        title: trunc(rawItem.title, 220),
        summary: trunc(rawItem.summary, 600),
        marketingTakeaway: trunc(rawItem.marketingTakeaway, 320),
        sourceTitle: trunc(rawItem.sourceTitle, 120),
        sourceUrl: trunc(rawItem.sourceUrl, 600),
        publishedHint: trunc(rawItem.publishedHint, 64),
        firstSeenAt: rawItem.firstSeenAt || nowIso,
        lastSeenAt: nowIso,
        isNew: true,
      });
    }
  }

  // Sort newly discovered & most recently seen updates first, capped cleanly at 50 items
  const mergedUpdates = Array.from(existingById.values())
    .sort((a, b) => {
      const aNew = a.isNew ? 1 : 0;
      const bNew = b.isNew ? 1 : 0;
      if (aNew !== bNew) return bNew - aNew;
      const aLast = Date.parse(a.lastSeenAt || a.firstSeenAt || '') || 0;
      const bLast = Date.parse(b.lastSeenAt || b.firstSeenAt || '') || 0;
      return bLast - aLast;
    })
    .slice(0, 50);

  const cleanBrands =
    trackedBrands && trackedBrands.length > 0
      ? Array.from(new Set(trackedBrands.map((b) => trunc(b, 80).trim()).filter(Boolean))).slice(0, 15)
      : existing.trackedBrands;

  const compactStrategies: MarketRadarBrandInsight[] = (incoming.brandStrategies || []).slice(0, 12).map((s) => ({
    brand: trunc(s.brand, 80),
    headline: trunc(s.headline, 220),
    primaryChannels: (s.primaryChannels || []).map((c) => trunc(c, 40)).filter(Boolean).slice(0, 6),
    activeCampaignOrMove: trunc(s.activeCampaignOrMove, 450),
    threatOrOpportunity: trunc(s.threatOrOpportunity, 400),
  }));

  const compactTrends: MarketRadarTrend[] = (incoming.trendPulse || []).slice(0, 8).map((t) => ({
    trendTitle: trunc(t.trendTitle, 160),
    category: trunc(t.category, 60),
    description: trunc(t.description, 450),
    brandsInvolved: (t.brandsInvolved || []).map((b) => trunc(b, 60)).filter(Boolean).slice(0, 8),
    sidsFarmAction: trunc(t.sidsFarmAction, 400),
  }));

  const compactSources: MarketRadarWebSource[] = (incoming.webSources || []).slice(0, 18).map((w) => ({
    title: trunc(w.title, 140),
    url: trunc(w.url, 500),
    domain: trunc(w.domain, 100),
  }));

  const snapshot: MarketRadarFeedSnapshot = {
    trackedBrands: cleanBrands,
    lastScannedAt: nowIso,
    lastScannedBy: trunc(currentUser.name || currentUser.email, 120),
    modelVersion: incoming.modelVersion ? trunc(incoming.modelVersion, 80) : undefined,
    marketSummary: trunc(incoming.marketSummary, 2000),
    scanCount: Number(existing.scanCount || 0) + 1,
    rssHeadlineCount: Number(incoming.rssHeadlineCount || 0),
    searchQueries: (incoming.searchQueries || []).map((q) => trunc(q, 140)).filter(Boolean).slice(0, 12),
    brandStrategies: compactStrategies,
    trendPulse: compactTrends,
    webSources: compactSources,
    updates: mergedUpdates,
  };

  const ref = doc(db, MARKET_RADAR_DOC_PATH, MARKET_RADAR_DOC_ID);
  try {
    await setDoc(ref, {
      ...snapshot,
      newDiscoveriesCount,
      updatedAt: new Date().toISOString(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `${MARKET_RADAR_DOC_PATH}/${MARKET_RADAR_DOC_ID}`);
  }

  return snapshot;
}

const HYDERABAD_EVENTS_DOC_ID = 'hyderabad_upcoming_events';

export interface IncomingHyderabadEventsScanPayload {
  modelVersion?: string;
  scannedAt: string;
  citySummary: string;
  rssHeadlineCount?: number;
  searchQueries?: string[];
  webSources: MarketRadarWebSource[];
  events: HyderabadUpcomingEventItem[];
}

function createEmptyHyderabadEventsSnapshot(): HyderabadEventsFeedSnapshot {
  return {
    lastScannedAt: null,
    lastScannedBy: null,
    modelVersion: undefined,
    citySummary: '',
    scanCount: 0,
    rssHeadlineCount: 0,
    searchQueries: [],
    webSources: [],
    events: [],
  };
}

function normalizeHydSnapshotDoc(d: Record<string, any>): HyderabadEventsFeedSnapshot {
  return {
    lastScannedAt: d.lastScannedAt ? String(d.lastScannedAt) : null,
    lastScannedBy: d.lastScannedBy ? String(d.lastScannedBy) : null,
    modelVersion: d.modelVersion ? String(d.modelVersion) : undefined,
    citySummary: String(d.citySummary || ''),
    scanCount: Number(d.scanCount || 0),
    rssHeadlineCount: Number(d.rssHeadlineCount || 0),
    searchQueries: Array.isArray(d.searchQueries)
      ? d.searchQueries.map((q: unknown) => trunc(q, 140)).filter(Boolean).slice(0, 12)
      : [],
    webSources: Array.isArray(d.webSources) ? d.webSources : [],
    events: Array.isArray(d.events) ? d.events : [],
  };
}

export async function getHyderabadEventsFeedFs(): Promise<HyderabadEventsFeedSnapshot> {
  requireCurrentUser();
  const ref = doc(db, MARKET_RADAR_DOC_PATH, HYDERABAD_EVENTS_DOC_ID);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      return createEmptyHyderabadEventsSnapshot();
    }
    return normalizeHydSnapshotDoc(snap.data() as Record<string, any>);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `${MARKET_RADAR_DOC_PATH}/${HYDERABAD_EVENTS_DOC_ID}`);
    return createEmptyHyderabadEventsSnapshot();
  }
}

export function subscribeHyderabadEventsFeedFs(
  onUpdate: (snapshot: HyderabadEventsFeedSnapshot) => void,
  onError?: (err: Error) => void
): () => void {
  if (!auth.currentUser) {
    return () => {};
  }
  const ref = doc(db, MARKET_RADAR_DOC_PATH, HYDERABAD_EVENTS_DOC_ID);
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onUpdate(createEmptyHyderabadEventsSnapshot());
        return;
      }
      onUpdate(normalizeHydSnapshotDoc(snap.data() as Record<string, any>));
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

export async function saveHyderabadEventsScanFs(
  currentUser: DbUser,
  incoming: IncomingHyderabadEventsScanPayload
): Promise<HyderabadEventsFeedSnapshot> {
  requireCurrentUser();
  const existing = await getHyderabadEventsFeedFs();
  const nowIso = incoming.scannedAt || new Date().toISOString();

  const existingById = new Map<string, HyderabadUpcomingEventItem>();
  for (const ev of existing.events) {
    if (ev && ev.id) {
      existingById.set(ev.id, { ...ev, isNew: false });
    }
  }

  let newDiscoveriesCount = 0;
  for (const rawEv of incoming.events || []) {
    if (!rawEv || !rawEv.id) continue;
    const prev = existingById.get(rawEv.id);
    if (prev) {
      existingById.set(rawEv.id, {
        ...prev,
        ...rawEv,
        title: trunc(rawEv.title, 200),
        venue: trunc(rawEv.venue, 140),
        area: trunc(rawEv.area, 80),
        organizer: trunc(rawEv.organizer, 120),
        expectedFootfall: trunc(rawEv.expectedFootfall, 80),
        entryType: trunc(rawEv.entryType, 60),
        audienceFit: trunc(rawEv.audienceFit, 120),
        btlPitchIdea: trunc(rawEv.btlPitchIdea, 280),
        summary: trunc(rawEv.summary, 500),
        sourceTitle: trunc(rawEv.sourceTitle, 100),
        sourceUrl: trunc(rawEv.sourceUrl, 600),
        // Preserve team shortlisting & scouting status across live scans
        btlStatus: prev.btlStatus || 'New',
        btlNotes: prev.btlNotes || '',
        flaggedByUid: prev.flaggedByUid,
        flaggedByName: prev.flaggedByName,
        flaggedByRole: prev.flaggedByRole,
        firstSeenAt: prev.firstSeenAt || nowIso,
        lastSeenAt: nowIso,
        isNew: false,
      });
    } else {
      newDiscoveriesCount += 1;
      existingById.set(rawEv.id, {
        ...rawEv,
        title: trunc(rawEv.title, 200),
        venue: trunc(rawEv.venue, 140),
        area: trunc(rawEv.area, 80),
        organizer: trunc(rawEv.organizer, 120),
        expectedFootfall: trunc(rawEv.expectedFootfall, 80),
        entryType: trunc(rawEv.entryType, 60),
        audienceFit: trunc(rawEv.audienceFit, 120),
        btlPitchIdea: trunc(rawEv.btlPitchIdea, 280),
        summary: trunc(rawEv.summary, 500),
        sourceTitle: trunc(rawEv.sourceTitle, 100),
        sourceUrl: trunc(rawEv.sourceUrl, 600),
        btlStatus: 'New',
        btlNotes: '',
        firstSeenAt: rawEv.firstSeenAt || nowIso,
        lastSeenAt: nowIso,
        isNew: true,
      });
    }
  }

  const mergedEvents = Array.from(existingById.values())
    .sort((a, b) => {
      const aActive = a.btlStatus && a.btlStatus !== 'New' && a.btlStatus !== 'Skipped' ? 1 : 0;
      const bActive = b.btlStatus && b.btlStatus !== 'New' && b.btlStatus !== 'Skipped' ? 1 : 0;
      if (aActive !== bActive) return bActive - aActive;
      const aDate = a.sortDateIso ? Date.parse(a.sortDateIso) : Number.MAX_SAFE_INTEGER;
      const bDate = b.sortDateIso ? Date.parse(b.sortDateIso) : Number.MAX_SAFE_INTEGER;
      if (aDate !== bDate) return aDate - bDate;
      const aLast = Date.parse(a.lastSeenAt || a.firstSeenAt || '') || 0;
      const bLast = Date.parse(b.lastSeenAt || b.firstSeenAt || '') || 0;
      return bLast - aLast;
    })
    .slice(0, 60);

  const compactSources: MarketRadarWebSource[] = (incoming.webSources || []).slice(0, 22).map((w) => ({
    title: trunc(w.title, 140),
    url: trunc(w.url, 500),
    domain: trunc(w.domain, 100),
  }));

  const snapshot: HyderabadEventsFeedSnapshot = {
    lastScannedAt: nowIso,
    lastScannedBy: trunc(currentUser.name || currentUser.email, 120),
    modelVersion: incoming.modelVersion ? trunc(incoming.modelVersion, 80) : undefined,
    citySummary: trunc(incoming.citySummary, 2000),
    scanCount: Number(existing.scanCount || 0) + 1,
    rssHeadlineCount: Number(incoming.rssHeadlineCount || 0),
    searchQueries: (incoming.searchQueries || []).map((q) => trunc(q, 140)).filter(Boolean).slice(0, 12),
    webSources: compactSources,
    events: mergedEvents,
  };

  const ref = doc(db, MARKET_RADAR_DOC_PATH, HYDERABAD_EVENTS_DOC_ID);
  try {
    await setDoc(ref, {
      ...snapshot,
      newDiscoveriesCount,
      updatedAt: new Date().toISOString(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `${MARKET_RADAR_DOC_PATH}/${HYDERABAD_EVENTS_DOC_ID}`);
  }

  return snapshot;
}

export async function updateHyderabadEventBtlStatusFs(
  currentUser: DbUser,
  eventId: string,
  btlStatus: HyderabadBtlFlagStatus,
  btlNotes?: string
): Promise<HyderabadEventsFeedSnapshot> {
  requireCurrentUser();
  const existing = await getHyderabadEventsFeedFs();
  const roleLabel =
    currentUser.roleName === 'Leadership Team'
      ? 'Leadership'
      : currentUser.memberTier === 'Intern'
      ? 'Intern'
      : 'Executive';

  const updatedEvents = existing.events.map((ev) => {
    if (ev.id !== eventId) return ev;
    return {
      ...ev,
      btlStatus,
      btlNotes: btlNotes !== undefined ? trunc(btlNotes, 280) : ev.btlNotes || '',
      flaggedByUid: currentUser.uid,
      flaggedByName: trunc(currentUser.name || currentUser.email, 100),
      flaggedByRole: roleLabel,
      lastSeenAt: new Date().toISOString(),
    };
  });

  const snapshot: HyderabadEventsFeedSnapshot = {
    ...existing,
    events: updatedEvents,
  };

  const ref = doc(db, MARKET_RADAR_DOC_PATH, HYDERABAD_EVENTS_DOC_ID);
  try {
    await setDoc(
      ref,
      {
        ...snapshot,
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `${MARKET_RADAR_DOC_PATH}/${HYDERABAD_EVENTS_DOC_ID}`);
  }

  return snapshot;
}





