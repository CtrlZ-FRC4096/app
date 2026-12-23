import { useState, type FormEvent } from 'react'
import { useMemberNames, useMembers } from '../../core/members'
import { isLeader } from '../../core/session'
import { toast } from '../../core/toast'
import { InView, PageHead, Panel, Pill } from '../../core/ui'
import {
  LIMITS,
  OPEN,
  STATUSES,
  STATUS_NAMES,
  addGrant,
  deadlineText,
  editGrant,
  importGrants,
  importedText,
  isDueWithin,
  removeGrant,
  setOwner,
  setStatus,
  today,
  useGrants,
  type Grant,
  type GrantFields,
  type Status,
} from './data'

type Show = 'open' | 'all'

const BLANK: GrantFields = { title: '', funder: '', amount: '', deadline: '', link: '', notes: '', checked_on: '' }

// The page reads grants with useGrants() and changes them with functions
// from data.ts. It never saves anything itself.
export default function GrantsPage() {
  const grants = useGrants()
  const nameOf = useMemberNames()
  const owners = useMembers().filter((m) => m.active && isLeader(m.role))
  const [show, setShow] = useState<Show>('open')
  const [editing, setEditing] = useState<Grant | 'new' | null>(null)
  const day = today()
  const shown = show === 'open' ? grants.filter((g) => OPEN.includes(g.status) || g.status === 'applied') : grants

  async function changeStatus(grant: Grant, status: Status) {
    const result = await setStatus(grant.id, status)
    if (!result.ok) toast(result.error)
  }

  async function changeOwner(grant: Grant, owner: string) {
    const result = await setOwner(grant.id, owner || null)
    if (!result.ok) toast(result.error)
  }

  async function remove(grant: Grant) {
    if (!window.confirm(`Delete "${grant.title}"? Use Skipped instead to keep a note that we looked at it.`)) return
    const result = await removeGrant(grant.id)
    toast(result.ok ? 'Deleted.' : result.error)
  }

  return (
    <>
      <PageHead title="Fundraising">
        Grants, sponsors and other funding we could apply to. Add one yourself, or paste a list from Claude Code's /find-grants. Whoever follows one up gets a Slack message about it each Monday.
      </PageHead>

      <PasteList />

      {editing && (
        <InView key={editing === 'new' ? 'new' : editing.id}>
          <GrantForm grant={editing === 'new' ? null : editing} onDone={() => setEditing(null)} />
        </InView>
      )}

      <Panel
        title="Grants"
        aside={
          <div className="toolbar">
            <select className="input" aria-label="Which to show" value={show} onChange={(e) => setShow(e.target.value as Show)}>
              <option value="open">Open and applied</option>
              <option value="all">All, including won and skipped</option>
            </select>
            <button type="button" className="btn btn-primary" onClick={() => setEditing('new')}>Add a grant</button>
          </div>
        }
      >
        {shown.length === 0 ? (
          <p className="panel-body muted">Nothing here yet. Add one, or paste a list from /find-grants above.</p>
        ) : (
          <div className="row-list">
            {shown.map((g) => (
              <div key={g.id} style={{ flexWrap: 'wrap' }}>
                <div style={{ flex: '1 1 260px', minWidth: 0, display: 'grid', gap: 4 }}>
                  <strong style={{ overflowWrap: 'anywhere' }}>
                    {g.link ? <a href={g.link} target="_blank" rel="noreferrer">{g.title}</a> : g.title}
                  </strong>
                  <span className="note">
                    {g.funder}{g.amount ? ` · ${g.amount}` : ''}{g.checked_on ? ` · checked ${g.checked_on}` : ''}
                  </span>
                  <span>
                    <Pill tone={isDueWithin(g, 3, day) ? 'crit' : isDueWithin(g, 14, day) ? 'warn' : 'plain'}>{deadlineText(g.deadline, day)}</Pill>
                  </span>
                  {g.notes && <span className="note" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{g.notes}</span>}
                </div>
                <div className="toolbar" style={{ flex: '1 1 260px' }}>
                  <select className="input" aria-label={`Status of ${g.title}`} value={g.status} onChange={(e) => void changeStatus(g, e.target.value as Status)}>
                    {STATUSES.map((s) => <option key={s} value={s}>{STATUS_NAMES[s]}</option>)}
                  </select>
                  <select className="input" aria-label={`Who follows up ${g.title}`} value={g.owner ?? ''} onChange={(e) => void changeOwner(g, e.target.value)}>
                    <option value="">Nobody yet</option>
                    {g.owner && !owners.some((m) => m.id === g.owner) && <option value={g.owner}>{nameOf(g.owner)}</option>}
                    {owners.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                  </select>
                  <button type="button" className="btn btn-sm" onClick={() => setEditing(g)}>Edit</button>
                  <button type="button" className="btn btn-sm" onClick={() => void remove(g)}>Delete</button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Panel>
    </>
  )
}

function GrantForm(props: { grant: Grant | null; onDone: () => void }) {
  const start = props.grant
    ? { ...props.grant, deadline: props.grant.deadline ?? '', checked_on: props.grant.checked_on ?? '' }
    : BLANK
  const [fields, setFields] = useState<GrantFields>(start)
  const [saving, setSaving] = useState(false)
  const set = (key: keyof GrantFields) => (e: { target: { value: string } }) => setFields({ ...fields, [key]: e.target.value })

  async function save(event: FormEvent) {
    event.preventDefault()
    setSaving(true)
    const result = props.grant ? await editGrant(props.grant.id, fields) : await addGrant(fields)
    setSaving(false)
    if (!result.ok) {
      toast(result.error)
      return
    }
    toast(props.grant ? 'Saved.' : 'Added. You follow this one up; change that in the list.')
    props.onDone()
  }

  return (
    <Panel title={props.grant ? `Edit ${props.grant.title}` : 'Add a grant'}>
      <form className="panel-body stack" style={{ gap: 12 }} onSubmit={save}>
        <label className="field">Name<input className="input" maxLength={LIMITS.title} value={fields.title} onChange={set('title')} placeholder="Youth STEM Grant" /></label>
        <label className="field">Who gives it<input className="input" maxLength={LIMITS.funder} value={fields.funder} onChange={set('funder')} placeholder="A company or foundation" /></label>
        <label className="field">Amount<input className="input" maxLength={LIMITS.amount} value={fields.amount} onChange={set('amount')} placeholder="Up to $5,000" /></label>
        <label className="field">Deadline (leave empty if rolling)<input className="input" type="date" value={fields.deadline ?? ''} onChange={set('deadline')} /></label>
        <label className="field">Link to the funder's page<input className="input" type="url" maxLength={LIMITS.link} value={fields.link} onChange={set('link')} placeholder="https://" /></label>
        <label className="field">Last checked on their page<input className="input" type="date" value={fields.checked_on ?? ''} onChange={set('checked_on')} /></label>
        <label className="field">Notes: who can apply, what it pays for, how it fits us<textarea className="input" rows={4} maxLength={LIMITS.notes} value={fields.notes} onChange={set('notes')} /></label>
        <div className="toolbar">
          <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Saving…' : props.grant ? 'Save' : 'Add'}</button>
          <button type="button" className="btn" onClick={props.onDone}>Cancel</button>
        </div>
      </form>
    </Panel>
  )
}

function PasteList() {
  const [text, setText] = useState('')
  const [saving, setSaving] = useState(false)
  const [problems, setProblems] = useState<string[]>([])

  async function paste(event: FormEvent) {
    event.preventDefault()
    setSaving(true)
    const result = await importGrants(text)
    setSaving(false)
    if (!result.ok) {
      toast(result.error)
      return
    }
    toast(importedText(result.value))
    setProblems(result.value.problems)
    setText('')
  }

  return (
    <Panel title="Paste a list from Claude">
      <form className="panel-body stack" style={{ gap: 12 }} onSubmit={paste}>
        <p className="muted">
          To look for new grants, open Claude Code in this app's folder and type <code>/find-grants</code>. It searches the web and ends with a list.
          Copy the list, paste it here, and the ones we don't have yet are added as New, followed up by you.
        </p>
        <label className="field">
          Claude's list
          <textarea className="input" rows={4} value={text} onChange={(e) => setText(e.target.value)} placeholder='[{"title": "...", "funder": "...", ...}]' />
        </label>
        <div className="toolbar">
          <button type="submit" className="btn btn-primary" disabled={saving || !text.trim()}>{saving ? 'Adding…' : 'Add new ones'}</button>
        </div>
        {problems.length > 0 && (
          <div className="note">
            These couldn't be read, so they weren't added:
            <ul>{problems.map((p) => <li key={p}>{p}</li>)}</ul>
          </div>
        )}
      </form>
    </Panel>
  )
}
