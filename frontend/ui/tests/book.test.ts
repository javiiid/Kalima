/**
 * The book workspace's decisions.
 *
 * Everything here is a rule that is invisible on screen until it is wrong: which
 * file row is a translation, which run the page opens on, what order the rail
 * reads in, and whether a reader link is honest. `tests/book.test.ts` drives the
 * exported functions directly, because `node --test` has no DOM and a component
 * test would only be able to assert that something rendered.
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  attentionRank,
  bookLanguagePair,
  bookTranslations,
  byAttention,
  canRead,
  defaultTranslation,
  hasLiveRun,
  languagePair,
  outputsOf,
  runSummary,
} from '../src/lib/book.ts'
import type { Job, LibraryBook, LibraryVariant } from '../src/lib/api.ts'

/** A translated file row, with the fields the workspace reads. */
function variant(over: Partial<LibraryVariant> = {}): LibraryVariant {
  return {
    id: 1,
    job_id: 'job-a',
    path: '/out/a.epub',
    kind: 'translated',
    size_bytes: 1024,
    created_at: '2026-11-01T10:00:00Z',
    archived: 0,
    book_id: 7,
    display_name: 'a.epub',
    extension: 'epub',
    mime_type: 'application/epub+zip',
    language: 'FA',
    checksum: '',
    is_readable: 1,
    page_count: 0,
    chapter_count: 12,
    last_opened_at: null,
    last_read_location: null,
    status: 'completed',
    progress: { completed: 120, total: 120 },
    error: null,
    download: '/downloads/job-a',
    reader: '/reader/job-a',
    model: 'gpt-x',
    cost: 1.25,
    ...over,
  }
}

function book(over: Partial<LibraryBook> = {}): LibraryBook {
  return {
    id: 7,
    title: 'A Book',
    author: 'Someone',
    cover_path: null,
    created_at: '2026-11-01T09:00:00Z',
    updated_at: '2026-11-02T09:00:00Z',
    status: 'completed',
    variants: [variant()],
    size_bytes: 2048,
    translated: true,
    readable: true,
    model: 'gpt-x',
    cost: 1.25,
    ...over,
  }
}

function job(over: Partial<Job> = {}): Job {
  return {
    id: 'job-a',
    filename: 'a.epub',
    filetype: 'EPUB',
    file_size: 2048,
    source_language: 'EN',
    target_language: 'FA',
    model: 'gpt-x',
    mode: 'fast',
    status: 'running',
    created_at: '2026-11-01T10:00:00Z',
    started_at: '2026-11-01T10:01:00Z',
    updated_at: '2026-11-01T10:30:00Z',
    output_path: null,
    progress: { completed: 40, total: 100, percent: 40 },
    health: 'green',
    eta_seconds: 120,
    chunks_per_minute: 4,
    log: '',
    error: null,
    can_stop: true,
    can_cancel: true,
    can_resume: false,
    rescue: '/downloads/rescue/job-a',
    assets: {},
    qa_report: null,
    quality: null,
    style: '',
    ...over,
  }
}

describe('which file rows are translations', () => {
  it('keeps translated rows with a job and drops the uploaded original', () => {
    const result = bookTranslations(
      book({
        variants: [
          variant({ id: 1, kind: 'original', job_id: 'job-a' }),
          variant({ id: 2, kind: 'translated', job_id: 'job-a' }),
        ],
      }),
    )
    assert.equal(result.length, 1)
    assert.equal(result[0]?.jobId, 'job-a')
  })

  it('drops a translated row with no job id, because nothing can be opened', () => {
    const result = bookTranslations(book({ variants: [variant({ job_id: '' })] }))
    assert.deepEqual(result, [])
  })

  it('lists a run whose job is gone from the registry, using the file status', () => {
    const result = bookTranslations(
      book({ variants: [variant({ status: 'completed' })] }),
      [],
    )
    assert.equal(result.length, 1)
    assert.equal(result[0]?.status, 'completed')
    assert.equal(result[0]?.job, null)
  })

  it('prefers the live job status over the file status', () => {
    const result = bookTranslations(book(), [job({ status: 'running' })])
    assert.equal(result[0]?.status, 'running')
  })

  it('orders newest first by the job stamp when there is one', () => {
    const result = bookTranslations(
      book({
        variants: [
          variant({ id: 1, job_id: 'old', created_at: '2026-01-01T00:00:00Z' }),
          variant({ id: 2, job_id: 'new', created_at: '2026-06-01T00:00:00Z' }),
        ],
      }),
      [
        job({ id: 'old', updated_at: '2026-01-02T00:00:00Z' }),
        job({ id: 'new', updated_at: '2026-06-02T00:00:00Z' }),
      ],
    )
    assert.deepEqual(
      result.map((entry) => entry.jobId),
      ['new', 'old'],
    )
  })

  it('survives an unparseable stamp instead of dropping the run', () => {
    const result = bookTranslations(book({ variants: [variant({ created_at: 'not a date' })] }))
    assert.equal(result.length, 1)
  })
})

describe('what needs attention first', () => {
  it('puts work in flight above a failure, and a finished run last', () => {
    assert.ok(attentionRank('running') < attentionRank('failed'))
    assert.ok(attentionRank('failed') < attentionRank('completed'))
  })

  it('treats stopping as in flight, not at rest', () => {
    assert.equal(attentionRank('stopping'), attentionRank('running'))
  })

  it('keeps newest-first order inside a band', () => {
    const translations = bookTranslations(
      book({
        variants: [
          variant({ id: 1, job_id: 'a', created_at: '2026-01-01T00:00:00Z' }),
          variant({ id: 2, job_id: 'b', created_at: '2026-02-01T00:00:00Z' }),
        ],
      }),
      [
        job({ id: 'a', status: 'failed', updated_at: '2026-01-02T00:00:00Z' }),
        job({ id: 'b', status: 'failed', updated_at: '2026-02-02T00:00:00Z' }),
      ],
    )
    assert.deepEqual(
      byAttention(translations).map((entry) => entry.jobId),
      ['b', 'a'],
    )
  })

  it('does not mutate the list it was given', () => {
    const translations = bookTranslations(book(), [job({ status: 'failed' })])
    const before = translations.map((entry) => entry.jobId)
    byAttention(translations)
    assert.deepEqual(
      translations.map((entry) => entry.jobId),
      before,
    )
  })
})

describe('which run the page opens on', () => {
  it('opens the one that needs attention, not the newest', () => {
    const translations = bookTranslations(
      book({
        variants: [
          variant({ id: 1, job_id: 'done', created_at: '2026-09-01T00:00:00Z' }),
          variant({ id: 2, job_id: 'broken', created_at: '2026-01-01T00:00:00Z' }),
        ],
      }),
      [job({ id: 'done', status: 'completed' }), job({ id: 'broken', status: 'failed' })],
    )
    assert.equal(defaultTranslation(translations)?.jobId, 'broken')
  })

  it('honours an explicit selection so a poll cannot move the pane', () => {
    const translations = bookTranslations(
      book({
        variants: [
          variant({ id: 1, job_id: 'done' }),
          variant({ id: 2, job_id: 'broken' }),
        ],
      }),
      [job({ id: 'done', status: 'completed' }), job({ id: 'broken', status: 'failed' })],
    )
    assert.equal(defaultTranslation(translations, 'done')?.jobId, 'done')
  })

  it('falls back to the attention order when the selection is gone', () => {
    const translations = bookTranslations(book(), [job({ status: 'running' })])
    assert.equal(defaultTranslation(translations, 'deleted-job')?.jobId, 'job-a')
  })

  it('returns null for a book with no translations', () => {
    assert.equal(defaultTranslation([]), null)
  })
})

describe('whether the page keeps polling', () => {
  it('is true while a run is queued, running or stopping', () => {
    for (const status of ['queued', 'running', 'stopping']) {
      const translations = bookTranslations(book(), [job({ status: status as Job['status'] })])
      assert.equal(hasLiveRun(translations), true, status)
    }
  })

  it('is false when every run is finished', () => {
    for (const status of ['completed', 'failed', 'cancelled', 'paused']) {
      const translations = bookTranslations(book(), [job({ status: status as Job['status'] })])
      assert.equal(hasLiveRun(translations), false, status)
    }
  })
})

describe('whether a reader link is honest', () => {
  it('allows an EPUB translation', () => {
    const [entry] = bookTranslations(book(), [job({ filetype: 'EPUB' })])
    assert.equal(canRead(entry ?? null), true)
  })

  it('refuses a PDF, which the backend reader answers with 404', () => {
    const [entry] = bookTranslations(
      book({ variants: [variant({ reader: '/reader/job-a' })] }),
      [job({ filetype: 'PDF' })],
    )
    assert.equal(canRead(entry ?? null), false)
  })

  it('refuses a run with no reader path at all', () => {
    const [entry] = bookTranslations(
      book({ variants: [variant({ reader: '' })] }),
      [job({ filetype: 'EPUB' })],
    )
    assert.equal(canRead(entry ?? null), false)
  })

  it('is false for no selection', () => {
    assert.equal(canRead(null), false)
  })
})

describe('the outputs a run produced', () => {
  it('reads asset_downloads, not assets, and puts main first', () => {
    const [entry] = bookTranslations(book(), [
      job({
        asset_downloads: { docx: '/downloads/job-a/docx', main: '/downloads/job-a' },
        assets: { docx: '/server/path/a.docx', main: '/server/path/a.epub' },
      }),
    ])
    assert.deepEqual(outputsOf(entry ?? null), [
      ['main', '/downloads/job-a'],
      ['docx', '/downloads/job-a/docx'],
    ])
  })

  it('falls back to the file download when the job payload is gone', () => {
    const [entry] = bookTranslations(book(), [])
    assert.deepEqual(outputsOf(entry ?? null), [['main', '/downloads/job-a']])
  })

  it('offers nothing for a run that produced no file', () => {
    const [entry] = bookTranslations(
      book({ variants: [variant({ download: '' })] }),
      [],
    )
    assert.deepEqual(outputsOf(entry ?? null), [])
  })

  it('is empty for no selection', () => {
    assert.deepEqual(outputsOf(null), [])
  })
})

describe('the language pair', () => {
  it('comes from the job, which is authoritative', () => {
    const [entry] = bookTranslations(book(), [
      job({ source_language: 'DE', target_language: 'FR' }),
    ])
    assert.deepEqual(languagePair(entry ?? null), { from: 'DE', to: 'FR' })
  })

  it('leaves the source empty when the job is gone rather than guessing', () => {
    const [entry] = bookTranslations(book({ variants: [variant({ language: 'fa' })] }), [])
    assert.deepEqual(languagePair(entry ?? null), { from: '', to: 'FA' })
  })

  it('takes the header pair from the newest run that has one', () => {
    const translations = bookTranslations(
      book({
        variants: [
          variant({ id: 1, job_id: 'old' }),
          variant({ id: 2, job_id: 'new' }),
        ],
      }),
      [
        job({ id: 'old', source_language: 'EN', target_language: 'FA', updated_at: '2026-01-01T00:00:00Z' }),
        job({ id: 'new', source_language: 'DE', target_language: 'AR', updated_at: '2026-05-01T00:00:00Z' }),
      ],
    )
    assert.deepEqual(bookLanguagePair(translations), { from: 'DE', to: 'AR' })
  })

  it('reports no pair for a book that was never translated', () => {
    assert.deepEqual(bookLanguagePair([]), { from: '', to: '' })
  })
})

describe('the one-line summary in the rail', () => {
  it('reports a real percentage from real counts', () => {
    const [entry] = bookTranslations(book(), [
      job({ progress: { completed: 25, total: 200, percent: 12 } }),
    ])
    assert.deepEqual(runSummary(entry!), { completed: 25, total: 200, percent: 13 })
  })

  it('reports no percentage when the server has not counted chunks yet', () => {
    const [entry] = bookTranslations(book(), [
      job({ progress: { completed: 0, total: 0, percent: 0 } }),
    ])
    assert.deepEqual(runSummary(entry!), { completed: 0, total: 0, percent: null })
  })

  it('never divides by a zero total', () => {
    const [entry] = bookTranslations(book({ variants: [variant({ progress: { completed: 0, total: 0 } })] }), [])
    const summary = runSummary(entry!)
    assert.equal(summary.percent, null)
    assert.ok(Number.isFinite(summary.completed))
  })
})
