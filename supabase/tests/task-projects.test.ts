// Permission rules for projects on the Task board. Everyone sees them;
// student leaders, mentors and admins add, change and delete them, and put
// tasks in them. Students still only move their own tasks along.
import { beforeEach, describe, expect, it } from 'vitest'
import { PERMISSION_DENIED, setUpTestDatabase } from './database'

const db = setUpTestDatabase()
let student: string
let leader: string
let mentor: string
let admin: string

beforeEach(async () => {
  student = await db.member('Riley Park')
  leader = await db.member('Casey Leader', 'leader')
  mentor = await db.member('Pat Mentor', 'mentor')
  admin = await db.member('Morgan Admin', 'admin')
})

interface ProjectRow {
  id: string
  name: string
  done_at: string | null
  created_by: string
}

const add = (person: string, name = 'Intake v2') =>
  db.as<ProjectRow>(person, 'insert into public.task_projects (name) values ($1) returning *', [name])

const addProject = async (name?: string) => (await add(leader, name))[0]

/** A leader adds a task for the student, in `projectId`. */
async function addTask(projectId: string | null) {
  const [task] = await db.as<{ id: string }>(leader, "insert into public.tasks (title, assignee_ids, project_id) values ('Cut side plates', $1, $2) returning id", [[student], projectId])
  return task
}

describe('task projects', () => {
  it('lets every member see every project', async () => {
    await addProject()
    expect(await db.as(student, 'select name from public.task_projects')).toEqual([{ name: 'Intake v2' }])
  })

  it('lets a student leader, mentor or admin add a project, signed as themselves, but not a student', async () => {
    for (const person of [leader, mentor, admin]) {
      expect((await add(person))[0].created_by).toBe(person)
    }
    await expect(add(student)).rejects.toThrow(PERMISSION_DENIED)
    await expect(db.as(leader, "insert into public.task_projects (name, created_by) values ('X', $1)", [mentor])).rejects.toThrow(PERMISSION_DENIED)
  })

  it('lets leaders change and delete a project, but not students', async () => {
    const project = await addProject()
    expect(await db.as(student, "update public.task_projects set name = 'Renamed' where id = $1 returning id", [project.id])).toEqual([])
    expect(await db.as(student, 'delete from public.task_projects where id = $1 returning id', [project.id])).toEqual([])
    expect(await db.as(mentor, "update public.task_projects set name = 'Renamed' where id = $1 returning name", [project.id])).toEqual([{ name: 'Renamed' }])
    expect(await db.as(admin, 'delete from public.task_projects where id = $1 returning id', [project.id])).toEqual([{ id: project.id }])
  })

  it("keeps a project's tasks when it's deleted: they move to Other tasks", async () => {
    const project = await addProject()
    const task = await addTask(project.id)
    await db.as(leader, 'delete from public.task_projects where id = $1', [project.id])
    expect(await db.sql('select id, project_id from public.tasks')).toEqual([{ id: task.id, project_id: null }])
  })

  it("lets leaders put a task in a project, but doesn't let a student move their own task to another", async () => {
    const [one, two] = [await addProject('One'), await addProject('Two')]
    const task = await addTask(one.id)
    expect(await db.as(leader, 'update public.tasks set project_id = $2 where id = $1 returning project_id', [task.id, two.id])).toEqual([{ project_id: two.id }])
    await expect(db.as(student, 'update public.tasks set project_id = $2 where id = $1', [task.id, one.id])).rejects.toThrow('project')
    expect(await db.as(student, "update public.tasks set status = 'done' where id = $1 returning status", [task.id])).toEqual([{ status: 'done' }])
  })

  it("uses the database's time when a project is marked done, keeps it, and clears it when reopened", async () => {
    const project = await addProject()
    const mark = (doneAt: string | null) =>
      db.as<ProjectRow>(leader, 'update public.task_projects set done_at = $2 where id = $1 returning done_at', [project.id, doneAt])
    const [done] = await mark('2000-01-01T00:00:00Z')
    expect(done.done_at).not.toBeNull()
    expect(new Date(done.done_at!).getFullYear()).not.toBe(2000)
    expect((await mark('2001-01-01T00:00:00Z'))[0].done_at).toEqual(done.done_at)
    expect((await mark(null))[0].done_at).toBeNull()
  })

  it('starts a project as not a subsystem, and lets leaders but not students set its build stages', async () => {
    const project = await addProject()
    const set = (person: string, stages: string) =>
      db.as(person, 'update public.task_projects set is_subsystem = true, stages = $2::text::jsonb where id = $1 returning is_subsystem, stages', [project.id, stages])
    expect(await set(student, '{"Design": "Done"}')).toEqual([])
    expect(await db.sql('select is_subsystem, stages from public.task_projects')).toEqual([{ is_subsystem: false, stages: {} }])
    expect(await set(leader, '{"Design": "Done"}')).toEqual([{ is_subsystem: true, stages: { Design: 'Done' } }])
    await expect(set(leader, '[]')).rejects.toThrow('check constraint')
  })

  it('refuses an empty name, a name over 120 characters, details over 1000, and a start after the due date', async () => {
    await expect(add(leader, '')).rejects.toThrow('check constraint')
    await expect(add(leader, 'x'.repeat(121))).rejects.toThrow('check constraint')
    await expect(db.as(leader, "insert into public.task_projects (name, details) values ('X', $1)", ['x'.repeat(1001)])).rejects.toThrow('check constraint')
    await expect(db.as(leader, "insert into public.task_projects (name, start_date, due_date) values ('X', '2027-02-01', '2027-01-01')")).rejects.toThrow('check constraint')
  })

  it("can't be seen or changed by someone who isn't signed in, or whose access is off", async () => {
    const project = await addProject()
    await expect(db.as(null, 'select * from public.task_projects')).rejects.toThrow(PERMISSION_DENIED)
    await db.switchOff(leader)
    expect(await db.as(leader, 'select * from public.task_projects')).toEqual([])
    expect(await db.as(leader, 'delete from public.task_projects where id = $1 returning id', [project.id])).toEqual([])
  })
})
