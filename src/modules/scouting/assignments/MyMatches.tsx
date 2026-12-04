// My matches (#285), at the top of the match form: the scout's next
// assigned match, with a button that fills in the form for it, and every
// match they're assigned. Scouts with no assignments don't see it.
import { Pill } from '../../../core/ui'
import type { Position } from '../data'
import { useMyMatches, type MyMatch } from './data'

const STATE_WORDS: Record<MyMatch['state'], string> = { upcoming: 'Coming up', done: 'Saved', played: 'Played, not saved here' }

/** "Q12 · Red 2 · Team 254", or "Q12 · Red 2" while the schedule doesn't say. */
function describe(m: MyMatch): string {
  return `Q${m.match} · ${m.position}${m.team ? ` · Team ${m.team}` : ''}`
}

export default function MyMatches(props: {
  /** The match and position the form is filled in for now. */
  match: string
  position: Position | ''
  /** Fill in the form: the match number, the position and the team (null if the schedule doesn't say). */
  onStart: (match: number, position: Position, team: number | null) => void
}) {
  const mine = useMyMatches()
  if (mine.length === 0) return null
  const next = mine.find((m) => m.state === 'upcoming')
  const filledIn = next !== undefined && props.match === String(next.match) && props.position === next.position
  const left = mine.filter((m) => m.state === 'upcoming').length

  return (
    <div className="field" style={{ gap: 8, padding: 12, border: '1px solid var(--line)', borderRadius: 'var(--radius)', background: 'var(--surface-2)' }}>
      {next ? (
        <>
          <span className="note">Your next match</span>
          <strong style={{ fontSize: 18 }}>{describe(next)}</strong>
          <div>
            <button type="button" className={filledIn ? 'btn' : 'btn btn-primary'} style={{ minHeight: 44 }} disabled={filledIn}
              onClick={() => props.onStart(next.match, next.position, next.team)}>
              {filledIn ? 'Filled in below' : 'Scout this match'}
            </button>
          </div>
        </>
      ) : (
        <strong>You've done all your assigned matches. Thanks!</strong>
      )}
      <details>
        <summary style={{ cursor: 'pointer', minHeight: 32 }}>{`All my matches (${mine.length}, ${left} to go)`}</summary>
        <ul style={{ margin: '6px 0 0', padding: 0, listStyle: 'none', display: 'grid', gap: 6 }}>
          {mine.map((m) => (
            <li key={`${m.match}-${m.position}`} style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
              <span>{describe(m)}</span>
              <Pill tone={m.state === 'done' ? 'ok' : m.state === 'played' ? 'warn' : 'info'}>{STATE_WORDS[m.state]}</Pill>
            </li>
          ))}
        </ul>
      </details>
    </div>
  )
}
