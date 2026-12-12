import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  BtlEvent,
  BtlRecceItem,
  DbUser,
  FinanceAccessGrantItem,
  MemberTier,
  RecceApprovalStatus,
  RecceCategory,
  RecceCommercialStatus,
  RecceCommunityCategory,
  RecceLocationSource,
  ReccePaymentDetails,
  RecceStallPlacement,
  RecceStatus,
} from '../types';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import {
  createEventFs,
  isBootstrapEmail,
  isUserFullTimerOrLeader,
  logAuditFs,
  withExponentialBackoff,
} from './firestoreStore';

function toIso(val: unknown): string {
  if (!val) return new Date().toISOString();
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'object' && val !== null && 'seconds' in val) {
    return new Date(Number((val as any).seconds) * 1000).toISOString();
  }
  return String(val);
}

function trunc(val: unknown, maxLen: number): string {
  return String(val ?? '').trim().slice(0, maxLen);
}

function truncOpt(val: unknown, maxLen: number): string | null {
  const clean = String(val ?? '').trim().slice(0, maxLen);
  return clean ? clean : null;
}

function makeRecceId(): string {
  return `rec_${doc(collection(db, 'btl_recces')).id}`;
}

function clampLat(v: number): number {
  return Math.max(-90, Math.min(90, Number(v) || 0));
}

function clampLng(v: number): number {
  return Math.max(-180, Math.min(180, Number(v) || 0));
}

function normalizeNonNegNum(v: unknown, max = 10000000): number | null {
  if (v === '' || v === null || v === undefined) return null;
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  return Math.max(0, Math.min(max, n));
}

function requireAuthUid(): string {
  const u = auth.currentUser;
  if (!u) throw new Error('Authentication required. Please sign in.');
  return u.uid;
}

async function getTeamUidsForRecce(currentUid: string): Promise<string[]> {
  try {
    const snap = await getDocs(query(collection(db, 'team_directory'), where('isActive', '==', true)));
    const uids = new Set<string>([currentUid]);
    for (const d of snap.docs) {
      if (uids.size >= 24) break;
      const data = d.data();
      if (data.memberTier === 'Full-Timer' || (data.roleName && data.roleName !== 'Team Member')) {
        uids.add(d.id);
      }
    }
    return Array.from(uids);
  } catch {
    return [currentUid];
  }
}

export function isUserLeadershipOrAdmin(user: DbUser | null | undefined): boolean {
  if (!user) return false;
  return (
    isBootstrapEmail(user.email) ||
    user.roleName === 'Leadership Team'
  );
}

export async function canUserAccessRecceFinance(user: DbUser | null | undefined): Promise<boolean> {
  if (!user) return false;
  if (isUserLeadershipOrAdmin(user)) return true;
  const uid = auth.currentUser?.uid || user.uid;
  if (!uid) return false;
  try {
    const snap = await getDoc(doc(db, 'finance_access', uid));
    return snap.exists() && snap.data()?.isActive === true;
  } catch {
    return false;
  }
}

function mapRecceDoc(id: string, d: any): BtlRecceItem {
  return {
    id,
    recceCode: String(d.recceCode || id),
    category: (d.category as RecceCategory) || 'Community',
    locationName: String(d.locationName || ''),
    fmNumber: d.fmNumber ?? null,
    branchName: d.branchName ?? null,
    contactPersonName: String(d.contactPersonName || ''),
    contactNumber: d.contactNumber ?? null,
    fullAddress: String(d.fullAddress || ''),
    area: String(d.area || ''),
    city: String(d.city || ''),
    pinCode: d.pinCode ?? null,
    latitude: Number(d.latitude || 0),
    longitude: Number(d.longitude || 0),
    googlePlaceId: d.googlePlaceId ?? null,
    gpsAccuracyMeters:
      d.gpsAccuracyMeters !== undefined && d.gpsAccuracyMeters !== null
        ? Number(d.gpsAccuracyMeters)
        : null,
    locationCapturedAt: d.locationCapturedAt ?? null,
    locationSource: (d.locationSource as RecceLocationSource) || 'MANUAL_PIN',
    recceDate: String(d.recceDate || ''),
    conductedByUid: String(d.conductedByUid || d.createdBy || ''),
    conductedByName: String(d.conductedByName || ''),
    conductedByTier: (d.conductedByTier as MemberTier) || 'Full-Timer',
    assignedExecutiveName: d.assignedExecutiveName ?? null,
    recceStatus: (d.recceStatus as RecceStatus) || 'Submitted',
    approvalStatus: (d.approvalStatus as RecceApprovalStatus) || 'PENDING',
    approvalNotes: d.approvalNotes ?? null,
    approvedByUid: d.approvedByUid ?? null,
    approvedByName: d.approvedByName ?? null,
    approvedAtIso: d.approvedAtIso ?? null,
    convertedEventId: d.convertedEventId ?? null,
    totalFlats: d.totalFlats !== undefined && d.totalFlats !== null ? Number(d.totalFlats) : null,
    occupiedFlats: d.occupiedFlats !== undefined && d.occupiedFlats !== null ? Number(d.occupiedFlats) : null,
    vacantFlats: d.vacantFlats !== undefined && d.vacantFlats !== null ? Number(d.vacantFlats) : null,
    occupancyPercent:
      d.occupancyPercent !== undefined && d.occupancyPercent !== null ? Number(d.occupancyPercent) : null,
    estimatedPopulation:
      d.estimatedPopulation !== undefined && d.estimatedPopulation !== null
        ? Number(d.estimatedPopulation)
        : null,
    towersCount: d.towersCount !== undefined && d.towersCount !== null ? Number(d.towersCount) : null,
    communityCategory: (d.communityCategory as RecceCommunityCategory) ?? null,
    existingMarketingActivities: d.existingMarketingActivities ?? null,
    permissionStatus: d.permissionStatus ?? null,
    estimatedDailyFootfall:
      d.estimatedDailyFootfall !== undefined && d.estimatedDailyFootfall !== null
        ? Number(d.estimatedDailyFootfall)
        : null,
    membershipEstimate:
      d.membershipEstimate !== undefined && d.membershipEstimate !== null
        ? Number(d.membershipEstimate)
        : null,
    storeType: d.storeType ?? null,
    stallSpaceAvailable: Boolean(d.stallSpaceAvailable),
    proposedStallLocation: d.proposedStallLocation ?? null,
    stallSpaceAvailability: d.stallSpaceAvailability ?? null,
    stallLengthFt: d.stallLengthFt ?? null,
    stallWidthFt: d.stallWidthFt ?? null,
    stallDimensionsText: d.stallDimensionsText ?? null,
    stallPlacement: (d.stallPlacement as RecceStallPlacement) ?? null,
    brandingPermission: Boolean(d.brandingPermission),
    canopyPermission: Boolean(d.canopyPermission),
    promotionalActivityPermission: Boolean(d.promotionalActivityPermission),
    productDisplayPermission: Boolean(d.productDisplayPermission),
    samplingPermission: Boolean(d.samplingPermission),
    electricityAvailable: Boolean(d.electricityAvailable),
    electricityProvidedByCommunity: Boolean(d.electricityProvidedByCommunity),
    powerSocketNearStall: Boolean(d.powerSocketNearStall),
    additionalElectricityCharges: d.additionalElectricityCharges ?? null,
    waterAvailability: Boolean(d.waterAvailability),
    rainProtection: Boolean(d.rainProtection),
    parkingAvailability: Boolean(d.parkingAvailability),
    otherFacilities: d.otherFacilities ?? null,
    commercialStatus: (d.commercialStatus as RecceCommercialStatus) ?? null,
    stallRentalCharges:
      d.stallRentalCharges !== undefined && d.stallRentalCharges !== null
        ? Number(d.stallRentalCharges)
        : null,
    securityDeposit:
      d.securityDeposit !== undefined && d.securityDeposit !== null
        ? Number(d.securityDeposit)
        : null,
    paymentFrequency: d.paymentFrequency ?? null,
    paymentMode: d.paymentMode ?? null,
    paymentTermsSummary: d.paymentTermsSummary ?? null,
    hasRestrictedBankDetails: Boolean(d.hasRestrictedBankDetails),
    photoUrls: Array.isArray(d.photoUrls) ? d.photoUrls.map(String) : [],
    photoDriveLinks: Array.isArray(d.photoDriveLinks) ? d.photoDriveLinks.map(String) : [],
    remarks: d.remarks ?? null,
    isDemo: Boolean(d.isDemo),
    createdBy: String(d.createdBy || ''),
    authorizedUids: Array.isArray(d.authorizedUids) ? d.authorizedUids : [],
    createdAt: toIso(d.createdAt),
    updatedAt: toIso(d.updatedAt),
  };
}

function buildRecceScopeQuery(currentUser?: DbUser | null) {
  const uid = requireAuthUid();
  const isBootstrap = isBootstrapEmail(auth.currentUser?.email || currentUser?.email);
  const canReadAll = isBootstrap || (currentUser ? isUserFullTimerOrLeader(currentUser) : false);
  return canReadAll
    ? collection(db, 'btl_recces')
    : query(collection(db, 'btl_recces'), where('conductedByUid', '==', uid));
}

export async function listBtlReccesFs(currentUser?: DbUser | null): Promise<BtlRecceItem[]> {
  requireAuthUid();
  try {
    const snap = await getDocs(buildRecceScopeQuery(currentUser));
    return snap.docs
      .map((d) => mapRecceDoc(d.id, d.data()))
      .sort((a, b) => (b.recceDate || '').localeCompare(a.recceDate || '') || b.createdAt.localeCompare(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'btl_recces');
  }
}

export function subscribeBtlReccesFs(
  currentUser: DbUser,
  onData: (items: BtlRecceItem[]) => void,
  onError?: (err: Error) => void
): () => void {
  requireAuthUid();
  return onSnapshot(
    buildRecceScopeQuery(currentUser),
    (snap) => {
      const rows = snap.docs
        .map((d) => mapRecceDoc(d.id, d.data()))
        .sort(
          (a, b) =>
            (b.recceDate || '').localeCompare(a.recceDate || '') ||
            b.createdAt.localeCompare(a.createdAt)
        );
      onData(rows);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, 'btl_recces');
      } catch (wrapped: any) {
        onError?.(wrapped);
      }
    }
  );
}

export interface BtlRecceFormPayload {
  category: RecceCategory;
  locationName: string;
  fmNumber?: string | null;
  branchName?: string | null;
  contactPersonName: string;
  contactNumber?: string | null;
  fullAddress: string;
  area: string;
  city: string;
  pinCode?: string | null;
  latitude: number;
  longitude: number;
  googlePlaceId?: string | null;
  gpsAccuracyMeters?: number | null;
  locationCapturedAt?: string | null;
  locationSource: RecceLocationSource;
  recceDate: string;
  assignedExecutiveName?: string | null;
  recceStatus?: RecceStatus;
  // Community
  totalFlats?: number | null;
  occupiedFlats?: number | null;
  estimatedPopulation?: number | null;
  towersCount?: number | null;
  communityCategory?: RecceCommunityCategory | null;
  existingMarketingActivities?: string | null;
  permissionStatus?: string | null;
  // Gym / Retail
  estimatedDailyFootfall?: number | null;
  membershipEstimate?: number | null;
  storeType?: string | null;
  // Stall & Space
  stallSpaceAvailable: boolean;
  proposedStallLocation?: string | null;
  stallSpaceAvailability?: string | null;
  stallLengthFt?: string | null;
  stallWidthFt?: string | null;
  stallDimensionsText?: string | null;
  stallPlacement?: RecceStallPlacement | null;
  brandingPermission: boolean;
  canopyPermission?: boolean;
  promotionalActivityPermission?: boolean;
  productDisplayPermission?: boolean;
  samplingPermission?: boolean;
  // Facilities
  electricityAvailable: boolean;
  electricityProvidedByCommunity?: boolean;
  powerSocketNearStall?: boolean;
  additionalElectricityCharges?: string | null;
  waterAvailability?: boolean;
  rainProtection?: boolean;
  parkingAvailability?: boolean;
  otherFacilities?: string | null;
  // Commercial Summary (non-bank)
  commercialStatus?: RecceCommercialStatus | null;
  stallRentalCharges?: number | null;
  securityDeposit?: number | null;
  paymentFrequency?: string | null;
  paymentMode?: string | null;
  paymentTermsSummary?: string | null;
  // Photos & Notes
  photoUrls?: string[];
  photoDriveLinks?: string[];
  remarks?: string | null;
}

function hasAnyPaymentField(payment?: ReccePaymentDetails | null): boolean {
  if (!payment) return false;
  return Boolean(
    payment.accountHolderName?.trim() ||
      payment.bankName?.trim() ||
      payment.accountNumber?.trim() ||
      payment.ifscCode?.trim() ||
      payment.upiId?.trim() ||
      payment.gstDetails?.trim() ||
      payment.paymentTerms?.trim() ||
      payment.paymentDueDate?.trim()
  );
}

function buildCommunityMetrics(payload: BtlRecceFormPayload) {
  if (payload.category !== 'Community') {
    return {
      totalFlats: null,
      occupiedFlats: null,
      vacantFlats: null,
      occupancyPercent: null,
    };
  }
  const total = normalizeNonNegNum(payload.totalFlats, 500000);
  const occupied = normalizeNonNegNum(payload.occupiedFlats, 500000);
  if (total !== null && occupied !== null && occupied > total) {
    throw new Error('Occupied flats cannot exceed total flats.');
  }
  const vacant = total !== null && occupied !== null ? Math.max(0, total - occupied) : null;
  const occupancyPct =
    total !== null && total > 0 && occupied !== null
      ? Math.min(100, Number(((occupied / total) * 100).toFixed(1)))
      : total === 0
      ? 0
      : null;
  return {
    totalFlats: total,
    occupiedFlats: occupied,
    vacantFlats: vacant,
    occupancyPercent: occupancyPct,
  };
}

export async function createBtlRecceFs(
  currentUser: DbUser,
  payload: BtlRecceFormPayload,
  paymentDetails?: ReccePaymentDetails | null
): Promise<BtlRecceItem> {
  const uid = requireAuthUid();
  const recceId = makeRecceId();
  const year = String(payload.recceDate || new Date().toISOString().slice(0, 10)).slice(0, 4) || '2026';
  const randHex = Math.floor(1000 + Math.random() * 9000).toString(16).toUpperCase();
  const recceCode = `SF-REC-${year}-${randHex}`;

  const authorizedUids = await getTeamUidsForRecce(uid);
  const fullTimer = isUserFullTimerOrLeader(currentUser);
  const conductedByTier: MemberTier = fullTimer ? 'Full-Timer' : 'Intern';

  const metrics = buildCommunityMetrics(payload);
  const hasBank = hasAnyPaymentField(paymentDetails);

  // Non-Full-Timers always start as PENDING; Full-Timers default to Submitted/PENDING unless Draft
  const requestedStatus: RecceStatus = payload.recceStatus === 'Draft' ? 'Draft' : 'Submitted';
  const approvalStatus: RecceApprovalStatus = 'PENDING';

  const photoUrls = (payload.photoUrls || []).slice(0, 15).map((u) => trunc(u, 500)).filter(Boolean);
  const photoDriveLinks = (payload.photoDriveLinks || [])
    .slice(0, 15)
    .map((u) => trunc(u, 600))
    .filter(Boolean);

  const recceDoc = {
    recceCode,
    category: payload.category,
    locationName: trunc(payload.locationName, 200),
    fmNumber: truncOpt(payload.fmNumber, 64),
    branchName: truncOpt(payload.branchName, 160),
    contactPersonName: trunc(payload.contactPersonName, 120),
    contactNumber: truncOpt(payload.contactNumber, 40),
    fullAddress: trunc(payload.fullAddress, 500),
    area: trunc(payload.area, 160),
    city: trunc(payload.city, 120),
    pinCode: truncOpt(payload.pinCode, 20),
    latitude: clampLat(payload.latitude),
    longitude: clampLng(payload.longitude),
    googlePlaceId: truncOpt(payload.googlePlaceId, 200),
    gpsAccuracyMeters: normalizeNonNegNum(payload.gpsAccuracyMeters, 100000),
    locationCapturedAt: truncOpt(payload.locationCapturedAt, 60),
    locationSource: payload.locationSource || 'MANUAL_PIN',
    recceDate: trunc(payload.recceDate, 20),
    conductedByUid: uid,
    conductedByName: trunc(currentUser.name || auth.currentUser?.displayName || 'Field Executive', 120),
    conductedByTier,
    assignedExecutiveName: truncOpt(payload.assignedExecutiveName, 120),
    recceStatus: requestedStatus,
    approvalStatus,
    approvalNotes: null,
    approvedByUid: null,
    approvedByName: null,
    approvedAtIso: null,
    convertedEventId: null,
    ...metrics,
    estimatedPopulation: normalizeNonNegNum(payload.estimatedPopulation, 5000000),
    towersCount: normalizeNonNegNum(payload.towersCount, 1000),
    communityCategory: payload.communityCategory || null,
    existingMarketingActivities: truncOpt(payload.existingMarketingActivities, 1000),
    permissionStatus: truncOpt(payload.permissionStatus, 80),
    estimatedDailyFootfall: normalizeNonNegNum(payload.estimatedDailyFootfall, 1000000),
    membershipEstimate: normalizeNonNegNum(payload.membershipEstimate, 1000000),
    storeType: truncOpt(payload.storeType, 120),
    stallSpaceAvailable: Boolean(payload.stallSpaceAvailable),
    proposedStallLocation: truncOpt(payload.proposedStallLocation, 200),
    stallSpaceAvailability: truncOpt(payload.stallSpaceAvailability, 120),
    stallLengthFt: truncOpt(payload.stallLengthFt, 40),
    stallWidthFt: truncOpt(payload.stallWidthFt, 40),
    stallDimensionsText: truncOpt(payload.stallDimensionsText, 120),
    stallPlacement: payload.stallPlacement || null,
    brandingPermission: Boolean(payload.brandingPermission),
    canopyPermission: Boolean(payload.canopyPermission),
    promotionalActivityPermission: Boolean(payload.promotionalActivityPermission),
    productDisplayPermission: Boolean(payload.productDisplayPermission),
    samplingPermission: Boolean(payload.samplingPermission),
    electricityAvailable: Boolean(payload.electricityAvailable),
    electricityProvidedByCommunity: Boolean(payload.electricityProvidedByCommunity),
    powerSocketNearStall: Boolean(payload.powerSocketNearStall),
    additionalElectricityCharges: truncOpt(payload.additionalElectricityCharges, 200),
    waterAvailability: Boolean(payload.waterAvailability),
    rainProtection: Boolean(payload.rainProtection),
    parkingAvailability: Boolean(payload.parkingAvailability),
    otherFacilities: truncOpt(payload.otherFacilities, 500),
    commercialStatus: payload.commercialStatus || null,
    stallRentalCharges: normalizeNonNegNum(payload.stallRentalCharges, 10000000),
    securityDeposit: normalizeNonNegNum(payload.securityDeposit, 10000000),
    paymentFrequency: truncOpt(payload.paymentFrequency, 80),
    paymentMode: truncOpt(payload.paymentMode, 80),
    paymentTermsSummary: truncOpt(payload.paymentTermsSummary, 300),
    hasRestrictedBankDetails: false,
    photoUrls,
    photoDriveLinks,
    remarks: truncOpt(payload.remarks, 2000),
    isDemo: false,
    createdBy: uid,
    authorizedUids,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await withExponentialBackoff(
      async () => {
        await setDoc(doc(db, 'btl_recces', recceId), recceDoc);
      },
      {
        maxRetries: 2,
        onRetry: () => {
          auth.currentUser?.getIdToken(true).catch(() => {});
        },
      }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `btl_recces/${recceId}`);
  }

  let savedBankDetails = false;
  if (hasBank && paymentDetails) {
    try {
      await setDoc(doc(db, 'btl_recces', recceId, 'restricted_payment', 'bank_details'), {
        ownerUid: uid,
        accountHolderName: truncOpt(paymentDetails.accountHolderName, 160),
        bankName: truncOpt(paymentDetails.bankName, 160),
        accountNumber: truncOpt(paymentDetails.accountNumber, 64),
        ifscCode: truncOpt(paymentDetails.ifscCode?.toUpperCase(), 32),
        upiId: truncOpt(paymentDetails.upiId, 120),
        gstDetails: truncOpt(paymentDetails.gstDetails?.toUpperCase(), 120),
        paymentTerms: truncOpt(paymentDetails.paymentTerms, 500),
        paymentDueDate: truncOpt(paymentDetails.paymentDueDate, 40),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await updateDoc(doc(db, 'btl_recces', recceId), {
        hasRestrictedBankDetails: true,
        updatedAt: serverTimestamp(),
      });
      savedBankDetails = true;
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `btl_recces/${recceId}/restricted_payment/bank_details`);
    }
  }

  await logAuditFs(currentUser, 'CREATE_BTL_RECCE', 'btl_recce', recceId, {
    recceCode,
    category: payload.category,
    locationName: recceDoc.locationName,
    city: recceDoc.city,
    hasRestrictedBankDetails: savedBankDetails,
  });

  const nowIso = new Date().toISOString();
  return mapRecceDoc(recceId, {
    ...recceDoc,
    hasRestrictedBankDetails: savedBankDetails,
    createdAt: nowIso,
    updatedAt: nowIso,
  });
}

export async function updateBtlRecceFs(
  currentUser: DbUser,
  existingRecce: BtlRecceItem,
  payload: BtlRecceFormPayload,
  paymentDetails?: ReccePaymentDetails | null,
  canEditRestrictedPayment = false
): Promise<void> {
  const uid = requireAuthUid();
  const metrics = buildCommunityMetrics(payload);
  const fullTimer = isUserFullTimerOrLeader(currentUser);
  const hasBankInput = canEditRestrictedPayment && hasAnyPaymentField(paymentDetails);

  const photoUrls = (payload.photoUrls || []).slice(0, 15).map((u) => trunc(u, 500)).filter(Boolean);
  const photoDriveLinks = (payload.photoDriveLinks || [])
    .slice(0, 15)
    .map((u) => trunc(u, 600))
    .filter(Boolean);

  const nextRecceStatus: RecceStatus =
    !fullTimer && payload.recceStatus !== 'Draft'
      ? 'Submitted'
      : payload.recceStatus || existingRecce.recceStatus;
  const nextApprovalStatus: RecceApprovalStatus = fullTimer
    ? existingRecce.approvalStatus
    : 'PENDING';

  const updatePayload = {
    category: payload.category,
    locationName: trunc(payload.locationName, 200),
    fmNumber: truncOpt(payload.fmNumber, 64),
    branchName: truncOpt(payload.branchName, 160),
    contactPersonName: trunc(payload.contactPersonName, 120),
    contactNumber: truncOpt(payload.contactNumber, 40),
    fullAddress: trunc(payload.fullAddress, 500),
    area: trunc(payload.area, 160),
    city: trunc(payload.city, 120),
    pinCode: truncOpt(payload.pinCode, 20),
    latitude: clampLat(payload.latitude),
    longitude: clampLng(payload.longitude),
    googlePlaceId: truncOpt(payload.googlePlaceId, 200),
    gpsAccuracyMeters: normalizeNonNegNum(payload.gpsAccuracyMeters, 100000),
    locationCapturedAt: truncOpt(payload.locationCapturedAt, 60),
    locationSource: payload.locationSource || existingRecce.locationSource,
    recceDate: trunc(payload.recceDate, 20),
    assignedExecutiveName: truncOpt(payload.assignedExecutiveName, 120),
    recceStatus: nextRecceStatus,
    approvalStatus: nextApprovalStatus,
    ...metrics,
    estimatedPopulation: normalizeNonNegNum(payload.estimatedPopulation, 5000000),
    towersCount: normalizeNonNegNum(payload.towersCount, 1000),
    communityCategory: payload.communityCategory || null,
    existingMarketingActivities: truncOpt(payload.existingMarketingActivities, 1000),
    permissionStatus: truncOpt(payload.permissionStatus, 80),
    estimatedDailyFootfall: normalizeNonNegNum(payload.estimatedDailyFootfall, 1000000),
    membershipEstimate: normalizeNonNegNum(payload.membershipEstimate, 1000000),
    storeType: truncOpt(payload.storeType, 120),
    stallSpaceAvailable: Boolean(payload.stallSpaceAvailable),
    proposedStallLocation: truncOpt(payload.proposedStallLocation, 200),
    stallSpaceAvailability: truncOpt(payload.stallSpaceAvailability, 120),
    stallLengthFt: truncOpt(payload.stallLengthFt, 40),
    stallWidthFt: truncOpt(payload.stallWidthFt, 40),
    stallDimensionsText: truncOpt(payload.stallDimensionsText, 120),
    stallPlacement: payload.stallPlacement || null,
    brandingPermission: Boolean(payload.brandingPermission),
    canopyPermission: Boolean(payload.canopyPermission),
    promotionalActivityPermission: Boolean(payload.promotionalActivityPermission),
    productDisplayPermission: Boolean(payload.productDisplayPermission),
    samplingPermission: Boolean(payload.samplingPermission),
    electricityAvailable: Boolean(payload.electricityAvailable),
    electricityProvidedByCommunity: Boolean(payload.electricityProvidedByCommunity),
    powerSocketNearStall: Boolean(payload.powerSocketNearStall),
    additionalElectricityCharges: truncOpt(payload.additionalElectricityCharges, 200),
    waterAvailability: Boolean(payload.waterAvailability),
    rainProtection: Boolean(payload.rainProtection),
    parkingAvailability: Boolean(payload.parkingAvailability),
    otherFacilities: truncOpt(payload.otherFacilities, 500),
    commercialStatus: payload.commercialStatus || null,
    stallRentalCharges: normalizeNonNegNum(payload.stallRentalCharges, 10000000),
    securityDeposit: normalizeNonNegNum(payload.securityDeposit, 10000000),
    paymentFrequency: truncOpt(payload.paymentFrequency, 80),
    paymentMode: truncOpt(payload.paymentMode, 80),
    paymentTermsSummary: truncOpt(payload.paymentTermsSummary, 300),
    hasRestrictedBankDetails: existingRecce.hasRestrictedBankDetails || hasBankInput,
    photoUrls,
    photoDriveLinks,
    remarks: truncOpt(payload.remarks, 2000),
    updatedAt: serverTimestamp(),
  };

  try {
    await updateDoc(doc(db, 'btl_recces', existingRecce.id), updatePayload);
    if (canEditRestrictedPayment && paymentDetails && hasAnyPaymentField(paymentDetails)) {
      await saveReccePaymentDetailsFs(currentUser, existingRecce.id, paymentDetails);
    } else if (
      !canEditRestrictedPayment &&
      !existingRecce.hasRestrictedBankDetails &&
      hasAnyPaymentField(paymentDetails)
    ) {
      // Allow creator/editor to create bank_details once when none existed before
      await setDoc(doc(db, 'btl_recces', existingRecce.id, 'restricted_payment', 'bank_details'), {
        ownerUid: uid,
        accountHolderName: truncOpt(paymentDetails?.accountHolderName, 160),
        bankName: truncOpt(paymentDetails?.bankName, 160),
        accountNumber: truncOpt(paymentDetails?.accountNumber, 64),
        ifscCode: truncOpt(paymentDetails?.ifscCode?.toUpperCase(), 32),
        upiId: truncOpt(paymentDetails?.upiId, 120),
        gstDetails: truncOpt(paymentDetails?.gstDetails?.toUpperCase(), 120),
        paymentTerms: truncOpt(paymentDetails?.paymentTerms, 500),
        paymentDueDate: truncOpt(paymentDetails?.paymentDueDate, 40),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await updateDoc(doc(db, 'btl_recces', existingRecce.id), {
        hasRestrictedBankDetails: true,
        updatedAt: serverTimestamp(),
      });
    }

    await logAuditFs(currentUser, 'UPDATE_BTL_RECCE', 'btl_recce', existingRecce.id, {
      recceCode: existingRecce.recceCode,
      locationName: updatePayload.locationName,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `btl_recces/${existingRecce.id}`);
  }
}

export async function reviewBtlRecceApprovalFs(
  currentUser: DbUser,
  recce: BtlRecceItem,
  decision: 'APPROVED' | 'CHANGES_REQUESTED' | 'REJECTED',
  approvalNotes?: string
): Promise<void> {
  const uid = requireAuthUid();
  if (!isUserFullTimerOrLeader(currentUser)) {
    throw new Error('Only Marketing Executives, Team Leaders, or Leadership can approve or reject recces.');
  }

  const nextRecceStatus: RecceStatus =
    decision === 'APPROVED'
      ? 'Approved'
      : decision === 'CHANGES_REQUESTED'
      ? 'Changes Requested'
      : 'Rejected';

  try {
    await updateDoc(doc(db, 'btl_recces', recce.id), {
      approvalStatus: decision,
      recceStatus: nextRecceStatus,
      approvalNotes: truncOpt(approvalNotes, 1000),
      approvedByUid: uid,
      approvedByName: trunc(currentUser.name, 120),
      approvedAtIso: new Date().toISOString(),
      updatedAt: serverTimestamp(),
    });

    await logAuditFs(currentUser, 'REVIEW_BTL_RECCE', 'btl_recce', recce.id, {
      recceCode: recce.recceCode,
      decision,
      locationName: recce.locationName,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `btl_recces/${recce.id}`);
  }
}

export async function deleteBtlRecceFs(currentUser: DbUser, recce: BtlRecceItem): Promise<void> {
  requireAuthUid();
  try {
    if (recce.hasRestrictedBankDetails) {
      await deleteDoc(doc(db, 'btl_recces', recce.id, 'restricted_payment', 'bank_details')).catch(
        () => {}
      );
    }
    await deleteDoc(doc(db, 'btl_recces', recce.id));
    await logAuditFs(currentUser, 'DELETE_BTL_RECCE', 'btl_recce', recce.id, {
      recceCode: recce.recceCode,
      locationName: recce.locationName,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `btl_recces/${recce.id}`);
  }
}

export async function convertRecceToEventFs(
  currentUser: DbUser,
  recce: BtlRecceItem,
  opts: {
    eventDate: string;
    endDate?: string;
    startTime?: string;
    endTime?: string;
    teamLeaderName?: string;
  }
): Promise<BtlEvent> {
  if (!isUserFullTimerOrLeader(currentUser)) {
    throw new Error('Only Marketing Executives or Team Leaders can convert an approved recce into an event.');
  }
  const eventCategory =
    recce.category === 'Community'
      ? 'Community Activation'
      : recce.category === 'Gym'
      ? 'Gym Activation'
      : 'Retail Store Activation';

  const created = await createEventFs(currentUser, {
    name: `${recce.locationName} BTL Activation`,
    fmNumber: recce.fmNumber || undefined,
    category: eventCategory,
    eventDate: opts.eventDate,
    endDate: opts.endDate,
    startTime: opts.startTime || '06:30',
    endTime: opts.endTime || '10:30',
    location: `${recce.area}, ${recce.city}`,
    venueName: recce.locationName,
    targetAudience:
      recce.category === 'Community'
        ? `${recce.occupiedFlats ?? recce.totalFlats ?? ''} flats · ${recce.communityCategory || 'Residential'} community`
        : recce.category === 'Gym'
        ? `Fitness enthusiasts · Est. ${recce.estimatedDailyFootfall || 0} daily footfall`
        : `${recce.storeType || 'Retail'} shoppers · Est. ${recce.estimatedDailyFootfall || 0} daily footfall`,
    teamLeaderName: opts.teamLeaderName || recce.assignedExecutiveName || currentUser.name,
    pocName: opts.teamLeaderName || recce.assignedExecutiveName || currentUser.name,
    eventBudget: recce.stallRentalCharges || 0,
    objectives: `Converted from approved recce ${recce.recceCode}. Stall placement: ${recce.stallPlacement || 'Standard'}.`,
    description: `${recce.fullAddress}${recce.remarks ? `\n\nRecce Remarks: ${recce.remarks}` : ''}`,
    status: 'PLANNED',
  });

  await updateDoc(doc(db, 'btl_recces', recce.id), {
    convertedEventId: created.id,
    updatedAt: serverTimestamp(),
  });

  await logAuditFs(currentUser, 'CONVERT_RECCE_TO_EVENT', 'btl_recce', recce.id, {
    recceCode: recce.recceCode,
    eventId: created.id,
    eventCode: created.eventCode,
  });

  return created;
}

// ---------------- RESTRICTED FINANCE & BANKING VAULT ----------------

export async function getReccePaymentDetailsFs(
  recceId: string
): Promise<ReccePaymentDetails | null> {
  requireAuthUid();
  try {
    const snap = await getDoc(doc(db, 'btl_recces', recceId, 'restricted_payment', 'bank_details'));
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      ownerUid: d.ownerUid,
      accountHolderName: d.accountHolderName ?? null,
      bankName: d.bankName ?? null,
      accountNumber: d.accountNumber ?? null,
      ifscCode: d.ifscCode ?? null,
      upiId: d.upiId ?? null,
      gstDetails: d.gstDetails ?? null,
      paymentTerms: d.paymentTerms ?? null,
      paymentDueDate: d.paymentDueDate ?? null,
      createdAt: toIso(d.createdAt),
      updatedAt: toIso(d.updatedAt),
    };
  } catch (err: any) {
    if (String(err?.code || '').includes('permission-denied')) {
      throw new Error('Restricted Access: Only authorized Management & Finance users can view banking details.');
    }
    handleFirestoreError(err, OperationType.GET, `btl_recces/${recceId}/restricted_payment/bank_details`);
  }
}

export async function saveReccePaymentDetailsFs(
  currentUser: DbUser,
  recceId: string,
  payment: ReccePaymentDetails
): Promise<void> {
  const uid = requireAuthUid();
  const ref = doc(db, 'btl_recces', recceId, 'restricted_payment', 'bank_details');
  try {
    const existing = await getDoc(ref).catch(() => null);
    if (existing && existing.exists()) {
      await updateDoc(ref, {
        accountHolderName: truncOpt(payment.accountHolderName, 160),
        bankName: truncOpt(payment.bankName, 160),
        accountNumber: truncOpt(payment.accountNumber, 64),
        ifscCode: truncOpt(payment.ifscCode?.toUpperCase(), 32),
        upiId: truncOpt(payment.upiId, 120),
        gstDetails: truncOpt(payment.gstDetails?.toUpperCase(), 120),
        paymentTerms: truncOpt(payment.paymentTerms, 500),
        paymentDueDate: truncOpt(payment.paymentDueDate, 40),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ownerUid: uid,
        accountHolderName: truncOpt(payment.accountHolderName, 160),
        bankName: truncOpt(payment.bankName, 160),
        accountNumber: truncOpt(payment.accountNumber, 64),
        ifscCode: truncOpt(payment.ifscCode?.toUpperCase(), 32),
        upiId: truncOpt(payment.upiId, 120),
        gstDetails: truncOpt(payment.gstDetails?.toUpperCase(), 120),
        paymentTerms: truncOpt(payment.paymentTerms, 500),
        paymentDueDate: truncOpt(payment.paymentDueDate, 40),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await updateDoc(doc(db, 'btl_recces', recceId), {
      hasRestrictedBankDetails: true,
      updatedAt: serverTimestamp(),
    });
    await logAuditFs(currentUser, 'UPSERT_RECCE_PAYMENT_DETAILS', 'btl_recce', recceId, {
      updatedBy: currentUser.name,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `btl_recces/${recceId}/restricted_payment/bank_details`);
  }
}

export interface FinancePaymentExportRow {
  'Recce Code': string;
  Category: string;
  'Location Name': string;
  City: string;
  Area: string;
  'Approval Status': string;
  'Commercial Status': string;
  'Rental Charges (INR)': number | string;
  'Security Deposit (INR)': number | string;
  'Payment Frequency': string;
  'Payment Mode': string;
  'Account Holder Name': string;
  'Bank Name': string;
  'Account Number': string;
  'IFSC Code': string;
  'UPI ID': string;
  'GST Details': string;
  'Payment Terms': string;
  'Payment Due Date': string;
}

export async function listFinanceExportRowsFs(
  currentUser: DbUser,
  recces: BtlRecceItem[]
): Promise<FinancePaymentExportRow[]> {
  const allowed = await canUserAccessRecceFinance(currentUser);
  if (!allowed) {
    throw new Error('Unauthorized: Finance banking export is restricted to authorized Management & Finance users.');
  }

  const rows: FinancePaymentExportRow[] = [];
  const CHUNK = 15;
  for (let i = 0; i < recces.length; i += CHUNK) {
    const slice = recces.slice(i, i + CHUNK);
    const detailsList = await Promise.all(
      slice.map(async (r) => {
        if (!r.hasRestrictedBankDetails) return null;
        return await getReccePaymentDetailsFs(r.id).catch(() => null);
      })
    );
    slice.forEach((r, idx) => {
      const bank = detailsList[idx];
      rows.push({
        'Recce Code': r.recceCode,
        Category: r.category,
        'Location Name': r.locationName,
        City: r.city,
        Area: r.area,
        'Approval Status': r.approvalStatus,
        'Commercial Status': r.commercialStatus || '',
        'Rental Charges (INR)': r.stallRentalCharges ?? '',
        'Security Deposit (INR)': r.securityDeposit ?? '',
        'Payment Frequency': r.paymentFrequency || '',
        'Payment Mode': r.paymentMode || '',
        'Account Holder Name': bank?.accountHolderName || '',
        'Bank Name': bank?.bankName || '',
        'Account Number': bank?.accountNumber || '',
        'IFSC Code': bank?.ifscCode || '',
        'UPI ID': bank?.upiId || '',
        'GST Details': bank?.gstDetails || '',
        'Payment Terms': bank?.paymentTerms || r.paymentTermsSummary || '',
        'Payment Due Date': bank?.paymentDueDate || '',
      });
    });
  }

  await logAuditFs(currentUser, 'EXPORT_RECCE_FINANCE_DATA', 'btl_recce', 'finance_export', {
    recordCount: rows.length,
  });

  return rows;
}

export async function listFinanceAccessGrantsFs(): Promise<FinanceAccessGrantItem[]> {
  requireAuthUid();
  try {
    const snap = await getDocs(collection(db, 'finance_access'));
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        uid: String(data.uid || d.id),
        email: String(data.email || ''),
        name: data.name ?? null,
        isActive: Boolean(data.isActive),
        grantedBy: String(data.grantedBy || ''),
        createdAt: toIso(data.createdAt),
        updatedAt: toIso(data.updatedAt),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'finance_access');
  }
}

export async function setFinanceAccessGrantFs(
  currentUser: DbUser,
  target: { uid: string; email: string; name?: string | null },
  enabled: boolean
): Promise<void> {
  const uid = requireAuthUid();
  if (!isUserLeadershipOrAdmin(currentUser)) {
    throw new Error('Only Leadership Team administrators can manage Finance payment access.');
  }
  const ref = doc(db, 'finance_access', target.uid);
  try {
    const existing = await getDoc(ref);
    if (existing.exists()) {
      await updateDoc(ref, {
        isActive: Boolean(enabled),
        name: truncOpt(target.name, 120),
        grantedBy: uid,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        uid: target.uid,
        email: trunc(target.email, 200),
        name: truncOpt(target.name, 120),
        isActive: Boolean(enabled),
        grantedBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await logAuditFs(currentUser, 'SET_RECCE_FINANCE_ACCESS', 'finance_access', target.uid, {
      email: target.email,
      enabled,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `finance_access/${target.uid}`);
  }
}

// ---------------- RECCE-ONLY SAMPLE / MOCK DATA ----------------

export async function seedDemoRecceDataFs(
  currentUser: DbUser,
  options?: { forceReplace?: boolean }
): Promise<number> {
  const uid = requireAuthUid();
  const fullTimer = isUserFullTimerOrLeader(currentUser);
  if (!fullTimer) {
    throw new Error('Only Marketing Executives, Team Leaders, or Leadership can seed sample recce data.');
  }
  const conductedByTier: MemberTier = 'Full-Timer';
  const conductedByName = trunc(currentUser.name || auth.currentUser?.displayName || 'Field Executive', 120);
  const authorizedUids = await getTeamUidsForRecce(uid);
  const today = new Date().toISOString().slice(0, 10);
  const shiftDate = (days: number) => {
    const dt = new Date();
    dt.setUTCDate(dt.getUTCDate() + days);
    return dt.toISOString().slice(0, 10);
  };
  const d6 = shiftDate(-6);
  const d12 = shiftDate(-12);
  const d18 = shiftDate(-18);
  const d23 = shiftDate(-23);
  const d27 = shiftDate(-27);
  const nowIso = new Date().toISOString();

  const samples: {
    id: string;
    recceCode: string;
    doc: Record<string, any>;
    bank?: ReccePaymentDetails;
  }[] = [
    {
      id: 'rec_demo_comm_01',
      recceCode: 'SF-REC-DEMO-001',
      doc: {
        recceCode: 'SF-REC-DEMO-001',
        category: 'Community',
        locationName: 'My Home Bhooja (Sample)',
        fmNumber: 'FM-101',
        branchName: null,
        contactPersonName: 'Ramesh Kulkarni',
        contactNumber: '+91 98490 11223',
        fullAddress: 'Plot No 22, Biodiversity Circle, Raidurg, Gachibowli, Hyderabad, Telangana 500081',
        area: 'Gachibowli',
        city: 'Hyderabad',
        pinCode: '500081',
        latitude: 17.4348,
        longitude: 78.3731,
        googlePlaceId: null,
        gpsAccuracyMeters: 12,
        locationCapturedAt: nowIso,
        locationSource: 'GPS',
        recceDate: today,
        conductedByUid: uid,
        conductedByName,
        conductedByTier,
        assignedExecutiveName: conductedByName,
        recceStatus: fullTimer ? 'Approved' : 'Submitted',
        approvalStatus: fullTimer ? 'APPROVED' : 'PENDING',
        approvalNotes: fullTimer ? 'High-occupancy premium gated community cleared for weekend canopy.' : null,
        approvedByUid: fullTimer ? uid : null,
        approvedByName: fullTimer ? conductedByName : null,
        approvedAtIso: fullTimer ? nowIso : null,
        convertedEventId: null,
        totalFlats: 1200,
        occupiedFlats: 1080,
        vacantFlats: 120,
        occupancyPercent: 90,
        estimatedPopulation: 4100,
        towersCount: 18,
        communityCategory: 'Premium',
        existingMarketingActivities: 'Weekend organic fruit stalls permitted via MyGate noticeboard.',
        permissionStatus: 'Written Permission Obtained',
        estimatedDailyFootfall: null,
        membershipEstimate: null,
        storeType: null,
        stallSpaceAvailable: true,
        proposedStallLocation: 'Central Clubhouse Amphitheatre Walkway',
        stallSpaceAvailability: 'Fri–Sun 6:30 AM – 10:30 AM',
        stallLengthFt: '10',
        stallWidthFt: '10',
        stallDimensionsText: '10 ft × 10 ft',
        stallPlacement: 'Outdoor',
        brandingPermission: true,
        canopyPermission: true,
        promotionalActivityPermission: true,
        productDisplayPermission: true,
        samplingPermission: true,
        electricityAvailable: true,
        electricityProvidedByCommunity: true,
        powerSocketNearStall: true,
        additionalElectricityCharges: 'Included in weekend stall fee',
        waterAvailability: true,
        rainProtection: true,
        parkingAvailability: true,
        otherFacilities: '2 tables, 4 chairs, and morning security gate clearance.',
        commercialStatus: 'Paid',
        stallRentalCharges: 6500,
        securityDeposit: 2000,
        paymentFrequency: 'Per Event / Weekend',
        paymentMode: 'NEFT / UPI',
        paymentTermsSummary: '50% advance before setup, 50% post Sunday closure.',
        hasRestrictedBankDetails: false,
        photoUrls: [],
        photoDriveLinks: [],
        remarks: 'Sample Community Recce: High A2 milk & cultured ghee demand among young families.',
        isDemo: true,
        createdBy: uid,
        authorizedUids,
      },
      bank: {
        accountHolderName: 'Bhooja Residents Welfare Assoc (Sample)',
        bankName: 'HDFC Bank',
        accountNumber: 'DEMO0001928374',
        ifscCode: 'HDFC0000123',
        upiId: 'demo.bhooja@okhdfc',
        gstDetails: '36AAABB1234C1Z5',
        paymentTerms: '50% advance before setup, 50% post Sunday closure.',
        paymentDueDate: today,
      },
    },
    {
      id: 'rec_demo_comm_02',
      recceCode: 'SF-REC-DEMO-002',
      doc: {
        recceCode: 'SF-REC-DEMO-002',
        category: 'Community',
        locationName: 'Aparna CyberZon (Sample)',
        fmNumber: 'FM-104',
        branchName: null,
        contactPersonName: 'Sujatha Menon',
        contactNumber: '+91 98490 33445',
        fullAddress: 'Gopanpally Cross Road, Nallagandla, Serilingampally, Hyderabad 500019',
        area: 'Nallagandla',
        city: 'Hyderabad',
        pinCode: '500019',
        latitude: 17.4694,
        longitude: 78.3168,
        googlePlaceId: null,
        gpsAccuracyMeters: 18,
        locationCapturedAt: nowIso,
        locationSource: 'PLACE_SEARCH',
        recceDate: d27,
        conductedByUid: uid,
        conductedByName,
        conductedByTier,
        assignedExecutiveName: conductedByName,
        recceStatus: 'Submitted',
        approvalStatus: 'PENDING',
        approvalNotes: null,
        approvedByUid: null,
        approvedByName: null,
        approvedAtIso: null,
        convertedEventId: null,
        totalFlats: 880,
        occupiedFlats: 710,
        vacantFlats: 170,
        occupancyPercent: 80.7,
        estimatedPopulation: 2650,
        towersCount: 12,
        communityCategory: 'High',
        existingMarketingActivities: 'Competitor dairy kiosk spotted last month; strong morning walker turnout.',
        permissionStatus: 'Verbal Consent Given',
        estimatedDailyFootfall: null,
        membershipEstimate: null,
        storeType: null,
        stallSpaceAvailable: true,
        proposedStallLocation: 'Tower B Park Entrance',
        stallSpaceAvailability: 'Saturday & Sunday Morning',
        stallLengthFt: '10',
        stallWidthFt: '8',
        stallDimensionsText: '10 ft × 8 ft',
        stallPlacement: 'Outdoor',
        brandingPermission: true,
        canopyPermission: true,
        promotionalActivityPermission: true,
        productDisplayPermission: true,
        samplingPermission: true,
        electricityAvailable: true,
        electricityProvidedByCommunity: true,
        powerSocketNearStall: true,
        additionalElectricityCharges: 'INR 500 per day for chiller power',
        waterAvailability: true,
        rainProtection: false,
        parkingAvailability: true,
        otherFacilities: 'Covered lobby available during rain.',
        commercialStatus: 'Negotiable',
        stallRentalCharges: 4500,
        securityDeposit: 0,
        paymentFrequency: 'Per Event / Weekend',
        paymentMode: 'UPI',
        paymentTermsSummary: 'Payable on Saturday morning post stall setup.',
        hasRestrictedBankDetails: false,
        photoUrls: [],
        photoDriveLinks: [],
        remarks: 'Sample Community Recce: Pending Leadership sign-off.',
        isDemo: true,
        createdBy: uid,
        authorizedUids,
      },
      bank: {
        accountHolderName: 'Aparna CyberZon Society (Sample)',
        bankName: 'ICICI Bank',
        accountNumber: 'DEMO0009988112',
        ifscCode: 'ICIC0000456',
        upiId: 'demo.aparna@icici',
        gstDetails: '',
        paymentTerms: 'Payable on Saturday morning post stall setup.',
        paymentDueDate: today,
      },
    },
    {
      id: 'rec_demo_gym_01',
      recceCode: 'SF-REC-DEMO-003',
      doc: {
        recceCode: 'SF-REC-DEMO-003',
        category: 'Gym',
        locationName: 'Cult.fit Jubilee Hills (Sample)',
        fmNumber: null,
        branchName: 'Road No. 36 Flagship',
        contactPersonName: 'Vikram Aditya',
        contactNumber: '+91 99120 44556',
        fullAddress: 'Plot 45, Road No. 36, Jubilee Hills, Hyderabad, Telangana 500033',
        area: 'Jubilee Hills',
        city: 'Hyderabad',
        pinCode: '500033',
        latitude: 17.4319,
        longitude: 78.4076,
        googlePlaceId: null,
        gpsAccuracyMeters: 10,
        locationCapturedAt: nowIso,
        locationSource: 'GPS',
        recceDate: d23,
        conductedByUid: uid,
        conductedByName,
        conductedByTier,
        assignedExecutiveName: conductedByName,
        recceStatus: fullTimer ? 'Approved' : 'Submitted',
        approvalStatus: fullTimer ? 'APPROVED' : 'PENDING',
        approvalNotes: fullTimer ? 'Great morning protein/paneer & A2 curd sampling fit.' : null,
        approvedByUid: fullTimer ? uid : null,
        approvedByName: fullTimer ? conductedByName : null,
        approvedAtIso: fullTimer ? nowIso : null,
        convertedEventId: null,
        totalFlats: null,
        occupiedFlats: null,
        vacantFlats: null,
        occupancyPercent: null,
        estimatedPopulation: null,
        towersCount: null,
        communityCategory: null,
        existingMarketingActivities: null,
        permissionStatus: 'Written Permission Obtained',
        estimatedDailyFootfall: 380,
        membershipEstimate: 950,
        storeType: null,
        stallSpaceAvailable: true,
        proposedStallLocation: 'Reception Lounge & Smoothie Counter Side',
        stallSpaceAvailability: 'Weekdays & Weekends 6:00 AM – 10:00 AM',
        stallLengthFt: '6',
        stallWidthFt: '4',
        stallDimensionsText: '6 ft × 4 ft',
        stallPlacement: 'Indoor',
        brandingPermission: true,
        canopyPermission: false,
        promotionalActivityPermission: true,
        productDisplayPermission: true,
        samplingPermission: true,
        electricityAvailable: true,
        electricityProvidedByCommunity: true,
        powerSocketNearStall: true,
        additionalElectricityCharges: 'Free (15A socket available)',
        waterAvailability: true,
        rainProtection: true,
        parkingAvailability: true,
        otherFacilities: 'AC lobby, indoor display standee allowed.',
        commercialStatus: 'Barter',
        stallRentalCharges: 0,
        securityDeposit: 0,
        paymentFrequency: 'Sampling Barter',
        paymentMode: 'N/A',
        paymentTermsSummary: 'Complimentary A2 Paneer & Buttermilk sampling for gym members.',
        hasRestrictedBankDetails: false,
        photoUrls: [],
        photoDriveLinks: [],
        remarks: 'Sample Gym Recce: Peak batch changeover 7:00 AM – 9:00 AM.',
        isDemo: true,
        createdBy: uid,
        authorizedUids,
      },
    },
    {
      id: 'rec_demo_gym_02',
      recceCode: 'SF-REC-DEMO-004',
      doc: {
        recceCode: 'SF-REC-DEMO-004',
        category: 'Gym',
        locationName: "Gold's Gym Madhapur (Sample)",
        fmNumber: null,
        branchName: 'Hi-Tech City Main Road',
        contactPersonName: 'Kiran Deshmukh',
        contactNumber: '+91 98660 77889',
        fullAddress: 'Image Hospital Lane, Madhapur, Hyderabad, Telangana 500081',
        area: 'Madhapur',
        city: 'Hyderabad',
        pinCode: '500081',
        latitude: 17.4483,
        longitude: 78.3915,
        googlePlaceId: null,
        gpsAccuracyMeters: 25,
        locationCapturedAt: nowIso,
        locationSource: 'MANUAL_PIN',
        recceDate: d18,
        conductedByUid: uid,
        conductedByName,
        conductedByTier,
        assignedExecutiveName: conductedByName,
        recceStatus: fullTimer ? 'Changes Requested' : 'Submitted',
        approvalStatus: fullTimer ? 'CHANGES_REQUESTED' : 'PENDING',
        approvalNotes: fullTimer ? 'Confirm chiller power point availability at ground floor entrance.' : null,
        approvedByUid: fullTimer ? uid : null,
        approvedByName: fullTimer ? conductedByName : null,
        approvedAtIso: fullTimer ? nowIso : null,
        convertedEventId: null,
        totalFlats: null,
        occupiedFlats: null,
        vacantFlats: null,
        occupancyPercent: null,
        estimatedPopulation: null,
        towersCount: null,
        communityCategory: null,
        existingMarketingActivities: null,
        permissionStatus: 'Under Committee Review',
        estimatedDailyFootfall: 290,
        membershipEstimate: 720,
        storeType: null,
        stallSpaceAvailable: true,
        proposedStallLocation: 'Ground Floor Entrance Porch',
        stallSpaceAvailability: 'Evening 5:30 PM – 9:00 PM',
        stallLengthFt: '8',
        stallWidthFt: '6',
        stallDimensionsText: '8 ft × 6 ft',
        stallPlacement: 'Both',
        brandingPermission: true,
        canopyPermission: true,
        promotionalActivityPermission: true,
        productDisplayPermission: true,
        samplingPermission: true,
        electricityAvailable: false,
        electricityProvidedByCommunity: false,
        powerSocketNearStall: false,
        additionalElectricityCharges: 'Need extension cord from 1st floor reception',
        waterAvailability: false,
        rainProtection: true,
        parkingAvailability: true,
        otherFacilities: 'Covered porch; carry portable ice box.',
        commercialStatus: 'Paid',
        stallRentalCharges: 2500,
        securityDeposit: 0,
        paymentFrequency: 'Per Weekend',
        paymentMode: 'UPI',
        paymentTermsSummary: 'On confirmation of ground floor access.',
        hasRestrictedBankDetails: false,
        photoUrls: [],
        photoDriveLinks: [],
        remarks: 'Sample Gym Recce: Evening IT crowd strong between 6:30 PM and 8:30 PM.',
        isDemo: true,
        createdBy: uid,
        authorizedUids,
      },
    },
    {
      id: 'rec_demo_retail_01',
      recceCode: 'SF-REC-DEMO-005',
      doc: {
        recceCode: 'SF-REC-DEMO-005',
        category: 'Retail Store',
        locationName: 'Ratnadeep Supermarket Kondapur (Sample)',
        fmNumber: null,
        branchName: 'Botanical Garden Road',
        contactPersonName: 'Prakash Rao',
        contactNumber: '+91 97010 55667',
        fullAddress: 'Botanical Garden Road, Kondapur, Hyderabad, Telangana 500084',
        area: 'Kondapur',
        city: 'Hyderabad',
        pinCode: '500084',
        latitude: 17.4622,
        longitude: 78.3568,
        googlePlaceId: null,
        gpsAccuracyMeters: 14,
        locationCapturedAt: nowIso,
        locationSource: 'GPS',
        recceDate: d12,
        conductedByUid: uid,
        conductedByName,
        conductedByTier,
        assignedExecutiveName: conductedByName,
        recceStatus: fullTimer ? 'Approved' : 'Submitted',
        approvalStatus: fullTimer ? 'APPROVED' : 'PENDING',
        approvalNotes: fullTimer ? 'Prime modern trade shelf and outdoor sampling frontage.' : null,
        approvedByUid: fullTimer ? uid : null,
        approvedByName: fullTimer ? conductedByName : null,
        approvedAtIso: fullTimer ? nowIso : null,
        convertedEventId: null,
        totalFlats: null,
        occupiedFlats: null,
        vacantFlats: null,
        occupancyPercent: null,
        estimatedPopulation: null,
        towersCount: null,
        communityCategory: null,
        existingMarketingActivities: null,
        permissionStatus: 'Written Permission Obtained',
        estimatedDailyFootfall: 650,
        membershipEstimate: null,
        storeType: 'Supermarket / Hypermarket',
        stallSpaceAvailable: true,
        proposedStallLocation: 'Front Entry Bay near Dairy Chiller',
        stallSpaceAvailability: 'Fri–Sun Morning & Evening',
        stallLengthFt: '8',
        stallWidthFt: '4',
        stallDimensionsText: '8 ft × 4 ft',
        stallPlacement: 'Both',
        brandingPermission: true,
        canopyPermission: false,
        promotionalActivityPermission: true,
        productDisplayPermission: true,
        samplingPermission: true,
        electricityAvailable: true,
        electricityProvidedByCommunity: true,
        powerSocketNearStall: true,
        additionalElectricityCharges: 'No additional power fee',
        waterAvailability: true,
        rainProtection: true,
        parkingAvailability: true,
        otherFacilities: 'In-store dairy chiller end-cap available for Sid’s Farm SKUs.',
        commercialStatus: 'Paid',
        stallRentalCharges: 3500,
        securityDeposit: 1000,
        paymentFrequency: 'Monthly Tie-up',
        paymentMode: 'Bank Transfer / NEFT',
        paymentTermsSummary: 'Net 7 days from activation completion.',
        hasRestrictedBankDetails: false,
        photoUrls: [],
        photoDriveLinks: [],
        remarks: 'Sample Retail Recce: High weekend grocery basket size; great for app subscription conversion.',
        isDemo: true,
        createdBy: uid,
        authorizedUids,
      },
      bank: {
        accountHolderName: 'Kondapur Fresh Retail Enterprises (Sample)',
        bankName: 'Axis Bank',
        accountNumber: 'DEMO0005544332',
        ifscCode: 'UTIB0000789',
        upiId: 'demo.ratnadeep@axis',
        gstDetails: '36AAACR9876M1Z2',
        paymentTerms: 'Net 7 days from activation completion.',
        paymentDueDate: today,
      },
    },
    {
      id: 'rec_demo_retail_02',
      recceCode: 'SF-REC-DEMO-006',
      doc: {
        recceCode: 'SF-REC-DEMO-006',
        category: 'Retail Store',
        locationName: 'Q-Mart Organic & Daily Needs (Sample)',
        fmNumber: null,
        branchName: 'Banjara Hills Rd 12',
        contactPersonName: 'Ananya Reddy',
        contactNumber: '+91 98480 99001',
        fullAddress: 'Road No. 12, Banjara Hills, Hyderabad, Telangana 500034',
        area: 'Banjara Hills',
        city: 'Hyderabad',
        pinCode: '500034',
        latitude: 17.4126,
        longitude: 78.4398,
        googlePlaceId: null,
        gpsAccuracyMeters: 16,
        locationCapturedAt: nowIso,
        locationSource: 'PLACE_SEARCH',
        recceDate: d6,
        conductedByUid: uid,
        conductedByName,
        conductedByTier,
        assignedExecutiveName: conductedByName,
        recceStatus: 'Submitted',
        approvalStatus: 'PENDING',
        approvalNotes: null,
        approvedByUid: null,
        approvedByName: null,
        approvedAtIso: null,
        convertedEventId: null,
        totalFlats: null,
        occupiedFlats: null,
        vacantFlats: null,
        occupancyPercent: null,
        estimatedPopulation: null,
        towersCount: null,
        communityCategory: null,
        existingMarketingActivities: null,
        permissionStatus: 'Pending Approval',
        estimatedDailyFootfall: 310,
        membershipEstimate: null,
        storeType: 'Organic & Health Store',
        stallSpaceAvailable: true,
        proposedStallLocation: 'Checkout Exit Corridor',
        stallSpaceAvailability: 'Weekends 8:00 AM – 1:00 PM',
        stallLengthFt: '5',
        stallWidthFt: '3',
        stallDimensionsText: '5 ft × 3 ft',
        stallPlacement: 'Indoor',
        brandingPermission: true,
        canopyPermission: false,
        promotionalActivityPermission: true,
        productDisplayPermission: true,
        samplingPermission: true,
        electricityAvailable: true,
        electricityProvidedByCommunity: true,
        powerSocketNearStall: true,
        additionalElectricityCharges: 'Included',
        waterAvailability: false,
        rainProtection: true,
        parkingAvailability: true,
        otherFacilities: 'Sampling table provided by store.',
        commercialStatus: 'Free',
        stallRentalCharges: 0,
        securityDeposit: 0,
        paymentFrequency: 'Complimentary Trial',
        paymentMode: 'N/A',
        paymentTermsSummary: 'Zero rental for 2-day organic A2 ghee & milk tasting.',
        hasRestrictedBankDetails: false,
        photoUrls: [],
        photoDriveLinks: [],
        remarks: 'Sample Retail Recce: Ideal audience for A2 Ghee & Curd SKUs.',
        isDemo: true,
        createdBy: uid,
        authorizedUids,
      },
    },
  ];

  let createdCount = 0;
  for (const s of samples) {
    const ref = doc(db, 'btl_recces', s.id);
    const existing = await getDoc(ref).catch(() => null);
    if (existing && existing.exists()) {
      if (!options?.forceReplace) continue;
      await deleteDoc(doc(db, 'btl_recces', s.id, 'restricted_payment', 'bank_details')).catch(() => {});
      await deleteDoc(ref).catch(() => {});
    }

    try {
      await withExponentialBackoff(
        async () => {
          await setDoc(ref, {
            ...s.doc,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        },
        {
          maxRetries: 2,
          onRetry: () => {
            auth.currentUser?.getIdToken(true).catch(() => {});
          },
        }
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `btl_recces/${s.id}`);
    }

    if (s.bank) {
      try {
        await setDoc(doc(db, 'btl_recces', s.id, 'restricted_payment', 'bank_details'), {
          ownerUid: uid,
          accountHolderName: truncOpt(s.bank.accountHolderName, 160),
          bankName: truncOpt(s.bank.bankName, 160),
          accountNumber: truncOpt(s.bank.accountNumber, 64),
          ifscCode: truncOpt(s.bank.ifscCode, 32),
          upiId: truncOpt(s.bank.upiId, 120),
          gstDetails: truncOpt(s.bank.gstDetails, 120),
          paymentTerms: truncOpt(s.bank.paymentTerms, 500),
          paymentDueDate: truncOpt(s.bank.paymentDueDate, 40),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await updateDoc(ref, {
          hasRestrictedBankDetails: true,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `btl_recces/${s.id}/restricted_payment/bank_details`);
      }
    }
    createdCount += 1;
  }

  if (createdCount > 0) {
    await logAuditFs(
      currentUser,
      'SEED_DEMO_RECCES',
      'btl_recce',
      'recce_demo',
      { count: createdCount },
      true
    );
  }
  return createdCount;
}

export async function clearDemoRecceDataFs(
  currentUser: DbUser,
  recces: BtlRecceItem[]
): Promise<number> {
  requireAuthUid();
  if (!isUserFullTimerOrLeader(currentUser)) {
    throw new Error('Only Marketing Executives, Team Leaders, or Leadership can clear sample recce data.');
  }
  const demoItems = recces.filter((r) => r.isDemo);
  let deleted = 0;
  try {
    for (const item of demoItems) {
      if (item.hasRestrictedBankDetails) {
        await deleteDoc(doc(db, 'btl_recces', item.id, 'restricted_payment', 'bank_details')).catch(
          () => {}
        );
      }
      await deleteDoc(doc(db, 'btl_recces', item.id));
      deleted += 1;
    }
    if (deleted > 0) {
      await logAuditFs(
        currentUser,
        'CLEAR_DEMO_RECCES',
        'btl_recce',
        'recce_demo',
        { deleted },
        true
      );
    }
    return deleted;
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, 'btl_recces/rec_demo');
  }
}

