-- Everyone in the attendance channel shows up in Attendance, the Roster and
-- the kiosk, named as they are in Slack.
--
-- Until now someone only got an attendance row once Jibble or Simple Poll
-- mentioned them, and their name was copied once and never changed. The
-- nightly pull now also sends Slack's member list here:
--   - every member of the attendance channel (not bots or deactivated
--     accounts) gets a row if they don't have one
--   - every row linked to a Slack account takes its current Slack full name,
--     so a name is changed in Slack, not here
-- Rows known only by a Jibble name, and who's hidden, are left alone.

-- Only the workflow (connecting as the database owner) runs this.
create function private.sync_attendance_members(members jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  renamed integer;
  added integer;
begin
  with incoming as (
    select distinct on (m ->> 'slack_user_id') m ->> 'slack_user_id' as slack_user_id, trim(m ->> 'name') as name
    from jsonb_array_elements(coalesce(members, '[]')) m
    where coalesce(m ->> 'slack_user_id', '') <> '' and char_length(trim(coalesce(m ->> 'name', ''))) > 0
  ), changed as (
    update public.attendance_people a set name = i.name
    from incoming i
    where a.slack_user_id = i.slack_user_id and a.name <> i.name
    returning 1
  )
  select count(*) into renamed from changed;

  with incoming as (
    select distinct on (m ->> 'slack_user_id') m ->> 'slack_user_id' as slack_user_id, trim(m ->> 'name') as name
    from jsonb_array_elements(coalesce(members, '[]')) m
    where coalesce(m ->> 'slack_user_id', '') <> '' and char_length(trim(coalesce(m ->> 'name', ''))) > 0
      and (m ->> 'add')::boolean is true
  ), new_rows as (
    insert into public.attendance_people (slack_user_id, name)
    select slack_user_id, name from incoming
    on conflict (slack_user_id) do nothing
    returning 1
  )
  select count(*) into added from new_rows;

  return jsonb_build_object('added', added, 'renamed', renamed);
end;
$$;

revoke all on function private.sync_attendance_members(jsonb) from public;
