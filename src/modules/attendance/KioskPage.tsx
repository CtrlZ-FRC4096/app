import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { isLive } from '../../core/supabase'
import { toast } from '../../core/toast'
import { PageHead, Panel } from '../../core/ui'
import { DEMO_KIOSK_PIN, kioskClock, kioskList, useKioskPin, type KioskPerson } from './data'
import { teamClock } from './time'

/** How often the list checks for people clocking in on their phones, in ms. */
const REFRESH_MS = 30_000

/**
 * The shop kiosk, at #/kiosk: no sign-in, just the PIN a mentor set on the
 * Team attendance page. This computer remembers it. Tap your name to clock in,
 * and tap it again to clock out.
 */
export default function KioskPage() {
  const [pin, setPin] = useKioskPin()
  const [people, setPeople] = useState<KioskPerson[] | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [busy, setBusy] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (!pin) return
    const result = await kioskList(pin)
    if (result.ok) {
      setPeople(result.value)
      setProblem(null)
    } else if (result.error === 'Wrong PIN.') {
      // A mentor changed the PIN: ask for the new one.
      setPin('')
      setPeople(null)
      setProblem('The kiosk PIN changed. Enter the new one.')
    } else {
      setProblem(result.error)
    }
  }, [pin, setPin])

  useEffect(() => {
    void load()
    const timer = window.setInterval(() => { void load() }, REFRESH_MS)
    return () => window.clearInterval(timer)
  }, [load])

  if (!pin) return <PinForm problem={problem} onPin={(next) => { setProblem(null); setPin(next) }} />

  async function tap(person: KioskPerson) {
    setBusy(person.id)
    const result = await kioskClock(pin, person.id)
    setBusy(null)
    if (!result.ok) {
      toast(result.error)
      return
    }
    const first = person.name.split(' ')[0]
    toast(result.value.direction === 'in' ? `${first} clocked in at ${teamClock(result.value.at)}.` : `${first} clocked out at ${teamClock(result.value.at)}. See you next time!`)
    setSearch('')
    await load()
  }

  const wanted = search.trim().toLowerCase()
  const shown = (people ?? []).filter((p) => p.name.toLowerCase().includes(wanted))
  const hereCount = (people ?? []).filter((p) => p.here_since).length

  return (
    <>
      <PageHead title="Shop kiosk">Tap your name when you get here, and again when you leave.</PageHead>
      {problem && <p className="note" role="alert">{problem}</p>}
      <label className="field" htmlFor="kiosk-search">
        Find your name
        <input id="kiosk-search" className="input" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Start typing…" autoComplete="off" />
      </label>
      <Panel title={people ? `${hereCount} here now` : 'Loading…'}>
        {people && shown.length === 0 ? (
          <p className="panel-body muted">{people.length === 0 ? 'Nobody is on the kiosk yet. Ask a mentor.' : 'No names match.'}</p>
        ) : (
          <div className="panel-body" style={{ display: 'grid', gap: 10, gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 180px), 1fr))' }}>
            {shown.map((person) => (
              <button
                key={person.id}
                type="button"
                className={'btn btn-lg' + (person.here_since ? ' btn-primary' : '')}
                style={{ flexDirection: 'column', justifySelf: 'stretch', minHeight: 72 }}
                disabled={busy !== null}
                aria-pressed={person.here_since !== null}
                onClick={() => void tap(person)}
              >
                <span style={{ overflowWrap: 'anywhere' }}>{person.name}</span>
                <span style={{ fontSize: 13, fontWeight: 400 }}>{busy === person.id ? '…' : person.here_since ? `Here since ${teamClock(person.here_since)}` : 'Tap to clock in'}</span>
              </button>
            ))}
          </div>
        )}
      </Panel>
      <div className="toolbar">
        <button type="button" className="link-btn" onClick={() => setPin('')}>Lock the kiosk</button>
        <span className="note">Asks for the PIN again on this computer.</span>
      </div>
    </>
  )
}

/** Asking for the kiosk PIN, once per computer. */
function PinForm(props: { problem: string | null; onPin: (pin: string) => void }) {
  const [typed, setTyped] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [checking, setChecking] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    setChecking(true)
    const result = await kioskList(typed)
    setChecking(false)
    if (result.ok) props.onPin(typed)
    else setError(result.error)
  }

  return (
    <form className="signin" onSubmit={submit} aria-label="Kiosk PIN">
      <PageHead title="Shop kiosk">A mentor sets this computer up once with the kiosk PIN. After that, people tap their name to clock in and out.</PageHead>
      {(error ?? props.problem) && <p className="note" role="alert">{error ?? props.problem}</p>}
      <label className="field" htmlFor="kiosk-pin">
        Kiosk PIN
        <input id="kiosk-pin" className="input" type="password" inputMode="numeric" autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value.replace(/\D/g, ''))} />
      </label>
      {!isLive && <span className="note">Demo mode: the PIN is {DEMO_KIOSK_PIN} until a mentor changes it.</span>}
      <button type="submit" className="btn btn-primary btn-lg" disabled={checking || typed.length === 0}>{checking ? 'Checking…' : 'Start the kiosk'}</button>
    </form>
  )
}
