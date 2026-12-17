import { apiFetch } from './api';
import { compressImageFile } from './exportUtils';
import { ensureGoogleDriveAccessToken, getGoogleWorkspaceAccessToken } from './firebase';
import { withExponentialBackoff } from './firestoreStore';

export interface UploadedMediaFileMeta {
  mediaType: 'image' | 'video' | 'document';
  category: string;
  fileName: string;
  mimeType: string;
  fileUrl: string;
  fileSize: number;
  driveFileId?: string | null;
  driveWebViewLink?: string | null;
  driveFolderId?: string | null;
  driveOwnerEmail?: string | null;
  driveSyncedAt?: string | null;
  aiAnalysis?: any;
}

export interface AutoDriveUploadResult {
  files: UploadedMediaFileMeta[];
  analyzedCount: number;
  failedCount: number;
  driveSyncedCount: number;
  driveEventFolderLink: string | null;
  driveWarnings: string[];
  analysisWarnings: string[];
  hadDriveToken: boolean;
}

export interface AutoDriveUploadOptions {
  eventName: string;
  eventCode?: string;
  eventCategory?: string;
  venueName?: string;
  category: string;
  mediaSubfolder?: 'photos' | 'bills';
  runAiAnalysis?: boolean;
  syncToDrive?: boolean;
  promptDriveOAuth?: boolean;
  maxWidth?: number;
  quality?: number;
  chunkSize?: number;
  onProgress?: (text: string) => void;
}

/**
 * Automatically syncs to Google Drive if the user already linked Drive (or if promptDriveOAuth is true),
 * and uploads files to /api/media/upload so they land in app storage and optionally inside
 * Sids Farm BTL Intelligence / Events / <Event Name> (<Event Code>) / {Photos|Bills & Receipts}.
 */
export async function uploadMediaFilesWithAutoDrive(
  rawFiles: File[],
  options: AutoDriveUploadOptions
): Promise<AutoDriveUploadResult> {
  const {
    eventName,
    eventCode = '',
    eventCategory = '',
    venueName = '',
    category,
    mediaSubfolder = 'photos',
    runAiAnalysis = true,
    syncToDrive = true,
    promptDriveOAuth = false,
    maxWidth = 1400,
    quality = 0.8,
    chunkSize = 6,
    onProgress,
  } = options;

  if (!rawFiles || rawFiles.length === 0) {
    return {
      files: [],
      analyzedCount: 0,
      failedCount: 0,
      driveSyncedCount: 0,
      driveEventFolderLink: null,
      driveWarnings: [],
      analysisWarnings: [],
      hadDriveToken: Boolean(getGoogleWorkspaceAccessToken()),
    };
  }

  // Only prompt interactive Drive OAuth during upload if explicitly requested;
  // otherwise sync to Drive automatically when already connected without interrupting field uploads with OAuth popups.
  let driveToken = getGoogleWorkspaceAccessToken();
  if (syncToDrive && promptDriveOAuth && !driveToken) {
    onProgress?.('Connecting Google Drive...');
    driveToken = await ensureGoogleDriveAccessToken();
  }

  const allFiles: UploadedMediaFileMeta[] = [];
  const driveWarnings: string[] = [];
  const analysisWarnings: string[] = [];
  let analyzedCount = 0;
  let failedCount = 0;
  let driveSyncedCount = 0;
  let driveEventFolderLink: string | null = null;

  for (let i = 0; i < rawFiles.length; i += chunkSize) {
    const chunk = rawFiles.slice(i, i + chunkSize);
    const doneNum = Math.min(i + chunk.length, rawFiles.length);
    onProgress?.(`Uploading ${doneNum} / ${rawFiles.length}...`);

    const processedChunk = await Promise.all(
      chunk.map((file) => {
        const lower = String(file.name || '').toLowerCase();
        const isImg =
          file.type.startsWith('image/') ||
          /\.(jpe?g|png|webp|bmp|avif|heic|heif)$/i.test(lower);
        return isImg ? compressImageFile(file, maxWidth, quality) : Promise.resolve(file);
      })
    );

    const activeToken = getGoogleWorkspaceAccessToken() || driveToken;
    const shouldSyncChunk = Boolean(syncToDrive && activeToken);

    const formData = new FormData();
    formData.append('eventName', eventName || 'BTL Event');
    formData.append('eventCode', eventCode || '');
    formData.append('eventCategory', eventCategory || '');
    formData.append('venueName', venueName || '');
    formData.append('category', category || 'Event Photo');
    formData.append('mediaSubfolder', mediaSubfolder);
    formData.append('runAiAnalysis', String(runAiAnalysis));
    formData.append('syncToDrive', String(shouldSyncChunk));
    for (const f of processedChunk) {
      formData.append('files', f);
    }

    const uploaded = await withExponentialBackoff(
      async () =>
        await apiFetch<{
          files: UploadedMediaFileMeta[];
          analyzedCount?: number;
          failedCount?: number;
          driveSyncedCount?: number;
          driveEventFolderLink?: string | null;
          driveWarnings?: string[];
          analysisWarnings?: string[];
        }>('/api/media/upload', {
          method: 'POST',
          body: formData,
        }),
      {
        maxRetries: 3,
        initialDelayMs: 800,
        onRetry: (attempt, delayMs) => {
          onProgress?.(
            `Network delay. Retrying upload in ${Math.round(delayMs / 1000)}s (attempt ${attempt}/3)...`
          );
        },
      }
    );

    allFiles.push(...(uploaded.files || []));
    analyzedCount += Number(uploaded.analyzedCount || 0);
    failedCount += Number(uploaded.failedCount || 0);
    driveSyncedCount += Number(uploaded.driveSyncedCount || 0);
    if (uploaded.driveEventFolderLink) {
      driveEventFolderLink = uploaded.driveEventFolderLink;
    }
    if (Array.isArray(uploaded.driveWarnings)) {
      driveWarnings.push(...uploaded.driveWarnings);
    }
    if (Array.isArray(uploaded.analysisWarnings)) {
      analysisWarnings.push(...uploaded.analysisWarnings);
    }
  }

  return {
    files: allFiles,
    analyzedCount,
    failedCount,
    driveSyncedCount,
    driveEventFolderLink,
    driveWarnings,
    analysisWarnings,
    hadDriveToken: Boolean(driveToken || getGoogleWorkspaceAccessToken()),
  };
}
