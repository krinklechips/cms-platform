import { ValidationError, type CollectionBeforeValidateHook, type CollectionConfig } from 'payload'
import { serializeEditorialUpdate } from '../lib/editorial-lock'
import { isSeoManager, readSeoPlans, SEO_KEYWORD_PLANS } from '../lib/seo-keyword-plans'

const DEFAULT_ALLOWANCE = 10
const MAX_ALLOWANCE = 1000
const KEYWORD_LENGTH = 160

const validatePlan: CollectionBeforeValidateHook = ({ data, originalDoc, req }) => {
  if (!data) return data
  const included = data.includedKeywords === undefined
    ? originalDoc?.includedKeywords ?? DEFAULT_ALLOWANCE
    : data.includedKeywords
  const reject = (path: string, message: string): never => {
    throw new ValidationError({ collection: SEO_KEYWORD_PLANS, errors: [{ path, message }] }, req.t)
  }
  if (typeof included !== 'number' || !Number.isInteger(included) || included < 0 || included > MAX_ALLOWANCE) {
    return reject('includedKeywords', `Enter a whole number from 0 to ${MAX_ALLOWANCE}.`)
  }

  const rows = data.keywords === undefined ? originalDoc?.keywords ?? [] : data.keywords ?? []
  if (!Array.isArray(rows)) return reject('keywords', 'Enter keywords as a list.')
  if (rows.length > included) {
    return reject('keywords', `This plan includes ${included} keywords. Remove ${rows.length - included} or increase the allowance.`)
  }

  const seen = new Set<string>()
  const keywords = rows.map((row, index) => {
    const path = `keywords.${index}.keyword`
    if (typeof row?.keyword !== 'string') return reject(path, 'Enter a keyword.')
    const keyword = row.keyword.normalize('NFC').trim().replace(/\s+/gu, ' ')
    if (!keyword || keyword.length > KEYWORD_LENGTH) {
      return reject(path, `Enter a keyword up to ${KEYWORD_LENGTH} characters.`)
    }
    const normalized = keyword.toLowerCase()
    if (seen.has(normalized)) return reject(path, 'This keyword is already included.')
    seen.add(normalized)
    return { ...row, keyword }
  })
  return data.keywords === undefined ? data : { ...data, keywords }
}

export const SeoKeywordPlans: CollectionConfig = {
  slug: SEO_KEYWORD_PLANS,
  labels: { singular: 'SEO keyword plan', plural: 'SEO keyword plans' },
  lockDocuments: false,
  disableBulkEdit: true,
  admin: {
    group: 'SEO',
    defaultColumns: ['tenant', 'includedKeywords', 'updatedAt'],
    description: 'Manage the keywords included in each tenant’s SEO plan.',
  },
  access: {
    read: readSeoPlans,
    create: ({ req }) => isSeoManager(req.user),
    update: ({ req }) => isSeoManager(req.user),
    delete: ({ req }) => isSeoManager(req.user),
  },
  hooks: {
    // Validate partial edits against the latest allowance and keyword rows.
    beforeOperation: [args => {
      if (args.overrideAccess || isSeoManager(args.req.user)) return serializeEditorialUpdate(args)
    }],
    beforeValidate: [validatePlan],
  },
  fields: [
    {
      name: 'tenant',
      type: 'relationship',
      relationTo: 'tenants',
      required: true,
      unique: true,
      access: { update: () => false },
      admin: { position: 'sidebar', allowCreate: false, allowEdit: false },
    },
    {
      name: 'includedKeywords',
      label: 'Keyword allowance',
      type: 'number',
      required: true,
      defaultValue: DEFAULT_ALLOWANCE,
      min: 0,
      max: MAX_ALLOWANCE,
    },
    {
      name: 'keywords',
      label: 'Included keywords',
      type: 'array',
      maxRows: MAX_ALLOWANCE,
      fields: [{ name: 'keyword', type: 'text', required: true, maxLength: KEYWORD_LENGTH }],
    },
  ],
}
