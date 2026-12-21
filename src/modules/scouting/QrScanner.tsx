import { useEffect, useRef, useState } from 'react'
import { plural } from '../../core/format'
import { addCode, missingCodes, readScan, receiveBundle, type Scan } from './transfer'

/** How often to look for a code. Quicker than the codes change (NEXT_MS in QrTransfer.tsx), so none are skipped. */
const LOOK_MS = 120
/** The picture is shrunk to this, in pixels, before looking: plenty for our codes, and quick on an old phone. */
const LOOK_SIZE = 800

type Reader = (video: HTMLVideoElement) => Promise<string | null>

/** The browser's own QR reader (Chrome on Android, mostly). TypeScript doesn't know about it yet. */
interface BuiltInReader {
  detect: (source: HTMLVideoElement) => Promise<{ rawValue: string }[]>
}
interface BuiltInReaderClass {
  new (options: { formats: string[] }): BuiltInReader
  getSupportedFormats: () => Promise<string[]>
}

/** The browser's own reader if it has one, or jsQR, which is only downloaded here. */
async function getReader(): Promise<Reader> {
  const BuiltIn = (globalThis as { BarcodeDetector?: BuiltInReaderClass }).BarcodeDetector
  if (BuiltIn && (await BuiltIn.getSupportedFormats().catch((): string[] => [])).includes('qr_code')) {
    const reader = new BuiltIn({ formats: ['qr_code'] })
    return async (video) => (await reader.detect(video))[0]?.rawValue ?? null
  }
  const { default: jsQR } = await import('jsqr')
  const canvas = document.createElement('canvas')
  const picture = canvas.getContext('2d', { willReadFrequently: true })
  return async (video) => {
    const scale = Math.min(1, LOOK_SIZE / Math.max(video.videoWidth, video.videoHeight))
    canvas.width = Math.round(video.videoWidth * scale)
    canvas.height = Math.round(video.videoHeight * scale)
    if (!picture || canvas.width === 0) return null
    picture.drawImage(video, 0, 0, canvas.width, canvas.height)
    const { data, width, height } = picture.getImageData(0, 0, canvas.width, canvas.height)
    return jsQR(data, width, height, { inversionAttempts: 'dontInvert' })?.data ?? null
  }
}

/** Why the camera didn't start, and what to do. */
function cameraProblem(error: unknown): string {
  const name = error instanceof Error ? error.name : ''
  if (name === 'NotAllowedError') return "The camera is blocked. Allow it for this site in the browser's settings, then try again."
  if (name === 'NotFoundError') return 'This device has no camera. Scan with another one.'
  if (name === 'NotReadableError') return 'Another app is using the camera. Close it, then try again.'
  return "Couldn't start the camera. Close this and try again, or use another device."
}

/** Scans another phone's codes with the camera, and keeps its entries on this device to send. */
export default function QrScanner(props: { onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const [scan, setScan] = useState<Scan | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  useEffect(() => {
    let stopped = false
    let stream: MediaStream | null = null
    let timer: ReturnType<typeof setTimeout> | undefined
    let soFar: Scan | null = null
    // The last set read, so holding the camera there doesn't read it over and over.
    let finished: string | null = null

    async function start() {
      try {
        if (!navigator.mediaDevices) throw new Error('no camera access')
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } } })
        const picture = video.current
        // Closed while the browser was asking about the camera: turn it straight off again.
        if (stopped || !picture) return stream.getTracks().forEach((track) => track.stop())
        picture.srcObject = stream
        await picture.play()
        const read = await getReader()
        if (!stopped) void look(picture, read)
      } catch (error) {
        if (!stopped) setProblem(cameraProblem(error))
      }
    }

    async function look(picture: HTMLVideoElement, read: Reader) {
      const text = await read(picture).catch(() => null)
      if (stopped) return
      if (text) await found(text)
      if (!stopped) timer = setTimeout(() => void look(picture, read), LOOK_MS)
    }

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

    void start()
    return () => {
      stopped = true
      clearTimeout(timer)
      stream?.getTracks().forEach((track) => track.stop())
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
