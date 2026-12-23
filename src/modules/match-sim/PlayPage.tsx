import { useState } from 'react'
import { useMemberNames } from '../../core/members'
import { href } from '../../core/router'
import { PageHead, Panel } from '../../core/ui'
import { QuickAdjust } from './Adjust'
import { choose, useChosen } from './chosen.ts'
import { matchServer, useSavedRobots } from './data'
import { STARTERS, type Design } from './engine/design.ts'
import { currentGame } from './engine/games.ts'
import RobotCard from './RobotCard'
import { KEYS } from './view/controls.ts'

export default function PlayPage(props: { code: string; onAlone: (design: Design, bots: boolean) => void; onTogether: (design: Design, code: string) => void }) {
  const chosen = useChosen()
  const saved = useSavedRobots()
  const nameOf = useMemberNames()
  const [code, setCode] = useState(props.code.toUpperCase())
  // The robot this one was adjusted from, to go back to.
  const original = [...saved.map((r) => r.design), ...STARTERS].find((d) => d.name === chosen.name)
  const same = (d: Design) => JSON.stringify(d) === JSON.stringify(chosen)

  return (
    <>
      <PageHead title="Match simulator">
        Pick a robot and play a full {currentGame.year} {currentGame.name} match in your browser. Bots fill the empty spots.
      </PageHead>
      <Panel title={`Drive ${chosen.name}`}>
        <div className="panel-body ms-start">
          <div className="toolbar">
            <button type="button" className="btn btn-primary btn-lg" onClick={() => props.onAlone(chosen, true)}>Play now</button>
            <button type="button" className="btn btn-lg" onClick={() => props.onAlone(chosen, false)}>Practice with no other robots</button>
          </div>
          <details className="ms-adjust" open>
            <summary>Adjust {chosen.name}</summary>
            <QuickAdjust design={chosen} onChange={choose} />
            <div className="toolbar">
              {original && !same(original) && <button type="button" className="btn btn-sm" onClick={() => choose(original)}>Undo my changes</button>}
              <a href={href('match-sim', 'robots')}>All the settings</a>
            </div>
          </details>
          {matchServer ? (
            <form className="toolbar" onSubmit={(e) => { e.preventDefault(); props.onTogether(chosen, code.trim()) }}>
              <button type="button" className="btn" onClick={() => props.onTogether(chosen, '')}>Start an online match</button>
              <span className="muted">or</span>
              <input className="input ms-code" aria-label="Match code" placeholder="Code" maxLength={4} autoCapitalize="characters" autoComplete="off" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} />
              <button type="submit" className="btn" disabled={code.trim().length !== 4}>Join</button>
            </form>
          ) : (
            <p className="note">Playing together needs the match server, which isn't connected yet. A mentor can set it up: see sim-server/README.md.</p>
          )}
        </div>
      </Panel>
      <h2 className="ms-heading">Pick a robot</h2>
      <div className="ms-cards">
        {saved.map((r) => <RobotCard key={r.id} design={r.design} by={nameOf(r.created_by)} chosen={r.design.name === chosen.name} onChoose={() => choose(r.design)} />)}
        {STARTERS.map((d) => <RobotCard key={d.name} design={d} chosen={d.name === chosen.name} onChoose={() => choose(d)} />)}
      </div>
      <p><a href={href('match-sim', 'robots')}>Make or add a robot</a></p>
      <Panel title="Controls">
        <div className="panel-body ms-keys">
          {KEYS.map(([keys, what]) => (
            <span key={keys}><span>{keys.split(' ').map((k) => <kbd key={k}>{k}</kbd>)}</span> {what}</span>
          ))}
          <p className="note">A game controller works too: sticks to drive and turn, left trigger to pick up, right trigger to shoot, Y to climb. On a phone, turn it sideways and use the buttons on the screen.</p>
        </div>
      </Panel>
    </>
  )
}
