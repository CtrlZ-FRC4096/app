// Tests for scouting assignments (#285). Who may change them is the
// database's job: supabase/tests/scouting-assignments.test.ts.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DEMO_PEOPLE, setDemoRole } from '../../../core/demo'
import { EVENT_KEY } from '../season'
import type { Entry, SavedSchedule, TbaMatch } from '../data'
import { assignmentsTable, checkRotation, makeRotation, myMatches, saveRotation, setAssignment, type Assignment } from './data'

beforeEach(() => assignmentsTable.reset())
afterEach(() => setDemoRole('student'))

const scouts = (n: number) => Array.from({ length: n }, (_, i) => `scout-${i + 1}`)

describe('makeRotation', () => {
  it('fills every position in every match with different scouts, evenly, each keeping one position for a whole shift', () => {
    const spots = makeRotation(scouts(8), 1, 20, 5)
    expect(spots).toHaveLength(20 * 6)
    for (let match = 1; match <= 20; match++) {
      const inMatch = spots.filter((s) => s.match_number === match)
      expect(new Set(inMatch.map((s) => s.position)).size).toBe(6)
      expect(new Set(inMatch.map((s) => s.member_id)).size).toBe(6)
    }
    // 120 spots for 8 scouts: 15 each.
    for (const scout of scouts(8)) expect(spots.filter((s) => s.member_id === scout)).toHaveLength(15)
    // Within a shift (Q1 to Q5), a scout stays in one position.
    const firstShift = spots.filter((s) => s.match_number <= 5 && s.member_id === 'scout-1')
    expect(new Set(firstShift.map((s) => s.position))).toEqual(new Set(['Red 1']))
  })

  it("with fewer than 6 scouts, scouts the robots it can and changes which aren't scouted each shift", () => {
    const spots = makeRotation(scouts(4), 1, 4, 2)
    expect(spots.filter((s) => s.match_number === 1).map((s) => s.position)).toEqual(['Red 1', 'Red 2', 'Red 3', 'Blue 1'])
    expect(spots.filter((s) => s.match_number === 3).map((s) => s.position)).toEqual(['Blue 2', 'Blue 3', 'Red 1', 'Red 2'])
    for (let match = 1; match <= 4; match++) expect(new Set(spots.filter((s) => s.match_number === match).map((s) => s.member_id)).size).toBe(4)
    expect(makeRotation([], 1, 4, 2)).toEqual([])
  })
})

describe('checkRotation', () => {
  it('needs scouts, each once, matches 1 to 300 in order, and a shift of 1 to 20', () => {
    const cases: [string[], number, number, number, RegExp | null][] = [
      [scouts(6), 1, 60, 5, null],
      [[], 1, 60, 5, /who is scouting/],
      [['a', 'a'], 1, 60, 5, /only be picked once/],
      [scouts(6), 0, 60, 5, /1 to 300/],
      [scouts(6), 1, 301, 5, /1 to 300/],
      [scouts(6), 10, 5, 5, /after the first/],
      [scouts(6), 1, 60, 0, /1 to 20 matches/],
      [scouts(6), 1, 60, 2.5, /1 to 20 matches/],
    ]
    for (const [who, first, last, shift, problem] of cases) {
      const result = checkRotation(who, first, last, shift)
      if (problem) expect(result).toMatch(problem)
      else expect(result).toBeNull()
    }
  })
})

describe('saving assignments', () => {
  const at = (match: number) => assignmentsTable.rows().filter((a) => a.event_key === EVENT_KEY && a.match_number === match)

  it('replaces the matches a rotation covers and keeps the rest, for the strategy team only', async () => {
    expect(await saveRotation(scouts(6), 1, 2, 5)).toEqual({ ok: false, error: expect.stringMatching(/strategy team/) })
    setDemoRole('leader')
    const before = at(5)
    expect(await saveRotation(scouts(6), 1, 2, 5)).toEqual({ ok: true, value: 12 })
    expect(at(1).map((a) => a.member_id).sort()).toEqual(scouts(6))
    expect(at(5)).toEqual(before)
  })

  it('changes one position to another scout, refuses a scout already in that match, and takes someone off', async () => {
    setDemoRole('leader')
    await saveRotation(scouts(6), 1, 1, 5)
    expect((await setAssignment(1, 'Red 1', 'new-scout')).ok).toBe(true)
    expect(at(1).find((a) => a.position === 'Red 1')?.member_id).toBe('new-scout')
    expect(await setAssignment(1, 'Red 2', 'new-scout')).toEqual({ ok: false, error: expect.stringMatching(/already scouting Red 1 in Q1/) })
    expect((await setAssignment(1, 'Red 1', null)).ok).toBe(true)
    expect(at(1).map((a) => a.position)).not.toContain('Red 1')
    expect((await setAssignment(1, 'Red 1', 'new-scout')).ok).toBe(true)
  })
})

describe('myMatches', () => {
  const assignment = (match: number, position: Assignment['position'], member_id: string, event_key = EVENT_KEY): Assignment =>
    ({ id: `${event_key}-${match}-${position}`, event_key, match_number: match, position, member_id, created_at: '', created_by: null })
  const tbaMatch = (match: number, red: number[], played: boolean): TbaMatch => ({
    key: `${EVENT_KEY}_qm${match}`, comp_level: 'qm', set_number: 1, match_number: match, winning_alliance: '', predicted_time: null,
    alliances: { red: { score: played ? 50 : -1, team_keys: red.map((t) => `frc${t}`) }, blue: { score: played ? 40 : -1, team_keys: [] } },
  })
  const schedule: SavedSchedule = { event: EVENT_KEY, matches: [tbaMatch(1, [11, 12, 13], true), tbaMatch(2, [21, 22, 23], true), tbaMatch(3, [31, 32, 33], false)], predictions: [], savedAt: '' }

  it('lists my matches in order with the robot from the schedule, marking ones I saved as done and ones played without me', () => {
    const assignments = [
      assignment(3, 'Red 2', 'me'), assignment(1, 'Red 1', 'me'), assignment(2, 'Red 3', 'me'), assignment(4, 'Blue 1', 'me'),
      assignment(1, 'Red 2', 'someone else'), assignment(5, 'Red 1', 'me', '2025ilch'),
    ]
    const entries = [{ event_key: EVENT_KEY, match: 1 }] as Entry[]
    expect(myMatches(assignments, 'me', EVENT_KEY, schedule, entries)).toEqual([
      { match: 1, position: 'Red 1', team: 11, state: 'done' },
      { match: 2, position: 'Red 3', team: 23, state: 'played' },
      { match: 3, position: 'Red 2', team: 32, state: 'upcoming' },
      { match: 4, position: 'Blue 1', team: null, state: 'upcoming' },
    ])
  })

  it("gives the demo student, Alex, upcoming example matches", () => {
    const mine = myMatches(assignmentsTable.rows(), DEMO_PEOPLE.alex, EVENT_KEY, null, [])
    expect(mine.length).toBeGreaterThan(0)
  })
})
