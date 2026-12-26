-- The print board: BOM parts waiting for the 3D printer, being printed, and
-- printed (src/modules/printing/).
--
-- Students run the printer, so anyone on the team can add a part, write down
-- its filament and settings, start it, and say how it came out. Student
-- leaders and mentors can take any job off the board; everyone else only
-- jobs they added themselves.
--
-- A job goes Ready to print -> Printing -> Printed. Prints that fail leave it
-- Ready to print until enough good ones are made.

create table public.printing_jobs (
  id uuid primary key default gen_random_uuid(),
  part_id uuid not null references public.bom_parts (id) on delete cascade,
  -- How many good ones are wanted, how many are made, and how many failed.
  quantity integer not null check (quantity between 1 and 999),
  printed integer not null default 0 check (printed >= 0),
  failed integer not null default 0 check (failed between 0 and 9999),
  status text not null default 'ready' check (status in ('ready', 'printing', 'printed')),
  -- Like "PETG, black".
  filament text not null check (char_length(trim(filament)) between 1 and 100),
  -- Like "4 walls, 40% infill, supports".
  settings text check (char_length(trim(settings)) between 1 and 500),
  -- What went wrong the last time one failed, so the next person can avoid it.
  problem text check (char_length(trim(problem)) between 1 and 300),
  -- When the status last changed, and who changed it. Filled in by the trigger below.
  status_at timestamptz not null default now(),
  status_by uuid default auth.uid() references public.members (id) on delete set null,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references public.members (id) on delete set null,
  -- Printed means all of them are made, and only then.
  constraint printing_jobs_finished check (printed <= quantity and (status = 'printed') = (printed = quantity))
);

create index on public.printing_jobs (part_id);

alter table public.printing_jobs enable row level security;

-- Signed-out visitors get nothing. Signed-in people can only write the
-- columns below: who did something, and when, is filled in for them.
revoke all on table public.printing_jobs from anon, authenticated;
grant select, delete on table public.printing_jobs to authenticated;
grant insert (part_id, quantity, filament, settings),
  update (quantity, printed, failed, status, filament, settings, problem)
  on table public.printing_jobs to authenticated;

-- Changes from other people show up in the app straight away.
alter publication supabase_realtime add table public.printing_jobs;

create policy "Members can read print jobs"
  on public.printing_jobs for select to authenticated
  using ((select private.is_member()));

create policy "Members can add print jobs"
  on public.printing_jobs for insert to authenticated
  with check ((select private.is_member()));

create policy "Members can change print jobs"
  on public.printing_jobs for update to authenticated
  using ((select private.is_member()))
  with check ((select private.is_member()));

create policy "Leaders can delete print jobs, and members their own"
  on public.printing_jobs for delete to authenticated
  using ((select private.is_leader()) or ((select private.is_member()) and created_by = (select auth.uid())));

-- When a job's status changes: note when and who.
create function private.printing_job_status()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status is distinct from old.status then
    new.status_at := now();
    new.status_by := auth.uid();
  end if;
  return new;
end;
$$;

create trigger printing_job_status
  before update on public.printing_jobs
  for each row execute function private.printing_job_status();
