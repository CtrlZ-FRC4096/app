// Tests for the Monday grants message (reminders.ts).
import { describe, expect, it } from 'vitest'
import type { Member } from '../../core/members'
import { APP_ADDRESS } from '../../core/slack'
import type { Grant } from './data'
import { grantsDigest, weeklyGrantsDigest } from './reminders'

const pat: Member = { id: 'p', slack_user_id: 'U0DEMO0002', name: 'Pat Mentor', avatar_url: null, role: 'mentor', active: true, created_at: '' }
const morgan: Member = { ...pat, id: 'm', slack_user_id: 'U0DEMO0003', name: 'Morgan Admin' }
const monday = { date: '2026-12-07', day: 'Mon' as const }

const grant = (id: string, more: Partial<Grant>): Grant => ({
  id, title: `Grant ${id}`, funder: 'Made-up Fund', amount: '', deadline: null, link: '', doc_link: '', notes: '', status: 'looking',
  owner: 'p', checked_on: null, created_at: '2026-11-01T00:00:00Z', created_by: 'p', ...more,
})

describe('grantsDigest', () => {
  it('lists close deadlines, then ones still new, with links', () => {
    const text = grantsDigest('Pat Mentor', [
      grant('1', { status: 'new', deadline: '2026-12-20', amount: 'Up to $5,000', link: 'https://example.org/g' }),
      grant('2', { status: 'new' }),
      grant('3', { deadline: '2027-03-01' }),
      grant('4', { status: 'applied', deadline: '2026-12-10' }),
    ], monday.date)
    expect(text).toBe([
      'Hi Pat Mentor, here are your grants this week.',
      '*Due in the next 30 days*',
      '• <https://example.org/g|Made-up Fund: Grant 1> (Up to $5,000). Due Dec 20.',
      '*New, not looked at yet (1)*',
      '• Made-up Fund: Grant 2. No deadline.',
      `<${APP_ADDRESS}#/grants|Open Fundraising>`,
    ].join('\n'))
  })

  it('says nothing when nothing is close or new', () => {
    expect(grantsDigest('Pat Mentor', [grant('3', { deadline: '2027-03-01' })], monday.date)).toBeNull()
  })
})

describe('weeklyGrantsDigest', () => {
  it('goes out on Mondays, one message to each person about their own', () => {
    expect(weeklyGrantsDigest.days).toEqual(['Mon'])
    const grants = [grant('1', { status: 'new' }), grant('2', { status: 'new', owner: null })]
    const messages = weeklyGrantsDigest.messages({ members: [pat, morgan], grants }, monday)
    expect(messages).toEqual([{ to: 'U0DEMO0002', text: expect.stringContaining('Grant 1') }])
    expect(messages[0].text).not.toContain('Grant 2')
  })
})
