---
name: find-grants
description: Search the web for grants, sponsorships and other funding Ctrl-Z could apply for, and end with a list to paste into the app's Grants page. Run by a mentor with /find-grants.
disable-model-invocation: true
---

# Find grants for Ctrl-Z

Search the web for funding the team could apply for now or in the next few
months, check each one on the funder's own page, and end with a list the
mentor pastes into the Grants page of the team app (`#/grants`). The page
skips ones it already has, so don't worry about repeats from earlier runs.

Only search and report. Never fill in an application, sign up for anything,
or contact a funder.

## Who we are

From the team website (source: the CtrlZ-FRC4096/website repo,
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

## Where to look

Search widely, then check each lead on the funder's own site:

1. *FIRST*'s own grants and funding pages, and *FIRST* in Illinois.
2. Companies with a history of funding FRC teams, and their foundations.
3. Local: community foundations in Champaign County and east-central
   Illinois, local and regional businesses, utilities, banks and credit
   unions, service clubs (Rotary, Lions, Kiwanis), and the University of
   Illinois and Parkland College.
4. Illinois state programs for youth STEM.
5. Employee giving: companies that match employees' donations or give for
   hours volunteered, which mentors' and parents' employers might offer.
6. Grants for youth STEM education or community programs in general, where
   our outreach makes us a fit.

## What to keep

Keep one only if all of these are true:

- A 501(c)(3) community youth robotics team in Champaign County, Illinois
  can apply. Leave out ones only for schools or districts, other states, or
  individual students.
- It's open now, opens in the next six months, or is rolling.
- You found it on the funder's own page, not only on a list of grants.
- It's worth the time: usually $500 or more, unless it's very easy.

Leave out, and mention at the end, anything that charges an application
fee or asks for bank or card details: these are usually scams.

## The list

Finish with a short summary for the mentor (how many you found, the best
two or three and why, anything you couldn't confirm), then the list in one
```json block, exactly in this shape:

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
