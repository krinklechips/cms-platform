import type { Endpoint, PayloadRequest } from 'payload'
import { isInventoryAdmin } from '../collections/DentalWebsiteContent'
import { DENTAL_PAGES, DENTAL_PRODUCTS, getDentalWorkspace } from './dental-workspaces'
import { erpnextInventoryConfig, readERPNextStock } from './erpnext-inventory'
import { getHostTenant } from './host-scope'
import { hasWorkspaceMembership } from './meanpack-workspace'

const privateHeaders = { 'Cache-Control': 'private, no-store' }

export const dentalSiteContentEndpoint: Endpoint = {
  path: '/dental-site-content',
  method: 'get',
  handler: async (req: PayloadRequest) => {
    const tenant = await getHostTenant(req)
    const workspace = getDentalWorkspace(tenant?.slug)
    const origin = req.headers.get('origin')
    const headers: Record<string, string> = { ...privateHeaders, Vary: 'Origin' }
    if (workspace && origin && workspace.origins.some(value => value === origin)) {
      headers['Access-Control-Allow-Origin'] = origin
    }
    if (!tenant || !workspace || (origin && !headers['Access-Control-Allow-Origin']) ||
        !tenant.enabledCollections.includes(DENTAL_PRODUCTS) || !tenant.enabledCollections.includes(DENTAL_PAGES)) {
      return Response.json({ error: 'Website content is unavailable.' }, { status: 404, headers })
    }
    const where = { tenant: { equals: tenant.id }, _status: { equals: 'published' } }
    const [pages, products] = await Promise.all([
      req.payload.find({ collection: DENTAL_PAGES, where, draft: false, depth: 0, limit: 20,
        select: { websitePage: true, heading: true, introduction: true } }),
      req.payload.find({ collection: DENTAL_PRODUCTS, where, draft: false, depth: 1, limit: 500,
        select: { productCode: true, name: true, description: true, category: true, subcategory: true, brand: true,
          image: true, specifications: true, searchTags: true, priceFrom: true, featured: true, showOnWebsite: true },
        populate: { media: { url: true } } }),
    ])
    if (pages.hasNextPage || products.hasNextPage) {
      return Response.json({ error: 'Website content exceeds the supported feed size.' }, { status: 503, headers })
    }
    return Response.json({
      pages: pages.docs.map(({ websitePage, heading, introduction }) => ({ page: websitePage, heading, introduction })),
      products: products.docs.map(({ productCode, name, description, category, subcategory, brand, image,
        specifications, searchTags, priceFrom, featured, showOnWebsite }) => ({
        productCode, name, description, category, subcategory, brand, specifications, searchTags, priceFrom,
        featured, showOnWebsite, image: typeof image === 'object' && image?.url ? image.url : null,
      })),
    }, { headers })
  },
}

export const dentalInventoryEndpoint: Endpoint = {
  path: '/dental-inventory/:id',
  method: 'get',
  handler: async (req) => {
    const reply = (body: object, status = 200) => Response.json(body, { status, headers: privateHeaders })
    if (!isInventoryAdmin(req.user)) return reply({ error: 'Inventory requires a tenant administrator.' }, 403)
    const tenant = await getHostTenant(req)
    if (!tenant || !getDentalWorkspace(tenant.slug) || !tenant.enabledCollections.includes(DENTAL_PRODUCTS)
        || !hasWorkspaceMembership(tenant, req.user)) return reply({ error: 'Inventory is unavailable here.' }, 403)
    const id = req.routeParams?.id
    if (typeof id !== 'string' || !/^[1-9][0-9]*$/.test(id) || !Number.isSafeInteger(Number(id))) {
      return reply({ error: 'Invalid product.' }, 400)
    }
    const { docs: [product] } = await req.payload.find({
      collection: DENTAL_PRODUCTS, draft: true, depth: 0, limit: 1, user: req.user, overrideAccess: false, req,
      where: { id: { equals: Number(id) }, tenant: { equals: tenant.id } },
      select: { tenant: true, erpItemCode: true },
    })
    if (!product || String(product.tenant) !== String(tenant.id)) return reply({ error: 'Product not found.' }, 404)
    const itemCode = product.erpItemCode?.trim()
    if (!itemCode) return reply({ state: 'unlinked' })
    try {
      const config = erpnextInventoryConfig(tenant.slug)
      if (!config) return reply({ state: 'unconfigured' })
      return reply(await readERPNextStock(config, itemCode))
    } catch (error) {
      req.payload.logger.warn({ tenant: tenant.slug, product: product.id, message: error instanceof Error ? error.name : 'Error' }, 'ERPNext stock check failed')
      return reply({ error: 'ERPNext stock could not be checked. Retry or ask your CMS administrator.' }, 502)
    }
  },
}
