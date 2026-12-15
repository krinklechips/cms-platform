import { cmsRequestHost } from './cms-browser-security'
import type { CollectionConfig, PayloadRequest } from 'payload'
import { getTenantByHost, type TenantBranding } from './get-tenant-by-host'

// Admin lists use the tenant host to keep navigation and relationship pickers
// in context. workspace-access.ts enforces the server-side access boundary.
type BaseFilter = NonNullable<NonNullable<CollectionConfig['admin']>['baseFilter']>

const HOST_TENANT_CTX = 'hostTenant'

/**
 * Resolve (and cache per request) the tenant that owns the requested host.
 * Cached on req.context so N collections + the Nav don't each hit the DB —
 * same pattern as getCachedTenant in module-gating.ts.
 */
export const getHostTenant = async (req: PayloadRequest): Promise<TenantBranding | null> => {
  // Everything here is defensive: this runs on every admin list render, and a
  // throw would blank the whole view.
  try {
    const ctx = req?.context as Record<string, unknown> | undefined
    if (ctx && HOST_TENANT_CTX in ctx) {
      return ctx[HOST_TENANT_CTX] as TenantBranding | null
    }
    const host = cmsRequestHost(req?.headers)
    const tenant = req?.payload ? await getTenantByHost(req.payload, host) : null
    if (ctx) ctx[HOST_TENANT_CTX] = tenant
    return tenant
  } catch {
    // Branding and list scoping may be unavailable while the database is down.
    return null
  }
}

/**
 * Wrap a tenant-scoped collection so its admin lists are limited to the tenant
 * that owns the current host. Composes with any baseFilter already defined.
 */
export const withHostScope = (config: CollectionConfig): CollectionConfig => {
  const existing = config.admin?.baseFilter

  const scoped: BaseFilter = async (args) => {
    const existingResult = existing ? await existing(args) : null
    const tenant = await getHostTenant(args.req)
    if (!tenant) return existingResult ?? null

    const hostFilter = { tenant: { in: [tenant.id] } }
    if (!existingResult) return hostFilter
    return { and: [existingResult, hostFilter] }
  }

  return {
    ...config,
    admin: {
      ...config.admin,
      baseFilter: scoped,
    },
  }
}
