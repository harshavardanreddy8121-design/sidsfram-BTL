import React, { useEffect, useState } from 'react';
import { Camera, Cloud, ExternalLink, Sparkles, Upload } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { compressImageFile } from '../lib/exportUtils';
import { getGoogleWorkspaceAccessToken } from '../lib/firebase';
import {
  analyzeMediaItemFs,
  analyzePendingMediaBatchFs,
  isUserFullTimerOrLeader,
  listEventsFs,
  listMediaFs,
  saveUploadedMediaFs,
  withExponentialBackoff,
} from '../lib/firestoreStore';
import { DriveMediaImg } from './DriveMediaImg';
import { GoogleDriveSyncPanel } from './GoogleDriveSyncPanel';
import { BtlEvent, DbUser, MediaItem } from '../types';

const MEDIA_CATEGORIES = [
  'Stall Photo',
  'Group Photo',
  'Product Sampling',
  'Customer Interaction',
  'Promotional Activity',
  'Retail Shelf',
  'Competitor Product',
  'Event Photo',
  'Event Video',
];

const WEEKEND_DAYS = ['', 'Friday', 'Saturday', 'Sunday'] as const;

export const MediaGalleryView: React.FC<{ currentUser: DbUser }> = ({ currentUser }) => {
  const [media, setMedia] = useState<MediaItem[]>([]);
  const [events, setEvents] = useState<BtlEvent[]>([]);
  const [selectedEventId, setSelectedEventId] = useState('');
  const [uploadEventId, setUploadEventId] = useState('');
  const [mediaCategory, setMediaCategory] = useState('Stall Photo');
  const [eventDay, setEventDay] = useState('');
  const [runAiOnUpload, setRunAiOnUpload] = useState(true);
  const [syncToDriveOnUpload, setSyncToDriveOnUpload] = useState(true);
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [previews, setPreviews] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [uploadProgressText, setUploadProgressText] = useState<string | null>(null);
  const [analyzingId, setAnalyzingId] = useState<string | null>(null);
  const [batchAnalyzing, setBatchAnalyzing] = useState(false);
  const [batchProgressText, setBatchProgressText] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const isFullTimer = isUserFullTimerOrLeader(currentUser);

  const loadData = async () => {
    try {
      const [mList, eList] = await Promise.all([
        listMediaFs(),
        listEventsFs({ scope: 'all', userRole: currentUser.roleName }),
      ]);
      setMedia(mList);
      setEvents(eList);
      if (!uploadEventId && eList.length > 0) {
        setUploadEventId(eList[0].id);
      }
    } catch (err: any) {
      setError(err.message);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    setSelectedFiles(files);
    previews.forEach((p) => URL.revokeObjectURL(p));
    setPreviews(
      files
        .filter((f) => f.type.startsWith('image/') || /\.(jpe?g|png|webp|bmp|avif|heic|heif)$/i.test(f.name))
        .map((f) => URL.createObjectURL(f))
    );
  };

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uploadEventId || selectedFiles.length === 0) return;
    const ev = events.find((x) => x.id === uploadEventId);
    if (!ev) return;

    setUploading(true);
    setError(null);
    setStatusMsg(null);
    try {
      const BATCH_SIZE = 6;
      const allUploadedFiles: any[] = [];
      const canAutoDrive = isFullTimer && syncToDriveOnUpload && Boolean(getGoogleWorkspaceAccessToken());
      let driveSyncedTotal = 0;

      for (let i = 0; i < selectedFiles.length; i += BATCH_SIZE) {
        const chunk = selectedFiles.slice(i, i + BATCH_SIZE);
        setUploadProgressText(
          `Uploading ${Math.min(i + chunk.length, selectedFiles.length)} / ${selectedFiles.length}...`
        );
        const formData = new FormData();
        formData.append('eventName', ev.name);
        formData.append('eventCode', ev.eventCode || '');
        formData.append('eventCategory', ev.category);
        formData.append('venueName', ev.venueName);
        formData.append('category', mediaCategory);
        formData.append('runAiAnalysis', String(runAiOnUpload));
        formData.append('syncToDrive', String(canAutoDrive));

        for (const file of chunk) {
          const compressed = await compressImageFile(file);
          formData.append('files', compressed);
        }

        const uploaded = await withExponentialBackoff(
          async () => {
            return await apiFetch<{
              files: any[];
              analyzedCount?: number;
              failedCount?: number;
              driveSyncedCount?: number;
              driveWarnings?: string[];
              analysisWarnings?: string[];
            }>('/api/media/upload', { method: 'POST', body: formData });
          },
          {
            maxRetries: 3,
            initialDelayMs: 800,
            onRetry: (attempt, delayMs) => {
              setUploadProgressText(
                `Network delay. Retrying upload chunk in ${Math.round(delayMs / 1000)}s (attempt ${attempt}/3)...`
              );
            },
          }
        );
        allUploadedFiles.push(...(uploaded.files || []));
        driveSyncedTotal += Number(uploaded.driveSyncedCount || 0);
      }

      const enrichedFiles = allUploadedFiles.map((f: any) => ({
        ...f,
        eventDay: eventDay || null,
      }));
      const savedItems = await saveUploadedMediaFs(
        currentUser,
        ev,
        enrichedFiles,
        (saved, total, retryNotice) => {
          if (retryNotice) {
            setUploadProgressText(retryNotice);
          } else {
            setUploadProgressText(`Saving media to database: ${saved} / ${total}...`);
          }
        }
      );

      let extraErrors: string[] = [];
      const pendingAfterUpload = savedItems.filter((item) => item.mediaType === 'image' && !item.aiAnalysis?.summary);
      if (runAiOnUpload && pendingAfterUpload.length > 0) {
        setUploadProgressText(`Completing AI analysis (${pendingAfterUpload.length} photo(s))...`);
        const retryRes = await analyzePendingMediaBatchFs(pendingAfterUpload, (done, total) => {
          setUploadProgressText(`AI analyzing ${done} / ${total}...`);
        });
        extraErrors = retryRes.errors;
      }

      const totalImages = savedItems.filter((item) => item.mediaType === 'image').length;
      const analyzedTotal = savedItems.filter((item) => item.mediaType === 'image' && item.aiAnalysis?.summary).length +
        (runAiOnUpload ? pendingAfterUpload.length - extraErrors.length : 0);

      setSelectedFiles([]);
      previews.forEach((p) => URL.revokeObjectURL(p));
      setPreviews([]);
      await loadData();

      const driveNote = driveSyncedTotal > 0 ? ` Saved ${driveSyncedTotal} file(s) to Google Drive.` : '';
      if (extraErrors.length > 0) {
        setError(`Uploaded ${savedItems.length} file(s),${driveNote} but ${extraErrors.length} photo(s) could not be analyzed by AI: ${extraErrors[0]}`);
      } else if (runAiOnUpload && totalImages > 0) {
        setStatusMsg(`Uploaded ${savedItems.length} file(s). AI analyzed ${Math.min(analyzedTotal, totalImages)} / ${totalImages} photo(s).${driveNote}`);
      } else {
        setStatusMsg(`Uploaded ${savedItems.length} file(s).${driveNote}`);
      }
    } catch (err: any) {
      setError(err.message || 'Upload failed.');
    } finally {
      setUploading(false);
      setUploadProgressText(null);
    }
  };

  const handleAnalyzeExisting = async (id: string) => {
    const target = media.find((m) => m.id === id);
    if (!target) return;
    setAnalyzingId(id);
    setError(null);
    setStatusMsg(null);
    try {
      await analyzeMediaItemFs(target);
      await loadData();
      setStatusMsg(`AI visual inspection completed for ${target.fileName}.`);
    } catch (err: any) {
      setError(err.message || 'AI image inspection failed.');
    } finally {
      setAnalyzingId(null);
    }
  };

  const handleAnalyzeAllPending = async () => {
    const pending = filteredMedia.filter((m) => m.mediaType === 'image' && (!m.aiAnalysis || !m.aiAnalysis.summary));
    if (pending.length === 0) return;
    setBatchAnalyzing(true);
    setError(null);
    setStatusMsg(null);
    try {
      const res = await analyzePendingMediaBatchFs(pending, (done, total) => {
        setBatchProgressText(`Analyzing ${done} / ${total}...`);
      });
      await loadData();
      if (res.failedCount > 0) {
        setError(
          `Analyzed ${res.analyzedCount} photo(s), ${res.failedCount} failed: ${res.errors[0] || 'Check server Gemini API key or photo availability.'}`
        );
      } else {
        setStatusMsg(`AI visual analysis completed for all ${res.analyzedCount} pending photo(s).`);
      }
    } catch (err: any) {
      setError(err.message || 'Batch AI photo analysis failed.');
    } finally {
      setBatchAnalyzing(false);
      setBatchProgressText(null);
    }
  };

  const filteredMedia = selectedEventId ? media.filter((m) => m.eventId === selectedEventId) : media;
  const pendingCount = filteredMedia.filter((m) => m.mediaType === 'image' && (!m.aiAnalysis || !m.aiAnalysis.summary)).length;

  return (
    <div className="space-y-6">
      <GoogleDriveSyncPanel currentUser={currentUser} media={media} onSynced={loadData} />

      {/* Upload Form */}
      <form onSubmit={handleUpload} className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-display font-bold text-[#0C1C12] dark:text-[#ECFDF4]">Upload Event Photographs &amp; Videos</h2>
        </div>

        {error && (
          <div className="p-3 bg-[#FEF2F2] dark:bg-[#2A1215] border border-[#FECACA] dark:border-[#7F1D1D] rounded-xl text-xs text-[#991B1B] dark:text-[#FCA5A5]">
            {error}
          </div>
        )}
        {statusMsg && (
          <div className="p-3 bg-[#ECFDF5] dark:bg-[#0E291D] border border-[#BBF7D0] dark:border-[#1B4332] rounded-xl text-xs text-[#0D6E47] dark:text-[#34D399]">
            {statusMsg}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-4 gap-4 text-xs">
          <div>
            <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Select Event *</label>
            <select
              required
              value={uploadEventId}
              onChange={(e) => setUploadEventId(e.target.value)}
              className="w-full px-3 py-2.5 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
            >
              <option value="">Choose an event...</option>
              {events.map((ev) => (
                <option key={ev.id} value={ev.id}>
                  {ev.fmNumber || ev.smNumber ? `FM ${ev.fmNumber || ev.smNumber} · ` : ''}{ev.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Media Category</label>
            <select
              value={mediaCategory}
              onChange={(e) => setMediaCategory(e.target.value)}
              className="w-full px-3 py-2.5 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
            >
              {MEDIA_CATEGORIES.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Event Day (Fri–Sun)</label>
            <select
              value={eventDay}
              onChange={(e) => setEventDay(e.target.value)}
              className="w-full px-3 py-2.5 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
            >
              <option value="">General / All Days</option>
              {WEEKEND_DAYS.filter(Boolean).map((d) => (
                <option key={d} value={d}>{d}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Select Files (Multiple)</label>
            <input
              type="file"
              multiple
              accept="image/*,video/*"
              capture="environment"
              onChange={handleFileChange}
              className="w-full text-xs text-[#425B4B] dark:text-[#A6C0B0] file:mr-3 file:py-2 file:px-3 file:rounded-xl file:border file:border-[#D7E2D8] dark:file:border-[#223A2C] file:bg-[#FAFDFB] dark:file:bg-[#122219] file:text-[#0C1C12] dark:file:text-[#ECFDF4] file:text-xs file:font-medium"
            />
          </div>
        </div>

        {previews.length > 0 && (
          <div className="flex flex-wrap gap-3">
            {previews.map((src, i) => (
              <img key={i} src={src} alt="Upload preview" className="w-24 h-24 object-cover rounded-xl border border-[#D7E2D8] dark:border-[#1F3528]" />
            ))}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-4">
            <label className="flex items-center gap-2 text-xs text-[#425B4B] dark:text-[#A6C0B0] cursor-pointer">
              <input
                type="checkbox"
                checked={runAiOnUpload}
                onChange={(e) => setRunAiOnUpload(e.target.checked)}
                className="accent-[#0D6E47] dark:accent-[#10B981]"
              />
              Automatically run AI branding &amp; display quality analysis on all uploaded photos
            </label>
            {isFullTimer && (
              <label className="flex items-center gap-2 text-xs text-[#425B4B] dark:text-[#A6C0B0] cursor-pointer">
                <input
                  type="checkbox"
                  checked={syncToDriveOnUpload}
                  onChange={(e) => setSyncToDriveOnUpload(e.target.checked)}
                  className="accent-[#0D6E47] dark:accent-[#10B981]"
                />
                Save directly to my Google Drive ({currentUser.email})
              </label>
            )}
          </div>
          <button
            type="submit"
            disabled={uploading || !uploadEventId || selectedFiles.length === 0}
            className="flex items-center gap-2 px-4 py-2.5 bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:hover:bg-[#059669] text-white dark:text-[#04120B] rounded-xl text-xs font-semibold disabled:opacity-50 cursor-pointer transition-colors"
          >
            <Upload className="w-4 h-4" />
            {uploading ? (uploadProgressText || 'Compressing & Uploading...') : `Upload ${selectedFiles.length || ''} File(s)`}
          </button>
        </div>
      </form>

      {/* Gallery Filter & Batch AI Action */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs font-medium text-[#425B4B] dark:text-[#A6C0B0]">
          Showing {filteredMedia.length} media item(s)
          {pendingCount > 0 && (
            <span className="ml-2 text-[#B45309] dark:text-[#FBBF24]">
              · {pendingCount} pending AI analysis
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {pendingCount > 0 && (
            <button
              type="button"
              onClick={handleAnalyzeAllPending}
              disabled={batchAnalyzing}
              className="flex items-center gap-1.5 px-3.5 py-2 bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:hover:bg-[#059669] text-white dark:text-[#04120B] rounded-xl text-xs font-semibold disabled:opacity-50 cursor-pointer transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {batchAnalyzing ? (batchProgressText || 'Analyzing All...') : `Analyze All Pending (${pendingCount})`}
            </button>
          )}
          <select
            value={selectedEventId}
            onChange={(e) => setSelectedEventId(e.target.value)}
            className="px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl text-xs bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
          >
            <option value="">All Events</option>
            {events.map((ev) => (
              <option key={ev.id} value={ev.id}>
                {ev.eventCode} — {ev.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Gallery Grid */}
      {filteredMedia.length === 0 ? (
        <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-10 text-center space-y-2">
          <Camera className="w-8 h-8 text-[#617869] dark:text-[#7C9887] mx-auto" />
          <p className="text-sm font-medium text-[#0C1C12] dark:text-[#ECFDF4]">No media uploaded yet</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filteredMedia.map((item) => (
            <div key={item.id} className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl overflow-hidden flex flex-col">
              <div className="h-52 bg-[#F3F7F4] dark:bg-[#122219] relative">
                {item.mediaType === 'video' ? (
                  <video src={item.fileUrl} controls className="w-full h-full object-cover" />
                ) : (
                  <DriveMediaImg
                    fileUrl={item.fileUrl}
                    alt={item.fileName}
                    driveFileId={item.driveFileId}
                    driveWebViewLink={item.driveWebViewLink}
                    className="w-full h-full object-cover"
                  />
                )}
              </div>
              <div className="p-4 text-xs space-y-2 flex-1 flex flex-col justify-between">
                <div className="space-y-1">
                  <div className="flex justify-between items-center text-[#425B4B] dark:text-[#A6C0B0]">
                    <span className="font-mono text-[#0D6E47] dark:text-[#34D399] font-medium">{item.eventCode}</span>
                    <span>{item.eventDay ? `${item.eventDay} · ` : ''}{item.category}</span>
                  </div>
                  <div className="font-medium text-[#0C1C12] dark:text-[#ECFDF4] truncate">{item.eventName}</div>
                  <div className="flex items-center justify-between gap-2 text-[11px] text-[#617869] dark:text-[#7C9887]">
                    <span>By {item.uploadedByName} · {new Date(item.uploadedAt).toLocaleDateString()}</span>
                    {item.driveFileId && item.driveWebViewLink ? (
                      <a
                        href={item.driveWebViewLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[#0D6E47] dark:text-[#34D399] font-medium hover:underline shrink-0"
                        title={item.driveOwnerEmail ? `Saved in ${item.driveOwnerEmail}'s Google Drive` : 'Saved in Google Drive'}
                      >
                        <Cloud className="w-3 h-3" />
                        Drive
                        <ExternalLink className="w-2.5 h-2.5" />
                      </a>
                    ) : (
                      <span className="text-[10px] text-[#B45309] dark:text-[#FBBF24] shrink-0">Local only</span>
                    )}
                  </div>
                </div>

                {item.aiAnalysis?.summary ? (
                  <div className="mt-2 p-3 bg-[#FAFDFB] dark:bg-[#122219] border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl space-y-2 text-[11px] text-[#0C1C12] dark:text-[#ECFDF4]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#0D6E47] dark:text-[#34D399]">AI Compliance Audit</span>
                      {item.aiAnalysis.attireCompliance && (
                        <span className="px-2 py-0.5 rounded bg-[#E8F5ED] dark:bg-[#163826] text-[#0D6E47] dark:text-[#34D399] font-medium text-[10px]">
                          {item.aiAnalysis.attireCompliance}
                        </span>
                      )}
                    </div>
                    <div className="text-[#425B4B] dark:text-[#A6C0B0] leading-relaxed">{item.aiAnalysis.summary}</div>

                    {Array.isArray(item.aiAnalysis.arrangementMistakes) && item.aiAnalysis.arrangementMistakes.length > 0 ? (
                      <div className="p-2 rounded-lg bg-[#FEF2F2] dark:bg-[#2A1215] border border-[#FECACA] dark:border-[#7F1D1D] text-[#991B1B] dark:text-[#FCA5A5] space-y-1">
                        <div className="font-semibold">Arrangement &amp; Setup Mistakes Flagged</div>
                        <ul className="list-disc pl-4 space-y-0.5">
                          {item.aiAnalysis.arrangementMistakes.map((m, idx) => (
                            <li key={idx}>{m}</li>
                          ))}
                        </ul>
                      </div>
                    ) : (
                      item.aiAnalysis.arrangementMistakes && (
                        <div className="p-2 rounded-lg bg-[#ECFDF5] dark:bg-[#0E291D] border border-[#BBF7D0] dark:border-[#1B4332] text-[#0D6E47] dark:text-[#34D399] font-medium">
                          Stall arrangement verified cleanly — no setup mistakes detected.
                        </div>
                      )
                    )}

                    {(item.aiAnalysis.tshirtCheck || item.aiAnalysis.idCardCheck || item.aiAnalysis.footwearCheck) && (
                      <div className="p-2 rounded-lg bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] space-y-1">
                        <div className="font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">Staff Attire &amp; Grooming Check</div>
                        {item.aiAnalysis.tshirtCheck && (
                          <div><span className="font-medium text-[#425B4B] dark:text-[#A6C0B0]">Yellow T-Shirt:</span> {item.aiAnalysis.tshirtCheck}</div>
                        )}
                        {item.aiAnalysis.idCardCheck && (
                          <div><span className="font-medium text-[#425B4B] dark:text-[#A6C0B0]">ID Card:</span> {item.aiAnalysis.idCardCheck}</div>
                        )}
                        {item.aiAnalysis.footwearCheck && (
                          <div><span className="font-medium text-[#425B4B] dark:text-[#A6C0B0]">Shoes / Footwear:</span> {item.aiAnalysis.footwearCheck}</div>
                        )}
                        {item.aiAnalysis.interactionQuality && (
                          <div><span className="font-medium text-[#425B4B] dark:text-[#A6C0B0]">Interaction:</span> {item.aiAnalysis.interactionQuality}</div>
                        )}
                      </div>
                    )}

                    <div className="space-y-0.5 pt-0.5 text-[#425B4B] dark:text-[#A6C0B0]">
                      <div><span className="font-medium text-[#0C1C12] dark:text-[#ECFDF4]">Branding:</span> {item.aiAnalysis.brandingVisibility}</div>
                      <div><span className="font-medium text-[#0C1C12] dark:text-[#ECFDF4]">Placement:</span> {item.aiAnalysis.productPlacement}</div>
                      <div><span className="font-medium text-[#0C1C12] dark:text-[#ECFDF4]">Display:</span> {item.aiAnalysis.displayQuality}</div>
                      <div><span className="font-medium text-[#0C1C12] dark:text-[#ECFDF4]">Competitor:</span> {item.aiAnalysis.competitorVisibility}</div>
                    </div>
                  </div>
                ) : (
                  item.mediaType === 'image' && (
                    <button
                      onClick={() => handleAnalyzeExisting(item.id)}
                      disabled={analyzingId === item.id || batchAnalyzing}
                      className="mt-2 w-full flex items-center justify-center gap-1.5 px-3 py-2 border border-[#0D6E47] dark:border-[#34D399] text-[#0D6E47] dark:text-[#34D399] rounded-xl font-medium hover:bg-[#F0F7F2] dark:hover:bg-[#15261D] cursor-pointer disabled:opacity-50 transition-colors"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      {analyzingId === item.id ? 'Analyzing Photo...' : 'Run AI Visual Analysis'}
                    </button>
                  )
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
