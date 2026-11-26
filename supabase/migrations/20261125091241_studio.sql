create table public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid references public.profiles on delete set null,
  target_type text not null check(target_type in('lift','post','story','profile')),
  target_id uuid not null,
  reason text not null check(char_length(reason) between 1 and 90),
  details text not null default '' check(char_length(details)<=400),
  status text not null default 'open' check(status in('open','resolved','dismissed')),
  handled_by uuid references public.profiles on delete set null,
  handled_at timestamptz,
  created_at timestamptz not null default now(),
  unique(reporter_id,target_type,target_id)
);
create index reports_queue on public.reports(status,created_at desc);
create table public.leads (
  id uuid primary key default gen_random_uuid(),
  name text not null check(char_length(name) between 2 and 80),
  phone text not null check(phone ~ '^[0-9]{10,15}$'),
  slot text not null check(char_length(slot) between 1 and 64),
  goal text not null check(char_length(goal) between 1 and 160),
  source text not null check(char_length(source) between 1 and 48),
  status text not null default 'new' check(status in('new','contacted','joined','not_interested')),
  notes text not null default '' check(char_length(notes)<=400),
  created_at timestamptz not null default now()
);
create index leads_recent on public.leads(created_at desc);
create table public.site_settings (
  key text primary key check(key in('site')),
  value jsonb not null check(jsonb_typeof(value)='object' and length(value::text)<=16000),
  updated_by uuid references public.profiles on delete set null,
  updated_at timestamptz not null default now()
);
create table public.leaderboard_revision (
  id boolean primary key default true check(id),
  changed_at timestamptz not null default now()
);
insert into public.leaderboard_revision default values;

alter table public.reports enable row level security;
alter table public.leads enable row level security;
alter table public.site_settings enable row level security;
alter table public.leaderboard_revision enable row level security;
create policy reports_read on public.reports for select to authenticated using ((select private.is_owner()) or (select auth.uid())=reporter_id);
create policy leads_owner on public.leads for select to authenticated using ((select private.is_owner()));
create policy site_settings_read on public.site_settings for select using (true);
create policy leaderboard_revision_read on public.leaderboard_revision for select using (true);
revoke all on public.reports,public.leads,public.site_settings,public.leaderboard_revision from anon,authenticated;
grant select on public.reports,public.leads to authenticated;
grant select(key,value,updated_at) on public.site_settings to anon,authenticated;
grant select on public.leaderboard_revision to anon,authenticated;

do $$ begin
  if exists(select 1 from pg_publication where pubname='supabase_realtime') then
    alter publication supabase_realtime add table public.leaderboard_revision;
  end if;
end $$;
create function private.bump_board() returns trigger language plpgsql security definer set search_path=''
as $$ begin update public.leaderboard_revision set changed_at=clock_timestamp() where id; return null; end $$;
revoke all on function private.bump_board() from public;
create trigger board_lifts_changed after insert or update or delete on public.lifts for each statement execute function private.bump_board();
create trigger board_types_changed after insert or update or delete on public.lift_types for each statement execute function private.bump_board();
create trigger board_weights_changed after insert or update or delete on public.weight_classes for each statement execute function private.bump_board();

create function private.reportable(kind text, item uuid) returns boolean
language sql stable security definer set search_path=''
as $$
 select case kind
  when 'lift' then exists(select 1 from public.lifts l join public.profiles p on p.id=l.user_id where l.id=item and l.status in('unverified','verified') and p.status='active')
  when 'profile' then exists(select 1 from public.profiles where id=item and role in('member','owner') and status='active')
  else false end
$$;
revoke all on function private.reportable(text,uuid) from public;

create function public.report_content(kind text, item uuid, why text, note text) returns uuid
language plpgsql security definer set search_path=''
as $$
declare actor uuid:=private.require_member(); result uuid;
begin
  if not private.reportable(kind,item) then raise no_data_found; end if;
  if not private.consume_rate_limit('report',actor::text,12,interval '1 day') then
    raise exception using errcode='P0429',message='You have reached the daily report limit.';
  end if;
  insert into public.reports(reporter_id,target_type,target_id,reason,details)
    values(actor,kind,item,why,note) returning id into result;
  return result;
end $$;

create function public.studio_members(search text default '', max_rows int default 100)
returns table(id uuid,handle text,display_name text,role public.member_role,status public.member_status,fake_strikes int,
  request_status text,created_at timestamptz) language plpgsql stable security definer set search_path=''
as $$
begin
  perform private.require_owner();
  return query select p.id,p.handle::text,p.display_name,p.role,p.status,p.fake_strikes,m.status,p.created_at
  from public.profiles p left join public.membership_requests m on m.user_id=p.id
  where p.display_name ilike '%'||left(search,50)||'%' or p.handle::text ilike '%'||left(search,50)||'%'
  order by (m.status='pending') desc nulls last,p.created_at desc limit least(greatest(max_rows,1),200);
end $$;

create function public.studio_command(verb text, args jsonb) returns uuid
language plpgsql security definer set search_path=''
as $$
declare actor uuid:=private.require_owner(); item uuid; target text; previous public.lifts; member public.profiles; explanation text; updated public.lift_status;
  lower_rank uuid; removed_at_value timestamptz;
begin
  if jsonb_typeof(args) is distinct from 'object' or length(args::text)>16000 then raise invalid_parameter_value; end if;
  item := nullif(args->>'id','')::uuid;
  explanation := nullif(btrim(args->>'reason'),'');
  if char_length(explanation)>400 then raise invalid_parameter_value; end if;
  case verb
    when 'lift-verify','lift-remove','lift-proof','lift-restore' then
      target := 'lift';
      select * into previous from public.lifts where id=item for update;
      if not found then raise no_data_found; end if;
      if (verb='lift-restore' and previous.status<>'removed') or (verb<>'lift-restore' and previous.status='removed')
        or (verb='lift-verify' and previous.status='verified')
        or (verb='lift-proof' and previous.status='needs_proof') then
        raise exception using errcode='P0409',message='That lift already changed. Refresh the queue.';
      end if;
      if verb in('lift-remove','lift-proof') and explanation is null then raise invalid_parameter_value; end if;
      updated := case verb when 'lift-verify' then 'verified' when 'lift-remove' then 'removed' when 'lift-proof' then 'needs_proof' else 'unverified' end::public.lift_status;
      removed_at_value := case when updated='removed' then now() end;
      update public.lifts set status=updated,removed_reason=case when updated in('needs_proof','removed') then explanation end,
        removed_at=removed_at_value,
        verified_by=case when updated='verified' then actor end,verified_at=case when updated='verified' then now() end,
        fake_struck=fake_struck or (updated='removed' and coalesce(args->>'category','')='fake')
        where id=item;
      if updated='removed' and coalesce(args->>'category','')='fake' and not previous.fake_struck then
        update public.profiles set fake_strikes=fake_strikes+1 where id=previous.user_id;
      end if;
      perform private.notify(previous.user_id,'lift_'||updated::text,jsonb_build_object('id',item,'reason',explanation,'weight',previous.weight_kg));
      if updated='verified' and previous.reps=1 then
        for lower_rank in select distinct l.user_id from public.lifts l join public.profiles p on p.id=l.user_id
          where l.lift_type_id=previous.lift_type_id and l.division=previous.division and l.reps=1 and l.status='verified'
          and l.user_id<>previous.user_id and l.weight_kg<previous.weight_kg
          and p.status='active' and p.notifications_enabled and not exists(
            select 1 from public.lifts b where b.user_id=l.user_id and b.lift_type_id=l.lift_type_id and b.division=l.division and b.status='verified' and b.reps=1 and b.weight_kg>=previous.weight_kg)
          and not exists(select 1 from public.lifts b where b.user_id=previous.user_id and b.lift_type_id=l.lift_type_id and b.division=l.division
            and b.status='verified' and b.reps=1 and b.id<>item and b.weight_kg>l.weight_kg)
          limit 200
        loop perform private.notify(lower_rank,'rank_beaten',jsonb_build_object('id',item,'weight',previous.weight_kg)); end loop;
      end if;
    when 'approve','deny','ban','unban' then
      target := 'profile';
      select * into member from public.profiles where id=item for update;
      if not found then raise no_data_found; end if;
      if member.role='owner' or item=actor then raise insufficient_privilege; end if;
      if verb in('approve','deny') then
        if member.status<>'active' or member.role<>'user' then raise invalid_parameter_value; end if;
        update public.membership_requests set status=case when verb='approve' then 'approved' else 'denied' end,
          decided_by=actor,decided_at=now() where user_id=item and status='pending';
        if not found then raise no_data_found; end if;
        if verb='approve' then
          update public.profiles set role='member' where id=item;
          perform private.notify(item,'membership_approved','{}');
        end if;
      else
        if explanation is null then raise invalid_parameter_value; end if;
        update public.profiles set status=case when verb='ban' then 'banned' else 'active' end::public.member_status where id=item;
        update public.leaderboard_revision set changed_at=clock_timestamp() where id;
      end if;
    when 'report-dismiss','report-resolve' then
      target := 'report';
      update public.reports set status=case when verb='report-dismiss' then 'dismissed' else 'resolved' end,handled_by=actor,handled_at=now()
        where id=item and status='open';
      if not found then raise no_data_found; end if;
    when 'lift-type-save' then
      target := 'lift_type';
      if item is null then
        insert into public.lift_types(slug,name,sort,is_active,frozen) values(args->>'slug',args->>'name',
          coalesce((select max(sort)+1 from public.lift_types),1),coalesce((args->>'active')::boolean,true),coalesce((args->>'frozen')::boolean,false))
          returning id into item;
      else
        update public.lift_types set name=args->>'name',is_active=(args->>'active')::boolean,
          frozen=(args->>'frozen')::boolean where id=item;
        if not found then raise no_data_found; end if;
      end if;
    when 'weight-save' then
      target := 'weight_class';
      if item is null then
        insert into public.weight_classes(label,minimum,maximum) values(args->>'name',(args->>'min')::numeric,(args->>'max')::numeric) returning id into item;
      else
        update public.weight_classes set label=args->>'name',minimum=(args->>'min')::numeric,maximum=(args->>'max')::numeric where id=item;
        if not found then raise no_data_found; end if;
      end if;
    when 'month-reset' then
      target := 'lift_type';
      update public.lift_types set month_reset_on=(now() at time zone 'Asia/Kolkata')::date+1 where id=item;
      if not found then raise no_data_found; end if;
    when 'join-regenerate' then
      target := 'join_code';
      if (args->>'expires')::timestamptz not between now() and now()+interval '90 days' then raise invalid_parameter_value; end if;
      perform pg_advisory_xact_lock(438117);
      update public.join_codes set active=false where active;
      insert into public.join_codes(code_hash,encrypted_code,expires_at,created_by)
        values(args->>'digest',args->>'encrypted',(args->>'expires')::timestamptz,actor) returning id into item;
    when 'lead-status' then
      target := 'lead';
      update public.leads set status=args->>'status',notes=coalesce(args->>'notes',notes) where id=item;
      if not found then raise no_data_found; end if;
    when 'site-save' then
      target := 'site_settings';
      insert into public.site_settings(key,value,updated_by) values('site',args->'settings',actor)
      on conflict(key) do update set value=excluded.value,updated_by=excluded.updated_by,updated_at=now();
    when 'announce' then
      target := 'announcement';
      if explanation is null or length(explanation)>160 then raise invalid_parameter_value; end if;
      insert into public.notifications(user_id,type,payload)
        select id,'announcement',jsonb_build_object('message',explanation) from public.profiles
        where role in('member','owner') and status='active' and notifications_enabled;
    when 'lead-export' then
      target := 'lead';
    else raise invalid_parameter_value;
  end case;
  perform private.audit(actor,verb,target,item,explanation);
  return item;
end $$;

revoke all on function public.report_content(text,uuid,text,text),public.studio_members(text,int),public.studio_command(text,jsonb) from public,anon,authenticated;
grant execute on function public.report_content(text,uuid,text,text),public.studio_members(text,int),public.studio_command(text,jsonb) to authenticated;
