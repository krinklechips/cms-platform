import { dentalCollections, getDentalWorkspace } from '@/lib/dental-workspaces'
import { readMeanpackWebsite } from '@/lib/meanpack-workspace-access'
import React from 'react'
import Link from 'next/link'
import { Gutter } from '@payloadcms/ui'
import { ENOCH_PAGES, ENOCH_PAGES_SLUG, ENOCH_SITE_URL, ENOCH_TENANT_SLUG } from '@/collections/EnochEditorial'
import { headers as nextHeaders } from 'next/headers'
import type { Payload, TypedUser } from 'payload'
import { PlatformDashboard } from './PlatformDashboard'
import {
  SiteActivityDashboard,
} from './SiteActivityDashboard'
import { gatherActivity } from '@/lib/site-activity'
import { getTenantByHost, normalizeHost, type TenantBranding } from '@/lib/get-tenant-by-host'
import { getMeanpackWorkspace, hasWorkspaceMembership } from '@/lib/meanpack-workspace'
import { MeanpackDashboard } from './MeanpackDashboard'
import { isPlatformHost } from '@/lib/workspace-access'

/**
 * Dashboard VIEW override (admin.components.views.dashboard.Component).
 *
 *   - super-admin on the PLATFORM host  → Serviette HQ cockpit (all tenants)
 *   - super-admin on a TENANT host      → tenant cockpit row + activity board
 *   - tenant users                      → the activity board alone
 *
 * The activity board (SiteActivityDashboard) only shows what the sidebar
 * cannot: recent edits, unpublished drafts, quick-add. Navigation is the
 * sidebar's job; per-collection explanations render on each list view.
 *
 * This slot is the PROVEN-safe place for async server work (unlike
 * graphics.Logo, which white-screens on async components).
 */
type ViewProps = {
  initPageResult?: {
    req?: {
      user?: TypedUser | null
      payload?: unknown
    }
  }
  // Payload also spreads serverProps at the TOP level of view overrides (the
  // HomepageSingleRedirect lesson). The cockpit silently vanished because we
  // only read initPageResult — accept both shapes.
  user?: TypedUser | null
  payload?: unknown
}

/** Public site for the "open the live website" link. */
const siteUrlFor = (tenant: TenantBranding | null): string | undefined => {
  if (!tenant) return undefined
  return tenant.slug === 'roomchang' ? 'https://www.roomchang.com' : undefined
}

export const PlatformDashboardView: React.FC<ViewProps> = async (props) => {
  const user = props?.initPageResult?.req?.user ?? props?.user ?? null
  const payload = props?.initPageResult?.req?.payload ?? props?.payload

  const headers = await nextHeaders().catch(() => null)
  const host = normalizeHost(headers?.get('x-forwarded-host') ?? headers?.get('host'))
  const atPlatform = isPlatformHost(host)
  const hostTenant = payload && host && !atPlatform
    ? await getTenantByHost(payload as Payload, host).catch(() => null) : null

  if (!hostTenant && !atPlatform) {
    return <Gutter><h2>Workspace unavailable</h2><p>Open your CMS workspace from the Serviette Labs dashboard.</p></Gutter>
  }

  if (!user?.roles?.includes('super-admin') && !hasWorkspaceMembership(hostTenant, user)) {
    return <div className="gutter--left gutter--right"><h2>Open your workspace</h2><p>Use your business’s CMS address to open its content. This address has no workspace available to your account.</p></div>
  }

  if (hostTenant?.slug === ENOCH_TENANT_SLUG && payload) {
    const { docs } = await (payload as Payload).find({
      collection: ENOCH_PAGES_SLUG,
      where: { tenant: { equals: hostTenant.id } },
      depth: 0, limit: 4, pagination: false, draft: true, overrideAccess: true,
    }).catch(() => ({ docs: [] }))
    return (
      <Gutter>
        <main>
          <h1>ENOCH website</h1>
          <p><a href={ENOCH_SITE_URL}>Open storefront</a></p>
          {docs.length === 0 ? <p>Website pages are unavailable. Refresh the page to try again.</p> : (
            <ul>
              {ENOCH_PAGES.map(({ label, value }) => {
                const doc = docs.find((page) => page.page === value)
                return doc && <li key={value}>
                  <Link href={`/admin/collections/${ENOCH_PAGES_SLUG}/${doc.id}`} prefetch={false}>{label}</Link>
                </li>
              })}
            </ul>
          )}
        </main>
      </Gutter>
    )
  }

  let activity: Awaited<ReturnType<typeof gatherActivity>> = {
    recent: [], unpublished: [], unpublishedTotal: 0, incomplete: true,
  }
  const dental = getDentalWorkspace(hostTenant?.slug)
  if (dental && hostTenant && payload) {
    const collections = dentalCollections.filter(slug => hostTenant.enabledCollections.includes(slug))
    if (!collections.length) return <Gutter><h2>{hostTenant.name}</h2><p>Website editing needs to be enabled for this workspace.</p></Gutter>
    activity = await gatherActivity(payload as Payload, hostTenant.id, user, collections)
    return <SiteActivityDashboard dental tenantName={hostTenant.name} siteUrl={dental.siteUrl} {...activity} />
  }
  const workspace = getMeanpackWorkspace(hostTenant?.slug)
  if (workspace && hostTenant && payload) {
    const website = await readMeanpackWebsite(payload as Payload, hostTenant, user)
    if (website) {
      try { activity = await gatherActivity(payload as Payload, hostTenant.id, user, ['meanpack-websites']) } catch { /* display the existing incomplete state */ }
    }
    return <MeanpackDashboard workspace={workspace} tenantName={hostTenant.name} websiteId={website?.id}
      adminRoute={(payload as Payload).config.routes.admin} {...activity} />
  }
  if (payload && hostTenant) {
    try {
      activity = await gatherActivity(payload as Payload, hostTenant.id, user)
    } catch {
      // Best-effort: the board still renders without activity data.
    }
  }

  const board = hostTenant ? (
    <SiteActivityDashboard
      stagedProduction={hostTenant.slug === 'roomchang'}
      tenantName={hostTenant.name}
      siteUrl={siteUrlFor(hostTenant)}
      previewUrl={process.env.DUMMY_SITE_URL || 'http://localhost:3200'}
      {...activity}
    />
  ) : null

  if (user?.roles?.includes('super-admin')) {
    return (
      <>
        <PlatformDashboard payload={payload as Payload | undefined} user={user} hostTenant={hostTenant} />
        {board}
      </>
    )
  }

  // Tenant staff get ONE coherent surface — no duplicated default dashboard.
  return board ?? <SiteActivityDashboard previewUrl={process.env.DUMMY_SITE_URL || 'http://localhost:3200'} {...activity} />
}
