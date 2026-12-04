// A line chart for scouting numbers, as plain SVG (no charting package):
// the team page's "Over the matches" (#282, one line) and Compare teams
// (#283, one line per team). It only draws: the numbers come from data.ts.
//
// - Drawn in pixels at its real width, so text stays readable on a phone.
// - Tap, hover or Tab to a column to pick it: a thin line marks it, and
//   `readout` says what's there, above the chart. The last column starts picked.
// - With 2 or more lines, each has its own colour and dot shape, a key under
//   the chart, and its name at the end of the line (unless the ends are too
//   close together to label, when the key does it), so no line is told apart
//   by colour alone.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { chartTicks, type DotShape } from './data'

/** One line on the chart. */
export interface ChartSeries {
  key: string
  /** For the key and the end of the line, like "9991". */
  name: string
  colour: string
  shape: DotShape
  /** One value per column, or null where this line has nothing (it stops there). */
  values: (number | null)[]
  /** Columns to mark underneath, like a match where it broke down (one line only). */
  flagged?: boolean[]
}

/** Room around the plot, in pixels: numbers on the left, column labels and marks below. */
const PAD = { left: 34, top: 12, bottom: 40 }
const PLOT_HEIGHT = 170
/** Column labels need about this much room each; past that, only some are labelled. */
const LABEL_ROOM = 34
/** End labels closer than this, in pixels, would overlap, so they're left to the key. */
const LABEL_GAP = 14

/** An SVG path for a dot of `shape`, about `r` across from its middle. */
function dotPath(shape: DotShape, cx: number, cy: number, r: number): string {
  if (shape === 'square') return `M ${cx - r * 0.85} ${cy - r * 0.85} h ${r * 1.7} v ${r * 1.7} h ${-r * 1.7} z`
  if (shape === 'triangle') return `M ${cx} ${cy - r * 1.1} L ${cx + r} ${cy + r * 0.75} L ${cx - r} ${cy + r * 0.75} z`
  if (shape === 'diamond') return `M ${cx} ${cy - r * 1.15} L ${cx + r * 1.15} ${cy} L ${cx} ${cy + r * 1.15} L ${cx - r * 1.15} ${cy} z`
  return `M ${cx - r} ${cy} a ${r} ${r} 0 1 0 ${r * 2} 0 a ${r} ${r} 0 1 0 ${-r * 2} 0 z`
}

/** A line's swatch for a key or a readout: a short stroke with its dot. */
export function SeriesKey(props: { colour: string; shape: DotShape }) {
  return (
    <svg width={22} height={12} aria-hidden="true" style={{ flexShrink: 0 }}>
      <line x1={1} x2={21} y1={6} y2={6} stroke={props.colour} strokeWidth={2} strokeLinecap="round" />
      <path d={dotPath(props.shape, 11, 6, 4)} fill={props.colour} stroke="var(--surface)" strokeWidth={1.5} />
    </svg>
  )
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

export default function LineChart(props: {
  /** What the chart shows, for screen readers. */
  label: string
  /** The columns' labels along the bottom, like "Q9" or "3rd". */
  columns: string[]
  /** Each column's name for screen readers, like "Q9" or "Their 3rd match". */
  columnName: (column: number) => string
  series: ChartSeries[]
  /** A dashed, labelled line across, like the team's average. */
  reference?: { value: number; label: string }
  /** The top of the scale, like 5 for driver skill. Otherwise clean steps up to the highest value. */
  fixedTop?: number | null
  /** What's in a column, shown above the chart when it's picked. */
  readout: (column: number) => ReactNode
  /** What a mark under a column means, for the key under the chart. */
  flagMeaning?: string
}) {
  const { columns, series } = props
  const [ref, width] = useWidth(600)
  const [picked, setPicked] = useState<number | null>(null)
  const chosen = Math.min(picked ?? columns.length - 1, columns.length - 1)
  const several = series.length > 1

  // Room on the right for each line's name at its end.
  const right = several ? 12 + 8 * Math.max(...series.map((s) => s.name.length)) : 12
  const plotWidth = Math.max(width - PAD.left - right, 60)
  const step = plotWidth / columns.length
  const x = (i: number) => PAD.left + (i + 0.5) * step
  const all = series.flatMap((s) => s.values.filter((v): v is number => v !== null))
  const ticks = props.fixedTop ? Array.from({ length: props.fixedTop + 1 }, (_, i) => i) : chartTicks(Math.max(...all, props.reference?.value ?? 0))
  const top = ticks[ticks.length - 1]
  const y = (value: number) => PAD.top + PLOT_HEIGHT * (1 - value / top)
  const bottom = PAD.top + PLOT_HEIGHT
  const height = bottom + PAD.bottom
  // Label every column if there's room, else every few, and always the last.
  const every = Math.ceil(LABEL_ROOM / step)
  const labelled = (i: number) => i === columns.length - 1 || (i % every === 0 && columns.length - 1 - i >= every)

  // Where each line ends, for its name. If two would overlap, the key names them instead.
  const ends = series.map((s) => {
    const last = s.values.reduce<number>((at, v, i) => (v !== null ? i : at), -1)
    return last < 0 ? null : { x: x(last), y: y(s.values[last] as number) }
  })
  const endLabels = several && ends.every((a, i) => ends.every((b, j) => i === j || !a || !b || Math.abs(a.y - b.y) >= LABEL_GAP || Math.abs(a.x - b.x) > step / 2))

  /** A line's points as runs with no gaps, so a missing value breaks the line. */
  const runs = (values: (number | null)[]) => {
    const out: string[][] = [[]]
    values.forEach((v, i) => (v === null ? out.push([]) : out[out.length - 1].push(`${x(i)},${y(v)}`)))
    return out.filter((run) => run.length > 0)
  }

  return (
    <div ref={ref} style={{ display: 'grid', gap: 6 }}>
      <div aria-live="polite">{props.readout(chosen)}</div>
      <svg width={width} height={height} role="img" aria-label={props.label} style={{ display: 'block', maxWidth: '100%', touchAction: 'manipulation' }}>
        {/* Gridlines and the numbers up the side. */}
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.left} x2={PAD.left + plotWidth} y1={y(t)} y2={y(t)} stroke="var(--line)" strokeWidth={1} />
            <text x={PAD.left - 6} y={y(t)} fontSize={12} fill="var(--muted)" textAnchor="end" dominantBaseline="central" style={{ fontVariantNumeric: 'tabular-nums' }}>{t}</text>
          </g>
        ))}
        {/* A reference, like their average: dashed and labelled, not a gridline. */}
        {props.reference && (
          <>
            <line x1={PAD.left} x2={PAD.left + plotWidth} y1={y(props.reference.value)} y2={y(props.reference.value)} stroke="var(--muted)" strokeWidth={1} strokeDasharray="4 4" />
            <text x={PAD.left + plotWidth} y={y(props.reference.value) - 5} fontSize={12} fill="var(--muted)" textAnchor="end">{props.reference.label}</text>
          </>
        )}
        {/* Where the reader's looking. */}
        <line x1={x(chosen)} x2={x(chosen)} y1={PAD.top} y2={bottom} stroke="var(--muted)" strokeWidth={1} opacity={0.5} />
        {series.map((s) => runs(s.values).map((run, r) => (
          <polyline key={`${s.key}-${r}`} points={run.join(' ')} fill="none" stroke={s.colour} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        )))}
        {series.map((s) => s.values.map((v, i) => v === null ? null : (
          <path key={`${s.key}-${i}`} d={dotPath(s.shape, x(i), y(v), i === chosen ? 6 : 4)} fill={s.colour} stroke="var(--surface)" strokeWidth={2} />
        )))}
        {endLabels && series.map((s, i) => ends[i] && (
          <text key={s.key} x={ends[i].x + 9} y={ends[i].y} fontSize={12} fontWeight={700} fill="var(--ink)" dominantBaseline="central">{s.name}</text>
        ))}
        {/* Column labels, and marks under flagged columns. */}
        {columns.map((c, i) => (
          <g key={i}>
            {labelled(i) && <text x={x(i)} y={bottom + 16} fontSize={12} fill={i === chosen ? 'var(--ink)' : 'var(--muted)'} fontWeight={i === chosen ? 700 : 400} textAnchor="middle">{c}</text>}
            {series.some((s) => s.flagged?.[i]) && <path d={`M ${x(i)} ${bottom + 24} l 5 9 h -10 z`} fill="var(--crit)" />}
          </g>
        ))}
        {/* Tap targets: each column's whole height, at least 24px wide. */}
        {columns.map((_, i) => (
          <rect
            key={i}
            x={x(i) - Math.max(step, 24) / 2}
            y={0}
            width={Math.max(step, 24)}
            height={height}
            fill="transparent"
            tabIndex={0}
            role="button"
            aria-label={props.columnName(i)}
            aria-pressed={i === chosen}
            onPointerEnter={() => setPicked(i)}
            onPointerDown={() => setPicked(i)}
            onFocus={() => setPicked(i)}
            style={{ outline: 'none', cursor: 'pointer' }}
          />
        ))}
      </svg>
      {(several || (props.flagMeaning && series.some((s) => s.flagged?.some(Boolean)))) && (
        <div className="note" style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 14px' }}>
          {several && series.map((s) => (
            <span key={s.key} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <SeriesKey colour={s.colour} shape={s.shape} />{s.name}
            </span>
          ))}
          {props.flagMeaning && series.some((s) => s.flagged?.some(Boolean)) && (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <svg width={10} height={9} aria-hidden="true"><path d="M 5 0 l 5 9 h -10 z" fill="var(--crit)" /></svg>
              {props.flagMeaning}
            </span>
          )}
        </div>
      )}
    </div>
  )
}
