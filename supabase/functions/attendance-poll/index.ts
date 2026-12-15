// The attendance poll in Slack, in place of Simple Poll. Two kinds of
// request come here, and neither is from someone signed in to the app, so
// Supabase doesn't check for a sign-in (verify_jwt = false in
// supabase/config.toml). Each is checked here instead:
//
//   - Posting today's poll, from the "Post the attendance poll" workflow
//     (.github/workflows/attendance-poll.yml) every half hour. It must send
//     the ATTENDANCE_POLL_SECRET. If the team calendar has a Shop or Kickoff
//     event today (isPollEvent in poll.ts)
//     and there's no poll yet, the bot posts one in the channel it names.
//     Once there is, the same request posts a reminder when one's due
//     (8 AM and 2 hours before: reminderDue in poll.ts): the poll again,
//     with @channel. It doesn't post before 7 AM.
//   - A test poll, from the same workflow with "test_to": sent to that one
//     person, any day, with buttons that save nothing (to check Slack's side).
//   - Someone tapping Yes or No, from Slack (the app's Interactivity
//     Request URL). Slack signs it with the app's SLACK_SIGNING_SECRET.
//     The answer is saved as their RSVP straight away, they get a private
//     "Got it". The poll never shows counts: those are only in the app.
//
// Needs SLACK_BOT_TOKEN, SLACK_SIGNING_SECRET, ATTENDANCE_POLL_SECRET,
// GOOGLE_SERVICE_ACCOUNT_KEY and GOOGLE_CALENDAR_ID. See "The attendance
// poll in Slack" in src/modules/attendance/README.md.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { createSlack } from '../_shared/slack.ts'
import { createCalendar, fromGoogle, parseServiceAccount, paths, type GoogleEvent } from '../calendar/calendar.ts'
import { answerText, fromSlack, meetingOn, messageLink, movedMessage, pollMessage, postRequest, readAnswer, reminderDue, sameText, startOfTeamDay, teamDay, testAnswerText, tooEarlyToPost, type Poll } from './poll.ts'

const env = (name: string) => (Deno.env.get(name) ?? '').trim()
const slack = createSlack(env('SLACK_BOT_TOKEN'))
const signingSecret = env('SLACK_SIGNING_SECRET')
const postSecret = env('ATTENDANCE_POLL_SECRET')
const account = parseServiceAccount(Deno.env.get('GOOGLE_SERVICE_ACCOUNT_KEY') ?? '')
const calendarId = env('GOOGLE_CALENDAR_ID')

// Supabase's secret key, which this needs because nobody is signed in. It
// only ever calls answer_attendance_poll, and reads, adds and marks reminders in attendance_polls.
function secretKey(): string {
  try {
    const keys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}') as Record<string, string>
    return keys.default ?? env('SUPABASE_SERVICE_ROLE_KEY')
  } catch {
    return env('SUPABASE_SERVICE_ROLE_KEY')
  }
}
const db = createClient(env('SUPABASE_URL'), secretKey(), { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } })

const json = (body: unknown, status = 200) => Response.json(body, { status })

/** The day's poll, or null if there isn't one. */
async function pollFor(day: string): Promise<Poll & { channel: string; message_ts: string } | null> {
  const { data } = await db.from('attendance_polls').select('day, title, starts_at, all_day, channel, message_ts').eq('day', day).maybeSingle()
  return data
}

/** Posts a reminder if one's due: the poll again, with @channel. */
async function remind(today: string): Promise<Response> {
  const { data: poll } = await db.from('attendance_polls').select('id, day, title, starts_at, all_day, channel, message_ts, created_at, reminders_sent').eq('day', today).maybeSingle()
  const due = poll ? reminderDue(poll, Date.now()) : null
  if (!poll || due === null) return json({ posted: false, reason: "Today's poll is already posted, and it isn't time for a reminder." })
  // Mark it first, so two runs at once can't both ping everyone.
  const { data: claimed } = await db.from('attendance_polls').update({ reminders_sent: due }).eq('id', poll.id).eq('reminders_sent', poll.reminders_sent).select('id')
  if (!claimed?.length) return json({ posted: false, reason: 'That reminder already went out.' })
  const sent = await slack.call('chat.postMessage', { channel: poll.channel, ...pollMessage(poll, 'reminder') })
  if (!sent.ok) {
    // Try again next run.
    await db.from('attendance_polls').update({ reminders_sent: poll.reminders_sent }).eq('id', poll.id)
    return json({ error: sent.error }, 502)
  }
  // Like Simple Poll: the morning poll becomes a link to the reminder, so
  // there's only one set of buttons. Taps on either would count the same.
  const newTs = String(sent.data.ts)
  await slack.call('chat.update', { channel: poll.channel, ts: poll.message_ts, ...movedMessage(poll, messageLink(poll.channel, newTs)) })
  await db.from('attendance_polls').update({ message_ts: newTs }).eq('id', poll.id)
  return json({ posted: true, reminder: true })
}

async function post(req: Request): Promise<Response> {
  if (!postSecret || !sameText(req.headers.get('x-attendance-poll-secret') ?? '', postSecret)) {
    return json({ error: 'Only the "Post the attendance poll" workflow can post the poll.' }, 403)
  }
  const request = postRequest(await req.json().catch(() => null))
  if ('error' in request) return json(request, 400)
  if (!account || !calendarId) return json({ error: "Google Calendar isn't set up: see supabase/README.md." }, 503)

  const today = teamDay(Date.now())
  if (request.kind === 'post' && (await pollFor(today))) return remind(today)
  if (request.kind === 'post' && tooEarlyToPost(today, Date.now())) return json({ posted: false, reason: 'Too early: the poll goes up from 7 AM.' })

  const from = startOfTeamDay(today)
  const to = new Date(from.getTime() + 30 * 3_600_000)
  const answer = await createCalendar(account, calendarId)('GET', paths.events(from.toISOString(), to.toISOString()))
  if (!answer.ok) return json({ error: answer.error }, 502)
  const events = ((answer.data as { items?: GoogleEvent[] }).items ?? []).map(fromGoogle).filter((e) => e !== null)
  const meeting = meetingOn(events, today)

  if (request.kind === 'test') {
    // Any day: today's Shop or Kickoff event if there is one, or a made-up Shop at 6 PM.
    const poll: Poll = meeting
      ? { day: today, title: meeting.title, starts_at: (meeting.allDay ? from : new Date(meeting.start)).toISOString(), all_day: meeting.allDay }
      : { day: today, title: 'Shop', starts_at: new Date(from.getTime() + 18 * 3_600_000).toISOString(), all_day: false }
    const sent = await slack.call('chat.postMessage', { channel: request.to, ...pollMessage(poll, 'test') })
    if (!sent.ok) return json({ error: sent.error }, 502)
    return json({
      posted: true,
      test: true,
      calendar: meeting ? `Today's poll would be for "${meeting.title}".` : 'No Shop or Kickoff event today, so a real poll would not go out today.',
    })
  }

  if (!meeting) return json({ posted: false, reason: 'No Shop or Kickoff event on the team calendar today.' })

  const poll: Poll = {
    day: today,
    title: meeting.title,
    starts_at: (meeting.allDay ? from : new Date(meeting.start)).toISOString(),
    all_day: meeting.allDay,
  }
  const message = pollMessage(poll)
  const sent = await slack.call('chat.postMessage', { channel: request.channel, ...message })
  if (!sent.ok) return json({ error: sent.error }, 502)
  const { error } = await db.from('attendance_polls').insert({ ...poll, channel: request.channel, message_ts: String(sent.data.ts) })
  if (error) return json({ error: "Posted the poll, but couldn't save it. Answers won't count until it's saved: tell a mentor." }, 500)
  return json({ posted: true })
}

async function answer(req: Request, body: string): Promise<Response> {
  const genuine = await fromSlack(signingSecret, req.headers.get('x-slack-request-timestamp'), req.headers.get('x-slack-signature'), body)
  if (!genuine) return json({ error: "That didn't come from Slack." }, 401)
  const tapped = readAnswer(body)
  // Something else in Slack, not a poll button: nothing to do.
  if (!tapped) return new Response('', { status: 200 })

  const today = teamDay(Date.now())
  let reply: string
  if (tapped.test) {
    // A test poll: save nothing, but answer the same way.
    reply = testAnswerText(tapped.coming)
  } else if (tapped.day !== today) {
    reply = answerText({ coming: tapped.coming, kept: false }, tapped.day, today)
  } else {
    const save = (name: string | null) => db.rpc('answer_attendance_poll', { slack_user: tapped.user, person_name: name, poll_day: tapped.day, is_coming: tapped.coming })
    let saved = await save(null)
    if (saved.data?.unknown) {
      // First time we've seen them: use their name from Slack, as the attendance pull does.
      const info = await slack.call('users.info', { user: tapped.user })
      const profile = info.ok ? (info.data.user as { real_name?: string; profile?: { real_name?: string; display_name?: string } } | undefined) : undefined
      saved = await save(profile?.profile?.real_name || profile?.real_name || profile?.profile?.display_name || tapped.name)
    }
    const result = saved.data as { ok: boolean; kept: boolean; coming: boolean; error?: string } | null
    if (saved.error || !result?.ok) {
      reply = "Couldn't save your answer. Try again in a minute, or tell a mentor."
    } else {
      // The poll message stays as it is: how many are coming is only shown in the app.
      reply = answerText(result, tapped.day, today)
    }
  }
  if (tapped.responseUrl) {
    await fetch(tapped.responseUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ response_type: 'ephemeral', replace_original: false, text: reply }),
    }).catch(() => {})
  }
  return new Response('', { status: 200 })
}

export default {
  async fetch(req: Request): Promise<Response> {
    if (req.method !== 'POST') return json({ error: 'Only POST.' }, 405)
    try {
      if (req.headers.has('x-slack-signature')) return await answer(req, await req.text())
      return await post(req)
    } catch {
      return json({ error: 'Something went wrong. Try again in a minute.' }, 500)
    }
  },
}
