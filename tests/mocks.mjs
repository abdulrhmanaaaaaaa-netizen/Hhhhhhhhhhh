// بيانات وهمية مشتركة بين اختبار المتصفح واختبار العروض.

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const iso = (minutesAgo) => new Date(Date.now() - minutesAgo * 60000).toISOString();

const PROFILE = { id: 'user-1', display_name: 'حيدر', role: 'developer', xp: 340, streak: 6, daily_goal: 3, onboarding_done: true };
const LESSONS = [
  { id: 'lesson-1', title: 'الخلية النباتية', subject: 'أحياء', score: 88, created_at: iso(60 * 26) },
  { id: 'lesson-2', title: 'الذرة والروابط', subject: 'كيمياء', score: 76, created_at: iso(60 * 20) },
  { id: 'lesson-3', title: 'الحرب العالمية الأولى', subject: 'تاريخ', score: 55, created_at: iso(60 * 12) },
  { id: 'lesson-4', title: 'المشتقات وقواعدها', subject: 'لغة عربية', score: null, created_at: iso(60 * 4) },
  { id: 'lesson-5', title: 'الطاقة والحركة', subject: 'فيزياء', score: null, created_at: iso(60 * 2) },
];
const LESSON_FULL = {
  ...LESSONS[0],
  source: 'image',
  extracted_text: 'تتكوّن الخلية النباتية من جدار خلوي وغشاء بلازمي وسيتوبلازم ونواة وبلاستيدات خضراء وفجوة عصارية كبيرة.',
  content: {
    title: 'الخلية النباتية',
    summary: 'الخلية النباتية وحدة البناء في النبات، وتتميّز بثلاثة عناصر لا توجد في الخلية الحيوانية: الجدار الخلوي، والبلاستيدات الخضراء، والفجوة العصارية الكبيرة.',
    lessonOverview: 'يفسّر الدرس كيف تحصل النباتات على غذائها، ولماذا تكون قادرة على الوقوف منتصبة دون هيكل عظمي.',
    deepExplanation: 'الجدار الخلوي غلاف خارجي من السليلوز يمنح الخلية شكلها ويحميها من التمزّق عند امتلائها بالماء.\nالبلاستيدات الخضراء عضيّات تحتوي الكلوروفيل، وهو الصبغ الذي يلتقط ضوء الشمس لتحويل الماء وثاني أكسيد الكربون إلى غذاء.\nالفجوة العصارية الكبيرة كيس مملوء بالعصارة الخلوية، يحفظ ضغط الامتلاء فتبقى الأوراق مشدودة.',
    sections: [
      { title: 'الجدار الخلوي', explanation: 'غلاف صلب نسبيًّا من السليلوز، يوجد خارج الغشاء البلازمي، ووظيفته الحماية والدعم.', keyTerms: ['السليلوز', 'الدعم'] },
      { title: 'البلاستيدات الخضراء', explanation: 'عضيّات تحتوي الكلوروفيل، وفيها يتم البناء الضوئي.', keyTerms: ['الكلوروفيل', 'البناء الضوئي'] },
      { title: 'الفجوة العصارية', explanation: 'تجمع الماء والأملاح، وتزيد حجم الخلية فتشدّ الأنسجة.', keyTerms: ['ضغط الامتلاء'] },
    ],
    keyPoints: [
      'الجدار الخلوي من السليلوز، ولا يوجد في الخلايا الحيوانية.',
      'البلاستيدات الخضراء موضع البناء الضوئي بفضل الكلوروفيل.',
      'الفجوة العصارية الكبيرة تحفظ ضغط الامتلاء فتبقى الأوراق مشدودة.',
      'النواة تحمل المادة الوراثية وتنظّم نشاط الخلية.',
    ],
    keyTerms: ['السليلوز', 'الكلوروفيل', 'ضغط الامتلاء', 'البناء الضوئي'],
  },
  quiz: [],
};

const SCHEDULE = [
  { id: 's1', title: 'مراجعة الأحياء', day: 0, start_time: '18:00:00', done: true },
  { id: 's2', title: 'حل مسائل كيمياء', day: 1, start_time: '17:30:00', done: false },
];
const NOTES = [
  { id: 'n1', title: 'جدار الخلية', body: 'الجدار الخلوي يمنح الخلية شكلها ويحميها، وهو من السليلوز في النبات.', tags: ['أحياء'], color: 'sage', pinned: true, lesson_id: 'lesson-1', created_at: iso(300), updated_at: iso(120) },
  { id: 'n2', title: 'الرابطة التساهمية', body: 'مشاركة إلكترونات بين ذرتين، وتكون قوية في الجزيئات.', tags: ['كيمياء', 'مراجعة'], color: 'sand', pinned: false, lesson_id: 'lesson-2', created_at: iso(600), updated_at: iso(500) },
  { id: 'n3', title: 'أسباب الحرب', body: 'التحالفات والسباق الاستعماري وتنامي القومية.', tags: ['تاريخ'], color: 'sky', pinned: false, lesson_id: 'lesson-3', created_at: iso(900), updated_at: iso(800) },
];
const FRIEND_ROWS = [
  { id: 'f1', display_name: 'مريم', xp: 720, streak: 12, status: 'accepted', direction: 'in', since: iso(5000) },
  { id: 'f2', display_name: 'يوسف', xp: 480, streak: 4, status: 'accepted', direction: 'out', since: iso(4000) },
  { id: 'f3', display_name: 'سلمى', xp: 260, streak: 9, status: 'accepted', direction: 'in', since: iso(3000) },
  { id: 'f4', display_name: 'عمر', xp: 610, streak: 2, status: 'pending', direction: 'in', since: iso(120) },
  { id: 'f5', display_name: 'نور', xp: 190, streak: 1, status: 'pending', direction: 'out', since: iso(240) },
];
const CONVS = [
  { id: 'c1', kind: 'group', title: 'مراجعة الأحياء', other_id: null, other_name: null, member_count: 4, last_body: 'نبدأ بالخلية النباتية؟', last_at: iso(9), unread: 2 },
  { id: 'c2', kind: 'dm', title: null, other_id: 'f1', other_name: 'مريم', member_count: 2, last_body: 'شكرًا على الملاحظات!', last_at: iso(45), unread: 0 },
  { id: 'c3', kind: 'dm', title: null, other_id: 'f2', other_name: 'يوسف', member_count: 2, last_body: 'أرسل لي تلخيص الكيمياء', last_at: iso(180), unread: 0 },
];
const MESSAGES = [
  { id: 'm1', body: 'أهلًا بالجميع، هل نبدأ بمراجعة الخلية النباتية؟', created_at: iso(120), sender: 'f1', sender_name: 'مريم' },
  { id: 'm2', body: 'فكرة ممتازة. أبدأ بالجدار الخلوي.', created_at: iso(110), sender: 'user-1', sender_name: 'حيدر' },
  { id: 'm3', body: 'أضفت ملاحظة عن البلاستيدات في صفحة الملاحظات.', created_at: iso(40), sender: 'f3', sender_name: 'سلمى' },
  { id: 'm4', body: 'نبدأ بالخلية النباتية؟', created_at: iso(9), sender: 'f1', sender_name: 'مريم' },
];
const NOTIFICATIONS = [
  { id: 'no1', kind: 'broadcast', title: 'تحديث جديد في المنصة', body: 'أضفنا مسار التعلّم وملاحظاتك وأصدقاءك. جرّبها الآن.', read: false, created_at: iso(30) },
  { id: 'no2', kind: 'friend', title: 'طلب صداقة من عمر', body: 'يريد عمر أن ينضم إلى قائمة أصدقائك.', read: false, created_at: iso(120) },
  { id: 'no3', kind: 'message', title: 'رسالة جديدة', body: 'مريم: نبدأ بالخلية النباتية؟', read: false, created_at: iso(9) },
  { id: 'no4', kind: 'achievement', title: 'وسام جديد', body: 'أتممت خمسة دروس هذا الشهر.', read: true, created_at: iso(2000) },
  { id: 'no5', kind: 'system', title: 'أهلًا بك في مِداد', body: 'حسابك جاهز. أضف درسك الأول.', read: true, created_at: iso(4000) },
];
const TRANSCRIPT = 'الخلية النباتية وحدة بناء النبات، وتتميّز بثلاثة عناصر: الجدار الخلوي من السليلوز، والبلاستيدات الخضراء التي تحتوي الكلوروفيل، والفجوة العصارية الكبيرة التي تحفظ ضغط الامتلاء.';
const AVATAR = 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2C7450"/><stop offset="1" stop-color="#0F3B2A"/></linearGradient></defs><rect width="120" height="120" fill="url(#g)"/><circle cx="60" cy="46" r="21" fill="#F4EFE6"/><path d="M18 120c0-24 19-40 42-40s42 16 42 40z" fill="#F4EFE6" opacity=".92"/></svg>');
const CHAT_REPLY = 'الخلية النباتية تختلف عن الحيوانية في ثلاثة أمور: الجدار الخلوي، والبلاستيدات الخضراء، والفجوة العصارية الكبيرة. تحب أن أشرح كل واحدة بجملة؟';

export const json = (data) => ({
  responseCode: 200,
  responseHeaders: [
    { name: 'Content-Type', value: 'application/json' },
    { name: 'Access-Control-Allow-Origin', value: '*' },
  ],
  body: Buffer.from(JSON.stringify(data)).toString('base64'),
});

export function route(url) {
  if (url.includes('/api/lesson/chat')) return json({ reply: CHAT_REPLY });
  if (url.includes('/api/lesson/transcribe')) return json({ text: TRANSCRIPT });
  if (url.includes('/api/')) return json({ error: 'not mocked' });
  if (!url.includes('supabase.co')) return null;
  if (url.includes('/auth/v1/user')) return json({ id: 'user-1', email: 'student@example.com', created_at: '2026-11-01T00:00:00Z' });
  if (url.includes('/auth/v1/')) return json({ id: 'user-1', email: 'student@example.com', created_at: '2026-11-01T00:00:00Z' });
  if (url.includes('/rpc/attempts_left')) return json(3);
  if (url.includes('/rpc/sada_me')) return json([{ ...PROFILE, gems: 42, hearts: 3, plan: 'free', unlimited: false, plan_expires_at: null }]);
  if (url.includes('/rpc/sada_badges')) return json([{ friends: 3, requests: 2, messages: 2, notifications: 3 }]);
  if (url.includes('/rpc/sada_friend_list')) return json(FRIEND_ROWS);
  if (url.includes('/rpc/sada_search_users')) return json([
    { id: 'u9', display_name: 'خالد', xp: 150, streak: 3 },
    { id: 'u10', display_name: 'ليلى', xp: 430, streak: 7 },
  ]);
  if (url.includes('/rpc/sada_thread_list')) return json(CONVS);
  if (url.includes('/rpc/sada_thread_messages')) return json(MESSAGES);
  if (url.includes('/rpc/sada_open_dm')) return json('c2');
  if (url.includes('/rpc/sada_send_message')) return json('m9');
  if (url.includes('/rpc/sada_create_group')) return json('c9');
  if (url.includes('/rpc/sada_mark_read')) return json(null);
  if (url.includes('/rpc/sada_mark_notifications_read')) return json(null);
  if (url.includes('/rpc/sada_broadcast')) return json(128);
  if (url.includes('/rpc/sada_complete_onboarding')) return json(20);
  if (url.includes('/rpc/sada_respond_friend') || url.includes('/rpc/sada_remove_friend')) return json(true);
  if (url.includes('/rpc/sada_lose_heart')) return json(2);
  if (url.includes('/rpc/sada_spend_gems')) return json(30);
  if (url.includes('/rpc/sada_admin_grant')) return json('ok');
  if (url.includes('/rpc/leaderboard')) return json([{ id: 'f1', display_name: 'مريم', xp: 720, streak: 12 }, { id: 'user-1', display_name: 'حيدر', xp: 340, streak: 6 }]);
  if (url.includes('/rpc/public_profile')) return json([{ display_name: 'مريم', xp: 720, streak: 12, lessons: 14, joined: '2026-09-14T00:00:00Z', bio: 'طالبة ثانوية، أهتم بالأحياء والكيمياء', avatar_url: AVATAR }]);
  if (url.includes('/sada_profiles')) return json([{ ...PROFILE, bio: 'طالب ثانوي، أهتم بالأحياء والكيمياء', avatar_url: AVATAR, onboarding_done: true }]);
  if (url.includes('/sada_schedule')) return json(SCHEDULE);
  if (url.includes('/sada_lessons')) {
    const match = url.match(/id=eq\.([^&]+)/);
    if (match) return json([{ ...LESSON_FULL, id: decodeURIComponent(match[1]) }]);
    return json(LESSONS);
  }
  if (url.includes('/sada_notes')) return json(NOTES);
  if (url.includes('/sada_notifications')) return json(NOTIFICATIONS);
  if (url.includes('/sada_friendships')) return json(null);
  return json([]);
}

