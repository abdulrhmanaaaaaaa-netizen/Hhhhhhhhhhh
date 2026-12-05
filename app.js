import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, AI_ENDPOINT } from "/config.js";

// اتصال Supabase مباشر عبر fetch الأصلي في المتصفح، بلا SDK أو مكتبات خارجية.
const AUTH_STORAGE_KEY = "fahem:supabase-session:v1";
const PKCE_STORAGE_KEY = "fahem:supabase-pkce:v1";
const authObservers = new Set();
let refreshSessionPromise = null;

function readStoredSession() {
  try { return JSON.parse(localStorage.getItem(AUTH_STORAGE_KEY) || "null"); }
  catch { return null; }
}
function normalizeSession(value) {
  if (!value?.access_token) return null;
  const expiresAt = value.expires_at || (value.expires_in ? Math.floor(Date.now() / 1000) + Number(value.expires_in) : null);
  return { ...value, expires_at: expiresAt, user: value.user || null };
}
function saveAuthSession(value, event = "SIGNED_IN") {
  const next = normalizeSession(value);
  if (!next) return null;
  localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(next));
  notifyAuth(event, next);
  return next;
}
function notifyAuth(event, nextSession) {
  for (const callback of authObservers) {
    try { callback(event, nextSession); } catch (error) { console.warn("Auth listener:", error); }
  }
}
function clearAuthSession(event = "SIGNED_OUT") {
  localStorage.removeItem(AUTH_STORAGE_KEY);
  notifyAuth(event, null);
}
async function parseApiResponse(response) {
  const raw = await response.text();
  let data = null;
  if (raw) { try { data = JSON.parse(raw); } catch { data = { message: raw }; } }
  if (!response.ok) {
    const error = new Error(data?.msg || data?.message || data?.error_description || data?.error || `تعذّر إتمام الطلب. حاول مرة أخرى.`);
    error.status = response.status;
    throw error;
  }
  return data;
}
async function supabaseAuthRequest(path, body = null, method = "POST") {
  const headers = { apikey: SUPABASE_PUBLISHABLE_KEY, "Content-Type": "application/json" };
  const activeSession = readStoredSession();
  if (path === "/logout" && activeSession?.access_token) headers.Authorization = `Bearer ${activeSession.access_token}`;
  const response = await fetch(`${SUPABASE_URL}/auth/v1${path}`, {
    method,
    headers,
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return parseApiResponse(response);
}
async function freshSession() {
  let current = readStoredSession();
  if (!current?.access_token) return null;
  const expiresAt = Number(current.expires_at || 0);
  if (expiresAt && expiresAt * 1000 < Date.now() + 60_000 && current.refresh_token) {
    if (!refreshSessionPromise) {
      refreshSessionPromise = (async () => {
        try {
          const refreshed = await supabaseAuthRequest("/token?grant_type=refresh_token", { refresh_token: current.refresh_token });
          return saveAuthSession(refreshed, "TOKEN_REFRESHED");
        } catch (error) {
          console.warn("Session refresh:", error.message);
          if (error.status === 400 || error.status === 401) clearAuthSession();
          return readStoredSession();
        } finally { refreshSessionPromise = null; }
      })();
    }
    current = await refreshSessionPromise;
  }
  return current;
}
async function completeOAuthCallback() {
  const url = new URL(window.location.href);
  const code = url.searchParams.get("code");
  if (!code) return;
  const verifier = localStorage.getItem(PKCE_STORAGE_KEY);
  if (!verifier) throw new Error("تعذر إكمال تسجيل Google. أعد محاولة تسجيل الدخول.");
  const result = await supabaseAuthRequest("/token?grant_type=pkce", { auth_code: code, code_verifier: verifier });
  localStorage.removeItem(PKCE_STORAGE_KEY);
  saveAuthSession(result, "SIGNED_IN");
  url.searchParams.delete("code");
  window.history.replaceState({}, document.title, url.pathname + url.search + url.hash);
}
function base64Url(buffer) {
  return btoa(String.fromCharCode(...new Uint8Array(buffer))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
async function createCodeChallenge() {
  const bytes = new Uint8Array(48);
  crypto.getRandomValues(bytes);
  const verifier = base64Url(bytes);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return { verifier, challenge: base64Url(digest) };
}
const supabase = {
  auth: {
    async getSession() { return { data: { session: await freshSession() }, error: null }; },
    async signUp({ email, password, options = {} }) {
      try {
        const result = await supabaseAuthRequest("/signup", { email, password, data: options.data || {} });
        const next = saveAuthSession(result, "SIGNED_IN");
        return { data: { user: result.user || null, session: next }, error: null };
      } catch (error) { return { data: { user: null, session: null }, error }; }
    },
    async signInWithPassword({ email, password }) {
      try {
        const result = await supabaseAuthRequest("/token?grant_type=password", { email, password });
        saveAuthSession(result, "SIGNED_IN");
        return { data: { user: result.user, session: readStoredSession() }, error: null };
      } catch (error) { return { data: { user: null, session: null }, error }; }
    },
    async signInWithOAuth({ provider, options = {} }) {
      try {
        const { verifier, challenge } = await createCodeChallenge();
        localStorage.setItem(PKCE_STORAGE_KEY, verifier);
        const authorize = new URL(`${SUPABASE_URL}/auth/v1/authorize`);
        authorize.searchParams.set("provider", provider);
        authorize.searchParams.set("redirect_to", options.redirectTo || window.location.href);
        authorize.searchParams.set("code_challenge", challenge);
        authorize.searchParams.set("code_challenge_method", "s256");
        window.location.assign(authorize.toString());
        return { error: null };
      } catch (error) { return { error }; }
    },
    async signOut() {
      const current = readStoredSession();
      try {
        if (current?.access_token) await supabaseAuthRequest("/logout", null, "POST");
        clearAuthSession();
        return { error: null };
      } catch (error) {
        if (error.status === 401) { clearAuthSession(); return { error: null }; }
        return { error };
      }
    },
    onAuthStateChange(callback) {
      authObservers.add(callback);
      queueMicrotask(() => callback("INITIAL_SESSION", readStoredSession()));
      return { data: { subscription: { unsubscribe: () => authObservers.delete(callback) } } };
    },
  },
};

async function supabaseRest(table, { method = "GET", query = {}, body = null, prefer = "" } = {}) {
  const params = new URLSearchParams(query);
  const current = await freshSession();
  const headers = { apikey: SUPABASE_PUBLISHABLE_KEY, Accept: "application/json" };
  if (current?.access_token) headers.Authorization = `Bearer ${current.access_token}`;
  if (body !== null) headers["Content-Type"] = "application/json";
  if (prefer) headers.Prefer = prefer;
  const response = await fetch(`${SUPABASE_URL}/rest/v1/${encodeURIComponent(table)}${params.size ? `?${params}` : ""}`, {
    method, headers, ...(body !== null ? { body: JSON.stringify(body) } : {}),
  });
  return parseApiResponse(response);
}
function dbSelect(table, query) { return supabaseRest(table, { query }); }
function dbUpsert(table, row) { return supabaseRest(table, { method: "POST", query: { on_conflict: "id" }, body: row, prefer: "resolution=merge-duplicates,return=minimal" }); }
function dbInsert(table, row) { return supabaseRest(table, { method: "POST", body: row, prefer: "return=minimal" }); }

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const escapeHtml = (value = "") => String(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
const uid = () => globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => { const r = Math.random() * 16 | 0; return (c === "x" ? r : (r & 3 | 8)).toString(16); });
const today = () => new Date().toLocaleDateString("en-CA");
const formatDate = (value) => value ? new Intl.DateTimeFormat("ar-EG", { day: "numeric", month: "short" }).format(new Date(`${value}T00:00:00`)) : "بدون موعد";
const formatTime = (value) => value ? value.slice(0, 5) : "";
const emptyState = () => ({ lessons: [], tasks: [], classes: [], attempts: [], xp: 0, streak: 0, lastActivityDate: null, displayName: "طالب جديد" });

let user = null;
let session = null;
let state = emptyState();
let page = "login";
let activeLesson = null;
let lessonTab = "شرح الدرس";
let authMode = "signin";
let pickedFile = null;
let pickedPreview = "";
let working = false;
let quizIndex = 0;
let quizResult = null;
let quizAnswer = "";
let quizEarned = 0;
let currentSearch = "";
let chatBusy = false;
let chatImage = null;
let chatImagePreview = "";
let themeDark = false;

const pages = {
  home: "الرئيسية", scan: "افهم صورة", library: "مكتبتي", quiz: "الاختبارات",
  planner: "خطة المذاكرة", schedule: "جدول الحصص", maps: "خرائط المفاهيم", progress: "تقدمي",
  profile: "الملف الشخصي", settings: "الإعدادات", lesson: "تفاصيل الدرس", login: "تسجيل الدخول",
};

function storageKey() { return `fahem-web:${user?.id || "guest"}`; }
function loadLocal() {
  try { return { ...emptyState(), ...JSON.parse(localStorage.getItem(storageKey()) || "{}") }; }
  catch { return emptyState(); }
}
function saveLocal() {
  try { localStorage.setItem(storageKey(), JSON.stringify(state)); }
  catch { toast("مساحة الحفظ على هذا الجهاز ممتلئة.", "error"); }
}
function showNotice(message, kind = "info") {
  const host = $("#notice-area");
  host.innerHTML = `<div class="notice ${kind}"><span>${escapeHtml(message)}</span><button type="button" aria-label="إغلاق" data-action="dismiss-notice">×</button></div>`;
}
function clearNotice() { $("#notice-area").innerHTML = ""; }
function toast(message, kind = "success") {
  const host = $("#toast-stack");
  const item = document.createElement("div");
  item.className = `toast ${kind === "error" ? "error" : ""}`;
  item.textContent = message;
  host.append(item);
  setTimeout(() => item.remove(), 3400);
}
function setLozHint(message) {
  $("#loz-hint").textContent = message;
  $("#loz-hint").classList.remove("hint-pop");
  void $("#loz-hint").offsetWidth;
  $("#loz-hint").classList.add("hint-pop");
}
function currentName() {
  return state.displayName || user?.user_metadata?.full_name || user?.email?.split("@")[0] || "صديقي";
}
function updateTopbar() {
  $("#page-title").textContent = pages[page] || "مساحة التعلّم";
  $("#top-name").textContent = user ? currentName().slice(0, 15) : "زائر";
  $("#top-avatar").textContent = currentName().trim().charAt(0) || "ط";
  $("#streak-count").textContent = String(state.streak || 0);
  $$('[data-page]').forEach((button) => button.classList.toggle('active', button.dataset.page === page));
}
function closeSidebar() {
  document.body.classList.remove("sidebar-open");
  const toggle = $("#menu-toggle");
  if (toggle) toggle.setAttribute("aria-expanded", "false");
}
function toggleSidebar() {
  const open = document.body.classList.toggle("sidebar-open");
  $("#menu-toggle")?.setAttribute("aria-expanded", String(open));
}
function setPage(next) {
  if (!user && next !== "login") next = "login";
  page = next;
  if (next === "quiz" && !activeLesson && state.lessons.length) activeLesson = state.lessons[0];
  if (next === "quiz" && !activeLesson && !state.lessons.length) page = "scan";
  updateTopbar();
  render();
  clearNotice();
  window.scrollTo({ top: 0, behavior: "smooth" });
  if (next === "scan") setLozHint("صوّر الصفحة بوضوح، وأنا أرتّبها لك ✨");
  if (next === "planner") setLozHint("خلّينا نقسم الهدف لخطوات صغيرة!");
}
function render() {
  const authOnly = !user || page === "login";
  document.body.classList.toggle("auth-only", authOnly);
  if (authOnly) closeSidebar();
  updateTopbar();
  const host = $("#app-content");
  const screens = {
    home: renderHome, scan: renderScan, library: renderLibrary, lesson: renderLesson,
    quiz: renderQuiz, planner: renderPlanner, schedule: renderSchedule, maps: renderMaps,
    progress: renderProgress, profile: renderProfile, settings: renderSettings, login: renderLogin,
  };
  host.innerHTML = (screens[page] || renderHome)();
}
function renderHeading(title, subtitle, action = "") {
  return `<div class="screen-heading"><div><div class="eyebrow">مساحتك للتعلّم والنمو</div><h1>${title}</h1><p>${subtitle}</p></div>${action}</div>`;
}
function renderHome() {
  const name = escapeHtml(currentName().split(" ")[0]);
  const doneTasks = state.tasks.filter((task) => task.completed).length;
  const todayTasks = state.tasks.filter((task) => task.dueDate === today() && !task.completed).slice(0, 4);
  const lessons = state.lessons.slice(0, 3);
  const accuracy = state.attempts.length ? Math.round(state.attempts.filter((attempt) => attempt.verdict === "correct").length / state.attempts.length * 100) : 0;
  return `
    <section class="hero">
      <div class="hero-copy">
        <div class="hero-kicker"><span>✦</span> يوم جديد، فرصة جديدة للتعلّم</div>
        <h1>أهلًا يا ${name}،<br><span>لوز جاهز لرحلتك!</span></h1>
        <p>كل صفحة ممكن تبقى درس مفهوم، وكل سؤال فرصة تتقدم. صوّر اللي بتذاكره وسيب لوز يساعدك في الفهم والتدريب.</p>
        <div class="hero-actions"><button class="btn btn-primary" data-page="scan">✧ ابدأ بصورة جديدة</button><button class="btn btn-outline" data-page="library">افتح مكتبتي <span>←</span></button></div>
      </div>
      <div class="hero-art"><span class="hero-spark one">✦</span><span class="hero-spark two">✧</span><div class="hero-note"><strong>رسالة من لوز</strong>أنت قادر تفهمها 💚</div><img src="/loz.webp" alt="لوز البومة، رفيق فَهِّم"></div>
    </section>
    <section class="metrics-grid">
      <article class="metric"><span class="metric-icon green">▤</span><div class="metric-copy"><strong>${state.lessons.length}</strong><small>درس في مكتبتك</small></div></article>
      <article class="metric"><span class="metric-icon gold">✦</span><div class="metric-copy"><strong>${state.xp}</strong><small>نقطة خبرة XP</small></div></article>
      <article class="metric"><span class="metric-icon blue">✓</span><div class="metric-copy"><strong>${state.attempts.length}</strong><small>إجابة تم تقييمها</small></div></article>
      <article class="metric"><span class="metric-icon lilac">◉</span><div class="metric-copy"><strong>${accuracy}%</strong><small>نسبة الإجابات الصحيحة</small></div></article>
    </section>
    <section class="home-grid">
      <div class="section-block"><div class="section-title-row"><div><h2>مهامك النهارده</h2><p>خطوات بسيطة تكمّل يومك</p></div><button class="text-link" data-page="planner">كل الخطة ←</button></div>
        <div class="task-panel">${todayTasks.length ? `<div class="task-list">${todayTasks.map((task) => `<label class="task-row"><input class="task-check" type="checkbox" data-task-check="${escapeHtml(task.id)}"><span class="task-title">${escapeHtml(task.title)}</span><span class="task-date">اليوم</span></label>`).join("")}</div>` : `<div class="empty-note"><strong>${doneTasks ? "أحسنت! كملت بعض مهامك 👏" : "يومك لسه قدامك"}</strong>أضف مهمة مذاكرة صغيرة وابدأ بها.<br><button class="btn btn-soft btn-small" data-page="planner" style="margin-top:10px">أضف مهمة</button></div>`}</div>
      </div>
      <div class="section-block"><div class="section-title-row"><div><h2>سلسلة التعلّم</h2><p>حافظ على الاستمرار، حتى لو بخطوة</p></div></div>
        <div class="study-streak"><div class="streak-head"><div><strong>أيام متتالية من التعلّم</strong><div class="streak-sub">كل جلسة قصيرة تستحق الاحتفال</div></div><div class="streak-number">${state.streak || 0}<small style="font-size:11px">🔥</small></div></div><div class="week-dots">${weekDays().map((day) => `<div class="week-day ${day.active ? "active" : ""} ${day.current ? "current" : ""}"><i>${day.active ? "✓" : "·"}</i><span>${day.name}</span></div>`).join("")}</div></div>
      </div>
    </section>
    <section class="section-block"><div class="section-title-row"><div><h2>استكشف وتعلّم</h2><p>موضوعات تلهم فضولك وتفتح لك أبوابًا جديدة</p></div><button class="text-link" data-page="scan">ابدأ درسًا جديدًا ←</button></div>
      <div class="feature-grid">
        <article class="feature-card" data-page="scan"><div class="feature-photo"><img src="https://images.unsplash.com/photo-1769794371055-54436b54577e?auto=format&fit=crop&w=900&q=80" alt="كتب وملاحظات للدراسة" loading="lazy"><span class="feature-icon">✧</span></div><div class="feature-copy"><strong>حوّل الصورة إلى درس</strong><p>صوّر صفحة من كتابك وافهمها خطوة بخطوة</p></div></article>
        <article class="feature-card" data-page="scan"><div class="feature-photo"><img src="https://images.unsplash.com/photo-1758685848561-3658f433e6a0?auto=format&fit=crop&w=900&q=80" alt="تجربة علمية في المختبر" loading="lazy"><span class="feature-icon">⚗</span></div><div class="feature-copy"><strong>اكتشف العلوم</strong><p>قرّب المفاهيم بالتجربة والسؤال</p></div></article>
        <article class="feature-card" data-page="scan"><div class="feature-photo"><img src="https://images.unsplash.com/photo-1707653057277-6263ebf21ee4?auto=format&fit=crop&w=900&q=80" alt="رسم فني للمجموعة الشمسية" loading="lazy"><span class="feature-icon">✦</span></div><div class="feature-copy"><strong>رحلة إلى الفضاء</strong><p>من الكواكب إلى أسرار الكون الواسع</p></div></article>
        <article class="feature-card" data-page="library"><div class="feature-photo"><img src="https://images.unsplash.com/photo-1617155093730-a8bf47be792d?auto=format&fit=crop&w=900&q=80" alt="أدوات مخبرية وتجربة كيميائية" loading="lazy"><span class="feature-icon">▤</span></div><div class="feature-copy"><strong>ابنِ مكتبتك</strong><p>اجمع الدروس المهمة وارجع لها وقت ما تحب</p></div></article>
      </div>
    </section>
    <section class="section-block"><div class="section-title-row"><div><h2>آخر دروسك</h2><p>كمّل من آخر مكان وصلت له</p></div><button class="text-link" data-page="library">عرض المكتبة ←</button></div>
      ${lessons.length ? `<div class="recent-grid">${lessons.map(lessonCard).join("")}</div>` : `<div class="empty-note"><strong>مكتبتك مستنياك 🌿</strong>ابدأ بتصوير أول صفحة، وسيظهر الدرس هنا بعد تحليله.<br><button class="btn btn-primary btn-small" data-page="scan" style="margin-top:11px">حلّل أول درس</button></div>`}
    </section>`;
}
function weekDays() {
  const names = ["أحد", "إثن", "ثلا", "أرب", "خمي", "جمع", "سبت"];
  const todayIndex = new Date().getDay();
  return names.map((name, index) => ({ name, current: index === todayIndex, active: index === todayIndex && state.lastActivityDate === today() }));
}
function lessonCard(lesson) {
  return `<article class="lesson-card" data-open-lesson="${escapeHtml(lesson.id)}"><div class="lesson-card-top"><span class="subject-pill">${escapeHtml(lesson.subject || "مادة أخرى")}</span><span class="muted" style="font-size:10px">▤</span></div><h3>${escapeHtml(lesson.title || "درس جديد")}</h3><p>${escapeHtml(lesson.description || lesson.summary || "ملخصك وشرحك وأسئلتك في مكان واحد.").slice(0, 105)}</p><div class="lesson-card-foot"><span>${formatDate((lesson.created_at || "").slice(0, 10))}</span><span class="lesson-arrow">←</span></div></article>`;
}
function renderScan() {
  return `${renderHeading("حوّل صفحتك إلى فهم", "ارفع صورة واضحة من كتابك، وسيحللها لوز ويجهز لك شرحًا وملخصًا وأسئلة.")}
    <div class="two-col"><section class="panel"><form id="scan-form">
      <label class="upload-zone" for="lesson-image" id="upload-zone">${pickedPreview ? `<img class="image-preview" src="${pickedPreview}" alt="معاينة صورة الدرس">` : `<div class="upload-content"><div class="upload-symbol">↑</div><strong>اسحب الصورة هنا أو اضغط للاختيار</strong><p>يدعم JPG وPNG وWEBP — حتى 12 ميجابايت</p></div>`}<input id="lesson-image" type="file" accept="image/*" capture="environment"></label>
      <div class="form-grid" style="margin-top:17px"><div class="field"><label for="lesson-subject">المادة الدراسية</label><select id="lesson-subject"><option>تلقائي</option><option>اللغة العربية</option><option>اللغة الإنجليزية</option><option>الرياضيات</option><option>العلوم</option><option>الدراسات الاجتماعية</option><option>الفيزياء</option><option>الكيمياء</option><option>الأحياء</option><option>أخرى</option></select></div><div class="field"><label for="lesson-level">مستوى الشرح</label><select id="lesson-level"><option>مبسط جدًا</option><option selected>متوازن</option><option>تفصيلي ومتقدم</option></select></div></div>
      <button class="btn btn-primary btn-block" type="submit" id="analyze-button" ${working ? "disabled" : ""}>${working ? "لوز بيحلل الصورة..." : "✦ حلّل الصفحة وابدأ التعلّم"}</button><p class="field-help">ستحتاج إلى تسجيل الدخول لاستخدام الذكاء الاصطناعي وحفظ الدرس على حسابك.</p>
    </form></section>
    <aside class="panel" style="background:#f5f7ef"><div class="center"><img src="/loz.webp" alt="لوز" style="width:170px;height:170px;object-fit:contain"><h3 style="margin:0;color:#335b40">لوز هيقرأ معاك</h3><p class="subtle" style="max-width:260px">هستخرج الأفكار المهمة، وأرتب المصطلحات، وأجهز أسئلة تساعدك تتأكد إنك فهمت.</p></div><div style="display:grid;gap:10px;margin-top:16px"><div class="setting-row"><div><strong>وصف الصورة</strong><small>فهم النص والعناصر الظاهرة</small></div><span class="pill">تلقائي</span></div><div class="setting-row"><div><strong>شرح وملخص</strong><small>بلغة تناسب مستوى اختيارك</small></div><span class="pill">مُرتّب</span></div><div class="setting-row"><div><strong>اختبار ذكي</strong><small>أسئلة متنوعة مع تقييم بالمعنى</small></div><span class="pill">6–8 أسئلة</span></div></div></aside></div>`;
}
function renderLibrary() {
  const filtered = state.lessons.filter((lesson) => `${lesson.title || ""} ${lesson.subject || ""} ${lesson.description || ""}`.toLowerCase().includes(currentSearch.toLowerCase()));
  return `${renderHeading("مكتبتي التعليمية", "كل درس حللته محفوظ هنا، جاهز للمراجعة والاختبار.", `<button class="btn btn-primary" data-page="scan">＋ درس جديد</button>`)}
    <div class="list-toolbar"><input id="library-search" type="search" value="${escapeHtml(currentSearch)}" placeholder="ابحث باسم الدرس أو المادة..."><span class="pill">${filtered.length} درس</span></div>
    ${filtered.length ? `<div class="library-grid">${filtered.map((lesson) => `<article class="lesson-card" data-open-lesson="${escapeHtml(lesson.id)}"><div class="lesson-cover">▤</div><div class="lesson-card-top"><span class="subject-pill">${escapeHtml(lesson.subject || "مادة أخرى")}</span><span class="muted" style="font-size:9px">${formatDate((lesson.created_at || "").slice(0,10))}</span></div><h3>${escapeHtml(lesson.title || "درس جديد")}</h3><p>${escapeHtml(lesson.description || lesson.summary || "افتح الدرس لمراجعة الشرح والنقاط والأسئلة.").slice(0,100)}</p><div class="lesson-card-foot"><span>شرح · ملخص · اختبار</span><span class="lesson-arrow">←</span></div></article>`).join("")}</div>` : `<div class="empty-note"><strong>${state.lessons.length ? "لم نعثر على درس بهذا الاسم" : "لا توجد دروس محفوظة بعد"}</strong>${state.lessons.length ? "جرّب كلمة بحث أخرى." : "حلّل صورة أول صفحة لتبني مكتبتك."}<br><button class="btn btn-soft btn-small" data-page="scan" style="margin-top:10px">افهم أول درس</button></div>`}`;
}
function renderLesson() {
  const lesson = activeLesson || state.lessons[0];
  if (!lesson) return `${renderHeading("تفاصيل الدرس", "") }<div class="empty-note">لا يوجد درس لعرضه. <button class="btn btn-primary btn-small" data-page="scan">ابدأ الآن</button></div>`;
  const tabs = ["شرح الدرس", "الملخص", "النقاط المهمة", "المصطلحات", "خريطة المفاهيم"];
  let body = "";
  if (lessonTab === "شرح الدرس") body = `<div class="lesson-copy">${escapeHtml(lesson.explanation || lesson.description || "لم يُعِد النموذج شرحًا تفصيليًا لهذا الدرس.")}</div>`;
  if (lessonTab === "الملخص") body = `<div class="lesson-copy">${escapeHtml(lesson.summary || "لا يوجد ملخص محفوظ لهذا الدرس.")}</div>`;
  if (lessonTab === "النقاط المهمة") body = `<div class="lesson-copy"><ul>${(lesson.key_points || []).map((item) => `<li>${escapeHtml(item)}</li>`).join("") || "<li>لا توجد نقاط محفوظة.</li>"}</ul></div>`;
  if (lessonTab === "المصطلحات") body = `<div class="lesson-copy">${(lesson.terms || []).map((term) => `<div style="padding:9px 0;border-bottom:1px solid #eef0e9"><strong style="color:#2d5b41">${escapeHtml(term.term)}</strong><p style="margin:3px 0">${escapeHtml(term.definition)}</p></div>`).join("") || "لا توجد مصطلحات محفوظة."}</div>`;
  if (lessonTab === "خريطة المفاهيم") body = `<div class="lesson-copy"><div class="center"><span class="pill">الفكرة الرئيسية</span><h3>${escapeHtml(lesson.concept_map?.root || lesson.title)}</h3></div>${(lesson.concept_map?.branches || []).map((branch) => `<div style="margin:13px 0;padding:12px;border-right:3px solid #8fb58a;background:#f4f7ef;border-radius:10px"><strong>${escapeHtml(branch.title)}</strong><ul>${(branch.children || []).map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul></div>`).join("") || "لم تُنشأ خريطة مفاهيم لهذا الدرس."}</div>`;
  return `<div class="screen-heading"><div><div class="eyebrow">مكتبتك · ${escapeHtml(lesson.subject || "درس")}</div><h1>${escapeHtml(lesson.title || "درس جديد")}</h1><p>${escapeHtml(lesson.description || "راجع الفكرة على راحتك، ثم اختبر فهمك.")}</p></div><button class="btn btn-primary" data-action="start-quiz">✎ ابدأ الاختبار</button></div>
    <div class="lesson-view"><div class="lesson-main"><div class="lesson-heading"><span class="pill">وصف الصورة</span><p style="margin-top:8px">${escapeHtml(lesson.image_description || lesson.description || "تم تحليل صورة الدرس.")}</p></div><div class="lesson-tabs">${tabs.map((tab) => `<button class="lesson-tab ${lessonTab === tab ? "active" : ""}" data-lesson-tab="${escapeHtml(tab)}">${tab}</button>`).join("")}</div>${body}<div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-top:14px"><button class="btn btn-ghost btn-small" data-page="library">← العودة للمكتبة</button><button class="btn btn-soft btn-small" data-action="open-loz">اسأل لوز عن الدرس</button></div></div><aside class="lesson-side-card"><img src="/loz.webp" alt="لوز"><strong>لوز معاك في كل خطوة</strong><p>اقرأ الشرح، راجع الملخص، ثم جرّب الاختبار لتعرف مدى فهمك.</p><button class="btn btn-primary btn-block btn-small" data-action="start-quiz">اختبر فهمك الآن</button></aside></div>`;
}
function renderQuiz() {
  if (!activeLesson && state.lessons.length) activeLesson = state.lessons[0];
  if (!activeLesson) return `${renderHeading("اختبر فهمك", "أسئلة تساعدك تراجع ما تعلمته.")}<div class="empty-note"><strong>ابدأ بأول درس</strong>بعد تحليل صورة، سيجهز لك لوز اختبارًا خاصًا بها.<br><button class="btn btn-primary btn-small" data-page="scan" style="margin-top:10px">حلّل درسًا</button></div>`;
  const questions = activeLesson.questions || [];
  if (!questions.length) return `${renderHeading("اختبر فهمك", activeLesson.title)}<div class="empty-note">لا توجد أسئلة لهذا الدرس. جرّب تحليل الصورة مرة أخرى.</div>`;
  if (quizIndex >= questions.length) return `<div class="panel quiz-panel center" style="padding:30px"><img src="/loz.webp" alt="لوز" style="width:150px;height:150px;object-fit:contain"><span class="pill">اكتملت الجولة</span><h1 style="color:#27553c;margin:8px 0">أحسنت! 👏</h1><p class="subtle">أنهيت أسئلة درس: ${escapeHtml(activeLesson.title)}</p><strong style="font-size:24px;color:#b18534">+${quizEarned} XP</strong><div style="display:flex;gap:9px;justify-content:center;flex-wrap:wrap;margin-top:15px"><button class="btn btn-primary" data-action="restart-quiz">أعد الاختبار</button><button class="btn btn-light" data-page="lesson">راجع الدرس</button></div></div>`;
  const question = questions[quizIndex];
  const options = Array.isArray(question.options) ? question.options : [];
  return `${renderHeading("اختبر فهمك", `درس: ${escapeHtml(activeLesson.title)} — لوز هيصحح إجابتك حسب المعنى.`)}
    <section class="panel quiz-panel"><div style="display:flex;align-items:center;justify-content:space-between"><span class="pill">السؤال ${quizIndex + 1} من ${questions.length}</span><span class="subtle">${escapeHtml(question.type || "تدريب")}</span></div><div class="quiz-progress"><span style="width:${(quizIndex / questions.length) * 100}%"></span></div>
    <h2 class="quiz-question">${escapeHtml(question.question || "أجب عن السؤال التالي")}</h2>
    <form id="quiz-form">${options.length ? options.map((option, index) => `<label class="answer-option"><input type="radio" name="quiz-answer" value="${escapeHtml(option)}" ${quizAnswer === option ? "checked" : ""} ${quizResult ? "disabled" : ""}><span>${escapeHtml(option)}</span></label>`).join("") : `<textarea class="answer-box" id="quiz-answer" placeholder="اكتب إجابتك هنا بطريقتك..." ${quizResult ? "disabled" : ""}>${escapeHtml(quizAnswer)}</textarea>`}
      ${quizResult ? `<div class="grade-result ${quizResult.verdict === "correct" ? "correct" : quizResult.verdict === "partially_correct" ? "partial" : "wrong"}"><strong>${quizResult.verdict === "correct" ? "إجابة صحيحة! ممتاز 🌟" : quizResult.verdict === "partially_correct" ? "إجابة قريبة من الصح" : quizResult.verdict === "uncertain" ? "الإجابة تحتاج مراجعة" : "خلينا نفهمها مع بعض"}</strong><br>${escapeHtml(quizResult.explanation || "راجع الإجابة النموذجية وجرّب مرة أخرى.")}<br><strong>الإجابة النموذجية:</strong> ${escapeHtml(quizResult.model_answer || question.answer || "راجع الشرح")}</div><button class="btn btn-primary btn-block" type="button" data-action="next-question">${quizIndex + 1 === questions.length ? "عرض النتيجة" : "السؤال التالي ←"}</button>` : `<button class="btn btn-primary btn-block" type="submit" id="grade-button" ${working ? "disabled" : ""}>${working ? "لوز بيراجع إجابتك..." : "قيّم إجابتي مع لوز"}</button>`}</form>
    </section>`;
}
function quizScore() { return state.attempts.slice(0, (activeLesson?.questions || []).length).reduce((sum, item) => sum + (item.score || 0), 0); }
function renderPlanner() {
  const tasks = [...state.tasks].sort((a,b) => String(a.dueDate || "9999").localeCompare(String(b.dueDate || "9999")));
  const pending = tasks.filter((task) => !task.completed);
  const done = tasks.filter((task) => task.completed);
  return `${renderHeading("خطة مذاكرتك", "رتّب أولوياتك وخلي كل مهمة صغيرة تقرّبك من هدفك.", `<button class="btn btn-primary" data-action="add-task">＋ مهمة جديدة</button>`)}
    <div class="planner-layout"><section class="panel"><div class="section-title-row"><div><h2>قائمة المهام</h2><p>${pending.length} متبقية · ${done.length} مكتملة</p></div><span class="pill">${tasks.length} مهمة</span></div>${tasks.length ? `<div class="planner-list">${tasks.map((task) => `<label class="planner-item"><input class="task-check" type="checkbox" data-task-check="${escapeHtml(task.id)}" ${task.completed ? "checked" : ""}><div class="planner-item-main"><strong class="${task.completed ? "task-title done" : ""}">${escapeHtml(task.title)}</strong><small>${escapeHtml(task.subject || "مذاكرة")} · ${formatDate(task.dueDate)}</small></div><span class="pill">${task.completed ? "اكتملت" : "قيد التنفيذ"}</span></label>`).join("")}</div>` : `<div class="empty-note"><strong>لا توجد مهام حتى الآن</strong>أضف أول مهمة، حتى لو كانت مراجعة عشر دقائق.</div>`}</section>
    <aside class="panel" style="background:#f4f7ef"><img src="/loz.webp" alt="لوز" style="width:120px;height:120px;object-fit:contain;display:block;margin:auto"><h3 style="text-align:center;color:#355a40;margin:0">نصيحة لوز</h3><p class="subtle" style="text-align:center">ابدأ بالمهمة الأصغر؛ الإنجاز الأول يجعل بقية اليوم أسهل.</p><button class="btn btn-soft btn-block" data-action="add-task">أضف مهمة الآن</button></aside></div>`;
}
function renderSchedule() {
  const classes = [...state.classes].sort((a,b) => (`${a.date} ${a.time}`).localeCompare(`${b.date} ${b.time}`));
  return `${renderHeading("جدول الحصص", "خلي مواعيد حصصك ومراجعاتك واضحة قدامك.", `<button class="btn btn-primary" data-action="add-class">＋ أضف حصة</button>`)}
    <div class="two-col"><section class="panel"><div class="section-title-row"><div><h2>مواعيدك القادمة</h2><p>مرتبة حسب اليوم والوقت</p></div><span class="pill">${classes.length} حصة</span></div>${classes.length ? `<div class="schedule-list">${classes.map((item) => `<article class="schedule-item"><div class="schedule-time">${formatTime(item.time)}</div><div><strong>${escapeHtml(item.title)}</strong><small>${escapeHtml(item.subject || "حصة") } · ${formatDate(item.date)}</small></div><span class="schedule-symbol">▦</span></article>`).join("")}</div>` : `<div class="empty-note"><strong>جدولك فاضي لسه</strong>أضف مواعيد الحصص حتى لا يفوتك أي درس.</div>`}</section>
    <aside class="panel" style="background:#f5f6ef"><h3 style="margin:0;color:#355a40">نظّم أسبوعك</h3><p class="subtle">حاول تترك وقتًا قصيرًا بعد كل حصة لمراجعة أهم الأفكار.</p><div class="week-dots" style="flex-wrap:wrap">${weekDays().map((day) => `<div class="week-day ${day.current ? "current" : ""}"><i>${day.current ? "•" : "·"}</i><span>${day.name}</span></div>`).join("")}</div><img src="/loz.webp" alt="لوز" style="width:145px;height:145px;object-fit:contain;display:block;margin:16px auto -12px"></aside></div>`;
}

function renderMaps() {
  const withMaps = state.lessons.filter((lesson) => lesson.concept_map && ((lesson.concept_map.branches || []).length || lesson.concept_map.root));
  return `${renderHeading("خرائط المفاهيم", "شوف الدروس كأفكار مترابطة بدل ما تحفظها كنصوص منفصلة.")}
    ${withMaps.length ? `<div class="library-grid">${withMaps.map((lesson) => `<article class="lesson-card" data-open-map="${escapeHtml(lesson.id)}"><div class="lesson-cover">⌘</div><span class="subject-pill">${escapeHtml(lesson.subject || "مادة أخرى")}</span><h3 style="margin-top:10px">${escapeHtml(lesson.concept_map.root || lesson.title)}</h3><p>${(lesson.concept_map.branches || []).length} فروع رئيسية · ${escapeHtml(lesson.title)}</p><div class="lesson-card-foot"><span>افتح الخريطة</span><span class="lesson-arrow">←</span></div></article>`).join("")}</div>` : `<div class="empty-note"><strong>خرائطك هتظهر هنا</strong>حلّل درسًا جديدًا، وسيب لوز يستخرج الأفكار الرئيسية والعلاقات بينها.<br><button class="btn btn-primary btn-small" data-page="scan" style="margin-top:10px">حلّل درسًا</button></div>`}`;
}

function renderProgress() {
  const total = state.attempts.length;
  const correct = state.attempts.filter((item) => item.verdict === "correct").length;
  const accuracy = total ? Math.round(correct / total * 100) : 0;
  const grouped = state.attempts.reduce((groups, attempt) => {
    const topic = attempt.topic || attempt.subject || "موضوع آخر";
    (groups[topic] ||= []).push(Number(attempt.score) || 0);
    return groups;
  }, {});
  const mastery = Object.entries(grouped).map(([topic, scores]) => ({
    topic,
    score: Math.round(scores.reduce((sum, score) => sum + score, 0) / scores.length),
    count: scores.length,
  })).sort((a, b) => b.score - a.score);
  const bars = Array.from({length:7}, (_, index) => {
    const date = new Date(); date.setDate(date.getDate() - (6 - index));
    const key = date.toLocaleDateString("en-CA");
    const count = state.attempts.filter((attempt) => (attempt.created_at || "").slice(0,10) === key).length;
    return { day: new Intl.DateTimeFormat("ar-EG", {weekday:"short"}).format(date), value: Math.max(6, Math.min(100, count * 18)) };
  });
  return `${renderHeading("تقدّمك يصنع الفرق", "تابع رحلتك بالأرقام، واحتفل بكل خطوة حقيقية.")}
    <section class="progress-hero"><div><span class="eyebrow" style="color:#c4ddc5">ملخص رحلتك</span><h2>أنت تتقدم بالممارسة، مش بالكمال.</h2><p>كل محاولة تضيف خبرة، وكل مراجعة تثبّت فهمك.</p></div><div class="progress-ring" style="--progress:${accuracy}%"><div><strong>${accuracy}%</strong><small>دقة الإجابات</small></div></div></section>
    <section class="progress-panels" style="margin-bottom:18px"><article class="progress-stat"><strong>${state.xp}</strong><small>نقاط الخبرة</small></article><article class="progress-stat"><strong>${state.lessons.length}</strong><small>الدروس المحفوظة</small></article><article class="progress-stat"><strong>${total}</strong><small>محاولات الاختبار</small></article><article class="progress-stat"><strong>${correct}</strong><small>إجابات صحيحة</small></article><article class="progress-stat"><strong>${state.streak}</strong><small>أيام متتالية</small></article><article class="progress-stat"><strong>${state.tasks.filter(x=>x.completed).length}</strong><small>مهام مكتملة</small></article></section>
    <div class="two-col"><div class="panel"><div class="section-title-row"><div><h2>نشاط آخر 7 أيام</h2><p>عدد محاولاتك المسجلة يوميًا</p></div><span class="pill">الأسبوع الحالي</span></div><div class="mini-bars">${bars.map((bar) => `<i style="--bar:${bar.value}%" data-day="${escapeHtml(bar.day)}"></i>`).join("")}</div></div>
    <div class="panel"><div class="section-title-row"><div><h2>مستوى إتقان الموضوعات</h2><p>متوسط نتيجة إجاباتك في كل موضوع</p></div></div>${mastery.length ? mastery.slice(0,5).map((item) => `<div style="margin-top:12px"><div class="section-title-row" style="margin-bottom:5px"><strong style="font-size:10px;color:#49634d">${escapeHtml(item.topic)}</strong><span class="subtle">${item.score}% · ${item.count} محاولة</span></div><div class="quiz-progress" style="margin:0"><span style="width:${item.score}%"></span></div></div>`).join("") : `<div class="empty-note">حلّ بعض الأسئلة حتى نحدد الموضوعات التي تتقنها وما يحتاج إلى مراجعة.</div>`}</div></div>`;
}
function renderProfile() {
  if (!user) return `${renderHeading("الملف الشخصي", "سجّل الدخول للوصول إلى ملفك وإنجازاتك.")}<div class="panel center" style="max-width:520px;margin:auto"><img src="/loz.webp" alt="لوز" style="width:130px;height:130px;object-fit:contain"><h2 style="margin:0;color:#315b40">ملفك التعليمي</h2><p class="subtle">سجّل الدخول لمتابعة دروسك وخطتك.</p><button class="btn btn-primary" data-page="login">تسجيل الدخول</button></div>`;
  return `${renderHeading("حسابك الشخصي", "مساحتك وإنجازاتك محفوظة معك أينما ذاكرت.")}
    <section class="panel profile-panel"><div class="profile-cover"><div class="profile-orbit orbit-one"></div><div class="profile-orbit orbit-two"></div><div class="profile-avatar">${escapeHtml(currentName().charAt(0))}</div><span class="profile-status">● حساب نشط</span></div><div class="profile-details"><div><span class="eyebrow">مساحتك التعليمية</span><h2>${escapeHtml(currentName())}</h2><p>${escapeHtml(user.email || "حساب فَهِّم")}</p></div><button class="btn btn-light btn-small" data-page="settings">الإعدادات</button></div><div class="profile-stats"><div class="profile-stat-card"><span>✦</span><strong>${state.xp}</strong><small>نقاط خبرة</small></div><div class="profile-stat-card"><span>◷</span><strong>${state.streak}</strong><small>أيام متتالية</small></div><div class="profile-stat-card"><span>▤</span><strong>${state.lessons.length}</strong><small>دروس محفوظة</small></div></div><div class="profile-account-row"><div class="profile-account-icon">◎</div><div><strong>الحساب مرتبط ببريدك الإلكتروني</strong><small>تُزامن دروسك وإنجازاتك مع حسابك الشخصي.</small></div><span class="pill">موثّق</span></div><button class="btn btn-danger btn-small" data-action="signout" style="margin-top:18px">تسجيل الخروج</button></section>`;
}
function renderSettings() {
  return `${renderHeading("الإعدادات", "تفضيلات العرض والبيانات المحفوظة.")}
    <section class="panel" style="max-width:760px"><div class="setting-row"><div><strong>المظهر الليلي</strong><small>تغيير ألوان واجهة الموقع إلى الوضع الداكن.</small></div><button class="switch ${themeDark ? "on" : ""}" data-action="toggle-theme" aria-label="تبديل الوضع الليلي"></button></div><div class="setting-row"><div><strong>تقليل الحركة</strong><small>يتبع هذا الإعداد تفضيلات جهازك.</small></div><span class="pill">تلقائي</span></div><button class="btn btn-ghost btn-small" data-action="reset-local" style="margin-top:15px">مسح البيانات المحفوظة على هذا الجهاز</button></section>`;
}
function renderLogin() {
  return `<div class="auth-wrap"><div class="auth-art"><span class="auth-seal" aria-hidden="true">ف</span><img src="/loz.webp" alt="لوز، رفيقك في التعلّم"><h2>رحلتك التعليمية تبدأ هنا</h2><p>منصة منظّمة تساعدك على الفهم والمراجعة وتحقيق أهدافك.</p></div><div class="auth-form"><div class="eyebrow">فَهِّم · منصتك التعليمية</div><h1>${authMode === "signin" ? "تسجيل الدخول" : "إنشاء حساب جديد"}</h1><p>${authMode === "signin" ? "أدخل بيانات حسابك لمتابعة دروسك وتقدمك." : "أنشئ حسابك للبدء وحفظ إنجازاتك التعليمية."}</p><form id="auth-form">${authMode === "signup" ? `<div class="field"><label for="auth-name">الاسم الكامل</label><input id="auth-name" name="name" required autocomplete="name" placeholder="اكتب اسمك الكامل"></div>` : ""}<div class="field"><label for="auth-email">البريد الإلكتروني</label><input id="auth-email" type="email" name="email" required autocomplete="email" placeholder="name@example.com"></div><div class="field"><label for="auth-password">كلمة المرور</label><input id="auth-password" type="password" name="password" required minlength="6" autocomplete="${authMode === "signin" ? "current-password" : "new-password"}" placeholder="أدخل كلمة المرور"></div><button class="btn btn-primary btn-block" type="submit" ${working ? "disabled" : ""}>${working ? "جارٍ التحقق…" : authMode === "signin" ? "دخول إلى حسابك" : "إنشاء الحساب"}</button></form><div class="auth-divider">أو</div><button class="btn btn-light btn-block" data-action="google-login">المتابعة باستخدام Google</button><div class="center auth-switch-wrap"><button class="auth-switch" data-action="toggle-auth">${authMode === "signin" ? "ليس لديك حساب؟ إنشاء حساب جديد" : "لديك حساب؟ تسجيل الدخول"}</button></div><p class="field-help auth-note">بعد تسجيل الدخول ستتمكن من الوصول إلى مكتبتك وخطة مذاكرتك المحفوظة.</p></div></div>`;
}

function openModal(title, content) {
  $("#modal-card").innerHTML = `<div class="modal-head"><h2 id="modal-title">${title}</h2><button class="modal-close" data-action="close-modal" aria-label="إغلاق">×</button></div>${content}`;
  $("#modal-backdrop").hidden = false;
}
function closeModal() { $("#modal-backdrop").hidden = true; $("#modal-card").innerHTML = ""; }
function openTaskModal() {
  openModal("مهمة مذاكرة جديدة", `<form id="task-form"><div class="field"><label for="task-title">اسم المهمة</label><input id="task-title" required maxlength="100" placeholder="مثال: مراجعة درس الخلية"></div><div class="field"><label for="task-date">الموعد</label><input id="task-date" type="date" value="${today()}" required></div><button class="btn btn-primary btn-block" type="submit">حفظ المهمة</button></form>`);
}
function openClassModal() {
  openModal("إضافة حصة إلى الجدول", `<form id="class-form"><div class="field"><label for="class-title">اسم الحصة</label><input id="class-title" required maxlength="100" placeholder="مثال: رياضيات"></div><div class="field"><label for="class-subject">المادة</label><input id="class-subject" maxlength="60" placeholder="المادة الدراسية"></div><div class="form-grid"><div class="field"><label for="class-date">التاريخ</label><input id="class-date" type="date" value="${today()}" required></div><div class="field"><label for="class-time">الوقت</label><input id="class-time" type="time" value="16:00" required></div></div><button class="btn btn-primary btn-block" type="submit">حفظ الحصة</button></form>`);
}

function openLoz() {
  const panel = $("#loz-panel");
  panel.hidden = !panel.hidden;
  if (!panel.hidden) {
    $("#loz-chat-input").focus();
    setLozHint("أنا هنا، اسألني براحتك 💚");
  }
}
function addChatLine(content, who = "bot", typing = false, imageUrl = "") {
  const host = $("#loz-messages");
  const line = document.createElement("div");
  line.className = `chat-line ${who} ${typing ? "typing" : ""}`;
  if (imageUrl) {
    const image = document.createElement("img");
    image.className = "chat-image-preview";
    image.src = imageUrl;
    image.alt = "الصورة المرفقة في المحادثة";
    image.addEventListener("load", () => URL.revokeObjectURL(imageUrl), { once: true });
    image.addEventListener("error", () => URL.revokeObjectURL(imageUrl), { once: true });
    line.append(image);
  }
  if (content) {
    const bubble = document.createElement("p");
    bubble.textContent = content;
    line.append(bubble);
  }
  host.append(line);
  host.scrollTop = host.scrollHeight;
  return line;
}
function paintChatAttachment() {
  const preview = $("#loz-attachment-preview");
  if (!preview) return;
  if (!chatImage || !chatImagePreview) { preview.hidden = true; preview.innerHTML = ""; return; }
  preview.hidden = false;
  preview.innerHTML = `<img src="${chatImagePreview}" alt="معاينة الصورة المرفقة"><span>${escapeHtml(chatImage.name || "صورة مرفقة")}</span><button type="button" class="chat-attachment-remove" data-action="clear-chat-image" aria-label="إزالة الصورة">×</button>`;
}
function clearChatAttachment() {
  if (chatImagePreview) URL.revokeObjectURL(chatImagePreview);
  chatImage = null;
  chatImagePreview = "";
  const input = $("#loz-image-input");
  if (input) input.value = "";
  paintChatAttachment();
}
async function sendLozMessage(message) {
  const prompt = String(message || "").trim();
  const file = chatImage;
  if ((!prompt && !file) || chatBusy) return;
  const userPrompt = prompt || "حلّل الصورة المرفقة ووصف محتواها.";
  $("#loz-chat-input").value = "";
  const messageImageUrl = file ? URL.createObjectURL(file) : "";
  addChatLine(userPrompt, "user", false, messageImageUrl);
  clearChatAttachment();
  if (!session?.access_token) {
    addChatLine("أقدر أساعدك في المحادثة الذكية بعد تسجيل الدخول. سجّل حسابك عشان أقدر أحفظ تقدمك وأستخدم مساعد الذكاء الاصطناعي.", "bot");
    return;
  }
  chatBusy = true;
  const typing = addChatLine(file ? "لوز بيشوف الصورة وبيجهز الرد..." : "لوز بيفكر في سؤالك...", "bot", true);
  try {
    const context = activeLesson ? `${activeLesson.title}\n${activeLesson.explanation || activeLesson.summary || ""}` : "لا يوجد درس مفتوح حاليًا. ساعد الطالب في تنظيم المذاكرة والإجابة العامة بلغة بسيطة.";
    let body;
    const headers = { Authorization: `Bearer ${session.access_token}` };
    if (file) {
      const uploadFile = await compressImageForVercel(file);
      body = new FormData();
      body.append("prompt", userPrompt);
      body.append("lang", "ar");
      body.append("context", context);
      body.append("image", uploadFile, uploadFile.name || "chat-image.jpg");
    } else {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify({ question: userPrompt, context });
    }
    const response = await fetch(`${AI_ENDPOINT}?task=chat`, { method: "POST", headers, body });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "تعذر الوصول إلى لوز الآن.");
    typing.remove();
    addChatLine(data.reply || "أنا معاك! جرّب تسألني بطريقة تانية.", "bot");
  } catch (error) {
    typing.remove();
    addChatLine(error.message || "الاتصال بالمساعد غير متاح حاليًا.", "bot");
  } finally { chatBusy = false; }
}

async function requireSession() {
  const { data } = await supabase.auth.getSession();
  session = data.session;
  if (!session?.access_token) {
    setPage("login");
    showNotice("سجّل الدخول أولًا عشان نقدر نحفظ تقدمك ونستخدم خدمات الذكاء الاصطناعي.");
    return false;
  }
  return true;
}
async function ensureProfile(currentUser) {
  const displayName = currentUser.user_metadata?.full_name || currentUser.user_metadata?.name || currentUser.email?.split("@")[0] || "طالب";
  try { await dbUpsert("user_profiles", { id: currentUser.id, display_name: displayName, avatar_url: currentUser.user_metadata?.avatar_url || null }); }
  catch (error) { console.warn("Profile sync:", error.message); }
}
async function loadCloudState() {
  if (!user) return;
  const local = loadLocal();
  let requests;
  try {
    requests = await Promise.all([
      dbSelect("lessons", { select: "*", order: "created_at.desc", limit: "100" }),
      dbSelect("study_tasks", { select: "*", order: "due_date.asc", limit: "100" }),
      dbSelect("class_schedule", { select: "*", order: "class_date.asc", limit: "100" }),
      dbSelect("quiz_attempts", { select: "*", order: "created_at.desc", limit: "300" }),
      dbSelect("user_profiles", { select: "*", id: `eq.${user.id}`, limit: "1" }),
    ]);
  } catch (error) {
    console.warn("Cloud load warning:", error.message);
    state = local;
    showNotice("تعذر تحميل بعض بياناتك الآن. سنعرض النسخة المحفوظة على هذا الجهاز.");
    return;
  }
  const [lessons, tasks, classes, attempts, profileRows] = requests;
  const profile = profileRows?.[0] || null;
  const mapById = (localItems, cloudItems) => [...new Map([...cloudItems, ...localItems].map((item) => [item.id, item])).values()];
  state = {
    ...local,
    lessons: mapById(local.lessons, (lessons || []).map((row) => ({ ...(row.content || {}), id: row.id, title: row.title, subject: row.subject, image_path: row.image_path, created_at: row.created_at }))),
    tasks: mapById(local.tasks, (tasks || []).map((row) => ({ id: row.id, title: row.title, subject: row.subject, dueDate: row.due_date, completed: row.completed }))),
    classes: mapById(local.classes, (classes || []).map((row) => ({ id: row.id, title: row.title, subject: row.subject, date: row.class_date, time: formatTime(row.class_time) }))),
    attempts: mapById(local.attempts, (attempts || []).map((row) => ({ id: row.id, question: row.question_text, subject: row.subject, topic: row.topic, score: row.score, verdict: row.verdict, answer: row.student_answer, explanation: row.explanation, created_at: row.created_at }))),
    xp: profile?.xp ?? local.xp,
    streak: profile?.streak ?? local.streak,
    lastActivityDate: profile?.last_study_date ? String(profile.last_study_date).slice(0,10) : local.lastActivityDate,
    displayName: profile?.display_name || local.displayName || user.user_metadata?.full_name || "طالب",
  };
  saveLocal();
}
async function syncProgress() {
  if (!user) return;
  await dbUpsert("user_profiles", { id: user.id, display_name: state.displayName || currentName(), xp: state.xp, streak: state.streak, last_study_date: state.lastActivityDate || null });
}
async function syncTask(task) {
  if (!user) return;
  await dbUpsert("study_tasks", { id: task.id, user_id: user.id, title: task.title, subject: task.subject || "مذاكرة", due_date: task.dueDate || null, completed: Boolean(task.completed) });
}
async function syncClass(item) {
  if (!user) return;
  await dbUpsert("class_schedule", { id: item.id, user_id: user.id, title: item.title, subject: item.subject || "أخرى", class_date: item.date, class_time: item.time || "12:00" });
}
async function syncLesson(lesson) {
  if (!user) return;
  await dbUpsert("lessons", { id: lesson.id, user_id: user.id, title: lesson.title || "درس جديد", subject: lesson.subject || "أخرى", content: lesson, image_path: lesson.image_path || null });
}
async function syncAttempt(attempt) {
  if (!user) return;
  await dbInsert("quiz_attempts", { id: attempt.id, user_id: user.id, question_id: attempt.question_id || attempt.id, subject: attempt.subject || "أخرى", topic: attempt.topic || null, question_text: attempt.question, student_answer: attempt.answer, verdict: attempt.verdict, score: attempt.score, explanation: attempt.explanation || null });
}
async function persist(message = "") {
  saveLocal();
  try { await syncProgress(); }
  catch (error) { if (user) { console.warn(error); if (message) toast("حُفظ التقدم على الجهاز، لكن تعذرت مزامنته مع الحساب.", "error"); } }
}
function updateActivity() {
  const previous = state.lastActivityDate;
  if (previous === today()) return;
  const yesterday = new Date(); yesterday.setDate(yesterday.getDate() - 1);
  state.streak = previous === yesterday.toLocaleDateString("en-CA") ? (state.streak || 0) + 1 : 1;
  state.lastActivityDate = today();
}

async function compressImageForVercel(file) {
  const targetBytes = 3.75 * 1024 * 1024;
  if (file.size <= targetBytes) return file;

  let bitmap = null;
  let image = null;
  let width = 0;
  let height = 0;
  try {
    if ("createImageBitmap" in window) {
      bitmap = await createImageBitmap(file);
      width = bitmap.width;
      height = bitmap.height;
    } else {
      const objectUrl = URL.createObjectURL(file);
      image = new Image();
      image.src = objectUrl;
      await new Promise((resolve, reject) => {
        image.onload = resolve;
        image.onerror = reject;
      });
      width = image.naturalWidth;
      height = image.naturalHeight;
      URL.revokeObjectURL(objectUrl);
    }

    const maxDimension = 2400;
    let scale = Math.min(1, maxDimension / Math.max(width, height));
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) throw new Error("تعذر تجهيز الصورة للرفع.");

    for (let attempt = 0; attempt < 7; attempt += 1) {
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(bitmap || image, 0, 0, canvas.width, canvas.height);
      const quality = Math.max(0.58, 0.9 - attempt * 0.055);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
      if (!blob) throw new Error("تعذر ضغط الصورة.");
      if (blob.size <= targetBytes) {
        const baseName = (file.name || "lesson").replace(/\.[^.]+$/, "");
        return new File([blob], `${baseName || "lesson"}.jpg`, { type: "image/jpeg", lastModified: Date.now() });
      }
      scale *= 0.84;
    }
    throw new Error("الصورة كبيرة جدًا حتى بعد ضغطها. اختر صورة أصغر أو قص الجزء المطلوب.");
  } catch (error) {
    if (error instanceof Error && error.message.includes("كبيرة جدًا")) throw error;
    if (file.size <= 4 * 1024 * 1024) return file;
    throw new Error("تعذر ضغط الصورة على هذا الجهاز. جرّب صورة JPG أصغر من 4 ميجابايت.");
  } finally {
    bitmap?.close?.();
  }
}

async function analyzeImage(form) {
  if (working) return;
  const selectedSubject = $("#lesson-subject")?.value || "تلقائي";
  const selectedLevel = $("#lesson-level")?.value || "متوازن";
  if (!pickedFile) { showNotice("اختر صورة من الكتاب أولًا.", "error"); return; }
  if (!await requireSession()) return;
  working = true;
  render();
  try {
    const uploadFile = await compressImageForVercel(pickedFile);
    const data = new FormData();
    data.append("image", uploadFile, uploadFile.name || "lesson.jpg");
    data.append("subject", selectedSubject);
    data.append("level", selectedLevel);
    const response = await fetch(`${AI_ENDPOINT}?task=analyze`, { method: "POST", headers: { Authorization: `Bearer ${session.access_token}` }, body: data });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "تعذر تحليل الصورة.");
    const lesson = validateLesson(result.data);
    lesson.id = uid();
    lesson.created_at = new Date().toISOString();
    state.lessons.unshift(lesson);
    activeLesson = lesson;
    lessonTab = "شرح الدرس";
    saveLocal();
    await syncLesson(lesson);
    await persist();
    pickedFile = null;
    if (pickedPreview) URL.revokeObjectURL(pickedPreview);
    pickedPreview = "";
    page = "lesson";
    setLozHint("أحسنت! جهزت لك الدرس والأسئلة 🎉");
    toast("تم تحليل الدرس وحفظه في مكتبتك.");
  } catch (error) {
    showNotice(error.message || "حدث خطأ أثناء التحليل.", "error");
  } finally { working = false; render(); }
}
function validateLesson(data = {}) {
  return {
    title: typeof data.title === "string" && data.title.trim() ? data.title.trim() : "درس جديد",
    subject: typeof data.subject === "string" ? data.subject : "أخرى",
    description: typeof data.description === "string" ? data.description : "",
    image_description: typeof data.image_description === "string" ? data.image_description : "",
    explanation: typeof data.explanation === "string" ? data.explanation : "",
    summary: typeof data.summary === "string" ? data.summary : "",
    key_points: Array.isArray(data.key_points) ? data.key_points.filter((item) => typeof item === "string") : [],
    terms: Array.isArray(data.terms) ? data.terms.filter((item) => item && typeof item.term === "string" && typeof item.definition === "string") : [],
    concept_map: data.concept_map && typeof data.concept_map === "object" ? data.concept_map : { root: "", branches: [] },
    questions: Array.isArray(data.questions) ? data.questions.filter((item) => item && typeof item.question === "string" && typeof item.answer === "string") : [],
  };
}

function openLesson(id) {
  activeLesson = state.lessons.find((lesson) => lesson.id === id) || state.lessons[0] || null;
  lessonTab = "شرح الدرس";
  page = "lesson";
  render();
  window.scrollTo({ top: 0, behavior: "smooth" });
}
function startQuiz() {
  if (!activeLesson && state.lessons.length) activeLesson = state.lessons[0];
  if (!activeLesson) { setPage("scan"); return; }
  quizIndex = 0; quizResult = null; quizAnswer = ""; quizEarned = 0;
  setPage("quiz");
}
function nextQuestion() {
  quizIndex += 1; quizResult = null; quizAnswer = ""; render();
}
async function gradeCurrentAnswer(form) {
  if (working || !activeLesson) return;
  const question = activeLesson.questions?.[quizIndex];
  const selected = $("input[name='quiz-answer']:checked", form)?.value;
  const answer = selected || $("#quiz-answer", form)?.value?.trim() || "";
  if (!answer) { toast("اكتب إجابتك أو اختر إجابة قبل المتابعة.", "error"); return; }
  if (!await requireSession()) return;
  quizAnswer = answer;
  working = true;
  render();
  try {
    const response = await fetch(`${AI_ENDPOINT}?task=grade`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` }, body: JSON.stringify({ question: question.question, answer, expected: question.answer, context: activeLesson.explanation || activeLesson.summary || "" }) });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "تعذر تقييم الإجابة.");
    quizAnswer = answer;
    quizResult = result.data;
    const attempt = { id: uid(), question_id: question.id || String(quizIndex + 1), question: question.question, subject: activeLesson.subject, topic: question.topic || activeLesson.title, score: quizResult.score, verdict: quizResult.verdict, answer, explanation: quizResult.explanation, created_at: new Date().toISOString() };
    state.attempts.unshift(attempt);
    const earned = quizResult.verdict === "correct" ? 10 : quizResult.verdict === "partially_correct" ? 5 : 2;
    quizEarned += earned;
    state.xp += earned;
    updateActivity();
    saveLocal();
    try { await syncAttempt(attempt); await persist(); }
    catch (error) { console.warn(error); toast("سُجلت المحاولة على هذا الجهاز، وتعذرت مزامنتها حاليًا.", "error"); }
    setLozHint(quizResult.verdict === "correct" ? "ممتاز! إجابة قوية 🌟" : "أنت بتتعلم من كل محاولة 💚");
  } catch (error) {
    showNotice(error.message || "تعذر تقييم إجابتك الآن.", "error");
  } finally { working = false; render(); }
}

async function saveTaskFromForm(form) {
  const task = { id: uid(), title: $("#task-title", form).value.trim(), subject: "مذاكرة", dueDate: $("#task-date", form).value, completed: false };
  if (!task.title) return;
  state.tasks.unshift(task); saveLocal(); closeModal(); render();
  try { await syncTask(task); toast("أُضيفت المهمة إلى خطتك."); }
  catch (error) { toast("حُفظت المهمة على الجهاز لكن تعذرت مزامنتها.", "error"); }
  setLozHint("مهمة جديدة! خطوة حلوة في طريقك 👏");
}
async function saveClassFromForm(form) {
  const item = { id: uid(), title: $("#class-title", form).value.trim(), subject: $("#class-subject", form).value.trim() || "أخرى", date: $("#class-date", form).value, time: $("#class-time", form).value };
  if (!item.title || !item.date || !item.time) return;
  state.classes.unshift(item); saveLocal(); closeModal(); render();
  try { await syncClass(item); toast("تم حفظ الحصة في جدولك."); }
  catch { toast("حُفظ الموعد على الجهاز لكن تعذرت مزامنته.", "error"); }
}
async function toggleTask(id, completed) {
  const task = state.tasks.find((item) => item.id === id);
  if (!task) return;
  task.completed = completed;
  if (completed) { state.xp += 3; updateActivity(); }
  saveLocal(); render();
  try { await syncTask(task); await persist(); }
  catch { toast("حُفظ التغيير على الجهاز لكن لم تتم المزامنة.", "error"); }
  if (completed) setLozHint("خلصت مهمة! فخور بيك 💚");
}

async function handleAuth(form) {
  if (working) return;
  const email = $("#auth-email", form).value.trim();
  const password = $("#auth-password", form).value;
  const displayName = $("#auth-name", form)?.value.trim() || "طالب";
  working = true; render();
  try {
    if (authMode === "signup") {
      const { data, error } = await supabase.auth.signUp({ email, password, options: { data: { full_name: displayName } } });
      if (error) throw error;
      if (!data.session) {
        showNotice("أُنشئ الحساب. افتح بريدك الإلكتروني لتأكيد التسجيل، ثم عد إلى الموقع لتسجيل الدخول.");
        authMode = "signin";
      } else toast("مرحبًا بك في فَهِّم.");
    } else {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;
      toast("تم تسجيل الدخول بنجاح.");
    }
  } catch (error) { showNotice(error.message || "تعذر تسجيل الدخول.", "error"); }
  finally { working = false; render(); }
}
async function loginGoogle() {
  const { error } = await supabase.auth.signInWithOAuth({ provider: "google", options: { redirectTo: window.location.origin + window.location.pathname } });
  if (error) showNotice(error.message, "error");
}
async function signOut() {
  const { error } = await supabase.auth.signOut();
  if (error) return toast(error.message, "error");
  user = null; session = null; state = loadLocal(); page = "login"; render(); toast("تم تسجيل الخروج.");
}
async function refreshSession() {
  const { data } = await supabase.auth.getSession();
  session = data.session;
  user = session?.user || null;
  if (user) {
    await ensureProfile(user);
    await loadCloudState();
    if (page === "login") page = "home";
  } else state = loadLocal();
  render();
}

// Event delegation keeps one listener per event, even when views are re-rendered.
document.addEventListener("click", (event) => {
  const pageButton = event.target.closest("[data-page]");
  if (pageButton) { event.preventDefault(); setPage(pageButton.dataset.page); closeSidebar(); return; }
  const openLessonButton = event.target.closest("[data-open-lesson]");
  if (openLessonButton) { openLesson(openLessonButton.dataset.openLesson); return; }
  const openMapButton = event.target.closest("[data-open-map]");
  if (openMapButton) { activeLesson = state.lessons.find((lesson) => lesson.id === openMapButton.dataset.openMap) || null; lessonTab = "خريطة المفاهيم"; setPage("lesson"); return; }
  const lessonTabButton = event.target.closest("[data-lesson-tab]");
  if (lessonTabButton) { lessonTab = lessonTabButton.dataset.lessonTab; render(); return; }
  const chatPrompt = event.target.closest("[data-chat-prompt]");
  if (chatPrompt) { openLoz(); sendLozMessage(chatPrompt.dataset.chatPrompt); return; }
  const actionButton = event.target.closest("[data-action]");
  if (!actionButton) return;
  switch (actionButton.dataset.action) {
    case "open-loz": openLoz(); break;
    case "clear-chat-image": clearChatAttachment(); break;
    case "dismiss-notice": clearNotice(); break;
    case "close-modal": closeModal(); break;
    case "add-task": openTaskModal(); break;
    case "add-class": openClassModal(); break;
    case "start-quiz": startQuiz(); break;
    case "next-question": nextQuestion(); break;
    case "restart-quiz": quizIndex = 0; quizResult = null; quizAnswer = ""; quizEarned = 0; render(); break;
    case "signout": signOut(); break;
    case "google-login": loginGoogle(); break;
    case "toggle-auth": authMode = authMode === "signin" ? "signup" : "signin"; render(); break;
    case "toggle-theme": themeDark = !themeDark; document.body.classList.toggle("dark-mode", themeDark); render(); break;
    case "reset-local": openModal("تأكيد مسح بيانات الجهاز", `<p class="subtle">سيتم مسح البيانات المحفوظة على هذا الجهاز لهذا الحساب.</p><button class="btn btn-danger btn-block" data-action="confirm-reset">مسح النسخة المحلية</button>`); break;
    case "confirm-reset": localStorage.removeItem(storageKey()); state = emptyState(); closeModal(); render(); toast("تم مسح بيانات الجهاز المحلية."); break;
  }
});

document.addEventListener("change", (event) => {
  const chatFileInput = event.target.closest("#loz-image-input");
  if (chatFileInput) {
    const file = chatFileInput.files?.[0] || null;
    if (!file) return;
    if (!file.type.startsWith("image/")) { chatFileInput.value = ""; toast("اختر ملف صورة بصيغة مدعومة.", "error"); return; }
    if (file.size > 12 * 1024 * 1024) { chatFileInput.value = ""; toast("حجم الصورة أكبر من 12 ميجابايت.", "error"); return; }
    if (chatImagePreview) URL.revokeObjectURL(chatImagePreview);
    chatImage = file;
    chatImagePreview = URL.createObjectURL(file);
    paintChatAttachment();
    return;
  }
  const fileInput = event.target.closest("#lesson-image");
  if (fileInput) {
    pickedFile = fileInput.files?.[0] || null;
    if (pickedPreview) URL.revokeObjectURL(pickedPreview);
    pickedPreview = pickedFile ? URL.createObjectURL(pickedFile) : "";
    if (pickedFile && pickedFile.size > 12 * 1024 * 1024) { pickedFile = null; pickedPreview = ""; showNotice("حجم الصورة أكبر من 12 ميجابايت.", "error"); }
    render();
    return;
  }
  const taskCheck = event.target.closest("[data-task-check]");
  if (taskCheck) toggleTask(taskCheck.dataset.taskCheck, taskCheck.checked);
});

document.addEventListener("input", (event) => {
  if (event.target.id === "library-search") {
    currentSearch = event.target.value;
    const cursor = currentSearch.length;
    render();
    const search = $("#library-search");
    search?.focus(); search?.setSelectionRange(cursor, cursor);
  }
  if (event.target.id === "global-search") {
    const value = event.target.value.trim();
    if (value) { currentSearch = value; if (page !== "library") setPage("library"); else render(); }
  }
});

document.addEventListener("submit", (event) => {
  const form = event.target;
  if (!(form instanceof HTMLFormElement)) return;
  event.preventDefault();
  switch (form.id) {
    case "scan-form": analyzeImage(form); break;
    case "auth-form": handleAuth(form); break;
    case "task-form": saveTaskFromForm(form); break;
    case "class-form": saveClassFromForm(form); break;
    case "quiz-form": gradeCurrentAnswer(form); break;
    case "loz-chat-form": sendLozMessage($("#loz-chat-input").value); break;
  }
});

$("#menu-toggle").addEventListener("click", toggleSidebar);
$("#sidebar-backdrop").addEventListener("click", closeSidebar);
$("#loz-trigger").addEventListener("click", openLoz);
$("#loz-close").addEventListener("click", openLoz);
$("#modal-backdrop").addEventListener("click", (event) => { if (event.target.id === "modal-backdrop") closeModal(); });
window.addEventListener("keydown", (event) => { if (event.key === "Escape") { closeModal(); $("#loz-panel").hidden = true; closeSidebar(); } });

async function init() {
  state = loadLocal();
  $("#connection-label").textContent = "خدمات الموقع";
  try {
    await completeOAuthCallback();
    const { data: { session: currentSession } } = await supabase.auth.getSession();
    session = currentSession;
    user = currentSession?.user || null;
    if (user) {
      await ensureProfile(user);
      await loadCloudState();
    }
  } catch (error) { console.warn("Initial load:", error); showNotice(error.message || "تعذر التحقق من جلسة الدخول. حاول تسجيل الدخول مرة أخرى.", "error"); }
  render();
  supabase.auth.onAuthStateChange((_event, nextSession) => {
    session = nextSession;
    user = nextSession?.user || null;
    if (user) {
      queueMicrotask(async () => { await ensureProfile(user); await loadCloudState(); if (page === "login") page = "home"; render(); });
    } else {
      state = loadLocal();
      if (_event === "SIGNED_OUT") page = "login";
      render();
    }
  });
  // تحية لوز تتغير باختلاف الوقت دون إزعاج المستخدم.
  const hour = new Date().getHours();
  setLozHint(hour < 12 ? "صباح النشاط! نبدأ يومنا بخطوة؟" : hour < 18 ? "جاهز ننجز حاجة جديدة؟ 🌿" : "مساء الخير! مراجعة خفيفة تكفي.");
}

init();
