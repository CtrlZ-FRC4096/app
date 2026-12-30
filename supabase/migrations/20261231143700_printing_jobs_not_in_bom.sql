-- The print board: things that aren't in the BOM, like jigs and pit tools.
--
-- Until now every job was a BOM part. Now a job is either a BOM part
-- (part_id) or something else, which has its own name instead.
--
--   name      What it is, like "Drill jig for the bellypan".
--   link      Where its file is, like Onshape or Google Drive. Optional.
--             Only https:// links, so a link can't run code when someone
--             opens it.
--   due_date  When it's needed. Optional.
--
-- A BOM part has none of these: its name, files and due date are in the BOM.
--
-- Who can do what stays the same: the policies in ..._printing_jobs.sql
-- cover every job. The new columns are added to the ones people may write.
-- What a job is still can't be switched to a different BOM part later.

alter table public.printing_jobs
  alter column part_id drop not null,
  add column name text check (char_length(trim(name)) between 1 and 100),
  add column link text check (link ~ '^https://\S+$' and char_length(link) <= 2000),
  add column due_date date,
  add constraint printing_jobs_part_or_name check (
    (part_id is null and name is not null)
    or (part_id is not null and name is null and link is null and due_date is null)
  );

grant insert (name, link, due_date), update (name, link, due_date)
  on table public.printing_jobs to authenticated;
