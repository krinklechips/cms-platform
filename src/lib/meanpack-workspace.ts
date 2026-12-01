import type { Payload, TypedUser } from 'payload'
import type { MeanpackWebsite } from '../payload-types'
import type { NavigationGroup } from './navigation-state'

export const MEANPACK_SECTIONS = [
  { key: 'crops', label: 'Crops & products', tabIndex: 4, description: 'Crop names, product descriptions, featured crops and product photos.' },
  { key: 'packing', label: 'Packing process', tabIndex: 5, description: 'Receiving, preparing, packing, protecting and dispatching produce.' },
  { key: 'quality', label: 'Quality & business values', tabIndex: 6, description: 'Quality checks, capabilities, principles and the produce journey.' },
  { key: 'gallery', label: 'Orchard photos & films', tabIndex: 3, description: 'Gallery chapters, photo and film captions, visibility and website scene images.' },
  { key: 'contact', label: 'Buyer enquiries & business identity', tabIndex: 2, description: 'Contact details, messaging links, address, company names and logo.' },
  { key: 'pages', label: 'Page text', tabIndex: 0, description: 'Existing home, crop, service, facility, quality, about and privacy page copy.' },
  { key: 'shared', label: 'Navigation & enquiry text', tabIndex: 1, description: 'Menu labels, enquiry fields, buttons and other shared website wording.' },
] as const

export type MeanpackSection = (typeof MEANPACK_SECTIONS)[number]['key']
export type MeanpackWorkspace = {
  siteUrl: string
  previewUrl?: string
  environmentLabel: string
  environmentDescription: string
}

const origin = (value?: string) => {
  if (!value?.trim()) return undefined
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) return undefined
    return url.origin
  } catch { return undefined }
}

export function getMeanpackWorkspace(slug: string | null | undefined, env: Record<string, string | undefined> = process.env): MeanpackWorkspace | null {
  if (slug !== 'meanpack') return null
  return {
    siteUrl: 'https://meanpack.com', previewUrl: origin(env.MEANPACK_SITE_URL),
    environmentLabel: 'Mean Pack workspace',
    environmentDescription: 'Publishing updates the live Mean Pack website. Saved drafts stay private.',
  }
}

export function meanpackContentHref(id: string | number, section?: MeanpackSection, admin = '/admin', locale?: string) {
  const params = new URLSearchParams()
  if (section) params.set('meanpackSection', section)
  if (locale === 'en' || locale === 'kh' || locale === 'cn') params.set('locale', locale)
  const query = params.toString()
  return `${admin}/collections/meanpack-websites/${encodeURIComponent(String(id))}${query ? '?' + query : ''}`
}

/** Operates only on entries already filtered through Payload's visibility and read permissions. */
export function meanpackNavigation(groups: NavigationGroup[], id?: string | number, admin = '/admin'): NavigationGroup[] {
  const items = groups.flatMap(group => group.items).filter(item => item.id === 'nav-meanpack-websites' || item.id === 'nav-media')
    .map(item => item.id === 'nav-meanpack-websites'
      ? { ...item, label: 'Website content', href: id == null ? item.href : meanpackContentHref(id, undefined, admin) }
      : { ...item, label: 'Photos & files' })
  return items.length ? [{ label: 'Mean Pack', items }] : []
}

type WorkspaceTenant = { id: string | number; slug: string; enabledCollections: string[] }

export async function readMeanpackWebsite(payload: Payload, tenant: WorkspaceTenant, user: TypedUser | null): Promise<MeanpackWebsite | null> {
  if (tenant.slug !== 'meanpack' || !tenant.enabledCollections.includes('meanpack-websites') || !user) return null
  try {
    const { docs } = await payload.find({ collection: 'meanpack-websites', where: { tenant: { equals: tenant.id } },
      draft: true, fallbackLocale: false, depth: 0, limit: 2, overrideAccess: false, user })
    if (docs.length !== 1) return null
    const doc = docs[0]
    const owner = typeof doc.tenant === 'object' ? doc.tenant?.id : doc.tenant
    return String(owner) === String(tenant.id) ? doc : null
  } catch { return null }
}
