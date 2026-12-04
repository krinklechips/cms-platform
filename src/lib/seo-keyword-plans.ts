import type { Access, Payload, TypedUser } from 'payload'
import { getHostTenant } from './host-scope'
import { hasWorkspaceMembership } from './meanpack-workspace'

export const SEO_KEYWORD_PLANS = 'seo-keyword-plans'

export const isSeoManager = (user: TypedUser | null | undefined): boolean =>
  user?.collection === 'users' && Boolean(user.roles?.includes('super-admin'))

export const readSeoPlans: Access = async ({ req }) => {
  const user = req.user
  if (user?.collection !== 'users') return false
  if (isSeoManager(user)) return true

  const tenant = await getHostTenant(req)
  if (!tenant || !hasWorkspaceMembership(tenant, user)) return false
  return { tenant: { equals: tenant.id } }
}

export async function readWorkspaceSeoPlan(
  payload: Payload,
  tenant: { id: string | number },
  user: TypedUser | undefined,
  headers?: Headers,
) {
  if (!user || !hasWorkspaceMembership(tenant, user)) return null
  try {
    const { docs } = await payload.find({
      collection: SEO_KEYWORD_PLANS,
      where: { tenant: { equals: tenant.id } },
      depth: 0,
      limit: 1,
      pagination: false,
      select: {},
      user,
      req: { headers },
      overrideAccess: false,
    })
    return docs[0] ?? null
  } catch {
    return null
  }
}
