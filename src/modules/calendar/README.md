# Calendar

What's coming up on the team's Google Calendar: build sessions, outreach
and competitions, up to a year ahead, and the past year's events, with who
signed up. The list shows the next 8 weeks, with **Show later events** for
the rest, and **Show past events** for the past year. The home page tile shows the next
event, like "Next: Build session, Tue 6 PM". This is #12 and #95.
The month is at the top, above the list (#227).

The events live in Google Calendar, not in the app's database. The page
loads them when it opens, at most every 10 minutes, or when someone clicks
**Refresh**.

**Adding events.** Student leaders and mentors (and admins) see **Add
event**, and **Change** and **Remove** on events the app added. Students
see the events and sign up, but ask a student leader or mentor to add or
change one. The app never changes the details of events made in Google
Calendar: change those in Google Calendar. It can turn sign-ups on for
them, though (below). If saving doesn't work, the form stays open and says
why above its buttons, until you save again.

**Links to an event.** Every event that takes sign-ups, in the app or by
link, has **Copy link**, for slides, Slack or an email. The link, like
`https://app.team4096.org/#/calendar/event/abc123` (`eventLink()` in
`data.ts`), opens the Calendar scrolled to that event, with a blue outline,
after signing in. If it's in the past or later events, those show too.
If the event is gone, the page says so and shows the rest of the calendar.

**QR codes for an event.** Next to Copy link, **Copy QR code** copies a
picture (PNG) of a code to the clipboard, to paste into slides or a poster.
Scanning it opens the same link as Copy link, always on the team site
(`eventQr()` in `data.ts`). People sign in to the app, so it's for team
members, not parents or outside volunteers.

**Duplicating events.** Student leaders and mentors see **Duplicate** on
every event, including past ones and ones made in Google Calendar. It
opens the Add event form at the top of the page, filled in from that event:
change the day, and anything else, then **Add event**. The copy is a new
event the app adds. If it takes sign-ups in the app, it gets the original's
roles too, with their times and spots, but not who signed up
(`duplicateForm()` in `data.ts`). A role's time is copied as typed, so
check any that name a day, like "Fri, Jan 29".

**Sign-ups** come two ways. Pick one under "Sign-ups" when you add an event:

- **In the app.** People tap **Sign up** on the event (and **Cancel
  sign-up** to take it back), and everyone sees who's going: "Going (2):
  Jordan Kim, Pat Chen". There are no limits on how many can sign up.
  Student leaders and mentors also see **Edit list**, to sign someone else
  up or take anyone off. These are kept in the `calendar_signups` table.

  **Roles.** An event that takes sign-ups in the app can have roles, like
  Concessions, Setup and Teardown at an FLL event. Student leaders and
  mentors fill them in on the Add event form, with how many people each
  needs (`addEventWithRoles()` in `data.ts`), or tap **Add role** on an
  event that's already there, and give each a name and,
  if they like, a time ("9 AM – 1 PM"). Then each role has its own line,
  with who's doing it ("Going (2): …") and its own **Sign up** button, and
  the event's own Sign up button goes. One person can take several roles,
  but each only once. Anyone who signed up before there were roles is listed
  as "Signed up before there were roles". **Edit list** shows each role, to
  sign someone up for it, take people off, or **Remove role**, which takes
  everyone off it too. A role's name and time can't be changed: remove it
  and add it again.

  **Spots.** A role can say how many people it needs, like 2, the way the
  team's SignUpGenius sheets do. Fill in **Spots** when adding it, or
  change it under **Edit list** with **Save spots** (blank is no limit).
  The role shows "Going (1 of 2): …", and once it's full its button says
  **Full** and nobody else can sign up. Lowering the spots keeps whoever's
  already on it. The database checks the limit (`private.job_has_room()` in
  `..._calendar_job_spots.sql`), so two people can't both get the last
  spot. In the code and the database a role is called a job (`Job`,
  `addJob()`), since "role" there already means student, leader or mentor.
  Roles are kept in
  the `calendar_jobs` table, and each sign-up's `job_id` says which job
  it's for (null for the event as a whole).

  For **any** event still to come, including ones made in Google Calendar,
  student leaders and mentors see **Take sign-ups** (#159). It turns on
  sign-ups in the app and changes nothing else about the event: only a
  private mark the app keeps on it (`teamAppSignUps`). **Stop sign-ups**
  turns them off again. Whoever had signed up stays on the list, hidden,
  and comes back if sign-ups are taken again. An event with sign-up links
  can take sign-ups too: it keeps its link buttons.
- **With links,** to Google Forms or Slack posts (#226). An event can have
  several, each with an optional name, like one form for travel and one
  for the hotel. The event gets a button for each: **Sign up: Travel ↗**,
  **Sign up: Hotel ↗**, or just **Sign up ↗** for a link with no name. The
  Add event form takes up to 5: each link is a row with a Name box and a
  Link box, with **Add another link** and **Remove**. Put links there, not
  in Details: the form says so if a `Sign up:` line is typed into Details.
  **Both:** with **In the app** picked, **Add a sign-up link too** shows the
  link rows. Fill them in to give the event link buttons next to the
  app's sign-ups, like the FLL Sectional's roles in the app and a
  **Sign up: FIRST volunteers ↗** button for FIRST's own volunteer portal.
  For an event made in Google Calendar, add the `Sign up` lines below to its
  description in Google Calendar, then **Take sign-ups** in the app.

  For an event made in Google Calendar, add a line to its description for
  each link:

  ```
  Sign up (Travel): https://forms.gle/abc123
  Sign up (Hotel): https://forms.gle/def456
  ```

  The name in brackets is optional, so `Sign up: https://forms.gle/abc123`
  works too, as a plain **Sign up** button. The lines can also be a
  bulleted or numbered list. Each link has to be `https://`;
  a line with any other kind of link is left in the description and gets
  no button. The page shows the buttons instead of those lines.
  `signUpLinks()` in `data.ts` finds them.

The home page tile says "Sign-up open" when the next event has either.

**The month.** At the top of the page, above the list, is a month
calendar: a square for each day, Sunday to Saturday, starting on this
month, with today circled in blue. Days from the months before and after
are greyed. Each day shows its events: timed ones with their start time,
like "6 PM Build session", and all-day ones, like a competition, on every
day they last, marked orange. An event that goes past midnight shows on
both days, with its time only on the first. Days and times are Chicago's,
so an 11 PM event stays on its day on any phone. A day with more than 3
events shows 2 and "+2 more".

Past days show the events that were on them, so last month's qualifier,
and who went, is still there to copy. Tap a day or an event to scroll down to that day in the list, where its
details and buttons are. A day whose only event started earlier, like a
competition's second day, goes to the day the list shows that event under.
Days with nothing on aren't buttons. The month scrolls to the day by its
id, never with a `#` link, because the part of the address after `#` says
which page is open.

**Previous**, **Next** and **Today** change the month. The page loads
events from a year ago to a year ahead (`WEEKS_BACK` and `WEEKS_AHEAD` in
`data.ts`, 52 weeks each). The calendar server function gives at most 366
days at once, so `loadEvents()` asks twice and `mergeEvents()` puts them
together. A month past either end says so: "Events before Nov 5, 2025
aren't loaded", "Events after Jan 13 aren't loaded".

The list under the month shows the next 8 weeks (`LIST_WEEKS`), so it
stays short on a phone; **Show later events** adds the rest of the year
(`splitList()` in `data.ts`). **Show past events** adds the events that
ended before today, above the rest, by the day they started
(`pastByDay()`). Past events show who signed up, but take no more sign-ups.
An event that ended earlier today is in neither list until tomorrow.
Tapping a later or past day in the month shows them first, then goes to it.

On a phone each square shows a dot per event instead of titles (blue, or
orange for all-day events). A tablet has room for the titles, but they're too
small to tap, so on any touch screen tapping anywhere in a square goes to
that day. `monthGrid()` in `data.ts` works out the squares, `MonthView.tsx`
draws them, and `calendar.css` is how they look.

| File | What it does |
|:--|:--|
| `index.ts` | Tells the app about the module, and gives the home page tile the next event. |
| `data.ts` | Loads the events and works out what to show: by day, by month (`monthGrid()`), times, the next event, sign-up links. Adds, changes and removes events, and keeps the sign-ups. |
| `data.test.ts` | Tests for `data.ts`, and for the page in demo mode. |
| `CalendarPage.tsx` | The page: the month at the top, the events by day with their buttons, who's going, and the form for adding or changing an event. |
| `MonthView.tsx` | The month at the top of the page: a square per day with its events. Tapping one scrolls down to that day. |
| `calendar.css` | How the month looks, dots instead of titles on a phone, and the size of the events' buttons. |

## How it gets the events

`loadEvents()` calls `getCalendarEvents()` from `src/core/calendar.ts`,
which asks the `calendar` server function. That function holds the Google
key, so no key is ever in the site. In demo mode (your computer and the
tests) it gives made-up events instead, so you can work on this without
any keys. The made-up outreach night takes sign-ups in the app, and the
made-up competition has a sign-up link.

The last events loaded are saved on the device, so the page still shows
them with no connection, with when they're from.

## Who can do what, and where that's checked

| What | Students | Student leaders, mentors, admins | Checked by |
|:--|:--|:--|:--|
| See events and who's signed up | Yes | Yes | The `calendar` server function, and the `calendar_signups` table's rules |
| Sign themselves up, and cancel it | Yes | Yes | The `calendar_signups` table's rules |
| Add events, and duplicate them | No | Yes | The `calendar` server function (`calendarRequest()`) |
| Change and remove events the app added | No | Yes | The `calendar` server function (`calendarRequest()` and `mayChange()`) |
| Take sign-ups and stop sign-ups, on any event | No | Yes | The `calendar` server function (`calendarRequest()`), which changes only the event's sign-ups mark (`signUpsPatch()`) |
| Sign someone else up, or take anyone off | No | Yes | The `calendar_signups` table's rules (`private.is_leader()`) |
| See an event's roles, and sign up for them | Yes | Yes | The `calendar_jobs` and `calendar_signups` tables' rules |
| Add and remove roles, and change their spots | No | Yes | The `calendar_jobs` table's rules (`private.is_leader()`) |
| Sign up for a role that's full | No | No | The `job_has_room` trigger on `calendar_signups` |

The app also marks each event it adds with who added it
(`teamAppAddedBy`), as a record. It doesn't change who can edit it.

The database can't see Google Calendar, so it can't check that an event
takes sign-ups or hasn't ended. `signUp()` in `data.ts` checks those, so
the page says what's wrong.

## If adding events doesn't work (#158)

When events show on the page but Save fails, the app can read the team
calendar but Google won't let it write. The code is the same for reading and
writing, so it's almost always the calendar's setup:

1. **A mentor or admin checks the setup.** On the **Members** page, under
   **Server functions**, tap **Check them**, and read the Google Calendar line.
2. **"The app can see … but can't add events":** in Google Calendar, open
   the team calendar's **Settings and sharing**. Under **Share with specific
   people or groups**, change the `…@….iam.gserviceaccount.com` row to
   **Make changes to events**.
3. **If that option can't be picked, or doesn't stick,** the calendar is in
   a Google Workspace (a school or team domain), where the app counts as an
   outsider. The Workspace admin allows outsiders to change calendars: Admin
   console → Apps → Google Workspace → Calendar, under **General settings**
   for a calendar made with "Create new calendar", or **Sharing settings**
   for someone's main calendar. It can take up to a day.
4. **"Working" with a name ending in `iam.gserviceaccount.com`:** the app is
   using its own calendar, which nobody else sees. A mentor sets
   `GOOGLE_CALENDAR_ID` to the team calendar's Calendar ID, then runs the
   Deploy workflow again.
5. **"Working" with the team calendar's name, and Save still fails:** copy
   the message the form shows into an issue, with your role and whether it
   was an all-day event.

Setting up the keys is under "Server functions" in `supabase/README.md`.

## Slack reminder

The afternoon before an event, about 3 PM, the team's Slack bot messages
everyone signed up for it in the app: when and where it is, the roles they
took, and how to take their name off. Only events that take sign-ups in the
app, not ones with a sign-up link. People can switch it off under **Calendar
→ Events I'm signed up for** on the Notifications page. It's `eventReminder`
in `reminders.ts`, tested in `reminders.test.ts`, and switched on in
`src/modules/reminders.ts`. The events come from the `signup-events` server
function, so a moved or cancelled event is right.

## Ideas for next

- **Limits,** like 6 van seats or a sign-up deadline. These need new
  columns or a settings table, and a mentor's approval.
