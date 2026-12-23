/** Small things every part of the simulator needs. Everything is in metres, seconds, kilograms and radians. */

/** Seconds in a step. The match always moves in steps of exactly this. */
export const STEP = 1 / 60
export const INCH = 0.0254
export const POUND = 0.4536
export const G = 9.81

export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v)
export const wrap = (a: number) => {
  const turns = (a + Math.PI) % (2 * Math.PI)
  return turns < 0 ? turns + Math.PI : turns - Math.PI
}
