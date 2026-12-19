import { ValidationError, validations, type ArrayField, type CollectionConfig, type Field, type TextField, type UploadField } from 'payload'
import type { MeanpackWebsite } from '../payload-types'
import copyKeys from './meanpack-copy-keys.json'
import { prepareMeanpackPublication, validateMeanpackPublication } from './meanpack-publication'
import { validateMeanpackInterface } from './meanpack-interface'
import { MEANPACK_SECTIONS, meanpackPageFieldClass, type MeanpackPageKey, type MeanpackSection } from '../lib/meanpack-workspace'

const text = (name: string, localized = false): TextField => ({ name, type: 'text', localized })
const description: Field = { name: 'description', type: 'textarea', localized: true }
const image = (name: string, required = true): UploadField => ({ name, type: 'upload', relationTo: 'media', required })
const cropFieldHelp = (help: string) => ({
  components: { Label: { path: '/components/MeanpackCropFieldLabel#MeanpackCropFieldLabel', clientProps: { help } } },
})
const listAdmin = { initCollapsed: true, components: { RowLabel: '/components/MeanpackRowLabel#MeanpackRowLabel' } }
const list = (name: string, fields: Field[]): ArrayField => ({ name, type: 'array', fields, admin: listAdmin,
  validate: async (value, options) => {
    const native = await validations.array(value, options)
    if (native !== true) return native
    if (!Array.isArray(value)) return true
    const slugs = value.map(row => (row as { slug?: unknown } | null)?.slug).filter(Boolean)
    return new Set(slugs).size === slugs.length || 'Each item needs a different web address or phase identifier.'
  } })
const pageList = (name: string, fields: Field[], ...pages: MeanpackPageKey[]): ArrayField => ({
  ...list(name, fields), admin: { ...listAdmin, className: meanpackPageFieldClass(...pages) },
})
const title = text('title', true)
const slug: TextField = { name: 'slug', type: 'text', required: true, validate: (v: unknown) => typeof v === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v) || 'Use lowercase words separated by dashes.' }
const copyGroups = {
  home: 'home', orchard: 'home', harvest: 'home', qualityStory: 'home', qualityNote: 'home',
  preparation: 'home', crops: 'home', shipment: 'home', products: 'products', services: 'services',
  facility: 'facility', quality: 'quality', about: 'about', gallery: 'gallery',
  partnerships: 'partnerships', enquiry: 'partnerships', privacy: 'privacy',
} as const satisfies Record<string, MeanpackPageKey>
const scenePages = {
  heroFilm: ['home'], heroPoster: ['home'], orchard: ['home'], orchardPortrait: ['home'],
  harvest: ['home'], harvestDetail: ['home'], qualityBunch: ['home', 'quality'],
  qualityClose: ['home', 'quality'], about: ['about'],
} as const satisfies Record<string, readonly MeanpackPageKey[]>
const remaining = new Set(copyKeys)
const copyLabels: Record<string, string> = { home: 'Home page introduction', orchard: 'Orchard story', harvest: 'Harvest story',
  qualityStory: 'Quality story', qualityNote: 'Buyer requirements note', preparation: 'Packing introduction', crops: 'Featured crops',
  shipment: 'Dispatch & buyer enquiry', products: 'Products page', services: 'Services page', facility: 'Packing facility page',
  quality: 'Quality page', about: 'About Mean Pack', gallery: 'Gallery page', partnerships: 'Partnerships page', enquiry: 'Buyer enquiry introduction', privacy: 'Privacy page' }
const businessTab = (key: MeanpackSection, fields: Field[], description: string) => ({
  label: MEANPACK_SECTIONS.find(section => section.key === key)!.label, fields, description,
})
const copyFields: Field[] = Object.entries(copyGroups).map(([prefix, page]) => {
  const keys = [...remaining].filter(key => key.startsWith(prefix))
  keys.forEach(key => remaining.delete(key))
  return {
    type: 'collapsible', label: copyLabels[prefix], admin: {
      initCollapsed: true, className: meanpackPageFieldClass(page),
    },
    fields: keys.map(name => ({ name, type: 'textarea', localized: true, required: true,
      label: name.slice(prefix.length).replace(/([A-Z])/g, ' $1').trim() || name })),
  }
})

/** A complete website document, scoped by the platform's normal tenant,
 * draft, entitlement, media-validation and editorial-audit wrappers. */
export const MeanpackWebsites: CollectionConfig = {
  slug: 'meanpack-websites',
  labels: { singular: 'Mean Pack website', plural: 'Mean Pack website' },
  indexes: [{ fields: ['tenant'], unique: true }],
  admin: { group: 'Website', useAsTitle: 'name', defaultColumns: ['name', '_status', 'updatedAt'],
    components: { edit: { PublishButton: '/components/PublishWebsiteButton#PublishWebsiteButton' } },
    description: 'Edit the Mean Pack website here. Save a draft to review changes; Publish makes them visible on the website within one minute.' },
  access: { read: () => true },
  hooks: {
    beforeChange: [validateMeanpackPublication],
    beforeOperation: [prepareMeanpackPublication],
    beforeValidate: [({ data, originalDoc }) => {
      if (data && Object.hasOwn(data, 'ui')) {
        const result = validateMeanpackInterface(data.ui)
        if (result !== true) throw new ValidationError({ errors: [{ path: 'ui', message: result }] })
      }
      const phases = data?.phases ?? originalDoc?.phases
      const stages = data?.processStages ?? originalDoc?.processStages
      if (Array.isArray(phases) && Array.isArray(stages)) {
        const ids = new Set(phases.map(row => row.slug))
        if (stages.some(row => !ids.has(row.phase))) throw new Error('Every process stage must belong to a phase on this website. Move its stages before removing a phase.')
      }
      return data
    }],
  },
  fields: [
    { name: 'pageHeading', type: 'ui', admin: { components: { Field: '/components/MeanpackSectionEntry#MeanpackSectionEntry' } } },
    { name: 'name', type: 'text', required: true, defaultValue: 'Mean Pack website', admin: { className: meanpackPageFieldClass() } },
    { type: 'tabs', admin: { className: 'meanpack-business-tabs' }, tabs: [
      businessTab('pages', [{ name: 'copy', type: 'group', fields: copyFields }], 'Edit existing website wording in the selected content language. The public site remains unchanged until you publish.'),
      businessTab('shared', [{ name: 'ui', label: 'Shared website text', type: 'json', localized: true,
        validate: (value, { data }) => validateMeanpackInterface(value, (data as Partial<MeanpackWebsite> | undefined)?._status === 'published'),
        admin: { components: { Field: '/components/MeanpackInterfaceFields#MeanpackInterfaceFields' } },
      }], 'Menu, button and enquiry labels are translated for the selected language. Keep placeholders such as {email} intact.'),
      businessTab('contact', [
        { name: 'contact', type: 'group', fields: [{ ...text('phone'), required: true }, { name: 'email', type: 'email', required: true },
          ...['whatsapp', 'telegram', 'facebook', 'googleMaps'].map(name => ({ name, type: 'text' as const, required: true,
            validate: (v: unknown) => typeof v === 'string' && /^https:\/\/[^\s]+$/.test(v) || 'Use a complete HTTPS link.' })),
          { name: 'address', type: 'textarea', localized: true, required: true }] },
        { name: 'identity', type: 'group', fields: ['legalName', 'legalNameKhmer', 'legalNameChinese', 'tagline', 'taglineKhmer', 'taglineChinese', 'location'].map(name => ({ ...text(name), required: true })) },
        image('logo'),
      ], 'Phone, email, messaging links, company names and logo are shared. Translate the business address in each language. These details are used for buyer and grower enquiries.'),
      businessTab('gallery', [
        pageList('media', [slug, { name: 'kind', type: 'select', required: true, options: ['photo', 'video'] },
          { name: 'category', type: 'select', required: true, options: ['orchard', 'visit', 'harvest', 'quality', 'films', 'library'] },
          { name: 'file', type: 'upload', relationTo: 'media', required: true }, image('poster', false), title, description,
          { name: 'published', label: 'Show in Gallery', type: 'checkbox', defaultValue: true }], 'gallery'),
        { name: 'scenes', type: 'group', label: 'Page photos & film',
          admin: { className: meanpackPageFieldClass('home', 'quality', 'about') },
          fields: Object.entries(scenePages).map(([name, pages]) => ({
            ...image(name), admin: { className: meanpackPageFieldClass(...pages) },
          })) },
        pageList('galleryChapters', [slug, title, description], 'gallery'),
      ], 'Photos, films, chapter order and Gallery visibility are shared across languages. Translate captions and linked image alternative text for each language.'),
      businessTab('crops', [{ ...list('products', [slug, text('name', true), text('summary', true), description,
        { name: 'image', type: 'upload', relationTo: 'media', required: true },
        { name: 'featured', type: 'checkbox', defaultValue: false,
          admin: cropFieldHelp('Include this crop in Featured crops on the homepage. This setting applies to all languages.') },
        { ...text('featuredNote', true),
          admin: cropFieldHelp('Short label above the featured crop’s name on the homepage. Enter it in the selected language.') },
        { name: 'published', label: 'Show this crop on the website', type: 'checkbox', defaultValue: true,
          admin: cropFieldHelp('Show this crop on the Products page. Turn this off to hide it across the website in every language when you publish.') },
      ]), labels: { singular: 'Crop', plural: 'Crops' } }],
      'Crop names and descriptions are translated. Photos, crop order, featured status and visibility are shared. Keep the existing crop facts as your reference.'),
      businessTab('packing', [
        { ...list('phases', [{ ...slug, label: 'Phase identifier', admin: { readOnly: true, description: 'Fixed website phase. Edit its heading and description or reorder the phases.' },
          validate: (value: unknown) => typeof value === 'string' && ['receive', 'prepare', 'pack', 'protect', 'dispatch'].includes(value) || 'Choose an existing website phase.' }, title, description]), required: true, minRows: 5, maxRows: 5 } as Field,
        list('processStages', [slug, title, description,
          { name: 'phase', type: 'select', options: ['receive', 'prepare', 'pack', 'protect', 'dispatch'], required: true }, { ...text('icon_key'), admin: { hidden: true } }]),
      ], 'The five existing phases organize the packing process. Stage order and phase assignments are shared; translate stage headings and descriptions in each language.'),
      businessTab('quality', [
        pageList('capabilities', [text('mark'), title, description], 'facility'),
        pageList('qualityChecks', [title, description], 'quality'),
        pageList('principles', [title, description], 'partnerships'),
        pageList('routeSteps', [title], 'home', 'facility'),
      ], 'Edit the existing capabilities, quality checks, business principles and produce journey. List order is shared; headings and descriptions use the selected language.'),
    ] },
  ],
}
