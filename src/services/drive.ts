import * as XLSX from 'xlsx';

const DRIVE_FILES_API = 'https://www.googleapis.com/drive/v3/files';
const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3/files';

export const DRIVE_ROOT_FOLDER_NAME = 'Sids Farm BTL Intelligence';
export const DRIVE_PHOTOS_FOLDER_NAME = 'Event Photos';
export const DRIVE_BACKUPS_FOLDER_NAME = 'Data Backups';

export interface DriveFolderRef {
  id: string;
  name: string;
  webViewLink?: string;
}

export interface DriveUploadedFile {
  id: string;
  name: string;
  webViewLink: string;
  webContentLink?: string;
  thumbnailLink?: string;
  mimeType: string;
  size: number;
  folderId: string;
}

export class DriveServiceError extends Error {
  status: number;
  code: string;

  constructor(message: string, status = 500, code = 'DRIVE_ERROR') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function isValidDriveId(id: string): boolean {
  return /^[a-zA-Z0-9_-]{4,200}$/.test(String(id || '').trim());
}

export function isValidEmailAddress(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(email || '').trim());
}

function escapeDriveQuery(val: string): string {
  return String(val || '')
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'");
}

function sanitizeFileOrFolderName(raw: string, fallback = 'Sids_Farm_BTL'): string {
  const cleaned = String(raw || '')
    .replace(/[\r\n\t/\\:*?"<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
  return cleaned || fallback;
}

async function parseDriveError(res: Response): Promise<DriveServiceError> {
  const raw = await res.text().catch(() => '');
  let msg = `Google Drive request failed (${res.status})`;
  try {
    const parsed = JSON.parse(raw);
    if (parsed?.error?.message) msg = parsed.error.message;
  } catch {
    if (raw) msg = raw.slice(0, 220);
  }

  if (res.status === 401 || /invalid credentials|unauthenticated/i.test(msg)) {
    return new DriveServiceError(
      'Google Drive session expired. Please click "Reconnect Google Drive" to continue.',
      401,
      'DRIVE_AUTH_REQUIRED'
    );
  }
  if (res.status === 403 && /insufficient|scope|permission/i.test(msg)) {
    return new DriveServiceError(
      'Google Drive permission missing. Please click "Reconnect Google Drive" and allow Drive access.',
      403,
      'DRIVE_AUTH_REQUIRED'
    );
  }
  return new DriveServiceError(msg, res.status || 500, 'DRIVE_API_ERROR');
}

export async function getDriveUserEmail(accessToken: string, fallbackEmail?: string | null): Promise<string> {
  try {
    const res = await fetch('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress,displayName)', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (res.ok) {
      const data = (await res.json()) as { user?: { emailAddress?: string } };
      if (data?.user?.emailAddress) return data.user.emailAddress;
    }
  } catch {
    // fallback to verified Firebase user email
  }
  return String(fallbackEmail || '').trim();
}

export async function findOrCreateDriveFolder(
  accessToken: string,
  folderName: string,
  parentId?: string
): Promise<DriveFolderRef> {
  const cleanName = sanitizeFileOrFolderName(folderName, 'Event Folder');
  const parentClause = parentId && isValidDriveId(parentId) ? `'${escapeDriveQuery(parentId)}' in parents` : `'root' in parents`;
  const q = `name = '${escapeDriveQuery(cleanName)}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false and ${parentClause}`;

  const searchUrl = `${DRIVE_FILES_API}?q=${encodeURIComponent(q)}&fields=files(id,name,webViewLink)&pageSize=5`;
  const searchRes = await fetch(searchUrl, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!searchRes.ok) {
    throw await parseDriveError(searchRes);
  }

  const found = (await searchRes.json()) as { files?: DriveFolderRef[] };
  if (found.files && found.files.length > 0) {
    const existing = found.files[0];
    return {
      id: existing.id,
      name: existing.name,
      webViewLink: existing.webViewLink || `https://drive.google.com/drive/folders/${existing.id}`,
    };
  }

  const createRes = await fetch(`${DRIVE_FILES_API}?fields=id,name,webViewLink`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name: cleanName,
      mimeType: 'application/vnd.google-apps.folder',
      ...(parentId && isValidDriveId(parentId) ? { parents: [parentId] } : {}),
      appProperties: { sidsFarmBtl: 'true' },
    }),
  });

  if (!createRes.ok) {
    throw await parseDriveError(createRes);
  }

  const created = (await createRes.json()) as DriveFolderRef;
  return {
    id: created.id,
    name: created.name,
    webViewLink: created.webViewLink || `https://drive.google.com/drive/folders/${created.id}`,
  };
}

export async function ensureBtlDriveHierarchy(accessToken: string): Promise<{
  rootFolder: DriveFolderRef;
  photosFolder: DriveFolderRef;
  backupsFolder: DriveFolderRef;
}> {
  const rootFolder = await findOrCreateDriveFolder(accessToken, DRIVE_ROOT_FOLDER_NAME);
  const [photosFolder, backupsFolder] = await Promise.all([
    findOrCreateDriveFolder(accessToken, DRIVE_PHOTOS_FOLDER_NAME, rootFolder.id),
    findOrCreateDriveFolder(accessToken, DRIVE_BACKUPS_FOLDER_NAME, rootFolder.id),
  ]);
  return { rootFolder, photosFolder, backupsFolder };
}

export async function uploadBufferToDrive(
  accessToken: string,
  params: {
    fileName: string;
    mimeType: string;
    buffer: Buffer;
    folderId: string;
    description?: string;
    appProperties?: Record<string, string>;
  }
): Promise<DriveUploadedFile> {
  if (!isValidDriveId(params.folderId)) {
    throw new DriveServiceError('Invalid Google Drive target folder ID.', 400, 'INVALID_FOLDER_ID');
  }

  const cleanName = sanitizeFileOrFolderName(params.fileName, `btl_file_${Date.now()}`);
  const safeMime = String(params.mimeType || 'application/octet-stream').split(';')[0].trim() || 'application/octet-stream';
  const boundary = `sidsfarm_drive_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;

  const metadataJson = JSON.stringify({
    name: cleanName,
    parents: [params.folderId],
    ...(params.description ? { description: String(params.description).slice(0, 800) } : {}),
    appProperties: {
      sidsFarmBtl: 'true',
      ...(params.appProperties || {}),
    },
  });

  const head = Buffer.from(
    `--${boundary}\r\n` +
      'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
      `${metadataJson}\r\n` +
      `--${boundary}\r\n` +
      `Content-Type: ${safeMime}\r\n\r\n`,
    'utf8'
  );
  const tail = Buffer.from(`\r\n--${boundary}--`, 'utf8');
  const body = Buffer.concat([head, params.buffer, tail]);

  const uploadRes = await fetch(
    `${DRIVE_UPLOAD_API}?uploadType=multipart&fields=id,name,webViewLink,webContentLink,thumbnailLink,mimeType,size`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
        'Content-Length': String(body.length),
      },
      body,
    }
  );

  if (!uploadRes.ok) {
    throw await parseDriveError(uploadRes);
  }

  const uploaded = (await uploadRes.json()) as any;
  return {
    id: uploaded.id,
    name: uploaded.name || cleanName,
    webViewLink: uploaded.webViewLink || `https://drive.google.com/file/d/${uploaded.id}/view`,
    webContentLink: uploaded.webContentLink,
    thumbnailLink: uploaded.thumbnailLink,
    mimeType: uploaded.mimeType || safeMime,
    size: Number(uploaded.size || params.buffer.length),
    folderId: params.folderId,
  };
}

export async function downloadDriveFileBuffer(
  accessToken: string,
  fileId: string
): Promise<{ buffer: Buffer; mimeType: string }> {
  if (!isValidDriveId(fileId)) {
    throw new DriveServiceError('Invalid Google Drive file ID.', 400, 'INVALID_FILE_ID');
  }

  const res = await fetch(`${DRIVE_FILES_API}/${encodeURIComponent(fileId)}?alt=media`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    throw await parseDriveError(res);
  }

  const arr = await res.arrayBuffer();
  return {
    buffer: Buffer.from(arr),
    mimeType: res.headers.get('content-type') || 'image/jpeg',
  };
}

export async function shareDriveItemWithEmails(
  accessToken: string,
  fileId: string,
  emails: string[],
  role: 'reader' | 'writer' = 'reader'
): Promise<{ email: string; shared: boolean; permissionId?: string; error?: string }[]> {
  if (!isValidDriveId(fileId)) {
    throw new DriveServiceError('Invalid Google Drive item ID for sharing.', 400, 'INVALID_FILE_ID');
  }

  const uniqueEmails = Array.from(
    new Set(
      (emails || [])
        .map((e) => String(e || '').trim().toLowerCase())
        .filter((e) => isValidEmailAddress(e))
    )
  ).slice(0, 10);

  const results: { email: string; shared: boolean; permissionId?: string; error?: string }[] = [];
  for (const emailAddress of uniqueEmails) {
    try {
      const res = await fetch(
        `${DRIVE_FILES_API}/${encodeURIComponent(fileId)}/permissions?sendNotificationEmail=true&fields=id,emailAddress,role`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            type: 'user',
            role: role === 'writer' ? 'writer' : 'reader',
            emailAddress,
          }),
        }
      );

      if (!res.ok) {
        const parsedErr = await parseDriveError(res);
        results.push({ email: emailAddress, shared: false, error: parsedErr.message });
      } else {
        const data = (await res.json()) as { id?: string };
        results.push({ email: emailAddress, shared: true, permissionId: data.id });
      }
    } catch (err: any) {
      results.push({ email: emailAddress, shared: false, error: err?.message || 'Permission grant failed' });
    }
  }
  return results;
}

export function buildEventFolderLabel(eventCode?: string | null, eventName?: string | null): string {
  const code = String(eventCode || '').trim();
  const name = String(eventName || '').trim();
  if (code && name) return sanitizeFileOrFolderName(`${code} - ${name}`);
  if (name) return sanitizeFileOrFolderName(name);
  if (code) return sanitizeFileOrFolderName(code);
  return 'Unlinked & Legacy Photos';
}

export function buildFullBackupWorkbookBuffer(snapshot: {
  exportedAt: string;
  exportedByEmail: string;
  exportedByName: string;
  events?: any[];
  attendance?: any[];
  sales?: any[];
  feedback?: any[];
  coupons?: any[];
  recharges?: any[];
  trials?: any[];
  leads?: any[];
  competitors?: any[];
  travelTrips?: any[];
  media?: any[];
  reports?: any[];
}): Buffer {
  const wb = XLSX.utils.book_new();

  const append = (sheetName: string, rows: Record<string, any>[]) => {
    const safeRows = rows && rows.length > 0 ? rows : [{ Info: 'No records at backup time' }];
    const ws = XLSX.utils.json_to_sheet(safeRows);
    XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
  };

  const events = snapshot.events || [];
  const attendance = snapshot.attendance || [];
  const sales = snapshot.sales || [];
  const feedback = snapshot.feedback || [];
  const coupons = snapshot.coupons || [];
  const recharges = snapshot.recharges || [];
  const trials = snapshot.trials || [];
  const leads = snapshot.leads || [];
  const competitors = snapshot.competitors || [];
  const travelTrips = snapshot.travelTrips || [];
  const media = snapshot.media || [];
  const reports = snapshot.reports || [];

  append('Summary', [
    { Metric: 'Backup Timestamp', Value: snapshot.exportedAt },
    { Metric: 'Exported By', Value: `${snapshot.exportedByName} (${snapshot.exportedByEmail})` },
    { Metric: 'Events Count', Value: events.length },
    { Metric: 'Attendance Records', Value: attendance.length },
    { Metric: 'Sales & Sampling Records', Value: sales.length },
    { Metric: 'Customer Feedback Entries', Value: feedback.length },
    { Metric: 'Farm Visit Coupons', Value: coupons.length },
    { Metric: 'App Installs & Recharges', Value: recharges.length },
    { Metric: 'Product Trials', Value: trials.length },
    { Metric: 'Leads', Value: leads.length },
    { Metric: 'Competitor Observations', Value: competitors.length },
    { Metric: 'Travel Allowance Trips', Value: travelTrips.length },
    { Metric: 'Uploaded Media Registry', Value: media.length },
    { Metric: 'AI Intelligence Reports', Value: reports.length },
  ]);

  append(
    'Events',
    events.map((e) => ({
      EventCode: e.eventCode || '',
      FMNumber: e.fmNumber || e.smNumber || '',
      EventName: e.name || '',
      Category: e.category || '',
      StartDate: e.eventDate || '',
      EndDate: e.endDate || '',
      Location: e.location || '',
      Venue: e.venueName || '',
      TeamLeader: e.teamLeaderName || '',
      Status: e.status || '',
      Footfall: e.actualFootfall ?? 0,
      SamplesDistributed: e.samplesDistributed ?? 0,
      ExpensesINR: e.eventExpenses ?? 0,
    }))
  );

  append(
    'Attendance',
    attendance.map((a) => ({
      EventCode: a.eventCode || '',
      EventName: a.eventName || '',
      EventDay: a.eventDay || '',
      Date: a.attendanceDate || '',
      MemberName: a.memberName || '',
      Role: a.roleInEvent || '',
      Status: a.status || '',
      CheckInTime: a.checkInTime || '',
      CheckOutTime: a.checkOutTime || '',
      RecordedBy: a.recordedByName || '',
      Notes: a.notes || '',
    }))
  );

  append(
    'Sales',
    sales.map((s) => ({
      EventName: s.eventName || '',
      Date: s.salesDate || '',
      CustomerName: s.customerName || '',
      Product: s.productName || '',
      Category: s.productCategory || '',
      Type: s.recordType || '',
      UnitsSold: s.unitsSold ?? 0,
      UnitPriceINR: s.unitPrice ?? 0,
      TotalRevenueINR: s.totalRevenue ?? 0,
      Location: s.salesLocation || '',
    }))
  );

  append(
    'Customer Feedback',
    feedback.map((f) => ({
      FeedbackCode: f.feedbackCode || '',
      EventName: f.eventName || '',
      Date: f.feedbackDate || '',
      CustomerName: f.customerName || '',
      Phone: f.customerContact || '',
      Product: f.product || '',
      Category: f.category || '',
      Sentiment: f.sentiment || '',
      Severity: f.severity || '',
      Feedback: f.feedbackText || '',
      ResolutionStatus: f.resolutionStatus || '',
      CapturedBy: f.assignedMemberName || '',
    }))
  );

  append(
    'Farm Visit Coupons',
    coupons.map((c) => ({
      EventName: c.eventName || '',
      IssuedDate: c.issuedDate || '',
      CustomerName: c.customerName || '',
      Phone: c.fullMobile || c.mobileMasked || '',
      CouponsCount: c.couponsCount ?? 0,
      PreferredVisitDate: c.preferredVisitDate || '',
      RecordedBy: c.recordedByName || '',
      Notes: c.notes || '',
    }))
  );

  append(
    'App Recharges',
    recharges.map((r) => ({
      EventName: r.eventName || '',
      Date: r.rechargeDate || '',
      CustomerName: r.customerName || '',
      Phone: r.fullMobile || r.mobileMasked || '',
      AppInstalled: r.appInstalled ? 'Yes' : 'No',
      Recharged: r.recharged ? 'Yes' : 'No',
      RechargeAmountINR: r.rechargeAmount ?? 0,
      PlanType: r.planType || '',
      RecordedBy: r.recordedByName || '',
    }))
  );

  append(
    'Competitors',
    competitors.map((c) => ({
      EventName: c.eventName || '',
      Brand: c.competitorBrand || '',
      Product: c.competitorProduct || '',
      PriceINR: c.competitorPrice ?? 0,
      PackSize: c.packagingSize || '',
      ShelfVisibility: c.shelfVisibility || '',
      Offers: c.promotionalOffers || '',
      Opinion: c.consumerOpinion || '',
      RecordedBy: c.recordedByName || '',
    }))
  );

  append(
    'Travel Allowance',
    travelTrips.map((t) => ({
      EventCode: t.eventCode || '',
      EventName: t.eventName || '',
      TripDate: t.tripDate || '',
      Direction: t.tripDirection || 'TO_EVENT',
      MemberName: t.userName || '',
      Tier: t.userTier || '',
      Status: t.status || '',
      DistanceKm: t.trackedDistanceKm ?? 0,
      RatePerKmINR: t.ratePerKm ?? 4,
      AllowanceINR: t.allowanceAmountInr ?? 0,
    }))
  );

  append(
    'Media Registry',
    media.map((m) => ({
      MediaID: m.id || '',
      EventCode: m.eventCode || '',
      EventName: m.eventName || '',
      Day: m.eventDay || '',
      Type: m.mediaType || '',
      Category: m.category || '',
      FileName: m.fileName || '',
      LocalUrl: m.fileUrl || '',
      DriveFileId: m.driveFileId || '',
      DriveLink: m.driveWebViewLink || '',
      DriveAccount: m.driveOwnerEmail || '',
      DriveSyncedAt: m.driveSyncedAt || '',
      UploadedBy: m.uploadedByName || '',
      UploadedAt: m.uploadedAt || '',
      AISummary: m.aiAnalysis?.summary || '',
    }))
  );

  append(
    'Reports',
    reports.map((r) => ({
      EventCode: r.eventCode || '',
      EventName: r.eventName || '',
      Version: r.reportVersion || 1,
      Status: r.status || '',
      Title: r.title || '',
      CreatedAt: r.createdAt || '',
    }))
  );

  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}
