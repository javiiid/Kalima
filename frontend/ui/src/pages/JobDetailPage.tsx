import { useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api } from '@/lib/api'
import type { ChunkRow } from '@/lib/chunks'
import { toRow } from '@/lib/chunks'
import { badgeClass, fa, serverError, statusLabel } from '@/lib/format'
import { processingStage } from '@/lib/processing'
import { AssetsTab } from '@/components/monitor/AssetsTab'
import { ChunksTab } from '@/components/monitor/ChunksTab'
import { LogsTab } from '@/components/monitor/LogsTab'
import { OverviewTab } from '@/components/monitor/OverviewTab'
import { ProcessingStage } from '@/components/monitor/ProcessingStage'
import { DeliveryReveal } from '@/components/monitor/DeliveryReveal'
import { QaTab } from '@/components/monitor/QaTab'
import { ConfirmDialog } from '@/components/settings/ConfirmDialog'
import { EmptyState } from '@/components/ui/EmptyState.tsx'
import { PageHeader } from '@/components/ui/PageHeader.tsx'
import { useToast } from '@/components/motion/Toast'
import { useLanguage } from '@/i18n/useLanguage.ts'

type TabId = 'overview' | 'chunks' | 'qa' | 'logs' | 'assets'

type ActionName = 'stop' | 'resume' | 'cancel' | 'rescue'

/** What the confirmation dialog is currently asking about. */
type ConfirmTarget = ActionName | 'delete'


/**
 * @param initialTab Which tab to open on. Defaults to the overview.
 *
 * Exists so a render or a test can open a specific tab. The tab was `useState`
 * with a hardcoded `'overview'` and no way in, so the chunk table -- the widest
 * surface in the app, and the one the width work was done on -- could not be
 * rendered outside a click, and a layout that is only ever seen after a click
 * is a layout that does not get looked at.
 */
export function JobDetailPage({ initialTab = 'overview' }: { initialTab?: TabId } = {}) {
  const { t, dir } = useLanguage()
  const { id = '' } = useParams()
  const client = useQueryClient()
  const navigate = useNavigate()
  const [tab, setTab] = useState<TabId>(initialTab)
  const [pending, setPending] = useState<ActionName | null>(null)
  const [confirming, setConfirming] = useState<ConfirmTarget | null>(null)
  const { push: pushToast } = useToast()

  const tabs: { id: TabId; label: string }[] = [
    { id: 'overview', label: t('monitor.tab.overview') },
    { id: 'chunks', label: t('monitor.tab.chunks') },
    { id: 'qa', label: t('monitor.tab.qa') },
    { id: 'logs', label: t('monitor.tab.logs') },
    { id: 'assets', label: t('monitor.tab.assets') },
  ]

  /* A tablist with five separate tab stops is a tablist in name only: a
     keyboard user has to walk through every tab to reach the panel. The
     arrow/Home/End contract and a single roving tab stop match `Tabs.tsx`.
     Direction is read from the live element because the UI can be RTL while
     the labels are mixed-language. */
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([])
  const onTabKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const index = tabs.findIndex((entry) => entry.id === tab)
    if (index < 0) return
    const rtl = getComputedStyle(event.currentTarget).direction === 'rtl'
    let next: number | undefined
    if (event.key === 'ArrowRight') next = (index + (rtl ? -1 : 1) + tabs.length) % tabs.length
    else if (event.key === 'ArrowLeft') next = (index + (rtl ? 1 : -1) + tabs.length) % tabs.length
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = tabs.length - 1
    if (next === undefined) return
    event.preventDefault()
    setTab(tabs[next]!.id)
    tabRefs.current[next]?.focus()
  }

  const actionLabels: Record<ActionName, string> = {
    stop: t('monitor.action.stop'),
    resume: t('monitor.action.resume'),
    cancel: t('monitor.action.cancel'),
    rescue: t('monitor.action.rescue'),
  }

  /** The two destructive actions need a confirmation with the real consequence
   *  spelled out, matching the Python `confirmAction` copy. */
  const confirm: Partial<Record<ActionName, { title: string; body: string }>> = {
    stop: { title: t('monitor.confirm.stopTitle'), body: t('monitor.confirm.stopBody') },
    cancel: { title: t('monitor.confirm.cancelTitle'), body: t('monitor.confirm.cancelBody') },
  }

  const toastText: Record<ActionName, string> = {
    stop: t('monitor.toast.stop'),
    resume: t('monitor.toast.resume'),
    cancel: t('monitor.toast.cancel'),
    rescue: t('monitor.toast.rescue'),
  }

  // A running job is polled; a finished one is not, so a completed book does
  // not keep hitting the API for the rest of the day.
  //
  // `completed` still polls when the server has not handed over a download
  // path yet. `processingStage` deliberately reports that as `finishing` --
  // a completed status with no output file is a job that has not finished
  // writing, and announcing "your book is ready" over a missing file is the
  // worst failure available on this page. But if polling stopped at
  // `completed`, the page would sit on "Preparing your book" forever, waiting
  // for a refetch that never comes. So the interval follows the same rule the
  // surface does: keep asking while there is still something to arrive.
  const job = useQuery({
    queryKey: ['job', id],
    queryFn: () => api.job(id),
    enabled: Boolean(id),
    refetchInterval: (query) => {
      const data = query.state.data
      if (!data) return false
      if (data.status === 'running' || data.status === 'queued' || data.status === 'stopping') {
        return 2000
      }
      if (data.status === 'completed' && !data.download) return 2000
      return false
    },
  })

  // Chunks are only fetched when the tab needs them: a 400-chunk book is a
  // large payload and most visits never open the tab.
  const chunks = useQuery({
    queryKey: ['job-chunks', id],
    queryFn: () => api.jobChunks(id),
    enabled: Boolean(id) && (tab === 'chunks' || tab === 'qa'),
    staleTime: 5000,
  })

  const logs = useQuery({
    queryKey: ['job-logs', id],
    queryFn: () => api.jobLogs(id),
    enabled: Boolean(id) && tab === 'logs',
    refetchInterval: (query) =>
      query.state.data === undefined || (job.data?.status ?? '') === 'running' ? 3000 : false,
  })

  const rows = useMemo<ChunkRow[]>(
    () => (chunks.data?.items ?? []).map(toRow),
    [chunks.data],
  )

  const action = useMutation({
    mutationFn: (name: ActionName) => api.jobAction(id, name),
    onMutate: (name) => setPending(name),
    onSettled: () => setPending(null),
    onSuccess: (data, name) => {
      pushToast(toastText[name], 'ok')
      // A stop or cancel changes both the job and its chunk list.
      void client.invalidateQueries({ queryKey: ['job', id] })
      void client.invalidateQueries({ queryKey: ['job-chunks', id] })
      if (name === 'rescue' && data.download) window.location.href = data.download
    },
    onError: (error) => {
      pushToast(
        error instanceof Error ? serverError(error.message) : t('monitor.actionFailed'),
        'error',
      )
    },
  })

  const runAction = (name: ActionName) => {
    if (confirm[name]) {
      setConfirming(name)
      return
    }
    action.mutate(name)
  }

  // Deleting is separate from cancel: cancel stops a live job, delete removes a
  // finished one for good. The server refuses a queued/running job with 409, so
  // the button is disabled while work is in flight.
  const remove = useMutation({
    mutationFn: () => api.deleteJob(id),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ['jobs'] })
      navigate('/jobs', { replace: true })
    },
    onError: (error) => {
      pushToast(
        error instanceof Error ? serverError(error.message) : t('monitor.delete.failed'),
        'error',
      )
    },
  })

  const confirmDelete = () => {
    if (remove.isPending) return
    setConfirming('delete')
  }

  if (job.isPending) {
    return (
      <main className="page" dir={dir}>
        <div className="grid gap-[var(--spacing-4)]">
          <div className="skeleton" style={{ height: 76 }} />
          <div className="skeleton" style={{ height: 320 }} />
        </div>
      </main>
    )
  }

  if (job.isError) {
    return (
      <main className="page" dir={dir}>
        <PageHeader
          eyebrow={t('dashboard.eyebrow')}
          title={t('monitor.title')}
          subtitle={t('monitor.notFound')}
        />
        <EmptyState
          icon="monitor"
          title={t('monitor.notFoundTitle')}
          body={t('monitor.notFound')}
          action={
            <Link to="/jobs" className="btn btn-primary">
              {t('monitor.backToJobs')}
            </Link>
          }
          secondary={
            <button type="button" className="btn btn-secondary" onClick={() => job.refetch()}>
              {t('monitor.retry')}
            </button>
          }
        />
      </main>
    )
  }

  const data = job.data
  const busy = pending !== null
  const running = data.status === 'queued' || data.status === 'running' || data.status === 'stopping'
  /* One derivation, shared by the processing surface and the delivery reveal,
     so the two can never disagree about whether the book is finished. */
  const stage = processingStage(data)

  // One dialog serves every confirmation on the page, so the wording and the
  // colour of the destructive button stay consistent with Settings/Account.
  const confirmCopy =
    confirming === 'delete'
      ? {
          title: t('monitor.delete.confirmTitle'),
          body: t('monitor.delete.confirmBody'),
          label: t('monitor.delete.confirm'),
          danger: true,
        }
      : confirming
        ? {
            title: confirm[confirming]?.title ?? '',
            body: confirm[confirming]?.body ?? '',
            label: t('settings.dialog.confirm'),
            danger: confirming === 'cancel',
          }
        : null

  const runConfirmed = () => {
    const target = confirming
    setConfirming(null)
    if (!target) return
    if (target === 'delete') remove.mutate()
    else action.mutate(target)
  }

  return (
    <main className="page" dir={dir}>
      <header className="mb-[var(--spacing-5)]">
        <Link
          to="/"
          className="text-[length:var(--text-caption)]"
          style={{ color: 'var(--color-text-muted)', textDecoration: 'none' }}
        >
          {t('monitor.back')}
        </Link>
        <div className="mt-[var(--spacing-2)] flex flex-wrap items-start justify-between gap-[var(--spacing-4)]">
          <div className="min-w-0">
            <h1 dir="ltr" title={data.filename} className="truncate text-[length:var(--text-h1)] font-extrabold tracking-tight">{data.filename}</h1>
            <p className="mt-[var(--spacing-1)] text-[length:var(--text-caption)]" style={{ color: 'var(--color-text-muted)' }}>
              {[data.filetype, `${data.source_language} → ${data.target_language}`, data.model]
                .filter(Boolean)
                .join(' · ')}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className={badgeClass(data.status)}>
              {statusLabel(data.status)}
            </span>
            {data.can_stop ? (
              <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => runAction('stop')}>
                {actionLabels.stop}
              </button>
            ) : null}
            {data.can_resume ? (
              <button type="button" className="btn btn-primary" disabled={busy} onClick={() => runAction('resume')}>
                {actionLabels.resume}
              </button>
            ) : null}
            {data.can_cancel ? (
              <button type="button" className="btn btn-danger" disabled={busy} onClick={() => runAction('cancel')}>
                {actionLabels.cancel}
              </button>
            ) : null}
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => runAction('rescue')}>
              {actionLabels.rescue}
            </button>
            <button
              type="button"
              className="btn btn-danger"
              disabled={busy || remove.isPending || running}
              title={running ? t('monitor.delete.runningHint') : undefined}
              onClick={confirmDelete}
            >
              {remove.isPending ? t('monitor.delete.deleting') : t('monitor.delete.action')}
            </button>
          </div>
        </div>
      </header>

      {/* ---- the signature moment ----
          Above the tabs, because during a run this is the page's subject and
          the tab set is the detail behind it.

          `processingStage` decides what is claimable. `ProcessingStage` renders
          the live and paused states and returns null for the terminal ones;
          `DeliveryReveal` renders only for `delivered`, which the derivation
          reports only when the server has also handed over a real download
          path. A failed or cancelled run therefore shows neither here -- its
          reason is the error panel in the Overview tab, which is the one place
          that already explains it. */}
      {stage.id === 'delivered' ? (
        <DeliveryReveal job={data} onShowOutputs={() => setTab('assets')} />
      ) : (
        <ProcessingStage job={data} />
      )}

      <div
        role="tablist"
        aria-label={t('monitor.tablist')}
        className="tab-list mb-[var(--spacing-5)]"
        onKeyDown={onTabKeyDown}
      >
        {tabs.map((entry, index) => (
          <button
            key={entry.id}
            ref={(node) => { tabRefs.current[index] = node }}
            type="button"
            role="tab"
            id={`tab-${entry.id}`}
            aria-selected={tab === entry.id}
            aria-controls={`panel-${entry.id}`}
            tabIndex={tab === entry.id ? 0 : -1}
            className="tab-btn"
            onClick={() => setTab(entry.id)}
          >
            {entry.label}
            {entry.id === 'chunks' && chunks.data?.total ? (
              <span className="ms-1 text-[length:var(--text-caption)] tabular-nums" style={{ color: 'var(--color-text-muted)' }}>
                {fa(chunks.data.total)}
              </span>
            ) : null}
          </button>
        ))}
      </div>

      {/* Only the selected panel is mounted, so a hidden tab cannot hold stale
          data or steal focus. */}
      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === 'overview' ? <OverviewTab job={data} /> : null}
        {tab === 'chunks' ? (
          <ChunksTab
            items={chunks.data?.items}
            available={chunks.data?.available ?? false}
            isPending={chunks.isPending}
            isError={chunks.isError}
            onRetry={() => void chunks.refetch()}
          />
        ) : null}
        {tab === 'qa' ? <QaTab job={data} rows={rows} isPending={chunks.isPending} /> : null}
        {tab === 'logs' ? (
          <LogsTab
            events={logs.data?.items}
            isPending={logs.isPending}
            isError={logs.isError}
            onRetry={() => void logs.refetch()}
          />
        ) : null}
        {tab === 'assets' ? <AssetsTab job={data} /> : null}
      </div>

      <ConfirmDialog
        open={confirmCopy !== null}
        title={confirmCopy?.title ?? ''}
        confirmLabel={confirmCopy?.label ?? t('settings.dialog.confirm')}
        cancelLabel={t('settings.dialog.cancel')}
        danger={confirmCopy?.danger ?? false}
        busy={confirming === 'delete' ? remove.isPending : pending === confirming}
        onConfirm={runConfirmed}
        onCancel={() => setConfirming(null)}
      >
        <p>{confirmCopy?.body ?? ''}</p>
      </ConfirmDialog>
    </main>
  )
}

