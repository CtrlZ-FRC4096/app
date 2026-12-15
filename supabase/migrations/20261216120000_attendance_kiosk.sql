-- The shop kiosk: a page anyone can open (#/kiosk) on a computer at the
-- shop, with no sign-in, where people tap their name to clock in and out.
--
-- It's protected by a PIN a mentor sets in the app. The kiosk sends the
-- PIN with every request, and these functions check it before doing
-- anything. They're the only thing someone who isn't signed in can use in
-- the whole database, and all they can do is:
--   - list names, with whether each person is clocked in today, and
--   - clock someone in or out, now (the database's time).
-- They never show hours, points or anything else.
--
-- The PIN is kept only as a salted SHA-256 hash, in the private schema,
-- which the app can't read at all. After 5 wrong PINs the kiosk is locked
-- for 15 minutes, so the PIN can't be guessed by trying them all.

alter table public.attendance_checks drop constraint attendance_checks_source_check;
alter table public.attendance_checks add constraint attendance_checks_source_check check (source in ('jibble', 'manual', 'app', 'kiosk'));

-- One row: the kiosk's PIN and its lockout.
create table private.attendance_kiosk (
  id boolean primary key default true check (id),
  pin_hash text not null,
  pin_salt text not null,
  failed_tries integer not null default 0,
  locked_until timestamptz,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.members (id) on delete set null
);

revoke all on table private.attendance_kiosk from public, anon, authenticated;

-- A PIN's hash, with its salt.
create function private.kiosk_pin_hash(pin text, salt text)
returns text
language sql
immutable
set search_path = ''
as $$
  select encode(sha256(convert_to(salt || pin, 'UTF8')), 'hex')
$$;

-- Null when the PIN is right; otherwise what to tell the person at the
-- kiosk. Counts wrong PINs and locks the kiosk after 5. Callers must not
-- raise an error after calling this, or the count would be undone.
create function private.kiosk_pin_problem(pin text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  kiosk private.attendance_kiosk;
begin
  select * into kiosk from private.attendance_kiosk for update;
  if not found then
    return 'The kiosk isn''t set up yet. A mentor sets its PIN on the Attendance tab.';
  end if;
  if kiosk.locked_until > now() then
    return 'Too many wrong PINs. Try again after ' || to_char(kiosk.locked_until at time zone 'America/Chicago', 'FMHH12:MI AM') || '.';
  end if;
  if private.kiosk_pin_hash(coalesce(pin, ''), kiosk.pin_salt) = kiosk.pin_hash then
    update private.attendance_kiosk set failed_tries = 0, locked_until = null;
    return null;
  end if;
  if kiosk.failed_tries + 1 >= 5 then
    update private.attendance_kiosk set failed_tries = 0, locked_until = now() + interval '15 minutes';
    return 'Too many wrong PINs. The kiosk is locked for 15 minutes.';
  end if;
  update private.attendance_kiosk set failed_tries = kiosk.failed_tries + 1;
  return 'Wrong PIN.';
end;
$$;

-- Whether someone is clocked in now: their last check-in or check-out
-- today (Central time), not ignored, is a check-in. Same as the app's
-- clockState() in src/modules/attendance/data.ts.
create function private.kiosk_here_since(person uuid)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select case when last.direction = 'in' then (
    -- When this stay started: the first check-in after the last check-out today.
    select min(c.at) from public.attendance_checks c
    where c.person_id = person and not c.ignored and c.direction = 'in'
      and (c.at at time zone 'America/Chicago')::date = (now() at time zone 'America/Chicago')::date
      and c.at > coalesce((
        select max(o.at) from public.attendance_checks o
        where o.person_id = person and not o.ignored and o.direction = 'out'
          and (o.at at time zone 'America/Chicago')::date = (now() at time zone 'America/Chicago')::date
      ), '-infinity')
  ) end
  from (
    select c.direction from public.attendance_checks c
    where c.person_id = person and not c.ignored
      and (c.at at time zone 'America/Chicago')::date = (now() at time zone 'America/Chicago')::date
    order by c.at desc, c.direction = 'in'
    limit 1
  ) last
$$;

-- Who the kiosk lists: people a mentor marked active on the Roster, or,
-- until anyone is, everyone who isn't hidden.
create function private.kiosk_people()
returns setof public.attendance_people
language sql
stable
security definer
set search_path = ''
as $$
  select p.* from public.attendance_people p
  where not p.hidden
    and (
      not exists (select 1 from public.roster_students r where r.active)
      or exists (select 1 from public.roster_students r where r.active and r.person_id = p.id)
    )
$$;

-- For the kiosk: { ok, people: [{ id, name, here_since }] } or { ok: false, error }.
create function public.kiosk_list(pin text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  problem text := private.kiosk_pin_problem(pin);
begin
  if problem is not null then
    return jsonb_build_object('ok', false, 'error', problem);
  end if;
  return jsonb_build_object('ok', true, 'people', coalesce((
    select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'here_since', private.kiosk_here_since(p.id)) order by p.name)
    from private.kiosk_people() p
  ), '[]'::jsonb));
end;
$$;

-- For the kiosk: clock someone in, or out if they're clocked in.
-- { ok, direction, at } or { ok: false, error }.
create function public.kiosk_clock(pin text, person uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  problem text := private.kiosk_pin_problem(pin);
  dir text;
  stamp timestamptz := now();
begin
  if problem is not null then
    return jsonb_build_object('ok', false, 'error', problem);
  end if;
  if not exists (select 1 from private.kiosk_people() p where p.id = person) then
    return jsonb_build_object('ok', false, 'error', 'That name isn''t on the kiosk. Ask a mentor.');
  end if;
  dir := case when private.kiosk_here_since(person) is null then 'in' else 'out' end;
  insert into public.attendance_checks (person_id, direction, at, source, created_by)
  values (person, dir, stamp, 'kiosk', null)
  on conflict (person_id, direction, at) do nothing;
  return jsonb_build_object('ok', true, 'direction', dir, 'at', stamp);
end;
$$;

-- For mentors in the app: set or change the PIN. At least 6 digits.
create function public.set_kiosk_pin(pin text)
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
  if pin is null or pin !~ '^[0-9]{6,12}$' then
    raise exception 'Use 6 to 12 digits for the kiosk PIN.' using errcode = '22023';
  end if;
  insert into private.attendance_kiosk (id, pin_hash, pin_salt, failed_tries, locked_until, updated_at, updated_by)
  values (true, private.kiosk_pin_hash(pin, salt), salt, 0, null, now(), auth.uid())
  on conflict (id) do update set pin_hash = excluded.pin_hash, pin_salt = excluded.pin_salt,
    failed_tries = 0, locked_until = null, updated_at = excluded.updated_at, updated_by = excluded.updated_by;
end;
$$;

-- For mentors in the app: when the PIN was last set, or null if never.
create function public.kiosk_pin_set_at()
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select k.updated_at from private.attendance_kiosk k where private.is_mentor()
$$;

revoke all on function private.kiosk_pin_hash(text, text), private.kiosk_pin_problem(text), private.kiosk_here_since(uuid), private.kiosk_people() from public, anon, authenticated;
revoke all on function public.kiosk_list(text), public.kiosk_clock(text, uuid), public.set_kiosk_pin(text), public.kiosk_pin_set_at() from public, anon, authenticated;
-- The kiosk isn't signed in, so these two are for anon too: they check the PIN themselves.
grant execute on function public.kiosk_list(text), public.kiosk_clock(text, uuid) to anon, authenticated;
grant execute on function public.set_kiosk_pin(text), public.kiosk_pin_set_at() to authenticated;
