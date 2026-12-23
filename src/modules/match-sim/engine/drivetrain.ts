/**
 * How a swerve drive really pushes a robot around: four wheels that have to
 * turn before they can push that way, motors that fade as they speed up,
 * tires that slip, and a battery that sags.
 *
 * Each step, every wheel works out the push it wants, gets as much of it as
 * its motor and its grip allow, and the robot moves by what the four add up to.
 *
 * Where the numbers come from is in the module's README, under Credits.
 */
import type { Design } from './design.ts'
import type { Robot } from './match.ts'
import type { GamePack } from './pack.ts'
import { G, INCH, POUND, clamp, wrap } from './units.ts'

/** A Kraken X60 drive motor at 12 volts: turning force (newton metres) and amps when held still, and top speed with nothing to push (radians a second). */
const STALL_TORQUE = 7.09
const STALL_AMPS = 366
const FREE_SPEED = (6000 * 2 * Math.PI) / 60
/** Teams gear for a bit more speed than the robot really reaches. */
const HEADROOM = 1.06
/** How hard a wheel can push on carpet, compared with the weight on it. */
export const GRIP = 1.2
/** How fast a wheel can turn to face a new way, in radians a second. */
const STEER = 20
/** The battery with nothing running, and what it and its wires lose for each amp. */
export const FULL_VOLTS = 12.6
const BATTERY_OHMS = 0.02
/** The most each drive motor may take from the battery, which teams set so the robot's computer doesn't lose power (below 6.75 volts). */
const MOST_AMPS = 60
/** Amps for the electronics, for an intake that's running, and for a shooter speeding up or holding its speed. */
const AMPS = { always: 5, intake: 25, spinUp: 80, spinning: 25 }
/** Pounds: one piece, and the battery and bumpers, which the weight limit leaves out. */
const PIECE_WEIGHT = 0.47
const EXTRA_WEIGHT = 35
export const PIECE_MASS = PIECE_WEIGHT * POUND

const emptyMass = (d: Design) => (d.weight + EXTRA_WEIGHT) * POUND
/** Everything it's carrying included, in kilograms. */
export const massOf = (r: Robot) => emptyMass(r.design) + r.held * PIECE_MASS
/** How hard it is to spin: the same as a solid block its size. */
export const inertiaOf = (r: Robot) => (massOf(r) * (r.hl * r.hl + r.hw * r.hw)) / 3

/** Where the wheels touch the floor, forward and left of the robot's middle: back right, back left, front right, front left. */
export function wheelSpots(d: Pick<Design, 'length' | 'width'>): [number, number][] {
  const x = (d.length / 2 - 4) * INCH
  const y = (d.width / 2 - 4) * INCH
  return [[-x, -y], [-x, y], [x, -y], [x, y]]
}

/** The floor under the four wheels: its height at the robot's middle, how it leans the robot, and which way is up the slope. */
export function ground(pack: GamePack, r: Pick<Robot, 'x' | 'y' | 'heading' | 'wheels'>) {
  const c = Math.cos(r.heading)
  const s = Math.sin(r.heading)
  const under = r.wheels.map(([wx, wy]) => [r.x + wx * c - wy * s, r.y + wx * s + wy * c])
  const [br, bl, fr, fl] = under.map(([x, y]) => pack.floor(x, y))
  const height = (br + bl + fr + fl) / 4
  let upX = 0
  let upY = 0
  if (height > 0) {
    const e = 0.01
    for (const [x, y] of under) {
      upX += (pack.floor(x + e, y) - pack.floor(x - e, y)) / (8 * e)
      upY += (pack.floor(x, y + e) - pack.floor(x, y - e)) / (8 * e)
    }
  }
  const [wx, wy] = r.wheels[3]
  return { height, upX, upY, noseUp: Math.atan((fr + fl - br - bl) / (4 * wx)), leftUp: Math.atan((bl + fl - br - fr) / (4 * wy)) }
}

/** Turns the wheels toward where the robot wants to go, and pushes. In the air they turn, but can't push. */
export function pushWheels(r: Robot, dt: number, touching: boolean) {
  const { design, want, wheels } = r
  const mass = massOf(r)
  const c = Math.cos(r.heading)
  const s = Math.sin(r.heading)
  // Everything from here on is seen from the robot: x forward, y left.
  const wantX = want.vx * c + want.vy * s
  const wantY = -want.vx * s + want.vy * c
  const nowX = r.vx * c + r.vy * s
  const nowY = -r.vx * s + r.vy * c

  // Driving and turning at once can ask a wheel for more than its top speed. Then all four slow down together.
  const asked = wheels.map(([x, y]) => [wantX - want.spin * y, wantY + want.spin * x])
  const scale = Math.min(1, design.speed / Math.max(0.01, ...asked.map(([x, y]) => Math.hypot(x, y))))

  // How far each wheel's speed over the carpet is from what it should be, and the change of speed and spin that would fix it best.
  const speeds: number[] = []
  let fixX = 0
  let fixY = 0
  let fixSpin = 0
  let reach = 0
  wheels.forEach(([x, y], k) => {
    const speed = Math.hypot(...(asked[k] as [number, number])) * scale
    let roll = 0
    if (speed > 0.02) {
      let off = wrap(Math.atan2(asked[k][1], asked[k][0]) - r.steer[k])
      // Rolling backward is quicker than turning a wheel more than a quarter turn.
      const way = Math.abs(off) > Math.PI / 2 ? -1 : 1
      if (way < 0) off = wrap(off + Math.PI)
      const turn = clamp(off, -STEER * dt, STEER * dt)
      r.steer[k] = wrap(r.steer[k] + turn)
      // A wheel that isn't facing the right way yet holds back.
      roll = way * speed * Math.cos(off - turn)
    }
    const ex = roll * Math.cos(r.steer[k]) - (nowX - r.spin * y)
    const ey = roll * Math.sin(r.steer[k]) - (nowY + r.spin * x)
    speeds.push((nowX - r.spin * y) * Math.cos(r.steer[k]) + (nowY + r.spin * x) * Math.sin(r.steer[k]))
    fixX += ex / 4
    fixY += ey / 4
    fixSpin += x * ey - y * ex
    reach += x * x + y * y
  })
  const inertia = inertiaOf(r)
  const twist = (inertia * fixSpin) / (reach * reach)

  // What one wheel can do: the design's acceleration sets how hard its motor is allowed to push.
  const allowed = (design.accel * emptyMass(design)) / 4
  const topSpeed = design.speed * HEADROOM
  const stall = (STALL_TORQUE * FREE_SPEED) / topSpeed
  /** What a motor wastes as heat, in watts, at this push. */
  const heat = (push: number) => ((push / stall) ** 2 * STALL_AMPS * 12)
  const grip = touching ? (GRIP * mass * G) / 4 : 0
  let pushX = 0
  let pushY = 0
  let torque = 0
  let watts = 0
  wheels.forEach(([x, y], k) => {
    const cw = Math.cos(r.steer[k])
    const sw = Math.sin(r.steer[k])
    const fx = ((mass * fixX) / 4 - twist * y) / dt
    const fy = ((mass * fixY) / 4 + twist * x) / dt
    // The motor pushes along the wheel. Only grip stops it sliding sideways.
    let along = fx * cw + fy * sw
    let across = -fx * sw + fy * cw
    const speed = Math.abs(speeds[k])
    const driving = along * speeds[k] >= 0
    const most = Math.min(grip, driving ? Math.min(allowed, stall * Math.max(0, r.volts / 12 - speed / topSpeed), (MOST_AMPS * r.volts - heat(allowed)) / Math.max(0.1, speed)) : allowed)
    along = clamp(along, -most, most)
    // Pushing uses up grip. What's left holds the wheel in line.
    const left = Math.sqrt(grip * grip - along * along)
    across = clamp(across, -left, left)
    watts += (driving ? Math.abs(along) * speed : 0) + heat(along)
    const px = along * cw - across * sw
    const py = along * sw + across * cw
    pushX += px
    pushY += py
    torque += x * py - y * px
  })
  r.vx += ((pushX * c - pushY * s) / mass) * dt
  r.vy += ((pushX * s + pushY * c) / mass) * dt
  r.spin += (torque / inertia) * dt

  const shooter = r.input.shoot && r.held > 0 ? (r.spun < 0.9 ? AMPS.spinUp : AMPS.spinning) : 0
  const amps = watts / r.volts + AMPS.always + (r.input.intake ? AMPS.intake : 0) + shooter
  // Eased in, the way the voltage really recovers, which also keeps the sum above steady.
  r.volts += (Math.max(6, FULL_VOLTS - amps * BATTERY_OHMS) - r.volts) * 0.25
}
