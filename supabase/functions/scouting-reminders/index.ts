// Scouting match reminders (#286): about 10 minutes before each match a
// scout is assigned, they get a notification ("Scout Q12 in about 10
// minutes", "Red 2, team 254"), in the bell and on their phone.
//
// The database runs this every minute (pg_cron, then pg_net: see
// private.run_scouting_reminders() in ..._scouting_match_reminders.sql), so
// JWT checking is off and it checks the shared PUSH_WEBHOOK_SECRET before
// doing anything. It takes no input. It reads unreminded assignments, asks
// The Blue Alliance (TBA_KEY) for each event's schedule with its latest
// predicted times, and calls send_scouting_reminder() for each one that's
// due, which sends it once (or skips a match that's already over). The
// rules are in reminders.ts.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { pushWebhookAuthorized } from '../push/push.ts'
import { createTba } from '../tba/tba.ts'
import { eventsToCheck, LOOK_BACK_DAYS, remindersDue, type PendingAssignment, type ScheduleMatch } from './reminders.ts'

const env = (name: string) => (Deno.env.get(name) ?? '').trim()
const webhookSecret = env('PUSH_WEBHOOK_SECRET')
const tbaKey = env('TBA_KEY')
const ask = createTba(tbaKey, { freshFor: 30_000 })

// Supabase's secret key, which this needs because nobody is signed in. It
// only reads scouting_assignments and calls send_scouting_reminder().
function secretKey(): string {
  try {
    const keys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}') as Record<string, string>
    return keys.default ?? env('SUPABASE_SERVICE_ROLE_KEY')
  } catch {
    return env('SUPABASE_SERVICE_ROLE_KEY')
  }
}

export default {
  fetch: async (req: Request): Promise<Response> => {
    if (req.method !== 'POST') return Response.json({ error: 'Use POST.' }, { status: 405 })
    if (!pushWebhookAuthorized(req.headers.get('x-push-webhook-secret'), webhookSecret)) {
      return Response.json({ error: 'Not allowed.' }, { status: 401 })
    }
    if (!tbaKey) return Response.json({ error: "The Blue Alliance key (TBA_KEY) isn't set." }, { status: 503 })

    const db = createClient(env('SUPABASE_URL'), secretKey(), {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    })
    const since = new Date(Date.now() - LOOK_BACK_DAYS * 86_400_000).toISOString()
    const { data, error } = await db
      .from('scouting_assignments')
      .select('id, event_key, match_number, position')
      .is('reminded_at', null)
      .gte('created_at', since)
    if (error) {
      console.error('scouting reminders could not read assignments', error)
      return Response.json({ error: 'Could not read the assignments.' }, { status: 500 })
    }
    const assignments = (data ?? []) as PendingAssignment[]
    if (assignments.length === 0) return Response.json({ sent: 0 })

    const schedules: Record<string, ScheduleMatch[] | undefined> = {}
    for (const event of eventsToCheck(assignments)) {
      const answer = await ask(`/event/${event}/matches/simple`)
      if (answer.status !== 200) {
        console.error('scouting reminders could not get the schedule', event, answer.status, answer.body)
        continue
      }
      try {
        const matches = JSON.parse(answer.body)
        if (Array.isArray(matches)) schedules[event] = matches as ScheduleMatch[]
      } catch {
        console.error('scouting reminders got a schedule it could not read', event)
      }
    }

    const counts = { sent: 0, off: 0, skipped: 0, already: 0, failed: 0 }
    for (const action of remindersDue(assignments, schedules, Date.now())) {
      const { data: result, error: sendError } = await db.rpc('send_scouting_reminder', {
        assignment: action.id,
        reminder_title: action.send ? action.title : null,
        reminder_body: action.send ? action.body : null,
      })
      if (sendError) {
        console.error('scouting reminders could not send', action.id, sendError)
        counts.failed += 1
      } else {
        const outcome = String(result) as keyof typeof counts
        if (outcome in counts && outcome !== 'failed') counts[outcome] += 1
      }
    }
    return Response.json(counts)
  },
}
