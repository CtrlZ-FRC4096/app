// Tests for data.ts. The database rules behind these are tested in
// supabase/tests/members.test.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { membersTable } from '../../core/members'
import { DEMO_PEOPLE, setDemoRole } from '../../core/demo'
import { changeRole, search, setAccess, SORTS, sortMembers } from './data'

const person = (id: string) => membersTable.rows().find((m) => m.id === id)!

beforeEach(() => {
  membersTable.reset()
  setDemoRole('admin')
})

describe('sortMembers', () => {
  it('sorts by name, or by when people joined, with ties by name', () => {
    const member = (name: string, created_at: string) => ({ ...membersTable.rows()[0], id: name, name, created_at })
    const people = [member('Cal', '2026-10-26T12:00:00Z'), member('Bo', '2026-11-16T12:00:00Z'), member('Abe', '2026-10-26T12:00:00Z')]
    expect(SORTS.map((sort) => sortMembers(people, sort).map((m) => m.name))).toEqual([['Abe', 'Bo', 'Cal'], ['Bo', 'Abe', 'Cal'], ['Abe', 'Cal', 'Bo']])
  })
})

describe('changeRole', () => {
  it('lets an admin make a student a mentor', async () => {
    const result = await changeRole(person(DEMO_PEOPLE.jordan), 'mentor')
    expect(result.ok).toBe(true)
    expect(person(DEMO_PEOPLE.jordan).role).toBe('mentor')
  })

  it('lets an admin make a student a student leader', async () => {
    const result = await changeRole(person(DEMO_PEOPLE.jordan), 'leader')
    expect(result.ok).toBe(true)
    expect(person(DEMO_PEOPLE.jordan).role).toBe('leader')
  })

  it("doesn't let a student leader change roles", async () => {
    setDemoRole('leader')
    expect(await changeRole(person(DEMO_PEOPLE.jordan), 'leader')).toEqual({ ok: false, error: 'Only admins can change roles and access.' })
    expect(person(DEMO_PEOPLE.jordan).role).toBe('student')
  })

  it("doesn't let a mentor change roles", async () => {
    setDemoRole('mentor')
    expect(await changeRole(person(DEMO_PEOPLE.jordan), 'mentor')).toEqual({ ok: false, error: 'Only admins can change roles and access.' })
    expect(person(DEMO_PEOPLE.jordan).role).toBe('student')
  })

  it("doesn't let an admin change their own role", async () => {
    const result = await changeRole(person(DEMO_PEOPLE.morgan), 'student')
    expect(result.ok).toBe(false)
    expect(person(DEMO_PEOPLE.morgan).role).toBe('admin')
  })
})

describe('setAccess', () => {
  it('switches access off and back on', async () => {
    await setAccess(person(DEMO_PEOPLE.jordan), false)
    expect(person(DEMO_PEOPLE.jordan).active).toBe(false)
    await setAccess(person(DEMO_PEOPLE.jordan), true)
    expect(person(DEMO_PEOPLE.jordan).active).toBe(true)
  })
})

describe('search', () => {
  it('finds people by any part of their name, ignoring capitals', () => {
    expect(search(membersTable.rows(), 'CHEN').map((m) => m.name)).toEqual(['Pat Chen'])
    expect(search(membersTable.rows(), '  ')).toHaveLength(membersTable.rows().length)
  })
})

describe('checkServerFunctions', () => {
  type Answers = Record<string, { ok: true; value: unknown } | { ok: false; error: string }>
  async function withAnswers(answers: Answers) {
    vi.resetModules()
    vi.doMock('../../core/functions', () => ({ callFunction: vi.fn(async (name: string) => answers[name]) }))
    const { checkServerFunctions } = await import('./data')
    return checkServerFunctions()
  }
  afterEach(() => {
    vi.doUnmock('../../core/functions')
    vi.resetModules()
  })

  it('says when the functions aren\'t deployed', async () => {
    expect(await withAnswers({ hello: { ok: false, error: "The hello server function isn't set up yet." } })).toEqual([
      { name: 'Server functions', ok: false, text: "The hello server function isn't set up yet." },
    ])
  })

  it('says which keys are missing, without calling those functions', async () => {
    const checks = await withAnswers({ hello: { ok: true, value: { message: 'Hi Pat', role: 'admin', secrets: { TBA_KEY: false, ONSHAPE_ACCESS_KEY: true } } } })
    expect(checks.map((c) => [c.name, c.ok])).toEqual([
      ['Server functions', true], ['The Blue Alliance', false], ['Onshape', false], ['Slack', false], ['Google Calendar', false], ['Phone notifications', false], ['Nexus', false], ['Attendance poll', false],
    ])
    expect(checks[1].text).toMatch(/TBA_KEY/)
    expect(checks[2].text).toBe('No ONSHAPE_SECRET_KEY secret yet. Add it in Supabase: see "Server functions" in supabase/README.md.')
    expect(checks[3].text).toBe('No SLACK_BOT_TOKEN secret yet. Add it in Supabase: see "Server functions" in supabase/README.md.')
    expect(checks[4].text).toBe('No GOOGLE_SERVICE_ACCOUNT_KEY and GOOGLE_CALENDAR_ID secrets yet. Add them in Supabase: see "Server functions" in supabase/README.md.')
    expect(checks[5].text).toBe('No VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY secrets yet. Add them in Supabase: see "Server functions" in supabase/README.md.')
    expect(checks[6].text).toBe('No NEXUS_KEY secret yet. Add it in Supabase: see "Server functions" in supabase/README.md.')
  })

  it("says the Nexus key is set, since there's nothing harmless to ask Nexus", async () => {
    const checks = await withAnswers({ hello: { ok: true, value: { message: 'Hi Pat', role: 'admin', secrets: { NEXUS_KEY: true } } } })
    expect(checks.find((c) => c.name === 'Nexus')).toEqual({ name: 'Nexus', ok: true, text: 'The key is set. The Scouting overview shows live status at events that use Nexus.' })
  })

  it('has Slack send you a test message, and asks Google which calendar it is', async () => {
    const secrets = { SLACK_BOT_TOKEN: true, GOOGLE_SERVICE_ACCOUNT_KEY: true, GOOGLE_CALENDAR_ID: true }
    const hello = { ok: true as const, value: { message: 'Hi Pat', role: 'admin', secrets } }
    const calendar = (canAdd: boolean) => ({ ok: true as const, value: { name: 'Ctrl-Z', canAdd, serviceAccount: 'app@x.iam.gserviceaccount.com' } })
    const working = await withAnswers({ hello, slack: { ok: true, value: { bot: 'ctrl-z_team_app' } }, calendar: calendar(true) })
    expect(working.slice(3, 5)).toEqual([
      { name: 'Slack', ok: true, text: 'Working: the bot (ctrl-z_team_app) sent you a test message in Slack.' },
      { name: 'Google Calendar', ok: true, text: 'Working: the app can see and add events in "Ctrl-Z".' },
    ])
    const readOnly = await withAnswers({ hello, slack: { ok: false, error: 'The Slack app needs the chat:write permission.' }, calendar: calendar(false) })
    expect(readOnly[3]).toEqual({ name: 'Slack', ok: false, text: 'The Slack app needs the chat:write permission.' })
    expect(readOnly[4]).toMatchObject({ ok: false, text: expect.stringMatching(/share it with app@x\.iam\.gserviceaccount\.com and pick "Make changes to events"/) })
  })

  it('asks Onshape whether the keys work when both are set', async () => {
    const hello = { ok: true as const, value: { message: 'Hi Pat', role: 'admin', secrets: { TBA_KEY: true, ONSHAPE_ACCESS_KEY: true, ONSHAPE_SECRET_KEY: true } } }
    const working = await withAnswers({ hello, tba: { ok: true, value: { nickname: 'Ctrl-Z' } }, onshape: { ok: true, value: { ok: true } } })
    expect(working[2]).toEqual({ name: 'Onshape', ok: true, text: 'Working: Onshape accepted the keys. Import a system from the BOM page.' })
    const turnedDown = await withAnswers({ hello, tba: { ok: true, value: { nickname: 'Ctrl-Z' } }, onshape: { ok: false, error: 'Onshape turned down the keys.' } })
    expect(turnedDown[2]).toEqual({ name: 'Onshape', ok: false, text: 'Onshape turned down the keys.' })
  })

  it('asks the push function for its key when both keys are set', async () => {
    const hello = { ok: true as const, value: { message: 'Hi Pat', role: 'admin', secrets: { VAPID_PUBLIC_KEY: true, VAPID_PRIVATE_KEY: true } } }
    const working = await withAnswers({ hello, push: { ok: true, value: { key: 'BAAA' } } })
    expect(working[5]).toMatchObject({ name: 'Phone notifications', ok: true, text: expect.stringMatching(/^Working: the keys are set/) })
    const broken = await withAnswers({ hello, push: { ok: false, error: "The push server function isn't set up yet." } })
    expect(broken[5]).toEqual({ name: 'Phone notifications', ok: false, text: "The push server function isn't set up yet." })
  })

  it('asks The Blue Alliance for team 4096 when the key is set', async () => {
    const checks = await withAnswers({
      hello: { ok: true, value: { message: 'Hi Pat', role: 'admin', secrets: { TBA_KEY: true } } },
      tba: { ok: true, value: { nickname: 'Ctrl-Z' } },
    })
    expect(checks[1]).toEqual({ name: 'The Blue Alliance', ok: true, text: 'Working: it says team 4096 is Ctrl-Z.' })
  })
})
