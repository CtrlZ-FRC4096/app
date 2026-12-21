// Every code qr.ts makes is read back with jsQR, the same reader the scanner uses.
import jsQR from 'jsqr'
import { describe, expect, it } from 'vitest'
import { makeQr, MAX_VERSION, maxBytes, qrPath, type QrCode } from './qr'

/** What jsQR reads from a picture of the code, 3 pixels a square with the 4-square border. */
function read(code: QrCode): string | null {
  const scale = 3
  const width = (code.size + 8) * scale
  const pixels = new Uint8ClampedArray(width * width * 4).fill(255)
  code.modules.forEach((row, y) =>
    row.forEach((dark, x) => {
      if (!dark) return
      for (let py = 0; py < scale; py++) {
        for (let px = 0; px < scale; px++) pixels.fill(0, (((y + 4) * scale + py) * width + (x + 4) * scale + px) * 4, (((y + 4) * scale + py) * width + (x + 4) * scale + px) * 4 + 3)
      }
    }),
  )
  return jsQR(pixels, width, width)?.data ?? null
}

/** Text that isn't the same letter over and over, so the masks and blocks are really tested. */
const textOf = (length: number) => Array.from({ length }, (_, i) => String.fromCharCode(33 + ((i * 37 + (i >> 3)) % 90))).join('')

describe('makeQr', () => {
  it('makes codes that scan back to the same text, in every size and both levels', () => {
    for (const level of ['L', 'M'] as const) {
      const sizes = new Set<number>()
      // Steps of 7 land on every size: the smallest holds 14.
      for (let length = 1; length <= maxBytes(level); length += 7) {
        const text = textOf(length)
        const code = makeQr(text, level)!
        if (sizes.has(code.version)) continue
        sizes.add(code.version)
        expect(read(code) === text, `${level}, version ${code.version}, ${length} characters`).toBe(true)
      }
      const biggest = textOf(maxBytes(level))
      expect(read(makeQr(biggest, level)!) === biggest, `${level}, full`).toBe(true)
      expect(sizes.size, level).toBe(MAX_VERSION)
    }
  }, 60_000)

  it('gives nothing for text too long for any code', () => {
    expect(makeQr(textOf(maxBytes('M') + 1), 'M')).toBeNull()
  })

  it('draws one square for each dark one, inside the light border', () => {
    const code = makeQr('4096')!
    const dark = code.modules.flat().filter(Boolean).length
    expect(qrPath(code).match(/M/g)).toHaveLength(dark)
    expect(qrPath(code).startsWith('M4 4h1v1h-1z')).toBe(true)
  })
})
