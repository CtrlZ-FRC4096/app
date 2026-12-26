import { describe, expect, it } from 'vitest'
import { sheetsOf } from './labels'

describe('sheetsOf', () => {
  it('puts ten labels on a sheet, in order, and the rest on the next one', () => {
    const labels = (count: number) => Array.from({ length: count }, (_, i) => i)
    const cases: [number, number[]][] = [[0, []], [1, [1]], [10, [10]], [11, [10, 1]], [25, [10, 10, 5]]]
    for (const [count, sizes] of cases) {
      const sheets = sheetsOf(labels(count))
      expect(sheets.map((sheet) => sheet.length), `${count} labels`).toEqual(sizes)
      expect(sheets.flat()).toEqual(labels(count))
    }
  })
})
