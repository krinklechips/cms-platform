import englishCopy from './meanpack-interface-copy.json'

type InterfaceKey = keyof typeof englishCopy

const labels: Partial<Record<InterfaceKey, string>> = {
  brandHome: 'Home link accessibility label',
  navPrimary: 'Primary navigation accessibility label',
  navOpen: 'Open navigation',
  navClose: 'Close navigation',
  galleryOpen: 'Open image',
  contactFacebook: 'Facebook link accessibility label',
  facilityPhotoLabel: 'Photography note label',
  channelWhatsApp: 'WhatsApp',
  channelTelegram: 'Telegram',
  channelFacebook: 'Facebook',
}

const labelFor = (key: InterfaceKey) => labels[key] ?? key
  .replace(/^nav([A-Z])/, 'navigation$1')
  .replace(/([A-Z])/g, (_, letter: string) => ` ${letter.toLowerCase()}`)
  .replace(/^./, letter => letter.toUpperCase())

const sections = [
  { heading: 'Site title and navigation', keys: /^(site|skip|brand|language|nav|partnerAction)/ },
  { heading: 'Footer and contact links', keys: /^(footer|channel|contact)/ },
  { heading: 'Orchard, packhouse and products', keys: /^(journey|packhouse|process|facility|cropImage|productEnquiry)/ },
  { heading: 'Gallery', keys: /^gallery/ },
  { heading: 'Enquiry form and messages', keys: /^(field|selectCrop|otherCrop|.*Placeholder$|prepareEnquiry|formPrivacy|enquiry|chooseEnquiry)/ },
  { heading: 'Privacy, page not found and preview', keys: /^(privacy|notFound|preview)/ },
]

const copyKeys = Object.keys(englishCopy) as InterfaceKey[]
const fields = copyKeys.map(key => ({ key, label: labelFor(key), english: englishCopy[key] }))

export const meanpackInterfaceSections = sections.map(({ heading, keys }) => ({
  heading,
  fields: fields.filter(field => keys.test(field.key)),
}))

const placeholderPattern = /\{[a-z]+\}/gi
const placeholders = (value: string) => (value.match(placeholderPattern) ?? []).sort().join(' ')

export function validateMeanpackInterface(value: unknown, complete = false): true | string {
  const copy = value == null ? {} : value
  if (typeof copy !== 'object' || Array.isArray(copy) || ![Object.prototype, null].includes(Object.getPrototypeOf(copy))) {
    return 'Shared website text must be a map of text entries.'
  }
  for (const [key, text] of Object.entries(copy)) {
    if (!Object.hasOwn(englishCopy, key) || typeof text !== 'string') return `Invalid shared text entry “${key}”.`
    const knownKey = key as InterfaceKey
    if (!text.trim()) continue
    const expected = placeholders(englishCopy[knownKey])
    if (placeholders(text) !== expected || /[{}]/.test(text.replace(placeholderPattern, ''))) {
      return expected
        ? `Keep these placeholders in “${labelFor(knownKey)}” exactly as shown: ${expected}.`
        : `Remove the placeholder formatting from “${labelFor(knownKey)}”.`
    }
  }
  if (complete) {
    const missing = fields.filter(({ key }) => !Object.hasOwn(copy, key) || !(copy as Record<InterfaceKey, string>)[key].trim())
    if (missing.length) {
      const examples = missing.slice(0, 3).map(field => field.label).join(', ')
      return `Complete the ${missing.length} missing shared text ${missing.length === 1 ? 'entry' : 'entries'} before publishing. Missing examples include ${examples}.`
    }
  }
  return true
}
