// Tests for the top of the BOM page: its heading and its how-to video link.
import { describe, expect, it } from 'vitest'
import { renderToString } from 'react-dom/server'
import BomPage, { BOM_VIDEO } from './BomPage'

describe('the top of the page', () => {
  it('links to the video', () => {
    expect(BOM_VIDEO).toMatch(/^https:\/\//)
    expect(renderToString(<BomPage />)).toContain(`href="${BOM_VIDEO}"`)
  })
  it('is headed BOM, not the robot\'s name', () => {
    expect(renderToString(<BomPage />)).toMatch(/<h1[^>]*>BOM<\/h1>/)
  })
})
