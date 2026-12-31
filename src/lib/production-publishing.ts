import { createHash } from 'node:crypto'
import type { PostgresAdapter } from '@payloadcms/db-postgres'
import { APIError, commitTransaction, docAccessOperation, initTransaction, killTransaction, type CollectionSlug, type Endpoint, type Field, type PayloadRequest, type Where } from 'payload'
import { CONTENT_COLLECTION_SLUGS, isCollectionEntitled } from './content-collections'
import { getHostTenant } from './host-scope'
import { getTenantIdentityByHost } from './get-tenant-by-host'
import { lockEditorialDocument, canonicalEditorialID } from './editorial-lock'
import { cmsRequestHost, allowCMSBrowserWrite } from './cms-browser-security'
import { getRoomchangPreviewPath } from './preview-routes'
import { queueRoomchangProductionRefresh } from './production-revalidation'
import { isSharedWebsiteTextPage, websiteTextPage, validateWebsiteCopy } from './website-text'

type Doc = Record<string, unknown>
type ID = string | number
export const PRODUCTION_LOCALES = ['en', 'kh', 'cn'] as const
type Locale = typeof PRODUCTION_LOCALES[number]
export const PRODUCTION_COLLECTIONS = CONTENT_COLLECTION_SLUGS.filter(slug => !['meanpack-websites', 'enquiries', 'booking-slots'].includes(slug))
const object = (value: unknown): Doc => value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Doc : {}
const idOf = (value: unknown): unknown => object(value).id ?? value
const cloneReq = (req: PayloadRequest, user = req.user): PayloadRequest => Object.assign(Object.create(req), req, { user, context: { ...req.context } })
const privateHeaders = { 'Cache-Control': 'private, no-store', Vary: 'Cookie, Authorization' }
const json = (data: unknown) => Response.json(data, { headers: privateHeaders })
const revision = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')

function collectionOf(req: PayloadRequest): CollectionSlug {
  const collection = String(req.routeParams?.collection ?? '')
  if (!(PRODUCTION_COLLECTIONS as readonly string[]).includes(collection)) throw new APIError('Unsupported production collection.', 400)
  return collection as CollectionSlug
}
function localeOf(req: PayloadRequest, allowAll = false): Locale | 'all' {
  const locale = req.searchParams?.get('locale') ?? 'en'
  if (!PRODUCTION_LOCALES.includes(locale as Locale) && !(allowAll && locale === 'all')) throw new APIError('Unsupported production locale.', 400)
  return locale as Locale | 'all'
}
function requireRoomchangTenant<T extends { slug: string }>(tenant: T | null): T {
  if (tenant?.slug !== 'roomchang') throw new APIError('Production publishing requires the Roomchang workspace host.', 403)
  return tenant
}

async function roomchang(req: PayloadRequest) {
  return requireRoomchangTenant(await getHostTenant(req))
}

/** Keep only public content. Populated tenant metadata and concurrency tokens never enter a release. */
function publicSnapshot(input: unknown, tenant: ID, publicCopyKeys?: ReadonlySet<string>): unknown {
  if (Array.isArray(input)) return input.map(value => publicSnapshot(value, tenant))
  if (input === null || typeof input !== 'object') return input
  const doc = object(input)
  if (doc.tenant != null && String(idOf(doc.tenant)) !== String(tenant)) return null
  const result: Doc = {}
  for (const [key, value] of Object.entries(doc)) {
    if (key === '_editorialRevision' || (/password|secret|token|salt|hash|actor|authorization|credential/i.test(key) && !publicCopyKeys?.has(key)) || ['__proto__', 'constructor', 'prototype'].includes(key)) continue
    result[key] = key === 'tenant' ? tenant : publicSnapshot(value, tenant)
  }
  return result
}

function fieldsOf(fields: Field[]): Field[] {
  return fields.flatMap(field => field.type === 'tabs' ? field.tabs.flatMap(tab => 'name' in tab && tab.name
    ? [{ name: tab.name, type: 'group', localized: tab.localized, fields: tab.fields } as Field] : fieldsOf(tab.fields))
    : !('name' in field) && 'fields' in field ? fieldsOf(field.fields) : [field])
}

/** A fresh shared container supplies its shape; other languages keep localized values by stable row ID. */
function preserveLocalized(fields: Field[], fresh: Doc, previous: Doc, req: PayloadRequest): Doc {
  const next = structuredClone(fresh)
  for (const field of fieldsOf(fields)) {
    if (!('name' in field) || !field.name || field.type === 'ui') continue
    const name = field.name
    if ('localized' in field && field.localized) {
      next[name] = structuredClone(previous[name] ?? null)
    } else if (field.type === 'group') {
      next[name] = preserveLocalized(field.fields, object(fresh[name]), object(previous[name]), req)
    } else if (field.type === 'array' || field.type === 'blocks') {
      const oldRows = Array.isArray(previous[name]) ? previous[name] as Doc[] : []
      next[name] = (Array.isArray(fresh[name]) ? fresh[name] as Doc[] : []).map(row => {
        const old = oldRows.find(item => row.id != null && String(item.id) === String(row.id)) ?? {}
        const schema = field.type === 'array' ? field.fields
          : (field.blockReferences ?? field.blocks).map(block => typeof block === 'string' ? req.payload.blocks[block] : block)
            .find(block => block?.slug === row.blockType)?.fields ?? []
        return preserveLocalized(schema, row, old, req)
      })
    }
  }
  return next
}

/** Reconstruct Payload's locale=all shape from frozen per-language documents. */
function allLocales(fields: Field[], snapshots: Doc, req: PayloadRequest): Doc {
  const first = PRODUCTION_LOCALES.map(locale => object(snapshots[locale])).find(doc => doc.id != null) ?? {}
  const result = structuredClone(first)
  for (const field of fieldsOf(fields)) {
    if (!('name' in field) || !field.name || field.type === 'ui') continue
    const name = field.name
    if (!(name in first)) continue
    if ('localized' in field && field.localized) result[name] = Object.fromEntries(PRODUCTION_LOCALES.map(locale => [locale, object(snapshots[locale])[name] ?? null]))
    else if (field.type === 'group') result[name] = allLocales(field.fields, Object.fromEntries(PRODUCTION_LOCALES.map(locale => [locale, object(snapshots[locale])[name]])), req)
    else if (field.type === 'array' || field.type === 'blocks') result[name] = (Array.isArray(first[name]) ? first[name] as Doc[] : []).map(row => {
      const schema = field.type === 'array' ? field.fields : (field.blockReferences ?? field.blocks)
        .map(block => typeof block === 'string' ? req.payload.blocks[block] : block).find(block => block?.slug === row.blockType)?.fields ?? []
      return allLocales(schema, Object.fromEntries(PRODUCTION_LOCALES.map(locale => [locale,
        (Array.isArray(object(snapshots[locale])[name]) ? object(snapshots[locale])[name] as Doc[] : []).find(item => String(item.id) === String(row.id))])), req)
    })
    else if ((field.type === 'relationship' || field.type === 'upload') && typeof field.relationTo === 'string') {
      const schema = req.payload.collections[field.relationTo]?.config.fields ?? []
      if (first[name] && typeof first[name] === 'object' && !Array.isArray(first[name])) result[name] = allLocales(schema,
        Object.fromEntries(PRODUCTION_LOCALES.map(locale => [locale, object(snapshots[locale])[name]])), req)
    }
  }
  return result
}

const releaseWhere = (tenant: ID, collection: string, id?: ID): Where => ({ and: [
  { tenant: { equals: tenant } }, { docCollection: { equals: collection } }, ...(id == null ? [] : [{ documentID: { equals: String(id) } }]),
] })
async function readRelease(req: PayloadRequest, tenant: ID, collection: string, id: ID) {
  return (await req.payload.find({ collection: 'production-releases', where: releaseWhere(tenant, collection, id), limit: 1, depth: 0,
    overrideAccess: true, req: cloneReq(req) })).docs[0]
}

/** Trusted published data is reread with anonymous access, never from request data or latest drafts. */
export async function readPublishedSnapshots(req: PayloadRequest, tenant: ID, collection: CollectionSlug, id: ID): Promise<Doc> {
  const snapshots: Doc = {}
  for (const locale of PRODUCTION_LOCALES) {
    const source = await req.payload.find({ collection, where: { and: [{ id: { equals: id } }, { tenant: { equals: tenant } }] },
      locale, fallbackLocale: false, depth: 1, draft: false, limit: 1, overrideAccess: false, req: cloneReq(req, null) })
    const doc = source.docs[0]
    if (doc && object(doc)._status === 'published') {
      const definition = collection === 'website-text' ? websiteTextPage(object(doc).page) : undefined
      if (collection === 'website-text' && !definition) throw new APIError('Choose a valid page before publishing this saved sandbox text.', 409)
      if (definition?.shared && locale !== 'en') continue
      if (definition?.page === 'warranty' && !Object.hasOwn(object(object(doc).copy), 'warranty.terms')) {
        throw new APIError('Enter the warranty terms or mark them unavailable before publishing.', 409)
      }
      if (definition) {
        const valid = validateWebsiteCopy(definition.page, object(doc).copy, locale)
        if (valid !== true) throw new APIError(`The saved sandbox text is invalid: ${valid}`, 409)
      }
      const snapshot = object(publicSnapshot(doc, tenant))
      // Department titles have their own release. A doctor must not carry an embedded sandbox title into production.
      if (collection === 'doctors' && snapshot.doctorDepartment != null) {
        snapshot.doctorDepartment = idOf(snapshot.doctorDepartment)
      }
      const copy = object(doc).copy
      // Validated registry keys describe public copy, including portrait.credentials.
      // Retain source ordering/nulls so unchanged records keep their revision hash.
      if (definition && copy !== null && typeof copy === 'object' && !Array.isArray(copy)) {
        snapshot.copy = publicSnapshot(copy, tenant, new Set(definition.fields.map(field => field.key)))
      }
      snapshots[locale] = snapshot
    }
  }
  return snapshots
}

export function requireProductionStaff(req: PayloadRequest, tenant: Awaited<ReturnType<typeof roomchang>>) {
  const actor = req.user as unknown as { id?: ID; collection?: string; roles?: string[]; tenants?: { tenant?: unknown }[] } | null
  if (!actor?.id || actor.collection !== 'users' || !actor.roles?.some(role => ['super-admin', 'tenant-admin', 'editor'].includes(role))) throw new APIError('A staff publisher is required.', 403)
  if (!actor.roles.includes('super-admin') && !actor.tenants?.some(row => String(idOf(row.tenant)) === String(tenant.id))) throw new APIError('This workspace is not assigned to this publisher.', 403)
  return String(actor.id)
}

async function publisherSource(req: PayloadRequest, tenant: Awaited<ReturnType<typeof roomchang>>, collection: CollectionSlug, id: ID) {
  const actorID = requireProductionStaff(req, tenant)
  if (!isCollectionEntitled(tenant.enabledCollections, collection)) throw new APIError('This section is not enabled for this workspace.', 403)
  const config = req.payload.collections[collection].config
  const source = await req.payload.findByID({ collection, id, draft: false, depth: 0, overrideAccess: true, disableErrors: true, req: cloneReq(req) })
  if (!source || String(idOf(object(source).tenant)) !== String(tenant.id)) throw new APIError('This document does not belong to this workspace.', 403)
  // Identical to Payload's native hasPublishPermission calculation, including
  // data-dependent update policies and record filters for the published intent.
  const allowed = await docAccessOperation({ id: Number(id), collection: { config }, data: { ...source, _status: 'published' }, req: cloneReq(req) })
  if (!allowed.update) throw new APIError('You do not have permission to publish this document.', 403)
  return { actorID, source }
}

export async function requirePublisher(req: PayloadRequest, tenant: Awaited<ReturnType<typeof roomchang>>, collection: CollectionSlug, id: ID) {
  return (await publisherSource(req, tenant, collection, id)).actorID
}

function requireCMSWriteOrigin(req: PayloadRequest) {
  const browserRequest = { ...req, url: req.url!, method: req.method, headers: req.headers,
    cookies: { has: (name: string) => Boolean(req.headers.get('cookie')?.split(';').some(value => value.trim().startsWith(name + '='))) } }
  if (!allowCMSBrowserWrite(browserRequest as never)) throw new APIError('Publish from this CMS workspace origin.', 403)
}

function state(snapshots: Doc, release: Awaited<ReturnType<typeof readRelease>>, locale: Locale) {
  const previewRevision = snapshots[locale] ? revision(snapshots) : null
  const productionPublished = Array.isArray(release?.locales) && release.locales.includes(locale)
  return { locale, previewRevision, canPublish: previewRevision !== null, productionPublished,
    productionRevision: object(release?.revisions)[locale] ?? null, releasedAt: release?.releasedAt ?? null }
}

/** Only this server-side operation and the explicitly invoked bootstrap write these stores. */
export async function writeProductionRelease(req: PayloadRequest, args: {
  tenant: ID; collection: CollectionSlug; id: ID; locale: Locale; action: 'publish' | 'unpublish' | 'bootstrap'; actorID: string; snapshots: Doc;
}) {
  const { tenant, collection, id, locale, action, actorID, snapshots } = args
  const existing = await readRelease(req, tenant, collection, id)
  const released = object(existing?.snapshots)
  const locales = new Set(Array.isArray(existing?.locales) ? existing.locales as string[] : [])
  const revisions = object(existing?.revisions)
  const previewRevision = snapshots[locale] ? revision(snapshots) : null
  if (action === 'unpublish') {
    locales.delete(locale)
    delete released[locale]
    delete revisions[locale]
  } else {
    if (!previewRevision) throw new APIError('Publish this language to preview first.', 409)
    for (const language of locales) if (language !== locale && snapshots[language]) released[language] = preserveLocalized(
      req.payload.collections[collection].config.fields, object(snapshots[language]), object(released[language]), req)
    released[locale] = structuredClone(snapshots[locale])
    locales.add(locale)
    revisions[locale] = previewRevision
  }
  const timestamp = new Date().toISOString()
  const data = { tenant: Number(tenant), docCollection: collection, documentID: String(id), snapshots: released, locales: [...locales], revisions, releasedAt: timestamp }
  if (existing) await req.payload.update({ collection: 'production-releases', id: existing.id, data, overrideAccess: true, req })
  else await req.payload.create({ collection: 'production-releases', data, overrideAccess: true, req })
  await req.payload.create({ collection: 'production-release-events', data: { tenant: Number(tenant), docCollection: collection, documentID: String(id), locale,
    action, previewRevision, actorID, timestamp }, overrideAccess: true, req })
  return state(snapshots, await readRelease(req, tenant, collection, id), locale)
}

const publishing: Endpoint['handler'] = async req => {
  const collection = collectionOf(req)
  const locale = localeOf(req) as Locale
  const tenant = await roomchang(req)
  const id = canonicalEditorialID(req, collection, String(req.routeParams?.id ?? ''))
  if (req.method === 'POST') requireCMSWriteOrigin(req)
  // The source document lock is also used by native preview updates/deletes.
  const owned = req.method === 'POST' ? await initTransaction(req) : false
  try {
    if (req.method === 'POST') {
      if (await req.transactionID == null) throw new APIError('Production publishing requires transactions.', 503)
      await lockEditorialDocument(req, collection, id)
    }
    const { actorID, source } = await publisherSource(req, tenant, collection, id)
    const cannotPublishReason = collection === 'website-text' && locale !== 'en' && isSharedWebsiteTextPage(object(source).page)
      ? 'Switch to English to publish or remove this shared website record.' : null
    if (req.method === 'POST' && cannotPublishReason) throw new APIError(cannotPublishReason, 403)
    const snapshots = await readPublishedSnapshots(req, tenant.id, collection, id)
    const existing = await readRelease(req, tenant.id, collection, id)
    const page = snapshots[locale] ? await getRoomchangPreviewPath(collection, object(snapshots[locale]), locale, cloneReq(req, null)) : null
    const previewUrl = page === null ? null : new URL(`/${locale}${page}`, process.env.DUMMY_SITE_URL || 'https://roomchang-sandbox.vercel.app').href
    const current = { ...state(snapshots, existing, locale), previewUrl,
      ...(cannotPublishReason ? { canPublish: false, cannotPublishReason } : {}) }
    if (req.method !== 'POST') return json(current)
    let body: Doc
    try { body = object(await req.json!()) } catch { throw new APIError('A JSON publishing action is required.', 400) }
    if (Object.keys(body).some(key => !['action', 'expectedRevision'].includes(key)) || !['publish', 'unpublish'].includes(String(body.action))) throw new APIError('Only an action and expectedRevision may be submitted.', 400)
    if (!Object.hasOwn(body, 'expectedRevision') || body.expectedRevision !== current.previewRevision) throw new APIError('Preview changed since it was reviewed. Review the latest preview and retry.', 409)
    const result = await writeProductionRelease(req, { tenant: tenant.id, collection, id, locale, action: body.action as 'publish' | 'unpublish', actorID, snapshots })
    if (owned) {
      await commitTransaction(req)
      queueRoomchangProductionRefresh(collection)
    }
    return json({ ...result, previewUrl })
  } catch (error) {
    if (owned) await killTransaction(req)
    throw error
  }
}

function fallbackLocalized(fields: Field[], target: Doc, english: Doc, req: PayloadRequest): Doc {
  const result = structuredClone(target)
  for (const field of fieldsOf(fields)) {
    if (!('name' in field) || !field.name) continue
    const name = field.name
    if ('localized' in field && field.localized) {
      if (result[name] == null) result[name] = structuredClone(english[name] ?? null)
    } else if (field.type === 'group') result[name] = fallbackLocalized(field.fields, object(target[name]), object(english[name]), req)

    else if (field.type === 'array' || field.type === 'blocks') {
      const original = Array.isArray(english[name]) ? english[name] as Doc[] : []
      result[name] = (Array.isArray(target[name]) ? target[name] as Doc[] : []).map(row => {
        const schema = field.type === 'array' ? field.fields : (field.blockReferences ?? field.blocks)
          .map(block => typeof block === 'string' ? req.payload.blocks[block] : block).find(block => block?.slug === row.blockType)?.fields ?? []
        return fallbackLocalized(schema, row, original.find(item => String(item.id) === String(row.id)) ?? {}, req)
      })
    } else if ((field.type === 'relationship' || field.type === 'upload') && typeof field.relationTo === 'string') {
      const schema = req.payload.collections[field.relationTo]?.config.fields ?? []
      if (target[name] && typeof target[name] === 'object' && !Array.isArray(target[name])) result[name] = fallbackLocalized(schema, object(target[name]), object(english[name]), req)
    }
  }
  return result
}
type ContentRelease = { snapshots: unknown; locales: unknown }

async function readContentReleases(
  req: PayloadRequest, tenant: ID, collection: CollectionSlug, locale: Locale | 'all', fallback: string,
): Promise<ContentRelease[]> {
  if (req.payload.db.name === 'postgres' && locale !== 'all' && (await req.transactionID) == null) {
    const { pool } = req.payload.db as unknown as PostgresAdapter
    const filterField = collection === 'website-text' ? 'page' : 'slug'
    const filterValue = req.searchParams?.get(`where[${filterField}][equals]`)
    // Keep missing and older non-string values for the JS fallback and filter.
    const exactValue = filterValue?.includes('\0') ? null : filterValue ?? null
    const includeEnglish = fallback === 'en' && locale !== 'en'
    const { rows } = await pool.query<ContentRelease>(`
      SELECT jsonb_build_object($3::text, snapshots -> $3::text)
        || CASE WHEN $4::boolean THEN jsonb_build_object('en', snapshots -> 'en') ELSE '{}'::jsonb END AS snapshots,
        locales
      FROM production_releases
      WHERE tenant_id = $1 AND doc_collection = $2 AND locales @> jsonb_build_array($3::text)
        AND ($6::text IS NULL OR jsonb_typeof(snapshots -> $3::text -> $5::text) IS DISTINCT FROM 'string'
          OR (snapshots -> $3::text ->> $5::text) COLLATE "C" = $6::text)
      ORDER BY id DESC
    `, [tenant, collection, locale, includeEnglish, filterField, exactValue])
    return rows
  }

  // Keep full snapshots for all-locale reads and the request's own transaction.
  const records: ContentRelease[] = []
  let releasePage = 1
  for (;;) {
    const result = await req.payload.find({ collection: 'production-releases', where: releaseWhere(tenant, collection), limit: 1000, page: releasePage,
      select: { snapshots: true, locales: true }, depth: 0, overrideAccess: true, req: cloneReq(req) })
    records.push(...result.docs)
    if (!result.hasNextPage) return records
    releasePage++
  }
}

async function readTechnologyMenuReleases(req: PayloadRequest, tenant: ID, locale: Locale): Promise<ContentRelease[]> {
  if (req.payload.db.name !== 'postgres' || (await req.transactionID) != null) {
    return readContentReleases(req, tenant, 'technology', locale, 'none')
  }

  const { pool } = req.payload.db as unknown as PostgresAdapter
  // The shared header needs link metadata, so let PostgreSQL omit page bodies.
  const { rows } = await pool.query<ContentRelease>(`
    SELECT jsonb_build_object($2::text, jsonb_build_object(
      'id', snapshot -> 'id', 'slug', snapshot -> 'slug', 'name', snapshot -> 'name',
      'order', snapshot -> 'order', 'showInTechnologyMenu', true
    )) AS snapshots, release.locales
    FROM production_releases AS release
    CROSS JOIN LATERAL (VALUES (release.snapshots -> $2::text)) AS entry(snapshot)
    WHERE release.tenant_id = $1 AND release.doc_collection = 'technology'
      AND release.locales @> jsonb_build_array($2::text)
      AND snapshot -> 'showInTechnologyMenu' = 'true'::jsonb
    ORDER BY release.id DESC
  `, [tenant, locale])
  return rows
}

const content: Endpoint['handler'] = async req => {
  const collection = collectionOf(req)
  const locale = localeOf(req, true)
  const fallback = req.searchParams?.get('fallback-locale') ?? 'en'
  if (!['none', 'en'].includes(fallback)) throw new APIError('Unsupported production fallback locale.', 400)
  const technologyMenu = collection === 'technology' && req.searchParams?.get('view') === 'technology-menu'
  if (technologyMenu && locale === 'all') throw new APIError('Select a language for the Technology menu.', 400)
  const host = cmsRequestHost(req.headers)
  const tenant = requireRoomchangTenant(await getTenantIdentityByHost(req.payload, host).catch(() => null))
  const integer = (key: string, defaultValue: number, max: number) => {
    const raw = req.searchParams?.get(key)
    const value = raw == null ? defaultValue : Number(raw)
    if (!Number.isSafeInteger(value) || value < 1 || value > max) throw new APIError(`Invalid ${key}.`, 400)
    return value
  }
  const limit = integer('limit', 10, 1000)
  const page = integer('page', 1, 1000000)
  const schema = req.payload.collections[collection].config.fields
  const records = technologyMenu && locale !== 'all'
    ? await readTechnologyMenuReleases(req, tenant.id, locale)
    : await readContentReleases(req, tenant.id, collection, locale, fallback)
  let docs = records.flatMap(record => {
    const snapshots = object(record.snapshots)
    const active = Array.isArray(record.locales) ? record.locales : []
    if (locale === 'all') return active.length ? [allLocales(schema, snapshots, req)] : []
    if (!active.includes(locale)) return []
    const doc = object(snapshots[locale])
    if (technologyMenu) {
      const { id, slug, name, order, showInTechnologyMenu } = doc
      if (showInTechnologyMenu !== true || typeof slug !== 'string' || !slug.trim() || typeof name !== 'string' || !name.trim()) return []
      return [{ id, slug, name, order, showInTechnologyMenu }]
    }
    return [fallback === 'en' ? fallbackLocalized(schema, doc, object(snapshots.en), req) : doc]
  })
  const at = (doc: Doc, path: string): unknown => path.split('.').reduce<unknown>((value, key) => object(value)[key], doc)
  for (const [key, value] of req.searchParams ?? []) {
    const match = /^where\[([a-zA-Z0-9_.-]+)\]\[equals\]$/.exec(key)
    if (key.startsWith('where') && !match) throw new APIError('Production reads support equality filters only.', 400)
    if (match) docs = docs.filter(doc => {
      const found = at(doc, match[1])
      return Array.isArray(found) ? found.some(item => String(idOf(item)) === value) : found != null && String(idOf(found)) === value
    })
  }
  const sort = req.searchParams?.get('sort') ?? '-createdAt'
  if (!/^-?[a-zA-Z0-9_.-]+(,-?[a-zA-Z0-9_.-]+)*$/.test(sort) || sort.length > 200) throw new APIError('Invalid sort.', 400)
  docs.sort((a, b) => {
    for (const entry of sort.split(',')) {
      const field = entry.replace(/^-/, '')
      const left = at(a, field); const right = at(b, field)
      const order = typeof left === 'number' && typeof right === 'number' ? left - right : String(left ?? '').localeCompare(String(right ?? ''))
      if (order) return entry.startsWith('-') ? -order : order
    }
    return String(a.id).localeCompare(String(b.id))
  })
  const totalDocs = docs.length
  const totalPages = Math.max(1, Math.ceil(totalDocs / limit))
  const hasNextPage = page < totalPages
  return Response.json({ docs: docs.slice((page - 1) * limit, page * limit), totalDocs, hasNextPage, nextPage: hasNextPage ? page + 1 : null, page, totalPages, limit },
    { headers: { 'Cache-Control': 'public, max-age=0, must-revalidate', Vary: 'Host' } })
}

export const productionPublishingEndpoints: Endpoint[] = [
  { path: '/production-content/:collection', method: 'get', handler: content },
  { path: '/production-publishing/:collection/:id', method: 'get', handler: publishing },
  { path: '/production-publishing/:collection/:id', method: 'post', handler: publishing },
  { path: '/production-bootstrap', method: 'post', handler: async req => {
    const tenant = await roomchang(req)
    requireProductionStaff(req, tenant)
    requireCMSWriteOrigin(req)
    let body: Doc
    try { body = object(await req.json!()) } catch { throw new APIError('A JSON bootstrap action is required.', 400) }
    if (Object.keys(body).length !== 1 || body.action !== 'bootstrap') throw new APIError('An explicit bootstrap action without content is required.', 400)
    const { bootstrapProductionReleases } = await import('./production-bootstrap')
    const host = cmsRequestHost(req.headers) ?? ''
    return json(await bootstrapProductionReleases(req.payload, { host, apply: true, publisherReq: req }))
  } },
]
