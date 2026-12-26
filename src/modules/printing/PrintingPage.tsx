import { useState, type FormEvent } from 'react'
import { shortDate } from '../../core/format'
import { useMemberNames } from '../../core/members'
import { navigate, useRoute } from '../../core/router'
import { useSession } from '../../core/session'
import type { Result } from '../../core/table'
import { toast } from '../../core/toast'
import { InView, PageHead, Panel, Pill, Stepper } from '../../core/ui'
import { dueText, isOverdue, stepsTable, systemHref, type Part } from '../bom/data'
import { PartDownloads } from '../bom/Downloads'
import {
  FILAMENTS, FILAMENT_LIMIT, PROBLEM_LIMIT, SETTINGS_LIMIT, addJob, canRemove, cancelPrint, changeJob, finishPrint, jobsTable, leftToPrint, removeJob, startForm,
  startPrint, undoPrinted, usePartsToAdd, usePrintBoard, type BoardJob, type JobForm,
} from './data'

/** Show what went wrong, or `done` if it worked. True if it worked. */
function report(result: Result<unknown>, done: string): boolean {
  toast(result.ok ? done : result.error)
  return result.ok
}

/**
 * The print board: what's on the printer, what to print next, and what was
 * printed lately. The BOM's Add to print queue button opens the form with the
 * part picked, at #/printing/add/<part id>.
 */
export default function PrintingPage() {
  const { printing, queue, lately } = usePrintBoard()
  const { rest } = useRoute()
  const linked = rest[0] === 'add' ? (rest[1] ?? '') : null
  const [adding, setAdding] = useState(false)
  const nameOf = useMemberNames()

  function closeForm() {
    setAdding(false)
    if (linked !== null) navigate('printing')
  }

  return (
    <>
      <PageHead title="3D printing">What's on the printer, what to print next, and the filament and settings for each part. Anyone on the team can run it.</PageHead>

      <HowTo />

      {adding || linked !== null ? (
        <InView key={linked ?? 'add'}>
          <AddForm startWith={linked ?? ''} onDone={closeForm} />
        </InView>
      ) : (
        <div className="toolbar">
          <button type="button" className="btn btn-primary" onClick={() => setAdding(true)}>Add a part to print</button>
        </div>
      )}

      <Panel title="On the printer">
        {printing.length === 0 ? (
          <p className="panel-body muted">{queue.length > 0 ? 'The printer is free. Start the first one below.' : 'The printer is free.'}</p>
        ) : (
          <div className="row-list">{printing.map((b) => <JobRow key={b.job.id} item={b} />)}</div>
        )}
      </Panel>

      <Panel title="Print next" aside={<span className="note">Soonest due first</span>}>
        {queue.length === 0 ? (
          <p className="panel-body muted">Nothing waiting to print.</p>
        ) : (
          <div className="row-list">{queue.map((b) => <JobRow key={b.job.id} item={b} />)}</div>
        )}
      </Panel>

      <Panel title="Printed lately" aside={<span className="note">Last 2 weeks</span>}>
        {lately.length === 0 ? (
          <p className="panel-body muted">Nothing printed in the last two weeks.</p>
        ) : (
          <div className="row-list">
            {lately.map((b) => (
              <div key={b.job.id} style={{ flexWrap: 'wrap' }}>
                <Pill tone="ok">Printed</Pill>
                <span style={{ minWidth: 0, flex: '1 1 220px', overflowWrap: 'anywhere' }}>
                  <strong>{b.part?.name ?? 'A deleted part'}</strong> ×{b.job.quantity}
                  <span className="note"> · {b.job.filament} · by {nameOf(b.job.status_by)}, {shortDate(b.job.status_at)}</span>
                  <Failures item={b} />
                </span>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={async () => report(await undoPrinted(b.job), "Back in the queue. The count in the BOM stays: fix it there if they weren't printed.")}
                >
                  Not printed
                </button>
              </div>
            ))}
          </div>
        )}
      </Panel>
    </>
  )
}

/** The steps for running a print, folded away for people who know them. */
function HowTo() {
  return (
    <Panel>
      <details>
        <summary style={{ minHeight: 44, padding: '12px 16px', cursor: 'pointer', fontWeight: 600 }}>How to run a print</summary>
        <ol style={{ margin: 0, padding: '0 16px 16px 36px', display: 'grid', gap: 8 }}>
          <li>Take the first part under <strong>Print next</strong>. Download its STL and open it in the slicer.</li>
          <li>Use the filament and settings written on the job. If you change something, change it on the job too.</li>
          <li>Check that the bed is clear and the right filament is loaded, with enough left on the spool.</li>
          <li>Start the print, then press <strong>Start printing</strong> here so everyone knows the printer is busy and who to ask.</li>
          <li>Stay for the first layer. If it isn't sticking, stop the print and try again.</li>
          <li>When it's done, press <strong>It's finished</strong> and count how many came out good. The BOM updates by itself.</li>
          <li>If any failed, say what went wrong, so the next person can avoid it.</li>
        </ol>
      </details>
    </Panel>
  )
}

/** How many failed, and why, if any did. */
function Failures(props: { item: BoardJob }) {
  const { job } = props.item
  if (job.failed === 0) return null
  return (
    <>
      <br />
      <span className="note">{job.failed} failed{job.problem && `: ${job.problem}`}</span>
    </>
  )
}

/** A part waiting or on the printer: how to print it, its file, and buttons to move it along. */
function JobRow(props: { item: BoardJob }) {
  const { job, part, system, step } = props.item
  const user = useSession()
  const nameOf = useMemberNames()
  const [open, setOpen] = useState<'change' | 'finish' | null>(null)
  const name = part?.name ?? 'A deleted part'
  const close = () => setOpen(null)

  if (open === 'change') return <ChangeForm item={props.item} canRemove={canRemove(job, user)} onDone={close} />
  if (open === 'finish') return <FinishForm item={props.item} onDone={close} />
  return (
    <div style={{ flexWrap: 'wrap', alignItems: 'flex-start' }}>
      <span style={{ minWidth: 0, flex: '1 1 260px', overflowWrap: 'anywhere' }}>
        <strong>{name}</strong> ×{leftToPrint(job)}
        {job.printed > 0 && <span className="note"> · {job.printed} of {job.quantity} done</span>}
        {step && isOverdue(step) && <> <Pill tone="warn">Late</Pill></>}
        <br />
        <span className="note">
          {part && <span className="mono">{part.part_number}</span>}
          {system && <> · <a href={systemHref(system.id)}>{system.name}</a></>}
          {step?.due_date && ` · due ${dueText(step.due_date)}`}
        </span>
        <br />
        {job.filament}
        {job.settings && <><br /><span style={{ whiteSpace: 'pre-line' }}>{job.settings}</span></>}
        <Failures item={props.item} />
        <br />
        <span className="note">
          {job.status === 'printing' ? `Started by ${nameOf(job.status_by)}, ${shortDate(job.status_at)}` : `Added by ${nameOf(job.created_by)}, ${shortDate(job.created_at)}`}
        </span>
        {part && step && <><br /><PartDownloads part={part} steps={[step]} /></>}
      </span>
      <span className="toolbar" style={{ marginLeft: 'auto' }}>
        {job.status === 'ready' ? (
          <button type="button" className="btn btn-primary" onClick={async () => report(await startPrint(job), `${name} is on the printer.`)}>Start printing</button>
        ) : (
          <>
            <button type="button" className="btn btn-primary" onClick={() => setOpen('finish')}>It's finished</button>
            <button type="button" className="btn" onClick={async () => report(await cancelPrint(job), 'Back in the queue.')}>Not started</button>
          </>
        )}
        <button type="button" className="btn" onClick={() => setOpen('change')}>Change</button>
      </span>
    </div>
  )
}

/** How a print came out: how many good, how many failed, and what went wrong. */
function FinishForm(props: { item: BoardJob; onDone: () => void }) {
  const { job, part } = props.item
  const left = leftToPrint(job)
  const [good, setGood] = useState(left)
  const [failed, setFailed] = useState(0)
  const [problem, setProblem] = useState('')
  const [saving, setSaving] = useState(false)
  const rest = left - good

  async function save(event: FormEvent) {
    event.preventDefault()
    setSaving(true)
    const result = await finishPrint(job, { good, failed, problem })
    setSaving(false)
    if (report(result, rest > 0 ? `Saved. ${rest} still to print, back in the queue.` : 'Printed, and counted in the BOM.')) props.onDone()
  }

  return (
    <form onSubmit={save} style={{ display: 'grid', gap: 10 }} aria-label={`How ${part?.name ?? 'the print'} came out`}>
      <strong>How did {part?.name ?? 'it'} come out?</strong>
      <span className="note">{left} left to print. Any not made go back in the queue.</span>
      <div className="field">
        Came out good
        <Stepper id={`print-good-${job.id}`} label="Came out good" min={0} value={good} onChange={setGood} />
      </div>
      <div className="field">
        Failed
        <Stepper id={`print-failed-${job.id}`} label="Failed" min={0} value={failed} onChange={setFailed} />
      </div>
      {failed > 0 && (
        <label className="field" htmlFor={`print-problem-${job.id}`}>
          What went wrong? (optional)
          <input id={`print-problem-${job.id}`} className="input" value={problem} maxLength={PROBLEM_LIMIT} onChange={(e) => setProblem(e.target.value)} placeholder="Came off the bed, try a brim" />
        </label>
      )}
      <div className="toolbar">
        <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
        <button type="button" className="btn" onClick={props.onDone}>Cancel</button>
      </div>
    </form>
  )
}

/** The boxes for how many, the filament and the settings, shared by adding and changing. */
function JobFields(props: { id: string; form: JobForm; onChange: (form: JobForm) => void }) {
  const { id, form } = props
  const set = (changes: Partial<JobForm>) => props.onChange({ ...form, ...changes })
  return (
    <>
      <div className="field">
        How many
        <Stepper id={`${id}-quantity`} label="How many" min={1} value={form.quantity} onChange={(quantity) => set({ quantity })} />
      </div>
      <label className="field" htmlFor={`${id}-filament`}>
        Filament
        <input id={`${id}-filament`} className="input" list={`${id}-filaments`} value={form.filament} maxLength={FILAMENT_LIMIT} onChange={(e) => set({ filament: e.target.value })} placeholder="PETG, black" />
        <datalist id={`${id}-filaments`}>{FILAMENTS.map((f) => <option key={f} value={f} />)}</datalist>
      </label>
      <label className="field" htmlFor={`${id}-settings`}>
        Settings (optional)
        <textarea id={`${id}-settings`} className="input" rows={3} value={form.settings} maxLength={SETTINGS_LIMIT} onChange={(e) => set({ settings: e.target.value })} placeholder="4 walls, 40% infill, supports, which way up it goes" />
      </label>
    </>
  )
}

function ChangeForm(props: { item: BoardJob; canRemove: boolean; onDone: () => void }) {
  const { job, part } = props.item
  const name = part?.name ?? 'this part'
  const [form, setForm] = useState<JobForm>({ quantity: job.quantity, filament: job.filament, settings: job.settings ?? '' })
  const [saving, setSaving] = useState(false)

  async function save(event: FormEvent) {
    event.preventDefault()
    setSaving(true)
    const result = await changeJob(job, form)
    setSaving(false)
    if (report(result, 'Saved.')) props.onDone()
  }

  async function remove() {
    if (!window.confirm(`Take ${name} off the print board?`)) return
    if (report(await removeJob(job), 'Taken off the board.')) props.onDone()
  }

  return (
    <form onSubmit={save} style={{ display: 'grid', gap: 10 }} aria-label={`Change ${name}`}>
      <strong>Change {name}</strong>
      <JobFields id={`print-${job.id}`} form={form} onChange={setForm} />
      <div className="toolbar">
        <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
        <button type="button" className="btn" onClick={props.onDone}>Cancel</button>
        {props.canRemove && <button type="button" className="btn" style={{ marginLeft: 'auto' }} onClick={() => void remove()}>Take off the board</button>}
      </div>
    </form>
  )
}

/** Add a part to the queue. `startWith` is the part picked in the BOM, or '' to pick one here. */
function AddForm(props: { startWith: string; onDone: () => void }) {
  const parts = usePartsToAdd()
  const steps = stepsTable.useRows()
  const jobs = jobsTable.useRows()
  const startFor = (part: Part | undefined): JobForm => (part ? startForm(part, steps, jobs) : { quantity: 1, filament: '', settings: '' })
  const [partId, setPartId] = useState(props.startWith)
  const part = parts.find((p) => p.id === partId)
  const [form, setForm] = useState<JobForm>(() => startFor(part))
  const [saving, setSaving] = useState(false)

  function pickPart(id: string) {
    setPartId(id)
    setForm(startFor(parts.find((p) => p.id === id)))
  }

  async function add(event: FormEvent) {
    event.preventDefault()
    if (!part) {
      toast('Pick a part first.')
      return
    }
    setSaving(true)
    const result = await addJob(part, form)
    setSaving(false)
    if (report(result, `${part.name} ×${form.quantity} is in the queue.`)) props.onDone()
  }

  return (
    <Panel title="Add a part to print">
      <form className="panel-body" onSubmit={add} style={{ display: 'grid', gap: 10 }}>
        <p className="note">Parts show here once they have a 3D printer stage in the BOM: Process 1 or 2, with 3D printer as the machine. Parts already on the board don't.</p>
        {parts.length === 0 ? (
          <p className="muted">No parts to add right now.</p>
        ) : (
          <>
            <label className="field" htmlFor="print-part">
              Part
              <select id="print-part" className="input" value={part ? partId : ''} onChange={(e) => pickPart(e.target.value)}>
                <option value="">Pick a part</option>
                {parts.map((p) => <option key={p.id} value={p.id}>{p.part_number} {p.name}</option>)}
              </select>
            </label>
            {part && <p className="note">{part.material ? `Material in the BOM: ${part.material}.` : 'No material in the BOM yet.'} The robot needs {part.quantity}.</p>}
            <JobFields id="print-add" form={form} onChange={setForm} />
          </>
        )}
        <div className="toolbar">
          {parts.length > 0 && <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Adding…' : 'Add to the queue'}</button>}
          <button type="button" className="btn" onClick={props.onDone}>Cancel</button>
        </div>
      </form>
    </Panel>
  )
}
