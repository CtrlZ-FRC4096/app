// Tests for the parts of the server functions (supabase/functions/) that
// don't need Deno or a network: reading the caller's ID from their token,
// what the tba function asks The Blue Alliance, and what the push function
// allows.
import { describe, expect, it, vi } from 'vitest'
import { tokenSubject } from '../functions/_shared/token.ts'
import { createTba, tbaPath, TBA_API } from '../functions/tba/tba.ts'
import {
  isGone,
  purchasePush,
  pushNotificationId,
  pushRequest,
  pushWebhookAuthorized,
  testMessage,
  type PurchaseNotification,
} from '../functions/push/push.ts'

const ID = '00000000-0000-4000-8000-000000000001'
const base64url = (value: object) => btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const token = (claims: object) => `Bearer ${base64url({ alg: 'ES256' })}.${base64url(claims)}.signature`

describe('tokenSubject', () => {
  it("reads the user's ID from a sign-in token", () => {
    expect(tokenSubject(token({ sub: ID, role: 'authenticated' }))).toBe(ID)
  })

  it("is null with no token, a publishable key, or a token that isn't one", () => {
    expect(tokenSubject(null)).toBeNull()
    expect(tokenSubject('Bearer sb_publishable_abc')).toBeNull()
    expect(tokenSubject('Bearer a.!!!.c')).toBeNull()
    expect(tokenSubject(token({ role: 'anon' }))).toBeNull()
    expect(tokenSubject(token({ sub: "1' or '1'='1" }))).toBeNull()
  })
})

describe('pushRequest', () => {
  it('allows the key and a test', () => {
    expect(pushRequest({ kind: 'key' })).toEqual({ kind: 'key' })
    expect(pushRequest({ kind: 'test' })).toEqual({ kind: 'test' })
  })

  it("refuses anything else, so it can't send other messages yet", () => {
    expect(pushRequest({ kind: 'send', text: 'Hi everyone' })).toHaveProperty('status', 400)
    expect(pushRequest({ kind: 'notification', id: ID })).toHaveProperty('status', 400)
    expect(pushRequest(null)).toHaveProperty('error')
    expect(pushRequest('test')).toHaveProperty('error')
  })
})

describe('push notification webhook', () => {
  it('accepts only a notification ID, not caller-provided message text', () => {
    expect(pushNotificationId({ id: ID })).toBe(ID)
    expect(pushNotificationId({ id: ID, title: 'Send this instead', body: 'Hello' })).toBe(ID)
    expect(pushNotificationId({ title: 'Send this instead' })).toBeNull()
    expect(pushNotificationId({ id: 'not-an-id', title: 'Send this instead' })).toBeNull()
    expect(pushNotificationId(null)).toBeNull()
  })

  it('requires the configured shared secret', () => {
    expect(pushWebhookAuthorized('secret-value', 'secret-value')).toBe(true)
    expect(pushWebhookAuthorized(null, 'secret-value')).toBe(false)
    expect(pushWebhookAuthorized('wrong', 'secret-value')).toBe(false)
    expect(pushWebhookAuthorized('secret-value', '')).toBe(false)
  })

  it('builds a short-lived push only for a recent, unpushed purchase notification', () => {
    const now = Date.parse('2026-11-21T12:00:00Z')
    const notification: PurchaseNotification = {
      id: ID,
      member_id: '00000000-0000-4000-8000-000000000002',
      title: 'Your request was ordered',
      body: 'Belt',
      url: './#/purchasing/item/00000000-0000-4000-8000-000000000003',
      topic: 'purchasing.request_updates',
      created_at: '2026-11-21T11:00:00Z',
      pushed_at: null,
    }

    expect(purchasePush(notification, now)).toEqual({
      message: { title: notification.title, body: notification.body, url: notification.url },
      ttl: 23 * 60 * 60,
    })
    expect(purchasePush({ ...notification, pushed_at: '2026-11-21T11:30:00Z' }, now)).toBeNull()
    expect(purchasePush({ ...notification, topic: null }, now)).toBeNull()
    expect(purchasePush({ ...notification, url: 'https://example.com' }, now)).toBeNull()
    expect(purchasePush({ ...notification, created_at: '2026-11-20T11:00:00Z' }, now)).toBeNull()
    expect(purchasePush({ ...notification, topic: 'members.other' }, now)).toBeNull()
    expect(purchasePush({ ...notification, topic: 'constructor' }, now)).toBeNull()
  })

  it('pushes a scouting match reminder (#286) only while the match is still worth going to', () => {
    const now = Date.parse('2026-11-21T12:00:00Z')
    const reminder: PurchaseNotification = {
      id: ID,
      member_id: '00000000-0000-4000-8000-000000000002',
      title: 'Scout Q12 in about 10 minutes',
      body: 'Red 2, team 254. Tap to open the match form.',
      url: './#/scouting/match',
      topic: 'scouting.match_reminders',
      created_at: '2026-11-21T11:55:00Z',
      pushed_at: null,
    }
    expect(purchasePush(reminder, now)).toMatchObject({ message: { url: './#/scouting/match' }, ttl: 10 * 60 })
    expect(purchasePush({ ...reminder, created_at: '2026-11-21T11:30:00Z' }, now)).toBeNull()
  })

  it('pushes a new task (Task board) for a few days', () => {
    const now = Date.parse('2026-11-21T12:00:00Z')
    const task: PurchaseNotification = {
      id: ID,
      member_id: '00000000-0000-4000-8000-000000000002',
      title: 'New task: Cut the side plates',
      body: 'Intake v2 · Mechanical · Due Jan 5',
      url: './#/tasks',
      topic: 'tasks.assigned',
      created_at: '2026-11-21T11:00:00Z',
      pushed_at: null,
    }
    expect(purchasePush(task, now)).toMatchObject({ message: { title: 'New task: Cut the side plates', url: './#/tasks' }, ttl: (3 * 24 - 1) * 60 * 60 })
    expect(purchasePush({ ...task, created_at: '2026-11-17T11:00:00Z' }, now)).toBeNull()
  })

  it('pushes an item to order (Purchasing) for a few days', () => {
    const now = Date.parse('2026-11-21T12:00:00Z')
    const item: PurchaseNotification = {
      id: ID,
      member_id: '00000000-0000-4000-8000-000000000002',
      title: 'To order: Belt',
      body: '2 from Amazon · Riley Park',
      url: './#/purchasing/item/00000000-0000-4000-8000-000000000003',
      topic: 'purchasing.to_order',
      created_at: '2026-11-21T11:00:00Z',
      pushed_at: null,
    }
    expect(purchasePush(item, now)).toMatchObject({ message: { title: 'To order: Belt', url: item.url }, ttl: (3 * 24 - 1) * 60 * 60 })
  })

  it('pushes a Monday off request (Attendance) for a few days', () => {
    const now = Date.parse('2026-11-21T12:00:00Z')
    const request: PurchaseNotification = {
      id: ID,
      member_id: '00000000-0000-4000-8000-000000000002',
      title: 'Monday off: Riley Park',
      body: 'Mon, Jan 12 · Family trip',
      url: './#/attendance/mondays',
      topic: 'attendance.absence_requests',
      created_at: '2026-11-21T11:00:00Z',
      pushed_at: null,
    }
    expect(purchasePush(request, now)).toMatchObject({ message: { title: 'Monday off: Riley Park', url: './#/attendance/mondays' }, ttl: (3 * 24 - 1) * 60 * 60 })
  })
})

describe('testMessage', () => {
  it('greets you by first name and opens the Notifications page', () => {
    expect(testMessage('Riley Park')).toEqual({ title: 'Ctrl-Z', body: 'Hi Riley! Notifications are working on this device.', url: './#/notifications' })
    expect(testMessage('  ').body).toBe('Hi there! Notifications are working on this device.')
  })
})

describe('isGone', () => {
  it('is true only when the push service says the device is gone for good', () => {
    expect(isGone(404)).toBe(true)
    expect(isGone(410)).toBe(true)
    expect(isGone(429)).toBe(false)
    expect(isGone(500)).toBe(false)
    expect(isGone(undefined)).toBe(false)
  })
})

describe('tbaPath', () => {
  it('allows the seven things scouting needs', () => {
    expect(tbaPath({ kind: 'schedule', event: '2026ilch' })).toEqual({ path: '/event/2026ilch/matches/simple' })
    expect(tbaPath({ kind: 'rankings', event: '2026ilch' })).toEqual({ path: '/event/2026ilch/rankings' })
    expect(tbaPath({ kind: 'teams', event: '2026ilch' })).toEqual({ path: '/event/2026ilch/teams/simple' })
    expect(tbaPath({ kind: 'team-matches', team: 4096, event: '2026ilch' })).toEqual({ path: '/team/frc4096/event/2026ilch/matches' })
    expect(tbaPath({ kind: 'team', team: 4096 })).toEqual({ path: '/team/frc4096/simple' })
    expect(tbaPath({ kind: 'events', year: 2026 })).toEqual({ path: '/events/2026/simple' })
    expect(tbaPath({ kind: 'team-events', team: 4096, year: 2027 })).toEqual({ path: '/team/frc4096/events/2027/simple' })
  })

  it("refuses anything else, so the key can't be used for other requests", () => {
    expect(tbaPath({ kind: 'status' })).toHaveProperty('error')
    expect(tbaPath(null)).toHaveProperty('error')
    expect(tbaPath({ kind: 'rankings', event: '../../account' })).toHaveProperty('error')
    expect(tbaPath({ kind: 'rankings', event: '2026ILCH' })).toHaveProperty('error')
    expect(tbaPath({ kind: 'team', team: '4096/../' })).toHaveProperty('error')
    expect(tbaPath({ kind: 'team', team: 4096.5 })).toHaveProperty('error')
    expect(tbaPath({ kind: 'team-matches', team: 4096 })).toHaveProperty('error')
    expect(tbaPath({ kind: 'teams' })).toHaveProperty('error')
    expect(tbaPath({ kind: 'teams', event: '2026ilch/../../status' })).toHaveProperty('error')
    expect(tbaPath({ kind: 'events' })).toHaveProperty('error')
    expect(tbaPath({ kind: 'events', year: '2026/../status' })).toHaveProperty('error')
    expect(tbaPath({ kind: 'events', year: 2026.5 })).toHaveProperty('error')
    expect(tbaPath({ kind: 'events', year: 3000 })).toHaveProperty('error')
    expect(tbaPath({ kind: 'team-events', year: 2026 })).toHaveProperty('error')
    expect(tbaPath({ kind: 'team-events', team: 4096 })).toHaveProperty('error')
  })
})

describe('createTba', () => {
  const rankings = '{"rankings":[]}'
  const answer = (status: number, body = '', headers: Record<string, string> = {}) => new Response(status === 304 ? null : body, { status, headers })

  it('sends the key, and passes the answer on', async () => {
    const fetch = vi.fn(async () => answer(200, rankings))
    const ask = createTba('key123', { fetch })
    expect(await ask('/event/2026ilch/rankings')).toMatchObject({ status: 200, body: rankings })
    expect(fetch).toHaveBeenCalledWith(`${TBA_API}/event/2026ilch/rankings`, { headers: { 'X-TBA-Auth-Key': 'key123', Accept: 'application/json' } })
  })

  it('reuses an answer for a minute, then checks it with If-Modified-Since', async () => {
    let time = 0
    const fetch = vi.fn(async () => answer(200, rankings, { 'Last-Modified': 'Tue, 27 Oct 2026 15:00:00 GMT' }))
    const ask = createTba('k', { fetch, now: () => time })
    await ask('/event/2026ilch/rankings')
    time = 59_000
    await ask('/event/2026ilch/rankings')
    expect(fetch).toHaveBeenCalledTimes(1)

    time = 61_000
    fetch.mockImplementationOnce(async () => answer(304))
    expect(await ask('/event/2026ilch/rankings')).toMatchObject({ status: 200, body: rankings })
    expect(fetch).toHaveBeenLastCalledWith(expect.any(String), {
      headers: expect.objectContaining({ 'If-Modified-Since': 'Tue, 27 Oct 2026 15:00:00 GMT' }),
    })
  })

  it('says what went wrong: a bad key, an unknown event, or TBA being down', async () => {
    const error = async (response: () => Promise<Response>) => {
      const result = await createTba('k', { fetch: vi.fn(response) })('/event/2026xxxx/rankings')
      return { status: result.status, error: (JSON.parse(result.body) as { error: string }).error }
    }
    expect(await error(async () => answer(401))).toEqual({ status: 502, error: expect.stringMatching(/TBA_KEY/) })
    expect(await error(async () => answer(404))).toEqual({ status: 404, error: expect.stringMatching(/event key/) })
    expect(await error(async () => answer(500))).toEqual({ status: 502, error: expect.stringMatching(/\(500\)/) })
    expect(await error(async () => { throw new TypeError('fetch failed') })).toEqual({ status: 502, error: expect.stringMatching(/Couldn't reach/) })
  })

  it('falls back to the last answer when TBA stops answering', async () => {
    let time = 0
    const fetch = vi.fn(async () => answer(200, rankings))
    const ask = createTba('k', { fetch, now: () => time })
    await ask('/event/2026ilch/rankings')
    time = 120_000
    fetch.mockImplementationOnce(async () => { throw new TypeError('fetch failed') })
    expect(await ask('/event/2026ilch/rankings')).toMatchObject({ status: 200, body: rankings })
  })
})
