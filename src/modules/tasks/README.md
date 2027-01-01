# Tasks

One place to give students general jobs that aren't on the BOM or the pit
checklist, like "Sort the hardware bins", "Update the drive code README" or
"Re-crimp the PDH connectors", grouped by subteam (#157). It's in the Team
menu.

## What it does

The links under the title (and under Tasks in the Team menu) split it
into three pages, so a project is never buried under everything else:

| Page | Address | What's on it |
|:--|:--|:--|
| Projects | `#/tasks` | Every project at a glance: totals, a small card each, the timeline |
| One project | `#/tasks/project/<id>` | That project and all its tasks |
| My tasks | `#/tasks/mine` | Your own unfinished tasks |
| Other tasks | `#/tasks/other` | Tasks in no project, by subteam |

- **My tasks**: your own unfinished tasks, soonest due first
  (late ones come first), each with a link to its project and a big button
  to move it along: **Start**, then **Mark done**. With none, it says
  "Nothing assigned to you". The link to it says how many you have.
- **Undo** is on the message that pops up when you mark a task done, here or
  on the board. It stays up for 8 seconds, and puts the task back to In
  progress. After that, use Show done and **Not done yet** (below).
- **Projects**: bigger jobs, like "Intake v2". Across the top are the totals
  for every project still going: how many, how many are late, and how many of
  their tasks are late or for nobody yet (`projectTotals()`). Then a small
  card each: a bar with how many of its tasks are done, its due date, what's
  late or for nobody, and the open task due soonest (`projectGlance()`).
  Filters never change a card's numbers. Projects still going come first,
  soonest due first. Tap a card to open that project.
- **One project** has its details, dates, bar and BOM link, then all its tasks
  in three columns: To do, In progress and Done (`projectColumns()`), stacked
  on a phone. **Go to another project** jumps straight to any other one. A
  project has a name, details, and an optional start and due date ("Late"
  once the due date has passed). It can point at a BOM system: its page then
  links straight to that system's parts (`#/bom/system/<id>`). Student
  leaders and mentors add its tasks, edit it, and mark it done when it's
  finished, which tucks it away under **Show done**. Deleting a project keeps
  its tasks: they move to Other tasks.
- **Build stages**: only for a project marked **This is a robot subsystem**
  on its form, since most projects aren't one. Its page shows five stages:
  Design, Built, Wired, Programmed and Tested, each Not started, In progress
  or Done. Student leaders and mentors tap one to move it along
  (`changeStage()`); everyone sees them. The timeline shows them too, under
  the subsystem's bar. Switching a project's box off hides its stages but
  keeps them. This took the place of the Build progress page. The stages
  don't change by themselves when tasks are done.
- **Timeline**, under the project cards: a bar for each project from its
  start date (or the day it was added) to its due date, filled in as far as
  its tasks are done, with a line for today and the months along the top.
  Late projects are in the warning colour with "Late", and done ones grey
  with "Done". With no due date, the bar runs to today and fades out.
  A robot subsystem has its build stages in a strip under its bar
  (`StageStrip` in `Stages.tsx`), even with no dates. The strip is in stage
  order, not by date: stages have no dates of their own.
  Other projects with no dates are listed underneath. Tap a name to open its
  page. It uses the same filters as the cards, and it's drawn with
  percentages, so it never scrolls sideways; on a phone each name sits
  above its bar (`projectTimeline()` in `data.ts`, drawn by `Timeline.tsx`).
- **Other tasks**: the tasks in no project, in a column for each subteam
  (General, Mechanical, Electrical, Software, Drive team), side by side
  on a wide screen and stacked on a phone. Each task shows its status, who it's for ("Nobody yet" if nobody),
  its due date, and who added it. A task in a project shows its subteam too,
  as a coloured tag next to its status.
- **Whole subteam**: a task can be given to a whole subteam from the
  Roster, like Software, as well as (or instead of) to people. Everyone on
  that subteam, including people who join it later, sees it in **My tasks**
  and on the home page, and can move it along. It has one status for all of
  them, so whoever marks it done marks it done for everyone. The card says
  "Whole Software subteam". The Roster's subteams (set by mentors) aren't
  the board's columns: a task's column is still its own subteam.
- **Late** shows on any task that isn't done and is past its due date. Due
  today isn't late yet.
- **Show done** shows finished projects, or on Other tasks the finished
  tasks, the most recently done first. They're tucked away to start with. **Not done yet** moves a done task back
  to In progress, to undo a mis-tap.
- **Subteam** and the search box are on Projects and Other tasks. They search
  titles, details and people's names. On Projects, a project shows if its own
  name or details match, or one of its tasks does, and its card names the
  tasks that match. If tasks in no project match too, a link says how many.
- Student leaders, mentors and admins get **Add a task**, and **Edit** and
  **Delete** on every task. Delete takes two presses.
- **The home page tile** says "3 tasks for you · 1 due today", in the
  warning colour if any are late. A student leader, mentor or admin with no
  tasks of their own sees how many are open on the board. **Needs
  attention** lists your own late tasks.
- **Assigned to you**, on the home page, lists your unfinished tasks,
  soonest due first, like "Sweep the shop · Late · Due Nov 15". It shows the
  first five (`HOME_TASKS`), then "2 more in Tasks". Each opens
  that task, and the last line opens My tasks (`assignedTasks()` in
  `data.ts`, set as `useAssigned`).
- **A link to one task**, `#/tasks/task/<id>`, opens that task in its own panel
  above My tasks, whoever it's for and even if it's done, with a link to its
  project. **Close** leaves just My tasks.

## Who can do what

| | Students | Student leaders, mentors, admins |
|:--|:--|:--|
| See tasks | Yes, all of them | Yes |
| Change the status of a task **assigned to them**, or to a whole subteam they're on | Yes | Yes, any task |
| Add, edit, assign, delete tasks | No | Yes |
| Add, edit, finish, delete projects, and put tasks in them | No | Yes |
| Change a subsystem's build stages | No | Yes |

Students can't take a task nobody has yet: a student leader or mentor gives
it to them. A student who tries something else is told who to ask, like
"Ask a student leader or mentor to add tasks." The page decides who sees
what with `canManageTasks()` (which is `isLeader()`) and `canMoveAlong()` in
`data.ts`. Hiding the buttons is only tidiness: the database's rules below
are what stop anyone else.

## Where it's saved

The `tasks` table, made by `supabase/migrations/20261121100000_tasks.sql`:

- Everyone on the team can see every task.
- Only student leaders, mentors and admins (`private.is_leader()`) can add
  and delete tasks.
- The update rule lets leaders change any task, and students only tasks
  they're on, by name or through a whole subteam they're on in the Roster
  (`private.on_roster_subteam()`). A trigger keeps students to the status: changing a task's
  title, details, subteam, people or due date gives "Only student leaders,
  mentors and admins can change…".
- The same trigger sets `done_at` to the database's own time when a task is
  marked done, and clears it when it's moved back. Show done uses it for
  "most recently done first".
- A title is at most 120 characters and details at most 1000, in the
  database and in the form (`TITLE_LIMIT` and `DETAILS_LIMIT`).

Projects are in the `task_projects` table, made by
`supabase/migrations/20261221120000_task_projects.sql`, which also adds
`project_id` to tasks:

- Everyone on the team sees every project. Only student leaders, mentors
  and admins add, change and delete them.
- `done_at` uses the database's own time when a project is marked done.
- A start date after the due date is refused.
- Deleting a project sets its tasks' `project_id` to empty, and deleting a
  BOM system empties `bom_system_id`, so nothing else is lost.
- Students still only change their tasks' status, so they can't move a
  task to another project.
- `is_subsystem` and `stages` were added by
  `supabase/migrations/20270101060000_project_build_stages.sql`. `stages` is
  each stage's state by name, like `{"Design": "Done"}`. The stages are
  `STAGES` in `data.ts`, so adding one needs no migration. (Renaming one
  there would start it again from Not started.) The old page's
  `build_subsystems` table is still in the database, unused.

A task's whole subteam is `whole_subteam_id`, added by
`supabase/migrations/20261230130000_tasks_whole_subteam.sql`. It points at
the Roster's `roster_subteams`, and removing that subteam empties it (the
task keeps its people). The same migration lets everyone on the team see
the Roster subteams' names (who's on each is still only for mentors and
admins, and each person's own). Tested in
`supabase/tests/tasks-whole-subteam.test.ts`.

The tests in `supabase/tests/tasks.test.ts` and
`supabase/tests/task-projects.test.ts` show who can and can't do each
thing.

**Needs a mentor's approval:** the migration and its tests, and registering
the module in `src/modules/index.ts`.

## Subteams

`SUBTEAMS` in `data.ts` uses the same names as the pit checklist, so the
team names them the same everywhere (a test checks they match). The
database doesn't fix the list, so adding one needs no migration. Renaming
one does, to move the saved tasks and checklist items: Programming became
Software in `..._programming_to_software.sql`. A task
whose subteam is taken off the list still shows, in its own column at the
end of the board; editing it makes a leader pick a listed subteam.

## Choosing people

The form uses `PeoplePicker` from `src/core/ui.tsx`. Anyone whose access is
on can be given a task. Nobody is listed until you type a name in **Find
someone**, so the list isn't the whole team. Someone already on a task stays
on it if their access is switched off later, until a leader takes them off.
A removed member shows as "A former member".

## Notifications

When a student leader or mentor gives you a task, you get a notification in
the app and on your phone: "New task: Cut the side plates", with "Intake v2
· Mechanical · Due Jan 5" under it. Tapping it opens Tasks, on Projects. You can
switch it off under **Tasks → Tasks given to me** on the Notifications
page (`notifications` in `index.ts`; it's on unless you do).

Only people newly added to a task get one, so editing a task never sends a
second. Giving a task to a whole subteam tells everyone on it who has an
app account, except people who were already on the task. Someone who joins
the subteam later sees the task but isn't sent a notification. Nobody gets one for adding themselves, for a task that's already
done, or if their access is off. The database sends them:
`private.notify_task_assignees()` in
`supabase/migrations/20261222120000_task_assigned_notifications.sql`,
tested in `supabase/tests/task-notifications.test.ts`. Phones get them
through the same push function as purchase updates (`tasks.assigned` in
`PUSH_TOPICS`, `supabase/functions/push/push.ts`), for up to three days.

## Slack reminder

Every afternoon, about 3 PM, the team's Slack bot messages each person whose
tasks are due tomorrow, by name or through their whole subteam: one message
listing them all. Done tasks are left out, and late ones aren't repeated
every day. People can switch it off under **Tasks → Tasks due
tomorrow** on the Notifications page. It's `taskDueReminder` in
`reminders.ts`, tested in `reminders.test.ts`, and switched on in
`src/modules/reminders.ts`.

## Demo mode

Made-up tasks for the made-up people in `DEMO_PEOPLE`, with due dates
counted from the day you first open it ("Reset example data" refreshes
them). Viewing as Student (Alex) shows a late task and one due today; view
as Student leader to add, edit and delete.

## Later, not built yet

- Opening the task itself from its notification. The database writes that
  link, so it needs a migration.
- A reminder the day before a project is due (tasks have one).
- More subteams (Business, Outreach, CAD, …): decide with a mentor.
- Letting students take a task nobody has yet.
