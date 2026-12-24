// منطق خالص بدون DOM — عشان يبقى قابل للاختبار في Node من غير متصفح.

export function levelOf(xp) {
  return Math.floor((Number(xp) || 0) / 100) + 1;
}

export function levelProgress(xp) {
  return ((Number(xp) || 0) % 100);
}

/** توحيد الإجابة العربية قبل المقارنة: تشكيل، همزات، تاء مربوطة، مسافات. */
export function normalizeAnswer(value) {
  return String(value ?? '')
    .replace(/[\u064B-\u0652]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isCorrect(question, value) {
  const accepted = [question?.answer, ...(question?.acceptedAnswers || [])].map(normalizeAnswer);
  return accepted.includes(normalizeAnswer(value));
}

export function computeStats(lessons = [], profile = {}, slots = []) {
  const scored = lessons.filter((l) => l.score != null);
  const sum = scored.reduce((total, l) => total + Number(l.score), 0);
  return {
    lessons: lessons.length,
    scored: scored.length,
    avg: scored.length ? Math.round(sum / scored.length) : 0,
    best: scored.length ? Math.max(...scored.map((l) => Number(l.score))) : 0,
    xp: Number(profile?.xp) || 0,
    streak: Number(profile?.streak) || 0,
    slots: slots.length,
  };
}

export const ACHIEVEMENTS = [
  { id: 'first', ico: '🌱', name: 'الخطوة الأولى', desc: 'الدرس الأول', test: (s) => s.lessons >= 1 },
  { id: 'five', ico: '📚', name: 'خمسة دروس', desc: 'خمسة دروس محفوظة', test: (s) => s.lessons >= 5 },
  { id: 'ten', ico: '🎓', name: 'مذاكرة جادّة', desc: 'عشرة دروس', test: (s) => s.lessons >= 10 },
  { id: 'streak3', ico: '🔥', name: 'ثلاثة أيام', desc: 'ثلاثة أيام متواصلة', test: (s) => s.streak >= 3 },
  { id: 'streak7', ico: '⚡', name: 'أسبوع كامل', desc: 'سبعة أيام متواصلة', test: (s) => s.streak >= 7 },
  { id: 'score80', ico: '🎯', name: 'دقّة عالية', desc: 'متوسط ٨٠٪ أو أكثر', test: (s) => s.avg >= 80 },
  { id: 'xp100', ico: '💎', name: 'مئة نقطة', desc: 'مئة نقطة خبرة', test: (s) => s.xp >= 100 },
  { id: 'plan', ico: '🗓', name: 'منظَّم', desc: 'ثلاث حصص في جدولك', test: (s) => s.slots >= 3 },
];

export function unlockedAchievements(stats) {
  return ACHIEVEMENTS.filter((a) => a.test(stats));
}

/** آخر ٧ أيام: عدد الدروس في كل يوم، الأقدم أولاً. */
export function lastSevenDays(lessons = [], now = new Date()) {
  const out = [];
  for (let i = 6; i >= 0; i -= 1) {
    const d = new Date(now);
    d.setDate(d.getDate() - i);
    const key = d.toISOString().slice(0, 10);
    const count = lessons.filter((l) => String(l.created_at || '').slice(0, 10) === key).length;
    out.push({ key, count });
  }
  return out;
}

/** تجميع النتائج حسب المادة، الأعلى عدداً أولاً. */
export function bySubject(lessons = []) {
  const map = new Map();
  for (const lesson of lessons) {
    const name = lesson.subject || 'عام';
    const row = map.get(name) || { name, n: 0, score: 0, scored: 0 };
    row.n += 1;
    if (lesson.score != null) { row.score += Number(lesson.score); row.scored += 1; }
    map.set(name, row);
  }
  return [...map.values()]
    .map((r) => ({ name: r.name, n: r.n, avg: r.scored ? Math.round(r.score / r.scored) : 0 }))
    .sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
}
