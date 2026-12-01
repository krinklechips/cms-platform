import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import React, { act } from 'react'
import ts from 'typescript'

test('shared-copy editor renders native labelled textareas and saves only the edited entry in the active locale', async () => {
  const source = new URL('../src/components/MeanpackInterfaceFields.tsx', import.meta.url)
  assert.ok(existsSync(source), 'The Mean Pack editor is available')
  const { Window } = await import('happy-dom')
  const window = new Window({ url: 'https://cms.example.test' })
  Object.assign(globalThis, { window, document: window.document, HTMLElement: window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true })
  const { createRoot } = await import('react-dom/client')
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  let value = { navProducts: 'ផលិតផល', navGallery: 'វិចិត្រសាល' }
  let disabled = false
  const require = createRequire(source)
  const output = { exports: {} as { MeanpackInterfaceFields: React.ComponentType<{ path: string }> } }
  const code = ts.transpileModule(readFileSync(source, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText
  new Function('require', 'module', 'exports', code)((name: string) => name === '@payloadcms/ui' ? {
    useLocale: () => ({ code: 'kh', label: 'Khmer' }),
    useField: () => ({ value, disabled, setValue: (next: typeof value) => { value = next } }),
  } : require(name), output, output.exports)
  try {
    const render = () => act(() => root.render(React.createElement(output.exports.MeanpackInterfaceFields, { path: 'ui' })))
    await render()
    const inputs = [...container.querySelectorAll('textarea')]
    assert.equal(inputs.length, 88)
    assert.equal(new Set(inputs.map(input => input.id)).size, 88)
    assert.ok(inputs.every(input => input.labels?.length === 1 && input.labels[0].textContent?.includes('Khmer')))
    assert.ok(container.querySelectorAll('details').length > 1)
    const products = inputs.find(input => input.value === 'ផលិតផល')
    assert.ok(products)
    assert.match(products.labels![0].textContent!, /products/i)
    assert.match(container.textContent!, /For privacy questions, email \{email\}/)
    const input = products as unknown as InstanceType<typeof window.HTMLTextAreaElement>
    await act(() => {
      Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')!.set!.call(input, 'ដំណាំ')
      input.dispatchEvent(new window.Event('input', { bubbles: true }))
    })
    assert.deepEqual(value, { navProducts: 'ដំណាំ', navGallery: 'វិចិត្រសាល' })
    disabled = true
    await render()
    assert.ok(inputs.every(input => input.disabled || input.readOnly))
  } finally {
    await act(() => root.unmount())
    await window.happyDOM.close()
  }
})
