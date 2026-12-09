# تقرير اختبارات تطبيق الويب التقدمي (PWA) والمزامنة دون اتصال (PWA_TEST_REPORT)

**تاريخ التنفيذ:** 2026-12-04  
**التقنيات المفحوصة:** `vite-plugin-pwa 2.0.0` (Workbox)، `idb` (`src/services/offlineDb.ts`)، نقاط الخادم `/api/sync/replay` و`/api/sync/audit`، وشاشة المزامنة (`src/components/SyncManagementScreen.tsx`).

---

## 1. إعدادات PWA وأمان التخزين المؤقت (Workbox Cache Hygiene)

- **البيان التطبيقي (`manifest.webmanifest`):** تم التحقق من استجابة الخادم الحية `GET /manifest.webmanifest` برمز `200 OK` مع ضبط الاتجاه `dir: "rtl"`، اللغة `lang: "ar"`، وضع العرض `standalone`، وأيقونات `pwa-192x192.png`, `pwa-512x512.png`, و`pwa-maskable-512x512.png`، ما يتيح التثبيت الرسمي على Android وWindows.
- **حظر تخزين استجابات الـ API (`NetworkOnly`):**
  - تم التحقق آلياً في `enterprise.audit.test.ts` (#1) ومن ملف `vite.config.ts:71-74` من وجود قاعدة `urlPattern: /\/api\/.*/i` مع `handler: 'NetworkOnly'`.
  - يضمن ذلك بقاء استجابات الجلسات والبيانات المالية بعيداً عن Workbox Cache Storage، وتخزين الأصول الثابتة (`js, css, html, png, svg, woff2`) وخطوط Google فقط للعمل دون اتصال.

---

## 2. آلية العمل دون اتصال (`IndexedDB`) والمزامنة القائمة على الخادم

| العنصر | السلوك المعتمد والتحقق |
|---|---|
| **حفظ المسودات فقط Offline** | يخزن `offlineDb.ts` مسودات العمل في IndexedDB (`draftInvoices`, `syncQueue`) مع منع ترحيل أي فاتورة أو قيد أو تسوية في حالة عدم الاتصال. |
| **معالجة التكرار (Idempotency)** | في `enterprise.audit.test.ts` (#5)، إعادة إرسال نفس العملية بنفس `operationId` إلى `POST /api/sync/replay` تعيد نتيجة عدم التكرار (`deduplicated`) دون إنشاء قيد أو فاتورة مكررة. |
| **كشف تعارض النسخ (`409 Conflict`)** | عند إرسال تعديل على سجل تغيّر رقمه الإصداري (`expectedVersion < serverVersion`)، يرجع الخادم حالة تعارض صريحة (`conflict`) وتُحفظ في سجل تدقيق المزامنة `SyncAuditLog`. |
| **إعادة المعالجة القسرية (`forceRebase`)** | بعد مراجعة التعارض في شاشة إدارة المزامنة (`SyncManagementScreen.tsx`)، يُسمح بتنفيذ إعادة الإرسال مع `forceRebase: true` لتطبيق التحديث على أحدث نسخة خادم وتوثيق العملية في `GET /api/sync/audit`. |
| **الحزمة الإنتاجية لـ Workbox (`npm run build`)** | تم توليد `dist/sw.js` و`dist/workbox-*.js` و`dist/manifest.webmanifest` بنجاح عبر `vite build` (28 مدخلاً مخبأً مسبقاً للأصول الثابتة فقط). |
