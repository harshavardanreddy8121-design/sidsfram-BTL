import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  CalendarDays,
  Camera,
  CheckCircle2,
  IndianRupee,
  MessageSquare,
  RefreshCw,
  Smartphone,
  Sparkles,
  Ticket,
  Upload,
  Users,
} from 'lucide-react';
import { SIDS_FARM_PRODUCTS } from '../data/sidsFarmCatalog';
import { apiFetch } from '../lib/api';
import { compressImageFile } from '../lib/exportUtils';
import {
  createAppRechargeFs,
  createFarmVisitCouponFs,
  createFeedbackFs,
  createSaleFs,
  getDashboardData,
  saveUploadedMediaFs,
  subscribeDashboardData,
} from '../lib/firestoreStore';
import { getTodayIsoLocal } from '../lib/weekUtils';
import { BtlEvent, DbUser, NavPage, TravelTripItem } from '../types';
import { TravelAllowanceLedger, TravelEventLauncherPanel } from './TravelRideTracker';

interface InternDashboardViewProps {
  currentUser: DbUser;
  onNavigate: (page: NavPage, eventId?: string) => void;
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

export const InternDashboardView: React.FC<InternDashboardViewProps> = ({ currentUser, onNavigate }) => {
  const [data, setData] = useState<any>(null);
  const [weekEvents, setWeekEvents] = useState<BtlEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'feedback' | 'sales' | 'recharge' | 'coupon' | 'photos'>('feedback');
  const [submitting, setSubmitting] = useState(false);
  const entrySectionRef = useRef<HTMLDivElement | null>(null);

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
    productName: SIDS_FARM_PRODUCTS[0].name,
    productCategory: SIDS_FARM_PRODUCTS[0].category,
    recordType: 'promotional_sale' as 'sampling' | 'promotional_sale' | 'confirmed_order',
    unitsSold: 10,
    unitPrice: SIDS_FARM_PRODUCTS[0].priceInr,
    purchasersCount: 8,
    salesDate: todayIso,
  });

  // 3. App Install & Recharge Form
  const [rechargeForm, setRechargeForm] = useState({
    eventId: '',
    customerName: '',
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

  const assignedEvents = useMemo(() => {
    const allScheduled: BtlEvent[] = data?.scheduledEvents || data?.weekEvents || data?.recentEvents || [];
    return allScheduled.filter((ev) => isEventAssignedToUser(ev, currentUser));
  }, [data, currentUser]);

  const selectEventForEntry = (eventId: string) => {
    setFbForm((p) => ({ ...p, eventId }));
    setSaleForm((p) => ({ ...p, eventId }));
    setRechargeForm((p) => ({ ...p, eventId }));
    setCouponForm((p) => ({ ...p, eventId }));
    setPhotoForm((p) => ({ ...p, eventId }));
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
      setRechargeForm((p) => (p.eventId && validIds.has(p.eventId) ? p : { ...p, eventId: defaultId }));
      setCouponForm((p) => (p.eventId && validIds.has(p.eventId) ? p : { ...p, eventId: defaultId }));
      setPhotoForm((p) => (p.eventId && validIds.has(p.eventId) ? p : { ...p, eventId: defaultId }));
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
      setSuccessMsg('Sales entry saved.');
      await loadWorkspace();
    } catch (err: any) {
      setError(err.message || 'Failed to save sales entry.');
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
      const formData = new FormData();
      formData.append('eventName', ev.name);
      formData.append('eventCategory', ev.category);
      formData.append('venueName', ev.venueName || ev.location);
      formData.append('category', photoForm.category);
      formData.append('runAiAnalysis', 'true');
      for (const file of photoFiles) {
        const compressed = await compressImageFile(file);
        formData.append('files', compressed);
      }
      const uploaded = await apiFetch<{ files: any[] }>('/api/media/upload', { method: 'POST', body: formData });
      await saveUploadedMediaFs(
        currentUser,
        ev,
        (uploaded.files || []).map((f: any) => ({ ...f, eventDay: photoForm.eventDay }))
      );
      setPhotoFiles([]);
      setSuccessMsg(`${uploaded.files?.length || photoFiles.length} photo(s) uploaded for ${ev.name}.`);
      await loadWorkspace();
    } catch (err: any) {
      setError(err.message || 'Photo upload failed.');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading || !data) {
    return (
      <div className="space-y-4">
        <div className="h-24 bg-white border border-[#E2EAE3] rounded-xl animate-pulse" />
        <div className="h-72 bg-white border border-[#E2EAE3] rounded-xl animate-pulse" />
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
      value: `${myFeedbackCount} feedback`,
      sub: `Sales INR ${mySalesInr.toLocaleString('en-IN')} · ${myCouponsCount} coupons`,
    },
    {
      label: 'My Travel Allowance (₹4/km)',
      value: `INR ${myTravelInr.toFixed(2)}`,
      sub: `${myTravelKm.toFixed(2)} km across ${myCompletedTrips.length} completed trip(s)`,
    },
  ];

  const tabs = [
    { id: 'feedback', label: 'Customer Feedback', icon: MessageSquare },
    { id: 'sales', label: 'Sales Entry', icon: IndianRupee },
    { id: 'recharge', label: 'App Install & Recharge', icon: Smartphone },
    { id: 'coupon', label: 'Farm Visit Coupons', icon: Ticket },
    { id: 'photos', label: 'Upload Photos', icon: Camera },
  ] as const;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-white border border-[#E2EAE3] rounded-xl p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-3.5 sm:gap-4">
        <div>
          <div className="text-xs font-medium text-[#166534]">
            Field Workspace · {currentUser.name}
          </div>
          <h2 className="text-base sm:text-lg font-semibold text-[#111C14] mt-0.5">
            Current Week ({data.activeWeek.weekKey}): {data.activeWeek.label}
          </h2>
        </div>
        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={loadWorkspace}
            className="flex items-center justify-center gap-1.5 px-3 py-2 min-h-[40px] sm:min-h-0 border border-[#E2EAE3] rounded-lg text-xs font-medium text-[#111C14] hover:bg-[#F3F7F4] cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => onNavigate('archive')}
            className="flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[40px] sm:min-h-0 border border-[#166534] text-[#166534] rounded-lg text-xs font-medium hover:bg-[#F0F7F2] cursor-pointer whitespace-nowrap truncate"
          >
            <Archive className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Past Weeks ({data.pastWeeksCount || 0})</span>
          </button>
        </div>
      </div>

      {/* 3 Simple Personal Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        {personalCards.map((c) => (
          <div key={c.label} className="bg-white border border-[#E2EAE3] rounded-xl p-4 flex flex-col justify-between">
            <span className="text-xs font-medium text-[#526658]">{c.label}</span>
            <div className="mt-1.5 text-xl font-bold font-mono tabular-nums text-[#111C14]">{c.value}</div>
            <span className="mt-1 text-[11px] text-[#6B7F71]">{c.sub}</span>
          </div>
        ))}
      </div>

      {/* Start to Event GPS + Google Maps Travel Tracker */}
      <TravelEventLauncherPanel
        currentUser={currentUser}
        events={assignedEvents.length > 0 ? assignedEvents : weekEvents}
        trips={allTrips}
        onNavigate={onNavigate}
      />

      {successMsg && (
        <div className="p-3 bg-[#F0F7F2] border border-[#BBF7D0] rounded-lg text-xs text-[#166534] flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}
      {error && (
        <div className="p-3 bg-[#FEF2F2] border border-[#FECACA] rounded-lg text-xs text-[#991B1B]">{error}</div>
      )}

      {/* Quick Field Data Entry */}
      <div ref={entrySectionRef} className="bg-white border border-[#E2EAE3] rounded-xl p-4 sm:p-5 space-y-5 text-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#E2EAE3] pb-4">
          <h3 className="text-sm font-semibold text-[#111C14]">Quick Field Entry</h3>
          <div className="flex items-center gap-1 p-1 bg-[#F3F7F4] border border-[#E2EAE3] rounded-lg overflow-x-auto max-w-full">
            {tabs.map((t) => {
              const Icon = t.icon;
              const active = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTab(t.id)}
                  className={`flex items-center gap-1.5 px-3 py-2 sm:py-1.5 min-h-[40px] sm:min-h-0 rounded-md font-medium cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                    active ? 'bg-[#166534] text-white' : 'text-[#526658] hover:text-[#111C14]'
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
          <div className="p-6 bg-[#F8FAF8] border border-[#E2EAE3] rounded-lg text-center">
            <span className="font-medium text-[#111C14]">No active events scheduled for this week yet</span>
          </div>
        ) : (
          <>
            {/* 1. Customer Feedback */}
            {activeTab === 'feedback' && (
              <form onSubmit={handleSubmitFeedback} className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-medium text-[#111C14] mb-1">Event *</label>
                    <select
                      required
                      value={fbForm.eventId}
                      onChange={(e) => setFbForm({ ...fbForm, eventId: e.target.value })}
                      className="w-full min-h-[40px] px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white"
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
                    <label className="block font-medium text-[#111C14] mb-1">Product *</label>
                    <select
                      value={fbForm.product}
                      onChange={(e) => setFbForm({ ...fbForm, product: e.target.value })}
                      className="w-full min-h-[40px] px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white"
                    >
                      {SIDS_FARM_PRODUCTS.map((p) => (
                        <option key={p.name} value={p.name}>{p.name}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium text-[#111C14] mb-1">Customer Name (optional)</label>
                    <input
                      value={fbForm.customerName}
                      onChange={(e) => setFbForm({ ...fbForm, customerName: e.target.value })}
                      placeholder="e.g., Ananya Sharma"
                      className="w-full min-h-[40px] px-3 py-2 border border-[#E2EAE3] rounded-lg"
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="font-medium text-[#111C14]">Customer Feedback *</label>
                    <button
                      type="button"
                      onClick={handleClassifyFb}
                      disabled={classifyingFb || !fbForm.feedbackText.trim()}
                      className="flex items-center gap-1 px-2.5 py-1 border border-[#166534] text-[#166534] rounded-md font-medium hover:bg-[#F0F7F2] disabled:opacity-50 cursor-pointer"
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
                    className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-medium text-[#111C14] mb-1">Category</label>
                    <select
                      value={fbForm.category}
                      onChange={(e) => setFbForm({ ...fbForm, category: e.target.value })}
                      className="w-full min-h-[40px] px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white"
                    >
                      {FEEDBACK_CATEGORIES.map((c) => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium text-[#111C14] mb-1">Sentiment</label>
                    <select
                      value={fbForm.sentiment}
                      onChange={(e) => setFbForm({ ...fbForm, sentiment: e.target.value as any })}
                      className="w-full min-h-[40px] px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white"
                    >
                      <option value="Positive">Positive</option>
                      <option value="Neutral">Neutral</option>
                      <option value="Negative">Negative</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium text-[#111C14] mb-1">Severity</label>
                    <select
                      value={fbForm.severity}
                      onChange={(e) => setFbForm({ ...fbForm, severity: e.target.value as any })}
                      className="w-full min-h-[40px] px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white"
                    >
                      <option value="Low">Low</option>
                      <option value="Medium">Medium</option>
                      <option value="High">High</option>
                      <option value="Critical">Critical</option>
                    </select>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                  <div className="flex flex-wrap items-center gap-4">
                    <label className="flex items-center gap-1.5 cursor-pointer min-h-[36px] sm:min-h-0">
                      <input
                        type="checkbox"
                        checked={fbForm.followUpRequired}
                        onChange={(e) => setFbForm({ ...fbForm, followUpRequired: e.target.checked })}
                        className="accent-[#166534] w-4 h-4 sm:w-auto sm:h-auto"
                      />
                      Follow-up required
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer min-h-[36px] sm:min-h-0">
                      <input
                        type="checkbox"
                        checked={fbForm.contactConsent}
                        onChange={(e) => setFbForm({ ...fbForm, contactConsent: e.target.checked })}
                        className="accent-[#166534] w-4 h-4 sm:w-auto sm:h-auto"
                      />
                      Customer contact consent
                    </label>
                    {fbForm.contactConsent && (
                      <input
                        value={fbForm.customerContact}
                        onChange={(e) => setFbForm({ ...fbForm, customerContact: e.target.value })}
                        placeholder="Phone / Email (private)"
                        className="w-full sm:w-auto min-h-[40px] px-3 py-2 sm:py-1.5 border border-[#E2EAE3] rounded-lg"
                      />
                    )}
                  </div>
                  <button
                    type="submit"
                    disabled={submitting || !fbForm.feedbackText.trim()}
                    className="w-full sm:w-auto px-5 py-2.5 sm:py-2 min-h-[44px] sm:min-h-0 bg-[#166534] text-white rounded-lg font-medium hover:bg-[#14532D] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                  >
                    {submitting ? 'Saving...' : 'Save Feedback'}
                  </button>
                </div>
              </form>
            )}

            {/* 2. Sales Entry */}
            {activeTab === 'sales' && (
              <form onSubmit={handleSubmitSale} className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-medium text-[#111C14] mb-1">Event *</label>
                    <select
                      required
                      value={saleForm.eventId}
                      onChange={(e) => setSaleForm({ ...saleForm, eventId: e.target.value })}
                      className="w-full min-h-[40px] px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white"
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
                    <label className="block font-medium text-[#111C14] mb-1">Product Sold *</label>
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
                      className="w-full min-h-[40px] px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white"
                    >
                      {SIDS_FARM_PRODUCTS.map((p) => (
                        <option key={p.name} value={p.name}>{p.name}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium text-[#111C14] mb-1">Sale Type</label>
                    <select
                      value={saleForm.recordType}
                      onChange={(e) => setSaleForm({ ...saleForm, recordType: e.target.value as any })}
                      className="w-full min-h-[40px] px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white"
                    >
                      <option value="promotional_sale">Promotional Sale</option>
                      <option value="confirmed_order">Confirmed Order</option>
                      <option value="sampling">Free Sampling (Zero Revenue)</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block font-medium text-[#111C14] mb-1">Units Sold</label>
                    <input
                      type="number"
                      min={0}
                      value={saleForm.unitsSold}
                      onChange={(e) => setSaleForm({ ...saleForm, unitsSold: Number(e.target.value) })}
                      className="w-full min-h-[40px] px-3 py-2 border border-[#E2EAE3] rounded-lg font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-[#111C14] mb-1">Unit Price (INR)</label>
                    <input
                      type="number"
                      min={0}
                      value={saleForm.unitPrice}
                      onChange={(e) => setSaleForm({ ...saleForm, unitPrice: Number(e.target.value) })}
                      className="w-full min-h-[40px] px-3 py-2 border border-[#E2EAE3] rounded-lg font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-[#111C14] mb-1">Purchasers</label>
                    <input
                      type="number"
                      min={0}
                      value={saleForm.purchasersCount}
                      onChange={(e) => setSaleForm({ ...saleForm, purchasersCount: Number(e.target.value) })}
                      className="w-full min-h-[40px] px-3 py-2 border border-[#E2EAE3] rounded-lg font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-[#111C14] mb-1">Sale Date</label>
                    <input
                      type="date"
                      value={saleForm.salesDate}
                      onChange={(e) => setSaleForm({ ...saleForm, salesDate: e.target.value })}
                      className="w-full min-h-[40px] px-3 py-2 border border-[#E2EAE3] rounded-lg font-mono"
                    />
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                  <span className="text-[#526658]">
                    Total Amount:{' '}
                    <strong className="font-mono text-[#111C14]">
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
                    className="w-full sm:w-auto px-5 py-2.5 sm:py-2 min-h-[44px] sm:min-h-0 bg-[#166534] text-white rounded-lg font-medium hover:bg-[#14532D] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                  >
                    {submitting ? 'Saving...' : 'Save Sales Entry'}
                  </button>
                </div>
              </form>
            )}

            {/* 3. App Install & Recharge */}
            {activeTab === 'recharge' && (
              <form onSubmit={handleSubmitRecharge} className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-medium text-[#111C14] mb-1">Event *</label>
                    <select
                      required
                      value={rechargeForm.eventId}
                      onChange={(e) => setRechargeForm({ ...rechargeForm, eventId: e.target.value })}
                      className="w-full min-h-[40px] px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white"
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
                    <label className="block font-medium text-[#111C14] mb-1">Customer Name (optional)</label>
                    <input
                      value={rechargeForm.customerName}
                      onChange={(e) => setRechargeForm({ ...rechargeForm, customerName: e.target.value })}
                      placeholder="e.g., Nandini Rao"
                      className="w-full min-h-[40px] px-3 py-2 border border-[#E2EAE3] rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-[#111C14] mb-1">Plan Type</label>
                    <select
                      value={rechargeForm.planType}
                      onChange={(e) => setRechargeForm({ ...rechargeForm, planType: e.target.value })}
                      className="w-full min-h-[40px] px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white"
                    >
                      {PLAN_TYPES.map((pt) => (
                        <option key={pt} value={pt}>{pt}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                  <div>
                    <label className="block font-medium text-[#111C14] mb-1">Recharge Amount (INR)</label>
                    <input
                      type="number"
                      min={0}
                      value={rechargeForm.rechargeAmount}
                      onChange={(e) => setRechargeForm({ ...rechargeForm, rechargeAmount: Number(e.target.value) })}
                      className="w-full min-h-[40px] px-3 py-2 border border-[#E2EAE3] rounded-lg font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-[#111C14] mb-1">Date</label>
                    <input
                      type="date"
                      value={rechargeForm.rechargeDate}
                      onChange={(e) => setRechargeForm({ ...rechargeForm, rechargeDate: e.target.value })}
                      className="w-full min-h-[40px] px-3 py-2 border border-[#E2EAE3] rounded-lg font-mono"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-4 py-2">
                    <label className="flex items-center gap-1.5 cursor-pointer font-medium text-[#111C14]">
                      <input
                        type="checkbox"
                        checked={rechargeForm.appInstalled}
                        onChange={(e) => setRechargeForm({ ...rechargeForm, appInstalled: e.target.checked })}
                        className="accent-[#166534]"
                      />
                      App Installed
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer font-medium text-[#111C14]">
                      <input
                        type="checkbox"
                        checked={rechargeForm.recharged}
                        onChange={(e) => setRechargeForm({ ...rechargeForm, recharged: e.target.checked })}
                        className="accent-[#166534]"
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
                    className="flex-1 min-h-[40px] px-3 py-2 border border-[#E2EAE3] rounded-lg"
                  />
                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full sm:w-auto px-5 py-2.5 sm:py-2 min-h-[44px] sm:min-h-0 bg-[#166534] text-white rounded-lg font-medium hover:bg-[#14532D] disabled:opacity-50 cursor-pointer whitespace-nowrap"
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
                    <label className="block font-medium text-[#111C14] mb-1">Event *</label>
                    <select
                      required
                      value={couponForm.eventId}
                      onChange={(e) => setCouponForm({ ...couponForm, eventId: e.target.value })}
                      className="w-full min-h-[40px] px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white"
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
                    <label className="block font-medium text-[#111C14] mb-1">Customer Mobile *</label>
                    <input
                      required
                      type="tel"
                      value={couponForm.mobileNumber}
                      onChange={(e) => setCouponForm({ ...couponForm, mobileNumber: e.target.value })}
                      placeholder="10-digit mobile number"
                      className="w-full min-h-[40px] px-3 py-2 border border-[#E2EAE3] rounded-lg font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-[#111C14] mb-1">Coupons Given *</label>
                    <input
                      type="number"
                      min={1}
                      required
                      value={couponForm.couponsCount}
                      onChange={(e) => setCouponForm({ ...couponForm, couponsCount: Math.max(1, Number(e.target.value)) })}
                      className="w-full min-h-[40px] px-3 py-2 border border-[#E2EAE3] rounded-lg font-mono"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-medium text-[#111C14] mb-1">Preferred Visit Date *</label>
                    <input
                      type="date"
                      required
                      value={couponForm.preferredVisitDate}
                      onChange={(e) => setCouponForm({ ...couponForm, preferredVisitDate: e.target.value })}
                      className="w-full min-h-[40px] px-3 py-2 border border-[#E2EAE3] rounded-lg font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-[#111C14] mb-1">Customer Name (optional)</label>
                    <input
                      value={couponForm.customerName}
                      onChange={(e) => setCouponForm({ ...couponForm, customerName: e.target.value })}
                      placeholder="e.g., Suresh Menon"
                      className="w-full min-h-[40px] px-3 py-2 border border-[#E2EAE3] rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-[#111C14] mb-1">Notes</label>
                    <input
                      value={couponForm.notes}
                      onChange={(e) => setCouponForm({ ...couponForm, notes: e.target.value })}
                      placeholder="Family count, preferred slot..."
                      className="w-full min-h-[40px] px-3 py-2 border border-[#E2EAE3] rounded-lg"
                    />
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                  <span className="text-[11px] text-[#526658]">
                    Customer mobile numbers are masked in shared views for privacy.
                  </span>
                  <button
                    type="submit"
                    disabled={submitting || !couponForm.mobileNumber.trim()}
                    className="w-full sm:w-auto px-5 py-2.5 sm:py-2 min-h-[44px] sm:min-h-0 bg-[#166534] text-white rounded-lg font-medium hover:bg-[#14532D] disabled:opacity-50 cursor-pointer whitespace-nowrap"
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
                    <label className="block font-medium text-[#111C14] mb-1">Event *</label>
                    <select
                      required
                      value={photoForm.eventId}
                      onChange={(e) => setPhotoForm({ ...photoForm, eventId: e.target.value })}
                      className="w-full min-h-[40px] px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white"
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
                    <label className="block font-medium text-[#111C14] mb-1">Photo Category</label>
                    <select
                      value={photoForm.category}
                      onChange={(e) => setPhotoForm({ ...photoForm, category: e.target.value })}
                      className="w-full min-h-[40px] px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white"
                    >
                      {PHOTO_CATEGORIES.map((c) => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium text-[#111C14] mb-1">Event Day</label>
                    <select
                      value={photoForm.eventDay}
                      onChange={(e) => setPhotoForm({ ...photoForm, eventDay: e.target.value as any })}
                      className="w-full min-h-[40px] px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white"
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
                    className="w-full sm:flex-1 text-xs file:mr-3 file:py-2 file:px-3.5 file:rounded-lg file:border file:border-[#E2EAE3] file:bg-[#F8FAF8] file:font-medium"
                  />
                  <button
                    type="submit"
                    disabled={submitting || photoFiles.length === 0}
                    className="w-full sm:w-auto flex items-center justify-center gap-1.5 px-5 py-2.5 sm:py-2 min-h-[44px] sm:min-h-0 bg-[#166534] text-white rounded-lg font-medium hover:bg-[#14532D] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    {submitting ? 'Uploading...' : `Upload ${photoFiles.length || ''} Photo(s)`}
                  </button>
                </div>
              </form>
            )}
          </>
        )}
      </div>

      {/* Assigned Events */}
      <div className="bg-white border border-[#E2EAE3] rounded-xl overflow-hidden text-xs">
        <div className="px-4 sm:px-5 py-3.5 border-b border-[#E2EAE3] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CalendarDays className="w-4 h-4 text-[#166534] shrink-0" />
            <h3 className="text-sm font-semibold text-[#111C14]">
              Your Assigned Events ({assignedEvents.length})
            </h3>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('events')}
            className="text-xs font-medium text-[#166534] hover:underline cursor-pointer self-start sm:self-auto"
          >
            View All Events
          </button>
        </div>

        {assignedEvents.length === 0 ? (
          <div className="p-5 text-[#526658]">No events assigned to you yet.</div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 p-4">
            {assignedEvents.map((ev) => (
              <div
                key={ev.id}
                className="p-4 border border-[#BBF7D0] bg-[#F8FCF9] rounded-xl flex flex-col justify-between gap-3"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-semibold text-[#166534]">
                      {formatEventLabel(ev)}
                    </span>
                    <span className="font-mono text-[11px] text-[#166534] font-medium">
                      {ev.status}
                    </span>
                  </div>
                  <div className="text-sm font-semibold text-[#111C14]">{ev.name}</div>
                  <div className="text-[#526658]">
                    {ev.location} · POC: <span className="font-medium text-[#111C14]">{ev.pocName || ev.teamLeaderName}</span>
                  </div>
                  <div className="font-mono text-[11px] text-[#526658]">
                    {ev.eventDate}
                    {ev.endDate ? ` – ${ev.endDate}` : ''}
                    {Array.isArray(ev.weekendDays) && ev.weekendDays.length > 0
                      ? ` (${ev.weekendDays.join(', ')})`
                      : ''}
                  </div>
                  {Array.isArray(ev.assignedMemberNames) && ev.assignedMemberNames.length > 0 && (
                    <div className="flex items-center gap-1.5 text-[11px] text-[#526658] pt-1">
                      <Users className="w-3.5 h-3.5 text-[#166534] shrink-0" />
                      <span className="truncate">Team: {ev.assignedMemberNames.join(', ')}</span>
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2 pt-2 border-t border-[#E2EAE3]">
                  <button
                    type="button"
                    onClick={() => selectEventForEntry(ev.id)}
                    className="flex-1 px-3 py-2 sm:py-1.5 min-h-[40px] sm:min-h-0 bg-[#166534] text-white rounded-lg font-medium hover:bg-[#14532D] cursor-pointer text-center"
                  >
                    Log Data Here
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('event-details', ev.id)}
                    className="px-3 py-2 sm:py-1.5 min-h-[40px] sm:min-h-0 border border-[#E2EAE3] bg-white text-[#111C14] rounded-lg font-medium hover:bg-[#F3F7F4] cursor-pointer"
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
