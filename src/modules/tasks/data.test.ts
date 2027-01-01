// Tests for data.ts. Run them with `npm test`. They run in demo mode, as the
// made-up student (Alex) unless a test views the app as someone else. Who may
// do what is the database's job: that's tested in supabase/tests/tasks.test.ts.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DEMO_PEOPLE, setDemoRole } from '../../core/demo'
import { membersTable } from '../../core/members'
import { PIT_SUBGROUPS } from '../status/data'
import { ELECTRICAL, MECHANICAL, SOFTWARE, subteamMembersTable, subteamsTable } from '../roster/data'
import { peopleTable } from '../attendance/data'
import {
  HOME_TASKS, SUBTEAMS, addTask, canMoveAlong, subteamIdsOf, assignedTasks, boardSections, checkTask, dueText, editTask, findTasks, isLate, moveAlong, moveBack, myTasks, removeTask, taskNotices,
  addProject, changeStage, checkProject, editProject, isProjectLate, markProjectDone, otherTasks, projectColumns, projectGlance, projectSections, projectTimeline, projectTotals, projectsTable, removeProject, startText, taskSummary, tasksTable, undoDone, type Project, type ProjectFields, type Task, type TaskFields,
} from './data'

const { alex, jordan, casey, pat, sam } = DEMO_PEOPLE

/** A fixed day, so no test depends on today's date. */
const DAY = '2026-11-19'

let count = 0
/** A made-up task with only the fields a test cares about. */
function task(fields: Partial<Task>): Task {
  count += 1
  return {
    id: `task-${count}`, title: `Task ${count}`, details: '', subteam: 'General', assignee_ids: [], whole_subteam_id: null, due_date: null, status: 'todo', done_at: null,
    created_at: `2026-11-10T18:00:${String(count % 60).padStart(2, '0')}Z`, created_by: casey, project_id: null, ...fields,
  }
}

/** An example task, found by its title. */
const named = (title: string) => tasksTable.rows().find((t) => t.title === title)!

const fields = (changes: Partial<TaskFields> = {}): TaskFields => ({
  title: 'Sweep the shop floor', details: '', subteam: 'General', assignee_ids: [alex], whole_subteam_id: null, due_date: '2026-11-20', project_id: null, ...changes,
})

beforeEach(() => {
  setDemoRole('student')
  tasksTable.reset()
  projectsTable.reset()
  membersTable.reset()
})

afterEach(() => {
  setDemoRole('student')
})

describe('dates', () => {
  it("marks a task late only when it isn't done and its due date has passed", () => {
    const cases: [Partial<Task>, boolean][] = [
      [{ due_date: '2026-11-18', status: 'todo' }, true],
      [{ due_date: '2026-11-18', status: 'in_progress' }, true],
      [{ due_date: '2026-11-18', status: 'done' }, false],
      [{ due_date: DAY, status: 'todo' }, false],
      [{ due_date: '2026-11-20', status: 'todo' }, false],
      [{ due_date: null, status: 'todo' }, false],
    ]
    expect(cases.map(([t]) => isLate(task(t), DAY))).toEqual(cases.map(([, late]) => late))
  })

  it('writes the due date for the page', () => {
    expect([null, DAY, '2026-11-20'].map((due) => dueText(due, DAY))).toEqual(['', 'Due today', 'Due Nov 20'])
  })
})

describe('my tasks', () => {
  it("lists only that person's unfinished tasks, soonest due first and no due date last", () => {
    const tasks = [
      task({ title: 'No date', assignee_ids: [alex] }),
      task({ title: 'Later', assignee_ids: [alex, jordan], due_date: '2026-11-25' }),
      task({ title: 'Done', assignee_ids: [alex], due_date: '2026-11-01', status: 'done' }),
      task({ title: 'Late', assignee_ids: [alex], due_date: '2026-11-15', status: 'in_progress' }),
      task({ title: 'Nobody yet', due_date: '2026-11-15' }),
    ]
    const titles = (person: string) => myTasks(tasks, person).map((t) => t.title)
    expect([titles(alex), titles(jordan), titles(pat)]).toEqual([['Late', 'Later', 'No date'], ['Later'], []])
  })

  it("counts a task for a whole subteam as everyone's on it: they see it and move it along, and others don't", () => {
    const forSoftware = task({ title: 'Test the auto', whole_subteam_id: SOFTWARE })
    const cases: [string, ReadonlySet<string>, string, boolean][] = [
      ['on Software', new Set([SOFTWARE]), alex, true],
      ['on Electrical only', new Set([ELECTRICAL]), jordan, false],
      ['on no subteam', new Set(), jordan, false],
    ]
    expect(cases.map(([who, subteams, id]) => [who, myTasks([forSoftware], id, subteams).length === 1, canMoveAlong(forSoftware, { id, role: 'student' }, subteams)]))
      .toEqual(cases.map(([who, , , mine]) => [who, mine, mine]))
  })

  it("finds someone's Roster subteams through their attendance row, and none for someone not on the roster", () => {
    const subteams = (id: string) => [...subteamIdsOf(id, peopleTable.rows(), membersTable.rows(), subteamMembersTable.rows())].sort()
    expect([subteams(alex), subteams(jordan), subteams(pat)]).toEqual([[MECHANICAL, SOFTWARE].sort(), [ELECTRICAL], []])
  })
})

describe('moving tasks along', () => {
  it('moves your own task To do → In progress → Done, and no further', async () => {
    const { id } = named('Put the new drill bits away')
    const seen: (string | null)[][] = []
    for (let i = 0; i < 2; i++) {
      const moved = await moveAlong(id)
      seen.push(moved.ok ? [moved.value.status, moved.value.done_at && 'set'] : [moved.error])
    }
    expect(seen).toEqual([['in_progress', null], ['done', 'set']])
    expect(await moveAlong(id)).toMatchObject({ ok: false, error: expect.stringMatching(/already done/) })
  })

  it("moves a task for a whole subteam you're on, like your own", async () => {
    const moved = await moveAlong(named('Test the new autonomous routine').id)
    expect(moved.ok && moved.value.status).toBe('in_progress')
  })

  it('moves a task back a step to undo a mis-tap, down to To do', async () => {
    const { id } = named('Sweep the shop floor')
    const seen: (string | null)[][] = []
    for (let i = 0; i < 2; i++) {
      const moved = await moveBack(id)
      seen.push(moved.ok ? [moved.value.status, moved.value.done_at] : [moved.error])
    }
    expect(seen).toEqual([['in_progress', null], ['todo', null]])
    expect(await moveBack(id)).toMatchObject({ ok: false, error: expect.stringMatching(/hasn't been started/) })
  })

  it('undoes marking a task done, once: a second Undo leaves it In progress', async () => {
    const { id } = named('Put the new drill bits away')
    await moveAlong(id)
    await moveAlong(id)
    const undone = await undoDone(id)
    expect(undone.ok && [undone.value.status, undone.value.done_at]).toEqual(['in_progress', null])
    expect(await undoDone(id)).toMatchObject({ ok: false, error: expect.stringMatching(/nothing to undo/) })
    expect(tasksTable.rows().find((t) => t.id === id)?.status).toBe('in_progress')
  })

  it("lets a student leader, mentor or admin move a task they aren't on along, and back", async () => {
    setDemoRole('leader')
    const { id } = named('Update the drive code README')
    const results = [await moveAlong(id), await moveBack(id)]
    expect(results.map((result) => (result.ok ? result.value.status : result.error))).toEqual(['in_progress', 'todo'])
  })

  it('tells a student to ask a student leader or mentor, and changes nothing', async () => {
    const before = tasksTable.rows()
    const mine = named('Put the new drill bits away')
    const results = [
      await addTask(fields()),
      await editTask(mine.id, fields({ title: 'Renamed' })),
      await removeTask(mine.id),
      await moveAlong(named('Update the drive code README').id),
      // Alex is on Software, but not Electrical: Jordan's task, not theirs.
      await moveAlong(named('Label the spare motor controllers').id),
    ]
    for (const result of results) expect(result).toMatchObject({ ok: false, error: expect.stringMatching(/student leader or mentor/) })
    expect(tasksTable.rows()).toEqual(before)
  })
})

describe('checking a task', () => {
  it('refuses a task that breaks a rule', () => {
    const members = membersTable.rows()
    const cases: [Partial<TaskFields>, RegExp | null][] = [
      [{ title: '   ' }, /what needs doing/],
      [{ title: 'x'.repeat(121) }, /under 120 characters/],
      [{ details: 'x'.repeat(1001) }, /under 1000 characters/],
      [{ subteam: 'Outreach' }, /subteam from the list/],
      [{ assignee_ids: [alex, sam] }, /Sam Ortiz's access is switched off/],
      [{ assignee_ids: ['someone-else'] }, /isn't on the team/],
      [{ due_date: '2026-02-30' }, /from the calendar/],
      [{ whole_subteam_id: 'a-removed-subteam' }, /isn't on the Roster any more/],
      [{ whole_subteam_id: SOFTWARE, assignee_ids: [] }, null],
      [{ title: 'x'.repeat(120), details: 'x'.repeat(1000), assignee_ids: [] }, null],
    ]
    expect(cases.map(([changes]) => checkTask(fields(changes), members, [], subteamsTable.rows()))).toEqual(
      cases.map(([, problem]) => (problem ? expect.stringMatching(problem) : null)),
    )
  })

  it('lets people already on a task stay when it is edited, even if their access is now off', () => {
    expect(checkTask(fields({ assignee_ids: [alex, sam] }), membersTable.rows(), [sam])).toBeNull()
  })
})

describe('managing tasks (student leaders, mentors and admins)', () => {
  it('adds a task at To do, tidied, signed by whoever added it', async () => {
    setDemoRole('leader')
    const added = await addTask(fields({ title: '  Charge the drills  ', details: ' Both of them ', assignee_ids: [alex, jordan, alex], due_date: '' }))
    expect(added.ok && added.value).toMatchObject({
      title: 'Charge the drills', details: 'Both of them', assignee_ids: [alex, jordan], due_date: null, status: 'todo', done_at: null, created_by: casey,
    })
  })

  it('edits everything about a task but its status', async () => {
    setDemoRole('leader')
    const { id } = named('Re-crimp the PDH connectors')
    const project = projectsTable.rows().find((p) => p.name === 'Intake v2')!
    const changes = { title: 'Re-crimp the PDP', details: 'Ask Pat first.', subteam: 'Mechanical', assignee_ids: [jordan], whole_subteam_id: ELECTRICAL, due_date: '2026-12-01', project_id: project.id }
    await editTask(id, changes)
    expect(tasksTable.rows().find((t) => t.id === id)).toMatchObject({ ...changes, status: 'in_progress' })
  })

  it('deletes only the task asked for', async () => {
    setDemoRole('leader')
    const { id } = named('Sort the hardware bins')
    const before = tasksTable.rows().length
    await removeTask(id)
    expect([tasksTable.rows().length, tasksTable.rows().some((t) => t.id === id)]).toEqual([before - 1, false])
  })
})

describe('the board', () => {
  it("finds tasks by title, details or a person's name, ignoring capitals", () => {
    const names: Record<string, string> = { [alex]: 'Alex Rivera', [jordan]: 'Jordan Kim' }
    const titles = (search: string) => findTasks(tasksTable.rows(), search, (id) => names[id] ?? '').map((t) => t.title).sort()
    expect(['BINS', 'ferrules', 'jordan', 'zzz'].map(titles)).toEqual([
      ['Sort the hardware bins'],
      ['Re-crimp the PDH connectors'],
      ['Assemble the intake', 'Cut the new side plates', 'Label the spare motor controllers', 'Sort the hardware bins', 'Update the drive code README'],
      [],
    ])
    expect(findTasks(tasksTable.rows(), '  ', () => '')).toHaveLength(tasksTable.rows().length)
  })

  it('has a section for every subteam in order, plus any subteam no longer listed, with done tasks kept apart', () => {
    const tasks = [
      task({ title: 'Wire', subteam: 'Electrical' }),
      task({ title: 'Wired earlier', subteam: 'Electrical', status: 'done', done_at: '2026-11-01T20:00:00Z' }),
      task({ title: 'Wired lately', subteam: 'Electrical', status: 'done', done_at: '2026-11-18T20:00:00Z' }),
      task({ title: 'Flyers', subteam: 'Outreach' }),
    ]
    const summary = (show?: string) =>
      boardSections(tasks, show).map((s) => [s.subteam, s.open.map((t) => t.title), s.done.map((t) => t.title)])
    expect(summary()).toEqual([
      ['General', [], []],
      ['Mechanical', [], []],
      ['Electrical', ['Wire'], ['Wired lately', 'Wired earlier']],
      ['Software', [], []],
      ['Drive team', [], []],
      ['Outreach', ['Flyers'], []],
    ])
    expect(summary('Electrical')).toEqual([['Electrical', ['Wire'], ['Wired lately', 'Wired earlier']]])
  })

  it("uses the pit checklist's subteam names, so they're the same everywhere", () => {
    expect([...SUBTEAMS]).toEqual(expect.arrayContaining([...PIT_SUBGROUPS]))
  })
})

describe('the home page', () => {
  it('says how many tasks are yours, or how many are open for a leader with none', () => {
    const mine = [
      task({ assignee_ids: [alex], due_date: '2026-11-15' }),
      task({ assignee_ids: [alex], due_date: DAY }),
      task({ assignee_ids: [alex] }),
      task({ assignee_ids: [alex], status: 'done' }),
    ]
    const cases: [Task[], string, 'student' | 'mentor'][] = [
      [mine, alex, 'student'],
      [[task({ assignee_ids: [alex], due_date: '2026-11-25' })], alex, 'student'],
      [mine, jordan, 'student'],
      [mine, pat, 'mentor'],
      [[], pat, 'mentor'],
    ]
    expect(cases.map(([tasks, id, role]) => taskSummary(tasks, { id, role }, DAY))).toEqual([
      { tone: 'warn', text: '3 tasks for you · 1 due today' },
      { tone: 'info', text: '1 task for you' },
      { tone: 'plain', text: 'Nothing assigned to you' },
      { tone: 'plain', text: '3 open tasks' },
      { tone: 'plain', text: 'No open tasks' },
    ])
  })

  it('needs your attention for your own late tasks, as one line', () => {
    const late = (title: string) => task({ title, assignee_ids: [alex], due_date: '2026-11-15' })
    const sweep = late('Sweep')
    const cases = [[sweep], [late('Sweep'), late('Mop')], [task({ assignee_ids: [alex], due_date: DAY })]]
    expect(cases.map((tasks) => taskNotices(tasks, alex, DAY))).toEqual([
      [{ tone: 'warn', text: 'Late: Sweep', path: ['task', sweep.id] }],
      [{ tone: 'warn', text: '2 of your tasks are late', path: ['mine'] }],
      [],
    ])
  })

  it('lists your unfinished tasks under Assigned to you, late first, then how many more', () => {
    const mine = (fields: Partial<Task>) => task({ assignee_ids: [alex], ...fields })
    const few = [
      mine({ title: 'Mop', due_date: DAY, status: 'in_progress' }),
      mine({ title: 'Sweep', due_date: '2026-11-15' }),
      mine({ title: 'Dust' }),
      mine({ title: 'Done already', status: 'done' }),
      task({ title: 'Not mine', assignee_ids: [jordan] }),
    ]
    expect(assignedTasks(few, alex, DAY).map(({ text, tone, note }) => ({ text, tone, note }))).toEqual([
      { text: 'Sweep', tone: 'warn', note: 'Late · Due Nov 15' },
      { text: 'Mop', tone: 'plain', note: 'In progress · Due today' },
      { text: 'Dust', tone: 'plain', note: undefined },
    ])
    expect(assignedTasks(few, alex, DAY).every((item) => item.path?.[0] === 'task' && item.path[1] === item.id)).toBe(true)
    const many = Array.from({ length: HOME_TASKS + 2 }, () => mine({}))
    const items = assignedTasks(many, alex, DAY)
    expect(items).toHaveLength(HOME_TASKS + 1)
    expect(items.at(-1)).toMatchObject({ text: '2 more in Tasks', path: ['mine'] })
    expect(assignedTasks(few, sam, DAY)).toEqual([])
  })
})

/** A made-up project with only the fields a test cares about. */
function project(fields: Partial<Project>): Project {
  count += 1
  return {
    id: `project-${count}`, name: `Project ${count}`, details: '', start_date: null, due_date: null, bom_system_id: null, done_at: null, is_subsystem: false, stages: {},
    created_at: `2026-11-10T18:00:${String(count % 60).padStart(2, '0')}Z`, created_by: casey, ...fields,
  }
}

const projectFields = (changes: Partial<ProjectFields> = {}): ProjectFields => ({
  name: 'Intake v3', details: '', start_date: null, due_date: null, bom_system_id: null, is_subsystem: false, ...changes,
})

describe('projects', () => {
  it('checks a project before saving it', () => {
    const cases: [Partial<ProjectFields>, string | null][] = [
      [{}, null],
      [{ name: '  ' }, 'name'],
      [{ name: 'x'.repeat(121) }, 'under 120'],
      [{ details: 'x'.repeat(1001) }, 'under 1000'],
      [{ start_date: '2027-02-30' }, 'start date'],
      [{ due_date: 'soon' }, 'due date'],
      [{ start_date: '2027-02-01', due_date: '2027-01-01' }, 'after the due date'],
      [{ start_date: '2027-01-01', due_date: '2027-01-01' }, null],
    ]
    for (const [changes, words] of cases) {
      const problem = checkProject(projectFields(changes))
      if (words === null) expect(problem).toBeNull()
      else expect(problem).toContain(words)
    }
  })

  it('says when a project is late, and writes its start date', () => {
    expect([
      isProjectLate({ done_at: null, due_date: '2026-11-18' }, DAY),
      isProjectLate({ done_at: null, due_date: DAY }, DAY),
      isProjectLate({ done_at: '2026-11-17T20:00:00Z', due_date: '2026-11-18' }, DAY),
      isProjectLate({ done_at: null, due_date: null }, DAY),
    ]).toEqual([true, false, false, false])
    expect([startText('2026-11-25', DAY), startText('2026-11-05', DAY), startText(null, DAY)]).toEqual(['Starts Nov 25', 'Started Nov 5', ''])
  })

  it('lists projects going first, soonest due, with their bars counting every task, and leaves out the ones the filters miss', () => {
    const later = project({ name: 'Later', due_date: '2026-12-20' })
    const soon = project({ name: 'Soon', due_date: '2026-11-25' })
    const finished = project({ name: 'Finished', done_at: '2026-11-15T20:00:00Z' })
    const all = [
      task({ title: 'Plates', project_id: soon.id, status: 'done', subteam: 'Mechanical' }),
      task({ title: 'Wiring', project_id: soon.id, subteam: 'Electrical' }),
      task({ title: 'Plan', project_id: later.id }),
      task({ title: 'Packed', project_id: finished.id, status: 'done' }),
      task({ title: 'Loose' }),
      task({ title: 'Orphan', project_id: 'gone' }),
    ]
    const projects = [later, finished, soon]
    const view = (shown: Task[], options: { showDone?: boolean; filtering?: boolean; search?: string } = {}) =>
      projectSections(projects, all, shown, { showDone: false, filtering: false, search: '', ...options })
        .map((s) => [s.project.name, s.tasks.map((t) => t.title), `${s.done}/${s.total}`])
    expect(view(all)).toEqual([['Soon', ['Wiring'], '1/2'], ['Later', ['Plan'], '0/1']])
    expect(view(all, { showDone: true })).toEqual([['Soon', ['Wiring', 'Plates'], '1/2'], ['Later', ['Plan'], '0/1'], ['Finished', ['Packed'], '1/1']])
    // Only Electrical: Soon still counts both its tasks; Later has no match, so it's left out.
    expect(view(all.filter((t) => t.subteam === 'Electrical'), { filtering: true })).toEqual([['Soon', ['Wiring'], '1/2']])
    // A search for a project's name keeps it even with no matching tasks.
    expect(view([], { filtering: true, search: 'later' })).toEqual([['Later', [], '0/1']])
    expect(otherTasks(all, projects).map((t) => t.title)).toEqual(['Loose', 'Orphan'])
  })

  it('sums up each project, and every project still going, by late tasks and tasks for nobody', () => {
    const intake = project({ due_date: '2026-12-20' })
    const overdue = project({ due_date: '2026-11-18' })
    const finished = project({ due_date: '2026-11-01', done_at: '2026-11-15T20:00:00Z' })
    const all = [
      task({ title: 'Plates', project_id: intake.id, due_date: '2026-11-25', assignee_ids: [alex] }),
      task({ title: 'Belts', project_id: intake.id, due_date: '2026-11-18' }),
      task({ title: 'Code', project_id: intake.id, whole_subteam_id: SOFTWARE }),
      task({ title: 'Cut', project_id: intake.id, due_date: '2026-11-10', status: 'done' }),
      task({ title: 'Wiring', project_id: overdue.id, due_date: DAY }),
      task({ title: 'Left over', project_id: finished.id, due_date: '2026-11-01' }),
      task({ title: 'Loose', due_date: '2026-11-01' }),
    ]
    const glance = projectGlance(intake.id, all, DAY)
    expect([glance.late, glance.nobody, glance.next?.title]).toEqual([1, 1, 'Belts'])
    expect(projectGlance('empty', all, DAY)).toEqual({ late: 0, nobody: 0, next: null })
    expect(projectTotals([intake, overdue, finished], all, DAY)).toEqual({ going: 2, lateProjects: 1, lateTasks: 1, nobody: 2 })
  })

  it("puts a project's tasks in a column for each status, open ones soonest due first and done ones newest first", () => {
    const all = [
      task({ title: 'Later', project_id: 'p', due_date: '2026-12-01' }),
      task({ title: 'Sooner', project_id: 'p', due_date: '2026-11-20' }),
      task({ title: 'Going', project_id: 'p', status: 'in_progress' }),
      task({ title: 'Done first', project_id: 'p', status: 'done', done_at: '2026-11-10T20:00:00Z' }),
      task({ title: 'Done last', project_id: 'p', status: 'done', done_at: '2026-11-12T20:00:00Z' }),
      task({ title: 'Other project', project_id: 'q' }),
    ]
    expect(projectColumns('p', all).map((c) => [c.status, c.tasks.map((t) => t.title)])).toEqual([
      ['todo', ['Sooner', 'Later']], ['in_progress', ['Going']], ['done', ['Done last', 'Done first']],
    ])
  })

  it('puts projects on a timeline from start (or the day added) to due date, covering today, and lists undated ones', () => {
    const section = (fields: Partial<Project>, done = 0, total = 0) => ({ project: project(fields), tasks: [], done, total })
    // DAY is 2026-11-19.
    const sections = [
      section({ name: 'Both', start_date: '2026-11-10', due_date: '2026-12-09' }, 1, 4),
      section({ name: 'Due only', due_date: '2026-11-17', created_at: '2026-11-12T18:00:00Z' }),
      section({ name: 'Start only', start_date: '2026-11-25' }),
      section({ name: 'Due before added', due_date: '2026-11-01', created_at: '2026-11-12T18:00:00Z' }),
      section({ name: 'No dates' }),
    ]
    const timeline = projectTimeline(sections, DAY)
    expect(timeline.rows.map((r) => [r.project.name, r.start, r.end, r.open, r.late])).toEqual([
      ['Both', '2026-11-10', '2026-12-09', false, false],
      ['Due only', '2026-11-12', '2026-11-17', false, true],
      ['Start only', '2026-11-25', '2026-11-25', true, false],
      ['Due before added', '2026-11-01', '2026-11-01', false, true],
    ])
    expect(timeline.undated.map((p) => p.name)).toEqual(['No dates'])
    // The view runs from Oct 29 to Dec 12 (three days either side): 45 days.
    const both = timeline.rows[0]
    expect(both.left).toBeCloseTo((12 / 45) * 100)
    expect(both.width).toBeCloseTo((30 / 45) * 100)
    expect(timeline.today).toBeCloseTo((21.5 / 45) * 100)
    expect(timeline.months.map((m) => m.label)).toEqual(['Nov', 'Dec'])
    expect(timeline.months[0].left).toBeCloseTo((3 / 45) * 100)
    // A short project is drawn on at least four weeks, and January shows its year.
    const short = projectTimeline([section({ start_date: '2026-12-30', due_date: '2027-01-02' })], '2026-12-30')
    expect(short.rows[0].width).toBeCloseTo((4 / 28) * 100)
    expect(short.months.map((m) => m.label)).toEqual(['Jan 2027'])
  })

  it("moves a subsystem's stage round its states without changing the others, for leaders only", async () => {
    const intake = () => projectsTable.rows().find((p) => p.name === 'Intake v2')!
    const before = intake().stages
    expect(await changeStage(intake().id, 'Wired')).toMatchObject({ ok: false, error: expect.stringContaining('student leader or mentor') })
    setDemoRole('leader')
    for (const state of ['In progress', 'Done', 'Not started']) {
      expect((await changeStage(intake().id, 'Wired')).ok).toBe(true)
      expect(intake().stages).toEqual({ ...before, Wired: state })
    }
  })

  it('gives no stages to a project that is not a subsystem, and keeps them if one is switched off and on', async () => {
    setDemoRole('leader')
    const find = (name: string) => projectsTable.rows().find((p) => p.name === name)!
    expect(await changeStage(find('Driver practice').id, 'Built')).toMatchObject({ ok: false, error: expect.stringContaining("isn't a robot subsystem") })
    const { id, stages } = find('Intake v2')
    for (const is_subsystem of [false, true]) {
      expect(await editProject(id, projectFields({ is_subsystem }))).toMatchObject({ ok: true, value: { is_subsystem, stages } })
    }
  })

  it('lets only student leaders, mentors and admins add, edit, finish and delete projects, keeping the tasks of a deleted one', async () => {
    setDemoRole('student')
    expect(await addProject(projectFields())).toMatchObject({ ok: false, error: expect.stringContaining('student leader or mentor') })
    setDemoRole('leader')
    const added = await addProject(projectFields({ name: '  Intake v3 ', start_date: '', due_date: '2027-01-20' }))
    if (!added.ok) throw new Error(added.error)
    expect(added.value).toMatchObject({ name: 'Intake v3', start_date: null, due_date: '2027-01-20', done_at: null })
    expect((await editProject(added.value.id, projectFields({ name: 'Intake v4' }))).ok).toBe(true)
    expect((await markProjectDone(added.value.id)).ok).toBe(true)
    expect(projectsTable.rows().find((p) => p.id === added.value.id)?.done_at).not.toBeNull()
    expect((await markProjectDone(added.value.id, false)).ok).toBe(true)
    expect(projectsTable.rows().find((p) => p.id === added.value.id)?.done_at).toBeNull()

    const intake = projectsTable.rows().find((p) => p.name === 'Intake v2')!
    const inIt = tasksTable.rows().filter((t) => t.project_id === intake.id).map((t) => t.id)
    expect(inIt.length).toBeGreaterThan(0)
    expect((await removeProject(intake.id)).ok).toBe(true)
    expect(tasksTable.rows().filter((t) => inIt.includes(t.id)).map((t) => t.project_id)).toEqual(inIt.map(() => null))
    expect(await addTask(fields({ project_id: intake.id }))).toMatchObject({ ok: false, error: expect.stringContaining('no longer in Tasks') })
  })
})
