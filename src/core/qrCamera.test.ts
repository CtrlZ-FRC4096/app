import { describe, expect, it } from 'vitest'
import { codeInMiddle } from './qrCamera'

describe('codeInMiddle', () => {
  it('picks the label being pointed at, whatever order they were found in, and none when pointing between them', () => {
    const at = (text: string, left: number, top: number) => ({ text, left, top, right: left + 40, bottom: top + 40 })
    const middle = at('Bin E2', 30, 30)
    const above = at('Printer bin', 30, -20)
    const beside = at('Bin E3', 75, 30)
    expect(codeInMiddle([above, middle, beside], 100, 100)).toBe('Bin E2')
    expect(codeInMiddle([beside, middle, above], 100, 100)).toBe('Bin E2')
    expect(codeInMiddle([above, beside], 100, 100)).toBeNull()
    expect(codeInMiddle([], 100, 100)).toBeNull()
  })
})
