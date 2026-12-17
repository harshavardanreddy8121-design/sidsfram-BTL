import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  FlaskConical,
  IndianRupee,
  MessageSquare,
  Plus,
  Smartphone,
  Sparkles,
  Ticket,
  Trash2,
} from 'lucide-react';
import { SIDS_FARM_PRODUCTS } from '../data/sidsFarmCatalog';
import {
  createAppRechargeFs,
  createFarmVisitCouponFs,
  createFeedbackFs,
  createLaunchProductReviewFs,
  createLeadFs,
  createSaleFs,
  DEFAULT_LAUNCH_PRODUCTS,
} from '../lib/firestoreStore';
import { getTodayIsoLocal } from '../lib/weekUtils';
import { BtlEvent, DbUser, LaunchPriceFeedback, LaunchPurchaseIntent } from '../types';
import { VoiceTextField } from './VoiceInputTools';

interface UnifiedCustomerActivityModalProps {
  currentUser: DbUser;
  events: BtlEvent[];
  selectedEventId?: string;
  onSelectEventId?: (eventId: string) => void;
  onSaved: () => void;
}

export const UnifiedCustomerActivityModal: React.FC<UnifiedCustomerActivityModalProps> = ({
  currentUser,
  events,
  selectedEventId,
  onSelectEventId,
  onSaved,
}) => {
  const todayIso = getTodayIsoLocal();
  const defaultEventId = selectedEventId || events[0]?.id || '';

  const [eventId, setEventId] = useState<string>(defaultEventId);

  useEffect(() => {
    if (selectedEventId) {
      setEventId(selectedEventId);
    } else if (!eventId && events[0]?.id) {
      setEventId(events[0].id);
    }
  }, [selectedEventId, events]);
  const [customerName, setCustomerName] = useState('');
  const [mobileNumber, setMobileNumber] = useState('');
  const [productName, setProductName] = useState(SIDS_FARM_PRODUCTS[0].name);

  // Actions to perform in 1 go
  const [includeFeedback, setIncludeFeedback] = useState(true);
  const [sentiment, setSentiment] = useState<'Positive' | 'Neutral' | 'Negative'>('Positive');
  const [feedbackText, setFeedbackText] = useState('Loved product taste & freshness!');

  const [includeSale, setIncludeSale] = useState(false);
  const [saleItems, setSaleItems] = useState<
    Array<{
      productName: string;
      productCategory: string;
      unitsSold: number;
      unitPrice: number;
      discountPercent: number;
    }>
  >([
    {
      productName: SIDS_FARM_PRODUCTS[0].name,
      productCategory: SIDS_FARM_PRODUCTS[0].category,
      unitsSold: 1,
      unitPrice: SIDS_FARM_PRODUCTS[0].priceInr,
      discountPercent: 0,
    },
  ]);

  const [includeTesting, setIncludeTesting] = useState(false);
  const [selectedLaunchProduct, setSelectedLaunchProduct] = useState(DEFAULT_LAUNCH_PRODUCTS[0].name);
  const [tasteRating, setTasteRating] = useState(5);
  const [purchaseIntent, setPurchaseIntent] = useState<LaunchPurchaseIntent>('Will Buy');
  const [priceFeedback, setPriceFeedback] = useState<LaunchPriceFeedback>('Worth It');

  const [includeRecharge, setIncludeRecharge] = useState(false);
  const [rechargeAmount, setRechargeAmount] = useState(1000);
  const [planType, setPlanType] = useState('30-Day A2 Subscription');
  const [couponCodeGiven, setCouponCodeGiven] = useState('GHEE10');

  const [includeCoupon, setIncludeCoupon] = useState(false);
  const [couponsCount, setCouponsCount] = useState(2);

  const [submitting, setSubmitting] = useState(false);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleAddSaleItem = () => {
    const nextP = SIDS_FARM_PRODUCTS[Math.min(saleItems.length, SIDS_FARM_PRODUCTS.length - 1)];
    setSaleItems((prev) => [
      ...prev,
      {
        productName: nextP.name,
        productCategory: nextP.category,
        unitsSold: 1,
        unitPrice: nextP.priceInr,
        discountPercent: 0,
      },
    ]);
  };

  const handleRemoveSaleItem = (idx: number) => {
    if (saleItems.length <= 1) return;
    setSaleItems((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleUpdateSaleItem = (idx: number, field: string, value: any) => {
    setSaleItems((prev) => {
      const next = [...prev];
      const item = { ...next[idx] };
      if (field === 'productName') {
        item.productName = value;
        const matched = SIDS_FARM_PRODUCTS.find((p) => p.name === value);
        if (matched) {
          item.productCategory = matched.category;
          item.unitPrice = matched.priceInr;
        }
      } else if (field === 'unitsSold') {
        item.unitsSold = Math.max(1, Number(value));
      } else if (field === 'unitPrice') {
        item.unitPrice = Math.max(0, Number(value));
      } else if (field === 'discountPercent') {
        item.discountPercent = Number(value);
      }
      next[idx] = item;
      return next;
    });
  };

  const handleSaveAll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!eventId) {
      setErrorMsg('Please select a stall event.');
      return;
    }
    if (!includeFeedback && !includeSale && !includeTesting && !includeRecharge && !includeCoupon) {
      setErrorMsg('Please select at least one customer activity action to log.');
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    try {
      const ev = events.find((x) => x.id === eventId);
      const loc = ev?.location || 'Hyderabad';
      const cleanCustomer = customerName.trim() || 'Stall Visitor';
      const cleanMobile = mobileNumber.trim();

      const promises: Promise<any>[] = [];

      // 1. Feedback
      if (includeFeedback) {
        promises.push(
          createFeedbackFs(currentUser, {
            eventId,
            customerName: cleanCustomer,
            product: productName,
            category: 'Product Quality',
            feedbackText: feedbackText.trim() || 'Exceeded expectations at stall.',
            sentiment,
            severity: sentiment === 'Negative' ? 'Medium' : 'Low',
            followUpRequired: sentiment === 'Negative',
            contactConsent: Boolean(cleanMobile),
            customerContact: cleanMobile,
            location: loc,
            feedbackDate: todayIso,
          })
        );
      }

      // 2. Lead (if mobile provided)
      if (cleanMobile && (includeRecharge || includeCoupon || includeFeedback)) {
        promises.push(
          createLeadFs(currentUser, {
            eventId,
            leadName: cleanCustomer,
            mobileNumber: cleanMobile,
            contactInfo: cleanMobile,
            contactConsent: true,
            leadType: 'Stall Walk-In Lead',
            interestedProducts: productName,
            notes: 'Multi-action customer session',
            location: loc,
            leadDate: todayIso,
          })
        );
      }

      // 3. Multi-Product Sale
      if (includeSale && saleItems.length > 0) {
        promises.push(
          createSaleFs(currentUser, {
            eventId,
            customerName: cleanCustomer,
            productName: saleItems[0].productName,
            productCategory: saleItems[0].productCategory,
            recordType: 'promotional_sale',
            unitsSold: saleItems[0].unitsSold,
            unitPrice: saleItems[0].unitPrice,
            discountPercent: saleItems[0].discountPercent,
            items: saleItems,
            purchasersCount: 1,
            salesDate: todayIso,
            salesLocation: loc,
          })
        );
      }

      // 4. New Product Testing / Tasting
      if (includeTesting) {
        promises.push(
          createLaunchProductReviewFs(currentUser, {
            eventId,
            productName: selectedLaunchProduct,
            productCategory: 'Upcoming Launch',
            samplesGiven: 1,
            tasteRating,
            purchaseIntent,
            priceFeedback,
            sentiment: sentiment === 'Negative' ? 'Neutral' : 'Positive',
            customerName: cleanCustomer,
            mobileNumber: cleanMobile,
            reviewText: `${tasteRating}/5★ taste · Intent: ${purchaseIntent}`,
            location: loc,
            reviewDate: todayIso,
          })
        );
      }

      // 5. App Recharge & Install with Coupon Code Given
      if (includeRecharge) {
        promises.push(
          createAppRechargeFs(currentUser, {
            eventId,
            customerName: cleanCustomer,
            mobileNumber: cleanMobile || '9999999999',
            appInstalled: true,
            recharged: true,
            rechargeAmount,
            planType,
            couponCodeGiven,
            rechargeDate: todayIso,
            notes: `Multi-action quick checkout with coupon ${couponCodeGiven}`,
          })
        );
      }

      // 6. Farm Visit Coupon
      if (includeCoupon && couponsCount > 0) {
        promises.push(
          createFarmVisitCouponFs(currentUser, {
            eventId,
            customerName: cleanCustomer,
            mobileNumber: cleanMobile || '9999999999',
            couponsCount,
            preferredVisitDate: todayIso,
            issuedDate: todayIso,
            notes: 'Multi-action customer session',
          })
        );
      }

      await Promise.all(promises);

      setSuccessMsg('Customer activity session saved successfully! Ready for next customer.');
      setCustomerName('');
      setMobileNumber('');
      setFeedbackText('Loved product taste & freshness!');
      onSaved();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to record multi-action customer session.');
    } finally {
      setSubmitting(false);
    }
  };

  const inputCls =
    'w-full min-h-[42px] px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] placeholder:text-[#617869] dark:placeholder:text-[#7C9887] focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]';

  return (
    <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-4 sm:p-6 space-y-4 text-xs">
      <div className="flex items-center justify-between border-b border-[#D7E2D8] dark:border-[#1F3528] pb-3.5">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-[#E8F5ED] dark:bg-[#13291E] border border-[#BBF7D0] dark:border-[#1F3D2C] flex items-center justify-center shrink-0">
            <Sparkles className="w-4 h-4 text-[#0D6E47] dark:text-[#34D399]" />
          </div>
          <div>
            <h3 className="font-display text-sm sm:text-base font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
              Multi-Action Customer Quick-Log (Feedback + Multi-Product Sale + Ghee Offers + Recharge Coupon)
            </h3>
            <p className="text-[11px] text-[#617869] dark:text-[#86A392]">
              When a visitor tastes, buys multiple products (with Ghee discounts), recharges with coupon code, and tests new products in 1 stall visit.
            </p>
          </div>
        </div>
      </div>

      <form onSubmit={handleSaveAll} className="space-y-4">
        {/* Event & Customer Info */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Stall Event *</label>
            <select
              value={eventId}
              onChange={(e) => {
                setEventId(e.target.value);
                onSelectEventId?.(e.target.value);
              }}
              className={inputCls}
            >
              {events.map((ev) => (
                <option key={ev.id} value={ev.id}>
                  {ev.eventCode} — {ev.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Customer Name</label>
            <VoiceTextField
              value={customerName}
              onValueChange={setCustomerName}
              placeholder="e.g. Ananya Sharma"
              className={inputCls}
            />
          </div>
          <div>
            <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Mobile Number</label>
            <VoiceTextField
              type="tel"
              inputMode="tel"
              voiceMode="tel"
              value={mobileNumber}
              onValueChange={setMobileNumber}
              placeholder="10-digit mobile"
              className={`${inputCls} font-mono`}
            />
          </div>
        </div>

        {/* Action Toggles */}
        <div className="p-3.5 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219] space-y-3">
          <div className="font-semibold text-[#0C1C12] dark:text-[#ECFDF4] uppercase tracking-wider text-[10px]">
            Select Customer Activities to Log in This Visit:
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            {[
              { id: 'fb', label: '1. Feedback', icon: MessageSquare, state: includeFeedback, setter: setIncludeFeedback },
              { id: 'sale', label: '2. Product Sale', icon: IndianRupee, state: includeSale, setter: setIncludeSale },
              { id: 'test', label: '3. New Testing', icon: FlaskConical, state: includeTesting, setter: setIncludeTesting },
              { id: 'rech', label: '4. App Recharge', icon: Smartphone, state: includeRecharge, setter: setIncludeRecharge },
              { id: 'coup', label: '5. Farm Coupon', icon: Ticket, state: includeCoupon, setter: setIncludeCoupon },
            ].map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => t.setter(!t.state)}
                  className={`min-h-[42px] px-3 py-2 rounded-xl border flex items-center justify-center gap-1.5 text-xs font-semibold cursor-pointer transition-colors ${
                    t.state
                      ? 'bg-[#0D6E47] border-[#0D6E47] text-white dark:bg-[#10B981] dark:border-[#10B981] dark:text-[#04120B]'
                      : 'bg-white dark:bg-[#0F1C15] border-[#D7E2D8] dark:border-[#223A2C] text-[#425B4B] dark:text-[#A6C0B0]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Dynamic Activity Panels */}
        <div className="space-y-3">
          {includeFeedback && (
            <div className="p-3.5 rounded-xl border border-[#BBF7D0] dark:border-[#1F3D2C] bg-[#F8FCF9] dark:bg-[#13291E] space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[#0D6E47] dark:text-[#34D399]">Customer Feedback Details</span>
                <div className="flex gap-1">
                  {(['Positive', 'Neutral', 'Negative'] as const).map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setSentiment(s)}
                      className={`px-2 py-1 rounded-lg text-[11px] font-semibold cursor-pointer ${
                        sentiment === s
                          ? 'bg-[#0D6E47] text-white'
                          : 'bg-white dark:bg-[#0F1C15] text-[#425B4B] dark:text-[#A6C0B0]'
                      }`}
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <select
                  value={productName}
                  onChange={(e) => setProductName(e.target.value)}
                  className={inputCls}
                >
                  {SIDS_FARM_PRODUCTS.map((p: any) => (
                    <option key={p.name} value={p.name}>{p.name}</option>
                  ))}
                </select>
                <input
                  type="text"
                  value={feedbackText}
                  onChange={(e) => setFeedbackText(e.target.value)}
                  placeholder="Feedback remark..."
                  className={inputCls}
                />
              </div>
            </div>
          )}

          {includeSale && (
            <div className="p-3.5 rounded-xl border border-[#BBF7D0] dark:border-[#1F3D2C] bg-[#F8FCF9] dark:bg-[#13291E] space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[#0D6E47] dark:text-[#34D399]">
                  Multi-Product Sale Details (Add 2-3 products &amp; Ghee Offers)
                </span>
                <button
                  type="button"
                  onClick={handleAddSaleItem}
                  className="px-2.5 py-1.5 bg-[#0D6E47] hover:bg-[#095436] text-white rounded-lg text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Another Product
                </button>
              </div>

              <div className="space-y-2.5">
                {saleItems.map((item, idx) => {
                  const isGhee = item.productName.toLowerCase().includes('ghee');
                  const itemTotal = item.unitsSold * item.unitPrice * (1 - item.discountPercent / 100);
                  return (
                    <div
                      key={idx}
                      className="p-3 bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl space-y-2.5"
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center">
                        <div className="sm:col-span-4">
                          <label className="block text-[10px] text-[#617869] mb-0.5">Product</label>
                          <select
                            value={item.productName}
                            onChange={(e) => handleUpdateSaleItem(idx, 'productName', e.target.value)}
                            className={inputCls}
                          >
                            {SIDS_FARM_PRODUCTS.map((p: any) => (
                              <option key={p.name} value={p.name}>
                                {p.name} (₹{p.priceInr})
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="sm:col-span-2">
                          <label className="block text-[10px] text-[#617869] mb-0.5">Units</label>
                          <input
                            type="number"
                            min={1}
                            value={item.unitsSold}
                            onChange={(e) => handleUpdateSaleItem(idx, 'unitsSold', e.target.value)}
                            className={`${inputCls} font-mono`}
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="block text-[10px] text-[#617869] mb-0.5">Price (₹)</label>
                          <input
                            type="number"
                            min={0}
                            value={item.unitPrice}
                            onChange={(e) => handleUpdateSaleItem(idx, 'unitPrice', e.target.value)}
                            className={`${inputCls} font-mono`}
                          />
                        </div>

                        {isGhee ? (
                          <div className="sm:col-span-3">
                            <label className="block text-[10px] text-[#0D6E47] dark:text-[#34D399] font-bold mb-0.5">
                              Ghee Offer Discount
                            </label>
                            <select
                              value={item.discountPercent}
                              onChange={(e) => handleUpdateSaleItem(idx, 'discountPercent', Number(e.target.value))}
                              className={inputCls}
                            >
                              <option value={0}>0% (No Discount)</option>
                              <option value={10}>10% OFF</option>
                              <option value={20}>20% OFF</option>
                              <option value={30}>30% OFF</option>
                              <option value={40}>40% OFF</option>
                            </select>
                          </div>
                        ) : (
                          <div className="sm:col-span-3">
                            <label className="block text-[10px] text-[#617869] mb-0.5">Discount</label>
                            <select
                              value={item.discountPercent}
                              onChange={(e) => handleUpdateSaleItem(idx, 'discountPercent', Number(e.target.value))}
                              className={inputCls}
                            >
                              <option value={0}>0%</option>
                              <option value={10}>10% OFF</option>
                              <option value={20}>20% OFF</option>
                            </select>
                          </div>
                        )}

                        <div className="sm:col-span-1 flex justify-end">
                          {saleItems.length > 1 && (
                            <button
                              type="button"
                              onClick={() => handleRemoveSaleItem(idx)}
                              className="p-2 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 rounded-lg cursor-pointer"
                              title="Remove item"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="flex justify-between items-center text-[11px] text-[#617869] pt-1 border-t border-[#D7E2D8] dark:border-[#223A2C]">
                        <span>Subtotal for this item:</span>
                        <span className="font-mono font-bold text-[#0D6E47] dark:text-[#34D399]">
                          ₹{Math.round(itemTotal).toLocaleString('en-IN')}
                          {item.discountPercent > 0 && ` (${item.discountPercent}% discount applied)`}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {includeTesting && (
            <div className="p-3.5 rounded-xl border border-[#BBF7D0] dark:border-[#1F3D2C] bg-[#F8FCF9] dark:bg-[#13291E] space-y-3">
              <span className="font-semibold text-[#0D6E47] dark:text-[#34D399]">New Product Tasting / Testing</span>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <select
                  value={selectedLaunchProduct}
                  onChange={(e) => setSelectedLaunchProduct(e.target.value)}
                  className={inputCls}
                >
                  {DEFAULT_LAUNCH_PRODUCTS.map((p: any) => (
                    <option key={p.name} value={p.name}>{p.name}</option>
                  ))}
                </select>
                <div className="flex items-center gap-2">
                  <span className="text-[#617869]">Taste ({tasteRating}/5★):</span>
                  <input
                    type="range"
                    min={1}
                    max={5}
                    value={tasteRating}
                    onChange={(e) => setTasteRating(Number(e.target.value))}
                    className="accent-[#0D6E47]"
                  />
                </div>
                <select
                  value={purchaseIntent}
                  onChange={(e) => setPurchaseIntent(e.target.value as any)}
                  className={inputCls}
                >
                  <option value="Will Buy">Will Buy</option>
                  <option value="Maybe">Maybe</option>
                  <option value="Unlikely">Unlikely</option>
                </select>
              </div>
            </div>
          )}

          {includeRecharge && (
            <div className="p-3.5 rounded-xl border border-[#BBF7D0] dark:border-[#1F3D2C] bg-[#F8FCF9] dark:bg-[#13291E] space-y-3">
              <span className="font-semibold text-[#0D6E47] dark:text-[#34D399]">App Install &amp; Recharge with Coupon Code Given</span>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] text-[#617869] mb-1">Recharge Amount (₹)</label>
                  <input
                    type="number"
                    min={100}
                    step={100}
                    value={rechargeAmount}
                    onChange={(e) => setRechargeAmount(Number(e.target.value))}
                    className={`${inputCls} font-mono`}
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[#617869] mb-1">Subscription Plan</label>
                  <select
                    value={planType}
                    onChange={(e) => setPlanType(e.target.value)}
                    className={inputCls}
                  >
                    <option value="30-Day A2 Subscription">30-Day A2 Subscription</option>
                    <option value="Monthly Wallet">Monthly Wallet</option>
                    <option value="Trial Starter Pack">Trial Starter Pack</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-[#0D6E47] dark:text-[#34D399] font-bold mb-1">
                    Coupon Code Given * (Type custom code or tap preset)
                  </label>
                  <VoiceTextField
                    value={couponCodeGiven}
                    onValueChange={setCouponCodeGiven}
                    placeholder="e.g. GHEE20, SUMMER50..."
                    className={`${inputCls} font-mono`}
                  />
                  <div className="flex flex-wrap gap-1 mt-1.5">
                    {['GHEE10', 'GHEE20', 'GHEE30', 'GHEE40', 'TRIAL50', 'WELCOME100', 'BTL_SPECIAL', 'NONE'].map((cpn) => (
                      <button
                        key={cpn}
                        type="button"
                        onClick={() => setCouponCodeGiven(cpn)}
                        className={`px-2 py-0.5 rounded-lg text-[10px] font-mono font-semibold cursor-pointer border ${
                          couponCodeGiven === cpn
                            ? 'bg-[#0D6E47] text-white border-[#0D6E47]'
                            : 'bg-white dark:bg-[#0F1C15] text-[#0C1C12] dark:text-[#ECFDF4] border-[#D7E2D8] dark:border-[#223A2C]'
                        }`}
                      >
                        {cpn}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {includeCoupon && (
            <div className="p-3.5 rounded-xl border border-[#BBF7D0] dark:border-[#1F3D2C] bg-[#F8FCF9] dark:bg-[#13291E] space-y-3">
              <span className="font-semibold text-[#0D6E47] dark:text-[#34D399]">Farm Visit Pass Coupons</span>
              <div className="flex items-center gap-3">
                <span className="text-[#617869]">Coupons Given:</span>
                {[1, 2, 3, 4, 5].map((cnt) => (
                  <button
                    key={cnt}
                    type="button"
                    onClick={() => setCouponsCount(cnt)}
                    className={`px-3 py-1.5 rounded-xl border font-mono font-semibold cursor-pointer ${
                      couponsCount === cnt
                        ? 'bg-[#0D6E47] text-white border-[#0D6E47]'
                        : 'bg-white dark:bg-[#0F1C15] text-[#0C1C12] border-[#D7E2D8]'
                    }`}
                  >
                    {cnt}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {successMsg && (
          <div className="p-3 bg-[#ECFDF5] border border-[#BBF7D0] rounded-xl text-xs text-[#065F46] flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}
        {errorMsg && (
          <div className="p-3 bg-[#FEF2F2] border border-[#FECACA] rounded-xl text-xs text-[#991B1B]">
            {errorMsg}
          </div>
        )}

        <div className="flex items-center justify-end pt-2">
          <button
            type="submit"
            disabled={submitting}
            className="px-6 py-3 min-h-[46px] bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] text-white rounded-xl font-semibold disabled:opacity-50 cursor-pointer whitespace-nowrap transition-colors"
          >
            {submitting ? 'Saving All Actions...' : 'Save All Customer Actions (1 Tap)'}
          </button>
        </div>
      </form>
    </div>
  );
};
