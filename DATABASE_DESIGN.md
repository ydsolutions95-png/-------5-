# تصميم قاعدة البيانات — PostgreSQL & Prisma (DATABASE_DESIGN)

**المصدر الرئيسي:** `prisma/schema.prisma` (46 نموذجاً / جدولاً علائقياً)  
**التهجيرات المطبّقة:** `0001_init` حتى `0005_restore_immutability_bypass`

---

## 1. معايير الأعمدة المالية والكميات والمفاتيح

- **المبالغ المالية والكميات:** جميعها من النوع العشري الدقيق `NUMERIC(18, 4)` (`Decimal(18, 4)` في Prisma) لتفادي أخطاء الفاصلة العائمة الثنائية (IEEE-754).
- **أسعار الصرف ونسب العمولة:** `NUMERIC(18, 6)` لأسعار الصرف و`NUMERIC(8, 4)` لنسب العمولة.
- **عزل الشركات والفروع (Multi-Tenancy):** كل سجل تشغيلي ومحاسبي يرتبط بـ `companyId` (مع فهارس مركبة تبدأ بـ `companyId` وقيود `ON DELETE RESTRICT` على الشركة والفرع لمنع الحذف العشوائي).
- **مؤشرات عدم التكرار:** `@@unique([companyId, refNo])`, `@@unique([companyId, entryNo])`, `@@unique([companyId, settlementNo])`, `@@unique([companyId, idempotencyKey])`, `@@unique([companyId, lotCode])`.

---

## 2. تصنيف الجداول الـ 46 في المخطط

### أ. التنظيم والحوكمة والمصادقة (9 جداول)
1. `companies` (`Company`) — الشركات ووضع التشغيل (`consignment_only` / `mixed` / `owned_only`).
2. `branches` (`Branch`) — الفروع.
3. `marketing_centers` (`MarketingCenter`) — مراكز التسويق ونسب العمولات الافتراضية.
4. `fiscal_years` (`FiscalYear`) — السنوات المالية.
5. `accounting_periods` (`AccountingPeriod`) — الفترات المحاسبية الشهرية وحالتها (`open`/`closed`).
6. `role_definitions` (`RoleDefinition`) — الأدوار وصلاحيات RBAC (46 صلاحية).
7. `erp_users` (`ErpUser`) — ملفات مستخدمي الـ ERP وربطهم بالشركة والفرع والمركز.
8. `server_auth_credentials` (`ServerAuthCredential`) — بيانات الدخول المحلية المشفرة بـ `scrypt` + `salt`.
9. `server_sessions` (`ServerSession`) — جلسات الخادم (`tokenHash`, `expiresAt`, `revokedAt`) القابلة للإلغاء الفوري.

### ب. البيانات الأساسية والأطراف والعملات (10 جداول)
10. `supplier_groups` (`SupplierGroup`) — مجموعات الموردين/المزارعين.
11. `customer_groups` (`CustomerGroup`) — مجموعات العملاء.
12. `account_groups` (`AccountGroup`) — مجموعات الحسابات.
13. `farmer_suppliers` (`FarmerSupplier`) — الموردون والمزارعون مع حقول `isCustomer` (مورد عميل)، `subjectToFees`، `feeAmount`.
14. `credit_customers` (`CreditCustomer`) — العملاء الآجلون مع `subjectToFees`، `feeAmount`، و`linkedSupplierId`.
15. `broker_employees` (`BrokerEmployee`) — الدلالون والمندوبون.
16. `produce_items` (`ProduceItem`) — الأصناف الزراعية مع `subjectToFees` وتكلفة/كمية المخزون المملوك.
17. `measure_units` (`MeasureUnit`) — وحدات القياس والوزن التقريبي.
18. `currencies` (`Currency`) — العملات وأسعار الصرف الافتراضية.
19. `exchange_rate_history` (`ExchangeRateHistory`) — سجل تغييرات أسعار الصرف.

### ج. النواة المحاسبية والصناديق والفواتير والتسويات (13 جدولاً)
20. `chart_accounts` (`ChartAccount`) — شجرة دليل الحسابات الهرمية (`parentId` ذاتي).
21. `journal_entries` (`JournalEntry`) — رؤوس القيود (`lifecycleStatus`, `isPosted`, `isReversed`, `reviewedBy/At`, `approvedBy/At`, `postedBy/At`, `sourceRefKey`).
22. `journal_entry_lines` (`JournalEntryLine`) — أطراف القيود (`debit`, `credit`, `currencyCode`, `exchangeRate`, `partyKind`, `partyId`).
23. `posting_templates` (`PostingTemplate`) — قوالب الترحيل الآلي.
24. `cashboxes` (`Cashbox`) — الصناديق والربط الاختياري مع `chartAccountId`.
25. `cashbox_sessions` (`CashboxSession`) — جلسات فتح/إغلاق وجرد الصناديق وفروقات الجرد.
26. `cashbox_transfers` (`CashboxTransfer`) — التحويلات النقدية بين الصناديق.
27. `consignment_invoices` (`ConsignmentInvoice`) — فواتير البيع والعمولات والخصميات (`expenseBags`, `expenseLabor`, `expenseGate`, `expenseCashAdvance`, `expenseGuard`, `discounts`).
28. `cash_sale_lines` (`CashSaleLine`) — سطور المبيعات النقدية المرتبطة بالفاتورة.
29. `credit_sale_lines` (`CreditSaleLine`) — سطور المبيعات الآجلة مع عمود `fees`.
30. `vouchers` (`Voucher`) — سندات القبض والصرف المتعددة (`batchId`, `voucherNo`, `isPosted`).
31. `farmer_settlements` (`FarmerSettlement`) — تسويات مستحقات المزارعين (`lifecycleStatus`, `overpayOverrideReason`).
32. `settlement_allocations` (`SettlementAllocation`) — توزيع التسويات على فواتير المزارع (FIFO Allocation).

### د. المخزون المملوك، أمانات المزارعين، والسلف (6 جداول)
33. `inventory_warehouses` (`InventoryWarehouse`) — المستودعات وسياسة `allowNegativeStock`.
34. `owned_inventory_balances` (`OwnedInventoryBalance`) — أرصدة المخزون المملوك (`MWAC`: `qtyOnHand`, `avgCost`, `totalCostValue`).
35. `owned_inventory_cost_layers` (`OwnedInventoryCostLayer`) — طبقات التكلفة الحقيقية لـ **FIFO** (`originalQty`, `remainingQty`, `unitCost`, `receivedDate`).
36. `owned_inventory_movements` (`OwnedInventoryMovement`) — حركات الإدخال والإخراج والنقل والمرتجعات والجرد (`valuationMethod`, `fifoCostTotal`).
37. `consignment_stock_lots` (`ConsignmentStockLot`) — لوتات أمانات المزارعين (`receivedQty`, `soldQty`, `returnedQty`, `damagedQty`, `remainingQty`, `farmerNetPayable`).
38. `consignment_stock_movements` (`ConsignmentStockMovement`) — حركات الأمانات (استلام، بيع، مرتجع، تالف `CONSIGNMENT_DAMAGE`).
39. `farmer_advances` (`FarmerAdvance`) — سلف المزارعين النقدية والعينية وربطها بحالة التسوية لمنع الخصم المزدوج.

### هـ. الرقابة، السلة، النسخ الاحتياطي، والمزامنة (7 جداول)
40. `audit_logs` (`AuditLog`) — سجل المراجعة غير القابل للطمس (`beforeSnapshot`, `afterSnapshot`).
41. `record_version_snapshots` (`RecordVersionSnapshot`) — سجل إصدارات المستندات.
42. `recycle_bin_items` (`RecycleBinItem`) — سلة المحذوفات المنطقية القابلة للاستعادة.
43. `backup_snapshots` (`BackupSnapshot`) — لقطات النسخ الاحتياطي المشفرة بـ `AES-256-GCM` مع بصمة `SHA-256`.
44. `system_settings` (`SystemSetting`) — سياسات الشركة وإعدادات الرسوم الافتراضية والظهور.
45. `migration_sync_records` (`MigrationSyncRecord`) — سجل مقارنة التطابق التدريجي بين Firestore وPostgreSQL.
46. `sync_audit_logs` (`SyncAuditLog`) — سجل تدقيق عمليات المزامنة والتعارضات وحلولها.

---

## 3. سلسلة التهجيرات (Migrations 0001 → 0005)

| التهجير | الغرض الرئيسي |
|---|---|
| `0001_init` | إنشاء الجداول الأساسية الـ 42 وعلاقات المفاتيح الأجنبية والفهارس الفريدة. |
| `0002_accounting_inventory_constraints` | إضافة قيود `CHECK` والمحفزات المحاسبية والمخزنية: فرض توازن القيد (`SUM(debit) = SUM(credit)` عند `isPosted=true`)، منع تعديل أو حذف القيود المرحلة، ومنع الكميات السالبة في الأرصدة واللوتات. |
| `0003_decimal_monetary_and_sessions` | تحويل كافة الحقول النقدية والكمية في الجداول إلى `NUMERIC(18, 4)` و`NUMERIC(18, 6)` وإضافة جدول `server_sessions`. |
| `0004_enterprise_hardening_fifo_workflow` | إضافة جدول `owned_inventory_cost_layers` (FIFO)، `farmer_advances`، `sync_audit_logs`، عمود `damagedQty` في أمانات المزارعين، حقول المراجعة والاعتماد في القيود والفواتير والتسويات، وحصانة `trg_voucher_immutable_posted` للسندات المرحّلة، ومعاملات التلف السالبة باللوتات. |
| `0005_restore_immutability_bypass` | تحديث دوال المحفزات الثلاث (`fn_protect_posted_journal_entry`, `fn_protect_posted_journal_lines`, `fn_protect_posted_voucher`) لدعم المتغير المحلي الآمن للمعاملة `current_setting('app.bypass_immutability', true) = 'on'` أثناء الاسترداد المعاملاتي للنسخ الاحتياطي دون حاجة لـ `ALTER TABLE DISABLE TRIGGER` (تفادياً لخطأ `SQLSTATE 55006` وصلاحيات superuser). |
