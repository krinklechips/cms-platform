'use client'

import React from 'react'
import { ChevronIcon, Link, useNav } from '@payloadcms/ui'
import { usePathname, useSearchParams } from 'next/navigation'
import { isNavigationItemActive, type NavigationGroup } from '@/lib/navigation-state'

export type TenantNavigationGroup = NavigationGroup

export const TenantNavigation = ({ groups, footer, environment }: {
  groups: TenantNavigationGroup[]
  footer?: React.ReactNode
  environment?: { label: string; description: string }
}) => {
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const search = searchParams.toString()
  const locale = searchParams.get('locale')
  const { navOpen, navRef, hydrated, shouldAnimate, setNavOpen } = useNav()
  const isActive = (href: string) => isNavigationItemActive(pathname, href, search)
  const closeMobileSidebar = () => {
    if (window.matchMedia('(max-width: 1024px)').matches) setNavOpen(false)
  }
  return (
    <aside id="cms-tenant-navigation" className={`nav cms-tenant-nav${navOpen ? ' nav--nav-open' : ''}${hydrated ? ' nav--nav-hydrated' : ''}${shouldAnimate ? ' nav--nav-animate' : ''}`} inert={!navOpen || undefined}>
      <div className="nav__scroll" ref={navRef}>
        <nav className="nav__wrap" aria-label="Website content">
          <p className="cms-nav-environment" title={environment?.description ?? 'CMS publishing updates the preview website, not roomchang.com.'}>{environment?.label ?? 'Preview workspace'}</p>
          <Link className="cms-overview-link" href="/admin" prefetch={false} aria-current={pathname === '/admin' ? 'page' : undefined}>Overview</Link>
          {groups.map((group) => {
            const active = group.items.some((item) => isActive(item.href))
            const [firstItem] = group.items
            if (group.standalone && firstItem) {
              return <Link
                key={firstItem.id}
                id={firstItem.id}
                className={`nav__link cms-nav-standalone${active ? ' cms-nav-link--active' : ''}`}
                href={firstItem.href}
                prefetch={false}
                aria-current={active ? 'page' : undefined}
                onClick={closeMobileSidebar}
              >{firstItem.label}</Link>
            }
            return (
              <details className="cms-nav-group" key={`${group.label}:${active}`} open={active || undefined}>
                <summary>{group.label}<ChevronIcon /></summary>
                <div>
                  {group.items.map((item) => {
                    const target = item.sameDocument ? new URL(item.href, 'https://cms.invalid') : null
                    const activeItem = isActive(item.href)
                    const itemProps = {
                      id: item.id,
                      className: `nav__link${activeItem ? ' cms-nav-link--active' : ''}`,
                      'aria-current': activeItem ? 'page' as const : undefined,
                    }
                    if (target?.pathname === pathname) {
                      if (locale) target.searchParams.set('locale', locale)
                      else target.searchParams.delete('locale')
                      // This switches the view of the open form. Keep Payload's
                      // leave-without-saving guard on real navigation links.
                      return <button
                        key={item.id}
                        {...itemProps}
                        type="button"
                        onClick={() => {
                          const next = target.pathname + target.search
                          if (next !== window.location.pathname + window.location.search) {
                            window.history.pushState(null, '', next)
                          }
                          closeMobileSidebar()
                        }}
                      >{item.label}</button>
                    }
                    return <Link key={item.id} {...itemProps} href={item.href} prefetch={false} onClick={closeMobileSidebar}>
                      {item.label}
                    </Link>
                  })}
                </div>
              </details>
            )
          })}
          {footer}
          <div className="cms-nav-footer">
            <Link href="/admin/account" prefetch={false}>My account</Link>
            <Link href="/admin/logout" prefetch={false}>Log out</Link>
          </div>
        </nav>
      </div>
    </aside>
  )
}
