'use client'

import React, { useEffect, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useServerFunctions } from '@payloadcms/ui'
import type { PricingWorkspaceGroups } from '@/lib/pricing-workspace'
import { getWebsiteTextListHref, getWebsiteTextRecordHref } from '@/lib/page-editing-links'
import { PricingEditorContext } from './PricingEditorContext'

type Locale = 'en' | 'kh' | 'cn'
type Editor = { collection: 'website-text' | 'pricing-categories' | 'pricing-items'; id: number | string }
type TextSection = 'Page introduction' | 'Price list notes' | 'Comparison and warranty links' | 'Final call to action' | 'Page metadata'
type Price = PricingWorkspaceGroups['unassigned'][number]

function InlinePricingDocument({ editor, locale }: { editor: Editor; locale: Locale }) {
  const { renderDocument } = useServerFunctions()
  const [result, setResult] = useState<{ document: ReactNode } | { error: true }>()
  const [attempt, retry] = useState(0)
  const { collection, id } = editor
  useEffect(() => {
    const controller = new AbortController()
    void renderDocument({ collectionSlug: collection, docID: id, drawerSlug: 'roomchang-inline-pricing',
      overrideEntityVisibility: false, redirectAfterCreate: false, redirectAfterDelete: false,
      redirectAfterDuplicate: false, redirectAfterRestore: false, searchParams: { locale }, signal: controller.signal })
      .then(({ Document }) => { if (!controller.signal.aborted) setResult(Document ? { document: Document } : { error: true }) })
      .catch(() => { if (!controller.signal.aborted) setResult({ error: true }) })
    return () => controller.abort()
  }, [collection, id, locale, attempt, renderDocument])
  if (!result) return <p role="status">Loading editor…</p>
  if ('error' in result) return <p role="alert">The editor couldn’t load. <button type="button" onClick={() => { setResult(undefined); retry(value => value + 1) }}>Retry</button></p>
  return result.document
}

type Props = PricingWorkspaceGroups & { adminRoute: string; locale: Locale; introID?: number | string; warrantyID?: number | string; canCreatePrice: boolean }

export function PricingWorkspaceEditor({ adminRoute, locale, introID, warrantyID, canCreatePrice, groups, unassigned }: Props) {
  const router = useRouter()
  const [active, setActive] = useState<string>()
  const [modified, setModified] = useState(false)
  const [filter, setFilter] = useState('')
  const localeQuery = `?locale=${locale}`
  const term = filter.trim().toLocaleLowerCase()
  const matches = (value: string) => value.toLocaleLowerCase().includes(term)
  const toggle = (key: string) => {
    if (modified && !window.confirm('Discard unsaved changes in the open editor?')) return
    setModified(false)
    if (active) router.refresh()
    setActive(active === key ? undefined : key)
  }
  const editor = (target: Editor, label: string, textSection?: TextSection) => {
    const key = [target.collection, target.id, textSection?.toLowerCase().replaceAll(' ', '-')].filter(Boolean).join('-')
    const open = active === key
    return {
      button: <button type="button" className="cms-pricing__edit" aria-expanded={open}
        aria-controls={open ? key : undefined} onClick={() => toggle(key)}>{open ? 'Close editor' : 'Edit'}<span className="cms-sr-only"> {label}</span></button>,
      panel: open ? <div id={key} className="cms-pricing__inline" role="region" aria-label={`Edit ${label}`}>
        {textSection && <p className="cms-pricing__scope">Publishing applies to all Pricing page text in this language.</p>}
        <PricingEditorContext.Provider value={{ setModified, textSection }}>
          <InlinePricingDocument key={key} editor={target} locale={locale} />
        </PricingEditorContext.Provider>
      </div> : null,
    }
  }
  const priceRows = (prices: Price[]) => prices.length ? <ul className="cms-pricing__rows">
    {prices.map(price => {
      const row = editor({ collection: 'pricing-items', id: price.id }, price.name)
      return <li key={price.id}>
        <div className="cms-pricing__row">
          <span>{price.name} {price._status === 'draft' && <small>Draft</small>}</span>
          <span className="cms-pricing__amount">{price.price || '—'}</span>
          {row.button}
        </div>
        {row.panel}
      </li>
    })}
  </ul> : <p className="cms-pricing__empty">No treatments in this section.</p>

  const textEditor = (name: TextSection) => {
    if (introID == null) return null
    const form = editor({ collection: 'website-text', id: introID }, name.toLowerCase(), name)
    return <section className="cms-pricing__card" aria-label={name}>
      <div className="cms-pricing__row"><h2>{name}</h2>{form.button}</div>
      {form.panel}
    </section>
  }
  const visibleGroups = groups.flatMap(group => {
    const headingMatches = matches(group.title)
    const prices = headingMatches ? group.prices : group.prices.filter(price => matches(price.name) || active === `pricing-items-${price.id}`)
    return headingMatches || prices.length > 0 || active === `pricing-categories-${group.id}` ? [{ ...group, prices }] : []
  })
  const visibleUnassigned = unassigned.filter(price => matches(price.name) || active === `pricing-items-${price.id}`)
  const warrantyHref = warrantyID == null ? getWebsiteTextListHref('warranty', adminRoute, 'en') : `${adminRoute}/collections/website-text/${warrantyID}?locale=en&contentPage=warranty`

  return <div className="gutter--left gutter--right cms-pricing">
    <h1>Pricing Page</h1>
    {textEditor('Page introduction') ?? <section className="cms-pricing__card">
      <h2>Page introduction</h2>
      <Link href={getWebsiteTextListHref('pricing', adminRoute, locale)}>Find the text record</Link>
    </section>}

    <section id="price-list" aria-labelledby="pricing-list-heading">
      <div className="cms-pricing__heading">
        <h2 id="pricing-list-heading">Treatment prices</h2>
        {canCreatePrice && <Link href={`${adminRoute}/collections/pricing-items/create${localeQuery}`}>Add treatment</Link>}
      </div>
      <div className="cms-pricing__search">
        <label htmlFor="pricing-treatment-search">Find a treatment or section</label>
        <input id="pricing-treatment-search" type="search" value={filter} onChange={event => setFilter(event.target.value)} />
      </div>
      {visibleGroups.map((group, index) => {
        const section = editor({ collection: 'pricing-categories', id: group.id }, group.title)
        return <details key={group.id} className="cms-pricing__card" open={index === 0 || Boolean(term) || undefined}>
          <summary>{group.title}</summary>
          <div className="cms-pricing__section-tools"><span>Section heading</span>{section.button}</div>
          {section.panel}
          {priceRows(group.prices)}
        </details>
      })}
      {visibleUnassigned.length > 0 && <details className="cms-pricing__card" open={Boolean(term) || undefined}>
        <summary>Unassigned treatments</summary>{priceRows(visibleUnassigned)}
      </details>}
      {!visibleGroups.length && !visibleUnassigned.length && <p role="status">No matching treatments or sections.</p>}
    </section>

    {textEditor('Price list notes')}
    {textEditor('Comparison and warranty links')}
    {textEditor('Final call to action')}
    {textEditor('Page metadata')}
    <div className="cms-pricing__links">
      {introID != null && <Link href={getWebsiteTextRecordHref('pricing', introID, adminRoute, locale)}>All Pricing page text</Link>}
      <Link href={`${adminRoute}/collections/pricing-comparison-sets${localeQuery}`}>Comparison tables</Link>
      <Link href={warrantyHref}>Warranty editor</Link>
      <Link href={`${adminRoute}/collections/pricing-categories${localeQuery}`}>Manage sections in table view</Link>
      <Link href={`${adminRoute}/collections/pricing-items${localeQuery}`}>Manage treatments in table view</Link>
    </div>
  </div>
}
