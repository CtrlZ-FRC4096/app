// The events in the next two days that take sign-ups in the app, for the
// afternoon's Slack reminders (scripts/slack-reminders.ts). The reminders
// run in GitHub, which doesn't have the Google key: this does.
//
// Nobody is signed in when the reminders run, so Supabase doesn't check for
// a sign-in (verify_jwt = false in supabase/config.toml). This checks
// ATTENDANCE_POLL_SECRET instead, the secret GitHub's workflows already
// use to ask the attendance-poll function. It only reads the calendar, and
// takes no input.
import { createCalendar, fromGoogle, parseServiceAccount, paths, type GoogleEvent } from '../calendar/calendar.ts'
import { sameText } from '../attendance-poll/poll.ts'

const secret = (Deno.env.get('ATTENDANCE_POLL_SECRET') ?? '').trim()
const account = parseServiceAccount(Deno.env.get('GOOGLE_SERVICE_ACCOUNT_KEY') ?? '')
const calendarId = (Deno.env.get('GOOGLE_CALENDAR_ID') ?? '').trim()

const HOURS_AHEAD = 48
const json = (body: unknown, status = 200) => Response.json(body, { status })

export default {
  async fetch(req: Request): Promise<Response> {
    if (req.method !== 'POST') return json({ error: 'Only POST.' }, 405)
    if (!secret || !sameText(req.headers.get('x-attendance-poll-secret') ?? '', secret)) return json({ error: 'Not allowed.' }, 403)
    if (!account || !calendarId) return json({ error: "Google Calendar isn't set up: see supabase/README.md." }, 503)
    const now = Date.now()
    const to = new Date(now + HOURS_AHEAD * 3_600_000)
    const answer = await createCalendar(account, calendarId)('GET', paths.events(new Date(now).toISOString(), to.toISOString()))
    if (!answer.ok) return json({ error: answer.error }, 502)
    const events = ((answer.data as { items?: GoogleEvent[] }).items ?? []).map(fromGoogle).filter((e) => e !== null)
    return json({ events: events.filter((e) => e.signUps) })
  },
}
