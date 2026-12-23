// Tests for the Parts page's link to its how-to video.
import { describe, expect, it } from 'vitest'
import { renderToString } from 'react-dom/server'
import InventoryPage, { INVENTORY_VIDEO } from './InventoryPage'

describe('the how-to video link', () => {
  it('links to the video', () => {
    expect(INVENTORY_VIDEO).toMatch(/^https:\/\//)
    expect(renderToString(<InventoryPage />)).toContain(`href="${INVENTORY_VIDEO}"`)
  })
})
