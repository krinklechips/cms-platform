import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { sqliteAdapter } from '@payloadcms/db-sqlite'
import { buildConfig, getPayload } from 'payload'
import { consumeWorkspaceHandoffGrant, issueWorkspaceHandoffGrant } from '../src/lib/workspace-handoff-grants'

test('workspace handoff grants are bound, time-limited and consumed exactly once', { timeout: 60_000 }, async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'workspace-handoff-grants-'))
  const payload = await getPayload({ key: randomUUID(), config: buildConfig({
    secret: 'isolated-handoff-grant-fixture', telemetry: false, typescript: { autoGenerate: false },
    db: sqliteAdapter({ client: { url: `file:${path.join(dir, 'fixture.db')}` } }),
    collections: [{ slug: 'users', auth: true, fields: [] }],
  }) })
  t.after(async () => { await payload.destroy(); await rm(dir, { recursive: true, force: true }) })

  const now = 1_800_000_000_000
  const destination = {
    challenge: randomBytes(32).toString('base64url'),
    origin: 'https://roomchang.serviettelab.com',
    tenantId: 1,
  }
  const source = { userId: 7, sourceSessionId: randomUUID(), expiresAt: now + 2 * 60 * 60 * 1000 }
  const issue = (time = now, auth = source) => issueWorkspaceHandoffGrant(payload, { ...destination, source: auth }, time)
  const consume = (code: string, time = now, binding = destination) =>
    consumeWorkspaceHandoffGrant(payload, { ...binding, code }, time)

  await t.test('mismatched context leaves the correct grant available', async () => {
    const code = await issue()
    assert.ok(code)
    const keys = await payload.kv.keys()
    assert.equal(keys.length, 1)
    assert.ok(!keys[0].includes(code))
    assert.deepEqual(await payload.kv.get(keys[0]), source)
    assert.equal(await consume(code, now, { ...destination, challenge: randomBytes(32).toString('base64url') }), null)
    assert.equal(await consume(code, now, { ...destination, origin: 'https://wearenoch.serviettelab.com' }), null)
    assert.equal(await consume(code, now, { ...destination, tenantId: 2 }), null)
    assert.deepEqual(await consume(code), source)
    assert.equal(await consume(code), null)
  })

  await t.test('only one concurrent request receives the source session', async () => {
    const code = await issue()
    assert.ok(code)
    const attempts = await Promise.all(Array.from({ length: 12 }, () => consume(code)))
    assert.deepEqual(attempts.filter(Boolean), [source])
  })

  await t.test('expiry never outlives either the grant or its source session', async () => {
    const expired = await issue(now - 60_000)
    const barelyValid = await issue(now - 59_999)
    const sourceExpiring = await issue(now, { ...source, expiresAt: now + 1 })
    assert.ok(expired && barelyValid && sourceExpiring)
    assert.equal(await consume(expired), null)
    assert.deepEqual(await consume(barelyValid), source)
    assert.equal(await consume(sourceExpiring, now + 1), null)
    assert.equal(await issue(now, { ...source, expiresAt: now }), null)
  })

  await t.test('cleanup removes expired grants and preserves active grants and unrelated KV data', async () => {
    await payload.kv.set('other-app-key', { keep: true })
    const expired = await issue(now)
    const active = await issue(now + 59_999)
    const newGrant = await issue(now + 60_000)
    assert.ok(expired && active && newGrant)
    assert.equal((await payload.kv.keys()).length, 3)
    assert.deepEqual(await payload.kv.get('other-app-key'), { keep: true })
    assert.deepEqual(await consume(active, now + 60_000), source)
    assert.deepEqual(await consume(newGrant, now + 60_000), source)
  })
})
