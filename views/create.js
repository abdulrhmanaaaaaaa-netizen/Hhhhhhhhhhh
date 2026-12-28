// واجهة «درس جديد»: اختيار الطريقة، ثم الرفع أو التصوير أو التسجيل أو الكتابة.
// كل الدوال هنا تُنتج HTML فقط، والتفاعل في app.js.

const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));

export const CREATE_MODES = [
  { id: 'image', title: 'ارفع صورة', desc: 'صفحة من كتابك أو ملزمة', icon: 'image' },
  { id: 'camera', title: 'التقط صورة', desc: 'صوّر الدرس الآن بالكاميرا', icon: 'camera' },
  { id: 'voice', title: 'سجّل صوتك', desc: 'اشرح بصوتك ونحوّله نصًا', icon: 'mic' },
  { id: 'text', title: 'اكتب نصًا', desc: 'الصق محتوى الدرس أو اكتبه', icon: 'text' },
];

const MODE_ICONS = {
  image: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4.5" width="18" height="15" rx="3"/><circle cx="9" cy="10" r="1.8"/><path d="m4.5 17 4.8-4.6a2 2 0 0 1 2.8 0l3 3M14.6 14.2l1.6-1.5a2 2 0 0 1 2.8 0l1.5 1.5"/></svg>',
  camera: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8.5h2.6l1.3-2h8.2l1.3 2H20a1.5 1.5 0 0 1 1.5 1.5v8A1.5 1.5 0 0 1 20 19.5H4A1.5 1.5 0 0 1 2.5 18v-8A1.5 1.5 0 0 1 4 8.5Z"/><circle cx="12" cy="13.8" r="3.6"/></svg>',
  mic: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="2.5" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3.5M8.5 21.5h7"/></svg>',
  text: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 6.5h14M12 6.5v12M8.5 18.5h7"/></svg>',
};

export function modeGrid(active) {
  return `<div class="mode-grid" role="tablist" aria-label="طريقة إضافة الدرس">
    ${CREATE_MODES.map((mode) => `
      <button class="mode-card ${mode.id === active ? 'is-on' : ''}" role="tab" aria-selected="${mode.id === active}" data-mode="${mode.id}">
        <span class="mode-card__ico">${MODE_ICONS[mode.icon]}</span>
        <span class="mode-card__title">${mode.title}</span>
        <span class="mode-card__desc">${mode.desc}</span>
      </button>`).join('')}
  </div>`;
}

export function imageStage() {
  return `
  <div class="stage-head">
    <div><h2>صورة الدرس</h2><p>صفحة واضحة ومضاءة تعطي أفضل شرح.</p></div>
    <span class="stage-badge">JPG · PNG · WEBP · حتى ٨ ميجابايت</span>
  </div>
  <label class="drop" id="drop">
    <span class="drop__ico"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 16.5V4.5M7.5 9 12 4.5 16.5 9"/><path d="M4 15v3.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V15"/></svg></span>
    <strong>اسحب الصورة هنا أو اخترها من جهازك</strong>
    <span class="drop__hint">صيغة واضحة أو صورة من جوّالك.</span>
    <span class="drop__actions"><span class="btn btn--sm">اختيار صورة</span></span>
    <input type="file" id="file" accept="image/*" hidden>
  </label>
  <div id="preview-wrap" class="preview-wrap hidden"></div>
  <div id="new-error" class="stage-error"></div>`;
}

export function cameraStage() {
  return `
  <div class="stage-head">
    <div><h2>تصوير الدرس</h2><p>افتح الكاميرا، صوّر الصفحة، وستظهر المعاينة قبل الشرح.</p></div>
  </div>
  <div class="cam-empty">
    <span class="cam-empty__ico"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8.5h2.6l1.3-2h8.2l1.3 2H20a1.5 1.5 0 0 1 1.5 1.5v8A1.5 1.5 0 0 1 20 19.5H4A1.5 1.5 0 0 1 2.5 18v-8A1.5 1.5 0 0 1 4 8.5Z"/><circle cx="12" cy="13.8" r="3.6"/></svg></span>
    <strong>الكاميرا جاهزة</strong>
    <p>سنطلب إذن الكاميرا من المتصفح مرة واحدة فقط.</p>
    <button class="btn" data-action="open-camera">افتح الكاميرا</button>
  </div>
  <div id="preview-wrap" class="preview-wrap hidden"></div>
  <div id="new-error" class="stage-error"></div>`;
}

export function voiceStage() {
  return `
  <div class="stage-head">
    <div><h2>تسجيل صوتي</h2><p>تحدّث بشرحك المعتاد، ويحوّله مِداد إلى نص ثم إلى درس.</p></div>
    <span class="stage-badge">اضغط للبدء، وأعد الضغط للإيقاف</span>
  </div>
  <div class="rec" id="recorder">
    <div class="rec__orb">
      <span class="rec__pulse"></span>
      <span class="rec__pulse rec__pulse--b"></span>
      <button class="rec__btn" data-action="toggle-recording" aria-label="ابدأ التسجيل">
        <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="2.5" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3.5M8.5 21.5h7"/></svg>
      </button>
    </div>
    <div class="rec__timer" id="timer">00:00</div>
    <canvas class="rec__wave" id="rec-wave" width="720" height="96" aria-hidden="true"></canvas>
    <p class="rec__hint" id="rec-hint">اضغط الميكروفون وابدأ الشرح بصوتك.</p>
  </div>
  <div id="rec-result" class="rec-result hidden"></div>
  <div id="new-error" class="stage-error"></div>`;
}

export function textStage(text = '') {
  return `
  <div class="stage-head">
    <div><h2>نص الدرس</h2><p>الصق نصًا من ملزمة أو اكتب شرحك بكلماتك.</p></div>
    <span class="stage-badge" id="text-count">${esc(String(text).length)} حرفًا</span>
  </div>
  <div class="field">
    <textarea class="input input--area" id="note" rows="10" placeholder="مثال: تتكوّن الخلية النباتية من جدار خلوي وغشاء بلازمي وسيتوبلازم ونواة، وتختلف عن الخلية الحيوانية في وجود البلاستيدات الخضراء والفجوة العصارية الكبيرة.">${esc(text)}</textarea>
  </div>
  <div class="stage-actions">
    <button class="btn" data-action="analyze-text">اشرح لي الدرس</button>
    <span class="stage-note">لا يقل النص عن عشرين حرفًا.</span>
  </div>
  <div id="new-error" class="stage-error"></div>`;
}

export function stageMarkup(mode, draft = {}) {
  if (mode === 'voice') return voiceStage();
  if (mode === 'text') return textStage(draft.text || '');
  if (mode === 'camera') return cameraStage();
  return imageStage();
}

export function cameraModal() {
  return `
  <div class="cam-modal" id="cam-modal" hidden data-state="live">
    <div class="cam-sheet" role="dialog" aria-modal="true" aria-label="التقاط صورة الدرس">
      <header class="cam-sheet__head">
        <div class="cam-sheet__title"><strong>التقاط صورة الدرس</strong><span id="cam-sub">ضع الصفحة داخل الإطار ثم اضغط زر التصوير.</span></div>
        <button class="icon-button" data-action="close-camera" aria-label="إغلاق الكاميرا">✕</button>
      </header>

      <div class="cam-stage" id="cam-stage">
        <video id="cam-video" playsinline autoplay muted></video>
        <img id="cam-shot" alt="الصورة الملتقطة" hidden>
        <div class="cam-grid" id="cam-grid" aria-hidden="true"></div>
        <div class="cam-corners" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
        <div class="cam-badge" id="cam-badge" hidden>تم الالتقاط</div>
        <div class="cam-error" id="cam-error" hidden></div>
      </div>

      <div class="cam-tools">
        <button class="cam-tool" data-action="flip-camera">
          <span class="cam-tool__ico"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5a8 8 0 0 1 13.6-3.6L20 8.3"/><path d="M20 4.5v3.8h-3.8"/><path d="M20 14.5a8 8 0 0 1-13.6 3.6L4 15.7"/><path d="M4 19.5v-3.8h3.8"/></svg></span>
          تبديل الكاميرا
        </button>
        <button class="cam-tool" data-action="toggle-torch" id="cam-torch" hidden>
          <span class="cam-tool__ico"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13 2.5 5.5 13.2H11l-1 8.3 8-11.3h-5.5l.5-7.7Z"/></svg></span>
          الإضاءة
        </button>
        <button class="cam-tool is-on" data-action="toggle-grid" id="cam-grid-btn">
          <span class="cam-tool__ico"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="3.5" width="17" height="17" rx="2.5"/><path d="M9.2 3.5v17M14.8 3.5v17M3.5 9.2h17M3.5 14.8h17"/></svg></span>
          الشبكة
        </button>
      </div>

      <footer class="cam-sheet__foot">
        <div class="cam-shutter-wrap">
          <button class="cam-shutter" data-action="capture-photo" aria-label="التقط صورة"><span></span></button>
          <small id="cam-shutter-label">التقط</small>
        </div>
        <div class="cam-review" hidden>
          <button class="btn btn--ghost" data-action="retake-photo">أعد التصوير</button>
          <button class="btn" data-action="use-photo">استخدم الصورة</button>
        </div>
      </footer>
    </div>
  </div>`;
}

export function createBody({ mode = 'image', draft = {} } = {}) {
  return `
    <div class="create-hero">
      <div class="create-hero__copy">
        <span class="eyebrow">درس جديد</span>
        <h1>ألقِ درسك، ويأتيك الشرح</h1>
        <p>صورة، أو صورة بالكاميرا، أو تسجيل صوتي، أو نص. يقرأه مِداد ثم يبني لك شرحًا منظّمًا وأسئلة تقيس فهمك.</p>
        <div class="create-hero__points">
          <span>قراءة دقيقة للنص</span><span>شرح متدرّج</span><span>أسئلة فورية</span>
        </div>
      </div>
      <div class="create-hero__art" id="create-art"></div>
    </div>
    ${modeGrid(mode)}
    <div class="create-grid">
      <section class="panel create-stage" id="stage">${stageMarkup(mode, draft)}</section>
      <aside class="create-side">
        <section class="create-guide">
          <div class="create-guide__head"><span class="create-guide__dot">✦</span><div><strong>ثلاث خطوات</strong><p>من الصفحة إلى الفهم.</p></div></div>
          <div class="guide-step"><span class="guide-step__num">١</span><div><strong>أرسل المحتوى</strong><p>صورة واضحة، أو تسجيل هادئ، أو نص مباشر.</p></div></div>
          <div class="guide-step"><span class="guide-step__num">٢</span><div><strong>اقرأ الشرح</strong><p>الفكرة الأساسية، ثم التفاصيل، ثم المصطلحات.</p></div></div>
          <div class="guide-step"><span class="guide-step__num">٣</span><div><strong>اختبر نفسك</strong><p>أسئلة من الدرس نفسه، ونتيجتك تُحفظ في تقدّمك.</p></div></div>
        </section>
        <section class="study-note"><div class="study-note__mark">✧</div><div><strong>نصيحة مِداد</strong><p>صوّر الصفحة كاملة في إضاءة جيدة، أو سجّل في مكان بلا ضجيج، لتحصل على أدق نتيجة.</p></div></section>
      </aside>
    </div>
    ${cameraModal()}`;
}
