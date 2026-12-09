# FarmerTrust ERP — Production Readiness & Verification Walkthrough

**Date:** 2026-12-04  
**Scope:** End-to-end production hardening, migration `0005_restore_immutability_bypass`, TypeScript/UI contract alignment, live server verification, and comprehensive engineering documentation for **FarmerTrust ERP v3.0.0**.

---

# Security Summary

- **PWA Cache Hygiene (`SEC-01`):** Restricted `/api/.*` routes in `vite.config.ts` to `NetworkOnly` so authenticated responses, tokens, and accounting ledgers are never stored in Workbox Cache Storage.
- **Production Fail-Fast Secrets (`SEC-02`):** `src/server/authMiddleware.ts` and `src/core/cryptoService.ts` enforce mandatory strong `AUTH_TOKEN_SECRET` and `BACKUP_ENCRYPTION_KEY` in `NODE_ENV=production` (no insecure runtime key generation).
- **Strict Input Validation (`SEC-03`):** Applied `Zod` schemas (`src/core/validationSchemas.ts`) across `/api/erp/*`, `/api/inventory/*`, `/api/consignment/*`, `/api/backup/*`, and `/api/sync/*`.
- **Multi-Tenant Scope & Active Session Checks (`SEC-04`, `SEC-05`):** Enforced `companyId`, `branchId`, and `centerId` isolation in `requireTenantScope`; validated database-backed `erpUser.isActive` and `ServerSession.revokedAt` in `requireAuth`; supported `scrypt` password credentials when creating users via `POST /api/erp/users`.
- **Posted Immutability & Transactional Restore (`SEC-06`, `BAK-01`):** Protected posted journal entries and posted vouchers via PostgreSQL triggers (`trg_je_immutable_posted`, `trg_je_line_immutable_posted`, `trg_voucher_immutable_posted`), updated via migration `0005_restore_immutability_bypass` to allow transaction-local `set_config('app.bypass_immutability', 'on', true)` exclusively during server-side transactional restore (`restoreCompanyBackupTransactionally`), preventing `SQLSTATE 55006` without requiring `ALTER TABLE` or superuser privileges.

---

## PoC Verification

All checks below were executed after all code edits and passed cleanly:

### 1. Automated Test Suite (`npm test` -> `vitest run`)
- **Result:** **5 test files passed (5), 28 tests passed (28), 0 failed** (Duration: `16.05s`)
  - `src/core/__tests__/enterprise.audit.test.ts`: **6/6 passed**
    - Security (production fail-fast secrets, disabled DB user rejection, `centerId` isolation, PWA `NetworkOnly`).
    - 4-stage `Draft -> Review -> Approved -> Posted` workflow, Maker-Checker SoD, and SQL trigger immutability on posted vouchers.
    - Real FIFO cost-layer COGS depletion, warehouse transfer, sale/purchase returns, and concurrent `SELECT ... FOR UPDATE` consignment lock.
    - Server-side `AES-256-GCM` PostgreSQL backup export, intentional deletion, transactional restore with pre-restore safety snapshot, and balanced post-restore Trial Balance.
    - Offline sync replay idempotency, `409 Conflict` version mismatch, `forceRebase` resolution, and persistent `SyncAuditLog`.
    - 16-step end-to-end agency scenario (Dual `مورد عميل`, fees, farmer advances without double deduction, consignment damage/return, FIFO settlement, customer receipt voucher, and balanced 4 Financial Statements).
  - `src/core/__tests__/phase3.integration.test.ts`: **10/10 passed**
  - `src/core/__tests__/erp.test.ts`: **5/5 passed**
  - `src/core/__tests__/themes.test.ts`: **4/4 passed**
  - `src/core/__tests__/feesAndSuppliers.test.ts`: **3/3 passed**

### 2. Static Type Check & Production Bundle
- **`lint_applet` (`tsc --noEmit`):** Exited with **0 errors** after resolving UI/API property contracts in `InventoryConsignmentScreen.tsx`, `FinancialStatementsCenter.tsx`, `src/types/accounting.ts`, `src/core/accountingEngine.ts`, `src/services/erpApiClient.ts`, `src/repositories/prismaSeedAndMappers.ts`, and `src/server/app.ts`.
- **`compile_applet` (`vite build`):** **Succeeded**, producing production assets and PWA service worker (`dist/sw.js`).

### 3. Live Dev Server Verification (`http://127.0.0.1:3000`)
- **`GET /api/health`** -> `200 OK`:
  ```json
  {"status":"ok","service":"FARMER TRUST ERP","version":"3.0.0","dataBackendMode":"postgresql_primary","postgres":{"ok":true,"mode":"pglite_embedded","latencyMs":1132}}
  ```
- **`GET /api/erp/invoices` (unauthenticated)** -> `401 Unauthorized`:
  ```json
  {"error":"Unauthorized: Valid session or Bearer token required."}
  ```
- **`GET /api/auth/status`** -> `200 OK`:
  ```json
  {"bootstrapClaimed":false,"hasEnvPasscode":false,"requiresFirstRunSetup":true}
  ```
- **`GET /@vite/client`** -> `200 OK` (zero-WebSocket preview shim)
- **`GET /` & `GET /manifest.webmanifest`** -> `200 OK`

> **Environment Transparency Note:** Native PostgreSQL binaries (`postgres`/`psql`/`pg_dump`) are not installed inside this Linux container and the sandbox supervisor points `DATABASE_URL` to `:5433`; therefore, the container runtime and Vitest suite run against PostgreSQL-compatible `@electric-sql/pglite` with migrations `0001`–`0005` applied, while Windows production servers deploy directly against local PostgreSQL 15/16+ without Docker via `scripts/windows/setup-postgres.ps1` and `scripts/windows/start-erp.bat`.
