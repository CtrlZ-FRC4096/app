-- Task board: give a task to a whole subteam from the Roster, like
-- "Software". Whoever is on that subteam, now or later, sees it in My tasks,
-- can move it along, and is told about it. It has one status, shared by the
-- whole subteam. A task can have a whole subteam and people too.
--
-- Who's on each subteam is roster_subteam_members (..._roster.sql), which
-- points at attendance people. A member is matched to their attendance row
-- by Slack account, like private.my_attendance_people() (from
-- ..._attendance_own_stats.sql).

-- Empty: no whole subteam. Removing the subteam from the Roster empties it,
-- and the task keeps its people.
alter table public.tasks
  add column whole_subteam_id uuid references public.roster_subteams (id) on delete set null;

-- Everyone on the team can see the subteams' names, so the board can say
-- "Whole Software subteam" and the form can list them. Who's on each one is
-- still for mentors and admins (and each person's own).
create policy "Members see the subteams' names"
  on public.roster_subteams for select to authenticated
  using ((select private.is_member()));

-- Whether the signed-in person is on this Roster subteam.
create function private.on_roster_subteam(subteam uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.roster_subteam_members r
    where r.subteam_id = subteam and r.person_id in (select private.my_attendance_people())
  );
$$;

revoke all on function private.on_roster_subteam(uuid) from public, anon;
grant execute on function private.on_roster_subteam(uuid) to authenticated;

-- Students now also move along tasks given to a subteam they're on. The
-- trigger from ..._tasks.sql still keeps them to the status, and covers the
-- new column too, so only leaders change who a task is for.
drop policy "Leaders can change any task, and members move their own along" on public.tasks;

create policy "Leaders can change any task, and members move their own along"
  on public.tasks for update to authenticated
  using (
    (select private.is_leader())
    or ((select private.is_member()) and ((select auth.uid()) = any (assignee_ids) or (whole_subteam_id is not null and private.on_roster_subteam(whole_subteam_id))))
  )
  with check (
    (select private.is_leader())
    or ((select private.is_member()) and ((select auth.uid()) = any (assignee_ids) or (whole_subteam_id is not null and private.on_roster_subteam(whole_subteam_id))))
  );

-- The members a task is for: its people, and everyone with an app account
-- on its whole subteam.
create function private.task_members(assignees uuid[], subteam uuid)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.id from public.members m where m.id = any (assignees)
  union
  select m.id
  from public.roster_subteam_members r
  join public.attendance_people p on p.id = r.person_id
  join public.members m on m.slack_user_id = p.slack_user_id
  where subteam is not null and r.subteam_id = subteam;
$$;

revoke all on function private.task_members(uuid[], uuid) from public, anon, authenticated;

-- The notification from ..._task_assigned_notifications.sql, now also for
-- everyone on a whole subteam given the task. Still only people it's newly
-- for: someone who was already on it, by name or by subteam, gets nothing.
create or replace function private.notify_task_assignees()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  project_name text;
  message text;
begin
  if new.status = 'done' then
    return null;
  end if;

  select name into project_name from public.task_projects where id = new.project_id;
  -- Like "Intake v2 · Mechanical · Due Jan 5". The app writes dates the same way.
  message := concat_ws(' · ', project_name, new.subteam, 'Due ' || to_char(new.due_date, 'Mon FMDD'));

  insert into public.notifications (member_id, title, body, url, topic)
  select
    m.id,
    left('New task: ' || new.title, 100),
    message,
    './#/tasks',
    'tasks.assigned'
  from public.members m
  where m.id in (select private.task_members(new.assignee_ids, new.whole_subteam_id))
    -- Only people it wasn't for before.
    and (tg_op = 'INSERT' or m.id not in (select private.task_members(old.assignee_ids, old.whole_subteam_id)))
    and m.active
    -- Adding yourself needs no reminder. (The SQL editor has no auth.uid(),
    -- so its changes still send one.)
    and m.id is distinct from auth.uid()
    and private.wants_notification(m.id, 'tasks.assigned', true);
  return null;
end;
$$;

drop trigger notify_task_assignees on public.tasks;

create trigger notify_task_assignees
  after insert or update of assignee_ids, whole_subteam_id on public.tasks
  for each row
  execute function private.notify_task_assignees();
