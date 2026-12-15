// Permission rules for clocking in and out from the app: anyone adds their
// own check-ins and check-outs, at the database's time, and nobody else's;
// mentors clock out anyone.
import { beforeEach, describe, expect, it } from 'vitest'
import { setUpTestDatabase } from './database'

const db = setUpTestDatabase()
let student: string
let mentor: string
let slack: string
let mine: string
let theirs: string

const clock = (who: string, person: string, direction: 'in' | 'out', at = '2020-01-01T00:00:00Z', source = 'app') =>
  db.as<{ id: string; at: Date | string }>(
    who,
    'insert into public.attendance_checks (person_id, direction, at, source) values ($1, $2, $3, $4) returning id, at',
    [person, direction, at, source],
  )

beforeEach(async () => {
  student = await db.member('Riley Park')
  mentor = await db.member('Pat Mentor', 'mentor')
  ;[{ slack_user_id: slack }] = await db.sql<{ slack_user_id: string }>('select slack_user_id from public.members where id = $1', [student])
  ;[{ id: mine }] = await db.as<{ id: string }>(mentor, 'insert into public.attendance_people (slack_user_id, name) values ($1, $2) returning id', [slack, 'Riley Park'])
  ;[{ id: theirs }] = await db.as<{ id: string }>(mentor, "insert into public.attendance_people (slack_user_id, name) values ('U0JORDAN', 'Jordan Kim') returning id")
})

describe('clocking in from the app', () => {
  it('lets people clock themselves in and out, at the time it really is', async () => {
    const [check] = await clock(student, mine, 'in')
    await clock(student, mine, 'out')
    // The phone said 2020; the database used now.
    expect(Math.abs(new Date(check.at).getTime() - Date.now())).toBeLessThan(60_000)
    expect(await db.as(student, 'select direction from public.attendance_checks order by direction')).toEqual([{ direction: 'in' }, { direction: 'out' }])
  })

  it("doesn't let people clock in someone else, add hours by hand, or change or remove a check-in", async () => {
    await expect(clock(student, theirs, 'in')).rejects.toThrow(/row-level security/)
    await expect(clock(student, mine, 'in', '2026-01-14T00:00:00Z', 'manual')).rejects.toThrow(/row-level security/)
    await expect(
      db.as(student, "insert into public.attendance_checks (person_id, direction, at, source, ignored) values ($1, 'in', now(), 'app', true)", [mine]),
    ).rejects.toThrow(/row-level security/)
    const [check] = await clock(student, mine, 'in')
    expect(await db.as(student, "update public.attendance_checks set at = '2020-01-01' where id = $1 returning id", [check.id])).toEqual([])
    expect(await db.as(student, 'delete from public.attendance_checks where id = $1 returning id', [check.id])).toEqual([])
  })

  it('lets someone with no attendance yet add their own row, but nobody else', async () => {
    await db.sql('delete from public.attendance_people where id = $1', [mine])
    await expect(db.as(student, "insert into public.attendance_people (slack_user_id, name) values ('U0SOMEONE', 'Someone')")).rejects.toThrow(/row-level security/)
    await expect(db.as(student, 'insert into public.attendance_people (slack_user_id, name, hidden) values ($1, $2, true)', [slack, 'Riley Park'])).rejects.toThrow(
      /row-level security/,
    )
    const [row] = await db.as<{ id: string }>(student, 'insert into public.attendance_people (slack_user_id, name) values ($1, $2) returning id', [slack, 'Riley Park'])
    await clock(student, row.id, 'in')
  })

  it("can't be done by someone whose access is switched off", async () => {
    await db.switchOff(student)
    await expect(clock(student, mine, 'in')).rejects.toThrow(/row-level security/)
  })

  it('lets mentors clock out everyone at once', async () => {
    await clock(student, mine, 'in')
    await db.as(mentor, "insert into public.attendance_checks (person_id, direction, at, source) values ($1, 'in', now(), 'manual')", [theirs])
    await db.as(mentor, "insert into public.attendance_checks (person_id, direction, at, source) values ($1, 'out', now(), 'app'), ($2, 'out', now(), 'app')", [mine, theirs])
    expect(await db.sql("select count(*)::int as n from public.attendance_checks where direction = 'out'")).toEqual([{ n: 2 }])
  })
})
