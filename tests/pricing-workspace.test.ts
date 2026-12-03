import assert from 'node:assert/strict'
import test from 'node:test'
import { groupPricingRows } from '../src/lib/pricing-workspace'
import { withRoomchangPricingEditor } from '../src/lib/page-editing-links'

test('the Pricing workspace keeps section and treatment order and resolves current and legacy categories', () => {
  const sections = [{ id: 2, title: 'Examinations', sourceId: 'exam' }, { id: 1, title: 'Crowns', sourceId: 'crowns' }]
  const prices = [
    { id: 5, name: 'Exam', category: { id: '2' }, sourceCategoryId: 'crowns' },
    { id: 3, name: 'Cleaning', sourceCategoryId: 'exam' },
    { id: 2, name: 'Crown', category: 1 },
    { id: 1, name: 'Needs a category', category: null, sourceCategoryId: 'exam' },
  ]
  const workspace = groupPricingRows(sections, prices)
  assert.deepEqual(workspace.groups.map(section => section.title), ['Examinations', 'Crowns'])
  assert.deepEqual(workspace.groups.map(section => section.prices.map(price => price.name)), [['Exam', 'Cleaning'], ['Crown']])
  assert.deepEqual(workspace.unassigned, [prices[3]])
})

test('the grouped Pricing editor keeps the active language and requires all three native editors', () => {
  const categories = { id: 'nav-pricing-categories', label: 'Sections', href: '/categories' }
  const prices = { id: 'nav-pricing-items', label: 'Rows', href: '/rows' }
  const text = { id: 'nav-website-text-pricing', label: 'Pricing text', href: '/text' }
  const warranty = { id: 'nav-website-text-warranty', label: 'Warranty', href: '/warranty' }
  const group = { label: 'Pricing Page', items: [categories, prices, text, warranty] }
  const [replacement] = withRoomchangPricingEditor([group], '/manage/', 'kh')
  assert.deepEqual(replacement.items.map(({ href }) => href), ['/manage/pricing?locale=kh', '/warranty'])
  const limited = { ...group, items: [categories, text, warranty] }
  assert.equal(withRoomchangPricingEditor([limited], '/manage', 'kh')[0], limited)
})
