-- The Calendar module's jobs: an event that takes sign-ups in the app can
-- have jobs, like "Concessions", "Setup" and "Teardown" at an FLL event,
-- and people sign up for a job instead of the event as a whole. See
-- src/modules/calendar/data.ts.
--
-- Like calendar_signups (..._calendar_signups.sql), event_id is Google
-- Calendar's id for the event, which the database can't see. The app checks
-- that the event takes sign-ups and hasn't ended.
--
-- Who can do what:
--   - Everyone on the team sees the jobs.
--   - Student leaders, mentors and admins add and remove them. Removing a
--     job removes its sign-ups too.
--   - Nobody changes a job: remove it and add it again.
--
-- There are no limits on how many people sign up for a job yet. A limit
-- would have to be checked here, not only in the app.
--
-- This runs after ..._student_leaders.sql, which makes private.is_leader().

create table public.calendar_jobs (
  id uuid primary key default gen_random_uuid(),
  -- The same kind of id as calendar_signups.event_id.
  event_id text not null check (char_length(event_id) between 1 and 1024 and event_id ~ '^[A-Za-z0-9_-]+$'),
  -- The app allows the same lengths (JOB_LIMITS in src/modules/calendar/data.ts).
  name text not null check (char_length(trim(name)) between 1 and 40),
  -- When the job is, like "9 AM – 1 PM", or '' for the whole event.
  shift text not null default '' check (char_length(shift) <= 40),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references public.members (id) on delete set null,
  -- So a sign-up's job can be checked to be on the same event (below).
  unique (id, event_id)
);

-- No two jobs on one event with the same name.
create unique index calendar_jobs_name on public.calendar_jobs (event_id, lower(trim(name)));

alter table public.calendar_jobs enable row level security;

-- Signed-out visitors get nothing. Signed-in people get what the rules allow.
revoke all on table public.calendar_jobs from anon, authenticated;
grant select, insert, delete on table public.calendar_jobs to authenticated;

-- New jobs show up for everyone straight away.
alter publication supabase_realtime add table public.calendar_jobs;

create policy "Members can see the jobs"
  on public.calendar_jobs for select to authenticated
  using ((select private.is_member()));

create policy "Leaders add jobs as themselves"
  on public.calendar_jobs for insert to authenticated
  with check ((select private.is_leader()) and created_by = (select auth.uid()));

create policy "Leaders remove jobs"
  on public.calendar_jobs for delete to authenticated
  using ((select private.is_leader()));

-- Each sign-up can be for a job: null for the event as a whole, as before.
-- The job has to be on the same event, and removing it removes its sign-ups.
-- The policies in ..._calendar_signups.sql cover this column too: students
-- sign only themselves up, for any job.
alter table public.calendar_signups add column job_id uuid;
alter table public.calendar_signups
  add constraint calendar_signups_job foreign key (job_id, event_id)
  references public.calendar_jobs (id, event_id) on delete cascade;

-- One person can take several jobs at one event (setup and teardown), but
-- each job only once, and the event as a whole only once.
alter table public.calendar_signups drop constraint calendar_signups_event_id_created_by_key;
create unique index calendar_signups_once on public.calendar_signups (event_id, created_by) where job_id is null;
create unique index calendar_signups_once_per_job on public.calendar_signups (job_id, created_by) where job_id is not null;
