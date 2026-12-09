# تقرير التدقيق الهندسي والمالي والأمني الشامل (AUDIT_REPORT)

**النظام:** FarmerTrust ERP — نظام إدارة وكالة أمانات المزارعين والتسويق الزراعي والمحاسبة المزدوجة  
**تاريخ التدقيق:** 2026-12-03  
**نطاق التدقيق:** فحص معماري ومصدري كامل للخادم (`src/server/*`, `src/db/*`, `src/repositories/*`, `prisma/*`)، نواة المحاسبة والمخزون (`src/core/*`)، واجهة المستخدم (`src/App.tsx`, `src/components/*`)، حزمة PWA والمزامنة (`vite.config.ts`, `src/services/*`)، وبيئة التشغيل المحلية في حاوية Linux وخيارات النشر على Windows دون Docker.

---

## 1. ملخص تنفيذي وحالة المشروع الراهنة (Executive Summary)

يمتلك المشروع بنية أساسية قوية تتضمن محركاً عشرياً (`Decimal.js`)، ومخطط PostgreSQL متقدماً (`prisma/schema.prisma`) مع محفزات سلامة القيد المزدوج ومنع الحذف/التعديل بعد الترحيل (`0002_accounting_inventory_constraints`)، وتحويل الأعمدة المالية إلى `NUMERIC(18, 4)` (`0003_decimal_monetary_and_sessions`)، وجلسات خادم قابلة للإلغاء (`server_sessions`).

مع ذلك، كشف التدقيق عن **ثغرات حرجة (P0)** ونواقص وظيفية جوهرية تمنع الإطلاق الإنتاجي المباشر قبل معالجتها:
1. **تكوين PWA يعرض استجابات `/api/*` للتخزين في Workbox Cache Storage (`vite.config.ts:71-80`).**
2. **صمت السقوط الاحتياطي (`PGLite Fallback`) عند تعذر الاتصال بـ PostgreSQL خارجي محدد عبر `DATABASE_URL` (`src/db/prisma.ts:135-147`).**
3. **نقطتا `/api/backup/create` و`/api/backup/restore` (`src/server/app.ts:1789-1968`) تعتمدان على JSON مرسل من العميل أو عائد إليه، ولا تصدّران حالة PostgreSQL مباشرة ولا تنفذان استرداداً معاملاتياً (Transactional Restore) فعلياً داخل قاعدة البيانات مع تحقق ما بعد الاسترداد.**
4. **دورة الاعتماد (`Draft → Review → Approved → Posted`) غير مكتملة التطبيق** في القيود (`JournalEntry`)، وفواتير التوريد (`postInvoiceAtomically` لا يفرض `approved` قبل `post`)، والتسويات (`SettlementsScreen` والخادم يسمحان بترحيل المسودة مباشرة)، كما تفتقر الجداول لحقول `reviewedBy` / `reviewedAt`.
5. **المخزون المملوك يعتمد المتوسط المرجح فقط (`MWAC`)** ويفتقد طبقات التكلفة الفعلية لـ **FIFO (`OwnedInventoryCostLayer`)**، كما تفتقر شاشة المخزون وحركات التلف في أمانات المزارعين (`damagedQty`) وسلف المزارعين المخصصة وأقفال الصفوف (`SELECT ... FOR UPDATE`) لمنع السباقات التزامنية.
6. **قائمة التدفقات النقدية (`Statement of Cash Flows`)** غير منجزة في `computeFinancialStatements` (`src/core/accountingEngine.ts`) ولا تعرض إلا ملخص دخول/خروج صناديق في `FinancialStatementsCenter.tsx`.
7. **غياب التحقق الصارم عبر Zod في أغلب نقاط `/api/erp/*`**، وإمكانية توليد مفاتيح توقيع وتشفير عشوائية مؤقتة في بيئة الإنتاج عند غياب `AUTH_TOKEN_SECRET` أو `BACKUP_ENCRYPTION_KEY` (`src/server/authMiddleware.ts:23-30`, `src/core/cryptoService.ts:17-29`).

---

## 2. تحليل البنية والمعمارية والاعتمادية المزدوجة (Architecture Audit)

| المحور | الحالة الحالية | المرجع في الشفرة | التقييم والأثر |
|---|---|---|---|
| مصدر الحقيقة | PostgreSQL + Prisma مع وجود أزرار ومؤشرات Firestore بارزة في `SyncManagementScreen.tsx` | `SyncManagementScreen.tsx:658-819` | يربك المستخدم ويبقي انطباعاً باعتماد Firestore رغم قرار جعل PostgreSQL مصدراً وحيداً. |
| وضع الاتصال بـ PostgreSQL | في `NODE_ENV !== 'production'` يسقط الاتصال صامتاً إلى `.data/pglite` عند فشل `DATABASE_URL` | `src/db/prisma.ts:133-147` | قد يخزن بيانات في ملف محلي بينما يظن المشغل أنه متصل بخادم PostgreSQL المستقل. |
| طبقة الوصول للبيانات | `PrismaErpRepository` (4,229 سطراً) يجمع العمليات في ملف واحد دون تقسيم كافٍ أو قفل صفوف `FOR UPDATE` | `src/repositories/prismaErpRepository.ts` | خطر سباق التزامن (Race Condition) عند البيع أو الصرف المتزامن من نفس الرصيد أو اللوت. |
| بيئة الحاوية الحالية | `psql` و`postgres` و`pg_dump` غير مثبّتة في الحاوية؛ `PGlite` (WASM Postgres) هو المحرك المتاح داخلياً | فحص بيئة Linux (`/usr/local/bin`) | يجب توثيق ذلك بشفافية، مع توفير نصوص Windows PostgreSQL 16+ دون Docker وتشغيل الاختبارات على PGlite المعزول. |

---

## 3. مراجعة الأمان والمصادقة والتحقق (Security Audit)

| المعرّف | الثغرة / المخالفة | الموقع الدقيق | الخطورة |
|---|---|---|---|
| **SEC-01** | تخزين استجابات `/api/*` داخل `api-cache` عبر `NetworkFirst` في `vite-plugin-pwa` قد يبقي بيانات مالية وحسابات وجلسات داخل Cache Storage. | `vite.config.ts:71-80` | **P0 حرج** |
| **SEC-02** | غياب `fail-fast` في بيئة `production` عندما تكون `AUTH_TOKEN_SECRET` أو `BACKUP_ENCRYPTION_KEY` غير مضبوطة (يولّد مفتاحاً عشوائياً مؤقتاً يُبطل الجلسات أو يفقد فك تشفير النسخ عند إعادة التشغيل). | `src/server/authMiddleware.ts:23-30`, `src/core/cryptoService.ts:17-29` | **P0 حرج** |
| **SEC-03** | غياب التحقق من صحة الحمولات عبر `Zod` في معظم مسارات الكتابة (`/api/erp/*`, `/api/inventory/*`, `/api/consignment/*`, `/api/backup/*`). | `src/server/app.ts:600-1968` | **P0 حرج** |
| **SEC-04** | فحص `requireTenantScope` يضبط `companyId` و`branchId` لكنه لا يتحقق من تقييد `centerId` عند تقييد المستخدم بمركز تسويق محدد. | `src/server/authMiddleware.ts:492-555` | **P1 عالٍ** |
| **SEC-05** | `UsersRolesScreen` في الواجهة يستدعي `onAddLocalUser` دون تمرير `password`/`username` إلى `POST /api/erp/users` لإنشاء بيانات دخول حقيقية في `ServerAuthCredential`. | `src/components/EnterpriseAdminScreens.tsx` | **P1 عالٍ** |
| **SEC-06** | `saveVoucherBatch` ينفّذ `tx.voucher.deleteMany` فيزيائياً للدفعة دون التحقق من منع حذف/تعديل السندات المرحلة (`isPosted = true`). | `src/repositories/prismaErpRepository.ts:1355-1363` | **P0 حرج** |
| **SEC-07** | نقاط `audit` في الاعتماديات: `bun audit` أظهر 8 ثغرات انتقالية (4 High عبر `firebase`/`@prisma/config`/`@hookform/resolvers` و4 Moderate عبر `workbox-build`/`eslint`). | `package.json` / `bun audit` | **P2 متوسط** |

---

## 4. مراجعة المحاسبة والدورة المستندية والقوائم المالية (Accounting Audit)

| المعرّف | الخلل المكتشف | الموقع الدقيق | الخطورة |
|---|---|---|---|
| **ACC-01** | دورة الحياة `Draft → Review → Approved → Posted` ناقصة: القيود اليومية لا تملك حالتي `review`/`approved` وتُرحّل مباشرة؛ `postInvoiceAtomically` يرحّل المسودات دون إلزام `approved`؛ `postSettlement` والواجهة يرحّلان المسودات مباشرة. | `prisma/schema.prisma`, `prismaErpRepository.ts:923-952, 1959-1969`, `SettlementsScreen.tsx:623` | **P0 حرج** |
| **ACC-02** | غياب **قائمة التدفقات النقدية (Statement of Cash Flows)** المقسمة إلى أنشطة تشغيلية واستثمارية وتمويلية ومطابقة رصيد النقدية أول/آخر المدة. | `src/core/accountingEngine.ts`, `FinancialStatementsCenter.tsx:532` | **P1 عالٍ** |
| **ACC-03** | وجود ربط ثابت (Hardcoded) لأرقام حسابات وأسماء صناديق (`cb-1` → `110101`, `cb-2` → `110102`, `1102`, `4101`, `2101`) في حساب الصناديق وفي معاينة القيود بالواجهة. | `accountingEngine.ts:515-520`, `JournalEntriesWorkspace.tsx:550-778` | **P0 حرج** |
| **ACC-04** | حساب كشف الصندوق في الواجهة يستبعد التحويلات بين الصناديق والقيود والتسويات النقدية غير المرتبطة بسند ويتجاهل فلترة `!x.isDeleted` أحياناً. | `src/components/VouchersAndCashbox.tsx:623-671` | **P1 عالٍ** |
| **ACC-05** | غياب كيان/سجل مستقل لسلف المزارعين النقدية والعينية يربط السلفة بالتسوية مع ضمان عدم خصم نفس السلفة مرتين من صافي التسوية (`Net = Sales - Commission - Expenses - Discounts - Approved Advances`). | `prisma/schema.prisma`, `prismaErpRepository.ts` | **P1 عالٍ** |

---

## 5. مراجعة المخزون المملوك ومخزون الأمانات (Inventory & Consignment Audit)

| المعرّف | الخلل المكتشف | الموقع الدقيق | الخطورة |
|---|---|---|---|
| **INV-01** | غياب تقييم **FIFO** الفعلي (طبقات التكلفة `OwnedInventoryCostLayer`)؛ النظام يطبق المتوسط المرجح (`MWAC`) فقط. | `prisma/schema.prisma:914-963`, `prismaErpRepository.ts` | **P1 عالٍ** |
| **INV-02** | غياب عمليات إرجاع المبيعات وإرجاع المشتريات والجرد/التسوية المخزنية (`SALE_RETURN`, `PURCHASE_RETURN`, `STOCKTAKE_ADJUSTMENT`) مع الترحيل الآلي لقيود المخزون و`COGS` عبر الواجهة والخادم. | `prismaErpRepository.ts`, `src/server/app.ts` | **P1 عالٍ** |
| **INV-03** | أمانات المزارعين (`ConsignmentStockLot`) تفتقر إلى عمود وحركات **التالف/الفاقد (`damagedQty` / `CONSIGNMENT_DAMAGE`)** وتقييم الصافي بعد التالف والمرتجع. | `prisma/schema.prisma:967-1038`, `prisma/migrations/0002_*:109-115` | **P1 عالٍ** |
| **INV-04** | عمليات الخصم من الرصيد في المخزون المملوك ولوتات الأمانات تقرأ الرصيد بـ `findUnique` دون قفل صف `SELECT ... FOR UPDATE` داخل المعاملة، ما قد يسمح ببيع متزامن يتجاوز الكمية المتبقية في حالات التزامن. | `prismaErpRepository.ts` | **P0 حرج** |
| **INV-05** | غياب شاشة مخصصة متكاملة في الواجهة لإدارة حركات المخزون المملوك (MWAC/FIFO/تحويل/جرد/مرتجع) ولوتات أمانات المزارعين (استلام/بيع/مرتجع/تالف). | `src/components/SidebarNav.tsx`, `src/App.tsx` | **P2 متوسط** |

---

## 6. مراجعة PWA، المزامنة المحلية IndexedDB، والنسخ الاحتياطي (PWA & Backup Audit)

| المعرّف | الخلل المكتشف | الموقع الدقيق | الخطورة |
|---|---|---|---|
| **BAK-01** | `/api/backup/create` يشفر بيانات مرسلة من العميل بدلاً من استخراج لقطة PostgreSQL الموثوقة من الخادم؛ و`/api/backup/restore` يكتفي بفك التشفير وإعادة JSON للواجهة دون استبدال واسترداد جداول PostgreSQL معاملاتياً. | `src/server/app.ts:1789-1968`, `src/App.tsx:3451-3476` | **P0 حرج** |
| **PWA-01** | طابور المزامنة `SyncQueueItem` في `offlineDb.ts` يفتقد `retryCount`, `nextRetryAt`, `expectedVersion`, واكتشاف تعارض النسخ (`409 Conflict`) وواجهة حل التعارض، ولا يوجد جدول `sync_audit_logs` في PostgreSQL لتسجيل عمليات المزامنة. | `src/services/offlineDb.ts`, `prisma/schema.prisma`, `SyncManagementScreen.tsx` | **P2 متوسط** |
| **WIN-01** | غياب سكريبتات التشغيل والإعداد المحلية لنظام Windows بدون Docker (`setup-postgres.ps1`, `start-erp.bat`) ودليل التشغيل الميداني. | جذر المشروع | **P2 متوسط** |

---

## 7. خطة المعالجة المرتبة حسب الأولوية

- **المرحلة 1 (P0 — القاعدة والأمان):** تحديث `prisma/schema.prisma` وإنشاء الترحيل التراكمي غير التدميري `0004_enterprise_hardening_fifo_workflow`، تشديد `prisma.ts` (منع السقوط الصامت عن PostgreSQL خارجي)، تشديد `authMiddleware.ts` و`cryptoService.ts` (فشل مبكر في الإنتاج + عزل `centerId`)، وتطبيق `Zod` على جميع مسارات الكتابة.
- **المرحلة 2 (P0/P1 — المحاسبة والنسخ الاحتياطي):** فرض دورة `Draft → Review → Approved → Posted` في القيود والفواتير والتسويات مع منع تعديل السندات المرحلة، إزالة الأكواد الثابتة في المحرك والواجهة، بناء قائمة التدفقات النقدية، وتنفيذ تصدير واسترداد PostgreSQL المعاملاتي الفعلي مع لقطة أمان مسبقة.
- **المرحلة 3 (P1 — المخزون والأمانات والتزامن):** إضافة `SELECT ... FOR UPDATE`، وطبقات `FIFO` + `MWAC`، وحركات المرتجع والجرد وقيود `COGS`، وتالف الأمانات (`damagedQty`)، وسلف المزارعين الموثقة دون خصم مزدوج، وشاشة إدارة المخزون والأمانات.
- **المرحلة 4 (P2 — PWA والمزامنة وWindows):** قصر `/api/*` على `NetworkOnly`، ترقية `offlineDb.ts` و`SyncManagementScreen.tsx` لتكون PostgreSQL-first مع كشف وحل التعارضات وسجل `SyncAuditLog`، إضافة أزرار المراجعة والاعتماد وكلمات مرور المستخدمين في الواجهة، وتجهيز حزمة تشغيل Windows بدون Docker.
- **المرحلة 5 (التحقق والتوثيق):** تنفيذ الاختبارات الشاملة (الأمان، المحاسبة، المخزون FIFO/MWAC، التزامن، الاسترداد على قاعدة معزولة، وسيناريو القبول الكامل ذي الـ 16 خطوة)، ثم إصدار كافة التقارير الهندسية الاثني عشر.
