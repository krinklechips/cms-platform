import assert from 'node:assert/strict'
import { test } from 'node:test'
import { queueRoomchangPublicationsRefresh } from '../src/lib/publications-revalidation'

test('schedules only safe Roomchang Publications notifications with no content in the request', async (t) => {
  const secretKey = 'ROOMCHANG_PUBLICATIONS_REVALIDATE_SECRET'
  const tenantKey = 'ROOMCHANG_PUBLICATIONS_TENANT_ID'
  const original = { [secretKey]: process.env[secretKey], [tenantKey]: process.env[tenantKey] }
  t.after(() => {
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  })
  process.env[secretKey] = 'fixture-secret'
  process.env[tenantKey] = '1'
  const calls: { url: string; init?: RequestInit }[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, init?: RequestInit) => {
    calls.push({ url, init })
    return new Response(null, { status: 200 })
  })
  const afterResponse: (() => Promise<void>)[] = []
  const queue = (collection: string, tenant: number, action: string, status?: string) =>
    queueRoomchangPublicationsRefresh(collection, tenant, action, status, work => { afterResponse.push(work) })
  queue('publications', 1, 'draft')
  queue('publications', 1, 'restore')
  queue('publications', 1, 'create', 'draft')
  queue('publications', 2, 'publish')
  queue('services', 1, 'publish')
  queue('website-text', 1, 'draft')
  queue('website-text', 2, 'publish')
  assert.equal(afterResponse.length, 0)
  queue('publications', 1, 'publish')
  queue('publications', 1, 'unpublish')
  queue('publications', 1, 'create', 'published')
  queue('publications', 1, 'delete')
  queue('website-text', 1, 'publish')
  queue('website-text', 1, 'unpublish')
  assert.equal(afterResponse.length, 6)
  assert.equal(calls.length, 0)
  await afterResponse[0]()
  assert.equal(calls.length, 1)
  assert.equal(calls[0].url, 'https://roomchang-sandbox.vercel.app/api/revalidate-publications')
  assert.equal(calls[0].init?.method, 'POST')
  assert.deepEqual(calls[0].init?.headers, { Authorization: 'Bearer fixture-secret' })
  assert.equal(calls[0].init?.redirect, 'error')
  assert.equal(calls[0].init?.body, undefined)
  assert.ok(calls[0].init?.signal instanceof AbortSignal)
})
