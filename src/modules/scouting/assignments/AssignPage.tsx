// Assign scouts (#285), for the strategy team and mentors, at
// #/scouting/assign: pick who's scouting and which matches, and make a
// rotation; then change any one match and position. The rules and saving
// are in ./data.ts.
import { useMemo, useState, type FormEvent } from 'react'
import { useMemberNames, useMembers } from '../../../core/members'
import { toast } from '../../../core/toast'
import { PageHead, Panel, PeoplePicker } from '../../../core/ui'
import { POSITIONS, useSavedSchedule, type Position } from '../data'
import { DEFAULT_SHIFT, checkRotation, saveRotation, setAssignment, useAssignments, type Assignment } from './data'

const NUMBER_BOX = { width: '8ch', minHeight: 46, fontSize: 16 }

export default function AssignPage() {
  const assignments = useAssignments()
  const names = useMemberNames()
  // Each scout's count, most first, so it's easy to see the rotation is fair.
  const counts = useMemo(() => {
    const count = new Map<string, number>()
    for (const a of assignments) count.set(a.member_id, (count.get(a.member_id) ?? 0) + 1)
    return [...count].sort((a, b) => b[1] - a[1])
  }, [assignments])
  const matches = useMemo(() => [...new Set(assignments.map((a) => a.match_number))], [assignments])

  return (
    <>
      <PageHead title="Assign scouts">
        Make a rotation for the matches, then change any one. Each scout sees their matches on the match form, and it fills in the robot for them.
      </PageHead>
      <RotationForm />
      <Panel title="Who's scouting what" aside={<span className="note">{matches.length === 0 ? 'Nothing assigned yet' : `${matches.length} matches`}</span>}>
        <div className="panel-body" style={{ display: 'grid', gap: 10 }}>
          {counts.length > 0 && (
            <p className="note" style={{ margin: 0 }}>{counts.map(([id, n]) => `${names(id)} ${n}`).join(' · ')}</p>
          )}
          {matches.length === 0 && <p className="note" style={{ margin: 0 }}>Make a rotation above to start.</p>}
          {matches.map((match) => (
            <MatchRow key={match} match={match} assigned={assignments.filter((a) => a.match_number === match)} />
          ))}
        </div>
      </Panel>
    </>
  )
}

/** Pick who's scouting, the matches and the shift length, and make the rotation. */
function RotationForm() {
  const members = useMembers()
  const assignments = useAssignments()
  const schedule = useSavedSchedule()
  const lastScheduled = Math.max(0, ...(schedule?.matches ?? []).filter((m) => m.comp_level === 'qm').map((m) => m.match_number))
  const [scouts, setScouts] = useState<string[]>([])
  const [first, setFirst] = useState('1')
  const [last, setLast] = useState(lastScheduled > 0 ? String(lastScheduled) : '')
  const [shift, setShift] = useState(String(DEFAULT_SHIFT))
  const [busy, setBusy] = useState(false)

  const pool = members.filter((m) => m.active)
  const chosen = scouts.map((id) => pool.find((m) => m.id === id)).filter((m) => m !== undefined)

  async function make(event: FormEvent) {
    event.preventDefault()
    const [from, to, every] = [Number(first), Number(last), Number(shift)]
    const problem = checkRotation(scouts, from, to, every)
    if (problem) return toast(problem)
    const replaced = assignments.filter((a) => a.match_number >= from && a.match_number <= to).length
    if (replaced > 0 && !window.confirm(`This replaces the ${replaced} assignments already made for Q${from} to Q${to}. Make the new rotation?`)) return
    setBusy(true)
    const result = await saveRotation(scouts, from, to, every)
    setBusy(false)
    toast(result.ok ? `Assigned ${result.value} spots in Q${from} to Q${to}.` : result.error)
  }

  return (
    <Panel title="Make a rotation">
      <form className="panel-body" style={{ display: 'grid', gap: 12 }} onSubmit={make}>
        <div className="field">
          Who's scouting, in order
          <PeoplePicker findId="assign-find" chosen={chosen} pool={pool} disabled={busy}
            onAdd={(id) => setScouts((list) => [...list, id])} onRemove={(id) => setScouts((list) => list.filter((s) => s !== id))} />
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
          <label className="field" htmlFor="assign-first">
            First match
            <input id="assign-first" className="input" style={NUMBER_BOX} inputMode="numeric" value={first} onChange={(e) => setFirst(e.target.value)} />
          </label>
          <label className="field" htmlFor="assign-last">
            Last match
            <input id="assign-last" className="input" style={NUMBER_BOX} inputMode="numeric" value={last} onChange={(e) => setLast(e.target.value)} placeholder="60" />
          </label>
          <label className="field" htmlFor="assign-shift">
            Matches per shift
            <input id="assign-shift" className="input" style={NUMBER_BOX} inputMode="numeric" value={shift} onChange={(e) => setShift(e.target.value)} />
          </label>
        </div>
        <p className="note" style={{ margin: 0 }}>
          Each shift, the next scouts in the list take one robot each and keep it for the whole shift, then hand over, so everyone gets breaks.
          {lastScheduled > 0 ? ` The schedule has ${lastScheduled} qualification matches.` : ' Last match fills in once the schedule is out.'}
        </p>
        <div>
          <button type="submit" className="btn btn-primary" style={{ minHeight: 44 }} disabled={busy}>{busy ? 'Making it…' : 'Make rotation'}</button>
        </div>
      </form>
    </Panel>
  )
}

/** One match: who's on each robot, folded up, with a box per position to change it. */
function MatchRow(props: { match: number; assigned: Assignment[] }) {
  const names = useMemberNames()
  const members = useMembers().filter((m) => m.active)
  const who = (position: Position) => props.assigned.find((a) => a.position === position)?.member_id ?? ''

  async function change(position: Position, memberId: string) {
    const result = await setAssignment(props.match, position, memberId || null)
    if (!result.ok) toast(result.error)
  }

  return (
    <details style={{ borderTop: '1px solid var(--line)', paddingTop: 8 }}>
      <summary style={{ cursor: 'pointer', minHeight: 32 }}>
        <strong>{`Q${props.match}`}</strong>
        <span className="note">{` · ${props.assigned.length} of 6 · ${props.assigned.map((a) => names(a.member_id).split(' ')[0]).join(', ')}`}</span>
      </summary>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8, marginTop: 8 }}>
        {POSITIONS.map((position) => (
          <label key={position} className="field" htmlFor={`assign-${props.match}-${position}`}>
            {position}
            <select id={`assign-${props.match}-${position}`} className="input" style={{ minHeight: 44, fontSize: 16 }}
              value={who(position)} onChange={(e) => void change(position, e.target.value)}>
              <option value="">Nobody</option>
              {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </label>
        ))}
      </div>
    </details>
  )
}
