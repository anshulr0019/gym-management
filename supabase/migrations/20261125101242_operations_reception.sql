create table ops.qr (
  member_id uuid primary key references ops.members, secret bytea not null default extensions.gen_random_bytes(32),
  static_hash bytea unique
);
create table ops.attendance (
  id uuid primary key default gen_random_uuid(), member_id uuid not null references ops.members,
  arrived_at timestamptz not null default now(), left_at timestamptz, checked_by uuid,
  source text not null check(source in ('manual','reception')),
  override_reason text, check(left_at is null or left_at>=arrived_at)
);
create index attendance_member_time on ops.attendance(member_id,arrived_at desc);
create index attendance_time on ops.attendance(arrived_at desc);
create table ops.cash_closings (
  day date primary key, id uuid not null default gen_random_uuid() unique, actor uuid not null,
  opening_paise bigint not null, expected_paise bigint not null, counted_paise bigint not null,
  denominations jsonb not null, note text, locked boolean not null default true, submitted_at timestamptz not null default now(),
  reopened_by uuid, check(expected_paise=counted_paise or length(trim(note))>0 and note is not null)
);
create table ops.expenses (
  id uuid primary key default gen_random_uuid(), category text not null check(category in ('rent','salaries','electricity','water','maintenance','equipment','marketing','stock','other')),
  mode text not null check(mode in ('cash','upi','card','bank','cheque')), amount_paise bigint not null check(amount_paise>0),
  day date not null, note text, receipt_key text, actor uuid not null, recurring boolean not null default false,
  state text not null default 'recorded' check(state in ('draft','recorded','void')),
  source_id uuid references ops.expenses, unique(source_id,day)
);
create index expenses_date on ops.expenses(day);
alter table public.leads
  add column stage text not null default 'new' check(stage in ('new','contacted','trial_booked','trial_done','joined','lost')),
  add column next_followup_on date, add column trial_on date,
  add column assigned_to uuid references ops.staff(profile_id) on delete set null,
  add column lost_reason text check(lost_reason in ('price','distance','timing','joined_elsewhere','other')),
  add column member_id uuid references ops.members;
update public.leads set stage=case status when 'not_interested' then 'lost' else status end,
  lost_reason=case when status='not_interested' then 'other' end;
create index leads_followup on public.leads(next_followup_on) where stage not in ('joined','lost');
create table ops.lead_events (
  id uuid primary key default gen_random_uuid(), lead_id uuid not null references public.leads on delete cascade,
  kind text not null, note text, actor uuid not null, created_at timestamptz not null default now()
);
create index lead_events_timeline on ops.lead_events(lead_id,created_at desc);
create table ops.tasks (
  id uuid primary key default gen_random_uuid(), rule text not null, member_id uuid references ops.members,
  lead_id uuid references public.leads on delete cascade, due_on date not null, available_on date not null,
  status text not null default 'open' check(status in ('open','done')), outcome text, actor uuid, done_at timestamptz,
  context jsonb not null default '{}', check(num_nonnulls(member_id,lead_id)=1 or (rule='equipment_service' and context ? 'equipment_id')),
  unique nulls not distinct (rule,member_id,lead_id,due_on)
);
create index tasks_queue on ops.tasks(available_on) where status='open';
create table ops.templates (
  rule text primary key, body text not null check(length(trim(body)) between 1 and 1000)
);
insert into ops.templates values
 ('expiry_7','Hi {name}, your {plan} at {gym} expires on {expiry}. Would you like to renew?'),
 ('expiry_3','Hi {name}, your {plan} at {gym} ends in {days} days. Want us to help with the renewal?'),
 ('expiry_1','Hi {name}, your {plan} ends tomorrow. Reply here to renew at {gym}.'),
 ('expired_0','Hi {name}, your membership at {gym} has ended. Let us know when you are ready to renew.'),
 ('expired_7','Hi {name}, we have missed you at {gym}. Would you like to get back to training this week?'),
 ('dues','Hi {name}, {amount} is outstanding on your account at {gym}. Let us know when you can clear it.'),
 ('birthday','Happy birthday, {name}! Have a great day, from the team at {gym}.'),
 ('absent','Hi {name}, it has been a while since we saw you at {gym}. See you back on the floor soon?'),
 ('pt_low','Hi {name}, you have two PT sessions left. Want to book your next one at {gym}?'),
 ('lead','Hi {name}, checking in from {gym}. Do you have any questions about joining?'),
 ('trial','Hi {name}, your trial at {gym} is tomorrow. Reply here if you need to move it.'),
 ('equipment_service','Schedule the equipment service at {gym}.');
create table ops.message_log (
  id uuid primary key default gen_random_uuid(), task_id uuid references ops.tasks on delete set null,
  channel text not null check(channel in ('whatsapp','email')), body text not null,
  status text not null check(status in ('opened','sent')), actor uuid not null, created_at timestamptz not null default now()
);

create function ops.cash_lock(day date) returns void language plpgsql set search_path=''
as $$begin
  perform pg_advisory_xact_lock(hashtext('kd-cash:'||day::text));
  if exists(select from ops.cash_closings c where c.day=cash_lock.day and c.locked) then
    raise exception using errcode='P0409',message='Cash for this date is closed. Ask the owner to reopen it.';
  end if;
end$$;
create function ops.guard_cash() returns trigger language plpgsql set search_path=''
as $$
begin
  if tg_table_name='payments' then
    if tg_op='UPDATE' and new.status is not distinct from old.status and new.amount_paise=old.amount_paise then return new; end if;
    if new.mode='cash' then perform ops.cash_lock((new.received_at at time zone 'Asia/Kolkata')::date); end if;
  else
    if tg_op='UPDATE' and old.mode='cash' and old.state='recorded' then perform ops.cash_lock(old.day); end if;
    if new.mode='cash' and new.state='recorded' then perform ops.cash_lock(new.day); end if;
  end if;
  return new;
end$$;
create trigger payments_cash_lock before insert or update on ops.payments for each row execute function ops.guard_cash();
create trigger expenses_cash_lock before insert or update on ops.expenses for each row execute function ops.guard_cash();
create trigger expenses_no_delete before delete or truncate on ops.expenses for each statement execute function ops.no_delete();
create function ops.cash_totals(day date) returns jsonb language sql stable set search_path=''
as $$
select jsonb_build_object('day',day,'opening_paise',c.opening_paise,
  'cash_paise',p.amount,'expenses_paise',e.amount,'expected_paise',c.opening_paise+p.amount-e.amount,
  'closing',(select to_jsonb(x) from ops.cash_closings x where x.day=cash_totals.day))
from ops.settings c cross join lateral(
  select coalesce(sum(amount_paise),0) amount from ops.payments where mode='cash' and status='confirmed'
  and received_at>=day::timestamp at time zone 'Asia/Kolkata' and received_at<(day+1)::timestamp at time zone 'Asia/Kolkata')p
cross join lateral(select coalesce(sum(amount_paise),0) amount from ops.expenses where mode='cash' and state='recorded' and ops.expenses.day=cash_totals.day)e
$$;

create function ops.scan(member uuid, source_name text, note text default null) returns jsonb
language plpgsql set search_path=''
as $$
declare m ops.member_summary; sub ops.memberships; att ops.attendance; now_local time:=(now() at time zone 'Asia/Kolkata')::time;
  block text; result jsonb; days_left integer; photo text;
begin
  select * into strict m from ops.member_summary where id=member;
  perform pg_advisory_xact_lock(hashtextextended('kd-check-in:'||member::text,0));
  select * into att from ops.attendance where member_id=member and arrived_at>now()-interval '2 hours' order by arrived_at desc limit 1;
  select * into sub from ops.memberships where id=m.membership_id;
  days_left:=greatest(0,sub.end_on-ops.today()-1);
  select photo_key into photo from ops.members where id=member and archived_at is null;
  result:=jsonb_build_object('name',m.full_name,'days_left',days_left,'photo',photo);
  if m.status in ('archived','lead','expired','upcoming') then block:='Membership expired or inactive.';
  elsif m.status='frozen' then block:='Membership is frozen.';
  elsif sub.access_from is not null and not (case when sub.access_from<sub.access_to then now_local>=sub.access_from and now_local<sub.access_to
     else now_local>=sub.access_from or now_local<sub.access_to end) then block:='Outside your plan hours.'; end if;
  if block is not null and note is null then return result||jsonb_build_object('state','blocked','message',block); end if;
  if att.id is not null then return result||jsonb_build_object('state','duplicate','message','Already checked in.','id',att.id); end if;
  insert into ops.attendance(member_id,checked_by,source,override_reason) values(member,auth.uid(),source_name,note) returning * into att;
  if note is not null then perform ops.audit('attendance.override','attendance',att.id,null,to_jsonb(att),note); end if;
  return result||jsonb_build_object('id',att.id,'state',case when block is not null or m.status='expiring' or m.due_paise>0 then 'warning' else 'ok' end,
    'due_paise',m.due_paise,'message',case when block is not null then 'Staff override recorded.' when m.status='expiring' then 'Membership expires soon.'
      when m.due_paise>0 then 'Balance due.' else 'Welcome to KD Fitness.' end);
end$$;

create function ops.qr_member(candidate text) returns uuid language plpgsql stable set search_path=''
as $$
declare parts text[]:=string_to_array(candidate,'.'); v uuid; secret_key bytea; window_id bigint; current_window bigint:=floor(extract(epoch from now())/30);
begin
  if candidate ~ '^kd1s\.[0-9a-f]{64}$' then
    select member_id into v from ops.qr where static_hash=extensions.digest(parts[2],'sha256'); return v;
  end if;
  if candidate !~ '^kd1\.[0-9a-f-]{36}\.[0-9]{1,12}\.[0-9a-f]{64}$' then return null; end if;
  window_id:=parts[3]::bigint;
  if window_id not in (current_window,current_window-1) then return null; end if;
  select secret into secret_key from ops.qr where member_id=parts[2]::uuid;
  if secret_key is not null and extensions.hmac(parts[4],'kd-fitness-token-compare','sha256')=
     extensions.hmac(encode(extensions.hmac(convert_to(parts[2]||'.'||parts[3],'UTF8'),secret_key,'sha256'),'hex'),'kd-fitness-token-compare','sha256') then
    return parts[2]::uuid; end if;
  return null;
exception when invalid_text_representation then return null;
end$$;

create function ops.more_tasks(day date) returns void language plpgsql set search_path=''
as $$begin return; end$$;

create function ops.generate_tasks(day date default ops.today()) returns integer language plpgsql set search_path=''
as $$
declare added integer;
begin
  insert into ops.tasks(rule,member_id,lead_id,due_on,available_on)
  select rule,member_id,lead_id,day,day from (
    select case s.end_on-day when 8 then 'expiry_7' when 4 then 'expiry_3' when 2 then 'expiry_1' when 0 then 'expired_0' when -7 then 'expired_7' end rule,
      s.id member_id,null::uuid lead_id from ops.member_summary s
      where s.status in ('expired','expiring') and s.end_on-day in (8,4,2,0,-7)
      and not exists(select from ops.access a where a.member_id=s.id and a.enabled and a.kind='base'
        and lower(a.period)>=s.end_on and lower(a.period)<=greatest(day+1,s.end_on))
    union all select 'dues',i.member_id,null from ops.invoices i join ops.members m on m.id=i.member_id
      where m.archived_at is null and i.promised_by<day and i.voided_at is null and ops.balance(i.id)>0
    union all select 'birthday',id,null from ops.members where archived_at is null and to_char(dob,'MM-DD')=to_char(day,'MM-DD')
    union all select 'absent',m.id,null from ops.members m join ops.member_summary s on s.id=m.id
      where s.status in ('active','expiring') and greatest(m.joined_on,coalesce((select (max(a.arrived_at) at time zone 'Asia/Kolkata')::date
        from ops.attendance a where a.member_id=m.id),m.joined_on))=day-10
    union all select 'lead',null,id from public.leads where stage not in ('joined','lost') and next_followup_on<=day
    union all select 'trial',null,id from public.leads where stage='trial_booked' and trial_on=day+1
  ) candidates
  on conflict do nothing;
  get diagnostics added=row_count;
  perform ops.more_tasks(day);
  return added;
end$$;

create view ops.task_queue as
select t.*,coalesce(m.full_name,l.name) name,coalesce(m.phone,l.phone) phone,s.plan_name,s.end_on,s.due_paise,
  replace(replace(replace(replace(replace(replace(tpl.body,
    '{name}',coalesce(m.full_name,l.name,'')),
    '{days}',coalesce(greatest(0,s.end_on-ops.today()-1)::text,'')),
    '{amount}',coalesce('₹'||to_char(s.due_paise::numeric/100,'FM9999999990.00'),'')),
    '{plan}',coalesce(s.plan_name,'')),'{expiry}',coalesce(to_char(s.end_on-1,'DD Mon YYYY'),'')),
    '{gym}',cfg.gym) message
from ops.tasks t left join ops.members m on m.id=t.member_id left join public.leads l on l.id=t.lead_id
left join ops.member_summary s on s.id=t.member_id join ops.templates tpl on tpl.rule=t.rule cross join ops.settings cfg;

create function ops.read_reception(section text, filters jsonb) returns jsonb language plpgsql stable set search_path=''
as $$
declare out jsonb; selected uuid:=nullif(filters->>'id','')::uuid;
  start_day date:=coalesce(nullif(filters->>'from','')::date,ops.today()); finish_day date:=coalesce(nullif(filters->>'to','')::date,ops.today());
  lim int:=least(100,greatest(1,coalesce((filters->>'limit')::int,40))); skip int:=greatest(0,coalesce((filters->>'offset')::int,0));
begin
  case section
  when 'today', 'attendance', 'cash', 'upi_reconcile', 'leads', 'followups', 'assignable_staff' then
    perform ops.require(array['owner','manager','front_desk']);
  when 'templates' then perform ops.require(array['owner']);
  else return null;
  end case;
  case section
  when 'today' then
    out:=jsonb_build_object('checkins',(select count(*) from ops.attendance where arrived_at>=ops.today()::timestamp at time zone 'Asia/Kolkata'),
      'followups',(select count(*) from ops.tasks where status='open' and available_on<=ops.today()),
      'closing',(select to_jsonb(x) from ops.cash_closings x where day=ops.today()),
      'recent',coalesce((select jsonb_agg(to_jsonb(x)) from (select a.id,m.full_name,a.arrived_at from ops.attendance a
        join ops.members m on m.id=a.member_id where arrived_at>now()-interval '2 hours' order by arrived_at desc limit 12)x),'[]'));
  when 'attendance' then
    select coalesce(jsonb_agg(to_jsonb(x)),'[]') into out from (select a.*,m.full_name,m.member_code from ops.attendance a join ops.members m on m.id=a.member_id
      where (selected is null or a.member_id=selected)
      and (selected is not null and filters->>'from' is null or a.arrived_at>=start_day::timestamp at time zone 'Asia/Kolkata')
      and a.arrived_at<(finish_day+1)::timestamp at time zone 'Asia/Kolkata' order by a.arrived_at desc limit lim offset skip)x;
  when 'cash' then out:=ops.cash_totals(start_day);
  when 'upi_reconcile' then
    select coalesce(jsonb_agg(to_jsonb(x)),'[]') into out from (select p.id,p.received_at,p.amount_paise,p.reference,p.reconciled_at,i.number,i.who
      from ops.payments p join ops.invoices i on i.id=p.invoice_id where p.mode='upi' and p.status='confirmed'
        and p.received_at>=start_day::timestamp at time zone 'Asia/Kolkata' and p.received_at<(finish_day+1)::timestamp at time zone 'Asia/Kolkata'
      order by p.received_at desc limit lim offset skip)x;
  when 'leads' then
    select coalesce(jsonb_agg(to_jsonb(x)||jsonb_build_object('events',case when selected is not null then
      coalesce((select jsonb_agg(to_jsonb(e) order by e.created_at desc) from ops.lead_events e where e.lead_id=x.id),'[]') else '[]'::jsonb end)),'[]')
      into out from (select * from public.leads where (selected is null or id=selected)
      and (filters->>'status' is null or stage=filters->>'status') order by created_at desc limit lim offset skip)x;
  when 'followups' then
    select coalesce(jsonb_agg(to_jsonb(x)),'[]') into out from (select * from ops.task_queue
      where status=coalesce(filters->>'status','open') and (selected is null or id=selected) and available_on<=finish_day
      order by case when rule in ('dues','expiry_1','trial') then 0 else 1 end,available_on,due_on,id limit lim offset skip)x;
  when 'assignable_staff' then select coalesce(jsonb_agg(jsonb_build_object('id',s.profile_id,'name',p.display_name) order by p.display_name),'[]') into out
    from ops.staff s join public.profiles p on p.id=s.profile_id where s.active and s.role in ('owner','manager','front_desk');
  when 'templates' then select coalesce(jsonb_agg(to_jsonb(x) order by rule),'[]') into out from ops.templates x;
  end case;
  return out;
end$$;

create function ops.write_reception(action text, p jsonb) returns jsonb language plpgsql set search_path=''
as $$
declare row_id uuid:=nullif(p->>'id','')::uuid; uid uuid:=auth.uid(); old jsonb; updated jsonb; note text:=nullif(trim(p->>'reason'),'');
  token text; lead public.leads; task ops.tasks; cash ops.cash_closings; v_day date:=coalesce(nullif(p->>'day','')::date,ops.today());
  expected bigint; opening bigint; counted bigint; mode_name text; msg text;
begin
  case action
  when 'qr.static', 'qr.revoke', 'cash.reopen', 'template.save' then perform ops.require(array['owner']);
  when 'attendance.check','attendance.checkout','cash.close','upi.reconcile','lead.save','lead.note','lead.convert','task.generate','task.update','task.message' then perform ops.require(array['owner','manager','front_desk']);
  else return null;
  end case;
  case action
  when 'attendance.check' then return ops.scan(row_id,'manual',note);
  when 'attendance.checkout' then
    update ops.attendance a set left_at=now() where id=row_id and left_at is null returning to_jsonb(a) into strict updated;
  when 'qr.static','qr.revoke' then
    token:=case when action='qr.static' then encode(extensions.gen_random_bytes(32),'hex') end;
    insert into ops.qr(member_id,static_hash) values(row_id,extensions.digest(token,'sha256'))
      on conflict(member_id) do update set static_hash=excluded.static_hash;
    perform ops.audit(action,'member',row_id,null,jsonb_build_object('static_active',token is not null),note);
    updated:=jsonb_build_object('id',row_id,'token',case when token is not null then 'kd1s.'||token end);
  when 'cash.close' then
    if v_day>ops.today() or (ops.role()<>'owner' and v_day<>ops.today()) then raise insufficient_privilege; end if;
    if jsonb_typeof(p->'denominations') is distinct from 'object' then raise invalid_parameter_value; end if;
    if exists(select from jsonb_each_text(p->'denominations') where key not in ('500','200','100','50','20','10','5','2','1') or value !~ '^[0-9]{1,5}$' or value is null) then raise invalid_parameter_value; end if;
    perform ops.cash_lock(v_day);
    select * into cash from ops.cash_closings where day=v_day for update;
    old:=to_jsonb(cash); updated:=ops.cash_totals(v_day);
    expected:=(updated->>'expected_paise')::bigint; opening:=(updated->>'opening_paise')::bigint;
    select coalesce(sum(key::bigint*value::bigint*100),0)+coalesce((p->>'coin_paise')::bigint,0)
      into counted from jsonb_each_text(p->'denominations');
    if counted<0 or coalesce((p->>'coin_paise')::bigint,0)<0 then raise invalid_parameter_value; end if;
    if counted<>expected and note is null then raise exception using errcode='P0409',message='Explain the difference before closing cash.'; end if;
    insert into ops.cash_closings as x(day,actor,opening_paise,expected_paise,counted_paise,denominations,note)
      values(v_day,uid,opening,expected,counted,p->'denominations'||jsonb_build_object('coin_paise',coalesce((p->>'coin_paise')::bigint,0)),note)
      on conflict(day) do update set actor=excluded.actor,opening_paise=excluded.opening_paise,expected_paise=excluded.expected_paise,
        counted_paise=excluded.counted_paise,denominations=excluded.denominations,note=excluded.note,locked=true,submitted_at=now()
      returning to_jsonb(x) into updated;
    perform ops.audit(action,'cash_closing',(updated->>'id')::uuid,old,updated,note);
  when 'cash.reopen' then
    if note is null then raise invalid_parameter_value; end if;
    perform pg_advisory_xact_lock(hashtext('kd-cash:'||v_day::text));
    select to_jsonb(x) into strict old from ops.cash_closings x where day=v_day and locked for update;
    update ops.cash_closings x set locked=false,reopened_by=uid where day=v_day returning to_jsonb(x) into updated;
    perform ops.audit(action,'cash_closing',(updated->>'id')::uuid,old,updated,note);
  when 'upi.reconcile' then
    select to_jsonb(x) into strict old from ops.payments x where id=row_id and mode='upi' and status='confirmed' for update;
    update ops.payments x set reconciled_at=case when coalesce((p->>'matched')::boolean,true) then now() end,
      reconciled_by=case when coalesce((p->>'matched')::boolean,true) then uid end where id=row_id returning to_jsonb(x) into updated;
    perform ops.audit(action,'payment',row_id,old,updated);
  when 'lead.save' then
    if row_id is not null then select * into strict lead from public.leads where id=row_id for update; end if;
    old:=to_jsonb(lead);
    if row_id is null then
      insert into public.leads(name,phone,slot,goal,source) values(trim(p->>'name'),substring(ops.phone(p->>'phone') from 2),
        coalesce(nullif(p->>'slot',''),'Any time'),coalesce(nullif(p->>'goal',''),'General fitness'),coalesce(nullif(p->>'source',''),'walk-in')) returning id into row_id;
    end if;
    update public.leads l set name=coalesce(trim(p->>'name'),l.name),phone=case when p ? 'phone' then substring(ops.phone(p->>'phone') from 2) else l.phone end,
      source=coalesce(nullif(p->>'source',''),l.source),stage=coalesce(p->>'stage',l.stage), status=case coalesce(p->>'stage',l.stage) when 'new' then 'new' when 'joined' then 'joined' when 'lost' then 'not_interested' else 'contacted' end,
      next_followup_on=case when p ? 'followup' then nullif(p->>'followup','')::date else l.next_followup_on end,
      trial_on=case when p ? 'trial_on' then nullif(p->>'trial_on','')::date else l.trial_on end,
      assigned_to=case when p ? 'assigned_to' then nullif(p->>'assigned_to','')::uuid else l.assigned_to end,
      lost_reason=case when coalesce(p->>'stage',l.stage)='lost' then coalesce(nullif(p->>'lost_reason',''),l.lost_reason) end
      where id=row_id returning * into lead;
    if (lead.stage='lost' and lead.lost_reason is null) or (lead.stage='joined' and lead.member_id is null)
      or (lead.stage='trial_booked' and lead.trial_on is null) then
      raise exception using errcode='P0409',message='Add the lost reason or trial date, or convert the enquiry to a member.'; end if;
    updated:=to_jsonb(lead);
    insert into ops.lead_events(lead_id,kind,note,actor) values(row_id,'stage',lead.stage,uid);
    perform ops.audit(action,'lead',row_id,old,updated);
  when 'lead.note' then
    if note is null then raise invalid_parameter_value; end if;
    insert into ops.lead_events as e(lead_id,kind,note,actor) values(row_id,'note',note,uid) returning to_jsonb(e) into updated;
  when 'lead.convert' then
    select * into strict lead from public.leads where id=row_id and member_id is null for update;
    updated:=ops.write_billing('member.save',jsonb_build_object('full_name',coalesce(p->>'full_name',lead.name),
      'phone',coalesce(p->>'phone',lead.phone),'goal',lead.goal,'source',lead.source));
    update public.leads set stage='joined',status='joined',member_id=(updated->>'id')::uuid where id=row_id;
    insert into ops.lead_events(lead_id,kind,note,actor) values(row_id,'converted',updated->>'member_code',uid);
    perform ops.audit(action,'lead',row_id,to_jsonb(lead),jsonb_build_object('member_id',updated->>'id'));
  when 'task.generate' then
    updated:=jsonb_build_object('created',ops.generate_tasks(ops.today()));
  when 'task.update' then
    select * into strict task from ops.tasks where id=row_id for update;
    mode_name:=p->>'outcome';
    if mode_name is null or mode_name not in ('done','snooze','connected','no_answer','will_renew','not_interested','undo') then raise invalid_parameter_value; end if;
    update ops.tasks x set status=case when mode_name in ('snooze','undo') then 'open' else 'done' end,
      available_on=case when mode_name='snooze' then ops.today()+1 when mode_name='undo' then ops.today() else x.available_on end,
      outcome=mode_name,actor=uid,done_at=case when mode_name not in ('snooze','undo') then now() end where id=row_id returning to_jsonb(x) into updated;
  when 'task.message' then
    select message into strict msg from ops.task_queue where id=row_id and phone is not null;
    insert into ops.message_log as x(task_id,channel,body,status,actor) values(row_id,'whatsapp',msg,
      case when coalesce((p->>'sent')::boolean,false) then 'sent' else 'opened' end,uid) returning to_jsonb(x) into updated;
  when 'template.save' then
    select to_jsonb(t) into strict old from ops.templates t where rule=p->>'rule' for update;
    update ops.templates t set body=trim(p->>'body') where rule=p->>'rule' returning to_jsonb(t) into updated;
    perform ops.audit(action,'template',null,old,updated);
  end case;
  return updated;
end$$;

create or replace function ops.read_extra(section text, filters jsonb) returns jsonb language sql stable set search_path='' as
$$select ops.read_reception(section,filters)$$;
create or replace function ops.write_extra(action text, payload jsonb) returns jsonb language sql set search_path='' as
$$select ops.write_reception(action,payload)$$;

do $$declare rel text; begin
  for rel in select tablename from pg_tables where schemaname='ops' loop execute format('alter table ops.%I enable row level security',rel); end loop;
end$$;
revoke all on all tables in schema ops from public,anon,authenticated,service_role;
revoke all on all functions in schema ops from public,anon,authenticated,service_role;
