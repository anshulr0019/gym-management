create table ops.pt_packs (
  id uuid primary key default gen_random_uuid(), member_id uuid not null references ops.members,
  trainer_id uuid not null references ops.staff(profile_id), sessions_total integer not null check(sessions_total between 1 and 365),
  valid_until date not null, price_paise bigint not null check(price_paise>=0), invoice_id uuid references ops.invoices,
  commission_kind text not null check(commission_kind in ('fixed','percent')), commission_value int not null,
  created_at timestamptz not null default now()
);
create index packs_member_trainer on ops.pt_packs(member_id,trainer_id,valid_until);
create table ops.pt_sessions (
  id uuid primary key default gen_random_uuid(), pack_id uuid not null references ops.pt_packs,
  starts_at timestamptz not null, ends_at timestamptz not null, trainer_id uuid not null references ops.staff(profile_id),
  actor uuid not null, status text not null check(status in ('requested','booked','done','cancelled')),
  confirmed_at timestamptz, commission_paise bigint not null default 0 check(commission_paise>=0),
  check(ends_at>starts_at and ends_at<=starts_at+interval '2 hours')
);
set search_path=public,extensions;
alter table ops.pt_sessions add constraint coach_no_overlap
  exclude using gist(trainer_id with =, tstzrange(starts_at,ends_at,'[)') with &&) where (status in ('booked','done'));
reset search_path;
create index pt_sessions_pack on ops.pt_sessions(pack_id,status);
create index pt_sessions_trainer on ops.pt_sessions(trainer_id,starts_at);
create table ops.member_requests (
  id uuid primary key default gen_random_uuid(), member_id uuid not null references ops.members,
  kind text not null check(kind in ('freeze','phone','renew')), details jsonb not null,
  state text not null default 'open' check(state in ('open','approved','declined')), created_at timestamptz not null default now(),
  decided_by uuid, decided_at timestamptz
);
create unique index one_open_request on ops.member_requests(member_id,kind) where state='open';
create table ops.account_links (
  member_id uuid primary key references ops.members, code_hash bytea not null unique, expires_at timestamptz not null
);
create table ops.staff_attendance (
  id uuid primary key default gen_random_uuid(), profile_id uuid not null references ops.staff(profile_id),
  started_at timestamptz not null default now(), ended_at timestamptz
);
create unique index one_open_shift on ops.staff_attendance(profile_id) where ended_at is null;

create or replace function ops.member_visible(member uuid) returns boolean language sql stable set search_path=''
as $$
select exists(select from ops.members m where m.id=member and
 (ops.role() in ('owner','manager','front_desk') or
  (ops.role()='trainer' and (m.trainer_id=auth.uid() or exists(select from ops.pt_packs p where p.member_id=m.id and p.trainer_id=auth.uid() and p.valid_until>=ops.today()))) or
  (m.profile_id=auth.uid() and m.archived_at is null and exists(select from public.profiles p where p.id=auth.uid() and p.status='active'))))
$$;

create or replace function ops.after_membership_sale(sub_id uuid, invoice_id uuid) returns void
language plpgsql set search_path=''
as $$
declare n int; member uuid; trainer ops.staff; expiry date; pack ops.pt_packs;
begin
  select p.pt_sessions,m.member_id,m.end_on into n,member,expiry from ops.memberships m join ops.plans p on p.id=m.plan_id where m.id=sub_id;
  if n=0 then return; end if;
  select s.* into trainer from ops.members m join ops.staff s on s.profile_id=m.trainer_id where m.id=member and s.active and s.role='trainer';
  if not found then raise exception using errcode='P0409',message='Assign a trainer before selling this plan with PT sessions.'; end if;
  insert into ops.pt_packs(member_id,trainer_id,sessions_total,valid_until,price_paise,commission_kind,commission_value)
    values(member,trainer.profile_id,n,expiry-1,0,trainer.commission_kind,trainer.commission_value) returning * into pack;
  perform ops.audit('pt.pack_included','pt_pack',pack.id,null,to_jsonb(pack)||jsonb_build_object('source_invoice',invoice_id));
end$$;

create function ops.own_member() returns uuid language sql stable set search_path=''
as $$select m.id from ops.members m join public.profiles p on p.id=m.profile_id
  where m.profile_id=auth.uid() and m.archived_at is null and p.status='active'$$;

create function ops.qr_token(member uuid) returns jsonb language plpgsql set search_path=''
as $$
declare w bigint:=floor(extract(epoch from clock_timestamp())/30); key_bytes bytea; part text:=member::text||'.'||w::text;
begin
  insert into ops.qr(member_id) values(member) on conflict(member_id) do nothing;
  select secret into strict key_bytes from ops.qr where member_id=member;
  return jsonb_build_object('token','kd1.'||part||'.'||encode(extensions.hmac(convert_to(part,'UTF8'),key_bytes,'sha256'),'hex'),'rotates_at',(w+1)*30);
end$$;

create function public.operations_member_qr() returns jsonb language plpgsql security definer set search_path=''
as $$declare member uuid:=ops.own_member(); begin if member is null then raise insufficient_privilege; end if; return ops.qr_token(member); end$$;
revoke all on function public.operations_member_qr() from public,anon,authenticated,service_role;
grant execute on function public.operations_member_qr() to authenticated;

create function ops.pt_remaining(pack uuid) returns integer language sql stable set search_path=''
as $$select p.sessions_total-(select count(*) from ops.pt_sessions where pack_id=p.id and status in ('booked','done'))::int
  from ops.pt_packs p where p.id=pack$$;

create or replace function ops.more_tasks(day date) returns void language sql set search_path=''
as $$
insert into ops.tasks(rule,member_id,due_on,available_on)
select 'pt_low',p.member_id,day,day from ops.pt_packs p
where p.valid_until>=day and p.sessions_total-(select count(*) from ops.pt_sessions s where s.pack_id=p.id and s.status='done')=2
and not exists(select from ops.tasks t where t.rule='pt_low' and t.member_id=p.member_id and t.due_on>=day-7 and t.due_on<day)
on conflict do nothing
$$;

create function ops.gate_community() returns trigger language plpgsql security definer set search_path=''
as $$
begin
  if auth.uid() is not null and not private.is_owner() and (select gate_community from ops.settings)
    and not exists(select from ops.member_summary where id=ops.own_member() and status in ('active','expiring')) then
    raise exception using errcode='P0409',message='Renew your gym membership to publish new community posts.';
  end if;
  return new;
end$$;
create trigger lifts_membership_gate before insert on public.lifts for each row execute function ops.gate_community();
create trigger posts_membership_gate before insert on public.posts for each row execute function ops.gate_community();
create trigger stories_membership_gate before insert on public.stories for each row execute function ops.gate_community();

create function ops.read_self(section text, filters jsonb) returns jsonb language plpgsql stable set search_path=''
as $$
declare member uuid:=ops.own_member(); picked uuid:=nullif(filters->>'id','')::uuid; staff_role text:=ops.role();
  first_day date:=coalesce(nullif(filters->>'from','')::date,ops.today()-30); last_day date:=coalesce(nullif(filters->>'to','')::date,ops.today()+30);
begin
  case section
  when 'self' then
    if member is null then return '{"linked":false}'; end if;
    return (select to_jsonb(s)||jsonb_build_object('linked',true,'email',m.email,'address',m.address,'emergency_name',m.emergency_name,
      'emergency_phone',m.emergency_phone,'upi',cfg.upi,'gym',cfg.gym,
      'invoices',coalesce((select jsonb_agg(to_jsonb(i)||jsonb_build_object('due_paise',ops.balance(i.id))) from
        (select id,number,item,total_paise,issued_on,voided_at from ops.invoices where member_id=member order by issued_at desc limit 30)i),'[]'),
      'attendance',coalesce((select jsonb_agg((a.arrived_at at time zone 'Asia/Kolkata')::date order by a.arrived_at desc)
        from ops.attendance a where a.member_id=member and a.arrived_at>now()-interval '90 days'),'[]'),
      'packs',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'valid_until',p.valid_until,'remaining',ops.pt_remaining(p.id),'trainer',s.display_name))
        from ops.pt_packs p join public.profiles s on s.id=p.trainer_id where p.member_id=member and p.valid_until>=ops.today()),'[]'),
      'requests',coalesce((select jsonb_agg(to_jsonb(x)) from (select * from ops.member_requests where member_id=member order by created_at desc limit 15)x),'[]'),
      'sessions',coalesce((select jsonb_agg(to_jsonb(x)-'commission_paise') from (select t.* from ops.pt_sessions t join ops.pt_packs p on p.id=t.pack_id
        where p.member_id=member order by t.starts_at desc limit 30)x),'[]'))
      from ops.members m join ops.member_summary s on s.id=m.id cross join ops.settings cfg where m.id=member);
  when 'staff' then
    perform ops.require(array['owner']);
    return coalesce((select jsonb_agg(to_jsonb(s)||jsonb_build_object('name',p.display_name,'handle',p.handle)) from ops.staff s join public.profiles p on p.id=s.profile_id),'[]');
  when 'coaches' then
    perform ops.require(array['owner','manager','front_desk','trainer']);
    return coalesce((select jsonb_agg(jsonb_build_object('id',s.profile_id,'name',p.display_name) order by p.display_name) from ops.staff s join public.profiles p on p.id=s.profile_id
      where s.active and s.role='trainer' and (staff_role<>'trainer' or s.profile_id=auth.uid())),'[]');
  when 'pt' then
    perform ops.require(array['owner','manager','trainer','front_desk']);
    return jsonb_build_object('packs',coalesce((select jsonb_agg(to_jsonb(x)-'commission_value'-'commission_kind'-case when staff_role='trainer' then 'price_paise' else '__' end
      -case when staff_role='trainer' then 'invoice_id' else '__' end) from
      (select p.*,m.full_name,ops.pt_remaining(p.id) remaining from ops.pt_packs p join ops.members m on m.id=p.member_id
        where (staff_role<>'trainer' or p.trainer_id=auth.uid()) and (picked is null or p.member_id=picked)
        order by p.created_at desc limit 60)x),'[]'),
      'sessions',coalesce((select jsonb_agg(to_jsonb(x)-case when staff_role='front_desk' then 'commission_paise' else '__' end) from
        (select t.*,m.full_name from ops.pt_sessions t join ops.pt_packs p on p.id=t.pack_id join ops.members m on m.id=p.member_id
          where (staff_role<>'trainer' or p.trainer_id=auth.uid()) and (picked is null or p.member_id=picked)
            and t.starts_at>=first_day::timestamp at time zone 'Asia/Kolkata' and t.starts_at<(last_day+1)::timestamp at time zone 'Asia/Kolkata'
          order by t.starts_at desc limit 120)x),'[]'));
  when 'member_requests' then
    perform ops.require(array['owner','manager','front_desk']);
    return coalesce((select jsonb_agg(to_jsonb(x)) from (select r.*,m.full_name from ops.member_requests r join ops.members m on m.id=r.member_id
      where r.state=coalesce(filters->>'status','open') order by r.created_at desc limit 80)x),'[]');
  when 'pending' then
    perform ops.require(array['owner','manager','front_desk']);
    return coalesce((select jsonb_agg(to_jsonb(x)) from (select p.id,p.invoice_id,p.amount_paise,p.received_at,i.number,i.who
      from ops.payments p join ops.invoices i on i.id=p.invoice_id where p.status='pending' order by p.received_at desc limit 80)x),'[]');
  else return null;
  end case;
end$$;

create function ops.write_self(action text, p jsonb) returns jsonb language plpgsql set search_path=''
as $$
declare uid uuid:=auth.uid(); member uuid:=nullif(p->>'member_id','')::uuid; row_id uuid:=nullif(p->>'id','')::uuid;
  old jsonb; updated jsonb; note text:=nullif(trim(p->>'reason'),''); code text;
  who ops.members; staff_row ops.staff; pack ops.pt_packs; slot ops.pt_sessions; req ops.member_requests;
  inv ops.invoices; pay ops.payments; amount bigint; commission bigint; starts timestamptz; ends timestamptz; next_state text;
  seen text[]:='{}'; normalized text; rows jsonb; row_value jsonb; imported integer:=0; line integer:=0; problems jsonb:='[]'; plan_row ops.plans; membership_row ops.memberships; day date;
begin
  if action in ('self.link','self.link_email') then
    perform pg_advisory_xact_lock(hashtextextended('kd-link:'||uid,0));
    if exists(select from ops.members where profile_id=uid) then raise exception using errcode='P0409',message='Your account already has a member link.'; end if;
    if not private.consume_rate_limit('ops-link',uid::text,8,interval '1 hour') then raise exception using errcode='P0429',message='Too many attempts. Try later.'; end if;
    if action='self.link' then
      if p->>'code' !~ '^[0-9A-Fa-f]{16}$' then return '{"linked":false}'; end if;
      select m.* into who from ops.account_links l join ops.members m on m.id=l.member_id where l.code_hash=extensions.digest(lower(p->>'code'),'sha256')
        and l.expires_at>now() and m.profile_id is null and m.archived_at is null for update of m;
    else
      select m.* into who from ops.members m join auth.users u on u.id=uid and lower(u.email)=m.email
        where m.profile_id is null and m.archived_at is null
        and (to_jsonb(u)->>'email_confirmed_at' is not null or to_jsonb(u)->>'confirmed_at' is not null)
        and (select count(*) from ops.members x where x.email=m.email and x.archived_at is null)=1 for update of m;
    end if;
    if not found then return '{"linked":false}'; end if;
    update ops.members set profile_id=uid where id=who.id;
    update public.profiles set role='member' where id=uid and role='user';
    delete from ops.account_links where member_id=who.id;
    perform ops.audit(action,'member',who.id,null,jsonb_build_object('profile_id',uid));
    return '{"linked":true}';
  end if;
  if action like 'self.%' then
    member:=ops.own_member();
    if member is null then raise insufficient_privilege; end if;
  end if;
  case action
  when 'staff.save' then
    perform ops.require(array['owner']);
    if row_id is null then select id into strict row_id from public.profiles where lower(handle::text)=lower(trim(p->>'handle')); end if;
    select to_jsonb(x) into old from ops.staff x where profile_id=row_id for update;
    if row_id=uid or p->>'role' not in ('manager','front_desk','trainer') or
      not exists(select from public.profiles where id=row_id and status='active' and role<>'owner') then raise insufficient_privilege; end if;
    insert into ops.staff as s2(profile_id,role,active,salary_paise,commission_kind,commission_value)
      values(row_id,p->>'role',coalesce((p->>'active')::boolean,true),coalesce((p->>'salary_paise')::bigint,0),
        coalesce(p->>'commission_kind','fixed'),coalesce((p->>'commission_value')::int,0))
      on conflict(profile_id) do update set role=excluded.role,active=excluded.active,salary_paise=excluded.salary_paise,
        commission_kind=excluded.commission_kind,commission_value=excluded.commission_value returning * into staff_row;
    if staff_row.commission_kind='percent' and staff_row.commission_value>10000 then raise invalid_parameter_value; end if;
    updated:=to_jsonb(staff_row); perform ops.audit(action,'staff',row_id,old,updated,note);
  when 'staff.shift' then
    perform ops.require(array['owner','manager','front_desk','trainer']);
    if coalesce((p->>'end')::boolean,false) then
      update ops.staff_attendance x set ended_at=now() where profile_id=uid and ended_at is null returning to_jsonb(x) into strict updated;
    else insert into ops.staff_attendance as x(profile_id) values(uid) returning to_jsonb(x) into updated; end if;
  when 'member.link_code' then
    perform ops.require(array['owner','manager','front_desk']);
    perform 1 from ops.members where id=row_id and profile_id is null and archived_at is null for update;
    if not found then raise no_data_found; end if;
    code:=encode(extensions.gen_random_bytes(8),'hex');
    insert into ops.account_links(member_id,code_hash,expires_at) values(row_id,extensions.digest(code,'sha256'),now()+interval '30 minutes')
      on conflict(member_id) do update set code_hash=excluded.code_hash,expires_at=excluded.expires_at;
    perform ops.audit(action,'member',row_id,null,jsonb_build_object('valid_for_minutes',30));
    updated:=jsonb_build_object('code',code);
  when 'self.profile' then
    select * into strict who from ops.members where id=member for update;
    update ops.members x set address=coalesce(p->>'address',x.address),emergency_name=coalesce(p->>'emergency_name',x.emergency_name),
      emergency_phone=coalesce(p->>'emergency_phone',x.emergency_phone),email=coalesce(nullif(lower(trim(p->>'email')),''),x.email)
      where id=member returning to_jsonb(x) into updated;
    perform ops.audit(action,'member',member,to_jsonb(who),updated);
    updated:=jsonb_build_object('id',member);
  when 'self.request' then
    next_state:=p->>'kind';
    if next_state='phone' then rows:=jsonb_build_object('phone',ops.phone(p->>'phone'));
    elsif next_state='freeze' then
      if (p->>'start_on')::date<ops.today() or (p->>'end_on')::date-(p->>'start_on')::date<7 or note is null then raise invalid_parameter_value; end if;
      select jsonb_build_object('id',s.membership_id,'start_on',p->>'start_on','end_on',p->>'end_on','reason',note)
        into strict rows from ops.member_summary s join ops.memberships x on x.id=s.membership_id where s.id=member and x.member_id=member and s.status in ('active','expiring');
    elsif next_state='renew' then
      select jsonb_build_object('note',note,'plan_id',s.plan_id,'membership_id',s.membership_id) into rows from ops.member_summary s join ops.plans b on b.id=s.plan_id
        where s.id=member and b.active and b.kind='base' and exists(select from ops.memberships m where m.id=s.membership_id and m.member_id=member);
      if rows is null then raise exception using errcode='P0409',message='Ask reception to quote a new plan.'; end if;
    else raise invalid_parameter_value; end if;
    insert into ops.member_requests as r(member_id,kind,details) values(member,next_state,rows) returning to_jsonb(r) into updated;
    perform ops.audit(action,'member_request',(updated->>'id')::uuid,null,updated);
  when 'member_request.decide' then
    perform ops.require(array['owner','manager','front_desk']);
    select * into strict req from ops.member_requests where id=row_id and state='open' for update;
    if (p->>'approve')::boolean then
      if req.kind='phone' then perform ops.write_billing('member.save',jsonb_build_object('id',req.member_id,'phone',req.details->>'phone'));
      elsif req.kind='freeze' then perform ops.write_billing('membership.freeze',req.details);
      elsif req.kind='renew' then
        select s.membership_id into row_id from ops.member_summary s where s.id=req.member_id;
        if row_id is distinct from (req.details->>'membership_id')::uuid and req.details ? 'membership_id' then
          raise exception using errcode='P0409',message='This member’s plan has changed. Check before issuing a second renewal.'; end if;
        updated:=ops.write_billing('membership.renew',jsonb_build_object('member_id',req.member_id,'plan_id',req.details->>'plan_id',
          'promised_by',ops.today()+3,'family',coalesce((select jsonb_agg(a.member_id) from ops.access a where a.membership_id=row_id
            and a.member_id<>req.member_id and a.enabled),'[]')));
        row_id:=req.id;
        update ops.member_requests set details=details||jsonb_build_object('invoice_id',updated->>'id') where id=req.id;
      end if;
    end if;
    update ops.member_requests x set state=case when (p->>'approve')::boolean then 'approved' else 'declined' end,decided_by=uid,decided_at=now()
      where id=row_id returning to_jsonb(x) into updated;
    perform ops.audit(action,'member_request',row_id,to_jsonb(req),updated,note);
  when 'self.pay' then
    select * into strict inv from ops.invoices where id=row_id and member_id=member and voided_at is null for update;
    amount:=ops.balance(inv.id);
    if amount<=0 or (select upi='' from ops.settings) then raise exception using errcode='P0409',message='UPI payment is unavailable for this invoice.'; end if;
    select * into pay from ops.payments where invoice_id=inv.id and status='pending';
    if pay.id is null then
      insert into ops.payments(invoice_id,member_id,amount_paise,mode,actor,status) values(inv.id,member,amount,'upi',uid,'pending') returning * into pay;
      perform ops.audit(action,'payment',pay.id,null,to_jsonb(pay));
    end if;
    updated:=jsonb_build_object('id',pay.id,'amount_paise',amount,'number',inv.number);
  when 'pending.confirm' then
    perform ops.require(array['owner','manager','front_desk']);
    select * into strict pay from ops.payments where id=row_id and status='pending';
    perform 1 from ops.invoices where id=pay.invoice_id for update;
    select * into strict pay from ops.payments where id=row_id and status='pending' for update;
    amount:=coalesce((p->>'amount_paise')::bigint,pay.amount_paise);
    if amount<=0 or amount>ops.balance(pay.invoice_id) then raise exception using errcode='P0409',message='Enter the received amount within the outstanding balance.'; end if;
    if length(trim(coalesce(p->>'reference','')))=0 then raise exception using errcode='P0409',message='Enter the UPI reference.'; end if;
    update ops.payments x set status='confirmed',amount_paise=amount,reference=trim(p->>'reference'),actor=uid,received_at=now()
      where id=row_id returning to_jsonb(x) into updated;
    perform ops.audit(action,'payment',row_id,to_jsonb(pay),updated);
  when 'pt.pack' then
    perform ops.require(array['owner','manager','front_desk']);
    select * into strict staff_row from ops.staff where profile_id=(p->>'trainer_id')::uuid and active and role='trainer';
    perform 1 from ops.members where id=member and archived_at is null;
    if not found or (p->>'valid_until')::date<ops.today() then raise invalid_parameter_value; end if;
    amount:=(p->>'amount_paise')::bigint;
    if amount>0 then
      inv:=ops.store_invoice(member,null,'Personal training: '||(p->>'sessions'),amount,0,true,coalesce(nullif(p->>'promised_by','')::date,ops.today()));
      if coalesce((p->>'paid_paise')::bigint,0)>0 then pay:=ops.store_payment(inv.id,(p->>'paid_paise')::bigint,p->>'mode',p->>'reference'); end if;
    end if;
    insert into ops.pt_packs(member_id,trainer_id,sessions_total,valid_until,price_paise,invoice_id,commission_kind,commission_value)
      values(member,staff_row.profile_id,(p->>'sessions')::int,(p->>'valid_until')::date,amount,inv.id,staff_row.commission_kind,staff_row.commission_value) returning * into pack;
    updated:=to_jsonb(pack); perform ops.audit(action,'pt_pack',pack.id,null,updated);
  when 'pt.book','self.pt_book' then
    if action='pt.book' then perform ops.require(array['owner','manager','front_desk','trainer']); end if;
    select * into strict pack from ops.pt_packs where id=row_id for update;
    if (action='self.pt_book' and pack.member_id<>member) or (ops.role()='trainer' and pack.trainer_id<>uid) then raise insufficient_privilege; end if;
    starts:=(p->>'starts_at')::timestamptz;
    ends:=starts+make_interval(mins=>coalesce((p->>'minutes')::int,60));
    if starts<now()-interval '5 minutes' or (starts at time zone 'Asia/Kolkata')::date>pack.valid_until or ops.pt_remaining(pack.id)<1 then
      raise exception using errcode='P0409',message='Choose a valid slot while the pack has sessions left.'; end if;
    if action='self.pt_book' and (select count(*) from ops.pt_sessions where pack_id=pack.id and status='requested')>=5 then raise invalid_parameter_value; end if;
    insert into ops.pt_sessions as x(pack_id,starts_at,ends_at,trainer_id,actor,status)
      values(pack.id,starts,ends,pack.trainer_id,uid,case when action='self.pt_book' then 'requested' else 'booked' end)
      returning to_jsonb(x)-'commission_paise' into updated;
  when 'pt.session','self.pt_confirm' then
    if action='pt.session' then perform ops.require(array['owner','manager','trainer']); end if;
    select * into strict slot from ops.pt_sessions where id=row_id;
    select * into strict pack from ops.pt_packs where id=slot.pack_id for update;
    select * into strict slot from ops.pt_sessions where id=row_id for update;
    if (action='self.pt_confirm' and pack.member_id<>member) or (ops.role()='trainer' and slot.trainer_id<>uid) then raise insufficient_privilege; end if;
    next_state:=case when action='self.pt_confirm' then 'done' else p->>'status' end;
    if (next_state='booked' and (slot.status<>'requested' or ops.pt_remaining(pack.id)<1)) or
       (next_state='done' and (slot.status not in ('booked','done') or slot.starts_at>now())) or
       (next_state='cancelled' and slot.status not in ('booked','requested')) or next_state not in ('booked','done','cancelled') then raise invalid_parameter_value; end if;
    commission:=case when pack.commission_kind='fixed' then pack.commission_value else
      round(least(pack.price_paise,coalesce((select sum(amount_paise) from ops.payments where invoice_id=pack.invoice_id and status='confirmed'),0))::numeric*pack.commission_value/10000/pack.sessions_total) end;
    update ops.pt_sessions x set status=next_state,commission_paise=case when next_state='done' then
      case when slot.status='done' then slot.commission_paise else greatest(0,commission) end else 0 end,
      confirmed_at=case when action='self.pt_confirm' then now() else slot.confirmed_at end where id=row_id returning to_jsonb(x) into updated;
    perform ops.audit(action,'pt_session',row_id,to_jsonb(slot),updated);
    if action='self.pt_confirm' then updated:=updated-'commission_paise'; end if;
  when 'import.members' then
    perform ops.require(array['owner','manager']);
    if jsonb_typeof(p->'rows')<>'array' or jsonb_array_length(p->'rows') not between 1 and 75 then raise invalid_parameter_value; end if;
    for row_value in select value from jsonb_array_elements(p->'rows') loop
      line:=line+1;
      begin
        normalized:=ops.phone(row_value->>'phone');
        if normalized=any(seen) then raise unique_violation; end if;
        updated:=ops.write_billing('member.save',row_value-'id'-'plan'-'start_on'-'end_on');
        if nullif(row_value->>'plan','') is not null then
          select * into strict plan_row from ops.plans where lower(name)=lower(trim(row_value->>'plan')) and active and kind='base';
          day:=coalesce(nullif(row_value->>'start_on','')::date,ops.today());
          insert into ops.memberships(member_id,plan_id,plan_name,start_on,end_on,price_paise,actor,access_from,access_to,max_freezes,max_freeze_days,kind)
            values((updated->>'id')::uuid,plan_row.id,plan_row.name,day,coalesce(nullif(row_value->>'end_on','')::date+1,ops.expiry(day,plan_row.duration,plan_row.duration_unit)),
              plan_row.price_paise,uid,plan_row.access_from,plan_row.access_to,plan_row.max_freezes,plan_row.max_freeze_days,'base') returning * into membership_row;
          insert into ops.access(membership_id,member_id,period,kind) values(membership_row.id,membership_row.member_id,daterange(membership_row.start_on,membership_row.end_on,'[)'),'base');
          perform ops.audit('membership.import','membership',membership_row.id,null,to_jsonb(membership_row));
        end if;
        seen:=array_append(seen,normalized);
        imported:=imported+1;
        if coalesce((p->>'dry_run')::boolean,false) then raise exception using errcode='P0400',message='dry run'; end if;
      exception
        when sqlstate 'P0400' then null;
        when unique_violation then problems:=problems||jsonb_build_array(jsonb_build_object('row',line,'error','Duplicate mobile number.'));
        when no_data_found then problems:=problems||jsonb_build_array(jsonb_build_object('row',line,'error','Plan name was not found.'));
        when check_violation or data_exception or not_null_violation or sqlstate 'P0409' then
          problems:=problems||jsonb_build_array(jsonb_build_object('row',line,'error','Check full name, mobile number and dates.'));
      end;
    end loop;
    updated:=jsonb_build_object('accepted',imported,'errors',problems,'dry_run',coalesce((p->>'dry_run')::boolean,false));
  else return null;
  end case;
  return updated;
end$$;

create or replace function ops.read_extra(section text, filters jsonb) returns jsonb language sql stable set search_path='' as
$$select coalesce(ops.read_reception(section,filters),ops.read_self(section,filters))$$;
create or replace function ops.write_extra(action text, payload jsonb) returns jsonb language sql set search_path='' as
$$select coalesce(ops.write_reception(action,payload),ops.write_self(action,payload))$$;

do $$declare rel text; begin
  for rel in select tablename from pg_tables where schemaname='ops' loop execute format('alter table ops.%I enable row level security',rel); end loop;
end$$;
revoke all on all tables in schema ops from public,anon,authenticated,service_role;
revoke all on all functions in schema ops from public,anon,authenticated,service_role;
