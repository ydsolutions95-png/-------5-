# تقرير التدقيق الأمني والمعالجات المنجزة (SECURITY_AUDIT)

**التاريخ:** 2026-12-04  
**نطاق التدقيق:** المصادقة والجلسات، الأسرار المشفرة، عزل المستأجرين والفروع والمراكز، التحقق من المدخلات (`Zod`)، صلاحيات الأدوار (`RBAC`) وفصل المهام (`SoD`)، وأمان PWA Cache Storage.

---

## 1. ملخص حالة الثغرات ومعالجتها

| الرمز | الوصف | الخطورة | الحالة بعد الإصلاح |
|---|---|---|---|
| **SEC-01** | تخزين استجابات `/api/*` داخل Workbox `api-cache` في تطبيق PWA | **P0 حرج** | **تم الحل (`NetworkOnly`)** — حُصرت مسارات `/api/.*` في `vite.config.ts` على `NetworkOnly` فلا تُخزَّن أي بيانات مالية أو رموز مصادقة في Cache Storage. |
| **SEC-02** | غياب `fail-fast` عند نقص `AUTH_TOKEN_SECRET` أو `BACKUP_ENCRYPTION_KEY` في الإنتاج | **P0 حرج** | **تم الحل** — في `NODE_ENV=production` يرمي `src/server/authMiddleware.ts` و`src/core/cryptoService.ts` استثناءً فورياً إذا غاب أي من المفتاحين أو كان أقصر من الحد الأمني. |
| **SEC-03** | غياب التحقق البنيوي للحمولات على مسارات الكتابة | **P0 حرج** | **تم الحل** — إضافة مخططات `Zod` الصارمة (`src/core/validationSchemas.ts`) وتطبيقها على كافة نقاط `/api/erp/*`, `/api/inventory/*`, `/api/consignment/*`, `/api/backup/*`, `/api/sync/*`. |
| **SEC-04** | إغفال التحقق من عزل `centerId` عند تقييد المستخدم بمركز تسويق | **P1 عالٍ** | **تم الحل** — فرض تحقق `centerId` في `requireTenantScope` (`src/server/authMiddleware.ts`) ورفض طلبات المراكز الأخرى برمز `403 Forbidden`. |
| **SEC-05** | إضافة المستخدمين عبر الواجهة بدون كلمة مرور حقيقية في الخادم | **P1 عالٍ** | **تم الحل** — يقبل `POST /api/erp/users` حقلي `username` و`password`، ويشفر كلمة المرور بـ `scrypt` في `ServerAuthCredential`، ويربطها بنطاق الشركة والفرع. |
| **SEC-06** | إمكانية حذف أو استبدال سندات مرحلة عبر `saveVoucherBatch` | **P0 حرج** | **تم الحل** — حماية مزدوجة: فحص مسبق في `PrismaErpRepository` + محفز قاعدة البيانات `trg_voucher_immutable_posted` يمنع أي حذف أو تعديل لسند مرحّل (`isPosted = true`). |

---

## 2. ضوابط المصادقة، الجلسات، وفصل المهام

- **عدم وجود حسابات مدير ثابتة في الشفرة:** يبدأ النظام عبر `GET /api/auth/status`؛ وعند عدم وجود مستخدمين، يتطلب إنشاء أول مدير نظام (`POST /api/auth/bootstrap-admin`) قفلاً ذرياً لمرة واحدة (`ServerAuthCredential`).
- **جلسات قابلة للإلغاء (Stateful + HMAC):** تُخزن الجلسات في جدول `server_sessions` بتجزئة `SHA-256` مع ملف تعريف ارتباط `HttpOnly; SameSite=Lax`، وتُفحص حالة الإلغاء (`revokedAt`) ونشاط المستخدم (`erpUser.isActive`) في كل طلب عبر `requireAuth`. تم التحقق من رفض المستخدم المعطّل حتى مع توقيع رمز صالح.
- **فصل المهام (Maker-Checker SoD):** يفرض الخادم (`server/app.ts`) و`rbac.ts` و`PrismaErpRepository` عدم إمكانية قيام منشئ المستند (`createdBy`) باعتماد (`approve`) أو ترحيل (`post`) نفس الفاتورة أو القيد أو التسوية.
- **حماية `reset-demo`:** مقفلة في الإنتاج (`403`)، ومشروطة بتفعيل `ALLOW_DEMO_RESET="true"`، وعبارة تأكيد حرفية، وأن تكون الشركة المستهدفة `isDemo = true` حصراً.

---

## 3. التوصيات المستمرة للإنتاج

1. تشغيل الخادم خلف وكيل عكسي HTTPS (مثل IIS/Nginx/Caddy) وتوليد قيم فريدة قوية (32+ بايت عشوائي) لكل من `AUTH_TOKEN_SECRET` و`BACKUP_ENCRYPTION_KEY` (يُنجز ذلك آلياً عبر `scripts/windows/setup-postgres.ps1`).
2. مراجعة وتحديث حزم `npm` الدورية للمكتبات الانتقالية (`firebase`, `eslint`, `workbox-build`) ضمن صيانة الإصدارات اللاحقة.
