import { env } from 'cloudflare:test'
import { beforeEach } from 'vitest'
import { hashPassword } from '../auth'

const STANDINGS_TABLE_SQL = `CREATE TABLE IF NOT EXISTS standings_snapshot (
  series TEXT PRIMARY KEY,
  data_json TEXT NOT NULL,
  fetched_at INTEGER NOT NULL
)`

function splitSqlStatements(sql: string): string[] {
  return sql
    .replace(/--[^\r\n]*/g, '')
    .split(';')
    .map((stmt) => stmt.trim())
    .filter((stmt) => stmt.length > 0)
}

export async function applySchema(): Promise<void> {
  const statements = [...splitSqlStatements(env.TEST_SCHEMA_SQL), STANDINGS_TABLE_SQL]
  await env.DB.batch(statements.map((sql) => env.DB.prepare(sql)))
}

export interface SeededAdminCredentials {
  id: string
  email: string
  password: string
  displayName: string
}

export async function seedAdminUser(
  overrides: Partial<SeededAdminCredentials> = {},
): Promise<SeededAdminCredentials> {
  const creds: SeededAdminCredentials = {
    id: overrides.id ?? 'admin-test-1',
    email: overrides.email ?? 'admin@tfs.local',
    password: overrides.password ?? 'WorkerTestPass1!',
    displayName: overrides.displayName ?? 'Integration Admin',
  }
  const passwordHash = await hashPassword(creds.password)
  await env.DB.prepare(
    `INSERT INTO users (id, email, password_hash, display_name, role, created_at)
     VALUES (?, ?, ?, ?, 'admin', ?)
     ON CONFLICT(id) DO UPDATE SET
       email = excluded.email,
       password_hash = excluded.password_hash,
       display_name = excluded.display_name,
       role = 'admin'`,
  )
    .bind(creds.id, creds.email, passwordHash, creds.displayName, Date.now())
    .run()
  return creds
}

export function extractSessionCookie(setCookieHeader: string | null): string {
  if (!setCookieHeader) {
    throw new Error('Expected Set-Cookie header containing tfs_session')
  }
  const match = setCookieHeader.match(/tfs_session=[^;]+/)
  if (!match) {
    throw new Error(`tfs_session not found in Set-Cookie header: ${setCookieHeader}`)
  }
  return match[0]
}

beforeEach(async () => {
  await applySchema()
})
