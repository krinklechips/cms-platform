import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { after, beforeEach, test } from 'node:test'
import { Window } from 'happy-dom'
import type { DefaultCellComponentProps } from 'payload'
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import ts from 'typescript'
import * as pageEditingLinks from '../src/lib/page-editing-links'

const window = new Window({ url: 'https://cms.example.test' })
Object.assign(globalThis, { window, document: window.document, HTMLElement: window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true })
const container = document.createElement('div')
document.body.append(container)
const root = createRoot(container)
const row = Object.freeze({ id: 11, page: 'pricing', _status: 'draft' })
const props: DefaultCellComponentProps = {
  cellData: 'pricing', collectionSlug: 'website-text', field: { name: 'page', type: 'select', options: [{ value: 'pricing', label: 'Pricing' }] },
  link: true, rowData: row,
}
let locale = 'kh'
let drawer: { drawerSlug?: string; onSelect?: (args: unknown) => void } = {}
const selections: unknown[] = []
const ui = {
  useListDrawerContext: () => drawer,
  useConfig: () => ({ config: { routes: { admin: '/manage' } } }),
  useLocale: () => ({ code: locale }),
  DefaultCell: ({ link, linkURL, onClick, cellData, collectionSlug, rowData }: DefaultCellComponentProps) => {
    const text = cellData as string
    if (onClick) return React.createElement('button', { onClick: () => onClick({ cellData, collectionSlug, rowData }) }, text)
    return React.createElement(link ? 'a' : 'span', { href: link ? linkURL : undefined }, text)
  },
}
const source = new URL('../src/components/WebsiteTextPageCell.tsx', import.meta.url)
const require = createRequire(source)
const output = { exports: {} as { WebsiteTextPageCell: React.ComponentType<DefaultCellComponentProps> } }
const code = ts.transpileModule(readFileSync(source, 'utf8'), { compilerOptions: {
  module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX,
} }).outputText
new Function('require', 'module', 'exports', code)((id: string) => {
  if (id === '@payloadcms/ui') return ui
  if (id === '@/lib/page-editing-links') return pageEditingLinks
  return require(id)
}, output, output.exports)
const renderCell = (overrides: Partial<DefaultCellComponentProps> = {}) => act(() => {
  root.render(React.createElement(output.exports.WebsiteTextPageCell, { ...props, ...overrides }))
})

beforeEach(async () => {
  await act(() => root.render(null))
  drawer = {}
  locale = 'kh'
  selections.length = 0
})
after(async () => {
  await act(() => root.unmount())
  await window.happyDOM.close()
})

test('website text cell respects the collection-provided native editor link', async () => {
  const linkURL = '/manage/collections/website-text/11?contentPage=pricing&locale=cn'
  await renderCell({ linkURL })
  assert.equal(container.querySelector('a')?.getAttribute('href'), linkURL)
  assert.equal(container.querySelector('a')?.textContent, 'pricing')
})

test('fallback links retain the current language for pricing and open shared copy in English', async () => {
  await renderCell()
  assert.equal(container.querySelector('a')?.getAttribute('href'), '/manage/collections/website-text/11?contentPage=pricing&locale=kh')
  await renderCell({ cellData: 'warranty', rowData: { id: 17, page: 'warranty' } })
  assert.equal(container.querySelector('a')?.getAttribute('href'), '/manage/collections/website-text/17?contentPage=warranty&locale=en')
})

test('the native selection drawer gets the original document and leaves nonlinked cells inactive', async () => {
  drawer = { drawerSlug: 'text-picker', onSelect: (selection) => selections.push(selection) }
  await renderCell()
  assert.equal(container.querySelector('a'), null)
  const button = container.querySelector('button')
  assert.ok(button)
  await act(() => button.click())
  assert.deepEqual(selections, [{ collectionSlug: 'website-text', doc: row, docID: 11 }])
  assert.deepEqual(row, { id: 11, page: 'pricing', _status: 'draft' })
  await renderCell({ link: false })
  assert.equal(container.querySelector('button'), null)
})
