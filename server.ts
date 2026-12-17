import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import multer from 'multer';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { AuthRequest, requireAuth } from './src/middleware/auth.ts';
import {
  AI_MODEL_NAME,
  analyzeEventPhoto,
  analyzeEventPhotosBatch,
  answerLeadershipChat,
  classifyCustomerFeedback,
  formatAiError,
  generateCrossEventInsights,
  generateEventIntelligenceReport,
  generateFounderWeeklyBrief,
  scanDairyMarketSocialPulse,
  scanHyderabadUpcomingEvents,
} from './src/services/ai.ts';
import {
  buildEventFolderLabel,
  buildEventPrefixedFileName,
  buildEventWorkbookBuffer,
  buildFullBackupWorkbookBuffer,
  downloadDriveFileBuffer,
  DriveServiceError,
  ensureBtlDriveHierarchy,
  ensureEventDriveSubfolders,
  findOrCreateDriveFolder,
  getDriveUserEmail,
  isBillOrReceiptCategory,
  isValidDriveId,
  isValidEmailAddress,
  moveDriveFileToFolder,
  sanitizeFileOrFolderName,
  shareDriveItemWithEmails,
  uploadBufferToDrive,
  upsertBufferToDrive,
} from './src/services/drive.ts';
import { sendLeadershipEmail } from './src/services/email.ts';
import { generateEventReportPdfBuffer } from './src/services/pdf.ts';

const PORT = 3000;
const app = express();

app.use(express.json({ limit: '16mb' }));
app.use(express.urlencoded({ extended: true }));

const uploadsDir = path.resolve(process.cwd(), 'uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, uploadsDir),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase().replace(/[^a-z0-9.]/g, '') || '.bin';
    cb(null, `${crypto.randomUUID()}${ext}`);
  },
});

function normalizeUploadedMime(mimetype: string, originalname: string): string {
  const clean = String(mimetype || '').split(';')[0].trim().toLowerCase();
  if (clean === 'image/jpg' || clean === 'image/pjpeg') return 'image/jpeg';
  if (clean && clean !== 'application/octet-stream') return clean;
  const ext = path.extname(originalname || '').toLowerCase();
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.png') return 'image/png';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.gif') return 'image/gif';
  if (ext === '.heic') return 'image/heic';
  if (ext === '.heif') return 'image/heif';
  if (ext === '.pdf') return 'application/pdf';
  if (ext === '.mp4') return 'video/mp4';
  if (ext === '.webm') return 'video/webm';
  if (ext === '.mov') return 'video/quicktime';
  return clean;
}

const upload = multer({
  storage,
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const normalized = normalizeUploadedMime(file.mimetype, file.originalname);
    const allowed = [
      'image/jpeg',
      'image/png',
      'image/webp',
      'image/gif',
      'image/heic',
      'image/heif',
      'image/avif',
      'image/bmp',
      'application/pdf',
      'video/mp4',
      'video/webm',
      'video/quicktime',
    ];
    if (allowed.includes(normalized)) {
      cb(null, true);
    } else {
      cb(new Error(`Unsupported media file type: ${file.mimetype || file.originalname}`));
    }
  },
});

function resolveSafeMediaPath(fileUrl: string): string | null {
  if (typeof fileUrl !== 'string') return null;
  if (fileUrl.startsWith('/uploads/')) {
    const fname = fileUrl.replace('/uploads/', '');
    if (!/^[a-zA-Z0-9._-]+$/.test(fname)) return null;
    const candidate = path.resolve(uploadsDir, fname);
    if (candidate.startsWith(uploadsDir + path.sep) && fs.existsSync(candidate)) {
      return candidate;
    }
  } else if (fileUrl.startsWith('/src/assets/images/')) {
    const assetsDir = path.resolve(process.cwd(), 'src', 'assets', 'images');
    const fname = path.basename(fileUrl);
    if (!/^[a-zA-Z0-9._-]+$/.test(fname)) return null;
    const candidate = path.resolve(assetsDir, fname);
    if (candidate.startsWith(assetsDir + path.sep) && fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

// Safe static upload serving with path confinement
app.get('/uploads/:filename', (req, res) => {
  const filename = req.params.filename;
  if (!/^[a-zA-Z0-9._-]+$/.test(filename)) {
    return res.status(400).json({ error: 'Invalid filename' });
  }
  const resolved = path.resolve(uploadsDir, filename);
  if (!resolved.startsWith(uploadsDir + path.sep)) {
    return res.status(403).json({ error: 'Forbidden path' });
  }
  if (!fs.existsSync(resolved)) {
    return res.status(404).json({ error: 'Media file not found on local storage. Please check Google Drive sync.' });
  }
  res.setHeader('X-Content-Type-Options', 'nosniff');
  return res.sendFile(resolved);
});

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', service: 'Sids Farm BTL Marketing Intelligence Platform' });
});

app.get('/api/public/app-config', (req, res) => {
  const toStandaloneUrl = (raw: string): string => {
    const trimmed = String(raw || '').trim().replace(/\/+$/, '');
    if (!trimmed) return '';
    return trimmed.replace('://ais-dev-', '://ais-pre-');
  };

  const explicitShared = toStandaloneUrl(process.env.SHARED_APP_URL || '');
  const envAppUrl = toStandaloneUrl(process.env.APP_URL || '');
  const forwardedHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  const forwardedProto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
  const hostOrigin = forwardedHost
    ? toStandaloneUrl(`${forwardedHost.startsWith('localhost') || forwardedHost.startsWith('127.') ? 'http' : forwardedProto}://${forwardedHost}`)
    : '';

  const sharedAppUrl =
    explicitShared ||
    (envAppUrl && !envAppUrl.includes('aistudio.google.com') ? envAppUrl : '') ||
    (hostOrigin && !hostOrigin.includes('aistudio.google.com') ? hostOrigin : '');

  res.json({ sharedAppUrl });
});

// Server-side reverse geocode helper for BTL Recce GPS / manual pin capture & attendance geo-tagging
app.get('/api/maps/reverse-geocode', requireAuth, async (req: AuthRequest, res) => {
  try {
    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      return res.status(400).json({ error: 'Valid latitude (-90..90) and longitude (-180..180) are required.' });
    }

    const apiKey = String(process.env.VITE_GOOGLE_MAPS_API_KEY || process.env.GOOGLE_MAPS_API_KEY || '').trim();
    if (apiKey && !apiKey.startsWith('MY_')) {
      try {
        const url = new URL('https://maps.googleapis.com/maps/api/geocode/json');
        url.searchParams.set('latlng', `${lat},${lng}`);
        url.searchParams.set('language', 'en');
        url.searchParams.set('region', 'in');
        url.searchParams.set('key', apiKey);

        const resp = await fetch(url.toString(), { signal: AbortSignal.timeout(4000) });
        if (resp.ok) {
          const data = (await resp.json()) as any;
          if (data?.status === 'OK' && Array.isArray(data?.results) && data.results.length > 0) {
            const primary = data.results[0];
            const comps: any[] = Array.isArray(primary.address_components) ? primary.address_components : [];
            const pickComp = (...types: string[]) => {
              for (const t of types) {
                const match = comps.find((c) => Array.isArray(c.types) && c.types.includes(t));
                if (match?.long_name) return String(match.long_name).trim();
              }
              return '';
            };

            const area =
              pickComp('sublocality_level_1', 'sublocality_level_2', 'sublocality', 'neighborhood', 'route') || '';
            const city = pickComp('locality', 'administrative_area_level_2', 'administrative_area_level_1') || '';
            const pinCode = pickComp('postal_code') || '';
            const formattedAddress = String(primary.formatted_address || '').trim();

            if (formattedAddress) {
              return res.json({
                available: true,
                formattedAddress,
                area,
                city,
                pinCode,
                placeId: primary.place_id ? String(primary.place_id).trim() : null,
              });
            }
          }
        }
      } catch {
        // Fall through to free OSM Nominatim / BigDataCloud reverse geocoders
      }
    }

    // Fallback 1: OpenStreetMap Nominatim (detailed street, road, landmark & area address)
    try {
      const osmUrl = new URL('https://nominatim.openstreetmap.org/reverse');
      osmUrl.searchParams.set('format', 'jsonv2');
      osmUrl.searchParams.set('lat', String(lat));
      osmUrl.searchParams.set('lon', String(lng));
      osmUrl.searchParams.set('addressdetails', '1');
      osmUrl.searchParams.set('zoom', '18');
      osmUrl.searchParams.set('accept-language', 'en');

      const osmResp = await fetch(osmUrl.toString(), {
        headers: { 'User-Agent': 'SidsFarmBTLIntelligence/1.0 (field-attendance)' },
        signal: AbortSignal.timeout(4500),
      });
      if (osmResp.ok) {
        const osm = (await osmResp.json()) as any;
        const addr = osm?.address || {};
        const premise = String(
          osm?.name || addr.amenity || addr.building || addr.shop || addr.office || ''
        ).trim();
        const streetLine = [addr.house_number, addr.road || addr.pedestrian || addr.residential]
          .filter((x) => typeof x === 'string' && x.trim().length > 0)
          .join(' ')
          .trim();
        const area = String(
          addr.neighbourhood ||
            addr.suburb ||
            addr.city_district ||
            addr.quarter ||
            addr.village ||
            addr.town ||
            ''
        ).trim();
        const city = String(addr.city || addr.town || addr.state_district || addr.county || addr.state || '').trim();
        const state = String(addr.state || '').trim();
        const pinCode = String(addr.postcode || '').trim();

        const dedupedParts: string[] = [];
        for (const p of [premise, streetLine, area, city, state, pinCode]) {
          const clean = String(p || '').trim();
          if (clean && !dedupedParts.some((e) => e.toLowerCase() === clean.toLowerCase())) {
            dedupedParts.push(clean);
          }
        }

        const formattedAddress =
          dedupedParts.length >= 2
            ? dedupedParts.join(', ')
            : String(osm?.display_name || '').trim();

        if (formattedAddress) {
          return res.json({
            available: true,
            formattedAddress,
            area: area || streetLine,
            city,
            pinCode,
            placeId: osm?.place_id ? `osm:${osm.place_id}` : null,
          });
        }
      }
    } catch {
      // Fall through to BigDataCloud
    }

    // Fallback 2: BigDataCloud reverse geocoder
    try {
      const bdcUrl = `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${encodeURIComponent(
        lat
      )}&longitude=${encodeURIComponent(lng)}&localityLanguage=en`;
      const bdcResp = await fetch(bdcUrl, { signal: AbortSignal.timeout(3500) });
      if (bdcResp.ok) {
        const bdc = (await bdcResp.json()) as any;
        const area = String(bdc?.locality || '').trim();
        const city = String(bdc?.city || bdc?.principalSubdivision || '').trim();
        const state = String(bdc?.principalSubdivision || '').trim();
        const pinCode = String(bdc?.postcode || '').trim();
        const parts = Array.from(
          new Set([area, city, state, pinCode].filter((x) => x.length > 0))
        );
        const formattedAddress = parts.join(', ');
        if (formattedAddress) {
          return res.json({
            available: true,
            formattedAddress,
            area,
            city,
            pinCode,
            placeId: null,
          });
        }
      }
    } catch {
      // Ignore and return available: false
    }

    return res.json({ available: false, formattedAddress: '', area: '', city: '', pinCode: '', placeId: null });
  } catch {
    return res.json({ available: false, formattedAddress: '', area: '', city: '', pinCode: '', placeId: null });
  }
});

// Media upload + batched Gemini visual audit + optional automatic Google Drive transfer
app.post('/api/media/upload', requireAuth, upload.array('files', 30), async (req: AuthRequest, res) => {
  try {
    const { eventName, eventCode, eventCategory, venueName, category, runAiAnalysis, syncToDrive, mediaSubfolder } = req.body;
    const files = req.files as Express.Multer.File[];
    if (!files || files.length === 0) {
      return res.status(400).json({ error: 'No media files uploaded.' });
    }

    const shouldAnalyze = runAiAnalysis === 'true' || runAiAnalysis === true;
    const shouldSyncDrive = syncToDrive !== 'false' && syncToDrive !== false && Boolean(req.googleAccessToken);
    const analysisWarnings: string[] = [];
    const driveWarnings: string[] = [];

    const imageInputs = shouldAnalyze
      ? files
          .map((f, idx) => {
            const normalizedMime = normalizeUploadedMime(f.mimetype, f.originalname);
            if (normalizedMime.startsWith('video/') || normalizedMime === 'application/pdf') return null;
            return {
              key: String(idx),
              imageBase64: fs.readFileSync(f.path).toString('base64'),
              mimeType: normalizedMime,
              fileName: f.originalname,
              mediaCategory: String(category || 'Event Photo'),
              eventName: String(eventName || 'BTL Activation'),
              eventCategory: String(eventCategory || 'Community Activation'),
              venueName: String(venueName || 'Field Venue'),
            };
          })
          .filter((x): x is NonNullable<typeof x> => Boolean(x))
      : [];

    const { analysesByKey, errorsByKey } = shouldAnalyze
      ? await analyzeEventPhotosBatch(imageInputs)
      : { analysesByKey: new Map<string, any>(), errorsByKey: new Map<string, string>() };

    let drivePhotosFolderId: string | null = null;
    let driveBillsFolderId: string | null = null;
    let driveEventFolderLink: string | null = null;
    let driveOwnerEmail: string | null = null;

    if (shouldSyncDrive && req.googleAccessToken) {
      try {
        const [subfolders, email] = await Promise.all([
          ensureEventDriveSubfolders(
            req.googleAccessToken,
            typeof eventCode === 'string' ? eventCode : undefined,
            typeof eventName === 'string' ? eventName : undefined
          ),
          getDriveUserEmail(req.googleAccessToken, req.user?.email),
        ]);
        drivePhotosFolderId = subfolders.photosFolder.id;
        driveBillsFolderId = subfolders.billsFolder.id;
        driveEventFolderLink = subfolders.eventFolder.webViewLink || null;
        driveOwnerEmail = email || null;
      } catch (driveErr: any) {
        driveWarnings.push(driveErr?.message || 'Google Drive folder initialization skipped.');
      }
    }

    let analyzedCount = 0;
    let failedCount = 0;
    let driveSyncedCount = 0;

    const uploadedItems = [];
    for (let idx = 0; idx < files.length; idx++) {
      const f = files[idx];
      const normalizedMime = normalizeUploadedMime(f.mimetype, f.originalname);
      const isVideo = normalizedMime.startsWith('video/');
      const isDoc = normalizedMime === 'application/pdf';
      const key = String(idx);
      const aiAnalysis = !isVideo && !isDoc ? analysesByKey.get(key) || null : null;
      const errMsg = !isVideo && !isDoc ? errorsByKey.get(key) : undefined;
      if (aiAnalysis) analyzedCount += 1;
      if (errMsg) {
        failedCount += 1;
        analysisWarnings.push(`${f.originalname}: ${errMsg}`);
      }

      const itemCategory = String(category || (isVideo ? 'Event Video' : isDoc ? 'Payment Slip' : 'Event Photo'));
      const isBill =
        mediaSubfolder === 'bills' || isBillOrReceiptCategory(itemCategory, normalizedMime);
      const targetFolderId = isBill ? driveBillsFolderId : drivePhotosFolderId;

      let driveFileId: string | null = null;
      let driveWebViewLink: string | null = null;
      let driveFolderId: string | null = null;
      let driveSyncedAt: string | null = null;

      if (shouldSyncDrive && req.googleAccessToken && targetFolderId) {
        try {
          const buf = fs.readFileSync(f.path);
          const driveFileName = buildEventPrefixedFileName(
            typeof eventName === 'string' ? eventName : undefined,
            itemCategory,
            f.originalname || f.filename
          );
          const driveFile = await uploadBufferToDrive(req.googleAccessToken, {
            fileName: driveFileName,
            mimeType: normalizedMime || f.mimetype || 'image/jpeg',
            buffer: buf,
            folderId: targetFolderId,
            description: `Sids Farm BTL File · ${eventName || 'Event'} · ${itemCategory}`,
            appProperties: {
              eventCode: String(eventCode || '').slice(0, 64),
              eventName: String(eventName || '').slice(0, 64),
              category: itemCategory.slice(0, 64),
            },
          });
          driveFileId = driveFile.id;
          driveWebViewLink = driveFile.webViewLink;
          driveFolderId = driveFile.folderId;
          driveSyncedAt = new Date().toISOString();
          driveSyncedCount += 1;
        } catch (driveErr: any) {
          driveWarnings.push(`${f.originalname}: ${driveErr?.message || 'Drive upload failed'}`);
        }
      }

      uploadedItems.push({
        mediaType: isVideo ? 'video' : isDoc ? 'document' : 'image',
        category: itemCategory,
        fileName: f.originalname,
        mimeType: normalizedMime || f.mimetype || 'image/jpeg',
        fileUrl: `/uploads/${f.filename}`,
        fileSize: f.size,
        driveFileId,
        driveWebViewLink,
        driveFolderId,
        driveOwnerEmail: driveFileId ? driveOwnerEmail : null,
        driveSyncedAt,
        aiAnalysis,
      });
    }

    res.status(201).json({
      files: uploadedItems,
      analyzedCount,
      failedCount,
      driveSyncedCount,
      driveEventFolderLink,
      driveWarnings,
      analysisWarnings,
    });
  } catch (err: any) {
    const formatted = formatAiError(err);
    res.status(formatted.status).json({ error: formatted.message || 'Media upload failed.' });
  }
});

// Analyze existing image via Gemini Vision (local storage OR Google Drive fallback)
app.post('/api/media/analyze', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { fileUrl, driveFileId, imageBase64, mimeType, eventName, category, venueName, mediaCategory } = req.body;
    const filePath = resolveSafeMediaPath(String(fileUrl || ''));
    let resolvedBase64 = '';
    let resolvedMime = String(mimeType || 'image/jpeg');

    if (filePath) {
      resolvedBase64 = fs.readFileSync(filePath).toString('base64');
    } else if (driveFileId && isValidDriveId(String(driveFileId)) && req.googleAccessToken) {
      const dl = await downloadDriveFileBuffer(req.googleAccessToken, String(driveFileId)).catch(() => null);
      if (dl?.buffer) {
        resolvedBase64 = dl.buffer.toString('base64');
        resolvedMime = dl.mimeType || resolvedMime;
      }
    } else if (typeof imageBase64 === 'string' && imageBase64.trim()) {
      const stripped = imageBase64.replace(/^data:[^;]+;base64,/, '').trim();
      if (stripped.length > 10 * 1024 * 1024) {
        return res.status(400).json({ error: 'Fallback image payload exceeds 10MB limit.' });
      }
      resolvedBase64 = stripped;
    }

    if (!resolvedBase64) {
      return res.status(404).json({ error: 'Image file not found on storage.' });
    }

    const analysis = await analyzeEventPhoto(resolvedBase64, resolvedMime, {
      eventName: String(eventName || 'Sids Farm BTL Event'),
      category: String(category || 'Community Activation'),
      venueName: String(venueName || 'Field Venue'),
      mediaCategory: String(mediaCategory || 'Event Photo'),
    });

    res.json({ aiAnalysis: analysis });
  } catch (err: any) {
    const formatted = formatAiError(err);
    res.status(formatted.status).json({ error: formatted.message || 'Image AI analysis failed.' });
  }
});

// Batch-analyze multiple existing images (up to 5 per Gemini call to conserve API quota)
app.post('/api/media/analyze-batch', requireAuth, async (req: AuthRequest, res) => {
  try {
    const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];
    if (rawItems.length === 0) {
      return res.status(400).json({ error: 'At least one media item is required.' });
    }

    const batchInputs: {
      key: string;
      imageBase64: string;
      mimeType: string;
      fileName?: string;
      mediaCategory?: string;
      eventName?: string;
      eventCategory?: string;
      venueName?: string;
    }[] = [];
    const missingById = new Map<string, string>();

    for (const item of rawItems) {
      const id = String(item?.id || '');
      if (!id) continue;
      const filePath = resolveSafeMediaPath(String(item?.fileUrl || ''));
      let resolvedBase64 = '';
      let resolvedMime = String(item?.mimeType || 'image/jpeg');
      if (filePath) {
        resolvedBase64 = fs.readFileSync(filePath).toString('base64');
      } else if (item?.driveFileId && isValidDriveId(String(item.driveFileId)) && req.googleAccessToken) {
        const dl = await downloadDriveFileBuffer(req.googleAccessToken, String(item.driveFileId)).catch(() => null);
        if (dl?.buffer) {
          resolvedBase64 = dl.buffer.toString('base64');
          resolvedMime = dl.mimeType || resolvedMime;
        }
      } else if (typeof item?.imageBase64 === 'string' && item.imageBase64.trim()) {
        const stripped = item.imageBase64.replace(/^data:[^;]+;base64,/, '').trim();
        if (stripped.length <= 10 * 1024 * 1024) {
          resolvedBase64 = stripped;
        }
      }
      if (!resolvedBase64) {
        missingById.set(id, 'Image file not found on storage.');
        continue;
      }
      batchInputs.push({
        key: id,
        imageBase64: resolvedBase64,
        mimeType: resolvedMime,
        fileName: String(item?.fileName || ''),
        mediaCategory: String(item?.mediaCategory || 'Event Photo'),
        eventName: String(item?.eventName || 'Sids Farm BTL Event'),
        eventCategory: String(item?.category || 'Community Activation'),
        venueName: String(item?.venueName || 'Field Venue'),
      });
    }

    const { analysesByKey, errorsByKey } = await analyzeEventPhotosBatch(batchInputs);
    const warnings: string[] = [];
    let analyzedCount = 0;
    let failedCount = 0;

    const results = rawItems.map((item: any) => {
      const id = String(item?.id || '');
      const aiAnalysis = analysesByKey.get(id) || null;
      const error = missingById.get(id) || errorsByKey.get(id) || null;
      if (aiAnalysis) analyzedCount += 1;
      if (error) {
        failedCount += 1;
        warnings.push(`${item?.fileName || id}: ${error}`);
      }
      return { id, aiAnalysis, error };
    });

    res.json({ results, analyzedCount, failedCount, warnings });
  } catch (err: any) {
    const formatted = formatAiError(err);
    res.status(formatted.status).json({ error: formatted.message || 'Batch image AI analysis failed.' });
  }
});

// Classify customer feedback with Gemini
app.post('/api/ai/classify-feedback', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { feedbackText, product } = req.body;
    if (!feedbackText) return res.status(400).json({ error: 'feedbackText is required' });
    const result = await classifyCustomerFeedback(String(feedbackText), String(product || 'Sids Farm Product'));
    res.json(result);
  } catch (err: any) {
    const formatted = formatAiError(err);
    res.status(formatted.status).json({ error: formatted.message || 'AI classification failed.' });
  }
});

// Generate single-event AI report + formatted email + optional auto-email dispatch
app.post('/api/ai/event-report', requireAuth, async (req: AuthRequest, res) => {
  try {
    const {
      event,
      teamMembers = [],
      attendance = [],
      products = [],
      feedback = [],
      sales = [],
      trials = [],
      leads = [],
      competitors = [],
      media = [],
      nextVersion = 1,
      emailSettings,
      autoEmail = false,
    } = req.body;

    if (!event || !event.id) {
      return res.status(400).json({ error: 'Valid event bundle is required.' });
    }

    // Step 5: Analyze ALL unanalyzed local images in batches of 5 per Gemini call
    const mediaUpdates: { id: string; aiAnalysis: Record<string, any> }[] = [];
    const mediaWarnings: string[] = [];
    const pendingImages = media.filter(
      (m: any) => m.mediaType === 'image' && (!m.aiAnalysis || !m.aiAnalysis.summary) && m.fileUrl
    );

    const batchInputs: {
      key: string;
      imageBase64: string;
      mimeType: string;
      fileName?: string;
      mediaCategory?: string;
      eventName?: string;
      eventCategory?: string;
      venueName?: string;
    }[] = [];

    for (const m of pendingImages) {
      const localFilePath = resolveSafeMediaPath(String(m.fileUrl));
      let imgBase64 = '';
      let resolvedMime = String(m.mimeType || 'image/jpeg');
      if (localFilePath) {
        imgBase64 = fs.readFileSync(localFilePath).toString('base64');
      } else if (m.driveFileId && isValidDriveId(String(m.driveFileId)) && req.googleAccessToken) {
        const dl = await downloadDriveFileBuffer(req.googleAccessToken, String(m.driveFileId)).catch(() => null);
        if (dl?.buffer) {
          imgBase64 = dl.buffer.toString('base64');
          resolvedMime = dl.mimeType || resolvedMime;
        }
      }
      if (!imgBase64) {
        mediaWarnings.push(`${m.fileName || m.id}: File missing from server storage.`);
        continue;
      }
      batchInputs.push({
        key: String(m.id || m.fileUrl),
        imageBase64: imgBase64,
        mimeType: resolvedMime,
        fileName: String(m.fileName || ''),
        mediaCategory: String(m.category || 'Event Photo'),
        eventName: String(event.name || ''),
        eventCategory: String(event.category || ''),
        venueName: String(event.venueName || ''),
      });
    }

    const { analysesByKey, errorsByKey } = await analyzeEventPhotosBatch(batchInputs);
    const analyzedById = new Map<string, Record<string, any>>();
    for (const m of pendingImages) {
      const k = String(m.id || m.fileUrl);
      const analysis = analysesByKey.get(k);
      if (analysis && m.id) {
        analyzedById.set(String(m.id), analysis);
        mediaUpdates.push({ id: m.id, aiAnalysis: analysis });
      }
      const err = errorsByKey.get(k);
      if (err) {
        mediaWarnings.push(`${m.fileName || k}: ${err}`);
      }
    }

    const enrichedMedia = media.map((m: any) => ({
      ...m,
      aiAnalysis: m.aiAnalysis?.summary ? m.aiAnalysis : m.id ? analyzedById.get(String(m.id)) || m.aiAnalysis || null : m.aiAnalysis || null,
    }));

    // Step 6: Structured Gemini Intelligence Report
    const aiResult = await generateEventIntelligenceReport({
      event,
      teamMembers,
      attendance,
      products,
      feedback,
      sales,
      trials,
      leads,
      competitors,
      media: enrichedMedia,
    });

    const missingFlags: string[] = Array.isArray(aiResult.missingDataFlags)
      ? aiResult.missingDataFlags.map((f: unknown) => String(f ?? '').trim()).filter(Boolean)
      : [];
    if (feedback.length === 0 && !missingFlags.some((f) => f.toLowerCase().includes('feedback'))) {
      missingFlags.push('No customer feedback entries recorded for this event.');
    }
    if (sales.length === 0 && !missingFlags.some((f) => f.toLowerCase().includes('sales'))) {
      missingFlags.push('No sales records entered for this event.');
    }
    if (enrichedMedia.length === 0 && !missingFlags.some((f) => f.toLowerCase().includes('photo') || f.toLowerCase().includes('media'))) {
      missingFlags.push('No event photographs uploaded.');
    }
    aiResult.missingDataFlags = missingFlags;

    const emailCfg = emailSettings || {
      recipients: [],
      ccRecipients: [],
      autoSendOnComplete: true,
      senderDisplayName: 'Sids Farm BTL Marketing Team',
      subjectTemplate: 'Sids Farm BTL Intelligence Report – [Event Name] – [Event Date]',
      includePdfAttachment: true,
      customGreeting: 'Dear Leadership Team,',
      customClosing: 'Regards,\nSids Farm BTL Marketing Team.',
    };

    const rawSubject = String(emailCfg.subjectTemplate || 'Sids Farm BTL Intelligence Report – [Event Name] – [Event Date]')
      .replace('[Event Name]', String(event.name || 'BTL Event'))
      .replace('[Event Date]', String(event.eventDate || ''))
      .trim();
    const emailSubject = rawSubject || `Sids Farm BTL Intelligence Report – ${String(event.name || event.eventCode || 'Event')}`;

    const totalRevenue = sales.reduce((s: number, r: any) => s + Number(r.totalRevenue || 0), 0);
    const totalUnits = sales.reduce((s: number, r: any) => s + Number(r.unitsSold || 0), 0);
    const posCount = feedback.filter((f: any) => f.sentiment === 'Positive').length;
    const negCount = feedback.filter((f: any) => f.sentiment === 'Negative').length;
    const neuCount = feedback.filter((f: any) => f.sentiment === 'Neutral').length;

    const emailBody = `${emailCfg.customGreeting || 'Dear Leadership Team,'}

Please find below the BTL event performance and consumer intelligence report.

1. Event Overview
- Event: ${event.name} (${event.eventCode})
- Category: ${event.category}
- Date & Venue: ${event.eventDate} | ${event.venueName}, ${event.location}
- Team Leader: ${event.teamLeaderName}

2. Consumer Engagement
- Actual Footfall: ${event.actualFootfall}
- Samples Distributed: ${event.samplesDistributed}
- Leads Generated: ${leads.length}

3. Product Sales Performance
- Total Revenue Recorded: INR ${totalRevenue.toLocaleString('en-IN')}
- Total Units Sold: ${totalUnits}
- ${aiResult.productIntelligence?.salesComparisonNote || 'See attached PDF for SKU-level breakdown.'}

4. Customer Feedback
- Total Responses: ${feedback.length} (${posCount} Positive, ${negCount} Negative, ${neuCount} Neutral)
- Positive Highlights: ${(aiResult.customerIntelligence?.positiveThemes || []).join(' | ') || 'None recorded'}

5. Major Consumer Issues
- ${(aiResult.customerIntelligence?.recurringComplaints || []).join('\n- ') || 'No recurring issues flagged.'}

6. Competitor Intelligence
- Mentioned Brands: ${(aiResult.competitorIntelligence?.mentionedBrands || []).join(', ') || 'None recorded'}
- Summary: ${aiResult.competitorIntelligence?.pricingAndPromoSummary || 'No competitor pricing data recorded.'}

7. Key Observations
- ${aiResult.summary}
${missingFlags.length > 0 ? `- Data Completeness Flags: ${missingFlags.join('; ')}` : ''}

8. Recommended Business Actions
- ${(aiResult.marketingIntelligence?.recommendedActions || []).join('\n- ') || 'Continue monitoring follow-ups.'}

Please find the detailed event report attached.

${emailCfg.customClosing || 'Regards,\nSids Farm BTL Marketing Team.'}`;

    let sendResult = null;
    if (autoEmail && Array.isArray(emailCfg.recipients) && emailCfg.recipients.length > 0) {
      const pdfBuffer = generateEventReportPdfBuffer({
        event,
        sales,
        feedback,
        competitors,
        trials,
        leadsCount: leads.length,
        reportData: aiResult,
        reportVersion: Number(nextVersion || 1),
      });

      sendResult = await sendLeadershipEmail({
        to: emailCfg.recipients || [],
        cc: emailCfg.ccRecipients || [],
        subject: emailSubject,
        bodyText: emailBody,
        pdfBuffer: emailCfg.includePdfAttachment !== false ? pdfBuffer : undefined,
        pdfFilename: `${event.eventCode}_Intelligence_Report_v${nextVersion}.pdf`,
        gmailAccessToken: req.gmailAccessToken,
        senderName: emailCfg.senderDisplayName,
        senderEmail: req.user?.email || null,
      });
    }

    res.json({
      modelVersion: AI_MODEL_NAME,
      aiResult,
      mediaUpdates,
      missingFlags,
      emailSubject,
      emailBody,
      sendResult,
    });
  } catch (err: any) {
    const formatted = formatAiError(err);
    console.warn('Event AI report warning:', formatted.message);
    res.status(formatted.status).json({ error: formatted.message || 'Failed to generate AI event report.' });
  }
});

// Cross-event AI intelligence synthesis
app.post('/api/ai/insights', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { events = [], feedback = [], sales = [], competitors = [], media = [] } = req.body;
    const insights = await generateCrossEventInsights({ events, feedback, sales, competitors, media });
    res.json({
      modelVersion: AI_MODEL_NAME,
      insights,
    });
  } catch (err: any) {
    const formatted = formatAiError(err);
    console.warn('Cross-event AI warning:', formatted.message);
    res.status(formatted.status).json({ error: formatted.message || 'Failed to synthesize cross-event AI insights.' });
  }
});

// Grounded AI Leadership Chat
app.post('/api/ai/chat', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { question, history = [], dbContext } = req.body || {};
    if (!question || !String(question).trim()) {
      return res.status(400).json({ error: 'Question is required' });
    }
    const result = await answerLeadershipChat(String(question), Array.isArray(history) ? history : [], {
      events: Array.isArray(dbContext?.events) ? dbContext.events : [],
      feedback: Array.isArray(dbContext?.feedback) ? dbContext.feedback : [],
      sales: Array.isArray(dbContext?.sales) ? dbContext.sales : [],
      competitors: Array.isArray(dbContext?.competitors) ? dbContext.competitors : [],
      trials: Array.isArray(dbContext?.trials) ? dbContext.trials : [],
      leadsCount: Number(dbContext?.leadsCount || 0),
      coupons: Array.isArray(dbContext?.coupons) ? dbContext.coupons : [],
      recharges: Array.isArray(dbContext?.recharges) ? dbContext.recharges : [],
      travelTrips: Array.isArray(dbContext?.travelTrips) ? dbContext.travelTrips : [],
    });
    res.json(result);
  } catch (err: any) {
    const formatted = formatAiError(err);
    console.warn('AI chat warning:', formatted.message);
    res.status(formatted.status).json({
      error: formatted.message || 'AI assistant failed to answer.',
    });
  }
});

// Leadership Command "Founder's Weekly Briefing"
app.post('/api/ai/founder-brief', requireAuth, async (req: AuthRequest, res) => {
  try {
    const payload = req.body?.payload;
    if (!payload || typeof payload !== 'object') {
      return res.status(400).json({ error: 'Filtered leadership analytics payload is required.' });
    }
    const brief = await generateFounderWeeklyBrief(payload);
    res.json(brief);
  } catch (err: any) {
    const formatted = formatAiError(err);
    console.warn('Founder brief AI warning:', formatted.message);
    res.status(formatted.status).json({
      error: formatted.message || 'Failed to generate Founder Weekly Briefing.',
    });
  }
});

// Competitive Dairy Social & Market Radar (strictly external web & social sources only — zero internal BTL data)
app.post('/api/ai/market-pulse', requireAuth, async (req: AuthRequest, res) => {
  try {
    const brands = Array.isArray(req.body?.brands)
      ? req.body.brands.map((b: unknown) => String(b || '').trim()).filter(Boolean).slice(0, 12)
      : undefined;
    const platforms = Array.isArray(req.body?.platforms)
      ? req.body.platforms.map((p: unknown) => String(p || '').trim()).filter(Boolean).slice(0, 8)
      : undefined;
    const focusTopic = typeof req.body?.focusTopic === 'string' ? req.body.focusTopic.trim().slice(0, 160) : undefined;
    const force = Boolean(req.body?.force);

    const result = await scanDairyMarketSocialPulse({ brands, platforms, focusTopic, force });
    res.json(result);
  } catch (err: any) {
    const formatted = formatAiError(err);
    console.warn('Market pulse AI warning:', formatted.message);
    res.status(formatted.status).json({
      error: formatted.message || 'Failed to scan external social and web market updates.',
    });
  }
});

// Hyderabad Upcoming Events Discovery Radar (shared across Leadership, Executives & Interns)
app.post('/api/ai/hyderabad-events', requireAuth, async (req: AuthRequest, res) => {
  try {
    const focusQuery =
      typeof req.body?.focusQuery === 'string' ? req.body.focusQuery.trim().slice(0, 160) : undefined;
    const categoryFocus =
      typeof req.body?.categoryFocus === 'string' ? req.body.categoryFocus.trim().slice(0, 80) : undefined;
    const areaFocus =
      typeof req.body?.areaFocus === 'string' ? req.body.areaFocus.trim().slice(0, 80) : undefined;
    const force = Boolean(req.body?.force);

    const result = await scanHyderabadUpcomingEvents({
      focusQuery,
      categoryFocus,
      areaFocus,
      force,
    });
    res.json(result);
  } catch (err: any) {
    const formatted = formatAiError(err);
    console.warn('Hyderabad events radar AI warning:', formatted.message);
    res.status(formatted.status).json({
      error: formatted.message || 'Failed to scan upcoming Hyderabad events.',
    });
  }
});

// Stream PDF buffer for any report payload
app.post('/api/reports/pdf', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { event, sales = [], feedback = [], competitors = [], trials = [], leadsCount = 0, reportData = {}, reportVersion = 1 } =
      req.body;
    if (!event) return res.status(400).json({ error: 'Event payload is required for PDF generation.' });

    const pdfBuffer = generateEventReportPdfBuffer({
      event,
      sales,
      feedback,
      competitors,
      trials,
      leadsCount: Number(leadsCount),
      reportData,
      reportVersion: Number(reportVersion),
    });

    const filename = `${event.eventCode || 'BTL'}_Intelligence_Report_v${reportVersion}.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(pdfBuffer);
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to generate PDF report.' });
  }
});

// Send Leadership Email via Gmail API / SMTP with generated PDF attachment
app.post('/api/reports/send-email', requireAuth, async (req: AuthRequest, res) => {
  try {
    const {
      to = [],
      cc = [],
      subject,
      bodyText,
      senderName,
      includePdfAttachment = true,
      event,
      sales = [],
      feedback = [],
      competitors = [],
      trials = [],
      leadsCount = 0,
      reportData = {},
      reportVersion = 1,
    } = req.body;

    if (!subject || !bodyText) {
      return res.status(400).json({ error: 'Email subject and body are required.' });
    }

    let pdfBuffer: Buffer | undefined;
    if (includePdfAttachment && event) {
      pdfBuffer = generateEventReportPdfBuffer({
        event,
        sales,
        feedback,
        competitors,
        trials,
        leadsCount: Number(leadsCount),
        reportData,
        reportVersion: Number(reportVersion),
      });
    }

    const sendResult = await sendLeadershipEmail({
      to,
      cc,
      subject,
      bodyText,
      pdfBuffer,
      pdfFilename: `${event?.eventCode || 'BTL'}_Intelligence_Report_v${reportVersion}.pdf`,
      gmailAccessToken: req.gmailAccessToken,
      senderName,
      senderEmail: req.user?.email || null,
    });

    res.json({ sendResult });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to dispatch email.' });
  }
});

// ---------------- GOOGLE DRIVE PHOTO TRANSFER & DATA BACKUP ----------------

// List files currently stored in local ./uploads directory for inventory & legacy recovery
app.get('/api/drive/local-files', requireAuth, async (_req: AuthRequest, res) => {
  try {
    if (!fs.existsSync(uploadsDir)) {
      return res.json({ files: [], totalBytes: 0 });
    }
    const entries = fs.readdirSync(uploadsDir, { withFileTypes: true });
    const files = entries
      .filter((e) => e.isFile() && /^[a-zA-Z0-9._-]+$/.test(e.name))
      .map((e) => {
        const resolved = path.resolve(uploadsDir, e.name);
        if (!resolved.startsWith(uploadsDir + path.sep)) return null;
        const stat = fs.statSync(resolved);
        return {
          fileName: e.name,
          fileUrl: `/uploads/${e.name}`,
          mimeType: normalizeUploadedMime('', e.name) || 'image/jpeg',
          sizeBytes: stat.size,
          modifiedAt: stat.mtime.toISOString(),
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x))
      .sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));

    const totalBytes = files.reduce((s, f) => s + f.sizeBytes, 0);
    res.json({ files, totalBytes });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Unable to inspect local uploads directory.' });
  }
});

// Stream/proxy a Drive-stored media file cleanly for authenticated gallery viewing when local file is absent
app.get('/api/drive/media/:fileId', requireAuth, async (req: AuthRequest, res) => {
  try {
    if (!req.googleAccessToken) {
      return res.status(401).json({
        error: 'Google Drive session required to load archived Drive media. Click Reconnect Google Drive.',
        code: 'DRIVE_AUTH_REQUIRED',
      });
    }
    const fileId = String(req.params.fileId || '').trim();
    if (!isValidDriveId(fileId)) {
      return res.status(400).json({ error: 'Invalid Google Drive file ID.' });
    }
    const { buffer, mimeType } = await downloadDriveFileBuffer(req.googleAccessToken, fileId);
    res.setHeader('Content-Type', mimeType || 'image/jpeg');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=300');
    return res.send(buffer);
  } catch (err: any) {
    const status = err instanceof DriveServiceError ? err.status : 500;
    return res.status(status).json({
      error: err?.message || 'Failed to stream Google Drive media.',
      code: err instanceof DriveServiceError ? err.code : 'DRIVE_ERROR',
    });
  }
});

// Transfer existing/pending local photos directly into the Marketing Executive's Google Drive
app.post('/api/drive/sync-photos', requireAuth, async (req: AuthRequest, res) => {
  try {
    if (!req.googleAccessToken) {
      return res.status(401).json({
        error: 'Google Drive authorization is not active in this browser session. Please click "Reconnect Google Drive" first.',
        code: 'DRIVE_AUTH_REQUIRED',
      });
    }

    const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];
    if (rawItems.length === 0) {
      return res.status(400).json({ error: 'No photos provided to transfer to Google Drive.' });
    }
    if (rawItems.length > 60) {
      return res.status(400).json({ error: 'Please transfer at most 60 photos per batch.' });
    }

    const [{ rootFolder, eventsFolder }, ownerEmail] = await Promise.all([
      ensureBtlDriveHierarchy(req.googleAccessToken),
      getDriveUserEmail(req.googleAccessToken, req.user?.email),
    ]);

    const eventFolderCache = new Map<
      string,
      { eventFolderId: string; photosFolderId: string; billsFolderId: string }
    >();
    const results: {
      id?: string;
      fileUrl: string;
      fileName: string;
      success: boolean;
      driveFileId?: string;
      driveWebViewLink?: string;
      driveFolderId?: string;
      driveOwnerEmail?: string;
      driveSyncedAt?: string;
      error?: string;
    }[] = [];

    let syncedCount = 0;
    let failedCount = 0;

    for (const item of rawItems) {
      const id = item?.id ? String(item.id) : undefined;
      const fileUrl = String(item?.fileUrl || '');
      const fileName = String(item?.fileName || path.basename(fileUrl || '') || `btl_photo_${Date.now()}.jpg`);
      const mimeType = String(item?.mimeType || normalizeUploadedMime('', fileName) || 'image/jpeg');

      try {
        const localPath = resolveSafeMediaPath(fileUrl);
        let fileBuffer: Buffer | null = null;
        if (localPath) {
          fileBuffer = fs.readFileSync(localPath);
        } else if (typeof item?.imageBase64 === 'string' && item.imageBase64.trim()) {
          const stripped = item.imageBase64.replace(/^data:[^;]+;base64,/, '').trim();
          if (stripped.length <= 15 * 1024 * 1024) {
            fileBuffer = Buffer.from(stripped, 'base64');
          }
        }

        if (!fileBuffer) {
          failedCount += 1;
          results.push({
            id,
            fileUrl,
            fileName,
            success: false,
            error: 'Local file no longer exists on server storage.',
          });
          continue;
        }

        const folderLabel = buildEventFolderLabel(item?.eventCode, item?.eventName);
        let cached = eventFolderCache.get(folderLabel);
        if (!cached) {
          const eventFolderRef = await findOrCreateDriveFolder(req.googleAccessToken, folderLabel, eventsFolder.id);
          const [photosRef, billsRef] = await Promise.all([
            findOrCreateDriveFolder(req.googleAccessToken, 'Photos', eventFolderRef.id),
            findOrCreateDriveFolder(req.googleAccessToken, 'Bills & Receipts', eventFolderRef.id),
          ]);
          cached = {
            eventFolderId: eventFolderRef.id,
            photosFolderId: photosRef.id,
            billsFolderId: billsRef.id,
          };
          eventFolderCache.set(folderLabel, cached);
        }

        const isBill = isBillOrReceiptCategory(item?.category, mimeType);
        const targetFolderId = isBill ? cached.billsFolderId : cached.photosFolderId;
        const driveFileName = buildEventPrefixedFileName(item?.eventName, item?.category, fileName);

        const uploaded = await uploadBufferToDrive(req.googleAccessToken, {
          fileName: driveFileName,
          mimeType,
          buffer: fileBuffer,
          folderId: targetFolderId,
          description: `Sids Farm BTL Event File · ${item?.eventName || 'Archive'} · ${item?.category || 'Photo'}`,
          appProperties: {
            mediaId: String(id || '').slice(0, 64),
            eventCode: String(item?.eventCode || '').slice(0, 64),
            eventName: String(item?.eventName || '').slice(0, 64),
          },
        });

        syncedCount += 1;
        results.push({
          id,
          fileUrl,
          fileName,
          success: true,
          driveFileId: uploaded.id,
          driveWebViewLink: uploaded.webViewLink,
          driveFolderId: uploaded.folderId,
          driveOwnerEmail: ownerEmail,
          driveSyncedAt: new Date().toISOString(),
        });
      } catch (itemErr: any) {
        if (itemErr instanceof DriveServiceError && itemErr.code === 'DRIVE_AUTH_REQUIRED') {
          return res.status(itemErr.status).json({ error: itemErr.message, code: itemErr.code });
        }
        failedCount += 1;
        results.push({
          id,
          fileUrl,
          fileName,
          success: false,
          error: itemErr?.message || 'Drive upload failed.',
        });
      }
    }

    res.json({
      syncedCount,
      failedCount,
      ownerEmail,
      rootFolderId: rootFolder.id,
      rootFolderLink: rootFolder.webViewLink,
      photosFolderId: eventsFolder.id,
      photosFolderLink: eventsFolder.webViewLink,
      results,
    });
  } catch (err: any) {
    const status = err instanceof DriveServiceError ? err.status : 500;
    res.status(status).json({
      error: err?.message || 'Failed to sync photos to Google Drive.',
      code: err instanceof DriveServiceError ? err.code : 'DRIVE_ERROR',
    });
  }
});

// Ensure per-event Drive folder hierarchy exists (used for filing Google Sheets & direct uploads)
app.post('/api/drive/ensure-event-folder', requireAuth, async (req: AuthRequest, res) => {
  try {
    if (!req.googleAccessToken) {
      return res.status(401).json({
        error: 'Google Drive authorization is not active.',
        code: 'DRIVE_AUTH_REQUIRED',
      });
    }
    const { eventName, eventCode } = req.body || {};
    const folders = await ensureEventDriveSubfolders(req.googleAccessToken, eventCode, eventName);
    res.json({
      eventFolderId: folders.eventFolder.id,
      eventFolderLink: folders.eventFolder.webViewLink,
      photosFolderId: folders.photosFolder.id,
      billsFolderId: folders.billsFolder.id,
      dataFolderId: folders.dataFolder.id,
      dataFolderLink: folders.dataFolder.webViewLink,
    });
  } catch (err: any) {
    const status = err instanceof DriveServiceError ? err.status : 500;
    res.status(status).json({
      error: err?.message || 'Failed to prepare event Drive folder.',
      code: err instanceof DriveServiceError ? err.code : 'DRIVE_ERROR',
    });
  }
});

// Move an app-created Drive file (such as a newly created Google Sheet) into its event folder
app.post('/api/drive/move-file', requireAuth, async (req: AuthRequest, res) => {
  try {
    if (!req.googleAccessToken) {
      return res.status(401).json({
        error: 'Google Drive authorization is not active.',
        code: 'DRIVE_AUTH_REQUIRED',
      });
    }
    const { fileId, targetFolderId } = req.body || {};
    if (!isValidDriveId(String(fileId || '')) || !isValidDriveId(String(targetFolderId || ''))) {
      return res.status(400).json({ error: 'Valid fileId and targetFolderId are required.' });
    }
    await moveDriveFileToFolder(req.googleAccessToken, String(fileId), String(targetFolderId));
    res.json({ moved: true });
  } catch (err: any) {
    const status = err instanceof DriveServiceError ? err.status : 500;
    res.status(status).json({ error: err?.message || 'Failed to move file to event folder.' });
  }
});

// Upsert a single event's structured data (Excel workbook + JSON) into its named Google Drive folder
app.post('/api/drive/sync-event-data', requireAuth, async (req: AuthRequest, res) => {
  try {
    if (!req.googleAccessToken) {
      return res.status(401).json({
        error: 'Google Drive authorization is not active.',
        code: 'DRIVE_AUTH_REQUIRED',
      });
    }
    const { snapshot } = req.body || {};
    if (!snapshot || !snapshot.event) {
      return res.status(400).json({ error: 'Event snapshot payload is required.' });
    }

    const ev = snapshot.event;
    const [folders, ownerEmail] = await Promise.all([
      ensureEventDriveSubfolders(req.googleAccessToken, ev.eventCode, ev.name),
      getDriveUserEmail(req.googleAccessToken, req.user?.email),
    ]);

    const cleanEventTitle = sanitizeFileOrFolderName(
      ev.name || ev.eventCode || 'BTL_Event',
      'BTL_Event'
    );
    const enrichedSnapshot = {
      ...snapshot,
      exportedAt: snapshot.exportedAt || new Date().toISOString(),
      exportedByEmail: snapshot.exportedByEmail || ownerEmail || req.user?.email || '',
      exportedByName: snapshot.exportedByName || req.user?.name || 'Marketing Executive',
    };

    const jsonBuffer = Buffer.from(JSON.stringify(enrichedSnapshot, null, 2), 'utf8');
    const xlsxBuffer = await buildEventWorkbookBuffer(enrichedSnapshot);

    const [jsonFile, xlsxFile] = await Promise.all([
      upsertBufferToDrive(req.googleAccessToken, {
        fileName: `${cleanEventTitle} - Event Data.json`,
        mimeType: 'application/json',
        buffer: jsonBuffer,
        folderId: folders.dataFolder.id,
        description: `Event JSON record for ${ev.name || ev.eventCode}`,
        appProperties: {
          eventCode: String(ev.eventCode || '').slice(0, 64),
          eventName: String(ev.name || '').slice(0, 64),
          backupType: 'event_json',
        },
      }),
      upsertBufferToDrive(req.googleAccessToken, {
        fileName: `${cleanEventTitle} - Event Data.xlsx`,
        mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        buffer: xlsxBuffer,
        folderId: folders.dataFolder.id,
        description: `Event Excel workbook for ${ev.name || ev.eventCode}`,
        appProperties: {
          eventCode: String(ev.eventCode || '').slice(0, 64),
          eventName: String(ev.name || '').slice(0, 64),
          backupType: 'event_xlsx',
        },
      }),
    ]);

    res.json({
      ownerEmail,
      eventFolderId: folders.eventFolder.id,
      eventFolderLink: folders.eventFolder.webViewLink,
      dataFolderId: folders.dataFolder.id,
      dataFolderLink: folders.dataFolder.webViewLink,
      jsonFile,
      xlsxFile,
    });
  } catch (err: any) {
    const status = err instanceof DriveServiceError ? err.status : 500;
    res.status(status).json({
      error: err?.message || 'Failed to sync event data to Google Drive.',
      code: err instanceof DriveServiceError ? err.code : 'DRIVE_ERROR',
    });
  }
});

// Create & upload a full BTL database backup (JSON + multi-sheet Excel) into Google Drive, with optional sharing
app.post('/api/drive/backup-data', requireAuth, async (req: AuthRequest, res) => {
  try {
    if (!req.googleAccessToken) {
      return res.status(401).json({
        error: 'Google Drive authorization is not active. Please click "Reconnect Google Drive" first.',
        code: 'DRIVE_AUTH_REQUIRED',
      });
    }

    const { snapshot, shareEmails = [], shareRootFolder = false } = req.body || {};
    if (!snapshot || typeof snapshot !== 'object') {
      return res.status(400).json({ error: 'Database snapshot payload is required.' });
    }

    const [{ rootFolder, backupsFolder }, ownerEmail] = await Promise.all([
      ensureBtlDriveHierarchy(req.googleAccessToken),
      getDriveUserEmail(req.googleAccessToken, req.user?.email),
    ]);

    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const enrichedSnapshot = {
      ...snapshot,
      exportedAt: snapshot.exportedAt || new Date().toISOString(),
      exportedByEmail: snapshot.exportedByEmail || ownerEmail || req.user?.email || '',
      exportedByName: snapshot.exportedByName || req.user?.name || 'Marketing Executive',
    };

    const jsonBuffer = Buffer.from(JSON.stringify(enrichedSnapshot, null, 2), 'utf8');
    const xlsxBuffer = await buildFullBackupWorkbookBuffer(enrichedSnapshot);

    const [jsonFile, xlsxFile] = await Promise.all([
      uploadBufferToDrive(req.googleAccessToken, {
        fileName: `SidsFarm_BTL_Backup_${stamp}.json`,
        mimeType: 'application/json',
        buffer: jsonBuffer,
        folderId: backupsFolder.id,
        description: `Complete Sids Farm BTL database snapshot exported at ${enrichedSnapshot.exportedAt}`,
        appProperties: { backupType: 'full_json' },
      }),
      uploadBufferToDrive(req.googleAccessToken, {
        fileName: `SidsFarm_BTL_Data_${stamp}.xlsx`,
        mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        buffer: xlsxBuffer,
        folderId: backupsFolder.id,
        description: `Complete Sids Farm BTL multi-sheet Excel workbook exported at ${enrichedSnapshot.exportedAt}`,
        appProperties: { backupType: 'full_xlsx' },
      }),
    ]);

    let shareResults: { email: string; shared: boolean; permissionId?: string; error?: string }[] = [];
    const validEmails = Array.isArray(shareEmails)
      ? shareEmails.map((e: any) => String(e || '').trim().toLowerCase()).filter(isValidEmailAddress)
      : [];
    if (validEmails.length > 0) {
      const targetId = shareRootFolder ? rootFolder.id : backupsFolder.id;
      shareResults = await shareDriveItemWithEmails(req.googleAccessToken, targetId, validEmails, 'reader');
    }

    res.json({
      ownerEmail,
      rootFolderId: rootFolder.id,
      rootFolderLink: rootFolder.webViewLink,
      backupsFolderId: backupsFolder.id,
      backupsFolderLink: backupsFolder.webViewLink,
      jsonFile,
      xlsxFile,
      shareResults,
    });
  } catch (err: any) {
    const status = err instanceof DriveServiceError ? err.status : 500;
    res.status(status).json({
      error: err?.message || 'Failed to back up BTL data to Google Drive.',
      code: err instanceof DriveServiceError ? err.code : 'DRIVE_ERROR',
    });
  }
});

// Share Sids Farm BTL Google Drive folder/file with another storage account or leadership email
app.post('/api/drive/share', requireAuth, async (req: AuthRequest, res) => {
  try {
    if (!req.googleAccessToken) {
      return res.status(401).json({
        error: 'Google Drive authorization is not active. Please click "Reconnect Google Drive" first.',
        code: 'DRIVE_AUTH_REQUIRED',
      });
    }

    const { fileId, emails = [], role = 'reader' } = req.body || {};
    const validEmails = Array.isArray(emails)
      ? emails.map((e: any) => String(e || '').trim().toLowerCase()).filter(isValidEmailAddress)
      : [];

    if (validEmails.length === 0) {
      return res.status(400).json({ error: 'Enter at least one valid Google email address to share with.' });
    }

    const { rootFolder } = await ensureBtlDriveHierarchy(req.googleAccessToken);
    const targetId = fileId && isValidDriveId(String(fileId)) ? String(fileId) : rootFolder.id;
    const shareResults = await shareDriveItemWithEmails(
      req.googleAccessToken,
      targetId,
      validEmails,
      role === 'writer' ? 'writer' : 'reader'
    );

    res.json({
      folderId: targetId,
      folderLink: `https://drive.google.com/drive/folders/${targetId}`,
      shareResults,
    });
  } catch (err: any) {
    const status = err instanceof DriveServiceError ? err.status : 500;
    res.status(status).json({
      error: err?.message || 'Failed to share Google Drive folder.',
      code: err instanceof DriveServiceError ? err.code : 'DRIVE_ERROR',
    });
  }
});

// Vite / Static Serving
async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Sids Farm BTL Intelligence Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
