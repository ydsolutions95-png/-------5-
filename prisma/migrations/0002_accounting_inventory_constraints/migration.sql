-- ============================================================================
-- Migration 0002: PostgreSQL Financial, Inventory & Consignment Invariants
-- Additive only — preserves all existing tables and data.
-- ============================================================================

-- 1. Partial Unique Idempotency Index for Non-Reversed Active Journal Entries
CREATE UNIQUE INDEX IF NOT EXISTS "uq_journal_entries_active_source_ref"
  ON "journal_entries" ("companyId", "sourceRefKey")
  WHERE "sourceRefKey" IS NOT NULL AND "isDeleted" = false AND "isReversed" = false;

-- 2. Double-Entry Line Level Checks
ALTER TABLE "journal_entry_lines"
  ADD CONSTRAINT "chk_je_line_amounts"
  CHECK ("debit" >= 0 AND "credit" >= 0 AND NOT ("debit" > 0 AND "credit" > 0) AND "exchangeRate" > 0);

-- 3. Deferred Trigger: Enforce Balanced Double-Entry Upon Posting
CREATE OR REPLACE FUNCTION fn_enforce_journal_entry_balance()
RETURNS TRIGGER AS $$
DECLARE
  line_count INTEGER;
  sum_debit DOUBLE PRECISION;
  sum_credit DOUBLE PRECISION;
BEGIN
  IF NEW."isPosted" = true AND NEW."isDeleted" = false THEN
    SELECT COUNT(*),
           COALESCE(SUM("debit" * "exchangeRate"), 0),
           COALESCE(SUM("credit" * "exchangeRate"), 0)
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

DROP TRIGGER IF EXISTS trg_je_balance_check ON "journal_entries";
CREATE CONSTRAINT TRIGGER trg_je_balance_check
  AFTER INSERT OR UPDATE ON "journal_entries"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  EXECUTE FUNCTION fn_enforce_journal_entry_balance();

-- 4. Immutability Trigger: Posted Journal Entries Cannot Be Edited Directly (Must Reverse)
CREATE OR REPLACE FUNCTION fn_protect_posted_journal_entry()
RETURNS TRIGGER AS $$
BEGIN
  IF OLD."isPosted" = true THEN
    -- Only allow marking an unreversed posted entry as reversed via an explicit reversal link
    IF OLD."isReversed" = false AND NEW."isReversed" = true
       AND NEW."reversalEntryId" IS NOT NULL
       AND NEW."isPosted" = true
       AND NEW."date" = OLD."date"
       AND NEW."entryNo" = OLD."entryNo"
       AND NEW."companyId" = OLD."companyId"
       AND NEW."currencyCode" = OLD."currencyCode"
       AND NEW."exchangeRate" = OLD."exchangeRate"
       AND NEW."isDeleted" = false THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'Posted journal entry % cannot be modified or unposted directly; issue a reversal journal entry instead.', OLD."entryNo";
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_je_immutable_posted ON "journal_entries";
CREATE TRIGGER trg_je_immutable_posted
  BEFORE UPDATE ON "journal_entries"
  FOR EACH ROW
  EXECUTE FUNCTION fn_protect_posted_journal_entry();

CREATE OR REPLACE FUNCTION fn_protect_posted_journal_lines()
RETURNS TRIGGER AS $$
DECLARE
  parent_posted BOOLEAN;
BEGIN
  SELECT "isPosted" INTO parent_posted FROM "journal_entries" WHERE "id" = OLD."journalEntryId";
  IF parent_posted = true THEN
    RAISE EXCEPTION 'Cannot update or delete lines of a posted journal entry (%).', OLD."journalEntryId";
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_je_line_immutable_posted ON "journal_entry_lines";
CREATE TRIGGER trg_je_line_immutable_posted
  BEFORE UPDATE OR DELETE ON "journal_entry_lines"
  FOR EACH ROW
  EXECUTE FUNCTION fn_protect_posted_journal_lines();

-- 5. Strict Scope & Non-Negative Guarantees for Agency-Owned Inventory
ALTER TABLE "owned_inventory_balances"
  ADD CONSTRAINT "chk_owned_inventory_scope" CHECK ("inventoryScope" = 'OWNED'),
  ADD CONSTRAINT "chk_owned_inventory_non_negative" CHECK ("qtyOnHand" >= 0 AND "avgCost" >= 0 AND "totalCostValue" >= 0);

ALTER TABLE "owned_inventory_movements"
  ADD CONSTRAINT "chk_owned_movement_scope" CHECK ("inventoryScope" = 'OWNED'),
  ADD CONSTRAINT "chk_owned_movement_positive" CHECK ("qty" > 0 AND "unitCost" >= 0 AND "totalCost" >= 0);

-- 6. Strict Separation & Conservation Laws for Farmer Consignment Stock (مخزون الأمانات)
ALTER TABLE "consignment_stock_lots"
  ADD CONSTRAINT "chk_consignment_lot_scope" CHECK ("inventoryScope" = 'CONSIGNMENT'),
  ADD CONSTRAINT "chk_consignment_lot_quantities" CHECK (
    "receivedQty" >= 0 AND "soldQty" >= 0 AND "returnedQty" >= 0 AND "remainingQty" >= 0
    AND ABS("remainingQty" - ("receivedQty" - "soldQty" - "returnedQty")) < 0.0001
  );

ALTER TABLE "consignment_stock_movements"
  ADD CONSTRAINT "chk_consignment_movement_scope" CHECK ("inventoryScope" = 'CONSIGNMENT'),
  ADD CONSTRAINT "chk_consignment_movement_positive" CHECK ("qty" > 0);

-- 7. Append-Only Audit Logs Immutability
CREATE OR REPLACE FUNCTION fn_audit_log_append_only()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'Audit logs are immutable and cannot be updated or deleted.';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_audit_log_append_only ON "audit_logs";
CREATE TRIGGER trg_audit_log_append_only
  BEFORE UPDATE OR DELETE ON "audit_logs"
  FOR EACH ROW
  EXECUTE FUNCTION fn_audit_log_append_only();
