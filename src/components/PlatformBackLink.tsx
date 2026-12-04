import React from 'react'
import { headers as nextHeaders } from 'next/headers'
import type { Payload } from 'payload'
import { cmsPublicOrigin, trustedCMSOrigins } from '@/lib/cms-browser-security'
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
  const allowedOrigins = new Map(
    trustedCMSOrigins()
      .filter(origin => origin !== platform)
      .map(origin => [new URL(origin).hostname, origin]),
  )
  const tenants = await payload.find({
    collection: 'tenants',
    depth: 0,
    limit: 50,
    pagination: false,
    select: { name: true, domains: { domain: true } },
    sort: 'name',
    overrideAccess: true,
  }).then(result => result.docs).catch(() => [])

  // A hostname shared by multiple records cannot safely select a workspace.
  const owners = new Map<string, Set<number | string>>()
  for (const tenant of tenants) {
    for (const { domain } of tenant.domains ?? []) {
      if (!allowedOrigins.has(domain)) continue
      const tenantIDs = owners.get(domain) ?? new Set<number | string>()
      tenantIDs.add(tenant.id)
      owners.set(domain, tenantIDs)
    }
  }

  return (
    <details className="cms-workspace-switcher">
      <summary>Switch workspace</summary>
      <ul>
        <li><a href={manageTenants}>Manage tenants</a></li>
        {tenants.map(tenant => {
          const active = String(tenant.id) === String(current.id)
          const domain = tenant.domains?.find(entry => owners.get(entry.domain)?.size === 1)?.domain
          const workspace = domain && allowedOrigins.get(domain)
          const href = workspace ? `${workspace}${adminRoute}` : `${manageTenants}/${encodeURIComponent(String(tenant.id))}`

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
