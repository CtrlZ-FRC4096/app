import { beforeEach, describe, expect, it } from 'vitest'
import { canRemove, removeRobot, robotsTable, saveRobot } from './data'
import { STARTERS } from './engine/design.ts'

beforeEach(() => {
  robotsTable.reset()
})

describe('saveRobot', () => {
  it('saves a robot for this season', async () => {
    const result = await saveRobot({ ...STARTERS[1], name: ' Big One ' })
    expect(result.ok).toBe(true)
    expect(robotsTable.rows()[0]).toMatchObject({ name: 'Big One', year: 2026 })
  })

  it("refuses a robot that breaks the rules, and says why", async () => {
    const result = await saveRobot({ ...STARTERS[1], height: 40 })
    expect(!result.ok && result.error).toMatch(/Height/)
    expect(robotsTable.rows()).toHaveLength(2)
  })
})

describe('removing a robot', () => {
  it('is offered for your own, and works', async () => {
    const [mine] = robotsTable.rows()
    expect(canRemove(mine)).toBe(true)
    expect(canRemove({ ...mine, created_by: 'someone-else' })).toBe(false)
    expect((await removeRobot(mine.id)).ok).toBe(true)
    expect(robotsTable.rows()).toHaveLength(1)
  })
})
