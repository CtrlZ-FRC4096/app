// Tests for the home page. They run in demo mode, signed in as the example student.
import { describe, expect, it } from 'vitest'
import { renderToString } from 'react-dom/server'
import { Home, TOUR_VIDEO } from './Home'

describe('the home page', () => {
  it('links to the video tour of the app', () => {
    expect(TOUR_VIDEO).toMatch(/^https:\/\//)
    expect(renderToString(<Home />)).toContain(`href="${TOUR_VIDEO}"`)
  })
})
