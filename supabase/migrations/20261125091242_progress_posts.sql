create table public.posts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles on delete cascade,
  kind text not null check(kind in('physique','progress')),
  caption text not null default '' check(char_length(caption)<=300),
  visibility text not null default 'members' check(visibility in('members','public')),
  featured boolean not null default false,
  reactions_enabled boolean not null default true,
  status text not null default 'active' check(status in('active','hidden','removed')),
  removed_at timestamptz,
  created_at timestamptz not null default now(),
  check (not featured or (visibility='public' and kind='progress' and status='active'))
);
create table public.post_media (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts on delete cascade,
  key text not null unique,
  width int not null check(width between 1 and 1600),
  height int not null check(height between 1 and 1600),
  position int not null check(position between 0 and 3),
  role text not null check(role in('before','after','normal')),
  taken_on date,
  alt text not null check(char_length(alt) between 1 and 140),
  unique(post_id,position)
);
create table public.reactions (
  id uuid primary key default gen_random_uuid(),
  post_id uuid references public.posts on delete cascade,
  lift_id uuid references public.lifts on delete cascade,
  user_id uuid not null references public.profiles on delete cascade,
  emoji text not null check(emoji in('🔥','💪','👏')),
  created_at timestamptz not null default now(),
  check (num_nonnulls(post_id,lift_id)=1)
);
create unique index post_reaction_per_member on public.reactions(post_id,user_id,emoji) where post_id is not null;
create unique index lift_reaction_per_member on public.reactions(lift_id,user_id,emoji) where lift_id is not null;
create index posts_feed on public.posts(created_at desc,id desc) where status='active';
create index posts_by_member on public.posts(user_id,created_at desc);
create table private.feature_flags (key text primary key, enabled boolean not null default false);
insert into private.feature_flags values('comments',false);
create table public.comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts on delete cascade,
  user_id uuid not null references public.profiles on delete cascade,
  body text not null check(char_length(body) between 1 and 220),
  created_at timestamptz not null default now()
);
create index post_comments_time on public.comments(post_id,created_at);

create function private.post_access(item uuid) returns boolean language sql stable security definer set search_path=''
as $$
select exists(select 1 from public.posts s join public.profiles p on p.id=s.user_id where s.id=item and (
 private.is_owner() or (s.user_id=auth.uid() and p.status='active') or
 (s.status='active' and p.status='active' and (private.is_member() or (s.visibility='public' and s.featured)))))
$$;
create function private.comments_enabled() returns boolean language sql stable security definer set search_path=''
as $$ select coalesce((select enabled from private.feature_flags where key='comments'),false) $$;
revoke all on function private.post_access(uuid),private.comments_enabled() from public;
grant execute on function private.post_access(uuid) to anon,authenticated;
grant execute on function private.comments_enabled() to authenticated;
alter table public.posts enable row level security;
alter table public.post_media enable row level security;
alter table public.reactions enable row level security;
alter table private.feature_flags enable row level security;
alter table public.comments enable row level security;
create policy posts_read on public.posts for select using (private.post_access(id));
create policy post_media_read on public.post_media for select using (private.post_access(post_id));
create policy reactions_read on public.reactions for select to authenticated using ((select private.is_member()) and user_id=(select auth.uid()));
create policy comments_read on public.comments for select to authenticated using ((select private.comments_enabled()) and (select private.is_member()) and private.post_access(post_id));
revoke all on public.posts,public.post_media,public.reactions,public.comments from anon,authenticated;
grant select on public.posts,public.post_media to anon,authenticated;
grant select on public.reactions,public.comments to authenticated;

create function public.create_post(kind_name text, caption_text text, visibility_name text, media jsonb, consent boolean)
returns uuid language plpgsql security definer set search_path=''
as $$
declare actor uuid:=private.require_member(); result uuid; photo jsonb; counter integer:=0; previous_date date; photo_date date;
begin
  if jsonb_typeof(media) is distinct from 'array' or jsonb_array_length(media) not between 1 and 4
    or (kind_name='progress' and jsonb_array_length(media)<>2)
    or (visibility_name='public' and consent is distinct from true) then raise invalid_parameter_value; end if;
  if not private.consume_rate_limit('post',actor::text,10,interval '1 day') then
    raise exception using errcode='P0429',message='You can share ten posts per day. Try again tomorrow.';
  end if;
  insert into public.posts(user_id,kind,caption,visibility) values(actor,kind_name,caption_text,visibility_name) returning id into result;
  for photo in select value from jsonb_array_elements(media) loop
    photo_date := (photo->>'date')::date;
    if kind_name='progress' and (photo_date is null or (previous_date is not null and photo_date<previous_date)
      or photo_date>(now() at time zone 'Asia/Kolkata')::date) then raise invalid_parameter_value; end if;
    insert into public.post_media(post_id,key,width,height,position,role,taken_on,alt)
    values(result,private.attach_upload(actor,(photo->>'id')::uuid,'post_photo'),(photo->>'width')::int,(photo->>'height')::int,
      counter,case when kind_name<>'progress' then 'normal' when counter=0 then 'before' else 'after' end,photo_date,photo->>'alt');
    previous_date := photo_date;
    counter := counter+1;
  end loop;
  return result;
end $$;

create function public.manage_post(item uuid, verb text) returns void language plpgsql security definer set search_path=''
as $$
declare actor uuid:=private.require_member(); object record;
begin
  perform 1 from public.posts where id=item and user_id=actor and status in('active','hidden') for update;
  if not found then raise no_data_found; end if;
  case verb
    when 'hide' then update public.posts set status='hidden',featured=false where id=item;
    when 'unhide' then update public.posts set status='active' where id=item;
    when 'reactions-off' then update public.posts set reactions_enabled=false where id=item;
    when 'reactions-on' then update public.posts set reactions_enabled=true where id=item;
    when 'delete' then
      for object in select key from public.post_media where post_id=item loop perform private.queue_media(object.key); end loop;
      delete from public.posts where id=item;
    else raise invalid_parameter_value;
  end case;
end $$;

create function public.studio_post(verb text,item uuid,explanation text) returns void language plpgsql security definer set search_path=''
as $$
declare actor uuid:=private.require_owner(); author uuid;
begin
  case verb
    when 'post-feature' then update public.posts set featured=true where id=item and kind='progress' and visibility='public' and status='active' returning user_id into author;
    when 'post-unfeature' then update public.posts set featured=false where id=item and featured returning user_id into author;
    when 'post-remove' then
      if explanation is null or char_length(explanation) not between 2 and 400 then raise invalid_parameter_value; end if;
      update public.posts set status='removed',removed_at=now(),featured=false where id=item and status<>'removed' returning user_id into author;
    else raise invalid_parameter_value;
  end case;
  if author is null then raise no_data_found; end if;
  if verb='post-remove' then perform private.notify(author,'post_removed',jsonb_build_object('reason',explanation)); end if;
  perform private.audit(actor,verb,'post',item,explanation);
end $$;

create function public.react_to(kind_name text,item uuid,reaction text) returns boolean language plpgsql security definer set search_path=''
as $$
declare actor uuid:=private.require_member(); author uuid;
begin
  if reaction not in ('🔥','💪','👏') then raise invalid_parameter_value; end if;
  if kind_name='post' then
    select user_id into author from public.posts where id=item and status='active' and reactions_enabled and private.post_access(id);
  elsif kind_name='lift' then
    select l.user_id into author from public.lifts l join public.profiles p on p.id=l.user_id
      where l.id=item and l.status in('unverified','verified') and p.status='active';
  else raise invalid_parameter_value; end if;
  if author is null then raise no_data_found; end if;
  perform pg_advisory_xact_lock(hashtextextended(actor::text||item::text||reaction,0));
  delete from public.reactions where user_id=actor and emoji=reaction and (post_id=item or lift_id=item);
  if found then return false; end if;
  if not private.consume_rate_limit('reaction',actor::text,120,interval '1 day') then
    raise exception using errcode='P0429',message='You have reached the daily reaction limit.';
  end if;
  insert into public.reactions(post_id,lift_id,user_id,emoji)
  values(case when kind_name='post' then item end,case when kind_name='lift' then item end,actor,reaction);
  if actor<>author and exists(select 1 from public.profiles where id=author and notifications_enabled) then
    perform private.notify(author,'reaction',jsonb_build_object('kind',kind_name,'id',item,'emoji',reaction));
  end if;
  return true;
end $$;

create function private.reaction_summary(kind_name text,item uuid) returns jsonb language sql stable security definer set search_path=''
as $$
select coalesce(jsonb_agg(jsonb_build_object('emoji',emoji,'count',total,'mine',mine) order by emoji),'[]')
from (select emoji,count(*) as total,bool_or(user_id=auth.uid()) as mine from public.reactions
 where (kind_name='post' and post_id=item) or (kind_name='lift' and lift_id=item) group by emoji) r
$$;

create function public.comments_allowed() returns boolean language sql stable security definer set search_path=''
as $$ select private.is_member() and private.comments_enabled() $$;
create function public.add_comment(item uuid, message text) returns void language plpgsql security definer set search_path=''
as $$
declare actor uuid:=private.require_member();
begin
  if not private.comments_enabled() or not exists(select 1 from public.posts where id=item and status='active' and private.post_access(id))
    then raise insufficient_privilege; end if;
  if not private.consume_rate_limit('comment',actor::text,30,interval '1 day') then
    raise exception using errcode='P0429',message='You have reached the daily comment limit.';
  end if;
  insert into public.comments(post_id,user_id,body) values(item,actor,btrim(message));
end $$;

create function private.post_payload(p public.posts) returns jsonb language sql stable security definer set search_path=''
as $$
select jsonb_build_object(
  'id',p.id,'kind',p.kind,'caption',p.caption,'created_at',p.created_at,'visibility',p.visibility,'status',p.status,
  'mine',p.user_id=auth.uid(),'reactions_enabled',p.reactions_enabled,'reactions',private.reaction_summary('post',p.id),
  'author',(select jsonb_build_object('handle',handle,'name',display_name,'avatar',avatar_key) from public.profiles where id=p.user_id),
  'photos',(select coalesce(jsonb_agg(jsonb_build_object('key',key,'width',width,'height',height,'alt',alt,'date',taken_on,'role',role) order by position),'[]') from public.post_media where post_id=p.id)
)
$$;
create function private.lift_payload(l public.lifts) returns jsonb language sql stable security definer set search_path=''
as $$
select jsonb_build_object('id',l.id,'kind','lift','created_at',l.created_at,'weight',l.weight_kg,'reps',l.reps,'note',l.note,
  'is_pr',l.is_pr,'status',l.status,'poster',l.poster_key,'video',l.video_key,'alt',l.alt,'reactions_enabled',true,
  'reactions',private.reaction_summary('lift',l.id),
  'lift_name',(select name from public.lift_types where id=l.lift_type_id),
  'author',(select jsonb_build_object('handle',handle,'name',display_name,'avatar',avatar_key) from public.profiles where id=l.user_id))
$$;
revoke all on function private.post_payload(public.posts),private.lift_payload(public.lifts),private.reaction_summary(text,uuid) from public;

create function public.feed_page(cursor_time timestamptz default null,cursor_id uuid default null)
returns setof jsonb language plpgsql stable security definer set search_path=''
as $$
begin
  perform private.require_member();
  return query
  with recent as (
    (select s.id,s.created_at,'post' as kind from public.posts s join public.profiles p on p.id=s.user_id
      where s.status='active' and p.status='active' and (cursor_time is null or (s.created_at,s.id)<(cursor_time,cursor_id))
      order by s.created_at desc,s.id desc limit 10)
    union all
    (select l.id,l.created_at,'lift' from public.lifts l join public.profiles p on p.id=l.user_id
      join public.lift_types t on t.id=l.lift_type_id where l.status='verified' and p.status='active' and t.is_active
      and (cursor_time is null or (l.created_at,l.id)<(cursor_time,cursor_id)) order by l.created_at desc,l.id desc limit 10)
  )
  select case when r.kind='post' then private.post_payload(s) else private.lift_payload(l) end
  from recent r left join public.posts s on r.kind='post' and r.id=s.id left join public.lifts l on r.kind='lift' and r.id=l.id
  order by r.created_at desc,r.id desc limit 10;
end $$;

create function public.member_profile(candidate text) returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare actor uuid:=private.require_member(); profile public.profiles;
begin
  select * into profile from public.profiles p where p.handle::text=candidate and p.status='active' and p.role in('member','owner');
  if not found then return null; end if;
  return jsonb_build_object('id',profile.id,'handle',profile.handle,'name',profile.display_name,'avatar',profile.avatar_key,
    'bio',profile.bio,'goal',profile.training_goal,'since',profile.created_at,'role',profile.role,'mine',profile.id=actor,
    'bodyweight',case when profile.show_bodyweight or profile.id=actor then profile.bodyweight_kg end,
    'prs',(
      with best as (select distinct on(l.lift_type_id,l.user_id) l.user_id,l.lift_type_id,l.weight_kg,l.performed_on,l.created_at,l.id
        from public.lifts l join public.profiles p on p.id=l.user_id where l.division=profile.division and l.reps=1 and l.status='verified' and p.status='active'
        order by l.lift_type_id,l.user_id,l.weight_kg desc,l.performed_on,l.created_at,l.id),
      ranked as (select *,row_number() over(partition by lift_type_id order by weight_kg desc,performed_on,created_at,id) as rank from best)
      select coalesce(jsonb_agg(jsonb_build_object('name',t.name,'weight',b.weight_kg,'rank',b.rank) order by t.sort),'[]')
      from ranked b join public.lift_types t on t.id=b.lift_type_id where b.user_id=profile.id and t.is_active
    ),
    'posts', (select coalesce(jsonb_agg(private.post_payload(q) order by q.created_at desc),'[]')
      from (select s.* from public.posts s where s.user_id=profile.id and (s.status='active' or (s.status='hidden' and profile.id=actor)) order by s.created_at desc limit 40) q),
    'sets',(select coalesce(jsonb_agg(jsonb_build_object('id',l.id,'name',t.name,'weight',l.weight_kg,'reps',l.reps,
       'status',l.status,'reason',case when profile.id=actor then l.removed_reason end) order by l.created_at desc),'[]')
       from (select * from public.lifts where user_id=profile.id and (reps>1 and status in('verified','unverified') or profile.id=actor)
         order by created_at desc limit 25) l join public.lift_types t on t.id=l.lift_type_id));
end $$;

create function public.edit_profile(name text,description text,goal text,mass numeric,show_mass boolean,alerts boolean)
returns void language plpgsql security definer set search_path=''
as $$
declare actor uuid:=private.require_member();
begin
  update public.profiles set display_name=btrim(name),bio=btrim(description),training_goal=btrim(goal),
    bodyweight_kg=mass,show_bodyweight=show_mass,notifications_enabled=alerts where id=actor;
end $$;

create function public.prepare_account_deletion(actor uuid) returns void language plpgsql security definer set search_path=''
as $$
declare object record;
begin
  if actor is null or exists(select 1 from public.profiles where id=actor and role='owner') then raise insufficient_privilege; end if;
  update public.profiles set status='banned' where id=actor;
  for object in select key from private.media_uploads where user_id=actor loop perform private.queue_media(object.key); end loop;
  update public.leaderboard_revision set changed_at=clock_timestamp() where id;
end $$;

revoke all on function public.create_post(text,text,text,jsonb,boolean),public.manage_post(uuid,text),public.studio_post(text,uuid,text),
  public.react_to(text,uuid,text),public.comments_allowed(),public.add_comment(uuid,text),public.feed_page(timestamptz,uuid),
  public.member_profile(text),public.edit_profile(text,text,text,numeric,boolean,boolean),public.prepare_account_deletion(uuid) from public,anon,authenticated;
grant execute on function public.create_post(text,text,text,jsonb,boolean),public.manage_post(uuid,text),public.studio_post(text,uuid,text),
  public.react_to(text,uuid,text),public.comments_allowed(),public.add_comment(uuid,text),public.feed_page(timestamptz,uuid),
  public.member_profile(text),public.edit_profile(text,text,text,numeric,boolean,boolean) to authenticated;
grant execute on function public.prepare_account_deletion(uuid) to service_role;
