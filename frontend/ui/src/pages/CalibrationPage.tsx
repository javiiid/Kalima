import { Link, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { calibrationApi } from '@/lib/calibration'
import { fa } from '@/lib/format'
import { useLanguage } from '@/i18n/useLanguage.ts'
import { useCalibrationMode } from '@/hooks/useCalibrationMode'
import { CalibrationExpert } from '@/components/calibration/CalibrationExpert'
import { CalibrationWizard } from '@/components/calibration/CalibrationWizard'
import { EmptyState } from '@/components/ui/EmptyState.tsx'
import { PageHeader } from '@/components/ui/PageHeader.tsx'
import '@/styles/calibration.css'

export function CalibrationPage() {
  const { t, dir } = useLanguage()
  const { id = '' } = useParams()
  const { mode, setMode, isSimple } = useCalibrationMode()
  // Light header query so the title/pill render even before the
  // wizard/expert body loads its own full session. Cached by key.
  const header = useQuery({
    queryKey: ['calibration', id],
    queryFn: () => calibrationApi.get(id),
    enabled: !!id,
    staleTime: 5_000,
  })
  const session = header.data

  if (!id) {
    return (
      <main className="page" dir={dir}>
        <PageHeader eyebrow={t('cal.back')} title={t('cal.notFoundTitle')} />
        <EmptyState
          icon="spark"
          title={t('cal.notFound')}
          body={t('cal.notFoundBody')}
          action={<Link className="btn btn-primary" to="/workspace">{t('cal.backToAdd')}</Link>}
        />
      </main>
    )
  }

  if (header.isError) {
    /* A 404 means the session is unknown or owned by someone else. Without
       this branch the page kept its chrome, showed "loading" forever and only
       printed a bare alert underneath -- the whole workshop looked usable but
       was not. */
    const missing = (header.error as { status?: number } | null)?.status === 404
    return (
      <main className="page" dir={dir}>
        <PageHeader
          eyebrow={t('cal.back')}
          title={missing ? t('cal.notFoundTitle') : t('cal.loadErrorTitle')}
        />
        <EmptyState
          icon="spark"
          title={missing ? t('cal.notFound') : t('cal.loadError')}
          body={missing ? t('cal.notFoundBody') : t('cal.loadErrorBody')}
          action={<Link className="btn btn-primary" to="/workspace">{t('cal.backToAdd')}</Link>}
          secondary={
            missing ? undefined : (
              <button type="button" className="btn btn-secondary" onClick={() => void header.refetch()}>
                {t('book.retry')}
              </button>
            )
          }
        />
      </main>
    )
  }

  return (
    <main className="page calibration-page" dir={dir}>
      <header className="calibration-header">
        <div>
          <Link to="/workspace" className="calibration-back">
            ← {t('cal.back')}
          </Link>
          <h1>{t('cal.title')}</h1>
          <p className="calibration-muted">
            {session ? t('cal.subtitle', { filename: session.filename, count: fa(session.unit_count) }) : t('cal.loading')}
          </p>
        </div>
        <div className="calibration-header-side">
          <span className="calibration-pill">
            {session?.job_id ? t('cal.pillLocked') : session?.approved_profile_hash ? t('cal.pillReady') : t('cal.pillWorkshop')}
          </span>
          <div className="mode-toggle" role="group" aria-label={t('cal.modeLabel')}>
            <button
              type="button"
              className="btn btn-ghost"
              aria-pressed={isSimple}
              onClick={() => setMode('simple')}
              style={isSimple ? { background: 'var(--color-primary-subtle)', color: 'var(--color-text-brand)' } : undefined}
            >
              {t('cal.simple')}
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              aria-pressed={!isSimple}
              onClick={() => setMode('expert')}
              style={!isSimple ? { background: 'var(--color-primary-subtle)', color: 'var(--color-text-brand)' } : undefined}
            >
              {t('cal.expert')}
            </button>
          </div>
        </div>
      </header>
      <p className="calibration-muted">
        {mode === 'simple' ? t('cal.simpleHint') : t('cal.expertHint')}
      </p>

      {isSimple ? <CalibrationWizard id={id} /> : <CalibrationExpert id={id} />}
    </main>
  )
}
