-- The Grants module's table: grants, sponsorships and other funding the
-- team could apply for, and where each one stands.
--
-- Mentors and admins only: they see, add, change and delete every grant.
-- Students and student leaders get nothing, because it's about the team's
-- money and who the mentors are talking to.
--
-- private.is_mentor() (mentors and admins) is from the members migration.

create table public.grants (
  id uuid primary key default gen_random_uuid(),
  -- The app allows the same lengths (LIMITS in src/modules/grants/data.ts).
  title text not null check (char_length(title) between 1 and 120),
  funder text not null check (char_length(funder) between 1 and 120),
  -- As the funder says it, like "Up to $5,000". '' if unknown.
  amount text not null default '' check (char_length(amount) <= 60),
  -- Null for rolling or unknown.
  deadline date,
  -- The funder's page about it, or ''.
  link text not null default '' check (link = '' or (char_length(link) <= 500 and link ~ '^https?://\S+$')),
  notes text not null default '' check (char_length(notes) <= 2000),
  status text not null default 'new' check (status in ('new', 'looking', 'applied', 'won', 'rejected', 'skipped')),
  -- The mentor who follows it up. They get the Monday Slack message about it.
  owner uuid references public.members (id) on delete set null,
  -- When someone last checked the details on the funder's page.
  checked_on date,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references public.members (id) on delete set null
);

alter table public.grants enable row level security;

-- Signed-out visitors get nothing. Signed-in people get what the rules allow.
revoke all on table public.grants from anon, authenticated;
grant select, insert, update, delete on table public.grants to authenticated;

-- A grant another mentor adds or changes shows up straight away.
alter publication supabase_realtime add table public.grants;

-- The rules. Wrapping the helper in (select ...) lets the database work out
-- the answer once per query instead of once per row.

create policy "Mentors can see grants"
  on public.grants for select to authenticated
  using ((select private.is_mentor()));

create policy "Mentors can add grants as themselves"
  on public.grants for insert to authenticated
  with check ((select private.is_mentor()) and created_by = (select auth.uid()));

create policy "Mentors can change grants"
  on public.grants for update to authenticated
  using ((select private.is_mentor()))
  with check ((select private.is_mentor()));

create policy "Mentors can delete grants"
  on public.grants for delete to authenticated
  using ((select private.is_mentor()));
