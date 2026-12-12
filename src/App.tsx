import React, { useCallback, useEffect, useRef, useState } from 'react';
import { APIProvider } from '@vis.gl/react-google-maps';
import {
  AlertTriangle,
  Archive,
  BarChart3,
  Bell,
  BookOpen,
  Briefcase,
  CalendarDays,
  ClipboardCheck,
  ClipboardList,
  Camera,
  Compass,
  FileSpreadsheet,
  IndianRupee,
  LayoutDashboard,
  LogOut,
  Mail,
  Menu,
  MessageSquare,
  Plus,
  PlusCircle,
  RefreshCw,
  Route as RouteIcon,
  Settings,
  ShieldCheck,
  Sparkles,
  Swords,
  Trophy,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { AiChatView, AiInsightsView } from './components/AiIntelligenceView';
import { ArchiveView } from './components/ArchiveView';
import { AttendanceView } from './components/AttendanceView';
import { BrandCatalogView } from './components/BrandCatalogView';
import { CompetitorsView } from './components/CompetitorsView';
import { DashboardView } from './components/DashboardView';
import { CreateEventView, EventDetailsView, EventsListView } from './components/EventsView';
import { FeedbackView } from './components/FeedbackView';
import { InternDashboardView } from './components/InternDashboardView';
import { BoardTab, LeadershipBoardView } from './components/LeadershipBoardView';
import { LeadershipDashboardView } from './components/LeadershipDashboardView';
import { LoginView } from './components/LoginView';
import { MediaGalleryView } from './components/MediaGalleryView';
import { MilestoneToastContainer, ToastAlertItem } from './components/MilestoneToastContainer';
import { BtlRecceWorkspace, RecceSectionTab } from './components/recce/BtlRecceWorkspace';
import { EmailAutomationView, ReportsView } from './components/ReportsEmailView';
import { SalesView } from './components/SalesView';
import { AccountOnboardingType, SettingsView, TeamManagementView } from './components/TeamSettingsView';
import { TravelAllowanceView } from './components/TravelAllowanceView';
import { logoutUser, SignInPortal, subscribeAuth } from './lib/firebase';
import {
  ensureOneMonthDemoBootstrapFs,
  isUserFullTimerOrLeader,
  isUserLeadership,
  listNotificationsFs,
  markNotificationReadFs,
  purgeOrphanedEventRecordsFs,
  subscribeLeadershipNotificationsFeed,
  subscribeUnreadNotificationsCount,
  syncCurrentUser,
} from './lib/firestoreStore';
import { seedDemoRecceDataFs } from './lib/recceStore';
import { getTodayIsoLocal, getWeekBounds } from './lib/weekUtils';
import { DbUser, MemberTier, NavPage, NotificationItem } from './types';

interface NavSection {
  title: string;
  items: {
    id: NavPage;
    label: string;
    icon: any;
    leadershipOnly?: boolean;
    executiveOnly?: boolean;
    fullTimerOnly?: boolean;
    internOnly?: boolean;
    nonLeadership?: boolean;
  }[];
}

const OPERATIONAL_PAGES: NavPage[] = [
  'dashboard',
  'intern-dashboard',
  'travel-allowance',
  'attendance',
  'events',
  'create-event',
  'event-details',
  'recce',
  'media',
  'feedback',
  'sales',
  'competitors',
];

const NAV_SECTIONS: NavSection[] = [
  {
    title: 'Field Operations',
    items: [
      { id: 'leadership-dashboard', label: 'Leadership Dashboard', icon: ShieldCheck, leadershipOnly: true },
      { id: 'dashboard', label: 'Marketing Executives', icon: LayoutDashboard, executiveOnly: true },
      { id: 'intern-dashboard', label: 'Intern Data Entry', icon: ClipboardList, internOnly: true },
      { id: 'travel-allowance', label: 'Travel Allowance', icon: RouteIcon, nonLeadership: true },
      { id: 'attendance', label: 'Attendance', icon: ClipboardCheck, nonLeadership: true },
      { id: 'events', label: 'Events', icon: CalendarDays, nonLeadership: true },
      { id: 'create-event', label: 'Schedule Event', icon: PlusCircle, executiveOnly: true },
      { id: 'recce', label: 'BTL Recce', icon: Compass, nonLeadership: true },
      { id: 'media', label: 'Media Gallery', icon: Camera, nonLeadership: true },
      { id: 'feedback', label: 'Customer Feedback', icon: MessageSquare, nonLeadership: true },
      { id: 'sales', label: 'Sales, Coupons & App', icon: IndianRupee, nonLeadership: true },
      { id: 'competitors', label: 'Competitors', icon: Swords, executiveOnly: true },
      { id: 'leadership-board', label: 'Leader Board', icon: Trophy },
      { id: 'archive', label: 'Past Weeks Archive', icon: Archive },
    ],
  },
  {
    title: 'AI & Reporting',
    items: [
      { id: 'ai-insights', label: 'AI Insights', icon: Sparkles, fullTimerOnly: true },
      { id: 'ai-chat', label: 'AI Chat Assistant', icon: BarChart3, fullTimerOnly: true },
      { id: 'reports', label: 'Reports & Export', icon: FileSpreadsheet, fullTimerOnly: true },
      { id: 'email-automation', label: 'Email Automation', icon: Mail, fullTimerOnly: true },
    ],
  },
  {
    title: 'Organization',
    items: [
      { id: 'brand-catalog', label: 'Company & Products', icon: BookOpen },
      { id: 'team', label: 'Team & Access', icon: Users, fullTimerOnly: true },
      { id: 'settings', label: 'Settings', icon: Settings, fullTimerOnly: true },
    ],
  },
];

const ALL_NAV_ITEMS = NAV_SECTIONS.flatMap((s) => s.items);
const GOOGLE_MAPS_API_KEY = String(import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '').trim();
const HAS_VALID_MAPS_KEY = Boolean(GOOGLE_MAPS_API_KEY && !GOOGLE_MAPS_API_KEY.startsWith('MY_'));

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [isSignedIn, setIsSignedIn] = useState(false);
  const [dbUser, setDbUser] = useState<DbUser | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [hasDemoData, setHasDemoData] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);

  const [loginPortal, setLoginPortal] = useState<SignInPortal>(() => {
    try {
      const saved = sessionStorage.getItem('sidsfarm_login_portal');
      if (saved === 'intern' || saved === 'leadership' || saved === 'full-timer') return saved;
      return 'full-timer';
    } catch {
      return 'full-timer';
    }
  });
  const pendingPortalRef = useRef<SignInPortal | null>(null);
  const loadInFlightRef = useRef<Promise<void> | null>(null);
  const hasSetInitialRouteRef = useRef(false);
  const [portalError, setPortalError] = useState<string | null>(null);

  const [page, setPage] = useState<NavPage>('dashboard');
  const [selectedEventId, setSelectedEventId] = useState<string>('');
  const [recceInitialSection, setRecceInitialSection] = useState<RecceSectionTab>('dashboard');
  const [recceNavKey, setRecceNavKey] = useState(0);
  const [leaderboardInitialTab, setLeaderboardInitialTab] = useState<BoardTab>('rankings');
  const [leaderboardNavKey, setLeaderboardNavKey] = useState(0);
  const [internEntryTab, setInternEntryTab] = useState<'feedback' | 'sales' | 'lead' | 'recharge' | 'coupon' | 'photos'>('feedback');
  const [internNavKey, setInternNavKey] = useState(0);
  const [teamOnboardingTier, setTeamOnboardingTier] = useState<MemberTier>('Full-Timer');
  const [teamAccountType, setTeamAccountType] = useState<AccountOnboardingType>('Full-Timer');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [toasts, setToasts] = useState<ToastAlertItem[]>([]);
  const [gmpQuotaExceeded, setGmpQuotaExceeded] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [weekScope, setWeekScope] = useState<{
    weekKey: string;
    label: string;
    pastWeeksCount: number | null;
  }>(() => {
    const initial = getWeekBounds(getTodayIsoLocal());
    return { weekKey: initial.weekKey, label: initial.label, pastWeeksCount: null };
  });

  const handleScopeChange = useCallback(
    (scope: { weekKey: string; label: string; pastWeeksCount: number }) => {
      setWeekScope((prev) => {
        if (
          prev.weekKey === scope.weekKey &&
          prev.label === scope.label &&
          prev.pastWeeksCount === scope.pastWeeksCount
        ) {
          return prev;
        }
        return scope;
      });
    },
    []
  );

  const handleTopRefresh = () => {
    setIsRefreshing(true);
    setRefreshTick((t) => t + 1);
    loadMe();
    window.setTimeout(() => setIsRefreshing(false), 600);
  };

  const handlePortalChange = (nextPortal: SignInPortal) => {
    setLoginPortal(nextPortal);
    pendingPortalRef.current = nextPortal;
    setPortalError(null);
    try {
      sessionStorage.setItem('sidsfarm_login_portal', nextPortal);
    } catch {
      // ignore storage errors
    }
  };

  const getActivePortal = (explicitPortal?: SignInPortal): SignInPortal => {
    if (explicitPortal) return explicitPortal;
    if (pendingPortalRef.current) return pendingPortalRef.current;
    try {
      const stored = sessionStorage.getItem('sidsfarm_login_portal');
      if (stored === 'intern' || stored === 'full-timer' || stored === 'leadership') return stored;
    } catch {
      // ignore storage errors
    }
    return 'full-timer';
  };

  const loadMe = async (explicitPortal?: SignInPortal) => {
    if (loadInFlightRef.current) {
      return loadInFlightRef.current;
    }

    const run = (async () => {
      setLoadError(null);
      setPortalError(null);
      const activePortal = getActivePortal(explicitPortal);
      try {
        const me = await syncCurrentUser();
        const leadershipAccess = isUserLeadership(me.user);
        const fullTimerAccess = isUserFullTimerOrLeader(me.user);

        if (activePortal === 'leadership' && !leadershipAccess) {
          await logoutUser();
          setDbUser(null);
          setPortalError(
            `Access restricted for Leadership Login: ${me.user.email} does not hold Leadership Team access. Switch to "Executives" or "Interns", or ask a Leadership member to grant Leadership access in Team & Executive Access.`
          );
          return;
        }

        if (activePortal === 'full-timer' && !fullTimerAccess) {
          await logoutUser();
          setDbUser(null);
          setPortalError(
            `Access restricted for Marketing Executives Login: ${me.user.email} currently has Intern access. Switch to "Interns" or ask a Marketing Executive to update your role in Team & Executive Access.`
          );
          return;
        }

        setLoginPortal(activePortal);
        setDbUser(me.user);
        setHasDemoData(Boolean(me.hasDemoData));
        setUnreadCount(me.unreadNotifications || 0);

        if (!fullTimerAccess) {
          hasSetInitialRouteRef.current = true;
          setPage('intern-dashboard');
        } else if (activePortal === 'leadership' && leadershipAccess) {
          setPage((prev) => {
            if (!hasSetInitialRouteRef.current || OPERATIONAL_PAGES.includes(prev)) {
              return 'leadership-dashboard';
            }
            return prev;
          });
          hasSetInitialRouteRef.current = true;
          purgeOrphanedEventRecordsFs().catch(() => {});
          ensureOneMonthDemoBootstrapFs(me.user)
            .then(async (boot) => {
              if (boot?.seeded) {
                await seedDemoRecceDataFs(me.user, { forceReplace: true }).catch(() => 0);
                setHasDemoData(true);
                setSelectedEventId((prev) => (prev.startsWith('demo_') ? '' : prev));
                setRefreshTick((t) => t + 1);
              }
            })
            .catch(() => {});
        } else {
          setPage((prev) => {
            if (
              !hasSetInitialRouteRef.current ||
              prev === 'intern-dashboard' ||
              prev === 'leadership-dashboard'
            ) {
              return 'dashboard';
            }
            return prev;
          });
          hasSetInitialRouteRef.current = true;
          purgeOrphanedEventRecordsFs().catch(() => {});
          ensureOneMonthDemoBootstrapFs(me.user)
            .then(async (boot) => {
              if (boot?.seeded) {
                await seedDemoRecceDataFs(me.user, { forceReplace: true }).catch(() => 0);
                setHasDemoData(true);
                setSelectedEventId((prev) => (prev.startsWith('demo_') ? '' : prev));
                setPage((prev) => (prev === 'event-details' ? 'events' : prev));
                setRefreshTick((t) => t + 1);
              }
            })
            .catch(() => {});
        }
      } catch (err: any) {
        console.error('Failed loading user profile:', err);
        const msg = String(err?.message || '');
        if (
          msg.includes('Access not granted yet') ||
          msg.includes('Access paused') ||
          msg.includes('Account is deactivated')
        ) {
          await logoutUser();
          setDbUser(null);
          setPortalError(msg);
          return;
        }
        setLoadError(msg || 'Unable to synchronize workspace profile.');
      } finally {
        loadInFlightRef.current = null;
      }
    })();

    loadInFlightRef.current = run;
    return run;
  };

  const handleSignOut = async () => {
    setPortalError(null);
    setLoadError(null);
    await logoutUser();
  };

  useEffect(() => {
    const unsub = subscribeAuth((user) => {
      setIsSignedIn(Boolean(user));
      setAuthReady(true);
      if (user) {
        loadMe();
      } else {
        hasSetInitialRouteRef.current = false;
        setDbUser(null);
        setLoadError(null);
        setSelectedEventId('');
        setPage((prev) => (prev === 'event-details' ? 'events' : prev));
      }
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (!dbUser?.uid) {
      setUnreadCount(0);
      return;
    }
    const unsub = subscribeUnreadNotificationsCount((count) => {
      setUnreadCount(count);
    });
    return unsub;
  }, [dbUser?.uid]);

  useEffect(() => {
    if (!dbUser?.uid || !isUserFullTimerOrLeader(dbUser)) {
      setToasts([]);
      return;
    }
    const unsub = subscribeLeadershipNotificationsFeed((item) => {
      const isMilestoneOrUrgent =
        item.type.startsWith('MILESTONE_') ||
        item.severity === 'critical' ||
        item.type === 'EVENT_COMPLETED';
      if (!isMilestoneOrUrgent) return;
      setToasts((prev) => {
        if (prev.some((t) => t.id === item.id)) return prev;
        return [...prev.slice(-3), item];
      });
    });
    return unsub;
  }, [dbUser?.uid, dbUser?.roleName, dbUser?.memberTier]);

  useEffect(() => {
    const onQuotaExceeded = () => setGmpQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
  }, []);

  const navigate = (
    nextPage: NavPage,
    eventId?: string,
    teamTier?: MemberTier,
    accountType?: AccountOnboardingType
  ) => {
    const isLeaderSessionActive = Boolean(dbUser && isUserLeadership(dbUser) && loginPortal === 'leadership');
    if (isLeaderSessionActive && OPERATIONAL_PAGES.includes(nextPage)) {
      setPage('leadership-dashboard');
      setMobileMenuOpen(false);
      return;
    }

    if (nextPage === 'recce') {
      const validSections: RecceSectionTab[] = [
        'dashboard',
        'add',
        'records',
        'map',
        'approvals',
        'reports',
      ];
      setRecceInitialSection(
        eventId && validSections.includes(eventId as RecceSectionTab)
          ? (eventId as RecceSectionTab)
          : 'dashboard'
      );
      setRecceNavKey((k) => k + 1);
    } else if (nextPage === 'leadership-board') {
      const validBoardTabs: BoardTab[] = ['rankings', 'heatmap', 'scorecards', 'instructions'];
      setLeaderboardInitialTab(
        eventId && validBoardTabs.includes(eventId as BoardTab)
          ? (eventId as BoardTab)
          : 'rankings'
      );
      setLeaderboardNavKey((k) => k + 1);
    } else if (nextPage === 'intern-dashboard') {
      const validInternTabs = ['feedback', 'sales', 'lead', 'recharge', 'coupon', 'photos'] as const;
      if (eventId && (validInternTabs as readonly string[]).includes(eventId)) {
        setInternEntryTab(eventId as (typeof validInternTabs)[number]);
        setInternNavKey((k) => k + 1);
      }
    } else if (eventId) {
      setSelectedEventId(eventId);
    }
    if (nextPage === 'team') {
      if (!isLeaderSessionActive) {
        setTeamAccountType('Intern');
        setTeamOnboardingTier('Intern');
      } else if (accountType) {
        setTeamAccountType(accountType);
        setTeamOnboardingTier(accountType === 'Intern' ? 'Intern' : 'Full-Timer');
      } else if (teamTier) {
        setTeamOnboardingTier(teamTier);
        setTeamAccountType(teamTier === 'Intern' ? 'Intern' : 'Full-Timer');
      }
    } else if (accountType) {
      setTeamAccountType(accountType);
      setTeamOnboardingTier(accountType === 'Intern' ? 'Intern' : 'Full-Timer');
    } else if (teamTier) {
      setTeamOnboardingTier(teamTier);
      setTeamAccountType(teamTier === 'Intern' ? 'Intern' : 'Full-Timer');
    }
    setPage(nextPage);
    setMobileMenuOpen(false);
  };

  const openNotifications = async () => {
    const nextOpen = !notifOpen;
    setNotifOpen(nextOpen);
    if (nextOpen) {
      try {
        const list = await listNotificationsFs();
        setNotifications(list);
      } catch {
        // ignore
      }
    }
  };

  const handleMarkRead = async (id: string) => {
    await markNotificationReadFs(id);
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, isRead: true } : n)));
    setUnreadCount((c) => Math.max(0, c - 1));
  };

  const dismissToast = (id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  };

  const dismissAllToasts = () => {
    setToasts([]);
  };

  const handleToastMarkRead = async (id: string, isPreview?: boolean) => {
    dismissToast(id);
    if (!isPreview) {
      try {
        await handleMarkRead(id);
      } catch {
        // ignore if already read or permission unavailable
      }
    }
  };

  const handleToastOpenEvent = async (eventId: string, notifId: string, isPreview?: boolean) => {
    dismissToast(notifId);
    const isLeaderSessionActive = Boolean(dbUser && isUserLeadership(dbUser) && loginPortal === 'leadership');
    if (isLeaderSessionActive) {
      navigate('leadership-dashboard');
    } else {
      navigate('event-details', eventId);
    }
    if (!isPreview) {
      try {
        await handleMarkRead(notifId);
      } catch {
        // ignore
      }
    }
  };

  const handlePreviewToast = (toast: ToastAlertItem) => {
    setToasts((prev) => [...prev.filter((t) => t.id !== toast.id).slice(-3), toast]);
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#FAF9F4] flex items-center justify-center text-xs text-[#526658]">
        Initializing Sid&apos;s Farm BTL Platform...
      </div>
    );
  }

  if (!isSignedIn) {
    return (
      <LoginView
        portal={loginPortal}
        onPortalChange={handlePortalChange}
        externalError={portalError}
      />
    );
  }

  if (loadError) {
    return (
      <div className="min-h-screen bg-[#FAF9F4] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-[#FECACA] rounded-xl p-6 space-y-4 text-xs">
          <h2 className="text-base font-semibold text-[#991B1B]">Profile Synchronization Error</h2>
          <p className="text-[#111C14] leading-relaxed break-words">{loadError}</p>
          <div className="flex gap-2">
            <button
              onClick={() => loadMe()}
              className="px-4 py-2 bg-[#166534] text-white rounded-lg font-medium cursor-pointer"
            >
              Retry
            </button>
            <button
              onClick={handleSignOut}
              className="px-4 py-2 border border-[#E2EAE3] rounded-lg font-medium cursor-pointer"
            >
              Sign Out
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!dbUser) {
    return (
      <div className="min-h-screen bg-[#FAF9F4] flex items-center justify-center text-xs text-[#526658]">
        Synchronizing workspace profile...
      </div>
    );
  }

  const isLeadershipSession = Boolean(isUserLeadership(dbUser) && loginPortal === 'leadership');
  const isFullTimer = isUserFullTimerOrLeader(dbUser);
  const isExecutiveSession = Boolean(isFullTimer && !isLeadershipSession);
  const memberTierLabel = isLeadershipSession
    ? 'Leadership Office'
    : (dbUser.memberTier || (isFullTimer ? 'Full-Timer' : 'Intern')) === 'Full-Timer'
    ? 'Marketing Executive'
    : 'Intern';
  const visibleSections = NAV_SECTIONS.map((sec) => ({
    ...sec,
    title: isLeadershipSession && sec.title === 'Field Operations' ? 'Performance & Intelligence' : sec.title,
    items: sec.items
      .filter((item) => {
        if (item.leadershipOnly) return isLeadershipSession;
        if (item.executiveOnly) return isExecutiveSession;
        if (item.nonLeadership && isLeadershipSession) return false;
        if (item.internOnly) return !isFullTimer;
        if (item.fullTimerOnly) return isFullTimer;
        return true;
      })
      .map((item) =>
        item.id === 'team'
          ? {
              ...item,
              label: isLeadershipSession ? 'Team, Leadership & Access' : 'Intern Access',
            }
          : item
      ),
  })).filter((sec) => sec.items.length > 0);

  const pageTitle =
    isLeadershipSession && OPERATIONAL_PAGES.includes(page)
      ? 'Leadership Dashboard'
      : page === 'event-details'
      ? 'Event Intelligence Profile'
      : page === 'team'
      ? isLeadershipSession
        ? 'Team, Leadership & Access'
        : 'Intern Access'
      : ALL_NAV_ITEMS.find((n) => n.id === page)?.label || 'Dashboard';

  const appShell = (
    <div className="min-h-screen bg-[#FAF9F4] text-[#111C14] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col bg-[#0F3D22] text-white shrink-0 no-print">
        <div className="px-5 py-4 border-b border-white/10 flex items-center gap-3">
          <img
            src="/assets/aistudio/image_7cc9fec6.png"
            alt="Sid's Farm"
            className="w-10 h-10 object-contain rounded-lg bg-white p-0.5 shrink-0"
          />
          <span className="font-semibold text-sm tracking-tight whitespace-nowrap text-[#FDE047]">
            Sid&apos;s Farm BTL
          </span>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-5 overflow-y-auto">
          {visibleSections.map((section) => (
            <div key={section.title} className="space-y-1">
              <div className="px-3 text-[11px] font-medium text-white/45">{section.title}</div>
              {section.items.map((item) => {
                const Icon = item.icon;
                const active = page === item.id || (page === 'event-details' && item.id === 'events');
                return (
                  <button
                    key={item.id}
                    onClick={() => navigate(item.id)}
                    className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      active ? 'bg-[#FACC15] text-[#111C14] font-semibold' : 'text-white/80 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="p-4 border-t border-white/10 text-xs space-y-3">
          <div>
            <div className="font-medium text-white truncate">{dbUser.name}</div>
            <div className="text-[11px] text-[#FDE047]">
              {memberTierLabel} · {dbUser.roleName}
            </div>
          </div>
          <button
            onClick={handleSignOut}
            className="w-full flex items-center gap-2 px-3 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-medium cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-64 bg-[#0F3D22] text-white flex flex-col h-full">
            <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <img
                  src="/assets/aistudio/image_7cc9fec6.png"
                  alt="Sid's Farm"
                  className="w-8 h-8 object-contain rounded-md bg-white p-0.5"
                />
                <span className="font-semibold text-sm text-[#FDE047]">Sid&apos;s Farm BTL</span>
              </div>
              <button onClick={() => setMobileMenuOpen(false)} className="p-1 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 px-3 py-4 space-y-4 overflow-y-auto">
              {visibleSections.map((section) => (
                <div key={section.title} className="space-y-1">
                  <div className="px-3 text-[11px] font-medium text-white/45">{section.title}</div>
                  {section.items.map((item) => {
                    const Icon = item.icon;
                    const active = page === item.id || (page === 'event-details' && item.id === 'events');
                    return (
                      <button
                        key={item.id}
                        onClick={() => navigate(item.id)}
                        className={`w-full min-h-[44px] flex items-center gap-3 px-3 py-2.5 rounded-lg text-xs font-medium cursor-pointer ${
                          active ? 'bg-[#FACC15] text-[#111C14] font-semibold' : 'text-white/85'
                        }`}
                      >
                        <Icon className="w-4 h-4 shrink-0" />
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              ))}
            </nav>
            <div className="p-4 border-t border-white/10 pb-safe">
              <button
                onClick={handleSignOut}
                className="w-full min-h-[44px] py-2.5 bg-white/10 rounded-lg text-xs text-white font-medium cursor-pointer"
              >
                Sign Out ({dbUser.roleName})
              </button>
            </div>
          </div>
          <div className="flex-1 bg-black/40" onClick={() => setMobileMenuOpen(false)} />
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-[#E2EAE3] px-3 sm:px-4 lg:px-8 py-2.5 lg:py-3 no-print">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
            {/* Left: Menu + Page Title + Current Week */}
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                onClick={() => setMobileMenuOpen(true)}
                className="lg:hidden min-h-[40px] min-w-[40px] -ml-1 flex items-center justify-center rounded-lg hover:bg-[#F3F7F4] cursor-pointer shrink-0"
                aria-label="Open menu"
              >
                <Menu className="w-5 h-5 text-[#111C14]" />
              </button>
              <div className="min-w-0">
                <div className="text-xs text-[#526658] flex items-center gap-2 truncate">
                  <span className="font-semibold text-[#111C14] text-sm truncate">{pageTitle}</span>
                  <span className="hidden sm:inline shrink-0" aria-hidden="true">·</span>
                  <span className="hidden sm:inline shrink-0">{memberTierLabel}</span>
                </div>
                <div className="text-[11px] font-medium text-[#166534] truncate">
                  Current Week ({weekScope.weekKey}): {weekScope.label}
                </div>
              </div>
            </div>

            {/* Right Primary Controls: Notification + Schedule Event */}
            <div className="flex items-center gap-2 shrink-0 xl:order-3">
              <button
                onClick={openNotifications}
                className="relative min-h-[40px] min-w-[40px] sm:min-h-[36px] sm:min-w-[36px] flex items-center justify-center border border-[#E2EAE3] rounded-lg hover:bg-[#F3F7F4] cursor-pointer"
                aria-label="Notifications"
              >
                <Bell className="w-4 h-4 text-[#111C14]" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 bg-[#DC2626] text-white text-[10px] font-mono px-1.5 rounded-full leading-tight">
                    {unreadCount}
                  </span>
                )}
              </button>
              {isExecutiveSession && (
                <button
                  onClick={() => navigate('create-event')}
                  className="inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-2 bg-[#166534] text-white rounded-lg text-xs font-medium hover:bg-[#14532D] cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5 shrink-0" />
                  <span className="sm:hidden">Schedule</span>
                  <span className="hidden sm:inline">Schedule Event</span>
                </button>
              )}
            </div>

            {/* Scope & Team Actions: Past Weeks, Refresh, Add Executive, Add Intern */}
            <div className="w-full xl:w-auto xl:ml-auto flex items-center gap-1.5 sm:gap-2 overflow-x-auto pb-0.5 xl:pb-0 xl:order-2">
              <button
                onClick={() => navigate('archive')}
                className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 min-h-[36px] sm:min-h-0 border rounded-lg text-xs font-medium cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                  page === 'archive'
                    ? 'border-[#166534] bg-[#F0F7F2] text-[#166534]'
                    : 'border-[#E2EAE3] bg-white text-[#111C14] hover:bg-[#F3F7F4]'
                }`}
              >
                <Archive className="w-3.5 h-3.5 text-[#166534] shrink-0" />
                <span>
                  Past Weeks{weekScope.pastWeeksCount !== null ? ` (${weekScope.pastWeeksCount})` : ''}
                </span>
              </button>
              <button
                onClick={handleTopRefresh}
                className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 min-h-[36px] sm:min-h-0 border border-[#E2EAE3] bg-white rounded-lg text-xs font-medium text-[#111C14] hover:bg-[#F3F7F4] cursor-pointer whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${isRefreshing ? 'animate-spin text-[#166534]' : ''}`} />
                <span>Refresh</span>
              </button>
              {isFullTimer && (
                <>
                  {isLeadershipSession && (
                    <>
                      <button
                        onClick={() => navigate('team', undefined, 'Full-Timer', 'Leadership')}
                        className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 min-h-[36px] sm:min-h-0 border rounded-lg text-xs font-medium cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                          page === 'team' && teamAccountType === 'Leadership'
                            ? 'border-[#0F3D22] bg-[#0F3D22] text-[#FDE047]'
                            : 'border-[#0F3D22] bg-[#F3F8F4] text-[#0F3D22] hover:bg-[#DCFCE7]'
                        }`}
                      >
                        <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                        <span>Add Leadership</span>
                      </button>
                      <button
                        onClick={() => navigate('team', undefined, 'Full-Timer', 'Full-Timer')}
                        className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 min-h-[36px] sm:min-h-0 border rounded-lg text-xs font-medium cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                          page === 'team' && teamAccountType === 'Full-Timer'
                            ? 'border-[#166534] bg-[#DCFCE7] text-[#14532D]'
                            : 'border-[#166534] bg-[#F0F7F2] text-[#166534] hover:bg-[#DCFCE7]'
                        }`}
                      >
                        <Briefcase className="w-3.5 h-3.5 shrink-0" />
                        <span>Add Executive</span>
                      </button>
                    </>
                  )}
                  <button
                    onClick={() => navigate('team', undefined, 'Intern', 'Intern')}
                    className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 min-h-[36px] sm:min-h-0 border rounded-lg text-xs font-medium cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                      page === 'team' && teamAccountType === 'Intern'
                        ? 'border-[#166534] bg-[#F0F7F2] text-[#14532D]'
                        : 'border-[#166534] bg-white text-[#166534] hover:bg-[#F0F7F2]'
                    }`}
                  >
                    <UserPlus className="w-3.5 h-3.5 shrink-0" />
                    <span>Add Intern</span>
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Notification Popover */}
          {notifOpen && (
            <div className="fixed inset-x-3 top-24 xl:top-16 sm:inset-x-auto sm:right-4 sm:w-96 bg-white border border-[#E2EAE3] rounded-xl shadow-lg z-40 overflow-hidden">
              <div className="px-4 py-3 border-b border-[#E2EAE3] flex items-center justify-between text-xs">
                <span className="font-semibold text-[#111C14]">Notifications</span>
                <button
                  onClick={() => {
                    setNotifOpen(false);
                    navigate('settings');
                  }}
                  className="text-[#166534] hover:underline cursor-pointer"
                >
                  View All
                </button>
              </div>
              <div className="max-h-80 overflow-y-auto divide-y divide-[#E2EAE3]">
                {notifications.length === 0 ? (
                  <div className="p-4 text-xs text-[#526658]">All caught up.</div>
                ) : (
                  notifications.slice(0, 8).map((n) => (
                    <div
                      key={n.id}
                      onClick={() => {
                        handleMarkRead(n.id);
                        if (isLeadershipSession) {
                          setNotifOpen(false);
                          navigate('leadership-dashboard');
                        } else if (n.eventId) {
                          setNotifOpen(false);
                          navigate('event-details', n.eventId);
                        }
                      }}
                      className={`p-3 text-xs cursor-pointer hover:bg-[#F8FAF8] ${!n.isRead ? 'bg-[#F3F9F4]' : ''}`}
                    >
                      <div className="font-medium text-[#111C14]">{n.title}</div>
                      <div className="text-[#526658] mt-0.5 line-clamp-2">{n.message}</div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </header>

        {/* Viewport */}
        <main className="flex-1 p-3.5 sm:p-5 lg:p-8 pb-24 lg:pb-8 max-w-[1440px] w-full mx-auto">
          {gmpQuotaExceeded && (
            <div className="mb-4 p-3.5 rounded-xl border border-[#FCD34D] bg-[#FFFBEB] text-xs text-[#92400E] flex flex-col sm:flex-row sm:items-center justify-between gap-3 no-print">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-[#D97706] mt-0.5 shrink-0" />
                <div>
                  <div className="font-semibold text-[#78350F]">
                    Google Maps Daily Quota Reached (Demo Key)
                  </div>
                  <div className="mt-0.5 text-[#92400E]">
                    Interactive map rendering reached its daily demo allowance. Live GPS kilometer tracking remains active, and you can upgrade to a billed Cloud key anytime.{' '}
                    <a
                      href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="underline font-semibold text-[#78350F]"
                    >
                      Learn more
                    </a>
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setGmpQuotaExceeded(false)}
                className="self-end sm:self-center px-2.5 py-1 border border-[#FCD34D] bg-white rounded-md font-medium text-[#92400E] hover:bg-[#FEF3C7] cursor-pointer shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}
          {(isLeadershipSession || OPERATIONAL_PAGES.includes(page)) && isLeadershipSession ? (
            page === 'leadership-dashboard' || OPERATIONAL_PAGES.includes(page) ? (
              <LeadershipDashboardView
                key={refreshTick}
                currentUser={dbUser}
                onNavigate={navigate}
                hasDemoData={hasDemoData}
                onDemoChanged={loadMe}
                refreshSignal={refreshTick}
              />
            ) : null
          ) : (
            <>
              {page === 'leadership-dashboard' && (
                <DashboardView
                  currentUser={dbUser}
                  onNavigate={navigate}
                  hasDemoData={hasDemoData}
                  onDemoChanged={loadMe}
                  refreshSignal={refreshTick}
                  onScopeChange={handleScopeChange}
                />
              )}
              {page === 'dashboard' && (
                isFullTimer ? (
                  <DashboardView
                    currentUser={dbUser}
                    onNavigate={navigate}
                    hasDemoData={hasDemoData}
                    onDemoChanged={loadMe}
                    refreshSignal={refreshTick}
                    onScopeChange={handleScopeChange}
                  />
                ) : (
                  <InternDashboardView
                    key={`${refreshTick}-${internNavKey}`}
                    currentUser={dbUser}
                    onNavigate={navigate}
                    initialEntryTab={internEntryTab}
                  />
                )
              )}
              {page === 'intern-dashboard' && (
                <InternDashboardView
                  key={`${refreshTick}-${internNavKey}`}
                  currentUser={dbUser}
                  onNavigate={navigate}
                  initialEntryTab={internEntryTab}
                />
              )}
              {page === 'travel-allowance' && (
                <TravelAllowanceView key={refreshTick} currentUser={dbUser} onNavigate={navigate} />
              )}
              {page === 'attendance' && (
                <AttendanceView key={refreshTick} currentUser={dbUser} onNavigate={navigate} />
              )}
              {page === 'events' && (
                <EventsListView key={refreshTick} currentUser={dbUser} userRole={dbUser.roleName} onNavigate={navigate} />
              )}
              {page === 'create-event' && (
                <CreateEventView
                  currentUser={dbUser}
                  defaultLeaderName={dbUser.name}
                  onCreated={(id) => navigate('event-details', id)}
                  onCancel={() => navigate('events')}
                />
              )}
              {page === 'event-details' && selectedEventId && (
                <EventDetailsView
                  key={`${selectedEventId}-${refreshTick}`}
                  currentUser={dbUser}
                  eventId={selectedEventId}
                  onBack={() => navigate('events')}
                />
              )}
              {page === 'recce' && (
                <BtlRecceWorkspace
                  key={`${refreshTick}-${recceNavKey}`}
                  currentUser={dbUser}
                  onNavigate={navigate}
                  initialSection={recceInitialSection}
                />
              )}
              {page === 'media' && <MediaGalleryView key={refreshTick} currentUser={dbUser} />}
              {page === 'feedback' && <FeedbackView key={refreshTick} currentUser={dbUser} />}
              {page === 'sales' && <SalesView key={refreshTick} currentUser={dbUser} />}
              {page === 'competitors' && <CompetitorsView key={refreshTick} currentUser={dbUser} />}
            </>
          )}
          {page === 'leadership-board' && (
            <LeadershipBoardView
              key={`${refreshTick}-${leaderboardNavKey}`}
              currentUser={dbUser}
              onNavigate={navigate}
              initialTab={leaderboardInitialTab}
              hideOperationalLinks={isLeadershipSession}
            />
          )}
          {page === 'archive' && <ArchiveView key={refreshTick} onNavigate={navigate} />}
          {page === 'ai-insights' && <AiInsightsView currentUser={dbUser} />}
          {page === 'ai-chat' && <AiChatView />}
          {page === 'reports' && <ReportsView key={refreshTick} currentUser={dbUser} />}
          {page === 'email-automation' && <EmailAutomationView currentUser={dbUser} userRole={dbUser.roleName} />}
          {page === 'team' && (
            <TeamManagementView
              key={refreshTick}
              currentUser={dbUser}
              initialOnboardingTier={teamOnboardingTier}
              initialAccountType={teamAccountType}
              allowLeadershipManagement={isLeadershipSession}
            />
          )}
          {page === 'brand-catalog' && <BrandCatalogView />}
          {page === 'settings' && (
            <SettingsView
              key={refreshTick}
              currentUser={dbUser}
              hasDemoData={hasDemoData}
              onDemoChanged={loadMe}
              onPreviewToast={isFullTimer ? handlePreviewToast : undefined}
            />
          )}
        </main>
      </div>

      {/* Mobile Bottom Thumb Navigation Bar */}
      <nav
        aria-label="Mobile bottom navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-[#E2EAE3] pb-safe no-print"
      >
        <div className="grid grid-cols-5 h-14">
          {(isLeadershipSession
            ? [
                { id: 'leadership-dashboard' as NavPage, label: 'Leadership', icon: ShieldCheck },
                { id: 'ai-insights' as NavPage, label: 'Insights', icon: Sparkles },
                { id: 'leadership-board' as NavPage, label: 'Leader', icon: Trophy },
                { id: 'reports' as NavPage, label: 'Reports', icon: FileSpreadsheet },
              ]
            : isFullTimer
            ? [
                { id: 'dashboard' as NavPage, label: 'Execs', icon: LayoutDashboard },
                { id: 'travel-allowance' as NavPage, label: 'Travel', icon: RouteIcon },
                { id: 'events' as NavPage, label: 'Events', icon: CalendarDays },
                { id: 'leadership-board' as NavPage, label: 'Leader', icon: Trophy },
              ]
            : [
                { id: 'intern-dashboard' as NavPage, label: 'Entry', icon: ClipboardList },
                { id: 'travel-allowance' as NavPage, label: 'Travel', icon: RouteIcon },
                { id: 'events' as NavPage, label: 'Events', icon: CalendarDays },
                { id: 'leadership-board' as NavPage, label: 'Leader', icon: Trophy },
              ]
          ).map((tab) => {
            const Icon = tab.icon;
            const active =
              page === tab.id || (tab.id === 'events' && page === 'event-details');
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => navigate(tab.id)}
                className={`flex flex-col items-center justify-center min-h-[44px] gap-0.5 cursor-pointer transition-colors ${
                  active ? 'text-[#166534] font-semibold' : 'text-[#526658]'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="text-[10px] leading-none tracking-tight">{tab.label}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            className="flex flex-col items-center justify-center min-h-[44px] gap-0.5 text-[#526658] cursor-pointer"
          >
            <Menu className="w-5 h-5" />
            <span className="text-[10px] leading-none tracking-tight">More</span>
          </button>
        </div>
      </nav>

      {isFullTimer && (
        <MilestoneToastContainer
          toasts={toasts}
          onDismiss={dismissToast}
          onDismissAll={dismissAllToasts}
          onMarkRead={handleToastMarkRead}
          onOpenEvent={handleToastOpenEvent}
        />
      )}
    </div>
  );

  return HAS_VALID_MAPS_KEY ? (
    <APIProvider apiKey={GOOGLE_MAPS_API_KEY} language="en" region="IN">
      {appShell}
    </APIProvider>
  ) : (
    appShell
  );
}
