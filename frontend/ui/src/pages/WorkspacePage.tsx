import { useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from 'react-router-dom'
import { calibrationApi, stateLabel } from '@/lib/calibration'
import { EstimateModal } from '@/components/estimate/EstimateModal'
import { useLanguage } from '@/i18n/useLanguage.ts'
import {
  RescueConflictError,
  api,
  type RescueConflict,
  type RescueImport,
} from '@/lib/api'
import { fa, faBytes, faDate, isStorageQuotaError, serverError } from '@/lib/format'
import { PageHeader } from '@/components/ui/PageHeader.tsx'
import './workspace.css'
/* The upload card reuses `.proc-track.is-indeterminate` for its sending sweep,
   so this page depends on that stylesheet directly rather than on
   `ProcessingStage` happening to be in the same bundle. */
import '@/styles/processing.css'

/**
 * Intake. Get a book into the calibration workshop, or bring work back.
 *
 * ## Why choosing a file does not start a translation
 *
 * This page used to end at `POST /api/jobs`, which uploads *and* starts a
 * worker thread in the same request -- so picking a file began spending money
 * immediately, and the glossary was something that appeared afterwards.
 *
 * Now a book goes to `/api/calibrations` instead. The server cuts it into a few
 * samples, the reader settles the voice and the glossary on those first, and
 * the full run starts from there with the profile locked. Uploading costs
 * nothing, and the wording says so, because now that is true.
 *
 * The rescue path is the exception and stays here: a rescue archive is already
 * translated work being restored, so it is priced through the estimate dialog
 * and then resumed.
 */
/**
 * What differs between the rescue and the copy already on the server.
 *
 * Only the settings that actually differ are listed. The server sends all four,
 * and a book imported twice over produces four identical lines -- which reads as
 * "everything changed" when nothing did, and trains the reader to skim past the
 * lines that matter.
 */
function ConflictDifferences({ detail }: { detail: RescueConflict }) {
  const { t } = useLanguage()
  const LABELS: Record<string, string> = {
    model: t('workspace.conflictModel'),
    from_lang: t('workspace.conflictFrom'),
    to_lang: t('workspace.conflictTo'),
    mode: t('workspace.conflictMode'),
  }
  const changed = Object.entries(detail.differences).filter(
    ([, pair]) => pair.rescue !== pair.server,
  )
  if (changed.length === 0) {
    return (
      <p className="mt-1 text-[length:var(--text-caption)]">
        {t('workspace.conflictSame')}
      </p>
    )
  }
  return (
    <ul className="mt-2 flex flex-col gap-0.5 text-[length:var(--text-caption)]">
      {changed.map(([key, pair]) => (
        <li key={key} className="flex items-baseline gap-2">
          <span className="min-w-16" style={{ color: 'var(--color-text-muted)' }}>
            {LABELS[key] ?? key}
          </span>
          <span>
            <s>{pair.rescue}</s> ← <strong>{pair.server}</strong>
          </span>
        </li>
      ))}
    </ul>
  )
}

export function WorkspacePage() {
  const { t, dir } = useLanguage()
  const client = useQueryClient()
  const navigate = useNavigate()
  const fileInput = useRef<HTMLInputElement | null>(null)

  const [from, setFrom] = useState('EN')
  const [to, setTo] = useState('FA')
  const [model, setModel] = useState('')
  const [outputs, setOutputs] = useState<string[]>([])
  const [dragging, setDragging] = useState(false)
  /* The file the reader picked, held so the card can show its real name, type
     and size while the upload runs. Cleared on success and on a new pick.
     `kind` is the short token for the 36px badge; `label` is the readable name
     for the meta line, because the two have very different room. */
  const [chosen, setChosen] = useState<{ name: string; size: number; kind: string; label: string } | null>(null)
  const [notice, setNotice] = useState<{ text: string; tone: 'ok' | 'warn' | 'error' } | null>(null)

  const models = useQuery({ queryKey: ['models'], queryFn: api.models, staleTime: 60_000 })
  const languages = useQuery({ queryKey: ['languages'], queryFn: api.languages, staleTime: 300_000 })
  const config = useQuery({ queryKey: ['provider-config'], queryFn: api.providerConfig, staleTime: 60_000 })

  // An empty choice means "use the configured default", so the form does not
  // need to know which model that is.
  const effectiveModel = model || config.data?.default_model || ''

  /* The upload does not start a translation.

     `POST /api/calibrations` takes the stored upload and opens a workshop: the
     book is cut into samples, the reader settles the voice and the glossary on
     those, and only then does the full run start. So this page's whole job is
     to get a file into that workshop -- there is no queue here, and no job, and
     nothing is sent to the provider by choosing a file.

     The one exception is a rescue archive, which is already-translated work:
     it goes back through the estimate dialog and resumes, so that path still
     lives here. */
  const [uploaded, setUploaded] = useState<{ path: string; name: string } | null>(null)

  const upload = useMutation({
    mutationFn: async (file: File) => {
      const stored = await api.uploadBook(file)
      return calibrationApi.create({
        upload_id: stored.upload_id,
        model: effectiveModel,
        from_lang: from,
        to_lang: to,
        outputs,
      })
    },
    onSuccess: (result) => {
      void client.invalidateQueries({ queryKey: ['calibrations'] })
      if (fileInput.current) fileInput.current.value = ''
      setChosen(null)
      navigate(`/calibrations/${result.id}`)
    },
    onError: (error) => {
      /* `uploadError` below renders this same message from `upload.error`.
         Setting `notice` here as well printed it twice, one under the other.

         The input is cleared here too. A `<input type="file">` fires `change`
         only when the selection *changes*, so after a failure the reader who
         picks the same file again gets no event at all and the page looks
         dead. Clearing the value makes the re-pick a real change. The card
         stays, so they can still see which file was rejected. */
      if (fileInput.current) fileInput.current.value = ''
      void error
    },
  })

  /** Workshops already open, so a half-finished one is reachable again. */
  const drafts = useQuery({
    queryKey: ['calibrations'],
    queryFn: calibrationApi.list,
    staleTime: 5_000,
  })

  /* A rescue archive, rather than a book.

     `POST /api/jobs/{id}/rescue` produces a zip holding the translated text, the
     chunk list and the settings. There was no way to read one back, so a rescue
     could be downloaded and never used. Dropping one here restores the book and
     its progress, and the same estimate dialog then prices only what is left --
     so the reader sees what resuming will cost before it costs anything.

     The archive's own settings win over the form. It was translated with them,
     and mixing translations from two models in one book produces a glossary
     nobody chose. */
  const [rescued, setRescued] = useState<RescueImport | null>(null)
  const [conflict, setConflict] = useState<{ file: File; detail: RescueConflict } | null>(null)

  const rescue = useMutation({
    mutationFn: (input: { file: File; force?: boolean }) => api.importRescue(input.file, { force: input.force }),
    onSuccess: (result, input) => {
      setConflict(null)
      setRescued(result)
      setUploaded({ path: result.file_path, name: result.filename })
      setChosen(null)
      // The dialog is opened on the restored path, not on the archive: the
      // estimate endpoint reads a book off disk, and the archive is not one.
      setNotice({
        text: t('workspace.rescued', {
          done: fa(result.chunks_already_done),
          total: fa(result.chunk_count_total),
        }),
        tone: 'ok',
      })
      void input
    },
    onError: (error, input) => {
      if (error instanceof RescueConflictError) {
        setConflict({ file: input.file, detail: error.conflict })
        return
      }
      setNotice({
        text: error instanceof Error ? error.message : t('workspace.rescueFailed'),
        tone: 'error',
      })
    },
  })

  const submit = (file: File | null | undefined) => {
    if (!file || upload.isPending || rescue.isPending) return
    setNotice(null)
    setConflict(null)
    setRescued(null)

    /* A rescue archive goes down a different road: it is unpacked server-side and
       the book is already on disk when the estimate dialog opens, so there is no
       upload step to run first. */
    if (/\.zip$/i.test(file.name)) {
      /* `ZIP` in the badge, the readable name in the meta line: the badge is a
         36px square and «نسخهٔ نجات» is 57px of text, which wrapped to two
         lines and spilled out of the box. */
      setChosen({ name: file.name, size: file.size, kind: 'ZIP', label: t('workspace.kindRescue') })
      rescue.mutate({ file })
      return
    }

    if (!/\.(epub|pdf|txt)$/i.test(file.name)) {
      /* A rejected file does not get a card: the card is what the reader sees
         while the server is working on it, and nothing was sent. */
      setChosen(null)
      setNotice({
        text: t('workspace.badFile'),
        tone: 'error',
      })
      return
    }
    setChosen({
      name: file.name,
      size: file.size,
      kind: file.name.split('.').pop()?.toUpperCase() ?? '',
      label: file.name.split('.').pop()?.toUpperCase() ?? '',
    })
    /* Store, then open the workshop. No job, no provider call, no cost: the
       reader chooses the voice on real samples before anything is translated. */
    upload.mutate(file)
  }

  const finish = useMutation({
    mutationFn: () => {
      if (!rescued) return Promise.resolve(null)
      return api.resumeJob(rescued.id)
    },
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ['jobs'] })
      if (rescued) {
        navigate(`/jobs/${rescued.id}`)
        return
      }
    },
  })

  const toggleOutput = (value: string) => {
    setOutputs((previous) =>
      previous.includes(value) ? previous.filter((item) => item !== value) : [...previous, value],
    )
  }

  /**
   * Formats the calibrated run can produce.
   *
   * Deliberately not the full output list from the Python form: the server
   * rejects `srt` and `quality_report` in a calibration session
   * (`CalibrationService.create`), because neither has a final text to write
   * until the run is done. Offering them here would be offering a 422.
   */
  const OUTPUTS = [
    ['json_segments', t('workspace.outMemory')],
    ['txt_bilingual', t('workspace.outBilingual')],
    ['markdown', t('workspace.outMarkdown')],
    ['docx', t('workspace.outDocx')],
    ['translated_pdf', t('workspace.outPdf')],
    ['mobile_pdf', t('workspace.outMobilePdf')],
    ['bilingual_pdf', t('workspace.outBilingualPdf')],
  ] as const

  // Inline, never a full-page replacement: an upload failure must not unmount
  // the form, the settings and the glossary panel the reader just filled in.
  //
  // `serverError` is applied here because the backend's failure reasons are
  // Persian strings (`_friendly_error` in app/web.py). Every other page maps
  // them through it; this one showed the raw message, so an English reader got
  // a Persian sentence in an otherwise English page.
  const uploadError = upload.isError
    ? upload.error instanceof Error
      ? serverError(upload.error.message)
      : t('workspace.uploadFailed')
    : null

  // Phase 1 (leftover 2-2): a full storage quota is not a dead end. The
  // storage card -- usage, quota, the largest books -- lives at /account/usage,
  // so the refusal links there rather than leaving the reader guessing which
  // files to delete.
  const quotaError = upload.isError
    && upload.error instanceof Error
    && isStorageQuotaError(upload.error.message)

  return (
    <main className="page" dir={dir}>
      <PageHeader
        eyebrow={t('workspace.eyebrow')}
        title={t('workspace.title')}
        subtitle={t('workspace.subtitle')}
        actions={
          <Link to="/help" className="btn btn-secondary">
            {t('nav.help')}
          </Link>
        }
      />

      <ol className="intake-flow" aria-label={t('workspace.flowLabel')}>
        {[
          t('workspace.flowIntake'),
          t('workspace.flowWorkshop'),
          t('workspace.flowQueue'),
          t('workspace.flowRead'),
        ].map((label, index) => (
          <li
            key={label}
            className="intake-flow-step"
            data-state={index === 0 ? 'current' : 'upcoming'}
            aria-current={index === 0 ? 'step' : undefined}
          >
            <span className="intake-flow-index" aria-hidden="true">
              {fa(index + 1)}
            </span>
            <span className="intake-flow-label">{label}</span>
          </li>
        ))}
      </ol>

      {/* `min-w-0` on BOTH grid items, and it is load-bearing on the outer pair.
          A grid item defaults to `min-width: auto`, which means it may not be
          smaller than its widest content. The workshop list carries real book
          filenames — one is 150 characters of "Robert C. Martin Series…" — so
          the inner column grew to its max-content and pushed the document to
          1,608px on a 390px phone: the whole page scrolled sideways and the
          selects measured 1,550px wide.

          `minmax(0,1fr)` on the outer track only bounds the TRACK; the item
          inside still refuses to shrink unless it is told it may. */}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="grid min-w-0 gap-4">
          {/* ---- drop zone ----
              `role="group"` with a label, not `role="button"`: the zone itself
              is not keyboard-operable (drag only), and the labelled file input
              inside is the keyboard path. A button role here would bury a
              native control inside a fake one. */}
          <div
            role="group"
            aria-label={t('workspace.dropLabel')}
            className="drop-zone grid place-items-center rounded-[var(--radius-panel)] border-2 border-dashed p-10 text-center"
            data-dragging={dragging ? 'true' : 'false'}
            style={{
              borderColor: dragging ? 'var(--color-primary)' : 'var(--color-border-strong)',
              /* The resting fill is the shared glass material, owned by
                 `surfaces.css`; setting it here would be an inline style and
                 would outrank the material. Only the drag feedback is inline,
                 and it is a translucent tint so the glass still reads through
                 it. */
              background: dragging
                ? 'color-mix(in srgb, var(--color-primary) 18%, transparent)'
                : undefined,
            }}
            onDragOver={(event) => {
              event.preventDefault()
              setDragging(true)
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(event) => {
              event.preventDefault()
              setDragging(false)
              submit(event.dataTransfer.files[0])
            }}
          >
            <span className="drop-glyph" aria-hidden="true">
              <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 16V4" />
                <path d="m7 9 5-5 5 5" />
                <path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" />
              </svg>
            </span>
            <strong className="drop-title">{t('workspace.drop')}</strong>
            <span className="drop-hint">{t('workspace.dropHint')}</span>
            <span className="drop-formats" aria-hidden="true">
              <span>EPUB</span><span>PDF</span><span>TXT</span><span>ZIP</span>
            </span>
            <label className="btn btn-primary mt-3">
              {t('workspace.choose')}
              <input
                ref={fileInput}
                type="file"
                accept=".epub,.pdf,.txt,.zip"
                disabled={upload.isPending || rescue.isPending}
                className="sr-only"
                onChange={(event) => submit(event.target.files?.[0])}
              />
            </label>
          </div>

          {uploadError ? (
            <p role="alert" className="alert alert-error">
              {uploadError}{' '}
              {quotaError ? <Link to="/account/usage">{t('workspace.quotaLink')}</Link> : null}
            </p>
          ) : null}

          {/* ---- the chosen file ----

              The card exists so the reader can see what they picked before and
              while it is sent: name, format, size. It appears the moment a file
              is accepted, not when the server answers, because the file is
              already on its way and a silent drop zone reads as a dead click.

              There is no percentage here and there cannot be one: the upload
              goes through `fetch` with a `FormData` body, which reports no
              progress events. A fabricated bar would be the one lie on a page
              whose whole promise is that picking a file costs nothing. The
              indeterminate line says "sending" and claims nothing more. */}
          {chosen ? (
            <div className="surface-card flex min-w-0 items-center gap-[var(--spacing-3)] p-[var(--spacing-4)]">
              {/* The badge is a fixed 36px square, so it can only hold a short
                  token. A rescue used to put the whole Persian word
                  «نسخهٔ نجات» in here: 57px of text in a 36px box, which wrapped
                  to two lines and spilled 5px out of the top and bottom. The
                  long name lives in the meta line below, where it has room. */}
              <span
                className="grid h-9 min-w-9 flex-none place-items-center rounded-[var(--radius-control)] px-1 text-[length:var(--text-caption)] font-extrabold"
                style={{ background: 'var(--color-primary-subtle)', color: 'var(--color-text-brand)' }}
                aria-hidden="true"
              >
                {chosen.kind}
              </span>
              <span className="min-w-0 flex-1">
                {/* `dir="ltr"` on the truncating element itself: in an RTL page
                    the ellipsis otherwise lands on the wrong end and a Latin
                    filename loses the part that identifies the book. */}
                <strong
                  dir="ltr"
                  className="block truncate text-right text-[length:var(--text-body)]"
                  title={chosen.name}
                >
                  {chosen.name}
                </strong>
                <small className="block text-[length:var(--text-caption)]" style={{ color: 'var(--color-text-muted)' }}>
                  {faBytes(chosen.size)} · {chosen.label}
                </small>
                {/* The sweep is shown only while something is actually in
                    flight. On a failed upload the card stays -- so the reader
                    can see which file was rejected -- but a moving bar over a
                    dead request would claim work that is not happening.

                    It reuses `.proc-track.is-indeterminate` rather than
                    hand-rolling the keyframes inline: that class already owns
                    the sweep AND its `prefers-reduced-motion` branch, which
                    collapses it to a static muted bar. An inline
                    `animation: proc-sweep ...` here would have depended on
                    `processing.css` being loaded by a component on another
                    route, and would have kept sweeping for a reader who asked
                    for no motion. */}
                {upload.isPending || rescue.isPending ? (
                  <span className="proc-track is-indeterminate mt-[var(--spacing-2)]" aria-hidden="true">
                    <span className="proc-fill" />
                  </span>
                ) : null}
              </span>
            </div>
          ) : null}

          {/* ---- the conflict question ----

              A rescue carries the settings it ran with, so importing it over a
              book that is already queued would change that book's language pair,
              model or glossary without asking. A different model means a
              different bill, and translations from two models in one book
              produce a glossary nobody chose -- so the reader is asked, and is
              shown what differs rather than a bare "already exists". */}
          {conflict ? (
            <div className="alert alert-warning" role="alertdialog" aria-label={t('workspace.conflictTitle')}>
              <p className="font-bold">
                <span aria-hidden="true">⚠</span> {t('workspace.conflictTitle')}
              </p>
              <p className="mt-1">
                {t('workspace.conflictBody', {
                  done: fa(conflict.detail.progress.completed),
                  total: fa(conflict.detail.progress.total),
                  rdone: fa(conflict.detail.rescued.chunks_already_done),
                  rtotal: fa(conflict.detail.rescued.chunk_count_total),
                })}
              </p>
              <ConflictDifferences detail={conflict.detail} />
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => {
                    if (conflict.file) rescue.mutate({ file: conflict.file, force: true })
                  }}
                >
                  {t('workspace.useRescue')}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setConflict(null)}
                >
                  {t('workspace.keepCurrent')}
                </button>
              </div>
            </div>
          ) : null}

          {notice ? (
            <p
              role={notice.tone === 'error' ? 'alert' : 'status'}
              className={`alert ${notice.tone === 'ok' ? 'alert-info' : notice.tone === 'warn' ? 'alert-warning' : 'alert-error'}`}
            >
              {notice.text}
            </p>
          ) : null}

          {upload.isPending ? (
            <p role="status" className="alert alert-info">
              {t('workspace.preparing')}
            </p>
          ) : null}

          {/* ---- settings ---- */}
          <section className="surface-card intake-panel p-5" aria-labelledby="settings-heading">
            <h2 id="settings-heading" className="panel-title mb-4">
              <span className="panel-step" aria-hidden="true">{fa(2)}</span>
              {t('workspace.settings')}
            </h2>

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="grid gap-1">
                <span className="label">{t('workspace.from')}</span>
                <select className="field" value={from} onChange={(event) => setFrom(event.target.value)}>
                  {(languages.data?.items ?? []).map((language) => (
                    <option key={language.code} value={language.code}>
                      {language.name} ({language.code})
                    </option>
                  ))}
                </select>
              </label>

              <label className="grid gap-1">
                <span className="label">{t('workspace.to')}</span>
                <select className="field" value={to} onChange={(event) => setTo(event.target.value)}>
                  {(languages.data?.items ?? []).map((language) => (
                    <option key={language.code} value={language.code}>
                      {language.name} ({language.code})
                    </option>
                  ))}
                </select>
              </label>

              {/* ---- swap ----

                  Placed between the pair rather than beside them, and disabled
                  when the two are the same: swapping a pair with itself is not a
                  no-op the reader can see, it just looks broken.

                  There is no auto-detect control here, and there is no room for
                  one: the backend exposes five languages and no detection
                  endpoint, so a "detect" button would be a promise the server
                  cannot keep. The source language is always an explicit choice. */}
              <div className="flex items-center justify-between gap-2 sm:col-span-2">
                <p
                  className="text-[length:var(--text-caption)]"
                  style={{ color: 'var(--color-text-muted)' }}
                >
                  {t('workspace.pairHint')}
                </p>
                <button
                  type="button"
                  className="btn btn-secondary flex-none"
                  disabled={from === to}
                  title={from === to ? t('workspace.swapDisabled') : undefined}
                  onClick={() => {
                    setFrom(to)
                    setTo(from)
                  }}
                >
                  <span aria-hidden="true">⇄</span> {t('workspace.swap')}
                </button>
              </div>

              <label className="grid gap-1 sm:col-span-2">
                <span className="label">{t('workspace.model')}</span>
                <select className="field" value={model} onChange={(event) => setModel(event.target.value)}>
                  {/* Empty means "the configured default", so the form does not
                      hardcode a model the way the Python form did. */}
                  <option value="">
                    {t('workspace.modelDefault', { model: config.data?.default_model ?? '—' })}
                  </option>
                  {(models.data?.items ?? []).map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.id}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <p
              className="mt-4 text-[length:var(--text-caption)]"
              style={{ color: 'var(--color-text-muted)' }}
            >
              {t('workspace.settingsNote')}
            </p>

            <fieldset className="mt-5">
              <legend className="label mb-2">{t('workspace.extraOutputs')}</legend>
              <div className="flex flex-wrap gap-x-5 gap-y-2">
                {OUTPUTS.map(([value, label]) => (
                  <label key={value} className="flex items-center gap-2 text-[length:var(--text-label)]">
                    <input
                      type="checkbox"
                      checked={outputs.includes(value)}
                      onChange={() => toggleOutput(value)}
                    />
                    {label}
                  </label>
                ))}
              </div>
            </fieldset>
          </section>

          {/* ---- workshops already open ----
              A workshop is where the decisions live, so a half-finished one
              has to be reachable from here. Dropping the file again would open a
              second session and lose the approvals already paid for. */}
          <section className="surface-card intake-panel p-5" aria-labelledby="drafts-heading">
            <h2 id="drafts-heading" className="panel-title">
              <span className="panel-step" aria-hidden="true">{fa(0)}</span>
              {t('workspace.openShops')}
            </h2>
            {drafts.isPending ? (
              <div className="skeleton mt-3" style={{ height: 64 }} />
            ) : drafts.isError ? (
              <p role="alert" className="alert alert-error mt-3">
                {t('workspace.shopsFailed')}
              </p>
            ) : (drafts.data?.items.length ?? 0) === 0 ? (
              <p className="mt-2 text-[length:var(--text-caption)]" style={{ color: 'var(--color-text-muted)' }}>
                {t('workspace.noShops')}
              </p>
            ) : (
              /* `min-w-0` on the row as well as the text block: `truncate` needs a
                 parent that has been told it may shrink, and a grid item is not
                 told that by default. The state badge is `flex-none` so it keeps
                 its own width instead of being squeezed to an ellipsis. */
              <ul className="mt-3 grid min-w-0 gap-2">
                {drafts.data?.items.map((draft) => (
                  <li key={draft.id} className="min-w-0">
                    <Link
                      to={`/calibrations/${draft.id}`}
                      className="flex min-w-0 items-center justify-between gap-3 rounded-[var(--radius-control)] border p-[var(--spacing-3)] no-underline"
                      style={{ borderColor: 'var(--color-border)' }}
                    >
                      <span className="min-w-0">
                        {/* The name is data, not a label: a real filename runs to
                            150 characters, so the full path goes in `title` and
                            the visible line is bounded rather than reflowed into
                            a dozen lines.

                            `dir="ltr"` on THIS element, and not a `<bdi>` around
                            the text: `text-overflow: ellipsis` puts the cut at
                            the *containing block's* inline end, and the page is
                            RTL, so the visible half was the tail —
                            "...ructure and Design-Pearson Education _2017_" —
                            with the part that identifies the book gone. An
                            isolate reorders the text but leaves the ellipsis
                            where it was; only the direction of the truncating
                            box moves it. `text-right` keeps the name against
                            the badge it sits beside. */}
                        <strong
                          dir="ltr"
                          className="block truncate text-right text-[length:var(--text-body)]"
                          title={draft.filename}
                        >
                          {draft.filename}
                        </strong>
                        <small
                          className="block text-[length:var(--text-caption)]"
                          style={{ color: 'var(--color-text-muted)' }}
                        >
                          {faDate(draft.updated_at)}
                        </small>
                      </span>
                      <span className="badge flex-none">{stateLabel(draft.state)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        {/* ---- what happens next ---- */}
        <aside className="surface-card intake-guide h-fit min-w-0 p-5">
          <p className="intake-guide-eyebrow">{t('workspace.freeNote')}</p>
          <h2 className="panel-title mt-1">{t('workspace.afterUpload')}</h2>
          <ol className="mt-4 grid gap-3">
            {[
              [t('workspace.after1t'), t('workspace.after1b')],
              [t('workspace.after2t'), t('workspace.after2b')],
              [t('workspace.after3t'), t('workspace.after3b')],
              [t('workspace.after4t'), t('workspace.after4b')],
            ].map(([title, body], index) => (
              <li key={title} className="intake-guide-step">
                <span className="intake-guide-index" aria-hidden="true">
                  {fa(index + 1)}
                </span>
                <span className="min-w-0">
                  <strong className="intake-guide-title">{title}</strong>
                  <span className="intake-guide-body">{body}</span>
                </span>
              </li>
            ))}
          </ol>
          <p
            className="mt-4 text-[length:var(--text-caption)]"
            style={{ color: 'var(--color-text-muted)' }}
          >
            {t('workspace.freeNote')}
          </p>
        </aside>
      </div>

      {/* The estimate dialog is the RESCUE path now.
          A rescue carries an already-priced remainder: some chunks are done and
          the rest are not, and what resuming will cost is the question. A fresh
          upload has no such number -- its cost depends on the profile that does
          not exist yet -- so it goes to the workshop instead, which quotes it
          against real samples. */}
      <EstimateModal
        open={rescued !== null && uploaded !== null}
        onClose={() => {
          setUploaded(null)
          setRescued(null)
        }}
        filePath={uploaded?.path ?? ''}
        bookTitle={uploaded?.name ?? ''}
        request={{
          /* A rescue's own settings, not the form's. The estimate has to price
             the run the resume will actually make, and that is the rescued job's
             model and language pair. Mode is always fast now: batch modes were
             removed, and the server normalizes anything else to fast anyway. */
          model: rescued?.model || effectiveModel,
          mode: 'fast',
          concurrency: config.data?.max_concurrency,
          glossary_auto: false,
          from_lang: rescued?.from_lang || from,
          to_lang: rescued?.to_lang || to,
        }}
        starting={finish.isPending}
        onStart={() => {
          setRescued(null)
          setUploaded(null)
          finish.mutate()
        }}
      />
    </main>
  )
}
