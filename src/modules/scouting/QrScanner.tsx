import { useEffect, useRef, useState } from 'react'
import { plural } from '../../core/format'
import { startScanning } from '../../core/qrCamera'
import { addCode, missingCodes, readScan, receiveBundle, type Scan } from './transfer'

/** Scans another phone's codes with the camera, and keeps its entries on this device to send. */
export default function QrScanner(props: { onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const [scan, setScan] = useState<Scan | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  useEffect(() => {
    if (!video.current) return
    let stopped = false
    let soFar: Scan | null = null
    // The last set read, so holding the camera there doesn't read it over and over.
    let finished: string | null = null

    async function found(text: string) {
      const next = addCode(soFar, text)
      if (!next) return setMessage("That QR code isn't from Scouting. On the other phone, press Show QR codes.")
      if (next === soFar || next.set === finished) return
      soFar = next
      setScan(next)
      setMessage(null)
      if (missingCodes(next).length > 0) return
      const result = await readScan(next)
      if (stopped) return
      soFar = null
      setScan(null)
      if (!result.ok) return setMessage(result.error)
      finished = next.set
      const { added, had } = receiveBundle(result.value)
      const { refused } = result.value
      setMessage(
        [
          added > 0 ? `Got ${plural(added, 'entry', 'entries')}. This device sends them when it has a connection.` : 'Nothing new.',
          had > 0 && `${plural(had, 'entry was', 'entries were')} already here.`,
          refused > 0 && `Couldn't read ${plural(refused, 'entry', 'entries')}: keep the other phone's copy, and send it when that phone has a connection.`,
          'You can scan the next phone now.',
        ].filter(Boolean).join(' '),
      )
    }

    const stop = startScanning(video.current, found, setProblem)
    return () => {
      stopped = true
      stop()
    }
  }, [])

  const missing = scan ? missingCodes(scan) : []
  return (
    <div style={{ display: 'grid', gap: 14, justifyItems: 'center' }}>
      {problem ? (
        <p style={{ margin: 0 }} role="alert">{problem}</p>
      ) : (
        <>
          <p style={{ margin: 0 }}>
            On the phone with the entries, press <strong>Show QR codes</strong>. Fill this picture with its code and hold still.
          </p>
          {/* Above the picture, so it's in view while holding the camera up. */}
          <p style={{ margin: 0, fontWeight: 600 }} aria-live="polite">
            {scan
              ? `Got ${scan.total - missing.length} of ${scan.total} codes.${missing.length <= 5 ? ` Still need ${missing.join(', ')}.` : ''}`
              : (message ?? 'Looking for a code…')}
          </p>
          {/* muted and playsInline: iPhones won't play it in the page without them. A set shape, so the page
              doesn't jump (and scrolls to the right place) before the camera starts. */}
          <video ref={video} muted playsInline aria-label="Camera" style={{ width: 'min(100%, 420px)', aspectRatio: 1, objectFit: 'cover', borderRadius: 8, background: 'var(--surface-2)' }} />
        </>
      )}
      <button type="button" className="btn btn-primary" style={{ minHeight: 44 }} onClick={props.onClose}>Done</button>
    </div>
  )
}
