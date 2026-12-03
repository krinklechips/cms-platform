'use client'

import React, { type ComponentProps } from 'react'
import { hasWarrantyTermsShape, WARRANTY_LIMITS, type WarrantyTerms } from '../lib/warranty-content'

const emptyTerms: WarrantyTerms = {
  intro: null,
  coverageRows: [],
  covered: [],
  notCovered: [],
  validityConditions: [],
  validityNote: null,
  postWarrantyIntro: null,
  postWarrantyBenefit: null,
  postWarrantyTerms: [],
  limitationOfLiability: null,
  nonTransferability: null,
  clinicalAssessment: null,
  contactEmail: null,
  contactWebsite: null,
  contactPhone: null,
  discrepancyNote: null,
}

const coverageFields = [
  ['treatment', 'Treatment'],
  ['coverage', 'Coverage'],
  ['period', 'Warranty period'],
] as const

const paragraphs = [
  ['limitationOfLiability', 'Limitation of liability'],
  ['nonTransferability', 'Non-transferability'],
  ['clinicalAssessment', 'Clinical assessment'],
  ['discrepancyNote', 'Language discrepancy note'],
] as const

function EditorButton(props: ComponentProps<'button'>) {
  return <button className="btn btn--style-secondary btn--size-small" {...props} type="button" />
}

function WarrantyTextField({ id, label, value, maxLength, rows, inputMode, onChange }: {
  id: string
  label: string
  value: string | null
  maxLength: number
  rows?: number
  inputMode?: ComponentProps<'input'>['inputMode']
  onChange(value: string): void
}) {
  const props = { id, value: value ?? '', maxLength }
  return <div className={`field-type ${rows ? 'textarea' : 'text'}`}>
    <label className="field-label" htmlFor={id}>{label}</label>
    <div className="field-type__wrap">
      {rows
        ? <div className="textarea-outer">
            <textarea {...props} rows={rows} style={{ '--rows': rows } as React.CSSProperties}
              onChange={event => onChange(event.currentTarget.value)} />
          </div>
        : <input {...props} type="text" inputMode={inputMode} onChange={event => onChange(event.currentTarget.value)} />}
    </div>
  </div>
}

function moveEntry<T>(items: T[], index: number, offset: number): T[] {
  const next = [...items]
  const [entry] = next.splice(index, 1)
  next.splice(index + offset, 0, entry)
  return next
}

function EntryActions({ label, index, count, onMove, onRemove }: {
  label: string
  index: number
  count: number
  onMove(offset: number): void
  onRemove(): void
}) {
  const name = `${label} ${index + 1}`
  return <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
    <EditorButton aria-label={`Move ${name} up`} disabled={index === 0} onClick={() => onMove(-1)}>Move up</EditorButton>
    <EditorButton aria-label={`Move ${name} down`} disabled={index === count - 1} onClick={() => onMove(1)}>Move down</EditorButton>
    <EditorButton aria-label={`Remove ${name}`} onClick={onRemove}>Remove</EditorButton>
  </div>
}

function WarrantyList({ path, label, itemLabel, items, readOnly, onChange }: {
  path: string
  label: string
  itemLabel: string
  items: string[]
  readOnly?: boolean
  onChange(items: string[]): void
}) {
  return <fieldset>
    <legend>{label}</legend>
    {items.map((item, index) => <div key={index}>
      <WarrantyTextField id={`${path}-${index}`} label={`${itemLabel[0].toUpperCase()}${itemLabel.slice(1)} ${index + 1}`}
        value={item} rows={2} maxLength={WARRANTY_LIMITS.item}
        onChange={value => onChange(items.map((entry, at) => at === index ? value : entry))} />
      {!readOnly && <EntryActions label={itemLabel} index={index} count={items.length}
        onMove={offset => onChange(moveEntry(items, index, offset))}
        onRemove={() => onChange(items.filter((_, at) => at !== index))} />}
    </div>)}
    {!readOnly && <EditorButton disabled={items.length >= WARRANTY_LIMITS.entries}
      onClick={() => onChange([...items, ''])}>Add {itemLabel}</EditorButton>}
  </fieldset>
}

export function WarrantyTermsFields({ value, onChange, readOnly, path }: {
  value: unknown
  onChange(value: unknown): void
  readOnly?: boolean
  path: string
}) {
  if (!hasWarrantyTermsShape(value)) {
    const missing = value === undefined
    const unavailable = value === null
    return <div className="field-type">
      {unavailable && <p>The warranty page shows the unavailable notice.</p>}
      {missing && <p>No warranty terms have been entered.</p>}
      {!missing && !unavailable && <p role="alert">The saved warranty terms have an invalid structure.</p>}
      {!readOnly && <>
        <EditorButton onClick={() => onChange(emptyTerms)}>
          {missing || unavailable ? 'Add warranty terms' : 'Replace with empty terms'}
        </EditorButton>
        {!unavailable && <EditorButton onClick={() => onChange(null)}>Mark terms unavailable</EditorButton>}
      </>}
    </div>
  }

  const update = <K extends keyof WarrantyTerms>(key: K, next: WarrantyTerms[K]) => onChange({ ...value, [key]: next })
  const paragraph = (key: typeof paragraphs[number][0] | 'intro' | 'validityNote' | 'postWarrantyIntro' | 'postWarrantyBenefit', label: string) =>
    <WarrantyTextField key={key} id={`${path}-${key}`} label={label} value={value[key]}
      maxLength={WARRANTY_LIMITS.paragraph} rows={4} onChange={text => update(key, text || null)} />

  return <fieldset className="field-type" disabled={readOnly}>
    <legend>Warranty terms</legend>
    {paragraph('intro', 'Introduction')}
    <fieldset>
      <legend>Coverage period</legend>
      {value.coverageRows.map((row, index) => <fieldset key={index}>
        <legend>Coverage row {index + 1}</legend>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(12rem, 1fr))', gap: '0.75rem' }}>
          {coverageFields.map(([key, label]) => <WarrantyTextField key={key} id={`${path}-coverage-${index}-${key}`}
            label={label} value={row[key]} rows={2} maxLength={WARRANTY_LIMITS.item}
            onChange={text => update('coverageRows', value.coverageRows.map((entry, at) =>
              at === index ? { ...entry, [key]: text } : entry))} />)}
        </div>
        {!readOnly && <EntryActions label="coverage row" index={index} count={value.coverageRows.length}
          onMove={offset => update('coverageRows', moveEntry(value.coverageRows, index, offset))}
          onRemove={() => update('coverageRows', value.coverageRows.filter((_, at) => at !== index))} />}
      </fieldset>)}
      {!readOnly && <EditorButton disabled={value.coverageRows.length >= WARRANTY_LIMITS.entries}
        onClick={() => update('coverageRows', [...value.coverageRows, { treatment: '', coverage: '', period: '' }])}>
        Add coverage row
      </EditorButton>}
    </fieldset>
    <WarrantyList path={`${path}-covered`} label="What is covered" itemLabel="covered item"
      items={value.covered} readOnly={readOnly} onChange={items => update('covered', items)} />
    <WarrantyList path={`${path}-notCovered`} label="What is not covered" itemLabel="excluded item"
      items={value.notCovered} readOnly={readOnly} onChange={items => update('notCovered', items)} />
    <WarrantyList path={`${path}-validityConditions`} label="Conditions for warranty validity" itemLabel="validity condition"
      items={value.validityConditions} readOnly={readOnly} onChange={items => update('validityConditions', items)} />
    {paragraph('validityNote', 'Warranty validity note')}
    <fieldset>
      <legend>Post-warranty benefit</legend>
      {paragraph('postWarrantyIntro', 'Post-warranty introduction')}
      {paragraph('postWarrantyBenefit', 'Benefit description')}
      <WarrantyList path={`${path}-postWarrantyTerms`} label="Post-warranty conditions" itemLabel="benefit condition"
        items={value.postWarrantyTerms} readOnly={readOnly} onChange={items => update('postWarrantyTerms', items)} />
    </fieldset>
    {paragraphs.map(([key, label]) => paragraph(key, label))}
    <fieldset>
      <legend>Warranty contact</legend>
      <WarrantyTextField id={`${path}-contactEmail`} label="Email address" value={value.contactEmail} inputMode="email"
        maxLength={254} onChange={text => update('contactEmail', text || null)} />
      <WarrantyTextField id={`${path}-contactWebsite`} label="Website address" value={value.contactWebsite} inputMode="url"
        maxLength={WARRANTY_LIMITS.contact} onChange={text => update('contactWebsite', text || null)} />
      <WarrantyTextField id={`${path}-contactPhone`} label="Phone number" value={value.contactPhone} inputMode="tel"
        maxLength={80} onChange={text => update('contactPhone', text || null)} />
      <p className="field-description">The public warranty page displays the email address. Website and phone remain in the saved terms.</p>
    </fieldset>
    {!readOnly && <EditorButton onClick={() => onChange(null)}>Mark terms unavailable</EditorButton>}
  </fieldset>
}
