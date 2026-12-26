// Permission rules for the print board (printing_jobs): everyone on the team
// reads, adds and moves jobs along; leaders and mentors delete any job, and
// everyone else only their own. The database fills in who and when.
import { beforeEach, describe, expect, it } from 'vitest'
import { PERMISSION_DENIED, setUpTestDatabase } from './database'

const db = setUpTestDatabase()
let student: string
let other: string
let leader: string
let mentor: string
let partId: string

type Job = { id: string; status: string; status_by: string; created_by: string; printed: number; failed: number }

const addJob = (person: string | null, quantity = 2) =>
  db.as<Job>(person, "insert into public.printing_jobs (part_id, quantity, filament) values ($1, $2, 'PETG, black') returning *", [partId, quantity])

beforeEach(async () => {
  student = await db.member('Riley Park')
  other = await db.member('Casey Helper')
  leader = await db.member('Lee Leader', 'leader')
  mentor = await db.member('Pat Mentor', 'mentor')
  const [{ id: robotId }] = await db.as<{ id: string }>(mentor, "insert into public.bom_robots (name) values ('Test robot') returning id")
  const [{ id: systemId }] = await db.as<{ id: string }>(
    mentor, "insert into public.bom_systems (robot_id, name, code) values ($1, 'Intake', 'INT') returning id", [robotId],
  )
  ;[{ id: partId }] = await db.as<{ id: string }>(
    mentor, "insert into public.bom_parts (system_id, part_number, name, kind, material, quantity) values ($1, '4096-26-INT-001', 'Spacer', 'made', 'PETG', 4) returning id", [systemId],
  )
})

describe('print jobs', () => {
  it('can be added by a student, signed with their id, ready to print, and read by the rest of the team', async () => {
    const [job] = await addJob(student)
    expect(job).toMatchObject({ created_by: student, status_by: student, status: 'ready', printed: 0, failed: 0 })
    expect(await db.as(other, 'select id from public.printing_jobs')).toEqual([{ id: job.id }])
  })

  it('can be moved along by any student, recording who', async () => {
    const [job] = await addJob(student)
    const [started] = await db.as<Job>(other, "update public.printing_jobs set status = 'printing' where id = $1 returning *", [job.id])
    expect(started).toMatchObject({ status: 'printing', status_by: other })
    // Changing the filament isn't a status change.
    const [changed] = await db.as<Job>(student, "update public.printing_jobs set filament = 'PLA' where id = $1 returning *", [job.id])
    expect(changed.status_by).toBe(other)
  })

  it("can't have who did it, or which part it is, faked or changed", async () => {
    const [job] = await addJob(student)
    await expect(
      db.as(student, "insert into public.printing_jobs (part_id, quantity, filament, created_by) values ($1, 1, 'PLA', $2)", [partId, mentor]),
    ).rejects.toThrow(PERMISSION_DENIED)
    await expect(db.as(student, 'update public.printing_jobs set status_by = $1 where id = $2', [mentor, job.id])).rejects.toThrow(PERMISSION_DENIED)
    await expect(db.as(mentor, 'update public.printing_jobs set part_id = part_id')).rejects.toThrow(PERMISSION_DENIED)
  })

  it('can be deleted by whoever added them, a student leader or a mentor, but not another student', async () => {
    for (const person of [student, leader, mentor]) {
      const [job] = await addJob(student)
      expect(await db.as(other, 'delete from public.printing_jobs where id = $1 returning id', [job.id])).toEqual([])
      expect(await db.as(person, 'delete from public.printing_jobs where id = $1 returning id', [job.id])).toEqual([{ id: job.id }])
    }
  })

  it('are printed when every one is made, and only then', async () => {
    const [job] = await addJob(student)
    const set = (changes: string) => db.as<Job>(student, `update public.printing_jobs set ${changes} where id = $1 returning *`, [job.id])
    for (const changes of ["status = 'printed', printed = 1", 'printed = 2', 'printed = 3', "status = 'done'", "filament = ' '"]) {
      await expect(set(changes), changes).rejects.toThrow('check constraint')
    }
    expect((await set("status = 'printed', printed = 2"))[0]).toMatchObject({ status: 'printed' })
    await expect(addJob(student, 0)).rejects.toThrow('check constraint')
  })

  it("can't be read or changed by someone who isn't signed in, or whose access is off", async () => {
    const [job] = await addJob(student)
    await expect(db.as(null, 'select * from public.printing_jobs')).rejects.toThrow(PERMISSION_DENIED)
    await db.switchOff(student)
    expect(await db.as(student, 'select * from public.printing_jobs')).toEqual([])
    expect(await db.as(student, "update public.printing_jobs set filament = 'PLA' where id = $1 returning id", [job.id])).toEqual([])
    expect(await db.as(student, 'delete from public.printing_jobs where id = $1 returning id', [job.id])).toEqual([])
    await expect(addJob(student)).rejects.toThrow(PERMISSION_DENIED)
  })
})
