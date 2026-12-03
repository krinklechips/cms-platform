import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import test from 'node:test'
import React, { act } from 'react'
import ts from 'typescript'

type TestButtonProps = { children?: React.ReactNode; onClick?: () => void; disabled?: boolean; id?: string; url?: string; newTab?: boolean; extraButtonProps?: Record<string, unknown>; SubMenuPopupContent?: React.ComponentType<{ close: () => void }> }

test('native production confirmation captures sandbox revision and rejects changed document/language contexts', async () => {
  const source = new URL('../src/components/ProductionPublishButton.tsx', import.meta.url)
  const { Window } = await import('happy-dom')
  const window = new Window({ url: 'https://roomchang.serviettelab.com/admin/collections/services/7' })
  let modified = false; let permission = true; let processing = false; let uploading = false; let id = 7; let locale = 'kh'; let lastUpdateTime = 1; let unpublishedVersionCount = 0; let cannotPublishReason: string | undefined
  let revision = 'reviewed-sandbox-revision'; let productionRevision: string | null = null; let responseStatus = 200
  let statusResponse: Response | undefined
  let postWait: Promise<void> | undefined
  let humanLabel: string | undefined = 'Implant service'
  const calls: { url: string; init?: RequestInit }[] = []
  const globals = { window, document: window.document, HTMLElement: window.HTMLElement, Element: window.Element, Node: window.Node,
    Document: window.Document, MutationObserver: window.MutationObserver, getComputedStyle: window.getComputedStyle.bind(window), IS_REACT_ACT_ENVIRONMENT: true,
    fetch: async (url: string, init?: RequestInit) => {
      calls.push({ url, init })
      if (init?.method !== 'POST' && statusResponse) return statusResponse
      if (init?.method === 'POST') {
        await postWait
        if (responseStatus !== 200) return Response.json({ errors: [{ message: 'Sandbox changed since it was reviewed. Review the latest sandbox and retry.' }] }, { status: responseStatus })
        const body = JSON.parse(String(init.body)); productionRevision = body.action === 'publish' ? body.expectedRevision : null
      }
      return Response.json({ locale, previewRevision: revision, canPublish: !cannotPublishReason, cannotPublishReason, productionPublished: productionRevision !== null,
        productionRevision, previewUrl: 'https://roomchang-sandbox.vercel.app/kh/services/implants' })
    } }
  const original = new Map(Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]))
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { value, writable: true, configurable: true })
  const { createRoot } = await import('react-dom/client')
  const container = window.document.createElement('div'); window.document.body.append(container)
  const root = createRoot(container as unknown as HTMLDivElement)
  const require = createRequire(source)
  const modal = require('@faceless-ui/modal')
  const Button = ({ children, onClick, disabled, SubMenuPopupContent, url, newTab, extraButtonProps, id }: TestButtonProps) => {
    const [open, setOpen] = React.useState(false)
    return React.createElement(React.Fragment, null,
      url ? React.createElement('a', { href: url, target: newTab ? '_blank' : undefined }, children) : React.createElement('button', { id, onClick, disabled, ...extraButtonProps }, children),
      SubMenuPopupContent && React.createElement('button', { 'aria-label': 'Production options', onClick: () => setOpen(!open) }, '⌄'),
      open && SubMenuPopupContent && React.createElement(SubMenuPopupContent, { close: () => setOpen(false) }))
  }
  const nativeConfirmation = { exports: {} as { ConfirmationModal: React.ComponentType<Record<string, unknown>> } }
  const nativePath = new URL('../node_modules/@payloadcms/ui/dist/elements/ConfirmationModal/index.js', import.meta.url)
  const nativeRequire = createRequire(nativePath)
  const nativeCode = ts.transpileModule(readFileSync(nativePath, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop: true } }).outputText
  const TestModal = (props: Record<string, unknown>) => React.createElement(modal.Modal, { ...props,
    // HappyDOM has no layout boxes; retain the real focus trap with its documented non-layout visibility check.
    focusTrapOptions: { tabbableOptions: { displayCheck: 'none' }, delayInitialFocus: false } })
  new Function('require', 'module', 'exports', nativeCode)((name: string) => {
    if (name.endsWith('.scss')) return {}
    if (name === '@faceless-ui/modal') return { ...modal, Modal: TestModal }
    if (name === '../Button/index.js') return { Button }
    if (name === '../Drawer/index.js') return { drawerZBase: 100, useDrawerDepth: () => 0 }
    if (name === '../../providers/Translation/index.js') return { useTranslation: () => ({ t: (key: string) => key === 'general:cancel' ? 'Cancel' : 'Confirm' }) }
    return nativeRequire(name)
  }, nativeConfirmation, nativeConfirmation.exports)
  const ui = { Button, ConfirmationModal: nativeConfirmation.exports.ConfirmationModal, useModal: modal.useModal,
    PopupList: { ButtonGroup: ({ children }: { children: React.ReactNode }) => React.createElement('div', { role: 'menu' }, children),
      Button: ({ children, onClick, disabled }: TestButtonProps) => React.createElement('button', { onClick, disabled }, children) },
    useDocumentInfo: () => ({ id, collectionSlug: 'services', hasPublishPermission: permission, hasPublishedDoc: true, unpublishedVersionCount,
      lastUpdateTime, uploadStatus: uploading ? 'uploading' : 'idle', data: { name: humanLabel }, docConfig: { admin: { useAsTitle: 'name' } } }),
    useConfig: () => ({ config: { routes: { api: '/api' } } }), useLocale: () => ({ code: locale }), useFormModified: () => modified, useFormProcessing: () => processing }
  const output = { exports: {} as { ProductionPublishButton: React.ComponentType } }
  const code = ts.transpileModule(readFileSync(source, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText
  new Function('require', 'module', 'exports', code)((name: string) => name === '@payloadcms/ui' ? ui : name === '@faceless-ui/modal' ? modal : require(name), output, output.exports)
  const render = async () => act(async () => {
    root.render(React.createElement(modal.ModalProvider, { transTime: 0, generateCSS: false }, React.createElement(modal.ModalContainer), React.createElement(output.exports.ProductionPublishButton)))
    await new Promise(resolve => setTimeout(resolve, 0))
  })
  const button = (text = 'Publish to production') => [...window.document.querySelectorAll('button')].find(item => item.textContent === text)!
  const posts = () => calls.filter(call => call.init?.method === 'POST')
  const dialog = () => window.document.querySelector('dialog[open]')
  const clickMain = () => act(async () => { button().focus(); button().click(); await new Promise(resolve => setTimeout(resolve, 0)) })
  try {
    statusResponse = new Response('<html>CMS temporarily unavailable</html>', { headers: { 'Content-Type': 'text/html' } })
    await render()
    assert.equal(button().disabled, true)
    assert.equal(container.querySelector('[role="status"]')?.textContent, 'Unavailable')
    assert.match(container.querySelector('[role="alert"]')?.textContent ?? '', /Could not check production status/)
    statusResponse = undefined
    await act(async () => { button('Retry status').click(); await new Promise(resolve => setTimeout(resolve, 0)) })
    assert.equal(container.querySelector('[role="alert"]'), null)
    assert.equal(posts().length, 0)
    await render(); assert.equal(button().disabled, false)
    assert.equal(container.querySelectorAll('details, small').length, 0)
    await clickMain()
    assert.equal(posts().length, 0, 'Opening confirmation must never publish')
    assert.ok(dialog()); assert.equal(dialog()!.getAttribute('aria-modal'), 'true')
    for (const text of [/Publish to production\?/, /Implant service/, /Khmer/, /saved sandbox/i, /shared images.*all languages/i]) assert.match(dialog()!.textContent!, text)
    assert.doesNotMatch(dialog()!.textContent!, /#7/, 'The confirmation uses the human document title without technical IDs')
    assert.equal(window.document.activeElement?.id, 'confirm-cancel', 'Native focus trap starts at the safe cancel action')
    await act(async () => { button('Cancel').click(); await new Promise(resolve => setTimeout(resolve, 0)) })
    // Focus-trap schedules returnFocus after React commits the modal's unmount.
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
    assert.equal(posts().length, 0); assert.equal(Boolean(dialog()), false)
    assert.equal(window.document.activeElement?.textContent, 'Publish to production', 'Cancel restores focus to the production trigger')

    await clickMain(); revision = 'newer-sandbox-revision'; responseStatus = 409
    lastUpdateTime++; await render() // Refresh the loaded status while the confirmation remains open.
    await act(async () => { [...window.document.querySelectorAll('button')].find(item => item.id === 'confirm-action')!.click(); await new Promise(resolve => setTimeout(resolve, 0)) })
    assert.equal(posts().length, 1)
    assert.match(posts()[0].url, /production-publishing\/services\/7\?locale=kh/)
    assert.deepEqual(JSON.parse(String(posts()[0].init?.body)), { action: 'publish', expectedRevision: 'reviewed-sandbox-revision' })
    assert.match(container.querySelector('[role="alert"]')!.textContent!, /Sandbox changed/); assert.equal(Boolean(dialog()), false)

    responseStatus = 200; lastUpdateTime++; await render(); await clickMain()
    modified = true; await render()
    assert.equal(Boolean(dialog()), false, 'Unsaved changes invalidate an open confirmation'); assert.equal(posts().length, 1)
    modified = false; lastUpdateTime++; await render(); await clickMain()
    processing = true; await render()
    assert.equal(Boolean(dialog()), false, 'A native save in progress invalidates an open confirmation'); assert.equal(posts().length, 1)
    processing = false; lastUpdateTime++; await render(); await clickMain()
    uploading = true; await render()
    assert.equal(Boolean(dialog()), false, 'An upload invalidates an open confirmation'); assert.equal(posts().length, 1)
    uploading = false; lastUpdateTime++; await render(); await clickMain()
    permission = false; await render()
    assert.equal(Boolean(dialog()), false, 'Losing publisher permission invalidates an open confirmation'); assert.equal(posts().length, 1)
    permission = true; lastUpdateTime++; await render(); await clickMain(); locale = 'cn'; await render()
    assert.equal(Boolean(dialog()), false, 'A language change closes and resets the previous confirmation'); assert.equal(posts().length, 1)
    await clickMain(); id = 8; await render()
    assert.equal(Boolean(dialog()), false, 'A document change closes and resets the previous confirmation'); assert.equal(posts().length, 1)
    humanLabel = undefined; await render()
    await clickMain()
    assert.match(dialog()!.textContent!, /Chinese/); assert.match(dialog()!.textContent!, /this document/)
    assert.doesNotMatch(dialog()!.textContent!, /#8|services #/, 'A missing human title must not expose an internal ID or collection slug')
    let finishPublish!: () => void
    postWait = new Promise(resolve => { finishPublish = resolve })
    await act(async () => {
      const confirm = [...window.document.querySelectorAll('button')].find(item => item.id === 'confirm-action')!
      confirm.click()
      await new Promise(resolve => setTimeout(resolve, 0))
    })
    assert.equal(posts().length, 2)
    assert.equal(container.querySelector('[role="status"]')?.textContent, 'Publishing to production…')
    assert.ok(container.querySelector('.cms-publish-spinner'))
    const confirmingButton = dialog()?.querySelector('#confirm-action')
    assert.equal(confirmingButton?.textContent, 'Publishing to production…')
    assert.ok(confirmingButton?.closest('.cms-production-confirmation--publishing'))
    await act(async () => (confirmingButton as unknown as HTMLButtonElement).click())
    assert.equal(posts().length, 2, 'Confirming twice must not submit another production request')
    await act(async () => finishPublish())
    assert.equal(container.querySelector('[role="status"]')?.textContent, 'Published to production')
    assert.equal(container.querySelector('.cms-publish-spinner'), null)
    assert.match(posts()[1].url, /production-publishing\/services\/8\?locale=cn/)
    assert.deepEqual(JSON.parse(String(posts()[1].init?.body)), { action: 'publish', expectedRevision: 'newer-sandbox-revision' })
    assert.equal(button().disabled, true, 'Already released sandbox revisions remain disabled')
    await act(async () => [...container.querySelectorAll('button')].find(item => item.getAttribute('aria-label') === 'Production options')!.click())
    assert.equal(container.querySelectorAll('a').length, 0, 'Remove the published-preview menu item entirely')
    assert.ok(button('Unpublish from production'))
    const status = () => container.querySelector('[role="status"]')?.textContent
    modified = true; await render()
    assert.equal(status(), 'Unsaved changes')
    assert.equal(button().disabled, true)
    modified = false; unpublishedVersionCount = 1; await render()
    assert.equal(status(), 'Draft saved')
    assert.equal(button().disabled, true)
    unpublishedVersionCount = 0; lastUpdateTime++; await render()
    assert.equal(status(), 'Published to production')
    revision = 'new-sandbox-revision'; lastUpdateTime++; await render()
    assert.equal(status(), 'Earlier version published')
    assert.equal(button().disabled, false)
    cannotPublishReason = 'Switch to English to publish or remove this shared website record.'
    lastUpdateTime++; await render()
    assert.equal(button().disabled, true)
    assert.match(container.querySelector('.cms-sr-only')?.textContent ?? '', /English/)
    assert.equal(button('Unpublish from production').disabled, true, 'Shared non-English records cannot be removed through the menu')
    const beforeDeniedClick = posts().length
    await act(async () => button('Unpublish from production').click())
    assert.equal(posts().length, beforeDeniedClick)
    cannotPublishReason = undefined; lastUpdateTime++; await render()
    processing = true; await render(); assert.equal(button().disabled, true)
    processing = false; permission = false; await render(); assert.equal(container.querySelectorAll('button').length, 0)
    permission = true; window.happyDOM.setURL('https://meanpack.serviettelab.com/admin/collections/services/8'); await render()
    assert.equal(container.querySelectorAll('button').length, 0)
  } finally {
    await act(async () => root.unmount()); await window.happyDOM.close()
    for (const [key, descriptor] of original) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else Reflect.deleteProperty(globalThis, key) }
  }
})
