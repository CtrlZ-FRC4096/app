/**
 * Tasks (#157): general jobs for students that aren't on the BOM or the
 * pit checklist, like "Sort the hardware bins", grouped by subteam.
 *
 * The tasks are in the team database (supabase/migrations/..._tasks.sql),
 * so everyone sees the same board. Student leaders, mentors and admins add,
 * edit, assign, delete and move any task. Students move the tasks assigned
 * to them along (To do → In progress → Done) and change nothing else. The
 * database refuses anything else; the checks here are so the page can say
 * why straight away.
 *
 * A task can also be given to a whole subteam from the Roster, like
 * "Software" (whole_subteam_id): whoever is on it then sees it in My tasks
 * and moves it along, with one status for all of them.
 *
 * Whatever the module's index.ts imports from here (the home page hooks)
 * ends up in the app's main download, so this file only imports from
 * src/core, and from the Roster and Attendance data, which are in the main
 * download already for their own home page tiles. That's why today() and
 * isDay() are small copies of the BOM's.
 */
import { useMemo } from 'react'
import { createTable, fail, type Result, type Row } from '../../core/table'
import { DEMO_PEOPLE } from '../../core/demo'
import { plural } from '../../core/format'
import { membersTable, nameMatches, type Member } from '../../core/members'
import { currentUser, isLeader, useSession, type Role } from '../../core/session'
import { isLive } from '../../core/supabase'
import type { AssignedItem, Notice } from '../../core/registry'
import { findMyPerson, peopleTable, type AttendancePerson } from '../attendance/data'
import { SOFTWARE, subteamMembersTable, subteamsTable, type SubteamMember } from '../roster/data'

/** The subteams, in the board's order. The same names as the pit checklist's PIT_SUBGROUPS, so the team names them the same everywhere. */
export const SUBTEAMS = ['General', 'Mechanical', 'Electrical', 'Software', 'Drive team'] as const
export type Subteam = typeof SUBTEAMS[number]

/** Whether some text is one of the subteams. (SUBTEAMS.includes() won't take a plain string.) */
export function isSubteam(value: string): value is Subteam {
  return (SUBTEAMS as readonly string[]).includes(value)
}

/** The subteam filter's first option: every subteam. */
export const ALL = 'All'

export type TaskStatus = 'todo' | 'in_progress' | 'done'
const STATUSES: TaskStatus[] = ['todo', 'in_progress', 'done']
export const STATUS_NAMES: Record<TaskStatus, string> = { todo: 'To do', in_progress: 'In progress', done: 'Done' }

/** The database allows the same: see the checks on the title and details columns. */
export const TITLE_LIMIT = 120
export const DETAILS_LIMIT = 1000

/** One row of the tasks table. The fields match its columns. */
export interface Task extends Row {
  title: string
  /** Optional: '' when there are none. */
  details: string
  /** Usually one of SUBTEAMS. A plain string, so a task whose subteam is taken off the list still shows. */
  subteam: string
  /** Who it's for: members' ids. Empty means nobody yet. */
  assignee_ids: string[]
  /** A Roster subteam it's given to as a whole, or null. Everyone on it, now or later, has the task too. */
  whole_subteam_id: string | null
  /** Like 2026-11-20, or null for no due date. */
  due_date: string | null
  status: TaskStatus
  /** When it was marked done. The database sets it; empty unless the task is done. */
  done_at: string | null
  /** Who added it. Show their name with useMemberNames(). */
  created_by: string | null
  /** The project it's part of, or null for Other tasks. */
  project_id: string | null
}

/** What a student leader fills in on the Add a task form. */
export interface TaskFields {
  title: string
  details: string
  subteam: string
  assignee_ids: string[]
  /** A Roster subteam's id, or '' or null for none. */
  whole_subteam_id: string | null
  /** '' or null for no due date. */
  due_date: string | null
  /** The project it's part of, or null for none. */
  project_id: string | null
}

/** A subsystem's build stages, in order. Not columns in the table, so one can be added without a migration. */
export const STAGES = ['Design', 'Built', 'Wired', 'Programmed', 'Tested'] as const
export type Stage = typeof STAGES[number]
const STAGE_STATES = ['Not started', 'In progress', 'Done'] as const
export type StageState = typeof STAGE_STATES[number]

/**
 * One row of the task_projects table: a bigger job, like "Intake v2", made
 * of tasks. Its bar shows how many of its tasks are done.
 */
export interface Project extends Row {
  name: string
  /** Optional: '' when there are none. */
  details: string
  /** Like 2027-01-05, or null. For the timeline. */
  start_date: string | null
  /** Like 2027-01-20, or null. */
  due_date: string | null
  /** The BOM system it's about, such as Intake, or null. */
  bom_system_id: string | null
  /** When a leader marked it done; null while it's going. The database sets the time. */
  done_at: string | null
  created_by: string | null
  /** Whether it's a robot subsystem, like the intake. Only those show build stages. */
  is_subsystem: boolean
  /** Each build stage's state, by its name. A stage that isn't here is Not started. */
  stages: Partial<Record<Stage, StageState>>
}

/** What a student leader fills in on the project form. */
export interface ProjectFields {
  name: string
  details: string
  /** '' or null for none. */
  start_date: string | null
  /** '' or null for none. */
  due_date: string | null
  bom_system_id: string | null
  is_subsystem: boolean
}

// ---------------------------------------------------------------------------
// Dates. "Today" is the date on the person's own device, as in the BOM.

/** Today's date where the person is, like 2026-11-19. */
export function today(now: Date = new Date()): string {
  const two = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`
}

/** The day `days` after `day` (before, if it's negative), like 2026-11-21. */
export function dayFrom(day: string, days: number): string {
  // Noon, so changing to or from daylight saving time can't move the day.
  const date = new Date(`${day}T12:00:00`)
  date.setDate(date.getDate() + days)
  return today(date)
}

/** Is this a real day written like 2026-11-20? */
function isDay(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false
  const date = new Date(`${text}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === text
}

/** Late: it isn't done and its due date has passed. Due today isn't late yet. */
export function isLate(task: Pick<Task, 'status' | 'due_date'>, day: string = today()): boolean {
  return task.status !== 'done' && task.due_date !== null && task.due_date < day
}

/** A due date as it's written on the page: "Due today", "Due Nov 20", or nothing with no due date. */
export function dueText(due_date: string | null, day: string = today()): string {
  if (!due_date) return ''
  if (due_date === day) return 'Due today'
  // Noon, so the day is the same in every time zone the team could be in.
  return 'Due ' + new Date(`${due_date}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

/** A project's start date as it's written on the page: "Starts Jan 5", "Started Jan 5", or nothing with none. */
export function startText(start_date: string | null, day: string = today()): string {
  if (!start_date) return ''
  return (start_date > day ? 'Starts ' : 'Started ') + new Date(`${start_date}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

/** The soonest due date first, tasks with no due date last, then oldest first. */
function bySoonestDue(a: Task, b: Task): number {
  const dueA = a.due_date ?? '9999-12-31'
  const dueB = b.due_date ?? '9999-12-31'
  return dueA.localeCompare(dueB) || a.created_at.localeCompare(b.created_at)
}

/** The most recently done first. */
function byNewestDone(a: Task, b: Task): number {
  return (b.done_at ?? '').localeCompare(a.done_at ?? '') || b.created_at.localeCompare(a.created_at)
}

// ---------------------------------------------------------------------------
// Example tasks for demo mode, for made-up people. Due dates are counted from
// the day the page first loads, so there's always one late and one due today.

const DEMO_DAY = today()

function example(n: number, title: string, subteam: Subteam, assignee_ids: string[], dueInDays: number | null, status: TaskStatus, details = '', project_id: string | null = null, whole_subteam_id: string | null = null): Task {
  const due_date = dueInDays === null ? null : dayFrom(DEMO_DAY, dueInDays)
  return {
    id: `00000000-0000-4000-8000-0000000a5${String(n).padStart(3, '0')}`,
    title,
    details,
    subteam,
    assignee_ids,
    whole_subteam_id,
    due_date,
    status,
    // The example tasks that are done were done on their due day.
    done_at: status === 'done' ? `${due_date ?? DEMO_DAY}T20:00:00Z` : null,
    created_at: '2026-11-10T18:00:00Z',
    created_by: DEMO_PEOPLE.casey,
    project_id,
  }
}

const { alex, jordan, casey } = DEMO_PEOPLE

const INTAKE_PROJECT = '00000000-0000-4000-8000-0000000a6001'
const PRACTICE_PROJECT = '00000000-0000-4000-8000-0000000a6002'
const OUTREACH_PROJECT = '00000000-0000-4000-8000-0000000a6003'
/** The BOM's example Intake system (EXAMPLE_SYSTEMS in src/modules/bom/data.ts). */
const DEMO_INTAKE_SYSTEM = '00000000-0000-4000-8000-0000000b0101'

function exampleProject(id: string, name: string, details: string, startInDays: number | null, dueInDays: number | null, bom_system_id: string | null, done = false, stages: Project['stages'] | null = null): Project {
  return {
    id,
    name,
    details,
    start_date: startInDays === null ? null : dayFrom(DEMO_DAY, startInDays),
    due_date: dueInDays === null ? null : dayFrom(DEMO_DAY, dueInDays),
    bom_system_id,
    done_at: done ? `${dayFrom(DEMO_DAY, -3)}T20:00:00Z` : null,
    created_at: '2026-11-10T18:00:00Z',
    created_by: casey,
    is_subsystem: stages !== null,
    stages: stages ?? {},
  }
}

const EXAMPLE_PROJECTS: Project[] = [
  exampleProject(INTAKE_PROJECT, 'Intake v2', 'Wider rollers and new belts, so it picks up from the side too.', -7, 20, DEMO_INTAKE_SYSTEM, false, { Design: 'Done', Built: 'In progress' }),
  exampleProject(PRACTICE_PROJECT, 'Driver practice', 'A plan and field time for the drive team before the first event.', null, 10, null),
  exampleProject(OUTREACH_PROJECT, 'Library robot demo', '', -20, -3, null, true),
]

const EXAMPLE_TASKS: Task[] = [
  example(1, 'Re-crimp the PDH connectors', 'Electrical', [alex], -2, 'in_progress', 'Use the red ferrules in the electrical drawer.'),
  example(2, 'Put the new drill bits away', 'General', [alex], 0, 'todo'),
  example(3, 'Sort the hardware bins', 'General', [alex, jordan], 3, 'todo', 'Bolts by length, then nuts and washers by size.'),
  example(4, 'Update the drive code README', 'Software', [jordan], null, 'todo'),
  example(5, 'Replace the worn intake belts', 'Mechanical', [], 5, 'todo', '', INTAKE_PROJECT),
  example(6, 'Write the driver practice plan', 'Drive team', [casey], 1, 'in_progress', '', PRACTICE_PROJECT),
  example(7, 'Label the spare motor controllers', 'Electrical', [jordan], -4, 'done'),
  example(8, 'Sweep the shop floor', 'General', [alex], -1, 'done'),
  example(9, 'Cut the new side plates', 'Mechanical', [jordan], -2, 'done', 'On the CNC router, from 1/4 in aluminum.', INTAKE_PROJECT),
  example(10, 'Order the wider rollers', 'Mechanical', [casey], 2, 'in_progress', '', INTAKE_PROJECT),
  example(11, 'Assemble the intake', 'Mechanical', [alex, jordan], 14, 'todo', '', INTAKE_PROJECT),
  example(12, 'Book field time at the school', 'Drive team', [], 6, 'todo', '', PRACTICE_PROJECT),
  example(13, 'Pack the demo robot and batteries', 'General', [alex], -3, 'done', '', OUTREACH_PROJECT),
  // For the whole Software subteam on the Roster: Alex and Casey.
  example(14, 'Test the new autonomous routine', 'Software', [], 4, 'todo', 'Run it three times on the practice field and note what goes wrong.', null, SOFTWARE),
]

export const tasksTable = createTable<Task>('tasks', { demo: EXAMPLE_TASKS, sort: bySoonestDue, version: 3 })

/** Open projects soonest due first (none last), then oldest first. */
function byProjectDue(a: Project, b: Project): number {
  return (a.due_date ?? '9999-12-31').localeCompare(b.due_date ?? '9999-12-31') || a.created_at.localeCompare(b.created_at)
}

export const projectsTable = createTable<Project>('task_projects', { demo: EXAMPLE_PROJECTS, sort: byProjectDue, version: 2 })

/** Every project, soonest due first. */
export function useProjects(): Project[] {
  return projectsTable.useRows()
}

/** Every task, soonest due first. */
export function useTasks(): Task[] {
  return tasksTable.useRows()
}

/** The signed-in person's unfinished tasks, soonest due first. For My tasks. */
export function useMyTasks(): Task[] {
  return myTasks(useTasks(), useSession().id, useMySubteamIds())
}

const NO_SUBTEAMS: ReadonlySet<string> = new Set()

/**
 * The Roster subteams someone is on: their attendance row, matched by Slack
 * account, and its subteams. Students can only read their own, so this is
 * mostly for mentors, who can read everyone's.
 */
export function subteamIdsOf(personId: string, people: AttendancePerson[], members: Member[], subteamMembers: SubteamMember[]): ReadonlySet<string> {
  const me = findMyPerson(people, members, personId)
  if (!me) return NO_SUBTEAMS
  return new Set(subteamMembers.filter((row) => row.person_id === me.id).map((row) => row.subteam_id))
}

/** The Roster subteams the signed-in person is on. */
export function useMySubteamIds(): ReadonlySet<string> {
  const id = useSession().id
  const people = peopleTable.useRows()
  const members = membersTable.useRows()
  const subteamMembers = subteamMembersTable.useRows()
  return useMemo(() => subteamIdsOf(id, people, members, subteamMembers), [id, people, members, subteamMembers])
}

function currentSubteamIds(personId: string): ReadonlySet<string> {
  return subteamIdsOf(personId, peopleTable.rows(), membersTable.rows(), subteamMembersTable.rows())
}

/** The Roster's subteams, for the form's Whole subteam list. */
export function useRosterSubteams(): { id: string; name: string }[] {
  return subteamsTable.useRows()
}

/** A function that gives a Roster subteam's name from its id, like "Software". */
export function useWholeSubteamName(): (id: string) => string {
  const subteams = subteamsTable.useRows()
  return useMemo(() => {
    const names = new Map(subteams.map((s) => [s.id, s.name]))
    return (id) => names.get(id) ?? 'A removed subteam'
  }, [subteams])
}

// ---------------------------------------------------------------------------
// Rules

/** Whether a task is for someone: they're on it, or it's for a whole subteam they're on (`subteamIds`). */
export function isForMe(task: Pick<Task, 'assignee_ids' | 'whole_subteam_id'>, personId: string, subteamIds: ReadonlySet<string> = NO_SUBTEAMS): boolean {
  return task.assignee_ids.includes(personId) || (task.whole_subteam_id !== null && subteamIds.has(task.whole_subteam_id))
}

/** One person's unfinished tasks, soonest due first (so late ones come first), no due date last. `subteamIds` are the Roster subteams they're on. */
export function myTasks(tasks: Task[], personId: string, subteamIds: ReadonlySet<string> = NO_SUBTEAMS): Task[] {
  return tasks.filter((task) => task.status !== 'done' && isForMe(task, personId, subteamIds)).sort(bySoonestDue)
}

/** Whether someone adds, edits, assigns and deletes tasks: student leaders, mentors and admins. */
export function canManageTasks(role: Role): boolean {
  return isLeader(role)
}

/** Whether someone may move a task along: the people it's for (by name or by subteam), and student leaders, mentors and admins. */
export function canMoveAlong(task: Pick<Task, 'assignee_ids' | 'whole_subteam_id'>, user: { id: string; role: Role }, subteamIds: ReadonlySet<string> = NO_SUBTEAMS): boolean {
  return canManageTasks(user.role) || isForMe(task, user.id, subteamIds)
}

/** The status after this one, or null when it's done. */
export function nextStatus(status: TaskStatus): TaskStatus | null {
  return STATUSES[STATUSES.indexOf(status) + 1] ?? null
}

/** The status before this one, or null at To do. */
export function previousStatus(status: TaskStatus): TaskStatus | null {
  return STATUSES[STATUSES.indexOf(status) - 1] ?? null
}

/**
 * Why a task can't be saved like this, or null if it can. `members` is the
 * whole team, and `subteams` the Roster's. `already` is who was on the task
 * before an edit: they may stay even if their access has been switched off
 * since.
 */
export function checkTask(fields: TaskFields, members: Member[], already: string[] = [], subteams: { id: string }[] = []): string | null {
  const title = fields.title.trim()
  if (!title) return 'Say what needs doing first.'
  if (title.length > TITLE_LIMIT) return `Keep the task under ${TITLE_LIMIT} characters. Put the rest in Details.`
  if (fields.details.trim().length > DETAILS_LIMIT) return `Keep the details under ${DETAILS_LIMIT} characters.`
  if (!isSubteam(fields.subteam)) return 'Pick a subteam from the list.'
  for (const id of fields.assignee_ids) {
    if (already.includes(id)) continue
    const member = members.find((m) => m.id === id)
    if (!member) return "One of the people isn't on the team any more. Take them off and pick someone else."
    if (!member.active) return `${member.name}'s access is switched off, so they can't be given tasks. Take them off.`
  }
  if (fields.whole_subteam_id && !subteams.some((s) => s.id === fields.whole_subteam_id)) return "That subteam isn't on the Roster any more. Pick another, or none."
  if (fields.due_date && !isDay(fields.due_date)) return 'Pick the due date from the calendar, or leave it empty.'
  return null
}

/** Why a project can't be saved like this, or null if it can. */
export function checkProject(fields: ProjectFields): string | null {
  const name = fields.name.trim()
  if (!name) return 'Give the project a name first.'
  if (name.length > TITLE_LIMIT) return `Keep the name under ${TITLE_LIMIT} characters. Put the rest in Details.`
  if (fields.details.trim().length > DETAILS_LIMIT) return `Keep the details under ${DETAILS_LIMIT} characters.`
  if (fields.start_date && !isDay(fields.start_date)) return 'Pick the start date from the calendar, or leave it empty.'
  if (fields.due_date && !isDay(fields.due_date)) return 'Pick the due date from the calendar, or leave it empty.'
  if (fields.start_date && fields.due_date && fields.start_date > fields.due_date) return 'The start date is after the due date. Change one of them.'
  return null
}

/** Late: not marked done, and its due date has passed. */
export function isProjectLate(project: Pick<Project, 'done_at' | 'due_date'>, day: string = today()): boolean {
  return project.done_at === null && project.due_date !== null && project.due_date < day
}

/** How many of a project's tasks are done, for its bar: all of its tasks, whatever the filters show. */
export function projectProgress(projectId: string, tasks: Task[]): { done: number; total: number } {
  const mine = tasks.filter((task) => task.project_id === projectId)
  return { done: mine.filter((task) => task.status === 'done').length, total: mine.length }
}

export interface ProjectSection {
  project: Project
  /** The tasks to show: open ones soonest due first, then (with Show done) done ones, newest first. */
  tasks: Task[]
  /** For the bar: all of its tasks. */
  done: number
  total: number
}

/**
 * The projects part of the page. `shown` is the tasks the filters keep (the
 * subteam and the search); `all` is every task, for the bars. Projects still
 * going come first, soonest due first; done ones only with Show done,
 * newest first. While filtering, a project with no matching tasks is left
 * out, unless the search matches its own name or details.
 */
export function projectSections(
  projects: Project[], all: Task[], shown: Task[], options: { showDone: boolean; filtering: boolean; search: string },
): ProjectSection[] {
  const going = projects.filter((project) => project.done_at === null).sort(byProjectDue)
  const done = options.showDone
    ? projects.filter((project) => project.done_at !== null).sort((a, b) => (b.done_at ?? '').localeCompare(a.done_at ?? ''))
    : []
  return [...going, ...done].flatMap((project) => {
    const mine = shown.filter((task) => task.project_id === project.id)
    const open = mine.filter((task) => task.status !== 'done').sort(bySoonestDue)
    const finished = options.showDone ? mine.filter((task) => task.status === 'done').sort(byNewestDone) : []
    const tasks = [...open, ...finished]
    const nameMatch = options.search.trim() !== '' && (nameMatches(project.name, options.search) || nameMatches(project.details, options.search))
    if (options.filtering && tasks.length === 0 && !nameMatch) return []
    return [{ project, tasks, ...projectProgress(project.id, all) }]
  })
}

/** What a project's card says at a glance, whatever the filters show. */
export interface ProjectGlance {
  /** How many of its open tasks are late. */
  late: number
  /** How many of its open tasks are for nobody yet. */
  nobody: number
  /** The open task due soonest, or null when none are open. */
  next: Task | null
}

export function projectGlance(projectId: string, tasks: Task[], day: string = today()): ProjectGlance {
  const open = tasks.filter((task) => task.project_id === projectId && task.status !== 'done').sort(bySoonestDue)
  return {
    late: open.filter((task) => isLate(task, day)).length,
    nobody: open.filter((task) => task.assignee_ids.length === 0 && task.whole_subteam_id === null).length,
    next: open[0] ?? null,
  }
}

/** The numbers at the top of Projects: every project still going, added up. Finished projects and Other tasks aren't counted. */
export function projectTotals(projects: Project[], tasks: Task[], day: string = today()): { going: number; lateProjects: number; lateTasks: number; nobody: number } {
  const going = projects.filter((project) => project.done_at === null)
  const glances = going.map((project) => projectGlance(project.id, tasks, day))
  return {
    going: going.length,
    lateProjects: going.filter((project) => isProjectLate(project, day)).length,
    lateTasks: glances.reduce((sum, glance) => sum + glance.late, 0),
    nobody: glances.reduce((sum, glance) => sum + glance.nobody, 0),
  }
}

/** A project's own page: its tasks in a column for each status. Open ones soonest due first, done ones newest first. */
export function projectColumns(projectId: string, tasks: Task[]): { status: TaskStatus; tasks: Task[] }[] {
  const mine = tasks.filter((task) => task.project_id === projectId)
  return STATUSES.map((status) => ({
    status,
    tasks: mine.filter((task) => task.status === status).sort(status === 'done' ? byNewestDone : bySoonestDue),
  }))
}

/** How many days from `a` to `b` (negative if `b` is earlier). */
function daysBetween(a: string, b: string): number {
  // Noon, so changing to or from daylight saving time can't add or lose a day.
  return Math.round((new Date(`${b}T12:00:00`).getTime() - new Date(`${a}T12:00:00`).getTime()) / 86_400_000)
}

/** One project's bar on the timeline. `left` and `width` are percentages of the timeline's width. */
export interface TimelineRow {
  project: Project
  /** The first and last day the bar covers, like 2026-12-10. */
  start: string
  end: string
  left: number
  width: number
  /** No due date: the bar runs to today (or its start) and fades out. */
  open: boolean
  done: number
  total: number
  late: boolean
}

export interface Timeline {
  rows: TimelineRow[]
  /** A label on the 1st of each month in view, like "Jan" (or "Jan 2027" for January). */
  months: { label: string; left: number }[]
  /** Where today's line goes. */
  today: number
  /** Projects with no start or due date, so they have no bar. */
  undated: Project[]
}

/** The timeline is at least four weeks wide, so a short project isn't stretched across the screen. */
export const TIMELINE_MIN_DAYS = 28

/**
 * The projects on a timeline, in the same order as their cards. A bar runs
 * from the start date (or the day the project was added) to the due date.
 * With no due date, it runs to today and is drawn fading out. The view
 * covers every bar and today, with a few days either side.
 */
export function projectTimeline(sections: ProjectSection[], day: string = today()): Timeline {
  const dated = sections.filter(({ project }) => project.start_date || project.due_date)
  const undated = sections.filter(({ project }) => !project.start_date && !project.due_date).map(({ project }) => project)
  const spans = dated.map(({ project, done, total }) => {
    const open = project.due_date === null
    const begin = project.start_date ?? today(new Date(project.created_at))
    const end = project.due_date ?? (begin > day ? begin : day)
    return { project, done, total, open, start: begin > end ? end : begin, end }
  })
  const from = dayFrom([day, ...spans.map((s) => s.start)].sort()[0], -3)
  let to = dayFrom([day, ...spans.map((s) => s.end)].sort().at(-1)!, 3)
  if (daysBetween(from, to) + 1 < TIMELINE_MIN_DAYS) to = dayFrom(from, TIMELINE_MIN_DAYS - 1)
  const length = daysBetween(from, to) + 1
  const at = (d: string) => (daysBetween(from, d) / length) * 100

  const months: Timeline['months'] = []
  for (let first = `${from.slice(0, 8)}01`; first <= to; first = dayFrom(first, 32).slice(0, 8) + '01') {
    if (first <= from) continue
    const date = new Date(`${first}T12:00:00`)
    const label = date.toLocaleDateString('en-US', first.slice(5, 7) === '01' ? { month: 'short', year: 'numeric' } : { month: 'short' })
    months.push({ label, left: at(first) })
  }

  return {
    rows: spans.map((s) => ({
      ...s,
      left: at(s.start),
      width: ((daysBetween(s.start, s.end) + 1) / length) * 100,
      late: isProjectLate(s.project, day),
    })),
    months,
    // The middle of today.
    today: at(day) + 50 / length,
    undated,
  }
}

/** A build stage's state, Not started if it hasn't been set. */
export function stageState(project: Pick<Project, 'stages'>, stage: Stage): StageState {
  return project.stages[stage] ?? 'Not started'
}

/** The tasks in no project (or in one that's gone), for Other tasks. */
export function otherTasks(tasks: Task[], projects: Project[]): Task[] {
  const ids = new Set(projects.map((project) => project.id))
  return tasks.filter((task) => task.project_id === null || !ids.has(task.project_id))
}

/** The tasks whose title, details or people's names contain the search, ignoring capitals. An empty search keeps everything. */
export function findTasks(tasks: Task[], search: string, nameOf: (id: string) => string): Task[] {
  if (!search.trim()) return tasks
  return tasks.filter(
    (task) => nameMatches(task.title, search) || nameMatches(task.details, search) || task.assignee_ids.some((id) => nameMatches(nameOf(id), search)),
  )
}

export interface BoardSection {
  subteam: string
  /** To do and In progress, in the table's order (soonest due first). */
  open: Task[]
  /** Done, the most recently done first. */
  done: Task[]
}

/**
 * The board: one section for each subteam, in order, even empty ones. With
 * `show` set to one subteam, only that section. When showing every subteam,
 * a task whose subteam isn't in SUBTEAMS any more gets a section at the end,
 * so no task ever disappears.
 */
export function boardSections(tasks: Task[], show: string = ALL): BoardSection[] {
  const names: string[] = show === ALL ? [...SUBTEAMS] : [show]
  if (show === ALL) {
    for (const task of tasks) if (!names.includes(task.subteam)) names.push(task.subteam)
  }
  return names.map((subteam) => {
    const mine = tasks.filter((task) => task.subteam === subteam)
    return { subteam, open: mine.filter((task) => task.status !== 'done'), done: mine.filter((task) => task.status === 'done').sort(byNewestDone) }
  })
}

// ---------------------------------------------------------------------------
// Changing tasks. Each checks first, so the page can say what's wrong.

const MISSING = 'That task is no longer in Tasks.'
const findTask = (id: string) => tasksTable.rows().find((task) => task.id === id)

/** Null for a student leader, mentor or admin; otherwise who to ask, like "Ask a student leader or mentor to add tasks." */
function leaderProblem(what: string): string | null {
  const user = currentUser()
  return user && canManageTasks(user.role) ? null : `Ask a student leader or mentor to ${what}.`
}

/** Trims the text, lists each person once, and saves an empty due date or project as none. */
function tidy(fields: TaskFields): TaskFields {
  return {
    title: fields.title.trim(),
    details: fields.details.trim(),
    subteam: fields.subteam,
    assignee_ids: [...new Set(fields.assignee_ids)],
    whole_subteam_id: fields.whole_subteam_id || null,
    due_date: fields.due_date || null,
    project_id: fields.project_id || null,
  }
}

/** Why a task can't go in this project, or null if it can. */
function projectProblem(projectId: string | null | undefined): string | null {
  if (!projectId) return null
  return projectsTable.rows().some((project) => project.id === projectId) ? null : 'That project is no longer in Tasks. Pick another, or none.'
}

/** Add a task, at To do. Student leaders, mentors and admins only. */
export async function addTask(fields: TaskFields): Promise<Result<Task>> {
  const problem = leaderProblem('add tasks') ?? checkTask(fields, membersTable.rows(), [], subteamsTable.rows()) ?? projectProblem(fields.project_id)
  if (problem) return fail(problem)
  return tasksTable.insert({ ...tidy(fields), status: 'todo', done_at: null })
}

/** Change a task's title, details, subteam, people, whole subteam or due date. Its status stays. Student leaders, mentors and admins only. */
export async function editTask(id: string, fields: TaskFields): Promise<Result<Task>> {
  const notLeader = leaderProblem('edit tasks')
  if (notLeader) return fail(notLeader)
  const task = findTask(id)
  if (!task) return fail(MISSING)
  const problem = checkTask(fields, membersTable.rows(), task.assignee_ids, subteamsTable.rows()) ?? (fields.project_id === task.project_id ? null : projectProblem(fields.project_id))
  if (problem) return fail(problem)
  return tasksTable.update(id, tidy(fields))
}

/** Delete a task. Student leaders, mentors and admins only. */
export async function removeTask(id: string): Promise<Result> {
  const problem = leaderProblem('delete tasks')
  if (problem) return fail(problem)
  if (!findTask(id)) return fail(MISSING)
  return tasksTable.remove(id)
}

/** Why the signed-in person can't move this task, or null if they can. */
function moveProblem(task: Task | undefined): string | null {
  if (!task) return MISSING
  const user = currentUser()
  if (!user) return 'Sign in first.'
  if (!canMoveAlong(task, user, currentSubteamIds(user.id))) return 'Only the people this task is for can move it along. Ask a student leader or mentor if it should be yours.'
  return null
}

function setStatus(id: string, status: TaskStatus): Promise<Result<Task>> {
  // The database sets done_at to its own time; this is for demo mode.
  return tasksTable.update(id, { status, done_at: status === 'done' ? new Date().toISOString() : null })
}

/** Move a task one step along: To do → In progress → Done. */
export async function moveAlong(id: string): Promise<Result<Task>> {
  const task = findTask(id)
  const problem = moveProblem(task)
  if (problem || !task) return fail(problem ?? MISSING)
  const next = nextStatus(task.status)
  if (!next) return fail(`“${task.title}” is already done.`)
  return setStatus(id, next)
}

/** Move a task one step back, to undo a mis-tap: Done → In progress → To do. */
export async function moveBack(id: string): Promise<Result<Task>> {
  const task = findTask(id)
  const problem = moveProblem(task)
  if (problem || !task) return fail(problem ?? MISSING)
  const previous = previousStatus(task.status)
  if (!previous) return fail(`“${task.title}” hasn't been started yet.`)
  return setStatus(id, previous)
}

/**
 * Undo marking a task done: back to In progress, the step before Done. If
 * someone else has moved it back already, it stays where they put it.
 */
export async function undoDone(id: string): Promise<Result<Task>> {
  const task = findTask(id)
  if (task && task.status !== 'done') return fail(`“${task.title}” isn't marked done any more, so there's nothing to undo.`)
  return moveBack(id)
}

// ---------------------------------------------------------------------------
// Changing projects. Student leaders, mentors and admins only.

const PROJECT_MISSING = 'That project is no longer in Tasks.'
const findProject = (id: string) => projectsTable.rows().find((project) => project.id === id)

function tidyProject(fields: ProjectFields): ProjectFields {
  return {
    name: fields.name.trim(),
    details: fields.details.trim(),
    start_date: fields.start_date || null,
    due_date: fields.due_date || null,
    bom_system_id: fields.bom_system_id || null,
    is_subsystem: fields.is_subsystem,
  }
}

export async function addProject(fields: ProjectFields): Promise<Result<Project>> {
  const problem = leaderProblem('add projects') ?? checkProject(fields)
  if (problem) return fail(problem)
  return projectsTable.insert({ ...tidyProject(fields), done_at: null, stages: {} })
}

export async function editProject(id: string, fields: ProjectFields): Promise<Result<Project>> {
  const problem = leaderProblem('edit projects') ?? (findProject(id) ? null : PROJECT_MISSING) ?? checkProject(fields)
  if (problem) return fail(problem)
  return projectsTable.update(id, tidyProject(fields))
}

/** Mark a project done, or (with `done` false) going again. Its tasks stay as they are. */
export async function markProjectDone(id: string, done = true): Promise<Result<Project>> {
  const problem = leaderProblem(done ? 'mark projects done' : 'reopen projects') ?? (findProject(id) ? null : PROJECT_MISSING)
  if (problem) return fail(problem)
  // The database keeps its own time; this is for demo mode.
  return projectsTable.update(id, { done_at: done ? new Date().toISOString() : null })
}

/** Move one of a subsystem's build stages along: Not started → In progress → Done → Not started. */
export async function changeStage(id: string, stage: Stage): Promise<Result<Project>> {
  const project = findProject(id)
  const problem = leaderProblem('update build stages')
  if (problem || !project) return fail(problem ?? PROJECT_MISSING)
  if (!project.is_subsystem) return fail(`“${project.name}” isn't a robot subsystem. Edit the project to change that.`)
  const next = STAGE_STATES[(STAGE_STATES.indexOf(stageState(project, stage)) + 1) % STAGE_STATES.length]
  return projectsTable.update(id, { stages: { ...project.stages, [stage]: next } })
}

/** Delete a project. Its tasks stay, under Other tasks. */
export async function removeProject(id: string): Promise<Result> {
  const problem = leaderProblem('delete projects') ?? (findProject(id) ? null : PROJECT_MISSING)
  if (problem) return fail(problem)
  const result = await projectsTable.remove(id)
  // The database moves the tasks itself. In demo mode there's no database, so do it here.
  if (result.ok && !isLive) {
    for (const task of tasksTable.rows().filter((t) => t.project_id === id)) await tasksTable.update(task.id, { project_id: null })
  }
  return result
}

// ---------------------------------------------------------------------------
// The home page

/**
 * The home page tile: "3 tasks for you · 1 due today", in the warning colour
 * if any are late. With none of your own, student leaders, mentors and admins
 * see how many tasks are open on the board.
 */
export function taskSummary(tasks: Task[], me: { id: string; role: Role; subteamIds?: ReadonlySet<string> }, day: string = today()): Notice {
  const mine = myTasks(tasks, me.id, me.subteamIds)
  if (mine.length > 0) {
    const dueToday = mine.filter((task) => task.due_date === day).length
    const late = mine.some((task) => isLate(task, day))
    return { tone: late ? 'warn' : 'info', text: plural(mine.length, 'task', 'tasks') + ' for you' + (dueToday > 0 ? ` · ${dueToday} due today` : '') }
  }
  if (!canManageTasks(me.role)) return { tone: 'plain', text: 'Nothing assigned to you' }
  const open = tasks.filter((task) => task.status !== 'done').length
  return { tone: 'plain', text: open > 0 ? plural(open, 'open task', 'open tasks') : 'No open tasks' }
}

export function useTaskSummary(role: Role): Notice {
  return taskSummary(useTasks(), { id: useSession().id, role, subteamIds: useMySubteamIds() })
}

/** "Needs attention" on the home page: your own late tasks, as one line. */
export function taskNotices(tasks: Task[], personId: string, day: string = today(), subteamIds: ReadonlySet<string> = NO_SUBTEAMS): Notice[] {
  const late = myTasks(tasks, personId, subteamIds).filter((task) => isLate(task, day))
  if (late.length === 0) return []
  if (late.length === 1) return [{ tone: 'warn', text: `Late: ${late[0].title}`, path: ['task', late[0].id] }]
  return [{ tone: 'warn', text: `${late.length} of your tasks are late`, path: ['mine'] }]
}

export function useTaskAttention(): Notice[] {
  return taskNotices(useTasks(), useSession().id, undefined, useMySubteamIds())
}

/** How many of your tasks "Assigned to you" on the home page lists before "N more in Tasks". */
export const HOME_TASKS = 5

/**
 * "Assigned to you" on the home page: your unfinished tasks, soonest due
 * first (so late ones come first), like "Sweep the shop · Late · Due Nov 15".
 * After the first few, one line says how many more there are.
 */
export function assignedTasks(tasks: Task[], personId: string, day: string = today(), subteamIds: ReadonlySet<string> = NO_SUBTEAMS): AssignedItem[] {
  const mine = myTasks(tasks, personId, subteamIds)
  const items: AssignedItem[] = mine.slice(0, HOME_TASKS).map((task) => {
    const late = isLate(task, day)
    const note = [late && 'Late', task.status === 'in_progress' && STATUS_NAMES.in_progress, dueText(task.due_date, day)]
      .filter(Boolean).join(' · ')
    return { id: task.id, tone: late ? 'warn' : 'plain', text: task.title, path: ['task', task.id], ...(note && { note }) }
  })
  const more = mine.length - HOME_TASKS
  if (more > 0) items.push({ id: 'more', tone: 'plain', text: `${more} more in Tasks`, path: ['mine'] })
  return items
}

export function useAssignedTasks(): AssignedItem[] {
  return assignedTasks(useTasks(), useSession().id, undefined, useMySubteamIds())
}
