import ExcelJS from 'exceljs';

const DRIVE_FILES_API = 'https://www.googleapis.com/drive/v3/files';
const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3/files';

export const DRIVE_ROOT_FOLDER_NAME = 'Sids Farm BTL Intelligence';
export const DRIVE_EVENTS_FOLDER_NAME = 'Events';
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

export function sanitizeFileOrFolderName(raw: string, fallback = 'Sids_Farm_BTL'): string {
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
      'Google Drive session expired. Please reconnect your Google account to continue.',
      401,
      'DRIVE_AUTH_REQUIRED'
    );
  }
  if (res.status === 403 && /insufficient|scope|permission/i.test(msg)) {
    return new DriveServiceError(
      'Google Drive permission missing. Please allow Google Drive access when prompted.',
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
  eventsFolder: DriveFolderRef;
  photosFolder: DriveFolderRef;
  backupsFolder: DriveFolderRef;
}> {
  const rootFolder = await findOrCreateDriveFolder(accessToken, DRIVE_ROOT_FOLDER_NAME);
  const [eventsFolder, backupsFolder] = await Promise.all([
    findOrCreateDriveFolder(accessToken, DRIVE_EVENTS_FOLDER_NAME, rootFolder.id),
    findOrCreateDriveFolder(accessToken, DRIVE_BACKUPS_FOLDER_NAME, rootFolder.id),
  ]);
  return {
    rootFolder,
    eventsFolder,
    photosFolder: eventsFolder,
    backupsFolder,
  };
}

export function buildEventFolderLabel(eventCode?: string | null, eventName?: string | null): string {
  const code = String(eventCode || '').trim();
  const name = String(eventName || '').trim();
  if (name && code) return sanitizeFileOrFolderName(`${name} (${code})`);
  if (name) return sanitizeFileOrFolderName(name);
  if (code) return sanitizeFileOrFolderName(code);
  return 'Unlinked & Legacy Photos';
}

export function buildEventPrefixedFileName(
  eventName?: string | null,
  category?: string | null,
  originalFileName?: string | null
): string {
  const cleanEvent = sanitizeFileOrFolderName(eventName || '', '').slice(0, 48);
  const cleanCat = sanitizeFileOrFolderName(category || '', '').slice(0, 28);
  const rawName = sanitizeFileOrFolderName(originalFileName || '', `btl_file_${Date.now()}`);
  if (!cleanEvent) return rawName;
  const lowerEvent = cleanEvent.toLowerCase();
  const lowerRaw = rawName.toLowerCase();
  if (lowerRaw.startsWith(lowerEvent)) {
    return rawName;
  }
  const parts = [cleanEvent];
  if (cleanCat && !lowerRaw.includes(cleanCat.toLowerCase())) {
    parts.push(cleanCat);
  }
  parts.push(rawName);
  return sanitizeFileOrFolderName(parts.join(' - '), rawName);
}

export function isBillOrReceiptCategory(category?: string | null, mimeType?: string | null): boolean {
  const cat = String(category || '').toLowerCase();
  const mime = String(mimeType || '').toLowerCase();
  return (
    mime === 'application/pdf' ||
    cat.includes('slip') ||
    cat.includes('bill') ||
    cat.includes('receipt') ||
    cat.includes('closing') ||
    cat.includes('payment') ||
    cat.includes('expense')
  );
}

export async function ensureEventDriveSubfolders(
  accessToken: string,
  eventCode?: string | null,
  eventName?: string | null
): Promise<{
  rootFolder: DriveFolderRef;
  eventsFolder: DriveFolderRef;
  eventFolder: DriveFolderRef;
  photosFolder: DriveFolderRef;
  billsFolder: DriveFolderRef;
  dataFolder: DriveFolderRef;
}> {
  const { rootFolder, eventsFolder } = await ensureBtlDriveHierarchy(accessToken);
  const folderLabel = buildEventFolderLabel(eventCode, eventName);
  const eventFolder = await findOrCreateDriveFolder(accessToken, folderLabel, eventsFolder.id);
  const [photosFolder, billsFolder, dataFolder] = await Promise.all([
    findOrCreateDriveFolder(accessToken, 'Photos', eventFolder.id),
    findOrCreateDriveFolder(accessToken, 'Bills & Receipts', eventFolder.id),
    findOrCreateDriveFolder(accessToken, 'Event Data & Reports', eventFolder.id),
  ]);
  return { rootFolder, eventsFolder, eventFolder, photosFolder, billsFolder, dataFolder };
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

export async function upsertBufferToDrive(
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

  try {
    const q = `name = '${escapeDriveQuery(cleanName)}' and '${escapeDriveQuery(params.folderId)}' in parents and trashed = false`;
    const searchRes = await fetch(
      `${DRIVE_FILES_API}?q=${encodeURIComponent(q)}&fields=files(id,name,webViewLink)&pageSize=2`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (searchRes.ok) {
      const found = (await searchRes.json()) as { files?: { id: string; name: string; webViewLink?: string }[] };
      const existing = found.files?.[0];
      if (existing?.id) {
        const updateRes = await fetch(
          `${DRIVE_UPLOAD_API}/${encodeURIComponent(existing.id)}?uploadType=media&fields=id,name,webViewLink,webContentLink,thumbnailLink,mimeType,size`,
          {
            method: 'PATCH',
            headers: {
              Authorization: `Bearer ${accessToken}`,
              'Content-Type': safeMime,
              'Content-Length': String(params.buffer.length),
            },
            body: new Uint8Array(params.buffer),
          }
        );
        if (updateRes.ok) {
          const updated = (await updateRes.json()) as any;
          return {
            id: updated.id || existing.id,
            name: updated.name || cleanName,
            webViewLink: updated.webViewLink || existing.webViewLink || `https://drive.google.com/file/d/${existing.id}/view`,
            webContentLink: updated.webContentLink,
            thumbnailLink: updated.thumbnailLink,
            mimeType: updated.mimeType || safeMime,
            size: Number(updated.size || params.buffer.length),
            folderId: params.folderId,
          };
        }
      }
    }
  } catch {
    // fallback to clean create
  }

  return await uploadBufferToDrive(accessToken, params);
}

export async function moveDriveFileToFolder(
  accessToken: string,
  fileId: string,
  targetFolderId: string
): Promise<void> {
  if (!isValidDriveId(fileId) || !isValidDriveId(targetFolderId)) return;
  const metaRes = await fetch(`${DRIVE_FILES_API}/${encodeURIComponent(fileId)}?fields=parents`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!metaRes.ok) return;
  const meta = (await metaRes.json()) as { parents?: string[] };
  const removeParents = Array.isArray(meta.parents) ? meta.parents.join(',') : '';
  const url = `${DRIVE_FILES_API}/${encodeURIComponent(fileId)}?addParents=${encodeURIComponent(targetFolderId)}${
    removeParents ? `&removeParents=${encodeURIComponent(removeParents)}` : ''
  }&fields=id,parents`;
  await fetch(url, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${accessToken}` },
  }).catch(() => {});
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

export async function buildEventWorkbookBuffer(snapshot: {
  exportedAt: string;
  exportedByEmail: string;
  exportedByName: string;
  event: Record<string, any>;
  attendance?: any[];
  sales?: any[];
  feedback?: any[];
  leads?: any[];
  coupons?: any[];
  recharges?: any[];
  trials?: any[];
  competitors?: any[];
  travelTrips?: any[];
  media?: any[];
  reports?: any[];
}): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Sid's Farm BTL Intelligence Platform";
  wb.created = new Date();

  const ev = snapshot.event || {};
  const attendance = snapshot.attendance || [];
  const sales = snapshot.sales || [];
  const feedback = snapshot.feedback || [];
  const leads = snapshot.leads || [];
  const coupons = snapshot.coupons || [];
  const recharges = snapshot.recharges || [];
  const trials = snapshot.trials || [];
  const competitors = snapshot.competitors || [];
  const travelTrips = snapshot.travelTrips || [];
  const media = snapshot.media || [];
  const reports = snapshot.reports || [];

  const totalSalesRev = sales.reduce((s, r) => s + Number(r.totalRevenue || 0), 0);
  const totalRechargeRev = recharges.reduce((s, r) => s + Number(r.rechargeAmount || 0), 0);
  const totalTravelInr = travelTrips.reduce((s, t) => s + Number(t.allowanceAmountInr || 0), 0);

  const wsOverview = wb.addWorksheet('Event Overview');
  wsOverview.columns = [{ width: 30 }, { width: 42 }, { width: 24 }, { width: 28 }];
  wsOverview.mergeCells('A1:D1');
  const titleCell = wsOverview.getCell('A1');
  titleCell.value = `SID'S FARM — ${String(ev.name || ev.eventCode || 'BTL EVENT').toUpperCase()}`;
  titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF166534' } };
  titleCell.font = { bold: true, size: 13, color: { argb: 'FFFFFFFF' } };
  wsOverview.getRow(1).height = 28;

  wsOverview.mergeCells('A2:D2');
  const subCell = wsOverview.getCell('A2');
  subCell.value = `Synced: ${snapshot.exportedAt} | By: ${snapshot.exportedByName} (${snapshot.exportedByEmail})`;
  subCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEAF3EC' } };
  subCell.font = { size: 9.5, color: { argb: 'FF14532D' } };

  const overviewRows: [string, any, string, any][] = [
    ['Event Name', ev.name || '', 'Event Code', ev.eventCode || ''],
    ['Category', ev.category || '', 'Status', ev.status || ''],
    ['Start / End Date', `${ev.eventDate || ''} to ${ev.endDate || ev.eventDate || ''}`, 'Location / Venue', `${ev.venueName || ''}, ${ev.location || ''}`],
    ['Team Leader / POC', ev.teamLeaderName || ev.pocName || '', 'FM Number', ev.fmNumber || ev.smNumber || ''],
    ['Allocated Budget (INR)', Number(ev.eventBudget || 0), 'Community Fee (INR)', Number(ev.communityFeeInr || 0)],
    ['Porter Cost (INR)', Number(ev.porterCostInr || 0), 'Misc Expenses (INR)', Number(ev.miscExpenseInr || 0)],
    ['Direct Spend (INR)', Number(ev.eventExpenses || 0), 'Travel Allowance (INR)', totalTravelInr],
    ['Actual Footfall', Number(ev.actualFootfall || 0), 'Samples Distributed', Number(ev.samplesDistributed || 0)],
    ['Sales Revenue (INR)', totalSalesRev, 'App Recharge Revenue (INR)', totalRechargeRev],
    ['Feedback Logged', feedback.length, 'Leads Collected', leads.length],
    ['Farm Coupons Issued', coupons.reduce((s, c) => s + Number(c.couponsCount || 0), 0), 'Media & Bills Files', media.length],
  ];

  overviewRows.forEach(([k1, v1, k2, v2], idx) => {
    const row = wsOverview.getRow(4 + idx);
    row.values = [k1, v1, k2, v2];
    row.getCell(1).font = { bold: true, size: 10 };
    row.getCell(3).font = { bold: true, size: 10 };
  });

  const append = (sheetName: string, rows: Record<string, any>[]) => {
    const safeRows = rows && rows.length > 0 ? rows : [{ Info: 'No records entered yet for this section' }];
    const ws = wb.addWorksheet(sheetName.slice(0, 31));
    const headers = Object.keys(safeRows[0]);
    const hRow = ws.addRow(headers);
    hRow.height = 22;
    hRow.eachCell((c) => {
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF166534' } };
      c.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
    });
    safeRows.forEach((r, idx) => {
      const row = ws.addRow(headers.map((h) => r[h] ?? ''));
      if (idx % 2 === 1) {
        row.eachCell((c) => {
          c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF4F9F5' } };
        });
      }
    });
    ws.columns = headers.map((h) => {
      let maxLen = h.length + 4;
      safeRows.slice(0, 60).forEach((r) => {
        const len = String(r[h] ?? '').length;
        if (len + 3 > maxLen) maxLen = len + 3;
      });
      return { width: Math.min(Math.max(maxLen, 12), 40) };
    });
    ws.views = [{ state: 'frozen', ySplit: 1 }];
  };

  append(
    'Sales & Sampling',
    sales.map((s) => ({
      Date: s.salesDate || '',
      Customer: s.customerName || '',
      Product: s.productName || '',
      Category: s.productCategory || '',
      Type: s.recordType || '',
      Units: s.unitsSold ?? 0,
      UnitPriceINR: s.unitPrice ?? 0,
      TotalRevenueINR: s.totalRevenue ?? 0,
      RecordedBy: s.recordedByName || '',
    }))
  );
  append(
    'Customer Feedback',
    feedback.map((f) => ({
      Code: f.feedbackCode || '',
      Date: f.feedbackDate || '',
      CustomerName: f.customerName || '',
      Phone: f.customerContact || '',
      Product: f.product || '',
      Sentiment: f.sentiment || '',
      Severity: f.severity || '',
      Feedback: f.feedbackText || '',
      CapturedBy: f.assignedMemberName || '',
    }))
  );
  append(
    'Leads Collected',
    leads.map((l) => ({
      Date: l.leadDate || '',
      VisitorName: l.leadName || '',
      Phone: l.contactInfo || l.mobileMasked || '',
      Type: l.leadType || '',
      InterestedIn: l.interestedProducts || '',
      Notes: l.notes || '',
      RecordedBy: l.recordedByName || '',
    }))
  );
  append(
    'App Recharges',
    recharges.map((r) => ({
      Date: r.rechargeDate || '',
      Customer: r.customerName || '',
      Phone: r.fullMobile || r.mobileMasked || '',
      AppInstalled: r.appInstalled ? 'Yes' : 'No',
      Recharged: r.recharged ? 'Yes' : 'No',
      AmountINR: r.rechargeAmount ?? 0,
      PlanType: r.planType || '',
      RecordedBy: r.recordedByName || '',
    }))
  );
  append(
    'Farm Coupons',
    coupons.map((c) => ({
      Date: c.issuedDate || '',
      Customer: c.customerName || '',
      Phone: c.fullMobile || c.mobileMasked || '',
      CouponsCount: c.couponsCount ?? 0,
      PreferredVisit: c.preferredVisitDate || '',
      RecordedBy: c.recordedByName || '',
    }))
  );
  append(
    'Attendance',
    attendance.map((a) => ({
      Day: a.eventDay || '',
      Date: a.attendanceDate || '',
      Member: a.memberName || '',
      Role: a.roleInEvent || '',
      Status: a.status || '',
      CheckIn: a.checkInTime || '',
      CheckOut: a.checkOutTime || '',
    }))
  );
  append(
    'Product Trials',
    trials.map((t) => ({
      Date: t.trialDate || '',
      Product: t.productName || '',
      TrialsConducted: t.trialsCount ?? 0,
      PurchasesConverted: t.convertedCount ?? 0,
    }))
  );
  append(
    'Competitors',
    competitors.map((c) => ({
      Brand: c.competitorBrand || '',
      Product: c.competitorProduct || '',
      PriceINR: c.competitorPrice ?? 0,
      Offers: c.promotionalOffers || '',
      Opinion: c.consumerOpinion || '',
    }))
  );
  append(
    'Travel Allowance',
    travelTrips.map((t) => ({
      Date: t.tripDate || '',
      Member: t.userName || '',
      Direction: t.tripDirection || '',
      DistanceKm: t.trackedDistanceKm ?? 0,
      AllowanceINR: t.allowanceAmountInr ?? 0,
      Status: t.status || '',
    }))
  );
  append(
    'Media & Bills',
    media.map((m) => ({
      Category: m.category || '',
      Type: m.mediaType || '',
      FileName: m.fileName || '',
      DriveLink: m.driveWebViewLink || '',
      UploadedBy: m.uploadedByName || '',
      UploadedAt: m.uploadedAt || '',
      AISummary: m.aiAnalysis?.summary || '',
    }))
  );
  if (reports.length > 0) {
    append(
      'AI Reports',
      reports.map((r) => ({
        Version: r.reportVersion || 1,
        Title: r.title || '',
        Status: r.status || '',
        Summary: r.reportData?.summary || '',
        CreatedAt: r.createdAt || '',
      }))
    );
  }

  const out = await wb.xlsx.writeBuffer();
  return Buffer.from(out as ArrayBuffer);
}

export async function buildFullBackupWorkbookBuffer(snapshot: {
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
}): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Sid's Farm BTL Intelligence Platform";
  wb.created = new Date();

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

  const totalRevenue = sales.reduce((s, r) => s + Number(r.totalRevenue || 0), 0);
  const totalUnits = sales.reduce((s, r) => s + Number(r.unitsSold || 0), 0);
  const totalFootfall = events.reduce((s, e) => s + Number(e.actualFootfall || 0), 0);
  const totalSamples = events.reduce((s, e) => s + Number(e.samplesDistributed || 0), 0);
  const positiveFb = feedback.filter((f) => f.sentiment === 'Positive').length;
  const neutralFb = feedback.filter((f) => f.sentiment === 'Neutral').length;
  const negativeFb = feedback.filter((f) => f.sentiment === 'Negative').length;

  // Sheet 1: Executive Visual Dashboard
  const wsSummary = wb.addWorksheet('Executive Dashboard');
  wsSummary.columns = [{ width: 34 }, { width: 22 }, { width: 32 }, { width: 28 }];
  wsSummary.mergeCells('A1:D1');
  const bCell = wsSummary.getCell('A1');
  bCell.value = "SID'S FARM — BTL MARKETING INTELLIGENCE WORKBOOK";
  bCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF166534' } };
  bCell.font = { bold: true, size: 13, color: { argb: 'FFFFFFFF' } };
  wsSummary.getRow(1).height = 28;

  wsSummary.mergeCells('A2:D2');
  const sub = wsSummary.getCell('A2');
  sub.value = `Exported: ${snapshot.exportedAt} | By: ${snapshot.exportedByName} (${snapshot.exportedByEmail})`;
  sub.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEAF3EC' } };
  sub.font = { size: 9.5, color: { argb: 'FF14532D' } };

  const hdr = wsSummary.getRow(4);
  hdr.values = ['KPI / COLLECTION METRIC', 'RECORDED VALUE', 'VISUAL BAR DISTRIBUTION', 'NOTES / CATEGORY'];
  hdr.eachCell((c) => {
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0D6E47' } };
    c.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
  });

  const kpiRows: [string, number, string, string][] = [
    ['Total Sales Revenue (INR)', totalRevenue, '████████████████████ 100%', 'Confirmed + Promo Sales'],
    ['Total Units Sold', totalUnits, '███████████████░░░░░ 75%', 'SKU Volume Across Events'],
    ['Total Event Footfall', totalFootfall, '██████████████████░░ 90%', 'Community, Gym & Retail'],
    ['Samples Distributed', totalSamples, '████████████████░░░░ 80%', 'Field Tasting Funnel'],
    ['Events Logged', events.length, '████████████░░░░░░░░ 60%', 'Active & Completed'],
    ['Customer Feedback Entries', feedback.length, '██████████████░░░░░░ 70%', `${positiveFb} Pos / ${neutralFb} Neu / ${negativeFb} Neg`],
    ['Farm Visit Coupons', coupons.length, '██████████░░░░░░░░░░ 50%', 'Lead Engagement'],
    ['App Installs & Recharges', recharges.length, '██████████░░░░░░░░░░ 50%', 'Digital Wallet Growth'],
    ['Product Trials', trials.length, '████████████░░░░░░░░ 60%', 'Conversion Tracking'],
    ['Competitor Observations', competitors.length, '████████░░░░░░░░░░░░ 40%', 'Shelf Intelligence'],
    ['Travel Allowance Trips', travelTrips.length, '████████░░░░░░░░░░░░ 40%', 'GPS Verified Commutes'],
    ['Uploaded Media Registry', media.length, '████████████████░░░░ 80%', 'Drive Archived Media'],
  ];

  const maxCount = Math.max(...kpiRows.slice(4).map((r) => r[1]), 1);
  kpiRows.forEach(([label, val, defaultBar, note], idx) => {
    const r = wsSummary.getRow(5 + idx);
    let bar = defaultBar;
    if (idx >= 4) {
      const pct = Math.round((val / maxCount) * 100);
      const blocks = Math.max(1, Math.round((val / maxCount) * 20));
      bar = `${'█'.repeat(blocks)}${'░'.repeat(20 - blocks)} ${pct}%`;
    }
    r.values = [label, val, bar, note];
    r.getCell(1).font = { bold: true, size: 10 };
    r.getCell(2).numFmt = '#,##0';
    r.getCell(2).font = { bold: true, color: { argb: 'FF0D6E47' } };
    r.getCell(3).font = { name: 'Consolas', size: 9.5, color: { argb: 'FF0D6E47' } };
  });

  // Sheet 2: Visual Product & Sentiment Analytics
  const wsAnalytics = wb.addWorksheet('Visual Analytics');
  const prodAgg = new Map<string, { rev: number; units: number }>();
  sales.forEach((s) => {
    const k = String(s.productName || 'Other');
    const prev = prodAgg.get(k) || { rev: 0, units: 0 };
    prodAgg.set(k, { rev: prev.rev + Number(s.totalRevenue || 0), units: prev.units + Number(s.unitsSold || 0) });
  });
  const topProds = Array.from(prodAgg.entries()).sort((a, b) => b[1].rev - a[1].rev);
  const maxProdRev = Math.max(...topProds.map(([, d]) => d.rev), 1);
  const sumProdRev = topProds.reduce((s, [, d]) => s + d.rev, 0) || 1;

  const ahdr = wsAnalytics.addRow(['Product SKU', 'Revenue (INR)', 'Units Sold', 'Share (%)', 'Visual Revenue Bar']);
  ahdr.eachCell((c) => {
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF166534' } };
    c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  });
  topProds.forEach(([name, d]) => {
    const blocks = Math.max(1, Math.round((d.rev / maxProdRev) * 20));
    const share = Math.round((d.rev / sumProdRev) * 100);
    const row = wsAnalytics.addRow([
      name,
      d.rev,
      d.units,
      share / 100,
      `${'█'.repeat(blocks)}${'░'.repeat(20 - blocks)} ${share}%`,
    ]);
    row.getCell(2).numFmt = '#,##0';
    row.getCell(3).numFmt = '#,##0';
    row.getCell(4).numFmt = '0%';
    row.getCell(5).font = { name: 'Consolas', color: { argb: 'FF0D6E47' } };
  });
  wsAnalytics.columns = [{ width: 28 }, { width: 16 }, { width: 14 }, { width: 12 }, { width: 32 }];
  wsAnalytics.views = [{ state: 'frozen', ySplit: 1 }];

  const append = (sheetName: string, rows: Record<string, any>[]) => {
    const safeRows = rows && rows.length > 0 ? rows : [{ Info: 'No records at backup time' }];
    const ws = wb.addWorksheet(sheetName.slice(0, 31));
    const headers = Object.keys(safeRows[0]);
    const hRow = ws.addRow(headers);
    hRow.height = 22;
    hRow.eachCell((c) => {
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF166534' } };
      c.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
    });
    safeRows.forEach((r, idx) => {
      const row = ws.addRow(headers.map((h) => r[h] ?? ''));
      if (idx % 2 === 1) {
        row.eachCell((c) => {
          c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF4F9F5' } };
        });
      }
    });
    ws.columns = headers.map((h) => {
      let maxLen = h.length + 4;
      safeRows.slice(0, 60).forEach((r) => {
        const len = String(r[h] ?? '').length;
        if (len + 3 > maxLen) maxLen = len + 3;
      });
      return { width: Math.min(Math.max(maxLen, 12), 40) };
    });
    ws.views = [{ state: 'frozen', ySplit: 1 }];
  };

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
    'Leads Collected',
    leads.map((l) => ({
      EventName: l.eventName || '',
      Date: l.leadDate || '',
      VisitorName: l.leadName || '',
      Phone: l.contactInfo || l.mobileMasked || '',
      Type: l.leadType || '',
      InterestedIn: l.interestedProducts || '',
      Notes: l.notes || '',
      RecordedBy: l.recordedByName || '',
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

  const out = await wb.xlsx.writeBuffer();
  return Buffer.from(out as ArrayBuffer);
}
