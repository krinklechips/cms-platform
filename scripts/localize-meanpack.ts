import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import { sql, type PostgresAdapter } from '@payloadcms/db-postgres'
import { BasePayload, createLocalReq, type FieldHook, type Payload, type PayloadRequest } from 'payload'
import type { Media, User } from '../src/payload-types'
import { lockEditorialDocument } from '../src/lib/editorial-lock'
import {
  assertEnglishBaseline, assertEnglishMediaBaseline, assertPublishable, assertPublishedWebsite,
  locales, LocalizationError, meanpack, planMediaAlt, planWebsite, relatedMediaIDs, requireLocalization, type Locale,
} from './lib/meanpack-localization'

const collection = 'meanpack-websites' as const
const websitePath = 'src/content'

type Inputs = { baseline: unknown; seeds: Record<Locale, unknown> }
type Options = { cms: Payload; actor: User; inputs: Inputs; transactionID: number | string; apply: boolean }
type StoredMedia = {
  id: number
  url: string | null
  metadata: string
  localesReferenced: boolean
  locales: { _locale: Locale; _parent_id: number; alt: string }[]
}

const failedPools = new WeakSet<Payload>()
const mediaURLByRequest = new WeakMap<PayloadRequest, Pick<StoredMedia, 'id' | 'url'>>()

const preserveMediaURL: FieldHook = ({ operation, originalDoc, req, value }) => {
  const stored = mediaURLByRequest.get(req)
  if (!stored) return value
  requireLocalization(operation === 'update' && originalDoc?.id === stored.id && !req.file, 'media_url_scope_mismatch')
  return stored.url
}

function requireHealthyPool(cms: Payload): void {
  requireLocalization(!failedPools.has(cms), 'database_pool_unavailable')
}

async function readStoredMedia(cms: Payload, transactionID: string | number, ids: number[]): Promise<StoredMedia[]> {
  const db = cms.db as unknown as PostgresAdapter
  const session = db.sessions?.[transactionID]
  requireLocalization(session?.db && 'execute' in session.db, 'requires_postgres_transaction')
  const schemaName = db.schemaName ?? 'public'
  const schema = sql.identifier(schemaName)
  const result = await session.db.execute(sql`
    SELECT m.id, m.url, (to_jsonb(m) - 'updated_at')::text AS metadata,
      EXISTS (
        SELECT 1 FROM pg_catalog.pg_constraint fk
        JOIN pg_catalog.pg_class c ON c.oid = fk.confrelid
        JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
        WHERE fk.contype = 'f' AND n.nspname = ${schemaName} AND c.relname = 'media_locales'
      ) AS "localesReferenced",
      COALESCE((
        SELECT jsonb_agg(to_jsonb(l) - 'id' ORDER BY l._locale)
        FROM ${schema}.media_locales l WHERE l._parent_id = m.id
      ), '[]'::jsonb) AS locales
    FROM ${schema}.media m
    WHERE m.tenant_id = ${meanpack.tenant} AND m.id IN (${sql.join(ids.map(id => sql`${id}`), sql`, `)})
    ORDER BY m.id
  `)
  const media = result.rows as StoredMedia[]
  requireLocalization(media.length === ids.length && media.every((row, index) => row.id === ids[index] &&
    typeof row.metadata === 'string' && (row.url === null || typeof row.url === 'string')), 'media_storage_snapshot_unavailable')
  requireLocalization(media.every(row => row.localesReferenced === false), 'media_locale_foreign_reference')
  return media
}

function assertStoredMedia(
  before: StoredMedia,
  after: StoredMedia,
  translations: ReadonlyMap<Locale, ReadonlyMap<number, string>>,
): void {
  requireLocalization(after.metadata === before.metadata, 'media_storage_write_verification')
  // The native adapter regenerates private locale-row IDs. Verify the persisted owner, locale and field values.
  const prior = new Map(before.locales.map(row => [row._locale, row]))
  const actual = new Map(after.locales.map(row => [row._locale, row]))
  requireLocalization(actual.size === after.locales.length && actual.size <= locales.length, 'media_locale_write_verification')
  for (const locale of locales) {
    const original = prior.get(locale)
    const saved = actual.get(locale)
    const alt = translations.get(locale)?.get(before.id)
    if (original) {
      const expected = alt === undefined ? original : { ...original, alt }
      requireLocalization(isDeepStrictEqual(saved, expected), 'media_locale_write_verification')
    } else if (alt === undefined) {
      requireLocalization(saved === undefined, 'media_locale_write_verification')
    } else {
      requireLocalization(isDeepStrictEqual(saved, { _locale: locale, _parent_id: before.id, alt }), 'media_locale_write_verification')
    }
  }
}

async function json(path: string, code: string): Promise<unknown> {
  try { return JSON.parse(await readFile(path, 'utf8')) } catch { throw new LocalizationError(code) }
}

export async function readLocalizationInputs(baselinePath: string, websiteSource: string): Promise<Inputs> {
  const [snapshot, en, kh, cn] = await Promise.all([
    json(baselinePath, 'invalid_baseline_file'),
    json(resolve(websiteSource, websitePath, 'interface-copy.json'), 'invalid_english_seed_file'),
    json(resolve(websiteSource, websitePath, 'translations/kh.json'), 'invalid_khmer_seed_file'),
    json(resolve(websiteSource, websitePath, 'translations/cn.json'), 'invalid_chinese_seed_file'),
  ])
  requireLocalization(snapshot !== null && typeof snapshot === 'object' && 'docs' in snapshot &&
    Array.isArray(snapshot.docs) && snapshot.docs.length === 1, 'invalid_baseline_document')
  assertEnglishBaseline(snapshot.docs[0], snapshot.docs[0])
  return { baseline: snapshot.docs[0], seeds: { en, kh, cn } }
}

export async function openLocalizationPayload(): Promise<Payload> {
  requireLocalization(process.env.DATABASE_URI?.startsWith('postgres') && process.env.PAYLOAD_SECRET, 'requires_explicit_postgres_environment')
  requireLocalization(process.env.PAYLOAD_DROP_DATABASE !== 'true', 'database_drop_disabled')
  const { default: app } = await import('../src/payload.config')
  const config = await app
  // The app's Postgres adapter uses the shared verified TLS connection helper.
  requireLocalization(config.db.name === 'postgres', 'requires_postgres')
  const collections = config.collections.map(collection => collection.slug === 'media' ? {
    ...collection,
    fields: collection.fields.map(field => field.type === 'text' && field.name === 'url' ? {
      ...field, hooks: { ...field.hooks, beforeChange: [...(field.hooks?.beforeChange ?? []), preserveMediaURL] },
    } : field),
  } : collection)
  const cms = await new BasePayload().init({
    config: {
      ...config, collections, telemetry: false,
      logger: { options: { level: 'silent' } } as typeof config.logger,
      typescript: { ...config.typescript, autoGenerate: false },
    },
    disableOnInit: true, disableDBConnect: true,
  })
  const db = cms.db as unknown as PostgresAdapter
  requireLocalization(db.connect && db.push === false && !db.readReplicaOptions?.length, 'requires_migrated_primary')
  db.disableCreateDatabase = true
  db.createExtensions = async () => {}
  db.prodMigrations = undefined
  // Use the same shared TLS options without the adapter's long-lived reconnect client.
  const pool = new db.pg.Pool(db.poolOptions)
  // pg attaches the client to idle errors. Keep the instance failure without the error or client.
  pool.on('error', () => { failedPools.add(cms) })
  db.pool = pool
  const destroy = db.destroy?.bind(db)
  db.destroy = async () => {
    try { await destroy?.() } finally { await pool.end() }
  }
  try {
    await pool.query('SELECT 1')
    await db.connect()
    requireHealthyPool(cms)
    return cms
  } catch {
    await cms.destroy().catch(() => {})
    requireHealthyPool(cms)
    throw new LocalizationError('database_connection_failed')
  }
}

function revision(value: string | null | undefined): string {
  requireLocalization(typeof value === 'string' && /^sha256:[a-f0-9]{64}$/.test(value), 'editorial_revision_unavailable')
  return value
}

function stableMedia(media: Media): Omit<Media, 'updatedAt' | '_editorialRevision'> {
  const { updatedAt: _updatedAt, _editorialRevision, ...content } = media
  return content
}

async function safeWrite<T>(code: string, write: () => Promise<T>): Promise<T> {
  try { return await write() } catch { throw new LocalizationError(code) }
}

export async function localizeMeanpack({ cms, actor, inputs, transactionID, apply }: Options) {
  requireHealthyPool(cms)
  requireLocalization(cms.db.name === 'postgres' && typeof transactionID !== 'undefined', 'requires_postgres_transaction')
  requireLocalization(actor.roles.includes('super-admin'), 'requires_existing_editorial_admin')
  const user = { ...actor, collection: 'users' as const }
  const request = () => ({ transactionID })
  const options = { user, overrideAccess: false as const, depth: 0, fallbackLocale: false as const }
  const lockRequest = await createLocalReq({ user, locale: 'en', fallbackLocale: false, req: request() }, cms)

  const readWebsite = (locale: Locale, draft = false) => cms.findByID({
    ...options, collection, id: meanpack.document, locale, draft, req: request(),
  })
  const readMedia = (id: number, locale: Locale) => cms.findByID({
    ...options, collection: 'media', id, locale, req: request(),
  })
  const readRelatedMedia = async (ids: number[], locale: Locale) => {
    const media: Media[] = []
    for (const id of ids) media.push(await readMedia(id, locale))
    return media
  }
  const currentWebsite = async (locale: Locale) => {
    const { docs: versions } = await cms.db.findVersions({
      collection, req: request(), locale, pagination: false, limit: 2,
      where: { and: [{ parent: { equals: meanpack.document } }, { latest: { equals: true } }] },
    })
    requireLocalization(versions.length === 1 && versions[0].parent === meanpack.document, 'website_version_unavailable')
    const published = await readWebsite(locale)
    const draft = await readWebsite(locale, true)
    assertPublishable(published, draft, versions[0])
    return { published, draft }
  }

  const tenant = await cms.findByID({ ...options, collection: 'tenants', id: meanpack.tenant, req: request() })
  requireLocalization(tenant.id === meanpack.tenant && tenant.slug === meanpack.slug &&
    Array.isArray(tenant.enabledCollections) && tenant.enabledCollections.includes(collection), 'tenant_identity_or_entitlement')

  // Acquire the same transaction-scoped locks used by all native editorial writes.
  // Every locale and related media row is validated before the first write.
  if (apply) await lockEditorialDocument(lockRequest, collection, meanpack.document)
  const english = (await currentWebsite('en')).published
  assertEnglishBaseline(english, inputs.baseline)
  const mediaIDs = relatedMediaIDs(english)
  if (apply) {
    for (const id of mediaIDs) await lockEditorialDocument(lockRequest, 'media', id)
  }
  const snapshots = {
    en: { website: english, media: await readRelatedMedia(mediaIDs, 'en') },
    kh: { website: (await currentWebsite('kh')).published, media: await readRelatedMedia(mediaIDs, 'kh') },
    cn: { website: (await currentWebsite('cn')).published, media: await readRelatedMedia(mediaIDs, 'cn') },
  }
  assertEnglishMediaBaseline(snapshots.en.media, inputs.baseline)

  const planned = locales.map(locale => {
    const website = planWebsite(snapshots[locale].website, locale, inputs.seeds[locale])
    const media = locale === 'en' ? [] : planMediaAlt(snapshots.en.media, snapshots[locale].media,
      (inputs.seeds[locale] as { mediaAlt: unknown }).mediaAlt)
    return { locale, website, media }
  })
  const totals = {
    websiteWrites: planned.filter(({ website }) => website.fields > 0).length,
    websiteFields: planned.reduce((count, { website }) => count + website.fields, 0),
    mediaWrites: planned.reduce((count, { media }) => count + media.length, 0),
  }
  if (totals.websiteWrites) {
    const versionConfig = cms.collections[collection].config.versions
    requireLocalization(versionConfig && versionConfig.drafts, 'requires_versioned_website')
    const { totalDocs } = await cms.db.countVersions({ collection, req: request(), where: { parent: { equals: meanpack.document } } })
    // Payload stores a publication and a snapshot for each locale and trims old versions at this limit.
    requireLocalization(!versionConfig.maxPerDoc || totalDocs + 2 * totals.websiteWrites <= versionConfig.maxPerDoc, 'would_trim_website_history')
  }

  const storedMedia = totals.mediaWrites ? await readStoredMedia(cms, transactionID, mediaIDs) : []
  requireHealthyPool(cms)
  if (!apply || (!totals.websiteWrites && !totals.mediaWrites)) return totals
  const storedByID = new Map(storedMedia.map(row => [row.id, row]))

  for (const { locale, website, media } of planned) {
    // Publication reads rendered alt text for this locale inside the same transaction.
    for (const { id, alt } of media) {
      const fresh = await readMedia(id, locale)
      const _editorialRevision = revision(fresh._editorialRevision)
      const stored = storedByID.get(id)
      requireLocalization(stored, 'media_storage_snapshot_unavailable')
      const req = await createLocalReq({ ...options, locale, req: request() }, cms)
      // The storage plugin derives a URL on every native update. Retain the persisted URL for these alt-only writes.
      mediaURLByRequest.set(req, stored)
      await safeWrite(`media_${locale}_alt_update_failed`, () => cms.update({
        ...options, collection: 'media', id, locale, overrideLock: false, req, data: { alt, _editorialRevision },
      }))
    }
    if (website.fields) {
      const { published, draft } = await currentWebsite(locale)
      assertPublishedWebsite(published, snapshots[locale].website, locale)
      const _editorialRevision = revision(draft._editorialRevision)
      await safeWrite(`website_${locale}_publication_failed`, () => cms.update({
        ...options, collection, id: meanpack.document, locale, draft: false, autosave: false,
        publishSpecificLocale: locale, overrideLock: false, req: request(),
        data: { ...website.patch, _editorialRevision, _status: 'published' } as never,
      }))
    }
  }

  for (const { locale, website, media } of planned) {
    const current = (await currentWebsite(locale)).published
    assertPublishedWebsite(current, { ...snapshots[locale].website, ...website.patch }, locale)
    const alt = new Map(media.map(item => [item.id, item.alt]))
    for (const before of snapshots[locale].media) {
      const after = await readMedia(before.id, locale)
      const expected = stableMedia(before)
      if (alt.has(before.id)) expected.alt = alt.get(before.id)!
      requireLocalization(isDeepStrictEqual(stableMedia(after), expected), 'media_write_verification')
    }
  }
  if (storedMedia.length) {
    const after = await readStoredMedia(cms, transactionID, mediaIDs)
    const translations = new Map(planned.map(({ locale, media }) => [locale, new Map(media.map(({ id, alt }) => [id, alt]))]))
    storedMedia.forEach((before, index) => assertStoredMedia(before, after[index], translations))
  }
  requireHealthyPool(cms)
  return totals
}

const usage = 'Usage: localize-meanpack.ts --website-source <checkout> --baseline <published-en.json> --tenant-id 3 --document-id 1 --actor-id <existing super-admin ID> [--apply]'

function parseArguments(argv: string[]) {
  const names = new Set(['--website-source', '--baseline', '--tenant-id', '--document-id', '--actor-id', '--apply'])
  const values = new Map<string, string>()
  for (let index = 0; index < argv.length; index++) {
    const flag = argv[index]
    requireLocalization(names.has(flag) && !values.has(flag), 'invalid_arguments')
    const value = flag === '--apply' ? 'true' : argv[++index]
    requireLocalization(value && !value.startsWith('--'), 'invalid_arguments')
    values.set(flag, value)
  }
  const baseline = values.get('--baseline')
  const source = values.get('--website-source')
  const actorID = values.get('--actor-id')
  requireLocalization(baseline && source && actorID && /^[1-9][0-9]*$/.test(actorID) && Number.isSafeInteger(Number(actorID)) &&
    values.get('--tenant-id') === String(meanpack.tenant) && values.get('--document-id') === String(meanpack.document), 'invalid_arguments')
  return { baseline, source, actorID: Number(actorID), apply: values.has('--apply') }
}

async function main(argv: string[]): Promise<void> {
  if (argv.length === 1 && argv[0] === '--help') {
    console.log(usage)
    return
  }
  const args = parseArguments(argv)
  const inputs = await readLocalizationInputs(args.baseline, args.source)
  const cms = await openLocalizationPayload()
  const run = async (apply: boolean) => {
    const tx = await cms.db.beginTransaction(apply ? { isolationLevel: 'read committed' } :
      { isolationLevel: 'repeatable read', accessMode: 'read only' })
    requireLocalization(tx !== null, 'requires_postgres_transaction')
    try {
      const actor = await cms.findByID({ collection: 'users', id: args.actorID, depth: 0, req: { transactionID: tx } })
      const summary = await localizeMeanpack({ cms, actor, transactionID: tx, inputs, apply })
      requireHealthyPool(cms)
      if (apply) await safeWrite('commit_outcome_unknown', () => cms.db.commitTransaction(tx))
      else await cms.db.rollbackTransaction(tx)
      return summary
    } catch (error) {
      await cms.db.rollbackTransaction(tx).catch(() => {})
      throw error
    }
  }
  let summary: Awaited<ReturnType<typeof run>>
  try {
    summary = await run(args.apply)
    if (args.apply && (summary.websiteWrites || summary.mediaWrites)) {
      // The native adapter can absorb a failed COMMIT. Check from a new read-only transaction.
      await safeWrite('commit_outcome_unknown', async () => {
        const remaining = await run(false)
        requireLocalization(!remaining.websiteWrites && !remaining.mediaWrites, 'commit_outcome_unknown')
      })
    }
  } finally {
    await cms.destroy()
  }
  requireHealthyPool(cms)
  console.log(JSON.stringify({ mode: args.apply ? 'apply' : 'dry-run', tenantId: meanpack.tenant, documentId: meanpack.document, ...summary }))
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).catch(error => {
    const code = error instanceof LocalizationError ? error.code : 'localization_failed'
    console.error(`Mean Pack localization stopped (${code}).`)
    if (code === 'invalid_arguments') console.error(usage)
    process.exitCode = 1
  })
}
