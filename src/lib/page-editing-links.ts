import { legalPages, legalPagesList, type NavigationGroup } from './navigation-state'
import { isSharedWebsiteTextPage, websiteTextPage } from './website-text'

const shortcutGroups = [
  { label: 'Pricing Page', pages: [
    { page: 'pricing', label: 'Pricing text' },
    { page: 'warranty', label: 'Warranty' },
  ] },
  { label: 'Legal Pages', pages: legalPages },
  { label: 'Website Text', pages: [
    { page: 'site-settings', label: 'Shared images and contact links' },
    { page: 'consent', label: 'Cookie Consent Banner' },
  ] },
]

const announcementShortcut = { page: 'announcement', label: 'Announcement' }
const shortcutPages = new Set([announcementShortcut.page, ...shortcutGroups.flatMap(({ pages }) => pages.map(({ page }) => page))])
const listPath = (adminRoute: string) => `${adminRoute.replace(/\/$/, '')}/collections/website-text`
const supportedLocale = (locale: unknown) => locale === 'en' || locale === 'kh' || locale === 'cn' ? locale : undefined
const editingLocale = (page: string, locale: unknown) => isSharedWebsiteTextPage(page) ? 'en' : supportedLocale(locale)

export function getWebsiteTextListHref(page: string, adminRoute = '/admin', locale?: unknown): string {
  const query = new URLSearchParams({ 'where[page][equals]': page, contentPage: page })
  const language = editingLocale(page, locale)
  if (language) query.set('locale', language)
  return `${listPath(adminRoute)}?${query}`
}

export function getWebsiteTextRecordHref(page: string, id: string | number, adminRoute = '/admin', locale?: unknown): string {
  const path = `${listPath(adminRoute)}/${encodeURIComponent(id)}`
  const query = new URLSearchParams()
  if (shortcutPages.has(page)) query.set('contentPage', page)
  const language = editingLocale(page, locale)
  if (language) query.set('locale', language)
  return query.size ? `${path}?${query}` : path
}

type FormatWebsiteTextDocURLArgs = {
  defaultURL: string
  doc: Record<string, unknown>
  req: {
    headers: Pick<Headers, 'get'>
    locale?: unknown
    payload: { config: { routes: { admin: string } } }
    query?: Record<string, unknown>
    searchParams?: Pick<URLSearchParams, 'get'>
  }
  viewType?: string
}

function getReferrerLocale(headers: Pick<Headers, 'get'>, pathname: string) {
  const referrer = headers.get('referer')
  if (!referrer) return
  try {
    const url = new URL(referrer)
    if (url.pathname === pathname) return supportedLocale(url.searchParams.get('locale'))
  } catch {
    // A malformed referrer carries no list context.
  }
}

export function formatWebsiteTextDocURL({ defaultURL, doc, req, viewType }: FormatWebsiteTextDocURLArgs): string {
  const page = websiteTextPage(doc.page)
  if (viewType === 'trash' || !page || (typeof doc.id !== 'number' && typeof doc.id !== 'string')) return defaultURL
  const adminRoute = req.payload.config.routes.admin
  const locale = supportedLocale(req.query?.locale) ??
    supportedLocale(req.searchParams?.get('locale')) ??
    getReferrerLocale(req.headers, listPath(adminRoute)) ??
    supportedLocale(req.locale)
  return getWebsiteTextRecordHref(page.page, doc.id, adminRoute, locale)
}

export function withPageEditingLinks(groups: NavigationGroup[], adminRoute = '/admin', locale?: unknown, tenant?: string): NavigationGroup[] {
  // The collection item has already passed Payload's visibility and read checks.
  const websiteTextGroup = groups.find(({ items }) => items.some(({ id }) => id === 'nav-website-text'))
  if (!websiteTextGroup) return groups

  const result = [...groups]
  for (const shortcutGroup of shortcutGroups) {
    const label = shortcutGroup.label === 'Website Text' ? websiteTextGroup.label : shortcutGroup.label
    const index = result.findIndex((group) => group.label === label)
    const pages = shortcutGroup.label === 'Website Text' && tenant === 'roomchang'
      ? [...shortcutGroup.pages, announcementShortcut] : shortcutGroup.pages
    const shortcuts = pages.map(({ page, label }) => ({
      id: `nav-website-text-${page}`, label, href: getWebsiteTextListHref(page, adminRoute, locale),
    }))
    if (index === -1) {
      result.push({ label, items: shortcuts })
    } else {
      const items = result[index].items.filter(({ id }) => !shortcuts.some((shortcut) => shortcut.id === id))
      result[index] = { label, items: [...items, ...shortcuts] }
    }
  }
  return result
}

export function withRoomchangLegalPages(groups: NavigationGroup[], adminRoute = '/admin'): NavigationGroup[] {
  const shortcutIds = new Set(legalPages.map(({ page }) => `nav-website-text-${page}`))
  return groups.map(group => {
    if (group.label !== 'Legal Pages' || !group.items.some(({ id }) => shortcutIds.has(id))) return group
    const query = new URLSearchParams({ contentPage: legalPagesList, locale: 'en' })
    legalPages.forEach(({ page }, index) => query.set(`where[page][in][${index}]`, page))
    const remainingItems = group.items.filter(({ id }) => !shortcutIds.has(id))
    return {
      ...group,
      standalone: remainingItems.length === 0 ? true : undefined,
      items: [{ id: 'nav-website-text-legal-pages', label: group.label, href: `${listPath(adminRoute)}?${query}` }, ...remainingItems],
    }
  })
}

/** Roomchang gets a single entry point while native collection URLs remain available. */
export function withRoomchangPricingEditor(groups: NavigationGroup[], adminRoute = '/admin', locale?: unknown): NavigationGroup[] {
  const sources = ['nav-pricing-categories', 'nav-pricing-items', 'nav-website-text-pricing']
  const language = supportedLocale(locale)
  return groups.map(group => {
    if (group.label !== 'Pricing Page' || !sources.every(id => group.items.some(item => item.id === id))) return group
    return { ...group, items: [
      { id: 'nav-roomchang-pricing', label: 'Pricing editor', href: `${adminRoute.replace(/\/$/, '')}/pricing${language ? `?locale=${language}` : ''}` },
      ...group.items.filter(item => !sources.includes(item.id)),
    ] }
  })
}
