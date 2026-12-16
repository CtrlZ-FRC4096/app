// Tests for the match form. The form's choices come from season.ts, so a
// new role there should show up on the form with no other change.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderToString } from 'react-dom/server'
import { setDemoRole } from '../../core/demo'
import { POSITIONS, eventStore, getRatings, picklistParts, picklistTable, ratingsStore, resetRatings, setWeight, weightsStore } from './data'
import EventPicker from './EventPicker'
import Picklist from './Picklist'
import ScoutingPage from './ScoutingPage'
import RankingsPage from './RankingsPage'
import { rankingsStore, refreshRankings } from './data'
import Schedule from './Schedule'
import SharedPicklist from './SharedPicklist'
import TeamPage, { TeamLink } from './TeamPage'
import { AUTO_MARKS, AUTO_SIDES, COUNTERS, DRIVETRAINS, EVENT_KEY, ROLES } from './season'
import FieldDrawing from './FieldDrawing'
import { AutoPathsPanel } from './TeamAutoPaths'
import { EMPTY_PATH, NEW_DRAFT, editPath, entryStore, fieldFlipStore, positionStore, saveEntry, setFieldFlipped, setPosition, type EntryFields, type PathEdit, type PathPoint } from './data'

// Strategy-only pages (#167): these tests look at them as a student leader,
// who always counts as strategy. Alex, the demo student, isn't on the
// example strategy team, so tests that set the student role see what
// someone off the team sees.
beforeEach(() => setDemoRole('leader'))
afterEach(() => setDemoRole('student'))

describe('the team page', () => {
  // Team 9991 is in the example entries (EXAMPLE_ENTRIES in data.ts), in matches 1, 5, 9, 14 and 18.
  it("shows a team's numbers, answers and notes", () => {
    const html = renderToString(<TeamPage team={9991} />)
    expect(html).toContain('Team 9991')
    for (const counter of COUNTERS) expect(html).toContain(counter.label)
    expect(html).toContain('Match 1: 12')
    expect(html).toContain('aria-label="Endgame: Level 2" aria-valuenow="40"')
    expect(html).toContain('Fast intake')
    // And its pit entry (EXAMPLE_PIT_ENTRIES).
    expect(html).toContain('aria-label="Drivetrain (pit): Swerve" aria-valuenow="100"')
    expect(html).toContain('Feed us fuel')
  })

  it('says when nothing is scouted for a team', () => {
    const html = renderToString(<TeamPage team={1234} />)
    expect(html).toContain('Nothing scouted for team 1234 yet.')
    expect(html).not.toContain('Numbers')
  })

  // #205: 9991's match 1 entry has an auto path; 9992's, and the later example matches, were saved before #205.
  it('shows the auto paths panel, with a chip for each match, only for a team with paths', () => {
    const html = renderToString(<TeamPage team={9991} />)
    expect(html).toContain('Auto paths')
    expect(html).toContain('aria-pressed="false">Q1</button>')
    expect(html).toContain('Hide marks')
    expect(renderToString(<TeamPage team={9992} />)).not.toContain('Auto paths')
    expect(renderToString(<AutoPathsPanel paths={[]} />)).toBe('')
    // All at once they're one colour (#279), without numbers; a picked one shows its lines in order, which the tap does.
    const autoPaths = html.slice(html.indexOf('<h2>Auto paths</h2>'))
    expect(autoPaths).toContain('stroke="var(--orange)"')
    expect(autoPaths).not.toContain('stroke="var(--blue)"')
  })

  it('charts a number over the matches once there are 2 or more (#282), marking trouble, with a table view', () => {
    // 9991's example matches: it browned out in Q14, scoring 1 + 6 points and no endgame.
    const html = renderToString(<TeamPage team={9991} />)
    expect(html).toContain('Over the matches')
    expect(html).toContain('aria-pressed="true">Points</button>')
    expect(html).toContain('aria-label="Q14: Points 7, browned out"')
    expect(html).toContain('Broke down, died or browned out')
    expect(html).toContain('Show as table')
    // A team with one match has no chart yet.
    try {
      const one: EntryFields = {
        match: 3, team: 9995, counts: { teleopFuel: 8 }, endgame: 'None', roles: [], role_notes: '', broke_down: false, broke_parts: [], broke_other: '', died: false,
        browned_out: false, stop: 'None', driver_skill: 3, auto_side: '', auto_notes: '', auto_path: { ...EMPTY_PATH, didnt_move: true }, ranking_points: [], notes: '',
      }
      expect(saveEntry(one).ok).toBe(true)
      expect(renderToString(<TeamPage team={9995} />)).toContain('Not enough matches to chart yet')
    } finally {
      entryStore.reset()
    }
  })

  it('charts every scouted team on the Stats page (#284), best first, each linking to its page, with a way to compare', async () => {
    const { default: EventChart } = await import('./EventChart')
    const html = renderToString(<EventChart />)
    expect(html).toContain('Every team, from our scouting')
    expect(html).toContain('href="#/scouting/team/9991"')
    expect(html).toContain('Pick teams to compare')
    expect(html.indexOf('Team 999')).toBeGreaterThan(-1)
  })

    it('compares 2 to 4 teams (#283): a chart with a key, averages with the best marked, and a way in from the team page and the list', async () => {
    const { default: CompareTeams } = await import('./CompareTeams')
    const html = renderToString(<CompareTeams teams="9991,9992" />)
    expect(html).toContain('Over their matches')
    expect(html).toContain('Their 4th match')
    expect(html).toContain('aria-label="Take 9992 off"')
    expect(html).toContain('Averages')
    expect(html).toContain(' best</span>')
    expect(renderToString(<CompareTeams teams="9991" />)).toContain('Add another team above to compare them.')
    expect(renderToString(<TeamPage team={9991} />)).toContain('href="#/scouting/compare/9991">Compare with other teams')
    expect(renderToString(<TeamPage team={null} />)).toContain('Pick teams to compare')
  })

  it('links to every scouted team', () => {
    expect(renderToString(<TeamPage team={null} />)).toContain('href="#/scouting/team/9992"')
  })
})

describe('the Match / Pit switch', () => {
  it('starts on the overview (#160), with both forms on the page but hidden, so going back to one keeps what was typed', () => {
    const html = renderToString(<ScoutingPage />)
    expect(html).toContain('aria-pressed="true">Overview</button>')
    expect(html).toContain('Scouting overview')
    expect(html).toMatch(/<div hidden="">.*Match form/)
    expect(html).toMatch(/<div hidden="">.*Pit form/)
  })

  it('has a card for every page, each linking to it, with the match form at #/scouting/match, and a link to the event on Nexus', () => {
    const html = renderToString(<ScoutingPage />)
    expect(html).toContain(`href="https://frc.nexus/en/event/${EVENT_KEY}"`)
    for (const path of ['match', 'pit', 'schedule', 'rankings', 'team', 'picklist', 'my-picklist', 'team-picklist', 'shared-picklist', 'simulate', 'stats']) {
      expect(html).toContain(`href="#/scouting/${path}"`)
    }
  })
})

describe('strategy-only pages (#167)', () => {
  afterEach(() => setDemoRole('student'))

  it('opens the match form at #/scouting for someone off the strategy team, with only the pages they can use', () => {
    // Alex, the demo student, isn't on the strategy team.
    setDemoRole('student')
    const html = renderToString(<ScoutingPage />)
    expect(html).toContain('aria-pressed="true">Match</button>')
    expect(html).not.toContain('Scouting overview')
    for (const hidden of ['Overview', 'Teams', 'Picklists', 'Simulator', 'Stats', 'Assign']) expect(html).not.toContain(`>${hidden}</button>`)
    // Their assigned matches (#285): Alex is on Red 3 in Q1 and Q2 (played), then Red 2 in Q3.
    expect(html).toContain('Your next match')
    expect(html).toContain('Q3 · Red 2')
    expect(html).toContain('Scout this match')
    for (const shown of ['Pit', 'Schedule', 'Rankings']) expect(html).toContain(`>${shown}</button>`)
  })

  it("has a Teams choice after Overview and Prescouting for the strategy team (#278), chosen on the team list and on a team's page", async () => {
    expect(renderToString(<ScoutingPage />)).toContain('aria-pressed="false">Prescouting</button><button type="button" aria-pressed="false">Teams</button>')
    for (const rest of [['team'], ['team', '9991']]) {
      vi.resetModules()
      vi.doMock('../../core/router', async (original) => ({ ...(await original<object>()), useRoute: () => ({ id: 'scouting', rest }) }))
      try {
        const { default: Page } = await import('./ScoutingPage')
        const demo = await import('../../core/demo')
        demo.setDemoRole('leader')
        expect(renderToString(<Page />)).toContain('aria-pressed="true">Teams</button>')
        demo.setDemoRole('student')
      } finally {
        vi.doUnmock('../../core/router')
        vi.resetModules()
      }
    }
  })

  it("shows team numbers as words, not links to team pages they can't open", () => {
    setDemoRole('student')
    expect(renderToString(<TeamLink team={9991} />)).toBe('Team <!-- -->9991')
    setDemoRole('leader')
    expect(renderToString(<TeamLink team={9991} />)).toContain('href="#/scouting/team/9991"')
  })
})

describe('the schedule', () => {
  it('is a third choice in the switch, and not on the page until chosen', () => {
    const html = renderToString(<ScoutingPage />)
    expect(html).toContain('aria-pressed="false">Schedule</button>')
    expect(html).not.toContain('Match schedule')
  })

  it('has a Just ours switch, and says it is getting the schedule before it has one', () => {
    const html = renderToString(<Schedule />)
    expect(html).toContain('Just ours (<!-- -->4096<!-- -->)')
    expect(html).toContain('Getting the schedule…')
  })
})

describe('the Prescouting tab (#184)', () => {
  it('comes after Overview in the switch, and is not on the page until chosen', () => {
    const html = renderToString(<ScoutingPage />)
    expect(html).toContain('aria-pressed="true">Overview</button><button type="button" aria-pressed="false">Prescouting</button>')
    expect(html).not.toContain('id="prescout-event"')
  })

  it('opens for any scout at #/scouting/prescouting, with its own event box instead of Change event', async () => {
    vi.resetModules()
    vi.doMock('../../core/router', async (original) => ({ ...(await original<object>()), useRoute: () => ({ id: 'scouting', rest: ['prescouting'] }) }))
    try {
      const { default: Page } = await import('./ScoutingPage')
      const demo = await import('../../core/demo')
      // Alex, the demo student, isn't on the strategy team.
      demo.setDemoRole('student')
      const html = renderToString(<Page />)
      expect(html).toContain('aria-pressed="true">Prescouting</button>')
      expect(html).toContain('id="prescout-event"')
      expect(html).not.toContain('Only the strategy team')
      demo.setDemoRole('leader')
      expect(renderToString(<Page />)).not.toContain('Change event')
      demo.setDemoRole('student')
    } finally {
      vi.doUnmock('../../core/router')
      vi.resetModules()
    }
  })

  it('passes the teams in a compare address on to Prescouting (#233)', async () => {
    vi.resetModules()
    vi.doMock('../../core/router', async (original) => ({ ...(await original<object>()), useRoute: () => ({ id: 'scouting', rest: ['prescouting', EVENT_KEY, 'compare', '9991,9993'] }) }))
    try {
      const { default: Page } = await import('./ScoutingPage')
      const html = renderToString(<Page />)
      expect(html).toContain('Compare teams')
      expect(html).toContain(`href="#/scouting/prescouting/${EVENT_KEY}/9993"`)
    } finally {
      vi.doUnmock('../../core/router')
      vi.resetModules()
    }
  })

  it("shows the quick answers in the team page's Prescouting panel, linking to the team in the tab", () => {
    // Team 9991's example prescouting (EXAMPLE_PRESCOUT in prescouting/data.ts) is rated 4, with swerve.
    const html = renderToString(<TeamPage team={9991} />)
    expect(html).toContain('4 of 5')
    expect(html).toContain('Swerve')
    expect(html).toContain(`href="#/scouting/prescouting/${EVENT_KEY}/9991"`)
  })
})

describe('the picklist', () => {
  // Save the example Match 13 ratings on this "phone", as useRatings() would.
  beforeEach(async () => {
    const ratings = await getRatings()
    if (!ratings.ok) throw new Error(ratings.error)
    ratingsStore.set({ event: EVENT_KEY, ratings: ratings.value, rankings: [], loadedAt: '2026-11-07T21:40:00Z', error: null })
    weightsStore.reset()
  })
  afterEach(() => {
    resetRatings()
    weightsStore.reset()
  })
  const first = (html: string) => html.match(/>1\. Team (\d+)</)?.[1]

  it('is a choice in the switch, and not on the page until chosen', () => {
    const html = renderToString(<ScoutingPage />)
    // #151: the four picklists are one Picklists choice in the switch.
    expect(html).toContain('aria-pressed="false">Picklists</button>')
    expect(html).not.toContain('Ranked teams')
  })

  it('re-ranks when the weights change', () => {
    // Every weight 1: 4096 has the best Match 13 numbers and isn't scouted, so it's first.
    expect(first(renderToString(<Picklist />))).toBe('4096')
    // Only auto fuel scored: 9991 scored 3 in the example entries, 9992 none.
    for (const part of picklistParts()) setWeight(part.key, part.key === 'autoFuel' ? 1 : 0)
    expect(first(renderToString(<Picklist />))).toBe('9991')
  })

  it('links each team to its team page, and says what we have no numbers for yet', () => {
    const html = renderToString(<Picklist />)
    expect(html).toContain('href="#/scouting/team/9993"')
    expect(html).toContain('No scouting yet')
    expect(html).toContain('saved on this phone')
    expect(html).toContain('Copy as CSV')
  })

  it('asks for a weight above 0 when every weight is 0', () => {
    for (const part of picklistParts()) setWeight(part.key, 0)
    const html = renderToString(<Picklist />)
    expect(html).toContain('Set at least one weight above 0 to rank teams.')
    expect(first(html)).toBeUndefined()
  })

  it("says when Match 13 couldn't be reached, and leaves out its numbers if none are saved", () => {
    resetRatings()
    ratingsStore.set({ event: EVENT_KEY, ratings: [], rankings: [], loadedAt: null, error: 'Match 13 is down.' })
    const html = renderToString(<Picklist />)
    expect(html).toContain("Couldn&#x27;t reach Match 13: Match 13 is down.")
    expect(html).toContain('No Match 13 rating yet')
  })
})

describe('the final picklist', () => {
  // The example list (EXAMPLE_PICKLIST in data.ts), top first: 9991, 9993
  // (Picked), 9992, 9995 (Do not pick), 9994.
  beforeEach(() => picklistTable.reset())
  afterEach(() => {
    setDemoRole('student')
    picklistTable.reset()
  })
  async function emptyList() {
    for (const row of picklistTable.rows()) await picklistTable.remove(row.id)
  }

  it('is a choice in the switch, and not on the page until chosen', () => {
    const html = renderToString(<ScoutingPage />)
    expect(html).toContain('aria-pressed="false">Picklists</button>')
    expect(html).not.toContain('The order the strategy team wants')
  })

  it('shows a student the list with no buttons to change it', () => {
    setDemoRole('student')
    const html = renderToString(<SharedPicklist />)
    // Off the strategy team, team numbers aren't links (#167).
    expect(html).toContain('Team <!-- -->9991')
    expect(html).not.toContain('Move team')
    expect(html).not.toContain('More options')
    expect(html).not.toContain('Start from the ranked list')
    expect(html).toContain('Only student leaders, mentors and admins can change it.')
  })

  it('gives student leaders, mentors and admins a drag handle, a ⋯ menu and a status for each team', () => {
    for (const role of ['leader', 'mentor', 'admin'] as const) {
      setDemoRole(role)
      const html = renderToString(<SharedPicklist />)
      expect(html, role).toContain('aria-label="Move team 9992. Drag, or use the arrow keys."')
      expect(html, role).toContain('aria-label="More options for team 9992"')
      expect(html, role).toContain('aria-label="Team 9992&#x27;s status"')
    }
  })

  it('keeps Picked and Do not pick teams in their place, with their status', () => {
    const html = renderToString(<SharedPicklist />)
    const places = [...html.matchAll(/team\/(\d+)"/g)].map((m) => m[1])
    expect(places).toEqual(['9991', '9993', '9992', '9995', '9994'])
    expect(html).toContain('>Picked</span>')
    expect(html).toContain('>Do not pick</span>')
  })

  it('tells a student the picklist is not made yet, and offers a mentor to start it', async () => {
    await emptyList()
    setDemoRole('student')
    expect(renderToString(<SharedPicklist />)).toContain('The strategy team hasn&#x27;t made the picklist yet.')
    setDemoRole('mentor')
    expect(renderToString(<SharedPicklist />)).toContain('Start from the ranked list')
  })
})

describe('the pit form', () => {
  it('has a button for every drivetrain and auto side in season.ts, none chosen', () => {
    const html = renderToString(<ScoutingPage />)
    for (const choice of [...DRIVETRAINS, ...AUTO_SIDES]) expect(html).toContain(`aria-pressed="false">${choice}</button>`)
  })

  it('has the number boxes and text boxes', () => {
    const html = renderToString(<ScoutingPage />)
    for (const id of ['pit-team', 'pit-weight', 'pit-length', 'pit-width', 'pit-height', 'pit-motors', 'pit-auto-path', 'pit-partners', 'pit-they-do']) {
      expect(html).toContain(`id="${id}"`)
    }
    expect(html).not.toContain('id="pit-match"')
  })
})

describe('the match form', () => {
  it('has a button for every role in season.ts, none chosen at the start', () => {
    const html = renderToString(<ScoutingPage />)
    for (const role of ROLES) expect(html).toContain(`aria-pressed="false">${role}</button>`)
  })

  it('shows a role added to season.ts', () => {
    ROLES.push('Example role')
    try {
      expect(renderToString(<ScoutingPage />)).toContain('>Example role</button>')
    } finally {
      ROLES.pop()
    }
  })

  it('has a button for each position, none chosen until the scout picks one', () => {
    const html = renderToString(<ScoutingPage />)
    for (const position of POSITIONS) expect(html).toContain(`aria-pressed="false">${position}</button>`)
    expect(html).toContain('Pick your position, and the team fills in from the match number.')
  })

  it('has separate Died and Browned out ticks, neither ticked (#185)', () => {
    const html = renderToString(<ScoutingPage />)
    for (const label of ['Died (battery ran out', 'Browned out (stuttered']) {
      expect(html).toContain(label)
      const tick = html.slice(0, html.indexOf(label))
      expect(tick.slice(tick.lastIndexOf('<input'))).not.toContain('checked')
    }
  })

  it('starts with no driver skill chosen', () => {
    const html = renderToString(<ScoutingPage />)
    const driverSkill = html.slice(html.indexOf('aria-label="Driver skill"'))
    expect(driverSkill.slice(0, driverSkill.indexOf('</div>'))).not.toContain('aria-pressed="true"')
  })
  // #205. Tests run without a browser, so they can't press a finger on the
  // drawing: the drawing's steps (where a finger is, given the drawing's
  // getBoundingClientRect(), and what each press, move and lift does) are
  // tested in data.test.ts ("auto paths"), and saving a path in saveEntry's tests.
  describe('auto path (#205)', () => {
    afterEach(() => {
      positionStore.reset()
      fieldFlipStore.reset()
    })

    it("has the field to draw on, with Undo and Clear (nothing to undo yet), Didn't move, Flip field and Hide marks", () => {
      setPosition('Blue 2')
      const html = renderToString(<FieldDrawing draft={NEW_DRAFT} onEdit={() => {}} />)
      expect(html).toContain('aria-label="The field, to draw the robot&#x27;s auto path on"')
      expect(html).toContain('touch-action:none')
      expect(html).toMatch(/disabled="">Undo<\/button>/)
      expect(html).toMatch(/disabled="">Clear<\/button>/)
      expect(html).toContain('aria-pressed="false">Didn&#x27;t move</button>')
      expect(html).toContain('aria-pressed="false">Flip field</button>')
      expect(html).toContain('aria-pressed="true">Hide marks</button>')
      expect(html).toContain('Nothing drawn yet.')
      for (const mark of AUTO_MARKS) expect(html).toContain(`>${mark.label}</button>`)
      // Blue's own wall is on the left to start with, and Flip field turns it.
      expect(html).toContain('(blue) is on the left')
      setFieldFlipped(true)
      expect(renderToString(<FieldDrawing draft={NEW_DRAFT} onEdit={() => {}} />)).toContain('(blue) is on the right')
    })

    it("starts with a red robot's own wall on the left too", () => {
      setPosition('Red 1')
      expect(renderToString(<FieldDrawing draft={NEW_DRAFT} onEdit={() => {}} />)).toContain('(red) is on the left')
    })

    it('asks for the position before drawing, and lets the page scroll over the field until then', () => {
      const html = renderToString(<FieldDrawing draft={NEW_DRAFT} onEdit={() => {}} />)
      expect(html).toContain('Pick your position above')
      expect(html).not.toContain('touch-action:none')
    })

    it("shows what's drawn, with Undo and Clear ready and Didn't move pressed", () => {
      setPosition('Blue 1')
      const drawn = editPath(editPath(NEW_DRAFT, { kind: 'didntMove' }), { kind: 'mark', type: 'shot', at: [0.2, 0.5] })
      const html = renderToString(<FieldDrawing draft={drawn} onEdit={() => {}} />)
      expect(html).toContain('Didn&#x27;t move, 1 mark.')
      expect(html).toContain('aria-pressed="true">Didn&#x27;t move</button>')
      expect(html).not.toMatch(/disabled="">(Undo|Clear)<\/button>/)
      expect(html).toContain('>S</text>')
    })

    it('colours each line by the order it was drawn and numbers it, with a key once there are two (#279)', () => {
      setPosition('Blue 1')
      const line = (from: PathPoint, to: PathPoint): PathEdit[] => [{ kind: 'start', at: from }, { kind: 'move', at: to }, { kind: 'end', at: to }]
      const one = line([0.1, 0.5], [0.3, 0.4]).reduce(editPath, NEW_DRAFT)
      const oneHtml = renderToString(<FieldDrawing draft={one} onEdit={() => {}} />)
      expect(oneHtml).toContain('stroke="var(--blue)"')
      expect(oneHtml).toContain('>1</text>')
      expect(oneHtml).not.toContain('1st line')
      const two = line([0.3, 0.4], [0.5, 0.6]).reduce(editPath, one)
      const html = renderToString(<FieldDrawing draft={two} onEdit={() => {}} />)
      expect(html).toContain('stroke="var(--crit)"')
      expect(html).toContain('>2</text>')
      expect(html).toMatch(/1st line.*2nd line/)
    })

    it("is on the match form, and Save asks for it, until it's drawn or Didn't move is pressed", () => {
      expect(renderToString(<ScoutingPage />)).toContain('Trace where it drove with your finger (required)')
      const form: EntryFields = {
        match: 4, team: 9991, counts: {}, endgame: 'None', roles: [], role_notes: '', broke_down: false, broke_parts: [], broke_other: '', died: false,
        browned_out: false, stop: 'None', driver_skill: 3, auto_side: '', auto_notes: '', auto_path: EMPTY_PATH, ranking_points: [], notes: '',
      }
      expect(saveEntry(form)).toEqual({ ok: false, error: expect.stringMatching(/auto path.*Didn't move/) })
      const drawLine: PathEdit[] = [{ kind: 'start', at: [0.1, 0.5] }, { kind: 'move', at: [0.3, 0.4] }, { kind: 'end', at: [0.3, 0.4] }]
      for (const draft of [editPath(NEW_DRAFT, { kind: 'didntMove' }), drawLine.reduce(editPath, NEW_DRAFT)]) {
        const saved = saveEntry({ ...form, auto_path: draft.path })
        expect(saved.ok && saved.value.auto_path).toEqual(draft.path)
      }
      entryStore.reset()
    })
  })
})

describe('the rankings page', () => {
  const ranking = { rank: 1, team_key: 'frc9991', record: { wins: 5, losses: 1, ties: 0 }, matches_played: 6, extra_stats: [17] }

  it('shows the rankings kept on this device, with when they are from', () => {
    rankingsStore.set({ event: EVENT_KEY, rankings: [ranking], checked_at: new Date().toISOString() })
    // React puts <!-- --> between text and numbers: take them out to read it.
    const html = renderToString(<RankingsPage />).replaceAll('<!-- -->', '')
    expect(html).toContain('Updated just now')
    expect(html).toContain('Team 9991')
    expect(html).toContain('5-1-0')
    expect(html).toContain('17 RP')
  })

  it("doesn't show rankings kept from another event", () => {
    rankingsStore.set({ event: '2025oldevent', rankings: [ranking], checked_at: new Date().toISOString() })
    const html = renderToString(<RankingsPage />)
    expect(html).not.toContain('Team 9991')
    expect(html).toContain('No rankings on this phone yet')
    rankingsStore.reset()
  })

  it("opens a team's page when its row is tapped", () => {
    rankingsStore.set({ event: EVENT_KEY, rankings: [ranking], checked_at: new Date().toISOString() })
    expect(renderToString(<RankingsPage />)).toContain('href="#/scouting/team/9991"')
    rankingsStore.reset()
  })
})

describe("the team's event rank", () => {
  it('shows at the top of the team page, with the record', async () => {
    // The example rankings (demo mode), as the Rankings page saves them.
    const result = await refreshRankings()
    if (!result.ok) throw new Error(result.error)
    // In the example rankings 4096 is third, having won one and lost one.
    const html = renderToString(<TeamPage team={4096} />)
    expect(html).toContain('Rank 3 of 6 · 1-1-0')
    expect(html).toContain('Rankings updated just now')
    // Just under the team's name, above everything else.
    expect(html.indexOf('Rank 3 of 6')).toBeLessThan(html.indexOf('Find a team'))
    rankingsStore.reset()
  })

  it('says when a team is not ranked, and shows nothing when no rankings are saved', () => {
    const ranking = { rank: 1, team_key: 'frc9991', record: { wins: 5, losses: 1, ties: 0 }, matches_played: 6, extra_stats: [17] }
    rankingsStore.set({ event: EVENT_KEY, rankings: [ranking], checked_at: new Date().toISOString() })
    expect(renderToString(<TeamPage team={1234} />)).toContain('Not in the event rankings yet')
    rankingsStore.reset()
    const html = renderToString(<TeamPage team={1234} />)
    expect(html).not.toContain('Rank ')
    expect(html).not.toContain('Not in the event rankings yet')
  })
})

describe('the event picker', () => {
  beforeEach(() => eventStore.reset())
  afterEach(() => setDemoRole('student'))

  it("shows a student which event it is, and who can pick it, with no way to change it", () => {
    setDemoRole('student')
    const html = renderToString(<EventPicker />)
    expect(html).toContain(EVENT_KEY)
    expect(html).toContain('A student leader, mentor or admin picks the event for the whole team.')
    expect(html).not.toContain('Change event')
  })

  it('lets a student leader change it', () => {
    setDemoRole('leader')
    expect(renderToString(<EventPicker />)).toContain('Change event')
  })

  it('lets a mentor change it, and says when nobody has picked one yet', () => {
    setDemoRole('mentor')
    const html = renderToString(<EventPicker />)
    expect(html).toContain('Change event')
    expect(html).toContain('Nobody has picked the event yet')
  })

  it("shows the picked event's name and key", () => {
    eventStore.set({ key: '2027ilpe', name: 'Example Peoria Regional' })
    const html = renderToString(<EventPicker />)
    expect(html).toContain('Example Peoria Regional')
    expect(html).toContain('2027ilpe')
    expect(html).not.toContain('Nobody has picked')
  })

  it('is at the top of every Scouting page', () => {
    expect(renderToString(<ScoutingPage />)).toContain('Event: <strong>')
  })
})
