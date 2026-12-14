import { getDentalWorkspace } from './dental-workspaces'

type Environment = Record<string, string | undefined>

export function erpnextInventoryConfig(slug: string, env: Environment = process.env) {
  const workspace = getDentalWorkspace(slug)
  if (!workspace) return null
  const prefix = workspace.envPrefix
  const origin = env[`${prefix}_ERPNEXT_ORIGIN`]?.trim()
  const key = env[`${prefix}_ERPNEXT_API_KEY`]?.trim()
  const secret = env[`${prefix}_ERPNEXT_API_SECRET`]?.trim()
  const warehouse = env[`${prefix}_ERPNEXT_WAREHOUSE`]?.trim()
  if (!origin || !key || !secret || !warehouse) return null
  const url = new URL(origin)
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('ERPNext origin must be an HTTPS origin.')
  }
  return { origin: url.origin, key, secret, warehouse }
}

export async function readERPNextStock(
  config: NonNullable<ReturnType<typeof erpnextInventoryConfig>>,
  itemCode: string,
  request = fetch,
) {
  const url = new URL('/api/resource/Bin', config.origin)
  url.searchParams.set('fields', JSON.stringify(['item_code', 'warehouse', 'actual_qty', 'stock_uom']))
  url.searchParams.set('filters', JSON.stringify([
    ['item_code', '=', itemCode],
    ['warehouse', '=', config.warehouse],
  ]))
  url.searchParams.set('limit_page_length', '2')
  const response = await request(url, {
    headers: { Accept: 'application/json', Authorization: `token ${config.key}:${config.secret}` },
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.timeout(6000),
  })
  if (!response.ok) throw new Error(`ERPNext returned HTTP ${response.status}`)
  const body: { data?: unknown } = await response.json()
  if (!Array.isArray(body.data)) throw new Error('ERPNext returned an invalid stock response')
  if (body.data.length === 0) return { state: 'no-stock-record' as const }
  const [row] = body.data
  if (body.data.length !== 1 || row?.item_code !== itemCode || row.warehouse !== config.warehouse
      || typeof row.actual_qty !== 'number' || !Number.isFinite(row.actual_qty)) {
    throw new Error('ERPNext returned unexpected stock data')
  }
  return {
    state: 'stock' as const,
    quantity: row.actual_qty,
    unit: typeof row.stock_uom === 'string' ? row.stock_uom : '',
    warehouse: config.warehouse,
    checkedAt: new Date().toISOString(),
  }
}
