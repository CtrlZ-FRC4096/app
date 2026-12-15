// The shop kiosk installs as its own app (index.html links
// public/kiosk.webmanifest on #/kiosk), so a computer or tablet at the shop
// opens straight to the kiosk instead of the home page.
import { describe, expect, it } from 'vitest'
import appManifest from '../../../public/manifest.webmanifest?raw'
import kioskManifest from '../../../public/kiosk.webmanifest?raw'
import page from '../../../index.html?raw'

const app = JSON.parse(appManifest) as Record<string, string>
const kiosk = JSON.parse(kioskManifest) as Record<string, string>
// Browsers ignore everything after # in an app's id, and an app with no id uses its start page.
const id = (manifest: Record<string, string>) => new URL(manifest.id ?? manifest.start_url, 'https://app.team4096.org/').href.split('#')[0]

describe('installing the kiosk', () => {
  it('opens the kiosk, as an app of its own beside the team app', () => {
    expect(kiosk.start_url).toBe('./#/kiosk')
    expect(id(kiosk)).not.toBe(id(app))
    expect(kiosk.name).not.toBe(app.name)
  })

  it('is what the page offers to install while showing the kiosk', () => {
    expect(page).toContain("'./kiosk.webmanifest'")
    expect(page).toContain("location.hash.indexOf('#/kiosk') === 0")
  })
})
