import { createHash, randomUUID } from 'node:crypto'
import { APIError, commitTransaction, createLocalReq, initTransaction, killTransaction, type CollectionSlug, type Payload, type PayloadRequest } from 'payload'
import { getTenantByHost } from './get-tenant-by-host'
import { lockEditorialDocument } from './editorial-lock'
import { PRODUCTION_COLLECTIONS, PRODUCTION_LOCALES, readPublishedSnapshots, requirePublisher, writeProductionRelease } from './production-publishing'

/** Seed only missing release records. Applying never imports or updates editorial data or versions. */
export async function bootstrapProductionReleases(payload: Payload, options: { host: string; apply: boolean; publisherReq?: PayloadRequest }) {
  const tenant = await getTenantByHost(payload, options.host)
  if (!tenant || tenant.slug !== 'roomchang') throw new APIError('Bootstrap requires a configured Roomchang CMS host.', 403)
  const run = `bootstrap:${randomUUID()}`
  let candidates = 0; let created = 0; let skipped = 0
  const headers = new Headers({ host: options.host })
  const request = (publisher = false) => createLocalReq({ locale: 'en', req: { headers, user: publisher ? options.publisherReq?.user : null } }, payload)
  for (const collection of PRODUCTION_COLLECTIONS) {
    let page = 1
    for (;;) {
      const req = await request()
      // This is the same anonymously readable source as the tenant website, never a draft read.
      const result = await payload.find({ collection, where: { tenant: { equals: tenant.id } }, locale: 'en', fallbackLocale: false,
        draft: false, depth: 0, limit: 100, page, sort: 'id', overrideAccess: false, req })
      for (const doc of result.docs) {
        const existing = await payload.count({ collection: 'production-releases', where: { and: [
          { tenant: { equals: tenant.id } }, { docCollection: { equals: collection } }, { documentID: { equals: String(doc.id) } },
        ] }, overrideAccess: true, req })
        if (existing.totalDocs) { skipped++; continue }
        candidates++
        if (!options.apply) continue
        const writer = await request(true)
        const owned = await initTransaction(writer)
        try {
          if (await writer.transactionID == null) throw new APIError('Bootstrap requires release transactions.', 503)
          await lockEditorialDocument(writer, collection, doc.id)
          // HTTP bootstrap has exactly the native per-document publication permissions.
          const actorID = options.publisherReq ? await requirePublisher(writer, tenant, collection, doc.id) : run
          const underLock = await payload.count({ collection: 'production-releases', where: { and: [
            { tenant: { equals: tenant.id } }, { docCollection: { equals: collection } }, { documentID: { equals: String(doc.id) } },
          ] }, overrideAccess: true, req: writer })
          if (underLock.totalDocs) { skipped++; if (owned) await commitTransaction(writer); continue }
          const snapshots = await readPublishedSnapshots(writer, tenant.id, collection, doc.id)
          for (const locale of PRODUCTION_LOCALES) {
            if (snapshots[locale]) await writeProductionRelease(writer, { tenant: tenant.id, collection, id: doc.id, locale, action: 'bootstrap', actorID, snapshots })
          }
          if (owned) await commitTransaction(writer)
          if (Object.keys(snapshots).length) created++
        } catch (error) { if (owned) await killTransaction(writer); throw error }
      }
      if (!result.hasNextPage) break
      page++
    }
  }
  return { apply: options.apply, tenant: tenant.slug, candidates, created, skipped, run,
    tablesWritten: options.apply ? ['production_releases', 'production_release_events'] : [] }
}

/** Read-only preservation evidence includes raw parent rows, translations, drafts, versions and media. */
export async function editorialPreservationFingerprint(payload: Payload) {
  const result: Record<string, { documents: number; versions: number; sha256: string }> = {}
  for (const collection of [...PRODUCTION_COLLECTIONS, 'media', 'meanpack-websites'] as CollectionSlug[]) {
    const hash = createHash('sha256')
    let documents = 0; let versions = 0
    for (const kind of ['documents', 'versions'] as const) {
      if (kind === 'versions' && !payload.collections[collection].config.versions) continue
      let page = 1
      for (;;) {
        const req = await createLocalReq({ locale: 'all', fallbackLocale: false }, payload)
        const options = { collection, locale: 'all', req, sort: 'id', limit: 500, page, pagination: true }
        const rows = kind === 'versions' ? await payload.db.findVersions(options) : await payload.db.find(options)
        for (const doc of rows.docs) hash.update(JSON.stringify([kind, doc]))
        if (kind === 'versions') versions += rows.docs.length
        else documents += rows.docs.length
        if (!rows.hasNextPage) break
        page++
      }
    }
    result[collection] = { documents, versions, sha256: hash.digest('hex') }
  }
  return result
}
