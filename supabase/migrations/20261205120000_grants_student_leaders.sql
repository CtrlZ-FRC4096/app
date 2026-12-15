-- Student leaders get the Grants module too: they see, add, change and
-- delete every grant, the same as mentors and admins. Students still get
-- nothing.
--
-- private.is_leader() (student leaders, mentors and admins) is from
-- ..._student_leaders.sql. The mentor-only rules from ..._grants.sql are
-- swapped for these.

drop policy "Mentors can see grants" on public.grants;
drop policy "Mentors can add grants as themselves" on public.grants;
drop policy "Mentors can change grants" on public.grants;
drop policy "Mentors can delete grants" on public.grants;

create policy "Leaders can see grants"
  on public.grants for select to authenticated
  using ((select private.is_leader()));

create policy "Leaders can add grants as themselves"
  on public.grants for insert to authenticated
  with check ((select private.is_leader()) and created_by = (select auth.uid()));

create policy "Leaders can change grants"
  on public.grants for update to authenticated
  using ((select private.is_leader()))
  with check ((select private.is_leader()));

create policy "Leaders can delete grants"
  on public.grants for delete to authenticated
  using ((select private.is_leader()));
