export type NavigationGroup = {
  label: string
  items: { label: string; href: string; id: string; sameDocument?: boolean }[]
  standalone?: true
}

export const legalPagesList = 'legal-pages'
export const legalPages = [
  { page: 'privacy-policy', label: 'Privacy Policy' },
  { page: 'terms-of-service', label: 'Terms of Service' },
  { page: 'cookie-policy', label: 'Cookie Policy' },
  { page: 'disclaimer', label: 'Disclaimer' },
  { page: 'booking-policy', label: 'Booking & Cancellation Policy' },
]

export const isNavigationItemActive = (pathname: string, href: string, search = ''): boolean => {
  const target = new URL(href, 'https://cms.invalid')
  if (pathname !== target.pathname && !pathname.startsWith(`${target.pathname}/`)) return false
  const searchParams = new URLSearchParams(search)
  if (target.pathname.endsWith('/collections/website-text')) {
    const currentPage = searchParams.get('contentPage')
    const targetPage = target.searchParams.get('contentPage')
    return targetPage === currentPage || (targetPage === legalPagesList && legalPages.some(({ page }) => page === currentPage))
  }
  if (target.pathname.includes('/collections/meanpack-websites/')) {
    const page = target.searchParams.get('meanpackPage')
    return pathname === target.pathname && page === searchParams.get('meanpackPage') &&
      (page !== null || target.searchParams.get('meanpackSection') === searchParams.get('meanpackSection'))
  }
  const statPage = target.searchParams.get('statPage')
  return !statPage || searchParams.get('statPage') === statPage
}
