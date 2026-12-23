/**
 * What a game tells the simulator about itself: its field, its pieces, its
 * clock and how it scores. Everything that changes from year to year is
 * behind this, so a new season is a new file next to rebuilt.ts, not a new
 * simulator. See "Adding a new game" in the module's README.
 *
 * Positions are in metres. x runs from the blue wall to the red wall and y
 * across the field. Headings are in radians, with 0 pointing along x.
 */
import type { Match, Robot } from './match.ts'

/** 0 is blue, 1 is red. */
export type Alliance = 0 | 1

/** Something solid on the field: a box from (x0, y0, z0) to (x1, y1, z1). */
export interface Solid {
  x0: number
  x1: number
  y0: number
  y1: number
  z0: number
  z1: number
  /** What it is, so the picture can draw it. */
  kind: string
  alliance: Alliance
  /** Robots hit it Robots shorter than z0 go under it. */
  robots: boolean
  /** Game pieces hit it. */
  pieces: boolean
}

export interface Phase {
  id: 'auto' | 'pause' | 'teleop'
  name: string
  seconds: number
}

export interface Shot {
  /** Where to throw it, and how high the target is. */
  x: number
  y: number
  z: number
  /** Whether this scores, or only moves the piece somewhere useful. */
  scores: boolean
}

export interface GamePack {
  id: string
  name: string
  year: number
  length: number
  width: number
  pieceRadius: number
  pieceCount: number
  solids: Solid[]
  phases: Phase[]
  /** Height of the floor, for bumps and ramps. */
  floor(x: number, y: number): number
  /** Puts the robots and pieces where a match starts. */
  setup(match: Match): void
  /** Called for each piece that moved, with its height before. Return true if the pack took it off the field. */
  piece(match: Match, i: number, before: number): boolean
  /** Called every step, for anything on a timer. */
  step(match: Match, dt: number): void
  /** What the robot would shoot at from here, or null. */
  aim(match: Match, robot: Robot): Shot | null
  /** Where the robot can climb, or null if it isn't close enough. */
  climb(robot: Robot): { x: number; y: number; heading: number } | null
  climbPoints(level: number): number
  /** Drives a robot with no driver. Fills in robot.input. */
  bot(match: Match, robot: Robot, dt: number): void
  /** Whether the alliance can score right now, and what to say about it. */
  status(match: Match, alliance: Alliance): { live: boolean; text: string }
}
