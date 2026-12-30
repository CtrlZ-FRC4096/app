/**
 * Who has left the team's Slack, for the nightly check that switches off
 * their access to the app.
 *
 * scripts/attendance-sync.ts sends this list to the database function
 * private.sync_slack_access, which decides who to switch off or back on
 * (supabase/migrations/..._members_left_slack.sql).
 */
import type { SlackUser } from '../attendance/slack-export'

export interface SlackAccess {
  slack_user_id: string
  /** True only when Slack says their account is deactivated. */
  left: boolean
}

/** What the database needs to know about each person Slack listed. Bots are left out. */
export function slackAccess(users: SlackUser[]): SlackAccess[] {
  return users.filter((user) => !user.bot).map((user) => ({ slack_user_id: user.id, left: user.deleted }))
}

export interface AccessResult {
  switched_off: number
  back_on: number
  /** How many seemed to leave at once, when that was too many to believe. */
  held: number
  admins_kept: number
}

/** Lines for the workflow's log. The log is public, so counts only, never names. */
export function accessLog({ switched_off, back_on, held, admins_kept }: AccessResult): string[] {
  const lines = [`App access: ${switched_off} switched off because they left Slack, ${back_on} back on.`]
  if (held > 0) lines.push(`::warning::${held} members seem to have left Slack at once, so nobody was switched off. An admin should check the Members page.`)
  if (admins_kept > 0) lines.push("::warning::The team's only admin has left Slack. Make someone else an admin.")
  return lines
}
