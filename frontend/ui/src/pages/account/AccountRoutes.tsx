import { Navigate, Route, Routes } from 'react-router-dom'
import { AccountLayout } from '@/pages/AccountLayout'
import { AccountOverviewPage } from '@/pages/account/AccountOverviewPage'
import {
  AccountDataPage,
  AccountKeysPage,
  AccountPreferencesPage,
  AccountProfilePage,
  AccountSecurityPage,
  AccountUsagePage,
} from '@/pages/account/AccountSubPages'

/**
 * The `/account` route tree, declared once.
 *
 * `App.tsx` mounts this under `RequireAuth` via `/account/*`; the render and
 * contrast scripts mount it directly, so what the audit walks is exactly what
 * the browser runs. The layout route is pathless on purpose: inside a
 * descendant tree the parent has already consumed `/account`, so a `path="/"`
 * child is the absolute root and matches nothing (verified against
 * react-router 7). Paths are relative. Seven destinations (execution plan,
 * section F), each openable by URL, refresh-safe, no local tab state; any
 * other path under the prefix lands back on the overview instead of a blank
 * screen.
 */
export function AccountRoutes() {
  return (
    <Routes>
      <Route element={<AccountLayout />}>
        <Route index element={<AccountOverviewPage />} />
        <Route path="profile" element={<AccountProfilePage />} />
        <Route path="security" element={<AccountSecurityPage />} />
        <Route path="security/keys" element={<AccountKeysPage />} />
        <Route path="usage" element={<AccountUsagePage />} />
        <Route path="data" element={<AccountDataPage />} />
        <Route path="preferences" element={<AccountPreferencesPage />} />
        <Route path="*" element={<Navigate to="/account" replace />} />
      </Route>
    </Routes>
  )
}
