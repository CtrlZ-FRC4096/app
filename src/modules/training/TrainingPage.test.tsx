// Tests for the Training page's list of courses.
import { renderToString } from 'react-dom/server'
import { expect, it } from 'vitest'
import { COURSES } from './data'
import TrainingPage from './TrainingPage'

it('shows every course and the hands-on skills as closed rows, so none is far down the page', () => {
  const html = renderToString(<TrainingPage />)
  const rows = [...html.matchAll(/<details([^>]*)><summary><h2>([^<]*)<\/h2>/g)]
  expect(rows.map((row) => row[2])).toEqual([...COURSES.map((course) => course.name), 'Hands-on skills'])
  for (const [, attributes, name] of rows) expect(attributes, name).not.toMatch(/\bopen\b/)
})
