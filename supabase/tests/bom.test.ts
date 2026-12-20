// Permission rules for the BOM module's tables: everyone on the team can
// read them, and add and change systems. Only student leaders, mentors and
// admins can add, change and delete robots and parts (which includes
// importing from Onshape), and delete systems, because that deletes every
// part in them. Stages are tested in bom-steps.test.ts.
import { beforeEach, describe, expect, it } from 'vitest'
import { PERMISSION_DENIED, setUpTestDatabase } from './database'

const db = setUpTestDatabase()
let student: string
let leader: string
let mentor: string
let robotId: string
let systemId: string

beforeEach(async () => {
  student = await db.member('Riley Park')
  leader = await db.member('Casey Leader', 'leader')
  mentor = await db.member('Pat Mentor', 'mentor')
  ;[{ id: robotId }] = await db.as<{ id: string }>(mentor, "insert into public.bom_robots (name) values ('Test robot') returning id")
  ;[{ id: systemId }] = await db.as<{ id: string }>(
    mentor,
    "insert into public.bom_systems (robot_id, name, code) values ($1, 'Intake', 'INT') returning id",
    [robotId],
  )
})

const addMadePart = (person: string, partNumber = '4096-26-INT-001') =>
  db.as<{ id: string; created_by: string }>(
    person,
    "insert into public.bom_parts (system_id, part_number, name, kind, material, quantity) values ($1, $2, 'Side plate', 'made', '6061 aluminum, 1/4 in plate', 2) returning *",
    [systemId, partNumber],
  )

describe('BOM robots, systems and parts', () => {
  it('can be read by a student', async () => {
    await addMadePart(mentor)
    expect(await db.as(student, 'select id from public.bom_robots')).toHaveLength(1)
    expect(await db.as(student, 'select id from public.bom_systems')).toHaveLength(1)
    expect(await db.as(student, 'select id from public.bom_parts')).toHaveLength(1)
  })

  it('can be added by a mentor or a student leader, signed with their own id', async () => {
    const [part] = await addMadePart(mentor)
    expect(part.created_by).toBe(mentor)
    const [other] = await addMadePart(leader, '4096-26-INT-002')
    expect(other.created_by).toBe(leader)
    const [robot] = await db.as<{ created_by: string }>(leader, "insert into public.bom_robots (name) values ('2027 robot') returning created_by")
    expect(robot.created_by).toBe(leader)
  })

  it("doesn't let a student add a part or a robot", async () => {
    await expect(addMadePart(student)).rejects.toThrow(PERMISSION_DENIED)
    await expect(db.as(student, "insert into public.bom_robots (name) values ('2027 robot')")).rejects.toThrow(PERMISSION_DENIED)
  })

  it('lets a student add a system, signed with their own id', async () => {
    const [system] = await db.as<{ created_by: string }>(
      student,
      "insert into public.bom_systems (robot_id, name, code) values ($1, 'Shooter', 'SHO') returning created_by",
      [robotId],
    )
    expect(system.created_by).toBe(student)
  })

  it("doesn't let anyone add something as someone else", async () => {
    await expect(
      db.as(mentor, "insert into public.bom_robots (name, created_by) values ('Robot', $1)", [student]),
    ).rejects.toThrow(PERMISSION_DENIED)
    await expect(
      db.as(
        leader,
        "insert into public.bom_parts (system_id, part_number, name, kind, material, quantity, created_by) values ($1, '4096-26-INT-009', 'Plate', 'made', 'Aluminum', 1, $2)",
        [systemId, mentor],
      ),
    ).rejects.toThrow(PERMISSION_DENIED)
  })

  it("doesn't let a student leader whose access is off add a part", async () => {
    await db.switchOff(leader)
    await expect(addMadePart(leader)).rejects.toThrow(PERMISSION_DENIED)
  })

  it('lets a student change systems, but not parts or robots', async () => {
    const [part] = await addMadePart(mentor)
    expect(await db.as(student, "update public.bom_systems set name = 'Changed', code = 'CHG' returning id")).toEqual([{ id: systemId }])
    expect(await db.as(student, 'update public.bom_parts set quantity = 4 where id = $1 returning id', [part.id])).toEqual([])
    expect(await db.as(student, "update public.bom_robots set name = 'Changed' returning id")).toEqual([])
    expect(await db.sql('select quantity from public.bom_parts')).toEqual([{ quantity: 2 }])
    expect(await db.sql('select name from public.bom_robots')).toEqual([{ name: 'Test robot' }])
  })

  it('lets student leaders and mentors change parts, robots and systems', async () => {
    const [part] = await addMadePart(mentor)
    expect(await db.as(leader, 'update public.bom_parts set quantity = 4 where id = $1 returning id', [part.id])).toEqual([{ id: part.id }])
    expect(await db.as(leader, "update public.bom_robots set name = 'Changed' returning id")).toEqual([{ id: robotId }])
    // Which robot comes first: the same people, and nobody else.
    expect(await db.as(student, 'update public.bom_robots set position = -1 returning id')).toEqual([])
    expect(await db.as(leader, 'update public.bom_robots set position = -1 returning id')).toEqual([{ id: robotId }])
    expect(await db.as(leader, "update public.bom_systems set name = 'Changed', code = 'CHG' returning id")).toEqual([{ id: systemId }])
    expect(await db.as(mentor, 'update public.bom_parts set quantity = 5 where id = $1 returning id', [part.id])).toEqual([{ id: part.id }])
  })

  it("doesn't let anyone change who made something, or move it to another robot or system", async () => {
    const [part] = await addMadePart(leader)
    for (const person of [student, leader, mentor]) {
      await expect(db.as(person, 'update public.bom_parts set created_by = $1 where id = $2', [mentor, part.id])).rejects.toThrow(PERMISSION_DENIED)
      await expect(db.as(person, 'update public.bom_systems set robot_id = robot_id')).rejects.toThrow(PERMISSION_DENIED)
      await expect(db.as(person, 'update public.bom_robots set created_at = now()')).rejects.toThrow(PERMISSION_DENIED)
    }
  })

  it("doesn't let a student leader whose access is off change or delete a part", async () => {
    const [part] = await addMadePart(leader)
    await db.switchOff(leader)
    expect(await db.as(leader, 'update public.bom_parts set quantity = 9 where id = $1 returning id', [part.id])).toEqual([])
    expect(await db.as(leader, 'delete from public.bom_parts where id = $1 returning id', [part.id])).toEqual([])
  })

  it("doesn't let a student delete parts, systems or robots", async () => {
    await addMadePart(mentor)
    expect(await db.as(student, 'delete from public.bom_parts returning id')).toEqual([])
    expect(await db.as(student, 'delete from public.bom_systems returning id')).toEqual([])
    expect(await db.as(student, 'delete from public.bom_robots returning id')).toEqual([])
    expect(await db.sql('select count(*)::int as n from public.bom_parts')).toEqual([{ n: 1 }])
  })

  it('lets a student leader delete parts, systems and robots', async () => {
    const [part] = await addMadePart(mentor)
    expect(await db.as(leader, 'delete from public.bom_parts where id = $1 returning id', [part.id])).toEqual([{ id: part.id }])
    expect(await db.as(leader, 'delete from public.bom_systems returning id')).toEqual([{ id: systemId }])
    expect(await db.as(leader, 'delete from public.bom_robots returning id')).toEqual([{ id: robotId }])
  })

  it('lets a mentor delete systems and robots', async () => {
    expect(await db.as(mentor, 'delete from public.bom_systems returning id')).toEqual([{ id: systemId }])
    expect(await db.as(mentor, 'delete from public.bom_robots returning id')).toEqual([{ id: robotId }])
  })

  it("can't be read or added by someone who isn't signed in", async () => {
    for (const table of ['bom_robots', 'bom_systems', 'bom_parts']) {
      await expect(db.as(null, `select * from public.${table}`)).rejects.toThrow(PERMISSION_DENIED)
    }
    await expect(db.as(null, "insert into public.bom_robots (name) values ('Hi')")).rejects.toThrow(PERMISSION_DENIED)
  })

  it("can't be read by someone whose access is off", async () => {
    await addMadePart(mentor)
    await db.switchOff(student)
    expect(await db.as(student, 'select * from public.bom_robots')).toEqual([])
    expect(await db.as(student, 'select * from public.bom_systems')).toEqual([])
    expect(await db.as(student, 'select * from public.bom_parts')).toEqual([])
  })

  it('needs a material for made parts and a vendor for COTS parts', async () => {
    await expect(
      db.as(mentor, "insert into public.bom_parts (system_id, part_number, name, kind, quantity) values ($1, '4096-26-INT-002', 'Plate', 'made', 1)", [systemId]),
    ).rejects.toThrow('check constraint')
    await expect(
      db.as(mentor, "insert into public.bom_parts (system_id, part_number, name, kind, quantity) values ($1, '4096-26-INT-003', 'Motor', 'cots', 1)", [systemId]),
    ).rejects.toThrow('check constraint')
  })

  it('refuses a quantity under 1, a bad system code, and a repeated part number', async () => {
    await expect(
      db.as(mentor, "insert into public.bom_parts (system_id, part_number, name, kind, vendor, quantity) values ($1, '4096-26-INT-004', 'Bolt', 'cots', 'McMaster', 0)", [systemId]),
    ).rejects.toThrow('check constraint')
    await expect(
      db.as(mentor, "insert into public.bom_systems (robot_id, name, code) values ($1, 'Shooter', 'shooter')", [robotId]),
    ).rejects.toThrow('check constraint')
    await addMadePart(mentor)
    await expect(addMadePart(mentor)).rejects.toThrow('duplicate key')
  })

  it("only accepts https:// Onshape links", async () => {
    await expect(
      db.as(mentor, "update public.bom_systems set onshape_url = 'javascript:alert(1)' where id = $1", [systemId]),
    ).rejects.toThrow('check constraint')
  })

  it('lets student leaders, but not students, give a part a product page, and only accepts https:// links', async () => {
    const [part] = await addMadePart(mentor)
    const setLink = (person: string, link: string) =>
      db.as(person, 'update public.bom_parts set product_url = $1 where id = $2 returning id', [link, part.id])
    expect(await setLink(leader, 'https://www.example.com/belt')).toEqual([{ id: part.id }])
    expect(await setLink(student, 'https://www.example.com/other')).toEqual([])
    await expect(setLink(leader, 'javascript:alert(1)')).rejects.toThrow('check constraint')
    expect(await db.sql('select product_url from public.bom_parts')).toEqual([{ product_url: 'https://www.example.com/belt' }])
  })

  it('deletes the parts in a system when the system is deleted', async () => {
    await addMadePart(mentor)
    await db.as(mentor, 'delete from public.bom_systems where id = $1', [systemId])
    expect(await db.sql('select id from public.bom_parts')).toEqual([])
  })

  describe('importing from Onshape', () => {
    const ONSHAPE_ID = 'abcdef0123456789abcdef01/abcdef0123456789abcdef02/JHD'
    const addImported = (person: string, onshapeId = ONSHAPE_ID, partNumber = '4096-26-INT-050') =>
      db.as<{ id: string }>(
        person,
        "insert into public.bom_parts (system_id, part_number, name, kind, quantity, onshape_id) values ($1, $2, 'Roller', 'made', 2, $3) returning id",
        [systemId, partNumber, onshapeId],
      )

    it('lets a student leader add parts from Onshape with no material or vendor yet', async () => {
      await addImported(leader)
      await db.as(leader, "insert into public.bom_parts (system_id, part_number, name, kind, quantity, onshape_id) values ($1, '4096-26-INT-051', 'Bolt', 'cots', 4, 'x/y/z')", [systemId])
      expect(await db.sql('select count(*)::int as n from public.bom_parts')).toEqual([{ n: 2 }])
    })

    it("doesn't let a student add parts from Onshape", async () => {
      await expect(addImported(student)).rejects.toThrow(PERMISSION_DENIED)
    })

    it('still needs a material or vendor for parts typed in by hand', async () => {
      await expect(
        db.as(leader, "insert into public.bom_parts (system_id, part_number, name, kind, quantity) values ($1, '4096-26-INT-052', 'Plate', 'made', 1)", [systemId]),
      ).rejects.toThrow('check constraint')
    })

    it('keeps one row per Onshape part in a system', async () => {
      await addImported(leader)
      await expect(addImported(leader, ONSHAPE_ID, '4096-26-INT-053')).rejects.toThrow('duplicate key')
    })

    it('lets a student leader mark a part removed in Onshape, link a part, and record the import', async () => {
      const [part] = await addMadePart(leader)
      expect(await db.as(leader, "update public.bom_parts set onshape_id = 'a/b/c', removed_in_onshape = true where id = $1 returning id", [part.id])).toEqual([{ id: part.id }])
      expect(await db.as(leader, 'update public.bom_systems set onshape_imported_at = now() returning id')).toEqual([{ id: systemId }])
    })

    it("doesn't let a student mark a part removed in Onshape", async () => {
      const [part] = await addMadePart(leader)
      expect(await db.as(student, 'update public.bom_parts set removed_in_onshape = true where id = $1 returning id', [part.id])).toEqual([])
    })
  })
})

// ..._bom_part_counters.sql (#21): the highest number each series (like
// 4096-26-INT) has used, so a deleted part's number is never given out again.
describe('BOM part number counters', () => {
  const counters = () => db.sql('select series, last_number from public.bom_part_counters order by series')

  it('remember the highest team number used in each series, even after that part is deleted', async () => {
    const [first] = await addMadePart(leader, '4096-26-INT-001')
    const [highest] = await addMadePart(leader, '4096-26-INT-005')
    await addMadePart(leader, '4096-26-DRV-002')
    await addMadePart(leader, 'BRKT-1') // Not a team number: not counted.
    expect(await counters()).toEqual([{ series: '4096-26-DRV', last_number: 2 }, { series: '4096-26-INT', last_number: 5 }])

    await db.as(leader, 'delete from public.bom_parts where id = $1', [highest.id])
    await db.as(leader, "update public.bom_parts set part_number = '4096-26-INT-009' where id = $1", [first.id])
    await db.as(leader, "update public.bom_parts set part_number = '4096-26-INT-002' where id = $1", [first.id])
    expect(await counters()).toEqual([{ series: '4096-26-DRV', last_number: 2 }, { series: '4096-26-INT', last_number: 9 }])
  })

  it("can be read by anyone on the team, but changed by nobody, so they can't be turned back", async () => {
    await addMadePart(leader, '4096-26-INT-004')
    expect(await db.as(student, 'select last_number from public.bom_part_counters')).toEqual([{ last_number: 4 }])
    for (const person of [student, leader, mentor]) {
      await expect(db.as(person, 'update public.bom_part_counters set last_number = 0')).rejects.toThrow(PERMISSION_DENIED)
      await expect(db.as(person, 'delete from public.bom_part_counters')).rejects.toThrow(PERMISSION_DENIED)
      await expect(db.as(person, "insert into public.bom_part_counters (series, last_number) values ('4096-26-SHO', 0)")).rejects.toThrow(PERMISSION_DENIED)
    }
    await expect(db.as(null, 'select * from public.bom_part_counters')).rejects.toThrow(PERMISSION_DENIED)
    expect(await counters()).toEqual([{ series: '4096-26-INT', last_number: 4 }])
  })
})
