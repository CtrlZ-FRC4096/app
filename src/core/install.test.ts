import { describe, expect, it } from 'vitest'
import { installOffer, type InstallOffer } from './install'

describe('installOffer', () => {
  it('offers a button where the browser can ask, steps on an iPhone, and nothing once installed or hidden', () => {
    const cases: [string, { ios: boolean; standalone: boolean }, boolean, boolean, InstallOffer][] = [
      ['Chrome that can install it', { ios: false, standalone: false }, true, false, 'button'],
      ['an iPhone in the browser', { ios: true, standalone: false }, false, false, 'iphone-steps'],
      ['a browser that can\'t install it', { ios: false, standalone: false }, false, false, null],
      ['opened from its icon', { ios: true, standalone: true }, false, false, null],
      ['Not now, in Chrome', { ios: false, standalone: false }, true, true, null],
      ['Not now, on an iPhone', { ios: true, standalone: false }, false, true, null],
    ]
    for (const [name, device, canAsk, hidden, offer] of cases) expect(installOffer(device, canAsk, hidden), name).toBe(offer)
  })
})
