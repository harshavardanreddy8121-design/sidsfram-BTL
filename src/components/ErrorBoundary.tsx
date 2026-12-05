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
    const upgradeUrl = `https://console.firebase.google.com/project/${firebaseConfig.projectId}/firestore/databases/${firebaseConfig.firestoreDatabaseId}/data?openUpgradeDialog=true`;

    return (
      <div className="min-h-screen bg-[#FAF9F4] flex items-center justify-center p-6">
        <div className="max-w-lg w-full bg-white border border-[#FECACA] rounded-xl p-6 space-y-4 text-xs">
          <h2 className="text-base font-semibold text-[#991B1B]">Workspace Notice</h2>
          <p className="text-[#111C14] leading-relaxed break-words">{parsedMsg}</p>
          {isDailyQuota && (
            <p className="text-[#526658] leading-relaxed">
              Firestore daily free-tier read quota exceeded. Quota resets tomorrow, or you can review database usage here:{' '}
              <a href={upgradeUrl} target="_blank" rel="noreferrer" className="text-[#166534] underline">
                Open Firebase Console
              </a>
            </p>
          )}
          <div className="flex gap-2">
            <button
              onClick={() => this.setState({ hasError: false, errorMessage: '' })}
              className="px-4 py-2 bg-[#166534] text-white rounded-lg font-medium cursor-pointer"
            >
              Try Again
            </button>
            <button
              onClick={() => window.location.reload()}
              className="px-4 py-2 border border-[#E2EAE3] rounded-lg font-medium cursor-pointer"
            >
              Reload App
            </button>
          </div>
        </div>
      </div>
    );
  }
}
