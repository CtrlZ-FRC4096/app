/**
 * Every module in the app.
 *
 * The top bar sorts them into menus by the `group` each one names in its
 * index.ts (see GROUPS in src/core/registry.ts), and the home page uses the
 * same groups. Inside a group, modules appear in the order of this list.
 *
 * To add a module: make a folder next to these, export a ModuleDefinition
 * from its index.ts, and add it to this list. That's all. The home page and
 * the navigation build themselves from this list.
 * Step by step: docs/adding-a-module.md
 */
import type { ModuleDefinition } from '../core/registry'
import { inventory } from './inventory'
import { bom } from './bom'
import { purchasing } from './purchasing'
import { cnc } from './cnc'
import { printing } from './printing'
import { progress } from './progress'
import { prescouting } from './prescouting'
import { scouting } from './scouting'
import { matchSim } from './match-sim'
import { batteries } from './batteries'
import { robotLogs } from './robot-logs'
import { status } from './status'
import { calendar } from './calendar'
import { tasks } from './tasks'
import { attendance, teamAttendance } from './attendance'
import { members } from './members'
import { roster } from './roster'
import { grants } from './grants'
import { teamTraining, training } from './training'
import { feedback } from './feedback'
import { leaderboard } from './leaderboard'
import { example } from './example'

export const modules: ModuleDefinition[] = [inventory, bom, purchasing, cnc, printing, progress, prescouting, scouting, matchSim, batteries, robotLogs, status, calendar, tasks, attendance, teamAttendance, members, roster, grants, training, teamTraining, feedback, leaderboard, example]
