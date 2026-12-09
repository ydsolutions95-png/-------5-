-- ============================================================================
-- Migration 0008: Unified Commercial Trading, Procurement, Sales &
-- Multi-Warehouse/Location Inventory Management System
-- Strictly additive & backward-compatible with all existing FarmerTrust ERP tables.
-- ============================================================================

-- 1. User Scope Limits & Product Commercial Attributes
ALTER TABLE "erp_users"
  ADD COLUMN IF NOT EXISTS "maxDiscountPercent" NUMERIC(8, 4) NOT NULL DEFAULT 100,
  ADD COLUMN IF NOT EXISTS "maxApprovalAmount" NUMERIC(18, 4),
  ADD COLUMN IF NOT EXISTS "allowNegativeStockOverride" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "allowedWarehouseIds" JSONB;

ALTER TABLE "produce_items"
  ADD COLUMN IF NOT EXISTS "nameEn" TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS "description" TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS "barcode" TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS "minStockQty" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "reorderPoint" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "maxStockQty" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "valuationPolicy" TEXT NOT NULL DEFAULT 'FIFO',
  ADD COLUMN IF NOT EXISTS "trackBatches" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "trackExpiry" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "sellByWeight" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "allowFractional" BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE "consignment_invoices"
  ADD COLUMN IF NOT EXISTS "consignmentLotId" TEXT;

ALTER TABLE "system_settings"
  ADD COLUMN IF NOT EXISTS "allowDuplicateVendorInvoice" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "allowOverReceiptPercent" NUMERIC(8, 4) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "defaultValuationPolicy" TEXT NOT NULL DEFAULT 'FIFO',
  ADD COLUMN IF NOT EXISTS "allowNegativeCommercialStock" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "creditLimitAction" TEXT NOT NULL DEFAULT 'block';

-- 2. Product Unit Conversions
CREATE TABLE IF NOT EXISTS "product_unit_conversions" (
  "id" TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "itemId" TEXT NOT NULL,
  "unitId" TEXT,
  "unitName" TEXT NOT NULL,
  "conversionFactor" NUMERIC(18, 6) NOT NULL DEFAULT 1,
  "barcode" TEXT NOT NULL DEFAULT '',
  "defaultPurchasePrice" NUMERIC(18, 4),
  "defaultSalePrice" NUMERIC(18, 4),
  "isDefaultPurchase" BOOLEAN NOT NULL DEFAULT false,
  "isDefaultSale" BOOLEAN NOT NULL DEFAULT false,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "product_unit_conversions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "chk_puc_positive_factor" CHECK ("conversionFactor" > 0),
  CONSTRAINT "product_unit_conversions_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "produce_items"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "product_unit_conversions_companyId_itemId_unitName_key" ON "product_unit_conversions"("companyId", "itemId", "unitName");
CREATE INDEX IF NOT EXISTS "product_unit_conversions_companyId_itemId_idx" ON "product_unit_conversions"("companyId", "itemId");

-- 3. Warehouses, Locations, Balances & Reservations
ALTER TABLE "inventory_warehouses"
  ADD COLUMN IF NOT EXISTS "managerName" TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS "address" TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS "warehouseType" TEXT NOT NULL DEFAULT 'main',
  ADD COLUMN IF NOT EXISTS "allowReceipt" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "allowIssue" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "allowTransfer" BOOLEAN NOT NULL DEFAULT true;

CREATE TABLE IF NOT EXISTS "warehouse_locations" (
  "id" TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "warehouseId" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "zoneType" TEXT NOT NULL DEFAULT 'storage',
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "warehouse_locations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "warehouse_locations_warehouseId_fkey" FOREIGN KEY ("warehouseId") REFERENCES "inventory_warehouses"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "warehouse_locations_companyId_warehouseId_code_key" ON "warehouse_locations"("companyId", "warehouseId", "code");
CREATE INDEX IF NOT EXISTS "warehouse_locations_companyId_warehouseId_idx" ON "warehouse_locations"("companyId", "warehouseId");

ALTER TABLE "owned_inventory_balances"
  ADD COLUMN IF NOT EXISTS "reservedQty" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "qcPendingQty" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "damagedQty" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "nonSellableQty" NUMERIC(18, 4) NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS "owned_location_balances" (
  "id" TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "warehouseId" TEXT NOT NULL,
  "locationId" TEXT NOT NULL,
  "itemId" TEXT NOT NULL,
  "qtyOnHand" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  "reservedQty" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  "damagedQty" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "owned_location_balances_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "owned_location_balances_warehouseId_fkey" FOREIGN KEY ("warehouseId") REFERENCES "inventory_warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "owned_location_balances_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "warehouse_locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "owned_location_balances_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "produce_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "owned_location_balances_companyId_warehouseId_locationId_itemId_key" ON "owned_location_balances"("companyId", "warehouseId", "locationId", "itemId");
CREATE INDEX IF NOT EXISTS "owned_location_balances_companyId_itemId_idx" ON "owned_location_balances"("companyId", "itemId");

ALTER TABLE "owned_inventory_cost_layers"
  ADD COLUMN IF NOT EXISTS "locationId" TEXT,
  ADD COLUMN IF NOT EXISTS "purchaseInvoiceId" TEXT,
  ADD COLUMN IF NOT EXISTS "batchNo" TEXT,
  ADD COLUMN IF NOT EXISTS "expiryDate" TEXT,
  ADD COLUMN IF NOT EXISTS "landedCostAdded" NUMERIC(18, 4) NOT NULL DEFAULT 0;

ALTER TABLE "owned_inventory_movements"
  ADD COLUMN IF NOT EXISTS "locationId" TEXT,
  ADD COLUMN IF NOT EXISTS "ownershipType" TEXT NOT NULL DEFAULT 'AGENCY_OWNED',
  ADD COLUMN IF NOT EXISTS "unitName" TEXT,
  ADD COLUMN IF NOT EXISTS "originalQty" NUMERIC(18, 4),
  ADD COLUMN IF NOT EXISTS "conversionFactor" NUMERIC(18, 6) NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS "sourceDocType" TEXT,
  ADD COLUMN IF NOT EXISTS "sourceDocId" TEXT,
  ADD COLUMN IF NOT EXISTS "batchNo" TEXT,
  ADD COLUMN IF NOT EXISTS "expiryDate" TEXT,
  ADD COLUMN IF NOT EXISTS "reversalOfMovementId" TEXT;
CREATE INDEX IF NOT EXISTS "owned_inventory_movements_source_idx" ON "owned_inventory_movements"("companyId", "sourceDocType", "sourceDocId");

CREATE TABLE IF NOT EXISTS "inventory_reservations" (
  "id" TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "branchId" TEXT NOT NULL,
  "warehouseId" TEXT NOT NULL,
  "locationId" TEXT,
  "itemId" TEXT NOT NULL,
  "ownershipType" TEXT NOT NULL DEFAULT 'AGENCY_OWNED',
  "salesOrderId" TEXT NOT NULL,
  "salesOrderLineId" TEXT,
  "qty" NUMERIC(18, 4) NOT NULL,
  "fulfilledQty" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  "status" TEXT NOT NULL DEFAULT 'active',
  "expiresAt" TEXT,
  "createdBy" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "inventory_reservations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "chk_res_qty_positive" CHECK ("qty" > 0 AND "fulfilledQty" >= 0 AND "fulfilledQty" <= "qty"),
  CONSTRAINT "inventory_reservations_warehouseId_fkey" FOREIGN KEY ("warehouseId") REFERENCES "inventory_warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "inventory_reservations_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "produce_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "inventory_reservations_lookup_idx" ON "inventory_reservations"("companyId", "warehouseId", "itemId", "status");
CREATE INDEX IF NOT EXISTS "inventory_reservations_so_idx" ON "inventory_reservations"("companyId", "salesOrderId");

-- 4. Governance Tables (DocumentSequence, IdempotencyRecord, AccountingPostingMap)
CREATE TABLE IF NOT EXISTS "document_sequences" (
  "id" TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "docType" TEXT NOT NULL,
  "prefix" TEXT NOT NULL DEFAULT '',
  "fiscalYear" TEXT NOT NULL DEFAULT 'ALL',
  "nextNo" INTEGER NOT NULL DEFAULT 1,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "document_sequences_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "document_sequences_companyId_docType_fiscalYear_key" ON "document_sequences"("companyId", "docType", "fiscalYear");

CREATE TABLE IF NOT EXISTS "idempotency_records" (
  "id" TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  "operationType" TEXT NOT NULL,
  "entityId" TEXT NOT NULL,
  "responseJson" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "idempotency_records_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "idempotency_records_companyId_idempotencyKey_key" ON "idempotency_records"("companyId", "idempotencyKey");

CREATE TABLE IF NOT EXISTS "accounting_posting_maps" (
  "id" TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "eventCode" TEXT NOT NULL,
  "eventName" TEXT NOT NULL,
  "debitAccountId" TEXT,
  "creditAccountId" TEXT,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "notes" TEXT NOT NULL DEFAULT '',
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "accounting_posting_maps_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "accounting_posting_maps_companyId_eventCode_key" ON "accounting_posting_maps"("companyId", "eventCode");

-- 5. Ownership Transfer & Stock Counts
CREATE TABLE IF NOT EXISTS "ownership_transfers" (
  "id" TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "branchId" TEXT NOT NULL,
  "transferNo" TEXT NOT NULL,
  "date" TEXT NOT NULL,
  "direction" TEXT NOT NULL,
  "warehouseId" TEXT NOT NULL,
  "supplierId" TEXT,
  "supplierName" TEXT,
  "lotId" TEXT,
  "status" TEXT NOT NULL DEFAULT 'draft',
  "totalAmount" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  "notes" TEXT NOT NULL DEFAULT '',
  "journalEntryId" TEXT,
  "reversalJournalEntryId" TEXT,
  "createdBy" TEXT,
  "reviewedBy" TEXT,
  "approvedBy" TEXT,
  "postedBy" TEXT,
  "postedAt" TEXT,
  "reversedBy" TEXT,
  "version" INTEGER NOT NULL DEFAULT 1,
  "isDeleted" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ownership_transfers_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "ownership_transfers_companyId_transferNo_key" ON "ownership_transfers"("companyId", "transferNo");
CREATE INDEX IF NOT EXISTS "ownership_transfers_companyId_date_idx" ON "ownership_transfers"("companyId", "date");

CREATE TABLE IF NOT EXISTS "ownership_transfer_lines" (
  "id" TEXT NOT NULL,
  "transferId" TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "itemId" TEXT NOT NULL,
  "itemName" TEXT NOT NULL,
  "unitName" TEXT NOT NULL,
  "originalQty" NUMERIC(18, 4) NOT NULL,
  "conversionFactor" NUMERIC(18, 6) NOT NULL DEFAULT 1,
  "baseQty" NUMERIC(18, 4) NOT NULL,
  "unitCost" NUMERIC(18, 4) NOT NULL,
  "lineTotal" NUMERIC(18, 4) NOT NULL,
  "lotId" TEXT,
  "notes" TEXT NOT NULL DEFAULT '',
  CONSTRAINT "ownership_transfer_lines_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ownership_transfer_lines_transferId_fkey" FOREIGN KEY ("transferId") REFERENCES "ownership_transfers"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "ownership_transfer_lines_transferId_idx" ON "ownership_transfer_lines"("transferId");

CREATE TABLE IF NOT EXISTS "stock_counts" (
  "id" TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "branchId" TEXT NOT NULL,
  "countNo" TEXT NOT NULL,
  "date" TEXT NOT NULL,
  "warehouseId" TEXT NOT NULL,
  "ownershipScope" TEXT NOT NULL DEFAULT 'AGENCY_OWNED',
  "countMode" TEXT NOT NULL DEFAULT 'periodic',
  "status" TEXT NOT NULL DEFAULT 'draft',
  "notes" TEXT NOT NULL DEFAULT '',
  "journalEntryId" TEXT,
  "createdBy" TEXT,
  "reviewedBy" TEXT,
  "approvedBy" TEXT,
  "postedBy" TEXT,
  "postedAt" TEXT,
  "version" INTEGER NOT NULL DEFAULT 1,
  "isDeleted" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "stock_counts_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "stock_counts_companyId_countNo_key" ON "stock_counts"("companyId", "countNo");
CREATE INDEX IF NOT EXISTS "stock_counts_lookup_idx" ON "stock_counts"("companyId", "warehouseId", "date");

CREATE TABLE IF NOT EXISTS "stock_count_lines" (
  "id" TEXT NOT NULL,
  "countId" TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "itemId" TEXT NOT NULL,
  "itemName" TEXT NOT NULL,
  "locationId" TEXT,
  "lotId" TEXT,
  "ownershipScope" TEXT NOT NULL DEFAULT 'AGENCY_OWNED',
  "bookQty" NUMERIC(18, 4) NOT NULL,
  "countedQty" NUMERIC(18, 4),
  "varianceQty" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  "unitCost" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  "varianceValue" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  "reason" TEXT NOT NULL DEFAULT '',
  CONSTRAINT "stock_count_lines_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "stock_count_lines_countId_fkey" FOREIGN KEY ("countId") REFERENCES "stock_counts"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "stock_count_lines_countId_idx" ON "stock_count_lines"("countId");

-- 6. Procurement Cycle Tables
CREATE TABLE IF NOT EXISTS "purchase_requests" (
  "id" TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "branchId" TEXT NOT NULL,
  "requestNo" TEXT NOT NULL,
  "date" TEXT NOT NULL,
  "neededDate" TEXT,
  "warehouseId" TEXT,
  "department" TEXT NOT NULL DEFAULT '',
  "status" TEXT NOT NULL DEFAULT 'draft',
  "notes" TEXT NOT NULL DEFAULT '',
  "createdBy" TEXT,
  "reviewedBy" TEXT,
  "approvedBy" TEXT,
  "version" INTEGER NOT NULL DEFAULT 1,
  "isDeleted" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "purchase_requests_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "purchase_requests_companyId_requestNo_key" ON "purchase_requests"("companyId", "requestNo");
CREATE INDEX IF NOT EXISTS "purchase_requests_companyId_date_idx" ON "purchase_requests"("companyId", "date");

CREATE TABLE IF NOT EXISTS "purchase_request_lines" (
  "id" TEXT NOT NULL,
  "requestId" TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "itemId" TEXT NOT NULL,
  "itemName" TEXT NOT NULL,
  "unitName" TEXT NOT NULL,
  "qty" NUMERIC(18, 4) NOT NULL,
  "conversionFactor" NUMERIC(18, 6) NOT NULL DEFAULT 1,
  "baseQty" NUMERIC(18, 4) NOT NULL,
  "estimatedPrice" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  "orderedQty" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  "notes" TEXT NOT NULL DEFAULT '',
  CONSTRAINT "purchase_request_lines_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "purchase_request_lines_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "purchase_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "purchase_request_lines_requestId_idx" ON "purchase_request_lines"("requestId");

CREATE TABLE IF NOT EXISTS "purchase_orders" (
  "id" TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "branchId" TEXT NOT NULL,
  "orderNo" TEXT NOT NULL,
  "date" TEXT NOT NULL,
  "expectedDate" TEXT,
  "supplierId" TEXT NOT NULL,
  "supplierName" TEXT NOT NULL,
  "warehouseId" TEXT NOT NULL,
  "requestId" TEXT,
  "currencyCode" TEXT NOT NULL DEFAULT 'YER',
  "exchangeRate" NUMERIC(18, 6) NOT NULL DEFAULT 1,
  "paymentTerms" TEXT NOT NULL DEFAULT 'credit',
  "status" TEXT NOT NULL DEFAULT 'draft',
  "subtotal" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  "discountTotal" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  "taxTotal" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  "netTotal" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  "notes" TEXT NOT NULL DEFAULT '',
  "createdBy" TEXT,
  "reviewedBy" TEXT,
  "approvedBy" TEXT,
  "version" INTEGER NOT NULL DEFAULT 1,
  "isDeleted" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "purchase_orders_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "purchase_orders_companyId_orderNo_key" ON "purchase_orders"("companyId", "orderNo");
CREATE INDEX IF NOT EXISTS "purchase_orders_companyId_supplierId_date_idx" ON "purchase_orders"("companyId", "supplierId", "date");

CREATE TABLE IF NOT EXISTS "purchase_order_lines" (
  "id" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "itemId" TEXT NOT NULL,
  "itemName" TEXT NOT NULL,
  "unitName" TEXT NOT NULL,
  "qty" NUMERIC(18, 4) NOT NULL,
  "conversionFactor" NUMERIC(18, 6) NOT NULL DEFAULT 1,
  "baseQty" NUMERIC(18, 4) NOT NULL,
  "unitPrice" NUMERIC(18, 4) NOT NULL,
  "discountAmount" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  "taxAmount" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  "lineTotal" NUMERIC(18, 4) NOT NULL,
  "receivedBaseQty" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  "invoicedBaseQty" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  "notes" TEXT NOT NULL DEFAULT '',
  CONSTRAINT "purchase_order_lines_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "purchase_order_lines_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "purchase_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "purchase_order_lines_orderId_idx" ON "purchase_order_lines"("orderId");

CREATE TABLE IF NOT EXISTS "goods_receipts" (
  "id" TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "branchId" TEXT NOT NULL,
  "receiptNo" TEXT NOT NULL,
  "date" TEXT NOT NULL,
  "supplierId" TEXT NOT NULL,
  "supplierName" TEXT NOT NULL,
  "warehouseId" TEXT NOT NULL,
  "purchaseOrderId" TEXT,
  "deliveryNoteNo" TEXT NOT NULL DEFAULT '',
  "status" TEXT NOT NULL DEFAULT 'draft',
  "totalAcceptedCost" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  "journalEntryId" TEXT,
  "notes" TEXT NOT NULL DEFAULT '',
  "createdBy" TEXT,
  "reviewedBy" TEXT,
  "approvedBy" TEXT,
  "postedBy" TEXT,
  "postedAt" TEXT,
  "version" INTEGER NOT NULL DEFAULT 1,
  "isDeleted" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "goods_receipts_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "goods_receipts_companyId_receiptNo_key" ON "goods_receipts"("companyId", "receiptNo");
CREATE INDEX IF NOT EXISTS "goods_receipts_companyId_po_idx" ON "goods_receipts"("companyId", "purchaseOrderId");

CREATE TABLE IF NOT EXISTS "goods_receipt_lines" (
  "id" TEXT NOT NULL,
  "receiptId" TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "purchaseOrderLineId" TEXT,
  "itemId" TEXT NOT NULL,
  "itemName" TEXT NOT NULL,
  "locationId" TEXT,
  "unitName" TEXT NOT NULL,
  "orderedQty" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  "receivedQty" NUMERIC(18, 4) NOT NULL,
  "acceptedQty" NUMERIC(18, 4) NOT NULL,
  "rejectedQty" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  "conversionFactor" NUMERIC(18, 6) NOT NULL DEFAULT 1,
  "acceptedBaseQty" NUMERIC(18, 4) NOT NULL,
  "unitCost" NUMERIC(18, 4) NOT NULL,
  "lineTotalCost" NUMERIC(18, 4) NOT NULL,
  "qcStatus" TEXT NOT NULL DEFAULT 'accepted',
  "batchNo" TEXT,
  "expiryDate" TEXT,
  "invoicedBaseQty" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  "notes" TEXT NOT NULL DEFAULT '',
  CONSTRAINT "goods_receipt_lines_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "goods_receipt_lines_receiptId_fkey" FOREIGN KEY ("receiptId") REFERENCES "goods_receipts"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "goods_receipt_lines_receiptId_idx" ON "goods_receipt_lines"("receiptId");

CREATE TABLE IF NOT EXISTS "purchase_invoices" (
  "id" TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "branchId" TEXT NOT NULL,
  "invoiceNo" TEXT NOT NULL,
  "vendorInvoiceNo" TEXT NOT NULL DEFAULT '',
  "date" TEXT NOT NULL,
  "dueDate" TEXT,
  "supplierId" TEXT NOT NULL,
  "supplierName" TEXT NOT NULL,
  "warehouseId" TEXT NOT NULL,
  "purchaseOrderId" TEXT,
  "goodsReceiptId" TEXT,
  "paymentType" TEXT NOT NULL DEFAULT 'credit',
  "cashboxId" TEXT,
  "currencyCode" TEXT NOT NULL DEFAULT 'YER',
  "exchangeRate" NUMERIC(18, 6) NOT NULL DEFAULT 1,
  "subtotal" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  "discountTotal" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  "taxTotal" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  "landedCostTotal" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  "netTotal" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  "paidAmount" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  "remainingAmount" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  "status" TEXT NOT NULL DEFAULT 'draft',
  "isPosted" BOOLEAN NOT NULL DEFAULT false,
  "journalEntryId" TEXT,
  "reversalJournalEntryId" TEXT,
  "notes" TEXT NOT NULL DEFAULT '',
  "createdBy" TEXT,
  "reviewedBy" TEXT,
  "approvedBy" TEXT,
  "postedBy" TEXT,
  "postedAt" TEXT,
  "reversedBy" TEXT,
  "reversedAt" TEXT,
  "version" INTEGER NOT NULL DEFAULT 1,
  "isDeleted" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "purchase_invoices_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "purchase_invoices_companyId_invoiceNo_key" ON "purchase_invoices"("companyId", "invoiceNo");
CREATE INDEX IF NOT EXISTS "purchase_invoices_companyId_supplierId_date_idx" ON "purchase_invoices"("companyId", "supplierId", "date");

CREATE TABLE IF NOT EXISTS "purchase_invoice_lines" (
  "id" TEXT NOT NULL,
  "invoiceId" TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "itemId" TEXT NOT NULL,
  "itemName" TEXT NOT NULL,
  "locationId" TEXT,
  "goodsReceiptLineId" TEXT,
  "unitName" TEXT NOT NULL,
  "qty" NUMERIC(18, 4) NOT NULL,
  "conversionFactor" NUMERIC(18, 6) NOT NULL DEFAULT 1,
  "baseQty" NUMERIC(18, 4) NOT NULL,
  "unitPrice" NUMERIC(18, 4) NOT NULL,
  "discountAmount" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  "taxAmount" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  "allocatedExpense" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  "effectiveUnitCost" NUMERIC(18, 4) NOT NULL,
  "lineTotal" NUMERIC(18, 4) NOT NULL,
  "batchNo" TEXT,
  "expiryDate" TEXT,
  "returnedBaseQty" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  CONSTRAINT "purchase_invoice_lines_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "purchase_invoice_lines_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "purchase_invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "purchase_invoice_lines_invoiceId_idx" ON "purchase_invoice_lines"("invoiceId");

CREATE TABLE IF NOT EXISTS "purchase_expense_allocations" (
  "id" TEXT NOT NULL,
  "invoiceId" TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "expenseType" TEXT NOT NULL,
  "description" TEXT NOT NULL DEFAULT '',
  "amount" NUMERIC(18, 4) NOT NULL,
  "allocationMethod" TEXT NOT NULL DEFAULT 'value',
  "capitalizeToInventory" BOOLEAN NOT NULL DEFAULT true,
  "creditAccountId" TEXT,
  "cashboxId" TEXT,
  CONSTRAINT "purchase_expense_allocations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "purchase_expense_allocations_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "purchase_invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "purchase_expense_allocations_invoiceId_idx" ON "purchase_expense_allocations"("invoiceId");

CREATE TABLE IF NOT EXISTS "purchase_returns" (
  "id" TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "branchId" TEXT NOT NULL,
  "returnNo" TEXT NOT NULL,
  "date" TEXT NOT NULL,
  "supplierId" TEXT NOT NULL,
  "supplierName" TEXT NOT NULL,
  "warehouseId" TEXT NOT NULL,
  "purchaseInvoiceId" TEXT,
  "settlementMode" TEXT NOT NULL DEFAULT 'credit_note',
  "cashboxId" TEXT,
  "totalAmount" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  "status" TEXT NOT NULL DEFAULT 'draft',
  "isPosted" BOOLEAN NOT NULL DEFAULT false,
  "journalEntryId" TEXT,
  "notes" TEXT NOT NULL DEFAULT '',
  "createdBy" TEXT,
  "approvedBy" TEXT,
  "postedBy" TEXT,
  "postedAt" TEXT,
  "version" INTEGER NOT NULL DEFAULT 1,
  "isDeleted" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "purchase_returns_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "purchase_returns_companyId_returnNo_key" ON "purchase_returns"("companyId", "returnNo");
CREATE INDEX IF NOT EXISTS "purchase_returns_companyId_supplierId_idx" ON "purchase_returns"("companyId", "supplierId");

CREATE TABLE IF NOT EXISTS "purchase_return_lines" (
  "id" TEXT NOT NULL,
  "returnId" TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "itemId" TEXT NOT NULL,
  "itemName" TEXT NOT NULL,
  "locationId" TEXT,
  "unitName" TEXT NOT NULL,
  "qty" NUMERIC(18, 4) NOT NULL,
  "conversionFactor" NUMERIC(18, 6) NOT NULL DEFAULT 1,
  "baseQty" NUMERIC(18, 4) NOT NULL,
  "unitCost" NUMERIC(18, 4) NOT NULL,
  "lineTotal" NUMERIC(18, 4) NOT NULL,
  "reason" TEXT NOT NULL DEFAULT '',
  CONSTRAINT "purchase_return_lines_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "purchase_return_lines_returnId_fkey" FOREIGN KEY ("returnId") REFERENCES "purchase_returns"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "purchase_return_lines_returnId_idx" ON "purchase_return_lines"("returnId");

-- 7. Commercial Sales Cycle Tables
CREATE TABLE IF NOT EXISTS "sales_quotations" (
  "id" TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "branchId" TEXT NOT NULL,
  "quotationNo" TEXT NOT NULL,
  "date" TEXT NOT NULL,
  "validUntil" TEXT,
  "customerId" TEXT NOT NULL,
  "customerName" TEXT NOT NULL,
  "warehouseId" TEXT NOT NULL,
  "currencyCode" TEXT NOT NULL DEFAULT 'YER',
  "exchangeRate" NUMERIC(18, 6) NOT NULL DEFAULT 1,
  "subtotal" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  "discountTotal" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  "taxTotal" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  "netTotal" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  "status" TEXT NOT NULL DEFAULT 'draft',
  "notes" TEXT NOT NULL DEFAULT '',
  "createdBy" TEXT,
  "approvedBy" TEXT,
  "version" INTEGER NOT NULL DEFAULT 1,
  "isDeleted" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "sales_quotations_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "sales_quotations_companyId_quotationNo_key" ON "sales_quotations"("companyId", "quotationNo");
CREATE INDEX IF NOT EXISTS "sales_quotations_companyId_customerId_idx" ON "sales_quotations"("companyId", "customerId");

CREATE TABLE IF NOT EXISTS "sales_quotation_lines" (
  "id" TEXT NOT NULL,
  "quotationId" TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "itemId" TEXT NOT NULL,
  "itemName" TEXT NOT NULL,
  "unitName" TEXT NOT NULL,
  "qty" NUMERIC(18, 4) NOT NULL,
  "conversionFactor" NUMERIC(18, 6) NOT NULL DEFAULT 1,
  "baseQty" NUMERIC(18, 4) NOT NULL,
  "unitPrice" NUMERIC(18, 4) NOT NULL,
  "discountAmount" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  "taxAmount" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  "lineTotal" NUMERIC(18, 4) NOT NULL,
  CONSTRAINT "sales_quotation_lines_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "sales_quotation_lines_quotationId_fkey" FOREIGN KEY ("quotationId") REFERENCES "sales_quotations"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "sales_quotation_lines_quotationId_idx" ON "sales_quotation_lines"("quotationId");

CREATE TABLE IF NOT EXISTS "sales_orders" (
  "id" TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "branchId" TEXT NOT NULL,
  "orderNo" TEXT NOT NULL,
  "date" TEXT NOT NULL,
  "deliveryDate" TEXT,
  "customerId" TEXT NOT NULL,
  "customerName" TEXT NOT NULL,
  "warehouseId" TEXT NOT NULL,
  "quotationId" TEXT,
  "currencyCode" TEXT NOT NULL DEFAULT 'YER',
  "exchangeRate" NUMERIC(18, 6) NOT NULL DEFAULT 1,
  "paymentTerms" TEXT NOT NULL DEFAULT 'cash',
  "subtotal" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  "discountTotal" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  "taxTotal" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  "netTotal" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  "status" TEXT NOT NULL DEFAULT 'draft',
  "notes" TEXT NOT NULL DEFAULT '',
  "createdBy" TEXT,
  "reviewedBy" TEXT,
  "approvedBy" TEXT,
  "version" INTEGER NOT NULL DEFAULT 1,
  "isDeleted" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "sales_orders_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "sales_orders_companyId_orderNo_key" ON "sales_orders"("companyId", "orderNo");
CREATE INDEX IF NOT EXISTS "sales_orders_companyId_customerId_date_idx" ON "sales_orders"("companyId", "customerId", "date");

CREATE TABLE IF NOT EXISTS "sales_order_lines" (
  "id" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "itemId" TEXT NOT NULL,
  "itemName" TEXT NOT NULL,
  "locationId" TEXT,
  "unitName" TEXT NOT NULL,
  "qty" NUMERIC(18, 4) NOT NULL,
  "conversionFactor" NUMERIC(18, 6) NOT NULL DEFAULT 1,
  "baseQty" NUMERIC(18, 4) NOT NULL,
  "unitPrice" NUMERIC(18, 4) NOT NULL,
  "discountAmount" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  "taxAmount" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  "lineTotal" NUMERIC(18, 4) NOT NULL,
  "reservedBaseQty" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  "deliveredBaseQty" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  "invoicedBaseQty" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  CONSTRAINT "sales_order_lines_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "sales_order_lines_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "sales_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "sales_order_lines_orderId_idx" ON "sales_order_lines"("orderId");

CREATE TABLE IF NOT EXISTS "sales_deliveries" (
  "id" TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "branchId" TEXT NOT NULL,
  "deliveryNo" TEXT NOT NULL,
  "date" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "customerName" TEXT NOT NULL,
  "warehouseId" TEXT NOT NULL,
  "salesOrderId" TEXT,
  "driverName" TEXT NOT NULL DEFAULT '',
  "status" TEXT NOT NULL DEFAULT 'draft',
  "isPosted" BOOLEAN NOT NULL DEFAULT false,
  "totalCogs" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  "journalEntryId" TEXT,
  "notes" TEXT NOT NULL DEFAULT '',
  "createdBy" TEXT,
  "approvedBy" TEXT,
  "postedBy" TEXT,
  "postedAt" TEXT,
  "version" INTEGER NOT NULL DEFAULT 1,
  "isDeleted" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "sales_deliveries_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "sales_deliveries_companyId_deliveryNo_key" ON "sales_deliveries"("companyId", "deliveryNo");
CREATE INDEX IF NOT EXISTS "sales_deliveries_companyId_so_idx" ON "sales_deliveries"("companyId", "salesOrderId");

CREATE TABLE IF NOT EXISTS "sales_delivery_lines" (
  "id" TEXT NOT NULL,
  "deliveryId" TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "salesOrderLineId" TEXT,
  "itemId" TEXT NOT NULL,
  "itemName" TEXT NOT NULL,
  "locationId" TEXT,
  "unitName" TEXT NOT NULL,
  "qty" NUMERIC(18, 4) NOT NULL,
  "conversionFactor" NUMERIC(18, 6) NOT NULL DEFAULT 1,
  "baseQty" NUMERIC(18, 4) NOT NULL,
  "unitCogs" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  "lineCogsTotal" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  "batchNo" TEXT,
  "expiryDate" TEXT,
  CONSTRAINT "sales_delivery_lines_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "sales_delivery_lines_deliveryId_fkey" FOREIGN KEY ("deliveryId") REFERENCES "sales_deliveries"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "sales_delivery_lines_deliveryId_idx" ON "sales_delivery_lines"("deliveryId");

CREATE TABLE IF NOT EXISTS "commercial_sales_invoices" (
  "id" TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "branchId" TEXT NOT NULL,
  "invoiceNo" TEXT NOT NULL,
  "date" TEXT NOT NULL,
  "dueDate" TEXT,
  "customerId" TEXT NOT NULL,
  "customerName" TEXT NOT NULL,
  "warehouseId" TEXT NOT NULL,
  "salesOrderId" TEXT,
  "salesDeliveryId" TEXT,
  "paymentType" TEXT NOT NULL DEFAULT 'cash',
  "cashboxId" TEXT,
  "currencyCode" TEXT NOT NULL DEFAULT 'YER',
  "exchangeRate" NUMERIC(18, 6) NOT NULL DEFAULT 1,
  "subtotal" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  "discountTotal" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  "taxTotal" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  "commercialExpenses" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  "netTotal" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  "cogsTotal" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  "grossProfit" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  "paidAmount" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  "remainingAmount" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  "status" TEXT NOT NULL DEFAULT 'draft',
  "isPosted" BOOLEAN NOT NULL DEFAULT false,
  "journalEntryId" TEXT,
  "reversalJournalEntryId" TEXT,
  "notes" TEXT NOT NULL DEFAULT '',
  "createdBy" TEXT,
  "reviewedBy" TEXT,
  "approvedBy" TEXT,
  "postedBy" TEXT,
  "postedAt" TEXT,
  "reversedBy" TEXT,
  "reversedAt" TEXT,
  "version" INTEGER NOT NULL DEFAULT 1,
  "isDeleted" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "commercial_sales_invoices_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "commercial_sales_invoices_companyId_invoiceNo_key" ON "commercial_sales_invoices"("companyId", "invoiceNo");
CREATE INDEX IF NOT EXISTS "commercial_sales_invoices_companyId_customerId_date_idx" ON "commercial_sales_invoices"("companyId", "customerId", "date");

CREATE TABLE IF NOT EXISTS "commercial_sales_invoice_lines" (
  "id" TEXT NOT NULL,
  "invoiceId" TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "itemId" TEXT NOT NULL,
  "itemName" TEXT NOT NULL,
  "locationId" TEXT,
  "unitName" TEXT NOT NULL,
  "qty" NUMERIC(18, 4) NOT NULL,
  "conversionFactor" NUMERIC(18, 6) NOT NULL DEFAULT 1,
  "baseQty" NUMERIC(18, 4) NOT NULL,
  "unitPrice" NUMERIC(18, 4) NOT NULL,
  "discountPercent" NUMERIC(8, 4) NOT NULL DEFAULT 0,
  "discountAmount" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  "taxAmount" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  "lineTotal" NUMERIC(18, 4) NOT NULL,
  "unitCogs" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  "lineCogsTotal" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  "lineProfit" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  "returnedBaseQty" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  CONSTRAINT "commercial_sales_invoice_lines_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "commercial_sales_invoice_lines_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "commercial_sales_invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "commercial_sales_invoice_lines_invoiceId_idx" ON "commercial_sales_invoice_lines"("invoiceId");

CREATE TABLE IF NOT EXISTS "sales_returns" (
  "id" TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "branchId" TEXT NOT NULL,
  "returnNo" TEXT NOT NULL,
  "date" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "customerName" TEXT NOT NULL,
  "warehouseId" TEXT NOT NULL,
  "commercialInvoiceId" TEXT,
  "settlementMode" TEXT NOT NULL DEFAULT 'credit_note',
  "cashboxId" TEXT,
  "totalAmount" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  "totalCogsRestored" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  "status" TEXT NOT NULL DEFAULT 'draft',
  "isPosted" BOOLEAN NOT NULL DEFAULT false,
  "journalEntryId" TEXT,
  "notes" TEXT NOT NULL DEFAULT '',
  "createdBy" TEXT,
  "approvedBy" TEXT,
  "postedBy" TEXT,
  "postedAt" TEXT,
  "version" INTEGER NOT NULL DEFAULT 1,
  "isDeleted" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "sales_returns_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "sales_returns_companyId_returnNo_key" ON "sales_returns"("companyId", "returnNo");
CREATE INDEX IF NOT EXISTS "sales_returns_companyId_customerId_idx" ON "sales_returns"("companyId", "customerId");

CREATE TABLE IF NOT EXISTS "sales_return_lines" (
  "id" TEXT NOT NULL,
  "returnId" TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "itemId" TEXT NOT NULL,
  "itemName" TEXT NOT NULL,
  "locationId" TEXT,
  "condition" TEXT NOT NULL DEFAULT 'good',
  "unitName" TEXT NOT NULL,
  "qty" NUMERIC(18, 4) NOT NULL,
  "conversionFactor" NUMERIC(18, 6) NOT NULL DEFAULT 1,
  "baseQty" NUMERIC(18, 4) NOT NULL,
  "unitPrice" NUMERIC(18, 4) NOT NULL,
  "unitCogs" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  "lineTotal" NUMERIC(18, 4) NOT NULL,
  "lineCogsTotal" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  "reason" TEXT NOT NULL DEFAULT '',
  CONSTRAINT "sales_return_lines_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "sales_return_lines_returnId_fkey" FOREIGN KEY ("returnId") REFERENCES "sales_returns"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "sales_return_lines_returnId_idx" ON "sales_return_lines"("returnId");

-- 8. Immutability Protection on Posted Commercial Purchase & Sales Invoices
CREATE OR REPLACE FUNCTION fn_protect_posted_commercial_doc()
RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD."isPosted" = true THEN
      RAISE EXCEPTION 'Posted commercial document % cannot be deleted physically; issue a formal reversal instead.', OLD."id";
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' AND OLD."isPosted" = true THEN
    IF NEW."isPosted" = true
       AND NEW."status" IN ('posted', 'reversed', 'partial_returned', 'returned')
       AND NEW."netTotal" = OLD."netTotal"
       AND NEW."warehouseId" = OLD."warehouseId"
       AND NEW."date" = OLD."date"
       AND NEW."isDeleted" = OLD."isDeleted" THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'Posted commercial document % is immutable; issue a reversal instead.', OLD."id";
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_purchase_invoice_immutable_posted ON "purchase_invoices";
CREATE TRIGGER trg_purchase_invoice_immutable_posted
  BEFORE UPDATE OR DELETE ON "purchase_invoices"
  FOR EACH ROW
  EXECUTE FUNCTION fn_protect_posted_commercial_doc();

DROP TRIGGER IF EXISTS trg_commercial_sales_invoice_immutable_posted ON "commercial_sales_invoices";
CREATE TRIGGER trg_commercial_sales_invoice_immutable_posted
  BEFORE UPDATE OR DELETE ON "commercial_sales_invoices"
  FOR EACH ROW
  EXECUTE FUNCTION fn_protect_posted_commercial_doc();
