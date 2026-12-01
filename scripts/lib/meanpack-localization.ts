import { isDeepStrictEqual } from 'node:util'
import copyKeys from '../../src/collections/meanpack-copy-keys.json'
import englishUI from '../../src/collections/meanpack-interface-copy.json'
import { validateMeanpackInterface } from '../../src/collections/meanpack-interface'

export const meanpack = { tenant: 3, document: 1, slug: 'meanpack' } as const
export const locales = ['en', 'kh', 'cn'] as const
export type Locale = (typeof locales)[number]

type Data = Record<string, unknown>
type WebsitePatch = Data & { copy?: Data; ui?: Data }
type Version = { snapshot?: boolean | null; publishedLocale?: string | null; autosave?: boolean | null }
type AltWrite = { id: number; alt: string }

const rowFields = {
  media: ['title', 'description'],
  products: ['name', 'summary', 'description', 'featuredNote'],
  phases: ['title', 'description'],
  processStages: ['title', 'description'],
  capabilities: ['title', 'description'],
  qualityChecks: ['title', 'description'],
  principles: ['title', 'description'],
  galleryChapters: ['title', 'description'],
  routeSteps: ['title'],
} as const
type List = keyof typeof rowFields
const lists = Object.keys(rowFields) as List[]
const indexed = new Set<List>(['capabilities', 'qualityChecks', 'principles', 'routeSteps'])

export class LocalizationError extends Error {
  constructor(readonly code: string) { super(code) }
}

export function requireLocalization(condition: unknown, code: string): asserts condition {
  if (!condition) throw new LocalizationError(code)
}

function isRecord(value: unknown): value is Data {
  return value !== null && typeof value === 'object' &&
    [Object.prototype, null].includes(Object.getPrototypeOf(value))
}

function record(value: unknown, error: string): Data {
  requireLocalization(isRecord(value), error)
  return value
}

function exactKeys(value: unknown, keys: readonly string[], error: string): Data {
  const object = record(value, error)
  requireLocalization(Object.keys(object).length === keys.length && keys.every(key => Object.hasOwn(object, key)), error)
  return object
}

function relation(value: unknown): unknown {
  return isRecord(value) ? value.id : value
}

function website(value: unknown): Data {
  const doc = record(value, 'website_identity')
  requireLocalization(doc.id === meanpack.document && relation(doc.tenant) === meanpack.tenant, 'website_identity')
  return doc
}

function rows(doc: Data, list: List): Data[] {
  const value = doc[list]
  requireLocalization(Array.isArray(value), 'website_rows')
  const records = value.map(row => record(row, 'website_rows'))
  const ids = records.map(row => row.id)
  requireLocalization(ids.every(id => typeof id === 'string' && id.length > 0) && new Set(ids).size === ids.length, 'website_row_identity')
  return records
}

function readText(value: unknown, error: string): string {
  requireLocalization(value == null || typeof value === 'string', error)
  return typeof value === 'string' ? value.trim() : ''
}

function mediaDocument(value: unknown): Data & { id: number; filename: string } {
  const doc = record(value, 'media_identity')
  requireLocalization(Number.isSafeInteger(doc.id) && typeof doc.id === 'number' && doc.id > 0 && relation(doc.tenant) === meanpack.tenant, 'media_identity')
  requireLocalization(typeof doc.filename === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]*\.[A-Za-z0-9]+$/.test(doc.filename), 'media_filename')
  return doc as Data & { id: number; filename: string }
}

const originalFilename = (filename: string) =>
  filename.replace(/^[\da-f]{8}-[\da-f]{4}-[1-8][\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}-/i, '')

export function planMediaAlt(english: unknown[], localized: unknown[], seed: unknown): AltWrite[] {
  const known = english.map(mediaDocument)
  const names = known.map(doc => originalFilename(doc.filename))
  requireLocalization(new Set(known.map(doc => doc.id)).size === known.length && new Set(names).size === names.length, 'media_identity')
  const source = exactKeys(seed, names, 'media_seed_coverage')
  const current = new Map(localized.map(value => {
    const doc = mediaDocument(value)
    return [doc.id, doc]
  }))
  requireLocalization(current.size === known.length && localized.length === known.length, 'media_identity')
  return known.flatMap(({ id, filename }, index) => {
    const doc = current.get(id)
    requireLocalization(doc?.filename === filename, 'media_identity')
    const alt = source[names[index]]
    requireLocalization(typeof alt === 'string' && alt.trim(), 'media_seed_text')
    return readText(doc.alt, 'media_existing_text') ? [] : [{ id, alt }]
  })
}

export function websiteMedia(doc: unknown): unknown[] {
  const value = website(doc)
  return [
    value.logo, ...Object.values(record(value.scenes, 'website_scenes')),
    ...rows(value, 'products').map(row => row.image),
    ...rows(value, 'media').flatMap(row => [row.file, row.poster].filter(item => item != null)),
  ]
}

export function relatedMediaIDs(doc: unknown): number[] {
  const ids = websiteMedia(doc).map(relation)
  requireLocalization(ids.every(id => typeof id === 'number' && Number.isSafeInteger(id) && id > 0), 'media_identity')
  return [...new Set(ids as number[])].sort((a, b) => a - b)
}

export function assertEnglishMediaBaseline(current: unknown[], baseline: unknown): void {
  const byID = new Map<number, Data>()
  for (const value of websiteMedia(baseline)) {
    const media = mediaDocument(value)
    if (byID.has(media.id)) requireLocalization(isDeepStrictEqual(byID.get(media.id), media), 'media_baseline')
    byID.set(media.id, media)
  }
  requireLocalization(current.length === byID.size, 'media_baseline')
  for (const value of current) {
    const media = mediaDocument(value)
    const prior = byID.get(media.id)
    requireLocalization(prior !== undefined && ['filename', 'alt', 'prefix', '_objectKey', 'mimeType', 'filesize', 'width', 'height', 'focalX', 'focalY']
      .every(key => isDeepStrictEqual(media[key], prior[key])), 'media_baseline')
  }
}

function websiteContent(value: unknown): Data {
  const { updatedAt: _updatedAt, _editorialRevision, ...doc } = website(value)
  return {
    ...doc, tenant: relation(doc.tenant), logo: relation(doc.logo),
    scenes: Object.fromEntries(Object.entries(record(doc.scenes, 'website_scenes')).map(([field, value]) => [field, relation(value)])),
    media: rows(doc, 'media').map(row => ({ ...row, file: relation(row.file), poster: relation(row.poster) })),
    products: rows(doc, 'products').map(row => ({ ...row, image: relation(row.image) })),
  }
}

export function assertEnglishBaseline(current: unknown, baseline: unknown): void {
  const { ui: _currentUI, ...currentCore } = websiteContent(current)
  const { ui: _baselineUI, ...baselineCore } = websiteContent(baseline)
  requireLocalization(currentCore._status === 'published' && isDeepStrictEqual(currentCore, baselineCore), 'english_source_changed')
}

export function assertPublishedWebsite(current: unknown, expected: unknown, locale: Locale): void {
  const comparable = (value: unknown) => {
    const content = websiteContent(value)
    if (locale !== 'en') {
      // When a localized array row first gains a locale, Payload reads its unused optional text column as null.
      content.products = rows(content, 'products').map(row => ({ ...row, featuredNote: row.featuredNote ?? null }))
    }
    return content
  }
  requireLocalization(isDeepStrictEqual(comparable(current), comparable(expected)), 'website_write_verification')
}

export function assertPublishable(published: unknown, latest: unknown, version: Version): void {
  const { _status: publicStatus, ...publicContent } = websiteContent(published)
  const { _status: latestStatus, ...latestContent } = websiteContent(latest)
  const synthetic = latestStatus === 'draft' && version.snapshot === true && !version.autosave && locales.some(locale => locale === version.publishedLocale)
  requireLocalization(publicStatus === 'published' && (latestStatus === 'published' || synthetic) &&
    isDeepStrictEqual(publicContent, latestContent), 'unrelated_website_draft')
}

function fill(current: Data, seed: Data, optional: readonly string[] = []): { next: Data; fields: number } {
  const next = { ...current }
  let fields = 0
  for (const [key, text] of Object.entries(seed)) {
    requireLocalization(typeof text === 'string' && (text.trim() || optional.includes(key)), 'invalid_seed_text')
    if (!readText(current[key], 'invalid_existing_text') && text.trim()) {
      next[key] = text
      fields += 1
    }
  }
  return { next, fields }
}

export function planWebsite(current: unknown, locale: Locale, seed: unknown): { patch: WebsitePatch; fields: number } {
  const doc = website(current)
  const patch: WebsitePatch = {}
  let fields = 0
  const localized = locale === 'en' ? null : exactKeys(seed, ['copy', 'ui', 'contact', 'mediaAlt', ...lists], 'website_seed_keys')

  const group = (key: string, seedGroup: unknown, keys: readonly string[]) => {
    const value = record(doc[key] ?? {}, 'invalid_website_text_group')
    const update = fill(value, exactKeys(seedGroup, keys, 'website_seed_fields'))
    fields += update.fields
    if (update.fields) patch[key] = update.next
    return update.next
  }

  const ui = group('ui', localized ? localized.ui : seed, Object.keys(englishUI))
  requireLocalization(validateMeanpackInterface(ui, true) === true, 'website_ui_validation')
  if (!localized) return { patch, fields }

  group('copy', localized.copy, copyKeys)
  group('contact', localized.contact, ['address'])
  for (const list of lists) {
    const currentRows = rows(doc, list)
    const keys = currentRows.map((row, index) => indexed.has(list) ? String(index) : row.slug)
    requireLocalization(keys.every(key => typeof key === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(key)) &&
      new Set(keys).size === keys.length, 'website_row_identity')
    const seedRows = exactKeys(localized[list], keys as string[], 'website_seed_rows')
    const updates = currentRows.map((row, index) => fill(row,
      exactKeys(seedRows[keys[index] as string], rowFields[list], 'website_seed_row_fields'),
      list === 'products' ? ['featuredNote'] : []))
    const count = updates.reduce((sum, update) => sum + update.fields, 0)
    fields += count
    if (count) patch[list] = updates.map(update => update.next)
  }
  return { patch, fields }
}
