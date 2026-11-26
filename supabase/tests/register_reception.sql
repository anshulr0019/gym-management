begin;
select '1..1';

insert into auth.users(id,email) values
 ('fc100000-0000-4000-8000-000000000001','register-owner@fixture.invalid'),
 ('fc100000-0000-4000-8000-000000000002','register-desk@fixture.invalid'),
 ('fc100000-0000-4000-8000-000000000003','register-member@fixture.invalid'),
 ('fc100000-0000-4000-8000-000000000004','register-member2@fixture.invalid'),
 ('fc100000-0000-4000-8000-000000000005','register-coach@fixture.invalid');
insert into public.profiles(id,handle,display_name,division,bodyweight_kg,role)
select id,'register_fixture_'||right(id::text,1),'Register fixture '||right(id::text,1),'open',75,
 case when right(id::text,1)='1' then 'owner' else 'member' end::public.member_role
from auth.users where id::text like 'fc100000-%';
insert into ops.staff(profile_id,role) values
 ('fc100000-0000-4000-8000-000000000002','front_desk'),
 ('fc100000-0000-4000-8000-000000000005','trainer');

do $$
declare owner_id uuid:='fc100000-0000-4000-8000-000000000001'; desk uuid:='fc100000-0000-4000-8000-000000000002';
  phone_member uuid:='fc100000-0000-4000-8000-000000000003'; second_member uuid:='fc100000-0000-4000-8000-000000000004';
  monthly uuid; annual uuid; person uuid; second_person uuid; expired uuid; sale_id uuid; gst_id uuid; sub uuid;
  approval uuid; token text; digest_key bytea; expired_token text; next_num bigint; before_sale jsonb; reg jsonb; payload jsonb; sold jsonb; report jsonb;
  start_date date:=ops.today()-15; recent_end date:=ops.today()-2; no_gst jsonb; taxed jsonb; result jsonb;
begin
  if exists(select from ops.settings where gst_enabled or transfers_enabled or grace_days<>3 or discount_max_paise<>50000) then
    raise exception 'Wrong policy defaults'; end if;
  if (select count(*) from ops.plans where name in ('Monthly','Quarterly','Half-yearly','Yearly','Morning-only Monthly','Couple Quarterly','Personal training add-on'))<>7 then
    raise exception 'Default plans missing'; end if;
  if not exists(select from ops.plans where name='Half-yearly' and max_freezes=1 and max_freeze_days=15) or
    not exists(select from ops.plans where name='Yearly' and max_freezes=2 and max_freeze_days=30) or
    not exists(select from ops.plans where name='Morning-only Monthly' and access_from='05:00' and access_to='11:00') then
    raise exception 'Default plan policies incorrect'; end if;
  select id into strict monthly from ops.plans where name='Monthly';
  select id into strict annual from ops.plans where name='Yearly';
  perform set_config('request.jwt.claim.sub',owner_id::text,true);
  perform public.operations_write('settings.save','{"gym":"KD Fitness","address":"42 Training Road","phone":"+91 90000 10000"}',gen_random_uuid());

  select coalesce(sum(last_number),0) into next_num from ops.invoice_counters;
  perform set_config('request.jwt.claim.sub',desk::text,true);
  payload:=jsonb_build_object('full_name','Paper Member','phone','9879113000','plan_id',monthly,'start_on',start_date,
    'last_day',recent_end,'paid_paise',120000,'due_paise',30000,'mode','cash','notes','Register batch A');
  reg:=public.operations_write('register.save',payload,gen_random_uuid());
  person:=(reg->>'member_id')::uuid;
  if reg->>'number' not like 'OB-%' or (reg->>'end_on')::date<>recent_end or (reg->>'due_paise')::bigint<>30000
    or exists(select from ops.payments where member_id=person) or
    (select coalesce(sum(last_number),0) from ops.invoice_counters)<>next_num or
    not exists(select from ops.members where id=person and source='register' and joined_on=start_date) then
    raise exception 'Invalid opening balance or old cash entered the live ledger'; end if;
  if public.operations_read('register_phone','{"q":"9879113000"}')->>'duplicate'<>'true' then raise exception 'Duplicate phone lookup failed'; end if;
  begin perform public.operations_write('register.save',payload,gen_random_uuid()); raise exception 'Register duplicate accepted';
    exception when sqlstate 'P0409' then null; end;
  update ops.members set profile_id=phone_member where id=person;
  reg:=public.operations_write('register.save',payload||jsonb_build_object('full_name','Second Paper Member','phone','9879113001',
    'last_day',ops.today()+10,'due_paise',0),gen_random_uuid());
  second_person:=(reg->>'member_id')::uuid;
  update ops.members set profile_id=second_member where id=second_person;

  before_sale:=public.operations_read('quote',jsonb_build_object('member_id',person,'plan_id',monthly,'action','renew'));
  if (before_sale->>'start_on')::date<>ops.today() or (before_sale->>'admission_paise')::int<>0 then
    raise exception 'Late renewal or existing-member admission incorrect'; end if;
  sold:=public.operations_write('membership.renew',jsonb_build_object('member_id',second_person,'plan_id',monthly,'settle_full',true,'mode','card'),gen_random_uuid());
  sale_id:=(sold->>'id')::uuid;
  no_gst:=public.operations_read('receipt',jsonb_build_object('id',sale_id))->'seller';
  if no_gst ? 'gstin' or no_gst ? 'sac' or no_gst->>'phone'<>'+91 90000 10000' then raise exception 'Simple receipt snapshot wrong'; end if;
  if (select start_on from ops.memberships where id=(sold->>'membership_id')::uuid)<>ops.today()+11 then raise exception 'Early renewal overlaps the existing term'; end if;
  begin perform public.operations_write('membership.freeze',jsonb_build_object('id',sold->>'membership_id','start_on',ops.today()+11,
      'end_on',ops.today()+14,'reason','Test freeze'),gen_random_uuid());
    raise exception 'Front desk bypassed the freeze minimum';
    exception when sqlstate 'P0409' then null; end;


  payload:=jsonb_build_object('member_id',person,'plan_id',annual,'action','renew','discount_bps',500,'reason','Five percent test','settle_full',true,'mode','cash');
  begin perform public.operations_write('membership.renew',payload,gen_random_uuid()); raise exception 'Discount above ₹500 did not require approval';
    exception when sqlstate 'P0409' then null; end;
  result:=public.operations_write('discount.request',jsonb_build_object('member_id',person,'plan_id',annual,'discount_paise',60000,'reason','Owner-approved promotion'),gen_random_uuid());

  perform set_config('request.jwt.claim.sub',owner_id::text,true);
  approval:=(result->>'id')::uuid;
  perform public.operations_write('discount.decide',jsonb_build_object('id',approval,'approve',true),gen_random_uuid());
  perform public.operations_write('settings.save','{"backdate_renewals":true}',gen_random_uuid());
  before_sale:=public.operations_read('quote',jsonb_build_object('member_id',person,'plan_id',annual,'action','renew'));
  if (before_sale->>'start_on')::date<>recent_end+1 then raise exception 'Gap charging did not start from expiry'; end if;
  perform public.operations_write('membership.freeze',jsonb_build_object('id',sold->>'membership_id','start_on',ops.today()+11,
    'end_on',ops.today()+14,'reason','Owner exception','override',true),gen_random_uuid());
  begin perform public.operations_write('membership.transfer',jsonb_build_object('id',sold->>'membership_id','member_id',person,'reason','Transfer test'),gen_random_uuid());
    raise exception 'Disabled transfer permitted'; exception when sqlstate 'P0409' then null; end;
  begin perform public.operations_read('report','{"kind":"gst"}'); raise exception 'GST report available while off';
    exception when insufficient_privilege then null; end;
  report:=public.operations_read('report','{"kind":"revenue"}');
  if jsonb_array_length(report->'opening')=0 or report->'months'->0->>'invoiced_paise' is null then
    raise exception 'Register and revenue breakout missing'; end if;

  expired:=(public.operations_write('register.save',jsonb_build_object('full_name','Expired Paper Member','phone','9879113002',
    'plan_id',monthly,'start_on',ops.today()-55,'last_day',ops.today()-8),gen_random_uuid())->>'member_id')::uuid;
  result:=public.operations_write('reception.manual',jsonb_build_object('id',expired),gen_random_uuid());
  if result->>'state'<>'blocked' or exists(select from ops.attendance where member_id=expired) or
    not exists(select from public.reception_events event where event.result->>'state'='blocked' and event.result->>'name'='Expired Paper Member') then
    raise exception 'Expired entry did not create a red alert without attendance'; end if;
  token:=public.operations_reception_qr()->>'token';
  select secret into strict digest_key from ops.reception_key;
  expired_token:='kd2.'||floor(extract(epoch from clock_timestamp())-46)::bigint||'.0123456789abcdef';
  expired_token:=expired_token||'.'||encode(extensions.hmac(convert_to(expired_token,'UTF8'),digest_key,'sha256'),'hex');

  perform set_config('request.jwt.claim.sub',phone_member::text,true);
  if public.operations_write('self.reception',jsonb_build_object('token',expired_token),gen_random_uuid())->>'state'<>'stale' then raise exception 'Stale QR accepted'; end if;
  result:=public.operations_write('self.reception',jsonb_build_object('token',token),gen_random_uuid());
  if result->>'state'<>'warning' or result->>'message' not like 'Expired 2 days ago%' then raise exception 'Grace check-in failed %',result; end if;
  if public.operations_write('self.reception',jsonb_build_object('token',token),gen_random_uuid())->>'state'<>'duplicate' then raise exception 'QR replay accepted'; end if;
  perform set_config('request.jwt.claim.sub',second_member::text,true);
  if public.operations_write('self.reception',jsonb_build_object('token',token),gen_random_uuid())->>'state'<>'ok' then raise exception 'Shared QR rejected a second member'; end if;
  perform set_config('request.jwt.claim.sub',desk::text,true);
  if public.operations_write('reception.manual',jsonb_build_object('id',second_person,'arrived_at',statement_timestamp()-interval '3 days'),gen_random_uuid())->>'state'<>'ok' then raise exception 'Historical arrival failed'; end if;
  sold:=public.operations_write('membership.renew',payload||jsonb_build_object('approval_id',approval),gen_random_uuid());
  if (select discount_paise from ops.invoices where id=(sold->>'id')::uuid)<>60000 then raise exception 'Approved override missing'; end if;
end$$;

do $$
declare member uuid; plan uuid; sale jsonb; old_doc jsonb; gst_doc jsonb; old_id uuid; gst_id uuid;
begin
  perform set_config('request.jwt.claim.sub','fc100000-0000-4000-8000-000000000001',true);
  member:=(public.operations_write('member.save','{"full_name":"GST Plain Receipt","phone":"9879113010"}',gen_random_uuid())->>'id')::uuid;
  sale:=public.operations_write('invoice.other',jsonb_build_object('member_id',member,'item','Plain test item','amount_paise',20000,'paid_paise',20000,'mode','card'),gen_random_uuid());
  old_id:=(sale->>'id')::uuid;
  old_doc:=public.operations_read('receipt',jsonb_build_object('id',old_id));
  begin perform public.operations_write('settings.save','{"gst_enabled":true,"gstin":"000000000000000","state":"Maharashtra","gst_bps":500}',gen_random_uuid());
    raise exception 'Malformed GSTIN accepted'; exception when sqlstate 'P0409' then null; end;
  perform public.operations_write('settings.save','{"gst_enabled":true,"gst_legal_name":"KD Fitness Legal","gstin":"27AAAAA0000A1Z5","state":"Maharashtra","sac":"999723","gst_bps":500}',gen_random_uuid());
  select id into strict plan from ops.plans where name='Monthly';
  sale:=public.operations_write('membership.sell',jsonb_build_object('member_id',member,'plan_id',plan,'settle_full',true,'mode','card'),gen_random_uuid());
  gst_id:=(sale->>'id')::uuid;
  gst_doc:=public.operations_read('receipt',jsonb_build_object('id',gst_id));
  if gst_doc->'seller'->>'name'<>'KD Fitness Legal' or (gst_doc->>'cgst_paise')::int<=0 then raise exception 'GST invoice not snapshotted'; end if;
  if old_doc is distinct from public.operations_read('receipt',jsonb_build_object('id',old_id)) then raise exception 'Earlier receipt changed when GST was enabled'; end if;
  if jsonb_array_length(public.operations_read('report','{"kind":"gst"}')->'gst')=0 then raise exception 'GST summary missing'; end if;
  perform public.operations_write('settings.save','{"gst_enabled":false}',gen_random_uuid());
  if gst_doc is distinct from public.operations_read('receipt',jsonb_build_object('id',gst_id)) then raise exception 'Issued GST invoice changed'; end if;
end$$;

set local role authenticated;
select set_config('request.jwt.claim.sub','fc100000-0000-4000-8000-000000000005',true);
do $$begin
  if exists(select from public.reception_events) then raise exception 'Trainer saw reception events'; end if;
  begin perform public.operations_reception_qr(); raise exception 'Trainer generated a staff QR';
    exception when insufficient_privilege then null; end;
end$$;
select set_config('request.jwt.claim.sub','fc100000-0000-4000-8000-000000000002',true);
do $$begin
  if not exists(select from public.reception_events where result->>'state'='blocked') then raise exception 'Front desk cannot receive alerts'; end if;
end$$;
reset role;
select 'ok 1 - opening balances, GST snapshots, plan defaults, staff QR permissions, grace and replay';
rollback;
