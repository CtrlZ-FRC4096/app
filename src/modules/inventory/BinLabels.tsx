import { useState } from 'react'
import { createPortal } from 'react-dom'
import { plural } from '../../core/format'
import { Panel } from '../../core/ui'
import { makeQr, qrPath } from '../scouting/qr'
import { binLink, useBins, type Bin } from './data'
import './bin-labels.css'

/**
 * Labels to print, cut out and stick on the bins: the bin's name, and a QR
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
          <div className="bin-choices">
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
      {/* Only on paper: beside the app rather than inside it, so printing can leave the app out (bin-labels.css). */}
      {createPortal(<div className="bin-sheet">{chosen.map((bin) => <Label key={bin.key} bin={bin} />)}</div>, document.body)}
    </Panel>
  )
}

function Label(props: { bin: Bin }) {
  const { bin } = props
  // A location is at most 60 characters, so its link always fits.
  const code = makeQr(binLink(bin.name))
  return (
    <div className="bin-label">
      {code && (
        <svg viewBox={`0 0 ${code.size + 8} ${code.size + 8}`} shapeRendering="crispEdges">
          <path d={qrPath(code)} fill="black" />
        </svg>
      )}
      <div>
        <strong className={bin.name.length > 16 ? 'long' : undefined}>{bin.name}</strong>
        <span>Ctrl-Z 4096 · Scan to see what's inside</span>
      </div>
    </div>
  )
}
