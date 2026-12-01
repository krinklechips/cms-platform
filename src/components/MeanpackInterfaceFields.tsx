'use client'

import React from 'react'
import { useField, useLocale } from '@payloadcms/ui'
import type { JSONFieldClientComponent } from 'payload'
import { meanpackInterfaceSections } from '../collections/meanpack-interface'

export const MeanpackInterfaceFields: JSONFieldClientComponent = ({ path, readOnly }) => {
  const locale = useLocale()
  const { value, setValue, disabled, formInitializing, formProcessing, showError, errorMessage } =
    useField<Record<string, string>>({ path })
  const localeLabel = typeof locale?.label === 'string' ? locale.label : locale?.code ?? 'English'
  const fieldId = `field-${path.replaceAll('.', '__')}`
  const locked = Boolean(readOnly || disabled || formInitializing || formProcessing)

  return <div className="field-type" id={fieldId}>
    <p>Shared text for {localeLabel}. Keep any placeholders in braces as shown in the English reference.</p>
    {showError && <p role="alert">{errorMessage}</p>}
    {meanpackInterfaceSections.map(({ heading, fields }) => <details key={heading} style={{ marginBlock: '0.75rem' }}>
      <summary>{heading}</summary>
      {fields.map(({ key, label, english }) => {
        const id = `${fieldId}__${key}`
        const referenceId = `${id}__english`
        const rows = english.length > 160 ? 5 : 2
        return <div className={`field-type textarea${locked ? ' read-only' : ''}`} key={key}>
          <label className="field-label" htmlFor={id}>{label} — {localeLabel}</label>
          <div className="field-type__wrap">
            <div className="textarea-outer">
              <textarea id={id} value={value?.[key] ?? ''} rows={rows} style={{ '--rows': rows } as React.CSSProperties}
                aria-describedby={referenceId} disabled={locked}
                onChange={event => setValue({ ...value, [key]: event.currentTarget.value })} />
            </div>
            <p className="field-description" id={referenceId}>English reference — {english}</p>
          </div>
        </div>
      })}
    </details>)}
  </div>
}
