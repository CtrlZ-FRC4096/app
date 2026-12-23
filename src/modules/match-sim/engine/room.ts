/**
 * A room: the people in it, the seats they've picked, and the match they're
 * playing. The match server keeps one for each room code. Playing alone uses
 * one inside the browser.
 */
import { readDesign, STARTERS } from './design.ts'
import { Match, NO_INPUT, STEP } from './match.ts'
import type { Alliance, GamePack } from './pack.ts'
import { SNAPSHOT_RATE, Sent, writeSnapshot, type ClientMessage, type MatchRobot, type Player, type ServerMessage } from './protocol.ts'

/** How a room sends something to one player. */
export type Send = (player: string, message: ServerMessage | ArrayBuffer) => void

export const MAX_PLAYERS = 16
const STEPS_PER_SNAPSHOT = Math.round(1 / STEP / SNAPSHOT_RATE)

export class Room {
  code: string
  players: Player[] = []
  match: Match | null = null
  private pack: GamePack
  private send: Send
  private lineup: MatchRobot[] = []
  private acks: number[] = []
  private sent: Sent | null = null
  private steps = 0
  private gameSent = ''

  constructor(code: string, pack: GamePack, send: Send) {
    this.code = code
    this.pack = pack
    this.send = send
  }

  /** Adds a player. Gives back what went wrong, or null. */
  join(id: string, name: string, design: unknown): string | null {
    if (this.players.length >= MAX_PLAYERS) return 'This match is full.'
    const checked = readDesign(design)
    if (!checked.ok) return checked.error
    this.players.push({ id, name: name || 'Driver', seat: this.firstFreeSeat(), design: checked.value })
    this.tellLobby()
    if (this.match) {
      // Joined during a match: watch it.
      this.send(id, { t: 'match', game: this.pack.id, robots: this.lineup })
      this.send(id, { t: 'game', game: this.match.game })
      this.send(id, writeSnapshot(this.match, this.acks, null))
    }
    return null
  }

  leave(id: string) {
    this.players = this.players.filter((p) => p.id !== id)
    const k = this.lineup.findIndex((r) => r.player === id)
    if (this.match && k >= 0) {
      // A bot takes over, so the match can go on.
      this.lineup[k].player = null
      this.match.robots[k].bot = true
    }
    if (this.players.length === 0) this.match = null
    this.tellLobby()
  }

  handle(id: string, message: ClientMessage) {
    const me = this.players.find((p) => p.id === id)
    if (!me) return
    const isHost = this.players[0].id === id
    switch (message.t) {
      case 'input': {
        const k = this.lineup.findIndex((r) => r.player === id)
        if (!this.match || k < 0 || message.n <= this.acks[k]) return
        this.acks[k] = message.n
        this.match.robots[k].input = message.input
        return
      }
      case 'sit': {
        const seat = message.seat
        if (seat && this.players.some((p) => p !== me && p.seat?.alliance === seat.alliance && p.seat.spot === seat.spot)) {
          this.send(id, { t: 'error', text: 'Someone is already in that spot. Pick another.' })
          return
        }
        me.seat = seat
        break
      }
      case 'design': {
        const checked = readDesign(message.design)
        if (!checked.ok) {
          this.send(id, { t: 'error', text: checked.error })
          return
        }
        me.design = checked.value
        break
      }
      case 'start':
        if (!isHost) this.send(id, { t: 'error', text: `Only ${this.players[0].name} can start the match.` })
        else this.start(message.bots)
        return
      case 'stop':
        if (!isHost) return
        this.match = null
        break
      default:
        return
    }
    this.tellLobby()
  }

  private start(bots: boolean) {
    const lineup: MatchRobot[] = this.players.flatMap((p) => (p.seat ? [{ ...p.seat, design: p.design, driver: p.name, player: p.id }] : []))
    if (bots) {
      // A different mix of robots each match.
      const mix = STARTERS.map((design) => ({ design, order: Math.random() })).sort((a, b) => a.order - b.order)
      let next = 0
      for (const alliance of [0, 1] as const) {
        for (let spot = 0; spot < 3; spot++) {
          if (lineup.some((r) => r.alliance === alliance && r.spot === spot)) continue
          const design = mix[next++ % mix.length].design
          lineup.push({ alliance, spot, design, driver: `${design.name} bot`, player: null })
        }
      }
    }
    if (lineup.length === 0) {
      this.send(this.players[0].id, { t: 'error', text: 'Pick a spot first, or add bots.' })
      return
    }
    lineup.sort((a, b) => a.alliance - b.alliance || a.spot - b.spot)
    this.lineup = lineup
    this.acks = lineup.map(() => 0)
    this.match = new Match(this.pack, lineup.map((r) => ({ ...r, bot: r.player === null })))
    this.sent = new Sent(this.pack.pieceCount)
    this.steps = 0
    this.gameSent = ''
    this.tell({ t: 'match', game: this.pack.id, robots: lineup })
    this.tellLobby()
  }

  /** Moves the match on by one step, and sends a snapshot when one is due. */
  step() {
    const m = this.match
    if (!m) return
    m.step()
    // Keep going a few seconds after the end, so fuel in the air still lands.
    if (m.over && m.phaseTime > 0 && this.steps > 0 && m.time > total(this.pack) + 6) {
      this.match = null
      this.tellLobby()
      return
    }
    const game = JSON.stringify(m.game)
    if (game !== this.gameSent) {
      this.gameSent = game
      this.tell({ t: 'game', game: m.game })
    }
    if (this.steps++ % STEPS_PER_SNAPSHOT === 0) this.tell(writeSnapshot(m, this.acks, this.sent))
  }

  /** Sends every piece again, for anyone who missed a snapshot. */
  resync() {
    if (this.match) this.tell(writeSnapshot(this.match, this.acks, null))
  }

  /** Stops a robot whose driver has gone quiet, like when their connection drops. */
  quiet(id: string) {
    const k = this.lineup.findIndex((r) => r.player === id)
    if (this.match && k >= 0) this.match.robots[k].input = NO_INPUT
  }

  private firstFreeSeat() {
    // Fill the alliances evenly, so two friends start on opposite sides.
    for (const [alliance, spot] of [[0, 0], [1, 0], [0, 1], [1, 1], [0, 2], [1, 2]] as [Alliance, number][]) {
      if (!this.players.some((p) => p.seat?.alliance === alliance && p.seat.spot === spot)) return { alliance, spot }
    }
    return null
  }

  private tell(message: ServerMessage | ArrayBuffer) {
    for (const p of this.players) this.send(p.id, message)
  }

  private tellLobby() {
    for (const p of this.players) {
      this.send(p.id, { t: 'lobby', room: this.code, you: p.id, host: this.players[0].id, playing: this.match !== null, players: this.players })
    }
  }
}

const total = (pack: GamePack) => pack.phases.reduce((sum, p) => sum + p.seconds, 0)
