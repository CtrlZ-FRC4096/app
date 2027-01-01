-- Build stages on projects. A project that's a robot subsystem, like the
-- intake, can show how far it has got: designed, built, wired, programmed
-- and tested. This takes the place of the separate Build progress page.
--
-- Who can do what is unchanged, because these are columns on task_projects:
-- everyone on the team sees them, and only student leaders, mentors and
-- admins (private.is_leader()) change them.
--
-- The build_subsystems table is left alone. The app doesn't use it any more;
-- a later migration can remove it.

alter table public.task_projects
  -- Most projects aren't subsystems, so they show no stages.
  add column is_subsystem boolean not null default false,
  -- Each stage's state by name, like {"Design": "Done"}. A stage that isn't
  -- there is Not started. The stages are STAGES in src/modules/tasks/data.ts,
  -- so adding one needs no migration. Kept if is_subsystem is switched off.
  add column stages jsonb not null default '{}' check (jsonb_typeof(stages) = 'object');
