import { isStructurallySame, parse } from '@formatjs/icu-messageformat-parser'
import { validateWarrantyTerms } from './warranty-content'
import registry from './website-text-registry.json'
import { isWebsiteTextUrl } from './website-text-urls'

type WebsiteTextLocale = 'en' | 'kh' | 'cn'
export type WebsiteTextField = {
  key: string
  label: string
  english: string
  kind?: 'text' | 'image' | 'link' | 'toggle' | 'warranty'
  schemes?: string[]
  defaults?: Record<WebsiteTextLocale, string>
}
type WebsiteTextPage = {
  page: string
  label: string
  path: string
  shared?: boolean
  fields: WebsiteTextField[]
}

export const websiteTextPages = registry as WebsiteTextPage[]
const pages = new Map(websiteTextPages.map(definition => [definition.page, definition]))
export const websiteTextPage = (page: unknown) => typeof page === 'string' ? pages.get(page) : undefined
export const isSharedWebsiteTextPage = (page: unknown): boolean => websiteTextPage(page)?.shared === true

export function websiteTextDefault(field: WebsiteTextField, locale: string): string {
  if (locale === 'en' || locale === 'kh' || locale === 'cn') {
    return field.defaults?.[locale] ?? field.english
  }
  return field.english
}

export const validateWebsiteCopy = (page: unknown, copy: unknown, locale = 'en'): true | string => {
  const definition = websiteTextPage(page)
  if (!definition) return 'Choose a website page.'
  if (copy == null) return true
  if (typeof copy !== 'object' || Array.isArray(copy)) return 'Page text must be a text map.'
  const prototype = Object.getPrototypeOf(copy)
  if (prototype !== Object.prototype && prototype !== null) return 'Page text must be a text map.'

  for (const [key, value] of Object.entries(copy)) {
    const field = definition.fields.find(field => field.key === key)
    if (!field) return `Invalid text field: ${key}`
    if (field.kind === 'warranty') {
      const validation = validateWarrantyTerms(value)
      if (validation !== true) return `${field.label}: ${validation}`
      continue
    }
    if (typeof value !== 'string' || value.length > 20000) return `Invalid text field: ${key}`
    if (field.kind === 'toggle') {
      if (value !== 'true' && value !== 'false') return `${field.label}: choose on or off.`
      continue
    }
    if (field.kind === 'link' || field.kind === 'image') {
      if (key === 'announcement.imageUrl' && value === '') continue
      if (!isWebsiteTextUrl(value, field.schemes ?? [], field.kind === 'image')) {
        return field.kind === 'image'
          ? `${field.label}: enter a supported Roomchang HTTPS image URL or a website-relative image path.`
          : `${field.label}: use a valid ${field.schemes?.join(' or ')} address.`
      }
      continue
    }
    if (value === '') continue
    try {
      const parsed = parse(value)
      const localizedReference = websiteTextDefault(field, definition.shared ? 'en' : locale)
      const matchesLegacy = isStructurallySame(parse(field.english), parsed).success
      const matchesLocalized = localizedReference !== field.english && isStructurallySame(parse(localizedReference), parsed).success
      if (!matchesLegacy && !matchesLocalized) return `${field.label}: keep the original message placeholders.`
    } catch {
      return `${field.label}: invalid message formatting.`
    }
  }
  if (definition.page === 'announcement') {
    const announcement = copy as Record<string, unknown>
    if (announcement['announcement.enabled'] === 'true') {
      if (!announcement['announcement.imageUrl']) return 'Choose an announcement image before turning it on.'
      const alt = announcement['announcement.imageAlt']
      if (typeof alt !== 'string' || !alt.trim()) return 'Enter alt text before turning on the announcement.'
    }
  }
  return true
}
