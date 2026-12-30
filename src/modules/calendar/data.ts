/**
 * Calendar module data: the team's Google Calendar.
 *
 * The events live in Google Calendar, not in the app's database, so this
 * module has no table. It reads them with getCalendarEvents() from
 * src/core/calendar.ts, which asks the `calendar` server function (that's
 * where the Google key is). In demo mode it gives made-up events.
 *
 * The last events loaded are kept on this device, so the page and the home
 * page tile share one copy, and they still show with no connection.
 *
 * Student leaders, mentors and admins can add events from the app
 * (addEvent()), change or remove the ones the app added, and turn sign-ups
 * in the app on or off for any event (setSignUps()).
 *
 * Sign-ups come two ways:
 *   - Links, for Google Forms or Slack posts: each on its own "Sign up:
 *     https://..." or "Sign up (Hotel): https://..." line in the
 *     description, so an event can have several (#226). Works for events
 *     made in Google Calendar.
 *   - In the app, for any event with sign-ups on (in the form for events
 *     the app added, or Take sign-ups on any event): people tap Sign up,
 *     and everyone sees who's going. Student leaders, mentors
 *     and admins can also sign someone else up or take them off. Those are
 *     kept in the calendar_signups table
 *     (supabase/migrations/..._calendar_signups.sql), one row per person
 *     per event.
 *
 * monthGrid() lays out a month for the calendar grid at the bottom of the
 * page (#227).
 */
import { makeQr, type QrCode } from '../scouting/qr'
import { useEffect } from 'react'
import {
  addCalendarEvent,
  changeCalendarEvent,
  checkEvent,
  getCalendarEvents,
  removeCalendarEvent,
  setEventSignUps,
  TEAM_TIME_ZONE,
  type CalendarEvent,
  type EventInput,
} from '../../core/calendar'
import { DEMO_PEOPLE } from '../../core/demo'
import type { Member } from '../../core/members'
import type { Notice } from '../../core/registry'
import { currentUser, isLeader, type User } from '../../core/session'
import { href, type Route } from '../../core/router'
import { createStore, useStore } from '../../core/store'
import { createTable, fail, ok, type Fields, type Result, type Row } from '../../core/table'

/**
 * How far ahead the calendar loads: a year, so the month can go through
 * competition season and the summer. The calendar server function gives at
 * most 366 days at once.
 */
export const WEEKS_AHEAD = 52

/**
 * How far back the calendar loads: a year, so past events stay on the month
 * and under "Show past events", with who signed up. Google Calendar keeps
 * them; the app used to load only from today on.
 */
export const WEEKS_BACK = 52

/** How far ahead the list under the month shows before "Show later events", so it stays short on a phone. */
export const LIST_WEEKS = 8

const DAY_MS = 24 * 60 * 60 * 1000
/** Load again when the events on this device are older than this. */
const STALE_MS = 10 * 60 * 1000
/** How far ahead loadEvents() asks for events. The month's "aren't loaded" note uses it too, so they can't disagree. */
const AHEAD_MS = WEEKS_AHEAD * 7 * DAY_MS
/** How far back loadEvents() asks for events. The month's "aren't loaded" note uses it too. */
const BACK_MS = WEEKS_BACK * 7 * DAY_MS

export interface CalendarState {
  events: CalendarEvent[]
  /** When they were loaded, or null if never. */
  loadedAt: string | null
  /** Why the last load didn't work, or null. */
  error: string | null
}

const calendarStore = createStore<CalendarState>('calendar-events', 1, () => ({ events: [], loadedAt: null, error: null }))
const loadingStore = createStore('calendar-loading', 1, () => false, { persist: false })

/**
 * Load the events from a year ago to a year ahead. The server function gives
 * at most a year at once, so this asks twice. If either doesn't work, the
 * last ones loaded stay.
 */
export async function loadEvents(now: Date = new Date()): Promise<void> {
  if (loadingStore.get()) return
  loadingStore.set(true)
  const [past, ahead] = await Promise.all([
    getCalendarEvents(new Date(now.getTime() - BACK_MS), now),
    getCalendarEvents(now, new Date(now.getTime() + AHEAD_MS)),
  ])
  calendarStore.set((prev) => {
    if (!past.ok) return { ...prev, error: past.error }
    if (!ahead.ok) return { ...prev, error: ahead.error }
    return { events: mergeEvents(past.value, ahead.value), loadedAt: now.toISOString(), error: null }
  })
  loadingStore.set(false)
}

/**
 * The past and coming events as one list, in order. An event going on now
 * comes back from both, so it's kept once: as the coming events have it.
 */
export function mergeEvents(past: CalendarEvent[], ahead: CalendarEvent[]): CalendarEvent[] {
  const byId = new Map<string, CalendarEvent>()
  for (const event of [...past, ...ahead]) byId.set(event.id, event)
  return [...byId.values()].sort((a, b) => startTime(a) - startTime(b))
}

/** The events on this device now, for code outside a page. */
export function calendarNow(): CalendarState {
  return calendarStore.get()
}

/** For tests: forget the events on this device. */
export function resetCalendar() {
  calendarStore.reset()
  loadingStore.reset()
}

/** The events, loading them when they're missing or old. */
export function useCalendar(): CalendarState & { loading: boolean } {
  const state = useStore(calendarStore)
  const loading = useStore(loadingStore)
  useEffect(() => {
    const { loadedAt } = calendarStore.get()
    if (!loadedAt || Date.now() - Date.parse(loadedAt) > STALE_MS) void loadEvents()
  }, [])
  return { ...state, loading }
}

// ---------------------------------------------------------------------------
// Working out what to show. Plain functions, tested in data.test.ts.

/** The day it is in Chicago at `date`, like 2026-11-03. */
export function chicagoDay(date: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TEAM_TIME_ZONE }).format(date)
}

export const addDays = (day: string, days: number) => new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10)
const startTime = (event: CalendarEvent) => Date.parse(event.allDay ? `${event.start}T00:00:00-06:00` : event.start)
/** Sunday is 0 and Saturday 6, for a day like 2026-11-03, whatever the phone's time zone. */
const weekday = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay()
/** The day an event starts on, in Chicago. */
export const firstDay = (event: CalendarEvent) => (event.allDay ? event.start : chicagoDay(new Date(event.start)))

/**
 * The last day an event is on, in Chicago. An all-day event's end is already
 * its last day (the server function takes a day off Google's end), so don't
 * take another day off. A timed event that ends at midnight isn't on the next day.
 */
function lastDay(event: CalendarEvent): string {
  if (event.allDay) return event.end
  const first = firstDay(event)
  const last = chicagoDay(new Date(Date.parse(event.end) - 1))
  return last < first ? first : last
}

/**
 * The day the list shows an event under: the day it starts, or today if it's
 * already going. One that ended before today is under the day it started, in
 * the past events.
 */
function listedOn(event: CalendarEvent, today: string): string {
  const first = firstDay(event)
  return first < today && lastDay(event) >= today ? today : first
}

/** Whether an event is over. */
export function hasEnded(event: Pick<CalendarEvent, 'allDay' | 'end'>, now: Date = new Date()): boolean {
  return event.allDay ? event.end < chicagoDay(now) : Date.parse(event.end) <= now.getTime()
}

/** A day like 2026-11-03 written out: "Tue, Nov 3", or with other options. */
function writeDay(day: string, options: Intl.DateTimeFormatOptions = { weekday: 'short', month: 'short', day: 'numeric' }): string {
  return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', ...options }).format(new Date(`${day}T12:00:00Z`))
}

/** "Today", "Tomorrow", or a day like "Tue, Nov 3" (with the year when it isn't this year). */
export function dayLabel(day: string, today: string): string {
  if (day === today) return 'Today'
  if (day === addDays(today, 1)) return 'Tomorrow'
  if (day.slice(0, 4) !== today.slice(0, 4)) return writeDay(day, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })
  return writeDay(day)
}

export interface DayOfEvents {
  /** Like 2026-11-03. */
  day: string
  /** Like "Today" or "Tue, Nov 3". */
  label: string
  events: CalendarEvent[]
}

/**
 * The events still to come, by day, in order. One that's already going
 * (a competition that started yesterday) shows under today.
 */
/**
 * The list's days split in two: the next LIST_WEEKS weeks, shown straight
 * away, and the later ones, shown after "Show later events".
 */
export function splitList(days: DayOfEvents[], now: Date = new Date()): { soon: DayOfEvents[]; later: DayOfEvents[] } {
  const last = addDays(chicagoDay(now), LIST_WEEKS * 7)
  return { soon: days.filter((d) => d.day < last), later: days.filter((d) => d.day >= last) }
}

/**
 * The events that ended before today, by the day they started, in order,
 * for "Show past events". One that ended earlier today isn't in either list
 * until tomorrow, as before.
 */
export function pastByDay(events: CalendarEvent[], now: Date = new Date()): DayOfEvents[] {
  const today = chicagoDay(now)
  const days = new Map<string, CalendarEvent[]>()
  for (const event of [...events].sort((a, b) => startTime(a) - startTime(b))) {
    if (lastDay(event) >= today) continue
    // The month grid uses listedOn() too, so tapping a past event there always finds its day here.
    const day = listedOn(event, today)
    days.set(day, [...(days.get(day) ?? []), event])
  }
  return [...days.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([day, list]) => ({ day, label: dayLabel(day, today), events: list }))
}

export function eventsByDay(events: CalendarEvent[], now: Date = new Date()): DayOfEvents[] {
  const today = chicagoDay(now)
  const days = new Map<string, CalendarEvent[]>()
  for (const event of [...events].sort((a, b) => startTime(a) - startTime(b))) {
    if (hasEnded(event, now)) continue
    // The month grid uses listedOn() too, so tapping an event there always finds its day here.
    const day = listedOn(event, today)
    days.set(day, [...(days.get(day) ?? []), event])
  }
  return [...days.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([day, list]) => ({ day, label: dayLabel(day, today), events: list }))
}

const clock = (date: Date) =>
  new Intl.DateTimeFormat('en-US', { timeZone: TEAM_TIME_ZONE, hour: 'numeric', minute: '2-digit' }).format(date).replace(':00', '')

/** When an event is, on its day: "6 – 9 PM", "All day", or "All day, until Sun, Mar 15". */
export function timeOfDay(event: CalendarEvent): string {
  if (event.allDay) return event.start === event.end ? 'All day' : `All day, until ${writeDay(event.end)}`
  const start = new Date(event.start)
  const end = new Date(event.end)
  if (chicagoDay(start) !== chicagoDay(end)) return `${clock(start)} – ${writeDay(chicagoDay(end))}, ${clock(end)}`
  const [from, to] = [clock(start), clock(end)]
  // "6 – 9 PM" rather than "6 PM – 9 PM", but "11 AM – 2 PM" when it crosses noon.
  return from.slice(-2) === to.slice(-2) ? `${from.slice(0, -3)} – ${to}` : `${from} – ${to}`
}

// ---------------------------------------------------------------------------
// The month at the bottom of the page (#227).

/** The month it is in Chicago, like 2026-11. */
export function thisMonth(now: Date = new Date()): string {
  return chicagoDay(now).slice(0, 7)
}

/** A month like 2026-11 moved on, or back with a negative number: addMonths('2026-12', 1) is '2027-01'. */
export function addMonths(month: string, months: number): string {
  const [year, number] = month.split('-').map(Number)
  return new Date(Date.UTC(year, number - 1 + months, 1)).toISOString().slice(0, 7)
}

/** One event on one day of the month. */
export interface GridEvent {
  event: CalendarEvent
  /** "6 PM Build session". Just the title for all-day events, and on the later days of one that goes past midnight. */
  label: string
  /** The day the list shows it under, which tapping it goes to. */
  listDay: string
}

/** One square of the month. */
export interface GridDay {
  /** Like 2026-11-03. */
  day: string
  /** The day of the month, like 3. */
  date: number
  /** Like "Tue, Nov 3", for screen readers. */
  name: string
  /** False for the greyed days from the months before and after. */
  inMonth: boolean
  isToday: boolean
  /** Before today: its date is greyed, and tapping it shows the past events. */
  past: boolean
  /** All its events, all-day ones first, then by start time. A phone shows a dot for each. */
  events: GridEvent[]
  /** The titles to show: all of them, or the first 2 when there are more than 3. */
  shown: GridEvent[]
  /** How many aren't in `shown`, for "+2 more". */
  more: number
  /** The day in the list that tapping this day goes to, or null when nothing is on. */
  listDay: string | null
}

export interface MonthGrid {
  /** Like 2026-11. */
  month: string
  /** Like "November 2026". */
  title: string
  /** Sunday to Saturday, 4 to 6 weeks: as many as the month needs. */
  weeks: GridDay[][]
  /** "Events before Dec 25, 2025 aren't loaded.", "Events after Jan 13 aren't loaded.", both, or null. */
  note: string | null
}

/** The most titles a day of the month shows. With more, it shows one fewer and "+2 more". */
const GRID_TITLES = 3

/**
 * A month as a calendar grid: weeks from Sunday to Saturday, filled out with
 * the days before and after the month, each with its events in Chicago time,
 * like eventsByDay(). An event that lasts several days is on each of them.
 * Past days show the events that were on them, so the qualifier stays on
 * the month after it's over. Today and later show what's still to come.
 * `loadedAt` is when the events on this device were loaded (null: never).
 */
export function monthGrid(month: string, events: CalendarEvent[], loadedAt: string | null = null, now: Date = new Date()): MonthGrid {
  const today = chicagoDay(now)
  const first = `${month}-01`
  const last = addDays(`${addMonths(month, 1)}-01`, -1)
  // The Sunday on or before the 1st, and the Saturday on or after the last day.
  const start = addDays(first, -weekday(first))
  const end = addDays(last, 6 - weekday(last))
  // Each event, with its days worked out once (chicagoDay() is slow-ish on a cheap phone).
  // All-day events first, then by start.
  const all = [...events]
    .sort((a, b) => Number(b.allDay) - Number(a.allDay) || startTime(a) - startTime(b))
    .map((event) => ({ event, first: firstDay(event), last: lastDay(event), listDay: listedOn(event, today), ended: hasEnded(event, now) }))

  const weeks: GridDay[][] = []
  for (let day = start; day <= end; day = addDays(day, 1)) {
    if (weekday(day) === 0) weeks.push([])
    const past = day < today
    // Past days show everything that was on them. Today and later drop the ones that have ended, like the list.
    const on: GridEvent[] = all
      .filter((e) => e.first <= day && day <= e.last && (past || !e.ended))
      .map((e) => ({
        event: e.event,
        // The start time only on the day it starts.
        label: !e.event.allDay && e.first === day ? `${clock(new Date(e.event.start))} ${e.event.title}` : e.event.title,
        listDay: e.listDay,
      }))
    const shown = on.length > GRID_TITLES ? on.slice(0, GRID_TITLES - 1) : on
    weeks[weeks.length - 1].push({
      day,
      date: Number(day.slice(8)),
      name: writeDay(day),
      inMonth: day.startsWith(month),
      isToday: day === today,
      past,
      events: on,
      shown,
      more: on.length - shown.length,
      // Its own day in the list, or, when all its events started earlier (a competition's
      // second day), the day the list shows them under.
      listDay: on.some((e) => e.listDay === day) ? day : (on[0]?.listDay ?? null),
    })
  }

  // loadEvents() asked for events from BACK_MS before when it loaded to AHEAD_MS after. The days
  // where that starts and stops are only partly loaded, so the whole days are the ones inside them.
  const loadedFrom = loadedAt ? Date.parse(loadedAt) : now.getTime()
  const firstLoaded = addDays(chicagoDay(new Date(loadedFrom - BACK_MS)), 1)
  const lastLoaded = addDays(chicagoDay(new Date(loadedFrom + AHEAD_MS)), -1)
  const notes = [
    start < firstLoaded && `Events before ${writeDay(firstLoaded, { month: 'short', day: 'numeric', year: 'numeric' })} aren't loaded.`,
    end > lastLoaded && `Events after ${writeDay(lastLoaded, { month: 'short', day: 'numeric' })} aren't loaded.`,
  ].filter(Boolean)
  return { month, title: writeDay(first, { month: 'long', year: 'numeric' }), weeks, note: notes.length ? notes.join(' ') : null }
}

/** The event happening now, or the next one to come, or null. */
export function nextEvent(events: CalendarEvent[], now: Date = new Date()): CalendarEvent | null {
  return [...events].filter((e) => !hasEnded(e, now)).sort((a, b) => startTime(a) - startTime(b))[0] ?? null
}

/** For the home page tile: "Build session, Tue 6 PM", "Build session, now", or "Example Regional, Mar 13". */
export function nextEventText(event: CalendarEvent, now: Date = new Date()): string {
  const today = chicagoDay(now)
  const day = event.allDay ? event.start : chicagoDay(new Date(event.start))
  const daysAway = (Date.parse(day) - Date.parse(today)) / DAY_MS
  // "today", "tomorrow", "Tue" for this week, then "Nov 19".
  const when =
    daysAway <= 0 ? 'today' :
    daysAway === 1 ? 'tomorrow' :
    daysAway < 7 ? writeDay(day, { weekday: 'short' }) :
    writeDay(day, { month: 'short', day: 'numeric' })
  if (event.allDay) return `${event.title}, ${when}`
  const start = new Date(event.start)
  if (start.getTime() <= now.getTime()) return `${event.title}, now`
  return `${event.title}, ${when}${daysAway < 7 ? '' : ','} ${clock(start)}`
}

/** A description from Google Calendar as plain text, which can have HTML in it, cut to `max` characters. */
export function plainText(text: string | null, max = 200): string | null {
  if (!text) return null
  const plain = text
    .replace(/<br\s*\/?>|<\/p>/gi, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim()
  if (!plain) return null
  return plain.length > max ? `${plain.slice(0, max - 1).trimEnd()}…` : plain
}

// Sign-up links live in the event's description, one per line, like
// "Sign up: https://forms.gle/abc123" or, with a name, "Sign up (Hotel):
// https://forms.gle/abc123", so they work for events made in Google
// Calendar. See the README.

/** "Sign up:", "Signup:" or "Sign up (Hotel):", in any case. The name in brackets is optional. */
const SIGN_UP = /^sign ?up\s*(?:\(([^()]*)\))?\s*:/i

/** The most sign-up links an event can have from the form. */
export const MAX_SIGN_UP_LINKS = 5
/** The longest name for a sign-up link, like "Hotel". */
export const SIGN_UP_NAME_LIMIT = 40

/** One of an event's sign-up links. `name` is '' when the line has none. */
export interface SignUpLink {
  name: string
  link: string
}

/**
 * A description split into its lines. As well as new lines, Google Calendar marks lines with <br>,
 * paragraphs (<p>), boxes (<div>) and bulleted or numbered lists (<ul>, <ol>, <li>), opening and closing.
 * The \b stops it matching other tags that start the same way, like <pre>.
 */
const descriptionLines = (description: string) => description.split(/<br\s*\/?>|<\/?(?:p|div|ul|ol|li)\b[^>]*>|\n/i)

/** The sign-up link on one line of a description if it's a sign-up line with a safe link, or null. */
function signUpOnLine(line: string): SignUpLink | null {
  const text = plainText(line, Infinity)
  const found = text ? SIGN_UP.exec(text) : null
  if (!text || !found) return null
  // Google Calendar can wrap the link in <a href="...">, and the words shown might not be the link itself.
  const href = /href\s*=\s*["']([^"']*)["']/i.exec(line)?.[1]
  const link = href ? plainText(href, Infinity) : text.slice(found[0].length).trim().split(' ')[0]
  if (!link) return null
  try {
    const url = new URL(link)
    // Only https links, so a link like "javascript:..." can't run anything when someone taps it.
    return url.protocol === 'https:' ? { name: (found[1] ?? '').trim(), link: url.href } : null
  } catch {
    return null
  }
}

/** Every sign-up link in an event's description, in order: each "Sign up: https://..." or "Sign up (Name): https://..." line. */
export function signUpLinks(description: string | null): SignUpLink[] {
  if (!description) return []
  return descriptionLines(description).map(signUpOnLine).filter((found) => found !== null)
}

/** The words on a sign-up link's button: "Sign up: Hotel", or "Sign up" when it has no name. */
export function signUpButtonText(found: SignUpLink): string {
  return found.name ? `Sign up: ${found.name}` : 'Sign up'
}

/** The description to show on the page: like plainText(), without the sign-up lines, since those are the Sign up buttons. */
export function shownDescription(description: string | null, max = 200): string | null {
  if (!description) return null
  return plainText(descriptionLines(description).filter((line) => !signUpOnLine(line)).join('\n'), max)
}

/** "Updated just now", "Updated 5 minutes ago", or "Updated Tue, Nov 3, 4:05 PM". */
export function updatedText(loadedAt: string | null, now: Date = new Date()): string {
  if (!loadedAt) return 'Not loaded yet'
  const minutes = Math.floor((now.getTime() - Date.parse(loadedAt)) / 60_000)
  if (minutes < 1) return 'Updated just now'
  if (minutes < 60) return `Updated ${minutes} minute${minutes === 1 ? '' : 's'} ago`
  const at = new Date(loadedAt)
  return `Updated ${dayLabel(chicagoDay(at), chicagoDay(now))}, ${clock(at)}`
}

// ---------------------------------------------------------------------------
// Adding, changing and removing events from the app. The form works in
// Chicago days and clock times; Google Calendar wants times with a time zone.

const wallClock = new Intl.DateTimeFormat('en-US', {
  timeZone: TEAM_TIME_ZONE, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
})

/** The time on Chicago's clocks at `date`, as if that were UTC. */
function chicagoWallClock(date: Date): number {
  const p = Object.fromEntries(wallClock.formatToParts(date).map((part) => [part.type, Number(part.value)]))
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second)
}

/** The time, as ISO, of a clock time on a day in Chicago: ('2026-11-03', '18:00') gives 2026-11-04T00:00:00.000Z. */
export function chicagoTime(day: string, clockTime: string): string {
  const [year, month, date] = day.split('-').map(Number)
  const [hour, minute] = clockTime.split(':').map(Number)
  const wanted = Date.UTC(year, month - 1, date, hour, minute)
  // Start from the clock time as if it were UTC, then shift by the difference
  // twice (once more in case the shift crossed a daylight saving change).
  let guess = wanted
  for (let i = 0; i < 2; i++) guess += wanted - chicagoWallClock(new Date(guess))
  return new Date(guess).toISOString()
}

/** The clock time in Chicago at `date`, like "18:00", for a time box. */
export function chicagoClock(date: Date): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone: TEAM_TIME_ZONE, hourCycle: 'h23', hour: '2-digit', minute: '2-digit' }).format(date)
}

/** How people sign up for an event. These are also the words on the form's buttons. */
export type SignUpKind = 'No sign-ups' | 'In the app' | 'With a link'
export const SIGN_UP_KINDS: SignUpKind[] = ['No sign-ups', 'In the app', 'With a link']

/** What's in the Add event form. */
export interface EventForm {
  title: string
  allDay: boolean
  /** The day it's on, or an all-day event's first day. Like 2026-11-03. */
  day: string
  /** The day it ends: an all-day event's last day, or a later day for one that goes past midnight. */
  lastDay: string
  /** When it starts and ends on its day, like 18:00. Not for all-day events. */
  startClock: string
  endClock: string
  location: string
  description: string
  signUps: SignUpKind
  /**
   * The sign-up links, in order: needed with 'With a link', and optional with
   * 'In the app', like a link to FIRST's volunteer sign-up next to the roles.
   * Always at least one row, so the form has a box to fill in.
   */
  links: SignUpLink[]
  /**
   * For a new event with 'In the app': its roles, like Concessions with 2
   * spots. Always at least one row; empty ones are skipped. A saved event's
   * roles are changed on the event instead (Add role and Edit list).
   */
  roles: RoleFields[]
}

/** An empty row for a sign-up link. */
export const blankLink = (): SignUpLink => ({ name: '', link: '' })

/** A role as typed in a form. */
export interface RoleFields {
  name: string
  shift: string
  /** How many people it needs, or blank for no limit. */
  spots: string
}

/** An empty row for a role. */
export const blankRole = (): RoleFields => ({ name: '', shift: '', spots: '' })

/** An empty form, for an event today from 6 to 8 PM. */
export function blankEventForm(now: Date = new Date()): EventForm {
  const today = chicagoDay(now)
  return { title: '', allDay: false, day: today, lastDay: today, startClock: '18:00', endClock: '20:00', location: '', description: '', signUps: 'No sign-ups', links: [blankLink()], roles: [blankRole()] }
}

/** The form for changing an event: its sign-up lines become the link rows, in order. */
export function formFromEvent(event: CalendarEvent): EventForm {
  const links = signUpLinks(event.description)
  const firstDay = event.allDay ? event.start : chicagoDay(new Date(event.start))
  return {
    title: event.title,
    allDay: event.allDay,
    day: firstDay,
    lastDay: event.allDay ? event.end : chicagoDay(new Date(event.end)),
    startClock: event.allDay ? '18:00' : chicagoClock(new Date(event.start)),
    endClock: event.allDay ? '20:00' : chicagoClock(new Date(event.end)),
    location: event.location ?? '',
    // Split the way signUpLinks() does, since Google Calendar may have turned the lines into HTML (<br>).
    // The sign-up lines come back as the link rows, so leaving them in Details would save each link twice.
    // Each pair of list tags (</li><li>) leaves an empty line, so more than one blank line in a row becomes one.
    description: descriptionLines(event.description ?? '').filter((line) => !signUpOnLine(line)).join('\n').replace(/\n{3,}/g, '\n\n').trim(),
    signUps: event.signUps ? 'In the app' : links.length > 0 ? 'With a link' : 'No sign-ups',
    links: links.length > 0 ? links : [blankLink()],
    roles: [blankRole()],
  }
}

/** The form for "Duplicate": the event's own, with its roles and their times and spots, but not who signed up. */
export function duplicateForm(event: CalendarEvent): EventForm {
  const roles = jobsFor(jobsTable.rows(), event).map((job) => ({ name: job.name, shift: job.shift, spots: job.spots === null ? '' : String(job.spots) }))
  return { ...formFromEvent(event), roles: roles.length > 0 ? roles : [blankRole()] }
}

/** The "Sign up:" lines for the form's links, or what to fix. Empty rows are skipped. */
function signUpLines(links: SignUpLink[]): Result<string[]> {
  const filled = links.map((row) => ({ name: row.name.trim(), link: row.link.trim() })).filter((row) => row.name || row.link)
  if (filled.length === 0) return fail('Paste the sign-up link, like https://forms.gle/abc123.')
  if (filled.length > MAX_SIGN_UP_LINKS) return fail(`An event can have up to ${MAX_SIGN_UP_LINKS} sign-up links. Remove one.`)
  const lines: string[] = []
  for (const { name, link } of filled) {
    if (!link) return fail(`Paste the link for "${name}", like https://forms.gle/abc123, or remove its name.`)
    if (/[()]/.test(name)) return fail(`Leave the brackets out of the link's name "${name}".`)
    if (name.length > SIGN_UP_NAME_LIMIT) return fail(`Keep the link's name under ${SIGN_UP_NAME_LIMIT} characters, like "Hotel".`)
    const found = signUpOnLine(`Sign up: ${link}`)
    if (!found) {
      const which = name ? `The "${name}" link` : 'The sign-up link'
      return fail(`${which} has to start with https://. Copy it from the address bar of the form or Slack post.`)
    }
    lines.push(name ? `Sign up (${name}): ${found.link}` : `Sign up: ${found.link}`)
  }
  return ok(lines)
}

/** The form's days when a timed event's start day changes: the end day moves with it, so it stays as long as it was. */
export function moveDay(form: Pick<EventForm, 'day' | 'lastDay'>, day: string): Pick<EventForm, 'day' | 'lastDay'> {
  if (!day || !form.day || form.lastDay < form.day) return { day, lastDay: day }
  return { day, lastDay: addDays(day, Math.round((Date.parse(form.lastDay) - Date.parse(form.day)) / DAY_MS)) }
}

/** The event to save from the form, or what to fix. Each sign-up link goes in the description, on its own "Sign up:" line. */
export function eventFromForm(form: EventForm): Result<EventInput> {
  if (!form.day || !form.lastDay) return fail(form.allDay ? 'Pick the first and last days.' : form.day ? 'Pick the day it ends.' : 'Pick the day.')
  if (!form.allDay && (!form.startClock || !form.endClock)) return fail('Pick when it starts and ends.')
  // A "Sign up:" line typed into Details would become a button without the Link boxes' checks,
  // or sit next to the in-app Sign up button, so people would see two kinds.
  if (signUpLinks(form.description).length > 0) return fail('Sign-up links go under Sign-ups, not in Details: pick "With a link" and paste each link in a Link box.')
  let description = form.description.trim()
  // With In the app the links are optional: only the rows filled in are saved.
  const anyLink = form.links.some((row) => row.name.trim() || row.link.trim())
  if (form.signUps === 'With a link' || (form.signUps === 'In the app' && anyLink)) {
    const lines = signUpLines(form.links)
    if (!lines.ok) return lines
    description = [description, ...lines.value].filter(Boolean).join('\n')
  }
  const event: EventInput = {
    title: form.title,
    allDay: form.allDay,
    start: form.allDay ? form.day : chicagoTime(form.day, form.startClock),
    end: form.allDay ? form.lastDay : chicagoTime(form.lastDay, form.endClock),
    location: form.location,
    description,
    signUps: form.signUps === 'In the app',
  }
  const problem = checkEvent(event)
  return problem ? fail(problem) : ok(event)
}

/** Add an event to the team calendar from the form. Student leaders, mentors and admins. */
export async function addEvent(form: EventForm): Promise<Result<CalendarEvent>> {
  const input = eventFromForm(form)
  if (!input.ok) return input
  const added = await addCalendarEvent(input.value)
  if (added.ok) calendarStore.set((prev) => ({ ...prev, events: [...prev.events, added.value] }))
  return added
}

/**
 * Add a new event with the roles in the form, for Add event and Duplicate.
 * Gives what to tell the person. The roles are checked before anything is
 * saved, and only count when the event takes sign-ups in the app. If one
 * still doesn't save, the event is there, so this says so instead of
 * failing: trying again would add the event twice.
 */
export async function addEventWithRoles(form: EventForm): Promise<Result<string>> {
  const roles = form.signUps === 'In the app' ? form.roles.filter((role) => role.name.trim() || role.shift.trim() || role.spots.trim()) : []
  const names: string[] = []
  for (const role of roles) {
    const problem = checkRole(role, names)
    if (!problem.ok) return problem
    names.push(role.name)
  }
  const input = eventFromForm(form)
  if (!input.ok) return input
  if (roles.length > 0 && hasEnded(input.value)) return fail("That day has passed, so it can't take sign-ups. Pick a day that's still to come.")
  const added = await addEvent(form)
  if (!added.ok) return added
  for (const role of roles) {
    const saved = await addJob(added.value, role)
    if (!saved.ok) return ok(`The event is on the calendar, but not all its roles are: ${saved.error} Add the rest with Add role.`)
  }
  return ok("Added. It's on the team calendar for everyone.")
}

/** Change an event the app added. Student leaders, mentors and admins. */
export async function changeEvent(event: CalendarEvent, form: EventForm): Promise<Result<CalendarEvent>> {
  const input = eventFromForm(form)
  if (!input.ok) return input
  const changed = await changeCalendarEvent(event, input.value)
  if (changed.ok) calendarStore.set((prev) => ({ ...prev, events: prev.events.map((e) => (e.id === event.id ? changed.value : e)) }))
  return changed
}

/** Remove an event the app added. Student leaders, mentors and admins. */
export async function removeEvent(event: CalendarEvent): Promise<Result> {
  const removed = await removeCalendarEvent(event)
  if (removed.ok) calendarStore.set((prev) => ({ ...prev, events: prev.events.filter((e) => e.id !== event.id) }))
  return removed
}

/**
 * Turn sign-ups in the app on or off for an event, without changing
 * anything else about it: for events made in Google Calendar too. Student
 * leaders, mentors and admins.
 *
 * Turning them off keeps who signed up, hidden, so turning them back on
 * brings the list back. Only events that aren't over can be turned on.
 */
export async function setSignUps(event: CalendarEvent, on: boolean): Promise<Result<CalendarEvent>> {
  if (on && hasEnded(event)) return fail("This event is over, so it can't take sign-ups.")
  const changed = await setEventSignUps(event, on)
  if (changed.ok) calendarStore.set((prev) => ({ ...prev, events: prev.events.map((e) => (e.id === event.id ? changed.value : e)) }))
  return changed
}

/**
 * Whether a student leader, mentor or admin sees Take sign-ups on an event:
 * it isn't over, doesn't take sign-ups in the app yet, and has no sign-up
 * link (two Sign up buttons would be confusing). Stop sign-ups shows on
 * events that take them.
 */
export function canTakeSignUps(event: CalendarEvent, now: Date = new Date()): boolean {
  // An event with sign-up links can take sign-ups in the app too: it keeps its link buttons.
  return !event.signUps && !hasEnded(event, now)
}

// ---------------------------------------------------------------------------
// Sign-ups in the app: the calendar_signups table. The database lets
// everyone on the team see who's signed up, and students add or remove
// only their own sign-up. Student leaders, mentors and admins can sign
// anyone up and take anyone off.

/** One row of the calendar_signups table: one person going to one event, or doing one job at it. */
export interface SignUp extends Row {
  /** The event's Google Calendar id. */
  event_id: string
  /** The job they signed up for, or null for the event as a whole. */
  job_id: string | null
  /** Who signed up. Show their name with useMemberNames(). */
  created_by: string
}

// Made-up people signed up for the demo outreach night (src/core/calendar.ts).
const EXAMPLE_SIGN_UPS: SignUp[] = [
  { id: '00000000-0000-4000-8000-0000000ca101', event_id: 'demo-outreach', created_at: '2026-11-01T15:00:00Z', job_id: null, created_by: DEMO_PEOPLE.jordan },
  { id: '00000000-0000-4000-8000-0000000ca102', event_id: 'demo-outreach', created_at: '2026-11-02T01:30:00Z', job_id: null, created_by: DEMO_PEOPLE.pat },
]

// Version 2 added job_id.
export const signUpsTable = createTable<SignUp>('calendar_signups', { demo: EXAMPLE_SIGN_UPS, version: 2 })

/** Every sign-up, first to sign up first. */
export function useSignUps(): SignUp[] {
  return signUpsTable.useRows()
}

/** Who's signed up for an event, first to sign up first: for one job, for the event as a whole (null), or every sign-up (left out). */
export function signUpsFor(signUps: SignUp[], event: CalendarEvent, jobId?: string | null): SignUp[] {
  return signUps.filter((s) => s.event_id === event.id && (jobId === undefined || s.job_id === jobId))
}

/** Whether `user` can sign other people up and take them off: student leaders, mentors and admins. */
export function canManageSignUps(user: Pick<User, 'role'>): boolean {
  return isLeader(user.role)
}

/** People a leader could sign up for an event, or one of its jobs: everyone whose access is on and who isn't signed up for it yet, by name. */
export function notSignedUp(members: Member[], signUps: SignUp[], event: CalendarEvent, jobId: string | null = null): Member[] {
  const going = new Set(signUpsFor(signUps, event, jobId).map((s) => s.created_by))
  return members.filter((m) => m.active && !going.has(m.id)).sort((a, b) => a.name.localeCompare(b.name))
}

const signUpOf = (event: CalendarEvent, personId: string, jobId: string | null) =>
  signUpsTable.rows().find((s) => s.event_id === event.id && s.created_by === personId && s.job_id === jobId)

/**
 * Sign up for an event that takes sign-ups in the app: yourself, or, for
 * student leaders, mentors and admins, someone else (`personId`). For an
 * event with jobs, sign up for one of them (`jobId`).
 */
export async function signUp(event: CalendarEvent, personId?: string, jobId: string | null = null): Promise<Result<SignUp>> {
  const me = currentUser()
  if (!me) return fail('Sign in first.')
  const person = personId ?? me.id
  const isMe = person === me.id
  if (!isMe && !canManageSignUps(me)) return fail('Only student leaders and mentors can sign someone else up. Ask one of them.')
  if (!event.signUps) return fail("This event doesn't take sign-ups in the app.")
  if (hasEnded(event)) return fail('This event is over, so sign-ups are closed.')
  const jobs = jobsFor(jobsTable.rows(), event)
  if (jobId === null && jobs.length > 0) return fail('Pick a role to sign up for.')
  const job = jobs.find((j) => j.id === jobId)
  if (jobId !== null && !job) return fail("That role isn't on this event any more. Refresh the page.")
  if (signUpOf(event, person, jobId)) return fail(isMe ? "You're already signed up." : "They're already signed up.")
  if (job && isFull(job, signUpsTable.rows())) return fail('This role is full. Pick another role, or ask a student leader or mentor to add a spot.')
  // The database fills in created_by with whoever is signed in; a leader signing someone else up sets it.
  return signUpsTable.insert({ event_id: event.id, job_id: jobId, created_by: person } as Fields<SignUp>)
}

/**
 * Take back a sign-up: your own, or, for student leaders, mentors and
 * admins, someone else's (`personId`). For a job, say which (`jobId`).
 */
export async function cancelSignUp(event: CalendarEvent, personId?: string, jobId: string | null = null): Promise<Result> {
  const me = currentUser()
  if (!me) return fail('Sign in first.')
  const person = personId ?? me.id
  const isMe = person === me.id
  if (!isMe && !canManageSignUps(me)) return fail('Only student leaders and mentors can take someone else off. Ask one of them.')
  const row = signUpOf(event, person, jobId)
  const what = jobId === null ? 'this event' : 'this role'
  if (!row) return fail(isMe ? `You aren't signed up for ${what}.` : `They aren't signed up for ${what}.`)
  return signUpsTable.remove(row.id)
}

// ---------------------------------------------------------------------------
// Jobs: the calendar_jobs table. An event that takes sign-ups in the app can
// have jobs, like "Concessions", "Setup" and "Teardown", and then people sign
// up for a job instead of the event. Student leaders, mentors and admins add
// and remove them; the database checks that too.

/** One row of the calendar_jobs table: a job at one event. */
export interface Job extends Row {
  /** The event's Google Calendar id. */
  event_id: string
  /** Like "Concessions". */
  name: string
  /** When, like "9 AM – 1 PM", or '' for the whole event. */
  shift: string
  /** How many people it needs, like 2, or null for no limit. Once it's full, nobody else can sign up. */
  spots: number | null
  /** Who added it, or null if they've left the team. */
  created_by: string | null
}

/** The longest name and shift, and the most spots. The migrations allow the same. */
export const JOB_LIMITS = { name: 40, shift: 40, spots: 100 }

// No example jobs: in demo mode, view the app as a student leader or mentor and add some.
// Version 2 added spots.
export const jobsTable = createTable<Job>('calendar_jobs', { demo: [], version: 2 })

/**
 * The spots typed in a form: a whole number from 1 to 100, or blank for no
 * limit. Gives the number (or null), or what's wrong.
 */
export function readSpots(typed: string): Result<number | null> {
  const text = typed.trim()
  if (!text) return ok(null)
  const spots = Number(text)
  if (!Number.isInteger(spots) || spots < 1 || spots > JOB_LIMITS.spots) return fail(`Spots must be a whole number from 1 to ${JOB_LIMITS.spots}, or blank for no limit.`)
  return ok(spots)
}

/** Whether a job has all the people it needs. */
export function isFull(job: Pick<Job, 'id' | 'spots'>, signUps: SignUp[]): boolean {
  return job.spots !== null && signUps.filter((s) => s.job_id === job.id).length >= job.spots
}

/** Who's doing a job: "Going (1 of 2): Jordan Kim", "No one yet (2 spots).", or without the spots for no limit. */
export function jobGoingText(job: Pick<Job, 'spots'>, names: string[]): string {
  if (names.length === 0) return job.spots === null ? 'No one yet.' : `No one yet (${job.spots === 1 ? '1 spot' : `${job.spots} spots`}).`
  return `Going (${names.length}${job.spots === null ? '' : ` of ${job.spots}`}): ${names.join(', ')}`
}

/** Every job on every event, oldest first. */
export function useJobs(): Job[] {
  return jobsTable.useRows()
}

/** An event's jobs, in the order they were added. */
export function jobsFor(jobs: Job[], event: CalendarEvent): Job[] {
  return jobs.filter((j) => j.event_id === event.id)
}

/** "Concessions" or "Concessions, 9 AM – 1 PM". */
export function jobText(job: Pick<Job, 'name' | 'shift'>): string {
  return job.shift ? `${job.name}, ${job.shift}` : job.name
}

/** A role's fields, tidied, or what to fix. `taken` is the names the event's other roles have. */
function checkRole(role: Omit<RoleFields, 'spots'> & { spots?: string }, taken: string[]): Result<Pick<Job, 'name' | 'shift' | 'spots'>> {
  const name = role.name.trim()
  const shift = role.shift.trim()
  if (!name) return fail('Give the role a name, like Concessions.')
  if (name.length > JOB_LIMITS.name) return fail(`Make the role's name ${JOB_LIMITS.name} letters or fewer.`)
  if (shift.length > JOB_LIMITS.shift) return fail(`Make the time ${JOB_LIMITS.shift} letters or fewer.`)
  const spots = readSpots(role.spots ?? '')
  if (!spots.ok) return spots
  if (taken.some((other) => other.trim().toLowerCase() === name.toLowerCase())) return fail(`This event already has a role called ${name}.`)
  return ok({ name, shift, spots: spots.value })
}

/** For student leaders, mentors and admins: add a job to an event that takes sign-ups in the app. */
export async function addJob(event: CalendarEvent, job: { name: string; shift: string; spots?: string }): Promise<Result<Job>> {
  const me = currentUser()
  if (!me) return fail('Sign in first.')
  if (!canManageSignUps(me)) return fail('Only student leaders and mentors can add roles. Ask one of them.')
  if (!event.signUps) return fail('Take sign-ups on this event first, then add roles.')
  if (hasEnded(event)) return fail("This event is over, so it can't get new roles.")
  const role = checkRole(job, jobsFor(jobsTable.rows(), event).map((j) => j.name))
  if (!role.ok) return role
  return jobsTable.insert({ event_id: event.id, ...role.value } as Fields<Job>)
}

/** For student leaders, mentors and admins: change how many people a job needs. Blank is no limit. */
export async function setJobSpots(job: Job, typed: string): Promise<Result<Job>> {
  const me = currentUser()
  if (!me) return fail('Sign in first.')
  if (!canManageSignUps(me)) return fail('Only student leaders and mentors can change spots. Ask one of them.')
  const spots = readSpots(typed)
  if (!spots.ok) return spots
  return jobsTable.update(job.id, { spots: spots.value })
}

/** For student leaders, mentors and admins: remove a job, and everyone's sign-up for it. */
export async function removeJob(job: Job): Promise<Result> {
  const me = currentUser()
  if (!me) return fail('Sign in first.')
  if (!canManageSignUps(me)) return fail('Only student leaders and mentors can remove roles. Ask one of them.')
  // Its sign-ups first, so they go from the page straight away. The database would remove them with the job anyway.
  const signedUp = signUpsTable.rows().filter((s) => s.job_id === job.id).map((s) => s.id)
  if (signedUp.length > 0) {
    const cleared = await signUpsTable.removeMany(signedUp)
    if (!cleared.ok) return cleared
  }
  return jobsTable.remove(job.id)
}

/**
 * The link to one event, for slides, Slack or an email: it opens the
 * Calendar at that event. Like
 * https://app.team4096.org/#/calendar/event/abc123. People sign in first.
 */
export function eventLink(event: Pick<CalendarEvent, 'id'>, page = typeof location === 'undefined' ? '' : location.origin + location.pathname): string {
  return page + href('calendar', 'event', event.id)
}

/**
 * The QR code for an event, which opens it in the app. It always uses the
 * team site, not wherever the code was copied from, since it ends up on
 * slides and posters. Null if the link is too long for a code.
 */
export function eventQr(event: Pick<CalendarEvent, 'id'>): QrCode | null {
  return makeQr(eventLink(event, 'https://app.team4096.org/'))
}

/** The event an eventLink() points at, from the page's address, or null. */
export function linkedEventId(route: Route): string | null {
  return route.id === 'calendar' && route.rest[0] === 'event' && route.rest[1] ? route.rest[1] : null
}

/** The home page tile's status: the next event, and whether it has a sign-up. */
export function useCalendarSummary(): Notice {
  const { events, loadedAt, error } = useCalendar()
  const next = nextEvent(events)
  if (next) return { tone: 'info', text: `Next: ${nextEventText(next)}${next.signUps || signUpLinks(next.description).length > 0 ? ' · Sign-up open' : ''}` }
  if (error && !loadedAt) return { tone: 'warn', text: "Couldn't load the team calendar" }
  if (!loadedAt) return { tone: 'plain', text: 'Loading the team calendar…' }
  return { tone: 'plain', text: 'Nothing in the next year' }
}
