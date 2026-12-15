---
name: find-grants
description: Search the web for grants, sponsorships and other funding Ctrl-Z could apply for, and end with a list to paste into the app's Grants page. Run by a mentor with /find-grants.
disable-model-invocation: true
allowed-tools: WebSearch, WebFetch, Agent
---

# Find grants for Ctrl-Z

Search the web for funding the team could apply for now or in the next six
months, check each one on the funder's own page, and end with a list the
mentor pastes into the Grants page of the team app (`#/grants`).

This is one long, thorough run. Don't stop after a first pass or ask the
mentor whether to keep going: work through every search area below, then
report once at the end.

Only search and report. Never fill in an application, sign up for anything,
or contact a funder.

This is for **new leads only**: funders who don't already sponsor us.
Renewals with current sponsors are handled separately, so leave them out.

## Step 1: what to skip

Gather two lists before searching.

**Current sponsors.** They're on the team website, one file per sponsor in
the CtrlZ-FRC4096/website repo, in `src/content/sponsors/`. Each file's
`name:` line is a sponsor. If `gh` works, this lists them all:

```
gh api repos/CtrlZ-FRC4096/website/contents/src/content/sponsors --jq '.[].name' | while read f; do gh api "repos/CtrlZ-FRC4096/website/contents/src/content/sponsors/$f" --jq .content | base64 -d | grep '^name:'; done
```

Otherwise read the folder at
https://github.com/CtrlZ-FRC4096/website/tree/main/src/content/sponsors.
If you can't get the list, stop and tell the mentor, rather than guess.
Skip any funder on it, including a company's own foundation ("State Farm"
covers the State Farm Companies Foundation). Old website pages may name
past sponsors that aren't on the list any more: those are fine to include.

**What earlier runs already found.** Each mentor's computer keeps a record
at `~/.claude/find-grants/seen.md` (outside this repo, so it isn't shared
or published). Read it if it exists. Skip every funder in it, unless its
line says to check again after a date that has passed. If it doesn't
exist, this is the first run: you'll create it in Step 4.

## Who we are

From the team website (the CtrlZ-FRC4096/website repo,
`src/content/pages/sponsors.md` and `about.md`). If the mentor tells you
something newer, use that.

- Ctrl-Z, *FIRST* Robotics Competition (FRC) Team 4096, founded 2011.
- A **community team, not a school team**: about 45 students in grades
  8–12 from 10 schools in Champaign County, Illinois. Champaign County's
  only FRC team. Works out of CS+X, a maker space in downtown Champaign.
- Part of **Illini Robotics, a 501(c)(3) nonprofit**, which receives the
  money.
- Budget about **$60,000 a year**: robot parts and materials, the workshop,
  outreach events, and competition costs (registration and travel).
- Outreach: runs FTC (*FIRST* Tech Challenge) regional and state events,
  mentors *FIRST* LEGO League teams, teaches Scouts about STEM, and started
  two FTC teams. Ran a summer robotics camp for younger kids until 2024.
- 2023 *FIRST* world champions; 2026 Miami Valley Regional winners. 100% of
  graduates go to college, 95% into STEM majors.

## Step 2: search every area, in parallel

Start one helper agent (the Agent tool, general-purpose) for each area
below, all at once. Give each one: the "Who we are" facts, the rules in
"What to keep", both skip lists from Step 1, its area, and these
instructions: search widely with several different searches, open each
lead on the funder's own website, and return every lead it checked, kept
or not, with the facts for the list (below) and, for ones it didn't keep,
one line on why. It should only search and read, never apply or sign up.

1. **FIRST and robotics funders.** *FIRST*'s team grants page, *FIRST* in
   Illinois, NASA, and companies with *FIRST* grants. Most of these open
   between May and October, so note next year's window for ones that are
   closed now.
2. **National foundations and companies** that fund youth STEM education
   and accept applications (open or rolling), not only by invitation.
3. **Local: Champaign County and east-central Illinois.** Community
   foundations, businesses, banks, credit unions, utilities, health
   systems, the University of Illinois and Parkland College programs, and
   city and county programs. Include nearby cities: Bloomington-Normal,
   Decatur, Danville and Peoria.
4. **Service clubs and Illinois-wide funders.** Rotary, Kiwanis, Lions,
   Elks, Optimist, Exchange and similar clubs; Illinois state programs for
   youth STEM; Illinois-based foundations.
5. **Fundraising programs and employee giving.** Restaurant give-back
   nights, store programs (storefront tables, round-ups, rewards),
   giving days, employer matching and volunteer-hour grants, and the
   portals companies use to pay them (Benevity, YourCause, CyberGrants).

When they're done, combine the results and drop duplicates. If fewer than
10 leads were kept, start a second round of helpers with new angles: other
search words, neighboring counties, grant lists and news stories that name
funders (then check each funder on its own site), and funders of similar
teams. Stop when you have about 15 kept leads, or when a round finds
nothing new.

## What to keep

Keep one only if all of these are true:

- A 501(c)(3) community youth robotics team in Champaign County, Illinois
  can apply. Leave out ones only for schools or districts, other states, or
  individual students.
- It's open now, opens in the next six months, or is rolling.
- You found it on the funder's own page, not only on a list of grants.
- It's worth the time: usually $500 or more, unless it's very easy (a
  restaurant night or a short form counts).
- The funder isn't a current sponsor and isn't in the record of earlier
  runs.

Leave out, and mention at the end, anything that charges an application
fee or asks for bank or card details: these are usually scams.

## Step 3: report

Finish with a short summary for the mentor:

- how many you checked and kept, and the best three to five and why, with
  any deadline in the next two months first
- **leads that need a person:** funders that only give by invitation or
  through a club member, where someone on the team knowing someone there
  is the way in
- **next year:** good fits that are closed now, with when they reopen
- anything you couldn't confirm, and good leads you skipped because
  they're current sponsors

Then the list in one ```json block, exactly in this shape:

```json
[
  {
    "title": "Name of the grant or program",
    "funder": "Who gives the money",
    "amount": "As the funder says it, like \"Up to $5,000\", or \"\"",
    "deadline": "YYYY-MM-DD, or null if rolling or not posted",
    "link": "https:// address of the funder's own page about it",
    "notes": "Who can apply, what it pays for, how it fits us, and anything to check. Under 600 characters.",
    "checked_on": "Today's date, YYYY-MM-DD"
  }
]
```

Rules for the list:

- Only facts you read on the funder's page. If the amount or deadline isn't
  posted, use "" or null and say so in notes. Never guess a date.
- If last year's deadline is all that's posted, use null and write it in
  notes, like "Was Feb 15 in 2026; check for 2027."
- Keep titles and funders under 120 characters.
- Tell the mentor: "Copy the list (from [ to ]) into the Grants page, under
  Paste a list from Claude."

## Step 4: update the record

Add one line to `~/.claude/find-grants/seen.md` for every funder you
checked this run, kept or not (make the folder and file if they're
missing, with a `# Funders already checked by /find-grants` heading), so
the next run skips them:

```
- 2026-12-03 | Funder name | program | listed / not a fit / invitation only / closed until 2027-05 | one-line reason | check again after: YYYY-MM-DD or never
```

Set "check again after" to when it reopens for ones that are closed now,
about a year out for invitation-only ones, and "never" for ones that
can't fit (wrong place, schools only, and so on).
