-- Task board: a notification when someone is given a task, in the app and
-- on their phone, like Purchasing's "My requests".
--
-- Who gets one: each person newly added to a task (when it's added, or when
-- a leader adds them to it later), unless
--   - they added themselves,
--   - the task is already done,
--   - their access is off, or they're no longer on the team, or
--   - they switched off Task board -> "Tasks given to me" on the
--     Notifications page. It's on unless they did, like `on: true` in
--     src/modules/tasks/index.ts.
-- People already on the task get nothing when it's edited, so saving a task
-- again never sends a second one.
--
-- A phone push is extra: the trigger at the bottom hands it to the same
-- protected push function as purchase updates and scouting reminders.

create function private.notify_task_assignees()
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
  where m.id = any (new.assignee_ids)
    -- Only people who weren't on it before.
    and (tg_op = 'INSERT' or not (m.id = any (old.assignee_ids)))
    and m.active
    -- Adding yourself needs no reminder. (The SQL editor has no auth.uid(),
    -- so its changes still send one.)
    and m.id is distinct from auth.uid()
    and private.wants_notification(m.id, 'tasks.assigned', true);
  return null;
end;
$$;

revoke all on function private.notify_task_assignees() from public, anon, authenticated;

create trigger notify_task_assignees
  after insert or update of assignee_ids on public.tasks
  for each row
  execute function private.notify_task_assignees();

create trigger send_task_assigned_push
  after insert on public.notifications
  for each row
  when (new.topic = 'tasks.assigned')
  execute function private.send_purchase_notification_push();
