# Attendance

Who said they'd come, when they checked in and out, and attendance points.

- **Everyone sees their own** at the top of the tab: points, hours and
  meetings for the dates being counted, and each of their days. They're
  matched by Slack account, so someone added by name only (a Jibble name
  that matched no Slack account) sees nothing until a mentor fixes it. The
  home page tile shows their points and hours this period.
- **Requests for missing hours.** Anyone can ask for hours that are missing,
  from their own attendance: a forgotten check-out, or a whole session they
  didn't check in for, with a note. Mentors and admins see the requests at
  the bottom of **Team attendance** and approve or decline them, and the home page
  says so once a request has waited a day. Approving adds the times as check-ins and check-outs made
  by hand, in the database in the same step, so hours and points update
  straight away. People can take back a request until it's decided.
- **Mentors and admins see everyone's** on their own page, **Team
  attendance** (`#/team-attendance`, in the Admin menu), and are the only
  ones who can change anything. Attendance is personal information about students: the
  database's rules give everyone else only their own rows, read-only.

This replaces the team's attendance notebook (Python, reading a Slack
export into an Excel workbook). It works the same way:

- **Who's listed:** everyone in the attendance channel in Slack (not bots or
  deactivated accounts), whether or not they've used Jibble, the poll or
  the app, plus anyone those have mentioned. Mentors hide people who
  shouldn't count (mentors, parents).
- **Names** are each person's Slack **full name**, kept up to date every
  night. To change a name, like adding a last name, change the full name in
  Slack (the person can, in their profile), and the app follows the next
  night. Only Jibble names that matched no Slack account keep Jibble's name.
- **RSVPs** come from the attendance poll in the attendance channel: the app's own (see below), or Simple Poll before it. Votes for
  the first option (:one:) mean yes; any other option means no. The last
  poll posted on a day counts.
- **Check-ins and check-outs** come from clocking in with the app or the
  shop kiosk (below). Before that they came from Jibble's "jibbled in /
  jibbled out" messages, which are kept. The nightly pull doesn't read
  Jibble anymore; importing a Slack export still does, matching names to
  Slack accounts: exactly, then by first two words, then by the closest
  similar name (like `difflib`).
- **Hours** pair each check-in with the next check-out. A double check-in is
  ignored. Someone who never checks out gets no hours that day until a
  mentor adds the check-out.
- **Points** per day, plus 3 to start each points period. A full session is
  2 hours or more (`FULL_SESSION_HOURS`; the old spreadsheet used 1.5):

  | Poll answer | Didn't come | Under 2 h | 2 h or more |
  |:--|--:|--:|--:|
  | Yes | −1 | 1 | 3 |
  | No | 1 | 1 | 2 |
  | No answer | 0 | 1 | 2 |

  Today doesn't count until someone has clocked out, or the day ends: saying
  Yes in the morning doesn't take a point off before the meeting.

Days and times are in Central time, whatever the computer's time zone.

## Clocking in from the app

This replaced Jibble, and counts the same way Jibble check-ins did.

- **Clock in / Clock out** at the top of the tab, for everyone. Tap when you
  get to the shop and again when you leave. The database sets the time to
  now, whatever the phone says, so nobody can clock in for earlier. Someone
  with no attendance yet gets their row (matched to their Slack account) the
  first time they clock in.
- **Here now**, on Team attendance, for mentors and admins: who's clocked in, and since when.
  **Clock everyone out** at the end of the night clocks them all out at once,
  so nobody loses their hours for forgetting.
- It's the honor system: people can clock in from anywhere. Mentors ignore a
  wrong check-in the same way as a Jibble one (choose the name).
- Check-ins from the app are marked `source = 'app'`. People can only add
  their own, never change or remove them (`..._attendance_clock_in.sql`,
  tested in `supabase/tests/attendance-clock-in.test.ts`).

### The shop kiosk

For people without their phone: a computer at the shop open to `#/kiosk`
(`KioskPage.tsx`), the one page in the app that needs no sign-in.

- A mentor sets a **PIN** (4 to 12 digits) under **Shop kiosk** at the bottom
  of Team attendance, opens the link on the shop computer, and types it
  once. That computer remembers it. Changing the PIN makes it ask again.
- People **tap their name** to clock in, and again to clock out. Marked
  `source = 'kiosk'`, at the database's time.
- It lists the people active on the Roster, or everyone not hidden until a
  mentor marks anyone active.
- **What it can do:** with the right PIN, list names with whether each is
  here today, and clock someone in or out. Nothing else: no hours, no
  points, no other data. Two database functions do this and check the PIN
  themselves (`kiosk_list`, `kiosk_clock` in `..._attendance_kiosk.sql`,
  tested in `supabase/tests/attendance-kiosk.test.ts`). They're the only
  things in the database someone who isn't signed in can use.
- The PIN is stored only as a salted hash, in a table the app can't read.
  Wrong PINs add up until 15 minutes after the last one.
  After 5 wrong PINs the kiosk locks for 15 minutes; setting the PIN again
  unlocks it.
- In demo mode the PIN is `123456` until a mentor changes it.
- **Installing it:** on the kiosk page, use the browser's **Install app** (Chrome,
  Edge) or **Add to Home Screen** (iPad, Android). It installs as its own app,
  **Ctrl-Z Kiosk**, that opens straight to the kiosk, full screen, next to the
  team app (`public/kiosk.webmanifest`, which `index.html` links while the
  page shows `#/kiosk`). For a computer nobody should leave the kiosk on,
  start Chrome with `chrome.exe --kiosk https://app.team4096.org/#/kiosk`.

## The attendance poll in Slack

This replaces Simple Poll. On the morning of every Shop or Kickoff day on the
team calendar, the team app's bot posts in the attendance channel:

> **Coming to Shop today?** Tuesday, Jan 13 at 6:00 PM
> [Yes, I'll be there] [No, I can't make it]
> Counts toward attendance points. Change your answer any time today.

- **Which days:** days with a team calendar event named **Shop**, or starting
  **Shop -** or **Shop-** (like "Shop - Build"), or starting **Kickoff**, in any
  case (`isPollEvent()` in `supabase/functions/attendance-poll/poll.ts`).
  Every other event, like mentor calls or outreach, gets no poll; neither
  does "Shop day" or "Shopping trip". All-day Shop and Kickoff events count
  too, and their poll shows the date only. The first one that day names the
  poll.
- **Tapping a button** saves the answer straight away as that person's RSVP
  (`source = 'poll'`, the same as Simple Poll's), and they get a private
  "Got it" only they can see. Tapping the other one changes it, any time
  that day. The poll never shows how many are coming or who answered:
  that's only in the app, on the RSVPs tab. Someone new gets an attendance
  row named from Slack.
- An answer a mentor **set by hand** stays; they're told to ask the mentor.
- A poll from an earlier day is **closed**: tapping it changes nothing.
- **Reminders:** at **8 AM**, when phones silenced overnight notify again,
  and **2 hours before the meeting** (noon for an all-day event like
  Kickoff), the bot posts the same poll again with **@channel**, so everyone
  is pinged, like Simple Poll's reminder. The earlier message then turns into
  a link to it, so there's one set of buttons. Each goes out once. If the two
  are less than 2 hours apart (a 10 AM meeting), there's only the 8 AM one
  (`reminderDue()` in `poll.ts`).
- **Points** work exactly as before: Yes means :one:, No means any other answer.

**While switching over, don't run Simple Poll on the same days.** The
nightly pull still reads Simple Poll's messages, and would replace answers
from the new poll for that day.

How it works: the **Post the attendance poll** workflow
(`.github/workflows/attendance-poll.yml`) runs every half hour from about
6 AM to 7:30 PM and asks the `attendance-poll` server function to post. The
function checks the calendar and posts once a day from 7 AM, then each reminder once
(`reminders_sent` in `attendance_polls`, from `..._attendance_poll_reminder.sql`). Slack sends button taps to the same
function, which checks Slack's signature, saves the answer with
`answer_attendance_poll` (`..._attendance_slack_poll.sql`) and sends the
private reply. The polls are kept in `attendance_polls`, which only mentors can
read. Tests: `supabase/tests/attendance-poll.test.ts`.

### Set up once (a mentor with the Slack app and Supabase)

1. **Turn on buttons in the Slack app.** At [api.slack.com/apps](https://api.slack.com/apps),
   open the team app → **Interactivity & Shortcuts** → switch **Interactivity** on,
   and set the **Request URL** to
   `https://<project ref>.supabase.co/functions/v1/attendance-poll`
   (the project ref is the start of the Supabase project's address). **Save Changes**.
   The bot already has the permissions it needs (`chat:write`, `users:read`)
   and is in the attendance channel for the nightly pull.
2. **Give Supabase Slack's signing secret.** In the Slack app, **Basic Information**
   → **App Credentials** → **Signing Secret** → **Show**, and copy it. In Supabase,
   **Edge Functions → Secrets**, add `SLACK_SIGNING_SECRET`.
3. **Make a password for the morning workflow.** Make a long random one,
   for example `openssl rand -hex 32` in a terminal, or a password manager's
   generator. Add it in two places, with the same name, `ATTENDANCE_POLL_SECRET`:
   - Supabase: **Edge Functions → Secrets**.
   - GitHub: **Settings → Environments → database → Add environment secret**.
4. **Check:** in the app, **Members → Server functions → Check them** should
   say the attendance poll's keys are set.
5. **Test it, privately, any day:** in GitHub, **Actions → Post the attendance
   poll → Run workflow**, and type your Slack member ID in **test_to** (in
   Slack: your profile → **⋮** → **Copy member ID**). The bot messages *you*
   a test poll, for today's Shop or Kickoff event or a made-up Shop at 6 PM.
   Tap a button: a private "Test worked" reply and the count changing mean
   Slack's side works. Test polls save nothing. If the tap shows an error
   instead, check Interactivity's Request URL and `SLACK_SIGNING_SECRET`.
   (Running it with **test_to** empty posts the real poll, on Shop or Kickoff
   days only, once a day.)
6. **Stop Simple Poll** in the attendance channel.

`ATTENDANCE_CHANNEL_ID` and `SUPABASE_URL` are already set in GitHub for the
nightly pull and deploys. Never paste the secrets anywhere else.

## Using it

1. **Import**: a workspace admin exports Slack, unzips it, and a mentor
   chooses the folder on the Import tab. Only Slack IDs, names, check-in
   times and poll votes are saved. Importing again only adds what's new.
2. **Points, Hours, Check-ins, RSVPs**: the same sheets as the old workbook,
   with a CSV download for each. Every sheet shows each person's points,
   hours and days here side by side, and sorts by its own: Points by
   points, Hours by hours. Click a column's heading to sort by it instead.
3. **Edit periods** (next to "Count points over"): the dates points are counted over, like "2027 build season,
   Jan 9 to Apr 17" (leave the last day empty while it's still going).
   Everyone starts a period with 3 points and only its meetings count.
   Only mentors and admins save periods, like "Fall 2026" or "2027 build
   season", and everyone sees the same ones. The tab opens on the most
   recent one: the period that includes today, or else the last one that
   started (so between seasons it still shows last season). Anyone can
   switch with "Count points over" to another period, all time, or any
   dates, until the app is reloaded.
4. **Fixes**: choose a name to add a missed check-out, change an RSVP,
   ignore a wrong check-in, or hide someone (mentors, parents) from the
   tables. Manual RSVPs are never overwritten by importing again.

## Pulling from Slack automatically

Once set up, the **Pull attendance from Slack** workflow reads the
attendance channel once a day, late in the evening after meetings, and adds
anything new: poll answers. It doesn't read Jibble's check-ins anymore
(`syncPayload()` in `sync.ts` leaves them out). It also reads who's in the channel, adds
anyone missing, and updates everyone's name from Slack
(`private.sync_attendance_members`, from `..._attendance_slack_members.sql`). Nobody has to export Slack. The tab shows
when the last pull ran, and mentors see a warning on the home page once a
day and a half goes by without one. It follows the same rules as importing an export: it updates poll
answers but never ones a mentor set by hand, and never brings back a
check-in a mentor ignored. Each pull re-reads the last 3 days, to catch late
poll votes.

Set up once (needs a Slack workspace admin and a GitHub repo admin):

1. **Give the Slack app a bot.** At [api.slack.com/apps](https://api.slack.com/apps), open the team app (the one
   used for sign-in) → **OAuth & Permissions** → **Bot Token Scopes**, and add:
   - `channels:history` (or `groups:history` if the attendance channel is private)
   - `channels:read` (or `groups:read` if private), to see who's in the channel.
     Without it the pull still runs, but nobody new is added; the run shows a warning.
   - `users:read`

   Then **Install to Workspace** (or **Reinstall**), and copy the **Bot User OAuth Token** (`xoxb-...`).
2. **Invite the app to the channel.** In the attendance channel, type `/invite @Ctrl-Z Team App`.
3. **Find the channel ID.** Click the channel's name; the ID (starting with `C`) is at the bottom of the window.
4. **Give GitHub the token and the channel.** In the repo's settings:
   - **Environments → database → Add environment secret:** `SLACK_BOT_TOKEN`, the `xoxb-...` token.
   - **Secrets and variables → Actions → Variables:** `ATTENDANCE_CHANNEL_ID`, the channel ID.
   - Optional, same place: `ATTENDANCE_SINCE`, the first day to pull, such as `2026-01-01`. Without it, the first pull goes back 180 days.
5. **Run it once:** Actions → **Pull attendance from Slack** → **Run workflow**. After that it runs every night. Run it by hand any time you want the latest straight away.

**Pulling older history.** Each pull only reads from the last one onward
(the first goes back 180 days, or to `ATTENDANCE_SINCE`). To bring in
older messages, use **Run workflow** and type a day in **Pull from this
day**, like `2025-09-01`. It reads the channel from that day to now;
anything already pulled is skipped, and answers a mentor set by hand stay.
The log says which day the oldest message Slack sent back is from. On
Slack's free plan the bot can only read the last 90 days, so for anything
older, import a Slack export on the Import tab.

The bot token can only read the channels the app is invited to, and the
member list. It lives only in the `database` environment, which only `main`
can use, so pull requests can't read it. Never put it in the code.

## Required Mondays

Students have to come to the Monday meetings on the team calendar. This
replaces the absence Google Form and reading the Slack channel by hand.

- **Who it's for:** the people a mentor marked **active this season** on
  the Roster (Admin menu), with or without an app account
  (`requiredPeople()` in `data.ts`, reading `activeRosterIds()` from
  `src/modules/roster/data.ts`). The Roster lists everyone here who isn't
  hidden. People who aren't active don't see the Required Mondays panel.
- **Which Mondays:** every Monday with a meeting on the team Google
  Calendar (an event with a start time; all-day events like competitions
  don't count). They're read through `src/core/calendar.ts` for the dates
  being counted plus the next 4 weeks, so nothing is copied into the
  database. Mentors and admins can mark one **not required** (a holiday
  still on the calendar, say) with an optional reason, and make it required
  again. Those are kept in `attendance_not_required`.
- **Coming** means clocking in that day (from the app, the kiosk, or
  Jibble before; any check-in that isn't ignored), however long they stayed.
- **Asking for a Monday off:** under Your attendance, students and student
  leaders see the required Mondays in the next 4 weeks and **ask for one
  off**, with a reason. Mentors and admins don't: the Mondays aren't
  required for them, and the database doesn't let them send requests.
  They can also say why they missed one afterwards; mentors see that
  marked **Sent after**. These are kept in `attendance_absences`.
- **Approving:** a request **waits** until a mentor or admin approves or
  declines it, under **Monday off requests** in the Required Mondays view.
  Only an approved one counts as **excused**; a declined one counts as if
  they never asked (missed, unless they came). A mentor can change their
  mind, but nothing goes back to waiting. People take back their own only
  while it's waiting. Requests sent before approval existed count as
  approved. The home page tells mentors and admins about one that has
  waited a day, or whose Monday is tomorrow or sooner.
- **Admins get a notification** for each new request, in the app and on
  their phone ("Monday off: Riley Park", or "Missed Monday: …" when it's
  sent after), opening the requests. Each admin can switch it off under
  Attendance → **Monday off requests** on the Notifications page; nobody
  else sees that switch (`roles: ['admin']` in `index.ts`). The trigger is
  `notify_admins_of_absence()` in `..._attendance_absence_approval.sql`,
  tested in `supabase/tests/attendance-required-mondays.test.ts`.
- **The link:** `#/attendance/mondays` (like
  `https://app.team4096.org/#/attendance/mondays`) opens the form, to send to
  students and parents. Mentors copy it from the top of the Required
  Mondays view. Students sign in with Slack and land on their Required
  Mondays; someone not on this season's Roster is told to ask a mentor.
  Mentors and admins are sent on to the Monday off requests
  (`#/team-attendance/mondays`). Parents don't fill it
  in: they get the link so they know where their student asks.
- **Missed** is a required Monday with no check-in and no approved or
  waiting request. Today counts as coming up until the night's pull from
  Slack.
- **None of this changes hours or points.**
- **Mentors and admins** pick **Required Mondays** under View on Team attendance: a row per
  person with how many they missed, were excused from and came to, and a
  column per required Monday (most missed first, with a CSV download), the
  Monday meetings with the switch for required or not, and every Monday
  off request with its reason, waiting ones first. They can remove a
  request, which makes that Monday missed again unless the person checked
  in.

The rules are in `required.ts` (tested in `required.test.ts`); the tables,
loading the calendar and sending absences are in `data.ts`; the screens are
`RequiredMondays.tsx`. Demo mode has no team calendar, so `data.ts` makes
up Monday meetings on Jan 5, 12 and 19, 2026 (the example check-ins' weeks;
Jan 19 is marked not required) and the next few Mondays from today.

## Files

| File | What it does |
|:--|:--|
| `slack-export.ts` | Reads users, polls and Jibble messages, and matches Jibble names to Slack accounts |
| `sync.ts` | Builds what the daily pull sends to the database |
| `../../../scripts/attendance-sync.ts` | The daily pull itself: reads Slack, writes to the database |
| `points.ts` | Sessions, hours and points (the rules above) |
| `periods.ts` | Points periods: which one includes today, and what dates to count |
| `time.ts` | Central-time days and times |
| `required.ts` | Required Mondays: which Mondays count, and who came, was excused or missed |
| `data.ts` | The tables, importing, fixes, periods, required Mondays and CSV |
| `AttendancePage.tsx` | The Attendance page: your own |
| `TeamAttendancePage.tsx` | The Team attendance page: everyone's, for mentors and admins |
| `ClockPanel.tsx`, `RangePicker.tsx`, `RequiredMondays.tsx`, `MyAttendance.tsx`, `AttendanceGrid.tsx`, `PersonPanel.tsx`, `PeriodsPanel.tsx`, `ImportPanel.tsx`, `RequestsPanel.tsx` | The sections of those two pages |
| `KioskPage.tsx` | The shop kiosk |

Tables: `attendance_people`, `attendance_checks`, `attendance_rsvps`
(`supabase/migrations/..._attendance.sql`), and `attendance_syncs` with the
function the pull calls (`..._attendance_slack_pull.sql`), and
`attendance_periods` (`..._attendance_periods.sql`), and
`attendance_absences` and `attendance_not_required`
(`..._attendance_required_mondays.sql`). Permission tests:
`supabase/tests/attendance.test.ts`, `attendance-pull.test.ts` and
`attendance-required-mondays.test.ts`.

Changes to this folder and `scripts/` need a mentor's approval, because the
daily pull runs this code with the database password and the Slack token.

## Next

See issue #13 for what's left from the original plan.
