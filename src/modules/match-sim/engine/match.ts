/**
 * A match: robots, game pieces, a clock and a score, moved forward a small
 * step at a time. It knows nothing about any one year's game: that comes
 * from the game pack (pack.ts). It doesn't draw anything either, so the same
 * code runs on the match server and in the browser.
 */
import { FIXED, hit, overlap } from './contact.ts'
import { frameFuel, heightWith, needsFront, type Design } from './design.ts'
import { FULL_VOLTS, PIECE_MASS, ground, inertiaOf, massOf, pushWheels, wheelSpots } from './drivetrain.ts'
import type { Alliance, GamePack, Shot } from './pack.ts'
import { G, INCH, STEP, clamp, wrap } from './units.ts'

export { INCH, STEP, clamp, wrap }
const DRAG = 0.023
/** Robots move in shorter steps than everything else, so that pushing one that's holding still works out right. */
const MOVES = 3
/** Bumpers stick out this far from the frame. */
export const BUMPER = 3.3 * INCH
/** How high the shooter lets go, compared with the robot's height. */
const RELEASE = 0.92
/** The share of its speed a shooter wheel loses to each piece, and the speed it has to be back up to for the next. */
const SHOT_COST = 0.03
const SHOT_READY = 0.97
const DEGREE = Math.PI / 180

/** What a driver is asking for. x and y are along the field, -1 to 1. */
export interface Input {
  x: number
  y: number
  turn: number
  intake: boolean
  shoot: boolean
  climb: boolean
}
/** What the robot tells its driver. They travel to players as numbers, so add new ones at the end. */
export const NOTES = [
  '',
  "This robot can't climb",
  'Drive up to your tower to climb',
  'Too tall for the trench. Use the bump',
  "This robot can't cross the bump. Use the trench",
  'Out of fuel',
  'Nothing to shoot at from here',
  'Too close. Back up a little',
  'Too far. Move closer',
  'Your hub is off, so these score nothing',
  'Speeding up the shooter',
  'Stop to shoot',
  "The turret can't turn that far. Turn the robot",
  'Too tall for the trench with the hopper up. Use the bump',
] as const
export type Note = (typeof NOTES)[number]

export const NO_INPUT: Input = { x: 0, y: 0, turn: 0, intake: false, shoot: false, climb: false }

/** What a bot driver is thinking. Places are measured from its alliance's own wall. */
export interface Mind {
  job: 'collect' | 'score' | 'feed' | 'climb'
  /** Where it's headed, so partners can go somewhere else. */
  goal: [number, number] | null
  /** Seconds until it thinks again. */
  think: number
  /** The way through it picked, while it crosses its hub's line. */
  lane: number | null
  /** Seconds it has been stuck, and what it does to get free. */
  stuck: number
  dodge: number
  dodgeX: number
  dodgeY: number
  /** Seconds spent pushing on an opponent. Below 0 it's backing off. */
  pushed: number
  /** Seconds since it last picked anything up while trying to, and a place it has given up on for now. */
  dry: number
  sour: { u: number; v: number; until: number } | null
}

export interface Robot {
  design: Design
  alliance: Alliance
  /** 0, 1 or 2: which of the alliance's starting spots. */
  spot: number
  driver: string
  bot: boolean
  input: Input
  x: number
  y: number
  z: number
  heading: number
  vx: number
  vy: number
  /** Going up or down, like off the top of a bump. */
  vz: number
  spin: number
  /** The speed its driver is asking the wheels for. */
  want: { vx: number; vy: number; spin: number }
  /** Where the wheels are, and the way each one faces. See drivetrain.ts. */
  wheels: [number, number][]
  steer: number[]
  /** The battery, right now. */
  volts: number
  /** Half the size, bumpers included. */
  hl: number
  hw: number
  /** 0 in, 1 out. */
  intake: number
  turret: number
  held: number
  /** 0 on the floor, 1 all the way up at the design's level. */
  climbed: number
  scored: number
  /** Why it isn't doing what the driver asked, or ''. */
  note: Note
  firing: boolean
  /** How far up to speed the shooter is, 0 to 1. */
  spun: number
  intakeReady: number
  shotReady: number
  /** Notes the bot driver keeps for itself. */
  mind: Mind
}

/** Where a piece is. */
export const FREE = 0
/** Off the field: in a robot, or being handed back by the game. */
export const AWAY = 1

export class Match {
  pack: GamePack
  robots: Robot[] = []
  /** Where each piece is, how fast it's going, and whether it's on the field. */
  px: Float32Array
  py: Float32Array
  pz: Float32Array
  vx: Float32Array
  vy: Float32Array
  vz: Float32Array
  state: Uint8Array
  /** For the game pack to use, like when a scored piece comes back. */
  timer: Float32Array
  owner: Int8Array
  /** Pieces no robot is holding and that aren't on the field. */
  spare: number[] = []
  /** Seconds since the match started, which phase it's in, and the seconds into that phase. */
  time = 0
  phase = 0
  phaseTime = 0
  over = false
  score = [{ pieces: 0, climb: 0, auto: 0 }, { pieces: 0, climb: 0, auto: 0 }]
  /** For the game pack to keep its own state in. */
  game: Record<string, number> = {}
  random: () => number
  private head: Int16Array
  private next: Int16Array
  private gx: number
  private gy: number
  private cell: number
  private asleep: Uint8Array
  private grace: Float32Array

  constructor(pack: GamePack, robots: { design: Design; alliance: Alliance; spot: number; driver: string; bot: boolean }[], random: () => number = Math.random) {
    this.pack = pack
    this.random = random
    const n = pack.pieceCount
    this.px = new Float32Array(n)
    this.py = new Float32Array(n)
    this.pz = new Float32Array(n)
    this.vx = new Float32Array(n)
    this.vy = new Float32Array(n)
    this.vz = new Float32Array(n)
    this.state = new Uint8Array(n)
    this.timer = new Float32Array(n)
    this.owner = new Int8Array(n).fill(-1)
    this.asleep = new Uint8Array(n)
    this.grace = new Float32Array(n)
    this.cell = pack.pieceRadius * 2.14
    this.gx = Math.ceil(pack.length / this.cell) + 1
    this.gy = Math.ceil(pack.width / this.cell) + 1
    this.head = new Int16Array(this.gx * this.gy)
    this.next = new Int16Array(n)
    this.robots = robots.map((r) => makeRobot(r))
    pack.setup(this)
  }

  between(lo: number, hi: number): number {
    return lo + this.random() * (hi - lo)
  }

  total(alliance: Alliance): number {
    const s = this.score[alliance]
    return s.pieces + s.climb
  }

  /** Puts a piece on the field, at rest unless given a speed. */
  place(i: number, x: number, y: number, z: number, vx = 0, vy = 0, vz = 0) {
    this.px[i] = x
    this.py[i] = y
    this.pz[i] = z
    this.vx[i] = vx
    this.vy[i] = vy
    this.vz[i] = vz
    this.state[i] = FREE
    this.asleep[i] = 0
    this.grace[i] = 0
  }

  /** Takes a piece off the field. */
  remove(i: number) {
    this.state[i] = AWAY
    this.pz[i] = -1
  }

  step() {
    const dt = STEP
    this.time += dt
    if (!this.over) {
      this.phaseTime += dt
      if (this.phaseTime >= this.pack.phases[this.phase].seconds) {
        if (this.phase === this.pack.phases.length - 1) this.over = true
        else {
          this.phase++
          this.phaseTime = 0
        }
      }
    }
    const phase = this.pack.phases[this.phase].id
    for (const r of this.robots) {
      if (this.over || phase === 'pause') r.input = NO_INPUT
      else if (r.bot) this.pack.bot(this, r, dt)
      this.control(r, dt)
    }
    for (let k = 0; k < MOVES; k++) {
      for (const r of this.robots) this.drive(r, dt / MOVES)
      this.bumpRobots()
    }
    for (const r of this.robots) this.handle(r, dt)
    this.pack.step(this, dt)
    this.movePieces(dt)
    for (const a of [0, 1] as const) {
      this.score[a].climb = this.robots.reduce((sum, r) => (r.alliance === a ? sum + this.pack.climbPoints(climbLevel(r)) : sum), 0)
    }
  }

  /** Moves one robot on by a step, as if nothing else were on the field. The page uses it to show your own robot without waiting for the server. */
  predict(r: Robot) {
    this.control(r, STEP)
    for (let k = 0; k < MOVES; k++) this.drive(r, STEP / MOVES)
  }

  /** Works out how fast the robot should be going, from its driver's input. */
  private control(r: Robot, dt: number) {
    const input = r.input
    r.note = ''
    // Climbing: hold to go up, let go and drive to come down.
    const spot = this.pack.climb(r)
    if (input.climb && !this.over) {
      if (r.design.climb.level === 0) r.note = "This robot can't climb"
      else if (!spot) r.note = 'Drive up to your tower to climb'
      else r.climbed = Math.min(1, r.climbed + dt / r.design.climb.seconds)
    } else if (r.climbed > 0 && !this.over && Math.hypot(input.x, input.y) > 0.3) r.climbed = Math.max(0, r.climbed - (2 * dt) / r.design.climb.seconds)
    if (r.climbed > 0) {
      r.vx = r.vy = r.vz = r.spin = 0
      if (spot) {
        const k = Math.min(1, dt * 4)
        r.x += (spot.x - r.x) * k
        r.y += (spot.y - r.y) * k
        r.heading = wrap(r.heading + wrap(spot.heading - r.heading) * k)
      }
      return
    }
    const n = Math.max(1, Math.hypot(input.x, input.y))
    r.want.vx = (input.x / n) * r.design.speed
    r.want.vy = (input.y / n) * r.design.speed
    const fastest = r.design.turnSpeed * DEGREE
    let turn = clamp(input.turn, -1, 1) * fastest
    // Holding shoot turns a fixed shooter toward its target.
    if (input.shoot && r.design.shooter.kind === 'fixed') {
      const shot = this.solve(r)
      if (shot) turn = clamp(wrap(shot.heading - r.heading - (r.design.shooter.faces === 'back' ? Math.PI : 0)) * 10, -1.27 * fastest, 1.27 * fastest)
    }
    r.want.spin = turn
  }

  /** Pushes the robot with its wheels, moves it, and stops it at walls and field parts. */
  private drive(r: Robot, dt: number) {
    if (r.climbed > 0) {
      r.z += (r.climbed * climbHeight(r.design.climb.level) - r.z) * Math.min(1, dt * 8)
      return
    }
    const under = ground(this.pack, r)
    const touching = r.z < under.height + 0.005
    pushWheels(r, dt, touching)
    if (touching) {
      // On a slope, some of its weight pulls it back down.
      r.vx -= G * under.upX * dt
      r.vy -= G * under.upY * dt
    }
    r.x += r.vx * dt
    r.y += r.vy * dt
    r.heading = wrap(r.heading + r.spin * dt)
    const tall = heightWith(r.design, r.held) * INCH
    for (const s of this.pack.solids) {
      if (!s.robots || s.z0 >= tall) continue
      if (!this.block(r, s.x0, s.x1, s.y0, s.y1)) continue
      if (s.z0 > 0 && Math.hypot(r.input.x, r.input.y) > 0.4) r.note = r.design.height * INCH <= s.z0 ? 'Too tall for the trench with the hopper up. Use the bump' : 'Too tall for the trench. Use the bump'
    }
    // The walls are blocks too, thick enough that nothing gets through.
    const { length: L, width: W } = this.pack
    this.block(r, -2, 0, -W, 2 * W)
    this.block(r, L, L + 2, -W, 2 * W)
    this.block(r, -L, 2 * L, -2, 0)
    this.block(r, -L, 2 * L, W, W + 2)
    const floor = this.pack.floor(r.x, r.y)
    if (floor > 0.02 && !r.design.bump) {
      // Can't climb the bump: slide back down it.
      const e = 0.02
      const gx = this.pack.floor(r.x + e, r.y) - this.pack.floor(r.x - e, r.y)
      const down = gx > 0 ? -1 : 1
      r.x += down * 1.2 * dt
      if (r.vx * down < 0) r.vx = 0
      r.note = "This robot can't cross the bump. Use the trench"
    }
    // Up the slope with the floor, or off the top of it and back down.
    const now = ground(this.pack, r)
    r.vz -= G * dt
    r.z += r.vz * dt
    if (r.z <= now.height) {
      r.z = now.height
      r.vz = Math.max(r.vz, now.upX * r.vx + now.upY * r.vy)
    }
  }

  /** Stops the robot at something that can't move. True if they touched. */
  private block(r: Robot, x0: number, x1: number, y0: number, y1: number): boolean {
    const reach = r.hl + r.hw
    if (r.x < x0 - reach || r.x > x1 + reach || r.y < y0 - reach || r.y > y1 + reach) return false
    const block = { x: (x0 + x1) / 2, y: (y0 + y1) / 2, hl: (x1 - x0) / 2, hw: (y1 - y0) / 2, heading: 0, vx: 0, vy: 0, spin: 0 }
    const push = overlap(r, block)
    if (!push) return false
    r.x += push.x * push.d
    r.y += push.y * push.d
    hit(r, { mass: massOf(r), inertia: inertiaOf(r) }, block, FIXED, push)
    return true
  }

  /** What the robot would shoot at, which way to face, and how hard to throw. */
  solve(r: Robot): (Shot & { heading: number; distance: number; speed: number; lift: number }) | null {
    const shot = this.pack.aim(this, r)
    if (!shot) return null
    const z0 = r.design.height * INCH * RELEASE
    let tx = shot.x
    let ty = shot.y
    let arc = throwAt(1, z0, shot.z)
    let distance = 1
    // Lead the target when the robot is moving.
    for (let k = 0; k < 3; k++) {
      distance = Math.hypot(tx - r.x, ty - r.y)
      arc = throwAt(distance, z0, shot.z)
      tx = shot.x - r.vx * arc.time
      ty = shot.y - r.vy * arc.time
    }
    return { ...shot, heading: Math.atan2(ty - r.y, tx - r.x), distance: Math.hypot(shot.x - r.x, shot.y - r.y), speed: arc.speed, lift: arc.lift }
  }

  /** The robot's mechanisms: intake, turret and shooter. */
  handle(r: Robot, dt: number) {
    // A hopper that slides out stays out until the fuel fits without it.
    const want = (r.input.intake || needsFront(r.design, r.held)) && r.climbed === 0 ? 1 : 0
    const slide = dt / r.design.intake.deploy
    r.intake += clamp(want - r.intake, -slide, slide)
    r.intakeReady = Math.min(4, r.intakeReady + r.design.intake.perSecond * dt)
    r.shotReady = Math.min(1, r.shotReady + r.design.shooter.perSecond * dt)
    const shot = this.solve(r)
    const back = r.design.shooter.faces === 'back' ? Math.PI : 0
    const turret = r.design.shooter.kind === 'turret'
    let reaches = true
    if (turret && shot) {
      // Angles from the middle of the turret's range.
      const now = wrap(r.turret - back)
      const goal = wrap(shot.heading - r.heading - back)
      const most = r.design.shooter.turretSpeed * DEGREE * dt
      const half = (r.design.shooter.turretRange * DEGREE) / 2
      if (r.design.shooter.turretRange >= 360) r.turret = wrap(r.turret + clamp(wrap(goal - now), -most, most))
      else {
        // It can't spin past its stops, so it may have to go the long way round.
        r.turret = wrap(back + now + clamp(clamp(goal, -half, half) - now, -most, most))
        reaches = Math.abs(goal) <= half + 0.03
      }
    }
    const { spinUp } = r.design.shooter
    const spinning = r.input.shoot && r.held > 0 && r.climbed === 0
    // Quick at first and slower near the top, so it gets back from each shot slower than it started.
    r.spun = spinUp === 0 ? 1 : clamp(r.spun + ((spinning ? (1.15 - r.spun) * 2.04 : -0.5) * dt) / spinUp, 0, 1)
    r.firing = false
    if (!r.input.shoot || this.over || r.climbed > 0) return
    if (r.held === 0) {
      if (!r.note) r.note = 'Out of fuel'
      return
    }
    if (!shot) {
      r.note = 'Nothing to shoot at from here'
      return
    }
    if (shot.scores && shot.distance < r.design.shooter.minRange) r.note = 'Too close. Back up a little'
    else if (shot.distance > r.design.shooter.maxRange && shot.scores) r.note = 'Too far. Move closer'
    else {
      if (shot.scores && !this.pack.status(this, r.alliance).live) r.note = 'Your hub is off, so these score nothing'
      if (!reaches) {
        r.note = "The turret can't turn that far. Turn the robot"
        return
      }
      if (!r.design.shooter.moving && Math.hypot(r.vx, r.vy) > 0.3) {
        r.note = 'Stop to shoot'
        return
      }
      const facing = turret ? r.heading + r.turret : r.heading + back
      const error = Math.abs(wrap(shot.heading - facing))
      if (error > (shot.scores ? 0.05 + 0.06 / Math.max(1, shot.distance) : 0.15) || r.z > 0.03) return
      if (r.spun < SHOT_READY - SHOT_COST - 0.001) {
        r.note = 'Speeding up the shooter'
        return
      }
      r.firing = true
      while (r.shotReady >= 1 && r.held > 0 && r.spun >= SHOT_READY) {
        r.shotReady -= 1
        this.shoot(r, shot, facing)
        // Each piece slows the wheel. One that's slow to recover can't shoot as fast as it feeds.
        if (spinUp > 0) r.spun -= SHOT_COST
      }
    }
  }

  private shoot(r: Robot, shot: NonNullable<ReturnType<Match['solve']>>, facing: number) {
    const i = this.spare.pop()
    if (i === undefined) return
    r.held--
    const wide = r.design.shooter.kind === 'fixed' ? (r.design.intake.width * INCH) / 2 - this.pack.pieceRadius : 0
    // Two turrets sit side by side and take turns.
    const two = r.design.shooter.kind === 'turret' && r.design.shooter.turrets === 2 ? (r.held % 2 ? 0.16 : -0.16) : 0
    const off = two + this.between(-1, 1) * Math.max(0, Math.min(wide, 0.25))
    const wobble = () => ((this.between(-1, 1) + this.between(-1, 1)) / 2) * r.design.shooter.spread * (Math.PI / 180) * 1.6
    const heading = facing + wobble()
    const lift = shot.lift + wobble() * 0.6
    // A wheel that hasn't quite recovered throws a little short.
    const fade = r.design.shooter.spinUp > 0 ? Math.min(1, r.spun + (1 - SHOT_READY) / 2) : 1
    // Beyond its range a pass still goes, just not as far.
    const speed = Math.min(shot.speed, throwAt(r.design.shooter.maxRange, 0.5, 0.1).speed * (shot.scores ? 2 : 1)) * (1 + wobble() * 0.6) * fade
    this.place(
      i,
      r.x - Math.sin(facing) * off,
      r.y + Math.cos(facing) * off,
      r.z + r.design.height * INCH * RELEASE,
      Math.cos(heading) * Math.cos(lift) * speed + r.vx,
      Math.sin(heading) * Math.cos(lift) * speed + r.vy,
      Math.sin(lift) * speed,
    )
    this.owner[i] = this.robots.indexOf(r)
    this.grace[i] = 0.5
  }

  /** Robots push each other apart, and trade speed and spin. The heavier one moves less. */
  private bumpRobots() {
    for (let a = 0; a < this.robots.length; a++) {
      for (let b = a + 1; b < this.robots.length; b++) {
        const p = this.robots[a]
        const o = this.robots[b]
        if (Math.hypot(p.x - o.x, p.y - o.y) > 1.6) continue
        const push = overlap(p, o)
        if (!push) continue
        // A robot on the tower holds on.
        const wp = p.climbed > 0 ? FIXED : { mass: massOf(p), inertia: inertiaOf(p) }
        const wo = o.climbed > 0 ? FIXED : { mass: massOf(o), inertia: inertiaOf(o) }
        const share = p.climbed > 0 ? 0 : o.climbed > 0 ? 1 : wo.mass / (wp.mass + wo.mass)
        p.x += push.x * push.d * share
        p.y += push.y * push.d * share
        o.x -= push.x * push.d * (1 - share)
        o.y -= push.y * push.d * (1 - share)
        if (share > 0 || o.climbed === 0) hit(p, wp, o, wo, push)
      }
    }
  }

  private movePieces(dt: number) {
    const { px, py, pz, vx, vy, vz, state, asleep, pack } = this
    const R = pack.pieceRadius
    const n = pack.pieceCount
    this.head.fill(-1)
    for (let i = 0; i < n; i++) {
      if (state[i] !== FREE) continue
      if (this.grace[i] > 0) this.grace[i] -= dt
      if (!asleep[i]) {
        const drag = 1 - DRAG * Math.hypot(vx[i], vy[i], vz[i]) * dt
        vx[i] *= drag
        vy[i] *= drag
        vz[i] = vz[i] * drag - G * dt
        // Fast pieces move in short hops, so they can't skip through a wall or past the goal's rim.
        const hops = Math.min(6, Math.ceil((Math.hypot(vx[i], vy[i], vz[i]) * dt) / R))
        let done = false
        for (let h = 0; h < hops && !done; h++) {
          const before = pz[i]
          px[i] += (vx[i] * dt) / hops
          py[i] += (vy[i] * dt) / hops
          pz[i] += (vz[i] * dt) / hops
          done = pack.piece(this, i, before)
          if (!done && h < hops - 1) for (const s of pack.solids) if (s.pieces) this.pieceHitsBox(i, s.x0, s.x1, s.y0, s.y1, s.z0, s.z1)
        }
        if (done) continue
        const floor = pack.floor(px[i], py[i])
        if (pz[i] < floor + R) {
          pz[i] = floor + R
          vz[i] = vz[i] < -0.6 ? -vz[i] * 0.42 : 0
          if (floor > 0) vx[i] += (pack.floor(px[i] + 0.02, py[i]) > floor ? -1 : 1) * 2.3 * dt
          const speed = Math.hypot(vx[i], vy[i])
          if (speed > 0) {
            const slow = Math.max(0, speed - 0.75 * dt) / speed
            vx[i] *= slow
            vy[i] *= slow
          }
          if (floor === 0 && speed < 0.02 && vz[i] === 0) asleep[i] = 1
        }
        if (px[i] < R) {
          px[i] = R
          vx[i] = Math.abs(vx[i]) * 0.4
        } else if (px[i] > pack.length - R) {
          px[i] = pack.length - R
          vx[i] = -Math.abs(vx[i]) * 0.4
        }
        if (py[i] < R) {
          py[i] = R
          vy[i] = Math.abs(vy[i]) * 0.4
        } else if (py[i] > pack.width - R) {
          py[i] = pack.width - R
          vy[i] = -Math.abs(vy[i]) * 0.4
        }
        for (const s of pack.solids) if (s.pieces) this.pieceHitsBox(i, s.x0, s.x1, s.y0, s.y1, s.z0, s.z1)
      }
      if (this.grace[i] <= 0) for (const r of this.robots) if (this.pieceMeetsRobot(i, r)) break
      if (state[i] !== FREE) continue
      const c = clamp(Math.floor(px[i] / this.cell), 0, this.gx - 1) + this.gx * clamp(Math.floor(py[i] / this.cell), 0, this.gy - 1)
      this.next[i] = this.head[c]
      this.head[c] = i
    }
    this.piecesHitPieces()
  }

  private piecesHitPieces() {
    const { px, py, pz, vx, vy, vz, asleep, head, next, gx, gy } = this
    const D = this.pack.pieceRadius * 2
    for (let cy = 0; cy < gy; cy++) {
      for (let cx = 0; cx < gx; cx++) {
        for (let i = head[cx + gx * cy]; i >= 0; i = next[i]) {
          for (let q = 0; q < 5; q++) {
            const nx = cx + [0, 1, -1, 0, 1][q]
            const ny = cy + [0, 0, 1, 1, 1][q]
            if (nx < 0 || nx >= gx || ny >= gy) continue
            for (let j = q ? head[nx + gx * ny] : next[i]; j >= 0; j = next[j]) {
              if (asleep[i] && asleep[j]) continue
              let dx = px[j] - px[i]
              let dy = py[j] - py[i]
              let dz = pz[j] - pz[i]
              let d = dx * dx + dy * dy + dz * dz
              if (d >= D * D || d < 1e-9) continue
              d = Math.sqrt(d)
              dx /= d
              dy /= d
              dz /= d
              const push = (D - d) * 0.4
              px[i] -= dx * push
              py[i] -= dy * push
              pz[i] -= dz * push
              px[j] += dx * push
              py[j] += dy * push
              pz[j] += dz * push
              const v = (vx[j] - vx[i]) * dx + (vy[j] - vy[i]) * dy + (vz[j] - vz[i]) * dz
              if (v < 0) {
                const e = 0.68 * v
                vx[i] += e * dx
                vy[i] += e * dy
                vz[i] += e * dz
                vx[j] -= e * dx
                vy[j] -= e * dy
                vz[j] -= e * dz
              }
              if (v < -0.03 || push > 0.002) asleep[i] = asleep[j] = 0
            }
          }
        }
      }
    }
  }

  private pieceHitsBox(i: number, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) {
    const { px, py, pz, vx, vy, vz } = this
    const R = this.pack.pieceRadius
    if (px[i] < x0 - R || px[i] > x1 + R || py[i] < y0 - R || py[i] > y1 + R || pz[i] > z1 + R || pz[i] < z0 - R) return
    const push = pushOut(px[i], py[i], pz[i], R, x0, x1, y0, y1, z0, z1)
    if (!push) return
    const [dx, dy, dz, m] = push
    px[i] += dx * m
    py[i] += dy * m
    pz[i] += dz * m
    const v = vx[i] * dx + vy[i] * dy + vz[i] * dz
    if (v >= 0) return
    vx[i] -= 1.4 * v * dx
    vy[i] -= 1.4 * v * dy
    vz[i] -= 1.4 * v * dz
  }

  /** Whether there's room for one more: a hopper can't go up under a roof. */
  private hasRoom(r: Robot): boolean {
    if (r.design.expands === 0 || r.held !== frameFuel({ ...r.design, expands: 0 })) return true
    const tall = (r.design.height + r.design.expands) * INCH
    const reach = Math.max(r.hl, r.hw) + 0.1
    return !this.pack.solids.some((s) => s.robots && s.z0 > 0 && s.z0 < tall && r.x > s.x0 - reach && r.x < s.x1 + reach && r.y > s.y0 - reach && r.y < s.y1 + reach)
  }

  /** Picks the piece up, or knocks it away. True if it was picked up. */
  private pieceMeetsRobot(i: number, r: Robot): boolean {
    const wx = this.px[i] - r.x
    const wy = this.py[i] - r.y
    if (wx * wx + wy * wy > 1.1) return false
    const R = this.pack.pieceRadius
    const c = Math.cos(r.heading)
    const s = Math.sin(r.heading)
    let lx = wx * c + wy * s
    let ly = -wx * s + wy * c
    const lz = this.pz[i] - r.z
    const { intake } = r.design
    const reach = intake.reach * INCH
    if (r.intake > 0.7 && lz < 0.3 && Math.abs(ly) < (intake.width * INCH) / 2) {
      const out = intake.sides === 'both' ? Math.abs(lx) : lx
      if (out > r.hl - 0.06 && out < r.hl + reach + R && r.held < r.design.capacity && r.intakeReady >= 1 && this.hasRoom(r)) {
        r.intakeReady -= 1
        r.held++
        this.remove(i)
        this.spare.push(i)
        return true
      }
    }
    const push = pushOut(lx, ly, lz, R, -r.hl, r.hl, -r.hw, r.hw, 0.04, r.design.height * INCH)
    if (!push) return false
    const [dx, dy, dz, depth] = push
    const m = Math.min(depth, 0.05)
    lx += dx * m
    ly += dy * m
    this.px[i] = r.x + lx * c - ly * s
    this.py[i] = r.y + lx * s + ly * c
    this.pz[i] += dz * m
    this.asleep[i] = 0
    const nx = dx * c - dy * s
    const ny = dx * s + dy * c
    const v = (this.vx[i] - r.vx + r.spin * (this.py[i] - r.y)) * nx + (this.vy[i] - r.vy - r.spin * (this.px[i] - r.x)) * ny + this.vz[i] * dz
    if (v < 0) {
      this.vx[i] -= 1.35 * v * nx
      this.vy[i] -= 1.35 * v * ny
      this.vz[i] -= 1.35 * v * dz
      // It pushes back. One is nothing, but a pile of them slows a robot down.
      if (r.climbed === 0) {
        const push = 1.35 * v * PIECE_MASS
        r.vx += (push * nx) / massOf(r)
        r.vy += (push * ny) / massOf(r)
        r.spin += (push * ((this.px[i] - r.x) * ny - (this.py[i] - r.y) * nx)) / inertiaOf(r)
      }
    }
    return false
  }
}

export function makeRobot(r: { design: Design; alliance: Alliance; spot: number; driver: string; bot: boolean }): Robot {
  return {
    ...r,
    input: NO_INPUT,
    x: 0, y: 0, z: 0, heading: 0, vx: 0, vy: 0, vz: 0, spin: 0,
    want: { vx: 0, vy: 0, spin: 0 }, wheels: wheelSpots(r.design), steer: [0, 0, 0, 0], volts: FULL_VOLTS,
    hl: (r.design.length * INCH) / 2 + BUMPER,
    hw: (r.design.width * INCH) / 2 + BUMPER,
    intake: 0, turret: r.design.shooter.faces === 'back' ? Math.PI : 0, held: 0, climbed: 0, scored: 0, note: '', firing: false, spun: 0, intakeReady: 0, shotReady: 0,
    mind: { job: 'score', goal: null, think: 0, lane: null, stuck: 0, dodge: 0, dodgeX: 0, dodgeY: 0, pushed: 0, dry: 0, sour: null },
  }
}

/** The tower level the robot is on right now. */
export function climbLevel(r: Robot): number {
  return Math.floor(r.climbed * r.design.climb.level + 1e-6)
}

/** How far off the floor a robot is at each level. */
const climbHeight = (level: number) => [0, 0.15, 0.6, 1.1][level] ?? 0

/** The shortest push that moves a ball out of a box: direction and distance, or null if they don't touch. */
function pushOut(x: number, y: number, z: number, R: number, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): [number, number, number, number] | null {
  let dx = x - clamp(x, x0, x1)
  let dy = y - clamp(y, y0, y1)
  let dz = z - clamp(z, z0, z1)
  let d = dx * dx + dy * dy + dz * dz
  if (d >= R * R) return null
  if (d > 1e-9) {
    d = Math.sqrt(d)
    return [dx / d, dy / d, dz / d, R - d]
  }
  // Its centre is inside: leave by the nearest side, or the top.
  const ways = [x - x0, x1 - x, y - y0, y1 - y, z1 - z]
  const k = ways.indexOf(Math.min(...ways))
  dx = [-1, 1, 0, 0, 0][k]
  dy = [0, 0, -1, 1, 0][k]
  dz = k === 4 ? 1 : 0
  return [dx, dy, dz, ways[k] + R]
}

const arcs = new Map<string, { speed: number; lift: number; time: number }>()

/**
 * How hard to throw a piece, and how steeply, so it drops onto a target this
 * far away. Close shots go steeply, so they come down into the goal. Found
 * by trying speeds, with air drag, and remembered so it's only worked out once.
 */
export function throwAt(distance: number, from: number, to: number): { speed: number; lift: number; time: number } {
  const d = Math.round(clamp(distance, 0.4, 14) * 20) / 20
  const key = `${d}|${from.toFixed(2)}|${to.toFixed(2)}`
  const known = arcs.get(key)
  if (known) return known
  const lift = (to < 0.5 ? 48 : clamp(76 - (d - 1) * 5, 56, 76)) * (Math.PI / 180)
  let lo = 1
  let hi = 25
  let time = 0
  for (let k = 0; k < 24; k++) {
    const speed = (lo + hi) / 2
    let a = speed * Math.cos(lift)
    let b = speed * Math.sin(lift)
    let x = 0
    let z = from
    time = 0
    while (x < d && z > -3) {
      const drag = 1 - DRAG * Math.hypot(a, b) * STEP
      a *= drag
      b = b * drag - G * STEP
      x += a * STEP
      z += b * STEP
      time += STEP
    }
    if (x >= d && z > to) hi = speed
    else lo = speed
  }
  const arc = { speed: hi, lift, time }
  if (arcs.size > 20000) arcs.clear()
  arcs.set(key, arc)
  return arc
}
