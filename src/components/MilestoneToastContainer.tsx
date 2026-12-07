import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  Bell,
  Check,
  MessageSquare,
  Smartphone,
  Ticket,
  TrendingUp,
  X,
} from 'lucide-react';
import { NotificationItem } from '../types';

export interface ToastAlertItem extends NotificationItem {
  isPreview?: boolean;
}

interface MilestoneToastContainerProps {
  toasts: ToastAlertItem[];
  onDismiss: (id: string) => void;
  onDismissAll: () => void;
  onMarkRead: (id: string, isPreview?: boolean) => void;
  onOpenEvent: (eventId: string, notifId: string, isPreview?: boolean) => void;
}

function getToastMeta(item: ToastAlertItem) {
  const type = String(item.type || '');

  if (type === 'MILESTONE_NEW_SALES_RECORD') {
    return {
      category: 'Sales Record',
      icon: Award,
      borderClass: 'border-[#86EFAC] dark:border-[#10B981]/50',
      iconBoxClass: 'bg-[#ECF6F0] dark:bg-[#13291E] text-[#0D6E47] dark:text-[#34D399] border-[#BBF7D0] dark:border-[#1F3D2C]',
      kickerClass: 'text-[#0D6E47] dark:text-[#34D399]',
    };
  }
  if (type === 'MILESTONE_EVENT_REVENUE' || type === 'MILESTONE_CONFIRMED_ORDER') {
    return {
      category: 'Revenue Milestone',
      icon: TrendingUp,
      borderClass: 'border-[#86EFAC] dark:border-[#10B981]/50',
      iconBoxClass: 'bg-[#ECF6F0] dark:bg-[#13291E] text-[#0D6E47] dark:text-[#34D399] border-[#BBF7D0] dark:border-[#1F3D2C]',
      kickerClass: 'text-[#0D6E47] dark:text-[#34D399]',
    };
  }
  if (type === 'MILESTONE_INTERN_FEEDBACK_VOLUME' || type === 'MILESTONE_EVENT_FEEDBACK_VOLUME') {
    return {
      category: 'Feedback Milestone',
      icon: MessageSquare,
      borderClass: 'border-[#86EFAC] dark:border-[#10B981]/50',
      iconBoxClass: 'bg-[#ECF6F0] dark:bg-[#13291E] text-[#0D6E47] dark:text-[#34D399] border-[#BBF7D0] dark:border-[#1F3D2C]',
      kickerClass: 'text-[#0D6E47] dark:text-[#34D399]',
    };
  }
  if (type === 'MILESTONE_COUPONS_VOLUME') {
    return {
      category: 'Coupons Milestone',
      icon: Ticket,
      borderClass: 'border-[#86EFAC] dark:border-[#10B981]/50',
      iconBoxClass: 'bg-[#ECF6F0] dark:bg-[#13291E] text-[#0D6E47] dark:text-[#34D399] border-[#BBF7D0] dark:border-[#1F3D2C]',
      kickerClass: 'text-[#0D6E47] dark:text-[#34D399]',
    };
  }
  if (type === 'MILESTONE_APP_RECHARGE_VOLUME') {
    return {
      category: 'App Recharge Milestone',
      icon: Smartphone,
      borderClass: 'border-[#86EFAC] dark:border-[#10B981]/50',
      iconBoxClass: 'bg-[#ECF6F0] dark:bg-[#13291E] text-[#0D6E47] dark:text-[#34D399] border-[#BBF7D0] dark:border-[#1F3D2C]',
      kickerClass: 'text-[#0D6E47] dark:text-[#34D399]',
    };
  }
  if (item.severity === 'critical' || item.severity === 'warning') {
    return {
      category: item.severity === 'critical' ? 'Critical Alert' : 'Field Warning',
      icon: AlertTriangle,
      borderClass: item.severity === 'critical' ? 'border-[#FECACA] dark:border-[#7F1D1D]' : 'border-[#FDE68A] dark:border-[#92400E]',
      iconBoxClass:
        item.severity === 'critical'
          ? 'bg-[#FEF2F2] dark:bg-[#2A1215] text-[#DC2626] dark:text-[#FCA5A5] border-[#FECACA] dark:border-[#7F1D1D]'
          : 'bg-[#FFFBEB] dark:bg-[#241A08] text-[#D97706] dark:text-[#FBBF24] border-[#FDE68A] dark:border-[#92400E]',
      kickerClass: item.severity === 'critical' ? 'text-[#DC2626] dark:text-[#FCA5A5]' : 'text-[#B45309] dark:text-[#FBBF24]',
    };
  }
  return {
    category: 'Leadership Update',
    icon: Bell,
    borderClass: 'border-[#D7E2D8] dark:border-[#1F3528]',
    iconBoxClass: 'bg-[#F7FAF7] dark:bg-[#15261D] text-[#0D6E47] dark:text-[#34D399] border-[#D7E2D8] dark:border-[#1F3528]',
    kickerClass: 'text-[#0D6E47] dark:text-[#34D399]',
  };
}

const SingleToastCard: React.FC<{
  item: ToastAlertItem;
  onDismiss: (id: string) => void;
  onMarkRead: (id: string, isPreview?: boolean) => void;
  onOpenEvent: (eventId: string, notifId: string, isPreview?: boolean) => void;
}> = ({ item, onDismiss, onMarkRead, onOpenEvent }) => {
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused) return;
    const durationMs = item.severity === 'critical' ? 11000 : 8500;
    const timer = window.setTimeout(() => {
      onDismiss(item.id);
    }, durationMs);
    return () => window.clearTimeout(timer);
  }, [item.id, item.severity, paused, onDismiss]);

  const meta = getToastMeta(item);
  const Icon = meta.icon;
  const timeLabel = new Date(item.createdAt || Date.now()).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });

  return (
    <div
      role={item.severity === 'critical' ? 'alert' : 'status'}
      aria-live={item.severity === 'critical' ? 'assertive' : 'polite'}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      className={`pointer-events-auto toast-enter bg-white/95 dark:bg-[#0F1C15]/95 backdrop-blur-md border ${meta.borderClass} rounded-2xl shadow-xl p-3.5 text-xs text-[#0C1C12] dark:text-[#ECFDF4]`}
    >
      <div className="flex items-start gap-3">
        <div
          className={`w-8 h-8 rounded-xl border flex items-center justify-center shrink-0 mt-0.5 ${meta.iconBoxClass}`}
        >
          <Icon className="w-4 h-4" />
        </div>

        <div className="flex-1 min-w-0 space-y-1">
          <div className="flex items-center justify-between gap-2">
            <div className="text-[11px] font-medium truncate flex items-center gap-1.5">
              <span className={meta.kickerClass}>{meta.category}</span>
              <span className="text-[#7C9887]" aria-hidden="true">·</span>
              <span className="text-[#617869] dark:text-[#7C9887] font-mono tabular-nums">{timeLabel}</span>
              {item.isPreview && (
                <>
                  <span className="text-[#7C9887]" aria-hidden="true">·</span>
                  <span className="text-[#617869] dark:text-[#7C9887]">Preview</span>
                </>
              )}
            </div>
            <button
              type="button"
              onClick={() => onDismiss(item.id)}
              aria-label="Dismiss notification"
              className="p-1 rounded-lg text-[#617869] dark:text-[#A6C0B0] hover:text-[#0C1C12] dark:hover:text-white hover:bg-[#EAF0EA] dark:hover:bg-[#15261D] transition-colors cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="font-semibold text-[#0C1C12] dark:text-[#ECFDF4] leading-snug">{item.title}</div>
          {item.message && (
            <p className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0] leading-relaxed line-clamp-3">{item.message}</p>
          )}

          <div className="pt-1.5 flex items-center justify-between gap-3">
            {item.eventId ? (
              <button
                type="button"
                onClick={() => onOpenEvent(item.eventId!, item.id, item.isPreview)}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0D6E47] dark:text-[#34D399] hover:underline cursor-pointer whitespace-nowrap shrink-0"
              >
                Open Event
                <ArrowRight className="w-3 h-3" />
              </button>
            ) : (
              <span />
            )}

            <button
              type="button"
              onClick={() => onMarkRead(item.id, item.isPreview)}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-[#425B4B] dark:text-[#A6C0B0] hover:text-[#0C1C12] dark:hover:text-white cursor-pointer whitespace-nowrap shrink-0"
            >
              <Check className="w-3 h-3" />
              {item.isPreview ? 'Close' : 'Mark Read'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export const MilestoneToastContainer: React.FC<MilestoneToastContainerProps> = ({
  toasts,
  onDismiss,
  onDismissAll,
  onMarkRead,
  onOpenEvent,
}) => {
  if (toasts.length === 0) return null;

  return (
    <div
      className="fixed bottom-20 lg:bottom-4 right-3 sm:right-4 z-50 w-[calc(100vw-1.5rem)] sm:w-96 flex flex-col gap-2.5 pointer-events-none no-print"
      aria-label="Leadership milestone notifications"
    >
      {toasts.length >= 2 && (
        <div className="flex justify-end pointer-events-auto">
          <button
            type="button"
            onClick={onDismissAll}
            className="px-3 py-1 bg-white/95 dark:bg-[#0F1C15]/95 backdrop-blur-md border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl shadow-sm text-[11px] font-medium text-[#425B4B] dark:text-[#A6C0B0] hover:text-[#0C1C12] dark:hover:text-white cursor-pointer whitespace-nowrap"
          >
            Dismiss All ({toasts.length})
          </button>
        </div>
      )}

      {toasts.map((item) => (
        <SingleToastCard
          key={item.id}
          item={item}
          onDismiss={onDismiss}
          onMarkRead={onMarkRead}
          onOpenEvent={onOpenEvent}
        />
      ))}
    </div>
  );
};
