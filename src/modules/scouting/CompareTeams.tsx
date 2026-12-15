// Compare teams (#283), at #/scouting/compare/<team>,<team>: 2 to 4 teams
// on one chart, over their 1st, 2nd, 3rd... match, and each team's average
// for every number side by side. Strategy team and mentors only. The address
// holds the teams, so it can be shared. The numbers come from data.ts
// (useCompareTrends(), useCompareAverages()); LineChart.tsx draws the chart.
import { useMemo, useState } from 'react'
import { href, navigate } from '../../core/router'
import { PageHead, Panel, Pick } from '../../core/ui'
import {
  COMPARE_COLOURS, COMPARE_SHAPES, compareTeamsHref, ordinal, showNumber as show, trendMetrics, useCompareAverages, useCompareTrends, useScoutedTeams,
  type CompareAverage, type Trend,
} from './data'
import LineChart, { SeriesKey } from './LineChart'
import { MAX_COMPARE, MIN_COMPARE, parseCompare } from './prescouting/data'

const METRICS = trendMetrics()

/** Go to the compare page for these teams. */
const goTo = (teams: number[]) => { location.hash = compareTeamsHref(teams) }

export default function CompareTeams(props: { teams: string }) {
  const teams = useMemo(() => parseCompare(props.teams), [props.teams])
  const enough = teams.length >= MIN_COMPARE
  return (
    <div className="stack">
      <PageHead title="Compare teams">
        {`Up to ${MAX_COMPARE} teams on one chart, and their averages side by side. Share this page's address to show someone the same teams.`}
      </PageHead>
      <TeamsPanel teams={teams} />
      {enough ? (
        <>
          <ChartPanel teams={teams} />
          <AveragesPanel teams={teams} />
        </>
      ) : (
        <Panel>
          <p className="panel-body" style={{ margin: 0 }}>{`Add ${teams.length === 0 ? `${MIN_COMPARE} teams` : 'another team'} above to compare them.`}</p>
        </Panel>
      )}
    </div>
  )
}

/** The teams being compared, each with its colour and shape, to open or take off, and a box to add another. */
function TeamsPanel(props: { teams: number[] }) {
  const scouted = useScoutedTeams()
  const addable = scouted.filter((t) => !props.teams.includes(t))
  return (
    <Panel title="Teams">
      <div className="panel-body" style={{ display: 'grid', gap: 10 }}>
        <div className="toolbar">
          {props.teams.map((team, i) => (
            <span key={team} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, border: '1px solid var(--line)', borderRadius: 'var(--radius)', paddingLeft: 10 }}>
              <SeriesKey colour={COMPARE_COLOURS[i]} shape={COMPARE_SHAPES[i]} />
              <a href={href('scouting', 'team', String(team))} style={{ fontWeight: 700 }}>{team}</a>
              <button type="button" className="btn btn-sm" style={{ minHeight: 44, minWidth: 44, border: 0 }} aria-label={`Take ${team} off`}
                onClick={() => (props.teams.length > 1 ? goTo(props.teams.filter((t) => t !== team)) : navigate('scouting', 'team'))}>
                ×
              </button>
            </span>
          ))}
        </div>
        {props.teams.length < MAX_COMPARE && (
          <label className="field" htmlFor="compare-add" style={{ maxWidth: 260 }}>
            Add a team
            <select id="compare-add" className="input" style={{ minHeight: 44, fontSize: 16 }} value="" onChange={(e) => e.target.value && goTo([...props.teams, Number(e.target.value)])}>
              <option value="">{addable.length === 0 ? 'No other scouted teams' : 'Pick a scouted team'}</option>
              {addable.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </label>
        )}
      </div>
    </Panel>
  )
}

/** One team's number in one of their matches: "18 (Q9)", or "—" if they haven't played that many. */
function cell(trend: Trend, column: number): { value: number | null; match: number | null } {
  const point = trend.points[column]
  return point ? { value: point.value, match: point.match } : { value: null, match: null }
}

function ChartPanel(props: { teams: number[] }) {
  const [metricLabel, setMetricLabel] = useState(METRICS[0].label)
  const metric = METRICS.find((m) => m.label === metricLabel) ?? METRICS[0]
  const trends = useCompareTrends(props.teams, metric)
  const [asTable, setAsTable] = useState(false)
  const most = Math.max(0, ...trends.map((t) => t.points.length))
  const columns = Array.from({ length: most }, (_, i) => ordinal(i + 1))
  const series = props.teams.map((team, i) => ({
    key: String(team), name: String(team), colour: COMPARE_COLOURS[i], shape: COMPARE_SHAPES[i],
    values: columns.map((_, c) => cell(trends[i], c).value),
  }))
  const enough = most >= 2

  return (
    <Panel
      title="Over their matches"
      aside={enough && (
        <button type="button" className="btn btn-sm" aria-pressed={asTable} onClick={() => setAsTable(!asTable)}>
          {asTable ? 'Show as chart' : 'Show as table'}
        </button>
      )}
    >
      <div className="panel-body" style={{ display: 'grid', gap: 10 }}>
        <Pick label="What to chart" options={METRICS.map((m) => m.label)} value={metric.label} onChange={setMetricLabel} />
        {!enough ? (
          <p className="note" style={{ margin: 0 }}>Not enough matches to chart yet: a team needs 2 or more.</p>
        ) : asTable ? (
          <CompareTable teams={props.teams} trends={trends} columns={columns} />
        ) : (
          <LineChart
            label={`${metric.label} in each team's 1st, 2nd, 3rd match and on, for ${props.teams.join(', ')}`}
            columns={columns}
            columnName={(c) => `Their ${ordinal(c + 1)} match: ${props.teams.map((team, i) => `${team} ${cell(trends[i], c).value === null ? 'none' : show(cell(trends[i], c).value as number)}`).join(', ')}`}
            series={series}
            fixedTop={metric.key === 'driverSkill' ? 5 : null}
            readout={(c) => (
              <div style={{ display: 'grid', gap: 2 }}>
                <span className="note">{`Their ${ordinal(c + 1)} match · ${metric.label}`}</span>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '2px 14px' }}>
                  {props.teams.map((team, i) => {
                    const { value, match } = cell(trends[i], c)
                    return (
                      <span key={team} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <SeriesKey colour={COMPARE_COLOURS[i]} shape={COMPARE_SHAPES[i]} />
                        <strong>{value === null ? '—' : show(value)}</strong>
                        <span className="note">{match === null ? `${team}` : `${team} · Q${match}`}</span>
                      </span>
                    )
                  })}
                </div>
              </div>
            )}
          />
        )}
        {enough && (
          <p className="note" style={{ margin: 0 }}>
            Teams play different matches, so this lines them up by their own 1st, 2nd, 3rd match, not the match number. Two scouts in one match are averaged.
          </p>
        )}
      </div>
    </Panel>
  )
}

/** The chart's numbers as a table: one row per match in order, one column per team. */
function CompareTable(props: { teams: number[]; trends: Trend[]; columns: string[] }) {
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Match</th>
            {props.teams.map((team) => <th key={team} className="num">{team}</th>)}
          </tr>
        </thead>
        <tbody>
          {props.columns.map((name, c) => (
            <tr key={name}>
              <td>{name}</td>
              {props.teams.map((team, i) => {
                const { value, match } = cell(props.trends[i], c)
                return <td key={team} className="num">{value === null ? '—' : `${show(value)} (Q${match})`}</td>
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** Each number's average for every team, as short bars, with the best in bold. */
function AveragesPanel(props: { teams: number[] }) {
  const rows = useCompareAverages(props.teams)
  return (
    <Panel title="Averages" aside={<span className="note">Per match</span>}>
      <div className="panel-body" style={{ display: 'grid', gap: 14 }}>
        {rows.map((row) => <AverageRow key={row.metric.key} row={row} teams={props.teams} />)}
      </div>
    </Panel>
  )
}

function AverageRow(props: { row: CompareAverage; teams: number[] }) {
  const { metric, averages, best } = props.row
  const top = metric.key === 'driverSkill' ? 5 : Math.max(0, ...averages.map((a) => a ?? 0))
  return (
    <div style={{ display: 'grid', gap: 4 }}>
      <strong>{metric.label}{metric.lowerIsBetter && <span className="note" style={{ fontWeight: 400 }}> · fewer is better</span>}</strong>
      {props.teams.map((team, i) => {
        const average = averages[i]
        const isBest = best.includes(i)
        return (
          <div key={team} style={{ display: 'grid', gridTemplateColumns: '28px 3.5em 1fr auto', alignItems: 'center', gap: 8 }}>
            <SeriesKey colour={COMPARE_COLOURS[i]} shape={COMPARE_SHAPES[i]} />
            <span>{team}</span>
            <div style={{ height: 8 }} aria-hidden="true">
              {average !== null && top > 0 && (
                <div style={{ height: 8, width: `${Math.max(2, (average / top) * 100)}%`, background: COMPARE_COLOURS[i], borderRadius: 4 }} />
              )}
            </div>
            <span className="num" style={{ textAlign: 'right', fontWeight: isBest ? 700 : 400 }}>
              {average === null ? '—' : show(Math.round(average * 10) / 10)}
              {isBest && <span className="note" style={{ fontWeight: 400 }}> best</span>}
            </span>
          </div>
        )
      })}
    </div>
  )
}
