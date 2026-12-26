// Purchasing's "Items to order" notification: who is told when there's
// something to order, for which changes, and that it goes to phones.
import { beforeEach, describe, expect, it } from 'vitest'
import { purchasing } from '../../src/modules/purchasing'
import { setUpTestDatabase } from './database'

const db = setUpTestDatabase()
let student: string
let buyer: string
let mentor: string

beforeEach(async () => {
  student = await db.member('Riley Park')
  buyer = await db.member('Casey Lee')
  mentor = await db.member('Pat Mentor', 'mentor')
  await db.as(mentor, 'insert into public.purchasing_buyers (member_id) values ($1)', [buyer])
})

/** Someone asks for 2 belts. Returns the item's id. */
const ask = async (person: string, status = 'order', name = 'Belt') =>
  (await db.as<{ id: string }>(person, "insert into public.purchase_items (name, vendor, type, quantity, status) values ($1, 'McMaster', 'Drive Base', 2, $2) returning id", [name, status]))[0].id

const setStatus = (person: string, id: string, status: string) =>
  db.as(person, 'update public.purchase_items set status = $2 where id = $1', [id, status])

const choose = (person: string, key: string, enabled: boolean) =>
  db.as(person, 'insert into public.notification_settings (key, enabled) values ($1, $2)', [key, enabled])

const sent = () =>
  db.sql<{ member_id: string; title: string; body: string; url: string }>("select member_id, title, body, url from public.notifications where topic = 'purchasing.to_order' order by created_at")

describe('items to order', () => {
  it('tell the purchasers, and nobody else, what to order and who asked, and open the item', async () => {
    const id = await ask(student)
    expect(await sent()).toEqual([{ member_id: buyer, title: 'To order: Belt', body: '2 from McMaster · Riley Park', url: `./#/purchasing/item/${id}` }])
  })

  it('are sent when an item is added ready to order or its priority is raised, and not for any other change', async () => {
    const cases: [string, string | null, string | null][] = [
      ['order', null, 'To order: Belt'],
      ['order_high', null, 'High priority to order: Belt'],
      ['wait', null, null],
      ['order_low', null, null],
      ['wait', 'order', 'To order: Belt'],
      ['order_low', 'order_high', 'High priority to order: Belt'],
      ['order', 'order_high', 'High priority to order: Belt'],
      ['wait', 'order_low', null],
      ['order_high', 'order', null],
      ['order', 'order', null],
      ['order', 'placed', null],
      ['placed', 'order', null],
    ]
    for (const [from, to, title] of cases) {
      const id = await ask(mentor, from)
      if (to) {
        await db.sql('delete from public.notifications')
        await setStatus(mentor, id, to)
      }
      expect((await sent()).map((n) => n.title), `${from} to ${to}`).toEqual(title ? [title] : [])
      await db.sql('delete from public.notifications')
    }
  })

  it("aren't sent to a purchaser who added it, whose access is off, or who switched them off", async () => {
    await ask(buyer)
    expect(await sent()).toEqual([])
    await choose(buyer, 'purchasing.to_order', false)
    await ask(student)
    expect(await sent()).toEqual([])
    await db.sql("update public.notification_settings set enabled = true")
    await db.switchOff(buyer)
    await ask(student)
    expect(await sent()).toEqual([])
  })

  it('go to a mentor only once they switch them on, as the Notifications page says', async () => {
    const defaults = (purchasing.notifications ?? []).filter((k) => k.key.startsWith('purchasing.to_order')).map((k) => [k.key, k.on, k.roles])
    expect(defaults).toEqual([
      ['purchasing.to_order', true, ['student', 'leader']],
      ['purchasing.to_order_mentors', false, ['mentor', 'admin']],
    ])
    await choose(mentor, 'purchasing.to_order_mentors', true)
    await ask(student)
    expect((await sent()).map((n) => n.member_id).sort()).toEqual([buyer, mentor].sort())
  })

  it('still save an item with the longest name, cutting the title short', async () => {
    await ask(student, 'order', 'x'.repeat(200))
    expect((await sent())[0].title).toHaveLength(100)
  })

  it('go to phones too', async () => {
    await db.sql("insert into private.settings (key, value) values ('purchase_push_function_url', 'https://project.supabase.co/functions/v1/push-notification')")
    await db.sql("insert into vault.decrypted_secrets (name, decrypted_secret) values ('purchase_push_webhook_secret', 'test-secret')")
    await ask(student)
    const [{ id }] = await db.sql<{ id: string }>('select id from public.notifications')
    expect(await db.sql('select body from net.http_requests')).toEqual([{ body: { id } }])
  })
})
