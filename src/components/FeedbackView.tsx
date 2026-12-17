import React, { useEffect, useRef, useState } from 'react';
import { Check, CheckCircle2, ChevronDown, ChevronUp, Copy, Eye, Mic, MicOff, Phone, Sparkles, X } from 'lucide-react';
import { SIDS_FARM_PRODUCTS } from '../data/sidsFarmCatalog';
import { apiFetch } from '../lib/api';
import { createFeedbackFs, listEventsFs, listFeedbackFs, updateFeedbackResolutionFs } from '../lib/firestoreStore';
import { getTodayIsoLocal } from '../lib/weekUtils';
import { BtlEvent, DbUser, FeedbackItem } from '../types';
import { VoiceTextField } from './VoiceInputTools';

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

const PRODUCTS = SIDS_FARM_PRODUCTS.map((p) => p.name);

export const FeedbackView: React.FC<{ currentUser: DbUser }> = ({ currentUser }) => {
  const [items, setItems] = useState<FeedbackItem[]>([]);
  const [events, setEvents] = useState<BtlEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [sentimentFilter, setSentimentFilter] = useState('ALL');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [search, setSearch] = useState('');

  const [form, setForm] = useState({
    eventId: '',
    customerName: '',
    customerContact: '',
    contactConsent: false,
    location: '',
    product: PRODUCTS[0],
    feedbackDate: getTodayIsoLocal(),
    category: 'Taste',
    feedbackText: '',
    sentiment: 'Positive',
    severity: 'Low',
    followUpRequired: false,
  });

  const [recording, setRecording] = useState(false);
  const [classifying, setClassifying] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [showOptional, setShowOptional] = useState(false);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedFeedback, setSelectedFeedback] = useState<FeedbackItem | null>(null);
  const [copiedPhone, setCopiedPhone] = useState(false);
  const recognitionRef = useRef<any>(null);

  const loadData = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [fbList, evList] = await Promise.all([
        listFeedbackFs(),
        listEventsFs({ scope: 'all', userRole: currentUser.roleName }),
      ]);
      setItems(fbList);
      setEvents(evList);
      if (!form.eventId && evList.length > 0) {
        setForm((prev) => ({
          ...prev,
          eventId: evList[0].id,
          location: evList[0].location,
        }));
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const toggleVoiceInput = () => {
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setError('Voice-to-text is not supported in this browser. Please type the feedback directly.');
      return;
    }

    if (recording && recognitionRef.current) {
      recognitionRef.current.stop();
      setRecording(false);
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
      setForm((prev) => ({ ...prev, feedbackText: (prev.feedbackText + ' ' + transcript).trim() }));
    };
    recognition.onerror = () => setRecording(false);
    recognition.onend = () => setRecording(false);
    recognitionRef.current = recognition;
    recognition.start();
    setRecording(true);
  };

  const handleAiClassify = async () => {
    if (!form.feedbackText.trim()) return;
    setClassifying(true);
    setError(null);
    try {
      const res = await apiFetch('/api/ai/classify-feedback', {
        method: 'POST',
        body: JSON.stringify({ feedbackText: form.feedbackText, product: form.product }),
      });
      setForm((prev) => ({
        ...prev,
        category: FEEDBACK_CATEGORIES.includes(res.category) ? res.category : prev.category,
        sentiment: ['Positive', 'Negative', 'Neutral'].includes(res.sentiment) ? res.sentiment : prev.sentiment,
        severity: ['Low', 'Medium', 'High', 'Critical'].includes(res.severity) ? res.severity : prev.severity,
        followUpRequired: Boolean(res.followUpRequired),
      }));
    } catch (err: any) {
      setError(err.message);
    } finally {
      setClassifying(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.eventId) return;
    const finalFeedbackText =
      form.feedbackText.trim() ||
      `Customer shared ${form.sentiment.toLowerCase()} feedback on ${form.product} (${form.category}).`;
    setSubmitting(true);
    setError(null);
    setSuccessMsg(null);
    try {
      await createFeedbackFs(currentUser, {
        ...form,
        feedbackText: finalFeedbackText,
      });
      setForm((prev) => ({
        ...prev,
        customerName: '',
        customerContact: '',
        contactConsent: false,
        feedbackText: '',
        followUpRequired: false,
        severity: 'Low',
      }));
      setSuccessMsg('Feedback saved! Ready for next customer.');
      await loadData(true);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleResolutionUpdate = async (id: string, resolutionStatus: string) => {
    try {
      await updateFeedbackResolutionFs(id, resolutionStatus);
      await loadData(true);
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleCopyPhone = (phone: string) => {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(phone).catch(() => {});
    }
    setCopiedPhone(true);
    setTimeout(() => setCopiedPhone(false), 1800);
  };

  const filtered = items.filter((item) => {
    if (sentimentFilter !== 'ALL' && item.sentiment !== sentimentFilter) return false;
    if (categoryFilter !== 'ALL' && item.category !== categoryFilter) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return (
        item.feedbackText.toLowerCase().includes(q) ||
        item.product.toLowerCase().includes(q) ||
        item.location.toLowerCase().includes(q) ||
        (item.customerName || '').toLowerCase().includes(q) ||
        (item.customerContact || '').toLowerCase().includes(q) ||
        (item.feedbackCode || '').toLowerCase().includes(q) ||
        (item.eventCode || '').toLowerCase().includes(q) ||
        (item.eventName || '').toLowerCase().includes(q)
      );
    }
    return true;
  });

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Mobile-friendly Quick Feedback Form (<5s capture) */}
      <form onSubmit={handleSubmit} className="lg:col-span-5 bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-5 space-y-3.5 text-xs">
        <div>
          <h2 className="text-base font-display font-bold text-[#0C1C12] dark:text-[#ECFDF4]">Quick Customer Feedback</h2>
          <p className="text-[11px] text-[#617869] dark:text-[#7C9887]">Tap mood, product &amp; a quick remark — or use Voice Note.</p>
        </div>

        {successMsg && (
          <div className="p-2.5 bg-[#F0F7F2] dark:bg-[#13291E] border border-[#BBF7D0] dark:border-[#1F3D2C] rounded-xl text-[#0D6E47] dark:text-[#34D399] flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}
        {error && (
          <div className="p-3 bg-[#FEF2F2] dark:bg-[#2A1215] border border-[#FECACA] dark:border-[#7F1D1D] rounded-xl text-[#991B1B] dark:text-[#FCA5A5]">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Event *</label>
            <select
              required
              value={form.eventId}
              onChange={(e) => {
                const ev = events.find((x) => x.id === e.target.value);
                setForm({ ...form, eventId: e.target.value, location: ev?.location || form.location });
              }}
              className="w-full min-h-[42px] px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
            >
              <option value="">Select event...</option>
              {events.map((ev) => (
                <option key={ev.id} value={ev.id}>
                  {ev.eventCode} — {ev.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Product *</label>
            <select
              value={form.product}
              onChange={(e) => setForm({ ...form, product: e.target.value })}
              className="w-full min-h-[42px] px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
            >
              {PRODUCTS.map((p) => (
                <option key={p} value={p}>{p}</option>
              ))}
            </select>
          </div>
        </div>

        {/* Popular Product Quick Chips */}
        <div className="flex flex-wrap gap-1.5">
          {PRODUCTS.slice(0, 4).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setForm({ ...form, product: p })}
              className={`min-h-[34px] px-2.5 py-1 rounded-lg border text-[11px] font-medium cursor-pointer transition-colors ${
                form.product === p
                  ? 'bg-[#E6F4EA] dark:bg-[#13291E] border-[#0D6E47] dark:border-[#34D399] text-[#0D6E47] dark:text-[#34D399] font-semibold'
                  : 'bg-[#FAFDFB] dark:bg-[#122219] border-[#D7E2D8] dark:border-[#223A2C] text-[#425B4B] dark:text-[#A6C0B0]'
              }`}
            >
              {p}
            </button>
          ))}
        </div>

        {/* 1-Tap Sentiment Buttons */}
        <div>
          <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1.5">Customer Mood *</label>
          <div className="grid grid-cols-3 gap-2">
            {(['Positive', 'Neutral', 'Negative'] as const).map((sent) => {
              const active = form.sentiment === sent;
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
                    setForm((p) => ({
                      ...p,
                      sentiment: sent,
                      severity: sent === 'Negative' ? 'Medium' : 'Low',
                      followUpRequired: sent === 'Negative' ? true : p.followUpRequired,
                    }))
                  }
                  className={`min-h-[42px] px-3 py-2 rounded-xl border font-semibold cursor-pointer transition-colors ${
                    active
                      ? activeCls
                      : 'bg-white dark:bg-[#122219] border-[#D7E2D8] dark:border-[#223A2C] text-[#0C1C12] dark:text-[#ECFDF4]'
                  }`}
                >
                  {sent}
                </button>
              );
            })}
          </div>
        </div>

        {/* 1-Tap Quick Remarks + Voice Note + AI Classify */}
        <div>
          <div className="flex items-center justify-between mb-1.5 gap-2">
            <label className="font-medium text-[#0C1C12] dark:text-[#ECFDF4]">Quick Remarks / Words</label>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={toggleVoiceInput}
                className={`flex items-center gap-1 px-2.5 py-1.5 min-h-[34px] rounded-lg border text-[11px] font-medium cursor-pointer transition-colors ${
                  recording
                    ? 'bg-[#DC2626] text-white border-[#DC2626]'
                    : 'bg-[#FAFDFB] dark:bg-[#122219] border-[#D7E2D8] dark:border-[#223A2C] text-[#0C1C12] dark:text-[#ECFDF4]'
                }`}
              >
                {recording ? <MicOff className="w-3 h-3" /> : <Mic className="w-3 h-3" />}
                {recording ? 'Stop' : 'Voice'}
              </button>
              <button
                type="button"
                onClick={handleAiClassify}
                disabled={classifying || !form.feedbackText.trim()}
                className="flex items-center gap-1 px-2.5 py-1.5 min-h-[34px] rounded-lg border border-[#0D6E47] dark:border-[#34D399] text-[#0D6E47] dark:text-[#34D399] text-[11px] font-medium cursor-pointer disabled:opacity-40 hover:bg-[#F0F7F2] dark:hover:bg-[#15261D] transition-colors"
              >
                <Sparkles className="w-3 h-3" />
                {classifying ? 'Tagging...' : 'AI Tag'}
              </button>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5 mb-2">
            {[
              { label: 'Loved taste & freshness', cat: 'Taste', sent: 'Positive' },
              { label: 'Pure & creamy quality', cat: 'Product Quality', sent: 'Positive' },
              { label: 'Wants daily subscription', cat: 'Availability', sent: 'Positive' },
              { label: 'Price feels slightly high', cat: 'Pricing', sent: 'Neutral' },
              { label: 'Delivery timing query', cat: 'Delivery', sent: 'Neutral' },
              { label: 'Needs better packaging', cat: 'Packaging', sent: 'Negative' },
            ].map((chip) => {
              const active = form.feedbackText.includes(chip.label);
              return (
                <button
                  key={chip.label}
                  type="button"
                  onClick={() =>
                    setForm((p) => ({
                      ...p,
                      feedbackText: active
                        ? p.feedbackText.replace(chip.label, '').replace(/^[,\s]+|[,\s]+$/g, '').trim()
                        : p.feedbackText.trim()
                        ? `${p.feedbackText.trim()}, ${chip.label}`
                        : chip.label,
                      category: chip.cat,
                      sentiment: chip.sent,
                    }))
                  }
                  className={`min-h-[34px] px-2.5 py-1 rounded-lg border text-[11px] font-medium cursor-pointer transition-colors ${
                    active
                      ? 'bg-[#0D6E47] text-white border-[#0D6E47] dark:bg-[#10B981] dark:text-[#04120B] dark:border-[#10B981]'
                      : 'bg-white dark:bg-[#122219] border-[#D7E2D8] dark:border-[#223A2C] text-[#0C1C12] dark:text-[#ECFDF4]'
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
            value={form.feedbackText}
            onChange={(e) => setForm({ ...form, feedbackText: e.target.value })}
            placeholder="Optional short customer words — or tap mood + remark above and submit..."
            className="w-full px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] placeholder:text-[#617869] dark:placeholder:text-[#7C9887] focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
          />
        </div>

        {/* Collapsible Optional Fields */}
        <div className="border border-[#E2EAE3] dark:border-[#1F3528] rounded-xl bg-[#FAFDFB] dark:bg-[#122219]">
          <button
            type="button"
            onClick={() => setShowOptional((v) => !v)}
            className="w-full flex items-center justify-between px-3 py-2.5 min-h-[40px] text-[11px] font-medium text-[#425B4B] dark:text-[#A6C0B0] cursor-pointer"
          >
            <span>Optional: Customer Mobile, Category ({form.category}) &amp; Follow-up</span>
            {showOptional ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>
          {showOptional && (
            <div className="px-3 pb-3 pt-1.5 space-y-3 border-t border-[#E2EAE3] dark:border-[#1F3528]">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Category</label>
                  <select
                    value={form.category}
                    onChange={(e) => setForm({ ...form, category: e.target.value })}
                    className="w-full px-2 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#0F1C15] text-[#0C1C12] dark:text-[#ECFDF4]"
                  >
                    {FEEDBACK_CATEGORIES.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Severity</label>
                  <select
                    value={form.severity}
                    onChange={(e) => setForm({ ...form, severity: e.target.value })}
                    className="w-full px-2 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#0F1C15] text-[#0C1C12] dark:text-[#ECFDF4]"
                  >
                    <option value="Low">Low</option>
                    <option value="Medium">Medium</option>
                    <option value="High">High</option>
                    <option value="Critical">Critical</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Customer Name</label>
                  <VoiceTextField
                    value={form.customerName}
                    onValueChange={(val) => setForm({ ...form, customerName: val })}
                    placeholder="e.g., Ananya Sharma"
                    className="w-full px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#0F1C15] text-[#0C1C12] dark:text-[#ECFDF4]"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Customer Mobile</label>
                  <VoiceTextField
                    type="tel"
                    inputMode="tel"
                    voiceMode="tel"
                    value={form.customerContact}
                    onValueChange={(val) =>
                      setForm({
                        ...form,
                        customerContact: val,
                        contactConsent: val.trim().length > 0 ? true : form.contactConsent,
                      })
                    }
                    placeholder="10-digit mobile"
                    className="w-full px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#0F1C15] text-[#0C1C12] dark:text-[#ECFDF4] font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Location</label>
                  <VoiceTextField
                    value={form.location}
                    onValueChange={(val) => setForm({ ...form, location: val })}
                    className="w-full px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#0F1C15] text-[#0C1C12] dark:text-[#ECFDF4]"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Feedback Date</label>
                  <input
                    type="date"
                    value={form.feedbackDate}
                    onChange={(e) => setForm({ ...form, feedbackDate: e.target.value })}
                    className="w-full px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#0F1C15] text-[#0C1C12] dark:text-[#ECFDF4] font-mono"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="flex items-center gap-2 text-[#0C1C12] dark:text-[#ECFDF4] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.contactConsent}
                    onChange={(e) => setForm({ ...form, contactConsent: e.target.checked })}
                    className="accent-[#0D6E47] dark:accent-[#10B981]"
                  />
                  Customer consented to store mobile for follow-up
                </label>
                <label className="flex items-center gap-2 text-[#0C1C12] dark:text-[#ECFDF4] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.followUpRequired}
                    onChange={(e) => setForm({ ...form, followUpRequired: e.target.checked })}
                    className="accent-[#0D6E47] dark:accent-[#10B981]"
                  />
                  Create follow-up task for team resolution
                </label>
              </div>
            </div>
          )}
        </div>

        <button
          type="submit"
          disabled={submitting || !form.eventId}
          className="w-full py-3 min-h-[46px] bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:hover:bg-[#059669] text-white dark:text-[#04120B] rounded-xl font-semibold cursor-pointer disabled:opacity-50 transition-colors"
        >
          {submitting ? 'Saving Feedback...' : 'Submit Customer Feedback'}
        </button>
      </form>

      {/* Feedback Feed & Follow-up Queue */}
      <div className="lg:col-span-7 space-y-4">
        <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-4 flex flex-wrap items-center gap-2 text-xs">
          <VoiceTextField
            type="search"
            voiceMode="search"
            wrapperClassName="flex-1 min-w-[180px]"
            value={search}
            onValueChange={setSearch}
            placeholder="Search feedback, mobile number, customer, product..."
            className="px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] placeholder:text-[#617869] dark:placeholder:text-[#7C9887] focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
          />
          <select
            value={sentimentFilter}
            onChange={(e) => setSentimentFilter(e.target.value)}
            className="px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
          >
            <option value="ALL">All Sentiments</option>
            <option value="Positive">Positive</option>
            <option value="Neutral">Neutral</option>
            <option value="Negative">Negative</option>
          </select>
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
          >
            <option value="ALL">All Categories</option>
            {FEEDBACK_CATEGORIES.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        </div>

        <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl divide-y divide-[#D7E2D8] dark:divide-[#1F3528]">
          {loading ? (
            <div className="p-8 text-center text-xs text-[#425B4B] dark:text-[#A6C0B0]">Loading customer feedback...</div>
          ) : filtered.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#425B4B] dark:text-[#A6C0B0]">No customer feedback records match your filter.</div>
          ) : (
            filtered.map((fb) => (
              <div
                key={fb.id}
                onClick={() => setSelectedFeedback(fb)}
                className="p-4 text-xs space-y-2 hover:bg-[#FAFDFB] dark:hover:bg-[#122219] cursor-pointer transition-colors"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-medium text-[#0C1C12] dark:text-[#ECFDF4]">
                    <span className="font-mono text-[#0D6E47] dark:text-[#34D399]">{fb.feedbackCode}</span> · {fb.product} · {fb.category}
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`font-semibold ${
                        fb.sentiment === 'Positive'
                          ? 'text-[#0D6E47] dark:text-[#34D399]'
                          : fb.sentiment === 'Negative'
                            ? 'text-[#DC2626] dark:text-[#FCA5A5]'
                            : 'text-[#425B4B] dark:text-[#A6C0B0]'
                      }`}
                    >
                      {fb.sentiment}
                    </span>
                    <span className="text-[#617869] dark:text-[#7C9887]">·</span>
                    <span
                      className={
                        fb.severity === 'Critical' || fb.severity === 'High'
                          ? 'text-[#DC2626] dark:text-[#FCA5A5] font-semibold'
                          : 'text-[#425B4B] dark:text-[#A6C0B0]'
                      }
                    >
                      {fb.severity} Severity
                    </span>
                  </div>
                </div>
                <p className="text-[#0C1C12] dark:text-[#ECFDF4] leading-relaxed">"{fb.feedbackText}"</p>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">
                  <div className="flex flex-wrap items-center gap-2">
                    <span>
                      {fb.eventCode} ({fb.location}) · {fb.feedbackDate} · Customer: <strong className="text-[#0C1C12] dark:text-[#ECFDF4]">{fb.customerName || 'Anonymous'}</strong>
                    </span>
                    {fb.customerContact && (
                      <a
                        href={`tel:${fb.customerContact}`}
                        onClick={(e) => e.stopPropagation()}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#E8F5ED] dark:bg-[#132E20] border border-[#BFE3CD] dark:border-[#235239] text-[#0D6E47] dark:text-[#34D399] font-mono font-semibold hover:underline"
                      >
                        <Phone className="w-3 h-3" />
                        {fb.customerContact}
                      </a>
                    )}
                  </div>
                  <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      onClick={() => setSelectedFeedback(fb)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-[#D7E2D8] dark:border-[#223A2C] text-[#0D6E47] dark:text-[#34D399] hover:bg-[#F0F7F2] dark:hover:bg-[#15261D] font-medium cursor-pointer"
                    >
                      <Eye className="w-3 h-3" />
                      View
                    </button>
                    <span>Resolution:</span>
                    <select
                      value={fb.resolutionStatus}
                      onChange={(e) => handleResolutionUpdate(fb.id, e.target.value)}
                      className="px-2.5 py-1 border border-[#D7E2D8] dark:border-[#223A2C] rounded-lg bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] text-[11px]"
                    >
                      <option value="Open">Open</option>
                      <option value="In Progress">In Progress</option>
                      <option value="Resolved">Resolved</option>
                      <option value="Closed">Closed</option>
                    </select>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Particular Feedback Detail Modal */}
      {selectedFeedback && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setSelectedFeedback(null)}
        >
          <div
            className="w-full max-w-lg bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl shadow-xl overflow-hidden text-xs"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-[#D7E2D8] dark:border-[#1F3528] flex items-center justify-between gap-3">
              <div>
                <div className="font-mono text-[11px] font-semibold text-[#0D6E47] dark:text-[#34D399]">
                  {selectedFeedback.feedbackCode}
                </div>
                <h3 className="text-base font-display font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
                  Customer Feedback Details
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedFeedback(null)}
                className="p-1.5 rounded-lg text-[#425B4B] dark:text-[#A6C0B0] hover:bg-[#F0F7F2] dark:hover:bg-[#15261D] cursor-pointer"
                aria-label="Close feedback details"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-xl bg-[#FAFDFB] dark:bg-[#122219] border border-[#D7E2D8] dark:border-[#1F3528]">
                <div>
                  <div className="text-[11px] text-[#617869] dark:text-[#7C9887]">Customer Name</div>
                  <div className="mt-0.5 font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                    {selectedFeedback.customerName || 'Anonymous'}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[#617869] dark:text-[#7C9887]">Customer Mobile Number</div>
                  {selectedFeedback.customerContact ? (
                    <div className="mt-0.5 flex items-center gap-2 flex-wrap">
                      <a
                        href={`tel:${selectedFeedback.customerContact}`}
                        className="inline-flex items-center gap-1.5 font-mono font-bold text-sm text-[#0D6E47] dark:text-[#34D399] hover:underline"
                      >
                        <Phone className="w-3.5 h-3.5" />
                        {selectedFeedback.customerContact}
                      </a>
                      <button
                        type="button"
                        onClick={() => handleCopyPhone(selectedFeedback.customerContact!)}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-[#D7E2D8] dark:border-[#223A2C] bg-white dark:bg-[#0F1C15] text-[10px] font-medium text-[#0C1C12] dark:text-[#ECFDF4] cursor-pointer"
                      >
                        {copiedPhone ? <Check className="w-3 h-3 text-[#16A34A]" /> : <Copy className="w-3 h-3" />}
                        {copiedPhone ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                  ) : (
                    <div className="mt-0.5 text-[#617869] dark:text-[#7C9887]">
                      {selectedFeedback.contactConsent ? 'Not accessible or empty' : 'Not provided'}
                    </div>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <div className="text-[11px] text-[#617869] dark:text-[#7C9887]">Product & Category</div>
                  <div className="mt-0.5 font-medium text-[#0C1C12] dark:text-[#ECFDF4]">
                    {selectedFeedback.product} · {selectedFeedback.category}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[#617869] dark:text-[#7C9887]">Sentiment & Severity</div>
                  <div className="mt-0.5 font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                    {selectedFeedback.sentiment} · {selectedFeedback.severity}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[#617869] dark:text-[#7C9887]">Event & Location</div>
                  <div className="mt-0.5 font-medium text-[#0C1C12] dark:text-[#ECFDF4]">
                    {selectedFeedback.eventCode || ''} {selectedFeedback.eventName ? `— ${selectedFeedback.eventName}` : ''} ({selectedFeedback.location})
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[#617869] dark:text-[#7C9887]">Date & Recorded By</div>
                  <div className="mt-0.5 font-medium text-[#0C1C12] dark:text-[#ECFDF4]">
                    <span className="font-mono">{selectedFeedback.feedbackDate}</span>
                    {selectedFeedback.assignedMemberName ? ` · ${selectedFeedback.assignedMemberName}` : ''}
                  </div>
                </div>
              </div>

              <div>
                <div className="text-[11px] text-[#617869] dark:text-[#7C9887] mb-1">Customer Feedback</div>
                <div className="p-3.5 rounded-xl bg-[#FAFDFB] dark:bg-[#122219] border border-[#D7E2D8] dark:border-[#1F3528] text-[#0C1C12] dark:text-[#ECFDF4] leading-relaxed">
                  "{selectedFeedback.feedbackText}"
                </div>
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-[#D7E2D8] dark:border-[#1F3528]">
                <span className="text-[11px] text-[#617869] dark:text-[#7C9887]">
                  Follow-up Required: <strong className="text-[#0C1C12] dark:text-[#ECFDF4]">{selectedFeedback.followUpRequired ? 'Yes' : 'No'}</strong>
                </span>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">Status:</span>
                  <select
                    value={selectedFeedback.resolutionStatus}
                    onChange={async (e) => {
                      const nextStatus = e.target.value;
                      setSelectedFeedback({ ...selectedFeedback, resolutionStatus: nextStatus });
                      await handleResolutionUpdate(selectedFeedback.id, nextStatus);
                    }}
                    className="px-2.5 py-1.5 border border-[#D7E2D8] dark:border-[#223A2C] rounded-lg bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] text-xs"
                  >
                    <option value="Open">Open</option>
                    <option value="In Progress">In Progress</option>
                    <option value="Resolved">Resolved</option>
                    <option value="Closed">Closed</option>
                  </select>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
