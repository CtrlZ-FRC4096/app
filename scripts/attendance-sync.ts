/**
 * Pull attendance from the Slack channel into the team database.
 *
 * Runs in GitHub Actions every night (.github/workflows/attendance-sync.yml).
 * It reads the attendance channel and the member list with the Slack bot,
 * builds a payload (src/modules/attendance/sync.ts) and hands it to the
 * database function private.import_attendance, which adds only what's new.
 * Then it hands Slack's member list to private.sync_attendance_members, so
 * everyone in the channel has a row, named as they are in Slack.
 *
 * It also tells private.sync_slack_access whose Slack account is
 * deactivated, which switches off their access to the app
 * (src/modules/members/slack-access.ts).
 *
 * Needs, from the "database" environment and repo variables:
 *   SUPABASE_DB_URL        the database connection string (secret)
 *   SLACK_BOT_TOKEN        the Slack bot token, xoxb-... (secret)
 *   ATTENDANCE_CHANNEL_ID  the channel's ID, C... (variable)
 *   ATTENDANCE_SINCE       optional: the first day the first pull reads, like 2026-01-01
 *   ATTENDANCE_FROM        optional: a day typed into "Run workflow", to pull older history once
 *
 * Build and run: npx vite build --ssr scripts/attendance-sync.ts --outDir .sync && node .sync/attendance-sync.js
 */
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseUsers } from '../src/modules/attendance/slack-export'
import { accessLog, slackAccess, type AccessResult } from '../src/modules/members/slack-access'
import { pickedDay, pullFrom, shortHistory, slackMembers, syncPayload } from '../src/modules/attendance/sync'

const env = (name: string) => process.env[name]?.trim() ?? ''
const token = env('SLACK_BOT_TOKEN')
const channel = env('ATTENDANCE_CHANNEL_ID')
const dbUrl = env('SUPABASE_DB_URL')
const since = env('ATTENDANCE_SINCE') || null
const picked = env('ATTENDANCE_FROM')
// Only for testing against a fake Slack.
const slackApi = env('SLACK_API_URL') || 'https://slack.com/api'

type SlackResponse = Record<string, unknown> & { ok: boolean; error?: string; needed?: string; response_metadata?: { next_cursor?: string } }

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms))

async function slack(method: string, params: Record<string, string>): Promise<SlackResponse> {
  for (let attempt = 0; attempt < 6; attempt++) {
    const response = await fetch(`${slackApi}/${method}?${new URLSearchParams(params)}`, { headers: { Authorization: `Bearer ${token}` } })
    if (response.status === 429) {
      // Slack says to slow down; wait as long as it asks.
      await sleep((Number(response.headers.get('retry-after')) || 30) * 1000)
      continue
    }
    const body = (await response.json()) as SlackResponse
    if (!body.ok) {
      const hint =
        body.error === 'not_in_channel' ? ' Invite the app to the channel: /invite @Ctrl-Z Team App' :
        body.error === 'missing_scope' ? ` The Slack app needs the ${body.needed} permission (OAuth & Permissions), then reinstall it.` :
        body.error === 'channel_not_found' ? ' Check ATTENDANCE_CHANNEL_ID, and that the app is in the channel.' : ''
      throw new Error(`Slack ${method} failed: ${body.error}.${hint}`)
    }
    return body
  }
  throw new Error(`Slack ${method} kept asking to slow down. Try again later.`)
}

/** Every page of a Slack list. */
async function everyPage(method: string, params: Record<string, string>, field: string): Promise<unknown[]> {
  const all: unknown[] = []
  let cursor = ''
  do {
    const body = await slack(method, { ...params, limit: '200', ...(cursor ? { cursor } : {}) })
    all.push(...((body[field] as unknown[]) ?? []))
    cursor = body.response_metadata?.next_cursor ?? ''
  } while (cursor)
  return all
}

/** Run SQL as the database owner and return psql's plain output. `quiet` keeps psql's errors, which can quote a row, out of the public log. */
function psql(script: string, quiet = false): string {
  const dir = mkdtempSync(join(tmpdir(), 'attendance-'))
  try {
    const file = join(dir, 'run.sql')
    writeFileSync(file, script)
    return execFileSync('psql', [dbUrl, '--no-psqlrc', '--tuples-only', '--no-align', '--set', 'ON_ERROR_STOP=1', '--file', file], { encoding: 'utf8', stdio: ['pipe', 'pipe', quiet ? 'ignore' : 'inherit'] }).trim()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** Run a query quietly with some JSON, as :'data'. psql reads it from a file, so its size doesn't matter, and quotes it safely. */
function psqlWith(data: unknown, query: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'attendance-'))
  try {
    const file = join(dir, 'data.json')
    writeFileSync(file, JSON.stringify(data))
    return psql(`\\set data \`cat '${file}'\`\n${query}\n`, true)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

async function main() {
  if (!token || !channel || !dbUrl) {
    console.log('::notice::Automatic attendance pulls are not set up yet (SLACK_BOT_TOKEN, ATTENDANCE_CHANNEL_ID, SUPABASE_DB_URL). See src/modules/attendance/README.md.')
    return
  }

  // A day picked by hand reads everything from then on. Anything already
  // pulled is skipped, so this is safe to run over dates pulled before.
  const asked = picked ? pickedDay(picked) : null
  const newest = psql('select max(newest_message_at) from public.attendance_syncs;') || null
  const oldest = asked ?? pullFrom(newest, since)
  console.log(`Reading the channel from ${oldest.toISOString()}${asked ? ' (the day picked when running it)' : ''}`)

  const users = parseUsers(await everyPage('users.list', {}, 'members'))

  // Anyone who left Slack loses their access to the app. If this goes wrong,
  // the attendance pull still runs, and the run is marked as failed.
  try {
    const result = JSON.parse(psqlWith(slackAccess(users), "select private.sync_slack_access(:'data'::jsonb);")) as AccessResult
    for (const line of accessLog(result)) console.log(line)
  } catch {
    // Not the error itself: it could name someone, and this log is public.
    console.log("::error::Couldn't check who has left Slack, so nobody's access changed.")
    process.exitCode = 1
  }

  const messages = await everyPage('conversations.history', { channel, oldest: String(oldest.getTime() / 1000), inclusive: 'true' }, 'messages')
  const payload = syncPayload(users, messages)
  console.log(`${messages.length} messages: ${payload.rsvps.length} poll answers (Jibble isn't read anymore)`)
  const times = messages.map((m) => Number((m as { ts?: unknown }).ts)).filter((t) => Number.isFinite(t))
  const oldestMessage = times.length ? new Date(times.reduce((a, b) => Math.min(a, b)) * 1000) : null
  if (oldestMessage) console.log(`The oldest message Slack sent back is from ${oldestMessage.toISOString().slice(0, 10)}.`)
  const warning = asked && shortHistory(asked, oldestMessage)
  if (warning) console.log(`::warning::${warning}`)

  // psql reads the payload from a file, so its size doesn't matter, and quotes it safely with :'payload'.
  const dir = mkdtempSync(join(tmpdir(), 'attendance-'))
  try {
    const file = join(dir, 'payload.json')
    writeFileSync(file, JSON.stringify(payload))
    const result = psql(`\\set payload \`cat '${file}'\`\nselect row_to_json(s) from private.import_attendance(:'payload'::jsonb) s;\n`)
    const pulled = JSON.parse(result) as { people_added: number; rsvps_changed: number }
    console.log(`Added ${pulled.rsvps_changed} new or changed poll answers, ${pulled.people_added} new people.`)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }

  // Everyone in the channel gets a row, and names follow Slack. Reading the
  // channel's members needs the channels:read permission: without it, only
  // names are updated, and the run says what to add.
  let channelMembers: string[] | null = null
  try {
    channelMembers = (await everyPage('conversations.members', { channel }, 'members')) as string[]
  } catch (error) {
    console.log(`::warning::Couldn't read who's in the attendance channel, so nobody new was added (names were still updated). ${(error as Error).message}`)
  }
  const membersDir = mkdtempSync(join(tmpdir(), 'attendance-'))
  try {
    const file = join(membersDir, 'members.json')
    writeFileSync(file, JSON.stringify(slackMembers(users, channelMembers)))
    const result = psql(`\\set members \`cat '${file}'\`\nselect private.sync_attendance_members(:'members'::jsonb);\n`)
    const synced = JSON.parse(result) as { added: number; renamed: number }
    console.log(`From Slack's member list: ${synced.added} people added, ${synced.renamed} names updated.`)
  } finally {
    rmSync(membersDir, { recursive: true, force: true })
  }
}

main().catch((error: Error) => {
  console.error(`::error::${error.message}`)
  process.exit(1)
})
