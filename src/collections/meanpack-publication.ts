import { ValidationError, type CollectionBeforeChangeHook } from 'payload'
import type { MeanpackWebsite } from '../payload-types'
import { mediaID } from '../lib/media-validation'

const headingLists = ['phases', 'processStages', 'capabilities', 'qualityChecks', 'principles', 'galleryChapters', 'routeSteps'] as const
const hasText = (value: unknown) => typeof value === 'string' && value.trim().length > 0

/** Payload's field beforeValidate pass has resolved omitted values from the current locale by stable row ID. */
export const validateMeanpackPublication: CollectionBeforeChangeHook<MeanpackWebsite> = async ({ data, req }) => {
  if (data._status !== 'published') return data
  const errors: { path: string; message: string }[] = []
  const text = (value: unknown, path: string) => {
    if (!hasText(value)) errors.push({ path, message: 'Enter text in this language before publishing.' })
  }
  // Required page-copy fields already have native presence validation. Also reject whitespace-only copy.
  for (const [key, value] of Object.entries(data.copy ?? {})) {
    if (value) text(value, 'copy.' + key)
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

  if (errors.length) throw new ValidationError({ collection: 'meanpack-websites', errors })
  return data
}
