-- Projects on the Task board: a bigger job, like "Intake v2", made of
-- tasks. Each task can be in one project. The board shows how many of a
-- project's tasks are done as a bar. A project can point at the BOM system
-- it's about, so the page can link straight to it.
--
-- Who can do what (the same as tasks):
--   members                         see every project
--   student leaders, mentors,       add, edit, finish and delete projects,
--   admins                          and put tasks in them
--
-- Deleting a project keeps its tasks: they move to "Other tasks".

create table public.task_projects (
  id uuid primary key default gen_random_uuid(),
  -- The app allows the same lengths (TITLE_LIMIT and DETAILS_LIMIT in
  -- src/modules/tasks/data.ts).
  name text not null check (char_length(name) between 1 and 120),
  details text not null default '' check (char_length(details) <= 1000),
  -- Both optional. Kept so the board can draw a timeline later.
  start_date date,
  due_date date,
  -- The BOM system it's about, such as Intake, or null. Deleting the system
  -- keeps the project.
  bom_system_id uuid references public.bom_systems (id) on delete set null,
  -- When a leader marked it done; null while it's going. The trigger below
  -- uses the database's own time.
  done_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references public.members (id) on delete set null,
  constraint task_projects_dates check (start_date is null or due_date is null or start_date <= due_date)
);

alter table public.task_projects enable row level security;

revoke all on table public.task_projects from anon, authenticated;
grant select, insert, update, delete on table public.task_projects to authenticated;

alter publication supabase_realtime add table public.task_projects;

create policy "Members can see every project"
  on public.task_projects for select to authenticated
  using ((select private.is_member()));

create policy "Leaders can add projects as themselves"
  on public.task_projects for insert to authenticated
  with check ((select private.is_leader()) and created_by = (select auth.uid()));

create policy "Leaders can change projects"
  on public.task_projects for update to authenticated
  using ((select private.is_leader()))
  with check ((select private.is_leader()));

create policy "Leaders can delete projects"
  on public.task_projects for delete to authenticated
  using ((select private.is_leader()));

-- done_at: the app sends any time to mark a project done, or null to reopen
-- it. The database's own time is kept, so a phone with the wrong time can't
-- get it wrong, and a change that leaves it alone keeps the first time.
create function private.before_task_project_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.done_at is null then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.done_at is not null then
    new.done_at := old.done_at;
  else
    new.done_at := now();
  end if;
  return new;
end;
$$;

revoke all on function private.before_task_project_change() from public;

create trigger before_task_project_change
  before insert or update on public.task_projects
  for each row execute function private.before_task_project_change();

-- Which project a task is in, or null for "Other tasks". Students still
-- only change their tasks' status: the tasks trigger compares every other
-- column, so this one is covered too. Its message now names the project.
alter table public.tasks
  add column project_id uuid references public.task_projects (id) on delete set null;

create index tasks_project_id on public.tasks (project_id);

create or replace function private.before_task_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.done_at := case when new.status = 'done' then now() end;
    return new;
  end if;
  if auth.uid() is not null
    and not private.is_leader()
    and (to_jsonb(new) - 'status' - 'done_at') is distinct from (to_jsonb(old) - 'status' - 'done_at')
  then
    raise exception 'Only student leaders, mentors and admins can change a task''s title, details, subteam, project, people or due date. You can move your own tasks along.';
  end if;
  if new.status is not distinct from old.status then
    new.done_at := old.done_at;
  elsif new.status = 'done' then
    new.done_at := now();
  else
    new.done_at := null;
  end if;
  return new;
end;
$$;
