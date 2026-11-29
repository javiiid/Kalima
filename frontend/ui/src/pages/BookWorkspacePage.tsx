import { useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { bookLanguagePair, bookTranslations, byAttention, defaultTranslation, hasLiveRun } from '@/lib/book'
import { BookHeader } from '@/components/book/BookHeader'
import { TranslationList } from '@/components/book/TranslationList'
import { TranslationDetail } from '@/components/book/TranslationDetail'
import { OutputsPanel } from '@/components/book/OutputsPanel'
import { GlossarySection } from '@/components/book/GlossarySection'
import { useLanguage } from '@/i18n/useLanguage.ts'
import { EmptyState } from '@/components/ui/EmptyState.tsx'
import { PageHeader } from '@/components/ui/PageHeader.tsx'
import '@/pages/book-workspace.css'

/**
 * `/library/:id` — the book workspace.
 *
 * ## Why this page exists
 *
 * A book used to be a row in `/library` with a dropdown. Everything else in the
 * product is job-scoped, so a translator could not see, in one place, which
 * translations a book has, what each cost, what each produced, or what
 * terminology the book carries. This page is that place.
 *
 * ## What it is built on, and what it is not
 *
 * There is no `projects` table and no project endpoint. A **book** is a
 * `library_books` row; a **translation** is a `jobs` row reached through
 * `files`, which carries both `book_id` and `job_id`. One book owning several
 * translations is already supported by that schema, so this page reads it and
 * invents nothing. DESIGN_SYSTEM.md §7.2 says not to build a Projects page
 * until the entity is decided; this is the same idea expressed over the real
 * model instead.
 *
 * ## Polling
 *
 * The page refetches only while some run is still moving (`hasLiveRun`). A book
 * whose translations are all finished costs one request.
 */
export function BookWorkspacePage() {
  const { t, dir } = useLanguage()
  const { id = '' } = useParams()
  const bookId = Number(id)
  const validId = Number.isInteger(bookId) && bookId > 0

  const [selected, setSelected] = useState<string | null>(null)

  const book = useQuery({
    queryKey: ['book', String(bookId)],
    queryFn: () => api.book(bookId),
    enabled: validId,
    retry: false,
  })

  const jobs = useQuery({
    queryKey: ['jobs'],
    queryFn: api.jobs,
    /* A book with nothing running does not need the job list refreshed; the
       rail's statuses come from the library payload in that case. */
    refetchInterval: (query) => {
      const items = query.state.data?.items ?? []
      const live = items.some(
        (job) => job.status === 'running' || job.status === 'queued' || job.status === 'stopping',
      )
      return live ? 5_000 : false
    },
  })

  /* `book.data` is undefined until the query settles. The render branches
     below handle pending/error, but this memo runs before them -- passing
     undefined through crashed the whole page to black on a cold load. */
  const translations = useMemo(
    () => (book.data ? bookTranslations(book.data, jobs.data?.items ?? []) : []),
    [book.data, jobs.data],
  )

  const ordered = useMemo(() => byAttention(translations), [translations])
  const active = defaultTranslation(translations, selected)
  const pair = bookLanguagePair(translations)
  const live = hasLiveRun(translations)

  /* ---- states ---- */

  if (!validId) {
    return (
      <main className="page" dir={dir}>
        <PageHeader eyebrow={t('nav.library')} title={t('book.notFoundTitle')} />
        <EmptyState
          icon="book"
          title={t('book.notFound')}
          body={t('book.notFoundBody')}
          action={<Link className="btn btn-primary" to="/library">{t('book.back')}</Link>}
        />
      </main>
    )
  }

  if (book.isPending) {
    return (
      <main className="page" dir={dir}>
        <div className="skeleton" style={{ height: 140 }} />
        <p className="book-section-note mt-4">{t('book.loading')}</p>
      </main>
    )
  }

  if (book.isError || !book.data) {
    /* A 404 here means the book is unknown *or* owned by someone else -- the
       endpoint answers both the same way on purpose, and this page must not
       distinguish them. */
    const missing = (book.error as { status?: number } | null)?.status === 404
    return (
      <main className="page" dir={dir}>
        <PageHeader
          eyebrow={t('nav.library')}
          title={missing ? t('book.notFoundTitle') : t('book.loadErrorTitle')}
        />
        <EmptyState
          icon="book"
          title={missing ? t('book.notFound') : t('book.loadError')}
          body={missing ? t('book.notFoundBody') : t('book.loadErrorBody')}
          action={
            <Link className="btn btn-primary" to="/library">
              {t('book.back')}
            </Link>
          }
          secondary={
            missing ? undefined : (
              <button type="button" className="btn btn-secondary" onClick={() => void book.refetch()}>
                {t('book.retry')}
              </button>
            )
          }
        />
      </main>
    )
  }

  return (
    <main className="page" dir={dir}>
      <div className="book-page">
        <BookHeader book={book.data} pair={pair} translationCount={translations.length} />

        {translations.length === 0 ? (
          <section className="book-empty">
            <h2>{t('book.noTranslations')}</h2>
            <p>{t('book.noTranslationsBody')}</p>
            <Link className="btn btn-primary" to="/workspace">
              {t('book.startTranslation')}
            </Link>
          </section>
        ) : (
          <div className="book-body">
            <TranslationList
              translations={ordered}
              selectedId={active?.jobId ?? null}
              onSelect={setSelected}
            />

            <div className="book-pane">
              {active ? (
                <>
                  <TranslationDetail translation={active} />
                  <OutputsPanel translation={active} />
                  <GlossarySection
                    bookId={bookId}
                    from={pair.from}
                    to={pair.to}
                    locked={active.status === 'completed'}
                  />
                  {/* Version history does not exist in this product. Saying so
                      once, quietly, is better than a timeline of one. */}
                  <p className="book-notice">{t('book.versionNote')}</p>
                </>
              ) : (
                <p className="book-notice">{t('book.selectTranslation')}</p>
              )}
            </div>
          </div>
        )}

        {/* The live-region hint is only for assistive tech: a poll that changes
            a status should not move focus. */}
        {live ? (
          <p className="sr-only" role="status" aria-live="polite">
            {t('book.translations')}
          </p>
        ) : null}
      </div>
    </main>
  )
}
