import { createPortal } from 'react-dom'
import { plural } from '../../core/format'
import { Panel } from '../../core/ui'
import { makeQr, qrPath } from '../scouting/qr'
import { batteryLink, type Battery } from './data'
import './labels.css'

// Labels to print and stick on the batteries: a big number, so anyone can
// read it across the pit, and a QR code that opens that battery in the app.
// Inventory's bin labels work the same way.
export default function Labels(props: { batteries: Battery[]; onDone: () => void }) {
  const { batteries } = props
  return (
    <Panel title="Labels" aside={<span className="note">{plural(batteries.length, 'label', 'labels')} to print</span>}>
      <div className="panel-body">
        <p className="note" style={{ margin: 0 }}>
          Scan a label with a phone to open that battery. If you rename a battery, its old code still works, but print a new label so the number is right.
        </p>
        <div className="toolbar">
          <button type="button" className="btn btn-lg btn-primary" disabled={batteries.length === 0} onClick={() => window.print()}>Print</button>
          <button type="button" className="btn btn-lg" onClick={props.onDone}>Close</button>
        </div>
      </div>
      {/* Only on paper: beside the app rather than inside it, so printing can leave the app out (labels.css). */}
      {createPortal(<div className="battery-sheet">{batteries.map((battery) => <Label key={battery.id} battery={battery} />)}</div>, document.body)}
    </Panel>
  )
}

function Label(props: { battery: Battery }) {
  const { battery } = props
  const code = makeQr(batteryLink(battery.id))
  return (
    <div className="battery-label">
      {code && (
        <svg viewBox={`0 0 ${code.size + 8} ${code.size + 8}`} shapeRendering="crispEdges">
          <path d={qrPath(code)} fill="black" />
        </svg>
      )}
      <div>
        <strong className={battery.name.length > 8 ? 'long' : undefined}>{battery.name}</strong>
        <span>Ctrl-Z 4096 battery</span>
      </div>
    </div>
  )
}
