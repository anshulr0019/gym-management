create function public.storefront_metrics()
returns table(members bigint,kilos numeric) language sql stable security definer set search_path=''
as $$
select (select count(*) from public.profiles where role in('member','owner') and status='active'),
 coalesce((select sum(l.weight_kg) from public.lifts l join public.profiles p on p.id=l.user_id
 where p.status='active' and l.status='verified' and l.reps=1
   and l.performed_on>=date_trunc('month',now() at time zone 'Asia/Kolkata')::date),0)
$$;

create function public.recent_verified_lifts() returns table(handle text,lift_name text,weight_kg numeric)
language sql stable security definer set search_path=''
as $$
select p.handle::text,t.name,l.weight_kg from public.lifts l join public.profiles p on p.id=l.user_id
join public.lift_types t on t.id=l.lift_type_id where l.status='verified' and l.reps=1 and l.is_pr and p.status='active' and t.is_active
order by l.verified_at desc nulls last limit 12
$$;

create function public.submit_trial(visitor_name text,visitor_phone text,visitor_slot text,visitor_goal text,visitor_source text,traffic_key text)
returns uuid language plpgsql security definer set search_path=''
as $$
declare result uuid;
begin
  if traffic_key !~ '^[a-f0-9]{64}$' then raise invalid_parameter_value; end if;
  if not private.consume_rate_limit('lead-address',traffic_key,12,interval '1 day')
    or not private.consume_rate_limit('lead-phone',visitor_phone,3,interval '1 day') then
    raise exception using errcode='P0429',message='You already requested a few trials today. Please contact reception.';
  end if;
  insert into public.leads(name,phone,slot,goal,source)
    values(visitor_name,visitor_phone,visitor_slot,visitor_goal,visitor_source) returning id into result;
  return result;
end $$;

revoke all on function public.storefront_metrics(),public.recent_verified_lifts(),
  public.submit_trial(text,text,text,text,text,text) from public,anon,authenticated;
grant execute on function public.storefront_metrics(),public.recent_verified_lifts() to anon,authenticated;
grant execute on function public.submit_trial(text,text,text,text,text,text) to service_role;
