-- Optional maintenance. Install only before enabling the approved cleanup schedule.
create or replace function private.queue_expired_media() returns void language plpgsql security definer set search_path=''
as $$
declare item record;
begin
  for item in select key from private.media_uploads where state in('pending','ready') and created_at<now()-interval '1 hour'
    order by created_at limit 500 for update skip locked loop
    perform private.queue_media(item.key);
  end loop;
  for item in select id,media_key,poster_key from public.stories where expires_at<=now() or removed_at is not null
    order by expires_at limit 1000 for update skip locked loop
    perform private.queue_media(item.media_key);
    perform private.queue_media(item.poster_key);
    delete from public.stories where id=item.id;
  end loop;
  for item in select id,video_key,poster_key from public.lifts where status='removed' and removed_at<=now()-interval '90 days'
    order by removed_at limit 250 for update skip locked loop
    perform private.queue_media(item.video_key);
    perform private.queue_media(item.poster_key);
    delete from public.lifts where id=item.id;
  end loop;
  for item in select s.id from public.posts s where s.status='removed' and s.removed_at<=now()-interval '90 days'
    order by s.removed_at limit 250 for update skip locked loop
    perform private.queue_media(m.key) from public.post_media m where m.post_id=item.id;
    delete from public.posts where id=item.id;
  end loop;
  delete from private.rate_events where requested_at<now()-interval '2 days';
  delete from public.leads where created_at<now()-interval '180 days' and stage='lost' and member_id is null;
end $$;

revoke all on function private.queue_expired_media() from public;

create or replace function public.take_media_deletions(max_items integer default 100)
returns table(object_key text) language sql security definer set search_path=''
as $$
 with picked as (select key from private.media_deletions where next_attempt_at<=now()
   order by next_attempt_at,created_at limit least(greatest(max_items,1),500) for update skip locked)
 update private.media_deletions q set attempts=attempts+1,next_attempt_at=now()+interval '30 minutes'
 from picked where q.key=picked.key returning q.key
$$;

create or replace function public.confirm_media_deletion(object_key text)
returns void language plpgsql security definer set search_path=''
as $$
begin
  delete from private.media_deletions where key=object_key;
  if found then delete from private.media_uploads where key=object_key and state='deleting'; end if;
end $$;

revoke all on function public.take_media_deletions(integer),public.confirm_media_deletion(text) from public,anon,authenticated;
grant execute on function public.take_media_deletions(integer),public.confirm_media_deletion(text) to service_role;
