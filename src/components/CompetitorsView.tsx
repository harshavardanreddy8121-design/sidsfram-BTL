import React, { useEffect, useState } from 'react';
import { createCompetitorFs, listCompetitorsFs, listEventsFs } from '../lib/firestoreStore';
import { BtlEvent, CompetitorItem, DbUser } from '../types';
import { VoiceMicButton, VoiceTextField } from './VoiceInputTools';

export const CompetitorsView: React.FC<{ currentUser: DbUser }> = ({ currentUser }) => {
  const [items, setItems] = useState<CompetitorItem[]>([]);
  const [events, setEvents] = useState<BtlEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [form, setForm] = useState({
    eventId: '',
    competitorBrand: '',
    competitorProduct: '',
    competitorPrice: 0,
    packagingSize: '500ml',
    promotionalOffers: '',
    shelfVisibility: 'Medium',
    consumerOpinion: '',
    competitorActivities: '',
    location: '',
  });

  const loadData = async () => {
    setLoading(true);
    try {
      const [compList, evList] = await Promise.all([
        listCompetitorsFs(),
        listEventsFs({ scope: 'all', userRole: currentUser.roleName }),
      ]);
      setItems(compList);
      setEvents(evList);
      if (evList.length > 0 && !form.eventId) {
        setForm((p) => ({ ...p, eventId: evList[0].id, location: evList[0].location }));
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await createCompetitorFs(currentUser, form);
      setForm((p) => ({
        ...p,
        competitorBrand: '',
        competitorProduct: '',
        competitorPrice: 0,
        promotionalOffers: '',
        consumerOpinion: '',
        competitorActivities: '',
      }));
      await loadData();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const inputCls =
    'w-full px-3 py-2.5 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] placeholder:text-[#617869] dark:placeholder:text-[#7C9887] focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]';

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <form onSubmit={handleSubmit} className="lg:col-span-5 bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-5 space-y-3.5 text-xs">
        <h2 className="text-base font-display font-bold text-[#0C1C12] dark:text-[#ECFDF4]">Log Competitor Observation</h2>

        {error && (
          <div className="p-2.5 bg-[#FEF2F2] dark:bg-[#2A1215] border border-[#FECACA] dark:border-[#7F1D1D] rounded-xl text-[#991B1B] dark:text-[#FCA5A5]">
            {error}
          </div>
        )}

        <select
          required
          value={form.eventId}
          onChange={(e) => {
            const ev = events.find((x) => x.id === e.target.value);
            setForm({ ...form, eventId: e.target.value, location: ev?.location || form.location });
          }}
          className={inputCls}
        >
          <option value="">Select event...</option>
          {events.map((ev) => (
            <option key={ev.id} value={ev.id}>{ev.eventCode} — {ev.name}</option>
          ))}
        </select>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <VoiceTextField
            required
            value={form.competitorBrand}
            onValueChange={(val) => setForm({ ...form, competitorBrand: val })}
            placeholder="Competitor Brand *"
            className={inputCls}
          />
          <VoiceTextField
            required
            value={form.competitorProduct}
            onValueChange={(val) => setForm({ ...form, competitorProduct: val })}
            placeholder="Competitor Product *"
            className={inputCls}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <div>
            <label className="block text-[#425B4B] dark:text-[#A6C0B0] mb-1">Price (INR)</label>
            <input
              type="number"
              min={0}
              value={form.competitorPrice}
              onChange={(e) => setForm({ ...form, competitorPrice: Number(e.target.value) })}
              className={`${inputCls} font-mono`}
            />
          </div>
          <div>
            <label className="block text-[#425B4B] dark:text-[#A6C0B0] mb-1">Pack Size</label>
            <VoiceTextField
              value={form.packagingSize}
              onValueChange={(val) => setForm({ ...form, packagingSize: val })}
              className={inputCls}
            />
          </div>
          <div>
            <label className="block text-[#425B4B] dark:text-[#A6C0B0] mb-1">Shelf Visibility</label>
            <select
              value={form.shelfVisibility}
              onChange={(e) => setForm({ ...form, shelfVisibility: e.target.value })}
              className={inputCls}
            >
              <option value="High">High</option>
              <option value="Medium">Medium</option>
              <option value="Low">Low</option>
              <option value="Not Applicable">Not Applicable</option>
            </select>
          </div>
        </div>

        <VoiceTextField
          value={form.promotionalOffers}
          onValueChange={(val) => setForm({ ...form, promotionalOffers: val })}
          placeholder="Observed Promotional Offers (e.g., 20% cashback)"
          className={inputCls}
        />

        <VoiceTextField
          value={form.competitorActivities}
          onValueChange={(val) => setForm({ ...form, competitorActivities: val })}
          placeholder="Competitor Field Activities (e.g., gate flyers)"
          className={inputCls}
        />

        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2">
            <label className="block text-[#425B4B] dark:text-[#A6C0B0]">Reported Consumer Opinion</label>
            <VoiceMicButton
              value={form.consumerOpinion}
              onValueChange={(val) => setForm({ ...form, consumerOpinion: val })}
              label="Voice"
              size="xs"
            />
          </div>
          <textarea
            rows={3}
            data-has-voice="true"
            value={form.consumerOpinion}
            onChange={(e) => setForm({ ...form, consumerOpinion: e.target.value })}
            placeholder="Reported Consumer Opinion (clearly treated as customer perception)"
            className={inputCls}
          />
        </div>

        <button
          type="submit"
          disabled={submitting || !form.eventId}
          className="w-full py-2.5 bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:hover:bg-[#059669] text-white dark:text-[#04120B] rounded-xl font-semibold cursor-pointer disabled:opacity-50 transition-colors"
        >
          {submitting ? 'Saving...' : 'Save Competitor Observation'}
        </button>
      </form>

      <div className="lg:col-span-7 bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl divide-y divide-[#D7E2D8] dark:divide-[#1F3528]">
        <div className="px-5 py-3.5 border-b border-[#D7E2D8] dark:border-[#1F3528] flex items-center justify-between">
          <h3 className="text-base font-display font-bold text-[#0C1C12] dark:text-[#ECFDF4]">Recorded Competitor Intelligence</h3>
          <span className="text-xs text-[#425B4B] dark:text-[#A6C0B0]">{items.length} entries</span>
        </div>
        {loading ? (
          <div className="p-8 text-center text-xs text-[#425B4B] dark:text-[#A6C0B0]">Loading competitor observations...</div>
        ) : items.length === 0 ? (
          <div className="p-8 text-center text-xs text-[#425B4B] dark:text-[#A6C0B0]">No competitor observations recorded yet.</div>
        ) : (
          items.map((c) => (
            <div key={c.id} className="p-4 text-xs space-y-1.5">
              <div className="flex flex-wrap justify-between gap-2">
                <span className="font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                  {c.competitorBrand} · {c.competitorProduct} ({c.packagingSize})
                </span>
                <span className="font-mono font-semibold text-[#0D6E47] dark:text-[#34D399] tabular-nums">
                  INR {c.competitorPrice}
                </span>
              </div>
              <div className="text-[#425B4B] dark:text-[#A6C0B0]">
                {c.location} · Shelf Visibility: {c.shelfVisibility} · Offers: {c.promotionalOffers || 'None'}
              </div>
              {c.competitorActivities && (
                <div className="text-[#425B4B] dark:text-[#A6C0B0]">Field Activity: {c.competitorActivities}</div>
              )}
              {c.consumerOpinion && (
                <div className="p-2.5 bg-[#FAFDFB] dark:bg-[#122219] border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl text-[#0C1C12] dark:text-[#ECFDF4]">
                  <span className="font-medium text-[#425B4B] dark:text-[#A6C0B0]">Reported Consumer Opinion (unverified claim):</span>{' '}
                  {c.consumerOpinion}
                </div>
              )}
              <div className="text-[11px] text-[#617869] dark:text-[#7C9887]">
                {c.eventCode} · Logged by {c.recordedByName}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
