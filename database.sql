-- Fāhem Supabase schema
-- Run in Supabase SQL Editor. Row ownership is enforced with RLS.
create extension if not exists pgcrypto;

create table if not exists public.user_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default 'طالب جديد',
  avatar_url text,
  xp integer not null default 0 check (xp >= 0),
  streak integer not null default 0 check (streak >= 0),
  last_study_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.user_profiles add column if not exists last_study_date date;

create table if not exists public.lessons (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  subject text not null default 'أخرى',
  content jsonb not null default '{}'::jsonb,
  image_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.study_tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  subject text not null default 'أخرى',
  due_date date,
  completed boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.class_schedule (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  subject text not null default 'أخرى',
  class_date date not null,
  class_time time not null default '12:00',
  created_at timestamptz not null default now()
);

create table if not exists public.quiz_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  lesson_id uuid references public.lessons(id) on delete set null,
  question_id text not null,
  subject text not null default 'أخرى',
  topic text,
  question_text text not null,
  student_answer text not null,
  verdict text not null check (verdict in ('correct','partially_correct','incorrect','uncertain')),
  score integer not null default 0 check (score between 0 and 100),
  explanation text,
  model_answer text,
  created_at timestamptz not null default now()
);

create index if not exists lessons_user_created_idx on public.lessons(user_id, created_at desc);
create index if not exists lessons_user_subject_idx on public.lessons(user_id, subject);
create index if not exists tasks_user_due_idx on public.study_tasks(user_id, due_date, completed);
create index if not exists schedule_user_date_idx on public.class_schedule(user_id, class_date, class_time);
create index if not exists quiz_user_subject_idx on public.quiz_attempts(user_id, subject, score);
create index if not exists quiz_user_created_idx on public.quiz_attempts(user_id, created_at desc);

alter table public.user_profiles enable row level security;
alter table public.lessons enable row level security;
alter table public.study_tasks enable row level security;
alter table public.class_schedule enable row level security;
alter table public.quiz_attempts enable row level security;

drop policy if exists "profile owner" on public.user_profiles;
create policy "profile owner" on public.user_profiles for all using (auth.uid() = id) with check (auth.uid() = id);
drop policy if exists "students manage lessons" on public.lessons;
create policy "students manage lessons" on public.lessons for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "students manage tasks" on public.study_tasks;
create policy "students manage tasks" on public.study_tasks for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "students manage classes" on public.class_schedule;
create policy "students manage classes" on public.class_schedule for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "students manage attempts" on public.quiz_attempts;
create policy "students manage attempts" on public.quiz_attempts for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('lesson-images', 'lesson-images', false, 12582912, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = false, file_size_limit = 12582912, allowed_mime_types = array['image/jpeg','image/png','image/webp'];
drop policy if exists "students upload own lesson images" on storage.objects;
create policy "students upload own lesson images" on storage.objects for insert to authenticated with check (bucket_id='lesson-images' and (storage.foldername(name))[1]=auth.uid()::text);
drop policy if exists "students view own lesson images" on storage.objects;
create policy "students view own lesson images" on storage.objects for select to authenticated using (bucket_id='lesson-images' and (storage.foldername(name))[1]=auth.uid()::text);
drop policy if exists "students delete own lesson images" on storage.objects;
create policy "students delete own lesson images" on storage.objects for delete to authenticated using (bucket_id='lesson-images' and (storage.foldername(name))[1]=auth.uid()::text);

-- Google sign-in: enable Google in Authentication > Providers and set the provider credentials and redirect URL in Supabase.
-- Never place a service_role key in the client app.
