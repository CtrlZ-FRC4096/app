/**
 * Grants: a list of grants, sponsorships and other funding the team could
 * apply for, and where each one stands. Student leaders, mentors and admins.
 *
 *   - Someone adds one by hand, or pastes the list Claude Code made with
 *     the /find-grants skill (.claude/skills/find-grants/SKILL.md).
 *     importGrants() reads that list and skips ones already here.
 *   - Each one has a person who follows it up (owner). Every Monday they get
 *     a Slack message about theirs: see reminders.ts.
 *   - Deadlines coming up show on the home page.
 *
 * The table is made by supabase/migrations/..._grants.sql. Its rules, from
 * ..._grants_student_leaders.sql, only let student leaders, mentors and
 * admins in. Sponsors, at the end, are the same (..._sponsors.sql).
 */
import { createTable, fail, ok, type Fields, type Result, type Row } from '../../core/table'
import { DEMO_PEOPLE } from '../../core/demo'
import { plural } from '../../core/format'
import { currentUser, useSession } from '../../core/session'
import type { Notice } from '../../core/registry'

export const STATUSES = ['new', 'looking', 'applied', 'won', 'rejected', 'skipped'] as const
export type Status = (typeof STATUSES)[number]

export const STATUS_NAMES: Record<Status, string> = {
  new: 'New',
  looking: 'Looking into it',
  applied: 'Applied',
  won: 'Won',
  rejected: 'Not chosen',
  skipped: 'Skipped',
}

/** Not decided yet: a deadline still matters for these. */
export const OPEN: Status[] = ['new', 'looking']

/** Someone is working on these or waiting to hear back: the page's Active list. */
export const ACTIVE: Status[] = ['looking', 'applied']

/** Which grants the page's Ideas list shows: only New ones, or everything not active. */
export type IdeasShown = 'new' | 'all'

/**
 * Split the grants into the page's two lists: Active, and Ideas (the rest,
 * or only the New ones). Each keeps the order it was given in.
 */
export function splitGrants<G extends Pick<Grant, 'status'>>(grants: G[], ideas: IdeasShown): { active: G[]; ideas: G[] } {
  const active = grants.filter((g) => ACTIVE.includes(g.status))
  const rest = grants.filter((g) => !ACTIVE.includes(g.status) && (ideas === 'all' || g.status === 'new'))
  return { active, ideas: rest }
}

/** One row of the grants table. The fields match its columns. */
export interface Grant extends Row {
  /** Like "STEM Classroom Grant". */
  title: string
  /** Who gives the money, like "Example Community Foundation". */
  funder: string
  /** As the funder says it, like "Up to $5,000". '' if unknown. */
  amount: string
  /** Like 2026-02-15, or null for rolling or unknown. */
  deadline: string | null
  /** The funder's own page about it, or ''. */
  link: string
  /** Our own application for it, like a Google Doc in Fundraising > Essays, or ''. */
  doc_link: string
  /** Who can apply, what it pays for, how well it fits us. */
  notes: string
  status: Status
  /** The person who follows it up, or null for nobody yet. */
  owner: string | null
  /** When someone last checked the details on the funder's page, or null. */
  checked_on: string | null
  created_by: string | null
}

/** The database allows the same: see the checks in ..._grants.sql. */
export const LIMITS = { title: 120, funder: 120, amount: 60, link: 500, doc_link: 500, notes: 2000 }

/** What a mentor (or Claude's list) gives for one grant. */
export type GrantFields = Pick<Grant, 'title' | 'funder' | 'amount' | 'deadline' | 'link' | 'doc_link' | 'notes' | 'checked_on'>

// ---------------------------------------------------------------------------
// Dates. "Today" is the date on the person's own device, as on the Task board.

/** Today's date where the person is, like 2026-11-19. */
export function today(now: Date = new Date()): string {
  const two = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`
}

/** The day `days` after `day`, like 2026-11-21. */
export function dayFrom(day: string, days: number): string {
  // Noon, so changing to or from daylight saving time can't move the day.
  const date = new Date(`${day}T12:00:00`)
  date.setDate(date.getDate() + days)
  return today(date)
}

/** Is this a real day written like 2026-11-20? */
export function isDay(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false
  const date = new Date(`${text}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === text
}

/** A deadline as the page and Slack write it: "Due today", "Due Feb 15", "Closed Jan 3", or "No deadline". */
export function deadlineText(deadline: string | null, day: string = today()): string {
  if (!deadline) return 'No deadline'
  if (deadline === day) return 'Due today'
  const date = new Date(`${deadline}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: deadline.slice(0, 4) === day.slice(0, 4) ? undefined : 'numeric' })
  return deadline < day ? `Closed ${date}` : `Due ${date}`
}

/** Still open, with a deadline from today to `days` days away. */
export function isDueWithin(grant: Pick<Grant, 'status' | 'deadline'>, days: number, day: string = today()): boolean {
  return OPEN.includes(grant.status) && grant.deadline !== null && grant.deadline >= day && grant.deadline <= dayFrom(day, days)
}

/** Open ones first, soonest deadline first (none last), then newest. */
export function grantOrder(a: Grant, b: Grant): number {
  const openA = OPEN.includes(a.status) ? 0 : 1
  const openB = OPEN.includes(b.status) ? 0 : 1
  return openA - openB || (a.deadline ?? '9999-12-31').localeCompare(b.deadline ?? '9999-12-31') || b.created_at.localeCompare(a.created_at)
}

// ---------------------------------------------------------------------------
// Example data for demo mode. Made up: these funders don't exist.

const day = today()

const EXAMPLE_GRANTS: Grant[] = [
  {
    id: '00000000-0000-4000-8000-0000000a0001',
    title: 'Youth STEM Grant',
    funder: 'Example County Community Foundation',
    amount: 'Up to $5,000',
    deadline: dayFrom(day, 9),
    link: 'https://example.org/youth-stem-grant',
    doc_link: 'https://example.com/docs/youth-stem-grant-application',
    notes: 'For 501(c)(3)s in the county running youth STEM programs. Pays for equipment and program costs, not travel. Strong fit: our FTC events and outreach count.',
    status: 'looking',
    owner: DEMO_PEOPLE.pat,
    checked_on: dayFrom(day, -5),
    created_at: '2026-11-20T15:00:00Z',
    created_by: DEMO_PEOPLE.pat,
  },
  {
    id: '00000000-0000-4000-8000-0000000a0002',
    title: 'Robotics Team Sponsorship',
    funder: 'Example Machine Works',
    amount: '$1,000 to $2,500',
    deadline: dayFrom(day, 40),
    link: 'https://example.com/community/robotics',
    doc_link: '',
    notes: 'For FIRST teams near their plants. Wants a demo and a logo on the robot.',
    status: 'new',
    owner: DEMO_PEOPLE.pat,
    checked_on: dayFrom(day, -2),
    created_at: '2026-12-01T15:00:00Z',
    created_by: DEMO_PEOPLE.pat,
  },
  {
    id: '00000000-0000-4000-8000-0000000a0003',
    title: 'Employee volunteer match',
    funder: 'Example Software Co.',
    amount: '$10 per volunteer hour',
    deadline: null,
    link: 'https://example.com/giving',
    doc_link: '',
    notes: 'Rolling. A parent who works there logs their mentoring hours and the company gives to Illini Robotics.',
    status: 'applied',
    owner: DEMO_PEOPLE.pat,
    checked_on: null,
    created_at: '2026-10-02T15:00:00Z',
    created_by: DEMO_PEOPLE.pat,
  },
]

export const grantsTable = createTable<Grant>('grants', { demo: EXAMPLE_GRANTS, version: 2, sort: grantOrder })

/** Every grant, open ones first and soonest deadline first. */
export function useGrants(): Grant[] {
  return grantsTable.useRows()
}

// ---------------------------------------------------------------------------
// Checking and saving.

/** Tidy what was typed or pasted: trimmed, and '' or null for nothing. */
export function tidy(fields: GrantFields): GrantFields {
  const deadline = fields.deadline?.trim() || null
  const checked = fields.checked_on?.trim() || null
  return {
    title: fields.title.trim(),
    funder: fields.funder.trim(),
    amount: fields.amount.trim(),
    deadline,
    link: fields.link.trim(),
    doc_link: fields.doc_link.trim(),
    notes: fields.notes.trim(),
    checked_on: checked,
  }
}

/** Why a grant can't be saved, or null if it can. Give it tidy() fields. */
export function checkGrant(fields: GrantFields): string | null {
  if (!fields.title) return 'Give it a name, like "Youth STEM Grant".'
  if (!fields.funder) return 'Say who gives the money.'
  for (const key of ['title', 'funder', 'amount', 'link', 'doc_link', 'notes'] as const) {
    if (fields[key].length > LIMITS[key]) return `Keep the ${key === 'doc_link' ? 'doc link' : key} under ${LIMITS[key]} characters.`
  }
  if (fields.link && !/^https?:\/\/\S+$/.test(fields.link)) return 'The link should start with https://.'
  if (fields.doc_link && !/^https?:\/\/\S+$/.test(fields.doc_link)) return 'The link to our application doc should start with https://. Copy it from the address bar.'
  if (fields.deadline && !isDay(fields.deadline)) return 'Write the deadline as a date, like 2027-02-15.'
  if (fields.checked_on && !isDay(fields.checked_on)) return 'Write the date it was checked like 2026-12-03.'
  return null
}

export async function addGrant(fields: GrantFields): Promise<Result<Grant>> {
  const tidied = tidy(fields)
  const problem = checkGrant(tidied)
  if (problem) return fail(problem)
  return grantsTable.insert({ ...tidied, status: 'new', owner: currentUser()?.id ?? null })
}

export async function editGrant(id: string, fields: GrantFields): Promise<Result<Grant>> {
  const tidied = tidy(fields)
  const problem = checkGrant(tidied)
  if (problem) return fail(problem)
  return grantsTable.update(id, tidied)
}

export async function setStatus(id: string, status: Status): Promise<Result<Grant>> {
  if (!STATUSES.includes(status)) return fail("That isn't one of the statuses.")
  return grantsTable.update(id, { status })
}

export async function setOwner(id: string, owner: string | null): Promise<Result<Grant>> {
  return grantsTable.update(id, { owner })
}

export async function removeGrant(id: string): Promise<Result> {
  return grantsTable.remove(id)
}

// ---------------------------------------------------------------------------
// Pasting Claude's list. The /find-grants skill ends with a JSON list of
// objects with the GrantFields keys. This reads it and adds the new ones.
// A list can also give each one a status, like "Applied" or "won", to bring
// in a tracker kept somewhere else; without one it's New.

/** The same grant: the same page, or the same funder and name. */
export function sameGrant(a: Pick<Grant, 'title' | 'funder' | 'link'>, b: Pick<Grant, 'title' | 'funder' | 'link'>): boolean {
  const page = (link: string) => link.toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/[/#?]+$/, '')
  const words = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
  if (a.link && b.link && page(a.link) === page(b.link)) return true
  return words(a.funder) === words(b.funder) && words(a.title) === words(b.title)
}

const text = (value: unknown) => (typeof value === 'string' ? value : value === null || value === undefined ? '' : String(value))

/** A grant from a pasted list: its fields and its status. */
export type PastedGrant = GrantFields & { status: Status }

/**
 * A pasted status, read as one of ours. It can be the name the page shows
 * ("Not chosen") or the stored one ("rejected"), in any case. Nothing means
 * New; anything else is null.
 */
export function readStatus(value: string): Status | null {
  const wanted = value.trim().toLowerCase()
  if (!wanted) return 'new'
  return STATUSES.find((s) => s === wanted || STATUS_NAMES[s].toLowerCase() === wanted) ?? null
}

/**
 * The grants in Claude's list, checked. The JSON can be inside a ```json
 * block with words around it. Each one that can't be saved is a problem,
 * which says which and why; the rest are still read.
 */
export function readClaudeList(pasted: string): Result<{ grants: PastedGrant[]; problems: string[] }> {
  const start = pasted.indexOf('[')
  const end = pasted.lastIndexOf(']')
  if (start === -1 || end < start) return fail("That doesn't look like Claude's list. Paste everything from the [ to the ] at the end of what /find-grants wrote.")
  let parsed: unknown
  try {
    parsed = JSON.parse(pasted.slice(start, end + 1))
  } catch {
    return fail("Part of the list is missing or changed, so it can't be read. Copy the whole list again, from [ to ].")
  }
  if (!Array.isArray(parsed)) return fail("That doesn't look like Claude's list.")
  const grants: PastedGrant[] = []
  const problems: string[] = []
  parsed.forEach((item, index) => {
    const raw = (item ?? {}) as Record<string, unknown>
    const fields = tidy({
      title: text(raw.title),
      funder: text(raw.funder),
      amount: text(raw.amount),
      deadline: text(raw.deadline),
      link: text(raw.link),
      doc_link: text(raw.doc_link),
      notes: text(raw.notes),
      checked_on: text(raw.checked_on),
    })
    const status = readStatus(text(raw.status))
    const problem =
      checkGrant(fields) ??
      (status === null ? `"${text(raw.status)}" isn't a status. Use one of: ${STATUSES.map((s) => STATUS_NAMES[s]).join(', ')}.` : null)
    if (problem || status === null) problems.push(`Number ${index + 1} (${fields.title || 'no name'}): ${problem}`)
    else grants.push({ ...fields, status })
  })
  return ok({ grants, problems })
}

/** What pasting a list did, to tell the mentor. */
export interface Imported {
  added: number
  alreadyHere: number
  problems: string[]
}

/** Add the grants in Claude's list that aren't here yet, followed up by you: as New, or with the list's status. */
export async function importGrants(pasted: string): Promise<Result<Imported>> {
  const read = readClaudeList(pasted)
  if (!read.ok) return read
  const { grants, problems } = read.value
  const known: Pick<Grant, 'title' | 'funder' | 'link'>[] = [...grantsTable.rows()]
  const fresh: PastedGrant[] = []
  for (const grant of grants) {
    if (known.some((k) => sameGrant(k, grant))) continue
    fresh.push(grant)
    known.push(grant)
  }
  if (fresh.length > 0) {
    const owner = currentUser()?.id ?? null
    const added = await grantsTable.insertMany(fresh.map((g): Fields<Grant> => ({ ...g, owner })))
    if (!added.ok) return added
  }
  return ok({ added: fresh.length, alreadyHere: grants.length - fresh.length, problems })
}

/** What to tell the mentor after pasting. */
export function importedText({ added, alreadyHere, problems }: Imported): string {
  const parts = [added === 0 ? 'Nothing new to add' : `Added ${plural(added, 'grant', 'grants')}`]
  if (alreadyHere > 0) parts.push(`${alreadyHere} already on the list`)
  if (problems.length > 0) parts.push(`${problems.length} couldn't be read`)
  return parts.join(', ') + '.'
}

// ---------------------------------------------------------------------------
// The home page.

/** Deadlines this close show under "Needs attention". */
export const ATTENTION_DAYS = 14

export function useGrantSummary(): Notice {
  const grants = useGrants()
  const open = grants.filter((g) => OPEN.includes(g.status)).length
  const fresh = grants.filter((g) => g.status === 'new').length
  if (open === 0) return { tone: 'plain', text: 'Nothing open' }
  return { tone: 'info', text: `${plural(open, 'open grant', 'open grants')}` + (fresh ? `, ${fresh} new` : '') }
}

/** Your open grants due in the next two weeks. */
export function useGrantAttention(): Notice[] {
  const grants = useGrants()
  const { id } = useSession()
  return grants
    .filter((g) => g.owner === id && isDueWithin(g, ATTENTION_DAYS))
    .map((g) => ({ tone: g.deadline && g.deadline <= dayFrom(today(), 3) ? 'crit' : 'warn', text: `${g.funder}: ${g.title}. ${deadlineText(g.deadline)}.` }))
}

// ---------------------------------------------------------------------------
// Sponsors: companies and people who support the team. The table is made by
// supabase/migrations/..._sponsors.sql, with the same rules as grants.

/** One row of the sponsors table. The fields match its columns. */
export interface Sponsor extends Row {
  /** Like "Example Machine Shop". */
  name: string
  /** What they give, like "$1,000 a season" or "5% off parts". '' if unknown. */
  gives: string
  /** Their website, or ''. */
  link: string
  notes: string
  /** False for a past sponsor, kept so we remember them. */
  current: boolean
  created_by: string | null
}

/** The database allows the same: see the checks in ..._sponsors.sql. */
export const SPONSOR_LIMITS = { name: 120, gives: 120, link: 500, notes: 2000 }

/** What someone types for a sponsor. */
export type SponsorFields = Pick<Sponsor, 'name' | 'gives' | 'link' | 'notes'>

/** Current sponsors first, then by name. */
export function sponsorOrder(a: Pick<Sponsor, 'current' | 'name'>, b: Pick<Sponsor, 'current' | 'name'>): number {
  return Number(b.current) - Number(a.current) || a.name.localeCompare(b.name)
}

// Made up: these sponsors don't exist.
const EXAMPLE_SPONSORS: Sponsor[] = [
  {
    id: '00000000-0000-4000-8000-0000000b0001',
    name: 'Example Machine Shop',
    gives: 'Cuts our aluminum plates',
    link: 'https://example.com/machine-shop',
    notes: 'Send them a photo of the robot after each competition.',
    current: true,
    created_at: '2026-09-01T12:00:00Z',
    created_by: DEMO_PEOPLE.pat,
  },
  {
    id: '00000000-0000-4000-8000-0000000b0002',
    name: 'Made-up Credit Union',
    gives: '$1,000 a season',
    link: '',
    notes: 'Logo on the robot and the team shirt.',
    current: true,
    created_at: '2026-09-02T12:00:00Z',
    created_by: DEMO_PEOPLE.casey,
  },
  {
    id: '00000000-0000-4000-8000-0000000b0003',
    name: 'Sample Pizza Place',
    gives: 'Food at kickoff',
    link: '',
    notes: 'Stopped after the 2025 season.',
    current: false,
    created_at: '2026-09-03T12:00:00Z',
    created_by: DEMO_PEOPLE.pat,
  },
]

export const sponsorsTable = createTable<Sponsor>('sponsors', { demo: EXAMPLE_SPONSORS, sort: sponsorOrder })

/** Every sponsor, current ones first, then by name. */
export function useSponsors(): Sponsor[] {
  return sponsorsTable.useRows()
}

/** What's wrong with a sponsor, to tell the person, or null if it can be saved. Expects tidied fields. */
export function checkSponsor(fields: SponsorFields): string | null {
  if (!fields.name) return 'Give the sponsor a name.'
  for (const key of ['name', 'gives', 'link', 'notes'] as const) {
    if (fields[key].length > SPONSOR_LIMITS[key]) return `Keep the ${key === 'gives' ? 'what they give' : key} under ${SPONSOR_LIMITS[key]} characters.`
  }
  if (fields.link && !/^https?:\/\/\S+$/.test(fields.link)) return 'The website should start with https://.'
  return null
}

const tidySponsor = (fields: SponsorFields): SponsorFields => ({
  name: fields.name.trim(),
  gives: fields.gives.trim(),
  link: fields.link.trim(),
  notes: fields.notes.trim(),
})

/** Add a sponsor, as current. */
export async function addSponsor(fields: SponsorFields): Promise<Result<Sponsor>> {
  const tidied = tidySponsor(fields)
  const problem = checkSponsor(tidied)
  if (problem) return fail(problem)
  return sponsorsTable.insert({ ...tidied, current: true })
}

export async function editSponsor(id: string, fields: SponsorFields): Promise<Result<Sponsor>> {
  const tidied = tidySponsor(fields)
  const problem = checkSponsor(tidied)
  if (problem) return fail(problem)
  return sponsorsTable.update(id, tidied)
}

/** Mark a sponsor current, or past when they stop. */
export async function setSponsorCurrent(id: string, current: boolean): Promise<Result<Sponsor>> {
  return sponsorsTable.update(id, { current })
}

export async function removeSponsor(id: string): Promise<Result> {
  return sponsorsTable.remove(id)
}

// ---------------------------------------------------------------------------
// Turning a won grant into a sponsor.

/** The same sponsor: the same name, ignoring case, spaces and punctuation. */
export function sameSponsor(a: string, b: string): boolean {
  const words = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
  return words(a) === words(b)
}

/** Whether a grant's funder is already on the Sponsors list, past ones included. */
export function isAlreadySponsor(grant: Pick<Grant, 'funder'>, sponsors: Pick<Sponsor, 'name'>[]): boolean {
  return sponsors.some((s) => sameSponsor(s.name, grant.funder))
}

/** What a won grant puts on the Sponsors list: its funder, amount and link, and a note saying where it came from. */
export function sponsorFromGrant(grant: Pick<Grant, 'title' | 'funder' | 'amount' | 'link'>): SponsorFields {
  return {
    name: grant.funder,
    gives: grant.amount.slice(0, SPONSOR_LIMITS.gives),
    link: grant.link,
    notes: `From the grant "${grant.title}".`,
  }
}

/** Add a won grant's funder as a current sponsor, unless they're on the list already. */
export async function addSponsorFromGrant(grant: Grant): Promise<Result<Sponsor>> {
  if (grant.status !== 'won') return fail('Only a grant we won can be added as a sponsor. Set it to Won first.')
  if (isAlreadySponsor(grant, sponsorsTable.rows())) return fail(`${grant.funder} is already on the Sponsors list.`)
  return addSponsor(sponsorFromGrant(grant))
}
