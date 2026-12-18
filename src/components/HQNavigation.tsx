'use client'

import React from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'

export const HQNavigation = ({ links }: { links: [string, string][] }) => {
  const pathname = usePathname()?.replace(/\/$/, '')

  return (
    <nav className="cms-hq-nav" aria-label="Platform navigation">
      <ul>
        {links.map(([label, href]) => {
          const active = pathname === href || (href !== '/admin' && pathname?.startsWith(`${href}/`))
          return (
            <li key={href}>
              <Link href={href} prefetch={false} aria-current={active ? 'page' : undefined}>{label}</Link>
            </li>
          )
        })}
      </ul>
      <Link className="cms-hq-nav__logout" href="/admin/logout" prefetch={false}>Log out</Link>
    </nav>
  )
}
