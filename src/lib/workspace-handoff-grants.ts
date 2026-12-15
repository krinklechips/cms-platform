import { createHash, randomBytes } from 'node:crypto'
import { sql } from '@payloadcms/db-postgres'
import type { Payload } from 'payload'

const grantKeyPrefix = 'workspace-handoff-grant:v1:'
const grantLifetimeMs = 60_000
const cleanupBatchSize = 50
const codeFormat = /^(\d{13})\.([A-Za-z0-9_-]{43})$/

type HandoffDestination = {
  challenge: string
  origin: string
  tenantId: number | string
}

export type WorkspaceHandoffSource = {
  userId: number | string
  sourceSessionId: string
  expiresAt: number
}

function timestamp(value: number) {
  return String(value).padStart(13, '0')
}

function grantKey(destination: HandoffDestination, code: string, expiry: string) {
  const digest = createHash('sha256')
    .update(JSON.stringify([code, destination.challenge, destination.origin, String(destination.tenantId)]))
    .digest('hex')
  return `${grantKeyPrefix}${expiry}:${digest}`
}

function readSource(value: unknown): WorkspaceHandoffSource | null {
  // SQLite returns raw JSON as text. Postgres returns a decoded object.
  if (typeof value === 'string') {
    try { value = JSON.parse(value) } catch { return null }
  }
  if (!value || typeof value !== 'object') return null
  const { userId, sourceSessionId, expiresAt } = value as Partial<WorkspaceHandoffSource>
  if ((typeof userId !== 'number' && typeof userId !== 'string') ||
      typeof sourceSessionId !== 'string' || !sourceSessionId ||
      typeof expiresAt !== 'number' || !Number.isSafeInteger(expiresAt)) return null
  return { userId, sourceSessionId, expiresAt }
}

export async function issueWorkspaceHandoffGrant(
  payload: Payload,
  input: HandoffDestination & { source: WorkspaceHandoffSource },
  now = Date.now(),
): Promise<string | null> {
  const source = readSource(input.source)
  if (!source || source.expiresAt <= now) return null
  const expiry = timestamp(Math.min(now + grantLifetimeMs, source.expiresAt))
  const code = `${expiry}.${randomBytes(32).toString('base64url')}`
  const { db } = payload
  const table = db.tables.payload_kv

  // Expiry sorts by key for this namespace. Limit cleanup to a small batch.
  await db.execute({ drizzle: db.primaryDrizzle ?? db.drizzle, sql: sql`
    DELETE FROM ${table} WHERE "key" IN (
      SELECT "key" FROM ${table}
      WHERE "key" >= ${grantKeyPrefix} AND "key" < ${grantKeyPrefix + timestamp(now + 1)}
      ORDER BY "key" LIMIT ${cleanupBatchSize}
    )
  ` })
  await payload.kv.set(grantKey(input, code, expiry), source)
  return code
}

export async function consumeWorkspaceHandoffGrant(
  payload: Payload,
  input: HandoffDestination & { code: string },
  now = Date.now(),
): Promise<WorkspaceHandoffSource | null> {
  const expiry = codeFormat.exec(input.code)?.[1]
  if (!expiry || Number(expiry) <= now) return null
  const { db } = payload
  // A single delete returns the grant to exactly one request. The key includes
  // the browser challenge and destination so a mismatch cannot spend the grant.
  const result = await db.execute({ drizzle: db.primaryDrizzle ?? db.drizzle, sql: sql`
    DELETE FROM ${db.tables.payload_kv}
    WHERE "key" = ${grantKey(input, input.code, expiry)}
    RETURNING "data"
  ` })
  const source = readSource((result.rows[0] as { data?: unknown } | undefined)?.data)
  return source && source.expiresAt > now ? source : null
}
