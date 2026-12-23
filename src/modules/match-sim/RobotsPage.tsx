import { useEffect, useRef, useState } from 'react'
import { useMemberNames } from '../../core/members'
import { navigate } from '../../core/router'
import { APP_ADDRESS } from '../../core/slack'
import { toast } from '../../core/toast'
import { Callout, PageHead, Panel } from '../../core/ui'
import { AdjustAll } from './Adjust'
import { choose, useChosen } from './chosen.ts'
import { canRemove, removeRobot, saveRobot, useSavedRobots } from './data'
import { ARCHETYPES, STARTERS, designFromLink, designToLink, readDesign, readDesignText, type Archetype, type Design } from './engine/design.ts'
import { currentGame } from './engine/games.ts'
import { GUIDE_ADDRESS, guide } from './engine/guide.ts'
import { average, trialMatch, type TrialMatch } from './engine/trial.ts'
import RobotCard from './RobotCard'
import { Turntable } from './view/scene.ts'

const TRIALS = 6

async function copy(text: string, done: string) {
  try {
    await navigator.clipboard.writeText(text)
    toast(done)
  } catch {
    toast("Couldn't copy. Your browser may be blocking it.")
  }
}

/** Reads the robot in an "add this robot" link, once, when the page opens. */
function fromLink(packed: string | null, chosen: Design): { design: Design; problem: string | null } {
  if (!packed) return { design: chosen, problem: null }
  const read = designFromLink(packed)
  return read.ok ? { design: read.value, problem: null } : { design: STARTERS[0], problem: read.error }
}

export default function RobotsPage(props: { added: string | null; onDrive: (design: Design) => void }) {
  const chosen = useChosen()
  const [start] = useState(() => fromLink(props.added, chosen))
  const [design, setDesign] = useState<Design>(start.design)
  const [pasted, setPasted] = useState('')
  const [problem, setProblem] = useState<string | null>(start.problem)
  const [saving, setSaving] = useState(false)
  const [trial, setTrial] = useState<TrialMatch[] | null>(null)
  const [testing, setTesting] = useState(false)
  const saved = useSavedRobots()
  const nameOf = useMemberNames()
  const checked = readDesign(design)

  function change(next: Design) {
    setDesign(next)
    setTrial(null)
  }

  function addPasted() {
    const read = readDesignText(pasted)
    if (!read.ok) {
      setProblem(read.error)
      return
    }
    change(read.value)
    setPasted('')
    setProblem(null)
    toast(`${read.value.name} is ready to drive. Save it to share it with the team.`)
  }

  async function save() {
    setSaving(true)
    const result = await saveRobot(design)
    setSaving(false)
    toast(result.ok ? `Saved ${result.value.name}. Everyone on the team can drive it now.` : result.error)
  }

  async function test() {
    if (!checked.ok) return
    setTesting(true)
    const done: TrialMatch[] = []
    for (let k = 0; k < TRIALS; k++) {
      // Let the page draw between matches.
      await new Promise((resolve) => setTimeout(resolve, 20))
      done.push(trialMatch(currentGame, checked.value, k))
      setTrial([...done])
    }
    setTesting(false)
  }

  function drive() {
    if (!checked.ok) return
    choose(checked.value)
    if (props.added) navigate('match-sim', 'robots')
    props.onDrive(checked.value)
  }

  const result = trial && average(trial)
  return (
    <>
      <PageHead title="Robots">Move the sliders, see how it does, and save the ones worth keeping. Any Claude can make one for you too.</PageHead>
      <div className="split">
        <Panel title={design.name || 'New robot'} aside={
          <select className="input" aria-label="Start from" value="" onChange={(e) => change(STARTERS[Number(e.target.value)])}>
            <option value="" disabled>Start from…</option>
            {STARTERS.map((d, i) => <option key={d.name} value={i}>{d.archetype}</option>)}
          </select>
        }>
          <Preview design={checked.ok ? checked.value : null} />
          <div className="panel-body">
            {!checked.ok && <p className="ms-problem" role="alert">{checked.error}</p>}
            <div className="toolbar">
              <button type="button" className="btn btn-primary" disabled={!checked.ok} onClick={drive}>Drive it</button>
              <button type="button" className="btn" disabled={!checked.ok || testing} onClick={() => void test()}>{testing ? `Testing ${(trial?.length ?? 0) + 1} of ${TRIALS}…` : 'Test it with bots'}</button>
              <button type="button" className="btn" disabled={!checked.ok || saving} onClick={() => void save()}>{saving ? 'Saving…' : 'Save for the team'}</button>
              <button type="button" className="btn" disabled={!checked.ok} onClick={() => void copy(`${APP_ADDRESS}#/match-sim/add/${designToLink(design)}`, 'Link copied. Whoever opens it gets this robot.')}>Copy link</button>
            </div>
            {result && trial && (
              <>
                <div className="stats ms-stats" aria-live="polite">
                  <div><strong>{result.fuel}</strong><span>fuel a match</span></div>
                  <div><strong>{result.climb}</strong><span>climb points</span></div>
                  <div><strong>{result.margin > 0 ? '+' : ''}{result.margin}</strong><span>average margin</span></div>
                </div>
                <p className="note">From {trial.length} bot {trial.length === 1 ? 'match' : 'matches'}, scoring {Math.min(...trial.map((t) => t.fuel))} to {Math.max(...trial.map((t) => t.fuel))} fuel. Use it to compare robots, not to predict real scores.</p>
              </>
            )}
          </div>
        </Panel>
        <Panel title="Add one from Claude">
          <div className="panel-body ms-stack">
            <ol className="steps">
              <li>Copy the instructions, and paste them into any Claude chat or agent with your idea.</li>
              <li>Paste its answer below.</li>
            </ol>
            <div className="toolbar">
              <button type="button" className="btn" onClick={() => void copy(guide(), 'Copied. Paste it into Claude and describe your robot.')}>Copy the instructions</button>
              <button type="button" className="btn" onClick={() => void copy(`Read ${GUIDE_ADDRESS} and make me a robot: `, 'Copied. For a Claude that can open web pages.')}>Copy a short prompt</button>
            </div>
            <label className="field" htmlFor="ms-paste">
              Claude's answer
              <textarea id="ms-paste" className="input mono" rows={6} value={pasted} onChange={(e) => setPasted(e.target.value)} placeholder='{ "name": "…" }' />
            </label>
            {problem && <p className="ms-problem" role="alert">{problem}</p>}
            <div className="toolbar">
              <button type="button" className="btn btn-primary" disabled={!pasted.trim()} onClick={addPasted}>Add this robot</button>
            </div>
          </div>
        </Panel>
      </div>
      <Panel title="Adjust it">
        <div className="panel-body ms-form">
          <label className="field" htmlFor="ms-name">Name<input id="ms-name" className="input" maxLength={40} value={design.name} onChange={(e) => change({ ...design, name: e.target.value })} /></label>
          <label className="field" htmlFor="ms-type">
            Type
            <select id="ms-type" className="input" value={design.archetype} onChange={(e) => change({ ...design, archetype: e.target.value as Archetype })}>
              {ARCHETYPES.map((a) => <option key={a}>{a}</option>)}
            </select>
          </label>
          <label className="field" htmlFor="ms-color">Color<input id="ms-color" type="color" className="input ms-color" value={design.color} onChange={(e) => change({ ...design, color: e.target.value })} /></label>
          <AdjustAll design={design} onChange={change} />
        </div>
      </Panel>
      {saved.length > 0 && (
        <>
          <h2 className="ms-heading">Saved by the team</h2>
          <div className="ms-cards">
            {saved.map((r) => (
              <RobotCard key={r.id} design={r.design} by={nameOf(r.created_by)}>
                <button type="button" className="btn btn-sm" onClick={() => { change(r.design); window.scrollTo({ top: 0 }) }}>Open</button>
                {canRemove(r) && <button type="button" className="btn btn-sm" onClick={() => { if (window.confirm(`Remove ${r.name} for everyone?`)) void removeRobot(r.id).then((done) => toast(done.ok ? 'Removed.' : done.error)) }}>Remove</button>}
              </RobotCard>
            ))}
          </div>
        </>
      )}
      <Callout title="What the simulator can't tell you">
        <span>It plays the numbers you give it. It doesn't check that a mechanism works, jams or breaks, and it leaves out fouls. It also won't add weight or cost for you when you turn everything up.</span>
      </Callout>
    </>
  )
}

function Preview(props: { design: Design | null }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const table = useRef<Turntable | null>(null)
  useEffect(() => {
    try {
      table.current = new Turntable(canvas.current!)
    } catch {
      // No 3D on this device. The numbers still work.
    }
    return () => {
      table.current?.dispose()
      table.current = null
    }
  }, [])
  const key = JSON.stringify(props.design)
  useEffect(() => {
    const design = JSON.parse(key) as Design | null
    if (design) table.current?.show(design)
  }, [key])
  return <canvas ref={canvas} className="ms-preview" aria-label="The robot, turning slowly" />
}
