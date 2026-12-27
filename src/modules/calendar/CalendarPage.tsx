import { useEffect, useState, type FormEvent } from 'react'
import { flushSync } from 'react-dom'
import { canChangeEvent, canSetSignUps, EVENT_LIMITS, type CalendarEvent } from '../../core/calendar'
import { plural } from '../../core/format'
import { useMemberNames, useMembers } from '../../core/members'
import { navigate, useRoute } from '../../core/router'
import { isLeader, useSession, type User } from '../../core/session'
import type { Result } from '../../core/table'
import { toast } from '../../core/toast'
import { Callout, InView, PageHead, Panel, Pick } from '../../core/ui'
import {
  JOB_LIMITS,
  MAX_SIGN_UP_LINKS,
  SIGN_UP_KINDS,
  SIGN_UP_NAME_LIMIT,
  LIST_WEEKS,
  addEventWithRoles,
  addJob,
  splitList,
  blankEventForm,
  blankLink,
  blankRole,
  canManageSignUps,
  canTakeSignUps,
  cancelSignUp,
  changeEvent,
  duplicateForm,
  eventLink,
  eventQr,
  eventsByDay,
  formFromEvent,
  hasEnded,
  isFull,
  jobGoingText,
  jobText,
  jobsFor,
  linkedEventId,
  loadEvents,
  moveDay,
  notSignedUp,
  pastByDay,
  removeEvent,
  removeJob,
  setJobSpots,
  setSignUps,
  shownDescription,
  signUp,
  signUpButtonText,
  signUpLinks,
  signUpsFor,
  timeOfDay,
  updatedText,
  useCalendar,
  useJobs,
  useSignUps,
  type EventForm,
  type Job,
  type RoleFields,
  type SignUp,
  type SignUpLink,
} from './data'
import { MonthView } from './MonthView'
import { qrPath } from '../scouting/qr'

/** For buttons people tap on a phone: 44px tall, like Scouting's (src/modules/scouting/FieldDrawing.tsx). */
const TAP = { minHeight: 44 }

// The page reads the events and sign-ups with hooks (useCalendar,
// useSignUps) and changes them with functions from data.ts. It never saves
// anything itself.
export default function CalendarPage() {
  const user = useSession()
  const { events, loadedAt, error, loading } = useCalendar()
  const signUps = useSignUps()
  const jobs = useJobs()
  // The Add event form, when it's open: blank, or a copy of an event (Duplicate).
  const [adding, setAdding] = useState<{ from: CalendarEvent | null } | null>(null)
  // The event whose Change form is open, if any.
  const [changing, setChanging] = useState<string | null>(null)
  // The list shows the next few weeks until someone asks for the rest of the year.
  const [showLater, setShowLater] = useState(false)
  // And the past year's events, above the rest, until someone asks for them.
  const [showPast, setShowPast] = useState(false)
  const { soon, later } = splitList(eventsByDay(events))
  const past = pastByDay(events)
  // An event's link (Copy link) opens the page at it, showing the past or later events if it's there.
  const linked = linkedEventId(useRoute())
  const has = (list: typeof past) => linked !== null && list.some((d) => d.events.some((e) => e.id === linked))
  const pastShown = showPast || has(past)
  const laterShown = showLater || has(later)
  const linkedFound = has(past) || has(soon) || has(later)
  const days = [...(pastShown ? past : []), ...soon, ...(laterShown ? later : [])]

  // Wait a frame before scrolling: the app scrolls every page to the top when it opens
  // (src/App.tsx), just after this runs. This returns a cleanup on purpose, to cancel the wait.
  useEffect(() => {
    if (!linkedFound || !linked) return
    const frame = requestAnimationFrame(() => goToEvent(linked))
    return () => cancelAnimationFrame(frame)
  }, [linked, linkedFound])

  // Hiding the past or later events forgets the link, so they stay hidden.
  function toggleList(set: (shown: boolean) => void, shown: boolean) {
    if (linked) navigate('calendar')
    set(!shown)
  }

  // Tapping a day in the month that's in the past, or past the first few weeks, shows those days first, so there's a day to go to.
  function pickDay(day: string) {
    if (!showLater && later.some((d) => d.day === day)) flushSync(() => setShowLater(true))
    if (!showPast && past.some((d) => d.day === day)) flushSync(() => setShowPast(true))
    goToDay(day)
  }

  return (
    <>
      <PageHead title="Calendar">
        What's coming up on the team calendar, up to a year ahead, and the past year's events with who went. Student leaders and mentors add events here or in Google Calendar, and everyone sees them.
      </PageHead>
      <div className="toolbar">
        <button type="button" className="btn btn-sm" disabled={loading} onClick={() => void loadEvents()}>
          {loading ? 'Loading…' : 'Refresh'}
        </button>
        {/* Only student leaders and mentors see Add event. The server function checks this too. */}
        {isLeader(user.role) && !adding && (
          <button type="button" className="btn btn-sm btn-primary" onClick={() => setAdding({ from: null })}>
            Add event
          </button>
        )}
        <span className="note">{updatedText(loadedAt)}</span>
      </div>
      {adding && (
        // Duplicate opens this at the top, away from the event's button, so it scrolls into view.
        // The key opens a fresh form for each event duplicated.
        <InView key={adding.from?.id ?? 'blank'}>
          <Panel title={adding.from ? `Duplicate ${adding.from.title}` : 'Add an event'}>
            {adding.from && <p className="panel-body note">Change the day, and anything else, then save. Its roles are filled in too, but not who signed up.</p>}
            <EventFormFields
              idPrefix="add-event"
              initial={adding.from ? duplicateForm(adding.from) : blankEventForm()}
              saveLabel="Add event"
              isNew
              onSave={addEventWithRoles}
              onDone={() => setAdding(null)}
            />
          </Panel>
        </InView>
      )}
      {linked && loadedAt && !linkedFound && (
        <Callout title="Couldn't find that event">
          <span>It may have been removed, or be more than a year away. Here's the rest of the team calendar.</span>
        </Callout>
      )}
      {error && (
        <Callout title="Couldn't load the team calendar">
          <span>
            {error}
            {loadedAt && ' These are the events from the last time it loaded.'}
          </span>
        </Callout>
      )}
      <MonthView events={events} loadedAt={loadedAt} onPickDay={pickDay} />
      {past.length > 0 && (
        <div className="toolbar">
          <button type="button" className="btn" style={TAP} onClick={() => toggleList(setShowPast, pastShown)}>
            {pastShown ? 'Hide past events' : `Show past events (${plural(past.length, 'day', 'days')})`}
          </button>
        </div>
      )}
      {days.length === 0 ? (
        <Panel>
          <p className="panel-body muted">
            {loadedAt ? `Nothing on the team calendar in the next ${later.length > 0 ? `${LIST_WEEKS} weeks` : 'year'}.` : loading ? 'Loading the team calendar…' : 'No events loaded yet.'}
          </p>
        </Panel>
      ) : (
        days.map((day) => (
          // The heading has an id, so the month above can scroll to it. tabIndex -1 lets it take the
          // focus, and the margin keeps it clear of the top bar, like InView.
          <Panel key={day.day} title={<h2 id={dayId(day.day)} tabIndex={-1} style={{ scrollMarginTop: 160 }}>{day.label}</h2>}>
            <div className="row-list">
              {day.events.map((event) =>
                changing === event.id ? (
                  // A block, not a row, so the form gets the whole width. The form has its own padding.
                  <div key={event.id} style={{ display: 'block', padding: 0 }}>
                    <EventFormFields
                      idPrefix={`change-${event.id}`}
                      initial={formFromEvent(event)}
                      saveLabel="Save changes"
                      onSave={async (form) => {
                        const saved = await changeEvent(event, form)
                        return saved.ok ? { ok: true, value: 'Saved.' } : saved
                      }}
                      onDone={() => setChanging(null)}
                    />
                  </div>
                ) : (
                  <EventRow
                    key={event.id}
                    event={event}
                    user={user}
                    signUps={signUps}
                    jobs={jobsFor(jobs, event)}
                    onChange={() => setChanging(event.id)}
                    onDuplicate={() => setAdding({ from: event })}
                    linked={event.id === linked}
                  />
                ),
              )}
            </div>
          </Panel>
        ))
      )}
      {later.length > 0 && (
        <div className="toolbar">
          <button type="button" className="btn" style={TAP} onClick={() => toggleList(setShowLater, laterShown)}>
            {laterShown ? `Show only the next ${LIST_WEEKS} weeks` : `Show later events (${plural(later.length, 'more day', 'more days')})`}
          </button>
        </div>
      )}
    </>
  )
}

/** The id of a day's heading in the list, for the month to go to. */
const dayId = (day: string) => `calendar-day-${day}`

/**
 * Scroll down to a day in the list from the month. This scrolls by id, not with
 * a #link: the part of the address after # says which page is open
 * (src/core/router.ts), so a #link would leave the page.
 */
/** The id of an event's row, for its link to go to. */
const eventId = (id: string) => `calendar-event-${id}`

/** Scroll to an event, for its link (Copy link). By id, like goToDay(). */
function goToEvent(id: string) {
  const row = document.getElementById(eventId(id))
  if (!row) return
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  row.scrollIntoView({ block: 'start', behavior: still ? 'auto' : 'smooth' })
}

function goToDay(day: string) {
  const heading = document.getElementById(dayId(day))
  if (!heading) return
  // A jump, not a glide, on devices set to reduce motion, like InView.
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  heading.scrollIntoView({ block: 'start', behavior: still ? 'auto' : 'smooth' })
  // So keyboard and screen reader users carry on from that day.
  heading.focus({ preventScroll: true })
}

/** One event: when and where, who's going, and its buttons. */
function EventRow(props: { event: CalendarEvent; user: User; signUps: SignUp[]; jobs: Job[]; onChange: () => void; onDuplicate: () => void; linked: boolean }) {
  const { event, user, jobs } = props
  const nameOf = useMemberNames()
  const [busy, setBusy] = useState(false)
  const description = shownDescription(event.description)
  const links = signUpLinks(event.description)
  const going = signUpsFor(props.signUps, event)
  // With jobs, people sign up for a job instead, and these are the ones from before the jobs were added.
  const goingToEvent = signUpsFor(props.signUps, event, null)
  const imGoing = goingToEvent.some((s) => s.created_by === user.id)
  const hasJobs = event.signUps && jobs.length > 0
  const open = event.signUps && !hasEnded(event)
  // Only student leaders and mentors see Change, Remove, Edit list, and Take or Stop sign-ups. The server function and the database check this too.
  const canChange = canChangeEvent(event, user)
  const canEditList = open && canManageSignUps(user)
  // Any event, including ones made in Google Calendar: only its sign-ups change.
  const canTake = canSetSignUps(user) && canTakeSignUps(event)
  const canStop = canSetSignUps(user) && open
  const [editingList, setEditingList] = useState(false)
  const [addingJob, setAddingJob] = useState(false)

  async function toggleSignUp() {
    setBusy(true)
    const result = imGoing ? await cancelSignUp(event) : await signUp(event)
    setBusy(false)
    toast(result.ok ? (imGoing ? "You're off the list." : "You're signed up.") : result.error)
  }

  async function turnSignUps(on: boolean) {
    if (!on && going.length > 0) {
      const who = plural(going.length, 'person has', 'people have')
      if (!window.confirm(`Stop sign-ups for ${event.title}? ${who} signed up. They stay on the list, hidden, and come back if you take sign-ups again.`)) return
    }
    setBusy(true)
    const result = await setSignUps(event, on)
    setBusy(false)
    toast(result.ok ? (on ? 'Taking sign-ups. Everyone can sign up for it now.' : 'Sign-ups stopped.') : result.error)
  }

  async function remove() {
    const signedUp = going.length ? ` ${plural(going.length, 'person has', 'people have')} signed up.` : ''
    if (!window.confirm(`Remove ${event.title} from the team calendar?${signedUp}`)) return
    setBusy(true)
    const result = await removeEvent(event)
    setBusy(false)
    toast(result.ok ? 'Removed from the team calendar.' : result.error)
  }

  return (
    // flexWrap lets the buttons move under the event on a narrow phone, instead of squeezing it.
    // The id lets the event's link scroll here. The linked event gets a blue outline, so it's easy to spot.
    <div
      id={eventId(event.id)}
      className="calendar-row"
      style={{ flexWrap: 'wrap', scrollMarginTop: 160, ...(props.linked ? { outline: '2px solid var(--blue)', outlineOffset: -2, borderRadius: 8 } : {}) }}
    >
      <span style={{ minWidth: 0, overflowWrap: 'anywhere', flex: '1 1 14rem' }}>
        <strong>{event.title}</strong>
        <br />
        <span className="note">
          {timeOfDay(event)}
          {event.location && ` · ${event.location}`}
        </span>
        {description && (
          <>
            <br />
            <span className="note">{description}</span>
          </>
        )}
        {event.signUps && !hasJobs && (
          <>
            <br />
            <span className="note">
              {going.length === 0 ? 'No one has signed up yet.' : `Going (${going.length}): ${going.map((s) => nameOf(s.created_by)).join(', ')}`}
            </span>
          </>
        )}
        {hasJobs && goingToEvent.length > 0 && (
          <>
            <br />
            <span className="note">Signed up before there were roles: {goingToEvent.map((s) => nameOf(s.created_by)).join(', ')}</span>
          </>
        )}
      </span>
      {/* maxWidth lets the buttons wrap onto two lines on a phone instead of making the page scroll sideways. */}
      <span className="toolbar" style={{ marginLeft: 'auto', maxWidth: '100%' }}>
        {links.map((found, i) => (
          // overflowWrap lets a long name wrap inside its button instead of pushing the page sideways.
          <a key={i} className="btn btn-sm btn-primary" style={{ ...TAP, overflowWrap: 'anywhere' }} href={found.link} target="_blank" rel="noreferrer">
            {signUpButtonText(found)} ↗
          </a>
        ))}
        {open && !hasJobs && (
          <button type="button" className={imGoing ? 'btn btn-sm' : 'btn btn-sm btn-primary'} style={TAP} disabled={busy} onClick={() => void toggleSignUp()}>
            {imGoing ? 'Cancel sign-up' : 'Sign up'}
          </button>
        )}
        {canEditList && !addingJob && (
          <button type="button" className="btn btn-sm" style={TAP} onClick={() => setAddingJob(true)}>
            Add role
          </button>
        )}
        {canEditList && (
          <button type="button" className="btn btn-sm" aria-expanded={editingList} onClick={() => setEditingList(!editingList)}>
            {editingList ? 'Done' : 'Edit list'}
          </button>
        )}
        {canTake && (
          <button type="button" className="btn btn-sm" disabled={busy} onClick={() => void turnSignUps(true)}>
            Take sign-ups
          </button>
        )}
        {canStop && (
          <button type="button" className="btn btn-sm" disabled={busy} onClick={() => void turnSignUps(false)}>
            Stop sign-ups
          </button>
        )}
        {/* For slides, Slack or an email: a link, or a QR code, that opens the calendar at this event. */}
        {(event.signUps || links.length > 0) && (
          <>
            <button type="button" className="btn btn-sm" style={TAP} onClick={() => void copyLink(event)}>
              Copy link
            </button>
            <button type="button" className="btn btn-sm" style={TAP} onClick={() => void copyQrCode(event)}>
              Copy QR code
            </button>
          </>
        )}
        {event.url && (
          <a className="btn btn-sm" href={event.url} target="_blank" rel="noreferrer">
            Open
          </a>
        )}
        {/* Any event, including ones made in Google Calendar and past ones: the copy is a new event the app adds. */}
        {isLeader(user.role) && (
          <button type="button" className="btn btn-sm" disabled={busy} onClick={props.onDuplicate}>
            Duplicate
          </button>
        )}
        {canChange && (
          <>
            <button type="button" className="btn btn-sm" disabled={busy} onClick={props.onChange}>
              Change
            </button>
            <button type="button" className="btn btn-sm" disabled={busy} onClick={() => void remove()}>
              Remove
            </button>
          </>
        )}
      </span>
      {hasJobs && <JobList event={event} jobs={jobs} user={user} signUps={props.signUps} open={open} />}
      {canEditList && addingJob && <AddJobForm event={event} onDone={() => setAddingJob(false)} />}
      {canEditList &&
        editingList &&
        (hasJobs ? (
          <>
            {jobs.map((job) => (
              <SignUpList key={job.id} event={event} signUps={props.signUps} job={job} />
            ))}
            {goingToEvent.length > 0 && <SignUpList event={event} signUps={props.signUps} job={null} canAdd={false} />}
          </>
        ) : (
          <SignUpList event={event} signUps={props.signUps} job={null} />
        ))}
    </div>
  )
}

/** Copy an event's link, to paste in slides, Slack or an email. */
async function copyLink(event: CalendarEvent) {
  try {
    await navigator.clipboard.writeText(eventLink(event))
    toast('Link copied. It opens the team calendar at this event, after signing in.')
  } catch {
    toast(`Couldn't copy the link. Check the browser is allowed to use the clipboard, or copy this: ${eventLink(event)}`)
  }
}

/** Copy an event's QR code as a picture, to paste in slides or a poster. */
async function copyQrCode(event: CalendarEvent) {
  try {
    // Safari only allows this straight after the tap, so the picture is
    // handed over while it's still being made.
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': qrPicture(event) })])
    toast('QR code copied as a picture. Paste it into your slides. It opens this event in the app, after signing in.')
  } catch {
    toast("Couldn't copy the QR code. Check the browser is allowed to use the clipboard, or try Chrome, Edge or Safari.")
  }
}

/** The code as a PNG about 1,000 pixels wide, black on white with a white border, so it stays sharp on a poster. */
async function qrPicture(event: CalendarEvent): Promise<Blob> {
  const code = eventQr(event)
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('2d')
  if (!code || !context) throw new Error('No QR code')
  const squares = code.size + 8
  // A whole number of pixels per square keeps the edges crisp.
  const scale = Math.ceil(1000 / squares)
  canvas.width = canvas.height = squares * scale
  context.fillStyle = 'white'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.scale(scale, scale)
  context.fillStyle = 'black'
  context.fill(new Path2D(qrPath(code)))
  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('No picture'))), 'image/png'))
}

/** An event's jobs, each with who's doing it and a Sign up button. */
function JobList(props: { event: CalendarEvent; jobs: Job[]; user: User; signUps: SignUp[]; open: boolean }) {
  const { event, user } = props
  const nameOf = useMemberNames()
  const [busy, setBusy] = useState(false)

  async function toggle(job: Job, imGoing: boolean) {
    setBusy(true)
    const result = imGoing ? await cancelSignUp(event, undefined, job.id) : await signUp(event, undefined, job.id)
    setBusy(false)
    toast(result.ok ? (imGoing ? `You're off ${job.name}.` : `You're signed up for ${job.name}.`) : result.error)
  }

  return (
    // Its own lines under the event, the whole width of the row.
    <div style={{ flexBasis: '100%', minWidth: 0, display: 'grid', gap: 10 }}>
      {props.jobs.map((job) => {
        const going = signUpsFor(props.signUps, event, job.id)
        const imGoing = going.some((s) => s.created_by === user.id)
        const full = isFull(job, props.signUps)
        return (
          <div key={job.id} className="toolbar" style={{ flexWrap: 'wrap' }}>
            <span style={{ minWidth: 0, overflowWrap: 'anywhere', flex: '1 1 12rem' }}>
              <strong>{jobText(job)}</strong>
              <br />
              <span className="note">{jobGoingText(job, going.map((s) => nameOf(s.created_by)))}</span>
            </span>
            {props.open &&
              (full && !imGoing ? (
                <button type="button" className="btn btn-sm" style={TAP} disabled>
                  Full
                </button>
              ) : (
                <button type="button" className={imGoing ? 'btn btn-sm' : 'btn btn-sm btn-primary'} style={TAP} disabled={busy} onClick={() => void toggle(job, imGoing)}>
                  {imGoing ? 'Cancel sign-up' : 'Sign up'}
                </button>
              ))}
          </div>
        )
      })}
    </div>
  )
}

/** For student leaders and mentors: add a job, like Concessions, to an event. */
function AddJobForm(props: { event: CalendarEvent; onDone: () => void }) {
  const [name, setName] = useState('')
  const [shift, setShift] = useState('')
  const [spots, setSpots] = useState('')
  const [busy, setBusy] = useState(false)
  const id = (field: string) => `job-${props.event.id}-${field}`

  async function save(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    const result = await addJob(props.event, { name, shift, spots })
    setBusy(false)
    toast(result.ok ? `Added ${result.value.name}. People can sign up for it now.` : result.error)
    if (result.ok) {
      setName('')
      setShift('')
      setSpots('')
    }
  }

  return (
    <form style={{ flexBasis: '100%', minWidth: 0 }} onSubmit={save} aria-label={`Add a role to ${props.event.title}`}>
      <div className="toolbar" style={{ flexWrap: 'wrap', alignItems: 'end' }}>
        <label className="field" htmlFor={id('name')}>
          Role
          <input id={id('name')} className="input" maxLength={JOB_LIMITS.name} value={name} onChange={(e) => setName(e.target.value)} placeholder="Concessions" />
        </label>
        <label className="field" htmlFor={id('shift')}>
          When (optional)
          <input id={id('shift')} className="input" maxLength={JOB_LIMITS.shift} value={shift} onChange={(e) => setShift(e.target.value)} placeholder="9 AM – 1 PM" />
        </label>
        <label className="field" htmlFor={id('spots')}>
          Spots (optional)
          <input id={id('spots')} className="input" type="number" inputMode="numeric" min={1} max={JOB_LIMITS.spots} style={{ width: '7rem' }} value={spots} onChange={(e) => setSpots(e.target.value)} placeholder="No limit" />
        </label>
        <button type="submit" className="btn btn-sm btn-primary" style={TAP} disabled={busy}>
          Add role
        </button>
        <button type="button" className="btn btn-sm" style={TAP} onClick={props.onDone}>
          Done
        </button>
      </div>
    </form>
  )
}

/**
 * For student leaders and mentors: take anyone off an event's sign-ups, or one
 * job's, or sign someone up. For a job, it can also remove the job.
 */
function SignUpList(props: { event: CalendarEvent; signUps: SignUp[]; job: Job | null; canAdd?: boolean }) {
  const { event, job } = props
  const jobId = job?.id ?? null
  const members = useMembers()
  const nameOf = useMemberNames()
  const [person, setPerson] = useState('')
  const [busy, setBusy] = useState(false)
  const going = signUpsFor(props.signUps, event, jobId)
  const others = notSignedUp(members, props.signUps, event, jobId)
  const [spots, setSpots] = useState(job?.spots ? String(job.spots) : '')

  async function saveSpots(e: FormEvent) {
    e.preventDefault()
    if (!job) return
    setBusy(true)
    const result = await setJobSpots(job, spots)
    setBusy(false)
    toast(result.ok ? (result.value.spots === null ? `${job.name} has no limit now.` : `${job.name} needs ${plural(result.value.spots, 'person', 'people')} now.`) : result.error)
  }

  async function dropJob() {
    if (!job) return
    const signedUp = going.length ? ` ${plural(going.length, 'person is', 'people are')} signed up for it, and will be taken off.` : ''
    if (!window.confirm(`Remove the role ${job.name}?${signedUp}`)) return
    setBusy(true)
    const result = await removeJob(job)
    setBusy(false)
    toast(result.ok ? `Removed ${job.name}.` : result.error)
  }

  async function add(e: FormEvent) {
    e.preventDefault()
    if (!person) {
      toast('Pick someone to sign up first.')
      return
    }
    setBusy(true)
    const result = await signUp(event, person, jobId)
    setBusy(false)
    toast(result.ok ? `${nameOf(person)} is signed up.` : result.error)
    if (result.ok) setPerson('')
  }

  async function takeOff(personId: string) {
    setBusy(true)
    const result = await cancelSignUp(event, personId, jobId)
    setBusy(false)
    toast(result.ok ? `${nameOf(personId)} is off the list.` : result.error)
  }

  return (
    // Its own line under the event, the whole width of the row.
    <div style={{ flexBasis: '100%', minWidth: 0, display: 'grid', gap: 10 }}>
      {job && (
        <div className="toolbar">
          <strong style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{jobText(job)}</strong>
          <button type="button" className="btn btn-sm" disabled={busy} onClick={() => void dropJob()}>
            Remove role
          </button>
        </div>
      )}
      {job && (
        <form className="toolbar" onSubmit={saveSpots} aria-label={`Spots for ${job.name}`}>
          <input
            className="input"
            type="number"
            inputMode="numeric"
            min={1}
            max={JOB_LIMITS.spots}
            aria-label={`How many people ${job.name} needs`}
            style={{ width: '7rem' }}
            value={spots}
            onChange={(e) => setSpots(e.target.value)}
            placeholder="No limit"
          />
          <button type="submit" className="btn btn-sm" disabled={busy}>
            Save spots
          </button>
        </form>
      )}
      {!job && props.canAdd === false && <strong>Signed up before there were roles</strong>}
      {going.map((s) => (
        <div key={s.id} className="toolbar">
          <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{nameOf(s.created_by)}</span>
          <button type="button" className="btn btn-sm" disabled={busy} onClick={() => void takeOff(s.created_by)}>
            Take off
          </button>
        </div>
      ))}
      {props.canAdd !== false && (
        <form className="toolbar" onSubmit={add} aria-label={`Sign someone up for ${job ? job.name : event.title}`}>
          <select className="input" aria-label="Person to sign up" style={{ maxWidth: '100%' }} value={person} onChange={(e) => setPerson(e.target.value)}>
            <option value="">{others.length ? 'Pick someone…' : 'Everyone is signed up'}</option>
            {others.map((m) => (
              <option key={m.id} value={m.id}>{m.name}</option>
            ))}
          </select>
          <button type="submit" className="btn btn-sm btn-primary" disabled={busy || others.length === 0}>
            Sign them up
          </button>
        </form>
      )}
    </div>
  )
}

/** The form for adding or changing an event. */
function EventFormFields(props: {
  idPrefix: string
  initial: EventForm
  saveLabel: string
  /** A new event, so its roles can be filled in here. A saved event's are changed on the event. */
  isNew?: boolean
  /** Gives what to tell the person once it's saved. */
  onSave: (form: EventForm) => Promise<Result<string>>
  onDone: () => void
}) {
  const [form, setForm] = useState(props.initial)
  // With In the app, the link rows only show for an event that has links, or when asked for.
  const [linksToo, setLinksToo] = useState(props.initial.links.some((row) => row.link))
  const [saving, setSaving] = useState(false)
  // Why the last Save didn't work. The toast goes after a few seconds, too
  // soon to read a long message about Google Calendar's setup, so the form
  // also keeps it on screen until the next Save, to fix or copy into an
  // issue (#158).
  const [problem, setProblem] = useState<string | null>(null)
  const set = (changes: Partial<EventForm>) => setForm({ ...form, ...changes })
  const id = (name: string) => `${props.idPrefix}-${name}`

  async function save(event: FormEvent) {
    event.preventDefault()
    setSaving(true)
    setProblem(null)
    const result = await props.onSave(form)
    setSaving(false)
    toast(result.ok ? result.value : result.error)
    if (result.ok) props.onDone()
    else setProblem(result.error)
  }

  return (
    <form className="panel-body" onSubmit={save} aria-label={props.saveLabel}>
      <label className="field" htmlFor={id('title')}>
        Title
        <input id={id('title')} className="input" maxLength={EVENT_LIMITS.title} value={form.title} onChange={(e) => set({ title: e.target.value })} placeholder="Outreach: robot demo at the library" />
      </label>
      <label className="check">
        <input type="checkbox" checked={form.allDay} onChange={(e) => set({ allDay: e.target.checked })} />
        All day, like a competition
      </label>
      {form.allDay ? (
        <div className="toolbar">
          <label className="field" htmlFor={id('first')}>
            First day
            <input
              id={id('first')}
              className="input"
              type="date"
              value={form.day}
              // Moving the first day past the last moves the last day too.
              onChange={(e) => set({ day: e.target.value, lastDay: e.target.value > form.lastDay ? e.target.value : form.lastDay })}
            />
          </label>
          <label className="field" htmlFor={id('last')}>
            Last day
            <input id={id('last')} className="input" type="date" value={form.lastDay} min={form.day} onChange={(e) => set({ lastDay: e.target.value })} />
          </label>
        </div>
      ) : (
        <div className="toolbar">
          <label className="field" htmlFor={id('day')}>
            Day
            <input id={id('day')} className="input" type="date" value={form.day} onChange={(e) => set(moveDay(form, e.target.value))} />
          </label>
          <label className="field" htmlFor={id('start')}>
            Starts
            <input id={id('start')} className="input" type="time" value={form.startClock} onChange={(e) => set({ startClock: e.target.value })} />
          </label>
          {/* The same day, unless it goes past midnight or lasts a few days. */}
          <label className="field" htmlFor={id('end-day')}>
            End day
            <input id={id('end-day')} className="input" type="date" value={form.lastDay} min={form.day} onChange={(e) => set({ lastDay: e.target.value })} />
          </label>
          <label className="field" htmlFor={id('end')}>
            Ends
            <input id={id('end')} className="input" type="time" value={form.endClock} onChange={(e) => set({ endClock: e.target.value })} />
          </label>
        </div>
      )}
      <label className="field" htmlFor={id('location')}>
        Where (optional)
        <input id={id('location')} className="input" maxLength={EVENT_LIMITS.location} value={form.location} onChange={(e) => set({ location: e.target.value })} placeholder="The shop" />
      </label>
      <label className="field" htmlFor={id('description')}>
        Details (optional)
        <textarea id={id('description')} className="input" rows={2} value={form.description} onChange={(e) => set({ description: e.target.value })} placeholder="What to bring, when to leave" />
      </label>
      <div className="field">
        Sign-ups
        <Pick label="Sign-ups" options={SIGN_UP_KINDS} value={form.signUps} onChange={(signUps) => {
          // Links already pasted under With a link stay in view, since they're saved too.
          if (form.links.some((row) => row.name.trim() || row.link.trim())) setLinksToo(true)
          set({ signUps })
        }} />
      </div>
      {form.signUps === 'In the app' && <span className="note">People tap Sign up on the event, and everyone can see who's going.</span>}
      {form.signUps === 'In the app' &&
        (props.isNew ? (
          <RoleRows roles={form.roles} id={id} onChange={(roles) => set({ roles })} />
        ) : (
          <span className="note">To change its roles, save, then use Add role and Edit list on the event.</span>
        ))}
      {form.signUps === 'In the app' && !linksToo && (
        <div className="toolbar">
          <button type="button" className="btn btn-sm" style={TAP} onClick={() => setLinksToo(true)}>Add a sign-up link too</button>
        </div>
      )}
      {/* With In the app, links are optional, like FIRST's volunteer sign-up next to the roles. */}
      {(form.signUps === 'With a link' || (form.signUps === 'In the app' && linksToo)) && (
        <SignUpLinkRows links={form.links} id={id} optional={form.signUps === 'In the app'} onChange={(links) => set({ links })} />
      )}
      {problem && (
        <Callout title="Couldn't save">
          <span style={{ overflowWrap: 'anywhere' }}>{problem}</span>
        </Callout>
      )}
      <div className="toolbar">
        <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Saving…' : props.saveLabel}</button>
        <button type="button" className="btn" onClick={props.onDone}>Cancel</button>
      </div>
    </form>
  )
}

/** The roles in the form for a new event: a row for each, with how many people it needs. */
function RoleRows(props: { roles: RoleFields[]; id: (name: string) => string; onChange: (roles: RoleFields[]) => void }) {
  const { roles } = props
  const change = (i: number, changes: Partial<RoleFields>) => props.onChange(roles.map((row, j) => (j === i ? { ...row, ...changes } : row)))
  // Removing the last row leaves an empty one, like the link rows.
  const remove = (i: number) => props.onChange(roles.length > 1 ? roles.filter((_, j) => j !== i) : [blankRole()])

  return (
    <div className="field">
      Roles people sign up for, like Concessions. Leave them empty if people just sign up for the event.
      {roles.map((row, i) => (
        <div key={i} className="toolbar" style={{ alignItems: 'end' }}>
          <label className="field" htmlFor={props.id(`role-${i}`)} style={{ flex: '2 1 10rem' }}>
            Role
            <input id={props.id(`role-${i}`)} className="input" maxLength={JOB_LIMITS.name} value={row.name} onChange={(e) => change(i, { name: e.target.value })} placeholder="Concessions" />
          </label>
          <label className="field" htmlFor={props.id(`role-spots-${i}`)} style={{ flex: '0 1 8rem', minWidth: 0 }}>
            People needed
            <input id={props.id(`role-spots-${i}`)} className="input" style={{ width: '100%' }} type="number" inputMode="numeric" min={1} max={JOB_LIMITS.spots} value={row.spots} onChange={(e) => change(i, { spots: e.target.value })} placeholder="No limit" />
          </label>
          <label className="field" htmlFor={props.id(`role-shift-${i}`)} style={{ flex: '1 1 9rem' }}>
            When (optional)
            <input id={props.id(`role-shift-${i}`)} className="input" maxLength={JOB_LIMITS.shift} value={row.shift} onChange={(e) => change(i, { shift: e.target.value })} placeholder="9 AM – 1 PM" />
          </label>
          <button type="button" className="btn" style={TAP} aria-label={`Remove role ${i + 1}`} onClick={() => remove(i)}>Remove</button>
        </div>
      ))}
      <div className="toolbar">
        <button type="button" className="btn" style={TAP} onClick={() => props.onChange([...roles, blankRole()])}>Add another role</button>
      </div>
    </div>
  )
}

/** The sign-up links in the event form: a row for each, with an optional name like "Hotel". */
function SignUpLinkRows(props: { links: SignUpLink[]; id: (name: string) => string; optional?: boolean; onChange: (links: SignUpLink[]) => void }) {
  const { links } = props
  const change = (i: number, changes: Partial<SignUpLink>) => props.onChange(links.map((row, j) => (j === i ? { ...row, ...changes } : row)))
  // Removing the last row leaves an empty one, so there's always a box to paste into.
  const remove = (i: number) => props.onChange(links.length > 1 ? links.filter((_, j) => j !== i) : [blankLink()])

  return (
    <div className="field">
      {props.optional
        ? 'Sign-up links too (optional), like FIRST\'s volunteer sign-up. Each gets its own button next to the app\'s.'
        : 'Sign-up links, to a Google Form or Slack post. Name each one if there\'s more than one, like "Travel" and "Hotel".'}
      {links.map((row, i) => (
        // flexWrap: on a phone the name, link and Remove stack instead of making the page scroll sideways.
        <div key={i} className="toolbar" style={{ alignItems: 'end' }}>
          <label className="field" htmlFor={props.id(`link-name-${i}`)} style={{ flex: '1 1 8rem' }}>
            Name (optional)
            <input id={props.id(`link-name-${i}`)} className="input" maxLength={SIGN_UP_NAME_LIMIT} value={row.name} onChange={(e) => change(i, { name: e.target.value })} placeholder="Hotel" />
          </label>
          <label className="field" htmlFor={props.id(`link-${i}`)} style={{ flex: '3 1 14rem' }}>
            Link
            <input id={props.id(`link-${i}`)} className="input" type="url" inputMode="url" value={row.link} onChange={(e) => change(i, { link: e.target.value })} placeholder="https://forms.gle/abc123" />
          </label>
          <button type="button" className="btn" style={TAP} aria-label={`Remove sign-up link ${i + 1}`} onClick={() => remove(i)}>Remove</button>
        </div>
      ))}
      {links.length < MAX_SIGN_UP_LINKS && (
        <div className="toolbar">
          <button type="button" className="btn" style={TAP} onClick={() => props.onChange([...links, blankLink()])}>Add another link</button>
        </div>
      )}
    </div>
  )
}
