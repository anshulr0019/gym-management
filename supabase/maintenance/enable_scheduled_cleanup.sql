-- Optional maintenance. Run after migrations when the owner has approved the retention schedule.
do $schedule$
begin
  if exists(select 1 from pg_available_extensions where name='pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('kd-queue-media','0 * * * *',$job$ select private.queue_expired_media() $job$);
  end if;
  if to_regclass('vault.decrypted_secrets') is null
     and exists(select 1 from pg_available_extensions where name='supabase_vault') then
    create schema if not exists vault;
    create extension if not exists supabase_vault with schema vault;
  end if;
  if exists(select 1 from pg_extension where extname='pg_cron')
     and exists(select 1 from pg_available_extensions where name='pg_net')
     and to_regclass('vault.decrypted_secrets') is not null then
    create extension if not exists pg_net with schema extensions;
    perform cron.schedule('kd-delete-media','7,22,37,52 * * * *',$job$
      select net.http_post(
        url := (select decrypted_secret from vault.decrypted_secrets where name='kd_cleanup_url'),
        headers := jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||(select decrypted_secret from vault.decrypted_secrets where name='kd_cleanup_secret')),
        body := '{}'::jsonb,
        timeout_milliseconds := 60000
      )
      where exists(select 1 from vault.decrypted_secrets where name='kd_cleanup_url')
        and exists(select 1 from vault.decrypted_secrets where name='kd_cleanup_secret')
        and exists(select 1 from private.media_deletions where next_attempt_at<=now());
    $job$);
  end if;
end
$schedule$;

do $$begin
  if to_regnamespace('cron') is not null then
    perform cron.schedule('kd-operations-reception-cleanup','45 0 * * *',
      'delete from public.reception_events where occurred_at<now()-interval ''7 days''; delete from ops.reception_use where expires_at<now()-interval ''1 day'';');
  end if;
end$$;
