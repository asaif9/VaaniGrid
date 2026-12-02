# VaaniGrid VoiceOps — Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants & Relationship Mapping
- **Master Source of Truth**: `/users/{userId}` is the parent identity anchor for all user-owned subcollections (`/users/{userId}/private/{docId}`, `/users/{userId}/voiceDrafts/{draftId}`, `/users/{userId}/clinicConfigs/{facilityId}`, `/users/{userId}/workflowHistory/{workflowId}`).
- **Parent Existence Invariant (Master Gate)**: No subcollection record (`voiceDrafts`, `clinicConfigs`, `workflowHistory`, `private`) can be created or updated unless `/users/{userId}` exists (`exists(/databases/$(database)/documents/users/$(userId))`).
- **Identity & Verification Invariant**: All standard reads/writes require an authenticated, email-verified Google user (`request.auth != null && request.auth.token.email_verified == true`), and every `ownerId`/`uid` field must strictly equal `request.auth.uid`.
- **PII Split-Collection Isolation**: Email addresses are strictly isolated in `/users/{userId}/private/account`, never stored in `/users/{userId}` or subcollections, and never listable (`allow list: if false`).
- **Temporal Integrity**: `createdAt` must equal `request.time` on create and remain immutable (`incoming().createdAt == existing().createdAt`) on update; `updatedAt` must equal `request.time` on every write.
- **Terminal State Locking**:
  - `voiceDrafts`: Once `syncStatus == 'ARCHIVED'`, non-admin updates are permanently blocked.
  - `workflowHistory`: Once `status in ['COMPLETED', 'CANCELLED']`, non-admin updates are permanently blocked.
- **Privilege Escalation Prevention**: `/admins/{userId}` denies all client writes (`allow create, update, delete: if false`); users cannot inject `role`, `isAdmin`, or ghost fields into any document (`hasOnly` enforced on create and `affectedKeys().hasOnly` enforced on update).

## 2. The "Dirty Dozen" Adversarial Payloads (Must All Return PERMISSION_DENIED)

1. **Identity Spoofing on Profile Create**: User `uid-attacker` attempts to create `/users/uid-victim` with `{ "uid": "uid-victim", "displayName": "Fake" }`.
2. **Self-Assigned Admin Privilege Escalation**: User `uid-user` attempts to create `/admins/uid-user` with `{ "uid": "uid-user", "grantedAt": "<serverTime>" }`.
3. **Shadow / Ghost Field Injection (Shadow Update)**: User `uid-user` updates `/users/uid-user` with `{ "preferredLanguage": "hindi", "isAdmin": true, "updatedAt": "<serverTime>" }`.
4. **Email Spoofing (`email_verified: false`)**: Unverified token claiming `email: "asaif9@gmail.com"` with `email_verified: false` attempts to read `/users/uid-victim/private/account`.
5. **Cross-User PII Blanket Read**: Verified user `uid-other` attempts `get` on `/users/uid-victim/private/account`.
6. **Unbounded ID Poisoning**: User `uid-user` attempts to create `/users/uid-user/voiceDrafts/<200-char-invalid-id!@#>` with oversized/illegal characters.
7. **Denial-of-Wallet Oversized String**: User `uid-user` attempts to create a `voiceDrafts` document with `utterance` exceeding `1000` characters (`"a".repeat(2000)`).
8. **Total Array Guard Violation**: User `uid-user` attempts to create a `voiceDrafts` document with `labTests` containing 15 entries (exceeding `MAX = 10`) or a non-string first element (`[12345]`).
9. **Client Timestamp Forgery**: User `uid-user` attempts to create a `voiceDrafts` document with a backdated `createdAt` string `"2020-01-01T00:00:00Z"` instead of `request.time`.
10. **Immutable Field Tampering**: User `uid-user` updates `/users/uid-user/voiceDrafts/draft-1` attempting to mutate `ownerId` or `createdAt`.
11. **Terminal State Bypass**: User `uid-user` attempts to update `/users/uid-user/workflowHistory/wf-1` from `status: "COMPLETED"` back to `"PROPOSED"`.
12. **Client-Delegated List Scraping**: User `uid-attacker` attempts `list` on `/users/uid-victim/voiceDrafts` or `/users` root collection.
