import { useLayoutEffect } from 'react'
import { Link, Navigate, NavLink, Outlet, useLocation, useOutletContext } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { api, type AccountPortal, type MarketplaceItem, type PortalApiKey } from '@/lib/api'
import { anchorRoute, readinessChecklist, type ReadinessItem } from '@/lib/account.ts'
import { fa } from '@/lib/format'
import { useLanguage } from '@/i18n/useLanguage.ts'
import type { StringKey } from '@/i18n/fa.ts'

import './account.css'

/**
 * The account shell (phase 1).
 *
 * The account used to be one long page with a jump bar; it is seven routes
 * now (`/account`, `profile`, `security`, `security/keys`, `usage`, `data`,
 * `preferences` -- section F of the execution plan). This layout owns exactly
 * what every route shares:
 *
 * - the `['portal']` query, fetched once and shared through the router
 *   context, so moving between sub-pages never refetches;
 * - the sticky sub-navigation with `aria-current="page"` on the live route;
 * - the low-credit banner, which is account-wide and points at the ledger;
 * - the legacy-anchor redirect: `#keys`, `#ledger`, `#appearance` and friends
 *   predate the split and still land, via `anchorRoute` in `lib/account.ts`.
 *
 * The sub-pages themselves stay dumb: they read the context and render their
 * own sections.
 */

export interface AccountOutlet {
  portal: AccountPortal
  keys: PortalApiKey[]
  packs: MarketplaceItem[]
  readiness: ReadinessItem[]
}

export function useAccountPortal(): AccountOutlet {
  return useOutletContext<AccountOutlet>()
}

const NAV: ReadonlyArray<{ to: string; key: StringKey; end?: boolean }> = [
  { to: '/account', key: 'account.nav.overview', end: true },
  { to: '/account/profile', key: 'account.nav.profile' },
  { to: '/account/security', key: 'account.nav.security', end: true },
  { to: '/account/security/keys', key: 'account.nav.keys' },
  { to: '/account/usage', key: 'account.nav.usage' },
  { to: '/account/data', key: 'account.nav.data' },
  { to: '/account/preferences', key: 'account.nav.preferences' },
]

function SubNav() {
  const { t } = useLanguage()
  return (
    // Sticky, horizontally scrollable on a phone: the live section is marked
    // with `aria-current="page"` (NavLink sets it) and styled by `.acc-nav`.
    <nav className="acc-nav" aria-label={t('account.nav.label')}>
      {NAV.map(({ to, key, end }) => (
        <NavLink key={to} to={to} {...(end ? { end: true } : {})}>
          {t(key)}
        </NavLink>
      ))}
    </nav>
  )
}

export function AccountLayout() {
  const { t, dir } = useLanguage()
  const location = useLocation()
  const portal = useQuery({ queryKey: ['portal'], queryFn: api.accountPortal })

  // The window is the scroller (the shell adds no inner overflow), so a route
  // change starts at the top -- unless a hash is present, where the browser's
  // own anchor scroll already does the right thing.
  const pathname = location.pathname
  const hash = location.hash
  useLayoutEffect(() => {
    if (!hash) window.scrollTo(0, 0)
  }, [pathname, hash])

  if (portal.isPending) {
    return (
      <main className="page" dir={dir}>
        <div className="grid gap-4">
          <div className="skeleton" style={{ height: 160 }} />
          <div className="skeleton" style={{ height: 220 }} />
        </div>
      </main>
    )
  }

  if (portal.isError) {
    return (
      <main className="page" dir={dir}>
        <p role="alert" className="alert alert-error">
          {t('account.loadFailed')}
        </p>
      </main>
    )
  }

  // Old `#anchors` map to the route that owns the section now. A hash that
  // already points at this route's own section is left alone so the browser
  // scrolls; anything else navigates (replace, so Back stays honest).
  const target = anchorRoute(hash)
  if (target) {
    const targetPath = target.split('#')[0]
    if (targetPath !== pathname) return <Navigate to={target} replace />
  }

  const data = portal.data
  const keys = (data.api_keys ?? []) as PortalApiKey[]
  const packs = (data.marketplace ?? []) as MarketplaceItem[]
  const counts = data.overview.counts
  const emailVerified = data.overview.account.email_verified ?? null
  const readiness = readinessChecklist({ emailVerified, books: counts.books, completedJobs: counts.completed_jobs })

  return (
    <main className="page" dir={dir}>
      <SubNav />

      {data.wallet?.low ? (
        <div role="status" className="alert alert-warning mb-4">
          <strong>{t('account.wallet.title')}</strong>{' '}
          {t('account.wallet.body', {
            balance: fa(data.wallet.balance),
            threshold: fa(data.wallet.threshold),
          })}{' '}
          <Link to="/account/usage">{t('account.wallet.ledgerLink')}</Link>
        </div>
      ) : null}

      <Outlet
        context={{ portal: data, keys, packs, readiness } satisfies AccountOutlet}
      />
    </main>
  )
}
