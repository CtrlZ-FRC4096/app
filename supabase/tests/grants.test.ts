// Permission rules for the Grants module's table: mentors and admins only.
import { beforeEach, describe, expect, it } from 'vitest'
import { PERMISSION_DENIED, setUpTestDatabase } from './database'

const db = setUpTestDatabase()
let student: string
let leader: string
let mentor: string

beforeEach(async () => {
  student = await db.member('Riley Park')
  leader = await db.member('Casey Lead', 'leader')
  mentor = await db.member('Pat Mentor', 'mentor')
})

const add = (person: string, title = 'Youth STEM Grant', link = '') =>
  db.as<{ id: string; created_by: string; status: string }>(person, "insert into public.grants (title, funder, link) values ($1, 'Example Foundation', $2) returning *", [title, link])

describe('grants', () => {
  it('lets a mentor add a grant, signed with their own id and marked new', async () => {
    const [grant] = await add(mentor)
    expect(grant).toMatchObject({ created_by: mentor, status: 'new' })
  })

  it("can't be seen, added, changed or deleted by students or student leaders", async () => {
    const [grant] = await add(mentor)
    for (const person of [student, leader]) {
      expect(await db.as(person, 'select * from public.grants')).toEqual([])
      await expect(add(person)).rejects.toThrow(PERMISSION_DENIED)
      expect(await db.as(person, "update public.grants set status = 'won' where id = $1 returning id", [grant.id])).toEqual([])
      expect(await db.as(person, 'delete from public.grants where id = $1 returning id', [grant.id])).toEqual([])
    }
  })

  it('lets a mentor change and delete any grant', async () => {
    const other = await db.member('Morgan Mentor', 'mentor')
    const [grant] = await add(other)
    expect(await db.as(mentor, "update public.grants set status = 'applied', owner = $2 where id = $1 returning status", [grant.id, mentor])).toEqual([{ status: 'applied' }])
    expect(await db.as(mentor, 'delete from public.grants where id = $1 returning id', [grant.id])).toEqual([{ id: grant.id }])
  })

  it("can't be read by someone who isn't signed in, or whose access is off", async () => {
    await add(mentor)
    await expect(db.as(null, 'select * from public.grants')).rejects.toThrow(PERMISSION_DENIED)
    await db.switchOff(mentor)
    expect(await db.as(mentor, 'select * from public.grants')).toEqual([])
  })

  it('refuses a missing name, an unknown status and a link that is not a web address', async () => {
    await expect(add(mentor, '')).rejects.toThrow('check constraint')
    await expect(add(mentor, 'Grant', 'javascript:alert(1)')).rejects.toThrow('check constraint')
    const [grant] = await add(mentor)
    await expect(db.as(mentor, "update public.grants set status = 'maybe' where id = $1", [grant.id])).rejects.toThrow('check constraint')
  })
})
