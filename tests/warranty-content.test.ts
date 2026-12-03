import assert from 'node:assert/strict'
import { test } from 'node:test'
import { WARRANTY_LIMITS, validateWarrantyTerms, type WarrantyTerms } from '../src/lib/warranty-content'

const terms: WarrantyTerms = {
  intro: '  Fixture introduction.\n',
  coverageRows: [
    { treatment: 'First fixture', coverage: 'Coverage 1', period: '3 years' },
    { treatment: 'Second fixture', coverage: 'Coverage 2', period: '1 year' },
  ],
  covered: ['First item', 'Second item'],
  notCovered: ['An excluded item'],
  validityConditions: ['A condition'],
  validityNote: null,
  postWarrantyIntro: null,
  postWarrantyBenefit: null,
  postWarrantyTerms: [],
  limitationOfLiability: null,
  nonTransferability: null,
  clinicalAssessment: null,
  contactEmail: 'warranty@example.test',
  contactWebsite: 'www.example.test',
  contactPhone: '+855 00 00 0000',
  discrepancyNote: '',
}

test('warranty validation preserves whitespace, row order, empty values and intentional null', () => {
  const before = structuredClone(terms)
  assert.equal(validateWarrantyTerms(Object.freeze(terms)), true)
  assert.deepEqual(terms, before)
  assert.equal(validateWarrantyTerms(null), true)
  assert.equal(validateWarrantyTerms({ ...terms, contactWebsite: 'https://example.test/warranty?lang=en' }), true)
})

test('warranty validation rejects unrecognized, inherited and accessor properties', () => {
  const ownProto = JSON.parse(`{"__proto__":{"unexpected":true},${JSON.stringify(terms).slice(1)}`)
  const constructorRow = { ...terms.coverageRows[0], constructor: 'Unexpected' }
  const accessor = Object.defineProperty({ ...terms }, 'intro', { get() { throw new Error('Getter called') } })
  for (const input of [undefined, {}, { ...terms, unexpected: null }, Object.create(terms), ownProto,
    { ...terms, coverageRows: [constructorRow] }, accessor,
    { ...terms, covered: [1] }, { ...terms, validityConditions: Array(1) },
    { ...terms, postWarrantyTerms: Object.assign(['One'], { extra: 'value' }) }]) {
    assert.equal(typeof validateWarrantyTerms(input), 'string')
  }
})

test('warranty validation bounds paragraphs and repeated content', () => {
  for (const input of [
    { ...terms, intro: 'a'.repeat(WARRANTY_LIMITS.paragraph + 1) },
    { ...terms, covered: ['a'.repeat(WARRANTY_LIMITS.item + 1)] },
    { ...terms, coverageRows: Array.from({ length: WARRANTY_LIMITS.entries + 1 }, () => terms.coverageRows[0]) },
  ]) assert.equal(typeof validateWarrantyTerms(input), 'string')
})

test('warranty validation rejects unsafe and malformed contact values', () => {
  for (const input of [
    { ...terms, contactWebsite: 'javascript:alert(1)' },
    { ...terms, contactWebsite: 'data:text/html,test' },
    { ...terms, contactWebsite: '//example.test' },
    { ...terms, contactWebsite: 'https://user@example.test' },
    { ...terms, contactWebsite: 'https://example.test\n' },
    { ...terms, contactEmail: 'mailto:warranty@example.test' },
    { ...terms, contactEmail: 'warranty@example.test?bcc=other@example.test' },
    { ...terms, contactEmail: 'warranty@example.test\n' },
    { ...terms, contactPhone: 'tel:+85500000000' },
  ]) assert.equal(typeof validateWarrantyTerms(input), 'string')
})
