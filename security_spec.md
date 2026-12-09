# Security Specification & Dirty Dozen Adversarial Payloads — FARMER TRUST ERP

## 1. Data Invariants
1. **Authenticated & Verified Access Only:** No unauthenticated or unverified-email reads/writes anywhere.
2. **Global Default-Deny:** Catch-all `match /{document=**} { allow read, write: if false; }` at the top.
3. **Strict Path & ID Validation:** Every single-document operation (`get`, `create`, `update`, `delete`) validates `isValidId()` (`^[a-zA-Z0-9_\-]+$`, `<= 128` chars).
4. **No Self-Assigned or Static Hardcoded Privileges:** Zero hardcoded static admin emails exist anywhere in rules or application code. Regular users creating `/users/{userId}` can only receive `roleCode == 'sales_entry'` unless created by a verified persisted admin (`/admins/{uid}`), and cannot modify `roleCode`, `isActive`, `companyId`, `branchId`, or `centerId` on update.
5. **PII Isolation:** `email`, `phone`, `lastLoginAt` live solely under `/users/{userId}/private/{docId}` readable only by the owner or verified admin.
6. **Master Gate & Tenant Isolation:** Every company subcollection record requires an existing parent `/companies/{companyId}`, matching `companyId`, matching `ownerId`, and verified ownership/membership.
7. **List Query Safety (No `get()`/`exists()`):** Every `allow list` checks `resource.data` directly (`resource.data.ownerId == request.auth.uid`).
8. **Temporal Integrity & Immutability:** `createdAt == request.time` on create, `updatedAt == request.time` on create/update, and `createdAt`, `createdBy`, `ownerId`, `companyId`, `id`, `entityType` are immutable on update.
9. **Append-Only Audit & Versioning:** `auditLogs` and `recordVersions` forbid all updates and deletes (`allow update, delete: if false;`).
10. **Terminal State Locking:** `invoices`, `settlements`, `journalEntries`, and `cashboxSessions` reaching terminal status (`reversed`, `cancelled`, `closed`) reject further non-admin mutations.

## 2. The "Dirty Dozen" Adversarial Payloads (Must All Be Rejected with PERMISSION_DENIED)
1. **Unauthenticated Invoice Read:** `GET /companies/comp-1/invoices/inv-1` with `auth = null`.
2. **Unverified Email Admin Spoof:** `GET /companies/comp-1/invoices/inv-1` with `email_verified = false` or claiming admin without persisted `/admins/{uid}` record.
3. **Self-Assigned Super Admin on Signup:** `CREATE /users/u1` with `roleCode: 'super_admin'`.
4. **Privilege Escalation Update:** Non-admin owner sends `UPDATE /users/u1` changing `roleCode: 'super_admin'`.
5. **Cross-User PII Leak:** Non-admin `u2` calls `GET /users/u1/private/info`.
6. **Shadow Ghost Field Injection:** `CREATE /companies/comp-1/invoices/inv-x` containing extra field `isApprovedBypass: true`.
7. **Cross-Tenant Ownership Spoof:** User `u2` creates `/companies/comp-1/vouchers/v-x` setting `ownerId: 'u1'`.
8. **ID Poisoning Attack:** `CREATE /companies/comp-1/invoices/inv..$$bad` with invalid chars or `> 128` length.
9. **Client Timestamp Forgery:** `CREATE /companies/comp-1/invoices/inv-x` passing static ISO string or past timestamp instead of `request.time`.
10. **Audit Log Tampering:** Any user attempts `UPDATE` or `DELETE` on `/companies/comp-1/auditLogs/log-1`.
11. **Terminal Document Mutation:** Non-admin attempts `UPDATE` on `/companies/comp-1/invoices/inv-rev` where existing `status == 'reversed'`.
12. **Blanket Collection Scrape:** Unrelated user `u2` runs `LIST /companies/comp-1/suppliers` without owning `resource.data.ownerId`.
