-- People who leave the team's Slack lose their access to the app.
--
-- Signing in needs Slack, but someone already signed in stayed in until an
-- admin remembered to switch them off. Now the nightly Slack pull
-- (scripts/attendance-sync.ts) also tells the database whose Slack account
-- is deactivated, and private.sync_slack_access() switches them off, the
-- same as an admin's "Switch off" button. Nothing of theirs is deleted.
--
-- Locking out someone who's still on the team is worse than being a day
-- late, so:
--   - Only a Slack account marked deactivated counts. Someone who's just
--     missing from what Slack sent is left alone.
--   - If more than a quarter of the team (and more than 3 people) seem to
--     have left at once, nobody is switched off, and the admins are told.
--   - If Slack says someone's account is active again, they're switched
--     back on, but only if this is what switched them off.
--   - What an admin does by hand always wins.
--   - The last admin is never switched off (private.keep_an_admin).
-- Admins get a notification in the app each time.


-- Members whose Slack account is deactivated, once this has dealt with them.
create table private.slack_left (
  member_id uuid primary key references public.members (id) on delete cascade,
  -- True while they're off because of this, and not because of an admin.
  switched_off boolean not null,
  noticed_at timestamptz not null default now()
);

revoke all on table private.slack_left from public;


-- When an admin changes someone's access in the app, it's the admin's
-- choice from then on. (The nightly pull has no signed-in person.)
create function private.access_changed_by_hand()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update private.slack_left set switched_off = false where member_id = new.id;
  return null;
end;
$$;

revoke all on function private.access_changed_by_hand() from public, anon, authenticated;

create trigger access_changed_by_hand
  after update of active on public.members
  for each row
  when (old.active is distinct from new.active and auth.uid() is not null)
  execute function private.access_changed_by_hand();


-- Tell every admin whose access is on.
create function private.notify_admins_of_access(title text, body text)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.notifications (member_id, title, body, url, topic)
  select m.id, $1, left($2, 500), './#/members', 'members.slack_access'
  from public.members m
  where m.active and m.role = 'admin'
    -- Not again every night while they haven't read the last one.
    and not exists (
      select 1 from public.notifications n
      where n.member_id = m.id and n.topic = 'members.slack_access'
        and n.title = $1 and n.body = left($2, 500) and n.read_at is null
    )
$$;

revoke all on function private.notify_admins_of_access(text, text) from public, anon, authenticated;


-- users is a list of { slack_user_id, left }: everyone Slack listed, and
-- whether their account is deactivated. Only the workflow (connecting as
-- the database owner) runs this. It answers with counts, never names,
-- because the workflow's log is public.
create function private.sync_slack_access(users jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  back_on text[];
  switched_off text[] := '{}';
  leaving integer;
  most integer;
  admins_kept integer := 0;
  person record;
begin
  -- Back in Slack: switch them on again if this switched them off.
  with returned as (
    delete from private.slack_left l
    using public.members m, jsonb_array_elements(users) u
    where m.id = l.member_id and m.slack_user_id = u ->> 'slack_user_id'
      and (u ->> 'left')::boolean is false
    returning l.member_id, l.switched_off
  ), changed as (
    update public.members m set active = true
    from returned r
    where m.id = r.member_id and r.switched_off and not m.active
    returning m.name
  )
  select coalesce(array_agg(name order by name), '{}') into back_on from changed;

  if cardinality(back_on) > 0 then
    perform private.notify_admins_of_access('Access back on: they''re in Slack again', array_to_string(back_on, ', '));
  end if;

  -- Left Slack since last time, and still able to use the app.
  select count(*) into leaving
  from public.members m
  where m.active
    and not exists (select 1 from private.slack_left l where l.member_id = m.id)
    and exists (
      select 1 from jsonb_array_elements(users) u
      where u ->> 'slack_user_id' = m.slack_user_id and (u ->> 'left')::boolean is true
    );
  select greatest(3, count(*) / 4) into most from public.members where active;

  if leaving > most then
    perform private.notify_admins_of_access(
      'Check who has left Slack',
      leaving || ' people in the app seem to have left Slack at once. That could be a mistake, so nobody was switched off. '
        || 'If they really left, switch them off in Members.'
    );
    return jsonb_build_object('switched_off', 0, 'back_on', cardinality(back_on), 'held', leaving, 'admins_kept', 0);
  end if;

  for person in
    select m.id, m.name, m.active
    from public.members m
    where not exists (select 1 from private.slack_left l where l.member_id = m.id)
      and exists (
        select 1 from jsonb_array_elements(users) u
        where u ->> 'slack_user_id' = m.slack_user_id and (u ->> 'left')::boolean is true
      )
    order by m.name, m.id
  loop
    if person.active and not exists (
      select 1 from public.members a where a.role = 'admin' and a.active and a.id <> person.id
    ) then
      -- The last admin: leave them on, and look again tomorrow.
      admins_kept := admins_kept + 1;
      continue;
    end if;
    update public.members set active = false where id = person.id and active;
    insert into private.slack_left (member_id, switched_off) values (person.id, person.active);
    if person.active then
      switched_off := switched_off || person.name;
    end if;
  end loop;

  if cardinality(switched_off) > 0 then
    perform private.notify_admins_of_access(
      'Access switched off: they left Slack',
      array_to_string(switched_off, ', ') || '. If that''s wrong, switch them back on in Members.'
    );
  end if;

  return jsonb_build_object(
    'switched_off', cardinality(switched_off), 'back_on', cardinality(back_on), 'held', 0, 'admins_kept', admins_kept
  );
end;
$$;

revoke all on function private.sync_slack_access(jsonb) from public, anon, authenticated;
