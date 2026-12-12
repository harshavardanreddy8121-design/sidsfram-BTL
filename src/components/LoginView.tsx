import React, { useState } from 'react';
import { Briefcase, ClipboardList, Moon, ShieldCheck, Sun } from 'lucide-react';
import { SignInPortal, signInWithGoogle, signInWithGoogleBasic } from '../lib/firebase';

interface LoginViewProps {
  portal: SignInPortal;
  onPortalChange: (portal: SignInPortal) => void;
  externalError?: string | null;
  theme?: 'light' | 'dark';
  onToggleTheme?: () => void;
}

export const LoginView: React.FC<LoginViewProps> = ({
  portal,
  onPortalChange,
  externalError,
  theme = 'light',
  onToggleTheme,
}) => {
  const [loading, setLoading] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [oauthBlocked, setOauthBlocked] = useState(false);

  const errorMessage = localError || externalError;

  const handleGoogleSignIn = async (selectedPortal: SignInPortal, basicOnly = false) => {
    setLoading(true);
    setLocalError(null);
    if (!basicOnly) setOauthBlocked(false);
    onPortalChange(selectedPortal);
    try {
      if (basicOnly) {
        await signInWithGoogleBasic(selectedPortal);
      } else {
        await signInWithGoogle(selectedPortal);
      }
    } catch (err: any) {
      if (err?.code === 'OAUTH_UNVERIFIED_BLOCKED') {
        setOauthBlocked(true);
      }
      setLocalError(err?.message || 'Sign in was cancelled or failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const isLeadershipPortal = portal === 'leadership';
  const isExecutivePortal = portal === 'full-timer';

  const heading = isLeadershipPortal
    ? 'Leadership Office Login'
    : isExecutivePortal
    ? 'Marketing Executives Login'
    : 'Interns Login';

  const subtitle = isLeadershipPortal
    ? 'Office leadership command portal for event ROI, performance analytics, KPR progress, CAC, and ground-level intelligence.'
    : isExecutivePortal
    ? 'On-field marketing executive workspace for planning events, BTL recce, attendance, travel allowance, and execution.'
    : 'Field intern data entry portal for customer feedback, sales, wallet recharges, farm coupons, and event photos.';

  const buttonLabel = loading
    ? 'Signing in...'
    : isLeadershipPortal
    ? 'Sign in with Google (Leadership)'
    : isExecutivePortal
    ? 'Sign in with Google (Executives)'
    : 'Sign in with Google (Interns)';

  return (
    <div className="min-h-screen bg-[#F3F6F3] dark:bg-[#08110C] text-[#0C1C12] dark:text-[#ECFDF4] flex items-center justify-center p-4 sm:p-6 transition-colors duration-200">
      <div className="w-full max-w-md bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-3xl p-6 sm:p-8 shadow-[0_24px_60px_-24px_rgba(12,28,18,0.18)] space-y-6">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <img
              src="/assets/aistudio/image_7cc9fec6.png"
              alt="Sid's Farm Logo"
              referrerPolicy="no-referrer"
              className="w-11 h-11 object-contain rounded-xl bg-[#0F3D22] p-1 shrink-0"
            />
            <div>
              <div className="font-display font-bold text-base tracking-tight text-[#0C1C12] dark:text-[#ECFDF4]">
                Sid&apos;s Farm
              </div>
              <div className="text-[11px] text-[#0D6E47] dark:text-[#34D399] font-medium">
                BTL Field Intelligence
              </div>
            </div>
          </div>
          {onToggleTheme && (
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={theme === 'dark' ? 'Switch to Daylight theme' : 'Switch to Night theme'}
              className="min-h-[38px] px-3 py-1.5 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#F3F6F3] dark:bg-[#15261D] text-xs font-medium text-[#0C1C12] dark:text-[#ECFDF4] flex items-center gap-1.5 hover:border-[#0D6E47] transition-colors cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="w-3.5 h-3.5 text-[#FBBF24]" /> : <Moon className="w-3.5 h-3.5 text-[#0D6E47]" />}
            </button>
          )}
        </div>

        <div className="space-y-1.5">
          <h2 className="font-display text-xl sm:text-2xl font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
            {heading}
          </h2>
          <p className="text-xs text-[#425B4B] dark:text-[#A6C0B0] leading-relaxed">
            {subtitle}
          </p>
        </div>

        <div className="grid grid-cols-3 gap-1.5 p-1 bg-[#EAF0EA] dark:bg-[#15261D] border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl">
          <button
            type="button"
            onClick={() => {
              setLocalError(null);
              onPortalChange('leadership');
            }}
            className={`min-h-[42px] flex items-center justify-center gap-1.5 px-2 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
              isLeadershipPortal
                ? 'bg-[#0D6E47] dark:bg-[#10B981] text-white dark:text-[#04120B] shadow-sm'
                : 'text-[#425B4B] dark:text-[#A6C0B0] hover:text-[#0C1C12]'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
            <span>Leadership</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setLocalError(null);
              onPortalChange('full-timer');
            }}
            className={`min-h-[42px] flex items-center justify-center gap-1.5 px-2 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
              isExecutivePortal
                ? 'bg-[#0D6E47] dark:bg-[#10B981] text-white dark:text-[#04120B] shadow-sm'
                : 'text-[#425B4B] dark:text-[#A6C0B0] hover:text-[#0C1C12]'
            }`}
          >
            <Briefcase className="w-3.5 h-3.5 shrink-0" />
            <span>Executives</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setLocalError(null);
              onPortalChange('intern');
            }}
            className={`min-h-[42px] flex items-center justify-center gap-1.5 px-2 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
              portal === 'intern'
                ? 'bg-[#0D6E47] dark:bg-[#10B981] text-white dark:text-[#04120B] shadow-sm'
                : 'text-[#425B4B] dark:text-[#A6C0B0] hover:text-[#0C1C12]'
            }`}
          >
            <ClipboardList className="w-3.5 h-3.5 shrink-0" />
            <span>Interns</span>
          </button>
        </div>

        {errorMessage && (
          <div className="p-3.5 rounded-xl bg-[#FEF2F2] dark:bg-[#2A1215] border border-[#FECACA] dark:border-[#7F1D1D] text-xs text-[#991B1B] dark:text-[#FCA5A5] leading-relaxed space-y-2.5">
            <div>{errorMessage}</div>
            {oauthBlocked && (
              <button
                type="button"
                disabled={loading}
                onClick={() => handleGoogleSignIn(portal, true)}
                className="w-full py-2 px-3 rounded-lg bg-white dark:bg-[#122219] border border-[#FCA5A5] dark:border-[#7F1D1D] text-[#0C1C12] dark:text-[#ECFDF4] font-semibold hover:bg-[#FAFDFB] cursor-pointer"
              >
                Continue with Standard Sign-In (Without Google Drive / Mail)
              </button>
            )}
          </div>
        )}

        <button
          type="button"
          onClick={() => handleGoogleSignIn(portal, false)}
          disabled={loading}
          className={`w-full min-h-[48px] flex items-center justify-center gap-3 px-4 py-3 rounded-xl text-sm font-semibold transition-all disabled:opacity-60 cursor-pointer ${
            isLeadershipPortal || isExecutivePortal
              ? 'bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:hover:bg-[#059669] text-white dark:text-[#04120B]'
              : 'bg-white dark:bg-[#15261D] border border-[#0D6E47] dark:border-[#34D399] text-[#0D6E47] dark:text-[#34D399] hover:bg-[#EAF0EA]'
          }`}
        >
          <span className="w-5 h-5 rounded-full bg-white flex items-center justify-center shrink-0">
            <svg className="w-4 h-4" viewBox="0 0 48 48" aria-hidden="true">
              <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
              <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
              <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
              <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
            </svg>
          </span>
          <span className="truncate">{buttonLabel}</span>
        </button>

        <div className="pt-4 border-t border-[#D7E2D8] dark:border-[#1F3528] text-[11px] text-[#617869] dark:text-[#7C9887] text-center">
          Authorized workspace accounts only
        </div>
      </div>
    </div>
  );
};
