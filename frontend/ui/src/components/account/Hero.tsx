/**
 * The identity band on the account overview.
 *
 * Name, plan, credits, the verification badge and the readiness ring, plus the
 * one next action. Phase 1: this band lives on `/account` alone -- the sub-
 * pages open with a plain `PageHead`, so a reader deep in the keys page is not
 * scrolled past four screens of identity every time.
 */
import { Link } from 'react-router-dom'
import type { AccountPortal } from '@/lib/api'
import { fa, faDate } from '@/lib/format'
import { initials, nextAction, readinessPercent, type ReadinessItem } from '@/lib/account.ts'
import { useLanguage } from '@/i18n/useLanguage.ts'
import { Glyph } from '@/components/Glyph'
import { ReadinessRing } from './shared'
import { NEXT_KEY } from '@/lib/accountLabels.ts'

export function Hero({
  portal,
  readiness,
}: {
  portal: AccountPortal
  readiness: ReadinessItem[]
}) {
  const { t, lang } = useLanguage()
  const { account, plan } = portal.overview
  const name = account.display_name || t('account.work.localUser')
  const percent = readinessPercent(readiness)
  const action = nextAction({
    emailVerified: account.email_verified ?? null,
    books: portal.overview.counts.books,
    activeProjects: portal.publisher?.active_projects ?? 0,
    completedJobs: portal.overview.counts.completed_jobs,
  })

  return (
    <section id="acc-top" className="acc-hero acc-section" aria-labelledby="acc-hero-name">
      <div className="acc-hero-main">
        <div className="acc-avatar" aria-hidden="true">
          {initials(name)}
        </div>
        <div className="min-w-0">
          <p className="acc-hero-eyebrow">{t('account.hero.greeting', { name })}</p>
          <h1 id="acc-hero-name" className="acc-hero-name">
            {name}
          </h1>
          <p className="acc-hero-meta">{account.email || t('account.hero.noEmail')}</p>
          <div className="acc-hero-badges">
            <span className="badge">{lang === 'fa' ? plan.name_fa : plan.name_en}</span>
            <span className="badge">
              {t('account.hero.memberSince', { date: faDate(account.created_at) })}
            </span>
            <span className="badge">
              {t('account.hero.credits', { count: fa(account.credit_balance) })}
            </span>
            {/* Phase 0-2: the verification badge. Absent (older backend) means
                unknown, and an unknown state earns no badge rather than a
                false warning. */}
            {account.email_verified === false ? (
              <span className="badge badge-warning">{t('account.identity.unverified')}</span>
            ) : account.email_verified === true ? (
              <span className="badge badge-success">{t('account.identity.verified')}</span>
            ) : null}
          </div>
        </div>
      </div>
      <div className="acc-hero-side">
        <ReadinessRing percent={percent} caption={t('account.readiness.short')} />
        <div className="acc-hero-cta">
          <div className="acc-hero-actions">
            <Link to={action.to} className="btn acc-hero-primary">
              {t(NEXT_KEY[action.id].cta)}
              <Glyph name="arrow" size={16} className="acc-arrow" />
            </Link>
            <Link to="/account/preferences" className="btn btn-secondary">
              {t('account.hero.settings')}
            </Link>
          </div>
          <p className="acc-hero-hint">{t(NEXT_KEY[action.id].hint)}</p>
        </div>
      </div>
    </section>
  )
}
