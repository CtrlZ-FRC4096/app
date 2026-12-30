/**
 * The Calendar's Slack reminder: the afternoon before an event, each person
 * signed up for it in the app gets one message with when and where it is,
 * and the roles they took.
 *
 *   - Only events that take sign-ups in the app, on the day they start.
 *     Regular shop days have the attendance poll instead.
 *   - The events come from Google Calendar at the time it's sent, so a
 *     moved or cancelled event is right (`calendar: true` below).
 *   - People can turn theirs off on the Notifications page (EVENT_REMINDER,
 *     listed in index.ts).
 *
 * It goes out because it's listed in src/modules/reminders.ts.
 */
import type { CalendarEvent } from '../../core/calendar'
import { isOn, type NotificationSetting } from '../../core/notifications'
import type { NotificationKind } from '../../core/registry'
import { EVERY_DAY, type Reminder } from '../../core/reminders'
import { appLink, slackEscape } from '../../core/slack'
import { addDays, firstDay, jobText, signUpsFor, timeOfDay, type Job, type SignUp } from './data'

/** The switch on the Notifications page. */
export const EVENT_REMINDER: NotificationKind = {
  key: 'calendar.event_reminder',
  name: "Events I'm signed up for",
  description: 'A Slack message the afternoon before an event you signed up for in the app.',
  on: true,
}

/** The most events listed in one message. Past this it says "…and 2 more". */
export const MAX_EVENTS = 5
/** Google's places can be a whole address: longer than this is cut, so messages stay short. */
const MAX_PLACE = 100

/** An event someone signed up for, and the roles they took (none if they signed up for the event as a whole). */
export interface Going {
  event: CalendarEvent
  jobs: Job[]
}

function eventLines({ event, jobs }: Going): string[] {
  const place = event.location && event.location.length > MAX_PLACE ? `${event.location.slice(0, MAX_PLACE)}…` : event.location
  const lines = [`• ${appLink(`calendar/event/${event.id}`, event.title)}: ${timeOfDay(event)}${place ? `, ${slackEscape(place)}` : ''}`]
  if (jobs.length > 0) lines.push(`   Your ${jobs.length === 1 ? 'role' : 'roles'}: ${jobs.map((job) => slackEscape(jobText(job))).join('; ')}`)
  return lines
}

/** One person's message about the events they're signed up for tomorrow. */
export function eventsTomorrowMessage(name: string, going: Going[]): string {
  const lines = going.slice(0, MAX_EVENTS).flatMap(eventLines)
  if (going.length > MAX_EVENTS) lines.push(`…and ${going.length - MAX_EVENTS} more`)
  return [
    `Hi ${slackEscape(name.trim().split(/\s+/)[0])}, you're signed up for this tomorrow:`,
    ...lines,
    "Can't make it? Open the event and take your name off, so someone else can fill in.",
    `_To stop these messages, turn off "${EVENT_REMINDER.name}" on the ${appLink('notifications', 'Notifications page')}._`,
  ].join('\n')
}

export const eventReminder: Reminder = {
  name: 'Calendar: signed up for tomorrow',
  days: EVERY_DAY,
  tables: ['calendar_signups', 'calendar_jobs', 'notification_settings'],
  calendar: true,
  messages: (tables, today) => {
    const tomorrow = (tables.calendar_events as CalendarEvent[]).filter((event) => event.signUps && firstDay(event) === addDays(today.date, 1))
    const signUps = tables.calendar_signups as SignUp[]
    const jobs = tables.calendar_jobs as Job[]
    const settings = tables.notification_settings as NotificationSetting[]
    return tables.members.flatMap((member) => {
      if (!isOn(settings.filter((s) => s.member_id === member.id), EVENT_REMINDER)) return []
      const going = tomorrow.flatMap((event): Going[] => {
        const theirs = signUpsFor(signUps, event).filter((s) => s.created_by === member.id)
        return theirs.length > 0 ? [{ event, jobs: jobs.filter((job) => theirs.some((s) => s.job_id === job.id)) }] : []
      })
      return going.length > 0 ? [{ to: member.slack_user_id, text: eventsTomorrowMessage(member.name, going) }] : []
    })
  },
}
