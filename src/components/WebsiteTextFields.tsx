'use client'

import React, { useEffect, useRef } from 'react'
import { CheckboxInput, TextInput, TextareaInput, useDocumentInfo, useField, useFormFields, useLocale } from '@payloadcms/ui'
import type { JSONFieldClientComponent } from 'payload'
import { websiteTextDefault, websiteTextPage, type WebsiteTextField } from '../lib/website-text'
import { isWebsiteTextUrl } from '../lib/website-text-urls'
import { AltTextLabel } from './AltTextHelp'
import { WebsiteTextImagePicker } from './ImageUrlPreview'
import { WarrantyTermsFields } from './WarrantyTermsFields'
import { usePricingTextSection } from './PricingEditorContext'

const altTextKey = /(?:^|\.)alt(?:Pattern)?(?:\.|$)|\.(?:imageAlt(?:Fallback)?|logoAlt|contactAlt|metadataImageAlt)$/

const pricingSections = [
  ['Page introduction', [
    'hero.eyebrow', 'hero.heading', 'hero.body', 'hero.ctaPrimary', 'hero.ctaSecondary',
    'stat.savingsValue', 'stat.vsAusUk', 'stat.hiddenFeesValue', 'stat.hiddenFees',
    'hero.consultationNote',
  ]],
  ['Price list notes', ['itemCount', 'free', 'consultationHeading', 'consultationDisclaimer']],
  ['Comparison and warranty links', [
    'comparison.heading', 'internationalCompareNote', 'internationalCompareLink', 'warrantyNote', 'warrantyLink',
  ]],
  ['Final call to action', ['cta.heading', 'cta.body', 'cta.button']],
  ['Page metadata', ['meta.title', 'meta.description']],
] as const

function pricingFieldGroups(fields: WebsiteTextField[]) {
  const remaining = new Map(fields.map(field => [field.key, field]))
  const groups = pricingSections.map(([title, keys]) => {
    const sectionFields = keys.flatMap(key => {
      const field = remaining.get(`pricing.${key}`)
      if (!field) return []
      remaining.delete(field.key)
      return [field]
    })
    return { title, fields: sectionFields }
  })

  // Keep registry fields visible even if the Pricing layout has no slot for them yet.
  return [...groups, { title: 'Additional fields', fields: [...remaining.values()] }]
    .filter(group => group.fields.length > 0)
}

export const WebsiteTextFields: JSONFieldClientComponent = ({ path, readOnly }) => {
  const page = useFormFields(([fields]) => fields.page?.value)
  const { id, hasSavePermission } = useDocumentInfo()
  const locale = useLocale()
  const pricingSection = usePricingTextSection()
  const { value, setValue, disabled, formInitializing, formProcessing, showError, errorMessage } =
    useField<Record<string, unknown>>({ path })
  const previousPage = useRef(page)
  useEffect(() => {
    if (!id && !formInitializing && previousPage.current !== undefined && previousPage.current !== page) setValue({})
    previousPage.current = page
  }, [page, id, formInitializing, setValue])

  const definition = websiteTextPage(page)
  if (!definition) return null

  const localeCode = locale?.code ?? 'en'
  const englishOnly = definition.shared === true && localeCode !== 'en'
  const inputReadOnly = Boolean(
    englishOnly || readOnly || disabled || formInitializing || formProcessing || hasSavePermission === false,
  )
  const displayedLocale = definition.shared ? 'English' : (locale?.label ?? localeCode)
  const onChange = (key: string, next: unknown) => {
    if (!inputReadOnly) setValue({ ...value, [key]: next })
  }

  const renderField = (field: WebsiteTextField) => {
    const fieldPath = `${path}-${field.key.replaceAll('.', '-')}`
    const stored = value && Object.hasOwn(value, field.key) ? value[field.key] : undefined
    if (field.kind === 'warranty') {
      return <WarrantyTermsFields key={field.key} path={fieldPath} readOnly={inputReadOnly}
        value={stored} onChange={next => onChange(field.key, next)} />
    }
    const current = typeof stored === 'string' ? stored : websiteTextDefault(field, definition.shared ? 'en' : localeCode)
    const label = `${field.label} — ${displayedLocale}`
    if (field.kind === 'toggle') {
      return <CheckboxInput key={field.key} id={fieldPath} label={field.label}
        checked={current === 'true'} readOnly={inputReadOnly}
        onToggle={event => onChange(field.key, event.target.checked ? 'true' : 'false')} />
    }
    if (field.kind === 'link' || field.kind === 'image') {
      const image = field.kind === 'image'
      return (
        <div key={field.key} className="field-type">
          <TextInput path={fieldPath} label={label} value={current} readOnly={inputReadOnly}
            description={image ? 'Use a Roomchang image URL or a website-relative image path.'
              : `Supported address types are ${field.schemes?.join(', ')}`}
            onChange={(event: React.ChangeEvent<HTMLInputElement>) => onChange(field.key, event.target.value)} />
          {image && <WebsiteTextImagePicker
            path={fieldPath} value={current} readOnly={inputReadOnly}
            acceptUrl={url => isWebsiteTextUrl(url, field.schemes ?? [], true)}
            onChange={next => onChange(field.key, next)} />}
        </div>
      )
    }
    return <TextareaInput key={field.key} path={fieldPath} label={label}
      Label={altTextKey.test(field.key) ? (
        <AltTextLabel label={label} path={fieldPath} hasPlaceholders={field.key.endsWith('.altPattern')}
          required={field.key === 'announcement.imageAlt' && value?.['announcement.enabled'] === 'true'} />
      ) : undefined}
      value={current} rows={field.english.length > 160 ? 5 : 2}
      readOnly={inputReadOnly}
      description={definition.shared || localeCode === 'en' ? undefined : field.english}
      onChange={event => onChange(field.key, event.target.value)} />
  }

  return (
    <div className="field-type">
      {englishOnly && (
        <p role="status">
          This content is shared across all languages.{" "}
          <a href={`?contentPage=${encodeURIComponent(definition.page)}&locale=en`}>Open the English editor</a> to edit or publish.
        </p>
      )}
      {showError && <p role="alert">{errorMessage}</p>}
      {definition.page === 'pricing' ? pricingFieldGroups(definition.fields).filter(group => !pricingSection || pricingSection === group.title).map(group => (
        <section aria-label={group.title} className="field-type" key={group.title}>
          {!pricingSection && <h3>{group.title}</h3>}
          {group.fields.map(renderField)}
        </section>
      )) : definition.fields.map(renderField)}
    </div>
  )
}
