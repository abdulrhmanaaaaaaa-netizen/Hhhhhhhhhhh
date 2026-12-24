// واجهات المجتمع في مِداد: المساعد نُوّة، الملاحظات، الأصدقاء، المحادثات،
// الإشعارات، ومسار التعلّم. كل الدوال ترجع HTML جاهزًا، والتوصيل في app.js.
import { nawwaSvg, NAWWA_QUICK_PROMPTS, lessonPrompts } from '../lib/character.js';
import {
  AR, initials, timeAgo, conversationTitle, unreadTotal, groupMessagesByDay,
  clockLabel, pathUnits, dailyQuests, weekStrip, notificationIcon, filterNotes,
} from '../lib/social.js';

const ICONS = {
  pin: '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M9.5 3.5h5l-1 6.2 2.8 2.8H7.7l2.8-2.8z"/><path d="M12 12.5V20.5"/></svg>',
  trash: '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 7h15M9.5 7V4.8h5V7M6.5 7l1 12.5h9L17.5 7"/></svg>',
  users: '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8.6" r="3"/><path d="M3.6 19a5.4 5.4 0 0 1 10.8 0"/><path d="M16 6.6a2.7 2.7 0 0 1 0 5M17.4 19a4.9 4.9 0 0 0-1.7-3.7"/></svg>',
  flame: '<svg class="ico ico--fill" viewBox="0 0 24 24" aria-hidden="true"><path d="M12.6 2.2c.3 2.6 1.2 4.2 2.4 5.7 1.4 1.7 2.6 3.1 2.6 5.5a6 6 0 0 1-12 0c0-2 .8-3.6 2-4.9.1 1.3.5 2.2 1.3 2.9-.4-3.3.9-6.7 3.7-9.2zm-.6 18a3.3 3.3 0 0 0 3.3-3.3c0-1.6-1-2.5-1.9-3.6-.6-.7-1-1.5-1.2-2.4-1.5 1.6-2.2 3.3-2.2 5 0 1.1.5 1.8 1.2 2.3-.6.2-1.1 0-1.5-.5-.2.4-.3.8-.3 1.2A3.3 3.3 0 0 0 12 20.2z"/></svg>',
  gift: '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5h16V20H4zM4 9.5 6 5h12l2 4.5M12 9.5V20"/></svg>',
  lock: '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><rect x="5.5" y="10.5" width="13" height="9.5" rx="2"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/></svg>',
};

const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ============================== المساعد نُوّة ============================== */

function assistantMessage(message) {
  const mine = message.role === 'user';
  return `<div class="a-msg ${mine ? 'a-msg--me' : 'a-msg--nawwa'}">
    ${mine ? '' : `<span class="a-msg__ava">${nawwaSvg({ size: 26 })}</span>`}
    <div class="a-msg__bubble">${esc(message.text)}</div>
  </div>`;
}

export function assistantMessages(state) {
  const messages = state.assistant?.messages || [];
  const typing = state.assistant?.busy
    ? `<div class="a-msg a-msg--nawwa"><span class="a-msg__ava">${nawwaSvg({ size: 26 })}</span><div class="a-msg__bubble a-typing"><i></i><i></i><i></i></div></div>`
    : '';
  return messages.map(assistantMessage).join('') + typing;
}

export function assistantDock(state) {
  const assistant = state.assistant || { open: false, messages: [], busy: false };
  const prompts = state.lesson ? lessonPrompts(state.lesson) : NAWWA_QUICK_PROMPTS;
  return `
  <div class="assistant ${assistant.open ? 'is-open' : ''}" id="assistant">
    <div class="assistant__panel" role="dialog" aria-label="محادثة نُوّة">
      <header class="assistant__head">
        <div class="assistant__id">
          <span class="assistant__ava">${nawwaSvg({ size: 40, mood: assistant.busy ? 'think' : 'idle' })}</span>
          <div><strong>نُوّة</strong><span>${assistant.busy ? 'تكتب الآن…' : 'رفيقة الدراسة · متصلة'}</span></div>
        </div>
        <button class="assistant__close" data-action="toggle-assistant" aria-label="إغلاق المحادثة">✕</button>
      </header>
      <div class="assistant__msgs" id="assistant-msgs">${assistantMessages(state)}</div>
      <div class="assistant__chips">
        ${prompts.map((prompt) => `<button class="a-chip" data-action="assistant-ask" data-prompt="${esc(prompt)}">${esc(prompt)}</button>`).join('')}
      </div>
      <form class="assistant__form" id="assistant-form">
        <input class="assistant__input" id="assistant-input" placeholder="اسأل نُوّة عن الدرس…" autocomplete="off" aria-label="سؤالك لنُوّة">
        <button class="assistant__send" type="submit" aria-label="إرسال">↑</button>
      </form>
      <p class="assistant__foot">${state.session ? 'إجاباتها من محتوى درسك' : 'سجّل الدخول لأسئلة الدرس'}</p>
    </div>
    <button class="assistant__fab" data-action="toggle-assistant" aria-label="افتح المحادثة مع نُوّة">
      ${nawwaSvg({ size: 62, mood: assistant.open ? 'happy' : 'wave' })}
      <span class="assistant__ping" aria-hidden="true"></span>
    </button>
  </div>`;
}

/** شريط «اسأل نُوّة عن هذا الدرس» داخل صفحة الدرس. */
export function lessonAssistant(state) {
  const prompts = lessonPrompts(state.lesson);
  return `<section class="panel lesson-assistant">
    <div class="lesson-assistant__figure">${nawwaSvg({ size: 132, mood: 'wave' })}</div>
    <div class="lesson-assistant__body">
      <span class="eyebrow">رفيقتك في الدرس</span>
      <h3>اسأل نُوّة عن هذا الدرس</h3>
      <p>هي تقرأ الشرح نفسه، فتسألها عن معنى مصطلح أو مثال أو تلخيص، وتجيبك من محتوى الدرس.</p>
      <div class="lesson-assistant__prompts">
        ${prompts.map((prompt) => `<button class="a-chip" data-action="assistant-ask" data-prompt="${esc(prompt)}">${esc(prompt)}</button>`).join('')}
      </div>
    </div>
  </section>`;
}

/* ============================== مسار التعلّم ============================== */

export function learningPath(state) {
  const units = pathUnits(state.lessons || []);
  if (!units.length) {
    return `<section class="panel path-panel">
      <div class="panel-heading panel-heading--large"><div><span class="eyebrow">مسارك</span><h3>مسار التعلّم</h3><p>كل درس خطوة، وكل اختبار يفتح ما بعده.</p></div></div>
      <div class="path-empty">
        <div class="path-empty__figure">${nawwaSvg({ size: 118, mood: 'wave' })}</div>
        <div><strong>مسارك يبدأ من أول درس</strong><p>أضف درسًا واحدًا، وسيبني مِداد مسارًا مرتّبًا بالوحدات والعقد، تمامًا كالمنصّات العالمية.</p>
        <button class="primary-button" data-go="new">＋ أضف درسك الأول</button></div>
      </div>
    </section>`;
  }
  return `<section class="panel path-panel">
    <div class="panel-heading panel-heading--large"><div><span class="eyebrow">مسارك</span><h3>مسار التعلّم</h3><p>أكمل الدرس واختباره لتفتح الخطوة التالية.</p></div>
      <div class="path-legend"><span class="path-dot path-dot--done"></span>مكتمل<span class="path-dot path-dot--current"></span>الحالي<span class="path-dot path-dot--locked"></span>قادم</div>
    </div>
    <div class="path">
      ${units.map((unit) => `
        <div class="unit">
          <div class="unit__head">
            <span class="unit__badge">الوحدة ${AR(unit.index)}</span>
            <strong>${esc(unit.name)}</strong>
            <span class="unit__count">${AR(unit.completed)} من ${AR(unit.total)}</span>
            <div class="unit__bar"><i style="width:${Math.round((unit.completed / unit.total) * 100)}%"></i></div>
          </div>
          <div class="unit__nodes">
            ${unit.nodes.map((node, index) => `
              <button class="path-node path-node--${node.state}" data-go="lesson" data-id="${esc(node.id)}" style="--i:${index % 3}" aria-label="${esc(node.title || 'درس')}">
                <span class="path-node__ring">
                  <span class="path-node__icon">${node.state === 'done' ? '✓' : node.state === 'current' ? '▶' : node.state === 'again' ? '↻' : ICONS.lock}</span>
                </span>
                <span class="path-node__label">${esc(node.title || 'درس')}</span>
                ${node.score != null ? `<span class="path-node__score">${AR(node.score)}%</span>` : ''}
              </button>`).join('')}
          </div>
        </div>`).join('')}
    </div>
  </section>`;
}

export function questsCard(state) {
  const quests = dailyQuests({ lessons: state.lessons || [], notes: state.notes || [], friends: state.badges?.friends || 0 });
  const complete = quests.filter((quest) => quest.complete).length;
  return `<section class="panel quests-panel">
    <div class="panel-heading"><div><span class="eyebrow">مهام اليوم</span><h3>أنجز مهامك</h3></div><span class="badge">${AR(complete)} من ${AR(quests.length)}</span></div>
    <div class="quest-list">
      ${quests.map((quest) => `<div class="quest ${quest.complete ? 'is-done' : ''}">
        <span class="quest__icon">${quest.complete ? '✓' : quest.icon}</span>
        <div class="quest__body"><strong>${esc(quest.label)}</strong>
          <div class="quest__bar"><i style="width:${quest.pct}%"></i></div></div>
        <span class="quest__xp">+${AR(quest.xp)}</span>
      </div>`).join('')}
    </div>
  </section>`;
}

export function streakStrip(state) {
  const days = weekStrip(state.lessons || []);
  const streak = Number(state.profile?.streak) || 0;
  return `<section class="panel streak-panel">
    <div class="streak-head">
      <span class="streak-flame">${ICONS.flame}</span>
      <div><strong>${AR(streak)} ${streak === 1 ? 'يوم' : 'أيام'} متواصلة</strong><span>${streak > 0 ? 'لا تكسر السلسلة اليوم' : 'ابدأ سلسلتك بدرس واحد'}</span></div>
    </div>
    <div class="streak-week">
      ${days.map((day) => `<div class="streak-day ${day.active ? 'is-on' : ''}" title="${esc(day.full)}">
        <span class="streak-day__dot">${day.active ? '✓' : ''}</span>
        <span class="streak-day__label">${esc(day.label)}</span>
      </div>`).join('')}
    </div>
  </section>`;
}

export function communityCard(state) {
  const badges = state.badges || {};
  const friends = badges.friends || 0;
  const requests = badges.requests || 0;
  const unread = badges.messages || 0;
  return `<section class="panel community-panel">
    <div class="panel-heading"><div><span class="eyebrow">مجتمعك</span><h3>الأصدقاء والمحادثات</h3></div><span class="mini-icon">✚</span></div>
    <div class="community-stats">
      <button class="community-stat" data-go="friends"><strong>${AR(friends)}</strong><span>صديق</span></button>
      <button class="community-stat" data-go="friends"><strong>${AR(requests)}</strong><span>طلب صداقة</span></button>
      <button class="community-stat" data-go="messages"><strong>${AR(unread)}</strong><span>رسالة جديدة</span></button>
    </div>
    <div class="community-actions">
      <button class="secondary-button" data-go="friends">ابحث عن أصدقاء</button>
      <button class="primary-button" data-go="messages">افتح المحادثات</button>
    </div>
  </section>`;
}

/* ================================ الملاحظات ================================ */

export function notesPage(state) {
  const notes = state.notes || [];
  const filtered = filterNotes(notes, { query: state.noteQuery, tag: state.noteTag });
  const draft = state.noteDraft;
  const tags = [...new Set(notes.flatMap((note) => note.tags || []))];
  const pinned = filtered.filter((note) => note.pinned);
  const rest = filtered.filter((note) => !note.pinned);
  const row = (note) => `<button class="note-row ${draft?.id === note.id ? 'is-active' : ''} note-row--${note.color || 'sage'}" data-action="open-note" data-id="${esc(note.id)}">
      ${note.pinned ? `<span class="note-row__pin" aria-label="مثبّتة">${ICONS.pin}</span>` : ''}
      <strong>${esc(note.title || 'بلا عنوان')}</strong>
      <span class="note-row__excerpt">${esc(String(note.body || '').replace(/\s+/g, ' ').slice(0, 80))}</span>
      <span class="note-row__meta">${esc(timeAgo(note.updated_at || note.created_at))}${note.tags?.length ? ' · ' + esc(note.tags.slice(0, 2).join('، ')) : ''}</span>
    </button>`;

  return `
  <div class="page-intro">
    <div><span class="eyebrow">دفترك الشخصي</span><h1>ملاحظاتي</h1><p class="intro-subtitle">اكتب ما فهمته من كل درس، واربط الملاحظة بالدرس، وأعد قراءتها قبل الاختبار.</p></div>
    <div class="intro-actions"><button class="primary-button" data-action="new-note">＋ ملاحظة جديدة</button></div>
  </div>
  ${state.socialError ? socialNotice(state.socialError) : ''}
  <div class="notes-layout">
    <aside class="panel notes-side">
      <div class="notes-search">
        <input class="input" id="note-search" placeholder="ابحث في ملاحظاتك…" value="${esc(state.noteQuery || '')}" aria-label="بحث في الملاحظات">
      </div>
      <div class="notes-tags">
        <button class="tag-chip ${!state.noteTag ? 'is-on' : ''}" data-action="filter-notes" data-tag="">الكل</button>
        ${tags.map((tag) => `<button class="tag-chip ${state.noteTag === tag ? 'is-on' : ''}" data-action="filter-notes" data-tag="${esc(tag)}">${esc(tag)}</button>`).join('')}
      </div>
      <div class="note-list">
        ${filtered.length ? `${pinned.length ? `<div class="note-group-label">مثبّتة</div>${pinned.map(row).join('')}` : ''}${rest.length ? `<div class="note-group-label">ملاحظات</div>${rest.map(row).join('')}` : ''}`
          : `<div class="empty compact-empty">${notes.length ? 'لا نتائج مطابقة لبحثك.' : 'لا ملاحظات بعد. ابدأ بملاحظة واحدة.'}</div>`}
      </div>
    </aside>
    <section class="panel notes-editor">
      ${draft ? `
        <div class="notes-editor__head">
          <span class="eyebrow">${draft.id ? 'تحرير ملاحظة' : 'ملاحظة جديدة'}</span>
          <div class="notes-editor__tools">
            <button class="icon-button ${draft.pinned ? 'is-on' : ''}" data-action="toggle-note-pin" aria-label="تثبيت الملاحظة" title="تثبيت">${ICONS.pin}</button>
            ${draft.id ? `<button class="icon-button icon-button--danger" data-action="delete-note" aria-label="حذف الملاحظة" title="حذف">${ICONS.trash}</button>` : ''}
          </div>
        </div>
        <input class="notes-editor__title" id="note-title" placeholder="عنوان الملاحظة" value="${esc(draft.title || '')}" maxlength="160">
        <textarea class="notes-editor__body" id="note-body" placeholder="اكتب هنا… ما الفكرة الأساسية؟ ما الذي لم أفهمه بعد؟" rows="14">${esc(draft.body || '')}</textarea>
        <div class="notes-editor__meta">
          <label class="notes-editor__field"><span>الوسوم</span><input class="input" id="note-tags" placeholder="أحياء، مراجعة" value="${esc((draft.tags || []).join('، '))}"></label>
          <label class="notes-editor__field"><span>اللون</span>
            <div class="color-row">${['sage', 'sand', 'sky', 'rose'].map((color) => `<button class="color-dot color-dot--${color} ${draft.color === color ? 'is-on' : ''}" data-action="note-color" data-color="${color}" aria-label="${color}"></button>`).join('')}</div>
          </label>
          <label class="notes-editor__field"><span>الدرس</span>
            <select class="input" id="note-lesson">
              <option value="">بلا درس</option>
              ${(state.lessons || []).map((lesson) => `<option value="${esc(lesson.id)}" ${draft.lesson_id === lesson.id ? 'selected' : ''}>${esc(lesson.title || 'درس')}</option>`).join('')}
            </select>
          </label>
        </div>
        <div class="notes-editor__actions">
          <button class="btn" data-action="save-note">حفظ الملاحظة</button>
          <button class="btn btn--ghost" data-action="close-note">إغلاق</button>
          <span class="notes-editor__hint" id="note-note"></span>
        </div>
      ` : `<div class="notes-empty">
        <div class="notes-empty__figure">${nawwaSvg({ size: 120, mood: 'think' })}</div>
        <h3>ملاحظاتك مكانها هنا</h3>
        <p>اختر ملاحظة من القائمة، أو ابدأ واحدة جديدة. كل ملاحظة تُحفظ في حسابك وتظهر معك على أي جهاز.</p>
        <button class="primary-button" data-action="new-note">＋ اكتب ملاحظة</button>
      </div>`}
    </section>
  </div>`;
}

/* ================================= الأصدقاء ================================= */

function personRow(person, action, extra = '') {
  return `<div class="person">
    <span class="person__ava">${esc(initials(person.display_name))}</span>
    <div class="person__body">
      <strong>${esc(person.display_name || 'طالب')}</strong>
      <span>${AR(person.xp)} نقطة · ${AR(person.streak)} يوم متواصل ${extra}</span>
    </div>
    <div class="person__actions">${action}</div>
  </div>`;
}

export function friendsPage(state) {
  const friends = state.friends || { list: [], incoming: [], outgoing: [] };
  const tab = state.friendTab || 'friends';
  const results = state.friendResults || [];
  const tabs = [
    { id: 'friends', label: `أصدقائي (${AR(friends.list.length)})` },
    { id: 'requests', label: `الطلبات (${AR(friends.incoming.length)})` },
    { id: 'search', label: 'ابحث' },
    { id: 'groups', label: 'المجموعات' },
  ];

  let body = '';
  if (tab === 'friends') {
    body = friends.list.length
      ? friends.list.map((friend) => personRow(friend, `
          <button class="btn btn--small" data-action="dm" data-id="${esc(friend.id)}">رسالة</button>
          <button class="btn btn--quiet btn--small" data-action="remove-friend" data-id="${esc(friend.id)}">إزالة</button>`)).join('')
      : `<div class="empty">لا أصدقاء بعد. ابحث عن زملائك بالاسم وأرسل طلب صداقة.</div>`;
  } else if (tab === 'requests') {
    body = `
      ${friends.incoming.length ? `<div class="section-label">طلبات وصلتك</div>` + friends.incoming.map((person) => personRow(person, `
          <button class="btn btn--small" data-action="accept-friend" data-id="${esc(person.id)}">قبول</button>
          <button class="btn btn--quiet btn--small" data-action="reject-friend" data-id="${esc(person.id)}">رفض</button>`)).join('') : ''}
      ${friends.outgoing.length ? `<div class="section-label">طلبات أرسلتها</div>` + friends.outgoing.map((person) => personRow(person, `<span class="badge muted">بانتظار الرد</span>`)).join('') : ''}
      ${!friends.incoming.length && !friends.outgoing.length ? '<div class="empty">لا طلبات صداقة الآن.</div>' : ''}`;
  } else if (tab === 'search') {
    body = `
      <form class="search-form" id="friend-search-form">
        <input class="input" id="friend-search" placeholder="ابحث بالاسم…" value="${esc(state.friendQuery || '')}" aria-label="ابحث عن صديق">
        <button class="btn" type="submit">بحث</button>
      </form>
      ${state.friendSearched ? (results.length
        ? results.map((person) => personRow(person, `<button class="btn btn--small" data-action="add-friend" data-id="${esc(person.id)}">إضافة</button>`)).join('')
        : '<div class="empty">لا نتائج. جرّب اسمًا آخر أو شارك رابط حسابك مع زميلك.</div>')
        : '<div class="empty compact-empty">اكتب اسم زميلك ثم اضغط بحث.</div>'}
      <div class="share-hint">رابط حسابك: <code>${esc(state.shareLink || '')}</code>
        <button class="text-link" data-action="copy-profile">نسخ</button></div>`;
  } else {
    const groups = (state.conversations || []).filter((conv) => conv.kind === 'group');
    body = `<div class="groups-head"><span class="small muted">اجمع زملاءك في مجموعة للمراجعة الجماعية.</span>
        <button class="btn" data-action="new-group">＋ مجموعة جديدة</button></div>
      ${groups.length ? groups.map((conv) => `<div class="person">
          <span class="person__ava person__ava--group">${ICONS.users}</span>
          <div class="person__body"><strong>${esc(conv.title || 'مجموعة')}</strong><span>${AR(conv.member_count)} عضو · ${esc(timeAgo(conv.last_at))}</span></div>
          <div class="person__actions"><button class="btn btn--small" data-action="open-conv" data-id="${esc(conv.id)}">فتح</button></div>
        </div>`).join('') : '<div class="empty">لا مجموعات بعد.</div>'}`;
  }

  return `
  <div class="page-intro">
    <div><span class="eyebrow">تعلّم مع غيرك</span><h1>الأصدقاء</h1><p class="intro-subtitle">أضف زملاءك، تبادلوا الملاحظات في المحادثات، وأنشئوا مجموعة للمراجعة المشتركة.</p></div>
    <div class="intro-actions"><button class="primary-button" data-go="messages">المحادثات ←</button></div>
  </div>
  ${state.socialError ? socialNotice(state.socialError) : ''}
  <div class="friends-tabs" role="tablist">
    ${tabs.map((item) => `<button class="friends-tab ${tab === item.id ? 'is-on' : ''}" data-action="friend-tab" data-tab="${item.id}" role="tab">${item.label}</button>`).join('')}
  </div>
  <section class="panel friends-body">${body}</section>`;
}

/* ================================ المحادثات ================================ */

export function messagesPage(state) {
  const conversations = state.conversations || [];
  const active = state.activeConv;
  const messages = state.messages || [];
  const meId = state.session?.user?.id;
  const groups = groupMessagesByDay(messages);

  const convRow = (conv) => `<button class="conv ${active?.id === conv.id ? 'is-on' : ''}" data-action="open-conv" data-id="${esc(conv.id)}">
      <span class="conv__ava ${conv.kind === 'group' ? 'conv__ava--group' : ''}">${conv.kind === 'group' ? ICONS.users : esc(initials(conversationTitle(conv, meId)))}</span>
      <span class="conv__body">
        <span class="conv__top"><strong>${esc(conversationTitle(conv, meId))}</strong><i>${esc(timeAgo(conv.last_at))}</i></span>
        <span class="conv__last">${esc(String(conv.last_body || 'ابدأ المحادثة').slice(0, 46))}</span>
      </span>
      ${conv.unread ? `<span class="conv__unread">${AR(conv.unread)}</span>` : ''}
    </button>`;

  return `
  <div class="page-intro">
    <div><span class="eyebrow">تواصل دراسي</span><h1>المحادثات</h1><p class="intro-subtitle">محادثات فردية مع أصدقائك، ومجموعات للمراجعة الجماعية.</p></div>
    <div class="intro-actions">
      <button class="secondary-button" data-go="friends">الأصدقاء</button>
      <button class="primary-button" data-action="new-group">＋ مجموعة</button>
    </div>
  </div>
  ${state.socialError ? socialNotice(state.socialError) : ''}
  <div class="chat-layout ${active ? 'has-active' : ''}">
    <aside class="panel conv-panel">
      <div class="conv-head"><strong>كل المحادثات</strong><span class="badge">${AR(unreadTotal(conversations))} غير مقروء</span></div>
      <div class="conv-list">
        ${conversations.length ? conversations.map(convRow).join('') : '<div class="empty">لا محادثات بعد. افتح محادثة من صفحة الأصدقاء.</div>'}
      </div>
    </aside>
    <section class="panel thread">
      ${active ? `
        <header class="thread__head">
          <button class="icon-button thread__back" data-action="close-conv" aria-label="رجوع">→</button>
          <span class="conv__ava ${active.kind === 'group' ? 'conv__ava--group' : ''}">${active.kind === 'group' ? ICONS.users : esc(initials(conversationTitle(active, meId)))}</span>
          <div><strong>${esc(conversationTitle(active, meId))}</strong><span>${active.kind === 'group' ? `${AR(active.member_count)} عضو` : 'محادثة فردية'}</span></div>
        </header>
        <div class="thread__body" id="thread-body">
          ${groups.length ? groups.map((group) => `
            <div class="thread__day">${esc(group.label)}</div>
            ${group.items.map((message) => `<div class="bubble ${message.sender === meId ? 'bubble--me' : ''}">
              ${message.sender === meId ? '' : `<span class="bubble__name">${esc(message.sender_name || 'عضو')}</span>`}
              <div class="bubble__text">${esc(message.body)}</div>
              <span class="bubble__time">${esc(clockLabel(message.created_at))}</span>
            </div>`).join('')}`).join('')
            : `<div class="thread__empty">${nawwaSvg({ size: 96, mood: 'wave' })}<p>لا رسائل بعد. اكتب أول رسالة وابدأ المذاكرة معًا.</p></div>`}
        </div>
        <form class="composer" id="thread-form">
          <input class="composer__input" id="thread-input" placeholder="اكتب رسالة…" autocomplete="off" aria-label="رسالتك">
          <button class="composer__send" type="submit" aria-label="إرسال">↑</button>
        </form>`
        : `<div class="thread__placeholder">
            ${nawwaSvg({ size: 130, mood: 'think' })}
            <h3>اختر محادثة</h3>
            <p>اختر محادثة من القائمة، أو ابدأ واحدة جديدة مع صديق.</p>
            <button class="secondary-button" data-go="friends">اذهب إلى الأصدقاء</button>
          </div>`}
    </section>
  </div>`;
}

/* ================================ الإشعارات ================================ */

export function notificationsPage(state) {
  const items = state.notifications || [];
  const unread = items.filter((item) => !item.read).length;
  const filter = state.notifFilter || 'all';
  const shown = filter === 'unread' ? items.filter((item) => !item.read) : items;
  return `
  <div class="page-intro">
    <div><span class="eyebrow">كل ما يخصّك</span><h1>الإشعارات</h1><p class="intro-subtitle">رسائل الأصدقاء، طلبات الصداقة، إعلانات المنصّة، وكل ما يهمّك في مكان واحد.</p></div>
    <div class="intro-actions">${unread ? `<button class="secondary-button" data-action="read-all">تعليم الكل كمقروء</button>` : ''}</div>
  </div>
  <div class="notif-filters">
    <button class="tag-chip ${filter === 'all' ? 'is-on' : ''}" data-action="notif-filter" data-filter="all">الكل</button>
    <button class="tag-chip ${filter === 'unread' ? 'is-on' : ''}" data-action="notif-filter" data-filter="unread">غير مقروء (${AR(unread)})</button>
  </div>
  <section class="panel notif-panel">
    ${shown.length ? shown.map((item) => `<div class="notif ${item.read ? '' : 'is-unread'}">
        <span class="notif__icon">${notificationIcon(item.kind)}</span>
        <div class="notif__body">
          <div class="notif__top"><strong>${esc(item.title)}</strong><span>${esc(timeAgo(item.created_at))}</span></div>
          ${item.body ? `<p>${esc(item.body)}</p>` : ''}
        </div>
        ${item.read ? '' : `<button class="notif__mark" data-action="read-notif" data-id="${esc(item.id)}" aria-label="تعليم كمقروء">●</button>`}
      </div>`).join('')
      : `<div class="empty">${filter === 'unread' ? 'لا إشعارات غير مقروءة.' : 'لا إشعارات بعد. ستظهر هنا أول رسالة أو طلب صداقة.'}</div>`}
  </section>`;
}

/** قائمة الإشعارات المختصرة في الشريط العلوي. */
export function bellMenu(state) {
  const items = (state.notifications || []).slice(0, 6);
  return `<div class="bell-pop ${state.notifOpen ? 'is-open' : ''}" id="bell-pop">
    <div class="bell-pop__head"><strong>الإشعارات</strong><button class="text-link" data-go="notifications">عرض الكل</button></div>
    <div class="bell-pop__list">
      ${items.length ? items.map((item) => `<button class="bell-item ${item.read ? '' : 'is-unread'}" data-go="notifications">
          <span class="bell-item__icon">${notificationIcon(item.kind)}</span>
          <span class="bell-item__body"><strong>${esc(item.title)}</strong><i>${esc(timeAgo(item.created_at))}</i></span>
        </button>`).join('') : '<div class="empty compact-empty">لا إشعارات بعد.</div>'}
    </div>
  </div>`;
}

export function socialNotice(message) {
  return `<div class="notice notice--warn">
    <span class="notice__icon">⚠</span>
    <div><strong>ميزة تحتاج خطوة إعداد واحدة</strong><p>${esc(message)}</p>
    <code>supabase/migrations/003_social.sql</code></div>
  </div>`;
}

/* ================================ الترحيب ================================ */

const INTERESTS = ['رياضيات', 'علوم', 'أحياء', 'كيمياء', 'فيزياء', 'لغة عربية', 'لغة إنجليزية', 'تاريخ', 'جغرافيا', 'برمجة', 'فلسفة', 'اقتصاد'];

export function welcomePage(state) {
  const step = state.onboarding?.step || 0;
  const goal = state.onboarding?.goal || 3;
  const chosen = state.onboarding?.interests || [];
  const name = state.profile?.display_name || 'صديقنا';
  const steps = 4;
  const dots = Array.from({ length: steps }, (_, i) => `<span class="onb-dot ${i <= step ? 'is-on' : ''}"></span>`).join('');

  const bodies = [
    `<h1 class="onb-title">أهلًا بك في مِداد، ${esc(name)}</h1>
     <p class="onb-sub">منصّة دراسية عربية: ترفع صورة درسك أو تسجّل شرحك، فيأتيك شرح وافٍ وأسئلة تقيس فهمك. أنا نُوّة، وسأرافقك في كل خطوة.</p>
     <ul class="onb-list">
       <li>شرح مبنيّ على محتوى درسك، لا على كلام عام.</li>
       <li>أسئلة تقيس الفهم، ونتيجة محفوظة في سجلك.</li>
       <li>ملاحظات وأصدقاء ومحادثات ومجموعات مراجعة.</li>
     </ul>`,
    `<h1 class="onb-title">كم درسًا تريد أن تنجز يوميًا؟</h1>
     <p class="onb-sub">هدف صغير تلتزم به أفضل من هدف كبير تتخلّى عنه. يمكنك تغييره لاحقًا من حسابك.</p>
     <div class="onb-goals">
       ${[1, 2, 3, 5, 7].map((n) => `<button class="onb-goal ${goal === n ? 'is-on' : ''}" data-action="onb-goal" data-goal="${n}">
         <strong>${AR(n)}</strong><span>${n === 1 ? 'درس' : 'دروس'} يوميًا</span></button>`).join('')}
     </div>`,
    `<h1 class="onb-title">ما المواد التي تدرسها؟</h1>
     <p class="onb-sub">اختر ما يناسبك، وسنقترح عليك ترتيبًا أوضح لموادك.</p>
     <div class="onb-interests">
       ${INTERESTS.map((item) => `<button class="onb-chip ${chosen.includes(item) ? 'is-on' : ''}" data-action="onb-interest" data-interest="${esc(item)}">${esc(item)}</button>`).join('')}
     </div>`,
    `<h1 class="onb-title">كل شيء جاهز</h1>
     <p class="onb-sub">هذه أول خطواتك المقترحة. تستطيع البدء من أي واحدة.</p>
     <div class="onb-next">
       <div class="onb-next__item"><span>▤</span><strong>أضف درسك الأول</strong><p>صورة أو صوت أو نص.</p></div>
       <div class="onb-next__item"><span>✎</span><strong>اكتب ملاحظة</strong><p>ما فهمته في ثلاثة أسطر.</p></div>
       <div class="onb-next__item"><span>✚</span><strong>أضف صديقًا</strong><p>المذاكرة مع غيرك أثبت.</p></div>
     </div>
     <p class="onb-gift">${ICONS.gift} هدية الانطلاق: <strong>+٢٠ نقطة خبرة</strong> تُضاف إلى حسابك الآن.</p>`,
  ];

  return `<div class="onb">
    <div class="onb__card">
      <div class="onb__figure">${nawwaSvg({ size: 168, mood: step === 3 ? 'happy' : 'wave' })}</div>
      <div class="onb__body">
        <div class="onb-dots">${dots}</div>
        ${bodies[Math.min(step, bodies.length - 1)]}
        <div class="onb-actions">
          ${step > 0 ? '<button class="btn btn--ghost" data-action="onb-back">السابق</button>' : ''}
          <button class="btn" data-action="onb-next">${step === steps - 1 ? 'ابدأ الآن' : 'التالي'}</button>
          <button class="btn btn--quiet" data-action="onb-skip">تخطّي الجولة</button>
        </div>
      </div>
    </div>
  </div>`;
}
