/**
 * REBUILT, the 2026 game: fuel, hubs that switch on and off, bumps, trenches
 * and towers.
 *
 * To simulate another game, copy this file and change it: see "Adding a new
 * game" in the module's README. Scoring here is from the 2026 manual: fuel in
 * a hub that's on is 1 point, and climbing is 10, 20 or 30. What's left out,
 * like fouls, is listed in the README.
 */
import { AWAY, clamp, wrap, type Match } from './match.ts'
import type { Alliance, GamePack, Shot, Solid } from './pack.ts'
import { bot } from './rebuilt-bot.ts'

const L = 16.54
const W = 8.07
const R = 0.075
/** Where the alliance zone ends, and the middle of the hub, from the alliance's own wall. */
export const ZONE = 4.028
export const HUB_U = ZONE + 0.597
export const HUB_HALF = 0.597
export const HUB_TOP = 1.829
const HEX = 0.53
const TRENCH_WIDE = 1.279
const TRENCH_POST = 1.584
const TRENCH_CLEAR = 0.565
export const TOWER_V = 3.75
const TOWER_DEEP = 1.143
export const BUMP_HALF = 0.564
export const BUMP_TOP = 0.165
const DEPOT_V = 5.96
export const OUTPOST_V = 0.66
const PIECES = 504
export const PER_OUTPOST = 24
/** When the human players let their fuel go, in seconds of teleop, and the time between each. */
const OUTPOST_AT = 12
const OUTPOST_GAP = 0.11
const SHIFTS = [10, 25, 25, 25, 25, 30]

/** Turns a spot measured from an alliance's own wall and right-hand corner into field x and y, or back: it's its own opposite. */
export function own(a: Alliance, u: number, v: number): [number, number] {
  return a ? [L - u, W - v] : [u, v]
}
export const turned = (a: Alliance, heading: number) => wrap(heading + (a ? Math.PI : 0))

function buildSolids(): Solid[] {
  const list: Solid[] = []
  for (const a of [0, 1] as const) {
    const box = (u0: number, u1: number, v0: number, v1: number, z0: number, z1: number, kind: string, robots: boolean) => {
      const p = own(a, u0, v0)
      const q = own(a, u1, v1)
      list.push({ x0: Math.min(p[0], q[0]), x1: Math.max(p[0], q[0]), y0: Math.min(p[1], q[1]), y1: Math.max(p[1], q[1]), z0, z1, kind, alliance: a, robots, pieces: true })
    }
    box(HUB_U - HUB_HALF, HUB_U + HUB_HALF, W / 2 - HUB_HALF, W / 2 + HUB_HALF, 0, HUB_TOP, 'hub', true)
    box(HUB_U + HUB_HALF - 0.04, HUB_U + HUB_HALF, W / 2 - HUB_HALF, W / 2 + HUB_HALF, HUB_TOP, 3.05, 'net', false)
    for (const side of [0, 1]) {
      const v = (lo: number, hi: number): [number, number] => (side ? [W - hi, W - lo] : [lo, hi])
      box(HUB_U - HUB_HALF, HUB_U + HUB_HALF, ...v(TRENCH_WIDE, TRENCH_POST), 0, 1.02, 'post', true)
      box(HUB_U - HUB_HALF, HUB_U + HUB_HALF, ...v(0, TRENCH_WIDE), TRENCH_CLEAR, 1.02, 'roof', true)
    }
    for (const s of [-1, 1]) box(1.05, TOWER_DEEP, TOWER_V + s * 0.41 - 0.02, TOWER_V + s * 0.41 + 0.02, 0, 1.83, 'upright', false)
    box(0, TOWER_DEEP, TOWER_V - 0.45, TOWER_V + 0.45, 0, 0.04, 'tower', false)
    // Robots can't drive through the tower, but fuel can roll into it.
    list.push({ ...list[list.length - 1], z1: 2, kind: 'keep-out', robots: true, pieces: false })
  }
  return list
}
const solids = buildSolids()

/** Whether an alliance's hub counts fuel, `ahead` seconds from now. */
export function hubOn(m: Match, a: Alliance, ahead = 0): boolean {
  if (m.over) return false
  if (m.pack.phases[m.phase].id !== 'teleop') return true
  let t = m.phaseTime + ahead
  if (t < 0) return true
  for (let k = 0; k < SHIFTS.length; k++) {
    if (t < SHIFTS[k]) return k === 0 || k === 5 || (k % 2 === 1) !== (m.game.darkFirst === a)
    t -= SHIFTS[k]
  }
  return true
}

/** How much fuel each human player still has. */
export function outpostLeft(m: Match): number {
  if (m.pack.phases[m.phase].id !== 'teleop') return PER_OUTPOST
  return Math.round(clamp(PER_OUTPOST - (m.phaseTime - OUTPOST_AT) / OUTPOST_GAP, 0, PER_OUTPOST))
}

/** Seconds until the hub switches, or null if it won't again. */
export function untilSwitch(m: Match, a: Alliance): number | null {
  if (m.over || m.pack.phases[m.phase].id !== 'teleop') return null
  const now = hubOn(m, a)
  let t = 0
  for (const s of SHIFTS) {
    t += s
    if (t > m.phaseTime && t < 140 && hubOn(m, a, t - m.phaseTime + 0.01) !== now) return t - m.phaseTime
  }
  return null
}

const inHub = (dx: number, dy: number) => dx < HEX && dx * 0.5 + dy * 0.866 < HEX && dy < HEX * 1.15

export const rebuilt: GamePack = {
  id: 'rebuilt',
  name: 'Rebuilt',
  year: 2026,
  length: L,
  width: W,
  pieceRadius: R,
  pieceCount: PIECES,
  solids,
  phases: [
    { id: 'auto', name: 'Auto', seconds: 20 },
    { id: 'pause', name: 'Get ready', seconds: 3 },
    { id: 'teleop', name: 'Teleop', seconds: 140 },
  ],

  floor(x, y) {
    const v = y < W / 2 ? y : W - y
    if (v < TRENCH_POST || v > W / 2 - HUB_HALF) return 0
    const d = Math.min(Math.abs(x - HUB_U), Math.abs(x - (L - HUB_U)))
    return d < BUMP_HALF ? BUMP_TOP * (1 - d / BUMP_HALF) : 0
  },

  setup(m) {
    let i = 0
    // Each robot starts with up to 8 fuel, against its own starting line.
    for (const r of m.robots) {
      const spots = [2.35, 5.75, W / 2 - 0.15]
      const [x, y] = own(r.alliance, 3.45, spots[r.spot % 3])
      r.x = x
      r.y = y
      // Shooter toward the hub: a robot that shoots out the back starts facing its wall.
      r.heading = turned(r.alliance, r.design.shooter.faces === 'back' ? Math.PI : 0)
      r.held = Math.min(r.design.preload, r.design.capacity)
      for (let k = 0; k < r.held; k++) {
        m.remove(i)
        m.spare.push(i++)
      }
    }
    // 24 in each depot and 24 at each outpost.
    for (const a of [0, 1] as const) {
      for (let c = 0; c < 4; c++) for (let q = 0; q < 6; q++) m.place(i++, ...own(a, 0.1 + c * 0.152, DEPOT_V + (q - 2.5) * 0.155), R)
      for (let k = 0; k < PER_OUTPOST; k++) {
        m.remove(i)
        m.owner[i] = -2 - a
        m.timer[i++] = 1e9
      }
    }
    // The rest in the middle.
    for (let k = 0; i < PIECES; k++, i++) {
      const c = k % 12
      const q = Math.floor(k / 12)
      m.place(i, L / 2 + (c - 5.5) * 0.153, W / 2 + (q - 16) * 0.1525 + (q < 16 ? -0.03 : 0.03), R)
    }
    m.game = { darkFirst: -1, outposts: 0 }
  },

  piece(m, i, before) {
    const line = HUB_TOP + R
    if (!(before >= line && m.pz[i] < line)) return false
    for (const a of [0, 1] as const) {
      const [hx, hy] = own(a, HUB_U, W / 2)
      if (!inHub(Math.abs(m.px[i] - hx), Math.abs(m.py[i] - hy))) continue
      // Fuel still counts for a moment after a hub switches off.
      if (hubOn(m, a) || hubOn(m, a, -2)) {
        m.score[a].pieces++
        if (m.pack.phases[m.phase].id !== 'teleop') m.score[a].auto++
        const by = m.robots[m.owner[i]]
        if (by && by.alliance === a) by.scored++
      }
      m.remove(i)
      m.owner[i] = -2 - a
      m.timer[i] = m.between(0.7, 1.3)
      return true
    }
    return false
  },

  step(m, dt) {
    if (m.pack.phases[m.phase].id === 'teleop' && m.game.darkFirst < 0) {
      // Whoever scored more in auto has their hub switched off first.
      const [b, r] = m.score
      m.game.darkFirst = b.auto === r.auto ? (m.random() < 0.5 ? 0 : 1) : b.auto > r.auto ? 0 : 1
    }
    // The human players let their fuel go early in teleop.
    if (m.pack.phases[m.phase].id === 'teleop' && !m.game.outposts && m.phaseTime > OUTPOST_AT) {
      m.game.outposts = 1
      const sent = [0, 0]
      for (let i = 0; i < PIECES; i++) {
        if (m.state[i] === AWAY && m.timer[i] > 1e8) m.timer[i] = OUTPOST_GAP * sent[m.owner[i] === -2 ? 0 : 1]++ + 1000
      }
    }
    for (let i = 0; i < PIECES; i++) {
      if (m.state[i] !== AWAY || m.timer[i] <= 0 || m.timer[i] > 1e8) continue
      m.timer[i] -= dt
      const a: Alliance = m.owner[i] === -2 ? 0 : 1
      const way = a ? -1 : 1
      if (m.timer[i] <= 1000 && m.timer[i] > 900) {
        // Out of the outpost's chute.
        const [x, y] = own(a, 0.12, OUTPOST_V + m.between(-0.28, 0.28))
        m.place(i, x, y, 0.78, way * m.between(1, 2.4))
      } else if (m.timer[i] <= 0) {
        // Back out of the hub, toward the middle.
        const [x, y] = own(a, HUB_U + HUB_HALF + 0.1, W / 2 + (Math.floor(m.random() * 4) - 1.5) * 0.298)
        m.place(i, x, y, 0.28, way * m.between(1.2, 2.6), m.between(-0.7, 0.7))
      } else continue
      m.timer[i] = 0
      m.owner[i] = -1
    }
  },

  aim(_m, r): Shot | null {
    const [u, v] = own(r.alliance, r.x, r.y)
    if (u - 0.43 < ZONE) {
      const [x, y] = own(r.alliance, HUB_U, W / 2)
      return { x, y, z: HUB_TOP + 0.13, scores: true }
    }
    // From anywhere else, throw it back to our own zone.
    const [x, y] = own(r.alliance, 2, v < W / 2 ? 1.7 : W - 1.7)
    return { x, y, z: 0.1, scores: false }
  },

  climb(r) {
    const [u, v] = own(r.alliance, r.x, r.y)
    if (u > 2.4 || Math.abs(v - TOWER_V) > 1.1) return null
    const [x, y] = own(r.alliance, TOWER_DEEP + r.hl + 0.02, clamp(v, TOWER_V - 0.95, TOWER_V + 0.95))
    return { x, y, heading: turned(r.alliance, Math.PI) }
  },

  climbPoints: (level) => [0, 10, 20, 30][level] ?? 0,

  status(m, a) {
    const live = hubOn(m, a)
    const left = untilSwitch(m, a)
    const when = left === null ? '' : ` for ${Math.ceil(left)}s`
    return { live, text: live ? `Hub on${when}` : `Hub off${when}` }
  },

  bot,
}
