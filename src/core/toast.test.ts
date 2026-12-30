import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { toast, useToast } from './toast'

/** The message on screen now, or '' for none. */
const showing = () => renderToStaticMarkup(createElement(() => useToast()?.text ?? ''))

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.runAllTimers()
  vi.useRealTimers()
})

it('keeps a message with a button up longer than a plain one, and gives each new message its own full time', () => {
  toast('Saved.')
  vi.advanceTimersByTime(4000)
  expect(showing()).toBe('')

  toast('Done: Sweep the shop floor', { label: 'Undo', onPress: () => {} })
  vi.advanceTimersByTime(4000)
  expect(showing()).toBe('Done: Sweep the shop floor')

  toast('Saved.')
  vi.advanceTimersByTime(2000)
  expect(showing()).toBe('Saved.')
  vi.advanceTimersByTime(4000)
  expect(showing()).toBe('')
})
