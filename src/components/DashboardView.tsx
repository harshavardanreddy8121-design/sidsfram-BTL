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
import { Archive, ArrowRight, Camera, Plus, RefreshCw, UserPlus } from 'lucide-react';
import {
  getDashboardData,
  isUserFullTimerOrLeader,
  listEventParticipationSnapshotFs,
  subscribeDashboardData,
} from '../lib/firestoreStore';
import { BtlEvent, DbUser, EventAttendanceItem, NavPage } from '../types';
import { EventPerformanceLeaderboard } from './EventPerformanceLeaderboard';
import { TravelAllowanceLedger, TravelEventLauncherPanel } from './TravelRideTracker';

interface DashboardViewProps {
  currentUser: DbUser;
  onNavigate: (page: NavPage, eventId?: string) => void;
  hasDemoData?: boolean;
  onDemoChanged?: () => void;
}

const CHART_GREENS = ['#166534', '#EAB308', '#16A34A', '#0F766E', '#D97706', '#64748B'];
const SENTIMENT_COLORS: Record<string, string> = {
  Positive: '#16A34A',
  Neutral: '#64748B',
  Negative: '#DC2626',
};

const MediaThumb: React.FC<{
  media: any;
  onClick: () => void;
}> = ({ media, onClick }) => {
  const [broken, setBroken] = useState(false);
  const src = String(media.fileUrl || media.filePath || '').trim();

  return (
    <div
      onClick={onClick}
      className="border border-[#E2EAE3] bg-white rounded-lg overflow-hidden cursor-pointer hover:border-[#166534] transition-colors"
    >
      <div className="aspect-[4/3] bg-[#F3F7F4] overflow-hidden flex items-center justify-center">
        {!src || broken ? (
          <div className="flex flex-col items-center justify-center gap-1 text-[#6B7F71] p-2 text-center">
            <Camera className="w-5 h-5" />
            <span className="text-[10px]">Preview unavailable</span>
          </div>
        ) : media.mediaType === 'video' ? (
          <video
            src={src}
            muted
            playsInline
            preload="metadata"
            className="w-full h-full object-cover"
          />
        ) : (
          <img
            src={src}
            alt={media.category || media.fileName || 'Event photo'}
            referrerPolicy="no-referrer"
            onError={() => setBroken(true)}
            className="w-full h-full object-cover"
          />
        )}
      </div>
      <div className="p-2 space-y-0.5">
        <div className="font-medium text-[#111C14] truncate">{media.category || 'Photo'}</div>
        <div className="text-[10px] text-[#526658] truncate">
          {media.uploadedByName || 'Team'} · {media.eventName || 'Event'}
        </div>
      </div>
    </div>
  );
};

export const DashboardView: React.FC<DashboardViewProps> = ({
  currentUser,
  onNavigate,
}) => {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [analyticsTab, setAnalyticsTab] = useState<'daily' | 'products' | 'locations'>('daily');
  const [participationSnapshot, setParticipationSnapshot] = useState<{
    attendance: EventAttendanceItem[];
    teamMembers: { eventId: string; memberName: string; roleInEvent: string }[];
  }>({ attendance: [], teamMembers: [] });

  const isFullTimer = isUserFullTimerOrLeader(currentUser);

  const loadDashboard = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await getDashboardData();
      setData(res);
      const ids = ((res?.leaderboardSource?.allEvents || []) as BtlEvent[]).map((e) => e.id);
      if (ids.length > 0) {
        const snap = await listEventParticipationSnapshotFs(ids).catch(() => ({
          attendance: [] as EventAttendanceItem[],
          teamMembers: [] as { eventId: string; memberName: string; roleInEvent: string }[],
        }));
        setParticipationSnapshot(snap);
      } else {
        setParticipationSnapshot({ attendance: [], teamMembers: [] });
      }
    } catch (err: any) {
      setError(err.message || 'Unable to load dashboard metrics.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setLoading(true);
    setError(null);
    const unsub = subscribeDashboardData(
      (res) => {
        setData(res);
        setLoading(false);
      },
      (err) => {
        setError(err.message || 'Unable to sync dashboard metrics.');
        setLoading(false);
      }
    );
    return unsub;
  }, []);

  const eventIdsKey = ((data?.leaderboardSource?.allEvents || []) as BtlEvent[])
    .map((e) => e.id)
    .join(',');

  useEffect(() => {
    if (!eventIdsKey) {
      setParticipationSnapshot({ attendance: [], teamMembers: [] });
      return;
    }
    let cancelled = false;
    const ids = eventIdsKey.split(',').filter(Boolean);
    listEventParticipationSnapshotFs(ids)
      .then((snap) => {
        if (!cancelled) {
          setParticipationSnapshot(snap);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [eventIdsKey]);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div key={idx} className="h-24 bg-white border border-[#E2EAE3] rounded-xl animate-pulse p-4" />
          ))}
        </div>
        <div className="h-72 bg-white border border-[#E2EAE3] rounded-xl animate-pulse" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="bg-white border border-[#FECACA] rounded-xl p-6 text-sm text-[#991B1B] flex items-center justify-between">
        <span>{error}</span>
        <button
          onClick={loadDashboard}
          className="px-4 py-2 bg-[#166534] text-white rounded-lg text-xs font-medium cursor-pointer"
        >
          Retry
        </button>
      </div>
    );
  }

  const k = data.kpis;
  const tm = data.todayMetrics || {};
  const isEmpty = k.totalEvents === 0;
  const combinedSalesAndRecharge = Number(k.totalSalesGenerated || 0) + Number(k.totalRechargeAmount || 0);
  const sentimentTotal = (data.sentimentDistribution || []).reduce(
    (sum: number, item: any) => sum + Number(item.value || 0),
    0
  );

  const kpiCards = [
    {
      label: 'Events This Week',
      value: k.totalEvents,
      sub: `${k.reportsGenerated} AI report${k.reportsGenerated === 1 ? '' : 's'} ready`,
    },
    {
      label: 'Reach & Samples',
      value: k.totalConsumersReached.toLocaleString('en-IN'),
      sub: `${k.totalSamplesDistributed.toLocaleString('en-IN')} samples · ${k.totalTrials} trials`,
    },
    {
      label: 'Sales & App Revenue',
      value: `INR ${combinedSalesAndRecharge.toLocaleString('en-IN')}`,
      sub: `Sales INR ${Number(k.totalSalesGenerated || 0).toLocaleString('en-IN')} · App INR ${Number(k.totalRechargeAmount || 0).toLocaleString('en-IN')}`,
    },
    {
      label: 'Customer Feedback',
      value: k.totalFeedback,
      sub: `${k.positiveFeedback} positive · ${k.negativeFeedback} negative`,
    },
    {
      label: 'Farm Visit Coupons',
      value: k.totalCouponsGiven || 0,
      sub: `${k.totalCouponRecipients || 0} families · ${tm.todayCouponsGiven || 0} today`,
    },
    {
      label: 'Travel Allowance (₹4/km)',
      value: `INR ${Number(k.totalTravelAllowanceInr || 0).toLocaleString('en-IN')}`,
      sub: `${Number(k.totalTravelKm || 0).toFixed(1)} km · ${k.completedTravelTrips || 0} trip(s)`,
    },
  ];

  return (
    <div className="space-y-6">
      {/* Current Week Scope Bar */}
      <div className="bg-white border border-[#E2EAE3] rounded-xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-3.5 sm:gap-4">
        <div className="text-xs font-medium text-[#166534]">
          Current Week ({data.activeWeek?.weekKey}): {data.activeWeek?.label}
        </div>
        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 shrink-0">
          <button
            onClick={() => onNavigate('archive')}
            className="flex items-center justify-center gap-1.5 px-3 py-2 min-h-[40px] sm:min-h-0 border border-[#E2EAE3] bg-white rounded-lg text-xs font-medium text-[#111C14] hover:bg-[#F3F7F4] cursor-pointer whitespace-nowrap truncate"
          >
            <Archive className="w-3.5 h-3.5 text-[#166534] shrink-0" />
            <span className="truncate">Past Weeks ({data.pastWeeksCount || 0})</span>
          </button>
          <button
            onClick={loadDashboard}
            className="flex items-center justify-center gap-1.5 px-3 py-2 min-h-[40px] sm:min-h-0 border border-[#E2EAE3] bg-white rounded-lg text-xs font-medium text-[#111C14] hover:bg-[#F3F7F4] cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
          {isFullTimer && (
            <>
              <button
                onClick={() => onNavigate('team')}
                className="flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[40px] sm:min-h-0 border border-[#166534] text-[#166534] bg-white rounded-lg text-xs font-medium hover:bg-[#F0F7F2] cursor-pointer whitespace-nowrap"
              >
                <UserPlus className="w-3.5 h-3.5" />
                Add Intern
              </button>
              <button
                onClick={() => onNavigate('create-event')}
                className="flex items-center justify-center gap-1.5 px-4 py-2 min-h-[40px] sm:min-h-0 bg-[#166534] text-white rounded-lg text-xs font-medium hover:bg-[#14532D] cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                {isEmpty ? 'Schedule Event' : 'New Event'}
              </button>
            </>
          )}
        </div>
      </div>

      {/* 6 Clear Executive KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3.5">
        {kpiCards.map((card) => (
          <div
            key={card.label}
            className="bg-white border border-[#E2EAE3] rounded-xl p-4 flex flex-col justify-between"
          >
            <span className="text-xs font-medium text-[#526658] leading-snug">{card.label}</span>
            <div className="mt-2 text-lg lg:text-xl font-bold text-[#111C14] font-mono tabular-nums tracking-tight">
              {card.value}
            </div>
            <span className="mt-1.5 text-[11px] text-[#6B7F71] leading-snug">{card.sub}</span>
          </div>
        ))}
      </div>

      {/* Today's & Scheduled Events Travel Navigation + GPS Tracker */}
      <TravelEventLauncherPanel
        currentUser={currentUser}
        events={data.scheduledEvents || data.weekEvents || []}
        trips={data.allTravelTrips || data.travelTrips || []}
        onNavigate={onNavigate}
      />

      {/* Consolidated Tabbed Weekly Analytics */}
      <div className="bg-white border border-[#E2EAE3] rounded-xl p-4 sm:p-5 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#E2EAE3] pb-3.5">
          <div>
            <h3 className="text-sm font-semibold text-[#111C14]">Weekly Performance Analytics</h3>
            <p className="text-[11px] text-[#6B7F71] mt-0.5">
              Switch tabs to view daily execution, product demand, or hub performance.
            </p>
          </div>
          <div className="flex items-center gap-1 p-1 bg-[#F3F7F4] border border-[#E2EAE3] rounded-lg overflow-x-auto max-w-full">
            {[
              { id: 'daily', label: 'Daily & Channels' },
              { id: 'products', label: 'Products & Sentiment' },
              { id: 'locations', label: 'Locations & POCs' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setAnalyticsTab(t.id as any)}
                className={`px-3 py-1.5 min-h-[36px] sm:min-h-0 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap transition-colors ${
                  analyticsTab === t.id ? 'bg-[#166534] text-white' : 'text-[#526658] hover:text-[#111C14]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {analyticsTab === 'daily' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div>
              <h4 className="text-xs font-semibold text-[#111C14] mb-3">Daily Reach &amp; Revenue</h4>
              {!data.monthlyPerformance || data.monthlyPerformance.length === 0 ? (
                <div className="h-60 border border-dashed border-[#E2EAE3] rounded-lg flex items-center justify-center text-xs text-[#6B7F71]">
                  No daily event data recorded this week yet.
                </div>
              ) : (
                <div className="h-60">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={data.monthlyPerformance}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2EAE3" />
                      <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#526658' }} />
                      <YAxis yAxisId="left" tick={{ fontSize: 11, fill: '#526658' }} />
                      <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 11, fill: '#166534' }} />
                      <Tooltip />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Line yAxisId="left" type="monotone" dataKey="footfall" name="Reach" stroke="#16A34A" strokeWidth={2} />
                      <Line yAxisId="right" type="monotone" dataKey="revenue" name="Revenue (INR)" stroke="#0F3D22" strokeWidth={2} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            <div>
              <h4 className="text-xs font-semibold text-[#111C14] mb-3">Community vs Gym vs Retail</h4>
              {!data.formatComparison || data.formatComparison.length === 0 ? (
                <div className="h-60 border border-dashed border-[#E2EAE3] rounded-lg flex items-center justify-center text-xs text-[#6B7F71]">
                  No channel comparison records for this week yet.
                </div>
              ) : (
                <div className="h-60">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.formatComparison}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2EAE3" />
                      <XAxis dataKey="category" tick={{ fontSize: 10, fill: '#526658' }} />
                      <YAxis tick={{ fontSize: 11, fill: '#526658' }} />
                      <Tooltip />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Bar dataKey="footfall" name="Footfall" fill="#166534" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="samples" name="Samples" fill="#EAB308" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          </div>
        )}

        {analyticsTab === 'products' && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div>
              <h4 className="text-xs font-semibold text-[#111C14] mb-3">Product-Wise Sales Revenue</h4>
              {!data.productSales || data.productSales.length === 0 ? (
                <div className="h-60 border border-dashed border-[#E2EAE3] rounded-lg flex items-center justify-center text-xs text-[#6B7F71]">
                  No product sales logged this week.
                </div>
              ) : (
                <div className="h-60">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.productSales} layout="vertical" margin={{ left: 16 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2EAE3" />
                      <XAxis type="number" tick={{ fontSize: 10, fill: '#526658' }} />
                      <YAxis type="category" dataKey="product" width={115} tick={{ fontSize: 10, fill: '#111C14' }} />
                      <Tooltip />
                      <Bar dataKey="revenue" name="Revenue (INR)" fill="#15803D" radius={[0, 4, 4, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            <div>
              <h4 className="text-xs font-semibold text-[#111C14] mb-3">Customer Sentiment</h4>
              {sentimentTotal === 0 ? (
                <div className="h-60 border border-dashed border-[#E2EAE3] rounded-lg flex items-center justify-center text-xs text-[#6B7F71]">
                  No customer feedback recorded this week.
                </div>
              ) : (
                <div className="h-60">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={data.sentimentDistribution}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius={44}
                        outerRadius={76}
                        paddingAngle={2}
                      >
                        {data.sentimentDistribution.map((entry: any) => (
                          <Cell key={entry.name} fill={SENTIMENT_COLORS[entry.name] || '#166534'} />
                        ))}
                      </Pie>
                      <Tooltip />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            <div>
              <h4 className="text-xs font-semibold text-[#111C14] mb-3">Top Customer Issues</h4>
              {!data.topIssues || data.topIssues.length === 0 ? (
                <div className="h-60 border border-dashed border-[#E2EAE3] rounded-lg flex items-center justify-center text-xs text-[#6B7F71]">
                  No customer issues flagged this week.
                </div>
              ) : (
                <div className="h-60">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.topIssues}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2EAE3" />
                      <XAxis dataKey="category" tick={{ fontSize: 10, fill: '#526658' }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#526658' }} />
                      <Tooltip />
                      <Bar dataKey="count" name="Issues" radius={[4, 4, 0, 0]}>
                        {data.topIssues.map((_: any, i: number) => (
                          <Cell key={i} fill={CHART_GREENS[i % CHART_GREENS.length]} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          </div>
        )}

        {analyticsTab === 'locations' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div>
              <h4 className="text-xs font-semibold text-[#111C14] mb-3">Location-Wise Performance</h4>
              {!data.locationPerformance || data.locationPerformance.length === 0 ? (
                <div className="h-60 border border-dashed border-[#E2EAE3] rounded-lg flex items-center justify-center text-xs text-[#6B7F71]">
                  No location metrics recorded this week.
                </div>
              ) : (
                <div className="h-60">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.locationPerformance}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2EAE3" />
                      <XAxis dataKey="location" tick={{ fontSize: 10, fill: '#526658' }} />
                      <YAxis tick={{ fontSize: 11, fill: '#526658' }} />
                      <Tooltip />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Bar dataKey="revenue" name="Revenue (INR)" fill="#166534" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="footfall" name="Footfall" fill="#EAB308" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            <div>
              <h4 className="text-xs font-semibold text-[#111C14] mb-3">POC Event Execution</h4>
              {!data.teamExecution || data.teamExecution.length === 0 ? (
                <div className="h-60 border border-dashed border-[#E2EAE3] rounded-lg flex items-center justify-center text-xs text-[#6B7F71]">
                  No POC execution data recorded this week.
                </div>
              ) : (
                <div className="h-60">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.teamExecution}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2EAE3" />
                      <XAxis dataKey="leader" tick={{ fontSize: 11, fill: '#526658' }} />
                      <YAxis tick={{ fontSize: 11, fill: '#526658' }} />
                      <Tooltip />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Bar dataKey="footfall" name="Footfall" fill="#0F3D22" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="samples" name="Samples" fill="#16A34A" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Event Performance Leaderboard */}
      <EventPerformanceLeaderboard
        source={data.leaderboardSource}
        participationSnapshot={participationSnapshot}
        activeWeekLabel={data.activeWeek?.label}
        onNavigate={onNavigate}
      />

      {/* Team Travel Allowances Ledger (INR 4 / km) */}
      <TravelAllowanceLedger
        trips={data.travelTrips || data.allTravelTrips || []}
        title="Team Travel Allowances (INR 4 / km)"
        onOpenEvent={(evId) => onNavigate('event-details', evId)}
      />

      {/* Live Intern & Field Submissions Feed */}
      <div className="bg-white border border-[#E2EAE3] rounded-xl overflow-hidden text-xs">
        <div className="px-4 sm:px-5 py-3.5 border-b border-[#E2EAE3] flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-[#111C14]">
            Latest Field Submissions ({data.liveActivityFeed?.length || 0})
          </h3>
          <div className="flex items-center gap-3">
            <button
              onClick={() => onNavigate('sales')}
              className="text-xs font-medium text-[#166534] hover:underline cursor-pointer"
            >
              Sales &amp; Coupons
            </button>
            <button
              onClick={() => onNavigate('team')}
              className="text-xs font-medium text-[#166534] hover:underline cursor-pointer"
            >
              Team Access
            </button>
          </div>
        </div>
        {Array.isArray(data.recentMedia) && data.recentMedia.length > 0 && (
          <div className="px-4 sm:px-5 py-3.5 border-b border-[#E2EAE3] bg-[#FAFBF9]">
            <div className="flex items-center justify-between mb-2.5">
              <span className="font-medium text-[#111C14]">
                Latest Field Photos ({data.recentMedia.length})
              </span>
              <button
                onClick={() => onNavigate('media')}
                className="text-[11px] font-medium text-[#166534] hover:underline cursor-pointer"
              >
                Open Media Gallery
              </button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2.5">
              {data.recentMedia.slice(0, 6).map((m: any) => (
                <MediaThumb
                  key={m.id}
                  media={m}
                  onClick={() => m.eventId && onNavigate('event-details', m.eventId)}
                />
              ))}
            </div>
          </div>
        )}
        {!data.liveActivityFeed || data.liveActivityFeed.length === 0 ? (
          <div className="p-6 text-[#526658]">
            No field entries recorded this week yet. Submissions from the team (Feedback, Sales, App Recharges, Farm Coupons, Photos, Travel) appear here live.
          </div>
        ) : (
          <div className="divide-y divide-[#E2EAE3]">
            {data.liveActivityFeed.slice(0, 10).map((item: any) => (
              <div
                key={item.id}
                onClick={() => item.eventId && onNavigate('event-details', item.eventId)}
                className="px-4 sm:px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-[#F8FAF8] cursor-pointer"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-[#166534]">{item.type}</span>
                    <span className="text-[#111C14] font-medium">{item.actorName}</span>
                    <span className="text-[#6B7F71]">· {item.eventName}</span>
                  </div>
                  <div className="text-[#526658] mt-0.5 truncate">{item.summary}</div>
                </div>
                <span className="font-mono text-[11px] text-[#6B7F71] whitespace-nowrap shrink-0">
                  {new Date(item.timestamp).toLocaleString([], {
                    month: 'short',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* This Week's BTL Activations */}
      {data.recentEvents.length > 0 && (
        <div className="bg-white border border-[#E2EAE3] rounded-xl overflow-hidden">
          <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-[#E2EAE3] flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[#111C14]">This Week&apos;s BTL Activations</h3>
            <button
              onClick={() => onNavigate('events')}
              className="text-xs font-medium text-[#166534] hover:underline flex items-center gap-1 cursor-pointer"
            >
              Manage All <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="md:hidden divide-y divide-[#E2EAE3] text-xs">
            {data.recentEvents.map((ev: BtlEvent) => {
              const fmCode = ev.fmNumber || ev.smNumber;
              return (
                <div
                  key={ev.id}
                  onClick={() => onNavigate('event-details', ev.id)}
                  className="p-4 space-y-1.5 active:bg-[#F8FAF8] cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[#166534] font-semibold">
                      {ev.eventCode}
                      {fmCode ? ` · FM ${fmCode}` : ''}
                    </span>
                    <span className="font-mono tabular-nums text-[11px] text-[#526658]">
                      {ev.status}
                    </span>
                  </div>
                  <div className="font-semibold text-sm text-[#111C14]">{ev.name}</div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#526658]">
                    <span>POC: {ev.pocName || ev.teamLeaderName}</span>
                    <span className="font-mono tabular-nums">
                      {ev.eventDate} · {ev.actualFootfall} footfall
                    </span>
                  </div>
                  {Array.isArray(ev.assignedMemberNames) && ev.assignedMemberNames.length > 0 && (
                    <div className="text-[11px] text-[#6B7F71] truncate">
                      Team: {ev.assignedMemberNames.join(', ')}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F8FAF8] text-[#526658] border-b border-[#E2EAE3]">
                <tr>
                  <th className="py-2.5 px-4 font-medium">Code / FM #</th>
                  <th className="py-2.5 px-4 font-medium">Event Name</th>
                  <th className="py-2.5 px-4 font-medium">POC</th>
                  <th className="py-2.5 px-4 font-medium">Team Allotted</th>
                  <th className="py-2.5 px-4 font-medium">Date</th>
                  <th className="py-2.5 px-4 font-medium text-right">Footfall</th>
                  <th className="py-2.5 px-4 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2EAE3]">
                {data.recentEvents.map((ev: BtlEvent) => {
                  const fmCode = ev.fmNumber || ev.smNumber;
                  return (
                    <tr
                      key={ev.id}
                      onClick={() => onNavigate('event-details', ev.id)}
                      className="hover:bg-[#F8FAF8] cursor-pointer transition-colors"
                    >
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <div className="font-mono text-[#166534] font-medium">{ev.eventCode}</div>
                        {fmCode && <div className="font-mono text-[11px] text-[#526658]">FM {fmCode}</div>}
                      </td>
                      <td className="py-2.5 px-4 font-medium text-[#111C14]">{ev.name}</td>
                      <td className="py-2.5 px-4 text-[#526658]">{ev.pocName || ev.teamLeaderName}</td>
                      <td className="py-2.5 px-4 text-[#526658] max-w-[220px] truncate">
                        {Array.isArray(ev.assignedMemberNames) && ev.assignedMemberNames.length > 0
                          ? ev.assignedMemberNames.join(', ')
                          : '—'}
                      </td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-[#526658]">{ev.eventDate}</td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-right text-[#111C14]">{ev.actualFootfall}</td>
                      <td className="py-2.5 px-4 font-medium text-[#111C14]">{ev.status}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
