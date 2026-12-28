import { askText } from '../../_shared/ai.js';
import { requireUser, rest, json } from '../../_shared/supabase.js';

export async function onRequestPost({ request, env }) {
  try {
    const user = await requireUser(request, env);
    if (!user) return json({ error: 'سجّل الدخول الأول.' }, 401);

    const body = await request.json().catch(() => null);
    const message = typeof body?.message === 'string' ? body.message.trim().slice(0, 2000) : '';
    if (!message) return json({ error: 'اكتب سؤالك الأول.' }, 400);

    let lessonText = '';
    if (body?.lesson_id) {
      const rows = await rest(user, `/sada_lessons?id=eq.${encodeURIComponent(body.lesson_id)}&select=title,subject,content`);
      const lesson = rows?.[0];
      if (lesson?.content) {
        const c = lesson.content;
        lessonText = [c.summary, c.lessonOverview, c.deepExplanation]
          .concat((c.sections || []).map((s) => `${s.title}: ${s.explanation}`))
          .filter(Boolean)
          .join('\n')
          .slice(0, 12000);
      }
    }

    const prompt = `أنت «نُوّة»، رفيقة دراسية في منصة مِداد، ودودة ودقيقة.

قواعدك:
- أجب من محتوى الدرس المرفق أدناه.
- إن لم تكن المعلومة في الدرس فقل ذلك بصراحة، ثم ساعد من معرفتك العامة مع توضيح أنها من خارج الدرس.
- لا تختلق معلومات ولا آراء.
- اجعل الرد قصيرًا: من ثلاثة إلى ستة أسطر.
- اكتب بالعربية الفصحى الميسّرة، دون عامية.

${lessonText ? `<lesson>\n${lessonText}\n</lesson>\n` : ''}
سؤال الطالب: ${message}`;

    const reply = await askText(prompt, { system: 'أجب بالعربية الفصحى الميسّرة، باختصار ووضوح.', timeout: 40_000, env });
    return json({ reply });
  } catch (error) {
    const status = Number(error?.status) || 502;
    if (status >= 500) console.warn('chat failed:', status, error?.message);
    return json({ error: error?.message || 'نُوّة لا تستطيع الرد الآن.' }, status);
  }
}
