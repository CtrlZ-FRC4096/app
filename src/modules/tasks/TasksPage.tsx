import { useState } from 'react'
import { useMemberNames } from '../../core/members'
import { href, useRoute } from '../../core/router'
import { useSession } from '../../core/session'
import { InView, PageHead, Panel, Pick } from '../../core/ui'
import { ALL, SUBTEAMS, canManageTasks, findTasks, otherTasks, projectSections, useProjects, useTasks, type Project, type Task } from './data'
import { Board, TaskCard } from './Board'
import { MyTasks } from './MyTasks'
import { ProjectForm } from './ProjectForm'
import { Projects } from './Projects'
import { TaskForm } from './TaskForm'
import { Timeline } from './Timeline'
import './tasks.css'

/**
 * The Task board (#157): My tasks at the top, then the projects (on a
 * timeline, then a card each with a bar and its tasks), then Other tasks, in a column for each subteam.
 * Student leaders, mentors and admins add, edit and delete projects and
 * tasks; everyone moves their own tasks along.
 */
export default function TasksPage() {
  const { role } = useSession()
  const tasks = useTasks()
  const projects = useProjects()
  const nameOf = useMemberNames()
  // A link to one task, #/tasks/task/<id>, shows that task at the top of the page.
  const [linkKind, linkedId] = useRoute().rest
  const linked = tasks.find((task) => task.id === linkedId)
  const [subteam, setSubteam] = useState<string>(ALL)
  const [search, setSearch] = useState('')
  const [showDone, setShowDone] = useState(false)
  // The open form, if any: a task or project being edited, or a new one
  // (a new task can start in a project).
  const [editing, setEditing] = useState<Task | { project: string | null } | null>(null)
  const [editingProject, setEditingProject] = useState<Project | 'new' | null>(null)
  // The task or project as it is now. If someone deletes it while the form is
  // open, this is undefined and the form closes.
  const editingTask = editing && 'id' in editing ? tasks.find((task) => task.id === editing.id) : editing
  const projectNow = editingProject === 'new' || editingProject === null ? editingProject : projects.find((p) => p.id === editingProject.id)

  const filtering = subteam !== ALL || search.trim() !== ''
  const shown = findTasks(tasks, search, nameOf).filter((task) => subteam === ALL || task.subteam === subteam)
  const sections = projectSections(projects, tasks, shown, { showDone, filtering, search })
  const others = otherTasks(tasks, projects)
  // What Show done would add: done tasks the filters keep, and done projects.
  const doneCount = shown.filter((task) => task.status === 'done').length + projects.filter((p) => p.done_at !== null).length

  function openTask(task: Task | { project: string | null }) {
    setEditingProject(null)
    setEditing(task)
  }
  function openProject(project: Project | 'new') {
    setEditing(null)
    setEditingProject(project)
  }

  return (
    <>
      <PageHead title="Task board">
        Projects and jobs for each subteam that aren't on the BOM or the pit checklist. Move yours along as you go.
      </PageHead>

      {linkKind === 'task' && (
        <Panel title="The task you opened" aside={<a className="btn tasks-tap" href={href('tasks')}>Close</a>}>
          {linked ? (
            <ul className="tasks-list"><TaskCard key={linked.id} task={linked} showSubteam onEdit={openTask} /></ul>
          ) : (
            <p className="note tasks-empty">That task is no longer on the Task board. Someone may have deleted it.</p>
          )}
        </Panel>
      )}

      <MyTasks />

      <Panel title="Find a task"
        aside={canManageTasks(role) && (
          <div className="toolbar">
            <button type="button" className="btn tasks-tap" onClick={() => openProject('new')}>Add a project</button>
            <button type="button" className="btn btn-primary tasks-tap" onClick={() => openTask({ project: null })}>Add a task</button>
          </div>
        )}>
        <div className="panel-body tasks-filters">
          <div className="field">
            Subteam
            <Pick label="Subteam" options={[ALL, ...SUBTEAMS]} value={subteam} onChange={setSubteam} />
          </div>
          <label className="field" htmlFor="tasks-search">
            Find a task or project
            <input id="tasks-search" className="input" type="search" value={search} placeholder="A word, or someone's name"
              onChange={(e) => setSearch(e.target.value)} />
          </label>
          <label className="check tasks-tap">
            <input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} />
            Show done ({doneCount})
          </label>
        </div>
      </Panel>

      {/* The forms open away from the buttons far down the page, so they scroll into view. */}
      {editingTask && (
        <InView key={'id' in editingTask ? editingTask.id : `new-${editingTask.project ?? ''}`}>
          <TaskForm task={'id' in editingTask ? editingTask : null} startSubteam={subteam}
            startProject={'id' in editingTask ? null : editingTask.project} onDone={() => setEditing(null)} />
        </InView>
      )}
      {projectNow && (
        <InView key={projectNow === 'new' ? 'new-project' : projectNow.id}>
          <ProjectForm project={projectNow === 'new' ? null : projectNow} onDone={() => setEditingProject(null)} />
        </InView>
      )}

      <h2 className="tasks-heading">Projects</h2>
      <Timeline sections={sections} />
      <Projects sections={sections} filtering={filtering}
        onEditProject={openProject} onAddTask={(project) => openTask({ project: project.id })} onEditTask={openTask} />

      <h2 className="tasks-heading">Other tasks</h2>
      <Board tasks={others} subteam={subteam} search={search} showDone={showDone} onEdit={openTask} />
    </>
  )
}
