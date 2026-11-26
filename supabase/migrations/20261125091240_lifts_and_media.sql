create type public.lift_status as enum ('unverified','verified','needs_proof','removed');
create table public.lift_types (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9-]{2,40}$'),
  name text not null check (char_length(name) between 2 and 48),
  sort int not null default 0,
  is_active boolean not null default true,
  frozen boolean not null default false,
  month_reset_on date
);
insert into public.lift_types(slug,name,sort) values
  ('back-squat','Back Squat',1),('bench-press','Bench Press',2),('deadlift','Deadlift',3),
  ('overhead-press','Overhead Press',4),('weighted-pull-up','Weighted Pull-up',5);
create table public.weight_classes (
  id uuid primary key default gen_random_uuid(),
  label text not null unique check (char_length(label) between 1 and 30),
  minimum numeric not null,
  maximum numeric not null,
  check (minimum >= 0 and minimum < maximum and maximum <= 1000),
  exclude using gist (numrange(minimum,maximum,'[)') with &&)
);
insert into public.weight_classes(label,minimum,maximum) values
  ('Under 60 kg',0,60),('60–69.9 kg',60,70),('70–79.9 kg',70,80),('80–89.9 kg',80,90),
  ('90–99.9 kg',90,100),('100+ kg',100,1000);

create table private.media_uploads (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  key text not null unique,
  purpose text not null check (purpose in ('avatar','lift_video','lift_poster','post_photo','story_photo','story_video','story_poster')),
  mime text not null,
  bytes integer not null check (bytes > 0 and bytes <= 25000000),
  state text not null default 'pending' check (state in ('pending','ready','attached','deleting')),
  created_at timestamptz not null default now()
);
create index upload_state_age on private.media_uploads(state,created_at);
create index upload_owner on private.media_uploads(user_id);
create table private.media_deletions (
  key text primary key, attempts integer not null default 0, created_at timestamptz not null default now(),
  next_attempt_at timestamptz not null default now()
);

create function private.queue_media(object_key text) returns void language plpgsql security definer set search_path = ''
as $$
begin
  if object_key is null then return; end if;
  update private.media_uploads set state='deleting' where key=object_key;
  insert into private.media_deletions(key) values(object_key) on conflict do nothing;
end $$;
revoke all on function private.queue_media(text) from public;

create function public.reserve_upload(actor uuid, purpose_name text, mime_type text, byte_count integer, budget bigint)
returns table(id uuid,key text) language plpgsql security definer set search_path = ''
as $$
declare object_id uuid := gen_random_uuid(); object_key text; max_bytes integer;
begin
  if not exists(select 1 from public.profiles where profiles.id=actor and status='active' and role in ('member','owner'))
    and (purpose_name <> 'avatar' or actor is null or not exists(select 1 from auth.users where auth.users.id=actor)
      or exists(select 1 from public.profiles where profiles.id=actor and status='banned')) then raise insufficient_privilege; end if;
  max_bytes := case purpose_name when 'lift_video' then 25000000 when 'story_video' then 15000000 else 2000000 end;
  if byte_count not between 1 and max_bytes or budget not between 1 and 9500000000 or (
    case when purpose_name in ('lift_video','story_video') then mime_type not in ('video/mp4','video/quicktime','video/webm') else mime_type <> 'image/webp' end
  ) then raise invalid_parameter_value; end if;
  if not private.consume_rate_limit('media-reserve',actor::text,100,interval '1 day') then
    raise exception using errcode='P0429',message='Upload limit reached. Try again tomorrow.';
  end if;
  perform pg_advisory_xact_lock(438116);
  if (select coalesce(sum(bytes),0) from private.media_uploads) + byte_count > budget then
    raise exception using errcode='P0429',message='The gym’s media space is full. Try again later or ask reception.';
  end if;
  object_key := case when purpose_name like 'story_%' then 'stories/' else 'media/' end || object_id;
  insert into private.media_uploads(id,user_id,key,purpose,mime,bytes) values(object_id,actor,object_key,purpose_name,mime_type,byte_count);
  return query select object_id,object_key;
end $$;

create function public.inspect_upload(actor uuid, upload_id uuid)
returns table(id uuid,key text,purpose text,mime text,bytes integer,state text) language sql security definer set search_path = ''
as $$ select id,key,purpose,mime,bytes,state from private.media_uploads where id=upload_id and user_id=actor and state in ('pending','ready') and created_at > now()-interval '10 minutes' $$;

create function public.finish_upload(actor uuid, upload_id uuid) returns boolean language plpgsql security definer set search_path = ''
as $$
begin
  update private.media_uploads set state='ready' where id=upload_id and user_id=actor and state in ('pending','ready') and created_at > now()-interval '10 minutes';
  return found;
end $$;

create function private.attach_upload(actor uuid, upload_id uuid, expected_purpose text) returns text
language plpgsql security definer set search_path = ''
as $$
declare object_key text;
begin
  update private.media_uploads set state='attached'
  where id=upload_id and user_id=actor and purpose=expected_purpose and state='ready' and created_at > now()-interval '10 minutes'
  returning key into object_key;
  if object_key is null then raise invalid_parameter_value; end if;
  return object_key;
end $$;
revoke all on function private.attach_upload(uuid,uuid,text) from public;

create function public.set_avatar(upload_id uuid) returns void language plpgsql security definer set search_path = ''
as $$
declare actor uuid := auth.uid(); previous text;
begin
  select avatar_key into previous from public.profiles where id=actor and status='active' for update;
  if not found then raise insufficient_privilege; end if;
  update public.profiles set avatar_key=private.attach_upload(actor,upload_id,'avatar') where id=actor;
  perform private.queue_media(previous);
end $$;

create table public.lifts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles on delete cascade,
  lift_type_id uuid not null references public.lift_types,
  weight_kg numeric(5,1) not null check (weight_kg between .5 and 999 and mod(weight_kg,.5)=0),
  reps int not null check (reps between 1 and 30),
  bodyweight_kg numeric(5,1) not null check (bodyweight_kg between 30 and 350),
  division public.lift_division not null,
  performed_on date not null,
  video_key text not null,
  poster_key text not null,
  alt text not null check (char_length(alt) between 1 and 140),
  note text not null default '' check (char_length(note)<=300),
  status public.lift_status not null default 'unverified',
  removed_reason text,
  removed_at timestamptz,
  fake_struck boolean not null default false,
  verified_by uuid references public.profiles on delete set null,
  verified_at timestamptz,
  dots numeric,
  is_pr boolean not null default false,
  created_at timestamptz not null default now()
);
create index lifts_rank on public.lifts(lift_type_id,division,status,weight_kg desc,performed_on,created_at) where reps=1;
create index lifts_by_athlete on public.lifts(user_id,created_at desc);
create index lifts_video_lookup on public.lifts(video_key);
create index lifts_poster_lookup on public.lifts(poster_key);
create index profiles_avatar_lookup on public.profiles(avatar_key) where avatar_key is not null;

create function public.dots_points(weight numeric, mass numeric, group_name public.lift_division)
returns numeric language sql immutable strict set search_path = ''
as $$
select case group_name
 when 'men' then 500*weight / (-307.75076 + 24.0900756*m - 0.1918759221*m^2 + 0.0007391293*m^3 - 0.0000010930*m^4)
 when 'women' then 500*weight / (-57.96288 + 13.6175032*w - 0.1126655495*w^2 + 0.0005158568*w^3 - 0.0000010706*w^4)
 end
from (select least(210,greatest(40,mass)) as m, least(150,greatest(40,mass)) as w) limits
$$;

create function public.submit_lift(type_id uuid, weight numeric, repetitions int, mass numeric, performed date, video uuid, poster uuid, description text, remarks text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare actor uuid := private.require_member(); today date := (now() at time zone 'Asia/Kolkata')::date;
  group_name public.lift_division; result uuid; best numeric; new_pr boolean;
begin
  if weight is null or mod(weight,.5)<>0 or performed is null or performed not between today-30 and today
    or not exists(select 1 from public.lift_types where id=type_id and is_active and not frozen) then raise invalid_parameter_value; end if;
  if not private.consume_rate_limit('lift',actor::text,5,interval '1 day') then
    raise exception using errcode='P0429',message='You can log five lifts per day. Try again tomorrow.';
  end if;
  select division into group_name from public.profiles where id=actor;
  select max(weight_kg) into best from public.lifts where user_id=actor and lift_type_id=type_id and reps=1 and status in ('unverified','verified');
  new_pr := repetitions=1 and (best is null or weight>best);
  insert into public.lifts(user_id,lift_type_id,weight_kg,reps,bodyweight_kg,division,performed_on,video_key,poster_key,alt,note,dots,is_pr)
  values(actor,type_id,weight,repetitions,mass,group_name,performed,
    private.attach_upload(actor,video,'lift_video'),private.attach_upload(actor,poster,'lift_poster'),
    description,remarks,case when repetitions=1 then public.dots_points(weight,mass,group_name) end,new_pr)
  returning id into result;
  return jsonb_build_object('id', result, 'pr', new_pr);
end $$;

create function public.replace_lift_proof(lift uuid, video uuid, poster uuid, description text)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare actor uuid := private.require_member(); previous public.lifts;
begin
  select * into previous from public.lifts where id=lift and user_id=actor and status='needs_proof' for update;
  if not found then raise no_data_found; end if;
  update public.lifts set video_key=private.attach_upload(actor,video,'lift_video'),poster_key=private.attach_upload(actor,poster,'lift_poster'),
    alt=description,status='unverified',removed_reason=null where id=lift;
  perform private.queue_media(previous.video_key);
  perform private.queue_media(previous.poster_key);
  return lift;
end $$;

create function public.leaderboard(lift_slug text default 'deadlift', group_name public.lift_division default 'men',
  period text default 'all', ranking text default 'absolute', class_id uuid default null, verified_only boolean default true)
returns table(rank bigint,handle text,display_name text,weight_kg numeric,points numeric,verified boolean,awaiting boolean,lift_id uuid,poster_key text,video_key text,bodyweight_kg numeric)
language sql stable security definer set search_path = ''
as $$
with options as (
  select private.is_member() as full_access,(now() at time zone 'Asia/Kolkata')::date as today
), filtered as (
  select l.*, t.slug, p.handle::text as athlete, p.display_name as athlete_name, p.show_bodyweight
  from public.lifts l join public.lift_types t on t.id=l.lift_type_id join public.profiles p on p.id=l.user_id cross join options o
  where l.division=group_name and l.reps=1 and l.status in ('verified','unverified')
    and (l.status='verified' or (o.full_access and not verified_only)) and t.is_active and p.status='active'
    and (t.slug=lift_slug or (lift_slug='big-3' and t.slug in ('back-squat','bench-press','deadlift')))
    and (period='all' or (period='month' and l.performed_on>=greatest(date_trunc('month',o.today)::date,t.month_reset_on))
      or (period='year' and l.performed_on>=date_trunc('year',o.today)::date))
    and (class_id is null or exists(select 1 from public.weight_classes w where w.id=class_id and l.bodyweight_kg>=w.minimum and l.bodyweight_kg<w.maximum))
), lift_best as (
  select distinct on (user_id,slug) * from filtered
  order by user_id,slug,case when ranking='relative' and lift_slug<>'big-3' then dots else weight_kg end desc nulls last,
    performed_on,created_at,id
), candidates as (
  select id,user_id,athlete,athlete_name,weight_kg,dots,performed_on,created_at,status='verified' as passed,
    lift_best.video_key,lift_best.poster_key,lift_best.bodyweight_kg,show_bodyweight from lift_best where lift_slug<>'big-3'
  union all
  select null,user_id,min(athlete),min(athlete_name),sum(weight_kg),
    public.dots_points(sum(weight_kg),(array_agg(lift_best.bodyweight_kg order by performed_on desc,created_at desc,id))[1],group_name),
    max(performed_on),max(created_at),bool_and(status='verified'),null,null,
    (array_agg(lift_best.bodyweight_kg order by performed_on desc,created_at desc,id))[1],bool_and(show_bodyweight)
  from lift_best where lift_slug='big-3' group by user_id having count(*)=3
), numbered as (
  select *, row_number() over(order by case when ranking='relative' then dots else weight_kg end desc nulls last,performed_on,created_at,user_id) as n
  from candidates where ranking='absolute' or (ranking='relative' and group_name<>'open' and (select full_access from options))
)
select n,case when n<=3 and not passed then null else athlete end,
  case when n<=3 and not passed then null else athlete_name end,
  case when n<=3 and not passed then null else numbered.weight_kg end,
  case when ranking='relative' and (n>3 or passed) then round(dots,2) end,
  passed,n<=3 and not passed,case when full_access and (n>3 or passed) then id end,
  case when full_access and (n>3 or passed) then numbered.poster_key end,
  case when full_access and (n>3 or passed) then numbered.video_key end,
  case when full_access and show_bodyweight and (n>3 or passed) then numbered.bodyweight_kg end
from numbered cross join options order by n limit (case when (select full_access from options) then 200 else 10 end)
$$;

create function public.lift_media_access(object_key text) returns boolean language sql stable security definer set search_path = ''
as $$
select private.is_member() and (
 exists(select 1 from public.lifts l join public.profiles p on p.id=l.user_id where object_key in(l.video_key,l.poster_key)
   and (private.is_owner() or l.user_id=auth.uid() or (l.status in ('verified','unverified') and p.status='active')))
 or exists(select 1 from public.profiles p where p.avatar_key=object_key and p.status='active'))
 or exists(select 1 from public.profiles p where p.id=auth.uid() and p.avatar_key=object_key and p.status='active')
$$;

alter table private.media_uploads enable row level security;
alter table private.media_deletions enable row level security;
alter table public.lift_types enable row level security;
alter table public.weight_classes enable row level security;
alter table public.lifts enable row level security;
create policy lift_type_read on public.lift_types for select using (is_active or (select private.is_owner()));
create policy weight_class_read on public.weight_classes for select using (true);
create policy lift_read on public.lifts for select to authenticated using ((select private.is_owner()) or (select auth.uid())=user_id);
revoke all on public.lift_types,public.weight_classes,public.lifts from anon,authenticated;
grant select on public.lift_types,public.weight_classes to anon,authenticated;
grant select(id,user_id,lift_type_id,weight_kg,reps,division,performed_on,video_key,poster_key,alt,note,status,removed_reason,verified_at,dots,is_pr,created_at) on public.lifts to authenticated;
revoke all on function public.set_avatar(uuid),public.reserve_upload(uuid,text,text,integer,bigint),public.inspect_upload(uuid,uuid),public.finish_upload(uuid,uuid),
  public.submit_lift(uuid,numeric,int,numeric,date,uuid,uuid,text,text),public.replace_lift_proof(uuid,uuid,uuid,text),
  public.leaderboard(text,public.lift_division,text,text,uuid,boolean),public.lift_media_access(text),public.dots_points(numeric,numeric,public.lift_division) from public,anon,authenticated;
grant execute on function public.reserve_upload(uuid,text,text,integer,bigint),public.inspect_upload(uuid,uuid),public.finish_upload(uuid,uuid) to service_role;
grant execute on function public.set_avatar(uuid),public.submit_lift(uuid,numeric,int,numeric,date,uuid,uuid,text,text),
  public.replace_lift_proof(uuid,uuid,uuid,text),public.lift_media_access(text) to authenticated;
grant execute on function public.leaderboard(text,public.lift_division,text,text,uuid,boolean) to anon,authenticated;
