import React, { useEffect, useState } from 'react';
import { createCompetitorFs, listCompetitorsFs, listEventsFs } from '../lib/firestoreStore';
import { BtlEvent, CompetitorItem, DbUser } from '../types';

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

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <form onSubmit={handleSubmit} className="lg:col-span-5 bg-white border border-[#E2EAE3] rounded-xl p-5 space-y-3.5 text-xs">
        <h2 className="text-sm font-semibold text-[#111C14]">Log Competitor Observation</h2>

        {error && <div className="p-2.5 bg-[#FEF2F2] border border-[#FECACA] rounded text-[#991B1B]">{error}</div>}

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
            <option key={ev.id} value={ev.id}>{ev.eventCode} — {ev.name}</option>
          ))}
        </select>

        <div className="grid grid-cols-2 gap-2">
          <input
            required
            value={form.competitorBrand}
            onChange={(e) => setForm({ ...form, competitorBrand: e.target.value })}
            placeholder="Competitor Brand *"
            className="px-3 py-2 border border-[#E2EAE3] rounded-lg"
          />
          <input
            required
            value={form.competitorProduct}
            onChange={(e) => setForm({ ...form, competitorProduct: e.target.value })}
            placeholder="Competitor Product *"
            className="px-3 py-2 border border-[#E2EAE3] rounded-lg"
          />
        </div>

        <div className="grid grid-cols-3 gap-2">
          <div>
            <label className="block text-[#526658] mb-1">Price (INR)</label>
            <input
              type="number"
              min={0}
              value={form.competitorPrice}
              onChange={(e) => setForm({ ...form, competitorPrice: Number(e.target.value) })}
              className="w-full px-2.5 py-2 border border-[#E2EAE3] rounded-lg font-mono"
            />
          </div>
          <div>
            <label className="block text-[#526658] mb-1">Pack Size</label>
            <input
              value={form.packagingSize}
              onChange={(e) => setForm({ ...form, packagingSize: e.target.value })}
              className="w-full px-2.5 py-2 border border-[#E2EAE3] rounded-lg"
            />
          </div>
          <div>
            <label className="block text-[#526658] mb-1">Shelf Visibility</label>
            <select
              value={form.shelfVisibility}
              onChange={(e) => setForm({ ...form, shelfVisibility: e.target.value })}
              className="w-full px-2 py-2 border border-[#E2EAE3] rounded-lg bg-white"
            >
              <option value="High">High</option>
              <option value="Medium">Medium</option>
              <option value="Low">Low</option>
              <option value="Not Applicable">Not Applicable</option>
            </select>
          </div>
        </div>

        <input
          value={form.promotionalOffers}
          onChange={(e) => setForm({ ...form, promotionalOffers: e.target.value })}
          placeholder="Observed Promotional Offers (e.g., 20% cashback)"
          className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg"
        />

        <input
          value={form.competitorActivities}
          onChange={(e) => setForm({ ...form, competitorActivities: e.target.value })}
          placeholder="Competitor Field Activities (e.g., gate flyers)"
          className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg"
        />

        <textarea
          rows={3}
          value={form.consumerOpinion}
          onChange={(e) => setForm({ ...form, consumerOpinion: e.target.value })}
          placeholder="Reported Consumer Opinion (clearly treated as customer perception)"
          className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg"
        />

        <button
          type="submit"
          disabled={submitting || !form.eventId}
          className="w-full py-2.5 bg-[#166534] text-white rounded-lg font-medium cursor-pointer disabled:opacity-50"
        >
          {submitting ? 'Saving...' : 'Save Competitor Observation'}
        </button>
      </form>

      <div className="lg:col-span-7 bg-white border border-[#E2EAE3] rounded-xl divide-y divide-[#E2EAE3]">
        <div className="px-5 py-3.5 border-b border-[#E2EAE3] flex items-center justify-between">
          <h3 className="text-sm font-semibold text-[#111C14]">Recorded Competitor Intelligence</h3>
          <span className="text-xs text-[#526658]">{items.length} entries</span>
        </div>
        {loading ? (
          <div className="p-8 text-center text-xs text-[#526658]">Loading competitor observations...</div>
        ) : items.length === 0 ? (
          <div className="p-8 text-center text-xs text-[#526658]">No competitor observations recorded yet.</div>
        ) : (
          items.map((c) => (
            <div key={c.id} className="p-4 text-xs space-y-1.5">
              <div className="flex flex-wrap justify-between gap-2">
                <span className="font-semibold text-[#111C14]">
                  {c.competitorBrand} · {c.competitorProduct} ({c.packagingSize})
                </span>
                <span className="font-mono font-semibold text-[#166534] tabular-nums">
                  INR {c.competitorPrice}
                </span>
              </div>
              <div className="text-[#526658]">
                {c.location} · Shelf Visibility: {c.shelfVisibility} · Offers: {c.promotionalOffers || 'None'}
              </div>
              {c.competitorActivities && (
                <div className="text-[#526658]">Field Activity: {c.competitorActivities}</div>
              )}
              {c.consumerOpinion && (
                <div className="p-2.5 bg-[#F8FAF8] border border-[#E2EAE3] rounded text-[#111C14]">
                  <span className="font-medium text-[#526658]">Reported Consumer Opinion (unverified claim):</span>{' '}
                  {c.consumerOpinion}
                </div>
              )}
              <div className="text-[11px] text-[#6B7F71]">
                {c.eventCode} · Logged by {c.recordedByName}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
