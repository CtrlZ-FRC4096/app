# Fundraising

Shown in the app as **Fundraising** (it used to be called Grants). The
folder, the page's address (`#/grants`) and the `grants` table keep the old
name, so links and saved data keep working.

A list of grants, sponsorships and other funding the team could apply for,
and where each one stands. **Student leaders, mentors and admins**:
students can't open it, and the database doesn't give them the rows.

## How it's used

1. A mentor opens Claude Code in this repo's folder and types
   `/find-grants` (`.claude/skills/find-grants/SKILL.md`). Claude searches
   the web with the mentor's own Claude account, checks each grant on the
   funder's page, and ends with a JSON list.
2. The mentor pastes the list into **Paste a list from Claude**. Ones
   already on the page (same link, or same funder and name) are skipped;
   the rest are added as **New**, followed up by that mentor.
   A list made some other way, like one copied from a tracker, can give
   each grant a `"status"`: a status's name as the page shows it
   ("Applied", "Not chosen") or as it's stored ("rejected"), in any case.
   One the app doesn't know isn't added, and the page says which.
3. Student leaders and mentors can also add, edit and delete grants by hand, change a grant's
   status, and change who follows it up.
4. Every Monday afternoon, each person who follows up a grant gets a Slack
   message listing theirs that are due in the next 30 days or still New
   (`reminders.ts`, switched on in `src/modules/reminders.ts`).
5. The home page shows your grants due in the next two weeks.

Nothing here calls Claude or any other paid service: the search is done by
a person in Claude Code, and the Slack message uses the team's existing bot.

## Sponsors

The **Sponsors** list, under Active, is the companies and people who
support the team: what they give, their website, and notes like "logo on
the robot". When one stops, **Mark as past** keeps them on the list (shown
with "All, including past") instead of deleting them. Same people as
grants: student leaders, mentors and admins. Code: the Sponsors part of
`data.ts`, and `SponsorsPanel.tsx`.

A grant set to **Won** has an **Add as sponsor** button. It adds the
funder to Sponsors with the grant's amount and link, and a note naming the
grant; edit it there afterwards. If a sponsor with the same name is already
listed (past ones too), the grant says "Already a sponsor" instead
(`addSponsorFromGrant()` in `data.ts`).

## Application docs

Each grant can link to **our own application**: the doc with what we
wrote, usually a Google Doc in the team's Fundraising > Essays folder. Add
it with **Edit** ("Link to our application doc"); the grant then shows
**Our application doc** next to its deadline. It's the `doc_link` column,
added by `..._grants_doc_link.sql`, with the same permission rules as the
rest of the grant.

## Active and Ideas

The page has two lists. **Active** is grants someone is working on or
waiting to hear back about: Looking into it or Applied. **Ideas** is the
rest: only New ones at first, or everything else, won and skipped included
(`splitGrants()` in `data.ts`). Changing a grant's status moves it between
them. Paste a list from Claude is at the bottom.

## Statuses

New → Looking into it → Applied → Won or Not chosen. **Skipped** keeps a
record that we looked at it and decided not to apply. "Open" means New or
Looking into it: only those count for deadlines.

## Files

| File | Job |
|:--|:--|
| `data.ts` | The `grants` and `sponsors` tables, their rules, and reading Claude's list. |
| `GrantsPage.tsx` | The page. |
| `SponsorsPanel.tsx` | The Sponsors list and its form. |
| `reminders.ts` | The Monday Slack message. |
| `supabase/migrations/..._grants.sql` | The table. |
| `supabase/migrations/..._grants_student_leaders.sql` | Its permission rules. |
| `supabase/migrations/..._grants_doc_link.sql` | The link to our application doc. |
| `supabase/tests/grants.test.ts` | Tests for who can do what. |
| `supabase/migrations/..._sponsors.sql` | The sponsors table and its permission rules. |
| `supabase/tests/sponsors.test.ts` | Tests for who can do what with sponsors. |
