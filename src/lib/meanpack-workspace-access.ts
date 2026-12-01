import { createLocalReq, type Payload, type TypedUser } from 'payload'
import type { MeanpackWebsite } from '../payload-types'
type WorkspaceTenant = { id: string | number; slug: string; enabledCollections: string[] }

export async function readMeanpackWebsite(payload: Payload, tenant: WorkspaceTenant, user: TypedUser | null): Promise<MeanpackWebsite | null> {
  if (tenant.slug !== 'meanpack' || !tenant.enabledCollections.includes('meanpack-websites') || !user) return null
  try {
    const { docs } = await payload.find({ collection: 'meanpack-websites', where: { tenant: { equals: tenant.id } },
      draft: true, fallbackLocale: false, depth: 0, limit: 2, overrideAccess: false, user })
    if (docs.length !== 1) return null
    const doc = docs[0]
    const owner = typeof doc.tenant === 'object' ? doc.tenant?.id : doc.tenant
    if (String(owner) !== String(tenant.id)) return null
    const parent = await payload.findByID({ collection: 'meanpack-websites', id: doc.id, draft: false,
      fallbackLocale: false, depth: 0, overrideAccess: false, user })
    const parentOwner = typeof parent.tenant === 'object' ? parent.tenant?.id : parent.tenant
    if (String(parentOwner) !== String(tenant.id)) return null
    const req = await createLocalReq({ user, depth: 0, fallbackLocale: false }, payload)
    const allowed = await payload.collections['meanpack-websites'].config.access.update({ id: doc.id, req })
    if (!allowed) return null
    if (typeof allowed === 'object') {
      const result = await payload.count({ collection: 'meanpack-websites', where: { and: [{ id: { equals: doc.id } }, allowed] }, overrideAccess: false, user, req })
      if (!result.totalDocs) return null
    }
    return doc
  } catch { return null }
}
