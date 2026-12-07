import React, { useEffect, useState } from 'react';
import { Cloud, ExternalLink, ImageOff } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { getGoogleWorkspaceAccessToken } from '../lib/firebase';

export const DriveMediaImg: React.FC<{
  fileUrl: string;
  alt: string;
  driveFileId?: string | null;
  driveWebViewLink?: string | null;
  className?: string;
}> = ({ fileUrl, alt, driveFileId, driveWebViewLink, className = 'w-full h-full object-cover' }) => {
  const [localFailed, setLocalFailed] = useState(false);
  const [driveBlobUrl, setDriveBlobUrl] = useState<string | null>(null);
  const [driveLoadState, setDriveLoadState] = useState<'idle' | 'loading' | 'loaded' | 'auth_needed' | 'failed'>('idle');

  useEffect(() => {
    setLocalFailed(false);
    setDriveLoadState('idle');
    setDriveBlobUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
  }, [fileUrl, driveFileId]);

  useEffect(() => {
    let active = true;
    let createdUrl: string | null = null;

    const loadFromDrive = async () => {
      if (!localFailed || !driveFileId) return;
      const token = getGoogleWorkspaceAccessToken();
      if (!token) {
        setDriveLoadState('auth_needed');
        return;
      }
      setDriveLoadState('loading');
      try {
        const blob = await apiFetch<Blob>(`/api/drive/media/${encodeURIComponent(driveFileId)}`);
        if (!active) return;
        createdUrl = URL.createObjectURL(blob);
        setDriveBlobUrl(createdUrl);
        setDriveLoadState('loaded');
      } catch {
        if (!active) return;
        setDriveLoadState('failed');
      }
    };

    loadFromDrive();

    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [localFailed, driveFileId]);

  const activeSrc = driveBlobUrl || (localFailed ? null : fileUrl);

  if (!activeSrc || (localFailed && driveLoadState === 'failed')) {
    return (
      <div className={`flex flex-col items-center justify-center p-3 bg-[#F3F7F4] dark:bg-[#122219] text-[#617869] dark:text-[#A6C0B0] text-center ${className}`}>
        <ImageOff className="w-5 h-5 mb-1 opacity-60" />
        <span className="text-[11px] font-medium">Photo requires Drive sync</span>
        {driveWebViewLink && (
          <a
            href={driveWebViewLink}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-1 inline-flex items-center gap-1 text-[10px] text-[#0D6E47] dark:text-[#34D399] hover:underline"
          >
            <Cloud className="w-3 h-3" /> View in Drive <ExternalLink className="w-2.5 h-2.5" />
          </a>
        )}
      </div>
    );
  }

  return (
    <img
      src={activeSrc}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => {
        if (!localFailed) {
          setLocalFailed(true);
        }
      }}
      className={className}
    />
  );
};
