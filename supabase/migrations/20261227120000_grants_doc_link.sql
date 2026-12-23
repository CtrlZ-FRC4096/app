-- Fundraising: a link to our own application for each grant, like the
-- Google Doc in Fundraising > Essays with what we wrote. The page shows it
-- as "Our application doc" next to the deadline.
--
--   doc_link  A web address, or '' for none. The app allows the same
--             (LIMITS.doc_link in src/modules/grants/data.ts).
--
-- Who can see and change it is the same as the rest of a grant: the
-- policies in ..._grants.sql and ..._grants_student_leaders.sql, which
-- cover every column.

alter table public.grants
  add column doc_link text not null default ''
  check (doc_link = '' or (char_length(doc_link) <= 500 and doc_link ~ '^https?://\S+$'));
