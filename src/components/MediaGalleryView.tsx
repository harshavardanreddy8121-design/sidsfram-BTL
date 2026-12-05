import React, { useEffect, useState } from 'react';
import { Camera, Sparkles, Upload } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { compressImageFile } from '../lib/exportUtils';
import { analyzeMediaItemFs, listEventsFs, listMediaFs, saveUploadedMediaFs } from '../lib/firestoreStore';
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
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [previews, setPreviews] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [analyzingId, setAnalyzingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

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
    setPreviews(files.filter((f) => f.type.startsWith('image/')).map((f) => URL.createObjectURL(f)));
  };

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uploadEventId || selectedFiles.length === 0) return;
    const ev = events.find((x) => x.id === uploadEventId);
    if (!ev) return;

    setUploading(true);
    setError(null);
    try {
      const formData = new FormData();
      formData.append('eventName', ev.name);
      formData.append('eventCategory', ev.category);
      formData.append('venueName', ev.venueName);
      formData.append('category', mediaCategory);
      formData.append('runAiAnalysis', String(runAiOnUpload));

      for (const file of selectedFiles) {
        const compressed = await compressImageFile(file);
        formData.append('files', compressed);
      }

      const uploaded = await apiFetch<{ files: any[] }>('/api/media/upload', { method: 'POST', body: formData });
      const enrichedFiles = (uploaded.files || []).map((f: any) => ({
        ...f,
        eventDay: eventDay || null,
      }));
      await saveUploadedMediaFs(currentUser, ev, enrichedFiles);
      setSelectedFiles([]);
      previews.forEach((p) => URL.revokeObjectURL(p));
      setPreviews([]);
      await loadData();
    } catch (err: any) {
      setError(err.message || 'Upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const handleAnalyzeExisting = async (id: string) => {
    const target = media.find((m) => m.id === id);
    if (!target) return;
    setAnalyzingId(id);
    setError(null);
    try {
      await analyzeMediaItemFs(target);
      await loadData();
    } catch (err: any) {
      setError(err.message || 'AI image inspection failed.');
    } finally {
      setAnalyzingId(null);
    }
  };

  const filteredMedia = selectedEventId ? media.filter((m) => m.eventId === selectedEventId) : media;

  return (
    <div className="space-y-6">
      {/* Upload Form */}
      <form onSubmit={handleUpload} className="bg-white border border-[#E2EAE3] rounded-xl p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[#111C14]">Upload Event Photographs &amp; Videos</h2>
        </div>

        {error && <div className="p-3 bg-[#FEF2F2] border border-[#FECACA] rounded-lg text-xs text-[#991B1B]">{error}</div>}

        <div className="grid grid-cols-1 md:grid-cols-4 gap-4 text-xs">
          <div>
            <label className="block font-medium text-[#111C14] mb-1">Select Event *</label>
            <select
              required
              value={uploadEventId}
              onChange={(e) => setUploadEventId(e.target.value)}
              className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white"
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
            <label className="block font-medium text-[#111C14] mb-1">Media Category</label>
            <select
              value={mediaCategory}
              onChange={(e) => setMediaCategory(e.target.value)}
              className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white"
            >
              {MEDIA_CATEGORIES.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-medium text-[#111C14] mb-1">Event Day (Fri–Sun)</label>
            <select
              value={eventDay}
              onChange={(e) => setEventDay(e.target.value)}
              className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white"
            >
              <option value="">General / All Days</option>
              {WEEKEND_DAYS.filter(Boolean).map((d) => (
                <option key={d} value={d}>{d}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-medium text-[#111C14] mb-1">Select Files (Multiple)</label>
            <input
              type="file"
              multiple
              accept="image/*,video/*"
              capture="environment"
              onChange={handleFileChange}
              className="w-full text-xs file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border file:border-[#E2EAE3] file:bg-[#F8FAF8] file:text-xs file:font-medium"
            />
          </div>
        </div>

        {previews.length > 0 && (
          <div className="flex flex-wrap gap-3">
            {previews.map((src, i) => (
              <img key={i} src={src} alt="Upload preview" className="w-24 h-24 object-cover rounded-lg border border-[#E2EAE3]" />
            ))}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <label className="flex items-center gap-2 text-xs text-[#526658] cursor-pointer">
            <input
              type="checkbox"
              checked={runAiOnUpload}
              onChange={(e) => setRunAiOnUpload(e.target.checked)}
              className="accent-[#166534]"
            />
            Automatically run AI branding &amp; display quality analysis on uploaded photos
          </label>
          <button
            type="submit"
            disabled={uploading || !uploadEventId || selectedFiles.length === 0}
            className="flex items-center gap-2 px-4 py-2 bg-[#166534] text-white rounded-lg text-xs font-medium hover:bg-[#14532D] disabled:opacity-50 cursor-pointer"
          >
            <Upload className="w-4 h-4" />
            {uploading ? 'Compressing & Uploading...' : `Upload ${selectedFiles.length || ''} File(s)`}
          </button>
        </div>
      </form>

      {/* Gallery Filter */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs font-medium text-[#526658]">
          Showing {filteredMedia.length} media item(s)
        </div>
        <select
          value={selectedEventId}
          onChange={(e) => setSelectedEventId(e.target.value)}
          className="px-3 py-2 border border-[#E2EAE3] rounded-lg text-xs bg-white"
        >
          <option value="">All Events</option>
          {events.map((ev) => (
            <option key={ev.id} value={ev.id}>
              {ev.eventCode} — {ev.name}
            </option>
          ))}
        </select>
      </div>

      {/* Gallery Grid */}
      {filteredMedia.length === 0 ? (
        <div className="bg-white border border-[#E2EAE3] rounded-xl p-10 text-center space-y-2">
          <Camera className="w-8 h-8 text-[#6B7F71] mx-auto" />
          <p className="text-sm font-medium text-[#111C14]">No media uploaded yet</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filteredMedia.map((item) => (
            <div key={item.id} className="bg-white border border-[#E2EAE3] rounded-xl overflow-hidden flex flex-col">
              <div className="h-52 bg-[#F3F7F4] relative">
                {item.mediaType === 'video' ? (
                  <video src={item.fileUrl} controls className="w-full h-full object-cover" />
                ) : (
                  <img
                    src={item.fileUrl}
                    alt={item.fileName}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                )}
              </div>
              <div className="p-4 text-xs space-y-2 flex-1 flex flex-col justify-between">
                <div className="space-y-1">
                  <div className="flex justify-between items-center text-[#526658]">
                    <span className="font-mono text-[#166534] font-medium">{item.eventCode}</span>
                    <span>{item.eventDay ? `${item.eventDay} · ` : ''}{item.category}</span>
                  </div>
                  <div className="font-medium text-[#111C14] truncate">{item.eventName}</div>
                  <div className="text-[11px] text-[#6B7F71]">
                    By {item.uploadedByName} · {new Date(item.uploadedAt).toLocaleDateString()}
                  </div>
                </div>

                {item.aiAnalysis ? (
                  <div className="mt-2 p-3 bg-[#F8FAF8] border border-[#E2EAE3] rounded-lg space-y-1 text-[11px]">
                    <div className="font-semibold text-[#166534]">AI Visual Inspection</div>
                    <div><span className="font-medium">Branding:</span> {item.aiAnalysis.brandingVisibility}</div>
                    <div><span className="font-medium">Placement:</span> {item.aiAnalysis.productPlacement}</div>
                    <div><span className="font-medium">Display:</span> {item.aiAnalysis.displayQuality}</div>
                    <div><span className="font-medium">Competitor:</span> {item.aiAnalysis.competitorVisibility}</div>
                  </div>
                ) : (
                  item.mediaType === 'image' && (
                    <button
                      onClick={() => handleAnalyzeExisting(item.id)}
                      disabled={analyzingId === item.id}
                      className="mt-2 w-full flex items-center justify-center gap-1.5 px-3 py-2 border border-[#166534] text-[#166534] rounded-lg font-medium hover:bg-[#F0F7F2] cursor-pointer disabled:opacity-50"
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
