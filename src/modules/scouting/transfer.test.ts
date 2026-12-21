// Sending entries between devices as QR codes, on made-up entries.
import jsQR from 'jsqr'
import { beforeEach, describe, expect, it } from 'vitest'
import { DEMO_PEOPLE } from '../../core/demo'
import { resetAllStores } from '../../core/store'
import { entriesTable, entryStore, pitStore, syncEntries, type Entry, type PitEntry } from './data'
import { makeQr, maxBytes } from './qr'
import { PIECE_LENGTH, addCode, missingCodes, readScan, receiveBundle, toCodes, waitingBundle, type Bundle, type Scan } from './transfer'

const id = (n: number) => `00000000-0000-4000-8000-0000000e${String(n).padStart(4, '0')}`

// A long auto path, so the entries need several codes. Wiggly, so it doesn't squeeze to nothing.
const line = (n: number) => Array.from({ length: 40 }, (_, i): [number, number] => [Math.abs(Math.sin(i * 7 + n)), Math.abs(Math.cos(i * 13 + n))])
const entry = (n: number, more: Partial<Entry> = {}): Entry => ({
  id: id(n), created_at: `2026-11-07T15:${String(n).padStart(2, '0')}:00.000Z`, event_key: '2026test', match: n, team: 9991, counts: { autoFuel: 3 }, endgame: 'Level 2',
  roles: ['Scorer'], role_notes: 'Quick – “très” 🤖', broke_down: false, broke_parts: [], broke_other: '', died: false, browned_out: false, stop: 'None', driver_skill: 4,
  auto_side: '', auto_notes: '', auto_path: { strokes: [line(n)], marks: [], didnt_move: false }, ranking_points: [], notes: '', scouted_by: DEMO_PEOPLE.jordan, synced: false, ...more,
})
const pit = (n: number, more: Partial<PitEntry> = {}): PitEntry => ({
  id: id(n), created_at: `2026-11-07T16:${String(n).padStart(2, '0')}:00.000Z`, event_key: '2026test', team: 9992, drivetrain: 'Swerve', drivetrain_other: '', vision: [], vision_notes: '',
  weight: 115.5, length: null, width: null, height: null, motors: '', auto_side: '', auto_path: '', partners_do: '', they_do: '', scouted_by: DEMO_PEOPLE.alex, synced: false, ...more,
})

const scanAll = (codes: string[]) => codes.reduce<Scan | null>((scan, code) => addCode(scan, code) ?? scan, null)!
async function sent(bundle: Bundle) {
  const result = await readScan(scanAll(await toCodes(bundle)))
  if (!result.ok) throw new Error(result.error)
  return result.value
}

beforeEach(() => {
  resetAllStores()
  entryStore.set([])
  pitStore.set([])
})

describe('QR codes of entries', () => {
  it('sends only the entries still waiting', () => {
    expect(waitingBundle([entry(1), entry(2, { synced: true })], [pit(3, { synced: true }), pit(4)])).toEqual({ matches: [entry(1)], pits: [pit(4)] })
  })

  it('gets the same entries back from codes that really scan, in any order, seen more than once', async () => {
    const bundle = { matches: [entry(1), entry(2), entry(3)], pits: [pit(4)] }
    const codes = await toCodes(bundle)
    expect(codes.length).toBeGreaterThan(3)
    let scan: Scan | null = null
    for (const code of [codes[1], codes[1], ...[...codes].reverse()]) {
      // Draw it and read it, the way one phone shows it and the other scans it.
      const { modules, size } = makeQr(code, 'L')!
      const width = (size + 8) * 3
      const pixels = new Uint8ClampedArray(width * width * 4).fill(255)
      for (let i = 0; i < width * width; i++) {
        if (modules[Math.floor(Math.floor(i / width) / 3) - 4]?.[Math.floor((i % width) / 3) - 4]) pixels.fill(0, i * 4, i * 4 + 3)
      }
      scan = addCode(scan, jsQR(pixels, width, width)!.data)
    }
    expect(missingCodes(scan!)).toEqual([])
    expect(await readScan(scan!)).toEqual({ ok: true, value: { ...bundle, refused: 0 } })
  })

  it('always fits a piece in one code', () => {
    expect(PIECE_LENGTH + 'CZ1:zzzzzzz:300:300:'.length).toBeLessThanOrEqual(maxBytes('L'))
  })

  it("says which codes are missing, starts again for another phone's, and ignores other QR codes", async () => {
    const codes = await toCodes({ matches: [entry(1), entry(2), entry(3)], pits: [] })
    const [first] = await toCodes({ matches: [], pits: [pit(4)] })
    const scan = addCode(null, codes[1])!
    expect(missingCodes(scan)).toEqual(codes.map((_, i) => i + 1).filter((n) => n !== 2))
    expect(await readScan(scan)).toMatchObject({ ok: false, error: expect.stringMatching(/Scan them again/) })
    expect(Object.keys(addCode(scan, first)!.pieces)).toEqual(['1'])
    for (const other of ['https://team4096.org', '', 'CZ1:abc:2:1:AAAA', 'CZ1:abc:0:1:AAAA', 'CZ1:abc:1:999:AAAA']) expect(addCode(scan, other), other).toBeNull()
  })

  it("doesn't accept codes that were changed", async () => {
    const [code] = await toCodes({ matches: [], pits: [pit(4)] })
    const changed = code.slice(0, -6) + (code.at(-6) === 'A' ? 'B' : 'A') + code.slice(-5)
    expect(await readScan(addCode(null, changed)!)).toMatchObject({ ok: false })
  })

  it("leaves out entries the team database would refuse, which would stop everything else sending", async () => {
    const bad: [string, unknown][] = [
      ['not an entry', 'hello'],
      ['no id', entry(1, { id: 'x' })],
      ['no event', entry(1, { event_key: '' })],
      ['bad date', entry(1, { created_at: 'yesterday' })],
      ['bad team', entry(1, { team: 0 })],
      ['text for a match', { ...entry(1), match: '12' }],
      ['unknown stop', { ...entry(1), stop: 'Z-stop' }],
      ['no endgame', entry(1, { endgame: '' })],
      ['no path', { ...entry(1), auto_path: null }],
      ['path off the field', entry(1, { auto_path: { strokes: [[[0, 0], [2, 2]]], marks: [], didnt_move: false } })],
      ['long notes', entry(1, { notes: 'x'.repeat(1001) })],
      ['text for a count', { ...entry(1), counts: { autoFuel: 'lots' } }],
    ]
    for (const [what, e] of bad) expect(await sent({ matches: [e as Entry], pits: [] }), what).toEqual({ matches: [], pits: [], refused: 1 })
    for (const e of [pit(4, { weight: -1 }), pit(4, { drivetrain_other: 'x'.repeat(101) }), { ...pit(4), vision: 'yes' }]) {
      expect(await sent({ matches: [entry(1)], pits: [e as PitEntry] })).toEqual({ matches: [entry(1)], pits: [], refused: 1 })
    }
  })

  it("keeps an entry from a scout who isn't on the member list, without their name", async () => {
    expect((await sent({ matches: [entry(1, { scouted_by: id(99) })], pits: [] })).matches).toEqual([entry(1, { scouted_by: null })])
  })
})

describe('receiveBundle', () => {
  it("adds the ones this device doesn't have, and sends them, still credited to the scout", async () => {
    entryStore.set([entry(2, { notes: 'Mine' })])
    expect(receiveBundle({ matches: [entry(1), entry(2)], pits: [pit(4)] })).toEqual({ added: 2, had: 1 })
    expect(entryStore.get().map((e) => [e.id, e.notes])).toEqual([[id(2), 'Mine'], [id(1), '']])
    expect(pitStore.get().map((e) => e.id)).toEqual([id(4)])
    await syncEntries()
    expect([...entryStore.get(), ...pitStore.get()].every((e) => e.synced)).toBe(true)
    expect(entriesTable.rows().find((r) => r.id === id(1))).toMatchObject({ scouted_by: DEMO_PEOPLE.jordan, match_number: 1 })
    // Scanning the same phone again changes nothing.
    expect(receiveBundle({ matches: [entry(1)], pits: [pit(4)] })).toEqual({ added: 0, had: 2 })
  })
})
