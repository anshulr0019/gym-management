-- Local development only. Do not include these demonstration accounts in a hosted push.
insert into auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,created_at,updated_at,
  confirmation_token,recovery_token,email_change_token_new,email_change,raw_app_meta_data,raw_user_meta_data)
select '00000000-0000-0000-0000-000000000000',('d0000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,
  'authenticated','authenticated',case when n=1 then 'owner@kd.example' else 'member'||n||'@kd.example' end,'',
  now(),now(),now(),'','','','','{"provider":"email","providers":["email"]}','{}'
from generate_series(1,20) n on conflict(id) do nothing;

insert into auth.identities(id,user_id,provider_id,identity_data,provider,created_at,updated_at,last_sign_in_at)
select gen_random_uuid(),id,id::text,jsonb_build_object('sub',id,'email',email,'email_verified',true),
  'email',now(),now(),now() from auth.users where id::text like 'd0000000-0000-4000-8000-%'
on conflict(provider_id,provider) do nothing;

insert into public.profiles(id,handle,display_name,division,bodyweight_kg,role,bio,training_goal)
select ('d0000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,
  case when n=1 then 'demo_owner' else 'demo_lifter_'||n end,
  case when n=1 then 'KD Demo Owner' else 'Demo Lifter '||n end,
  case n%3 when 1 then 'men' when 2 then 'women' else 'open' end::public.lift_division,
  55+n,case when n=1 then 'owner' else 'member' end::public.member_role,
  'Synthetic development profile.','Build a consistent training week.'
from generate_series(1,20) n on conflict(id) do nothing;

insert into public.lifts(id,user_id,lift_type_id,weight_kg,reps,bodyweight_kg,division,performed_on,video_key,poster_key,alt,note,status,is_pr,verified_at)
select ('d1000000-0000-4000-8000-'||lpad((n*10+t.sort)::text,12,'0'))::uuid,p.id,t.id,
  30+n*4+t.sort*8,case when n%6=0 then 3 else 1 end,p.bodyweight_kg,p.division,
  (now() at time zone 'Asia/Kolkata')::date-(n%18),
  'media/d2000000-0000-4000-8000-'||lpad((n*10+t.sort)::text,12,'0'),
  'media/d3000000-0000-4000-8000-'||lpad((n*10+t.sort)::text,12,'0'),
  'Synthetic training proof placeholder','Demo training session.',case when n%5=0 then 'unverified' else 'verified' end::public.lift_status,n%4=0,now()-(n%18)*interval '1 day'
from generate_series(2,20) n
join public.profiles p on p.id=('d0000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid
cross join public.lift_types t where t.sort<=5 on conflict(id) do nothing;

insert into public.posts(id,user_id,kind,caption,visibility,featured,created_at)
select ('d4000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,
  ('d0000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,
  case when n%3=0 then 'progress' else 'physique' end,'Synthetic progress post from a local demonstration account.',
  case when n=3 then 'public' else 'members' end,n=3,now()-n*interval '20 minutes'
from generate_series(2,12) n on conflict(id) do nothing;

insert into public.post_media(post_id,key,width,height,position,role,taken_on,alt)
select p.id,'media/d5000000-0000-4000-8000-'||lpad((n*10+position)::text,12,'0'),480,360,position,
  case when p.kind='physique' then 'normal' when position=0 then 'before' else 'after' end,
  current_date-30+position*30,'Labelled demonstration progress photo placeholder'
from generate_series(2,12) n
join public.posts p on p.id=('d4000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid
cross join generate_series(0,1) position
where p.kind='progress' or position=0
on conflict(post_id,position) do nothing;

insert into public.stories(id,user_id,kind,quote_text,quote_style,is_pinned,created_at,expires_at)
select ('d6000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,
  ('d0000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,
  'quote',case n%3 when 1 then 'Pick a weight you can own.' when 2 then 'Make the next rep count.' else 'Consistency is the work.' end,
  jsonb_build_object('background',(array['volt','charcoal','ember','steel','night','chalk'])[(n%6)+1],'font','display','attribution','Demo gym floor'),
  n=1,now()-n*interval '15 minutes',now()-n*interval '15 minutes'+interval '24 hours'
from generate_series(1,8) n on conflict(id) do nothing;

insert into public.leads(id,name,phone,slot,goal,source) values
 ('d7000000-0000-4000-8000-000000000001','Synthetic Test Lead','910000000000','Demo slot, 18:00 IST','Build strength','Instagram')
on conflict(id) do nothing;

-- Gym operations demo data. All 150 customers and phone numbers are synthetic.
do $operations_demo$
declare
  owner_id uuid:='d0000000-0000-4000-8000-000000000001';
  plan_id uuid; member_id uuid; membership_id uuid; trainer uuid; lead_id uuid;
  cfg ops.plans; i ops.invoices; pay ops.payments; start_date date; finish_date date;
  mode_name text; n int; d int; tenders text[]:=array['cash','upi','card','bank','cheque'];
  names text[]:=array['Aditi','Rahul','Ananya','Kabir','Meera','Vikram','Sneha','Ishaan','Riya','Arjun','Diya','Neel','Kiran','Ira','Aman'];
  surnames text[]:=array['Singh','Sharma','Patel','Kumar','Shah','Nair','Rao','Iyer','Das','Joshi'];
  plan_names text[]:=array['Monthly','Quarterly','Half-yearly','Yearly','Morning-only Monthly','Couple Quarterly'];
  categories text[]:=array['rent','salaries','electricity','marketing','maintenance','stock'];
  stages text[]:=array['new','contacted','trial_booked','trial_done','joined','lost'];
begin
  if exists(select from ops.members where phone='+919000100001') then return; end if;
  perform set_config('request.jwt.claim.sub',owner_id::text,true);
  insert into ops.staff(profile_id,role,commission_kind,commission_value)
  select id,case when right(id::text,2)='01' then 'owner' when right(id::text,2) between '02' and '04' then 'trainer' else 'front_desk' end,
    case when right(id::text,2) between '02' and '04' then 'percent' else 'fixed' end,1500
  from public.profiles where id::text like 'd0000000-0000-4000-8000-%' and right(id::text,2) between '01' and '06'
  on conflict(profile_id) do nothing;
  update ops.settings set opening_paise=200000;
  for n in 1..150 loop
    trainer:=('d0000000-0000-4000-8000-'||lpad((2+n%3)::text,12,'0'))::uuid;
    start_date:=ops.today()-(7+(n*17)%90);
    finish_date:=case when n%11=0 then ops.today()+11 when n%7=0 then ops.today()-(1+n%26)
      when n%6=0 then ops.today()+(1+n%7) else ops.today()+8+n%80 end;
    member_id:=(ops.write_billing('member.save',jsonb_build_object(
      'full_name', names[1+(n-1)%15]||' '||surnames[1+(n-1)/15], 'phone', '90001'||lpad(n::text,5,'0'),
      'joined_on',start_date-30,'trainer_id',trainer,'gender',case when n%2=0 then 'man' else 'woman' end,
      'dob',make_date(1990+n%15,1+n%12,1+n%24),'source',case when n%3=0 then 'website' else 'walk-in' end
    ))->>'id')::uuid;
    if n between 7 and 20 then
      update ops.members set profile_id=('d0000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid where id=member_id;
    end if;
    if n%19=0 then update ops.members set archived_at=now() where id=member_id; end if;
    if n%23=0 then continue; end if;
    select p.* into strict cfg from ops.plans p where p.name=plan_names[1+n%6];
    plan_id:=cfg.id;
    insert into ops.memberships as m(member_id,plan_id,plan_name,start_on,end_on,price_paise,actor,access_from,access_to,max_freezes,max_freeze_days,kind)
    values(member_id,plan_id,cfg.name,least(start_date,finish_date-10),finish_date,cfg.price_paise,owner_id,
      cfg.access_from,cfg.access_to,cfg.max_freezes,cfg.max_freeze_days,'base') returning m.id into membership_id;
    insert into ops.access(membership_id,member_id,period,kind) values(membership_id,member_id,daterange(least(start_date,finish_date-10),finish_date,'[)'),'base');
    if n%11=0 and cfg.max_freezes>0 then
      insert into ops.freezes(membership_id,period,reason,actor) values(membership_id,daterange(ops.today()-2,ops.today()+5,'[)'),'Demo travel pause',owner_id);
    end if;
    i:=ops.store_invoice(member_id,membership_id,cfg.name,cfg.price_paise,case when n%5=0 then cfg.price_paise/10 else 0 end,false,ops.today()-(n%12));
    update ops.invoices set issued_on=start_date,issued_at=start_date::timestamp at time zone 'Asia/Kolkata' where id=i.id;
    mode_name:=tenders[1+n%5];
    pay:=ops.store_payment(i.id,case when n%4=0 then i.total_paise/2 else i.total_paise end,mode_name,
      case when mode_name in ('upi','bank') then 'DEMO-'||n end);
    update ops.payments set received_at=(start_date+(n%5))::timestamp at time zone 'Asia/Kolkata' where id=pay.id;
    for d in select generate_series(0,ops.today()-start_date) loop
      if mod(d+n,3+n%3)=0 and start_date+d<finish_date and n%13<>0 then
        insert into ops.attendance(member_id,arrived_at,left_at,source,checked_by)
        values(member_id,(start_date+d)::timestamp at time zone 'Asia/Kolkata'+make_interval(hours=>5+mod(n+d,16),mins=>mod(n*13+d,60)),
          null,'manual',owner_id);
      end if;
    end loop;
    if n%3=0 then
      insert into public.leads(name,phone,slot,goal,source,status,stage,trial_on,next_followup_on,lost_reason,member_id,assigned_to,created_at)
      select m.full_name,substring(m.phone from 2),'Evening','General fitness',case when n%2=0 then 'website' else 'walk-in' end,
        case stages[1+n/3%6] when 'new' then 'new' when 'joined' then 'joined' when 'lost' then 'not_interested' else 'contacted' end,
        stages[1+n/3%6],ops.today()+1,ops.today()-n%3,case when stages[1+n/3%6]='lost' then 'distance' end,
        case when stages[1+n/3%6]='joined' then m.id end,'d0000000-0000-4000-8000-000000000005',now()-make_interval(days=>n%60)
      from ops.members m where m.id=member_id returning id into lead_id;
      insert into ops.lead_events(lead_id,kind,note,actor) values(lead_id,'note','Demo enquiry',owner_id);
    end if;
    if n%9=0 then
      insert into ops.pt_packs(member_id,trainer_id,sessions_total,valid_until,price_paise,commission_kind,commission_value)
      values(member_id,trainer,8,ops.today()+24,640000,'percent',1500);
    end if;
    if n%4=0 then
      insert into ops.measurements(member_id,taken_on,weight_kg,waist,actor)
      values(member_id,ops.today()-25,57+n%48,76+n%23,trainer),(member_id,ops.today()-4,55+n%48,74+n%23,trainer);
    end if;
  end loop;
  for n in 1..45 loop
    insert into ops.expenses(category,amount_paise,mode,day,note,actor,recurring)
    values(categories[1+n%6],case when n%6<2 then 1000000+(n%8)*100000 else 12000+n*2600 end,
      tenders[1+n%5],ops.today()-n*2,'Synthetic running expense',owner_id,n in (1,6));
  end loop;
  insert into ops.products(name,category,price_paise,stock,reorder_at) values
   ('Water bottle','water',2000,48,10),('Banana protein shake','shakes',15000,3,6),('Training towel','merch',29000,22,5)
   on conflict(name) do nothing;
  insert into ops.equipment(name,purchased_on,serviced_on,next_service_on,location) values
   ('Front treadmill',ops.today()-401,ops.today()-89,ops.today()+1,'Cardio floor'),
   ('Cable tower',ops.today()-654,ops.today()-150,ops.today()-4,'Strength floor');
  perform ops.generate_tasks(ops.today());
  perform ops.equipment_reminders();
  perform set_config('request.jwt.claim.sub','',true);
end
$operations_demo$;
