// The team page's "Over the matches" chart (#282): one of the team's numbers,
// match by match, with their average. The numbers come from teamTrend() in
// data.ts; LineChart.tsx draws them, as plain SVG (no charting package).
// Tap (or hover, or Tab to) a match to read its value above the chart, and
// "Show as table" lists every value.
import { useState } from 'react'
import { Panel, Pick } from '../../core/ui'
import { showNumber as show, trendMetrics, useTeamTrend, type TrendPoint } from './data'
import LineChart from './LineChart'

const METRICS = trendMetrics()

/** What went wrong in a match, in words, or '' if nothing. */
function trouble(point: TrendPoint): string {
  return [point.brokeDown && 'Broke down', point.died && 'Died', point.brownedOut && 'Browned out'].filter(Boolean).join(', ')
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
  const { points, average, label } = props
  return (
    <LineChart
      label={`${label} in each match, with their average of ${show(average)}`}
      columns={points.map((p) => `Q${p.match}`)}
      columnName={(i) => `Q${points[i].match}: ${label} ${show(points[i].value)}${trouble(points[i]) ? `, ${trouble(points[i]).toLowerCase()}` : ''}`}
      series={[{ key: 'team', name: label, colour: 'var(--blue)', shape: 'circle', values: points.map((p) => p.value), flagged: points.map((p) => trouble(p) !== '') }]}
      reference={{ value: average, label: `Avg ${show(average)}` }}
      fixedTop={props.fixedTop}
      flagMeaning="Broke down, died or browned out"
      readout={(i) => (
        <p style={{ margin: 0 }}>
          <span className="note">{`Q${points[i].match} · ${label} `}</span>
          <strong>{show(points[i].value)}</strong>
          {trouble(points[i]) && <span className="note" style={{ color: 'var(--crit)' }}>{` · ${trouble(points[i])}`}</span>}
        </p>
      )}
    />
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
