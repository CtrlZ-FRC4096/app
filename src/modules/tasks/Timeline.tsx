import { href } from '../../core/router'
import { Panel, Pill } from '../../core/ui'
import { STAGE_KEY, StageStrip } from './Stages'
import { dueText, projectTimeline, startText, type ProjectSection, type TimelineRow } from './data'

/** A day like 2026-12-10 written as "Dec 10". */
const short = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })

/**
 * The projects on a timeline: a bar for each from its start to its due date,
 * filled in as far as its tasks are done, with a line for today. Tap a
 * project's name to open its page. A robot subsystem has its build stages
 * under its bar, even with no dates. Other projects with no dates are listed
 * underneath. The cards above show the same projects as text.
 */
export function Timeline(props: { sections: ProjectSection[] }) {
  if (props.sections.length === 0) return null
  const timeline = projectTimeline(props.sections)
  const undatedSubsystems = timeline.undated.filter((project) => project.is_subsystem)
  const otherUndated = timeline.undated.filter((project) => !project.is_subsystem)

  return (
    <Panel title="Timeline" aside={<span className="note">Tap a project to see its tasks</span>}>
      {timeline.rows.length === 0 ? (
        <p className="note tasks-empty">No project has a start or due date yet. Edit a project to add them, and it shows up here.</p>
      ) : (
        <div className="tasks-timeline">
          <div className="tasks-timeline-row tasks-timeline-scale" aria-hidden="true">
            <span />
            <div className="tasks-timeline-track">
              {timeline.months.map((month) => (
                <span key={month.label} className="tasks-timeline-month" style={{ left: `${month.left}%` }}>{month.label}</span>
              ))}
              <span className="tasks-timeline-today-label" style={{ left: `${timeline.today}%` }}>Today</span>
            </div>
          </div>
          {timeline.rows.map((row) => (
            <TimelineBar key={row.project.id} row={row} months={timeline.months} today={timeline.today} />
          ))}
        </div>
      )}
      {undatedSubsystems.length > 0 && (
        <div className="tasks-timeline">
          {undatedSubsystems.map((project) => (
            <div key={project.id} className="tasks-timeline-row">
              <a className="tasks-timeline-name" href={href('tasks', 'project', project.id)}>
                <strong>{project.name}</strong>
                <span className="note">{project.done_at !== null && <Pill tone="ok">Done</Pill>} No dates yet</span>
              </a>
              <StageStrip project={project} />
            </div>
          ))}
        </div>
      )}
      {props.sections.some(({ project }) => project.is_subsystem) && <p className="note tasks-empty">Build stages: {STAGE_KEY}</p>}
      {otherUndated.length > 0 && timeline.rows.length > 0 && (
        <p className="note tasks-empty">No dates yet: {otherUndated.map((project) => project.name).join(', ')}.</p>
      )}
    </Panel>
  )
}

function TimelineBar(props: { row: TimelineRow; months: { left: number }[]; today: number }) {
  const { row } = props
  const { project } = row
  const finished = project.done_at !== null
  const dates = row.open ? `${short(row.start)} onward, no due date` : `${short(row.start)} to ${short(row.end)}`
  const progress = row.total === 0 ? 'no tasks yet' : `${row.done} of ${row.total} tasks done`
  const tone = finished ? 'done' : row.late ? 'late' : 'going'

  return (
    <div className="tasks-timeline-row">
      <a className="tasks-timeline-name" href={href('tasks', 'project', project.id)} aria-label={`${project.name}: ${dates}, ${progress}. Open it.`}>
        <strong>{project.name}</strong>
        <span className="note">
          {finished ? <Pill tone="ok">Done</Pill> : row.late && <Pill tone="warn">Late</Pill>}
          {' '}{row.total === 0 ? 'No tasks' : `${row.done} of ${row.total}`}
          {' · '}{row.open ? startText(project.start_date) || `Added ${short(row.start)}` : dueText(project.due_date)}
        </span>
      </a>
      <div className={project.is_subsystem ? 'tasks-timeline-cell' : undefined}>
        <div className="tasks-timeline-track" aria-hidden="true">
          {props.months.map((month) => <span key={month.left} className="tasks-timeline-line" style={{ left: `${month.left}%` }} />)}
          <span className="tasks-timeline-today" style={{ left: `${props.today}%` }} />
          <span className={`tasks-timeline-bar ${tone}${row.open ? ' open' : ''}`} title={`${project.name}: ${dates} · ${progress}`}
            style={{ left: `${row.left}%`, width: `${row.width}%` }}>
            <span className="tasks-timeline-fill" style={{ width: `${row.total === 0 ? 0 : (row.done / row.total) * 100}%` }} />
          </span>
        </div>
        {project.is_subsystem && <StageStrip project={project} />}
      </div>
    </div>
  )
}
