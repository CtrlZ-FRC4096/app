import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { toast } from '../../core/toast'
import type { Seat } from './engine/protocol.ts'
import { CAMERAS, Scene } from './view/scene.ts'
import { Controls, KEYS } from './view/controls.ts'
import type { Hud, Session } from './view/session.ts'

const SIDES = ['Blue', 'Red'] as const
const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`

/** The match itself, filling the window: the 3D picture, the score, and the lobby or pause menu on top. */
export default function Arena(props: { session: Session; onLeave: (problem?: string) => void }) {
  const { session, onLeave } = props
  const canvas = useRef<HTMLCanvasElement>(null)
  const controls = useRef<Controls | null>(null)
  const leave = useRef(onLeave)
  const [hud, setHud] = useState<Hud | null>(null)
  const [paused, setPaused] = useState(false)
  const [camera, setCamera] = useState(0)
  const [, redraw] = useState(0)
  const cameraNow = useRef(0)
  const alone = session.lobby?.room === '' || !session.lobby
  useEffect(() => {
    leave.current = onLeave
  })

  useEffect(() => {
    let scene: Scene
    try {
      scene = new Scene(canvas.current!)
    } catch {
      leave.current("This browser can't show 3D pictures, which the simulator needs. Try Chrome, Edge or Safari on another device.")
      return
    }
    const input = new Controls((tap) => {
      if (tap === 'camera') {
        cameraNow.current = (cameraNow.current + 1) % CAMERAS.length
        setCamera(cameraNow.current)
      } else setPaused((p) => !p)
    })
    controls.current = input
    let lastProblem = ''
    const stopListening = session.listen({
      change: () => redraw((n) => n + 1),
      problem: (text) => {
        lastProblem = text
        if (session.lobby) toast(text)
      },
      closed: () => leave.current(lastProblem),
    })
    let frame = 0
    let next = 0
    const loop = (now: number) => {
      frame = requestAnimationFrame(loop)
      scene.camera = cameraNow.current
      const dt = session.frame(input.read(scene.facing)) ?? 0
      scene.draw(session, dt)
      if (now > next) {
        next = now + 100
        setHud(session.hud())
      }
    }
    frame = requestAnimationFrame(loop)
    // Keep the page behind from scrolling.
    document.body.classList.add('ms-playing')
    return () => {
      cancelAnimationFrame(frame)
      document.body.classList.remove('ms-playing')
      input.dispose()
      scene.dispose()
      stopListening()
    }
  }, [session])

  useEffect(() => {
    session.pause(paused)
  }, [session, paused])

  const playing = session.lobby?.playing ?? false
  const mine = session.mine >= 0 ? session.lineup[session.mine] : null
  return (
    <div className="ms-arena">
      <canvas ref={canvas} aria-label="The match" />
      {!session.lobby && <p className="ms-wait" role="status">Connecting…</p>}
      {hud && (
        <div className="ms-hud">
          {([0, 1] as const).map((a) => (
            <div key={a} className={`ms-score ms-side-${a}`}>
              <strong>{hud.score[a].total}</strong>
              <span>{hud.status[a].text}</span>
            </div>
          ))}
          <div className="ms-clock"><strong>{hud.phase === 'Get ready' ? 'Ready' : clock(hud.secondsLeft)}</strong><span>{hud.phase}</span></div>
        </div>
      )}
      {hud?.mine && !hud.over && (
        <div className="ms-mine">
          <span className="ms-fuel"><b>{hud.mine.held}</b> of {hud.mine.capacity} fuel · {hud.mine.volts.toFixed(1)} V<i style={{ width: `${(hud.mine.held / hud.mine.capacity) * 100}%` }} /></span>
          <span role="status">{hud.mine.note}</span>
        </div>
      )}
      <div className="ms-corner">
        <button type="button" onClick={() => { cameraNow.current = (cameraNow.current + 1) % CAMERAS.length; setCamera(cameraNow.current) }}>{CAMERAS[camera]} view</button>
        <button type="button" onClick={() => setPaused((p) => !p)}>{alone ? 'Pause' : 'Menu'}</button>
      </div>
      {mine && !hud?.over && <Touch controls={controls} climbs={mine.design.climb.level > 0} />}
      {hud?.delay != null && <span className="ms-delay">{Math.round(hud.delay)} ms</span>}

      {hud?.over && !paused && (
        <div className="ms-sheet" data-menu>
          <h2>{hud.score[0].total === hud.score[1].total ? 'Tie' : `${SIDES[hud.score[0].total > hud.score[1].total ? 0 : 1]} wins`}, {hud.score[0].total} to {hud.score[1].total}</h2>
          <Results hud={hud} />
          <div className="toolbar">
            {session.lobby?.host === session.lobby?.you && <button type="button" className="btn btn-primary" onClick={() => session.send({ t: 'start', bots: hud.robots.length > 1 })}>Play again</button>}
            <button type="button" className="btn" onClick={() => onLeave()}>{alone ? 'Change robot' : 'Leave'}</button>
          </div>
        </div>
      )}
      {paused && (
        <div className="ms-sheet" role="dialog" aria-label="Menu" data-menu>
          <h2>{alone ? 'Paused' : 'Menu'}</h2>
          <div className="ms-keys">{KEYS.map(([keys, what]) => <span key={keys}><span>{keys.split(' ').map((k) => <kbd key={k}>{k}</kbd>)}</span> {what}</span>)}</div>
          <div className="toolbar">
            <button type="button" className="btn btn-primary" autoFocus onClick={() => setPaused(false)}>Keep playing</button>
            {session.lobby?.host === session.lobby?.you && <button type="button" className="btn" onClick={() => { session.send({ t: 'start', bots: session.lineup.length > 1 }); setPaused(false) }}>Start over</button>}
            <button type="button" className="btn" onClick={() => onLeave()}>Leave</button>
          </div>
        </div>
      )}
      {session.lobby && !alone && !playing && !hud?.over && !paused && <LobbySheet session={session} onLeave={() => onLeave()} />}
    </div>
  )
}

function Results(props: { hud: Hud }) {
  const { hud } = props
  return (
    <div className="ms-results">
      {([0, 1] as const).map((a) => (
        <div key={a} className={`ms-side-${a}`}>
          <p><b>{SIDES[a]}</b> {hud.score[a].pieces} fuel + {hud.score[a].climb} climb</p>
          <ul>{hud.robots.filter((r) => r.alliance === a).map((r, i) => <li key={i} className={r.mine ? 'ms-me' : ''}><span>{r.driver}</span><span>{r.scored}</span></li>)}</ul>
        </div>
      ))}
    </div>
  )
}

function LobbySheet(props: { session: Session; onLeave: () => void }) {
  const { session } = props
  const lobby = session.lobby!
  const isHost = lobby.host === lobby.you
  const at = (seat: Seat) => lobby.players.find((p) => p.seat?.alliance === seat.alliance && p.seat.spot === seat.spot)
  const link = `${location.origin}${location.pathname}#/match-sim/join/${lobby.room}`
  return (
    <div className="ms-sheet" role="dialog" aria-label="Match lobby" data-menu>
      <h2>Match <span className="mono">{lobby.room}</span></h2>
      <p className="muted">Share the code or the link. Pick your spot, then the host starts the match.</p>
      <div className="ms-seats">
        {([0, 1] as const).map((alliance) => (
          <div key={alliance} className={`ms-side-${alliance}`}>
            <b>{SIDES[alliance]}</b>
            {[0, 1, 2].map((spot) => {
              const who = at({ alliance, spot })
              return who ? (
                <span key={spot} className={who.id === lobby.you ? 'ms-me' : ''}>{who.name}<small>{who.design.name}</small></span>
              ) : (
                <button key={spot} type="button" onClick={() => session.send({ t: 'sit', seat: { alliance, spot } })}>Sit here</button>
              )
            })}
          </div>
        ))}
      </div>
      {lobby.players.some((p) => !p.seat) && <p className="note">Watching: {lobby.players.filter((p) => !p.seat).map((p) => p.name).join(', ')}</p>}
      <div className="toolbar">
        {isHost && <button type="button" className="btn btn-primary" onClick={() => session.send({ t: 'start', bots: true })}>Start with bots</button>}
        {isHost && <button type="button" className="btn" onClick={() => session.send({ t: 'start', bots: false })}>Start without bots</button>}
        <button type="button" className="btn" onClick={() => void navigator.clipboard?.writeText(link).then(() => toast('Link copied.'), () => toast(link))}>Copy link</button>
        <button type="button" className="btn" onClick={() => session.send({ t: 'sit', seat: null })}>Just watch</button>
        <button type="button" className="btn" onClick={props.onLeave}>Leave</button>
      </div>
      {!isHost && <p className="note" role="status">Waiting for {lobby.players.find((p) => p.id === lobby.host)?.name} to start.</p>}
    </div>
  )
}

/** Sticks and buttons for phones and tablets. Hidden when there's a mouse. */
function Touch(props: { controls: React.RefObject<Controls | null>; climbs: boolean }) {
  const { controls } = props
  const stick = (move: (x: number, y: number) => void) => ({
    onPointerDown: (e: PointerEvent<HTMLDivElement>) => {
      e.currentTarget.setPointerCapture(e.pointerId)
      follow(e, move)
    },
    onPointerMove: (e: PointerEvent<HTMLDivElement>) => {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) follow(e, move)
    },
    onPointerUp: (e: PointerEvent<HTMLDivElement>) => letGo(e, move),
    onPointerCancel: (e: PointerEvent<HTMLDivElement>) => letGo(e, move),
  })
  const hold = (what: 'intake' | 'shoot' | 'climb') => {
    const press = (on: boolean) => () => controls.current?.set({ [what]: on })
    return { onPointerDown: press(true), onPointerUp: press(false), onPointerCancel: press(false), onPointerLeave: press(false), onContextMenu: (e: React.MouseEvent) => e.preventDefault() }
  }
  return (
    <div className="ms-touch">
      <div className="ms-stick" aria-label="Drive" {...stick((x, y) => controls.current?.set({ x, y }))}><i /></div>
      <div className="ms-buttons">
        {props.climbs && <button type="button" {...hold('climb')}>Climb</button>}
        <button type="button" {...hold('intake')}>Pick up</button>
        <button type="button" {...hold('shoot')}>Shoot</button>
      </div>
      <div className="ms-stick" aria-label="Turn" {...stick((x) => controls.current?.set({ turn: x }))}><i /></div>
    </div>
  )
}

function follow(e: PointerEvent<HTMLDivElement>, move: (x: number, y: number) => void) {
  const box = e.currentTarget.getBoundingClientRect()
  const r = box.width / 2
  let x = (e.clientX - box.left - r) / (r * 0.75)
  let y = (e.clientY - box.top - r) / (r * 0.75)
  const d = Math.max(1, Math.hypot(x, y))
  x /= d
  y /= d
  const knob = e.currentTarget.firstElementChild as HTMLElement
  knob.style.transform = `translate(${x * r * 0.55}px, ${y * r * 0.55}px)`
  move(x, y)
}
function letGo(e: PointerEvent<HTMLDivElement>, move: (x: number, y: number) => void) {
  ;(e.currentTarget.firstElementChild as HTMLElement).style.transform = ''
  move(0, 0)
}
