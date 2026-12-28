-- إشعار للمستلم عند وصول طلب صداقة (شغّله بعد 004)
create or replace function public.sada_notify_friend_request()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'pending' then
    insert into public.sada_notifications (user_id, kind, title, body, actor, link)
    values (new.addressee, 'friend', 'طلب صداقة جديد', 'لديك طلب صداقة في مِداد.', new.requester, '/friends');
  end if;
  return new;
end; $$;
revoke all on function public.sada_notify_friend_request() from public, anon, authenticated;

drop trigger if exists sada_friend_request_notify on public.sada_friendships;
create trigger sada_friend_request_notify after insert on public.sada_friendships
  for each row execute function public.sada_notify_friend_request();
