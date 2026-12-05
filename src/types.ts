export type UserRole = 'Team Member' | 'Team Leader' | 'Leadership Team';
export type MemberTier = 'Full-Timer' | 'Intern';

export type NavPage =
  | 'dashboard'
  | 'intern-dashboard'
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
  resolutionStatus: string;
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
  uploadedByName: string;
  uploadedAt: string;
  aiAnalysis?: {
    brandingVisibility?: string;
    productPlacement?: string;
    displayQuality?: string;
    activitiesObserved?: string[];
    competitorVisibility?: string;
    summary?: string;
    analyzedAt?: string;
  } | null;
}

export interface SalesRecord {
  id: string;
  eventId: string;
  eventName?: string;
  eventCategory?: string;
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

export interface TravelTripItem {
  id: string;
  eventId: string;
  eventCode: string;
  eventName: string;
  eventLocation: string;
  tripDate: string;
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
