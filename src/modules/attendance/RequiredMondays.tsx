import { useState, type FormEvent, type ReactNode } from 'react'
import { toast } from '../../core/toast'
import { InView, Panel, Pill } from '../../core/ui'
import { plural } from '../../core/format'
import type { Tone } from '../../core/registry'
import { useMemberNames } from '../../core/members'
import { href } from '../../core/router'
import { isMentor, useSession } from '../../core/session'
import {
  decideAbsence, MONDAYS_PATH, peopleTable, requiredDays, sendAbsence, useRequiredForMe, sentLate, setMondayRequired, takeBackAbsence, toCsv, useAbsences,
  useMondayMeetings, useMyMondays, useRequiredReport, type AttendanceAbsence, type AttendancePerson,
} from './data'
import {
  ABSENCE_LABEL, ABSENCE_TONE, MAX_ABSENCE_REASON, MAX_NOT_REQUIRED_REASON, MONDAY_LABEL, MONDAY_TONE, type Meeting, type MondayStatus, type RequiredRow,
} from './required'
import { dayLabel, today } from './time'

type Range = { from?: string; to?: string }

/** What a cell in the mentors' grid says, and its colour. */
const CELL: Record<MondayStatus, [text: string, className: string]> = {
  came: ['✓', 'cell-good'],
  excused: ['Excused', ''],
  waiting: ['Waiting', ''],
  missed: ['Missed', 'cell-bad'],
  upcoming: ['', ''],
}

/** While the calendar loads, or if it couldn't. */
function Loading(props: { loading: boolean; error: string | null; reload: () => void }) {
  if (props.error) {
    return (
      <div className="panel-body toolbar">
        <span className="muted">Couldn't load the team calendar: {props.error}</span>
        <button type="button" className="btn btn-sm" onClick={props.reload}>Try again</button>
      </div>
    )
  }
  return props.loading ? <p className="panel-body muted">Loading the Monday meetings from the team calendar…</p> : null
}

/** The whole address of the Monday off form, like https://app.team4096.org/#/attendance/mondays. */
function mondaysLink(): string {
  // Tests render the page without a browser, so there's no address to start from.
  const page = typeof location === 'undefined' ? '' : location.origin + location.pathname
  return page + href('attendance', MONDAYS_PATH)
}

/** Scrolls its contents into view when the page was opened from the Monday off link. */
function Focus(props: { on: boolean; children: ReactNode }) {
  return props.on ? <InView>{props.children}</InView> : <>{props.children}</>
}

/**
 * Mentors and admins: everyone's required Mondays, which Mondays are
 * required, and the Monday off requests to approve or decline. Coming means
 * clocking in that day (from the app, the kiosk, or Jibble before); only an
 * approved request counts as excused. `focus`: opened from the Monday off
 * link, so the requests come into view.
 */
export function RequiredMondaysPanel(props: { range: Range; search: string; focus?: boolean }) {
  const { meetings, loading, error, reload } = useMondayMeetings(props.range)
  const report = useRequiredReport(meetings)
  const days = requiredDays(meetings)
  const wanted = props.search.trim().toLowerCase()
  const rows = report.filter((row) => row.person.name.toLowerCase().includes(wanted))
  // Newest first, so the latest Monday is in view; only the next one still to come.
  const upcoming = days.filter((d) => d >= today())
  const shown = [...days.filter((d) => d < today()), ...upcoming.slice(0, 1)].reverse()

  function download() {
    const csv = toCsv([
      ['Name', 'Came', 'Excused', 'Missed', ...[...shown].reverse()],
      ...rows.map((row) => [row.person.name, String(row.came), String(row.excused), String(row.missed), ...[...shown].reverse().map((d) => MONDAY_LABEL[row.days.get(d)!])]),
    ])
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }))
    link.download = 'attendance-required-mondays.csv'
    link.click()
    URL.revokeObjectURL(link.href)
  }

  return (
    <>
      <Panel
        title="Required Mondays"
        aside={rows.length > 0 && shown.length > 0 && <button type="button" className="btn btn-sm" onClick={download}>Download CSV</button>}
      >
        <p className="panel-body note">
          Every Monday meeting on the team calendar is required for the students marked active on the Roster, unless it's marked not
          required below. Clocking in counts as coming. A Monday off request counts as excused once a mentor approves it. None of
          this changes points.
        </p>
        <ShareLink />
        <Loading loading={loading} error={error} reload={reload} />
        {!loading && !error && (shown.length === 0 ? (
          <p className="panel-body muted">No required Mondays in these dates. Monday meetings come from the team calendar.</p>
        ) : rows.length === 0 ? (
          <p className="panel-body muted">
            Nobody to show. Required Mondays are for the students marked active on the Roster, matched by Slack account. Change the search,
            or check the Roster.
          </p>
        ) : (
          <MondayGrid rows={rows} days={shown} />
        ))}
      </Panel>
      <Focus on={props.focus === true}>
        <AbsencesList days={days} />
      </Focus>
      {!loading && !error && <MondaysList meetings={meetings} />}
    </>
  )
}

/** A row per person, with their totals, then a column per required Monday, newest first. Most missed at the top. */
function MondayGrid(props: { rows: RequiredRow<AttendancePerson>[]; days: string[] }) {
  return (
    <div className="table-wrap">
      <table className="grid-table">
        <thead>
          <tr>
            <th>Name</th>
            <th className="num">Missed</th>
            <th className="num">Excused</th>
            <th className="num">Came</th>
            {props.days.map((day) => <th key={day} className="num day">{dayLabel(day)}</th>)}
          </tr>
        </thead>
        <tbody>
          {props.rows.map((row) => (
            <tr key={row.person.id}>
              <td>{row.person.name}</td>
              <td className={'num cell' + (row.missed > 0 ? ' cell-bad' : '')}>{row.missed}</td>
              <td className="num cell">{row.excused}</td>
              <td className="num cell">{row.came}</td>
              {props.days.map((day) => {
                const [text, className] = CELL[row.days.get(day)!]
                return <td key={day} className={'num cell ' + className}>{text}</td>
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** Each Monday meeting on the calendar, with a switch for whether it's required. Mentors and admins. */
function MondaysList(props: { meetings: Meeting[] }) {
  // The Monday being marked not required, while its reason is typed.
  const [marking, setMarking] = useState<string | null>(null)
  const [reason, setReason] = useState('')
  const [saving, setSaving] = useState(false)
  const meetings = [...props.meetings].reverse()

  async function save(day: string, required: boolean, why = '') {
    setSaving(true)
    const result = await setMondayRequired(day, required, why)
    setSaving(false)
    if (!result.ok) return toast(result.error)
    toast(required ? `${dayLabel(day)} is required again.` : `${dayLabel(day)} isn't required.`)
    setMarking(null)
    setReason('')
  }

  function submit(event: FormEvent, day: string) {
    event.preventDefault()
    void save(day, false, reason)
  }

  return (
    <Panel title="Monday meetings" aside={<span className="note">From the team calendar</span>}>
      {meetings.length === 0 ? (
        <p className="panel-body muted">No Monday meetings on the team calendar in these dates.</p>
      ) : (
        <div className="row-list">
          {meetings.map((m) => (
            <div key={m.day} style={{ flexWrap: 'wrap' }}>
              <span style={{ minWidth: 0, flex: '1 1 200px', overflowWrap: 'anywhere' }}>
                <strong>{dayLabel(m.day)}</strong> · {m.title}
                {!m.required && m.reason && <span className="note"> · {m.reason}</span>}
              </span>
              <Pill tone={m.required ? 'info' : 'plain'}>{m.required ? 'Required' : 'Not required'}</Pill>
              {marking === m.day ? (
                <form className="toolbar" style={{ flex: '1 1 100%' }} onSubmit={(e) => submit(e, m.day)} aria-label={`Mark ${dayLabel(m.day)} not required`}>
                  <label className="field" htmlFor="not-required-reason" style={{ flex: '1 1 200px' }}>
                    Why (optional)
                    <input id="not-required-reason" className="input" maxLength={MAX_NOT_REQUIRED_REASON} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Holiday, no meeting" />
                  </label>
                  <button type="submit" className="btn btn-sm btn-primary" disabled={saving}>Not required</button>
                  <button type="button" className="btn btn-sm" onClick={() => setMarking(null)}>Cancel</button>
                </form>
              ) : m.required ? (
                <button type="button" className="btn btn-sm" onClick={() => setMarking(m.day)}>Mark not required</button>
              ) : (
                <button type="button" className="btn btn-sm" disabled={saving} onClick={() => void save(m.day, true)}>Make required</button>
              )}
            </div>
          ))}
        </div>
      )}
    </Panel>
  )
}

/** The link to the Monday off form, with a button to copy it, for sending to students and parents. Mentors and admins. */
function ShareLink() {
  const link = mondaysLink()
  async function copy() {
    try {
      await navigator.clipboard.writeText(link)
      toast('Link copied. Paste it in Slack or an email to students and parents.')
    } catch {
      toast("Couldn't copy the link. Check the browser is allowed to use the clipboard, or copy it from the page.")
    }
  }
  return (
    <div className="panel-body toolbar">
      <span style={{ minWidth: 0, flex: '1 1 260px', overflowWrap: 'anywhere' }}>
        <span className="note">Link to the Monday off form, to send to students and parents. Students sign in with Slack to fill it in:</span>
        <br />
        <a href={link}>{link}</a>
      </span>
      <button type="button" className="btn btn-sm" onClick={() => void copy()}>Copy link</button>
    </div>
  )
}

/**
 * The Monday off requests for these Mondays: waiting ones first, then the
 * rest, newest Monday first, with their reasons. Mentors and admins approve
 * or decline each, can change their mind, and can remove one.
 */
function AbsencesList(props: { days: string[] }) {
  const absences = useAbsences(props.days)
  const people = peopleTable.useRows()
  const memberName = useMemberNames()
  const [saving, setSaving] = useState<string | null>(null)
  const nameOf = (absence: AttendanceAbsence) => people.find((p) => p.id === absence.person_id)?.name ?? 'Someone'
  const waiting = absences.filter((a) => a.status === 'pending')
  const shown = [...waiting, ...absences.filter((a) => a.status !== 'pending')]

  async function decide(absence: AttendanceAbsence, approve: boolean) {
    setSaving(absence.id)
    const result = await decideAbsence(absence, approve)
    setSaving(null)
    if (!result.ok) return toast(result.error)
    toast(approve ? `Approved. ${dayLabel(absence.day)} counts as excused for ${nameOf(absence)}.` : `Declined. ${nameOf(absence)} is expected on ${dayLabel(absence.day)}.`)
  }

  return (
    <Panel title="Monday off requests" aside={<span className="note">{waiting.length > 0 ? `${waiting.length} waiting` : plural(absences.length, 'request', 'requests')}</span>}>
      {shown.length === 0 ? (
        <p className="panel-body muted">Nobody has asked for a required Monday off in these dates.</p>
      ) : (
        <div className="row-list">
          {shown.map((absence) => (
            <div key={absence.id} style={{ flexWrap: 'wrap' }}>
              <span style={{ minWidth: 0, flex: '1 1 260px', overflowWrap: 'anywhere' }}>
                <strong>{nameOf(absence)}</strong> · {dayLabel(absence.day)} <Pill tone={ABSENCE_TONE[absence.status]}>{ABSENCE_LABEL[absence.status]}</Pill>
                {sentLate(absence) && <> <Pill tone="warn">Sent after</Pill></>}
                <br />
                <span className="note">“{absence.reason}”</span>
                {absence.status !== 'pending' && <span className="note"> · {ABSENCE_LABEL[absence.status]} by {memberName(absence.decided_by)}</span>}
              </span>
              <span className="toolbar" style={{ marginLeft: 'auto' }}>
                {absence.status !== 'approved' && (
                  <button type="button" className={'btn btn-sm' + (absence.status === 'pending' ? ' btn-primary' : '')} disabled={saving === absence.id} onClick={() => void decide(absence, true)}>
                    {absence.status === 'pending' ? 'Approve' : 'Approve instead'}
                  </button>
                )}
                {absence.status !== 'declined' && (
                  <button type="button" className="btn btn-sm" disabled={saving === absence.id} onClick={() => void decide(absence, false)}>
                    {absence.status === 'pending' ? 'Decline' : 'Decline instead'}
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={saving === absence.id}
                  onClick={async () => {
                    const result = await takeBackAbsence(absence)
                    toast(result.ok ? `Removed. ${dayLabel(absence.day)} counts as missed for ${nameOf(absence)} unless they checked in.` : result.error)
                  }}
                >
                  Remove
                </button>
              </span>
            </div>
          ))}
        </div>
      )}
    </Panel>
  )
}

/** What a student sees for one of their Mondays, from its status and their request. */
function myPill(status: MondayStatus, absence: AttendanceAbsence | undefined): [text: string, tone: Tone] {
  if (absence?.status === 'pending') return ['Waiting for a mentor', 'warn']
  if (absence?.status === 'approved') return ['Approved: excused', MONDAY_TONE.excused]
  if (absence?.status === 'declined') return [status === 'upcoming' ? 'Declined: please come' : 'Declined', 'crit']
  return [status === 'upcoming' ? 'Required' : MONDAY_LABEL[status], MONDAY_TONE[status]]
}

/**
 * Students and student leaders: your required Mondays for the dates being
 * counted, and the ones coming up, where you ask for one off. A mentor or
 * admin approves or declines it. Mentors and admins don't see this: the
 * Mondays aren't required for them, and they see everyone's instead.
 * `focus`: opened from the Monday off link, so this comes into view, and
 * says why there's nothing to fill in when the Mondays aren't for you.
 */
export function MyMondays(props: { range: Range; focus?: boolean }) {
  const { role } = useSession()
  const { meetings, loading, error, reload } = useMondayMeetings(props.range)
  const { person, row, absences } = useMyMondays(meetings)
  const forMe = useRequiredForMe()
  const [asking, setAsking] = useState<string | null>(null)
  if (isMentor(role)) return null
  // Only for students a mentor marked active on the Roster.
  if (!person || !forMe) {
    if (!props.focus) return null
    return (
      <Focus on>
        <Panel title="Required Mondays">
          <p className="panel-body muted">
            Required Mondays are for the students on this season's Roster, so there's nothing for you to fill in. If you're on the team this
            season, ask a mentor to mark you active on the Roster.
          </p>
        </Panel>
      </Focus>
    )
  }

  const required = requiredDays(meetings)
  const day = today()
  const coming = required.filter((d) => d >= day)
  const past = required.filter((d) => d < day).reverse()
  const absenceOn = (d: string) => absences.find((a) => a.day === d)
  // Missed, waiting, or asked about after the fact: still shown, so you can see what you sent.
  const missed = past.filter((d) => {
    const status = row?.days.get(d)
    const absence = absenceOn(d)
    return status === 'missed' || status === 'waiting' || (status === 'excused' && absence !== undefined && sentLate(absence))
  })

  return (
    <Focus on={props.focus === true}>
      <Panel
        title="Required Mondays"
        aside={row && <span className="note">Came {row.came} · Excused {row.excused} · Missed {row.missed}</span>}
      >
        <p className="panel-body note">
          Monday meetings on the team calendar are required. If you can't make one, ask for it off here, ideally a few days before. A
          mentor approves or declines it, and once it's approved it counts as excused.
        </p>
        <Loading loading={loading} error={error} reload={reload} />
        {!loading && !error && (
          <>
            {coming.length === 0 && missed.length === 0 ? (
              <p className="panel-body muted">No required Mondays in the next 4 weeks.</p>
            ) : (
              <div className="row-list">
                {/* Coming up first, soonest first; then any you missed, most recent first. */}
                {[...coming, ...missed].map((d) => {
                  const absence = absenceOn(d)
                  const [text, tone] = myPill(row?.days.get(d) ?? (d >= day ? 'upcoming' : 'missed'), absence)
                  return (
                    <div key={d} style={{ flexWrap: 'wrap' }}>
                      <span style={{ minWidth: 0, flex: '1 1 200px', overflowWrap: 'anywhere' }}>
                        <strong>{dayLabel(d)}</strong>
                        {absence && <span className="note"> · “{absence.reason}”</span>}
                      </span>
                      <Pill tone={tone}>{text}</Pill>
                      {absence ? (
                        absence.status === 'pending' && (
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={async () => {
                              const result = await takeBackAbsence(absence)
                              toast(result.ok ? 'Taken back.' : result.error)
                            }}
                          >
                            Take back
                          </button>
                        )
                      ) : asking !== d && (
                        <button type="button" className="btn btn-sm" onClick={() => setAsking(d)}>{d >= day ? 'Ask for it off' : 'Say why I missed it'}</button>
                      )}
                      {asking === d && <AbsenceForm key={d} person={person} day={d} required={required} onDone={() => setAsking(null)} />}
                    </div>
                  )
                })}
              </div>
            )}
            {missed.length > 0 && (
              <p className="panel-body note">
                Were you there, but forgot to clock in? Request the missing hours above instead: a check-in counts as coming.
              </p>
            )}
          </>
        )}
      </Panel>
    </Focus>
  )
}

/** Why you can't make a required Monday. */
function AbsenceForm(props: { person: AttendancePerson; day: string; required: string[]; onDone: () => void }) {
  const [reason, setReason] = useState('')
  const [sending, setSending] = useState(false)

  async function send(event: FormEvent) {
    event.preventDefault()
    setSending(true)
    const result = await sendAbsence(props.person, { day: props.day, reason }, props.required)
    setSending(false)
    if (!result.ok) return toast(result.error)
    toast(`Sent. A mentor will approve or decline your request for ${dayLabel(props.day)}.`)
    props.onDone()
  }

  return (
    <form className="toolbar" style={{ flex: '1 1 100%' }} onSubmit={send} aria-label={`Can't make ${dayLabel(props.day)}`}>
      <label className="field" htmlFor={`absence-${props.day}`} style={{ flex: '1 1 220px' }}>
        {props.day >= today() ? "Why can't you make it?" : 'Why did you miss it?'}
        <input
          id={`absence-${props.day}`}
          className="input"
          maxLength={MAX_ABSENCE_REASON}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="Doctor appointment, family trip…"
        />
      </label>
      <button type="submit" className="btn btn-sm btn-primary" disabled={sending}>{sending ? 'Sending…' : 'Send'}</button>
      <button type="button" className="btn btn-sm" onClick={props.onDone}>Cancel</button>
    </form>
  )
}
