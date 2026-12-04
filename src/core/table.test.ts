import { beforeEach, describe, expect, it } from 'vitest'
import { applyChange, createTable, explain, newestFirst, RELOAD_AFTER_HIDDEN_MS, reloadOnReturn, shouldUseCopy, type Row } from './table'
import { DEMO_PEOPLE, setDemoRole } from './demo'

interface Thing extends Row {
  name: string
  created_by: string | null
}

const things = createTable<Thing>('test_things', {
  demo: [
    { id: 'a', name: 'Older', created_at: '2026-01-01T00:00:00Z', created_by: null },
    { id: 'b', name: 'Newer', created_at: '2026-02-01T00:00:00Z', created_by: null },
  ],
  sort: newestFirst,
})

beforeEach(() => {
  things.reset()
  setDemoRole('student')
})

describe('a demo table', () => {
  it('starts with the example rows, in order', () => {
    expect(things.rows().map((t) => t.name)).toEqual(['Newer', 'Older'])
  })

  it('fills in id, created_at and created_by when adding a row', async () => {
    const result = await things.insert({ name: 'New' })
    if (!result.ok) throw new Error(result.error)
    expect(result.value.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    expect(result.value.created_by).toBe(DEMO_PEOPLE.alex)
    expect(things.rows()[0].name).toBe('New')
  })

  it('changes one row', async () => {
    await things.update('a', { name: 'Renamed' })
    expect(things.rows().map((t) => t.name)).toEqual(['Newer', 'Renamed'])
  })

  it("says so when the row isn't there", async () => {
    expect(await things.update('nope', { name: 'X' })).toEqual({ ok: false, error: 'That has already been deleted.' })
    expect((await things.remove('nope')).ok).toBe(false)
  })

  it('adds many rows at once', async () => {
    const result = await things.insertMany([{ name: 'One' }, { name: 'Two' }])
    expect(result.ok && result.value.map((t) => t.name)).toEqual(['One', 'Two'])
    expect(things.rows()).toHaveLength(4)
  })

  it('deletes many rows at once, skipping ids that are gone, and says so when none were there', async () => {
    expect(await things.removeMany(['a', 'nope'])).toEqual({ ok: true, value: null })
    expect(things.rows().map((t) => t.name)).toEqual(['Newer'])
    expect((await things.removeMany(['nope'])).ok).toBe(false)
    expect((await things.removeMany([])).ok).toBe(true)
  })

  it('puts the example rows back on reset', async () => {
    await things.remove('a')
    things.reset()
    expect(things.rows()).toHaveLength(2)
  })
})

describe('insertOnce', () => {
  it('adds rows with the ids they came with', async () => {
    expect(await things.insertOnce([{ id: 'from-a-phone', name: 'Saved offline' }])).toEqual({ ok: true, value: null })
    expect(things.rows().find((t) => t.id === 'from-a-phone')).toMatchObject({ name: 'Saved offline', created_by: DEMO_PEOPLE.alex })
  })

  it('skips a row whose id is already there, so sending twice makes no doubles', async () => {
    await things.insertOnce([{ id: 'from-a-phone', name: 'First' }])
    await things.insertOnce([{ id: 'from-a-phone', name: 'Sent again' }, { id: 'a', name: 'Clash' }, { id: 'another', name: 'New' }])
    expect(things.rows().filter((t) => t.id === 'from-a-phone').map((t) => t.name)).toEqual(['First'])
    expect(things.rows().find((t) => t.id === 'a')!.name).toBe('Older')
    expect(things.rows()).toHaveLength(4)
  })
})

describe('shouldUseCopy', () => {
  it("uses the copy kept on the device when there's no connection", () => {
    expect(shouldUseCopy(new Error("Couldn't load members. Couldn't reach the team database. Check your connection and try again."), true)).toBe(true)
    expect(shouldUseCopy(new Error('Anything at all'), false)).toBe(true)
  })

  it('shows the real problem when the database answered with one', () => {
    expect(shouldUseCopy(new Error("Couldn't load members. You don't have permission to do that."), true)).toBe(false)
  })
})

describe('applyChange', () => {
  const rows: Thing[] = [{ id: 'a', name: 'A', created_at: '', created_by: null }]

  it('adds, replaces and removes rows the way the database reports changes', () => {
    const added = applyChange(rows, { eventType: 'INSERT', new: { id: 'b', name: 'B', created_at: '', created_by: null }, old: {} })
    expect(added.map((t) => t.id)).toEqual(['a', 'b'])
    const changed = applyChange(added, { eventType: 'UPDATE', new: { id: 'a', name: 'A2', created_at: '', created_by: null }, old: { id: 'a' } })
    expect(changed.map((t) => t.name)).toEqual(['A2', 'B'])
    expect(applyChange(changed, { eventType: 'DELETE', new: {}, old: { id: 'a' } }).map((t) => t.id)).toEqual(['b'])
  })
})

describe('explain', () => {
  it('turns database errors into messages for people', () => {
    expect(explain({ code: '42501', message: 'new row violates row-level security policy' })).toBe("You don't have permission to do that.")
    expect(explain({ code: 'P0001', message: 'The team needs at least one admin. Make someone else an admin first.' })).toBe(
      'The team needs at least one admin. Make someone else an admin first.',
    )
    expect(explain({ message: 'TypeError: Failed to fetch' })).toMatch(/Couldn't reach the team database/)
  })
})

describe('reloadOnReturn', () => {
  it('reloads after the tab was hidden a while, not after a quick switch', () => {
    expect(reloadOnReturn(null, 5_000)).toBe(false)
    expect(reloadOnReturn(1_000, 1_000 + RELOAD_AFTER_HIDDEN_MS - 1)).toBe(false)
    expect(reloadOnReturn(1_000, 1_000 + RELOAD_AFTER_HIDDEN_MS)).toBe(true)
    expect(reloadOnReturn(1_000, 1_000 + 60 * RELOAD_AFTER_HIDDEN_MS)).toBe(true)
  })
})
