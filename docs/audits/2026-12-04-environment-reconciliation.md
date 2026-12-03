# عقارات لقطة — جرد ومصالحة بيئة الاختبار والإنتاج
تاريخ الجرد: 2026-12-04  
الحالة: مراجعة قراءة فقط؛ لا نشر ولا SQL تغييري ولا تعديل إعدادات إنتاج.

## 1) حدود العمل
- بيئة Supabase الإنتاج: `lslcprusixcatigmaoza` — `ACTIVE_HEALTHY`.
- بيئة Supabase الاختبار: `aapduimdllxsqgohmnad` — `ACTIVE_HEALTHY`.
- مستودع الإنتاج: `sniber699-create/aqarat-luqta`.
- مستودع واجهة الاختبار: `sniber699-create/aqarat-luqta-test-ui`.
- Cloudflare Workers الموجودة في الحساب: `aqarat-luqta` و`aqarat-luqta-admin` فقط. لم يظهر Worker مستقل باسم اختبار في قائمة السكربتات.
- لم تُنفّذ أي كتابة على قواعد البيانات أو Cloudflare. أُنشئ هذا الفرع والملف للتوثيق فقط.

## 2) دليل النشر على Cloudflare
سجل النشر يثبت حصول عمليات نشر فعلية يوم 2026-12-03:
- Worker الموقع `aqarat-luqta`: أحدث نشر 09:42:29 UTC، deployment `29e23ead-c4a1-4446-be4b-19314dfa9de1`، version `1451e69d-533d-402c-838c-9772d1cdf69d`، 100%.
- Worker لوحة الإدارة `aqarat-luqta-admin`: أحدث نشر 10:37:48 UTC، deployment `55044fae-9866-4000-942e-951d39001bfe`، version `c52fb457-954a-445f-a01e-0c433fcab470`، 100%.
- توجد نشرات سابقة في اليوم نفسه للموقع ولوحة الإدارة عند نحو 08:51 و09:20، إضافة إلى نشرات إدارة الإعلانات الممولة ونظام المكاتب.
- ما زال ربط كل Worker version بملف Git commit محدد يحتاج مطابقة مستقلة؛ لا نفترض أن توقيت النشر وحده يثبت محتوى المصدر.

## 3) قاعدة البيانات — الأعداد والفروق
| العنصر | الاختبار | الإنتاج |
|---|---:|---:|
| profiles | 5 | 8 |
| listings | 4 | 15 |
| site_visits | 167 | 75 |
| offices | 1 | 1 |
| office_members | 3 | 3 |
| office_listing_private_contacts | 0 | 0 |
| office_listing_delete_requests | 1 | 0 |
| sponsored_ads | 0 | 0 |
| site_settings | 1 | 1 |
| maintenance_enabled | false | false |

ملاحظة: بيانات الاختبار ليست نسخة بيانات من الإنتاج، ولا ينبغي نسخ سجلات الاختبار فوق سجلات الإنتاج.

### اختلافات بنية الجداول
- كلا المشروعين يحتويان الجداول العامة التسعة نفسها.
- جدول `listings` في الاختبار يحتوي أربعة أعمدة إضافية غير موجودة في الإنتاج: `sold_at`, `sold_by`, `rented_at`, `rented_by`.
- هذه الأعمدة مرتبطة بميزات تتبع البيع/الإيجار التي ظهرت في ترحيلات الاختبار فقط.

## 4) ترحيلات Supabase
### الإنتاج — 6 ترحيلات
1. `20261203_office_system_production`
2. `20261203052000_sponsored_ads`
3. `20261203053000_office_security_tightening`
4. `20261203053500_sponsored_ads_request_owner`
5. `20261203054000_fix_anon_public_select_policies`
6. `site_maintenance_mode`

### الاختبار — 28 ترحيلاً
1. `test_base_schema_only`
2. `reviewed9_office_system`
3. `reviewed9_concurrency_fix_441`
4. `reviewed9_concurrency_fix_442`
5. `reviewed9_security_hardening_443`
6. `reviewed9_security_hardening_444`
7. `test_auth_profile_trigger`
8. `reviewed9_test_advisor_tuning`
9. `test_harden_admin_visitor_stats_search_path`
10. `reviewed9_security_hardening_site_visits_445`
11. `reviewed9_restore_top_listing_stats_secure`
12. `reviewed9_test_property_images_bucket`
13. `reviewed9_scope_storage_boundary_policies`
14. `reviewed9_restore_restrictive_storage_boundaries`
15. `reviewed9_cleanup_private_contact_on_return`
16. `tighten_profiles_table_privileges`
17. `harden_listing_column_write_privileges`
18. `restore_listing_client_generated_id_insert`
19. `restrict_storage_policy_scope`
20. `restore_restrictive_storage_boundaries`
21. `20261203052000_sponsored_ads`
22. `20261203053000_office_security_tightening`
23. `20261203053500_sponsored_ads_request_owner`
24. `20261203054000_fix_anon_public_select_policies`
25. `add_public_maintenance_mode`
26. `add_listing_sold_tracking`
27. `safe_delete_sold_listing_preserve_history`
28. `add_rental_completion_tracking`

الاستنتاج: الاختبار متقدم في عدد من تغييرات قاعدة البيانات، بينما الإنتاج لديه مجموعة ترحيلات إنتاجية مختلفة وأقل عدداً. لا يجوز اعتبار الاختبار والإنتاج متطابقين أو نقل كل ترحيلات الاختبار دفعة واحدة.

## 5) الدوال والسياسات والمشغلات
- سياسات RLS العامة: الإنتاج 19، الاختبار 18. السياسة الزائدة في الإنتاج هي `Aqarat users read own profile` على `profiles`، وهي متداخلة مع سياسة `profile read own or admin`.
- شروط السياسات المشتركة التي تمت مقارنتها متطابقة.
- مشغلات جدول الإعلانات الأربعة متطابقة في الاسمين والتوقيت والحدث.
- الدوال العامة: 17 في كل بيئة، لكن توجد فروق:
  - موجودة في الإنتاج فقط: `rls_auto_enable()`.
  - موجودة في الاختبار فقط: `admin_delete_sold_listing_safe(p_listing_id uuid)`.
  - تعريفات مختلفة (hash مختلف): `get_public_office_by_slug`, `handle_new_user`, `is_admin`.
- تحذيرات Supabase التي ظهرت في البيئتين: صلاحية تنفيذ بعض SECURITY DEFINER من anon/authenticated، وتعطيل Leaked Password Protection.
- تحذير إضافي في الإنتاج: تعدد سياسات SELECT على profiles.
- تحذيرات إضافية في الاختبار: ثلاثة أزواج من الفهارس المكررة على جداول طلبات الحذف وجهات الاتصال الخاصة.
- هذه التحذيرات موثقة فقط ولم تُعدّل.

## 6) Edge Functions — الاختبار أعلى إصداراً، لكن المحتوى غير متطابق
| الوظيفة | الاختبار | الإنتاج |
|---|---:|---:|
| admin-api | 29 | 4 |
| manager-api | 21 | 1 |
| sponsored-ads-api | 8 | 2 |

بصمات الملفات:
- `manager-api`: اختبار `c61185562453716ea303bac42e7ae05c552eed442c40e5a3637398ca4ffa63f7`؛ إنتاج `72fadc689c5d61afaf0fefda6e9c2ddba814ffe1927e2b9a19801451a0668218`.
- `admin-api`: اختبار `a00f6e12365d2e310c4cada19e37288af085d4212bacde4479c6c7eb6451147f`؛ إنتاج `b8a6f09fa9037f117084205e532eaa9c4480d8c1945fcd6c9c88197b92b6fa5a`.
- `sponsored-ads-api`: الاختبار version 8؛ الإنتاج version 2. لم تتم بعد مقارنة محتوى هذه الوظيفة سطراً بسطر.
- `manager-api` و`admin-api` في الاختبار أكبر حجماً من نسختي الإنتاج، وتوجد فروق فعلية في الكود؛ رقم الإصدار وحده لا يثبت أن نسخة الاختبار جاهزة للنقل.

## 7) GitHub وواجهة المستخدم
### مستودع الإنتاج
- `main` الحالي: commit `8fbac2f09eb69069b8ce02b135e165632a020507`.
- فرع إصلاح الاستعادة `qa/password-recovery-init-order-2026-12-03`: commit `854419476a0e6cc1c508e0223ec59c3d9c34db97`.
- هذا الإصلاح غير مدمج في main. في main، يتم انتظار `checkMaintenanceMode()` قبل تسجيل `sb.auth.onAuthStateChange`. في فرع الإصلاح يسجل المستمع مباشرة بعد إنشاء العميل، ويعرض نموذج PASSWORD_RECOVERY قبل انتظار تحميل الملف الشخصي والإعلانات.
- فرع تفاصيل العقار full-screen: `release/fullscreen-listing-details-2026-12-03` commit `072c9eaf62815f50115256ac752f1eaacb7f5a8d`.

### مستودع واجهة الاختبار
- فرع QA لتفاصيل العقار: `qa/fullscreen-listing-details-2026-12-03` commit `cbbcbe9278657a6bf415231bb7d45b2f6aef2aad`.
- فرع `production-transfer-review` وفرع `work/office-admin-improvements` يحتويان ملف `office-manager.html` ببصمة blob `5985c52ee33c967260e11cf50d2e2b504ba2e6e8`، وملف `index.html` ببصمة `6147e501ad655aacf5d5945c84173036caf51c74`.
- واجهة الاختبار على فرع `main` أقدم من فرع `production-transfer-review`.
- مقارنة المصدر الحالي أظهرت أن `index.html` في إنتاج GitHub أكبر ويحتوي وظائف إضافية لإعلانات الرعاية وتحديث PWA، مقارنة بفرع واجهة الاختبار الذي تمت مراجعته.
- `office-manager.html` في الإنتاج 23,192 بايت، مقابل 21,477 بايت في فرع واجهة الاختبار؛ أسماء الوظائف الأساسية متقاربة، لكن يلزم diff تفصيلي قبل الحكم على التكافؤ.
- وجود عناصر full-screen في ملف main الحالي للإنتاج لا يثبت وحده أن فرع release المحدد هو مصدرها؛ يلزم تتبع commit النشر.

## 8) نتيجة الجرد الأولية
1. لا توجد نسخة واحدة موحدة تمثل «كل ما اختبرناه». العمل موزع بين مستودعين، عدة فروع، ومشروعي Supabase.
2. واجهة الإنتاج الحالية في GitHub تحتوي بعض الميزات التي لا تظهر في فرع واجهة الاختبار الذي قورن، بينما قاعدة بيانات الاختبار تحتوي أعمدة ودوال وترحيلات إضافية لا توجد في الإنتاج.
3. Edge Functions في الاختبار أعلى إصداراً، لكنها مختلفة البصمة والمحتوى عن الإنتاج.
4. حدث نشر Cloudflare فعلي للموقع ولوحة الإدارة يوم 3 ديسمبر، لكن مطابقة كل نسخة منشورة مع commit المصدر ما زالت مطلوبة.
5. إصلاح ترتيب حدث استعادة كلمة المرور موجود في فرع QA ولم يثبت نشره إلى الإنتاج. وهذا خلل حقيقي محتمل ذو صلة بمشكلة الاستعادة التي واجهها المستخدم.

## 9) نقطة الاستئناف والخطوات التالية — قراءة فقط
1. تثبيت مصدر كل Worker version منشور ومقارنته مع GitHub `main` وملفات `.deploy`.
2. مقارنة ملفات واجهة الإدارة/الموقع كاملة بين فروع الاختبار والإنتاج، وليس فقط أحجامها أو أسماء الوظائف.
3. مقارنة محتوى Edge Functions الثلاثة كاملة، مع تحديد كل إجراء موجود في الاختبار وغير موجود في الإنتاج والعكس.
4. استخراج مقارنة دقيقة لكل ترحيل SQL وسياسة RLS وامتيازات الأعمدة والتخزين والـ triggers.
5. إعداد جدول ميزات: مختبر، موجود في الاختبار، موجود في الإنتاج، منشور فعلياً، يحتاج إصلاحاً، يحتاج اختبار قبول.
6. بعد اكتمال المقارنة فقط، إعداد حزمة نقل مرتبة ومجزأة. لا تشغيل SQL ولا نشر إنتاجي قبل مراجعة المستخدم وموافقته الصريحة.

## 10) قواعد العمل المستمرة
- لا تغييرات إنتاجية خلال التدقيق.
- لا نقل شامل أو نسخ بيانات اختبار إلى الإنتاج.
- لا حذف أو تعطيل حسابات أو تغيير كلمات مرور.
- أي إصلاح جديد يبدأ في فرع/بيئة اختبار، ويُوثق بنتيجة اختبار قابلة للتحقق.


## 11) الامتيازات وسياسات التخزين
- امتيازات الجداول العامة التي ظهرت في المقارنة: الإنتاج 62، الاختبار 71.
- الامتيازات الإضافية في الاختبار تخص `service_role` فقط: INSERT على `listings`، وDELETE/INSERT/UPDATE على بعض جداول `office_members`, `profiles`, `site_visits`. لم تظهر امتيازات جدول إضافية لـanon أو authenticated في نتيجة المقارنة.
- امتيازات الأعمدة في `listings`: الإنتاج 149، الاختبار 192. الامتيازات الإضافية في الاختبار تخص `service_role`، وتشمل INSERT على أعمدة الإعلانات، إضافة إلى صلاحيات أعمدة البيع/الإيجار الأربعة الجديدة.
- سياسات `storage` على `objects`: الإنتاج 10، الاختبار 9. السياسة الزائدة في الإنتاج هي `objects.users delete own property images` (DELETE).
- لا نستنتج أن زيادة صلاحيات الاختبار تعني ضرورة نسخها للإنتاج؛ يجب تحديد سبب كل منحة والتحقق من حدود RLS وعمليات الوظائف قبل أي تغيير.


## 12) فروق الإجراءات الفعلية داخل Edge Functions
تم استخراج أسماء إجراءات API من ملفات الوظائف نفسها، وليس الاعتماد على رقم الإصدار فقط:

### manager-api
- مشتركة بين الاختبار والإنتاج: `accept_invite`, `cleanup_my_images`, `delete_listing`, `delete_my_listing`, `get_dashboard`, `invite_employee`, `reassign_listing`, `request_delete_listing`, `review_delete_request`, `set_member_status`, `update_listing`, `update_office`.
- موجودة في الاختبار فقط: `mark_listing_rented`, `mark_listing_sold`.
- لم يظهر إجراء حصري للإنتاج في قائمة الإجراءات المستخرجة.

### admin-api
- مشتركة: `confirm_user`, `create_office`, `delete_listing`, `get_maintenance`, `list_listings`, `list_offices`, `list_users`, `overview`, `resend_confirmation`, `set_listing_status`, `set_maintenance`, `set_office_status`, `update_office`.
- موجودة في الاختبار فقط: `cancel_manager_invite`, `delete_rented_listing`, `delete_sold_listing`, `list_rented_listings`, `list_sold_listings`, `restore_user`, `suspend_user`.
- لم يظهر إجراء حصري للإنتاج في قائمة الإجراءات المستخرجة.

### sponsored-ads-api
- مشتركة: `active_ads`, `admin_cleanup_upload`, `admin_create_upload`, `cleanup_upload`, `create_upload`, `list_admin_ads`, `submit_request`, `update_admin_ad`.
- موجودة في الاختبار فقط: `delete_admin_ad`.

هذه الفروق تعني أن عدداً من قدرات الاختبار (البيع/الإيجار، إدارة الحسابات، إلغاء دعوة مدير، حذف إعلان ممول) لم تكن موجودة في نسخ Edge Functions الإنتاج عند هذا الفحص. يلزم ربط كل إجراء بواجهة الاستخدام واختبار صلاحياته قبل إعداد النقل.


## 13) مقارنة حزمة النشر الفعلية التي ينسخها GitHub Actions
ملف النشر في `main` ينسخ إلى حزمة الموقع العام: `index.html`, `office.html`, `office-manager.html`, `manifest.json`, `service-worker.js`, `icons/`؛ وينسخ لوحة الإدارة المستقلة من `admin/index.html`.

مقارنة الملفات في فرع الاختبار `production-transfer-review` مع `main` الإنتاج:

| الملف | اختبار (بايت) | إنتاج (بايت) |
|---|---:|---:|
| `index.html` | 46,876 | 59,397 |
| `office.html` | 9,473 | 11,195 |
| `office-manager.html` | 21,477 | 23,192 |
| `admin/index.html` | 23,359 | 41,521 |
| `manifest.json` | 953 | 901 |
| `service-worker.js` | 1,760 | 1,524 |

البصمات الحالية:
- إنتاج `admin/index.html`: `c6ede2dad7cc068f00600cc29c276e72d5667715`.
- اختبار `admin/index.html`: `21e053c132a305f4503a96b50a36deff2ad4d1d7`.
- إنتاج `office.html`: `9efd7a97fc7f08177d155ca243ec87896fcfe1ee`.
- اختبار `office.html`: `764f3e6ce7dd0453c0de801d3e97acc0ee6fd15a`.

ملاحظة مهمة: هذه مقارنة بين فرع الاختبار المذكور وmain الإنتاج، وليست إثباتاً أن كل ملف في هذا الفرع هو بالضبط ما تم فتحه أثناء الاختبارات اليدوية. لكنها تثبت أن حزمة المصدرين ليست متطابقة، وأن لوحة الإدارة في الإنتاج تحتوي محتوى أكثر بكثير، بما في ذلك وظائف إعلانات الرعاية التي لا تظهر في ملف الاختبار المقارن.


## 14) مقارنة لوحة الإدارة المستقلة مع API
ملف `admin/index.html` في إنتاج main يحتوي وظائف: إعدادات الصيانة وحفظها، إدارة الإعلانات الممولة ورفع/معاينة موادها، إحصائيات الزوار، إدارة المستخدمين والإعلانات والمكاتب.
ملف الاختبار المقارن في `production-transfer-review` يحتوي إدارة المستخدمين والإعلانات والمكاتب وإحصائيات الزوار، لكنه لا يحتوي وظائف واجهة إعدادات الصيانة أو إدارة الإعلانات الممولة التي ظهرت في ملف الإنتاج.
في المقابل، `admin-api` في الاختبار يحتوي إجراءات إضافية لإيقاف/استعادة المستخدم، إلغاء دعوة مدير، وقوائم وحذف الإعلانات المباعة/المؤجرة؛ لكن واجهة الاختبار التي تمت مقارنتها لا تظهر فيها وظائف مقابلة لهذه الإجراءات.
النتيجة: هناك عدم تطابق بين الواجهة وAPI داخل الاختبار نفسه، وكذلك اختلاف بين الواجهة والإجراءات المتاحة في الإنتاج. يجب عدم نقل واجهة أو API منفرداً دون مصفوفة ربط واختبار.


## 15) حالة تفرّع Git — سبب إضافي لتشتت نقطة العمل
مقارنة الفروع أظهرت:
- فرع واجهة الاختبار `production-transfer-review` متشعب عن `main`: متقدم 50 commit ومتأخر 6 commits، مع تغييرات في خمسة ملفات: `admin/index.html`, `index.html`, `office-manager.html`, `office.html`, `service-worker.js`.
- فرع `qa/fullscreen-listing-details-2026-12-03` في مستودع الاختبار: commit واحد أمام main، وتغيير محدود في `index.html`.
- فرع إصلاح الاستعادة في مستودع الإنتاج: commitان أمام main، وتغيير في `index.html` فقط.
- فرع fullscreen release في مستودع الإنتاج: commit واحد أمام main، وتغيير في `index.html` فقط.
- فرعا `production-transfer-review` و`work/office-admin-improvements` في مستودع الاختبار يشيران إلى نفس commit HEAD: `352845de8b0bca683762781ddca34f0d14081792`.

الاستنتاج: لا يوجد فرع اختبار واحد متزامن مع main الإنتاج. بعض الفروع تحمل ميزات جديدة، وبعضها متأخر عن main، وبعض الإصلاحات في QA منفصلة ولم تدمج. يجب التعامل مع الفروع كخطوط عمل متوازية، لا كنسخة اختبار واحدة جاهزة للنشر.
