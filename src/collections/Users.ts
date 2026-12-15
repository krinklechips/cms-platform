import { APIError, type CollectionConfig } from 'payload'
import { cmsResetEmail } from '../lib/cms-reset-email'
import { isPlatformRequest } from '../lib/workspace-access'

const isSuperAdmin = (user: unknown): boolean =>
  Boolean((user as { roles?: string[] } | null)?.roles?.includes('super-admin'))

/**
 * Users — platform staff (super-admin, sees all tenants) vs tenant staff
 * (tenant-admin / editor, scoped to their tenant by the multi-tenant plugin,
 * which injects the tenant relationship field automatically).
 *
 * Access: only super-admins (Serviette Labs) manage accounts. Tenant users
 * can see/update only themselves and don't get the Users nav item at all —
 * this is what makes "your view" vs "the tenant's view".
 */
export const Users: CollectionConfig = {
  slug: 'users',
  admin: {
    group: 'Platform',
    useAsTitle: 'email',
    hidden: ({ user }) => !isSuperAdmin(user),
  },
  // useAPIKey: the sandbox's draft-preview fetches authenticate as a service
  // user (tenant member) via `Authorization: users API-Key <key>`.
  auth: { depth: 2, useAPIKey: true, tokenExpiration: 7200,
    cookies: { secure: process.env.NODE_ENV === 'production', sameSite: 'Lax' },
    forgotPassword: { generateEmailHTML: cmsResetEmail } },
  hooks: {
    beforeValidate: [
      // INCIDENT 2026-08-18: an "editor" account saved with no tenant
      // membership passes every form check, then sees "Nothing found" on
      // every screen (plugin scopes reads to tenant-in-[], write gate fails
      // closed, pin-tenant refuses the cookie). Refuse to save such an
      // account at all rather than let it exist broken.
      ({ data, originalDoc }) => {
        const roles: string[] =
          (data?.roles as string[] | undefined) ?? (originalDoc?.roles as string[] | undefined) ?? []
        const tenants: unknown[] =
          (data?.tenants as unknown[] | undefined) ??
          (originalDoc?.tenants as unknown[] | undefined) ??
          []
        if (!roles.includes('super-admin') && tenants.length === 0) {
          throw new APIError(
            'This user has no site: add them to a tenant under "Tenants" below, or they will be able to see and edit nothing.',
            400,
          )
        }
        return data
      },
    ],
  },
  access: {
    read: ({ req: { user } }) => (isSuperAdmin(user) ? true : { id: { equals: user?.id ?? '' } }),
    create: ({ req: { user } }) => isSuperAdmin(user),
    update: ({ req: { user } }) => (isSuperAdmin(user) ? true : { id: { equals: user?.id ?? '' } }),
    delete: ({ req: { user } }) => isSuperAdmin(user),
  },
  fields: [
    {
      name: 'name',
      type: 'text',
    },
    {
      name: 'roles',
      type: 'select',
      hasMany: true,
      defaultValue: ['editor'],
      required: true,
      options: [
        { label: 'Super Admin (Serviette Labs)', value: 'super-admin' },
        { label: 'Tenant Admin', value: 'tenant-admin' },
        { label: 'Editor', value: 'editor' },
      ],
      access: {
        // Only platform staff may change roles (a tenant admin must never
        // promote themselves to super-admin).
        update: async ({ req }) => isSuperAdmin(req.user) && await isPlatformRequest(req),
      },
    },
  ],
  versions: false,
}
