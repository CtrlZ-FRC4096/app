-- The Calendar module's jobs get a limit: how many people a job needs, like
-- 2 for Concessions (AM), the way the team's SignUpGenius sheets do it.
-- Once a job is full, nobody else can sign up for it. See
-- src/modules/calendar/data.ts.
--
--   spots  How many people the job needs, 1 to 100, or null for no limit.
--          The app allows the same (JOB_LIMITS in data.ts).
--
-- Student leaders, mentors and admins can change a job's spots (and only
-- that: a job's name and time still can't change). Lowering it below how
-- many have signed up keeps everyone already on it; nobody new gets on.
--
-- The limit is checked here, by a trigger, not only by the app hiding the
-- Sign up button. The trigger locks the job while it counts, so two people
-- signing up for the last spot at once can't both get it.
--
-- This runs after ..._calendar_jobs.sql, which makes calendar_jobs.

alter table public.calendar_jobs
  add column spots integer check (spots between 1 and 100);

grant update (spots) on table public.calendar_jobs to authenticated;

create policy "Leaders change a job's spots"
  on public.calendar_jobs for update to authenticated
  using ((select private.is_leader()))
  with check ((select private.is_leader()));

-- Refuse a sign-up for a job that's full. security definer so it counts
-- every sign-up for the job, whoever is signing up.
create function private.job_has_room()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  job_spots integer;
begin
  if new.job_id is null then
    return new;
  end if;
  -- Lock the job, so sign-ups for it go one at a time.
  select spots into job_spots from public.calendar_jobs where id = new.job_id for update;
  if job_spots is not null
    and (select count(*) from public.calendar_signups where job_id = new.job_id) >= job_spots
  then
    raise exception 'This role is full. Pick another role, or ask a student leader or mentor to add a spot.';
  end if;
  return new;
end;
$$;

revoke all on function private.job_has_room() from public;

create trigger job_has_room
  before insert on public.calendar_signups
  for each row execute function private.job_has_room();
