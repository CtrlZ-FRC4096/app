/**
 * Makes QR codes, for sending scouting entries from a phone with no
 * connection to one with a connection (transfer.ts). Reading them from the
 * camera is jsQR's job (QrScanner.tsx); this only makes them.
 *
 * It follows the QR Code standard (ISO/IEC 18004), the same way as Project
 * Nayuki's well-known QR Code generator (MIT licence): text in byte mode,
 * the smallest version (size) that fits, and the mask that's easiest to
 * scan. qr.test.ts reads every size back with jsQR, so a mistake here fails
 * the tests rather than a scan at an event.
 *
 * Plain functions with no page: QrTransfer.tsx draws the squares.
 */

/** How much of a code can be damaged and still scan. M (15%) suits a phone screen held up to a camera. */
export type ErrorLevel = 'L' | 'M'

// Indexed by level (L, M), then version (index 0 isn't used). From the standard's tables.
const LEVELS: Record<ErrorLevel, { index: number; formatBits: number }> = { L: { index: 0, formatBits: 1 }, M: { index: 1, formatBits: 0 } }
const ECC_PER_BLOCK = [
  [-1, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28],
  [-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26],
]
const BLOCKS = [
  [-1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8],
  [-1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16],
]

/**
 * The biggest size we make. The standard goes to 40, but those are too fine
 * to scan off a phone's screen, and jsQR can't read size 23 (its table has an
 * alignment square in the wrong place). Longer text is split over several codes.
 */
export const MAX_VERSION = 20

/** A QR code: `size` by `size` squares, true for dark. Draw it with a light border 4 squares wide. */
export interface QrCode {
  version: number
  size: number
  modules: boolean[][]
}

/** How many squares of a version hold data and error correction, after the fixed patterns. */
function rawModules(version: number): number {
  let result = (16 * version + 128) * version + 64
  if (version >= 2) {
    const align = Math.floor(version / 7) + 2
    result -= (25 * align - 10) * align - 55
    if (version >= 7) result -= 36
  }
  return result
}

/** How many bytes of a version and level are for the text itself. */
function dataCodewords(version: number, level: ErrorLevel): number {
  const i = LEVELS[level].index
  return Math.floor(rawModules(version) / 8) - ECC_PER_BLOCK[i][version] * BLOCKS[i][version]
}

/** Bits for how many bytes are in the text, in byte mode. */
const countBits = (version: number) => (version <= 9 ? 8 : 16)

/** The most bytes a code can hold at this level, in the biggest version. */
export function maxBytes(level: ErrorLevel): number {
  return Math.floor((dataCodewords(MAX_VERSION, level) * 8 - 4 - countBits(MAX_VERSION)) / 8)
}

// Arithmetic in GF(2^8) with the standard's polynomial 0x11D, for Reed-Solomon error correction.
function multiply(x: number, y: number): number {
  let z = 0
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d)
    z ^= ((y >>> i) & 1) * x
  }
  return z
}

function rsDivisor(degree: number): number[] {
  const result = new Array<number>(degree - 1).fill(0)
  result.push(1)
  let root = 1
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < result.length; j++) {
      result[j] = multiply(result[j], root)
      if (j + 1 < result.length) result[j] ^= result[j + 1]
    }
    root = multiply(root, 0x02)
  }
  return result
}

function rsRemainder(data: number[], divisor: number[]): number[] {
  const result = divisor.map(() => 0)
  for (const b of data) {
    const factor = b ^ (result.shift() as number)
    result.push(0)
    divisor.forEach((coef, i) => {
      result[i] ^= multiply(coef, factor)
    })
  }
  return result
}

/** The text's bytes, padded to fill the version, split into blocks with their error correction, and interleaved. */
function codewords(bytes: Uint8Array, version: number, level: ErrorLevel): number[] {
  const bits: number[] = []
  const put = (value: number, length: number) => {
    for (let i = length - 1; i >= 0; i--) bits.push((value >>> i) & 1)
  }
  put(0x4, 4) // byte mode
  put(bytes.length, countBits(version))
  bytes.forEach((b) => put(b, 8))
  const capacity = dataCodewords(version, level) * 8
  put(0, Math.min(4, capacity - bits.length))
  put(0, (8 - (bits.length % 8)) % 8)
  for (let pad = 0xec; bits.length < capacity; pad ^= 0xec ^ 0x11) put(pad, 8)
  const data: number[] = []
  for (let i = 0; i < bits.length; i += 8) data.push(bits.slice(i, i + 8).reduce((byte, bit) => (byte << 1) | bit, 0))

  const index = LEVELS[level].index
  const numBlocks = BLOCKS[index][version]
  const eccLength = ECC_PER_BLOCK[index][version]
  const raw = Math.floor(rawModules(version) / 8)
  const shortBlocks = numBlocks - (raw % numBlocks)
  const shortLength = Math.floor(raw / numBlocks)
  const divisor = rsDivisor(eccLength)
  const blocks: number[][] = []
  for (let i = 0, k = 0; i < numBlocks; i++) {
    const block = data.slice(k, k + shortLength - eccLength + (i < shortBlocks ? 0 : 1))
    k += block.length
    const ecc = rsRemainder(block, divisor)
    // Short blocks get a gap, so every block lines up for interleaving; the gap is skipped below.
    if (i < shortBlocks) block.push(0)
    blocks.push(block.concat(ecc))
  }
  const result: number[] = []
  for (let i = 0; i < blocks[0].length; i++) {
    blocks.forEach((block, j) => {
      if (i !== shortLength - eccLength || j >= shortBlocks) result.push(block[i])
    })
  }
  return result
}

/** Where the alignment patterns go, along each side. */
function alignmentPositions(version: number): number[] {
  if (version === 1) return []
  const count = Math.floor(version / 7) + 2
  const step = Math.floor((version * 8 + count * 3 + 5) / (count * 4 - 4)) * 2
  const result = [6]
  for (let pos = version * 4 + 17 - 7; result.length < count; pos -= step) result.splice(1, 0, pos)
  return result
}

const bit = (value: number, i: number) => ((value >>> i) & 1) !== 0

/** Whether a mask turns this square over. The standard's eight masks. */
function masked(mask: number, x: number, y: number): boolean {
  switch (mask) {
    case 0: return (x + y) % 2 === 0
    case 1: return y % 2 === 0
    case 2: return x % 3 === 0
    case 3: return (x + y) % 3 === 0
    case 4: return (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0
    case 5: return ((x * y) % 2) + ((x * y) % 3) === 0
    case 6: return (((x * y) % 2) + ((x * y) % 3)) % 2 === 0
    default: return (((x + y) % 2) + ((x * y) % 3)) % 2 === 0
  }
}

/**
 * Make a QR code holding `text` (as UTF-8), in the smallest version that
 * fits. Gives null when the text is too long for MAX_VERSION: split it
 * first (transfer.ts does).
 */
export function makeQr(text: string, level: ErrorLevel = 'M'): QrCode | null {
  const bytes = new TextEncoder().encode(text)
  let version = 1
  while (version <= MAX_VERSION && 4 + countBits(version) + bytes.length * 8 > dataCodewords(version, level) * 8) version++
  if (version > MAX_VERSION) return null

  const size = version * 4 + 17
  const modules = Array.from({ length: size }, () => new Array<boolean>(size).fill(false))
  const fixed = Array.from({ length: size }, () => new Array<boolean>(size).fill(false))
  const set = (x: number, y: number, dark: boolean) => {
    modules[y][x] = dark
    fixed[y][x] = true
  }

  // Timing lines, the three finder squares, then the alignment squares.
  for (let i = 0; i < size; i++) {
    set(6, i, i % 2 === 0)
    set(i, 6, i % 2 === 0)
  }
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const x = cx + dx
        const y = cy + dy
        const distance = Math.max(Math.abs(dx), Math.abs(dy))
        if (x >= 0 && x < size && y >= 0 && y < size) set(x, y, distance !== 2 && distance !== 4)
      }
    }
  }
  const align = alignmentPositions(version)
  align.forEach((ay, i) =>
    align.forEach((ax, j) => {
      // Not where the finder squares are.
      if ((i === 0 && j === 0) || (i === 0 && j === align.length - 1) || (i === align.length - 1 && j === 0)) return
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(ax + dx, ay + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1)
    }),
  )

  const drawFormat = (mask: number) => {
    const data = (LEVELS[level].formatBits << 3) | mask
    let rem = data
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537)
    const bits = ((data << 10) | rem) ^ 0x5412
    for (let i = 0; i <= 5; i++) set(8, i, bit(bits, i))
    set(8, 7, bit(bits, 6))
    set(8, 8, bit(bits, 7))
    set(7, 8, bit(bits, 8))
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(bits, i))
    for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(bits, i))
    for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(bits, i))
    set(8, size - 8, true)
  }
  // Reserve the format squares now; they're drawn for real once the mask is chosen.
  drawFormat(0)
  if (version >= 7) {
    let rem = version
    for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25)
    const bits = (version << 12) | rem
    for (let i = 0; i < 18; i++) {
      const a = size - 11 + (i % 3)
      const b = Math.floor(i / 3)
      set(a, b, bit(bits, i))
      set(b, a, bit(bits, i))
    }
  }

  // The data, in the standard's zigzag up and down pairs of columns from the right.
  const data = codewords(bytes, version, level)
  let i = 0
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5
    for (let vert = 0; vert < size; vert++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j
        const y = ((right + 1) & 2) === 0 ? size - 1 - vert : vert
        if (!fixed[y][x] && i < data.length * 8) {
          modules[y][x] = bit(data[i >>> 3], 7 - (i & 7))
          i++
        }
      }
    }
  }

  const applyMask = (mask: number) => {
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!fixed[y][x] && masked(mask, x, y)) modules[y][x] = !modules[y][x]
  }
  let best = 0
  let lowest = Infinity
  for (let mask = 0; mask < 8; mask++) {
    applyMask(mask)
    drawFormat(mask)
    const score = penalty(modules)
    if (score < lowest) {
      lowest = score
      best = mask
    }
    applyMask(mask) // Undo it: a mask turned over twice is back where it started.
  }
  applyMask(best)
  drawFormat(best)
  return { version, size, modules }
}

/** The standard's score for how hard a code is to scan: long runs, 2×2 blocks, finder-like patterns, and too much dark or light. Lower is better. */
function penalty(modules: boolean[][]): number {
  const size = modules.length
  let result = 0
  const addHistory = (length: number, history: number[]) => {
    if (history[0] === 0) length += size // The light border before the first run.
    history.pop()
    history.unshift(length)
  }
  const countPatterns = (h: number[]) => {
    const n = h[1]
    const core = n > 0 && h[2] === n && h[3] === n * 3 && h[4] === n && h[5] === n
    return (core && h[0] >= n * 4 && h[6] >= n ? 1 : 0) + (core && h[6] >= n * 4 && h[0] >= n ? 1 : 0)
  }
  const line = (get: (i: number) => boolean) => {
    let color = false
    let run = 0
    const history = [0, 0, 0, 0, 0, 0, 0]
    for (let i = 0; i < size; i++) {
      if (get(i) === color) {
        run++
        if (run === 5) result += 3
        else if (run > 5) result++
      } else {
        addHistory(run, history)
        if (!color) result += countPatterns(history) * 40
        color = get(i)
        run = 1
      }
    }
    if (color) {
      addHistory(run, history)
      run = 0
    }
    addHistory(run + size, history)
    result += countPatterns(history) * 40
  }
  for (let y = 0; y < size; y++) line((x) => modules[y][x])
  for (let x = 0; x < size; x++) line((y) => modules[y][x])
  let dark = 0
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (modules[y][x]) dark++
      if (y < size - 1 && x < size - 1) {
        const c = modules[y][x]
        if (c === modules[y][x + 1] && c === modules[y + 1][x] && c === modules[y + 1][x + 1]) result += 3
      }
    }
  }
  const total = size * size
  result += (Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1) * 10
  return result
}

/** The code as one SVG path of its dark squares, 1 unit each, with a 4-square border: for a viewBox of `0 0 size+8 size+8`. */
export function qrPath(code: QrCode): string {
  const parts: string[] = []
  code.modules.forEach((row, y) => row.forEach((dark, x) => dark && parts.push(`M${x + 4} ${y + 4}h1v1h-1z`)))
  return parts.join('')
}
