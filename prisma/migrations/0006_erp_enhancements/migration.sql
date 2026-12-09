-- Enhancement migration for #8, #10, #11, #12, #15, #18, #19, #20

-- #18, #19, #20: Supplier commissionRate override + SMS & WhatsApp opt-in flags
ALTER TABLE "farmer_suppliers"
  ADD COLUMN IF NOT EXISTS "commissionRate" DECIMAL(8,4),
  ADD COLUMN IF NOT EXISTS "enableSms" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "enableWhatsApp" BOOLEAN NOT NULL DEFAULT false;

-- #19, #20: Customer SMS & WhatsApp opt-in flags
ALTER TABLE "credit_customers"
  ADD COLUMN IF NOT EXISTS "enableSms" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "enableWhatsApp" BOOLEAN NOT NULL DEFAULT false;

-- #19, #20: Broker / Employee SMS & WhatsApp opt-in flags
ALTER TABLE "broker_employees"
  ADD COLUMN IF NOT EXISTS "enableSms" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "enableWhatsApp" BOOLEAN NOT NULL DEFAULT false;

-- #8, #10, #11, #15: System settings enhancements
ALTER TABLE "system_settings"
  ADD COLUMN IF NOT EXISTS "postInvoiceWithdrawalsAsTotal" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "showCollectorsInCashboxList" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "mainCashboxAccountId" TEXT,
  ADD COLUMN IF NOT EXISTS "cashShortageAccountId" TEXT,
  ADD COLUMN IF NOT EXISTS "cashSurplusAccountId" TEXT,
  ADD COLUMN IF NOT EXISTS "invoiceExpenseConfigs" JSONB;

-- #12: Allow repeating invoice refNo ONLY for the same supplier (enforced in repository/application layer)
DROP INDEX IF EXISTS "consignment_invoices_companyId_refNo_key";
CREATE INDEX IF NOT EXISTS "consignment_invoices_companyId_refNo_idx" ON "consignment_invoices"("companyId", "refNo");
CREATE INDEX IF NOT EXISTS "consignment_invoices_companyId_supplierId_refNo_idx" ON "consignment_invoices"("companyId", "supplierId", "refNo");
