import type { ReactNode } from 'react'
import { BASE_POINTS } from './points'
import { rangeText } from './periods'
import { periodsTable, useCountRange } from './data'

/** The dates points are counted over: a period mentors saved, all time, or dates someone picks. Anyone can switch. `children` go at the end of the row, like Edit periods. */
export function RangePicker({ range, children }: { range: ReturnType<typeof useCountRange>; children?: ReactNode }) {
  const periods = periodsTable.useRows()
  return (
    <div className="toolbar" style={{ alignItems: 'end' }}>
      <label className="field" htmlFor="att-period">
        Count points over
        <select
          id="att-period"
          className="input"
          value={range.choice}
          onChange={(e) => {
            const choice = e.target.value
            range.set(choice === 'all' ? { kind: 'all' } : choice === 'custom' ? { kind: 'custom', from: range.from ?? '', to: range.to ?? '' } : { kind: 'period', id: choice })
          }}
        >
          {periods.map((period) => <option key={period.id} value={period.id}>{period.name}</option>)}
          <option value="all">All time</option>
          <option value="custom">Dates I pick</option>
        </select>
      </label>
      {/* Changing a date switches to "Dates I pick", starting from the dates shown. */}
      <label className="field" htmlFor="att-from">
        From
        <input id="att-from" className="input" type="date" value={range.from ?? ''} max={range.to} onChange={(e) => range.set({ kind: 'custom', from: e.target.value, to: range.to ?? '' })} />
      </label>
      <label className="field" htmlFor="att-to">
        To
        <input id="att-to" className="input" type="date" value={range.to ?? ''} min={range.from} onChange={(e) => range.set({ kind: 'custom', from: range.from ?? '', to: e.target.value })} />
      </label>
      {children}
    </div>
  )
}

/** Which dates are being counted, for everyone. */
export function RangeNote({ range }: { range: ReturnType<typeof useCountRange> }) {
  return (
    <p className="note" aria-live="polite">
      {range.from || range.to ? (
        <>
          Counting <strong>{range.period?.name ?? 'the dates you picked'}</strong> ({rangeText(range.from, range.to)}): everyone starts with{' '}
          {BASE_POINTS} points, and only meetings in these dates count.
        </>
      ) : (
        <>Counting <strong>all time</strong>: everyone starts with {BASE_POINTS} points, and every meeting counts.</>
      )}
    </p>
  )
}
