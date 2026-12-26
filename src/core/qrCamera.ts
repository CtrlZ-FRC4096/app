/**
 * Reading QR codes with the camera. The Scan page (src/core/pages/Scan.tsx)
 * uses it to open labels, and Scouting to move entries between phones.
 */

/** How often to look for a code. Quicker than Scouting's codes change (NEXT_MS in its QrTransfer.tsx), so none are skipped. */
const LOOK_MS = 120
/** The picture is shrunk to this, in pixels, before looking: plenty for our codes, and quick on an old phone. */
const LOOK_SIZE = 800
/** How much of the square camera picture the Scan page's box covers. */
export const AIM_SIZE = 0.65

type Reader = (video: HTMLVideoElement) => Promise<string | null>

/** The browser's own QR reader (Chrome on Android, mostly). TypeScript doesn't know about it yet. */
interface BuiltInReader {
  detect: (source: HTMLCanvasElement) => Promise<{ rawValue: string; boundingBox: DOMRectReadOnly }[]>
}
interface BuiltInReaderClass {
  new (options: { formats: string[] }): BuiltInReader
  getSupportedFormats: () => Promise<string[]>
}

/** A code in the picture: what it says, and the box around it. */
interface FoundCode {
  text: string
  left: number
  top: number
  right: number
  bottom: number
}

/** The browser's own reader if it has one, or jsQR, which is only downloaded here. */
async function getFinder(): Promise<(picture: CanvasRenderingContext2D) => Promise<FoundCode[]>> {
  const BuiltIn = (globalThis as { BarcodeDetector?: BuiltInReaderClass }).BarcodeDetector
  if (BuiltIn && (await BuiltIn.getSupportedFormats().catch((): string[] => [])).includes('qr_code')) {
    const reader = new BuiltIn({ formats: ['qr_code'] })
    return async (picture) => (await reader.detect(picture.canvas)).map(({ rawValue, boundingBox: { left, top, right, bottom } }) => ({ text: rawValue, left, top, right, bottom }))
  }
  const { default: jsQR } = await import('jsqr')
  return async (picture) => {
    const { data, width, height } = picture.getImageData(0, 0, picture.canvas.width, picture.canvas.height)
    const code = jsQR(data, width, height, { inversionAttempts: 'dontInvert' })
    if (!code) return []
    const corners = [code.location.topLeftCorner, code.location.topRightCorner, code.location.bottomLeftCorner, code.location.bottomRightCorner]
    const xs = corners.map((corner) => corner.x)
    const ys = corners.map((corner) => corner.y)
    return [{ text: code.data, left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) }]
  }
}

/**
 * The code at the middle of a picture this size, or null. With several labels
 * in view, the one being pointed at is the only one that counts.
 */
export function codeInMiddle(codes: FoundCode[], width: number, height: number): string | null {
  const x = width / 2
  const y = height / 2
  return codes.find((code) => code.left <= x && x <= code.right && code.top <= y && y <= code.bottom)?.text ?? null
}

/** Reads the code in the camera's picture. With `aimed`, only one in the middle, inside the box the page draws. */
async function getReader(aimed: boolean): Promise<Reader> {
  const find = await getFinder()
  const canvas = document.createElement('canvas')
  const picture = canvas.getContext('2d', { willReadFrequently: true })
  return async (video) => {
    const { videoWidth, videoHeight } = video
    // The page shows the middle square of the picture, and the box is AIM_SIZE of that.
    const box = Math.min(videoWidth, videoHeight) * AIM_SIZE
    const width = aimed ? box : videoWidth
    const height = aimed ? box : videoHeight
    const scale = Math.min(1, LOOK_SIZE / Math.max(width, height))
    canvas.width = Math.round(width * scale)
    canvas.height = Math.round(height * scale)
    if (!picture || canvas.width === 0) return null
    picture.drawImage(video, (videoWidth - width) / 2, (videoHeight - height) / 2, width, height, 0, 0, canvas.width, canvas.height)
    const codes = await find(picture)
    return aimed ? codeInMiddle(codes, canvas.width, canvas.height) : (codes[0]?.text ?? null)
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
 * With `aimed`, only the code in the middle counts, for when others may be in view.
 */
export function startScanning(
  video: HTMLVideoElement,
  onCode: (text: string) => void | Promise<void>,
  onProblem: (problem: string) => void,
  aimed = false,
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
      const read = await getReader(aimed)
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
