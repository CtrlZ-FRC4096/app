import { useState } from 'react'
import { PageHead, Panel, Pick } from '../../core/ui'
import { plural } from '../../core/format'
import { useRoute } from '../../core/router'
import { AttendanceGrid } from './AttendanceGrid'
import { HereNowPanel, KioskSetupPanel } from './ClockPanel'
import { ImportPanel } from './ImportPanel'
import { PeriodsPanel } from './PeriodsPanel'
import { PersonPanel } from './PersonPanel'
import { RangeNote, RangePicker } from './RangePicker'
import { RequestsPanel } from './RequestsPanel'
import { RequiredMondaysPanel } from './RequiredMondays'
import { MONDAYS_PATH, periodsTable, SHEET_SORT, sheetRows, sortRows, toCsv, useCountRange, useLastPull, useReport, type Sheet, type SortBy } from './data'
import { ago, dayLabel } from './time'

const SETUP = 'https://github.com/CtrlZ-FRC4096/app/blob/main/src/modules/attendance/README.md#pulling-from-slack-automatically'

const TABS = ['All', 'Check-ins', 'RSVPs', 'Required Mondays', 'Import'] as const
type Tab = (typeof TABS)[number]
const SHEET: Record<Exclude<Tab, 'All' | 'Required Mondays' | 'Import'>, Sheet> = { 'Check-ins': 'checks', RSVPs: 'rsvps' }

const fileName = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

// For mentors and admins, in the Admin menu: everyone's attendance. Only they
// can open it (roles in index.ts), and the database only gives anyone else
// their own rows. Everyone's own attendance is AttendancePage.tsx.
// #/team-attendance/mondays opens at the Monday off requests.
export default function TeamAttendancePage() {
  const mondays = useRoute().rest[0] === MONDAYS_PATH
  const range = useCountRange()
  const [editingPeriods, setEditingPeriods] = useState(false)

  return (
    <>
      <PageHead title="Team attendance">
        Who came, for how long, and the points from both. Choose a name to fix a mistake.
      </PageHead>
      <HereNowPanel />
      <RangePicker range={range}>
        <button type="button" className="btn" aria-expanded={editingPeriods} onClick={() => setEditingPeriods(!editingPeriods)}>
          {editingPeriods ? 'Done with periods' : 'Edit periods'}
        </button>
      </RangePicker>
      <RangeNote range={range} />
      {editingPeriods && (
        <PeriodsPanel
          onShow={(period) => {
            range.set({ kind: 'period', id: period.id })
            setEditingPeriods(false)
          }}
        />
      )}
      {/* A new key when the link is opened, so it switches to Required Mondays even if the page was already open. */}
      <TeamAttendance key={mondays ? 'mondays' : 'all'} range={range} mondays={mondays} />
      <RequestsPanel />
      <KioskSetupPanel />
    </>
  )
}

/** Mentors and admins: everyone's sheets, fixing mistakes and importing. */
function TeamAttendance({ range, mondays }: { range: ReturnType<typeof useCountRange>; mondays: boolean }) {
  const [tab, setTab] = useState<Tab>(mondays ? 'Required Mondays' : 'All')
  const [displaySheet, setDisplaySheet] = useState<Sheet>('points')
  const [sortBy, setSortBy] = useState<SortBy>(SHEET_SORT.points)
  const [search, setSearch] = useState('')
  const [showHidden, setShowHidden] = useState(false)
  const [selected, setSelected] = useState<string | null>(null)

  const periods = periodsTable.useRows()
  const report = useReport(range, showHidden)
  const lastPull = useLastPull()
  const wanted = search.trim().toLowerCase()
  const rows = sortRows(
    report.rows.filter((row) => row.person.name.toLowerCase().includes(wanted)),
    sortBy,
  )
  const person = report.rows.find((row) => row.person.id === selected)
  const last = report.days[report.days.length - 1]
  const cameLast = last ? report.rows.filter((row) => row.days.get(last)?.sessions.length).length : 0

  // Other views sort by their own total. The Everyone grid keeps its last
  // points or hours choice when sorting by Name or Days here.
  function choose(next: Tab) {
    setTab(next)
    if (next !== 'All' && next !== 'Required Mondays' && next !== 'Import') setSortBy(SHEET_SORT[SHEET[next]])
  }

  function download(sheet: Sheet) {
    const csv = toCsv(sheetRows({ ...report, rows }, sheet))
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }))
    const dates = range.period?.name ?? (report.days.length ? `${report.days[0]}-to-${last}` : 'empty')
    link.download = `attendance-${sheet}-${fileName(dates) || 'dates'}.csv`
    link.click()
    URL.revokeObjectURL(link.href)
  }

  return (
    <>
      <h2>Everyone's attendance</h2>
      <p className="note">
        {plural(report.rows.length, 'person', 'people')} · {plural(report.days.length, 'meeting', 'meetings')}
        {last && ` · ${cameLast} at the last one (${dayLabel(last)})`}
        {' · '}
        {lastPull ? (
          <>Pulled from Slack automatically, last {ago(lastPull.created_at)}</>
        ) : (
          <>Not pulling from Slack automatically yet: import an export, or <a href={SETUP} target="_blank" rel="noopener">set up the daily pull</a></>
        )}
        {periods.length === 0 && '. Save a build season with Edit periods, above, so every mentor counts the same dates.'}
      </p>

      <Pick label="View" options={[...TABS]} value={tab} onChange={choose} />

      {tab === 'Import' ? (
        <ImportPanel />
      ) : (
        <>
          <div className="toolbar">
            <label className="field" htmlFor="att-search">Find someone<input id="att-search" className="input" type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name" /></label>
            {/* Required Mondays are only for active students, so there's nobody hidden to show. */}
            {tab !== 'Required Mondays' && (
              <label className="check"><input type="checkbox" checked={showHidden} onChange={(e) => setShowHidden(e.target.checked)} /> Show hidden people</label>
            )}
          </div>

          {tab === 'Required Mondays' ? (
            <RequiredMondaysPanel range={range} search={search} focus={mondays} />
          ) : (
            <>
              {person && <PersonPanel row={person} days={report.days} onClose={() => setSelected(null)} />}

              <Panel
                title={tab === 'All' ? 'Attendance' : tab}
                aside={<button type="button" className="btn btn-sm" onClick={() => download(tab === 'All' ? displaySheet : SHEET[tab])}>Download CSV</button>}
              >
                <AttendanceGrid report={report} rows={rows} sheet={tab === 'All' ? displaySheet : SHEET[tab]} sortBy={sortBy} onSort={(by) => {
                  setSortBy(by)
                  if (by === 'points' || by === 'hours') setDisplaySheet(by)
                }} selected={selected} onSelect={setSelected} />
              </Panel>
            </>
          )}
        </>
      )}
    </>
  )
}
