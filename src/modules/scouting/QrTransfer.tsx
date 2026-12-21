import { useEffect, useState } from 'react'
import { plural } from '../../core/format'
import { InView } from '../../core/ui'
import { useEntries, usePitEntries } from './data'
import { makeQr, qrPath } from './qr'
import QrScanner from './QrScanner'
import { toCodes, waitingBundle } from './transfer'

/** How long each code shows before the next one. */
const NEXT_MS = 800

/**
 * Sending entries between devices as QR codes (transfer.ts): a phone with no
 * connection shows its Waiting entries, and one with a connection scans them
 * and sends them. In the list of saved entries, on both forms.
 */
export default function QrTransfer() {
  const [open, setOpen] = useState<'show' | 'scan' | null>(null)
  const { matches, pits } = waitingBundle(useEntries(), usePitEntries())
  const waiting = matches.length + pits.length

  return (
    <div className="panel-body">
      {open === null ? (
        <>
          <p className="note" style={{ margin: 0 }}>
            No connection? Show your waiting entries as QR codes, and scan them with a phone or laptop that has one.
          </p>
          <div className="toolbar">
            {waiting > 0 && (
              <button type="button" className="btn" style={{ minHeight: 44 }} onClick={() => setOpen('show')}>
                Show QR codes ({plural(waiting, 'entry', 'entries')})
              </button>
            )}
            <button type="button" className="btn" style={{ minHeight: 44 }} onClick={() => setOpen('scan')}>Scan another phone</button>
          </div>
        </>
      ) : (
        <InView key={open}>
          {open === 'show' ? <ShowCodes onClose={() => setOpen(null)} /> : <QrScanner onClose={() => setOpen(null)} />}
        </InView>
      )}
    </div>
  )
}

/** This phone's Waiting entries as QR codes, one after another, round and round until closed. */
function ShowCodes(props: { onClose: () => void }) {
  // The entries waiting when this opened: the codes mustn't change halfway through a scan.
  const matches = useEntries()
  const pits = usePitEntries()
  const [bundle] = useState(() => waitingBundle(matches, pits))
  const [codes, setCodes] = useState<string[] | null>(null)
  const [problem, setProblem] = useState(false)
  const [at, setAt] = useState(0)
  const [playing, setPlaying] = useState(true)
  const total = codes?.length ?? 0

  useEffect(() => {
    toCodes(bundle).then(setCodes, () => setProblem(true))
  }, [bundle])

  useEffect(() => {
    if (!playing || total < 2) return
    const timer = setInterval(() => setAt((n) => (n + 1) % total), NEXT_MS)
    return () => clearInterval(timer)
  }, [playing, total])

  function step(by: number) {
    setPlaying(false)
    setAt((n) => (n + by + total) % total)
  }

  const code = codes?.[at] ? makeQr(codes[at], 'L') : null
  const count = bundle.matches.length + bundle.pits.length

  return (
    <div style={{ display: 'grid', gap: 14, justifyItems: 'center' }}>
      <p style={{ margin: 0 }}>
        On the other phone or laptop, open Scouting → Match, press <strong>Scan another phone</strong>, and point it at this screen until it
        says it got everything.
      </p>
      {problem && <p className="note" style={{ margin: 0 }}>This browser can't make the codes. Update it, or wait for a connection: your entries are safe on this phone.</p>}
      {code && (
        // Always black on white, in dark mode too: scanners need it that way round.
        <svg
          role="img"
          aria-label={`QR code ${at + 1} of ${total}`}
          viewBox={`0 0 ${code.size + 8} ${code.size + 8}`}
          shapeRendering="crispEdges"
          style={{ width: 'min(100%, 420px)', background: 'white', borderRadius: 8 }}
        >
          <path d={qrPath(code)} fill="black" />
        </svg>
      )}
      {code && (
        <p className="note" style={{ margin: 0 }}>
          {plural(count, 'entry', 'entries')} · Code {at + 1} of {total}
        </p>
      )}
      <div className="toolbar" style={{ justifyContent: 'center' }}>
        {total > 1 && (
          <>
            <button type="button" className="btn" style={{ minHeight: 44 }} onClick={() => step(-1)}>Back</button>
            <button type="button" className="btn" style={{ minHeight: 44 }} onClick={() => setPlaying((on) => !on)}>{playing ? 'Pause' : 'Play'}</button>
            <button type="button" className="btn" style={{ minHeight: 44 }} onClick={() => step(1)}>Next</button>
          </>
        )}
        <button type="button" className="btn btn-primary" style={{ minHeight: 44 }} onClick={props.onClose}>Done</button>
      </div>
      <p className="note" style={{ margin: 0 }}>
        They stay Waiting here too, and send again when this phone has a connection. That's fine: the team only gets one of each. Robot photos
        aren't in the codes.
      </p>
    </div>
  )
}
