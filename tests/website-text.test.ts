import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { test } from 'node:test'
import type { WebsiteTextField } from '../src/lib/website-text'
const available = existsSync(new URL('../src/lib/website-text.ts', import.meta.url))
test('the approved website-text validation interface exists', () => assert.ok(available))
test('the registry covers reviewed page copy and shared Navigation/Footer without native-editor keys', { skip: !available }, async () => {
  const { websiteTextPages, websiteTextPage } = await import('../src/lib/website-text')
  assert.ok(websiteTextPage('pricing')?.fields.some(f => f.key === 'pricing.stat.savingsValue'))
  assert.ok(websiteTextPage('contact')?.fields.some(f => f.key === 'contactForm.label.email'))
  assert.ok(websiteTextPage('navigation')?.fields.some(f => f.key === 'header.bookAppointment'))
  assert.equal(websiteTextPage('footer')?.path,'#site-footer')
  assert.ok(websiteTextPage('navigation')?.fields.some(f => f.key === 'nav.cosmeticDentistry'))
  assert.equal(websiteTextPage('__proto__'), undefined)
  assert.ok(websiteTextPages.flatMap(p => p.fields).every(f => !/^(homeServices|homeHero\.slide|homeStats|aboutTimeline|chatbot)\./.test(f.key)))
})
test('copy validation permits only that page strings and preserves required message arguments', { skip: !available }, async () => {
  const { validateWebsiteCopy } = await import('../src/lib/website-text')
  assert.equal(validateWebsiteCopy('footer',{'footer.tagline':'ពាក្យថ្មី','footer.copyright':'© {year} Roomchang'}),true)
  assert.equal(validateWebsiteCopy('footer',{'footer.tagline':''}),true)
  assert.equal(validateWebsiteCopy('footer',{'footer.copyright':''}),true)
  for(const [page,copy] of [['missing',{}],['footer',[]],['footer',{'nav.services':'Wrong page'}],['footer',{'footer.tagline':12}],['footer',{'footer.tagline':'Broken {argument'}],['footer',{'footer.copyright':'Missing year'}],['footer',JSON.parse('{"__proto__":"unsafe"}')],['footer',{'footer.tagline':'<script>bad</script>'}]]) {
    assert.equal(typeof validateWebsiteCopy(page,copy),'string',JSON.stringify(copy))
  }
})

test('validates structured warranty terms independently of string fields', async () => {
  const { validateWebsiteCopy } = await import('../src/lib/website-text')
  assert.equal(validateWebsiteCopy('warranty', { 'warranty.terms': null }), true)
  assert.equal(typeof validateWebsiteCopy('warranty', { 'warranty.terms': {} }), 'string')
  assert.equal(typeof validateWebsiteCopy('footer', { 'footer.tagline': { html: 'raw' } }), 'string')
  assert.equal(typeof validateWebsiteCopy('footer', Object.create({ 'footer.tagline': 'inherited' })), 'string')
})

test('allows website image origins and each documented link protocol only for its fields', async () => {
  const { validateWebsiteCopy, websiteTextPage } = await import('../src/lib/website-text')
  const definition = websiteTextPage('site-settings')
  assert.ok(definition)
  const image = definition.fields.find(field => field.kind === 'image')
  assert.ok(image)
  for (const value of ['/brand/roomchang.png', 'https://roomchang.com/brand/roomchang.png']) {
    assert.equal(validateWebsiteCopy('site-settings', { [image.key]: value }), true)
  }
  for (const value of ['https://unapproved.example/pic.png', 'javascript:alert(1)', '//roomchang.com/pic.png', '/%252froomchang.com/pic.png', '/api/media/file/pic.png', 'https://user@roomchang.com/brand/pic.png']) {
    assert.equal(typeof validateWebsiteCopy('site-settings', { [image.key]: value }), 'string', value)
  }
  for (const [scheme, allowed, blocked] of [
    ['https', 'https://example.com/hello?campaign=1', 'javascript:alert(1)'],
    ['tel', 'tel:+85569811338', 'https://example.com/'],
    ['mailto', 'mailto:contact@roomchang.com', 'mailto:contact@roomchang.com?subject=x%0d%0aBcc:y'],
    ['weixin', 'weixin://dl/chat?viliyanpink', 'weixin://dl/other?viliyanpink'],
    ['relative', '/contact#enquiry-form', '/%252fexample.com/path'],
  ]) {
    const link: WebsiteTextField | undefined = definition.fields.find(field => field.kind === 'link' && field.schemes?.includes(scheme))
    assert.ok(link, scheme)
    assert.equal(validateWebsiteCopy('site-settings', { [link.key]: allowed }), true, allowed)
    assert.equal(typeof validateWebsiteCopy('site-settings', { [link.key]: blocked }), 'string', blocked)
  }
})

test('permits English shared drafts and rejects non-English shared writes, including status-only updates', async () => {
  const { WebsiteText } = await import('../src/collections/WebsiteText')
  const validate = WebsiteText.hooks!.beforeValidate![0]
  const calls = [
    { locale: 'en', page: 'consent', data: { copy: { 'consent.title': 'New title' } }, allowed: true },
    { locale: 'kh', page: 'consent', data: { copy: { 'consent.title': 'Other copy' } }, allowed: false },
    { locale: 'cn', page: 'privacy-policy', data: { _status: 'published' }, allowed: false },
    { locale: 'all', page: 'warranty', data: { copy: { 'warranty.terms': null } }, allowed: false },
    { locale: 'kh', page: 'pricing', data: { copy: { 'pricing.stat.savingsValue': '65%' } }, allowed: true },
  ]
  for (const { locale, page, data, allowed } of calls) {
    const run = () => validate({ req: { locale }, data, originalDoc: { page } } as unknown as Parameters<typeof validate>[0])
    if (allowed) assert.deepEqual(await run(), data)
    else assert.throws(run, error => {
      assert.match(JSON.stringify(error), /English/)
      return true
    })
  }
})

test('validates Chinese pricing counts against the current locale and compatible legacy placeholders', async () => {
  const { validateWebsiteCopy, websiteTextPage } = await import('../src/lib/website-text')
  const bundled = websiteTextPage('pricing')?.fields.find(field => field.key === 'pricing.itemCount')
  assert.equal(bundled?.defaults?.cn, '{count}项治疗')
  const validate = (value: unknown, locale: string) => validateWebsiteCopy('pricing', { 'pricing.itemCount': value }, locale)
  assert.equal(validate(bundled?.defaults?.cn, 'cn'), true)
  assert.equal(validate('合计 {count} 项疗程', 'cn'), true)
  assert.equal(validate(bundled?.english, 'cn'), true)
  assert.equal(typeof validate('合计 {total} 项疗程', 'cn'), 'string')
  assert.equal(typeof validate('合计 {count, number} 项疗程', 'cn'), 'string')
  assert.equal(typeof validate('合计 {count} 项疗程', 'en'), 'string')
})


test('Announcement is disabled by default and requires a trusted image and description when enabled', async () => {
  const { validateWebsiteCopy, websiteTextPage } = await import('../src/lib/website-text')
  const page = websiteTextPage('announcement')
  assert.equal(page?.shared, true)
  assert.equal(page?.path, '/')
  assert.equal(page?.fields.find(field => field.key === 'announcement.enabled')?.english, 'false')
  const disabled = { 'announcement.enabled': 'false', 'announcement.imageUrl': '', 'announcement.imageAlt': '' }
  const withImage = { ...disabled, 'announcement.enabled': 'true', 'announcement.imageUrl': '/images/announcement.png' }
  assert.equal(validateWebsiteCopy('announcement', disabled), true)
  assert.equal(validateWebsiteCopy('announcement', { ...withImage, 'announcement.imageAlt': 'Happy New Year from Roomchang' }), true)
  assert.match(String(validateWebsiteCopy('announcement', { ...disabled, 'announcement.enabled': 'true' })), /Choose an announcement image/)
  assert.match(String(validateWebsiteCopy('announcement', { ...withImage, 'announcement.imageAlt': '   ' })), /Enter alt text/)
  assert.match(String(validateWebsiteCopy('announcement', { ...disabled, 'announcement.imageUrl': 'https://outside.example/banner.png' })), /supported Roomchang HTTPS image URL/)
  assert.match(String(validateWebsiteCopy('announcement', { ...disabled, 'announcement.enabled': 'yes' })), /choose on or off/)
  assert.match(String(validateWebsiteCopy('announcement', { ...disabled, 'announcement.enabled': true })), /Invalid text field/)
})
