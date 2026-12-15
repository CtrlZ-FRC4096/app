// Supabase refuses an UPDATE or DELETE with no WHERE when it comes through
// the app's connection (the safeupdate extension), even inside a function,
// with "UPDATE requires a WHERE clause". The test database doesn't have
// that extension, so the other tests can't see it: this reads the
// functions instead. It broke the shop kiosk (..._attendance_kiosk_fixes.sql).
//
// Only the latest version of each function counts, since a later
// migration's `create or replace` is the one the database runs.
// "on conflict ... do update set" is fine: it's part of an INSERT.
import { describe, expect, it } from 'vitest'
import { migrations } from './database'

/** Each function's latest body, by name. */
function latestFunctions(files: { file: string; sql: string }[]): Map<string, { file: string; body: string }> {
  const found = new Map<string, { file: string; body: string }>()
  for (const { file, sql } of files) {
    for (const m of sql.matchAll(/create\s+(?:or\s+replace\s+)?function\s+([\w.]+)\s*\([\s\S]*?\$\$([\s\S]*?)\$\$/gi)) {
      found.set(m[1].toLowerCase(), { file, body: m[2] })
    }
  }
  return found
}

/** Each UPDATE or DELETE in a body that has no WHERE. */
function unsafeStatements(body: string): string[] {
  return [...body.matchAll(/(?<!do\s)\b(update|delete\s+from)\s+[\w.]+\b[^;]*;/gi)]
    .map((m) => m[0])
    .filter((statement) => !/\bwhere\b/i.test(statement))
    .map((statement) => statement.replace(/\s+/g, ' ').slice(0, 80))
}

describe('database functions', () => {
  it('say which rows each UPDATE and DELETE changes', () => {
    const problems = [...latestFunctions(migrations)].flatMap(([name, { file, body }]) =>
      unsafeStatements(body).map((statement) => `${name} in ${file}: "${statement}". Add a WHERE (for a one-row table, "where id").`),
    )
    expect(problems).toEqual([])
  })

  it('catch a missing WHERE, and leave alone ones that have one and upserts', () => {
    expect(unsafeStatements('update private.t set n = 1;')).toHaveLength(1)
    expect(unsafeStatements('delete from public.t;')).toHaveLength(1)
    expect(unsafeStatements('update private.t set n = 1 where id;')).toEqual([])
    expect(unsafeStatements('insert into t values (1) on conflict (id) do update set n = 2;')).toEqual([])
  })
})
