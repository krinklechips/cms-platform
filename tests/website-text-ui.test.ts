import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { after, test } from 'node:test'
import React, { act } from 'react'
import ts from 'typescript'

const { Window } = await import('happy-dom')
const window = new Window({ url:'https://cms.example.test/admin' })
Object.assign(globalThis, {window,document:window.document,HTMLElement:window.HTMLElement,KeyboardEvent:window.KeyboardEvent,IS_REACT_ACT_ENVIRONMENT:true})
const { createRoot } = await import('react-dom/client')
const container = document.createElement('div')
document.body.append(container)
const root = createRoot(container)
after(async () => { await act(() => root.unmount()); window.happyDOM.abort() })

let page: string | undefined, id: number | undefined, initializing=false, locale='en'
let value: Record<string,unknown> = {}
const writes: Record<string,unknown>[] = []
const output: { WebsiteTextFields?: React.ComponentType<{path:string}> } = {}
const source = new URL('../src/components/WebsiteTextFields.tsx',import.meta.url)
const require = createRequire(source)
const compile = (file: URL) => ts.transpileModule(readFileSync(file,'utf8'), {compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText
const ui = {
  useFormFields: () => page,
  useDocumentInfo: () => ({id}),
  useLocale: () => ({code:locale,label:locale}),
  useField: () => ({value,setValue:(next:Record<string,unknown>) => {value=next;writes.push(next)},formInitializing:initializing}),
  FieldLabel: ({htmlFor, label}: {htmlFor:string;label:string}) => React.createElement('label', {htmlFor}, label),
  TextInput: () => null,
  CheckboxInput: ({ id, label, checked, onToggle, readOnly }: { id: string; label: string; checked: boolean; onToggle: React.ChangeEventHandler<HTMLInputElement>; readOnly?: boolean }) =>
    React.createElement('label', { htmlFor: id }, label,
      React.createElement('input', { id, type: 'checkbox', checked, onChange: onToggle, disabled: readOnly })),
  TextareaInput: ({path,label,Label,value,onChange,readOnly}: {path:string;label:string;Label?:React.ReactNode;value:string;onChange:React.ChangeEventHandler<HTMLTextAreaElement>;readOnly?:boolean}) =>
    React.createElement('div', null, Label ?? React.createElement('label', {htmlFor:path}, label),
      React.createElement('textarea', {id:Label ? `field-${path}` : path, value, onChange, readOnly})),
}
let warrantyProps: { value: unknown; onChange(value: unknown): void; readOnly?: boolean } | undefined
const help: Record<string, unknown> = {}
const load = (name: string) => {
  if (name === '@payloadcms/ui') return ui
  if (name === './WarrantyTermsFields') return { WarrantyTermsFields: (props: typeof warrantyProps) => {
    warrantyProps = props
    return null
  } }
  if (name === './AltTextHelp') return help
  if (name === './ImageUrlPreview') return { WebsiteTextImagePicker: () => null }
  return require(name)
}
new Function('require','module','exports',compile(new URL('./AltTextHelp.tsx',source)))(load,{exports:help},help)
new Function('require','module','exports',compile(source))(load,{exports:output},output)
const render = () => act(() => root.render(React.createElement(output.WebsiteTextFields!,{path:'copy'})))
const reset = async () => {
  await act(() => root.render(null))
  page=undefined;id=undefined;initializing=false;locale='en';value={};writes.length=0;warrantyProps=undefined
}

test('changing the unsaved page clears only that new form, not a saved record or locale switch',async () => {
  await reset()
  page='about';value={'about.hero.heading':'Unsaved About'}
  await render()
  assert.equal(writes.length,0)
  page='footer';await render()
  assert.deepEqual(value,{})
  assert.equal(writes.length,1)
  value={'footer.tagline':'Khmer draft'};locale='kh';await render()
  assert.equal(value['footer.tagline'],'Khmer draft')
  assert.equal(writes.length,1)
  await reset()
  id=42;initializing=true;await render()
  page='footer';value={'footer.tagline':'Existing Borin wording'};initializing=false;await render()
  assert.equal(value['footer.tagline'],'Existing Borin wording')
  assert.equal(writes.length,0)
})

test('initializing a new record never discards its loaded draft values',async () => {
  await reset()
  initializing=true;await render()
  page='footer';value={'footer.tagline':'Loaded initial text'};await render()
  initializing=false;await render()
  assert.equal(value['footer.tagline'],'Loaded initial text')
  assert.equal(writes.length,0)
})

test('shared fields show English defaults, an English editor link and read-only controls in other locales', async () => {
  await reset()
  id = 42
  page = 'consent'
  locale = 'kh'
  await render()
  const textarea = container.querySelector<HTMLTextAreaElement>('#copy-consent-title')
  assert.ok(textarea)
  assert.equal(textarea.readOnly, true)
  assert.equal(textarea.value, 'Cookies & privacy')
  assert.equal(container.querySelector('a')?.getAttribute('href'), '?contentPage=consent&locale=en')
  assert.equal(writes.length, 0)
  locale = 'en'
  await render()
  assert.equal(container.querySelector<HTMLTextAreaElement>('#copy-consent-title')?.readOnly, false)
  assert.equal(writes.length, 0)
})

test('warranty control changes only its own field in an existing draft', async () => {
  await reset()
  id = 42
  page = 'warranty'
  value = { 'warrantyPage.heroTitle': 'Saved unrelated text' }
  await render()
  assert.ok(warrantyProps)
  assert.equal(warrantyProps.value, undefined)
  assert.equal(writes.length, 0)
  await act(() => warrantyProps?.onChange(null))
  assert.deepEqual(value, { 'warrantyPage.heroTitle': 'Saved unrelated text', 'warranty.terms': null })
})

test('Pricing copy follows the public page order and keeps every existing field', async () => {
  await reset()
  id = 42
  page = 'pricing'
  locale = 'kh'
  value = { 'pricing.hero.body': 'Saved Khmer introduction', 'pricing.cta.heading': 'Saved final heading' }
  await render()

  const groups = Array.from(container.querySelectorAll('section[aria-label]'))
  assert.deepEqual(groups.map(group => group.getAttribute('aria-label')), [
    'Page introduction', 'Price list notes', 'Comparison and warranty links',
    'Final call to action', 'Page metadata',
  ])
  assert.deepEqual(Array.from(groups[0].querySelectorAll('textarea')).slice(0, 5).map(field => field.id), [
    'copy-pricing-hero-eyebrow', 'copy-pricing-hero-heading', 'copy-pricing-hero-body',
    'copy-pricing-hero-ctaPrimary', 'copy-pricing-hero-ctaSecondary',
  ])
  assert.equal(groups[0].querySelector<HTMLTextAreaElement>('#copy-pricing-hero-body')?.value, 'Saved Khmer introduction')
  assert.equal(groups[3].querySelector<HTMLTextAreaElement>('#copy-pricing-cta-heading')?.value, 'Saved final heading')
  const { websiteTextPage } = require('../lib/website-text')
  const expected = websiteTextPage('pricing').fields.map(({ key }: { key: string }) => 'copy-' + key.replaceAll('.', '-'))
  assert.deepEqual(Array.from(container.querySelectorAll('textarea')).map(field => field.id).sort(), expected.sort())
  assert.equal(writes.length, 0)
})

test('Website Text shows alt text help on the social sharing image description', async () => {
  await reset()
  id = 42
  page = 'site-settings'
  await render()

  const fieldId = 'field-copy-siteSettings-metadataImageAlt'
  const label = container.querySelector(`label[for="${fieldId}"]`)
  assert.match(label?.textContent ?? '', /Default social sharing image alt text/)
  const button = label?.parentElement?.querySelector('button')
  assert.ok(button)
  const tooltip = button.parentElement?.querySelector<HTMLElement>('[role="tooltip"]')
  assert.ok(tooltip)
  assert.equal(tooltip.id, button.getAttribute('aria-describedby'))
  assert.equal(tooltip.hidden, true)
  assert.match(tooltip.textContent ?? '', /screen readers/)
  assert.equal(container.querySelectorAll('button[aria-label="About alt text"]').length, 1)

  await act(() => button.focus())
  assert.equal(tooltip.hidden, false)
  await act(() => { button.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
  assert.equal(tooltip.hidden, true)
  assert.equal(window.document.activeElement, button)
  assert.equal(writes.length, 0)
})


test('Announcement toggle defaults to off and preserves the image and alt text when switched off', async () => {
  await reset()
  page = 'announcement'
  id = 35
  const image = '/images/announcement.png'
  value = { 'announcement.imageUrl': image, 'announcement.imageAlt': 'Happy New Year from Roomchang' }
  await render()
  const toggle = container.querySelector<HTMLInputElement>('input[type=checkbox]')
  assert.ok(toggle)
  assert.equal(toggle.checked, false)
  assert.match(toggle.closest('label')?.textContent ?? '', /Show announcement/)
  assert.equal(container.querySelectorAll('button[aria-label="About alt text"]').length, 1)
  await act(() => toggle.click())
  assert.equal(value['announcement.enabled'], 'true')
  await render()
  await act(() => toggle.click())
  assert.deepEqual(value, { 'announcement.imageUrl': image, 'announcement.imageAlt': 'Happy New Year from Roomchang', 'announcement.enabled': 'false' })
  locale = 'kh'
  await render()
  assert.equal(toggle.disabled, true)
})
