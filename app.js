import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, STT_ENDPOINT, STT_API_KEY } from './config.js';
import { ACHIEVEMENTS, computeStats, isCorrect, lastSevenDays, levelOf, levelProgress, normalizeAnswer, unlockedAchievements, bySubject } from './lib/scoring.js';
import { nawwaSvg, NAWWA_GREETINGS, localAnswer, lessonPrompts } from './lib/character.js';
import { AR, initials, timeAgo, conversationTitle, unreadTotal, validateMessage, validateNote, filterNotes } from './lib/social.js';
import {
  assistantDock, assistantMessages, lessonAssistant, learningPath, questsCard, streakStrip,
  communityCard, notesPage, friendsPage, messagesPage, notificationsPage, bellMenu, welcomePage,
} from './views/social.js';
import { createBody, stageMarkup } from './views/create.js';

const KEY = SUPABASE_PUBLISHABLE_KEY;
const SESSION_KEY = 'sada.session';

const state = {
  session: null,
  profile: null,
  route: { name: 'login', params: {} },
  lessons: [],
  lesson: null,
  draft: { mode: 'image', file: null, text: '' },
  quiz: { index: 0, answers: [], saved: false },
  chat: [],
  attempts: 5,
  publicProfile: null,
  publicProfileId: null,
  analyticsRange: 7,
  calendarOffset: 0,
  hearts: 5,
  gems: 0,
  plan: 'free',
  unlimited: false,
  gemCost: null,
  pendingLesson: null,
  // المجتمع
  notes: [],
  noteDraft: null,
  noteQuery: '',
  noteTag: '',
  friends: { list: [], incoming: [], outgoing: [] },
  friendTab: 'friends',
  friendQuery: '',
  friendResults: [],
  friendSearched: false,
  conversations: [],
  activeConv: null,
  messages: [],
  notifications: [],
  notifOpen: false,
  notifFilter: 'all',
  badges: { friends: 0, requests: 0, messages: 0, notifications: 0 },
  socialError: '',
  socialLoaded: false,
  assistant: { open: false, messages: [], busy: false, mood: 'idle' },
  onboarding: { step: 0, goal: 3, interests: [] },
  shareLink: '',
  searchQuery: '',
  pollTimer: null,
};

const WHATSAPP = '201032548312';
const PRICES = { month: 100, year: 1000 };

const $ = (sel, root = document) => root.querySelector(sel);
const app = () => document.getElementById('app');

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function fmtDate(value) {
  try { return new Intl.DateTimeFormat('ar-EG', { day: 'numeric', month: 'long' }).format(new Date(value)); }
  catch { return ''; }
}

function fmtClock(seconds) {
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}

async function jsonFetch(url, options = {}) {
  const response = await fetch(url, options);
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error(payload?.error || payload?.msg || payload?.message || `خطأ ${response.status}`);
  return payload;
}

/* ------------------------------- المصادقة -------------------------------- */

function saveSession(session) {
  state.session = session;
  if (session) localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  else localStorage.removeItem(SESSION_KEY);
}

function readSession() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed?.access_token ? parsed : null;
  } catch { return null; }
}

const authRequest = (path, body) => jsonFetch(`${SUPABASE_URL}/auth/v1${path}`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', apikey: KEY },
  body: JSON.stringify(body),
});

async function signIn(email, password) {
  const data = await authRequest('/token?grant_type=password', { email, password });
  saveSession({ access_token: data.access_token, refresh_token: data.refresh_token, user: data.user, expires_at: Date.now() + (data.expires_in || 3600) * 1000 });
}

async function signUp(email, password, displayName) {
  const data = await authRequest('/signup', { email, password, data: { display_name: displayName } });
  if (data?.access_token) {
    saveSession({ access_token: data.access_token, refresh_token: data.refresh_token, user: data.user, expires_at: Date.now() + (data.expires_in || 3600) * 1000 });
    return true;
  }
  return false;
}

function googleSignIn() {
  const redirect = `${location.origin}/auth/callback`;
  location.href = `${SUPABASE_URL}/auth/v1/authorize?provider=google&redirect_to=${encodeURIComponent(redirect)}`;
}

function readHashSession() {
  if (!location.hash || location.hash.length < 10) return false;
  const params = new URLSearchParams(location.hash.slice(1));
  const access = params.get('access_token');
  if (!access) return false;
  const expiresIn = Number(params.get('expires_in') || 3600);
  saveSession({
    access_token: access,
    refresh_token: params.get('refresh_token') || '',
    expires_at: Date.now() + expiresIn * 1000,
    user: null,
  });
  history.replaceState({}, '', '/');
  return true;
}

async function refreshSession() {
  const refresh = state.session?.refresh_token;
  if (!refresh) return false;
  try {
    const data = await authRequest('/token?grant_type=refresh_token', { refresh_token: refresh });
    saveSession({ ...state.session, access_token: data.access_token, refresh_token: data.refresh_token || refresh, expires_at: Date.now() + (data.expires_in || 3600) * 1000 });
    return true;
  } catch { return false; }
}

async function token() {
  if (!state.session) return null;
  if (Date.now() > (state.session.expires_at || 0) - 60000) {
    const ok = await refreshSession();
    if (!ok) return null;
  }
  return state.session.access_token;
}

async function rest(path, options = {}, retry = true) {
  const jwt = await token();
  if (!jwt) { go('login'); throw new Error('انتهت الجلسة. سجّل الدخول من جديد.'); }
  const response = await fetch(`${SUPABASE_URL}/rest/v1${path}`, {
    ...options,
    headers: { apikey: KEY, Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json', ...(options.headers || {}) },
  });
  if (response.status === 401 && retry) {
    if (await refreshSession()) return rest(path, options, false);
    saveSession(null); go('login');
    throw new Error('انتهت الجلسة. سجّل الدخول من جديد.');
  }
  if (response.status === 204) return null;
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error(payload?.message || payload?.hint || `خطأ ${response.status}`);
  return payload;
}

async function loadWallet() {
  try {
    const rows = await rest('/rpc/sada_me', { method: 'POST', body: '{}' });
    const me = Array.isArray(rows) ? rows[0] : rows;
    if (me) {
      state.hearts = Number(me.hearts ?? state.hearts);
      state.gems = Number(me.gems ?? state.gems);
      state.plan = me.plan || state.plan;
      state.unlimited = Boolean(me.unlimited);
    }
  } catch { /* لو SQL لسه ما اتشغّلش */ }
  return state;
}

async function loadProfile() {
  if (state.session && !state.session.user) {
    const jwt = state.session.access_token;
    const me = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: KEY, Authorization: `Bearer ${jwt}` } })
      .then((r) => (r.ok ? r.json() : null)).catch(() => null);
    if (me?.id) { state.session.user = me; saveSession(state.session); }
  }
  const user = state.session?.user;
  if (!user) return null;
  const rows = await rest(`/sada_profiles?id=eq.${user.id}&select=*`);
  if (rows?.length) { state.profile = rows[0]; await loadWallet(); return state.profile; }
  const created = await rest('/sada_profiles', {
    method: 'POST',
    headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ id: user.id, display_name: user.user_metadata?.display_name || (user.email || '').split('@')[0] || 'طالب' }),
  });
  state.profile = Array.isArray(created) ? created[0] : created;
  return state.profile;
}

async function signOut() {
  const jwt = state.session?.access_token;
  if (jwt) fetch(`${SUPABASE_URL}/auth/v1/logout`, { method: 'POST', headers: { apikey: KEY, Authorization: `Bearer ${jwt}` } }).catch(() => {});
  saveSession(null);
  state.profile = null;
  state.lessons = [];
  go('login');
}

/* -------------------------------- التوجيه -------------------------------- */

function go(name, params = {}) {
  state.route = { name, params };
  const path = name === 'login' ? '/login'
    : name === 'signup' ? '/signup'
    : name === 'home' ? '/'
    : name === 'user' ? `/u/${params.id}`
    : `/${name}${params.id ? '/' + params.id : ''}`;
  history.pushState({ name, params }, '', path);
  render();
}

function routeFromPath() {
  const parts = location.pathname.split('/').filter(Boolean);
  if (!parts.length) return { name: 'home', params: {} };
  if (parts[0] === 'lesson' && parts[1]) return { name: 'lesson', params: { id: parts[1] } };
  if (parts[0] === 'u' && parts[1]) return { name: 'user', params: { id: parts[1] } };
  if (['login', 'signup', 'welcome', 'new', 'library', 'profile', 'leaderboard', 'progress', 'schedule', 'notes', 'friends', 'messages', 'notifications'].includes(parts[0])) return { name: parts[0], params: {} };
  return { name: 'home', params: {} };
}

/* --------------------------------- العرض --------------------------------- */

const UI_ICONS = {
  home: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3.5 10 8.5-7 8.5 7v10a1 1 0 0 1-1 1h-5v-6h-5v6h-5a1 1 0 0 1-1-1z"/></svg>',
  new: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
  library: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4.5h11.5A2.5 2.5 0 0 1 19 7v13H7a2 2 0 0 1-2-2z"/><path d="M5 17.5A2.5 2.5 0 0 1 7.5 15H19M9 8h6M9 11h6"/></svg>',
  leaderboard: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 4h8v4a4 4 0 0 1-8 0zM12 12v5M8 21h8M9 17h6"/><path d="M8 6H4v2a4 4 0 0 0 4 4M16 6h4v2a4 4 0 0 1-4 4"/></svg>',
  progress: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 19V5M4 19h16"/><path d="m7 15 4-4 3 2 5-7"/></svg>',
  schedule: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="16" rx="2"/><path d="M7.5 3v4M16.5 3v4M3.5 9.5h17M8 13h2M14 13h2M8 17h2"/></svg>',
  profile: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="3.5"/><path d="M4.5 20a7.5 7.5 0 0 1 15 0"/></svg>',
  notes: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3.5h9.5L20 8v12.5H6z"/><path d="M15 3.5V8h4.5M9 12h6M9 15.5h6M9 19h3.5"/></svg>',
  friends: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8.5" r="3.2"/><path d="M3 20a6 6 0 0 1 12 0"/><path d="M16.5 6.2a3 3 0 0 1 0 5.6M18 20a5.4 5.4 0 0 0-2-4.2"/></svg>',
  messages: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5.5h16v11H9l-5 4z"/><path d="M8 10h8M8 13h5"/></svg>',
  notifications: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 16.5V11a6 6 0 1 0-12 0v5.5L4 19h16z"/><path d="M10 21.5h4"/></svg>',
};

const ICON_HEART = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20s-7.5-4.6-7.5-9.4A4.1 4.1 0 0 1 12 7.6a4.1 4.1 0 0 1 7.5 3C19.5 15.4 12 20 12 20z" fill="currentColor"/></svg>';
const ICON_GEM = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4h12l3 5-9 11L3 9z" fill="currentColor" opacity=".9"/></svg>';

const NAV_GROUPS = [
  { label: 'مساحة التعلّم', items: [
    { id: 'home', label: 'الرئيسية', icon: UI_ICONS.home },
    { id: 'new', label: 'درس جديد', icon: UI_ICONS.new },
    { id: 'library', label: 'دروسي', icon: UI_ICONS.library },
    { id: 'notes', label: 'ملاحظاتي', icon: UI_ICONS.notes },
    { id: 'progress', label: 'تقدمي', icon: UI_ICONS.progress },
    { id: 'schedule', label: 'جدولي', icon: UI_ICONS.schedule },
  ] },
  { label: 'المجتمع', items: [
    { id: 'friends', label: 'الأصدقاء', icon: UI_ICONS.friends },
    { id: 'messages', label: 'المحادثات', icon: UI_ICONS.messages },
    { id: 'notifications', label: 'الإشعارات', icon: UI_ICONS.notifications },
  ] },
  { label: 'لوحة الشرف', items: [
    { id: 'leaderboard', label: 'التصنيف', icon: UI_ICONS.leaderboard },
    { id: 'profile', label: 'حسابي', icon: UI_ICONS.profile },
  ] },
];

const NAV = NAV_GROUPS.flatMap((group) => group.items);

const TABBAR = [
  { id: 'home', label: 'الرئيسية', icon: UI_ICONS.home },
  { id: 'library', label: 'دروسي', icon: UI_ICONS.library },
  { id: 'messages', label: 'المحادثات', icon: UI_ICONS.messages },
  { id: 'progress', label: 'تقدمي', icon: UI_ICONS.progress },
  { id: 'profile', label: 'حسابي', icon: UI_ICONS.profile },
];

function shell(active, title, content) {
  const name = state.profile?.display_name || 'طالب';
  const initial = (name.trim().charAt(0) || 'ط');
  const badges = state.badges || {};
  const badgeFor = (id) => {
    const value = id === 'friends' ? badges.requests : id === 'messages' ? badges.messages : 0;
    return value ? `<span class="nav-badge">${AR(value)}</span>` : '';
  };
  const unreadNotifs = Number(badges.notifications) || 0;
  return `
  <div class="app-shell">
    <aside class="sidebar">
      <div class="brand-row">
        <img class="brand__mark" src="/assets/logo-v4.svg" alt="">
        <div><div class="brand-name">مِداد</div><div class="brand-caption">منصّة الدراسة</div></div>
      </div>
      ${NAV_GROUPS.map((group) => `
      <div class="nav-label">${group.label}</div>
      <nav class="nav-list">
        ${group.items.map((n) => `<button class="nav-link ${n.id === active ? 'active' : ''}" data-go="${n.id}"><span class="nav-ico">${n.icon}</span><span class="nav-text">${n.label}</span>${badgeFor(n.id)}</button>`).join('')}
      </nav>`).join('')}
      <div class="sidebar-spacer"></div>
      <div class="upgrade-card">
        <div class="upgrade-icon">${state.plan === 'pro' ? '👑' : '✦'}</div>
        <strong>${state.plan === 'pro' ? 'نسخة برو' : 'قلوب وجواهر'}</strong>
        <p>${state.plan === 'pro'
          ? (state.unlimited ? 'بلا أي حدود، ولا خصم للجواهر.' : 'برو مفعّل على حسابك.')
          : `المتبقي <span id="hearts-left">${state.hearts}</span> قلوب اليوم · <span id="gems-left">${state.gems}</span> جوهرة`}</p>
        <div class="upgrade-bar"><span style="width:${Math.max(8, Math.min(100, state.hearts * 20))}%"></span></div>
        ${state.plan === 'pro' ? '' : '<button class="upgrade-cta" data-action="open-pro">افتح برو بلا حدود</button>'}
      </div>
      <div class="sidebar-profile">
        ${avatarMarkup('', initial)}
        <div>
          <div class="profile-name">${esc(name)}</div>
          <div class="profile-role">${state.profile?.role === 'developer' ? 'مطوّر' : 'طالب'}</div>
        </div>
      </div>
    </aside>
    <main class="main-area">
      <div class="topbar">
        <div class="breadcrumb">مِداد / <strong>${esc(title)}</strong></div>
        <div class="top-actions">
          <div class="wallet">
            <span class="wallet-chip wallet-chip--hearts" title="قلوب اليوم"><span class="wallet-ico">${ICON_HEART}</span> <b>${state.hearts}</b><i>/5</i></span>
            <span class="wallet-chip wallet-chip--gems" title="جواهرك"><span class="wallet-ico">${ICON_GEM}</span> <b>${state.gems}</b></span>
            ${state.plan === 'pro' ? '<span class="wallet-chip wallet-chip--pro">برو</span>' : ''}
          </div>
          <label class="search-box"><span aria-hidden="true">⌕</span><input id="global-search" placeholder="ابحث في دروسك…" aria-label="بحث في الدروس" value="${esc(state.searchQuery || '')}"></label>
          <div class="bell-wrap">
            <button class="icon-button bell-btn" data-action="toggle-bell" aria-label="الإشعارات">${UI_ICONS.notifications}${unreadNotifs ? `<span class="bell-dot">${AR(Math.min(unreadNotifs, 99))}</span>` : ''}</button>
            ${bellMenu(state)}
          </div>
          <button class="icon-button" data-action="toggle-theme" aria-label="تبديل الثيم">◐</button>
          <button class="avatar top-avatar ${state.profile?.avatar_url ? 'avatar--photo' : ''}" data-go="profile" aria-label="فتح الحساب الشخصي">${state.profile?.avatar_url ? `<img src="${esc(state.profile.avatar_url)}" alt="">` : esc(initial)}</button>
        </div>
      </div>
      ${content}
      <footer class="site-foot"><span class="site-foot__mark"></span><span>مِداد · منصّة الدراسة</span><span class="site-foot__sep">·</span><span>كل الأرقام محسوبة من دروسك</span></footer>
    </main>
  </div>
  <nav class="tabbar">
    ${TABBAR.map((n) => `<button class="${n.id === active ? 'active' : ''}" data-go="${n.id}"><span class="t-ico">${n.icon}</span><span>${n.label}</span></button>`).join('')}
  </nav>
  ${assistantDock(state)}`;
}

const sadiWidget = () => '';

const authShell = (inner) => `
  <div class="auth">
    <div class="auth__form-wrap"><div class="auth__form">${inner}</div></div>
    <div class="auth__aside">
      <div class="auth__aside-inner">
        <div class="auth__nawwa">${nawwaSvg({ size: 186, mood: 'wave' })}</div>
        <button class="auth__ask" data-action="toggle-assistant">تحدّث مع نُوّة الآن ←</button>
        <div class="auth__aside-copy">
          <strong>مِداد · منصّة الدراسة</strong>
          <p>صوِّر صفحةً من درسك أو سجّل شرحك بصوتك، ويأتيك شرحٌ وافٍ وأسئلةٌ تقيس فهمك.</p>
          <ul>
            <li>شرحٌ مبنيّ على محتوى درسك</li>
            <li>أسئلة تقيس الفهم لا الحفظ</li>
            <li>سجلّ تقدّم يحفظ كل نتيجة</li>
          </ul>
        </div>
      </div>
    </div>
  </div>`;

const loginPage = () => authShell(`
  <div class="brand-row" style="margin-bottom:22px;padding:0">
    <img class="brand__mark" src="/assets/logo-v4.svg" alt="">
    <div><div class="brand-name" style="color:var(--ink)">مِداد</div><div class="brand-caption" style="color:var(--muted)">منصّة الدراسة</div></div>
  </div>
  <h1 class="auth__title">مرحبًا بعودتك</h1>
  <p class="auth__sub">صوِّر درسك أو سجّل شرحك، وعُد بشرح أوضح وأسئلة تقيس فهمك.</p>
  <div id="auth-error"></div>
  <form id="login-form">
    <div class="field"><label for="email">البريد الإلكتروني</label>
      <input class="input" id="email" type="email" autocomplete="email" required placeholder="name@example.com"></div>
    <div class="field"><label for="password">كلمة المرور</label>
      <input class="input" id="password" type="password" autocomplete="current-password" required minlength="6" placeholder="••••••••"></div>
    <button class="btn btn--block" type="submit">تسجيل الدخول</button>
  </form>
  <div class="divider">أو</div>
  <button class="google-btn" type="button" data-action="google-signin">
    <svg width="17" height="17" viewBox="0 0 48 48" aria-hidden="true"><path fill="#6EC8A0" d="M45.1 24.5c0-1.6-.1-2.8-.4-4H24v7.3h12.1c-.2 2-1.5 5-4.4 7l6.7 5.2c4-3.7 6.7-9.1 6.7-15.5z"/><path fill="#34A874" d="M24 46c6.2 0 11.4-2 15.2-5.6l-6.7-5.2c-1.8 1.3-4.3 2.2-8.5 2.2-5.8 0-10.7-3.8-12.4-9l-7 5.4C8.4 41 15.5 46 24 46z"/><path fill="#FBBC05" d="M11.6 28.4c-.5-1.4-.7-2.9-.7-4.4s.3-3 .7-4.4l-7-5.4C3.6 17 3 20.4 3 24s.6 7 2.6 9.8l7-5.4z"/><path fill="#EA4335" d="M24 10.6c3.3 0 6.2 1.1 8.5 3.3l6-6C34.4 4.1 29.2 2 24 2 15.5 2 8.4 7 5.6 14.2l7 5.4c1.7-5.2 6.6-9 11.4-9z"/></svg>
    الدخول بحساب Google
  </button>

  <p class="small muted" style="margin-top:16px">ليس لديك حساب؟ <a href="#" data-go="signup">أنشئ حسابًا</a></p>`) + sadiWidget();

const signupPage = () => authShell(`
  <div class="brand-row" style="margin-bottom:22px;padding:0">
    <img class="brand__mark" src="/assets/logo-v4.svg" alt="">
    <div><div class="brand-name" style="color:var(--ink)">مِداد</div><div class="brand-caption" style="color:var(--muted)">منصّة الدراسة</div></div>
  </div>
  <h1 class="auth__title">أنشئ حسابك</h1>
  <p class="auth__sub">دقيقة واحدة وتبدأ رحلتك.</p>
  <div id="auth-error"></div>
  <form id="signup-form">
    <div class="field"><label for="name">الاسم</label>
      <input class="input" id="name" type="text" autocomplete="name" required placeholder="اسمك"></div>
    <div class="field"><label for="email">البريد الإلكتروني</label>
      <input class="input" id="email" type="email" autocomplete="email" required placeholder="name@example.com"></div>
    <div class="field"><label for="password">كلمة المرور</label>
      <input class="input" id="password" type="password" autocomplete="new-password" required minlength="6" placeholder="٦ أحرف على الأقل"></div>
    <button class="btn btn--block" type="submit">إنشاء الحساب</button>
  </form>
  <div class="divider">أو</div>
  <button class="google-btn" type="button" data-action="google-signin">
    <svg width="17" height="17" viewBox="0 0 48 48" aria-hidden="true"><path fill="#6EC8A0" d="M45.1 24.5c0-1.6-.1-2.8-.4-4H24v7.3h12.1c-.2 2-1.5 5-4.4 7l6.7 5.2c4-3.7 6.7-9.1 6.7-15.5z"/><path fill="#34A874" d="M24 46c6.2 0 11.4-2 15.2-5.6l-6.7-5.2c-1.8 1.3-4.3 2.2-8.5 2.2-5.8 0-10.7-3.8-12.4-9l-7 5.4C8.4 41 15.5 46 24 46z"/><path fill="#FBBC05" d="M11.6 28.4c-.5-1.4-.7-2.9-.7-4.4s.3-3 .7-4.4l-7-5.4C3.6 17 3 20.4 3 24s.6 7 2.6 9.8l7-5.4z"/><path fill="#EA4335" d="M24 10.6c3.3 0 6.2 1.1 8.5 3.3l6-6C34.4 4.1 29.2 2 24 2 15.5 2 8.4 7 5.6 14.2l7 5.4c1.7-5.2 6.6-9 11.4-9z"/></svg>
    الدخول بحساب Google
  </button>

  <p class="small muted" style="margin-top:16px">لديك حساب بالفعل؟ <a href="#" data-go="login">سجّل الدخول</a></p>`) + sadiWidget();

function lessonsList(items) {
  if (!items?.length) return `<div class="empty">لا توجد دروس بعد. ابدأ بدرسك الأول.</div>`;
  return items.map((lesson) => `
    <div class="row-item" data-go="lesson" data-id="${esc(lesson.id)}">
      <div class="row-symbol">▤</div>
      <div>
        <div class="row-title">${esc(lesson.title || 'درس بلا عنوان')}</div>
        <div class="row-meta">${esc(lesson.subject || 'عام')}، ${fmtDate(lesson.created_at)}</div>
      </div>
      <div class="row-end">
        ${lesson.score != null
          ? `<span class="badge ${lesson.score >= 70 ? '' : 'orange'}">${esc(lesson.score)}%</span>`
          : `<span class="badge muted">لم يُقيَّم</span>`}
      </div>
    </div>`).join('');
}

function clampNumber(value, min = 0, max = 100) {
  return Math.max(min, Math.min(max, Number(value) || 0));
}

function activitySeries(days = 7) {
  const out = [];
  const now = new Date();
  for (let i = days - 1; i >= 0; i -= 1) {
    const date = new Date(now);
    date.setUTCHours(12, 0, 0, 0);
    date.setUTCDate(date.getUTCDate() - i);
    const key = date.toISOString().slice(0, 10);
    const lessons = state.lessons.filter((lesson) => String(lesson.created_at || '').slice(0, 10) === key);
    const scored = lessons.filter((lesson) => lesson.score != null);
    out.push({
      key,
      count: lessons.length,
      avg: scored.length ? Math.round(scored.reduce((sum, lesson) => sum + Number(lesson.score), 0) / scored.length) : null,
      label: new Intl.DateTimeFormat('ar-EG', days <= 7 ? { weekday: 'short' } : { day: 'numeric', month: 'numeric' }).format(date),
    });
  }
  return out;
}

function scoreSeries(limit = 12) {
  return state.lessons
    .filter((lesson) => lesson.score != null)
    .slice()
    .sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || '')))
    .slice(-limit)
    .map((lesson) => ({
      label: new Intl.DateTimeFormat('ar-EG', { day: 'numeric', month: 'short' }).format(new Date(lesson.created_at)),
      value: clampNumber(lesson.score),
      title: lesson.title || 'درس',
    }));
}

function svgLineChart(items, options = {}) {
  const width = 720;
  const height = 238;
  const pad = { top: 18, right: 22, bottom: 40, left: 58 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const values = items.map((item) => Number(item.value)).filter(Number.isFinite);
  const max = Math.max(1, Number(options.max) || Math.ceil(Math.max(1, ...values) * 1.18));
  const x = (index) => pad.left + (items.length <= 1 ? plotW / 2 : (index / (items.length - 1)) * plotW);
  const y = (value) => pad.top + plotH - (clampNumber(value, 0, max) / max) * plotH;
  const points = items.map((item, index) => ({ ...item, px: x(index), py: y(item.value), valid: Number.isFinite(Number(item.value)) }));
  const valid = points.filter((point) => point.valid);
  let line = '';
  valid.forEach((point, index) => { line += `${index ? ' L' : 'M'} ${point.px.toFixed(1)} ${point.py.toFixed(1)}`; });
  const area = valid.length ? `${line} L ${valid[valid.length - 1].px.toFixed(1)} ${(pad.top + plotH).toFixed(1)} L ${valid[0].px.toFixed(1)} ${(pad.top + plotH).toFixed(1)} Z` : '';
  const grid = [0, .5, 1].map((ratio) => {
    const gy = pad.top + plotH * ratio;
    const label = Math.round(max * (1 - ratio));
    return `<g><line x1="${pad.left}" y1="${gy}" x2="${width - pad.right}" y2="${gy}" class="chart-grid-line"/><text x="${pad.left - 10}" y="${gy + 4}" text-anchor="end" class="chart-axis-label">${label}</text></g>`;
  }).join('');
  const labelStep = Math.max(1, Math.ceil(items.length / 6));
  const labels = items.map((item, index) => index % labelStep === 0 || index === items.length - 1
    ? `<text x="${x(index)}" y="${height - 9}" text-anchor="middle" class="chart-axis-label">${esc(item.label)}</text>` : '').join('');
  const dots = valid.map((point) => `<circle cx="${point.px}" cy="${point.py}" r="4.3" class="chart-point"><title>${esc(point.title || point.label)}: ${esc(point.value)}</title></circle>`).join('');
  return `<svg class="chart-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(options.label || 'رسم بياني للبيانات')}">
    <defs><linearGradient id="chartAreaFill" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stop-color="var(--chart-line)" stop-opacity=".22"/><stop offset="100%" stop-color="var(--chart-line)" stop-opacity="0"/></linearGradient></defs>
    ${grid}${area ? `<path d="${area}" class="chart-area"/>` : ''}${line ? `<path d="${line}" class="chart-line"/>` : ''}${dots}${labels}
  </svg>`;
}

function donutMarkup(value, main, sub, tone = 'green', size = 'normal') {
  const pct = clampNumber(value);
  return `<div class="donut donut--${tone} donut--${size}" style="--donut-value:${pct}"><div class="donut__center"><strong>${esc(main)}</strong><span>${esc(sub)}</span></div></div>`;
}

function subjectCards(items = bySubject(state.lessons).slice(0, 4)) {
  if (!items.length) return `<div class="empty compact-empty">ابدأ بحفظ أول درس، وستظهر مقارنة المواد هنا.</div>`;
  const tones = ['green', 'orange', 'blue', 'gold'];
  return `<div class="subject-card-grid">${items.map((item, index) => {
    const scored = state.lessons.some((lesson) => (lesson.subject || 'عام') === item.name && lesson.score != null);
    return `<article class="subject-card">
      ${donutMarkup(item.avg, `${item.avg}%`, 'المتوسط', tones[index % tones.length], 'small')}
      <div class="subject-card__info"><strong>${esc(item.name)}</strong><span>${item.n} ${item.n === 1 ? 'درس' : 'دروس'}</span><small>${scored ? 'نتائج الاختبارات المحفوظة' : 'لم يُسجّل تقييم بعد'}</small></div>
    </article>`;
  }).join('')}</div>`;
}

function lessonsTable(items, limit = 6) {
  if (!items?.length) return `<div class="empty">لا توجد دروس محفوظة حتى الآن. ابدأ بإضافة درسك الأول.</div>`;
  return `<div class="data-table-wrap"><table class="data-table">
    <thead><tr><th>الدرس</th><th>المادة</th><th>تاريخ الإضافة</th><th>النتيجة</th></tr></thead>
    <tbody>${items.slice(0, limit).map((lesson) => `<tr data-go="lesson" data-id="${esc(lesson.id)}" tabindex="0">
      <td><div class="table-title"><span class="table-file-icon">▤</span><strong>${esc(lesson.title || 'درس بلا عنوان')}</strong></div></td>
      <td><span class="table-subject">${esc(lesson.subject || 'عام')}</span></td>
      <td>${esc(fmtDate(lesson.created_at))}</td>
      <td>${lesson.score != null ? `<span class="score-pill ${lesson.score >= 70 ? 'is-good' : 'is-low'}">${esc(lesson.score)}%</span>` : '<span class="table-pending">بانتظار الاختبار</span>'}</td>
    </tr>`).join('')}</tbody>
  </table></div>`;
}

function calendarMonthMarkup(slots, offset = 0) {
  const base = new Date();
  base.setDate(1);
  base.setMonth(base.getMonth() + offset);
  const year = base.getFullYear();
  const month = base.getMonth();
  const monthName = new Intl.DateTimeFormat('ar-EG', { month: 'long', year: 'numeric' }).format(base);
  const firstDay = new Date(year, month, 1).getDay();
  const totalDays = new Date(year, month + 1, 0).getDate();
  const today = new Date();
  const cells = [];
  for (let i = 0; i < firstDay; i += 1) cells.push('<div class="calendar-cell calendar-cell--blank" aria-hidden="true"></div>');
  for (let day = 1; day <= totalDays; day += 1) {
    const date = new Date(year, month, day);
    const daySlots = slots.filter((slot) => Number(slot.day) === date.getDay()).sort((a, b) => String(a.start_time).localeCompare(String(b.start_time)));
    const current = date.toDateString() === today.toDateString();
    cells.push(`<div class="calendar-cell ${current ? 'is-today' : ''} ${daySlots.length ? 'has-events' : ''}">
      <span class="calendar-date">${day}</span>
      ${daySlots.length ? `<div class="calendar-dots">${daySlots.slice(0, 3).map((slot) => `<button class="calendar-event ${slot.done ? 'is-done' : ''}" data-action="toggle-slot" data-id="${esc(slot.id)}" title="${esc(slot.title)} · ${esc(String(slot.start_time || '').slice(0, 5))}"><i></i><span>${esc(slot.title)}</span></button>`).join('')}${daySlots.length > 3 ? `<small>+${daySlots.length - 3}</small>` : ''}</div>` : ''}
    </div>`);
  }
  return `<section class="panel calendar-panel">
    <div class="calendar-top"><div><span class="eyebrow">المخطط الشهري</span><h2>${esc(monthName)}</h2><p>حصصك الأسبوعية تظهر تلقائيًا في أيامها.</p></div>
      <div class="calendar-controls"><button class="icon-button" data-calendar="-1" aria-label="الشهر السابق">‹</button><button class="icon-button" data-calendar="1" aria-label="الشهر التالي">›</button></div></div>
    <div class="calendar-weekdays">${DAY_NAMES.map((day) => `<span>${day.slice(0, 2)}</span>`).join('')}</div>
    <div class="calendar-grid">${cells.join('')}</div>
  </section>`;
}

function homePage() {
  const name = state.profile?.display_name || 'طالب';
  const stats = statsOf();
  const best = state.lessons.filter((lesson) => lesson.score != null).sort((a, b) => Number(b.score) - Number(a.score))[0];
  const today = new Intl.DateTimeFormat('ar-EG', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());
  const goal = Number(state.profile?.daily_goal) || 3;
  const activity = activitySeries(state.analyticsRange || 7);
  const scoreHistory = scoreSeries(10);
  const todayCount = activity[activity.length - 1]?.count || 0;
  const goalPct = Math.min(100, Math.round((todayCount / goal) * 100));
  const profileLevel = levelOf(stats.xp);
  const scoreTone = stats.avg >= 80 ? 'green' : stats.avg >= 60 ? 'orange' : 'blue';

  return shell('home', 'الرئيسية', `
    <div class="page-intro dashboard-intro">
      <div><span class="eyebrow">مساحة التعلّم الخاصة بك</span><h1>صباح المعرفة، ${esc(name)}</h1><p class="intro-subtitle">هذه لمحة عن رحلتك الدراسية وما أنجزته حتى الآن.</p></div>
      <div class="intro-actions"><div class="date-chip">${esc(today)}</div><button class="primary-button" data-go="new">＋ درس جديد</button></div>
    </div>

    <div class="hero-grid dashboard-hero-grid">
      <section class="welcome-card">
        <div class="welcome-content"><span class="welcome-tag">✦ خطوتك التالية تبدأ هنا</span><h2>تعلّم بذكاء، وتقدّم بثبات.</h2><p>حوّل صفحات كتبك أو أفكارك الصوتية إلى شرح منظّم واختبارات تقيس فهمك.</p>
          <div class="welcome-actions"><button class="welcome-primary" data-go="new" data-mode="image">ابدأ بصورة</button><button class="welcome-secondary" data-go="new" data-mode="voice">سجّل شرحك</button><button class="welcome-secondary" data-action="toggle-assistant">اسأل نُوّة</button></div>
        </div><div class="hero-visual hero-visual--nawwa">${nawwaSvg({ size: 158, mood: 'wave' })}</div>
      </section>
      <section class="profile-glance">
        <div class="profile-glance__top"><span class="eyebrow">ملفك الدراسي</span><button class="text-link" data-go="profile">عرض الحساب ←</button></div>
        <div class="profile-glance__person"><div class="avatar avatar--xl">${esc(name.trim().charAt(0) || 'ط')}</div><div><strong>${esc(name)}</strong><span>${profileLevel === 1 ? 'بداية الرحلة' : `المستوى ${profileLevel}`}</span></div></div>
        <div class="profile-glance__bottom"><div><strong>${stats.xp.toLocaleString('ar-EG')}</strong><span>نقطة خبرة</span></div><div><strong>${stats.streak.toLocaleString('ar-EG')}</strong><span>يوم متواصل</span></div><div><strong>${stats.lessons.toLocaleString('ar-EG')}</strong><span>درس</span></div></div>
      </section>
    </div>

    <div class="metrics metrics--premium">
      <div class="metric-card metric-card--xp"><div class="metric-top"><span class="metric-icon">✦</span><span class="metric-trend">خبرتك</span></div><div class="metric-value">${stats.xp.toLocaleString('ar-EG')}</div><div class="metric-label">نقاط الخبرة</div><div class="metric-foot">نشاط آخر ٧ أيام ${sparklineMarkup(lastSevenDays(state.lessons).map((d) => d.count), 'green')}</div></div>
      <div class="metric-card"><div class="metric-top"><span class="metric-icon orange">↗</span><span class="metric-trend">استمر</span></div><div class="metric-value">${stats.streak.toLocaleString('ar-EG')}</div><div class="metric-label">أيام التعلّم المتواصلة</div><div class="metric-footnote">كل يوم يضيف خطوة جديدة</div></div>
      <div class="metric-card"><div class="metric-top"><span class="metric-icon blue">▤</span><span class="metric-trend">المكتبة</span></div><div class="metric-value">${stats.lessons.toLocaleString('ar-EG')}</div><div class="metric-label">الدروس المحفوظة</div><div class="metric-footnote">${stats.scored.toLocaleString('ar-EG')} درسًا تم تقييمه</div></div>
      <div class="metric-card"><div class="metric-top"><span class="metric-icon yellow">◎</span><span class="metric-trend">الأداء</span></div><div class="metric-value">${stats.avg.toLocaleString('ar-EG')}<small>%</small></div><div class="metric-label">متوسط نتائجك</div><div class="metric-footnote">أفضل نتيجة ${stats.best.toLocaleString('ar-EG')}%</div></div>
    </div>

    ${learningPath(state)}

    <div class="dashboard-main-grid">
      <section class="panel chart-panel dashboard-activity-panel">
        <div class="panel-heading panel-heading--large"><div><span class="eyebrow">نظرة تحليلية</span><h3>نشاطك الدراسي</h3><p>عدد الدروس التي أضفتها خلال الفترة المحددة.</p></div>
          <div class="range-switch" role="group" aria-label="الفترة الزمنية">${[7,30,90].map((n) => `<button class="${Number(state.analyticsRange || 7) === n ? 'active' : ''}" data-range="${n}">${n === 7 ? '٧ أيام' : n === 30 ? '٣٠ يومًا' : '٩٠ يومًا'}</button>`).join('')}</div>
        </div>
        <div class="chart-summary"><div><strong>${state.lessons.length.toLocaleString('ar-EG')}</strong><span>إجمالي الدروس</span></div><div><strong>${activity.reduce((sum, day) => sum + day.count, 0).toLocaleString('ar-EG')}</strong><span>خلال الفترة</span></div><div><strong>${Math.max(0, ...activity.map((day) => day.count)).toLocaleString('ar-EG')}</strong><span>أعلى يوم</span></div></div>
        ${svgLineChart(activity.map((day) => ({ label: day.label, value: day.count, title: day.key })), { label: 'مخطط نشاط الدروس', max: Math.max(3, ...activity.map((day) => day.count)) })}
        ${state.lessons.length ? '' : '<div class="chart-empty-note">سيبدأ الرسم في الظهور بعد إضافة أول درس.</div>'}
      </section>

      <aside class="dashboard-widget-stack">
        <section class="panel goal-widget"><div class="panel-heading"><div><span class="eyebrow">هدف اليوم</span><h3>خطوة كل يوم</h3></div><span class="mini-icon">✦</span></div>
          <div class="ring-feature">${donutMarkup(goalPct, `${Math.min(todayCount, goal)}/${goal}`, 'درس اليوم', 'green', 'large')}<div class="ring-feature__copy"><strong>${goalPct >= 100 ? 'أحسنت! أتممت هدفك' : 'اقتربت من هدفك'}</strong><p>${goalPct >= 100 ? 'حافظ على هذا الإيقاع الجميل.' : `أضف ${Math.max(0, goal - todayCount)} ${plural(Math.max(0, goal - todayCount), 'درس', 'درسين', 'دروس')} لإكمال هدفك اليومي.`}</p><button class="text-link" data-go="schedule">افتح جدولك ←</button></div></div>
        </section>
        <section class="panel score-widget"><div class="panel-heading"><div><span class="eyebrow">مؤشر الأداء</span><h3>متوسط نتائجك</h3></div><span class="badge">${stats.scored} اختبار</span></div>
          <div class="score-widget__body">${donutMarkup(stats.avg, `${stats.avg}%`, 'المتوسط', scoreTone, 'normal')}<div><strong>${stats.avg >= 80 ? 'أداء رائع' : stats.avg >= 60 ? 'تقدّم جيد' : stats.scored ? 'واصل التدريب' : 'ابدأ الاختبار'}</strong><p>${stats.scored ? `أفضل نتيجة مسجلة ${stats.best}%.` : 'أكمل اختبار درس لبدء متابعة نتائجك.'}</p></div></div>
        </section>
        <section class="panel score-widget"><div class="panel-heading"><div><span class="eyebrow">الالتزام</span><h3>دواير أسبوعك</h3></div><span class="badge">${lastSevenDays(state.lessons).filter((d) => d.count > 0).length}/7</span></div>
          <div class="score-widget__body">${donutMarkup(Math.round((lastSevenDays(state.lessons).filter((d) => d.count > 0).length / 7) * 100), `${lastSevenDays(state.lessons).filter((d) => d.count > 0).length}/7`, 'أيام النشاط', 'blue', 'normal')}<div><strong>${lastSevenDays(state.lessons).filter((d) => d.count > 0).length >= 5 ? 'إيقاع ثابت' : 'ابنِ عادة يومية'}</strong><p>${lastSevenDays(state.lessons).filter((d) => d.count > 0).length >= 5 ? 'أسبوعك متوازن، حافظ عليه.' : 'درس واحد في اليوم يكفي لبناء السلسلة.'}</p></div></div>
        </section>
      </aside>
    </div>

    <div class="home-social-grid">
      ${questsCard(state)}
      ${streakStrip(state)}
      ${communityCard(state)}
    </div>

    <div class="dashboard-secondary-grid">
      <section class="panel table-panel"><div class="panel-heading panel-heading--large"><div><span class="eyebrow">مكتبتك</span><h3>آخر الدروس</h3></div><button class="text-link" data-go="library">كل الدروس ←</button></div>${lessonsTable(state.lessons, 5)}</section>
      <section class="panel subject-panel"><div class="panel-heading panel-heading--large"><div><span class="eyebrow">توزيع التعلّم</span><h3>المواد الدراسية</h3></div><button class="text-link" data-go="progress">التفاصيل ←</button></div>${subjectCards(bySubject(state.lessons).slice(0, 4))}</section>
    </div>

    <section class="quick-actions-panel"><div><span class="eyebrow">اختر طريقتك</span><h3>كيف تريد أن تبدأ؟</h3></div><div class="quick-grid quick-grid--wide">
      <button class="quick-tile" data-go="new" data-mode="image"><span class="quick-tile__icon">▧</span><span>تحليل صورة</span><small>صورة من كتابك</small></button>
      <button class="quick-tile" data-go="new" data-mode="voice"><span class="quick-tile__icon">◉</span><span>تسجيل صوتي</span><small>اشرح بصوتك</small></button>
      <button class="quick-tile" data-go="new" data-mode="text"><span class="quick-tile__icon">T</span><span>كتابة نص</span><small>الصق محتوى الدرس</small></button>
      <button class="quick-tile" data-go="progress"><span class="quick-tile__icon">⌁</span><span>تحليل التقدّم</span><small>شاهد نتائجك</small></button>
    </div></section>
  `) + sadiWidget();
}

function newPage() {
  const mode = state.route.params.mode || state.draft.mode || 'image';
  state.draft.mode = mode;
  return shell('new', 'درس جديد', createBody({ mode, draft: state.draft }));
}

/* ------------------------- الكاميرا والتسجيل ------------------------- */

const camera = { stream: null, facing: 'environment', torch: false, grid: true, shot: null, blob: null, torchable: false };

function setCamState(stateName) {
  const modal = document.getElementById('cam-modal');
  if (!modal) return;
  modal.dataset.state = stateName;
  const shot = document.getElementById('cam-shot');
  const review = modal.querySelector('.cam-review');
  const shutter = modal.querySelector('.cam-shutter-wrap');
  const badge = document.getElementById('cam-badge');
  if (shot) shot.hidden = stateName !== 'review';
  if (review) review.hidden = stateName !== 'review';
  if (shutter) shutter.hidden = stateName === 'review';
  if (badge) badge.hidden = stateName !== 'review';
  const sub = document.getElementById('cam-sub');
  if (sub) sub.textContent = stateName === 'review' ? 'راجع الصورة، ثم استخدمها أو أعد التصوير.' : 'ضع الصفحة داخل الإطار ثم اضغط زر التصوير.';
}

function setShutterReady(ready) {
  const shutter = document.querySelector('.cam-shutter');
  if (!shutter) return;
  shutter.disabled = !ready;
  shutter.classList.toggle('is-waiting', !ready);
  const label = document.getElementById('cam-shutter-label');
  if (label) label.textContent = ready ? 'التقط' : 'جارٍ التشغيل…';
}

function watchStream(video) {
  let tries = 0;
  const tick = () => {
    if (video.videoWidth > 0) { setShutterReady(true); return; }
    if (++tries > 40) { setShutterReady(false); return; }
    setTimeout(tick, 150);
  };
  tick();
}

async function openCamera() {
  const modal = document.getElementById('cam-modal');
  const video = document.getElementById('cam-video');
  const errorBox = document.getElementById('cam-error');
  if (!modal || !video) return;
  modal.hidden = false;
  document.body.classList.add('cam-open');
  setCamState('live');
  setShutterReady(false);
  if (errorBox) { errorBox.hidden = true; errorBox.innerHTML = ''; }
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('unsupported');
    camera.stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: camera.facing, width: { ideal: 1920 }, height: { ideal: 1440 } },
      audio: false,
    });
    video.srcObject = camera.stream;
    await video.play().catch(() => {});
    watchStream(video);
    const track = camera.stream.getVideoTracks()[0];
    const caps = track?.getCapabilities?.() || {};
    camera.torchable = Boolean(caps.torch);
    const torchBtn = document.getElementById('cam-torch');
    if (torchBtn) torchBtn.hidden = !camera.torchable;
  } catch (error) {
    if (errorBox) {
      errorBox.hidden = false;
      errorBox.innerHTML = '<strong>لم يفتح المتصفح الكاميرا</strong><span>اسمح للموقع باستخدام الكاميرا من إعدادات المتصفح، ثم أغلق النافذة وأعد فتحها.</span>';
    }
  }
}

function closeCamera() {
  document.getElementById('cam-modal')?.setAttribute('hidden', '');
  document.body.classList.remove('cam-open');
  camera.stream?.getTracks().forEach((track) => track.stop());
  camera.stream = null;
  camera.shot = null;
  camera.blob = null;
  camera.torch = false;
  const video = document.getElementById('cam-video');
  if (video) video.srcObject = null;
  const shot = document.getElementById('cam-shot');
  if (shot) shot.removeAttribute('src');
}

async function flipCamera() {
  camera.facing = camera.facing === 'environment' ? 'user' : 'environment';
  camera.stream?.getTracks().forEach((track) => track.stop());
  camera.stream = null;
  const video = document.getElementById('cam-video');
  if (video) video.srcObject = null;
  await openCamera();
}

async function toggleTorch() {
  const track = camera.stream?.getVideoTracks()[0];
  if (!track || !camera.torchable) return;
  camera.torch = !camera.torch;
  try {
    await track.applyConstraints({ advanced: [{ torch: camera.torch }] });
    document.getElementById('cam-torch')?.classList.toggle('is-on', camera.torch);
  } catch {
    camera.torch = false;
  }
}

function toggleGrid() {
  camera.grid = !camera.grid;
  document.getElementById('cam-grid')?.classList.toggle('is-off', !camera.grid);
  document.getElementById('cam-grid-btn')?.classList.toggle('is-on', camera.grid);
}

async function capturePhoto() {
  const video = document.getElementById('cam-video');
  if (!video || !video.videoWidth) {
    const box = document.getElementById('cam-error');
    if (box) { box.hidden = false; box.innerHTML = '<strong>لا يوجد بث من الكاميرا</strong><span>انتظر لحظة حتى يبدأ البث ثم اضغط زر التصوير مرة أخرى.</span>'; }
    return;
  }
  const canvas = document.createElement('canvas');
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  const ctx = canvas.getContext('2d');
  if (camera.facing === 'user') { ctx.translate(canvas.width, 0); ctx.scale(-1, 1); }
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.92));
  if (!blob) return;
  camera.blob = blob;
  camera.shot = canvas.toDataURL('image/jpeg', 0.9);
  const shot = document.getElementById('cam-shot');
  if (shot) shot.src = camera.shot;
  setCamState('review');
}

function retakePhoto() {
  camera.shot = null;
  camera.blob = null;
  setCamState('live');
}

function usePhoto() {
  if (!camera.blob) return;
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  const file = new File([camera.blob], `capture-${stamp}.jpg`, { type: 'image/jpeg' });
  closeCamera();
  state.draft.mode = 'camera';
  showPreview(file);
}

function quizShell(quiz) {
  const q = quiz[state.quiz.index];
  if (!q) return quizResult();
  const options = (q.type === 'choice' || q.type === 'truefalse') ? (q.options || []) : [];
  return `
    <p style="font-weight:700;margin-bottom:16px;font-size:14px">${esc(q.question)}</p>
    ${options.length
      ? options.map((opt) => `<button class="quiz__option" data-action="answer" data-value="${esc(opt)}">${esc(opt)}</button>`).join('')
      : `<div class="field"><input class="input" id="short-answer" placeholder="اكتب إجابتك"><button class="btn" style="margin-top:12px" data-action="answer-short">تأكيد</button></div>`}
    <div id="quiz-feedback"></div>`;
}

function quizResult() {
  const correct = state.quiz.answers.filter((a) => a.correct).length;
  const total = state.quiz.answers.length || 1;
  const pct = Math.round((correct / total) * 100);
  const wrong = state.quiz.answers.filter((a) => !a.correct);
  const tier = pct >= 90 ? { t: 'إتقان كامل', e: '★', c: 'green', m: 'فهمك لهذا الدرس ممتاز. جرّب درسًا أصعب.' }
    : pct >= 70 ? { t: 'عمل جيد', e: '◎', c: 'green', m: 'الأساس ثابت. راجع الأخطاء وستصل إلى الإتقان.' }
    : pct >= 50 ? { t: 'يحتاج مراجعة', e: '✚', c: 'orange', m: 'راجع الشرح مرة أخرى ثم أعد الأسئلة.' }
    : { t: 'لنبدأ من جديد', e: '✦', c: 'orange', m: 'لا تقلق، اقرأ الشرح مرة أخرى ثم أعد المحاولة.' };
  return `
    <div class="result">
      <div class="result__head">
        <div class="result-ring ${tier.c}" style="--p:${pct}"><span>${pct}<small>%</small></span></div>
        <div class="result__text">
          <div class="result__kicker">${tier.e} نتيجة الدرس</div>
          <h2>${tier.t}</h2>
          <p class="muted small">${tier.m}</p>
        </div>
      </div>
      <div class="result__stats">
        <div><b>${correct}</b><span>صح</span></div>
        <div><b>${total - correct}</b><span>غلط</span></div>
        <div><b>+${correct * 10}</b><span>خبرة</span></div>
        <div><b>${state.hearts}</b><span>قلوب باقية</span></div>
      </div>
      ${wrong.length ? `<div class="result__review">
        <div class="result__review-head">راجع الأخطاء (${wrong.length})</div>
        ${wrong.slice(0, 5).map((w) => `<div class="result__row"><span>${esc(w.question)}</span><b>${esc(w.value)}</b></div>`).join('')}
      </div>` : '<div class="result__perfect">لا توجد أي أخطاء. أحسنت! ✦</div>'}
      <div class="row result__actions">
        <button class="btn btn--ghost" data-action="restart-quiz">أعد المحاولة</button>
        <button class="btn" data-go="new">درس جديد</button>
        <button class="btn btn--quiet" data-go="library">كل دروسي</button>
      </div>
    </div>`;
}

function lessonPage() {
  const lesson = state.lesson;
  if (!lesson) return shell('', 'الدرس', `<div class="skeleton" style="margin-top:24px"></div><div class="skeleton"></div>`);
  const content = lesson.content || {};
  const quiz = lesson.quiz || [];
  const hasContent = Boolean(content.summary || content.lessonOverview || content.deepExplanation
    || (Array.isArray(content.sections) && content.sections.length)
    || (Array.isArray(content.keyPoints) && content.keyPoints.length)
    || (Array.isArray(content.keyTerms) && content.keyTerms.length));
  return shell('', 'الدرس', `
    <div class="page-intro">
      <div>
        <h1>${esc(content.title || lesson.title || 'درس')}</h1>
        <p class="intro-subtitle">${fmtDate(lesson.created_at)}</p>
      </div>
      <div class="intro-actions">
        <button class="secondary-button" data-go="library">رجوع للدروس</button>
      </div>
    </div>

    ${lesson.extracted_text ? `
    <details class="card lesson-source" style="margin-bottom:16px">
      <summary style="cursor:pointer;font-weight:700;font-size:13px">النص الذي قرأه مِداد</summary>
      <p class="small muted" style="margin-top:12px;white-space:pre-wrap;line-height:1.9">${esc(lesson.extracted_text)}</p>
    </details>` : ''}

    ${hasContent ? `<article class="prose" style="margin-bottom:28px">
      ${content.summary ? `<p>${esc(content.summary)}</p>` : ''}
      ${content.lessonOverview ? `<h2>نظرة عامة</h2><p>${esc(content.lessonOverview)}</p>` : ''}
      ${content.deepExplanation ? `<h2>الشرح</h2><p style="white-space:pre-wrap">${esc(content.deepExplanation)}</p>` : ''}
      ${Array.isArray(content.sections) ? content.sections.map((s) => `
        <h3>${esc(s.title || '')}</h3>
        <p style="white-space:pre-wrap">${esc(s.explanation || '')}</p>
        ${Array.isArray(s.keyTerms) && s.keyTerms.length ? `<p>${s.keyTerms.map((t) => `<span class="chip">${esc(t)}</span>`).join('')}</p>` : ''}
      `).join('') : ''}
      ${Array.isArray(content.keyPoints) && content.keyPoints.length ? `<h2>أهم النقاط</h2><ul>${content.keyPoints.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>` : ''}
      ${Array.isArray(content.keyTerms) && content.keyTerms.length ? `<h2>مصطلحات</h2><p>${content.keyTerms.map((t) => `<span class="chip">${esc(t)}</span>`).join('')}</p>` : ''}
    </article>` : `<div class="card lesson-nocontent">
      <strong>لا يوجد شرح محفوظ لهذا الدرس بعد</strong>
      <p class="small muted">الدرس محفوظ في مكتبتك، لكن نصّه لم يُحلَّل. أضفه من جديد عبر «درس جديد» ليُبنى الشرح، أو ابدأ بأسئلته مباشرة.</p>
      <button class="secondary-button" data-go="new">＋ أضف الدرس من جديد</button>
    </div>`}

    ${lessonAssistant(state)}

    <section class="panel">
      <div class="panel-heading">
        <h3>الأسئلة</h3>
        <span class="small muted" id="quiz-progress">${quiz.length ? `سؤال ١ من ${quiz.length}` : ''}</span>
      </div>
      <div style="padding:18px" id="quiz">
        ${quiz.length ? quizShell(quiz) : `<p class="muted small" style="margin-bottom:14px">تُبنى الأسئلة على الشرح. هل أنت مستعد؟</p>
          <button class="btn" data-action="make-quiz">أنشئ لي أسئلة</button>`}
      </div>
    </section>
  `) + sadiWidget();
}

function libraryPage() {
  const query = String(state.searchQuery || '').trim();
  const items = query
    ? state.lessons.filter((lesson) => `${lesson.title || ''} ${lesson.subject || ''}`.toLowerCase().includes(query.toLowerCase()))
    : state.lessons;
  return shell('library', 'دروسي', `
  <div class="page-intro">
    <div>
      <h1>دروسي</h1>
      <p class="intro-subtitle">${AR(state.lessons.length)} درس محفوظ في حسابك${query ? ` · نتائج البحث عن «${esc(query)}»` : ''}.</p>
    </div>
    <div class="intro-actions">
      ${query ? '<button class="secondary-button" data-action="clear-search">إلغاء البحث</button>' : ''}
      <button class="primary-button" data-go="new">＋ درس جديد</button>
    </div>
  </div>
  <section class="panel">${items.length ? lessonsList(items) : `<div class="empty">${query ? 'لا دروس مطابقة لبحثك.' : 'لا توجد دروس بعد. ابدأ بدرسك الأول.'}</div>`}</section>
`);
}

const statsOf = () => computeStats(state.lessons, state.profile, state.schedule || []);

/* ------------------------------ صورة الحساب ------------------------------ */

function avatarMarkup(cls = '', letter = '') {
  const url = state.profile?.avatar_url;
  const fallback = esc((letter || state.profile?.display_name || 'ط').trim().charAt(0) || 'ط');
  if (url) return `<span class="avatar ${cls} avatar--photo"><img src="${esc(url)}" alt="صورة الحساب"></span>`;
  return `<span class="avatar ${cls}">${fallback}</span>`;
}

function plural(n, one, few, many = few) {
  const count = Number(n) || 0;
  if (count === 1) return one;
  if (count === 2) return few;
  return many;
}

function sparklineMarkup(values, tone = 'green') {
  const list = (values && values.length ? values : [0, 0, 0, 0, 0, 0, 0]).map((n) => Number(n) || 0);
  const max = Math.max(1, ...list);
  const w = 76;
  const h = 26;
  const step = list.length > 1 ? w / (list.length - 1) : w;
  const points = list.map((value, index) => `${(index * step).toFixed(1)} ${(h - (value / max) * (h - 4) - 2).toFixed(1)}`).join(' L ');
  return `<svg class="spark spark--${tone}" viewBox="0 0 ${w} ${h}" aria-hidden="true"><path d="M ${points}"/></svg>`;
}

async function uploadAvatar(file) {
  if (!file) return;
  const note = document.getElementById('profile-note');
  try {
    const blob = await prepareImage(file, 320, 0.82);
    const dataUrl = await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.readAsDataURL(blob);
    });
    if (!dataUrl) throw new Error('تعذّر تجهيز الصورة.');
    state.profile = { ...(state.profile || {}), avatar_url: dataUrl };
    render();
    try {
      await rest(`/sada_profiles?id=eq.${state.session.user.id}`, { method: 'PATCH', body: JSON.stringify({ avatar_url: dataUrl }) });
      const fresh = document.getElementById('profile-note');
      if (fresh) fresh.innerHTML = '<div class="alert alert--ok">تم حفظ صورة الحساب.</div>';
    } catch {
      const fresh = document.getElementById('profile-note');
      if (fresh) fresh.innerHTML = '<div class="alert">تعذّر إتمام العملية حاليًا. حاول مرة أخرى لاحقًا.</div>';
    }
  } catch (error) {
    if (note) note.innerHTML = `<div class="alert">${esc(error.message || 'تعذّر تجهيز الصورة.')}</div>`;
  }
}

function profilePage() {
  const p = state.profile || {};
  const stats = statsOf();
  const name = p.display_name || 'طالب';
  const level = levelOf(stats.xp);
  const pct = levelProgress(stats.xp);
  const joined = state.session?.user?.created_at ? fmtDate(state.session.user.created_at) : 'غير متاح';
  const goal = Number(p.daily_goal) || 3;
  const achieved = unlockedAchievements(stats);
  const todayCount = activitySeries(1)[0]?.count || 0;
  const week = lastSevenDays(state.lessons);
  const activeDays = week.filter((day) => (day.count || 0) > 0).length;
  const consistency = Math.round((activeDays / 7) * 100);
  const xpSeries = week.map((day) => day.count || 0);

  return shell('profile', 'حسابي', `
    <section class="profile-cover">
      <div class="profile-cover__pattern" aria-hidden="true"></div>
      <div class="profile-cover__main">
        <div class="profile-cover__avatar">
          ${avatarMarkup('avatar--xl', name)}
          <label class="avatar-edit" title="تغيير صورة الحساب">
            <input type="file" id="avatar-file" accept="image/*" hidden>
            <span aria-hidden="true">＋</span>
          </label>
        </div>
        <div class="profile-cover__id">
          <span class="account-label">${p.role === 'developer' ? 'حساب مطوّر' : 'ملف الطالب'}</span>
          <h1>${esc(name)}</h1>
          <p>${esc(state.session?.user?.email || '')}</p>
          <div class="account-tags">
            <span class="account-tag">المستوى ${level}</span>
            <span class="account-tag account-tag--soft">عضو منذ ${esc(joined)}</span>
            <span class="account-tag account-tag--soft">${stats.lessons.toLocaleString('ar-EG')} درس</span>
          </div>
        </div>
        <div class="profile-cover__level">
          ${donutMarkup(pct, `Lv.${level}`, 'المستوى', 'orange', 'large')}
          <span>${pct}% للمستوى التالي</span>
        </div>
      </div>
      <div class="profile-cover__stats">
        <div><strong>${stats.xp.toLocaleString('ar-EG')}</strong><span>نقطة خبرة</span></div>
        <div><strong>${stats.streak.toLocaleString('ar-EG')}</strong><span>يوم متواصل</span></div>
        <div><strong>${stats.avg.toLocaleString('ar-EG')}%</strong><span>متوسط النتائج</span></div>
        <div><strong>${achieved.length.toLocaleString('ar-EG')}</strong><span>وسام مفتوح</span></div>
      </div>
    </section>

    <div class="metrics metrics--premium account-metrics">
      <div class="metric-card metric-card--xp"><div class="metric-top"><span class="metric-icon">✦</span><span class="metric-trend">خبرتك</span></div><div class="metric-value">${stats.xp.toLocaleString('ar-EG')}</div><div class="metric-label">نقطة خبرة</div><div class="metric-foot">${100 - pct} نقطة للمستوى التالي ${sparklineMarkup(xpSeries, 'green')}</div></div>
      <div class="metric-card"><div class="metric-top"><span class="metric-icon orange">↗</span><span class="metric-trend">استمر</span></div><div class="metric-value">${stats.streak.toLocaleString('ar-EG')}</div><div class="metric-label">أيام متواصلة</div><div class="metric-foot">سلسلة التعلّم الحالية ${sparklineMarkup(xpSeries.slice().reverse(), 'orange')}</div></div>
      <div class="metric-card"><div class="metric-top"><span class="metric-icon blue">▤</span><span class="metric-trend">مكتبة</span></div><div class="metric-value">${stats.lessons.toLocaleString('ar-EG')}</div><div class="metric-label">درس محفوظ</div><div class="metric-foot">${stats.scored.toLocaleString('ar-EG')} بتقييم ${sparklineMarkup(xpSeries, 'blue')}</div></div>
      <div class="metric-card"><div class="metric-top"><span class="metric-icon yellow">◎</span><span class="metric-trend">نتائج</span></div><div class="metric-value">${stats.avg.toLocaleString('ar-EG')}<small>%</small></div><div class="metric-label">متوسط الاختبارات</div><div class="metric-foot">أفضل نتيجة ${stats.best}% ${sparklineMarkup(xpSeries.slice().reverse(), 'gold')}</div></div>
    </div>

    <section class="panel rings-panel">
      <div class="panel-heading panel-heading--large"><div><span class="eyebrow">دواير التقدّم</span><h3>صورة سريعة عنك</h3></div><span class="badge">آخر ٧ أيام</span></div>
      <div class="rings-row">
        <div class="ring-cell">${donutMarkup(Math.min(100, (todayCount / goal) * 100), `${Math.min(todayCount, goal)}/${goal}`, 'هدف اليوم', 'green', 'normal')}<strong>هدفك اليومي</strong><span>${todayCount >= goal ? 'أكملت هدف اليوم' : `باقي ${Math.max(0, goal - todayCount)} ${plural(Math.max(0, goal - todayCount), 'درس', 'درسان', 'دروس')}`}</span></div>
        <div class="ring-cell">${donutMarkup(stats.avg, `${stats.avg}%`, 'المتوسط', stats.avg >= 80 ? 'green' : stats.avg >= 60 ? 'orange' : 'blue', 'normal')}<strong>دقة الإجابات</strong><span>من ${stats.scored} اختبارًا</span></div>
        <div class="ring-cell">${donutMarkup(consistency, `${activeDays}/7`, 'الالتزام', consistency >= 70 ? 'green' : 'orange', 'normal')}<strong>الالتزام الأسبوعي</strong><span>${activeDays} أيام نشاط من ٧</span></div>
        <div class="ring-cell">${donutMarkup(pct, `Lv.${level}`, 'المستوى', 'gold', 'normal')}<strong>طريق المستوى</strong><span>${100 - pct} نقطة متبقية</span></div>
      </div>
    </section>

    <div class="account-grid">
      <section class="panel account-settings-panel"><div class="panel-heading panel-heading--large"><div><span class="eyebrow">الإعدادات الأساسية</span><h3>بيانات الحساب</h3></div><span class="mini-icon">⚙</span></div>
        <div class="account-form-grid">
          <div class="field"><label for="display-name">الاسم الظاهر</label><input class="input" id="display-name" value="${esc(p.display_name || '')}" maxlength="60" autocomplete="name"></div>
          <div class="field"><label for="account-email">البريد الإلكتروني</label><input class="input" id="account-email" value="${esc(state.session?.user?.email || '')}" disabled></div>
          <div class="field"><label for="daily-goal">هدف الدروس اليومي</label><select class="input" id="daily-goal">${Array.from({ length: 10 }, (_, i) => i + 1).map((n) => `<option value="${n}" ${goal === n ? 'selected' : ''}>${n} ${n === 1 ? 'درس' : 'دروس'}</option>`).join('')}</select></div>
          <div class="field"><label for="bio">نبذة عنك</label><input class="input" id="bio" value="${esc(p.bio || '')}" maxlength="120" placeholder="طالب ثانوي، أهتم بالأحياء والكيمياء"></div>
        </div>
        <div class="account-form-actions"><button class="btn" data-action="save-profile">حفظ التغييرات</button><button class="btn btn--ghost" data-action="copy-profile">نسخ رابط حسابي</button><button class="btn btn--danger-soft" data-action="signout">تسجيل الخروج</button></div><div id="profile-note" class="profile-note"></div>
      </section>
      <aside class="panel account-daily-panel"><div class="panel-heading panel-heading--large"><div><span class="eyebrow">عادتك اليومية</span><h3>هدف اليوم</h3></div></div>
        <div class="account-daily-content">${donutMarkup(Math.min(100, (todayCount / goal) * 100), `${Math.min(todayCount, goal)}/${goal}`, 'درس اليوم', 'green', 'large')}<p>${todayCount >= goal ? 'رائع! أكملت هدفك اليوم.' : `باقي ${Math.max(0, goal - todayCount)} ${plural(Math.max(0, goal - todayCount), 'درس', 'درسان', 'دروس')} لإكمال هدفك.`}</p><button class="secondary-button" data-go="schedule">عرض الجدول الدراسي</button></div>
      </aside>
    </div>

    <section class="panel achievements-panel"><div class="panel-heading panel-heading--large"><div><span class="eyebrow">إنجازاتك</span><h3>الأوسمة والمكافآت</h3></div><span class="badge">${achieved.length} من ${ACHIEVEMENTS.length} مفتوح</span></div>
      <div class="achievement-progress"><span>تقدّم الإنجازات</span><strong>${Math.round((achieved.length / ACHIEVEMENTS.length) * 100)}%</strong><div class="mini-progress"><i style="width:${(achieved.length / ACHIEVEMENTS.length) * 100}%"></i></div></div>
      <div class="ach-grid">${ACHIEVEMENTS.map((achievement) => { const unlocked = achievement.test(stats); return `<div class="ach ${unlocked ? 'ach--unlocked' : 'locked'}"><div class="ach__ico">${achievement.ico}</div><div class="ach__name">${achievement.name}</div><div class="ach__desc">${achievement.desc}</div>${unlocked ? '<span class="ach__state">تم الفتح</span>' : '<span class="ach__state">مقفول</span>'}</div>`; }).join('')}</div>
    </section>
    ${p.role === 'developer' ? devConsole() : ''}
  `) + sadiWidget();
}

function progressPage() {
  const stats = statsOf();
  const range = state.analyticsRange || 7;
  const activity = activitySeries(range);
  const scores = scoreSeries(18);
  const subjects = bySubject(state.lessons);
  const goal = Number(state.profile?.daily_goal) || 3;
  const todayCount = activitySeries(1)[0]?.count || 0;
  const goalPct = Math.min(100, Math.round((todayCount / goal) * 100));
  const scoredCount = state.lessons.filter((lesson) => lesson.score != null).length;

  return shell('progress', 'تقدمي', `
    <div class="page-intro"><div><span class="eyebrow">مركز التحليلات</span><h1>تقدّمك بالأرقام</h1><p class="intro-subtitle">تابع نشاطك ونتائجك وتوزيع دراستك عبر الوقت.</p></div><div class="intro-actions"><button class="primary-button" data-go="new">＋ أضف درسًا</button></div></div>
    <div class="metrics metrics--premium progress-metrics">
      <div class="metric-card"><div class="metric-top"><span class="metric-icon">▤</span><span class="metric-trend">المكتبة</span></div><div class="metric-value">${stats.lessons}</div><div class="metric-label">إجمالي الدروس</div><div class="metric-footnote">كل الدروس المحفوظة</div></div>
      <div class="metric-card"><div class="metric-top"><span class="metric-icon green">◎</span><span class="metric-trend">الاختبارات</span></div><div class="metric-value">${stats.avg}%</div><div class="metric-label">متوسط النتائج</div><div class="metric-footnote">${scoredCount} اختبارًا مسجلًا</div></div>
      <div class="metric-card"><div class="metric-top"><span class="metric-icon yellow">★</span><span class="metric-trend">أفضل نتيجة</span></div><div class="metric-value">${stats.best}%</div><div class="metric-label">أعلى تقييم</div><div class="metric-footnote">من نتائجك المسجلة</div></div>
      <div class="metric-card"><div class="metric-top"><span class="metric-icon orange">↗</span><span class="metric-trend">الاستمرارية</span></div><div class="metric-value">${stats.streak}</div><div class="metric-label">أيام متواصلة</div><div class="metric-footnote">حافظ على عادتك اليومية</div></div>
    </div>

    <div class="analytics-grid">
      <section class="panel chart-panel"><div class="panel-heading panel-heading--large"><div><span class="eyebrow">معدل النشاط</span><h3>عدد الدروس المضافة</h3><p>توزيع الدروس على مدار الفترة المحددة.</p></div><div class="range-switch">${[7,30,90].map((n) => `<button class="${range === n ? 'active' : ''}" data-range="${n}">${n === 7 ? '٧ أيام' : n === 30 ? '٣٠ يومًا' : '٩٠ يومًا'}</button>`).join('')}</div></div>
        <div class="chart-summary"><div><strong>${activity.reduce((sum, day) => sum + day.count, 0)}</strong><span>درس خلال الفترة</span></div><div><strong>${Math.max(0, ...activity.map((day) => day.count))}</strong><span>أعلى عدد يومي</span></div></div>
        ${svgLineChart(activity.map((day) => ({ label: day.label, value: day.count, title: day.key })), { label: 'عدد الدروس خلال الفترة', max: Math.max(3, ...activity.map((day) => day.count)) })}
        ${state.lessons.length ? '' : '<div class="chart-empty-note">لا توجد بيانات كافية بعد. أضف درسًا ليبدأ المخطط في التكوّن.</div>'}
      </section>
      <section class="panel chart-panel"><div class="panel-heading panel-heading--large"><div><span class="eyebrow">مستوى الفهم</span><h3>اتجاه نتائج الاختبارات</h3><p>آخر النتائج التي تم حفظها.</p></div><span class="badge">${scores.length} نتيجة</span></div>
        ${scores.length ? svgLineChart(scores, { label: 'اتجاه نتائج الاختبارات', max: 100 }) : '<div class="chart-empty chart-empty--tall"><span>◎</span><strong>لا توجد نتائج بعد</strong><p>أكمل اختبار أحد دروسك لتظهر نتائجك هنا.</p></div>'}
      </section>
    </div>

    <div class="progress-insights-grid">
      <section class="panel target-panel"><div class="panel-heading panel-heading--large"><div><span class="eyebrow">الالتزام اليومي</span><h3>هدفك اليومي</h3></div></div><div class="target-panel__body">${donutMarkup(goalPct, `${Math.min(todayCount, goal)}/${goal}`, 'دروس اليوم', 'green', 'large')}<div><strong>${goalPct >= 100 ? 'اكتمل الهدف' : 'واصل التقدّم'}</strong><p>${goalPct >= 100 ? 'أنجزت المطلوب لهذا اليوم.' : `باقي ${Math.max(0, goal - todayCount)} درس للوصول إلى هدفك.`}</p><button class="text-link" data-go="profile">تعديل الهدف ←</button></div></div></section>
      <section class="panel target-panel"><div class="panel-heading panel-heading--large"><div><span class="eyebrow">جودة الإجابات</span><h3>متوسط الأداء</h3></div></div><div class="target-panel__body">${donutMarkup(stats.avg, `${stats.avg}%`, 'متوسط النتيجة', stats.avg >= 80 ? 'green' : 'orange', 'large')}<div><strong>${stats.avg >= 80 ? 'مستوى مميز' : stats.avg >= 60 ? 'تقدّم ثابت' : 'فرصة للتحسّن'}</strong><p>${stats.scored} اختبار محفوظ في حسابك.</p><button class="text-link" data-go="library">راجع دروسك ←</button></div></div></section>
    </div>

    <div class="dashboard-secondary-grid progress-secondary-grid">
      <section class="panel subject-panel"><div class="panel-heading panel-heading--large"><div><span class="eyebrow">تحليل المواد</span><h3>أداؤك حسب المادة</h3></div></div>${subjectCards(subjects.slice(0, 6))}</section>
      <section class="panel table-panel"><div class="panel-heading panel-heading--large"><div><span class="eyebrow">سجلّ التقييم</span><h3>آخر نتائجك</h3></div><button class="text-link" data-go="library">المكتبة ←</button></div>${lessonsTable(state.lessons.filter((lesson) => lesson.score != null).slice().sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))), 6)}</section>
    </div>
  `) + sadiWidget();
}

const DAY_NAMES = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

function schedulePage() {
  const slots = state.schedule || [];
  const today = new Date().getDay();
  const upcoming = slots.slice().sort((a, b) => ((Number(a.day) - today + 7) % 7) - ((Number(b.day) - today + 7) % 7) || String(a.start_time).localeCompare(String(b.start_time))).slice(0, 6);
  const done = slots.filter((slot) => slot.done).length;
  return shell('schedule', 'جدولي', `
    <div class="page-intro"><div><span class="eyebrow">تنظيم وقتك</span><h1>جدولك الدراسي</h1><p class="intro-subtitle">رتّب حصصك ووزّع وقت المذاكرة على أيام الأسبوع.</p></div><div class="intro-actions"><button class="primary-button" data-action="add-slot">＋ حصة جديدة</button></div></div>
    <div class="schedule-stats"><div class="schedule-stat"><span class="schedule-stat__icon">▦</span><div><strong>${slots.length}</strong><span>حصة أسبوعية</span></div></div><div class="schedule-stat"><span class="schedule-stat__icon schedule-stat__icon--green">✓</span><div><strong>${done}</strong><span>حصة مكتملة</span></div></div><div class="schedule-stat"><span class="schedule-stat__icon schedule-stat__icon--orange">◷</span><div><strong>${Math.max(0, slots.length - done)}</strong><span>حصة متبقية</span></div></div></div>
    <div id="slot-form"></div>
    <div class="schedule-layout">${calendarMonthMarkup(slots, state.calendarOffset || 0)}
      <aside class="panel upcoming-panel"><div class="panel-heading panel-heading--large"><div><span class="eyebrow">نظرة أسبوعية</span><h3>حصصك القادمة</h3></div><span class="badge">${upcoming.length}</span></div>
        ${upcoming.length ? `<div class="upcoming-list">${upcoming.map((slot) => `<button class="upcoming-item ${slot.done ? 'is-done' : ''}" data-action="toggle-slot" data-id="${esc(slot.id)}"><span class="upcoming-day">${DAY_NAMES[slot.day] || 'يوم'}</span><span class="upcoming-title">${esc(slot.title)}</span><span class="upcoming-time">${esc(String(slot.start_time || '').slice(0, 5))}</span><span class="upcoming-check">${slot.done ? '✓' : '○'}</span></button>`).join('')}</div>` : '<div class="empty">لم تضف حصصًا بعد. أنشئ جدولك الأول من هنا.</div>'}
        <div class="schedule-tip"><strong>نصيحة مِداد</strong><p>قسّم المذاكرة إلى جلسات قصيرة، واترك وقتًا للمراجعة والراحة.</p></div>
      </aside>
    </div>
  `) + sadiWidget();
}

function slotForm() {
  return `
    <div class="card slot-form-card" id="slot-form-card">
      <div class="panel-heading panel-heading--large"><div><span class="eyebrow">إضافة موعد</span><h3>حصة جديدة</h3></div></div>
      <div class="slot-form-grid">
        <div class="field"><label for="slot-title">عنوان الحصة</label><input class="input" id="slot-title" placeholder="مثال: مراجعة الأحياء"></div>
        <div class="field"><label for="slot-subject">المادة</label><input class="input" id="slot-subject" placeholder="مثال: العلوم" value="عام"></div>
        <div class="field"><label for="slot-day">اليوم</label><select class="input" id="slot-day">${DAY_NAMES.map((day, i) => `<option value="${i}">${day}</option>`).join('')}</select></div>
        <div class="field"><label for="slot-time">الساعة</label><input class="input" id="slot-time" type="time" value="18:00"></div>
        <div class="field"><label for="slot-duration">المدة</label><select class="input" id="slot-duration"><option value="25">٢٥ دقيقة</option><option value="45" selected>٤٥ دقيقة</option><option value="60">ساعة</option><option value="90">ساعة ونصف</option><option value="120">ساعتان</option></select></div>
        <div class="slot-form-submit"><button class="btn" data-action="save-slot">حفظ الحصة</button></div>
      </div>
      <div id="slot-note" class="profile-note"></div>
    </div>`;
}

async function loadSchedule() {
  try { state.schedule = await rest('/sada_schedule?select=*&order=day.asc') || []; }
  catch { state.schedule = []; }
  return state.schedule;
}

async function saveSlot() {
  const title = document.getElementById('slot-title')?.value.trim();
  const day = Number(document.getElementById('slot-day')?.value || 0);
  const time = document.getElementById('slot-time')?.value || '18:00';
  const subject = document.getElementById('slot-subject')?.value.trim() || 'عام';
  const duration = Number(document.getElementById('slot-duration')?.value || 45);
  if (!title) return showError('slot-note', 'اكتب عنوان الحصة.');
  try {
    await rest('/sada_schedule', {
      method: 'POST',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ title, subject, day, start_time: time, duration_min: duration }),
    });
    await loadSchedule();
    render();
  } catch { showError('slot-note', 'تعذّر الحفظ. تأكّد من تشغيل ملف SQL الجديد.'); }
}

async function toggleSlot(id) {
  const slot = (state.schedule || []).find((s) => s.id === id);
  if (!slot) return;
  try {
    await rest(`/sada_schedule?id=eq.${id}`, { method: 'PATCH', body: JSON.stringify({ done: !slot.done }) });
    await loadSchedule();
    render();
  } catch { /* تجاهل */ }
}


function userPage() {
  const rows = state.publicProfile || [];
  const u = rows[0];
  if (!u) return shell('', 'حساب', `<div class="skeleton" style="margin-top:24px"></div><div class="skeleton"></div>`);
  const level = levelOf(u.xp);
  const pct = levelProgress(u.xp);
  const name = u.display_name || 'طالب';
  const photo = u.avatar_url ? `<span class="avatar avatar--xl avatar--photo"><img src="${esc(u.avatar_url)}" alt="صورة ${esc(name)}"></span>` : `<span class="avatar avatar--xl">${esc(name.trim().charAt(0) || 'ط')}</span>`;
  return shell('', 'حساب', `
    <section class="profile-cover profile-cover--public">
      <div class="profile-cover__pattern" aria-hidden="true"></div>
      <div class="profile-cover__main">
        <div class="profile-cover__avatar">${photo}</div>
        <div class="profile-cover__id">
          <span class="account-label">ملف عام</span>
          <h1>${esc(name)}</h1>
          <p>${u.bio ? esc(u.bio) : `عضو من ${esc(fmtDate(u.joined))}`}</p>
          <div class="account-tags">
            <span class="account-tag">المستوى ${level}</span>
            <span class="account-tag account-tag--soft">${u.lessons.toLocaleString('ar-EG')} درس محفوظ</span>
            <span class="account-tag account-tag--soft">${u.streak.toLocaleString('ar-EG')} يوم متواصل</span>
          </div>
        </div>
        <div class="profile-cover__level">${donutMarkup(pct, `Lv.${level}`, 'المستوى', 'orange', 'large')}<span>${pct}% للمستوى التالي</span></div>
      </div>
      <div class="profile-cover__stats">
        <div><strong>${u.xp.toLocaleString('ar-EG')}</strong><span>نقطة خبرة</span></div>
        <div><strong>${u.streak.toLocaleString('ar-EG')}</strong><span>يوم متواصل</span></div>
        <div><strong>${u.lessons.toLocaleString('ar-EG')}</strong><span>درس محفوظ</span></div>
        <div><strong>${level.toLocaleString('ar-EG')}</strong><span>المستوى</span></div>
      </div>
    </section>
    <section class="panel rings-panel">
      <div class="panel-heading panel-heading--large"><div><span class="eyebrow">دواير العلنية</span><h3>ملف ${esc(name)} بالأرقام</h3></div><span class="badge">علني</span></div>
      <div class="rings-row rings-row--three">
        <div class="ring-cell">${donutMarkup(pct, `Lv.${level}`, 'المستوى', 'gold', 'normal')}<strong>طريق المستوى</strong><span>${100 - pct} نقطة متبقية</span></div>
        <div class="ring-cell">${donutMarkup(Math.min(100, Math.round((Number(u.streak) || 0) / 30 * 100)), `${u.streak}`, 'يوم متواصل', 'orange', 'normal')}<strong>الاستمرارية</strong><span>من ٣٠ يومًا</span></div>
        <div class="ring-cell">${donutMarkup(Math.min(100, Math.round((Number(u.lessons) || 0) / 30 * 100)), `${u.lessons}`, 'درس محفوظ', 'green', 'normal')}<strong>المكتبة</strong><span>هدف ٣٠ درسًا</span></div>
      </div>
    </section>
    <section class="public-cta">
      <div class="public-cta__copy"><strong>هل تعرف ${esc(name)}؟</strong><p>أضفه إلى أصدقائك لتتبادلا الملاحظات والرسائل داخل مِداد.</p></div>
      <div class="public-cta__actions">
        <button class="btn" data-action="add-friend" data-id="${esc(state.publicProfileId || '')}">أرسل طلب صداقة</button>
        <button class="btn btn--ghost" data-action="copy-public">نسخ رابط الملف</button>
      </div>
    </section>
    <section class="panel public-note"><div class="public-note__ico">◈</div><div><strong>هذا ما يراه الآخرون</strong><p>الاسم والنبذة والنقاط والمستوى وعدد الدروس. أمّا دروسك ونتائجك ومحادثاتك وملاحظاتك فلا تظهر لأي شخص.</p></div></section>
  `) + sadiWidget();
}

async function loadPublicProfile(id) {
  try {
    const rows = await rest('/rpc/public_profile', { method: 'POST', body: JSON.stringify({ p_id: id }) });
    state.publicProfile = Array.isArray(rows) ? rows : (rows ? [rows] : []);
  } catch { state.publicProfile = []; }
  return state.publicProfile;
}

function leaderboardPage() {
  return shell('leaderboard', 'التصنيف', `
    <div class="page-intro">
      <div>
        <h1>التصنيف</h1>
        <p class="intro-subtitle">أعلى ٥٠ طالب بالنقاط.</p>
      </div>
    </div>
    <section class="panel" id="leaderboard-list"><div class="empty">جارٍ تحميل التصنيف…</div></section>
  `);
}

async function loadLeaderboard() {
  const box = document.getElementById('leaderboard-list');
  if (!box) return;
  let rows = [];
  try { rows = await rest('/rpc/leaderboard', { method: 'POST', body: '{}' }) || []; }
  catch { rows = []; }
  box.innerHTML = rows.length
    ? rows.map((r, i) => `
        <div class="row-item" ${r.id ? `data-go="user" data-id="${esc(r.id)}"` : 'style="cursor:default"'}>
          <div class="row-symbol" style="background:${i === 0 ? 'var(--yellow-soft)' : 'var(--green-pale)'};color:${i === 0 ? 'var(--yellow)' : 'var(--green-3)'}">${i + 1}</div>
          <div>
            <div class="row-title">${esc(r.display_name)}</div>
            <div class="row-meta">${r.streak} يوم متواصل</div>
          </div>
          <div class="row-end"><span class="badge">${r.xp} نقطة</span></div>
        </div>`).join('')
    : `<div class="empty">سيظهر التصنيف عند انضمام الطلاب.</div>`;
}

/* --------------------------------- الرفع --------------------------------- */

async function prepareImage(file, maxSide = 1600, quality = 0.82) {
  if (!file || !file.type.startsWith('image/')) throw new Error('اختر صورة صحيحة.');
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
}

function progressCard() {
  const stage = document.getElementById('stage');
  if (!stage) return;
  stage.innerHTML = `
    <div class="card progress">
      <div class="progress__bar"><div class="progress__fill" id="pfill" style="width:35%"></div></div>
      <div class="progress__step"><span>نقرأ الدرس ونبني الشرح…</span><span>35%</span></div>
    </div>`;
}

// يعيد الواجهة بعد الفشل حتى تظهر رسالة الخطأ ولا يضيع ما أدخله الطالب
function analyzeFailed(mode, message) {
  const stage = document.getElementById('stage');
  if (stage) {
    stage.innerHTML = stageMarkup(mode, state.draft);
    if (mode === 'image') { bindImageStage(); showPreview(state.draft.file); }
  }
  showError('new-error', message || 'تعذّر الاتصال. تأكد من الإنترنت ثم أعد المحاولة.');
}

async function analyzeImage(file) {
  progressCard();
  const blob = await prepareImage(file);
  const form = new FormData();
  form.append('image', blob, 'page.jpg');
  const jwt = await token();
  const response = await fetch('/api/lesson/analyze', { method: 'POST', headers: { Authorization: `Bearer ${jwt}` }, body: form });
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error(payload?.error || 'تعذّر تحليل الصورة.');
  await afterAnalysis(payload);
}

async function analyzeText(text) {
  progressCard();
  const jwt = await token();
  const response = await fetch('/api/lesson/analyze', {
    method: 'POST',
    headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ text }),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error(payload?.error || 'تعذّر تحليل النص.');
  await afterAnalysis(payload);
}

async function afterAnalysis(payload) {
  state.lesson = payload.lesson;
  state.quiz = { index: 0, answers: [], saved: false };
  state.gemCost = Number(payload.gem_cost || payload.lesson?.gem_cost || 25);
  await loadLessons();

  if (state.unlimited) { await openPendingLesson(); autoQuiz(payload.lesson); return; }

  state.pendingLesson = payload.lesson;
  const stage = document.getElementById('stage');
  if (!stage) return go('lesson', { id: payload.lesson.id });
  const difficulty = payload.difficulty === 'hard' ? 'صعب' : payload.difficulty === 'easy' ? 'سهل' : 'متوسط';
  stage.innerHTML = `
    <div class="card gem-confirm">
      <div class="gem-confirm__badge">💎 ${state.gemCost}</div>
      <h3>الدرس جاهز، وتكلفته ${state.gemCost} جوهرة</h3>
      <p class="muted small">${esc(payload.lesson.title || 'درس')} · ${difficulty}</p>
      <p class="small">لديك ${AR(state.gems)} جوهرة. إن أكملت فسيُخصم ${AR(state.gemCost)}، وإن ألغيت فلن يُخصم شيء.</p>
      <div class="row" style="margin-top:14px">
        <button class="btn" data-action="confirm-lesson">أكمل · ${state.gemCost} 💎</button>
        <button class="btn btn--ghost" data-action="cancel-lesson">إلغاء</button>
      </div>
      <div id="gem-note" style="margin-top:12px"></div>
    </div>`;
}

async function openPendingLesson() {
  const lesson = state.pendingLesson || state.lesson;
  const cost = state.gemCost || 0;
  if (!state.unlimited && cost > 0) {
    try {
      const left = await rest('/rpc/sada_spend_gems', {
        method: 'POST',
        body: JSON.stringify({ p_amount: cost, p_lesson: lesson?.id || null }),
      });
      if (typeof left === 'number') state.gems = left;
    } catch {
      showError('gem-note', 'جواهرك لا تكفي لهذا الدرس. يمكنك تفعيل برو بلا حدود.');
      return;
    }
  }
  state.pendingLesson = null;
  go('lesson', { id: lesson.id });
}

async function cancelPendingLesson() {
  const id = state.pendingLesson?.id;
  state.pendingLesson = null;
  if (id) { try { await rest(`/sada_lessons?id=eq.${id}`, { method: 'DELETE' }); } catch { /* تجاهل */ } }
  await loadLessons();
  go('new', { mode: state.draft.mode || 'image' });
}

function proMessage(plan = 'month') {
  const price = plan === 'year' ? `${PRICES.year} جنيه سنويًا` : `${PRICES.month} جنيه شهريًا`;
  return `مرحبًا، أرغب في تفعيل مِداد برو.\nالخطة: ${price}\nالحساب: ${state.session?.user?.email || ''}\nالاسم: ${state.profile?.display_name || ''}`;
}

function proSheet(plan = 'month') {
  const link = `https://wa.me/${WHATSAPP}?text=${encodeURIComponent(proMessage(plan))}`;
  return `
  <div class="sheet" id="pro-sheet">
    <div class="sheet__card" data-stop="1">
      <button class="sheet__close" data-action="close-pro" aria-label="إغلاق">✕</button>
      <div class="sheet__kicker">مِداد برو</div>
      <h2>بلا قلوب ولا جواهر</h2>
      <ul class="sheet__list">
        <li>دروس بلا حد يومي، وبلا خصم جواهر</li>
        <li>قلوب بلا نهاية، وأسئلة إضافية لكل درس</li>
        <li>تحليل أعمق وملخصات أطول</li>
      </ul>
      <div class="plan-row">
        <button class="plan ${plan === 'month' ? 'is-on' : ''}" data-action="pick-plan" data-plan="month">
          <b>${PRICES.month} جنيه</b><span>شهريًا</span>
        </button>
        <button class="plan ${plan === 'year' ? 'is-on' : ''}" data-action="pick-plan" data-plan="year">
          <b>${PRICES.year} جنيه</b><span>سنويًا · وفّر ${PRICES.month * 12 - PRICES.year}</span>
        </button>
      </div>
      <div class="sheet__msg">
        <div class="sheet__msg-head">الرسالة الجاهزة</div>
        <pre>${esc(proMessage(plan))}</pre>
      </div>
      <a class="btn btn--block sheet__go" href="${link}" target="_blank" rel="noopener">اضغط للمتابعة على واتساب ←</a>
      <p class="small muted" style="margin-top:10px">ستُفتح محادثة واتساب مع ‎+20 10 32548312 والرسالة مكتوبة فيها جاهزة، أرسلها مباشرة.</p>
    </div>
  </div>`;
}

async function devGrant(unlimited) {
  const email = document.getElementById('dev-email')?.value.trim();
  const note = document.getElementById('dev-note');
  if (!email) { if (note) note.innerHTML = '<div class="alert">اكتب بريد الحساب.</div>'; return; }
  try {
    const result = await rest('/rpc/sada_admin_grant', {
      method: 'POST',
      body: JSON.stringify({ p_email: email, p_days: unlimited ? null : 30, p_unlimited: unlimited }),
    });
    const ok = String(JSON.stringify(result)).includes('ok');
    if (note) note.innerHTML = ok
      ? `<div class="alert alert--ok">تم: ${esc(email)} أصبح ${unlimited ? 'برو بلا حد' : 'برو ٣٠ يوم'}.</div>`
      : '<div class="alert">لا يوجد حساب بهذا البريد.</div>';
  } catch {
    if (note) note.innerHTML = '<div class="alert">تعذّر التنفيذ. تأكد من تشغيل ملف SQL الجديد.</div>';
  }
}

async function devRevoke() {
  const email = document.getElementById('dev-email')?.value.trim();
  const note = document.getElementById('dev-note');
  if (!email) return;
  try {
    await rest('/rpc/sada_admin_revoke', { method: 'POST', body: JSON.stringify({ p_email: email }) });
    if (note) note.innerHTML = `<div class="alert alert--ok">تم سحب برو من ${esc(email)}.</div>`;
  } catch {
    if (note) note.innerHTML = '<div class="alert">تعذّر التنفيذ.</div>';
  }
}

function devConsole() {
  return `
    <div class="card dev-console" style="margin-top:16px">
      <div class="dev-console__head"><span>لوحة المطوّر</span><span class="badge">صلاحيات كاملة</span></div>
      <p class="small muted">ارفع أي حساب لبرو بلا حد، أو اسحب الصلاحية.</p>
      <div class="field" style="margin:12px 0 10px">
        <label for="dev-email">بريد الحساب</label>
        <input class="input" id="dev-email" type="email" placeholder="name@example.com" autocomplete="off">
      </div>
      <div class="row">
        <button class="btn" data-action="dev-grant-unlimited">برو بلا حد</button>
        <button class="btn btn--ghost" data-action="dev-grant">برو ٣٠ يوم</button>
        <button class="btn btn--quiet" data-action="dev-revoke">سحب برو</button>
      </div>
      <div id="dev-note" style="margin-top:12px"></div>
      <div class="dev-broadcast">
        <div class="dev-console__head" style="margin-top:18px"><span>إعلان لكل الحسابات</span><span class="badge">بثّ عام</span></div>
        <p class="small muted">يصل كإشعار لكل المستخدمين، ويظهر في صفحة الإشعارات.</p>
        <div class="field" style="margin:12px 0 10px">
          <label for="broadcast-title">عنوان الإعلان</label>
          <input class="input" id="broadcast-title" placeholder="مثال: تحديث جديد في المنصة" maxlength="120">
        </div>
        <div class="field" style="margin-bottom:10px">
          <label for="broadcast-body">نص الإعلان</label>
          <textarea class="input" id="broadcast-body" rows="3" placeholder="اكتب ما تريد إبلاغه لكل الطلاب…" maxlength="1000"></textarea>
        </div>
        <button class="btn" data-action="broadcast">أرسل للجميع</button>
        <div id="broadcast-note" style="margin-top:10px"></div>
      </div>
    </div>`;
}

function openPro(plan = 'month') {
  document.getElementById('pro-sheet')?.remove();
  document.body.insertAdjacentHTML('beforeend', proSheet(plan));
}

function closePro() {
  document.getElementById('pro-sheet')?.remove();
}

async function loadLessons() {
  try { state.lessons = await rest('/sada_lessons?select=id,title,subject,score,created_at&order=created_at.desc&limit=50') || []; }
  catch { state.lessons = []; }
}

async function loadLesson(id) {
  const rows = await rest(`/sada_lessons?id=eq.${id}&select=*`);
  state.lesson = rows?.[0] || null;
  state.quiz = { index: 0, answers: [], saved: false };
  return state.lesson;
}

/* --------------------------------- الصوت --------------------------------- */

const recorder = {
  media: null, chunks: [], startedAt: 0, timer: null, stream: null,
  ctx: null, analyser: null, raf: 0, blob: null, url: '', busy: false,
};

function drawWaveIdle() {
  const canvas = document.getElementById('rec-wave');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const { width, height } = canvas;
  ctx.clearRect(0, 0, width, height);
  const bars = 40;
  const gap = width / bars;
  ctx.fillStyle = 'rgba(57,123,93,.16)';
  for (let i = 0; i < bars; i += 1) {
    const h = 14 + Math.sin(i / 2.1) * 7 + Math.sin(i / 5.3) * 4;
    ctx.beginPath();
    ctx.roundRect(i * gap + gap * 0.3, (height - h) / 2, gap * 0.4, h, 3);
    ctx.fill();
  }
}

function startWave(stream) {
  const canvas = document.getElementById('rec-wave');
  if (!canvas) return;
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return;
  recorder.ctx = new AudioCtx();
  const source = recorder.ctx.createMediaStreamSource(stream);
  recorder.analyser = recorder.ctx.createAnalyser();
  recorder.analyser.fftSize = 256;
  recorder.analyser.smoothingTimeConstant = 0.75;
  source.connect(recorder.analyser);
  const data = new Uint8Array(recorder.analyser.frequencyBinCount);
  const ctx = canvas.getContext('2d');
  const { width, height } = canvas;
  const bars = 56;
  const gap = width / bars;
  const tick = () => {
    recorder.analyser.getByteFrequencyData(data);
    ctx.clearRect(0, 0, width, height);
    for (let i = 0; i < bars; i += 1) {
      const value = data[Math.floor((i / bars) * data.length)] / 255;
      const h = Math.max(6, value * height * 0.92);
      const grad = ctx.createLinearGradient(0, height / 2 - h / 2, 0, height / 2 + h / 2);
      grad.addColorStop(0, '#7FB89E');
      grad.addColorStop(0.5, '#397B5D');
      grad.addColorStop(1, '#7FB89E');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.roundRect(i * gap + gap * 0.28, (height - h) / 2, gap * 0.44, h, 3);
      ctx.fill();
    }
    recorder.raf = requestAnimationFrame(tick);
  };
  tick();
}

function stopWave() {
  cancelAnimationFrame(recorder.raf);
  recorder.raf = 0;
  recorder.ctx?.close().catch(() => {});
  recorder.ctx = null;
  recorder.analyser = null;
  drawWaveIdle();
}

async function toggleRecording() {
  if (recorder.media) return stopRecording();
  if (recorder.busy) return;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    recorder.stream = stream;
    const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : '';
    recorder.media = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    recorder.chunks = [];
    recorder.media.ondataavailable = (e) => { if (e.data?.size) recorder.chunks.push(e.data); };
    recorder.media.onstop = () => onRecordingDone(stream);
    recorder.media.start(500);
    recorder.startedAt = Date.now();
    document.getElementById('recorder')?.classList.add('is-live');
    const hint = document.getElementById('rec-hint');
    if (hint) hint.textContent = 'جارٍ التسجيل… اضغط مرة أخرى للإيقاف.';
    const btn = document.querySelector('[data-action="toggle-recording"]');
    btn?.classList.add('is-live');
    if (btn) btn.setAttribute('aria-label', 'إيقاف التسجيل');
    startWave(stream);
    recorder.timer = setInterval(() => {
      const t = document.getElementById('timer');
      if (t) t.textContent = fmtClock(Math.floor((Date.now() - recorder.startedAt) / 1000));
    }, 500);
  } catch {
    showError('new-error', 'نحتاج إذن الميكروفون. اسمح به من إعدادات المتصفح ثم أعد المحاولة.');
  }
}

function stopRecording() {
  recorder.media?.stop();
  clearInterval(recorder.timer);
  recorder.timer = null;
  stopWave();
  const btn = document.querySelector('[data-action="toggle-recording"]');
  btn?.classList.remove('is-live');
  if (btn) btn.setAttribute('aria-label', 'ابدأ التسجيل');
  document.getElementById('recorder')?.classList.remove('is-live');
}

async function onRecordingDone(stream) {
  stream.getTracks().forEach((t) => t.stop());
  recorder.stream = null;
  recorder.media = null;
  const seconds = Math.max(1, Math.round((Date.now() - recorder.startedAt) / 1000));
  const blob = new Blob(recorder.chunks, { type: 'audio/webm' });
  if (blob.size < 1000) return showError('new-error', 'التسجيل قصير جدًا. تحدّث عشر ثوانٍ على الأقل.');
  if (recorder.url) URL.revokeObjectURL(recorder.url);
  recorder.blob = blob;
  recorder.url = URL.createObjectURL(blob);
  state.draft.audio = blob;
  const hint = document.getElementById('rec-hint');
  if (hint) hint.textContent = 'تم التسجيل. يمكنك سماعه، أو تفريغه إلى نص، أو تسجيل جديد.';
  const box = document.getElementById('rec-result');
  if (!box) return;
  box.classList.remove('hidden');
  box.innerHTML = `
    <div class="rec-result__head"><strong>تسجيلك جاهز</strong><span>${fmtClock(seconds)} · ${Math.max(1, Math.round(blob.size / 1024))} كيلوبايت</span></div>
    <div class="player" data-player data-duration="${seconds}">
      <button class="player__play" type="button" aria-label="تشغيل التسجيل">
        <svg class="player__ico player__ico--play" viewBox="0 0 24 24" aria-hidden="true"><path d="M8.5 5.6v12.8l10.2-6.4z"/></svg>
        <svg class="player__ico player__ico--pause" viewBox="0 0 24 24" aria-hidden="true"><rect x="7.5" y="5.5" width="3.6" height="13" rx="1.4"/><rect x="12.9" y="5.5" width="3.6" height="13" rx="1.4"/></svg>
      </button>
      <div class="player__track" role="slider" tabindex="0" aria-label="موضع التشغيل"><span class="player__fill"></span></div>
      <span class="player__time">00:00 / 00:00</span>
      <audio src="${recorder.url}" preload="metadata"></audio>
    </div>
    <div class="field">
      <label for="rec-text">نص التسجيل</label>
      <textarea class="input" id="rec-text" rows="5" placeholder="جارٍ تفريغ التسجيل…">${esc(state.draft.transcript || '')}</textarea>
      <p class="rec-result__note" id="rec-note">يمكنك تعديل النص قبل الشرح.</p>
    </div>
    <div class="rec-result__actions">
      <button class="btn" data-action="analyze-text">اشرح لي الدرس</button>
      <button class="btn btn--ghost" data-action="transcribe-recording">أعد التفريغ</button>
      <button class="btn btn--ghost" data-action="reset-recording">تسجيل جديد</button>
    </div>`;
  bindPlayer();
  box.scrollIntoView({ behavior: 'smooth', block: 'center' });
  if (!state.draft.transcript) transcribeRecording();
}

function bindPlayer() {
  const wrap = document.querySelector('[data-player]');
  if (!wrap) return;
  const audio = wrap.querySelector('audio');
  const fill = wrap.querySelector('.player__fill');
  const time = wrap.querySelector('.player__time');
  const btn = wrap.querySelector('.player__play');
  const track = wrap.querySelector('.player__track');
  if (!audio || !fill || !time || !btn || !track) return;
  const clock = (v) => {
    const total = Number.isFinite(v) ? Math.floor(v) : 0;
    return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
  };
  const totalSeconds = () => {
    if (Number.isFinite(audio.duration) && audio.duration > 0) return audio.duration;
    return Number(wrap.dataset.duration) || 0;
  };
  const sync = () => {
    const dur = totalSeconds();
    fill.style.width = dur ? `${Math.min(100, (audio.currentTime / dur) * 100)}%` : '0%';
    time.textContent = `${clock(audio.currentTime)} / ${clock(dur)}`;
  };
  const setPlaying = (on) => {
    wrap.classList.toggle('is-playing', on);
    btn.setAttribute('aria-label', on ? 'إيقاف مؤقت' : 'تشغيل التسجيل');
  };
  audio.addEventListener('timeupdate', sync);
  audio.addEventListener('loadedmetadata', sync);
  audio.addEventListener('ended', () => setPlaying(false));
  btn.addEventListener('click', () => {
    if (audio.paused) { audio.play().then(() => setPlaying(true)).catch(() => setPlaying(false)); }
    else { audio.pause(); setPlaying(false); }
  });
  const seek = (event) => {
    const dur = totalSeconds();
    if (!dur) return;
    const box = track.getBoundingClientRect();
    const rtl = getComputedStyle(track).direction === 'rtl';
    const raw = rtl ? (box.right - event.clientX) / box.width : (event.clientX - box.left) / box.width;
    audio.currentTime = Math.min(1, Math.max(0, raw)) * dur;
    sync();
  };
  track.addEventListener('click', seek);
  track.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const step = event.key === 'ArrowRight' ? 5 : -5;
    audio.currentTime = Math.max(0, Math.min(totalSeconds(), audio.currentTime + step));
    sync();
  });
  sync();
}

function resetRecording() {
  state.draft.transcript = '';
  state.draft.audio = null;
  if (recorder.url) URL.revokeObjectURL(recorder.url);
  recorder.url = '';
  recorder.blob = null;
  const box = document.getElementById('rec-result');
  if (box) { box.classList.add('hidden'); box.innerHTML = ''; }
  const t = document.getElementById('timer');
  if (t) t.textContent = '00:00';
  const hint = document.getElementById('rec-hint');
  if (hint) hint.textContent = 'اضغط الميكروفون وابدأ الشرح بصوتك.';
  drawWaveIdle();
}

async function transcribeRecording() {
  if (!recorder.blob || recorder.busy) return;
  const note = document.getElementById('rec-note');
  const area = document.getElementById('rec-text');
  recorder.busy = true;
  if (note) note.textContent = 'جارٍ تحويل التسجيل إلى نص…';
  try {
    const text = await transcribe(recorder.blob);
    if (!text) throw new Error('لم نتمكّن من فهم التسجيل. اكتب النص بنفسك أو أعد التسجيل في مكان أهدأ.');
    state.draft.transcript = text;
    if (area) area.value = text;
    if (note) note.textContent = 'تم التفريغ. راجع النص وعدّله إن احتجت، ثم اضغط «اشرح لي الدرس».';
  } catch (error) {
    if (note) note.textContent = `${error.message} يمكنك كتابة ما قلته في الصندوق أعلاه ثم المتابعة.`;
  } finally {
    recorder.busy = false;
  }
}

async function transcribe(blob) {
  const jwt = await token();
  const response = await fetch('/api/lesson/transcribe', {
    method: 'POST',
    headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': blob.type || 'audio/webm' },
    body: blob,
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error(payload?.error || 'تعذّر تفريغ التسجيل الصوتي.');
  return findText(payload) || payload?.text || '';
}

function findText(value, depth = 0) {
  if (depth > 4 || value == null) return '';
  if (typeof value === 'string') return value.trim();
  if (Array.isArray(value)) { for (const v of value) { const r = findText(v, depth + 1); if (r) return r; } return ''; }
  if (typeof value !== 'object') return '';
  for (const key of ['transcript', 'text', 'transcription', 'result', 'data', 'output']) {
    if (key in value) { const r = findText(value[key], depth + 1); if (r) return r; }
  }
  return '';
}

/* -------------------------------- الأسئلة -------------------------------- */

// بعد فتح الدرس الجديد تُنشأ أسئلته تلقائيًا
function autoQuiz(lesson, tries = 20) {
  if (state.lesson?.id === lesson.id && state.lesson.quiz?.length) return;
  if (state.lesson?.id === lesson.id && document.getElementById('quiz')) { makeQuiz(); return; }
  if (tries > 0) setTimeout(() => autoQuiz(lesson, tries - 1), 500);
}

async function makeQuiz() {
  const box = document.getElementById('quiz');
  if (box) box.innerHTML = `<div class="skeleton"></div><div class="skeleton"></div>`;
  const jwt = await token();
  const response = await fetch('/api/lesson/questions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ lesson_id: state.lesson.id }),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    if (box) box.innerHTML = `<div class="alert">${esc(payload?.error || 'تعذّر إنشاء الأسئلة.')}</div><button class="btn" data-action="make-quiz">أعد المحاولة</button>`;
    return;
  }
  state.lesson.quiz = payload.quiz;
  state.quiz = { index: 0, answers: [], saved: false };
  if (box) box.innerHTML = quizShell(payload.quiz);
  updateQuizProgress();
}

async function loseHeart() {
  if (state.unlimited) return state.hearts;
  try {
    const left = await rest('/rpc/sada_lose_heart', { method: 'POST', body: '{}' });
    if (typeof left === 'number') state.hearts = left;
  } catch { state.hearts = Math.max(0, state.hearts - 1); }
  const chip = document.querySelector('.wallet-chip--hearts b');
  if (chip) chip.textContent = String(state.hearts);
  const side = document.getElementById('hearts-left');
  if (side) side.textContent = String(state.hearts);
  return state.hearts;
}

function answer(value) {
  const quiz = state.lesson.quiz || [];
  const q = quiz[state.quiz.index];
  if (!q) return;
  const correct = isCorrect(q, value);
  state.quiz.answers.push({ question: q.question, value, correct });
  showFeedback(q, correct);
  document.querySelectorAll('.quiz__option').forEach((btn) => {
    btn.disabled = true;
    if (isCorrect(q, btn.dataset.value)) btn.classList.add('is-correct');
    else if (normalizeAnswer(btn.dataset.value) === normalizeAnswer(value)) btn.classList.add('is-wrong');
  });
  if (!correct) loseHeart().then((left) => { if (left === 0) setTimeout(() => openPro(), 1500); });
  setTimeout(nextQuestion, correct ? 900 : 2600);
}

function showFeedback(q, correct) {
  const box = document.getElementById('quiz-feedback');
  if (!box) return;
  box.innerHTML = `<div class="quiz__feedback">
    <strong style="color:${correct ? 'var(--accent)' : 'var(--danger)'}">${correct ? 'صح' : 'الإجابة الصح: ' + esc(q.answer)}</strong>
    ${q.explanation ? `<p class="muted" style="margin-top:var(--s-2)">${esc(q.explanation)}</p>` : ''}
  </div>`;
}

function nextQuestion() {
  state.quiz.index += 1;
  const quiz = state.lesson.quiz || [];
  const box = document.getElementById('quiz');
  if (!box) return;
  box.innerHTML = quizShell(quiz);
  updateQuizProgress();
  if (state.quiz.index >= quiz.length) saveQuiz();
}

function updateQuizProgress() {
  const node = document.getElementById('quiz-progress');
  const quiz = state.lesson?.quiz || [];
  if (node && quiz.length) node.textContent = state.quiz.index >= quiz.length ? 'اكتمل' : `سؤال ${state.quiz.index + 1} من ${quiz.length}`;
}

async function saveQuiz() {
  if (state.quiz.saved) return;
  state.quiz.saved = true;
  const correct = state.quiz.answers.filter((a) => a.correct).length;
  const total = state.quiz.answers.length || 1;
  const score = Math.round((correct / total) * 100);
  try {
    await rest('/sada_quiz_attempts', {
      method: 'POST',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify(state.quiz.answers.map((a) => ({
        lesson_id: state.lesson.id,
        question: a.question,
        answer: a.value,
        correct: a.correct,
      }))),
    });
    await rest(`/sada_lessons?id=eq.${state.lesson.id}`, { method: 'PATCH', body: JSON.stringify({ score }) });
    await rest('/rpc/add_xp', { method: 'POST', body: JSON.stringify({ amount: correct * 10 }) });
    await loadProfile();
  } catch { /* النتيجة مش حرجة */ }
}

/* ---------------------------------- نُوّة --------------------------------- */

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function assistantRender() {
  const panel = document.getElementById('assistant');
  if (panel) panel.classList.toggle('is-open', !!state.assistant.open);
  const box = document.getElementById('assistant-msgs');
  if (box) {
    box.innerHTML = assistantMessages(state);
    box.scrollTop = box.scrollHeight;
  }
}

function pushAssistant(role, text) {
  state.assistant.messages.push({ role, text });
  assistantRender();
}

function toggleAssistant() {
  state.assistant.open = !state.assistant.open;
  if (state.assistant.open && !state.assistant.messages.length) {
    const greeting = state.profile?.display_name
      ? `أهلًا ${state.profile.display_name}! أنا نُوّة. اسألني عن أي درس، أو قل لي ما نريد أن نفهمه اليوم.`
      : NAWWA_GREETINGS[0];
    state.assistant.messages.push({ role: 'nawwa', text: greeting });
  }
  assistantRender();
  if (state.assistant.open) setTimeout(() => document.getElementById('assistant-input')?.focus(), 60);
}

async function askNawwa(raw) {
  const text = String(raw || '').trim();
  if (!text) return;
  if (!state.assistant.open) state.assistant.open = true;
  pushAssistant('user', text);
  state.assistant.busy = true;
  assistantRender();

  let reply = '';
  try {
    if (!state.session) {
      await sleep(520);
      reply = localAnswer(text);
    } else {
      const jwt = await token();
      const response = await fetch('/api/lesson/chat', {
        method: 'POST',
        headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ lesson_id: state.lesson?.id || null, message: text }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(payload?.error || 'chat failed');
      reply = String(payload?.reply || '').trim() || localAnswer(text);
    }
  } catch {
    reply = localAnswer(text);
  }

  state.assistant.busy = false;
  state.assistant.mood = 'happy';
  pushAssistant('nawwa', reply);
}

/* ---------------------------- المجتمع: البيانات ---------------------------- */

const LOCAL_NOTES_KEY = 'midad.notes.local';

function localNotes() {
  try { return JSON.parse(localStorage.getItem(LOCAL_NOTES_KEY) || '[]'); } catch { return []; }
}

function saveLocalNotes(notes) {
  try { localStorage.setItem(LOCAL_NOTES_KEY, JSON.stringify(notes)); } catch { /* تجاهل */ }
}

function socialFail(error, message) {
  state.socialError = message || 'تعذّر إتمام العملية حاليًا. حاول مرة أخرى لاحقًا.';
  if (error) console.warn('social:', error.message || error);
}

async function loadNotes() {
  try {
    const rows = await rest('/sada_notes?select=*&order=pinned.desc,updated_at.desc&limit=200');
    state.notes = Array.isArray(rows) ? rows : [];
    state.socialError = '';
  } catch (error) {
    state.notes = localNotes();
    socialFail(error, 'تعذّر إتمام العملية حاليًا. حاول مرة أخرى لاحقًا.');
  }
  return state.notes;
}

async function loadFriends() {
  try {
    const rows = await rest('/rpc/sada_friend_list', { method: 'POST', body: '{}' }) || [];
    state.friends = {
      list: rows.filter((row) => row.status === 'accepted'),
      incoming: rows.filter((row) => row.status === 'pending' && row.direction === 'in'),
      outgoing: rows.filter((row) => row.status === 'pending' && row.direction === 'out'),
    };
  } catch (error) {
    state.friends = { list: [], incoming: [], outgoing: [] };
    socialFail(error, 'تعذّر إتمام العملية حاليًا. حاول مرة أخرى لاحقًا.');
  }
  return state.friends;
}

async function searchFriends(query) {
  const q = String(query || '').trim();
  state.friendQuery = q;
  state.friendSearched = true;
  if (!q) { state.friendResults = []; return; }
  try {
    state.friendResults = await rest('/rpc/sada_search_users', { method: 'POST', body: JSON.stringify({ p_q: q }) }) || [];
  } catch (error) {
    state.friendResults = [];
    socialFail(error, 'تعذّر إتمام العملية حاليًا. حاول مرة أخرى لاحقًا.');
  }
}

async function addFriend(id) {
  if (!id) return;
  try {
    await loadFriends();
    const has = (list) => (list || []).some((row) => row.id === id);
    if (has(state.friends.incoming)) return respondFriend(id, true); // هو أرسل لك بالفعل: اقبل
    if (has(state.friends.list) || has(state.friends.outgoing)) return render();
    await rest('/sada_friendships', {
      method: 'POST',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ addressee: id }),
    });
    await loadFriends();
    await loadBadges();
  } catch (error) { socialFail(error, `تعذّر إرسال طلب الصداقة: ${error.message}`); }
  render();
}

async function respondFriend(id, accept) {
  try {
    await rest('/rpc/sada_respond_friend', { method: 'POST', body: JSON.stringify({ p_id: id, p_accept: accept }) });
    await loadFriends();
    await loadBadges();
  } catch (error) { socialFail(error); }
  render();
}

async function removeFriend(id) {
  try {
    await rest('/rpc/sada_remove_friend', { method: 'POST', body: JSON.stringify({ p_id: id }) });
    await loadFriends();
    await loadBadges();
  } catch (error) { socialFail(error); }
  render();
}

async function loadConversations() {
  try {
    state.conversations = await rest('/rpc/sada_thread_list', { method: 'POST', body: '{}' }) || [];
  } catch (error) {
    state.conversations = [];
    socialFail(error, 'تعذّر إتمام العملية حاليًا. حاول مرة أخرى لاحقًا.');
  }
  return state.conversations;
}

async function openConversation(id) {
  const conv = (state.conversations || []).find((item) => item.id === id) || { id, kind: 'dm', title: 'محادثة' };
  state.activeConv = conv;
  state.messages = [];
  render();
  await loadMessages(id);
  try { await rest('/rpc/sada_mark_read', { method: 'POST', body: JSON.stringify({ p_conv: id }) }); } catch { /* تجاهل */ }
  await loadBadges();
  const badge = document.querySelector('.nav-badge');
  if (badge) render();
}

async function loadMessages(id = state.activeConv?.id) {
  if (!id) return;
  try {
    state.messages = await rest('/rpc/sada_thread_messages', { method: 'POST', body: JSON.stringify({ p_conv: id }) }) || [];
  } catch (error) {
    state.messages = [];
    socialFail(error);
  }
  const box = document.getElementById('thread-body');
  if (box && state.route.name === 'messages') {
    const temp = document.createElement('div');
    temp.innerHTML = messagesPage(state);
    const fresh = temp.querySelector('#thread-body');
    if (fresh) box.innerHTML = fresh.innerHTML;
    box.scrollTop = box.scrollHeight;
  }
}

async function sendMessage(text) {
  const check = validateMessage(text);
  const id = state.activeConv?.id;
  if (!id) return;
  if (!check.ok) return;
  const input = document.getElementById('thread-input');
  if (input) input.value = '';
  try {
    await rest('/rpc/sada_send_message', { method: 'POST', body: JSON.stringify({ p_conv: id, p_body: check.text }) });
    await loadMessages(id);
    await loadConversations();
    const box = document.getElementById('thread-body');
    if (box) box.scrollTop = box.scrollHeight;
  } catch (error) { socialFail(error, 'تعذّر إتمام العملية حاليًا. حاول مرة أخرى لاحقًا.'); }
}

async function startDm(otherId) {
  try {
    const convId = await rest('/rpc/sada_open_dm', { method: 'POST', body: JSON.stringify({ p_other: otherId }) });
    await loadConversations();
    go('messages');
    if (convId) await openConversation(convId);
  } catch (error) { socialFail(error, 'تعذّر فتح المحادثة.'); }
}

function groupDialog() {
  const friends = state.friends?.list || [];
  document.getElementById('group-dialog')?.remove();
  document.body.insertAdjacentHTML('beforeend', `
    <div class="sheet" id="group-dialog">
      <div class="sheet__card" data-stop="1">
        <button class="sheet__close" data-action="close-group" aria-label="إغلاق">✕</button>
        <div class="sheet__kicker">مجموعة مراجعة</div>
        <h2>أنشئ مجموعة جديدة</h2>
        <p class="small muted">اجمع أصدقاءك في مجموعة، وذاكروا معًا في مكان واحد.</p>
        <div class="field" style="margin-top:14px">
          <label for="group-title">اسم المجموعة</label>
          <input class="input" id="group-title" placeholder="مثال: مراجعة الأحياء" maxlength="80">
        </div>
        <div class="section-label" style="padding-inline:0">أضف أصدقاءك</div>
        ${friends.length
          ? `<div class="group-picker">${friends.map((friend) => `<label class="group-pick"><input type="checkbox" value="${esc(friend.id)}"><span>${esc(friend.display_name)}</span></label>`).join('')}</div>`
          : '<div class="empty compact-empty">لا أصدقاء بعد. أضف صديقًا أولًا من صفحة الأصدقاء.</div>'}
        <div class="row" style="margin-top:16px">
          <button class="btn" data-action="create-group">إنشاء المجموعة</button>
          <button class="btn btn--ghost" data-action="close-group">إلغاء</button>
        </div>
        <div id="group-note" style="margin-top:10px"></div>
      </div>
    </div>`);
}

async function createGroup() {
  const title = document.getElementById('group-title')?.value.trim();
  const members = [...document.querySelectorAll('.group-pick input:checked')].map((input) => input.value);
  if (!title) return showError('group-note', 'اكتب اسمًا للمجموعة.');
  if (!members.length) return showError('group-note', 'اختر صديقًا واحدًا على الأقل.');
  try {
    const convId = await rest('/rpc/sada_create_group', { method: 'POST', body: JSON.stringify({ p_title: title, p_members: members }) });
    document.getElementById('group-dialog')?.remove();
    await loadConversations();
    go('messages');
    if (convId) await openConversation(convId);
  } catch (error) { showError('group-note', 'تعذّر إتمام العملية حاليًا. حاول مرة أخرى لاحقًا.'); }
}

async function loadNotifications() {
  try {
    state.notifications = await rest('/sada_notifications?select=*&order=created_at.desc&limit=60') || [];
  } catch (error) {
    state.notifications = [];
    socialFail(error, 'تعذّر إتمام العملية حاليًا. حاول مرة أخرى لاحقًا.');
  }
  return state.notifications;
}

async function loadBadges() {
  if (!state.session) return state.badges;
  try {
    const rows = await rest('/rpc/sada_badges', { method: 'POST', body: '{}' });
    const row = Array.isArray(rows) ? rows[0] : rows;
    if (row) {
      state.badges = {
        friends: Number(row.friends) || 0,
        requests: Number(row.requests) || 0,
        messages: Number(row.messages) || 0,
        notifications: Number(row.notifications) || 0,
      };
    }
  } catch { /* مخطط قديم: لا شيء */ }
  return state.badges;
}

async function markAllRead() {
  try {
    await rest('/rpc/sada_mark_notifications_read', { method: 'POST', body: '{}' });
    await loadNotifications();
    await loadBadges();
  } catch (error) { socialFail(error); }
  render();
}

async function readOne(id) {
  try {
    await rest(`/sada_notifications?id=eq.${id}`, { method: 'PATCH', body: JSON.stringify({ read: true }) });
    const item = state.notifications.find((note) => note.id === id);
    if (item) item.read = true;
    await loadBadges();
  } catch (error) { socialFail(error); }
  render();
}

async function saveNote() {
  const title = document.getElementById('note-title')?.value ?? '';
  const body = document.getElementById('note-body')?.value ?? '';
  const tags = String(document.getElementById('note-tags')?.value || '')
    .split(/[،,]/).map((tag) => tag.trim()).filter(Boolean).slice(0, 6);
  const lessonId = document.getElementById('note-lesson')?.value || null;
  const check = validateNote(title, body);
  const hint = document.getElementById('note-note');
  if (!check.ok) { if (hint) hint.textContent = check.error; return; }
  const draft = state.noteDraft || {};
  const payload = {
    title: check.title,
    body: check.body,
    tags,
    color: draft.color || 'sage',
    pinned: !!draft.pinned,
    lesson_id: lessonId,
  };
  try {
    if (draft.id && !String(draft.id).startsWith('local-')) {
      await rest(`/sada_notes?id=eq.${draft.id}`, { method: 'PATCH', body: JSON.stringify({ ...payload, updated_at: new Date().toISOString() }) });
    } else {
      const rows = await rest('/sada_notes', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify(payload) });
      const created = Array.isArray(rows) ? rows[0] : rows;
      if (created?.id) state.noteDraft = { ...payload, id: created.id, created_at: created.created_at };
    }
    await loadNotes();
    const updated = state.notes.find((note) => note.id === state.noteDraft?.id);
    state.noteDraft = updated ? { ...updated } : null;
    render();
    const after = document.getElementById('note-note');
    if (after) after.textContent = 'تم الحفظ.';
  } catch (error) {
    const local = localNotes();
    if (draft.id) {
      const index = local.findIndex((note) => note.id === draft.id);
      const merged = { ...(local[index] || {}), ...payload, id: draft.id, updated_at: new Date().toISOString() };
      if (index >= 0) local[index] = merged; else local.unshift(merged);
    } else {
      local.unshift({ ...payload, id: `local-${Date.now()}`, created_at: new Date().toISOString(), updated_at: new Date().toISOString() });
    }
    saveLocalNotes(local);
    state.notes = local;
    state.noteDraft = local[0] ? { ...local[0] } : null;
    socialFail(error, 'تعذّر إتمام العملية حاليًا. حاول مرة أخرى لاحقًا.');
    render();
  }
}

async function deleteNote() {
  const id = state.noteDraft?.id;
  if (!id) return;
  try {
    if (!String(id).startsWith('local-')) await rest(`/sada_notes?id=eq.${id}`, { method: 'DELETE' });
  } catch (error) { socialFail(error); }
  const local = localNotes().filter((note) => note.id !== id);
  saveLocalNotes(local);
  state.notes = state.notes.filter((note) => note.id !== id);
  state.noteDraft = null;
  render();
}

async function completeOnboarding() {
  const goal = Number(state.onboarding?.goal) || 3;
  const interests = state.onboarding?.interests || [];
  try {
    await rest('/rpc/sada_complete_onboarding', { method: 'POST', body: JSON.stringify({ p_goal: goal, p_interests: interests }) });
    await loadProfile();
    await loadBadges();
    await loadNotifications();
  } catch (error) {
    try {
      await rest(`/sada_profiles?id=eq.${state.session.user.id}`, { method: 'PATCH', body: JSON.stringify({ daily_goal: goal, onboarding_done: true }) });
    } catch { /* تجاهل */ }
    socialFail(error, 'تعذّر إتمام العملية حاليًا. حاول مرة أخرى لاحقًا.');
  }
  state.onboarding.step = 0;
  go('home');
}

async function broadcastNotice() {
  const title = document.getElementById('broadcast-title')?.value.trim();
  const body = document.getElementById('broadcast-body')?.value.trim();
  const note = document.getElementById('broadcast-note');
  if (!title) { if (note) note.innerHTML = '<div class="alert">اكتب عنوان الإعلان.</div>'; return; }
  try {
    const sent = await rest('/rpc/sada_broadcast', { method: 'POST', body: JSON.stringify({ p_title: title, p_body: body || '' }) });
    if (note) note.innerHTML = `<div class="alert alert--ok">أُرسل الإعلان إلى ${AR(sent)} حسابًا.</div>`;
    const titleInput = document.getElementById('broadcast-title');
    const bodyInput = document.getElementById('broadcast-body');
    if (titleInput) titleInput.value = '';
    if (bodyInput) bodyInput.value = '';
  } catch {
    if (note) note.innerHTML = '<div class="alert">تعذّر إتمام العملية حاليًا. حاول مرة أخرى لاحقًا.</div>';
  }
}

/* ------------------------------ التحديث الدوري ------------------------------ */

function startPolling() {
  clearInterval(state.pollTimer);
  state.pollTimer = setInterval(async () => {
    if (!state.session || document.hidden) return;
    const route = state.route.name;
    if (route === 'messages') {
      await loadConversations();
      if (state.activeConv) await loadMessages(state.activeConv.id);
      const list = document.querySelector('.conv-list');
      if (list) {
        const temp = document.createElement('div');
        temp.innerHTML = messagesPage(state);
        const fresh = temp.querySelector('.conv-list');
        if (fresh) list.innerHTML = fresh.innerHTML;
      }
    }
    if (route === 'notifications') {
      await loadNotifications();
      const panel = document.querySelector('.notif-panel');
      if (panel) {
        const temp = document.createElement('div');
        temp.innerHTML = notificationsPage(state);
        const fresh = temp.querySelector('.notif-panel');
        if (fresh) panel.innerHTML = fresh.innerHTML;
      }
    }
    await loadBadges();
  }, 20000);
}

/* -------------------------------- الأحداث -------------------------------- */

function captureNoteDraft() {
  if (!state.noteDraft) return;
  const title = document.getElementById('note-title');
  const body = document.getElementById('note-body');
  const tags = document.getElementById('note-tags');
  if (title) state.noteDraft.title = title.value;
  if (body) state.noteDraft.body = body.value;
  if (tags) state.noteDraft.tags = tags.value.split(/[،,]/).map((tag) => tag.trim()).filter(Boolean);
}

function showError(id, message) {
  const node = document.getElementById(id);
  if (node) node.innerHTML = `<div class="alert">${esc(message)}</div>`;
}

function render() {
  const { name, params } = state.route;
  const root = app();
  if (!root) return;
  root.hidden = false;
  if (!state.session && !['login', 'signup'].includes(name)) state.route = { name: 'login', params: {} };

  const routes = {
    login: loginPage, signup: signupPage, welcome: () => welcomePage(state), home: homePage, new: newPage,
    lesson: lessonPage, library: libraryPage, profile: profilePage, leaderboard: leaderboardPage,
    progress: progressPage, schedule: schedulePage, user: userPage,
    notes: () => shell('notes', 'ملاحظاتي', notesPage(state)),
    friends: () => shell('friends', 'الأصدقاء', friendsPage(state)),
    messages: () => shell('messages', 'المحادثات', messagesPage(state)),
    notifications: () => shell('notifications', 'الإشعارات', notificationsPage(state)),
  };
  root.innerHTML = (routes[state.route.name] || homePage)();
  bind(params);
  if (state.route.name !== 'welcome') window.scrollTo({ top: 0 });
}

function bind(params) {
  const name = state.route.name;

  if (name === 'login') {
    document.getElementById('login-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = e.target.querySelector('button');
      btn.disabled = true;
      try {
        await signIn($('#email').value.trim(), $('#password').value);
        await loadProfile();
        await loadLessons();
        await loadBadges();
        if (state.profile && state.profile.onboarding_done === false) go('welcome');
        else go('home');
      } catch {
        showError('auth-error', 'البريد أو كلمة المرور غير صحيحة.');
        btn.disabled = false;
      }
    });
  }

  if (name === 'signup') {
    document.getElementById('signup-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = e.target.querySelector('button');
      btn.disabled = true;
      try {
        const ready = await signUp($('#email').value.trim(), $('#password').value, $('#name').value.trim());
        if (!ready) {
          showError('auth-error', 'تم إنشاء الحساب. تحقّق من بريدك لتأكيده، ثم سجّل الدخول.');
          btn.disabled = false;
          return;
        }
        await loadProfile();
        state.onboarding = { step: 0, goal: Number(state.profile?.daily_goal) || 3, interests: [] };
        go('welcome');
      } catch (error) {
        showError('auth-error', error.message || 'تعذر إنشاء الحساب.');
        btn.disabled = false;
      }
    });
  }

  if (name === 'profile') {
    const avatarInput = document.getElementById('avatar-file');
    avatarInput?.addEventListener('change', () => uploadAvatar(avatarInput.files?.[0]));
  }

  if (name === 'new') {
    bindImageStage();
    if (state.draft.mode === 'voice') drawWaveIdle();
    const art = document.getElementById('create-art');
    if (art && !art.dataset.ready) {
      art.dataset.ready = '1';
      art.innerHTML = nawwaSvg({ size: 176, mood: 'wave' });
    }
    const area = document.getElementById('note');
    area?.addEventListener('input', () => {
      const counter = document.getElementById('text-count');
      if (counter) counter.textContent = `${area.value.trim().length} حرفًا`;
    });
  }

  if (state.session) fetchAttemptsLeft();
  if (name === 'leaderboard') loadLeaderboard();

  if (name === 'notes' && !state.notes.length) loadNotes().then(render);
  if (name === 'friends' && !state.socialLoaded) loadFriends().then(() => { state.socialLoaded = true; render(); });
  if (name === 'friends' && !state.shareLink && state.session) state.shareLink = `${location.origin}/u/${state.session.user.id}`;
  if (name === 'messages' && !state.conversations.length) loadConversations().then(render);
  if (name === 'notifications' && !state.notifications.length) loadNotifications().then(render);
  if (['home', 'friends', 'messages', 'notifications', 'profile'].includes(name) && state.session && !state.badgesLoaded) {
    state.badgesLoaded = true;
    loadBadges().then(render);
  }

  const assistantForm = document.getElementById('assistant-form');
  assistantForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    const input = document.getElementById('assistant-input');
    const value = input?.value.trim();
    if (!value) return;
    input.value = '';
    askNawwa(value);
  });

  const threadForm = document.getElementById('thread-form');
  threadForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    const input = document.getElementById('thread-input');
    const value = input?.value.trim();
    if (!value) return;
    sendMessage(value);
  });

  const friendSearch = document.getElementById('friend-search-form');
  friendSearch?.addEventListener('submit', (e) => {
    e.preventDefault();
    searchFriends(document.getElementById('friend-search')?.value || '').then(render);
  });

  const noteSearch = document.getElementById('note-search');
  if (noteSearch) {
    noteSearch.addEventListener('input', () => {
      clearTimeout(state.noteSearchTimer);
      state.noteSearchTimer = setTimeout(() => {
        state.noteQuery = noteSearch.value;
        render();
        const again = document.getElementById('note-search');
        if (again) { again.focus(); again.setSelectionRange(again.value.length, again.value.length); }
      }, 260);
    });
  }

  const globalSearch = document.getElementById('global-search');
  if (globalSearch) {
    globalSearch.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      state.searchQuery = globalSearch.value.trim();
      go('library');
    });
  }

  const threadBody = document.getElementById('thread-body');
  if (threadBody) threadBody.scrollTop = threadBody.scrollHeight;
  if (name === 'schedule' && !state.schedule) loadSchedule().then(render);
  if (name === 'user' && state.publicProfileId !== state.route.params.id) {
    state.publicProfileId = state.route.params.id;
    loadPublicProfile(state.route.params.id).then(render);
  }

  if (name === 'lesson' && (!state.lesson || state.lesson.id !== params.id)) {
    loadLesson(params.id).then(render).catch(() => go('library'));
  }

  document.getElementById('sadi-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const input = document.getElementById('sadi-input');
    const value = input?.value.trim();
    if (!value) return;
    input.value = '';
    askSadi(value);
  });
}

function bindImageStage() {
  const fileInput = document.getElementById('file');
  if (fileInput) fileInput.addEventListener('change', () => showPreview(fileInput.files?.[0]));
  const drop = document.getElementById('drop');
  if (!drop) return;
  ['dragover', 'dragenter'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('is-over'); }));
  ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, () => drop.classList.remove('is-over')));
  drop.addEventListener('drop', (e) => { e.preventDefault(); showPreview(e.dataTransfer?.files?.[0]); });
}

function showPreview(file) {
  if (!file) return;
  if (!String(file.type || '').startsWith('image/')) return showError('new-error', 'هذا الملف ليس صورة. اختر صورة بصيغة JPG أو PNG أو WEBP.');
  if (file.size > 8 * 1024 * 1024) return showError('new-error', 'حجم الصورة أكبر من ٨ ميجابايت. صغّرها ثم أعد المحاولة.');
  state.draft.file = file;
  const wrap = document.getElementById('preview-wrap');
  const drop = document.getElementById('drop');
  if (!wrap) return;
  if (state.draft.previewUrl) URL.revokeObjectURL(state.draft.previewUrl);
  state.draft.previewUrl = URL.createObjectURL(file);
  const kb = Math.max(1, Math.round(file.size / 1024));
  wrap.innerHTML = `
    <div class="preview">
      <img src="${state.draft.previewUrl}" alt="معاينة صورة الدرس">
      <div class="preview__body">
        <strong>${esc(file.name || 'صورة من الكاميرا')}</strong>
        <span>${kb.toLocaleString('ar-EG')} كيلوبايت · جاهزة للشرح</span>
        <div class="preview__actions">
          <button class="btn" data-action="analyze-image">اشرح لي الدرس</button>
          <button class="btn btn--ghost" data-action="clear-image">صورة أخرى</button>
        </div>
      </div>
    </div>`;
  wrap.classList.remove('hidden');
  drop?.classList.add('has-file');
  document.querySelector('.cam-empty')?.classList.add('hidden');
  wrap.scrollIntoView({ behavior: 'smooth', block: 'center' });
  const err = document.getElementById('new-error');
  if (err) err.innerHTML = '';
}

function clearImage() {
  state.draft.file = null;
  if (state.draft.previewUrl) URL.revokeObjectURL(state.draft.previewUrl);
  state.draft.previewUrl = '';
  const wrap = document.getElementById('preview-wrap');
  if (wrap) { wrap.classList.add('hidden'); wrap.innerHTML = ''; }
  document.getElementById('drop')?.classList.remove('has-file');
  document.querySelector('.cam-empty')?.classList.remove('hidden');
  const input = document.getElementById('file');
  if (input) input.value = '';
}

async function fetchAttemptsLeft() {
  try {
    const data = await rest('/rpc/attempts_left', { method: 'POST', body: '{}' });
    if (typeof data === 'number') state.attempts = data;
    const node = document.getElementById('attempts-left');
    if (node && data != null) node.textContent = String(data);
  } catch { /* اختياري */ }
}

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  try { localStorage.setItem('sada.theme', theme); } catch { /* تجاهل */ }
}

document.addEventListener('click', async (e) => {
  if (e.target?.id === 'pro-sheet') return closePro();
  if (state.notifOpen && !e.target.closest('.bell-wrap')) {
    state.notifOpen = false;
    document.getElementById('bell-pop')?.classList.remove('is-open');
  }
  const rangeBtn = e.target.closest('[data-range]');
  if (rangeBtn) { state.analyticsRange = Number(rangeBtn.dataset.range) || 7; render(); return; }

  const calendarBtn = e.target.closest('[data-calendar]');
  if (calendarBtn) { state.calendarOffset = (state.calendarOffset || 0) + Number(calendarBtn.dataset.calendar || 0); render(); return; }

  const goBtn = e.target.closest('[data-go]');
  if (goBtn) {
    e.preventDefault();
    go(goBtn.dataset.go, { id: goBtn.dataset.id, mode: goBtn.dataset.mode });
    return;
  }

  const modeCard = e.target.closest('[data-mode]');
  if (modeCard && modeCard.closest('.mode-grid, .cam-empty')) {
    const mode = modeCard.dataset.mode;
    state.draft.mode = mode;
    document.querySelectorAll('.mode-card').forEach((card) => {
      const on = card.dataset.mode === mode;
      card.classList.toggle('is-on', on);
      card.setAttribute('aria-selected', String(on));
    });
    const stage = document.getElementById('stage');
    if (stage) stage.innerHTML = stageMarkup(mode, state.draft);
    if (mode === 'image') bindImageStage();
    if (mode === 'voice') drawWaveIdle();
    if (mode === 'camera') openCamera();
    return;
  }

  const action = e.target.closest('[data-action]')?.dataset.action;
  if (!action) return;

  if (action === 'toggle-assistant') return toggleAssistant();
  if (action === 'assistant-ask') return askNawwa(e.target.closest('[data-action="assistant-ask"]')?.dataset.prompt || '');
  if (action === 'toggle-bell') {
    state.notifOpen = !state.notifOpen;
    const refresh = () => {
      const pop = document.getElementById('bell-pop');
      if (!pop) return;
      const temp = document.createElement('div');
      temp.innerHTML = bellMenu(state);
      pop.replaceWith(temp.firstElementChild);
    };
    refresh();
    if (state.notifOpen) {
      loadNotifications().then(() => { refresh(); loadBadges().then(() => { const dot = document.querySelector('.bell-dot'); if (dot && !state.badges.notifications) dot.remove(); }); });
    }
    return;
  }
  if (action === 'new-note') {
    state.noteDraft = { id: null, title: '', body: '', tags: [], color: 'sage', pinned: false, lesson_id: null };
    render();
    document.getElementById('note-title')?.focus();
    return;
  }
  if (action === 'open-note') {
    const note = (state.notes || []).find((item) => item.id === e.target.closest('[data-action="open-note"]')?.dataset.id);
    if (note) { state.noteDraft = { ...note, tags: [...(note.tags || [])] }; render(); }
    return;
  }
  if (action === 'close-note') { state.noteDraft = null; render(); return; }
  if (action === 'save-note') return saveNote();
  if (action === 'delete-note') return deleteNote();
  if (action === 'toggle-note-pin') { captureNoteDraft(); state.noteDraft.pinned = !state.noteDraft.pinned; render(); return; }
  if (action === 'note-color') { captureNoteDraft(); state.noteDraft.color = e.target.closest('[data-action="note-color"]')?.dataset.color || 'sage'; render(); return; }
  if (action === 'filter-notes') { captureNoteDraft(); state.noteTag = e.target.closest('[data-action="filter-notes"]')?.dataset.tag || ''; render(); return; }
  if (action === 'friend-tab') { state.friendTab = e.target.closest('[data-action="friend-tab"]')?.dataset.tab || 'friends'; render(); return; }
  if (action === 'add-friend') return addFriend(e.target.closest('[data-action="add-friend"]')?.dataset.id);
  if (action === 'accept-friend') return respondFriend(e.target.closest('[data-action="accept-friend"]')?.dataset.id, true);
  if (action === 'reject-friend') return respondFriend(e.target.closest('[data-action="reject-friend"]')?.dataset.id, false);
  if (action === 'remove-friend') return removeFriend(e.target.closest('[data-action="remove-friend"]')?.dataset.id);
  if (action === 'dm') return startDm(e.target.closest('[data-action="dm"]')?.dataset.id);
  if (action === 'open-conv') return openConversation(e.target.closest('[data-action="open-conv"]')?.dataset.id);
  if (action === 'close-conv') { state.activeConv = null; state.messages = []; render(); return; }
  if (action === 'new-group') return groupDialog();
  if (action === 'close-group') { document.getElementById('group-dialog')?.remove(); return; }
  if (action === 'create-group') return createGroup();
  if (action === 'read-all') return markAllRead();
  if (action === 'read-notif') return readOne(e.target.closest('[data-action="read-notif"]')?.dataset.id);
  if (action === 'notif-filter') { state.notifFilter = e.target.closest('[data-action="notif-filter"]')?.dataset.filter || 'all'; render(); return; }
  if (action === 'onb-goal') { state.onboarding.goal = Number(e.target.closest('[data-action="onb-goal"]')?.dataset.goal) || 3; render(); return; }
  if (action === 'onb-interest') {
    const interest = e.target.closest('[data-action="onb-interest"]')?.dataset.interest;
    const list = state.onboarding.interests || [];
    state.onboarding.interests = list.includes(interest) ? list.filter((item) => item !== interest) : [...list, interest];
    render();
    return;
  }
  if (action === 'onb-next') {
    if ((state.onboarding.step || 0) < 3) { state.onboarding.step = (state.onboarding.step || 0) + 1; render(); return; }
    return completeOnboarding();
  }
  if (action === 'onb-back') { state.onboarding.step = Math.max(0, (state.onboarding.step || 0) - 1); render(); return; }
  if (action === 'onb-skip') return completeOnboarding();
  if (action === 'broadcast') return broadcastNotice();
  if (action === 'open-pro') return openPro();
  if (action === 'close-pro') return closePro();
  if (action === 'pick-plan') return openPro(e.target.closest('[data-action="pick-plan"]')?.dataset.plan || 'month');
  if (action === 'confirm-lesson') { const fresh = state.pendingLesson; return openPendingLesson().then(() => fresh && autoQuiz(fresh)); }
  if (action === 'cancel-lesson') return cancelPendingLesson();
  if (action === 'dev-grant') return devGrant(false);
  if (action === 'dev-grant-unlimited') return devGrant(true);
  if (action === 'dev-revoke') return devRevoke();
  if (action === 'google-signin') return googleSignIn();
  if (action === 'add-slot') {
    const box = document.getElementById('slot-form');
    if (box) { box.innerHTML = slotForm(); box.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
    return;
  }
  if (action === 'save-slot') return saveSlot();
  if (action === 'toggle-slot') return toggleSlot(e.target.closest('[data-action="toggle-slot"]')?.dataset.id);
  if (action === 'toggle-theme') {
    applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
    return;
  }
  if (action === 'signout') return signOut();
  if (action === 'clear-search') { state.searchQuery = ''; render(); return; }
  if (action === 'analyze-image') {
    if (!state.draft.file) return showError('new-error', 'اختر صورة أولًا.');
    try { await analyzeImage(state.draft.file); }
    catch (error) { analyzeFailed('image', error.message); }
    return;
  }
  if (action === 'analyze-text') {
    const text = (document.getElementById('note')?.value ?? document.getElementById('rec-text')?.value ?? '').trim();
    state.draft.transcript = text;
    if (text.length < 20) return showError('new-error', 'اكتب شرحًا أطول قليلًا.');
    state.draft.text = text;
    try { await analyzeText(text); }
    catch (error) { analyzeFailed('text', error.message); }
    return;
  }
  if (action === 'toggle-recording') return toggleRecording();
  if (action === 'open-camera') return openCamera();
  if (action === 'close-camera') return closeCamera();
  if (action === 'flip-camera') return flipCamera();
  if (action === 'capture-photo') return capturePhoto();
  if (action === 'retake-photo') return retakePhoto();
  if (action === 'use-photo') return usePhoto();
  if (action === 'toggle-torch') return toggleTorch();
  if (action === 'toggle-grid') return toggleGrid();
  if (action === 'clear-image') return clearImage();
  if (action === 'reset-recording') return resetRecording();
  if (action === 'transcribe-recording') return transcribeRecording();
  if (action === 'make-quiz') return makeQuiz();
  if (action === 'answer') return answer(e.target.closest('.quiz__option').dataset.value);
  if (action === 'answer-short') {
    const value = document.getElementById('short-answer')?.value.trim();
    if (value) answer(value);
    return;
  }
  if (action === 'restart-quiz') {
    state.quiz = { index: 0, answers: [], saved: false };
    const box = document.getElementById('quiz');
    if (box) box.innerHTML = quizShell(state.lesson.quiz);
    updateQuizProgress();
    return;
  }
  if (action === 'copy-public') {
    const link = location.href;
    try { await navigator.clipboard.writeText(link); } catch { /* بعض المتصفحات بتمنع */ }
    return;
  }
  if (action === 'copy-profile') {
    const link = `${location.origin}/u/${state.session.user.id}`;
    try { await navigator.clipboard.writeText(link); } catch { /* بعض المتصفحات بتمنع */ }
    const note = document.getElementById('profile-note');
    if (note) note.innerHTML = `<div class="alert alert--ok">تم النسخ: ${esc(link)}</div>`;
    return;
  }
  if (action === 'save-profile') {
    const value = document.getElementById('display-name')?.value.trim();
    const dailyGoal = clampNumber(document.getElementById('daily-goal')?.value || state.profile?.daily_goal || 3, 1, 20);
    if (!value) return showError('profile-note', 'اكتب اسمًا صحيحًا قبل الحفظ.');
    try {
      const bio = (document.getElementById('bio')?.value || '').trim().slice(0, 120);
      const payload = { display_name: value, daily_goal: dailyGoal, bio };
      if (state.profile?.avatar_url) payload.avatar_url = state.profile.avatar_url;
      await rest(`/sada_profiles?id=eq.${state.session.user.id}`, { method: 'PATCH', body: JSON.stringify(payload) });
      state.profile = { ...(state.profile || {}), display_name: value, daily_goal: dailyGoal, bio };
      await loadProfile();
      const note = document.getElementById('profile-note');
      if (note) note.innerHTML = `<div class="alert alert--ok">تم حفظ بيانات حسابك وهدفك اليومي.</div>`;
      const accountName = document.querySelector('.profile-name');
      if (accountName) accountName.textContent = value;
      const initial = value.trim().charAt(0) || 'ط';
      document.querySelectorAll('.sidebar-profile .avatar, .top-avatar, .account-avatar').forEach((avatar) => { avatar.textContent = initial; });
      const accountHeading = document.querySelector('.account-hero h2');
      if (accountHeading) accountHeading.textContent = value;
    } catch { const note = document.getElementById('profile-note'); if (note) note.innerHTML = `<div class="alert">تعذر الحفظ. حاول مرة أخرى.</div>`; }
  }
});

window.addEventListener('popstate', () => { state.route = routeFromPath(); render(); });

/* -------------------------------- الافتتاح ------------------------------- */

function playSplash() {
  const splash = document.getElementById('splash');
  const mark = document.getElementById('splash-mark');
  if (!splash || !mark) return;
  if (sessionStorage.getItem('sada.splash') === 'done') { splash.remove(); return; }
  sessionStorage.setItem('sada.splash', 'done');

  setTimeout(() => {
    const target = document.querySelector('.brand__mark');
    if (target) {
      const a = mark.getBoundingClientRect();
      const b = target.getBoundingClientRect();
      const dx = (b.left + b.width / 2) - (a.left + a.width / 2);
      const dy = (b.top + b.height / 2) - (a.top + a.height / 2);
      mark.style.transform = `translate(${dx}px, ${dy}px) scale(${b.width / a.width})`;
    } else {
      mark.style.transform = 'scale(.6)';
      mark.style.opacity = '0';
    }
    setTimeout(() => { splash.classList.add('is-done'); setTimeout(() => splash.remove(), 700); }, 640);
  }, 900);
}

/* -------------------------------- التشغيل -------------------------------- */

async function boot() {
  readHashSession();
  const saved = readSession();
  if (saved) {
    state.session = saved;
    try {
      await Promise.all([loadProfile(), loadLessons(), loadSchedule()]);
      await loadBadges();
      state.route = routeFromPath();
      if (state.profile && state.profile.onboarding_done === false && state.route.name !== 'welcome') {
        state.route = { name: 'welcome', params: {} };
        history.replaceState({}, '', '/welcome');
      }
      render();
      startPolling();
      return;
    } catch (error) { console.warn('boot: تعذّر تحميل الحساب', error); saveSession(null); }
  }
  state.route = routeFromPath();
  render();
}

try {
  document.documentElement.dataset.theme = localStorage.getItem('sada.theme') || 'light';
} catch { /* تجاهل */ }

boot().then(() => requestAnimationFrame(playSplash));

// لمس الشخصية يجعلها تقفز
document.addEventListener('click', (event) => {
  const mascot = event.target.closest?.('.nawwa');
  if (!mascot) return;
  mascot.classList.remove('nw--happy'); void mascot.getBoundingClientRect(); mascot.classList.add('nw--happy');
});
