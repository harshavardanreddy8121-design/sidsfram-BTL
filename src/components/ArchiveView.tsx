import React, { useEffect, useState } from 'react';
import { Calendar, RefreshCw, Search } from 'lucide-react';
import { searchPastWeeksArchiveFs } from '../lib/firestoreStore';
import { WeekBounds } from '../lib/weekUtils';
import { BtlEvent, NavPage } from '../types';

interface ArchiveViewProps {
  onNavigate: (page: NavPage, eventId?: string) => void;
}

export const ArchiveView: React.FC<ArchiveViewProps> = ({ onNavigate }) => {
  const [selectedWeekKey, setSelectedWeekKey] = useState<string>('ALL');
  const [search, setSearch] = useState('');
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<'events' | 'coupons' | 'recharges' | 'sales' | 'feedback'>('events');

  const runSearch = async (weekOverride?: string, queryOverride?: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await searchPastWeeksArchiveFs({
        weekKey: weekOverride ?? selectedWeekKey,
        search: queryOverride ?? search,
      });
      setData(res);
    } catch (err: any) {
      setError(err.message || 'Unable to load past weeks archive.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    runSearch('ALL', '');
  }, []);

  const handleWeekChange = (wk: string) => {
    setSelectedWeekKey(wk);
    runSearch(wk, search);
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    runSearch(selectedWeekKey, search);
  };

  if (loading && !data) {
    return (
      <div className="space-y-4">
        <div className="h-24 bg-white border border-[#E2EAE3] rounded-xl animate-pulse" />
        <div className="h-64 bg-white border border-[#E2EAE3] rounded-xl animate-pulse" />
      </div>
    );
  }

  const pastWeeks: WeekBounds[] = data?.pastWeeks || [];
  const s = data?.summary || {
    eventsCount: 0,
    totalFootfall: 0,
    totalSamples: 0,
    totalRevenue: 0,
    totalRechargeAmt: 0,
    totalCoupons: 0,
    feedbackCount: 0,
    appInstalls: 0,
    roi: null,
  };

  return (
    <div className="space-y-6 text-xs">
      {/* Header & Search Controls */}
      <div className="bg-white border border-[#E2EAE3] rounded-xl p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-[#111C14]">Past Weeks Archive &amp; Search</h2>
          <button
            type="button"
            onClick={() => runSearch()}
            className="flex items-center gap-1.5 px-3 py-1.5 border border-[#E2EAE3] rounded-lg font-medium hover:bg-[#F3F7F4] cursor-pointer self-start md:self-auto whitespace-nowrap"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh Archive
          </button>
        </div>

        <form onSubmit={handleFormSubmit} className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-[#166534] shrink-0" />
            <select
              value={selectedWeekKey}
              onChange={(e) => handleWeekChange(e.target.value)}
              className="px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white text-xs font-medium"
            >
              <option value="ALL">All Past Weeks ({pastWeeks.length})</option>
              {pastWeeks.map((w) => (
                <option key={w.weekKey} value={w.weekKey}>
                  {w.weekKey} · {w.label}
                </option>
              ))}
            </select>
          </div>

          <div className="relative flex-1 min-w-[240px]">
            <Search className="w-4 h-4 text-[#6B7F71] absolute left-3 top-2.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search archived events, FM #, location, POC, product, mobile last-4..."
              className="w-full pl-9 pr-3 py-2 border border-[#E2EAE3] rounded-lg bg-[#F8FAF8] focus:outline-none focus:border-[#166534]"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="px-4 py-2 bg-[#166534] text-white rounded-lg font-medium hover:bg-[#14532D] cursor-pointer whitespace-nowrap"
          >
            {loading ? 'Searching...' : 'Search Archive'}
          </button>
        </form>

        {error && (
          <div className="p-3 bg-[#FEF2F2] border border-[#FECACA] rounded-lg text-[#991B1B]">{error}</div>
        )}
      </div>

      {/* Archive Summary KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
        <div className="bg-white border border-[#E2EAE3] rounded-xl p-4">
          <div className="text-[11px] text-[#526658]">Archived Events</div>
          <div className="text-lg font-bold font-mono tabular-nums text-[#111C14] mt-1">{s.eventsCount}</div>
        </div>
        <div className="bg-white border border-[#E2EAE3] rounded-xl p-4">
          <div className="text-[11px] text-[#526658]">Footfall</div>
          <div className="text-lg font-bold font-mono tabular-nums text-[#111C14] mt-1">
            {Number(s.totalFootfall || 0).toLocaleString('en-IN')}
          </div>
        </div>
        <div className="bg-white border border-[#E2EAE3] rounded-xl p-4">
          <div className="text-[11px] text-[#526658]">Samples</div>
          <div className="text-lg font-bold font-mono tabular-nums text-[#111C14] mt-1">
            {Number(s.totalSamples || 0).toLocaleString('en-IN')}
          </div>
        </div>
        <div className="bg-white border border-[#E2EAE3] rounded-xl p-4">
          <div className="text-[11px] text-[#526658]">Sales Revenue</div>
          <div className="text-lg font-bold font-mono tabular-nums text-[#166534] mt-1">
            INR {Number(s.totalRevenue || 0).toLocaleString('en-IN')}
          </div>
        </div>
        <div className="bg-white border border-[#E2EAE3] rounded-xl p-4">
          <div className="text-[11px] text-[#526658]">App Installs / Recharges</div>
          <div className="text-lg font-bold font-mono tabular-nums text-[#111C14] mt-1">
            {s.appInstalls} · INR {Number(s.totalRechargeAmt || 0).toLocaleString('en-IN')}
          </div>
        </div>
        <div className="bg-white border border-[#E2EAE3] rounded-xl p-4">
          <div className="text-[11px] text-[#526658]">Farm Visit Coupons</div>
          <div className="text-lg font-bold font-mono tabular-nums text-[#111C14] mt-1">{s.totalCoupons}</div>
        </div>
        <div className="bg-white border border-[#E2EAE3] rounded-xl p-4">
          <div className="text-[11px] text-[#526658]">Archive ROI %</div>
          <div className="text-lg font-bold font-mono tabular-nums text-[#111C14] mt-1">
            {s.roi !== null ? `${s.roi}%` : '—'}
          </div>
        </div>
      </div>

      {/* Category Tabs */}
      <div className="border-b border-[#E2EAE3] overflow-x-auto">
        <div className="flex items-center gap-6 font-medium min-w-max">
          {[
            { id: 'events', label: `Archived Events (${data?.events?.length || 0})` },
            { id: 'coupons', label: `Farm Visit Coupons (${data?.coupons?.length || 0})` },
            { id: 'recharges', label: `App Recharges (${data?.recharges?.length || 0})` },
            { id: 'sales', label: `Sales Ledger (${data?.sales?.length || 0})` },
            { id: 'feedback', label: `Customer Feedback (${data?.feedback?.length || 0})` },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as any)}
              className={`pb-3 border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                tab === t.id
                  ? 'border-[#166534] text-[#166534] font-semibold'
                  : 'border-transparent text-[#526658] hover:text-[#111C14]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Tab Tables */}
      {tab === 'events' && (
        <div className="bg-white border border-[#E2EAE3] rounded-xl overflow-hidden">
          {!data?.events || data.events.length === 0 ? (
            <div className="p-8 text-center text-[#526658]">No archived events match your selected week or search.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead className="bg-[#F8FAF8] border-b border-[#E2EAE3] text-[#526658]">
                  <tr>
                    <th className="py-2.5 px-4">Code / FM #</th>
                    <th className="py-2.5 px-4">Event &amp; Location</th>
                    <th className="py-2.5 px-4">POC</th>
                    <th className="py-2.5 px-4">Event Date</th>
                    <th className="py-2.5 px-4 text-right">Footfall</th>
                    <th className="py-2.5 px-4 text-right">Samples</th>
                    <th className="py-2.5 px-4">Status</th>
                    <th className="py-2.5 px-4 text-right">Profile</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2EAE3]">
                  {data.events.map((ev: BtlEvent) => (
                    <tr
                      key={ev.id}
                      onClick={() => onNavigate('event-details', ev.id)}
                      className="hover:bg-[#F8FAF8] cursor-pointer"
                    >
                      <td className="py-2.5 px-4 font-mono text-[#166534] font-medium">
                        {ev.eventCode}
                        {(ev.fmNumber || ev.smNumber) && (
                          <div className="text-[11px] text-[#526658]">FM {ev.fmNumber || ev.smNumber}</div>
                        )}
                      </td>
                      <td className="py-2.5 px-4">
                        <div className="font-medium text-[#111C14]">{ev.name}</div>
                        <div className="text-[11px] text-[#6B7F71]">{ev.location}</div>
                      </td>
                      <td className="py-2.5 px-4 text-[#526658]">{ev.pocName || ev.teamLeaderName}</td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-[#526658]">{ev.eventDate}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">{ev.actualFootfall}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">{ev.samplesDistributed}</td>
                      <td className="py-2.5 px-4 text-[#526658]">{ev.status}</td>
                      <td className="py-2.5 px-4 text-right text-[#166534] font-medium">Open</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {tab === 'coupons' && (
        <div className="bg-white border border-[#E2EAE3] rounded-xl overflow-hidden">
          {!data?.coupons || data.coupons.length === 0 ? (
            <div className="p-8 text-center text-[#526658]">No archived farm visit coupons found.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead className="bg-[#F8FAF8] border-b border-[#E2EAE3] text-[#526658]">
                  <tr>
                    <th className="py-2.5 px-4">Issued Date</th>
                    <th className="py-2.5 px-4">Event</th>
                    <th className="py-2.5 px-4">Customer</th>
                    <th className="py-2.5 px-4">Mobile</th>
                    <th className="py-2.5 px-4 text-right">Coupons</th>
                    <th className="py-2.5 px-4">Preferred Visit Date</th>
                    <th className="py-2.5 px-4">Issued By</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2EAE3]">
                  {data.coupons.map((c: any) => (
                    <tr key={c.id}>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-[#526658]">{c.issuedDate}</td>
                      <td className="py-2.5 px-4 font-medium text-[#111C14]">{c.eventName}</td>
                      <td className="py-2.5 px-4">{c.customerName || 'Walk-in Family'}</td>
                      <td className="py-2.5 px-4 font-mono text-[#526658]">{c.mobileMasked}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-[#166534]">
                        {c.couponsCount}
                      </td>
                      <td className="py-2.5 px-4 font-mono tabular-nums">{c.preferredVisitDate}</td>
                      <td className="py-2.5 px-4 text-[#526658]">{c.recordedByName}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {tab === 'recharges' && (
        <div className="bg-white border border-[#E2EAE3] rounded-xl overflow-hidden">
          {!data?.recharges || data.recharges.length === 0 ? (
            <div className="p-8 text-center text-[#526658]">No archived app install or recharge records found.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead className="bg-[#F8FAF8] border-b border-[#E2EAE3] text-[#526658]">
                  <tr>
                    <th className="py-2.5 px-4">Date</th>
                    <th className="py-2.5 px-4">Event</th>
                    <th className="py-2.5 px-4">Customer</th>
                    <th className="py-2.5 px-4">Plan</th>
                    <th className="py-2.5 px-4">Install / Recharge</th>
                    <th className="py-2.5 px-4 text-right">Amount (INR)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2EAE3]">
                  {data.recharges.map((r: any) => (
                    <tr key={r.id}>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-[#526658]">{r.rechargeDate}</td>
                      <td className="py-2.5 px-4 font-medium text-[#111C14]">{r.eventName}</td>
                      <td className="py-2.5 px-4">{r.customerName || 'App Subscriber'}</td>
                      <td className="py-2.5 px-4 text-[#526658]">{r.planType || '—'}</td>
                      <td className="py-2.5 px-4 text-[#526658]">
                        {r.appInstalled ? 'Installed' : 'Existing'}
                        {r.recharged ? ' + Recharged' : ''}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-[#166534]">
                        {Number(r.rechargeAmount || 0).toLocaleString('en-IN')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {tab === 'sales' && (
        <div className="bg-white border border-[#E2EAE3] rounded-xl overflow-hidden">
          {!data?.sales || data.sales.length === 0 ? (
            <div className="p-8 text-center text-[#526658]">No archived sales records found.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead className="bg-[#F8FAF8] border-b border-[#E2EAE3] text-[#526658]">
                  <tr>
                    <th className="py-2.5 px-4">Date</th>
                    <th className="py-2.5 px-4">Event</th>
                    <th className="py-2.5 px-4">Product</th>
                    <th className="py-2.5 px-4">Type</th>
                    <th className="py-2.5 px-4 text-right">Units</th>
                    <th className="py-2.5 px-4 text-right">Revenue (INR)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2EAE3]">
                  {data.sales.map((row: any) => (
                    <tr key={row.id}>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-[#526658]">{row.salesDate}</td>
                      <td className="py-2.5 px-4 font-medium text-[#111C14]">{row.eventName}</td>
                      <td className="py-2.5 px-4">{row.productName}</td>
                      <td className="py-2.5 px-4 text-[#526658]">{row.recordType}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">{row.unitsSold}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-medium text-[#166534]">
                        {Number(row.totalRevenue || 0).toLocaleString('en-IN')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {tab === 'feedback' && (
        <div className="bg-white border border-[#E2EAE3] rounded-xl divide-y divide-[#E2EAE3]">
          {!data?.feedback || data.feedback.length === 0 ? (
            <div className="p-8 text-center text-[#526658]">No archived customer feedback entries found.</div>
          ) : (
            data.feedback.map((f: any) => (
              <div key={f.id} className="p-4 space-y-1">
                <div className="flex flex-wrap justify-between gap-2">
                  <span className="font-medium text-[#111C14]">
                    <span className="font-mono text-[#166534]">{f.feedbackCode}</span> · {f.eventName} · {f.product}
                  </span>
                  <span className="text-[#526658]">
                    {f.feedbackDate} · {f.sentiment} · {f.severity}
                  </span>
                </div>
                <p className="text-[#111C14]">"{f.feedbackText}"</p>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
};
