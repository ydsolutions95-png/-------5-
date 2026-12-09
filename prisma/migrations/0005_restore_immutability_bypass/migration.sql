-- ============================================================================
-- Migration 0005: Transaction-Local GUC Bypass for Atomic Backup Restore
-- Replaces table-level ALTER TABLE DISABLE/ENABLE TRIGGER inside restore
-- transactions (which causes SQLSTATE 55006 when pending trigger events exist)
-- with transaction-scoped `set_config('app.bypass_immutability', 'on', true)`.
-- ============================================================================

CREATE OR REPLACE FUNCTION fn_protect_posted_journal_entry()
RETURNS TRIGGER AS $$
BEGIN
  IF current_setting('app.bypass_immutability', true) = 'on' THEN
    IF TG_OP = 'DELETE' THEN
      RETURN OLD;
    END IF;
    RETURN NEW;
  END IF;

  IF OLD."isPosted" = true THEN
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

CREATE OR REPLACE FUNCTION fn_protect_posted_journal_lines()
RETURNS TRIGGER AS $$
DECLARE
  parent_posted BOOLEAN;
BEGIN
  IF current_setting('app.bypass_immutability', true) = 'on' THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  SELECT "isPosted" INTO parent_posted FROM "journal_entries" WHERE "id" = OLD."journalEntryId";
  IF parent_posted = true THEN
    RAISE EXCEPTION 'Cannot update or delete lines of a posted journal entry (%).', OLD."journalEntryId";
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION fn_protect_posted_voucher()
RETURNS TRIGGER AS $$
BEGIN
  IF current_setting('app.bypass_immutability', true) = 'on' THEN
    IF TG_OP = 'DELETE' THEN
      RETURN OLD;
    END IF;
    RETURN NEW;
  END IF;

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
