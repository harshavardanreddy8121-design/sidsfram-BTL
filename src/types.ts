export type UserRole = 'Team Member' | 'Team Leader' | 'Leadership Team';
export type MemberTier = 'Full-Timer' | 'Intern';

export type NavPage =
  | 'dashboard'
  | 'intern-dashboard'
  | 'leadership-board'
  | 'travel-allowance'
  | 'attendance'
  | 'archive'
  | 'events'
  | 'create-event'
  | 'event-details'
  | 'media'
  | 'feedback'
  | 'sales'
  | 'competitors'
  | 'ai-insights'
  | 'ai-chat'
  | 'reports'
  | 'email-automation'
  | 'team'
  | 'brand-catalog'
  | 'recce'
  | 'settings';

export interface DbUser {
  id: string;
  uid: string;
  email: string;
  name: string;
  roleName: UserRole;
  memberTier?: MemberTier;
  phone?: string | null;
  region?: string | null;
  isActive: boolean;
  eventsLed?: number;
  completedEvents?: number;
}

export interface AccessPolicyItem {
  id: string;
  email: string;
  name?: string | null;
  phone?: string | null;
  region?: string | null;
  assignedEventName?: string | null;
  notes?: string | null;
  memberTier: MemberTier;
  roleName: UserRole;
  isActive?: boolean;
  assignedBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface BtlEvent {
  id: string;
  eventCode: string;
  fmNumber?: string | null;
  smNumber?: string | null;
  name: string;
  category: string;
  eventDate: string;
  endDate?: string | null;
  weekendDays?: string[] | null;
  planningDay?: 'Monday' | 'Wednesday' | 'Thursday' | 'Other' | null;
  plannedDate?: string | null;
  startTime: string;
  endTime: string;
  location: string;
  venueName: string;
  targetAudience: string;
  actualFootfall: number;
  teamLeaderName: string;
  pocName?: string | null;
  assignedMemberNames?: string[] | null;
  assignedEmails?: string[] | null;
  weekKey?: string | null;
  samplesDistributed: number;
  eventBudget: number;
  eventExpenses: number;
  objectives: string;
  description: string;
  status: string;
  reportStatus: string;
  isDemo?: boolean;
  createdAt: string;
}

export interface EventAttendanceItem {
  id: string;
  eventId: string;
  eventDay: 'Friday' | 'Saturday' | 'Sunday';
  attendanceDate: string;
  memberName: string;
  roleInEvent: string;
  status: 'Present' | 'Late' | 'Absent' | 'Pending';
  checkInTime: string;
  checkOutTime?: string | null;
  notes?: string | null;
  recordedBy: string;
  recordedByName: string;
  isDemo?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface FeedbackItem {
  id: string;
  feedbackCode: string;
  eventId: string;
  eventName?: string;
  eventCode?: string;
  customerName?: string | null;
  customerContact?: string | null;
  contactConsent: boolean;
  location: string;
  product: string;
  feedbackDate: string;
  category: string;
  feedbackText: string;
  sentiment: 'Positive' | 'Negative' | 'Neutral';
  severity: 'Low' | 'Medium' | 'High' | 'Critical';
  followUpRequired: boolean;
  assignedMemberName?: string | null;
  actorName?: string | null;
  resolutionStatus: string;
  resolutionNotes?: string | null;
  createdAt?: string;
  followup?: {
    id: string;
    dueDate: string;
    status: string;
    resolutionNotes?: string | null;
  } | null;
}

export interface MediaItem {
  id: string;
  eventId: string;
  eventName?: string;
  eventCode?: string;
  eventLocation?: string;
  eventDay?: string | null;
  mediaType: 'image' | 'video';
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
  uploadedByName: string;
  uploadedAt: string;
  aiAnalysis?: {
    brandingVisibility?: string;
    productPlacement?: string;
    displayQuality?: string;
    activitiesObserved?: string[];
    competitorVisibility?: string;
    arrangementMistakes?: string[];
    attireCompliance?: string;
    tshirtCheck?: string;
    idCardCheck?: string;
    footwearCheck?: string;
    interactionQuality?: string;
    summary?: string;
    analyzedAt?: string;
  } | null;
}

export interface SalesRecord {
  id: string;
  eventId: string;
  eventName?: string;
  eventCategory?: string;
  customerName?: string | null;
  productName: string;
  productCategory: string;
  recordType: 'sampling' | 'promotional_sale' | 'confirmed_order';
  unitsSold: number;
  unitPrice: number;
  totalRevenue: number;
  purchasersCount: number;
  retailerOrders: number;
  salesDate: string;
  salesLocation: string;
}

export interface FarmVisitCouponItem {
  id: string;
  eventId: string;
  eventName?: string;
  eventCode?: string;
  weekKey: string;
  customerName?: string | null;
  mobileMasked: string;
  fullMobile?: string | null;
  couponsCount: number;
  preferredVisitDate: string;
  issuedDate: string;
  notes?: string | null;
  recordedBy: string;
  recordedByName: string;
  isDemo?: boolean;
  createdAt: string;
}

export interface AppRechargeItem {
  id: string;
  eventId: string;
  eventName?: string;
  eventCode?: string;
  weekKey: string;
  customerName?: string | null;
  mobileMasked?: string | null;
  fullMobile?: string | null;
  contactConsent?: boolean;
  appInstalled: boolean;
  recharged: boolean;
  rechargeAmount: number;
  planType?: string | null;
  rechargeDate: string;
  notes?: string | null;
  recordedBy: string;
  recordedByName: string;
  isDemo?: boolean;
  createdAt: string;
}

export interface CompetitorItem {
  id: string;
  eventId: string;
  eventName?: string;
  eventCode?: string;
  competitorBrand: string;
  competitorProduct: string;
  competitorPrice: number;
  packagingSize: string;
  promotionalOffers?: string | null;
  shelfVisibility: string;
  consumerOpinion?: string | null;
  competitorActivities?: string | null;
  location: string;
  recordedByName: string;
  createdAt: string;
}

export interface NotificationItem {
  id: string;
  eventId?: string | null;
  type: string;
  title: string;
  message: string;
  severity: 'info' | 'warning' | 'critical' | 'success';
  isRead: boolean;
  createdAt: string;
}

export const TRAVEL_RATE_PER_KM = 4;

export type TravelTripStatus = 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
export type TravelVerificationMethod = 'GPS_LIVE' | 'ROUTE_VERIFIED' | 'MANUAL_FALLBACK';

export type TravelTripDirection = 'TO_EVENT' | 'TO_HOME';

export interface TravelTripItem {
  id: string;
  eventId: string;
  eventCode: string;
  eventName: string;
  eventLocation: string;
  tripDate: string;
  tripDirection?: TravelTripDirection;
  userId: string;
  userName: string;
  userTier: MemberTier;
  status: TravelTripStatus;
  startLat: number;
  startLng: number;
  endLat?: number | null;
  endLng?: number | null;
  routeDistanceKm?: number | null;
  gpsTrackedKm: number;
  trackedDistanceKm: number;
  trackedPointsCount: number;
  ratePerKm: number;
  allowanceAmountInr: number;
  verificationMethod: TravelVerificationMethod;
  startedAtIso: string;
  endedAtIso?: string | null;
  notes?: string | null;
  isDemo?: boolean;
}

export type RecceCategory = 'Community' | 'Gym' | 'Retail Store';
export type RecceLocationSource = 'GPS' | 'PLACE_SEARCH' | 'MANUAL_PIN';
export type RecceStatus =
  | 'Draft'
  | 'Submitted'
  | 'Under Review'
  | 'Approved'
  | 'Rejected'
  | 'Changes Requested';
export type RecceApprovalStatus = 'PENDING' | 'APPROVED' | 'CHANGES_REQUESTED' | 'REJECTED';
export type RecceCommunityCategory = 'Premium' | 'High' | 'Medium' | 'Standard';
export type RecceStallPlacement = 'Indoor' | 'Outdoor' | 'Both';
export type RecceCommercialStatus = 'Free' | 'Paid' | 'Negotiable' | 'Barter';

export interface BtlRecceItem {
  id: string;
  recceCode: string;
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
  conductedByUid: string;
  conductedByName: string;
  conductedByTier: MemberTier;
  assignedExecutiveName?: string | null;
  recceStatus: RecceStatus;
  approvalStatus: RecceApprovalStatus;
  approvalNotes?: string | null;
  approvedByUid?: string | null;
  approvedByName?: string | null;
  approvedAtIso?: string | null;
  convertedEventId?: string | null;
  // Community metrics
  totalFlats?: number | null;
  occupiedFlats?: number | null;
  vacantFlats?: number | null;
  occupancyPercent?: number | null;
  estimatedPopulation?: number | null;
  towersCount?: number | null;
  communityCategory?: RecceCommunityCategory | null;
  existingMarketingActivities?: string | null;
  permissionStatus?: string | null;
  // Gym & Retail metrics
  estimatedDailyFootfall?: number | null;
  membershipEstimate?: number | null;
  storeType?: string | null;
  // Stall & Permissions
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
  // Electricity & Facilities
  electricityAvailable: boolean;
  electricityProvidedByCommunity?: boolean;
  powerSocketNearStall?: boolean;
  additionalElectricityCharges?: string | null;
  waterAvailability?: boolean;
  rainProtection?: boolean;
  parkingAvailability?: boolean;
  otherFacilities?: string | null;
  // Non-sensitive commercial summary (no bank details!)
  commercialStatus?: RecceCommercialStatus | null;
  stallRentalCharges?: number | null;
  securityDeposit?: number | null;
  paymentFrequency?: string | null;
  paymentMode?: string | null;
  paymentTermsSummary?: string | null;
  hasRestrictedBankDetails: boolean;
  // Photos & Remarks
  photoUrls: string[];
  photoDriveLinks?: string[] | null;
  remarks?: string | null;
  isDemo?: boolean;
  createdBy: string;
  authorizedUids?: string[];
  createdAt: string;
  updatedAt: string;
}

export interface ReccePaymentDetails {
  ownerUid?: string;
  accountHolderName?: string | null;
  bankName?: string | null;
  accountNumber?: string | null;
  ifscCode?: string | null;
  upiId?: string | null;
  gstDetails?: string | null;
  paymentTerms?: string | null;
  paymentDueDate?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface FinanceAccessGrantItem {
  uid: string;
  email: string;
  name?: string | null;
  isActive: boolean;
  grantedBy: string;
  createdAt: string;
  updatedAt: string;
}

