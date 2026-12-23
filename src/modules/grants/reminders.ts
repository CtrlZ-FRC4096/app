/**
 * The Grants module's Slack reminder: every Monday, each person who follows
 * up grants gets one message about theirs. It lists:
 *
 *   - deadlines in the next 30 days, for ones not applied to yet
 *   - ones still marked New, so they get looked at
 *
 * Nothing goes out to someone with neither. The text comes from
 * grantsDigest(), a plain function tested in reminders.test.ts. It goes out
 * because it's listed in src/modules/reminders.ts.
 */
import type { Reminder } from '../../core/reminders'
import { appLink, slackEscape, slackLink, type SlackMessage } from '../../core/slack'
import { deadlineText, grantOrder, isDueWithin, type Grant } from './data'

/** Deadlines this close are in the Monday message. */
export const DIGEST_DAYS = 30

/** The most grants listed in each part. Past this it says "…and 4 more". */
export const MAX_LINES = 10

function line(grant: Grant, day: string): string {
  const name = `${slackEscape(grant.funder)}: ${slackEscape(grant.title)}`
  const named = grant.link ? slackLink(grant.link, name) : name
  return `• ${named}${grant.amount ? ` (${slackEscape(grant.amount)})` : ''}. ${deadlineText(grant.deadline, day)}.`
}

function list(grants: Grant[], day: string): string[] {
  const lines = grants.slice(0, MAX_LINES).map((g) => line(g, day))
  if (grants.length > MAX_LINES) lines.push(`…and ${grants.length - MAX_LINES} more`)
  return lines
}

/** One person's Monday message about the grants they follow up, or null if there's nothing to say. */
export function grantsDigest(name: string, theirs: Grant[], day: string): string | null {
  const sorted = [...theirs].sort(grantOrder)
  const due = sorted.filter((g) => isDueWithin(g, DIGEST_DAYS, day))
  const fresh = sorted.filter((g) => g.status === 'new' && !due.includes(g))
  if (due.length === 0 && fresh.length === 0) return null
  const parts = [`Hi ${slackEscape(name)}, here are your grants this week.`]
  if (due.length > 0) parts.push(`*Due in the next ${DIGEST_DAYS} days*`, ...list(due, day))
  if (fresh.length > 0) parts.push(`*New, not looked at yet (${fresh.length})*`, ...list(fresh, day))
  parts.push(appLink('grants', 'Open Fundraising'))
  return parts.join('\n')
}

export const weeklyGrantsDigest: Reminder = {
  name: 'Fundraising: weekly grants digest',
  days: ['Mon'],
  tables: ['grants'],
  messages: ({ members, grants }, today) => {
    const rows = grants as Grant[]
    const messages: SlackMessage[] = []
    for (const member of members) {
      const text = grantsDigest(member.name, rows.filter((g) => g.owner === member.id), today.date)
      if (text) messages.push({ to: member.slack_user_id, text })
    }
    return messages
  },
}
