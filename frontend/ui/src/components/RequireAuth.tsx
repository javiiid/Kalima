import { useQuery } from '@tanstack/react-query'
import { Navigate, useLocation } from 'react-router-dom'
import type { ReactNode } from 'react'
import { api } from '@/lib/api'
import { safeNextPath } from '@/lib/password.ts'
import { useLanguage } from '@/i18n/useLanguage.ts'

/**
 * Route guard for surfaces that must never render without a session.
 *
 * The backend answers 401 on every `/api/account/*` route without a valid
 * session (execution plan phase 0-1); this is the client half. It reads the
 * same `authMe` answer the chrome already caches under `['auth', 'me']`,
 * holds a skeleton while that answer is pending, and bounces an anonymous
 * visitor to `/login?next=…` — the target passes through `safeNextPath`, so
 * the bounce can only ever land back inside the app. Failing closed is the
 * point: no proven session, no account surface.
 */
export function RequireAuth({ children }: { children: ReactNode }): React.JSX.Element {
  const { dir, t } = useLanguage()
  const location = useLocation()
  const query = useQuery({
    queryKey: ['auth', 'me'],
    queryFn: () => api.authMe(),
    retry: false,
    staleTime: 60_000,
  })

  if (query.isPending) {
    return (
      <main className="page" dir={dir} aria-busy="true">
        <h1>{t('account.sessionCheck')}</h1>
        <div className="skeleton mt-5" style={{ height: 320 }} />
      </main>
    )
  }

  if (query.isError) {
    const next = safeNextPath(`${location.pathname}${location.search}`)
    return <Navigate to={next ? `/login?next=${encodeURIComponent(next)}` : '/login'} replace />
  }

  return <>{children}</>
}
