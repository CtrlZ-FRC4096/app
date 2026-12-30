/**
 * The Task board's Slack reminder: the afternoon before a task is due, each
 * person it's for gets one message listing their tasks due tomorrow.
 *
 *   - It's for the same people who see the task under My tasks: the ones
 *     it's given to, and everyone on its whole subteam.
 *   - Done tasks, and tasks with no due date, are left out. Late tasks
 *     aren't repeated every day: the home page shows those.
 *   - People can turn theirs off on the Notifications page (DUE_REMINDER,
 *     listed in index.ts).
 *
 * It goes out because it's listed in src/modules/reminders.ts.
 */
import { plural } from '../../core/format'
import { isOn, type NotificationSetting } from '../../core/notifications'
import type { NotificationKind } from '../../core/registry'
import { EVERY_DAY, type Reminder } from '../../core/reminders'
import { appLink, slackEscape } from '../../core/slack'
import type { AttendancePerson } from '../attendance/data'
import type { SubteamMember } from '../roster/data'
import { dayFrom, myTasks, subteamIdsOf, type Project, type Task } from './data'

/** The switch on the Notifications page. */
export const DUE_REMINDER: NotificationKind = {
  key: 'tasks.due_reminder',
  name: 'Tasks due tomorrow',
  description: 'A Slack message the afternoon before a task of yours is due.',
  on: true,
}

/** The most tasks listed in one message. Past this it says "…and 4 more". */
export const MAX_LINES = 10

/** One person's message about their tasks due tomorrow. */
export function dueTomorrowMessage(name: string, due: Task[], projects: Project[]): string {
  const projectName = (task: Task) => projects.find((p) => p.id === task.project_id)?.name
  const lines = due.slice(0, MAX_LINES).map((task) => {
    const project = projectName(task)
    return `• ${slackEscape(task.title)}${project ? ` (${slackEscape(project)})` : ''}`
  })
  if (due.length > MAX_LINES) lines.push(`…and ${due.length - MAX_LINES} more`)
  return [
    `Hi ${slackEscape(name.trim().split(/\s+/)[0])}, you have ${plural(due.length, 'task', 'tasks')} due tomorrow:`,
    ...lines,
    `Already finished? Mark it done so everyone knows. ${appLink('tasks', 'Open the Task board')}`,
    `_To stop these messages, turn off "${DUE_REMINDER.name}" on the ${appLink('notifications', 'Notifications page')}._`,
  ].join('\n')
}

export const taskDueReminder: Reminder = {
  name: 'Task board: due tomorrow',
  days: EVERY_DAY,
  tables: ['tasks', 'task_projects', 'attendance_people', 'roster_subteam_members', 'notification_settings'],
  messages: (tables, today) => {
    const { members } = tables
    const tomorrow = dayFrom(today.date, 1)
    const due = (tables.tasks as Task[]).filter((task) => task.due_date === tomorrow)
    const settings = tables.notification_settings as NotificationSetting[]
    return members.flatMap((member) => {
      if (!isOn(settings.filter((s) => s.member_id === member.id), DUE_REMINDER)) return []
      const subteams = subteamIdsOf(member.id, tables.attendance_people as AttendancePerson[], members, tables.roster_subteam_members as SubteamMember[])
      const theirs = myTasks(due, member.id, subteams)
      return theirs.length > 0 ? [{ to: member.slack_user_id, text: dueTomorrowMessage(member.name, theirs, tables.task_projects as Project[]) }] : []
    })
  },
}
