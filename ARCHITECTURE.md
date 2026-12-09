# البنية المعمارية الشاملة لنظام FarmerTrust ERP (ARCHITECTURE)

**النظام:** FarmerTrust ERP — نظام وكالة أمانات المزارعين والتسويق الزراعي والمحاسبة المزدوجة  
**تاريخ التحديث:** 2026-12-04  
**نمط التخزين المعتمد:** `postgresql_primary` (PostgreSQL هو مصدر الحقيقة الوحيد؛ وIndexedDB محصور لمسودات عدم الاتصال وطابور المزامنة)

---

## 1. النظرة المعمارية العامة

يعمل نظام **FarmerTrust ERP** بتطبيق أحادي الخدمة متكامل (Full-Stack TypeScript Monolith) يجمع بين واجهة React 19 RTL وخادم Express API وقاعدة بيانات PostgreSQL عبر Prisma ORM:

```
┌────────────────────────────────────────────────────────────────────────────┐
│                   المتصفح / تطبيق سطح المكتب / Android PWA                 │
│  React 19 (RTL Arabic Default, 5 Themes Light/Dark, Keyboard Shortcuts)    │
│  ├── API Client: src/services/erpApiClient.ts (HttpOnly Cookie + CSRF)     │
│  ├── Offline Queue: src/services/offlineDb.ts (IndexedDB: drafts + sync)   │
│  └── Service Worker: Workbox (/api/* = NetworkOnly؛ الأصول الثابتة فقط)   │
└──────────────────────────────────┬─────────────────────────────────────────┘
                                   │ HTTPS / JSON (REST API, Zod Validation)
┌──────────────────────────────────▼─────────────────────────────────────────┐
│                     طبقة الخادم (server.ts + src/server/app.ts)            │
│  ├── Auth & Session Middleware (src/server/authMiddleware.ts)              │
│  │   • scrypt password hashing + HMAC-SHA256 / ServerSession revocation    │
│  │   • RBAC (46 صلاحية، 6 أدوار قياسية) + Maker-Checker SoD                │
│  │   • Multi-Tenant Isolation: companyId + branchId + centerId             │
│  ├── Pure Accounting Core (src/core/accountingEngine.ts + decimalMath.ts)  │
│  │   • Decimal.js precision (4 منازل مالية، 6 منازل أسعار صرف)          │
│  │   • Trial Balance, Income Statement, Balance Sheet, Cash Flow           │
│  └── Repository Layer (src/repositories/prismaErpRepository.ts)            │
│      • Atomic $transaction + SELECT ... FOR UPDATE                         │
│      • FIFO + MWAC Owned Inventory & Consignment Trust Isolation           │
└──────────────────────────────────┬─────────────────────────────────────────┘
                                   │ Prisma Client v6.16.3
┌──────────────────────────────────▼─────────────────────────────────────────┐
│                    قاعدة بيانات PostgreSQL (46 نموذجاً)                    │
│  • الإنتاج / Windows المحلي: PostgreSQL 15/16+ (adapter-pg / pg.Pool)     │
│  • بيئة التطوير المعزولة والاختبارات: @electric-sql/pglite (WASM PG)      │
│  • محفزات SQL للحماية: توازن القيد، منع تعديل/حذف المرحّل، منع السالب     │
└────────────────────────────────────────────────────────────────────────────┘
```

---

## 2. فصل الطبقات والمسؤوليات

| الطبقة | الملفات الرئيسية | المسؤولية |
|---|---|---|
| **الواجهة والتجربة** | `src/App.tsx`, `src/components/*`, `src/themes/*` | شاشات المبيعات الشبكية، السندات، التسويات، شجرة الحسابات، المخزون والأمانات، القوائم المالية، المزامنة، الإعدادات، مع دعم 5 ثيمات عصرية بالوضعين الليلي والنهاري. |
| **الحالة والاتصال دون إنترنت** | `src/services/erpApiClient.ts`, `src/services/offlineDb.ts` | التواصل المباشر مع نقاط `/api/*`؛ وعند انقطاع الشبكة يتم حفظ المسودات فقط في IndexedDB ضمن `syncQueue` مع إعادة إرسالها عند عودة الاتصال مع فحص `expectedVersion`. |
| **الخادم والـ API** | `server.ts`, `src/server/app.ts`, `src/server/authMiddleware.ts` | تقديم تطبيق Vite/SPA وأكثر من 75 نقطة API محمية بالجلسات والصلاحيات والتحقق عبر `Zod` (`src/core/validationSchemas.ts`). |
| **النواة الحسابية والمخزنية** | `src/core/accountingEngine.ts`, `src/core/decimalMath.ts`, `src/core/rbac.ts`, `src/core/cryptoService.ts` | معادلات فواتير الأمانات، خصم الرسوم على العميل الخاضع للرسوم، التجميع بالصنف والسعر، أرصدة الأطراف والصناديق، تشفير AES-256-GCM، وقواعد فصل المهام (SoD). |
| **مستودع البيانات (Repository)** | `src/repositories/prismaErpRepository.ts`, `src/repositories/prismaSeedAndMappers.ts`, `src/repositories/migrationRouter.ts` | تنفيذ جميع العمليات المحاسبية والمخزنية والنسخ الاحتياطي داخل معاملات ACID موحدة. |
| **اتصال قاعدة البيانات** | `src/db/prisma.ts`, `src/db/transactions.ts`, `src/db/pgliteAdapter.ts` | إدارة `pg.Pool` لـ PostgreSQL المستقل، مع منع السقوط الصامت في الإنتاج وبيئات التشغيل المحددة، ودعم `PGlite` المعزول للاختبارات الآلية أو بيئة الحاوية (`ALLOW_PGLITE_DEV=true`). |

---

## 3. تدفق دورة المستندات والحوكمة (4-Stage Lifecycle & SoD)

تخضع المستندات المالية الحساسة (**فواتير البيع، قيود اليومية، تسويات المزارعين**) لدورة اعتماد رباعية إلزامية عبر الواجهة والخادم:
1. **`draft` (مسودة):** الإنشاء والتعديل الميداني من مدخل البيانات أو المحاسب.
2. **`review` (قيد المراجعة):** توثيق `reviewedBy` و`reviewedAt`.
3. **`approved` (معتمد):** توثيق `approvedBy` و`approvedAt` مع فرض فصل المهام (`Maker != Checker`).
4. **`posted` (مرحّل):** توليد القيد المزدوج وتحديث الأرصدة وإقفال المستند ضد أي تعديل أو حذف، مع عدم التراجع إلا عبر **قيد/مستند عكسي (`reversed`)** يوثق السبب والمستخدم.

---

## 4. قرارات معمارية أساسية

- **عزل المخزون المملوك عن أمانات المزارعين:** فصل تام على مستوى الجداول والمحرك والواجهة بين مخزون الوكالة (`OWNED` بتقييم `MWAC` وطبقات `FIFO` في `owned_inventory_*`) وبضائع أمانات المزارعين (`CONSIGNMENT` في `consignment_stock_lots` و`consignment_stock_movements`).
- **دعم مورد عميل (`isCustomer`):** المزارع المعلّم بـ `مورد عميل` يُزامن آلياً مع سجل `CreditCustomer` (عبر `linkedSupplierId`) ليظهر ضمن قائمة العملاء في شبكة المبيعات الآجلة، مع احتساب الرسوم تلقائياً حسب سياسة النظام والصنف والعميل.
- **مناهضة البيانات المكررة في المزامنة:** كل حركة مخزون أو عملية مزامنة تحمل `idempotencyKey` أو `operationId` و`expectedVersion` لمنع التكرار واكتشاف التعارض (`409 Conflict`).
- **نشر Windows بدون Docker:** توفّر حزمة `scripts/windows/setup-postgres.ps1` و`scripts/windows/start-erp.bat` إعداداً وتشغيلاً مباشراً فوق PostgreSQL 15/16+ وNode.js 20+ على خوادم Windows المحلية.
