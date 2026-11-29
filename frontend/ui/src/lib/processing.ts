/* `.ts` on the specifier, like `calibration.ts` and `chunks.ts` do.

   `node --test` strips types but resolves nothing, so an extensionless import
   fails with ERR_MODULE_NOT_FOUND and takes the whole file -- and every
   decision in it -- out of the suite. */

/**
 * What the processing surface is allowed to say, derived from the job.
 *
 * ## Why this is a separate module
 *
 * The signature animation is the most tempting place in the product to lie.
 * A stage list reads better than a progress bar, so the obvious move is to
 * show "Reading → Understanding → Translating → Reviewing → Preparing" and
 * walk down it on a timer. That would be five fabricated facts in a row.
 *
 * The backend exposes exactly seven statuses and a real
 * `progress: {completed, total, percent}`. There is no "understanding" event
 * and no QA pass in this flow at all -- `quality_report` is rejected by
 * `CalibrationService.create`, so a review stage would describe work that
 * never happens. So the mapping below is total and honest: every status the
 * server can report maps to a stage, and a stage is only *determinate* when
 * the server has actually counted something.
 *
 * Keeping it here, pure and DOM-free, is what lets `tests/processing.test.ts`
 * assert the honesty rules directly instead of trusting the component.
 */

/** The seven statuses `_job_payload` can report. Nothing else exists. */
export type JobStatus =
  | 'queued'
  | 'running'
  | 'stopping'
  | 'paused'
  | 'completed'
  | 'failed'
  | 'cancelled'

/**
 * A stage the processing surface can render.
 *
 * `waiting` and `preparing` are the two indeterminate stages: the server has
 * not counted chunks yet, so no percentage may be shown. `translating` is the
 * only stage that carries real numbers.
 */
export type StageId =
  | 'waiting'
  | 'preparing'
  | 'translating'
  | 'finishing'
  | 'paused'
  | 'delivered'
  | 'failed'
  | 'cancelled'

/** The subset of a job payload this module reads. */
export interface ProcessingInput {
  status: string
  progress?: { completed?: number | null; total?: number | null; percent?: number | null } | null
  eta_seconds?: number | null
  error?: string | null
  /** Present only once the server has written an output file. */
  download?: string | null
}

export interface ProcessingStage {
  id: StageId
  /**
   * Whether the numbers on screen are real counts from the server.
   *
   * When false the surface must render an indeterminate animation and no
   * percentage, no ETA and no chunk counts. This is the single flag that keeps
   * the animation from inventing progress.
   */
  determinate: boolean
  /** Real completed chunks. Always 0 when `determinate` is false. */
  completed: number
  /** Real total chunks. Always 0 when `determinate` is false. */
  total: number
  /** Clamped 0-100, and only ever a real ratio. */
  percent: number
  /** Real server ETA in seconds, or null. Never estimated here. */
  etaSeconds: number | null
  /** True while the job can still change, so the page keeps polling. */
  live: boolean
  /** True when the run ended without delivering a book. */
  terminal: boolean
}

/** Statuses that are still moving. `stopping` is in flight, not at rest. */
const LIVE: ReadonlySet<string> = new Set(['queued', 'running', 'stopping'])

/** Statuses after which nothing will change without the user acting. */
const TERMINAL: ReadonlySet<string> = new Set(['completed', 'failed', 'cancelled'])

export function isLiveStatus(status: string): boolean {
  return LIVE.has(status)
}

/**
 * A count the server actually reported, or null.
 *
 * `null` and `0` are different answers and the difference matters: a queued
 * job has `total: 0` because nothing has been counted, while a finished job
 * legitimately has `completed: 0` only if it had no chunks. Treating a missing
 * number as zero is how an indeterminate state turns into a fake 0%.
 */
function realCount(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null
}

/**
 * Map a job payload onto the one stage it may honestly display.
 *
 * The rules, in order:
 *
 * 1. `completed` wins over everything -- but only when the server also gave a
 *    download path. A `completed` status with no output file is a job that has
 *    not finished writing, and announcing "your book is ready" over a missing
 *    file is the worst failure available here, so it stays `finishing`.
 * 2. `failed` and `cancelled` are terminal and carry the server's own reason.
 * 3. `paused` is at rest and resumable; it shows the exact remainder.
 * 4. `stopping` means in-flight work is finishing, which is not the same as
 *    paused and must not read as one.
 * 5. `running` with a real total is the only determinate progress state.
 * 6. `running` without a total, and `queued`, are indeterminate.
 *
 * An unknown status falls through to `waiting` rather than to a guess: a new
 * backend status should read as "not started yet", which is true, rather than
 * as a stage that claims work is happening.
 */
export function processingStage(job: ProcessingInput): ProcessingStage {
  const status = String(job.status ?? '')
  const live = isLiveStatus(status)
  const terminal = TERMINAL.has(status)

  const total = realCount(job.progress?.total)
  const completedRaw = job.progress?.completed
  const completed =
    typeof completedRaw === 'number' && Number.isFinite(completedRaw) && completedRaw > 0
      ? completedRaw
      : 0

  /* The percentage is computed from the counts, not read from `percent`.
     `_job_payload` rounds `completed * 100 / total`, so the field agrees with
     the counts today -- but a resume can leave `percent` outside 0-100 (the
     Python monitor clamped it before assigning a width), and a clamped number
     read from the server would disagree with the counts beside it. Deriving it
     means the bar and the fraction can never contradict each other. */
  const percent =
    total === null ? 0 : Math.max(0, Math.min(100, Math.round((completed * 100) / total)))

  const base = {
    completed: total === null ? 0 : completed,
    total: total ?? 0,
    percent: total === null ? 0 : percent,
    etaSeconds: null as number | null,
    live,
    terminal,
  }

  if (status === 'completed') {
    /* A completed job with no output path has nothing to deliver yet. */
    if (!job.download) {
      return { ...base, id: 'finishing', determinate: total !== null, live: true, terminal: false }
    }
    return { ...base, id: 'delivered', determinate: total !== null, live: false, terminal: true }
  }

  if (status === 'failed') {
    return { ...base, id: 'failed', determinate: total !== null, live: false, terminal: true }
  }

  if (status === 'cancelled') {
    return { ...base, id: 'cancelled', determinate: total !== null, live: false, terminal: true }
  }

  if (status === 'paused') {
    return { ...base, id: 'paused', determinate: total !== null, live: false, terminal: false }
  }

  if (status === 'stopping') {
    return { ...base, id: 'finishing', determinate: total !== null, live: true, terminal: false }
  }

  if (status === 'running') {
    if (total === null) {
      /* Running, but the chunker has not reported a total yet. Indeterminate. */
      return { ...base, id: 'preparing', determinate: false, live: true, terminal: false }
    }
    const eta =
      typeof job.eta_seconds === 'number' && Number.isFinite(job.eta_seconds) && job.eta_seconds > 0
        ? job.eta_seconds
        : null
    return { ...base, id: 'translating', determinate: true, etaSeconds: eta, live: true, terminal: false }
  }

  /* `queued`, and anything the server adds later that we do not know yet. */
  return { ...base, id: 'waiting', determinate: false, live, terminal: false }
}

/**
 * How many of the five visual beats the surface should show as reached.
 *
 * The design system specifies five beats (read, understand, translate, review,
 * prepare). Only three of them are backed by this backend, so the surface
 * renders three: `waiting`, `translating`, `finishing`. This returns the
 * ordinal of the current beat so the illustration can move without inventing
 * intermediate stages -- and it returns 0 for the terminal states, which have
 * their own composition.
 */
export function stageOrdinal(stage: ProcessingStage): number {
  switch (stage.id) {
    case 'waiting':
    case 'preparing':
      return 1
    case 'translating':
      return 2
    case 'finishing':
      return 3
    default:
      return 0
  }
}

/**
 * The i18n key for a stage's label.
 *
 * Returned rather than the string itself so this module stays free of the
 * locale layer and can be tested without one. The component resolves it.
 */
export function stageLabelKey(stage: ProcessingStage): string {
  return `process.stage.${stage.id}`
}
