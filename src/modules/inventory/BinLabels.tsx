import { useState } from 'react'
import { plural } from '../../core/format'
import { LabelPaperNote, LabelSheets } from '../../core/LabelSheets'
import { Panel } from '../../core/ui'
import { binLink, useBins } from './data'

/**
 * Labels to print on label sheets and stick on the bins: the bin's name, and a QR
 * code that opens what's in it. Tick the ones to print.
 */
export function BinLabels(props: { onDone: () => void }) {
  const bins = useBins()
  // The ones not to print, so a bin added while this is open is included.
  const [skipped, setSkipped] = useState<string[]>([])
  const chosen = bins.filter((bin) => !skipped.includes(bin.key))

  return (
    <Panel title="Bin labels" aside={<span className="note">{plural(chosen.length, 'label', 'labels')} to print</span>}>
      <div className="panel-body">
        <p className="note" style={{ margin: 0 }}>
          Scan a label with a phone's camera to see what's in that bin. A label goes by the bin's name, so if you rename a bin, print it a new one.
        </p>
        <LabelPaperNote />
        <div className="toolbar">
          <button type="button" className="btn btn-primary" disabled={chosen.length === 0} onClick={() => window.print()}>Print</button>
          <button type="button" className="btn" onClick={() => setSkipped(chosen.length > 0 ? bins.map((bin) => bin.key) : [])}>
            {chosen.length > 0 ? 'Untick all' : 'Tick all'}
          </button>
          <button type="button" className="btn" onClick={props.onDone}>Close</button>
        </div>
        {bins.length === 0 ? (
          <p className="muted">No bins yet. A bin shows here once a part is in it.</p>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 13rem), 1fr))', gap: '0 14px' }}>
            {bins.map((bin) => (
              <label key={bin.key} className="check" style={{ minHeight: 44 }}>
                <input
                  type="checkbox"
                  checked={!skipped.includes(bin.key)}
                  onChange={(e) => setSkipped(e.target.checked ? skipped.filter((key) => key !== bin.key) : [...skipped, bin.key])}
                />
                <span>{bin.name} <span className="note">· {plural(bin.count, 'part', 'parts')}</span></span>
              </label>
            ))}
          </div>
        )}
      </div>
      <LabelSheets labels={chosen.map((bin) => ({ key: bin.key, title: bin.name, note: "Ctrl-Z 4096 · Scan to see what's inside", link: binLink(bin.name) }))} />
    </Panel>
  )
}
