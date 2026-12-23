-- The Programming subteam is now called Software, as on the Roster. The
-- task board's SUBTEAMS and the pit checklist's PIT_SUBGROUPS (in each
-- module's data.ts) have the new name, so saved tasks and checklist items
-- move to it here. Neither column has a fixed list in the database, so
-- nothing else changes.
--
-- The tasks trigger only limits people using the app (auth.uid() is set),
-- and the notification trigger only runs when a task's people change, so
-- this sends nothing.

update public.tasks set subteam = 'Software' where subteam = 'Programming';

update public.pit_checklist_items set subgroup = 'Software' where subgroup = 'Programming';
