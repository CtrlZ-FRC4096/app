/**
 * The page's side of a match: it sends what you press, and works out where
 * everything is right now from the snapshots that come back.
 *
 * Snapshots take a moment to arrive, so other robots and fuel are shown
 * sliding between the last two. Your own robot is moved straight away by the
 * same engine the server uses, then nudged to match what the server says, so
 * driving feels the same online as it does alone.
 */
import type { Design } from '../engine/design.ts'
import { GAMES } from '../engine/games.ts'
import { ground } from '../engine/drivetrain.ts'
import { FREE, Match, NO_INPUT, STEP, wrap, type Input } from '../engine/match.ts'
import type { GamePack } from '../engine/pack.ts'
import { SNAPSHOT_RATE, readSnapshot, type ClientMessage, type MatchRobot, type Player, type RobotState, type ServerMessage, type Snapshot } from '../engine/protocol.ts'
import { Room } from '../engine/room.ts'
import type { Pose } from './robot.ts'

export interface Lobby {
  room: string
  you: string
  host: string
  playing: boolean
  players: Player[]
}

export interface Hud {
  phase: string
  secondsLeft: number
  over: boolean
  score: { total: number; pieces: number; climb: number }[]
  status: { live: boolean; text: string }[]
  robots: { driver: string; alliance: number; scored: number; mine: boolean }[]
  mine: { held: number; capacity: number; note: string; volts: number } | null
  /** Thousandths of a second for a press to reach the server and come back. */
  delay: number | null
}

interface Link {
  send(message: ClientMessage): void
  close(): void
}

const GAP = 1000 / SNAPSHOT_RATE

export class Session {
  lobby: Lobby | null = null
  lineup: MatchRobot[] = []
  /** Which robot in the lineup is yours, or -1 when you're watching. */
  mine = -1
  pack: GamePack | null = null
  match: Match | null = null
  /** Changes with every new match, so the picture knows to start over. */
  number = 0
  poses: Pose[] = []
  firing: boolean[] = []
  /** Where to draw each piece: x, y, z in turn. z is below 0 when it's off the field. */
  pieces = new Float32Array(0)
  private onChange: () => void = () => {}
  private onProblem: (text: string) => void = () => {}
  private onClosed: () => void = () => {}
  private paused = false

  private link: Link | null = null
  private from: RobotState[] = []
  private to: RobotState[] = []
  private fromPieces = new Float32Array(0)
  private toPieces = new Float32Array(0)
  private arrived = 0
  private n = 0
  private pending: { n: number; input: Input; at: number }[] = []
  private owed = 0
  private last = 0
  private offX = 0
  private offY = 0
  private offTurn = 0
  private delay: number | null = null
  private online = false
  private finished = false

  /** Plays in this browser, with no server. */
  static alone(name: string, design: Design, bots: boolean): Session {
    const s = new Session()
    const room = new Room('', GAMES[0], (_id, message) => s.receive(message))
    let last = performance.now()
    let owed = 0
    const timer = setInterval(() => {
      const now = performance.now()
      owed = Math.min(owed + (now - last) / 1000, 0.1)
      last = now
      if (s.paused) owed = 0
      for (; owed >= STEP; owed -= STEP) room.step()
    }, 6)
    s.link = { send: (m) => room.handle('me', m), close: () => clearInterval(timer) }
    // Let the page hook up its listeners first.
    queueMicrotask(() => {
      const problem = room.join('me', name, design)
      if (problem) s.onProblem(problem)
      else room.handle('me', { t: 'start', bots })
    })
    return s
  }
  /** Joins a match on the server, or starts one when there's no code. */
  static online(address: string, code: string, name: string, token: string, design: Design): Session {
    const s = new Session()
    s.online = true
    const socket = new WebSocket(address)
    socket.binaryType = 'arraybuffer'
    let refused = false
    socket.onopen = () => socket.send(JSON.stringify({ t: 'join', room: code, name, token, design } satisfies ClientMessage))
    socket.onmessage = (event: MessageEvent<string | ArrayBuffer>) => {
      const message = typeof event.data === 'string' ? (JSON.parse(event.data) as ServerMessage) : event.data
      if (!(message instanceof ArrayBuffer) && message.t === 'error' && !s.lobby) refused = true
      s.receive(message)
    }
    socket.onclose = () => {
      if (s.finished) return
      if (!refused) s.onProblem(s.lobby ? 'The connection to the match dropped.' : "Couldn't reach the match server. It may be off. You can still play alone.")
      s.onClosed()
    }
    s.link = {
      send: (m) => {
        if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(m))
      },
      close: () => socket.close(),
    }
    return s
  }

  /** Hears about changes to the lobby, anything that goes wrong, and the end of the connection. Gives back a function to stop. */
  listen(to: { change: () => void; problem: (text: string) => void; closed: () => void }): () => void {
    this.onChange = to.change
    this.onProblem = to.problem
    this.onClosed = to.closed
    return () => {
      this.onChange = this.onClosed = () => {}
      this.onProblem = () => {}
    }
  }

  /** Stops the clock. Only for playing alone: nobody else is waiting. */
  pause(on: boolean) {
    this.paused = on && !this.online
  }

  send(message: ClientMessage) {
    this.link?.send(message)
  }

  close() {
    this.finished = true
    this.link?.close()
  }

  private receive(message: ServerMessage | ArrayBuffer) {
    if (message instanceof ArrayBuffer) return this.takeSnapshot(readSnapshot(message))
    if (message.t === 'error') return this.onProblem(message.text)
    if (message.t === 'lobby') {
      this.lobby = message
      this.onChange()
    } else if (message.t === 'match') {
      const pack = GAMES.find((g) => g.id === message.game)
      if (!pack) return this.onProblem('This match is a game your page is too old for. Reload the page.')
      this.pack = pack
      this.lineup = message.robots
      this.mine = message.robots.findIndex((r) => r.player !== null && r.player === (this.lobby?.you ?? 'me'))
      this.match = new Match(pack, message.robots.map((r) => ({ ...r, bot: false })))
      this.pieces = new Float32Array(pack.pieceCount * 3).fill(-1)
      this.fromPieces = this.pieces.slice()
      this.toPieces = this.pieces.slice()
      this.poses = message.robots.map((_, k) => ({ x: this.match!.robots[k].x, y: this.match!.robots[k].y, z: 0, heading: this.match!.robots[k].heading, turret: 0, intake: 0, held: 0, climbed: 0, noseUp: 0, leftUp: 0, steer: [0, 0, 0, 0] }))
      this.firing = message.robots.map(() => false)
      this.from = this.to = []
      this.pending = []
      this.n = 0
      this.offX = this.offY = this.offTurn = 0
      this.number++
      this.onChange()
    } else if (this.match) this.match.game = message.game
  }

  private takeSnapshot(s: Snapshot) {
    const m = this.match
    if (!m) return
    const first = this.to.length === 0
    this.from = first ? s.robots : this.to
    this.to = s.robots
    // Start the next slide from where each piece is drawn now, so late snapshots never make them jump back.
    this.fromPieces.set(first ? this.toPieces : this.pieces)
    for (let k = 0; k < s.pieces.length; k += 4) {
      const i = s.pieces[k] * 3
      const appears = this.toPieces[i + 2] < 0 || s.pieces[k + 3] < 0
      this.toPieces[i] = s.pieces[k + 1]
      this.toPieces[i + 1] = s.pieces[k + 2]
      this.toPieces[i + 2] = s.pieces[k + 3]
      if (appears || first) for (let j = 0; j < 3; j++) this.fromPieces[i + j] = this.toPieces[i + j]
      m.state[s.pieces[k]] = s.pieces[k + 3] < 0 ? 1 : FREE
    }
    this.arrived = performance.now()
    m.phase = s.phase
    m.phaseTime = s.phaseTime
    m.over = s.over
    s.score.forEach((score, a) => (m.score[a] = score))
    s.robots.forEach((state, k) => {
      const { ack: _ack, ...rest } = state
      const r = m.robots[k]
      const before = { x: r.x, y: r.y, heading: r.heading }
      Object.assign(r, rest)
      if (k !== this.mine || !this.driving()) return
      const sent = this.pending.find((p) => p.n === state.ack)
      if (sent) this.delay = (this.delay ?? 0) * 0.9 + (this.arrived - sent.at) * (this.delay === null ? 1 : 0.1)
      // Do over what I've pressed since the moment this snapshot shows.
      this.pending = this.pending.filter((p) => p.n > state.ack)
      for (const p of this.pending) {
        r.input = p.input
        m.predict(r)
      }
      // Slide to the right place instead of jumping, unless it's far off.
      if (Math.hypot(before.x - r.x, before.y - r.y) < 0.8) {
        this.offX += before.x - r.x
        this.offY += before.y - r.y
        this.offTurn += wrap(before.heading - r.heading)
      } else this.offX = this.offY = this.offTurn = 0
    })
  }

  /** Whether your presses move your robot right now: in auto and teleop, but not between them. */
  driving(): boolean {
    const m = this.match
    return m !== null && this.mine >= 0 && !m.over && m.pack.phases[m.phase].id !== 'pause'
  }

  /** Moves everything to where it should be drawn now. */
  frame(input: Input) {
    const now = performance.now()
    const dt = Math.min(0.05, (now - this.last) / 1000)
    this.last = now
    const m = this.match
    if (!m || this.to.length === 0 || this.paused) return dt
    const me = m.robots[this.mine]
    if (this.driving() && me) {
      this.owed = Math.min(this.owed + dt, 0.1)
      while (this.owed >= STEP) {
        this.owed -= STEP
        this.n++
        me.input = input
        m.predict(me)
        this.pending.push({ n: this.n, input, at: now })
        if (this.pending.length > 90) this.pending.shift()
        if (this.n % 2 === 0) this.send({ t: 'input', n: this.n, input })
      }
    } else if (me) me.input = NO_INPUT
    const f = Math.min(1.25, (now - this.arrived) / GAP)
    const mix = (a: number, b: number) => a + (b - a) * f
    this.to.forEach((b, k) => {
      const a = this.from[k]
      const p = this.poses[k]
      if (k === this.mine && this.driving()) {
        const fade = Math.exp(-dt * 12)
        this.offX *= fade
        this.offY *= fade
        this.offTurn *= fade
        p.x = me.x + this.offX
        p.y = me.y + this.offY
        p.heading = me.heading + this.offTurn
        p.z = me.z
      } else {
        p.x = mix(a.x, b.x)
        p.y = mix(a.y, b.y)
        p.z = mix(a.z, b.z)
        p.heading = a.heading + wrap(b.heading - a.heading) * f
      }
      p.turret = a.turret + wrap(b.turret - a.turret) * f
      p.intake = mix(a.intake, b.intake)
      p.climbed = mix(a.climbed, b.climbed)
      p.held = b.held
      // Lean with the bump, smoothly.
      const under = ground(m.pack, { x: p.x, y: p.y, heading: p.heading, wheels: m.robots[k].wheels })
      const ease = Math.min(1, dt * 18)
      p.noseUp += (under.noseUp - p.noseUp) * ease
      p.leftUp += (under.leftUp - p.leftUp) * ease
      p.steer = k === this.mine && this.driving() ? me.steer : b.steer
      this.firing[k] = b.firing
    })
    const g = Math.min(1, f)
    for (let i = 0; i < this.pieces.length; i++) this.pieces[i] = this.fromPieces[i] + (this.toPieces[i] - this.fromPieces[i]) * g
    return dt
  }

  hud(): Hud | null {
    const m = this.match
    if (!m) return null
    const phase = m.pack.phases[m.phase]
    const later = m.pack.phases.slice(m.phase + 1).filter((p) => p.id === phase.id)
    const me = this.to[this.mine]
    return {
      phase: m.over ? 'Final' : phase.name,
      secondsLeft: m.over ? 0 : Math.ceil(phase.seconds - m.phaseTime + later.reduce((sum, p) => sum + p.seconds, 0)),
      over: m.over,
      score: m.score.map((s) => ({ total: s.pieces + s.climb, pieces: s.pieces, climb: s.climb })),
      status: ([0, 1] as const).map((a) => m.pack.status(m, a)),
      robots: this.lineup.map((r, k) => ({ driver: r.driver, alliance: r.alliance, scored: this.to[k]?.scored ?? 0, mine: k === this.mine })),
      mine: me ? { held: me.held, capacity: this.lineup[this.mine].design.capacity, note: me.note, volts: me.volts } : null,
      delay: this.online ? this.delay : null,
    }
  }
}
