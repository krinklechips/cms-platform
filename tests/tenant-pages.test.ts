import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { PayloadRequest } from 'payload'
import { canViewTenantPages, isPageWorkspace, readTenantPageInventory, tenantPagesHref } from '../src/lib/tenant-pages'

const manager = { collection: 'users', roles: ['super-admin'] }
const tenant = { id: 51, name: 'Roomchang', domains: [{ domain: 'roomchang.serviettelab.com' }],
  enabledCollections: ['pages', 'homepage', 'services', 'pricing-categories', 'pricing-items'] }

function fixture(collections: Record<string, object[]>, host = 'serviettelab.com', user: object | null = manager) {
  const calls: Record<string, unknown>[] = []
  const req = {
    headers: new Headers({ host }), user, query: {}, context: {},
    payload: {
      config: { routes: { admin: '/admin' } },
      async find({ req: _req, ...args }: { collection: string; req: PayloadRequest }) {
        calls.push(args)
        assert.ok(Object.hasOwn(collections, args.collection), `Unexpected read of ${args.collection}`)
        const docs = collections[args.collection]
        return { docs, totalDocs: docs.length }
      },
    },
  } as unknown as PayloadRequest
  return { req, calls }
}

test('the Pages view is manager-only on the platform host and recognizes two workspaces', () => {
  assert.ok(canViewTenantPages(fixture({}).req))
  assert.ok(!canViewTenantPages(fixture({}, 'serviettelab.com', { collection: 'users', roles: ['tenant-admin'] }).req))
  assert.ok(!canViewTenantPages(fixture({}, 'serviettelab.com', null).req))
  assert.ok(!canViewTenantPages(fixture({}, 'roomchang.serviettelab.com').req))
  assert.ok(isPageWorkspace('roomchang'))
  assert.ok(isPageWorkspace('wearenoch'))
  assert.ok(!isPageWorkspace('meanpack'))
  assert.equal(tenantPagesHref('roomchang', '/admin', 2), '/admin/tenant-pages?workspace=roomchang&customPage=2')
})

test('Roomchang lists its page routes and uses scoped, bounded metadata reads', async () => {
  const { req, calls } = fixture({
    tenants: [tenant],
    'website-text': [{ id: 14, page: 'facilities' }, { id: 15, page: 'privacy-policy' }],
    pages: [{ id: 22, title: 'Custom promotion', slug: 'promotion' }],
  })
  const result = await readTenantPageInventory(req, 'roomchang', 2)
  assert.ok(result)
  assert.equal(result.builtIn[0].key, 'home')
  assert.equal(result.builtIn.find(row => row.key === 'pricing')?.editors[0].href,
    'https://roomchang.serviettelab.com/admin/pricing')
  assert.deepEqual(result.builtIn.find(row => row.key === 'home')?.editors[0], {
    label: 'Home Hero', href: 'https://roomchang.serviettelab.com/admin/collections/homepage',
  })
  assert.equal(result.builtIn.find(row => row.key === 'facilities')?.editors[0].href,
    'https://roomchang.serviettelab.com/admin/collections/website-text/14')
  assert.match(result.builtIn.find(row => row.key === 'privacy-policy')?.editors[0].href ?? '', /locale=en/)
  assert.equal(result.builtIn.find(row => row.path === '/en/services/[slug]')?.editors[0].href,
    'https://roomchang.serviettelab.com/admin/collections/services')
  assert.equal(result.custom?.rows[0].path, '/en/promotion')
  assert.equal(result.custom?.rows[0].editors[0].href,
    'https://roomchang.serviettelab.com/admin/collections/pages/22')
  assert.equal(calls.length, 3)
  assert.ok(calls.every(call => call.overrideAccess === false && call.depth === 0 && call.select))
  assert.deepEqual(calls.find(call => call.collection === 'pages'), {
    user: manager, overrideAccess: false, depth: 0, collection: 'pages', where: { tenant: { equals: 51 } },
    locale: 'en', draft: true, page: 2, limit: 25, sort: ['title', 'id'], select: { title: true, slug: true },
  })
})

test('wearenoch links existing page editors and displays missing records without inventing links', async () => {
  const { req, calls } = fixture({
    tenants: [{ id: 72, name: 'ENOCH', domains: [{ domain: 'wearenoch.serviettelab.com' }] }],
    'enoch-pages': [{ id: 6, page: 'homepage' }, { id: 7, page: 'faq' }],
  })
  const result = await readTenantPageInventory(req, 'wearenoch')
  assert.ok(result)
  assert.deepEqual(result.builtIn.map(({ key, path }) => [key, path]),
    [['homepage', '/'], ['banner', '/'], ['about', '/about/'], ['faq', '/faq/']])
  assert.deepEqual(result.builtIn.find(row => row.key === 'about')?.editors, [])
  assert.equal(result.builtIn.find(row => row.key === 'faq')?.editors[0].href,
    'https://wearenoch.serviettelab.com/admin/collections/enoch-pages/7')
  assert.deepEqual(calls[1].where, { tenant: { equals: 72 } })
  assert.equal(result.custom, null)

  const misconfigured = fixture({ tenants: [{ ...tenant, domains: [{ domain: 'wearenoch.serviettelab.com' }] }] })
  assert.equal(await readTenantPageInventory(misconfigured.req, 'roomchang'), null)
  assert.equal(misconfigured.calls.length, 1)
})
