// Tests for the BOM page's link to its how-to video.
import { describe, expect, it } from 'vitest'
import { renderToString } from 'react-dom/server'
import BomPage, { BOM_VIDEO } from './BomPage'

describe('the how-to video link', () => {
  it('links to the video', () => {
    expect(BOM_VIDEO).toMatch(/^https:\/\//)
    expect(renderToString(<BomPage />)).toContain(`href="${BOM_VIDEO}"`)
  })
})
