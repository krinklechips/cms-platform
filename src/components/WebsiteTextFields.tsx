'use client'

import React, { useEffect, useRef } from 'react'
import { TextInput, TextareaInput, useDocumentInfo, useField, useFormFields, useLocale } from '@payloadcms/ui'
import type { JSONFieldClientComponent } from 'payload'
import { websiteTextDefault, websiteTextPage } from '../lib/website-text'
import { isWebsiteTextUrl } from '../lib/website-text-urls'
import { WebsiteTextImagePicker } from './ImageUrlPreview'
import { WarrantyTermsFields } from './WarrantyTermsFields'

export const WebsiteTextFields: JSONFieldClientComponent = ({ path, readOnly }) => {
  const page = useFormFields(([fields]) => fields.page?.value)
  const { id, hasSavePermission } = useDocumentInfo()
  const locale = useLocale()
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

  return (
    <div className="field-type">
      {englishOnly && (
        <p role="status">
          This content is shared across all languages.{" "}
          <a href={`?contentPage=${encodeURIComponent(definition.page)}&locale=en`}>Open the English editor</a> to edit or publish.
        </p>
      )}
      {showError && <p role="alert">{errorMessage}</p>}
      {definition.fields.map(field => {
        const fieldPath = `${path}-${field.key.replaceAll('.', '-')}`
        const stored = value && Object.hasOwn(value, field.key) ? value[field.key] : undefined
        if (field.kind === 'warranty') {
          return <WarrantyTermsFields key={field.key} path={fieldPath} readOnly={inputReadOnly}
            value={stored} onChange={next => onChange(field.key, next)} />
        }
        const current = typeof stored === 'string' ? stored : websiteTextDefault(field, definition.shared ? 'en' : localeCode)
        const label = `${field.label} — ${displayedLocale}`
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
          value={current} rows={field.english.length > 160 ? 5 : 2}
          readOnly={inputReadOnly}
          description={definition.shared || localeCode === 'en' ? undefined : field.english}
          onChange={event => onChange(field.key, event.target.value)} />
      })}
    </div>
  )
}
