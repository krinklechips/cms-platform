import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import test from 'node:test'
import React, { act } from 'react'
import ts from 'typescript'
import * as jsx from 'react/jsx-runtime'
import * as qs from 'qs-esm'
import * as shared from 'payload/shared'
import { getTranslation } from '@payloadcms/translations'
import { nativeBundle, nativeFunction } from './helpers/native-ui-bundle'

for (const shipped of [false, true]) test(`${shipped ? 'shipped bundle' : 'leaf'} native PublishButton optional localeLabel preserves active-language form submission and defaults`, async () => {
  const { Window } = await import('happy-dom')
  const window = new Window()
  const globals = { window, document: window.document, HTMLElement: window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true }
  const original = new Map(Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]))
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { value, writable: true, configurable: true })
  const { createRoot } = await import('react-dom/client')
  const container = window.document.createElement('div'); window.document.body.append(container)
  const root = createRoot(container as unknown as HTMLDivElement)
  const url = new URL('../node_modules/@payloadcms/ui/dist/elements/PublishButton/index.js', import.meta.url)
  const require = createRequire(url)
  let locale = 'kh'; let permission = true; let uploading = false
  const submissions: Record<string, unknown>[] = []
  const flags: unknown[] = []
  let submitResult: Promise<{ res: Response }> | undefined
  const statuses: string[] = []
  const entity = { slug: 'pages', fields: [{ name: 'title', type: 'text', localized: true }], versions: { drafts: true }, admin: { custom: { editorialConcurrency: true } } }
  const config = { localization: { locales: [{ code: 'en', label: 'English' }, { code: 'kh', label: 'Khmer' }, { code: 'cn', label: 'Chinese' }], defaultLocalePublishOption: 'active' }, routes: { api: '/api' } }
  const mocks: Record<string, Record<string, unknown>> = {
    '@faceless-ui/modal': { useModal: () => ({ isModalOpen: () => false, toggleModal: () => {} }) },
    '../../forms/Form/context.js': { useForm: () => ({ submit: async (args: Record<string, unknown>) => { submissions.push(args); return submitResult ?? { res: Response.json({}) } } }), useFormModified: () => true },
    '../../forms/Submit/index.js': { FormSubmit: ({ children, onClick, disabled }: { children: React.ReactNode; onClick?: () => void; disabled?: boolean }) => React.createElement('button', { onClick, disabled }, children) },
    '../../hooks/useHotkey.js': { useHotkey: () => {} },
    '../../providers/Config/index.js': { useConfig: () => ({ config, getEntityConfig: () => entity }) },
    '../../providers/DocumentInfo/index.js': { useDocumentInfo: () => ({ id: 7, collectionSlug: 'pages', hasPublishedDoc: true, hasPublishPermission: permission,
      unpublishedVersionCount: 1, uploadStatus: uploading ? 'uploading' : 'uploaded', setHasPublishedDoc: (value: unknown) => flags.push(value),
      setUnpublishedVersionCount: () => {}, setMostRecentVersionIsAutosaved: () => {} }) },
    '../../providers/EditDepth/index.js': { useEditDepth: () => 1 },
    '../../providers/Locale/index.js': { useLocale: () => ({ code: locale }) },
    '../../providers/Operation/index.js': { useOperation: () => 'update' },
    '../../providers/Translation/index.js': { useTranslation: () => ({ i18n: { language: 'en' }, t: (key: string, args?: { locale?: string }) => key === 'version:publishIn' ? `Publish in ${args?.locale}` : key }) },
    '../Popup/index.js': { PopupList: { ButtonGroup: () => null, Button: () => null } },
    './ScheduleDrawer/index.js': { ScheduleDrawer: () => null },
  }
  const output = { exports: {} as { PublishButton: React.ComponentType<{ label?: string; localeLabel?: string; onPublishStatusChange?: (status: string) => void }> } }
  const code = ts.transpileModule(readFileSync(url, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop: true } }).outputText
  new Function('require', 'module', 'exports', code)((id: string) => mocks[id] ?? require(id), output, output.exports)
  if (shipped) {
    const bindings = {
      Re: mocks['../../providers/DocumentInfo/index.js'].useDocumentInfo,
      G: mocks['../../providers/Config/index.js'].useConfig,
      Ge: mocks['../../forms/Form/context.js'].useForm,
      eo: mocks['../../forms/Form/context.js'].useFormModified,
      at: () => 1, we: () => ({ code: locale }), se: mocks['@faceless-ui/modal'].useModal,
      P: mocks['../../providers/Translation/index.js'].useTranslation,
      QC: React, Eq: shared.hasScheduledPublishEnabled, Fq: shared.hasAutosaveEnabled, Aq: shared.hasLocalizeStatusEnabled,
      Nq: React.useState, Pq: React.useEffect, KC: React.useCallback, Na: () => {}, Tr: () => 'update',
      Ms: require('../../utilities/traverseForLocalizedFields.js').traverseForLocalizedFields,
      Bg: qs, Mg: shared.formatAdminURL, Dq: getTranslation, kE: jsx.jsxs, wc: jsx.jsx,
      Pr: mocks['../../forms/Submit/index.js'].FormSubmit,
      Se: mocks['../Popup/index.js'].PopupList, LE: () => null,
    }
    output.exports.PublishButton = new Function(...Object.keys(bindings), `return (${nativeFunction('schedule-publish-').getText(nativeBundle)})`)(...Object.values(bindings))
  }
  const render = (localeLabel?: string) => act(async () => root.render(React.createElement(output.exports.PublishButton, { label: 'Publish to sandbox', localeLabel, onPublishStatusChange: (status: string) => statuses.push(status) })))
  try {
    for (const code of ['en', 'kh', 'cn']) {
      locale = code; await render('Publish to sandbox')
      assert.equal(container.querySelector('button')?.textContent, 'Publish to sandbox')
      await act(async () => container.querySelector('button')!.click())
      const request = submissions.at(-1)!
      const target = new URL(String(request.action), 'https://cms.example.test')
      assert.equal(target.searchParams.get('locale'), code)
      assert.equal(target.searchParams.get('publishSpecificLocale'), code)
      assert.equal(target.searchParams.has('publishAllLocales'), false)
      assert.deepEqual(request.overrides, { _status: 'published' })
    }
    await render(); assert.equal(container.querySelector('button')?.textContent, 'Publish in Chinese', 'Other tenants keep native active-locale labels')
    uploading = true; await render('Publish to sandbox'); assert.equal(container.querySelector('button')?.disabled, true)
    permission = false; await render('Publish to sandbox'); assert.equal(container.querySelector('button'), null)
    assert.equal(flags.length, 3, 'Only successful native form submissions update publication flags')
    permission = true
    uploading = false
    statuses.length = 0
    let finish!: (result: { res: Response }) => void
    submitResult = new Promise(resolve => { finish = resolve })
    await render('Publish to sandbox')
    await act(async () => container.querySelector('button')!.click())
    assert.deepEqual(statuses, ['publishing'])
    await act(async () => finish({ res: Response.json({}) }))
    assert.deepEqual(statuses, ['publishing', 'published'])

    statuses.length = 0
    submitResult = Promise.resolve({ res: new Response(null, { status: 403 }) })
    await act(async () => container.querySelector('button')!.click())
    assert.deepEqual(statuses, ['publishing', 'failed'])

  } finally {
    await act(async () => root.unmount()); await window.happyDOM.close()
    for (const [key, descriptor] of original) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else Reflect.deleteProperty(globalThis, key) }
  }
})
