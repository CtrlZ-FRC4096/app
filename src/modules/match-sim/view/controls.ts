/** Keyboard, game controller and touch, turned into what the driver is asking for. */
import type { Input } from '../engine/match.ts'

export type Tap = 'camera' | 'pause'

export const KEYS: [string, string][] = [
  ['W A S D', 'Drive'],
  ['J L', 'Turn'],
  ['Shift', 'Hold to pick up'],
  ['Space', 'Hold to shoot (it aims for you)'],
  ['H', 'Hold to climb'],
  ['K', 'Drive slowly'],
  ['C', 'Change camera'],
  ['P', 'Pause'],
]

const USED = ['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']

export class Controls {
  /** Set by the touch buttons and stick. */
  private touch = { x: 0, y: 0, turn: 0, intake: false, shoot: false, climb: false }
  private keys = new Set<string>()
  private pad: boolean[] = []
  private onTap: (tap: Tap) => void

  constructor(onTap: (tap: Tap) => void) {
    this.onTap = onTap
    window.addEventListener('keydown', this.down)
    window.addEventListener('keyup', this.up)
    window.addEventListener('blur', this.clear)
  }

  /** A touch button or stick changed. */
  set(change: Partial<Input>) {
    Object.assign(this.touch, change)
  }

  dispose() {
    window.removeEventListener('keydown', this.down)
    window.removeEventListener('keyup', this.up)
    window.removeEventListener('blur', this.clear)
  }

  private down = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return
    if (e.target instanceof HTMLElement && e.target.closest('input, textarea, select, [data-menu]')) return
    if (USED.includes(e.code)) e.preventDefault()
    if (!e.repeat) {
      if (e.code === 'KeyC') this.onTap('camera')
      if (e.code === 'KeyP' || e.code === 'Escape') this.onTap('pause')
    }
    this.keys.add(e.code)
  }
  private up = (e: KeyboardEvent) => void this.keys.delete(e.code)
  private clear = () => this.keys.clear()

  /** What's pressed now. `facing` is the way the camera looks, so "forward" is always away from you. */
  read(facing: number): Input {
    const k = (code: string) => (this.keys.has(code) ? 1 : 0)
    let ahead = k('KeyW') + k('ArrowUp') - k('KeyS') - k('ArrowDown') - this.touch.y
    let right = k('KeyD') - k('KeyA') + this.touch.x
    let turn = k('KeyJ') + k('ArrowLeft') - k('KeyL') - k('ArrowRight') - this.touch.turn
    let { intake, shoot, climb } = this.touch
    const pad = navigator.getGamepads?.().find((p) => p?.connected)
    if (pad) {
      const axis = (i: number) => (Math.abs(pad.axes[i] ?? 0) < 0.12 ? 0 : (pad.axes[i] ?? 0))
      const held = (i: number) => pad.buttons[i]?.pressed ?? false
      ahead -= axis(1)
      right += axis(0)
      turn -= axis(2)
      intake ||= held(6) || held(4)
      shoot ||= held(7) || held(5)
      climb ||= held(3)
      for (const [i, tap] of [[2, 'camera'], [9, 'pause']] as [number, Tap][]) {
        if (held(i) && !this.pad[i]) this.onTap(tap)
        this.pad[i] = held(i)
      }
    }
    const size = Math.max(1, Math.hypot(ahead, right))
    const slow = k('KeyK') ? 0.4 : 1
    const f = (ahead / size) * slow
    const s = (right / size) * slow
    return {
      x: f * Math.cos(facing) + s * Math.sin(facing),
      y: f * Math.sin(facing) - s * Math.cos(facing),
      turn: Math.max(-1, Math.min(1, turn)) * (slow < 1 ? 0.5 : 1),
      intake: intake || k('ShiftLeft') + k('ShiftRight') > 0,
      shoot: shoot || k('Space') > 0,
      climb: climb || k('KeyH') > 0,
    }
  }
}
