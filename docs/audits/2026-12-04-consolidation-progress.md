# عقارات لقطة — سجل توحيد العمل
تاريخ التحديث: 2026-12-04
الحالة: جرد ومصالحة أولية؛ لا تغييرات على الإنتاج.

## قرار التنفيذ
- المستودع المعتمد: `sniber699-create/aqarat-luqta`.
- نقطة الأساس المثبتة: `main` عند commit `8fbac2f09eb69069b8ce02b135e165632a020507`.
- فرع العمل الموحد أُنشئ: `integration/consolidated-platform` من نقطة الأساس نفسها.
- مستودع `aqarat-luqta-test-ui` يبقى أرشيفاً للمصادر والفروع، ولا تُضاف إليه ميزات جديدة.
- لم يتم دمج أي ميزة حتى الآن. لم يتم تعديل main أو Supabase أو Cloudflare.

## أدلة جرد جديدة
1. مستودع الاختبار: `production-transfer-review` متفرع عن `main`، متقدم 50 commit ومتأخر 6 commits، والتغييرات الظاهرة تشمل ملفات الموقع ولوحة الإدارة وصفحات المكاتب وservice worker.
2. مستودع الاختبار: `feature/test-invite-cancel-sponsored-delete` متقدم 10 commits عن main دون تأخر، ويغير `admin/index.html` و`index.html` و`office-manager.html`.
3. مستودع الاختبار: `fix/recovery-event-order-2026-12-03` متقدم commit واحد ويغير `index.html`.
4. مستودع الاختبار: `qa/fullscreen-listing-details-2026-12-03` متقدم commit واحد ويغير `index.html`.
5. مستودع الإنتاج: `qa/password-recovery-init-order-2026-12-03` متقدم commitين دون تأخر، ويقدم نموذج استعادة كلمة المرور قبل انتظار تحميل الملف الشخصي والإعلانات. التغيير المؤكد في commit `854419476a0e6cc1c508e0223ec59c3d9c34db97`.
6. مستودع الإنتاج: `release/fullscreen-listing-details-2026-12-03` متقدم commit واحد دون تأخر. التغيير المؤكد في commit `072c9eaf62815f50115256ac752f1eaacb7f5a8d`: جعل تفاصيل العقار بملء الشاشة وإدارة قفل تمرير الصفحة.
7. مستودع الاختبار: commit `352845de8b0bca683762781ddca34f0d14081792` بعنوان “Fix admin login script parse error”، ويضيف تعريف دالة `createOffice()` المفقودة. الفرعان `production-transfer-review` و`work/office-admin-improvements` يشيران إلى هذا commit وفق الجرد السابق.
8. فروع `feature/account-moderation-preview` و`feature/fullscreen-search-results` في المستودع الأساسي متفرعة عن نقطة أقدم ومتأخرة 8 commits عن main؛ لا تدمج مباشرة.
9. فروع `admin-office-branding-preview`, `office-system-production-review`, `production-maintenance-mode`, `sponsored-ad-design-upload`, و`sponsored-ads-mobile-updates` متفرعة ومتباعدة عن main بدرجات مختلفة؛ يلزم فحص ملفاتها وواجهاتها واعتماديات API/DB قبل انتقاء أي تغيير.

## قرارات تقنية أولية
- اعتماد main الإنتاجي نقطة أساس، لأنه يحوي بالفعل ميزات الموقع والإدارة الحالية التي يجب عدم إسقاطها.
- فرع التجميع موجود الآن، لكنه ما زال مطابقاً لنقطة الأساس ولم تُنقل إليه ميزات.
- لا يُعتمد أي فرع اختبار كامل كما هو.
- الإصلاحان المرشحان للفحص المبكر هما استعادة كلمة المرور وتفاصيل العقار بملء الشاشة، لكن لا يوصف أي منهما بأنه جاهز للنقل قبل اختبار التوافق وإعادة الاختبار.
- إصلاح `createOffice()` في الاختبار دليل مهم على خطأ parse سابق، ويجب التحقق من وجوده في ملفات المصدر الحالية قبل اقتباسه.

## حدود التنفيذ
- لا SQL تغييري على Supabase الإنتاجي.
- لا نشر أو تعديل Worker على Cloudflare الإنتاجي.
- لا تعديل على `main`.
- لا حذف للفروع أو المستودع الاختباري.
- أي نقل إلى فرع التجميع يكون انتقائياً مع مراجعة الواجهة وEdge Functions وSQL/RLS/Storage والاختبارات.

## نقطة الاستئناف التالية
1. جرد كل commit في الفروع ذات الصلة وتحديد الملفات والتغييرات الفعلية.
2. مطابقة كل ميزة مع واجهة/API/DB والبيئة التي اختُبرت فيها.
3. إنشاء سجل ميزات موحد بحالات واضحة: مكتشفة، مصدرها مؤكد، اعتمادياتها مكتملة، أعيد اختبارها، جاهزة لحزمة نقل.
4. بعد ذلك فقط يبدأ إدخال أول ميزة مستقلة إلى فرع `integration/consolidated-platform`.
