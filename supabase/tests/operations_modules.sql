begin;
select '1..1';
insert into auth.users(id,email) values
 ('fb100000-0000-4000-8000-000000000001','modules-owner@fixture.invalid'),
 ('fb100000-0000-4000-8000-000000000002','modules-coach@fixture.invalid'),
 ('fb100000-0000-4000-8000-000000000003','modules-member@fixture.invalid');
insert into public.profiles(id,handle,display_name,division,bodyweight_kg,role)
select id,'modules_fixture_'||right(id::text,1),'Modules fixture '||right(id::text,1),'open',75,
 case when right(id::text,1)='1' then 'owner' else 'member' end::public.member_role
from auth.users where id::text like 'fb100000-%';
update ops.settings set gst_enabled=true, inclusive=false, gstin='27AAAAA0000A1Z5',state='Maharashtra',upi='fixture@gym';

do $$
declare owner_id uuid:='fb100000-0000-4000-8000-000000000001'; coach uuid:='fb100000-0000-4000-8000-000000000002';
  profile uuid:='fb100000-0000-4000-8000-000000000003'; member uuid; plan uuid; invoice uuid; pack uuid; program uuid;
  assignment uuid; measure uuid; changing_member uuid; quote jsonb; image_info jsonb; item uuid; asset uuid; receipt jsonb; request uuid; sale jsonb; pending uuid;
  definition jsonb:='[{"title":"Pull","items":[{"name":"Barbell row","sets":"3","reps":"8","rest":"60"}]}]';
begin
  perform set_config('request.jwt.claim.sub',owner_id::text,true);
  perform public.operations_write('staff.save','{"handle":"modules_fixture_2","role":"trainer","commission_kind":"fixed","commission_value":10000}',gen_random_uuid());
  member:=(public.operations_write('member.save',jsonb_build_object('full_name','Modules Training','phone','9879112010','trainer_id',coach),gen_random_uuid())->>'id')::uuid;
  update ops.members set profile_id=profile where id=member;
  plan:=(public.operations_write('plan.save',
    '{"name":"Modules Plan","duration_unit":"months","duration":3,"price_paise":220000,"pt_sessions":4,"tax_bps":500,"tax_code":"999723","supply_state":"Karnataka"}',gen_random_uuid())->>'id')::uuid;
  sale:=public.operations_write('membership.sell',jsonb_build_object('member_id',member,'plan_id',plan,'promised_by',ops.today()+5),gen_random_uuid());
  invoice:=(sale->>'id')::uuid;
  if not exists(select from ops.invoices where id=invoice and igst_paise=11000 and cgst_paise=0 and sgst_paise=0 and total_paise=231000) then
    raise exception 'Exclusive inter-state tax wrong'; end if;
  select id into strict pack from ops.pt_packs where member_id=member and sessions_total=4;
  changing_member:=(public.operations_write('member.save',jsonb_build_object('full_name','Modules Pro Rata','phone','9879112011','trainer_id',coach),gen_random_uuid())->>'id')::uuid;
  perform public.operations_write('membership.sell',jsonb_build_object('member_id',changing_member,'plan_id',plan,
    'start_on',ops.today()-30,'paid_paise',100000,'promised_by',ops.today()+3,'mode','card'),gen_random_uuid());
  quote:=public.operations_read('quote',jsonb_build_object('member_id',changing_member,'plan_id',plan,'action','change'));
  if (quote->>'credit_basis_paise')::bigint<>100000 or (quote->>'credit_paise')::bigint<>round(
    100000::numeric*(quote->>'remaining_days')::int/(quote->>'term_days')::int) then raise exception 'Pro-rata used uncollected revenue'; end if;
  begin
    perform public.operations_write('membership.change',jsonb_build_object('member_id',changing_member,'plan_id',plan,
      'quoted_total_paise',quote->>'total_paise','quoted_start_on',ops.today()-1,'promised_by',ops.today()+3),gen_random_uuid());
    raise exception 'Stale quote dates were accepted';
  exception when sqlstate 'P0409' then null; end;

  perform public.operations_write('pt.book',jsonb_build_object('id',pack,'starts_at',now()-interval '1 minute'),gen_random_uuid());

  item:=(public.operations_write('product.save','{"name":"Module Towel","category":"merch","price_paise":10000,"tax_code":"6302","tax_bps":500}',gen_random_uuid())->>'id')::uuid;
  perform public.operations_write('stock.adjust',jsonb_build_object('id',item,'quantity',5,'reason','New stock'),gen_random_uuid());
  sale:=public.operations_write('product.sell',jsonb_build_object('id',item,'member_id',member,'mode','card','quantity',2,'quoted_total_paise',21000),gen_random_uuid());
  if (select stock from ops.products where id=item)<>3 or not exists(select from ops.invoice_lines
    where ops.invoice_lines.invoice_id=(sale->>'invoice_id')::uuid and quantity=2 and tax_code='6302') then raise exception 'Taxable product sale missing stock or line detail'; end if;
  asset:=(public.operations_write('equipment.save',jsonb_build_object('name','Module gym equipment','next_service_on',ops.today()),gen_random_uuid())->>'id')::uuid;
  perform ops.equipment_reminders();
  perform ops.equipment_reminders();
  if (select count(*) from ops.tasks where context->>'equipment_id'=asset::text)<>1 then raise exception 'Equipment reminder duplicated'; end if;
  perform public.operations_write('equipment.service',jsonb_build_object('id',asset,'reason','Service completed','next_service_on',ops.today()+30),gen_random_uuid());
  if exists(select from ops.tasks where context->>'equipment_id'=asset::text and status='open') then raise exception 'Equipment reminder remains open'; end if;
  perform public.operations_write('expense.save','{"category":"rent","mode":"bank","amount_paise":12300,"day":"2025-01-06","recurring":true}',gen_random_uuid());
  perform ops.monthly_expenses('2025-02-06');
  perform ops.monthly_expenses('2025-02-06');
  if (select count(*) from ops.expenses where day='2025-02-06' and state='draft')<>1 then raise exception 'Recurring draft was missing or duplicated'; end if;

  perform set_config('request.jwt.claim.sub',coach::text,true);
  program:=(public.operations_write('program.save',jsonb_build_object('kind','workout','name','Fixture split','definition',definition),gen_random_uuid())->>'id')::uuid;
  assignment:=(public.operations_write('program.assign',jsonb_build_object('member_id',member,'id',program),gen_random_uuid())->>'id')::uuid;
  perform public.operations_write('program.customise',jsonb_build_object('id',assignment,'definition',jsonb_set(definition,'{0,items,0,reps}','"10"')),gen_random_uuid());
  measure:=(public.operations_write('measurement.save',jsonb_build_object('member_id',member,'weight_kg',66,'waist',72.5),gen_random_uuid())->>'id')::uuid;
  image_info:=public.operations_reserve_image(coach,'ops_progress',measure,1500,9500000000);
  perform public.finish_upload(coach,(image_info->>'id')::uuid);
  perform public.operations_write('image.attach',jsonb_build_object('id',measure,'purpose','ops_progress','upload_id',image_info->>'id'),gen_random_uuid());
  if not public.operations_image_access(image_info->>'key') then raise exception 'Trainer cannot read own assigned image'; end if;

  perform set_config('request.jwt.claim.sub',profile::text,true);
  if not public.operations_image_access(image_info->>'key') then raise exception 'Member cannot see their own photo'; end if;
  if public.operations_read('self_health')->'programs'->0->'definition'->0->'items'->0->>'reps'<>'10' then raise exception 'Personal edit missing'; end if;
  perform public.operations_write('self.workout_done',jsonb_build_object('id',assignment,'entry',0),gen_random_uuid());
  if jsonb_array_length(public.operations_read('self_health')->'completed')<>1 then raise exception 'Self-service workout log missing'; end if;
  perform public.operations_write('self.pt_confirm',jsonb_build_object('id',(select id from ops.pt_sessions where pack_id=pack)),gen_random_uuid());
  if (select commission_paise from ops.pt_sessions where pack_id=pack)<>10000 then raise exception 'Fixed trainer commission not recorded'; end if;
  pending:=(public.operations_write('self.pay',jsonb_build_object('id',invoice),gen_random_uuid())->>'id')::uuid;
  if ops.balance(invoice)<>231000 then raise exception 'Pending payment changed the balance'; end if;
  request:=(public.operations_write('self.request','{"kind":"renew","reason":"Renew"}',gen_random_uuid())->>'id')::uuid;

  perform set_config('request.jwt.claim.sub',owner_id::text,true);
  perform public.operations_write('pending.confirm',jsonb_build_object('id',pending,'reference','MODULE-REF-001'),gen_random_uuid());
  if ops.balance(invoice)<>0 then raise exception 'UPI confirmation did not settle the invoice'; end if;
  perform public.operations_write('member_request.decide',jsonb_build_object('id',request,'approve',true),gen_random_uuid());
  select (details->>'invoice_id')::uuid into strict invoice from ops.member_requests where id=request;
  perform public.operations_service('razorpay.order',jsonb_build_object('id',invoice,'provider_id','order_Fixture01','amount_paise',231000));
  receipt:=public.operations_service('razorpay.capture',jsonb_build_object('provider_id','order_Fixture01','payment_ref','pay_Fixture01',
     'event_id','fixture-captured-1','amount_paise',231000,'mode','upi'));
  if receipt->>'state'<>'confirmed' or ops.balance(invoice)<>0 then raise exception 'Gateway capture missing'; end if;
  if receipt is distinct from public.operations_service('razorpay.capture',jsonb_build_object('provider_id','order_Fixture01','payment_ref','pay_Fixture01',
     'event_id','fixture-captured-1','amount_paise',231000,'mode','upi')) then raise exception 'Duplicate gateway capture not idempotent'; end if;
end$$;
select 'ok 1 - PT, programs, scoped images, expenses, inventory, renewals and payment-provider records';
rollback;
