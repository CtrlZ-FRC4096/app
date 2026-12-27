import { useState } from 'react'
import { useSession } from '../../core/session'
import { toast } from '../../core/toast'
import { Bar, Panel, Pill } from '../../core/ui'
import { systemHref, useAllSystems } from '../bom/data'
import { canManageTasks, dueText, projectCardId, isProjectLate, markProjectDone, removeProject, startText, type Project, type ProjectSection, type Task } from './data'
import { TaskCard } from './Board'

/**
 * One card for each project: its bar (how many of its tasks are done), its
 * dates, a link to its BOM system, then its tasks. Student leaders, mentors
 * and admins also get Add a task, Edit, Mark done and Delete.
 */
export function Projects(props: {
  sections: ProjectSection[]
  filtering: boolean
  onEditProject: (project: Project) => void
  onAddTask: (project: Project) => void
  onEditTask: (task: Task) => void
}) {
  const { role } = useSession()
  if (props.sections.length === 0) {
    return (
      <p className="note">
        {props.filtering
          ? 'No projects match. Try another word or subteam.'
          : canManageTasks(role)
            ? 'No projects yet. Add a project to group the tasks for a bigger job, like a new intake.'
            : 'No projects yet. A student leader or mentor adds them.'}
      </p>
    )
  }
  return (
    <div className="tasks-projects">
      {props.sections.map((section) => (
        // The id lets the timeline jump here.
        <div key={section.project.id} id={projectCardId(section.project.id)} className="tasks-project-anchor">
          <ProjectCard section={section} filtering={props.filtering}
            onEdit={props.onEditProject} onAddTask={props.onAddTask} onEditTask={props.onEditTask} />
        </div>
      ))}
    </div>
  )
}

function ProjectCard(props: {
  section: ProjectSection
  filtering: boolean
  onEdit: (project: Project) => void
  onAddTask: (project: Project) => void
  onEditTask: (task: Task) => void
}) {
  const { project, tasks, done, total } = props.section
  const { role } = useSession()
  const manage = canManageTasks(role)
  const system = useAllSystems().find((s) => s.id === project.bom_system_id)
  const [removing, setRemoving] = useState(false)
  const finished = project.done_at !== null
  const dates = [startText(project.start_date), finished ? '' : dueText(project.due_date)].filter(Boolean)

  async function markDone() {
    const result = await markProjectDone(project.id, !finished)
    toast(result.ok ? (finished ? `“${project.name}” is going again.` : `“${project.name}” is done.`) : result.error)
  }

  async function remove() {
    // Deleting can't be undone, so it takes two presses. Its tasks stay.
    if (!removing) {
      setRemoving(true)
      return
    }
    const result = await removeProject(project.id)
    toast(result.ok ? `Deleted “${project.name}”. Its tasks are under Other tasks.` : result.error)
  }

  return (
    <Panel className={'tasks-project' + (finished ? ' tasks-project-done' : '')}
      title={project.name}
      aside={finished ? <Pill tone="ok">Done</Pill> : isProjectLate(project) ? <Pill tone="warn">Late</Pill> : undefined}>
      <div className="panel-body tasks-project-head">
        {project.details && <p className="note tasks-details">{project.details}</p>}
        <Bar value={total === 0 ? 0 : done / total} label={`${project.name}: ${done} of ${total} tasks done`} />
        <span className="note">
          {total === 0 ? 'No tasks yet' : `${done} of ${total} tasks done`}
          {dates.map((text) => ` · ${text}`).join('')}
        </span>
        {system && <a className="tasks-bom-link" href={systemHref(system.id)}>{system.name} on the BOM →</a>}
        {manage && (
          <div className="tasks-actions">
            {!finished && <button type="button" className="btn btn-primary" onClick={() => props.onAddTask(project)}>Add a task</button>}
            <button type="button" className="btn" aria-label={`Edit project: ${project.name}`} onClick={() => props.onEdit(project)}>Edit</button>
            <button type="button" className="btn" onClick={() => void markDone()}>{finished ? 'Not done yet' : 'Mark project done'}</button>
            <button type="button" className="btn" aria-label={removing ? `Press again to delete project: ${project.name}` : `Delete project: ${project.name}`}
              onClick={() => void remove()} onBlur={() => setRemoving(false)}>
              {removing ? 'Press again: its tasks move to Other tasks' : 'Delete'}
            </button>
          </div>
        )}
      </div>
      {tasks.length > 0 ? (
        <ul className="tasks-list tasks-project-tasks">
          {tasks.map((task) => <TaskCard key={task.id} task={task} showSubteam onEdit={props.onEditTask} />)}
        </ul>
      ) : total > 0 && !props.filtering ? (
        <p className="note tasks-empty">All its tasks are done. Turn on Show done to see them.</p>
      ) : null}
    </Panel>
  )
}
