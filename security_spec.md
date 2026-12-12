# Sid's Farm BTL Marketing Intelligence Platform — Security Specification

## 1. Data Invariants
1. **Verified Identity Gate**: Every authenticated read/write requires `request.auth != null && request.auth.token.email_verified == true`. Unverified email claims (including spoofed admin emails) are strictly denied.
2. **No Self-Assigned Roles**: Regular users creating `/users/{uid}` or `/team_directory/{uid}` can only register as `roleName: "Team Member"` with `isActive: true`. Only the bootstrapped admins (`harshavardanreddy7730@gmail.com` and `harshareddyota@gmail.com` with `email_verified == true`) or an existing entry in `/admins/{uid}` can promote roles or manage `/admins/{uid}`.
3. **Referential Integrity (No Orphaned Records)**: Every child record (`event_media`, `customer_feedback`, `sales_records`, `product_trials`, `leads`, `competitor_observations`, `event_reports`, `email_logs`, and event subcollections) MUST reference an existing `/events/{eventId}` document via `exists()` on creation.
4. **PII Isolation**:
   - `/users/{userId}` (containing `email` and `phone`) is readable only by the document owner or verified leadership/admins (`allow list` restricted to bootstrap admin).
   - Non-PII roster metadata lives in `/team_directory/{userId}` with no email or phone fields.
   - Customer and lead contact PII (`customerContact`, `contactInfo`) are strictly isolated in `/customer_feedback/{feedbackId}/private/contact` and `/leads/{leadId}/private/contact`, readable only by the recording owner (`ownerUid == request.auth.uid`) or verified admins.
5. **Temporal Integrity & Immutability**: `createdAt` / `uploadedAt` / `sentAt` must equal `request.time` on creation and remain immutable on update. `createdBy` / `uid` remain immutable after creation.
6. **Terminal State Locking**: Once an event reaches `COMPLETED` or `CANCELLED`, non-admins cannot alter event details (except updating `reportStatus` via an explicit action branch). Closed feedback and emailed reports cannot be modified by non-admins.
7. **Volumetric & List Bounds**: Every string has strict `.size()` limits, every document ID is validated with `isValidId()` (`^[a-zA-Z0-9_\-]+$`, `<= 128`), and every `allow list` rule evaluates `resource.data` directly without `get()` or `exists()`.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unverified Admin Email Spoof**: `{ auth: { uid: "attacker1", token: { email: "harshavardanreddy7730@gmail.com", email_verified: false } } }` attempting `get` on `/users/victim` -> **PERMISSION_DENIED**.
2. **Self-Role Escalation on Registration**: User `u1` creating `/users/u1` with `{ roleName: "Leadership Team", isActive: true }` -> **PERMISSION_DENIED**.
3. **Ghost Shadow Field Injection**: Creating `/events/ev1` with extra unexpected key `{ isAdminOverride: true }` -> **PERMISSION_DENIED**.
4. **Orphaned Feedback Creation**: Creating `/customer_feedback/fb1` referencing non-existent `eventId: "missing-event-999"` -> **PERMISSION_DENIED**.
5. **Path ID Poisoning (1.5KB Junk ID)**: Creating `/events/${'A'.repeat(1500)}` -> **PERMISSION_DENIED**.
6. **Client-Spoofed Timestamp**: Creating `/events/ev1` with `createdAt: Timestamp.fromDate(new Date('2020-01-01'))` instead of `serverTimestamp()` -> **PERMISSION_DENIED**.
7. **Identity Spoofing (`createdBy` mismatch)**: User `u1` creating `/sales_records/s1` with `createdBy: "victim_uid"` -> **PERMISSION_DENIED**.
8. **Unauthorized PII Read**: Non-owner `u2` reading `/customer_feedback/fb1/private/contact` owned by `u1` -> **PERMISSION_DENIED**.
9. **Blanket User List Scrape**: Regular `Team Member` running `list` on `/users` -> **PERMISSION_DENIED**.
10. **Terminal State Bypass**: Non-admin attempting to edit `actualFootfall` on an `events/{id}` whose `status == "COMPLETED"` -> **PERMISSION_DENIED**.
11. **Value Type Poisoning on Update**: Sending `{ status: 12345 }` or `{ name: "X".repeat(5000) }` on `/events/{id}` update -> **PERMISSION_DENIED**.
12. **Immutable Audit Log Tampering**: Non-admin attempting `update` or `delete` on `/audit_logs/{logId}` -> **PERMISSION_DENIED**.
