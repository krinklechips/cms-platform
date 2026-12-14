export const DENTAL_MODULE = 'dental-website'
export const DENTAL_PAGES = 'dental-page-copy'
export const DENTAL_PRODUCTS = 'dental-products'

export const dentalCategories = [
  ['chairs-units', 'Dental chairs and units'],
  ['imaging', 'Imaging'],
  ['sterilization', 'Sterilization'],
  ['water-filtration', 'Water filtration'],
  ['handpieces-small-equipment', 'Handpieces and small equipment'],
  ['materials-consumables', 'Materials and consumables'],
  ['orthodontic-consumables', 'Orthodontic consumables'],
] as const

export const dentalPageOptions = [
  { value: '/', label: 'Home' },
  { value: '/products', label: 'Products overview' },
  ...dentalCategories.map(([category, label]) => ({ value: `/products/${category}`, label })),
]

const workspaces = {
  topline: {
    name: 'Topline Dental Concept',
    cmsHost: 'topline.serviettelab.com',
    siteUrl: 'https://www.toplinedental.com.my',
    origins: ['https://www.toplinedental.com.my', 'https://toplinedental.com.my', 'https://toplinedental.vercel.app'],
    envPrefix: 'TOPLINE',
  },
  macadent: {
    name: 'Macadent',
    cmsHost: 'macadent.serviettelab.com',
    siteUrl: 'https://macadent.com.my',
    origins: ['https://macadent.com.my', 'https://www.macadent.com.my', 'https://macadent.vercel.app'],
    envPrefix: 'MACADENT',
  },
} as const

export function getDentalWorkspace(slug?: string | null) {
  if (slug === 'topline' || slug === 'toplinedental') return workspaces.topline
  if (slug === 'macadent') return workspaces.macadent
  return null
}

export const dentalCollections = [DENTAL_PAGES, DENTAL_PRODUCTS] as const
