// Tests for data.ts. Run them with `npm test`.
// Who is allowed to do what is the database's job: that's tested in
// supabase/tests/printing-jobs.test.ts.
import { beforeEach, describe, expect, it } from 'vitest'
import { DEMO_PEOPLE, setDemoRole } from '../../core/demo'
import { partsTable, stepsTable, systemsTable, type Step } from '../bom/data'
import {
  addJob, canRemove, cancelPrint, changeJob, checkForm, finishPrint, jobsTable, partsToAdd, printBoard, printSummary, removeJob, startForm, startPrint, undoPrinted,
  type PrintJob,
} from './data'

beforeEach(() => {
  setDemoRole('student')
  for (const table of [partsTable, systemsTable, stepsTable, jobsTable]) table.reset()
})

const part = (name: string) => partsTable.rows().find((p) => p.name === name)!
const jobOf = (name: string) => jobsTable.rows().filter((j) => j.part_id === part(name).id).at(-1)!
const printerStep = (name: string) => stepsTable.rows().find((s) => s.part_id === part(name).id && s.machine === '3d_printer')!
const FORM = { quantity: 3, filament: 'PLA', settings: '' }

/** Give the Roller shaft (the robot needs 3) a 3D printer stage, and put it in the queue. */
async function queueShaft(due_date: string | null = null) {
  await stepsTable.insert({ part_id: part('Roller shaft').id, stage: 'process2', machine: '3d_printer', status: 'todo', quantity_done: 0, assigned_to: null, due_date })
  const added = await addJob(part('Roller shaft'), FORM)
  if (!added.ok) throw new Error(added.error)
}

describe('the board', () => {
  it('lists the queue soonest due first, what is printing, and what was printed in the last two weeks', async () => {
    await queueShaft('2026-11-20')
    const board = () => printBoard(jobsTable.rows(), partsTable.rows(), systemsTable.rows(), stepsTable.rows(), new Date('2026-11-01T12:00:00Z'))
    const names = (list: { part?: { name: string } }[]) => list.map((b) => b.part?.name)
    // The shaft was added last, but it has a due date.
    expect(names(board().queue)).toEqual(['Roller shaft', 'Pivot spacer'])
    expect(names(board().lately)).toEqual(['Pivot spacer'])
    await startPrint(jobOf('Roller shaft'))
    expect([names(board().printing), names(board().queue)]).toEqual([['Roller shaft'], ['Pivot spacer']])
    expect(printBoard(jobsTable.rows(), [], [], [], new Date('2026-12-30T12:00:00Z')).lately).toEqual([])
  })

  it('sums up the printer for the home page', () => {
    const job = (status: PrintJob['status']) => ({ ...jobsTable.rows()[0], status })
    const cases: [PrintJob[], string][] = [
      [[], 'Nothing to print'],
      [[job('printed')], 'Nothing to print'],
      [[job('ready'), job('ready')], 'Printer free · 2 waiting'],
      [[job('printing')], '1 printing'],
      [[job('printing'), job('ready')], '1 printing · 1 waiting'],
    ]
    for (const [jobs, words] of cases) expect(printSummary(jobs).text).toBe(words)
  })
})

describe('adding a part', () => {
  it('offers only parts with a 3D printer stage that are not on the board yet', async () => {
    const offered = (jobs: PrintJob[]) => partsToAdd(partsTable.rows(), stepsTable.rows(), jobs).map((p) => p.name)
    expect(offered([])).toEqual(['Pivot spacer'])
    expect(offered(jobsTable.rows())).toEqual([])
    expect(await addJob(part('Pivot spacer'), FORM)).toMatchObject({ ok: false, error: expect.stringMatching(/already on the print board/) })
    expect(await addJob(part('Bellypan'), FORM)).toMatchObject({ ok: false, error: expect.stringMatching(/no 3D printer stage/) })
  })

  it('starts with how many are still needed, and the filament and settings used last time', () => {
    const spacer = part('Pivot spacer')
    const step = (changes: Partial<Step>) => [{ ...printerStep('Pivot spacer'), ...changes }]
    expect(startForm(spacer, step({ status: 'in_progress', quantity_done: 1 }), [])).toEqual({ quantity: 3, filament: '', settings: '' })
    // The robot has all 4, so the next is a spare.
    expect(startForm(spacer, step({}), jobsTable.rows())).toMatchObject({ quantity: 1, filament: 'PETG, black', settings: expect.stringMatching(/brim/) })
  })

  it('needs a quantity and a filament', () => {
    const cases: [Partial<typeof FORM>, RegExp | null][] = [
      [{}, null],
      [{ quantity: 0 }, /1 to 999/],
      [{ quantity: 1.5 }, /1 to 999/],
      [{ filament: '  ' }, /which filament/],
      [{ filament: 'x'.repeat(101) }, /filament under/],
      [{ settings: 'x'.repeat(501) }, /settings under/],
    ]
    for (const [changes, error] of cases) {
      const problem = checkForm({ ...FORM, ...changes })
      if (error) expect(problem).toMatch(error)
      else expect(problem).toBeNull()
    }
  })
})

describe('running the printer', () => {
  it('counts good ones in the BOM, and puts the job back in the queue until there are enough', async () => {
    await queueShaft()
    const shaft = () => jobOf('Roller shaft')
    expect(await startPrint(shaft())).toMatchObject({ ok: true, value: { status: 'printing', status_by: DEMO_PEOPLE.alex } })
    expect(await startPrint(shaft())).toMatchObject({ ok: false })

    // 1 good, 1 failed, and 1 that wasn't on the plate.
    expect((await finishPrint(shaft(), { good: 1, failed: 1, problem: ' Warped ' })).ok).toBe(true)
    expect(shaft()).toMatchObject({ status: 'ready', printed: 1, failed: 1, problem: 'Warped' })
    expect(printerStep('Roller shaft')).toMatchObject({ status: 'in_progress', quantity_done: 1 })

    await startPrint(shaft())
    expect((await finishPrint(shaft(), { good: 2, failed: 0, problem: '' })).ok).toBe(true)
    expect(shaft()).toMatchObject({ status: 'printed', printed: 3, failed: 1, problem: 'Warped' })
    expect(printerStep('Roller shaft')).toMatchObject({ status: 'done', quantity_done: 3 })
  })

  it('leaves the BOM alone when they all failed, or it never started', async () => {
    await queueShaft()
    const before = stepsTable.rows()
    await startPrint(jobOf('Roller shaft'))
    await finishPrint(jobOf('Roller shaft'), { good: 0, failed: 3, problem: '' })
    expect(jobOf('Roller shaft')).toMatchObject({ status: 'ready', printed: 0, failed: 3 })
    await startPrint(jobOf('Roller shaft'))
    await cancelPrint(jobOf('Roller shaft'))
    expect(jobOf('Roller shaft')).toMatchObject({ status: 'ready', printed: 0, failed: 3 })
    expect(stepsTable.rows()).toEqual(before)
  })

  it("refuses an outcome that doesn't add up, and says why", async () => {
    await queueShaft()
    expect(await finishPrint(jobOf('Roller shaft'), { good: 1, failed: 0, problem: '' })).toMatchObject({ ok: false, error: expect.stringMatching(/isn't printing/) })
    await startPrint(jobOf('Roller shaft'))
    const cases: [number, number, RegExp][] = [[0, 0, /Not started/], [2, 2, /Only 3 were left/], [-1, 1, /whole numbers/], [0.5, 0, /whole numbers/]]
    for (const [good, failed, error] of cases) {
      expect(await finishPrint(jobOf('Roller shaft'), { good, failed, problem: '' })).toMatchObject({ ok: false, error: expect.stringMatching(error) })
    }
    expect(jobOf('Roller shaft').status).toBe('printing')
  })

  it('can undo a job marked printed by mistake, unless the part is in the queue again', async () => {
    const [done, spare] = jobsTable.rows()
    expect(await undoPrinted(done)).toMatchObject({ ok: false, error: expect.stringMatching(/already in the queue/) })
    await removeJob(spare)
    expect(await undoPrinted(done)).toMatchObject({ ok: true, value: { status: 'ready', printed: 0 } })
  })
})

describe('changing and removing a job', () => {
  it('changes what to print, but not to fewer than are made already', async () => {
    await queueShaft()
    expect(await changeJob(jobOf('Roller shaft'), { quantity: 5, filament: ' ABS ', settings: ' ' })).toMatchObject({ ok: true, value: { quantity: 5, filament: 'ABS', settings: null } })
    await startPrint(jobOf('Roller shaft'))
    await finishPrint(jobOf('Roller shaft'), { good: 2, failed: 0, problem: '' })
    expect(await changeJob(jobOf('Roller shaft'), { ...FORM, quantity: 2 })).toMatchObject({ ok: false, error: expect.stringMatching(/2 are already printed/) })
    expect(await changeJob(jobsTable.rows()[0], FORM)).toMatchObject({ ok: false, error: expect.stringMatching(/already printed/) })
  })

  it('is for leaders, mentors and whoever added it', async () => {
    const [byCasey, byAlex] = jobsTable.rows()
    const cases: [PrintJob, 'student' | 'leader' | 'mentor' | 'admin', boolean][] = [
      [byCasey, 'student', false], [byAlex, 'student', true], [byCasey, 'leader', true], [byCasey, 'mentor', true], [byCasey, 'admin', true],
    ]
    for (const [job, role, allowed] of cases) expect(canRemove(job, { id: DEMO_PEOPLE.alex, role }), role).toBe(allowed)
    expect(await removeJob(byCasey)).toMatchObject({ ok: false, error: expect.stringMatching(/Only a student leader/) })
  })
})
