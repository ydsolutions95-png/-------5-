# تقرير النسخ الاحتياطي المشفر والاسترداد المعاملاتي (BACKUP_RESTORE_REPORT)

**تاريخ التنفيذ:** 2026-12-04  
**التغطية البرمجية:** `src/core/cryptoService.ts`، `src/server/app.ts` (`/api/backup/create`, `/api/backup/verify`, `/api/backup/restore`)، `src/repositories/prismaErpRepository.ts` (`exportCompanyBackupSnapshot`, `restoreCompanyBackupTransactionally`)، والتهجير `0005_restore_immutability_bypass`.

---

## 1. آلية التشفير والتحقق من السلامة

- **الخوارزمية:** `AES-256-GCM` باستخدام اشتقاق مفتاح `scrypt` مع `iv` (12 بايت عشوائي) ووسم توثيق `authTag` (16 بايت)، مما يكشف أي تلاعب في النص المشفر أو المفتاح فوراً.
- **البصمة التحققية:** بصمة `SHA-256` للحزمة الكاملة قبل التشفير (`checksum`) تُفحص عند استدعاء `/api/backup/verify` وقبل الشروع في أي استرداد.
- **المصدر الموثوق للنسخة (`Server-Side Extraction`):**
  - نقطة `POST /api/backup/create` تستخرج بيانات الشركة الكاملة مباشرة من جداول PostgreSQL في الخادم (لا تعتمد على JSON مرسل من العميل)، وتحفظ نسخة مشفرة في `BACKUP_DIR` وعلى جدول `backup_snapshots`.

---

## 2. الاسترداد المعاملاتي الآمن وحماية ما بعد الاسترداد

1. **لقطة الحماية المسبقة (`Pre-Restore Safety Snapshot`):** قبل حذف أو استبدال بيانات الشركة في PostgreSQL، ينشئ الخادم تلقائياً نسخة احتياطية وقائية لحالة الشركة الراهنة قابلة للاسترجاع.
2. **ضبط الحصانة داخل المعاملة (`0005_restore_immutability_bypass`):**
   - تستخدم `restoreCompanyBackupTransactionally` تعليمة `SELECT set_config('app.bypass_immutability', 'on', true)` داخل معاملة `prisma.$transaction` لتجاوز محفزات منع التعديل/الحذف (`fn_protect_posted_journal_entry`, `fn_protect_posted_journal_lines`, `fn_protect_posted_voucher`) بصورة مقيدة بالمعاملة الحالية فقط، دون الحاجة لصلاحيات `SUPERUSER` أو تعطيل المحفزات عالمياً عبر `ALTER TABLE` (ما يحمي من خطأ `SQLSTATE 55006`).
   - بعد كتابة كافة الجداول واستعادة القيود والفواتير والسندات والتسويات والمخزون، يُعاد ضبط `set_config('app.bypass_immutability', '', true)` فوراً داخل نفس المعاملة.
3. **التحقق التلقائي بعد الاسترداد (`Post-Restore Verification`):**
   - يتحقق المستودع داخل المعاملة من توازن ميزان المراجعة الكلي لجميع القيود المستردة (`SUM(debit) == SUM(credit)`). إذا اختل التوازن أو فشل أي سجل، تتراجع المعاملة بالكامل (`ROLLBACK`) وتبقى قاعدة البيانات دون أي تغيير جزئي.

---

## 3. نتائج الاختبار الفعلي

- في `enterprise.audit.test.ts` (#4) و`phase3.integration.test.ts` (#3):
  - تم إنشاء نسخة احتياطية مشفرة من الخادم تتضمن قيوداً مرحلة وفواتير وسندات ومخزوناً.
  - تم حذف بيانات تشغيلية من قاعدة البيانات للتحقق من الفقدان المتعمد.
  - تم تنفيذ `POST /api/backup/restore` مع التوقيع الصحيح، فنجح الاسترداد المعاملاتي، وأُعيدت كافة الجداول والقيود المرحلة مطابقةً، مع بقاء ميزان المراجعة متوازناً (`difference = 0`) وتوليد لقطة الأمان السابقة للاسترداد.
  - محاولة التلاعب ببصمة أو محتوى الملف المشفر رُفضت برمز خطأ مصادق عليه.
