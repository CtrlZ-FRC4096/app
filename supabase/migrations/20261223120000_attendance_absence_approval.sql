-- Required Mondays: a mentor now approves or declines each request for a
-- Monday off, instead of it counting as excused straight away, and admins
-- get a notification when one comes in.
--
--   status       'pending' until a mentor or admin decides. Only an
--                approved one counts as excused; a declined one is missed
--                unless the person clocked in. Requests sent before this
--                were excused straight away, so they start approved.
--   decided_at,  set by the trigger below when status changes, like
--   decided_by   attendance_requests.
--
-- A mentor can change their mind (approve one they declined, or the other
-- way round), but nothing goes back to waiting. People take back their own
-- only while it's waiting: after that, a mentor removes it.

alter table public.attendance_absences
  add column status text not null default 'approved' check (status in ('pending', 'approved', 'declined')),
  add column decided_at timestamptz,
  add column decided_by uuid references public.members (id) on delete set null;

-- Everything sent from now on waits for a mentor. People still only write
-- who, which day and why (the insert grant is unchanged), so nobody can
-- send one already approved.
alter table public.attendance_absences alter column status set default 'pending';

-- Mentors and admins change status, and nothing else.
grant update (status) on table public.attendance_absences to authenticated;

create policy "Mentors approve or decline absences"
  on public.attendance_absences for update to authenticated
  using ((select private.is_mentor()))
  with check ((select private.is_mentor()));

drop policy "Members take back their own absences" on public.attendance_absences;

create policy "Members take back their own waiting absences"
  on public.attendance_absences for delete to authenticated
  using (person_id in (select private.my_attendance_people()) and status = 'pending');

create function private.decide_attendance_absence()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status is distinct from old.status then
    if new.status = 'pending' then
      raise exception 'That request was already %. Approve or decline it instead.', old.status;
    end if;
    new.decided_at := now();
    new.decided_by := auth.uid();
  end if;
  return new;
end;
$$;

revoke all on function private.decide_attendance_absence() from public, anon, authenticated;

create trigger decide_attendance_absence
  before update on public.attendance_absences
  for each row
  execute function private.decide_attendance_absence();

-- A notification to each admin when a request comes in, in the app and on
-- their phone, unless they switched off Attendance -> "Monday off requests"
-- on the Notifications page (on unless they did, like `on: true` in
-- src/modules/attendance/index.ts). One sent after the Monday says so.
create function private.notify_admins_of_absence()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  person_name text;
  late boolean;
begin
  if new.status <> 'pending' then
    return null;
  end if;
  select name into person_name from public.attendance_people where id = new.person_id;
  late := (new.created_at at time zone 'America/Chicago')::date > new.day;

  insert into public.notifications (member_id, title, body, url, topic)
  select
    m.id,
    left(case when late then 'Missed Monday: ' else 'Monday off: ' end || coalesce(person_name, 'Someone'), 100),
    -- Like "Mon, Jan 12 · Family trip". The app writes dates the same way.
    left(to_char(new.day, 'Dy, Mon FMDD') || ' · ' || new.reason, 500),
    './#/attendance/mondays',
    'attendance.absence_requests'
  from public.members m
  where m.role = 'admin'
    and m.active
    and private.wants_notification(m.id, 'attendance.absence_requests', true);
  return null;
end;
$$;

revoke all on function private.notify_admins_of_absence() from public, anon, authenticated;

create trigger notify_admins_of_absence
  after insert on public.attendance_absences
  for each row
  execute function private.notify_admins_of_absence();

create trigger send_absence_request_push
  after insert on public.notifications
  for each row
  when (new.topic = 'attendance.absence_requests')
  execute function private.send_purchase_notification_push();
