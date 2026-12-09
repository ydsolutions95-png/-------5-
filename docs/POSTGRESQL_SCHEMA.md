# توثيق ومراجعة مخطط قاعدة البيانات العلائقية PostgreSQL (Prisma Schema & SQL Constraints)

**النظام:** FARMER TRUST ERP  
**إصدار المخطط:** Phase 3 (`prisma/schema.prisma` + `0001_init` + `0002_accounting_inventory_constraints`)  
**محرك التوافق:** PostgreSQL + Prisma ORM (`@prisma/client` / `PrismaPg` / `@electric-sql/pglite` للاختبارات المعزولة)  
**الاتصال:** عبر متغير البيئة `DATABASE_URL` حصراً (دون أي مفاتيح أو كلمات مرور مضمنة في الشفرة).

---

## 1. مبادئ التصميم والمراجعة المعمارية
1. **عدم تغيير أسماء الكيانات أو الحقول دون مبرر موثق:** حُفظت كافة أسماء النماذج والحقول الأساسية المتوافقة مع `src/types/accounting.ts` و`firebase-blueprint.json` مع تطبيع علاقات السطور (`CashSaleLine`, `CreditSaleLine`, `JournalEntryLine`, `SettlementAllocation`) إلى جداول علائقية مرتبطة بمفاتيح أجنبية صريحة (`FOREIGN KEY`).
2. **عزل الشركات والفروع (Multi-Tenant Isolation):** كل سجل تشغيلي ومحاسبي ومخزني يحتوي على `companyId` (و`branchId` حيثما ينطبق) مع فهارس مركّبة لمنع أي تسرب بيانات بين الشركات أو الفروع، وتتحقق طبقة `assertTenantScope` و`requireTenantScope` من النطاق في الخادم قبل أي عملية.
3. **حفظ السجلات وعدم الحذف الفيزيائي للسجلات المالية:** حُفظت حقول `isDeleted`, `deletedAt`, `deletedBy`, `version` في جميع الجداول التشغيلية مع سجل `AuditLog` غير قابل للتعديل أو الحذف (`trg_audit_log_append_only`).

---

## 2. خريطة الجداول والعلاقات والقيود

### أ. النطاق التنظيمي والوصول (Organization & Auth)
| الجدول (`@@map`) | النموذج في Prisma | الغرض والعلاقات والقيود |
|---|---|---|
| `companies` | `Company` | الكيان الأب لكل شركة (`isDemo` لضبط حماية `reset-demo`، `operatingMode`: `consignment_only` \| `hybrid_inventory`) |
| `branches` | `Branch` | فروع الشركة مرتبطة بـ `Company` (`@@unique([companyId, code])`) |
| `marketing_centers` | `MarketingCenter` | مراكز التسويق (الوكالة) |
| `fiscal_years` | `FiscalYear` | السنوات المالية (`status`: `open` \| `closed`) |
| `accounting_periods` | `AccountingPeriod` | الفترات المحاسبية داخل السنة المالية (`assertPeriodOpenInDb`) |
| `role_definitions` | `RoleDefinition` | مصفوفة الأدوار والصلاحيات (`permissions` JSONB) |
| `erp_users` | `ErpUser` | المستخدمون وأدوارهم المرتبطة بـ `companyId` و`branchId` دون أي ترقية تلقائية بالبريد |
| `server_auth_credentials` | `ServerAuthCredential` | بيانات مصادقة الخادم المشفرة بخوارزمية `scrypt` + ملح عشوائي 16 بايت |

### ب. الأطراف والبيانات المرجعية (Parties & Catalog)
- `supplier_groups` (`SupplierGroup`)، `customer_groups` (`CustomerGroup`)، `account_groups` (`AccountGroup`)
- `farmer_suppliers` (`FarmerSupplier`)، `credit_customers` (`CreditCustomer`)، `broker_employees` (`BrokerEmployee`)
- `produce_items` (`ProduceItem`)، `measure_units` (`MeasureUnit`)
- `currencies` (`Currency`)، `exchange_rate_history` (`ExchangeRateHistory`)

### ج. المحاسبة والقيود المزدوجة (Accounting Ledger & Double-Entry)
| الجدول | القيود والمحفزات المفروضة في PostgreSQL (`0002_accounting_inventory_constraints`) |
|---|---|
| `chart_accounts` | مرتبط بـ `Company` (`@@unique([companyId, code])`) |
| `journal_entries` | - فهرس فريد جزئي `uq_journal_entries_active_source_ref` على `("companyId", "sourceRefKey") WHERE sourceRefKey IS NOT NULL AND isDeleted = false AND isReversed = false` لمنع تكرار الترحيل.<br>- محفز `trg_je_immutable_posted`: يمنع تعديل أو حذف أو إلغاء ترحيل أي قيد مرحّل (`isPosted = true`)، ولا يسمح إلا بتحديث حقول العكس (`isReversed = true`, `reversalEntryId`) من خلال آلية العكس الموثقة.<br>- محفز مؤجل `CONSTRAINT TRIGGER trg_je_balance_check DEFERRABLE INITIALLY DEFERRED`: يتحقق عند التزام المعاملة من وجود سطرين على الأقل وتوازن القيد (`ABS(SUM(debit * exchangeRate) - SUM(credit * exchangeRate)) <= 0.05`). |
| `journal_entry_lines` | - قيد `CHECK chk_je_line_amounts`: يمنع القيم السالبة، ويمنع اجتماع مدين ودائن في سطر واحد (`NOT (debit > 0 AND credit > 0)`), ويلزم `exchangeRate > 0`.<br>- محفز `trg_je_line_immutable_posted`: يمنع إدراج أو تعديل أو حذف أي سطر يتبع قيداً مرحّلاً. |
| `posting_templates` | قوالب الترحيل المحاسبي الآلي |

### د. الفواتير، الصناديق، السندات، التسويات
- `consignment_invoices` (`ConsignmentInvoice`) + `cash_sale_lines` (`CashSaleLine`) + `credit_sale_lines` (`CreditSaleLine`)
- `cashboxes` (`Cashbox`) + `cashbox_sessions` (`CashboxSession`) + `cashbox_transfers` (`CashboxTransfer`)
- `vouchers` (`Voucher`)
- `farmer_settlements` (`FarmerSettlement`) + `settlement_allocations` (`SettlementAllocation`)

### هـ. فصل المخزون المملوك عن مخزون الأمانات (Strict Inventory Separation)
| النطاق | الجداول المستقلة | الضوابط الحتمية في قاعدة البيانات وطبقة Repository |
|---|---|---|
| **المخزون المملوك للوكالة** (`OWNED`) | `inventory_warehouses`, `owned_inventory_balances`, `owned_inventory_movements` | - قيد `CHECK chk_owned_inventory_scope`: يفرض `inventoryScope = 'OWNED'`.<br>- قيد `CHECK chk_owned_inventory_non_negative`: يمنع الكميات أو متوسط التكلفة السالبة.<br>- فهرس `@@unique([companyId, idempotencyKey])` لمنع تكرار الحركة.<br>- حساب المتوسط المرجح للتكلفة (WAC) وحفظ سجل الحركات وتعدد المستودعات والفروع. |
| **مخزون أمانات المزارعين** (`CONSIGNMENT`) | `consignment_stock_lots`, `consignment_stock_movements` | - قيد `CHECK chk_consignment_lot_scope`: يفرض `inventoryScope = 'CONSIGNMENT'`.<br>- قيد `CHECK chk_consignment_lot_quantities`: يفرض `remainingQty >= 0` و`ABS(remainingQty - (receivedQty - soldQty - returnedQty)) <= 0.0001`.<br>- إلزام `supplierId` (ملكية المزارع) وتتبع صافي المبيعات والعمولة وصافي مستحق المزارع والمرتجع للمزارع.<br>- منع استخدام أي رصيد أمانة في حركات المخزون المملوك (`ConsignmentIsolationError`)، دون التأثير على تكلفة بضاعة الوكالة (COGS) أو أرصدة المستودع المملوك. |

### و. التدقيق، النسخ، الاسترداد، ومزامنة الترحيل
- `audit_logs` (`AuditLog`): محمي بمحفز `trg_audit_log_append_only` لمنع `UPDATE` و`DELETE`.
- `record_version_snapshots` (`RecordVersionSnapshot`)
- `recycle_bin_items` (`RecycleBinItem`)
- `backup_snapshots` (`BackupSnapshot`): يخزن الحمولة المشفرة `AES-256-GCM` وبصمة `SHA-256`.
- `system_settings` (`SystemSetting`)
- `migration_sync_records` (`MigrationSyncRecord`): لتوثيق مطابقة الأعداد والتحقق التدريجي مع Firestore.

---

## 3. توثيق فروقات الترحيل من Firestore إلى PostgreSQL
| جدول Firestore | جدول PostgreSQL المقابل | ملاحظة التوثيق (بدون كسر التوافق) |
|---|---|---|
| `companies/{cid}/invoices/{id}` (payload.cashSales / creditSales) | `consignment_invoices` + `cash_sale_lines` + `credit_sale_lines` | تم تطبيع مصفوفات السطور إلى جداول فرعية بمفاتيح أجنبية (`onDelete: Cascade`) مع الاحتفاظ بدالة `mapInvoiceRowToDomain` لإرجاع نفس البنية للواجهة. |
| `companies/{cid}/invoices/{id}` (expenses object) | `expenseBags`, `expenseLabor`, `expenseGate`, `expenseCashAdvance`, `expenseGuard` | فُردت حقول المصاريف الخمسة في أعمدة رقمية مباشرة في PostgreSQL لتسريع الاستعلامات والتقارير المالية مع إعادتها داخل كائن `expenses` عند القراءة. |
| غير مفصول صراحة في Firestore | `owned_inventory_*` vs `consignment_stock_*` | استُحدثت جداول مستقلة لكل نطاق في PostgreSQL لتنفيذ العزل القانوني والمحاسبي والمخزني بين مخزون الأمانات والمخزون المملوك على مستوى قاعدة البيانات. |
