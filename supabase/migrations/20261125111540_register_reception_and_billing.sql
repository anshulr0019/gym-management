alter table ops.settings
  add column phone text not null default '' check (length(phone) <= 30),
  add column gst_legal_name text not null default '',
  add column gst_enabled_at timestamptz,
  add column discount_max_paise bigint not null default 50000 check (discount_max_paise between 0 and 1000000000),
  add column backdate_renewals boolean not null default false,
  add column transfers_enabled boolean not null default false,
  add column freeze_min_days integer not null default 7 check (freeze_min_days between 1 and 365),
  add column grace_days integer not null default 3 check (grace_days between 0 and 7),
  add column migration_dismissed boolean not null default false;
update ops.settings set gst_enabled=false where gst_enabled;

insert into ops.plans(name,duration_unit,duration,price_paise,admission_paise,access_from,access_to,max_freezes,max_freeze_days,capacity,kind)
values
  ('Monthly','months',1,150000,50000,null,null,0,0,1,'base'),
  ('Quarterly','months',3,400000,50000,null,null,0,0,1,'base'),
  ('Half-yearly','months',6,700000,50000,null,null,1,15,1,'base'),
  ('Yearly','months',12,1200000,50000,null,null,2,30,1,'base'),
  ('Morning-only Monthly','months',1,120000,50000,'05:00','11:00',0,0,1,'base'),
  ('Couple Quarterly','months',3,750000,50000,null,null,0,0,2,'base'),
  ('Personal training add-on','months',1,300000,0,null,null,0,0,1,'addon')
on conflict(name) do nothing;

create sequence ops.opening_receipt_seq;
alter table ops.invoices
  add column opening_paid_paise bigint,
  add column opening_mode text check (opening_mode in ('cash','upi','card','bank','cheque')),
  drop constraint invoices_subtotal_paise_check,
  add constraint invoices_subtotal_valid check (subtotal_paise > 0 or opening_paid_paise is not null and subtotal_paise = 0),
  add constraint invoices_opening_valid check (
    (opening_paid_paise is null and opening_mode is null and number not like 'OB-%') or
    (opening_paid_paise between 0 and subtotal_paise and number like 'OB-%' and discount_paise=0
      and cgst_paise=0 and sgst_paise=0 and igst_paise=0 and (opening_paid_paise=0 or opening_mode is not null))
  );
create index invoices_opening_recent on ops.invoices (issued_at desc) where opening_paid_paise is not null;
revoke all on sequence ops.opening_receipt_seq from public, anon, authenticated, service_role;

create or replace function ops.balance(invoice uuid) returns bigint language sql stable set search_path=''
as $$
select case when i.voided_at is null then greatest(0,i.total_paise-coalesce(i.opening_paid_paise,0)-coalesce(
  (select sum(p.amount_paise) from ops.payments p where p.invoice_id=i.id and p.status='confirmed'),0)) else 0 end
from ops.invoices i where i.id=invoice
$$;

create function ops.snapshot_receipt_contact() returns trigger language plpgsql set search_path=''
as $$
declare cfg ops.settings;
begin
  select * into strict cfg from ops.settings;
  new.seller:=new.seller||jsonb_build_object('phone',cfg.phone);
  if nullif(new.seller->>'gstin','') is not null then
    new.seller:=new.seller||jsonb_build_object('name',coalesce(nullif(cfg.gst_legal_name,''),cfg.gym));
  else
    new.seller:=new.seller-'gstin'-'sac'-'gst_bps'-'state'-'supply_state';
  end if;
  return new;
end$$;
create trigger invoices_snapshot_contact before insert on ops.invoices
for each row execute function ops.snapshot_receipt_contact();

create function ops.save_register_entry(p jsonb) returns jsonb language plpgsql set search_path=''
as $$
declare plan ops.plans; cfg ops.settings; person ops.members; sub ops.memberships; invoice ops.invoices;
  start_day date:=(p->>'start_on')::date; finish_day date; historical_paid bigint:=coalesce((p->>'paid_paise')::bigint,0);
  historical_due bigint:=coalesce((p->>'due_paise')::bigint,0); serial text; seq bigint; mobile text:=ops.phone(p->>'phone');
begin
  perform ops.require(array['owner','manager','front_desk']);
  if start_day is null then raise invalid_parameter_value; end if;
  select * into strict plan from ops.plans where id=(p->>'plan_id')::uuid and active and kind='base' for share;
  select * into strict cfg from ops.settings;
  finish_day:=coalesce(nullif(p->>'last_day','')::date+1,ops.expiry(start_day,plan.duration,plan.duration_unit));
  if start_day>ops.today() or finish_day<=start_day then
    raise exception using errcode='P0409',message='Enter a start date on or before today and an end date on or after the start.';
  end if;
  if historical_paid not between 0 and 1000000000 or historical_due not between 0 and 1000000000
    or (historical_paid>0 and nullif(p->>'mode','') is null) then
    raise exception using errcode='P0409',message='Enter valid amounts and a payment mode when money was received.';
  end if;
  if exists(select from ops.members where phone=mobile) then
    raise exception using errcode='P0409',message='This phone number is already in the member register.';
  end if;
  begin
    select * into strict person from jsonb_populate_record(null::ops.members,ops.write_billing('member.save',
      jsonb_build_object('full_name',p->>'full_name','phone',mobile,'gender',nullif(p->>'gender',''),
        'source','register','notes',p->>'notes','email',p->>'email','goal',p->>'goal','joined_on',coalesce(nullif(p->>'joined_on','')::date,start_day))));
  exception when unique_violation then
    raise exception using errcode='P0409',message='This phone number is already in the member register.';
  end;
  insert into ops.memberships(member_id,plan_id,plan_name,start_on,end_on,price_paise,actor,
    access_from,access_to,max_freezes,max_freeze_days,kind)
  values(person.id,plan.id,plan.name,start_day,finish_day,historical_paid+historical_due,auth.uid(),
    plan.access_from,plan.access_to,plan.max_freezes,plan.max_freeze_days,'base') returning * into sub;
  insert into ops.access(membership_id,member_id,period,kind)
  values(sub.id,person.id,daterange(start_day,finish_day,'[)'),'base');
  seq:=nextval('ops.opening_receipt_seq');
  serial:='OB-'||lpad(seq::text,greatest(4,length(seq::text)),'0');
  insert into ops.invoices(number,fy,member_id,membership_id,issued_on,actor,who,seller,item,subtotal_paise,discount_paise,
    taxable_paise,cgst_paise,sgst_paise,igst_paise,promised_by,opening_paid_paise,opening_mode)
  values(serial,extract(year from start_day)::int-case when extract(month from start_day)<4 then 1 else 0 end,
    person.id,sub.id,start_day,auth.uid(),person.full_name,jsonb_build_object('name',cfg.gym,'address',cfg.address),
    plan.name,historical_paid+historical_due,0,historical_paid+historical_due,0,0,0,
    case when historical_due>0 then ops.today() end,historical_paid,nullif(p->>'mode','')) returning * into invoice;
  perform ops.audit('membership.register','membership',sub.id,null,to_jsonb(sub));
  perform ops.audit('invoice.opening','invoice',invoice.id,null,to_jsonb(invoice));
  return jsonb_build_object('id',invoice.id,'number',invoice.number,'member_id',person.id,
    'start_on',sub.start_on,'end_on',sub.end_on-1,'due_paise',historical_due);
end$$;

create function ops.received(invoice uuid) returns bigint language sql stable set search_path=''
as $$
select coalesce(i.opening_paid_paise,0)+coalesce((select sum(p.amount_paise) from ops.payments p
  where p.invoice_id=i.id and p.status='confirmed'),0)
from ops.invoices i where i.id=invoice
$$;
create or replace function ops.quote(payload jsonb) returns jsonb language plpgsql stable set search_path=''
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
  if p.kind='base' and action='renew' and prev.id is not null then
    from_day:=case when prev.end_on>=ops.today() or cfg.backdate_renewals then prev.end_on else ops.today() end;
  end if;
  if action='change' then
    if p.kind<>'base' or prev.member_id is distinct from m.id or prev.start_on>=ops.today() or prev.end_on<=ops.today() then
      raise exception using errcode='P0409',message='Select an active base membership that started before today.'; end if;
    from_day:=ops.today();
    remaining_days:=prev.end_on-from_day;
    term_days:=prev.end_on-prev.start_on;
    select least(greatest(prev.price_paise-prev.discount_paise,0),greatest(coalesce(sum(ops.received(i.id)),0),0))
      into credit_basis from ops.invoices i where i.membership_id=prev.id and i.voided_at is null;
    credit:=least(p.price_paise,round(credit_basis::numeric*remaining_days/term_days));
  end if;
  until_day:=ops.expiry(from_day,p.duration,p.duration_unit);
  admission:=case when p.kind='base' and not exists(
    select from ops.access a where a.member_id=m.id and a.kind='base'
  ) and not coalesce((payload->>'waive_admission')::boolean,false) then p.admission_paise else 0 end;
  gross:=p.price_paise+admission;
  off:=coalesce((payload->>'discount_paise')::bigint,round(gross::numeric*coalesce((payload->>'discount_bps')::int,0)/10000));
  if off<0 or off+credit>gross then raise exception using errcode='P0409',message='Discount and credit cannot exceed the price.'; end if;
  base:=gross-off-credit;
  if cfg.gst_enabled and p.gst_applicable and not cfg.inclusive then tax:=round(base::numeric*coalesce(p.tax_bps,cfg.gst_bps)/10000); end if;
  return jsonb_build_object('plan',p.name,'member',m.full_name,'start_on',from_day,'end_on',until_day,'subtotal_paise',gross,
    'admission_paise',admission,'discount_paise',off,'credit_paise',credit,'credit_basis_paise',credit_basis,'remaining_days',remaining_days,'term_days',term_days,'total_paise',base+tax,'previous_id',prev.id);
end$$;

create or replace function ops.write_billing(action text, p jsonb) returns jsonb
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
      source=case when x.source='register' then x.source else coalesce(p->>'source',x.source) end, notes=coalesce(p->>'notes',x.notes),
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
      phone=coalesce(trim(p->>'phone'),s.phone), gst_legal_name=coalesce(trim(p->>'gst_legal_name'),s.gst_legal_name),
      state=coalesce(trim(p->>'state'),s.state), gstin=upper(coalesce(trim(p->>'gstin'),s.gstin)), sac=coalesce(trim(p->>'sac'),s.sac),
      gst_enabled_at=case when coalesce((p->>'gst_enabled')::boolean,s.gst_enabled) and not s.gst_enabled then now()
        when not coalesce((p->>'gst_enabled')::boolean,s.gst_enabled) then null else s.gst_enabled_at end,
      discount_max_paise=coalesce((p->>'discount_max_paise')::bigint,s.discount_max_paise),
      backdate_renewals=coalesce((p->>'backdate_renewals')::boolean,s.backdate_renewals),
      transfers_enabled=coalesce((p->>'transfers_enabled')::boolean,s.transfers_enabled),
      grace_days=coalesce((p->>'grace_days')::int,s.grace_days),
      freeze_min_days=coalesce((p->>'freeze_min_days')::int,s.freeze_min_days),
      gst_enabled=coalesce((p->>'gst_enabled')::boolean,s.gst_enabled), gst_bps=coalesce((p->>'gst_bps')::int,s.gst_bps),
      inclusive=coalesce((p->>'inclusive')::boolean,s.inclusive), upi=coalesce(lower(trim(p->>'upi')),s.upi),
      opening_paise=coalesce((p->>'opening_paise')::bigint,s.opening_paise), discount_bps=coalesce((p->>'discount_bps')::int,s.discount_bps),
      gate_community=coalesce((p->>'gate_community')::boolean,s.gate_community) returning to_jsonb(s) into updated;
    if (updated->>'gst_enabled')::boolean and (updated->>'gstin' !~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'
      or updated->>'state'='' or updated->>'gst_legal_name'='' or updated->>'sac' !~ '^[0-9]{6}$' or not (p ? 'gst_bps' or (old->>'gst_enabled')::boolean)) then
      raise exception using errcode='P0409',message='Enter the registered legal name, a valid GSTIN, state, six-digit SAC and GST rate.'; end if;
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
    if staff_role='front_desk' and discount>least(cfg.discount_max_paise,round(gross::numeric*cfg.discount_bps/10000)) then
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
    select * into strict cfg from ops.settings for share;
    select * into strict sub from ops.memberships where id=row_id and cancelled_at is null for update;
    start_day:=(p->>'start_on')::date; end_day:=(p->>'end_on')::date; size:=end_day-start_day;
    if note is null or start_day is null or end_day is null or start_day<greatest(sub.start_on,ops.today()) or end_day>sub.end_on or size<1 then
      raise exception using errcode='P0409',message='Choose dates within the current membership and enter a reason.'; end if;
    if not (staff_role='owner' and coalesce((p->>'override')::boolean,false)) and size<cfg.freeze_min_days then
      raise exception using errcode='P0409',message='Choose at least '||cfg.freeze_min_days||' days for a freeze.'; end if;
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
    if not (select transfers_enabled from ops.settings for share) then
      raise exception using errcode='P0409',message='Enable membership transfers in Settings first.';
    end if;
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

create or replace function ops.read_billing(section text, filters jsonb) returns jsonb language plpgsql stable set search_path=''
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
      select s.*,m.source from ops.member_summary s join ops.members m on m.id=s.id where (staff_role<>'trainer' or ops.member_visible(s.id))
        and (state is null or s.status=state or (state='dues' and staff_role<>'trainer' and s.due_paise>0))
        and (filters->>'trainer' is null or s.trainer_id=nullif(filters->>'trainer','')::uuid)
        and (filters->>'plan' is null or s.plan_id=nullif(filters->>'plan','')::uuid)
        and (filters->>'source' is null or m.source=filters->>'source')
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
    perform ops.require(array['owner','manager','front_desk']); select jsonb_build_object('upi',upi,'gym',gym,'transfers_enabled',transfers_enabled,'freeze_min_days',freeze_min_days) into out from ops.settings;
  when 'audit' then
    perform ops.require(array['owner']);
    select coalesce(jsonb_agg(to_jsonb(x)),'[]') into out from (select * from public.audit_log
      where (selected is null or target_id=selected or actor_id=selected) and (q='' or strpos(lower(action),lower(q))>0)
      order by created_at desc,id limit lim offset skip)x;
  when 'today' then
    perform ops.require(array['owner','manager','front_desk']);
    out:=jsonb_build_object('date',ops.today(),'migration_dismissed',(select migration_dismissed from ops.settings),'collection',coalesce((select jsonb_object_agg(x.mode,x.amount) from (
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

create or replace function ops.report(kind text, lo date, hi date) returns jsonb language plpgsql stable set search_path=''
as $$
declare out jsonb;
begin
  perform ops.require(array['owner','manager']);
  if hi<lo or hi-lo>366 then raise exception using errcode='P0409',message='Choose a date range up to one year.'; end if;
  case kind
  when 'revenue' then
    select jsonb_build_object('months',coalesce((select jsonb_agg(to_jsonb(x)) from (
      select d::date as month,coalesce((select sum(p.amount_paise) from ops.payments p where p.status='confirmed'
        and (p.received_at at time zone 'Asia/Kolkata')::date between greatest(lo,d::date) and least(hi,(d+interval '1 month -1 day')::date)),0) collected_paise,
        coalesce((select sum(i.total_paise) from ops.invoices i where i.voided_at is null and i.opening_paid_paise is null
        and i.issued_on between greatest(lo,d::date) and least(hi,(d+interval '1 month -1 day')::date)),0) invoiced_paise,
        coalesce((select sum(ops.balance(i.id)) from ops.invoices i where i.voided_at is null
        and i.issued_on between greatest(lo,d::date) and least(hi,(d+interval '1 month -1 day')::date)),0) dues_paise
      from generate_series(date_trunc('month',lo::timestamp),date_trunc('month',hi::timestamp),interval '1 month') d)x),'[]'),
      'opening',coalesce((select jsonb_agg(to_jsonb(x)) from (
        select date_trunc('month',i.issued_on::timestamp)::date as month,count(*) register_openings,
          sum(i.opening_paid_paise) historically_paid_paise,sum(ops.balance(i.id)) due_paise
        from ops.invoices i where i.opening_paid_paise is not null and i.voided_at is null and i.issued_on between lo and hi
        group by 1 order by 1
      )x),'[]'),
      'breakdown',coalesce((select jsonb_agg(to_jsonb(x)) from (select p.mode,coalesce(s.display_name,'Former staff') staff,i.item,
        sum(p.amount_paise) collected_paise,count(*) payments from ops.payments p join ops.invoices i on i.id=p.invoice_id
        left join public.profiles s on s.id=p.actor where p.status='confirmed' and (p.received_at at time zone 'Asia/Kolkata')::date between lo and hi
        group by p.mode,s.display_name,i.item order by collected_paise desc)x),'[]')) into out;
  when 'membership' then
    select jsonb_build_object('months',coalesce((select jsonb_agg(to_jsonb(x)) from (
      select d::date as month,
        (select count(distinct a.member_id) from ops.access a where a.kind='base' and a.enabled and least(hi,(d+interval '1 month -1 day')::date)<@a.period) active_members,
        (select count(*) from ops.memberships m where m.kind='base' and m.previous_id is null and not exists(select from ops.invoices i where i.membership_id=m.id and i.opening_paid_paise is not null) and m.start_on between greatest(lo,d::date) and least(hi,(d+interval '1 month -1 day')::date)) new_memberships,
        (select count(*) from ops.invoices i where i.opening_paid_paise is not null and i.voided_at is null
          and i.issued_on between greatest(lo,d::date) and least(hi,(d+interval '1 month -1 day')::date)) register_openings,
        (select count(*) from ops.memberships m where m.kind='base' and m.previous_id is not null and m.start_on between greatest(lo,d::date) and least(hi,(d+interval '1 month -1 day')::date)) renewals,
        (select count(*) from ops.freezes f where lower(f.period) between greatest(lo,d::date) and least(hi,(d+interval '1 month -1 day')::date)) freezes
      from generate_series(date_trunc('month',lo::timestamp),date_trunc('month',hi::timestamp),interval '1 month')d)x),'[]'),
      'renewal',(select to_jsonb(x) from (
        select count(*) expiries,count(*) filter(where exists(select from ops.memberships n where n.previous_id=m.id
          and n.cancelled_at is null and n.start_on between m.end_on and m.end_on+15)) renewed,
          count(*) filter(where not exists(select from ops.memberships n where n.previous_id=m.id and n.cancelled_at is null
            and n.start_on between m.end_on and m.end_on+15) and m.end_on+15<=ops.today()) churned
        from ops.memberships m where m.kind='base' and m.cancelled_at is null and m.end_on-1 between lo and hi)x),
      'average_lifetime_days',(select round(avg(life)) from (select max(end_on)-min(start_on) life from ops.memberships
        where ops.memberships.kind='base' and start_on<=hi and end_on>=lo group by member_id)x)) into out;
  when 'leads' then
    select jsonb_build_object('conversion',coalesce((select jsonb_agg(to_jsonb(x)) from (select l.source,coalesce(p.display_name,'Unassigned') staff,count(*) enquiries,
      count(*) filter(where stage='joined') joined,count(*) filter(where stage='lost') lost from public.leads l left join public.profiles p on p.id=l.assigned_to
      where (l.created_at at time zone 'Asia/Kolkata')::date between lo and hi group by l.source,p.display_name order by count(*) desc)x),'[]'),
      'lost_reasons',coalesce((select jsonb_agg(to_jsonb(x)) from (select lost_reason,count(*) total from public.leads where stage='lost' and
      (created_at at time zone 'Asia/Kolkata')::date between lo and hi group by lost_reason order by count(*) desc)x),'[]')) into out;
  when 'attendance' then
    select jsonb_build_object('heatmap',coalesce((select jsonb_agg(to_jsonb(x)) from (select extract(isodow from arrived_at at time zone 'Asia/Kolkata') weekday,
      extract(hour from arrived_at at time zone 'Asia/Kolkata') as hour,count(*) visits from ops.attendance
      where (arrived_at at time zone 'Asia/Kolkata')::date between lo and hi group by 1,2 order by 1,2)x),'[]'),
      'daily',coalesce((select jsonb_agg(to_jsonb(x)) from (select (arrived_at at time zone 'Asia/Kolkata')::date as day,count(*) visits,count(distinct member_id) members
      from ops.attendance where (arrived_at at time zone 'Asia/Kolkata')::date between lo and hi group by 1 order by 1)x),'[]'),
      'weekly',coalesce((select jsonb_agg(to_jsonb(x)) from (select date_trunc('week',arrived_at at time zone 'Asia/Kolkata')::date as week,
        count(*) visits,round(count(*)::numeric/greatest(count(distinct member_id),1),2) visits_per_attendee from ops.attendance
        where (arrived_at at time zone 'Asia/Kolkata')::date between lo and hi group by 1 order by 1)x),'[]'),
      'inactive',coalesce((select jsonb_agg(to_jsonb(x)) from (select s.member_code,s.full_name,
        coalesce((select (max(a.arrived_at) at time zone 'Asia/Kolkata')::date from ops.attendance a where a.member_id=s.id and a.arrived_at<(hi+1)::timestamp at time zone 'Asia/Kolkata'),s.joined_on) last_visit
        from ops.member_summary s where s.status in ('active','expiring') order by last_visit,s.full_name limit 5000)x where x.last_visit<=hi-7),'[]')) into out;
  when 'trainers' then
    select jsonb_build_object('trainers',coalesce((select jsonb_agg(to_jsonb(x)) from (select p.display_name trainer,
      coalesce((select sum(t.amount_paise) from ops.pt_packs k join ops.payments t on k.invoice_id=t.invoice_id
        where k.trainer_id=s.profile_id and t.status='confirmed' and (t.received_at at time zone 'Asia/Kolkata')::date between lo and hi),0) collected_paise,
      (select count(*) from ops.pt_sessions t where t.trainer_id=s.profile_id and t.status='done'
        and (t.starts_at at time zone 'Asia/Kolkata')::date between lo and hi) sessions_delivered,
      coalesce((select sum(t.commission_paise) from ops.pt_sessions t where t.trainer_id=s.profile_id and t.status='done'
        and (t.starts_at at time zone 'Asia/Kolkata')::date between lo and hi),0) commission_paise
      from ops.staff s join public.profiles p on p.id=s.profile_id where s.role='trainer')x),'[]')) into out;
  when 'gst' then
    if not (select gst_enabled from ops.settings) then raise insufficient_privilege; end if;
    select jsonb_build_object('gst',coalesce((select jsonb_agg(to_jsonb(x)) from (
      select date_trunc('month',issued_on::timestamp)::date as month,seller->>'sac' sac,seller->>'gst_bps' rate_bps,
      sum(taxable_paise) taxable_paise,sum(cgst_paise) cgst_paise,sum(sgst_paise) sgst_paise,sum(igst_paise) igst_paise
      from ops.invoices where voided_at is null and (seller->>'gst_bps')::int>0 and issued_on between lo and hi group by 1,2,3 order by 1,2)x),'[]')) into out;
  when 'profit' then
    perform ops.require(array['owner']);
    select jsonb_build_object('months',coalesce((select jsonb_agg(to_jsonb(x)||jsonb_build_object('net_paise',x.collected_paise-x.spent_paise)) from (
      select d::date as month,coalesce((select sum(amount_paise) from ops.payments where status='confirmed'
        and (received_at at time zone 'Asia/Kolkata')::date between greatest(lo,d::date) and least(hi,(d+interval '1 month -1 day')::date)),0) collected_paise,
        coalesce((select sum(amount_paise) from ops.expenses where day between greatest(lo,d::date) and least(hi,(d+interval '1 month -1 day')::date)
        and state='recorded'),0) spent_paise from generate_series(date_trunc('month',lo::timestamp),date_trunc('month',hi::timestamp),interval '1 month')d)x),'[]'),
      'categories',coalesce((select jsonb_agg(to_jsonb(x)) from (select date_trunc('month',day::timestamp)::date as month,category,sum(amount_paise) spent_paise
        from ops.expenses where day between lo and hi and state='recorded' group by 1,2 order by 1,3 desc)x),'[]')) into out;
  else raise invalid_parameter_value;
  end case;
  return out;
end$$;

-- Reception runs under a staff session.
create table ops.reception_key (
  singleton boolean primary key default true check(singleton),
  secret bytea not null default extensions.gen_random_bytes(32)
);
insert into ops.reception_key default values;
create table ops.reception_use (
  member_id uuid not null references ops.members, signature bytea not null, expires_at timestamptz not null,
  primary key(member_id,signature)
);
create index reception_use_expiry on ops.reception_use(expires_at);
alter table ops.reception_key enable row level security;
alter table ops.reception_use enable row level security;
revoke all on ops.reception_key,ops.reception_use from public,anon,authenticated,service_role;

create table public.reception_events (
  id uuid primary key default gen_random_uuid(),
  occurred_at timestamptz not null default clock_timestamp(),
  result jsonb not null check(jsonb_typeof(result)='object')
);
create index reception_events_recent on public.reception_events(occurred_at desc);
alter table public.reception_events enable row level security;
revoke all on public.reception_events from public, anon, authenticated;
grant select on public.reception_events to authenticated;
create policy reception_staff_read on public.reception_events for select to authenticated
  using ((select public.operations_role()) in ('owner','manager','front_desk'));

do $$begin
  if exists(select from pg_publication where pubname='supabase_realtime' and not puballtables) then
    alter publication supabase_realtime add table public.reception_events;
  end if;
end$$;

create function ops.reception_qr() returns jsonb language plpgsql set search_path=''
as $$
declare issued bigint:=floor(extract(epoch from clock_timestamp())); token text; key bytea;
begin
  perform ops.require(array['owner','manager','front_desk']);
  select secret into strict key from ops.reception_key;
  token:='kd2.'||issued||'.'||encode(extensions.gen_random_bytes(8),'hex');
  return jsonb_build_object('token',token||'.'||encode(extensions.hmac(convert_to(token,'UTF8'),key,'sha256'),'hex'),
    'rotate_at',(issued+30)*1000,'expires_at',(issued+45)*1000);
end$$;

create function ops.reception_signature(candidate text) returns bytea language plpgsql stable set search_path=''
as $$
declare pieces text[]:=string_to_array(candidate,'.'); key bytea; signed bytea; stamp bigint;
begin
  if candidate is null or candidate !~ '^kd2\.[0-9]{10}\.[0-9a-f]{16}\.[0-9a-f]{64}$' then return null; end if;
  stamp:=pieces[2]::bigint;
  if extract(epoch from statement_timestamp()) not between stamp and stamp+45 then return null; end if;
  select secret into strict key from ops.reception_key;
  signed:=extensions.hmac(convert_to(pieces[1]||'.'||pieces[2]||'.'||pieces[3],'UTF8'),key,'sha256');
  if extensions.hmac(signed,key,'sha256')<>extensions.hmac(decode(pieces[4],'hex'),key,'sha256') then return null; end if;
  return signed;
end$$;

create function ops.arrive(member uuid, source_name text, note text, arrived timestamptz) returns jsonb
language plpgsql set search_path=''
as $$
declare person ops.members; sub ops.memberships; att ops.attendance; local_day date:=(arrived at time zone 'Asia/Kolkata')::date;
  local_time time:=(arrived at time zone 'Asia/Kolkata')::time; block text; message text; status text:='ok';
  response jsonb; event_id uuid; days_left int; expired_days int:=0; grace int; due bigint;
begin
  select * into strict person from ops.members where id=member;
  perform pg_advisory_xact_lock(hashtextextended('kd-check-in:'||member::text,0));
  select x.* into sub from ops.access a join ops.memberships x on x.id=a.membership_id
    where a.member_id=member and a.enabled and a.kind='base' and lower(a.period)<=local_day
    order by upper(a.period) desc limit 1;
  select grace_days into strict grace from ops.settings;
  days_left:=greatest(0,sub.end_on-local_day-1);
  expired_days:=case when sub.end_on<=local_day then local_day-sub.end_on+1 else 0 end;
  select coalesce(sum(ops.balance(i.id)),0) into due from ops.invoices i where i.member_id=member and i.voided_at is null;
  if person.archived_at is not null or sub.id is null or expired_days>grace then block:='Membership expired — please see the desk.';
  elsif exists(select from ops.freezes f where f.membership_id=sub.id and local_day<@f.period) then block:='Membership is frozen — please see the desk.';
  elsif sub.access_from is not null and not (case when sub.access_from<sub.access_to then local_time>=sub.access_from and local_time<sub.access_to
    else local_time>=sub.access_from or local_time<sub.access_to end) then block:='Outside your plan hours — please see the desk.';
  end if;
  if block is not null and note is null then
    status:='blocked'; message:=block;
  else
    select * into att from ops.attendance where member_id=member and arrived_at>arrived-interval '2 hours'
      and arrived_at<arrived+interval '2 hours' order by arrived_at desc limit 1;
    if att.id is not null then return jsonb_build_object('state','duplicate','message','Already checked in.','name',person.full_name,'id',att.id); end if;
    insert into ops.attendance(member_id,checked_by,source,override_reason,arrived_at)
      values(member,case when source_name='reception' then null else auth.uid() end,source_name,note,arrived) returning * into att;
    if note is not null or arrived<statement_timestamp()-interval '2 minutes' then
      perform ops.audit(case when note is null then 'attendance.backfill' else 'attendance.override' end,'attendance',att.id,null,to_jsonb(att),note);
    end if;
    if block is not null then status:='warning'; message:='Staff override recorded.';
    elsif expired_days>0 then status:='warning'; message:='Expired '||expired_days||case when expired_days=1 then ' day' else ' days' end||' ago — please renew.';
    elsif days_left<=7 then status:='warning'; message:='Membership expires soon — '||days_left||' days left.';
    elsif due>0 then status:='warning'; message:='Balance due — please see the desk.';
    else message:='Welcome, '||split_part(person.full_name,' ',1)||' — '||days_left||' days left.'; end if;
  end if;
  response:=jsonb_build_object('id',att.id,'name',person.full_name,'photo',person.photo_key,'days_left',days_left,
    'state',status,'due_paise',due,'message',message);
  insert into public.reception_events(result) values(response) returning id into event_id;
  return response||jsonb_build_object('event_id',event_id);
end$$;

create or replace function ops.scan(member uuid, source_name text, note text default null) returns jsonb
language sql set search_path=''
as $$select ops.arrive(member,source_name,note,statement_timestamp())$$;

create function ops.read_register_reception(section text, filters jsonb) returns jsonb language plpgsql stable set search_path=''
as $$
declare q text:=trim(coalesce(filters->>'q','')); cursor_time timestamptz:=coalesce(nullif(filters->>'since','')::timestamptz,statement_timestamp()-interval '30 seconds');
begin
  case section
  when 'billing_flags' then
    perform ops.require(array['owner','manager']);
    return (select jsonb_build_object('gst_enabled',gst_enabled) from ops.settings);
  when 'register_entries' then
    perform ops.require(array['owner','manager','front_desk']);
    return coalesce((select jsonb_agg(to_jsonb(x) order by x.issued_at desc) from (
      select i.id,i.number,i.member_id,m.full_name,m.phone,m.gender,i.item,s.start_on,s.end_on-1 last_day,
        i.opening_paid_paise,ops.balance(i.id) due_paise,i.opening_mode,m.notes,i.issued_at
      from ops.invoices i join ops.members m on m.id=i.member_id join ops.memberships s on s.id=i.membership_id
      where i.opening_paid_paise is not null order by i.issued_at desc,i.id
      limit 30 offset least(5000,greatest(0,coalesce((filters->>'offset')::int,0)))
    ) x),'[]');
  when 'register_phone' then
    perform ops.require(array['owner','manager','front_desk']);
    return jsonb_build_object('duplicate',exists(select from ops.members where phone=ops.phone(q)));
  when 'reception_search' then
    perform ops.require(array['owner','manager','front_desk']);
    if length(q)<2 or length(q)>100 then return '[]'; end if;
    return coalesce((select jsonb_agg(to_jsonb(x)) from (
      select id,full_name,member_code,photo_key,right(phone,4) last_four from ops.members where archived_at is null and
      ((q ~ '^[0-9]{4}$' and right(phone,4)=q) or (q !~ '^[0-9]+$' and strpos(lower(full_name),lower(q))>0))
      order by full_name,id limit 10) x),'[]');
  when 'reception_events' then
    perform ops.require(array['owner','manager','front_desk']);
    return coalesce((select jsonb_agg(to_jsonb(x) order by x.occurred_at) from (
      select id,occurred_at,result from public.reception_events
      where occurred_at>=greatest(cursor_time,statement_timestamp()-interval '1 day')
        and (not coalesce((filters->>'blocked')::boolean,false) or result->>'state'='blocked')
      order by occurred_at desc limit 30
    ) x),'[]');
  else return null;
  end case;
end$$;

create function ops.import_register(p jsonb) returns jsonb language plpgsql set search_path=''
as $$
declare entry jsonb; normalized text; seen text[]:='{}'; line int:=0; accepted int:=0;
  problems jsonb:='[]'; plan_id uuid; dry_run boolean:=coalesce((p->>'dry_run')::boolean,false); message text;
begin
  perform ops.require(array['owner','manager']);
  if jsonb_typeof(p->'rows') is distinct from 'array' or jsonb_array_length(p->'rows') not between 1 and 75 then
    raise invalid_parameter_value;
  end if;
  for entry in select value from jsonb_array_elements(p->'rows') loop
    line:=line+1;
    begin
      normalized:=ops.phone(entry->>'phone');
      if normalized=any(seen) then raise unique_violation; end if;
      if nullif(trim(entry->>'plan'),'') is not null then
        select id into strict plan_id from ops.plans where lower(name)=lower(trim(entry->>'plan')) and active and kind='base';
        perform ops.save_register_entry((entry-'id')||jsonb_build_object('plan_id',plan_id,'start_on',
          coalesce(nullif(entry->>'start_on',''),nullif(entry->>'joined_on',''),ops.today()::text),'last_day',entry->>'end_on'));
      else
        if coalesce((entry->>'paid_paise')::bigint,0)>0 or coalesce((entry->>'due_paise')::bigint,0)>0 then
          raise exception using errcode='P0409',message='Select a plan for rows with a payment or dues.';
        end if;
        perform ops.write_billing('member.save',(entry-'id')||jsonb_build_object('source','register'));
      end if;
      accepted:=accepted+1;
      seen:=array_append(seen,normalized);
      if dry_run then raise exception using errcode='P0400',message='dry run'; end if;
    exception
      when sqlstate 'P0400' then null;
      when unique_violation then problems:=problems||jsonb_build_array(jsonb_build_object('row',line,'error','Duplicate mobile number.'));
      when no_data_found then problems:=problems||jsonb_build_array(jsonb_build_object('row',line,'error','Plan name was not found.'));
      when sqlstate 'P0409' then
        get stacked diagnostics message=message_text;
        problems:=problems||jsonb_build_array(jsonb_build_object('row',line,'error',message));
      when check_violation or data_exception or not_null_violation then
        problems:=problems||jsonb_build_array(jsonb_build_object('row',line,'error','Check the name, dates and amounts.'));
    end;
  end loop;
  return jsonb_build_object('accepted',accepted,'errors',problems,'dry_run',dry_run);
end$$;

create function ops.write_register_reception(action text, p jsonb) returns jsonb language plpgsql set search_path=''
as $$
declare member uuid; signed bytea; candidate text:=p->>'token'; arrived timestamptz; reason text:=nullif(trim(p->>'reason'),'');
  requested ops.member_requests; freeze_start date; freeze_end date; sub_id uuid;
begin
  case action
  when 'register.save' then return ops.save_register_entry(p);
  when 'import.members' then return ops.import_register(p);
  when 'register.dismiss' then
    perform ops.require(array['owner','manager']);
    update ops.settings set migration_dismissed=true;
    perform ops.audit(action,'settings',null,null,'{"migration_dismissed":true}');
    return '{"dismissed":true}';
  when 'self.request' then
    if p->>'kind' is distinct from 'freeze' then return null; end if;
    member:=ops.own_member();
    if member is null then raise insufficient_privilege; end if;
    freeze_start:=nullif(p->>'start_on','')::date;
    freeze_end:=nullif(p->>'end_on','')::date;
    select s.membership_id into sub_id from ops.member_summary s join ops.memberships m on m.id=s.membership_id
      where s.id=member and m.member_id=member and s.status in ('active','expiring') and m.max_freezes>0;
    if sub_id is null then raise exception using errcode='P0409',message='This plan has no standard freeze allowance. Ask reception for an exception.'; end if;
    if freeze_start is null or freeze_end is null or freeze_start<ops.today() or reason is null
      or freeze_end-freeze_start<(select freeze_min_days from ops.settings) then
      raise exception using errcode='P0409',message='Enter future dates that meet the minimum freeze length and add a reason.';
    end if;
    insert into ops.member_requests(member_id,kind,details) values(member,'freeze',jsonb_build_object(
      'id',sub_id,'start_on',freeze_start,'end_on',freeze_end,'reason',reason)) returning * into requested;
    perform ops.audit(action,'member_request',requested.id,null,to_jsonb(requested));
    return to_jsonb(requested);
  when 'self.reception' then
    member:=ops.own_member();
    if member is null then return jsonb_build_object('state','unlinked','message','Link your gym membership at reception first.'); end if;
    signed:=ops.reception_signature(candidate);
    if signed is null then return jsonb_build_object('state','stale','message','That QR code expired. Scan the current code at reception.'); end if;
    insert into ops.reception_use(member_id,signature,expires_at) values(member,signed,statement_timestamp()+interval '45 seconds')
      on conflict do nothing;
    if not found then return jsonb_build_object('state','duplicate','message','You already used that QR code.'); end if;
    return ops.arrive(member,'reception',null,statement_timestamp())-'photo';
  when 'reception.manual','reception.card','attendance.check' then
    perform ops.require(array['owner','manager','front_desk']);
    if action='reception.card' then
      if candidate ~ '^kd1s\.[0-9a-f]{64}$' then member:=ops.qr_member(candidate); end if;
      if member is null then return jsonb_build_object('state','blocked','message','This member card is invalid or was revoked.'); end if;
    else member:=nullif(p->>'id','')::uuid; end if;
    if member is null then raise invalid_parameter_value; end if;
    arrived:=coalesce(nullif(p->>'arrived_at','')::timestamptz,statement_timestamp());
    if arrived>statement_timestamp()+interval '15 seconds' then
      raise exception using errcode='P0409',message='Choose a check-in time at or before now.';
    end if;
    return ops.arrive(member,'manual',case when action='attendance.check' then reason end,arrived);
  else return null;
  end case;
end$$;

create or replace function ops.read_extra(section text, filters jsonb) returns jsonb language sql stable set search_path=''
as $$select coalesce(ops.read_register_reception(section,filters),ops.read_reception(section,filters),ops.read_self(section,filters),ops.read_reporting(section,filters),ops.read_inventory(section,filters))$$;
create or replace function ops.write_extra(action text, payload jsonb) returns jsonb language sql set search_path=''
as $$select coalesce(ops.write_register_reception(action,payload),ops.write_reception(action,payload),ops.write_self(action,payload),ops.write_reporting(action,payload),ops.write_inventory(action,payload),ops.attach_image(action,payload))$$;

revoke all on all functions in schema ops from public,anon,authenticated,service_role;

create function public.operations_reception_qr() returns jsonb language sql security definer set search_path=''
as $$select ops.reception_qr()$$;
revoke all on function public.operations_reception_qr() from public,anon,authenticated,service_role;
grant execute on function public.operations_reception_qr() to authenticated;
