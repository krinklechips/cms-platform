import { Forbidden, ValidationError, type CollectionConfig } from 'payload'
import { resolveMediaTenant } from '../lib/media-validation'
import { formatWebsiteTextDocURL } from '../lib/page-editing-links'
import { validateWebsiteCopy, websiteTextPage, websiteTextPages } from '../lib/website-text'

export const WebsiteText: CollectionConfig = {
  slug: 'website-text',
  labels: { singular: 'Website Text', plural: 'Pages, Menu and Footer' },
  indexes: [{ fields: ['tenant', 'page'], unique: true }],
  admin: {
    group: 'Website Text', useAsTitle: 'page', defaultColumns: ['page', '_status', 'updatedAt'],
    description: 'Page text, shared navigation, footer, legal policies and site settings.',
    formatDocURL: formatWebsiteTextDocURL,
  },
  access: { read: () => true, delete: () => false },
  hooks: {
    beforeOperation: [({ operation, req }) => {
      if (operation === 'create' || operation === 'update' || operation === 'restoreVersion') {
        // Payload can replace req.locale with publishSpecificLocale after this hook.
        req.context.websiteTextWriteLocale = req.query?.locale ?? req.searchParams?.get('locale') ?? req.locale
      }
    }],
    beforeValidate: [({ data, originalDoc, req }) => {
      const definition = websiteTextPage(data?.page ?? originalDoc?.page)
      if (!definition) {
        throw new ValidationError({ errors: [{ path: 'page', message: 'Choose a website page.' }] })
      }
      if (data?.page !== undefined && originalDoc?.page && data.page !== originalDoc.page) {
        throw new ValidationError({ errors: [{ path: 'page', message: 'A saved text record keeps its original page.' }] })
      }
      const locale = req.locale ?? 'en'
      const requestLocale = req.context?.websiteTextWriteLocale ?? locale
      if (definition.shared && (locale !== 'en' || requestLocale !== 'en')) {
        throw new ValidationError({ errors: [{ path: 'copy', message: 'Switch to English to edit or publish this shared website record.' }] })
      }
      if (data && Object.hasOwn(data, 'copy')) {
        const result = validateWebsiteCopy(definition.page, data.copy, locale)
        if (result !== true) throw new ValidationError({ errors: [{ path: 'copy', message: result }] })
      }
      const copy = data && Object.hasOwn(data, 'copy') ? data.copy : originalDoc?.copy
      if (definition.page === 'warranty' && data?._status === 'published' &&
          (!copy || !Object.hasOwn(copy, 'warranty.terms'))) {
        throw new ValidationError({ errors: [{ path: 'copy', message: 'Enter the warranty terms or mark them unavailable before publishing.' }] })
      }
      return data
    }, async ({ data, originalDoc, req }) => {
      if ((data?.page ?? originalDoc?.page) === 'announcement') {
        const tenant = await resolveMediaTenant(data?.tenant ?? originalDoc?.tenant, req).catch(() => null)
        if (tenant?.slug !== 'roomchang') throw new Forbidden(req.t)
      }
      return data
    }],
  },
  fields: [
    { name: 'page', label: 'Page or shared area', type: 'select', required: true, access: { update: () => false },
      admin: { components: { Cell: '/components/WebsiteTextPageCell#WebsiteTextPageCell' } },
      options: websiteTextPages.map(({ page, label }) => ({ value: page, label })) },
    { name: 'copy', label: 'Text', type: 'json', localized: true, defaultValue: {},
      validate: (value, { data, req }) => validateWebsiteCopy(
        (data as { page?: unknown } | undefined)?.page, value, req.locale,
      ),
      admin: { components: { Field: '/components/WebsiteTextFields#WebsiteTextFields' } } },
  ],
}
