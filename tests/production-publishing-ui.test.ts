import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import test from 'node:test'
import React, { act } from 'react'
import ts from 'typescript'

type TestButtonProps = { children?: React.ReactNode; onClick?: () => void; disabled?: boolean; url?: string; newTab?: boolean; extraButtonProps?: Record<string, unknown>; SubMenuPopupContent?: React.ComponentType<{ close: () => void }> }

test('production button releases the reviewed server revision only on clean permitted Roomchang forms', async () => {
  const source = new URL('../src/components/ProductionPublishButton.tsx', import.meta.url)
  assert.ok(existsSync(source), 'Production control must exist')
  const { Window } = await import('happy-dom')
  const window = new Window({ url: 'https://roomchang.serviettelab.com/admin/collections/services/7' })
  let modified = false; let permission = true; let processing = false; const published = true
  const calls: { url: string; init?: RequestInit }[] = []
  const globals = { window, document: window.document, HTMLElement: window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true,
    fetch: async (url: string, init?: RequestInit) => { calls.push({ url, init }); return Response.json({ locale: 'kh', previewRevision: 'reviewed-revision',
      canPublish: published, productionPublished: init?.method === 'POST', productionRevision: init?.method === 'POST' ? 'reviewed-revision' : null, previewUrl: 'https://roomchang-sandbox.vercel.app/kh/services/implants' }) } }
  const original = new Map(Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]))
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { value, writable: true, configurable: true })
  const { createRoot } = await import('react-dom/client')
  const container = window.document.createElement('div'); window.document.body.append(container)
  const root = createRoot(container as unknown as HTMLDivElement)
  const Button = ({ children, onClick, disabled, SubMenuPopupContent, url, newTab, extraButtonProps }: TestButtonProps) => {
    const [open, setOpen] = React.useState(false)
    return React.createElement(React.Fragment, null,
      url ? React.createElement('a', { href: url, target: newTab ? '_blank' : undefined }, children) : React.createElement('button', { onClick, disabled, ...extraButtonProps }, children),
      SubMenuPopupContent && React.createElement('button', { 'aria-label': 'Production options', onClick: () => setOpen(!open) }, '⌄'),
      open && SubMenuPopupContent && React.createElement(SubMenuPopupContent, { close: () => setOpen(false) }))
  }
  const ui = { Button, PopupList: { ButtonGroup: ({ children }: { children: React.ReactNode }) => React.createElement('div', { role: 'menu' }, children),
    Button: ({ children, onClick, disabled }: TestButtonProps) => React.createElement('button', { onClick, disabled }, children) },
    useDocumentInfo: () => ({ id: 7, collectionSlug: 'services', hasPublishPermission: permission, hasPublishedDoc: published, unpublishedVersionCount: 0 }),
    useConfig: () => ({ config: { routes: { api: '/api' } } }), useLocale: () => ({ code: 'kh' }), useFormModified: () => modified, useFormProcessing: () => processing }
  const require = createRequire(source)
  const output = { exports: {} as { ProductionPublishButton: React.ComponentType } }
  const code = ts.transpileModule(readFileSync(source, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText
  new Function('require', 'module', 'exports', code)((id: string) => id === '@payloadcms/ui' ? ui : require(id), output, output.exports)
  const render = async () => act(async () => { root.render(React.createElement(output.exports.ProductionPublishButton)); await new Promise(resolve => setTimeout(resolve, 0)) })
  const button = () => [...container.querySelectorAll('button')].find(item => item.textContent === 'Publish to production')!
  try {
    await render(); assert.ok(button()); assert.equal(button().disabled, false)
    assert.equal(container.querySelector('a'), null, 'The published-preview link belongs in the production dropdown')
    assert.equal(container.querySelector('details'), null, 'No second removal action row')
    assert.equal(container.querySelector('small'), null, 'No explanatory toolbar paragraph')
    await act(async () => button().click())
    const posted = calls.find(call => call.init?.method === 'POST')!
    assert.match(posted.url, /production-publishing\/services\/7\?locale=kh/)
    assert.deepEqual(JSON.parse(String(posted.init?.body)), { action: 'publish', expectedRevision: 'reviewed-revision' })
    assert.equal(button().disabled, true, 'Already released preview revisions cannot be promoted redundantly')
    assert.match(container.textContent!, /already live|already.*production|Preview.*live/i)
    await act(async () => [...container.querySelectorAll('button')].find(item => item.getAttribute('aria-label') === 'Production options')!.click())
    assert.equal(container.querySelector('a')?.href, 'https://roomchang-sandbox.vercel.app/kh/services/implants')
    assert.ok([...container.querySelectorAll('button')].find(item => item.textContent === 'Unpublish from production'), 'Removal remains accessible when the main promote action is disabled')
    modified = true; await render(); assert.equal(button().disabled, true)
    modified = false; processing = true; await render(); assert.equal(button().disabled, true)
    processing = false; permission = false; await render(); assert.equal(container.querySelectorAll('button').length, 0)
    permission = true; window.happyDOM.setURL('https://meanpack.serviettelab.com/admin/collections/services/7'); await render()
    assert.equal(container.querySelectorAll('button').length, 0)
  } finally {
    await act(async () => root.unmount()); await window.happyDOM.close()
    for (const [key, descriptor] of original) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else Reflect.deleteProperty(globalThis, key) }
  }
})
