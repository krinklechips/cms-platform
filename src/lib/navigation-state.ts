export type NavigationGroup = {
  label: string
  items: { label: string; href: string; id: string; sameDocument?: boolean }[]
}

export const isNavigationItemActive = (pathname: string, href: string, search = ''): boolean => {
  const target = new URL(href, 'https://cms.invalid')
  if (pathname !== target.pathname && !pathname.startsWith(`${target.pathname}/`)) return false
  const searchParams = new URLSearchParams(search)
  if (target.pathname.endsWith('/collections/website-text')) {
    return target.searchParams.get('contentPage') === searchParams.get('contentPage')
  }
  if (target.pathname.includes('/collections/meanpack-websites/')) {
    const page = target.searchParams.get('meanpackPage')
    return pathname === target.pathname && page === searchParams.get('meanpackPage') &&
      (page !== null || target.searchParams.get('meanpackSection') === searchParams.get('meanpackSection'))
  }
  const statPage = target.searchParams.get('statPage')
  return !statPage || searchParams.get('statPage') === statPage
}
