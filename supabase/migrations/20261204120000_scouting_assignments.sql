-- Scouting assignments (#285): who scouts which robot in which match.
--
-- Each row is one scout in one position (Red 1 to Blue 3) in one
-- qualification match at one event. The strategy team makes a rotation in
-- the app and can change any one; each scout sees their own matches, and
-- the match form fills in the match, position and team for them.
--
--   - Every member reads every assignment, so scouts can see who's on
--     before and after them and swap.
--   - The strategy team (#167: strategy members, student leaders, mentors
--     and admins, private.is_strategy()) adds, changes and removes them.
--   - One scout per position per match: unique (event, match, position).

create table public.scouting_assignments (
  id uuid primary key default gen_random_uuid(),
  -- The event, like 2026ilch.
  event_key text not null check (char_length(event_key) between 1 and 40),
  -- The qualification match number.
  match_number integer not null check (match_number between 1 and 300),
  position text not null check (position in ('Red 1', 'Red 2', 'Red 3', 'Blue 1', 'Blue 2', 'Blue 3')),
  -- Who scouts it. Removing a member removes their assignments.
  member_id uuid not null references public.members (id) on delete cascade,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references public.members (id) on delete set null,
  unique (event_key, match_number, position)
);

create index on public.scouting_assignments (event_key, member_id);

alter table public.scouting_assignments enable row level security;

-- Signed-out visitors get nothing. Only the scout can be changed, so a row
-- never turns into a different match or position: remove it and add another.
revoke all on table public.scouting_assignments from anon, authenticated;
grant select, insert, delete on table public.scouting_assignments to authenticated;
grant update (member_id) on table public.scouting_assignments to authenticated;

-- Changes show up on every phone straight away.
alter publication supabase_realtime add table public.scouting_assignments;

-- The rules. Wrapping the helpers in (select ...) lets the database work out
-- the answer once per query instead of once per row.

create policy "Members read scouting assignments"
  on public.scouting_assignments for select to authenticated
  using ((select private.is_member()));

create policy "The strategy team assigns scouts, as themselves"
  on public.scouting_assignments for insert to authenticated
  with check ((select private.is_strategy()) and created_by = (select auth.uid()));

create policy "The strategy team changes who scouts"
  on public.scouting_assignments for update to authenticated
  using ((select private.is_strategy()))
  with check ((select private.is_strategy()));

create policy "The strategy team removes assignments"
  on public.scouting_assignments for delete to authenticated
  using ((select private.is_strategy()));
