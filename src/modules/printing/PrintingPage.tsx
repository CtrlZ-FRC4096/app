import { useState, type FormEvent } from 'react'
import { shortDate } from '../../core/format'
import { useMemberNames } from '../../core/members'
import { navigate, useRoute } from '../../core/router'
import { useSession } from '../../core/session'
import type { Result } from '../../core/table'
import { toast } from '../../core/toast'
import { InView, PageHead, Panel, Pick, Pill, Stepper } from '../../core/ui'
import { dueText, stepsTable, systemHref, type Part } from '../bom/data'
import { PartDownloads } from '../bom/Downloads'
import {
  FILAMENTS, FILAMENT_LIMIT, LINK_LIMIT, NAME_LIMIT, PROBLEM_LIMIT, SETTINGS_LIMIT, addJob, addOtherJob, canRemove, cancelPrint, changeJob, finishPrint, isLate,
  jobDue, jobName, jobsTable, leftToPrint, removeJob, startForm, startPrint, undoPrinted, usePartsToAdd, usePrintBoard, type BoardJob, type JobForm, type OtherForm,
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
      <PageHead title="3D printing">What's on the printer, what to print next, and the filament and settings for each one. Anyone on the team can run it.</PageHead>

      <HowTo />

      {adding || linked !== null ? (
        <InView key={linked ?? 'add'}>
          <AddForm startWith={linked ?? ''} onDone={closeForm} />
        </InView>
      ) : (
        <div className="toolbar">
          <button type="button" className="btn btn-primary" onClick={() => setAdding(true)}>Add something to print</button>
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
                  <strong>{jobName(b)}</strong> ×{b.job.quantity}
                  <span className="note"> · {b.job.filament} · by {nameOf(b.job.status_by)}, {shortDate(b.job.status_at)}</span>
                  <Failures item={b} />
                </span>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={async () => report(await undoPrinted(b.job), b.job.part_id ? "Back in the queue. The count in the BOM stays: fix it there if they weren't printed." : 'Back in the queue.')}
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
          <li>Take the first one under <strong>Print next</strong>. Download its STL, or open its file link, and open the file in the slicer.</li>
          <li>Use the filament and settings written on the job. If you change something, change it on the job too.</li>
          <li>Check that the bed is clear and the right filament is loaded, with enough left on the spool.</li>
          <li>Start the print, then press <strong>Start printing</strong> here so everyone knows the printer is busy and who to ask.</li>
          <li>Stay for the first layer. If it isn't sticking, stop the print and try again.</li>
          <li>When it's done, press <strong>It's finished</strong> and count how many came out good. For a part in the BOM, the BOM updates by itself.</li>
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

/** Something waiting or on the printer: how to print it, its file, and buttons to move it along. */
function JobRow(props: { item: BoardJob }) {
  const { job, part, system, step } = props.item
  const user = useSession()
  const nameOf = useMemberNames()
  const [open, setOpen] = useState<'change' | 'finish' | null>(null)
  const name = jobName(props.item)
  const due = jobDue(props.item)
  const close = () => setOpen(null)

  if (open === 'change') return <ChangeForm item={props.item} canRemove={canRemove(job, user)} onDone={close} />
  if (open === 'finish') return <FinishForm item={props.item} onDone={close} />
  return (
    <div style={{ flexWrap: 'wrap', alignItems: 'flex-start' }}>
      <span style={{ minWidth: 0, flex: '1 1 260px', overflowWrap: 'anywhere' }}>
        <strong>{name}</strong> ×{leftToPrint(job)}
        {job.printed > 0 && <span className="note"> · {job.printed} of {job.quantity} done</span>}
        {isLate(props.item) && <> <Pill tone="warn">Late</Pill></>}
        <br />
        <span className="note">
          {part && <span className="mono">{part.part_number}</span>}
          {!job.part_id && 'Not in the BOM'}
          {system && <> · <a href={systemHref(system.id)}>{system.name}</a></>}
          {due && ` · due ${dueText(due)}`}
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
        {!job.part_id && (
          <span className="toolbar" style={{ marginTop: 6 }}>
            {job.link ? (
              <a className="btn btn-sm" href={job.link} target="_blank" rel="noreferrer">Open the file</a>
            ) : (
              <span className="note">No link to its file. Ask whoever added it, then put the link in with Change.</span>
            )}
          </span>
        )}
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
  const { job } = props.item
  const name = jobName(props.item)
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
    if (report(result, rest > 0 ? `Saved. ${rest} still to print, back in the queue.` : job.part_id && good > 0 ? 'Printed, and counted in the BOM.' : 'Printed.')) props.onDone()
  }

  return (
    <form onSubmit={save} style={{ display: 'grid', gap: 10 }} aria-label={`How ${name} came out`}>
      <strong>How did {name} come out?</strong>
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

/** The boxes for something that isn't in the BOM: what it is, its file and when it's needed. */
function OtherFields(props: { id: string; form: OtherForm; onChange: (form: OtherForm) => void }) {
  const { id, form } = props
  const set = (changes: Partial<OtherForm>) => props.onChange({ ...form, ...changes })
  return (
    <>
      <label className="field" htmlFor={`${id}-name`}>
        What is it?
        <input id={`${id}-name`} className="input" value={form.name} maxLength={NAME_LIMIT} onChange={(e) => set({ name: e.target.value })} placeholder="Drill jig for tube ends" />
      </label>
      <label className="field" htmlFor={`${id}-link`}>
        Link to its file (optional)
        <input id={`${id}-link`} className="input" type="url" value={form.link} maxLength={LINK_LIMIT} onChange={(e) => set({ link: e.target.value })} placeholder="https:// link to Onshape, Google Drive or Printables" />
      </label>
      <label className="field" htmlFor={`${id}-due`}>
        Needed by (optional)
        <input id={`${id}-due`} className="input" type="date" value={form.due_date} onChange={(e) => set({ due_date: e.target.value })} />
      </label>
    </>
  )
}

function ChangeForm(props: { item: BoardJob; canRemove: boolean; onDone: () => void }) {
  const { job } = props.item
  const name = jobName(props.item)
  const [form, setForm] = useState<OtherForm>({
    name: job.name ?? '', link: job.link ?? '', due_date: job.due_date ?? '', quantity: job.quantity, filament: job.filament, settings: job.settings ?? '',
  })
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
    <form onSubmit={save} noValidate style={{ display: 'grid', gap: 10 }} aria-label={`Change ${name}`}>
      <strong>Change {name}</strong>
      {!job.part_id && <OtherFields id={`print-${job.id}`} form={form} onChange={setForm} />}
      <JobFields id={`print-${job.id}`} form={form} onChange={(changes) => setForm({ ...form, ...changes })} />
      <div className="toolbar">
        <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
        <button type="button" className="btn" onClick={props.onDone}>Cancel</button>
        {props.canRemove && <button type="button" className="btn" style={{ marginLeft: 'auto' }} onClick={() => void remove()}>Take off the board</button>}
      </div>
    </form>
  )
}

const IN_BOM = 'A part in the BOM'
const NOT_IN_BOM = 'Something else'

/** Add to the queue. `startWith` is the part picked in the BOM, or '' to choose here. */
function AddForm(props: { startWith: string; onDone: () => void }) {
  const [kind, setKind] = useState(IN_BOM)
  return (
    <Panel title="Add something to print">
      <div className="panel-body" style={{ display: 'grid', gap: 10 }}>
        <Pick label="What to print" options={[IN_BOM, NOT_IN_BOM]} value={kind} onChange={setKind} />
        {kind === IN_BOM ? <AddPart {...props} /> : <AddOther onDone={props.onDone} />}
      </div>
    </Panel>
  )
}

/** Add something that isn't in the BOM, like a jig or a pit tool. */
function AddOther(props: { onDone: () => void }) {
  const [form, setForm] = useState<OtherForm>({ name: '', link: '', due_date: '', quantity: 1, filament: '', settings: '' })
  const [saving, setSaving] = useState(false)

  async function add(event: FormEvent) {
    event.preventDefault()
    setSaving(true)
    const result = await addOtherJob(form)
    setSaving(false)
    if (report(result, `${form.name.trim()} ×${form.quantity} is in the queue.`)) props.onDone()
  }

  return (
    <form onSubmit={add} noValidate style={{ display: 'grid', gap: 10 }}>
      <p className="note">For things that aren't robot parts, like jigs and pit tools. Robot parts go in the BOM first, so they get counted.</p>
      <OtherFields id="print-other" form={form} onChange={setForm} />
      <JobFields id="print-other" form={form} onChange={(changes) => setForm({ ...form, ...changes })} />
      <div className="toolbar">
        <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Adding…' : 'Add to the queue'}</button>
        <button type="button" className="btn" onClick={props.onDone}>Cancel</button>
      </div>
    </form>
  )
}

/** Add a BOM part. */
function AddPart(props: { startWith: string; onDone: () => void }) {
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
    <form onSubmit={add} style={{ display: 'grid', gap: 10 }}>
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
  )
}
