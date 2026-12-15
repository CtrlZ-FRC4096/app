// The attendance poll in Slack: the database function that saves answers
// (only the server function can call it), and the server function's logic
// (supabase/functions/attendance-poll/poll.ts).
import { createHmac } from 'node:crypto'
import { beforeEach, describe, expect, it } from 'vitest'
import { PERMISSION_DENIED, setUpTestDatabase } from './database'
import { answerText, fromSlack, isPollEvent, meetingOn, messageLink, movedMessage, NO, pollMessage, postRequest, readAnswer, reminderDue, startOfTeamDay, tooEarlyToPost, teamDay, testAnswerText, YES } from '../functions/attendance-poll/poll.ts'

const db = setUpTestDatabase()
const DAY = '2026-01-13'
let mentor: string
let student: string

type Saved = { ok: boolean; unknown?: boolean; kept?: boolean; coming?: boolean; yes?: number; no?: number; error?: string }
const answer = async (slack: string, name: string | null, coming: boolean, day = DAY) =>
  (await db.asServer<{ r: Saved }>('select public.answer_attendance_poll($1, $2, $3, $4) as r', [slack, name, day, coming]))[0].r

describe('saving answers', () => {
  beforeEach(async () => {
    mentor = await db.member('Pat Mentor', 'mentor')
    student = await db.member('Riley Park')
    await db.sql("insert into public.attendance_polls (day, title, starts_at, channel, message_ts) values ($1, 'Team meeting', '2026-01-14T00:00:00Z', 'C0ATTEND', '1.2')", [DAY])
    await db.as(mentor, "insert into public.attendance_people (slack_user_id, name) values ('U0RILEY', 'Riley Park')")
  })

  it("saves someone's answer as a poll RSVP, changes it when they tap again, and counts the day", async () => {
    expect(await answer('U0RILEY', null, true)).toEqual({ ok: true, kept: false, coming: true, yes: 1, no: 0 })
    expect(await answer('U0RILEY', null, false)).toMatchObject({ ok: true, coming: false, yes: 0, no: 1 })
    expect(await db.sql('select coming, source from public.attendance_rsvps')).toEqual([{ coming: false, source: 'poll' }])
  })

  it('adds someone new by their Slack name, after asking for it', async () => {
    expect(await answer('U0NEW', null, true)).toEqual({ ok: false, unknown: true })
    expect(await answer('U0NEW', 'Sam Ortiz', true)).toMatchObject({ ok: true, yes: 1 })
    expect(await db.sql("select name from public.attendance_people where slack_user_id = 'U0NEW'")).toEqual([{ name: 'Sam Ortiz' }])
  })

  it("keeps an answer a mentor set by hand, and won't answer a day with no poll", async () => {
    const [{ id }] = await db.sql<{ id: string }>("select id from public.attendance_people where slack_user_id = 'U0RILEY'")
    await db.as(mentor, "insert into public.attendance_rsvps (person_id, day, coming, source) values ($1, $2, false, 'manual')", [id, DAY])
    expect(await answer('U0RILEY', null, true)).toMatchObject({ ok: true, kept: true, coming: false })
    expect(await answer('U0RILEY', null, true, '2026-01-15')).toMatchObject({ ok: false, error: expect.stringContaining('no poll') })
  })

  it('can only be used by the server function, and only mentors see the polls', async () => {
    for (const who of [null, student, mentor]) {
      await expect(db.as(who, "select public.answer_attendance_poll('U0RILEY', null, $1, true)", [DAY])).rejects.toThrow(PERMISSION_DENIED)
    }
    expect(await db.as(student, 'select day from public.attendance_polls')).toEqual([])
    expect(await db.as(mentor, 'select title from public.attendance_polls')).toEqual([{ title: 'Team meeting' }])
    await expect(db.as(mentor, "insert into public.attendance_polls (day, title, starts_at, channel, message_ts) values ('2026-01-15', 'x', now(), 'C1', '1')")).rejects.toThrow(PERMISSION_DENIED)
  })
})

describe('checking requests come from Slack', () => {
  const secret = 'test-signing-secret'
  const body = 'payload=%7B%7D'
  const now = 1_768_000_000_000
  const sign = (timestamp: string, text = body, key = secret) => `v0=${createHmac('sha256', key).update(`v0:${timestamp}:${text}`).digest('hex')}`
  const ts = String(now / 1000)

  it('accepts a request Slack signed in the last 5 minutes, and nothing else', async () => {
    const cases: [string, Parameters<typeof fromSlack>, boolean][] = [
      ['signed by Slack', [secret, ts, sign(ts), body, now], true],
      ['changed after signing', [secret, ts, sign(ts), body + 'x', now], false],
      ['signed with another secret', [secret, ts, sign(ts, body, 'guess'), body, now], false],
      ['sent 6 minutes ago', [secret, String(now / 1000 - 360), sign(String(now / 1000 - 360)), body, now], false],
      ['no signature', [secret, ts, null, body, now], false],
      ['no secret set up', ['', ts, sign(ts, body, ''), body, now], false],
    ]
    for (const [what, args, expected] of cases) expect(await fromSlack(...args), what).toBe(expected)
  })
})

describe('reading a tap on the poll', () => {
  const form = (payload: object) => `payload=${encodeURIComponent(JSON.stringify(payload))}`
  const tap = (action_id: string, extra: object = {}) =>
    form({
      type: 'block_actions',
      user: { id: 'U0RILEY', name: 'riley' },
      actions: [{ action_id, value: DAY }],
      channel: { id: 'C0ATTEND' },
      message: { ts: '1.2' },
      response_url: 'https://hooks.slack.com/actions/T0/1/abc',
      ...extra,
    })

  it('reads Yes and No, with who tapped and which day', () => {
    expect(readAnswer(tap(YES))).toEqual({ user: 'U0RILEY', name: 'riley', day: DAY, coming: true, responseUrl: 'https://hooks.slack.com/actions/T0/1/abc', test: false })
    expect(readAnswer(tap(NO))?.coming).toBe(false)
  })

  it('knows a tap on a test poll, which saves nothing', () => {
    const test = form({ type: 'block_actions', user: { id: 'U0RILEY' }, actions: [{ action_id: YES, value: `test:${DAY}` }], message: { ts: '1.2', blocks: [{ type: 'section' }] } })
    expect(readAnswer(test)).toMatchObject({ day: DAY, test: true, coming: true })
    expect(readAnswer(form({ type: 'block_actions', user: { id: 'U0RILEY' }, actions: [{ action_id: YES, value: 'test:soon' }] }))).toBeNull()
  })

  it("ignores anything that isn't a poll button, and replies only to Slack's own address", () => {
    expect(readAnswer(tap('something_else'))).toBeNull()
    expect(readAnswer(form({ type: 'view_submission' }))).toBeNull()
    expect(readAnswer('payload=not-json')).toBeNull()
    expect(readAnswer(tap(YES, { user: { id: "U1' or 1=1" } }))).toBeNull()
    expect(readAnswer(tap(YES, { response_url: 'https://example.com/steal' }))?.responseUrl).toBeNull()
  })
})

describe('the poll', () => {
  it('polls only for Shop and Kickoff events', () => {
    const cases: [string, boolean][] = [
      ['Shop', true],
      ['shop', true],
      ['Shop - Build', true],
      ['Shop-Electrical', true],
      ['  SHOP -  Outreach prep', true],
      ['Kickoff', true],
      ['Kickoff 2027: REEFSCAPE', true],
      ['Kick-off', true],
      ['Kick off watch party', true],
      ['Shopping trip', false],
      ['Shop day', false],
      ['Mentor call', false],
      ['Team meeting', false],
      ['Robotics shop', false],
    ]
    for (const [title, polled] of cases) expect(isPollEvent(title), title).toBe(polled)
  })

  it("finds the day's first Shop or Kickoff event, in Central time, all-day ones included", () => {
    const events = [
      { title: 'Mentor call', start: '2026-01-13T12:00:00-06:00', allDay: false },
      { title: 'Shop - Build', start: '2026-01-13T18:00:00-06:00', allDay: false },
      // 11 PM on the 12th in Chicago.
      { title: 'Shop', start: '2026-01-13T05:00:00Z', allDay: false },
    ]
    expect(meetingOn(events, DAY)?.title).toBe('Shop - Build')
    expect(meetingOn(events.slice(0, 1), DAY)).toBeNull()
    const kickoff = { title: 'Kickoff', start: '2026-01-10', end: '2026-01-11', allDay: true }
    expect(meetingOn([...events, kickoff], DAY)?.title).toBe('Shop - Build')
    expect(meetingOn([kickoff], '2026-01-11')?.title).toBe('Kickoff')
    expect(meetingOn([kickoff], '2026-01-12')).toBeNull()
  })

  it('works out Central days and midnights, in winter and summer', () => {
    expect(teamDay(Date.parse('2026-01-14T03:00:00Z'))).toBe('2026-01-13')
    expect(startOfTeamDay('2026-01-13').toISOString()).toBe('2026-01-13T06:00:00.000Z')
    expect(startOfTeamDay('2026-07-13').toISOString()).toBe('2026-07-13T05:00:00.000Z')
  })

  it("asks about the meeting, with Yes and No buttons for the day, and doesn't say how many are coming", () => {
    const message = pollMessage({ day: DAY, title: 'Shop', starts_at: '2026-01-14T00:00:00Z', all_day: false })
    expect(message.text).toBe('Coming to Shop today? Tuesday, Jan 13 at 6:00 PM')
    expect(pollMessage({ day: '2026-01-10', title: 'Kickoff', starts_at: '2026-01-10T06:00:00Z', all_day: true }).text).toBe('Coming to Kickoff today? Saturday, Jan 10')
    expect(JSON.stringify(message.blocks)).toContain(`"action_id":"${YES}","value":"${DAY}"`)
    expect(JSON.stringify(message.blocks)).not.toMatch(/\d+ coming/)
  })

  it('reminds everyone with the same poll and @channel', () => {
    const poll = { day: DAY, title: 'Shop', starts_at: '2026-01-14T00:00:00Z', all_day: false }
    const reminder = pollMessage(poll, 'reminder')
    expect(reminder.text).toBe('<!channel> Reminder: Coming to Shop today? Tuesday, Jan 13 at 6:00 PM')
    expect(JSON.stringify(reminder.blocks)).toContain(`"value":"${DAY}"`)
    expect(pollMessage(poll).text).not.toContain('<!channel>')
    // The morning poll then links to it, with no buttons left to tap.
    const moved = movedMessage(poll, messageLink('C0ATTEND', '1700000000.123456'))
    expect(moved.text).toContain('<https://slack.com/archives/C0ATTEND/p1700000000123456|')
    expect(JSON.stringify(moved.blocks)).not.toContain('button')
  })

  it('posts reminders at 8 AM and 2 hours before the meeting (noon if all day), each once, and the poll from 7 AM', () => {
    // Central time is UTC-6 in January. A 6 PM Shop (00:00 UTC) whose poll went out at 7 AM (13:00 UTC).
    const shop = { day: DAY, title: 'Shop', starts_at: '2026-01-14T00:00:00Z', all_day: false, created_at: '2026-01-13T13:00:00Z', reminders_sent: 0 }
    const kickoff = { day: '2026-01-10', title: 'Kickoff', starts_at: '2026-01-10T06:00:00Z', all_day: true, created_at: '2026-01-10T13:00:00Z', reminders_sent: 0 }
    const morning = { ...shop, starts_at: '2026-01-13T16:00:00Z' } // a 10 AM meeting
    // [poll, time, how many reminders should be out if one is due now, or null]
    const cases: [object, string, number | null][] = [
      [shop, '2026-01-13T13:30:00Z', null], // 7:30 AM
      [shop, '2026-01-13T14:00:00Z', 1], // 8 AM
      [{ ...shop, reminders_sent: 1 }, '2026-01-13T14:30:00Z', null], // 8:30 AM, sent
      [{ ...shop, reminders_sent: 1 }, '2026-01-13T22:00:00Z', 2], // 4 PM
      [{ ...shop, reminders_sent: 2 }, '2026-01-13T23:00:00Z', null], // 5 PM, both sent
      [shop, '2026-01-13T22:30:00Z', 2], // missed 8 AM: just the 4 PM one
      [{ ...shop, reminders_sent: 1 }, '2026-01-14T00:00:00Z', null], // started
      [{ ...shop, created_at: '2026-01-13T22:15:00Z' }, '2026-01-13T22:30:00Z', null], // poll posted at 4:15 PM: fresh, no ping
      [morning, '2026-01-13T14:00:00Z', 1], // 10 AM meeting: 8 AM only
      [{ ...morning, reminders_sent: 1 }, '2026-01-13T15:30:00Z', null],
      [{ ...kickoff, reminders_sent: 1 }, '2026-01-10T18:00:00Z', 2], // Kickoff at noon
      [kickoff, '2026-01-11T06:00:00Z', null], // the next day
    ]
    for (const [poll, now, due] of cases) expect(reminderDue(poll as Parameters<typeof reminderDue>[0], Date.parse(now)), `${JSON.stringify(poll)} at ${now}`).toBe(due)
    expect([tooEarlyToPost(DAY, Date.parse('2026-01-13T12:30:00Z')), tooEarlyToPost(DAY, Date.parse('2026-01-13T13:00:00Z'))]).toEqual([true, false])
  })

  it('tells people their answer was saved, kept, or too late', () => {
    expect(answerText({ coming: true, kept: false }, DAY, DAY)).toMatch(/you're coming/)
    expect(answerText({ coming: false, kept: true }, DAY, DAY)).toMatch(/mentor already set/)
    expect(answerText({ coming: true, kept: false }, DAY, '2026-01-14')).toMatch(/closed/)
  })

  it('posts to a channel ID, or a test to one Slack member', () => {
    const cases: [unknown, object][] = [
      [{ channel: 'C0ATTEND1' }, { kind: 'post', channel: 'C0ATTEND1' }],
      [{ channel: 'C0ATTEND1', test_to: '' }, { kind: 'post', channel: 'C0ATTEND1' }],
      [{ channel: 'C0ATTEND1', test_to: ' U0RILEY12 ' }, { kind: 'test', to: 'U0RILEY12' }],
      [{ test_to: 'C0ATTEND1' }, { error: expect.stringContaining('member ID') }],
      [{ test_to: '@riley' }, { error: expect.stringContaining('member ID') }],
      [{ channel: '#attendance' }, { error: expect.stringContaining('channel ID') }],
      [null, { error: expect.stringContaining('channel ID') }],
    ]
    for (const [body, expected] of cases) expect(postRequest(body), JSON.stringify(body)).toEqual(expected)
  })

  it("marks a test poll's buttons and says it saves nothing, and says so when tapped", () => {
    const poll = { day: DAY, title: 'Shop', starts_at: '2026-01-14T00:00:00Z', all_day: false }
    const message = pollMessage(poll, 'test')
    expect(message.text).toMatch(/^Test: Coming to Shop today\?/)
    expect(JSON.stringify(message.blocks)).toContain(`"value":"test:${DAY}"`)
    expect(JSON.stringify(message.blocks)).toContain('saves nothing')
    expect(JSON.stringify(pollMessage(poll).blocks)).not.toContain('test:')
    expect(testAnswerText(false)).toMatch(/tapped No.*Nothing was saved/)
  })
})
