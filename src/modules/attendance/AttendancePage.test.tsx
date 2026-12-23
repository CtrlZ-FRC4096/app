// Tests for the Attendance page's link to its how-to video.
import { describe, expect, it } from 'vitest'
import { renderToString } from 'react-dom/server'
import AttendancePage, { ATTENDANCE_VIDEO } from './AttendancePage'

describe('the how-to video link', () => {
  it('links to the video', () => {
    expect(ATTENDANCE_VIDEO).toMatch(/^https:\/\//)
    expect(renderToString(<AttendancePage />)).toContain(`href="${ATTENDANCE_VIDEO}"`)
  })
})
