/**
 * Installing the app on a phone or computer, so it opens from its own icon.
 *
 * Chrome and Edge tell the page when it can be installed, and let a button
 * on the page ask. iPhones have no way to ask, so the home page shows the
 * steps instead. The panel is in src/core/pages/Install.tsx.
 */
import { thisDevice, type Device } from './push'
import { createStore, useStore } from './store'

/** What Chrome gives us to ask with. TypeScript doesn't know about it, since not every browser has it. */
interface InstallPrompt extends Event {
  prompt: () => Promise<unknown>
}

// Belongs to this visit, so it isn't saved.
const promptStore = createStore<InstallPrompt | null>('install-prompt', 1, () => null, { persist: false, keepOnReset: true })
/** Whether someone pressed Not now in this browser. */
const hiddenStore = createStore<boolean>('install-hidden', 1, () => false, { keepOnReset: true })

// Chrome says this once, soon after the page opens, so listen from the start.
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (event) => {
    // Our panel asks instead of Chrome's own banner.
    event.preventDefault()
    promptStore.set(event as InstallPrompt)
  })
  window.addEventListener('appinstalled', () => promptStore.set(null))
}

/** How to offer installing: a button, the iPhone steps, or not at all. */
export type InstallOffer = 'button' | 'iphone-steps' | null

export function installOffer(device: Pick<Device, 'ios' | 'standalone'>, canAsk: boolean, hidden: boolean): InstallOffer {
  if (device.standalone || hidden) return null
  if (canAsk) return 'button'
  return device.ios ? 'iphone-steps' : null
}

export function useInstallOffer(): InstallOffer {
  const canAsk = useStore(promptStore) !== null
  return installOffer(thisDevice(), canAsk, useStore(hiddenStore))
}

/** Ask the browser to install the app. It shows its own question. */
export async function askToInstall() {
  const event = promptStore.get()
  // Each one only works once. If they say no, Chrome sends another later.
  promptStore.set(null)
  await event?.prompt()
}

export function hideInstall() {
  hiddenStore.set(true)
}
