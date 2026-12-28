import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ACHIEVEMENTS, bySubject, computeStats, isCorrect, lastSevenDays,
  levelOf, levelProgress, normalizeAnswer, unlockedAchievements,
} from '../lib/scoring.js';

test('levelOf: كل ١٠٠ نقطة مستوى', () => {
  assert.equal(levelOf(0), 1);
  assert.equal(levelOf(99), 1);
  assert.equal(levelOf(100), 2);
  assert.equal(levelOf(340), 4);
  assert.equal(levelOf(null), 1);
});

test('levelProgress: الباقي جوه المستوى', () => {
  assert.equal(levelProgress(340), 40);
  assert.equal(levelProgress(0), 0);
});

test('normalizeAnswer: التشكيل والهمزات والتاء المربوطة', () => {
  assert.equal(normalizeAnswer('أَحْمَد'), 'احمد');
  assert.equal(normalizeAnswer('مدرسة'), 'مدرسه');
  assert.equal(normalizeAnswer('  خلية   نباتية '), 'خليه نباتيه');
});

test('isCorrect: بيقبل الصيغ البديلة', () => {
  const q = { answer: 'السليلوز', acceptedAnswers: ['سليلوز', 'السيليلوز'] };
  assert.equal(isCorrect(q, 'السليلوز'), true);
  assert.equal(isCorrect(q, 'سليلوز'), true);
  assert.equal(isCorrect(q, 'الكيتين'), false);
  assert.equal(isCorrect(q, ''), false);
});

test('isCorrect: سؤال بدون acceptedAnswers ما ينكسرش', () => {
  assert.equal(isCorrect({ answer: 'النواة' }, 'النواة'), true);
  assert.equal(isCorrect({ answer: 'النواة' }, 'الغشاء'), false);
});

test('computeStats: متوسط وأفضل نتيجة', () => {
  const lessons = [
    { score: 80 }, { score: 60 }, { score: null }, { score: 100 },
  ];
  const s = computeStats(lessons, { xp: 340, streak: 6 }, [{}, {}]);
  assert.equal(s.lessons, 4);
  assert.equal(s.scored, 3);
  assert.equal(s.avg, 80);
  assert.equal(s.best, 100);
  assert.equal(s.slots, 2);
});

test('computeStats: بدون دروس ما يقسمش على صفر', () => {
  const s = computeStats([], {}, []);
  assert.equal(s.avg, 0);
  assert.equal(s.best, 0);
  assert.equal(s.lessons, 0);
});

test('unlockedAchievements: بيتفتح بالشروط', () => {
  const none = unlockedAchievements({ lessons: 0, streak: 0, avg: 0, xp: 0, slots: 0 });
  assert.equal(none.length, 0);

  const some = unlockedAchievements({ lessons: 5, streak: 3, avg: 85, xp: 120, slots: 3 });
  const ids = some.map((a) => a.id);
  assert.deepEqual(ids.sort(), ['first', 'five', 'plan', 'score80', 'streak3', 'xp100']);
  assert.equal(ACHIEVEMENTS.length, 8);
});

test('lastSevenDays: ٧ أيام واليوم في الآخر', () => {
  const now = new Date('2026-12-22T12:00:00Z');
  const lessons = [
    { created_at: '2026-12-22T09:00:00Z' },
    { created_at: '2026-12-22T10:00:00Z' },
    { created_at: '2026-12-20T09:00:00Z' },
    { created_at: '2026-01-01T09:00:00Z' },
  ];
  const days = lastSevenDays(lessons, now);
  assert.equal(days.length, 7);
  assert.equal(days[6].key, '2026-12-22');
  assert.equal(days[6].count, 2);
  assert.equal(days[4].key, '2026-12-20');
  assert.equal(days[4].count, 1);
});

test('bySubject: تجميع وترتيب', () => {
  const rows = bySubject([
    { subject: 'أحياء', score: 80 }, { subject: 'أحياء', score: 60 },
    { subject: 'كيمياء', score: 90 }, { subject: null },
  ]);
  assert.equal(rows[0].name, 'أحياء');
  assert.equal(rows[0].n, 2);
  assert.equal(rows[0].avg, 70);
  assert.equal(rows.find((r) => r.name === 'كيمياء').avg, 90);
  assert.equal(rows.find((r) => r.name === 'عام').n, 1);
});
