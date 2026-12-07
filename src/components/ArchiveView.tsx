import React, { useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AlertTriangle, ArrowRight, Calendar, RefreshCw, Search, ShieldAlert, TrendingUp } from 'lucide-react';
import { searchPastWeeksArchiveFs } from '../lib/firestoreStore';
import { WeekBounds } from '../lib/weekUtils';
import { BtlEvent, NavPage } from '../types';

interface ArchiveViewProps {
  onNavigate: (page: NavPage, eventId?: string) => void;
}

const CHART_GREENS = ['#0D6E47', '#EAB308', '#10B981', '#0F766E', '#D97706', '#64748B'];
const SENTIMENT_COLORS: Record<string, string> = {
  Positive: '#10B981',
  Neutral: '#64748B',
  Negative: '#DC2626',
};

export const ArchiveView: React.FC<ArchiveViewProps> = ({ onNavigate }) => {
  const [selectedWeekKey, setSelectedWeekKey] = useState<string>('ALL');
  const [search, setSearch] = useState('');
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [analyticsTab, setAnalyticsTab] = useState<'daily' | 'products' | 'complaints' | 'locations'>('daily');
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
        <div className="h-24 bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl animate-pulse" />
        <div className="h-64 bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl animate-pulse" />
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

  const weeklyFunnel = data?.weeklyFunnel || {
    footfall: 0,
    samples: 0,
    trials: 0,
    trialsConverted: 0,
    buyersCount: 0,
    appInstalls: 0,
    couponsGiven: 0,
    feedbackCount: 0,
    complaintsCount: 0,
  };

  const monthlyPerformance = data?.monthlyPerformance || [];
  const formatComparison = data?.formatComparison || [];
  const eventScorecards: any[] = data?.eventScorecards || [];
  const productSales = data?.productSales || [];
  const sentimentDistribution = data?.sentimentDistribution || [];
  const productComplaints = data?.productComplaints || { totalComplaints: 0, openComplaints: 0, byProduct: [], byCategory: [] };
  const locationPerformance = data?.locationPerformance || [];
  const teamExecution = data?.teamExecution || [];

  const combinedRevenue = Number(s.totalRevenue || 0) + Number(s.totalRechargeAmt || 0);
  const sentimentTotal = sentimentDistribution.reduce((acc: number, cur: any) => acc + Number(cur.value || 0), 0);

  return (
    <div className="space-y-6 text-xs">
      {/* Header & Search Controls */}
      <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-5 space-y-4 shadow-sm">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-display font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
              Past Weeks Performance Analytics &amp; Archive
            </h2>
            <p className="text-xs text-[#425B4B] dark:text-[#A6C0B0] mt-0.5">
              Comprehensive conversion funnel, charts, products &amp; sentiment, product complaints, and locations &amp; POCs analytics.
            </p>
          </div>
          <button
            type="button"
            onClick={() => runSearch()}
            className="flex items-center gap-1.5 px-3.5 py-2 border border-[#D7E2D8] dark:border-[#223A2C] bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] rounded-xl font-medium hover:bg-[#F3F7F4] dark:hover:bg-[#15261D] cursor-pointer self-start md:self-auto whitespace-nowrap transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh Archive
          </button>
        </div>

        <form onSubmit={handleFormSubmit} className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-[#0D6E47] dark:text-[#34D399] shrink-0" />
            <select
              value={selectedWeekKey}
              onChange={(e) => handleWeekChange(e.target.value)}
              className="px-3 py-2.5 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] text-xs font-medium focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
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
            <Search className="w-4 h-4 text-[#617869] dark:text-[#7C9887] absolute left-3 top-3" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search archived events, FM #, location, POC, product, mobile last-4..."
              className="w-full pl-9 pr-3 py-2.5 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-[#FAFDFB] dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] placeholder:text-[#617869] dark:placeholder:text-[#7C9887] focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="px-4 py-2.5 bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:hover:bg-[#059669] text-white dark:text-[#04120B] rounded-xl font-semibold cursor-pointer whitespace-nowrap transition-colors"
          >
            {loading ? 'Searching...' : 'Search Archive'}
          </button>
        </form>

        {error && (
          <div className="p-3 bg-[#FEF2F2] dark:bg-[#2A1215] border border-[#FECACA] dark:border-[#7F1D1D] rounded-xl text-[#991B1B] dark:text-[#FCA5A5]">{error}</div>
        )}
      </div>

      {/* Weekly Performance Analytics Panel with 4 Tabs */}
      <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-5 space-y-5 shadow-sm">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-[#D7E2D8] dark:border-[#1F3528] pb-3.5">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h3 className="text-sm font-bold text-[#0C1C12] dark:text-[#ECFDF4]">Weekly Performance Analytics</h3>
              {s.roi !== null && (
                <span
                  className={`px-2 py-0.5 rounded border text-[11px] font-mono font-semibold tabular-nums ${
                    Number(s.roi) >= 0
                      ? 'bg-[#E8F5ED] dark:bg-[#163826] border-[#BBF7D0] dark:border-[#1F4A33] text-[#0D6E47] dark:text-[#34D399]'
                      : 'bg-[#FEF2F2] dark:bg-[#2A1215] border-[#FECACA] dark:border-[#7F1D1D] text-[#991B1B] dark:text-[#FCA5A5]'
                  }`}
                >
                  ROI {s.roi}%
                </span>
              )}
            </div>
            <p className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0] mt-0.5">
              Conversion funnel, event execution scorecard, product sentiment, isolated complaints, and location metrics.
            </p>
          </div>

          {/* Analytics Tabs */}
          <div className="flex items-center gap-1 p-1 bg-[#F3F7F4] dark:bg-[#122219] border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl overflow-x-auto max-w-full">
            {[
              { id: 'daily', label: 'Daily & Events' },
              { id: 'products', label: 'Products & Sentiment' },
              { id: 'complaints', label: `Product Complaints (${productComplaints.totalComplaints || 0})` },
              { id: 'locations', label: 'Locations & POCs' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setAnalyticsTab(t.id as any)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer whitespace-nowrap transition-colors ${
                  analyticsTab === t.id
                    ? t.id === 'complaints'
                      ? 'bg-[#DC2626] text-white'
                      : 'bg-[#0D6E47] dark:bg-[#10B981] text-white dark:text-[#04120B]'
                    : 'text-[#425B4B] dark:text-[#A6C0B0] hover:text-[#0C1C12] dark:hover:text-[#ECFDF4]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {/* Weekly Conversion Funnel Pipeline */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
          {(() => {
            const sampleRate =
              weeklyFunnel.footfall > 0
                ? `${((weeklyFunnel.samples / weeklyFunnel.footfall) * 100).toFixed(0)}% of reach`
                : '0% of reach';
            const trialRate =
              weeklyFunnel.trials > 0
                ? `${((weeklyFunnel.trialsConverted / weeklyFunnel.trials) * 100).toFixed(0)}% converted`
                : '0% converted';
            const steps = [
              {
                label: '1. Footfall',
                value: Number(weeklyFunnel.footfall || 0).toLocaleString('en-IN'),
                sub: `${s.eventsCount} active event${s.eventsCount === 1 ? '' : 's'}`,
                tone: 'border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4]',
              },
              {
                label: '2. Samples',
                value: Number(weeklyFunnel.samples || 0).toLocaleString('en-IN'),
                sub: sampleRate,
                tone: 'border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4]',
              },
              {
                label: '3. Trials',
                value: Number(weeklyFunnel.trials || 0).toLocaleString('en-IN'),
                sub: `${weeklyFunnel.trialsConverted || 0} converted · ${trialRate}`,
                tone: 'border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4]',
              },
              {
                label: '4. Paid Buyers',
                value: Number(weeklyFunnel.buyersCount || 0).toLocaleString('en-IN'),
                sub: `INR ${combinedRevenue.toLocaleString('en-IN')} revenue`,
                tone: 'border-[#BBF7D0] dark:border-[#1F4A33] bg-[#F0F7F2] dark:bg-[#13291E] text-[#0D6E47] dark:text-[#34D399]',
              },
              {
                label: '5. App & Coupons',
                value: `${weeklyFunnel.appInstalls || 0} / ${weeklyFunnel.couponsGiven || 0}`,
                sub: `${weeklyFunnel.complaintsCount || 0} complaints`,
                tone: 'border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4]',
              },
            ];
            return steps.map((step) => (
              <div key={step.label} className={`rounded-xl border p-3 ${step.tone}`}>
                <div className="text-[11px] font-medium text-[#425B4B] dark:text-[#A6C0B0]">{step.label}</div>
                <div className="mt-1 text-base font-bold font-mono tabular-nums">{step.value}</div>
                <div className="mt-0.5 text-[11px] text-[#617869] dark:text-[#7C9887] truncate">{step.sub}</div>
              </div>
            ));
          })()}
        </div>

        {/* TAB 1: DAILY & EVENTS */}
        {analyticsTab === 'daily' && (
          <div className="space-y-6 pt-2">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div>
                <h4 className="text-xs font-semibold text-[#0C1C12] dark:text-[#ECFDF4] mb-3">Daily Reach &amp; Revenue</h4>
                {monthlyPerformance.length === 0 ? (
                  <div className="h-60 border border-dashed border-[#D7E2D8] dark:border-[#1F3528] rounded-xl flex items-center justify-center text-xs text-[#617869]">
                    No daily event data recorded in this archive selection.
                  </div>
                ) : (
                  <div className="h-60">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={monthlyPerformance}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#D7E2D8" />
                        <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#425B4B' }} />
                        <YAxis yAxisId="left" tick={{ fontSize: 11, fill: '#425B4B' }} />
                        <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 11, fill: '#0D6E47' }} />
                        <Tooltip />
                        <Legend wrapperStyle={{ fontSize: 11 }} />
                        <Line yAxisId="left" type="monotone" dataKey="footfall" name="Reach" stroke="#10B981" strokeWidth={2} />
                        <Line yAxisId="right" type="monotone" dataKey="revenue" name="Revenue (INR)" stroke="#0D6E47" strokeWidth={2} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>

              <div>
                <h4 className="text-xs font-semibold text-[#0C1C12] dark:text-[#ECFDF4] mb-3">Community vs Gym vs Retail</h4>
                {formatComparison.length === 0 ? (
                  <div className="h-60 border border-dashed border-[#D7E2D8] dark:border-[#1F3528] rounded-xl flex items-center justify-center text-xs text-[#617869]">
                    No channel comparison records in this archive selection.
                  </div>
                ) : (
                  <div className="h-60">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={formatComparison}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#D7E2D8" />
                        <XAxis dataKey="category" tick={{ fontSize: 10, fill: '#425B4B' }} />
                        <YAxis tick={{ fontSize: 11, fill: '#425B4B' }} />
                        <Tooltip />
                        <Legend wrapperStyle={{ fontSize: 11 }} />
                        <Bar dataKey="footfall" name="Footfall" fill="#0D6E47" radius={[4, 4, 0, 0]} />
                        <Bar dataKey="samples" name="Samples" fill="#EAB308" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>
            </div>

            {/* Event Scorecards Table */}
            <div className="border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl overflow-hidden">
              <div className="px-4 py-3 bg-[#FAFDFB] dark:bg-[#122219] border-b border-[#D7E2D8] dark:border-[#1F3528] flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-xs font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                    Event-by-Event Performance Scorecard ({eventScorecards.length})
                  </h4>
                  <p className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">
                    Click any event to inspect full logs, attendance, sales, and AI photo audits.
                  </p>
                </div>
              </div>

              {eventScorecards.length === 0 ? (
                <div className="p-6 text-center text-xs text-[#425B4B] dark:text-[#A6C0B0]">
                  No event scorecards available for this archive selection.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#FAFDFB] dark:bg-[#122219] text-[#425B4B] dark:text-[#A6C0B0] border-b border-[#D7E2D8] dark:border-[#1F3528]">
                      <tr>
                        <th className="py-2.5 px-3 font-medium">Event</th>
                        <th className="py-2.5 px-3 font-medium text-right">Reach / Samples</th>
                        <th className="py-2.5 px-3 font-medium text-right">Sales + App Rev</th>
                        <th className="py-2.5 px-3 font-medium text-right">Conv %</th>
                        <th className="py-2.5 px-3 font-medium text-right">App / Coupons</th>
                        <th className="py-2.5 px-3 font-medium text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#D7E2D8] dark:divide-[#1F3528]">
                      {eventScorecards.map((ev: any) => (
                        <tr
                          key={ev.id}
                          onClick={() => onNavigate('event-details', ev.id)}
                          className="hover:bg-[#FAFDFB] dark:hover:bg-[#15261D] cursor-pointer transition-colors"
                        >
                          <td className="py-2.5 px-3">
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono font-semibold text-[#0D6E47] dark:text-[#34D399]">{ev.eventCode}</span>
                              <span className="px-1.5 py-0.5 rounded border border-[#D7E2D8] dark:border-[#1F3528] bg-white dark:bg-[#0F1C15] text-[10px] text-[#425B4B] dark:text-[#A6C0B0]">
                                {ev.status}
                              </span>
                            </div>
                            <div className="font-medium text-[#0C1C12] dark:text-[#ECFDF4] mt-0.5">{ev.name}</div>
                            <div className="text-[11px] text-[#617869] dark:text-[#7C9887]">
                              {ev.location} · {ev.eventDate}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#0C1C12] dark:text-[#ECFDF4]">
                            <div className="font-semibold">{Number(ev.footfall || 0).toLocaleString('en-IN')}</div>
                            <div className="text-[11px] text-[#617869] dark:text-[#7C9887]">{ev.samples} samples</div>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            <div className="font-bold text-[#0D6E47] dark:text-[#34D399]">
                              INR {Number(ev.revenue || 0).toLocaleString('en-IN')}
                            </div>
                            <div className="text-[11px] text-[#617869] dark:text-[#7C9887]">
                              S {ev.salesRevenue} · A {ev.appRevenue}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#0C1C12] dark:text-[#ECFDF4]">
                            <div className="font-semibold">{ev.conversionRatePct}%</div>
                            <div className="text-[11px] text-[#617869] dark:text-[#7C9887]">{ev.unitsSold} units</div>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#0C1C12] dark:text-[#ECFDF4]">
                            <div>{ev.appInstalls} installs</div>
                            <div className="text-[11px] text-[#617869] dark:text-[#7C9887]">{ev.couponsCount} coupons</div>
                          </td>
                          <td className="py-2.5 px-3 text-right text-[#0D6E47] dark:text-[#34D399] font-semibold">
                            View Details →
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 2: PRODUCTS & SENTIMENT */}
        {analyticsTab === 'products' && (
          <div className="space-y-6 pt-2">
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <div>
                <h4 className="text-xs font-semibold text-[#0C1C12] dark:text-[#ECFDF4] mb-3">Product-Wise Sales Revenue</h4>
                {productSales.length === 0 ? (
                  <div className="h-60 border border-dashed border-[#D7E2D8] dark:border-[#1F3528] rounded-xl flex items-center justify-center text-xs text-[#617869]">
                    No product sales logged in this archive selection.
                  </div>
                ) : (
                  <div className="h-60">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={productSales} layout="vertical" margin={{ left: 16 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#D7E2D8" />
                        <XAxis type="number" tick={{ fontSize: 10, fill: '#425B4B' }} />
                        <YAxis type="category" dataKey="product" width={115} tick={{ fontSize: 10, fill: '#0C1C12' }} />
                        <Tooltip />
                        <Bar dataKey="revenue" name="Revenue (INR)" fill="#0D6E47" radius={[0, 4, 4, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>

              <div>
                <h4 className="text-xs font-semibold text-[#0C1C12] dark:text-[#ECFDF4] mb-3">Customer Sentiment Distribution</h4>
                {sentimentTotal === 0 ? (
                  <div className="h-60 border border-dashed border-[#D7E2D8] dark:border-[#1F3528] rounded-xl flex items-center justify-center text-xs text-[#617869]">
                    No customer feedback recorded in this archive selection.
                  </div>
                ) : (
                  <div className="h-60">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={sentimentDistribution}
                          dataKey="value"
                          nameKey="name"
                          cx="50%"
                          cy="50%"
                          innerRadius={44}
                          outerRadius={76}
                          paddingAngle={2}
                        >
                          {sentimentDistribution.map((entry: any) => (
                            <Cell key={entry.name} fill={SENTIMENT_COLORS[entry.name] || '#10B981'} />
                          ))}
                        </Pie>
                        <Tooltip />
                        <Legend wrapperStyle={{ fontSize: 11 }} />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>

              <div className="flex flex-col justify-between gap-3 border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl p-4 bg-[#FAFDFB] dark:bg-[#122219]">
                <div className="space-y-3">
                  <h4 className="text-xs font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">Sentiment &amp; Complaints Split</h4>
                  <div className="grid grid-cols-2 gap-2.5 text-xs">
                    <div className="p-3 rounded-lg bg-white dark:bg-[#0F1C15] border border-[#BBF7D0] dark:border-[#1F4A33]">
                      <div className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">Positive Taste / Praise</div>
                      <div className="mt-1 text-lg font-bold font-mono tabular-nums text-[#0D6E47] dark:text-[#34D399]">
                        {sentimentDistribution.find((x: any) => x.name === 'Positive')?.value || 0}
                      </div>
                    </div>
                    <div className="p-3 rounded-lg bg-white dark:bg-[#0F1C15] border border-[#FECACA] dark:border-[#7F1D1D]">
                      <div className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">Product Complaints</div>
                      <div className="mt-1 text-lg font-bold font-mono tabular-nums text-[#DC2626]">
                        {productComplaints.totalComplaints || 0}
                      </div>
                    </div>
                  </div>
                  <p className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0] leading-relaxed">
                    Product issues and negative complaints are isolated from positive taste feedback so teams can inspect quality, packaging, and availability gaps directly.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setAnalyticsTab('complaints')}
                  className="w-full min-h-[40px] px-3.5 py-2 rounded-xl border border-[#FECACA] dark:border-[#7F1D1D] bg-[#FEF2F2] dark:bg-[#2A1215] text-[#991B1B] dark:text-[#FCA5A5] text-xs font-semibold flex items-center justify-between gap-2 hover:bg-[#FEE2E2] cursor-pointer"
                >
                  <span className="flex items-center gap-1.5">
                    <ShieldAlert className="w-4 h-4 shrink-0" />
                    Open Dedicated Product Complaints
                  </span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </button>
              </div>
            </div>

            {productSales.length > 0 && (
              <div className="border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl overflow-hidden">
                <div className="px-4 py-2.5 bg-[#FAFDFB] dark:bg-[#122219] border-b border-[#D7E2D8] dark:border-[#1F3528] text-xs font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                  SKU-Wise Sales Breakdown
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#FAFDFB] dark:bg-[#122219] text-[#425B4B] dark:text-[#A6C0B0] border-b border-[#D7E2D8] dark:border-[#1F3528]">
                      <tr>
                        <th className="py-2 px-4 font-medium">Product SKU</th>
                        <th className="py-2 px-3 font-medium text-right">Units Sold</th>
                        <th className="py-2 px-3 font-medium text-right">Avg Revenue / Unit</th>
                        <th className="py-2 px-4 font-medium text-right">Total Revenue</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#D7E2D8] dark:divide-[#1F3528] text-[#0C1C12] dark:text-[#ECFDF4]">
                      {productSales.map((p: any) => {
                        const units = Number(p.units || 0);
                        const rev = Number(p.revenue || 0);
                        return (
                          <tr key={p.product} className="hover:bg-[#FAFDFB] dark:hover:bg-[#15261D]">
                            <td className="py-2 px-4 font-medium">{p.product}</td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums text-[#425B4B] dark:text-[#A6C0B0]">
                              {units.toLocaleString('en-IN')}
                            </td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums text-[#425B4B] dark:text-[#A6C0B0]">
                              {units > 0 ? `INR ${Math.round(rev / units).toLocaleString('en-IN')}` : '-'}
                            </td>
                            <td className="py-2 px-4 text-right font-mono tabular-nums font-semibold text-[#0D6E47] dark:text-[#34D399]">
                              INR {rev.toLocaleString('en-IN')}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 3: PRODUCT COMPLAINTS */}
        {analyticsTab === 'complaints' && (
          <div className="space-y-6 pt-2">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="p-3.5 rounded-xl border border-[#FECACA] dark:border-[#7F1D1D] bg-[#FEF2F2] dark:bg-[#2A1215]">
                <div className="text-[11px] font-medium text-[#991B1B] dark:text-[#FCA5A5]">Total Complaints</div>
                <div className="mt-1 text-lg font-bold font-mono tabular-nums text-[#B91C1C] dark:text-[#F87171]">
                  {productComplaints.totalComplaints || 0}
                </div>
              </div>
              <div className="p-3.5 rounded-xl border border-[#FDE68A] dark:border-[#92400E] bg-[#FFFBEB] dark:bg-[#241A08]">
                <div className="text-[11px] font-medium text-[#92400E] dark:text-[#FDE68A]">Open Backlog</div>
                <div className="mt-1 text-lg font-bold font-mono tabular-nums text-[#B45309] dark:text-[#FBBF24]">
                  {productComplaints.openComplaints || 0}
                </div>
              </div>
              <div className="p-3.5 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219]">
                <div className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">Most Flagged Product</div>
                <div className="mt-1 text-sm font-bold text-[#0C1C12] dark:text-[#ECFDF4] truncate">
                  {productComplaints.byProduct?.[0]?.product || 'None'}
                </div>
                <div className="text-[11px] font-mono text-[#617869] dark:text-[#7C9887]">
                  {productComplaints.byProduct?.[0]?.total || 0} complaints
                </div>
              </div>
              <div className="p-3.5 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219]">
                <div className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">Top Issue Category</div>
                <div className="mt-1 text-sm font-bold text-[#0C1C12] dark:text-[#ECFDF4] truncate">
                  {productComplaints.byCategory?.[0]?.category || 'None'}
                </div>
                <div className="text-[11px] font-mono text-[#617869] dark:text-[#7C9887]">
                  {productComplaints.byCategory?.[0]?.count || 0} reports
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div>
                <h4 className="text-xs font-semibold text-[#0C1C12] dark:text-[#ECFDF4] mb-3 flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 text-[#DC2626]" />
                  Complaints by Product (Total vs High/Critical)
                </h4>
                {!productComplaints.byProduct || productComplaints.byProduct.length === 0 ? (
                  <div className="h-60 border border-dashed border-[#D7E2D8] dark:border-[#1F3528] rounded-xl flex items-center justify-center text-xs text-[#617869]">
                    Zero product complaints logged in this archive selection.
                  </div>
                ) : (
                  <div className="h-60">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={productComplaints.byProduct} layout="vertical" margin={{ left: 16 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#D7E2D8" />
                        <XAxis type="number" allowDecimals={false} tick={{ fontSize: 10, fill: '#425B4B' }} />
                        <YAxis type="category" dataKey="product" width={120} tick={{ fontSize: 10, fill: '#0C1C12' }} />
                        <Tooltip />
                        <Legend wrapperStyle={{ fontSize: 11 }} />
                        <Bar dataKey="total" name="Total Complaints" fill="#EA580C" radius={[0, 4, 4, 0]} />
                        <Bar dataKey="highSeverityCount" name="High / Critical" fill="#DC2626" radius={[0, 4, 4, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>

              <div>
                <h4 className="text-xs font-semibold text-[#0C1C12] dark:text-[#ECFDF4] mb-3">
                  Complaints by Issue Category
                </h4>
                {!productComplaints.byCategory || productComplaints.byCategory.length === 0 ? (
                  <div className="h-60 border border-dashed border-[#D7E2D8] dark:border-[#1F3528] rounded-xl flex items-center justify-center text-xs text-[#617869]">
                    No complaint categories recorded in this archive selection.
                  </div>
                ) : (
                  <div className="h-60">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={productComplaints.byCategory}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#D7E2D8" />
                        <XAxis dataKey="category" tick={{ fontSize: 10, fill: '#425B4B' }} />
                        <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#425B4B' }} />
                        <Tooltip />
                        <Bar dataKey="count" name="Complaints" radius={[4, 4, 0, 0]}>
                          {productComplaints.byCategory.map((_: any, i: number) => (
                            <Cell key={i} fill={CHART_GREENS[i % CHART_GREENS.length]} />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* TAB 4: LOCATIONS & POCS */}
        {analyticsTab === 'locations' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 pt-2">
            <div>
              <h4 className="text-xs font-semibold text-[#0C1C12] dark:text-[#ECFDF4] mb-3">Location-Wise Performance</h4>
              {locationPerformance.length === 0 ? (
                <div className="h-60 border border-dashed border-[#D7E2D8] dark:border-[#1F3528] rounded-xl flex items-center justify-center text-xs text-[#617869]">
                  No location metrics recorded in this archive selection.
                </div>
              ) : (
                <div className="h-60">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={locationPerformance}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#D7E2D8" />
                      <XAxis dataKey="location" tick={{ fontSize: 10, fill: '#425B4B' }} />
                      <YAxis tick={{ fontSize: 11, fill: '#425B4B' }} />
                      <Tooltip />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Bar dataKey="revenue" name="Revenue (INR)" fill="#0D6E47" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="footfall" name="Footfall" fill="#EAB308" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            <div>
              <h4 className="text-xs font-semibold text-[#0C1C12] dark:text-[#ECFDF4] mb-3">POC Event Execution</h4>
              {teamExecution.length === 0 ? (
                <div className="h-60 border border-dashed border-[#D7E2D8] dark:border-[#1F3528] rounded-xl flex items-center justify-center text-xs text-[#617869]">
                  No POC execution data recorded in this archive selection.
                </div>
              ) : (
                <div className="h-60">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={teamExecution}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#D7E2D8" />
                      <XAxis dataKey="leader" tick={{ fontSize: 11, fill: '#425B4B' }} />
                      <YAxis tick={{ fontSize: 11, fill: '#425B4B' }} />
                      <Tooltip />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Bar dataKey="footfall" name="Footfall" fill="#0D6E47" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="samples" name="Samples" fill="#10B981" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Category Tabs */}
      <div className="border-b border-[#D7E2D8] dark:border-[#1F3528] overflow-x-auto">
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
                  ? 'border-[#0D6E47] dark:border-[#34D399] text-[#0D6E47] dark:text-[#34D399] font-semibold'
                  : 'border-transparent text-[#425B4B] dark:text-[#A6C0B0] hover:text-[#0C1C12] dark:hover:text-[#ECFDF4]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Tab Tables */}
      {tab === 'events' && (
        <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl overflow-hidden shadow-sm">
          {!data?.events || data.events.length === 0 ? (
            <div className="p-8 text-center text-[#425B4B] dark:text-[#A6C0B0]">No archived events match your selected week or search.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead className="bg-[#FAFDFB] dark:bg-[#122219] border-b border-[#D7E2D8] dark:border-[#1F3528] text-[#425B4B] dark:text-[#A6C0B0]">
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
                <tbody className="divide-y divide-[#D7E2D8] dark:divide-[#1F3528] text-[#0C1C12] dark:text-[#ECFDF4]">
                  {data.events.map((ev: BtlEvent) => (
                    <tr
                      key={ev.id}
                      onClick={() => onNavigate('event-details', ev.id)}
                      className="hover:bg-[#FAFDFB] dark:hover:bg-[#15261D] cursor-pointer transition-colors"
                    >
                      <td className="py-2.5 px-4 font-mono text-[#0D6E47] dark:text-[#34D399] font-medium">
                        {ev.eventCode}
                        {(ev.fmNumber || ev.smNumber) && (
                          <div className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">FM {ev.fmNumber || ev.smNumber}</div>
                        )}
                      </td>
                      <td className="py-2.5 px-4">
                        <div className="font-medium text-[#0C1C12] dark:text-[#ECFDF4]">{ev.name}</div>
                        <div className="text-[11px] text-[#617869] dark:text-[#7C9887]">{ev.location}</div>
                      </td>
                      <td className="py-2.5 px-4 text-[#425B4B] dark:text-[#A6C0B0]">{ev.pocName || ev.teamLeaderName}</td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-[#425B4B] dark:text-[#A6C0B0]">{ev.eventDate}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">{ev.actualFootfall}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">{ev.samplesDistributed}</td>
                      <td className="py-2.5 px-4 text-[#425B4B] dark:text-[#A6C0B0]">{ev.status}</td>
                      <td className="py-2.5 px-4 text-right text-[#0D6E47] dark:text-[#34D399] font-semibold">Open</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {tab === 'coupons' && (
        <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl overflow-hidden shadow-sm">
          {!data?.coupons || data.coupons.length === 0 ? (
            <div className="p-8 text-center text-[#425B4B] dark:text-[#A6C0B0]">No archived farm visit coupons found.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead className="bg-[#FAFDFB] dark:bg-[#122219] border-b border-[#D7E2D8] dark:border-[#1F3528] text-[#425B4B] dark:text-[#A6C0B0]">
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
                <tbody className="divide-y divide-[#D7E2D8] dark:divide-[#1F3528] text-[#0C1C12] dark:text-[#ECFDF4]">
                  {data.coupons.map((c: any) => (
                    <tr key={c.id}>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-[#425B4B] dark:text-[#A6C0B0]">{c.issuedDate}</td>
                      <td className="py-2.5 px-4 font-medium text-[#0C1C12] dark:text-[#ECFDF4]">{c.eventName}</td>
                      <td className="py-2.5 px-4">{c.customerName || 'Walk-in Family'}</td>
                      <td className="py-2.5 px-4 font-mono text-[#425B4B] dark:text-[#A6C0B0]">{c.mobileMasked}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-[#0D6E47] dark:text-[#34D399]">
                        {c.couponsCount}
                      </td>
                      <td className="py-2.5 px-4 font-mono tabular-nums">{c.preferredVisitDate}</td>
                      <td className="py-2.5 px-4 text-[#425B4B] dark:text-[#A6C0B0]">{c.recordedByName}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {tab === 'recharges' && (
        <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl overflow-hidden shadow-sm">
          {!data?.recharges || data.recharges.length === 0 ? (
            <div className="p-8 text-center text-[#425B4B] dark:text-[#A6C0B0]">No archived app install or recharge records found.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead className="bg-[#FAFDFB] dark:bg-[#122219] border-b border-[#D7E2D8] dark:border-[#1F3528] text-[#425B4B] dark:text-[#A6C0B0]">
                  <tr>
                    <th className="py-2.5 px-4">Date</th>
                    <th className="py-2.5 px-4">Event</th>
                    <th className="py-2.5 px-4">Customer</th>
                    <th className="py-2.5 px-4">Plan</th>
                    <th className="py-2.5 px-4">Install / Recharge</th>
                    <th className="py-2.5 px-4 text-right">Amount (INR)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#D7E2D8] dark:divide-[#1F3528] text-[#0C1C12] dark:text-[#ECFDF4]">
                  {data.recharges.map((r: any) => (
                    <tr key={r.id}>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-[#425B4B] dark:text-[#A6C0B0]">{r.rechargeDate}</td>
                      <td className="py-2.5 px-4 font-medium text-[#0C1C12] dark:text-[#ECFDF4]">{r.eventName}</td>
                      <td className="py-2.5 px-4">{r.customerName || 'App Subscriber'}</td>
                      <td className="py-2.5 px-4 text-[#425B4B] dark:text-[#A6C0B0]">{r.planType || '—'}</td>
                      <td className="py-2.5 px-4 text-[#425B4B] dark:text-[#A6C0B0]">
                        {r.appInstalled ? 'Installed' : 'Existing'}
                        {r.recharged ? ' + Recharged' : ''}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-[#0D6E47] dark:text-[#34D399]">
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
        <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl overflow-hidden shadow-sm">
          {!data?.sales || data.sales.length === 0 ? (
            <div className="p-8 text-center text-[#425B4B] dark:text-[#A6C0B0]">No archived sales records found.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead className="bg-[#FAFDFB] dark:bg-[#122219] border-b border-[#D7E2D8] dark:border-[#1F3528] text-[#425B4B] dark:text-[#A6C0B0]">
                  <tr>
                    <th className="py-2.5 px-4">Date</th>
                    <th className="py-2.5 px-4">Event</th>
                    <th className="py-2.5 px-4">Product</th>
                    <th className="py-2.5 px-4">Type</th>
                    <th className="py-2.5 px-4 text-right">Units</th>
                    <th className="py-2.5 px-4 text-right">Revenue (INR)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#D7E2D8] dark:divide-[#1F3528] text-[#0C1C12] dark:text-[#ECFDF4]">
                  {data.sales.map((row: any) => (
                    <tr key={row.id}>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-[#425B4B] dark:text-[#A6C0B0]">{row.salesDate}</td>
                      <td className="py-2.5 px-4 font-medium text-[#0C1C12] dark:text-[#ECFDF4]">{row.eventName}</td>
                      <td className="py-2.5 px-4">{row.productName}</td>
                      <td className="py-2.5 px-4 text-[#425B4B] dark:text-[#A6C0B0]">{row.recordType}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">{row.unitsSold}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-medium text-[#0D6E47] dark:text-[#34D399]">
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
        <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl divide-y divide-[#D7E2D8] dark:divide-[#1F3528] shadow-sm">
          {!data?.feedback || data.feedback.length === 0 ? (
            <div className="p-8 text-center text-[#425B4B] dark:text-[#A6C0B0]">No archived customer feedback entries found.</div>
          ) : (
            data.feedback.map((f: any) => (
              <div key={f.id} className="p-4 space-y-1">
                <div className="flex flex-wrap justify-between gap-2">
                  <span className="font-medium text-[#0C1C12] dark:text-[#ECFDF4]">
                    <span className="font-mono text-[#0D6E47] dark:text-[#34D399]">{f.feedbackCode}</span> · {f.eventName} · {f.product}
                  </span>
                  <span className="text-[#425B4B] dark:text-[#A6C0B0]">
                    {f.feedbackDate} · {f.sentiment} · {f.severity}
                  </span>
                </div>
                <p className="text-[#0C1C12] dark:text-[#ECFDF4]">"{f.feedbackText}"</p>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
};
