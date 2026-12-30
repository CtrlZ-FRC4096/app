/**
 * Feedback module data: ideas and problems anyone on the team can send.
 *
 * Everyone signed in can send one and read the whole list, so people can
 * see what has already been sent. Mentors and admins can mark a post done or
 * delete it, and nobody can change what one says after sending it. Those
 * rules live in the database, in supabase/migrations/..._feedback_posts.sql
 * and ..._feedback_done.sql: hiding the buttons only keeps the page tidy.
 */
import { createTable, fail, newestFirst, type Fields, type Result, type Row } from '../../core/table'
import { DEMO_PEOPLE, demoUserId } from '../../core/demo'
import { plural } from '../../core/format'
import { isMentor, type Role } from '../../core/session'
import { isLive } from '../../core/supabase'
import type { Notice } from '../../core/registry'

/** What a post is about. The database checks the word is one of these. */
export const KINDS = ['Idea', 'Problem'] as const
export type Kind = (typeof KINDS)[number]

/** One row of the feedback_posts table. The fields match its columns. */
export interface Post extends Row {
  kind: Kind
  text: string
  /** Whether a mentor has marked it done. */
  done: boolean
  /** When it was marked done, and who did it. The database fills these in. */
  done_at: string | null
  done_by: string | null
  /** Who sent it. Show their name with useMemberNames(). */
  created_by: string | null
}

/** The database allows the same: see the check on the text column. */
export const MAX_POST_LENGTH = 500

const EXAMPLE_POSTS: Post[] = [
  {
    id: '00000000-0000-4000-8000-0000000f0001',
    kind: 'Idea',
    text: 'Put a QR code on every bin so your phone can show what should be in it.',
    done: false,
    done_at: null,
    done_by: null,
    created_at: '2026-10-27T22:10:00Z',
    created_by: DEMO_PEOPLE.alex,
  },
  {
    id: '00000000-0000-4000-8000-0000000f0002',
    kind: 'Problem',
    text: 'The pit checklist is hard to tick off with gloves on. The boxes are too small.',
    done: false,
    done_at: null,
    done_by: null,
    created_at: '2026-10-26T18:40:00Z',
    created_by: DEMO_PEOPLE.jordan,
  },
  {
    id: '00000000-0000-4000-8000-0000000f0003',
    kind: 'Idea',
    text: 'Show on the home page when the shop is open this week.',
    done: true,
    done_at: '2026-10-27T16:30:00Z',
    done_by: DEMO_PEOPLE.pat,
    created_at: '2026-10-25T15:05:00Z',
    created_by: DEMO_PEOPLE.sam,
  },
]

export const postsTable = createTable<Post>('feedback_posts', { demo: EXAMPLE_POSTS, sort: newestFirst, version: 2 })

/** Everything sent, newest first. */
export function usePosts(): Post[] {
  return postsTable.useRows()
}

/** The buttons above the list: everything, one kind, or only what's done. */
export const FILTERS = ['All', ...KINDS, 'Done'] as const
export type Filter = (typeof FILTERS)[number]

/** The posts the list should show for the chosen button, with the done ones last. */
export function keepPosts(posts: Post[], filter: Filter): Post[] {
  const kept = posts.filter((post) => filter === 'All' || (filter === 'Done' ? post.done : post.kind === filter))
  return [...kept.filter((post) => !post.done), ...kept.filter((post) => post.done)]
}

/** How many of one kind still need dealing with. Done ones don't count. */
export function countKind(posts: Post[], kind: Kind): number {
  return posts.filter((post) => post.kind === kind && !post.done).length
}

/** "2 ideas · 1 problem" not done yet, for the home page tile and above the list. */
export function summaryText(posts: Post[]): string {
  const ideas = countKind(posts, 'Idea')
  const problems = countKind(posts, 'Problem')
  const parts: string[] = []
  if (ideas > 0) parts.push(plural(ideas, 'idea', 'ideas'))
  if (problems > 0) parts.push(plural(problems, 'problem', 'problems'))
  if (parts.length > 0) return parts.join(' · ')
  return posts.length > 0 ? 'All done' : 'Nothing sent yet'
}

/** The home page tile's status. */
export function useFeedbackSummary(): Notice {
  const posts = usePosts()
  if (countKind(posts, 'Problem') > 0) return { tone: 'warn', text: summaryText(posts) }
  return { tone: countKind(posts, 'Idea') > 0 ? 'info' : 'plain', text: summaryText(posts) }
}

/** Mentors and admins see reported problems under "Needs attention". */
export function useFeedbackAttention(role: Role): Notice[] {
  const posts = usePosts()
  const problems = countKind(posts, 'Problem')
  if (!isMentor(role) || problems === 0) return []
  return [{ tone: 'warn', text: `${plural(problems, 'problem', 'problems')} reported by the team.` }]
}

/** Why a post can't be sent, or null if it can. */
export function checkPost(text: string): string | null {
  const trimmed = text.trim()
  if (!trimmed) return 'Write what you want to say first.'
  if (trimmed.length > MAX_POST_LENGTH) return `Keep it under ${MAX_POST_LENGTH} characters. This one is ${trimmed.length}.`
  return null
}

export async function addPost(kind: Kind, text: string): Promise<Result<Post>> {
  const problem = checkPost(text)
  if (problem) return fail(problem)
  const fields = { kind, text: text.trim() }
  // The database fills in the rest, and refuses a post that sends it. In demo mode, fill it in here.
  return postsTable.insert((isLive ? fields : { ...fields, done: false, done_at: null, done_by: null }) as Fields<Post>)
}

/** Mark a post done, or not done again. Mentors and admins only: the database refuses anyone else. */
export async function setDone(id: string, done: boolean): Promise<Result<Post>> {
  if (isLive) return postsTable.update(id, { done })
  // In demo mode, note when and who, as the database's trigger does.
  return postsTable.update(id, { done, done_at: done ? new Date().toISOString() : null, done_by: done ? demoUserId() : null })
}

/** Mentors and admins only. The database refuses anyone else. */
export async function removePost(id: string): Promise<Result> {
  return postsTable.remove(id)
}
