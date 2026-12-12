import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Cloud,
  DatabaseBackup,
  ExternalLink,
  FolderSync,
  HardDrive,
  RefreshCw,
  Share2,
  ShieldCheck,
  ToggleLeft,
  ToggleRight,
} from 'lucide-react';
import {
  getGoogleWorkspaceAccessToken,
  reconnectGoogleWorkspace,
  subscribeGoogleWorkspaceToken,
} from '../lib/firebase';
import {
  backupAllBtlDataToGoogleDriveFs,
  fetchLocalUploadFilesFs,
  isUserFullTimerOrLeader,
  listMediaFs,
  LocalUploadFileInfo,
  shareGoogleDriveBtlFolderFs,
  syncPhotosToGoogleDriveFs,
} from '../lib/firestoreStore';
import { DbUser, MediaItem } from '../types';

type ConfirmActionState =
  | { type: 'sync_photos'; totalPhotos: number; eventPhotos: number; unlinkedCount: number }
  | { type: 'backup_data'; emails: string[]; shareRootFolder: boolean }
  | { type: 'share_folder'; emails: string[]; fileId?: string; folderLabel: string }
  | null;

export const GoogleDriveSyncPanel: React.FC<{
  currentUser: DbUser;
  media?: MediaItem[];
  onSynced?: () => void | Promise<void>;
}> = ({ currentUser, media: externalMedia, onSynced }) => {
  const [internalMedia, setInternalMedia] = useState<MediaItem[]>([]);
  const [localFiles, setLocalFiles] = useState<LocalUploadFileInfo[]>([]);
  const [localTotalBytes, setLocalTotalBytes] = useState(0);
  const [hasToken, setHasToken] = useState(() => Boolean(getGoogleWorkspaceAccessToken()));
  const [scanning, setScanning] = useState(false);

  const [syncingPhotos, setSyncingPhotos] = useState(false);
  const [syncProgress, setSyncProgress] = useState<string | null>(null);
  const [backingUp, setBackingUp] = useState(false);
  const [sharing, setSharing] = useState(false);

  // Auto-sync category toggles state
  const [autoSyncCategories, setAutoSyncCategories] = useState<Record<string, boolean>>(() => {
    try {
      const saved = localStorage.getItem('sids_farm_drive_autosync_cats');
      if (saved) return JSON.parse(saved);
    } catch {}
    return {
      'Community Activations': true,
      'Retail Promos': true,
      'Gym & Fitness': true,
      'General Event Photos': true,
    };
  });

  const [shareEmailsInput, setShareEmailsInput] = useState('');
  const [shareEntireRoot, setShareEntireRoot] = useState(true);
  const [confirmAction, setConfirmAction] = useState<ConfirmActionState>(null);

  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastLinks, setLastLinks] = useState<{
    ownerEmail?: string;
    rootFolderId?: string;
    rootFolderLink?: string;
    photosFolderLink?: string;
    backupsFolderId?: string;
    backupsFolderLink?: string;
    xlsxLink?: string;
    xlsxName?: string;
    jsonLink?: string;
    jsonName?: string;
  } | null>(null);

  const mediaList = externalMedia ?? internalMedia;
  const canUseDrive = isUserFullTimerOrLeader(currentUser);

  const refreshInventory = async () => {
    setHasToken(Boolean(getGoogleWorkspaceAccessToken()));
    setScanning(true);
    try {
      const [localRes, loadedMedia] = await Promise.all([
        fetchLocalUploadFilesFs().catch(() => ({ files: [], totalBytes: 0 })),
        externalMedia === undefined ? listMediaFs().catch(() => [] as MediaItem[]) : Promise.resolve(null),
      ]);
      setLocalFiles(localRes.files || []);
      setLocalTotalBytes(Number(localRes.totalBytes || 0));
      if (loadedMedia !== null) {
        setInternalMedia(loadedMedia);
      }
    } finally {
      setScanning(false);
    }
  };

  useEffect(() => {
    refreshInventory();
  }, [externalMedia]);

  useEffect(() => {
    return subscribeGoogleWorkspaceToken(() => {
      setHasToken(Boolean(getGoogleWorkspaceAccessToken()));
    });
  }, []);

  const toggleCategoryAutoSync = (categoryName: string) => {
    setAutoSyncCategories((prev) => {
      const next = { ...prev, [categoryName]: !prev[categoryName] };
      try {
        localStorage.setItem('sids_farm_drive_autosync_cats', JSON.stringify(next));
      } catch {}
      return next;
    });
  };

  const inventory = useMemo(() => {
    const syncedDocs = mediaList.filter((m) => Boolean(m.driveFileId));
    const pendingEventDocs = mediaList.filter(
      (m) => !m.driveFileId && Boolean(m.fileUrl) && !String(m.fileUrl).startsWith('/src/assets/')
    );
    const knownUrls = new Set(mediaList.map((m) => String(m.fileUrl || '').trim()));
    const unlinkedLocal = localFiles.filter((f) => f.fileUrl && !knownUrls.has(String(f.fileUrl).trim()));
    const totalPendingTransfer = pendingEventDocs.length + unlinkedLocal.length;

    return {
      syncedDocsCount: syncedDocs.length,
      pendingEventCount: pendingEventDocs.length,
      unlinkedLocal,
      totalPendingTransfer,
    };
  }, [mediaList, localFiles]);

  if (!canUseDrive) {
    return null;
  }

  const parseEmails = (raw: string): string[] => {
    return Array.from(
      new Set(
        raw
          .split(/[,;\n]+/)
          .map((s) => s.trim().toLowerCase())
          .filter((s) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s))
      )
    );
  };

  const ensureDriveConnected = async (): Promise<boolean> => {
    if (getGoogleWorkspaceAccessToken()) {
      setHasToken(true);
      return true;
    }
    setErrorMsg(null);
    const token = await reconnectGoogleWorkspace();
    const ok = Boolean(token);
    setHasToken(ok);
    if (!ok) {
      setErrorMsg('Google Drive authorization was not completed. Click Connect Google Drive and grant Drive permission.');
    }
    return ok;
  };

  const handleConnectDrive = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const ok = await ensureDriveConnected();
      if (ok) {
        setStatusMsg(`Google Drive linked successfully for ${currentUser.email}. Ready for secure photo & data synchronization.`);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to link Google Drive.');
    }
  };

  const executePhotoTransfer = async () => {
    setConfirmAction(null);
    setErrorMsg(null);
    setStatusMsg(null);
    setSyncingPhotos(true);
    setSyncProgress('Connecting to Google Drive...');
    try {
      const ok = await ensureDriveConnected();
      if (!ok) return;

      const res = await syncPhotosToGoogleDriveFs(
        currentUser,
        mediaList,
        inventory.unlinkedLocal,
        (done, total) => setSyncProgress(`Syncing ${done} / ${total} photo(s) to Google Drive...`)
      );

      setLastLinks((prev) => ({
        ...prev,
        ownerEmail: res.ownerEmail,
        rootFolderLink: res.rootFolderLink || prev?.rootFolderLink,
        photosFolderLink: res.photosFolderLink || prev?.photosFolderLink,
      }));

      await refreshInventory();
      await onSynced?.();

      if (res.failedCount > 0 && res.syncedCount === 0) {
        setErrorMsg(`Could not sync photos: ${res.errors[0] || 'Check Google Drive authorization.'}`);
      } else if (res.failedCount > 0) {
        setStatusMsg(
          `Synced ${res.syncedCount} photo(s) into ${res.ownerEmail}'s Google Drive (${res.failedCount} skipped).`
        );
      } else {
        setStatusMsg(
          `All ${res.syncedCount} file(s) securely organized by event inside ${res.ownerEmail}'s Google Drive ("Sids Farm BTL Intelligence / Events").`
        );
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Photo synchronization to Google Drive failed.');
    } finally {
      setSyncingPhotos(false);
      setSyncProgress(null);
    }
  };

  const executeDataBackup = async (emails: string[], shareRootFolder: boolean) => {
    setConfirmAction(null);
    setErrorMsg(null);
    setStatusMsg(null);
    setBackingUp(true);
    try {
      const ok = await ensureDriveConnected();
      if (!ok) return;

      const res = await backupAllBtlDataToGoogleDriveFs(currentUser, {
        shareEmails: emails,
        shareRootFolder,
      });

      setLastLinks((prev) => ({
        ...prev,
        ownerEmail: res.ownerEmail,
        rootFolderId: res.rootFolderId,
        rootFolderLink: res.rootFolderLink,
        backupsFolderId: res.backupsFolderId,
        backupsFolderLink: res.backupsFolderLink,
        xlsxLink: res.xlsxFile?.webViewLink,
        xlsxName: res.xlsxFile?.name,
        jsonLink: res.jsonFile?.webViewLink,
        jsonName: res.jsonFile?.name,
      }));

      const sharedOk = (res.shareResults || []).filter((s) => s.shared).map((s) => s.email);
      let summary = `Saved complete BTL backup (${res.recordCounts.events} events, ${res.recordCounts.sales} sales, ${res.recordCounts.media} media logs) as Excel & JSON into ${res.ownerEmail}'s Google Drive.`;
      if (sharedOk.length > 0) {
        summary += ` Shared access granted to: ${sharedOk.join(', ')}.`;
      }
      setStatusMsg(summary);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to back up database to Google Drive.');
    } finally {
      setBackingUp(false);
    }
  };

  const executeShareFolder = async (emails: string[], fileId?: string) => {
    setConfirmAction(null);
    setErrorMsg(null);
    setStatusMsg(null);
    setSharing(true);
    try {
      const ok = await ensureDriveConnected();
      if (!ok) return;

      const res = await shareGoogleDriveBtlFolderFs(currentUser, emails, fileId, 'reader');
      setLastLinks((prev) => ({
        ...prev,
        rootFolderLink: !fileId ? res.folderLink : prev?.rootFolderLink,
      }));
      const okEmails = res.shareResults.filter((s) => s.shared).map((s) => s.email);
      if (okEmails.length > 0) {
        setStatusMsg(`Google Drive folder shared (viewer access) with: ${okEmails.join(', ')}.`);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to share Google Drive folder.');
    } finally {
      setSharing(false);
    }
  };

  const parsedRecipients = parseEmails(shareEmailsInput);

  return (
    <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-5 space-y-5">
      {/* Header & Account Link Status */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#D7E2D8] dark:border-[#1F3528] pb-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#E8F5ED] dark:bg-[#163826] border border-[#BBF7D0] dark:border-[#1F4A33] text-[#0D6E47] dark:text-[#34D399] flex items-center justify-center shrink-0">
            <Cloud className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-sm sm:text-base font-display font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
                Google Drive Sync &amp; Account Integration
              </h3>
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                  hasToken
                    ? 'bg-[#ECFDF5] dark:bg-[#0E291D] text-[#0D6E47] dark:text-[#34D399] border border-[#BBF7D0] dark:border-[#1F4332]'
                    : 'bg-[#FEF3C7] dark:bg-[#241A08] text-[#B45309] dark:text-[#FBBF24] border border-[#FDE68A] dark:border-[#92400E]'
                }`}
              >
                <ShieldCheck className="w-3 h-3" />
                {hasToken ? 'Linked & Active' : 'Not Linked'}
              </span>
            </div>
            <p className="text-xs text-[#425B4B] dark:text-[#A6C0B0] mt-0.5">
              Link your Google Workspace account (<strong className="text-[#0C1C12] dark:text-[#ECFDF4]">{currentUser.email}</strong>) to sync event photos and safeguard data backups.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={refreshInventory}
            disabled={scanning}
            className="flex items-center gap-1.5 px-3 py-1.5 border border-[#D7E2D8] dark:border-[#223A2C] bg-[#FAFDFB] dark:bg-[#122219] text-[#425B4B] dark:text-[#A6C0B0] rounded-xl text-xs font-medium hover:text-[#0C1C12] cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${scanning ? 'animate-spin' : ''}`} />
            Refresh Status
          </button>
          <button
            type="button"
            onClick={handleConnectDrive}
            className={`flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer transition-colors shadow-xs ${
              hasToken
                ? 'bg-[#E8F5ED] dark:bg-[#163826] border border-[#BBF7D0] dark:border-[#1F4A33] text-[#0D6E47] dark:text-[#34D399]'
                : 'bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:hover:bg-[#059669] text-white dark:text-[#04120B]'
            }`}
          >
            {hasToken ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Cloud className="w-3.5 h-3.5" />}
            {hasToken ? 'Reconnect Google Drive' : 'Link Google Drive Account'}
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="p-3 bg-[#FEF2F2] dark:bg-[#2A1215] border border-[#FECACA] dark:border-[#7F1D1D] rounded-xl text-xs text-[#991B1B] dark:text-[#FCA5A5]">
          {errorMsg}
        </div>
      )}
      {statusMsg && (
        <div className="p-3 bg-[#ECFDF5] dark:bg-[#0E291D] border border-[#BBF7D0] dark:border-[#1B4332] rounded-xl text-xs text-[#0D6E47] dark:text-[#34D399] space-y-2">
          <div>{statusMsg}</div>
          {lastLinks && (
            <div className="flex flex-wrap gap-2 pt-1">
              {lastLinks.rootFolderLink && (
                <a
                  href={lastLinks.rootFolderLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-[#122219] border border-[#BBF7D0] dark:border-[#1F4A33] font-medium hover:underline"
                >
                  <ExternalLink className="w-3 h-3" />
                  Sids Farm Drive Folder
                </a>
              )}
              {lastLinks.photosFolderLink && (
                <a
                  href={lastLinks.photosFolderLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-[#122219] border border-[#BBF7D0] dark:border-[#1F4A33] font-medium hover:underline"
                >
                  <ExternalLink className="w-3 h-3" />
                  Event Photos Folder
                </a>
              )}
              {lastLinks.xlsxLink && (
                <a
                  href={lastLinks.xlsxLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-[#122219] border border-[#BBF7D0] dark:border-[#1F4A33] font-medium hover:underline"
                >
                  <ExternalLink className="w-3 h-3" />
                  Excel Backup
                </a>
              )}
            </div>
          )}
        </div>
      )}

      {/* Automatic Event Folder Media Syncing Toggles */}
      <div className="p-4 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219] space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h4 className="font-display font-bold text-sm text-[#0C1C12] dark:text-[#ECFDF4]">
              Automatic Event Folder Media Syncing
            </h4>
            <p className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">
              Toggle which event categories automatically sync uploaded photos and audits into your Google Drive folders.
            </p>
          </div>
          <span className="text-[11px] font-mono text-[#0D6E47] dark:text-[#34D399]">
            {Object.values(autoSyncCategories).filter(Boolean).length} / {Object.keys(autoSyncCategories).length} Active
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
          {Object.entries(autoSyncCategories).map(([catName, enabled]) => (
            <div
              key={catName}
              onClick={() => toggleCategoryAutoSync(catName)}
              className={`flex items-center justify-between p-3 rounded-xl border cursor-pointer transition-all ${
                enabled
                  ? 'bg-white dark:bg-[#0F1C15] border-[#BBF7D0] dark:border-[#1F4A33] text-[#0C1C12] dark:text-[#ECFDF4]'
                  : 'bg-[#F3F7F4] dark:bg-[#15261D] border-[#D7E2D8] dark:border-[#223A2C] text-[#617869] dark:text-[#7C9887]'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <FolderSync className={`w-4 h-4 ${enabled ? 'text-[#0D6E47] dark:text-[#34D399]' : 'opacity-40'}`} />
                <span className="text-xs font-medium">{catName}</span>
              </div>
              <button type="button" className="cursor-pointer">
                {enabled ? (
                  <ToggleRight className="w-5 h-5 text-[#0D6E47] dark:text-[#34D399]" />
                ) : (
                  <ToggleLeft className="w-5 h-5 text-[#617869] dark:text-[#7C9887]" />
                )}
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Two-Column Action Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
        {/* Card 1: Photo Transfer */}
        <div className="p-4 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219] flex flex-col justify-between gap-3">
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                <FolderSync className="w-4 h-4 text-[#0D6E47] dark:text-[#34D399]" />
                Sync Event Photos to Drive
              </div>
              <span className="font-mono text-[11px] text-[#617869] dark:text-[#7C9887]">
                {localFiles.length} local file(s) · {(localTotalBytes / (1024 * 1024)).toFixed(1)} MB
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="p-2.5 rounded-lg bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528]">
                <div className="text-base font-bold font-mono tabular-nums text-[#0D6E47] dark:text-[#34D399]">
                  {inventory.syncedDocsCount}
                </div>
                <div className="text-[10px] text-[#425B4B] dark:text-[#A6C0B0]">Synced in Drive</div>
              </div>
              <div className="p-2.5 rounded-lg bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528]">
                <div className="text-base font-bold font-mono tabular-nums text-[#B45309] dark:text-[#FBBF24]">
                  {inventory.pendingEventCount}
                </div>
                <div className="text-[10px] text-[#425B4B] dark:text-[#A6C0B0]">Pending Photos</div>
              </div>
              <div className="p-2.5 rounded-lg bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528]">
                <div className="text-base font-bold font-mono tabular-nums text-[#0C1C12] dark:text-[#ECFDF4]">
                  {inventory.unlinkedLocal.length}
                </div>
                <div className="text-[10px] text-[#425B4B] dark:text-[#A6C0B0]">Legacy Files</div>
              </div>
            </div>

            <p className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0] leading-relaxed">
              Automatically organizes each event&apos;s photos and bills inside <strong>Sids Farm BTL Intelligence / Events / &lt;Event Name&gt;</strong>.
            </p>
          </div>

          <button
            type="button"
            disabled={syncingPhotos || inventory.totalPendingTransfer === 0}
            onClick={() =>
              setConfirmAction({
                type: 'sync_photos',
                totalPhotos: inventory.totalPendingTransfer,
                eventPhotos: inventory.pendingEventCount,
                unlinkedCount: inventory.unlinkedLocal.length,
              })
            }
            className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:hover:bg-[#059669] text-white dark:text-[#04120B] rounded-xl font-semibold disabled:opacity-50 cursor-pointer transition-colors"
          >
            <HardDrive className="w-3.5 h-3.5" />
            {syncingPhotos
              ? syncProgress || 'Syncing Photos...'
              : inventory.totalPendingTransfer === 0
              ? 'All Photos Synchronized to Drive'
              : `Sync ${inventory.totalPendingTransfer} Photo(s) Now`}
          </button>
        </div>

        {/* Card 2: Full Data Backup & Storage Sharing */}
        <div className="p-4 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219] flex flex-col justify-between gap-3">
          <div className="space-y-2.5">
            <div className="flex items-center gap-2 font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
              <DatabaseBackup className="w-4 h-4 text-[#0D6E47] dark:text-[#34D399]" />
              Full Database Backup &amp; Sharing
            </div>
            <p className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0] leading-relaxed">
              Saves a complete Excel workbook + JSON snapshot of all live BTL event records to Google Drive.
            </p>
            <div>
              <label className="block text-[11px] font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">
                Share Storage Folder With Email(s) (comma-separated)
              </label>
              <input
                type="text"
                value={shareEmailsInput}
                onChange={(e) => setShareEmailsInput(e.target.value)}
                placeholder="storage.team@sidsfarm.com, manager@gmail.com"
                className="w-full px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#0F1C15] text-[#0C1C12] dark:text-[#ECFDF4] placeholder:text-[#617869] text-xs focus:outline-none focus:border-[#0D6E47]"
              />
            </div>
            <label className="flex items-center gap-2 text-[11px] text-[#425B4B] dark:text-[#A6C0B0] cursor-pointer">
              <input
                type="checkbox"
                checked={shareEntireRoot}
                onChange={(e) => setShareEntireRoot(e.target.checked)}
                className="accent-[#0D6E47]"
              />
              Share entire <strong>Sids Farm BTL Intelligence</strong> folder
            </label>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={backingUp}
              onClick={() =>
                setConfirmAction({
                  type: 'backup_data',
                  emails: parsedRecipients,
                  shareRootFolder: shareEntireRoot,
                })
              }
              className="flex-1 min-w-[180px] flex items-center justify-center gap-1.5 px-3.5 py-2.5 bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:hover:bg-[#059669] text-white dark:text-[#04120B] rounded-xl font-semibold disabled:opacity-50 cursor-pointer"
            >
              <DatabaseBackup className="w-3.5 h-3.5" />
              {backingUp ? 'Backing Up...' : 'Back Up Database to Drive'}
            </button>

            <button
              type="button"
              disabled={sharing || parsedRecipients.length === 0}
              onClick={() =>
                setConfirmAction({
                  type: 'share_folder',
                  emails: parsedRecipients,
                  fileId: shareEntireRoot ? lastLinks?.rootFolderId : lastLinks?.backupsFolderId,
                  folderLabel: shareEntireRoot ? 'Sids Farm BTL Intelligence' : 'Data Backups',
                })
              }
              className="flex items-center justify-center gap-1.5 px-3.5 py-2.5 border border-[#0D6E47] dark:border-[#34D399] text-[#0D6E47] dark:text-[#34D399] rounded-xl font-semibold hover:bg-[#F0F7F2] dark:hover:bg-[#15261D] disabled:opacity-45 cursor-pointer"
            >
              <Share2 className="w-3.5 h-3.5" />
              {sharing ? 'Sharing...' : 'Share Folder'}
            </button>
          </div>
        </div>
      </div>

      {/* Explicit React Confirmation Modal */}
      {confirmAction && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl max-w-md w-full p-6 space-y-4 text-xs shadow-xl">
            <h4 className="text-base font-display font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
              {confirmAction.type === 'sync_photos'
                ? 'Confirm Photo Sync to Google Drive'
                : confirmAction.type === 'backup_data'
                ? 'Confirm Database Backup to Google Drive'
                : 'Confirm Sharing Google Drive Folder'}
            </h4>

            {confirmAction.type === 'sync_photos' && (
              <p className="text-[#425B4B] dark:text-[#A6C0B0] leading-relaxed">
                Sync <strong>{confirmAction.totalPhotos}</strong> pending file(s) into <strong>{currentUser.email}</strong>&apos;s Google Drive organized by event name under <strong>Sids Farm BTL Intelligence / Events</strong>?
              </p>
            )}

            {confirmAction.type === 'backup_data' && (
              <div className="text-[#425B4B] dark:text-[#A6C0B0] leading-relaxed space-y-2">
                <p>
                  Export all live events, attendance, sales, customer feedback, coupons, recharges, travel, and media records into <strong>{currentUser.email}</strong>&apos;s Google Drive (Excel + JSON snapshot)?
                </p>
                {confirmAction.emails.length > 0 && (
                  <p className="p-2.5 rounded-lg bg-[#FAFDFB] dark:bg-[#122219] border border-[#D7E2D8] dark:border-[#1F3528]">
                    Viewer access will also be shared with: <strong>{confirmAction.emails.join(', ')}</strong>
                  </p>
                )}
              </div>
            )}

            {confirmAction.type === 'share_folder' && (
              <p className="text-[#425B4B] dark:text-[#A6C0B0] leading-relaxed">
                Grant Viewer access on <strong>{confirmAction.folderLabel}</strong> in Google Drive to: <strong>{confirmAction.emails.join(', ')}</strong>?
              </p>
            )}

            {!hasToken && (
              <div className="p-2.5 rounded-lg bg-[#FEF3C7] dark:bg-[#241A08] border border-[#FDE68A] dark:border-[#92400E] text-[#92400E] dark:text-[#FDE68A]">
                Google Drive authorization popup will open first for <strong>{currentUser.email}</strong>.
              </div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="px-4 py-2 border border-[#D7E2D8] dark:border-[#223A2C] bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] rounded-xl cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  if (confirmAction.type === 'sync_photos') executePhotoTransfer();
                  else if (confirmAction.type === 'backup_data')
                    executeDataBackup(confirmAction.emails, confirmAction.shareRootFolder);
                  else executeShareFolder(confirmAction.emails, confirmAction.fileId);
                }}
                className="px-4 py-2 bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:hover:bg-[#059669] text-white dark:text-[#04120B] rounded-xl font-semibold cursor-pointer"
              >
                {confirmAction.type === 'sync_photos'
                  ? 'Confirm & Sync'
                  : confirmAction.type === 'backup_data'
                  ? 'Confirm & Back Up'
                  : 'Confirm & Share'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
