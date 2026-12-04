import type { Endpoint } from 'payload'
import { findEnochTenantID } from '../collections/EnochEditorial'

export const enochEditorialEndpoint: Endpoint = {
  path: '/enoch-editorial',
  method: 'get',
  handler: async ({ payload }) => {
    const tenant = await findEnochTenantID(payload)
    if (tenant == null) return Response.json({}, { headers: { 'Cache-Control': 'no-store' } })

    const { docs } = await payload.find({
      collection: 'enoch-pages',
      where: { and: [{ tenant: { equals: tenant } }, { _status: { equals: 'published' } }] },
      draft: false, overrideAccess: true, depth: 0, pagination: false, limit: 4,
    })
    const entries = docs.map((doc) => {
      const { page, eyebrow, title, intro, actionLabel, text, sections } = doc
      if (page === 'banner') return [page, { text }]
      if (page === 'homepage') return [page, { eyebrow, title, intro, actionLabel }]
      return [page, { title, intro, sections: sections?.map(({ heading, body }) => ({ heading, body })) }]
    })
    return Response.json(Object.fromEntries(entries), {
      headers: { 'Cache-Control': 'public, max-age=0, s-maxage=30, stale-while-revalidate=60' },
    })
  },
}
