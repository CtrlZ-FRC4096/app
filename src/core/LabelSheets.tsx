import { createPortal } from 'react-dom'
import { makeQr, qrPath } from '../modules/scouting/qr'
import { sheetsOf } from './labels'
import './labels.css'

/** What to print on one label. */
export interface PrintLabel {
  key: string
  /** The big text: a bin's name or a battery's number. */
  title: string
  /** The small line under it. */
  note: string
  /** The full web address its QR code opens. */
  link: string
}

/** What to put in the printer, and how to print, for the page with the Print button. */
export function LabelPaperNote() {
  return (
    <p className="note" style={{ margin: 0 }}>
      Fits <strong>Avery 5163</strong> label sheets (also 8163 for inkjet printers, or any 2" × 4" sheet with 10 labels). Print on letter paper at 100% or "Actual size", not "Fit to page".
      Try plain paper first, and hold it against a label sheet to check that it lines up.
    </p>
  )
}

/**
 * QR labels that print onto label sheets. Nothing shows on screen: while this
 * is on the page, window.print() prints the labels instead of the app.
 */
export function LabelSheets(props: { labels: PrintLabel[] }) {
  // Beside the app rather than inside it, so printing can leave the app out (labels.css).
  return createPortal(
    <div className="label-sheets">
      {/* Only while labels are open: the sheet has its own margins, so the printer shouldn't add any. */}
      <style>{'@page { size: letter portrait; margin: 0; }'}</style>
      {sheetsOf(props.labels).map((sheet) => (
        <div key={sheet[0].key} className="label-sheet">
          {sheet.map((label) => <Label key={label.key} label={label} />)}
        </div>
      ))}
    </div>,
    document.body,
  )
}

/** The size class for a title, so long ones fit. */
function titleSize(title: string): string | undefined {
  if (title.length > 16) return 'long'
  return title.length > 7 ? 'medium' : undefined
}

function Label({ label }: { label: PrintLabel }) {
  const code = makeQr(label.link)
  return (
    <div className="label">
      {code && (
        <svg viewBox={`0 0 ${code.size + 8} ${code.size + 8}`} shapeRendering="crispEdges">
          <path d={qrPath(code)} fill="black" />
        </svg>
      )}
      <div>
        <strong className={titleSize(label.title)}>{label.title}</strong>
        <span>{label.note}</span>
      </div>
    </div>
  )
}
