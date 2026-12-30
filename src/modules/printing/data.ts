/**
 * 3D printing module data: the print board, a queue for the team's one 3D
 * printer.
 *
 * A job is something to print: how many, and the filament and settings to
 * use. It's either a part in the BOM, or something that isn't, like a jig or
 * a pit tool, which has its own name, file link and due date. It goes Ready to print → Printing → Printed. When a print comes off
 * the printer, someone says how many came out good and how many failed. Good
 * ones count through the part's 3D printer stage in the BOM; if more are
 * still needed, the job goes back to Ready to print.
 *
 * A BOM part needs a 3D printer stage before it can be added. That stage's
 * due date also decides the order of the queue, so there's one date to set.
 *
 * The table is made by supabase/migrations/..._printing_jobs.sql, which also
 * has who can do what: students run all of it.
 */
import { DEMO_PEOPLE } from '../../core/demo'
import type { Notice } from '../../core/registry'
import { isLeader, type Role } from '../../core/roles'
import { currentUser } from '../../core/session'
import { isLive } from '../../core/supabase'
import { createTable, fail, type Fields, type Result, type Row } from '../../core/table'
import { countMade, isOverdue, partsTable, stepsTable, systemsTable, today as todaysDate, type BomSystem, type Part, type Step } from '../bom/data'

export type PrintStatus = 'ready' | 'printing' | 'printed'

/** One row of printing_jobs. */
export interface PrintJob extends Row {
  /** The part in the BOM, or null for something that isn't in it. */
  part_id: string | null
  /** What it is, when it isn't in the BOM, like "Drill jig". Null for a BOM part, like the next two. */
  name: string | null
  /** Where its file is. Always an https:// link. */
  link: string | null
  /** When it's needed, like "2026-11-20". */
  due_date: string | null
  /** How many good ones are wanted. */
  quantity: number
  /** How many good ones are made so far. */
  printed: number
  /** How many have failed. */
  failed: number
  status: PrintStatus
  /** Like "PETG, black". */
  filament: string
  /** Like "4 walls, 40% infill, supports". */
  settings: string | null
  /** What went wrong the last time one failed. */
  problem: string | null
  /** When the status last changed, and who changed it. The database fills these in. */
  status_at: string
  status_by: string | null
  created_by: string | null
}

// The example Pivot spacer in the BOM, which has a 3D printer stage.
const PIVOT_SPACER = '00000000-0000-4000-8000-0000000b1003'

const IN_BOM = { name: null, link: null, due_date: null }

const EXAMPLE_JOBS: PrintJob[] = [
  {
    id: '00000000-0000-4000-8000-0000000d0001', part_id: PIVOT_SPACER, ...IN_BOM, quantity: 4, printed: 4, failed: 1, status: 'printed',
    filament: 'PETG, black', settings: '4 walls, 40% infill, no supports', problem: 'Came off the bed. A brim fixed it.',
    status_at: '2026-10-29T23:20:00Z', status_by: DEMO_PEOPLE.jordan, created_at: '2026-10-28T22:00:00Z', created_by: DEMO_PEOPLE.casey,
  },
  {
    id: '00000000-0000-4000-8000-0000000d0002', part_id: PIVOT_SPACER, ...IN_BOM, quantity: 2, printed: 0, failed: 0, status: 'ready',
    filament: 'PETG, black', settings: '4 walls, 40% infill, brim. Spares for competition.', problem: null,
    status_at: '2026-10-30T22:10:00Z', status_by: DEMO_PEOPLE.alex, created_at: '2026-10-30T22:10:00Z', created_by: DEMO_PEOPLE.alex,
  },
  {
    id: '00000000-0000-4000-8000-0000000d0003', part_id: null, name: 'Drill jig for tube ends', link: 'https://example.com/files/drill-jig', due_date: null,
    quantity: 1, printed: 0, failed: 0, status: 'ready',
    filament: 'PLA, any color', settings: '3 walls, 20% infill', problem: null,
    status_at: '2026-10-31T15:00:00Z', status_by: DEMO_PEOPLE.casey, created_at: '2026-10-31T15:00:00Z', created_by: DEMO_PEOPLE.casey,
  },
]

// Version 2: jobs that aren't in the BOM, with a name, file link and due date.
export const jobsTable = createTable<PrintJob>('printing_jobs', { demo: EXAMPLE_JOBS, version: 2 })

/** The filaments suggested while typing. Anything else can be typed too. */
export const FILAMENTS = ['PLA', 'PETG', 'ABS', 'ASA', 'TPU', 'Nylon', 'Polycarbonate']

// The database has the same limits.
export const NAME_LIMIT = 100
export const LINK_LIMIT = 2000
export const FILAMENT_LIMIT = 100
export const SETTINGS_LIMIT = 500
export const PROBLEM_LIMIT = 300

const text = (value: string) => value.trim() || null

/** How many good ones a job still needs. */
export const leftToPrint = (job: PrintJob) => job.quantity - job.printed

// ---------------------------------------------------------------------------
// The board.

/** A job, and for a BOM part: the part, its system, and its 3D printer stage. */
export interface BoardJob {
  job: PrintJob
  part?: Part
  system?: BomSystem
  step?: Step
}

/** What to call a job: the BOM part's name, or its own. */
export const jobName = ({ job, part }: BoardJob) => job.name ?? part?.name ?? 'A deleted part'

/** When a job is needed: the due date on the part's 3D printer stage in the BOM, or its own. */
export const jobDue = ({ job, step }: BoardJob) => (job.part_id ? (step?.due_date ?? null) : job.due_date)

/** Late: its due date has passed and it isn't done. Due today isn't late yet. */
export function isLate(item: BoardJob, day: string = todaysDate()): boolean {
  if (item.job.part_id) return !!item.step && isOverdue(item.step, day)
  return item.job.status !== 'printed' && item.job.due_date !== null && item.job.due_date < day
}

export interface PrintBoard {
  /** On the printer now. More than one, when several parts are printed together. */
  printing: BoardJob[]
  /** Waiting, in the order to print them: soonest due first, then whichever was added first. */
  queue: BoardJob[]
  /** Printed in the last two weeks, newest first. */
  lately: BoardJob[]
}

const LATELY_DAYS = 14

const isPrinterStep = (step: Step) => step.machine === '3d_printer'

export function printBoard(jobs: PrintJob[], parts: Part[], systems: BomSystem[], steps: Step[], today = new Date()): PrintBoard {
  const since = today.getTime() - LATELY_DAYS * 86_400_000
  const all = jobs.map((job): BoardJob => {
    const part = parts.find((p) => p.id === job.part_id)
    return { job, part, system: systems.find((s) => s.id === part?.system_id), step: steps.find((s) => s.part_id === job.part_id && isPrinterStep(s)) }
  })
  // No due date goes after every date.
  const due = (b: BoardJob) => jobDue(b) ?? '9999'
  return {
    printing: all.filter((b) => b.job.status === 'printing').sort((a, b) => a.job.status_at.localeCompare(b.job.status_at)),
    queue: all.filter((b) => b.job.status === 'ready').sort((a, b) => due(a).localeCompare(due(b)) || a.job.created_at.localeCompare(b.job.created_at)),
    lately: all
      .filter((b) => b.job.status === 'printed' && Date.parse(b.job.status_at) >= since)
      .sort((a, b) => b.job.status_at.localeCompare(a.job.status_at)),
  }
}

export function usePrintBoard(): PrintBoard {
  return printBoard(jobsTable.useRows(), partsTable.useRows(), systemsTable.useRows(), stepsTable.useRows())
}

/** For the BOM page: the parts with a job that isn't finished. */
export function usePrintQueueParts(): Set<string> {
  return new Set(jobsTable.useRows().filter((j) => j.status !== 'printed').flatMap((j) => j.part_id ?? []))
}

/** Can this part be printed? A custom part that's still in Onshape, with a 3D printer stage. */
function isPrintable(part: Part, steps: Step[]): boolean {
  return part.kind === 'made' && !part.removed_in_onshape && steps.some((s) => s.part_id === part.id && isPrinterStep(s))
}

/** The parts that can be added: printable, and not already waiting or printing. */
export function partsToAdd(parts: Part[], steps: Step[], jobs: PrintJob[]): Part[] {
  return parts.filter((p) => isPrintable(p, steps) && !jobs.some((j) => j.part_id === p.id && j.status !== 'printed'))
}

export function usePartsToAdd(): Part[] {
  return partsToAdd(partsTable.useRows(), stepsTable.useRows(), jobsTable.useRows())
}

// ---------------------------------------------------------------------------
// Adding and changing jobs.

/** What someone types in to add or change a job. */
export interface JobForm {
  quantity: number
  filament: string
  settings: string
}

/**
 * What the form starts with for a part: how many the robot still needs
 * printed (1, for a spare, when it has them all), and the filament and
 * settings from the last time it was printed.
 */
export function startForm(part: Part, steps: Step[], jobs: PrintJob[]): JobForm {
  const step = steps.find((s) => s.part_id === part.id && isPrinterStep(s))
  const needed = !step || step.status === 'done' ? 0 : part.quantity - step.quantity_done
  const last = jobs.filter((j) => j.part_id === part.id).sort((a, b) => b.created_at.localeCompare(a.created_at))[0]
  return { quantity: Math.max(1, needed), filament: last?.filament ?? '', settings: last?.settings ?? '' }
}

/** Why a form can't be saved, or null if it can. */
export function checkForm(form: JobForm): string | null {
  if (!Number.isInteger(form.quantity) || form.quantity < 1 || form.quantity > 999) return 'How many needs to be a whole number from 1 to 999.'
  if (!form.filament.trim()) return 'Say which filament to use, like "PETG, black".'
  if (form.filament.trim().length > FILAMENT_LIMIT) return `Keep the filament under ${FILAMENT_LIMIT} characters. Put the rest in Settings.`
  if (form.settings.trim().length > SETTINGS_LIMIT) return `Keep the settings under ${SETTINGS_LIMIT} characters. These are ${form.settings.trim().length}.`
  return null
}

/** What someone types in for something that isn't in the BOM. */
export interface OtherForm extends JobForm {
  name: string
  link: string
  /** Like "2026-11-20", or '' for none. */
  due_date: string
}

/** Why a form for something that isn't in the BOM can't be saved, or null if it can. */
export function checkOtherForm(form: OtherForm): string | null {
  const name = form.name.trim()
  const link = form.link.trim()
  if (!name) return 'Say what it is, like "Drill jig for tube ends".'
  if (name.length > NAME_LIMIT) return `Keep the name under ${NAME_LIMIT} characters. Put the rest in Settings.`
  if (link && !/^https:\/\/\S+$/.test(link)) return 'The link to the file should start with https://. Copy it from the address bar.'
  if (link.length > LINK_LIMIT) return `Keep the link under ${LINK_LIMIT} characters.`
  return checkForm(form)
}

/** The columns every job has, from its form. */
const jobFields = (form: JobForm) => ({ quantity: form.quantity, filament: form.filament.trim(), settings: text(form.settings) })

/** The columns only something that isn't in the BOM has, from its form. */
const otherFields = (form: OtherForm) => ({ name: form.name.trim(), link: text(form.link), due_date: form.due_date || null })

type NewJob = Pick<PrintJob, 'part_id' | 'name' | 'link' | 'due_date' | 'quantity' | 'filament' | 'settings'>

function insertJob(fields: NewJob): Promise<Result<PrintJob>> {
  // Example data: fill in what the database does.
  const filledIn = { printed: 0, failed: 0, status: 'ready', problem: null, status_at: new Date().toISOString(), status_by: currentUser()?.id ?? null }
  return jobsTable.insert((isLive ? fields : { ...fields, ...filledIn }) as Fields<PrintJob>)
}

/** Put something that isn't in the BOM in the queue, like a jig or a pit tool. */
export async function addOtherJob(form: OtherForm): Promise<Result<PrintJob>> {
  const problem = checkOtherForm(form)
  return problem ? fail(problem) : insertJob({ part_id: null, ...otherFields(form), ...jobFields(form) })
}

/** Put a BOM part in the queue. */
export async function addJob(part: Part, form: JobForm): Promise<Result<PrintJob>> {
  if (jobsTable.rows().some((j) => j.part_id === part.id && j.status !== 'printed')) {
    return fail(`${part.name} is already on the print board. To print more, change how many there.`)
  }
  if (!isPrintable(part, stepsTable.rows())) return fail(`${part.name} has no 3D printer stage. Add one in the BOM first: Process 1 or 2, with 3D printer as the machine.`)
  const problem = checkForm(form)
  if (problem) return fail(problem)
  return insertJob({ part_id: part.id, name: null, link: null, due_date: null, ...jobFields(form) })
}

/** The job as it is now, in case someone else changed it while the page was open. */
const latest = (job: PrintJob) => jobsTable.rows().find((j) => j.id === job.id) ?? job

/** Save a change. In demo mode, also note who changed the status and when, as the database's trigger does. */
function update(job: PrintJob, changes: Partial<Fields<PrintJob>>): Promise<Result<PrintJob>> {
  const moved = changes.status !== undefined && changes.status !== job.status
  return jobsTable.update(job.id, isLive || !moved ? changes : { ...changes, status_at: new Date().toISOString(), status_by: currentUser()?.id ?? null })
}

/**
 * Change how many, the filament or the settings of a job that isn't finished.
 * For something that isn't in the BOM, its name, file link and due date too.
 */
export async function changeJob(job: PrintJob, form: JobForm | OtherForm): Promise<Result<PrintJob>> {
  const now = latest(job)
  if (now.status === 'printed') return fail('That job is already printed. Add it again to print more.')
  const other = now.part_id === null && 'name' in form ? form : null
  const problem = other ? checkOtherForm(other) : checkForm(form)
  if (problem) return fail(problem)
  if (form.quantity <= now.printed) return fail(`${now.printed} are already printed, so how many needs to be more than that. If no more are needed, take the job off the board.`)
  return update(now, { ...jobFields(form), ...(other && otherFields(other)) })
}

/** Can this person take the job off the board? Leaders and mentors can, and whoever added it. The database checks too. */
export function canRemove(job: PrintJob, user: { id: string; role: Role } | null): boolean {
  return !!user && (isLeader(user.role) || job.created_by === user.id)
}

export async function removeJob(job: PrintJob): Promise<Result> {
  if (!canRemove(job, currentUser())) return fail('Only a student leader, a mentor or whoever added it can take a job off the board. Ask one of them.')
  return jobsTable.remove(job.id)
}

// ---------------------------------------------------------------------------
// Running the printer.

/** It's on the printer. Whoever presses it is shown as the person printing it. */
export async function startPrint(job: PrintJob): Promise<Result<PrintJob>> {
  const now = latest(job)
  if (now.status !== 'ready') return fail(now.status === 'printing' ? 'Someone already started that one.' : 'That one is already printed.')
  return update(now, { status: 'printing' })
}

/** Undo Start printing: it never went on the printer. Nothing counts as printed or failed. */
export async function cancelPrint(job: PrintJob): Promise<Result<PrintJob>> {
  const now = latest(job)
  return now.status === 'printing' ? update(now, { status: 'ready' }) : fail("That one isn't printing.")
}

/** How a print came out. */
export interface PrintOutcome {
  good: number
  failed: number
  /** What went wrong, if any failed. */
  problem: string
}

/** Why an outcome can't be saved, or null if it can. */
export function checkOutcome(job: PrintJob, outcome: PrintOutcome): string | null {
  const { good, failed } = outcome
  if (!Number.isInteger(good) || !Number.isInteger(failed) || good < 0 || failed < 0) return 'Use whole numbers for how many came out good and how many failed.'
  if (good + failed === 0) return 'Say how many came out good or failed. If it never started printing, press Not started.'
  if (good + failed > leftToPrint(job)) return `Only ${leftToPrint(job)} were left to print, so good and failed can't add up to more than that.`
  if (outcome.problem.trim().length > PROBLEM_LIMIT) return `Keep what went wrong under ${PROBLEM_LIMIT} characters.`
  return null
}

/**
 * A print is off the printer. Good ones count through the part's 3D printer
 * stage in the BOM, if it is one. The job is Printed once there are enough good ones;
 * until then it goes back in the queue for the rest.
 */
export async function finishPrint(job: PrintJob, outcome: PrintOutcome): Promise<Result<PrintJob>> {
  const now = latest(job)
  if (now.status !== 'printing') return fail("That one isn't printing any more. Someone may have finished it already.")
  const problem = checkOutcome(now, outcome)
  if (problem) return fail(problem)
  const printed = now.printed + outcome.good
  const result = await update(now, {
    printed,
    failed: now.failed + outcome.failed,
    status: printed === now.quantity ? 'printed' : 'ready',
    // Kept until something else goes wrong, so the next person sees it.
    ...(outcome.failed > 0 && text(outcome.problem) ? { problem: text(outcome.problem) } : {}),
  })
  if (!result.ok || outcome.good === 0 || now.part_id === null) return result
  const made = jobsTable.rows().filter((j) => j.part_id === now.part_id).reduce((sum, j) => sum + j.printed, 0)
  const counted = await countMade(now.part_id, '3d_printer', made)
  return counted.ok ? result : fail(`Saved here, but its 3D printer stage in the BOM didn't change. Move it along on the BOM page. ${counted.error}`)
}

/** Undo a job marked printed by mistake: all of it goes back in the queue. The count in the BOM stays. */
export async function undoPrinted(job: PrintJob): Promise<Result<PrintJob>> {
  const now = latest(job)
  if (now.status !== 'printed') return fail("That one isn't marked printed.")
  if (now.part_id !== null && jobsTable.rows().some((j) => j.part_id === now.part_id && j.status !== 'printed')) return fail('That part is already in the queue again. Change how many there instead.')
  return update(now, { status: 'ready', printed: 0 })
}

// ---------------------------------------------------------------------------
// The home page.

/** "1 printing · 3 waiting", or "Printer free · 3 waiting" when someone could start one. */
export function printSummary(jobs: PrintJob[]): Notice {
  const count = (status: PrintStatus) => jobs.filter((j) => j.status === status).length
  const printing = count('printing')
  const waiting = count('ready')
  if (printing + waiting === 0) return { tone: 'plain', text: 'Nothing to print' }
  return { tone: 'info', text: [printing ? `${printing} printing` : 'Printer free', waiting && `${waiting} waiting`].filter(Boolean).join(' · ') }
}

export function usePrintSummary(): Notice {
  return printSummary(jobsTable.useRows())
}
