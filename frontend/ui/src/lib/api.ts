/**
 * Typed bindings for the Python backend.
 *
 * Every shape here was captured from a live response in
 * `docs/inventory/` (Phase 0), not guessed. When the backend contract changes,
 * `npm run check:api` re-captures and the diff shows the drift.
 */
import type { AuthEvent, AuthMeResponse, AuthResponse, AuthSession } from './auth.ts'
import type { Preferences, PreferencesMeta, PreferencesPatch } from './preferences.ts'

export type JobStatus =
  | 'queued'
  | 'running'
  | 'stopping'
  | 'paused'
  | 'stopped'
  | 'completed'
  | 'failed'
  | 'cancelled'

export type Health = 'green' | 'yellow' | 'red'

export interface HealthPayload {
  status: 'ready' | 'error'
  message: string
}

export interface DashboardSummary {
  active_jobs: number
  paused_jobs: number
  completed_jobs: number
  failed_jobs: number
  total_books: number
  storage_free: number
  api_status: string
  estimated_cost: number
}

export interface Job {
  id: string
  filename: string
  filetype: string
  file_size: number
  source_language: string
  target_language: string
  model: string
  mode: string
  status: JobStatus
  created_at: string
  started_at: string | null
  updated_at: string
  output_path: string | null
  progress: { completed: number; total: number; percent: number }
  health: Health
  eta_seconds: number
  chunks_per_minute: number
  log: string
  error: string | null
  can_stop: boolean
  can_cancel: boolean
  can_resume: boolean
  rescue: string
  assets: Record<string, string>
  qa_report: string | null
  quality: Record<string, number> | null
  style: string
  download?: string
  asset_downloads?: Record<string, string>
  /** The same files, served inline by the app instead of downloaded. */
  preview?: string
  asset_previews?: Record<string, string>
  reader?: string
}

export interface JobChunk {
  id: string
  chapter: string
  source: string
  target: string
  flagged: boolean
}

export interface JobEvent {
  id?: number
  job_id?: string
  job?: {
    id: string
    filename: string | null
    status: string | null
    model: string | null
  } | null
  level: string
  category?: string
  event: string
  message: string
  timestamp: string
  recoverable?: boolean | number
  data?: Record<string, unknown>
}

export interface LogQuery {
  level?: string
  category?: string
  job_id?: string
  since?: string
  until?: string
  q?: string
  limit?: number
  before_id?: number
  scope?: 'mine' | 'all'
}

export interface LogListResponse {
  items: JobEvent[]
  has_more: boolean
  next_before_id: number | null
}

export interface LogSummary {
  total: number
  by_level: Record<string, number>
  by_category: Record<string, number>
  since: string | null
}

export type SystemSettingType = 'int' | 'float' | 'bool' | 'string' | 'url' | 'model'

export interface SystemSettingItem {
  key: string
  section: string
  type: SystemSettingType
  value: string | number | boolean
  default: string | number | boolean
  source: 'config' | 'env' | 'default'
  editable: boolean
  restart_required: boolean
  read_only: boolean
  min: number | null
  max: number | null
  env: string | null
  effective?: string
}

export interface SystemSettingsResponse {
  sections: Array<{ key: string; items: SystemSettingItem[] }>
  meta: {
    is_admin: boolean
    hosted: boolean
    config_path: string | null
    updated_at: number | null
    env_overrides: string[]
  }
}

export interface JobListResponse {
  items: Job[]
  total: number
}

export interface ChunksResponse {
  items: JobChunk[]
  total: number
  available: boolean
  translated: number
}

export interface Chapter {
  id: number
  title: string
  path: string
}

export interface ChapterContent {
  id: number
  title: string
  /** Already sanitised by the Python `sanitize_html` boundary. Render with
       dangerouslySetInnerHTML and never re-sanitise on this side. */
  html: string
}

export interface ChapterBlock {
  id: string
  position: number
  original: string
  translation: string
  original_html: string
  translation_html: string
}

/**
 * One approved glossary pair for in-reader highlighting, from
 * `GET /api/reader/:id/glossary`. The job's own snapshot — the same terms
 * the book was translated with — longest source first, capped at 40.
 */
export interface ReaderGlossaryTerm {
  source_term: string
  target_term: string
}

/* ------------------------------------------------------------------ */
/* Library                                                             */
/* ------------------------------------------------------------------ */

export interface LibraryVariant {
  id: number
  job_id: string
  path: string
  kind: string
  size_bytes: number
  created_at: string
  archived: number
  book_id: number
  display_name: string
  extension: string
  mime_type: string
  language: string
  checksum: string
  is_readable: number
  page_count: number
  chapter_count: number
  last_opened_at: string | null
  last_read_location: string | null
  status: string
  progress: { completed: number; total: number }
  error: string | null
  download: string
  reader: string
  /**
   * Every produced file for this variant: `main` plus one entry per extra
   * output (`translated_pdf`, `docx`, ...). Absent when the job is no longer
   * in memory, which is why the library treats it as optional.
   */
  versions?: { name: string; download: string }[]
  /** Model that produced this translated variant; `''` for original files. */
  model: string
  /** Provider cost so far for this variant's job, rounded server-side. */
  cost: number
}

export interface LibraryBook {
  id: number
  title: string
  author: string
  cover_path: string | null
  created_at: string
  updated_at: string
  status: string
  /**
   * Reading shelf, owned by `app/library/shelves.py` — never the translation
   * `status`. Optional because an older backend predates it; absence renders
   * as "no shelf" rather than crashing.
   */
  shelf?: 'want' | 'reading' | 'finished' | null
  /** Custom tags for this user. Absent on older backends; renders as none. */
  tags?: string[]
  variants: LibraryVariant[]
  size_bytes: number
  translated: boolean
  readable: boolean
  /** Model of the first translated variant; `''` when nothing was translated. */
  model: string
  /** Sum of every variant's cost, so a single number can be sorted and shown. */
  cost: number
}

export interface LibraryListResponse {
  items: LibraryBook[]
  total: number
  page: number
  limit: number
  storage: { used: number; free: number }
  /** Distinct translation models across the user's jobs, for the filter menu. */
  models: string[]
}

/** Ordering `/api/library` understands; anything else falls back to updated. */
export type LibrarySort = 'updated' | 'created' | 'title' | 'size' | 'cost' | 'progress'

/**
 * Where the search box looks: `title` matches the book title, `content`
 * additionally matches the translated text stored in the chunk table.
 */
export type LibraryScope = 'title' | 'content'

/** Group operations the bulk endpoint accepts. */
export type LibraryBulkAction = 'delete' | 'resume' | 'download'

export interface LibraryBulkResult {
  ok: boolean
  action: LibraryBulkAction
  requested: number
  deleted?: number
  resumed?: number
  /** Books a bulk action could not touch, with the server's reason. */
  skipped?: Array<{ id: number; reason: string }>
}

/**
 * The buckets `/api/library` can be filtered on.
 *
 * These are the server's own strings, read out of `library_summary` in
 * `app/web.py`, and not a set invented here. The page's filter row is built
 * from this union, so a bucket the UI shows is a bucket the backend can filter
 * on -- the alternative is a tab that looks exact and is really a client-side
 * guess over one page of results.
 *
 * `archived` is understood by the endpoint and is deliberately absent from the
 * filter row: archiving is a per-book action, and a tab that hides books would
 * give a second, quieter way to lose one.
 */
export type LibraryStatusFilter = 'completed' | 'running' | 'failed' | 'available' | 'archived'

/**
 * Reading shelves from `app/library/shelves.py`. Separate from
 * `LibraryStatusFilter`, which is translation state — a book can be
 * translation-`completed` and still sit on no shelf at all.
 */
export type LibraryShelf = 'want' | 'reading' | 'finished'

/** Per-day page totals from `GET /api/reading/stats`. Empty library → zeros, never NaN. */
export interface ReadingStats {
  per_day: Array<{ day: string; pages: number }>
  total_pages: number
  avg_per_day: number
  streak_days: number
  days: number
}

export interface Model {
  id: string
  provider: string
  available: boolean
}

export interface Language {
  code: string
  name: string
}

export interface ReadingSettings {
  study_night_mode: boolean
  /**
   * The reader surface theme. The server accepts all four
   * (`app/web.py` clamps to {light, night, sepia, contrast}); the Python
   * reader (`app/reader/page.py`) renders the same four.
   */
  reading_theme: ReadingTheme
  reading_mode: 'translation' | 'original' | 'bilingual' | 'columns'
  reading_font_size: number
  reading_line_height: number
  reading_width: number
  reading_direction: 'auto' | 'ltr' | 'rtl'
  /**
   * The chapter the server remembers, written as `{job_id, chapter}` by the
   * Python reader and by this port — not a string. Typed as `unknown`
   * because older rows may hold anything; narrow with `lastLocationOf`
   * in `lib/reading.ts` rather than trusting the shape.
   */
  reading_last_location: unknown
  /**
   * Present on the backend (`READING_DEFAULTS` in `app/web.py`); optional
   * here so payloads built before the glossary step still typecheck.
   */
  reading_glossary?: boolean
  /**
   * In-text marks with a note, stored per user by the server
   * (`clean_bookmarks` in `app/reader/service.py`). `job` binds a mark to
   * its book; see `bookmarksFor` in `lib/reading.ts`.
   */
  reading_bookmarks?: Bookmark[]
}

/** The four reader surface themes, matching the Python reader's swatches. */
export type ReadingTheme = 'light' | 'night' | 'sepia' | 'contrast'

/**
 * One saved mark. Mirrors the server's cleaned shape exactly: `chapter` and
 * `block` locate it, `note` is capped at 500 chars, `job` is the book, and
 * `created` is an ISO stamp. The server drops any other key.
 */
export interface Bookmark {
  chapter: number
  block: number
  note: string
  created: string
  job: string
}

/* ------------------------------------------------------------------ */
/* Glossary — the propose / review / approve flow                      */
/* ------------------------------------------------------------------ */

/** An approved glossary entry. `origin` is 'approved' for terms the user
 *  promoted and 'proposed' for ones that reached the table by another route. */
export interface GlossaryTerm {
  source_term: string
  target_term: string
  kind: string
  notes: string
  origin?: string
}

export interface Glossary {
  book_id: number
  source_language: string
  target_language: string
  version: number
  terms: GlossaryTerm[]
}

export interface GlossaryProposal {
  book_id: number
  source_language: string
  target_language: string
  origin: 'preflight' | 'postrun'
  created_at: string | null
  terms: GlossaryTerm[]
}

/* ------------------------------------------------------------------ */
/* Provider configuration                                              */
/* ------------------------------------------------------------------ */

export interface ProviderConfig {
  base_url: string
  has_api_key: boolean
  default_model: string
  max_concurrency: number
}

/** The named windows the analytics page offers. `all` has no lower bound. */
export type AnalyticsRange = '24h' | '7d' | '30d' | '90d' | 'all'

export interface AnalyticsQuery {
  since?: AnalyticsRange | string
  until?: string
  job_id?: string
  model?: string
  stage?: string
  scope?: 'mine' | 'all'
}

/**
 * The headline numbers. Chunks and pages come from the pipeline's own
 * progress; the rest come from the per-call usage ledger.
 */
export interface AnalyticsTotals {
  requests: number
  input_tokens: number
  output_tokens: number
  cost_usd: number
  retries: number
  api_errors: number
  /** Calls whose model has no price in the table. Their cost is not zero. */
  unknown_price_calls: number
  avg_chunk_ms: number
  jobs: number
  chunks: number
  chunks_total: number
  /** PDF only; `null` when the window holds no PDF job. */
  pages: number
  pages_total: number
}

export interface AnalyticsOverviewResponse {
  range: { since: string | null; until: string | null }
  totals: AnalyticsTotals
  previous: AnalyticsTotals | null
}

export interface AnalyticsJobRow {
  job_id: string
  filename: string
  model: string
  status: string
  filetype: string
  chunks: number
  chunks_total: number
  pages: number | null
  pages_total: number | null
  created_at: string
  requests: number
  input_tokens: number
  output_tokens: number
  cost_usd: number
  retries: number
  api_errors: number
  avg_chunk_ms: number
}

export interface AnalyticsJobsResponse {
  items: AnalyticsJobRow[]
  total: number
  limit: number
  offset: number
}

export interface AnalyticsCostPoint {
  bucket: string
  calls: number
  cost_usd: number
  input_tokens: number
  output_tokens: number
}

export interface AnalyticsCostResponse {
  range: { since: string | null; until: string | null; bucket: string }
  series: AnalyticsCostPoint[]
  by_model: Array<{
    model: string
    calls: number
    cost_usd: number
    input_tokens: number
    output_tokens: number
  }>
  by_stage: Array<{ stage: string; calls: number; cost_usd: number }>
}

/* ------------------------------------------------------------------ */
/* Account portal                                                      */
/* ------------------------------------------------------------------ */

export interface PortalAccount {
  id: number
  display_name: string
  email: string
  /** Phase 0-2: real state from `users`, not a constant. Absent on an older
   *  backend, which the page reads as "unknown". */
  email_verified?: boolean
  locale: string
  plan: string
  organization: string
  role: string
  credit_balance: number
  created_at: string
  updated_at: string
}

export interface PortalPlan {
  id: string
  name_fa: string
  name_en: string
  monthly_price: number
  features: string[]
}

export interface Transaction {
  id: number
  kind: string
  reference_id: string
  amount_usd: number
  credits: number
  status: string
  created_at: string
}

export interface AccountPortal {
  overview: {
    account: PortalAccount
    plan: PortalPlan
    counts: {
      books: number
      jobs: number
      completed_jobs: number
      glossaries: number
      memory_entries: number
      api_keys: number
      open_orders: number
    }
  }
  plans: PortalPlan[]
  /** Present in the response. Optional in the type because an older backend
   *  that predates the key table would omit it, and the page handles that by
   *  treating absence as an empty list rather than crashing. */
  api_keys?: PortalApiKey[]
  /** See `api_keys` for why these are optional. */
  marketplace?: MarketplaceItem[]
  orders?: unknown[]
  packages?: unknown[]
  publisher?: PublisherOverview
  /** Low-credit facts; optional so an older backend that predates the key does not crash the page. */
  wallet?: AccountWallet
  /** Phase 3: the sale catalog, present only when crypto checkout is enabled
   *  on this deployment. Null/absent means the section is hidden entirely. */
  sale?: SaleCatalog | null
  /** Honest plan entitlement; optional on an older backend. */
  plan_state?: PlanState
  /**
   * Server-owned flags for actions that genuinely work in this build. The UI
   * builds a button only when the flag is `true`; `false` means hidden, never
   * shown disabled. Optional so an older backend that predates the block does
   * not crash the page.
   */
  capabilities?: AccountCapabilities
}

export interface AccountCapabilities {
  ledger: boolean
  checkout: boolean
  orders: boolean
  marketplace_purchase: boolean
  mfa: boolean
  notifications: boolean
  data_export: boolean
  account_delete: boolean
  per_user_backup: boolean
  /** Phase 0-5: provider internals are platform-managed; only an admin may
   *  leave the portal for `/settings`. Absent on an older backend. */
  provider_settings?: boolean
}

/* ------------------------------------------------------------------ */
/* Crypto checkout (phase 3)                                           */
/* ------------------------------------------------------------------ */

/** One plan of the sale catalog (`billing.crypto` on ⇒ `sale` in the portal). */
export interface SalePlan {
  id: string
  name_fa: string
  name_en: string
  price_usdt: number
  chunks: number
  days: number
}

/**
 * The approved sale catalog, from `app/account/crypto.py::catalog`.
 *
 * The server fixes every price from these constants (D-02); the UI only
 * displays them and names a target. `min_topup_usdt` is the floor the
 * checkout form enforces before the server ever sees a request.
 */
export interface SaleCatalog {
  chunks_per_usdt: number
  min_topup_usdt: number
  plans: SalePlan[]
}

/** The account's honest plan entitlement (D-07): an expired plan says so. */
export interface PlanState {
  plan: string
  plan_valid_until: string | null
  plan_expired: boolean
}

/** The invoice status set is closed (contract §G); unknown future values fall through. */
export type CryptoInvoiceStatus =
  | 'awaiting_payment'
  | 'unconfirmed'
  | 'confirmed'
  | 'underpaid'
  | 'expired'
  | (string & {})

/**
 * One USDT-TRC20 invoice. `amount_minor` is integer 1e-6 USDT — the UI never
 * does money math on floats, it divides by 1e6 for display only. The server
 * watches the chain; a status only moves when the watcher says so.
 */
export interface CryptoInvoice {
  invoice_id: number
  target: 'topup' | 'package' | 'plan' | (string & {})
  reference_id: string
  address: string
  amount_minor: number
  paid_minor: number
  currency: string
  status: CryptoInvoiceStatus
  confirmations: number
  /** The watcher's settlement threshold; the panel shows progress against it. */
  required_confirmations: number
  txid: string | null
  manual_review: boolean
  expires_at: string
  confirmed_at: string | null
  created_at: string
}

/** One row of the credit ledger from `GET /api/account/ledger`. */
export interface LedgerEntry {
  id: number
  kind: string
  reference_id: string
  amount_usd: number
  credits: number
  status: string
  created_at: string
}

export interface LedgerPage {
  items: LedgerEntry[]
  next_cursor: number | null
}

export interface UsageBucket {
  bucket: string
  calls: number
  input_tokens: number
  output_tokens: number
  cost_usd: number
  price_known: number
}

export interface UsageSummary {
  group: 'day' | 'model' | 'stage'
  items: UsageBucket[]
  has_data: boolean
  totals: {
    calls: number
    input_tokens: number
    output_tokens: number
    cost_usd: number
    /** 0 when any recorded call had an unknown price, so the sum is a lower bound. */
    price_known: number
  }
}

/** One book's share of the user's storage, from `GET /api/account/storage`. */
export interface StorageBookUsage {
  id: number
  title: string
  used_bytes: number
}

/** Storage quota facts (phase 2-2). Every number is server-computed. */
export interface StorageSummary {
  used_bytes: number
  limit_bytes: number
  /** 0..100 with one decimal; `null` when the limit is not positive. */
  percent: number | null
  /** The ten largest books, largest first; archived books included. */
  books: StorageBookUsage[]
}

/** Wallet facts for the portal's low-credit banner (phase 2). */
export interface AccountWallet {
  balance: number
  threshold: number
  /** Display decision only: nothing is blocked at the threshold. */
  low: boolean
}

/**
 * An API key row from the portal.
 *
 * `name` is whatever is in the database column, and the endpoint returns it
 * verbatim. In this installation that column holds a string beginning with
 * `sk-`, which is shaped like a provider secret -- so the UI masks any name
 * that looks like one rather than printing it. See `maskSecretLike` in
 * `lib/format.ts`, and the note there about why the value should be fixed on
 * the server instead.
 */
export interface PortalApiKey {
  id: number
  name: string
  token_prefix: string
  scopes: string
  created_at: string
  revoked_at: string | null
}

/**
 * The one-time answer to `POST /api/account/api-keys`.
 *
 * `token` is the only moment the secret exists in a readable form: the server
 * stores a SHA-256 digest and a prefix, so once this response is dismissed the
 * value is gone. The dialog that shows it says so and offers a copy button.
 */
export interface CreatedApiKey {
  id: number
  name: string
  token: string
  token_prefix: string
  scopes: string
}

/**
 * Roll-up of a user's publishing footprint, from `publisher_overview`.
 *
 * `estimated_spend` is the sum of `jobs.estimated_cost` -- an estimate the
 * translator recorded, not a billed amount. The page labels it as an estimate
 * so it is never read as an invoice.
 */
export interface PublisherOverview {
  books: number
  active_projects: number
  delivered: number
  estimated_spend: number
  languages?: Array<{ language: string; jobs: number }>
}

export type MarketplaceKind = 'glossary' | 'preset' | 'style' | string

/**
 * An installable pack from the marketplace.
 *
 * These are real files, not purchases: installing one copies a glossary into
 * this install. `installed` says whether that has already happened, and
 * `price_usd` is displayed but there is no checkout in a local install, so the
 * page does not offer to buy anything.
 */
export interface MarketplaceItem {
  id: string
  kind: MarketplaceKind
  title_fa: string
  title_en: string
  description_fa: string
  description_en: string
  owner_name: string
  language_pair: string
  price_usd: number
  rating: number
  installs: number
  featured: number
  active: number
  installed: number
}

/** The result of POST /api/provider-config/test.
 *
 * `models` is a count, not a list: the backend answers how many models the
 * provider listed (`len(model_ids)` in `app/web.py::_verify_provider_config`).
 * `selected_model` is the model that was tested. */
export interface ProviderTestResult {
  message: string
  base_url: string
  models: number
  selected_model: string
  /** Whether the chosen model appears in the provider's own list. */
  model_available?: boolean
}

/**
 * The pre-translation estimate, from POST /api/jobs/estimate.
 *
 * `estimated_cost.known` is the field that matters. The endpoint this replaced
 * returned a hardcoded `0.0`, which beside a "start translating" button reads as
 * "free" rather than "unknown". A model with no price on file now comes back with
 * `known: false`, and the UI has to say the price is unknown instead of printing
 * a number nobody can stand behind.
 *
 * `chunk_count_exact` says the count came from actually chunking the book. It is
 * false for a PDF or an unreadable file, where the count is derived from the page
 * count or the byte size, and the dialog says which it is.
 */
export interface TranslationEstimate {
  /** Chunks that will actually be billed. Less than `chunk_count_total` on a resume. */
  chunk_count: number
  /** Every chunk the book chunks into, translated or not. */
  chunk_count_total: number
  /** Chunks an unfinished job already has. 0 when there is no resume. */
  chunks_already_done: number
  token_count: number
  estimated_cost: {
    min: number
    max: number
    /**
     * The two parts summed, before the band. Carried at four decimals so the
     * breakdown on screen adds up to it: at cents, 0.05 + 0.03 is 0.08, not 0.09.
     *
     * The dialog used to render the total beside a badge reading
     * `+$0.12 شامل واژه‌نامه` -- a total that already included the glossary, beside
     * a sign inviting it to be added again. A reader who believed the badge got
     * a total $0.12 above the one on screen. These two fields are what make the
     * total checkable instead.
     */
    base: number
    /** The token cost alone. */
    translation: number
    /** The second LLM pass over every chunk. Zero when the glossary is off. */
    glossary: number
    currency: string
    known: boolean
  }
  /** Kept for callers that only want the glossary share. Mirrors `estimated_cost.glossary`. */
  glossary_cost: number
  /** A Persian duration, generated server-side. */
  estimated_time: string
  estimated_time_seconds: number
  source_lang: string
  target_lang: string
  model: string
  mode: string
  concurrency: number
  has_resume: boolean
  /** 0–1 when `has_resume`, else null. */
  resume_progress: number | null
  /** Chunks still to send on a resume. 0 when there is no resume. */
  resume_remaining: number
  chunk_count_exact: boolean
}

/**
 * What `POST /api/jobs/upload` returns.
 *
 * `upload_id` is NOT in that response. The route answers with `file_path`, a
 * full filesystem path, while `POST /api/calibrations` wants a bare filename:
 * it joins it to the upload directory itself and rejects anything containing a
 * separator, because the browser must not choose where on the server a file
 * lives. So the id is derived here, once, rather than each caller slicing the
 * path differently.
 */
export interface UploadedBook {
  /** The stored file's name inside the upload directory. Derived, not sent. */
  upload_id: string
  file_path: string
  filename: string
  size: number
}

/** The last segment of a path, whether it was written with `/` or `\`. */
export function uploadIdFrom(filePath: string): string {
  return filePath.split(/[/\\]/).pop() ?? ''
}

/** The stored upload as the calibration route wants to receive it. */
export function withUploadId(stored: Omit<UploadedBook, 'upload_id'>): UploadedBook {
  return { ...stored, upload_id: uploadIdFrom(stored.file_path) }
}

/**
 * What `POST /api/jobs/rescue/import` returns.
 *
 * The chunk field names match `/api/jobs/estimate` on purpose, so the page reads
 * one vocabulary from both. A page that had to learn two spellings of "how many
 * chunks are in this book" would eventually read the wrong one -- and here the two
 * numbers differ, because one is the whole book and the other is what a resume
 * will actually bill.
 */
export interface RescueImport {
  id: string
  filename: string
  file_path: string
  from_lang: string
  to_lang: string
  model: string
  mode: string
  /** Always `paused`. Nothing is sent until the reader confirms the estimate. */
  status: string
  chunk_count_total: number
  chunks_already_done: number
  chunks_remaining: number
  /** The temp directory the resume reads. Useful in an error message. */
  resumed_from: string
}

/**
 * A book is already on the server, and the caller did not say to replace it.
 *
 * A distinct type rather than a flag on `ApiError`, because this one is a
 * question and the rest are failures. A rescue carries the settings it ran with,
 * so importing it over a queued book would silently change its language pair,
 * model or glossary -- and a different model means a different bill. The reader
 * decides.
 */
export class RescueConflictError extends Error {
  readonly conflict: RescueConflict

  constructor(message: string, conflict: RescueConflict) {
    super(message)
    this.name = 'RescueConflictError'
    this.conflict = conflict
  }
}

export interface RescueConflict {
  id: string
  status: string
  progress: { completed: number; total: number }
  rescued: { chunks_already_done: number; chunk_count_total: number }
  /**
   * Per setting, what the rescue says and what the server has. A `rescue` equal
   * to its `server` means nothing differs, and the page says so rather than
   * listing four identical lines.
   */
  differences: Record<string, { rescue: string; server: string }>
}

export interface EstimateRequest {
  file_path: string
  /** Every optional field admits `undefined` on purpose: this project compiles
   * with `exactOptionalPropertyTypes`, and "not specified" is the meaningful
   * value for all of them. The server then falls back to what is in
   * config.yaml, which is the honest request -- better than the client sending a
   * default it invented. */
  model?: string | undefined
  concurrency?: number | undefined
  mode?: 'fast' | undefined
  glossary_auto?: boolean | undefined
  from_lang?: string | undefined
  to_lang?: string | undefined
}


export class ApiError extends Error {
  readonly status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

/**
 * Parse a response body as JSON, throwing an `ApiError` — never a raw
 * `SyntaxError` — when the server (or a proxy between us and it) answers with
 * HTML instead. A 502 from Vite's proxy is the usual shape of this: without
 * the guard, every page's `error.message` handling shows a parser crash
 * rather than the failure it was meant to report.
 */
export function readJsonBody(text: string, status: number): unknown {
  if (!text) return null
  try {
    return JSON.parse(text) as unknown
  } catch {
    throw new ApiError('پاسخ خوانا از سرور دریافت نشد.', status)
  }
}

function errorMessage(body: unknown, status: number): string {
  return body && typeof body === 'object' && 'error' in body && typeof body.error === 'string'
    ? body.error
    : `HTTP ${status}`
}

/** Serialise an analytics query, dropping empty values. */
function analyticsQuery(params?: AnalyticsQuery): string {
  if (!params) return ''
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue
    query.set(key, String(value))
  }
  return query.toString() ? `?${query}` : ''
}

export async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: { Accept: 'application/json', ...init?.headers },
  })
  const text = await response.text()
  const body: unknown = readJsonBody(text, response.status)
  if (!response.ok) {
    throw new ApiError(errorMessage(body, response.status), response.status)
  }
  return body as T
}

/** The inputs `/api/library` can be filtered and ordered by. */
export interface LibraryQueryInput {
  page: number
  limit: number
  query?: string
  status?: LibraryStatusFilter | ''
  shelf?: LibraryShelf | ''
  tag?: string
  scope?: LibraryScope | ''
  model?: string
  since?: string
  until?: string
  sort?: LibrarySort | ''
}

/**
 * Build the `/api/library` URL, dropping every filter that is "off".
 *
 * Kept separate from `api.library` so the decisions -- which empty values mean
 * "no filter", that a date is passed through untouched, that `0` is a real page
 * -- are testable without a `fetch`. The endpoint treats a missing parameter
 * and an empty one the same, but sending neither keeps the URL (and any server
 * log of it) honest about what was actually asked.
 */
export function libraryQuery(input: LibraryQueryInput): string {
  const params = new URLSearchParams({ page: String(input.page), limit: String(input.limit) })
  const query = (input.query ?? '').trim()
  if (query) params.set('q', query)
  if (input.status) params.set('status', input.status)
  if (input.shelf) params.set('shelf', input.shelf)
  const tag = (input.tag ?? '').trim()
  if (tag) params.set('tag', tag)
  if (input.scope) params.set('scope', input.scope)
  const model = (input.model ?? '').trim()
  if (model) params.set('model', model)
  if (input.since) params.set('since', input.since)
  if (input.until) params.set('until', input.until)
  if (input.sort) params.set('sort', input.sort)
  return `/api/library?${params}`
}

export const api = {
  health: () => request<HealthPayload>('/api/health'),
  healthVerify: () => request<HealthPayload>('/api/health?verify=1'),
  summary: () => request<DashboardSummary>('/api/dashboard/summary'),

  jobs: () => request<JobListResponse>('/api/jobs'),
  job: (id: string) => request<Job>(`/api/jobs/${encodeURIComponent(id)}`),
  jobChunks: (id: string) => request<ChunksResponse>(`/api/jobs/${encodeURIComponent(id)}/chunks`),
  jobLogs: (id: string) => request<{ items: JobEvent[] }>(`/api/jobs/${encodeURIComponent(id)}/logs`),
  jobEvents: (id: string, params?: { order?: 'asc' | 'desc'; scope?: 'mine' | 'all' }) => {
    const query = new URLSearchParams()
    if (params?.order) query.set('order', params.order)
    if (params?.scope) query.set('scope', params.scope)
    const suffix = query.toString() ? `?${query}` : ''
    return request<{ items: JobEvent[] }>(
      `/api/jobs/${encodeURIComponent(id)}/events${suffix}`,
    )
  },
  jobAction: (id: string, action: 'stop' | 'resume' | 'cancel' | 'rescue') =>
    request<{ download?: string; message?: string }>(
      `/api/jobs/${encodeURIComponent(id)}/${action}`,
      { method: 'POST' },
    ),
  /**
   * Permanently remove a finished job (row, meta and in-memory entry).
   *
   * The server refuses a queued/running job with `409` -- it must be stopped or
   * cancelled first -- so the page disables the button while one is active.
   */
  deleteJob: (id: string) =>
    request<{ ok: true }>(`/api/jobs/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  readerChapters: (id: string) =>
    request<{ book: string; title?: string; author?: string; items: Chapter[] }>(
      `/api/reader/${encodeURIComponent(id)}/chapters`,
    ),
  readerChapter: (id: string, chapterId: number) =>
    request<ChapterContent>(`/api/reader/${encodeURIComponent(id)}/chapters/${chapterId}`),
  readerBlocks: (id: string, chapterId: number) =>
    request<{ items: ChapterBlock[] }>(`/api/reader/${encodeURIComponent(id)}/chapters/${chapterId}/blocks`),
  /**
   * Approved glossary pairs for in-reader highlighting. Fetched once per
   * book and reused across chapters: the snapshot never changes mid-read.
   */
  readerGlossary: (id: string) =>
    request<{ items: ReaderGlossaryTerm[] }>(`/api/reader/${encodeURIComponent(id)}/glossary`),
  readerSettings: () => request<{ value: ReadingSettings }>('/api/reader/settings'),
  /**
   * Persist reader settings.
   *
   * The body is FLAT (`{reading_font_size: 20}`), not `{value: {...}}`: the
   * backend keeps only keys in `READING_DEFAULTS` and silently drops the rest,
   * so a nested shape returns `ok: true` while saving nothing. Unknown keys
   * are ignored server-side, so sending a partial object is safe.
   */
  updateReaderSettings: (patch: Partial<ReadingSettings>) =>
    request<{ ok: boolean; value: ReadingSettings }>('/api/reader/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    }),

  /* --- preferences -------------------------------------------------- */
  /**
   * The settings page's contract.
   *
   * `meta` carries the resolved default model and the option lists (style
   * presets, timezones, notification events) so no component has to hardcode
   * them. `update` takes a partial patch of changed fields only, and `reset`
   * drops this user's preference rows -- the reader's place in a book and their
   * bookmarks are deliberately not touched, see `reset_preferences` server-side.
   */
  preferences: () => request<{ value: Preferences; meta: PreferencesMeta }>('/api/preferences'),
  updatePreferences: (patch: PreferencesPatch) =>
    request<{ ok: boolean; value: Preferences }>('/api/preferences', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    }),
  resetPreferences: () =>
    request<{ ok: boolean; value: Preferences }>('/api/preferences', { method: 'DELETE' }),
  models: () => request<{ items: Model[] }>('/api/models'),
  languages: () => request<{ items: Language[] }>('/api/languages'),
  providerConfig: () => request<ProviderConfig>('/api/provider-config'),

  /* --- library ------------------------------------------------------ */
  library: (page: number, limit: number, query = '', status: LibraryStatusFilter | '' = '',
    // `''` is "no filter", which is what the endpoint already understands by
    // omission -- so it is a value here rather than an optional parameter, and a
    // caller cannot pass `undefined` where the union would not take it.
    shelf: LibraryShelf | '' = '', tag = '',
    // New filters append at the end so existing positional callers are
    // unaffected. `''` everywhere still means "the server applies no filter".
    scope: LibraryScope | '' = '', model = '', since = '', until = '',
    sort: LibrarySort | '' = '',
  ) => request<LibraryListResponse>(
    libraryQuery({ page, limit, query, status, shelf, tag, scope, model, since, until, sort }),
  ),
  /**
   * Delete / resume / download a selection of books in one call.
   *
   * The endpoint caps the list at 100 server-side; the UI caps its selection
   * the same way so the two never disagree about what was asked for.
   */
  libraryBulk: (action: LibraryBulkAction, ids: number[]) =>
    request<LibraryBulkResult>('/api/library/bulk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, ids }),
    }),
  /**
   * Batch download a selection as one zip.
   *
   * This bypasses `request()` on purpose: that helper parses JSON, and the
   * response is a binary attachment. The zip is built fully server-side, so the
   * whole blob is available at once and an object URL can stream it to disk.
   */
  libraryDownload: async (ids: number[]): Promise<{ blob: Blob; filename: string }> => {
    const response = await fetch('/api/library/bulk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'download', ids }),
    })
    if (!response.ok) {
      const text = await response.text()
      throw new ApiError(errorMessage(readJsonBody(text, response.status), response.status), response.status)
    }
    const disposition = response.headers.get('content-disposition') || ''
    const match = /filename="?([^";]+)"?/.exec(disposition)
    return { blob: await response.blob(), filename: match?.[1] ?? 'kalima-library.zip' }
  },
  book: (id: number) => request<LibraryBook>(`/api/library/${id}`),
  /**
   * Move a book between reading shelves (`null` clears it). Unknown shelves
   * are a 400, never a silent fallback — the reader chose a word and the
   * server must either honour it or say so.
   */
  setShelf: (id: number, shelf: LibraryShelf | null) =>
    request<{ ok: boolean; shelf: LibraryShelf | null }>(`/api/library/${id}/shelf`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ shelf }),
    }),
  /**
   * Replace a book's tags. Normalisation (trim, ZWNJ kept, Latin lowered)
   * lives server-side in `app/library/shelves.py`; this sends the raw list.
   */
  setTags: (id: number, tags: string[]) =>
    request<{ ok: boolean; tags: string[] }>(`/api/library/${id}/tags`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tags }),
    }),
  /**
   * Add pages to today's reading total. Fire-and-forget from the reader:
   * a failed report must never block rendering the chapter.
   */
  reportProgress: (id: number, pages: number, location?: string) =>
    request<{ ok: boolean; day: string; pages_today: number }>(`/api/library/${id}/progress`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(location === undefined ? { pages } : { pages, location }),
    }),
  readingStats: (days = 30) => request<ReadingStats>(`/api/reading/stats?days=${days}`),
  archiveBook: (id: number) =>
    request<{ ok: boolean }>(`/api/library/${id}`, { method: 'DELETE' }),

  /* --- glossary ----------------------------------------------------- */
  /**
   * Upload a book and start translating it.
   *
   * The backend takes multipart form data rather than JSON, and the response
   * carries `book_id`, which is what the glossary flow needs. FormData is built
   * by hand rather than by `request` because that helper always sends JSON.
   */
  createJob: async (form: FormData): Promise<{ id: string; book_id: number | null; from_lang: string; to_lang: string }> => {
    const response = await fetch('/api/jobs', { method: 'POST', body: form })
    const text = await response.text()
    const body: unknown = readJsonBody(text, response.status)
    if (!response.ok) {
      throw new ApiError(errorMessage(body, response.status), response.status)
    }
    return body as { id: string; book_id: number | null; from_lang: string; to_lang: string }
  },

  glossary: (bookId: number, from: string, to: string) =>
    request<Glossary>(`/api/library/${bookId}/glossary?from=${from}&to=${to}`),
  /**
   * Replace a book's glossary for one language pair.
   *
   * `PUT /api/library/{id}/glossary` is a **full replace**, not a patch, and it
   * is guarded by optimistic concurrency: the server compares the `version` in
   * the body against the stored row and refuses the write when they differ
   * (`save_glossary` in `app/glossary/service.py`). So the caller must send the
   * version it read, and must reload on a conflict rather than retrying blind --
   * a blind retry would overwrite whatever the other writer just saved.
   *
   * Both language fields are required by the server; it normalises them itself.
   */
  setGlossary: (
    bookId: number,
    body: {
      source_language: string
      target_language: string
      version: number
      terms: GlossaryTerm[]
    },
  ) =>
    request<Glossary>(`/api/library/${bookId}/glossary`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  proposal: (bookId: number, from: string, to: string, origin: 'preflight' | 'postrun' = 'preflight') =>
    request<GlossaryProposal>(
      `/api/library/${bookId}/glossary/proposal?from=${from}&to=${to}&origin=${origin}`,
    ),
  /** One LLM call over samples from across the book. Slow: 20-60 seconds. */
  proposeTerms: (bookId: number, body: { from_lang: string; to_lang: string; model?: string; origin?: 'preflight' | 'postrun' }) =>
    request<GlossaryProposal>(`/api/library/${bookId}/glossary/propose`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  /** Promote the ticked terms into the live glossary; the draft is cleared. */
  approveProposal: (
    bookId: number,
    body: { from_lang: string; to_lang: string; origin?: 'preflight' | 'postrun'; approved: string[] },
  ) =>
    request<Glossary & { proposal_origin: string; approved_count: number }>(
      `/api/library/${bookId}/glossary/proposal/approve`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      },
    ),

  /* --- account ------------------------------------------------------ */
  accountPortal: () => request<AccountPortal>('/api/account/portal'),
  /**
   * Phase 3: open (or replay) a crypto checkout invoice. The server fixes the
   * amount, currency and address; the client only names the target. An
   * `Idempotency-Key` (a UUID the caller keeps for the retry) makes a
   * retried POST return the original invoice instead of a 409 conflict.
   */
  cryptoCheckout: (
    body: { target: 'topup' | 'package' | 'plan'; id?: string; amount_usdt?: number },
    idempotencyKey?: string,
  ) =>
    request<CryptoInvoice>('/api/account/checkout', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
      },
      body: JSON.stringify(body),
    }),
  /** One invoice, scoped to the session's account; another user's id is a 404. */
  cryptoInvoice: (invoiceId: number) => request<CryptoInvoice>(`/api/billing/crypto/invoice/${invoiceId}`),
  /** This account's invoice history, newest first. */
  cryptoInvoices: () => request<{ invoices: CryptoInvoice[] }>('/api/billing/crypto/invoices'),
  /**
   * One page of this account's credit ledger, newest first. Cursor pagination
   * on the row id -- pass `next_cursor` back as `cursor` to continue.
   */
  accountLedger: (params?: {
    cursor?: number | null
    limit?: number
    from?: string
    to?: string
    kind?: string
  }) => {
    const query = new URLSearchParams()
    if (params?.cursor != null) query.set('cursor', String(params.cursor))
    if (params?.limit != null) query.set('limit', String(params.limit))
    if (params?.from) query.set('from', params.from)
    if (params?.to) query.set('to', params.to)
    if (params?.kind) query.set('kind', params.kind)
    const suffix = query.toString() ? `?${query.toString()}` : ''
    return request<LedgerPage>(`/api/account/ledger${suffix}`)
  },
  /** Aggregate provider usage (tokens/cost) for this user. No book text. */
  accountUsage: (params?: { from?: string; to?: string; group?: 'day' | 'model' | 'stage' }) => {
    const query = new URLSearchParams()
    if (params?.from) query.set('from', params.from)
    if (params?.to) query.set('to', params.to)
    if (params?.group) query.set('group', params.group)
    const suffix = query.toString() ? `?${query.toString()}` : ''
    return request<UsageSummary>(`/api/account/usage${suffix}`)
  },
  /** Per-user storage quota facts for the account card. Server-computed. */
  accountStorage: () => request<StorageSummary>('/api/account/storage'),
  /**
   * Update the billing account's profile fields.
   *
   * The server validates the locale (`fa`/`en`) and requires a display name,
   * so the page sends the whole editable row rather than a partial patch --
   * `update_account` writes every column it owns. The response is the stored
   * account, which is what the form resets to.
   */
  updateAccount: (body: {
    display_name: string
    organization: string
    locale: 'fa' | 'en'
  }) =>
    request<Partial<PortalAccount> & { locale: string }>('/api/account', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  /**
   * Phase 0-2: identity changes, on the routes where the address is proven.
   *
   * `emailChange` steps up with the password (a password account) or leaves it
   * empty (an OAuth-only account, which gets the code on its current address
   * instead). `verifyEmailRequest`/`verifyEmailConfirm` are the
   * resend-verification flow for an address that was never proven. All four
   * answers must not be cached.
   */
  emailChange: (body: { new_email: string; password?: string | undefined }) =>
    request<{ sent: boolean; channel: string; deliver_to: string }>('/api/account/email/change', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  emailConfirm: (code: string) =>
    request<{ user: { email: string; email_verified: boolean } }>('/api/account/email/confirm', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code }),
    }),
  verifyEmailRequest: () =>
    request<{ sent: boolean; channel: string; deliver_to: string }>(
      '/api/auth/verify-email/request',
      { method: 'POST' },
    ),
  verifyEmailConfirm: (code: string) =>
    request<{ user: { email: string; email_verified: boolean } }>('/api/auth/verify-email/confirm', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code }),
    }),
  analytics: (params?: AnalyticsQuery) =>
    request<AnalyticsOverviewResponse>(`/api/analytics/overview${analyticsQuery(params)}`),
  analyticsJobs: (
    params?: AnalyticsQuery & { sort?: 'cost' | 'tokens' | 'duration' | 'recent'; limit?: number; offset?: number },
  ) =>
    request<AnalyticsJobsResponse>(`/api/analytics/jobs${analyticsQuery(params)}`),
  analyticsCost: (params?: AnalyticsQuery & { bucket?: 'day' | 'week' | 'model' | 'stage' }) =>
    request<AnalyticsCostResponse>(`/api/analytics/cost${analyticsQuery(params)}`),
  logs: (params?: LogQuery) => {
    const query = new URLSearchParams()
    for (const [key, value] of Object.entries(params ?? {})) {
      if (value === undefined || value === null || value === '') continue
      query.set(key, String(value))
    }
    const suffix = query.toString() ? `?${query}` : ''
    return request<LogListResponse>(`/api/logs${suffix}`)
  },
  logSummary: (params?: Pick<LogQuery, 'since' | 'job_id' | 'scope'>) => {
    const query = new URLSearchParams()
    for (const [key, value] of Object.entries(params ?? {})) {
      if (value === undefined || value === null || value === '') continue
      query.set(key, String(value))
    }
    const suffix = query.toString() ? `?${query}` : ''
    return request<LogSummary>(`/api/logs/summary${suffix}`)
  },
  systemSettings: () => request<SystemSettingsResponse>('/api/settings'),
  updateSystemSettings: (patch: Record<string, string | number | boolean>) =>
    request<SystemSettingsResponse>('/api/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    }),

  /**
   * Local password auth (`app/auth/` owns the truth). The session rides an
   * HttpOnly SameSite=Lax cookie the browser sends itself on same-origin
   * calls -- no token ever touches JS, so there is nothing to store, leak,
   * or attach to a header here.
   */
  authMe: () => request<AuthMeResponse>('/api/auth/me'),
  authSignup: (body: { email: string; password: string; display_name: string }) =>
    request<AuthResponse>('/api/auth/signup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  authLogin: (body: { email: string; password: string }) =>
    request<AuthResponse>('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  authLogout: () =>
    request<{ ok: boolean }>('/api/auth/logout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    }),
  authChangePassword: (body: { current_password: string; new_password: string }) =>
    request<AuthResponse>('/api/auth/change-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  authSessions: () => request<{ items: AuthSession[] }>('/api/auth/sessions'),
  authEvents: () => request<{ items: AuthEvent[] }>('/api/auth/events'),
  authRevokeSession: (body: { session_id: string }) =>
    request<{ ok: boolean }>('/api/auth/sessions/revoke', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  authRevokeAll: () =>
    request<{ ok: boolean; closed: number }>('/api/auth/revoke-all', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    }),
  authRequestEmailCode: (body: { email: string }) =>
    request<{ sent: boolean; channel: string }>('/api/auth/email-code/request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  authVerifyEmailCode: (body: { email: string; code: string }) =>
    request<AuthResponse>('/api/auth/email-code/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  /**
   * Password recovery (`app/auth/service.py` owns the truth).
   *
   * Two steps, both already served by the backend: `request` issues a 6-digit
   * code (15-minute TTL, single use, hashed at rest) and `confirm` consumes it
   * and revokes every session. The request answers the same shape whether or
   * not the address exists -- it is deliberately not an account oracle -- so
   * the UI must never claim "no such account".
   *
   * When no SMTP is configured the server writes the code to its own log
   * instead of sending mail; that is the server's business, and the response
   * carries which channel was used so the page can say something true.
   */
  authRequestPasswordReset: (body: { email: string }) =>
    request<{ sent: boolean; channel?: string }>('/api/auth/password-reset/request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  authResetPassword: (body: { email: string; code: string; new_password: string }) =>
    request<AuthResponse>('/api/auth/password-reset/confirm', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  /**
   * Start Google/Apple login. The server answers `{auth_url, state}` as JSON
   * (never a redirect), so the caller sets `window.location.href` itself and
   * the OAuth callback — which sets the cookie and 302s to /library — runs
   * as a top-level navigation where cookies belong.
   */
  authOAuthStart: (provider: 'google' | 'apple') =>
    request<{ auth_url: string; state: string }>(`/api/auth/oauth/${provider}/start`),
  /**
   * Which social providers are fully configured. The login page hides any
   * provider that is not — a button that can only fail is worse than none.
   */
  authOAuthStatus: () => request<{ google: boolean; apple: boolean }>('/api/auth/oauth/status'),

  /**
   * Ask the provider whether it is reachable, and whether the chosen model is in
   * its own list.
   *
   * This is the only way to turn "a key is present" into "translation will work".
   * Both fields are optional, so an empty body means "test what is saved".
   */
  testProvider: (body: { base_url?: string; api_key?: string; default_model?: string } = {}) =>
    request<ProviderTestResult>('/api/provider-config/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),

  /** Install a marketplace pack. Copies a glossary into this install. */
  installMarketplaceItem: (itemId: string) =>
    request<{ ok: boolean; id: string }>(
      `/api/account/marketplace/${encodeURIComponent(itemId)}/install`,
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' },
    ),

  /**
   * The marketplace, optionally narrowed to one `kind`.
   *
   * The portal already ships the full list; this endpoint exists so the kind
   * chips can filter on the server (and stay correct if the catalogue grows
   * past what one page should carry). An empty `kind` means "everything".
   */
  accountMarketplace: (kind = '') =>
    request<MarketplaceItem[]>(
      `/api/account/marketplace${kind ? `?kind=${encodeURIComponent(kind)}` : ''}`,
    ),

  /**
   * Mint a new API key. The response carries the plaintext `token` exactly
   * once -- see `CreatedApiKey`. The server requires a non-empty name.
   */
  createApiKey: (body: { name: string; scopes: string }) =>
    request<CreatedApiKey>('/api/account/api-keys', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),

  /** Revoke an API key. The row stays, so the history is auditable. */
  revokeApiKey: (id: number) =>
    request<{ ok: boolean }>(`/api/account/api-keys/${id}/revoke`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    }),

  /** Every translation-memory row for this user, as JSON, for an export. */
  exportMemory: () => request<{ items: unknown[] }>('/api/memory/export'),

  /**
   * Store an uploaded book without translating it, and return where it landed.
   *
   * Storing is separate from starting: `POST /api/jobs` uploads *and* starts a
   * worker thread in the same request, so there was no moment at which the
   * browser held a file the server had not already begun paying to translate.
   * The calibration workshop needs exactly that moment.
   */
  uploadBook: async (file: File): Promise<UploadedBook> => {
    const form = new FormData()
    form.set('book', file, file.name)
    const response = await fetch('/api/jobs/upload', { method: 'POST', body: form })
    const text = await response.text()
    const body: unknown = readJsonBody(text, response.status)
    if (!response.ok) {
      throw new ApiError(errorMessage(body, response.status), response.status)
    }
    return withUploadId(body as UploadedBook)
  },

  /**
   * Import a rescue archive and put the book back into a resumable state.
   *
   * `POST /api/jobs/{id}/rescue` has always produced a portable archive of a job's
   * state. There was no route that read one, so a rescue could be downloaded and
   * never used -- a backup nobody could act on. This is the way back in.
   *
   * The archive carries its own settings, so the languages, the model and the
   * glossary come from it rather than from the form. The job lands `paused`, not
   * queued: the caller is expected to show the estimate for the *remaining* chunks
   * and then resume, so nothing is spent before it is priced.
   *
   * `force` is the answer to "this book is already on the server -- replace it?",
   * not a default. The first call omits it and gets a 409 describing what differs.
   */
  importRescue: async (
    file: File,
    options?: { /** `undefined` is "not specified", which is the first call. */
      force?: boolean | undefined },
  ) => {
    const form = new FormData()
    form.set('file', file, file.name)
    if (options?.force) form.set('force', 'true')
    const response = await fetch('/api/jobs/rescue/import', { method: 'POST', body: form })
    const text = await response.text()
    const body: unknown = readJsonBody(text, response.status)

    if (response.status === 409 && body && typeof body === 'object' && 'conflict' in body) {
      throw new RescueConflictError(
        (body as { error?: string }).error ?? 'این کتاب از قبل روی سرور هست.',
        (body as { conflict: RescueConflict }).conflict,
      )
    }
    if (!response.ok) {
      throw new ApiError(errorMessage(body, response.status), response.status)
    }
    return body as RescueImport
  },

  /**
   * Continue a job that was imported, paused, or stopped.
   *
   * A separate call from `importRescue` on purpose: the import stages the book and
   * the estimate dialog prices what is left, and only then is anything sent.
   */
  resumeJob: (id: string) => request<{ ok: true }>(`/api/jobs/${encodeURIComponent(id)}/resume`, { method: 'POST' }),

  /**
   * Estimate a translation run before it starts.
   *
   * Chunking the file to answer this is not free -- it reads the whole book and
   * runs the real chunker -- so the dialog is opened on the assumption the user
   * wants to translate, not on every keystroke.
   */
  estimate: (body: EstimateRequest) =>
    request<TranslationEstimate>('/api/jobs/estimate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
}
