-- Match simulator: robot designs people have saved, for anyone on the team
-- to drive. The page checks every number again before it uses a design
-- (src/modules/match-sim/engine/design.ts); here we only keep it a sensible size.

create table public.match_sim_robots (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 40),
  year integer not null check (year between 1992 and 2100),
  design jsonb not null check (jsonb_typeof(design) = 'object' and octet_length(design::text) <= 60000),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references public.members (id) on delete set null
);

alter table public.match_sim_robots enable row level security;

revoke all on table public.match_sim_robots from anon, authenticated;
grant select, insert, delete on table public.match_sim_robots to authenticated;

alter publication supabase_realtime add table public.match_sim_robots;

create policy "Members can read robots"
  on public.match_sim_robots for select to authenticated
  using ((select private.is_member()));

create policy "Members can save robots as themselves"
  on public.match_sim_robots for insert to authenticated
  with check ((select private.is_member()) and created_by = (select auth.uid()));

create policy "People can remove their own robots, and mentors any"
  on public.match_sim_robots for delete to authenticated
  using ((select private.is_mentor()) or ((select private.is_member()) and created_by = (select auth.uid())));

-- No update rule: to change a robot, save a new one.
