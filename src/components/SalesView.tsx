import React, { useEffect, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { SIDS_FARM_PRODUCTS } from '../data/sidsFarmCatalog';
import {
  createAppRechargeFs,
  createFarmVisitCouponFs,
  createLeadFs,
  createSaleFs,
  createTrialFs,
  getSalesAnalyticsFs,
  listAppRechargesFs,
  listEventsFs,
  listFarmVisitCouponsFs,
} from '../lib/firestoreStore';
import { getTodayIsoLocal } from '../lib/weekUtils';
import { AppRechargeItem, BtlEvent, DbUser, FarmVisitCouponItem } from '../types';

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

  const [leadForm, setLeadForm] = useState({
    eventId: '',
    leadName: '',
    leadType: 'Consumer Subscription',
    contactConsent: false,
    contactInfo: '',
    location: '',
    interestedProducts: 'A2 Cow Milk (500ml)',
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
    try {
      await createLeadFs(currentUser, leadForm);
      setLeadForm((p) => ({ ...p, leadName: '', contactInfo: '', contactConsent: false }));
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
      setRechargeForm((p) => ({ ...p, customerName: '', rechargeAmount: 1000, notes: '' }));
      await loadData();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  if (!data) return <div className="p-8 text-xs text-[#526658]">Loading sales &amp; conversion analytics...</div>;

  const m = data.metrics;
  const promoSalesRev = data.sales
    .filter((s: any) => s.recordType === 'promotional_sale')
    .reduce((a: number, b: any) => a + Number(b.totalRevenue || 0), 0);
  const confirmedOrdersRev = data.sales
    .filter((s: any) => s.recordType === 'confirmed_order')
    .reduce((a: number, b: any) => a + Number(b.totalRevenue || 0), 0);

  return (
    <div className="space-y-6">
      {/* Auto-calculated Conversion & Revenue KPIs */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
        <div className="bg-white border border-[#E2EAE3] rounded-xl p-4">
          <div className="text-[11px] text-[#526658]">Total Revenue</div>
          <div className="text-lg font-bold font-mono tabular-nums text-[#111C14] mt-1">
            INR {m.totalRevenue.toLocaleString('en-IN')}
          </div>
        </div>
        <div className="bg-white border border-[#E2EAE3] rounded-xl p-4">
          <div className="text-[11px] text-[#526658]">Promotional Sales</div>
          <div className="text-lg font-bold font-mono tabular-nums text-[#166534] mt-1">
            INR {promoSalesRev.toLocaleString('en-IN')}
          </div>
        </div>
        <div className="bg-white border border-[#E2EAE3] rounded-xl p-4">
          <div className="text-[11px] text-[#526658]">Confirmed Orders</div>
          <div className="text-lg font-bold font-mono tabular-nums text-[#111C14] mt-1">
            INR {confirmedOrdersRev.toLocaleString('en-IN')}
          </div>
        </div>
        <div className="bg-white border border-[#E2EAE3] rounded-xl p-4">
          <div className="text-[11px] text-[#526658]">Avg Revenue / Event</div>
          <div className="text-lg font-bold font-mono tabular-nums text-[#111C14] mt-1">
            INR {m.avgRevenuePerEvent.toLocaleString('en-IN')}
          </div>
        </div>
        <div className="bg-white border border-[#E2EAE3] rounded-xl p-4">
          <div className="text-[11px] text-[#526658]">Sampling Conversion</div>
          <div className="text-lg font-bold font-mono tabular-nums text-[#16A34A] mt-1">
            {m.samplingToPurchaseConversion}%
          </div>
        </div>
        <div className="bg-white border border-[#E2EAE3] rounded-xl p-4">
          <div className="text-[11px] text-[#526658]">Leads / Event</div>
          <div className="text-lg font-bold font-mono tabular-nums text-[#111C14] mt-1">
            {m.leadsPerEvent}
          </div>
        </div>
        <div className="bg-white border border-[#E2EAE3] rounded-xl p-4">
          <div className="text-[11px] text-[#526658]">Event ROI</div>
          <div className="text-lg font-bold font-mono tabular-nums text-[#111C14] mt-1">
            {m.eventRoi !== null ? `${m.eventRoi}%` : '—'}
          </div>
        </div>
      </div>

      {/* Chart + Entry Form */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white border border-[#E2EAE3] rounded-xl p-5">
          <h3 className="text-sm font-semibold text-[#111C14] mb-4">Channel Sales &amp; Sampling Comparison</h3>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.channelComparison}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2EAE3" />
                <XAxis dataKey="channel" tick={{ fontSize: 10, fill: '#526658' }} />
                <YAxis tick={{ fontSize: 11, fill: '#526658' }} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="revenue" name="Revenue (INR)" fill="#166534" radius={[4, 4, 0, 0]} />
                <Bar dataKey="samples" name="Samples" fill="#EAB308" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-5 bg-white border border-[#E2EAE3] rounded-xl p-5 space-y-4 text-xs">
          <div className="flex flex-wrap items-center gap-1 bg-[#F8FAF8] border border-[#E2EAE3] p-1 rounded-lg">
            {[
              { id: 'sale', label: 'Sale' },
              { id: 'coupon', label: 'Coupons' },
              { id: 'recharge', label: 'App Recharge' },
              { id: 'trial', label: 'Trials' },
              { id: 'lead', label: 'Lead' },
            ].map((t) => (
              <button
                key={t.id}
                onClick={() => setActiveForm(t.id as any)}
                className={`flex-1 px-2 py-1.5 rounded-md font-medium cursor-pointer whitespace-nowrap ${
                  activeForm === t.id ? 'bg-[#166534] text-white' : 'text-[#526658]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {error && <div className="p-2.5 bg-[#FEF2F2] border border-[#FECACA] rounded text-[#991B1B]">{error}</div>}

          {activeForm === 'sale' && (
            <form onSubmit={handleSaveSale} className="space-y-3">
              <select
                required
                value={saleForm.eventId}
                onChange={(e) => {
                  const ev = events.find((x) => x.id === e.target.value);
                  setSaleForm({ ...saleForm, eventId: e.target.value, salesLocation: ev?.location || '' });
                }}
                className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white"
              >
                {events.map((ev) => (
                  <option key={ev.id} value={ev.id}>{ev.eventCode} — {ev.name}</option>
                ))}
              </select>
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
                  className="px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white"
                >
                  {PRODUCTS.map((p) => (
                    <option key={p.name} value={p.name}>{p.name}</option>
                  ))}
                </select>
                <select
                  value={saleForm.recordType}
                  onChange={(e) => setSaleForm({ ...saleForm, recordType: e.target.value })}
                  className="px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white"
                >
                  <option value="promotional_sale">Promotional Sale</option>
                  <option value="confirmed_order">Confirmed Business Order</option>
                  <option value="sampling">Sampling (Zero Revenue)</option>
                </select>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-[#526658] mb-1">Units</label>
                  <input
                    type="number"
                    min={0}
                    value={saleForm.unitsSold}
                    onChange={(e) => setSaleForm({ ...saleForm, unitsSold: Number(e.target.value) })}
                    className="w-full px-2.5 py-2 border border-[#E2EAE3] rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[#526658] mb-1">Unit Price</label>
                  <input
                    type="number"
                    min={0}
                    value={saleForm.unitPrice}
                    onChange={(e) => setSaleForm({ ...saleForm, unitPrice: Number(e.target.value) })}
                    className="w-full px-2.5 py-2 border border-[#E2EAE3] rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[#526658] mb-1">Purchasers</label>
                  <input
                    type="number"
                    min={0}
                    value={saleForm.purchasersCount}
                    onChange={(e) => setSaleForm({ ...saleForm, purchasersCount: Number(e.target.value) })}
                    className="w-full px-2.5 py-2 border border-[#E2EAE3] rounded-lg font-mono"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 bg-[#166534] text-white rounded-lg font-medium cursor-pointer"
              >
                {submitting ? 'Saving...' : `Save Sale (INR ${(saleForm.unitsSold * saleForm.unitPrice).toLocaleString('en-IN')})`}
              </button>
            </form>
          )}

          {activeForm === 'trial' && (
            <form onSubmit={handleSaveTrial} className="space-y-3">
              <select
                required
                value={trialForm.eventId}
                onChange={(e) => setTrialForm({ ...trialForm, eventId: e.target.value })}
                className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white"
              >
                {events.map((ev) => (
                  <option key={ev.id} value={ev.id}>{ev.eventCode} — {ev.name}</option>
                ))}
              </select>
              <select
                value={trialForm.productName}
                onChange={(e) => setTrialForm({ ...trialForm, productName: e.target.value })}
                className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white"
              >
                {PRODUCTS.map((p) => (
                  <option key={p.name} value={p.name}>{p.name}</option>
                ))}
              </select>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[#526658] mb-1">Total Trials</label>
                  <input
                    type="number"
                    min={0}
                    value={trialForm.trialsCount}
                    onChange={(e) => setTrialForm({ ...trialForm, trialsCount: Number(e.target.value) })}
                    className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[#526658] mb-1">Converted to Purchase</label>
                  <input
                    type="number"
                    min={0}
                    value={trialForm.convertedCount}
                    onChange={(e) => setTrialForm({ ...trialForm, convertedCount: Number(e.target.value) })}
                    className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg font-mono"
                  />
                </div>
              </div>
              <button type="submit" disabled={submitting} className="w-full py-2.5 bg-[#166534] text-white rounded-lg font-medium cursor-pointer">
                Save Product Trial Record
              </button>
            </form>
          )}

          {activeForm === 'lead' && (
            <form onSubmit={handleSaveLead} className="space-y-3">
              <select
                required
                value={leadForm.eventId}
                onChange={(e) => setLeadForm({ ...leadForm, eventId: e.target.value })}
                className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white"
              >
                {events.map((ev) => (
                  <option key={ev.id} value={ev.id}>{ev.eventCode} — {ev.name}</option>
                ))}
              </select>
              <input
                required
                value={leadForm.leadName}
                onChange={(e) => setLeadForm({ ...leadForm, leadName: e.target.value })}
                placeholder="Lead / Retailer / Society Name *"
                className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg"
              />
              <select
                value={leadForm.leadType}
                onChange={(e) => setLeadForm({ ...leadForm, leadType: e.target.value })}
                className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white"
              >
                <option value="Consumer Subscription">Consumer Subscription</option>
                <option value="Retailer Inquiry">Retailer Inquiry</option>
                <option value="Society Bulk">Society Bulk</option>
                <option value="Gym Partnership">Gym Partnership</option>
              </select>
              <input
                value={leadForm.interestedProducts}
                onChange={(e) => setLeadForm({ ...leadForm, interestedProducts: e.target.value })}
                placeholder="Interested Products"
                className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg"
              />
              <label className="flex items-center gap-2 text-[#111C14] cursor-pointer">
                <input
                  type="checkbox"
                  checked={leadForm.contactConsent}
                  onChange={(e) => setLeadForm({ ...leadForm, contactConsent: e.target.checked })}
                  className="accent-[#166534]"
                />
                Contact consent provided
              </label>
              {leadForm.contactConsent && (
                <input
                  value={leadForm.contactInfo}
                  onChange={(e) => setLeadForm({ ...leadForm, contactInfo: e.target.value })}
                  placeholder="Phone or email"
                  className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg"
                />
              )}
              <button type="submit" disabled={submitting} className="w-full py-2.5 bg-[#166534] text-white rounded-lg font-medium cursor-pointer">
                Save Lead
              </button>
            </form>
          )}

          {activeForm === 'coupon' && (
            <form onSubmit={handleSaveCoupon} className="space-y-3">
              <select
                required
                value={couponForm.eventId}
                onChange={(e) => setCouponForm({ ...couponForm, eventId: e.target.value })}
                className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white"
              >
                {events.map((ev) => (
                  <option key={ev.id} value={ev.id}>{ev.eventCode} — {ev.name}</option>
                ))}
              </select>
              <input
                required
                type="tel"
                value={couponForm.mobileNumber}
                onChange={(e) => setCouponForm({ ...couponForm, mobileNumber: e.target.value })}
                placeholder="Customer Mobile Number *"
                className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg font-mono"
              />
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[#526658] mb-1">Coupons Given *</label>
                  <input
                    required
                    type="number"
                    min={1}
                    value={couponForm.couponsCount}
                    onChange={(e) => setCouponForm({ ...couponForm, couponsCount: Math.max(1, Number(e.target.value)) })}
                    className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[#526658] mb-1">Interested Visit Date *</label>
                  <input
                    required
                    type="date"
                    value={couponForm.preferredVisitDate}
                    onChange={(e) => setCouponForm({ ...couponForm, preferredVisitDate: e.target.value })}
                    className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg font-mono"
                  />
                </div>
              </div>
              <input
                value={couponForm.customerName}
                onChange={(e) => setCouponForm({ ...couponForm, customerName: e.target.value })}
                placeholder="Customer Name (optional)"
                className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg"
              />
              <button type="submit" disabled={submitting} className="w-full py-2.5 bg-[#166534] text-white rounded-lg font-medium cursor-pointer">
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
                className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white"
              >
                {events.map((ev) => (
                  <option key={ev.id} value={ev.id}>{ev.eventCode} — {ev.name}</option>
                ))}
              </select>
              <input
                value={rechargeForm.customerName}
                onChange={(e) => setRechargeForm({ ...rechargeForm, customerName: e.target.value })}
                placeholder="Customer Name (optional)"
                className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg"
              />
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[#526658] mb-1">Recharge (INR)</label>
                  <input
                    type="number"
                    min={0}
                    value={rechargeForm.rechargeAmount}
                    onChange={(e) => setRechargeForm({ ...rechargeForm, rechargeAmount: Number(e.target.value) })}
                    className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[#526658] mb-1">Date</label>
                  <input
                    type="date"
                    value={rechargeForm.rechargeDate}
                    onChange={(e) => setRechargeForm({ ...rechargeForm, rechargeDate: e.target.value })}
                    className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg font-mono"
                  />
                </div>
              </div>
              <div className="flex items-center gap-4">
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={rechargeForm.appInstalled}
                    onChange={(e) => setRechargeForm({ ...rechargeForm, appInstalled: e.target.checked })}
                    className="accent-[#166534]"
                  />
                  App Installed
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={rechargeForm.recharged}
                    onChange={(e) => setRechargeForm({ ...rechargeForm, recharged: e.target.checked })}
                    className="accent-[#166534]"
                  />
                  Recharged
                </label>
              </div>
              <button type="submit" disabled={submitting} className="w-full py-2.5 bg-[#166534] text-white rounded-lg font-medium cursor-pointer">
                {submitting ? 'Saving...' : 'Save App Install & Recharge'}
              </button>
            </form>
          )}
        </div>
      </div>

      {/* Sales Ledger Table */}
      <div className="bg-white border border-[#E2EAE3] rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#E2EAE3] text-sm font-semibold text-[#111C14]">
          Event Sales &amp; Confirmed Order Ledger
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#F8FAF8] text-[#526658] border-b border-[#E2EAE3]">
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
            <tbody className="divide-y divide-[#E2EAE3]">
              {data.sales.map((s: any) => (
                <tr key={s.id}>
                  <td className="py-2.5 px-4 font-mono tabular-nums text-[#526658]">{s.salesDate}</td>
                  <td className="py-2.5 px-4 font-medium text-[#111C14]">{s.eventName}</td>
                  <td className="py-2.5 px-4">{s.productName}</td>
                  <td className="py-2.5 px-4 text-[#526658]">
                    {s.recordType === 'confirmed_order'
                      ? 'Confirmed Order'
                      : s.recordType === 'sampling'
                        ? 'Sampling'
                        : 'Promotional Sale'}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums">{s.unitsSold}</td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums font-medium text-[#166534]">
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
        <div className="bg-white border border-[#E2EAE3] rounded-xl overflow-hidden text-xs">
          <div className="px-5 py-3.5 border-b border-[#E2EAE3] text-sm font-semibold text-[#111C14]">
            Farm Visit Coupons Issued ({coupons.length})
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="bg-[#F8FAF8] text-[#526658] border-b border-[#E2EAE3]">
                <tr>
                  <th className="py-2.5 px-4">Customer / Event</th>
                  <th className="py-2.5 px-3">Mobile</th>
                  <th className="py-2.5 px-3 text-right">Coupons</th>
                  <th className="py-2.5 px-4">Visit Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2EAE3]">
                {coupons.map((c) => (
                  <tr key={c.id}>
                    <td className="py-2.5 px-4">
                      <div className="font-medium text-[#111C14]">{c.customerName || 'Walk-in Family'}</div>
                      <div className="text-[11px] text-[#6B7F71]">{c.eventName}</div>
                    </td>
                    <td className="py-2.5 px-3 font-mono text-[#526658]">{c.mobileMasked}</td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-[#166534]">{c.couponsCount}</td>
                    <td className="py-2.5 px-4 font-mono tabular-nums">{c.preferredVisitDate}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="bg-white border border-[#E2EAE3] rounded-xl overflow-hidden text-xs">
          <div className="px-5 py-3.5 border-b border-[#E2EAE3] text-sm font-semibold text-[#111C14]">
            App Installs &amp; Wallet Recharges ({recharges.length})
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="bg-[#F8FAF8] text-[#526658] border-b border-[#E2EAE3]">
                <tr>
                  <th className="py-2.5 px-4">Customer / Event</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3 text-right">Amount (INR)</th>
                  <th className="py-2.5 px-4">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2EAE3]">
                {recharges.map((r) => (
                  <tr key={r.id}>
                    <td className="py-2.5 px-4">
                      <div className="font-medium text-[#111C14]">{r.customerName || 'App Subscriber'}</div>
                      <div className="text-[11px] text-[#6B7F71]">{r.eventName}</div>
                    </td>
                    <td className="py-2.5 px-3 text-[#526658]">
                      {r.appInstalled ? 'Installed' : 'Existing'}
                      {r.recharged ? ' + Recharged' : ''}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-[#166534]">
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
    </div>
  );
};
