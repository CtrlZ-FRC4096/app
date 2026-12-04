// The team page's "Over the matches" chart (#282): one of the team's numbers,
// match by match, with their average. The numbers come from teamTrend() in
// data.ts; this file only draws them, as plain SVG (no charting package).
//
// It's drawn in pixels at the panel's real width, so the text stays readable
// on a phone. Tap (or hover, or Tab to) a match to read its value above the
// chart, and "Show as table" lists every value.
import { useEffect, useRef, useState } from 'react'
import { Panel, Pick } from '../../core/ui'
import { chartTicks, trendMetrics, useTeamTrend, type TrendPoint } from './data'

const METRICS = trendMetrics()

/** Room around the plot, in pixels: numbers on the left, match labels and breakdown marks below. */
const PAD = { left: 34, right: 12, top: 12, bottom: 40 }
const PLOT_HEIGHT = 170
/** Match labels need about this much room each; past that, only some are labelled. */
const LABEL_ROOM = 34

/** 18 or 18.5: whole numbers stay whole. */
const show = (value: number) => (Number.isInteger(value) ? String(value) : value.toFixed(1))

/** What went wrong in a match, in words, or '' if nothing. */
function trouble(point: TrendPoint): string {
  return [point.brokeDown && 'Broke down', point.died && 'Died', point.brownedOut && 'Browned out'].filter(Boolean).join(', ')
}

/** The width of an element, kept up to date as it changes. Starts at `start` (also what tests see). */
function useWidth(start: number) {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(start)
  useEffect(() => {
    const element = ref.current
    if (!element || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => { setWidth(element.clientWidth || start) })
    observer.observe(element)
    setWidth(element.clientWidth || start)
    return () => observer.disconnect()
  }, [start])
  return [ref, width] as const
}

export default function TeamTrend(props: { team: number }) {
  const [metricLabel, setMetricLabel] = useState(METRICS[0].label)
  const metric = METRICS.find((m) => m.label === metricLabel) ?? METRICS[0]
  const trend = useTeamTrend(props.team, metric)
  const [asTable, setAsTable] = useState(false)
  const enough = trend.points.length >= 2
  return (
    <Panel
      title="Over the matches"
      aside={enough && (
        <button type="button" className="btn btn-sm" aria-pressed={asTable} onClick={() => setAsTable(!asTable)}>
          {asTable ? 'Show as chart' : 'Show as table'}
        </button>
      )}
    >
      <div className="panel-body" style={{ display: 'grid', gap: 10 }}>
        <Pick label="What to chart" options={METRICS.map((m) => m.label)} value={metric.label} onChange={setMetricLabel} />
        {!enough ? (
          <p className="note" style={{ margin: 0 }}>Not enough matches to chart yet: it needs 2 or more.</p>
        ) : asTable ? (
          <TrendTable points={trend.points} label={metric.label} />
        ) : (
          <TrendChart points={trend.points} average={trend.average ?? 0} label={metric.label} fixedTop={metric.key === 'driverSkill' ? 5 : null} />
        )}
        {enough && trend.points.some((p) => p.scouts > 1) && (
          <p className="note" style={{ margin: 0 }}>When two scouts watched them in the same match, their numbers are averaged.</p>
        )}
      </div>
    </Panel>
  )
}

function TrendChart(props: { points: TrendPoint[]; average: number; label: string; fixedTop: number | null }) {
  const { points, average } = props
  const [ref, width] = useWidth(600)
  const [picked, setPicked] = useState<number | null>(null)
  const chosen = Math.min(picked ?? points.length - 1, points.length - 1)

  const plotWidth = Math.max(width - PAD.left - PAD.right, 60)
  const step = plotWidth / points.length
  const x = (i: number) => PAD.left + (i + 0.5) * step
  // A fixed scale (driver skill, 1 to 5) shows every step; anything else gets clean steps up to its highest value.
  const ticks = props.fixedTop ? Array.from({ length: props.fixedTop + 1 }, (_, i) => i) : chartTicks(Math.max(...points.map((p) => p.value), average))
  const top = ticks[ticks.length - 1]
  const y = (value: number) => PAD.top + PLOT_HEIGHT * (1 - value / top)
  const bottom = PAD.top + PLOT_HEIGHT
  const height = bottom + PAD.bottom
  // Label every match if there's room, else every few, and always the last.
  const every = Math.ceil(LABEL_ROOM / step)
  const labelled = (i: number) => i === points.length - 1 || (i % every === 0 && points.length - 1 - i >= every)
  const point = points[chosen]
  const anyTrouble = points.some((p) => trouble(p))

  return (
    <div ref={ref} style={{ display: 'grid', gap: 6 }}>
      <p aria-live="polite" style={{ margin: 0 }}>
        <span className="note">{`Q${point.match} · ${props.label} `}</span>
        <strong>{show(point.value)}</strong>
        {trouble(point) && <span className="note" style={{ color: 'var(--crit)' }}>{` · ${trouble(point)}`}</span>}
      </p>
      <svg width={width} height={height} role="img" aria-label={`${props.label} in each match, with their average of ${show(average)}`} style={{ display: 'block', maxWidth: '100%', touchAction: 'manipulation' }}>
        {/* Gridlines and the numbers up the side. */}
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} stroke="var(--line)" strokeWidth={1} />
            <text x={PAD.left - 6} y={y(t)} fontSize={12} fill="var(--muted)" textAnchor="end" dominantBaseline="central" style={{ fontVariantNumeric: 'tabular-nums' }}>{t}</text>
          </g>
        ))}
        {/* Their average: a reference line, labelled, not a gridline. */}
        <line x1={PAD.left} x2={width - PAD.right} y1={y(average)} y2={y(average)} stroke="var(--muted)" strokeWidth={1} strokeDasharray="4 4" />
        <text x={width - PAD.right} y={y(average) - 5} fontSize={12} fill="var(--muted)" textAnchor="end">{`Avg ${show(average)}`}</text>
        {/* Where the reader's looking. */}
        <line x1={x(chosen)} x2={x(chosen)} y1={PAD.top} y2={bottom} stroke="var(--muted)" strokeWidth={1} opacity={0.5} />
        <polyline points={points.map((p, i) => `${x(i)},${y(p.value)}`).join(' ')} fill="none" stroke="var(--blue)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        {points.map((p, i) => (
          <circle key={p.match} cx={x(i)} cy={y(p.value)} r={i === chosen ? 6 : 4} fill="var(--blue)" stroke="var(--surface)" strokeWidth={2} />
        ))}
        {/* Match labels, and a mark under a match where something went wrong. */}
        {points.map((p, i) => (
          <g key={p.match}>
            {labelled(i) && <text x={x(i)} y={bottom + 16} fontSize={12} fill={i === chosen ? 'var(--ink)' : 'var(--muted)'} fontWeight={i === chosen ? 700 : 400} textAnchor="middle">{`Q${p.match}`}</text>}
            {trouble(p) && <path d={`M ${x(i)} ${bottom + 24} l 5 9 h -10 z`} fill="var(--crit)" />}
          </g>
        ))}
        {/* Tap targets: each match's whole column, at least 24px wide. */}
        {points.map((p, i) => (
          <rect
            key={p.match}
            x={x(i) - Math.max(step, 24) / 2}
            y={0}
            width={Math.max(step, 24)}
            height={height}
            fill="transparent"
            tabIndex={0}
            role="button"
            aria-label={`Q${p.match}: ${props.label} ${show(p.value)}${trouble(p) ? `, ${trouble(p).toLowerCase()}` : ''}`}
            aria-pressed={i === chosen}
            onPointerEnter={() => setPicked(i)}
            onPointerDown={() => setPicked(i)}
            onFocus={() => setPicked(i)}
            style={{ outline: 'none', cursor: 'pointer' }}
          />
        ))}
      </svg>
      {anyTrouble && (
        <span className="note" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <svg width={10} height={9} aria-hidden="true"><path d="M 5 0 l 5 9 h -10 z" fill="var(--crit)" /></svg>
          Broke down, died or browned out
        </span>
      )}
    </div>
  )
}

/** The same numbers as a table: every value, readable without tapping. */
function TrendTable(props: { points: TrendPoint[]; label: string }) {
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Match</th>
            <th className="num">{props.label}</th>
            <th>Notes</th>
          </tr>
        </thead>
        <tbody>
          {props.points.map((p) => (
            <tr key={p.match}>
              <td>{`Q${p.match}`}</td>
              <td className="num">{show(p.value)}</td>
              <td>{[trouble(p), p.scouts > 1 && `${p.scouts} scouts, averaged`].filter(Boolean).join(' · ')}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
