/**
 * The account overview (`/account`, the index route).
 *
 * Section F: name, plan, credits, the next action -- then the facts. Reading
 * activity sits at the very end: the product's success metric is a translated
 * book, so it must not push the translation facts down the page.
 */
import { useAccountPortal } from '@/pages/AccountLayout'
import { useLanguage } from '@/i18n/useLanguage.ts'
import { Hero } from '@/components/account/Hero'
import { ReadinessPanel } from '@/components/account/ReadinessPanel'
import { Tile } from '@/components/account/shared'
import { ActivityPanel, PublisherPanel } from '@/components/account/ContentPanels'

function Tiles() {
  const { t } = useLanguage()
  const { portal } = useAccountPortal()
  const { counts } = portal.overview
  return (
    <div className="acc-tiles">
      <Tile
        to="/library"
        label={t('account.work.books')}
        value={counts.books}
        hint={t('account.tiles.booksHint')}
      />
      <Tile
        to="/jobs"
        label={t('account.work.jobs')}
        value={counts.jobs}
        hint={t('account.tiles.jobsHint')}
      />
      <Tile
        to="/jobs"
        label={t('account.work.done')}
        value={counts.completed_jobs}
        hint={t('account.tiles.doneHint')}
      />
      <Tile
        to="/library"
        label={t('account.work.glossaries')}
        value={counts.glossaries}
        hint={t('account.tiles.glossariesHint')}
      />
    </div>
  )
}

export function AccountOverviewPage() {
  const { portal, readiness } = useAccountPortal()

  return (
    <>
      <Hero portal={portal} readiness={readiness} />

      <div className="mb-4">
        <ReadinessPanel items={readiness} />
      </div>

      <div className="mb-4">
        <Tiles />
      </div>

      <div className="mb-4">
        <PublisherPanel publisher={portal.publisher} />
      </div>

      {/* Last, deliberately: reading is a by-product, not the product. */}
      <div className="mb-4">
        <ActivityPanel />
      </div>
    </>
  )
}
