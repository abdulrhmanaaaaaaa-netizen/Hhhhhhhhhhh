# فَهِّم — نسخة موقع الويب

هذه نسخة ويب مستقلة من مشروع فَهِّم. ملفات الواجهة الأساسية موجودة في **جذر المشروع مباشرة**: `index.html` و`styles.css` و`app.js` و`config.js` والصور. يوجد استثناء تقني صغير خاص بـ Vercel: مجلد `api/` يحتوي ملفًا واحدًا لوظيفة الخلفية التي تتطلبها المنصة لتشغيل خدمات Monte بأمان من جهة الخادم.

## رفع المشروع إلى GitHub ثم ربطه بـ Vercel

1. فك ضغط ملف ZIP على الهاتف.
2. افتح مستودع GitHub، ثم **Add file → Upload files**.
3. ارفع محتويات مجلد `fahem-website` وليس ملف ZIP نفسه. يجب أن تظهر `index.html` و`app.js` و`styles.css` في الصفحة الرئيسية للمستودع مباشرة، ويظهر بجانبها مجلد `api` وملف `vercel.json`.
4. اضغط **Commit changes**.
5. افتح Vercel ثم **Add New → Project**، واختر مستودع GitHub الذي رفعت إليه الملفات.
6. اختر **Framework Preset: Other**. اترك **Build Command** فارغًا، واجعل **Output Directory** هو `.` إن طُلب تحديده. ثم اضغط **Deploy**.
7. بعد النشر، أضف عنوان موقع Vercel داخل Supabase → Authentication → URL Configuration في كل من **Site URL** و**Redirect URLs**.

كل تغيير جديد ترفعه إلى فرع النشر في GitHub سيؤدي إلى نشر جديد تلقائيًا عبر Vercel.

## بنية الملفات

- `index.html` — هيكل الموقع العربي RTL.
- `styles.css` — التصميم المتجاوب والحركات.
- `app.js` — الصفحات والتفاعل والمصادقة والمزامنة، مع ضغط صور الدروس في المتصفح لتلائم حد Vercel الافتراضي.
- `config.js` — عنوان Supabase ومفتاح `publishable` العام.
- `loz.webp` — شخصية لوز.
- `database.sql` — مخطط Supabase مع سياسات RLS والفهارس.
- `server.js` — خادم Node.js مستقل للتشغيل محليًا أو على استضافة Node عادية.
- `api/ai.js` — وظائف Vercel لمسارات Monte: التحليل، تصحيح الإجابات، والدردشة.
- `vercel.json` — إعداد الحد الأعلى لمدة وظيفة الذكاء الاصطناعي.

## المكتبات والتبعيات

الموقع لا يستخدم React أو Next.js أو Express أو Axios أو Supabase SDK أو أي مكتبات JavaScript خارجية. اتصال Supabase يتم عبر `fetch` الأصلي، والواجهة HTML/CSS/JavaScript عادي. وظائف Vercel تستخدم وحدات Node.js وواجهات JavaScript المدمجة فقط. ملف `package.json` يحدد نوع وحدات JavaScript وإصدار Node المطلوب، ولا يحتوي اعتماديات.

## إعداد Supabase

تم إعداد `config.js` بعنوان المشروع ومفتاح `publishable` العام. لا تضع كلمة مرور PostgreSQL أو مفتاح `service_role` في ملفات المتصفح أو GitHub.

- لا يحتاج الموقع إلى اتصال PostgreSQL مباشر.
- لا يحتاج إلى `supabase login` أو `supabase init` أو `supabase link` لكي يعمل على Vercel.
- لا تشغّل `database.sql` مرة أخرى إذا كانت الجداول وسياسات RLS موجودة بالفعل وتعمل. استخدمه فقط عند إعداد قاعدة بيانات جديدة أو بعد مراجعة المخطط.
- في Supabase Auth → URL Configuration أضف رابط Vercel في `Site URL` و`Redirect URLs`.
- فعّل Google Provider وأدخل بيانات OAuth في إعدادات Supabase إذا أردت تسجيل الدخول بحساب Google. لا تضع Google Client Secret في ملفات الواجهة.

## Monte AI على Vercel

استُبقي عنوان Monte وطريقة الطلب الأصلية كما في المشروع:

- `https://www.monte-dev.online/api/ai/gemini-chat`
- `prompt` و`lang=ar` والصورة باسم `image` في `multipart/form-data`.
- قراءة `success` و`reply` من الاستجابة.

لم أستبدل Monte بخدمة أخرى. يتحقق وسيط الخادم من جلسة Supabase قبل إرسال الطلب. في Vercel توجد الوظائف داخل `api/` لأن هذه هي آلية وظائف الخلفية الرسمية للمنصة. الحد الأقصى المضبوط للوظيفة 60 ثانية. إذا كانت خدمة Monte تستغرق أكثر من ذلك لبعض الطلبات فقد تحتاج خطة Vercel تسمح بمدة أطول.

تحدد Vercel حدًا افتراضيًا لحجم طلب الوظيفة قدره 4.5 ميجابايت. لذلك يضغط الموقع الصورة محليًا في المتصفح إلى حجم أصغر من 3.75 ميجابايت قبل رفعها، حتى لا تتجاوز الصورة مع بيانات النموذج حد الطلب الافتراضي. لا يتم إرسال نسخة الصورة الأصلية الكبيرة إلى الوظيفة.

## التشغيل المحلي

يتطلب Node.js 20 أو أحدث. من داخل مجلد المشروع شغّل:

```bash
npm start
```

ثم افتح `http://localhost:3000`. لا تحتاج إلى `npm install` لتشغيل النسخة محليًا.

## الصور

صور الموضوعات التعليمية تُحمّل من Unsplash عند توفر الإنترنت. شخصية لوز محفوظة محليًا في `loz.webp`.
