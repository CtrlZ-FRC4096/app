-- Feedback: mentors and admins can mark an idea or problem done, so whoever
-- sent it sees that it was dealt with. Before this they could only delete it.
--
--   done      whether it's been dealt with. The only column the app can change.
--   done_at   when it was marked done. Filled in by the trigger below.
--   done_by   who marked it. Filled in by the trigger. Empty if their member
--             row is deleted later.
--
-- Marking it not done again empties done_at and done_by.

alter table public.feedback_posts
  add column done boolean not null default false,
  add column done_at timestamptz,
  add column done_by uuid references public.members (id) on delete set null,
  add constraint feedback_posts_done check (done = (done_at is not null));

-- People can still only write the kind and the text of a new post, so nobody
-- can send one that's already done. What someone wrote can't be changed.
revoke insert on table public.feedback_posts from authenticated;
grant insert (kind, text), update (done) on table public.feedback_posts to authenticated;

create policy "Mentors and admins can mark feedback done"
  on public.feedback_posts for update to authenticated
  using ((select private.is_mentor()))
  with check ((select private.is_mentor()));

-- When a post is marked done, or not done again: note when and who.
create function private.feedback_post_done()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.done is distinct from old.done then
    new.done_at := case when new.done then now() end;
    new.done_by := case when new.done then auth.uid() end;
  end if;
  return new;
end;
$$;

create trigger feedback_post_done
  before update on public.feedback_posts
  for each row execute function private.feedback_post_done();
