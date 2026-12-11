# MotorBoy Studio Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. Every document across `shopKnowledge`, `studyNotes`, `workbenchProgress`, `commerceItems`, `creativeAssets`, and `agentEvals` is strictly restricted to the sole verified account owner (`request.auth.token.email == 'sirisakkhacha@gmail.com'` AND `request.auth.token.email_verified == true` AND `ownerId == request.auth.uid`).
2. `ownerId` and `createdAt` are immutable once created (`incoming().ownerId == existing().ownerId` and `incoming().createdAt == existing().createdAt`).
3. All `createdAt` (on create) and `updatedAt` (on create/update) MUST strictly equal server `request.time`.
4. All document IDs MUST match `^[a-zA-Z0-9_\-]+$` and be <= 128 characters.
5. Every string has an explicit `.size()` bound, every array is bounded in length with element type validation, and shadow/ghost fields are blocked by `keys().hasOnly(...)` and `affectedKeys().hasOnly(...)`.
6. Once an `agentEvals` document reaches terminal status `'archived'`, further client updates are blocked.
7. Blanket reads and unverified list queries are forbidden; every `allow list` validates `isAccountOwner() && resource.data.ownerId == request.auth.uid`.

## 2. Dirty Dozen Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Unauthenticated Read**: `GET /shopKnowledge/kb1` with `auth == null`.
2. **Non-Owner Google Account Access**: `CREATE` or `LIST /shopKnowledge` as `other.user@gmail.com` (`email_verified: true`) — rejected by `isAccountOwner()`.
3. **Owner Email Spoofing Attack**: `GET` or `CREATE /shopKnowledge/kb1` with `email: "sirisakkhacha@gmail.com"` and `email_verified: false` — rejected by `isVerified()`.
4. **Cross-Tenant List Scraping**: `LIST /shopKnowledge` without `ownerId == request.auth.uid`.
5. **Identity Spoofing on Create**: `CREATE /studyNotes/n1` with `ownerId: "victim-uid"`.
6. **Shadow Field Injection**: `CREATE /commerceItems/c1` including `isAdmin: true`.
7. **Document ID Poisoning**: `CREATE /studyNotes/../../etc/passwd` or 500-char ID.
8. **Timestamp Forgery**: `CREATE /workbenchProgress/u1` with client timestamp != `request.time`.
9. **Immutable Field Tampering**: `UPDATE /shopKnowledge/kb1` modifying `ownerId` or `createdAt`.
10. **Value Poisoning on Update**: `UPDATE /commerceItems/c1` setting `costPrice: "not-a-number"` or 10KB `partName`.
11. **Array Overflow**: `CREATE /studyNotes/n2` with `tags` array exceeding 20 elements or non-string first element.
12. **Terminal State Violation & Catch-All Write**: `UPDATE /agentEvals/e1` when `existing().status == "archived"`, or `CREATE /unknownCollection/x1`.
