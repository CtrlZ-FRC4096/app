-- The shop kiosk's lockout (..._attendance_kiosk.sql) never happened while the
-- kiosk was on. The right PIN set the count of wrong ones back to 0, and the
-- kiosk sends the right PIN every 30 seconds to refresh its list, so someone
-- guessing from elsewhere never got to 5.
--
-- Now the right PIN leaves the count alone. It starts again 15 minutes after
-- the last wrong PIN, after a lockout, or when a mentor sets the PIN again.

alter table private.attendance_kiosk add column last_failed_at timestamptz;

create or replace function private.kiosk_pin_problem(pin text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  kiosk private.attendance_kiosk;
  tries integer;
begin
  select * into kiosk from private.attendance_kiosk where id for update;
  if not found then
    return 'The kiosk isn''t set up yet. A mentor sets its PIN on the Attendance tab.';
  end if;
  if kiosk.locked_until > now() then
    return 'Too many wrong PINs. Try again after ' || to_char(kiosk.locked_until at time zone 'America/Chicago', 'FMHH12:MI AM') || '.';
  end if;
  if private.kiosk_pin_hash(coalesce(pin, ''), kiosk.pin_salt) = kiosk.pin_hash then
    return null;
  end if;
  -- Wrong tries only count together if they're within 15 minutes of the last one.
  tries := case when kiosk.last_failed_at > now() - interval '15 minutes' then kiosk.failed_tries else 0 end + 1;
  if tries >= 5 then
    update private.attendance_kiosk set failed_tries = 0, locked_until = now() + interval '15 minutes' where id;
    return 'Too many wrong PINs. The kiosk is locked for 15 minutes.';
  end if;
  update private.attendance_kiosk set failed_tries = tries, last_failed_at = now() where id;
  return 'Wrong PIN.';
end;
$$;

-- Replacing a function keeps its grants; say them again so this file shows them.
revoke all on function private.kiosk_pin_problem(text) from public, anon, authenticated;
