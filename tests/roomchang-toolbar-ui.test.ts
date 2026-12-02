import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import test from 'node:test'
import React, { act } from 'react'
import ts from 'typescript'
import { withDrafts } from '../src/lib/with-drafts'

type TestButtonProps = { children?: React.ReactNode; onClick?: () => void; disabled?: boolean; url?: string; newTab?: boolean; extraButtonProps?: Record<string, unknown>; SubMenuPopupContent?: React.ComponentType<{ close: () => void }> }

test('native document slots own four main actions without a separate Roomchang preview/production row', async () => {
  const wrapped = withDrafts({ slug: 'pages', fields: [{ name: 'title', type: 'text', localized: true }] })
  assert.equal(wrapped.admin?.components?.edit?.SaveDraftButton, '/components/RoomchangSaveDraftButton#RoomchangSaveDraftButton')
  const { Window } = await import('happy-dom')
  const window = new Window({ url: 'https://roomchang.serviettelab.com/admin/collections/pages/7' })
  const globals = { window, document: window.document, HTMLElement: window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true }
  const original = new Map(Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]))
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { value, writable: true, configurable: true })
  const { createRoot } = await import('react-dom/client')
  const container = window.document.createElement('div'); window.document.body.append(container)
  const root = createRoot(container as unknown as HTMLDivElement)
  let panelOpen = false; let modified = true; let permission = true
  let reportSandboxStatus: ((status: 'publishing' | 'published' | 'failed') => void) | undefined
  const preview = { isLivePreviewEnabled: true, isLivePreviewing: false, previewWindowType: 'iframe', url: 'https://preview.example.test/api/preview?secret=fixture&redirect=%2Fkh%2Fabout',
    setIsLivePreviewing: (value: boolean) => { panelOpen = value; preview.isLivePreviewing = value }, setPreviewWindowType: () => {} }
  const NativeButton = ({ children, onClick, disabled, SubMenuPopupContent, url, newTab, extraButtonProps }: TestButtonProps) => {
    const [open, setOpen] = React.useState(false)
    return React.createElement(React.Fragment, null,
      url ? React.createElement('a', { href: url, target: newTab ? '_blank' : undefined }, children)
        : React.createElement('button', { onClick, disabled, ...extraButtonProps }, children),
      SubMenuPopupContent && React.createElement('button', { 'aria-label': 'More options', onClick: () => setOpen(!open) }, '⌄'),
      open && SubMenuPopupContent && React.createElement(SubMenuPopupContent, { close: () => setOpen(false) }))
  }
  const ui = { Button: NativeButton, SaveDraftButton: () => React.createElement('button', null, 'Save Draft'),
    PublishButton: ({ localeLabel, label, onPublishStatusChange }: { localeLabel?: string; label?: string; onPublishStatusChange?: typeof reportSandboxStatus }) =>
      permission ? React.createElement('button', {
        'data-locale-label': localeLabel,
        onClick: () => { reportSandboxStatus = onPublishStatusChange; onPublishStatusChange?.('publishing') },
      }, localeLabel || label) : null,
    PopupList: { ButtonGroup: ({ children }: { children: React.ReactNode }) => React.createElement('div', { role: 'menu' }, children) },
    MinimizeMaximizeIcon: () => null, ExternalLinkIcon: () => null,
    useDocumentInfo: () => ({ id: 7, collectionSlug: 'pages', hasPublishPermission: permission, hasPublishedDoc: true, unpublishedVersionCount: 0 }),
    useDocumentDrawerContext: () => ({}), useWindowInfo: () => ({ breakpoints: { m: true } }), useLivePreviewContext: () => preview,
    useFormModified: () => modified, useFormProcessing: () => false, useLocale: () => ({ code: 'kh' }) }
  const cache = new Map<string, Record<string, unknown>>()
  function load(file: string): Record<string, unknown> {
    const path = new URL(file, import.meta.url)
    if (cache.has(path.href)) return cache.get(path.href)!
    const require = createRequire(path)
    const output = { exports: {} as Record<string, unknown> }; cache.set(path.href, output.exports)
    const code = ts.transpileModule(readFileSync(path, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText
    new Function('require', 'module', 'exports', code)((id: string) => {
      if (id === '@payloadcms/ui') return ui
      if (id === './ProductionPublishButton') return { ProductionPublishButton: () => permission ? React.createElement('button', null, 'Publish to production') : null }
      if (id === './TranslationStatus') return { TranslationStatus: () => React.createElement('span', null, 'Khmer: 1 empty translation field') }
      if (id.startsWith('.') && (id.includes('Roomchang') || id.includes('roomchang-workspace'))) {
        const target = new URL(id + (id.includes('workspace') ? '.ts' : '.tsx'), path)
        return load(target.href)
      }
      return require(id)
    }, output, output.exports)
    return output.exports
  }
  try {
    const { RoomchangSaveDraftButton } = load('../src/components/RoomchangSaveDraftButton.tsx') as { RoomchangSaveDraftButton: React.ComponentType }
    const { PreviewPublishButton } = load('../src/components/PreviewPublishButton.tsx') as { PreviewPublishButton: React.ComponentType }
    const render = () => act(async () => root.render(React.createElement('div', null, React.createElement(RoomchangSaveDraftButton), React.createElement(PreviewPublishButton))))
    await render()
    assert.deepEqual([...container.querySelectorAll('button')].map(button => button.textContent).filter(text => text !== '⌄'), ['Save Draft', 'Preview', 'Publish to sandbox', 'Publish to production'])
    assert.equal(container.querySelector('a'), null, 'New-tab links belong in dropdowns, not the main row')
    const previewButton = [...container.querySelectorAll('button')].find(button => button.textContent === 'Preview')!
    assert.equal(previewButton.getAttribute('aria-expanded'), 'false')
    await act(async () => previewButton.click()); await render()
    assert.equal(panelOpen, true, 'Dirty forms may toggle the existing iframe without saving or submitting')
    assert.equal(previewButton.getAttribute('aria-expanded'), 'true')
    assert.equal(previewButton.textContent, 'Preview')
    await act(async () => [...container.querySelectorAll('button')].find(item => item.getAttribute('aria-label') === 'More options')!.click())
    assert.equal(container.querySelector('a')?.target, '_blank')
    assert.match(container.querySelector('a')!.href, /preview\.example\.test\/api\/preview/)
    assert.match(container.textContent!, /Khmer: 1 empty translation field/)
    const sandbox = [...container.querySelectorAll('button')].find(button => button.textContent === 'Publish to sandbox')!
    const sandboxStatus = () => container.querySelector('[role="status"]')?.textContent
    assert.equal(sandboxStatus(), '')
    await act(async () => sandbox.click())
    assert.equal(sandboxStatus(), 'Publishing to sandbox…')
    assert.ok(container.querySelector('.cms-publish-spinner'))
    modified = false
    await act(async () => reportSandboxStatus?.('published'))
    assert.equal(sandboxStatus(), 'Published to sandbox')
    assert.equal(container.querySelector('.cms-publish-spinner'), null)
    modified = true
    await render()
    assert.equal(sandboxStatus(), '')
    await act(async () => { sandbox.click(); reportSandboxStatus?.('failed') })
    assert.equal(sandboxStatus(), 'Sandbox publish failed')
    assert.equal(container.querySelector('.cms-publish-spinner'), null)
    permission = false; await render()
    assert.equal([...container.querySelectorAll('button')].some(button => /Publish to/.test(button.textContent ?? '')), false)
    window.happyDOM.setURL('https://meanpack.serviettelab.com/admin/collections/pages/7'); permission = true; await render()
    assert.equal(container.querySelectorAll('button').length, 2, 'Other tenants keep native draft + their existing publish control')
    assert.equal(container.querySelector('[data-locale-label]'), null)
  } finally {
    await act(async () => root.unmount()); await window.happyDOM.close()
    for (const [key, descriptor] of original) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else Reflect.deleteProperty(globalThis, key) }
  }
})
