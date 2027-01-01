import { useState, type FormEvent } from 'react'
import { toast } from '../../core/toast'
import { Panel } from '../../core/ui'
import { useAllSystems, useRobots } from '../bom/data'
import { DETAILS_LIMIT, TITLE_LIMIT, addProject, editProject, type Project } from './data'

/**
 * Add a project, or edit one (`project`), for student leaders, mentors and
 * admins. It can point at a BOM system, so its card links straight to it.
 * `onDone` closes the form.
 */
export function ProjectForm(props: { project: Project | null; onDone: () => void }) {
  const { project } = props
  const [name, setName] = useState(project?.name ?? '')
  const [details, setDetails] = useState(project?.details ?? '')
  const [startDate, setStartDate] = useState(project?.start_date ?? '')
  const [dueDate, setDueDate] = useState(project?.due_date ?? '')
  const [systemId, setSystemId] = useState(project?.bom_system_id ?? '')
  const [isSubsystem, setIsSubsystem] = useState(project?.is_subsystem ?? false)
  const [saving, setSaving] = useState(false)
  const robots = useRobots()
  const systems = useAllSystems()

  async function save(event: FormEvent) {
    event.preventDefault()
    setSaving(true)
    const fields = { name, details, start_date: startDate || null, due_date: dueDate || null, bom_system_id: systemId || null, is_subsystem: isSubsystem }
    const result = project ? await editProject(project.id, fields) : await addProject(fields)
    setSaving(false)
    toast(result.ok ? (project ? 'Project saved.' : 'Project added. Now add its tasks.') : result.error)
    if (result.ok) props.onDone()
  }

  return (
    <Panel title={project ? 'Edit project' : 'Add a project'}>
      <form className="panel-body tasks-form" onSubmit={save}>
        <label className="field" htmlFor="project-name">
          Name ({name.trim().length} of {TITLE_LIMIT})
          <input id="project-name" className="input" required autoFocus maxLength={TITLE_LIMIT} value={name}
            placeholder="Intake v2" onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="field" htmlFor="project-details">
          Details (optional)
          <textarea id="project-details" className="input" rows={3} maxLength={DETAILS_LIMIT} value={details}
            placeholder="What it's for, and what done looks like." onChange={(e) => setDetails(e.target.value)} />
        </label>
        <div className="tasks-form-dates">
          <label className="field" htmlFor="project-start">
            Starts (optional)
            <input id="project-start" className="input" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          </label>
          <label className="field" htmlFor="project-due">
            Due (optional)
            <input id="project-due" className="input" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
          </label>
        </div>
        <label className="field" htmlFor="project-system">
          BOM system (optional)
          <select id="project-system" className="input" value={systemId} onChange={(e) => setSystemId(e.target.value)}>
            <option value="">None</option>
            {robots.map((robot) => (
              <optgroup key={robot.id} label={robot.name}>
                {systems.filter((s) => s.robot_id === robot.id).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </optgroup>
            ))}
          </select>
          <span className="note">Its card links to that system's parts on the BOM.</span>
        </label>
        <div>
          <label className="check tasks-tap">
            <input type="checkbox" checked={isSubsystem} onChange={(e) => setIsSubsystem(e.target.checked)} />
            This is a robot subsystem
          </label>
          <span className="note">Shows its build stages, from Design to Tested. Leave it off for anything else, like outreach.</span>
        </div>
        <div className="toolbar">
          <button type="submit" className="btn btn-primary btn-lg" disabled={saving}>{saving ? 'Saving…' : project ? 'Save' : 'Add project'}</button>
          <button type="button" className="btn btn-lg" onClick={props.onDone}>Cancel</button>
        </div>
      </form>
    </Panel>
  )
}
