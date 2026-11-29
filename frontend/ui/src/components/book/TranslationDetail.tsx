import { Link } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import type { BookTranslation } from '@/lib/book'
import { canRead, languagePair, runSummary } from '@/lib/book'
import { api } from '@/lib/api'
import {
  fa,
  faAgo,
  faDate,
  faDuration,
  healthLabel,
  modeLabel,
  serverError,
  statusLabel,
} from '@/lib/format'
import { processingStage } from '@/lib/processing'
import { ProcessingStage } from '@/components/monitor/ProcessingStage'
import { DeliveryReveal } from '@/components/monitor/DeliveryReveal'
import { useLanguage } from '@/i18n/useLanguage.ts'

/**
 * The working pane: one translation, in full.
 *
 * ## What it reuses and why
 *
 * `ProcessingStage` and `DeliveryReveal` are imported, never copied. They are
 * the two most carefully written surfaces in the product -- the first refuses to
 * show a number the server did not send, the second refuses to announce a book
 * that does not exist -- and a second implementation here would drift from them
 * within a release.
 *
 * ## What it refuses to show
 *
 * No quality score, no confidence, no review percentage, no invented stage. The
 * job payload carries `quality` and `qa_report`, but both come from a pipeline
 * scorer that does not run in this flow, so they are not surfaced here; the
 * monitor's QA tab is where a real report appears if one exists.
 *
 * ## Actions
 *
 * Only what `can_stop` / `can_resume` / `can_cancel` say, which the server
 * computes from the real status. A run whose job payload is gone (the in-memory
 * registry restarted) shows its file and nothing else.
 */
export function TranslationDetail({ translation }: { translation: BookTranslation }) {
  const { t } = useLanguage()
  const client = useQueryClient()
  const { job, variant } = translation
  const pair = languagePair(translation)
  const summary = runSummary(translation)
  const stage = job ? processingStage(job) : null

  const act = useMutation({
    mutationFn: (action: 'stop' | 'resume' | 'cancel') => api.jobAction(translation.jobId, action),
    onSuccess: () => {
      /* The rail reads the same job list, so one invalidation updates both. */
      void client.invalidateQueries({ queryKey: ['jobs'] })
      void client.invalidateQueries({ queryKey: ['book', String(variant.book_id)] })
    },
  })

  const readable = canRead(translation)

  return (
    <div className="book-pane">
      {/* ---- the live surface, when there is one ---- */}
      {job && stage ? (
        <>
          <ProcessingStage job={job} />
          <DeliveryReveal job={job} />
        </>
      ) : null}

      {/* ---- facts ---- */}
      <section className="book-section" aria-labelledby="book-detail-title">
        <div className="book-section-head">
          <h2 className="book-section-title" id="book-detail-title">
            {t('book.detail')}
          </h2>
          <span className={stage ? 'badge badge-info' : 'badge'}>
            {statusLabel(translation.status)}
          </span>
        </div>

        <dl className="book-facts">
          <div className="book-fact">
            <dt>{t('book.field.languages')}</dt>
            <dd dir="ltr">{pair.from && pair.to ? `${pair.from} → ${pair.to}` : '—'}</dd>
          </div>
          <div className="book-fact">
            <dt>{t('book.field.model')}</dt>
            <dd dir="ltr">{translation.model || '—'}</dd>
          </div>
          <div className="book-fact">
            <dt>{t('book.field.mode')}</dt>
            <dd>{job ? modeLabel(job.mode) : '—'}</dd>
          </div>
          <div className="book-fact">
            <dt>{t('book.field.progress')}</dt>
            <dd>
              {summary.percent === null
                ? t('book.runNotCounted')
                : t('book.runChunks', {
                    done: fa(summary.completed),
                    total: fa(summary.total),
                  })}
            </dd>
          </div>
          <div className="book-fact">
            <dt>{t('book.field.cost')}</dt>
            <dd dir="ltr">{translation.cost > 0 ? `$${translation.cost.toFixed(2)}` : '—'}</dd>
          </div>
          <div className="book-fact">
            <dt>{t('book.field.updated')}</dt>
            <dd>{faAgo(translation.updatedAt)}</dd>
          </div>
          {job ? (
            <div className="book-fact">
              <dt>{t('book.field.health')}</dt>
              <dd>{healthLabel(job.health)}</dd>
            </div>
          ) : null}
          {job && job.eta_seconds > 0 ? (
            <div className="book-fact">
              <dt>{t('book.field.eta')}</dt>
              <dd>{faDuration(job.eta_seconds)}</dd>
            </div>
          ) : null}
          {job ? (
            <div className="book-fact">
              <dt>{t('book.field.created')}</dt>
              <dd>{faDate(job.created_at)}</dd>
            </div>
          ) : null}
        </dl>

        {/* The server's own failure text, verbatim. `serverError` only
            translates the strings it knows character-for-character and passes
            anything else through, so a new backend message shows up in Persian
            rather than disappearing. */}
        {job?.error ? (
          <p role="alert" className="alert alert-error">
            {serverError(job.error)}
          </p>
        ) : null}

        <div className="book-actions">
          {readable ? (
            <Link className="btn btn-primary" to={`/reader/${translation.jobId}`}>
              {t('book.openReader')}
            </Link>
          ) : null}
          <Link className="btn btn-secondary" to={`/jobs/${translation.jobId}`}>
            {t('book.openMonitor')}
          </Link>
          {variant.download ? (
            <a className="btn btn-secondary" href={variant.download}>
              {t('book.downloadMain')}
            </a>
          ) : null}

          {job?.can_stop ? (
            <button
              type="button"
              className="btn btn-ghost"
              disabled={act.isPending}
              onClick={() => act.mutate('stop')}
            >
              {t('book.stop')}
            </button>
          ) : null}
          {job?.can_resume ? (
            <button
              type="button"
              className="btn btn-ghost"
              disabled={act.isPending}
              onClick={() => act.mutate('resume')}
            >
              {t('book.resume')}
            </button>
          ) : null}
          {job?.can_cancel ? (
            <button
              type="button"
              className="btn btn-ghost"
              disabled={act.isPending}
              onClick={() => act.mutate('cancel')}
            >
              {t('book.cancel')}
            </button>
          ) : null}
        </div>

        {/* A translation with no reader is not a bug to hide: the backend
            guards every reader route on EPUB, so the honest thing is to say
            so where the reader button would have been. */}
        {!readable && variant.download ? (
          <p className="book-notice">{t('book.noReader')}</p>
        ) : null}

        {act.isError ? (
          <p role="alert" className="alert alert-error">
            {act.error instanceof Error ? act.error.message : t('book.loadError')}
          </p>
        ) : null}
      </section>
    </div>
  )
}
