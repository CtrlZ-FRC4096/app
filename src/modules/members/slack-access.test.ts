import { describe, expect, it } from 'vitest'
import { parseUsers } from '../attendance/slack-export'
import { accessLog, slackAccess } from './slack-access'

describe('slackAccess', () => {
  it('says someone left only when Slack says their account is deactivated, and skips bots', () => {
    const users = parseUsers([
      { id: 'U0ALEX', real_name: 'Alex Rivera', deleted: false },
      { id: 'U0SAM', real_name: 'Sam Ortiz', deleted: true },
      { id: 'U0PAT', real_name: 'Pat Chen' }, // Slack didn't say
      { id: 'U0BOT', real_name: 'Old Bot', deleted: true, is_bot: true },
    ])
    expect(slackAccess(users)).toEqual([
      { slack_user_id: 'U0ALEX', left: false },
      { slack_user_id: 'U0SAM', left: true },
      { slack_user_id: 'U0PAT', left: false },
    ])
  })
})

describe('accessLog', () => {
  it('warns only when an admin needs to do something', () => {
    const none = { switched_off: 0, back_on: 0, held: 0, admins_kept: 0 }
    const warnings = (more: object) => accessLog({ ...none, ...more }).filter((line) => line.startsWith('::warning::'))
    expect(warnings({ switched_off: 2 })).toEqual([])
    expect(warnings({ held: 20 })).toEqual([expect.stringMatching(/20 members.*nobody was switched off/)])
    expect(warnings({ admins_kept: 1 })).toEqual([expect.stringMatching(/only admin/)])
  })
})
