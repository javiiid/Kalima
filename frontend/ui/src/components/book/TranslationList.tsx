import type { BookTranslation } from '@/lib/book'
import { runSummary } from '@/lib/book'
import { badgeClass, fa, faAgo, statusLabel } from '@/lib/format'
import { useLanguage } from '@/i18n/useLanguage.ts'

/**
 * The context rail: every translation of this book, ordered by what needs
 * attention.
 *
 * A `<ul>` of buttons rather than links, because selecting a run does not
 * navigate -- the pane beside it changes. `aria-current` marks the open one, so
 * a screen reader announces "current" instead of leaving the reader to infer it
 * from colour.
 *
 * The order is `byAttention()`'s, which is the product decision: work in flight
 * first, then failures, then paused work, then finished runs. Nothing here
 * sorts by a number it made up.
 */
export function TranslationList({
  translations,
  selectedId,
  onSelect,
}: {
  translations: readonly BookTranslation[]
  selectedId: string | null
  onSelect: (jobId: string) => void
}) {
  const { t } = useLanguage()

  return (
    <nav className="book-rail" aria-label={t('book.translations')}>
      <div className="book-rail-head">
        <strong>{t('book.translations')}</strong>
        <span className="book-run-meta">{fa(translations.length)}</span>
      </div>

      <ul className="book-rail-list">
        {translations.map((entry, index) => {
          const summary = runSummary(entry)
          const current = entry.jobId === selectedId
          return (
            <li key={entry.jobId}>
              <button
                type="button"
                className="book-run"
                aria-current={current}
                onClick={() => onSelect(entry.jobId)}
              >
                <span className="book-run-top">
                  <span className="book-run-name">
                    {t('book.runLabel', { index: fa(translations.length - index) })}
                  </span>
                  <span key={entry.status} data-status-change className={badgeClass(entry.status)}>{statusLabel(entry.status)}</span>
                </span>

                <span className="book-run-meta">
                  <span dir="ltr">
                    {entry.model || '—'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{faAgo(entry.updatedAt)}</span>
                </span>

                <span className="book-run-meta">
                  {summary.percent === null ? (
                    /* `0 of 0` means the server has not counted chunks yet.
                       Printing `0%` there would read as "nothing done". */
                    <span>{t('book.runNotCounted')}</span>
                  ) : (
                    <>
                      <span>
                        {t('book.runChunks', {
                          done: fa(summary.completed),
                          total: fa(summary.total),
                        })}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{t('book.runPercent', { percent: fa(summary.percent) })}</span>
                    </>
                  )}
                </span>

                {summary.percent === null ? null : (
                  <span className="book-run-bar">
                    <span className="progress-track">
                      <span
                        className="progress-fill"
                        style={{ width: `${summary.percent}%` }}
                      />
                    </span>
                  </span>
                )}
              </button>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
