import React, { useEffect, useState } from 'react';
import {
  Briefcase,
  Check,
  ClipboardList,
  Copy,
  ExternalLink,
  Maximize2,
  Share2,
  ShieldCheck,
  Smartphone,
  X,
} from 'lucide-react';
import { SignInPortal } from '../lib/firebase';
import {
  buildShareAppUrl,
  getImmediateStandaloneBaseUrl,
  resolveStandaloneBaseUrl,
} from '../lib/appShareUrl';

interface ShareAppModalProps {
  open: boolean;
  onClose: () => void;
  defaultPortal?: SignInPortal | 'all';
}

export const ShareAppModal: React.FC<ShareAppModalProps> = ({
  open,
  onClose,
  defaultPortal = 'all',
}) => {
  const [baseUrl, setBaseUrl] = useState<string>(() => getImmediateStandaloneBaseUrl());
  const [selectedPortal, setSelectedPortal] = useState<SignInPortal | 'all'>(defaultPortal);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    setSelectedPortal(defaultPortal);
    resolveStandaloneBaseUrl().then((url) => {
      if (url) setBaseUrl(url);
    });
  }, [open, defaultPortal]);

  if (!open) return null;

  const shareUrl = buildShareAppUrl(baseUrl, selectedPortal);
  const canNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const handleCopy = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      // Fallback copy via temporary input
      const el = document.createElement('input');
      el.value = shareUrl;
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      document.body.removeChild(el);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    }
  };

  const handleNativeShare = async () => {
    if (!shareUrl || !canNativeShare) return;
    try {
      await navigator.share({
        title: "Sid's Farm BTL Intelligence",
        text: "Open Sid's Farm BTL Marketing Intelligence App in full screen:",
        url: shareUrl,
      });
    } catch {
      // User cancelled share sheet
    }
  };

  const portalLabel =
    selectedPortal === 'intern'
      ? 'Interns Field Portal'
      : selectedPortal === 'full-timer'
      ? 'Marketing Executives Portal'
      : selectedPortal === 'leadership'
      ? 'Leadership Command Portal'
      : 'All Portals (Login Selector)';

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl shadow-2xl overflow-hidden text-xs"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-[#D7E2D8] dark:border-[#1F3528] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-[#E8F5ED] dark:bg-[#13291E] border border-[#BBF7D0] dark:border-[#1F3D2C] flex items-center justify-center shrink-0">
              <Maximize2 className="w-4 h-4 text-[#0D6E47] dark:text-[#34D399]" />
            </div>
            <div>
              <h3 className="font-display text-sm sm:text-base font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                Share Full-Screen App Link
              </h3>
              <p className="text-[11px] text-[#617869] dark:text-[#86A392]">
                Opens the standalone Sid&apos;s Farm app directly in full screen for your team.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-1.5 rounded-lg text-[#617869] hover:text-[#0C1C12] dark:hover:text-[#ECFDF4] hover:bg-[#F3F6F3] dark:hover:bg-[#15261D] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Role Target Selector */}
          <div className="space-y-2">
            <label className="block font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
              Choose Destination View for This Link
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
              {[
                { id: 'all' as const, label: 'All Portals', icon: Maximize2 },
                { id: 'intern' as const, label: 'Interns', icon: ClipboardList },
                { id: 'full-timer' as const, label: 'Executives', icon: Briefcase },
                { id: 'leadership' as const, label: 'Leadership', icon: ShieldCheck },
              ].map((item) => {
                const Icon = item.icon;
                const active = selectedPortal === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setSelectedPortal(item.id);
                      setCopied(false);
                    }}
                    className={`min-h-[38px] px-2.5 py-2 rounded-xl border flex items-center justify-center gap-1.5 font-semibold cursor-pointer transition-colors ${
                      active
                        ? 'bg-[#0D6E47] border-[#0D6E47] text-white dark:bg-[#10B981] dark:border-[#10B981] dark:text-[#04120B]'
                        : 'bg-[#FAFDFB] dark:bg-[#122219] border-[#D7E2D8] dark:border-[#223A2C] text-[#425B4B] dark:text-[#A6C0B0]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Copyable Standalone URL */}
          <div className="p-3.5 rounded-xl border border-[#D7E2D8] dark:border-[#223A2C] bg-[#FAFDFB] dark:bg-[#122219] space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-[#0D6E47] dark:text-[#34D399]">
                Standalone App URL ({portalLabel})
              </span>
              <span className="text-[10px] font-semibold text-[#065F46] dark:text-[#6EE7B7]">
                Full Screen · No Editor Chrome
              </span>
            </div>

            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={shareUrl}
                onFocus={(e) => e.target.select()}
                className="flex-1 min-w-0 px-3 py-2.5 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#0F1C15] text-[#0C1C12] dark:text-[#ECFDF4] font-mono text-[11px] focus:outline-none"
              />
              <button
                type="button"
                onClick={handleCopy}
                className="px-4 py-2.5 min-h-[40px] bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:hover:bg-[#059669] text-white dark:text-[#04120B] rounded-xl font-semibold flex items-center gap-1.5 cursor-pointer shrink-0 transition-colors"
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'Copied!' : 'Copy Link'}</span>
              </button>
            </div>
          </div>

          {/* Mobile Full-Screen Tip */}
          <div className="p-3 rounded-xl bg-[#F0F7F2] dark:bg-[#13291E] border border-[#BBF7D0] dark:border-[#1F3D2C] flex items-start gap-2.5 text-[11px] text-[#14532D] dark:text-[#A7F3D0] leading-relaxed">
            <Smartphone className="w-4 h-4 shrink-0 mt-0.5 text-[#0D6E47] dark:text-[#34D399]" />
            <div>
              <strong>Share this link</strong> instead of copying your browser address bar. Recipients open straight into the full-screen Sid&apos;s Farm app and can tap <strong>Add to Home Screen</strong> on Android/iPhone to launch it full screen like a native app.
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            {shareUrl ? (
              <a
                href={shareUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#D7E2D8] dark:border-[#223A2C] bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] font-semibold hover:border-[#0D6E47] transition-colors"
              >
                <ExternalLink className="w-3.5 h-3.5 text-[#0D6E47] dark:text-[#34D399]" />
                <span>Open Full-Screen App</span>
              </a>
            ) : (
              <span />
            )}

            <div className="flex items-center gap-2">
              {canNativeShare && (
                <button
                  type="button"
                  onClick={handleNativeShare}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-[#0D6E47] dark:border-[#34D399] text-[#0D6E47] dark:text-[#34D399] font-semibold hover:bg-[#F0F7F2] dark:hover:bg-[#15261D] cursor-pointer"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <span>Share via...</span>
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl bg-[#EAF0EA] dark:bg-[#15261D] text-[#0C1C12] dark:text-[#ECFDF4] font-semibold cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
