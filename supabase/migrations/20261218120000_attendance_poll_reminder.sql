-- The attendance poll's reminders: at 8 AM, and about 2 hours before the
-- meeting (noon for an all-day event), the bot posts the poll in the channel
-- again with @channel, like Simple Poll did. This counts how many have gone
-- out, so each goes out once. Only the attendance-poll server function (with
-- the secret key) sets it; mentors can still read attendance_polls, as before.
alter table public.attendance_polls
  add column reminders_sent smallint not null default 0 check (reminders_sent between 0 and 2);
