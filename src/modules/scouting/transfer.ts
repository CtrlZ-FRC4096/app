/**
 * Sends entries from a phone with no connection to a device that has one, as
 * QR codes. The first phone shows its Waiting entries as codes; the other
 * scans them and keeps them as its own Waiting entries, so they go to the
 * team database the usual way (syncEntries() in data.ts).
 *
 * Nothing is counted twice: an entry keeps its id, and the database skips an
 * id it already has. So the first phone's entries stay Waiting there too,
 * and it's fine if they're sent again later.
 *
 * One code only holds a few hundred characters, so the entries are squeezed
 * (deflate) and split over as many codes as they need. Each code is
 *
 *   CZ1:<set>:<number>:<how many>:<piece>
 *
 * where <set> is worked out from the whole text (checksum()), so the scanner
 * can tell one phone's codes from another's, and check it put them together
 * right. The codes can be scanned in any order.
 *
 * Robot photos aren't included: one would take hundreds of codes.
 */
import { membersTable } from '../../core/members'
import { fail, ok, type Result } from '../../core/table'
import {
  MAX_DRIVETRAIN_LENGTH, STOPS, checkEntry, checkPitEntry, entryStore, pitStore, syncEntries,
  type Entry, type EntryFields, type PitEntry, type PitFields,
} from './data'

const PREFIX = 'CZ1'
/** How much of the text goes in one code: small enough to scan easily from a phone's screen. */
export const PIECE_LENGTH = 400
/** More codes than this isn't something this app made (or would take too long to scan). */
export const MAX_CODES = 300
/** The most the squeezed text may open up to, so a bad code can't fill the phone's memory. */
const MAX_TEXT = 5_000_000

/** Entries on their way between devices. */
export interface Bundle {
  matches: Entry[]
  pits: PitEntry[]
}

/** The match and pit entries on this device that the team database doesn't have yet. */
export function waitingBundle(matches: Entry[], pits: PitEntry[]): Bundle {
  return { matches: matches.filter((e) => !e.synced), pits: pits.filter((e) => !e.synced) }
}

// ---------------------------------------------------------------------------
// Entries to codes and back.

/** A short code for a text (FNV-1a): a different text almost always gives a different one. */
function checksum(text: string): string {
  let hash = 0x811c9dc5
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193)
  return (hash >>> 0).toString(36)
}

async function squeeze(text: string): Promise<string> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('deflate'))
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer())
  let binary = ''
  bytes.forEach((b) => { binary += String.fromCharCode(b) })
  return btoa(binary)
}

async function unsqueeze(squeezed: string): Promise<string> {
  const bytes = Uint8Array.from(atob(squeezed), (c) => c.charCodeAt(0))
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate')).getReader()
  const decoder = new TextDecoder()
  let text = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return text + decoder.decode()
    text += decoder.decode(value, { stream: true })
    if (text.length > MAX_TEXT) throw new Error('too big')
  }
}

/** The text of each QR code for these entries, in order. */
export async function toCodes(bundle: Bundle): Promise<string[]> {
  const all = await squeeze(JSON.stringify(bundle))
  const set = checksum(all)
  const pieces = all.match(new RegExp(`.{1,${PIECE_LENGTH}}`, 'g')) ?? []
  return pieces.map((piece, i) => [PREFIX, set, i + 1, pieces.length, piece].join(':'))
}

/** The codes scanned so far from one phone. */
export interface Scan {
  set: string
  total: number
  /** Each piece, by its number from 1. */
  pieces: Record<number, string>
}

/**
 * Add a scanned code to the ones so far. A code from another set (another
 * phone, or the same one after it saved more) starts again. Gives null for
 * a QR code this app didn't make.
 */
export function addCode(scan: Scan | null, text: string): Scan | null {
  const match = /^CZ1:([0-9a-z]{1,7}):(\d{1,3}):(\d{1,3}):([A-Za-z0-9+/=]+)$/.exec(text)
  if (!match) return null
  const [, set, number, total, piece] = match
  const n = Number(number)
  const of = Number(total)
  if (n < 1 || n > of || of > MAX_CODES || piece.length > PIECE_LENGTH) return null
  const same = scan !== null && scan.set === set && scan.total === of
  if (same && scan.pieces[n] === piece) return scan
  return { set, total: of, pieces: { ...(same ? scan.pieces : {}), [n]: piece } }
}

/** The numbers of the codes still to scan. */
export function missingCodes(scan: Scan): number[] {
  return Array.from({ length: scan.total }, (_, i) => i + 1).filter((n) => scan.pieces[n] === undefined)
}

/** Put all the scanned codes together, and check each entry. `refused` is how many this app couldn't read. */
export async function readScan(scan: Scan): Promise<Result<Bundle & { refused: number }>> {
  const all = Array.from({ length: scan.total }, (_, i) => scan.pieces[i + 1] ?? '').join('')
  const again = fail("Those codes didn't fit together. Scan them again.")
  if (missingCodes(scan).length > 0 || checksum(all) !== scan.set) return again
  let bundle: unknown
  try {
    // The database can't store a zero character, so take any out.
    bundle = JSON.parse((await unsqueeze(all)).replaceAll('\\u0000', ''))
  } catch {
    return again
  }
  if (!isObject(bundle) || !Array.isArray(bundle.matches) || !Array.isArray(bundle.pits)) return again
  const matches = bundle.matches.map(readEntry).filter((e) => e !== null)
  const pits = bundle.pits.map(readPitEntry).filter((e) => e !== null)
  return ok({ matches, pits, refused: bundle.matches.length + bundle.pits.length - matches.length - pits.length })
}

// ---------------------------------------------------------------------------
// Checking entries from another device. Entries are sent to the database
// together, so one it refuses would keep all of this device's entries
// Waiting. Anything it wouldn't take is left out here.

type Loose = Record<string, unknown>
const isObject = (v: unknown): v is Loose => typeof v === 'object' && v !== null && !Array.isArray(v)
const isText = (v: unknown, max = Infinity): v is string => typeof v === 'string' && v.length <= max
const isTexts = (v: unknown): v is string[] => Array.isArray(v) && v.length <= 20 && v.every((t) => isText(t, 60))
const isNumberOrNull = (v: unknown) => v === null || (typeof v === 'number' && Number.isFinite(v))
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

/** What every entry has, whichever form it's from, or null if any of it is wrong. */
function readBasics(e: Loose) {
  if (!isText(e.id) || !UUID.test(e.id)) return null
  if (!isText(e.created_at) || Number.isNaN(Date.parse(e.created_at))) return null
  if (!isText(e.event_key, 40) || !e.event_key) return null
  // The database only takes a scout it knows. Keep the entry without a name rather than lose it.
  const members = membersTable.rows()
  const known = isText(e.scouted_by) && UUID.test(e.scouted_by) && (members.length === 0 || members.some((m) => m.id === e.scouted_by))
  return { id: e.id, created_at: e.created_at, event_key: e.event_key, scouted_by: known ? (e.scouted_by as string) : null, synced: false }
}

function readEntry(e: unknown): Entry | null {
  if (!isObject(e)) return null
  const basics = readBasics(e)
  if (!basics) return null
  const texts = [e.role_notes, e.broke_other, e.auto_notes, e.notes].every((t) => isText(t))
  const flags = [e.broke_down, e.died, e.browned_out].every((f) => typeof f === 'boolean')
  const lists = [e.roles, e.broke_parts, e.ranking_points].every(isTexts)
  const counts = isObject(e.counts) && Object.values(e.counts).every((n) => typeof n === 'number' && Number.isFinite(n))
  const path = e.auto_path
  const drawn =
    isObject(path) && typeof path.didnt_move === 'boolean' &&
    Array.isArray(path.strokes) && path.strokes.every((line) => Array.isArray(line) && line.every(Array.isArray)) &&
    Array.isArray(path.marks) && path.marks.every((mark) => isObject(mark) && isText(mark.type))
  if (!texts || !flags || !lists || !counts || !drawn) return null
  if (!isText(e.endgame, 60) || !e.endgame || !isText(e.auto_side, 60) || !STOPS.some((stop) => stop === e.stop)) return null
  // "satisfies" makes the type check fail if the form gets a question that isn't here.
  const fields = {
    match: e.match, team: e.team, counts: e.counts, endgame: e.endgame, roles: e.roles, role_notes: e.role_notes, broke_down: e.broke_down,
    broke_parts: e.broke_parts, broke_other: e.broke_other, died: e.died, browned_out: e.browned_out, stop: e.stop, driver_skill: e.driver_skill,
    auto_side: e.auto_side, auto_notes: e.auto_notes, auto_path: e.auto_path, ranking_points: e.ranking_points, notes: e.notes,
  } satisfies Record<keyof EntryFields, unknown> as EntryFields
  return checkEntry(fields) === null ? { ...fields, ...basics } : null
}

function readPitEntry(e: unknown): PitEntry | null {
  if (!isObject(e)) return null
  const basics = readBasics(e)
  if (!basics) return null
  const texts = isText(e.drivetrain_other, MAX_DRIVETRAIN_LENGTH) && [e.vision_notes, e.motors, e.auto_path, e.partners_do, e.they_do].every((t) => isText(t))
  const numbers = [e.weight, e.length, e.width, e.height].every(isNumberOrNull)
  if (!texts || !numbers || !isText(e.drivetrain, 60) || !isText(e.auto_side, 60) || !isTexts(e.vision)) return null
  const fields = {
    team: e.team, drivetrain: e.drivetrain, drivetrain_other: e.drivetrain_other, vision: e.vision, vision_notes: e.vision_notes, weight: e.weight,
    length: e.length, width: e.width, height: e.height, motors: e.motors, auto_side: e.auto_side, auto_path: e.auto_path,
    partners_do: e.partners_do, they_do: e.they_do,
  } satisfies Record<keyof PitFields, unknown> as PitFields
  return checkPitEntry(fields) === null ? { ...fields, ...basics } : null
}

// ---------------------------------------------------------------------------

/** Keep entries from another device on this one, Waiting, and try to send them. `had` is how many were already here. */
export function receiveBundle(bundle: Bundle): { added: number; had: number } {
  const newestFirst = (a: { created_at: string }, b: { created_at: string }) => b.created_at.localeCompare(a.created_at)
  const fresh = <E extends { id: string }>(now: E[], from: E[]) =>
    from.filter((e, i) => !now.some((n) => n.id === e.id) && from.findIndex((f) => f.id === e.id) === i)
  const matches = fresh(entryStore.get(), bundle.matches)
  const pits = fresh(pitStore.get(), bundle.pits)
  if (matches.length > 0) entryStore.set((now) => [...matches, ...now].sort(newestFirst))
  if (pits.length > 0) pitStore.set((now) => [...pits, ...now].sort(newestFirst))
  const added = matches.length + pits.length
  if (added > 0) void syncEntries()
  return { added, had: bundle.matches.length + bundle.pits.length - added }
}
