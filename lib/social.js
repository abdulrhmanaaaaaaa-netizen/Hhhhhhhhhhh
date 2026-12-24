// منطق خالص لواجهات المجتمع والتقدّم: بدون DOM، فيُختبر في Node.
// كل الدوال هنا حتمية (نفس المدخل يعطي نفس المخرج) عدا ما يعتمد على التاريخ.

export const AR = (value) => Number(value || 0).toLocaleString('ar-EG');

/** أول حرف من الاسم، للحلقات الرمزية. */
export function initials(name) {
  const clean = String(name || '').trim();
  return clean ? clean.charAt(0) : 'ط';
}

/** «قبل ٥ دقائق» بالعربية الفصحى، محسوبة من فرق زمني صريح. */
export function timeAgo(value, now = Date.now()) {
  const time = value instanceof Date ? value.getTime() : new Date(value || 0).getTime();
  if (!Number.isFinite(time) || time <= 0) return '';
  const diff = Math.max(0, now - time);
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return 'الآن';
  if (minutes === 1) return 'قبل دقيقة';
  if (minutes === 2) return 'قبل دقيقتين';
  if (minutes < 60) return `قبل ${AR(minutes)} دقائق`;
  const hours = Math.floor(minutes / 60);
  if (hours === 1) return 'قبل ساعة';
  if (hours === 2) return 'قبل ساعتين';
  if (hours < 24) return `قبل ${AR(hours)} ساعات`;
  const days = Math.floor(hours / 24);
  if (days === 1) return 'أمس';
  if (days === 2) return 'قبل يومين';
  if (days < 7) return `قبل ${AR(days)} أيام`;
  const weeks = Math.floor(days / 7);
  if (weeks === 1) return 'قبل أسبوع';
  if (weeks < 5) return `قبل ${AR(weeks)} أسابيع`;
  return new Intl.DateTimeFormat('ar-EG', { day: 'numeric', month: 'long' }).format(new Date(time));
}

/** عنوان المحادثة كما يراه المستخدم: اسم الطرف الآخر في الفردية، وعنوان المجموعة في الجماعية. */
export function conversationTitle(conv, meId) {
  if (!conv) return 'محادثة';
  if (conv.kind === 'group') return conv.title || 'مجموعة بلا اسم';
  const other = conv.other_name || (Array.isArray(conv.members) ? conv.members.find((m) => m.id !== meId)?.display_name : '');
  return other || conv.title || 'محادثة فردية';
}

export function unreadTotal(conversations = []) {
  return conversations.reduce((sum, conv) => sum + Math.max(0, Number(conv.unread) || 0), 0);
}

/** تجميع الرسائل تحت عناوين الأيام. */
export function groupMessagesByDay(messages = []) {
  const groups = [];
  let current = null;
  messages.forEach((message) => {
    const stamp = String(message.created_at || '').slice(0, 10);
    if (!current || current.key !== stamp) {
      current = { key: stamp, label: dayLabel(message.created_at), items: [] };
      groups.push(current);
    }
    current.items.push(message);
  });
  return groups;
}

export function dayLabel(value, now = Date.now()) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const today = new Date(now);
  const same = (a, b) => a.toDateString() === b.toDateString();
  if (same(date, today)) return 'اليوم';
  const yesterday = new Date(today.getTime() - 86400000);
  if (same(date, yesterday)) return 'أمس';
  return new Intl.DateTimeFormat('ar-EG', { weekday: 'long', day: 'numeric', month: 'long' }).format(date);
}

export function clockLabel(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('ar-EG', { hour: 'numeric', minute: '2-digit' }).format(date);
}

/** التحقق من نص الرسالة قبل الإرسال. */
export function validateMessage(body) {
  const text = String(body || '').trim();
  if (!text) return { ok: false, error: 'اكتب رسالة أولًا.' };
  if (text.length > 2000) return { ok: false, error: 'الرسالة أطول من المسموح (٢٠٠٠ حرف).' };
  return { ok: true, text };
}

export function validateNote(title, body) {
  const cleanTitle = String(title || '').trim();
  const cleanBody = String(body || '').trim();
  if (!cleanTitle && !cleanBody) return { ok: false, error: 'اكتب عنوانًا أو نصًّا للملاحظة.' };
  if (cleanTitle.length > 160) return { ok: false, error: 'العنوان أطول من ١٦٠ حرفًا.' };
  if (cleanBody.length > 20000) return { ok: false, error: 'الملاحظة أطول من المسموح.' };
  return { ok: true, title: cleanTitle || cleanBody.slice(0, 60), body: cleanBody };
}

/** تصفية الملاحظات بالبحث والنص والوسم. */
export function filterNotes(notes = [], { query = '', tag = '' } = {}) {
  const q = String(query || '').trim().toLowerCase();
  return notes.filter((note) => {
    if (tag && !(note.tags || []).includes(tag)) return false;
    if (!q) return true;
    return `${note.title || ''} ${note.body || ''} ${(note.tags || []).join(' ')}`.toLowerCase().includes(q);
  });
}

/**
 * مسار التعلّم على طريقة المنصّات العالمية: وحدات، وكل وحدة عقدة لكل درس.
 * الدرس يُعدّ مكتملًا إذا كانت نتيجته ٧٠ أو أكثر، والحالي هو أول درس بلا نتيجة.
 */
export function pathUnits(lessons = []) {
  if (!lessons.length) return [];
  const bySubject = new Map();
  lessons
    .slice()
    .sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || '')))
    .forEach((lesson) => {
      const name = lesson.subject || 'عام';
      if (!bySubject.has(name)) bySubject.set(name, []);
      bySubject.get(name).push(lesson);
    });
  const units = [];
  let currentFound = false;
  [...bySubject.entries()].forEach(([name, items], index) => {
    const nodes = items.map((lesson) => {
      const done = lesson.score != null && Number(lesson.score) >= 70;
      const attempted = lesson.score != null;
      let state = 'locked';
      if (done) state = 'done';
      else if (!currentFound) { state = 'current'; currentFound = true; }
      else if (attempted) state = 'again';
      return { ...lesson, state };
    });
    const completed = nodes.filter((node) => node.state === 'done').length;
    units.push({ index: index + 1, name, nodes, completed, total: nodes.length });
  });
  return units;
}

/** مهام اليوم: ثلاث مهام تُحسب من نشاط اليوم الفعلي. */
export function dailyQuests({ lessons = [], notes = [], friends = 0 }, now = new Date()) {
  const key = now.toISOString().slice(0, 10);
  const todayLessons = lessons.filter((lesson) => String(lesson.created_at || '').slice(0, 10) === key);
  const todayNotes = notes.filter((note) => String(note.created_at || '').slice(0, 10) === key);
  const scored = lessons.filter((lesson) => lesson.score != null && String(lesson.created_at || '').slice(0, 10) === key);
  return [
    { id: 'lesson', label: 'أضف درسًا واحدًا', icon: '▤', done: todayLessons.length, goal: 1, xp: 10 },
    { id: 'quiz', label: 'أكمل اختبارًا واحدًا', icon: '◎', done: scored.length, goal: 1, xp: 15 },
    { id: 'note', label: 'اكتب ملاحظة', icon: '✎', done: todayNotes.length, goal: 1, xp: 5 },
    { id: 'friend', label: 'أضف صديقًا', icon: '✚', done: Math.min(friends, 1), goal: 1, xp: 10 },
  ].map((quest) => ({ ...quest, complete: quest.done >= quest.goal, pct: Math.min(100, Math.round((quest.done / quest.goal) * 100)) }));
}

/** آخر سبعة أيام: هل كان فيها نشاط؟ لحساب سلسلة الأيام. */
export function weekStrip(lessons = [], now = new Date()) {
  const out = [];
  for (let i = 6; i >= 0; i -= 1) {
    const date = new Date(now.getTime() - i * 86400000);
    const key = date.toISOString().slice(0, 10);
    const count = lessons.filter((lesson) => String(lesson.created_at || '').slice(0, 10) === key).length;
    out.push({
      key,
      active: count > 0,
      label: new Intl.DateTimeFormat('ar-EG', { day: 'numeric' }).format(date),
      full: new Intl.DateTimeFormat('ar-EG', { weekday: 'long' }).format(date),
    });
  }
  return out;
}

/** تصفية المستخدمين المقترحين: استبعاد الأصدقاء والطلبات القائمة. */
export function filterCandidates(results = [], friends = [], incoming = [], outgoing = []) {
  const known = new Set([
    ...friends.map((row) => row.id),
    ...incoming.map((row) => row.id),
    ...outgoing.map((row) => row.id),
  ]);
  return results.filter((row) => !known.has(row.id));
}

export function notificationIcon(kind) {
  return {
    system: '✦',
    friend: '✚',
    message: '✉',
    achievement: '★',
    broadcast: '◈',
  }[kind] || '✦';
}
