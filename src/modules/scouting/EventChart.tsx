// Every team at the event on one chart (#284), on the Stats page: for a
// picked number (Points to start), each scouted team's average as a bar,
// best first, with a thin line from their lowest to their highest match.
// A long bar with a short line is a strong, steady pick. Tap a team to open
// its page, or pick 2 to 4 teams to compare them (#283).
//
// It's plain HTML and CSS, sized in percent, so it fits any screen without
// scrolling sideways. The numbers come from eventSpread() in data.ts.
import { useState } from 'react'
import { href } from '../../core/router'
import { toast } from '../../core/toast'
import { Panel, Pick } from '../../core/ui'
import { MIN_MATCHES, chartTicks, compareTeamsHref, showNumber, trendMetrics, useEventSpread, type EventSpreadRow } from './data'
import { MAX_COMPARE, MIN_COMPARE } from './prescouting/data'

const METRICS = trendMetrics()

/** Columns: the team, the bars, and the numbers. The scale row uses the same ones so they line up. */
const COLUMNS = '4.5em minmax(0, 1fr) 7.5em'

/** One decimal place at most. */
const show = (value: number) => showNumber(Math.round(value * 10) / 10)

export default function EventChart() {
  const [metricLabel, setMetricLabel] = useState(METRICS[0].label)
  const metric = METRICS.find((m) => m.label === metricLabel) ?? METRICS[0]
  const rows = useEventSpread(metric)
  const [picking, setPicking] = useState(false)
  const [ticked, setTicked] = useState<number[]>([])

  const ticks = metric.key === 'driverSkill' ? [0, 1, 2, 3, 4, 5] : chartTicks(Math.max(0, ...rows.map((r) => r.high)))
  const top = ticks[ticks.length - 1]
  const at = (value: number) => `${Math.min(100, Math.max(0, (value / top) * 100))}%`

  function tick(team: number) {
    if (ticked.includes(team)) setTicked(ticked.filter((t) => t !== team))
    else if (ticked.length >= MAX_COMPARE) toast(`You can compare up to ${MAX_COMPARE} teams. Untick one first.`)
    else setTicked([...ticked, team])
  }

  return (
    <Panel title="Every team, from our scouting" aside={<span className="note">{rows.length ? `${rows.length} teams` : ''}</span>}>
      <div className="panel-body" style={{ display: 'grid', gap: 10 }}>
        <Pick label="What to chart" options={METRICS.map((m) => m.label)} value={metric.label} onChange={setMetricLabel} />
        {rows.length === 0 ? (
          <p className="note" style={{ margin: 0 }}>Nothing scouted at this event yet. Each team shows up once a scout saves a match for them.</p>
        ) : (
          <>
            <p className="note" style={{ margin: 0 }}>
              {`Each bar is the team's average per match${metric.lowerIsBetter ? ' (fewer is better, so best first is the shortest)' : ', best first'}. The thin line runs from their lowest match to their highest: a short line means steady. Faded teams have fewer than ${MIN_MATCHES} matches.`}
            </p>
            <div role="list" aria-label={`${metric.label}: every team's average and range`} style={{ display: 'grid' }}>
              {/* The scale, lined up with the bars. */}
              <div aria-hidden="true" style={{ display: 'grid', gridTemplateColumns: COLUMNS, gap: 8, height: 18 }}>
                <span />
                <div style={{ position: 'relative' }}>
                  {ticks.map((t, i) => (
                    <span
                      key={t}
                      className="note tnum"
                      style={{ position: 'absolute', left: at(t), transform: i === 0 ? 'none' : i === ticks.length - 1 ? 'translateX(-100%)' : 'translateX(-50%)', fontSize: 12 }}
                    >
                      {t}
                    </span>
                  ))}
                </div>
                <span />
              </div>
              {rows.map((row) => (
                <BarRow key={row.team} row={row} at={at} ticks={ticks} picking={picking} ticked={ticked.includes(row.team)} onTick={() => tick(row.team)} />
              ))}
            </div>
            {rows.length >= MIN_COMPARE && (
              <div className="toolbar">
                {picking ? (
                  <>
                    <button type="button" className="btn btn-primary" style={{ minHeight: 44 }} disabled={ticked.length < MIN_COMPARE} onClick={() => { location.hash = compareTeamsHref(ticked) }}>
                      {ticked.length < MIN_COMPARE ? `Tick ${MIN_COMPARE} to ${MAX_COMPARE} teams` : `Compare ${ticked.length} teams`}
                    </button>
                    <button type="button" className="btn" style={{ minHeight: 44 }} onClick={() => { setPicking(false); setTicked([]) }}>Cancel</button>
                  </>
                ) : (
                  <button type="button" className="btn" style={{ minHeight: 44 }} onClick={() => setPicking(true)}>Pick teams to compare</button>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </Panel>
  )
}

/** One team: its number (a link, or a tick while picking), its bar and range, and the numbers. */
function BarRow(props: { row: EventSpreadRow; at: (value: number) => string; ticks: number[]; picking: boolean; ticked: boolean; onTick: () => void }) {
  const { row, at } = props
  const shaky = row.matches < MIN_MATCHES
  const words = `Team ${row.team}: average ${show(row.average)}, from ${show(row.low)} to ${show(row.high)}, in ${row.matches} ${row.matches === 1 ? 'match' : 'matches'}`
  return (
    <div role="listitem" style={{ display: 'grid', gridTemplateColumns: COLUMNS, gap: 8, alignItems: 'center', minHeight: 44, opacity: shaky ? 0.55 : 1 }}>
      {props.picking ? (
        <button type="button" className={props.ticked ? 'btn btn-sm btn-primary' : 'btn btn-sm'} style={{ minHeight: 40, paddingInline: 6 }} aria-pressed={props.ticked} aria-label={`Compare team ${row.team}`} onClick={props.onTick}>
          {props.ticked ? `✓ ${row.team}` : row.team}
        </button>
      ) : (
        <a href={href('scouting', 'team', String(row.team))} style={{ fontWeight: 700, minHeight: 44, display: 'flex', alignItems: 'center' }} aria-label={words}>{row.team}</a>
      )}
      <div aria-hidden="true" style={{ position: 'relative', height: 20 }}>
        {props.ticks.map((t) => (
          <span key={t} style={{ position: 'absolute', left: at(t), top: 0, bottom: 0, borderLeft: '1px solid var(--line)' }} />
        ))}
        <span style={{ position: 'absolute', left: 0, width: at(row.average), top: 5, height: 10, background: 'var(--blue)', borderRadius: 3 }} />
        <span style={{ position: 'absolute', left: at(row.low), width: `calc(${at(row.high)} - ${at(row.low)})`, top: 9, height: 2, background: 'var(--ink)' }} />
        <span style={{ position: 'absolute', left: at(row.low), top: 4, height: 12, borderLeft: '2px solid var(--ink)' }} />
        <span style={{ position: 'absolute', left: at(row.high), top: 4, height: 12, borderLeft: '2px solid var(--ink)', transform: 'translateX(-2px)' }} />
      </div>
      <span className="tnum" style={{ textAlign: 'right', fontSize: 14 }} aria-hidden="true">
        <strong>{show(row.average)}</strong>
        <span className="note">{` ${show(row.low)}–${show(row.high)}`}</span>
      </span>
    </div>
  )
}
