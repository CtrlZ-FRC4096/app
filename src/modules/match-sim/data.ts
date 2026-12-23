/**
 * Match simulator data: the robot designs people have saved.
 *
 * A design is checked by readDesign() (engine/design.ts) both when it's saved
 * and when it's used, so a broken one can't stop a match. The matches
 * themselves aren't saved anywhere.
 */
import { DEMO_PEOPLE } from '../../core/demo'
import { plural } from '../../core/format'
import type { Notice } from '../../core/registry'
import { currentUser, isMentor } from '../../core/session'
import { isLive, supabase } from '../../core/supabase'
import { createTable, fail, newestFirst, type Result, type Row } from '../../core/table'
import { MADE_BY_CLAUDE } from './example.ts'
import { STARTERS, readDesign, type Design } from './engine/design.ts'
import { currentGame } from './engine/games.ts'

/** One row of the match_sim_robots table. The fields match its columns. */
export interface SavedRobot extends Row {
  name: string
  /** The season it's for, like 2026. */
  year: number
  design: Design
  created_by: string | null
}

const EXAMPLES: SavedRobot[] = [
  {
    id: '00000000-0000-4000-8000-000000051a01',
    name: 'Low Rider',
    year: 2026,
    design: { ...STARTERS[0], name: 'Low Rider', height: 21, capacity: 32, speed: 4.8, color: '#e9be55', climb: { level: 0, seconds: 5 }, notes: 'Example: the turret robot without a climber, so it holds more.' },
    created_at: '2026-12-20T18:00:00Z',
    created_by: DEMO_PEOPLE.alex,
  },
  {
    id: '00000000-0000-4000-8000-000000051a02',
    name: MADE_BY_CLAUDE.name,
    year: 2026,
    design: MADE_BY_CLAUDE,
    created_at: '2026-12-19T18:00:00Z',
    created_by: DEMO_PEOPLE.pat,
  },
]

export const robotsTable = createTable<SavedRobot>('match_sim_robots', { demo: EXAMPLES, sort: newestFirst })

/** Saved robots for this season's game that still pass the checks, newest first. */
export function useSavedRobots(): SavedRobot[] {
  return robotsTable.useRows().filter((r) => r.year === currentGame.year && readDesign(r.design).ok)
}

/** The home page tile's status. */
export function useRobotSummary(): Notice {
  return { tone: 'info', text: `${plural(useSavedRobots().length + STARTERS.length, 'robot', 'robots')} to drive` }
}

export async function saveRobot(design: Design): Promise<Result<SavedRobot>> {
  const checked = readDesign(design)
  if (!checked.ok) return fail(checked.error)
  return robotsTable.insert({ name: checked.value.name, year: currentGame.year, design: checked.value })
}

/** Your own robots, or anyone's for mentors. The database refuses anyone else. */
export async function removeRobot(id: string): Promise<Result> {
  return robotsTable.remove(id)
}

export function canRemove(robot: SavedRobot): boolean {
  const me = currentUser()
  return me !== null && (robot.created_by === me.id || isMentor(me.role))
}

/** The match server's address (sim-server/README.md), or null if there isn't one yet. */
export const matchServer: string | null = import.meta.env.VITE_MATCH_SIM_URL || null

/** Proves to the match server who's playing. Empty in demo mode, where a server on your own computer lets anyone in. */
export async function matchToken(): Promise<string> {
  if (!isLive || !supabase) return ''
  const { data } = await supabase.auth.getSession()
  return data.session?.access_token ?? ''
}
