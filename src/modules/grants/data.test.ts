// Tests for data.ts. They run in demo mode, as a mentor, and each test
// starts from the example grants. Who can do what is the database's job:
// supabase/tests/grants.test.ts.
import { beforeEach, describe, expect, it } from 'vitest'
import {
  addGrant,
  checkGrant,
  dayFrom,
  deadlineText,
  editGrant,
  grantsTable,
  importGrants,
  importedText,
  isDueWithin,
  readClaudeList,
  sameGrant,
  setStatus,
  splitGrants,
  tidy,
  type GrantFields,
} from './data'

beforeEach(() => {
  grantsTable.reset()
})

const fields = (more: Partial<GrantFields> = {}): GrantFields => ({ title: 'Tools Grant', funder: 'Made-up Fund', amount: '', deadline: '', link: '', notes: '', checked_on: '', ...more })

describe('checkGrant', () => {
  it('needs a name and a funder, a web link, and real dates', () => {
    const cases: [Partial<GrantFields>, string | null][] = [
      [{}, null],
      [{ title: '  ' }, 'name'],
      [{ funder: '' }, 'gives the money'],
      [{ link: 'example.org' }, 'https://'],
      [{ link: 'https://example.org/grant' }, null],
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
    expect(read.value.grants).toEqual([fields({ title: 'A', funder: 'F', deadline: '2027-03-01', amount: '', checked_on: null })])
    expect(read.value.problems).toEqual([expect.stringContaining('Number 2')])
  })

  it("says what to do when it isn't a list", () => {
    for (const pasted of ['no list here', '[{"title": "A",']) {
      const read = readClaudeList(pasted)
      expect(read.ok || read.error).toMatch(/Paste|Copy/)
    }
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
})
