import { useEffect, useState, type FormEvent } from 'react'
import { plural } from '../../core/format'
import { toast } from '../../core/toast'
import { Panel } from '../../core/ui'
import { clock, clockEveryoneOut, kioskPinSetAt, setKioskPin, useMyClock, useWhosHere } from './data'
import { ago, teamClock } from './time'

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

/**
 * Mentors and admins: the shop kiosk's link, and setting its PIN. Anyone
 * with the link and the PIN can clock people in and out, and nothing else.
 */
export function KioskSetupPanel() {
  const [setAt, setSetAt] = useState<string | null | undefined>(undefined)
  const [pin, setPin] = useState('')
  const [saving, setSaving] = useState(false)
  const link = typeof location === 'undefined' ? '#/kiosk' : `${location.origin}${location.pathname}#/kiosk`

  useEffect(() => {
    void kioskPinSetAt().then((result) => setSetAt(result.ok ? result.value : null))
  }, [])

  async function save(event: FormEvent) {
    event.preventDefault()
    setSaving(true)
    const result = await setKioskPin(pin)
    setSaving(false)
    if (!result.ok) {
      toast(result.error)
      return
    }
    setPin('')
    setSetAt(new Date().toISOString())
    toast('Kiosk PIN saved. The shop computer will ask for the new one.')
  }

  return (
    <Panel title="Shop kiosk">
      <div className="panel-body" style={{ display: 'grid', gap: 12 }}>
        <span>
          Open <a href={link} style={{ overflowWrap: 'anywhere' }}>{link}</a> on the shop computer and enter the PIN once. People tap their
          name there to clock in and out, without their phone or signing in.
        </span>
        <span className="note">
          {setAt === undefined ? 'Checking the PIN…' : setAt ? `PIN last set ${ago(setAt)}. Anyone with the link and the PIN can clock people in and out, so keep it to the shop.` : "There's no PIN yet: set one to turn the kiosk on."}
        </span>
        <form className="toolbar" onSubmit={save} aria-label="Set the kiosk PIN">
          <label className="field" htmlFor="kiosk-new-pin">
            {setAt ? 'New PIN' : 'PIN'} (4 to 12 digits)
            <input
              id="kiosk-new-pin"
              className="input"
              type="password"
              inputMode="numeric"
              autoComplete="new-password"
              maxLength={12}
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
            />
          </label>
          <button type="submit" className="btn btn-primary" disabled={saving || pin.length < 4}>{saving ? 'Saving…' : setAt ? 'Change PIN' : 'Set PIN'}</button>
        </form>
      </div>
    </Panel>
  )
}
