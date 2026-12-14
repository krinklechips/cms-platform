import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import test from 'node:test'
import React, { act } from 'react'
import ts from 'typescript'
import { MeanpackWebsites } from '../src/collections/MeanpackWebsites'
import { MEANPACK_SECTIONS } from '../src/lib/meanpack-workspace'
import baseline from './fixtures/meanpack-storage-contract.json'

test('business tabs preserve every existing stored path, localization rule and database constraint', () => {
  const contracts: Record<string, unknown>[] = []
  function scan(fields: typeof MeanpackWebsites.fields, prefix = '') {
    for (const field of fields) {
      if (field.type === 'ui') continue
      if (field.type === 'tabs') for (const tab of field.tabs) scan(tab.fields, prefix)
      else if ('name' in field) {
        const path = prefix + field.name
        const metadata = Object.fromEntries(['type', 'localized', 'required', 'unique', 'index', 'dbName', 'relationTo', 'minRows', 'maxRows', 'options', 'hasMany', 'defaultValue']
          .filter(k => (field as unknown as Record<string, unknown>)[k] !== undefined).map(k => [k, (field as unknown as Record<string, unknown>)[k]]))
        contracts.push({ path, ...metadata })
        if ('fields' in field) scan(field.fields, path + '.')
      } else if ('fields' in field) scan(field.fields, prefix)
    }
  }
  scan(MeanpackWebsites.fields)
  assert.deepEqual(contracts.sort((a, b) => String(a.path).localeCompare(String(b.path))), baseline)
  const tabs = MeanpackWebsites.fields.find(field => field.type === 'tabs')
  assert.ok(tabs?.type === 'tabs')
  for (const section of MEANPACK_SECTIONS) {
    assert.equal(tabs.tabs[section.tabIndex].label, section.label)
    assert.ok(tabs.tabs[section.tabIndex].description, section.key)
  }
  const heading = MeanpackWebsites.fields.find(field => field.type === 'ui')
  assert.equal(heading?.admin?.components?.Field, '/components/MeanpackSectionEntry#MeanpackSectionEntry')
})

function load(name: string, ui: Record<string, unknown>, navigation: Record<string, unknown> = {}) {
  const source = new URL(`../src/components/${name}.tsx`, import.meta.url)
  const require = createRequire(source)
  const compiledModule = { exports: {} as Record<string, React.ComponentType<Record<string, unknown>>> }
  const code = ts.transpileModule(readFileSync(source, 'utf8'), { compilerOptions: {
    module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
  } }).outputText
  new Function('require', 'module', 'exports', code)((id: string) => id === '@payloadcms/ui' ? ui : id === 'next/navigation' ? navigation : require(id), compiledModule, compiledModule.exports)
  return compiledModule.exports[name]
}

test('section entry activates the native tab once, preserves unsaved text and handles delayed field mounting', async () => {
  const { Window } = await import('happy-dom')
  const window = new Window()
  const globals = { window, document: window.document, HTMLElement: window.HTMLElement, HTMLButtonElement: window.HTMLButtonElement, MutationObserver: window.MutationObserver, IS_REACT_ACT_ENVIRONMENT: true }
  const originals = new Map(Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]))
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { value, writable: true, configurable: true })
  const { createRoot } = await import('react-dom/client')
  const container = window.document.createElement('div'); container.className = 'collection-edit'
  const mount = window.document.createElement('div'); container.append(mount); window.document.body.append(container)
  const root = createRoot(mount as unknown as HTMLDivElement)
  let section: string | null = 'crops'
  let page: string | null = null
  let url = 'https://meanpack-preview.example.test/api/preview?secret=fixture&redirect=%2Fkh'
  const setURL = (value: string) => { url = value }
  let clicked = -1
  let clicks = 0
  const Component = load('MeanpackSectionEntry', {
    useDocumentInfo: () => ({ collectionSlug: 'meanpack-websites', id: 1 }),
    useLivePreviewContext: () => ({ url, setURL }),
  }, { useSearchParams: () => {
    const search = new URLSearchParams()
    if (section) search.set('meanpackSection', section)
    if (page) search.set('meanpackPage', page)
    return search
  } })
  try {
    await act(async () => { root.render(React.createElement(Component)) })
    const field = window.document.createElement('textarea'); field.value = 'Unsaved Khmer crop description'; container.append(field)
    const tabs = window.document.createElement('div'); tabs.className = 'tabs-field meanpack-business-tabs'
    const wrap = window.document.createElement('div'); wrap.className = 'tabs-field__tabs-wrap'; tabs.append(wrap)
    const bar = window.document.createElement('div'); bar.className = 'tabs-field__tabs'; wrap.append(bar)
    for (let i = 0; i < 7; i++) {
      const button = window.document.createElement('button'); button.type = 'button'; button.textContent = String(i)
      button.addEventListener('click', () => { clicked = i; clicks++ }); bar.append(button)
    }
    await act(async () => { container.append(tabs); await new Promise(resolve => setTimeout(resolve, 20)) })
    assert.equal(clicked, 4)
    assert.equal(clicks, 1)
    assert.equal(field.value, 'Unsaved Khmer crop description')
    await act(async () => { root.render(React.createElement(Component)) })
    assert.equal(clicks, 1, 'ordinary form updates must not reselect the entry tab')
    section = 'quality'
    await act(async () => { root.render(React.createElement(Component)) })
    assert.equal(clicked, 6)
    section = 'not-a-section'
    await act(async () => { root.render(React.createElement(Component)) })
    assert.equal(clicks, 2)

    page = 'products'
    section = 'quality' // An old URL cannot select a tab hidden on Products.
    await act(async () => { root.render(React.createElement(Component)) })
    assert.equal(clicked, 0)
    assert.equal(mount.querySelector('h2')?.textContent, 'Products')
    assert.deepEqual(mount.querySelector('[data-meanpack-page]')?.getAttribute('data-meanpack-tabs')?.split(' ').sort(), ['1', '5'])
    assert.equal(new URL(url).searchParams.get('redirect'), '/kh/products')
    assert.equal(field.value, 'Unsaved Khmer crop description')

    page = 'facility'
    section = null
    await act(async () => { root.render(React.createElement(Component)) })
    assert.equal(new URL(url).searchParams.get('redirect'), '/kh/facility')
    assert.equal(new URL(url).searchParams.get('secret'), 'fixture')
    assert.equal(field.value, 'Unsaved Khmer crop description')
  } finally {
    await act(async () => root.unmount()); await window.happyDOM.close()
    for (const [key, descriptor] of originals) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else Reflect.deleteProperty(globalThis, key) }
  }
})

test('row labels use the active-language crop name or title, with safe identifier and ordinal fallbacks', async () => {
  const { renderToStaticMarkup } = await import('react-dom/server')
  let value = { data: { name: 'មៀន' }, rowNumber: 0 } as { data: Record<string, unknown>; rowNumber: number }
  const Row = load('MeanpackRowLabel', { useRowLabel: () => value })
  const html = () => renderToStaticMarkup(React.createElement(Row))
  assert.match(html(), /មៀន/)
  value = { data: { title: 'Quality check' }, rowNumber: 0 }; assert.match(html(), /Quality check/)
  value = { data: { slug: 'receive' }, rowNumber: 0 }; assert.match(html(), /receive/)
  value = { data: {}, rowNumber: 2 }; assert.match(html(), /Item 3/)
})
