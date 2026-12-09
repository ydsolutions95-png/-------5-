# FarmerTrust ERP — Baseline Audit, Gap Analysis & Migration Plan (v4.0)

## 1. Executive Summary
This document records the verified codebase inspection of **FarmerTrust ERP** prior to integrating the **Commercial Trading, Procurement, Commercial Sales, and Multi-Warehouse/Location Inventory Management System** alongside the existing **Agricultural Agency & Farmer Consignment System (`FARMER_CONSIGNMENT`)**.

- **Baseline Test Suite Status**: 7/7 test files, 42/42 tests passing (`npx vitest run`).
- **Authoritative Data Store**: PostgreSQL (`Prisma 6.16.3` via `src/db/prisma.ts`, `PGlite` embedded dev/test + standard PostgreSQL 16+ in production; `DATA_BACKEND_MODE = 'postgresql_primary'`).
- **Firestore Role**: Authentication verification (`verifyFirebaseIdToken`) and optional secondary cloud backup mirror (`src/services/firestoreRepository.ts`). **PostgreSQL remains the single source of truth.**

---

## 2. Inspected Project Architecture

| Layer | File(s) | Current Responsibility |
|---|---|---|
| Entry / Server | `server.ts`, `src/server/app.ts` (2,681 lines) | Express 4 + Vite middleware (port 3000), auto-backup scheduler, RBAC-protected REST endpoints |
| Auth & Tenant Scope | `src/server/authMiddleware.ts` | HMAC-signed server sessions (`ServerSession`), Firebase ID token verification, `requireAuth`, `requireTenantScope`, `requirePermission`, `requireRole` |
| DB Connection & ACID | `src/db/prisma.ts`, `src/db/transactions.ts` | `withDbTransaction`, `assertTenantScope`, `assertJournalBalanced`, `assertPeriodOpenInDb`, migration runner |
| Schema & Migrations | `prisma/schema.prisma` (1,291 lines), `prisma/migrations/0001..0007` | Multi-company/branch/period COA, Journals, Vouchers, Consignment Invoices, Farmer Settlements, Advances, Owned Inventory (balances, FIFO cost layers, movements), Consignment Lots & Movements |
| Repository & Seeding | `src/repositories/prismaErpRepository.ts` (7,517 lines), `prismaSeedAndMappers.ts`, `contracts.ts` | Transactional persistence, `FOR UPDATE` row locking, idempotency on owned/consignment stock, company seeding |
| Core Accounting Engine | `src/core/accountingEngine.ts`, `src/core/decimalMath.ts` | Double-entry generation for Consignment Invoices, Settlements, Cashbox Transfers, Reversals, Financial Statements |
| Security & Validation | `src/core/rbac.ts`, `src/core/validationSchemas.ts` | 6 system roles, 46 granular permissions, Maker-Checker SoD, Zod validation schemas |
| Frontend SPA | `src/App.tsx`, `src/services/erpApiClient.ts`, `src/components/*` | RTL Arabic ERP interface (`SidebarNav.tsx`, `ItemsScreen.tsx`, `UnitsScreen.tsx`, `InventoryConsignmentScreen.tsx`, `AgencyReports.tsx`, etc.) |

---

## 3. Gap Analysis: Current State vs. Target v4.0 Unified ERP

1. **Product Catalog & Unit Conversions**:
   - `ProduceItem` lacks `nameEn`, `description`, `barcode`, `minStockQty`, `reorderPoint`, `maxStockQty`, `valuationPolicy` (`FIFO`/`MWAC`), `trackBatches`, `trackExpiry`, `sellByWeight`, `allowFractional`, and expanded commercial categories (`مواد تغليف`, `مستلزمات زراعية`, `منتجات أخرى`).
   - Missing `ProductUnitConversion` table to convert purchase/sales packaging units to base stock unit while freezing `originalUnit`, `originalQty`, and `conversionFactor` on historical lines/movements.

2. **Multi-Warehouse, Locations, Reservations & Ownership Transfer**:
   - `InventoryWarehouse` lacks `managerName`, `address`, `warehouseType`, `allowReceipt`, `allowIssue`, `allowTransfer`.
   - Missing `WarehouseLocation` (zones: `receiving`, `sorting`, `storage`, `picking`, `returns`, `damaged`, `virtual`).
   - `OwnedInventoryBalance` tracks only `qtyOnHand` without `reservedQty`, `qcPendingQty`, `damagedQty`, `nonSellableQty`.
   - Missing `InventoryReservation` (for Sales Orders), `StockCount` + `StockCountLine` (formal freeze/count/variance/post cycle separating Owned vs. Consignment), and `OwnershipTransfer` + `OwnershipTransferLine` (only legal path to convert `FARMER_CONSIGNMENT` <-> `AGENCY_OWNED` with financial GL entry).

3. **Full Commercial Procurement Cycle**:
   - Missing `PurchaseRequest`, `PurchaseOrder`, `GoodsReceipt` (with QC `acceptedQty`/`rejectedQty`), `PurchaseInvoice` (Credit/Cash/Mixed + duplicate vendor invoice prevention), `PurchaseExpenseAllocation` (Landed Costs by `value` / `qty` / `weight` / `manual` capitalized into FIFO layers & MWAC), `PurchaseReturn`, and `VendorDebitCreditNote`.

4. **Full Commercial Sales Cycle**:
   - Currently only `ConsignmentInvoice` exists for farmer trust goods.
   - Missing `SalesQuotation`, `SalesOrder` (with stock reservations), `SalesDelivery`, `CommercialSalesInvoice` (direct cash/credit/mixed POS & SO-linked, discount limit guard, real FIFO/MWAC COGS & gross margin), `SalesReturn` (restores good stock at historical COGS, routes damaged to damaged location, reverses GL), and `SalesCreditNote`.

5. **Governance, Posting Map, Numbering & RBAC Extensions**:
   - Missing `DocumentSequence`, `IdempotencyRecord`, and `AccountingPostingMap`.
   - Need specialized commercial roles (`company_manager`, `branch_manager`, `purchase_manager`, `purchase_officer`, `sales_manager`, `sales_officer`, `warehouse_keeper`, `inventory_controller`, `accountant`, `financial_reviewer`) and scoped user limits (`maxDiscountPercent`, `maxApprovalAmount`, `allowNegativeStockOverride`, `allowedWarehouseIds`) alongside existing 6 roles.
   - Need new COA system accounts: `110402` (GRNI / بضاعة مستلمة غير مفوترة), `110403` (مخزون تالف / غير صالح), `5104` (فروقات وعجز المخزون), `4104` (مردودات ومسموحات المبيعات أو فائض المخزون).

---

## 4. Non-Destructive Migration Plan (`0008_unified_commercial_procurement_sales_inventory`)

- **Strategy**: Strictly **additive** `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` and `CREATE TABLE IF NOT EXISTS` statements inside `prisma/migrations/0008_unified_commercial_procurement_sales_inventory/migration.sql`.
- **Backward Compatibility**: All new columns on `produce_items`, `inventory_warehouses`, `owned_inventory_balances`, `owned_inventory_cost_layers`, `owned_inventory_movements`, `erp_users`, `role_definitions` have safe defaults or nullable definitions so 100% of existing records, queries, and tests remain intact.
- **Database Integrity**:
  - `CHECK` constraints ensuring non-negative quantities, costs, and balanced reservations.
  - PostgreSQL immutability trigger (`fn_protect_posted_commercial_doc`) preventing direct deletion or tampering of posted commercial purchases, sales, returns, stock counts, and ownership transfers (requiring formal reversal).
  - Row-level locking (`SELECT ... FOR UPDATE`) inside `withDbTransaction` on balances, reservations, and FIFO cost layers.

---

## 5. Rollback Plan

If migration `0008` must be rolled back in staging/production prior to commercial go-live:
1. Take a full PostgreSQL snapshot (`pg_dump` or `BackupSnapshot`).
2. Verify zero posted commercial documents exist in `purchase_invoices`, `commercial_sales_invoices`, `stock_counts`, and `ownership_transfers`.
3. Drop newly added triggers (`trg_*_immutable_posted`), new tables (`sales_*`, `purchase_*`, `goods_receipts*`, `stock_count*`, `ownership_transfer*`, `inventory_reservations`, `warehouse_locations`, `product_unit_conversions`, `document_sequences`, `idempotency_records`, `accounting_posting_maps`), and revert added columns via `ALTER TABLE ... DROP COLUMN IF EXISTS`.
4. Restore `prisma/schema.prisma` to revision prior to `0008` and run `npx prisma generate`.

---

## 6. Verification Matrix (Post-Implementation)
- **Existing Regression**: 42/42 existing tests must pass unchanged.
- **New Automated Integration Suite** (`src/core/__tests__/commercialErp.integration.test.ts`):
  1. Strict `AGENCY_OWNED` vs `FARMER_CONSIGNMENT` isolation + formal `OwnershipTransfer` GL posting.
  2. Product unit conversion factor persistence & historical immutability.
  3. Full Procurement cycle: PR -> PO -> multi-GRN with QC -> over-receipt guard -> Purchase Invoice + Landed Cost capitalization -> Purchase Return.
  4. Full Commercial Sales cycle: Quotation -> Sales Order (Reservation) -> Delivery -> Commercial Invoice (FIFO/MWAC COGS & Gross Margin) + Direct Sale + Sales Return (good vs damaged locations).
  5. Concurrency race test (`Promise.all` parallel sales exceeding stock -> 1 succeeds, 1 rejected cleanly with 422, zero negative stock).
  6. Physical Stock Count workflow (Owned vs Consignment separated) + RBAC/SoD enforcement + GL Trial Balance & Inventory-to-GL exact reconciliation.
