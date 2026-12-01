import type { NavigationGroup } from './navigation-state'
import { meanpackPreviewOrigin } from './meanpack-preview-origin'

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

export function getMeanpackWorkspace(slug: string | null | undefined, env: Record<string, string | undefined> = process.env): MeanpackWorkspace | null {
  if (slug !== 'meanpack') return null
  return {
    siteUrl: 'https://meanpack.com', previewUrl: meanpackPreviewOrigin(env),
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
  const items = groups.flatMap(group => group.items).filter(item => (item.id === 'nav-meanpack-websites' && id != null) || item.id === 'nav-media')
    .map(item => item.id === 'nav-meanpack-websites'
      ? { ...item, label: 'Website content', href: id == null ? item.href : meanpackContentHref(id, undefined, admin) }
      : { ...item, label: 'Photos & files' })
  return items.length ? [{ label: 'Mean Pack', items }] : []
}

export function hasWorkspaceMembership(tenant: { id: string | number } | null, user: { roles?: string[]; tenants?: { tenant?: unknown }[] | null } | null | undefined) {
  return Boolean(tenant && user && (user.roles?.includes('super-admin') || user.tenants?.some(row => {
    const owner = row.tenant && typeof row.tenant === 'object' && 'id' in row.tenant ? row.tenant.id : row.tenant
    return String(owner) === String(tenant.id)
  })))
}
