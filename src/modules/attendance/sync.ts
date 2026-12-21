/**
 * The automatic daily pull from the attendance channel.
 *
 * scripts/attendance-sync.ts runs this in GitHub Actions: it reads the
 * channel's messages and the member list from Slack, turns them into a
 * payload here, and hands the payload to the database function
 * private.import_attendance, which adds only what's new. The rules are the
 * same as importing an export by hand (resolve() in slack-export.ts).
 *
 * It no longer reads Jibble: people clock in with the app and the shop kiosk
 * now, which save straight to the database. Jibble check-ins already pulled
 * stay. Importing an export on the Import tab still reads Jibble, for old
 * history.
 */
import { parseDay, resolve, type SlackUser } from './slack-export'

export interface SyncPayload {
  /** The newest message read, so the next pull can start a little before it. */
  newest_message_at: string | null
  people: { slack_user_id: string | null; name: string }[]
  rsvps: { slack_user_id: string; day: string; coming: boolean }[]
}

/** Build the payload from Slack's member list and the channel's messages. */
export function syncPayload(users: SlackUser[], messages: unknown[]): SyncPayload {
  // Poll answers only: Jibble's check-ins are left out.
  const found = resolve(users, [{ ...parseDay(messages), checks: [] }])
  const person = (key: string) => found.people.get(key)!
  const times = messages
    .map((m) => Number((m as { ts?: unknown }).ts))
    .filter((t) => Number.isFinite(t))
  return {
    newest_message_at: times.length ? new Date(Math.max(...times) * 1000).toISOString() : null,
    people: [...found.people.values()],
    rsvps: found.rsvps.map((r) => ({ slack_user_id: person(r.key).slack_user_id!, day: r.day, coming: r.coming })),
  }
}

/**
 * Everyone's current Slack full name, for the database to keep names up to
 * date, and whether to add them to Attendance: members of the attendance
 * channel who aren't bots or deactivated. With no channel member list (the
 * Slack app can't read it yet), nobody is added; names still update.
 */
export function slackMembers(users: SlackUser[], channelMembers: string[] | null): { slack_user_id: string; name: string; add: boolean }[] {
  const inChannel = new Set(channelMembers ?? [])
  return users.filter((user) => !user.bot).map((user) => ({ slack_user_id: user.id, name: user.name, add: !user.deleted && inChannel.has(user.id) }))
}

/**
 * Where the next pull starts: a few days before the newest message already
 * pulled, so votes on recent polls are picked up again. The first pull
 * starts at `firstDay` (ATTENDANCE_SINCE), or 180 days ago. A day typed
 * when running the workflow by hand overrides this (see pickedDay).
 */
export function pullFrom(newestPulled: string | null, firstDay: string | null, now: Date = new Date()): Date {
  if (newestPulled) return new Date(Date.parse(newestPulled) - 3 * 86_400_000)
  if (firstDay) return new Date(`${firstDay}T00:00:00Z`)
  return new Date(now.getTime() - 180 * 86_400_000)
}

const DAY = 86_400_000

/** A day typed into "Run workflow" to pull older history, like "2025-09-01". Throws if it isn't a real day before now. */
export function pickedDay(value: string, now: Date = new Date()): Date {
  const day = value.trim()
  const at = new Date(`${day}T00:00:00Z`)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(at.getTime()) || at.toISOString().slice(0, 10) !== day) {
    throw new Error(`"${value}" isn't a day. Type it like 2025-09-01.`)
  }
  if (at > now) throw new Error(`${day} is in the future. Pick a day to start pulling from.`)
  return at
}

/**
 * A warning for a pull from a picked day when the oldest message Slack sent
 * back is weeks later. On Slack's free plan the bot can only read the last
 * 90 days, so older messages need a Slack export and the Import tab.
 */
export function shortHistory(asked: Date, oldestMessage: Date | null): string | null {
  if (oldestMessage && oldestMessage.getTime() - asked.getTime() < 14 * DAY) return null
  const found = oldestMessage ? `starts on ${oldestMessage.toISOString().slice(0, 10)}` : 'is empty'
  return (
    `You asked for messages from ${asked.toISOString().slice(0, 10)}, but what Slack sent back ${found}. ` +
    "If the channel has older messages, Slack isn't letting the bot read them (on the free plan it can only read the last 90 days): " +
    'import a Slack export on the Team attendance page for those.'
  )
}
