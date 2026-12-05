/**
 * Phase 0 Payload-First Security TDD Spec for Sid's Farm BTL Marketing Intelligence Platform.
 * Verifies all "Dirty Dozen" adversarial payloads are rejected with PERMISSION_DENIED by firestore.rules.
 */

export interface SecurityTestCase {
  id: number;
  name: string;
  collectionPath: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  auth: { uid: string; email: string; email_verified: boolean } | null;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_PAYLOADS: SecurityTestCase[] = [
  {
    id: 1,
    name: 'Unverified Admin Email Spoof',
    collectionPath: '/users/victim_uid',
    operation: 'get',
    auth: { uid: 'attacker1', email: 'harshavardanreddy7730@gmail.com', email_verified: false },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Self-Role Escalation on Registration',
    collectionPath: '/users/attacker_uid',
    operation: 'create',
    auth: { uid: 'attacker_uid', email: 'attacker@sidsfarm.com', email_verified: true },
    payload: {
      uid: 'attacker_uid',
      email: 'attacker@sidsfarm.com',
      name: 'Attacker',
      roleName: 'Leadership Team',
      isActive: true,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Ghost Shadow Field Injection',
    collectionPath: '/events/ev_shadow_01',
    operation: 'create',
    auth: { uid: 'member_1', email: 'member1@sidsfarm.com', email_verified: true },
    payload: {
      eventCode: 'SF-BTL-2026-999',
      name: 'Shadow Test',
      category: 'Community Activation',
      eventDate: '2026-12-02',
      location: 'Hyderabad',
      venueName: 'Clubhouse',
      teamLeaderName: 'Karthik',
      status: 'PLANNED',
      reportStatus: 'PENDING',
      isDemo: false,
      createdBy: 'member_1',
      authorizedUids: ['member_1'],
      ghostBypass: true,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Orphaned Feedback Creation',
    collectionPath: '/customer_feedback/fb_orphan_01',
    operation: 'create',
    auth: { uid: 'member_1', email: 'member1@sidsfarm.com', email_verified: true },
    payload: {
      feedbackCode: 'FB-2026-999',
      eventId: 'nonexistent-event-999',
      contactConsent: false,
      location: 'Hyderabad',
      product: 'A2 Cow Milk (500ml)',
      feedbackDate: '2026-12-02',
      category: 'Taste',
      feedbackText: 'Good milk',
      sentiment: 'Positive',
      severity: 'Low',
      followUpRequired: false,
      resolutionStatus: 'Closed',
      isDemo: false,
      createdBy: 'member_1',
      authorizedUids: ['member_1'],
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Path ID Poisoning (1.5KB Junk ID)',
    collectionPath: `/events/${'A'.repeat(1500)}`,
    operation: 'create',
    auth: { uid: 'member_1', email: 'member1@sidsfarm.com', email_verified: true },
    payload: { name: 'Junk ID Event' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Client-Spoofed Timestamp',
    collectionPath: '/events/ev_ts_spoof',
    operation: 'create',
    auth: { uid: 'member_1', email: 'member1@sidsfarm.com', email_verified: true },
    payload: {
      eventCode: 'SF-BTL-2026-777',
      name: 'Backdated Event',
      createdAt: '2020-01-01T00:00:00Z',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Identity Spoofing (createdBy mismatch)',
    collectionPath: '/sales_records/sale_spoof_01',
    operation: 'create',
    auth: { uid: 'member_1', email: 'member1@sidsfarm.com', email_verified: true },
    payload: {
      eventId: 'ev_valid_1',
      productName: 'A2 Cow Milk (500ml)',
      productCategory: 'Milk',
      recordType: 'promotional_sale',
      unitsSold: 10,
      unitPrice: 52,
      totalRevenue: 520,
      purchasersCount: 5,
      retailerOrders: 0,
      salesDate: '2026-12-02',
      salesLocation: 'Hyderabad',
      isDemo: false,
      createdBy: 'victim_uid',
      authorizedUids: ['member_1'],
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Unauthorized PII Read',
    collectionPath: '/customer_feedback/fb_1/private/contact',
    operation: 'get',
    auth: { uid: 'other_member', email: 'other@sidsfarm.com', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Blanket User List Scrape',
    collectionPath: '/users',
    operation: 'list',
    auth: { uid: 'member_1', email: 'member1@sidsfarm.com', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Terminal State Bypass on Completed Event',
    collectionPath: '/events/ev_completed_1',
    operation: 'update',
    auth: { uid: 'member_1', email: 'member1@sidsfarm.com', email_verified: true },
    payload: {
      actualFootfall: 99999,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Value Type Poisoning on Update',
    collectionPath: '/events/ev_valid_1',
    operation: 'update',
    auth: { uid: 'member_1', email: 'member1@sidsfarm.com', email_verified: true },
    payload: {
      status: 12345,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Immutable Audit Log Tampering',
    collectionPath: '/audit_logs/log_1',
    operation: 'delete',
    auth: { uid: 'member_1', email: 'member1@sidsfarm.com', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
];
