begin;
\ir ../maintenance/cleanup_functions.sql
select '1..1';

insert into auth.users(id,email) values
  ('f1000000-0000-4000-8000-000000000001','owner-test@example.invalid'),
  ('f1000000-0000-4000-8000-000000000002','member-test@example.invalid'),
  ('f1000000-0000-4000-8000-000000000003','new-test@example.invalid'),
  ('f1000000-0000-4000-8000-000000000004','banned-test@example.invalid'),
  ('f1000000-0000-4000-8000-000000000005','second-test@example.invalid');
insert into public.profiles(id,handle,display_name,division,bodyweight_kg,role,status) values
  ('f1000000-0000-4000-8000-000000000001','kdtestowner','Fixture owner','men',80,'owner','active'),
  ('f1000000-0000-4000-8000-000000000002','kdtestmember','Fixture member','men',75,'member','active'),
  ('f1000000-0000-4000-8000-000000000003','kdtestnew','Fixture new','open',70,'user','active'),
  ('f1000000-0000-4000-8000-000000000004','kdtestbanned','Fixture banned','men',75,'member','banned'),
  ('f1000000-0000-4000-8000-000000000005','kdtestsecond','Fixture second','men',77,'member','active');
insert into public.join_codes(code_hash,encrypted_code,expires_at)
values(repeat('b',64),repeat('fixture',5),now()+interval '1 day');
insert into public.lifts(id,user_id,lift_type_id,weight_kg,reps,bodyweight_kg,division,performed_on,video_key,poster_key,alt,status,is_pr)
select data.id::uuid,data.athlete::uuid,t.id,data.weight,data.reps,75,'men',
  (now() at time zone 'Asia/Kolkata')::date-data.days,'media/'||data.id,'media/'||data.id,'Fixture proof',data.status::public.lift_status,true
from public.lift_types t cross join (values
 ('f2000000-0000-4000-8000-000000000001','f1000000-0000-4000-8000-000000000002',170,1,3,'unverified'),
 ('f2000000-0000-4000-8000-000000000002','f1000000-0000-4000-8000-000000000005',150,1,2,'verified'),
 ('f2000000-0000-4000-8000-000000000003','f1000000-0000-4000-8000-000000000002',150,1,5,'verified'),
 ('f2000000-0000-4000-8000-000000000004','f1000000-0000-4000-8000-000000000002',200,5,3,'verified'),
 ('f2000000-0000-4000-8000-000000000005','f1000000-0000-4000-8000-000000000004',550,1,5,'verified')
) data(id,athlete,weight,reps,days,status) where t.slug='deadlift';
insert into public.stories(id,user_id,kind,media_key,alt,created_at,expires_at) values
 ('f3000000-0000-4000-8000-000000000001','f1000000-0000-4000-8000-000000000002','photo','stories/f3000000-0000-4000-8000-000000000001','Old fixture',now()-interval '24 hours',now()),
 ('f3000000-0000-4000-8000-000000000002','f1000000-0000-4000-8000-000000000002','photo','stories/f3000000-0000-4000-8000-000000000002','Active fixture',now()-interval '23 hours',now()+interval '1 hour');
insert into public.posts(id,user_id,kind,visibility,featured) values
 ('f4000000-0000-4000-8000-000000000001','f1000000-0000-4000-8000-000000000002','progress','public',true),
 ('f4000000-0000-4000-8000-000000000002','f1000000-0000-4000-8000-000000000002','physique','members',false);

set local role anon;
do $$
begin
  if (select count(*) from public.posts where id::text like 'f4000000-%') <> 1 then raise exception 'Anonymous posts visibility failed'; end if;
  if exists(select 1 from public.leaderboard() where video_key is not null or poster_key is not null or bodyweight_kg is not null or not verified) then
    raise exception 'Public leaderboard leaked private data or provisional content';
  end if;
  if (select handle from public.leaderboard() where rank=1) is distinct from 'kdtestmember' then raise exception 'Rank tie was not broken by performance date'; end if;
  begin perform 1 from public.profiles; raise exception 'Anon read profile table'; exception when insufficient_privilege then null; end;
end $$;

reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','f1000000-0000-4000-8000-000000000002',true);
do $$
begin
  if (select count(*) from public.profiles) <> 1 then raise exception 'Member could read another profile through the base table'; end if;
  if (select count(*) from public.join_codes) <> 0 then raise exception 'Member read join codes'; end if;
  begin update public.profiles set role='owner'; raise exception 'Role escalation permitted'; exception when insufficient_privilege then null; end;
  begin perform private.require_owner(); raise exception 'Private schema callable directly'; exception when insufficient_privilege then null; end;
  begin perform public.studio_command('lift-remove','{"id":"f2000000-0000-4000-8000-000000000001","reason":"fixture","category":"fake"}'); raise exception 'Owner moderation callable by member'; exception when insufficient_privilege then null; end;
  begin perform public.take_otp_slot(repeat('a',64)); raise exception 'Member accessed delivery limiter'; exception when insufficient_privilege then null; end;
  begin perform bodyweight_kg from public.lifts; raise exception 'Private bodyweight leaked'; exception when insufficient_privilege then null; end;
  if not exists(select 1 from public.leaderboard('deadlift','men','all','absolute',null,false) where rank=1 and awaiting and not verified and video_key is null)
    then raise exception 'Provisional lift received a podium slot'; end if;
  if (select count(*) from public.active_stories() as story where story->>'id' like 'f3000000-%')<>1 then raise exception 'Story expiry filtering failed'; end if;
  if public.media_access('stories/f3000000-0000-4000-8000-000000000001') then raise exception 'Expired story media was accessible'; end if;
  if not public.media_access('stories/f3000000-0000-4000-8000-000000000002') then raise exception 'Active story media was inaccessible'; end if;
  perform public.report_content('lift','f2000000-0000-4000-8000-000000000002','Wrong weight or bad form','Test report');
  begin perform public.report_content('lift','f2000000-0000-4000-8000-000000000002','Wrong weight or bad form','Test report'); raise exception 'Duplicate report permitted'; exception when unique_violation then null; end;
end $$;

select set_config('request.jwt.claim.sub','f1000000-0000-4000-8000-000000000003',true);
do $$ begin
  if public.join_gym(repeat('c',64))<>'invalid' or public.join_gym(repeat('b',64))<>'joined' then raise exception 'Join code flow failed'; end if;
  if (select role from public.profiles where id=auth.uid())<>'member' then raise exception 'Join code did not approve membership'; end if;
end $$;

select set_config('request.jwt.claim.sub','f1000000-0000-4000-8000-000000000004',true);
do $$ begin
  begin perform public.active_stories(); raise exception 'Suspended member can view stories'; exception when insufficient_privilege then null; end;
  if public.media_access('stories/f3000000-0000-4000-8000-000000000002') then raise exception 'Suspended member can open media'; end if;
end $$;

select set_config('request.jwt.claim.sub','f1000000-0000-4000-8000-000000000001',true);
do $$ begin
  perform public.studio_command('lift-verify','{"id":"f2000000-0000-4000-8000-000000000001"}');
  if (select status from public.lifts where id='f2000000-0000-4000-8000-000000000001')<>'verified' then raise exception 'Lift verification failed'; end if;
  perform public.studio_command('lift-remove','{"id":"f2000000-0000-4000-8000-000000000001","reason":"Edited test video","category":"fake"}');
  if exists(select 1 from public.leaderboard('deadlift','men','all','absolute',null,false) where lift_id='f2000000-0000-4000-8000-000000000001') then
    raise exception 'Removed lift still ranked'; end if;
  if not exists(select 1 from public.audit_log where action='lift-remove' and reason='Edited test video') then raise exception 'Removal not audited'; end if;
  if (select fake_strikes from public.studio_members('kdtestmember'))<>1 then raise exception 'Fake strike not recorded'; end if;
end $$;
select set_config('request.jwt.claim.sub','f1000000-0000-4000-8000-000000000002',true);
do $$ begin
  if not exists(select 1 from public.notifications where type='lift_removed' and payload->>'reason'='Edited test video') then raise exception 'Member removal notification not recorded'; end if;
end $$;

reset role;
set local role service_role;
do $$ begin
  for attempt in 1..5 loop
    if not public.take_otp_slot(repeat('a',64)) then raise exception 'OTP request rejected before the fifth'; end if;
  end loop;
  if public.take_otp_slot(repeat('a',64)) then raise exception 'Sixth OTP request was accepted'; end if;
end $$;

reset role;
do $$ begin
  perform private.queue_expired_media();
  if exists(select 1 from public.stories where id='f3000000-0000-4000-8000-000000000001') then raise exception 'Expired story row was not removed'; end if;
  if not exists(select 1 from private.media_deletions where key='stories/f3000000-0000-4000-8000-000000000001') then raise exception 'Expired story media was not queued'; end if;
end $$;

insert into private.media_uploads(id,user_id,key,purpose,mime,bytes,state) values
 ('f8000000-0000-4000-8000-000000000001','f1000000-0000-4000-8000-000000000002','media/f8000000-0000-4000-8000-000000000001','lift_video','video/mp4',1000,'ready'),
 ('f8000000-0000-4000-8000-000000000002','f1000000-0000-4000-8000-000000000002','media/f8000000-0000-4000-8000-000000000002','lift_poster','image/webp',1000,'ready');
set local role authenticated;
select set_config('request.jwt.claim.sub','f1000000-0000-4000-8000-000000000005',true);
do $$
declare lift_type uuid := (select id from public.lift_types where slug='deadlift');
begin
  begin perform public.submit_lift(lift_type,222.5,1,80,(now() at time zone 'Asia/Kolkata')::date,
    'f8000000-0000-4000-8000-000000000001','f8000000-0000-4000-8000-000000000002','Test video proof','');
    raise exception 'Another member reused proof media'; exception when invalid_parameter_value then null; end;
end $$;
select set_config('request.jwt.claim.sub','f1000000-0000-4000-8000-000000000002',true);
do $$
declare lift_type uuid := (select id from public.lift_types where slug='deadlift'); saved jsonb;
begin
  saved := public.submit_lift(lift_type,222.5,1,75,(now() at time zone 'Asia/Kolkata')::date,
    'f8000000-0000-4000-8000-000000000001','f8000000-0000-4000-8000-000000000002','Test video proof','');
  if saved->>'pr' is distinct from 'true' then raise exception 'New lift PR did not register'; end if;
  if not exists(select 1 from public.lifts where id=(saved->>'id')::uuid and status='unverified') then raise exception 'New lift not saved as unverified'; end if;
end $$;
reset role;

select 'ok 1 - RLS, owner moderation, ranking, invite, rate limit and story expiry';
rollback;
