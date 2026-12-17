import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArrowUpRight,
  CalendarDays,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  FlaskConical,
  IndianRupee,
  Layers,
  MessageSquare,
  Mic,
  MicOff,
  RefreshCw,
  Route as RouteIcon,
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
  TravelTripItem,
} from '../types';
import { UnifiedCustomerActivityModal } from './UnifiedCustomerActivityModal';
import { VoiceTextField } from './VoiceInputTools';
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
  const [entryMode, setEntryMode] = useState<'multi' | 'single'>(
    initialEntryTab === 'launch-tasting' ? 'single' : 'multi'
  );
  const [activeTab, setActiveTab] = useState<'feedback' | 'sales' | 'lead' | 'recharge' | 'coupon' | 'photos' | 'launch-tasting'>(initialEntryTab);
  const [showMyProgress, setShowMyProgress] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [participationSnapshot, setParticipationSnapshot] = useState<{
    attendance: EventAttendanceItem[];
    teamMembers: { eventId: string; memberName: string; roleInEvent: string }[];
  }>({ attendance: [], teamMembers: [] });
  const entrySectionRef = useRef<HTMLDivElement | null>(null);
  const fbRecognitionRef = useRef<any>(null);
  const launchRecognitionRef = useRef<any>(null);

  useEffect(() => {
    setActiveTab(initialEntryTab);
    if (initialEntryTab === 'launch-tasting') {
      setEntryMode('single');
    } else {
      setEntryMode('multi');
    }
  }, [initialEntryTab]);

  useEffect(() => {
    return () => {
      try {
        fbRecognitionRef.current?.stop?.();
      } catch {
        // ignore
      }
      try {
        launchRecognitionRef.current?.stop?.();
      } catch {
        // ignore
      }
    };
  }, []);

  const todayIso = getTodayIsoLocal();

  // Optional detail toggles (kept collapsed for 5-10s rapid customer capture)
  const [recordingFb, setRecordingFb] = useState(false);
  const [recordingLaunch, setRecordingLaunch] = useState(false);
  const [launchLogFilter, setLaunchLogFilter] = useState<'all' | 'mine'>('all');
  const [showFbOptional, setShowFbOptional] = useState(false);
  const [showSaleOptional, setShowSaleOptional] = useState(false);
  const [showLeadOptional, setShowLeadOptional] = useState(false);
  const [showRechargeOptional, setShowRechargeOptional] = useState(false);
  const [showCouponOptional, setShowCouponOptional] = useState(false);
  const [showLaunchOptional, setShowLaunchOptional] = useState(false);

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
    unitsSold: 1,
    unitPrice: SIDS_FARM_PRODUCTS[0].priceInr,
    discountPercent: 0,
    purchasersCount: 1,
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
    couponCodeGiven: 'GHEE10',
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

  // 6. New Product Testing & Tasting Review Form
  const [launchForm, setLaunchForm] = useState({
    eventId: '',
    selectedProductName: DEFAULT_LAUNCH_PRODUCTS[0].name,
    customProductName: '',
    productCategory: DEFAULT_LAUNCH_PRODUCTS[0].category,
    batchCode: '',
    samplesGiven: 1,
    tasteRating: 5,
    aromaTextureRating: 0,
    packagingRating: 0,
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

  const selectEventForEntry = (eventId: string, shouldScroll = true) => {
    setFbForm((p) => ({ ...p, eventId }));
    setSaleForm((p) => ({ ...p, eventId }));
    setLeadForm((p) => ({ ...p, eventId }));
    setRechargeForm((p) => ({ ...p, eventId }));
    setCouponForm((p) => ({ ...p, eventId }));
    setPhotoForm((p) => ({ ...p, eventId }));
    setLaunchForm((p) => ({ ...p, eventId }));
    if (shouldScroll) {
      entrySectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const openNewProductTesting = (productName?: string, productCategory?: string) => {
    if (productName) {
      setLaunchForm((p) => ({
        ...p,
        selectedProductName: productName,
        productCategory: productCategory || p.productCategory || 'Upcoming Launch',
      }));
    }
    setEntryMode('single');
    setActiveTab('launch-tasting');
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

  const loadWorkspace = async (silent = false) => {
    if (!silent) setLoading(true);
    setError(null);
    try {
      const dash = await getDashboardData();
      applyDashboardPayload(dash);
    } catch (err: any) {
      setError(err.message || 'Unable to load workspace.');
      if (!silent) setLoading(false);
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

  const launchCatalogProducts = useMemo(() => {
    const rawList = data?.launchCatalog?.products;
    const active = Array.isArray(rawList) ? rawList.filter((p: any) => p.isActive !== false) : [];
    return active.length > 0 ? active : DEFAULT_LAUNCH_PRODUCTS;
  }, [data?.launchCatalog]);

  const toggleFbVoiceInput = () => {
    const SpeechRecognition =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setError('Voice-to-text is not supported in this browser. Tap a quick chip or type.');
      return;
    }
    if (recordingFb && fbRecognitionRef.current) {
      fbRecognitionRef.current.stop();
      setRecordingFb(false);
      return;
    }
    const recognition = new SpeechRecognition();
    recognition.lang = 'en-IN';
    recognition.continuous = true;
    recognition.interimResults = false;
    recognition.onresult = (event: any) => {
      let transcript = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        transcript += event.results[i][0].transcript + ' ';
      }
      setFbForm((prev) => ({ ...prev, feedbackText: (prev.feedbackText + ' ' + transcript).trim() }));
    };
    recognition.onerror = () => setRecordingFb(false);
    recognition.onend = () => setRecordingFb(false);
    fbRecognitionRef.current = recognition;
    recognition.start();
    setRecordingFb(true);
  };

  const toggleLaunchVoiceInput = () => {
    const SpeechRecognition =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setError('Voice-to-text is not supported in this browser. Tap a quick tag or type.');
      return;
    }
    if (recordingLaunch && launchRecognitionRef.current) {
      launchRecognitionRef.current.stop();
      setRecordingLaunch(false);
      return;
    }
    const recognition = new SpeechRecognition();
    recognition.lang = 'en-IN';
    recognition.continuous = true;
    recognition.interimResults = false;
    recognition.onresult = (event: any) => {
      let transcript = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        transcript += event.results[i][0].transcript + ' ';
      }
      setLaunchForm((prev) => ({ ...prev, reviewText: (prev.reviewText + ' ' + transcript).trim() }));
    };
    recognition.onerror = () => setRecordingLaunch(false);
    recognition.onend = () => setRecordingLaunch(false);
    launchRecognitionRef.current = recognition;
    recognition.start();
    setRecordingLaunch(true);
  };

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
    if (!fbForm.eventId) return;
    const finalFeedbackText =
      fbForm.feedbackText.trim() ||
      `Customer shared ${fbForm.sentiment.toLowerCase()} feedback on ${fbForm.product} (${fbForm.category}).`;
    setSubmitting(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const ev = weekEvents.find((x) => x.id === fbForm.eventId);
      await createFeedbackFs(currentUser, {
        ...fbForm,
        feedbackText: finalFeedbackText,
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
        severity: 'Low',
      }));
      setSuccessMsg('Feedback saved! Ready for next customer.');
      await loadWorkspace(true);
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
      setSaleForm((p) => ({ ...p, customerName: '', unitsSold: 1, purchasersCount: 1 }));
      setSuccessMsg('Sale saved! Ready for next customer.');
      await loadWorkspace(true);
    } catch (err: any) {
      setError(err.message || 'Failed to save sales entry.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitLead = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!leadForm.eventId || (!leadForm.mobileNumber.trim() && !leadForm.leadName.trim())) return;
    setSubmitting(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const ev = weekEvents.find((x) => x.id === leadForm.eventId);
      await createLeadFs(currentUser, {
        eventId: leadForm.eventId,
        leadName: leadForm.leadName.trim() || 'Stall Visitor',
        mobileNumber: leadForm.mobileNumber.trim(),
        contactInfo: leadForm.mobileNumber.trim(),
        contactConsent: Boolean(leadForm.mobileNumber.trim()),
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
      setSuccessMsg('Lead saved! Ready for next customer.');
      await loadWorkspace(true);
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
      setSuccessMsg('App & recharge saved! Ready for next customer.');
      await loadWorkspace(true);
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
      setSuccessMsg('Coupon saved! Ready for next customer.');
      await loadWorkspace(true);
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
    if (!launchForm.eventId || !finalProductName) return;
    const finalReviewText =
      launchForm.reviewText.trim() ||
      `${launchForm.tasteRating}/5★ taste · Intent: ${launchForm.purchaseIntent} · Price: ${launchForm.priceFeedback}`;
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
        aromaTextureRating: launchForm.aromaTextureRating > 0 ? launchForm.aromaTextureRating : undefined,
        packagingRating: launchForm.packagingRating > 0 ? launchForm.packagingRating : undefined,
        purchaseIntent: launchForm.purchaseIntent,
        priceFeedback: launchForm.priceFeedback,
        expectedPriceInr: launchForm.expectedPriceInr ? Number(launchForm.expectedPriceInr) : null,
        sentiment: launchForm.sentiment,
        customerName: launchForm.customerName.trim() || undefined,
        mobileNumber: launchForm.mobileNumber.trim() || undefined,
        reviewText: finalReviewText,
        location: ev?.location || 'Hyderabad',
        reviewDate: todayIso,
      });
      setLaunchForm((p) => ({
        ...p,
        customProductName: '',
        samplesGiven: 1,
        tasteRating: 5,
        aromaTextureRating: 0,
        packagingRating: 0,
        purchaseIntent: 'Will Buy',
        priceFeedback: 'Worth It',
        expectedPriceInr: '',
        sentiment: 'Positive',
        customerName: '',
        mobileNumber: '',
        reviewText: '',
      }));
      setSuccessMsg(`Saved ${finalProductName} product test! Ready for next customer.`);
      await loadWorkspace(true);
    } catch (err: any) {
      setError(err.message || 'Failed to save product testing log.');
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
      await loadWorkspace(true);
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

  const weekLaunchReviews = ((data?.weekLaunchReviewsList || []) as LaunchProductReviewItem[]);
  const myLaunchReviews = weekLaunchReviews.filter((r) => matchesMe(r.recordedBy, r.recordedByName));
  const myLaunchReviewsCount = myLaunchReviews.length;
  const myLaunchSamplesCount = myLaunchReviews.reduce((sum, r) => sum + Number(r.samplesGiven || 1), 0);
  const myWillBuyLaunchCount = myLaunchReviews.filter((r) => r.purchaseIntent === 'Will Buy').length;
  const myLaunchAvgRating =
    myLaunchReviewsCount > 0
      ? (myLaunchReviews.reduce((sum, r) => sum + Number(r.tasteRating || 0), 0) / myLaunchReviewsCount).toFixed(1)
      : null;

  const personalCards: Array<{
    label: string;
    value: string | number;
    sub: string;
    onClick?: () => void;
    actionLabel?: string;
  }> = [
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
      label: 'New Product Testing',
      value: `${myLaunchReviewsCount} test${myLaunchReviewsCount === 1 ? '' : 's'}`,
      sub: `${myLaunchSamplesCount} samples · ${myWillBuyLaunchCount} Will Buy${myLaunchAvgRating ? ` · ${myLaunchAvgRating}★ avg` : ''}`,
      onClick: () => openNewProductTesting(),
      actionLabel: 'Log Test',
    },
    {
      label: 'My Travel Allowance (₹4/km)',
      value: `INR ${myTravelInr.toFixed(2)}`,
      sub: `${myTravelKm.toFixed(2)} km across ${myCompletedTrips.length} completed trip(s)`,
    },
  ];

  const tabs = [
    { id: 'feedback', label: 'Customer Feedback', icon: MessageSquare },
    { id: 'launch-tasting', label: 'New Product Testing', icon: FlaskConical },
    { id: 'sales', label: 'Sales Entry', icon: IndianRupee },
    { id: 'lead', label: 'Collecting Lead', icon: UserPlus },
    { id: 'recharge', label: 'App Install & Recharge', icon: Smartphone },
    { id: 'coupon', label: 'Farm Visit Coupons', icon: Ticket },
    { id: 'photos', label: 'Upload Photos', icon: Camera },
  ] as const;

  const inputCls =
    'w-full min-h-[42px] px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] placeholder:text-[#617869] dark:placeholder:text-[#7C9887] focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]';

  const activeSelectedEvent = weekEvents.find((ev) => ev.id === fbForm.eventId) || weekEvents[0] || null;
  const featuredEvents = assignedEvents.length > 0 ? assignedEvents : weekEvents;

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Compact Field Workspace Header */}
      <div className="relative overflow-hidden rounded-2xl border border-[#194A32] bg-[#0B2B1A] text-white">
        <img
          src={canopyBannerImg}
          alt="Sid's Farm Meadow"
          className="absolute inset-0 w-full h-full object-cover opacity-30"
        />
        <div
          className="absolute inset-0"
          style={{
            background:
              'linear-gradient(105deg, rgba(8,29,18,0.95) 0%, rgba(11,43,26,0.85) 55%, rgba(13,110,71,0.62) 100%)',
          }}
        />
        <div className="relative p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-0.5 min-w-0">
            <div className="text-[11px] font-mono uppercase tracking-[0.12em] text-[#FACC15] truncate">
              Field Workspace · {currentUser.name}
            </div>
            <h2 className="font-display text-lg sm:text-xl font-bold tracking-tight text-white truncate">
              {data.activeWeek.weekKey} · {data.activeWeek.label}
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('attendance')}
              className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] bg-white/15 hover:bg-white/25 border border-white/25 rounded-xl text-[11px] font-semibold text-white backdrop-blur-sm cursor-pointer whitespace-nowrap transition-colors"
            >
              <ClipboardCheck className="w-3.5 h-3.5 text-[#FACC15]" />
              <span>Attendance</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('travel-allowance')}
              className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] bg-white/15 hover:bg-white/25 border border-white/25 rounded-xl text-[11px] font-semibold text-white backdrop-blur-sm cursor-pointer whitespace-nowrap transition-colors"
            >
              <RouteIcon className="w-3.5 h-3.5 text-[#FACC15]" />
              <span>Travel</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('archive')}
              className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] bg-[#FACC15] hover:bg-[#EAB308] text-[#0C1C12] rounded-xl text-[11px] font-semibold cursor-pointer whitespace-nowrap transition-colors"
            >
              <Archive className="w-3.5 h-3.5 shrink-0" />
              <span>Archive</span>
            </button>
            <button
              type="button"
              onClick={() => loadWorkspace(false)}
              title="Refresh workspace"
              aria-label="Refresh workspace"
              className="inline-flex items-center justify-center p-2 min-h-[38px] min-w-[38px] bg-white/10 hover:bg-white/20 border border-white/20 rounded-xl text-white backdrop-blur-sm cursor-pointer transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* 1. Active Event & Stall Selector (Top Focus for Mobile) */}
      <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-4 sm:p-5 space-y-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CalendarDays className="w-4 h-4 text-[#0D6E47] dark:text-[#34D399] shrink-0" />
            <div>
              <h3 className="font-display text-sm sm:text-base font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                Active Event ({featuredEvents.length})
              </h3>
              <p className="text-[11px] text-[#617869] dark:text-[#7C9887]">
                Select your stall event below, or tap Open Event to check in.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('events')}
            className="text-xs font-semibold text-[#0D6E47] dark:text-[#34D399] hover:underline cursor-pointer"
          >
            All Events
          </button>
        </div>

        {weekEvents.length === 0 ? (
          <div className="p-4 rounded-xl bg-[#FAFDFB] dark:bg-[#122219] border border-[#D7E2D8] dark:border-[#1F3528] text-[#425B4B] dark:text-[#A6C0B0]">
            No active events scheduled for this week yet.
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center gap-2">
              <select
                value={fbForm.eventId}
                onChange={(e) => selectEventForEntry(e.target.value, false)}
                className="flex-1 min-h-[44px] px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-[#FAFDFB] dark:bg-[#122219] text-xs font-semibold text-[#0C1C12] dark:text-[#ECFDF4] focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
              >
                {weekEvents.map((ev) => (
                  <option key={ev.id} value={ev.id}>
                    {isEventAssignedToUser(ev, currentUser) ? '★ ' : ''}
                    {formatEventLabel(ev)} — {ev.name} ({ev.location})
                  </option>
                ))}
              </select>
              {activeSelectedEvent && (
                <button
                  type="button"
                  onClick={() => onNavigate('event-details', activeSelectedEvent.id)}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 min-h-[44px] bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:hover:bg-[#059669] text-white dark:text-[#04120B] rounded-xl font-semibold cursor-pointer whitespace-nowrap shrink-0 transition-colors"
                >
                  <span>Open Event / Check In</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {featuredEvents.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {featuredEvents.slice(0, 6).map((ev) => {
                  const isSelected = fbForm.eventId === ev.id;
                  return (
                    <div
                      key={ev.id}
                      className={`p-3 rounded-xl border transition-colors flex flex-col justify-between gap-2 ${
                        isSelected
                          ? 'border-[#0D6E47] dark:border-[#34D399] bg-[#F0FDF4] dark:bg-[#13291E]'
                          : 'border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219]'
                      }`}
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-[11px] font-bold text-[#0D6E47] dark:text-[#34D399]">
                            {formatEventLabel(ev)}
                          </span>
                          <span className="font-mono text-[10px] text-[#617869] dark:text-[#7C9887]">
                            {ev.eventDate}
                          </span>
                        </div>
                        <div className="font-semibold text-[#0C1C12] dark:text-[#ECFDF4] truncate">
                          {ev.name}
                        </div>
                        <div className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0] truncate">
                          {ev.location}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 pt-1">
                        <button
                          type="button"
                          onClick={() => selectEventForEntry(ev.id, true)}
                          className={`flex-1 min-h-[34px] px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors ${
                            isSelected
                              ? 'bg-[#0D6E47] text-white dark:bg-[#10B981] dark:text-[#04120B]'
                              : 'bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#223A2C] text-[#0C1C12] dark:text-[#ECFDF4]'
                          }`}
                        >
                          {isSelected ? '✓ Active Event' : 'Select Event'}
                        </button>
                        <button
                          type="button"
                          onClick={() => onNavigate('event-details', ev.id)}
                          className="min-h-[34px] px-2.5 py-1 rounded-lg border border-[#D7E2D8] dark:border-[#223A2C] bg-white dark:bg-[#0F1C15] text-[11px] font-medium text-[#0C1C12] dark:text-[#ECFDF4] cursor-pointer"
                        >
                          Open
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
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

      {/* 2. Data Collection Switcher (Multi-Data Log vs Single Forms vs Photos) */}
      <div ref={entrySectionRef} className="space-y-3">
        <div className="grid grid-cols-3 gap-1.5 p-1 bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl">
          <button
            type="button"
            onClick={() => setEntryMode('multi')}
            className={`min-h-[44px] px-2.5 py-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
              entryMode === 'multi'
                ? 'bg-[#0D6E47] dark:bg-[#10B981] text-white dark:text-[#04120B]'
                : 'text-[#425B4B] dark:text-[#A6C0B0] hover:text-[#0C1C12]'
            }`}
          >
            <Layers className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Multi-Data Log</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setEntryMode('single');
              if (activeTab === 'photos') setActiveTab('feedback');
            }}
            className={`min-h-[44px] px-2.5 py-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
              entryMode === 'single' && activeTab !== 'photos'
                ? 'bg-[#0D6E47] dark:bg-[#10B981] text-white dark:text-[#04120B]'
                : 'text-[#425B4B] dark:text-[#A6C0B0] hover:text-[#0C1C12]'
            }`}
          >
            <FlaskConical className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Single Forms</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setEntryMode('single');
              setActiveTab('photos');
            }}
            className={`min-h-[44px] px-2.5 py-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
              entryMode === 'single' && activeTab === 'photos'
                ? 'bg-[#0D6E47] dark:bg-[#10B981] text-white dark:text-[#04120B]'
                : 'text-[#425B4B] dark:text-[#A6C0B0] hover:text-[#0C1C12]'
            }`}
          >
            <Camera className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Photos</span>
          </button>
        </div>

        {/* Multi-Action Customer Quick-Log (Primary Data Collection) */}
        {entryMode === 'multi' && (
          <UnifiedCustomerActivityModal
            currentUser={currentUser}
            events={weekEvents}
            selectedEventId={fbForm.eventId}
            onSelectEventId={(id) => selectEventForEntry(id, false)}
            onSaved={() => loadWorkspace(true)}
          />
        )}

        {/* Quick Field Data Entry (Single Category Tabs & Photos) */}
        {entryMode === 'single' && (
          <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-4 sm:p-6 space-y-4 text-xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#D7E2D8] dark:border-[#1F3528] pb-3.5">
              <div>
                <h3 className="font-display text-base font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                  Quick Field Entry
                </h3>
                <p className="text-[11px] text-[#617869] dark:text-[#7C9887]">
                  1-tap individual form or event photo upload
                </p>
              </div>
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
            {/* Shared Active Event Bar across all tabs */}
            <div className="flex flex-col sm:flex-row sm:items-center gap-2 p-2.5 rounded-xl bg-[#FAFDFB] dark:bg-[#122219] border border-[#D7E2D8] dark:border-[#1F3528]">
              <span className="text-[11px] font-semibold text-[#425B4B] dark:text-[#A6C0B0] whitespace-nowrap shrink-0 px-1">
                Active Stall Event:
              </span>
              <select
                value={fbForm.eventId}
                onChange={(e) => selectEventForEntry(e.target.value, false)}
                className="flex-1 min-h-[40px] px-3 py-1.5 border border-[#D7E2D8] dark:border-[#223A2C] rounded-lg bg-white dark:bg-[#0F1C15] text-xs font-medium text-[#0C1C12] dark:text-[#ECFDF4] focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
              >
                {weekEvents.map((ev) => (
                  <option key={ev.id} value={ev.id}>
                    {isEventAssignedToUser(ev, currentUser) ? '[Assigned] ' : ''}
                    {formatEventLabel(ev)} — {ev.name}
                  </option>
                ))}
              </select>
            </div>

            {/* 1. Customer Feedback (2-3 Taps / <5s) */}
            {activeTab === 'feedback' && (
              <form onSubmit={handleSubmitFeedback} className="space-y-3.5">
                {/* 1-Tap Sentiment + Quick Product */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1.5">
                      1. Customer Mood *
                    </label>
                    <div className="grid grid-cols-3 gap-2">
                      {(['Positive', 'Neutral', 'Negative'] as const).map((sent) => {
                        const active = fbForm.sentiment === sent;
                        const activeCls =
                          sent === 'Positive'
                            ? 'bg-[#0D6E47] border-[#0D6E47] text-white dark:bg-[#10B981] dark:border-[#10B981] dark:text-[#04120B]'
                            : sent === 'Neutral'
                            ? 'bg-[#334155] border-[#334155] text-white dark:bg-[#475569] dark:border-[#475569]'
                            : 'bg-[#DC2626] border-[#DC2626] text-white';
                        return (
                          <button
                            key={sent}
                            type="button"
                            onClick={() =>
                              setFbForm((p) => ({
                                ...p,
                                sentiment: sent,
                                severity: sent === 'Negative' ? 'Medium' : 'Low',
                                followUpRequired: sent === 'Negative' ? true : p.followUpRequired,
                              }))
                            }
                            className={`min-h-[44px] px-3 py-2 rounded-xl border font-semibold cursor-pointer transition-colors ${
                              active
                                ? activeCls
                                : 'bg-white dark:bg-[#122219] border-[#D7E2D8] dark:border-[#223A2C] text-[#0C1C12] dark:text-[#ECFDF4] hover:bg-[#F3F6F3] dark:hover:bg-[#15261D]'
                            }`}
                          >
                            {sent}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1.5">
                      2. Product *
                    </label>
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
                </div>

                {/* Popular Product 1-Tap Chips */}
                <div className="flex flex-wrap gap-1.5">
                  {SIDS_FARM_PRODUCTS.slice(0, 5).map((p) => {
                    const active = fbForm.product === p.name;
                    return (
                      <button
                        key={p.name}
                        type="button"
                        onClick={() => setFbForm({ ...fbForm, product: p.name })}
                        className={`min-h-[36px] px-2.5 py-1 rounded-lg border text-[11px] font-medium cursor-pointer transition-colors ${
                          active
                            ? 'bg-[#E6F4EA] dark:bg-[#13291E] border-[#0D6E47] dark:border-[#34D399] text-[#0D6E47] dark:text-[#34D399] font-semibold'
                            : 'bg-[#FAFDFB] dark:bg-[#122219] border-[#D7E2D8] dark:border-[#223A2C] text-[#425B4B] dark:text-[#A6C0B0]'
                        }`}
                      >
                        {p.name}
                      </button>
                    );
                  })}
                </div>

                {/* 1-Tap Quick Reaction Chips + Voice Note */}
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                    <label className="font-medium text-[#0C1C12] dark:text-[#ECFDF4]">
                      3. Quick Remarks (tap a chip, speak, or type)
                    </label>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={toggleFbVoiceInput}
                        className={`flex items-center gap-1 px-2.5 py-1.5 min-h-[36px] rounded-lg border text-[11px] font-medium cursor-pointer transition-colors ${
                          recordingFb
                            ? 'bg-[#DC2626] text-white border-[#DC2626]'
                            : 'bg-[#FAFDFB] dark:bg-[#122219] border-[#D7E2D8] dark:border-[#223A2C] text-[#0C1C12] dark:text-[#ECFDF4]'
                        }`}
                      >
                        {recordingFb ? <MicOff className="w-3 h-3" /> : <Mic className="w-3 h-3" />}
                        {recordingFb ? 'Stop Voice' : 'Voice Note'}
                      </button>
                      <button
                        type="button"
                        onClick={handleClassifyFb}
                        disabled={classifyingFb || !fbForm.feedbackText.trim()}
                        className="flex items-center gap-1 px-2.5 py-1.5 min-h-[36px] border border-[#0D6E47] dark:border-[#34D399] text-[#0D6E47] dark:text-[#34D399] rounded-lg text-[11px] font-medium hover:bg-[#F0F7F2] dark:hover:bg-[#13291E] disabled:opacity-40 cursor-pointer"
                      >
                        <Sparkles className="w-3 h-3" />
                        {classifyingFb ? 'Tagging...' : 'AI Tag'}
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1.5 mb-2">
                    {[
                      { label: 'Loved taste & freshness', cat: 'Taste', sent: 'Positive' as const },
                      { label: 'Pure & creamy quality', cat: 'Product Quality', sent: 'Positive' as const },
                      { label: 'Wants daily subscription', cat: 'Availability', sent: 'Positive' as const },
                      { label: 'Price feels slightly high', cat: 'Pricing', sent: 'Neutral' as const },
                      { label: 'Delivery timing query', cat: 'Delivery', sent: 'Neutral' as const },
                      { label: 'Needs better packaging', cat: 'Packaging', sent: 'Negative' as const },
                    ].map((chip) => {
                      const active = fbForm.feedbackText.includes(chip.label);
                      return (
                        <button
                          key={chip.label}
                          type="button"
                          onClick={() =>
                            setFbForm((p) => {
                              const nextText = active
                                ? p.feedbackText.replace(chip.label, '').replace(/^[,\s]+|[,\s]+$/g, '').trim()
                                : p.feedbackText.trim()
                                ? `${p.feedbackText.trim()}, ${chip.label}`
                                : chip.label;
                              return {
                                ...p,
                                feedbackText: nextText,
                                category: chip.cat,
                                sentiment: chip.sent,
                              };
                            })
                          }
                          className={`min-h-[38px] px-3 py-1.5 rounded-lg border text-[11px] font-medium cursor-pointer transition-colors ${
                            active
                              ? 'bg-[#0D6E47] text-white border-[#0D6E47] dark:bg-[#10B981] dark:text-[#04120B] dark:border-[#10B981]'
                              : 'bg-white dark:bg-[#122219] border-[#D7E2D8] dark:border-[#223A2C] text-[#0C1C12] dark:text-[#ECFDF4] hover:bg-[#F3F6F3] dark:hover:bg-[#15261D]'
                          }`}
                        >
                          {chip.label}
                        </button>
                      );
                    })}
                  </div>

                  <textarea
                    rows={2}
                    data-has-voice="true"
                    value={fbForm.feedbackText}
                    onChange={(e) => setFbForm({ ...fbForm, feedbackText: e.target.value })}
                    placeholder="Optional short customer words — or just tap mood + chip above and hit Save"
                    className="w-full px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] placeholder:text-[#617869] dark:placeholder:text-[#7C9887] focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
                  />
                </div>

                {/* Collapsible Optional Details */}
                <div className="border border-[#E2EAE3] dark:border-[#1F3528] rounded-xl bg-[#FAFDFB] dark:bg-[#122219]">
                  <button
                    type="button"
                    onClick={() => setShowFbOptional((v) => !v)}
                    className="w-full flex items-center justify-between px-3.5 py-2.5 min-h-[40px] text-[11px] font-medium text-[#425B4B] dark:text-[#A6C0B0] cursor-pointer"
                  >
                    <span>
                      Optional: Customer Name, Mobile &amp; Category ({fbForm.category} · {fbForm.severity})
                    </span>
                    {showFbOptional ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                  </button>
                  {showFbOptional && (
                    <div className="px-3.5 pb-3.5 pt-1 space-y-3 border-t border-[#E2EAE3] dark:border-[#1F3528]">
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                        <div>
                          <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Customer Name</label>
                          <VoiceTextField
                            value={fbForm.customerName}
                            onValueChange={(val) => setFbForm({ ...fbForm, customerName: val })}
                            placeholder="e.g., Ananya Sharma"
                            className={inputCls}
                          />
                        </div>
                        <div>
                          <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Customer Mobile</label>
                          <VoiceTextField
                            type="tel"
                            inputMode="tel"
                            voiceMode="tel"
                            value={fbForm.customerContact}
                            onValueChange={(val) =>
                              setFbForm({
                                ...fbForm,
                                customerContact: val,
                                contactConsent: val.trim().length > 0 ? true : fbForm.contactConsent,
                              })
                            }
                            placeholder="10-digit mobile"
                            className={`${inputCls} font-mono`}
                          />
                        </div>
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
                      <div className="flex flex-wrap items-center gap-4 text-[#0C1C12] dark:text-[#ECFDF4]">
                        <label className="flex items-center gap-1.5 cursor-pointer min-h-[36px]">
                          <input
                            type="checkbox"
                            checked={fbForm.followUpRequired}
                            onChange={(e) => setFbForm({ ...fbForm, followUpRequired: e.target.checked })}
                            className="accent-[#0D6E47] w-4 h-4"
                          />
                          Follow-up required
                        </label>
                        <label className="flex items-center gap-1.5 cursor-pointer min-h-[36px]">
                          <input
                            type="checkbox"
                            checked={fbForm.contactConsent}
                            onChange={(e) => setFbForm({ ...fbForm, contactConsent: e.target.checked })}
                            className="accent-[#0D6E47] w-4 h-4"
                          />
                          Customer contact consent
                        </label>
                      </div>
                    </div>
                  )}
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full sm:w-auto px-6 py-3 sm:py-2.5 min-h-[46px] bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:hover:bg-[#059669] text-white dark:text-[#04120B] rounded-xl font-semibold disabled:opacity-50 cursor-pointer whitespace-nowrap transition-colors"
                  >
                    {submitting ? 'Saving...' : 'Save Feedback'}
                  </button>
                </div>
              </form>
            )}

            {/* 2. Sales Entry (<5s) */}
            {activeTab === 'sales' && (
              <form onSubmit={handleSubmitSale} className="space-y-3.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1.5">Product Sold *</label>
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
                        <option key={p.name} value={p.name}>{p.name} (₹{p.priceInr})</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1.5">Sale Type</label>
                    <div className="grid grid-cols-3 gap-1.5">
                      {[
                        { id: 'promotional_sale' as const, label: 'Stall Sale' },
                        { id: 'confirmed_order' as const, label: 'Order' },
                        { id: 'sampling' as const, label: 'Free Sample' },
                      ].map((t) => {
                        const active = saleForm.recordType === t.id;
                        return (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => setSaleForm({ ...saleForm, recordType: t.id })}
                            className={`min-h-[42px] px-2 py-2 rounded-xl border text-[11px] font-semibold cursor-pointer transition-colors ${
                              active
                                ? 'bg-[#0D6E47] border-[#0D6E47] text-white dark:bg-[#10B981] dark:border-[#10B981] dark:text-[#04120B]'
                                : 'bg-white dark:bg-[#122219] border-[#D7E2D8] dark:border-[#223A2C] text-[#0C1C12] dark:text-[#ECFDF4]'
                            }`}
                          >
                            {t.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* 1-Tap Units Presets */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                  <div>
                    <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1.5">
                      Units / Packs Sold
                    </label>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {[1, 2, 3, 5, 10, 20].map((qty) => (
                        <button
                          key={qty}
                          type="button"
                          onClick={() => setSaleForm({ ...saleForm, unitsSold: qty })}
                          className={`min-h-[42px] px-3 py-1.5 rounded-xl border font-mono font-semibold cursor-pointer transition-colors ${
                            saleForm.unitsSold === qty
                              ? 'bg-[#0D6E47] border-[#0D6E47] text-white dark:bg-[#10B981] dark:border-[#10B981] dark:text-[#04120B]'
                              : 'bg-white dark:bg-[#122219] border-[#D7E2D8] dark:border-[#223A2C] text-[#0C1C12] dark:text-[#ECFDF4]'
                          }`}
                        >
                          {qty}
                        </button>
                      ))}
                      <input
                        type="number"
                        min={0}
                        value={saleForm.unitsSold}
                        onChange={(e) => setSaleForm({ ...saleForm, unitsSold: Math.max(0, Number(e.target.value)) })}
                        className="w-20 min-h-[42px] px-2.5 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] font-mono text-center focus:outline-none focus:border-[#0D6E47]"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1.5">Unit Price (INR)</label>
                    <input
                      type="number"
                      min={0}
                      value={saleForm.unitPrice}
                      onChange={(e) => setSaleForm({ ...saleForm, unitPrice: Number(e.target.value) })}
                      className={`${inputCls} font-mono`}
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1.5">
                      {saleForm.productName.toLowerCase().includes('ghee') ? 'Ghee Offer Discount' : 'Discount'}
                    </label>
                    <select
                      value={saleForm.discountPercent}
                      onChange={(e) => setSaleForm({ ...saleForm, discountPercent: Number(e.target.value) })}
                      className={inputCls}
                    >
                      <option value={0}>0% (No Discount)</option>
                      <option value={10}>10% OFF</option>
                      <option value={20}>20% OFF</option>
                      <option value={30}>30% OFF</option>
                      <option value={40}>40% OFF</option>
                    </select>
                  </div>
                </div>

                {/* Collapsible Optional Sale Details */}
                <div className="border border-[#E2EAE3] dark:border-[#1F3528] rounded-xl bg-[#FAFDFB] dark:bg-[#122219]">
                  <button
                    type="button"
                    onClick={() => setShowSaleOptional((v) => !v)}
                    className="w-full flex items-center justify-between px-3.5 py-2.5 min-h-[40px] text-[11px] font-medium text-[#425B4B] dark:text-[#A6C0B0] cursor-pointer"
                  >
                    <span>Optional: Customer Name, Purchasers ({saleForm.purchasersCount}) &amp; Date</span>
                    {showSaleOptional ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                  </button>
                  {showSaleOptional && (
                    <div className="px-3.5 pb-3.5 pt-1 grid grid-cols-1 sm:grid-cols-3 gap-3 border-t border-[#E2EAE3] dark:border-[#1F3528]">
                      <div>
                        <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Customer Name</label>
                        <VoiceTextField
                          value={saleForm.customerName}
                          onValueChange={(val) => setSaleForm({ ...saleForm, customerName: val })}
                          placeholder="e.g., Ananya Sharma"
                          className={inputCls}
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
                  )}
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                  <span className="text-[#425B4B] dark:text-[#A6C0B0]">
                    Total Amount:{' '}
                    <strong className="font-mono text-sm text-[#0C1C12] dark:text-[#ECFDF4]">
                      INR{' '}
                      {Math.round(
                        saleForm.recordType === 'sampling'
                          ? 0
                          : saleForm.unitsSold * saleForm.unitPrice * (1 - saleForm.discountPercent / 100)
                      ).toLocaleString('en-IN')}
                      {saleForm.discountPercent > 0 && ` (${saleForm.discountPercent}% OFF applied)`}
                    </strong>
                  </span>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full sm:w-auto px-6 py-3 sm:py-2.5 min-h-[46px] bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:hover:bg-[#059669] text-white dark:text-[#04120B] rounded-xl font-semibold disabled:opacity-50 cursor-pointer whitespace-nowrap transition-colors"
                  >
                    {submitting ? 'Saving...' : 'Save Sales Entry'}
                  </button>
                </div>
              </form>
            )}

            {/* 2b. Collecting Lead (<5s) */}
            {activeTab === 'lead' && (
              <form onSubmit={handleSubmitLead} className="space-y-3.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Mobile Number *</label>
                    <VoiceTextField
                      type="tel"
                      inputMode="tel"
                      voiceMode="tel"
                      value={leadForm.mobileNumber}
                      onValueChange={(val) => setLeadForm({ ...leadForm, mobileNumber: val })}
                      placeholder="10-digit mobile number"
                      className={`${inputCls} font-mono`}
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Customer Name (optional)</label>
                    <VoiceTextField
                      value={leadForm.leadName}
                      onValueChange={(val) => setLeadForm({ ...leadForm, leadName: val })}
                      placeholder="Defaults to Stall Visitor if skipped"
                      className={inputCls}
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1.5">Lead Type</label>
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      'Stall Walk-In Lead',
                      'Consumer Subscription',
                      'Home Trial Request',
                      'Society Bulk',
                      'Retailer Inquiry',
                    ].map((lt) => {
                      const active = leadForm.leadType === lt;
                      return (
                        <button
                          key={lt}
                          type="button"
                          onClick={() => setLeadForm({ ...leadForm, leadType: lt })}
                          className={`min-h-[38px] px-3 py-1.5 rounded-xl border text-[11px] font-medium cursor-pointer transition-colors ${
                            active
                              ? 'bg-[#0D6E47] border-[#0D6E47] text-white dark:bg-[#10B981] dark:border-[#10B981] dark:text-[#04120B] font-semibold'
                              : 'bg-white dark:bg-[#122219] border-[#D7E2D8] dark:border-[#223A2C] text-[#0C1C12] dark:text-[#ECFDF4]'
                          }`}
                        >
                          {lt}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="border border-[#E2EAE3] dark:border-[#1F3528] rounded-xl bg-[#FAFDFB] dark:bg-[#122219]">
                  <button
                    type="button"
                    onClick={() => setShowLeadOptional((v) => !v)}
                    className="w-full flex items-center justify-between px-3.5 py-2.5 min-h-[40px] text-[11px] font-medium text-[#425B4B] dark:text-[#A6C0B0] cursor-pointer"
                  >
                    <span>Optional: Interested Product ({leadForm.interestedProducts}) &amp; Notes</span>
                    {showLeadOptional ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                  </button>
                  {showLeadOptional && (
                    <div className="px-3.5 pb-3.5 pt-1 grid grid-cols-1 sm:grid-cols-2 gap-3 border-t border-[#E2EAE3] dark:border-[#1F3528]">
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
                        <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Conversation Notes</label>
                        <VoiceTextField
                          value={leadForm.notes}
                          onValueChange={(val) => setLeadForm({ ...leadForm, notes: val })}
                          placeholder="e.g., Morning trial callback"
                          className={inputCls}
                        />
                      </div>
                    </div>
                  )}
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                  <span className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">
                    Just enter mobile number and tap Save — phone numbers stay masked in shared summaries.
                  </span>
                  <button
                    type="submit"
                    disabled={submitting || (!leadForm.mobileNumber.trim() && !leadForm.leadName.trim())}
                    className="w-full sm:w-auto px-6 py-3 sm:py-2.5 min-h-[46px] bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:hover:bg-[#059669] text-white dark:text-[#04120B] rounded-xl font-semibold disabled:opacity-50 cursor-pointer whitespace-nowrap transition-colors"
                  >
                    {submitting ? 'Saving...' : 'Save Collected Lead'}
                  </button>
                </div>
              </form>
            )}

            {/* 3. App Install & Recharge (<5s) */}
            {activeTab === 'recharge' && (
              <form onSubmit={handleSubmitRecharge} className="space-y-3.5">
                <div>
                  <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1.5">
                    1. Quick Recharge Amount (INR)
                  </label>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {[0, 500, 1000, 1500, 2000].map((amt) => {
                      const active = rechargeForm.rechargeAmount === amt;
                      return (
                        <button
                          key={amt}
                          type="button"
                          onClick={() =>
                            setRechargeForm({
                              ...rechargeForm,
                              rechargeAmount: amt,
                              appInstalled: true,
                              recharged: amt > 0,
                            })
                          }
                          className={`min-h-[42px] px-3 py-1.5 rounded-xl border font-mono text-xs font-semibold cursor-pointer transition-colors ${
                            active
                              ? 'bg-[#0D6E47] border-[#0D6E47] text-white dark:bg-[#10B981] dark:border-[#10B981] dark:text-[#04120B]'
                              : 'bg-white dark:bg-[#122219] border-[#D7E2D8] dark:border-[#223A2C] text-[#0C1C12] dark:text-[#ECFDF4]'
                          }`}
                        >
                          {amt === 0 ? '₹0 Install Only' : `₹${amt.toLocaleString('en-IN')}`}
                        </button>
                      );
                    })}
                    <input
                      type="number"
                      min={0}
                      value={rechargeForm.rechargeAmount}
                      onChange={(e) => {
                        const val = Math.max(0, Number(e.target.value));
                        setRechargeForm({ ...rechargeForm, rechargeAmount: val, recharged: val > 0 });
                      }}
                      className="w-24 min-h-[42px] px-2.5 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] font-mono focus:outline-none focus:border-[#0D6E47]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setRechargeForm({ ...rechargeForm, appInstalled: !rechargeForm.appInstalled })}
                    className={`min-h-[42px] px-3 py-2 rounded-xl border font-semibold cursor-pointer transition-colors ${
                      rechargeForm.appInstalled
                        ? 'bg-[#E6F4EA] dark:bg-[#13291E] border-[#0D6E47] dark:border-[#34D399] text-[#0D6E47] dark:text-[#34D399]'
                        : 'bg-white dark:bg-[#122219] border-[#D7E2D8] dark:border-[#223A2C] text-[#425B4B] dark:text-[#A6C0B0]'
                    }`}
                  >
                    {rechargeForm.appInstalled ? '✓ App Installed' : 'App Installed'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setRechargeForm({ ...rechargeForm, recharged: !rechargeForm.recharged })}
                    className={`min-h-[42px] px-3 py-2 rounded-xl border font-semibold cursor-pointer transition-colors ${
                      rechargeForm.recharged
                        ? 'bg-[#E6F4EA] dark:bg-[#13291E] border-[#0D6E47] dark:border-[#34D399] text-[#0D6E47] dark:text-[#34D399]'
                        : 'bg-white dark:bg-[#122219] border-[#D7E2D8] dark:border-[#223A2C] text-[#425B4B] dark:text-[#A6C0B0]'
                    }`}
                  >
                    {rechargeForm.recharged ? '✓ Wallet Recharged' : 'Wallet Recharged'}
                  </button>
                </div>

                <div className="border border-[#E2EAE3] dark:border-[#1F3528] rounded-xl bg-[#FAFDFB] dark:bg-[#122219]">
                  <button
                    type="button"
                    onClick={() => setShowRechargeOptional((v) => !v)}
                    className="w-full flex items-center justify-between px-3.5 py-2.5 min-h-[40px] text-[11px] font-medium text-[#425B4B] dark:text-[#A6C0B0] cursor-pointer"
                  >
                    <span>Optional: Customer Name, Mobile, Plan ({rechargeForm.planType}) &amp; Notes</span>
                    {showRechargeOptional ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                  </button>
                  {showRechargeOptional && (
                    <div className="px-3.5 pb-3.5 pt-1 space-y-3 border-t border-[#E2EAE3] dark:border-[#1F3528]">
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                        <div>
                          <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Customer Name</label>
                          <VoiceTextField
                            value={rechargeForm.customerName}
                            onValueChange={(val) => setRechargeForm({ ...rechargeForm, customerName: val })}
                            placeholder="e.g., Nandini Rao"
                            className={inputCls}
                          />
                        </div>
                        <div>
                          <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Customer Mobile</label>
                          <VoiceTextField
                            type="tel"
                            inputMode="tel"
                            voiceMode="tel"
                            value={rechargeForm.mobileNumber}
                            onValueChange={(val) => setRechargeForm({ ...rechargeForm, mobileNumber: val })}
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
                        <div>
                          <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Date</label>
                          <input
                            type="date"
                            value={rechargeForm.rechargeDate}
                            onChange={(e) => setRechargeForm({ ...rechargeForm, rechargeDate: e.target.value })}
                            className={`${inputCls} font-mono`}
                          />
                        </div>
                        <div>
                          <label className="block font-medium text-[#0D6E47] dark:text-[#34D399] mb-1">
                            Coupon Code Given (Type custom code or tap preset)
                          </label>
                          <VoiceTextField
                            value={rechargeForm.couponCodeGiven}
                            onValueChange={(val) => setRechargeForm({ ...rechargeForm, couponCodeGiven: val })}
                            placeholder="e.g. GHEE20, SUMMER50..."
                            className={`${inputCls} font-mono`}
                          />
                          <div className="flex flex-wrap gap-1 mt-1.5">
                            {['GHEE10', 'GHEE20', 'GHEE30', 'GHEE40', 'TRIAL50', 'WELCOME100', 'BTL_SPECIAL', 'NONE'].map((cpn) => (
                              <button
                                key={cpn}
                                type="button"
                                onClick={() => setRechargeForm({ ...rechargeForm, couponCodeGiven: cpn })}
                                className={`px-2 py-0.5 rounded-lg text-[10px] font-mono font-semibold cursor-pointer border ${
                                  rechargeForm.couponCodeGiven === cpn
                                    ? 'bg-[#0D6E47] text-white border-[#0D6E47]'
                                    : 'bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] border-[#D7E2D8] dark:border-[#223A2C]'
                                }`}
                              >
                                {cpn}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>
                      <VoiceTextField
                        value={rechargeForm.notes}
                        onValueChange={(val) => setRechargeForm({ ...rechargeForm, notes: val })}
                        placeholder="Notes (e.g., milk plan chosen, delivery slot requested)..."
                        className={inputCls}
                      />
                    </div>
                  )}
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full sm:w-auto px-6 py-3 sm:py-2.5 min-h-[46px] bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:hover:bg-[#059669] text-white dark:text-[#04120B] rounded-xl font-semibold disabled:opacity-50 cursor-pointer whitespace-nowrap transition-colors"
                  >
                    {submitting ? 'Saving...' : 'Save App & Recharge'}
                  </button>
                </div>
              </form>
            )}

            {/* 4. Farm Visit Coupons (<5s) */}
            {activeTab === 'coupon' && (
              <form onSubmit={handleSubmitCoupon} className="space-y-3.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                  <div>
                    <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Customer Mobile *</label>
                    <VoiceTextField
                      required
                      type="tel"
                      inputMode="tel"
                      voiceMode="tel"
                      value={couponForm.mobileNumber}
                      onValueChange={(val) => setCouponForm({ ...couponForm, mobileNumber: val })}
                      placeholder="10-digit mobile number"
                      className={`${inputCls} font-mono`}
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1.5">Coupons Given *</label>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {[1, 2, 3, 4, 5].map((cnt) => (
                        <button
                          key={cnt}
                          type="button"
                          onClick={() => setCouponForm({ ...couponForm, couponsCount: cnt })}
                          className={`min-h-[42px] px-3.5 py-1.5 rounded-xl border font-mono font-semibold cursor-pointer transition-colors ${
                            couponForm.couponsCount === cnt
                              ? 'bg-[#0D6E47] border-[#0D6E47] text-white dark:bg-[#10B981] dark:border-[#10B981] dark:text-[#04120B]'
                              : 'bg-white dark:bg-[#122219] border-[#D7E2D8] dark:border-[#223A2C] text-[#0C1C12] dark:text-[#ECFDF4]'
                          }`}
                        >
                          {cnt}
                        </button>
                      ))}
                      <input
                        type="number"
                        min={1}
                        required
                        value={couponForm.couponsCount}
                        onChange={(e) => setCouponForm({ ...couponForm, couponsCount: Math.max(1, Number(e.target.value)) })}
                        className="w-16 min-h-[42px] px-2 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] font-mono text-center focus:outline-none focus:border-[#0D6E47]"
                      />
                    </div>
                  </div>
                </div>

                <div className="border border-[#E2EAE3] dark:border-[#1F3528] rounded-xl bg-[#FAFDFB] dark:bg-[#122219]">
                  <button
                    type="button"
                    onClick={() => setShowCouponOptional((v) => !v)}
                    className="w-full flex items-center justify-between px-3.5 py-2.5 min-h-[40px] text-[11px] font-medium text-[#425B4B] dark:text-[#A6C0B0] cursor-pointer"
                  >
                    <span>Optional: Visit Date ({couponForm.preferredVisitDate}), Customer Name &amp; Notes</span>
                    {showCouponOptional ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                  </button>
                  {showCouponOptional && (
                    <div className="px-3.5 pb-3.5 pt-1 grid grid-cols-1 sm:grid-cols-3 gap-3 border-t border-[#E2EAE3] dark:border-[#1F3528]">
                      <div>
                        <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Preferred Visit Date</label>
                        <input
                          type="date"
                          value={couponForm.preferredVisitDate}
                          onChange={(e) => setCouponForm({ ...couponForm, preferredVisitDate: e.target.value })}
                          className={`${inputCls} font-mono`}
                        />
                      </div>
                      <div>
                        <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Customer Name</label>
                        <VoiceTextField
                          value={couponForm.customerName}
                          onValueChange={(val) => setCouponForm({ ...couponForm, customerName: val })}
                          placeholder="e.g., Suresh Menon"
                          className={inputCls}
                        />
                      </div>
                      <div>
                        <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Notes</label>
                        <VoiceTextField
                          value={couponForm.notes}
                          onValueChange={(val) => setCouponForm({ ...couponForm, notes: val })}
                          placeholder="Family count, slot..."
                          className={inputCls}
                        />
                      </div>
                    </div>
                  )}
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                  <span className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">
                    Customer mobile numbers are masked in shared views for privacy.
                  </span>
                  <button
                    type="submit"
                    disabled={submitting || !couponForm.mobileNumber.trim()}
                    className="w-full sm:w-auto px-6 py-3 sm:py-2.5 min-h-[46px] bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:hover:bg-[#059669] text-white dark:text-[#04120B] rounded-xl font-semibold disabled:opacity-50 cursor-pointer whitespace-nowrap transition-colors"
                  >
                    {submitting ? 'Saving...' : 'Save Farm Visit Coupon'}
                  </button>
                </div>
              </form>
            )}

            {/* 5. Upload Photos */}
            {activeTab === 'photos' && (
              <form onSubmit={handleUploadPhotos} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
                    className="w-full sm:flex-1 text-xs text-[#425B4B] dark:text-[#A6C0B0] file:mr-3 file:py-2.5 file:px-4 file:rounded-xl file:border file:border-[#D7E2D8] dark:file:border-[#223A2C] file:bg-[#F8FAF8] dark:file:bg-[#15261D] file:text-[#0C1C12] dark:file:text-[#ECFDF4] file:font-medium"
                  />
                  <button
                    type="submit"
                    disabled={submitting || photoFiles.length === 0}
                    className="w-full sm:w-auto flex items-center justify-center gap-1.5 px-6 py-3 sm:py-2.5 min-h-[46px] bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:hover:bg-[#059669] text-white dark:text-[#04120B] rounded-xl font-semibold disabled:opacity-50 cursor-pointer whitespace-nowrap transition-colors"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    {submitting ? 'Uploading...' : `Upload ${photoFiles.length || ''} Photo(s)`}
                  </button>
                </div>
              </form>
            )}

            {/* 6. New Product Testing & Customer Evaluation (3 Taps / <10s) */}
            {activeTab === 'launch-tasting' && (
              <div className="space-y-4">
                <form onSubmit={handleSubmitLaunchTasting} className="space-y-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#166534] dark:text-[#34D399]">
                    <span>
                      New Product Testing — tap test product, taste rating &amp; purchase intent (note optional).
                    </span>
                    <span className="font-mono font-semibold">
                      Your tests: {myLaunchReviewsCount} ({myLaunchSamplesCount} samples) · Team: {weekLaunchReviews.length}
                    </span>
                  </div>

                  {/* 1-Tap Test Product Selection */}
                  <div>
                    <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1.5">
                      1. Product Being Tested *
                    </label>
                    <div className="flex flex-wrap gap-1.5">
                      {launchCatalogProducts.map((p: any) => {
                        const active = launchForm.selectedProductName === p.name;
                        return (
                          <button
                            key={p.id || p.name}
                            type="button"
                            onClick={() =>
                              setLaunchForm({
                                ...launchForm,
                                selectedProductName: p.name,
                                productCategory: p.category || 'Upcoming Launch',
                              })
                            }
                            className={`min-h-[40px] px-3 py-1.5 rounded-xl border text-xs font-medium cursor-pointer transition-colors ${
                              active
                                ? 'bg-[#0D6E47] border-[#0D6E47] text-white dark:bg-[#10B981] dark:border-[#10B981] dark:text-[#04120B] font-semibold'
                                : 'bg-white dark:bg-[#122219] border-[#D7E2D8] dark:border-[#223A2C] text-[#0C1C12] dark:text-[#ECFDF4]'
                            }`}
                          >
                            {p.name}
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        onClick={() =>
                          setLaunchForm({
                            ...launchForm,
                            selectedProductName: '__CUSTOM__',
                            productCategory: 'Upcoming Launch',
                          })
                        }
                        className={`min-h-[40px] px-3 py-1.5 rounded-xl border text-xs font-medium cursor-pointer transition-colors ${
                          launchForm.selectedProductName === '__CUSTOM__'
                            ? 'bg-[#0D6E47] border-[#0D6E47] text-white dark:bg-[#10B981] dark:border-[#10B981] dark:text-[#04120B] font-semibold'
                            : 'bg-white dark:bg-[#122219] border-[#D7E2D8] dark:border-[#223A2C] text-[#0C1C12] dark:text-[#ECFDF4]'
                        }`}
                      >
                        + Other / New Test Product
                      </button>
                    </div>
                    {launchForm.selectedProductName === '__CUSTOM__' && (
                      <VoiceTextField
                        required
                        wrapperClassName="mt-2"
                        value={launchForm.customProductName}
                        onValueChange={(val) => setLaunchForm({ ...launchForm, customProductName: val })}
                        placeholder="Enter test product name *"
                        className={inputCls}
                      />
                    )}
                  </div>

                  {/* 1-Tap Stars & Samples Tested */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1.5">
                        2. Taste &amp; Quality Rating (1–5 ★) *
                      </label>
                      <div className="flex items-center gap-1 min-h-[44px] px-3 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219]">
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
                            className="p-1.5 cursor-pointer"
                          >
                            <Star
                              className={`w-6 h-6 ${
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
                      <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1.5">
                        Samples Tested
                      </label>
                      <div className="flex items-center gap-1.5">
                        {[1, 2, 3, 5].map((cnt) => (
                          <button
                            key={cnt}
                            type="button"
                            onClick={() => setLaunchForm({ ...launchForm, samplesGiven: cnt })}
                            className={`min-h-[44px] flex-1 px-2 py-2 rounded-xl border font-mono font-semibold cursor-pointer transition-colors ${
                              launchForm.samplesGiven === cnt
                                ? 'bg-[#0D6E47] border-[#0D6E47] text-white dark:bg-[#10B981] dark:border-[#10B981] dark:text-[#04120B]'
                                : 'bg-white dark:bg-[#122219] border-[#D7E2D8] dark:border-[#223A2C] text-[#0C1C12] dark:text-[#ECFDF4]'
                            }`}
                          >
                            {cnt}
                          </button>
                        ))}
                        <input
                          type="number"
                          min={1}
                          max={500}
                          value={launchForm.samplesGiven}
                          onChange={(e) =>
                            setLaunchForm({ ...launchForm, samplesGiven: Math.max(1, Number(e.target.value)) })
                          }
                          className="w-16 min-h-[44px] px-2 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] font-mono text-center focus:outline-none focus:border-[#0D6E47]"
                        />
                      </div>
                    </div>
                  </div>

                  {/* 1-Tap Purchase Intent & Price Reaction */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1.5">
                        3. Will Customer Buy on Launch?
                      </label>
                      <div className="grid grid-cols-3 gap-1.5">
                        {(['Will Buy', 'Maybe', 'Not Interested'] as LaunchPurchaseIntent[]).map((intent) => (
                          <button
                            key={intent}
                            type="button"
                            onClick={() => setLaunchForm({ ...launchForm, purchaseIntent: intent })}
                            className={`min-h-[42px] px-2 py-2 rounded-xl border text-[11px] font-semibold cursor-pointer transition-colors ${
                              launchForm.purchaseIntent === intent
                                ? 'bg-[#0D6E47] border-[#0D6E47] text-white dark:bg-[#10B981] dark:border-[#10B981] dark:text-[#04120B]'
                                : 'bg-white dark:bg-[#122219] border-[#D7E2D8] dark:border-[#223A2C] text-[#0C1C12] dark:text-[#ECFDF4]'
                            }`}
                          >
                            {intent}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div>
                      <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1.5">
                        Price Reaction
                      </label>
                      <div className="grid grid-cols-3 gap-1.5">
                        {(['Value Deal', 'Worth It', 'Slightly Expensive'] as LaunchPriceFeedback[]).map((pf) => (
                          <button
                            key={pf}
                            type="button"
                            onClick={() => setLaunchForm({ ...launchForm, priceFeedback: pf })}
                            className={`min-h-[42px] px-2 py-2 rounded-xl border text-[11px] font-semibold cursor-pointer transition-colors ${
                              launchForm.priceFeedback === pf
                                ? 'bg-[#0D6E47] border-[#0D6E47] text-white dark:bg-[#10B981] dark:border-[#10B981] dark:text-[#04120B]'
                                : 'bg-white dark:bg-[#122219] border-[#D7E2D8] dark:border-[#223A2C] text-[#0C1C12] dark:text-[#ECFDF4]'
                            }`}
                          >
                            {pf === 'Slightly Expensive' ? 'Expensive' : pf}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* 1-Tap Quick Testing Reaction Chips + Voice Note */}
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <label className="font-medium text-[#0C1C12] dark:text-[#ECFDF4]">
                        Quick Testing Notes (optional — tap tags, speak, or leave blank)
                      </label>
                      <button
                        type="button"
                        onClick={toggleLaunchVoiceInput}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 min-h-[34px] rounded-lg border text-[11px] font-medium cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                          recordingLaunch
                            ? 'border-[#DC2626] bg-[#FEF2F2] text-[#B91C1C]'
                            : 'border-[#D7E2D8] dark:border-[#223A2C] text-[#0C1C12] dark:text-[#ECFDF4] hover:bg-[#F3F6F3] dark:hover:bg-[#15261D]'
                        }`}
                      >
                        {recordingLaunch ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                        {recordingLaunch ? 'Stop Voice' : 'Voice Note'}
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1.5 mb-2">
                      {[
                        'Rich & creamy taste',
                        'Great natural flavor',
                        'Good sweetness balance',
                        'Kids loved it',
                        'Needs less sweetness',
                        'Packaging looks premium',
                        'Will buy regularly',
                      ].map((tag) => {
                        const active = launchForm.reviewText.includes(tag);
                        return (
                          <button
                            key={tag}
                            type="button"
                            onClick={() =>
                              setLaunchForm((p) => ({
                                ...p,
                                reviewText: active
                                  ? p.reviewText.replace(tag, '').replace(/^[,\s]+|[,\s]+$/g, '').trim()
                                  : p.reviewText.trim()
                                  ? `${p.reviewText.trim()}, ${tag}`
                                  : tag,
                              }))
                            }
                            className={`min-h-[36px] px-2.5 py-1 rounded-lg border text-[11px] font-medium cursor-pointer transition-colors ${
                              active
                                ? 'bg-[#0D6E47] text-white border-[#0D6E47] dark:bg-[#10B981] dark:text-[#04120B] dark:border-[#10B981]'
                                : 'bg-white dark:bg-[#122219] border-[#D7E2D8] dark:border-[#223A2C] text-[#0C1C12] dark:text-[#ECFDF4]'
                            }`}
                          >
                            {tag}
                          </button>
                        );
                      })}
                    </div>
                    <input
                      data-has-voice="true"
                      value={launchForm.reviewText}
                      onChange={(e) => setLaunchForm({ ...launchForm, reviewText: e.target.value })}
                      placeholder="Optional customer testing note (auto-saved from rating & intent if left blank)"
                      className={inputCls}
                    />
                  </div>

                  {/* Collapsible Optional Customer / Batch / Aroma / Packaging / Expected Price */}
                  <div className="border border-[#E2EAE3] dark:border-[#1F3528] rounded-xl bg-[#FAFDFB] dark:bg-[#122219]">
                    <button
                      type="button"
                      onClick={() => setShowLaunchOptional((v) => !v)}
                      className="w-full flex items-center justify-between px-3.5 py-2.5 min-h-[40px] text-[11px] font-medium text-[#425B4B] dark:text-[#A6C0B0] cursor-pointer"
                    >
                      <span>Optional: Customer Contact, Batch, Aroma &amp; Packaging Scores</span>
                      {showLaunchOptional ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                    </button>
                    {showLaunchOptional && (
                      <div className="px-3.5 pb-3.5 pt-1 space-y-3 border-t border-[#E2EAE3] dark:border-[#1F3528]">
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                          <div>
                            <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Customer Name</label>
                            <VoiceTextField
                              value={launchForm.customerName}
                              onValueChange={(val) => setLaunchForm({ ...launchForm, customerName: val })}
                              placeholder="e.g., Kavya Reddy"
                              className={inputCls}
                            />
                          </div>
                          <div>
                            <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Customer Mobile</label>
                            <VoiceTextField
                              type="tel"
                              inputMode="tel"
                              voiceMode="tel"
                              value={launchForm.mobileNumber}
                              onValueChange={(val) => setLaunchForm({ ...launchForm, mobileNumber: val })}
                              placeholder="For launch alert"
                              className={`${inputCls} font-mono`}
                            />
                          </div>
                          <div>
                            <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Batch / Variant</label>
                            <VoiceTextField
                              value={launchForm.batchCode}
                              onValueChange={(val) => setLaunchForm({ ...launchForm, batchCode: val })}
                              placeholder="e.g., Batch B2"
                              className={inputCls}
                            />
                          </div>
                          <div>
                            <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Fair Price (INR)</label>
                            <VoiceTextField
                              type="number"
                              min={0}
                              voiceMode="number"
                              value={launchForm.expectedPriceInr}
                              onValueChange={(val) => setLaunchForm({ ...launchForm, expectedPriceInr: val })}
                              placeholder="e.g., 65"
                              className={`${inputCls} font-mono`}
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">
                              Aroma &amp; Texture (1–5 ★)
                            </label>
                            <div className="flex items-center gap-1 min-h-[42px] px-3 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#0F1C15]">
                              {[1, 2, 3, 4, 5].map((star) => (
                                <button
                                  key={star}
                                  type="button"
                                  onClick={() =>
                                    setLaunchForm((p) => ({
                                      ...p,
                                      aromaTextureRating: p.aromaTextureRating === star ? 0 : star,
                                    }))
                                  }
                                  aria-label={`Aroma texture ${star} stars`}
                                  className="p-1 cursor-pointer"
                                >
                                  <Star
                                    className={`w-5 h-5 ${
                                      star <= launchForm.aromaTextureRating
                                        ? 'fill-[#F59E0B] text-[#F59E0B]'
                                        : 'text-[#CBD5E1] dark:text-[#334155]'
                                    }`}
                                  />
                                </button>
                              ))}
                              <span className="ml-auto font-mono text-[11px] text-[#617869] dark:text-[#7C9887]">
                                {launchForm.aromaTextureRating > 0 ? `${launchForm.aromaTextureRating}/5` : 'Optional'}
                              </span>
                            </div>
                          </div>
                          <div>
                            <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">
                              Packaging Impression (1–5 ★)
                            </label>
                            <div className="flex items-center gap-1 min-h-[42px] px-3 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#0F1C15]">
                              {[1, 2, 3, 4, 5].map((star) => (
                                <button
                                  key={star}
                                  type="button"
                                  onClick={() =>
                                    setLaunchForm((p) => ({
                                      ...p,
                                      packagingRating: p.packagingRating === star ? 0 : star,
                                    }))
                                  }
                                  aria-label={`Packaging ${star} stars`}
                                  className="p-1 cursor-pointer"
                                >
                                  <Star
                                    className={`w-5 h-5 ${
                                      star <= launchForm.packagingRating
                                        ? 'fill-[#F59E0B] text-[#F59E0B]'
                                        : 'text-[#CBD5E1] dark:text-[#334155]'
                                    }`}
                                  />
                                </button>
                              ))}
                              <span className="ml-auto font-mono text-[11px] text-[#617869] dark:text-[#7C9887]">
                                {launchForm.packagingRating > 0 ? `${launchForm.packagingRating}/5` : 'Optional'}
                              </span>
                            </div>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                    <span className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">
                      Syncs live to Executive &amp; Leadership New Product Testing insights.
                    </span>
                    <button
                      type="submit"
                      disabled={
                        submitting ||
                        (launchForm.selectedProductName === '__CUSTOM__' && !launchForm.customProductName.trim())
                      }
                      className="w-full sm:w-auto px-6 py-3 sm:py-2.5 min-h-[46px] bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:hover:bg-[#059669] text-white dark:text-[#04120B] rounded-xl font-semibold disabled:opacity-50 cursor-pointer whitespace-nowrap transition-colors"
                    >
                      {submitting ? 'Saving...' : 'Save Product Test'}
                    </button>
                  </div>
                </form>

                {weekLaunchReviews.length > 0 && (() => {
                  const displayedLogs = launchLogFilter === 'mine' ? myLaunchReviews : weekLaunchReviews;
                  return (
                    <div className="pt-4 border-t border-[#D7E2D8] dark:border-[#1F3528] space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                          New Product Testing Logs This Week ({displayedLogs.length})
                        </div>
                        <div className="inline-flex items-center p-0.5 rounded-lg bg-[#F3F6F3] dark:bg-[#122219] border border-[#D7E2D8] dark:border-[#1F3528]">
                          <button
                            type="button"
                            onClick={() => setLaunchLogFilter('mine')}
                            className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer whitespace-nowrap transition-colors ${
                              launchLogFilter === 'mine'
                                ? 'bg-[#0D6E47] dark:bg-[#10B981] text-white dark:text-[#04120B]'
                                : 'text-[#425B4B] dark:text-[#A6C0B0]'
                            }`}
                          >
                            My Tests ({myLaunchReviewsCount})
                          </button>
                          <button
                            type="button"
                            onClick={() => setLaunchLogFilter('all')}
                            className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer whitespace-nowrap transition-colors ${
                              launchLogFilter === 'all'
                                ? 'bg-[#0D6E47] dark:bg-[#10B981] text-white dark:text-[#04120B]'
                                : 'text-[#425B4B] dark:text-[#A6C0B0]'
                            }`}
                          >
                            All Team ({weekLaunchReviews.length})
                          </button>
                        </div>
                      </div>
                      {displayedLogs.length === 0 ? (
                        <div className="p-4 rounded-xl border border-[#E2EAE3] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219] text-[11px] text-[#617869] dark:text-[#7C9887]">
                          You haven&apos;t logged a product test yet this week — submit your first customer tasting above.
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                          {displayedLogs.slice(0, 8).map((rev) => (
                            <div
                              key={rev.id}
                              className="p-3 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219] space-y-1.5"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-semibold text-[#0C1C12] dark:text-[#ECFDF4] truncate">
                                  {rev.productName}
                                  {rev.batchCode ? ` · ${rev.batchCode}` : ''}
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
                                  {rev.priceFeedback ? ` · ${rev.priceFeedback === 'Slightly Expensive' ? 'Expensive' : rev.priceFeedback}` : ''}
                                </span>
                                <span>
                                  {rev.recordedByName} · {rev.reviewDate}
                                </span>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>
            )}
          </>
        )}
          </div>
        )}
      </div>

      {/* Collapsible Weekly Stats & Targets (Collapsed by default so mobile stays focused) */}
      <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl overflow-hidden text-xs">
        <button
          type="button"
          onClick={() => setShowMyProgress((v) => !v)}
          className="w-full px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 text-left cursor-pointer hover:bg-[#FAFDFB] dark:hover:bg-[#122219] transition-colors"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <Target className="w-4 h-4 text-[#0D6E47] dark:text-[#34D399] shrink-0" />
            <div className="min-w-0">
              <div className="font-semibold text-[#0C1C12] dark:text-[#ECFDF4] truncate">
                My Weekly Progress &amp; Targets
              </div>
              <div className="text-[11px] text-[#617869] dark:text-[#7C9887] font-mono truncate">
                {myFeedbackCount} fb · {myLeadsCount} leads · INR {mySalesInr.toLocaleString('en-IN')} sales · {myCouponsCount} coupons
              </div>
            </div>
          </div>
          {showMyProgress ? (
            <ChevronUp className="w-4 h-4 text-[#617869] shrink-0" />
          ) : (
            <ChevronDown className="w-4 h-4 text-[#617869] shrink-0" />
          )}
        </button>

        {showMyProgress && (
          <div className="border-t border-[#D7E2D8] dark:border-[#1F3528] p-4 sm:p-5 space-y-5">
            {/* Personal Summary Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {personalCards.map((c) => (
                <div
                  key={c.label}
                  className="p-3.5 rounded-xl border border-[#E2EAE3] dark:border-[#1B3124] bg-[#FAFDFB] dark:bg-[#122219] flex flex-col justify-between"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-[#425B4B] dark:text-[#A6C0B0]">{c.label}</span>
                    {c.onClick && c.actionLabel && (
                      <button
                        type="button"
                        onClick={c.onClick}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0D6E47] dark:text-[#34D399] hover:underline cursor-pointer"
                      >
                        <span>{c.actionLabel}</span>
                        <ArrowUpRight className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                  <div className="mt-1 font-display text-lg font-bold font-mono tabular-nums text-[#0C1C12] dark:text-[#ECFDF4]">
                    {c.value}
                  </div>
                  <span className="mt-0.5 text-[11px] text-[#617869] dark:text-[#7C9887]">{c.sub}</span>
                </div>
              ))}
            </div>

            {/* Assigned Team Targets */}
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
                <div className="space-y-3 pt-2 border-t border-[#E2EAE3] dark:border-[#1B3124]">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="text-xs font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
                      Assigned Team Targets ({targetProgress.cadence}) — {targetProgress.metCount}/{targetProgress.activeKpiCount} met ({targetProgress.overallPct}%)
                    </div>
                    <div className="w-full sm:w-40 bg-[#F3F6F3] dark:bg-[#15261D] rounded-full h-2 overflow-hidden border border-[#D7E2D8] dark:border-[#1F3528]">
                      <div
                        className="bg-[#0D6E47] dark:bg-[#10B981] h-full rounded-full transition-all duration-500"
                        style={{ width: `${targetProgress.overallBarPct}%` }}
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {targetProgress.kpis.map((kpi) => (
                      <div key={kpi.key} className="space-y-1">
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="font-medium text-[#0C1C12] dark:text-[#ECFDF4]">{kpi.label}</span>
                          <span className="font-mono font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
                            {kpi.unit === 'inr' ? `₹${kpi.achieved.toLocaleString('en-IN')}` : kpi.achieved} /{' '}
                            {kpi.unit === 'inr' ? `₹${kpi.target.toLocaleString('en-IN')}` : kpi.target} ({kpi.pct}%)
                          </span>
                        </div>
                        <div className="w-full bg-[#EAF0EA] dark:bg-[#15261D] rounded-full h-1.5 overflow-hidden">
                          <div
                            className={`h-full rounded-full ${kpi.pct >= 100 ? 'bg-[#0D6E47] dark:bg-[#10B981]' : 'bg-[#D97706]'}`}
                            style={{ width: `${kpi.barPct}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })()}

            {/* Compact Coaching Standing */}
            {coachingReport && (
              <div className="pt-3 border-t border-[#E2EAE3] dark:border-[#1B3124] flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-[11px]">
                  <span className="px-2 py-0.5 rounded-md bg-[#0D6E47] text-white font-semibold">
                    {coachingReport.bandLabel}
                  </span>
                  <span className="font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                    Rank #{coachingReport.member.rank}/{coachingReport.member.totalMembers}
                  </span>
                  <span className="text-[#425B4B] dark:text-[#A6C0B0] truncate">{coachingReport.headline}</span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onNavigate('leadership-board', 'instructions')}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0D6E47] text-white text-[11px] font-semibold cursor-pointer"
                  >
                    <TrendingUp className="w-3 h-3" />
                    Coaching
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('leadership-board', 'rankings')}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#D7E2D8] dark:border-[#223A2C] text-[11px] font-semibold text-[#0C1C12] dark:text-[#ECFDF4] cursor-pointer"
                  >
                    <Trophy className="w-3 h-3 text-[#D97706]" />
                    Ranks
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
