import { APIError, commitTransaction, createLocalReq, initTransaction, killTransaction, type Payload, type PayloadRequest } from 'payload'
import type { WebsiteText } from '../payload-types'
import { lockEditorialDocument } from './editorial-lock'
import { validateWarrantyTerms, type WarrantyTerms } from './warranty-content'
import { websiteTextPages } from './website-text'

const ROOMCHANG_CMS_HOST = 'roomchang.serviettelab.com'

async function boundRoomchangTenant(req: PayloadRequest) {
  const { docs } = await req.payload.find({ collection: 'tenants', where: { 'domains.domain': { equals: ROOMCHANG_CMS_HOST } },
    limit: 2, depth: 0, select: { slug: true }, overrideAccess: true, req })
  if (docs.length !== 1 || docs[0].slug !== 'roomchang') {
    throw new APIError('Bootstrap requires a uniquely bound Roomchang CMS host.', 403)
  }
  return docs[0].id
}

async function existingWebsiteTextPages(req: PayloadRequest, tenantID: number) {
  const existing = new Set<string>()
  // Parent and draft lookups each scope to the exact tenant. Include both so
  // the plan skips even parent rows whose saved draft has a different owner.
  for (const draft of [false, true]) {
    const { docs } = await req.payload.find({ collection: 'website-text', draft, depth: 0, pagination: false,
      locale: 'en', fallbackLocale: false, overrideAccess: true, req, select: { page: true },
      where: { and: [{ tenant: { equals: tenantID } }, { page: { in: websiteTextPages.map(page => page.page) } }] },
    })
    for (const doc of docs) existing.add(doc.page)
  }
  const pages = websiteTextPages.map(page => page.page)
  return { candidates: pages.filter(page => !existing.has(page)), skipped: pages.filter(page => existing.has(page)) }
}

async function getBootstrapActor(req: PayloadRequest, actorID: string | number | undefined, tenantID: number) {
  const actor = actorID === undefined ? null : await req.payload.findByID({ collection: 'users', id: actorID,
    depth: 0, disableErrors: true, overrideAccess: true, req })
  if (!actor || (!actor.roles.includes('super-admin') &&
      (!actor.roles.some(role => role === 'tenant-admin' || role === 'editor') ||
        !actor.tenants?.some(({ tenant }) => (typeof tenant === 'object' ? tenant?.id : tenant) === tenantID)))) {
    throw new APIError('Applying website text bootstrap requires an existing Roomchang staff actor.', 403)
  }
  return { ...actor, collection: 'users' as const }
}

/** Plan or create missing English drafts for the bound Roomchang tenant. */
export async function bootstrapRoomchangWebsiteText(payload: Payload, options: {
  host: string
  apply?: boolean
  actorID?: string | number
  warrantyTerms?: WarrantyTerms | null
}) {
  if (options.host !== ROOMCHANG_CMS_HOST) throw new APIError('Bootstrap requires the Roomchang CMS host.', 403)
  const req = await createLocalReq({ locale: 'en', fallbackLocale: false,
    req: { headers: new Headers({ host: options.host }) },
  }, payload)
  const apply = options.apply === true
  const created: string[] = []
  const tenantID = await boundRoomchangTenant(req)
  if (!apply) return { apply, tenantID, ...await existingWebsiteTextPages(req, tenantID), created }

  if (!await initTransaction(req)) throw new APIError('Website text bootstrap requires a write transaction.', 503)
  try {
    // Serialize bootstrap callers before checking candidates. The unique
    // tenant/page index also protects against an ordinary concurrent create.
    await lockEditorialDocument(req, 'tenants', tenantID)
    if (await boundRoomchangTenant(req) !== tenantID) throw new APIError('The Roomchang CMS host binding changed. Review it before applying.', 409)
    req.user = await getBootstrapActor(req, options.actorID, tenantID)
    const { candidates, skipped } = await existingWebsiteTextPages(req, tenantID)
    let warrantyCopy: { 'warranty.terms': WarrantyTerms | null } | undefined
    if (candidates.includes('warranty')) {
      const terms = options.warrantyTerms
      if (terms === undefined || validateWarrantyTerms(terms) !== true) {
        throw new APIError('Supply exact legacy warranty terms, or explicit null when no legacy terms exist.', 400)
      }
      warrantyCopy = { 'warranty.terms': structuredClone(terms) }
    }
    for (const page of candidates) {
      const doc = await payload.create({ collection: 'website-text', locale: 'en', fallbackLocale: false,
        draft: true, publishAllLocales: false, depth: 0, overrideAccess: false, req,
        data: { tenant: tenantID, page: page as WebsiteText['page'], _status: 'draft',
          copy: page === 'warranty' ? warrantyCopy : {},
        },
      })
      if (doc._status !== 'draft' || doc.tenant !== tenantID || doc.page !== page) {
        throw new APIError('Website text bootstrap expected an English draft for the verified tenant.', 500)
      }
      created.push(page)
    }
    await commitTransaction(req)
    return { apply, tenantID, candidates, created, skipped }
  } catch (error) {
    await killTransaction(req)
    throw error
  }
}
