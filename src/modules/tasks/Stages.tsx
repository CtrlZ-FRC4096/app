import { useSession } from '../../core/session'
import { toast } from '../../core/toast'
import { Panel } from '../../core/ui'
import { STAGES, canManageTasks, changeStage, stageState, type Project, type StageState } from './data'

/** Shown beside the colour, so the state doesn't depend on seeing colours. */
const MARKS: Record<StageState, string> = { 'Not started': '○', 'In progress': '…', Done: '✓' }

/**
 * A subsystem's build stages, on its project's page. Student leaders, mentors
 * and admins tap one to move it along; everyone else just sees them.
 */
export function ProjectStages(props: { project: Project }) {
  const { project } = props
  const manage = canManageTasks(useSession().role)

  async function change(stage: typeof STAGES[number]) {
    const result = await changeStage(project.id, stage)
    if (!result.ok) toast(result.error)
  }

  return (
    <Panel title="Build stages">
      <div className="panel-body tasks-project-head">
        <span className="note">
          {manage ? 'Tap a stage to move it along: Not started → In progress → Done → Not started.' : 'Student leaders and mentors update these.'}
        </span>
        <ul className="tasks-stages">
          {STAGES.map((stage) => {
            const state = stageState(project, stage)
            const text = <><strong>{stage}</strong><span>{MARKS[state]} {state}</span></>
            return (
              <li key={stage}>
                {manage
                  ? <button type="button" className="tasks-stage" data-state={state} aria-label={`${stage}: ${state}. Move it along`} onClick={() => void change(stage)}>{text}</button>
                  : <div className="tasks-stage" data-state={state}>{text}</div>}
              </li>
            )
          })}
        </ul>
      </div>
    </Panel>
  )
}

/** What the marks mean, for under the timeline. */
export const STAGE_KEY = (Object.keys(MARKS) as StageState[]).map((state) => `${MARKS[state]} ${state}`).join(' · ')

/** A subsystem's build stages in one line, for its row on the timeline. Only to look at: they're changed on its page. */
export function StageStrip(props: { project: Project }) {
  const { project } = props
  return (
    <ul className="tasks-strip" aria-label={`${project.name}'s build stages`}>
      {STAGES.map((stage) => {
        const state = stageState(project, stage)
        return (
          <li key={stage} data-state={state}>
            <span role="img" aria-label={state}>{MARKS[state]}</span>
            <span>{stage}</span>
          </li>
        )
      })}
    </ul>
  )
}
