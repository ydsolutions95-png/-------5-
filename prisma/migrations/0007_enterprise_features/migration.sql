-- Enhancement migration for #24, #25, #2, #3, #4 (Enterprise features)

ALTER TABLE "erp_users"
  ADD COLUMN IF NOT EXISTS "shortcutOverrides" JSONB;

ALTER TABLE "system_settings"
  ADD COLUMN IF NOT EXISTS "allowEditFeesInInvoice" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "autoBackupEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "autoBackupTime" TEXT NOT NULL DEFAULT '02:00',
  ADD COLUMN IF NOT EXISTS "autoBackupRetentionCount" INTEGER NOT NULL DEFAULT 10,
  ADD COLUMN IF NOT EXISTS "lastAutoBackupAt" TEXT,
  ADD COLUMN IF NOT EXISTS "enterKeyNavigation" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "autoPostOperations" BOOLEAN NOT NULL DEFAULT false;
