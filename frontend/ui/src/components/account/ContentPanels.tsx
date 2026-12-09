/**
 * Content panels: reading activity, publisher summary, packs, data export.
 *
 * Phase 1 placement: reading activity sits at the *end* of the account
 * overview (section F) -- the product's success metric is a translated book,
 * so it must not sit above the facts. Packs and the data export share
 * `/account/data`; the publisher summary stays on the overview where the
 * server includes one.
 */
import { useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, type MarketplaceItem, type PublisherOverview } from '@/lib/api'
import { fa } from '@/lib/format'
import { fillReadingSeries } from '@/lib/account.ts'
import { useLanguage } from '@/i18n/useLanguage.ts'
import { Glyph } from '@/components/Glyph'
import { Section, Readout } from './shared'
import { kindLabel, PACK_KINDS } from '@/lib/accountLabels.ts'

/* ------------------------------------------------------------------ */
/* Reading activity                                                    */
/* ------------------------------------------------------------------ */

/**
 * A daily reading goal, stored in this browser.
 *
 * There is no per-user settings row for a reader goal yet, so this is a client
 * preference (`localStorage`), not a server fact -- and it is labelled as such
 * rather than pretending to sync. `today` is the last point of the 30-day
 * series, so the bar reflects real pages read today.
 */
const READING_GOAL_KEY = 'kalima-reading-goal'

function readStoredGoal(): number {
  try {
    const value = Number(localStorage.getItem(READING_GOAL_KEY))
    return Number.isFinite(value) && value > 0 ? Math.round(value) : 0
  } catch {
    return 0
  }
}

function ReadingGoal({ today }: { today: number }) {
  const { t } = useLanguage()
  const [goal, setGoal] = useState<number>(readStoredGoal)
  const [draft, setDraft] = useState<string>(() => {
    const stored = readStoredGoal()
    return stored > 0 ? String(stored) : ''
  })

  function save(event: FormEvent): void {
    event.preventDefault()
    const value = Math.max(0, Math.round(Number(draft) || 0))
    setGoal(value)
    try {
      if (value > 0) localStorage.setItem(READING_GOAL_KEY, String(value))
      else localStorage.removeItem(READING_GOAL_KEY)
    } catch {
      /* Private mode: the goal simply will not persist; the bar still works. */
    }
  }

  const pct = goal > 0 ? Math.min(100, Math.round((today / goal) * 100)) : 0

  return (
    <form className="acc-goal" onSubmit={save}>
      <div className="acc-goal-head">
        <span className="acc-goal-label">{t('account.goal.label')}</span>
        {goal > 0 ? (
          <span className="acc-goal-count" dir="ltr">
            {fa(today)} / {fa(goal)}
          </span>
        ) : null}
      </div>
      {goal > 0 ? (
        <div
          className="acc-goal-track"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={goal}
          aria-valuenow={Math.min(today, goal)}
          aria-label={t('account.goal.aria')}
        >
          <span className="acc-goal-fill" style={{ width: `${pct}%` }} data-done={today >= goal} />
        </div>
      ) : (
        <p className="acc-goal-hint">{t('account.goal.hint')}</p>
      )}
      <div className="acc-goal-form">
        <label className="sr-only" htmlFor="reading-goal-input">
          {t('account.goal.input')}
        </label>
        <input
          id="reading-goal-input"
          className="field"
          type="number"
          min={0}
          inputMode="numeric"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder={t('account.goal.placeholder')}
        />
        <button type="submit" className="btn btn-secondary">
          {t('account.goal.save')}
        </button>
      </div>
    </form>
  )
}

export function ActivityPanel() {
  const { t } = useLanguage()
  const stats = useQuery({
    queryKey: ['reading-stats', 30],
    queryFn: () => api.readingStats(30),
    staleTime: 60_000,
  })

  const series = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10)
    return fillReadingSeries(stats.data?.per_day ?? [], 30, today)
  }, [stats.data])

  if (stats.isPending) {
    return (
      <Section id="activity" icon="activity" title={t('account.activity.title')}>
        <div className="skeleton" style={{ height: 96 }} />
      </Section>
    )
  }

  if (stats.isError) {
    return (
      <Section id="activity" icon="activity" title={t('account.activity.title')}>
        <p role="alert" className="alert alert-error">
          {stats.error instanceof Error ? stats.error.message : t('account.activity.failed')}
        </p>
      </Section>
    )
  }

  const data = stats.data
  if (!data) return null
  const max = Math.max(1, ...series.map((entry) => entry.pages))
  const activeDays = series.filter((entry) => entry.pages > 0)

  return (
    <Section
      id="activity"
      icon="activity"
      title={t('account.activity.title')}
      action={
        <span className="badge badge-accent">
          <Glyph name="flame" size={13} />
          {t('account.activity.streak', { count: fa(data.streak_days) })}
        </span>
      }
    >
      <div className="acc-activity-top">
        <div className="acc-activity-figure">
          <strong>{fa(data.total_pages)}</strong>
          <span>{t('account.activity.pages', { days: fa(30) })}</span>
        </div>
        <div className="acc-activity-figure">
          <strong>{fa(data.avg_per_day)}</strong>
          <span>{t('account.activity.avg')}</span>
        </div>
      </div>

      <ReadingGoal today={series[series.length - 1]?.pages ?? 0} />

      {data.total_pages === 0 ? (
        <p className="empty">{t('account.activity.empty')}</p>
      ) : (
        <>
          <div
            className="acc-spark"
            role="img"
            aria-label={t('account.activity.aria', {
              days: fa(30),
              total: fa(data.total_pages),
            })}
          >
            {series.map((entry) => (
              <span
                key={entry.day}
                className="acc-spark-bar"
                data-active={entry.pages > 0}
                style={{ height: `${Math.round((entry.pages / max) * 100)}%` }}
                aria-hidden="true"
              />
            ))}
          </div>
          <details className="acc-details">
            <summary>{t('account.activity.details')}</summary>
            <table className="acc-table">
              <thead>
                <tr>
                  <th scope="col">{t('account.activity.day')}</th>
                  <th scope="col">{t('account.activity.pagesCol')}</th>
                </tr>
              </thead>
              <tbody>
                {activeDays.map((entry) => (
                  <tr key={entry.day}>
                    <td dir="ltr" className="chunk-id">
                      {entry.day}
                    </td>
                    <td>{fa(entry.pages)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        </>
      )}
    </Section>
  )
}

/* ------------------------------------------------------------------ */
/* Publisher overview                                                  */
/* ------------------------------------------------------------------ */

export function PublisherPanel({ publisher }: { publisher: PublisherOverview | undefined }) {
  const { t } = useLanguage()
  if (!publisher) return null
  const languages = (publisher.languages ?? []).slice(0, 4)
  return (
    <Section
      id="publisher"
      icon="building"
      title={t('account.publisher.title')}
      note={t('account.publisher.note')}
    >
      <div className="acc-readouts">
        <Readout label={t('account.publisher.books')} value={fa(publisher.books)} />
        <Readout label={t('account.publisher.active')} value={fa(publisher.active_projects)} />
        <Readout label={t('account.publisher.delivered')} value={fa(publisher.delivered)} />
        <Readout
          label={t('account.publisher.spend')}
          value={`$${publisher.estimated_spend.toFixed(2)}`}
        />
      </div>
      {languages.length > 0 ? (
        <div className="acc-langs">
          <span className="data-label">{t('account.publisher.languages')}</span>
          <ul className="acc-lang-list">
            {languages.map((entry) => (
              <li key={entry.language || 'unknown'} className="acc-lang">
                <span dir="ltr" className="chunk-id">
                  {entry.language || '—'}
                </span>
                <span className="acc-lang-count">{fa(entry.jobs)}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </Section>
  )
}

/* ------------------------------------------------------------------ */
/* Glossary packs                                                      */
/* ------------------------------------------------------------------ */

export function PacksPanel({
  fallback,
  canPurchase,
}: {
  fallback: MarketplaceItem[]
  canPurchase: boolean
}) {
  const { t, lang } = useLanguage()
  const cache = useQueryClient()
  const [kind, setKind] = useState('')
  // "All" reuses the list the portal already shipped; a specific kind asks the
  // server, which is what the `?kind=` filter exists for.
  const filtered = useQuery({
    queryKey: ['marketplace', kind],
    queryFn: () => api.accountMarketplace(kind),
    enabled: kind !== '',
    staleTime: 60_000,
  })
  const install = useMutation({
    mutationFn: (id: string) => api.installMarketplaceItem(id),
    onSuccess: () => {
      void cache.invalidateQueries({ queryKey: ['marketplace'] })
      void cache.invalidateQueries({ queryKey: ['portal'] })
    },
  })

  const items = kind === '' ? fallback : (filtered.data ?? [])

  // Nothing at all to show: keep the section out of the page entirely.
  if (kind === '' && fallback.length === 0) return null

  return (
    <Section
      id="packs"
      icon="book"
      title={t('account.packs.title')}
      note={t('account.packs.note')}
      action={
        <div className="acc-chips" role="group" aria-label={t('account.packs.filter.label')}>
          {PACK_KINDS.map((option) => (
            <button
              key={option.id || 'all'}
              type="button"
              className="acc-chip"
              aria-pressed={kind === option.id}
              onClick={() => setKind(option.id)}
            >
              {t(option.labelKey)}
            </button>
          ))}
        </div>
      }
    >
      {filtered.isError ? (
        <p role="alert" className="alert alert-error">
          {filtered.error instanceof Error ? filtered.error.message : t('account.packs.failed')}
        </p>
      ) : filtered.isPending && kind !== '' ? (
        <div className="skeleton" style={{ height: 120 }} />
      ) : items.length === 0 ? (
        <p className="empty">{t('account.packs.empty')}</p>
      ) : (
        <ul className="acc-list md:grid-cols-2">
          {items.map((item) => {
            const done = Boolean(item.installed)
            return (
              <li key={item.id} className="acc-readout flex flex-col gap-2">
                <div className="flex items-baseline justify-between gap-2">
                  <strong className="text-[length:var(--text-body)]">
                    {lang === 'fa' ? item.title_fa : item.title_en}
                  </strong>
                  <span
                    className="text-[length:var(--text-caption)] tabular-nums"
                    style={{ color: 'var(--color-text-muted)' }}
                  >
                    ★ {item.rating.toFixed(1)} ·{' '}
                    {t('account.packs.installs', { count: fa(item.installs) })}
                  </span>
                </div>
                <p
                  className="text-[length:var(--text-small)]"
                  style={{ color: 'var(--color-text-secondary)' }}
                >
                  {lang === 'fa' ? item.description_fa : item.description_en}
                </p>
                <div className="mt-auto flex items-center justify-between gap-2 pt-1">
                  <span
                    className="text-[length:var(--text-caption)]"
                    style={{ color: 'var(--color-text-muted)' }}
                  >
                    {kindLabel(t, item.kind)} · {item.language_pair} · ${item.price_usd.toFixed(0)}
                  </span>
                  {done ? (
                    <span className="badge badge-success">{t('account.packs.installed')}</span>
                  ) : item.price_usd > 0 && !canPurchase ? null : (
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => install.mutate(item.id)}
                      disabled={install.isPending}
                    >
                      {t('account.packs.install')}
                    </button>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      )}
      {install.isError ? (
        <p role="alert" className="alert alert-error mt-3">
          {install.error instanceof Error ? install.error.message : t('account.packs.failed')}
        </p>
      ) : null}
    </Section>
  )
}

/* ------------------------------------------------------------------ */
/* Data and backup                                                     */
/* ------------------------------------------------------------------ */

export function DataPanel() {
  const { t } = useLanguage()
  const [exported, setExported] = useState(false)

  // A real export of this user's translation memory, as JSON. The endpoint
  // returns the rows; the browser turns them into a file so nothing is
  // assembled on the server or left on disk.
  const exportMemory = useMutation({
    mutationFn: api.exportMemory,
    onSuccess: (data) => {
      const blob = new Blob([JSON.stringify(data.items, null, 2)], {
        type: 'application/json',
      })
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = `kalima-memory-${new Date().toISOString().slice(0, 10)}.json`
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      URL.revokeObjectURL(url)
      setExported(true)
    },
  })

  return (
    <Section id="data" icon="layers" title={t('account.data.title')} note={t('account.data.note')}>
      <div className="acc-data-actions">
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => exportMemory.mutate()}
          disabled={exportMemory.isPending}
        >
          <Glyph name="download" size={16} />
          {exportMemory.isPending ? t('account.data.exporting') : t('account.data.exportMemory')}
        </button>
        <Link to="/settings?tab=data" className="btn btn-ghost">
          {t('account.data.settings')}
          <Glyph name="arrow" size={16} className="acc-arrow" />
        </Link>
      </div>
      {exported ? (
        <p role="status" className="alert alert-success mt-3">
          {t('account.data.exportDone')}
        </p>
      ) : null}
      {exportMemory.isError ? (
        <p role="alert" className="alert alert-error mt-3">
          {exportMemory.error instanceof Error
            ? exportMemory.error.message
            : t('account.data.exportFailed')}
        </p>
      ) : null}
    </Section>
  )
}
