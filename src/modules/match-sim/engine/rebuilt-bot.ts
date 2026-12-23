/**
 * The bot drivers for Rebuilt. They use the same robots, controls and limits
 * as people do.
 *
 * A few times a second each bot picks a job: collect, score, feed or climb.
 * It works from the clock (when does our hub switch, how long is the drive),
 * from where the fuel is thickest, and from what its partners are up to.
 * Every step it steers toward that job.
 *
 * Places are u and v: metres from the bot's own alliance wall, and across.
 */
import { TRENCH_HEIGHT, heightWith, type Design } from './design.ts'
import { FREE, INCH, clamp, wrap, type Match, type Robot } from './match.ts'
import type { Alliance } from './pack.ts'
import { HUB_HALF, HUB_U, TOWER_V, ZONE, hubOn, own, turned, untilSwitch } from './rebuilt.ts'

const L = 16.54
const W = 8.07
/** Just before and just after our own hub's line, and as far as we go: short of the other alliance's bumps. */
const NEAR = 3.1
const FAR = 6.15
const LIMIT = 10.6
/** The middles of the two trenches and the two bumps. */
const TRENCHES = [0.64, W - 0.64]
const BUMPS = [2.51, W - 2.51]

// ---------------------------------------------------------------------------
// Where the fuel is

const CELL = 0.5
const COLS = Math.ceil(L / CELL)
const ROWS = Math.ceil(W / CELL)
interface Map2 {
  at: number
  count: Float32Array
}
const maps = new WeakMap<Match, Map2>()

/** How much fuel is on the floor around each half-metre square. Shared by all six bots, and redone 5 times a second. */
function fuelMap(m: Match): Float32Array {
  const known = maps.get(m)
  if (known && m.time - known.at < 0.2 && m.time >= known.at) return known.count
  const one = new Float32Array(COLS * ROWS)
  for (let i = 0; i < m.pack.pieceCount; i++) {
    if (m.state[i] !== FREE || m.pz[i] > 0.2) continue
    one[Math.min(COLS - 1, Math.floor(m.px[i] / CELL)) + COLS * Math.min(ROWS - 1, Math.floor(m.py[i] / CELL))]++
  }
  // Count the squares around it too: a robot is wider than one.
  const count = new Float32Array(COLS * ROWS)
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      let sum = 0
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (x + dx < 0 || x + dx >= COLS || y + dy < 0 || y + dy >= ROWS) continue
          sum += one[x + dx + COLS * (y + dy)] * (dx || dy ? 0.6 : 1)
        }
      }
      count[x + COLS * y] = sum
    }
  }
  maps.set(m, { at: m.time, count })
  return count
}

// ---------------------------------------------------------------------------
// Getting around

const place = (r: Robot) => own(r.alliance, r.x, r.y)
const partners = (m: Match, r: Robot) => m.robots.filter((o) => o !== r && o.alliance === r.alliance)
const cruise = (d: Design) => d.speed * 0.8

/** The ways through our hub's line that this robot fits, with the seconds each adds. */
function lanes(r: Robot): [number, number][] {
  const list: [number, number][] = []
  if (heightWith(r.design, r.held) < TRENCH_HEIGHT) for (const v of TRENCHES) list.push([v, 0.1])
  if (r.design.bump) for (const v of BUMPS) list.push([v, 0.45])
  return list
}

/** Seconds to drive somewhere, going around through a lane if the hub's line is in the way. */
function seconds(r: Robot, tu: number, tv: number): number {
  const [u, v] = place(r)
  const pace = cruise(r.design)
  if (u < HUB_U === tu < HUB_U) return Math.hypot(tu - u, tv - v) / pace + 0.3
  let best = 20
  for (const [lane, extra] of lanes(r)) {
    const [a, b] = u < HUB_U ? [NEAR, FAR] : [FAR, NEAR]
    best = Math.min(best, (Math.hypot(a - u, lane - v) + (FAR - NEAR) + Math.hypot(tu - b, tv - lane)) / pace + extra + 0.3)
  }
  return best
}

/** Presses the sticks to go somewhere. Speed 1 is flat out; it brakes in time to stop there unless told to go through. */
function go(r: Robot, tu: number, tv: number, heading: number, speed = 1, through = false) {
  const [x, y] = own(r.alliance, tu, tv)
  const dx = x - r.x
  const dy = y - r.y
  const d = Math.hypot(dx, dy)
  const stop = Math.sqrt(2 * r.design.accel * 0.55 * d) / r.design.speed
  const v = d < 0.03 ? 0 : Math.min(speed, through ? 1 : Math.min(stop, (d * 5) / r.design.speed))
  const off = wrap(turned(r.alliance, heading) - r.heading)
  r.input = { ...r.input, x: d < 0.03 ? 0 : (dx / d) * v, y: d < 0.03 ? 0 : (dy / d) * v, turn: clamp((off * 7 - r.spin * 0.25) / ((r.design.turnSpeed * Math.PI) / 180), -1, 1) }
}

/** Drives somewhere, through a lane when it has to cross the hub's line. True while it's crossing. */
function travel(m: Match, r: Robot, tu: number, tv: number, heading: number, speed = 1, through = false): boolean {
  const { mind } = r
  const [u, v] = place(r)
  const out = tu >= HUB_U
  const inside = u > NEAR + 0.15 && u < FAR - 0.15 && Math.abs(v - W / 2) > HUB_HALF
  if (u < HUB_U === out || (inside && mind.lane !== null)) {
    if (mind.lane === null) {
      let best = Infinity
      for (const [lane, extra] of lanes(r)) {
        let cost = (Math.abs(v - lane) + Math.abs(tv - lane)) / cruise(r.design) + extra
        for (const o of m.robots) {
          if (o === r) continue
          const [ou, ov] = own(r.alliance, o.x, o.y)
          // Someone in the way, or a partner about to come through.
          if (Math.abs(ov - lane) < 0.9 && ou > NEAR - 0.8 && ou < FAR + 0.8) cost += 1.2
          if (o.alliance === r.alliance && o.mind.lane !== null && Math.abs(o.mind.lane - lane) < 0.1) cost += 1
        }
        if (cost < best) {
          best = cost
          mind.lane = lane
        }
      }
    }
    const lane = mind.lane ?? BUMPS[0]
    // Head straight for the opening, and line up on the way.
    const [entry, exit] = out ? [NEAR, FAR + 0.2] : [FAR, NEAR - 0.2]
    const before = out ? NEAR - u : u - FAR
    const square = Math.abs(wrap(r.heading * 2) / 2)
    const lined = Math.abs(v - lane) < 0.2 + 0.3 * clamp(before + 0.5, 0, 1)
    // Nose first on the way out, ready to pick up. Ready to shoot on the way in.
    const face = out ? 0 : r.design.shooter.faces === 'back' || r.design.shooter.kind === 'turret' ? Math.PI : 0
    go(r, lined ? exit : entry, lane, face, before < 0.4 && square > 0.35 ? 0.45 : speed, lined)
    return true
  }
  mind.lane = null
  // Around our own tower, not into it.
  if (Math.abs(tv - v) > 0.8 && Math.min(u, tu) < 2 && (v - TOWER_V) * (tv - TOWER_V) < 0) go(r, Math.max(2.35, tu), Math.abs(v - TOWER_V) < 1.3 ? v + Math.sign(tv - v) * 0.8 : tv, heading, speed, true)
  else go(r, tu, tv, heading, speed, through)
  return false
}

/** Steers around other robots, and wriggles free when stuck. */
function avoid(m: Match, r: Robot, dt: number, pushing: boolean) {
  const { mind } = r
  let { x, y } = r.input
  const want = Math.hypot(x, y)
  if (want > 0.05) {
    const fx = x / want
    const fy = y / want
    let side = 0
    let slow = 1
    for (const o of m.robots) {
      if (o === r || (pushing && o.alliance !== r.alliance) || (o.climbed > 0 && mind.job === 'climb')) continue
      const dx = o.x + o.vx * 0.2 - r.x
      const dy = o.y + o.vy * 0.2 - r.y
      const ahead = dx * fx + dy * fy
      const across = dy * fx - dx * fy
      if (ahead < 0.1 || ahead > 2 || Math.abs(across) > 1.05) continue
      const near = 1 - ahead / 2
      side += (across > 0 ? -1 : 1) * (1.05 - Math.abs(across)) * near * 1.5
      if (ahead < 1.1 && Math.abs(across) < 0.5) slow = Math.min(slow, 0.6)
    }
    // There's no room to go around anyone inside a lane.
    if (mind.lane !== null && Math.abs(place(r)[0] - HUB_U) < 1.2) side *= 0.2
    x = (fx - fy * side) * want * slow
    y = (fy + fx * side) * want * slow
  }
  if (want > 0.3 && Math.hypot(r.vx, r.vy) < 0.25) mind.stuck += dt
  else mind.stuck = Math.max(0, mind.stuck - dt * 3)
  if (mind.stuck > 0.5) {
    // Back out sideways, away from whoever is closest.
    let a = m.between(0, 2 * Math.PI)
    for (const o of m.robots) if (o !== r && Math.hypot(o.x - r.x, o.y - r.y) < 1.3) a = Math.atan2(r.y - o.y, r.x - o.x) + m.between(-1, 1)
    Object.assign(mind, { stuck: 0, dodge: 0.35, dodgeX: Math.cos(a), dodgeY: Math.sin(a), think: 0 })
    if (Math.abs(place(r)[0] - HUB_U) > 1) mind.lane = null
  }
  if (mind.dodge > 0) {
    mind.dodge -= dt
    x = mind.dodgeX * 0.8
    y = mind.dodgeY * 0.8
  }
  r.input = { ...r.input, x, y }
}

// ---------------------------------------------------------------------------
// Picking what to do

/** The best patch of fuel: the most fuel a second, counting the drive there. Null if there's none worth it. */
function bestPatch(m: Match, r: Robot): { u: number; v: number; rate: number } | null {
  const map = fuelMap(m)
  const { design, mind } = r
  const room = Math.max(1, design.capacity - r.held)
  const [ru, rv] = place(r)
  const pace = cruise(design)
  const claimed = partners(m, r).flatMap((o) => (o.mind.job === 'collect' && o.mind.goal ? [o.mind.goal] : []))
  let best: { u: number; v: number; rate: number } | null = null
  for (let cy = 0; cy < ROWS; cy++) {
    for (let cx = 0; cx < COLS; cx++) {
      let n = map[cx + COLS * cy]
      if (n < 1) continue
      const [u, v] = own(r.alliance, (cx + 0.5) * CELL, (cy + 0.5) * CELL)
      if (u > LIMIT || (Math.abs(u - HUB_U) < 1 && Math.abs(v - W / 2) < HUB_HALF + 0.3)) continue
      if (u < 1.6 && Math.abs(v - TOWER_V) < 1.2) continue
      if (mind.sour && m.time < mind.sour.until && Math.hypot(mind.sour.u - u, mind.sour.v - v) < 1) continue
      if (design.role === 'Stay home' && u > HUB_U - 0.6) continue
      if (design.role === 'Feed' && u < HUB_U && m.phase > 0) continue
      // Fuel against a wall is slower to get, and two robots shouldn't chase the same patch.
      if (Math.min(v, W - v, u) < 0.5) n *= 0.6
      if (Math.abs(u - HUB_U) < 1) n *= 0.5
      for (const [gu, gv] of claimed) if (Math.hypot(gu - u, gv - v) < 1.4) n *= 0.35
      const got = Math.min(n, room)
      // Skip the longer sums when even a straight drive couldn't beat the best so far.
      if (best && (1.25 * got) / (Math.hypot(u - ru, v - rv) / pace + 0.65) < best.rate) continue
      let rate = got / (seconds(r, u, v) + got / design.intake.perSecond + 0.35)
      // Stick with a patch unless another one is clearly better.
      if (mind.job === 'collect' && mind.goal && Math.hypot(mind.goal[0] - u, mind.goal[1] - v) < 0.8) rate *= 1.25
      if (!best || rate > best.rate) best = { u, v, rate }
    }
  }
  return best
}

/** The quickest spot to shoot from: in range, in our zone, and not where a partner is. */
function bestSpot(m: Match, r: Robot): [number, number] {
  const { minRange, maxRange } = r.design.shooter
  const lo = minRange + 0.25
  const hi = Math.max(lo, maxRange - 0.3)
  const others = partners(m, r)
  let best: [number, number] = [2.4, W / 2]
  let least = Infinity
  for (const d of [lo, clamp(2.3, lo, hi), clamp(3.2, lo, hi)]) {
    for (let k = -6; k <= 6; k++) {
      const a = k * 0.2
      const u = HUB_U - d * Math.cos(a)
      const v = W / 2 + d * Math.sin(a)
      if (u > ZONE - 0.3 || u < 0.7 || v < 0.6 || v > W - 0.6) continue
      if (u < 2.1 && Math.abs(v - TOWER_V) < 1.1) continue
      let cost = seconds(r, u, v) + d * 0.08
      if (r.mind.job === 'score' && r.mind.goal && Math.hypot(r.mind.goal[0] - u, r.mind.goal[1] - v) < 0.4) cost -= 0.3
      for (const o of others) {
        const [ou, ov] = place(o)
        if (Math.hypot(ou - u, ov - v) < 1.15) cost += 1.5
        if (o.mind.job === 'score' && o.mind.goal && Math.hypot(o.mind.goal[0] - u, o.mind.goal[1] - v) < 1.1) cost += 1.5
      }
      if (cost < least) {
        least = cost
        best = [u, v]
      }
    }
  }
  return best
}

/** The closest of the three places to climb that no partner is on or going to. */
function climbSpot(m: Match, r: Robot): [number, number] {
  const [, v] = place(r)
  const taken = partners(m, r).flatMap((o) => (o.climbed > 0 ? [place(o)[1]] : o.mind.job === 'climb' && o.mind.goal && o.bot ? [o.mind.goal[1]] : []))
  // Once it has picked one, it only changes if someone is on it.
  if (r.mind.job === 'climb' && r.mind.goal && !taken.some((t) => Math.abs(t - r.mind.goal![1]) < 0.75)) return r.mind.goal
  const free = [-0.93, 0, 0.93].map((s) => TOWER_V + s).filter((s) => !taken.some((t) => Math.abs(t - s) < 0.75))
  const spot = free.sort((a, b) => Math.abs(a - v) - Math.abs(b - v))[0]
  return [1.95, spot ?? TOWER_V]
}

function think(m: Match, r: Robot) {
  const { mind, design, held } = r
  const a = r.alliance
  const teleop = m.pack.phases[m.phase].id === 'teleop'
  const left = m.pack.phases[m.phase].seconds - m.phaseTime
  const [u] = place(r)
  mind.think = 0.2

  // Climbing is worth the most at the end, so leave in time.
  const rung = climbSpot(m, r)
  if (teleop && design.climb.level > 0 && left < design.climb.seconds + seconds(r, ...rung) + 4) {
    Object.assign(mind, { job: 'climb', goal: rung })
    return
  }
  const patch = held < design.capacity ? bestPatch(m, r) : null
  const spot = bestSpot(m, r)
  const drive = seconds(r, ...spot)
  const empty = held / design.shooter.perSecond + design.shooter.spinUp
  // What the hub will be doing when we get there. In auto it stays on into teleop.
  const onNow = hubOn(m, a)
  const change = untilSwitch(m, a) ?? 999
  const onThere = teleop ? hubOn(m, a, drive) : true
  const home = u < ZONE
  const full = held >= design.capacity * 0.92

  let job: Robot['mind']['job'] = 'collect'
  if (held === 0) job = 'collect'
  else if (design.role === 'Feed' && teleop && left > 25) job = full || !patch || (mind.job === 'feed' && held > 0) ? 'feed' : 'collect'
  else if (teleop && left < drive + empty + 1.5 + (design.climb.level > 0 ? design.climb.seconds + 5 : 0)) job = 'score'
  else if (onThere) {
    // Would going now score more a second than filling up first?
    const window = onNow ? change - drive : 999
    const more = patch ? Math.min(design.capacity - held, patch.rate * 2) : 0
    const now = held / (drive + empty + 1)
    const later = (held + more) / (drive + empty + 3)
    if (home && mind.job === 'score' && onNow) job = 'score'
    else if (full || !patch) job = 'score'
    else if (window < empty + 1.5 && held > 4) job = 'score'
    else if (now > later && held > design.capacity * 0.4) job = 'score'
    else if (home && onNow && held >= 6 && patch.u > HUB_U) job = 'score'
  } else if (full || !patch) {
    // The hub is off. With time to fill up again, throw this load home for later. Otherwise be there when it comes on.
    const wait = change - drive
    const refill = design.capacity / design.intake.perSecond + 3
    // From home it has to drive out to the middle and back first.
    const trip = u > FAR - 0.3 ? 0 : seconds(r, FAR + 0.6, 1.7) * 2
    job = teleop && design.role !== 'Stay home' && wait > empty + refill + trip && left > 30 ? 'feed' : 'score'
  } else if (mind.job === 'feed' && change - drive > 3) job = 'feed'
  mind.job = job
  if (job === 'score') mind.goal = spot
  else if (job === 'collect') mind.goal = patch ? [patch.u, patch.v] : null
  else mind.goal = null
}

// ---------------------------------------------------------------------------
// Doing it

export function bot(m: Match, r: Robot, dt: number) {
  const { mind, design } = r
  r.input = { x: 0, y: 0, turn: 0, intake: false, shoot: false, climb: false }
  mind.think -= dt
  if (mind.think <= 0 || (mind.job === 'score' && r.held === 0)) think(m, r)
  const teleop = m.pack.phases[m.phase].id === 'teleop'

  if (mind.job !== 'climb' && design.role === 'Defend' && teleop && defend(m, r, dt)) {
    avoid(m, r, dt, true)
    return
  }
  if (mind.job === 'climb') {
    const [cu, cv] = mind.goal ?? climbSpot(m, r)
    const [u, v] = place(r)
    if (m.pack.climb(r) && (r.climbed > 0 || Math.abs(v - cv) < 0.15)) {
      r.input = { ...r.input, climb: true }
      return
    }
    // Line up in front of the tower first, behind anyone already climbing, then drive in.
    if (u < 2.35 && Math.abs(v - cv) > 0.25) travel(m, r, 2.6, u < 1.9 ? v : cv, Math.PI)
    else travel(m, r, Math.abs(v - cv) > 0.25 ? 2.6 : cu, cv, Math.PI)
    if (r.held > 0) shootIfReady(m, r)
  } else if (mind.job === 'score') score(m, r)
  else if (mind.job === 'feed') feed(m, r)
  else collect(m, r)
  // Trying to pick up and getting nothing: that fuel can't be reached, so look somewhere else.
  const busy = mind.job === 'collect' && mind.goal !== null && r.held < design.capacity && Math.hypot(mind.goal[0] - place(r)[0], mind.goal[1] - place(r)[1]) < 1.5
  mind.dry = busy && r.intakeReady >= 3 ? mind.dry + dt : 0
  if (mind.dry > 1.6 && mind.goal) Object.assign(mind, { sour: { u: mind.goal[0], v: mind.goal[1], until: m.time + 5 }, dry: 0, think: 0, goal: null })
  avoid(m, r, dt, false)
}

/** Which way to face to shoot at our hub from here. A turret only has to get it within its range. */
function shotHeading(r: Robot, u: number, v: number): number {
  return Math.atan2(W / 2 - v, HUB_U - u) + (r.design.shooter.faces === 'back' ? Math.PI : 0)
}

/** Shoots at the hub if it counts: in our zone, in range, and the fuel lands while the hub is on. */
function shootIfReady(m: Match, r: Robot): boolean {
  const [u, v] = place(r)
  const d = Math.hypot(HUB_U - u, W / 2 - v)
  const { shooter } = r.design
  if (u > ZONE + 0.3 || d < shooter.minRange || d > shooter.maxRange || r.z > 0.03) return false
  const spin = (1 - r.spun) * shooter.spinUp
  if (!hubOn(m, r.alliance, 1 + spin) || r.held === 0) return false
  r.input = { ...r.input, shoot: true }
  return true
}

function score(m: Match, r: Robot) {
  const [u, v] = place(r)
  const [tu, tv] = r.mind.goal ?? [2.4, W / 2]
  const crossing = travel(m, r, tu, tv, shotHeading(r, u < ZONE ? u : tu, u < ZONE ? v : tv))
  if (crossing && u > ZONE) return
  const there = Math.hypot(tu - u, tv - v) < 0.45
  if (!r.design.shooter.moving && !there) return
  if (shootIfReady(m, r)) {
    // Slow down a little for a tighter group, and stop if it can't shoot on the move.
    const k = r.design.shooter.moving ? (there ? 0.3 : 0.7) : 0
    r.input = { ...r.input, x: r.input.x * k, y: r.input.y * k }
  }
}

/** Throws fuel back to our zone from the middle, picking up more on the way if it can. */
function feed(m: Match, r: Robot) {
  const [u, v] = place(r)
  if (u < FAR) {
    travel(m, r, FAR + 0.6, v < W / 2 ? 1.7 : W - 1.7, Math.PI)
    return
  }
  // Off to one side, so the hub isn't in the way.
  const side = v < W / 2 ? 2 : W - 2
  const clear = Math.abs(v - W / 2) > 1.3
  travel(m, r, Math.min(u, FAR + 2), clear ? v : side, r.design.shooter.faces === 'back' ? 0 : Math.PI, r.design.shooter.moving ? 0.6 : 1)
  if (clear) r.input = { ...r.input, shoot: true, ...(r.design.shooter.moving ? {} : { x: 0, y: 0 }) }
}

function collect(m: Match, r: Robot) {
  const { mind, design } = r
  const [u, v] = place(r)
  if (!mind.goal) {
    // Nothing to get: wait where fuel turns up next.
    travel(m, r, design.role === 'Stay home' ? 2.7 : FAR + 0.5, W * [0.25, 0.75, 0.5][r.spot % 3], 0)
    return
  }
  const [gu, gv] = mind.goal
  const face = Math.atan2(gv - v, gu - u)
  if (u < HUB_U !== gu < HUB_U || Math.hypot(gu - u, gv - v) > 1.8 || mind.lane !== null) {
    const crossing = travel(m, r, gu, gv, face, 1, true)
    if (!crossing) r.input = { ...r.input, intake: true }
    return
  }
  // In the patch: go for the fuel that takes the least driving and turning, and count what's in the way.
  const c = Math.cos(r.heading)
  const s = Math.sin(r.heading)
  const half = (design.intake.width * INCH) / 2
  let best = -1
  let least = Infinity
  let line = 0
  for (let i = 0; i < m.pack.pieceCount; i++) {
    if (m.state[i] !== FREE || m.pz[i] > 0.2) continue
    const dx = m.px[i] - r.x
    const dy = m.py[i] - r.y
    if (dx * dx + dy * dy > 6) continue
    const [bu, bv] = own(r.alliance, m.px[i], m.py[i])
    if (bu > LIMIT + 0.3 || u < HUB_U !== bu < HUB_U || (Math.abs(bu - HUB_U) < 1.1 && Math.abs(bv - W / 2) < 0.9)) continue
    if (bu < 1.4 && Math.abs(bv - TOWER_V) < 1.05) continue
    let ahead = dx * c + dy * s
    const across = -dx * s + dy * c
    if (design.intake.sides === 'both') ahead = Math.abs(ahead)
    if (ahead > r.hl - 0.1 && ahead < r.hl + 0.9 && Math.abs(across) < half) line++
    const angle = Math.abs(Math.atan2(across, ahead))
    const cost = Math.hypot(dx, dy) + angle * 0.75 + Math.hypot(bu - gu, bv - gv) * 0.35 + (Math.min(bv, W - bv, bu) < 0.2 ? 0.7 : 0)
    if (cost < least) {
      least = cost
      best = i
    }
  }
  r.input = { ...r.input, intake: true }
  if (best < 0) {
    travel(m, r, gu, gv, face)
    if (Math.hypot(gu - u, gv - v) < 0.4) mind.think = 0
    return
  }
  const [bu, bv] = own(r.alliance, m.px[best], m.py[best])
  let aim = Math.atan2(bv - v, bu - u)
  const move = aim
  if (design.intake.sides === 'both' && Math.abs(wrap(turned(r.alliance, aim) - r.heading)) > Math.PI / 2) aim += Math.PI
  const off = Math.abs(wrap(turned(r.alliance, aim) - r.heading))
  // No faster than the intake can keep up with, and slowly while still turning toward it.
  const pace = line > 2 ? clamp((design.intake.perSecond / line) * 1.25, 0.9, design.speed) / design.speed : 1
  travel(m, r, clamp(bu + Math.cos(move) * 0.5, 0.5, LIMIT + 0.4), clamp(bv + Math.sin(move) * 0.5, 0.5, W - 0.5), aim, Math.min(pace, off > 0.9 ? 0.2 : off > 0.4 ? 0.55 : 1), true)
}

/**
 * Gets between the fullest robot on the other alliance and its way home,
 * while their hub is on or about to be. False when there's nothing to do.
 * mind.pushed counts the seconds spent in contact: like a careful driver, it
 * backs off before 3 seconds, then waits before going back in.
 */
function defend(m: Match, r: Robot, dt: number): boolean {
  const { mind } = r
  const them: Alliance = r.alliance ? 0 : 1
  if (mind.pushed < 0) mind.pushed = Math.min(0, mind.pushed + dt)
  if (mind.pushed < -1) {
    // Backing off: straight away from the nearest robot on the other alliance, toward the middle.
    let close: Robot | null = null
    for (const o of m.robots) if (o.alliance !== r.alliance && (!close || Math.hypot(o.x - r.x, o.y - r.y) < Math.hypot(close.x - r.x, close.y - r.y))) close = o
    if (close && Math.hypot(close.x - r.x, close.y - r.y) < 2) {
      const [cu, cv] = own(r.alliance, close.x, close.y)
      const [u, v] = place(r)
      const away = Math.atan2(v - cv, u - cu)
      go(r, clamp(u + Math.cos(away), FAR, LIMIT), clamp(v + Math.sin(away) + (v < W / 2 ? 0.5 : -0.5), 0.6, W - 0.6), 0)
      return true
    }
  }
  let target: Robot | null = null
  if (hubOn(m, them) || hubOn(m, them, 3)) {
    for (const o of m.robots) {
      if (o.alliance === r.alliance || o.climbed > 0 || o.held < 5) continue
      const [ou] = own(r.alliance, o.x, o.y)
      if (ou > HUB_U + 0.8 && ou < LIMIT + 0.6 && (!target || o.held > target.held)) target = o
    }
  }
  if (!target || mind.pushed < 0) {
    if (mind.pushed > 0) mind.pushed = 0
    return false
  }
  const [tu, tv] = own(r.alliance, target.x, target.y)
  const near = Math.hypot(target.x - r.x, target.y - r.y) < 1.15
  mind.pushed = near ? mind.pushed + dt : Math.max(0.01, mind.pushed - dt)
  if (mind.pushed > 2.5) {
    mind.pushed = -3
    return false
  }
  // Ahead of them, on the line they're driving.
  const [vu, vv] = r.alliance ? [-target.vx, -target.vy] : [target.vx, target.vy]
  travel(m, r, clamp(tu + 0.8 + Math.max(0, vu) * 0.25, FAR, LIMIT), clamp(tv + vv * 0.35, 0.6, W - 0.6), Math.PI, 1, true)
  return true
}
