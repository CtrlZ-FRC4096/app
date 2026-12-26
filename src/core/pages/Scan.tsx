import { useEffect, useRef, useState } from 'react'
import { startScanning } from '../qrCamera'
import { scannedPage } from '../scan'
import { PageHead, Panel } from '../ui'

/** Scans a label's QR code with the camera and opens its page, here in the app. Opened by the Scan button in the top bar. */
export function Scan() {
  const video = useRef<HTMLVideoElement>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [message, setMessage] = useState('Looking for a code…')

  useEffect(() => {
    if (!video.current) return
    // Leaving this page turns the camera off.
    return startScanning(video.current, (text) => {
      const page = scannedPage(text)
      // Replace, so Back goes to the page before scanning rather than to the camera.
      if (page) location.replace(page)
      else setMessage("That QR code isn't one of the app's labels. Try another one.")
    }, setProblem)
  }, [])

  return (
    <>
      <PageHead title="Scan a label">Point the camera at the QR code on a label to open it here.</PageHead>
      <Panel>
        <div className="panel-body" style={{ justifyItems: 'center' }}>
          {problem ? (
            <p style={{ margin: 0 }} role="alert">{problem}</p>
          ) : (
            <>
              <p style={{ margin: 0, fontWeight: 600 }} aria-live="polite">{message}</p>
              {/* muted and playsInline: iPhones won't play it in the page without them. */}
              <video ref={video} muted playsInline aria-label="Camera" style={{ width: 'min(100%, 420px)', aspectRatio: 1, objectFit: 'cover', borderRadius: 8, background: 'var(--surface-2)' }} />
            </>
          )}
        </div>
      </Panel>
    </>
  )
}
