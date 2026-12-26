// Tests for what Order these shows for each vendor.
import { renderToString } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { itemsTable } from './data'
import { VendorOrder } from './VendorOrder'

const LINK = 'https://example.com/item'

describe('Order these', () => {
  it("links to each item, and offers the cart CSV everywhere but Amazon, which can't take one", () => {
    const [item] = itemsTable.rows()
    const draw = (vendor: string, link: string | null) => renderToString(<VendorOrder vendor={vendor} items={[{ ...item, vendor, link }]} onDone={() => {}} />)
    const CART = 'Copy as CSV for the cart'
    // The vendor, the item's link, what shows, and what doesn't.
    const cases: [string, string | null, string[], string[]][] = [
      ['Amazon', LINK, [`href="${LINK}"`, 'Open on Amazon', 'Copy full CSV'], [CART]],
      ['Amazon', null, ['No link'], ['href=', CART]],
      ['Andy Mark', LINK, [`href="${LINK}"`, 'Product page', CART], ['Open on']],
      ['Andy Mark', null, [CART], ['href=', 'No link']],
    ]
    for (const [vendor, link, shown, hidden] of cases) {
      const page = draw(vendor, link)
      for (const text of shown) expect(page, `${vendor}, ${link}`).toContain(text)
      for (const text of hidden) expect(page, `${vendor}, ${link}`).not.toContain(text)
    }
  })
})
