# مراجعة أمن Supabase — 2026-12-04

## النطاق
قراءة فقط لمشروع الاختبار `aapduimdllxsqgohmnad`، ومقارنة نتائج Security Advisor مع مشروع الإنتاج `lslcprusixcatigmaoza`. لم تُنفذ تغييرات Auth أو SQL أو RLS أو grants أو Edge Functions.

## نتيجة Security Advisor
ظهرت الملاحظات نفسها في الاختبار والإنتاج:
- 3 دوال `SECURITY DEFINER` متاحة لـ anon: `get_public_office_by_slug`, `get_public_offices`, `is_public_office`.
- 8 دوال `SECURITY DEFINER` متاحة للمستخدم المسجل، منها helpers للأدوار و`admin_visitor_stats`.
- Leaked Password Protection معطل.
- جدولان RLS مفعّل عليهما دون policies: `office_listing_private_contacts` و`sponsored_ads`.

## مراجعة تعريفات الدوال
فُحصت تعريفات الدوال الثماني في مشروع الاختبار:
- جميعها تضبط `search_path` إلى قيمة فارغة، وتستخدم أسماء schemas مؤهلة مثل `public.profiles` و`public.office_members`، ما يقلل خطر التلاعب بمسار البحث.
- `get_public_office_by_slug` يعيد بيانات المكتب المعلن فقط (اسم المكتب، الرابط، وصفه، الشعار، الغلاف، هاتف/واتساب المكتب) وإعلاناته المنشورة غير المباعة/المؤجرة؛ لا يعيد بيانات الموظفين أو جهات الاتصال الخاصة.
- `get_public_offices` يعيد حقولاً عامة فقط للمكاتب النشطة والعامة.
- `is_public_office` يعيد قيمة منطقية عن كون المكتب نشطاً وعاماً.
- `is_admin`, `is_office_manager`, `is_office_member`, و`current_active_office_id` تربط القرار بـ `auth.uid()` الخاص بالمتصل.
- `admin_visitor_stats` يتحقق داخلياً من `public.is_admin()` قبل إرجاع الإحصائيات.
- لذلك لا نعتبر تنبيهات هذه الدوال ثغرات مثبتة من الاسم وحده؛ هي صلاحيات متعمدة تحتاج أن تبقى محدودة ومراجعة عند أي تعديل مستقبلي.

## مراجعة الجداول ذات RLS بلا policies
قراءة ACL أكدت للجدولين `office_listing_private_contacts` و`sponsored_ads`:
- RLS مفعّل.
- anon لا يملك SELECT.
- authenticated لا يملك SELECT أو INSERT.
- service_role يملك SELECT وINSERT.
هذا يتفق مع نمط الوصول الخادمي عبر Edge Functions، وليس وصولاً مباشراً من المتصفح. يجب ألا تُضاف سياسات عامة أو grants للمستخدمين العاديين دون تصميم جديد ومراجعة صريحة.

## حماية كلمات المرور
Leaked Password Protection معطل في كلا المشروعين. هذا تحسين أمني موصى به لتفعيله، لكن لم نغير الإعداد حتى لا نؤثر على سلوك الحسابات الاختبارية أو الإنتاجية دون اختبار ومراجعة إعدادات Auth.

## Edge Functions
- الوظائف الاختبارية الثلاث `admin-api v29`, `manager-api v21`, `sponsored-ads-api v9` تعمل مع `verify_jwt=false`.
- هذا الإعداد يجعل التحقق داخل handler مسؤولية التطبيق؛ مراجعة المصدر أظهرت تحقق Bearer session بواسطة `auth.getUser()`، ثم تحقق دور admin أو عضوية manager/employee بحسب العملية.
- مسار طلب حذف إعلان المكتب يقيّد الموظف النشط بإعلان المكتب المسند إليه فقط؛ باقي عمليات إدارة المكتب تتطلب مدير مكتب نشطاً ومكتباً فعالاً.
- وظائف الإعلان الممول تقيّد عمليات الإدارة بدور admin، وترفض تفعيل حملة ما لم يكن الدفع مؤكداً والسعر موجباً والمدة والموضع محددين.
- اختبارات HTTP غير المصادقة في Playwright نجحت: التشغيل `47222697153` أعاد `6 passed (5.5s)` لطلبات بلا جلسة، ثم التشغيل `47223008390` أعاد `9 passed (3.8s)` بعد إضافة Bearer tokens غير صالحة. manager-api وadmin-api وsponsored submit_request أعادت 401 للطلبات الناقصة وغير الصالحة، بينما active_ads العامة أعادت 200 ومصفوفة ads.

## القرار
- لا تغييرات مطلوبة فوراً على الإنتاج.
- لا نزيل صلاحيات الدوال العامة المطلوبة لعرض صفحات المكاتب.
- لا نفتح SELECT أو INSERT المباشر على الجداول الخاصة.
- نضع تفعيل Leaked Password Protection ضمن تحسينات ما قبل الإطلاق بعد اختبار توافقه.
- ننتظر نتيجة اختبارات API غير المصادقة، ثم ننتقل لاختبارات جلسات مستخدمين اختبارية منفصلة.


## جرد حسابات الاختبار — قراءة فقط
- إجمالي Auth users: 5؛ profiles: admin واحد و4 member.
- office_members: manager نشط واحد وموظفان نشطان.
- تأكيد البريد: 4 confirmed و1 unconfirmed.
- الجلسات النشطة: 3 (جلسة admin وجلستا employee)، ولا توجد جلسة manager نشطة.
- لم نستخرج بيانات اعتماد أو رموز جلسات، ولم ننشئ حسابات أو نرسل دعوات. لذلك لا نعلن اختبارات الواجهة المصادقة للمدير/الموظف مكتملة بعد.
