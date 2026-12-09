-- ============================================================================
-- Migration 0004: 4-Stage Approval Lifecycle, FIFO Inventory Cost Layers,
-- Consignment Damage Tracking, Farmer Advances, Sync Audit Log & Immutability
-- Non-destructive & idempotent migration.
-- ============================================================================

-- 1. Consignment Invoices & Farmer Settlements & Journal Entries lifecycle columns
ALTER TABLE "consignment_invoices"
  ADD COLUMN IF NOT EXISTS "reviewedBy" TEXT,
  ADD COLUMN IF NOT EXISTS "reviewedAt" TEXT;

ALTER TABLE "farmer_settlements"
  ADD COLUMN IF NOT EXISTS "reviewedBy" TEXT,
  ADD COLUMN IF NOT EXISTS "reviewedAt" TEXT,
  ADD COLUMN IF NOT EXISTS "approvedAt" TEXT,
  ADD COLUMN IF NOT EXISTS "postedAt" TEXT,
  ADD COLUMN IF NOT EXISTS "version" INTEGER NOT NULL DEFAULT 1;

ALTER TABLE "journal_entries"
  ADD COLUMN IF NOT EXISTS "lifecycleStatus" TEXT NOT NULL DEFAULT 'draft',
  ADD COLUMN IF NOT EXISTS "reviewedBy" TEXT,
  ADD COLUMN IF NOT EXISTS "reviewedAt" TEXT,
  ADD COLUMN IF NOT EXISTS "approvedBy" TEXT,
  ADD COLUMN IF NOT EXISTS "approvedAt" TEXT,
  ADD COLUMN IF NOT EXISTS "version" INTEGER NOT NULL DEFAULT 1;

-- Safely backfill lifecycleStatus on existing journal_entries without firing immutability block
ALTER TABLE "journal_entries" DISABLE TRIGGER trg_je_immutable_posted;
UPDATE "journal_entries"
SET "lifecycleStatus" = CASE
  WHEN "isReversed" = true THEN 'reversed'
  WHEN "isPosted" = true THEN 'posted'
  ELSE 'draft'
END
WHERE "lifecycleStatus" = 'draft' AND ("isPosted" = true OR "isReversed" = true);
ALTER TABLE "journal_entries" ENABLE TRIGGER trg_je_immutable_posted;

-- 2. FIFO Cost Layers Table for Agency-Owned Inventory
CREATE TABLE IF NOT EXISTS "owned_inventory_cost_layers" (
  "id" TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "warehouseId" TEXT NOT NULL,
  "itemId" TEXT NOT NULL,
  "receiptMovementId" TEXT NOT NULL,
  "receivedDate" TEXT NOT NULL,
  "unitCost" NUMERIC(18, 4) NOT NULL,
  "originalQty" NUMERIC(18, 4) NOT NULL,
  "remainingQty" NUMERIC(18, 4) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "owned_inventory_cost_layers_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "chk_owned_fifo_layer_non_negative" CHECK ("originalQty" > 0 AND "remainingQty" >= 0 AND "remainingQty" <= "originalQty" AND "unitCost" >= 0),
  CONSTRAINT "owned_inventory_cost_layers_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "owned_inventory_cost_layers_warehouseId_fkey" FOREIGN KEY ("warehouseId") REFERENCES "inventory_warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "owned_inventory_cost_layers_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "produce_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "owned_inventory_cost_layers_lookup_idx"
  ON "owned_inventory_cost_layers" ("companyId", "warehouseId", "itemId", "receivedDate");

ALTER TABLE "owned_inventory_movements"
  ADD COLUMN IF NOT EXISTS "fifoCostTotal" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "valuationMethod" TEXT NOT NULL DEFAULT 'MWAC';

-- 3. Consignment Damage / Spoilage Tracking & Updated Conservation Law
ALTER TABLE "consignment_stock_lots"
  ADD COLUMN IF NOT EXISTS "damagedQty" NUMERIC(18, 4) NOT NULL DEFAULT 0;

ALTER TABLE "consignment_stock_lots"
  DROP CONSTRAINT IF EXISTS "chk_consignment_lot_quantities";

ALTER TABLE "consignment_stock_lots"
  ADD CONSTRAINT "chk_consignment_lot_quantities" CHECK (
    "receivedQty" >= 0
    AND "soldQty" >= 0
    AND "returnedQty" >= 0
    AND "damagedQty" >= 0
    AND "remainingQty" >= 0
    AND ABS("remainingQty" - ("receivedQty" - "soldQty" - "returnedQty" - "damagedQty")) < 0.0001
  );

-- 4. Farmer Cash & In-Kind Advances Table (سلف المزارعين النقدية والعينية)
CREATE TABLE IF NOT EXISTS "farmer_advances" (
  "id" TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "branchId" TEXT,
  "advanceNo" INTEGER NOT NULL,
  "supplierId" TEXT NOT NULL,
  "supplierName" TEXT NOT NULL,
  "advanceKind" TEXT NOT NULL DEFAULT 'cash',
  "date" TEXT NOT NULL,
  "itemId" TEXT,
  "itemName" TEXT,
  "qty" NUMERIC(18, 4),
  "unitCost" NUMERIC(18, 4),
  "amount" NUMERIC(18, 4) NOT NULL,
  "currencyCode" TEXT NOT NULL DEFAULT 'YER',
  "exchangeRate" NUMERIC(18, 6) NOT NULL DEFAULT 1,
  "cashboxId" TEXT,
  "settledAmount" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  "status" TEXT NOT NULL DEFAULT 'draft',
  "settlementId" TEXT,
  "journalEntryId" TEXT,
  "notes" TEXT NOT NULL DEFAULT '',
  "createdBy" TEXT,
  "approvedBy" TEXT,
  "postedBy" TEXT,
  "version" INTEGER NOT NULL DEFAULT 1,
  "isDeleted" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "farmer_advances_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "chk_farmer_advance_amounts" CHECK ("amount" > 0 AND "settledAmount" >= 0 AND "settledAmount" <= "amount" AND "exchangeRate" > 0),
  CONSTRAINT "farmer_advances_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "farmer_advances_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "farmer_suppliers"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "farmer_advances_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "produce_items"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "farmer_advances_companyId_advanceNo_key"
  ON "farmer_advances" ("companyId", "advanceNo");
CREATE INDEX IF NOT EXISTS "farmer_advances_companyId_supplierId_idx"
  ON "farmer_advances" ("companyId", "supplierId");

-- 5. Sync Audit Logs Table (for offline/online queue idempotency & conflict resolution audit)
CREATE TABLE IF NOT EXISTS "sync_audit_logs" (
  "id" TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "operationId" TEXT NOT NULL,
  "entityType" TEXT NOT NULL,
  "entityId" TEXT NOT NULL,
  "actionType" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "expectedVersion" INTEGER,
  "serverVersion" INTEGER,
  "details" TEXT NOT NULL DEFAULT '',
  "actorUid" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "sync_audit_logs_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "sync_audit_logs_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "sync_audit_logs_companyId_createdAt_idx"
  ON "sync_audit_logs" ("companyId", "createdAt");
CREATE INDEX IF NOT EXISTS "sync_audit_logs_companyId_operationId_idx"
  ON "sync_audit_logs" ("companyId", "operationId");

-- 6. Immutability Protection on Posted Vouchers (Allow only explicit reversal)
CREATE OR REPLACE FUNCTION fn_protect_posted_voucher()
RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD."isPosted" = true THEN
      RAISE EXCEPTION 'Posted voucher % cannot be deleted physically; issue a reversal instead.', OLD."voucherNo";
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' AND OLD."isPosted" = true THEN
    IF NEW."isPosted" = true
       AND NEW."status" IN ('reversed', 'posted')
       AND NEW."amount" = OLD."amount"
       AND NEW."partyId" = OLD."partyId"
       AND NEW."cashboxId" = OLD."cashboxId"
       AND NEW."date" = OLD."date"
       AND NEW."type" = OLD."type"
       AND NEW."currencyCode" = OLD."currencyCode"
       AND NEW."exchangeRate" = OLD."exchangeRate"
       AND NEW."isDeleted" = OLD."isDeleted" THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'Posted voucher % cannot be modified directly; issue a reversal voucher instead.', OLD."voucherNo";
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_voucher_immutable_posted ON "vouchers";
CREATE TRIGGER trg_voucher_immutable_posted
  BEFORE UPDATE OR DELETE ON "vouchers"
  FOR EACH ROW
  EXECUTE FUNCTION fn_protect_posted_voucher();
