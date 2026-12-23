// Tests for the CNC page's link to its how-to video.
import { describe, expect, it } from 'vitest'
import { renderToString } from 'react-dom/server'
import CncPage, { CNC_VIDEO } from './CncPage'

describe('the how-to video link', () => {
  it('links to the video', () => {
    expect(CNC_VIDEO).toMatch(/^https:\/\//)
    expect(renderToString(<CncPage />)).toContain(`href="${CNC_VIDEO}"`)
  })
})
