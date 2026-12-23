// A task given to a whole Roster subteam (..._tasks_whole_subteam.sql):
// everyone on the subteam, now or later, can move it along and nothing
// else, and each is told about it once.
import { beforeEach, describe, expect, it } from 'vitest'
import { PERMISSION_DENIED, setUpTestDatabase } from './database'

const db = setUpTestDatabase()
let onIt: string
let joinsLater: string
let notOnIt: string
let leader: string
let mentor: string
let software: string

/** Put a member on a Roster subteam, through their attendance row, the way a mentor would. */
async function join(member: string, subteam: string) {
  const [{ slack_user_id, name }] = await db.sql<{ slack_user_id: string; name: string }>('select slack_user_id, name from public.members where id = $1', [member])
  const [person] = await db.as<{ id: string }>(mentor, 'insert into public.attendance_people (slack_user_id, name) values ($1, $2) returning id', [slack_user_id, name])
  await db.as(mentor, 'insert into public.roster_subteam_members (person_id, subteam_id) values ($1, $2)', [person.id, subteam])
}

beforeEach(async () => {
  onIt = await db.member('Riley Park')
  joinsLater = await db.member('Jordan Kim')
  notOnIt = await db.member('Casey Lee')
  leader = await db.member('Casey Leader', 'leader')
  mentor = await db.member('Pat Mentor', 'mentor')
  ;[{ id: software }] = await db.as<{ id: string }>(mentor, "insert into public.roster_subteams (name) values ('Software') returning id")
  await join(onIt, software)
})

/** A student leader gives "Test the new auto" to the whole Software subteam. */
async function addTask(people: string[] = []) {
  const [task] = await db.as<{ id: string }>(leader, "insert into public.tasks (title, subteam, assignee_ids, whole_subteam_id) values ('Test the new auto', 'Software', $1, $2) returning id", [people, software])
  return task.id
}

const setStatus = (person: string, id: string, status: string) =>
  db.as<{ status: string }>(person, 'update public.tasks set status = $2 where id = $1 returning status', [id, status])

const notified = async () =>
  (await db.sql<{ member_id: string }>("select member_id from public.notifications where topic = 'tasks.assigned' order by member_id")).map((n) => n.member_id)

describe('a task for a whole subteam', () => {
  it('can be moved along by anyone on the subteam, even someone who joined later, and by nobody else', async () => {
    const id = await addTask()
    expect(await setStatus(onIt, id, 'in_progress')).toEqual([{ status: 'in_progress' }])
    expect(await setStatus(notOnIt, id, 'done')).toEqual([])
    await join(joinsLater, software)
    expect(await setStatus(joinsLater, id, 'done')).toEqual([{ status: 'done' }])
  })

  it("can't be changed in any other way by the people on the subteam", async () => {
    const id = await addTask()
    await expect(db.as(onIt, 'update public.tasks set whole_subteam_id = null where id = $1', [id])).rejects.toThrow('Only student leaders')
    await expect(db.as(onIt, "update public.tasks set title = 'Something else' where id = $1", [id])).rejects.toThrow('Only student leaders')
    await expect(db.as(onIt, "insert into public.tasks (title, whole_subteam_id) values ('Mine', $1)", [software])).rejects.toThrow(PERMISSION_DENIED)
  })

  it('tells everyone on the subteam once, and not people already on the task', async () => {
    await join(joinsLater, software)
    const id = await addTask([onIt, notOnIt])
    expect(await notified()).toEqual([onIt, joinsLater, notOnIt].sort())
    // Jordan is already on it through the subteam, so naming them tells nobody.
    await db.as(leader, "update public.tasks set title = 'Test the new auto again', assignee_ids = $2 where id = $1", [id, [onIt, joinsLater]])
    expect(await notified()).toEqual([onIt, joinsLater, notOnIt].sort())
  })

  it("shows every member the subteams' names, and keeps the task when its subteam is removed", async () => {
    const id = await addTask([onIt])
    expect(await db.as(notOnIt, 'select name from public.roster_subteams')).toEqual([{ name: 'Software' }])
    await db.as(mentor, 'delete from public.roster_subteams where id = $1', [software])
    expect(await db.sql('select whole_subteam_id, assignee_ids from public.tasks where id = $1', [id])).toEqual([{ whole_subteam_id: null, assignee_ids: [onIt] }])
  })
})
