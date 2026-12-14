import { cmsPublicOrigin, trustedCMSOrigins } from './cms-browser-security'

type WorkspaceTenant = {
  id: number | string
  domains?: { domain: string }[] | null
}

export const TENANT_DETAILS_PATH = '/details'

export function tenantRecordHref(adminRoute: string, id: WorkspaceTenant['id']) {
  return `${adminRoute}/collections/tenants/${encodeURIComponent(String(id))}`
}

/** Only use configured CMS origins with an unambiguous tenant owner. */
export function workspaceLinks(
  tenants: readonly WorkspaceTenant[],
  adminRoute: string,
  environment: Record<string, string | undefined> = process.env,
) {
  const platform = cmsPublicOrigin(environment)
  const origins = new Map(trustedCMSOrigins(environment)
    .filter(origin => origin !== platform)
    .map(origin => [new URL(origin).hostname, origin]))
  const owners = new Map<string, Set<WorkspaceTenant['id']>>()
  for (const tenant of tenants) {
    for (const { domain } of tenant.domains ?? []) {
      if (!origins.has(domain)) continue
      const ids = owners.get(domain) ?? new Set<WorkspaceTenant['id']>()
      ids.add(tenant.id)
      owners.set(domain, ids)
    }
  }

  const links = new Map<WorkspaceTenant['id'], { href: string; host: string }>()
  for (const tenant of tenants) {
    for (const { domain } of tenant.domains ?? []) {
      const origin = origins.get(domain)
      if (!origin || owners.get(domain)?.size !== 1) continue
      links.set(tenant.id, { href: `${origin}${adminRoute}`, host: domain })
      break
    }
  }
  return links
}
