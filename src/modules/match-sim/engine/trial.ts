/**
 * Tries a design out: bots play whole matches with it, much faster than real
 * time, and this counts what it did. Good for comparing ideas, not for
 * predicting a real score: bots drive tidily and nothing ever breaks.
 */
import { STARTERS, type Design } from './design.ts'
import { climbLevel, Match } from './match.ts'
import type { Alliance, GamePack } from './pack.ts'

export interface TrialMatch {
  /** Fuel this robot scored, its climb points, and how many points its alliance won or lost by. */
  fuel: number
  climb: number
  margin: number
}

/** Numbers that look random but come out the same every time, so two designs get the same luck. */
export function sameLuck(seed: number): () => number {
  let s = (seed * 48271 + 11) % 2147483647
  return () => (s = (s * 16807) % 2147483647) / 2147483647
}

/** The robots in the other five spots. Always these, so results from different days compare. */
const FIELD = STARTERS.slice(0, 5)

/** One match: the design in a different spot each time, with the first starter robots in the other five. */
export function trialMatch(pack: GamePack, design: Design, k: number): TrialMatch {
  const mine = k % 6
  const m = new Match(
    pack,
    [0, 1, 2, 3, 4, 5].map((i) => ({
      design: i === mine ? design : FIELD[(i + k) % FIELD.length],
      alliance: (i < 3 ? 0 : 1) as Alliance,
      spot: i % 3,
      driver: '',
      bot: true,
    })),
    sameLuck(k + 1),
  )
  while (!m.over) m.step()
  for (let i = 0; i < 120; i++) m.step()
  const r = m.robots[mine]
  return { fuel: r.scored, climb: pack.climbPoints(climbLevel(r)), margin: m.total(r.alliance) - m.total(r.alliance ? 0 : 1) }
}

export function average(matches: TrialMatch[]): TrialMatch {
  const mean = (key: keyof TrialMatch) => Math.round(matches.reduce((sum, m) => sum + m[key], 0) / Math.max(1, matches.length))
  return { fuel: mean('fuel'), climb: mean('climb'), margin: mean('margin') }
}
