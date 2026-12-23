/**
 * What players and the match say to each other. The same messages are used
 * on the match server and when you play alone in the browser.
 *
 * Lobby messages are JSON. The match itself is sent as a snapshot, a small
 * block of numbers, many times a second: see writeSnapshot().
 */
import type { Design } from './design.ts'
import { FREE, NOTES, type Input, type Match, type Robot } from './match.ts'
import type { Alliance } from './pack.ts'

export interface Seat {
  alliance: Alliance
  spot: number
}
export interface Player {
  id: string
  name: string
  seat: Seat | null
  design: Design
}

export type ClientMessage =
  | { t: 'join'; room: string; name: string; token: string; design: Design }
  | { t: 'sit'; seat: Seat | null }
  | { t: 'design'; design: Design }
  | { t: 'start'; bots: boolean }
  | { t: 'stop' }
  /** n counts up, so the page knows which of its inputs a snapshot already includes. */
  | { t: 'input'; n: number; input: Input }

export interface MatchRobot extends Seat {
  design: Design
  driver: string
  player: string | null
}
export type ServerMessage =
  | { t: 'lobby'; room: string; you: string; host: string; playing: boolean; players: Player[] }
  | { t: 'match'; game: string; robots: MatchRobot[] }
  | { t: 'game'; game: Record<string, number> }
  | { t: 'error'; text: string }

/** Snapshots a second. */
export const SNAPSHOT_RATE = 30
const ROBOT_BYTES = 37
const PIECE_BYTES = 8
const HEAD_BYTES = 20

/** The positions last sent, so a snapshot only has the pieces that moved. */
export class Sent {
  x: Int16Array
  y: Int16Array
  z: Int16Array
  constructor(pieces: number) {
    this.x = new Int16Array(pieces)
    this.y = new Int16Array(pieces)
    this.z = new Int16Array(pieces).fill(-9999)
  }
}

const mm = (metres: number) => Math.max(-32000, Math.min(32000, Math.round(metres * 1000)))

/** Packs the match into bytes. With `sent`, only pieces that moved more than 2 mm; without, all of them. */
export function writeSnapshot(m: Match, acks: number[], sent: Sent | null): ArrayBuffer {
  const changed: number[] = []
  for (let i = 0; i < m.pack.pieceCount; i++) {
    const free = m.state[i] === FREE
    const x = free ? mm(m.px[i]) : 0
    const y = free ? mm(m.py[i]) : 0
    const z = free ? mm(m.pz[i]) : -1000
    if (sent) {
      if (Math.abs(x - sent.x[i]) < 3 && Math.abs(y - sent.y[i]) < 3 && Math.abs(z - sent.z[i]) < 3) continue
      sent.x[i] = x
      sent.y[i] = y
      sent.z[i] = z
    }
    changed.push(i, x, y, z)
  }
  const count = changed.length / 4
  const out = new DataView(new ArrayBuffer(HEAD_BYTES + m.robots.length * ROBOT_BYTES + count * PIECE_BYTES))
  out.setUint8(0, m.phase)
  out.setUint8(1, m.over ? 1 : 0)
  out.setUint8(2, m.robots.length)
  out.setFloat32(4, m.phaseTime)
  for (const a of [0, 1] as const) {
    out.setUint16(8 + a * 6, m.score[a].pieces)
    out.setUint16(10 + a * 6, m.score[a].climb)
    out.setUint16(12 + a * 6, m.score[a].auto)
  }
  let at = HEAD_BYTES
  m.robots.forEach((r, k) => {
    out.setInt16(at, mm(r.x))
    out.setInt16(at + 2, mm(r.y))
    out.setInt16(at + 4, mm(r.z))
    out.setInt16(at + 6, mm(r.heading * 10))
    out.setInt16(at + 8, mm(r.vx))
    out.setInt16(at + 10, mm(r.vy))
    out.setInt16(at + 12, mm(r.spin))
    out.setInt16(at + 14, mm(r.turret * 10))
    out.setUint8(at + 16, Math.round(r.intake * 255))
    out.setUint8(at + 17, r.held)
    out.setUint8(at + 18, Math.round(r.climbed * 255))
    out.setUint8(at + 19, (r.firing ? 128 : 0) + NOTES.indexOf(r.note))
    out.setUint16(at + 20, r.scored)
    out.setUint32(at + 22, acks[k] ?? 0)
    out.setInt16(at + 26, mm(r.vz))
    r.steer.forEach((angle, w) => out.setInt16(at + 28 + w * 2, mm(angle * 10)))
    out.setUint8(at + 36, Math.round(r.volts * 20))
    at += ROBOT_BYTES
  })
  for (let k = 0; k < changed.length; k += 4) {
    out.setUint16(at, changed[k])
    out.setInt16(at + 2, changed[k + 1])
    out.setInt16(at + 4, changed[k + 2])
    out.setInt16(at + 6, changed[k + 3])
    at += PIECE_BYTES
  }
  return out.buffer
}

export type RobotState = Pick<Robot, 'x' | 'y' | 'z' | 'heading' | 'vx' | 'vy' | 'vz' | 'spin' | 'steer' | 'volts' | 'turret' | 'intake' | 'held' | 'climbed' | 'firing' | 'note' | 'scored'> & { ack: number }
export interface Snapshot {
  phase: number
  phaseTime: number
  over: boolean
  score: { pieces: number; climb: number; auto: number }[]
  robots: RobotState[]
  /** Each piece that moved: its number, then x, y and z in metres. z is -1 when it's off the field. */
  pieces: Float32Array
}

export function readSnapshot(data: ArrayBuffer): Snapshot {
  const v = new DataView(data)
  const n = v.getUint8(2)
  const robots: RobotState[] = []
  let at = HEAD_BYTES
  for (let k = 0; k < n; k++, at += ROBOT_BYTES) {
    const flags = v.getUint8(at + 19)
    robots.push({
      x: v.getInt16(at) / 1000,
      y: v.getInt16(at + 2) / 1000,
      z: v.getInt16(at + 4) / 1000,
      heading: v.getInt16(at + 6) / 10000,
      vx: v.getInt16(at + 8) / 1000,
      vy: v.getInt16(at + 10) / 1000,
      spin: v.getInt16(at + 12) / 1000,
      turret: v.getInt16(at + 14) / 10000,
      intake: v.getUint8(at + 16) / 255,
      held: v.getUint8(at + 17),
      climbed: v.getUint8(at + 18) / 255,
      firing: flags > 127,
      note: NOTES[flags & 127] ?? '',
      scored: v.getUint16(at + 20),
      ack: v.getUint32(at + 22),
      vz: v.getInt16(at + 26) / 1000,
      steer: [0, 1, 2, 3].map((w) => v.getInt16(at + 28 + w * 2) / 10000),
      volts: v.getUint8(at + 36) / 20,
    })
  }
  const pieces = new Float32Array(((data.byteLength - at) / PIECE_BYTES) * 4)
  for (let k = 0; at < data.byteLength; at += PIECE_BYTES) {
    pieces[k++] = v.getUint16(at)
    pieces[k++] = v.getInt16(at + 2) / 1000
    pieces[k++] = v.getInt16(at + 4) / 1000
    pieces[k++] = v.getInt16(at + 6) / 1000
  }
  const side = (a: number) => ({ pieces: v.getUint16(8 + a * 6), climb: v.getUint16(10 + a * 6), auto: v.getUint16(12 + a * 6) })
  return { phase: v.getUint8(0), over: v.getUint8(1) === 1, phaseTime: v.getFloat32(4), score: [side(0), side(1)], robots, pieces }
}

/** Checks a message from a player. Null if it isn't one we know. (Designs are checked by the room.) */
export function readClientMessage(text: string): ClientMessage | null {
  let m: Record<string, unknown>
  try {
    m = JSON.parse(text)
  } catch {
    return null
  }
  if (typeof m !== 'object' || m === null) return null
  const str = (value: unknown, most: number) => (typeof value === 'string' ? value.slice(0, most) : '')
  const seat = (value: unknown): Seat | null => {
    const s = value as Partial<Seat> | null
    return s && (s.alliance === 0 || s.alliance === 1) && (s.spot === 0 || s.spot === 1 || s.spot === 2) ? { alliance: s.alliance, spot: s.spot } : null
  }
  switch (m.t) {
    case 'join':
      return { t: 'join', room: str(m.room, 8).toUpperCase(), name: str(m.name, 40), token: str(m.token, 8000), design: m.design as Design }
    case 'sit':
      return { t: 'sit', seat: seat(m.seat) }
    case 'design':
      return { t: 'design', design: m.design as Design }
    case 'start':
      return { t: 'start', bots: m.bots !== false }
    case 'stop':
      return { t: 'stop' }
    case 'input': {
      const i = m.input as Partial<Input> | undefined
      if (typeof m.n !== 'number' || !Number.isSafeInteger(m.n) || m.n < 0 || !i) return null
      const n = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? Math.max(-1, Math.min(1, value)) : 0)
      return { t: 'input', n: m.n, input: { x: n(i.x), y: n(i.y), turn: n(i.turn), intake: i.intake === true, shoot: i.shoot === true, climb: i.climb === true } }
    }
    default:
      return null
  }
}
