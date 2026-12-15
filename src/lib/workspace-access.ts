import type { MultiTenantPluginConfig } from '@payloadcms/plugin-multi-tenant/types'
import { Forbidden, type CollectionBeforeValidateHook, type PayloadRequest, type Where } from 'payload'
import { cmsPublicOrigin } from './cms-browser-security'
import { getTenantIdentityByHost, normalizeHost } from './get-tenant-by-host'

type CollectionAccessResultOverride = NonNullable<MultiTenantPluginConfig['usersAccessResultOverride']>
type Workspace = { kind: 'platform' } | { kind: 'tenant'; id: number | string } | { kind: 'unavailable' }

export function isPlatformHost(host: string) {
  const platform = new URL(cmsPublicOrigin())
  return host === platform.hostname ||
    (host === 'www.serviettelab.com' && platform.origin === 'https://serviettelab.com') ||
    (process.env.NODE_ENV !== 'production' && ['localhost', '127.0.0.1'].includes(host))
}

export function requestWorkspace(req: PayloadRequest): Promise<Workspace> {
  const incomingHost = req.headers?.get('x-forwarded-host') ?? req.headers?.get('host')
  const host = normalizeHost(incomingHost ?? (req.payloadAPI === 'local' ? null : req.host))
  // Payload Local API operations have no incoming host. A loopback HTTP
  // workspace is treated as HQ only when developing locally.
  if ((!host && req.payloadAPI === 'local') || isPlatformHost(host)) {
    return Promise.resolve({ kind: 'platform' })
  }

  const context = req.context
  const cached = context?.workspaceAccess as { host: string; result: Promise<Workspace> } | undefined
  if (cached?.host === host) return cached.result
  // Host checks reached during a write must use the writer's transaction.
  // Give the Local API a copy so it can't change the writer's locale or query.
  const readReq = Object.assign(Object.create(req), req, { query: { ...req.query } }) as PayloadRequest
  const result = getTenantIdentityByHost(req.payload, host, { requireUnique: true, req: readReq })
    .then<Workspace>(tenant => tenant ? { kind: 'tenant', id: tenant.id } : { kind: 'unavailable' })
    .catch<Workspace>(() => ({ kind: 'unavailable' }))
  if (context) context.workspaceAccess = { host, result }
  return result
}

export async function isPlatformRequest(req: PayloadRequest) {
  return (await requestWorkspace(req)).kind === 'platform'
}

function matchesTenant(value: unknown, tenant: number | string) {
  const id = value && typeof value === 'object' && 'id' in value ? value.id : value
  return (typeof id === 'string' || typeof id === 'number') && String(id) === String(tenant)
}

function narrow(access: Where | true, scope: Where): Where {
  return access === true ? scope : { and: [access, scope] }
}

/** Intersect the native collection and membership checks with the active host. */
export const scopeWorkspaceContent: CollectionAccessResultOverride = async ({ accessKey, accessResult, req, data }) => {
  if (accessResult === false || !req.user) return accessResult
  const workspace = await requestWorkspace(req)
  if (workspace.kind === 'unavailable') return false
  if (workspace.kind === 'platform') return accessResult
  if ((accessKey === 'create' || accessKey === 'update') &&
      data && 'tenant' in data && !matchesTenant(data.tenant, workspace.id)) return false
  // Create access is also used to decide whether to display Create New. The
  // beforeValidate hook assigns ownership for actual creates without a tenant.
  if (accessKey === 'create') return accessResult
  return narrow(accessResult, { [accessKey === 'readVersions' ? 'version.tenant' : 'tenant']: { equals: workspace.id } })
}

export const enforceWorkspaceOwnership: CollectionBeforeValidateHook = async ({ data, originalDoc, operation, req }) => {
  if (!req.user) return data
  const workspace = await requestWorkspace(req)
  if (workspace.kind === 'platform') return data
  if (workspace.kind === 'unavailable' ||
      (operation === 'update' && !matchesTenant(originalDoc?.tenant, workspace.id)) ||
      (data && 'tenant' in data && !matchesTenant(data.tenant, workspace.id))) {
    throw new Forbidden(req.t)
  }
  return operation === 'create' ? { ...data, tenant: workspace.id } : data
}

export const scopeWorkspaceUsers: CollectionAccessResultOverride = async ({ accessKey, accessResult, req }) => {
  if (accessResult === false || !req.user) return accessResult
  const workspace = await requestWorkspace(req)
  if (workspace.kind === 'platform') return accessResult
  if (workspace.kind !== 'tenant' || (accessKey !== 'read' && accessKey !== 'update')) return false
  return narrow(accessResult, { id: { equals: req.user.id } })
}
