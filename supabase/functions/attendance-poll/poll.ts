/**
 * The attendance poll's logic: checking a request came from Slack, reading
 * which button someone tapped, finding today's meeting on the team
 * calendar, and the poll message itself. index.ts does the talking to
 * Slack, Google and the database.
 *
 * Plain TypeScript with no Deno or npm: imports, so supabase/tests can test it.
 */

export const TEAM_TIME_ZONE = 'America/Chicago'

/** The buttons' action ids. */
export const YES = 'attendance_yes'
export const NO = 'attendance_no'

/** A test poll's buttons say "test:<day>": tapping one saves nothing (see postRequest). */
const TEST = 'test:'

/** Slack signs every request it sends; one older than this is refused, so a copied request can't be sent again later. */
const MAX_AGE_SECONDS = 5 * 60

const encoder = new TextEncoder()
const hex = (bytes: ArrayBuffer) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('')

/** Compare two strings in the same time whatever they hold, so timing doesn't give away how much matched. */
export function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

/**
 * Whether a request really came from Slack: its X-Slack-Signature is the
 * HMAC-SHA256 of "v0:<timestamp>:<body>" with the app's signing secret,
 * and it was sent in the last 5 minutes.
 * https://api.slack.com/authentication/verifying-requests-from-slack
 */
export async function fromSlack(secret: string, timestamp: string | null, signature: string | null, body: string, now = Date.now()): Promise<boolean> {
  if (!secret || !timestamp || !signature || !/^\d+$/.test(timestamp)) return false
  if (Math.abs(now / 1000 - Number(timestamp)) > MAX_AGE_SECONDS) return false
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const mac = await crypto.subtle.sign('HMAC', key, encoder.encode(`v0:${timestamp}:${body}`))
  return sameText(`v0=${hex(mac)}`, signature)
}

/** Someone tapping Yes or No on a poll. */
export interface Answer {
  /** Their Slack user ID. */
  user: string
  /** Their Slack name, if Slack sent one. */
  name: string
  /** The poll's day, like "2026-01-13". */
  day: string
  coming: boolean
  /** Where to send the private "Got it" reply. */
  responseUrl: string | null
  /** A tap on a test poll: nothing is saved. */
  test: boolean
}

/** The answer in a Slack interaction (the form field "payload"), or null if it isn't a tap on a poll button. */
export function readAnswer(form: string): Answer | null {
  let payload: Record<string, unknown>
  try {
    payload = JSON.parse(new URLSearchParams(form).get('payload') ?? '') as Record<string, unknown>
  } catch {
    return null
  }
  if (payload.type !== 'block_actions') return null
  const action = (payload.actions as { action_id?: string; value?: string }[] | undefined)?.[0]
  const user = payload.user as { id?: string; name?: string; username?: string } | undefined
  if (!action || (action.action_id !== YES && action.action_id !== NO)) return null
  if (!user?.id || !/^[UW][A-Z0-9]+$/.test(user.id) || !/^(test:)?\d{4}-\d{2}-\d{2}$/.test(action.value ?? '')) return null
  const test = action.value!.startsWith(TEST)
  return {
    user: user.id,
    name: user.name ?? user.username ?? '',
    day: test ? action.value!.slice(TEST.length) : action.value!,
    coming: action.action_id === YES,
    responseUrl: typeof payload.response_url === 'string' && payload.response_url.startsWith('https://hooks.slack.com/') ? payload.response_url : null,
    test,
  }
}

/** A day in Central time, like "2026-01-13". */
export function teamDay(at: Date | number): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TEAM_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at)
}

/** Midnight at the start of a day in Central time, as an instant. */
export function startOfTeamDay(day: string): Date {
  const [y, m, d] = day.split('-').map(Number)
  // Central time is 5 or 6 hours behind UTC; pick the one that's midnight there.
  for (const hours of [5, 6]) {
    const guess = new Date(Date.UTC(y, m - 1, d, hours))
    if (teamDay(guess) === day && teamDay(guess.getTime() - 1) !== day) return guess
  }
  return new Date(Date.UTC(y, m - 1, d, 6))
}

/** A calendar event, as the calendar function reads them (only what this needs). */
export interface MeetingEvent {
  title: string
  /** A time like 2026-01-13T18:00:00-06:00, or a day for an all-day event. */
  start: string
  allDay: boolean
  /** For an all-day event, its last day. */
  end?: string
}

/**
 * Whether an event gets a poll, by its name: "Shop", or starting "Shop -"
 * or "Shop-" (like "Shop - Build"), or starting "Kickoff". Any case. Other
 * events on the team calendar, like mentor calls or outreach, don't.
 */
export function isPollEvent(title: string): boolean {
  const name = title.trim().toLowerCase()
  return /^shop(\s*-|$)/.test(name) || /^kick-?\s?off/.test(name)
}

/** Whether an event is on a day: starts that day, or for an all-day event, spans it. */
function isOn(event: MeetingEvent, day: string): boolean {
  if (!event.allDay) return teamDay(new Date(event.start)) === day
  return event.start <= day && day <= (event.end ?? event.start)
}

/**
 * The event a day's poll is for: the first one that day that gets a poll
 * (isPollEvent), or null for no poll.
 */
export function meetingOn(events: MeetingEvent[], day: string): MeetingEvent | null {
  const start = (e: MeetingEvent) => (e.allDay ? startOfTeamDay(day).getTime() : Date.parse(e.start))
  return events.filter((e) => isPollEvent(e.title) && isOn(e, day)).sort((a, b) => start(a) - start(b))[0] ?? null
}

/**
 * Asking the function to post, from the "Post the attendance poll" workflow:
 * today's poll in the attendance channel ({ channel }), or a test poll sent
 * to one person ({ test_to: their Slack member ID }), any day, whatever the
 * calendar says, whose buttons save nothing.
 */
export function postRequest(body: unknown): { kind: 'post'; channel: string } | { kind: 'test'; to: string } | { error: string } {
  const { channel, test_to } = (body ?? {}) as { channel?: unknown; test_to?: unknown }
  if (test_to !== undefined && test_to !== '') {
    if (typeof test_to !== 'string' || !/^[UW][A-Z0-9]{6,}$/.test(test_to.trim())) {
      return { error: 'Send a Slack member ID for the test, starting with U (in Slack: your profile, then the three dots, then Copy member ID).' }
    }
    return { kind: 'test', to: test_to.trim() }
  }
  if (typeof channel !== 'string' || !/^[CG][A-Z0-9]{6,}$/.test(channel)) return { error: 'Send the attendance channel ID, starting with C.' }
  return { kind: 'post', channel }
}

export interface Poll {
  day: string
  title: string
  starts_at: string
  /** An all-day event: the poll shows the date only. */
  all_day: boolean
}

/** How long before the meeting the reminder goes out. */
export const REMIND_HOURS_BEFORE = 2
/** The first reminder: 8 AM, when phones silenced overnight start notifying again. */
const MORNING_REMIND_HOUR = 8
/** All-day events, like Kickoff, get their second reminder at noon. */
const ALL_DAY_REMIND_HOUR = 12
/** The poll isn't posted before 7 AM, so it doesn't arrive in the night. */
export const FIRST_POST_HOUR = 7
const HOUR = 3_600_000

/**
 * When the day's reminders go out: 8 AM, and 2 hours before the meeting (noon
 * for an all-day event). If those are less than 2 hours apart, like for a
 * 10 AM meeting, there's only the 8 AM one; any before 8 AM are dropped too.
 */
export function reminderTimes(poll: Poll): number[] {
  const morning = startOfTeamDay(poll.day).getTime() + MORNING_REMIND_HOUR * HOUR
  const start = Date.parse(poll.starts_at)
  const later = poll.all_day ? start + ALL_DAY_REMIND_HOUR * HOUR : start - REMIND_HOURS_BEFORE * HOUR
  return later - morning < 2 * HOUR ? [morning] : [morning, later]
}

/**
 * How many reminders should have gone out by now, if it's time to post one,
 * or null if not. Each is posted once, before the meeting starts. A missed
 * one isn't posted late when the next is due: there's one ping, not two.
 * There's none for a poll posted after its time: it's fresh enough.
 */
export function reminderDue(poll: Poll & { created_at: string; reminders_sent: number }, now: number): number | null {
  const start = Date.parse(poll.starts_at)
  const until = poll.all_day ? start + 24 * HOUR : start
  const times = reminderTimes(poll).filter((time) => time < until)
  const due = times.filter((time) => time <= now).length
  if (due <= poll.reminders_sent || now >= until) return null
  return Date.parse(poll.created_at) < times[due - 1] ? due : null
}

/** Whether it's too early in the day to post the poll. */
export function tooEarlyToPost(day: string, now: number): boolean {
  return now < startOfTeamDay(day).getTime() + FIRST_POST_HOUR * HOUR
}

/**
 * The poll message. It never shows how many are coming: that's only in the app.
 * The reminder is the same poll again with @channel, so everyone is pinged.
 * Plain text is what notifications and screen readers show.
 */
export function pollMessage(poll: Poll, kind: 'poll' | 'reminder' | 'test' = 'poll'): { text: string; blocks: unknown[] } {
  const test = kind === 'test'
  const start = new Date(poll.starts_at)
  const date = new Intl.DateTimeFormat('en-US', { timeZone: TEAM_TIME_ZONE, weekday: 'long', month: 'short', day: 'numeric' }).format(start)
  // Some systems put a narrow no-break space before PM: use a plain one.
  const time = new Intl.DateTimeFormat('en-US', { timeZone: TEAM_TIME_ZONE, hour: 'numeric', minute: '2-digit' }).format(start).replace(/\s/g, ' ')
  const when = poll.all_day ? date : `${date} at ${time}`
  const question = `${test ? 'Test: ' : kind === 'reminder' ? 'Reminder: ' : ''}Coming to ${poll.title} today?`
  const mention = kind === 'reminder' ? '<!channel> ' : ''
  const value = test ? TEST + poll.day : poll.day
  return {
    text: `${mention}${question} ${when}`,
    blocks: [
      { type: 'section', text: { type: 'mrkdwn', text: `${mention}*${escape(question)}*\n${escape(when)}` } },
      {
        type: 'actions',
        block_id: 'attendance_poll',
        elements: [
          { type: 'button', action_id: YES, value, style: 'primary', text: { type: 'plain_text', text: "Yes, I'll be there" } },
          { type: 'button', action_id: NO, value, text: { type: 'plain_text', text: "No, I can't make it" } },
        ],
      },
      {
        type: 'context',
        elements: [{ type: 'mrkdwn', text: test ? 'Test poll, only sent to you: tapping saves nothing.' : 'Counts toward attendance points. Change your answer any time today.' }],
      },
    ],
  }
}

/** A link to a Slack message, from its channel and time, like Slack's own "Copy link". */
export function messageLink(channel: string, ts: string): string {
  return `https://slack.com/archives/${channel}/p${ts.replace('.', '')}`
}

/**
 * What the morning poll turns into once the reminder is posted, like Simple
 * Poll does: no buttons, just a link to the reminder, so there's one poll to tap.
 */
export function movedMessage(poll: Poll, link: string): { text: string; blocks: unknown[] } {
  const text = `Coming to ${escape(poll.title)} today? This poll was posted again as a reminder. <${link}|Tap Yes or No on it there.>`
  return { text, blocks: [{ type: 'section', text: { type: 'mrkdwn', text } }] }
}

/** The private reply to a tap on a test poll. */
export function testAnswerText(coming: boolean): string {
  return `Test worked: you tapped ${coming ? 'Yes' : 'No'}. Slack reached the team app and this reply came back. Nothing was saved.`
}

/** The private reply to someone who tapped. */
export function answerText(answer: { coming: boolean; kept: boolean }, day: string, today: string): string {
  if (day !== today) return 'That poll has closed. Ask a mentor if your answer for that day is wrong.'
  if (answer.kept) return `A mentor already set your answer for today (${answer.coming ? 'coming' : "can't make it"}), so it stays. Ask them to change it.`
  return answer.coming ? "Got it: you're coming today. Remember to clock in when you get there." : "Got it: you can't make it today. Thanks for letting us know."
}

/** Slack's mrkdwn treats &, < and > specially. */
function escape(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}
