-- ============================================================================
-- Migration 0003: Precision NUMERIC/DECIMAL Monetary Columns, Revocable Server
-- Sessions & Extended Supplier/Customer/Fee Settings Fields (Non-destructive)
-- ============================================================================

-- 1. Create persistent revocable server_sessions table (stores SHA-256 tokenHash only)
CREATE TABLE IF NOT EXISTS "server_sessions" (
  "id" TEXT NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "uid" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "roleCode" TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "branchId" TEXT NOT NULL,
  "authProvider" TEXT NOT NULL DEFAULT 'server_session',
  "userAgent" TEXT NOT NULL DEFAULT '',
  "ipAddress" TEXT NOT NULL DEFAULT '',
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "revokedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "server_sessions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "server_sessions_tokenHash_key" ON "server_sessions"("tokenHash");
CREATE INDEX IF NOT EXISTS "server_sessions_uid_idx" ON "server_sessions"("uid");
CREATE INDEX IF NOT EXISTS "server_sessions_companyId_expiresAt_idx" ON "server_sessions"("companyId", "expiresAt");

-- 2. Additive columns for Supplier/Customer dual role & fees + Settings flags
ALTER TABLE "farmer_suppliers"
  ADD COLUMN IF NOT EXISTS "isCustomer" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "subjectToFees" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "feeAmount" NUMERIC(18, 4);

ALTER TABLE "credit_customers"
  ADD COLUMN IF NOT EXISTS "subjectToFees" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "feeAmount" NUMERIC(18, 4),
  ADD COLUMN IF NOT EXISTS "linkedSupplierId" TEXT;

ALTER TABLE "produce_items"
  ADD COLUMN IF NOT EXISTS "subjectToFees" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "system_settings"
  ADD COLUMN IF NOT EXISTS "useFeesInSalesInvoice" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "defaultFeeAmount" NUMERIC(18, 4) NOT NULL DEFAULT 100,
  ADD COLUMN IF NOT EXISTS "feeCalculationMode" TEXT NOT NULL DEFAULT 'per_line',
  ADD COLUMN IF NOT EXISTS "showDateColumnInSalesGrid" BOOLEAN NOT NULL DEFAULT true;

-- 3. Convert all monetary, quantity, cost, and rate columns from DOUBLE PRECISION to fixed-point NUMERIC
ALTER TABLE "marketing_centers"
  ALTER COLUMN "commissionRateDefault" TYPE NUMERIC(8, 4) USING ROUND(COALESCE("commissionRateDefault", 5)::numeric, 4);

ALTER TABLE "supplier_groups"
  ALTER COLUMN "defaultCommissionRate" TYPE NUMERIC(8, 4) USING ROUND(COALESCE("defaultCommissionRate", 5)::numeric, 4);

ALTER TABLE "customer_groups"
  ALTER COLUMN "defaultCreditLimit" TYPE NUMERIC(18, 4) USING ROUND(COALESCE("defaultCreditLimit", 0)::numeric, 4),
  ALTER COLUMN "defaultDiscountRate" TYPE NUMERIC(8, 4) USING ROUND(COALESCE("defaultDiscountRate", 0)::numeric, 4);

ALTER TABLE "farmer_suppliers"
  ALTER COLUMN "openingBalance" TYPE NUMERIC(18, 4) USING ROUND(COALESCE("openingBalance", 0)::numeric, 4);

ALTER TABLE "credit_customers"
  ALTER COLUMN "creditLimit" TYPE NUMERIC(18, 4) USING ROUND(COALESCE("creditLimit", 0)::numeric, 4),
  ALTER COLUMN "openingBalance" TYPE NUMERIC(18, 4) USING ROUND(COALESCE("openingBalance", 0)::numeric, 4);

ALTER TABLE "broker_employees"
  ALTER COLUMN "commissionShare" TYPE NUMERIC(8, 4) USING ROUND(COALESCE("commissionShare", 0)::numeric, 4),
  ALTER COLUMN "openingBalance" TYPE NUMERIC(18, 4) USING ROUND(COALESCE("openingBalance", 0)::numeric, 4);

ALTER TABLE "produce_items"
  ALTER COLUMN "defaultPrice" TYPE NUMERIC(18, 4) USING ROUND(COALESCE("defaultPrice", 0)::numeric, 4),
  ALTER COLUMN "ownedStockQty" TYPE NUMERIC(18, 4) USING ROUND(COALESCE("ownedStockQty", 0)::numeric, 4),
  ALTER COLUMN "ownedAvgCost" TYPE NUMERIC(18, 4) USING ROUND(COALESCE("ownedAvgCost", 0)::numeric, 4);

ALTER TABLE "measure_units"
  ALTER COLUMN "approxWeightKg" TYPE NUMERIC(18, 4) USING ROUND(COALESCE("approxWeightKg", 1)::numeric, 4);

ALTER TABLE "currencies"
  ALTER COLUMN "exchangeRate" TYPE NUMERIC(18, 6) USING ROUND(COALESCE("exchangeRate", 1)::numeric, 6);

ALTER TABLE "exchange_rate_history"
  ALTER COLUMN "previousRate" TYPE NUMERIC(18, 6) USING ROUND(COALESCE("previousRate", 1)::numeric, 6),
  ALTER COLUMN "newRate" TYPE NUMERIC(18, 6) USING ROUND(COALESCE("newRate", 1)::numeric, 6);

ALTER TABLE "chart_accounts"
  ALTER COLUMN "openingBalance" TYPE NUMERIC(18, 4) USING ROUND(COALESCE("openingBalance", 0)::numeric, 4);

ALTER TABLE "journal_entries"
  ALTER COLUMN "exchangeRate" TYPE NUMERIC(18, 6) USING ROUND(COALESCE("exchangeRate", 1)::numeric, 6);

ALTER TABLE "journal_entry_lines"
  ALTER COLUMN "exchangeRate" TYPE NUMERIC(18, 6) USING ROUND(COALESCE("exchangeRate", 1)::numeric, 6),
  ALTER COLUMN "debit" TYPE NUMERIC(18, 4) USING ROUND(COALESCE("debit", 0)::numeric, 4),
  ALTER COLUMN "credit" TYPE NUMERIC(18, 4) USING ROUND(COALESCE("credit", 0)::numeric, 4);

ALTER TABLE "cashboxes"
  ALTER COLUMN "openingBalance" TYPE NUMERIC(18, 4) USING ROUND(COALESCE("openingBalance", 0)::numeric, 4);

ALTER TABLE "cashbox_sessions"
  ALTER COLUMN "openingBalance" TYPE NUMERIC(18, 4) USING ROUND(COALESCE("openingBalance", 0)::numeric, 4),
  ALTER COLUMN "expectedIn" TYPE NUMERIC(18, 4) USING ROUND(COALESCE("expectedIn", 0)::numeric, 4),
  ALTER COLUMN "expectedOut" TYPE NUMERIC(18, 4) USING ROUND(COALESCE("expectedOut", 0)::numeric, 4),
  ALTER COLUMN "expectedBalance" TYPE NUMERIC(18, 4) USING ROUND(COALESCE("expectedBalance", 0)::numeric, 4),
  ALTER COLUMN "countedBalance" TYPE NUMERIC(18, 4) USING CASE WHEN "countedBalance" IS NULL THEN NULL ELSE ROUND("countedBalance"::numeric, 4) END,
  ALTER COLUMN "variance" TYPE NUMERIC(18, 4) USING ROUND(COALESCE("variance", 0)::numeric, 4);

ALTER TABLE "cashbox_transfers"
  ALTER COLUMN "amount" TYPE NUMERIC(18, 4) USING ROUND("amount"::numeric, 4),
  ALTER COLUMN "exchangeRate" TYPE NUMERIC(18, 6) USING ROUND(COALESCE("exchangeRate", 1)::numeric, 6),
  ALTER COLUMN "baseAmount" TYPE NUMERIC(18, 4) USING ROUND("baseAmount"::numeric, 4);

ALTER TABLE "consignment_invoices"
  ALTER COLUMN "commissionRate" TYPE NUMERIC(8, 4) USING ROUND(COALESCE("commissionRate", 5)::numeric, 4),
  ALTER COLUMN "manualCommission" TYPE NUMERIC(18, 4) USING CASE WHEN "manualCommission" IS NULL THEN NULL ELSE ROUND("manualCommission"::numeric, 4) END,
  ALTER COLUMN "expenseBags" TYPE NUMERIC(18, 4) USING ROUND(COALESCE("expenseBags", 0)::numeric, 4),
  ALTER COLUMN "expenseLabor" TYPE NUMERIC(18, 4) USING ROUND(COALESCE("expenseLabor", 0)::numeric, 4),
  ALTER COLUMN "expenseGate" TYPE NUMERIC(18, 4) USING ROUND(COALESCE("expenseGate", 0)::numeric, 4),
  ALTER COLUMN "expenseCashAdvance" TYPE NUMERIC(18, 4) USING ROUND(COALESCE("expenseCashAdvance", 0)::numeric, 4),
  ALTER COLUMN "expenseGuard" TYPE NUMERIC(18, 4) USING ROUND(COALESCE("expenseGuard", 0)::numeric, 4),
  ALTER COLUMN "discounts" TYPE NUMERIC(18, 4) USING ROUND(COALESCE("discounts", 0)::numeric, 4),
  ALTER COLUMN "paid" TYPE NUMERIC(18, 4) USING ROUND(COALESCE("paid", 0)::numeric, 4),
  ALTER COLUMN "exchangeRate" TYPE NUMERIC(18, 6) USING ROUND(COALESCE("exchangeRate", 1)::numeric, 6),
  ALTER COLUMN "settledAmount" TYPE NUMERIC(18, 4) USING ROUND(COALESCE("settledAmount", 0)::numeric, 4);

ALTER TABLE "cash_sale_lines"
  ALTER COLUMN "qty" TYPE NUMERIC(18, 4) USING ROUND("qty"::numeric, 4),
  ALTER COLUMN "price" TYPE NUMERIC(18, 4) USING ROUND("price"::numeric, 4),
  ALTER COLUMN "exchangeRate" TYPE NUMERIC(18, 6) USING ROUND(COALESCE("exchangeRate", 1)::numeric, 6);

ALTER TABLE "credit_sale_lines"
  ALTER COLUMN "qty" TYPE NUMERIC(18, 4) USING ROUND("qty"::numeric, 4),
  ALTER COLUMN "price" TYPE NUMERIC(18, 4) USING ROUND("price"::numeric, 4),
  ALTER COLUMN "fees" TYPE NUMERIC(18, 4) USING ROUND(COALESCE("fees", 0)::numeric, 4),
  ALTER COLUMN "exchangeRate" TYPE NUMERIC(18, 6) USING ROUND(COALESCE("exchangeRate", 1)::numeric, 6);

ALTER TABLE "vouchers"
  ALTER COLUMN "amount" TYPE NUMERIC(18, 4) USING ROUND("amount"::numeric, 4),
  ALTER COLUMN "exchangeRate" TYPE NUMERIC(18, 6) USING ROUND(COALESCE("exchangeRate", 1)::numeric, 6);

ALTER TABLE "farmer_settlements"
  ALTER COLUMN "exchangeRate" TYPE NUMERIC(18, 6) USING ROUND(COALESCE("exchangeRate", 1)::numeric, 6),
  ALTER COLUMN "totalAllocated" TYPE NUMERIC(18, 4) USING ROUND(COALESCE("totalAllocated", 0)::numeric, 4),
  ALTER COLUMN "paidAmount" TYPE NUMERIC(18, 4) USING ROUND("paidAmount"::numeric, 4);

ALTER TABLE "settlement_allocations"
  ALTER COLUMN "invoiceNet" TYPE NUMERIC(18, 4) USING ROUND("invoiceNet"::numeric, 4),
  ALTER COLUMN "previouslySettled" TYPE NUMERIC(18, 4) USING ROUND(COALESCE("previouslySettled", 0)::numeric, 4),
  ALTER COLUMN "remainingBefore" TYPE NUMERIC(18, 4) USING ROUND("remainingBefore"::numeric, 4),
  ALTER COLUMN "allocateAmount" TYPE NUMERIC(18, 4) USING ROUND("allocateAmount"::numeric, 4);

ALTER TABLE "owned_inventory_balances"
  ALTER COLUMN "qtyOnHand" TYPE NUMERIC(18, 4) USING ROUND(COALESCE("qtyOnHand", 0)::numeric, 4),
  ALTER COLUMN "avgCost" TYPE NUMERIC(18, 4) USING ROUND(COALESCE("avgCost", 0)::numeric, 4),
  ALTER COLUMN "totalCostValue" TYPE NUMERIC(18, 4) USING ROUND(COALESCE("totalCostValue", 0)::numeric, 4);

ALTER TABLE "owned_inventory_movements"
  ALTER COLUMN "qty" TYPE NUMERIC(18, 4) USING ROUND("qty"::numeric, 4),
  ALTER COLUMN "unitCost" TYPE NUMERIC(18, 4) USING ROUND("unitCost"::numeric, 4),
  ALTER COLUMN "totalCost" TYPE NUMERIC(18, 4) USING ROUND("totalCost"::numeric, 4),
  ALTER COLUMN "balanceQtyAfter" TYPE NUMERIC(18, 4) USING ROUND("balanceQtyAfter"::numeric, 4),
  ALTER COLUMN "avgCostAfter" TYPE NUMERIC(18, 4) USING ROUND("avgCostAfter"::numeric, 4);

ALTER TABLE "consignment_stock_lots"
  ALTER COLUMN "receivedQty" TYPE NUMERIC(18, 4) USING ROUND("receivedQty"::numeric, 4),
  ALTER COLUMN "soldQty" TYPE NUMERIC(18, 4) USING ROUND(COALESCE("soldQty", 0)::numeric, 4),
  ALTER COLUMN "returnedQty" TYPE NUMERIC(18, 4) USING ROUND(COALESCE("returnedQty", 0)::numeric, 4),
  ALTER COLUMN "remainingQty" TYPE NUMERIC(18, 4) USING ROUND("remainingQty"::numeric, 4),
  ALTER COLUMN "commissionRate" TYPE NUMERIC(8, 4) USING ROUND(COALESCE("commissionRate", 5)::numeric, 4),
  ALTER COLUMN "grossSalesAmount" TYPE NUMERIC(18, 4) USING ROUND(COALESCE("grossSalesAmount", 0)::numeric, 4),
  ALTER COLUMN "commissionEarned" TYPE NUMERIC(18, 4) USING ROUND(COALESCE("commissionEarned", 0)::numeric, 4),
  ALTER COLUMN "farmerNetPayable" TYPE NUMERIC(18, 4) USING ROUND(COALESCE("farmerNetPayable", 0)::numeric, 4);

ALTER TABLE "consignment_stock_movements"
  ALTER COLUMN "qty" TYPE NUMERIC(18, 4) USING ROUND("qty"::numeric, 4),
  ALTER COLUMN "salePrice" TYPE NUMERIC(18, 4) USING ROUND(COALESCE("salePrice", 0)::numeric, 4),
  ALTER COLUMN "grossAmount" TYPE NUMERIC(18, 4) USING ROUND(COALESCE("grossAmount", 0)::numeric, 4),
  ALTER COLUMN "commissionAmount" TYPE NUMERIC(18, 4) USING ROUND(COALESCE("commissionAmount", 0)::numeric, 4),
  ALTER COLUMN "farmerNetDelta" TYPE NUMERIC(18, 4) USING ROUND(COALESCE("farmerNetDelta", 0)::numeric, 4),
  ALTER COLUMN "remainingAfter" TYPE NUMERIC(18, 4) USING ROUND("remainingAfter"::numeric, 4);

ALTER TABLE "system_settings"
  ALTER COLUMN "defaultCommissionRate" TYPE NUMERIC(8, 4) USING ROUND(COALESCE("defaultCommissionRate", 5)::numeric, 4);

-- 4. Upgrade double-entry balance trigger variables to NUMERIC(22, 6) for exact Decimal evaluation
CREATE OR REPLACE FUNCTION fn_enforce_journal_entry_balance()
RETURNS TRIGGER AS $$
DECLARE
  line_count INTEGER;
  sum_debit NUMERIC(22, 6);
  sum_credit NUMERIC(22, 6);
BEGIN
  IF NEW."isPosted" = true AND NEW."isDeleted" = false THEN
    SELECT COUNT(*),
           COALESCE(SUM(ROUND("debit" * "exchangeRate", 4)), 0),
           COALESCE(SUM(ROUND("credit" * "exchangeRate", 4)), 0)
    INTO line_count, sum_debit, sum_credit
    FROM "journal_entry_lines"
    WHERE "journalEntryId" = NEW."id";

    IF line_count < 2 THEN
      RAISE EXCEPTION 'Unbalanced or incomplete journal entry %: at least 2 lines required (found %)', NEW."entryNo", line_count;
    END IF;

    IF sum_debit <= 0 OR ABS(sum_debit - sum_credit) > 0.05 THEN
      RAISE EXCEPTION 'Unbalanced journal entry %: debit=% does not equal credit=%', NEW."entryNo", sum_debit, sum_credit;
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
