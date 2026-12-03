import { readMeanpackWebsite } from '@/lib/meanpack-workspace-access'
import React from 'react'
import { DefaultNav } from '@payloadcms/next/rsc'
import { EntityType, groupNavItems } from '@payloadcms/ui/shared'
import { getTranslation } from '@payloadcms/translations'
import type { Payload, TypedUser } from 'payload'
import { getTenantByHost, normalizeHost, type TenantBranding } from '@/lib/get-tenant-by-host'
import { TenantNavigation, type TenantNavigationGroup } from './TenantNavigation'
import { PlatformBackLink } from './PlatformBackLink'
import { withStatPageLinks } from '@/lib/stat-pages'
import { withPageEditingLinks } from '@/lib/page-editing-links'
import { isCollectionEntitled } from '@/lib/content-collections'
import { getMeanpackWorkspace, hasWorkspaceMembership, meanpackNavigation } from '@/lib/meanpack-workspace'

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

const PLATFORM_LINKS = [
  { label: 'Overview', href: '/admin', id: 'nav-platform-overview' },
  { label: 'Tenants', href: '/admin/collections/tenants', id: 'nav-platform-tenants' },
  { label: 'Modules', href: '/admin/collections/modules', id: 'nav-platform-modules' },
  { label: 'Invoices', href: '/admin/collections/invoices', id: 'nav-platform-invoices' },
  { label: 'Users', href: '/admin/collections/users', id: 'nav-platform-users' },
]

export const PlatformNav: React.FC<NavServerProps> = async (props) => {
  const isSuperAdmin = Boolean(props.user?.roles?.includes('super-admin'))
  const tenantNav = async (visibleCollections: string[], tenant?: TenantBranding | null) => {
    if (!props.payload || !props.i18n || !props.permissions) return <DefaultNav {...props} />
    const adminRoute = props.payload.config.routes.admin
    // Use the same visibility AND read-permission filtering as DefaultNav.
    const scopedCollections = visibleCollections.filter(slug => slug !== 'meanpack-websites' || tenant?.slug === 'meanpack')
    const groups = groupNavItems([
      ...props.payload.config.collections.filter((collection) => scopedCollections.includes(collection.slug)).map((entity) => ({ type: EntityType.collection as const, entity })),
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
    const tenantGroups = workspace ? meanpackNavigation(navigation, website?.id, adminRoute)
      : withPageEditingLinks(withStatPageLinks(navigation, adminRoute), adminRoute, props.locale?.code)
    return <TenantNavigation groups={tenantGroups}
      environment={workspace ? { label: workspace.environmentLabel, description: workspace.environmentDescription } : undefined}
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
            (slug) => !PLATFORM_COLLECTIONS.has(slug) && (slug === 'media' || isCollectionEntitled(hostTenant!.enabledCollections, slug)),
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
    if (props.payload && props.visibleEntities?.collections?.includes('meanpack-websites')) {
      try { tenant = await getTenantByHost(props.payload, props.req?.headers?.get('x-forwarded-host') ?? props.req?.headers?.get('host')) } catch { /* existing navigation remains available */ }
    }
    if (props.visibleEntities?.collections?.includes('meanpack-websites') && !hasWorkspaceMembership(tenant, props.user)) {
      return <TenantNavigation groups={[]} environment={{ label: 'Open your workspace', description: 'Use your business’s CMS address to open its content.' }} />
    }
    return tenantNav(props.visibleEntities?.collections ?? [], tenant)
  }

  return <TenantNavigation groups={[]} platformLinks={PLATFORM_LINKS} />
}
