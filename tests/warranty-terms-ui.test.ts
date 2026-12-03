import assert from 'node:assert/strict'
import { after, beforeEach, test } from 'node:test'
import React, { act, useState } from 'react'
import { Window } from 'happy-dom'
import { WarrantyTermsFields } from '../src/components/WarrantyTermsFields'
import { validateWarrantyTerms, type WarrantyTerms } from '../src/lib/warranty-content'

const window = new Window({ url: 'https://cms.example.test/admin' })
Object.assign(globalThis, { window, document: window.document, HTMLElement: window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true })
const { createRoot } = await import('react-dom/client')
const container = document.createElement('div')
document.body.append(container)
const root = createRoot(container)
const writes: unknown[] = []

function Editor({ initialValue, readOnly }: { initialValue: unknown; readOnly?: boolean }) {
  const [value, setValue] = useState(initialValue)
  return React.createElement(WarrantyTermsFields, {
    path: 'warranty', value, readOnly,
    onChange(next: unknown) { writes.push(next); setValue(next) },
  })
}

const render = (initialValue?: unknown, readOnly?: boolean) =>
  act(() => root.render(React.createElement(Editor, { initialValue, readOnly })))

const click = async (name: string) => {
  const button = Array.from(container.querySelectorAll('button')).find(element =>
    (element.getAttribute('aria-label') ?? element.textContent) === name)
  assert.ok(button, `Missing button ${name}`)
  assert.equal(button.type, 'button')
  await act(() => button.click())
}

beforeEach(async () => {
  await act(() => root.render(null))
  writes.length = 0
})
after(async () => {
  await act(() => root.unmount())
  await window.happyDOM.close()
})

test('requires an explicit action to create or clear warranty terms', async () => {
  await render()
  assert.equal(writes.length, 0)
  await click('Add warranty terms')
  assert.equal(validateWarrantyTerms(writes.at(-1)), true)
  assert.ok(container.querySelector('textarea#warranty-intro'))
  await click('Mark terms unavailable')
  assert.equal(writes.at(-1), null)
  assert.match(container.textContent ?? '', /unavailable notice/)
})

test('adds, removes and reorders structured rows and list items', async () => {
  await render()
  await click('Add warranty terms')
  const empty = writes.at(-1) as WarrantyTerms
  await act(() => root.render(null))
  const terms = {
    ...empty,
    intro: '  Existing intro.\n',
    coverageRows: [
      { treatment: 'Fixture A', coverage: 'Example A', period: '' },
      { treatment: 'Fixture B', coverage: 'Example B', period: '' },
    ],
    covered: ['First item', 'Second item'],
  }
  await render(terms)
  assert.equal(writes.length, 1)
  await click('Move coverage row 2 up')
  await click('Add coverage row')
  await click('Remove coverage row 3')
  await click('Move covered item 2 up')
  await click('Add covered item')
  await click('Remove covered item 3')
  assert.deepEqual(writes.at(-1), { ...terms, coverageRows: [...terms.coverageRows].reverse(), covered: ['Second item', 'First item'] })
  assert.equal(validateWarrantyTerms(writes.at(-1)), true)
})

test('updates paragraph and contact fields while retaining an incomplete email for editing', async () => {
  await render()
  await click('Add warranty terms')
  const edit = async (id: string, constructor: typeof window.HTMLTextAreaElement | typeof window.HTMLInputElement, value: string) => {
    const input = container.querySelector(`#${id}`)
    assert.ok(input)
    await act(() => {
      Object.getOwnPropertyDescriptor(constructor.prototype, 'value')!.set!.call(input, value)
      input.dispatchEvent(new window.Event('input', { bubbles: true }) as unknown as Event)
    })
  }
  await edit('warranty-intro', window.HTMLTextAreaElement, '  Edited paragraph.\n')
  assert.equal((writes.at(-1) as WarrantyTerms).intro, '  Edited paragraph.\n')
  await edit('warranty-contactEmail', window.HTMLInputElement, 'review')
  assert.equal((writes.at(-1) as WarrantyTerms).contactEmail, 'review')
  assert.equal(typeof validateWarrantyTerms(writes.at(-1)), 'string')
  await edit('warranty-contactEmail', window.HTMLInputElement, 'review@example.test')
  assert.equal(validateWarrantyTerms(writes.at(-1)), true)
})

test('shows saved content read-only and provides no editing actions', async () => {
  await render()
  await click('Add warranty terms')
  const empty = writes.at(-1) as WarrantyTerms
  await act(() => root.render(null))
  await render({ ...empty, intro: 'An existing warranty introduction.', contactEmail: 'warranty@example.test' }, true)
  assert.equal(writes.length, 1)
  assert.equal(container.querySelector<HTMLTextAreaElement>('textarea#warranty-intro')?.value, 'An existing warranty introduction.')
  assert.equal(container.querySelector<HTMLInputElement>('input#warranty-contactEmail')?.value, 'warranty@example.test')
  assert.ok(container.querySelector('fieldset[disabled]'))
  assert.equal(container.querySelectorAll('button').length, 0)
})
