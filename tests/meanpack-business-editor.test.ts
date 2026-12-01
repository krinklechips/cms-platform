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
  assert.equal(tabs.admin?.components?.Field, '/components/MeanpackWebsiteTabs#MeanpackWebsiteTabs')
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

test('section entry restores a native tab without submitting or rewriting content, and preserves existing preferences', async () => {
  const { Window } = await import('happy-dom')
  const window = new Window({ url: 'https://meanpack.example.test/admin/collections/meanpack-websites/1?meanpackSection=crops&locale=kh' })
  const globals = { window, document: window.document, navigator: window.navigator, HTMLElement: window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true }
  const originals = new Map(Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]))
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { value, writable: true, configurable: true })
  const { createRoot } = await import('react-dom/client')
  const container = window.document.createElement('div')
  window.document.body.append(container)
  const root = createRoot(container as unknown as HTMLDivElement)
  let prefs: Record<string, unknown> = { fields: { untouched: { collapsed: true }, 'tabs-1': { tabIndex: 0, anotherSetting: true } }, other: 'keep' }
  let writes = 0
  const preferences = { getPreference: async () => prefs, setPreference: async (_key: string, value: Record<string, unknown>) => { prefs = value; writes++ } }
  let section: string | null = 'crops'
  const NativeTabs = ({ readOnly }: { readOnly?: boolean }) => React.createElement('p', null, `native tabs; readOnly=${readOnly}`)
  const Component = load('MeanpackWebsiteTabs', { TabsField: NativeTabs, usePreferences: () => preferences,
    useDocumentInfo: () => ({ preferencesKey: 'meanpack-document-1' }) }, { useSearchParams: () => new URLSearchParams(section ? { meanpackSection: section } : {}) })
  const props = { indexPath: '1', path: '', readOnly: true, field: { type: 'tabs', tabs: [] } }
  try {
    await act(async () => { root.render(React.createElement(Component, props)) })
    assert.equal(writes, 1)
    assert.deepEqual(prefs, { fields: { untouched: { collapsed: true }, 'tabs-1': { tabIndex: 4, anotherSetting: true } }, other: 'keep' })
    assert.match(container.textContent!, /native tabs; readOnly=true/)
    section = null
    await act(async () => { root.render(React.createElement(Component, props)) })
    assert.equal(writes, 1, 'opening the normal editor must not reset the chosen native tab')
    section = 'not-a-section'
    await act(async () => { root.render(React.createElement(Component, props)) })
    assert.equal(writes, 1)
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
