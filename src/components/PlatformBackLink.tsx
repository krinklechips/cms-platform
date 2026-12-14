import React from 'react'
import { headers as nextHeaders } from 'next/headers'
import type { Payload } from 'payload'
import { cmsPublicOrigin } from '@/lib/cms-browser-security'
import { tenantRecordHref, workspaceLinks } from '@/lib/workspace-links'
import { getTenantIdentityByHost } from '@/lib/get-tenant-by-host'

type ServerProps = {
  payload?: Payload
  user?: { roles?: string[] } | null
}

export const PlatformBackLink: React.FC<ServerProps> = async ({ payload, user }) => {
  if (!payload || !user?.roles?.includes('super-admin')) return null

  const headers = await nextHeaders().catch(() => null)
  const host = headers?.get('x-forwarded-host') ?? headers?.get('host')
  if (!host) return null
  const current = await getTenantIdentityByHost(payload, host).catch(() => null)
  if (!current) return null

  const adminRoute = payload.config.routes.admin
  const platform = cmsPublicOrigin()
  const manageTenants = `${platform}${adminRoute}/collections/tenants`
  const tenants = await payload.find({
    collection: 'tenants',
    depth: 0,
    limit: 50,
    pagination: false,
    select: { name: true, domains: { domain: true } },
    sort: 'name',
    overrideAccess: true,
  }).then(result => result.docs).catch(() => [])

  const links = workspaceLinks(tenants, adminRoute)

  return (
    <details className="cms-workspace-switcher">
      <summary>Switch workspace</summary>
      <ul>
        <li><a href={manageTenants}>Manage tenants</a></li>
        {tenants.map(tenant => {
          const active = String(tenant.id) === String(current.id)
          const workspace = links.get(tenant.id)
          const href = workspace?.href ?? `${platform}${tenantRecordHref(adminRoute, tenant.id)}`

          return (
            <li key={tenant.id}>
              {active ? <span aria-current="true">{tenant.name}</span> : (
                <a href={href} aria-label={workspace ? undefined : `Manage ${tenant.name}`}>{tenant.name}</a>
              )}
            </li>
          )
        })}
      </ul>
    </details>
  )
}
