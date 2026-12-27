// Tests for data.ts, in demo mode on the example data. Who can see and
// change attendance is tested in supabase/tests/attendance.test.ts.
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { DEMO_PEOPLE, setDemoRole } from '../../core/demo'
import { membersTable } from '../../core/members'
import {
  absencesTable,
  decideAbsence,
  addCheck,
  clock,
  clockEveryoneOut,
  clockState,
  DEMO_KIOSK_PIN,
  kioskClock,
  kioskList,
  kioskPeople,
  setKioskPin,
  whosHere,
  cancelRequest,
  demoMondayEvents,
  loadMondayMeetings,
  notRequiredTable,
  requiredDays,
  requiredPeople,
  sendAbsence,
  sentLate,
  setMondayRequired,
  takeBackAbsence,
  decideRequest,
  findMyPerson,
  requestHours,
  requestsTable,
  sortRows,
  useAttendanceSummary,
  useTeamAttendanceSummary,
  lateAbsences,
  lateRequests,
  pullIsLate,
  applyImport,
  checksTable,
  peopleTable,
  periodsTable,
  planImport,
  removeCheck,
  removePeriod,
  restoreCheck,
  rsvpsTable,
  syncsTable,
  savePeriod,
  setRsvp,
  sheetRows,
  toCsv,
} from './data'
import { teamAttendance } from '.'
import { buildReport } from './points'
import { countRange } from './periods'
import { mondayMeetings, requiredReport } from './required'
import { activeRosterIds, rosterEntries, setActive, studentsTable } from '../roster/data'
import { dayLabel, teamInstant } from './time'
import type { ParsedDay, SlackUser } from './slack-export'

beforeEach(() => {
  peopleTable.reset()
  checksTable.reset()
  rsvpsTable.reset()
  periodsTable.reset()
  requestsTable.reset()
  absencesTable.reset()
  notRequiredTable.reset()
  studentsTable.reset()
})

const existing = () => ({ people: peopleTable.rows(), checks: checksTable.rows(), rsvps: rsvpsTable.rows() })
const person = (name: string) => peopleTable.rows().find((p) => p.name === name)!
const report = () => buildReport(peopleTable.rows(), checksTable.rows(), rsvpsTable.rows())

describe('the example data', () => {
  it('scores each example person the way the old spreadsheet would', () => {
    const points = Object.fromEntries(report().rows.map((r) => [r.person.name, r.points]))
    // Alex: 3 on each Monday (Jan 5 and 12), 3 + 3 + 1 + 3, then −1 on Jan 15 (said yes, checked in, never out: no hours yet), + base 3.
    expect(points['Alex Rivera']).toBe(18)
    // Taylor: −1 on Jan 5 (said yes, didn't come), +1 on Jan 12 (said no), −1 − 1 + 1 + 1 + 0, + base 3.
    expect(points['Taylor Brooks']).toBe(3)
  })
})

describe('fixing things by hand', () => {
  it('adds a missed check-out, so the hours count, but not a time that isn’t a time, or the same check twice', async () => {
    const alex = person('Alex Rivera')
    expect(await addCheck(alex.id, '2026-01-15', '8pm', 'out')).toMatchObject({ ok: false, error: /time like 18:30/ })
    expect((await addCheck(alex.id, '2026-01-15', '18:10', 'in')).ok).toBe(false)
    expect(report().rows.find((r) => r.person.id === alex.id)?.days.get('2026-01-15')?.hours).toBeNull()
    expect((await addCheck(alex.id, '2026-01-15', '20:40', 'out')).ok).toBe(true)
    expect(report().rows.find((r) => r.person.id === alex.id)?.days.get('2026-01-15')?.hours).toBeCloseTo(2.5)
  })

  it('ignores an imported check instead of deleting it, and can bring it back, but deletes a check a mentor added by hand', async () => {
    const check = checksTable.rows().find((c) => c.source === 'jibble')!
    await removeCheck(check)
    expect(checksTable.rows().find((c) => c.id === check.id)?.ignored).toBe(true)
    await restoreCheck({ ...check, ignored: true })
    expect(checksTable.rows().find((c) => c.id === check.id)?.ignored).toBe(false)
    const added = await addCheck(person('Sam Ortiz').id, '2026-01-10', '12:00', 'in')
    if (!added.ok) throw new Error(added.error)
    await removeCheck(added.value)
    expect(checksTable.rows().some((c) => c.id === added.value.id)).toBe(false)
  })

  it('sets, changes and clears an RSVP by hand', async () => {
    const quinn = person('Quinn Patel')
    await setRsvp(quinn.id, '2026-01-13', 'yes')
    expect(rsvpsTable.rows().find((r) => r.person_id === quinn.id)).toMatchObject({ coming: true, source: 'manual' })
    await setRsvp(quinn.id, '2026-01-13', null)
    expect(rsvpsTable.rows().some((r) => r.person_id === quinn.id)).toBe(false)
  })
})

describe('importing a Slack export', () => {
  const users: SlackUser[] = [
    { id: 'U0DEMO0001', name: 'Alex Rivera', deleted: false, bot: false },
    { id: 'U0NEW00001', name: 'Drew Morgan', deleted: false, bot: false },
  ]
  const day = (clockIn: string, clockOut: string): ParsedDay => ({
    checks: [
      { name: 'Drew Morgan', slackUserId: null, direction: 'in', at: teamInstant('2026-01-20', clockIn) },
      { name: 'Drew Morgan', slackUserId: null, direction: 'out', at: teamInstant('2026-01-20', clockOut) },
      { name: 'Someone Unknown', slackUserId: null, direction: 'in', at: teamInstant('2026-01-20', clockIn) },
    ],
    polls: [{ at: teamInstant('2026-01-20', '09:00'), yes: ['U0NEW00001'], no: ['U0DEMO0001'] }],
  })

  it('plans new people, check-ins and answers, and flags names it couldn’t match', () => {
    const plan = planImport(users, [day('18:00', '20:00')], existing())
    expect(plan.newPeople.map((p) => p.name).sort()).toEqual(['Drew Morgan', 'Someone Unknown'])
    expect(plan.newChecks).toHaveLength(3)
    expect(plan.newRsvps).toHaveLength(2)
    expect(plan.unmatched).toEqual(['Someone Unknown'])
    expect(plan.days).toBe(1)
  })

  it('adds nothing the second time the same export is imported', async () => {
    const first = await applyImport(planImport(users, [day('18:00', '20:00')], existing()))
    expect(first.ok).toBe(true)
    const again = planImport(users, [day('18:00', '20:00')], existing())
    expect([again.newPeople.length, again.newChecks.length, again.newRsvps.length, again.changedRsvps.length]).toEqual([0, 0, 0, 0])
    expect(again.alreadyThere).toBe(3)
  })

  it('updates changed poll answers, but never one a mentor set by hand', async () => {
    await applyImport(planImport(users, [day('18:00', '20:00')], existing()))
    const alex = person('Alex Rivera')
    await setRsvp(alex.id, '2026-01-20', 'yes')
    const changed: ParsedDay = { checks: [], polls: [{ at: teamInstant('2026-01-20', '10:00'), yes: ['U0DEMO0001'], no: ['U0NEW00001'] }] }
    const plan = planImport(users, [changed], existing())
    expect(plan.changedRsvps).toHaveLength(1)
    expect(plan.keptManual).toBe(0)
    const flipped: ParsedDay = { checks: [], polls: [{ at: teamInstant('2026-01-20', '11:00'), yes: [], no: ['U0DEMO0001'] }] }
    expect(planImport(users, [flipped], existing()).keptManual).toBe(1)
  })

  it('keeps an ignored check-in ignored when importing again', async () => {
    await applyImport(planImport(users, [day('18:00', '20:00')], existing()))
    const check = checksTable.rows().find((c) => Date.parse(c.at) === Date.parse(teamInstant('2026-01-20', '20:00')))!
    await removeCheck(check)
    expect(planImport(users, [day('18:00', '20:00')], existing()).newChecks).toHaveLength(0)
  })
})

describe('downloads', () => {
  it('makes a points sheet with a row per person and a column per meeting day', () => {
    const rows = sheetRows(report(), 'points')
    expect(rows[0]).toEqual(['Name', 'Points', 'Hours', 'Days here', '2026-01-05', '2026-01-06', '2026-01-08', '2026-01-10', '2026-01-12', '2026-01-13', '2026-01-15'])
    // Alex: 18 points; 2.5 + 2.42 + 2.75 + 2 + 2.22 hours over the 5 days with a check-out.
    expect(rows.find((r) => r[0] === 'Alex Rivera')).toEqual(['Alex Rivera', '18', '11.88', '5', '3', '3', '3', '1', '3', '3', '-1'])
  })

  it('writes CSV that spreadsheets open safely', () => {
    expect(toCsv([['Name', 'Note'], ['=cmd()', 'a, "b"'], ['Ann', '-1']])).toBe('Name,Note\r\n\'=cmd(),"a, ""b"""\r\nAnn,-1\r\n')
  })
})

describe('points periods', () => {
  const period = (name: string) => periodsTable.rows().find((p) => p.name === name)!

  it('counts only the meetings in a period, starting everyone again from the base points', () => {
    const build = period('2026 build season')
    const { from, to } = countRange({ kind: 'period', id: build.id }, periodsTable.rows(), '2026-02-01')
    const season = buildReport(peopleTable.rows(), checksTable.rows(), rsvpsTable.rows(), { from, to })
    expect(season.days).toEqual(['2026-01-10', '2026-01-12', '2026-01-13', '2026-01-15'])
    // Alex: +1 on Jan 10 (said no, didn't come), +3, +3, then −1 on Jan 15 (never checked out), + base 3. Jan 5, 6 and 8 don't count.
    expect(season.rows.find((r) => r.person.name === 'Alex Rivera')?.points).toBe(9)
  })

  it('saves, changes and removes a period', async () => {
    const added = await savePeriod({ name: '  2026 offseason ', first_day: '2026-05-01', last_day: null })
    expect(added.ok && added.value).toMatchObject({ name: '2026 offseason', first_day: '2026-05-01', last_day: null })
    const id = period('2026 offseason').id
    expect((await savePeriod({ name: '2026 offseason', first_day: '2026-05-01', last_day: '2026-12-20' }, id)).ok).toBe(true)
    expect(period('2026 offseason').last_day).toBe('2026-12-20')
    expect((await removePeriod(id)).ok).toBe(true)
    expect(periodsTable.rows().map((p) => p.name)).toEqual(['2026 build season', '2026 preseason'])
  })

  it('refuses a period without a name or first day, ending before it starts, or named like another', async () => {
    const error = async (fields: { name: string; first_day: string; last_day: string | null }, id?: string) => {
      const result = await savePeriod(fields, id)
      return result.ok ? null : result.error
    }
    expect(await error({ name: ' ', first_day: '2026-05-01', last_day: null })).toMatch(/name/)
    expect(await error({ name: 'Fall', first_day: '', last_day: null })).toMatch(/first day/)
    expect(await error({ name: 'Fall', first_day: '2026-09-01', last_day: '2026-08-01' })).toMatch(/before the first day/)
    expect(await error({ name: '2026 BUILD SEASON', first_day: '2026-09-01', last_day: null })).toMatch(/already a period/)
    // Keeping its own name while changing its dates is fine.
    const build = period('2026 build season')
    expect(await error({ name: '2026 build season', first_day: '2026-01-10', last_day: '2026-04-18' }, build.id)).toBeNull()
  })
})

describe('sorting', () => {
  const names = (by: Parameters<typeof sortRows>[1]) => sortRows(report().rows, by).map((r) => r.person.name)

  it('puts the most first for points, hours and days here, and names A to Z, with hours sorted apart from points', () => {
    const rows = report().rows
    for (const by of ['points', 'hours', 'days'] as const) {
      const value = (r: (typeof rows)[number]) => (by === 'points' ? r.points : by === 'hours' ? r.hours : r.daysPresent)
      const sorted = sortRows(rows, by)
      for (let i = 1; i < sorted.length; i++) expect(value(sorted[i - 1])).toBeGreaterThanOrEqual(value(sorted[i]))
    }
    expect(names('name')).toEqual([...names('name')].sort((a, b) => a.localeCompare(b)))
    // Without hidden people, as the sheets open. Alex has the most points (18) but
    // Casey the most hours (17.3); Sam is third on points (15) but behind Jordan on hours (7.5 to 8.8).
    const shown = buildReport(peopleTable.rows().filter((p) => !p.hidden), checksTable.rows(), rsvpsTable.rows()).rows
    expect(sortRows(shown, 'points').slice(0, 3).map((r) => r.person.name)).toEqual(['Alex Rivera', 'Casey Nguyen', 'Sam Ortiz'])
    expect(sortRows(shown, 'hours').slice(0, 3).map((r) => r.person.name)).toEqual(['Casey Nguyen', 'Alex Rivera', 'Jordan Kim'])
  })
})

describe('your own attendance', () => {
  afterEach(() => setDemoRole('student'))

  it('finds your attendance by your Slack account', () => {
    const members = membersTable.rows()
    const alex = members.find((m) => m.name === 'Alex Rivera')!
    const morgan = members.find((m) => m.name === 'Morgan Lee')!
    expect(findMyPerson(peopleTable.rows(), members, alex.id)?.name).toBe('Alex Rivera')
    // Morgan has never checked in, so there's nothing to find.
    expect(findMyPerson(peopleTable.rows(), members, morgan.id)).toBeNull()
    expect(findMyPerson(peopleTable.rows(), members, 'not-a-member')).toBeNull()
  })

  it("gives everyone the same numbers from their own rows as the mentors' sheets show", () => {
    for (const range of [{}, { from: '2026-01-10' }]) {
      const team = buildReport(peopleTable.rows(), checksTable.rows(), rsvpsTable.rows(), range)
      for (const row of team.rows) {
        const own = buildReport(
          [row.person],
          checksTable.rows().filter((c) => c.person_id === row.person.id),
          rsvpsTable.rows().filter((r) => r.person_id === row.person.id),
          range,
        ).rows[0]
        expect([own.points, own.hours, own.daysPresent]).toEqual([row.points, row.hours, row.daysPresent])
      }
    }
  })

  const home = (hook: () => string) => renderToString(createElement(() => createElement('p', null, hook())))

  it("shows students their own points and hours this period on the home page, and nobody else's, and mentors how many came to the last meeting on Team attendance", () => {
    setDemoRole('student')
    // Alex, in the 2026 build season: 9 points, and 4.2 hours (Jan 12 and 13; Jan 15 has no check-out).
    expect(home(() => useAttendanceSummary().text)).toBe('<p>You: 9 points · 4.2 hours</p>')
    setDemoRole('mentor')
    expect(home(() => useTeamAttendanceSummary().text)).toMatch(/^<p>\d+ at /)
  })
})

describe('requests for missing hours', () => {
  afterEach(() => setDemoRole('student'))
  const request = (name: string) => requestsTable.rows().find((r) => r.person_id === person(name).id && r.status === 'pending')!
  const season = (name: string) => buildReport(peopleTable.rows(), checksTable.rows(), rsvpsTable.rows(), { from: '2026-01-10' }).rows.find((r) => r.person.name === name)!

  it('lets people ask about a day, once at a time', async () => {
    const asked = await requestHours(person('Alex Rivera'), { day: '2026-01-13', inClock: '', outClock: '20:45', note: ' Left late ' })
    expect(asked.ok && asked.value).toMatchObject({ day: '2026-01-13', in_at: null, out_at: teamInstant('2026-01-13', '20:45'), note: 'Left late', status: 'pending' })
    // Alex already has one waiting for Jan 15.
    expect(await requestHours(person('Alex Rivera'), { day: '2026-01-15', inClock: '', outClock: '20:40', note: 'Again' })).toEqual({
      ok: false,
      error: `You already asked about ${dayLabel('2026-01-15')}. Take that request back first to change it.`,
    })
    expect(await requestHours(person('Alex Rivera'), { day: '2026-01-14', inClock: '', outClock: '', note: 'x' })).toMatchObject({ ok: false })
  })

  it('lets people take back a waiting request, but not a decided one', async () => {
    expect(await cancelRequest(request('Alex Rivera'))).toEqual({ ok: true, value: null })
    const declined = requestsTable.rows().find((r) => r.status === 'declined')!
    expect(await cancelRequest(declined)).toEqual({ ok: false, error: 'A mentor already decided that one.' })
  })

  it("only lets a mentor approve, which adds the hours, so the person's points update", async () => {
    // Alex forgot to check out on Jan 15: −1 that day, so 9 points this season.
    expect(season('Alex Rivera').points).toBe(9)
    // The database refuses a student too (supabase/tests/attendance-requests.test.ts). Here, they're told who can.
    expect(await decideRequest(request('Alex Rivera'), true)).toMatchObject({ ok: false, error: /Only mentors and admins/ })
    expect(season('Alex Rivera').points).toBe(9)
    setDemoRole('mentor')
    const approved = await decideRequest(request('Alex Rivera'), true)
    expect(approved.ok && approved.value).toMatchObject({ status: 'approved', decided_by: expect.any(String) })
    // 18:10 to 20:40 is a full session: 3 points instead of −1.
    expect(season('Alex Rivera').points).toBe(13)
    expect(season('Alex Rivera').hours).toBeCloseTo(2 + 2.2167 + 2.5, 3)
  })

  it('adds nothing when a mentor declines, and decides only once', async () => {
    setDemoRole('admin')
    const before = checksTable.rows().length
    const jordan = request('Jordan Kim')
    expect(await decideRequest(jordan, false)).toMatchObject({ ok: true, value: { status: 'declined' } })
    expect(checksTable.rows()).toHaveLength(before)
    const again = requestsTable.rows().find((r) => r.id === jordan.id)!
    expect(await decideRequest(again, true)).toEqual({ ok: false, error: 'That request was already declined.' })
  })
})

describe('which dates are counted', () => {
  afterEach(() => setDemoRole('student'))

  it('shows everyone the date controls, opening on the most recent period, and lets only mentors and admins save periods', async () => {
    const { default: AttendancePage } = await import('./AttendancePage')
    for (const role of ['student', 'mentor', 'admin'] as const) {
      setDemoRole(role)
      const page = renderToString(createElement(AttendancePage))
      expect(page, role).toContain('Count points over')
      expect(page, role).toContain('2026 build season')
      // Saving periods is on Team attendance, which only mentors and admins can open.
      expect(page, role).not.toContain('>Edit periods<')
    }
    const { default: TeamAttendancePage } = await import('./TeamAttendancePage')
    expect(teamAttendance.roles).toEqual(['mentor', 'admin'])
    const team = renderToString(createElement(TeamAttendancePage))
    expect(team).toContain('Count points over')
    expect(team).toContain('>Edit periods<')
  })
})

describe('what Attendance puts on the home page', () => {
  const now = Date.parse('2026-01-20T18:00:00Z')
  const sentHoursAgo = (hours: number) => ({ ...requestsTable.demoRows[0], created_at: new Date(now - hours * 3_600_000).toISOString() })

  it('leaves alone a request sent today, and speaks up once one has waited a day, counting only the late ones', () => {
    expect(lateRequests([sentHoursAgo(3)], now)).toEqual([])
    expect(lateRequests([sentHoursAgo(23)], now)).toEqual([])
    expect(lateRequests([sentHoursAgo(30)], now)).toHaveLength(1)
    expect(lateRequests([sentHoursAgo(2), sentHoursAgo(40), sentHoursAgo(50)], now)).toHaveLength(2)
  })

  it('speaks up about a Monday off request once it has waited a day, or its Monday is tomorrow or sooner', () => {
    // On Tuesday Jan 20, about a waiting request: [sent hours ago, its Monday, late?]
    const cases: [hours: number, day: string, late: boolean][] = [
      [3, '2026-01-26', false],
      [30, '2026-01-26', true],
      [3, '2026-01-21', true],
      [3, '2026-01-19', true],
    ]
    const waiting = absencesTable.demoRows.find((a) => a.status === 'pending')!
    for (const [hours, day, late] of cases) {
      const absence = { ...waiting, day, created_at: new Date(now - hours * 3_600_000).toISOString() }
      expect(lateAbsences([absence], now), `${hours} h, ${day}`).toHaveLength(late ? 1 : 0)
      expect(lateAbsences([{ ...absence, status: 'approved' }], now)).toEqual([])
    }
  })

  it("says nothing about last night's pull, or when it has never run (a setup job, not an alarm), and speaks up when one stopped", () => {
    const pulledHoursAgo = (hours: number) => ({ ...syncsTable.demoRows[0], created_at: new Date(now - hours * 3_600_000).toISOString() })
    expect(pullIsLate(pulledHoursAgo(10), now)).toBe(false)
    expect(pullIsLate(pulledHoursAgo(35), now)).toBe(false)
    expect(pullIsLate(pulledHoursAgo(40), now)).toBe(true)
    expect(pullIsLate(null, now)).toBe(false)
  })
})

describe('required Mondays', () => {
  afterEach(() => setDemoRole('student'))
  // January 2026's Monday meetings in demo mode, looked at on Jan 20: Jan 26 is still to come.
  const january = () => mondayMeetings(demoMondayEvents('2026-01-01', '2026-01-31', '2026-01-20'), notRequiredTable.rows(), {})

  it("shows who came, who was excused, who's waiting and who missed each required Monday, leaving out the one a mentor marked", () => {
    expect(january().map((m) => [m.day, m.required])).toEqual([
      ['2026-01-05', true],
      ['2026-01-12', true],
      ['2026-01-19', false],
      ['2026-01-26', true],
    ])
    const people = requiredPeople(peopleTable.rows(), activeRosterIds(studentsTable.rows()))
    const rows = requiredReport(people, checksTable.rows(), absencesTable.rows(), requiredDays(january()), '2026-01-20')
    const statuses = Object.fromEntries(rows.map((r) => [r.person.name, [...r.days.values()].join(' ')]))
    // Most missed first.
    expect(Object.keys(statuses)).toEqual(['Quinn Patel', 'Taylor Brooks', 'Jordan Kim', 'Alex Rivera', 'Casey Nguyen'])
    expect(statuses).toEqual({
      'Quinn Patel': 'missed missed upcoming',
      'Taylor Brooks': 'missed missed upcoming',
      'Jordan Kim': 'missed came waiting',
      'Alex Rivera': 'came came upcoming',
      'Casey Nguyen': 'excused came upcoming',
    })
    // Sam's was sent ahead of time; Casey's the day after; Jordan's is ahead of time and waiting.
    expect(absencesTable.rows().map((a) => sentLate(a))).toEqual([false, true, false])
  })

  it('is only for the people marked active on the Roster, with or without an app account', async () => {
    const required = () => requiredPeople(peopleTable.rows(), activeRosterIds(studentsTable.rows())).map((p) => p.name)
    // Taylor and Quinn have no app account. Sam isn't active, and Pat is hidden.
    expect(required()).toEqual(['Alex Rivera', 'Casey Nguyen', 'Jordan Kim', 'Quinn Patel', 'Taylor Brooks'])
    setDemoRole('mentor')
    const jordan = rosterEntries(peopleTable.rows(), membersTable.rows(), studentsTable.rows(), []).find((e) => e.name === 'Jordan Kim')!
    expect(await setActive(jordan, false)).toEqual({ ok: true, value: null })
    expect(required()).toEqual(['Alex Rivera', 'Casey Nguyen', 'Quinn Patel', 'Taylor Brooks'])
  })

  it('lets people ask for a required Monday off, once, and take it back while it waits', async () => {
    const alex = person('Alex Rivera')
    const required = requiredDays(january())
    const sent = await sendAbsence(alex, { day: '2026-01-26', reason: ' Robotics camp ' }, required)
    expect(sent.ok && sent.value).toMatchObject({ person_id: alex.id, day: '2026-01-26', reason: 'Robotics camp', status: 'pending' })
    expect(await sendAbsence(alex, { day: '2026-01-26', reason: 'Again' }, required)).toMatchObject({ ok: false, error: /already asked/ })
    expect(await sendAbsence(alex, { day: '2026-01-19', reason: 'Holiday' }, required)).toMatchObject({ ok: false, error: /isn't a required Monday/ })
    expect(sent.ok && (await takeBackAbsence(sent.value))).toEqual({ ok: true, value: null })
    // Mentors and admins don't send them (the database refuses them too).
    setDemoRole('mentor')
    expect(await sendAbsence(alex, { day: '2026-01-26', reason: 'Away' }, required)).toMatchObject({ ok: false, error: /mentors and admins don't send/ })
  })

  it('lets mentors and admins approve or decline a request, and change their mind; after that, only a mentor removes it', async () => {
    const jordans = () => absencesTable.rows().find((a) => a.reason === 'Band concert')!
    // The database refuses a student too (supabase/tests/attendance-required-mondays.test.ts). Here, they're told who can.
    expect(await decideAbsence(jordans(), true)).toMatchObject({ ok: false, error: /Only mentors and admins/ })
    setDemoRole('mentor')
    expect(await decideAbsence(jordans(), false)).toMatchObject({ ok: true, value: { status: 'declined', decided_by: DEMO_PEOPLE.pat } })
    expect(await decideAbsence(jordans(), true)).toMatchObject({ ok: true, value: { status: 'approved' } })
    const people = requiredPeople(peopleTable.rows(), activeRosterIds(studentsTable.rows()))
    const jordan = requiredReport(people, checksTable.rows(), absencesTable.rows(), requiredDays(january()), '2026-01-20').find((r) => r.person.name === 'Jordan Kim')!
    expect(jordan.days.get('2026-01-26')).toBe('excused')
    setDemoRole('student')
    expect(await takeBackAbsence(jordans())).toMatchObject({ ok: false, error: /already approved/ })
  })

  it("shows mentors everyone's Mondays and the absences, and students the Mondays coming up", async () => {
    // The page shows the weeks around today, so look at it on Jan 20, 2026 (noon in Champaign),
    // as the other tests here do. Without this, the test breaks once January 2026 is far enough past.
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-01-20T18:00:00Z'))
    onTestFinished(() => { vi.useRealTimers() })
    const { MyMondays, RequiredMondaysPanel } = await import('./RequiredMondays')
    const range = { from: '2026-01-01' }
    await loadMondayMeetings(range)
    // The words on the page, without the HTML.
    const text = (html: string) => html.replace(/<[^>]*>/g, '').replace(/&#x27;/g, "'")
    const mentors = text(renderToString(createElement(RequiredMondaysPanel, { range, search: '' })))
    // Jan 5 and 12 are required; Jan 19 is marked not required.
    // Taylor has no app account but is active on the Roster.
    for (const text of [
      'Mon, Jan 5', 'Mon, Jan 12', 'Jordan Kim', 'Taylor Brooks', 'Missed', 'Excused', 'MLK Day, no meeting', 'Make required', 'Was sick', 'Sent after',
      // The request waiting to be decided, and the link to send out.
      'Monday off requests', '1 waiting', 'Band concert', 'Approve', 'Decline', 'Copy link', '#/attendance/mondays',
    ]) {
      expect(mentors, text).toContain(text)
    }
    // Only people active on the Roster: not Sam, or Sam's absence.
    for (const text of ['Sam Ortiz', 'Family trip']) expect(mentors, text).not.toContain(text)
    setDemoRole('student')
    const alex = text(renderToString(createElement(MyMondays, { range })))
    expect(alex).toContain('Came 2 · Excused 0 · Missed 0')
    expect(alex).toContain('Ask for it off')
    // Mentors and admins don't get the panel at all.
    setDemoRole('mentor')
    expect(renderToString(createElement(MyMondays, { range }))).toBe('')
  })

  it('lets only mentors and admins mark a Monday not required, and required again', async () => {
    // The database refuses a student too (supabase/tests/attendance-required-mondays.test.ts). Here, they're told who can.
    expect(await setMondayRequired('2026-01-26', false, 'Snow day')).toMatchObject({ ok: false, error: /Only mentors and admins/ })
    setDemoRole('mentor')
    expect(await setMondayRequired('2026-01-27', false)).toMatchObject({ ok: false, error: /Pick a Monday/ })
    expect(await setMondayRequired('2026-01-26', false, ' Snow day ')).toEqual({ ok: true, value: null })
    expect(january().find((m) => m.day === '2026-01-26')).toMatchObject({ required: false, reason: 'Snow day' })
    expect(await setMondayRequired('2026-01-19', true)).toEqual({ ok: true, value: null })
    expect(january().map((m) => m.required)).toEqual([true, true, true, false])
  })
})

describe('clocking in from the app', () => {
  afterEach(() => setDemoRole('student'))

  it("says someone is here when they clocked in today and haven't clocked out since", () => {
    const alex = person('Alex Rivera').id
    const now = new Date(teamInstant('2026-02-03', '19:00'))
    const at = (clock: string, direction: 'in' | 'out', ignored = false, day = '2026-02-03') =>
      ({ ...checksTable.demoRows[0], person_id: alex, direction, at: teamInstant(day, clock), ignored })
    const cases: [string, ReturnType<typeof at>[], string | null][] = [
      ['nothing today', [], null],
      ['clocked in', [at('18:00', 'in')], '18:00'],
      ['clocked in twice (a double tap counts once)', [at('18:00', 'in'), at('18:05', 'in')], '18:00'],
      ['clocked out', [at('18:00', 'in'), at('18:40', 'out')], null],
      ['back after clocking out', [at('17:00', 'in'), at('17:30', 'out'), at('18:10', 'in')], '18:10'],
      ['an ignored check-in', [at('18:00', 'in', true)], null],
      ['clocked in yesterday and never out', [at('18:00', 'in', false, '2026-02-02')], null],
    ]
    for (const [what, checks, since] of cases) {
      expect(clockState(checks, alex, now), what).toEqual({ here: since !== null, since: since && teamInstant('2026-02-03', since) })
    }
    expect(whosHere(peopleTable.rows(), cases[4][1], now).map((h) => h.person.name)).toEqual(['Alex Rivera'])
  })

  it('clocks you in and out, once each', async () => {
    const alex = person('Alex Rivera').id
    expect(clockState(checksTable.rows(), alex).here).toBe(false)
    await expect(clock('out')).resolves.toMatchObject({ ok: false, error: expect.stringContaining('not clocked in') })
    await expect(clock('in')).resolves.toMatchObject({ ok: true, value: { person_id: alex, direction: 'in', source: 'app' } })
    await expect(clock('in')).resolves.toMatchObject({ ok: false, error: expect.stringContaining('already clocked in') })
    expect(clockState(checksTable.rows(), alex).here).toBe(true)
    await expect(clock('out')).resolves.toMatchObject({ ok: true })
    expect(clockState(checksTable.rows(), alex).here).toBe(false)
  })

  it('adds your attendance row the first time you clock in, matched to your Slack account', async () => {
    await peopleTable.remove(person('Alex Rivera').id)
    const result = await clock('in')
    expect(result.ok).toBe(true)
    expect(peopleTable.rows().filter((p) => p.slack_user_id === 'U0DEMO0001')).toMatchObject([{ name: 'Alex Rivera', hidden: false }])
  })

  it('lets only mentors and admins clock everyone out, and then nobody is here', async () => {
    await clock('in')
    const here = whosHere(peopleTable.rows(), checksTable.rows()).length
    await expect(clockEveryoneOut()).resolves.toMatchObject({ ok: false, error: expect.stringContaining('mentors') })
    setDemoRole('mentor')
    await expect(clockEveryoneOut()).resolves.toEqual({ ok: true, value: here })
    expect(whosHere(peopleTable.rows(), checksTable.rows())).toEqual([])
    await expect(clockEveryoneOut()).resolves.toEqual({ ok: true, value: 0 })
  })
})

describe('the shop kiosk', () => {
  afterEach(() => setDemoRole('student'))

  it('lists people active on the Roster, or everyone not hidden until anyone is, A to Z', () => {
    const people = peopleTable.rows()
    const names = (active: string[]) => kioskPeople(people, new Set(active.map((n) => person(n).id))).map((p) => p.name)
    expect(names([])).not.toContain('Pat Chen')
    expect(names([])).toEqual([...names([])].sort())
    expect(names(['Sam Ortiz', 'Alex Rivera'])).toEqual(['Alex Rivera', 'Sam Ortiz'])
  })

  it('clocks someone in and out with the PIN, and nothing without it', async () => {
    const quinn = person('Quinn Patel').id
    await expect(kioskList('000000')).resolves.toMatchObject({ ok: false, error: expect.stringContaining('Wrong PIN') })
    await expect(kioskClock('000000', quinn)).resolves.toMatchObject({ ok: false })
    await expect(kioskClock(DEMO_KIOSK_PIN, quinn)).resolves.toMatchObject({ ok: true, value: { direction: 'in' } })
    const listed = await kioskList(DEMO_KIOSK_PIN)
    expect(listed.ok && listed.value.find((p) => p.id === quinn)?.here_since).toBeTruthy()
    await expect(kioskClock(DEMO_KIOSK_PIN, quinn)).resolves.toMatchObject({ ok: true, value: { direction: 'out' } })
    expect(checksTable.rows().filter((c) => c.person_id === quinn && c.source === 'kiosk')).toHaveLength(2)
  })

  it('lets only mentors and admins set the PIN, with 4 to 12 digits, and the old one stops working', async () => {
    await expect(setKioskPin('24681357')).resolves.toMatchObject({ ok: false, error: expect.stringContaining('mentors') })
    setDemoRole('mentor')
    for (const bad of ['123', '1234567890123', '12ab']) {
      await expect(setKioskPin(bad), bad).resolves.toMatchObject({ ok: false, error: expect.stringContaining('4 to 12 digits') })
    }
    await expect(setKioskPin('24681357')).resolves.toEqual({ ok: true, value: null })
    await expect(kioskList(DEMO_KIOSK_PIN)).resolves.toMatchObject({ ok: false })
    await expect(kioskList('24681357')).resolves.toMatchObject({ ok: true })
    await setKioskPin(DEMO_KIOSK_PIN)
  })
})
