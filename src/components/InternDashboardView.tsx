import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArrowUpRight,
  CalendarDays,
  Camera,
  CheckCircle2,
  Compass,
  FlaskConical,
  IndianRupee,
  MapPin,
  MessageSquare,
  RefreshCw,
  Smartphone,
  Sparkles,
  Star,
  Target,
  Ticket,
  TrendingUp,
  Trophy,
  Upload,
  UserPlus,
  Users,
} from 'lucide-react';
import { SIDS_FARM_PRODUCTS } from '../data/sidsFarmCatalog';
import { apiFetch } from '../lib/api';
import { uploadMediaFilesWithAutoDrive } from '../lib/mediaUpload';
import {
  analyzePendingMediaBatchFs,
  createAppRechargeFs,
  createFarmVisitCouponFs,
  createFeedbackFs,
  createLaunchProductReviewFs,
  createLeadFs,
  createSaleFs,
  DEFAULT_LAUNCH_PRODUCTS,
  getDashboardData,
  listEventParticipationSnapshotFs,
  saveUploadedMediaFs,
  subscribeDashboardData,
} from '../lib/firestoreStore';
import { evaluateMemberPerformanceCoaching } from '../lib/performanceCoach';
import { getTodayIsoLocal } from '../lib/weekUtils';
import { computeMemberTargetProgress } from '../lib/targetUtils';
import {
  BtlEvent,
  DbUser,
  EventAttendanceItem,
  LaunchPriceFeedback,
  LaunchProductReviewItem,
  LaunchPurchaseIntent,
  NavPage,
  TargetCadence,
  TravelTripItem,
} from '../types';
import { TravelAllowanceLedger, TravelEventLauncherPanel } from './TravelRideTracker';
import canopyBannerImg from '../assets/images/dashboard_canopy_banner_1796401181384.jpg';

interface InternDashboardViewProps {
  currentUser: DbUser;
  onNavigate: (page: NavPage, eventId?: string) => void;
  initialEntryTab?: 'feedback' | 'sales' | 'lead' | 'recharge' | 'coupon' | 'photos' | 'launch-tasting';
}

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

const PHOTO_CATEGORIES = [
  'Stall Photo',
  'Group Photo',
  'Product Sampling',
  'Customer Interaction',
  'Retail Shelf',
  'Event Photo',
];

const PLAN_TYPES = [
  '30-Day A2 Subscription',
  'Monthly Wallet',
  'Trial Starter Pack',
  'Alternate-Day Buffalo Plan',
  'Custom Recharge',
];

const isEventAssignedToUser = (ev: BtlEvent, user: DbUser): boolean => {
  const email = (user.email || '').trim().toLowerCase();
  const name = (user.name || '').trim().toLowerCase();
  if (
    email &&
    Array.isArray(ev.assignedEmails) &&
    ev.assignedEmails.some((em) => String(em || '').trim().toLowerCase() === email)
  ) {
    return true;
  }
  if (
    name &&
    Array.isArray(ev.assignedMemberNames) &&
    ev.assignedMemberNames.some((nm) => String(nm || '').trim().toLowerCase() === name)
  ) {
    return true;
  }
  return false;
};

const formatEventLabel = (ev: BtlEvent): string => {
  const fmCode = ev.fmNumber || ev.smNumber;
  return fmCode ? `FM ${fmCode}` : ev.eventCode;
};

export const InternDashboardView: React.FC<InternDashboardViewProps> = ({
  currentUser,
  onNavigate,
  initialEntryTab = 'feedback',
}) => {
  const [data, setData] = useState<any>(null);
  const [weekEvents, setWeekEvents] = useState<BtlEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'feedback' | 'sales' | 'lead' | 'recharge' | 'coupon' | 'photos' | 'launch-tasting'>(initialEntryTab);
  const [submitting, setSubmitting] = useState(false);
  const [participationSnapshot, setParticipationSnapshot] = useState<{
    attendance: EventAttendanceItem[];
    teamMembers: { eventId: string; memberName: string; roleInEvent: string }[];
  }>({ attendance: [], teamMembers: [] });
  const entrySectionRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setActiveTab(initialEntryTab);
  }, [initialEntryTab]);

  const todayIso = getTodayIsoLocal();

  // 1. Feedback Form
  const [fbForm, setFbForm] = useState({
    eventId: '',
    customerName: '',
    product: SIDS_FARM_PRODUCTS[0].name,
    category: 'Taste',
    feedbackText: '',
    sentiment: 'Positive' as 'Positive' | 'Negative' | 'Neutral',
    severity: 'Low' as 'Low' | 'Medium' | 'High' | 'Critical',
    followUpRequired: false,
    contactConsent: false,
    customerContact: '',
  });
  const [classifyingFb, setClassifyingFb] = useState(false);

  // 2. Sales Form
  const [saleForm, setSaleForm] = useState({
    eventId: '',
    customerName: '',
    productName: SIDS_FARM_PRODUCTS[0].name,
    productCategory: SIDS_FARM_PRODUCTS[0].category,
    recordType: 'promotional_sale' as 'sampling' | 'promotional_sale' | 'confirmed_order',
    unitsSold: 10,
    unitPrice: SIDS_FARM_PRODUCTS[0].priceInr,
    purchasersCount: 8,
    salesDate: todayIso,
  });

  // 2b. Collecting Lead Form
  const [leadForm, setLeadForm] = useState({
    eventId: '',
    leadName: '',
    mobileNumber: '',
    leadType: 'Stall Walk-In Lead',
    interestedProducts: SIDS_FARM_PRODUCTS[0].name,
    notes: '',
  });

  // 3. App Install & Recharge Form
  const [rechargeForm, setRechargeForm] = useState({
    eventId: '',
    customerName: '',
    mobileNumber: '',
    appInstalled: true,
    recharged: true,
    rechargeAmount: 1000,
    planType: PLAN_TYPES[0],
    rechargeDate: todayIso,
    notes: '',
  });

  // 4. Farm Visit Coupon Form
  const [couponForm, setCouponForm] = useState({
    eventId: '',
    customerName: '',
    mobileNumber: '',
    couponsCount: 2,
    preferredVisitDate: todayIso,
    notes: '',
  });

  // 5. Photo Upload Form
  const [photoForm, setPhotoForm] = useState({
    eventId: '',
    category: 'Stall Photo',
    eventDay: 'Friday' as 'Friday' | 'Saturday' | 'Sunday',
  });
  const [photoFiles, setPhotoFiles] = useState<File[]>([]);

  // 6. New Launch Product Tasting & Review Form
  const [launchForm, setLaunchForm] = useState({
    eventId: '',
    selectedProductName: DEFAULT_LAUNCH_PRODUCTS[0].name,
    customProductName: '',
    productCategory: DEFAULT_LAUNCH_PRODUCTS[0].category,
    batchCode: '',
    samplesGiven: 1,
    tasteRating: 5,
    purchaseIntent: 'Will Buy' as LaunchPurchaseIntent,
    priceFeedback: 'Worth It' as LaunchPriceFeedback,
    expectedPriceInr: '',
    sentiment: 'Positive' as 'Positive' | 'Neutral' | 'Negative',
    customerName: '',
    mobileNumber: '',
    reviewText: '',
  });

  const assignedEvents = useMemo(() => {
    const allScheduled: BtlEvent[] = data?.scheduledEvents || data?.weekEvents || data?.recentEvents || [];
    return allScheduled.filter((ev) => isEventAssignedToUser(ev, currentUser));
  }, [data, currentUser]);

  const selectEventForEntry = (eventId: string) => {
    setFbForm((p) => ({ ...p, eventId }));
    setSaleForm((p) => ({ ...p, eventId }));
    setLeadForm((p) => ({ ...p, eventId }));
    setRechargeForm((p) => ({ ...p, eventId }));
    setCouponForm((p) => ({ ...p, eventId }));
    setPhotoForm((p) => ({ ...p, eventId }));
    setLaunchForm((p) => ({ ...p, eventId }));
    entrySectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const applyDashboardPayload = (dash: any) => {
    setData(dash);
    const currentWeekOnly: BtlEvent[] = dash.weekEvents || dash.recentEvents || [];
    const allScheduled: BtlEvent[] = dash.scheduledEvents || currentWeekOnly;
    const assigned = allScheduled.filter((ev) => isEventAssignedToUser(ev, currentUser));

    const mergedById = new Map<string, BtlEvent>();
    for (const ev of assigned) mergedById.set(ev.id, ev);
    for (const ev of currentWeekOnly) {
      if (!mergedById.has(ev.id)) mergedById.set(ev.id, ev);
    }
    const selectableEvents = Array.from(mergedById.values());
    setWeekEvents(selectableEvents);

    if (selectableEvents.length > 0) {
      const defaultId = assigned[0]?.id || selectableEvents[0].id;
      const validIds = new Set(selectableEvents.map((e) => e.id));
      setFbForm((p) => (p.eventId && validIds.has(p.eventId) ? p : { ...p, eventId: defaultId }));
      setSaleForm((p) => (p.eventId && validIds.has(p.eventId) ? p : { ...p, eventId: defaultId }));
      setLeadForm((p) => (p.eventId && validIds.has(p.eventId) ? p : { ...p, eventId: defaultId }));
      setRechargeForm((p) => (p.eventId && validIds.has(p.eventId) ? p : { ...p, eventId: defaultId }));
      setCouponForm((p) => (p.eventId && validIds.has(p.eventId) ? p : { ...p, eventId: defaultId }));
      setPhotoForm((p) => (p.eventId && validIds.has(p.eventId) ? p : { ...p, eventId: defaultId }));
      setLaunchForm((p) => (p.eventId && validIds.has(p.eventId) ? p : { ...p, eventId: defaultId }));
    }
    setLoading(false);
  };

  const loadWorkspace = async () => {
    setLoading(true);
    setError(null);
    try {
      const dash = await getDashboardData();
      applyDashboardPayload(dash);
    } catch (err: any) {
      setError(err.message || 'Unable to load workspace.');
      setLoading(false);
    }
  };

  useEffect(() => {
    setLoading(true);
    setError(null);
    const unsub = subscribeDashboardData(
      (dash) => {
        applyDashboardPayload(dash);
      },
      (err) => {
        setError(err.message || 'Unable to stream live workspace updates.');
        setLoading(false);
      }
    );
    return () => unsub();
  }, [currentUser.uid]);

  const coachingEventIdsKey = ((data?.leaderboardSource?.allEvents || []) as BtlEvent[])
    .map((e) => e.id)
    .join(',');

  useEffect(() => {
    if (!coachingEventIdsKey) {
      setParticipationSnapshot({ attendance: [], teamMembers: [] });
      return;
    }
    let cancelled = false;
    const ids = coachingEventIdsKey.split(',').filter(Boolean);
    listEventParticipationSnapshotFs(ids)
      .then((snap) => {
        if (!cancelled) setParticipationSnapshot(snap);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [coachingEventIdsKey]);

  const coachingReport = useMemo(() => {
    if (!data?.leaderboardSource) return null;
    return evaluateMemberPerformanceCoaching(
      data.leaderboardSource,
      participationSnapshot,
      currentUser,
      'week'
    );
  }, [data, participationSnapshot, currentUser]);

  const handleClassifyFb = async () => {
    if (!fbForm.feedbackText.trim()) return;
    setClassifyingFb(true);
    setError(null);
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
      setError(err.message || 'Auto-classification failed.');
    } finally {
      setClassifyingFb(false);
    }
  };

  const handleSubmitFeedback = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fbForm.eventId || !fbForm.feedbackText.trim()) return;
    setSubmitting(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const ev = weekEvents.find((x) => x.id === fbForm.eventId);
      await createFeedbackFs(currentUser, {
        ...fbForm,
        location: ev?.location || 'Hyderabad',
        feedbackDate: todayIso,
      });
      setFbForm((p) => ({
        ...p,
        customerName: '',
        feedbackText: '',
        customerContact: '',
        contactConsent: false,
        followUpRequired: false,
      }));
      setSuccessMsg('Customer feedback saved.');
      await loadWorkspace();
    } catch (err: any) {
      setError(err.message || 'Failed to save customer feedback.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitSale = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!saleForm.eventId) return;
    setSubmitting(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const ev = weekEvents.find((x) => x.id === saleForm.eventId);
      await createSaleFs(currentUser, {
        ...saleForm,
        retailerOrders: 0,
        salesLocation: ev?.location || 'Hyderabad',
      });
      setSaleForm((p) => ({ ...p, customerName: '' }));
      setSuccessMsg('Sales entry saved.');
      await loadWorkspace();
    } catch (err: any) {
      setError(err.message || 'Failed to save sales entry.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitLead = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!leadForm.eventId || !leadForm.leadName.trim() || !leadForm.mobileNumber.trim()) return;
    setSubmitting(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const ev = weekEvents.find((x) => x.id === leadForm.eventId);
      await createLeadFs(currentUser, {
        eventId: leadForm.eventId,
        leadName: leadForm.leadName.trim(),
        mobileNumber: leadForm.mobileNumber.trim(),
        contactInfo: leadForm.mobileNumber.trim(),
        contactConsent: true,
        leadType: leadForm.leadType,
        interestedProducts: leadForm.interestedProducts,
        notes: leadForm.notes.trim(),
        location: ev?.location || 'Hyderabad',
        leadDate: todayIso,
      });
      setLeadForm((p) => ({
        ...p,
        leadName: '',
        mobileNumber: '',
        notes: '',
      }));
      setSuccessMsg('Lead captured and added to event pipeline.');
      await loadWorkspace();
    } catch (err: any) {
      setError(err.message || 'Failed to save lead.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitRecharge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rechargeForm.eventId) return;
    setSubmitting(true);
    setError(null);
    setSuccessMsg(null);
    try {
      await createAppRechargeFs(currentUser, rechargeForm);
      setRechargeForm((p) => ({
        ...p,
        customerName: '',
        mobileNumber: '',
        rechargeAmount: 1000,
        notes: '',
      }));
      setSuccessMsg('App install & recharge logged.');
      await loadWorkspace();
    } catch (err: any) {
      setError(err.message || 'Failed to record app recharge.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!couponForm.eventId) return;
    setSubmitting(true);
    setError(null);
    setSuccessMsg(null);
    try {
      await createFarmVisitCouponFs(currentUser, {
        ...couponForm,
        issuedDate: todayIso,
      });
      setCouponForm((p) => ({
        ...p,
        customerName: '',
        mobileNumber: '',
        couponsCount: 2,
        notes: '',
      }));
      setSuccessMsg('Farm visit coupon saved.');
      await loadWorkspace();
    } catch (err: any) {
      setError(err.message || 'Failed to record farm visit coupon.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitLaunchTasting = async (e: React.FormEvent) => {
    e.preventDefault();
    const finalProductName =
      launchForm.selectedProductName === '__CUSTOM__'
        ? launchForm.customProductName.trim()
        : launchForm.selectedProductName.trim();
    if (!launchForm.eventId || !finalProductName || !launchForm.reviewText.trim()) return;
    setSubmitting(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const ev = weekEvents.find((x) => x.id === launchForm.eventId);
      await createLaunchProductReviewFs(currentUser, {
        eventId: launchForm.eventId,
        productName: finalProductName,
        productCategory: launchForm.productCategory || 'Upcoming Launch',
        batchCode: launchForm.batchCode.trim() || undefined,
        samplesGiven: Math.max(1, Number(launchForm.samplesGiven || 1)),
        tasteRating: launchForm.tasteRating,
        purchaseIntent: launchForm.purchaseIntent,
        priceFeedback: launchForm.priceFeedback,
        expectedPriceInr: launchForm.expectedPriceInr ? Number(launchForm.expectedPriceInr) : null,
        sentiment: launchForm.sentiment,
        customerName: launchForm.customerName.trim() || undefined,
        mobileNumber: launchForm.mobileNumber.trim() || undefined,
        reviewText: launchForm.reviewText.trim(),
        location: ev?.location || 'Hyderabad',
        reviewDate: todayIso,
      });
      setLaunchForm((p) => ({
        ...p,
        customProductName: '',
        samplesGiven: 1,
        tasteRating: 5,
        purchaseIntent: 'Will Buy',
        priceFeedback: 'Worth It',
        expectedPriceInr: '',
        sentiment: 'Positive',
        customerName: '',
        mobileNumber: '',
        reviewText: '',
      }));
      setSuccessMsg(`Saved taste sample & product review for ${finalProductName} — synced to Leadership Dashboard.`);
      await loadWorkspace();
    } catch (err: any) {
      setError(err.message || 'Failed to save new launch tasting review.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleUploadPhotos = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!photoForm.eventId || photoFiles.length === 0) return;
    const ev = weekEvents.find((x) => x.id === photoForm.eventId);
    if (!ev) {
      setError('Select an event to upload photos.');
      return;
    }
    setSubmitting(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const uploadRes = await uploadMediaFilesWithAutoDrive(photoFiles, {
        eventName: ev.name,
        eventCode: ev.eventCode || '',
        eventCategory: ev.category,
        venueName: ev.venueName || ev.location,
        category: photoForm.category,
        mediaSubfolder: 'photos',
        runAiAnalysis: true,
        syncToDrive: true,
      });

      const savedItems = await saveUploadedMediaFs(
        currentUser,
        ev,
        uploadRes.files.map((f: any) => ({ ...f, eventDay: photoForm.eventDay }))
      );

      const pendingImages = savedItems.filter((item) => item.mediaType === 'image' && !item.aiAnalysis?.summary);
      let retryErrors: string[] = [];
      if (pendingImages.length > 0) {
        const retryRes = await analyzePendingMediaBatchFs(pendingImages);
        retryErrors = retryRes.errors;
      }

      setPhotoFiles([]);
      await loadWorkspace();
      const driveNote =
        uploadRes.driveSyncedCount > 0
          ? ` Saved directly to Google Drive (${ev.name} / Photos).`
          : '';
      if (retryErrors.length > 0) {
        setError(`Uploaded ${savedItems.length} photo(s)${driveNote}, but ${retryErrors.length} could not be analyzed by AI: ${retryErrors[0]}`);
      } else {
        setSuccessMsg(`${savedItems.length} photo(s) uploaded and analyzed by AI for ${ev.name}.${driveNote}`);
      }
    } catch (err: any) {
      setError(err.message || 'Photo upload failed.');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading || !data) {
    return (
      <div className="space-y-4">
        <div className="h-28 bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl animate-pulse" />
        <div className="h-72 bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl animate-pulse" />
      </div>
    );
  }

  const allTrips = (data.allTravelTrips || data.travelTrips || []) as TravelTripItem[];
  const myNameLower = (currentUser.name || '').trim().toLowerCase();
  const matchesMe = (actorUid?: string | null, actorName?: string | null) =>
    (actorUid && actorUid === currentUser.uid) ||
    (myNameLower && String(actorName || '').trim().toLowerCase() === myNameLower);

  const lb = data.leaderboardSource || {};
  const myFeedbackCount = (lb.feedback || []).filter(
    (f: any) => f.inActiveWeek && matchesMe(f.actorUid, f.actorName)
  ).length;
  const mySalesInr = (lb.sales || [])
    .filter((s: any) => s.inActiveWeek && matchesMe(s.actorUid, s.actorName))
    .reduce((sum: number, s: any) => sum + Number(s.totalRevenue || 0), 0);
  const myCouponsCount = (lb.coupons || [])
    .filter((c: any) => c.inActiveWeek && matchesMe(c.actorUid, c.actorName))
    .reduce((sum: number, c: any) => sum + Number(c.couponsCount || 0), 0);
  const myLeadsCount = (lb.leads || []).filter(
    (l: any) => l.inActiveWeek && matchesMe(l.actorUid, l.actorName)
  ).length;
  const myRechargesCount = (lb.recharges || []).filter(
    (r: any) => r.inActiveWeek && matchesMe(r.actorUid, r.actorName)
  ).length;

  const myTrips = allTrips.filter((t) => matchesMe(t.userId, t.userName));
  const myCompletedTrips = myTrips.filter((t) => t.status === 'COMPLETED');
  const myTravelKm = myCompletedTrips.reduce((s, t) => s + Number(t.trackedDistanceKm || 0), 0);
  const myTravelInr = myCompletedTrips.reduce((s, t) => s + Number(t.allowanceAmountInr || 0), 0);

  const personalCards = [
    {
      label: 'My Assigned Events',
      value: assignedEvents.length,
      sub: `${weekEvents.length} active week event${weekEvents.length === 1 ? '' : 's'} available`,
    },
    {
      label: 'My Field Logs (This Week)',
      value: `${myFeedbackCount} fb · ${myLeadsCount} leads`,
      sub: `Sales INR ${mySalesInr.toLocaleString('en-IN')} · ${myCouponsCount} coupons`,
    },
    {
      label: 'My Travel Allowance (₹4/km)',
      value: `INR ${myTravelInr.toFixed(2)}`,
      sub: `${myTravelKm.toFixed(2)} km across ${myCompletedTrips.length} completed trip(s)`,
    },
  ];

  const launchCatalogProducts = useMemo(() => {
    const rawList = data?.launchCatalog?.products;
    const active = Array.isArray(rawList) ? rawList.filter((p: any) => p.isActive !== false) : [];
    return active.length > 0 ? active : DEFAULT_LAUNCH_PRODUCTS;
  }, [data?.launchCatalog]);

  const weekLaunchReviews = ((data?.weekLaunchReviewsList || []) as LaunchProductReviewItem[]);
  const myLaunchReviewsCount = weekLaunchReviews.filter((r) => matchesMe(r.recordedBy, r.recordedByName)).length;
  const myLaunchSamplesCount = weekLaunchReviews
    .filter((r) => matchesMe(r.recordedBy, r.recordedByName))
    .reduce((sum, r) => sum + Number(r.samplesGiven || 1), 0);

  const tabs = [
    { id: 'feedback', label: 'Customer Feedback', icon: MessageSquare },
    { id: 'launch-tasting', label: 'New Launch Tasting', icon: FlaskConical },
    { id: 'sales', label: 'Sales Entry', icon: IndianRupee },
    { id: 'lead', label: 'Collecting Lead', icon: UserPlus },
    { id: 'recharge', label: 'App Install & Recharge', icon: Smartphone },
    { id: 'coupon', label: 'Farm Visit Coupons', icon: Ticket },
    { id: 'photos', label: 'Upload Photos', icon: Camera },
  ] as const;

  const inputCls =
    'w-full min-h-[42px] px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] placeholder:text-[#617869] dark:placeholder:text-[#7C9887] focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]';

  return (
    <div className="space-y-6">
      {/* Canopy Field Workspace Hero */}
      <div className="relative overflow-hidden rounded-2xl border border-[#194A32] bg-[#0B2B1A] text-white">
        <img
          src={canopyBannerImg}
          alt="Sid's Farm Meadow"
          className="absolute inset-0 w-full h-full object-cover opacity-35"
        />
        <div
          className="absolute inset-0"
          style={{
            background:
              'linear-gradient(105deg, rgba(8,29,18,0.94) 0%, rgba(11,43,26,0.82) 55%, rgba(13,110,71,0.58) 100%)',
          }}
        />
        <div className="relative p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="text-[11px] font-mono uppercase tracking-[0.14em] text-[#FACC15]">
              Field Workspace · {currentUser.name}
            </div>
            <h2 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-white">
              Current Week ({data.activeWeek.weekKey}): {data.activeWeek.label}
            </h2>
          </div>
          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('leadership-board', 'rankings')}
              className="flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[42px] bg-white/15 hover:bg-white/25 border border-white/25 rounded-xl text-xs font-semibold text-white backdrop-blur-sm cursor-pointer whitespace-nowrap transition-colors"
            >
              <Trophy className="w-3.5 h-3.5 text-[#FACC15]" />
              Leader Board
            </button>
            <button
              type="button"
              onClick={() => onNavigate('leadership-board', 'instructions')}
              className="flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[42px] bg-white/15 hover:bg-white/25 border border-white/25 rounded-xl text-xs font-semibold text-white backdrop-blur-sm cursor-pointer whitespace-nowrap transition-colors"
            >
              <Target className="w-3.5 h-3.5 text-[#FACC15]" />
              Instructions
            </button>
            <button
              type="button"
              onClick={() => onNavigate('recce')}
              className="flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[42px] bg-white/15 hover:bg-white/25 border border-white/25 rounded-xl text-xs font-semibold text-white backdrop-blur-sm cursor-pointer whitespace-nowrap transition-colors"
            >
              <Compass className="w-3.5 h-3.5 text-[#FACC15]" />
              BTL Recce
            </button>
            <button
              type="button"
              onClick={loadWorkspace}
              className="flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[42px] bg-white/10 hover:bg-white/15 border border-white/20 rounded-xl text-xs font-medium text-white backdrop-blur-sm cursor-pointer whitespace-nowrap transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Refresh
            </button>
            <button
              type="button"
              onClick={() => onNavigate('archive')}
              className="col-span-2 sm:col-span-1 flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[42px] bg-[#FACC15] hover:bg-[#EAB308] text-[#0C1C12] rounded-xl text-xs font-semibold cursor-pointer whitespace-nowrap truncate transition-colors"
            >
              <Archive className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Past Weeks ({data.pastWeeksCount || 0})</span>
            </button>
          </div>
        </div>
      </div>

      {/* 3 Simple Personal Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {personalCards.map((c) => (
          <div
            key={c.label}
            className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-4 sm:p-5 flex flex-col justify-between transition-colors"
          >
            <span className="text-[11px] font-medium text-[#425B4B] dark:text-[#A6C0B0]">{c.label}</span>
            <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-[#0C1C12] dark:text-[#ECFDF4]">
              {c.value}
            </div>
            <span className="mt-1 text-[11px] text-[#617869] dark:text-[#7C9887]">{c.sub}</span>
          </div>
        ))}
      </div>

      {/* Leadership Assigned Targets & Personal Attainment Card */}
      {(() => {
        const targetProgress = computeMemberTargetProgress(
          {
            eventsParticipated: assignedEvents.length || 1,
            leadsCount: myLeadsCount,
            rechargesCount: myRechargesCount,
            couponsCount: myCouponsCount,
            salesRevenueInr: mySalesInr,
            feedbackCount: myFeedbackCount,
          },
          data.teamTargets,
          undefined,
          currentUser.memberTier || currentUser.roleName || 'Intern'
        );
        return (
          <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#D7E2D8] dark:border-[#1F3528]">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-[#F0F7F2] dark:bg-[#13291E] border border-[#BBF7D0] dark:border-[#1F3D2C] flex items-center justify-center text-[#0D6E47] dark:text-[#34D399]">
                  <Target className="w-4 h-4" />
                </div>
                <div>
                  <div className="text-xs font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
                    Assigned Team Targets ({targetProgress.cadence})
                  </div>
                  <div className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">
                    {targetProgress.metCount} of {targetProgress.activeKpiCount} targets met · Overall Attainment: {targetProgress.overallPct}%
                  </div>
                </div>
              </div>
              <div className="w-full sm:w-48 bg-[#F3F6F3] dark:bg-[#122219] rounded-full h-3.5 overflow-hidden p-0.5 border border-[#D7E2D8] dark:border-[#1F3528]">
                <div
                  className="bg-[#0D6E47] dark:bg-[#10B981] h-full rounded-full transition-all duration-500"
                  style={{ width: `${targetProgress.overallBarPct}%` }}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
              {targetProgress.kpis.map((kpi) => (
                <div
                  key={kpi.key}
                  className="p-3.5 rounded-xl bg-[#FAFDFB] dark:bg-[#122219] border border-[#D7E2D8] dark:border-[#1F3528] space-y-2"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-medium text-[#425B4B] dark:text-[#A6C0B0]">
                      {kpi.label}
                    </span>
                    <span
                      className={`text-[10px] font-bold font-mono px-1.5 py-0.5 rounded ${
                        kpi.pct >= 100
                          ? 'bg-[#E6F4EA] dark:bg-[#10261A] text-[#0D6E47] dark:text-[#34D399]'
                          : kpi.pct >= 60
                          ? 'bg-[#FEF3C7] dark:bg-[#231C0F] text-[#B45309] dark:text-[#FBBF24]'
                          : 'bg-[#FEF2F2] dark:bg-[#241215] text-[#DC2626] dark:text-[#FCA5A5]'
                      }`}
                    >
                      {kpi.pct}%
                    </span>
                  </div>
                  <div className="flex items-baseline justify-between font-mono">
                    <span className="text-base font-bold text-[#0C1C12] dark:text-[#ECFDF4] tabular-nums">
                      {kpi.unit === 'inr' ? `₹${kpi.achieved.toLocaleString('en-IN')}` : kpi.achieved}
                    </span>
                    <span className="text-[11px] text-[#617869] dark:text-[#7C9887] tabular-nums">
                      / {kpi.unit === 'inr' ? `₹${kpi.target.toLocaleString('en-IN')}` : kpi.target}
                    </span>
                  </div>
                  <div className="w-full bg-[#E2EAE3] dark:bg-[#1F3528] rounded-full h-1.5 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        kpi.pct >= 100 ? 'bg-[#0D6E47] dark:bg-[#10B981]' : 'bg-[#D97706]'
                      }`}
                      style={{ width: `${kpi.barPct}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        );
      })()}

      {/* Live Performance Coaching & Instructions Card */}
      {coachingReport && (
        <div
          className={`rounded-2xl border p-4 sm:p-5 space-y-3.5 ${
            coachingReport.band === 'CRITICAL_BOOST'
              ? 'border-[#FECACA] bg-[#FEF2F2] dark:bg-[#241215] dark:border-[#7F1D1D]'
              : coachingReport.band === 'NEEDS_IMPROVEMENT'
                ? 'border-[#FDE68A] bg-[#FFFBEB] dark:bg-[#231C0F] dark:border-[#78350F]'
                : coachingReport.band === 'TOP_PERFORMER'
                  ? 'border-[#BBF7D0] bg-[#F0FDF4] dark:bg-[#10261A] dark:border-[#1F3D2C]'
                  : 'border-[#D7E2D8] bg-white dark:bg-[#0F1C15] dark:border-[#1F3528]'
          }`}
        >
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`px-2 py-0.5 rounded-md text-[10px] font-semibold uppercase tracking-wide ${
                    coachingReport.band === 'CRITICAL_BOOST'
                      ? 'bg-[#B91C1C] text-white'
                      : coachingReport.band === 'NEEDS_IMPROVEMENT'
                        ? 'bg-[#B45309] text-white'
                        : coachingReport.band === 'TOP_PERFORMER'
                          ? 'bg-[#166534] text-white'
                          : 'bg-[#0F766E] text-white'
                  }`}
                >
                  {coachingReport.bandLabel}
                </span>
                <span className="text-xs font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
                  My Leader Board Standing: #{coachingReport.member.rank} of{' '}
                  {coachingReport.member.totalMembers}
                </span>
                <span className="text-[11px] font-mono text-[#425B4B] dark:text-[#A6C0B0]">
                  · Feedback {coachingReport.member.feedbackCount}/
                  {coachingReport.benchmarks.feedbackTarget} · Sales INR{' '}
                  {coachingReport.member.salesRevenue.toLocaleString('en-IN')}
                </span>
              </div>
              <p className="text-xs text-[#2B3D30] dark:text-[#D1E7D8]">
                {coachingReport.headline}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => onNavigate('leadership-board', 'instructions')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0D6E47] hover:bg-[#095436] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                <Target className="w-3.5 h-3.5" />
                Full Coaching Instructions
              </button>
              <button
                type="button"
                onClick={() => onNavigate('leadership-board', 'rankings')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#D7E2D8] dark:border-[#223A2C] bg-white dark:bg-[#122219] text-xs font-semibold text-[#0C1C12] dark:text-[#ECFDF4] hover:bg-[#F3F6F3] cursor-pointer whitespace-nowrap"
              >
                <Trophy className="w-3.5 h-3.5 text-[#D97706]" />
                Leader Board
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {coachingReport.instructions.slice(0, 2).map((item) => (
              <div
                key={item.id}
                className="bg-white/90 dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl p-3.5 flex flex-col justify-between gap-2.5"
              >
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-[#425B4B] dark:text-[#A6C0B0]">
                      {item.area} · {item.metricSummary}
                    </span>
                    {item.priority === 'URGENT' ? (
                      <AlertTriangle className="w-3.5 h-3.5 text-[#DC2626] shrink-0" />
                    ) : item.priority === 'IMPROVE' ? (
                      <TrendingUp className="w-3.5 h-3.5 text-[#D97706] shrink-0" />
                    ) : (
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#166534] shrink-0" />
                    )}
                  </div>
                  <div className="text-xs font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
                    {item.title}
                  </div>
                  <p className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0] leading-relaxed">
                    {item.instruction}
                  </p>
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      if (
                        item.targetPage === 'intern-dashboard' &&
                        item.targetSection &&
                        ['feedback', 'launch-tasting', 'sales', 'lead', 'recharge', 'coupon', 'photos'].includes(item.targetSection)
                      ) {
                        setActiveTab(item.targetSection as 'feedback' | 'launch-tasting' | 'sales' | 'lead' | 'recharge' | 'coupon' | 'photos');
                        entrySectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                      } else {
                        onNavigate(item.targetPage, item.targetSection);
                      }
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#F0F7F2] dark:bg-[#13291E] border border-[#BBF7D0] dark:border-[#1F3D2C] text-[11px] font-semibold text-[#0D6E47] dark:text-[#34D399] hover:bg-[#DCFCE7] cursor-pointer"
                  >
                    <span>{item.actionLabel}</span>
                    <ArrowUpRight className="w-3 h-3" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Start to Event GPS + Google Maps Travel Tracker */}
      <TravelEventLauncherPanel
        currentUser={currentUser}
        events={assignedEvents.length > 0 ? assignedEvents : weekEvents}
        trips={allTrips}
        onNavigate={onNavigate}
      />

      {/* BTL Recce Quick Action Card */}
      <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start sm:items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-[#F0F7F2] dark:bg-[#13291E] border border-[#BBF7D0] dark:border-[#1F3D2C] flex items-center justify-center text-[#0D6E47] dark:text-[#34D399] shrink-0">
            <Compass className="w-4 h-4" />
          </div>
          <div>
            <div className="text-xs font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
              BTL Recce Field Data Collection
            </div>
            <p className="text-[11px] text-[#617869] dark:text-[#7C9887] mt-0.5">
              Collect Community, Gym, or Retail Store data with GPS coordinates and view only the sites you personally collected.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('recce', 'add')}
            className="px-3.5 py-2 rounded-xl bg-[#0D6E47] hover:bg-[#0B5A3A] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            Add New Recce
          </button>
          <button
            type="button"
            onClick={() => onNavigate('recce', 'records')}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#D7E2D8] dark:border-[#223A2C] text-xs font-medium text-[#0C1C12] dark:text-[#ECFDF4] hover:bg-[#F3F6F3] dark:hover:bg-[#122219] cursor-pointer whitespace-nowrap"
          >
            My Collected Data
          </button>
          <button
            type="button"
            onClick={() => onNavigate('recce', 'map')}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#D7E2D8] dark:border-[#223A2C] text-xs font-medium text-[#0C1C12] dark:text-[#ECFDF4] hover:bg-[#F3F6F3] dark:hover:bg-[#122219] cursor-pointer whitespace-nowrap"
          >
            <MapPin className="w-3.5 h-3.5 text-[#0D6E47] dark:text-[#34D399]" />
            My Recce Map
          </button>
        </div>
      </div>

      {successMsg && (
        <div className="p-3.5 bg-[#F0F7F2] dark:bg-[#13291E] border border-[#BBF7D0] dark:border-[#1F3D2C] rounded-xl text-xs text-[#0D6E47] dark:text-[#34D399] flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}
      {error && (
        <div className="p-3.5 bg-[#FEF2F2] dark:bg-[#2A1215] border border-[#FECACA] dark:border-[#7F1D1D] rounded-xl text-xs text-[#991B1B] dark:text-[#FCA5A5]">
          {error}
        </div>
      )}

      {/* Quick Field Data Entry */}
      <div
        ref={entrySectionRef}
        className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-4 sm:p-6 space-y-5 text-xs"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#D7E2D8] dark:border-[#1F3528] pb-4">
          <h3 className="font-display text-base font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
            Quick Field Entry
          </h3>
          <div className="flex items-center gap-1 p-1 bg-[#F3F6F3] dark:bg-[#122219] border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl overflow-x-auto max-w-full">
            {tabs.map((t) => {
              const Icon = t.icon;
              const active = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTab(t.id)}
                  className={`flex items-center gap-1.5 px-3 py-2 sm:py-1.5 min-h-[40px] sm:min-h-0 rounded-lg font-medium cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                    active
                      ? 'bg-[#0D6E47] dark:bg-[#10B981] text-white dark:text-[#04120B] font-semibold'
                      : 'text-[#425B4B] dark:text-[#A6C0B0] hover:text-[#0C1C12] dark:hover:text-[#ECFDF4]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {weekEvents.length === 0 ? (
          <div className="p-6 bg-[#F8FAF8] dark:bg-[#122219] border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl text-center">
            <span className="font-medium text-[#0C1C12] dark:text-[#ECFDF4]">
              No active events scheduled for this week yet
            </span>
          </div>
        ) : (
          <>
            {/* 1. Customer Feedback */}
            {activeTab === 'feedback' && (
              <form onSubmit={handleSubmitFeedback} className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Event *</label>
                    <select
                      required
                      value={fbForm.eventId}
                      onChange={(e) => setFbForm({ ...fbForm, eventId: e.target.value })}
                      className={inputCls}
                    >
                      {weekEvents.map((ev) => (
                        <option key={ev.id} value={ev.id}>
                          {isEventAssignedToUser(ev, currentUser) ? '[Assigned] ' : ''}
                          {formatEventLabel(ev)} — {ev.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Product *</label>
                    <select
                      value={fbForm.product}
                      onChange={(e) => setFbForm({ ...fbForm, product: e.target.value })}
                      className={inputCls}
                    >
                      {SIDS_FARM_PRODUCTS.map((p) => (
                        <option key={p.name} value={p.name}>{p.name}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Customer Name (optional)</label>
                    <input
                      value={fbForm.customerName}
                      onChange={(e) => setFbForm({ ...fbForm, customerName: e.target.value })}
                      placeholder="e.g., Ananya Sharma"
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Customer Mobile Number (optional)</label>
                    <input
                      type="tel"
                      value={fbForm.customerContact}
                      onChange={(e) => {
                        const val = e.target.value;
                        setFbForm({
                          ...fbForm,
                          customerContact: val,
                          contactConsent: val.trim().length > 0 ? true : fbForm.contactConsent,
                        });
                      }}
                      placeholder="e.g., 9876543210"
                      className={inputCls}
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="font-medium text-[#0C1C12] dark:text-[#ECFDF4]">Customer Feedback *</label>
                    <button
                      type="button"
                      onClick={handleClassifyFb}
                      disabled={classifyingFb || !fbForm.feedbackText.trim()}
                      className="flex items-center gap-1 px-2.5 py-1 border border-[#0D6E47] dark:border-[#34D399] text-[#0D6E47] dark:text-[#34D399] rounded-lg font-medium hover:bg-[#F0F7F2] dark:hover:bg-[#13291E] disabled:opacity-50 cursor-pointer"
                    >
                      <Sparkles className="w-3 h-3" />
                      {classifyingFb ? 'Classifying...' : 'AI Auto-Classify'}
                    </button>
                  </div>
                  <textarea
                    required
                    rows={3}
                    value={fbForm.feedbackText}
                    onChange={(e) => setFbForm({ ...fbForm, feedbackText: e.target.value })}
                    placeholder="What did the customer say about taste, pricing, packaging, or delivery?"
                    className="w-full px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] placeholder:text-[#617869] dark:placeholder:text-[#7C9887] focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Category</label>
                    <select
                      value={fbForm.category}
                      onChange={(e) => setFbForm({ ...fbForm, category: e.target.value })}
                      className={inputCls}
                    >
                      {FEEDBACK_CATEGORIES.map((c) => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Sentiment</label>
                    <select
                      value={fbForm.sentiment}
                      onChange={(e) => setFbForm({ ...fbForm, sentiment: e.target.value as any })}
                      className={inputCls}
                    >
                      <option value="Positive">Positive</option>
                      <option value="Neutral">Neutral</option>
                      <option value="Negative">Negative</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Severity</label>
                    <select
                      value={fbForm.severity}
                      onChange={(e) => setFbForm({ ...fbForm, severity: e.target.value as any })}
                      className={inputCls}
                    >
                      <option value="Low">Low</option>
                      <option value="Medium">Medium</option>
                      <option value="High">High</option>
                      <option value="Critical">Critical</option>
                    </select>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                  <div className="flex flex-wrap items-center gap-4 text-[#0C1C12] dark:text-[#ECFDF4]">
                    <label className="flex items-center gap-1.5 cursor-pointer min-h-[36px] sm:min-h-0">
                      <input
                        type="checkbox"
                        checked={fbForm.followUpRequired}
                        onChange={(e) => setFbForm({ ...fbForm, followUpRequired: e.target.checked })}
                        className="accent-[#0D6E47] w-4 h-4 sm:w-auto sm:h-auto"
                      />
                      Follow-up required
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer min-h-[36px] sm:min-h-0">
                      <input
                        type="checkbox"
                        checked={fbForm.contactConsent}
                        onChange={(e) => setFbForm({ ...fbForm, contactConsent: e.target.checked })}
                        className="accent-[#0D6E47] w-4 h-4 sm:w-auto sm:h-auto"
                      />
                      Customer contact consent
                    </label>
                  </div>
                  <button
                    type="submit"
                    disabled={submitting || !fbForm.feedbackText.trim()}
                    className="w-full sm:w-auto px-5 py-2.5 sm:py-2 min-h-[44px] sm:min-h-0 bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:hover:bg-[#059669] text-white dark:text-[#04120B] rounded-xl font-semibold disabled:opacity-50 cursor-pointer whitespace-nowrap transition-colors"
                  >
                    {submitting ? 'Saving...' : 'Save Feedback'}
                  </button>
                </div>
              </form>
            )}

            {/* 2. Sales Entry */}
            {activeTab === 'sales' && (
              <form onSubmit={handleSubmitSale} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div>
                    <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Event *</label>
                    <select
                      required
                      value={saleForm.eventId}
                      onChange={(e) => setSaleForm({ ...saleForm, eventId: e.target.value })}
                      className={inputCls}
                    >
                      {weekEvents.map((ev) => (
                        <option key={ev.id} value={ev.id}>
                          {isEventAssignedToUser(ev, currentUser) ? '[Assigned] ' : ''}
                          {formatEventLabel(ev)} — {ev.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Customer Name (optional)</label>
                    <input
                      value={saleForm.customerName}
                      onChange={(e) => setSaleForm({ ...saleForm, customerName: e.target.value })}
                      placeholder="e.g., Ananya Sharma"
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Product Sold *</label>
                    <select
                      value={saleForm.productName}
                      onChange={(e) => {
                        const meta = SIDS_FARM_PRODUCTS.find((p) => p.name === e.target.value);
                        setSaleForm({
                          ...saleForm,
                          productName: e.target.value,
                          productCategory: meta?.category || 'Milk',
                          unitPrice: meta?.priceInr ?? saleForm.unitPrice,
                        });
                      }}
                      className={inputCls}
                    >
                      {SIDS_FARM_PRODUCTS.map((p) => (
                        <option key={p.name} value={p.name}>{p.name}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Sale Type</label>
                    <select
                      value={saleForm.recordType}
                      onChange={(e) => setSaleForm({ ...saleForm, recordType: e.target.value as any })}
                      className={inputCls}
                    >
                      <option value="promotional_sale">Promotional Sale</option>
                      <option value="confirmed_order">Confirmed Order</option>
                      <option value="sampling">Free Sampling (Zero Revenue)</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Units Sold</label>
                    <input
                      type="number"
                      min={0}
                      value={saleForm.unitsSold}
                      onChange={(e) => setSaleForm({ ...saleForm, unitsSold: Number(e.target.value) })}
                      className={`${inputCls} font-mono`}
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Unit Price (INR)</label>
                    <input
                      type="number"
                      min={0}
                      value={saleForm.unitPrice}
                      onChange={(e) => setSaleForm({ ...saleForm, unitPrice: Number(e.target.value) })}
                      className={`${inputCls} font-mono`}
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Purchasers</label>
                    <input
                      type="number"
                      min={0}
                      value={saleForm.purchasersCount}
                      onChange={(e) => setSaleForm({ ...saleForm, purchasersCount: Number(e.target.value) })}
                      className={`${inputCls} font-mono`}
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Sale Date</label>
                    <input
                      type="date"
                      value={saleForm.salesDate}
                      onChange={(e) => setSaleForm({ ...saleForm, salesDate: e.target.value })}
                      className={`${inputCls} font-mono`}
                    />
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                  <span className="text-[#425B4B] dark:text-[#A6C0B0]">
                    Total Amount:{' '}
                    <strong className="font-mono text-[#0C1C12] dark:text-[#ECFDF4]">
                      INR{' '}
                      {(saleForm.recordType === 'sampling'
                        ? 0
                        : saleForm.unitsSold * saleForm.unitPrice
                      ).toLocaleString('en-IN')}
                    </strong>
                  </span>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full sm:w-auto px-5 py-2.5 sm:py-2 min-h-[44px] sm:min-h-0 bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:hover:bg-[#059669] text-white dark:text-[#04120B] rounded-xl font-semibold disabled:opacity-50 cursor-pointer whitespace-nowrap transition-colors"
                  >
                    {submitting ? 'Saving...' : 'Save Sales Entry'}
                  </button>
                </div>
              </form>
            )}

            {/* 2b. Collecting Lead */}
            {activeTab === 'lead' && (
              <form onSubmit={handleSubmitLead} className="space-y-4">
                <div className="p-3 rounded-xl bg-[#FAFDFB] dark:bg-[#122219] border border-[#D7E2D8] dark:border-[#1F3528] text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">
                  Customer visited the stall without a purchase or full review? Capture their name and phone number here so the team can follow up.
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Event *</label>
                    <select
                      required
                      value={leadForm.eventId}
                      onChange={(e) => setLeadForm({ ...leadForm, eventId: e.target.value })}
                      className={inputCls}
                    >
                      {weekEvents.map((ev) => (
                        <option key={ev.id} value={ev.id}>
                          {isEventAssignedToUser(ev, currentUser) ? '[Assigned] ' : ''}
                          {formatEventLabel(ev)} — {ev.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Customer Name *</label>
                    <input
                      required
                      value={leadForm.leadName}
                      onChange={(e) => setLeadForm({ ...leadForm, leadName: e.target.value })}
                      placeholder="e.g., Ramesh Kumar"
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Mobile Number *</label>
                    <input
                      required
                      type="tel"
                      value={leadForm.mobileNumber}
                      onChange={(e) => setLeadForm({ ...leadForm, mobileNumber: e.target.value })}
                      placeholder="10-digit mobile number"
                      className={`${inputCls} font-mono`}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Lead Type</label>
                    <select
                      value={leadForm.leadType}
                      onChange={(e) => setLeadForm({ ...leadForm, leadType: e.target.value })}
                      className={inputCls}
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
                      className={inputCls}
                    >
                      {SIDS_FARM_PRODUCTS.map((p) => (
                        <option key={p.name} value={p.name}>{p.name}</option>
                      ))}
                      <option value="Multiple / General Inquiry">Multiple / General Inquiry</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Conversation Notes (optional)</label>
                    <input
                      value={leadForm.notes}
                      onChange={(e) => setLeadForm({ ...leadForm, notes: e.target.value })}
                      placeholder="e.g., Wants morning A2 milk trial callback"
                      className={inputCls}
                    />
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                  <span className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">
                    Phone numbers are masked in shared summaries and accessible to team executives.
                  </span>
                  <button
                    type="submit"
                    disabled={submitting || !leadForm.leadName.trim() || !leadForm.mobileNumber.trim()}
                    className="w-full sm:w-auto px-5 py-2.5 sm:py-2 min-h-[44px] sm:min-h-0 bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:hover:bg-[#059669] text-white dark:text-[#04120B] rounded-xl font-semibold disabled:opacity-50 cursor-pointer whitespace-nowrap transition-colors"
                  >
                    {submitting ? 'Saving...' : 'Save Collected Lead'}
                  </button>
                </div>
              </form>
            )}

            {/* 3. App Install & Recharge */}
            {activeTab === 'recharge' && (
              <form onSubmit={handleSubmitRecharge} className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                  <div>
                    <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Event *</label>
                    <select
                      required
                      value={rechargeForm.eventId}
                      onChange={(e) => setRechargeForm({ ...rechargeForm, eventId: e.target.value })}
                      className={inputCls}
                    >
                      {weekEvents.map((ev) => (
                        <option key={ev.id} value={ev.id}>
                          {isEventAssignedToUser(ev, currentUser) ? '[Assigned] ' : ''}
                          {formatEventLabel(ev)} — {ev.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Customer Name (optional)</label>
                    <input
                      value={rechargeForm.customerName}
                      onChange={(e) => setRechargeForm({ ...rechargeForm, customerName: e.target.value })}
                      placeholder="e.g., Nandini Rao"
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Customer Mobile (optional)</label>
                    <input
                      type="tel"
                      value={rechargeForm.mobileNumber}
                      onChange={(e) => setRechargeForm({ ...rechargeForm, mobileNumber: e.target.value })}
                      placeholder="10-digit mobile"
                      className={`${inputCls} font-mono`}
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Plan Type</label>
                    <select
                      value={rechargeForm.planType}
                      onChange={(e) => setRechargeForm({ ...rechargeForm, planType: e.target.value })}
                      className={inputCls}
                    >
                      {PLAN_TYPES.map((pt) => (
                        <option key={pt} value={pt}>{pt}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                  <div>
                    <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Recharge Amount (INR)</label>
                    <input
                      type="number"
                      min={0}
                      value={rechargeForm.rechargeAmount}
                      onChange={(e) => setRechargeForm({ ...rechargeForm, rechargeAmount: Number(e.target.value) })}
                      className={`${inputCls} font-mono`}
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Date</label>
                    <input
                      type="date"
                      value={rechargeForm.rechargeDate}
                      onChange={(e) => setRechargeForm({ ...rechargeForm, rechargeDate: e.target.value })}
                      className={`${inputCls} font-mono`}
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-4 py-2 text-[#0C1C12] dark:text-[#ECFDF4]">
                    <label className="flex items-center gap-1.5 cursor-pointer font-medium">
                      <input
                        type="checkbox"
                        checked={rechargeForm.appInstalled}
                        onChange={(e) => setRechargeForm({ ...rechargeForm, appInstalled: e.target.checked })}
                        className="accent-[#0D6E47]"
                      />
                      App Installed
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer font-medium">
                      <input
                        type="checkbox"
                        checked={rechargeForm.recharged}
                        onChange={(e) => setRechargeForm({ ...rechargeForm, recharged: e.target.checked })}
                        className="accent-[#0D6E47]"
                      />
                      Wallet Recharged
                    </label>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                  <input
                    value={rechargeForm.notes}
                    onChange={(e) => setRechargeForm({ ...rechargeForm, notes: e.target.value })}
                    placeholder="Notes (e.g., milk plan chosen, delivery slot requested)..."
                    className={`flex-1 ${inputCls}`}
                  />
                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full sm:w-auto px-5 py-2.5 sm:py-2 min-h-[44px] sm:min-h-0 bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:hover:bg-[#059669] text-white dark:text-[#04120B] rounded-xl font-semibold disabled:opacity-50 cursor-pointer whitespace-nowrap transition-colors"
                  >
                    {submitting ? 'Saving...' : 'Save App & Recharge'}
                  </button>
                </div>
              </form>
            )}

            {/* 4. Farm Visit Coupons */}
            {activeTab === 'coupon' && (
              <form onSubmit={handleSubmitCoupon} className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                  <div className="md:col-span-2">
                    <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Event *</label>
                    <select
                      required
                      value={couponForm.eventId}
                      onChange={(e) => setCouponForm({ ...couponForm, eventId: e.target.value })}
                      className={inputCls}
                    >
                      {weekEvents.map((ev) => (
                        <option key={ev.id} value={ev.id}>
                          {isEventAssignedToUser(ev, currentUser) ? '[Assigned] ' : ''}
                          {formatEventLabel(ev)} — {ev.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Customer Mobile *</label>
                    <input
                      required
                      type="tel"
                      value={couponForm.mobileNumber}
                      onChange={(e) => setCouponForm({ ...couponForm, mobileNumber: e.target.value })}
                      placeholder="10-digit mobile number"
                      className={`${inputCls} font-mono`}
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Coupons Given *</label>
                    <input
                      type="number"
                      min={1}
                      required
                      value={couponForm.couponsCount}
                      onChange={(e) => setCouponForm({ ...couponForm, couponsCount: Math.max(1, Number(e.target.value)) })}
                      className={`${inputCls} font-mono`}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Preferred Visit Date *</label>
                    <input
                      type="date"
                      required
                      value={couponForm.preferredVisitDate}
                      onChange={(e) => setCouponForm({ ...couponForm, preferredVisitDate: e.target.value })}
                      className={`${inputCls} font-mono`}
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Customer Name (optional)</label>
                    <input
                      value={couponForm.customerName}
                      onChange={(e) => setCouponForm({ ...couponForm, customerName: e.target.value })}
                      placeholder="e.g., Suresh Menon"
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Notes</label>
                    <input
                      value={couponForm.notes}
                      onChange={(e) => setCouponForm({ ...couponForm, notes: e.target.value })}
                      placeholder="Family count, preferred slot..."
                      className={inputCls}
                    />
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                  <span className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">
                    Customer mobile numbers are masked in shared views for privacy.
                  </span>
                  <button
                    type="submit"
                    disabled={submitting || !couponForm.mobileNumber.trim()}
                    className="w-full sm:w-auto px-5 py-2.5 sm:py-2 min-h-[44px] sm:min-h-0 bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:hover:bg-[#059669] text-white dark:text-[#04120B] rounded-xl font-semibold disabled:opacity-50 cursor-pointer whitespace-nowrap transition-colors"
                  >
                    {submitting ? 'Saving...' : 'Save Farm Visit Coupon'}
                  </button>
                </div>
              </form>
            )}

            {/* 5. Upload Photos */}
            {activeTab === 'photos' && (
              <form onSubmit={handleUploadPhotos} className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Event *</label>
                    <select
                      required
                      value={photoForm.eventId}
                      onChange={(e) => setPhotoForm({ ...photoForm, eventId: e.target.value })}
                      className={inputCls}
                    >
                      {weekEvents.map((ev) => (
                        <option key={ev.id} value={ev.id}>
                          {isEventAssignedToUser(ev, currentUser) ? '[Assigned] ' : ''}
                          {formatEventLabel(ev)} — {ev.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Photo Category</label>
                    <select
                      value={photoForm.category}
                      onChange={(e) => setPhotoForm({ ...photoForm, category: e.target.value })}
                      className={inputCls}
                    >
                      {PHOTO_CATEGORIES.map((c) => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Event Day</label>
                    <select
                      value={photoForm.eventDay}
                      onChange={(e) => setPhotoForm({ ...photoForm, eventDay: e.target.value as any })}
                      className={inputCls}
                    >
                      <option value="Friday">Friday</option>
                      <option value="Saturday">Saturday</option>
                      <option value="Sunday">Sunday</option>
                    </select>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <input
                    type="file"
                    multiple
                    accept="image/*"
                    capture="environment"
                    onChange={(e) => setPhotoFiles(Array.from(e.target.files || []))}
                    className="w-full sm:flex-1 text-xs text-[#425B4B] dark:text-[#A6C0B0] file:mr-3 file:py-2 file:px-3.5 file:rounded-xl file:border file:border-[#D7E2D8] dark:file:border-[#223A2C] file:bg-[#F8FAF8] dark:file:bg-[#15261D] file:text-[#0C1C12] dark:file:text-[#ECFDF4] file:font-medium"
                  />
                  <button
                    type="submit"
                    disabled={submitting || photoFiles.length === 0}
                    className="w-full sm:w-auto flex items-center justify-center gap-1.5 px-5 py-2.5 sm:py-2 min-h-[44px] sm:min-h-0 bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:hover:bg-[#059669] text-white dark:text-[#04120B] rounded-xl font-semibold disabled:opacity-50 cursor-pointer whitespace-nowrap transition-colors"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    {submitting ? 'Uploading...' : `Upload ${photoFiles.length || ''} Photo(s)`}
                  </button>
                </div>
              </form>
            )}

            {/* 6. New Launch Product Tasting & Reviews */}
            {activeTab === 'launch-tasting' && (
              <div className="space-y-5">
                <form onSubmit={handleSubmitLaunchTasting} className="space-y-4">
                  <div className="p-3 rounded-xl bg-[#F0FDF4] dark:bg-[#10261A] border border-[#BBF7D0] dark:border-[#1F3D2C] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#166534] dark:text-[#34D399]">
                    <span>
                      Distribute taste samples for upcoming Sid&apos;s Farm launches and capture honest customer taste, pricing &amp; purchase-intent reviews.
                    </span>
                    <span className="font-mono font-semibold">
                      Your logs this week: {myLaunchSamplesCount} samples · {myLaunchReviewsCount} reviews
                    </span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <div>
                      <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Event *</label>
                      <select
                        required
                        value={launchForm.eventId}
                        onChange={(e) => setLaunchForm({ ...launchForm, eventId: e.target.value })}
                        className={inputCls}
                      >
                        {weekEvents.map((ev) => (
                          <option key={ev.id} value={ev.id}>
                            {isEventAssignedToUser(ev, currentUser) ? '[Assigned] ' : ''}
                            {formatEventLabel(ev)} — {ev.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Upcoming Launch Product *</label>
                      <select
                        value={launchForm.selectedProductName}
                        onChange={(e) => {
                          const val = e.target.value;
                          const matched = launchCatalogProducts.find((p: any) => p.name === val);
                          setLaunchForm({
                            ...launchForm,
                            selectedProductName: val,
                            productCategory: matched?.category || 'Upcoming Launch',
                          });
                        }}
                        className={inputCls}
                      >
                        {launchCatalogProducts.map((p: any) => (
                          <option key={p.id || p.name} value={p.name}>
                            {p.name}{p.targetLaunchWindow ? ` (${p.targetLaunchWindow})` : ''}
                          </option>
                        ))}
                        <option value="__CUSTOM__">+ Other / Custom Upcoming Product</option>
                      </select>
                    </div>
                    {launchForm.selectedProductName === '__CUSTOM__' ? (
                      <div>
                        <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Custom Product Name *</label>
                        <input
                          required
                          value={launchForm.customProductName}
                          onChange={(e) => setLaunchForm({ ...launchForm, customProductName: e.target.value })}
                          placeholder="e.g., A2 Spiced Buttermilk Bottle"
                          className={inputCls}
                        />
                      </div>
                    ) : (
                      <div>
                        <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Trial Batch / Variant (optional)</label>
                        <input
                          value={launchForm.batchCode}
                          onChange={(e) => setLaunchForm({ ...launchForm, batchCode: e.target.value })}
                          placeholder="e.g., Batch B2 · Low Sugar"
                          className={inputCls}
                        />
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    <div>
                      <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Taste Samples Given *</label>
                      <input
                        type="number"
                        min={1}
                        max={500}
                        required
                        value={launchForm.samplesGiven}
                        onChange={(e) =>
                          setLaunchForm({ ...launchForm, samplesGiven: Math.max(1, Number(e.target.value)) })
                        }
                        className={`${inputCls} font-mono`}
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Taste Rating (1–5 ★) *</label>
                      <div className="flex items-center gap-1 min-h-[42px] px-2.5 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219]">
                        {[1, 2, 3, 4, 5].map((star) => (
                          <button
                            key={star}
                            type="button"
                            onClick={() =>
                              setLaunchForm({
                                ...launchForm,
                                tasteRating: star,
                                sentiment: star >= 4 ? 'Positive' : star === 3 ? 'Neutral' : 'Negative',
                              })
                            }
                            aria-label={`Rate ${star} stars`}
                            className="p-1 cursor-pointer"
                          >
                            <Star
                              className={`w-5 h-5 ${
                                star <= launchForm.tasteRating
                                  ? 'fill-[#F59E0B] text-[#F59E0B]'
                                  : 'text-[#CBD5E1] dark:text-[#334155]'
                              }`}
                            />
                          </button>
                        ))}
                        <span className="ml-auto font-mono font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
                          {launchForm.tasteRating}/5
                        </span>
                      </div>
                    </div>
                    <div>
                      <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Will Customer Buy on Launch?</label>
                      <select
                        value={launchForm.purchaseIntent}
                        onChange={(e) =>
                          setLaunchForm({ ...launchForm, purchaseIntent: e.target.value as LaunchPurchaseIntent })
                        }
                        className={inputCls}
                      >
                        <option value="Will Buy">Will Buy</option>
                        <option value="Maybe">Maybe</option>
                        <option value="Not Interested">Not Interested</option>
                      </select>
                    </div>
                    <div>
                      <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Price Feedback</label>
                      <select
                        value={launchForm.priceFeedback}
                        onChange={(e) =>
                          setLaunchForm({ ...launchForm, priceFeedback: e.target.value as LaunchPriceFeedback })
                        }
                        className={inputCls}
                      >
                        <option value="Value Deal">Value Deal</option>
                        <option value="Worth It">Worth It</option>
                        <option value="Slightly Expensive">Slightly Expensive</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                    <div>
                      <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Customer Name (optional)</label>
                      <input
                        value={launchForm.customerName}
                        onChange={(e) => setLaunchForm({ ...launchForm, customerName: e.target.value })}
                        placeholder="e.g., Kavya Reddy"
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Customer Mobile (optional)</label>
                      <input
                        type="tel"
                        value={launchForm.mobileNumber}
                        onChange={(e) => setLaunchForm({ ...launchForm, mobileNumber: e.target.value })}
                        placeholder="For launch alert"
                        className={`${inputCls} font-mono`}
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Expected Fair Price (INR, optional)</label>
                      <input
                        type="number"
                        min={0}
                        value={launchForm.expectedPriceInr}
                        onChange={(e) => setLaunchForm({ ...launchForm, expectedPriceInr: e.target.value })}
                        placeholder="e.g., 65"
                        className={`${inputCls} font-mono`}
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Overall Sentiment</label>
                      <select
                        value={launchForm.sentiment}
                        onChange={(e) =>
                          setLaunchForm({
                            ...launchForm,
                            sentiment: e.target.value as 'Positive' | 'Neutral' | 'Negative',
                          })
                        }
                        className={inputCls}
                      >
                        <option value="Positive">Positive</option>
                        <option value="Neutral">Neutral</option>
                        <option value="Negative">Negative</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">
                      Tasting Review &amp; Product Feedback *
                    </label>
                    <textarea
                      required
                      rows={3}
                      value={launchForm.reviewText}
                      onChange={(e) => setLaunchForm({ ...launchForm, reviewText: e.target.value })}
                      placeholder="What did the taster say about flavor, sweetness/thickness, aroma, packaging size, or improvements needed before launch?"
                      className="w-full px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] placeholder:text-[#617869] dark:placeholder:text-[#7C9887] focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
                    />
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                    <span className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">
                      Syncs immediately to the Executive &amp; Leadership Product Launch Reviews tracker.
                    </span>
                    <button
                      type="submit"
                      disabled={
                        submitting ||
                        !launchForm.reviewText.trim() ||
                        (launchForm.selectedProductName === '__CUSTOM__' && !launchForm.customProductName.trim())
                      }
                      className="w-full sm:w-auto px-5 py-2.5 sm:py-2 min-h-[44px] sm:min-h-0 bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:hover:bg-[#059669] text-white dark:text-[#04120B] rounded-xl font-semibold disabled:opacity-50 cursor-pointer whitespace-nowrap transition-colors"
                    >
                      {submitting ? 'Saving...' : 'Save Taste Sample & Review'}
                    </button>
                  </div>
                </form>

                {weekLaunchReviews.length > 0 && (
                  <div className="pt-4 border-t border-[#D7E2D8] dark:border-[#1F3528] space-y-2.5">
                    <div className="font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                      Recent New-Launch Taste Reviews This Week ({weekLaunchReviews.length})
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                      {weekLaunchReviews.slice(0, 6).map((rev) => (
                        <div
                          key={rev.id}
                          className="p-3 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219] space-y-1.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-[#0C1C12] dark:text-[#ECFDF4] truncate">
                              {rev.productName}
                            </span>
                            <span className="font-mono font-bold text-[#D97706] shrink-0">
                              {rev.tasteRating}/5★
                            </span>
                          </div>
                          <p className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0] line-clamp-2">
                            &ldquo;{rev.reviewText}&rdquo;
                          </p>
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-[#617869] dark:text-[#7C9887] font-mono">
                            <span>
                              {rev.samplesGiven} sample(s) · {rev.purchaseIntent}
                            </span>
                            <span>
                              {rev.recordedByName} · {rev.reviewDate}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {/* Assigned Events */}
      <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl overflow-hidden text-xs">
        <div className="px-4 sm:px-5 py-4 border-b border-[#D7E2D8] dark:border-[#1F3528] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CalendarDays className="w-4 h-4 text-[#0D6E47] dark:text-[#34D399] shrink-0" />
            <h3 className="font-display text-sm font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
              Your Assigned Events ({assignedEvents.length})
            </h3>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('events')}
            className="text-xs font-semibold text-[#0D6E47] dark:text-[#34D399] hover:underline cursor-pointer self-start sm:self-auto"
          >
            View All Events
          </button>
        </div>

        {assignedEvents.length === 0 ? (
          <div className="p-5 text-[#425B4B] dark:text-[#A6C0B0]">No events assigned to you yet.</div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 p-4">
            {assignedEvents.map((ev) => (
              <div
                key={ev.id}
                className="p-4 border border-[#BBF7D0] dark:border-[#1F3D2C] bg-[#F8FCF9] dark:bg-[#13291E] rounded-2xl flex flex-col justify-between gap-3"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-semibold text-[#0D6E47] dark:text-[#34D399]">
                      {formatEventLabel(ev)}
                    </span>
                    <span className="font-mono text-[11px] text-[#0D6E47] dark:text-[#34D399] font-medium">
                      {ev.status}
                    </span>
                  </div>
                  <div className="font-display text-sm font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                    {ev.name}
                  </div>
                  <div className="text-[#425B4B] dark:text-[#A6C0B0]">
                    {ev.location} · POC:{' '}
                    <span className="font-medium text-[#0C1C12] dark:text-[#ECFDF4]">
                      {ev.pocName || ev.teamLeaderName}
                    </span>
                  </div>
                  <div className="font-mono text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">
                    {ev.eventDate}
                    {ev.endDate ? ` – ${ev.endDate}` : ''}
                    {Array.isArray(ev.weekendDays) && ev.weekendDays.length > 0
                      ? ` (${ev.weekendDays.join(', ')})`
                      : ''}
                  </div>
                  {Array.isArray(ev.assignedMemberNames) && ev.assignedMemberNames.length > 0 && (
                    <div className="flex items-center gap-1.5 text-[11px] text-[#425B4B] dark:text-[#A6C0B0] pt-1">
                      <Users className="w-3.5 h-3.5 text-[#0D6E47] dark:text-[#34D399] shrink-0" />
                      <span className="truncate">Team: {ev.assignedMemberNames.join(', ')}</span>
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2 pt-2 border-t border-[#D7E2D8] dark:border-[#1F3528]">
                  <button
                    type="button"
                    onClick={() => selectEventForEntry(ev.id)}
                    className="flex-1 px-3 py-2 sm:py-1.5 min-h-[40px] sm:min-h-0 bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:hover:bg-[#059669] text-white dark:text-[#04120B] rounded-xl font-semibold cursor-pointer text-center transition-colors"
                  >
                    Log Data Here
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('event-details', ev.id)}
                    className="px-3 py-2 sm:py-1.5 min-h-[40px] sm:min-h-0 border border-[#D7E2D8] dark:border-[#223A2C] bg-white dark:bg-[#0F1C15] text-[#0C1C12] dark:text-[#ECFDF4] rounded-xl font-medium hover:bg-[#F3F6F3] dark:hover:bg-[#15261D] cursor-pointer transition-colors"
                  >
                    Open Event
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Personal Travel Allowances Ledger (INR 4 / km) */}
      <TravelAllowanceLedger
        trips={myTrips}
        title="My Travel Allowances (INR 4 / km)"
        emptyText="No travel trips recorded yet. Click Start to Event when leaving home on event day."
        onOpenEvent={(evId) => onNavigate('event-details', evId)}
      />
    </div>
  );
};
