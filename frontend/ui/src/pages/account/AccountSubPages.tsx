/**
 * The account sub-pages (phase 1, section F).
 *
 * One file, seven thin route components: each reads the shared portal from
 * the layout context and renders its own sections -- one responsibility per
 * destination, no refetch on navigation. The route tree that mounts them
 * lives in `AccountRoutes.tsx`; `AccountRoutes` is also what the render and
 * contrast scripts mount, so the audit walks the same tree the browser does.
 */
import { useAccountPortal } from '@/pages/AccountLayout'
import { PageHead } from '@/components/account/shared'
import { IdentityPanel, ProfilePanel } from '@/components/account/IdentityPanels'
import { KeysPanel, SecurityPanel } from '@/components/account/SecurityPanels'
import { CheckoutPanel } from '@/components/account/CheckoutPanel'
import { LedgerPanel, StoragePanel, UsagePanel } from '@/components/account/UsagePanels'
import { DataPanel, PacksPanel } from '@/components/account/ContentPanels'
import { AppearancePanel, SetupPanel } from '@/components/account/PreferencePanels'
import { useLanguage } from '@/i18n/useLanguage.ts'

export function AccountProfilePage() {
  const { t } = useLanguage()
  const { portal } = useAccountPortal()
  const account = portal.overview.account
  return (
    <>
      <PageHead title={t('account.nav.profile')} note={t('account.page.profile')} />
      <div className="mb-4">
        <ProfilePanel account={account} />
      </div>
      <div className="mb-4">
        <IdentityPanel account={account} />
      </div>
    </>
  )
}

export function AccountSecurityPage() {
  const { t } = useLanguage()
  return (
    <>
      <PageHead title={t('account.nav.security')} note={t('account.page.security')} />
      <div className="mb-4">
        <SecurityPanel />
      </div>
    </>
  )
}

export function AccountKeysPage() {
  const { t } = useLanguage()
  const { keys } = useAccountPortal()
  return (
    <>
      <PageHead title={t('account.nav.keys')} note={t('account.page.keys')} />
      <div className="mb-4">
        <KeysPanel keys={keys} />
      </div>
    </>
  )
}

export function AccountUsagePage() {
  const { t } = useLanguage()
  const { portal } = useAccountPortal()
  return (
    <>
      <PageHead title={t('account.nav.usage')} note={t('account.page.usage')} />
      <div className="mb-4">
        {/* Phase 3: renders only when the deployment enables crypto checkout. */}
        <CheckoutPanel portal={portal} />
      </div>
      <div className="mb-4">
        <UsagePanel counts={portal.overview.counts} />
      </div>
      <div className="mb-4">
        <StoragePanel />
      </div>
      <div className="mb-4">
        <LedgerPanel enabled={portal.capabilities?.ledger ?? false} />
      </div>
    </>
  )
}

export function AccountDataPage() {
  const { t } = useLanguage()
  const { packs, portal } = useAccountPortal()
  return (
    <>
      <PageHead title={t('account.nav.data')} note={t('account.page.data')} />
      <div className="mb-4">
        <DataPanel />
      </div>
      <div className="mb-4">
        <PacksPanel fallback={packs} canPurchase={portal.capabilities?.marketplace_purchase ?? false} />
      </div>
    </>
  )
}

export function AccountPreferencesPage() {
  const { t } = useLanguage()
  const { portal } = useAccountPortal()
  return (
    <>
      <PageHead title={t('account.nav.preferences')} note={t('account.page.preferences')} />
      <div className="mb-4">
        <AppearancePanel />
      </div>
      <div className="mb-4">
        <SetupPanel canManage={portal.capabilities?.provider_settings ?? false} />
      </div>
    </>
  )
}
