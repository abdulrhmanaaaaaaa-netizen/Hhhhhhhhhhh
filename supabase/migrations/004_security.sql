-- إغلاق ثغرات الصلاحيات. شغّله في Supabase SQL Editor بعد 001 و002 و003.
-- 1) البروفايل: لا يعدّل المستخدم الجواهر أو الخطة أو الدور أو النقاط
revoke insert, update on public.sada_profiles from anon, authenticated;
grant insert (id, display_name) on public.sada_profiles to authenticated;
grant update (display_name, daily_goal, onboarding_done, bio, avatar_url, interests, last_seen)
  on public.sada_profiles to authenticated;

-- 2) عضوية المحادثة: كان يمكن تغيير conversation_id وقراءة محادثات الغير
revoke update on public.sada_conversation_members from anon, authenticated;
grant update (last_read_at) on public.sada_conversation_members to authenticated;

-- 3) الإشعارات: تعليم كمقروء فقط
revoke update on public.sada_notifications from anon, authenticated;
grant update (read) on public.sada_notifications to authenticated;

-- 4) الصداقة: لا يُنشأ طلب "مقبول" من طرف واحد
revoke update on public.sada_friendships from anon, authenticated;
grant update (status) on public.sada_friendships to authenticated;
drop policy if exists "friends: send" on public.sada_friendships;
create policy "friends: send" on public.sada_friendships
  for insert with check ((select auth.uid()) = requester and status = 'pending');
