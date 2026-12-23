import { useState, type FormEvent } from 'react'
import { toast } from '../../core/toast'
import { InView, Panel, Pill } from '../../core/ui'
import {
  SPONSOR_LIMITS,
  addSponsor,
  editSponsor,
  removeSponsor,
  setSponsorCurrent,
  useSponsors,
  type Sponsor,
  type SponsorFields,
} from './data'

const BLANK: SponsorFields = { name: '', gives: '', link: '', notes: '' }

/** The Fundraising page's list of sponsors: current ones, or past ones too. */
export function SponsorsPanel() {
  const sponsors = useSponsors()
  const [showPast, setShowPast] = useState(false)
  const [editing, setEditing] = useState<Sponsor | 'new' | null>(null)
  const shown = showPast ? sponsors : sponsors.filter((s) => s.current)

  async function toggleCurrent(sponsor: Sponsor) {
    const result = await setSponsorCurrent(sponsor.id, !sponsor.current)
    toast(result.ok ? (sponsor.current ? `${sponsor.name} is now a past sponsor.` : `${sponsor.name} is a current sponsor again.`) : result.error)
  }

  async function remove(sponsor: Sponsor) {
    if (!window.confirm(`Delete ${sponsor.name}? Use "Mark as past" instead to keep a record that they sponsored us.`)) return
    const result = await removeSponsor(sponsor.id)
    toast(result.ok ? 'Deleted.' : result.error)
  }

  return (
    <>
      {editing && (
        <InView key={editing === 'new' ? 'new' : editing.id}>
          <SponsorForm sponsor={editing === 'new' ? null : editing} onDone={() => setEditing(null)} />
        </InView>
      )}

      <Panel
        title="Sponsors"
        aside={
          <div className="toolbar">
            <select className="input" aria-label="Which sponsors to show" value={showPast ? 'all' : 'current'} onChange={(e) => setShowPast(e.target.value === 'all')}>
              <option value="current">Current</option>
              <option value="all">All, including past</option>
            </select>
            <button type="button" className="btn btn-primary" onClick={() => setEditing('new')}>Add a sponsor</button>
          </div>
        }
      >
        {shown.length === 0 ? (
          <p className="panel-body muted">No sponsors listed yet. Add one with Add a sponsor.</p>
        ) : (
          <div className="row-list">
            {shown.map((s) => (
              <div key={s.id} style={{ flexWrap: 'wrap' }}>
                <div style={{ flex: '1 1 260px', minWidth: 0, display: 'grid', gap: 4 }}>
                  <strong style={{ overflowWrap: 'anywhere' }}>
                    {s.link ? <a href={s.link} target="_blank" rel="noreferrer">{s.name}</a> : s.name}
                    {!s.current && <> <Pill tone="plain">Past</Pill></>}
                  </strong>
                  {s.gives && <span className="note" style={{ overflowWrap: 'anywhere' }}>{s.gives}</span>}
                  {s.notes && <span className="note" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{s.notes}</span>}
                </div>
                <div className="toolbar" style={{ flex: '1 1 260px' }}>
                  <button type="button" className="btn btn-sm" onClick={() => setEditing(s)}>Edit</button>
                  <button type="button" className="btn btn-sm" onClick={() => void toggleCurrent(s)}>{s.current ? 'Mark as past' : 'Mark as current'}</button>
                  <button type="button" className="btn btn-sm" onClick={() => void remove(s)}>Delete</button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Panel>
    </>
  )
}

function SponsorForm(props: { sponsor: Sponsor | null; onDone: () => void }) {
  const [fields, setFields] = useState<SponsorFields>(props.sponsor ?? BLANK)
  const [saving, setSaving] = useState(false)
  const set = (key: keyof SponsorFields) => (e: { target: { value: string } }) => setFields({ ...fields, [key]: e.target.value })

  async function save(event: FormEvent) {
    event.preventDefault()
    setSaving(true)
    const result = props.sponsor ? await editSponsor(props.sponsor.id, fields) : await addSponsor(fields)
    setSaving(false)
    if (!result.ok) {
      toast(result.error)
      return
    }
    toast(props.sponsor ? 'Saved.' : 'Added.')
    props.onDone()
  }

  return (
    <Panel title={props.sponsor ? `Edit ${props.sponsor.name}` : 'Add a sponsor'}>
      <form className="panel-body stack" style={{ gap: 12 }} onSubmit={save}>
        <label className="field">Name<input className="input" maxLength={SPONSOR_LIMITS.name} value={fields.name} onChange={set('name')} placeholder="A company, family or person" /></label>
        <label className="field">What they give<input className="input" maxLength={SPONSOR_LIMITS.gives} value={fields.gives} onChange={set('gives')} placeholder="$1,000 a season, or 5% off parts" /></label>
        <label className="field">Their website<input className="input" type="url" maxLength={SPONSOR_LIMITS.link} value={fields.link} onChange={set('link')} placeholder="https://" /></label>
        <label className="field">Notes: what we do for them, like a logo on the robot<textarea className="input" rows={3} maxLength={SPONSOR_LIMITS.notes} value={fields.notes} onChange={set('notes')} /></label>
        <div className="toolbar">
          <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Saving…' : props.sponsor ? 'Save' : 'Add'}</button>
          <button type="button" className="btn" onClick={props.onDone}>Cancel</button>
        </div>
      </form>
    </Panel>
  )
}
