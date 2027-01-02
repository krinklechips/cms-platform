import assert from 'node:assert/strict'
import test from 'node:test'
import { getWebsiteTextListHref, getWebsiteTextRecordHref, formatWebsiteTextDocURL, withPageEditingLinks, withRoomchangLegalPages } from '../src/lib/page-editing-links'
import { isNavigationItemActive } from '../src/lib/navigation-state'

const groups = [
  { label: 'Website Text', items: [{ id: 'nav-website-text', label: 'Pages, Menu and Footer', href: '/admin/collections/website-text' }] },
  { label: 'Pricing Page', items: [{ id: 'nav-pricing-categories', label: 'Price List Sections', href: '/admin/collections/pricing-categories' }] },
]
test('page editing shortcuts use native filtered lists and retain language ownership', () => {
  const pricing = new URL(getWebsiteTextListHref('pricing', '/manage'), 'https://cms.invalid')
  assert.equal(pricing.pathname, '/manage/collections/website-text')
  assert.equal(pricing.searchParams.get('where[page][equals]'), 'pricing')
  assert.equal(pricing.searchParams.get('contentPage'), 'pricing')
  assert.equal(pricing.searchParams.has('locale'), false)
  const warranty = new URL(getWebsiteTextListHref('warranty'), 'https://cms.invalid')
  assert.equal(warranty.searchParams.get('locale'), 'en')
})
test('page links augment existing permitted navigation without mutating or duplicating it', () => {
  const before = structuredClone(groups)
  const result = withPageEditingLinks(groups)
  assert.deepEqual(groups, before)
  assert.deepEqual(withPageEditingLinks(result), result)
  assert.deepEqual(result.find(group => group.label === 'Pricing Page')?.items.map(item => item.label), ['Price List Sections', 'Pricing text', 'Warranty'])
  assert.equal(result.find(group => group.label === 'Legal Pages')?.items.length, 5)
  assert.equal(result.find(group => group.label === 'Website Text')?.items.length, 3)
})
test('hidden or unreadable website text never produces additional navigation', () => {
  const hidden = groups.filter(group => group.label !== 'Website Text')
  assert.equal(withPageEditingLinks(hidden), hidden)
})
test('sidebar pricing retains the active locale while every shared page forces English', () => {
  const result = withPageEditingLinks(groups, '/manage', 'kh')
  const shortcuts = result.flatMap(({ items }) => items).filter(({ id }) => id.startsWith('nav-website-text-'))
  assert.equal(shortcuts.length, 9)
  for (const { href } of shortcuts) {
    const url = new URL(href, 'https://cms.invalid')
    assert.equal(url.pathname, '/manage/collections/website-text')
    assert.equal(url.searchParams.get('locale'), url.searchParams.get('contentPage') === 'pricing' ? 'kh' : 'en')
  }
  assert.deepEqual(withPageEditingLinks(result, '/manage', 'kh'), result)
})
test('Roomchang has one English Legal Pages link backed by the existing collection', () => {
  const original = withPageEditingLinks(groups, '/manage', 'kh')
  const roomchang = withRoomchangLegalPages(original, '/manage')
  const legal = roomchang.find(({ label }) => label === 'Legal Pages')
  assert.equal(legal?.standalone, true)
  assert.deepEqual(legal?.items.map(({ label }) => label), ['Legal Pages'])
  const link = new URL(legal!.items[0].href, 'https://cms.invalid')
  assert.equal(link.pathname, '/manage/collections/website-text')
  assert.equal(link.searchParams.get('locale'), 'en')
  assert.equal(link.searchParams.get('contentPage'), 'legal-pages')
  assert.deepEqual([...link.searchParams].filter(([key]) => key.startsWith('where[page][in]')), [
    ['where[page][in][0]', 'privacy-policy'],
    ['where[page][in][1]', 'terms-of-service'],
    ['where[page][in][2]', 'cookie-policy'],
    ['where[page][in][3]', 'disclaimer'],
    ['where[page][in][4]', 'booking-policy'],
  ])
  assert.equal(original.find(({ label }) => label === 'Legal Pages')?.items.length, 5)
  assert.deepEqual(roomchang.filter(({ label }) => label !== 'Legal Pages'), original.filter(({ label }) => label !== 'Legal Pages'))
  const hidden = groups.filter(group => group.label !== 'Website Text')
  assert.deepEqual(withRoomchangLegalPages(withPageEditingLinks(hidden)), hidden)
})
test('Legal Pages is active on the combined list, existing policy links and policy editors', () => {
  const legal = withRoomchangLegalPages(withPageEditingLinks(groups)).find(({ label }) => label === 'Legal Pages')!.items[0].href
  const list = '/admin/collections/website-text'
  for (const href of [legal, getWebsiteTextListHref('privacy-policy'), getWebsiteTextRecordHref('terms-of-service', 3)]) {
    const current = new URL(href, 'https://cms.invalid')
    assert.equal(isNavigationItemActive(current.pathname, legal, current.search), true)
    assert.equal(isNavigationItemActive(current.pathname, list, current.search), false)
  }
  assert.equal(isNavigationItemActive(list, legal), false)
  assert.equal(isNavigationItemActive(`${list}/11`, legal, 'contentPage=pricing'), false)
})
test('only the relevant text shortcut is active, with the all-text list as fallback', () => {
  const all = '/admin/collections/website-text'
  const pricing = getWebsiteTextListHref('pricing')
  const warranty = getWebsiteTextListHref('warranty')
  for (const path of [all, `${all}/11`]) {
    assert.equal(isNavigationItemActive(path, pricing, 'contentPage=pricing&locale=kh'), true)
    assert.equal(isNavigationItemActive(path, warranty, 'contentPage=pricing'), false)
    assert.equal(isNavigationItemActive(path, all, 'contentPage=pricing'), false)
    assert.equal(isNavigationItemActive(path, all, ''), true)
  }
  assert.equal(isNavigationItemActive(`${all}-extra`, pricing, 'contentPage=pricing'), false)
})
test('native record links keep record IDs, page context and safe locale, forcing shared English', () => {
  assert.equal(getWebsiteTextRecordHref('pricing', 11, '/manage', 'kh'), '/manage/collections/website-text/11?contentPage=pricing&locale=kh')
  assert.equal(getWebsiteTextRecordHref('warranty', 12, '/admin', 'cn'), '/admin/collections/website-text/12?contentPage=warranty&locale=en')
  assert.equal(getWebsiteTextRecordHref('about', 'a/b', '/admin', 'constructor'), '/admin/collections/website-text/a%2Fb')
})
test('formatting keeps editor context even with the page column hidden or preferences refreshed', () => {
  const doc = Object.freeze({ id: 11, page: 'pricing' })
  const req = { query: { locale: 'kh' }, headers: new Headers(), payload: { config: { routes: { admin: '/manage' } } } }
  const args = { defaultURL: '/manage/collections/website-text/11', doc, req, viewType: 'list' }
  assert.equal(formatWebsiteTextDocURL(args), '/manage/collections/website-text/11?contentPage=pricing&locale=kh')
  assert.equal(formatWebsiteTextDocURL({ ...args, req: { ...req, query: {}, headers: new Headers({ referer: 'https://cms.invalid/manage/collections/website-text?contentPage=pricing&locale=cn' }) } }), '/manage/collections/website-text/11?contentPage=pricing&locale=cn')
  assert.equal(formatWebsiteTextDocURL({ ...args, viewType: 'trash' }), args.defaultURL)
  assert.deepEqual(doc, { id: 11, page: 'pricing' })
})


test('Announcement opens its own English list in Roomchang only', () => {
  const roomchang = withPageEditingLinks(groups, '/admin', 'kh', 'roomchang')
  const match = roomchang.find(group => group.label === 'Website Text')?.items.filter(item => item.label === 'Announcement')
  assert.deepEqual(match, [{ id: 'nav-website-text-announcement', label: 'Announcement', href: getWebsiteTextListHref('announcement') }])
  const url = new URL(match![0].href, 'https://cms.invalid')
  assert.equal(url.searchParams.get('where[page][equals]'), 'announcement')
  assert.equal(url.searchParams.get('locale'), 'en')
  assert.equal(getWebsiteTextRecordHref('announcement', 11, '/admin', 'cn'), '/admin/collections/website-text/11?contentPage=announcement&locale=en')
  assert.equal(withPageEditingLinks(groups, '/admin', 'kh', 'macadent').some(group => group.items.some(item => item.label === 'Announcement')), false)
})
