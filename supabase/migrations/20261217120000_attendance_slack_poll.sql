-- The attendance poll, posted by the team app's Slack bot instead of
-- Simple Poll. On days with a "Shop" or "Kickoff" event on the team calendar, the
-- attendance-poll server function posts a message with "Yes" and "No"
-- buttons in the attendance channel. Tapping one records the answer here
-- straight away, as an RSVP from the poll, the same as Simple Poll's.
--
-- Nobody using the app writes any of this. The server function does, with
-- Supabase's service role, after checking the request really came from
-- Slack (or, for posting, from the team's scheduled workflow).

-- One poll per day: which Slack message it is, so the bot can update its counts.
create table public.attendance_polls (
  id uuid primary key default gen_random_uuid(),
  day date not null unique,
  -- The calendar event it's for, like "Team meeting", and when it starts.
  title text not null check (char_length(title) between 1 and 200),
  starts_at timestamptz not null,
  -- An all-day event, like Kickoff: the poll shows the date only.
  all_day boolean not null default false,
  channel text not null,
  message_ts text not null,
  created_at timestamptz not null default now()
);

alter table public.attendance_polls enable row level security;
revoke all on table public.attendance_polls from anon, authenticated;
grant select on table public.attendance_polls to authenticated;

create policy "Mentors see the polls"
  on public.attendance_polls for select to authenticated
  using ((select private.is_mentor()));

-- Record one person's answer to a day's poll. Called only by the server
-- function. Someone with no attendance row yet gets one, named
-- `person_name` (their Slack name); without a name, it answers
-- { ok: false, unknown: true } so the function can look the name up and
-- ask again. An answer a mentor set by hand is kept, as when importing.
-- Answers { ok, kept, coming, yes, no }: the day's counts, for the message.
create function public.answer_attendance_poll(slack_user text, person_name text, poll_day date, is_coming boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  person uuid;
  current public.attendance_rsvps;
  kept boolean;
begin
  if not exists (select 1 from public.attendance_polls where day = poll_day) then
    return jsonb_build_object('ok', false, 'error', 'There''s no poll for that day.');
  end if;
  select id into person from public.attendance_people where slack_user_id = slack_user;
  if person is null then
    if coalesce(trim(person_name), '') = '' then
      return jsonb_build_object('ok', false, 'unknown', true);
    end if;
    insert into public.attendance_people (slack_user_id, name, created_by)
    values (slack_user, left(trim(person_name), 200), null)
    returning id into person;
  end if;

  select * into current from public.attendance_rsvps where person_id = person and day = poll_day;
  -- FOUND changes with every statement, so keep what it says now.
  kept := found and current.source = 'manual';
  if kept then
    is_coming := current.coming;
  else
    insert into public.attendance_rsvps (person_id, day, coming, source, created_by)
    values (person, poll_day, is_coming, 'poll', null)
    on conflict (person_id, day) do update set coming = excluded.coming, source = 'poll';
  end if;

  return jsonb_build_object(
    'ok', true,
    'kept', kept,
    'coming', is_coming,
    'yes', (select count(*) from public.attendance_rsvps where day = poll_day and coming),
    'no', (select count(*) from public.attendance_rsvps where day = poll_day and not coming)
  );
end;
$$;

revoke all on function public.answer_attendance_poll(text, text, date, boolean) from public, anon, authenticated;
grant execute on function public.answer_attendance_poll(text, text, date, boolean) to service_role;
