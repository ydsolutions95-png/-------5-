# تقرير الانتقال المنظم إلى PostgreSQL (POSTGRES_MIGRATION_REPORT)

**التاريخ:** 2026-12-04  
**الحالة:** مكتمل على مسار PostgreSQL + Prisma مع إبقاء وحدات Firestore محفوظةً كمرجع غير نشط في مسار القراءة/الكتابة الأساسي وفق سياسة الانتقال الآمن.

---

## 1. ملخص الانتقال وأثره المعماري

1. **تحديد مصدر الحقيقة الوحيد (`postgresql_primary`):**
   - تعتمد جميع عمليات القراءة والكتابة والترحيل والتسوية والمخزون والنسخ الاحتياطي في الخادم والواجهة على PostgreSQL عبر `PrismaErpRepository` (`src/repositories/prismaErpRepository.ts`).
   - في `src/db/prisma.ts`، تم إيقاف السقوط الصامت (`Silent Fallback`) إلى `PGlite` عند تعريف `DATABASE_URL` خارجي غير متصل؛ أي فشل اتصال بـ PostgreSQL الإنتاجي يوقف الإقلاع بوضوح بدلاً من الكتابة في قاعدة محلية غير متوقعة.
   - في بيئة التطوير داخل حاوية AI Studio فقط (`NODE_ENV !== 'production'` وعند استهداف منفذ الحاوية غير المتاح `:5433` في `server.ts`), يُفعّل `ALLOW_PGLITE_DEV='true'` صراحةً للعمل على `PGlite` دائم (`.data/pglite`) مع تطبيق جميع التهجيرات `0001`–`0005` تلقائياً.

2. **الاحتفاظ بوحدات Firestore دون حذف:**
   - لم تُحذف ملفات أو مجموعات Firestore (`src/firebase.ts`, `firestore.rules`, `firebase-blueprint.json`)، مع عزلها تماماً عن مسار الاعتماد المحاسبي الأساسي.
   - أُبقي على جدول `migration_sync_records` ونقطة `POST /api/migration/parity` (`src/repositories/migrationRouter.ts`) لحساب تقرير المطابقة عند تشغيل وضع `dual_shadow` دون تعطيل وظائف التطبيق، وتوجيه شاشة المزامنة (`SyncManagementScreen.tsx`) لتمثيل حالة PostgreSQL والمزامنة المحلية `IndexedDB` بوضوح.

---

## 2. التحويل العشري الدقيق (Decimal Hardening)

- تم تحويل جميع الأعمدة النقدية والكمية في PostgreSQL (تهجير `0003_decimal_monetary_and_sessions`) إلى `NUMERIC(18, 4)` وأسعار الصرف إلى `NUMERIC(18, 6)`.
- على مستوى التطبيق، يعمل `src/core/decimalMath.ts` بمكتبة `decimal.js` بدقة 20 رقماً معنوياً وتقريب `ROUND_HALF_UP`، ما يلغي نهائياً انحراف `0.1 + 0.2 = 0.30000000000000004` عبر القيم والفواتير والتسويات والقيود.

---

## 3. سلامة الترحيل على PostgreSQL (محفزات قاعدة البيانات)

تفرض قاعدة البيانات نفسها — وليس الخادم فقط — القواعد المحاسبية الآتية عبر تهجيرات `0002`, `0004`, `0005`:
- **توازن القيد المزدوج:** `fn_enforce_balanced_journal_entry` ترفض ضبط `isPosted = true` لأي قيد لا يساوي فيه مجموع المدين مجموع الدائن، أو يقل عدد سطوره عن سطرين، أو تتجاوز فوارق العملة التسامح الدقيق.
- **منع تعديل أو حذف القيود والسندات المرحلة:** `trg_je_immutable_posted`, `trg_je_line_immutable_posted`, و`trg_voucher_immutable_posted` تمنع أي `UPDATE` أو `DELETE` للكيانات المرحلة ما لم يتم وضع متغير المعاملة المحلي `app.bypass_immutability = 'on'` حصراً داخل عملية الاسترداد المعاملاتية الموثقة للنسخ الاحتياطي.
- **حماية المخزون:** قيود `CHECK` على الجداول تمنع نزول `qtyOnHand`, `remainingQty`, أو أي كمية حركة/تلف إلى قيم غير صالحة عند عدم السماح بالمخزون السالب.

---

## 4. شفافية بيئة التحقق (Sandbox Linux مقابل Windows الإنتاجي)

| البيئة | محرك PostgreSQL المستخدم | الملاحظات |
|---|---|---|
| **اختبارات Vitest الآلية** | `@electric-sql/pglite` (معزول لكل ملف اختبار في الذاكرة) | يطبّق كامل التهجيرات SQL `0001`–`0005`، المحفزات، القيود، والأقفال `SELECT ... FOR UPDATE`. |
| **معاينة الخادم في الحاوية** | `@electric-sql/pglite` دائم (`.data/pglite`) | لعدم توفر خادم `postgres` أو أدوات `psql`/`pg_dump` مثبتة داخل حاوية Linux. |
| **الإطلاق الفعلي على Windows (بدون Docker)** | PostgreSQL 15/16+ (`pg.Pool` + `@prisma/adapter-pg`) | عبر `scripts/windows/setup-postgres.ps1` الذي ينفذ `npx prisma migrate deploy` ويولّد `.env` إنتاجياً. |
