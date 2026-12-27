// Permission rules for the shop kiosk: only mentors set its PIN; anyone
// with the PIN (no sign-in) can list names and clock people in and out,
// and nothing else; wrong PINs lock it.
import { beforeEach, describe, expect, it } from 'vitest'
import { PERMISSION_DENIED, setUpTestDatabase } from './database'

const db = setUpTestDatabase()
const PIN = '409612'
let student: string
let mentor: string
let riley: string
let jordan: string

type Listed = { ok: boolean; error?: string; people?: { id: string; name: string; here_since: string | null }[] }
type Clocked = { ok: boolean; error?: string; direction?: 'in' | 'out' }

const list = async (pin: string) => (await db.as<{ r: Listed }>(null, 'select public.kiosk_list($1) as r', [pin]))[0].r
const tap = async (pin: string, person: string) => (await db.as<{ r: Clocked }>(null, 'select public.kiosk_clock($1, $2) as r', [pin, person]))[0].r
const setPin = (who: string, pin: string) => db.as(who, 'select public.set_kiosk_pin($1)', [pin])

beforeEach(async () => {
  student = await db.member('Riley Park')
  mentor = await db.member('Pat Mentor', 'mentor')
  ;[{ id: riley }] = await db.as<{ id: string }>(mentor, "insert into public.attendance_people (slack_user_id, name) values ('U0RILEY', 'Riley Park') returning id")
  ;[{ id: jordan }] = await db.as<{ id: string }>(mentor, "insert into public.attendance_people (slack_user_id, name) values ('U0JORDAN', 'Jordan Kim') returning id")
  await db.as(mentor, "insert into public.attendance_people (slack_user_id, name, hidden) values ('U0PARENT', 'A Parent', true)")
})

describe('setting the kiosk PIN', () => {
  it('lets only mentors set it, with 4 to 12 digits, and never shows it back', async () => {
    await expect(setPin(student, PIN)).rejects.toThrow(/Only mentors/)
    await expect(setPin(mentor, '123')).rejects.toThrow(/4 to 12 digits/)
    await setPin(mentor, '4096')
    await setPin(mentor, PIN)
    expect(await db.sql('select pin_hash from private.attendance_kiosk')).not.toContainEqual({ pin_hash: PIN })
    await expect(db.as(mentor, 'select * from private.attendance_kiosk')).rejects.toThrow(PERMISSION_DENIED)
    expect((await db.as<{ at: unknown }>(mentor, 'select public.kiosk_pin_set_at() as at'))[0].at).not.toBeNull()
    expect((await db.as<{ at: unknown }>(student, 'select public.kiosk_pin_set_at() as at'))[0].at).toBeNull()
  })
})

describe('the kiosk', () => {
  beforeEach(() => setPin(mentor, PIN))

  it("says to set it up when there's no PIN yet", async () => {
    await db.sql('delete from private.attendance_kiosk')
    expect(await list(PIN)).toMatchObject({ ok: false, error: expect.stringMatching(/isn't set up/) })
  })

  it('lists names, not hidden people, with nothing else, for the right PIN only', async () => {
    expect(await list('000000')).toEqual({ ok: false, error: 'Wrong PIN.' })
    const shown = await list(PIN)
    expect(shown.people).toEqual([
      { id: jordan, name: 'Jordan Kim', here_since: null },
      { id: riley, name: 'Riley Park', here_since: null },
    ])
  })

  it('lists only people active on the Roster, once anyone is', async () => {
    await db.as(mentor, 'insert into public.roster_students (person_id, active) values ($1, true)', [riley])
    expect((await list(PIN)).people?.map((p) => p.name)).toEqual(['Riley Park'])
    expect(await tap(PIN, jordan)).toMatchObject({ ok: false, error: expect.stringMatching(/isn't on the kiosk/) })
  })

  it('clocks someone in, then out, at the time it really is', async () => {
    expect(await tap(PIN, riley)).toMatchObject({ ok: true, direction: 'in' })
    expect((await list(PIN)).people?.find((p) => p.id === riley)?.here_since).not.toBeNull()
    expect(await tap(PIN, riley)).toMatchObject({ ok: true, direction: 'out' })
    expect((await list(PIN)).people?.find((p) => p.id === riley)?.here_since).toBeNull()
    const checks = await db.sql<{ direction: string; source: string; recent: boolean }>(
      "select direction, source, at > now() - interval '1 minute' as recent from public.attendance_checks order by direction",
    )
    expect(checks).toEqual([{ direction: 'in', source: 'kiosk', recent: true }, { direction: 'out', source: 'kiosk', recent: true }])
  })

  it("doesn't clock anyone with a wrong PIN, and locks after 5 wrong ones, even for the right PIN", async () => {
    for (let i = 0; i < 4; i++) expect(await tap('111111', riley)).toEqual({ ok: false, error: 'Wrong PIN.' })
    expect(await list('111111')).toMatchObject({ ok: false, error: expect.stringMatching(/locked for 15 minutes/) })
    expect(await list(PIN)).toMatchObject({ ok: false, error: expect.stringMatching(/Too many wrong PINs/) })
    expect(await db.sql('select count(*)::int as n from public.attendance_checks')).toEqual([{ n: 0 }])
    // Setting the PIN again unlocks it.
    await setPin(mentor, PIN)
    expect((await list(PIN)).ok).toBe(true)
  })

  it('keeps counting wrong PINs when the kiosk refreshes with the right one, until 15 minutes after the last', async () => {
    for (let i = 0; i < 4; i++) await list('111111')
    expect((await list(PIN)).ok).toBe(true)
    await db.sql("update private.attendance_kiosk set last_failed_at = now() - interval '16 minutes' where id")
    for (let i = 0; i < 4; i++) expect(await list('111111')).toMatchObject({ error: 'Wrong PIN.' })
    expect((await list(PIN)).ok).toBe(true)
    expect(await list('111111')).toMatchObject({ error: expect.stringMatching(/locked for 15 minutes/) })
  })

  it("gives someone who isn't signed in nothing but these two", async () => {
    await expect(db.as(null, 'select * from public.attendance_people')).rejects.toThrow(PERMISSION_DENIED)
    await expect(db.as(null, "select public.set_kiosk_pin('999999')")).rejects.toThrow(PERMISSION_DENIED)
  })
})
