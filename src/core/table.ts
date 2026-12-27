/**
 * Tables: where modules keep their data.
 *
 * A module's data.ts makes a table with createTable(), and its pages read
 * rows with useRows(). The same code runs two ways:
 *
 *   - Demo mode (your computer, the tests, and the live site until the team
 *     database is set up): rows start as the example rows you give, and
 *     changes are saved in this browser only. "Reset example data" puts
 *     them back.
 *   - Live mode (the team site once the database is set up): rows come from
 *     the table of the same name in the team database. Everyone sees the
 *     same rows, and other people's changes show up by themselves.
 *
 * Each table needs a migration in supabase/migrations/ that makes it in the
 * database, with permission rules. The tests in supabase/tests/ check that
 * every table here has one, and that its example rows fit it.
 *
 * Demo mode doesn't check permissions; the database does. Test who can do
 * what in supabase/tests/.
 */
import { use, useSyncExternalStore } from 'react'
import type { RealtimePostgresChangesPayload, SupabaseClient } from '@supabase/supabase-js'
import { createStore, useStore, type Store } from './store'
import { supabase } from './supabase'
import { demoUserId } from './demo'

/** Every row has an id and the time it was made. Most also have created_by. */
export interface Row {
  id: string
  /** ISO date and time. */
  created_at: string
}

/** The columns you fill in yourself. The database fills in the others. */
export type Fields<T> = Omit<T, 'id' | 'created_at' | 'created_by'>

/** What a function that can fail returns: the result, or a message for the user. */
export type Result<T = null> = { ok: true; value: T } | { ok: false; error: string }

export function ok<T>(value: T): { ok: true; value: T } {
  return { ok: true, value }
}

export function fail(error: string): { ok: false; error: string } {
  return { ok: false, error }
}

export interface Table<T extends Row> {
  /** The table's name in the database, like 'inventory_parts'. */
  readonly name: string
  /** The example rows used in demo mode. */
  readonly demoRows: readonly T[]
  /** Every row, in order. Use this in data.ts; in a component use useRows(). */
  rows(): T[]
  /**
   * Every row, in order, for a component. The component redraws when rows
   * change. In live mode, the page shows "Loading…" until the rows arrive.
   */
  useRows(): T[]
  /** Add a row. The database fills in id, created_at and created_by. */
  insert(fields: Fields<T>): Promise<Result<T>>
  /**
   * Add many rows at once, such as an import. They go in batches of
   * 1,000; if a batch fails, the batches before it stay added.
   */
  insertMany(rows: Fields<T>[]): Promise<Result<T[]>>
  /**
   * Add rows made on this device, each with its own id, such as entries
   * saved with no connection. A row whose id is already in the table is
   * skipped, so sending the same rows again never makes doubles.
   */
  insertOnce(rows: (Fields<T> & { id: string })[]): Promise<Result>
  /** Change some columns of one row. */
  update(id: string, changes: Partial<Fields<T>>): Promise<Result<T>>
  /** Delete one row. */
  remove(id: string): Promise<Result>
  /**
   * Delete several rows at once, such as redoing a scouting rotation, in
   * batches of 1,000. Ids that aren't there are skipped; it fails only if
   * none could be deleted (no permission, say), or a batch fails.
   */
  removeMany(ids: string[]): Promise<Result>
  /** Demo mode: put the example rows back. Tests call this before each test. */
  reset(): void
}

export interface TableOptions<T extends Row> {
  /** Example rows for demo mode. Made up: never real people's information. */
  demo: T[]
  /**
   * Raise this when you change what a row looks like, so example rows saved
   * in people's browsers under the old shape are replaced.
   */
  version?: number
  /** The order rows come in. Leave it out for oldest first. */
  sort?: (a: T, b: T) => number
  /**
   * Keep a copy of the rows on this device, used when the team database
   * can't be reached, so the app can open with no connection. Only for
   * small lists everyone signed in can read, like members. Signing out
   * removes the copies (forgetOfflineCopies).
   */
  keepOffline?: boolean
}

export const oldestFirst = (a: Row, b: Row) => a.created_at.localeCompare(b.created_at)
export const newestFirst = (a: Row, b: Row) => b.created_at.localeCompare(a.created_at)

const tables = new Map<string, Table<Row>>()
const offlineCopies: Store<unknown[] | null>[] = []

/** Remove every table's copy kept on this device (keepOffline). For signing out. */
export function forgetOfflineCopies() {
  offlineCopies.forEach((copy) => copy.set(null))
}

/** Whether a table that couldn't load should use its copy on this device: when there's no connection. */
export function shouldUseCopy(error: Error, online: boolean): boolean {
  return !online || /couldn't reach the team database/i.test(error.message)
}

/** Every table any module has made. The database tests check each one. */
export function allTables(): Table<Row>[] {
  return [...tables.values()]
}

/**
 * Make a table.
 *
 * @param name  The table's name in the database: lowercase with
 *              underscores, starting with your module's name, like
 *              'inventory_parts'.
 */
export function createTable<T extends Row>(name: string, options: TableOptions<T>): Table<T> {
  const sort = options.sort ?? oldestFirst
  const order = (rows: T[]) => [...rows].sort(sort)
  const table = supabase ? liveTable(supabase, name, options, order) : demoTable(name, options, order)
  tables.set(name, table as unknown as Table<Row>)
  return table
}

// ---------------------------------------------------------------------------
// Demo mode: rows saved in this browser.

function demoTable<T extends Row>(name: string, options: TableOptions<T>, order: (rows: T[]) => T[]): Table<T> {
  const store = createStore<T[]>(`table:${name}`, options.version ?? 1, () => order(structuredClone(options.demo)))
  const find = (id: string) => store.get().find((row) => row.id === id)

  return {
    name,
    demoRows: options.demo,
    rows: store.get,
    useRows: () => useStore(store),
    async insert(fields) {
      const row = { id: newId(), created_at: new Date().toISOString(), created_by: demoUserId(), ...fields } as unknown as T
      store.set((rows) => order([...rows, row]))
      return ok(row)
    },
    async insertMany(list) {
      const now = new Date().toISOString()
      const added = list.map((fields) => ({ id: newId(), created_at: now, created_by: demoUserId(), ...fields }) as unknown as T)
      store.set((rows) => order([...rows, ...added]))
      return ok(added)
    },
    async insertOnce(list) {
      const now = new Date().toISOString()
      store.set((rows) => {
        const have = new Set(rows.map((row) => row.id))
        const added = list.filter((fields) => !have.has(fields.id)).map((fields) => ({ created_at: now, created_by: demoUserId(), ...fields }) as unknown as T)
        return order([...rows, ...added])
      })
      return ok(null)
    },
    async update(id, changes) {
      const current = find(id)
      if (!current) return fail(GONE)
      const row = { ...current, ...changes }
      store.set((rows) => order(replaceRow(rows, row)))
      return ok(row)
    },
    async remove(id) {
      if (!find(id)) return fail(GONE)
      store.set((rows) => rows.filter((row) => row.id !== id))
      return ok(null)
    },
    async removeMany(ids) {
      const gone = new Set(ids)
      if (ids.length > 0 && !ids.some((id) => find(id))) return fail(GONE)
      store.set((rows) => rows.filter((row) => !gone.has(row.id)))
      return ok(null)
    },
    reset: store.reset,
  }
}

/** A random id like the database makes. Works on http:// pages too, unlike crypto.randomUUID(). */
function newId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

// ---------------------------------------------------------------------------
// Live mode: rows in the team database.

type LiveState<T> =
  | { status: 'idle' }
  | { status: 'loading'; ready: Promise<void> }
  | { status: 'ready'; rows: T[] }
  | { status: 'failed'; error: Error }

const NO_ROWS: never[] = []
const PAGE = 1000

/**
 * How long a tab must be hidden before its tables reload when it comes
 * back. While the tab is open, live updates keep rows current, so switching
 * tabs for a moment doesn't need a reload. Every reload counts toward the
 * free plan's 5 GB of monthly data (egress), and some tables, like a
 * season of check-ins, are big.
 */
export const RELOAD_AFTER_HIDDEN_MS = 60 * 1000

/** Whether a tab hidden at `hiddenAt` should reload its tables now that it's back. */
export function reloadOnReturn(hiddenAt: number | null, now: number): boolean {
  return hiddenAt !== null && now - hiddenAt >= RELOAD_AFTER_HIDDEN_MS
}

function liveTable<T extends Row>(
  client: SupabaseClient,
  name: string,
  options: TableOptions<T>,
  order: (rows: T[]) => T[],
): Table<T> {
  let state: LiveState<T> = { status: 'idle' }
  let listening = false
  let reloading: Promise<void> | null = null
  const listeners = new Set<() => void>()
  // The copy kept on this device for when the database can't be reached (keepOffline).
  const copy = options.keepOffline ? createStore<T[] | null>(`offline:${name}`, options.version ?? 1, () => null, { keepOnReset: true }) : null
  if (copy) offlineCopies.push(copy as Store<unknown[] | null>)

  const getState = () => state
  const setState = (next: LiveState<T>) => {
    state = next
    if (copy && next.status === 'ready') copy.set(next.rows)
    listeners.forEach((listener) => listener())
  }
  // Couldn't load: with no connection, use the copy from last time if there is one.
  const failed = (error: Error) => {
    const saved = copy?.get()
    setState(saved && shouldUseCopy(error, globalThis.navigator?.onLine !== false) ? { status: 'ready', rows: order(saved) } : { status: 'failed', error })
  }
  const subscribe = (listener: () => void) => {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  }
  const change = (edit: (rows: T[]) => T[]) => {
    if (state.status === 'ready') setState({ status: 'ready', rows: order(edit(state.rows)) })
  }

  // The database sends at most 1,000 rows per request, so bigger tables
  // (a season of check-ins) load a page at a time.
  async function fetchRows(): Promise<T[]> {
    const all: T[] = []
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await client.from(name).select('*').order('id').range(from, from + PAGE - 1)
      if (error) throw new Error(`Couldn't load ${name}. ${explain(error)}`)
      all.push(...(data as T[]))
      if (data.length < PAGE) return order(all)
    }
  }

  // Get every row again. If it can't, the rows shown stay. Asking twice at once is one request.
  function reload() {
    reloading ??= fetchRows().then((rows) => setState({ status: 'ready', rows }), () => {}).finally(() => {
      reloading = null
    })
  }

  // Starts loading the first time a page asks for rows. It doesn't tell
  // anyone, because it runs while a page is drawing; the page waits on
  // `ready` instead.
  function load() {
    if (state.status !== 'idle') return
    listen()
    // No connection, and a copy on this device: use it straight away. Asking
    // the database would first wait to check the sign-in, which can't be
    // done offline. The 'online' listener loads fresh rows when it's back.
    const saved = copy?.get()
    if (saved && globalThis.navigator?.onLine === false) {
      state = { status: 'ready', rows: order(saved) }
      return
    }
    const ready = fetchRows().then((rows) => setState({ status: 'ready', rows }), failed)
    state = { status: 'loading', ready }
  }

  // Other people's changes arrive by themselves. When the tab comes back
  // after being hidden for a while (a phone asleep in a pocket), reload in
  // case some were missed. A quick switch to another tab doesn't reload.
  function listen() {
    if (listening) return
    listening = true
    let subscribed = false
    client
      .channel(`table:${name}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: name }, (payload: RealtimePostgresChangesPayload<T>) =>
        change((rows) => applyChange(rows, payload)),
      )
      // Changes made while the connection was down aren't sent again, so a
      // screen left open (the pit display) reloads each time it reconnects.
      .subscribe((status) => {
        if (status !== 'SUBSCRIBED') return
        if (subscribed && state.status === 'ready') reload()
        subscribed = true
      })
    // A table kept on the device may be showing its copy: reload once the connection is back.
    if (copy) {
      window.addEventListener('online', reload)
    }
    let hiddenAt: number | null = null
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        hiddenAt ??= Date.now()
        return
      }
      const missed = reloadOnReturn(hiddenAt, Date.now())
      hiddenAt = null
      if (missed && state.status === 'ready') reload()
    })
  }

  return {
    name,
    demoRows: options.demo,
    rows: () => (state.status === 'ready' ? state.rows : NO_ROWS),
    useRows() {
      load()
      const current = useSyncExternalStore(subscribe, getState, getState)
      if (current.status === 'loading') use(current.ready)
      if (current.status === 'failed') {
        // Try again next time the page draws (the "Try again" button).
        state = { status: 'idle' }
        throw current.error
      }
      return current.status === 'ready' ? current.rows : NO_ROWS
    },
    async insert(fields) {
      const { data, error } = await client.from(name).insert(fields as Record<string, unknown>).select().single()
      if (error) return fail(explain(error))
      change((rows) => replaceRow(rows, data as T))
      return ok(data as T)
    },
    async insertMany(list) {
      const added: T[] = []
      for (let start = 0; start < list.length; start += PAGE) {
        const batch = list.slice(start, start + PAGE) as Record<string, unknown>[]
        const { data, error } = await client.from(name).insert(batch).select()
        if (error) return fail(explain(error))
        added.push(...(data as T[]))
        change((rows) => (data as T[]).reduce(replaceRow, rows))
      }
      return ok(added)
    },
    async insertOnce(list) {
      // "On conflict do nothing": a row whose id is already there is skipped.
      // The rows that go in arrive here through live updates.
      for (let start = 0; start < list.length; start += PAGE) {
        const batch = list.slice(start, start + PAGE) as Record<string, unknown>[]
        const { error } = await client.from(name).upsert(batch, { onConflict: 'id', ignoreDuplicates: true })
        if (error) return fail(explain(error))
      }
      return ok(null)
    },
    async update(id, changes) {
      const { data, error } = await client.from(name).update(changes as Record<string, unknown>).eq('id', id).select().single()
      if (error) return fail(explain(error))
      change((rows) => replaceRow(rows, data as T))
      return ok(data as T)
    },
    async remove(id) {
      const { data, error } = await client.from(name).delete().eq('id', id).select('id')
      if (error) return fail(explain(error))
      if (data.length === 0) return fail(NOT_ALLOWED)
      change((rows) => rows.filter((row) => row.id !== id))
      return ok(null)
    },
    async removeMany(ids) {
      let deleted = 0
      for (let start = 0; start < ids.length; start += PAGE) {
        const batch = ids.slice(start, start + PAGE)
        const { data, error } = await client.from(name).delete().in('id', batch).select('id')
        if (error) return fail(explain(error))
        deleted += data.length
        const gone = new Set((data as { id: string }[]).map((row) => row.id))
        change((rows) => rows.filter((row) => !gone.has(row.id)))
      }
      if (ids.length > 0 && deleted === 0) return fail(NOT_ALLOWED)
      return ok(null)
    },
    reset() {},
  }
}

// ---------------------------------------------------------------------------
// Shared by both modes. Exported for the tests.

/** Put a row in the list, replacing the row with the same id if there is one. */
export function replaceRow<T extends Row>(rows: T[], row: T): T[] {
  return rows.some((r) => r.id === row.id) ? rows.map((r) => (r.id === row.id ? row : r)) : [...rows, row]
}

/** Apply a change someone else made, as the database reports it. */
export function applyChange<T extends Row>(
  rows: T[],
  change: { eventType: 'INSERT' | 'UPDATE' | 'DELETE'; new: Partial<T> | object; old: Partial<T> | object },
): T[] {
  if (change.eventType === 'DELETE') {
    const id = (change.old as Partial<T>).id
    return rows.filter((row) => row.id !== id)
  }
  return replaceRow(rows, change.new as T)
}

const GONE = 'That has already been deleted.'
const NOT_ALLOWED = "You don't have permission to do that, or it was already deleted."

/** Turn a database error into something to show the person. */
export function explain(error: { code?: string; message: string }): string {
  switch (error.code) {
    case '42501':
      return "You don't have permission to do that."
    case 'PGRST116':
      return NOT_ALLOWED
    case '23505':
      return "That's already there."
    case '23514':
      return "That doesn't fit the rules for this list."
    case '23503':
      return 'That refers to something that has been deleted.'
    case 'P0001':
      // Raised by the database's own rules, which are written for people to read.
      return error.message
  }
  if (/failed to fetch|network|load failed/i.test(error.message)) {
    return "Couldn't reach the team database. Check your connection and try again."
  }
  return `The team database said: ${error.message}`
}
