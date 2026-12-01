import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import test from 'node:test'
import React, { act } from 'react'
import ts from 'typescript'

test('Meanpack publish controls submit explicit language intent through the native form and respect permission/upload state', async () => {
  const { Window } = await import('happy-dom')
  const window = new Window()
  const globals = { window, document: window.document, HTMLElement: window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true,
    fetch: async (url: string) => Response.json({ id: 7, _status: url.includes('draft=true') ? 'draft' : 'published',
      copy: { homeTitle: { en: 'Published English', kh: 'Published Khmer', cn: url.includes('draft=true') ? 'Saved Chinese change' : 'Published Chinese' } } }) }
  const original = new Map(Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]))
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { value, writable: true, configurable: true })
  const { createRoot } = await import('react-dom/client')
  const container = window.document.createElement('div')
  window.document.body.append(container)
  const root = createRoot(container as unknown as HTMLDivElement)
  const source = new URL('../src/components/PublishWebsiteButton.tsx', import.meta.url)
  const require = createRequire(source)
  const calls: { action: string; overrides: Record<string, unknown> }[] = []
  let permission = true
  let uploading = false
  let modified = true
  let unpublished = 1
  const state = () => ({ id: 7, collectionSlug: 'meanpack-websites', hasPublishPermission: permission,
    hasPublishedDoc: true, unpublishedVersionCount: unpublished, uploadStatus: uploading ? 'uploading' : 'uploaded',
    setHasPublishedDoc: () => {}, setMostRecentVersionIsAutosaved: () => {}, setUnpublishedVersionCount: (count: number) => { unpublished = count } })
  const Button = ({ children, onClick, disabled }: { children: React.ReactNode; onClick?: () => void; disabled?: boolean }) => React.createElement('button', { onClick, disabled }, children)
  function FormSubmit({ children, SubMenuPopupContent, ...props }: Record<string, unknown>) {
    return React.createElement(React.Fragment, null, React.createElement(Button, props as never, children as React.ReactNode),
      typeof SubMenuPopupContent === 'function' ? React.createElement(SubMenuPopupContent as React.ComponentType<{ close: () => void }>, { close: () => {} }) : null)
  }
  const ui = { FormSubmit, PopupList: { Button, ButtonGroup: ({ children }: { children: React.ReactNode }) => React.createElement('div', null, children) },
    PublishButton: () => React.createElement('button', null, 'Publish website'), useDocumentInfo: state,
    useConfig: () => ({ config: { routes: { api: '/api' } } }), useLocale: () => ({ code: 'kh', label: 'Khmer' }),
    useFormModified: () => modified, useFormProcessing: () => false,
    useForm: () => ({ submit: async (input: typeof calls[number]) => { calls.push(input); modified = false; return true } }) }
  const output = { exports: {} as { PublishWebsiteButton: React.ComponentType } }
  const code = ts.transpileModule(readFileSync(source, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText
  new Function('require', 'module', 'exports', code)((id: string) => id === '@payloadcms/ui' ? ui : require(id), output, output.exports)
  const render = async () => act(async () => root.render(React.createElement(output.exports.PublishWebsiteButton)))
  try {
    await render()
    const button = (text: RegExp) => [...container.querySelectorAll('button')].find(item => text.test(item.textContent ?? ''))
    assert.ok(button(/Publish Khmer/))
    await act(async () => button(/Publish Khmer/)!.click())
    let url = new URL(calls[0].action, 'https://cms.example.test')
    assert.equal(url.pathname, '/api/meanpack-websites/7')
    assert.equal(url.searchParams.get('publishSpecificLocale'), 'kh')
    assert.equal(url.searchParams.has('publishAllLocales'), false)
    assert.deepEqual(calls[0].overrides, { _status: 'published' })
    await render()
    assert.equal(unpublished, 1, 'a saved Chinese draft remains after publishing only Khmer')
    assert.equal(button(/Publish Khmer/)!.disabled, false)
    assert.match(container.textContent!, /saved.*English.*Khmer.*Chinese|English.*Khmer.*Chinese.*saved/i)
    await act(async () => button(/Publish all languages/)!.click())
    url = new URL(calls[1].action, 'https://cms.example.test')
    assert.equal(url.searchParams.get('publishAllLocales'), 'true')
    assert.equal(url.searchParams.has('publishSpecificLocale'), false)
    uploading = true; await render()
    assert.ok(button(/Publish Khmer/)!.disabled)
    modified = false; uploading = false; unpublished = 0; await render()
    assert.ok(button(/Publish Khmer/)!.disabled)
    permission = false; await render()
    assert.equal(container.querySelectorAll('button').length, 0)
  } finally {
    await act(async () => root.unmount()); await window.happyDOM.close()
    for (const [key, descriptor] of original) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else Reflect.deleteProperty(globalThis, key) }
  }
})
