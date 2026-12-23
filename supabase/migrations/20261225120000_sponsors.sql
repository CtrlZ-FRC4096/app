-- The Fundraising module's sponsors: companies and people who support the
-- team, with what they give. Past sponsors are kept, marked not current.
--
-- The same people as grants: student leaders, mentors and admins see, add,
-- change and delete every sponsor. Students get nothing.
--
-- private.is_leader() (student leaders, mentors and admins) is from
-- ..._student_leaders.sql.

create table public.sponsors (
  id uuid primary key default gen_random_uuid(),
  -- The app allows the same lengths (SPONSOR_LIMITS in src/modules/grants/data.ts).
  name text not null check (char_length(name) between 1 and 120),
  -- What they give, like "$1,000 a season" or "5% off parts". '' if unknown.
  gives text not null default '' check (char_length(gives) <= 120),
  -- Their website, or ''.
  link text not null default '' check (link = '' or (char_length(link) <= 500 and link ~ '^https?://\S+$')),
  notes text not null default '' check (char_length(notes) <= 2000),
  -- False for a past sponsor.
  current boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references public.members (id) on delete set null
);

alter table public.sponsors enable row level security;

-- Signed-out visitors get nothing. Signed-in people get what the rules allow.
revoke all on table public.sponsors from anon, authenticated;
grant select, insert, update, delete on table public.sponsors to authenticated;

-- A sponsor someone else adds or changes shows up straight away.
alter publication supabase_realtime add table public.sponsors;

-- The rules. Wrapping the helper in (select ...) lets the database work out
-- the answer once per query instead of once per row.

create policy "Leaders can see sponsors"
  on public.sponsors for select to authenticated
  using ((select private.is_leader()));

create policy "Leaders can add sponsors as themselves"
  on public.sponsors for insert to authenticated
  with check ((select private.is_leader()) and created_by = (select auth.uid()));

create policy "Leaders can change sponsors"
  on public.sponsors for update to authenticated
  using ((select private.is_leader()))
  with check ((select private.is_leader()));

create policy "Leaders can delete sponsors"
  on public.sponsors for delete to authenticated
  using ((select private.is_leader()));
