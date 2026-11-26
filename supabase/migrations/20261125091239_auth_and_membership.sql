create schema if not exists private;
create schema if not exists extensions;
create extension if not exists citext with schema extensions;
revoke all on schema private from public;
create type public.member_role as enum ('user', 'member', 'owner');
create type public.member_status as enum ('active', 'banned');
create type public.lift_division as enum ('men', 'women', 'open');

create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  handle extensions.citext not null unique check (handle::text ~ '^[a-z0-9_]{3,24}$'),
  display_name text not null check (char_length(display_name) between 2 and 48),
  avatar_key text,
  bio text not null default '' check (char_length(bio) <= 150),
  division public.lift_division not null,
  bodyweight_kg numeric(5,1) not null check (bodyweight_kg between 30 and 350),
  show_bodyweight boolean not null default false,
  notifications_enabled boolean not null default true,
  training_goal text not null default '' check (char_length(training_goal) <= 120),
  adult_confirmed_at timestamptz not null default now(),
  role public.member_role not null default 'user',
  status public.member_status not null default 'active',
  fake_strikes integer not null default 0 check (fake_strikes >= 0),
  created_at timestamptz not null default now()
);
create table public.membership_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.profiles on delete cascade,
  status text not null default 'pending' check (status in ('pending','approved','denied')),
  decided_by uuid references public.profiles on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
create table public.join_codes (
  id uuid primary key default gen_random_uuid(),
  code_hash text not null check (code_hash ~ '^[0-9a-f]{64}$'),
  encrypted_code text not null check (char_length(encrypted_code) between 20 and 150),
  expires_at timestamptz not null,
  created_by uuid references public.profiles on delete set null,
  created_at timestamptz not null default now(),
  active boolean not null default true
);
create unique index one_active_join_code on public.join_codes(active) where active;
create table public.audit_log (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles on delete set null,
  action text not null,
  target_type text not null,
  target_id uuid,
  reason text,
  meta jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index audit_log_recent on public.audit_log(created_at desc);
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles on delete cascade,
  type text not null,
  payload jsonb not null default '{}',
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_user_recent on public.notifications(user_id, created_at desc);
create table private.rate_events (
  bucket text not null,
  subject text not null,
  requested_at timestamptz not null default clock_timestamp()
);
create index rate_events_window on private.rate_events(bucket, subject, requested_at);
alter table private.rate_events enable row level security;
alter table public.profiles enable row level security;
alter table public.membership_requests enable row level security;
alter table public.join_codes enable row level security;
alter table public.audit_log enable row level security;
alter table public.notifications enable row level security;

create function private.is_member() returns boolean language sql stable security definer set search_path = ''
as $$ select exists(select 1 from public.profiles where id = auth.uid() and status = 'active' and role in ('member','owner')) $$;
create function private.is_owner() returns boolean language sql stable security definer set search_path = ''
as $$ select exists(select 1 from public.profiles where id = auth.uid() and status = 'active' and role = 'owner') $$;
create function private.require_member() returns uuid language plpgsql stable security definer set search_path = ''
as $$ begin if not private.is_member() then raise insufficient_privilege; end if; return auth.uid(); end $$;
create function private.require_owner() returns uuid language plpgsql stable security definer set search_path = ''
as $$ begin if not private.is_owner() then raise insufficient_privilege; end if; return auth.uid(); end $$;
create function private.audit(actor uuid, verb text, target text, item uuid, explanation text default null, payload jsonb default '{}')
returns void language sql security definer set search_path = ''
as $$ insert into public.audit_log(actor_id, action, target_type, target_id, reason, meta) values (actor, verb, target, item, explanation, payload) $$;
create function private.notify(recipient uuid, event text, details jsonb)
returns void language sql security definer set search_path = ''
as $$ insert into public.notifications(user_id,type,payload) select id,event,details from public.profiles where id=recipient $$;
create function private.consume_rate_limit(name text, identity text, maximum int, duration interval)
returns boolean language plpgsql security definer set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(name || ':' || identity, 0));
  if (select count(*) from private.rate_events where bucket=name and subject=identity and requested_at > now()-duration) >= maximum then
    return false;
  end if;
  insert into private.rate_events(bucket,subject) values(name,identity);
  return true;
end $$;
revoke all on all functions in schema private from public;

create policy own_profile on public.profiles for select to authenticated using ((select auth.uid()) = id);
create policy request_read on public.membership_requests for select to authenticated using ((select auth.uid()) = user_id or (select private.is_owner()));
create policy code_read on public.join_codes for select to authenticated using ((select private.is_owner()));
create policy audit_read on public.audit_log for select to authenticated using ((select private.is_owner()));
create policy notification_read on public.notifications for select to authenticated using ((select auth.uid()) = user_id and (select private.is_member()));

revoke all on public.profiles,public.membership_requests,public.join_codes,public.audit_log,public.notifications from anon,authenticated;
grant select on public.profiles,public.membership_requests,public.join_codes,public.audit_log,public.notifications to authenticated;

create function public.handle_available(candidate text) returns boolean language sql stable security definer set search_path = ''
as $$
  select auth.uid() is not null and candidate ~ '^[a-z0-9_]{3,24}$'
    and not exists(select 1 from public.profiles where handle = candidate::extensions.citext and id <> auth.uid())
$$;

create function public.complete_profile(candidate text, name text, division_name public.lift_division, weight numeric, confirmed_adult boolean)
returns void language plpgsql security definer set search_path = ''
as $$
declare actor uuid := auth.uid();
begin
  if actor is null or confirmed_adult is distinct from true
    or exists(select 1 from public.profiles where id=actor and status='banned') then raise insufficient_privilege; end if;
  insert into public.profiles(id,handle,display_name,division,bodyweight_kg)
  values(actor,lower(btrim(candidate)),btrim(name),division_name,weight)
  on conflict(id) do update set handle=excluded.handle, display_name=excluded.display_name,
    division=case when profiles.role='user' then excluded.division else profiles.division end,
    bodyweight_kg=excluded.bodyweight_kg where profiles.status='active';
end $$;

create function public.request_membership() returns void language plpgsql security definer set search_path = ''
as $$
declare actor uuid := auth.uid();
begin
  if not exists(select 1 from public.profiles where id=actor and status='active' and role='user') then raise insufficient_privilege; end if;
  insert into public.membership_requests(user_id) values(actor)
  on conflict(user_id) do update set status='pending', decided_at=null, decided_by=null where membership_requests.status='denied';
end $$;

create function public.join_gym(candidate_digest text) returns text language plpgsql security definer set search_path = ''
as $$
declare actor uuid := auth.uid(); current_role public.member_role;
begin
  select role into current_role from public.profiles where id=actor and status='active' for update;
  if not found then raise insufficient_privilege; end if;
  if current_role in ('member','owner') then return 'joined'; end if;
  if not private.consume_rate_limit('join', actor::text, 8, interval '1 hour') then return 'limited'; end if;
  if not exists(select 1 from public.join_codes where active and expires_at > now() and code_hash=candidate_digest) then return 'invalid'; end if;
  update public.profiles set role='member' where id=actor;
  update public.membership_requests set status='approved',decided_at=now() where user_id=actor and status='pending';
  perform private.notify(actor,'membership_approved','{}');
  return 'joined';
end $$;

create function public.take_otp_slot(email_digest text) returns boolean language plpgsql security definer set search_path = ''
as $$
begin
  if email_digest !~ '^[0-9a-f]{64}$' then raise invalid_parameter_value; end if;
  return private.consume_rate_limit('otp',email_digest,5,interval '1 hour');
end $$;

create function public.mark_notifications_read() returns void language sql security definer set search_path = ''
as $$ update public.notifications set read_at=now() where user_id=private.require_member() and read_at is null $$;

revoke all on function public.handle_available(text),public.complete_profile(text,text,public.lift_division,numeric,boolean),
  public.request_membership(),public.join_gym(text),public.take_otp_slot(text),public.mark_notifications_read() from public,anon,authenticated;
grant execute on function public.handle_available(text),public.complete_profile(text,text,public.lift_division,numeric,boolean),
  public.request_membership(),public.join_gym(text),public.mark_notifications_read() to authenticated;
grant execute on function public.take_otp_slot(text) to service_role;
grant execute on function private.is_member(),private.is_owner() to anon,authenticated;
