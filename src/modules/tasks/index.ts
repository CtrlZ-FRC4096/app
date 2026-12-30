// Tells the app about this module. It's listed in src/modules/index.ts.
import type { ModuleDefinition } from '../../core/registry'
import { useAssignedTasks, useTaskAttention, useTaskSummary } from './data'
import { DUE_REMINDER } from './reminders'

export const tasks: ModuleDefinition = {
  id: 'tasks',
  name: 'Task board',
  purpose: 'Jobs for each subteam: move yours along, and see who is doing what.',
  group: 'team',
  load: () => import('./TasksPage'),
  useSummary: useTaskSummary,
  useAttention: useTaskAttention,
  useAssigned: useAssignedTasks,
  // Sent by the database (..._task_assigned_notifications.sql), which uses the same key and default.
  notifications: [
    { key: 'tasks.assigned', name: 'Tasks given to me', description: 'When a student leader or mentor gives you a task.', on: true },
    // Sent in Slack by reminders.ts.
    DUE_REMINDER,
  ],
}
