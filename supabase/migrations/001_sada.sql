-- ============================================================================
-- صَدى — مخطط قاعدة البيانات
-- شغّله مرة واحدة في SQL Editor. آمن للتشغيل أكثر من مرة.
-- الجداول مسبوقة بـ sada_ عشان ما تتعارضش مع أي جدول موجود في المشروع.
--
-- ملاحظات الأداء والأمان المطبّقة هنا (حسب دليل Supabase):
--   • كل auth.uid() في سياسات RLS ملفوف في (select ...) عشان يتنادى مرة واحدة
--     للاستعلام كله بدل مرة لكل صف.
--   • كل دالة security definer معاها set search_path = '' وكل الأسماء مؤهّلة،
--     عشان ما ينفعش حد يزرع دالة بنفس الاسم في schema تانية.
--   • كل دالة security definer معاها revoke من anon وpublic، وgrant للمستخدم
--     المسجّل بس.
--   • فهارس على كل عمود مستخدم في RLS أو في ترتيب القوائم.
-- ============================================================================

create extension if not exists pgcrypto;

-- ----------------------------------------------------------------------------
create table if not exists public.sada_profiles (
  id              uuid primary key references auth.users(id) on delete cascade,
  display_name    text not null default 'طالب',
  role            text not null default 'student' check (role in ('student', 'developer')),
  xp              integer not null default 0 check (xp >= 0),
  streak          integer not null default 0 check (streak >= 0),
  last_study_date date,
  daily_goal      integer not null default 3 check (daily_goal between 1 and 20),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

alter table public.sada_profiles
  add column if not exists daily_goal integer not null default 3 check (daily_goal between 1 and 20);

-- ----------------------------------------------------------------------------
create table if not exists public.sada_lessons (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title          text not null default 'درس',
  subject        text not null default 'عام',
  source         text not null default 'text' check (source in ('text', 'image', 'voice')),
  extracted_text text,
  content        jsonb not null default '{}'::jsonb,
  quiz           jsonb not null default '[]'::jsonb,
  score          integer check (score between 0 and 100),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create index if not exists sada_lessons_user_created_idx
  on public.sada_lessons (user_id, created_at desc);

-- ----------------------------------------------------------------------------
create table if not exists public.sada_quiz_attempts (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  lesson_id  uuid references public.sada_lessons(id) on delete cascade,
  question   text not null,
  answer     text not null,
  correct    boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists sada_attempts_user_idx
  on public.sada_quiz_attempts (user_id, created_at desc);
create index if not exists sada_attempts_lesson_idx
  on public.sada_quiz_attempts (lesson_id);

-- ----------------------------------------------------------------------------
create table if not exists public.sada_daily_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  day     date not null default (now() at time zone 'utc')::date,
  count   integer not null default 0 check (count >= 0),
  primary key (user_id, day)
);

-- ----------------------------------------------------------------------------
create table if not exists public.sada_schedule (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title        text not null check (char_length(title) between 1 and 120),
  subject      text not null default 'عام',
  day          smallint not null check (day between 0 and 6),
  start_time   time not null default '18:00',
  duration_min integer not null default 45 check (duration_min between 5 and 300),
  done         boolean not null default false,
  created_at   timestamptz not null default now()
);

create index if not exists sada_schedule_user_day_idx
  on public.sada_schedule (user_id, day, start_time);
-- فهرس جزئي: الحصص اللي لسه ما خلصتش هي اللي بتتقرا كل مرة
create index if not exists sada_schedule_pending_idx
  on public.sada_schedule (user_id, day) where done = false;

-- ----------------------------------------------------------------------------
-- RLS
-- ----------------------------------------------------------------------------
alter table public.sada_profiles      enable row level security;
alter table public.sada_lessons       enable row level security;
alter table public.sada_quiz_attempts enable row level security;
alter table public.sada_daily_usage   enable row level security;
alter table public.sada_schedule      enable row level security;

drop policy if exists sada_profiles_own on public.sada_profiles;
create policy sada_profiles_own on public.sada_profiles
  for all using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

drop policy if exists sada_lessons_own on public.sada_lessons;
create policy sada_lessons_own on public.sada_lessons
  for all using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

drop policy if exists sada_attempts_own on public.sada_quiz_attempts;
create policy sada_attempts_own on public.sada_quiz_attempts
  for all using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

drop policy if exists sada_usage_own on public.sada_daily_usage;
create policy sada_usage_own on public.sada_daily_usage
  for select using ((select auth.uid()) = user_id);

drop policy if exists sada_schedule_own on public.sada_schedule;
create policy sada_schedule_own on public.sada_schedule
  for all using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- ----------------------------------------------------------------------------
-- الملف الشخصي بيتعمل تلقائياً مع أي حساب جديد
-- ----------------------------------------------------------------------------
create or replace function public.sada_handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.sada_profiles (id, display_name)
  values (
    new.id,
    coalesce(
      new.raw_user_meta_data->>'display_name',
      split_part(coalesce(new.email, 'student'), '@', 1),
      'طالب'
    )
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

revoke execute on function public.sada_handle_new_user() from public, anon, authenticated;

drop trigger if exists sada_on_auth_user_created on auth.users;
create trigger sada_on_auth_user_created
  after insert on auth.users
  for each row execute function public.sada_handle_new_user();

-- ----------------------------------------------------------------------------
-- استهلاك محاولة: بيرجع المتبقي، أو -1 للمطوّر (بلا حد)
-- ----------------------------------------------------------------------------
create or replace function public.consume_attempt()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  user_role text;
  used integer;
  daily_limit constant integer := 5;
begin
  if uid is null then
    raise exception 'not authenticated';
  end if;

  select p.role into user_role from public.sada_profiles p where p.id = uid;
  if user_role = 'developer' then
    return -1;
  end if;

  insert into public.sada_daily_usage as u (user_id, day, count)
  values (uid, (now() at time zone 'utc')::date, 1)
  on conflict (user_id, day) do update
    set count = u.count + 1
    where u.count < daily_limit
  returning u.count into used;

  if used is null then
    return 0;
  end if;

  return greatest(daily_limit - used, 0);
end;
$$;

create or replace function public.attempts_left()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  user_role text;
  used integer;
  daily_limit constant integer := 5;
begin
  if uid is null then return 0; end if;

  select p.role into user_role from public.sada_profiles p where p.id = uid;
  if user_role = 'developer' then return -1; end if;

  select u.count into used from public.sada_daily_usage u
   where u.user_id = uid and u.day = (now() at time zone 'utc')::date;

  return greatest(daily_limit - coalesce(used, 0), 0);
end;
$$;

-- ----------------------------------------------------------------------------
create or replace function public.add_xp(amount integer)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  today date := (now() at time zone 'utc')::date;
  new_xp integer;
begin
  if uid is null then raise exception 'not authenticated'; end if;
  if amount is null or amount < 0 or amount > 500 then raise exception 'invalid amount'; end if;

  update public.sada_profiles p
     set xp = p.xp + amount,
         streak = case
           when p.last_study_date = today then p.streak
           when p.last_study_date = today - 1 then p.streak + 1
           else 1
         end,
         last_study_date = today,
         updated_at = now()
   where p.id = uid
  returning p.xp into new_xp;

  return coalesce(new_xp, 0);
end;
$$;

-- ----------------------------------------------------------------------------
create or replace function public.leaderboard()
returns table (id uuid, display_name text, xp integer, streak integer)
language sql
security definer
set search_path = ''
stable
as $$
  select p.id, p.display_name, p.xp, p.streak
    from public.sada_profiles p
   order by p.xp desc, p.streak desc
   limit 50;
$$;

-- ----------------------------------------------------------------------------
-- صلاحيات الدوال: للمستخدم المسجّل بس
-- ----------------------------------------------------------------------------
revoke execute on function public.consume_attempt() from public, anon;
revoke execute on function public.attempts_left()   from public, anon;
revoke execute on function public.add_xp(integer)   from public, anon;
revoke execute on function public.leaderboard()     from public, anon;

grant execute on function public.consume_attempt() to authenticated;
grant execute on function public.attempts_left()   to authenticated;
grant execute on function public.add_xp(integer)   to authenticated;
grant execute on function public.leaderboard()     to authenticated;


-- ----------------------------------------------------------------------------
-- الملف العام: أي مستخدم مسجّل يقدر يشوف بيانات زميله العامة بس
-- (اسم، نقاط، streak، عدد الدروس، تاريخ الانضمام). مفيش إيميل ولا محتوى دروس.
-- ----------------------------------------------------------------------------
create or replace function public.public_profile(p_id uuid)
returns table (display_name text, xp integer, streak integer, lessons integer, joined timestamptz)
language sql
security definer
set search_path = ''
stable
as $$
  select p.display_name,
         p.xp,
         p.streak,
         (select count(*)::int from public.sada_lessons l where l.user_id = p.id),
         p.created_at
    from public.sada_profiles p
   where p.id = p_id;
$$;

revoke execute on function public.public_profile(uuid) from public, anon;
grant execute on function public.public_profile(uuid) to authenticated;

-- ----------------------------------------------------------------------------
-- حاوية التسجيلات الصوتية
-- ----------------------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('recordings', 'recordings', false)
on conflict (id) do nothing;

drop policy if exists sada_recordings_rw on storage.objects;
create policy sada_recordings_rw on storage.objects
  for all
  using (bucket_id = 'recordings' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'recordings' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- ----------------------------------------------------------------------------
-- تحويل حساب لمطوّر (بعد ما تسجّل حسابك العادي، غيّر الإيميل)
-- ----------------------------------------------------------------------------
-- update public.sada_profiles
--    set role = 'developer'
--  where id = (select id from auth.users where email = 'you@example.com');
