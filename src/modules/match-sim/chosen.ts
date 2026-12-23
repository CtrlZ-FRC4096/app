/** The robot you've picked to drive, remembered on this device. */
import { createStore, useStore } from '../../core/store'
import { STARTERS, readDesign, type Design } from './engine/design.ts'

const store = createStore<Design>('match-sim-robot', 1, () => STARTERS[0])

export function useChosen(): Design {
  const saved = useStore(store)
  // An older version of the page may have kept a design that no longer fits.
  const checked = readDesign(saved)
  return checked.ok ? checked.value : STARTERS[0]
}

export function choose(design: Design) {
  store.set(design)
}
