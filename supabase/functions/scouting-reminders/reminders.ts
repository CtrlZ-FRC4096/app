/**
 * Which scouting assignments need their 10-minute reminder (#286), kept
 * apart from index.ts so supabase/tests can test it: plain TypeScript, no
 * Deno.
 *
 * A match's time is The Blue Alliance's latest `predicted_time`, which moves
 * as the event runs ahead or behind, or the printed `time` if there's no
 * prediction. The function runs every minute, so anything starting in the
 * next REMIND_WITHIN minutes that hasn't been reminded gets one now: a run
 * that was late or skipped still reminds, a little closer to the match.
 */

/** Remind when the match starts in this many minutes or fewer. */
export const REMIND_WITHIN = 10.5

/** A match that started more than this many minutes ago is over for reminding: skip it. */
export const TOO_LATE = 1

/** Only assignments made in the last this-many days are looked at, so old events aren't asked about forever. */
export const LOOK_BACK_DAYS = 30

export const POSITIONS = ['Red 1', 'Red 2', 'Red 3', 'Blue 1', 'Blue 2', 'Blue 3'] as const
export type Position = (typeof POSITIONS)[number]

/** One unreminded assignment, from scouting_assignments. */
export interface PendingAssignment {
  id: string
  event_key: string
  match_number: number
  position: Position
}

/** The parts of a TBA match (from /event/<key>/matches/simple) this needs. */
export interface ScheduleMatch {
  comp_level: string
  match_number: number
  alliances: { red: { team_keys: string[] }; blue: { team_keys: string[] } }
  /** Seconds since 1970, or null. */
  time: number | null
  predicted_time: number | null
  actual_time: number | null
}

/** What to do with one assignment now. Assignments with nothing to do yet aren't listed. */
export type ReminderAction =
  | { id: string; send: true; title: string; body: string }
  | { id: string; send: false }

/** The event keys to ask TBA about: each once, and only real-looking keys. */
export function eventsToCheck(assignments: PendingAssignment[]): string[] {
  return [...new Set(assignments.map((a) => a.event_key))].filter((key) => /^\d{4}[a-z0-9]{1,16}$/.test(key))
}

/** "254" from "frc254", or null if that robot spot is empty. */
function teamAt(match: ScheduleMatch, position: Position): string | null {
  const [colour, place] = position.split(' ')
  const key = match.alliances[colour === 'Red' ? 'red' : 'blue']?.team_keys?.[Number(place) - 1]
  return typeof key === 'string' ? key.replace(/^frc/, '') : null
}

/** The reminder's words: "Scout Q12 in about 10 minutes" / "Red 2, team 254. Tap to open the match form." */
export function reminderText(assignment: PendingAssignment, match: ScheduleMatch, minutes: number): { title: string; body: string } {
  const when = minutes < 1.5 ? 'now' : `in about ${Math.round(minutes)} minutes`
  const team = teamAt(match, assignment.position)
  return {
    title: `Scout Q${assignment.match_number} ${when}`,
    body: `${assignment.position}${team ? `, team ${team}` : ''}. Tap to open the match form.`,
  }
}

/**
 * What to do now for each assignment, given each event's schedule
 * (`schedules[event_key]`, missing if TBA couldn't be asked). `now` is in
 * milliseconds.
 *
 * - Not in the schedule yet, no time yet, or more than REMIND_WITHIN
 *   minutes away: nothing yet.
 * - Played (it has an actual time) or started more than TOO_LATE minutes
 *   ago: skip it, so it's never reminded late.
 * - Otherwise: send it.
 */
export function remindersDue(assignments: PendingAssignment[], schedules: Record<string, ScheduleMatch[] | undefined>, now: number): ReminderAction[] {
  const actions: ReminderAction[] = []
  for (const assignment of assignments) {
    const match = schedules[assignment.event_key]?.find((m) => m.comp_level === 'qm' && m.match_number === assignment.match_number)
    if (!match) continue
    if (match.actual_time !== null && match.actual_time !== undefined) {
      actions.push({ id: assignment.id, send: false })
      continue
    }
    const starts = match.predicted_time ?? match.time
    if (starts === null || starts === undefined) continue
    const minutes = (starts * 1000 - now) / 60_000
    if (minutes < -TOO_LATE) actions.push({ id: assignment.id, send: false })
    else if (minutes <= REMIND_WITHIN) actions.push({ id: assignment.id, send: true, ...reminderText(assignment, match, Math.max(0, minutes)) })
  }
  return actions
}
