// Tests for data.ts. They run in demo mode, as a mentor, and each test
// starts from the example grants. Who can do what is the database's job:
// supabase/tests/grants.test.ts.
import { beforeEach, describe, expect, it } from 'vitest'
import {
  addGrant,
  addSponsor,
  addSponsorFromGrant,
  checkSponsor,
  editSponsor,
  checkGrant,
  dayFrom,
  deadlineText,
  editGrant,
  grantsTable,
  importGrants,
  importedText,
  isAlreadySponsor,
  isDueWithin,
  readClaudeList,
  readStatus,
  sameGrant,
  setSponsorCurrent,
  setStatus,
  sponsorFromGrant,
  sponsorOrder,
  sponsorsTable,
  splitGrants,
  tidy,
  type Grant,
  type GrantFields,
  type SponsorFields,
} from './data'

beforeEach(() => {
  grantsTable.reset()
  sponsorsTable.reset()
})

const fields = (more: Partial<GrantFields> = {}): GrantFields => ({ title: 'Tools Grant', funder: 'Made-up Fund', amount: '', deadline: '', link: '', doc_link: '', notes: '', checked_on: '', ...more })

describe('checkGrant', () => {
  it('needs a name and a funder, a web link, and real dates', () => {
    const cases: [Partial<GrantFields>, string | null][] = [
      [{}, null],
      [{ title: '  ' }, 'name'],
      [{ funder: '' }, 'gives the money'],
      [{ link: 'example.org' }, 'https://'],
      [{ link: 'https://example.org/grant' }, null],
      [{ doc_link: 'docs.google.com/document/d/abc' }, 'application doc'],
      [{ doc_link: 'https://example.com/docs/our-application' }, null],
      [{ deadline: '2027-02-30' }, 'deadline'],
      [{ deadline: '2027-02-15' }, null],
      [{ checked_on: 'yesterday' }, 'checked'],
      [{ notes: 'x'.repeat(2001) }, 'notes'],
    ]
    for (const [change, expected] of cases) {
      const problem = checkGrant(tidy(fields(change)))
      if (expected === null) expect(problem).toBeNull()
      else expect(problem).toContain(expected)
    }
  })
})

describe('deadlineText and isDueWithin', () => {
  it('say when a deadline is and whether it is close', () => {
    const day = '2026-12-03'
    expect(deadlineText(null, day)).toBe('No deadline')
    expect(deadlineText(day, day)).toBe('Due today')
    expect(deadlineText('2026-12-20', day)).toBe('Due Dec 20')
    expect(deadlineText('2027-01-05', day)).toBe('Due Jan 5, 2027')
    expect(deadlineText('2026-11-30', day)).toBe('Closed Nov 30')
    const open = { status: 'looking' as const, deadline: '2026-12-10' }
    expect(isDueWithin(open, 14, day)).toBe(true)
    expect(isDueWithin(open, 3, day)).toBe(false)
    expect(isDueWithin({ ...open, status: 'applied' }, 14, day)).toBe(false)
    expect(isDueWithin({ ...open, deadline: '2026-12-01' }, 14, day)).toBe(false)
    expect(isDueWithin({ ...open, deadline: null }, 14, day)).toBe(false)
  })
})

describe('splitGrants', () => {
  it('puts grants being worked on in Active, and the rest in Ideas', () => {
    const grants = (['new', 'looking', 'applied', 'won', 'rejected', 'skipped'] as const).map((status) => ({ status }))
    const statuses = (list: { status: string }[]) => list.map((g) => g.status)
    const cases = [
      ['new', ['looking', 'applied'], ['new']],
      ['all', ['looking', 'applied'], ['new', 'won', 'rejected', 'skipped']],
    ] as const
    for (const [shown, active, ideas] of cases) {
      const split = splitGrants(grants, shown)
      expect(statuses(split.active), `Active, showing ${shown}`).toEqual(active)
      expect(statuses(split.ideas), `Ideas, showing ${shown}`).toEqual(ideas)
    }
  })
})

describe('addGrant and editGrant', () => {
  it('adds a grant as New, followed up by whoever added it, and edits it', async () => {
    const added = await addGrant(fields({ title: '  Tools Grant  ', deadline: dayFrom('2026-12-03', 30) }))
    expect(added.ok && added.value).toMatchObject({ title: 'Tools Grant', status: 'new', deadline: '2027-01-02' })
    if (!added.ok) return
    expect(added.value.owner).not.toBeNull()
    const edited = await editGrant(added.value.id, fields({ amount: '$500', deadline: '' }))
    expect(edited.ok && edited.value).toMatchObject({ amount: '$500', deadline: null })
    expect((await addGrant(fields({ funder: '' }))).ok).toBe(false)
  })

  it('changes the status', async () => {
    const [first] = grantsTable.rows()
    expect((await setStatus(first.id, 'won')).ok).toBe(true)
    expect(grantsTable.rows().find((g) => g.id === first.id)?.status).toBe('won')
  })
})

describe('sameGrant', () => {
  it('matches the same page or the same funder and name', () => {
    const a = { title: 'Youth STEM Grant', funder: 'Example Foundation', link: 'https://www.example.org/grant/' }
    expect(sameGrant(a, { title: 'Other', funder: 'Other', link: 'http://example.org/grant' })).toBe(true)
    expect(sameGrant(a, { title: 'youth stem grant!', funder: 'EXAMPLE foundation', link: '' })).toBe(true)
    expect(sameGrant(a, { title: 'Youth STEM Grant', funder: 'Another Foundation', link: '' })).toBe(false)
  })
})

describe('readClaudeList', () => {
  it('reads the list from inside a code block, and says which ones are wrong', () => {
    const pasted = 'Here you go:\n```json\n[{"title": "A", "funder": "F", "deadline": "2027-03-01", "amount": null}, {"title": "", "funder": "F"}]\n```\nGood luck!'
    const read = readClaudeList(pasted)
    expect(read.ok).toBe(true)
    if (!read.ok) return
    expect(read.value.grants).toEqual([{ ...fields({ title: 'A', funder: 'F', deadline: '2027-03-01', amount: '', checked_on: null }), status: 'new' }])
    expect(read.value.problems).toEqual([expect.stringContaining('Number 2')])
  })

  it("says what to do when it isn't a list", () => {
    for (const pasted of ['no list here', '[{"title": "A",']) {
      const read = readClaudeList(pasted)
      expect(read.ok || read.error).toMatch(/Paste|Copy/)
    }
  })
})

describe('readStatus', () => {
  it('reads a status by the name the page shows or the stored one, in any case, and New when there is none', () => {
    const cases = [
      ['', 'new'],
      ['  ', 'new'],
      ['Applied', 'applied'],
      ['won', 'won'],
      ['Not chosen', 'rejected'],
      ['REJECTED', 'rejected'],
      ['looking into it', 'looking'],
      ['Submitted', null],
    ] as const
    for (const [pasted, status] of cases) expect(readStatus(pasted), pasted).toBe(status)
  })
})

describe('importGrants', () => {
  it('adds only the ones not already here, once each, as New', async () => {
    const [existing] = grantsTable.rows()
    const list = JSON.stringify([
      { title: existing.title, funder: existing.funder, link: '' },
      { title: 'Shop Tools Grant', funder: 'Made-up Fund', link: 'https://example.net/tools' },
      { title: 'Shop Tools Grant (again)', funder: 'Made-up Fund', link: 'https://example.net/tools/' },
      { title: 'No funder' },
    ])
    const before = grantsTable.rows().length
    const result = await importGrants(list)
    expect(result.ok && result.value).toEqual({ added: 1, alreadyHere: 2, problems: [expect.stringContaining('No funder')] })
    expect(grantsTable.rows()).toHaveLength(before + 1)
    expect(grantsTable.rows().find((g) => g.title === 'Shop Tools Grant')?.status).toBe('new')
    if (result.ok) expect(importedText(result.value)).toBe("Added 1 grant, 2 already on the list, 1 couldn't be read.")
  })

  it("adds each one with the list's status, and says which status it couldn't read", async () => {
    const list = JSON.stringify([
      { title: 'Won Grant', funder: 'Made-up Fund', status: 'Won' },
      { title: 'Odd Grant', funder: 'Made-up Fund', status: 'Submitted' },
    ])
    const result = await importGrants(list)
    expect(result.ok && result.value).toMatchObject({ added: 1, problems: [expect.stringContaining('"Submitted" isn\'t a status')] })
    expect(grantsTable.rows().find((g) => g.title === 'Won Grant')?.status).toBe('won')
  })
})

const sponsor = (more: Partial<SponsorFields> = {}): SponsorFields => ({ name: 'Made-up Hardware', gives: '', link: '', notes: '', ...more })

describe('checkSponsor', () => {
  it('needs a name, short enough text, and a website that is a web address', () => {
    const cases = [
      [sponsor(), null],
      [sponsor({ link: 'https://example.com' }), null],
      [sponsor({ name: '' }), 'name'],
      [sponsor({ gives: 'x'.repeat(121) }), 'what they give'],
      [sponsor({ link: 'example.com' }), 'https://'],
    ] as const
    for (const [fields, words] of cases) {
      const problem = checkSponsor(fields)
      if (words === null) expect(problem, fields.name).toBeNull()
      else expect(problem, JSON.stringify(fields)).toContain(words)
    }
  })
})

describe('sponsorOrder', () => {
  it('puts current sponsors first, then sorts by name', () => {
    const list = [
      { name: 'Beta', current: false },
      { name: 'Delta', current: true },
      { name: 'Alpha', current: false },
      { name: 'Charlie', current: true },
    ]
    expect([...list].sort(sponsorOrder).map((s) => s.name)).toEqual(['Charlie', 'Delta', 'Alpha', 'Beta'])
  })
})

describe('addSponsor, editSponsor and setSponsorCurrent', () => {
  it('adds a sponsor as current, tidied, then edits it and marks it past', async () => {
    const added = await addSponsor(sponsor({ name: '  Made-up Hardware  ', gives: '$250' }))
    expect(added.ok && added.value).toMatchObject({ name: 'Made-up Hardware', gives: '$250', current: true })
    if (!added.ok) return
    const edited = await editSponsor(added.value.id, sponsor({ gives: 'Tools' }))
    expect(edited.ok && edited.value).toMatchObject({ gives: 'Tools' })
    expect((await setSponsorCurrent(added.value.id, false)).ok).toBe(true)
    expect(sponsorsTable.rows().find((s) => s.id === added.value.id)?.current).toBe(false)
    expect(await addSponsor(sponsor({ name: ' ' }))).toMatchObject({ ok: false })
  })
})

describe('isAlreadySponsor', () => {
  it('matches a sponsor with the same name, ignoring case, spaces and punctuation', () => {
    const sponsors = [{ name: 'Made-up Credit Union' }, { name: 'Sample Pizza Place' }]
    const cases = [
      ['Made-up Credit Union', true],
      ['made up credit union', true],
      ['Sample Pizza Place!', true],
      ['Made-up Bank', false],
    ] as const
    for (const [funder, expected] of cases) expect(isAlreadySponsor({ funder }, sponsors), funder).toBe(expected)
  })
})

describe('addSponsorFromGrant', () => {
  const grant = (more: Partial<Grant> = {}): Grant => ({
    ...grantsTable.rows()[0],
    title: 'Tools Grant',
    funder: 'Made-up Fund',
    amount: '$500',
    link: 'https://example.org/tools',
    status: 'won',
    ...more,
  })

  it('adds a won grant\'s funder as a current sponsor, saying which grant it came from', async () => {
    expect(sponsorFromGrant(grant())).toEqual({ name: 'Made-up Fund', gives: '$500', link: 'https://example.org/tools', notes: 'From the grant "Tools Grant".' })
    const added = await addSponsorFromGrant(grant())
    expect(added.ok && added.value).toMatchObject({ name: 'Made-up Fund', current: true })
  })

  it('refuses a grant we did not win, and a funder already on the list', async () => {
    expect(await addSponsorFromGrant(grant({ status: 'applied' }))).toMatchObject({ ok: false, error: expect.stringContaining('Won') })
    expect(await addSponsorFromGrant(grant({ funder: 'Example Machine Shop' }))).toMatchObject({ ok: false, error: expect.stringContaining('already') })
  })
})
