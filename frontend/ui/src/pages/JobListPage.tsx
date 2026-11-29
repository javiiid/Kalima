import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { api } from '@/lib/api'
import { badgeClass, fa, faDuration, serverError, statusLabel } from '@/lib/format'
import { useLanguage } from '@/i18n/useLanguage.ts'
import { EmptyState } from '@/components/ui/EmptyState.tsx'
import { PageHeader } from '@/components/ui/PageHeader.tsx'
import { Counter } from '@/components/motion/Counter.tsx'
import './jobs.css'

/**
 * The job list.
 *
 * Extracted from the dashboard, which was mixing "recent jobs" into the
 * overview page. Polls only while something is actually running: a finished
 * job never changes, so there is nothing to poll for.
 *
 * The list is a row per job, not a card per job. At ten jobs a card grid is a
 * wall; at a hundred it is unusable. The row keeps the Craft treatment --
 * hairline, radius, hover lift -- without turning each record into a poster.
 */
export function JobListPage() {
  const { t, dir, lang } = useLanguage()
  const jobs = useQuery({
    queryKey: ['jobs'],
    queryFn: api.jobs,
    refetchInterval: (query) => {
      const items = query.state.data?.items ?? []
      return items.some((job) => job.status === 'running' || job.status === 'queued')
        ? 2500
        : false
    },
  })

  const items = jobs.data?.items ?? []
  const running = items.filter((job) => job.status === 'running').length
  const completed = items.filter((job) => job.status === 'completed').length
  const failed = items.filter((job) => job.status === 'failed').length

  return (
    <main className="page" dir={dir}>
      <PageHeader
        eyebrow={t('dashboard.eyebrow')}
        title={t('monitor.title')}
        subtitle={
          jobs.isPending
            ? t('jobs.loading')
            : `${t('jobs.count', { n: fa(items.length) })}${running ? ` · ${t('jobs.runningNow', { r: fa(running) })}` : ''}`
        }
        actions={
          <>
            <Link to="/workspace" className="btn btn-primary">
              {t('dashboard.addBook')}
            </Link>
          </>
        }
      />

      {jobs.isError ? (
        <EmptyState
          icon="spark"
          title={t('dashboard.jobsError')}
          body={t('jobs.errorBody')}
          action={
            <button type="button" className="btn btn-primary" onClick={() => void jobs.refetch()}>
              {t('dashboard.retry')}
            </button>
          }
        />
      ) : jobs.isPending ? (
        <ul className="job-list" aria-hidden="true">
          {Array.from({ length: 5 }, (_, index) => (
            <li key={index}>
              <div className="skeleton" style={{ height: 84 }} />
            </li>
          ))}
        </ul>
      ) : items.length === 0 ? (
        <section className="jobs-empty" aria-labelledby="jobs-empty-heading">
          <EmptyState
            icon="monitor"
            title={t('jobs.emptyTitle')}
            body={t('jobs.emptyBody')}
            action={
              <Link to="/workspace" className="btn btn-primary">
                {t('dashboard.addBook')}
              </Link>
            }
            secondary={
              <Link to="/help" className="btn btn-secondary">
                {t('nav.help')}
              </Link>
            }
          />
          <ol className="jobs-steps">
            {[
              ['01', t('dashboard.step1Title'), t('dashboard.step1Body')],
              ['02', t('dashboard.step2Title'), t('dashboard.step2Body')],
              ['03', t('dashboard.step3Title'), t('dashboard.step3Body')],
            ].map(([index, title, body]) => (
              <li key={index} className="jobs-step">
                <span className="jobs-step-index" aria-hidden="true">{index}</span>
                <strong className="jobs-step-title">{title}</strong>
                <span className="jobs-step-body">{body}</span>
              </li>
            ))}
          </ol>
        </section>
      ) : (
        <>
          <div className="jobs-stats motion-stagger">
            <div className="jobs-stat">
              <span className="jobs-stat-label">{t('jobs.total')}</span>
              <strong className="jobs-stat-value">
                <Counter value={items.length} format={(n) => fa(Math.round(n))} />
              </strong>
            </div>
            <div className="jobs-stat" data-tone="primary">
              <span className="jobs-stat-label">{t('dashboard.running')}</span>
              <strong className="jobs-stat-value">
                <Counter value={running} format={(n) => fa(Math.round(n))} />
              </strong>
            </div>
            <div className="jobs-stat" data-tone="success">
              <span className="jobs-stat-label">{t('dashboard.completed')}</span>
              <strong className="jobs-stat-value">
                <Counter value={completed} format={(n) => fa(Math.round(n))} />
              </strong>
            </div>
            <div className="jobs-stat" data-tone="error">
              <span className="jobs-stat-label">{t('dashboard.failed')}</span>
              <strong className="jobs-stat-value">
                <Counter value={failed} format={(n) => fa(Math.round(n))} />
              </strong>
            </div>
          </div>

          <ul className="job-list motion-stagger">
            {items.map((job) => {
              const percent = job.progress.total
                ? Math.round((job.progress.completed / job.progress.total) * 100)
                : 0
              return (
                <li key={job.id}>
                  <Link to={`/jobs/${job.id}`} className="job-row" data-status={job.status}>
                    <span className="job-row-status" aria-hidden="true" />
                    <div className="job-row-main">
                      <div className="job-row-titleline">
                        <span className="badge flex-none">{job.filetype}</span>
                        <strong dir="ltr" title={job.filename} className="job-row-name">
                          {job.filename}
                        </strong>
                      </div>
                      <span className="job-row-meta">
                        {job.source_language} → {job.target_language}
                        {job.model ? ` · ${job.model}` : ''}
                        {job.progress.total
                          ? ` · ${fa(job.progress.completed)}/${fa(job.progress.total)}`
                          : ` · ${faDuration(job.eta_seconds)}`}
                      </span>
                      {job.progress.total > 0 ? (
                        <div className="job-row-progress">
                          <div
                            className="progress-track min-w-0 flex-1"
                            role="progressbar"
                            aria-valuemin={0}
                            aria-valuemax={100}
                            aria-valuenow={percent}
                            aria-label={t('jobs.progressAria', { name: job.filename })}
                          >
                            <div className="progress-fill" style={{ width: `${percent}%` }} />
                          </div>
                          <span className="job-row-percent tabular-nums">
                            {fa(percent)}{lang === 'en' ? '%' : '٪'}
                          </span>
                        </div>
                      ) : null}
                      {job.error ? (
                        <p className="job-row-error">{serverError(job.error)}</p>
                      ) : null}
                    </div>
                    <div className="job-row-side">
                      {/* Re-keyed on the status so the badge pops when the job
                          moves between states, and only then. */}
                      <span key={job.status} data-status-change className={badgeClass(job.status)}>{statusLabel(job.status)}</span>
                      <span className="job-row-time">
                        {job.progress.total
                          ? `${fa(job.progress.completed)}/${fa(job.progress.total)}`
                          : faDuration(job.eta_seconds)}
                      </span>
                      <span className="job-row-go" aria-hidden="true">
                        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M5 12h14" />
                          <path d="m13 6 6 6-6 6" />
                        </svg>
                      </span>
                    </div>
                  </Link>
                </li>
              )
            })}
          </ul>
        </>
      )}
    </main>
  )
}
