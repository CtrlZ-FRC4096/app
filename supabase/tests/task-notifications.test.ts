// The Task board's "Tasks given to me" notification: who gets one when a
// task is added or people are added to it, and that it goes to phones.
import { beforeEach, describe, expect, it } from 'vitest'
import { setUpTestDatabase } from './database'

const db = setUpTestDatabase()
let student: string
let other: string
let leader: string

beforeEach(async () => {
  student = await db.member('Riley Park')
  other = await db.member('Casey Lee')
  leader = await db.member('Casey Leader', 'leader')
})

/** A student leader adds a task called "Cut the side plates" for `assignees`. */
async function addTask(assignees: string[]) {
  const [task] = await db.as<{ id: string }>(leader, "insert into public.tasks (title, assignee_ids) values ('Cut the side plates', $1) returning id", [assignees])
  return task.id
}

const notifications = () =>
  db.sql<{ member_id: string; title: string; body: string; url: string; topic: string }>('select member_id, title, body, url, topic from public.notifications order by created_at, member_id')

describe('tasks given to me', () => {
  it('tells each person a new task is for, with its project, subteam and due date, and opens the Task board', async () => {
    const [project] = await db.as<{ id: string }>(leader, "insert into public.task_projects (name) values ('Intake v2') returning id")
    await db.as(
      leader,
      "insert into public.tasks (title, assignee_ids, subteam, due_date, project_id) values ('Cut the side plates', $1, 'Mechanical', '2027-01-05', $2)",
      [[student, other], project.id],
    )
    const expected = [student, other].sort().map((member_id) => ({
      member_id, title: 'New task: Cut the side plates', body: 'Intake v2 · Mechanical · Due Jan 5', url: './#/tasks', topic: 'tasks.assigned',
    }))
    expect(await notifications()).toEqual(expected)
  })

  it('tells only the people newly added when a task is edited, never the same person twice', async () => {
    const id = await addTask([student])
    await db.as(leader, "update public.tasks set title = 'Cut the new side plates', assignee_ids = $2 where id = $1", [id, [student, other]])
    await db.as(leader, 'update public.tasks set assignee_ids = $2 where id = $1', [id, [other, student]])
    const sent = (await notifications()).map((n) => [n.member_id, n.title])
    expect(sent).toHaveLength(2)
    expect(sent).toContainEqual([student, 'New task: Cut the side plates'])
    expect(sent).toContainEqual([other, 'New task: Cut the new side plates'])
  })

  it("doesn't tell someone who added themselves, whose access is off, who switched it off, or about a task that's already done", async () => {
    await db.switchOff(other)
    await addTask([leader, other])
    await db.as(leader, "insert into public.tasks (title, assignee_ids, status) values ('Already done', $1, 'done')", [[student]])
    await db.as(student, "insert into public.notification_settings (key, enabled) values ('tasks.assigned', false)")
    await addTask([student])
    expect(await notifications()).toEqual([])
  })

  it('still saves a task for a former member, who gets nothing', async () => {
    await addTask(['00000000-0000-4000-8000-00000000dead', student])
    expect((await notifications()).map((n) => n.member_id)).toEqual([student])
  })

  it('shortens a long title to fit', async () => {
    await db.as(leader, 'insert into public.tasks (title, assignee_ids) values ($1, $2)', ['x'.repeat(120), [student]])
    expect((await notifications())[0].title).toHaveLength(100)
  })

  it('goes to phones through the same protected push function as purchase updates', async () => {
    await db.sql("insert into private.settings (key, value) values ('purchase_push_function_url', 'https://project.supabase.co/functions/v1/push-notification')")
    await db.sql("insert into vault.decrypted_secrets (name, decrypted_secret) values ('purchase_push_webhook_secret', 'test-secret')")
    await addTask([student])
    const [notification] = await db.sql<{ id: string }>('select id from public.notifications')
    expect(await db.sql('select url, body from net.http_requests')).toEqual([{ url: 'https://project.supabase.co/functions/v1/push-notification', body: { id: notification.id } }])
  })
})
