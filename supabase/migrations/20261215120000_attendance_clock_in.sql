-- Clocking in and out from the app, instead of Jibble.
--
-- Anyone on the team can add their own check-ins and check-outs, marked
-- source 'app'. The database sets the time to now, whatever the phone
-- sends, so nobody can clock in for earlier. Changing or removing them is
-- still mentors only, as before.
--
-- Someone with no attendance row yet (they never used Jibble or answered
-- the poll) can add their own, matched to their Slack account, so they can
-- clock in on their first day.
--
-- Mentors and admins already add check-ins for anyone (see the attendance
-- migration): that's how "Clock everyone out" works at the end of the night.

alter table public.attendance_checks drop constraint attendance_checks_source_check;
alter table public.attendance_checks add constraint attendance_checks_source_check check (source in ('jibble', 'manual', 'app'));

-- The signed-in person's Slack user ID, if their access is on. Runs with
-- the owner's rights so it can read members without going through its rules.
create function private.my_slack_user_id()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select m.slack_user_id from public.members m where m.id = auth.uid() and m.active
$$;

grant execute on function private.my_slack_user_id() to authenticated;

create policy "Members add their own attendance person"
  on public.attendance_people for insert to authenticated
  with check (slack_user_id = (select private.my_slack_user_id()) and not hidden);

-- The same people "Members see their own attendance person" already shows,
-- matched directly so the app can read the row back as it adds it (the
-- older rule looks it up in the table, which can't see a row being added).
create policy "Members see their own attendance person by Slack account"
  on public.attendance_people for select to authenticated
  using (slack_user_id = (select private.my_slack_user_id()));

create policy "Members clock themselves in and out"
  on public.attendance_checks for insert to authenticated
  with check (person_id in (select private.my_attendance_people()) and source = 'app' and not ignored);

-- Check-ins from the app happen now: the database's clock, not the phone's.
create function private.attendance_app_check_now()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.source = 'app' then
    new.at := now();
  end if;
  return new;
end;
$$;

create trigger attendance_app_check_now
  before insert on public.attendance_checks
  for each row execute function private.attendance_app_check_now();
