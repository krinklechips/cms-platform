import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire, registerHooks } from 'node:module'
import test from 'node:test'
import React, { act } from 'react'
import ts from 'typescript'

// Exercise the same prebundled public SDK context used by the real admin RootProvider.
// Importing a leaf ConfirmationModal with a standalone faceless ModalProvider hides context splits.
test('production confirmation cancels and leaves Khmer/Chinese editors inside Payload public RootProvider', async () => {
  const { Window } = await import('happy-dom')
  const window = new Window({ url: 'https://roomchang.serviettelab.com/admin/collections/services/7?locale=kh' })
  // HappyDOM has no layout engine; native focus-trap still needs visible button geometry.
  Object.defineProperty(window.HTMLElement.prototype, 'getClientRects', { configurable: true, value() {
    return [{ width: 100, height: 30, top: 0, left: 0, right: 100, bottom: 30, x: 0, y: 0 }]
  } })
  const calls: { url: string; method?: string }[] = []
  const globals = { window, document: window.document, HTMLElement: window.HTMLElement, Element: window.Element, Node: window.Node,
    Document: window.Document, MutationObserver: window.MutationObserver, ResizeObserver: window.ResizeObserver,
    getComputedStyle: window.getComputedStyle.bind(window), requestAnimationFrame: window.requestAnimationFrame.bind(window),
    cancelAnimationFrame: window.cancelAnimationFrame.bind(window), navigator: window.navigator, IS_REACT_ACT_ENVIRONMENT: true,
    fetch: async (url: string, init?: RequestInit) => {
      calls.push({ url: String(url), method: init?.method })
      return Response.json(String(url).includes('production-publishing')
        ? { previewRevision: 'saved-kh-revision', canPublish: true, productionPublished: false }
        : { user: null, permissions: {}, value: null })
    } }
  const original = new Map(Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]))
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { value, writable: true, configurable: true })
  const styles = registerHooks({ load(url, context, nextLoad) {
    return /\.(css|scss)(?:\?|$)/.test(url) ? { format: 'module', source: 'export {}', shortCircuit: true } : nextLoad(url, context)
  } })
  let root: ReturnType<typeof import('react-dom/client')['createRoot']> | undefined
  try {
    const ui = await import('@payloadcms/ui')
    const { createRoot } = await import('react-dom/client')
    const require = createRequire(import.meta.url)
    const { AppRouterContext } = require('next/dist/shared/lib/app-router-context.shared-runtime.js')
    const { SearchParamsContext, PathnameContext, PathParamsContext } = require('next/dist/shared/lib/hooks-client-context.shared-runtime.js')
    const router = { back() {}, forward() {}, refresh() {}, push() {}, replace() {}, prefetch() {} }
    const config = { admin: { user: 'users', autoRefresh: false, routes: { login: '/login', logout: '/logout', inactivity: '/logout-inactivity' }, theme: 'light' },
      collections: [], globals: [], routes: { admin: '/admin', api: '/api' }, serverURL: 'https://roomchang.serviettelab.com', cookiePrefix: 'payload',
      localization: { defaultLocale: 'en', locales: [{ code: 'en', label: 'English' }, { code: 'kh', label: 'Khmer' }, { code: 'cn', label: 'Chinese' }] } }
    const editorUI = { ...ui,
      useDocumentInfo: () => ({ id: 7, collectionSlug: 'services', hasPublishPermission: true, hasPublishedDoc: true,
        unpublishedVersionCount: 0, lastUpdateTime: 1, uploadStatus: 'idle', data: { name: 'Implants' }, docConfig: { admin: { useAsTitle: 'name' } } }),
      useFormModified: () => false, useFormProcessing: () => false }
    const source = new URL('../src/components/ProductionPublishButton.tsx', import.meta.url)
    const output = { exports: {} as { ProductionPublishButton: React.ComponentType } }
    const code = ts.transpileModule(readFileSync(source, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText
    const sourceRequire = createRequire(source)
    new Function('require', 'module', 'exports', code)((name: string) => name === '@payloadcms/ui' ? editorUI : sourceRequire(name), output, output.exports)
    const container = window.document.createElement('div'); window.document.body.append(container)
    root = createRoot(container as unknown as HTMLDivElement)
    for (const locale of ['kh', 'cn']) {
      const tree = React.createElement(AppRouterContext.Provider, { value: router },
        React.createElement(SearchParamsContext.Provider, { value: new URLSearchParams({ locale }) },
          React.createElement(PathnameContext.Provider, { value: '/admin/collections/services/7' },
            React.createElement(PathParamsContext.Provider, { value: {} },
              React.createElement(ui.RootProvider, { config, locale, dateFNSKey: 'en-US', fallbackLang: 'en', languageCode: 'en',
                languageOptions: {}, permissions: {}, serverFunction: async () => undefined, theme: 'light', translations: { general: { loading: 'Loading' }, authentication: { youAreInactive: 'You are inactive', stayLoggedIn: 'Stay logged in', logOut: 'Log out' } }, user: null } as unknown as React.ComponentProps<typeof ui.RootProvider>,
              React.createElement(output.exports.ProductionPublishButton))))))
      await act(async () => { root!.render(tree); await new Promise(resolve => setTimeout(resolve, 0)) })
      assert.ok(container.querySelector('[aria-label="Production publishing"]'), `${locale} editor mounts production controls`)
      const publish = container.querySelector('[aria-label="Production publishing"] button') as unknown as HTMLButtonElement
      assert.equal(publish.disabled, false)
      await act(async () => { publish.focus(); publish.click(); await new Promise(resolve => setTimeout(resolve, 0)) })
      const dialog = window.document.querySelector('dialog[open]')
      assert.ok(dialog, `${locale} opens the native public-barrel confirmation`)
      assert.match(dialog.textContent!, locale === 'kh' ? /Khmer/ : /Chinese/)
      assert.equal(calls.filter(call => call.method === 'POST').length, 0, 'Opening a confirmation never publishes')
      await act(async () => { (window.document.querySelector('#confirm-cancel') as unknown as HTMLButtonElement).click(); await new Promise(resolve => setTimeout(resolve, 0)) })
      assert.equal(window.document.querySelector('dialog[open]'), null, 'Native cancellation closes the confirmation')
      assert.equal(calls.filter(call => call.method === 'POST').length, 0, 'Cancelling a confirmation never publishes')
      await act(async () => { root!.render(null); await new Promise(resolve => setTimeout(resolve, 0)) })
      assert.equal(container.querySelector('[aria-label="Production publishing"]'), null, `${locale} editor unmounts without a modal context crash`)
    }
    assert.equal(calls.filter(call => call.method === 'POST').length, 0, 'Entering/leaving an editor never publishes')
  } finally {
    if (root) await act(async () => root!.unmount())
    styles.deregister()
    await window.happyDOM.close()
    for (const [key, descriptor] of original) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else Reflect.deleteProperty(globalThis, key) }
  }
})
