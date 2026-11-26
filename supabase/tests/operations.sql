begin;
select '1..1';
insert into auth.users (id,email) values
 ('fa100000-0000-4000-8000-000000000001','ops-owner@fixture.invalid'),
 ('fa100000-0000-4000-8000-000000000002','ops-front@fixture.invalid'),
 ('fa100000-0000-4000-8000-000000000003','ops-coach@fixture.invalid'),
 ('fa100000-0000-4000-8000-000000000004','ops-member@fixture.invalid'),
 ('fa100000-0000-4000-8000-000000000005','ops-manager@fixture.invalid');
insert into public.profiles (id,handle,display_name,division,bodyweight_kg,role)
select id,'ops_fixture_'||right(id::text,1),'Ops fixture '||right(id::text,1),'open',75,
 case when right(id::text,1)='1' then 'owner' else 'member' end::public.member_role
from auth.users where id::text like 'fa100000-%';
insert into ops.staff(profile_id,role)
values ('fa100000-0000-4000-8000-000000000002','front_desk'),
 ('fa100000-0000-4000-8000-000000000003','trainer'),
 ('fa100000-0000-4000-8000-000000000005','manager');
insert into ops.members(id,member_code,full_name,phone,profile_id,trainer_id,joined_on)
values
 ('fa200000-0000-4000-8000-000000000001','TEST-ONE','Assigned Member','+919879111001','fa100000-0000-4000-8000-000000000004','fa100000-0000-4000-8000-000000000003',ops.today()-20),
 ('fa200000-0000-4000-8000-000000000002','TEST-TWO','Other Member','+919879111002',null,null,ops.today()-20),
 ('fa200000-0000-4000-8000-000000000003','TEST-THREE','Expired Member','+919879111003',null,null,ops.today()-50);
insert into ops.plans(id,name,duration_unit,duration,price_paise,max_freezes,max_freeze_days,tax_bps)
values ('fa300000-0000-4000-8000-000000000001','SQL Fixture quarterly','months',3,100105,2,21,500),
 ('fa300000-0000-4000-8000-000000000002','SQL Fixture old plan','days',30,100000,1,14,500);
update ops.settings set gst_enabled=true,gstin='27AAAAA0000A1Z5',state='Maharashtra',inclusive=true,opening_paise=10000;

do $$
declare plan uuid:='fa300000-0000-4000-8000-000000000001'; member uuid:='fa200000-0000-4000-8000-000000000001';
  expired uuid:='fa200000-0000-4000-8000-000000000003'; sale jsonb; invoice ops.invoices; paid uuid; key uuid:=gen_random_uuid();
  args jsonb; original_end date; scans int; qr_window bigint; secret_key bytea; signature text; token text; initial_tasks int;
begin
  if ops.expiry('2024-01-31',1,'months')<>'2024-03-01' or ops.expiry('2025-01-31',1,'months')<>'2025-03-01'
    or ops.expiry('2024-02-28',1,'days')<>'2024-02-29' or ops.expiry('2026-11-25',3,'months')<>'2027-02-25'
    then raise exception 'Wrong inclusive calendar expiry'; end if;
  perform set_config('request.jwt.claim.sub','fa100000-0000-4000-8000-000000000002',true);
  args:=jsonb_build_object('member_id',member,'plan_id',plan,'discount_bps',1001,'reason','Cap test','paid_paise',30000,'mode','upi','reference','OPS-FIXTURE-UTR','promised_by',ops.today()-1);
  begin perform public.operations_write('membership.sell',args,gen_random_uuid()); raise exception 'Front desk discount cap bypassed';
    exception when sqlstate 'P0409' then null; end;
  args:=args||'{"discount_bps":999}'::jsonb;
  sale:=public.operations_write('membership.sell',args,key);
  if sale is distinct from public.operations_write('membership.sell',args,key) then raise exception 'Idempotency failed'; end if;
  begin perform public.operations_write('membership.sell',args||'{"paid_paise":1}',key); raise exception 'Changed idempotency payload accepted';
    exception when sqlstate 'P0409' then null; end;
  select * into invoice from ops.invoices where id=(sale->>'id')::uuid;
  if invoice.total_paise<>90105 or invoice.cgst_paise+invoice.sgst_paise<>4291 or invoice.total_paise-invoice.taxable_paise<>4291
    or invoice.igst_paise<>0 or ops.balance(invoice.id)<>60105 then raise exception 'Paise/GST mismatch: %',invoice; end if;
  begin perform public.operations_write('membership.sell',args,gen_random_uuid()); raise exception 'Overlapping membership accepted';
    exception when exclusion_violation then null; end;
  select id into paid from ops.payments where invoice_id=invoice.id;
  update ops.payments set received_at=now()-interval '1 day' where id=paid;
  begin perform public.operations_write('payment.void',jsonb_build_object('id',paid,'reason','Yesterday'),gen_random_uuid()); raise exception 'Front desk voided yesterday';
    exception when insufficient_privilege then null; end;
  select end_on into original_end from ops.memberships where id=invoice.membership_id;
  perform public.operations_write('membership.freeze',jsonb_build_object('id',invoice.membership_id,'start_on',ops.today()+1,'end_on',ops.today()+8,'reason','Away'),gen_random_uuid());
  if (select end_on from ops.memberships where id=invoice.membership_id)<>original_end+7 then raise exception 'Freeze changed the wrong dates'; end if;

  perform set_config('request.jwt.claim.sub','fa100000-0000-4000-8000-000000000001',true);
  perform public.operations_write('membership.sell',jsonb_build_object('member_id',expired,'plan_id','fa300000-0000-4000-8000-000000000002',
    'start_on',ops.today()-50,'promised_by',ops.today()),gen_random_uuid());
  token:=public.operations_write('qr.static',jsonb_build_object('id',expired),gen_random_uuid())->>'token';
  if public.operations_write('reception.card',jsonb_build_object('token',token),gen_random_uuid())->>'state'<>'blocked' then raise exception 'Expired QR admitted'; end if;
  if exists(select from ops.attendance where member_id=expired) then raise exception 'Blocked visit was recorded'; end if;
  begin perform public.operations_write('cash.close','{"denominations":{}}',gen_random_uuid()); raise exception 'Mismatch accepted without a note';
    exception when sqlstate 'P0409' then null; end;
  perform public.operations_write('cash.close','{"denominations":{"100":1}}',gen_random_uuid());
  begin perform public.operations_write('payment.collect',jsonb_build_object('id',invoice.id,'amount_paise',1,'mode','cash'),gen_random_uuid());
    raise exception 'Locked cash was changed'; exception when sqlstate 'P0409' then null; end;
  perform ops.generate_tasks();
  select count(*) into initial_tasks from ops.tasks;
  perform ops.generate_tasks();
  if initial_tasks<>(select count(*) from ops.tasks) then raise exception 'Duplicate reminder generated'; end if;

  perform set_config('request.jwt.claim.sub','fa100000-0000-4000-8000-000000000004',true);
  token:=public.operations_member_qr()->>'token';
  if ops.qr_member(token) is distinct from member then raise exception 'Current QR rejected'; end if;
  select secret into secret_key from ops.qr where member_id=member;
  qr_window:=floor(extract(epoch from now())/30)-2;
  signature:=encode(extensions.hmac(convert_to(member||'.'||qr_window,'UTF8'),secret_key,'sha256'),'hex');
  if ops.qr_member('kd1.'||member||'.'||qr_window||'.'||signature) is not null then raise exception 'Expired signed QR accepted'; end if;
  perform set_config('request.jwt.claim.sub','fa100000-0000-4000-8000-000000000001',true);
  token:=public.operations_reception_qr()->>'token';
  perform set_config('request.jwt.claim.sub','fa100000-0000-4000-8000-000000000004',true);
  perform public.operations_write('self.reception',jsonb_build_object('token',token),gen_random_uuid());
  if public.operations_write('self.reception',jsonb_build_object('token',token),gen_random_uuid())->>'state'<>'duplicate' then raise exception 'Duplicate scan accepted'; end if;
  select count(*) into scans from ops.attendance where member_id=member;
  if scans<>1 then raise exception 'Attendance count incorrect'; end if;

  perform set_config('operations_test.invoice',invoice.id::text,true);
  perform set_config('operations_test.expired_invoice',(select id::text from ops.invoices where member_id=expired limit 1),true);
end$$;

set local role authenticated;
select set_config('request.jwt.claim.sub','fa100000-0000-4000-8000-000000000003',true);
do $$begin
  begin perform 1 from ops.payments; raise exception 'Trainer has raw table access'; exception when insufficient_privilege then null; end;
  begin perform public.operations_read('payments'); raise exception 'Trainer has payment read access'; exception when insufficient_privilege then null; end;
  begin perform public.operations_read('settings'); raise exception 'Trainer can read settings'; exception when insufficient_privilege then null; end;
  if jsonb_array_length(public.operations_read('members','{"q":"Other Member"}'))<>0 then raise exception 'Unassigned member leaked'; end if;
  if public.operations_read('member','{"id":"fa200000-0000-4000-8000-000000000001"}') ? 'due_paise' then raise exception 'Trainer got a balance'; end if;
end$$;
select set_config('request.jwt.claim.sub','fa100000-0000-4000-8000-000000000005',true);
do $$begin
  begin perform public.operations_read('report','{"kind":"profit"}'); raise exception 'Manager exposed profit';
    exception when insufficient_privilege then null; end;
  begin perform public.operations_read('staff'); raise exception 'Manager exposed salary';
    exception when insufficient_privilege then null; end;
end$$;
select set_config('request.jwt.claim.sub','fa100000-0000-4000-8000-000000000004',true);
do $$begin
  perform public.operations_read('receipt',jsonb_build_object('id',current_setting('operations_test.invoice')));
  begin perform public.operations_read('receipt',jsonb_build_object('id',current_setting('operations_test.expired_invoice')));
    raise exception 'Member read another receipt'; exception when no_data_found then null; end;
  begin perform public.operations_write('payment.collect','{}',gen_random_uuid()); raise exception 'Member can collect payment';
    exception when insufficient_privilege then null; end;
end$$;
reset role;

select set_config('request.jwt.claim.sub','fa100000-0000-4000-8000-000000000001',true);
select public.operations_write('staff.save','{"id":"fa100000-0000-4000-8000-000000000002","role":"front_desk","active":false}',gen_random_uuid()) is not null;
set local role authenticated;
select set_config('request.jwt.claim.sub','fa100000-0000-4000-8000-000000000002',true);
do $$begin
  if public.operations_role() is not null then raise exception 'Disabled staff still active'; end if;
  begin perform public.operations_read('today'); raise exception 'Disabled staff used an active session';
    exception when insufficient_privilege then null; end;
end$$;
reset role;
set local role anon;
do $$begin
  begin perform public.operations_read('members'); raise exception 'Anonymous read members'; exception when insufficient_privilege then null; end;
  begin perform public.operations_write('member.save','{}',gen_random_uuid()); raise exception 'Anonymous wrote member'; exception when insufficient_privilege then null; end;
  begin perform public.operations_service('receipt','{}'); raise exception 'Anonymous used service endpoint'; exception when insufficient_privilege then null; end;
end$$;
reset role;
do $$begin
  begin delete from ops.invoices where true; raise exception 'Invoice deletion succeeded'; exception when insufficient_privilege then null; end;
  begin delete from ops.payments where true; raise exception 'Payment deletion succeeded'; exception when insufficient_privilege then null; end;
end$$;
select 'ok 1 - staff boundaries, tax, idempotency, dates, overlap, QR, cash, reminders and immutable billing';
rollback;
