// اختبارات المنطق الخالص لواجهات المجتمع ومسار التعلّم.
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  initials, timeAgo, conversationTitle, unreadTotal, groupMessagesByDay,
  validateMessage, validateNote, filterNotes, pathUnits, dailyQuests, weekStrip,
  filterCandidates, notificationIcon, dayLabel, clockLabel,
} from '../lib/social.js';
import { nawwaSvg, localAnswer, lessonPrompts, NAWWA_GREETINGS } from '../lib/character.js';

test('initials تُرجع أول حرف أو افتراضيًا «ط»', () => {
  assert.equal(initials('حيدر'), 'ح');
  assert.equal(initials('   مريم '), 'م');
  assert.equal(initials(''), 'ط');
  assert.equal(initials(null), 'ط');
});

test('timeAgo تعطي صياغة عربية للفروق الزمنية', () => {
  const now = new Date('2026-12-24T12:00:00Z').getTime();
  assert.equal(timeAgo(now, now), 'الآن');
  assert.equal(timeAgo(now - 60_000, now), 'قبل دقيقة');
  assert.equal(timeAgo(now - 2 * 60_000, now), 'قبل دقيقتين');
  assert.equal(timeAgo(now - 5 * 60_000, now), 'قبل ٥ دقائق');
  assert.equal(timeAgo(now - 3 * 3600_000, now), 'قبل ٣ ساعات');
  assert.equal(timeAgo(now - 26 * 3600_000, now), 'أمس');
  assert.equal(timeAgo(now - 8 * 86400_000, now), 'قبل أسبوع');
  assert.equal(timeAgo('غير صالح', now), '');
});

test('dayLabel و clockLabel يعملان على تواريخ صحيحة', () => {
  const now = new Date('2026-12-24T12:00:00Z');
  assert.equal(dayLabel('2026-12-24T08:00:00Z', now.getTime()), 'اليوم');
  assert.equal(dayLabel('2026-12-23T08:00:00Z', now.getTime()), 'أمس');
  assert.ok(clockLabel('2026-12-24T08:30:00Z').length > 0);
  assert.equal(clockLabel('bad'), '');
});

test('عنوان المحادثة يتبع النوع', () => {
  assert.equal(conversationTitle({ kind: 'group', title: 'مراجعة' }, 'u1'), 'مراجعة');
  assert.equal(conversationTitle({ kind: 'dm', other_name: 'مريم' }, 'u1'), 'مريم');
  assert.equal(conversationTitle({ kind: 'dm', members: [{ id: 'u1' }, { id: 'u2', display_name: 'يوسف' }] }, 'u1'), 'يوسف');
  assert.equal(conversationTitle(null, 'u1'), 'محادثة');
});

test('unreadTotal يجمع غير المقروء فقط', () => {
  assert.equal(unreadTotal([{ unread: 2 }, { unread: 0 }, { unread: '3' }]), 5);
  assert.equal(unreadTotal([]), 0);
});

test('groupMessagesByDay تجمع تحت عنوان اليوم', () => {
  const groups = groupMessagesByDay([
    { id: 1, created_at: '2026-12-24T09:00:00Z' },
    { id: 2, created_at: '2026-12-24T10:00:00Z' },
    { id: 3, created_at: '2026-12-23T10:00:00Z' },
  ]);
  assert.equal(groups.length, 2);
  assert.equal(groups[0].items.length, 2);
  assert.equal(groups[1].items.length, 1);
});

test('التحقق من الرسالة يرفض الفراغ والطويل', () => {
  assert.equal(validateMessage('  ').ok, false);
  assert.equal(validateMessage('x'.repeat(2001)).ok, false);
  assert.deepEqual(validateMessage('  مرحبًا  '), { ok: true, text: 'مرحبًا' });
});

test('التحقق من الملاحظة يملأ عنوانًا من النص', () => {
  assert.equal(validateNote('', '').ok, false);
  const ok = validateNote('', 'نص الملاحظة هنا');
  assert.equal(ok.ok, true);
  assert.equal(ok.title, 'نص الملاحظة هنا');
  assert.equal(validateNote('x'.repeat(161), 'نص').ok, false);
});

test('filterNotes تبحث في العنوان والنص والوسوم', () => {
  const notes = [
    { id: '1', title: 'جدار الخلية', body: 'سليلوز', tags: ['أحياء'] },
    { id: '2', title: 'الرابطة', body: 'إلكترونات', tags: ['كيمياء'] },
  ];
  assert.equal(filterNotes(notes, { query: 'سليلوز' }).length, 1);
  assert.equal(filterNotes(notes, { query: 'كيمياء' }).length, 1);
  assert.equal(filterNotes(notes, { tag: 'أحياء' }).length, 1);
  assert.equal(filterNotes(notes, {}).length, 2);
  assert.equal(filterNotes(notes, { query: 'لا يوجد' }).length, 0);
});

test('pathUnits تبني وحدات وتحدد الحالي والمقفل', () => {
  const lessons = [
    { id: 'a', title: 'الخلية', subject: 'أحياء', score: 90, created_at: '2026-12-20T10:00:00Z' },
    { id: 'b', title: 'النسيج', subject: 'أحياء', score: null, created_at: '2026-12-21T10:00:00Z' },
    { id: 'c', title: 'الذرة', subject: 'كيمياء', score: 40, created_at: '2026-12-22T10:00:00Z' },
  ];
  const units = pathUnits(lessons);
  assert.equal(units.length, 2);
  assert.equal(units[0].name, 'أحياء');
  assert.equal(units[0].completed, 1);
  assert.equal(units[0].nodes[0].state, 'done');
  assert.equal(units[0].nodes[1].state, 'current');
  assert.equal(units[1].nodes[0].state, 'again');
  assert.deepEqual(pathUnits([]), []);
});

test('dailyQuests تحسب التقدّم من نشاط اليوم', () => {
  const now = new Date('2026-12-24T12:00:00Z');
  const quests = dailyQuests({
    lessons: [
      { created_at: '2026-12-24T08:00:00Z', score: 80 },
      { created_at: '2026-12-20T08:00:00Z', score: 70 },
    ],
    notes: [{ created_at: '2026-12-24T09:00:00Z' }],
    friends: 2,
  }, now);
  assert.equal(quests.length, 4);
  assert.equal(quests.find((q) => q.id === 'lesson').complete, true);
  assert.equal(quests.find((q) => q.id === 'quiz').complete, true);
  assert.equal(quests.find((q) => q.id === 'note').complete, true);
  assert.equal(quests.find((q) => q.id === 'friend').complete, true);
});

test('weekStrip تعطي سبعة أيام وتحدد النشِطة', () => {
  const now = new Date('2026-12-24T12:00:00Z');
  const days = weekStrip([{ created_at: '2026-12-24T08:00:00Z' }], now);
  assert.equal(days.length, 7);
  assert.equal(days[6].active, true);
  assert.equal(days[5].active, false);
});

test('filterCandidates تستبعد المعروفين', () => {
  const results = [{ id: '1' }, { id: '2' }, { id: '3' }];
  const out = filterCandidates(results, [{ id: '1' }], [{ id: '2' }], []);
  assert.deepEqual(out.map((r) => r.id), ['3']);
});

test('notificationIcon تعطي رمزًا لكل نوع', () => {
  assert.equal(notificationIcon('friend'), '✚');
  assert.equal(notificationIcon('message'), '✉');
  assert.equal(notificationIcon('غير معروف'), '✦');
});

test('رسم نُوّة متجهي ويحمل الحالات', () => {
  const idle = nawwaSvg({ size: 100 });
  assert.ok(idle.startsWith('<svg'));
  assert.ok(idle.includes('nw--idle'));
  assert.ok(idle.includes('viewBox="0 0 220 272"'));
  assert.ok(nawwaSvg({ mood: 'happy' }).includes('nw--happy'));
  assert.ok(nawwaSvg({ mood: 'sad' }).includes('nw--sad'));
  assert.ok(!idle.includes('<script'));
});

test('ردود نُوّة المحلية لا تختلق محتوى درس', () => {
  assert.ok(localAnswer('').length > 0);
  assert.ok(localAnswer('اشرح لي الدرس').includes('درس'));
  assert.ok(localAnswer('كلام لا يشبه أي طلب').includes('سجّل الدخول'));
  assert.equal(NAWWA_GREETINGS.length > 0, true);
});

test('lessonPrompts تُبنى من محتوى الدرس', () => {
  const prompts = lessonPrompts({ content: { keyTerms: ['السليلوز'], keyPoints: ['الجدار يحمي'] } });
  assert.equal(prompts.length, 4);
  assert.ok(prompts.some((p) => p.includes('السليلوز')));
  assert.equal(lessonPrompts(null).length >= 2, true);
});
