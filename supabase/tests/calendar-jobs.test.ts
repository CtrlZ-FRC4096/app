// Permission rules for the Calendar module's jobs
// (supabase/migrations/..._calendar_jobs.sql): everyone on the team sees an
// event's jobs, like "Concessions" or "Setup", and signs up for them, but only
// student leaders, mentors and admins add and remove jobs.
import { beforeEach, describe, expect, it } from 'vitest'
import { PERMISSION_DENIED, setUpTestDatabase } from './database'

const db = setUpTestDatabase()
let student: string
let other: string
let leader: string
let mentor: string

beforeEach(async () => {
  student = await db.member('Riley Park')
  other = await db.member('Casey Brooks')
  leader = await db.member('Drew Leader', 'leader')
  mentor = await db.member('Pat Mentor', 'mentor')
})

const addJob = (by: string, name: string, eventId = 'abc123') =>
  db.as<{ id: string; created_by: string }>(by, 'insert into public.calendar_jobs (event_id, name) values ($1, $2) returning *', [eventId, name])
const removeJob = (by: string, id: string) => db.as<{ id: string }>(by, 'delete from public.calendar_jobs where id = $1 returning id', [id])
const signUpFor = (person: string, jobId: string | null, eventId = 'abc123') =>
  db.as<{ id: string }>(person, 'insert into public.calendar_signups (event_id, job_id) values ($1, $2) returning *', [eventId, jobId])

describe('calendar jobs', () => {
  it('lets student leaders and mentors add jobs, as themselves, but not students', async () => {
    expect(await addJob(leader, 'Concessions')).toMatchObject([{ created_by: leader }])
    expect(await addJob(mentor, 'Setup')).toMatchObject([{ created_by: mentor }])
    await expect(addJob(student, 'Teardown')).rejects.toThrow(PERMISSION_DENIED)
    await expect(db.as(leader, "insert into public.calendar_jobs (event_id, name, created_by) values ('abc123', 'Judging', $1)", [mentor])).rejects.toThrow(PERMISSION_DENIED)
  })

  it('lets everyone on the team see the jobs, but nobody who is signed out or switched off', async () => {
    await addJob(leader, 'Concessions')
    for (const person of [student, other, mentor]) expect(await db.as(person, 'select name from public.calendar_jobs')).toEqual([{ name: 'Concessions' }])
    await expect(db.as(null, 'select * from public.calendar_jobs')).rejects.toThrow(PERMISSION_DENIED)
    await db.switchOff(student)
    expect(await db.as(student, 'select * from public.calendar_jobs')).toEqual([])
  })

  it("lets student leaders and mentors remove jobs, with their sign-ups, but not students, and nobody changes one", async () => {
    const [job] = await addJob(leader, 'Concessions')
    await signUpFor(student, job.id)
    expect(await removeJob(student, job.id)).toEqual([])
    await expect(db.as(mentor, "update public.calendar_jobs set name = 'Snacks' where id = $1", [job.id])).rejects.toThrow(PERMISSION_DENIED)
    expect(await removeJob(mentor, job.id)).toEqual([{ id: job.id }])
    expect(await db.as(student, 'select * from public.calendar_signups')).toEqual([])
  })

  it('refuses a blank or long name, the same name twice on one event, or a bad event id', async () => {
    await addJob(leader, 'Setup')
    await expect(addJob(leader, '  ')).rejects.toThrow('check constraint')
    await expect(addJob(leader, 'x'.repeat(41))).rejects.toThrow('check constraint')
    await expect(addJob(leader, ' setup ')).rejects.toThrow('duplicate key')
    await expect(addJob(leader, 'Setup', '../acl')).rejects.toThrow('check constraint')
    await addJob(leader, 'Setup', 'def456')
  })

  it('lets someone sign up for several jobs at one event, each once, and only for jobs on that event', async () => {
    const [setup] = await addJob(leader, 'Setup')
    const [teardown] = await addJob(leader, 'Teardown')
    const [elsewhere] = await addJob(leader, 'Setup', 'def456')
    await signUpFor(student, setup.id)
    await signUpFor(student, teardown.id)
    await signUpFor(student, null)
    await signUpFor(other, setup.id)
    await expect(signUpFor(student, setup.id)).rejects.toThrow('duplicate key')
    await expect(signUpFor(student, null)).rejects.toThrow('duplicate key')
    await expect(signUpFor(other, elsewhere.id)).rejects.toThrow('foreign key')
  })

  it("doesn't let a student sign someone else up for a job", async () => {
    const [job] = await addJob(leader, 'Concessions')
    await expect(db.as(student, "insert into public.calendar_signups (event_id, job_id, created_by) values ('abc123', $1, $2)", [job.id, other])).rejects.toThrow(PERMISSION_DENIED)
  })

  it("stops sign-ups once a job's spots are full, for everyone, and only leaders change the spots", async () => {
    const [job] = await addJob(leader, 'Concessions (AM)')
    await expect(db.as(student, 'update public.calendar_jobs set spots = 1 where id = $1 returning id', [job.id])).resolves.toEqual([])
    await expect(db.as(mentor, "update public.calendar_jobs set name = 'Snacks' where id = $1", [job.id])).rejects.toThrow(PERMISSION_DENIED)
    expect(await db.as(mentor, 'update public.calendar_jobs set spots = 2 where id = $1 returning spots', [job.id])).toEqual([{ spots: 2 }])
    await signUpFor(student, job.id)
    await signUpFor(other, job.id)
    await expect(signUpFor(leader, job.id)).rejects.toThrow('This role is full')
    // Lowering the spots keeps who's on it; raising them lets more on.
    await db.as(leader, 'update public.calendar_jobs set spots = 1 where id = $1', [job.id])
    expect(await db.as(student, 'select id from public.calendar_signups')).toHaveLength(2)
    await db.as(leader, 'update public.calendar_jobs set spots = 3 where id = $1', [job.id])
    await signUpFor(leader, job.id)
    await expect(db.as(leader, 'update public.calendar_jobs set spots = 0 where id = $1', [job.id])).rejects.toThrow('check constraint')
  })
})
