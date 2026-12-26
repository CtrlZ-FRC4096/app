import type { ReactNode } from 'react'

/**
 * One course, or the hands-on skills, on the Training page. It starts closed,
 * as one row with its name and how much is done, so the whole list fits on
 * the screen. Tap the row to open or close it. Several can be open at once,
 * so opening one never moves the row you just tapped.
 */
export function Section(props: { title: string; status: string; children: ReactNode }) {
  return (
    <details className="panel training-section">
      <summary>
        <h2>{props.title}</h2>
        <span className="note">{props.status}</span>
      </summary>
      {props.children}
    </details>
  )
}
