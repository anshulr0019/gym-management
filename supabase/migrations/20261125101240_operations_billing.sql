create schema ops;
revoke all on schema ops from public, anon, authenticated, service_role;
create extension if not exists btree_gist with schema extensions;
create extension if not exists pgcrypto with schema extensions;
set search_path = public, extensions;

create table ops.staff (
  profile_id uuid primary key,
  role text not null check (role in ('owner','manager','front_desk','trainer')),
  active boolean not null default true, salary_paise bigint not null default 0 check (salary_paise>=0),
  commission_kind text not null default 'fixed' check (commission_kind in ('fixed','percent')),
  commission_value integer not null default 0 check (commission_value>=0),
  joined_on date not null default (current_timestamp at time zone 'Asia/Kolkata')::date
);
insert into ops.staff(profile_id,role) select id,'owner' from public.profiles where role='owner';

create function ops.register_owner() returns trigger language plpgsql security definer set search_path=''
as $$
begin
  if new.role='owner' then
    insert into ops.staff as s(profile_id,role,active) values(new.id,'owner',true)
      on conflict(profile_id) do update set role='owner',active=true where s.role<>'owner';
  end if;
  return new;
end$$;
create trigger ops_register_owner after insert or update of role on public.profiles
for each row execute function ops.register_owner();


create table ops.settings (
  singleton boolean primary key default true check(singleton),
  gym text not null default 'KD Fitness',
  address text not null default '', state text not null default '', gstin text not null default '',
  sac text not null default '999723', gst_enabled boolean not null default false,
  gst_bps integer not null default 500 check(gst_bps between 0 and 10000),
  inclusive boolean not null default true, upi text not null default '',
  discount_bps integer not null default 1000 check(discount_bps between 0 and 10000),
  opening_paise bigint not null default 0 check(opening_paise>=0),
  gate_community boolean not null default false
);
insert into ops.settings default values;

create sequence ops.member_seq;
create table ops.members (
  id uuid primary key default gen_random_uuid(),
  member_code text not null unique,
  profile_id uuid unique references public.profiles on delete set null,
  full_name text not null check(length(trim(full_name)) between 2 and 100),
  phone text not null unique check(phone ~ '^\+91[6-9][0-9]{9}$'),
  email text, gender text check(gender in ('woman','man','nonbinary','undisclosed')), dob date,
  address text, emergency_name text, emergency_phone text,
  health jsonb not null default '{}', health_signed_at timestamptz, signature_key text, photo_key text,
  goal text, source text, referred_by uuid references ops.members(id),
  trainer_id uuid references ops.staff(profile_id) on delete set null,
  tags text[] not null default '{}', notes text, joined_on date not null,
  archived_at timestamptz, created_at timestamptz not null default now()
);
create index members_phone_suffix on ops.members (right(phone,4));
create index members_trainer on ops.members (trainer_id, id);
create index members_list on ops.members (lower(full_name), id);

create table ops.plans (
  id uuid primary key default gen_random_uuid(), name text not null unique check(length(trim(name)) between 2 and 80),
  duration_unit text not null check(duration_unit in ('days','months')), duration integer not null check(duration between 1 and 730 and (duration_unit='days' or duration<=24)),
  price_paise bigint not null check(price_paise between 1 and 1000000000),
  admission_paise bigint not null default 0 check(admission_paise between 0 and 1000000000),
  access_from time, access_to time, check ((access_from is null and access_to is null) or (access_from is not null and access_to is not null and access_from<>access_to)),
  max_freezes integer not null default 0 check(max_freezes between 0 and 24),
  max_freeze_days integer not null default 0 check(max_freeze_days between 0 and 365),
  pt_sessions integer not null default 0 check(pt_sessions>=0),
  gst_applicable boolean not null default true,
  tax_code text check(tax_code ~ '^[0-9]{4,8}$'), tax_bps integer check(tax_bps between 0 and 10000),
  supply_state text, capacity integer not null default 1 check(capacity between 1 and 4),
  active boolean not null default true, kind text not null default 'base' check(kind in ('base','addon'))
);
create table ops.memberships (
  id uuid primary key default gen_random_uuid(), member_id uuid not null references ops.members,
  plan_id uuid not null references ops.plans, plan_name text not null, start_on date not null, end_on date not null,
  cancelled_at timestamptz, price_paise bigint not null check(price_paise>=0),
  discount_paise bigint not null default 0 check(discount_paise>=0),
  previous_id uuid references ops.memberships, actor uuid not null, created_at timestamptz not null default now(),
  access_from time, access_to time, max_freezes integer not null, max_freeze_days integer not null,
  kind text not null check(kind in ('base','addon')), check(end_on>start_on)
);
create index memberships_dates on ops.memberships(end_on,start_on) where cancelled_at is null;
create table ops.access (
  membership_id uuid not null references ops.memberships, member_id uuid not null references ops.members,
  period daterange not null, enabled boolean not null default true, kind text not null check(kind in ('base','addon')),
  primary key(membership_id,member_id),
  exclude using gist (member_id with =, period with &&) where (enabled and kind='base')
);
create index access_member on ops.access(member_id,kind,enabled);
create table ops.freezes (
  id uuid primary key default gen_random_uuid(), membership_id uuid not null references ops.memberships,
  period daterange not null, reason text not null, actor uuid not null,
  exclude using gist(membership_id with =,period with &&)
);

create table ops.invoice_counters(fy integer primary key, last_number bigint not null check(last_number>0));
create table ops.invoices (
  id uuid primary key default gen_random_uuid(), number text not null unique, fy integer not null,
  member_id uuid not null references ops.members, membership_id uuid references ops.memberships,
  issued_on date not null, issued_at timestamptz not null default now(), actor uuid not null,
  who text not null, seller jsonb not null, item text not null,
  subtotal_paise bigint not null check(subtotal_paise>0), discount_paise bigint not null check(discount_paise between 0 and subtotal_paise),
  taxable_paise bigint not null check(taxable_paise>=0), cgst_paise bigint not null check(cgst_paise>=0),
  sgst_paise bigint not null check(sgst_paise>=0), igst_paise bigint not null check(igst_paise>=0),
  total_paise bigint generated always as (taxable_paise+cgst_paise+sgst_paise+igst_paise) stored,
  promised_by date, voided_at timestamptz, voided_by uuid, void_reason text,
  check ((voided_at is null and voided_by is null and void_reason is null) or
         (voided_at is not null and voided_by is not null and length(trim(void_reason))>0))
);
create table ops.invoice_lines (
  id uuid primary key default gen_random_uuid(), invoice_id uuid not null references ops.invoices,
  description text not null, quantity integer not null check(quantity>0),
  unit_paise bigint not null check(unit_paise>=0), tax_code text, tax_bps integer not null check(tax_bps between 0 and 10000)
);
create index invoice_lines_invoice on ops.invoice_lines(invoice_id);
create index invoices_member on ops.invoices(member_id,issued_on desc);
create index invoices_date on ops.invoices(issued_on);
create table ops.payments (
  id uuid primary key default gen_random_uuid(), invoice_id uuid not null references ops.invoices,
  member_id uuid not null references ops.members, amount_paise bigint not null check(amount_paise<>0),
  mode text not null check(mode in ('cash','upi','card','bank','cheque')),
  reference text check(length(reference)<=120), actor uuid not null, received_at timestamptz not null default now(),
  status text not null default 'confirmed' check(status in ('pending','confirmed','void')),
  refund_of uuid references ops.payments, reason text, voided_at timestamptz, voided_by uuid,
  reconciled_at timestamptz, reconciled_by uuid, provider_ref text unique,
  check(mode not in ('upi','bank') or status='pending' or nullif(trim(reference),'') is not null),
  check((amount_paise>0 and refund_of is null) or (amount_paise<0 and refund_of is not null and length(trim(reason))>0)),
  check((status='void' and voided_at is not null and voided_by is not null and length(trim(reason))>0) or
        (status<>'void' and voided_at is null and voided_by is null))
);
create index payments_invoice on ops.payments(invoice_id) where status='confirmed';
create index payments_recent on ops.payments(received_at desc);
create unique index payment_ref_unique on ops.payments(lower(trim(reference)),mode) where status='confirmed' and mode in ('upi','bank');

create table ops.discount_requests (
  id uuid primary key default gen_random_uuid(), actor uuid not null, member_id uuid not null references ops.members,
  plan_id uuid not null references ops.plans, amount_paise bigint not null check(amount_paise>0), reason text not null,
  state text not null default 'open' check(state in ('open','approved','declined','used')), decided_by uuid,
  created_at timestamptz not null default now()
);
create table ops.replays (
  actor uuid not null, request_id uuid not null, action text not null, payload_hash bytea not null, result jsonb,
  primary key(actor,request_id)
);

create function ops.today() returns date language sql stable set search_path=''
as $$select (transaction_timestamp() at time zone 'Asia/Kolkata')::date$$;

create function ops.role() returns text language sql stable set search_path=''
as $$
  select case when s.profile_id is null and p.role='owner' then 'owner'
    when s.active and (s.role<>'owner' or p.role='owner') then s.role end
  from public.profiles p left join ops.staff s on s.profile_id=p.id
  where p.id=auth.uid() and p.status='active'
$$;

create function public.operations_role() returns text language sql stable security definer set search_path=''
as $$select ops.role()$$;
revoke all on function public.operations_role() from public, anon, authenticated, service_role;
grant execute on function public.operations_role() to authenticated;

create function ops.require(roles text[]) returns void language plpgsql stable set search_path=''
as $$begin if not coalesce(ops.role()=any(roles),false) then raise insufficient_privilege; end if; end$$;

create function ops.audit(action text, target text, item uuid, before_row jsonb, after_row jsonb, reason text default null)
returns void language sql set search_path=''
as $$
select private.audit((select id from public.profiles where id=auth.uid()),action,target,item,reason,
  jsonb_build_object('actor',auth.uid(),'before',before_row,'after',after_row,'ip',current_setting('ops.audit_ip',true)))
$$;

create function ops.phone(value text) returns text language plpgsql immutable set search_path=''
as $$declare digits text:=regexp_replace(value,'[^0-9]','','g'); begin
  if digits ~ '^[6-9][0-9]{9}$' then return '+91'||digits; end if;
  if digits ~ '^91[6-9][0-9]{9}$' then return '+'||digits; end if;
  raise exception using errcode='P0409',message='Enter a valid Indian mobile number.';
end$$;

create function ops.expiry(start_on date, span integer, unit text) returns date language sql immutable set search_path=''
as $$select case when unit='days' then start_on+span
  else (start_on+make_interval(months=>span))::date+
    case when extract(day from start_on)>extract(day from start_on+make_interval(months=>span)) then 1 else 0 end end$$;

create function ops.balance(invoice uuid) returns bigint language sql stable set search_path=''
as $$
select case when i.voided_at is null then greatest(0,i.total_paise-coalesce(
  (select sum(p.amount_paise) from ops.payments p where p.invoice_id=i.id and p.status='confirmed'),0)) else 0 end
from ops.invoices i where i.id=invoice
$$;

create function ops.no_delete() returns trigger language plpgsql set search_path=''
as $$begin raise exception using errcode='42501',message='Financial records cannot be deleted.'; end$$;
create trigger invoices_no_delete before delete or truncate on ops.invoices for each statement execute function ops.no_delete();
create trigger invoice_lines_no_delete before delete or truncate on ops.invoice_lines for each statement execute function ops.no_delete();
create trigger payments_no_delete before delete or truncate on ops.payments for each statement execute function ops.no_delete();

create function ops.store_invoice(member uuid, membership uuid, item text, subtotal bigint, discount bigint, taxable boolean, promise date,
  tax_code text default null, rate integer default null, supply_state text default null, quantity int default 1)
returns ops.invoices language plpgsql set search_path=''
as $$
declare cfg ops.settings; row ops.invoices; yr integer; seq bigint; base bigint:=subtotal-discount; tax bigint:=0; serial text; supply text; interstate boolean;
begin
  select * into strict cfg from ops.settings;
  rate:=coalesce(rate,cfg.gst_bps);
  tax_code:=coalesce(tax_code,cfg.sac);
  supply:=coalesce(nullif(supply_state,''),cfg.state);
  interstate:=lower(trim(supply))<>lower(trim(cfg.state));
  if cfg.gst_enabled and taxable then
    if cfg.gstin='' or cfg.state='' then raise exception using errcode='P0409', message='Complete GST settings before billing.'; end if;
    if cfg.inclusive then
      tax:=round(base::numeric*rate/(10000+rate));
      base:=base-tax;
    else tax:=round(base::numeric*rate/10000); end if;
  end if;
  yr:=extract(year from ops.today())::int-case when extract(month from ops.today())<4 then 1 else 0 end;
  insert into ops.invoice_counters(fy,last_number) values(yr,1)
    on conflict(fy) do update set last_number=ops.invoice_counters.last_number+1 returning last_number into seq;
  serial:='KD/'||to_char(mod(yr,100),'FM00')||'-'||to_char(mod(yr+1,100),'FM00')||'/'||lpad(seq::text,greatest(4,length(seq::text)),'0');
  insert into ops.invoices(number,fy,member_id,membership_id,issued_on,actor,who,seller,item,subtotal_paise,discount_paise,taxable_paise,cgst_paise,sgst_paise,igst_paise,promised_by)
    select serial,yr,m.id,membership,ops.today(),auth.uid(),m.full_name,
    jsonb_build_object('name',cfg.gym,'address',cfg.address,'state',cfg.state,'supply_state',supply,'gstin',case when cfg.gst_enabled and taxable then cfg.gstin end,'sac',tax_code,'gst_bps',case when cfg.gst_enabled and taxable then rate else 0 end),
    item,subtotal,discount,base,case when not interstate then tax/2 else 0 end,
    case when not interstate then tax-tax/2 else 0 end,case when interstate then tax else 0 end,promise
      from ops.members m where m.id=member returning * into strict row;
  insert into ops.invoice_lines(invoice_id,description,quantity,unit_paise,tax_code,tax_bps)
    values(row.id,item,quantity,subtotal/quantity,tax_code,case when cfg.gst_enabled and taxable then rate else 0 end);
  perform ops.audit('invoice.issue','invoice',row.id,null,to_jsonb(row));
  return row;
end$$;

create function ops.store_payment(invoice uuid, amount bigint, mode_name text, ref text)
returns ops.payments language plpgsql set search_path=''
as $$
declare i ops.invoices; row ops.payments;
begin
  select * into strict i from ops.invoices where id=invoice for update;
  if i.voided_at is not null or amount<=0 or amount>ops.balance(i.id) then
    raise exception using errcode='P0409',message='Payment exceeds the outstanding balance or the invoice was voided.'; end if;
  if mode_name in ('upi','bank') and coalesce(trim(ref),'')='' then
    raise exception using errcode='P0409',message='Enter the UPI or bank reference.'; end if;
  insert into ops.payments(invoice_id,member_id,amount_paise,mode,reference,actor)
    values(i.id,i.member_id,amount,mode_name,nullif(trim(ref),''),auth.uid()) returning * into row;
  perform ops.audit('payment.confirm','payment',row.id,null,to_jsonb(row));
  return row;
end$$;

create function ops.quote(payload jsonb) returns jsonb language plpgsql stable set search_path=''
as $$
declare p ops.plans; m ops.members; prev ops.memberships; cfg ops.settings; from_day date; until_day date;
  gross bigint; off bigint; admission bigint; credit bigint:=0; credit_basis bigint:=0; remaining_days integer:=0; term_days integer:=0; base bigint; tax bigint:=0; action text:=coalesce(payload->>'action','sell');
begin
  select * into strict p from ops.plans where id=(payload->>'plan_id')::uuid and active;
  select * into strict m from ops.members where id=(payload->>'member_id')::uuid and archived_at is null;
  select * into strict cfg from ops.settings;
  select ms.* into prev from ops.memberships ms join ops.access a on a.membership_id=ms.id
    where a.member_id=m.id and a.enabled and a.kind='base' and ms.member_id=m.id
    order by ms.end_on desc limit 1;
  from_day:=coalesce(nullif(payload->>'start_on','')::date,ops.today());
  if p.kind='base' and action='renew' and prev.id is not null then from_day:=greatest(prev.end_on,ops.today(),from_day); end if;
  if action='change' then
    if p.kind<>'base' or prev.member_id is distinct from m.id or prev.start_on>=ops.today() or prev.end_on<=ops.today() then
      raise exception using errcode='P0409',message='Select an active base membership that started before today.'; end if;
    from_day:=ops.today();
    remaining_days:=prev.end_on-from_day;
    term_days:=prev.end_on-prev.start_on;
    select least(greatest(prev.price_paise-prev.discount_paise,0),greatest(coalesce(sum(pay.amount_paise),0),0))
      into credit_basis from ops.invoices i join ops.payments pay on pay.invoice_id=i.id
      where i.membership_id=prev.id and i.voided_at is null and pay.status='confirmed';
    credit:=least(p.price_paise,round(credit_basis::numeric*remaining_days/term_days));
  end if;
  until_day:=ops.expiry(from_day,p.duration,p.duration_unit);
  admission:=case when p.kind='base' and prev.id is null and not coalesce((payload->>'waive_admission')::boolean,false) then p.admission_paise else 0 end;
  gross:=p.price_paise+admission;
  off:=coalesce((payload->>'discount_paise')::bigint,round(gross::numeric*coalesce((payload->>'discount_bps')::int,0)/10000));
  if off<0 or off+credit>gross then raise exception using errcode='P0409',message='Discount and credit cannot exceed the price.'; end if;
  base:=gross-off-credit;
  if cfg.gst_enabled and p.gst_applicable and not cfg.inclusive then tax:=round(base::numeric*coalesce(p.tax_bps,cfg.gst_bps)/10000); end if;
  return jsonb_build_object('plan',p.name,'member',m.full_name,'start_on',from_day,'end_on',until_day,'subtotal_paise',gross,
    'admission_paise',admission,'discount_paise',off,'credit_paise',credit,'credit_basis_paise',credit_basis,'remaining_days',remaining_days,'term_days',term_days,'total_paise',base+tax,'previous_id',prev.id);
end$$;

create function ops.after_membership_sale(sub_id uuid, invoice_id uuid) returns void
language plpgsql set search_path='' as $$begin return; end$$;

create function ops.write_billing(action text, p jsonb) returns jsonb
language plpgsql set search_path=''
as $$
declare uid uuid:=auth.uid(); staff_role text:=ops.role(); row_id uuid:=nullif(p->>'id','')::uuid;
  member uuid:=nullif(p->>'member_id','')::uuid; plan uuid:=nullif(p->>'plan_id','')::uuid;
  note text:=nullif(trim(p->>'reason'),''); old jsonb; updated jsonb; q jsonb; cfg ops.settings;
  m ops.members; b ops.plans; sub ops.memberships; prev ops.memberships; i ops.invoices; pay ops.payments; refund ops.payments;
  d ops.discount_requests; f daterange; start_day date; end_day date; size integer; amount bigint;
  discount bigint; credit bigint; gross bigint; family uuid[]; other uuid; n bigint;
begin
  case action
  when 'member.save' then
    perform ops.require(array['owner','manager','front_desk']);
    if row_id is null then
      n:=nextval('ops.member_seq');
      insert into ops.members(member_code,full_name,phone,joined_on) values('KD-'||lpad(n::text,greatest(4,length(n::text)),'0'),trim(p->>'full_name'),ops.phone(p->>'phone'),coalesce(nullif(p->>'joined_on','')::date,ops.today())) returning * into m;
      row_id:=m.id;
    else
      select * into strict m from ops.members where id=row_id for update;
      old:=to_jsonb(m);
    end if;
    update ops.members x set full_name=coalesce(trim(p->>'full_name'),x.full_name),
      phone=case when p ? 'phone' then ops.phone(p->>'phone') else x.phone end,
      email=case when p ? 'email' then nullif(lower(trim(p->>'email')),'') else x.email end,
      gender=case when p ? 'gender' then nullif(p->>'gender','') else x.gender end,
      dob=case when p ? 'dob' then nullif(p->>'dob','')::date else x.dob end,
      joined_on=coalesce(nullif(p->>'joined_on','')::date,x.joined_on),
      address=coalesce(p->>'address',x.address), emergency_name=coalesce(p->>'emergency_name',x.emergency_name),
      emergency_phone=coalesce(p->>'emergency_phone',x.emergency_phone), goal=coalesce(p->>'goal',x.goal),
      source=coalesce(p->>'source',x.source), notes=coalesce(p->>'notes',x.notes),
      referred_by=case when p ? 'referred_by' then nullif(p->>'referred_by','')::uuid else x.referred_by end,
      trainer_id=case when p ? 'trainer_id' then nullif(p->>'trainer_id','')::uuid else x.trainer_id end,
      tags=case when p ? 'tags' then array(select jsonb_array_elements_text(p->'tags')) else x.tags end,
      health=coalesce(p->'health',x.health),
      health_signed_at=case when p ? 'health' and p->'health' is distinct from x.health then null else x.health_signed_at end,
      signature_key=case when p ? 'health' and p->'health' is distinct from x.health then null else x.signature_key end
      where id=row_id returning * into m;
    if m.trainer_id is not null and not exists(select from ops.staff where profile_id=m.trainer_id and role='trainer' and active) then raise insufficient_privilege; end if;
    if old->>'signature_key' is not null and m.signature_key is null then perform private.queue_media(old->>'signature_key'); end if;
    updated:=to_jsonb(m);
    perform ops.audit(action,'member',row_id,old-'health'-'signature_key',updated-'health'-'signature_key');
  when 'member.archive' then
    perform ops.require(array['owner','manager']);
    if note is null then raise invalid_parameter_value; end if;
    select to_jsonb(x) into strict old from ops.members x where id=row_id for update;
    update ops.members x set archived_at=case when coalesce((p->>'restore')::boolean,false) then null else now() end where id=row_id returning to_jsonb(x) into updated;
    perform ops.audit(action,'member',row_id,old,updated,note);
  when 'settings.save' then
    perform ops.require(array['owner']);
    select to_jsonb(s) into strict old from ops.settings s for update;
    update ops.settings s set gym=coalesce(nullif(trim(p->>'gym'),''),s.gym), address=coalesce(p->>'address',s.address),
      state=coalesce(p->>'state',s.state), gstin=upper(coalesce(p->>'gstin',s.gstin)), sac=coalesce(p->>'sac',s.sac),
      gst_enabled=coalesce((p->>'gst_enabled')::boolean,s.gst_enabled), gst_bps=coalesce((p->>'gst_bps')::int,s.gst_bps),
      inclusive=coalesce((p->>'inclusive')::boolean,s.inclusive), upi=coalesce(lower(trim(p->>'upi')),s.upi),
      opening_paise=coalesce((p->>'opening_paise')::bigint,s.opening_paise), discount_bps=coalesce((p->>'discount_bps')::int,s.discount_bps),
      gate_community=coalesce((p->>'gate_community')::boolean,s.gate_community) returning to_jsonb(s) into updated;
    if (updated->>'gst_enabled')::boolean and (updated->>'gstin' !~ '^[0-9]{2}[A-Z0-9]{13}$' or updated->>'state'='') then
      raise exception using errcode='P0409',message='Enter a valid GSTIN and place of supply.'; end if;
    if updated->>'upi'<>'' and updated->>'upi' !~ '^[a-z0-9._-]+@[a-z0-9.-]+$' then raise invalid_parameter_value; end if;
    perform ops.audit(action,'settings',null,old,updated);
  when 'plan.save' then
    perform ops.require(array['owner']);
    if row_id is not null then select to_jsonb(x) into strict old from ops.plans x where id=row_id for update; end if;
    insert into ops.plans(id,name,duration_unit,duration,price_paise,admission_paise,access_from,access_to,max_freezes,max_freeze_days,pt_sessions,gst_applicable,tax_code,tax_bps,supply_state,capacity,active,kind)
    values(coalesce(row_id,gen_random_uuid()),trim(p->>'name'),p->>'duration_unit',(p->>'duration')::int,(p->>'price_paise')::bigint,
      coalesce((p->>'admission_paise')::bigint,0),nullif(p->>'access_from','')::time,nullif(p->>'access_to','')::time,
      coalesce((p->>'max_freezes')::int,0),coalesce((p->>'max_freeze_days')::int,0),coalesce((p->>'pt_sessions')::int,0),
      coalesce((p->>'gst_applicable')::boolean,true),nullif(p->>'tax_code',''),(p->>'tax_bps')::int,
      nullif(trim(p->>'supply_state'),''),coalesce((p->>'capacity')::int,1),coalesce((p->>'active')::boolean,true),coalesce(p->>'kind','base'))
    on conflict(id) do update set name=excluded.name,duration_unit=excluded.duration_unit,duration=excluded.duration,price_paise=excluded.price_paise,
      admission_paise=excluded.admission_paise,access_from=excluded.access_from,access_to=excluded.access_to,max_freezes=excluded.max_freezes,
      max_freeze_days=excluded.max_freeze_days,pt_sessions=excluded.pt_sessions,gst_applicable=excluded.gst_applicable,tax_code=excluded.tax_code,tax_bps=excluded.tax_bps,
      supply_state=excluded.supply_state,capacity=excluded.capacity,
      active=excluded.active,kind=excluded.kind returning * into b;
    updated:=to_jsonb(b); perform ops.audit(action,'plan',b.id,old,updated);
  when 'discount.request' then
    perform ops.require(array['owner','manager','front_desk']);
    if note is null then raise invalid_parameter_value; end if;
    insert into ops.discount_requests(actor,member_id,plan_id,amount_paise,reason)
      values(uid,member,plan,(p->>'discount_paise')::bigint,note) returning * into d;
    updated:=to_jsonb(d); perform ops.audit(action,'discount',d.id,null,updated,note);
  when 'discount.decide' then
    perform ops.require(array['owner']);
    select to_jsonb(x) into strict old from ops.discount_requests x where id=row_id and state='open' for update;
    update ops.discount_requests set state=case when (p->>'approve')::boolean then 'approved' else 'declined' end,decided_by=uid where id=row_id returning * into d;
    updated:=to_jsonb(d); perform ops.audit(action,'discount',row_id,old,updated,note);
  when 'membership.sell', 'membership.renew', 'membership.change' then
    perform ops.require(array['owner','manager','front_desk']);
    if action='membership.change' then perform ops.require(array['owner','manager']); end if;
    select * into strict b from ops.plans where id=plan for share;
    select * into strict cfg from ops.settings for share;
    family:=array(select distinct v::uuid from jsonb_array_elements_text(coalesce(p->'family','[]')) as v where v::uuid<>member order by v::uuid);
    if action='membership.renew' and cardinality(family)=0 and b.capacity>1 then
      select coalesce(array_agg(a.member_id order by a.member_id),'{}') into family
      from ops.access a where a.enabled and a.member_id<>member and a.membership_id=(
        select x.id from ops.memberships x where x.member_id=member and x.kind='base' and x.cancelled_at is null order by x.end_on desc limit 1
      );
    end if;
    if cardinality(family)>=b.capacity then raise exception using errcode='P0409',message='This plan does not have enough family places.'; end if;
    perform 1 from ops.members where id=any(array_prepend(member,family)) and archived_at is null order by id for update;
    if (select count(*) from ops.members where id=any(array_prepend(member,family)) and archived_at is null)<>cardinality(family)+1 then raise no_data_found; end if;
    if coalesce((p->>'waive_admission')::boolean,false) then
      perform ops.require(array['owner','manager']);
      if note is null then raise invalid_parameter_value; end if;
    end if;
    q:=ops.quote(p||jsonb_build_object('action',split_part(action,'.',2)));
    if (p ? 'quoted_total_paise' and (p->>'quoted_total_paise')::bigint is distinct from (q->>'total_paise')::bigint) or
      (p ? 'quoted_start_on' and p->>'quoted_start_on' is distinct from q->>'start_on') or
      (p ? 'quoted_end_on' and p->>'quoted_end_on' is distinct from q->>'end_on') then
      raise exception using errcode='P0409',message='The quote changed. Review the latest dates and amount.'; end if;
    start_day:=(q->>'start_on')::date; end_day:=(q->>'end_on')::date;
    gross:=(q->>'subtotal_paise')::bigint; discount:=(q->>'discount_paise')::bigint; credit:=(q->>'credit_paise')::bigint;
    amount:=coalesce((p->>'paid_paise')::bigint,case when coalesce((p->>'settle_full')::boolean,false) then (q->>'total_paise')::bigint else 0 end);
    if discount>0 and note is null then raise exception using errcode='P0409',message='Enter a discount reason.'; end if;
    if staff_role='front_desk' and discount>round(gross::numeric*cfg.discount_bps/10000) then
      select * into d from ops.discount_requests where id=nullif(p->>'approval_id','')::uuid and state='approved'
        and actor=uid and member_id=member and plan_id=plan and amount_paise=discount for update;
      if not found then raise exception using errcode='P0409',message='The owner must approve this discount.'; end if;
      update ops.discount_requests x set state='used' where id=d.id returning to_jsonb(x) into updated;
      perform ops.audit('discount.use','discount',d.id,to_jsonb(d),updated,note);
    end if;
    if action='membership.change' then
      select * into strict prev from ops.memberships where id=(q->>'previous_id')::uuid for update;
      if exists(select from ops.freezes where membership_id=prev.id and upper(period)>start_day) then
        raise exception using errcode='P0409',message='Finish the scheduled freeze before changing this membership.'; end if;
      update ops.memberships x set end_on=start_day where id=prev.id returning to_jsonb(x) into updated;
      update ops.access set period=daterange(lower(period),start_day,'[)') where membership_id=prev.id and enabled;
      perform ops.audit(action,'membership',prev.id,to_jsonb(prev),updated,note);
    end if;
    if amount<0 or (amount<(q->>'total_paise')::bigint and nullif(p->>'promised_by','') is null) then
      raise exception using errcode='P0409',message='Enter the date the remaining balance is due.'; end if;
    insert into ops.memberships(member_id,plan_id,plan_name,start_on,end_on,price_paise,discount_paise,previous_id,actor,
      access_from,access_to,max_freezes,max_freeze_days,kind)
    values(member,plan,b.name,start_day,end_day,b.price_paise,least(b.price_paise,discount+credit),nullif(q->>'previous_id','')::uuid,uid,
      b.access_from,b.access_to,b.max_freezes,b.max_freeze_days,b.kind) returning * into sub;
    insert into ops.access(membership_id,member_id,period,kind)
      select sub.id,v,daterange(start_day,end_day,'[)'),b.kind from unnest(array_prepend(member,family)) as v;
    perform ops.audit(action,'membership',sub.id,null,to_jsonb(sub)||jsonb_build_object('family',family,'quote',q),note);
    i:=ops.store_invoice(member,sub.id,b.name,gross,discount+credit,b.gst_applicable,nullif(p->>'promised_by','')::date,b.tax_code,b.tax_bps,b.supply_state);
    if amount>0 then pay:=ops.store_payment(i.id,amount,p->>'mode',p->>'reference'); end if;
    perform ops.after_membership_sale(sub.id,i.id);
    updated:=jsonb_build_object('id',i.id,'number',i.number,'membership_id',sub.id,'total_paise',i.total_paise,'due_paise',i.total_paise-amount);
  when 'membership.freeze' then
    perform ops.require(array['owner','manager','front_desk']);
    select * into strict sub from ops.memberships where id=row_id and cancelled_at is null for update;
    start_day:=(p->>'start_on')::date; end_day:=(p->>'end_on')::date; size:=end_day-start_day;
    if note is null or start_day is null or end_day is null or start_day<greatest(sub.start_on,ops.today()) or end_day>sub.end_on or size<7 then
      raise exception using errcode='P0409',message='Choose at least seven days within the current membership and enter a reason.'; end if;
    if not (staff_role='owner' and coalesce((p->>'override')::boolean,false)) and
       ((select count(*) from ops.freezes where membership_id=row_id)>=sub.max_freezes or
        (select coalesce(sum(upper(period)-lower(period)),0) from ops.freezes where membership_id=row_id)+size>sub.max_freeze_days) then
      raise exception using errcode='P0409',message='This freeze exceeds the plan limits.'; end if;
    f:=daterange(start_day,end_day,'[)');
    insert into ops.freezes(membership_id,period,reason,actor) values(row_id,f,note,uid);
    update ops.memberships x set end_on=x.end_on+size where id=row_id returning to_jsonb(x) into updated;
    update ops.access set period=daterange(lower(period),upper(period)+size,'[)') where membership_id=row_id and enabled;
    perform ops.audit(action,'membership',row_id,to_jsonb(sub),updated||jsonb_build_object('freeze',f),note);
  when 'membership.cancel' then
    perform ops.require(array['owner']);
    if note is null then raise invalid_parameter_value; end if;
    select * into strict sub from ops.memberships where id=row_id and cancelled_at is null for update;
    update ops.memberships x set cancelled_at=now() where id=row_id returning to_jsonb(x) into updated;
    update ops.access set enabled=false where membership_id=row_id and enabled;
    perform ops.audit(action,'membership',row_id,to_jsonb(sub),updated,note);
    if coalesce((p->>'refund_paise')::bigint,0)>0 then
      perform ops.write_billing('payment.refund',jsonb_build_object('id',p->>'payment_id','membership_id',row_id,'amount_paise',p->>'refund_paise','reason',note,'reference',p->>'reference'));
    end if;
  when 'membership.transfer' then
    perform ops.require(array['owner']);
    if note is null then raise invalid_parameter_value; end if;
    select * into strict sub from ops.memberships where id=row_id and end_on>ops.today() and cancelled_at is null for update;
    perform 1 from ops.members where id=member and archived_at is null for update;
    if not found or member=sub.member_id then raise invalid_parameter_value; end if;
    update ops.access set enabled=false where membership_id=row_id and member_id=sub.member_id and enabled;
    insert into ops.access(membership_id,member_id,period,kind) values(row_id,member,daterange(greatest(ops.today(),sub.start_on),sub.end_on,'[)'),sub.kind)
      on conflict(membership_id,member_id) do update set enabled=true,period=excluded.period;
    update ops.memberships x set member_id=member where id=row_id returning to_jsonb(x) into updated;
    perform ops.audit(action,'membership',row_id,to_jsonb(sub),updated,note);
    amount:=coalesce((p->>'amount_paise')::bigint,0);
    if amount>0 then
      i:=ops.store_invoice(member,row_id,'Membership transfer',amount,0,true,ops.today());
      pay:=ops.store_payment(i.id,amount,p->>'mode',p->>'reference');
    end if;
  when 'invoice.other' then
    perform ops.require(array['owner','manager','front_desk']);
    amount:=(p->>'amount_paise')::bigint;
    gross:=coalesce((p->>'paid_paise')::bigint,0);
    note:=nullif(trim(p->>'item'),'');
    if note is null or length(note)>120 or amount<=0 or gross<0 or not exists(select from ops.members where id=member and archived_at is null) then raise invalid_parameter_value; end if;
    if (select gst_enabled from ops.settings for share) then
      raise exception using errcode='P0409',message='Choose a catalogued item with a tax code in GST mode.'; end if;
    if gross<amount and nullif(p->>'promised_by','') is null then raise exception using errcode='P0409',message='Enter the balance due date.'; end if;
    i:=ops.store_invoice(member,null,note,amount,0,false,nullif(p->>'promised_by','')::date);
    if gross>0 then pay:=ops.store_payment(i.id,gross,p->>'mode',p->>'reference'); end if;
    updated:=jsonb_build_object('id',i.id,'number',i.number,'total_paise',i.total_paise,'due_paise',i.total_paise-gross);
  when 'payment.collect' then
    perform ops.require(array['owner','manager','front_desk']);
    pay:=ops.store_payment(row_id,(p->>'amount_paise')::bigint,p->>'mode',p->>'reference');
    updated:=to_jsonb(pay);
  when 'payment.refund' then
    perform ops.require(array['owner']);
    if note is null then raise invalid_parameter_value; end if;
    select * into strict pay from ops.payments where id=row_id and status='confirmed' and amount_paise>0;
    select * into strict i from ops.invoices where id=pay.invoice_id for update;
    select * into strict pay from ops.payments where id=row_id and status='confirmed' and amount_paise>0 for update;
    if p ? 'membership_id' and i.membership_id is distinct from (p->>'membership_id')::uuid then raise insufficient_privilege; end if;
    amount:=(p->>'amount_paise')::bigint;
    if (i.voided_at is not null and not exists(select from ops.payments where invoice_id=i.id and refund_of is not null and status='confirmed')) or
      amount<=0 or amount>pay.amount_paise+coalesce((select sum(amount_paise) from ops.payments where refund_of=pay.id and status='confirmed'),0) then
      raise exception using errcode='P0409',message='Refund exceeds the amount still refundable.'; end if;
    insert into ops.payments(invoice_id,member_id,amount_paise,mode,reference,actor,refund_of,reason)
      values(pay.invoice_id,pay.member_id,-amount,pay.mode,nullif(trim(p->>'reference'),''),uid,pay.id,note) returning * into refund;
    updated:=to_jsonb(refund); perform ops.audit(action,'payment',refund.id,null,updated,note);
    if i.voided_at is null then
      update ops.invoices x set voided_at=now(),voided_by=uid,void_reason=note where id=i.id returning to_jsonb(x) into old;
      perform ops.audit('invoice.void','invoice',i.id,to_jsonb(i),old,note);
    end if;
  when 'payment.void' then
    perform ops.require(array['owner','manager','front_desk']);
    if note is null then raise invalid_parameter_value; end if;
    select * into strict pay from ops.payments where id=row_id and status='confirmed';
    select * into strict i from ops.invoices where id=pay.invoice_id for update;
    select * into strict pay from ops.payments where id=row_id and status='confirmed' for update;
    if (staff_role<>'owner' and (pay.received_at at time zone 'Asia/Kolkata')::date<>ops.today()) or
       (staff_role='front_desk' and pay.actor<>uid) or
       exists(select from ops.payments where refund_of=pay.id and status='confirmed') then raise insufficient_privilege; end if;
    update ops.payments x set status='void',voided_at=now(),voided_by=uid,reason=note where id=pay.id returning to_jsonb(x) into updated;
    perform ops.audit(action,'payment',row_id,to_jsonb(pay),updated,note);
  when 'invoice.void' then
    perform ops.require(array['owner','manager']);
    if note is null then raise invalid_parameter_value; end if;
    select * into strict i from ops.invoices where id=row_id and voided_at is null for update;
    if (staff_role<>'owner' and i.issued_on<>ops.today()) or exists(select from ops.payments where invoice_id=i.id and status='confirmed') then
      raise exception using errcode='P0409',message='Clear confirmed payments before voiding this invoice.'; end if;
    update ops.invoices x set voided_at=now(),voided_by=uid,void_reason=note where id=i.id returning to_jsonb(x) into updated;
    perform ops.audit(action,'invoice',row_id,to_jsonb(i),updated,note);
  else return null;
  end case;
  return updated;
end$$;

create function ops.member_visible(member uuid) returns boolean language sql stable set search_path=''
as $$
select exists(select from ops.members m where m.id=member and
 (ops.role() in ('owner','manager','front_desk') or (ops.role()='trainer' and m.trainer_id=auth.uid()) or
  (m.profile_id=auth.uid() and m.archived_at is null and exists(select from public.profiles p where p.id=auth.uid() and p.status='active'))))
$$;

create view ops.member_summary as
select m.id,m.member_code,m.full_name,m.phone,m.gender,m.joined_on,m.trainer_id,m.archived_at,
  ms.id as membership_id,ms.plan_id,ms.plan_name,ms.start_on,ms.end_on,
  case when m.archived_at is not null then 'archived'
    when ms.id is null then 'lead'
    when exists(select from ops.freezes f where f.membership_id=ms.id and ops.today()<@f.period) then 'frozen'
    when ms.end_on<=ops.today() then 'expired'
    when ms.start_on>ops.today() then 'upcoming'
    when ms.end_on<=ops.today()+8 then 'expiring' else 'active' end status,
  coalesce((select sum(ops.balance(i.id)) from ops.invoices i where i.member_id=m.id and i.voided_at is null),0)::bigint due_paise
from ops.members m
left join lateral (
  select x.* from ops.access a join ops.memberships x on x.id=a.membership_id
  where a.member_id=m.id and a.enabled and a.kind='base'
  order by (ops.today()<@a.period) desc,(x.start_on<=ops.today()) desc,
    case when x.start_on>ops.today() then x.start_on end,x.end_on desc limit 1
) ms on true;

create function ops.read_billing(section text, filters jsonb) returns jsonb language plpgsql stable set search_path=''
as $$
declare staff_role text:=ops.role(); selected uuid:=nullif(filters->>'id','')::uuid;
  q text:=left(trim(coalesce(filters->>'q','')),100); state text:=nullif(filters->>'status','');
  lim int:=least(100,greatest(1,coalesce((filters->>'limit')::int,30))); skip int:=greatest(0,coalesce((filters->>'offset')::int,0));
  out jsonb;
begin
  case section
  when 'quote' then
    perform ops.require(array['owner','manager','front_desk']); return ops.quote(filters);
  when 'receipt' then
    select to_jsonb(i)||jsonb_build_object('due_paise',ops.balance(i.id),'payments',coalesce(
      (select jsonb_agg(jsonb_build_object('amount_paise',p.amount_paise,'mode',p.mode,'received_at',p.received_at)) from ops.payments p where p.invoice_id=i.id and p.status='confirmed'),'[]')) into strict out
      from ops.invoices i join ops.members m on m.id=i.member_id where i.id=selected and
        (staff_role in ('owner','manager','front_desk') or (m.profile_id=auth.uid() and ops.member_visible(m.id)));
    return out;
  when 'members' then
    perform ops.require(array['owner','manager','front_desk','trainer']);
    select coalesce(jsonb_agg(to_jsonb(x) - case when staff_role='trainer' then 'due_paise' else '__' end),'[]') into out from (
      select * from ops.member_summary s where (staff_role<>'trainer' or ops.member_visible(s.id))
        and (state is null or s.status=state or (state='dues' and staff_role<>'trainer' and s.due_paise>0))
        and (filters->>'trainer' is null or s.trainer_id=nullif(filters->>'trainer','')::uuid)
        and (filters->>'plan' is null or s.plan_id=nullif(filters->>'plan','')::uuid)
        and (filters->>'gender' is null or s.gender=filters->>'gender')
        and (filters->>'from' is null or s.joined_on>=(filters->>'from')::date)
        and (filters->>'to' is null or s.joined_on<=(filters->>'to')::date)
        and (q='' or strpos(lower(s.full_name),lower(q))>0 or (case when q ~ '^[0-9]{4}$' then right(s.phone,4)=q else strpos(s.phone,q)>0 end) or strpos(lower(s.member_code),lower(q))>0)
      order by case when filters->>'sort'='recent' then s.joined_on end desc,lower(s.full_name),s.id limit lim offset skip
    ) x;
  when 'member' then
    perform ops.require(array['owner','manager','front_desk','trainer']);
    if not ops.member_visible(selected) then raise insufficient_privilege; end if;
    select to_jsonb(m)||to_jsonb(s)||jsonb_build_object('memberships',coalesce(
        (select jsonb_agg(to_jsonb(x)-case when staff_role='trainer' then 'price_paise' else '__' end-case when staff_role='trainer' then 'discount_paise' else '__' end)
         from (select ms.* from ops.access a join ops.memberships ms on a.membership_id=ms.id where a.member_id=selected order by ms.start_on desc limit 40)x),'[]'))
      into strict out from ops.members m join ops.member_summary s on s.id=m.id where m.id=selected;
    if staff_role='trainer' then return out-'due_paise'-'health'-'signature_key'-'notes'-'emergency_phone'-'address'; end if;
    out:=out||jsonb_build_object('invoices',coalesce((select jsonb_agg(to_jsonb(x)||jsonb_build_object('due_paise',ops.balance(x.id))) from (
      select * from ops.invoices where member_id=selected order by issued_at desc limit 30)x),'[]'),
      'activity',coalesce((select jsonb_agg(to_jsonb(x)-'meta') from(select * from public.audit_log where target_id=selected
        or meta->'after'->>'member_id'=selected::text order by created_at desc limit 30)x),'[]'));
  when 'plans' then
    perform ops.require(array['owner','manager','front_desk']);
    select coalesce(jsonb_agg(to_jsonb(x) order by x.kind,x.name),'[]') into out from ops.plans x where active or staff_role='owner';
  when 'payments' then
    perform ops.require(array['owner','manager','front_desk']);
    select coalesce(jsonb_agg(to_jsonb(x)),'[]') into out from (
      select p.*,i.number,i.who,
        (p.amount_paise>0 and p.status='confirmed' and (staff_role='owner' or
          ((p.received_at at time zone 'Asia/Kolkata')::date=ops.today() and (staff_role<>'front_desk' or p.actor=auth.uid())))) can_void
      from ops.payments p join ops.invoices i on i.id=p.invoice_id
      where selected is null or p.member_id=selected order by p.received_at desc,p.id limit lim offset skip) x;
  when 'invoices', 'dues' then
    perform ops.require(array['owner','manager','front_desk']);
    select coalesce(jsonb_agg(to_jsonb(x)),'[]') into out from (
      select i.*,ops.balance(i.id) due_paise,m.phone from ops.invoices i join ops.members m on i.member_id=m.id
      where (selected is null or i.member_id=selected) and (section='invoices' or (i.voided_at is null and ops.balance(i.id)>0))
      order by case when section='dues' then i.issued_at end asc,i.issued_at desc,i.id limit lim offset skip) x;
  when 'discounts' then
    perform ops.require(array['owner','manager','front_desk']);
    select coalesce(jsonb_agg(to_jsonb(x)),'[]') into out from (select d.*,m.full_name,b.name plan_name from ops.discount_requests d
      join ops.members m on m.id=d.member_id join ops.plans b on b.id=d.plan_id
      where staff_role='owner' or d.actor=auth.uid() order by d.created_at desc limit lim offset skip)x;
  when 'settings' then
    perform ops.require(array['owner']); select to_jsonb(s) into out from ops.settings s;
  when 'upi' then
    perform ops.require(array['owner','manager','front_desk']); select jsonb_build_object('upi',upi,'gym',gym) into out from ops.settings;
  when 'audit' then
    perform ops.require(array['owner']);
    select coalesce(jsonb_agg(to_jsonb(x)),'[]') into out from (select * from public.audit_log
      where (selected is null or target_id=selected or actor_id=selected) and (q='' or strpos(lower(action),lower(q))>0)
      order by created_at desc,id limit lim offset skip)x;
  when 'today' then
    perform ops.require(array['owner','manager','front_desk']);
    out:=jsonb_build_object('date',ops.today(),'collection',coalesce((select jsonb_object_agg(x.mode,x.amount) from (
      select mode,sum(amount_paise) amount from ops.payments where status='confirmed' and
        received_at>=ops.today()::timestamp at time zone 'Asia/Kolkata' and received_at<(ops.today()+1)::timestamp at time zone 'Asia/Kolkata' group by mode)x),'{}'),
      'active',(select count(*) from ops.access a join ops.members m on m.id=a.member_id
        where a.enabled and a.kind='base' and ops.today()<@a.period and m.archived_at is null
          and not exists(select from ops.freezes f where f.membership_id=a.membership_id and ops.today()<@f.period)),
      'expiring',(select count(*) from ops.member_summary where status='expiring'),
      'expired',(select count(*) from ops.member_summary where status='expired' and end_on>=ops.today()-30),
      'dues',(select coalesce(sum(ops.balance(id)),0) from ops.invoices where voided_at is null),
      'leads',(select count(*) from public.leads where created_at>=ops.today()::timestamp at time zone 'Asia/Kolkata'));
  else return null;
  end case;
  return out;
end$$;

-- Each subsequent migration replaces only these dispatch hooks.
create function ops.read_extra(section text, filters jsonb) returns jsonb language sql stable set search_path='' as $$select null::jsonb$$;
create function ops.write_extra(action text, payload jsonb) returns jsonb language sql set search_path='' as $$select null::jsonb$$;

create function public.operations_read(section text, filters jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare result jsonb;
begin
  if jsonb_typeof(filters)<>'object' or pg_column_size(filters)>12000 then raise invalid_parameter_value; end if;
  result:=ops.read_billing(section,filters);
  if section='today' then return result||coalesce(ops.read_extra(section,filters),'{}'); end if;
  result:=coalesce(result,ops.read_extra(section,filters));
  if result is null then raise no_data_found; end if;
  return result;
end$$;

create function public.operations_write(action text, payload jsonb, request_id uuid)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare uid uuid:=auth.uid(); replay ops.replays; operation_result jsonb;
begin
  if uid is null or not exists(select from public.profiles where id=uid and status='active') then raise insufficient_privilege; end if;
  if request_id is null or jsonb_typeof(payload)<>'object' or pg_column_size(payload)>24000 then raise invalid_parameter_value; end if;
  perform set_config('ops.audit_ip','',true);
  insert into ops.replays(actor,request_id,action,payload_hash) values(uid,request_id,action,extensions.digest(payload::text,'sha256')) on conflict do nothing;
  select * into strict replay from ops.replays r where r.actor=uid and r.request_id=operations_write.request_id for update;
  if replay.action<>action or replay.payload_hash<>extensions.digest(payload::text,'sha256') then
    raise exception using errcode='P0409',message='This request key was used for a different action.'; end if;
  if replay.result is not null then
    if ops.role() is null and action not like 'self.%' then raise insufficient_privilege; end if;
    return replay.result;
  end if;
  operation_result:=coalesce(ops.write_billing(action,payload),ops.write_extra(action,payload));
  if operation_result is null then raise no_data_found; end if;
  update ops.replays r set result=operation_result where r.actor=uid and r.request_id=operations_write.request_id;
  return operation_result;
end$$;

do $$declare rel text; begin
  for rel in select tablename from pg_tables where schemaname='ops' loop
    execute format('alter table ops.%I enable row level security',rel);
  end loop;
end$$;
revoke all on all tables in schema ops from public,anon,authenticated,service_role;
revoke all on all sequences in schema ops from public,anon,authenticated,service_role;
revoke all on all functions in schema ops from public,anon,authenticated,service_role;
revoke all on function public.operations_read(text,jsonb), public.operations_write(text,jsonb,uuid) from public,anon,authenticated,service_role;
grant execute on function public.operations_read(text,jsonb), public.operations_write(text,jsonb,uuid) to authenticated;
reset search_path;
