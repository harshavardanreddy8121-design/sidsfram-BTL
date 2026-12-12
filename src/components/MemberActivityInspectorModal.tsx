import React, { useEffect, useState } from 'react';
import {
  Calendar,
  Camera,
  ExternalLink,
  MessageSquare,
  Smartphone,
  Ticket,
  TrendingUp,
  UserPlus,
  X,
} from 'lucide-react';
import { NavPage, TargetCadence, TeamTargetsConfig } from '../types';
import { computeMemberTargetProgress } from '../lib/targetUtils';

export interface MemberParticipatedEventItem {
  id: string;
  eventCode: string;
  name: string;
  eventDate: string;
  status: string;
  location?: string;
}

export interface MemberRechargeEntry {
  id: string;
  eventCode?: string;
  eventName?: string;
  customerName: string;
  mobileMasked?: string;
  rechargeAmount: number;
  appInstalled?: boolean;
  recharged?: boolean;
  date: string;
}

export interface MemberLeadEntry {
  id: string;
  eventCode?: string;
  eventName?: string;
  leadName: string;
  leadType?: string;
  mobileMasked?: string;
  interestedProducts?: string;
  status?: string;
  date: string;
}

export interface MemberFeedbackEntry {
  id: string;
  eventCode?: string;
  eventName?: string;
  feedbackCode?: string;
  customerName?: string;
  sentiment: string;
  product?: string;
  feedbackText?: string;
  date: string;
}

export interface MemberActivityRecord {
  name: string;
  uid?: string | null;
  email?: string;
  memberTier: 'Full-Timer' | 'Intern' | 'Leadership';
  roleLabel?: string;
  region: string;
  scopeLabel?: string;
  eventsParticipated: number;
  attendanceDaysPresent: number;
  attendanceDaysLate: number;
  rechargesCount: number;
  appInstallsCount: number;
  rechargeAmount: number;
  leadsCount: number;
  feedbackCount: number;
  positiveFeedback: number;
  negativeFeedback: number;
  neutralFeedback: number;
  salesRevenue: number;
  unitsSold: number;
  purchasersCount?: number;
  couponsCount: number;
  mediaCount: number;
  participatedEvents: MemberParticipatedEventItem[];
  recentRecharges: MemberRechargeEntry[];
  recentLeads: MemberLeadEntry[];
  recentFeedbacks: MemberFeedbackEntry[];
}

type InspectorTab = 'summary' | 'events' | 'recharges' | 'leads' | 'feedbacks';

interface MemberActivityInspectorModalProps {
  member: MemberActivityRecord | null;
  onClose: () => void;
  onNavigate?: (page: NavPage, eventId?: string) => void;
  hideOperationalLinks?: boolean;
  teamTargets?: TeamTargetsConfig | null;
  defaultCadence?: TargetCadence;
}

export const MemberActivityInspectorModal: React.FC<MemberActivityInspectorModalProps> = ({
  member,
  onClose,
  onNavigate,
  hideOperationalLinks = false,
  teamTargets,
  defaultCadence,
}) => {
  const [tab, setTab] = useState<InspectorTab>('summary');
  const [selectedCadence, setSelectedCadence] = useState<TargetCadence>(
    defaultCadence || teamTargets?.activeCadence || 'Weekly'
  );

  useEffect(() => {
    if (defaultCadence) setSelectedCadence(defaultCadence);
    else if (teamTargets?.activeCadence) setSelectedCadence(teamTargets.activeCadence);
  }, [teamTargets?.activeCadence, defaultCadence]);

  useEffect(() => {
    if (!member) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [member, onClose]);

  if (!member) return null;

  const tierBadge =
    member.memberTier === 'Leadership'
      ? 'Leadership Team'
      : member.memberTier === 'Full-Timer'
      ? 'Marketing Executive'
      : 'Intern';

  const canOpenEvent = Boolean(!hideOperationalLinks && onNavigate);

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[1px] flex items-center justify-center p-3 sm:p-5"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`${member.name} activity breakdown`}
    >
      <div
        className="w-full max-w-4xl max-h-[90vh] flex flex-col bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl shadow-xl overflow-hidden text-xs"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 sm:px-5 py-4 bg-[#FAFDFB] dark:bg-[#122219] border-b border-[#D7E2D8] dark:border-[#1F3528] flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2 py-0.5 rounded-md bg-[#E8F5ED] dark:bg-[#153021] border border-[#BFE3CD] dark:border-[#244D36] text-[#0D6E47] dark:text-[#34D399] font-semibold text-[11px]">
                {tierBadge}
              </span>
              {member.roleLabel && (
                <span className="text-[11px] font-medium text-[#425B4B] dark:text-[#A6C0B0]">
                  {member.roleLabel}
                </span>
              )}
              <span className="text-[11px] text-[#617869] dark:text-[#7C9887]">
                · {member.region}
                {member.scopeLabel ? ` · ${member.scopeLabel}` : ''}
              </span>
            </div>
            <h3 className="font-display text-base sm:text-lg font-bold text-[#0C1C12] dark:text-[#ECFDF4] mt-1 truncate">
              {member.name}
            </h3>
            {member.email && (
              <div className="text-[11px] text-[#617869] dark:text-[#7C9887] font-mono">
                {member.email}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close member activity view"
            className="p-2 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-white dark:bg-[#0F1C15] text-[#425B4B] dark:text-[#A6C0B0] hover:text-[#0C1C12] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-5">
          {/* 4 Headline Metrics */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <button
              type="button"
              onClick={() => setTab('events')}
              className={`text-left p-3.5 rounded-xl border transition-colors cursor-pointer ${
                tab === 'events'
                  ? 'border-[#0D6E47] dark:border-[#34D399] bg-[#F3FAF5] dark:bg-[#13291E]'
                  : 'border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219] hover:border-[#0D6E47]'
              }`}
            >
              <div className="flex items-center justify-between text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">
                <span>Events Attended</span>
                <Calendar className="w-3.5 h-3.5 text-[#0D6E47] dark:text-[#34D399]" />
              </div>
              <div className="font-display text-2xl font-bold font-mono tabular-nums text-[#0C1C12] dark:text-[#ECFDF4] mt-1">
                {member.eventsParticipated}
              </div>
              <div className="text-[10px] font-mono text-[#617869] dark:text-[#7C9887] mt-0.5">
                {member.attendanceDaysPresent} check-in{member.attendanceDaysPresent === 1 ? '' : 's'}
                {member.attendanceDaysLate > 0 ? ` (${member.attendanceDaysLate} late)` : ''}
              </div>
            </button>

            <button
              type="button"
              onClick={() => setTab('recharges')}
              className={`text-left p-3.5 rounded-xl border transition-colors cursor-pointer ${
                tab === 'recharges'
                  ? 'border-[#0D6E47] dark:border-[#34D399] bg-[#F3FAF5] dark:bg-[#13291E]'
                  : 'border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219] hover:border-[#0D6E47]'
              }`}
            >
              <div className="flex items-center justify-between text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">
                <span>Recharges Done</span>
                <Smartphone className="w-3.5 h-3.5 text-[#0D6E47] dark:text-[#34D399]" />
              </div>
              <div className="font-display text-2xl font-bold font-mono tabular-nums text-[#0D6E47] dark:text-[#34D399] mt-1">
                {member.rechargesCount}
              </div>
              <div className="text-[10px] font-mono text-[#617869] dark:text-[#7C9887] mt-0.5">
                INR {member.rechargeAmount.toLocaleString('en-IN')} · {member.appInstallsCount} installs
              </div>
            </button>

            <button
              type="button"
              onClick={() => setTab('leads')}
              className={`text-left p-3.5 rounded-xl border transition-colors cursor-pointer ${
                tab === 'leads'
                  ? 'border-[#0D6E47] dark:border-[#34D399] bg-[#F3FAF5] dark:bg-[#13291E]'
                  : 'border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219] hover:border-[#0D6E47]'
              }`}
            >
              <div className="flex items-center justify-between text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">
                <span>Leads Taken</span>
                <UserPlus className="w-3.5 h-3.5 text-[#0D6E47] dark:text-[#34D399]" />
              </div>
              <div className="font-display text-2xl font-bold font-mono tabular-nums text-[#0C1C12] dark:text-[#ECFDF4] mt-1">
                {member.leadsCount}
              </div>
              <div className="text-[10px] font-mono text-[#617869] dark:text-[#7C9887] mt-0.5">
                Walk-in &amp; prospect numbers
              </div>
            </button>

            <button
              type="button"
              onClick={() => setTab('feedbacks')}
              className={`text-left p-3.5 rounded-xl border transition-colors cursor-pointer ${
                tab === 'feedbacks'
                  ? 'border-[#0D6E47] dark:border-[#34D399] bg-[#F3FAF5] dark:bg-[#13291E]'
                  : 'border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219] hover:border-[#0D6E47]'
              }`}
            >
              <div className="flex items-center justify-between text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">
                <span>Feedbacks Taken</span>
                <MessageSquare className="w-3.5 h-3.5 text-[#0D6E47] dark:text-[#34D399]" />
              </div>
              <div className="font-display text-2xl font-bold font-mono tabular-nums text-[#0C1C12] dark:text-[#ECFDF4] mt-1">
                {member.feedbackCount}
              </div>
              <div className="text-[10px] font-mono text-[#617869] dark:text-[#7C9887] mt-0.5">
                {member.positiveFeedback} pos · {member.neutralFeedback} neu · {member.negativeFeedback} neg
              </div>
            </button>
          </div>

          {/* Secondary Field Outputs Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 p-3.5 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219]">
            <div className="flex items-center gap-2.5">
              <TrendingUp className="w-4 h-4 text-[#0D6E47] dark:text-[#34D399] shrink-0" />
              <div>
                <div className="text-[10px] text-[#617869] dark:text-[#7C9887]">Promotional Sales</div>
                <div className="font-mono font-bold text-[#0C1C12] dark:text-[#ECFDF4] tabular-nums">
                  INR {member.salesRevenue.toLocaleString('en-IN')} ({member.unitsSold} units)
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2.5">
              <Ticket className="w-4 h-4 text-[#0D6E47] dark:text-[#34D399] shrink-0" />
              <div>
                <div className="text-[10px] text-[#617869] dark:text-[#7C9887]">Farm Visit Coupons</div>
                <div className="font-mono font-bold text-[#0C1C12] dark:text-[#ECFDF4] tabular-nums">
                  {member.couponsCount} coupons issued
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2.5">
              <Camera className="w-4 h-4 text-[#0D6E47] dark:text-[#34D399] shrink-0" />
              <div>
                <div className="text-[10px] text-[#617869] dark:text-[#7C9887]">Photos &amp; Videos</div>
                <div className="font-mono font-bold text-[#0C1C12] dark:text-[#ECFDF4] tabular-nums">
                  {member.mediaCount} uploads
                </div>
              </div>
            </div>
          </div>

          {/* Target Attainment Breakdown */}
          {teamTargets && (() => {
            const progress = computeMemberTargetProgress(
              {
                eventsParticipated: member.eventsParticipated,
                leadsCount: member.leadsCount,
                rechargesCount: member.rechargesCount,
                couponsCount: member.couponsCount,
                salesRevenueInr: member.salesRevenue,
                feedbackCount: member.feedbackCount,
              },
              teamTargets,
              selectedCadence,
              member.memberTier
            );
            return (
              <div className="p-4 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-white dark:bg-[#0F1C15] space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[#D7E2D8] dark:border-[#1F3528] pb-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-display font-semibold text-sm text-[#0C1C12] dark:text-[#ECFDF4]">
                        Target Attainment ({selectedCadence})
                      </span>
                      <span className={`px-2 py-0.5 rounded-md text-[10px] font-semibold font-mono ${progress.applies ? 'bg-[#E8F5ED] text-[#0D6E47] dark:bg-[#153021] dark:text-[#34D399]' : 'bg-[#FEF2F2] text-[#991B1B]'}`}>
                        {progress.applies ? `Overall: ${progress.overallPct}%` : 'Target Exempt'}
                      </span>
                    </div>
                    <div className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">
                      Comparing actual fieldwork against Leadership benchmark targets ({progress.metCount}/{progress.activeKpiCount} targets met).
                    </div>
                  </div>
                  <div className="flex items-center gap-1 p-1 bg-[#FAFDFB] dark:bg-[#122219] border border-[#D7E2D8] dark:border-[#1F3528] rounded-lg">
                    {(['Per Event', 'Weekly', 'Monthly', 'Overall Month'] as TargetCadence[]).map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setSelectedCadence(c)}
                        className={`px-2.5 py-1 rounded-md text-[10px] font-medium cursor-pointer whitespace-nowrap ${
                          selectedCadence === c
                            ? 'bg-[#0D6E47] text-white font-semibold'
                            : 'text-[#425B4B] dark:text-[#A6C0B0] hover:text-[#0C1C12]'
                        }`}
                      >
                        {c}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 pt-1">
                  {progress.kpis.map((kpi) => (
                    <div key={kpi.key} className="p-3 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219] space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">
                        <span>{kpi.label}</span>
                        <span className={`font-mono font-semibold ${kpi.pct >= 100 ? 'text-[#0D6E47] dark:text-[#34D399]' : 'text-[#0C1C12] dark:text-[#ECFDF4]'}`}>
                          {kpi.pct}%
                        </span>
                      </div>
                      <div className="font-mono font-bold text-sm text-[#0C1C12] dark:text-[#ECFDF4] tabular-nums">
                        {kpi.unit === 'inr' ? `₹${kpi.achieved.toLocaleString('en-IN')}` : kpi.achieved}
                        <span className="text-[11px] font-normal text-[#617869] dark:text-[#7C9887]">
                          {' '}/ {kpi.unit === 'inr' ? `₹${kpi.target.toLocaleString('en-IN')}` : kpi.target}
                        </span>
                      </div>
                      <div className="w-full bg-[#E2EAE3] dark:bg-[#1F3528] h-1.5 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${kpi.pct >= 100 ? 'bg-[#0D6E47] dark:bg-[#34D399]' : 'bg-[#10B981]'}`}
                          style={{ width: `${kpi.barPct}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })()}

          {/* Inner Filter Tabs */}
          <div className="flex flex-wrap items-center gap-1 p-1 bg-[#F3F6F3] dark:bg-[#122219] border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl">
            {(
              [
                { id: 'summary', label: 'All Highlights' },
                { id: 'events', label: `Events (${member.participatedEvents.length})` },
                { id: 'recharges', label: `Recharges (${member.recentRecharges.length})` },
                { id: 'leads', label: `Leads (${member.recentLeads.length})` },
                { id: 'feedbacks', label: `Feedbacks (${member.recentFeedbacks.length})` },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors ${
                  tab === item.id
                    ? 'bg-white dark:bg-[#193023] text-[#0D6E47] dark:text-[#34D399] shadow-xs'
                    : 'text-[#425B4B] dark:text-[#A6C0B0] hover:text-[#0C1C12] dark:hover:text-[#ECFDF4]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          {/* Tab Content */}
          {(tab === 'summary' || tab === 'events') && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h4 className="font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                  Events Attended ({member.participatedEvents.length})
                </h4>
                {tab === 'summary' && member.participatedEvents.length > 5 && (
                  <button
                    type="button"
                    onClick={() => setTab('events')}
                    className="text-[11px] font-semibold text-[#0D6E47] dark:text-[#34D399] hover:underline cursor-pointer"
                  >
                    View all {member.participatedEvents.length} →
                  </button>
                )}
              </div>
              {member.participatedEvents.length === 0 ? (
                <div className="p-4 border border-dashed border-[#D7E2D8] dark:border-[#1F3528] rounded-xl text-[#617869] dark:text-[#7C9887]">
                  No event attendances or assignments recorded in this scope yet.
                </div>
              ) : (
                <div className="border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl divide-y divide-[#D7E2D8] dark:divide-[#1F3528]">
                  {(tab === 'summary' ? member.participatedEvents.slice(0, 5) : member.participatedEvents).map((ev) => (
                    <div
                      key={ev.id}
                      className="px-3.5 py-2.5 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-semibold text-[#0D6E47] dark:text-[#34D399]">
                            {ev.eventCode}
                          </span>
                          <span className="font-semibold text-[#0C1C12] dark:text-[#ECFDF4] truncate">
                            {ev.name}
                          </span>
                        </div>
                        <div className="text-[11px] text-[#617869] dark:text-[#7C9887] font-mono">
                          {ev.eventDate} · {ev.status}
                          {ev.location ? ` · ${ev.location}` : ''}
                        </div>
                      </div>
                      {canOpenEvent && (
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onNavigate?.('event-details', ev.id);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#D7E2D8] dark:border-[#1F3528] text-[11px] font-semibold text-[#0D6E47] dark:text-[#34D399] hover:border-[#0D6E47] cursor-pointer shrink-0"
                        >
                          <span>Open</span>
                          <ExternalLink className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {(tab === 'summary' || tab === 'recharges') && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h4 className="font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                  App Installs &amp; Recharges Done ({member.rechargesCount})
                </h4>
                {tab === 'summary' && member.recentRecharges.length > 5 && (
                  <button
                    type="button"
                    onClick={() => setTab('recharges')}
                    className="text-[11px] font-semibold text-[#0D6E47] dark:text-[#34D399] hover:underline cursor-pointer"
                  >
                    View all {member.recentRecharges.length} →
                  </button>
                )}
              </div>
              {member.recentRecharges.length === 0 ? (
                <div className="p-4 border border-dashed border-[#D7E2D8] dark:border-[#1F3528] rounded-xl text-[#617869] dark:text-[#7C9887]">
                  No app installs or wallet recharges logged by {member.name} in this scope.
                </div>
              ) : (
                <div className="border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl overflow-x-auto">
                  <table className="w-full text-left text-[11px]">
                    <thead className="bg-[#FAFDFB] dark:bg-[#122219] border-b border-[#D7E2D8] dark:border-[#1F3528] text-[#425B4B] dark:text-[#A6C0B0]">
                      <tr>
                        <th className="py-2 px-3 font-medium">Date</th>
                        <th className="py-2 px-3 font-medium">Customer</th>
                        <th className="py-2 px-3 font-medium">Event</th>
                        <th className="py-2 px-3 font-medium">Status</th>
                        <th className="py-2 px-3 font-medium text-right">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#D7E2D8] dark:divide-[#1F3528]">
                      {(tab === 'summary' ? member.recentRecharges.slice(0, 5) : member.recentRecharges).map((r) => (
                        <tr key={r.id}>
                          <td className="py-2 px-3 font-mono tabular-nums text-[#617869] dark:text-[#7C9887]">{r.date || '-'}</td>
                          <td className="py-2 px-3 font-medium text-[#0C1C12] dark:text-[#ECFDF4]">
                            {r.customerName || 'App Subscriber'}
                            {r.mobileMasked ? ` · ${r.mobileMasked}` : ''}
                          </td>
                          <td className="py-2 px-3 text-[#425B4B] dark:text-[#A6C0B0]">{r.eventName || r.eventCode || '-'}</td>
                          <td className="py-2 px-3 text-[#425B4B] dark:text-[#A6C0B0]">
                            {r.appInstalled ? 'App Installed' : 'Existing'}
                            {r.recharged || r.rechargeAmount > 0 ? ' + Recharged' : ''}
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums font-bold text-[#0D6E47] dark:text-[#34D399]">
                            INR {Number(r.rechargeAmount || 0).toLocaleString('en-IN')}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {(tab === 'summary' || tab === 'leads') && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h4 className="font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                  Stall Leads Taken ({member.leadsCount})
                </h4>
                {tab === 'summary' && member.recentLeads.length > 5 && (
                  <button
                    type="button"
                    onClick={() => setTab('leads')}
                    className="text-[11px] font-semibold text-[#0D6E47] dark:text-[#34D399] hover:underline cursor-pointer"
                  >
                    View all {member.recentLeads.length} →
                  </button>
                )}
              </div>
              {member.recentLeads.length === 0 ? (
                <div className="p-4 border border-dashed border-[#D7E2D8] dark:border-[#1F3528] rounded-xl text-[#617869] dark:text-[#7C9887]">
                  No walk-in leads captured by {member.name} in this scope yet.
                </div>
              ) : (
                <div className="border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl overflow-x-auto">
                  <table className="w-full text-left text-[11px]">
                    <thead className="bg-[#FAFDFB] dark:bg-[#122219] border-b border-[#D7E2D8] dark:border-[#1F3528] text-[#425B4B] dark:text-[#A6C0B0]">
                      <tr>
                        <th className="py-2 px-3 font-medium">Date</th>
                        <th className="py-2 px-3 font-medium">Lead Name</th>
                        <th className="py-2 px-3 font-medium">Phone</th>
                        <th className="py-2 px-3 font-medium">Type &amp; Product</th>
                        <th className="py-2 px-3 font-medium">Event</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#D7E2D8] dark:divide-[#1F3528]">
                      {(tab === 'summary' ? member.recentLeads.slice(0, 5) : member.recentLeads).map((l) => (
                        <tr key={l.id}>
                          <td className="py-2 px-3 font-mono tabular-nums text-[#617869] dark:text-[#7C9887]">{l.date || '-'}</td>
                          <td className="py-2 px-3 font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">{l.leadName || 'Visitor'}</td>
                          <td className="py-2 px-3 font-mono text-[#0D6E47] dark:text-[#34D399] font-semibold">{l.mobileMasked || '-'}</td>
                          <td className="py-2 px-3 text-[#425B4B] dark:text-[#A6C0B0]">
                            {l.leadType || 'Walk-in'}
                            {l.interestedProducts ? ` · ${l.interestedProducts}` : ''}
                          </td>
                          <td className="py-2 px-3 text-[#425B4B] dark:text-[#A6C0B0]">{l.eventName || l.eventCode || '-'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {(tab === 'summary' || tab === 'feedbacks') && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h4 className="font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                  Customer Feedbacks Taken ({member.feedbackCount})
                </h4>
                {tab === 'summary' && member.recentFeedbacks.length > 5 && (
                  <button
                    type="button"
                    onClick={() => setTab('feedbacks')}
                    className="text-[11px] font-semibold text-[#0D6E47] dark:text-[#34D399] hover:underline cursor-pointer"
                  >
                    View all {member.recentFeedbacks.length} →
                  </button>
                )}
              </div>
              {member.recentFeedbacks.length === 0 ? (
                <div className="p-4 border border-dashed border-[#D7E2D8] dark:border-[#1F3528] rounded-xl text-[#617869] dark:text-[#7C9887]">
                  No customer feedback collected by {member.name} in this scope yet.
                </div>
              ) : (
                <div className="space-y-2">
                  {(tab === 'summary' ? member.recentFeedbacks.slice(0, 5) : member.recentFeedbacks).map((f) => (
                    <div
                      key={f.id}
                      className="p-3 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219] space-y-1"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <div className="flex items-center gap-2">
                          <span
                            className={`px-2 py-0.5 rounded-md font-semibold ${
                              f.sentiment === 'Positive'
                                ? 'bg-[#E8F5ED] dark:bg-[#153021] text-[#0D6E47] dark:text-[#34D399]'
                                : f.sentiment === 'Negative'
                                ? 'bg-[#FEF2F2] dark:bg-[#2A1215] text-[#991B1B] dark:text-[#FCA5A5]'
                                : 'bg-[#FEF3C7] dark:bg-[#2E230E] text-[#92400E] dark:text-[#FCD34D]'
                            }`}
                          >
                            {f.sentiment}
                          </span>
                          <span className="font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                            {f.customerName || 'Walk-in Customer'}
                          </span>
                          {f.product && (
                            <span className="text-[#425B4B] dark:text-[#A6C0B0]">· {f.product}</span>
                          )}
                        </div>
                        <span className="font-mono text-[#617869] dark:text-[#7C9887]">{f.date || '-'}</span>
                      </div>
                      {f.feedbackText && (
                        <p className="text-[#425B4B] dark:text-[#A6C0B0] leading-relaxed">
                          &ldquo;{f.feedbackText}&rdquo;
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
