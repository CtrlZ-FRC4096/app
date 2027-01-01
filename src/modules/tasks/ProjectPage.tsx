import { useEffect, useState } from 'react'
import { href, navigate } from '../../core/router'
import { useSession } from '../../core/session'
import { toast } from '../../core/toast'
import { Bar, Panel, Pill } from '../../core/ui'
import { systemHref, useAllSystems } from '../bom/data'
import {
  STATUS_NAMES, canManageTasks, dueText, isProjectLate, markProjectDone, projectColumns, projectProgress, removeProject, startText, type Project, type Task,
} from './data'
import { TaskCard } from './Board'
import { ProjectStages } from './Stages'

/**
 * One project on its own page, #/tasks/project/<id>: how far along it is, its
 * dates and BOM system, its build stages if it's a robot subsystem, then all its tasks in a column for each status
 * (stacked on a phone). Student leaders, mentors and admins also get Add a
 * task, Edit, Mark done and Delete.
 */
export function ProjectPage(props: {
  project: Project
  projects: Project[]
  tasks: Task[]
  onEdit: (project: Project) => void
  onAddTask: (project: Project) => void
  onEditTask: (task: Task) => void
}) {
  const { project } = props
  const manage = canManageTasks(useSession().role)
  const system = useAllSystems().find((s) => s.id === project.bom_system_id)
  const [removing, setRemoving] = useState(false)
  const { done, total } = projectProgress(project.id, props.tasks)
  const finished = project.done_at !== null
  const dates = [startText(project.start_date), finished ? '' : dueText(project.due_date)].filter(Boolean)

  // Opened from a card far down the list, the page would start part way down.
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [project.id])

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
    if (result.ok) navigate('tasks')
  }

  return (
    <>
      <ProjectPicker project={project} projects={props.projects} />
      <Panel title={project.name}
        aside={finished ? <Pill tone="ok">Done</Pill> : isProjectLate(project) ? <Pill tone="warn">Late</Pill> : undefined}
        className="tasks-project">
        <div className="panel-body tasks-project-head">
          {project.details && <p className="tasks-details">{project.details}</p>}
          <Bar value={total === 0 ? 0 : done / total} label={`${project.name}: ${done} of ${total} tasks done`} />
          <span className="note">{[total === 0 ? 'No tasks yet' : `${done} of ${total} tasks done`, ...dates].join(' · ')}</span>
          {system && <a className="tasks-link" href={systemHref(system.id)}>{system.name} on the BOM →</a>}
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
      </Panel>
      {project.is_subsystem && <ProjectStages project={project} />}
      <div className="tasks-board">
        {projectColumns(project.id, props.tasks).map((column) => (
          <Panel key={column.status} title={STATUS_NAMES[column.status]} aside={<span className="note">{column.tasks.length}</span>}>
            {column.tasks.length === 0 ? (
              <p className="note tasks-empty">Nothing here.</p>
            ) : (
              <ul className="tasks-list">
                {column.tasks.map((task) => <TaskCard key={task.id} task={task} showSubteam onEdit={props.onEditTask} />)}
              </ul>
            )}
          </Panel>
        ))}
      </div>
    </>
  )
}

/** The way back to every project, and a list to jump straight to another one. */
function ProjectPicker(props: { project: Project; projects: Project[] }) {
  const going = props.projects.filter((project) => project.done_at === null)
  const done = props.projects.filter((project) => project.done_at !== null)
  const option = (project: Project) => <option key={project.id} value={project.id}>{project.name}</option>
  return (
    <div className="tasks-crumbs">
      <a className="tasks-link" href={href('tasks')}>← All projects</a>
      <label className="field" htmlFor="tasks-project-picker">
        Go to another project
        <select id="tasks-project-picker" className="input" value={props.project.id} onChange={(e) => navigate('tasks', 'project', e.target.value)}>
          {going.length > 0 && <optgroup label="Going">{going.map(option)}</optgroup>}
          {done.length > 0 && <optgroup label="Done">{done.map(option)}</optgroup>}
        </select>
      </label>
    </div>
  )
}
