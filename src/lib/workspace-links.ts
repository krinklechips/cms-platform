import { isPlatformHost, trustedCMSOrigins } from './cms-browser-security'

type WorkspaceTenant = {
  id: number | string
  domains?: { domain: string }[] | null
}

export const TENANT_DETAILS_PATH = '/details'
export const WORKSPACE_SIGN_IN_PATH = '/workspace-sign-in'

export function tenantRecordHref(adminRoute: string, id: WorkspaceTenant['id']) {
  return `${adminRoute}/collections/tenants/${encodeURIComponent(String(id))}`
}

/** Only use configured CMS origins with an unambiguous tenant owner. */
export function workspaceLinks(
  tenants: readonly WorkspaceTenant[],
  environment: Record<string, string | undefined> = process.env,
) {
  const origins = new Map(trustedCMSOrigins(environment)
    .map(origin => [new URL(origin).hostname, origin] as const)
    .filter(([host]) => !isPlatformHost(host, environment)))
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
      links.set(tenant.id, { href: new URL(WORKSPACE_SIGN_IN_PATH, origin).href, host: domain })
      break
    }
  }
  return links
}
