import { href } from '../../core/router'
import { useSession } from '../../core/session'
import { Bar, Pill } from '../../core/ui'
import { canManageTasks, dueText, isLate, isProjectLate, projectGlance, projectTotals, type Project, type ProjectSection, type Task } from './data'

/** How many matching tasks a card names while you filter, before "2 more". */
const MATCHES_SHOWN = 3

/** Every project still going, in four numbers: what to look at first. */
export function ProjectTotals(props: { projects: Project[]; tasks: Task[] }) {
  const totals = projectTotals(props.projects, props.tasks)
  const stats = [
    { value: totals.going, label: totals.going === 1 ? 'project going' : 'projects going' },
    { value: totals.lateProjects, label: totals.lateProjects === 1 ? 'late project' : 'late projects', warn: true },
    { value: totals.lateTasks, label: totals.lateTasks === 1 ? 'late task' : 'late tasks', warn: true },
    { value: totals.nobody, label: totals.nobody === 1 ? 'task for nobody yet' : 'tasks for nobody yet', warn: true },
  ]
  return (
    <div className="panel stats tasks-totals" role="group" aria-label="All projects going">
      {stats.map((stat) => (
        <div key={stat.label} className={stat.warn && stat.value > 0 ? 'tasks-stat-warn' : undefined}>
          <strong>{stat.value}</strong>
          <span>{stat.label}</span>
        </div>
      ))}
    </div>
  )
}

/**
 * A small card for each project: how far along it is, when it's due, and
 * what needs attention. Tap one to open its page, with all its tasks.
 * `tasks` is every task, so the filters never change a card's numbers.
 */
export function Projects(props: { sections: ProjectSection[]; tasks: Task[]; filtering: boolean }) {
  const { role } = useSession()
  if (props.sections.length === 0) {
    return (
      <p className="note">
        {props.filtering
          ? 'No projects match. Try another word or subteam, or turn on Show done.'
          : canManageTasks(role)
            ? 'No projects going. Add a project to group the tasks for a bigger job, like a new intake.'
            : 'No projects going. A student leader or mentor adds them.'}
      </p>
    )
  }
  return (
    <ul className="tasks-cards">
      {props.sections.map((section) => (
        <li key={section.project.id}>
          <ProjectCard section={section} tasks={props.tasks} filtering={props.filtering} />
        </li>
      ))}
    </ul>
  )
}

function ProjectCard(props: { section: ProjectSection; tasks: Task[]; filtering: boolean }) {
  const { project, done, total, tasks: matches } = props.section
  const { late, nobody, next } = projectGlance(project.id, props.tasks)
  const finished = project.done_at !== null
  const due = finished ? '' : dueText(project.due_date) || 'No due date'

  return (
    <a className={'panel tasks-card' + (finished ? ' tasks-card-done' : '')} href={href('tasks', 'project', project.id)}>
      <div className="tasks-card-top">
        <h2>{project.name}</h2>
        {finished ? <Pill tone="ok">Done</Pill> : isProjectLate(project) && <Pill tone="warn">Late</Pill>}
      </div>
      <Bar value={total === 0 ? 0 : done / total} label={`${project.name}: ${done} of ${total} tasks done`} />
      <span className="note">{[total === 0 ? 'No tasks yet' : `${done} of ${total} tasks done`, due].filter(Boolean).join(' · ')}</span>
      {!finished && (late > 0 || nobody > 0) && (
        <span className="tasks-card-pills">
          {late > 0 && <Pill tone="warn">{late} late</Pill>}
          {nobody > 0 && <Pill tone="plain">{nobody} for nobody yet</Pill>}
        </span>
      )}
      {props.filtering && matches.length > 0 ? (
        <ul className="tasks-matches" aria-label="Matching tasks">
          {matches.slice(0, MATCHES_SHOWN).map((task) => <li key={task.id}>{task.title}</li>)}
          {matches.length > MATCHES_SHOWN && <li>{matches.length - MATCHES_SHOWN} more</li>}
        </ul>
      ) : !finished && next ? (
        <span className="tasks-card-next">
          <span className="muted">Next: </span>{next.title}
          {next.due_date && <span className="muted"> · {isLate(next) ? 'Late · ' : ''}{dueText(next.due_date)}</span>}
        </span>
      ) : !finished && total > 0 ? (
        <span className="tasks-card-next muted">All its tasks are done.</span>
      ) : null}
    </a>
  )
}
