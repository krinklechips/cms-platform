import { ENOCH_PAGES_SLUG, ENOCH_TENANT_SLUG } from '@/collections/EnochEditorial'
import { readMeanpackWebsite } from '@/lib/meanpack-workspace-access'
import React from 'react'
import Link from 'next/link'
import { DefaultNav } from '@payloadcms/next/rsc'
import { EntityType, groupNavItems } from '@payloadcms/ui/shared'
import { getTranslation } from '@payloadcms/translations'
import type { Payload, TypedUser } from 'payload'
import { getTenantByHost, normalizeHost, type TenantBranding } from '@/lib/get-tenant-by-host'
import { TenantNavigation, type TenantNavigationGroup } from './TenantNavigation'
import { PlatformBackLink } from './PlatformBackLink'
import { withStatPageLinks } from '@/lib/stat-pages'
import { withPageEditingLinks, withRoomchangPricingEditor } from '@/lib/page-editing-links'
import { dentalCollections, getDentalWorkspace } from '@/lib/dental-workspaces'
import { isCollectionEntitled } from '@/lib/content-collections'
import { getMeanpackWorkspace, hasWorkspaceMembership, meanpackNavigation } from '@/lib/meanpack-workspace'
import { readWorkspaceSeoPlan, SEO_KEYWORD_PLANS } from '@/lib/seo-keyword-plans'

/**
 * Custom admin Nav — three cases:
 *  - super-admin on a TENANT's domain (roomchang.serviettelab.com): the tenant's
 *    own page-grouped content sidebar ("Home Page", "Services Page", …) plus a
 *    link back to the platform. This is the fix for "I don't know where to click
 *    to edit what page" — the owner previously got platform links only and had
 *    to go through the dashboard's "Open content" dropdown.
 *  - super-admin on the PLATFORM domain (serviettelab.com): the slim Serviette
 *    Labs sidebar (unchanged).
 *  - tenant users: Payload's DefaultNav (their module-gated page groups).
 *
 * Nav is a PROVEN-SAFE slot for async server work (DefaultNav is itself async;
 * the dashboard view already resolves the host tenant this way). Do NOT move
 * this kind of lookup into admin.components.graphics — that white-screens.
 */

type PopulatedTenant = { name?: string; slug?: string } | number | null

type NavServerProps = React.ComponentProps<typeof DefaultNav> & {
  user?: {
    roles?: string[]
    tenants?: { tenant?: PopulatedTenant }[] | null
  } | null
  // serverProps handed to a server Nav by @payloadcms/next Default template
  payload?: Payload
  req?: { headers?: Headers }
  visibleEntities?: { collections?: string[]; globals?: string[] }
}

/** Platform-management collections — hidden from a tenant workspace sidebar. */
const PLATFORM_COLLECTIONS = new Set(['tenants', 'modules', 'invoices', 'users'])

/** Human tenant name from the user's (depth-populated) tenant membership */
function tenantNameOf(user: NavServerProps['user']): string | null {
  const t = user?.tenants?.[0]?.tenant
  if (t && typeof t === 'object') return t.name ?? t.slug ?? null
  return null
}

const S: Record<string, React.CSSProperties> = {
  wrap: { display: 'flex', flexDirection: 'column', gap: 2, padding: '24px 16px' },
  brand: {
    fontSize: 13,
    fontWeight: 700,
    letterSpacing: '0.08em',
    textTransform: 'uppercase',
    color: 'var(--theme-elevation-500)',
    margin: '0 8px 12px',
  },
  link: {
    display: 'block',
    padding: '8px 10px',
    borderRadius: 6,
    color: 'var(--theme-text)',
    textDecoration: 'none',
    fontSize: 14,
  },
  divider: { height: 1, background: 'var(--theme-elevation-100)', margin: '12px 0' },
  hint: { fontSize: 11, color: 'var(--theme-elevation-400)', margin: '8px 10px 0', lineHeight: 1.5 },
  // Tenant workspace banner — unmistakable "whose CMS am I in" marker at the
  // top of the sidebar for tenant users.
  tenantBanner: {
    margin: '16px 12px 4px',
    padding: '10px 12px',
    borderRadius: 8,
    background: 'var(--theme-elevation-50)',
    border: '1px solid var(--theme-elevation-150)',
  },
  tenantLabel: {
    fontSize: 10,
    fontWeight: 600,
    letterSpacing: '0.1em',
    textTransform: 'uppercase',
    color: 'var(--theme-elevation-450)',
    margin: 0,
  },
  tenantName: {
    fontSize: 14,
    fontWeight: 700,
    color: 'var(--theme-text)',
    margin: '2px 0 0',
    lineHeight: 1.3,
  },
}

const LINKS: [string, string][] = [
  ['Dashboard', '/admin'],
  ['Tenants', '/admin/collections/tenants'],
  ['Modules', '/admin/collections/modules'],
  ['ENOCH website', `/admin/collections/${ENOCH_PAGES_SLUG}`],
  ['SEO keywords', `/admin/collections/${SEO_KEYWORD_PLANS}`],
  ['Invoices', '/admin/collections/invoices'],
  ['Users', '/admin/collections/users'],
]

export const PlatformNav: React.FC<NavServerProps> = async (props) => {
  const isSuperAdmin = Boolean(props.user?.roles?.includes('super-admin'))
  const tenantNav = async (visibleCollections: string[], tenant?: TenantBranding | null) => {
    if (!props.payload || !props.i18n || !props.permissions) return <DefaultNav {...props} />
    const adminRoute = props.payload.config.routes.admin
    // Use the same visibility AND read-permission filtering as DefaultNav.
    const dental = getDentalWorkspace(tenant?.slug)
    const scopedCollections = visibleCollections.filter(slug =>
      slug !== SEO_KEYWORD_PLANS &&
      (dental || !dentalCollections.some(collection => slug === collection)) &&
      (slug !== ENOCH_PAGES_SLUG || tenant?.slug === ENOCH_TENANT_SLUG) &&
      (slug !== 'meanpack-websites' || tenant?.slug === 'meanpack'))
    const isEnoch = tenant?.slug === ENOCH_TENANT_SLUG
    const workspaceCollections = isEnoch
      ? scopedCollections.filter(slug => slug === ENOCH_PAGES_SLUG || slug === 'media')
      : dental ? scopedCollections.filter(slug => slug === 'media' || (dentalCollections.some(collection => slug === collection)
        && isCollectionEntitled(tenant?.enabledCollections, slug))) : scopedCollections
    const groups = groupNavItems([
      ...props.payload.config.collections.filter((collection) => workspaceCollections.includes(collection.slug)).map((entity) => ({ type: EntityType.collection as const, entity })),
      ...props.payload.config.globals.filter((global) => props.visibleEntities?.globals?.includes(global.slug)).map((entity) => ({ type: EntityType.global as const, entity })),
    ], props.permissions, props.i18n)
    const navigation: TenantNavigationGroup[] = groups.map((group) => ({
      label: group.label,
      items: group.entities.map((entity) => ({
        label: getTranslation(entity.label, props.i18n),
        href: `${adminRoute}/${entity.type}/${entity.slug}`,
        id: `nav-${entity.slug}`,
      })),
    }))
    const workspace = getMeanpackWorkspace(tenant?.slug)
    const website = workspace && tenant && visibleCollections.includes('meanpack-websites')
      ? await readMeanpackWebsite(props.payload, tenant, props.user as TypedUser) : null
    const tenantGroups = workspace ? meanpackNavigation(navigation, website?.id, adminRoute, props.locale?.code)
      : withPageEditingLinks(withStatPageLinks(navigation, adminRoute), adminRoute, props.locale?.code)
    const seoPlan = tenant && visibleCollections.includes(SEO_KEYWORD_PLANS)
      ? await readWorkspaceSeoPlan(props.payload, tenant, props.user as TypedUser | undefined, props.req?.headers)
      : null
    const pageGroups = tenant?.slug === 'roomchang'
      ? withRoomchangPricingEditor(tenantGroups, adminRoute, props.locale?.code)
      : tenantGroups
    return <TenantNavigation groups={seoPlan ? [...pageGroups, {
      label: 'SEO',
      items: [{
        id: `nav-${SEO_KEYWORD_PLANS}`,
        label: 'Included keywords',
        href: `${adminRoute}/collections/${SEO_KEYWORD_PLANS}/${encodeURIComponent(String(seoPlan.id))}`,
      }],
    }] : pageGroups}
      environment={isEnoch ? { label: 'ENOCH workspace', description: 'Publishing updates wearenoch.com. Drafts stay private.' }
        : dental ? { label: 'Website workspace', description: 'Edit page headings and your product catalogue.' }
        : workspace ? { label: workspace.environmentLabel, description: workspace.environmentDescription } : undefined}
      footer={<PlatformBackLink payload={props.payload} user={props.user} />} />
  }

  // Super-admin on a tenant's own domain → give them that tenant's workspace.
  if (isSuperAdmin) {
    let hostTenant: TenantBranding | null = null
    try {
      const host = normalizeHost(
        props.req?.headers?.get('x-forwarded-host') ?? props.req?.headers?.get('host'),
      )
      if (props.payload && host) hostTenant = await getTenantByHost(props.payload, host)
    } catch {
      // Unresolvable host → fall through to the platform sidebar.
    }

    if (hostTenant) {
      // NEW object: props.visibleEntities is read-only under React 19 and
      // mutating it throws ("Cannot assign to read only property").
      const scopedProps = {
        ...props,
        visibleEntities: {
          collections: (props.visibleEntities?.collections ?? []).filter(
            (slug) => !PLATFORM_COLLECTIONS.has(slug) && (slug === 'media' || slug === SEO_KEYWORD_PLANS ||
              (slug === ENOCH_PAGES_SLUG && hostTenant?.slug === ENOCH_TENANT_SLUG) ||
              isCollectionEntitled(hostTenant?.enabledCollections, slug)),
          ),
          globals: props.visibleEntities?.globals ?? [],
        },
      } as NavServerProps

      // MUST return a SINGLE element. Returning a fragment here puts extra
      // children into the admin template's layout container, which renders a
      // second sidebar panel, covers the nav-collapse chevron, and pushes the
      // main content area out of view. Branding now belongs to the separate
      // shared header slot; platform navigation remains inside this nav.
      return tenantNav(scopedProps.visibleEntities?.collections ?? [], hostTenant)
    }
  }

  if (!isSuperAdmin) {
    let tenant: TenantBranding | null = null
    if (props.payload) {
      try { tenant = await getTenantByHost(props.payload, props.req?.headers?.get('x-forwarded-host') ?? props.req?.headers?.get('host')) } catch { /* existing navigation remains available */ }
    }
    if (props.visibleEntities?.collections?.includes('meanpack-websites') && !hasWorkspaceMembership(tenant, props.user)) {
      return <TenantNavigation groups={[]} environment={{ label: 'Open your workspace', description: 'Use your business’s CMS address to open its content.' }} />
    }
    return tenantNav(props.visibleEntities?.collections ?? [], tenant)
  }

  return (
    <nav style={S.wrap}>
      <div style={S.brand}>Serviette Labs</div>
      {LINKS.map(([label, href]) => (
        <Link key={href} href={href} prefetch={false} style={S.link}>
          {label}
        </Link>
      ))}
      <div style={S.divider} />
      <div style={S.hint}>
        Tenant content: open it from the Dashboard — each tenant row has an “Open content” selector.
      </div>
      <div style={S.divider} />
      <Link href="/admin/logout" prefetch={false} style={S.link}>
        Log out
      </Link>
    </nav>
  )
}
