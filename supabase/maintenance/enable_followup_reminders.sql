-- Optional automatic follow-up drafts. Messages still require a staff action.
do $$begin
  if exists(select from pg_available_extensions where name='pg_cron') then
    execute 'create extension if not exists pg_cron with schema pg_catalog';
    execute $job$select cron.schedule('kd-operations-followups','30 0 * * *','select ops.generate_tasks()')$job$;
  end if;
end$$;
