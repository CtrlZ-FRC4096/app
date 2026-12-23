/**
 * What happens when a robot hits something: another robot, a wall or a field
 * part. The hit lands at the spot where they touch, so one off to the side
 * spins the robot as well as stopping it.
 */
import { clamp } from './units.ts'

/** A rectangle on the floor: its middle, half its length and width, and the way it faces. */
export interface Rect {
  x: number
  y: number
  hl: number
  hw: number
  heading: number
}
/** A rectangle that moves. A mass of Infinity can't be budged. */
export interface Body extends Rect {
  vx: number
  vy: number
  spin: number
}
export interface Weight {
  mass: number
  inertia: number
}
export const FIXED: Weight = { mass: Infinity, inertia: Infinity }

// How grippy and bouncy bumpers are, from maple-sim (MIT license, Team 5516
// "Iron Maple"): https://github.com/Shenzhen-Robotics-Alliance/maple-sim
const BUMPER_GRIP = 0.65
const BUMPER_BOUNCE = 0.08
/** Bumper cloth slides along smooth plastic and metal more easily than along another bumper. Our own estimate. */
const WALL_GRIP = 0.25
/** Corners this close to touching count as touching, so a robot flat against a wall stays flat. */
const NEARLY = 0.02

/** How far two turned rectangles overlap, and which way to push the first one, or null. */
export function overlap(a: Rect, b: Rect): { x: number; y: number; d: number } | null {
  const c = Math.cos(a.heading)
  const s = Math.sin(a.heading)
  const c2 = Math.cos(b.heading)
  const s2 = Math.sin(b.heading)
  const dx = a.x - b.x
  const dy = a.y - b.y
  let best = { x: 0, y: 0, d: Infinity }
  for (const [nx, ny] of [[c, s], [-s, c], [c2, s2], [-s2, c2]]) {
    const apart = dx * nx + dy * ny
    const d = a.hl * Math.abs(c * nx + s * ny) + a.hw * Math.abs(-s * nx + c * ny) + b.hl * Math.abs(c2 * nx + s2 * ny) + b.hw * Math.abs(-s2 * nx + c2 * ny) - Math.abs(apart)
    if (d <= 0) return null
    if (d < best.d) best = { x: apart < 0 ? -nx : nx, y: apart < 0 ? -ny : ny, d }
  }
  return best
}

/** A spot on the floor, seen from a rectangle: forward and left of its middle. */
function seenFrom(r: Rect, x: number, y: number): [number, number] {
  const c = Math.cos(r.heading)
  const s = Math.sin(r.heading)
  return [(x - r.x) * c + (y - r.y) * s, -(x - r.x) * s + (y - r.y) * c]
}
function spotOn(r: Rect, forward: number, left: number): [number, number] {
  const c = Math.cos(r.heading)
  const s = Math.sin(r.heading)
  return [r.x + forward * c - left * s, r.y + forward * s + left * c]
}

/** The middle of where two overlapping rectangles touch. */
export function touchPoint(a: Rect, b: Rect): [number, number] {
  let x = 0
  let y = 0
  let n = 0
  for (const [one, other] of [[a, b], [b, a]]) {
    for (const i of [-1, 1]) {
      for (const j of [-1, 1]) {
        const corner = spotOn(one, i * one.hl, j * one.hw)
        const [u, v] = seenFrom(other, ...corner)
        if (Math.abs(u) > other.hl + NEARLY || Math.abs(v) > other.hw + NEARLY) continue
        x += corner[0]
        y += corner[1]
        n++
      }
    }
  }
  if (n > 0) return [x / n, y / n]
  // Crossed like a plus sign, with no corner inside: the spot on b closest to a.
  const [u, v] = seenFrom(b, a.x, a.y)
  return spotOn(b, clamp(u, -b.hl, b.hl), clamp(v, -b.hw, b.hw))
}

/** Changes both speeds and spins for a hit. `push` is from overlap(a, b). */
export function hit(a: Body, wa: Weight, b: Body, wb: Weight, push: { x: number; y: number }) {
  const [x, y] = touchPoint(a, b)
  const [ax, ay, bx, by] = [x - a.x, y - a.y, x - b.x, y - b.y]
  /** How much one unit of hit in this direction changes their speed where they touch. */
  const give = (nx: number, ny: number) => 1 / wa.mass + 1 / wb.mass + (ax * ny - ay * nx) ** 2 / wa.inertia + (bx * ny - by * nx) ** 2 / wb.inertia
  const vx = a.vx - a.spin * ay - (b.vx - b.spin * by)
  const vy = a.vy + a.spin * ax - (b.vy + b.spin * bx)
  const closing = vx * push.x + vy * push.y
  if (closing >= 0) return
  // Bumpers barely bounce, and they grip: scraping along something slows the robot and turns it.
  const straight = (-(1 + BUMPER_BOUNCE) * closing) / give(push.x, push.y)
  const grip = wb === FIXED || wa === FIXED ? WALL_GRIP : BUMPER_GRIP
  const sliding = -vx * push.y + vy * push.x
  const scrape = clamp(-sliding / give(-push.y, push.x), -grip * straight, grip * straight)
  const jx = straight * push.x - scrape * push.y
  const jy = straight * push.y + scrape * push.x
  a.vx += jx / wa.mass
  a.vy += jy / wa.mass
  a.spin += (ax * jy - ay * jx) / wa.inertia
  b.vx -= jx / wb.mass
  b.vy -= jy / wb.mass
  b.spin -= (bx * jy - by * jx) / wb.inertia
}
