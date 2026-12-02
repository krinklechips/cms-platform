import assert from 'node:assert/strict'
import { test } from 'node:test'
import { queueRoomchangProductionRefresh } from '../src/lib/production-revalidation'

test('notifies only the fixed production cache receiver with the released collection', async t => {
  const key = 'ROOMCHANG_PRODUCTION_REVALIDATE_SECRET'
  const secret = process.env[key]
  t.after(() => {
    if (secret === undefined) delete process.env[key]
    else process.env[key] = secret
  })
  const request = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 204 }))
  const pending: (() => Promise<void>)[] = []
  const schedule = (task: () => Promise<void>) => { pending.push(task) }

  delete process.env[key]
  queueRoomchangProductionRefresh('homepage', schedule)
  assert.equal(pending.length, 0)

  process.env[key] = 'fixture-secret'
  queueRoomchangProductionRefresh('homepage', schedule)
  assert.equal(pending.length, 1)
  assert.equal(request.mock.callCount(), 0)
  await pending[0]()
  const [url, options] = request.mock.calls[0].arguments as unknown as [string, RequestInit]
  assert.equal(url, 'https://www.roomchang.com/api/revalidate-production')
  assert.equal(options.method, 'POST')
  assert.equal(options.redirect, 'error')
  assert.deepEqual(options.headers, { Authorization: 'Bearer fixture-secret', 'Content-Type': 'application/json' })
  assert.deepEqual(JSON.parse(String(options.body)), { collection: 'homepage' })
  assert.ok(options.signal instanceof AbortSignal)

  const warning = t.mock.method(console, 'warn', () => {})
  request.mock.mockImplementation(async () => new Response(null, { status: 503 }))
  await pending[0]()
  request.mock.mockImplementation(async () => { throw new Error('Network unavailable') })
  await pending[0]()
  queueRoomchangProductionRefresh('homepage', () => { throw new Error('No request context') })
  assert.equal(warning.mock.callCount(), 3)
})
