import type { NavigationGroup } from './navigation-state'
import { meanpackPreviewOrigin } from './meanpack-preview-origin'

export const MEANPACK_SECTIONS = [
  { key: 'crops', label: 'Crops', tabIndex: 4, description: 'Crop names, product descriptions, featured crops and product photos.' },
  { key: 'packing', label: 'Packing process', tabIndex: 5, description: 'Receiving, preparing, packing, protecting and dispatching produce.' },
  { key: 'quality', label: 'Page details', tabIndex: 6, description: 'Quality checks, capabilities, principles and the produce journey.' },
  { key: 'gallery', label: 'Photos & films', tabIndex: 3, description: 'Gallery chapters, photo and film captions, visibility and website scene images.' },
  { key: 'contact', label: 'Buyer enquiries & business identity', tabIndex: 2, description: 'Contact details, messaging links, address, company names and logo.' },
  { key: 'pages', label: 'Page text', tabIndex: 0, description: 'Headings, stories, introductions and button text.' },
  { key: 'shared', label: 'Navigation & enquiry text', tabIndex: 1, description: 'Menu labels, enquiry fields, buttons and other shared website wording.' },
] as const

export type MeanpackSection = (typeof MEANPACK_SECTIONS)[number]['key']

export const MEANPACK_PAGES = [
  { key: 'home', label: 'Home page', path: '', tabs: ['gallery', 'crops', 'quality'] },
  { key: 'products', label: 'Products', path: '/products', tabs: ['crops'] },
  { key: 'services', label: 'Services', path: '/services', tabs: ['packing'] },
  { key: 'facility', label: 'Packing facility', path: '/facility', tabs: ['quality'] },
  { key: 'quality', label: 'Quality', path: '/quality', tabs: ['gallery', 'quality'] },
  { key: 'gallery', label: 'Gallery', path: '/gallery', tabs: ['gallery'] },
  { key: 'about', label: 'About Mean Pack', path: '/about', tabs: ['gallery', 'contact'] },
  { key: 'partnerships', label: 'Partnerships & enquiries', path: '/partnerships', tabs: ['quality', 'contact', 'crops', 'shared'] },
  { key: 'privacy', label: 'Privacy', path: '/privacy', tabs: ['shared', 'contact'] },
] as const satisfies readonly { key: string; label: string; path: string; tabs: readonly MeanpackSection[] }[]

type MeanpackPage = (typeof MEANPACK_PAGES)[number]
export type MeanpackPageKey = MeanpackPage['key']

export function findMeanpackPage(key: unknown): MeanpackPage | undefined {
  return MEANPACK_PAGES.find(page => page.key === key)
}

export function meanpackPreviewPath(locale: 'en' | 'kh' | 'cn', key: unknown) {
  return `/${locale}${findMeanpackPage(key)?.path ?? ''}`
}

export function meanpackPageFieldClass(...pages: MeanpackPageKey[]) {
  return ['meanpack-page-field', ...pages.map(page => `meanpack-page-field--${page}`)].join(' ')
}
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

export function meanpackContentHref(id: string | number, section?: MeanpackSection, admin = '/admin', locale?: string, page?: MeanpackPageKey) {
  const params = new URLSearchParams()
  if (section) params.set('meanpackSection', section)
  if (locale === 'en' || locale === 'kh' || locale === 'cn') params.set('locale', locale)
  if (page) params.set('meanpackPage', page)
  const query = params.toString()
  return `${admin}/collections/meanpack-websites/${encodeURIComponent(String(id))}${query ? '?' + query : ''}`
}

/** Operates only on entries already filtered through Payload's visibility and read permissions. */
export function meanpackNavigation(groups: NavigationGroup[], id?: string | number, admin = '/admin', locale?: string): NavigationGroup[] {
  const allowed = groups.flatMap(group => group.items)
  const website = allowed.find(item => item.id === 'nav-meanpack-websites')
  const media = allowed.find(item => item.id === 'nav-media')
  const settings: NavigationGroup['items'] = []
  const navigation: NavigationGroup[] = []

  if (website && id != null) {
    navigation.push({
      label: 'Website pages',
      items: MEANPACK_PAGES.map(page => ({
        id: `nav-meanpack-page-${page.key}`, label: page.label,
        href: meanpackContentHref(id, undefined, admin, locale, page.key), sameDocument: true,
      })),
    })
    for (const key of ['shared', 'contact'] as const) {
      const section = MEANPACK_SECTIONS.find(item => item.key === key)!
      settings.push({
        id: `nav-meanpack-${key}`, label: section.label,
        href: meanpackContentHref(id, key, admin, locale), sameDocument: true,
      })
    }
    settings.push({
      ...website, label: 'All website content',
      href: meanpackContentHref(id, undefined, admin, locale), sameDocument: true,
    })
  }
  if (media) settings.push({ ...media, label: 'Photos & files' })
  if (settings.length) navigation.push({ label: 'Shared content', items: settings })
  return navigation
}

export function hasWorkspaceMembership(tenant: { id: string | number } | null, user: { roles?: string[]; tenants?: { tenant?: unknown }[] | null } | null | undefined) {
  return Boolean(tenant && user && (user.roles?.includes('super-admin') || user.tenants?.some(row => {
    const owner = row.tenant && typeof row.tenant === 'object' && 'id' in row.tenant ? row.tenant.id : row.tenant
    return String(owner) === String(tenant.id)
  })))
}
