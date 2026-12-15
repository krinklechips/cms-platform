import type { Payload, PayloadRequest } from 'payload'

export type TenantBranding = {
  id: number | string
  name: string
  slug: string
  logoUrl: string | null
  moduleKeys: string[]
  enabledCollections: string[]
}

/** Lowercase, strip port — exact match against tenants.domains[].domain. */
export const normalizeHost = (raw: string | null | undefined): string =>
  (raw ?? '').split(':')[0].trim().toLowerCase()

/** Resolve the host for a public content read without loading branding or entitlements. */
export async function getTenantIdentityByHost(payload: Payload, rawHost: string | null | undefined,
  options: { requireUnique?: boolean; req?: PayloadRequest } = {},
) {
  const host = normalizeHost(rawHost)
  if (!host) return null
  const { docs } = await payload.find({
    collection: 'tenants',
    where: { 'domains.domain': { equals: host } },
    select: { slug: true },
    depth: 0,
    limit: options.requireUnique ? 2 : 1,
    pagination: false,
    overrideAccess: true,
    ...(options.req ? { req: options.req } : {}),
  })
  return docs.length === 1 ? docs[0] : null
}

/**
 * Resolve the tenant whose `domains` contains this host (host-based routing —
 * the successor to the old cms-platform's cms_domain). Returns null on the
 * platform's own domains (serviettelab.com) or unknown hosts.
 */
export async function getTenantByHost(payload: Payload, rawHost: string | null | undefined): Promise<TenantBranding | null> {
  const host = normalizeHost(rawHost)
  if (!host) return null
  const { docs } = await payload.find({
    collection: 'tenants',
    where: { 'domains.domain': { equals: host } },
    depth: 1, // populates logo + subscription modules
    limit: 2,
    pagination: false,
    overrideAccess: true,
  })
  const tenant = (docs.length === 1 ? docs[0] : undefined) as
    | {
        id: number | string
        name: string
        slug: string
        logo?: { url?: string | null } | number | null
        subscriptions?: { module?: { key?: string } | number | null; active?: boolean | null }[]
        enabledCollections?: unknown
      }
    | undefined
  if (!tenant) return null

  const logoUrl =
    typeof tenant.logo === 'object' && tenant.logo?.url
      ? tenant.logo.url
      : // static fallback until the tenant uploads a logo via Media
        tenant.slug === 'roomchang'
        ? '/roomchang-logo.png'
        : null

  const moduleKeys = (tenant.subscriptions ?? [])
    .filter((s) => s.active !== false && typeof s.module === 'object' && s.module?.key)
    .map((s) => (s.module as { key: string }).key)

  return { id: tenant.id, name: tenant.name, slug: tenant.slug, logoUrl, moduleKeys,
    enabledCollections: Array.isArray(tenant.enabledCollections) ? tenant.enabledCollections.filter((s): s is string => typeof s === 'string') : [] }
}
