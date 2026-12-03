export type NavigationGroup = {
  label: string
  items: { label: string; href: string; id: string }[]
}

export const isNavigationItemActive = (pathname: string, href: string, search = ''): boolean => {
  const target = new URL(href, 'https://cms.invalid')
  if (pathname !== target.pathname && !pathname.startsWith(`${target.pathname}/`)) return false
  const searchParams = new URLSearchParams(search)
  if (target.pathname.endsWith('/collections/website-text')) {
    return target.searchParams.get('contentPage') === searchParams.get('contentPage')
  }
  const statPage = target.searchParams.get('statPage')
  return !statPage || searchParams.get('statPage') === statPage
}
