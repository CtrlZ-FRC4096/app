# Scouting assignments (#285)

Who scouts which robot in which match. The strategy team makes a rotation; each scout sees their matches, and the match form fills in the robot for them.

## For scouts: My matches

At the top of the match form (`MyMatches.tsx`), for anyone with assignments at the current event:

- **Your next match**, like "Q12 · Red 2 · Team 254" (the team comes from the schedule once it's loaded), with **Scout this match**: it sets your position, fills in the match number and fills in the team. The button says "Filled in below" once it has.
- **All my matches**, folded up: every match you're assigned, with **Coming up**, **Saved** (this phone has an entry for it) or **Played, not saved here** (the schedule has its score, but this phone has no entry).
- Scouts with no assignments don't see any of this.

`myMatches()` in `data.ts` works it out.

## For the strategy team: Assign scouts

At `#/scouting/assign` (`AssignPage.tsx`), in the Scouting switch as **Assign** and in the menu as **Assign scouts**. Strategy members, student leaders, mentors and admins only, like the other strategy pages (#167).

- **Make a rotation:** pick who's scouting, in order, the first and last match (the last fills in from the schedule) and how many matches a shift is (5 to start). Each shift, the next scouts in the list take one robot each and keep it for the whole shift, then hand over, so everyone gets about the same number of matches and regular breaks. With fewer than 6 scouts, some robots aren't scouted each match, and which ones changes each shift. Making a rotation again replaces what was assigned for those matches (after a confirm) and leaves other matches alone. `makeRotation()` and `saveRotation()` in `data.ts`.
- **Who's scouting what:** how many matches each scout has, then each match, folded up. Open one to change who's on each robot, or pick **Nobody**. A scout can't be on two robots in one match (`setAssignment()`).

## The data

`scouting_assignments`: one row per scout, per position, per qualification match, per event (`supabase/migrations/20261204120000_scouting_assignments.sql`, rules tested in `supabase/tests/scouting-assignments.test.ts`). Everyone on the team reads them; the strategy team adds, changes and removes them. One scout per position per match. The rows are kept on the phone too, so My matches works with no Wi-Fi.

Demo mode has a made-up rotation for the example matches, with Alex (the demo student) next on Red 2 in Q3.

## Reminders (#286)

About 10 minutes before each assigned match, the scout gets a notification: "Scout Q12 in about 10 minutes", "Red 2, team 254. Tap to open the match form." It's in the app's bell, and on their phone if they turned phone notifications on. Tapping it opens the match form, where **Scout this match** fills in the robot. Scouts can switch these off under **What to notify me about → Scouting → My scouting matches**.

- **When:** The Blue Alliance's latest predicted time for the match, which moves as the event runs ahead or behind, or the printed time if there's no prediction.
- **Once:** each assignment's `reminded_at` is set when its reminder goes out, so nobody gets two. A match that's already been played, or started more than a minute ago, is marked without a notification, so nobody's reminded late. Swapping in a different scout clears it, so the new scout is reminded.
- **How it runs:** the database runs the `scouting-reminders` server function every minute (pg_cron). The rules are in `supabase/functions/scouting-reminders/reminders.ts`; the database part (`send_scouting_reminder()`) is in `supabase/migrations/20261220120000_scouting_match_reminders.sql`, tested in `supabase/tests/scouting-reminders.test.ts`. A mentor sets it up once: "Set up scouting match reminders" in `supabase/README.md`.
