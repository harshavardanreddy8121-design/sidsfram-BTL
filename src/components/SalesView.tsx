import React, { useEffect, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { SIDS_FARM_PRODUCTS } from '../data/sidsFarmCatalog';
import {
  createAppRechargeFs,
  createFarmVisitCouponFs,
  createLeadFs,
  createSaleFs,
  createTrialFs,
  getPrivateContactsMapFs,
  getSalesAnalyticsFs,
  listAppRechargesFs,
  listEventsFs,
  listFarmVisitCouponsFs,
} from '../lib/firestoreStore';
import { getTodayIsoLocal } from '../lib/weekUtils';
import { AppRechargeItem, BtlEvent, DbUser, FarmVisitCouponItem } from '../types';
import { VoiceTextField } from './VoiceInputTools';

const PRODUCTS = SIDS_FARM_PRODUCTS.map((p) => ({
  name: p.name,
  category: p.category,
  price: p.priceInr,
}));

export const SalesView: React.FC<{ currentUser: DbUser }> = ({ currentUser }) => {
  const [data, setData] = useState<any>(null);
  const [events, setEvents] = useState<BtlEvent[]>([]);
  const [coupons, setCoupons] = useState<FarmVisitCouponItem[]>([]);
  const [recharges, setRecharges] = useState<AppRechargeItem[]>([]);
  const [activeForm, setActiveForm] = useState<'sale' | 'coupon' | 'recharge' | 'trial' | 'lead'>('sale');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [saleForm, setSaleForm] = useState({
    eventId: '',
    customerName: '',
    productName: PRODUCTS[0].name,
    productCategory: PRODUCTS[0].category,
    recordType: 'promotional_sale',
    unitsSold: 10,
    unitPrice: PRODUCTS[0].price,
    purchasersCount: 8,
    retailerOrders: 0,
    salesDate: getTodayIsoLocal(),
    salesLocation: '',
  });

  const [trialForm, setTrialForm] = useState({
    eventId: '',
    productName: PRODUCTS[0].name,
    trialsCount: 50,
    convertedCount: 20,
    trialDate: getTodayIsoLocal(),
  });

  const [leadContacts, setLeadContacts] = useState<Map<string, string>>(() => new Map());
  const [notice, setNotice] = useState<string | null>(null);

  const [leadForm, setLeadForm] = useState({
    eventId: '',
    leadName: '',
    leadType: 'Consumer Subscription',
    contactConsent: true,
    contactInfo: '',
    location: '',
    interestedProducts: 'A2 Cow Milk (500ml)',
    notes: '',
  });

  const [couponForm, setCouponForm] = useState({
    eventId: '',
    customerName: '',
    mobileNumber: '',
    couponsCount: 2,
    preferredVisitDate: getTodayIsoLocal(),
    notes: '',
  });

  const [rechargeForm, setRechargeForm] = useState({
    eventId: '',
    customerName: '',
    mobileNumber: '',
    appInstalled: true,
    recharged: true,
    rechargeAmount: 1000,
    planType: '30-Day A2 Subscription',
    rechargeDate: getTodayIsoLocal(),
    notes: '',
  });

  const loadData = async () => {
    try {
      const [sRes, evList, cpnList, rchList] = await Promise.all([
        getSalesAnalyticsFs(),
        listEventsFs({ scope: 'all', userRole: currentUser.roleName }),
        listFarmVisitCouponsFs(),
        listAppRechargesFs(),
      ]);
      setData(sRes);
      setEvents(evList);
      setCoupons(cpnList);
      setRecharges(rchList);
      if ((sRes?.leads || []).length > 0) {
        const contactsMap = await getPrivateContactsMapFs('leads', sRes.leads, currentUser).catch(
          () => new Map<string, string>()
        );
        setLeadContacts(contactsMap);
      } else {
        setLeadContacts(new Map());
      }
      if (evList.length > 0 && !saleForm.eventId) {
        const first = evList[0];
        setSaleForm((p) => ({ ...p, eventId: first.id, salesLocation: first.location }));
        setTrialForm((p) => ({ ...p, eventId: first.id }));
        setLeadForm((p) => ({ ...p, eventId: first.id, location: first.location }));
        setCouponForm((p) => ({ ...p, eventId: first.id }));
        setRechargeForm((p) => ({ ...p, eventId: first.id }));
      }
    } catch (err: any) {
      setError(err.message);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleSaveSale = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await createSaleFs(currentUser, saleForm);
      setSaleForm((p) => ({ ...p, customerName: '' }));
      await loadData();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveTrial = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await createTrialFs(currentUser, trialForm);
      await loadData();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveLead = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const cleanPhone = leadForm.contactInfo.trim();
      await createLeadFs(currentUser, {
        ...leadForm,
        mobileNumber: cleanPhone,
        contactConsent: Boolean(cleanPhone || leadForm.contactConsent),
      });
      setNotice(`Lead captured for ${leadForm.leadName.trim() || 'walk-in visitor'}.`);
      setLeadForm((p) => ({
        ...p,
        leadName: '',
        contactInfo: '',
        contactConsent: true,
        notes: '',
      }));
      await loadData();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await createFarmVisitCouponFs(currentUser, {
        ...couponForm,
        issuedDate: getTodayIsoLocal(),
      });
      setCouponForm((p) => ({ ...p, customerName: '', mobileNumber: '', couponsCount: 2, notes: '' }));
      await loadData();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveRecharge = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await createAppRechargeFs(currentUser, rechargeForm);
      setRechargeForm((p) => ({ ...p, customerName: '', mobileNumber: '', rechargeAmount: 1000, notes: '' }));
      await loadData();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  if (!data) return <div className="p-8 text-xs text-[#425B4B] dark:text-[#A6C0B0]">Loading sales &amp; conversion analytics...</div>;

  const m = data.metrics;
  const promoSalesRev = data.sales
    .filter((s: any) => s.recordType === 'promotional_sale')
    .reduce((a: number, b: any) => a + Number(b.totalRevenue || 0), 0);
  const confirmedOrdersRev = data.sales
    .filter((s: any) => s.recordType === 'confirmed_order')
    .reduce((a: number, b: any) => a + Number(b.totalRevenue || 0), 0);

  const inputCls =
    'w-full px-3 py-2.5 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] placeholder:text-[#617869] dark:placeholder:text-[#7C9887] focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]';

  return (
    <div className="space-y-6">
      {/* Auto-calculated Conversion & Revenue KPIs */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3">
        <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-4">
          <div className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">Combined Revenue</div>
          <div className="text-lg font-bold font-mono tabular-nums text-[#0C1C12] dark:text-[#ECFDF4] mt-1">
            INR {m.totalRevenue.toLocaleString('en-IN')}
          </div>
        </div>
        <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-4">
          <div className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">Promotional Sales</div>
          <div className="text-lg font-bold font-mono tabular-nums text-[#0D6E47] dark:text-[#34D399] mt-1">
            INR {promoSalesRev.toLocaleString('en-IN')}
          </div>
        </div>
        <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-4">
          <div className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">Confirmed Orders</div>
          <div className="text-lg font-bold font-mono tabular-nums text-[#0C1C12] dark:text-[#ECFDF4] mt-1">
            INR {confirmedOrdersRev.toLocaleString('en-IN')}
          </div>
        </div>
        <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-4">
          <div className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">App Recharges</div>
          <div className="text-lg font-bold font-mono tabular-nums text-[#0D6E47] dark:text-[#34D399] mt-1">
            INR {(m.appRechargeRevenue || 0).toLocaleString('en-IN')}
          </div>
        </div>
        <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-4">
          <div className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">Avg Revenue / Event</div>
          <div className="text-lg font-bold font-mono tabular-nums text-[#0C1C12] dark:text-[#ECFDF4] mt-1">
            INR {m.avgRevenuePerEvent.toLocaleString('en-IN')}
          </div>
        </div>
        <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-4">
          <div className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">Sampling Conversion</div>
          <div className="text-lg font-bold font-mono tabular-nums text-[#0D6E47] dark:text-[#34D399] mt-1">
            {m.samplingToPurchaseConversion}%
          </div>
        </div>
        <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-4">
          <div className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">Leads / Event</div>
          <div className="text-lg font-bold font-mono tabular-nums text-[#0C1C12] dark:text-[#ECFDF4] mt-1">
            {m.leadsPerEvent}
          </div>
        </div>
        <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-4">
          <div className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">Direct Event ROI</div>
          <div className="text-lg font-bold font-mono tabular-nums text-[#0C1C12] dark:text-[#ECFDF4] mt-1">
            {m.eventRoi !== null ? `${m.eventRoi}%` : '—'}
          </div>
        </div>
      </div>

      {/* Chart + Entry Form */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-5">
          <h3 className="text-base font-display font-bold text-[#0C1C12] dark:text-[#ECFDF4] mb-4">Channel Sales &amp; Sampling Comparison</h3>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.channelComparison}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(124,152,135,0.22)" />
                <XAxis dataKey="channel" tick={{ fontSize: 10, fill: '#7C9887' }} />
                <YAxis tick={{ fontSize: 11, fill: '#7C9887' }} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="revenue" name="Revenue (INR)" fill="#0D6E47" radius={[6, 6, 0, 0]} />
                <Bar dataKey="samples" name="Samples" fill="#EAB308" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-5 bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-5 space-y-4 text-xs">
          <div className="flex flex-wrap items-center gap-1 bg-[#FAFDFB] dark:bg-[#122219] border border-[#D7E2D8] dark:border-[#1F3528] p-1 rounded-xl">
            {[
              { id: 'sale', label: 'Sale' },
              { id: 'coupon', label: 'Coupons' },
              { id: 'recharge', label: 'App Recharge' },
              { id: 'trial', label: 'Trials' },
              { id: 'lead', label: 'Collecting Lead' },
            ].map((t) => (
              <button
                key={t.id}
                onClick={() => setActiveForm(t.id as any)}
                className={`flex-1 px-2 py-2 rounded-lg font-semibold cursor-pointer whitespace-nowrap transition-colors ${
                  activeForm === t.id
                    ? 'bg-[#0D6E47] dark:bg-[#10B981] text-white dark:text-[#04120B]'
                    : 'text-[#425B4B] dark:text-[#A6C0B0] hover:text-[#0C1C12] dark:hover:text-[#ECFDF4]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {notice && (
            <div className="p-2.5 bg-[#F0F7F2] dark:bg-[#13291E] border border-[#BBF7D0] dark:border-[#1F3D2C] rounded-xl text-[#0D6E47] dark:text-[#34D399]">
              {notice}
            </div>
          )}
          {error && (
            <div className="p-2.5 bg-[#FEF2F2] dark:bg-[#2A1215] border border-[#FECACA] dark:border-[#7F1D1D] rounded-xl text-[#991B1B] dark:text-[#FCA5A5]">
              {error}
            </div>
          )}

          {activeForm === 'sale' && (
            <form onSubmit={handleSaveSale} className="space-y-3">
              <select
                required
                value={saleForm.eventId}
                onChange={(e) => {
                  const ev = events.find((x) => x.id === e.target.value);
                  setSaleForm({ ...saleForm, eventId: e.target.value, salesLocation: ev?.location || '' });
                }}
                className={inputCls}
              >
                {events.map((ev) => (
                  <option key={ev.id} value={ev.id}>{ev.eventCode} — {ev.name}</option>
                ))}
              </select>
              <VoiceTextField
                value={saleForm.customerName}
                onValueChange={(val) => setSaleForm({ ...saleForm, customerName: val })}
                placeholder="Customer Name (optional — counts toward footfall)"
                className={inputCls}
              />
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={saleForm.productName}
                  onChange={(e) => {
                    const p = PRODUCTS.find((x) => x.name === e.target.value);
                    setSaleForm({
                      ...saleForm,
                      productName: e.target.value,
                      productCategory: p?.category || 'Milk',
                      unitPrice: p?.price || 50,
                    });
                  }}
                  className={inputCls}
                >
                  {PRODUCTS.map((p) => (
                    <option key={p.name} value={p.name}>{p.name}</option>
                  ))}
                </select>
                <select
                  value={saleForm.recordType}
                  onChange={(e) => setSaleForm({ ...saleForm, recordType: e.target.value })}
                  className={inputCls}
                >
                  <option value="promotional_sale">Promotional Sale</option>
                  <option value="confirmed_order">Confirmed Business Order</option>
                  <option value="sampling">Sampling (Zero Revenue)</option>
                </select>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-[#425B4B] dark:text-[#A6C0B0] mb-1">Units</label>
                  <input
                    type="number"
                    min={0}
                    value={saleForm.unitsSold}
                    onChange={(e) => setSaleForm({ ...saleForm, unitsSold: Number(e.target.value) })}
                    className={`${inputCls} font-mono`}
                  />
                </div>
                <div>
                  <label className="block text-[#425B4B] dark:text-[#A6C0B0] mb-1">Unit Price</label>
                  <input
                    type="number"
                    min={0}
                    value={saleForm.unitPrice}
                    onChange={(e) => setSaleForm({ ...saleForm, unitPrice: Number(e.target.value) })}
                    className={`${inputCls} font-mono`}
                  />
                </div>
                <div>
                  <label className="block text-[#425B4B] dark:text-[#A6C0B0] mb-1">Purchasers</label>
                  <input
                    type="number"
                    min={0}
                    value={saleForm.purchasersCount}
                    onChange={(e) => setSaleForm({ ...saleForm, purchasersCount: Number(e.target.value) })}
                    className={`${inputCls} font-mono`}
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:hover:bg-[#059669] text-white dark:text-[#04120B] rounded-xl font-semibold cursor-pointer transition-colors"
              >
                {submitting
                  ? 'Saving...'
                  : saleForm.recordType === 'sampling'
                  ? `Save Sampling Entry (${saleForm.unitsSold} units · INR 0)`
                  : `Save Sale (INR ${(saleForm.unitsSold * saleForm.unitPrice).toLocaleString('en-IN')})`}
              </button>
            </form>
          )}

          {activeForm === 'trial' && (
            <form onSubmit={handleSaveTrial} className="space-y-3">
              <select
                required
                value={trialForm.eventId}
                onChange={(e) => setTrialForm({ ...trialForm, eventId: e.target.value })}
                className={inputCls}
              >
                {events.map((ev) => (
                  <option key={ev.id} value={ev.id}>{ev.eventCode} — {ev.name}</option>
                ))}
              </select>
              <select
                value={trialForm.productName}
                onChange={(e) => setTrialForm({ ...trialForm, productName: e.target.value })}
                className={inputCls}
              >
                {PRODUCTS.map((p) => (
                  <option key={p.name} value={p.name}>{p.name}</option>
                ))}
              </select>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[#425B4B] dark:text-[#A6C0B0] mb-1">Total Trials</label>
                  <input
                    type="number"
                    min={0}
                    value={trialForm.trialsCount}
                    onChange={(e) => setTrialForm({ ...trialForm, trialsCount: Number(e.target.value) })}
                    className={`${inputCls} font-mono`}
                  />
                </div>
                <div>
                  <label className="block text-[#425B4B] dark:text-[#A6C0B0] mb-1">Converted to Purchase</label>
                  <input
                    type="number"
                    min={0}
                    value={trialForm.convertedCount}
                    onChange={(e) => setTrialForm({ ...trialForm, convertedCount: Number(e.target.value) })}
                    className={`${inputCls} font-mono`}
                  />
                </div>
              </div>
              <button type="submit" disabled={submitting} className="w-full py-2.5 bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:hover:bg-[#059669] text-white dark:text-[#04120B] rounded-xl font-semibold cursor-pointer transition-colors">
                Save Product Trial Record
              </button>
            </form>
          )}

          {activeForm === 'lead' && (
            <form onSubmit={handleSaveLead} className="space-y-3">
              <div className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">
                Quickly log any stall visitor with their name &amp; phone number—even without an immediate purchase or formal feedback.
              </div>
              <select
                required
                value={leadForm.eventId}
                onChange={(e) => {
                  const ev = events.find((x) => x.id === e.target.value);
                  setLeadForm({ ...leadForm, eventId: e.target.value, location: ev?.location || '' });
                }}
                className={inputCls}
              >
                {events.map((ev) => (
                  <option key={ev.id} value={ev.id}>{ev.eventCode} — {ev.name}</option>
                ))}
              </select>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <VoiceTextField
                  required
                  value={leadForm.leadName}
                  onValueChange={(val) => setLeadForm({ ...leadForm, leadName: val })}
                  placeholder="Customer / Visitor Name *"
                  className={inputCls}
                />
                <VoiceTextField
                  required
                  type="tel"
                  voiceMode="tel"
                  value={leadForm.contactInfo}
                  onValueChange={(val) => setLeadForm({ ...leadForm, contactInfo: val })}
                  placeholder="Phone Number *"
                  className={`${inputCls} font-mono`}
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <select
                  value={leadForm.leadType}
                  onChange={(e) => setLeadForm({ ...leadForm, leadType: e.target.value })}
                  className={inputCls}
                >
                  <option value="Consumer Subscription">Consumer Subscription</option>
                  <option value="Walk-in Prospect">Walk-in Prospect</option>
                  <option value="Retailer Inquiry">Retailer Inquiry</option>
                  <option value="Society Bulk">Society Bulk</option>
                  <option value="Gym Partnership">Gym Partnership</option>
                </select>
                <VoiceTextField
                  value={leadForm.interestedProducts}
                  onValueChange={(val) => setLeadForm({ ...leadForm, interestedProducts: val })}
                  placeholder="Interested Products"
                  className={inputCls}
                />
              </div>
              <VoiceTextField
                value={leadForm.notes}
                onValueChange={(val) => setLeadForm({ ...leadForm, notes: val })}
                placeholder="Conversation notes / follow-up timing (optional)"
                className={inputCls}
              />
              <button type="submit" disabled={submitting} className="w-full py-2.5 bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:hover:bg-[#059669] text-white dark:text-[#04120B] rounded-xl font-semibold cursor-pointer transition-colors">
                {submitting ? 'Saving...' : 'Save Collecting Lead'}
              </button>
            </form>
          )}

          {activeForm === 'coupon' && (
            <form onSubmit={handleSaveCoupon} className="space-y-3">
              <select
                required
                value={couponForm.eventId}
                onChange={(e) => setCouponForm({ ...couponForm, eventId: e.target.value })}
                className={inputCls}
              >
                {events.map((ev) => (
                  <option key={ev.id} value={ev.id}>{ev.eventCode} — {ev.name}</option>
                ))}
              </select>
              <VoiceTextField
                required
                type="tel"
                voiceMode="tel"
                value={couponForm.mobileNumber}
                onValueChange={(val) => setCouponForm({ ...couponForm, mobileNumber: val })}
                placeholder="Customer Mobile Number *"
                className={`${inputCls} font-mono`}
              />
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[#425B4B] dark:text-[#A6C0B0] mb-1">Coupons Given *</label>
                  <input
                    required
                    type="number"
                    min={1}
                    value={couponForm.couponsCount}
                    onChange={(e) => setCouponForm({ ...couponForm, couponsCount: Math.max(1, Number(e.target.value)) })}
                    className={`${inputCls} font-mono`}
                  />
                </div>
                <div>
                  <label className="block text-[#425B4B] dark:text-[#A6C0B0] mb-1">Interested Visit Date *</label>
                  <input
                    required
                    type="date"
                    value={couponForm.preferredVisitDate}
                    onChange={(e) => setCouponForm({ ...couponForm, preferredVisitDate: e.target.value })}
                    className={`${inputCls} font-mono`}
                  />
                </div>
              </div>
              <VoiceTextField
                value={couponForm.customerName}
                onValueChange={(val) => setCouponForm({ ...couponForm, customerName: val })}
                placeholder="Customer Name (optional)"
                className={inputCls}
              />
              <button type="submit" disabled={submitting} className="w-full py-2.5 bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:hover:bg-[#059669] text-white dark:text-[#04120B] rounded-xl font-semibold cursor-pointer transition-colors">
                {submitting ? 'Saving...' : 'Save Farm Visit Coupon'}
              </button>
            </form>
          )}

          {activeForm === 'recharge' && (
            <form onSubmit={handleSaveRecharge} className="space-y-3">
              <select
                required
                value={rechargeForm.eventId}
                onChange={(e) => setRechargeForm({ ...rechargeForm, eventId: e.target.value })}
                className={inputCls}
              >
                {events.map((ev) => (
                  <option key={ev.id} value={ev.id}>{ev.eventCode} — {ev.name}</option>
                ))}
              </select>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <VoiceTextField
                  value={rechargeForm.customerName}
                  onValueChange={(val) => setRechargeForm({ ...rechargeForm, customerName: val })}
                  placeholder="Customer Name (optional)"
                  className={inputCls}
                />
                <VoiceTextField
                  type="tel"
                  voiceMode="tel"
                  value={rechargeForm.mobileNumber}
                  onValueChange={(val) => setRechargeForm({ ...rechargeForm, mobileNumber: val })}
                  placeholder="Customer Mobile (optional)"
                  className={`${inputCls} font-mono`}
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[#425B4B] dark:text-[#A6C0B0] mb-1">Recharge (INR)</label>
                  <input
                    type="number"
                    min={0}
                    value={rechargeForm.rechargeAmount}
                    onChange={(e) => setRechargeForm({ ...rechargeForm, rechargeAmount: Number(e.target.value) })}
                    className={`${inputCls} font-mono`}
                  />
                </div>
                <div>
                  <label className="block text-[#425B4B] dark:text-[#A6C0B0] mb-1">Date</label>
                  <input
                    type="date"
                    value={rechargeForm.rechargeDate}
                    onChange={(e) => setRechargeForm({ ...rechargeForm, rechargeDate: e.target.value })}
                    className={`${inputCls} font-mono`}
                  />
                </div>
              </div>
              <div className="flex items-center gap-4 text-[#0C1C12] dark:text-[#ECFDF4]">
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
              <button type="submit" disabled={submitting} className="w-full py-2.5 bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:hover:bg-[#059669] text-white dark:text-[#04120B] rounded-xl font-semibold cursor-pointer transition-colors">
                {submitting ? 'Saving...' : 'Save App Install & Recharge'}
              </button>
            </form>
          )}
        </div>
      </div>

      {/* Sales Ledger Table */}
      <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#D7E2D8] dark:border-[#1F3528] text-sm font-display font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
          Event Sales &amp; Confirmed Order Ledger
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#FAFDFB] dark:bg-[#122219] text-[#425B4B] dark:text-[#A6C0B0] border-b border-[#D7E2D8] dark:border-[#1F3528]">
              <tr>
                <th className="py-2.5 px-4">Date</th>
                <th className="py-2.5 px-4">Event</th>
                <th className="py-2.5 px-4">Product</th>
                <th className="py-2.5 px-4">Classification</th>
                <th className="py-2.5 px-4 text-right">Units</th>
                <th className="py-2.5 px-4 text-right">Revenue (INR)</th>
                <th className="py-2.5 px-4 text-right">Purchasers</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#D7E2D8] dark:divide-[#1F3528] text-[#0C1C12] dark:text-[#ECFDF4]">
              {data.sales.map((s: any) => (
                <tr key={s.id}>
                  <td className="py-2.5 px-4 font-mono tabular-nums text-[#425B4B] dark:text-[#A6C0B0]">{s.salesDate}</td>
                  <td className="py-2.5 px-4 font-medium text-[#0C1C12] dark:text-[#ECFDF4]">
                    <div>{s.eventName}</div>
                    {s.customerName && (
                      <div className="text-[11px] text-[#0D6E47] dark:text-[#34D399]">Customer: {s.customerName}</div>
                    )}
                  </td>
                  <td className="py-2.5 px-4">{s.productName}</td>
                  <td className="py-2.5 px-4 text-[#425B4B] dark:text-[#A6C0B0]">
                    {s.recordType === 'confirmed_order'
                      ? 'Confirmed Order'
                      : s.recordType === 'sampling'
                        ? 'Sampling'
                        : 'Promotional Sale'}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums">{s.unitsSold}</td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums font-medium text-[#0D6E47] dark:text-[#34D399]">
                    {s.totalRevenue.toLocaleString('en-IN')}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums">{s.purchasersCount}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Farm Visit Coupons & App Recharges Ledgers */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl overflow-hidden text-xs">
          <div className="px-5 py-3.5 border-b border-[#D7E2D8] dark:border-[#1F3528] text-sm font-display font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
            Farm Visit Coupons Issued ({coupons.length})
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="bg-[#FAFDFB] dark:bg-[#122219] text-[#425B4B] dark:text-[#A6C0B0] border-b border-[#D7E2D8] dark:border-[#1F3528]">
                <tr>
                  <th className="py-2.5 px-4">Customer / Event</th>
                  <th className="py-2.5 px-3">Mobile</th>
                  <th className="py-2.5 px-3 text-right">Coupons</th>
                  <th className="py-2.5 px-4">Visit Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#D7E2D8] dark:divide-[#1F3528] text-[#0C1C12] dark:text-[#ECFDF4]">
                {coupons.map((c) => (
                  <tr key={c.id}>
                    <td className="py-2.5 px-4">
                      <div className="font-medium text-[#0C1C12] dark:text-[#ECFDF4]">{c.customerName || 'Walk-in Family'}</div>
                      <div className="text-[11px] text-[#617869] dark:text-[#7C9887]">{c.eventName}</div>
                    </td>
                    <td className="py-2.5 px-3 font-mono text-[#0D6E47] dark:text-[#34D399] font-semibold">
                      {c.fullMobile || c.mobileMasked}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-[#0D6E47] dark:text-[#34D399]">{c.couponsCount}</td>
                    <td className="py-2.5 px-4 font-mono tabular-nums">{c.preferredVisitDate}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl overflow-hidden text-xs">
          <div className="px-5 py-3.5 border-b border-[#D7E2D8] dark:border-[#1F3528] text-sm font-display font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
            App Installs &amp; Wallet Recharges ({recharges.length})
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="bg-[#FAFDFB] dark:bg-[#122219] text-[#425B4B] dark:text-[#A6C0B0] border-b border-[#D7E2D8] dark:border-[#1F3528]">
                <tr>
                  <th className="py-2.5 px-4">Customer / Event</th>
                  <th className="py-2.5 px-3">Mobile</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3 text-right">Amount (INR)</th>
                  <th className="py-2.5 px-4">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#D7E2D8] dark:divide-[#1F3528] text-[#0C1C12] dark:text-[#ECFDF4]">
                {recharges.map((r) => (
                  <tr key={r.id}>
                    <td className="py-2.5 px-4">
                      <div className="font-medium text-[#0C1C12] dark:text-[#ECFDF4]">{r.customerName || 'App Subscriber'}</div>
                      <div className="text-[11px] text-[#617869] dark:text-[#7C9887]">{r.eventName}</div>
                    </td>
                    <td className="py-2.5 px-3 font-mono text-[#0D6E47] dark:text-[#34D399] font-semibold">
                      {r.fullMobile || r.mobileMasked || '-'}
                    </td>
                    <td className="py-2.5 px-3 text-[#425B4B] dark:text-[#A6C0B0]">
                      {r.appInstalled ? 'Installed' : 'Existing'}
                      {r.recharged ? ' + Recharged' : ''}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-[#0D6E47] dark:text-[#34D399]">
                      {Number(r.rechargeAmount || 0).toLocaleString('en-IN')}
                    </td>
                    <td className="py-2.5 px-4 font-mono tabular-nums">{r.rechargeDate}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Collected Leads Ledger */}
      <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl overflow-hidden text-xs">
        <div className="px-5 py-3.5 border-b border-[#D7E2D8] dark:border-[#1F3528] flex items-center justify-between gap-2">
          <span className="text-sm font-display font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
            Collected Stall Leads ({(data.leads || []).length})
          </span>
          <span className="text-[11px] text-[#617869] dark:text-[#7C9887]">
            Walk-in numbers &amp; prospect inquiries across events
          </span>
        </div>
        {(data.leads || []).length === 0 ? (
          <div className="p-6 text-[#425B4B] dark:text-[#A6C0B0]">
            No walk-in leads collected yet. Use &ldquo;Collecting Lead&rdquo; above to capture customer name &amp; number.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="bg-[#FAFDFB] dark:bg-[#122219] text-[#425B4B] dark:text-[#A6C0B0] border-b border-[#D7E2D8] dark:border-[#1F3528]">
                <tr>
                  <th className="py-2.5 px-4">Date</th>
                  <th className="py-2.5 px-4">Lead / Visitor</th>
                  <th className="py-2.5 px-3">Phone</th>
                  <th className="py-2.5 px-3">Event</th>
                  <th className="py-2.5 px-3">Interest &amp; Type</th>
                  <th className="py-2.5 px-4">Logged By</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#D7E2D8] dark:divide-[#1F3528] text-[#0C1C12] dark:text-[#ECFDF4]">
                {(data.leads || []).slice(0, 40).map((l: any) => {
                  const ev = events.find((x) => x.id === l.eventId);
                  const phone = leadContacts.get(l.id) || l.mobileMasked || l.contactInfo || '-';
                  return (
                    <tr key={l.id}>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-[#425B4B] dark:text-[#A6C0B0]">
                        {String(l.leadDate || l.createdAt || '').slice(0, 10) || '-'}
                      </td>
                      <td className="py-2.5 px-4 font-medium text-[#0C1C12] dark:text-[#ECFDF4]">
                        {l.leadName || 'Walk-in Visitor'}
                      </td>
                      <td className="py-2.5 px-3 font-mono font-semibold text-[#0D6E47] dark:text-[#34D399]">
                        {phone}
                      </td>
                      <td className="py-2.5 px-3 text-[#425B4B] dark:text-[#A6C0B0]">
                        {ev ? `${ev.eventCode} · ${ev.name}` : l.location || '-'}
                      </td>
                      <td className="py-2.5 px-3 text-[#425B4B] dark:text-[#A6C0B0]">
                        <span>{l.leadType || 'Consumer Subscription'}</span>
                        {l.interestedProducts ? ` · ${l.interestedProducts}` : ''}
                      </td>
                      <td className="py-2.5 px-4 text-[#425B4B] dark:text-[#A6C0B0]">
                        {l.recordedByName || 'Field Team'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
