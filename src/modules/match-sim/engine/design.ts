/**
 * A robot design: the numbers that decide how a robot plays, and how it looks.
 *
 * A 3D model can't tell the simulator how fast a robot picks up fuel or how
 * far it shoots, so a design is mostly numbers. Sizes are in inches and
 * weights in pounds, like the game manual. Everything here is plain data, so
 * a design can be saved, shared as text, or written by Claude.
 *
 * No browser or Node.js parts here: the page and the match server both use it.
 */
import { DYE_ROTOR } from './dye-rotor.ts'

export const ARCHETYPES = [
  'Turret shooter', 'Wide dumper', 'Fixed shooter', 'Shuttle', 'Climber',
  'Double turret', 'Long-range turret', 'Turret feeder', 'Low dumper', 'Expanding hopper',
  'Fast cycler', 'Defender', 'Home scorer', 'All-rounder', 'Simple shooter', 'Dye rotor',
] as const
export type Archetype = (typeof ARCHETYPES)[number]

/** What a bot does with the robot. A person can play it any way they like. */
export const ROLES = ['Score', 'Feed', 'Stay home', 'Defend'] as const
export type Role = (typeof ROLES)[number]
/** What each kind of robot usually does, for designs that don't say. */
const USUAL_ROLE: Partial<Record<Archetype, Role>> = { Shuttle: 'Feed', 'Turret feeder': 'Feed', 'Home scorer': 'Stay home', Defender: 'Defend' }

/** Which part of the robot a shape moves with. */
export const MOVES = ['frame', 'intake', 'turret', 'climber', 'rotor'] as const

/** One simple shape in a custom body. `at` is its centre: forward, left, up from the floor under the robot's centre. */
export interface Part {
  shape: 'box' | 'cylinder'
  at: [number, number, number]
  /** Box: length, width, height. Cylinder: diameter, diameter, length. */
  size: [number, number, number]
  /** Which way a cylinder points. */
  axis: 'x' | 'y' | 'z'
  /** Degrees it leans, nose down, like a sloped hood or a brace. */
  tilt: number
  color: string
  moves: (typeof MOVES)[number]
}

export interface Design {
  name: string
  archetype: Archetype
  role: Role
  /** Frame, without bumpers. */
  length: number
  width: number
  height: number
  weight: number
  color: string
  /** Metres a second, and metres a second each second. */
  speed: number
  accel: number
  /** Degrees a second. */
  turnSpeed: number
  bump: boolean
  /** deploy: seconds for the intake to go out or come back in. hopper: the front of the hopper slides out with it, so it holds more. */
  intake: { sides: 'front' | 'both'; width: number; reach: number; perSecond: number; deploy: number; hopper: boolean }
  capacity: number
  /** Inches the hopper rises when it holds more than fits with it down. The robot is that much taller until it empties. */
  expands: number
  /** Fuel it starts the match with. */
  preload: number
  shooter: {
    kind: 'turret' | 'fixed'
    /** Which way a fixed shooter throws, or the middle of a turret's turning range. */
    faces: 'front' | 'back'
    perSecond: number
    minRange: number
    maxRange: number
    spread: number
    /** Seconds to get up to speed after the driver starts shooting. */
    spinUp: number
    /** Whether it can shoot while it drives. */
    moving: boolean
    /** Turrets only: how many, degrees a second, and the whole range they turn through. */
    turrets: number
    turretSpeed: number
    turretRange: number
  }
  /** The highest tower level it reaches (0 for none), and the seconds to get there. */
  climb: { level: number; seconds: number }
  /** What stands out about it, for the design list. */
  notes: string
  /** Shapes to draw instead of the automatic body. Leave empty for the automatic one. */
  parts: Part[]
}

/** The most and least allowed for each number. */
export const LIMITS = {
  length: [15, 40],
  width: [15, 40],
  height: [8, 30],
  weight: [40, 115],
  speed: [1, 5.5],
  accel: [2, 12],
  turnSpeed: [120, 720],
  'intake.width': [5, 36],
  'intake.reach': [0, 12],
  'intake.perSecond': [1, 30],
  'intake.deploy': [0.1, 2],
  capacity: [1, 200],
  expands: [0, 14],
  preload: [0, 8],
  'shooter.perSecond': [1, 30],
  'shooter.minRange': [0.5, 5],
  'shooter.maxRange': [2, 12],
  'shooter.spread': [0.3, 6],
  'shooter.spinUp': [0, 3],
  'shooter.turrets': [1, 2],
  'shooter.turretSpeed': [60, 1000],
  'shooter.turretRange': [60, 360],
  'climb.level': [0, 3],
  'climb.seconds': [1, 30],
} as const satisfies Record<string, readonly [number, number]>
export type NumberField = keyof typeof LIMITS

/** The 2026 manual's frame perimeter limit. */
export const MAX_PERIMETER = 110
export const MAX_PARTS = 200
/** The trench opening is 22.25 in. Taller robots have to use the bump. */
export const TRENCH_HEIGHT = 22.25

const LABELS: Record<NumberField, string> = {
  length: 'Frame length',
  width: 'Frame width',
  height: 'Height',
  weight: 'Weight',
  speed: 'Top speed',
  accel: 'Acceleration',
  turnSpeed: 'Turning speed',
  'intake.width': 'Intake width',
  'intake.reach': 'Intake reach',
  'intake.perSecond': 'Intake speed',
  'intake.deploy': 'Intake deploy time',
  capacity: 'Fuel capacity',
  expands: 'Hopper rise',
  preload: 'Starting fuel',
  'shooter.perSecond': 'Shooting speed',
  'shooter.minRange': 'Closest shot',
  'shooter.maxRange': 'Farthest shot',
  'shooter.spread': 'Shot spread',
  'shooter.spinUp': 'Shooter spin-up time',
  'shooter.turrets': 'Number of turrets',
  'shooter.turretSpeed': 'Turret speed',
  'shooter.turretRange': 'Turret range',
  'climb.level': 'Climb level',
  'climb.seconds': 'Climb time',
}

/** Numbers a design can leave out, and what they are then. Older saved robots don't have them. */
export const USUAL: Partial<Record<NumberField, number>> = {
  turnSpeed: 315,
  'intake.deploy': 0.25,
  expands: 0,
  preload: 8,
  'shooter.spinUp': 0,
  'shooter.turrets': 1,
  'shooter.turretSpeed': 400,
  'shooter.turretRange': 360,
}

/**
 * Roughly how much fuel fits inside the frame: 5.91 in balls fill about 60% of
 * the space they're in, and about 60% of the room above the frame is free for
 * a hopper. Only a guide: a design can say it holds more.
 */
export function frameFuel(d: Pick<Design, 'length' | 'width' | 'height' | 'expands'>): number {
  const space = d.length * d.width * Math.max(0, d.height + d.expands - 6) * 0.6
  return Math.max(1, Math.floor((space * 0.6) / 108))
}

/** Roughly how much fits with everything out: the hopper up, and the front slid out with the intake over the bumper. */
export function openFuel(d: Pick<Design, 'length' | 'width' | 'height' | 'expands' | 'intake'>): number {
  const front = d.intake.hopper ? d.width * d.intake.reach * Math.max(0, d.height - 7.5) * 0.8 * 0.6 : 0
  return frameFuel(d) + Math.floor(front / 108)
}

/** Whether the intake has to stay out, because the fuel in it needs the room. */
export const needsFront = (d: Pick<Design, 'length' | 'width' | 'height' | 'expands' | 'intake'>, fuel: number) => d.intake.hopper && fuel > frameFuel(d)

/** How tall the robot is with this much fuel in it: a hopper that expands goes up once it needs the room. */
export function heightWith(d: Pick<Design, 'length' | 'width' | 'height' | 'expands'>, fuel: number): number {
  return d.expands > 0 && fuel > frameFuel({ ...d, expands: 0 }) ? d.height + d.expands : d.height
}

/** Whether it fits the trench, with the hopper down. */
export const fitsTrench = (d: Pick<Design, 'height'>) => d.height < TRENCH_HEIGHT

export function getNumber(design: Design, field: NumberField): number {
  const [a, b] = field.split('.')
  const value = (design as unknown as Record<string, unknown>)[a]
  return b ? (value as Record<string, number>)[b] : (value as number)
}

/** The least and most a number can be right now, given the rest of the design. */
export function rangeOf(d: Design, field: NumberField): [number, number] {
  const [lo, hi] = LIMITS[field]
  switch (field) {
    case 'length':
      return [lo, Math.min(hi, MAX_PERIMETER / 2 - d.width)]
    case 'width':
      return [lo, Math.min(hi, MAX_PERIMETER / 2 - d.length)]
    case 'expands':
      return [lo, Math.min(hi, LIMITS.height[1] - d.height)]
    case 'intake.width':
      return [lo, Math.min(hi, d.width)]
    case 'shooter.maxRange':
      return [Math.max(lo, d.shooter.minRange + 0.5), hi]
    default:
      return [lo, hi]
  }
}

/** Changes one number, and brings anything that no longer fits back in range, like an intake wider than the frame. */
export function setNumber(design: Design, field: NumberField, value: number): Design {
  const put = (d: Design, f: NumberField, v: number): Design => {
    const [lo, hi] = rangeOf(d, f)
    // Whole hundredths, so sliders don't leave 4.300000000000001.
    const next = Math.round(Math.max(lo, Math.min(hi, v)) * 100) / 100
    const [a, b] = f.split('.')
    if (!b) return { ...d, [a]: next }
    return { ...d, [a]: { ...((d as unknown as Record<string, object>)[a]), [b]: next } }
  }
  let d = put(design, field, value)
  for (const f of ['expands', 'intake.width', 'shooter.maxRange'] as const) {
    if (f !== field) d = put(d, f, getNumber(d, f))
  }
  // Too tall for the trench now, so it needs the bump to get out of its zone.
  return d.bump || d.height + d.expands < TRENCH_HEIGHT ? d : { ...d, bump: true }
}

type Loose = Record<string, unknown>
const isObject = (value: unknown): value is Loose => typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * Turns anything (text someone pasted, a message to the server) into a
 * design, or says what's wrong with it. Only known fields are kept, so
 * nothing unexpected gets through.
 */
export function readDesign(input: unknown): { ok: true; value: Design } | { ok: false; error: string } {
  if (!isObject(input)) return { ok: false, error: "That isn't a robot design." }
  const problems: string[] = []
  const at = (path: string): unknown => path.split('.').reduce<unknown>((o, key) => (isObject(o) ? o[key] : undefined), input)
  const num = (path: NumberField) => {
    const value = at(path) ?? USUAL[path]
    const [lo, hi] = LIMITS[path]
    if (typeof value !== 'number' || !Number.isFinite(value)) problems.push(`${LABELS[path]} is missing.`)
    else if (value < lo || value > hi) problems.push(`${LABELS[path]} has to be between ${lo} and ${hi}.`)
    else return value
    return lo
  }
  const text = (path: string, most: number) => {
    const value = at(path)
    return typeof value === 'string' ? value.trim().slice(0, most) : ''
  }
  const oneOf = <T extends string>(path: string, options: readonly T[]): T => {
    const value = at(path)
    return options.find((o) => o === value) ?? options[0]
  }
  const color = (value: unknown, otherwise: string) => (typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value : otherwise)

  const archetype = oneOf('archetype', ARCHETYPES)
  const design: Design = {
    name: text('name', 40),
    archetype,
    role: ROLES.find((r) => r === at('role')) ?? USUAL_ROLE[archetype] ?? 'Score',
    length: num('length'),
    width: num('width'),
    height: num('height'),
    weight: num('weight'),
    color: color(at('color'), '#f07a1d'),
    speed: num('speed'),
    accel: num('accel'),
    turnSpeed: num('turnSpeed'),
    bump: at('bump') === true,
    intake: { sides: oneOf('intake.sides', ['front', 'both']), width: num('intake.width'), reach: num('intake.reach'), perSecond: num('intake.perSecond'), deploy: num('intake.deploy'), hopper: at('intake.hopper') === true },
    capacity: Math.round(num('capacity')),
    expands: num('expands'),
    preload: Math.round(num('preload')),
    shooter: {
      kind: oneOf('shooter.kind', ['turret', 'fixed']),
      faces: oneOf('shooter.faces', ['front', 'back']),
      perSecond: num('shooter.perSecond'),
      minRange: num('shooter.minRange'),
      maxRange: num('shooter.maxRange'),
      spread: num('shooter.spread'),
      spinUp: num('shooter.spinUp'),
      moving: at('shooter.moving') !== false,
      turrets: Math.round(num('shooter.turrets')),
      turretSpeed: num('shooter.turretSpeed'),
      turretRange: num('shooter.turretRange'),
    },
    climb: { level: Math.round(num('climb.level')), seconds: num('climb.seconds') },
    notes: text('notes', 300),
    parts: [],
  }
  if (!design.name) problems.push('Give it a name.')
  if (problems.length === 0) {
    const around = 2 * (design.length + design.width)
    if (around > MAX_PERIMETER) problems.push(`The frame is ${Math.round(around)} in around. The limit is ${MAX_PERIMETER}.`)
    if (design.intake.width > design.width) problems.push("The intake can't be wider than the frame.")
    if (design.shooter.maxRange <= design.shooter.minRange) problems.push('The farthest shot has to be longer than the closest shot.')
    if (design.height + design.expands > LIMITS.height[1]) problems.push(`With the hopper up it's ${design.height + design.expands} in tall. The limit is ${LIMITS.height[1]}.`)
    if (!design.bump && design.height + design.expands >= TRENCH_HEIGHT) problems.push(`It has to cross the bump or be under ${TRENCH_HEIGHT} in tall for the trench, or it can't leave its own zone.`)
  }
  const parts = at('parts')
  if (Array.isArray(parts)) {
    if (parts.length > MAX_PARTS) problems.push(`Use at most ${MAX_PARTS} shapes in the body.`)
    for (const p of parts.slice(0, MAX_PARTS)) {
      const triple = (value: unknown, most: number): [number, number, number] | null =>
        Array.isArray(value) && value.length === 3 && value.every((n) => typeof n === 'number' && Math.abs(n) <= most) ? [value[0], value[1], value[2]] : null
      const where = isObject(p) ? triple(p.at, 80) : null
      const size = isObject(p) ? triple(p.size, 80) : null
      if (!isObject(p) || !where || !size || size.some((n) => n <= 0)) {
        problems.push('Each shape in the body needs "at" and "size", with three numbers each.')
        break
      }
      design.parts.push({
        shape: p.shape === 'cylinder' ? 'cylinder' : 'box',
        at: where,
        size,
        tilt: typeof p.tilt === 'number' && Math.abs(p.tilt) <= 180 ? p.tilt : 0,
        axis: p.axis === 'x' || p.axis === 'y' ? p.axis : 'z',
        color: color(p.color, '#b9bec4'),
        moves: MOVES.find((m) => m === p.moves) ?? 'frame',
      })
    }
  }
  // A few at a time is easier to read than all sixteen.
  const more = problems.length - 4
  return problems.length ? { ok: false, error: problems.slice(0, 4).join(' ') + (more > 0 ? ` And ${more} more.` : '') } : { ok: true, value: design }
}

/** Reads a design someone pasted, even with text or ``` around it, the way Claude often answers. */
export function readDesignText(pasted: string): ReturnType<typeof readDesign> {
  const from = pasted.indexOf('{')
  const to = pasted.lastIndexOf('}')
  if (from < 0 || to <= from) return { ok: false, error: 'Paste the whole design, from the first { to the last }.' }
  try {
    return readDesign(JSON.parse(pasted.slice(from, to + 1)))
  } catch {
    return { ok: false, error: "That text isn't complete. Copy the whole design, from the first { to the last }." }
  }
}

/** Fills in what a starting design leaves out. */
function starter(design: Record<string, unknown>): Design {
  const read = readDesign(design)
  if (!read.ok) throw new Error(`${String(design.name)}: ${read.error}`)
  return read.value
}

/** Made-up starting designs, one for each archetype. */
export const STARTERS: Design[] = [
  starter({
    name: 'Lookout', archetype: 'Turret shooter', length: 27, width: 27, height: 22, weight: 113, color: '#3fae5a', speed: 4.6, accel: 9, turnSpeed: 360, bump: true,
    intake: { sides: 'front', width: 24, reach: 9, perSecond: 12, deploy: 0.3 }, capacity: 28,
    shooter: { kind: 'turret', faces: 'front', perSecond: 9, minRange: 1.4, maxRange: 5.5, spread: 1, spinUp: 0.3, moving: true, turrets: 1, turretSpeed: 400, turretRange: 360 },
    climb: { level: 1, seconds: 4 }, notes: "Shoots while it drives, because the turret aims by itself.",
  }),
  starter({
    name: 'Landslide', archetype: 'Wide dumper', length: 27, width: 28, height: 29, weight: 114, color: '#f07a1d', speed: 4.2, accel: 8, turnSpeed: 300, bump: true,
    intake: { sides: 'front', width: 27, reach: 11, perSecond: 20, deploy: 0.4, hopper: true }, capacity: 75,
    shooter: { kind: 'fixed', faces: 'back', perSecond: 20, minRange: 1.8, maxRange: 4.5, spread: 1.8, spinUp: 0.5, moving: false },
    climb: { level: 0, seconds: 5 }, notes: "Its hopper slides out with the intake to hold 75, and it empties fastest. It has to stop and turn its back to the hub, and is too tall for the trench.",
  }),
  starter({
    name: 'Straight Shot', archetype: 'Fixed shooter', length: 28, width: 26, height: 21, weight: 108, color: '#4d95e0', speed: 4.6, accel: 9.5, turnSpeed: 400, bump: true,
    intake: { sides: 'front', width: 22, reach: 8, perSecond: 11, deploy: 0.3 }, capacity: 24,
    shooter: { kind: 'fixed', faces: 'back', perSecond: 8, minRange: 1.4, maxRange: 4.5, spread: 0.9, spinUp: 0.3, moving: true },
    climb: { level: 1, seconds: 4 }, notes: "Few moving parts. Turns the whole robot to aim.",
  }),
  starter({
    name: 'Ferry', archetype: 'Shuttle', length: 30, width: 25, height: 20, weight: 100, color: '#c0187a', speed: 5.2, accel: 11, turnSpeed: 400, bump: true,
    intake: { sides: 'both', width: 24, reach: 8, perSecond: 14, deploy: 0.25 }, capacity: 26,
    shooter: { kind: 'fixed', faces: 'front', perSecond: 14, minRange: 1.4, maxRange: 9, spread: 3, spinUp: 0.3, moving: true },
    climb: { level: 0, seconds: 5 }, notes: "Fast, picks up from both ends, and throws fuel back to its own zone.",
  }),
  starter({
    name: 'Topside', archetype: 'Climber', length: 27, width: 27, height: 22, weight: 115, color: '#7b2fbe', speed: 4.2, accel: 8, turnSpeed: 300, bump: true,
    intake: { sides: 'front', width: 20, reach: 8, perSecond: 7, deploy: 0.4 }, capacity: 14,
    shooter: { kind: 'fixed', faces: 'front', perSecond: 6, minRange: 1.4, maxRange: 4, spread: 1.2, spinUp: 0.4, moving: true },
    climb: { level: 3, seconds: 9 }, notes: "Gives up fuel for a level 3 climb, worth 30 points.",
  }),
  starter({
    name: 'Crossfire', archetype: 'Double turret', length: 28, width: 27, height: 22, weight: 115, color: '#19a5a0', speed: 4.4, accel: 8.5, turnSpeed: 330, bump: true,
    intake: { sides: 'front', width: 25, reach: 9, perSecond: 15, deploy: 0.3 }, capacity: 24,
    shooter: { kind: 'turret', faces: 'front', perSecond: 16, minRange: 1.4, maxRange: 5, spread: 1.3, spinUp: 0.4, moving: true, turrets: 2, turretSpeed: 360, turretRange: 220 },
    climb: { level: 0, seconds: 5 }, notes: "Two turrets empty it nearly as fast as a dumper, and it can keep driving. The second turret takes hopper room.",
  }),
  starter({
    name: 'Skyline', archetype: 'Long-range turret', length: 27, width: 27, height: 22, weight: 114, color: '#2f5fd0', speed: 4.4, accel: 8.5, turnSpeed: 330, bump: true,
    intake: { sides: 'front', width: 24, reach: 9, perSecond: 11, deploy: 0.3 }, capacity: 26,
    shooter: { kind: 'turret', faces: 'front', perSecond: 7, minRange: 2, maxRange: 8, spread: 0.7, spinUp: 0.8, moving: true, turrets: 1, turretSpeed: 300, turretRange: 270 },
    climb: { level: 1, seconds: 4 }, notes: "Scores from anywhere in its zone, so it is hard to block. Slower to spin up.",
  }),
  starter({
    name: 'Relay', archetype: 'Turret feeder', length: 30, width: 25, height: 21, weight: 108, color: '#e0559a', speed: 4.9, accel: 10, turnSpeed: 360, bump: true,
    intake: { sides: 'both', width: 24, reach: 8, perSecond: 14, deploy: 0.25 }, capacity: 30,
    shooter: { kind: 'turret', faces: 'front', perSecond: 13, minRange: 1.4, maxRange: 10, spread: 2.4, spinUp: 0.3, moving: true, turrets: 1, turretSpeed: 400, turretRange: 360 },
    climb: { level: 0, seconds: 5 }, notes: "Throws fuel home without turning around, while it keeps picking up.",
  }),
  starter({
    name: 'Underpass', archetype: 'Low dumper', length: 27, width: 28, height: 22, weight: 113, color: '#d9a400', speed: 4.5, accel: 9, turnSpeed: 330, bump: true,
    intake: { sides: 'front', width: 27, reach: 9, perSecond: 17, deploy: 0.3 }, capacity: 36,
    shooter: { kind: 'fixed', faces: 'back', perSecond: 18, minRange: 1.7, maxRange: 4.8, spread: 1.6, spinUp: 0.4, moving: false },
    climb: { level: 1, seconds: 4 }, notes: "A dumper that fits the trench: less fuel, a shorter way home.",
  }),
  starter({
    name: 'Accordion', archetype: 'Expanding hopper', length: 27, width: 28, height: 21.5, weight: 115, color: '#b5651d', speed: 4.2, accel: 8, turnSpeed: 300, bump: true,
    intake: { sides: 'front', width: 26, reach: 9, perSecond: 16, deploy: 0.35 }, capacity: 50, expands: 8,
    shooter: { kind: 'fixed', faces: 'back', perSecond: 15, minRange: 1.7, maxRange: 4.5, spread: 1.6, spinUp: 0.5, moving: false },
    climb: { level: 0, seconds: 5 }, notes: "Low enough for the trench until its hopper goes up. Once it holds more than 39, it has to use the bump.",
  }),
  starter({
    name: 'Zipline', archetype: 'Fast cycler', length: 24, width: 24, height: 20, weight: 95, color: '#ff5a36', speed: 5.4, accel: 12, turnSpeed: 540, bump: true,
    intake: { sides: 'front', width: 21, reach: 8, perSecond: 13, deploy: 0.15 }, capacity: 18,
    shooter: { kind: 'turret', faces: 'front', perSecond: 10, minRange: 1.2, maxRange: 4.5, spread: 1.1, spinUp: 0.15, moving: true, turrets: 1, turretSpeed: 600, turretRange: 360 },
    climb: { level: 1, seconds: 3 }, notes: "Small, light and quick. Carries less, and makes many short trips.",
  }),
  starter({
    name: 'Roadblock', archetype: 'Defender', length: 30, width: 25, height: 16, weight: 115, color: '#5b6470', speed: 5.2, accel: 11.5, turnSpeed: 480, bump: true,
    intake: { sides: 'front', width: 18, reach: 7, perSecond: 7, deploy: 0.4 }, capacity: 12,
    shooter: { kind: 'fixed', faces: 'front', perSecond: 6, minRange: 1.4, maxRange: 4, spread: 1.5, spinUp: 0.4, moving: true },
    climb: { level: 1, seconds: 4 }, notes: "Gets in the way while the other hub is on, and scores a little while it is off.",
  }),
  starter({
    name: 'Homebody', archetype: 'Home scorer', length: 27, width: 27, height: 22, weight: 108, color: '#6a9a1f', speed: 3.8, accel: 8, turnSpeed: 330, bump: false,
    intake: { sides: 'both', width: 25, reach: 8, perSecond: 14, deploy: 0.25 }, capacity: 34,
    shooter: { kind: 'turret', faces: 'front', perSecond: 14, minRange: 1.2, maxRange: 5.5, spread: 0.9, spinUp: 0.3, moving: true, turrets: 1, turretSpeed: 400, turretRange: 360 },
    climb: { level: 2, seconds: 6 }, notes: "Stays in its own zone and scores what partners throw back. Pair it with a feeder.",
  }),
  starter({
    name: 'Swiss Army', archetype: 'All-rounder', length: 28, width: 27, height: 22, weight: 115, color: '#8a4fd3', speed: 4.3, accel: 8, turnSpeed: 315, bump: true,
    intake: { sides: 'front', width: 24, reach: 9, perSecond: 12, deploy: 0.35 }, capacity: 26,
    shooter: { kind: 'turret', faces: 'front', perSecond: 9, minRange: 1.5, maxRange: 5.2, spread: 1.2, spinUp: 0.4, moving: true, turrets: 1, turretSpeed: 360, turretRange: 300 },
    climb: { level: 2, seconds: 7 }, notes: "A turret, a fair hopper and a level 2 climb. Good at everything, best at nothing, and hard to build.",
  }),
  starter({
    name: 'First Draft', archetype: 'Simple shooter', length: 28, width: 26, height: 20, weight: 90, color: '#8d9aa8', speed: 3.8, accel: 7, turnSpeed: 270, bump: true,
    intake: { sides: 'front', width: 18, reach: 6, perSecond: 5, deploy: 0.6 }, capacity: 12,
    shooter: { kind: 'fixed', faces: 'front', perSecond: 3, minRange: 1.4, maxRange: 3.2, spread: 2.2, spinUp: 1, moving: false },
    climb: { level: 0, seconds: 5 }, notes: "What a small team could build in a couple of weeks. A good robot to be better than.",
  }),
  starter(DYE_ROTOR),
]

/** Packs a design into the end of a link, so anyone can add it with one click. */
export function designToLink(design: Design): string {
  const bytes = new TextEncoder().encode(JSON.stringify(design))
  let text = ''
  for (const b of bytes) text += String.fromCharCode(b)
  return btoa(text).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
}

/** Reads the end of an "add this robot" link: packed as above, or the plain text of the design. */
export function designFromLink(packed: string): ReturnType<typeof readDesign> {
  if (packed.trimStart().startsWith('{')) return readDesignText(packed)
  try {
    const text = atob(packed.replaceAll('-', '+').replaceAll('_', '/'))
    return readDesignText(new TextDecoder().decode(Uint8Array.from(text, (c) => c.charCodeAt(0))))
  } catch {
    return { ok: false, error: "That link isn't complete. Ask for it again, or paste the design instead." }
  }
}
