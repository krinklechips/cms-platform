import { isDeepStrictEqual } from 'node:util'
import { APIError, ValidationError, type CollectionBeforeChangeHook, type CollectionBeforeOperationHook, type PayloadRequest } from 'payload'
import type { MeanpackWebsite } from '../payload-types'
import { mediaID } from '../lib/media-validation'
import copyKeys from './meanpack-copy-keys.json'
import { validateMeanpackInterface } from './meanpack-interface'
import { mergeMeanpackInput, projectMeanpackShared, type MeanpackData } from './meanpack-publication-data'

const headingLists = ['phases', 'processStages', 'capabilities', 'qualityChecks', 'principles', 'galleryChapters', 'routeSteps'] as const
const hasText = (value: unknown) => typeof value === 'string' && value.trim().length > 0
const locales = ['en', 'kh', 'cn'] as const
const language = { en: 'English', kh: 'Khmer', cn: 'Chinese' }
const allLanguageRequests = new WeakSet<PayloadRequest>()
type Issue = { path: string; message: string }

/** The all-language intent comes from Payload's operation arguments, never form content or a client context flag. */
export const prepareMeanpackPublication: CollectionBeforeOperationHook = ({ operation, args, req }) => {
  if (operation !== 'create' && operation !== 'update') return
  allLanguageRequests.delete(req)
  if ('publishAllLocales' in args && args.publishAllLocales === true) {
    if (operation === 'create') throw new APIError('Save a draft and complete all three languages before publishing them together.', 400)
    if ((args.data as { _status?: unknown } | undefined)?._status !== 'published' || args.draft === true) throw new APIError('Publish all languages requires an explicit published status and cannot save a draft.', 400)
    allLanguageRequests.add(req)
  }
}

async function publicationIssues(data: Partial<MeanpackWebsite>, req: PayloadRequest, complete: boolean): Promise<Issue[]> {
  const errors: Issue[] = []
  const text = (value: unknown, path: string) => {
    if (!hasText(value)) errors.push({ path, message: 'Enter text in this language before publishing.' })
  }
  // Required page-copy fields already have native presence validation. Also reject whitespace-only copy.
  for (const [key, value] of Object.entries(data.copy ?? {})) {
    if (value) text(value, 'copy.' + key)
  }
  if (complete) {
    for (const key of copyKeys) if (!hasText(data.copy?.[key as keyof MeanpackWebsite['copy']])) errors.push({ path: 'copy.' + key, message: 'Complete this page text before publishing.' })
    const ui = validateMeanpackInterface(data.ui, true)
    if (ui !== true) errors.push({ path: 'ui', message: ui })
    text(data.contact?.address, 'contact.address')
  }
  for (const list of headingLists) {
    data[list]?.forEach((row, index) => text(row.title, `${list}.${index}.title`))
  }

  const references: { id: string | number; path: string; needsAlt: boolean }[] = []
  const reference = (value: unknown, path: string, needsAlt: boolean) => {
    const id = mediaID(value)
    // Payload's native upload validator handles missing required references.
    if (id !== null) references.push({ id, path, needsAlt })
  }
  reference(data.logo, 'logo', true)
  for (const [key, value] of Object.entries(data.scenes ?? {})) {
    reference(value, 'scenes.' + key, key !== 'heroFilm' && key !== 'heroPoster')
  }
  data.products?.forEach((product, index) => {
    if (product.published === false) return
    text(product.name, `products.${index}.name`)
    reference(product.image, `products.${index}.image`, false)
  })
  const chapters = new Set(data.galleryChapters?.map(chapter => chapter.slug))
  data.media?.forEach((item, index) => {
    if (item.published === false) return
    text(item.title, `media.${index}.title`)
    reference(item.file, `media.${index}.file`, item.kind === 'photo' && chapters.has(item.category))
    reference(item.poster, `media.${index}.poster`, false)
  })

  if (references.length) {
    const ids = [...new Set(references.map(item => item.id))]
    const { docs } = await req.payload.find({
      collection: 'media', locale: req.locale, fallbackLocale: false, depth: 0, pagination: false, limit: ids.length,
      where: { and: [{ tenant: { equals: mediaID(data.tenant) } }, { id: { in: ids } }] },
      overrideAccess: false, req: { ...req, query: { ...req.query } },
    })
    const byID = new Map(docs.map(item => [String(item.id), item]))
    for (const { id, path, needsAlt } of references) {
      const file = byID.get(String(id))
      if (!file?.url || !(file.url.startsWith('/assets/') || /^https:\/\/[^\s]+$/.test(file.url))) {
        errors.push({ path, message: 'Select tenant media with a public website URL before publishing.' })
      } else if (needsAlt && !hasText(file.alt)) {
        errors.push({ path, message: 'Enter alternative text in this language on the linked media before publishing.' })
      }
    }
  }

  return errors
}

const content = (data: MeanpackData) => Object.fromEntries(Object.entries(data).filter(([key]) => !['updatedAt', 'createdAt', '_editorialRevision'].includes(key)))

/** Validate before the native write, under its transaction, document lock and revision check. */
export const validateMeanpackPublication: CollectionBeforeChangeHook<MeanpackWebsite> = async ({ data, req, collection, originalDoc }) => {
  if (data._status !== 'published') return data
  const candidate = collection?.fields ? mergeMeanpackInput(collection.fields, (originalDoc ?? {}) as MeanpackData, data as MeanpackData) : data
  const all = allLanguageRequests.has(req)
  const errors = await publicationIssues(candidate as MeanpackWebsite, req, all)
  if (originalDoc?.id != null && collection?.fields) {
    for (const locale of locales) {
      if (locale === req.locale) continue
      const readReq = Object.assign(Object.create(req), req, { locale, fallbackLocale: false, query: { ...req.query }, context: { ...req.context } }) as PayloadRequest
      const translated = await req.payload.findByID({ collection: 'meanpack-websites', id: originalDoc.id, locale,
        draft: all, fallbackLocale: false, depth: 0, overrideAccess: false, user: req.user, req: readReq })
      const projected = projectMeanpackShared(collection.fields, candidate as MeanpackData, translated as unknown as MeanpackData)
      if (!all && isDeepStrictEqual(content(projected), content(translated as unknown as MeanpackData))) continue
      const issues = await publicationIssues(projected as Partial<MeanpackWebsite>, readReq, true)
      errors.push(...issues.map(issue => ({ ...issue, message: `${language[locale]}: ${issue.message} Save the translations, then use Publish all languages for shared changes.` })))
    }
  }
  if (errors.length) throw new ValidationError({ collection: 'meanpack-websites', errors })
  return data
}
