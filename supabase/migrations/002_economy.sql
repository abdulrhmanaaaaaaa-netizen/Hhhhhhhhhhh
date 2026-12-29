-- ============================================================================
-- مَسار — اقتصاد المنصّة: قلوب، جواهر، خطط، أصدقاء، صلاحيات المطوّر
-- شغّله بعد 001_sada.sql. آمن للتشغيل أكثر من مرة.
-- ============================================================================

-- ---------------------------------------------------------------- الأعمدة
alter table public.sada_profiles add column if not exists gems          integer not null default 60 check (gems >= 0);
alter table public.sada_profiles add column if not exists hearts        integer not null default 5  check (hearts between 0 and 5);
alter table public.sada_profiles add column if not exists hearts_date   date;
alter table public.sada_profiles add column if not exists plan          text not null default 'free' check (plan in ('free', 'pro'));
alter table public.sada_profiles add column if not exists plan_expires_at timestamptz;
alter table public.sada_profiles add column if not exists unlimited     boolean not null default false;
alter table public.sada_profiles add column if not exists avatar_url    text;

alter table public.sada_lessons  add column if not exists gem_cost integer not null default 10 check (gem_cost between 0 and 50);

-- ---------------------------------------------------------------- الجواهر: سجل
create table if not exists public.sada_gem_ledger (
  id         bigserial primary key,
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  amount     integer not null,
  reason     text not null default 'lesson',
  lesson_id  uuid references public.sada_lessons(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists sada_gem_ledger_user_idx on public.sada_gem_ledger (user_id, created_at desc);

alter table public.sada_gem_ledger enable row level security;
drop policy if exists "ledger: read own" on public.sada_gem_ledger;
create policy "ledger: read own" on public.sada_gem_ledger
  for select using ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------- الأصدقاء
create table if not exists public.sada_friendships (
  id         uuid primary key default gen_random_uuid(),
  requester  uuid not null default auth.uid() references auth.users(id) on delete cascade,
  addressee  uuid not null references auth.users(id) on delete cascade,
  status     text not null default 'pending' check (status in ('pending', 'accepted', 'blocked')),
  created_at timestamptz not null default now(),
  unique (requester, addressee),
  check (requester <> addressee)
);
create index if not exists sada_friendships_addressee_idx on public.sada_friendships (addressee, status);

alter table public.sada_friendships enable row level security;
drop policy if exists "friends: read own" on public.sada_friendships;
create policy "friends: read own" on public.sada_friendships
  for select using ((select auth.uid()) in (requester, addressee));
drop policy if exists "friends: send" on public.sada_friendships;
create policy "friends: send" on public.sada_friendships
  for insert with check ((select auth.uid()) = requester);
drop policy if exists "friends: answer" on public.sada_friendships;
create policy "friends: answer" on public.sada_friendships
  for update using ((select auth.uid()) = addressee) with check ((select auth.uid()) = addressee);

-- ---------------------------------------------------------------- القلوب
-- يرجع القلوب المتاحة اليوم، ويصفّرها لو اليوم اتغيّر.
create or replace function public.sada_hearts()
returns integer
language plpgsql security definer set search_path = '' as $$
declare left_hearts integer;
begin
  insert into public.sada_profiles (id) values (auth.uid()) on conflict (id) do nothing;
  update public.sada_profiles
     set hearts = 5, hearts_date = current_date
   where id = auth.uid() and (hearts_date is null or hearts_date < current_date);
  select hearts into left_hearts from public.sada_profiles where id = auth.uid();
  return coalesce(left_hearts, 5);
end; $$;
revoke all on function public.sada_hearts() from public, anon;
grant execute on function public.sada_hearts() to authenticated;

-- ينقص قلب واحد عند غلطة، ويرجع المتبقي. صاحب النسخة بلا حد ما ينقصش.
create or replace function public.sada_lose_heart()
returns integer
language plpgsql security definer set search_path = '' as $$
declare left_hearts integer; unlimited_flag boolean;
begin
  perform public.sada_hearts();
  select unlimited into unlimited_flag from public.sada_profiles where id = auth.uid();
  if coalesce(unlimited_flag, false) then return 5; end if;
  update public.sada_profiles
     set hearts = greatest(0, hearts - 1)
   where id = auth.uid()
   returning hearts into left_hearts;
  return coalesce(left_hearts, 0);
end; $$;
revoke all on function public.sada_lose_heart() from public, anon;
grant execute on function public.sada_lose_heart() to authenticated;

-- ---------------------------------------------------------------- الجواهر
create or replace function public.sada_spend_gems(p_amount integer, p_lesson uuid default null)
returns integer
language plpgsql security definer set search_path = '' as $$
declare left_gems integer; unlimited_flag boolean; cost integer;
begin
  cost := greatest(0, least(50, coalesce(p_amount, 0)));
  select unlimited into unlimited_flag from public.sada_profiles where id = auth.uid();
  if coalesce(unlimited_flag, false) then
    select gems into left_gems from public.sada_profiles where id = auth.uid();
    return coalesce(left_gems, 0);
  end if;
  update public.sada_profiles set gems = gems - cost
   where id = auth.uid() and gems >= cost
   returning gems into left_gems;
  if left_gems is null then raise exception 'not_enough_gems' using errcode = 'P0001'; end if;
  insert into public.sada_gem_ledger (user_id, amount, reason, lesson_id)
  values (auth.uid(), -cost, 'lesson', p_lesson);
  return left_gems;
end; $$;
revoke all on function public.sada_spend_gems(integer, uuid) from public, anon;
grant execute on function public.sada_spend_gems(integer, uuid) to authenticated;

-- ---------------------------------------------------------------- المطوّر
-- يرفع بريدًا إلى برو (أو بلا حد) — للمطوّر فقط.
create or replace function public.sada_admin_grant(p_email text, p_days integer default 30, p_unlimited boolean default false)
returns text
language plpgsql security definer set search_path = '' as $$
declare is_dev boolean; target uuid;
begin
  select (role = 'developer') into is_dev from public.sada_profiles where id = auth.uid();
  if not coalesce(is_dev, false) then raise exception 'forbidden' using errcode = 'P0001'; end if;
  select id into target from auth.users where lower(email) = lower(trim(p_email));
  if target is null then return 'no_such_user'; end if;
  update public.sada_profiles
     set plan = 'pro',
         unlimited = coalesce(p_unlimited, false),
         plan_expires_at = case when p_days is null then null else now() + make_interval(days => greatest(1, p_days)) end
   where id = target;
  return 'ok';
end; $$;
revoke all on function public.sada_admin_grant(text, integer, boolean) from public, anon;
grant execute on function public.sada_admin_grant(text, integer, boolean) to authenticated;

create or replace function public.sada_admin_revoke(p_email text)
returns text
language plpgsql security definer set search_path = '' as $$
declare is_dev boolean; target uuid;
begin
  select (role = 'developer') into is_dev from public.sada_profiles where id = auth.uid();
  if not coalesce(is_dev, false) then raise exception 'forbidden' using errcode = 'P0001'; end if;
  select id into target from auth.users where lower(email) = lower(trim(p_email));
  if target is null then return 'no_such_user'; end if;
  update public.sada_profiles set plan = 'free', unlimited = false, plan_expires_at = null where id = target;
  return 'ok';
end; $$;
revoke all on function public.sada_admin_revoke(text) from public, anon;
grant execute on function public.sada_admin_revoke(text) to authenticated;

-- ---------------------------------------------------------------- حساب المطوّر
-- صاحب المنصّة: صلاحيات كاملة وبلا حدود.
update public.sada_profiles p
   set role = 'developer', plan = 'pro', unlimited = true, plan_expires_at = null
  from auth.users u
 where u.id = p.id and lower(u.email) = lower('haider.a.h.g.1@gmail.com');

-- لو الحساب لسه ما سجّلش، السطر ده بيشتغل أول ما يدخل.
create or replace function public.sada_claim_developer()
returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.sada_profiles p
     set role = 'developer', plan = 'pro', unlimited = true
    from auth.users u
   where u.id = p.id and p.id = auth.uid()
     and lower(u.email) = lower('haider.a.h.g.1@gmail.com');
end; $$;
revoke all on function public.sada_claim_developer() from public, anon;
grant execute on function public.sada_claim_developer() to authenticated;

-- ---------------------------------------------------------------- قراءة البروفايل
create or replace function public.sada_me()
returns table (id uuid, display_name text, role text, xp integer, streak integer,
               daily_goal integer, gems integer, hearts integer, plan text,
               unlimited boolean, plan_expires_at timestamptz)
language sql security definer set search_path = '' as $$
  select p.id, p.display_name, p.role, p.xp, p.streak, p.daily_goal,
         p.gems, public.sada_hearts(), p.plan, p.unlimited, p.plan_expires_at
    from public.sada_profiles p where p.id = auth.uid();
$$;
revoke all on function public.sada_me() from public, anon;
grant execute on function public.sada_me() to authenticated;
