// Tests for the Slack reminder about tasks due tomorrow (reminders.ts).
import { describe, expect, it } from 'vitest'
import type { Member } from '../../core/members'
import { APP_ADDRESS } from '../../core/slack'
import type { Task } from './data'
import { DUE_REMINDER, MAX_LINES, dueTomorrowMessage, taskDueReminder } from './reminders'

const alex: Member = { id: 'alex', slack_user_id: 'U0DEMO0001', name: 'Alex Rivera', avatar_url: null, role: 'student', active: true, created_at: '' }
const jordan: Member = { ...alex, id: 'jordan', slack_user_id: 'U0DEMO0002', name: 'Jordan Kim' }
// The last day of a month, so tomorrow is in the next one.
const today = { date: '2027-01-31', day: 'Sun' as const }
const task = (id: string, more: Partial<Task> = {}): Task => ({
  id, title: `Task ${id}`, details: '', subteam: 'General', assignee_ids: ['alex'], whole_subteam_id: null, due_date: '2027-02-01', status: 'todo',
  done_at: null, created_by: null, project_id: null, created_at: '2027-01-01T00:00:00Z', ...more,
})
const tables = {
  members: [alex, jordan],
  task_projects: [{ id: 'intake', name: 'Intake v2' }],
  attendance_people: [{ id: 'person-jordan', slack_user_id: 'U0DEMO0002' }],
  roster_subteam_members: [{ person_id: 'person-jordan', subteam_id: 'software' }],
  notification_settings: [] as unknown[],
}
const send = (tasks: Task[], more = {}) => taskDueReminder.messages({ ...tables, tasks, ...more }, today)

describe('the reminder about tasks due tomorrow', () => {
  it('says what is due, with its project and links', () => {
    expect(send([task('1', { title: 'Cut <2> plates', project_id: 'intake' }), task('2')])).toEqual([{
      to: 'U0DEMO0001',
      text: [
        'Hi Alex, you have 2 tasks due tomorrow:',
        '• Cut &lt;2&gt; plates (Intake v2)',
        '• Task 2',
        `Already finished? Mark it done so everyone knows. <${APP_ADDRESS}#/tasks|Open the Task board>`,
        `_To stop these messages, turn off "Tasks due tomorrow" on the <${APP_ADDRESS}#/notifications|Notifications page>._`,
      ].join('\n'),
    }])
  })

  it('leaves out tasks that are done, not due tomorrow, or for nobody', () => {
    for (const more of [{ status: 'done' as const }, { due_date: today.date }, { due_date: '2027-02-02' }, { due_date: '2027-01-30' }, { due_date: null }, { assignee_ids: [] }]) {
      expect(send([task('1', more)]), JSON.stringify(more)).toEqual([])
    }
  })

  it('goes to everyone on a whole subteam, once each', () => {
    const messages = send([task('1', { assignee_ids: ['jordan'], whole_subteam_id: 'software' })])
    expect(messages.map((m) => m.to)).toEqual(['U0DEMO0002'])
  })

  it("doesn't go to someone who turned it off", () => {
    const notification_settings = [{ member_id: 'alex', key: DUE_REMINDER.key, enabled: false }]
    const messages = send([task('1', { assignee_ids: ['alex', 'jordan'] })], { notification_settings })
    expect(messages.map((m) => m.to)).toEqual(['U0DEMO0002'])
  })

  it('stays short with a long list', () => {
    const text = dueTomorrowMessage('Alex', Array.from({ length: MAX_LINES + 4 }, (_, i) => task(String(i))), [])
    expect(text).toContain('…and 4 more')
  })
})
