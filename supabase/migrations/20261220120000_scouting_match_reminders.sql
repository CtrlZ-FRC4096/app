-- Scouting match reminders (#286): about 10 minutes before each match a
-- scout is assigned (#285), they get a notification, in the app's bell and
-- on their phone if they turned phone notifications on.
--
-- How it runs:
--
--   1. A pg_cron job, set up by a mentor in the dashboard (see "Scouting
--      match reminders" in supabase/README.md), runs
--      private.run_scouting_reminders() every minute.
--   2. That asks the scouting-reminders server function to check (pg_net),
--      with the same shared secret the database already uses for phone
--      pushes (PUSH_WEBHOOK_SECRET, in Vault as purchase_push_webhook_secret).
--   3. The function gets each event's schedule from The Blue Alliance,
--      with its latest predicted times, and calls
--      public.send_scouting_reminder() for each assignment that's due.
--   4. That marks the assignment reminded and adds the notification, unless
--      the scout switched off Scouting -> My scouting matches. The
--      notification is pushed to their phone like purchase updates are.
--
-- Nothing here works until a mentor does the setup, and nothing breaks
-- without it.

-- When the reminder went out, or when it was skipped because the match had
-- already been played. Set once, so a late or repeated run can't send two.
alter table public.scouting_assignments
  add column reminded_at timestamptz;

comment on column public.scouting_assignments.reminded_at is
  'When the 10-minute reminder was sent (or skipped because the match was over). Only the database sets it; changing the scout clears it.';

-- People still only change member_id (see ..._scouting_assignments.sql), so
-- nobody can set reminded_at from the app. When the strategy team swaps in
-- a different scout, the new scout hasn't been reminded yet.
create function private.reset_scouting_reminder()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.member_id is distinct from old.member_id then
    new.reminded_at := null;
  end if;
  return new;
end;
$$;

create trigger reset_scouting_reminder
  before update on public.scouting_assignments
  for each row
  execute function private.reset_scouting_reminder();

-- Send one assignment's reminder, once. The scouting-reminders function
-- calls this with Supabase's secret key; nobody signed in can.
--
--   - reminder_title null: the match is over, so just mark it ('skipped').
--   - Returns 'sent', 'off' (the scout switched these off), 'skipped', or
--     'already' (another run got there first, or the row is gone).
--
-- `default_on` (true) must match `on` for scouting.match_reminders in
-- src/modules/scouting/index.ts.
create function public.send_scouting_reminder(assignment uuid, reminder_title text, reminder_body text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  scout uuid;
begin
  update public.scouting_assignments
  set reminded_at = now()
  where id = assignment and reminded_at is null
  returning member_id into scout;

  if scout is null then
    return 'already';
  end if;
  if reminder_title is null then
    return 'skipped';
  end if;
  if not private.wants_notification(scout, 'scouting.match_reminders', true) then
    return 'off';
  end if;

  insert into public.notifications (member_id, title, body, url, topic)
  values (scout, reminder_title, coalesce(reminder_body, ''), './#/scouting/match', 'scouting.match_reminders');
  return 'sent';
end;
$$;

revoke all on function public.send_scouting_reminder(uuid, text, text) from public, anon, authenticated;
grant execute on function public.send_scouting_reminder(uuid, text, text) to service_role;

-- Reminders go to phones the same way purchase updates do: the same
-- trigger function, which posts the notification's ID to push-notification.
create trigger send_scouting_reminder_push
  after insert on public.notifications
  for each row
  when (new.topic = 'scouting.match_reminders')
  execute function private.send_purchase_notification_push();

-- What the pg_cron job runs every minute: ask the scouting-reminders
-- function to check. Its address is in private.settings as
-- scouting_reminders_function_url (set by a mentor, like the push one).
create function private.run_scouting_reminders()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  function_url text;
  webhook_secret text;
begin
  select value into function_url
  from private.settings
  where key = 'scouting_reminders_function_url';

  select decrypted_secret into webhook_secret
  from vault.decrypted_secrets
  where name = 'purchase_push_webhook_secret';

  if function_url is null or webhook_secret is null or webhook_secret = '' then
    raise warning 'Scouting reminders are not set up: see "Scouting match reminders" in supabase/README.md.';
    return;
  end if;

  perform net.http_post(
    url := function_url,
    body := '{}'::jsonb,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-push-webhook-secret', webhook_secret
    ),
    timeout_milliseconds := 20000
  );
end;
$$;

revoke all on function private.run_scouting_reminders() from public, anon, authenticated;
