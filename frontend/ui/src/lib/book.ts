/**
 * Turning one book's files and jobs into what the book workspace shows.
 *
 * ## Why this is a `.ts` and not part of the page
 *
 * The book workspace answers questions that are easy to get subtly wrong and
 * impossible to check by looking at the screen: which of a book's files is a
 * translation, which job a translation belongs to, what order the runs should
 * be read in, and what the page says when a book has been uploaded but never
 * translated. `node --test` has no DOM, so those decisions live here as plain
 * functions and `tests/book.test.ts` drives them directly.
 *
 * ## The data model this reflects, and does not invent
 *
 * There is no `projects` table. A **book** is a row in `library_books`. A
 * **translation** is a row in `jobs`, reached from the book through the
 * `files` table, which carries both `book_id` and `job_id`. One book can own
 * several translation jobs -- that is already representable and already
 * returned by `GET /api/library/{id}/files`, so "several translations of one
 * book" needs no new entity and no new endpoint.
 *
 * What does **not** exist, and is therefore never modelled here:
 *
 * - **Translation versions.** A second run is a second *job*, not a version of
 *   the first. There is no version id, no parent, no diff and no restore.
 * - **Editable translated text.** No endpoint writes chunk text back.
 *
 * `versions` on a library variant is a trap worth naming: it is the list of
 * *output assets* for one job (main + named files), not translation versions.
 * Nothing here reads it.
 */

import type { Job, LibraryBook, LibraryVariant } from './api'

/**
 * One translation run of a book.
 *
 * `jobId` is the identity. `variant` is the translated file row that points at
 * it, which is where the download path and the reader path come from.
 */
export interface BookTranslation {
  jobId: string
  /** The translated file row. Its `download`/`reader` are real server routes. */
  variant: LibraryVariant
  /** The live job payload, when `/api/jobs` returned one for this id. */
  job: Job | null
  /** Status as the server reports it, from the job when present. */
  status: string
  /** Real chunk counts. `total` of 0 means the server has not counted yet. */
  progress: { completed: number; total: number }
  /** Provider cost for this run, rounded server-side. */
  cost: number
  /** Model that produced this run, `''` when the server did not record one. */
  model: string
  /** ISO stamp of the last change, for ordering and display. */
  updatedAt: string
}

/**
 * The translations of one book, newest first.
 *
 * Only `kind === 'translated'` rows with a `job_id` are translations. The
 * uploaded original is a `kind === 'original'` row and is not a run.
 *
 * A file row whose job is missing from `/api/jobs` is still listed: the file
 * exists, the download works, and hiding it because the in-memory job registry
 * was restarted would make a finished book disappear. Its status falls back to
 * the file's own `status`, which the library endpoint fills in.
 */
export function bookTranslations(
  book: LibraryBook,
  jobs: readonly Job[] = [],
): BookTranslation[] {
  const byId = new Map(jobs.map((job) => [job.id, job]))
  const rows = (book.variants ?? []).filter(
    (variant) => variant.kind === 'translated' && Boolean(variant.job_id),
  )

  const translations = rows.map((variant): BookTranslation => {
    const job = byId.get(variant.job_id) ?? null
    return {
      jobId: variant.job_id,
      variant,
      job,
      status: job?.status ?? variant.status ?? 'unknown',
      progress: job?.progress
        ? { completed: job.progress.completed, total: job.progress.total }
        : { completed: variant.progress?.completed ?? 0, total: variant.progress?.total ?? 0 },
      cost: job ? jobCost(job) : (variant.cost ?? 0),
      model: job?.model || variant.model || '',
      updatedAt: job?.updated_at || variant.created_at || book.updated_at,
    }
  })

  /* Newest first. `updated_at` is an ISO stamp from the server, so a string
     compare orders correctly; an unparseable value sorts last rather than
     throwing the list away. */
  return translations.sort((a, b) => stamp(b.updatedAt) - stamp(a.updatedAt))
}

/** A job's cost. The payload carries `estimated_cost` only inside the library
 *  variant, so the job itself contributes nothing here; kept as a function so
 *  the fallback is in one place. */
function jobCost(job: Job): number {
  const record = job as unknown as { estimated_cost?: number }
  return typeof record.estimated_cost === 'number' ? record.estimated_cost : 0
}

function stamp(value: string | null | undefined): number {
  if (!value) return 0
  const parsed = Date.parse(value)
  return Number.isNaN(parsed) ? 0 : parsed
}

/**
 * How much attention a run needs, lowest first.
 *
 * The order is the product decision: a book workspace is opened to find out
 * what needs doing. Work in flight is the most urgent thing on the page, a
 * failure is the thing that costs money if it is missed, and a finished run is
 * the thing that needs nothing. Within a band, newest first.
 *
 * `stopping` sits with `running`: it is in flight, not at rest.
 */
const ATTENTION: Record<string, number> = {
  running: 0,
  stopping: 0,
  queued: 1,
  failed: 2,
  paused: 3,
  cancelled: 4,
  completed: 5,
}

export function attentionRank(status: string): number {
  return ATTENTION[status] ?? 4
}

/**
 * The same runs, ordered by what needs attention.
 *
 * A stable sort on the rank alone would scramble runs inside a band, so the
 * input order (already newest-first from `bookTranslations`) is preserved by
 * sorting on the rank only -- `Array.prototype.sort` is stable in every engine
 * this ships on.
 */
export function byAttention(
  translations: readonly BookTranslation[],
): BookTranslation[] {
  return [...translations].sort((a, b) => attentionRank(a.status) - attentionRank(b.status))
}

/**
 * Which run the page should open on.
 *
 * The first one that needs attention, else the newest. `preferred` wins when it
 * is one of the runs, so a selection survives a poll that reorders the list.
 */
export function defaultTranslation(
  translations: readonly BookTranslation[],
  preferred?: string | null,
): BookTranslation | null {
  if (translations.length === 0) return null
  if (preferred) {
    const match = translations.find((entry) => entry.jobId === preferred)
    if (match) return match
  }
  return byAttention(translations)[0] ?? null
}

/** Runs that are still moving, so the page keeps polling. */
export function hasLiveRun(translations: readonly BookTranslation[]): boolean {
  return translations.some(
    (entry) => entry.status === 'running' || entry.status === 'queued' || entry.status === 'stopping',
  )
}

/**
 * Whether this run can be opened in the in-app reader.
 *
 * The backend guards every reader endpoint on `filetype == 'epub'` and answers
 * 404 otherwise, so a PDF or DOCX translation has no reader at all. Saying so
 * on the page is honest; offering a link that 404s is not.
 */
export function canRead(translation: BookTranslation | null): boolean {
  if (!translation) return false
  if (!translation.variant.reader) return false
  const filetype = (translation.job?.filetype ?? '').toLowerCase()
  /* A missing job payload is not evidence of EPUB, but the library only sets
     `reader` for an EPUB variant, so the presence of the path is the signal
     when the job is gone. */
  return filetype === '' ? true : filetype === 'epub'
}

/**
 * The outputs a run produced, as `[name, href]`, main file first.
 *
 * `asset_downloads` is the only map carrying fetchable URLs -- `assets` holds
 * server paths, and a path is not a URL. When the job payload is missing (the
 * registry restarted) the single main download is still known from the file
 * row, and that is all that is offered rather than guessing at names.
 */
export function outputsOf(translation: BookTranslation | null): [string, string][] {
  if (!translation) return []
  const downloads = translation.job?.asset_downloads ?? {}
  const entries = Object.entries(downloads)
  if (entries.length > 0) {
    return entries.sort(([a], [b]) => (a === 'main' ? -1 : b === 'main' ? 1 : a.localeCompare(b)))
  }
  return translation.variant.download ? [['main', translation.variant.download]] : []
}

/**
 * The language pair of a run, as the server recorded it.
 *
 * `job` is authoritative; the variant's `language` is the target only, so the
 * source is `''` when the job payload is gone. Never guessed from the book.
 */
export function languagePair(translation: BookTranslation | null): { from: string; to: string } {
  if (!translation) return { from: '', to: '' }
  return {
    from: (translation.job?.source_language ?? '').toUpperCase(),
    to: (translation.job?.target_language ?? translation.variant.language ?? '').toUpperCase(),
  }
}

/**
 * The language pair for the book as a whole, for the header band.
 *
 * Taken from the newest run that has one. A book that has never been translated
 * has no pair to show, and the header says nothing rather than inventing EN→FA.
 */
export function bookLanguagePair(
  translations: readonly BookTranslation[],
): { from: string; to: string } {
  for (const entry of translations) {
    const pair = languagePair(entry)
    if (pair.from && pair.to) return pair
  }
  return { from: '', to: '' }
}

/**
 * What the rail says about a run in one line.
 *
 * Real numbers only. A run the server has not counted yet reports `0 of 0`, and
 * that is shown as "not counted" rather than as `0%` -- the difference between
 * "nothing done" and "not measured" matters to someone deciding whether to wait.
 */
export function runSummary(translation: BookTranslation): {
  completed: number
  total: number
  percent: number | null
} {
  const { completed, total } = translation.progress
  if (total <= 0) return { completed, total, percent: null }
  return { completed, total, percent: Math.round((completed * 100) / total) }
}
