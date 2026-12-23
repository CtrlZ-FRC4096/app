// Tests for the simulator itself: designs, the match, and the messages
// between players and the server. They play real matches, only faster.
import { describe, expect, it } from 'vitest'
import { ARCHETYPES, LIMITS, STARTERS, designFromLink, designToLink, frameFuel, heightWith, needsFront, readDesign, readDesignText, setNumber, type Design } from './design.ts'
import { massOf } from './drivetrain.ts'
import { guide } from './guide.ts'
import { FREE, INCH, Match, NO_INPUT, STEP, throwAt, type Input } from './match.ts'
import { readClientMessage, readSnapshot, writeSnapshot, type ServerMessage } from './protocol.ts'
import { HUB_TOP, HUB_U, TOWER_V, hubOn, rebuilt } from './rebuilt.ts'
import { Room } from './room.ts'
import { sameLuck, trialMatch } from './trial.ts'

const [turret, dumper, , , climber] = STARTERS

/** A match with one robot, already in teleop, with nobody else on the field. */
function solo(design: Design, input: Partial<Input> = {}) {
  const m = new Match(rebuilt, [{ design, alliance: 0, spot: 0, driver: 'Me', bot: false }], sameLuck(3))
  m.phase = 2
  const r = m.robots[0]
  const run = (seconds: number, now: Partial<Input> = input) => {
    for (let i = 0; i < seconds / STEP; i++) {
      r.input = { ...NO_INPUT, ...now }
      m.step()
    }
  }
  return { m, r, run }
}
const pieces = (m: Match) => {
  let free = 0
  let coming = 0
  for (let i = 0; i < rebuilt.pieceCount; i++) {
    if (m.state[i] === FREE) free++
    else if (m.timer[i] > 0) coming++
  }
  return free + coming + m.spare.length
}

describe('readDesign', () => {
  it('accepts every starter', () => {
    for (const d of STARTERS) expect(readDesign(d)).toEqual({ ok: true, value: d })
  })

  it('has a starter for every type', () => {
    expect(STARTERS.map((d) => d.archetype)).toEqual([...ARCHETYPES])
  })

  it('still accepts robots saved before there were more settings', () => {
    const { role: _r, turnSpeed: _t, expands: _e, preload: _p, ...old } = turret
    const read = readDesign({ ...old, intake: { sides: 'front', width: 24, reach: 9, perSecond: 12 }, shooter: { kind: 'turret', faces: 'front', perSecond: 9, minRange: 1.4, maxRange: 5.5, spread: 1 } })
    expect(read.ok && read.value).toMatchObject({ role: 'Score', turnSpeed: 315, expands: 0, preload: 8, shooter: { turrets: 1, moving: true, spinUp: 0 } })
  })

  it('says what is wrong', () => {
    const cases: [object, RegExp][] = [
      [{ speed: 9 }, /Top speed/],
      [{ capacity: 500 }, /Fuel capacity/],
      [{ length: 38, width: 38 }, /limit is 110/],
      [{ bump: false, height: 28 }, /trench/],
      [{ name: '  ' }, /name/],
      [{ parts: [{ shape: 'box', at: [0, 0], size: [1, 1, 1] }] }, /three numbers/],
    ]
    for (const [change, problem] of cases) {
      const read = readDesign({ ...turret, ...change })
      expect(!read.ok && read.error).toMatch(problem)
    }
    for (const junk of [null, 'hi', [], { name: 'x' }]) expect(readDesign(junk).ok).toBe(false)
  })

  it('keeps only the fields it knows', () => {
    const read = readDesign({ ...turret, color: 'url(evil)', extra: '<script>' })
    expect(read.ok && read.value).not.toHaveProperty('extra')
    expect(read.ok && read.value.color).toMatch(/^#/)
  })

  it("reads Claude's answer with words around it, and links", () => {
    const answer = 'Here it is:\n```json\n' + JSON.stringify(dumper) + '\n```\nEnjoy!'
    expect(readDesignText(answer)).toEqual({ ok: true, value: dumper })
    const accents = { ...dumper, name: 'Señor Fuel ⚡' }
    expect(designFromLink(designToLink(accents))).toEqual({ ok: true, value: accents })
    expect(designFromLink('not-a-robot!').ok).toBe(false)
  })
})

describe('setNumber', () => {
  it('always leaves a robot that is allowed, whatever is dragged where', () => {
    const luck = sameLuck(5)
    const fields = Object.keys(LIMITS) as (keyof typeof LIMITS)[]
    for (const start of STARTERS) {
      let d = start
      for (let k = 0; k < 400; k++) {
        const field = fields[Math.floor(luck() * fields.length)]
        const [lo, hi] = LIMITS[field]
        const value = lo + luck() * (hi - lo)
        d = setNumber(d, field, ['capacity', 'preload', 'climb.level', 'shooter.turrets'].includes(field) ? Math.round(value) : value)
        const read = readDesign(d)
        expect(read.ok || read.error).toBe(true)
      }
    }
  })

  it('lets a robot hold more than fits in its frame', () => {
    expect(setNumber(turret, 'capacity', 90).capacity).toBe(90)
    expect(setNumber({ ...turret, capacity: 90 }, 'height', 15).capacity).toBe(90)
  })
})

describe('driving', () => {
  it('lets the driver, not a bot, drive in auto', () => {
    const { m, r, run } = solo(turret)
    m.phase = 0
    const from = { x: r.x, y: r.y }
    run(1, {})
    expect(Math.hypot(r.x - from.x, r.y - from.y)).toBeLessThan(0.01)
    run(0.5, { x: -1 })
    expect(r.x).toBeLessThan(from.x - 0.3)
  })

  it('reaches top speed and no more', () => {
    const { r, run } = solo(turret)
    r.x = 6
    r.y = 0.7
    run(1.2, { x: 1 })
    expect(r.vx).toBeGreaterThan(turret.speed * 0.9)
    expect(r.vx).toBeLessThanOrEqual(turret.speed + 0.01)
  })

  it('stays on the field and out of the hub', () => {
    const { r, run } = solo(turret)
    run(4, { x: -1, y: -1 })
    expect(Math.min(r.x, r.y)).toBeGreaterThan(0.3)
    Object.assign(r, { x: 2.5, y: rebuilt.width / 2, vx: 0, vy: 0, heading: 0 })
    run(3, { x: 1 })
    expect(r.x).toBeLessThan(HUB_U - 0.597 - r.hl + 0.02)
  })

  it('lets only low robots through the trench, and only robots that can over the bump', () => {
    const cross = (design: Design, y: number) => {
      const { r, run } = solo(design)
      Object.assign(r, { x: 3, y, heading: 0 })
      run(3, { x: 1 })
      return r.x > HUB_U + 1
    }
    expect(cross(turret, 0.62)).toBe(true)
    expect(cross(dumper, 0.62)).toBe(false)
    expect(cross(dumper, 2.5)).toBe(true)
    expect(cross({ ...turret, bump: false }, 2.5)).toBe(false)
  })
})

describe('physics', () => {
  /** Two robots on a bare floor, in teleop. */
  function pair(one: Design, two: Design, a: object, b: object) {
    const m = new Match(rebuilt, [one, two].map((design, i) => ({ design, alliance: i as 0 | 1, spot: 0, driver: '', bot: false })), sameLuck(3))
    m.phase = 2
    for (let i = 0; i < rebuilt.pieceCount; i++) m.remove(i)
    m.robots.forEach((r, i) => Object.assign(r, { y: 2, heading: 0, held: 0 }, i ? b : a))
    const run = (seconds: number, x: number, x2: number) => {
      for (let i = 0; i < seconds / STEP; i++) {
        m.robots[0].input = { ...NO_INPUT, x }
        m.robots[1].input = { ...NO_INPUT, x: x2 }
        m.step()
      }
    }
    return { a: m.robots[0], b: m.robots[1], run }
  }
  /** Seconds to reach a speed from a stop, on the open floor. */
  const sprint = (design: Design, held: number, speed: number) => {
    const { a, run } = pair(design, turret, { x: 6, y: 0.7, held }, { x: 14 })
    let steps = 0
    for (; a.vx < speed && steps < 200; steps++) run(STEP, 1, 0)
    return steps * STEP
  }

  it('makes a full hopper slower to speed up', () => {
    expect(sprint(dumper, 50, 3)).toBeGreaterThan(sprint(dumper, 0, 3) * 1.08)
  })

  it('lets the wheels push only as hard as they grip', () => {
    // A strong enough motor could reach 2 m/s in 0.17 seconds. The carpet can't hold on that well.
    const strong = { ...turret, accel: 12 }
    expect(2 / sprint({ ...strong, weight: 60 }, 0, 2)).toBeLessThan(1.2 * 9.81)
  })

  it('spins a robot that is hit off to one side, and not one hit square on', () => {
    const spun = (y: number) => {
      const { b, run } = pair(turret, turret, { x: 7, vx: 4 }, { x: 8, y })
      let most = 0
      for (let i = 0; i < 20; i++) {
        run(STEP, 1, 0)
        most = Math.max(most, Math.abs(b.spin))
      }
      return most
    }
    expect(spun(2)).toBeLessThan(0.1)
    expect(spun(2.5)).toBeGreaterThan(1.5)
  })

  it('never makes speed out of nothing in a crash', () => {
    const { a, b, run } = pair(turret, { ...turret, weight: 70 }, { x: 7, vx: 4 }, { x: 7.95, vx: -2, heading: 0.3 })
    const [ma, mb] = [massOf(a), massOf(b)]
    const before = ma * a.vx ** 2 + mb * b.vx ** 2
    run(0.15, 1, -1)
    expect(ma * (a.vx ** 2 + a.vy ** 2) + mb * (b.vx ** 2 + b.vy ** 2)).toBeLessThan(before)
  })

  it('has the heavier robot win a pushing match, and equal ones go nowhere', () => {
    const shove = (weight: number) => {
      const { a, run } = pair({ ...turret, weight: 115 }, { ...turret, weight }, { x: 7 }, { x: 7.87, heading: Math.PI })
      run(1.5, 1, -1)
      return a.x - 7
    }
    expect(Math.abs(shove(115))).toBeLessThan(0.1)
    expect(shove(70)).toBeGreaterThan(0.5)
  })

  it('sags the battery when the robot speeds up, but not to where the robot shuts off', () => {
    for (const design of STARTERS) {
      const { a, run } = pair(design, turret, { x: 6, y: 0.7 }, { x: 14 })
      let low = 13
      for (let i = 0; i < 40; i++) {
        run(STEP, 1, 0)
        low = Math.min(low, a.volts)
      }
      expect(low).toBeLessThan(11)
      expect(low).toBeGreaterThan(6.75)
    }
  })

  it('takes a robot over the bump and back down to the floor', () => {
    const { a, run } = pair(turret, turret, { x: 2.6, y: 2.5 }, { x: 14 })
    let top = 0
    for (let i = 0; i < 90; i++) {
      run(STEP, 1, 0)
      top = Math.max(top, a.z)
    }
    expect(top).toBeGreaterThan(0.06)
    expect(top).toBeLessThan(0.3)
    expect(a.z).toBe(0)
  })

  it('slows a robot that plows through a lot of fuel', () => {
    const after = (fuel: boolean) => {
      const { m, r, run } = solo({ ...turret, accel: 5 })
      if (!fuel) for (let i = 0; i < rebuilt.pieceCount; i++) m.remove(i)
      Object.assign(r, { x: 6.2, y: rebuilt.width / 2, heading: 0 })
      run(0.8, { x: 1 })
      return r.x
    }
    expect(after(true)).toBeLessThan(after(false) - 0.03)
  })
})

describe('fuel', () => {
  it('is never lost or made, through a whole match', () => {
    const m = new Match(rebuilt, STARTERS.slice(5, 11).map((design, i) => ({ design, alliance: i < 3 ? 0 : 1, spot: i % 3, driver: '', bot: true })), sameLuck(1))
    while (!m.over) {
      m.step()
      if (Math.floor(m.time) !== Math.floor(m.time - STEP)) expect(pieces(m)).toBe(rebuilt.pieceCount)
    }
    expect(m.robots.reduce((sum, r) => sum + r.held, 0)).toBeLessThanOrEqual(m.spare.length)
    expect(m.total(0) + m.total(1)).toBeGreaterThan(100)
  }, 30_000)

  it('is picked up only while the intake is out, up to what fits', () => {
    const { m, r, run } = solo({ ...climber, capacity: 10 })
    Object.assign(r, { x: 6.2, y: rebuilt.width / 2, heading: 0, held: 0 })
    m.spare = []
    run(0.6, { x: 0.5 })
    expect(r.held).toBe(0)
    run(2.5, { x: 0.5, intake: true })
    expect(r.held).toBe(10)
  })

  it('drops into a target from any range a robot can shoot', () => {
    for (const d of [1.5, 3, 5, 8]) expect(throwAt(d, 0.5, HUB_TOP).speed).toBeLessThan(16)
  })
})

describe('shooters', () => {
  const near = { x: HUB_U - 2.5, y: rebuilt.width / 2, heading: 0 }
  const scores = (design: Design, input: Partial<Input>, at: object = near) => {
    const { m, r, run } = solo(design)
    m.phaseTime = 1
    Object.assign(r, at)
    run(2.5, { shoot: true, ...input })
    return { scored: m.score[0].pieces, note: r.note, held: r.held }
  }
  const shooter = (change: Partial<Design['shooter']>): Design => ({ ...turret, shooter: { ...turret.shooter, ...change } })

  it('wait to spin up', () => {
    const { r, run } = solo(shooter({ spinUp: 1 }))
    Object.assign(r, near)
    run(0.8, { shoot: true })
    expect(r).toMatchObject({ held: 8, note: 'Speeding up the shooter' })
    run(0.5, { shoot: true })
    expect(r.held).toBeLessThan(8)
  })

  it('slow down with each shot, so one that recovers slowly shoots slower than it feeds', () => {
    const left = (spinUp: number) => {
      const { m, r, run } = solo({ ...shooter({ spinUp, perSecond: 15 }), capacity: 28 })
      for (let i = 0; i < rebuilt.pieceCount && m.spare.length < 28; i++) {
        if (m.state[i] !== FREE) continue
        m.remove(i)
        m.spare.push(i)
      }
      Object.assign(r, { ...near, held: 28, spun: 1 })
      run(1, { shoot: true })
      return r.held
    }
    expect(left(2)).toBeGreaterThan(left(0.3) + 4)
  })

  it('that have to stop hold their fire while driving', () => {
    const { r, run } = solo(shooter({ moving: false }))
    Object.assign(r, { ...near, y: 2.6 })
    run(0.6, { y: 0.4 })
    run(0.5, { y: 0.4, shoot: true })
    expect(r).toMatchObject({ held: 8, note: 'Stop to shoot' })
  })

  it('on a turret stop at the end of its range', () => {
    expect(scores(shooter({ turretRange: 180 }), {}, { ...near, heading: Math.PI })).toMatchObject({ held: 8, note: "The turret can't turn that far. Turn the robot" })
    expect(scores(shooter({ turretRange: 180 }), {}).scored).toBeGreaterThanOrEqual(6)
    expect(scores(shooter({ turretRange: 180, faces: 'back' }), {}, { ...near, heading: Math.PI, turret: Math.PI }).scored).toBeGreaterThanOrEqual(6)
    expect(scores(shooter({ turrets: 2 }), {}).scored).toBeGreaterThanOrEqual(6)
  })
})

describe('a hopper that expands', () => {
  const tall = STARTERS.find((d) => d.expands > 0)!
  const down = frameFuel({ ...tall, expands: 0 })
  it('makes the robot too tall for the trench only once it is up', () => {
    expect(heightWith(tall, down)).toBe(tall.height)
    expect(heightWith(tall, down + 1)).toBe(tall.height + tall.expands)
    const cross = (held: number) => {
      const { r, run } = solo(tall)
      Object.assign(r, { x: 3, y: 0.64, heading: 0, held })
      run(3, { x: 1 })
      return r.x > HUB_U + 1
    }
    expect(cross(down)).toBe(true)
    expect(cross(down + 1)).toBe(false)
  })
})

describe('a hopper that slides out with the intake', () => {
  it('stays out until the fuel fits without it', () => {
    const { r, run } = solo(dumper)
    const full = frameFuel(dumper) + 5
    expect(needsFront(dumper, full)).toBe(true)
    Object.assign(r, { x: 7, y: 4, held: full })
    run(1, {})
    expect(r.intake).toBe(1)
    r.held = 10
    run(1, {})
    expect(r.intake).toBe(0)
  })
})

describe('flight', () => {
  it('matches a calculation with steps 100 times smaller', () => {
    for (const d of [2, 4, 6]) {
      const { speed, lift } = throwAt(d, 0.5, HUB_TOP)
      const { m } = solo(turret)
      Object.assign(m.robots[0], { x: 15, y: 0.7 })
      // Alongside the field's middle, clear of everything.
      const row = [...m.state.keys()].find((i) => m.state[i] === FREE)!
      for (let i = 0; i < rebuilt.pieceCount; i++) if (i !== row) m.remove(i)
      m.place(row, 5.6, 4.03, 0.9, speed * Math.cos(lift), 0, speed * Math.sin(lift))
      let [x, z, vx, vz] = [5.6, 0.9, speed * Math.cos(lift), speed * Math.sin(lift)]
      const steps = 40
      for (let k = 0; k < steps; k++) {
        m.step()
        for (let q = 0; q < 100; q++) {
          const dt = STEP / 100
          const v = Math.hypot(vx, vz)
          vx -= 0.023 * v * vx * dt
          vz -= (0.023 * v * vz + 9.81) * dt
          x += vx * dt
          z += vz * dt
        }
      }
      expect(Math.abs(m.px[row] - x)).toBeLessThan(0.06)
      expect(Math.abs(m.pz[row] - z)).toBeLessThan(0.08)
    }
  })
})

describe('scoring', () => {
  it('counts shots into a hub that is on, and nothing into one that is off', () => {
    const shoot = (dark: number) => {
      const { m, r, run } = solo(turret)
      m.game.darkFirst = dark
      m.phaseTime = 12
      Object.assign(r, { x: HUB_U - 2.5, y: rebuilt.width / 2, heading: 0 })
      run(4, { shoot: true })
      expect(r.held).toBe(0)
      return m.score[0].pieces
    }
    expect(shoot(1)).toBeGreaterThanOrEqual(6)
    // The hub went off 2 seconds before, so nothing counts.
    expect(shoot(0)).toBe(0)
  })

  it('switches the hubs by turns, starting with whoever won auto', () => {
    const { m } = solo(turret)
    m.game.darkFirst = 0
    const at = (t: number) => {
      m.phaseTime = t
      return [hubOn(m, 0), hubOn(m, 1)]
    }
    expect(at(5)).toEqual([true, true])
    expect(at(20)).toEqual([false, true])
    expect(at(45)).toEqual([true, false])
    expect(at(120)).toEqual([true, true])
  })

  it('gives climb points for the level a robot is on at the time', () => {
    const { m, r, run } = solo(climber)
    Object.assign(r, { x: 1.7, y: TOWER_V, heading: Math.PI })
    run(climber.climb.seconds + 0.5, { climb: true })
    expect(m.score[0].climb).toBe(30)
    run(climber.climb.seconds, { x: 1 })
    expect(m.score[0].climb).toBe(0)
  })
})

describe('snapshots', () => {
  it('arrive as they were sent, to the nearest few millimetres', () => {
    const { m, r, run } = solo(turret, { x: 0.5, shoot: true })
    run(1)
    const s = readSnapshot(writeSnapshot(m, [42], null))
    expect(s.robots[0].x).toBeCloseTo(r.x, 2)
    expect(s.robots[0].volts).toBeCloseTo(r.volts, 1)
    r.steer.forEach((angle, k) => expect(s.robots[0].steer[k]).toBeCloseTo(angle, 3))
    expect(s.robots[0]).toMatchObject({ held: r.held, note: r.note, ack: 42 })
    expect(s.pieces.length / 4).toBe(rebuilt.pieceCount)
  })
})

describe('readClientMessage', () => {
  it('ignores junk and keeps inputs within limits', () => {
    for (const junk of ['', '{', '5', 'null', '{"t":"hack"}', '{"t":"input","n":-1,"input":{}}']) expect(readClientMessage(junk)).toBeNull()
    expect(readClientMessage('{"t":"input","n":1,"input":{"x":99,"y":"a","shoot":1}}')).toEqual({ t: 'input', n: 1, input: { x: 1, y: 0, turn: 0, intake: false, shoot: false, climb: false } })
  })
})

describe('Room', () => {
  function room() {
    const got: Record<string, (ServerMessage | ArrayBuffer)[]> = { ann: [], bo: [] }
    const r = new Room('ABCD', rebuilt, (id, message) => got[id].push(message))
    r.join('ann', 'Ann', turret)
    r.join('bo', 'Bo', dumper)
    return { r, got }
  }

  it('seats two friends on opposite sides, and gives each spot to one person', () => {
    const { r, got } = room()
    expect(r.players.map((p) => p.seat?.alliance)).toEqual([0, 1])
    r.handle('bo', { t: 'sit', seat: { alliance: 0, spot: 0 } })
    expect(got.bo.at(-1)).toMatchObject({ t: 'error' })
    expect(r.players[1].seat?.alliance).toBe(1)
  })

  it('lets only the host start, and fills empty spots with bots', () => {
    const { r } = room()
    r.handle('bo', { t: 'start', bots: true })
    expect(r.match).toBeNull()
    r.handle('ann', { t: 'start', bots: true })
    expect(r.match?.robots.map((x) => x.bot)).toEqual([false, true, true, false, true, true])
  })

  it('moves only your own robot, and hands it to a bot when you leave', () => {
    const { r } = room()
    r.handle('ann', { t: 'start', bots: false })
    r.handle('bo', { t: 'input', n: 1, input: { ...NO_INPUT, x: 1 } })
    expect(r.match?.robots.map((x) => x.input.x)).toEqual([0, 1])
    r.leave('bo')
    expect(r.match?.robots[1].bot).toBe(true)
  })

  it('refuses a design that breaks the rules', () => {
    const { r } = room()
    r.handle('bo', { t: 'design', design: { ...turret, speed: 50 } })
    expect(r.players[1].design.speed).toBe(dumper.speed)
  })
})

describe('trialMatch', () => {
  it('comes out the same every time, so two robots can be compared', () => {
    expect(trialMatch(rebuilt, turret, 1)).toEqual(trialMatch(rebuilt, turret, 1))
  }, 30_000)
})

describe('the instructions for Claude', () => {
  it('match the page at public/match-sim-robots.md', async () => {
    await expect(guide()).toMatchFileSnapshot('../../../../public/match-sim-robots.md')
  })

  it('show an example that works', () => {
    const example = guide().split('```json')[1].split('```')[0]
    expect(readDesignText(example).ok).toBe(true)
  })
})

it('uses inches the way everyone else does', () => expect(INCH * 12).toBeCloseTo(0.3048))
