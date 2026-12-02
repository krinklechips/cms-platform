import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { allocatePageAddress } from '../src/lib/page-addresses'
import { hashJSON } from '../src/lib/live-content-refresh'
import { hasMeanpackDraftChanges } from '../src/lib/meanpack-draft-state'

test('canonical refresh and recovery hashes retain their existing Unicode key ordering', async () => {
  const row = { '\ue000': 6, '😀': 5, é: 4, a: 3, _: 2, A: 1 }
  // Pinned from UTF-8 bytes of {"A":1,"_":2,"a":3,"é":4,"😀":5,"\ue000":6}.
  assert.equal(hashJSON(row), 'a9631749ff8db3d380561ecc59bd2a90a6bfa1bec1e8a642753f956647b0d879')
  const { fingerprintRows } = await import('../scripts/lib/recovery-safety.mjs')
  assert.deepEqual(fingerprintRows([row]), { count: 1, sha256: '80f62b3482157621f75eb8e84641a7562c3943ba2fda566c0eaafba53b5c01dd' })
})

test('Meanpack draft comparison ignores key order and publication metadata, retaining content differences', () => {
  const published = { _status: 'published', title: { é: 'One', a: 'Two' }, updatedAt: 'old' }
  assert.equal(hasMeanpackDraftChanges({ title: { a: 'Two', é: 'One' }, _status: 'draft', updatedAt: 'new' }, published), false)
  assert.equal(hasMeanpackDraftChanges({ title: { a: 'Changed', é: 'One' } }, published), true)
})

test('generated page addresses retain collapsed separators and accent normalization', async () => {
  const req = { payload: { db: { name: 'fixture' }, collections: {}, find: async () => ({ totalDocs: 0 }) } } as never
  for (const [title, slug] of [['--- Patient --- Information ---', 'patient-information'], ['  Café___Care -- ', 'cafecare'], ['---', 'page']]) {
    const result = await allocatePageAddress({ data: { tenant: 1, title }, req, operation: 'create' } as never)
    assert.equal(result.slug, slug)
  }
})

function overlapFixture(cleanupError?: Error) {
  const url = new URL('../scripts/verify-editorial-concurrency.ts', import.meta.url)
  const source = ts.createSourceFile(url.pathname, readFileSync(url, 'utf8'), ts.ScriptTarget.Latest, true)
  let callback: ts.Expression | undefined
  const visit = (node: ts.Node) => {
    if (ts.isVariableDeclaration(node) && node.name.getText(source) === 'overlap') callback = node.initializer
    ts.forEachChild(node, visit)
  }
  visit(source)
  assert.ok(callback, 'Exercise the actual concurrency fixture cleanup')
  const compiled = ts.transpileModule(`return (${callback.getText(source)})`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText
  const deferred = () => ({ promise: Promise.resolve(), resolve() {} })
  const bounded = (promise: Promise<unknown>, label: string) => {
    if (cleanupError && label === 'writers complete after lock release') throw cleanupError
    return promise
  }
  return new Function('assert', 'deferred', 'bounded', 'observer', 'delay', 'schema', `let gate; ${compiled}`)(
    assert, deferred, bounded, { query: async () => ({ rowCount: 0 }) }, async () => {}, 'preservation_fixture',
  ) as (first: () => Promise<unknown>, second: () => Promise<unknown>, secondIsUpdate: boolean) => Promise<void>
}

test('concurrency fixture reports its original assertion and both failed writers', async () => {
  const first = new Error('first writer failed')
  const second = new Error('second writer failed')
  await assert.rejects(overlapFixture()(() => Promise.reject(first), () => Promise.reject(second), false), error => {
    assert.ok(error instanceof AggregateError)
    assert.match(String(error.errors[0]), /Second writer must block/)
    assert.deepEqual(error.errors.slice(1), [first, second])
    return true
  })
})

test('concurrency fixture retains the original assertion when writer cleanup times out', async () => {
  const cleanup = new Error('cleanup timed out')
  await assert.rejects(overlapFixture(cleanup)(async () => {}, async () => {}, false), error => {
    assert.ok(error instanceof AggregateError)
    assert.match(String(error.errors[0]), /Second writer must block/)
    assert.equal(error.errors[1], cleanup)
    return true
  })
})

test('preview URL construction stays bounded for a long non-trailing slash run', () => {
  const result = spawnSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', `
    import { getPreviewUrl } from './src/lib/preview-routes.ts'
    process.env.DUMMY_SITE_URL = 'https://preview.example.test/' + '/'.repeat(200000) + 'asset'
    process.env.DUMMY_SITE_TENANT_ID = '1'
    delete process.env.PREVIEW_SECRET
    const req = { context: {}, user: { roles: ['editor'], tenants: [{ tenant: 1 }] },
      payload: { findByID: async () => ({ id: 7, tenant: 1 }) } }
    const actual = await getPreviewUrl({ data: { id: 7, slug: 'implant' }, locale: { code: 'en' }, collectionConfig: { slug: 'services' }, req })
    if (actual !== process.env.DUMMY_SITE_URL + '/en/services/implant') throw new Error('Preview destination changed')
  `], { cwd: fileURLToPath(new URL('..', import.meta.url)), encoding: 'utf8', timeout: 5000 })
  assert.equal(result.error, undefined, result.error?.message)
  assert.equal(result.status, 0, result.stderr)
})
