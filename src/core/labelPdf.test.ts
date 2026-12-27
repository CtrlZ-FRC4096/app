import { afterEach, describe, expect, it, vi } from 'vitest'
import { labelsPdf, printLabels, wrap } from './labelPdf'
import type { PrintLabel } from './labels'

const label = (i: number, title = `Bin ${i}`): PrintLabel => ({ key: String(i), title, note: 'Scan me', link: `https://app.team4096.org/#/inventory/bin/${i}` })
const labels = (count: number) => Array.from({ length: count }, (_, i) => label(i))

afterEach(() => vi.unstubAllGlobals())

describe('labelsPdf', () => {
  it('has a letter page for every ten labels, and says rightly where each part of the file starts', () => {
    const pdf = labelsPdf(labels(11))
    expect(pdf).toContain('/Count 2')
    expect(pdf).toContain('/MediaBox [0 0 612 792]')
    const starts = [...pdf.matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]))
    expect(starts).toHaveLength(8)
    starts.forEach((start, i) => expect(pdf.slice(start).startsWith(`${i + 1} 0 obj`)).toBe(true))
    expect(pdf.slice(Number(/startxref\n(\d+)/.exec(pdf)![1])).startsWith('xref')).toBe(true)
  })

  it('only has plain characters, so its lengths are right whatever a bin is called', () => {
    expect(labelsPdf([label(1, 'Señor’s (big) 🔩')])).toMatch(/^[\x20-\x7e\n]*$/)
  })
})

describe('wrap', () => {
  it('breaks between words, and inside a word that is too long by itself', () => {
    expect(wrap('Battery cart', 24, 100)).toEqual(['Battery', 'cart'])
    expect(wrap('ABCDEFGH', 36, 60).join('')).toBe('ABCDEFGH')
    expect(wrap('ABCDEFGH', 36, 60).length).toBeGreaterThan(1)
  })
})

describe('printLabels', () => {
  const device = (userAgent: string, share: () => Promise<void>) => {
    const print = vi.fn()
    vi.stubGlobal('window', { print })
    vi.stubGlobal('navigator', { userAgent, maxTouchPoints: 5, canShare: () => true, share })
    return print
  }

  it('shares a PDF on an iPhone, and prints the page anywhere else', async () => {
    const share = vi.fn(async (_data?: { files: File[] }) => {})
    const print = device('iPhone', share)
    expect(await printLabels(labels(1))).toBeNull()
    expect(share.mock.calls[0][0]!.files[0]).toMatchObject({ name: 'Ctrl-Z labels.pdf', type: 'application/pdf' })
    expect(print).not.toHaveBeenCalled()
    const elsewhere = device('Windows', share)
    await printLabels(labels(1))
    expect(elsewhere).toHaveBeenCalledOnce()
    expect(share).toHaveBeenCalledOnce()
  })

  it('says nothing when they close the Share menu, and what to do when it fails', async () => {
    device('iPhone', async () => { throw Object.assign(new Error(), { name: 'AbortError' }) })
    expect(await printLabels(labels(1))).toBeNull()
    device('iPhone', async () => { throw new Error('no') })
    expect(await printLabels(labels(1))).toMatch(/computer/)
  })
})
