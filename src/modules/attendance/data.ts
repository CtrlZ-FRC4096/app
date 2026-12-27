/**
 * Attendance module data: who said they'd come, when they checked in and
 * out, and the points from both. Mentors and admins see everyone's;
 * everyone else sees only their own, matched by their Slack account (see
 * the attendance migrations in supabase/migrations/).
 *
 * The data comes from the attendance channel's Slack export: Simple Poll
 * answers become RSVPs, and Jibble's "jibbled in/out" messages become
 * check-ins and check-outs (slack-export.ts). Mentors fix mistakes here
 * instead of in code: add a missed check-out, change an RSVP, ignore a
 * wrong check-in. Hours and points are worked out in points.ts.
 */
import { useEffect, useMemo, useState } from 'react'
import { getCalendarEvents } from '../../core/calendar'
import { createTable, fail, ok, type Fields, type Result, type Row } from '../../core/table'
import { createStore, useStore } from '../../core/store'
import { DEMO_PEOPLE } from '../../core/demo'
import { isLive, supabase } from '../../core/supabase'
import { membersTable, type Member } from '../../core/members'
import { isMentor, type Role } from '../../core/roles'
import { currentUser, useSession } from '../../core/session'
import { plural } from '../../core/format'
import type { Notice } from '../../core/registry'
import { BASE_POINTS, buildReport, sessions, type DayRecord, type PersonReport, type Report } from './points'
import { countRange, type CountRange, type Counting, type Period } from './periods'
import { checkRequest, type HoursRequestInput, type RequestStatus } from './requests'
import {
  addDays, calendarWindow, checkAbsence, DAYS_AHEAD, isRequiredWeekday, MAX_NOT_REQUIRED_REASON, mondayMeetings, requiredReport,
  type AbsenceInput, type AbsenceStatus, type Meeting, type MeetingEvent, type RequiredRow,
} from './required'
import { ago, dayLabel, teamClock, teamDay, teamInstant, today } from './time'
import { nameKey, resolve, slackKey, type ParsedDay, type SlackUser } from './slack-export'
import { activeRosterIds, studentsTable, useActiveRosterIds } from '../roster/data'

export interface AttendancePerson extends Row {
  slack_user_id: string | null
  name: string
  /** Hidden people (mentors, parents) stay in the data but not in the tables. */
  hidden: boolean
  created_by: string | null
}

export interface AttendanceCheck extends Row {
  person_id: string
  direction: 'in' | 'out'
  /** ISO instant. */
  at: string
  /** From Jibble's Slack messages, added by a mentor, or clocked in from the app or the shop kiosk. */
  source: 'jibble' | 'manual' | 'app' | 'kiosk'
  /** An imported check a mentor has ignored. Kept so importing again doesn't bring it back. */
  ignored: boolean
  created_by: string | null
}

export interface AttendanceRsvp extends Row {
  person_id: string
  /** The meeting day, like "2026-01-09". */
  day: string
  coming: boolean
  source: 'poll' | 'manual'
  created_by: string | null
}

/** The dates points are counted over, like "2027 build season" (see periods.ts). */
export interface AttendancePeriod extends Row, Period {
  created_by: string | null
}

/** Someone asking for hours Jibble missed, for a mentor to approve or decline (see requests.ts). */
export interface AttendanceRequest extends Row {
  person_id: string
  /** The meeting day, like "2026-01-13". */
  day: string
  /** ISO instants, or null for one Jibble already has. */
  in_at: string | null
  out_at: string | null
  note: string
  status: RequestStatus
  /** Who asked. */
  created_by: string | null
  decided_at: string | null
  decided_by: string | null
}

/** Someone asking for a required Monday off. Only an approved one counts as excused (see required.ts). */
export interface AttendanceAbsence extends Row {
  person_id: string
  /** The Monday, like "2026-01-12". */
  day: string
  reason: string
  /** Who sent it. */
  created_by: string | null
  /** Waiting for a mentor or admin, until one approves or declines it. */
  status: AbsenceStatus
  decided_at: string | null
  decided_by: string | null
}

/** A Monday a mentor said isn't required, like a holiday that's still on the calendar. */
export interface AttendanceNotRequired extends Row {
  day: string
  reason: string
  created_by: string | null
}

/** One automatic pull from the Slack channel (see sync.ts). */
export interface AttendanceSync extends Row {
  newest_message_at: string | null
  people_added: number
  checks_added: number
  rsvps_changed: number
}

// ---------------------------------------------------------------------------
// Example data: made-up people and five meetings, covering each kind of day.

// The last two are the required Monday meetings on Jan 5 and Jan 12 (see
// DEMO_MONDAYS below). They're last so the rows before them keep their ids.
const DEMO_DAYS = ['2026-01-06', '2026-01-08', '2026-01-10', '2026-01-13', '2026-01-15', '2026-01-05', '2026-01-12']
const DEMO_CREATED = '2026-01-20T00:00:00Z'

// For each person: per meeting day, their poll answer (y, n or -) and sessions ("18:05-20:30", or "18:10-" if they never checked out).
const DEMO_PATTERN: [name: string, slack: string, hidden: boolean, days: [string, string[]][]][] = [
  ['Alex Rivera', 'U0DEMO0001', false, [['y', ['18:05-20:30']], ['y', ['18:00-20:45']], ['n', []], ['y', ['18:02-20:15']], ['y', ['18:10-']], ['y', ['18:00-20:30']], ['y', ['18:00-20:00']]]],
  ['Jordan Kim', 'U0DEMO0004', false, [['y', ['18:01-20:40']], ['y', ['18:00-19:00']], ['y', []], ['-', ['18:20-20:30']], ['n', ['18:00-20:00']], ['y', []], ['-', ['18:30-19:30']]]],
  ['Sam Ortiz', 'U0DEMO0005', false, [['n', []], ['n', []], ['-', []], ['y', ['18:00-20:30']], ['y', ['18:05-20:35']], ['n', []], ['y', ['18:00-20:30']]]],
  ['Casey Nguyen', 'U0DEMO0006', false, [['-', ['18:00-20:00']], ['-', ['18:15-20:30']], ['y', ['10:00-12:00', '13:00-15:30']], ['y', ['18:00-21:00']], ['y', ['18:00-20:50']], ['y', []], ['y', ['18:00-20:45']]]],
  ['Taylor Brooks', 'U0DEMO0007', false, [['y', []], ['y', []], ['n', []], ['y', ['18:30-19:15']], ['-', []], ['y', []], ['n', []]]],
  ['Quinn Patel', 'U0DEMO0008', false, [['-', []], ['-', []], ['-', []], ['-', ['18:00-20:00']], ['-', ['18:00-20:10']], ['-', []], ['-', []]]],
  ['Pat Chen', 'U0DEMO0002', true, [['-', ['17:45-21:00']], ['-', ['17:50-21:00']], ['-', ['09:45-15:45']], ['-', ['17:45-21:00']], ['-', ['17:45-21:00']], ['-', ['17:45-21:00']], ['-', ['17:45-21:00']]]],
]

const demoId = (table: number, n: number) => `00000000-0000-4000-8000-${table.toString(16).padStart(4, '0')}${n.toString(16).padStart(8, '0')}`

const DEMO_PEOPLE_ROWS: AttendancePerson[] = []
const DEMO_CHECKS: AttendanceCheck[] = []
const DEMO_RSVPS: AttendanceRsvp[] = []
DEMO_PATTERN.forEach(([name, slack, hidden, days], p) => {
  const person = demoId(0xa1, p + 1)
  DEMO_PEOPLE_ROWS.push({ id: person, slack_user_id: slack, name, hidden, created_at: DEMO_CREATED, created_by: DEMO_PEOPLE.pat })
  days.forEach(([answer, sessions], d) => {
    const day = DEMO_DAYS[d]
    if (answer !== '-') {
      DEMO_RSVPS.push({ id: demoId(0xa3, DEMO_RSVPS.length + 1), person_id: person, day, coming: answer === 'y', source: 'poll', created_at: DEMO_CREATED, created_by: DEMO_PEOPLE.pat })
    }
    for (const session of sessions) {
      const [start, end] = session.split('-')
      for (const [direction, clock] of [['in', start], ['out', end]] as const) {
        if (!clock) continue
        DEMO_CHECKS.push({ id: demoId(0xa2, DEMO_CHECKS.length + 1), person_id: person, direction, at: teamInstant(day, clock), source: 'jibble', ignored: false, created_at: DEMO_CREATED, created_by: DEMO_PEOPLE.pat })
      }
    }
  })
})

export const peopleTable = createTable<AttendancePerson>('attendance_people', { demo: DEMO_PEOPLE_ROWS, sort: (a, b) => a.name.localeCompare(b.name) })
export const checksTable = createTable<AttendanceCheck>('attendance_checks', { demo: DEMO_CHECKS, sort: (a, b) => Date.parse(a.at) - Date.parse(b.at) })
export const rsvpsTable = createTable<AttendanceRsvp>('attendance_rsvps', { demo: DEMO_RSVPS, sort: (a, b) => a.day.localeCompare(b.day) })
export const periodsTable = createTable<AttendancePeriod>('attendance_periods', {
  demo: [
    { id: demoId(0xa5, 1), name: '2026 preseason', first_day: '2026-01-01', last_day: '2026-01-09', created_at: DEMO_CREATED, created_by: DEMO_PEOPLE.pat },
    { id: demoId(0xa5, 2), name: '2026 build season', first_day: '2026-01-10', last_day: null, created_at: DEMO_CREATED, created_by: DEMO_PEOPLE.pat },
  ],
  sort: (a, b) => b.first_day.localeCompare(a.first_day) || a.name.localeCompare(b.name),
})
export const syncsTable = createTable<AttendanceSync>('attendance_syncs', {
  demo: [{ id: demoId(0xa4, 1), created_at: '2026-01-16T03:07:00Z', newest_message_at: '2026-01-16T02:52:00Z', people_added: 0, checks_added: 9, rsvps_changed: 1 }],
})

// Alex forgot to check out on Jan 15, Jordan's Jibble didn't work at the
// Jan 10 Saturday build, and a mentor declined one of Sam's.
export const requestsTable = createTable<AttendanceRequest>('attendance_requests', {
  demo: [
    {
      id: demoId(0xa6, 1), person_id: demoId(0xa1, 3), day: '2026-01-06', in_at: teamInstant('2026-01-06', '18:00'), out_at: teamInstant('2026-01-06', '20:00'),
      note: 'I was at the robot demo at the library.', status: 'declined', created_at: '2026-01-07T02:00:00Z', created_by: DEMO_PEOPLE.sam,
      decided_at: '2026-01-07T15:00:00Z', decided_by: DEMO_PEOPLE.pat,
    },
    {
      id: demoId(0xa6, 2), person_id: demoId(0xa1, 2), day: '2026-01-10', in_at: teamInstant('2026-01-10', '10:00'), out_at: teamInstant('2026-01-10', '15:00'),
      note: "Jibble wasn't working at the Saturday build.", status: 'pending', created_at: '2026-01-11T01:00:00Z', created_by: DEMO_PEOPLE.jordan,
      decided_at: null, decided_by: null,
    },
    {
      id: demoId(0xa6, 3), person_id: demoId(0xa1, 1), day: '2026-01-15', in_at: null, out_at: teamInstant('2026-01-15', '20:40'),
      note: 'Forgot to check out after the meeting.', status: 'pending', created_at: '2026-01-16T14:00:00Z', created_by: DEMO_PEOPLE.alex,
      decided_at: null, decided_by: null,
    },
  ],
})

// Required Mondays, for people active on the Roster only (everyone here
// but Sam, whose access is switched off). Jordan, Taylor and Quinn missed
// Jan 5, and Casey missed it too but said why the day after. Taylor and
// Quinn missed Jan 12 as well. Sam's absence is left out of the mentors'
// view. Jordan has asked for Jan 26 off, and it's waiting for a mentor.
// Jan 19 is MLK Day: still on the calendar, but a mentor marked it not
// required.
export const absencesTable = createTable<AttendanceAbsence>('attendance_absences', {
  demo: [
    {
      id: demoId(0xa7, 1), person_id: demoId(0xa1, 3), day: '2026-01-05', reason: 'Family trip over winter break', created_at: '2026-01-02T16:00:00Z',
      created_by: DEMO_PEOPLE.sam, status: 'approved', decided_at: '2026-01-02T20:00:00Z', decided_by: DEMO_PEOPLE.pat,
    },
    {
      id: demoId(0xa7, 2), person_id: demoId(0xa1, 4), day: '2026-01-05', reason: 'Was sick', created_at: '2026-01-06T15:00:00Z',
      created_by: DEMO_PEOPLE.casey, status: 'approved', decided_at: '2026-01-06T18:00:00Z', decided_by: DEMO_PEOPLE.pat,
    },
    {
      id: demoId(0xa7, 3), person_id: demoId(0xa1, 2), day: '2026-01-26', reason: 'Band concert', created_at: '2026-01-19T22:00:00Z',
      created_by: DEMO_PEOPLE.jordan, status: 'pending', decided_at: null, decided_by: null,
    },
  ],
  sort: (a, b) => a.day.localeCompare(b.day) || a.created_at.localeCompare(b.created_at),
  // 2: requests wait for a mentor to approve them (status, decided_at, decided_by).
  version: 2,
})
export const notRequiredTable = createTable<AttendanceNotRequired>('attendance_not_required', {
  demo: [{ id: demoId(0xa8, 1), day: '2026-01-19', reason: 'MLK Day, no meeting', created_at: DEMO_CREATED, created_by: DEMO_PEOPLE.pat }],
  sort: (a, b) => a.day.localeCompare(b.day),
})

/** The latest automatic pull from Slack, or null if it has never run. */
export function useLastPull(): AttendanceSync | null {
  const syncs = syncsTable.useRows()
  return syncs[syncs.length - 1] ?? null
}

// ---------------------------------------------------------------------------
// Reading.

export function useAttendance() {
  return { people: peopleTable.useRows(), checks: checksTable.useRows(), rsvps: rsvpsTable.useRows() }
}

/** The report for part of the season. Hidden people are left out unless asked for. */
export function useReport(range: { from?: string; to?: string }, showHidden = false): Report<AttendancePerson> {
  const { people, checks, rsvps } = useAttendance()
  const { from, to } = range
  const day = today()
  return useMemo(
    () => buildReport(showHidden ? people : people.filter((p) => !p.hidden), checks, rsvps, { from, to }, day),
    [people, checks, rsvps, from, to, day, showHidden],
  )
}

// What the tab counts points over. It lasts while the app is open, so going
// to another tab and back keeps it; reloading goes back to today's period.
const countingStore = createStore<Counting>('attendance-counting', 1, () => null, { persist: false })

/**
 * The dates the tab counts points over, and a way to change them. It opens
 * on the most recent period mentors saved (see latestPeriod in periods.ts);
 * anyone can switch to another period, all time, or dates they pick.
 */
export function useCountRange(): CountRange<AttendancePeriod> & { set: (next: Counting) => void } {
  const periods = periodsTable.useRows()
  const counting = useStore(countingStore)
  const [day] = useState(today)
  return { ...countRange(counting, periods, day), set: countingStore.set }
}

// ---------------------------------------------------------------------------
// Your own attendance. Everyone sees this, students included. In the team
// database, students can only read their own rows anyway; in demo mode
// every row is there, so this picks out yours.

/** The signed-in person's attendance row: the one with their Slack account, or null if there isn't one yet. */
export function findMyPerson(people: AttendancePerson[], members: Member[], userId: string): AttendancePerson | null {
  const slack = members.find((m) => m.id === userId)?.slack_user_id
  return (slack && people.find((p) => p.slack_user_id === slack)) || null
}

/**
 * Your own attendance over part of the season: your row of the report
 * (points, hours and each of your days), or null when you have nothing in
 * these dates. Days you have no record for score 0, so these are the same
 * numbers the mentors' sheets show for you.
 */
export function useMyAttendance(range: { from?: string; to?: string }): { person: AttendancePerson | null; row: PersonReport<AttendancePerson> | null } {
  const { id } = useSession()
  const { people, checks, rsvps } = useAttendance()
  const members = membersTable.useRows()
  const person = findMyPerson(people, members, id)
  const { from, to } = range
  const day = today()
  const row = useMemo(() => {
    if (!person) return null
    const mine = { checks: checks.filter((c) => c.person_id === person.id), rsvps: rsvps.filter((r) => r.person_id === person.id) }
    return buildReport([person], mine.checks, mine.rsvps, { from, to }, day).rows[0] ?? null
  }, [person, checks, rsvps, from, to, day])
  return { person, row }
}

/** The most recent points period, as dates, for the home page. */
function useTodaysPeriod(): { from?: string; to?: string } {
  const periods = periodsTable.useRows()
  const [day] = useState(today)
  const { from, to } = countRange(null, periods, day)
  return { from, to }
}

/** The module id of Team attendance (index.ts), for links to it: #/team-attendance. */
export const TEAM_ATTENDANCE = 'team-attendance'

/** Attendance's home page tile: your own points and hours this period. */
export function useAttendanceSummary(): Notice {
  const mine = useMyAttendance(useTodaysPeriod())
  if (!mine.person) return { tone: 'plain', text: 'No attendance for you yet' }
  const points = mine.row?.points ?? BASE_POINTS
  return { tone: 'info', text: `You: ${plural(points, 'point', 'points')} · ${(mine.row?.hours ?? 0).toFixed(1)} hours` }
}

/** Team attendance's home page tile, for mentors and admins: how many came to the last meeting. */
export function useTeamAttendanceSummary(): Notice {
  const report = useReport({})
  const last = report.days[report.days.length - 1]
  if (!last) return { tone: 'plain', text: 'No meetings yet' }
  const came = report.rows.filter((row) => row.days.get(last)?.sessions.length).length
  return { tone: 'info', text: `${came} at ${dayLabel(last)}` }
}

/** Pulls run nightly. Longer than this without one means something stopped. */
const PULL_OVERDUE_HOURS = 36

/** A request nobody has answered in this long is overdue. */
const REQUEST_WAITING_HOURS = 24

const hoursSince = (at: string, now: number) => (now - Date.parse(at)) / 3_600_000

/** Requests still waiting a day after they were sent. */
export function lateRequests(requests: AttendanceRequest[], now: number): AttendanceRequest[] {
  return requests.filter((request) => hoursSince(request.created_at, now) > REQUEST_WAITING_HOURS)
}

/**
 * Monday off requests that need deciding soon: waiting more than a day, or
 * for a Monday that's tomorrow or sooner (or already past).
 */
export function lateAbsences(absences: AttendanceAbsence[], now: number): AttendanceAbsence[] {
  const soon = addDays(teamDay(new Date(now).toISOString()), 1)
  return absences.filter((a) => a.status === 'pending' && (hoursSince(a.created_at, now) > REQUEST_WAITING_HOURS || a.day <= soon))
}

/** Whether the nightly pull from Slack looks like it stopped. */
export function pullIsLate(lastPull: AttendanceSync | null, now: number): boolean {
  return lastPull !== null && hoursSince(lastPull.created_at, now) > PULL_OVERDUE_HOURS
}

/**
 * "Needs attention" on the home page, for mentors and admins only, and only
 * when something is late: requests nobody has answered in a day, Monday off
 * requests waiting a day or for a Monday that's nearly here, and a
 * nightly pull from Slack that stopped. Anything still on time belongs on
 * the Team attendance page, not here.
 */
export function useAttendanceAttention(role: Role): Notice[] {
  const lastPull = useLastPull()
  const waiting = useWaitingRequests()
  const absences = absencesTable.useRows()
  const required = useRequiredPeople()
  // Fixed when the page opens, so the list doesn't change while you read it.
  const [openedAt] = useState(() => Date.now())
  if (!isMentor(role)) return []
  const notices: Notice[] = []
  const late = lateRequests(waiting, openedAt)
  if (late.length > 0) {
    const oldest = late.reduce((a, b) => (a.created_at <= b.created_at ? a : b))
    notices.push({
      tone: 'warn',
      text: `${plural(late.length, 'request', 'requests')} for missing hours waiting since ${ago(oldest.created_at, new Date(openedAt))}. Approve or decline them at the bottom of Team attendance.`,
    })
  }
  const active = new Set(required.map((p) => p.id))
  const mondays = lateAbsences(absences.filter((a) => active.has(a.person_id)), openedAt)
  if (mondays.length > 0) {
    notices.push({
      tone: 'warn',
      text: `${plural(mondays.length, 'Monday off request', 'Monday off requests')} waiting. Approve or decline them under Team attendance → Required Mondays.`,
    })
  }
  if (isLive && lastPull && pullIsLate(lastPull, openedAt)) {
    notices.push({
      tone: 'crit',
      text: `Attendance was last pulled from Slack ${ago(lastPull.created_at, new Date(openedAt))}. Check the "Pull attendance from Slack" workflow in GitHub Actions.`,
    })
  }
  return notices
}

// ---------------------------------------------------------------------------
// Requests for missing hours. Anyone asks about their own attendance; mentors
// and admins see everyone's at the bottom of Team attendance and decide.

/** Your requests, newest first. */
export function useMyRequests(): AttendanceRequest[] {
  const { id } = useSession()
  const people = peopleTable.useRows()
  const members = membersTable.useRows()
  const requests = requestsTable.useRows()
  const person = findMyPerson(people, members, id)
  return person ? requests.filter((r) => r.person_id === person.id).sort((a, b) => b.created_at.localeCompare(a.created_at)) : []
}

/** Requests waiting for a mentor, oldest first. */
export function useWaitingRequests(): AttendanceRequest[] {
  return requestsTable.useRows().filter((r) => r.status === 'pending')
}

/** Requests decided lately, newest first. */
export function useDecidedRequests(limit = 5): AttendanceRequest[] {
  const requests = requestsTable.useRows()
  return requests
    .filter((r) => r.status !== 'pending')
    .sort((a, b) => (b.decided_at ?? '').localeCompare(a.decided_at ?? ''))
    .slice(0, limit)
}

/** Ask for hours Jibble missed, for `person` (your own attendance row). */
export async function requestHours(person: AttendancePerson, input: HoursRequestInput): Promise<Result<AttendanceRequest>> {
  const problem = checkRequest(input, today())
  if (problem) return fail(problem)
  if (requestsTable.rows().some((r) => r.person_id === person.id && r.day === input.day && r.status === 'pending')) {
    return fail(`You already asked about ${dayLabel(input.day)}. Take that request back first to change it.`)
  }
  const fields = {
    person_id: person.id,
    day: input.day,
    in_at: input.inClock ? teamInstant(input.day, input.inClock) : null,
    out_at: input.outClock ? teamInstant(input.day, input.outClock) : null,
    note: input.note.trim(),
  }
  // The team database fills in the status and the rest, and doesn't let
  // anyone set them; demo mode needs them here.
  const row = isLive ? fields : { ...fields, status: 'pending' as const, decided_at: null, decided_by: null }
  return requestsTable.insert(row as Fields<AttendanceRequest>)
}

/** Take back a request that's still waiting. */
export async function cancelRequest(request: AttendanceRequest): Promise<Result> {
  if (request.status !== 'pending') return fail('A mentor already decided that one.')
  return requestsTable.remove(request.id)
}

/**
 * Approve or decline a request (mentors and admins). Approving adds its
 * times as check-ins and check-outs made by hand. In the team database a
 * trigger does that in the same step (see the requests migration); demo
 * mode does the same here.
 */
export async function decideRequest(request: AttendanceRequest, approve: boolean): Promise<Result<AttendanceRequest>> {
  const me = currentUser()
  if (!me || !isMentor(me.role)) return fail('Only mentors and admins can approve requests.')
  if (request.status !== 'pending') return fail(`That request was already ${request.status}.`)
  const status = approve ? 'approved' : 'declined'
  if (isLive) return requestsTable.update(request.id, { status })

  const result = await requestsTable.update(request.id, { status, decided_at: new Date().toISOString(), decided_by: me.id })
  if (!result.ok || !approve) return result
  for (const [direction, at] of [['in', request.in_at], ['out', request.out_at]] as const) {
    if (!at) continue
    const same = checksTable.rows().find((c) => c.person_id === request.person_id && c.direction === direction && Date.parse(c.at) === Date.parse(at))
    const added = same
      ? await checksTable.update(same.id, { ignored: false })
      : await checksTable.insert({ person_id: request.person_id, direction, at, source: 'manual', ignored: false })
    if (!added.ok) return added
  }
  return result
}

// ---------------------------------------------------------------------------
// Required Mondays (required.ts). The meetings come from the team calendar;
// mentors mark the ones that aren't required, and anyone says they can't
// make one. None of this changes hours or points.

/**
 * Example Monday meetings for demo mode, which has no team calendar: Jan 5,
 * 12 and 19 (the example check-ins' weeks), and the next few Mondays from
 * today, so the "can't make it" form has something to pick.
 */
export function demoMondayEvents(from: string, to: string, day = today()): MeetingEvent[] {
  const days = ['2026-01-05', '2026-01-12', '2026-01-19']
  let next = day
  while (!isRequiredWeekday(next)) next = addDays(next, 1)
  for (; next <= addDays(day, DAYS_AHEAD); next = addDays(next, 7)) days.push(next)
  return days.filter((d) => d >= from && d <= to).map((d) => ({ title: 'Team meeting', start: teamInstant(d, '18:00'), allDay: false }))
}

interface MeetingsState {
  /** Which dates these are for, like "2026-01-10 2026-02-17". */
  key: string
  events: MeetingEvent[]
  loading: boolean
  error: string | null
}

// The calendar's events for the dates being looked at. Kept while the app is
// open, so going to another tab and back doesn't ask Google again.
const meetingsStore = createStore<MeetingsState>('attendance-mondays', 1, () => ({ key: '', events: [], loading: false, error: null }), { persist: false })
const NO_EVENTS: MeetingEvent[] = []

async function loadMeetings(window: { from: string; to: string }) {
  const key = `${window.from} ${window.to}`
  meetingsStore.set((now) => ({ key, events: now.key === key ? now.events : NO_EVENTS, loading: true, error: null }))
  const result = isLive
    ? await getCalendarEvents(new Date(teamInstant(window.from, '00:00')), new Date(teamInstant(addDays(window.to, 1), '00:00')))
    : ok(demoMondayEvents(window.from, window.to))
  // Someone switched dates while this was loading: keep theirs.
  if (meetingsStore.get().key !== key) return
  meetingsStore.set(result.ok ? { key, events: result.value, loading: false, error: null } : { key, events: NO_EVENTS, loading: false, error: result.error })
}

/** Load the Monday meetings for these dates now, as useMondayMeetings does when the dates change. */
export function loadMondayMeetings(range: { from?: string; to?: string }): Promise<void> {
  return loadMeetings(calendarWindow(range, today()))
}

/**
 * The Monday meetings on the team calendar for the dates being counted,
 * plus the next 4 weeks, each required or not. Loads from Google Calendar
 * when the dates change; `reload` asks again.
 */
export function useMondayMeetings(range: { from?: string; to?: string }): { meetings: Meeting[]; loading: boolean; error: string | null; reload: () => void } {
  const [day] = useState(today)
  const { from, to } = calendarWindow(range, day)
  const key = `${from} ${to}`
  const state = useStore(meetingsStore)
  const notRequired = notRequiredTable.useRows()
  useEffect(() => {
    if (meetingsStore.get().key !== key) void loadMeetings({ from, to })
  }, [key, from, to])
  const events = state.key === key ? state.events : NO_EVENTS
  const meetings = useMemo(() => mondayMeetings(events, notRequired, { from, to }), [events, notRequired, from, to])
  return {
    meetings,
    loading: state.key !== key || state.loading,
    error: state.key === key ? state.error : null,
    reload: () => void loadMeetings({ from, to }),
  }
}

/** The required Mondays among these meetings, as days. */
export function requiredDays(meetings: Meeting[]): string[] {
  return meetings.filter((m) => m.required).map((m) => m.day)
}

/**
 * Who required Mondays are for: the people a mentor marked active on the
 * Roster (`active`, attendance people's ids from activeRosterIds() in the
 * Roster module), with or without an app account.
 */
export function requiredPeople(people: AttendancePerson[], active: Set<string>): AttendancePerson[] {
  return people.filter((p) => active.has(p.id))
}

/** The active people, as attendance people (see requiredPeople). */
export function useRequiredPeople(): AttendancePerson[] {
  const people = peopleTable.useRows()
  const active = useActiveRosterIds()
  return useMemo(() => requiredPeople(people, active), [people, active])
}

/** Whether required Mondays are for you: your attendance row is active on the Roster. */
export function useRequiredForMe(): boolean {
  const { id } = useSession()
  const people = peopleTable.useRows()
  const members = membersTable.useRows()
  const active = useActiveRosterIds()
  const me = findMyPerson(people, members, id)
  return me !== null && active.has(me.id)
}

/** Mentors and admins: every active student's required Mondays, most missed first. */
export function useRequiredReport(meetings: Meeting[]): RequiredRow<AttendancePerson>[] {
  const people = useRequiredPeople()
  const checks = checksTable.useRows()
  const absences = absencesTable.useRows()
  const [day] = useState(today)
  return useMemo(() => requiredReport(people, checks, absences, requiredDays(meetings), day), [people, checks, absences, meetings, day])
}

/** Your own required Mondays, and the absences you've sent, newest Monday first. */
export function useMyMondays(meetings: Meeting[]): { person: AttendancePerson | null; row: RequiredRow<AttendancePerson> | null; absences: AttendanceAbsence[] } {
  const { id } = useSession()
  const { people, checks } = useAttendance()
  const members = membersTable.useRows()
  const absences = absencesTable.useRows()
  const [day] = useState(today)
  const person = findMyPerson(people, members, id)
  return useMemo(() => {
    if (!person) return { person: null, row: null, absences: [] }
    const mine = absences.filter((a) => a.person_id === person.id)
    const row = requiredReport([person], checks.filter((c) => c.person_id === person.id), mine, requiredDays(meetings), day)[0]
    return { person, row, absences: [...mine].sort((a, b) => b.day.localeCompare(a.day)) }
  }, [person, checks, absences, meetings, day])
}

/** The absences active students sent for these days, newest Monday first. */
export function useAbsences(days: string[]): AttendanceAbsence[] {
  const absences = absencesTable.useRows()
  const people = useRequiredPeople()
  return useMemo(() => {
    const wanted = new Set(days)
    const required = new Set(people.map((p) => p.id))
    return absences
      .filter((a) => wanted.has(a.day) && required.has(a.person_id))
      .sort((a, b) => b.day.localeCompare(a.day) || a.created_at.localeCompare(b.created_at))
  }, [absences, days, people])
}

/** Whether an absence was sent after its Monday: the day after or later, in Central time. */
export function sentLate(absence: Pick<AttendanceAbsence, 'day' | 'created_at'>): boolean {
  return teamDay(absence.created_at) > absence.day
}

/**
 * Ask for a required Monday off, for `person` (your own attendance row). It
 * waits for a mentor or admin to approve it, and admins get a notification
 * (from the database). `required` are the required Mondays you can pick
 * from. Students and student leaders only: mentors and admins don't send
 * them (the database refuses them too).
 */
export async function sendAbsence(person: AttendancePerson, input: AbsenceInput, required: string[]): Promise<Result<AttendanceAbsence>> {
  const me = currentUser()
  if (me && isMentor(me.role)) return fail("Required Mondays are for students: mentors and admins don't send absences.")
  const problem = checkAbsence(input, required)
  if (problem) return fail(problem)
  if (absencesTable.rows().some((a) => a.person_id === person.id && a.day === input.day)) {
    return fail(`You already asked about ${dayLabel(input.day)}. Take that back first to change the reason.`)
  }
  const fields = { person_id: person.id, day: input.day, reason: input.reason.trim() }
  // The team database fills in the status and the rest, and doesn't let
  // anyone set them; demo mode needs them here.
  const row = isLive ? fields : { ...fields, status: 'pending' as const, decided_at: null, decided_by: null }
  return absencesTable.insert(row as Fields<AttendanceAbsence>)
}

/** Take back a request you sent while it's waiting, or (mentors) remove anyone's. */
export async function takeBackAbsence(absence: AttendanceAbsence): Promise<Result> {
  const me = currentUser()
  if (me && !isMentor(me.role) && absence.status !== 'pending') {
    return fail(`A mentor already ${absence.status} that. Ask a mentor if it needs changing.`)
  }
  return absencesTable.remove(absence.id)
}

/**
 * Approve or decline a request for a Monday off. Mentors and admins. A
 * mentor can change their mind later; it never goes back to waiting. The
 * database records who decided and when; demo mode does the same here.
 */
export async function decideAbsence(absence: AttendanceAbsence, approve: boolean): Promise<Result<AttendanceAbsence>> {
  const me = currentUser()
  if (!me || !isMentor(me.role)) return fail('Only mentors and admins can approve Monday off requests.')
  const status = approve ? 'approved' : 'declined'
  if (absence.status === status) return ok(absence)
  if (isLive) return absencesTable.update(absence.id, { status })
  return absencesTable.update(absence.id, { status, decided_at: new Date().toISOString(), decided_by: me.id })
}

/** The address of the Monday off form, to send to students and parents. Mentors see everyone's requests there instead. */
export const MONDAYS_PATH = 'mondays'

/** Mark a Monday required again, or not required with an optional reason, like "MLK Day". Mentors and admins. */
export async function setMondayRequired(day: string, required: boolean, reason = ''): Promise<Result> {
  const me = currentUser()
  if (!me || !isMentor(me.role)) return fail('Only mentors and admins can change which Mondays are required.')
  const marked = notRequiredTable.rows().find((n) => n.day === day)
  if (required) return marked ? notRequiredTable.remove(marked.id) : ok(null)
  if (marked) return ok(null)
  if (!DAY.test(day) || !isRequiredWeekday(day)) return fail('Pick a Monday.')
  const text = reason.trim()
  if (text.length > MAX_NOT_REQUIRED_REASON) return fail(`Keep the reason under ${MAX_NOT_REQUIRED_REASON} characters.`)
  const result = await notRequiredTable.insert({ day, reason: text })
  return result.ok ? ok(null) : result
}

// ---------------------------------------------------------------------------
// Clocking in and out from the app, instead of Jibble. Anyone clocks
// themselves in and out; the database sets the time to now. Mentors see
// who's here and clock everyone out at the end of the night.

/**
 * Whether someone is here right now: they clocked in today (Central time)
 * and haven't clocked out since. `since` is when they clocked in. Ignored
 * check-ins don't count, and a double tap counts once, as for hours.
 */
export function clockState(checks: AttendanceCheck[], personId: string, now = new Date()): { here: boolean; since: string | null } {
  const day = teamDay(now.toISOString())
  const todays = checks.filter((c) => c.person_id === personId && !c.ignored && teamDay(c.at) === day)
  const last = sessions(todays).pop()
  return last && last.out === null ? { here: true, since: last.in } : { here: false, since: null }
}

/** Everyone clocked in right now, longest here first. */
export function whosHere(people: AttendancePerson[], checks: AttendanceCheck[], now = new Date()): { person: AttendancePerson; since: string }[] {
  return people
    .map((person) => ({ person, ...clockState(checks, person.id, now) }))
    .filter((p) => p.here)
    .map(({ person, since }) => ({ person, since: since! }))
    .sort((a, b) => a.since.localeCompare(b.since) || a.person.name.localeCompare(b.person.name))
}

/** Whether you're clocked in right now, and your attendance row (null until your first time). */
export function useMyClock(): { person: AttendancePerson | null; here: boolean; since: string | null } {
  const { id } = useSession()
  const { people, checks } = useAttendance()
  const members = membersTable.useRows()
  const person = findMyPerson(people, members, id)
  return { person, ...(person ? clockState(checks, person.id) : { here: false, since: null }) }
}

/** Mentors and admins: everyone clocked in right now. */
export function useWhosHere(): { person: AttendancePerson; since: string }[] {
  const { people, checks } = useAttendance()
  return useMemo(() => whosHere(people, checks), [people, checks])
}

/** Your attendance row, adding it (matched to your Slack account) the first time you clock in. */
async function myPersonOrNew(): Promise<Result<AttendancePerson>> {
  const me = currentUser()
  const member = me && membersTable.rows().find((m) => m.id === me.id)
  if (!member) return fail("Couldn't find your account. Reload the app and try again.")
  const person = findMyPerson(peopleTable.rows(), membersTable.rows(), member.id)
  if (person) return ok(person)
  return peopleTable.insert({ slack_user_id: member.slack_user_id, name: member.name, hidden: false })
}

/** Clock yourself in (`'in'`) or out (`'out'`), now. */
export async function clock(direction: 'in' | 'out'): Promise<Result<AttendanceCheck>> {
  const person = await myPersonOrNew()
  if (!person.ok) return person
  const { here } = clockState(checksTable.rows(), person.value.id)
  if (direction === 'in' && here) return fail("You're already clocked in.")
  if (direction === 'out' && !here) return fail("You're not clocked in today.")
  // The team database sets the time to now itself, whatever this says.
  return checksTable.insert({ person_id: person.value.id, direction, at: new Date().toISOString(), source: 'app', ignored: false })
}

/** Mentors and admins: clock out everyone still here, at the end of the night. Says how many. */
export async function clockEveryoneOut(): Promise<Result<number>> {
  const me = currentUser()
  if (!me || !isMentor(me.role)) return fail('Only mentors and admins can clock everyone out.')
  const here = whosHere(peopleTable.rows(), checksTable.rows())
  if (here.length === 0) return ok(0)
  const at = new Date().toISOString()
  const result = await checksTable.insertMany(here.map(({ person }) => ({ person_id: person.id, direction: 'out' as const, at, source: 'app' as const, ignored: false })))
  return result.ok ? ok(here.length) : result
}

// ---------------------------------------------------------------------------
// The shop kiosk (KioskPage.tsx, at #/kiosk): a computer at the shop where
// people tap their name to clock in and out, with no sign-in. A PIN a
// mentor sets protects it. In the team database, two functions check the
// PIN and do the work (see ..._attendance_kiosk.sql); demo mode does the
// same here, with the PIN DEMO_KIOSK_PIN until a mentor changes it.

export interface KioskPerson {
  id: string
  name: string
  /** When they clocked in, if they're here now. */
  here_since: string | null
}

/** The PIN in demo mode, shown on the kiosk's PIN screen there. Not used by the team site. */
export const DEMO_KIOSK_PIN = '123456'
const PIN = /^\d{4,12}$/

// The PIN this device remembers, so the kiosk asks only once.
const kioskPinStore = createStore<string>('attendance-kiosk-pin', 1, () => '', { keepOnReset: true })
// Demo mode's PIN, as a mentor set it.
const demoPinStore = createStore<{ pin: string; setAt: string | null }>('attendance-kiosk-demo-pin', 1, () => ({ pin: DEMO_KIOSK_PIN, setAt: null }))

export function useKioskPin(): [string, (pin: string) => void] {
  return [useStore(kioskPinStore), kioskPinStore.set]
}

/** Who the kiosk lists: people active on the Roster, or until anyone is, everyone not hidden. Same as the database. */
export function kioskPeople(people: AttendancePerson[], active: Set<string>): AttendancePerson[] {
  return people.filter((p) => !p.hidden && (active.size === 0 || active.has(p.id))).sort((a, b) => a.name.localeCompare(b.name))
}

function demoKioskPeople(): AttendancePerson[] {
  return kioskPeople(peopleTable.rows(), activeRosterIds(studentsTable.rows()))
}

/** Ask the team database to run one of the kiosk's functions. They answer { ok, error } themselves. */
async function kioskCall<T>(name: string, args: Record<string, unknown>): Promise<Result<T>> {
  const { data, error } = await supabase!.rpc(name, args)
  if (error) return fail("Couldn't reach the team database. Check the shop's internet and try again.")
  const answer = data as { ok: boolean; error?: string } & T
  return answer.ok ? ok(answer) : fail(answer.error ?? 'Something went wrong. Try again.')
}

/** Everyone on the kiosk, and whether they're here now. Checks the PIN. */
export async function kioskList(pin: string): Promise<Result<KioskPerson[]>> {
  if (isLive) {
    const result = await kioskCall<{ people: KioskPerson[] }>('kiosk_list', { pin })
    return result.ok ? ok(result.value.people) : result
  }
  if (pin !== demoPinStore.get().pin) return fail('Wrong PIN.')
  return ok(demoKioskPeople().map((p) => ({ id: p.id, name: p.name, here_since: clockState(checksTable.rows(), p.id).since })))
}

/** Clock someone in from the kiosk, or out if they're here. Says which. */
export async function kioskClock(pin: string, personId: string): Promise<Result<{ direction: 'in' | 'out'; at: string }>> {
  if (isLive) return kioskCall('kiosk_clock', { pin, person: personId })
  if (pin !== demoPinStore.get().pin) return fail('Wrong PIN.')
  if (!demoKioskPeople().some((p) => p.id === personId)) return fail("That name isn't on the kiosk. Ask a mentor.")
  const direction = clockState(checksTable.rows(), personId).here ? 'out' : 'in'
  const at = new Date().toISOString()
  const result = await checksTable.insert({ person_id: personId, direction, at, source: 'kiosk', ignored: false })
  return result.ok ? ok({ direction, at }) : result
}

/** Mentors and admins: set or change the kiosk's PIN, 4 to 12 digits. The kiosk asks for the new one. */
export async function setKioskPin(pin: string): Promise<Result> {
  const me = currentUser()
  if (!me || !isMentor(me.role)) return fail('Only mentors and admins can set the kiosk PIN.')
  if (!PIN.test(pin)) return fail('Use 4 to 12 digits for the kiosk PIN.')
  if (!isLive) {
    demoPinStore.set({ pin, setAt: new Date().toISOString() })
    return ok(null)
  }
  const { error } = await supabase!.rpc('set_kiosk_pin', { pin })
  return error ? fail(error.message || "Couldn't save the PIN. Try again.") : ok(null)
}

/** Mentors and admins: when the kiosk PIN was last set, or null if never. Demo mode always has one. */
export async function kioskPinSetAt(): Promise<Result<string | null>> {
  if (!isLive) return ok(demoPinStore.get().setAt ?? DEMO_CREATED)
  const { data, error } = await supabase!.rpc('kiosk_pin_set_at')
  return error ? fail("Couldn't check the kiosk PIN.") : ok((data as string | null) ?? null)
}

// ---------------------------------------------------------------------------
// Fixing things by hand.

const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/
const DAY = /^\d{4}-\d{2}-\d{2}$/

export async function addCheck(personId: string, day: string, clock: string, direction: 'in' | 'out'): Promise<Result<AttendanceCheck>> {
  if (!DAY.test(day)) return fail('Pick a day.')
  if (!CLOCK.test(clock)) return fail('Enter a time like 18:30.')
  const at = teamInstant(day, clock)
  const same = checksTable.rows().some((c) => c.person_id === personId && c.direction === direction && Date.parse(c.at) === Date.parse(at))
  if (same) return fail(`There's already a check-${direction} at ${clock} that day.`)
  return checksTable.insert({ person_id: personId, direction, at, source: 'manual', ignored: false })
}

/** Take a wrong check-in or check-out out of the hours. Imported ones are kept but ignored, so importing again doesn't bring them back. */
export async function removeCheck(check: AttendanceCheck): Promise<Result> {
  if (check.source === 'manual') return checksTable.remove(check.id)
  const result = await checksTable.update(check.id, { ignored: true })
  return result.ok ? ok(null) : result
}

export async function restoreCheck(check: AttendanceCheck): Promise<Result> {
  const result = await checksTable.update(check.id, { ignored: false })
  return result.ok ? ok(null) : result
}

/** Set someone's answer for a day by hand. Importing again won't change it. Null removes it. */
export async function setRsvp(personId: string, day: string, answer: 'yes' | 'no' | null): Promise<Result> {
  const existing = rsvpsTable.rows().find((r) => r.person_id === personId && r.day === day)
  if (answer === null) return existing ? rsvpsTable.remove(existing.id) : ok(null)
  const coming = answer === 'yes'
  const result = existing
    ? await rsvpsTable.update(existing.id, { coming, source: 'manual' })
    : await rsvpsTable.insert({ person_id: personId, day, coming, source: 'manual' })
  return result.ok ? ok(null) : result
}

export async function setHidden(person: AttendancePerson, hidden: boolean): Promise<Result> {
  const result = await peopleTable.update(person.id, { hidden })
  return result.ok ? ok(null) : result
}

/** Add a points period, or change one when given its id. */
export async function savePeriod(fields: Fields<AttendancePeriod>, id?: string): Promise<Result<AttendancePeriod>> {
  const name = fields.name.trim()
  const last_day = fields.last_day || null
  if (!name) return fail('Give the period a name, like "2027 build season".')
  if (name.length > 80) return fail('Keep the name to 80 characters.')
  if (!DAY.test(fields.first_day)) return fail('Pick its first day.')
  if (last_day && !DAY.test(last_day)) return fail('Pick its last day, or leave it empty if the period is still going.')
  if (last_day && last_day < fields.first_day) return fail('The last day is before the first day.')
  const same = periodsTable.rows().find((p) => p.id !== id && p.name.trim().toLowerCase() === name.toLowerCase())
  if (same) return fail(`There's already a period called "${same.name}".`)
  const period = { name, first_day: fields.first_day, last_day }
  return id ? periodsTable.update(id, period) : periodsTable.insert(period)
}

/** Remove a points period. The meetings in it stay. */
export function removePeriod(id: string): Promise<Result> {
  return periodsTable.remove(id)
}

/** A person's check-ins and check-outs on one day, including ignored ones, in time order. */
export function checksOn(checks: AttendanceCheck[], personId: string, day: string): AttendanceCheck[] {
  return checks.filter((c) => c.person_id === personId && teamDay(c.at) === day)
}

// ---------------------------------------------------------------------------
// Importing a Slack export.

export interface ImportPlan {
  days: number
  newPeople: { key: string; slack_user_id: string | null; name: string }[]
  newChecks: { key: string; direction: 'in' | 'out'; at: string }[]
  newRsvps: { key: string; day: string; coming: boolean }[]
  changedRsvps: { id: string; coming: boolean }[]
  /** Check-ins already imported before. */
  alreadyThere: number
  /** Poll answers a mentor has set by hand, which the import leaves alone. */
  keptManual: number
  /** Jibble names matched to someone by a similar name, to double-check. */
  similar: { jibble: string; slack: string }[]
  /** Jibble names that matched nobody. They're added as new people, by name. */
  unmatched: string[]
}

const checkKey = (personKey: string, direction: string, at: string) => `${personKey}|${direction}|${Date.parse(at)}`

/** Work out what importing would add or change, without changing anything. */
export function planImport(
  users: SlackUser[],
  days: ParsedDay[],
  existing: { people: AttendancePerson[]; checks: AttendanceCheck[]; rsvps: AttendanceRsvp[] },
): ImportPlan {
  const found = resolve(users, days)
  const keyOfPerson = new Map(existing.people.map((p) => [p.id, p.slack_user_id ? slackKey(p.slack_user_id) : nameKey(p.name)]))
  const known = new Set(keyOfPerson.values())

  const seen = new Set(existing.checks.map((c) => checkKey(keyOfPerson.get(c.person_id) ?? c.person_id, c.direction, c.at)))
  const newChecks: ImportPlan['newChecks'] = []
  let alreadyThere = 0
  for (const check of found.checks) {
    const id = checkKey(check.key, check.direction, check.at)
    if (seen.has(id)) alreadyThere += 1
    else {
      seen.add(id)
      newChecks.push(check)
    }
  }

  const rsvpByKey = new Map(existing.rsvps.map((r) => [`${keyOfPerson.get(r.person_id) ?? r.person_id}|${r.day}`, r]))
  const newRsvps: ImportPlan['newRsvps'] = []
  const changedRsvps: ImportPlan['changedRsvps'] = []
  let keptManual = 0
  for (const answer of found.rsvps) {
    const current = rsvpByKey.get(`${answer.key}|${answer.day}`)
    if (!current) newRsvps.push(answer)
    else if (current.coming !== answer.coming) {
      if (current.source === 'manual') keptManual += 1
      else changedRsvps.push({ id: current.id, coming: answer.coming })
    }
  }

  return {
    days: found.days.size,
    newPeople: [...found.people].filter(([key]) => !known.has(key)).map(([key, p]) => ({ key, ...p })),
    newChecks,
    newRsvps,
    changedRsvps,
    alreadyThere,
    keptManual,
    similar: found.similar,
    unmatched: found.unmatched,
  }
}

/** Make the changes a plan describes. */
export async function applyImport(plan: ImportPlan): Promise<Result<string>> {
  const idByKey = new Map<string, string>()
  for (const person of peopleTable.rows()) idByKey.set(person.slack_user_id ? slackKey(person.slack_user_id) : nameKey(person.name), person.id)

  const people = await peopleTable.insertMany(plan.newPeople.map(({ slack_user_id, name }) => ({ slack_user_id, name, hidden: false })))
  if (!people.ok) return people
  for (const person of people.value) idByKey.set(person.slack_user_id ? slackKey(person.slack_user_id) : nameKey(person.name), person.id)

  const checks = await checksTable.insertMany(
    plan.newChecks.map((c) => ({ person_id: idByKey.get(c.key)!, direction: c.direction, at: c.at, source: 'jibble' as const, ignored: false })),
  )
  if (!checks.ok) return checks
  const rsvps = await rsvpsTable.insertMany(plan.newRsvps.map((r) => ({ person_id: idByKey.get(r.key)!, day: r.day, coming: r.coming, source: 'poll' as const })))
  if (!rsvps.ok) return rsvps
  for (const change of plan.changedRsvps) {
    const result = await rsvpsTable.update(change.id, { coming: change.coming })
    if (!result.ok) return result
  }
  return ok(
    `Imported ${plan.newChecks.length} check-ins and check-outs and ${plan.newRsvps.length + plan.changedRsvps.length} poll answers, with ${plan.newPeople.length} new people.`,
  )
}

// ---------------------------------------------------------------------------
// Showing and downloading.

export type Sheet = 'points' | 'hours' | 'checks' | 'rsvps'

/** What the sheets can be sorted by: a name, or a total. */
export type SortBy = 'name' | 'points' | 'hours' | 'days'

/** Each sheet starts sorted by its own total: Points by points, Hours by hours, the others by days here. */
export const SHEET_SORT: Record<Sheet, SortBy> = { points: 'points', hours: 'hours', checks: 'days', rsvps: 'days' }

/** Rows sorted most first (names A to Z), with ties in name order. */
export function sortRows<R extends { person: { name: string }; points: number; hours: number; daysPresent: number }>(rows: R[], by: SortBy): R[] {
  const value = (row: R) => (by === 'points' ? row.points : by === 'hours' ? row.hours : by === 'days' ? row.daysPresent : 0)
  return [...rows].sort((a, b) => value(b) - value(a) || a.person.name.localeCompare(b.person.name))
}

/** What a day's cell shows on each sheet. */
export function cellText(record: DayRecord | undefined, sheet: Sheet): string {
  if (!record) return ''
  switch (sheet) {
    case 'points':
      return record.waiting ? '' : String(record.points)
    case 'hours':
      return record.hours === null ? (record.stillIn ? '?' : '') : record.hours.toFixed(2)
    case 'checks':
      return record.sessions.map((s) => `${teamClock(s.in)}–${s.out ? teamClock(s.out) : '?'}`).join(', ')
    case 'rsvps':
      return record.rsvp === 'yes' ? 'Yes' : record.rsvp === 'no' ? 'No' : ''
  }
}

/** A sheet as rows of cells, oldest day first, like the old spreadsheet, with every total: points, hours and days here. */
export function sheetRows(report: Report<AttendancePerson>, sheet: Sheet): string[][] {
  return [
    ['Name', 'Points', 'Hours', 'Days here', ...report.days],
    ...report.rows.map((row) => [
      row.person.name,
      String(row.points),
      row.hours.toFixed(2),
      String(row.daysPresent),
      ...report.days.map((day) => cellText(row.days.get(day), sheet)),
    ]),
  ]
}

/** Rows of cells as CSV text that Excel and Google Sheets open. */
export function toCsv(rows: string[][]): string {
  const cell = (value: string) => {
    // Stop a name like "=HYPERLINK(...)" from running as a formula.
    const safe = /^[=+\-@]/.test(value) && Number.isNaN(Number(value)) ? `'${value}` : value
    return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
  }
  return rows.map((row) => row.map(cell).join(',')).join('\r\n') + '\r\n'
}
