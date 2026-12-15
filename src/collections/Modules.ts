import type { CollectionConfig } from 'payload'
import { CONTENT_COLLECTION_SLUGS, unknownSlugs } from '../lib/content-collections'
import { isPlatformRequest } from '../lib/workspace-access'

const isSuperAdmin = (user: unknown): boolean =>
  Boolean((user as { roles?: string[] } | null)?.roles?.includes('super-admin'))

/**
 * Modules — the platform's sellable feature catalog (NOT tenant-scoped).
 * Each module has a default monthly price; a tenant's subscription may
 * override it. Module keys are what the public site checks via
 * /api/feature-flags (e.g. the AI chatbot renders only when its tenant
 * has 'ai-chatbot' active).
 */
export const Modules: CollectionConfig = {
  slug: 'modules',
  admin: {
    group: 'Platform',
    useAsTitle: 'name',
    hidden: ({ user }) => !isSuperAdmin(user),
    description: 'Sellable platform modules. Subscribe tenants to these on the Tenant document.',
  },
  access: {
    // The module catalogue (names, prices) is for platform staff and tenant
    // admins choosing subscriptions — not for editors.
    read: async ({ req }) =>
      (isSuperAdmin(req.user) && await isPlatformRequest(req)) || Boolean(req.user?.roles?.includes('tenant-admin')),
    create: async ({ req }) => isSuperAdmin(req.user) && await isPlatformRequest(req),
    update: async ({ req }) => isSuperAdmin(req.user) && await isPlatformRequest(req),
    delete: async ({ req }) => isSuperAdmin(req.user) && await isPlatformRequest(req),
  },
  fields: [
    {
      name: 'name',
      type: 'text',
      required: true,
    },
    {
      name: 'key',
      type: 'text',
      required: true,
      unique: true,
      index: true,
      admin: {
        description: 'Stable slug used by sites to check the feature, e.g. "ai-chatbot".',
      },
    },
    {
      name: 'description',
      type: 'textarea',
    },
    {
      name: 'defaultMonthlyPrice',
      type: 'number',
      required: true,
      min: 0,
      admin: {
        description: 'USD per month. Can be overridden per tenant subscription.',
      },
    },
    {
      name: 'contentCollections',
      type: 'json',
      // Kept as json (not a select) deliberately: a hasMany select on Postgres
      // creates an enum that needs an ALTER migration for every new collection.
      // Instead we fail loud here against the shared slug registry.
      validate: (value: unknown) => {
        const bad = unknownSlugs(value)
        if (bad.length) {
          return `Unknown collection slug(s): ${bad.join(', ')}. Valid: ${CONTENT_COLLECTION_SLUGS.join(', ')}`
        }
        return true
      },
      admin: {
        description:
          'Array of collection slugs this module unlocks in the tenant admin, e.g. ["services","doctors"]. Validated against the known content collections.',
      },
    },
  ],
}
