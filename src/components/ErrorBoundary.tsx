import React from 'react';
import firebaseConfig from '../../firebase-applet-config.json';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, ErrorBoundaryState> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, errorMessage: error?.message || 'An unexpected application error occurred.' };
  }

  componentDidCatch(error: Error) {
    console.error('Application ErrorBoundary caught:', error);
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    let parsedMsg = this.state.errorMessage;
    try {
      const parsed = JSON.parse(this.state.errorMessage);
      if (parsed?.error) {
        parsedMsg = `${parsed.error} (${parsed.operationType} on ${parsed.path || 'unknown'})`;
      }
    } catch {
      // plain string error
    }

    const isDailyQuota = parsedMsg.includes("Free daily read units per project");
    const upgradeUrl = `https://console.firebase.google.com/project/${(firebaseConfig as any).projectId}/firestore/databases/${(firebaseConfig as any).firestoreDatabaseId}/data?openUpgradeDialog=true`;

    return (
      <div className="min-h-screen bg-[#F3F6F3] dark:bg-[#08110C] flex items-center justify-center p-6">
        <div className="max-w-lg w-full bg-white dark:bg-[#0F1C15] border border-[#FECACA] dark:border-[#7F1D1D] rounded-2xl p-6 space-y-4 text-xs shadow-sm">
          <h2 className="text-base font-display font-bold text-[#991B1B] dark:text-[#FCA5A5]">Workspace Notice</h2>
          <p className="text-[#0C1C12] dark:text-[#ECFDF4] leading-relaxed break-words">{parsedMsg}</p>
          {isDailyQuota && (
            <p className="text-[#425B4B] dark:text-[#A6C0B0] leading-relaxed">
              Firestore daily free-tier read quota exceeded. Quota resets tomorrow, or you can review database usage here:{' '}
              <a href={upgradeUrl} target="_blank" rel="noreferrer" className="text-[#0D6E47] dark:text-[#34D399] underline">
                Open Firebase Console
              </a>
            </p>
          )}
          <div className="flex gap-2">
            <button
              onClick={() => this.setState({ hasError: false, errorMessage: '' })}
              className="px-4 py-2.5 bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:hover:bg-[#059669] text-white dark:text-[#04120B] rounded-xl font-semibold cursor-pointer transition-colors"
            >
              Try Again
            </button>
            <button
              onClick={() => window.location.reload()}
              className="px-4 py-2.5 border border-[#D7E2D8] dark:border-[#223A2C] bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] rounded-xl font-medium cursor-pointer hover:bg-[#F3F7F4] dark:hover:bg-[#15261D] transition-colors"
            >
              Reload App
            </button>
          </div>
        </div>
      </div>
    );
  }
}
