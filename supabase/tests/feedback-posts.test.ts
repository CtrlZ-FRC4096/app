// Permission rules for the Feedback module's table: who can send, read,
// mark done and delete ideas and problems.
import { beforeEach, describe, expect, it } from 'vitest'
import { PERMISSION_DENIED, setUpTestDatabase } from './database'

const db = setUpTestDatabase()
let student: string
let mentor: string
let admin: string

beforeEach(async () => {
  student = await db.member('Riley Park')
  mentor = await db.member('Pat Mentor', 'mentor')
  admin = await db.member('Morgan Admin', 'admin')
})

const send = (person: string, kind: string, text: string) =>
  db.as<{ id: string; created_by: string }>(
    person,
    'insert into public.feedback_posts (kind, text) values ($1, $2) returning *',
    [kind, text],
  )

const remove = (person: string, id: string) =>
  db.as<{ id: string }>(person, 'delete from public.feedback_posts where id = $1 returning id', [id])

type Done = { done: boolean; done_at: string | null; done_by: string | null }
const setDone = (person: string, id: string, done: boolean) =>
  db.as<Done>(person, 'update public.feedback_posts set done = $1 where id = $2 returning done, done_at, done_by', [done, id])

describe('feedback posts', () => {
  it('lets anyone on the team send a post, signed with their own id', async () => {
    const [post] = await send(student, 'Idea', 'Label the drawers')
    expect(post.created_by).toBe(student)
  })

  it("doesn't let anyone send a post as someone else", async () => {
    await expect(
      db.as(student, 'insert into public.feedback_posts (kind, text, created_by) values ($1, $2, $3)', [
        'Idea',
        'Signed by a mentor',
        mentor,
      ]),
    ).rejects.toThrow(PERMISSION_DENIED)
  })

  it('only allows the two kinds the app offers', async () => {
    await expect(send(student, 'Complaint', 'Not one of the kinds')).rejects.toThrow('check constraint')
  })

  it('refuses empty posts and posts over 500 characters', async () => {
    await expect(send(student, 'Idea', '')).rejects.toThrow('check constraint')
    await expect(send(student, 'Idea', 'x'.repeat(501))).rejects.toThrow('check constraint')
  })

  it('lets everyone on the team read the whole list', async () => {
    await send(student, 'Problem', 'The pit checklist is hard to tick off with gloves on')
    expect(await db.as(mentor, 'select text from public.feedback_posts')).toHaveLength(1)
    expect(await db.as(student, 'select text from public.feedback_posts')).toHaveLength(1)
  })

  it("can't be read or sent by someone who isn't signed in", async () => {
    await send(student, 'Idea', 'Label the drawers')
    await expect(db.as(null, 'select * from public.feedback_posts')).rejects.toThrow(PERMISSION_DENIED)
    await expect(db.as(null, "insert into public.feedback_posts (kind, text) values ('Idea', 'Hi')")).rejects.toThrow(PERMISSION_DENIED)
  })

  it("can't be read or sent by someone whose access is off", async () => {
    await send(student, 'Idea', 'Label the drawers')
    await db.switchOff(student)
    expect(await db.as(student, 'select * from public.feedback_posts')).toEqual([])
    await expect(send(student, 'Idea', 'Still here?')).rejects.toThrow(PERMISSION_DENIED)
  })

  it('can be deleted by a mentor but not by the student who sent it', async () => {
    const [post] = await send(student, 'Idea', 'Label the drawers')
    expect(await remove(student, post.id)).toEqual([])
    expect(await remove(mentor, post.id)).toEqual([{ id: post.id }])
  })

  it('can be deleted by an admin', async () => {
    const [post] = await send(student, 'Problem', 'The scouting page forgets my last match')
    expect(await remove(admin, post.id)).toEqual([{ id: post.id }])
  })

  it('can be marked done, and not done again, by mentors and admins, noting who', async () => {
    const [post] = await send(student, 'Problem', 'The pit checklist boxes are too small')
    for (const person of [mentor, admin]) {
      const [marked] = await setDone(person, post.id, true)
      expect(marked).toMatchObject({ done: true, done_by: person })
      expect(marked.done_at).not.toBeNull()
      expect(await setDone(person, post.id, false)).toEqual([{ done: false, done_at: null, done_by: null }])
    }
  })

  it("can't be marked done by a student, even on their own post or while sending it", async () => {
    const [post] = await send(student, 'Idea', 'Label the drawers')
    expect(await setDone(student, post.id, true)).toEqual([])
    await expect(
      db.as(student, "insert into public.feedback_posts (kind, text, done, done_at) values ('Idea', 'Hi', true, now())"),
    ).rejects.toThrow(PERMISSION_DENIED)
  })

  it("doesn't let a mentor say someone else marked it done", async () => {
    const [post] = await send(student, 'Idea', 'Label the drawers')
    await expect(
      db.as(mentor, 'update public.feedback_posts set done = true, done_by = $1 where id = $2', [admin, post.id]),
    ).rejects.toThrow(PERMISSION_DENIED)
  })

  it('stays done if whoever marked it is removed from the team', async () => {
    const [post] = await send(student, 'Idea', 'Label the drawers')
    await setDone(mentor, post.id, true)
    await db.sql('delete from public.members where id = $1', [mentor])
    expect(await db.as<Done>(student, 'select done, done_by from public.feedback_posts')).toEqual([{ done: true, done_by: null }])
  })

  it("can't be edited after sending, even by a mentor", async () => {
    const [post] = await send(student, 'Idea', 'Label the drawers')
    await expect(
      db.as(mentor, "update public.feedback_posts set text = 'Changed' where id = $1", [post.id]),
    ).rejects.toThrow(PERMISSION_DENIED)
  })
})
