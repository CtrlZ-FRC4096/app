// Tests for the Purchasing page's how-to video links: everyone sees the
// video on asking for something, and only people who can order (mentors and
// purchasers) see the one on ordering.
import { afterEach, describe, expect, it } from 'vitest'
import { renderToString } from 'react-dom/server'
import { setDemoRole } from '../../core/demo'
import PurchasingPage, { PURCHASER_VIDEO, STUDENT_VIDEO } from './PurchasingPage'

afterEach(() => setDemoRole('student'))

describe('the how-to video links', () => {
  it('shows the purchaser video only to people who can order', () => {
    expect(STUDENT_VIDEO).toMatch(/^https:\/\//)
    expect(PURCHASER_VIDEO).toMatch(/^https:\/\//)
    // Alex, the demo student, isn't a purchaser. Pat, the demo mentor, can order.
    for (const [role, seesPurchaser] of [['student', false], ['mentor', true]] as const) {
      setDemoRole(role)
      const html = renderToString(<PurchasingPage />)
      expect(html).toContain(`href="${STUDENT_VIDEO}"`)
      expect(html.includes(`href="${PURCHASER_VIDEO}"`)).toBe(seesPurchaser)
    }
  })
})
