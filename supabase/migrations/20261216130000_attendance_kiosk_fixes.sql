-- Two fixes to the shop kiosk (..._attendance_kiosk.sql):
--
-- 1. Checking the PIN failed every time on the team site with "UPDATE
--    requires a WHERE clause". Supabase refuses an UPDATE or DELETE with no
--    WHERE when it comes through the app's connection (the safeupdate
--    extension), even inside a function, and the kiosk's settings table
--    has one row so its updates had none. They now say which row.
--    supabase/tests/migrations.test.ts now catches this.
-- 2. PINs can be 4 digits, not only 6 to 12. Five wrong PINs still lock
--    the kiosk for 15 minutes, so trying every 4-digit PIN would take weeks.

create or replace function private.kiosk_pin_problem(pin text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  kiosk private.attendance_kiosk;
begin
  select * into kiosk from private.attendance_kiosk where id for update;
  if not found then
    return 'The kiosk isn''t set up yet. A mentor sets its PIN on the Attendance tab.';
  end if;
  if kiosk.locked_until > now() then
    return 'Too many wrong PINs. Try again after ' || to_char(kiosk.locked_until at time zone 'America/Chicago', 'FMHH12:MI AM') || '.';
  end if;
  if private.kiosk_pin_hash(coalesce(pin, ''), kiosk.pin_salt) = kiosk.pin_hash then
    update private.attendance_kiosk set failed_tries = 0, locked_until = null where id;
    return null;
  end if;
  if kiosk.failed_tries + 1 >= 5 then
    update private.attendance_kiosk set failed_tries = 0, locked_until = now() + interval '15 minutes' where id;
    return 'Too many wrong PINs. The kiosk is locked for 15 minutes.';
  end if;
  update private.attendance_kiosk set failed_tries = kiosk.failed_tries + 1 where id;
  return 'Wrong PIN.';
end;
$$;

create or replace function public.set_kiosk_pin(pin text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  salt text := gen_random_uuid()::text;
begin
  if not private.is_mentor() then
    raise exception 'Only mentors and admins can set the kiosk PIN.' using errcode = '42501';
  end if;
  if pin is null or pin !~ '^[0-9]{4,12}$' then
    raise exception 'Use 4 to 12 digits for the kiosk PIN.' using errcode = '22023';
  end if;
  insert into private.attendance_kiosk (id, pin_hash, pin_salt, failed_tries, locked_until, updated_at, updated_by)
  values (true, private.kiosk_pin_hash(pin, salt), salt, 0, null, now(), auth.uid())
  on conflict (id) do update set pin_hash = excluded.pin_hash, pin_salt = excluded.pin_salt,
    failed_tries = 0, locked_until = null, updated_at = excluded.updated_at, updated_by = excluded.updated_by;
end;
$$;

-- Replacing a function keeps its grants; say them again so this file shows them.
revoke all on function private.kiosk_pin_problem(text) from public, anon, authenticated;
revoke all on function public.set_kiosk_pin(text) from public, anon, authenticated;
grant execute on function public.set_kiosk_pin(text) to authenticated;
