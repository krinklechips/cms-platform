import { type CollectionConfig, type Payload, type PayloadRequest, type Where } from 'payload'
import { getHostTenant } from '../lib/host-scope'
import { hasWorkspaceMembership } from '../lib/meanpack-workspace'

export const ENOCH_PAGES_SLUG = 'enoch-pages'
export const ENOCH_TENANT_SLUG = 'wearenoch'
export const ENOCH_SITE_URL = 'https://wearenoch.com'
export const ENOCH_CMS_ORIGIN = 'https://wearenoch.serviettelab.com'

export const ENOCH_PAGES = [
  { label: 'Homepage', value: 'homepage' },
  { label: 'Banner', value: 'banner' },
  { label: 'About', value: 'about' },
  { label: 'FAQ', value: 'faq' },
] as const

async function workspaceAccess({ req }: { req: PayloadRequest }): Promise<boolean | Where> {
  if (req.user?.collection !== 'users') return false
  if (req.user.roles?.includes('super-admin')) return true
  const tenant = await getHostTenant(req)
  if (!tenant || tenant.slug !== ENOCH_TENANT_SLUG || !hasWorkspaceMembership(tenant, req.user)) return false
  return { tenant: { equals: tenant.id } }
}

export const EnochEditorial: CollectionConfig = {
  slug: ENOCH_PAGES_SLUG,
  lockDocuments: false,
  labels: { singular: 'ENOCH page', plural: 'ENOCH website' },
  admin: {
    group: 'Website',
    useAsTitle: 'page',
    defaultColumns: ['page', '_status', 'updatedAt'],
    hideAPIURL: true,
    description: 'Save a draft to review your copy. Publish to update wearenoch.com.',
  },
  access: {
    read: workspaceAccess,
    readVersions: workspaceAccess,
    update: workspaceAccess,
    create: () => false,
    delete: () => false,
  },
  versions: { drafts: true, maxPerDoc: 30 },
  fields: [
    {
      name: 'page',
      type: 'select',
      options: ENOCH_PAGES.map(({ label, value }) => ({ label, value })),
      required: true,
      unique: true,
      access: { update: () => false },
      admin: { readOnly: true },
    },
    { name: 'eyebrow', label: 'Intro label', type: 'text', maxLength: 150,
      admin: { condition: (data) => data?.page === 'homepage' } },
    { name: 'title', type: 'text', maxLength: 150,
      admin: { condition: (data) => data?.page !== 'banner' } },
    { name: 'intro', type: 'textarea', maxLength: 1200,
      admin: { condition: (data) => data?.page !== 'banner' } },
    { name: 'actionLabel', label: 'Explore collection button', type: 'text', maxLength: 80,
      admin: { condition: (data) => data?.page === 'homepage' } },
    { name: 'text', label: 'Announcement', type: 'text', maxLength: 150,
      admin: { condition: (data) => data?.page === 'banner' } },
    {
      name: 'sections',
      type: 'array',
      maxRows: 24,
      labels: { singular: 'Section', plural: 'Sections' },
      admin: {
        condition: (data) => data?.page === 'about' || data?.page === 'faq',
        description: 'One section per heading or FAQ question. Leave the list empty to keep the website’s existing sections.',
      },
      fields: [
        { name: 'heading', type: 'text', required: true, maxLength: 150 },
        { name: 'body', type: 'textarea', required: true, maxLength: 2500 },
      ],
    },
  ],
}

export async function findEnochTenantID(payload: Payload) {
  const result = await payload.find({
    collection: 'tenants', where: { slug: { equals: ENOCH_TENANT_SLUG } },
    select: {}, depth: 0, limit: 1, pagination: false, overrideAccess: true,
  })
  return result.docs[0]?.id
}
