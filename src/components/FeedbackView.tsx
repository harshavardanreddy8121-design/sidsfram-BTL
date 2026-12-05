import React, { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Sparkles } from 'lucide-react';
import { SIDS_FARM_PRODUCTS } from '../data/sidsFarmCatalog';
import { apiFetch } from '../lib/api';
import { createFeedbackFs, listEventsFs, listFeedbackFs, updateFeedbackResolutionFs } from '../lib/firestoreStore';
import { getTodayIsoLocal } from '../lib/weekUtils';
import { BtlEvent, DbUser, FeedbackItem } from '../types';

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
  const [error, setError] = useState<string | null>(null);
  const recognitionRef = useRef<any>(null);

  const loadData = async () => {
    setLoading(true);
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
      setLoading(false);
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
    setSubmitting(true);
    setError(null);
    try {
      await createFeedbackFs(currentUser, form);
      setForm((prev) => ({
        ...prev,
        customerName: '',
        customerContact: '',
        contactConsent: false,
        feedbackText: '',
        followUpRequired: false,
      }));
      await loadData();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleResolutionUpdate = async (id: string, resolutionStatus: string) => {
    try {
      await updateFeedbackResolutionFs(id, resolutionStatus);
      await loadData();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const filtered = items.filter((item) => {
    if (sentimentFilter !== 'ALL' && item.sentiment !== sentimentFilter) return false;
    if (categoryFilter !== 'ALL' && item.category !== categoryFilter) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return (
        item.feedbackText.toLowerCase().includes(q) ||
        item.product.toLowerCase().includes(q) ||
        item.location.toLowerCase().includes(q)
      );
    }
    return true;
  });

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Mobile-friendly Entry Form */}
      <form onSubmit={handleSubmit} className="lg:col-span-5 bg-white border border-[#E2EAE3] rounded-xl p-5 space-y-4 text-xs">
        <h2 className="text-sm font-semibold text-[#111C14]">Record Customer Feedback</h2>

        {error && <div className="p-3 bg-[#FEF2F2] border border-[#FECACA] rounded-lg text-[#991B1B]">{error}</div>}

        <div>
          <label className="block font-medium text-[#111C14] mb-1">Event *</label>
          <select
            required
            value={form.eventId}
            onChange={(e) => {
              const ev = events.find((x) => x.id === e.target.value);
              setForm({ ...form, eventId: e.target.value, location: ev?.location || form.location });
            }}
            className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white"
          >
            <option value="">Select event...</option>
            {events.map((ev) => (
              <option key={ev.id} value={ev.id}>
                {ev.eventCode} — {ev.name}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block font-medium text-[#111C14] mb-1">Product *</label>
            <select
              value={form.product}
              onChange={(e) => setForm({ ...form, product: e.target.value })}
              className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white"
            >
              {PRODUCTS.map((p) => (
                <option key={p} value={p}>{p}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-medium text-[#111C14] mb-1">Location</label>
            <input
              value={form.location}
              onChange={(e) => setForm({ ...form, location: e.target.value })}
              className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg"
            />
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between mb-1">
            <label className="font-medium text-[#111C14]">Customer Feedback (Original Words) *</label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={toggleVoiceInput}
                className={`flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-medium cursor-pointer ${
                  recording ? 'bg-[#DC2626] text-white border-[#DC2626]' : 'bg-[#F8FAF8] border-[#E2EAE3] text-[#111C14]'
                }`}
              >
                {recording ? <MicOff className="w-3 h-3" /> : <Mic className="w-3 h-3" />}
                {recording ? 'Stop Voice' : 'Voice Note'}
              </button>
              <button
                type="button"
                onClick={handleAiClassify}
                disabled={classifying || !form.feedbackText.trim()}
                className="flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#166534] text-[#166534] text-[11px] font-medium cursor-pointer disabled:opacity-40"
              >
                <Sparkles className="w-3 h-3" />
                {classifying ? 'Classifying...' : 'AI Classify'}
              </button>
            </div>
          </div>
          <textarea
            required
            rows={4}
            value={form.feedbackText}
            onChange={(e) => setForm({ ...form, feedbackText: e.target.value })}
            placeholder="Record exact consumer comments..."
            className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg"
          />
        </div>

        <div className="grid grid-cols-3 gap-2">
          <div>
            <label className="block font-medium text-[#111C14] mb-1">Category</label>
            <select
              value={form.category}
              onChange={(e) => setForm({ ...form, category: e.target.value })}
              className="w-full px-2 py-2 border border-[#E2EAE3] rounded-lg bg-white"
            >
              {FEEDBACK_CATEGORIES.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-medium text-[#111C14] mb-1">Sentiment</label>
            <select
              value={form.sentiment}
              onChange={(e) => setForm({ ...form, sentiment: e.target.value })}
              className="w-full px-2 py-2 border border-[#E2EAE3] rounded-lg bg-white"
            >
              <option value="Positive">Positive</option>
              <option value="Neutral">Neutral</option>
              <option value="Negative">Negative</option>
            </select>
          </div>
          <div>
            <label className="block font-medium text-[#111C14] mb-1">Severity</label>
            <select
              value={form.severity}
              onChange={(e) => setForm({ ...form, severity: e.target.value })}
              className="w-full px-2 py-2 border border-[#E2EAE3] rounded-lg bg-white"
            >
              <option value="Low">Low</option>
              <option value="Medium">Medium</option>
              <option value="High">High</option>
              <option value="Critical">Critical</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block font-medium text-[#111C14] mb-1">Customer Name (Optional)</label>
            <input
              value={form.customerName}
              onChange={(e) => setForm({ ...form, customerName: e.target.value })}
              placeholder="Optional"
              className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg"
            />
          </div>
          <div>
            <label className="block font-medium text-[#111C14] mb-1">Feedback Date</label>
            <input
              type="date"
              value={form.feedbackDate}
              onChange={(e) => setForm({ ...form, feedbackDate: e.target.value })}
              className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg font-mono"
            />
          </div>
        </div>

        <div className="p-3 bg-[#F8FAF8] border border-[#E2EAE3] rounded-lg space-y-2">
          <label className="flex items-center gap-2 text-[#111C14] cursor-pointer">
            <input
              type="checkbox"
              checked={form.contactConsent}
              onChange={(e) => setForm({ ...form, contactConsent: e.target.checked })}
              className="accent-[#166534]"
            />
            Customer gave explicit consent to store contact info for follow-up
          </label>
          {form.contactConsent && (
            <input
              value={form.customerContact}
              onChange={(e) => setForm({ ...form, customerContact: e.target.value })}
              placeholder="Phone or email (masked in leadership reports)"
              className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white"
            />
          )}
        </div>

        <label className="flex items-center gap-2 text-[#111C14] cursor-pointer">
          <input
            type="checkbox"
            checked={form.followUpRequired}
            onChange={(e) => setForm({ ...form, followUpRequired: e.target.checked })}
            className="accent-[#166534]"
          />
          Create follow-up task for team resolution
        </label>

        <button
          type="submit"
          disabled={submitting || !form.eventId}
          className="w-full py-2.5 bg-[#166534] text-white rounded-lg font-medium hover:bg-[#14532D] cursor-pointer disabled:opacity-50"
        >
          {submitting ? 'Saving Feedback...' : 'Submit Customer Feedback'}
        </button>
      </form>

      {/* Feedback Feed & Follow-up Queue */}
      <div className="lg:col-span-7 space-y-4">
        <div className="bg-white border border-[#E2EAE3] rounded-xl p-4 flex flex-wrap items-center gap-2 text-xs">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search feedback, product, location..."
            className="px-3 py-2 border border-[#E2EAE3] rounded-lg flex-1 min-w-[180px]"
          />
          <select
            value={sentimentFilter}
            onChange={(e) => setSentimentFilter(e.target.value)}
            className="px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white"
          >
            <option value="ALL">All Sentiments</option>
            <option value="Positive">Positive</option>
            <option value="Neutral">Neutral</option>
            <option value="Negative">Negative</option>
          </select>
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white"
          >
            <option value="ALL">All Categories</option>
            {FEEDBACK_CATEGORIES.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        </div>

        <div className="bg-white border border-[#E2EAE3] rounded-xl divide-y divide-[#E2EAE3]">
          {loading ? (
            <div className="p-8 text-center text-xs text-[#526658]">Loading customer feedback...</div>
          ) : filtered.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#526658]">No customer feedback records match your filter.</div>
          ) : (
            filtered.map((fb) => (
              <div key={fb.id} className="p-4 text-xs space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-medium text-[#111C14]">
                    <span className="font-mono text-[#166534]">{fb.feedbackCode}</span> · {fb.product} · {fb.category}
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`font-semibold ${
                        fb.sentiment === 'Positive'
                          ? 'text-[#16A34A]'
                          : fb.sentiment === 'Negative'
                            ? 'text-[#DC2626]'
                            : 'text-[#526658]'
                      }`}
                    >
                      {fb.sentiment}
                    </span>
                    <span className="text-[#6B7F71]">·</span>
                    <span className={fb.severity === 'Critical' || fb.severity === 'High' ? 'text-[#DC2626] font-semibold' : 'text-[#526658]'}>
                      {fb.severity} Severity
                    </span>
                  </div>
                </div>
                <p className="text-[#111C14] leading-relaxed">"{fb.feedbackText}"</p>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#526658]">
                  <span>
                    {fb.eventCode} ({fb.location}) · {fb.feedbackDate} · Customer: {fb.customerName || 'Anonymous'}
                  </span>
                  <div className="flex items-center gap-2">
                    <span>Resolution:</span>
                    <select
                      value={fb.resolutionStatus}
                      onChange={(e) => handleResolutionUpdate(fb.id, e.target.value)}
                      className="px-2 py-1 border border-[#E2EAE3] rounded bg-white text-[11px]"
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
    </div>
  );
};
