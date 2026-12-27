import { href, parseRoute } from './router'

/** Where the app lives, now and before it moved. Labels have one of these printed in them. */
const APP_ADDRESSES = ['https://app.team4096.org/', 'https://ctrlz-frc4096.github.io/app/']

/**
 * The page a scanned QR code opens, like '#/inventory/bin/Bin%20E2', or null
 * if the code isn't one of ours. Only the part after # is used, so a code
 * can never send anyone to another website.
 */
export function scannedPage(text: string): string | null {
  try {
    const url = new URL(text.trim())
    if (!APP_ADDRESSES.includes(url.origin + url.pathname)) return null
    // A damaged code (a cut-off %E0) isn't one of ours: this throws.
    decodeURIComponent(url.hash)
    const { id, rest } = parseRoute(url.hash)
    return href(id, ...rest)
  } catch {
    // Not a web address, or one that's damaged.
    return null
  }
}
