import assert from 'node:assert/strict'
import test from 'node:test'
import type { PayloadRequest } from 'payload'
import { dentalInventoryEndpoint, dentalSiteContentEndpoint } from '../src/lib/dental-content-api'
import { dentalCollections } from '../src/lib/dental-workspaces'
import { erpnextInventoryConfig, readERPNextStock } from '../src/lib/erpnext-inventory'

const tenant = { id: 3, slug: 'topline', enabledCollections: [...dentalCollections] }

test('the website feed selects published content from the host and omits internal product fields', async () => {
  const calls: unknown[] = []
  const response = await dentalSiteContentEndpoint.handler({
    headers: new Headers({ Origin: 'https://www.toplinedental.com.my' }),
    context: { hostTenant: tenant },
    payload: { find: async (options: { collection: string }) => {
      calls.push(options)
      return { docs: options.collection === 'dental-products' ? [
        { productCode: 'fixture', name: 'Test product', erpItemCode: 'private-code' },
      ] : [] }
    } },
  } as unknown as PayloadRequest)
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), 'https://www.toplinedental.com.my')
  assert.equal(calls.length, 2)
  for (const call of calls) assert.deepEqual((call as { where: unknown }).where, {
    tenant: { equals: tenant.id }, _status: { equals: 'published' },
  })
  assert.equal((await response.json()).products[0].erpItemCode, undefined)

  const foreign = await dentalSiteContentEndpoint.handler({
    headers: new Headers({ Origin: 'https://macadent.com.my' }),
    context: { hostTenant: tenant },
    payload: { find: async () => assert.fail('Foreign origin must not load records') },
  } as unknown as PayloadRequest)
  assert.equal(foreign.status, 404)
  assert.equal(foreign.headers.get('Access-Control-Allow-Origin'), null)
})

test('inventory requires both an admin role and access to the workspace', async () => {
  for (const user of [null, { roles: ['editor'], tenants: [{ tenant: 3 }] },
    { roles: ['tenant-admin'], tenants: [{ tenant: 4 }] }]) {
    const response = await dentalInventoryEndpoint.handler({
      user, context: { hostTenant: tenant }, routeParams: { id: '1' },
      payload: { find: async () => assert.fail('Denied users must not query the product') },
    } as unknown as PayloadRequest)
    assert.equal(response.status, 403)
  }
})

test('ERPNext queries only the exact item and warehouse and accepts a real zero', async () => {
  const config = erpnextInventoryConfig('topline', {
    TOPLINE_ERPNEXT_ORIGIN: 'https://stock.example.com', TOPLINE_ERPNEXT_API_KEY: 'key',
    TOPLINE_ERPNEXT_API_SECRET: 'secret', TOPLINE_ERPNEXT_WAREHOUSE: 'Retail - T',
  })
  assert.ok(config)
  assert.equal(erpnextInventoryConfig('macadent', { TOPLINE_ERPNEXT_ORIGIN: config.origin }), null)
  const request: typeof fetch = async (url, init) => {
    assert.ok(url instanceof URL)
    assert.equal(url.href.split('?')[0], 'https://stock.example.com/api/resource/Bin')
    assert.deepEqual(JSON.parse(url.searchParams.get('filters')!), [
      ['item_code', '=', 'ABC-1'], ['warehouse', '=', 'Retail - T'],
    ])
    assert.equal(new Headers(init?.headers).get('Authorization'), 'token key:secret')
    assert.equal(init?.redirect, 'error')
    return Response.json({ data: [{ item_code: 'ABC-1', warehouse: 'Retail - T', actual_qty: 0, stock_uom: 'Unit' }] })
  }
  const result = await readERPNextStock(config, 'ABC-1', request)
  assert.equal(result.state, 'stock')
  if (result.state === 'stock') assert.equal(result.quantity, 0)
  assert.deepEqual(await readERPNextStock(config, 'ABC-1', async () => Response.json({ data: [] })), {
    state: 'no-stock-record',
  })
  await assert.rejects(readERPNextStock(config, 'ABC-1', async () => Response.json({
    data: [{ item_code: 'ABC-1', warehouse: 'Foreign - F', actual_qty: 123 }],
  })), /unexpected stock/)
})
