// Permission rules for scouting assignments (#285): every member reads them;
// the strategy team (strategy members, student leaders, mentors and admins)
// adds, changes and removes them.
import { beforeEach, describe, expect, it } from 'vitest'
import { PERMISSION_DENIED, setUpTestDatabase } from './database'

const db = setUpTestDatabase()
let student: string
let strategist: string
let leader: string
let mentor: string

beforeEach(async () => {
  student = await db.member('Riley Park')
  strategist = await db.member('Alex Rivera')
  leader = await db.member('Casey Lee', 'leader')
  mentor = await db.member('Pat Mentor', 'mentor')
  await db.strategy(strategist)
})

/** Assign `scout` to Red 1 in match `match` at 2026test, the way the app does. */
const assign = (person: string, scout: string, match = 1, position = 'Red 1') =>
  db.as<{ id: string; member_id: string; created_by: string }>(
    person,
    "insert into public.scouting_assignments (event_key, match_number, position, member_id) values ('2026test', $1, $2, $3) returning *",
    [match, position, scout],
  )

describe('scouting assignments', () => {
  it('lets the strategy team, student leaders and mentors assign, change and remove scouts, signed as themselves', async () => {
    for (const [i, person] of [strategist, leader, mentor].entries()) {
      const [row] = await assign(person, student, i + 1)
      expect(row).toMatchObject({ member_id: student, created_by: person })
      expect(await db.as(person, 'update public.scouting_assignments set member_id = $2 where id = $1 returning member_id', [row.id, person])).toEqual([{ member_id: person }])
      expect(await db.as(person, 'delete from public.scouting_assignments where id = $1 returning id', [row.id])).toEqual([{ id: row.id }])
    }
  })

  it("doesn't let a scout off the strategy team assign, change or remove anyone, even themselves, but lets them read every assignment", async () => {
    await expect(assign(student, student)).rejects.toThrow(PERMISSION_DENIED)
    const [row] = await assign(mentor, strategist)
    expect(await db.as(student, 'update public.scouting_assignments set member_id = $2 where id = $1 returning id', [row.id, student])).toEqual([])
    expect(await db.as(student, 'delete from public.scouting_assignments where id = $1 returning id', [row.id])).toEqual([])
    expect(await db.as(student, 'select member_id from public.scouting_assignments')).toEqual([{ member_id: strategist }])
  })

  it('allows one scout per position per match, only real positions, and only the scout can change', async () => {
    const [row] = await assign(mentor, student)
    await expect(assign(mentor, leader)).rejects.toThrow('duplicate key')
    await expect(assign(mentor, leader, 1, 'Green 1')).rejects.toThrow('check constraint')
    await expect(db.as(mentor, 'update public.scouting_assignments set match_number = 2 where id = $1', [row.id])).rejects.toThrow(PERMISSION_DENIED)
  })

  it("can't be read or changed by someone signed out or whose access is off", async () => {
    await assign(mentor, student)
    await expect(db.as(null, 'select * from public.scouting_assignments')).rejects.toThrow(PERMISSION_DENIED)
    await db.switchOff(strategist)
    expect(await db.as(strategist, 'select id from public.scouting_assignments')).toEqual([])
    await expect(assign(strategist, strategist, 2)).rejects.toThrow(PERMISSION_DENIED)
  })
})
