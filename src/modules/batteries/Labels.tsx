import { plural } from '../../core/format'
import { LabelPaperNote, LabelSheets } from '../../core/LabelSheets'
import { Panel } from '../../core/ui'
import { batteryLink, type Battery } from './data'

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
        <LabelPaperNote />
        <div className="toolbar">
          <button type="button" className="btn btn-lg btn-primary" disabled={batteries.length === 0} onClick={() => window.print()}>Print</button>
          <button type="button" className="btn btn-lg" onClick={props.onDone}>Close</button>
        </div>
      </div>
      <LabelSheets labels={batteries.map((battery) => ({ key: battery.id, title: battery.name, note: 'Ctrl-Z 4096 battery', link: batteryLink(battery.id) }))} />
    </Panel>
  )
}
