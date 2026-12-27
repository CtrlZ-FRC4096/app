// Live mode with a pretend team database: what needs the real client's events.
import { expect, it, vi } from 'vitest'

const fake = vi.hoisted(() => ({
  rows: [] as { id: string; created_at: string }[],
  status: (_status: string) => {},
  steps: [] as string[],
}))
vi.mock('./supabase', () => {
  const query = { select: () => query, order: () => query, range: async () => ({ data: [...fake.rows], error: null }) }
  const channel = { on: () => channel, subscribe: (listener: (status: string) => void) => { fake.status = listener } }
  return {
    isLive: true,
    signInError: null,
    supabase: {
      from: () => query,
      channel: () => channel,
      auth: { onAuthStateChange: () => {}, signOut: async () => { fake.steps.push('signed out') } },
    },
  }
})
vi.stubGlobal('document', { addEventListener: () => {}, visibilityState: 'visible' })
vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  use: () => {},
  useSyncExternalStore: (_subscribe: unknown, get: () => unknown) => get(),
}))

import { beforeSignOut, signOut } from './session'
import { createTable } from './table'

it('loads the rows again when live updates reconnect, since changes made meanwhile are never sent', async () => {
  const table = createTable('example_live', { demo: [] })
  fake.rows = [{ id: 'before', created_at: '2026-12-27T17:00:00Z' }]
  table.useRows()
  await vi.waitFor(() => expect(table.rows()).toHaveLength(1))
  fake.status('SUBSCRIBED')
  fake.rows = [{ id: 'a', created_at: '2026-12-27T18:00:00Z' }]
  fake.status('CHANNEL_ERROR')
  fake.status('SUBSCRIBED')
  await vi.waitFor(() => expect(table.rows()).toEqual(fake.rows))
})

it("turns this device's notifications off before signing out, and signs out even if that fails", async () => {
  beforeSignOut(async () => { fake.steps.push('turned off') })
  beforeSignOut(async () => { throw new Error('no connection') })
  await signOut()
  expect(fake.steps).toEqual(['turned off', 'signed out'])
})
