/**
 * The match server: runs live matches for the Match simulator module, so
 * people on different computers can play together. It uses the same engine as
 * the page (src/modules/match-sim/engine/). Setup is in README.md.
 *
 * It keeps nothing: rooms live in memory and disappear when everyone leaves.
 * It has no database password or secret key either. To check someone is on
 * the team, it asks the team database using that person's own sign-in.
 */
import { randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import { WebSocketServer, type WebSocket } from 'ws'
import { currentGame } from '../src/modules/match-sim/engine/games.ts'
import { STEP } from '../src/modules/match-sim/engine/match.ts'
import { readClientMessage, type ServerMessage } from '../src/modules/match-sim/engine/protocol.ts'
import { Room } from '../src/modules/match-sim/engine/room.ts'

const PORT = Number(process.env.PORT ?? 8787)
const HOST = process.env.HOST ?? '127.0.0.1'
const SUPABASE_URL = process.env.SUPABASE_URL?.replace(/\/$/, '')
const SUPABASE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY
/** Lets anyone in without signing in. Only for trying it on your own computer. */
const OPEN = process.env.ALLOW_ANYONE === '1'
const ORIGINS = (process.env.ALLOWED_ORIGINS ?? 'https://ctrlz-frc4096.github.io,https://app.team4096.org').split(',').map((o) => o.trim())
const MAX_ROOMS = Number(process.env.MAX_ROOMS ?? 8)
/** The most messages one player may send in a second, and the longest one (a design with a big custom body). */
const MAX_PER_SECOND = 90
const MAX_MESSAGE = 64 * 1024
/** A player who sends nothing for this long has their robot stopped. */
const QUIET_MS = 1000

if (!OPEN && !(SUPABASE_URL && SUPABASE_KEY)) {
  console.error('Set SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY, or ALLOW_ANYONE=1 to try it on your own computer. See sim-server/README.md.')
  process.exit(1)
}

interface Client {
  id: string
  socket: WebSocket
  room: Room | null
  joining: boolean
  lastInput: number
  count: number
  alive: boolean
}
const clients = new Map<string, Client>()
const rooms = new Map<string, Room>()

/** The person's name if they're on the team, or null. The database's own rules decide what their sign-in can read. */
async function memberName(token: string): Promise<string | null> {
  if (!token) return null
  const headers = { apikey: SUPABASE_KEY!, authorization: `Bearer ${token}` }
  const who = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers, signal: AbortSignal.timeout(8000) })
  if (!who.ok) return null
  const { id } = (await who.json()) as { id?: string }
  if (!id) return null
  const row = await fetch(`${SUPABASE_URL}/rest/v1/members?id=eq.${encodeURIComponent(id)}&select=name,active`, { headers, signal: AbortSignal.timeout(8000) })
  if (!row.ok) return null
  const [member] = (await row.json()) as { name: string; active: boolean }[]
  return member?.active ? member.name : null
}

function send(id: string, message: ServerMessage | ArrayBuffer) {
  const socket = clients.get(id)?.socket
  if (!socket || socket.readyState !== socket.OPEN) return
  // On a slow connection, skip snapshots instead of falling further behind.
  // The regular full snapshot below puts any skipped pieces right.
  if (message instanceof ArrayBuffer) {
    if (socket.bufferedAmount < 128 * 1024) socket.send(message)
  } else socket.send(JSON.stringify(message))
}

/** Room codes with no letters that look like others. */
function newCode(): string {
  const letters = 'ABCDEFGHJKMNPQRSTUVWXYZ'
  for (;;) {
    const code = [...randomBytes(4)].map((b) => letters[b % letters.length]).join('')
    if (!rooms.has(code)) return code
  }
}

async function join(client: Client, message: { room: string; name: string; token: string; design: unknown }) {
  if (client.room || client.joining) return
  client.joining = true
  try {
    const name = OPEN ? message.name : await memberName(message.token)
    if (clients.get(client.id) !== client) return
    if (!name) return refuse(client, "The match server couldn't check that you're on the team. Sign out, sign in again, and try once more.")
    let room = rooms.get(message.room)
    if (message.room && !room) return refuse(client, `There's no match called ${message.room} right now. Check the code, or start a new one.`)
    if (!room) {
      if (rooms.size >= MAX_ROOMS) return refuse(client, 'The match server is full. Join a match someone has open, or try again later.')
      const code = newCode()
      room = new Room(code, currentGame, send)
      rooms.set(code, room)
    }
    client.room = room
    const problem = room.join(client.id, name, message.design)
    if (problem) {
      client.room = null
      refuse(client, problem)
      if (room.players.length === 0) rooms.delete(room.code)
    }
  } catch (error) {
    console.error('Join failed:', error instanceof Error ? error.message : error)
    refuse(client, "The match server couldn't reach the team database. Try again in a minute.")
  } finally {
    client.joining = false
  }
}

function refuse(client: Client, text: string) {
  send(client.id, { t: 'error', text })
  client.socket.close(1008)
}

const http = createServer((request, response) => {
  // For checking it's up: https://<address>/health
  const ok = request.url === '/health'
  response.writeHead(ok ? 200 : 404, { 'content-type': 'application/json' })
  response.end(JSON.stringify(ok ? { ok: true, matches: rooms.size, players: clients.size } : { ok: false }))
})

const server = new WebSocketServer({
  server: http,
  maxPayload: MAX_MESSAGE,
  verifyClient: ({ origin }: { origin: string }) => OPEN || ORIGINS.includes(origin),
})

server.on('connection', (socket) => {
  if (clients.size >= MAX_ROOMS * 16) return socket.close(1013)
  const client: Client = { id: randomBytes(8).toString('hex'), socket, room: null, joining: false, lastInput: 0, count: 0, alive: true }
  clients.set(client.id, client)
  socket.on('pong', () => (client.alive = true))
  socket.on('error', () => socket.terminate())
  socket.on('message', (data, binary) => {
    if (++client.count > MAX_PER_SECOND) return
    const message = binary ? null : readClientMessage(String(data))
    if (!message) return
    if (message.t === 'join') void join(client, message)
    else client.room?.handle(client.id, message)
    if (message.t === 'input') client.lastInput = Date.now()
  })
  socket.on('close', () => {
    clients.delete(client.id)
    client.room?.leave(client.id)
    if (client.room?.players.length === 0) rooms.delete(client.room.code)
  })
})

// The clock. Steps are always the same length, so if the computer is busy it
// catches up a little, and slows the match down instead of skipping.
let last = performance.now()
let owed = 0
setInterval(() => {
  const now = performance.now()
  owed = Math.min(owed + (now - last) / 1000, 0.1)
  last = now
  while (owed >= STEP) {
    owed -= STEP
    for (const [code, room] of rooms) {
      try {
        room.step()
      } catch (error) {
        console.error(`Match ${code} stopped:`, error)
        room.match = null
      }
    }
  }
}, 4)

setInterval(() => {
  const now = Date.now()
  for (const client of clients.values()) {
    client.count = 0
    if (client.lastInput && now - client.lastInput > QUIET_MS) client.room?.quiet(client.id)
  }
  for (const room of rooms.values()) room.resync()
}, 1000)

// Close connections that have gone away without saying so.
setInterval(() => {
  for (const client of clients.values()) {
    if (!client.alive) client.socket.terminate()
    else {
      client.alive = false
      client.socket.ping()
    }
  }
}, 20_000)

http.listen(PORT, HOST, () => console.log(`Match server on ${HOST}:${PORT}${OPEN ? ' (open to anyone: only for your own computer)' : ''}`))

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    for (const client of clients.values()) client.socket.close(1001)
    http.close(() => process.exit(0))
    setTimeout(() => process.exit(0), 1000).unref()
  })
}
