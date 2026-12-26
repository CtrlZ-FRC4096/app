/**
 * Reading QR codes with the camera. The Scan page (src/core/pages/Scan.tsx)
 * uses it to open labels, and Scouting to move entries between phones.
 */

/** How often to look for a code. Quicker than Scouting's codes change (NEXT_MS in its QrTransfer.tsx), so none are skipped. */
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

/**
 * Show the back camera in `video` and call `onCode` with the text of each
 * code it sees, over and over while one is in view. Gives back a function
 * that stops it and turns the camera off: call it when the page closes.
 */
export function startScanning(
  video: HTMLVideoElement,
  onCode: (text: string) => void | Promise<void>,
  onProblem: (problem: string) => void,
): () => void {
  let stopped = false
  let stream: MediaStream | null = null
  let timer: ReturnType<typeof setTimeout> | undefined

  async function start() {
    try {
      if (!navigator.mediaDevices) throw new Error('no camera access')
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } } })
      // Closed while the browser was asking about the camera: turn it straight off again.
      if (stopped) return stream.getTracks().forEach((track) => track.stop())
      video.srcObject = stream
      await video.play()
      const read = await getReader()
      if (!stopped) void look(read)
    } catch (error) {
      if (!stopped) onProblem(cameraProblem(error))
    }
  }

  async function look(read: Reader) {
    const text = await read(video).catch(() => null)
    if (stopped) return
    if (text) await onCode(text)
    if (!stopped) timer = setTimeout(() => void look(read), LOOK_MS)
  }

  void start()
  return () => {
    stopped = true
    clearTimeout(timer)
    stream?.getTracks().forEach((track) => track.stop())
  }
}
