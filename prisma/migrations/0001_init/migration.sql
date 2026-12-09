-- CreateTable
CREATE TABLE "companies" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "legalName" TEXT NOT NULL DEFAULT '',
    "taxNumber" TEXT NOT NULL DEFAULT '',
    "phone" TEXT NOT NULL DEFAULT '',
    "address" TEXT NOT NULL DEFAULT '',
    "baseCurrencyCode" TEXT NOT NULL DEFAULT 'YER',
    "operatingMode" TEXT NOT NULL DEFAULT 'consignment_only',
    "isDemo" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "ownerUid" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "companies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "branches" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "city" TEXT NOT NULL DEFAULT '',
    "phone" TEXT NOT NULL DEFAULT '',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "branches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "marketing_centers" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "commissionRateDefault" DOUBLE PRECISION NOT NULL DEFAULT 5,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "marketing_centers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fiscal_years" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "startDate" TEXT NOT NULL,
    "endDate" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'open',
    "isCurrent" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "fiscal_years_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "accounting_periods" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "fiscalYearId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "monthIndex" INTEGER NOT NULL,
    "startDate" TEXT NOT NULL,
    "endDate" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'open',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "accounting_periods_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "role_definitions" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "nameAr" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "permissions" JSONB NOT NULL,
    "isSystem" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "role_definitions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "erp_users" (
    "uid" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "centerId" TEXT NOT NULL DEFAULT '',
    "code" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "phone" TEXT NOT NULL DEFAULT '',
    "roleCode" TEXT NOT NULL DEFAULT 'sales_entry',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "lastLoginAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "erp_users_pkey" PRIMARY KEY ("uid")
);

-- CreateTable
CREATE TABLE "server_auth_credentials" (
    "id" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "salt" TEXT NOT NULL,
    "roleCode" TEXT NOT NULL DEFAULT 'super_admin',
    "companyId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "claimedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "server_auth_credentials_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supplier_groups" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "defaultCommissionRate" DOUBLE PRECISION NOT NULL DEFAULT 5,
    "regionHint" TEXT NOT NULL DEFAULT '',
    "notes" TEXT NOT NULL DEFAULT '',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "isDeleted" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "supplier_groups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_groups" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "defaultCreditLimit" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "defaultDiscountRate" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "notes" TEXT NOT NULL DEFAULT '',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "isDeleted" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "customer_groups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "account_groups" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "nature" TEXT NOT NULL,
    "parentChartAccountId" TEXT,
    "notes" TEXT NOT NULL DEFAULT '',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "isDeleted" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "account_groups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "farmer_suppliers" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "branchId" TEXT,
    "groupId" TEXT,
    "code" TEXT NOT NULL,
    "externalRef" TEXT NOT NULL DEFAULT '',
    "name" TEXT NOT NULL,
    "phone" TEXT NOT NULL DEFAULT '',
    "region" TEXT NOT NULL DEFAULT '',
    "openingBalance" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "isDeleted" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "farmer_suppliers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "credit_customers" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "branchId" TEXT,
    "groupId" TEXT,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT NOT NULL DEFAULT '',
    "creditLimit" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "openingBalance" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "isDeleted" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "credit_customers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "broker_employees" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "phone" TEXT NOT NULL DEFAULT '',
    "commissionShare" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "openingBalance" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "isDeleted" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "broker_employees_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "produce_items" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "defaultUnit" TEXT NOT NULL,
    "defaultPrice" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "ownedStockQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "ownedAvgCost" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "notes" TEXT NOT NULL DEFAULT '',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "isDeleted" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "produce_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "measure_units" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "symbol" TEXT NOT NULL DEFAULT '',
    "approxWeightKg" DOUBLE PRECISION NOT NULL DEFAULT 1,
    "notes" TEXT NOT NULL DEFAULT '',
    "isDeleted" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "measure_units_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "currencies" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "fractionName" TEXT NOT NULL DEFAULT '',
    "exchangeRate" DOUBLE PRECISION NOT NULL DEFAULT 1,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "currencies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "exchange_rate_history" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "currencyId" TEXT NOT NULL,
    "currencyCode" TEXT NOT NULL,
    "previousRate" DOUBLE PRECISION NOT NULL,
    "newRate" DOUBLE PRECISION NOT NULL,
    "changedAt" TEXT NOT NULL,
    "changedBy" TEXT NOT NULL,
    "reason" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "exchange_rate_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "chart_accounts" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "parentId" TEXT,
    "groupId" TEXT,
    "category" TEXT NOT NULL,
    "nature" TEXT NOT NULL,
    "isGroup" BOOLEAN NOT NULL DEFAULT false,
    "isSystem" BOOLEAN NOT NULL DEFAULT false,
    "openingBalance" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "linkedEntity" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "chart_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "journal_entries" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "branchId" TEXT,
    "centerId" TEXT,
    "periodId" TEXT,
    "entryNo" INTEGER NOT NULL,
    "date" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "currencyCode" TEXT NOT NULL DEFAULT 'YER',
    "exchangeRate" DOUBLE PRECISION NOT NULL DEFAULT 1,
    "reference" TEXT NOT NULL DEFAULT '',
    "description" TEXT NOT NULL DEFAULT '',
    "isPosted" BOOLEAN NOT NULL DEFAULT false,
    "isReversed" BOOLEAN NOT NULL DEFAULT false,
    "sourceType" TEXT,
    "sourceId" TEXT,
    "sourceRefKey" TEXT,
    "reversalOfEntryId" TEXT,
    "reversalEntryId" TEXT,
    "createdBy" TEXT,
    "postedBy" TEXT,
    "postedAt" TEXT,
    "isDeleted" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "journal_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "journal_entry_lines" (
    "id" TEXT NOT NULL,
    "journalEntryId" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "accountCode" TEXT NOT NULL,
    "accountName" TEXT NOT NULL,
    "partyKind" TEXT NOT NULL DEFAULT 'none',
    "partyId" TEXT,
    "partyName" TEXT,
    "currencyCode" TEXT NOT NULL DEFAULT 'YER',
    "exchangeRate" DOUBLE PRECISION NOT NULL DEFAULT 1,
    "debit" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "credit" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "description" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "journal_entry_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "posting_templates" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "debitAccountId" TEXT NOT NULL,
    "creditAccountId" TEXT NOT NULL,
    "notes" TEXT NOT NULL DEFAULT '',
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "posting_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cashboxes" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "branchId" TEXT,
    "name" TEXT NOT NULL,
    "currencyCode" TEXT NOT NULL DEFAULT 'YER',
    "openingBalance" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "chartAccountId" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "cashboxes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cashbox_sessions" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "branchId" TEXT,
    "sessionNo" INTEGER NOT NULL,
    "cashboxId" TEXT NOT NULL,
    "cashboxName" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "openedAt" TEXT NOT NULL,
    "closedAt" TEXT,
    "openedBy" TEXT NOT NULL,
    "closedBy" TEXT,
    "openingBalance" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "expectedIn" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "expectedOut" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "expectedBalance" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "countedBalance" DOUBLE PRECISION,
    "variance" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'open',
    "varianceJournalEntryId" TEXT,
    "notes" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "cashbox_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cashbox_transfers" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "branchId" TEXT,
    "transferNo" INTEGER NOT NULL,
    "date" TEXT NOT NULL,
    "fromCashboxId" TEXT NOT NULL,
    "fromCashboxName" TEXT NOT NULL,
    "toCashboxId" TEXT NOT NULL,
    "toCashboxName" TEXT NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "currencyCode" TEXT NOT NULL DEFAULT 'YER',
    "exchangeRate" DOUBLE PRECISION NOT NULL DEFAULT 1,
    "baseAmount" DOUBLE PRECISION NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "journalEntryId" TEXT,
    "notes" TEXT NOT NULL DEFAULT '',
    "createdBy" TEXT,
    "postedBy" TEXT,

    CONSTRAINT "cashbox_transfers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "consignment_invoices" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "branchId" TEXT,
    "centerId" TEXT,
    "fiscalYearId" TEXT,
    "periodId" TEXT,
    "refNo" INTEGER NOT NULL,
    "entryNo" INTEGER NOT NULL,
    "date" TEXT NOT NULL,
    "center" TEXT NOT NULL,
    "saleType" TEXT NOT NULL,
    "accountNo" TEXT NOT NULL DEFAULT '',
    "externalRef" TEXT NOT NULL DEFAULT '',
    "supplierId" TEXT NOT NULL,
    "supplierName" TEXT NOT NULL,
    "repName" TEXT NOT NULL DEFAULT '',
    "defaultItem" TEXT NOT NULL DEFAULT '',
    "unit" TEXT NOT NULL DEFAULT '',
    "isPending" BOOLEAN NOT NULL DEFAULT false,
    "isPosted" BOOLEAN NOT NULL DEFAULT false,
    "lockItem" BOOLEAN NOT NULL DEFAULT true,
    "commissionRate" DOUBLE PRECISION NOT NULL DEFAULT 5,
    "applyCommission" BOOLEAN NOT NULL DEFAULT true,
    "manualCommission" DOUBLE PRECISION,
    "expenseBags" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "expenseLabor" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "expenseGate" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "expenseCashAdvance" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "expenseGuard" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "discounts" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "paid" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "driver" TEXT NOT NULL DEFAULT '',
    "notes" TEXT NOT NULL DEFAULT '',
    "cashboxId" TEXT NOT NULL,
    "currencyCode" TEXT NOT NULL DEFAULT 'YER',
    "exchangeRate" DOUBLE PRECISION NOT NULL DEFAULT 1,
    "lifecycleStatus" TEXT NOT NULL DEFAULT 'draft',
    "inventoryMode" TEXT NOT NULL DEFAULT 'consignment',
    "settledAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "approvedBy" TEXT,
    "approvedAt" TEXT,
    "postedBy" TEXT,
    "postedAt" TEXT,
    "reversedBy" TEXT,
    "reversedAt" TEXT,
    "reversalReason" TEXT,
    "reversalJournalEntryId" TEXT,
    "postedJournalEntryId" TEXT,
    "sourceRefKey" TEXT,
    "createdBy" TEXT,
    "updatedBy" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "isDeleted" BOOLEAN NOT NULL DEFAULT false,
    "deletedAt" TEXT,
    "deletedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "consignment_invoices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cash_sale_lines" (
    "id" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "item" TEXT NOT NULL,
    "repName" TEXT NOT NULL DEFAULT '',
    "qty" DOUBLE PRECISION NOT NULL,
    "price" DOUBLE PRECISION NOT NULL,
    "currencyCode" TEXT NOT NULL DEFAULT 'YER',
    "exchangeRate" DOUBLE PRECISION NOT NULL DEFAULT 1,
    "date" TEXT NOT NULL,
    "lineOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "cash_sale_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "credit_sale_lines" (
    "id" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "item" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "customerName" TEXT NOT NULL,
    "qty" DOUBLE PRECISION NOT NULL,
    "price" DOUBLE PRECISION NOT NULL,
    "fees" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "currencyCode" TEXT NOT NULL DEFAULT 'YER',
    "exchangeRate" DOUBLE PRECISION NOT NULL DEFAULT 1,
    "date" TEXT NOT NULL,
    "lineOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "credit_sale_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vouchers" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "branchId" TEXT,
    "centerId" TEXT,
    "periodId" TEXT,
    "voucherNo" INTEGER NOT NULL,
    "batchId" TEXT,
    "type" TEXT NOT NULL,
    "partyKind" TEXT,
    "date" TEXT NOT NULL,
    "partyId" TEXT NOT NULL,
    "partyName" TEXT NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "currencyCode" TEXT NOT NULL DEFAULT 'YER',
    "exchangeRate" DOUBLE PRECISION NOT NULL DEFAULT 1,
    "cashboxId" TEXT NOT NULL,
    "notes" TEXT NOT NULL DEFAULT '',
    "refInvoiceNo" INTEGER,
    "settlementId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "isPosted" BOOLEAN NOT NULL DEFAULT false,
    "createdBy" TEXT,
    "approvedBy" TEXT,
    "postedBy" TEXT,
    "isDeleted" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "vouchers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "farmer_settlements" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "branchId" TEXT,
    "centerId" TEXT,
    "settlementNo" INTEGER NOT NULL,
    "supplierId" TEXT NOT NULL,
    "supplierName" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "currencyCode" TEXT NOT NULL DEFAULT 'YER',
    "exchangeRate" DOUBLE PRECISION NOT NULL DEFAULT 1,
    "totalAllocated" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "paidAmount" DOUBLE PRECISION NOT NULL,
    "cashboxId" TEXT NOT NULL,
    "paymentMethod" TEXT NOT NULL DEFAULT 'cash',
    "status" TEXT NOT NULL DEFAULT 'draft',
    "voucherId" TEXT,
    "journalEntryId" TEXT,
    "overpayOverrideReason" TEXT,
    "overpayApprovedBy" TEXT,
    "notes" TEXT NOT NULL DEFAULT '',
    "createdBy" TEXT,
    "approvedBy" TEXT,
    "postedBy" TEXT,
    "reversedBy" TEXT,
    "isDeleted" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "farmer_settlements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "settlement_allocations" (
    "id" TEXT NOT NULL,
    "settlementId" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "refNo" INTEGER NOT NULL,
    "date" TEXT NOT NULL,
    "invoiceNet" DOUBLE PRECISION NOT NULL,
    "previouslySettled" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "remainingBefore" DOUBLE PRECISION NOT NULL,
    "allocateAmount" DOUBLE PRECISION NOT NULL,

    CONSTRAINT "settlement_allocations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory_warehouses" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "allowNegativeStock" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "inventory_warehouses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "owned_inventory_balances" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "warehouseId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "inventoryScope" TEXT NOT NULL DEFAULT 'OWNED',
    "qtyOnHand" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "avgCost" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "totalCostValue" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "owned_inventory_balances_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "owned_inventory_movements" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "warehouseId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "inventoryScope" TEXT NOT NULL DEFAULT 'OWNED',
    "movementType" TEXT NOT NULL,
    "direction" TEXT NOT NULL,
    "qty" DOUBLE PRECISION NOT NULL,
    "unitCost" DOUBLE PRECISION NOT NULL,
    "totalCost" DOUBLE PRECISION NOT NULL,
    "balanceQtyAfter" DOUBLE PRECISION NOT NULL,
    "avgCostAfter" DOUBLE PRECISION NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "referenceNo" TEXT NOT NULL DEFAULT '',
    "journalEntryId" TEXT,
    "notes" TEXT NOT NULL DEFAULT '',
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "owned_inventory_movements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "consignment_stock_lots" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "warehouseId" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "invoiceId" TEXT,
    "inventoryScope" TEXT NOT NULL DEFAULT 'CONSIGNMENT',
    "lotCode" TEXT NOT NULL,
    "receivedDate" TEXT NOT NULL,
    "receivedQty" DOUBLE PRECISION NOT NULL,
    "soldQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "returnedQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "remainingQty" DOUBLE PRECISION NOT NULL,
    "commissionRate" DOUBLE PRECISION NOT NULL DEFAULT 5,
    "grossSalesAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "commissionEarned" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "farmerNetPayable" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'open',
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "consignment_stock_lots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "consignment_stock_movements" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "lotId" TEXT NOT NULL,
    "warehouseId" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "invoiceId" TEXT,
    "settlementId" TEXT,
    "inventoryScope" TEXT NOT NULL DEFAULT 'CONSIGNMENT',
    "movementType" TEXT NOT NULL,
    "qty" DOUBLE PRECISION NOT NULL,
    "salePrice" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "grossAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "commissionAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "farmerNetDelta" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "remainingAfter" DOUBLE PRECISION NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "notes" TEXT NOT NULL DEFAULT '',
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "consignment_stock_movements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "actorUid" TEXT NOT NULL,
    "actorName" TEXT NOT NULL,
    "actorRole" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "beforeSnapshot" JSONB,
    "afterSnapshot" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "record_version_snapshots" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "summary" TEXT NOT NULL,
    "snapshot" JSONB NOT NULL,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "record_version_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "recycle_bin_items" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "deletedAt" TEXT NOT NULL,
    "deletedBy" TEXT NOT NULL,
    "reason" TEXT NOT NULL DEFAULT '',
    "snapshot" JSONB NOT NULL,

    CONSTRAINT "recycle_bin_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "backup_snapshots" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TEXT NOT NULL,
    "createdBy" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "checksum" TEXT NOT NULL,
    "isEncrypted" BOOLEAN NOT NULL DEFAULT true,
    "algorithm" TEXT NOT NULL DEFAULT 'aes-256-gcm',
    "encryptedPayload" TEXT,
    "counts" JSONB NOT NULL,

    CONSTRAINT "backup_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "system_settings" (
    "companyId" TEXT NOT NULL,
    "agencyName" TEXT NOT NULL,
    "agencySubtitle" TEXT NOT NULL DEFAULT '',
    "agencyPhone" TEXT NOT NULL DEFAULT '',
    "agencyAddress" TEXT NOT NULL DEFAULT '',
    "defaultCommissionRate" DOUBLE PRECISION NOT NULL DEFAULT 5,
    "commissionRounding" TEXT NOT NULL DEFAULT 'round',
    "decimalPlaces" INTEGER NOT NULL DEFAULT 2,
    "defaultPrintMode" TEXT NOT NULL DEFAULT 'invoice-photo',
    "autoPostVouchers" BOOLEAN NOT NULL DEFAULT true,
    "enforceClosedPeriod" BOOLEAN NOT NULL DEFAULT true,
    "enforceCashboxBalance" BOOLEAN NOT NULL DEFAULT true,
    "enforceMakerChecker" BOOLEAN NOT NULL DEFAULT true,
    "allowOfflineDrafts" BOOLEAN NOT NULL DEFAULT true,
    "operatingMode" TEXT NOT NULL DEFAULT 'consignment_only',
    "autoBackupIntervalHours" INTEGER NOT NULL DEFAULT 24,
    "invoicePrefix" TEXT NOT NULL DEFAULT 'INV-',
    "voucherPrefix" TEXT NOT NULL DEFAULT 'VCH-',
    "settlementPrefix" TEXT NOT NULL DEFAULT 'SET-',

    CONSTRAINT "system_settings_pkey" PRIMARY KEY ("companyId")
);

-- CreateTable
CREATE TABLE "migration_sync_records" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "collectionName" TEXT NOT NULL,
    "recordId" TEXT NOT NULL,
    "firestoreHash" TEXT NOT NULL,
    "postgresHash" TEXT NOT NULL,
    "parityStatus" TEXT NOT NULL DEFAULT 'matched',
    "lastSyncedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "migration_sync_records_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "companies_code_key" ON "companies"("code");

-- CreateIndex
CREATE INDEX "branches_companyId_idx" ON "branches"("companyId");

-- CreateIndex
CREATE UNIQUE INDEX "branches_companyId_code_key" ON "branches"("companyId", "code");

-- CreateIndex
CREATE INDEX "marketing_centers_companyId_branchId_idx" ON "marketing_centers"("companyId", "branchId");

-- CreateIndex
CREATE UNIQUE INDEX "marketing_centers_companyId_code_key" ON "marketing_centers"("companyId", "code");

-- CreateIndex
CREATE INDEX "fiscal_years_companyId_idx" ON "fiscal_years"("companyId");

-- CreateIndex
CREATE UNIQUE INDEX "fiscal_years_companyId_code_key" ON "fiscal_years"("companyId", "code");

-- CreateIndex
CREATE INDEX "accounting_periods_companyId_fiscalYearId_idx" ON "accounting_periods"("companyId", "fiscalYearId");

-- CreateIndex
CREATE UNIQUE INDEX "accounting_periods_companyId_code_key" ON "accounting_periods"("companyId", "code");

-- CreateIndex
CREATE INDEX "role_definitions_companyId_idx" ON "role_definitions"("companyId");

-- CreateIndex
CREATE UNIQUE INDEX "role_definitions_companyId_code_key" ON "role_definitions"("companyId", "code");

-- CreateIndex
CREATE INDEX "erp_users_companyId_branchId_idx" ON "erp_users"("companyId", "branchId");

-- CreateIndex
CREATE UNIQUE INDEX "erp_users_companyId_code_key" ON "erp_users"("companyId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "erp_users_companyId_email_key" ON "erp_users"("companyId", "email");

-- CreateIndex
CREATE UNIQUE INDEX "server_auth_credentials_username_key" ON "server_auth_credentials"("username");

-- CreateIndex
CREATE INDEX "supplier_groups_companyId_idx" ON "supplier_groups"("companyId");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_groups_companyId_code_key" ON "supplier_groups"("companyId", "code");

-- CreateIndex
CREATE INDEX "customer_groups_companyId_idx" ON "customer_groups"("companyId");

-- CreateIndex
CREATE UNIQUE INDEX "customer_groups_companyId_code_key" ON "customer_groups"("companyId", "code");

-- CreateIndex
CREATE INDEX "account_groups_companyId_idx" ON "account_groups"("companyId");

-- CreateIndex
CREATE UNIQUE INDEX "account_groups_companyId_code_key" ON "account_groups"("companyId", "code");

-- CreateIndex
CREATE INDEX "farmer_suppliers_companyId_branchId_idx" ON "farmer_suppliers"("companyId", "branchId");

-- CreateIndex
CREATE UNIQUE INDEX "farmer_suppliers_companyId_code_key" ON "farmer_suppliers"("companyId", "code");

-- CreateIndex
CREATE INDEX "credit_customers_companyId_branchId_idx" ON "credit_customers"("companyId", "branchId");

-- CreateIndex
CREATE UNIQUE INDEX "credit_customers_companyId_code_key" ON "credit_customers"("companyId", "code");

-- CreateIndex
CREATE INDEX "broker_employees_companyId_idx" ON "broker_employees"("companyId");

-- CreateIndex
CREATE UNIQUE INDEX "broker_employees_companyId_code_key" ON "broker_employees"("companyId", "code");

-- CreateIndex
CREATE INDEX "produce_items_companyId_idx" ON "produce_items"("companyId");

-- CreateIndex
CREATE UNIQUE INDEX "produce_items_companyId_code_key" ON "produce_items"("companyId", "code");

-- CreateIndex
CREATE INDEX "measure_units_companyId_idx" ON "measure_units"("companyId");

-- CreateIndex
CREATE UNIQUE INDEX "measure_units_companyId_code_key" ON "measure_units"("companyId", "code");

-- CreateIndex
CREATE INDEX "currencies_companyId_idx" ON "currencies"("companyId");

-- CreateIndex
CREATE UNIQUE INDEX "currencies_companyId_code_key" ON "currencies"("companyId", "code");

-- CreateIndex
CREATE INDEX "exchange_rate_history_companyId_currencyCode_idx" ON "exchange_rate_history"("companyId", "currencyCode");

-- CreateIndex
CREATE INDEX "chart_accounts_companyId_parentId_idx" ON "chart_accounts"("companyId", "parentId");

-- CreateIndex
CREATE UNIQUE INDEX "chart_accounts_companyId_code_key" ON "chart_accounts"("companyId", "code");

-- CreateIndex
CREATE INDEX "journal_entries_companyId_date_idx" ON "journal_entries"("companyId", "date");

-- CreateIndex
CREATE INDEX "journal_entries_companyId_sourceRefKey_idx" ON "journal_entries"("companyId", "sourceRefKey");

-- CreateIndex
CREATE UNIQUE INDEX "journal_entries_companyId_entryNo_key" ON "journal_entries"("companyId", "entryNo");

-- CreateIndex
CREATE INDEX "journal_entry_lines_companyId_accountId_idx" ON "journal_entry_lines"("companyId", "accountId");

-- CreateIndex
CREATE INDEX "journal_entry_lines_journalEntryId_idx" ON "journal_entry_lines"("journalEntryId");

-- CreateIndex
CREATE INDEX "posting_templates_companyId_idx" ON "posting_templates"("companyId");

-- CreateIndex
CREATE UNIQUE INDEX "posting_templates_companyId_code_key" ON "posting_templates"("companyId", "code");

-- CreateIndex
CREATE INDEX "cashboxes_companyId_branchId_idx" ON "cashboxes"("companyId", "branchId");

-- CreateIndex
CREATE INDEX "cashbox_sessions_companyId_cashboxId_idx" ON "cashbox_sessions"("companyId", "cashboxId");

-- CreateIndex
CREATE UNIQUE INDEX "cashbox_sessions_companyId_sessionNo_key" ON "cashbox_sessions"("companyId", "sessionNo");

-- CreateIndex
CREATE INDEX "cashbox_transfers_companyId_idx" ON "cashbox_transfers"("companyId");

-- CreateIndex
CREATE UNIQUE INDEX "cashbox_transfers_companyId_transferNo_key" ON "cashbox_transfers"("companyId", "transferNo");

-- CreateIndex
CREATE INDEX "consignment_invoices_companyId_branchId_date_idx" ON "consignment_invoices"("companyId", "branchId", "date");

-- CreateIndex
CREATE INDEX "consignment_invoices_companyId_supplierId_idx" ON "consignment_invoices"("companyId", "supplierId");

-- CreateIndex
CREATE UNIQUE INDEX "consignment_invoices_companyId_refNo_key" ON "consignment_invoices"("companyId", "refNo");

-- CreateIndex
CREATE INDEX "cash_sale_lines_companyId_invoiceId_idx" ON "cash_sale_lines"("companyId", "invoiceId");

-- CreateIndex
CREATE INDEX "credit_sale_lines_companyId_invoiceId_idx" ON "credit_sale_lines"("companyId", "invoiceId");

-- CreateIndex
CREATE INDEX "credit_sale_lines_companyId_customerId_idx" ON "credit_sale_lines"("companyId", "customerId");

-- CreateIndex
CREATE INDEX "vouchers_companyId_voucherNo_idx" ON "vouchers"("companyId", "voucherNo");

-- CreateIndex
CREATE INDEX "vouchers_companyId_partyId_idx" ON "vouchers"("companyId", "partyId");

-- CreateIndex
CREATE INDEX "farmer_settlements_companyId_supplierId_idx" ON "farmer_settlements"("companyId", "supplierId");

-- CreateIndex
CREATE UNIQUE INDEX "farmer_settlements_companyId_settlementNo_key" ON "farmer_settlements"("companyId", "settlementNo");

-- CreateIndex
CREATE INDEX "settlement_allocations_companyId_settlementId_idx" ON "settlement_allocations"("companyId", "settlementId");

-- CreateIndex
CREATE INDEX "settlement_allocations_companyId_invoiceId_idx" ON "settlement_allocations"("companyId", "invoiceId");

-- CreateIndex
CREATE INDEX "inventory_warehouses_companyId_branchId_idx" ON "inventory_warehouses"("companyId", "branchId");

-- CreateIndex
CREATE UNIQUE INDEX "inventory_warehouses_companyId_code_key" ON "inventory_warehouses"("companyId", "code");

-- CreateIndex
CREATE INDEX "owned_inventory_balances_companyId_itemId_idx" ON "owned_inventory_balances"("companyId", "itemId");

-- CreateIndex
CREATE UNIQUE INDEX "owned_inventory_balances_companyId_warehouseId_itemId_key" ON "owned_inventory_balances"("companyId", "warehouseId", "itemId");

-- CreateIndex
CREATE INDEX "owned_inventory_movements_companyId_warehouseId_itemId_idx" ON "owned_inventory_movements"("companyId", "warehouseId", "itemId");

-- CreateIndex
CREATE UNIQUE INDEX "owned_inventory_movements_companyId_idempotencyKey_key" ON "owned_inventory_movements"("companyId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "consignment_stock_lots_companyId_supplierId_idx" ON "consignment_stock_lots"("companyId", "supplierId");

-- CreateIndex
CREATE INDEX "consignment_stock_lots_companyId_warehouseId_itemId_idx" ON "consignment_stock_lots"("companyId", "warehouseId", "itemId");

-- CreateIndex
CREATE UNIQUE INDEX "consignment_stock_lots_companyId_lotCode_key" ON "consignment_stock_lots"("companyId", "lotCode");

-- CreateIndex
CREATE INDEX "consignment_stock_movements_companyId_lotId_idx" ON "consignment_stock_movements"("companyId", "lotId");

-- CreateIndex
CREATE INDEX "consignment_stock_movements_companyId_supplierId_idx" ON "consignment_stock_movements"("companyId", "supplierId");

-- CreateIndex
CREATE UNIQUE INDEX "consignment_stock_movements_companyId_idempotencyKey_key" ON "consignment_stock_movements"("companyId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "audit_logs_companyId_createdAt_idx" ON "audit_logs"("companyId", "createdAt");

-- CreateIndex
CREATE INDEX "audit_logs_companyId_entityType_entityId_idx" ON "audit_logs"("companyId", "entityType", "entityId");

-- CreateIndex
CREATE INDEX "record_version_snapshots_companyId_entityType_entityId_idx" ON "record_version_snapshots"("companyId", "entityType", "entityId");

-- CreateIndex
CREATE INDEX "recycle_bin_items_companyId_entityType_idx" ON "recycle_bin_items"("companyId", "entityType");

-- CreateIndex
CREATE INDEX "backup_snapshots_companyId_idx" ON "backup_snapshots"("companyId");

-- CreateIndex
CREATE INDEX "migration_sync_records_companyId_parityStatus_idx" ON "migration_sync_records"("companyId", "parityStatus");

-- CreateIndex
CREATE UNIQUE INDEX "migration_sync_records_companyId_collectionName_recordId_key" ON "migration_sync_records"("companyId", "collectionName", "recordId");

-- AddForeignKey
ALTER TABLE "branches" ADD CONSTRAINT "branches_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marketing_centers" ADD CONSTRAINT "marketing_centers_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marketing_centers" ADD CONSTRAINT "marketing_centers_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fiscal_years" ADD CONSTRAINT "fiscal_years_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounting_periods" ADD CONSTRAINT "accounting_periods_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounting_periods" ADD CONSTRAINT "accounting_periods_fiscalYearId_fkey" FOREIGN KEY ("fiscalYearId") REFERENCES "fiscal_years"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_definitions" ADD CONSTRAINT "role_definitions_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "erp_users" ADD CONSTRAINT "erp_users_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "erp_users" ADD CONSTRAINT "erp_users_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_groups" ADD CONSTRAINT "supplier_groups_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_groups" ADD CONSTRAINT "customer_groups_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "account_groups" ADD CONSTRAINT "account_groups_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "farmer_suppliers" ADD CONSTRAINT "farmer_suppliers_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "farmer_suppliers" ADD CONSTRAINT "farmer_suppliers_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "farmer_suppliers" ADD CONSTRAINT "farmer_suppliers_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "supplier_groups"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "credit_customers" ADD CONSTRAINT "credit_customers_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "credit_customers" ADD CONSTRAINT "credit_customers_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "credit_customers" ADD CONSTRAINT "credit_customers_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "customer_groups"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "broker_employees" ADD CONSTRAINT "broker_employees_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "produce_items" ADD CONSTRAINT "produce_items_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "measure_units" ADD CONSTRAINT "measure_units_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "currencies" ADD CONSTRAINT "currencies_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exchange_rate_history" ADD CONSTRAINT "exchange_rate_history_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chart_accounts" ADD CONSTRAINT "chart_accounts_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chart_accounts" ADD CONSTRAINT "chart_accounts_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "chart_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_entry_lines" ADD CONSTRAINT "journal_entry_lines_journalEntryId_fkey" FOREIGN KEY ("journalEntryId") REFERENCES "journal_entries"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_entry_lines" ADD CONSTRAINT "journal_entry_lines_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "chart_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "posting_templates" ADD CONSTRAINT "posting_templates_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cashboxes" ADD CONSTRAINT "cashboxes_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cashboxes" ADD CONSTRAINT "cashboxes_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cashbox_sessions" ADD CONSTRAINT "cashbox_sessions_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cashbox_sessions" ADD CONSTRAINT "cashbox_sessions_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cashbox_sessions" ADD CONSTRAINT "cashbox_sessions_cashboxId_fkey" FOREIGN KEY ("cashboxId") REFERENCES "cashboxes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cashbox_transfers" ADD CONSTRAINT "cashbox_transfers_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cashbox_transfers" ADD CONSTRAINT "cashbox_transfers_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cashbox_transfers" ADD CONSTRAINT "cashbox_transfers_fromCashboxId_fkey" FOREIGN KEY ("fromCashboxId") REFERENCES "cashboxes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cashbox_transfers" ADD CONSTRAINT "cashbox_transfers_toCashboxId_fkey" FOREIGN KEY ("toCashboxId") REFERENCES "cashboxes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cashbox_transfers" ADD CONSTRAINT "cashbox_transfers_journalEntryId_fkey" FOREIGN KEY ("journalEntryId") REFERENCES "journal_entries"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consignment_invoices" ADD CONSTRAINT "consignment_invoices_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consignment_invoices" ADD CONSTRAINT "consignment_invoices_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consignment_invoices" ADD CONSTRAINT "consignment_invoices_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "farmer_suppliers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consignment_invoices" ADD CONSTRAINT "consignment_invoices_cashboxId_fkey" FOREIGN KEY ("cashboxId") REFERENCES "cashboxes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consignment_invoices" ADD CONSTRAINT "consignment_invoices_postedJournalEntryId_fkey" FOREIGN KEY ("postedJournalEntryId") REFERENCES "journal_entries"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_sale_lines" ADD CONSTRAINT "cash_sale_lines_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "consignment_invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "credit_sale_lines" ADD CONSTRAINT "credit_sale_lines_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "consignment_invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "credit_sale_lines" ADD CONSTRAINT "credit_sale_lines_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "credit_customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vouchers" ADD CONSTRAINT "vouchers_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vouchers" ADD CONSTRAINT "vouchers_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vouchers" ADD CONSTRAINT "vouchers_cashboxId_fkey" FOREIGN KEY ("cashboxId") REFERENCES "cashboxes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "farmer_settlements" ADD CONSTRAINT "farmer_settlements_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "farmer_settlements" ADD CONSTRAINT "farmer_settlements_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "farmer_settlements" ADD CONSTRAINT "farmer_settlements_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "farmer_suppliers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "farmer_settlements" ADD CONSTRAINT "farmer_settlements_cashboxId_fkey" FOREIGN KEY ("cashboxId") REFERENCES "cashboxes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "farmer_settlements" ADD CONSTRAINT "farmer_settlements_journalEntryId_fkey" FOREIGN KEY ("journalEntryId") REFERENCES "journal_entries"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "settlement_allocations" ADD CONSTRAINT "settlement_allocations_settlementId_fkey" FOREIGN KEY ("settlementId") REFERENCES "farmer_settlements"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "settlement_allocations" ADD CONSTRAINT "settlement_allocations_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "consignment_invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_warehouses" ADD CONSTRAINT "inventory_warehouses_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_warehouses" ADD CONSTRAINT "inventory_warehouses_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "owned_inventory_balances" ADD CONSTRAINT "owned_inventory_balances_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "owned_inventory_balances" ADD CONSTRAINT "owned_inventory_balances_warehouseId_fkey" FOREIGN KEY ("warehouseId") REFERENCES "inventory_warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "owned_inventory_balances" ADD CONSTRAINT "owned_inventory_balances_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "produce_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "owned_inventory_movements" ADD CONSTRAINT "owned_inventory_movements_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "owned_inventory_movements" ADD CONSTRAINT "owned_inventory_movements_warehouseId_fkey" FOREIGN KEY ("warehouseId") REFERENCES "inventory_warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "owned_inventory_movements" ADD CONSTRAINT "owned_inventory_movements_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "produce_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "owned_inventory_movements" ADD CONSTRAINT "owned_inventory_movements_journalEntryId_fkey" FOREIGN KEY ("journalEntryId") REFERENCES "journal_entries"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consignment_stock_lots" ADD CONSTRAINT "consignment_stock_lots_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consignment_stock_lots" ADD CONSTRAINT "consignment_stock_lots_warehouseId_fkey" FOREIGN KEY ("warehouseId") REFERENCES "inventory_warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consignment_stock_lots" ADD CONSTRAINT "consignment_stock_lots_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "farmer_suppliers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consignment_stock_lots" ADD CONSTRAINT "consignment_stock_lots_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "produce_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consignment_stock_lots" ADD CONSTRAINT "consignment_stock_lots_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "consignment_invoices"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consignment_stock_movements" ADD CONSTRAINT "consignment_stock_movements_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consignment_stock_movements" ADD CONSTRAINT "consignment_stock_movements_lotId_fkey" FOREIGN KEY ("lotId") REFERENCES "consignment_stock_lots"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consignment_stock_movements" ADD CONSTRAINT "consignment_stock_movements_warehouseId_fkey" FOREIGN KEY ("warehouseId") REFERENCES "inventory_warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consignment_stock_movements" ADD CONSTRAINT "consignment_stock_movements_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "farmer_suppliers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consignment_stock_movements" ADD CONSTRAINT "consignment_stock_movements_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "produce_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consignment_stock_movements" ADD CONSTRAINT "consignment_stock_movements_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "consignment_invoices"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "record_version_snapshots" ADD CONSTRAINT "record_version_snapshots_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recycle_bin_items" ADD CONSTRAINT "recycle_bin_items_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "backup_snapshots" ADD CONSTRAINT "backup_snapshots_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "system_settings" ADD CONSTRAINT "system_settings_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "migration_sync_records" ADD CONSTRAINT "migration_sync_records_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

