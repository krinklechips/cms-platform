import type { PayloadRequest } from 'payload'
import { ENOCH_CMS_ORIGIN, ENOCH_PAGES, ENOCH_PAGES_SLUG, ENOCH_SITE_URL, ENOCH_TENANT_SLUG } from '../collections/EnochEditorial'
import { COLLECTION_LABELS } from './collection-labels'
import { cmsPublicOrigin } from './cms-browser-security'
import { isCollectionEntitled } from './content-collections'
import { normalizeHost } from './get-tenant-by-host'
import { getWebsiteTextListHref, getWebsiteTextRecordHref } from './page-editing-links'
import { SITE_PAGES } from './site-pages'
import { websiteTextPages } from './website-text'

export const TENANT_PAGES_PATH = '/tenant-pages'
export const pageWorkspaces = {
  roomchang: { label: 'Roomchang', cmsOrigin: 'https://roomchang.serviettelab.com', siteOrigin: 'https://www.roomchang.com' },
  [ENOCH_TENANT_SLUG]: { label: 'wearenoch', cmsOrigin: ENOCH_CMS_ORIGIN, siteOrigin: ENOCH_SITE_URL },
} as const

export type PageWorkspace = keyof typeof pageWorkspaces

export function isPageWorkspace(value: unknown): value is PageWorkspace {
  return typeof value === 'string' && Object.hasOwn(pageWorkspaces, value)
}

export function tenantPagesHref(workspace: PageWorkspace, admin = '/admin', customPage = 1) {
  const query = new URLSearchParams({ workspace })
  if (customPage > 1) query.set('customPage', String(customPage))
  return `${admin}${TENANT_PAGES_PATH}?${query}`
}

export function canViewTenantPages(req: PayloadRequest) {
  if (req.user?.collection !== 'users' || !req.user.roles?.includes('super-admin')) return false
  const host = normalizeHost(req.headers.get('x-forwarded-host') ?? req.headers.get('host'))
  return host === new URL(cmsPublicOrigin()).hostname || host === 'www.serviettelab.com'
    || (process.env.NODE_ENV !== 'production' && host === 'localhost')
}

type EditorLink = { label: string; href: string }
export type TenantPageRow = { key: string; label: string; path: string; editors: EditorLink[] }
const sharedText = new Set(['branch-pages', 'navigation', 'footer', 'interface', 'consent', 'site-settings'])
const roomchangTextPages = websiteTextPages.filter(({ page }) => !sharedText.has(page))
  .sort((left, right) => Number(right.page === 'home') - Number(left.page === 'home'))
const enochPaths = { homepage: '/', banner: '/', about: '/about/', faq: '/faq/' }
const comparisonSetByPath: Record<string, string> = {
  '/en/pricing/implants-comparison': 'implants-comparison',
  '/en/international/price-comparison': 'full-comparison',
}

function roomchangBuiltInPages(admin: string, origin: string, enabled: unknown, textIDs: Map<string, number>) {
  const collections = (path: string, parts: readonly { collection: string }[]): EditorLink[] =>
    [...new Set(parts.map(part => part.collection))].flatMap(slug => {
      if (slug === 'website-text' || !isCollectionEntitled(enabled, slug)) return []
      const comparisonSet = comparisonSetByPath[path]
      if (comparisonSet && slug === 'pricing-comparison-rows') return []
      const filter = comparisonSet && slug === 'pricing-comparison-sets'
        ? `?${new URLSearchParams({ 'where[slug][equals]': comparisonSet })}` : ''
      return [{ label: COLLECTION_LABELS[slug]?.plural ?? slug, href: `${origin}${admin}/collections/${slug}${filter}` }]
    })

  const pages = roomchangTextPages.map(({ page, label, path }): TenantPageRow => {
    const websitePath = path === '/' ? '/en' : `/en${path}`
    const usePricingEditor = page === 'pricing' && ['website-text', 'pricing-categories', 'pricing-items']
      .every(slug => isCollectionEntitled(enabled, slug))
    if (usePricingEditor) {
      return { key: page, label, path: websitePath, editors: [{ label: 'Pricing editor', href: `${origin}${admin}/pricing` }] }
    }
    const sections = SITE_PAGES.find(entry => entry.path === websitePath && entry.parts.some(part => part.collection !== 'website-text'))
    const editors = collections(websitePath, sections?.parts ?? [])
    if (isCollectionEntitled(enabled, 'website-text')) {
      const id = textIDs.get(page)
      const href = id === undefined ? getWebsiteTextListHref(page, admin) : getWebsiteTextRecordHref(page, id, admin)
      editors.push({ label: 'Page text', href: origin + href })
    }
    return { key: page, label, path: websitePath, editors }
  })
  const recordPages = SITE_PAGES.filter(({ path }) => path.includes('[')).map(({ page, path, parts }) => ({
    key: path, label: page, path, editors: collections(path, parts),
  }))
  return [...pages, ...recordPages]
}

export async function readTenantPageInventory(req: PayloadRequest, workspace: PageWorkspace, customPage = 1) {
  const { payload, user } = req
  const admin = payload.config.routes.admin
  const { cmsOrigin } = pageWorkspaces[workspace]
  const { docs: [tenant] } = await payload.find({
    collection: 'tenants', req, user, overrideAccess: false, depth: 0, limit: 1,
    where: { slug: { equals: workspace } }, select: { name: true, domains: { domain: true }, enabledCollections: true },
  })
  if (!tenant || !tenant.domains?.some(({ domain }) => normalizeHost(domain) === new URL(cmsOrigin).hostname)) return null

  const scoped = { user, overrideAccess: false, depth: 0, where: { tenant: { equals: tenant.id } } } as const
  if (workspace === ENOCH_TENANT_SLUG) {
    const { docs } = await payload.find({
      ...scoped, req: { ...req }, collection: ENOCH_PAGES_SLUG, draft: true,
      limit: ENOCH_PAGES.length, select: { page: true },
    })
    const builtIn: TenantPageRow[] = ENOCH_PAGES.map(({ label, value }) => {
      const doc = docs.find(({ page }) => page === value)
      return { key: value, label: value === 'banner' ? 'Homepage banner' : label, path: enochPaths[value], editors: doc
        ? [{ label: `Open ${label} editor`, href: `${cmsOrigin}${admin}/collections/${ENOCH_PAGES_SLUG}/${encodeURIComponent(doc.id)}` }]
        : [] }
    })
    return { name: tenant.name, builtIn, custom: null }
  }

  const enabled = tenant.enabledCollections
  const [text, custom] = await Promise.all([
    isCollectionEntitled(enabled, 'website-text') ? payload.find({
      ...scoped, req: { ...req }, collection: 'website-text', limit: roomchangTextPages.length, select: { page: true },
      where: { and: [scoped.where, { page: { in: roomchangTextPages.map(({ page }) => page) } }] },
    }) : null,
    isCollectionEntitled(enabled, 'pages') ? payload.find({
      ...scoped, req: { ...req }, collection: 'pages', locale: 'en', draft: true, page: customPage,
      limit: 25, sort: ['title', 'id'], select: { title: true, slug: true },
    }) : null,
  ])
  const textIDs = new Map(text?.docs.map(({ id, page }) => [page, id]))
  const builtIn = roomchangBuiltInPages(admin, cmsOrigin, enabled, textIDs)
  const customRows: TenantPageRow[] = custom?.docs.map(({ id, title, slug }) => ({
    key: String(id), label: title?.trim() || 'Untitled page', path: slug ? `/en/${slug}` : '',
    editors: [{ label: 'Open page editor', href: `${cmsOrigin}${admin}/collections/pages/${encodeURIComponent(id)}` }],
  })) ?? []
  return { name: tenant.name, builtIn, custom: custom && {
    rows: customRows, current: customPage, previous: custom.prevPage, next: custom.nextPage, total: custom.totalDocs,
  } }
}
