create table ops.products (
  id uuid primary key default gen_random_uuid(), name text not null unique check(length(trim(name)) between 2 and 80),
  category text not null check(category in ('supplements','shakes','water','merch','other')),
  price_paise bigint not null check(price_paise>0), reorder_at integer not null default 0 check(reorder_at>=0),
  tax_code text check(tax_code ~ '^[0-9]{4,8}$'), tax_bps int check(tax_bps between 0 and 10000),
  stock integer not null default 0 check(stock>=0), active boolean not null default true
);
create table ops.stock_moves (
  id uuid primary key default gen_random_uuid(), product_id uuid not null references ops.products,
  delta integer not null check(delta<>0), reason text not null, invoice_id uuid references ops.invoices,
  actor uuid not null, at timestamptz not null default now()
);
create table ops.equipment (
  id uuid primary key default gen_random_uuid(), name text not null check(length(trim(name)) between 2 and 100),
  purchased_on date, serviced_on date, next_service_on date, location text, retired_at timestamptz
);
create table ops.equipment_events (
  id uuid primary key default gen_random_uuid(), equipment_id uuid not null references ops.equipment,
  kind text not null check(kind in ('issue','service')), note text not null, day date not null default ops.today(),
  actor uuid not null, created_at timestamptz not null default now()
);
alter table ops.tasks drop constraint tasks_rule_member_id_lead_id_due_on_key;
alter table ops.tasks add constraint tasks_target_unique unique nulls not distinct (rule,member_id,lead_id,due_on,context);
create table ops.provider_orders (
  invoice_id uuid not null references ops.invoices, provider_id text primary key, amount_paise bigint not null check(amount_paise>0),
  created_at timestamptz not null default now()
);
create table ops.provider_events (
  provider_id text primary key, payment_ref text not null unique, recorded_at timestamptz not null default now(),
  invoice_id uuid not null references ops.invoices, amount_paise bigint not null check(amount_paise>0),
  state text not null check(state in ('confirmed','needs_review')), payment_id uuid references ops.payments
);

-- Always keep distinct equipment tasks on the same day.
create function ops.equipment_reminders(day date default ops.today()) returns void language plpgsql set search_path=''
as $$
declare item ops.equipment;
begin
  for item in select * from ops.equipment where retired_at is null and next_service_on<=day loop
    insert into ops.tasks(rule,due_on,available_on,context)
      values('equipment_service',item.next_service_on,day,jsonb_build_object('equipment_id',item.id,'equipment',item.name))
      on conflict(rule,member_id,lead_id,due_on,context) do nothing;
  end loop;
end$$;

-- Preserve the original target uniqueness for every member and lead rule.
create unique index tasks_person_day on ops.tasks(rule,member_id,lead_id,due_on) nulls not distinct where rule<>'equipment_service';

do $$begin if exists(select from pg_extension where extname='pg_cron') then
  execute $job$select cron.schedule('kd-operations-equipment','30 0 * * *','select ops.equipment_reminders()')$job$;
end if; end$$;

create function ops.read_inventory(section text, filters jsonb) returns jsonb language plpgsql stable set search_path=''
as $$
declare picked uuid:=nullif(filters->>'id','')::uuid; out jsonb;
begin
  case section
  when 'inventory','equipment' then perform ops.require(array['owner','manager','front_desk']);
  when 'provider_review' then perform ops.require(array['owner']);
  else return null;
  end case;
  case section
  when 'inventory' then
    select jsonb_build_object('gst_enabled',(select gst_enabled from ops.settings),'inclusive',(select inclusive from ops.settings),'products',coalesce((select jsonb_agg(to_jsonb(x) order by name) from ops.products x where active or ops.role() in ('owner','manager')),'[]'),
      'moves',coalesce((select jsonb_agg(to_jsonb(x)) from (select m.*,p.name from ops.stock_moves m join ops.products p on p.id=m.product_id
        where picked is null or m.product_id=picked order by m.at desc limit 60)x),'[]')) into out;
  when 'equipment' then
    select jsonb_build_object('equipment',coalesce((select jsonb_agg(to_jsonb(x) order by next_service_on nulls last,name) from ops.equipment x where retired_at is null),'[]'),
      'events',coalesce((select jsonb_agg(to_jsonb(x)) from (select e.*,m.name from ops.equipment_events e join ops.equipment m on m.id=e.equipment_id
        where picked is null or e.equipment_id=picked order by e.created_at desc limit 60)x),'[]')) into out;
  when 'provider_review' then
    select coalesce(jsonb_agg(to_jsonb(x)),'[]') into out from (select p.*,i.number from ops.provider_events p join ops.invoices i on i.id=p.invoice_id
      where p.state='needs_review' order by recorded_at desc limit 60)x;
  end case;
  return out;
end$$;

create function ops.write_inventory(action text, p jsonb) returns jsonb language plpgsql set search_path=''
as $$
declare uid uuid:=auth.uid(); row_id uuid:=nullif(p->>'id','')::uuid; member uuid:=nullif(p->>'member_id','')::uuid;
  item ops.products; asset ops.equipment; invoice ops.invoices; payment ops.payments; qty integer; amount bigint;
  cfg ops.settings; note text:=nullif(trim(p->>'reason'),''); old jsonb; updated jsonb; v_day date:=coalesce(nullif(p->>'day','')::date,ops.today());
begin
  case action
  when 'product.save','stock.adjust','equipment.save','equipment.service' then perform ops.require(array['owner','manager']);
  when 'product.sell','equipment.issue' then perform ops.require(array['owner','manager','front_desk']);
  else return null;
  end case;
  case action
  when 'product.save' then
    if row_id is not null then select to_jsonb(x) into strict old from ops.products x where id=row_id for update; end if;
    insert into ops.products as x(id,name,category,price_paise,reorder_at,active,tax_code,tax_bps)
      values(coalesce(row_id,gen_random_uuid()),trim(p->>'name'),p->>'category',(p->>'price_paise')::bigint,
        coalesce((p->>'reorder_at')::int,0),coalesce((p->>'active')::boolean,true),nullif(p->>'tax_code',''),(p->>'tax_bps')::int)
      on conflict(id) do update set name=excluded.name,category=excluded.category,price_paise=excluded.price_paise,
        reorder_at=excluded.reorder_at,active=excluded.active,tax_code=excluded.tax_code,tax_bps=excluded.tax_bps returning to_jsonb(x) into updated;
    perform ops.audit(action,'product',(updated->>'id')::uuid,old,updated,note);
  when 'stock.adjust','product.sell' then
    select * into strict item from ops.products where id=row_id for update;
    qty:=(p->>'quantity')::int;
    if qty=0 or qty is null or abs(qty::bigint)>100000 then raise invalid_parameter_value; end if;
    if action='product.sell' then
      if qty<0 or not item.active then raise invalid_parameter_value; end if;
      select * into strict cfg from ops.settings for share;
      if cfg.gst_enabled and (item.tax_code is null or item.tax_bps is null) then
        raise exception using errcode='P0409',message='Set the product HSN code and GST rate before selling.'; end if;
      if item.stock<qty then raise exception using errcode='P0409',message='There is insufficient stock for this sale.'; end if;
      if not exists(select from ops.members where id=member and archived_at is null) then raise no_data_found; end if;
      amount:=item.price_paise*qty;
      invoice:=ops.store_invoice(member,null,qty||' × '||item.name,amount,0,true,ops.today(),item.tax_code,item.tax_bps,null,qty);
      if (p->>'quoted_total_paise')::bigint is distinct from invoice.total_paise then raise exception using errcode='P0409',message='Review the current price before selling.'; end if;
      payment:=ops.store_payment(invoice.id,invoice.total_paise,p->>'mode',p->>'reference');
      qty:=-qty;
      note:='Sale '||invoice.number;
    elsif note is null then raise invalid_parameter_value; end if;
    if item.stock+qty<0 then raise exception using errcode='P0409',message='Stock cannot become negative.'; end if;
    update ops.products x set stock=stock+qty where id=row_id returning to_jsonb(x) into updated;
    insert into ops.stock_moves(product_id,delta,reason,invoice_id,actor) values(row_id,qty,note,invoice.id,uid);
    perform ops.audit(action,'product',row_id,to_jsonb(item),updated||jsonb_build_object('invoice_id',invoice.id,'delta',qty),note);
    updated:=updated||jsonb_build_object('invoice_id',invoice.id,'number',invoice.number);
  when 'equipment.save' then
    if row_id is not null then select to_jsonb(x) into strict old from ops.equipment x where id=row_id for update; end if;
    insert into ops.equipment as x(id,name,purchased_on,location,next_service_on)
      values(coalesce(row_id,gen_random_uuid()),trim(p->>'name'),nullif(p->>'purchased_on','')::date,p->>'location',nullif(p->>'next_service_on','')::date)
      on conflict(id) do update set name=excluded.name,purchased_on=excluded.purchased_on,location=excluded.location,next_service_on=excluded.next_service_on
      returning to_jsonb(x) into updated;
    perform ops.audit(action,'equipment',(updated->>'id')::uuid,old,updated);
  when 'equipment.issue','equipment.service' then
    if note is null then raise invalid_parameter_value; end if;
    select * into strict asset from ops.equipment where id=row_id and retired_at is null for update;
    if action='equipment.service' then
      update ops.equipment set serviced_on=v_day,next_service_on=nullif(p->>'next_service_on','')::date where id=row_id;
      update ops.tasks set status='done',done_at=now(),actor=uid,outcome='serviced'
        where rule='equipment_service' and status='open' and context->>'equipment_id'=row_id::text and due_on<=v_day;
    end if;
    insert into ops.equipment_events as x(equipment_id,kind,note,day,actor)
      values(row_id,split_part(action,'.',2),note,v_day,uid) returning to_jsonb(x) into updated;
    perform ops.audit(action,'equipment',row_id,to_jsonb(asset),updated,note);
  end case;
  return updated;
end$$;

create or replace function ops.read_extra(section text, filters jsonb) returns jsonb language sql stable set search_path='' as
$$select coalesce(ops.read_reception(section,filters),ops.read_self(section,filters),ops.read_reporting(section,filters),ops.read_inventory(section,filters))$$;
create or replace function ops.write_extra(action text, payload jsonb) returns jsonb language sql set search_path='' as
$$select coalesce(ops.write_reception(action,payload),ops.write_self(action,payload),ops.write_reporting(action,payload),ops.write_inventory(action,payload))$$;

create function public.operations_service(action text, payload jsonb) returns jsonb
language plpgsql security definer set search_path=''
as $$
declare invoice ops.invoices; pay ops.payments; provider_order ops.provider_orders; event_row ops.provider_events;
  picked uuid:=nullif(payload->>'id','')::uuid; order_key text:=payload->>'provider_id'; ref text:=payload->>'payment_ref';
  amount bigint:=nullif(payload->>'amount_paise','')::bigint; out jsonb;
begin
  case action
  when 'receipt' then
    select to_jsonb(i)-'actor'-'member_id'-'promised_by'-'voided_by'-'void_reason'
      ||jsonb_build_object('due_paise',ops.balance(i.id),'payments',coalesce((
        select jsonb_agg(jsonb_build_object('amount_paise',p.amount_paise,'mode',p.mode,'received_at',p.received_at))
          from ops.payments p where p.invoice_id=i.id and p.status='confirmed'),'[]')) into strict out
    from ops.invoices i where i.id=picked;
  when 'razorpay.order' then
    if amount<=0 or order_key !~ '^order_[A-Za-z0-9]+$' then raise invalid_parameter_value; end if;
    select * into strict invoice from ops.invoices where id=picked and voided_at is null for update;
    if amount<>ops.balance(invoice.id) then raise exception using errcode='P0409',message='The invoice balance has changed.'; end if;
    insert into ops.provider_orders(invoice_id,provider_id,amount_paise) values(picked,order_key,amount)
      on conflict on constraint provider_orders_pkey do nothing;
    out:=jsonb_build_object('id',order_key);
  when 'razorpay.capture' then
    if amount<=0 or ref !~ '^pay_[A-Za-z0-9]+$' or order_key !~ '^order_[A-Za-z0-9]+$' or payload->>'event_id' is null then raise invalid_parameter_value; end if;
    select * into strict provider_order from ops.provider_orders o where o.provider_id=order_key;
    if amount<>provider_order.amount_paise then raise invalid_parameter_value; end if;
    select * into strict invoice from ops.invoices where id=provider_order.invoice_id for update;
    select * into event_row from ops.provider_events x where x.payment_ref=ref;
    if found then return to_jsonb(event_row); end if;
    if invoice.voided_at is not null or amount>ops.balance(invoice.id) or not coalesce(payload->>'mode' in ('upi','card','bank'),false) then
      insert into ops.provider_events as x(provider_id,payment_ref,invoice_id,amount_paise,state)
        values(payload->>'event_id',ref,invoice.id,amount,'needs_review') returning to_jsonb(x) into out;
    else
      insert into ops.payments(invoice_id,member_id,amount_paise,mode,reference,actor,provider_ref)
        values(invoice.id,invoice.member_id,amount,payload->>'mode',ref,invoice.actor,ref) returning * into pay;
      insert into ops.provider_events as x(provider_id,payment_ref,invoice_id,amount_paise,state,payment_id)
        values(payload->>'event_id',ref,invoice.id,amount,'confirmed',pay.id) returning to_jsonb(x) into out;
    end if;
    perform ops.audit(action,'invoice',invoice.id,null,out);
  else raise no_data_found;
  end case;
  return out;
end$$;

-- Share only the grant appropriate to each entry point.
revoke all on function public.operations_service(text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.operations_service(text,jsonb) to service_role;

create or replace function ops.audit(action text, target text, item uuid, before_row jsonb, after_row jsonb, reason text default null)
returns void language sql set search_path=''
as $$
select private.audit((select id from public.profiles where id=auth.uid()),action,target,item,reason,
  jsonb_build_object('actor',auth.uid(),'before',case when target='member' then before_row-'health'-'signature_key' else before_row end,
    'after',case when target='member' then after_row-'health'-'signature_key' else after_row end,'ip',nullif(current_setting('ops.audit_ip',true),'')))
$$;

create function public.operations_write_attested(action text, payload jsonb, request_id uuid, context jsonb default '{}')
returns jsonb language plpgsql security definer set search_path=''
as $$
declare uid uuid:=auth.uid(); replay ops.replays; operation_result jsonb; key text;
  ip text:=left(context->>'ip',45); stamp bigint; signature text:=context->>'signature'; data text;
begin
  if uid is null or not exists(select from public.profiles where id=uid and status='active') then raise insufficient_privilege; end if;
  if request_id is null or jsonb_typeof(payload)<>'object' or pg_column_size(payload)>24000 or length(action)>80 then raise invalid_parameter_value; end if;
  perform set_config('ops.audit_ip','',true);
  if ip is not null and ip ~ '^[0-9a-fA-F:.]{2,45}$' and signature ~ '^[0-9a-f]{64}$' and context->>'time' ~ '^[0-9]{10}$'
      and to_regclass('vault.decrypted_secrets') is not null then
    stamp:=(context->>'time')::bigint;
    if abs(extract(epoch from clock_timestamp())-stamp)<=120 then
      execute 'select decrypted_secret from vault.decrypted_secrets where name = $1 limit 1' into key using 'operations_audit_signing_key';
      data:=uid::text||'|'||request_id::text||'|'||action||'|'||ip||'|'||stamp::text;
      if key is not null and extensions.hmac(signature,key,'sha256')=
         extensions.hmac(encode(extensions.hmac(data,key,'sha256'),'hex'),key,'sha256') then
        perform set_config('ops.audit_ip',ip,true);
      end if;
    end if;
  end if;
  insert into ops.replays(actor,request_id,action,payload_hash) values(uid,request_id,action,extensions.digest(payload::text,'sha256')) on conflict do nothing;
  select * into strict replay from ops.replays r where r.actor=uid and r.request_id=operations_write_attested.request_id for update;
  if replay.action<>action or replay.payload_hash<>extensions.digest(payload::text,'sha256') then
    raise exception using errcode='P0409',message='This request key was used for a different action.'; end if;
  if replay.result is not null then
    if ops.role() is null and action not like 'self.%' then raise insufficient_privilege; end if;
    if action in ('member.link_code','qr.static') then
      raise exception using errcode='P0409',message='This credential was already issued. Generate a fresh one if needed.'; end if;
    return replay.result;
  end if;
  operation_result:=coalesce(ops.write_billing(action,payload),ops.write_extra(action,payload));
  if operation_result is null then raise no_data_found; end if;
  update ops.replays r set result=case when operations_write_attested.action in ('member.link_code','qr.static')
    then operation_result-'credential'-'code'-'token' else operation_result end where r.actor=uid and r.request_id=operations_write_attested.request_id;
  return operation_result;
end$$;
create or replace function public.operations_write(action text, payload jsonb, request_id uuid)
returns jsonb language sql security definer set search_path=''
as $$select public.operations_write_attested(action,payload,request_id)$$;
revoke all on function public.operations_write_attested(text,jsonb,uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.operations_write_attested(text,jsonb,uuid,jsonb) to authenticated;

do $$declare rel text; begin
  for rel in select tablename from pg_tables where schemaname='ops' loop execute format('alter table ops.%I enable row level security',rel); end loop;
end$$;
revoke all on all tables in schema ops from public,anon,authenticated,service_role;
revoke all on all functions in schema ops from public,anon,authenticated,service_role;

-- Private images use the existing media quota, expiry queue and R2 bucket.
alter table private.media_uploads drop constraint media_uploads_purpose_check;
alter table private.media_uploads add constraint media_uploads_purpose_check check(purpose in
 ('avatar','lift_video','lift_poster','post_photo','story_photo','story_video','story_poster','ops_photo','ops_signature','ops_progress','ops_expense'));

create function public.operations_reserve_image(actor uuid, purpose_name text, target uuid, byte_count int, budget bigint)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare id uuid:=gen_random_uuid(); role_name text; object_key text;
begin
  select case when s.profile_id is null and p.role='owner' then 'owner' when s.active then s.role end into role_name
    from public.profiles p left join ops.staff s on s.profile_id=p.id where p.id=actor and p.status='active';
  if not coalesce(case
    when purpose_name in ('ops_photo','ops_signature') then role_name in ('owner','manager','front_desk') and exists(select from ops.members where ops.members.id=target and archived_at is null)
    when purpose_name='ops_expense' then role_name='owner' and exists(select from ops.expenses where ops.expenses.id=target and state<>'void')
    when purpose_name='ops_progress' then role_name in ('owner','manager','trainer') and exists(
      select from ops.measurements x join ops.members m on m.id=x.member_id where x.id=target and
      (role_name<>'trainer' or m.trainer_id=operations_reserve_image.actor or exists(select from ops.pt_packs p where p.member_id=m.id and p.trainer_id=operations_reserve_image.actor and p.valid_until>=ops.today())))
    else false end,false) then raise insufficient_privilege; end if;
  if byte_count not between 16 and 2000000 or budget not between 1 and 9500000000 then raise invalid_parameter_value; end if;
  if not private.consume_rate_limit('ops-image',actor::text,60,interval '1 day') then
    raise exception using errcode='P0429',message='Image upload limit reached.'; end if;
  perform pg_advisory_xact_lock(438116);
  if (select coalesce(sum(bytes),0) from private.media_uploads)+byte_count>budget then
    raise exception using errcode='P0429',message='Gym media space is full.'; end if;
  object_key:='members/'||id::text;
  insert into private.media_uploads(id,user_id,key,purpose,mime,bytes) values(id,actor,object_key,purpose_name,'image/webp',byte_count);
  return jsonb_build_object('id',id,'key',object_key);
end$$;

create function ops.attach_image(action text, payload jsonb) returns jsonb language plpgsql set search_path=''
as $$
declare target uuid:=(payload->>'id')::uuid; purpose_name text:=payload->>'purpose'; upload_id uuid:=(payload->>'upload_id')::uuid;
  actor uuid:=auth.uid(); member uuid; prior text; object_key text;
begin
  if action<>'image.attach' then return null; end if;
  if purpose_name in ('ops_photo','ops_signature') then
    perform ops.require(array['owner','manager','front_desk']);
    select case purpose_name when 'ops_photo' then photo_key else signature_key end into strict prior from ops.members where id=target and archived_at is null for update;
    object_key:=private.attach_upload(actor,upload_id,purpose_name);
    if purpose_name='ops_photo' then update ops.members set photo_key=object_key where id=target;
    else update ops.members set signature_key=object_key,health_signed_at=now() where id=target; end if;
  elsif purpose_name='ops_expense' then
    perform ops.require(array['owner']);
    select receipt_key into strict prior from ops.expenses where id=target and state<>'void' for update;
    object_key:=private.attach_upload(actor,upload_id,purpose_name);
    update ops.expenses set receipt_key=object_key where id=target;
  elsif purpose_name='ops_progress' then
    perform ops.require(array['owner','manager','trainer']);
    select member_id into strict member from ops.measurements where id=target and cardinality(photo_keys)<8 for update;
    if not ops.member_visible(member) then raise insufficient_privilege; end if;
    object_key:=private.attach_upload(actor,upload_id,purpose_name);
    update ops.measurements set photo_keys=array_append(photo_keys,object_key) where id=target;
  else raise insufficient_privilege;
  end if;
  perform private.queue_media(prior);
  perform ops.audit(action,purpose_name,target,jsonb_build_object('key',prior),jsonb_build_object('key',object_key));
  return jsonb_build_object('key',object_key);
end$$;

create function public.operations_image_access(object_key text) returns boolean language sql stable security definer set search_path=''
as $$
select coalesce(case a.purpose
  when 'ops_photo' then exists(select from ops.members m where m.photo_key=a.key and ops.member_visible(m.id))
  when 'ops_signature' then ops.role() in ('owner','manager','front_desk') and exists(select from ops.members where signature_key=a.key)
  when 'ops_progress' then exists(select from ops.measurements x where a.key=any(x.photo_keys) and
    (x.member_id=ops.own_member() or ops.role() in ('owner','manager','trainer') and ops.member_visible(x.member_id)))
  when 'ops_expense' then ops.role()='owner' and exists(select from ops.expenses where receipt_key=a.key)
  else false end,false)
from private.media_uploads a where a.key=object_key and a.state='attached'
$$;
revoke all on function public.operations_reserve_image(uuid,text,uuid,int,bigint),public.operations_image_access(text) from public,anon,authenticated,service_role;
grant execute on function public.operations_reserve_image(uuid,text,uuid,int,bigint) to service_role;
grant execute on function public.operations_image_access(text) to authenticated;
revoke all on function ops.attach_image(text,jsonb) from public,anon,authenticated,service_role;

create or replace function ops.write_extra(action text, payload jsonb) returns jsonb language sql set search_path='' as
$$select coalesce(ops.write_reception(action,payload),ops.write_self(action,payload),ops.write_reporting(action,payload),ops.write_inventory(action,payload),ops.attach_image(action,payload))$$;

create or replace function public.prepare_account_deletion(actor uuid) returns void language plpgsql security definer set search_path=''
as $$
declare object record;
begin
  if actor is null or exists(select 1 from public.profiles where id=actor and role='owner') then raise insufficient_privilege; end if;
  if exists(select from ops.staff where profile_id=actor and active) then
    raise exception using errcode='P0409',message='Ask the Studio owner to disable your staff access before deleting this account.';
  end if;
  update public.profiles set status='banned' where id=actor;
  for object in select key from private.media_uploads where user_id=actor and purpose not in ('ops_photo','ops_signature','ops_progress','ops_expense')
    loop perform private.queue_media(object.key); end loop;
  update public.leaderboard_revision set changed_at=clock_timestamp() where id;
end $$;
