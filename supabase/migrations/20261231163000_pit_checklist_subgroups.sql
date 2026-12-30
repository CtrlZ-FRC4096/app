-- Pit checklist: who's in each subgroup (Mechanical, Electrical and so on)
-- is now saved here, so it's set once and is the same on every device.
-- Before this, each browser kept its own lists.
--
-- One row per subgroup that someone has set up. A subgroup with no row
-- hasn't been set up yet, and its items can go to anyone. A row with nobody
-- in it means the subgroup is set up and empty, which isn't the same thing.
--
-- Who can do what:
--   student leaders, mentors, admins   see and change who's in each subgroup
--   students                           nothing: their page doesn't use it
--
-- private.is_leader() is from ..._student_leaders.sql: true for student
-- leaders, mentors and admins whose access is on.

create table public.pit_checklist_subgroups (
  id uuid primary key default gen_random_uuid(),
  -- One of PIT_SUBGROUPS in src/modules/status/data.ts, except General,
  -- which is always everyone.
  subgroup text not null unique check (char_length(subgroup) between 1 and 40 and subgroup <> 'General'),
  -- Members' ids. An array, like assignee_ids on the items, so a removed
  -- member's id can stay here; the app shows them as "Former member".
  member_ids uuid[] not null default '{}',
  created_at timestamptz not null default now(),
  -- Who first set the subgroup up.
  created_by uuid default auth.uid() references public.members (id) on delete set null
);

alter table public.pit_checklist_subgroups enable row level security;

-- People only ever write these columns; the database fills in the rest.
-- There's no delete: taking everyone out leaves the subgroup empty.
revoke all on table public.pit_checklist_subgroups from anon, authenticated;
grant select on table public.pit_checklist_subgroups to authenticated;
grant insert (subgroup, member_ids), update (member_ids) on table public.pit_checklist_subgroups to authenticated;

-- A change on one device shows on the others straight away.
alter publication supabase_realtime add table public.pit_checklist_subgroups;

create policy "Leaders can see who's in each pit subgroup"
  on public.pit_checklist_subgroups for select to authenticated
  using ((select private.is_leader()));

create policy "Leaders can set up a pit subgroup"
  on public.pit_checklist_subgroups for insert to authenticated
  with check ((select private.is_leader()));

create policy "Leaders can change who's in a pit subgroup"
  on public.pit_checklist_subgroups for update to authenticated
  using ((select private.is_leader()))
  with check ((select private.is_leader()));
