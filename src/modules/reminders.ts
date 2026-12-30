/**
 * The Slack reminders that are switched on. Each goes out by itself on its
 * days, in the afternoon (see .github/workflows/slack-reminders.yml for the
 * time). How they work: src/core/reminders.ts.
 *
 * To switch one on, import it and add it to the list. Like registering a
 * module, this needs a mentor's approval: it messages real people.
 */
import type { Reminder } from '../core/reminders'
import { dailyStageReminder, weeklyMentorSummary } from './bom/reminders'
import { eventReminder } from './calendar/reminders'
import { weeklyGrantsDigest } from './grants/reminders'
import { taskDueReminder } from './tasks/reminders'

export const REMINDERS: Reminder[] = [
  // For example, after `import { weeklyNotesThanks } from './example/reminders'`:
  // weeklyNotesThanks,

  // BOM (#22): each person's open stages on school days, and a weekly
  // summary of what's late and unassigned for mentors.
  dailyStageReminder,
  weeklyMentorSummary,

  // Grants: each person's grants with close deadlines or still new, Mondays.
  weeklyGrantsDigest,

  // Task board: each person's tasks due tomorrow, every day there are any.
  taskDueReminder,

  // Calendar: the day before an event, to everyone signed up for it in the app.
  eventReminder,
]
