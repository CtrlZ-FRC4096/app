// Switching off people who left the team's Slack (private.sync_slack_access),
// and everything that stops it locking out someone who's still on the team.
import { beforeEach, describe, expect, it } from 'vitest'
import { PERMISSION_DENIED, setUpTestDatabase } from './database'

const db = setUpTestDatabase()
let admin: string
let riley: string

/** Run the nightly check. Slack lists these people: true means their account is deactivated. */
async function check(people: [id: string, left: boolean][]) {
  const users = []
  for (const [id, left] of people) {
    const [{ slack_user_id }] = await db.sql<{ slack_user_id: string }>('select slack_user_id from public.members where id = $1', [id])
    users.push({ slack_user_id, left })
  }
  const [{ r }] = await db.sql<{ r: Record<string, number> }>('select private.sync_slack_access($1) as r', [JSON.stringify(users)])
  return r
}
const isOn = async (id: string) => (await db.sql<{ active: boolean }>('select active from public.members where id = $1', [id]))[0].active
const byHand = (id: string, on: boolean) => db.as(admin, 'update public.members set active = $1 where id = $2', [on, id])
const notices = async (id: string) => (await db.sql<{ title: string }>('select title from public.notifications where member_id = $1 order by title', [id])).map((n) => n.title)

beforeEach(async () => {
  admin = await db.member('Morgan Admin', 'admin')
  riley = await db.member('Riley Park')
})

describe('the nightly check for people who left Slack', () => {
  it('switches off someone whose Slack account is deactivated, and tells only the admins', async () => {
    const mentor = await db.member('Pat Mentor', 'mentor')
    expect(await check([[admin, false], [riley, true], [mentor, false]])).toEqual({ switched_off: 1, back_on: 0, held: 0, admins_kept: 0 })
    expect([await isOn(riley), await isOn(mentor), await isOn(admin)]).toEqual([false, true, true])
    expect(await notices(admin)).toEqual([expect.stringContaining('left Slack')])
    expect(await notices(mentor)).toEqual([])
    expect(await db.as(riley, 'select id from public.example_notes')).toEqual([])
    // The next night there's nothing new to do or say.
    expect(await check([[admin, false], [riley, true]])).toMatchObject({ switched_off: 0 })
    expect(await notices(admin)).toHaveLength(1)
  })

  it("leaves alone anyone missing from Slack's answer, even if it's empty", async () => {
    await check([[admin, false]])
    await check([])
    expect(await isOn(riley)).toBe(true)
  })

  it('switches nobody off when too many seem to leave at once, and asks the admins to look', async () => {
    const more = [riley]
    for (const name of ['A', 'B', 'C']) more.push(await db.member(name))
    const everyone = more.map((id): [string, boolean] => [id, true])
    expect(await check(everyone)).toMatchObject({ switched_off: 0, held: 4 })
    await check(everyone)
    for (const id of more) expect(await isOn(id)).toBe(true)
    expect(await notices(admin)).toEqual([expect.stringContaining('Check who has left')])
    // Three is few enough to believe.
    expect(await check(everyone.slice(1))).toMatchObject({ switched_off: 3, held: 0 })
  })

  it('switches someone back on, with the same role, when their Slack account is active again', async () => {
    await db.sql("update public.members set role = 'leader' where id = $1", [riley])
    await check([[riley, true]])
    expect(await check([[riley, false]])).toMatchObject({ back_on: 1 })
    expect(await db.sql('select role, active from public.members where id = $1', [riley])).toEqual([{ role: 'leader', active: true }])
    // And if they leave again later, they're switched off again.
    expect(await check([[riley, true]])).toMatchObject({ switched_off: 1 })
  })

  it("never undoes what an admin did by hand", async () => {
    // Off by hand, before or after leaving Slack: coming back to Slack doesn't switch them on.
    await byHand(riley, false)
    await check([[riley, false]])
    await check([[riley, true]])
    await check([[riley, false]])
    expect(await isOn(riley)).toBe(false)
    // Switched back on by hand while still out of Slack: they stay on.
    await byHand(riley, true)
    await check([[riley, true]])
    await byHand(riley, true)
    await check([[riley, true]])
    expect(await isOn(riley)).toBe(true)
    // Then off by hand: a return to Slack doesn't undo that either.
    await byHand(riley, false)
    await check([[riley, false]])
    expect(await isOn(riley)).toBe(false)
  })

  it('never switches off the last admin, and still deals with everyone else', async () => {
    const second = await db.member('Second Admin', 'admin')
    expect(await check([[admin, true], [second, true], [riley, true]])).toEqual({ switched_off: 2, back_on: 0, held: 0, admins_kept: 1 })
    expect([await isOn(admin), await isOn(second), await isOn(riley)].filter(Boolean)).toHaveLength(1)
    expect(await isOn(riley)).toBe(false)
  })

  it("can't be run from the app, even by an admin", async () => {
    await expect(db.as(admin, "select private.sync_slack_access('[]')")).rejects.toThrow(PERMISSION_DENIED)
    await expect(db.as(admin, 'select * from private.slack_left')).rejects.toThrow(PERMISSION_DENIED)
  })
})
