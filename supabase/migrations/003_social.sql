-- ============================================================================
-- مِداد — طبقة المجتمع: ملاحظات، أصدقاء، محادثات فردية وجماعية، إشعارات
-- شغّله بعد 001_sada.sql و002_economy.sql. آمن للتشغيل أكثر من مرة.
--
-- نفس قواعد 001: كل auth.uid() ملفوف في (select ...)، كل دالة security definer
-- معاها set search_path = '' وأسماء مؤهّلة، وكل الدوال مسحوبة من anon.
-- ============================================================================

-- ---------------------------------------------------------------- الملف الشخصي
alter table public.sada_profiles add column if not exists onboarding_done boolean not null default false;
alter table public.sada_profiles add column if not exists bio        text;
alter table public.sada_profiles add column if not exists interests  text[] not null default '{}';
alter table public.sada_profiles add column if not exists last_seen  timestamptz;
alter table public.sada_profiles add column if not exists avatar_url text;

-- صورة الحساب والنبذة تظهران في الملف العام، فالدالة ترجعهما مع بقية البيانات.
-- صورة واحدة لكل مستخدم لا تزيد عن ٤٠٠ كيلوبايت.
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'sada_profiles_avatar_size'
  ) then
    alter table public.sada_profiles
      add constraint sada_profiles_avatar_size
      check (avatar_url is null or char_length(avatar_url) <= 560000);
  end if;
end $$;

-- الملف العام يعرض الصورة والنبذة أيضاً (العمودان أُنشئا أعلاه، فلا مشكلة في الترتيب).
-- نوع الإرجاع تغيّر، فالحذف قبل الإنشاء مطلوب.
drop function if exists public.public_profile(uuid);
create or replace function public.public_profile(p_id uuid)
returns table (display_name text, xp integer, streak integer, lessons integer, joined timestamptz, bio text, avatar_url text)
language sql
security definer
set search_path = ''
stable
as $$
  select p.display_name,
         p.xp,
         p.streak,
         (select count(*)::int from public.sada_lessons l where l.user_id = p.id),
         p.created_at,
         p.bio,
         p.avatar_url
    from public.sada_profiles p
   where p.id = p_id;
$$;
revoke execute on function public.public_profile(uuid) from public, anon;
grant execute on function public.public_profile(uuid) to authenticated;

-- ---------------------------------------------------------------- الملاحظات
create table if not exists public.sada_notes (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  lesson_id  uuid references public.sada_lessons(id) on delete set null,
  title      text not null check (char_length(title) between 1 and 160),
  body       text not null default '',
  tags       text[] not null default '{}',
  color      text not null default 'sage' check (color in ('sage', 'sand', 'sky', 'rose')),
  pinned     boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists sada_notes_user_idx on public.sada_notes (user_id, pinned desc, updated_at desc);

alter table public.sada_notes enable row level security;
drop policy if exists sada_notes_own on public.sada_notes;
create policy sada_notes_own on public.sada_notes
  for all using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------- المحادثات
create table if not exists public.sada_conversations (
  id              uuid primary key default gen_random_uuid(),
  kind            text not null default 'dm' check (kind in ('dm', 'group')),
  title           text,
  created_by      uuid default auth.uid() references auth.users(id) on delete set null,
  last_message_at timestamptz not null default now(),
  created_at      timestamptz not null default now()
);
create index if not exists sada_conversations_recent_idx on public.sada_conversations (last_message_at desc);

create table if not exists public.sada_conversation_members (
  conversation_id uuid not null references public.sada_conversations(id) on delete cascade,
  user_id         uuid not null references auth.users(id) on delete cascade,
  joined_at       timestamptz not null default now(),
  last_read_at    timestamptz not null default now(),
  primary key (conversation_id, user_id)
);
create index if not exists sada_members_user_idx on public.sada_conversation_members (user_id);

create table if not exists public.sada_messages (
  id              uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.sada_conversations(id) on delete cascade,
  sender          uuid not null default auth.uid() references auth.users(id) on delete cascade,
  body            text not null check (char_length(body) between 1 and 2000),
  created_at      timestamptz not null default now()
);
create index if not exists sada_messages_conv_idx on public.sada_messages (conversation_id, created_at desc);

-- ---------------------------------------------------------------- الإشعارات
create table if not exists public.sada_notifications (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users(id) on delete cascade,
  kind       text not null default 'system' check (kind in ('system', 'friend', 'message', 'achievement', 'broadcast')),
  title      text not null,
  body       text not null default '',
  link       text,
  actor      uuid references auth.users(id) on delete set null,
  read       boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists sada_notifications_user_idx on public.sada_notifications (user_id, read, created_at desc);

-- ---------------------------------------------------------------- مساعد العضوية
-- security definer عشان تتخطى RLS جدول الأعضاء وما تعملش استدعاء دائري.
create or replace function public.sada_is_member(p_conv uuid)
returns boolean
language sql security definer set search_path = '' stable as $$
  select exists (
    select 1 from public.sada_conversation_members m
     where m.conversation_id = p_conv and m.user_id = auth.uid()
  );
$$;
revoke all on function public.sada_is_member(uuid) from public, anon;
grant execute on function public.sada_is_member(uuid) to authenticated;

-- ---------------------------------------------------------------- RLS
alter table public.sada_conversations        enable row level security;
alter table public.sada_conversation_members enable row level security;
alter table public.sada_messages             enable row level security;
alter table public.sada_notifications        enable row level security;

drop policy if exists sada_conv_read on public.sada_conversations;
create policy sada_conv_read on public.sada_conversations
  for select using (public.sada_is_member(id));

drop policy if exists sada_conv_create on public.sada_conversations;
create policy sada_conv_create on public.sada_conversations
  for insert with check ((select auth.uid()) = created_by);

drop policy if exists sada_members_read on public.sada_conversation_members;
create policy sada_members_read on public.sada_conversation_members
  for select using (public.sada_is_member(conversation_id));

drop policy if exists sada_members_self on public.sada_conversation_members;
create policy sada_members_self on public.sada_conversation_members
  for update using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

drop policy if exists sada_messages_read on public.sada_messages;
create policy sada_messages_read on public.sada_messages
  for select using (public.sada_is_member(conversation_id));

drop policy if exists sada_messages_send on public.sada_messages;
create policy sada_messages_send on public.sada_messages
  for insert with check ((select auth.uid()) = sender and public.sada_is_member(conversation_id));

drop policy if exists sada_notif_read on public.sada_notifications;
create policy sada_notif_read on public.sada_notifications
  for select using ((select auth.uid()) = user_id);

drop policy if exists sada_notif_update on public.sada_notifications;
create policy sada_notif_update on public.sada_notifications
  for update using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

drop policy if exists sada_notif_delete on public.sada_notifications;
create policy sada_notif_delete on public.sada_notifications
  for delete using ((select auth.uid()) = user_id);

-- الأصدقاء: من 002، وناقص بس حذف الطلب من أي من الطرفين.
drop policy if exists "friends: remove" on public.sada_friendships;
create policy "friends: remove" on public.sada_friendships
  for delete using ((select auth.uid()) in (requester, addressee));

-- ---------------------------------------------------------------- الأصدقاء
create or replace function public.sada_friend_list()
returns table (id uuid, display_name text, xp integer, streak integer, status text, direction text, since timestamptz)
language sql security definer set search_path = '' stable as $$
  select p.id,
         p.display_name,
         p.xp,
         p.streak,
         f.status,
         case when f.requester = auth.uid() then 'out' else 'in' end,
         f.created_at
    from public.sada_friendships f
    join public.sada_profiles p
      on p.id = case when f.requester = auth.uid() then f.addressee else f.requester end
   where auth.uid() in (f.requester, f.addressee)
   order by f.created_at desc
   limit 200;
$$;
revoke all on function public.sada_friend_list() from public, anon;
grant execute on function public.sada_friend_list() to authenticated;

create or replace function public.sada_search_users(p_q text)
returns table (id uuid, display_name text, xp integer, streak integer)
language sql security definer set search_path = '' stable as $$
  select p.id, p.display_name, p.xp, p.streak
    from public.sada_profiles p
   where p.id <> auth.uid()
     and coalesce(p_q, '') <> ''
     and (p.display_name ilike '%' || p_q || '%'
          or p.id::text = p_q
          or exists (select 1 from auth.users u where u.id = p.id and u.email ilike p_q))
   order by p.xp desc
   limit 12;
$$;
revoke all on function public.sada_search_users(text) from public, anon;
grant execute on function public.sada_search_users(text) to authenticated;

create or replace function public.sada_respond_friend(p_id uuid, p_accept boolean)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare requester uuid;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;

  select f.requester into requester
    from public.sada_friendships f
   where f.addressee = auth.uid() and f.requester = p_id and f.status = 'pending'
   limit 1;

  if requester is null then return false; end if;

  if p_accept then
    update public.sada_friendships f
       set status = 'accepted'
     where f.addressee = auth.uid() and f.requester = p_id;

    insert into public.sada_notifications (user_id, kind, title, body, actor, link)
    values (requester, 'friend', 'تم قبول طلب الصداقة', 'أصبحتما صديقين في مِداد، ويمكنكما التحدّث الآن.', auth.uid(), '/friends');
  else
    delete from public.sada_friendships f
     where f.addressee = auth.uid() and f.requester = p_id;
  end if;

  return true;
end; $$;
revoke all on function public.sada_respond_friend(uuid, boolean) from public, anon;
grant execute on function public.sada_respond_friend(uuid, boolean) to authenticated;

create or replace function public.sada_remove_friend(p_id uuid)
returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  delete from public.sada_friendships f
   where (f.requester = auth.uid() and f.addressee = p_id)
      or (f.addressee = auth.uid() and f.requester = p_id);
  return true;
end; $$;
revoke all on function public.sada_remove_friend(uuid) from public, anon;
grant execute on function public.sada_remove_friend(uuid) to authenticated;

-- ---------------------------------------------------------------- المحادثات
create or replace function public.sada_open_dm(p_other uuid)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare conv uuid;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if p_other is null or p_other = auth.uid() then raise exception 'invalid peer'; end if;

  select c.id into conv
    from public.sada_conversations c
    join public.sada_conversation_members m1 on m1.conversation_id = c.id and m1.user_id = auth.uid()
    join public.sada_conversation_members m2 on m2.conversation_id = c.id and m2.user_id = p_other
   where c.kind = 'dm'
   limit 1;

  if conv is not null then return conv; end if;

  insert into public.sada_conversations (kind, created_by) values ('dm', auth.uid()) returning id into conv;
  insert into public.sada_conversation_members (conversation_id, user_id) values (conv, auth.uid()), (conv, p_other);
  return conv;
end; $$;
revoke all on function public.sada_open_dm(uuid) from public, anon;
grant execute on function public.sada_open_dm(uuid) to authenticated;

create or replace function public.sada_create_group(p_title text, p_members uuid[])
returns uuid
language plpgsql security definer set search_path = '' as $$
declare conv uuid; member uuid;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if coalesce(trim(p_title), '') = '' then raise exception 'title required'; end if;

  insert into public.sada_conversations (kind, title, created_by)
  values ('group', left(trim(p_title), 80), auth.uid())
  returning id into conv;

  insert into public.sada_conversation_members (conversation_id, user_id) values (conv, auth.uid());

  foreach member in array coalesce(p_members, '{}'::uuid[]) loop
    if member <> auth.uid() then
      insert into public.sada_conversation_members (conversation_id, user_id)
      values (conv, member) on conflict do nothing;
      insert into public.sada_notifications (user_id, kind, title, body, actor, link)
      values (member, 'system', 'أُضفت إلى مجموعة', coalesce(left(trim(p_title), 80), 'مجموعة'), auth.uid(), '/messages');
    end if;
  end loop;

  return conv;
end; $$;
revoke all on function public.sada_create_group(text, uuid[]) from public, anon;
grant execute on function public.sada_create_group(text, uuid[]) to authenticated;

create or replace function public.sada_thread_list()
returns table (id uuid, kind text, title text, other_id uuid, other_name text,
               member_count integer, last_body text, last_at timestamptz, unread integer)
language sql security definer set search_path = '' stable as $$
  select c.id,
         c.kind,
         c.title,
         (select m.user_id from public.sada_conversation_members m
           where m.conversation_id = c.id and m.user_id <> auth.uid() limit 1) as other_id,
         (select p.display_name from public.sada_conversation_members m
            join public.sada_profiles p on p.id = m.user_id
           where m.conversation_id = c.id and m.user_id <> auth.uid() limit 1) as other_name,
         (select count(*)::int from public.sada_conversation_members m where m.conversation_id = c.id),
         (select msg.body from public.sada_messages msg
           where msg.conversation_id = c.id order by msg.created_at desc limit 1),
         c.last_message_at,
         (select count(*)::int from public.sada_messages msg
            join public.sada_conversation_members m
              on m.conversation_id = msg.conversation_id and m.user_id = auth.uid()
           where msg.conversation_id = c.id
             and msg.sender <> auth.uid()
             and msg.created_at > m.last_read_at)
    from public.sada_conversations c
    join public.sada_conversation_members me
      on me.conversation_id = c.id and me.user_id = auth.uid()
   order by c.last_message_at desc
   limit 100;
$$;
revoke all on function public.sada_thread_list() from public, anon;
grant execute on function public.sada_thread_list() to authenticated;

create or replace function public.sada_thread_messages(p_conv uuid, p_after timestamptz default null)
returns table (id uuid, body text, created_at timestamptz, sender uuid, sender_name text)
language sql security definer set search_path = '' stable as $$
  select msg.id,
         msg.body,
         msg.created_at,
         msg.sender,
         coalesce(p.display_name, 'عضو')
    from public.sada_messages msg
    left join public.sada_profiles p on p.id = msg.sender
   where msg.conversation_id = p_conv
     and public.sada_is_member(p_conv)
     and (p_after is null or msg.created_at > p_after)
   order by msg.created_at asc
   limit 300;
$$;
revoke all on function public.sada_thread_messages(uuid, timestamptz) from public, anon;
grant execute on function public.sada_thread_messages(uuid, timestamptz) to authenticated;

create or replace function public.sada_send_message(p_conv uuid, p_body text)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare new_id uuid; recipient uuid;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if not public.sada_is_member(p_conv) then raise exception 'not a member'; end if;
  if coalesce(trim(p_body), '') = '' then raise exception 'empty message'; end if;

  insert into public.sada_messages (conversation_id, sender, body)
  values (p_conv, auth.uid(), left(trim(p_body), 2000))
  returning id into new_id;

  update public.sada_conversations c set last_message_at = now() where c.id = p_conv;
  update public.sada_conversation_members m set last_read_at = now()
   where m.conversation_id = p_conv and m.user_id = auth.uid();

  for recipient in
    select m.user_id from public.sada_conversation_members m
     where m.conversation_id = p_conv and m.user_id <> auth.uid()
  loop
    insert into public.sada_notifications (user_id, kind, title, body, actor, link)
    values (
      recipient,
      'message',
      'رسالة جديدة',
      (select p.display_name from public.sada_profiles p where p.id = auth.uid()) || ': ' || left(trim(p_body), 90),
      auth.uid(),
      '/messages'
    );
  end loop;

  return new_id;
end; $$;
revoke all on function public.sada_send_message(uuid, text) from public, anon;
grant execute on function public.sada_send_message(uuid, text) to authenticated;

create or replace function public.sada_mark_read(p_conv uuid)
returns void
language sql security definer set search_path = '' as $$
  update public.sada_conversation_members m
     set last_read_at = now()
   where m.conversation_id = p_conv and m.user_id = auth.uid();
$$;
revoke all on function public.sada_mark_read(uuid) from public, anon;
grant execute on function public.sada_mark_read(uuid) to authenticated;

-- ---------------------------------------------------------------- الإشعارات
create or replace function public.sada_badges()
returns table (friends integer, requests integer, messages integer, notifications integer)
language sql security definer set search_path = '' stable as $$
  select
    (select count(*)::int from public.sada_friendships f
      where f.status = 'accepted' and auth.uid() in (f.requester, f.addressee)),
    (select count(*)::int from public.sada_friendships f
      where f.status = 'pending' and f.addressee = auth.uid()),
    (select coalesce(sum(x.n), 0)::int from (
        select (select count(*) from public.sada_messages msg
                 where msg.conversation_id = c.id
                   and msg.sender <> auth.uid()
                   and msg.created_at > m.last_read_at) as n
          from public.sada_conversations c
          join public.sada_conversation_members m
            on m.conversation_id = c.id and m.user_id = auth.uid()
     ) x),
    (select count(*)::int from public.sada_notifications n
      where n.user_id = auth.uid() and n.read = false);
$$;
revoke all on function public.sada_badges() from public, anon;
grant execute on function public.sada_badges() to authenticated;

create or replace function public.sada_mark_notifications_read()
returns void
language sql security definer set search_path = '' as $$
  update public.sada_notifications n set read = true
   where n.user_id = auth.uid() and n.read = false;
$$;
revoke all on function public.sada_mark_notifications_read() from public, anon;
grant execute on function public.sada_mark_notifications_read() to authenticated;

-- بثّ من المطوّر إلى كل الحسابات.
create or replace function public.sada_broadcast(p_title text, p_body text)
returns integer
language plpgsql security definer set search_path = '' as $$
declare is_dev boolean; sent integer;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;

  select (p.role = 'developer') into is_dev from public.sada_profiles p where p.id = auth.uid();
  if not coalesce(is_dev, false) then raise exception 'developer only'; end if;
  if coalesce(trim(p_title), '') = '' then raise exception 'title required'; end if;

  insert into public.sada_notifications (user_id, kind, title, body, actor, link)
  select p.id, 'broadcast', left(trim(p_title), 120), left(coalesce(trim(p_body), ''), 1000), auth.uid(), '/notifications'
    from public.sada_profiles p
   where p.id <> auth.uid();

  get diagnostics sent = row_count;
  return sent;
end; $$;
revoke all on function public.sada_broadcast(text, text) from public, anon;
grant execute on function public.sada_broadcast(text, text) to authenticated;

-- ---------------------------------------------------------------- الترحيب
create or replace function public.sada_complete_onboarding(p_goal integer, p_interests text[])
returns integer
language plpgsql security definer set search_path = '' as $$
declare already boolean;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;

  select p.onboarding_done into already from public.sada_profiles p where p.id = auth.uid();

  update public.sada_profiles p
     set onboarding_done = true,
         daily_goal = greatest(1, least(20, coalesce(p_goal, p.daily_goal))),
         interests = coalesce(p_interests, '{}'),
         xp = p.xp + case when coalesce(already, false) then 0 else 20 end,
         updated_at = now()
   where p.id = auth.uid();

  if not coalesce(already, false) then
    insert into public.sada_notifications (user_id, kind, title, body, link)
    values (
      auth.uid(),
      'system',
      'أهلًا بك في مِداد',
      'حسابك جاهز. أضف درسك الأول واحصل على شرح وأسئلة تقيس فهمك.',
      '/new'
    );
    return 20;
  end if;

  return 0;
end; $$;
revoke all on function public.sada_complete_onboarding(integer, text[]) from public, anon;
grant execute on function public.sada_complete_onboarding(integer, text[]) to authenticated;
