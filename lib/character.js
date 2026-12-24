// شخصية نُوّة — رسم SVG مضمّن بدون أي مكتبة، ومعه نصوصها.
// كل الرسم متجهي، فالشخصية تتلوّن وتتحرك بـCSS وتفضل حادة على أي شاشة.

export const NAWWA_NAME = 'نُوّة';

export const NAWWA_GREETINGS = [
  'أهلًا بك! أنا نُوّة، رفيقتك في مِداد. اسألني عن أي شيء في الدرس.',
  'سعيد برؤيتك. جاهز نبدأ درسًا جديدًا؟',
  'تذكّر: الفهم خطوة خطوة، لا دفعة واحدة.',
  'أنا هنا إن احتجت شرحًا أو مثالًا أو تلخيصًا.',
];

export const NAWWA_QUICK_PROMPTS = [
  'اشرح لي الدرس ببساطة',
  'أعطني مثالًا على الفكرة الأساسية',
  'لخّص أهم النقاط',
  'اختبرني بسؤال سريع',
];

/** ردود محلية للزائر قبل تسجيل الدخول، أو عند تعطّل خدمة الشرح. */
const LOCAL_ANSWERS = [
  {
    test: /(اشرح|شرح|فسر|فسّر)/,
    reply: 'أشرح لك بكل سرور. افتح درسًا من «دروسي» أو أضف درسًا جديدًا، ثم اسألني داخل الدرس فأجيبك من محتواه هو، لا من معلومات عامة.',
  },
  {
    test: /(مثال|أمثلة|مثالًا)/,
    reply: 'الأمثلة تأتي من درسك نفسه. أضف الدرس أولًا، ثم اكتب لي «أعطني مثالًا»، وسأضع لك مثالًا من الشرح الذي أمامك.',
  },
  {
    test: /(لخص|تلخيص|ملخص|أهم النقاط|النقاط)/,
    reply: 'التلخيص يكون من محتوى درسك. بعد إضافة الدرس ستجد في صفحته «أهم النقاط»، وأستطيع أن ألخّصها لك في أربعة أسطر إن طلبت.',
  },
  {
    test: /(اختبر|سؤال|أسئلة|امتحان)/,
    reply: 'الاختبار جاهز داخل كل درس: اضغط «أنشئ لي أسئلة»، ثم أجب. كل إجابة صحيحة تمنحك خبرة، والخطأ يكلّفك قلبًا واحدًا.',
  },
  {
    test: /(حساب|تسجيل|دخول|اشترك|مجان)/,
    reply: 'إنشاء الحساب مجاني ويستغرق دقيقة. سجّل بالبريد أو بحساب Google، وسنبدأ بجولة ترحيب قصيرة ثم درسك الأول.',
  },
  {
    test: /(ملاحظات|أصدقاء|مجموعة|إشعارات|مميزات)/,
    reply: 'في مِداد: دروس بالصورة والصوت والنص، أسئلة تقيس الفهم، ملاحظاتك، جدول أسبوعي، أصدقاء ومحادثات جماعية، وإشعارات. اسألني عن أي واحدة منها.',
  },
  {
    test: /(من أنت|من انت|اسمك|نوة|نُوّة)/,
    reply: 'أنا نُوّة، رفيقة الدراسة في مِداد. أتابعك في كل صفحة، وأجيب عن أسئلتك داخل الدرس.',
  },
];

export function localAnswer(question) {
  const text = String(question || '').trim();
  if (!text) return 'اكتب سؤالك وأنا أجيب.';
  const hit = LOCAL_ANSWERS.find((item) => item.test.test(text));
  if (hit) return hit.reply;
  return 'للإجابة عن تفاصيل درسك أحتاج أن يكون الدرس مفتوحًا في حسابك: سجّل الدخول، افتح الدرس، واسألني من جديد. أما عن المنصة نفسها فاسألني بحرية.';
}

/** اقتراحات أسئلة تُبنى من محتوى الدرس الفعلي. */
export function lessonPrompts(lesson) {
  const content = lesson?.content || {};
  const out = ['لخّص لي الدرس في أربعة أسطر'];
  const terms = Array.isArray(content.keyTerms) ? content.keyTerms.filter(Boolean) : [];
  if (terms.length) out.push(`ما معنى «${String(terms[0]).slice(0, 40)}» في هذا الدرس؟`);
  const points = Array.isArray(content.keyPoints) ? content.keyPoints.filter(Boolean) : [];
  if (points.length) out.push('اشرح لي أهم نقطة بمثال');
  out.push('لماذا هذا الدرس مهم؟');
  return out.slice(0, 4);
}

const MOUTHS = {
  idle: 'M100 116q10 9 20 0',
  happy: 'M98 114q12 14 24 0',
  sad: 'M100 122q10-9 20 0',
  think: 'M102 118h16',
};

const EYES = {
  idle: (ink) => `
      <ellipse cx="93" cy="100" rx="7.2" ry="8.8" fill="${ink}"/>
      <ellipse cx="127" cy="100" rx="7.2" ry="8.8" fill="${ink}"/>
      <circle cx="90.6" cy="96.8" r="2.7" fill="#FFFFFF" opacity=".92"/>
      <circle cx="124.6" cy="96.8" r="2.7" fill="#FFFFFF" opacity=".92"/>`,
  happy: (ink) => `
      <path d="M85 102q8-11 16 0" stroke="${ink}" stroke-width="5" stroke-linecap="round" fill="none"/>
      <path d="M119 102q8-11 16 0" stroke="${ink}" stroke-width="5" stroke-linecap="round" fill="none"/>`,
  sad: (ink) => `
      <ellipse cx="93" cy="102" rx="7" ry="7.4" fill="${ink}"/>
      <ellipse cx="127" cy="102" rx="7" ry="7.4" fill="${ink}"/>
      <path d="M84 95l14-5M136 95l-14-5" stroke="${ink}" stroke-width="3.4" stroke-linecap="round" opacity=".5"/>`,
  think: (ink) => `
      <ellipse cx="93" cy="100" rx="7.2" ry="8.8" fill="${ink}"/>
      <path d="M120 100q7-6 14 0" stroke="${ink}" stroke-width="5" stroke-linecap="round" fill="none"/>`,
};

/**
 * رسم نُوّة. mood: idle | wave | happy | sad | think
 * الرسم كله متجهي، وحركته في CSS (bob / wave / blink / talk).
 */
export function nawwaSvg({ mood = 'idle', size = 180, className = '', label = 'نُوّة، رفيقة الدراسة في مِداد' } = {}) {
  const ink = '#1B2226';
  const face = '#F4EFE6';
  const body = '#1B2226';
  const hair = '#131A1D';
  const scarf = '#A9C4A4';
  const scarfTail = '#94B08F';
  const moodClass = `nw--${mood}`;
  const eyes = (EYES[mood] || EYES.idle)(ink);
  const mouth = MOUTHS[mood] || MOUTHS.idle;
  const height = Math.round((size * 272) / 220);

  return `<svg class="nawwa ${moodClass} ${className}" viewBox="0 0 220 272" width="${size}" height="${height}" role="img" aria-label="${label}">
  <ellipse class="nw-shadow" cx="110" cy="254" rx="52" ry="8" fill="#12321F" opacity=".13"/>
  <g class="nw-bob">
    <ellipse cx="110" cy="197" rx="69" ry="60" fill="${body}"/>
    <g class="nw-arm nw-arm--rest">
      <path d="M49 180c-12 10-18 22-15 33" stroke="${body}" stroke-width="21" stroke-linecap="round" fill="none"/>
    </g>
    <g class="nw-arm nw-arm--wave">
      <path d="M166 176c13-10 23-25 29-42" stroke="${body}" stroke-width="14.5" stroke-linecap="round" fill="none"/>
      <circle cx="198" cy="128" r="10.2" fill="${body}"/>
      <circle cx="192" cy="120" r="3.1" fill="${face}" opacity=".55"/>
    </g>
    <circle cx="110" cy="99" r="57.5" fill="${body}"/>
    <ellipse cx="110" cy="105" rx="47" ry="44.5" fill="${face}"/>
    <path d="M63 104c-1-25 20-45 47-45s48 20 47 45c-3-14-11-23-23-27-9-3-15 7-24 7s-15-10-24-7c-12 4-20 13-23 27z" fill="${hair}"/>
    <g class="nw-eyes">${eyes}</g>
    <ellipse cx="74" cy="114" rx="9.5" ry="5.6" fill="#E7BCAE" opacity=".85"/>
    <ellipse cx="146" cy="114" rx="9.5" ry="5.6" fill="#E7BCAE" opacity=".85"/>
    <path class="nw-mouth" d="${mouth}" stroke="${ink}" stroke-width="3.6" stroke-linecap="round" fill="none"/>
    <g class="nw-antennae">
      <path d="M97 47V22" stroke="#E7DFD2" stroke-width="5" stroke-linecap="round"/>
      <path d="M110 44V16" stroke="${scarf}" stroke-width="5" stroke-linecap="round"/>
      <path d="M123 47V22" stroke="#E7DFD2" stroke-width="5" stroke-linecap="round"/>
    </g>
    <rect x="58" y="139" width="104" height="23" rx="11.5" fill="${scarf}"/>
    <rect x="100" y="156" width="20" height="48" rx="10" fill="${scarfTail}"/>
  </g>
</svg>`;
}

/** فقاعة كلام صغيرة فوق الشخصية. */
export function nawwaBubble(text, { tone = 'plain' } = {}) {
  return `<div class="nw-bubble nw-bubble--${tone}"><span>${text}</span><i class="nw-bubble__tail" aria-hidden="true"></i></div>`;
}
