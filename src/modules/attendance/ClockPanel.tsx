import { useState } from 'react'
import { plural } from '../../core/format'
import { toast } from '../../core/toast'
import { Panel } from '../../core/ui'
import { clock, clockEveryoneOut, useMyClock, useWhosHere } from './data'
import { teamClock } from './time'

/**
 * Clocking yourself in and out at a meeting. Everyone sees this. It's the
 * same as checking in with Jibble: the time counts toward hours and points.
 */
export function ClockPanel() {
  const { here, since } = useMyClock()
  const [busy, setBusy] = useState(false)

  async function tap() {
    setBusy(true)
    const result = await clock(here ? 'out' : 'in')
    setBusy(false)
    toast(result.ok ? (here ? `Clocked out at ${teamClock(result.value.at)}. See you next time!` : `Clocked in at ${teamClock(result.value.at)}.`) : result.error)
  }

  return (
    <Panel title="Clock in">
      <div className="panel-body toolbar">
        <button type="button" className={'btn btn-lg' + (here ? '' : ' btn-primary')} disabled={busy} onClick={() => void tap()}>
          {here ? 'Clock out' : 'Clock in'}
        </button>
        <span className="note" aria-live="polite">
          {here && since ? <>You're here since <strong>{teamClock(since)}</strong>. Clock out when you leave.</> : "Tap when you get to the shop, and again when you leave."}
        </span>
      </div>
    </Panel>
  )
}

/** Mentors and admins: who's clocked in right now, and clocking everyone out at the end of the night. */
export function HereNowPanel() {
  const here = useWhosHere()
  const [busy, setBusy] = useState(false)

  async function everyoneOut() {
    if (!window.confirm(`Clock out ${plural(here.length, 'person', 'people')} now?`)) return
    setBusy(true)
    const result = await clockEveryoneOut()
    setBusy(false)
    toast(result.ok ? `Clocked out ${plural(result.value, 'person', 'people')}.` : result.error)
  }

  return (
    <Panel
      title={`Here now (${here.length})`}
      aside={
        here.length > 0 && (
          <button type="button" className="btn btn-sm" disabled={busy} onClick={() => void everyoneOut()}>
            Clock everyone out
          </button>
        )
      }
    >
      {here.length === 0 ? (
        <p className="panel-body muted">Nobody's clocked in right now.</p>
      ) : (
        <div className="row-list">
          {here.map(({ person, since }) => (
            <div key={person.id}>
              <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{person.name}</span>
              <span className="note" style={{ marginLeft: 'auto' }}>since {teamClock(since)}</span>
            </div>
          ))}
        </div>
      )}
    </Panel>
  )
}
