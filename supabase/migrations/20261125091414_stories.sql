create table public.stories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles on delete cascade,
  kind text not null check (kind in('photo','video','quote')),
  media_key text,
  poster_key text,
  quote_text text check(char_length(quote_text) between 1 and 240),
  quote_style jsonb,
  alt text not null default '' check(char_length(alt)<=140),
  is_pinned boolean not null default false,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now()+interval '24 hours',
  removed_at timestamptz,
  check(expires_at=created_at+interval '24 hours'),
  check((kind='quote' and quote_text is not null and media_key is null and poster_key is null)
    or (kind='photo' and media_key is not null and poster_key is null and quote_text is null and length(alt)>0)
    or (kind='video' and media_key is not null and poster_key is not null and quote_text is null and length(alt)>0))
);
create index stories_expiry on public.stories(expires_at);
create index stories_by_author on public.stories(user_id,expires_at desc);
create index stories_media_lookup on public.stories(media_key) where media_key is not null;
create index stories_poster_lookup on public.stories(poster_key) where poster_key is not null;
create unique index one_pinned_quote on public.stories(is_pinned) where is_pinned;
create table public.story_views (
  story_id uuid not null references public.stories on delete cascade,
  viewer_id uuid not null references public.profiles on delete cascade,
  viewed_at timestamptz not null default now(),
  primary key(story_id,viewer_id)
);
create table private.story_reactions (
  story_id uuid not null references public.stories on delete cascade,
  viewer_id uuid not null references public.profiles on delete cascade,
  emoji text not null check(emoji in('🔥','💪')),
  primary key(story_id,viewer_id,emoji)
);
create function private.live_story(item uuid) returns boolean language sql stable security definer set search_path=''
as $$ select exists(select 1 from public.stories s join public.profiles p on p.id=s.user_id
  where s.id=item and s.expires_at>now() and s.removed_at is null and p.status='active') $$;
revoke all on function private.live_story(uuid) from public;
grant execute on function private.live_story(uuid) to authenticated;
alter table public.stories enable row level security;
alter table public.story_views enable row level security;
alter table private.story_reactions enable row level security;
create policy stories_active on public.stories for select to authenticated using ((select private.is_member())
  and expires_at>now() and removed_at is null and ((select private.is_owner()) or private.live_story(id)));
create policy views_read on public.story_views for select to authenticated using ((select private.is_member()) and private.live_story(story_id)
  and (viewer_id=(select auth.uid()) or exists(select 1 from public.stories s where s.id=story_id and s.user_id=(select auth.uid()))));
revoke all on public.stories,public.story_views from anon,authenticated;
grant select on public.stories,public.story_views to authenticated;

create function public.publish_story(kind_name text, file_id uuid, poster_id uuid, quote text, style jsonb, description text)
returns uuid language plpgsql security definer set search_path=''
as $$
declare actor uuid:=private.require_member(); result uuid; object text; poster text;
begin
  if kind_name='quote' then
    if jsonb_typeof(style) is distinct from 'object' or length(style::text)>300
      or coalesce(style->>'background','') not in ('volt','charcoal','ember','steel','night','chalk')
      or coalesce(style->>'font','') not in ('display','body','serif')
      or char_length(coalesce(style->>'attribution',''))>60 then raise invalid_parameter_value; end if;
  elsif kind_name='photo' then object:=private.attach_upload(actor,file_id,'story_photo');
  elsif kind_name='video' then
    object:=private.attach_upload(actor,file_id,'story_video');
    poster:=private.attach_upload(actor,poster_id,'story_poster');
  else raise invalid_parameter_value; end if;
  if not private.consume_rate_limit('story',actor::text,20,interval '1 day') then
    raise exception using errcode='P0429',message='You can post twenty stories per day. Try again tomorrow.';
  end if;
  insert into public.stories(user_id,kind,media_key,poster_key,quote_text,quote_style,alt)
    values(actor,kind_name,object,poster,quote,style,description) returning id into result;
  return result;
end $$;

create function public.active_stories(author uuid default null) returns setof jsonb language plpgsql stable security definer set search_path=''
as $$
declare actor uuid:=private.require_member();
begin
  return query select jsonb_build_object('id',s.id,'kind',s.kind,'media_key',s.media_key,'poster_key',s.poster_key,'quote',s.quote_text,'style',s.quote_style,
    'alt',s.alt,'pinned',s.is_pinned,'created_at',s.created_at,'expires_at',s.expires_at,'mine',s.user_id=actor,
    'seen',s.user_id=actor or exists(select 1 from public.story_views v where v.viewer_id=actor and v.story_id=s.id),
    'author',jsonb_build_object('handle',p.handle,'name',p.display_name,'avatar',p.avatar_key))
  from public.stories s join public.profiles p on p.id=s.user_id
  where s.expires_at>now() and s.removed_at is null and p.status='active' and (author is null or s.user_id=author)
  order by s.is_pinned desc,s.created_at desc,s.id limit 150;
end $$;

create function public.view_story(item uuid) returns void language plpgsql security definer set search_path=''
as $$
declare actor uuid:=private.require_member();
begin
  if not private.live_story(item) then raise no_data_found; end if;
  insert into public.story_views(story_id,viewer_id) select id,actor from public.stories where id=item and user_id<>actor on conflict do nothing;
end $$;

create function public.story_viewer_list(item uuid) returns setof jsonb language plpgsql stable security definer set search_path=''
as $$
declare actor uuid:=private.require_member();
begin
  if not private.live_story(item) or not exists(select 1 from public.stories where id=item and user_id=actor) then raise insufficient_privilege; end if;
  return query select jsonb_build_object('name',p.display_name,'handle',p.handle,'viewed_at',v.viewed_at)
    from public.story_views v join public.profiles p on p.id=v.viewer_id where v.story_id=item order by v.viewed_at desc;
end $$;

create function public.react_story(item uuid,reaction text) returns void language plpgsql security definer set search_path=''
as $$
declare actor uuid:=private.require_member(); author uuid;
begin
  if reaction not in('🔥','💪') or not private.live_story(item) then raise invalid_parameter_value; end if;
  select user_id into author from public.stories where id=item;
  if author=actor then return; end if;
  if not private.consume_rate_limit('story-reaction',actor::text,120,interval '1 day') then
    raise exception using errcode='P0429',message='You have reached the daily reaction limit.';
  end if;
  insert into private.story_reactions(story_id,viewer_id,emoji) values(item,actor,reaction) on conflict do nothing;
  if found and exists(select 1 from public.profiles where id=author and notifications_enabled) then
    perform private.notify(author,'story_reaction',jsonb_build_object('id',item,'emoji',reaction));
  end if;
end $$;

create function public.studio_story(verb text,item uuid,explanation text) returns void language plpgsql security definer set search_path=''
as $$
declare actor uuid:=private.require_owner(); author uuid;
begin
  if verb='story-pin' then
    perform pg_advisory_xact_lock(438118);
    if not private.live_story(item) then raise no_data_found; end if;
    update public.stories set is_pinned=false where is_pinned and id<>item;
    update public.stories set is_pinned=true where id=item and kind='quote' and expires_at>now() and removed_at is null returning user_id into author;
  elsif verb='story-remove' then
    if char_length(coalesce(explanation,'')) not between 2 and 400 then raise invalid_parameter_value; end if;
    update public.stories set removed_at=now(),is_pinned=false where id=item and expires_at>now() and removed_at is null returning user_id into author;
    if author is not null then perform private.notify(author,'story_removed',jsonb_build_object('reason',explanation)); end if;
  else raise invalid_parameter_value; end if;
  if author is null then raise no_data_found; end if;
  perform private.audit(actor,verb,'story',item,explanation);
end $$;

create or replace function private.reportable(kind text, item uuid) returns boolean
language sql stable security definer set search_path=''
as $$
 select case kind
   when 'lift' then exists(select 1 from public.lifts l join public.profiles p on p.id=l.user_id where l.id=item and l.status in('unverified','verified') and p.status='active')
   when 'profile' then exists(select 1 from public.profiles where id=item and status='active' and role in('member','owner'))
   when 'post' then private.post_access(item) and exists(select 1 from public.posts where id=item and status='active')
   when 'story' then private.live_story(item)
   else false end
$$;

create function public.media_access(object_key text) returns boolean language sql stable security definer set search_path=''
as $$
select public.lift_media_access(object_key)
  or exists(select 1 from public.post_media m where m.key=object_key and private.post_access(m.post_id))
  or (private.is_member() and exists(select 1 from public.stories s where object_key in(s.media_key,s.poster_key) and private.live_story(s.id)))
$$;

revoke all on function public.publish_story(text,uuid,uuid,text,jsonb,text),public.active_stories(uuid),
  public.view_story(uuid),public.story_viewer_list(uuid),public.react_story(uuid,text),public.studio_story(text,uuid,text),public.media_access(text) from public,anon,authenticated;
grant execute on function public.publish_story(text,uuid,uuid,text,jsonb,text),public.active_stories(uuid),
  public.view_story(uuid),public.story_viewer_list(uuid),public.react_story(uuid,text),public.studio_story(text,uuid,text) to authenticated;
grant execute on function public.media_access(text) to anon,authenticated;
