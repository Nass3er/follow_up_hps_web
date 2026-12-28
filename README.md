# نظام متابعة المرضى (HPS Patient Follow-up)

دليل مرجعي يوثّق بنية المشروع والتحديثات المنفذة والخطوات القادمة لتسهيل المتابعة والتطوير في أي وقت.

---

## 1. بنية المشروع

يتكوّن النظام من ثلاثة أجزاء متكاملة:
1. **الواجهة الأمامية (Frontend / PWA)**:
   - المسار: `d:\TestAppsAsp.net-Core-api\Folow_up_front\flow_up_front_g`
   - مبنية بـ HTML / CSS / Vanilla JS وتدعم العمل دون اتصال (Offline-First عبر IndexedDB وService Worker `sw.js`).
2. **تطبيق الموبايل (Flutter WebView Wrapper)**:
   - المسار: `d:\TestAppsAsp.net-Core-api\Folow_up_front\flow_up_front_g\follow_up_hps_app`
   - يغلف ملفات الويب الموجودة في `assets/www` (يجب مزامنة أي ملفات معدّلة إلى `assets/www` والتأكد من تسجيل الملفات الجديدة في `pubspec.yaml`).
3. **الواجهة الخلفية (Backend API - ASP.NET Core 6)**:
   - المسار: `d:\TestAppsAsp.net-Core-api\Follow_up_patients_app\Follow_up_patients_app`
   - يتصل بقاعدة بيانات **Oracle** الخاصة بنظام الأونكس، بالإضافة إلى قاعدة بيانات وسيطة **SQLite** (`Data/hps_companion.db`) للميزات الإضافية غير الموجودة في الأونكس.

---

## 2. سجل التحديثات المنفذة

### أ. شاشة التقارير (`reports.html` و `assets/js/reports.js`)
- **الشاشة الرئيسية (`index.html`)**: إضافة بطاقة **التقارير** للانتقال إلى `reports.html`، وتحديث `sw.js` (`hps-app-v11`).
- **الفلاتر (القسم العلوي)**:
  - `نوع التقرير` (إجباري): `1- علامات حيوية` أو `2- سوائل داخله وخارجه`.
  - `من تاريخ ووقت` و`إلى تاريخ ووقت` (`datetime-local`) لتغطية مناوبات الممرضين بالساعة.
  - `المريض / الترقيد` (اختياري): نافذة بحث الترقيدات (`#modal-adm`) للتصفية برقم تسلسل الترقيد (`docSrlAdmt`) مع زر مسح (`✕`).
  - `الممرض` (اختياري): قائمة الممرضين من `POST /api/staff/nurses` مع دعم البيانات المحلية.
  - **تنسيق الجوال**: الصف الأول (`نوع التقرير`)، الصف الثاني (`من تاريخ` + `إلى تاريخ`)، الصف الثالث (`المريض` + `الممرض`).
- **التفاصيل (القسم السفلي)**:
  - جدول **العلامات الحيوية**: `(الوقت | الحرارة | النبض | التنفس | SpO2 | الضغط | رقم المريض)`.
  - جدول **السوائل**: `(الوقت | Intake [IVF, Oral, NGT, Blood, Other, Sum In] | Output [Urine, Gastric, Drain 1, Drain 2, Other, Sum Out] | رقم المريض)` مع عرض الملاحظات في صف مدمج أسفل كل سجل.
  - **تصدير PDF**: زر `📄 تصدير PDF` يظهر بعد عرض البيانات ويطبع/يصدّر التقرير عبر `window.print()` مع ترويسة رسمية (اسم الجهة، نوع التقرير، الفترة، المريض، والممرض).
- **مسارات الباك اند المضافة**:
  - `GET /api/VitalSigns/report?fromDate=...&toDate=...&empNo=...&docSrlAdmt=...` (`VitalSignsController.cs` / `VitalSignsRepository.cs`)
  - `GET /api/IntakeOutput/report?fromDate=...&toDate=...&empNo=...&docSrlAdmt=...` (`IntakeOutputController.cs` / `IntakeOutputRepository.cs`)

### ب. توسيع أوقات جدول المتابعة اليومية
- تحديث حلقة توليد الأوقات في `assets/js/vitals.js` و`assets/js/intake_output.js` لتبدأ من `00:00:00` بدلاً من `01:00:00` وتستمر حتى `23:30:00` حسب قيمة تقسيم الوقت.

### ج. تحديث تصميم الشاشة الرئيسية (`index.html` و `assets/css/dashboard.css`)
- اعتماد تصميم **الشبكة الطبية النظيفة**:
  - الحفاظ على الهيدر الأصلي (`.top-nav`) مع استدارة الزوايا السفلية (`22px`) وعرض اسم المستشفى ديناميكياً من `GET /api/company/name`.
  - بطاقة بارزة بالأعلى لـ **متابعة مريض**.
  - شبكة من عمودين في الجوال (و3 أعمدة في الشاشات الكبيرة) لبقية الخدمات بأيقونات دائرية بألوان باستيل هادئة ووصف مختصر لكل خدمة.

### د. نظام الإنذار المبكر (NEWS2) والقاعدة الوسيطة (SQLite) — المرحلة 1
- **الباك اند**:
  - إضافة الحزمة `Microsoft.Data.Sqlite` (`6.0.7`).
  - إنشاء `Infrastructure/Data/CompanionSqliteDb.cs` (مسجّل كـ `Singleton` في `Program.cs`) لإنشاء قاعدة `Data/hps_companion.db` تلقائياً بالجدولين:
    - `VITAL_SIGN_EXTRA`: لحفظ `VitalDocSrl`, `DocSrlAdmt`, `PatientNo`, `OnOxygen`, `Consciousness`, `News2Score`, `RiskLevel`, `ReasonSummary`.
    - `CLINICAL_ALERTS`: لتسجيل التنبيهات التلقائية عند أي قراءة بدرجة خطورة غير منخفضة (`LOW_MEDIUM`, `MEDIUM`, `HIGH`).
  - إنشاء `Application/Services/News2Calculator.cs` لحساب نقاط NEWS2 للـ 7 مؤشرات.
  - تحديث `AddVitalSignDto.cs` و`UpdateVitalSignDto.cs` و`VitalSignsRepository.cs` لحفظ واسترجاع وحذف البيانات الإضافية ودمجها في `GetHistoryAsync` و`GetReportAsync`.
- **الفرونت اند (`vitals.html` و `assets/js/vitals.js`)**:
  - إضافة حقلي **أكسجين إضافي؟** (`#v-oxygen`) و**مستوى الوعي ACVPU** (`#v-consciousness`) في نافذة الإدخال/التعديل.
  - إضافة شريط حي (`#news2-live-banner`) يحسب ويعرض درجة NEWS2 ومستوى الخطورة بالألوان أثناء كتابة القراءات.
  - إظهار شارة `NEWS2` ملونة في جدول العلامات الحيوية.

### هـ. نظام الإشعارات الفورية للتنبيهات السريرية (SignalR + FCM) — المرحلة 2
- **الباك اند (`Follow_up_patients_app`)**:
  - إضافة الحزمة `FirebaseAdmin` (`3.1.0`) وإضافة خدمة `Application/Services/FcmNotificationService.cs` لإرسال إشعارات Firebase Push (تتفعل تلقائياً عند وجود ملف `Data/firebase-adminsdk.json`).
  - إضافة `API/Hubs/AlertsHub.cs` (SignalR Hub على المسار `/hubs/alerts`) للبث الفوري للتنبيهات الحرجة داخل التطبيق/الويب فيو.
  - توسيع `CompanionSqliteDb.cs` بجدول `USER_DEVICES` لحفظ `FcmToken` وربطه بـ `UserId` و`DoctorNo` و`BranchNo`، مع إضافة تفاصيل المريض والغرفة والسرير والطبيب في `CLINICAL_ALERTS`.
  - إنشاء `API/Controller/AlertsController.cs` بالمسارات:
    - `GET /api/Alerts?unreadOnly=true|false`
    - `GET /api/Alerts/unread-count`
    - `POST /api/Alerts/ack/{id}`
    - `POST /api/Alerts/register-device`
  - تحديث `VitalSignsRepository.cs` ليرسل التنبيه فوراً عبر **SignalR** + **FCM** عند حفظ أو تعديل علامات حيوية بدرجة خطورة غير منخفضة.
- **الواجهة الأمامية والـ WebView (`flow_up_front_g`)**:
  - إنشاء صفحة `alerts.html` و`assets/js/alerts.js` لعرض التنبيهات السريرية النشطة وسجلها مع زر `✅ تم الاطلاع / جاري المتابعة`.
  - إنشاء `assets/js/notifications_client.js` للاتصال بـ SignalR `/hubs/alerts` + تشغيل نغمة تنبيه + عرض شريط تنبيه منبثق + توفير الجسر `window.registerFcmTokenFromFlutter(token)`.
  - إضافة أيقونة الجرس (`🔔`) وعداد التنبيهات في `index.html` وتحديث `sw.js` (`hps-app-v12`).
- **تطبيق Flutter (`follow_up_hps_app`)**:
  - إضافة قناة `HpsNativeBridge` في `lib/main.dart` لتمرير `fcm_token` من Flutter إلى الـ WebView.

### و. ملخص تسليم المناوبة بالذكاء الاصطناعي (AI Shift Handover - SBAR)
- **الباك اند (`Follow_up_patients_app`)**:
  - إضافة إعدادات `AiSettings` (`GeminiApiKey` و`Model`: `gemini-3.5-flash-lite`) في `appsettings.json`.
  - إضافة جدول `SHIFT_HANDOVERS` في `CompanionSqliteDb.cs` لحفظ ملخصات التسليم المعتمدة.
  - إنشاء `Application/Services/AiHandoverService.cs` لتجميع بيانات المريض (العلامات الحيوية + NEWS2، السوائل وصافي التوازن، أوامر الأطباء، نتائج المختبر) من Oracle وSQLite خلال آخر 8/12/24 ساعة وتلخيصها عبر Gemini API بصيغة **SBAR**.
  - إنشاء `API/Controller/HandoverController.cs` بالمسارات (`POST /api/Handover/generate`, `POST /api/Handover/save`, `GET /api/Handover/history/{docSrlAdmt}`).
- **الواجهة الأمامية (`flow_up_front_g`)**:
  - إنشاء `handover.html` و`assets/js/handover.js` لتوليد الملخص ومراجعته وتعديله واعتماده أو طباعته PDF، مع عرض سجل التسليمات السابقة للمريض.
  - إضافة زر `ملاحظات تسليم المناوبة` في `patient-dashboard.html` وبطاقة في `index.html`.

### ز. صلاحيات التنبيهات السريرية (مدير النظام فقط)
- **الباك اند (`CompanionSqliteDb.cs` و`AlertsController.cs`)**:
  - إضافة جدول `USER_ALERT_PERMISSIONS` في SQLite وحقل `AckByName` في `CLINICAL_ALERTS`.
  - إضافة مسارات `GET /api/Alerts/my-permissions`، و`GET /api/Alerts/permissions/users` (جلب المستخدمين من `USER_R`)، و`POST /api/Alerts/permissions/set` (متاحة لمدير النظام `U_ID = 1` أو `IsAdmin` فقط).
  - حماية `POST /api/Alerts/ack/{id}` برفض غير المخوّلين بـ `403 Forbidden` وتوثيق اسم المستخدم عند الاطلاع.
- **الواجهة الأمامية**:
  - إنشاء شاشة `alert-permissions.html` و`assets/js/alert_permissions.js` لمدير النظام لتفعيل/إلغاء صلاحية (تم الاطلاع) لكل مستخدم، مع ربطها في `alerts.html` و`settings.html` لمدير النظام فقط.
  - إخفاء زر `تم الاطلاع` تماماً في `alerts.html` عن أي مستخدم لا يملك الصلاحية، وتحديث `sw.js` (`hps-app-v14`).

---

## 3. تفعيل إشعارات Firebase للهاتف المقفل (اختياري عند النشر)

النظام يعمل الآن فوراً بالبث الحي (**SignalR**) داخل الـ WebView، ولتفعيل إشعارات **FCM** عندما يكون التطبيق مغلقاً أو الهاتف مقفلاً:
1. من [Firebase Console](https://console.firebase.google.com/) أنشئ مشروعاً وأضف تطبيق Android بالمعرف `com.hps.followup.follow_up_hps_app`، ثم ضع ملف `google-services.json` في `follow_up_hps_app/android/app/`.
2. من إعدادات المشروع في Firebase (Service Accounts) حمّل ملف المفتاح وضعه باسم `firebase-adminsdk.json` داخل مجلد `Data/` بجانب ملف تشغيل السيرفر الخلفي.
3. أضف حزمة `firebase_messaging` في `follow_up_hps_app/pubspec.yaml` لحفظ التوكن في `SharedPreferences` باسم `fcm_token` (سيقوم `HpsNativeBridge` بإرساله تلقائياً للسيرفر).

---

## 4. تعليمات البناء والتصدير

1. **بناء الباك اند**:
   ```powershell
   dotnet build "D:\TestAppsAsp.net-Core-api\Follow_up_patients_app\Follow_up_patients_app\Follow_up_patients_app.csproj"
   ```
2. **مزامنة ملفات الويب مع تطبيق Flutter**:
   - نسخ الملفات المعدلة إلى `follow_up_hps_app\assets\www\`.
   - التأكد من إدراج أي ملف HTML/JS/CSS جديد في `follow_up_hps_app\pubspec.yaml`.
3. **تصدير ملف APK**:
   ```powershell
   powershell -ExecutionPolicy Bypass -File "d:\TestAppsAsp.net-Core-api\Folow_up_front\flow_up_front_g\follow_up_hps_app\build_apk.ps1"
   ```
   - مسار المخرج: `follow_up_hps_app\build\app\outputs\flutter-apk\app-release.apk`.
