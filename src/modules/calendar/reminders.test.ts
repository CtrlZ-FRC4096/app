// Tests for the Slack reminder about events people signed up for (reminders.ts).
import { describe, expect, it } from 'vitest'
import type { CalendarEvent } from '../../core/calendar'
import type { Member } from '../../core/members'
import { APP_ADDRESS } from '../../core/slack'
import { EVENT_REMINDER, MAX_EVENTS, eventReminder, eventsTomorrowMessage } from './reminders'

const alex: Member = { id: 'alex', slack_user_id: 'U0DEMO0001', name: 'Alex Rivera', avatar_url: null, role: 'student', active: true, created_at: '' }
const jordan: Member = { ...alex, id: 'jordan', slack_user_id: 'U0DEMO0002', name: 'Jordan Kim' }
const today = { date: '2027-01-15', day: 'Fri' as const }
const event = (more: Partial<CalendarEvent> = {}): CalendarEvent => ({
  id: 'fll', title: 'FLL qualifier', start: '2027-01-16T08:00:00-06:00', end: '2027-01-16T16:00:00-06:00', allDay: false,
  location: 'Example School', description: null, url: null, fromApp: true, addedBy: null, signUps: true, ...more,
})
const signUp = (created_by: string, job_id: string | null = null, event_id = 'fll') => ({ created_by, job_id, event_id })
const tables = {
  members: [alex, jordan],
  calendar_signups: [signUp('alex', 'setup'), signUp('alex', 'food')] as unknown[],
  calendar_jobs: [{ id: 'setup', event_id: 'fll', name: 'Setup', shift: '' }, { id: 'food', event_id: 'fll', name: 'Concessions', shift: '9 AM – 1 PM' }],
  notification_settings: [] as unknown[],
}
const send = (events: CalendarEvent[], more = {}) => eventReminder.messages({ ...tables, calendar_events: events, ...more }, today)

describe('the reminder about events tomorrow', () => {
  it('says when and where it is, and the roles they took, in one message', () => {
    expect(send([event()])).toEqual([{
      to: 'U0DEMO0001',
      text: [
        "Hi Alex, you're signed up for this tomorrow:",
        `• <${APP_ADDRESS}#/calendar/event/fll|FLL qualifier>: 8 AM – 4 PM, Example School`,
        '   Your roles: Setup; Concessions, 9 AM – 1 PM',
        "Can't make it? Open the event and take your name off, so someone else can fill in.",
        `_To stop these messages, turn off "Events I'm signed up for" on the <${APP_ADDRESS}#/notifications|Notifications page>._`,
      ].join('\n'),
    }])
  })

  it('is only for events starting tomorrow in Chicago that take sign-ups in the app', () => {
    const cases: [string, Partial<CalendarEvent>, number][] = [
      ['late tomorrow, already the day after in UTC', { start: '2027-01-17T05:00:00Z', end: '2027-01-17T05:30:00Z' }, 1],
      ['all day tomorrow', { allDay: true, start: '2027-01-16', end: '2027-01-17' }, 1],
      ['tonight, already tomorrow in UTC', { start: '2027-01-16T01:00:00Z', end: '2027-01-16T03:00:00Z' }, 0],
      ['the day after', { start: '2027-01-17T08:00:00-06:00', end: '2027-01-17T09:00:00-06:00' }, 0],
      ['started today', { allDay: true, start: '2027-01-15', end: '2027-01-17' }, 0],
      ['sign-ups turned off', { signUps: false }, 0],
      ['an event nobody signed up for', { id: 'other' }, 0],
    ]
    for (const [name, more, count] of cases) expect(send([event(more)]), name).toHaveLength(count)
  })

  it("doesn't go to someone who turned it off", () => {
    const messages = send([event()], {
      calendar_signups: [signUp('alex'), signUp('jordan')],
      notification_settings: [{ member_id: 'alex', key: EVENT_REMINDER.key, enabled: false }],
    })
    expect(messages.map((m) => m.to)).toEqual(['U0DEMO0002'])
    expect(messages[0].text).not.toContain('Your role')
  })

  it('stays short with many events', () => {
    const text = eventsTomorrowMessage('Alex', Array.from({ length: MAX_EVENTS + 2 }, () => ({ event: event({ location: 'x'.repeat(300) }), jobs: [] })))
    expect(text).toContain('…and 2 more')
    expect(text.length).toBeLessThan(2000)
  })
})
