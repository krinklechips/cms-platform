import { APIError, type CollectionBeforeValidateHook, type CollectionConfig } from 'payload'
import { DENTAL_PAGES, DENTAL_PRODUCTS, dentalCategories, dentalPageOptions } from '../lib/dental-workspaces'

export const isInventoryAdmin = (user?: { roles?: string[] | null } | null) =>
  Boolean(user?.roles?.some(role => role === 'tenant-admin' || role === 'super-admin'))

function fixedAddress(field: string): CollectionBeforeValidateHook {
  return ({ data, operation, originalDoc }) => {
    if (operation === 'update' && originalDoc && data?.[field] !== undefined && data[field] !== originalDoc[field]) {
      throw new APIError('The website identifier cannot be changed after this record is created.', 400)
    }
    return data
  }
}

export const DentalPageCopy: CollectionConfig = {
  slug: DENTAL_PAGES,
  labels: { singular: 'Page heading', plural: 'Page headings' },
  indexes: [{ fields: ['tenant', 'websitePage'], unique: true }],
  admin: {
    group: 'Website pages',
    useAsTitle: 'heading',
    defaultColumns: ['websitePage', 'heading', 'updatedAt'],
    description: 'Edit the main heading and introduction on Home, Products, and the product category pages.',
  },
  access: { read: () => true },
  hooks: { beforeValidate: [fixedAddress('websitePage')] },
  fields: [
    { name: 'websitePage', label: 'Page', type: 'select', required: true, options: dentalPageOptions },
    { name: 'heading', type: 'text', required: true, maxLength: 160 },
    { name: 'introduction', type: 'textarea', maxLength: 1200 },
  ],
}

export const DentalProducts: CollectionConfig = {
  slug: DENTAL_PRODUCTS,
  labels: { singular: 'Product', plural: 'Products' },
  indexes: [{ fields: ['tenant', 'productCode'], unique: true }],
  admin: {
    group: 'Product catalogue',
    useAsTitle: 'name',
    defaultColumns: ['name', 'category', 'showOnWebsite', 'updatedAt'],
    description: 'Edit catalogue items and control their visibility. Inventory is checked from the product editor.',
  },
  access: { read: () => true },
  hooks: { beforeValidate: [fixedAddress('productCode')] },
  fields: [
    { type: 'tabs', tabs: [
      { label: 'Product details', fields: [
        { name: 'name', type: 'text', required: true, maxLength: 160 },
        { name: 'description', type: 'textarea', required: true, maxLength: 1600 },
        { name: 'category', type: 'select', required: true,
          options: dentalCategories.map(([value, label]) => ({ value, label })) },
        { name: 'subcategory', type: 'text', required: true, maxLength: 120 },
        { name: 'brand', type: 'text', maxLength: 120 },
        { name: 'image', type: 'upload', relationTo: 'media' },
        { name: 'specifications', type: 'text', hasMany: true, maxLength: 200 },
        { name: 'searchTags', type: 'text', hasMany: true, maxLength: 80 },
      ] },
      { label: 'Website display', fields: [
        { name: 'featured', type: 'checkbox' },
        { name: 'showOnWebsite', label: 'Show on website', type: 'checkbox', defaultValue: true },
        { name: 'priceFrom', type: 'number', min: 0, label: 'Starting price (MYR)' },
        { name: 'productCode', type: 'text', required: true, maxLength: 100, label: 'Website identifier',
          validate: (value: unknown) => typeof value === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value)
            || 'Use lowercase letters, numbers and hyphens.',
          admin: { description: 'Use the current item identifier to edit an existing catalogue listing. The identifier cannot change after creation.' } },
      ] },
      { label: 'Inventory', fields: [
        { name: 'erpItemCode', label: 'ERPNext item code', type: 'text', maxLength: 140,
          access: {
            read: ({ req }) => isInventoryAdmin(req.user),
            create: ({ req }) => isInventoryAdmin(req.user),
            update: ({ req }) => isInventoryAdmin(req.user),
          },
          admin: { description: 'Enter the exact item code from ERPNext and save before checking stock.' } },
        { name: 'inventoryStatus', type: 'ui',
          admin: { components: { Field: '/components/DentalInventoryField#DentalInventoryField' } } },
      ] },
    ] },
  ],
}
