import type { ReactNode } from 'react'
import { fitsTrench, type Design } from './engine/design.ts'

/** A robot in a list: what it's good at, in four numbers. */
export default function RobotCard(props: { design: Design; by?: string; chosen?: boolean; onChoose?: () => void; children?: ReactNode }) {
  const { design: d } = props
  const facts: [string, string][] = [
    ['Holds', String(d.capacity)],
    ['Shoots', `${d.shooter.perSecond}/s`],
    ['Speed', `${d.speed} m/s`],
    ['Climb', d.climb.level ? `Level ${d.climb.level}` : 'None'],
  ]
  const body = (
    <>
      <span className="ms-card-top">
        <span className="ms-swatch" style={{ background: d.color }} />
        <strong>{d.name}</strong>
        <span className="note">{d.archetype}</span>
      </span>
      <span className="ms-facts">
        {facts.map(([label, value]) => (
          <span key={label}><span className="note">{label}</span> {value}</span>
        ))}
      </span>
      <span className="note">{d.notes || (fitsTrench(d) ? 'Fits the trench.' : 'Goes over the bump.')}{props.by && ` By ${props.by}.`}</span>
    </>
  )
  return (
    <div className={`panel ms-card${props.chosen ? ' ms-chosen' : ''}`}>
      {props.onChoose ? <button type="button" className="ms-card-main" aria-pressed={props.chosen} onClick={props.onChoose}>{body}</button> : <div className="ms-card-main">{body}</div>}
      {props.children && <div className="ms-card-actions">{props.children}</div>}
    </div>
  )
}
