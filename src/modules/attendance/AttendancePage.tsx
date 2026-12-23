import { useEffect, useState } from 'react'
import { Callout, PageHead } from '../../core/ui'
import { href, useRoute } from '../../core/router'
import { isMentor, useSession } from '../../core/session'
import { ClockPanel } from './ClockPanel'
import { MyAttendance } from './MyAttendance'
import { RangeNote, RangePicker } from './RangePicker'
import { MyMondays } from './RequiredMondays'
import { FULL_SESSION_HOURS, POINTS } from './points'
import { rangeText } from './periods'
import { MONDAYS_PATH, TEAM_ATTENDANCE, useCountRange, useMyAttendance } from './data'
import { today } from './time'

/** A 78-second video: the Slack poll, clocking in and out, the kiosk, points and hours, missing hours, and Monday off requests. */
export const ATTENDANCE_VIDEO = 'https://drive.google.com/file/d/121eg_633ukHF1uUAjpr92uUABI5H4J7q/view?usp=sharing'

// Your own attendance, the same for every role. Mentors and admins see
// everyone's on Team attendance, in the Admin menu (TeamAttendancePage.tsx).
// The Monday off link (#/attendance/mondays) opens this page at your Required
// Mondays. For mentors it goes on to everyone's requests instead: the link in
// admins' notifications is this one too.
export default function AttendancePage() {
  const { role } = useSession()
  const mondays = useRoute().rest[0] === MONDAYS_PATH
  const toRequests = mondays && isMentor(role)
  // replace() swaps the address instead of adding one, so the back button doesn't bring you back here to be sent on again.
  useEffect(() => {
    if (toRequests) location.replace(href(TEAM_ATTENDANCE, MONDAYS_PATH))
  }, [toRequests])
  const range = useCountRange()
  const rangeName = range.period?.name ?? (range.from || range.to ? rangeText(range.from, range.to) : 'All time')
  const { person } = useMyAttendance(range)
  // The day being asked about in Your attendance's request form, when it's open.
  const [asking, setAsking] = useState<string | null>(null)
  // Counts taps on Request missing attendance, so each one brings the form into view, even when it's already open.
  const [jumps, setJumps] = useState(0)
  const request = () => {
    setAsking((day) => day ?? today())
    setJumps((n) => n + 1)
  }

  return (
    <>
      <PageHead title="Attendance">
        {isMentor(role) ? (
          <>Your own points and hours. Everyone's are on <a href={href(TEAM_ATTENDANCE)}>Team attendance</a>, in the Admin menu.</>
        ) : (
          "Your points and hours, from the Slack poll and when you clocked in and out. Ask a mentor to fix anything that's wrong."
        )}{' '}
        <a href={ATTENDANCE_VIDEO} target="_blank" rel="noopener" style={{ display: 'inline-block', padding: '10px 0' }}>
          Watch the how-to video ↗
        </a>
      </PageHead>
      <ClockPanel />
      <RangePicker range={range} />
      <RangeNote range={range} />
      <MyAttendance range={range} rangeName={rangeName} asking={asking} onAsk={setAsking} jumps={jumps} />
      <MyMondays range={range} focus={mondays} />
      {/* No link for someone with no attendance yet: there's no form to open. */}
      <PointsRules onRequest={person ? request : undefined} />
    </>
  )
}

const WRAP = { whiteSpace: 'normal' } as const

/** The points for each day, and a link that opens the request form in Your attendance. */
function PointsRules(props: { onRequest?: () => void }) {
  return (
    <Callout title="How points work">
      <div className="table-wrap">
        <table className="points-rules">
          {/* Headings may wrap here, so the table fits on a phone without swiping. */}
          <thead>
            <tr>
              <th style={WRAP}>Poll answer</th>
              <th className="num" style={WRAP}>Didn't come</th>
              <th className="num" style={WRAP}>Under {FULL_SESSION_HOURS}&nbsp;h</th>
              <th className="num" style={WRAP}>{FULL_SESSION_HOURS}&nbsp;h+</th>
            </tr>
          </thead>
          <tbody>
            {(['yes', 'no', 'none'] as const).map((answer) => (
              <tr key={answer}>
                <td>{answer === 'yes' ? 'Yes' : answer === 'no' ? 'No' : 'No answer'}</td>
                <td className="num">{POINTS[answer].none}</td>
                <td className="num">{POINTS[answer].short}</td>
                <td className="num">{POINTS[answer].full}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <span className="note">If you checked in but never checked out, that day counts as not coming until a mentor adds your check-out.</span>
      {props.onRequest && (
        <span>
          <button type="button" className="link-btn" onClick={props.onRequest}>Request missing attendance</button>
        </span>
      )}
    </Callout>
  )
}
