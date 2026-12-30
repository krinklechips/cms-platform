import type { CollectionConfig } from 'payload'

export const DoctorDepartments: CollectionConfig = {
  slug: 'doctor-departments',
  defaultSort: 'order',
  admin: {
    group: 'Doctors',
    useAsTitle: 'name',
    defaultColumns: ['name', 'order'],
  },
  access: { read: () => true },
  fields: [
    { name: 'name', type: 'text', required: true, localized: true },
    { name: 'order', type: 'number', defaultValue: 0, required: true,
      admin: { description: 'Departments with lower numbers appear first on the Doctors page.' } },
    { name: 'legacyCode', type: 'text', admin: { hidden: true, readOnly: true } },
  ],
}
