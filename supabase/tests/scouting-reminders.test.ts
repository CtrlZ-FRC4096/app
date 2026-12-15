// Scouting match reminders (#286): about 10 minutes before each assigned
// match, the scout gets one notification, following The Blue Alliance's
// latest predicted time. Only the scouting-reminders server function can
// send one, never twice, and not to scouts who switched them off.
import { beforeEach, describe, expect, it } from 'vitest'
import { PERMISSION_DENIED, setUpTestDatabase } from './database'
import { scouting } from '../../src/modules/scouting'
import { eventsToCheck, remindersDue, type PendingAssignment, type ScheduleMatch } from '../functions/scouting-reminders/reminders.ts'

const db = setUpTestDatabase()
let scout: string
let other: string
let mentor: string

beforeEach(async () => {
  scout = await db.member('Riley Park')
  other = await db.member('Sam Ortiz')
  mentor = await db.member('Pat Mentor', 'mentor')
})

const assign = async (person: string, match = 12, position = 'Red 2') =>
  (await db.as<{ id: string }>(mentor, "insert into public.scouting_assignments (event_key, match_number, position, member_id) values ('2026test', $1, $2, $3) returning id", [match, position, person]))[0].id

/** What the server function does for one due assignment. */
const send = (id: string, title: string | null = 'Scout Q12 in about 10 minutes', body: string | null = 'Red 2, team 254.') =>
  db.asServer<{ result: string }>('select public.send_scouting_reminder($1, $2, $3) as result', [id, title, body]).then((rows) => rows[0].result)

const bell = (person: string) => db.as<{ title: string; body: string; url: string; topic: string }>(person, 'select title, body, url, topic from public.notifications')

describe('sending a scouting reminder', () => {
  it('adds one notification for the scout that opens the match form, and never a second', async () => {
    const id = await assign(scout)
    expect(await send(id)).toBe('sent')
    expect(await send(id)).toBe('already')
    expect(await bell(scout)).toEqual([{ title: 'Scout Q12 in about 10 minutes', body: 'Red 2, team 254.', url: './#/scouting/match', topic: 'scouting.match_reminders' }])
    expect(await bell(other)).toEqual([])
  })

  it("marks a match that's over without notifying, so it's never reminded late", async () => {
    const id = await assign(scout)
    expect(await send(id, null, null)).toBe('skipped')
    expect(await send(id)).toBe('already')
    expect(await bell(scout)).toEqual([])
  })

  it('respects Scouting -> My scouting matches being switched off, with the same default as the app', async () => {
    const kind = scouting.notifications?.find((k) => k.key === 'scouting.match_reminders')
    expect(kind?.on).toBe(true)
    await db.as(scout, "insert into public.notification_settings (key, enabled) values ('scouting.match_reminders', false)")
    expect(await send(await assign(scout))).toBe('off')
    expect(await bell(scout)).toEqual([])
  })

  it('reminds the new scout when the strategy team swaps someone in', async () => {
    const id = await assign(scout)
    await send(id)
    await db.as(mentor, 'update public.scouting_assignments set member_id = $2 where id = $1', [id, other])
    expect(await send(id)).toBe('sent')
    expect(await bell(other)).toHaveLength(1)
  })

  it("can't be sent or marked by anyone in the app, even a mentor", async () => {
    const id = await assign(scout)
    for (const person of [scout, mentor]) {
      await expect(db.as(person, "select public.send_scouting_reminder($1, 'Hi', '')", [id])).rejects.toThrow(PERMISSION_DENIED)
      await expect(db.as(person, 'update public.scouting_assignments set reminded_at = now() where id = $1', [id])).rejects.toThrow(PERMISSION_DENIED)
      await expect(db.as(person, 'select private.run_scouting_reminders()')).rejects.toThrow(PERMISSION_DENIED)
    }
  })

  it('goes to phones through the same protected push function as purchase updates', async () => {
    await db.sql("insert into private.settings (key, value) values ('purchase_push_function_url', 'https://project.supabase.co/functions/v1/push-notification')")
    await db.sql("insert into vault.decrypted_secrets (name, decrypted_secret) values ('purchase_push_webhook_secret', 'test-secret')")
    await send(await assign(scout))
    const [notification] = await db.sql<{ id: string }>('select id from public.notifications')
    expect(await db.sql('select url, body from net.http_requests')).toEqual([{ url: 'https://project.supabase.co/functions/v1/push-notification', body: { id: notification.id } }])
  })
})

describe('the every-minute check', () => {
  it('asks the scouting-reminders function with the shared secret, once it is set up', async () => {
    await db.sql('select private.run_scouting_reminders()')
    expect(await db.sql('select url from net.http_requests')).toEqual([])

    await db.sql("insert into private.settings (key, value) values ('scouting_reminders_function_url', 'https://project.supabase.co/functions/v1/scouting-reminders')")
    await db.sql("insert into vault.decrypted_secrets (name, decrypted_secret) values ('purchase_push_webhook_secret', 'test-secret')")
    await db.sql('select private.run_scouting_reminders()')
    expect(await db.sql('select url, headers from net.http_requests')).toEqual([
      { url: 'https://project.supabase.co/functions/v1/scouting-reminders', headers: { 'Content-Type': 'application/json', 'x-push-webhook-secret': 'test-secret' } },
    ])
  })
})

describe('which reminders are due', () => {
  const NOW = Date.parse('2026-03-14T15:00:00Z')
  const at = (minutes: number) => NOW / 1000 + minutes * 60
  const match = (number: number, times: Partial<ScheduleMatch>, comp_level = 'qm'): ScheduleMatch => ({
    comp_level,
    match_number: number,
    alliances: { red: { team_keys: ['frc111', 'frc254', 'frc333'] }, blue: { team_keys: ['frc444', 'frc555', 'frc4096'] } },
    time: null,
    predicted_time: null,
    actual_time: null,
    ...times,
  })
  const pending = (id: string, match_number: number, position: PendingAssignment['position'] = 'Red 2', event_key = '2026test'): PendingAssignment => ({ id, event_key, match_number, position })

  it('sends within 10 minutes of the latest predicted time, skips matches that are over, and waits for the rest', () => {
    const schedule = [
      match(1, { predicted_time: at(10), time: at(40) }), // running ahead: the prediction counts
      match(2, { predicted_time: at(25), time: at(5) }), // running behind: not yet
      match(3, { time: at(4) }), // no prediction: the printed time
      match(4, { predicted_time: at(-0.5) }), // just starting: still worth it
      match(5, { predicted_time: at(-3) }), // started a while ago: too late
      match(6, { predicted_time: at(8), actual_time: at(-1) }), // already played
      match(7, {}), // no time yet
      match(8, { predicted_time: at(5) }, 'sf'), // a playoff with the same number: not a qual
    ]
    const actions = remindersDue([1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => pending(`a${n}`, n)), { '2026test': schedule }, NOW)
    expect(actions.map((a) => [a.id, a.send])).toEqual([['a1', true], ['a3', true], ['a4', true], ['a5', false], ['a6', false]])
  })

  it('says which match, when, which robot and its team', () => {
    const schedule = [match(12, { predicted_time: at(10) }), match(13, { predicted_time: at(0.2) })]
    const [ten, now] = remindersDue([pending('x', 12, 'Blue 3'), pending('y', 13, 'Red 2')], { '2026test': schedule }, NOW)
    expect(ten).toEqual({ id: 'x', send: true, title: 'Scout Q12 in about 10 minutes', body: 'Blue 3, team 4096. Tap to open the match form.' })
    expect(now).toMatchObject({ title: 'Scout Q13 now', body: 'Red 2, team 254. Tap to open the match form.' })
  })

  it("does nothing for an event whose schedule couldn't be read, and asks about each real event once", () => {
    expect(remindersDue([pending('a', 1)], {}, NOW)).toEqual([])
    expect(eventsToCheck([pending('a', 1), pending('b', 2), pending('c', 1, 'Red 1', '2026ilch'), pending('d', 1, 'Red 1', '../status')])).toEqual(['2026test', '2026ilch'])
  })
})
