// Permission rules for the robots saved in the Match simulator.
import { beforeEach, describe, expect, it } from 'vitest'
import { PERMISSION_DENIED, setUpTestDatabase } from './database'

const db = setUpTestDatabase()
let student: string
let other: string
let mentor: string

beforeEach(async () => {
  student = await db.member('Riley Park')
  other = await db.member('Sam Lee')
  mentor = await db.member('Pat Mentor', 'mentor')
})

const save = (person: string | null, design = '{"name":"Lookout"}') =>
  db.as<{ id: string; created_by: string }>(person, 'insert into public.match_sim_robots (name, year, design) values ($1, 2026, $2) returning *', ['Lookout', design])
const remove = (person: string, id: string) => db.as(person, 'delete from public.match_sim_robots where id = $1 returning id', [id])

describe('match simulator robots', () => {
  it('lets a member save a robot as themselves, and everyone on the team see it', async () => {
    const [robot] = await save(student)
    expect(robot.created_by).toBe(student)
    expect(await db.as(other, 'select id from public.match_sim_robots')).toEqual([{ id: robot.id }])
  })

  it("doesn't let anyone save a robot as someone else", async () => {
    await expect(
      db.as(student, "insert into public.match_sim_robots (name, year, design, created_by) values ('X', 2026, '{}', $1)", [other]),
    ).rejects.toThrow(PERMISSION_DENIED)
  })

  it('refuses a design that is huge or not a design', async () => {
    await expect(save(student, JSON.stringify({ notes: 'x'.repeat(60001) }))).rejects.toThrow('check constraint')
    await expect(save(student, '[]')).rejects.toThrow('check constraint')
  })

  it('can be removed by whoever saved it and by mentors, but not by other students', async () => {
    const [first] = await save(student)
    const [second] = await save(student)
    expect(await remove(other, first.id)).toEqual([])
    expect(await remove(student, first.id)).toEqual([{ id: first.id }])
    expect(await remove(mentor, second.id)).toEqual([{ id: second.id }])
  })

  it("can't be edited after saving", async () => {
    const [robot] = await save(student)
    await expect(db.as(student, "update public.match_sim_robots set name = 'New' where id = $1", [robot.id])).rejects.toThrow(PERMISSION_DENIED)
  })

  it("can't be read or saved by someone signed out or switched off", async () => {
    await save(student)
    await expect(db.as(null, 'select * from public.match_sim_robots')).rejects.toThrow(PERMISSION_DENIED)
    await expect(save(null)).rejects.toThrow(PERMISSION_DENIED)
    await db.switchOff(student)
    expect(await db.as(student, 'select * from public.match_sim_robots')).toEqual([])
    await expect(save(student)).rejects.toThrow(PERMISSION_DENIED)
  })
})
