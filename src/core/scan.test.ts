import { describe, expect, it } from 'vitest'
import { binLink } from '../modules/inventory/data'
import { scannedPage } from './scan'

describe('scannedPage', () => {
  it("opens the app's own codes, from its new or old address", () => {
    const cases: [string, string][] = [
      [binLink('Rack 1/2 #3'), '#/inventory/bin/Rack%201%2F2%20%233'],
      ['https://ctrlz-frc4096.github.io/app/#/batteries', '#/batteries'],
      ['https://app.team4096.org', '#/'],
    ]
    for (const [text, page] of cases) expect(scannedPage(text), text).toBe(page)
  })

  it('refuses everything else', () => {
    const others = [
      'https://example.com/#/inventory',
      'https://app.team4096.org.example.com/#/inventory',
      'http://app.team4096.org/#/inventory',
      'https://ctrlz-frc4096.github.io/other/#/inventory',
      'https://app.team4096.org/#/inventory/%E0%A4%A',
      'javascript:alert(1)',
      'Bin E2',
      '',
    ]
    for (const text of others) expect(scannedPage(text), text).toBeNull()
  })
})
