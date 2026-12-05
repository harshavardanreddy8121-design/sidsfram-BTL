import React, { useState } from 'react';
import { Briefcase, ClipboardList } from 'lucide-react';
import { SignInPortal, signInWithGoogle } from '../lib/firebase';

interface LoginViewProps {
  portal: SignInPortal;
  onPortalChange: (portal: SignInPortal) => void;
  externalError?: string | null;
}

export const LoginView: React.FC<LoginViewProps> = ({
  portal,
  onPortalChange,
  externalError,
}) => {
  const [loading, setLoading] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const errorMessage = localError || externalError;

  const handleGoogleSignIn = async (selectedPortal: SignInPortal) => {
    setLoading(true);
    setLocalError(null);
    onPortalChange(selectedPortal);
    try {
      await signInWithGoogle(selectedPortal);
    } catch (err: any) {
      setLocalError(err?.message || 'Sign in was cancelled or failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const isExecutivePortal = portal === 'full-timer';

  return (
    <div className="min-h-screen bg-[#FAF9F4] flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white border border-[#E5E5DC] rounded-2xl p-8 space-y-6">
        <div className="flex items-center justify-center gap-3">
          <img
            src="/assets/aistudio/image_7cc9fec6.png"
            alt="Sid's Farm Logo"
            className="w-12 h-12 object-contain shrink-0"
          />
          <div>
            <div className="font-bold text-lg text-[#111C14] leading-tight">Sid&apos;s Farm</div>
            <div className="text-xs text-[#526658]">BTL Marketing</div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 p-1 bg-[#F3F7F4] border border-[#E2EAE3] rounded-xl">
          <button
            type="button"
            onClick={() => {
              setLocalError(null);
              onPortalChange('full-timer');
            }}
            className={`flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              isExecutivePortal
                ? 'bg-[#166534] text-white'
                : 'text-[#526658] hover:text-[#111C14]'
            }`}
          >
            <Briefcase className="w-3.5 h-3.5 shrink-0" />
            <span>Marketing Executives</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setLocalError(null);
              onPortalChange('intern');
            }}
            className={`flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              !isExecutivePortal
                ? 'bg-[#166534] text-white'
                : 'text-[#526658] hover:text-[#111C14]'
            }`}
          >
            <ClipboardList className="w-3.5 h-3.5 shrink-0" />
            <span>Interns</span>
          </button>
        </div>

        <h1 className="text-xl font-semibold text-center text-[#111C14]">
          {isExecutivePortal ? 'Marketing Executives Login' : 'Interns Login'}
        </h1>

        {errorMessage && (
          <div className="p-3.5 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#991B1B] leading-relaxed">
            {errorMessage}
          </div>
        )}

        <button
          type="button"
          onClick={() => handleGoogleSignIn(portal)}
          disabled={loading}
          className={`w-full flex items-center justify-center gap-3 px-4 py-3 rounded-lg text-sm font-medium transition-colors disabled:opacity-60 cursor-pointer ${
            isExecutivePortal
              ? 'bg-[#166534] text-white hover:bg-[#14532D]'
              : 'bg-white border border-[#166534] text-[#166534] hover:bg-[#F0F7F2]'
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
          <span>
            {loading
              ? 'Signing in...'
              : isExecutivePortal
                ? 'Sign in with Google (Marketing Executives)'
                : 'Sign in with Google (Interns)'}
          </span>
        </button>
      </div>
    </div>
  );
};
