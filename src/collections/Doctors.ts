import { APIError, type CollectionConfig } from 'payload'
import { getHostTenant } from '@/lib/host-scope'

function relationshipID(value: unknown): number | string | null {
  const id = value && typeof value === 'object' && 'id' in value ? value.id : value
  if (typeof id === 'number') return Number.isFinite(id) ? id : null
  return typeof id === 'string' && id.trim() ? id : null
}

/**
 * Doctors — mirrors the live site's `doctors` table (Supabase).
 * Names are NOT localized (they stay identical across locales, matching the
 * live site). Role / specialty / languages / bio / note are localized.
 */
export const Doctors: CollectionConfig = {
  slug: 'doctors',
  admin: {
    group: 'Doctors',
    useAsTitle: 'name',
    defaultColumns: ['name', 'role', 'published', 'order'],
    groupBy: true,
  },
  defaultSort: 'order',
  access: {
    read: () => true,
  },
  hooks: {
    beforeValidate: [async ({ data, originalDoc, req }) => {
      if (!data || !(Object.hasOwn(data, 'doctorDepartment') || Object.hasOwn(data, 'tenant'))) return data
      const value = Object.hasOwn(data, 'doctorDepartment') ? data.doctorDepartment : originalDoc?.doctorDepartment
      if (value == null) return data
      const id = relationshipID(value)
      const tenant = relationshipID(data.tenant ?? originalDoc?.tenant) ?? (await getHostTenant(req))?.id
      const department = id == null ? null : await req.payload.findByID({
        collection: 'doctor-departments', id, depth: 0, draft: true, overrideAccess: true, disableErrors: true,
        select: { tenant: true }, req: Object.assign(Object.create(req), req),
      })
      const owner = relationshipID(department?.tenant)
      if (tenant == null || owner == null || String(owner) !== String(tenant)) {
        throw new APIError('Choose a department from this workspace.', 400)
      }
      return data
    }],
  },
  fields: [
    {
      name: 'sourceId',
      type: 'text',
      index: true,
      admin: {
        position: 'sidebar',
        description: 'Supabase doctors.id (e.g. "dr-tak") — sync upsert key.',
        readOnly: true,
      },
    },
    {
      name: 'name',
      type: 'text',
      // not `required`: per-locale validation would block saving a doctor in a
      // locale that simply falls back to the English name.
      // Khmer doctor names are real content on the live site (content_translations);
      // localized so /kh/team can show them while EN/CN keep the Latin names.
      localized: true,
    },
    {
      name: 'credentials',
      type: 'text',
      admin: { description: 'e.g. "DDS, MSc."' },
    },
    {
      name: 'role',
      type: 'text',
      localized: true,
      admin: { description: 'e.g. "Orthodontist"' },
    },
    {
      // Historical grouping and existing appointment eligibility still use this value.
      name: 'department',
      type: 'select',
      index: true,
      options: [
        { label: 'General', value: 'GENERAL' },
        { label: 'Orthodontics', value: 'ORTHODONTICS' },
        { label: 'Implantology', value: 'IMPLANTOLOGY' },
        { label: 'Cosmetic', value: 'COSMETIC' },
        { label: 'Pediatrics', value: 'PEDIATRICS' },
        { label: 'Senior Consultant', value: 'SENIOR_CONSULTANT' },
        { label: 'Director', value: 'DIRECTOR' },
      ],
      admin: { hidden: true, readOnly: true },
    },
    {
      name: 'doctorDepartment',
      label: 'Department',
      type: 'relationship',
      relationTo: 'doctor-departments',
      index: true,
      filterOptions: async ({ data, req }) => {
        const tenant = relationshipID(data?.tenant) ?? (await getHostTenant(req))?.id
        return tenant == null ? false : { tenant: { equals: tenant } }
      },
      admin: { description: 'Choose the section where this doctor appears on the Doctors page.' },
    },
    {
      name: 'specialty',
      type: 'array',
      localized: true,
      fields: [{ name: 'value', type: 'text', required: true }],
    },
    {
      name: 'languages',
      type: 'array',
      localized: true,
      fields: [{ name: 'value', type: 'text', required: true }],
    },
    {
      name: 'bio',
      type: 'textarea',
      localized: true,
    },
    {
      name: 'note',
      type: 'text',
      localized: true,
      admin: { description: 'Short credential highlight, e.g. "MSc. in Orthodontics — Germany, 2019"' },
    },
    {
      name: 'initials',
      type: 'text',
      admin: { position: 'sidebar', description: 'Avatar fallback when no photo.' },
    },
    {
      name: 'photoUrl',
      label: 'Photo URL (All languages)',
      type: 'text',
      admin: {
        components: { afterInput: ['/components/ImageUrlPreview#ImageUrlPreview'], Cell: '/components/ImageCell#ImageCell' }, description: 'R2 photo URL (carried from the live site).' },
    },
    {
      name: 'order',
      type: 'number',
      defaultValue: 0,
      admin: { position: 'sidebar' },
    },
    {
      name: 'showInPreferredDoctorList',
      label: 'Show in Preferred Doctor list',
      type: 'checkbox',
      defaultValue: true,
      admin: {
        position: 'sidebar',
        description: 'Include this doctor in the contact form picker for all languages.',
      },
    },
    {
      name: 'published',
      type: 'checkbox',
      defaultValue: true,
      admin: { position: 'sidebar' },
    },
  ],
}
