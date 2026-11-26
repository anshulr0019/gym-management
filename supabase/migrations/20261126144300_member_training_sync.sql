create table private.training_journals (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  version integer not null check (version > 0),
  snapshot jsonb not null check (jsonb_typeof(snapshot) = 'object' and octet_length(snapshot::text) <= 2500000),
  saved_at timestamptz not null default now()
);
alter table private.training_journals enable row level security;
revoke all on private.training_journals from public, anon, authenticated;

create function public.read_training_journal() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  actor uuid := private.require_member();
  journal private.training_journals;
begin
  select * into journal from private.training_journals where user_id = actor;
  return jsonb_build_object('version', coalesce(journal.version, 0), 'snapshot', journal.snapshot, 'savedAt', journal.saved_at);
end;
$$;

create function public.write_training_journal(expected_version integer, journal_snapshot jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := private.require_member();
  journal private.training_journals;
  key text;
begin
  if expected_version is null or expected_version < 0 or journal_snapshot is null
    or jsonb_typeof(journal_snapshot) <> 'object' or octet_length(journal_snapshot::text) > 2500000 then
    raise exception using errcode = '22023', message = 'Invalid training journal.';
  end if;
  foreach key in array array['profiles','workouts','favourites','customExercises','foodLogs','nutritionGoals','customFoods'] loop
    if jsonb_typeof(journal_snapshot -> key) is distinct from 'array' then
      raise exception using errcode = '22023', message = 'Invalid training journal.';
    end if;
  end loop;

  perform pg_advisory_xact_lock(hashtextextended('training-journal:' || actor::text, 0));
  select * into journal from private.training_journals where user_id = actor;
  if coalesce(journal.version, 0) <> expected_version then
    raise exception using errcode = 'P0409', message = 'Another device just synced. Try again.';
  end if;
  if journal.snapshot is distinct from journal_snapshot then
    insert into private.training_journals (user_id, version, snapshot)
    values (actor, expected_version + 1, journal_snapshot)
    on conflict (user_id) do update
      set version = excluded.version, snapshot = excluded.snapshot, saved_at = excluded.saved_at
    returning * into journal;
  end if;
  return jsonb_build_object('version', journal.version, 'snapshot', null, 'savedAt', journal.saved_at);
end;
$$;

revoke execute on function public.read_training_journal(), public.write_training_journal(integer, jsonb) from public, anon, authenticated;
grant execute on function public.read_training_journal(), public.write_training_journal(integer, jsonb) to authenticated;
