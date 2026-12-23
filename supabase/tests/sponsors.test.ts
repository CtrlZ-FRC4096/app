// Permission rules for the Fundraising module's sponsors table: student
// leaders, mentors and admins only, the same as grants.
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

const add = (person: string, name = 'Example Machine Shop', link = '') =>
  db.as<{ id: string; created_by: string; current: boolean }>(person, 'insert into public.sponsors (name, link) values ($1, $2) returning *', [name, link])

describe('sponsors', () => {
  it('lets a student leader see, add, change and delete sponsors, signed with their own id', async () => {
    const [mine] = await add(leader)
    expect(mine).toMatchObject({ created_by: leader, current: true })
    const [theirs] = await add(mentor)
    expect(await db.as(leader, 'select id from public.sponsors')).toHaveLength(2)
    expect(await db.as(leader, 'update public.sponsors set current = false where id = $1 returning current', [theirs.id])).toEqual([{ current: false }])
    expect(await db.as(leader, 'delete from public.sponsors where id = $1 returning id', [theirs.id])).toEqual([{ id: theirs.id }])
  })

  it('lets a mentor change and delete any sponsor', async () => {
    const [sponsor] = await add(leader)
    expect(await db.as(mentor, "update public.sponsors set gives = '$500' where id = $1 returning gives", [sponsor.id])).toEqual([{ gives: '$500' }])
    expect(await db.as(mentor, 'delete from public.sponsors where id = $1 returning id', [sponsor.id])).toEqual([{ id: sponsor.id }])
  })

  it("can't be seen, added, changed or deleted by students", async () => {
    const [sponsor] = await add(mentor)
    expect(await db.as(student, 'select * from public.sponsors')).toEqual([])
    await expect(add(student)).rejects.toThrow(PERMISSION_DENIED)
    expect(await db.as(student, 'update public.sponsors set current = false where id = $1 returning id', [sponsor.id])).toEqual([])
    expect(await db.as(student, 'delete from public.sponsors where id = $1 returning id', [sponsor.id])).toEqual([])
  })

  it("won't let anyone sign a sponsor as someone else", async () => {
    await expect(db.as(leader, "insert into public.sponsors (name, created_by) values ('Sponsor', $1)", [mentor])).rejects.toThrow(PERMISSION_DENIED)
  })

  it("can't be read by someone who isn't signed in, or whose access is off", async () => {
    await add(mentor)
    await expect(db.as(null, 'select * from public.sponsors')).rejects.toThrow(PERMISSION_DENIED)
    await db.switchOff(mentor)
    expect(await db.as(mentor, 'select * from public.sponsors')).toEqual([])
  })

  it('refuses a missing name and a link that is not a web address', async () => {
    await expect(add(mentor, '')).rejects.toThrow('check constraint')
    await expect(add(mentor, 'Sponsor', 'javascript:alert(1)')).rejects.toThrow('check constraint')
  })
})
