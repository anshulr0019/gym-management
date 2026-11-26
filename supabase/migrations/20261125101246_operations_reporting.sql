create table ops.exercises (
  id integer generated always as identity primary key, name text not null unique, muscle text not null, equipment text not null
);
insert into ops.exercises(name,muscle,equipment)
select trim(x),muscle,equipment from (values
 ('Chest','Barbell','Flat bench press|Incline bench press|Decline bench press|Close grip bench press|Spoto press|Paused bench press'),
 ('Chest','Dumbbell','Flat dumbbell press|Incline dumbbell press|Dumbbell fly|Incline dumbbell fly|Dumbbell squeeze press|Dumbbell pullover'),
 ('Chest','Cable','Low cable fly|High cable fly|Standing cable press|Single arm cable fly|Cable crossover'),
 ('Chest','Bodyweight','Push-up|Incline push-up|Decline push-up|Diamond push-up|Chest dip|Archer push-up'),
 ('Back','Barbell','Barbell row|Pendlay row|Deadlift|Rack pull|T-bar row|Landmine row|Snatch grip deadlift'),
 ('Back','Dumbbell','Single arm dumbbell row|Chest supported row|Dumbbell seal row|Dumbbell reverse fly|Dumbbell shrug'),
 ('Back','Cable','Wide lat pulldown|Neutral lat pulldown|Seated cable row|Straight arm pulldown|Face pull|Single arm cable row'),
 ('Back','Bodyweight','Pull-up|Chin-up|Inverted row|Scapular pull-up|Superman'),
 ('Quads','Barbell','Back squat|Front squat|Zercher squat|Box squat|Pause squat|Barbell split squat|Barbell step-up'),
 ('Quads','Machine','Leg press|Hack squat|Leg extension|Belt squat|Smith machine squat'),
 ('Quads','Dumbbell','Goblet squat|Bulgarian split squat|Dumbbell walking lunge|Dumbbell reverse lunge|Dumbbell step-up'),
 ('Hamstrings','Barbell','Romanian deadlift|Stiff leg deadlift|Good morning|Sumo deadlift'),
 ('Hamstrings','Machine','Lying leg curl|Seated leg curl|Standing leg curl|Glute ham raise'),
 ('Glutes','Bodyweight','Glute bridge|Single leg bridge|Fire hydrant|Donkey kick|Frog pump'),
 ('Glutes','Barbell','Hip thrust|Barbell glute bridge|Barbell reverse lunge|Deficit reverse lunge'),
 ('Glutes','Cable','Cable kickback|Cable pull-through|Cable hip abduction'),
 ('Calves','Machine','Standing calf raise|Seated calf raise|Leg press calf raise'),
 ('Calves','Bodyweight','Single leg calf raise|Tibialis raise|Jump rope'),
 ('Shoulders','Dumbbell','Arnold press|Dumbbell shoulder press|Lateral raise|Front raise|Incline lateral raise|Rear delt raise'),
 ('Shoulders','Barbell','Overhead press|Push press|Z press|Upright row|Landmine press'),
 ('Shoulders','Cable','Cable lateral raise|Cable front raise|Cable rear delt fly'),
 ('Biceps','Dumbbell','Hammer curl|Incline curl|Concentration curl|Alternating dumbbell curl|Zottman curl|Spider curl'),
 ('Biceps','Barbell','EZ bar curl|Barbell curl|Reverse curl|Preacher curl'),
 ('Triceps','Cable','Rope pushdown|Straight bar pushdown|Overhead cable extension|Single arm pushdown'),
 ('Triceps','Dumbbell','Dumbbell skull crusher|Dumbbell kickback|Overhead dumbbell extension|Tate press'),
 ('Core','Bodyweight','Plank|Side plank|Dead bug|Bird dog|Hanging knee raise|Hanging leg raise|Mountain climber|Hollow hold|Reverse crunch|Bicycle crunch'),
 ('Core','Cable','Pallof press|Cable crunch|Cable woodchop'),
 ('Full body','Kettlebell','Kettlebell swing|Turkish get-up|Kettlebell clean|Kettlebell snatch|Farmer carry'),
 ('Cardio','Machine','Treadmill walk|Stationary bike|Rowing ergometer|Elliptical|Stair climber')
) seed(muscle,equipment,names) cross join lateral unnest(string_to_array(names,'|')) as x;

create table ops.foods (
  name text primary key, style text not null check(style in ('veg','non_veg','eggetarian')),
  portion text not null, calories integer not null, protein_grams numeric(5,1) not null
);
insert into ops.foods values
 ('Cooked rice','veg','100 g',130,2.7),('Roti','veg','1 medium',100,3.0),('Dal','veg','1 katori',150,8.0),
 ('Rajma','veg','1 katori',170,10.0),('Chana','veg','1 katori',180,10.0),('Plain curd','veg','100 g',62,3.5),
 ('Paneer','veg','100 g',265,18.0),('Tofu','veg','100 g',85,10.0),('Poha','veg','1 cup',180,4.0),
 ('Idli','veg','2 medium',120,4.0),('Sambar','veg','1 katori',110,5.0),('Oats','veg','40 g dry',150,5.0),
 ('Grilled chicken','non_veg','100 g',165,31.0),('Grilled fish','non_veg','100 g',150,24.0),
 ('Boiled egg','eggetarian','1 large',78,6.3),('Egg whites','eggetarian','3 large',51,10.8);

create table ops.programs (
  id uuid primary key default gen_random_uuid(), kind text not null check(kind in ('workout','diet')),
  name text not null check(length(trim(name)) between 1 and 100), definition jsonb not null,
  author uuid not null, updated_at timestamptz not null default now(),
  check(jsonb_typeof(definition)='array' and jsonb_array_length(definition) between 1 and 60)
);
create table ops.assignments (
  id uuid primary key default gen_random_uuid(), template_id uuid not null references ops.programs,
  member_id uuid not null references ops.members, author uuid not null,
  name text not null, kind text not null check(kind in ('workout','diet')), definition jsonb not null,
  assigned_on date not null default ops.today(), active boolean not null default true
);
create unique index one_current_program on ops.assignments(member_id,kind) where active;
create table ops.workout_logs (
  id uuid primary key default gen_random_uuid(), assignment_id uuid not null references ops.assignments, member_id uuid not null references ops.members,
  day date not null default ops.today(), entry integer not null check(entry>=0), logged_at timestamptz not null default now(),
  unique(assignment_id,day,entry)
);
create table ops.measurements (
  id uuid primary key default gen_random_uuid(), member_id uuid not null references ops.members, taken_on date not null,
  weight_kg numeric(5,1) check(weight_kg between 20 and 400), body_fat numeric(4,1) check(body_fat between 1 and 75),
  chest numeric(5,1) check(chest between 1 and 350), waist numeric(5,1) check(waist between 1 and 350),
  hips numeric(5,1) check(hips between 1 and 350), arm numeric(5,1) check(arm between 1 and 350), thigh numeric(5,1) check(thigh between 1 and 350),
  photo_keys text[] not null default '{}', actor uuid not null,
  check(num_nonnulls(weight_kg,body_fat,chest,waist,hips,arm,thigh)>0)
);
create index measurements_member_date on ops.measurements(member_id,taken_on);

create function ops.monthly_expenses(target_day date default ops.today()) returns void language sql set search_path=''
as $$
insert into ops.expenses(category,mode,amount_paise,day,note,actor,state,source_id)
select e.category,e.mode,e.amount_paise,target_day,e.note,e.actor,'draft',e.id
from ops.expenses e where e.recurring and e.state='recorded' and e.day<target_day and e.source_id is null and
  least(extract(day from e.day),extract(day from (date_trunc('month',target_day::timestamp)+interval '1 month -1 day')))=extract(day from target_day)
on conflict(source_id,day) do nothing
$$;
do $$begin if exists(select from pg_extension where extname='pg_cron') then
  execute $job$select cron.schedule('kd-operations-expense-drafts','35 0 * * *','select ops.monthly_expenses()')$job$;
end if; end$$;

create function ops.report(kind text, lo date, hi date) returns jsonb language plpgsql stable set search_path=''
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
        coalesce((select sum(i.total_paise) from ops.invoices i where i.voided_at is null
        and i.issued_on between greatest(lo,d::date) and least(hi,(d+interval '1 month -1 day')::date)),0) invoiced_paise,
        coalesce((select sum(ops.balance(i.id)) from ops.invoices i where i.voided_at is null
        and i.issued_on between greatest(lo,d::date) and least(hi,(d+interval '1 month -1 day')::date)),0) dues_paise
      from generate_series(date_trunc('month',lo::timestamp),date_trunc('month',hi::timestamp),interval '1 month') d)x),'[]'),
      'breakdown',coalesce((select jsonb_agg(to_jsonb(x)) from (select p.mode,coalesce(s.display_name,'Former staff') staff,i.item,
        sum(p.amount_paise) collected_paise,count(*) payments from ops.payments p join ops.invoices i on i.id=p.invoice_id
        left join public.profiles s on s.id=p.actor where p.status='confirmed' and (p.received_at at time zone 'Asia/Kolkata')::date between lo and hi
        group by p.mode,s.display_name,i.item order by collected_paise desc)x),'[]')) into out;
  when 'membership' then
    select jsonb_build_object('months',coalesce((select jsonb_agg(to_jsonb(x)) from (
      select d::date as month,
        (select count(distinct a.member_id) from ops.access a where a.kind='base' and a.enabled and least(hi,(d+interval '1 month -1 day')::date)<@a.period) active_members,
        (select count(*) from ops.memberships m where m.kind='base' and m.previous_id is null and m.start_on between greatest(lo,d::date) and least(hi,(d+interval '1 month -1 day')::date)) new_memberships,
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

create function ops.read_reporting(section text, filters jsonb) returns jsonb language plpgsql stable set search_path=''
as $$
declare member uuid:=nullif(filters->>'id','')::uuid; staff_role text:=ops.role();
  lo date:=coalesce(nullif(filters->>'from','')::date,ops.today()-30);
  hi date:=coalesce(nullif(filters->>'to','')::date,ops.today());
  filter_kind text:=filters->>'kind'; out jsonb;
begin
  case section
  when 'report' then return ops.report(coalesce(filter_kind,'revenue'),lo,hi);
  when 'expenses' then
    perform ops.require(array['owner']);
    select coalesce(jsonb_agg(to_jsonb(x)),'[]') into out from (select * from ops.expenses where day between lo and hi
      order by day desc,id limit least(100,greatest(1,coalesce((filters->>'limit')::int,40))) offset greatest(0,coalesce((filters->>'offset')::int,0)))x;
  when 'library' then
    perform ops.require(array['owner','manager','trainer']);
    select jsonb_build_object('exercises',(select jsonb_agg(to_jsonb(x) order by muscle,name) from ops.exercises x),
      'foods',(select jsonb_agg(to_jsonb(x) order by name) from ops.foods x)) into out;
  when 'programs' then
    perform ops.require(array['owner','manager','trainer']);
    if member is not null and not ops.member_visible(member) then raise insufficient_privilege; end if;
    return jsonb_build_object('templates',coalesce((select jsonb_agg(to_jsonb(x)) from (select q.* from ops.programs q
      where (filter_kind is null or q.kind=filter_kind) and (staff_role<>'trainer' or author=auth.uid()) order by updated_at desc limit 60)x),'[]'),
      'assignments',coalesce((select jsonb_agg(to_jsonb(x)) from (select a.*,m.full_name from ops.assignments a join ops.members m on m.id=a.member_id
        where (member is null or a.member_id=member) and (staff_role<>'trainer' or ops.member_visible(a.member_id)) and active
          and (filter_kind is null or a.kind=filter_kind) order by a.assigned_on desc limit 60)x),'[]'));
  when 'measurements','self_health' then
    if section='self_health' then member:=ops.own_member();
      if member is null then return jsonb_build_object('measurements','[]'::jsonb,'programs','[]'::jsonb,'completed','[]'::jsonb); end if;
    else
      perform ops.require(array['owner','manager','trainer']);
      if not ops.member_visible(member) then raise insufficient_privilege; end if;
    end if;
    select coalesce(jsonb_agg(to_jsonb(x)),'[]') into out from
      (select * from ops.measurements m where member_id=member order by taken_on desc,id limit 100)x;
    if section='self_health' then
      return jsonb_build_object('measurements',out,'programs',coalesce((select jsonb_agg(to_jsonb(a)-'author') from ops.assignments a where member_id=member and active),'[]'),
        'completed',coalesce((select jsonb_agg(to_jsonb(l)) from ops.workout_logs l where member_id=member and day>=ops.today()-30),'[]'));
    end if;
  else return null;
  end case;
  return out;
end$$;

create function ops.validate_program(data jsonb, kind text) returns void language plpgsql immutable set search_path=''
as $$
declare block jsonb; item jsonb;
begin
  if jsonb_typeof(data) is distinct from 'array' or jsonb_array_length(data) not between 1 and 60 then raise invalid_parameter_value; end if;
  for block in select value from jsonb_array_elements(data) loop
    if length(trim(coalesce(block->>'title',''))) not between 1 and 100 or jsonb_typeof(block->'items') is distinct from 'array'
      or jsonb_array_length(block->'items') not between 1 and 60 then raise invalid_parameter_value; end if;
    for item in select value from jsonb_array_elements(block->'items') loop
      if length(trim(coalesce(item->>'name',''))) not between 1 and 100 or
        (kind='workout' and (coalesce(item->>'sets','')='' or coalesce(item->>'reps','')='')) then raise invalid_parameter_value; end if;
    end loop;
  end loop;
end$$;

create function ops.write_reporting(action text, p jsonb) returns jsonb language plpgsql set search_path=''
as $$
declare uid uuid:=auth.uid(); member uuid:=nullif(p->>'member_id','')::uuid; row_id uuid:=nullif(p->>'id','')::uuid;
  old jsonb; updated jsonb; note text:=nullif(trim(p->>'reason'),''); v_day date:=coalesce(nullif(p->>'day','')::date,ops.today());
  t ops.programs; a ops.assignments; expense_row ops.expenses; data jsonb; entry_index int;
begin
  case action
  when 'expense.save','expense.void' then
    perform ops.require(array['owner']);
    if row_id is not null then select * into strict expense_row from ops.expenses where id=row_id and state<>'void' for update; old:=to_jsonb(expense_row); end if;
    if action='expense.void' then
      if row_id is null or note is null then raise invalid_parameter_value; end if;
      update ops.expenses e set state='void',note=note||coalesce(E'\n'||e.note,'') where id=row_id returning to_jsonb(e) into updated;
    else
      if row_id is not null and expense_row.state='recorded' then
        raise exception using errcode='P0409',message='Void a recorded expense with a reason before entering its replacement.'; end if;
      if v_day>ops.today() then raise invalid_parameter_value; end if;
      insert into ops.expenses as e(id,category,mode,amount_paise,day,note,actor,recurring,state)
        values(coalesce(row_id,gen_random_uuid()),p->>'category',p->>'mode',(p->>'amount_paise')::bigint,v_day,
          nullif(trim(p->>'note'),''),uid,coalesce((p->>'recurring')::boolean,false),'recorded')
        on conflict(id) do update set category=excluded.category,mode=excluded.mode,amount_paise=excluded.amount_paise,day=excluded.day,
          note=excluded.note,actor=excluded.actor,recurring=excluded.recurring,state=excluded.state returning to_jsonb(e) into updated;
    end if;
    perform ops.audit(action,'expense',(updated->>'id')::uuid,old,updated,note);
  when 'program.save' then
    perform ops.require(array['owner','manager','trainer']);
    data:=p->'definition';
    perform ops.validate_program(data,p->>'kind');
    if row_id is not null then
      select * into strict t from ops.programs where id=row_id for update;
      if ops.role()='trainer' and t.author<>uid then raise insufficient_privilege; end if;
      old:=to_jsonb(t);
    end if;
    insert into ops.programs as t2(id,kind,name,definition,author) values(coalesce(row_id,gen_random_uuid()),p->>'kind',trim(p->>'name'),data,uid)
      on conflict(id) do update set kind=excluded.kind,name=excluded.name,definition=excluded.definition,updated_at=now() returning to_jsonb(t2) into updated;
    perform ops.audit(action,'program',(updated->>'id')::uuid,old,updated);
  when 'program.assign' then
    perform ops.require(array['owner','manager','trainer']);
    if not ops.member_visible(member) then raise insufficient_privilege; end if;
    perform 1 from ops.members where id=member and archived_at is null for update;
    if not found then raise no_data_found; end if;
    select * into strict t from ops.programs where id=row_id and (ops.role()<>'trainer' or author=uid);
    data:=coalesce(p->'definition',t.definition);
    perform ops.validate_program(data,t.kind);
    update ops.assignments set active=false where member_id=member and kind=t.kind and active;
    insert into ops.assignments as x(template_id,member_id,author,name,kind,definition)
      values(t.id,member,uid,t.name,t.kind,data) returning to_jsonb(x) into updated;
    perform ops.audit(action,'assignment',(updated->>'id')::uuid,null,updated);
  when 'program.customise' then
    perform ops.require(array['owner','manager','trainer']);
    select * into strict a from ops.assignments where id=row_id and active for update;
    if not ops.member_visible(a.member_id) then raise insufficient_privilege; end if;
    data:=p->'definition';
    perform ops.validate_program(data,a.kind);
    update ops.assignments x set definition=data where id=row_id returning to_jsonb(x) into updated;
    perform ops.audit(action,'assignment',row_id,to_jsonb(a),updated);
  when 'self.workout_done' then
    member:=ops.own_member();
    if member is null then raise insufficient_privilege; end if;
    select * into strict a from ops.assignments where id=row_id and member_id=member and kind='workout' and active;
    entry_index:=(p->>'entry')::int;
    if entry_index<0 or entry_index>=jsonb_array_length(a.definition) then raise invalid_parameter_value; end if;
    insert into ops.workout_logs as x(assignment_id,member_id,entry) values(row_id,member,entry_index)
      on conflict(assignment_id,day,entry) do update set logged_at=x.logged_at returning to_jsonb(x) into updated;
  when 'measurement.save' then
    perform ops.require(array['owner','manager','trainer']);
    if not ops.member_visible(member) or v_day>ops.today() then raise insufficient_privilege; end if;
    insert into ops.measurements as x(member_id,taken_on,weight_kg,body_fat,chest,waist,hips,arm,thigh,actor)
      values(member,v_day,nullif(p->>'weight_kg','')::numeric,nullif(p->>'body_fat','')::numeric,nullif(p->>'chest','')::numeric,
      nullif(p->>'waist','')::numeric,nullif(p->>'hips','')::numeric,nullif(p->>'arm','')::numeric,nullif(p->>'thigh','')::numeric,uid)
      returning to_jsonb(x) into updated;
    perform ops.audit(action,'measurement',(updated->>'id')::uuid,null,updated);
  else return null;
  end case;
  return updated;
end$$;

create or replace function ops.read_extra(section text, filters jsonb) returns jsonb language sql stable set search_path='' as
$$select coalesce(ops.read_reception(section,filters),ops.read_self(section,filters),ops.read_reporting(section,filters))$$;
create or replace function ops.write_extra(action text, payload jsonb) returns jsonb language sql set search_path='' as
$$select coalesce(ops.write_reception(action,payload),ops.write_self(action,payload),ops.write_reporting(action,payload))$$;

do $$declare rel text; begin
  for rel in select tablename from pg_tables where schemaname='ops' loop execute format('alter table ops.%I enable row level security',rel); end loop;
end$$;
revoke all on all tables in schema ops from public,anon,authenticated,service_role;
revoke all on all functions in schema ops from public,anon,authenticated,service_role;
