// Scouting assignments (#285): who scouts which robot in which match.
//
// The strategy team picks who's scouting and which matches, and
// makeRotation() spreads the matches over them: each scout keeps one
// position for a few matches at a time (a shift), then hands over, so
// everyone gets breaks. Any one match and position can then be changed.
// Each scout sees their own matches (myMatches()), and the match form fills
// in the match, position and team for their next one.
//
// The rows are in the scouting_assignments table
// (supabase/migrations/..._scouting_assignments.sql), kept on this device
// too, so a scout's list still shows with no Wi-Fi.
import { useMemo } from 'react'
import { DEMO_PEOPLE } from '../../../core/demo'
import { createTable, fail, ok, type Result, type Row } from '../../../core/table'
import { currentUser } from '../../../core/session'
import {
  POSITIONS, currentEvent, isStrategy, strategyTable, teamFor, useCurrentEvent, useEntries, useSavedSchedule,
  type Entry, type Position, type SavedSchedule,
} from '../data'
import { EVENT_KEY } from '../season'

/** One row of the scouting_assignments table: one scout, one position, one match. */
export interface Assignment extends Row {
  event_key: string
  match_number: number
  position: Position
  /** Who scouts it. Show their name with useMemberNames(). */
  member_id: string
  /** Who assigned them. */
  created_by: string | null
  /** When their 10-minute reminder went out (#286), or null. Only the database sets it. */
  reminded_at?: string | null
}

/** One spot in a rotation, before it's saved. */
export interface Spot {
  match_number: number
  position: Position
  member_id: string
}

/** The highest match number the database takes. */
export const MAX_MATCH = 300

/** How many matches in a row a scout keeps one position, unless the strategy team picks another number. */
export const DEFAULT_SHIFT = 5

/**
 * Spread matches `first` to `last` over `scouts`, in order. Each shift of
 * `shift` matches takes the next scouts in the list, one per position, so
 * everyone gets about the same number of matches, and a scout keeps one
 * robot position for a whole shift. With fewer than 6 scouts, some robots
 * aren't scouted in each match, and which ones changes each shift.
 */
export function makeRotation(scouts: string[], first: number, last: number, shift: number): Spot[] {
  const n = scouts.length
  if (n === 0 || last < first || shift < 1) return []
  const perMatch = Math.min(n, POSITIONS.length)
  const spots: Spot[] = []
  for (let match = first; match <= last; match++) {
    const block = Math.floor((match - first) / shift)
    for (let i = 0; i < perMatch; i++) {
      const at = block * perMatch + i
      spots.push({ match_number: match, position: POSITIONS[at % POSITIONS.length], member_id: scouts[at % n] })
    }
  }
  return spots
}

/** What's wrong with a rotation before it's made, in words, or null if nothing. */
export function checkRotation(scouts: string[], first: number, last: number, shift: number): string | null {
  if (scouts.length === 0) return 'Pick who is scouting.'
  if (new Set(scouts).size !== scouts.length) return 'Each scout can only be picked once.'
  const whole = (n: number) => Number.isInteger(n)
  if (!whole(first) || !whole(last) || first < 1 || last > MAX_MATCH) return `Match numbers go from 1 to ${MAX_MATCH}.`
  if (last < first) return 'The last match has to be the same as or after the first.'
  if (!whole(shift) || shift < 1 || shift > 20) return 'A shift is 1 to 20 matches.'
  return null
}

// Made up, for demo mode: a rotation of the demo people over the example
// schedule's matches, with Alex (the demo student) in Q3 and Q4.
const DEMO_SCOUTS = [DEMO_PEOPLE.jordan, DEMO_PEOPLE.casey, DEMO_PEOPLE.alex, DEMO_PEOPLE.morgan, DEMO_PEOPLE.pat]
const EXAMPLE_ASSIGNMENTS: Assignment[] = makeRotation(DEMO_SCOUTS, 1, 8, 2).map((spot, i) => ({
  id: `00000000-0000-4000-8000-0000000a${String(i + 1).padStart(4, '0')}`,
  event_key: EVENT_KEY,
  ...spot,
  created_at: '2026-11-07T14:00:00Z',
  created_by: DEMO_PEOPLE.pat,
  reminded_at: null,
}))

const byMatchAndPosition = (a: Spot, b: Spot) => a.match_number - b.match_number || POSITIONS.indexOf(a.position) - POSITIONS.indexOf(b.position)

export const assignmentsTable = createTable<Assignment>('scouting_assignments', {
  demo: EXAMPLE_ASSIGNMENTS,
  sort: byMatchAndPosition,
  keepOffline: true,
  // 2: reminded_at (#286).
  version: 2,
})

/** Every assignment at the current event, in match order. */
export function useAssignments(): Assignment[] {
  const rows = assignmentsTable.useRows()
  const event = useCurrentEvent().key
  return useMemo(() => rows.filter((a) => a.event_key === event), [rows, event])
}

const STRATEGY_ONLY = 'Only the strategy team and mentors assign scouts.'

/** Whether the signed-in person may change assignments. The database checks too. */
function canAssign(): boolean {
  return isStrategy(currentUser(), strategyTable.rows())
}

/**
 * Make a rotation for matches `first` to `last` at the current event, and
 * save it, replacing what was assigned for those matches. Other matches
 * keep theirs.
 */
export async function saveRotation(scouts: string[], first: number, last: number, shift: number): Promise<Result<number>> {
  if (!canAssign()) return fail(STRATEGY_ONLY)
  const problem = checkRotation(scouts, first, last, shift)
  if (problem) return fail(problem)
  const event = currentEvent()
  const old = assignmentsTable.rows().filter((a) => a.event_key === event && a.match_number >= first && a.match_number <= last)
  if (old.length > 0) {
    const removed = await assignmentsTable.removeMany(old.map((a) => a.id))
    if (!removed.ok) return fail(`The old assignments for those matches couldn't be cleared, so nothing changed. ${removed.error}`)
  }
  const added = await assignmentsTable.insertMany(makeRotation(scouts, first, last, shift).map((spot) => ({ event_key: event, ...spot })))
  if (!added.ok) return fail(`The rotation didn't fully save: try again. ${added.error}`)
  return ok(added.value.length)
}

/** Put `memberId` in `position` for match `match`, or take whoever's there off with null. */
export async function setAssignment(match: number, position: Position, memberId: string | null): Promise<Result> {
  if (!canAssign()) return fail(STRATEGY_ONLY)
  const event = currentEvent()
  const current = assignmentsTable.rows().find((a) => a.event_key === event && a.match_number === match && a.position === position)
  if (memberId === null) return current ? assignmentsTable.remove(current.id) : ok(null)
  // A scout can only watch one robot at a time.
  const busy = assignmentsTable.rows().find((a) => a.event_key === event && a.match_number === match && a.member_id === memberId && a.position !== position)
  if (busy) return fail(`They're already scouting ${busy.position} in Q${match}. Take them off there first.`)
  if (current) {
    const changed = await assignmentsTable.update(current.id, { member_id: memberId })
    return changed.ok ? ok(null) : changed
  }
  const added = await assignmentsTable.insert({ event_key: event, match_number: match, position, member_id: memberId })
  return added.ok ? ok(null) : added
}

/** One of a scout's matches. */
export interface MyMatch {
  match: number
  position: Position
  /** The robot, from the schedule, or null if it doesn't say yet. */
  team: number | null
  /** done: this device saved an entry for it. played: the match is over, with no entry here. */
  state: 'upcoming' | 'done' | 'played'
}

/**
 * The matches `me` is assigned at `event`, in order, with the robot from the
 * schedule. A match counts as done when this device has an entry for it,
 * and as played when the schedule has its score.
 */
export function myMatches(assignments: Assignment[], me: string, event: string, schedule: SavedSchedule | null, entries: Entry[]): MyMatch[] {
  const saved = new Set(entries.filter((e) => (e.event_key ?? event) === event).map((e) => e.match))
  const played = new Set(
    (schedule?.event === event ? schedule.matches : [])
      .filter((m) => m.comp_level === 'qm' && m.alliances.red.score >= 0)
      .map((m) => m.match_number),
  )
  return assignments
    .filter((a) => a.event_key === event && a.member_id === me)
    .sort(byMatchAndPosition)
    .map((a) => ({
      match: a.match_number,
      position: a.position,
      team: teamFor(schedule?.event === event ? schedule : null, a.match_number, a.position),
      state: saved.has(a.match_number) ? 'done' : played.has(a.match_number) ? 'played' : 'upcoming',
    }))
}

/** The signed-in scout's matches at the current event, kept up to date. */
export function useMyMatches(): MyMatch[] {
  const assignments = useAssignments()
  const event = useCurrentEvent().key
  const schedule = useSavedSchedule()
  const entries = useEntries()
  const me = currentUser()?.id ?? ''
  return useMemo(() => myMatches(assignments, me, event, schedule, entries), [assignments, me, event, schedule, entries])
}
