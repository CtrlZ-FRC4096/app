import { useState } from 'react'
import { plural } from '../../core/format'
import { useMemberNames } from '../../core/members'
import { href, useRoute } from '../../core/router'
import { useSession } from '../../core/session'
import { InView, PageHead, Panel } from '../../core/ui'
import { ALL, SUBTEAMS, canManageTasks, findTasks, otherTasks, projectSections, useMyTasks, useProjects, useTasks, type Project, type Task } from './data'
import { Board, TaskCard } from './Board'
import { MyTasks } from './MyTasks'
import { ProjectForm } from './ProjectForm'
import { ProjectPage } from './ProjectPage'
import { ProjectTotals, Projects } from './Projects'
import { TaskForm } from './TaskForm'
import { Timeline } from './Timeline'
import './tasks.css'

/**
 * The Task board (#157). Which part shows depends on the address:
 *
 * - #/tasks: every project at a glance (totals, a card each, the timeline)
 * - #/tasks/project/<id>: one project and all its tasks
 * - #/tasks/mine: the signed-in person's tasks
 * - #/tasks/task/<id>: one task on its own, above My tasks
 * - #/tasks/other: tasks in no project, in a column for each subteam
 *
 * Student leaders, mentors and admins add, edit and delete projects and
 * tasks; everyone moves their own tasks along.
 */
export default function TasksPage() {
  const { role } = useSession()
  const tasks = useTasks()
  const projects = useProjects()
  const mine = useMyTasks()
  const nameOf = useMemberNames()
  const [page = '', linkedId] = useRoute().rest
  const linkedTask = tasks.find((task) => task.id === linkedId)
  const linkedProject = projects.find((project) => project.id === linkedId)
  const view = page === 'mine' || page === 'task' ? 'mine' : page === 'other' ? 'other' : 'projects'
  // Kept while you look at a project, so going back shows the same list.
  const [subteam, setSubteam] = useState<string>(ALL)
  const [search, setSearch] = useState('')
  const [showDone, setShowDone] = useState(false)
  // The open form, if any: a task or project being edited, or a new one
  // (a new task can start in a project). It belongs to the address it was
  // opened on, so going to another page puts it away.
  const address = `${page}/${linkedId ?? ''}`
  const [form, setForm] = useState<Form | null>(null)
  const open = form?.address === address ? form : null
  // The task or project as it is now. If someone deletes it while the form is
  // open, this is undefined and the form closes.
  const editingTask = open?.kind === 'task' ? tasks.find((task) => task.id === open.id) : undefined
  const editingProject = open?.kind === 'project' ? projects.find((project) => project.id === open.id) : undefined

  const filtering = subteam !== ALL || search.trim() !== ''
  const shown = findTasks(tasks, search, nameOf).filter((task) => subteam === ALL || task.subteam === subteam)
  const sections = projectSections(projects, tasks, shown, { showDone, filtering, search })
  const others = otherTasks(tasks, projects)
  const otherMatches = otherTasks(shown, projects).filter((task) => showDone || task.status !== 'done').length
  // What Show done would add: finished projects, or done tasks the filters keep.
  const doneCount = view === 'projects'
    ? projects.filter((project) => project.done_at !== null).length
    : otherTasks(shown, projects).filter((task) => task.status === 'done').length

  const close = () => setForm(null)
  const addTask = (project: string | null) => setForm({ kind: 'new-task', project, address })
  const editTask = (task: Task) => setForm({ kind: 'task', id: task.id, address })
  const editProject = (project: Project) => setForm({ kind: 'project', id: project.id, address })

  /* The forms open away from the buttons far down the page, so they scroll into view. */
  const forms = (
    <>
      {(editingTask || open?.kind === 'new-task') && (
        <InView key={editingTask?.id ?? 'new-task'}>
          <TaskForm task={editingTask ?? null} startSubteam={subteam} startProject={open?.kind === 'new-task' ? open.project : null} onDone={close} />
        </InView>
      )}
      {(editingProject || open?.kind === 'new-project') && (
        <InView key={editingProject?.id ?? 'new-project'}>
          <ProjectForm project={editingProject ?? null} onDone={close} />
        </InView>
      )}
    </>
  )

  if (page === 'project' && linkedProject) {
    return (
      <>
        <PageHead title="Task board" />
        {forms}
        <ProjectPage key={linkedProject.id} project={linkedProject} projects={projects} tasks={tasks}
          onEdit={editProject} onAddTask={(project) => addTask(project.id)} onEditTask={editTask} />
      </>
    )
  }

  return (
    <>
      <PageHead title="Task board">
        Projects and jobs for each subteam that aren't on the BOM or the pit checklist. Move yours along as you go.
      </PageHead>

      <nav className="tasks-tabs" aria-label="Task board pages">
        <a href={href('tasks')} aria-current={view === 'projects' ? 'page' : undefined}>Projects</a>
        <a href={href('tasks', 'mine')} aria-current={view === 'mine' ? 'page' : undefined}>My tasks{mine.length > 0 && ` (${mine.length})`}</a>
        <a href={href('tasks', 'other')} aria-current={view === 'other' ? 'page' : undefined}>Other tasks</a>
      </nav>

      {page === 'project' && <p className="note">That project is no longer on the Task board. Someone may have deleted it. Here are the others.</p>}

      {page === 'task' && (
        <Panel title="The task you opened" aside={<a className="btn tasks-tap" href={href('tasks', 'mine')}>Close</a>}>
          {linkedTask ? (
            <ul className="tasks-list">
              <TaskCard key={linkedTask.id} task={linkedTask} showSubteam project={projects.find((p) => p.id === linkedTask.project_id)} onEdit={editTask} />
            </ul>
          ) : (
            <p className="note tasks-empty">That task is no longer on the Task board. Someone may have deleted it.</p>
          )}
        </Panel>
      )}

      {view === 'mine' ? (
        <>
          {forms}
          <MyTasks />
        </>
      ) : (
        <>
          {view === 'projects' && <ProjectTotals projects={projects} tasks={tasks} />}
          <Panel title={view === 'projects' ? 'Find a project' : 'Find a task'}
            aside={canManageTasks(role) && (
              <div className="toolbar">
                {view === 'projects' && <button type="button" className="btn tasks-tap" onClick={() => setForm({ kind: 'new-project', address })}>Add a project</button>}
                <button type="button" className="btn btn-primary tasks-tap" onClick={() => addTask(null)}>Add a task</button>
              </div>
            )}>
            <div className="panel-body tasks-filters">
              <label className="field" htmlFor="tasks-search">
                {view === 'projects' ? 'A project, one of its tasks, or a person' : 'A task or a person'}
                <input id="tasks-search" className="input" type="search" value={search} placeholder="A word, or someone's name"
                  onChange={(e) => setSearch(e.target.value)} />
              </label>
              <label className="field" htmlFor="tasks-subteam">
                Subteam
                <select id="tasks-subteam" className="input" value={subteam} onChange={(e) => setSubteam(e.target.value)}>
                  {[ALL, ...SUBTEAMS].map((name) => <option key={name}>{name}</option>)}
                </select>
              </label>
              <label className="check tasks-tap">
                <input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} />
                Show done ({doneCount})
              </label>
            </div>
          </Panel>

          {forms}

          {view === 'projects' ? (
            <>
              <Projects sections={sections} tasks={tasks} filtering={filtering} />
              {filtering && otherMatches > 0 && (
                <a className="tasks-link" href={href('tasks', 'other')}>{plural(otherMatches, 'match', 'matches')} in Other tasks →</a>
              )}
              <Timeline sections={sections} />
            </>
          ) : (
            <Board tasks={others} subteam={subteam} search={search} showDone={showDone} onEdit={editTask} />
          )}
        </>
      )}
    </>
  )
}

type Form = { address: string } & (
  | { kind: 'task' | 'project'; id: string }
  | { kind: 'new-task'; project: string | null }
  | { kind: 'new-project' }
)
