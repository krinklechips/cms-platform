import { meanpackPreviewOrigin } from './meanpack-preview-origin'
import { meanpackContentHref, meanpackPreviewPath } from './meanpack-workspace'
import type { CollectionSlug, LivePreviewConfig, PayloadRequest } from 'payload'
import { getStatPreviewPath } from './stat-pages'
import { websiteTextPage } from './website-text'

export const PREVIEW_COLLECTIONS = [
  'meanpack-websites',
  'pages',
  'services',
  'doctors',
  'doctor-departments',
  'technology',
  'homepage',
  'home-services',
  'website-text',
  'site-stats',
  'feature-cards',
  'brand-logos',
  'testimonials',
  'pricing-categories',
  'pricing-items',
  'pricing-comparison-sets',
  'pricing-comparison-rows',
  'international-treatments',
  'international-steps',
  'international-why-items',
  'timeline-events',
  'branches',
  'clinical-cases',
  'news-articles',
  'community-articles',
  'partners',
  'partner-categories',
  'faq-items',
  'publications',
  'videos',
  'career-positions',
]

const comparisonPaths: Record<string, string> = {
  'implants-comparison': '/pricing/implants-comparison',
  'full-comparison': '/international/price-comparison',
}

const comparisonPath = (slug: unknown): string | null =>
  typeof slug === 'string' && Object.hasOwn(comparisonPaths, slug) ? comparisonPaths[slug] : null

// Keep aligned with the website's branches.ts SOURCE_BRANCH_SLUGS: its
// getBranchDetails() preserves these routes ahead of imported CMS slugs.
const branchSourceSlugs: Record<string, string> = {
  'fbc48bfa-9807-402f-aa7f-e0cf45d15272': 'sisowath-high-school',
  '7fcf8912-ccff-4add-8910-7c637e312473': 'rose-condo',
  'fa9eb854-e2e5-4086-b879-47d80d26200c': 'aeon-mall',
  '6da5da97-aec4-400b-a045-0df6311f78e3': 'ph-euro-park',
  '74b77631-3bd3-4bf4-bc0d-400bc4dab254': 'fun-mall',
}

function branchPath(data: Record<string, unknown>) {
  const sourceId = typeof data.sourceId === 'string'
    ? data.sourceId
    : typeof data.id === 'string' || typeof data.id === 'number' ? String(data.id) : ''
  const canonical = Object.hasOwn(branchSourceSlugs, sourceId) ? branchSourceSlugs[sourceId] : ''
  const slug = canonical || (typeof data.slug === 'string' ? data.slug.trim() : '') || sourceId
  return slug ? `/about/branches/${encodeURIComponent(slug)}` : '/contact'
}

async function comparisonRowPath(set: unknown, req: PayloadRequest | undefined, locale: 'en' | 'kh' | 'cn') {
  const relation = set && typeof set === 'object' ? set as { id?: unknown; slug?: unknown } : null
  if (typeof relation?.slug === 'string' && relation.slug) return comparisonPath(relation.slug)
  const id = relation ? relation.id : set
  if ((typeof id !== 'number' && typeof id !== 'string') || id === '' || !req?.payload) return null

  try {
    // Local API reads bypass access by default. Keep the editor's request and
    // enforce its tenant/read permissions when resolving an unpopulated set.
    const doc = await req.payload.findByID({
      collection: 'pricing-comparison-sets',
      id,
      req,
      overrideAccess: false,
      locale,
      draft: true,
      depth: 0,
      select: { slug: true },
    })
    return comparisonPath(doc?.slug)
  } catch {
    // Missing/deleted or inaccessible relationships must not preview another set.
    return null
  }
}

function statPreviewPath(data: Record<string, unknown>, req: PayloadRequest | undefined) {
  let page = req?.query?.statPage
  if (typeof page !== 'string') {
    try {
      const referrer = req?.headers?.get('referer')
      const url = referrer ? new URL(referrer) : null
      const base = `${req?.payload?.config?.routes?.admin ?? '/admin'}/collections/site-stats`
      const record = url?.pathname.startsWith(`${base}/`) ? url.pathname.slice(base.length + 1) : ''
      const matchesRecord = data.id != null ? record === encodeURIComponent(String(data.id)) : Boolean(record && !record.includes('/'))
      if (url && (url.pathname === base || matchesRecord)) {
        page = url.searchParams.get('statPage')
      }
    } catch {
      // Server actions without an editor referrer use the statistic's primary page.
    }
  }
  return getStatPreviewPath(typeof data.key === 'string' ? data.key : '', page)
}

const tenantID = (value: unknown): string | null => {
  const id = value && typeof value === 'object' ? (value as { id?: unknown }).id : value
  return typeof id === 'number' && Number.isFinite(id) || typeof id === 'string' && id.trim()
    ? String(id) : null
}

async function canPreviewDocument(collection: string, data: Record<string, unknown>, req: PayloadRequest | undefined, locale: 'en' | 'kh' | 'cn', configuredTenant: string | undefined) {
  const actor = req?.user as { roles?: string[]; tenants?: { tenant?: unknown }[] } | null | undefined
  const id = tenantID(data.id)
  if (!configuredTenant || !actor || !req?.payload || !id || !PREVIEW_COLLECTIONS.includes(collection)) return false
  if (!actor.roles?.includes('super-admin') && !actor.tenants?.some(row => tenantID(row.tenant) === configuredTenant)) return false
  try {
    // Form relationships are untrusted. Mean Pack's singleton preview also
    // requires the persisted parent and latest version to agree on ownership.
    for (const draft of collection === 'meanpack-websites' ? [false, true] : [true]) {
      const readReq = Object.assign(Object.create(req), req, { context: { ...req.context }, fallbackLocale: false })
      const saved = await req.payload.findByID({
        collection: collection as CollectionSlug, id,
        req: readReq, user: req.user, overrideAccess: false, disableErrors: true,
        locale, fallbackLocale: false, draft, depth: 0, select: { tenant: true },
      })
      if (tenantID((saved as { tenant?: unknown } | null)?.tenant) !== configuredTenant) return false
    }
    return true
  } catch {
    return false
  }
}

function meanpackPreviewPage(id: string | number, req: PayloadRequest | undefined) {
  if (typeof req?.query?.meanpackPage === 'string') return req.query.meanpackPage
  const referrer = req?.headers?.get('referer')
  if (!referrer) return null
  try {
    const url = new URL(referrer)
    const pathname = meanpackContentHref(id, undefined, req?.payload?.config?.routes?.admin)
    return url.pathname === pathname ? url.searchParams.get('meanpackPage') : null
  } catch {
    return null
  }
}

function meanpackPreviewConfig() {
  const tenant = process.env.MEANPACK_TENANT_ID?.trim()
  const secret = process.env.MEANPACK_PREVIEW_SECRET
  const origin = meanpackPreviewOrigin()
  return tenant && secret?.trim() && origin ? { origin, secret, tenant } : null
}

export async function getRoomchangPreviewPath(collection: string, data: Record<string, unknown>, loc: 'en' | 'kh' | 'cn', req?: PayloadRequest): Promise<string | null> {
  const slug = typeof data?.slug === 'string' ? encodeURIComponent(data.slug.trim()) : ''
  const pages: Record<string, string | null> = {
    services: slug ? `/services/${slug}` : '/services',
    pages: slug ? `/${slug}` : null,
    doctors: '/team',
    'doctor-departments': '/team',
    technology: slug ? `/technology/${slug}` : '/technology',
    homepage: '',
    'home-services': '#services',
    'website-text': websiteTextPage(data?.page)?.path ?? null,
    'site-stats': statPreviewPath(data ?? {}, req),
    'feature-cards': '',
    'brand-logos': '',
    testimonials: '/about/testimonials',
    'pricing-categories': '/pricing',
    'pricing-items': '/pricing',
    'international-treatments': '/international',
    'international-steps': '/international',
    'international-why-items': '/international',
    'timeline-events': '/about',
    branches: branchPath(data ?? {}),
    'clinical-cases': slug ? `/clinical-results/${slug}` : '/clinical-results',
    'news-articles': slug ? `/about/news/${slug}` : '/about/news',
    'community-articles': slug ? `/about/community/${slug}` : '/about/community',
    partners: '/about/partnerships',
    'partner-categories': '/about/partnerships',
    'faq-items': '/blog/faq',
    publications: '/blog/publications',
    videos: data?.category === 'dentist-talk' ? '/blog/dentist-talks'
      : data?.category === 'testimonial' ? '/about/testimonials' : null,
    'career-positions': slug ? `/about/careers/${slug}` : '/about/careers',
  }
  const page = collection === 'pricing-comparison-sets'
    ? comparisonPath(data?.slug)
    : collection === 'pricing-comparison-rows'
      ? await comparisonRowPath(data?.set, req, loc)
      : Object.hasOwn(pages, collection) ? pages[collection] : null
  return page
}

export const getPreviewUrl: Exclude<LivePreviewConfig['url'], string | null | undefined> = async ({ data, locale, collectionConfig, req }) => {
  const loc = locale?.code === 'kh' || locale?.code === 'cn' ? locale.code : 'en'
  const collection = collectionConfig?.slug ?? ''
  if (collection === 'meanpack-websites') {
    const config = meanpackPreviewConfig()
    const id = tenantID(data?.id)
    if (!id || !config || (locale?.code && locale.code !== loc)
      || !await canPreviewDocument(collection, data ?? {}, req, loc, config.tenant)) return null
    const url = new URL('/api/preview', config.origin)
    url.searchParams.set('secret', config.secret)
    url.searchParams.set('redirect', meanpackPreviewPath(loc, meanpackPreviewPage(id, req)))
    return url.href
  }
  if (!await canPreviewDocument(collection, data ?? {}, req, loc, process.env.DUMMY_SITE_TENANT_ID?.trim())) return null
  const page = await getRoomchangPreviewPath(collection, data ?? {}, loc, req)
  if (page === null) return null

  const configuredSite = process.env.DUMMY_SITE_URL || 'http://localhost:3200'
  let end = configuredSite.length
  while (end > 0 && configuredSite[end - 1] === '/') end--
  const site = configuredSite.slice(0, end)
  const target = `/${loc}${page}`
  const secret = process.env.PREVIEW_SECRET
  return secret
    ? `${site}/api/preview?secret=${encodeURIComponent(secret)}&redirect=${encodeURIComponent(target)}`
    : `${site}${target}`
}
