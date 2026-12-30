/** Short messages at the bottom of the screen, such as "Took 2 × Kraken X60 motor". */
import { createStore, useStore } from './store'

/** A button on the message, like Undo. Pressing it also puts the message away. */
export interface ToastAction {
  label: string
  onPress: () => void
}

/** How long a message stays up. One with a button stays longer, so there's time to press it. */
const SHOW_MS = 2800
const SHOW_WITH_ACTION_MS = 8000

const toastStore = createStore<{ id: number; text: string; action?: ToastAction } | null>('toast', 1, () => null, {
  keepOnReset: true,
  persist: false,
})
let timer: ReturnType<typeof setTimeout> | undefined
let counter = 0

/** Show a message, with a button on it if you pass an action. A new message replaces the last one. */
export function toast(text: string, action?: ToastAction) {
  counter += 1
  toastStore.set({ id: counter, text, action })
  clearTimeout(timer)
  timer = setTimeout(hideToast, action ? SHOW_WITH_ACTION_MS : SHOW_MS)
}

export function hideToast() {
  clearTimeout(timer)
  toastStore.set(null)
}

export function useToast() {
  return useStore(toastStore)
}
