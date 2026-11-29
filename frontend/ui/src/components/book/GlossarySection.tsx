import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/lib/api'
import type { GlossaryTerm } from '@/lib/api'
import { fa } from '@/lib/format'
import { useLanguage } from '@/i18n/useLanguage.ts'
import { GlossaryReview } from '@/components/glossary/GlossaryReview'

/**
 * The book's glossary, in the book workspace.
 *
 * ## What this is built on
 *
 * `GET`/`PUT /api/library/{id}/glossary` -- the per-book, per-language-pair
 * glossary that the translation engine actually reads. It is not the global
 * `glossaries` table (a named list you attach to a profile); it is the book's
 * own terminology, snapshotted into the job at start so chunk 1 and chunk 300
 * use the same terms.
 *
 * ## The version round-trip is not optional
 *
 * `save_glossary` compares the submitted `version` against the stored row and
 * rejects the write when they differ. That is real optimistic concurrency, and
 * it means an editor must send back the version it read. On a conflict the
 * right move is to reload and tell the reader their edits were not applied --
 * never to retry with the fresh version, which would silently overwrite whatever
 * the other writer saved.
 *
 * ## What it refuses to imply
 *
 * Editing a glossary does **not** change a translation that has already run.
 * The terms were sealed into that job's snapshot. The panel says so plainly
 * whenever the selected run is finished, rather than letting a translator
 * believe an edit reached a delivered book.
 */
export function GlossarySection({
  bookId,
  from,
  to,
  locked,
}: {
  bookId: number
  from: string
  to: string
  /** True when the selected run is finished, so edits cannot reach it. */
  locked: boolean
}) {
  const { t } = useLanguage()
  const client = useQueryClient()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState<GlossaryTerm[] | null>(null)
  const [notice, setNotice] = useState<{ text: string; tone: 'ok' | 'error' } | null>(null)
  const [reviewing, setReviewing] = useState(false)

  const hasPair = Boolean(from && to)

  const glossary = useQuery({
    queryKey: ['book-glossary', bookId, from, to],
    queryFn: () => api.glossary(bookId, from, to),
    enabled: hasPair,
  })

  const draftProposal = useQuery({
    queryKey: ['glossary-proposal', bookId, from, to],
    queryFn: () => api.proposal(bookId, from, to),
    enabled: hasPair,
  })

  const propose = useMutation({
    mutationFn: () =>
      api.proposeTerms(bookId, { from_lang: from, to_lang: to }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ['glossary-proposal', bookId, from, to] })
      setNotice({ text: t('book.glossarySaved'), tone: 'ok' })
      setReviewing(true)
    },
    onError: (error) => {
      setNotice({
        text: error instanceof Error ? error.message : t('book.loadError'),
        tone: 'error',
      })
    },
  })

  const save = useMutation({
    mutationFn: (terms: GlossaryTerm[]) =>
      api.setGlossary(bookId, {
        source_language: from,
        target_language: to,
        version: glossary.data?.version ?? 0,
        terms,
      }),
    onSuccess: (saved) => {
      client.setQueryData(['book-glossary', bookId, from, to], saved)
      setEditing(false)
      setDraft(null)
      setNotice({ text: t('book.glossarySaved'), tone: 'ok' })
    },
    onError: (error) => {
      /* A stale version is the one error worth naming in the reader's own
         terms: the fix is to look at the new list, not to press save again. */
      const stale = error instanceof Error && /تغییر کرده|version|409/.test(error.message)
      setNotice({
        text: stale
          ? t('book.glossaryStale')
          : error instanceof Error
            ? error.message
            : t('book.loadError'),
        tone: 'error',
      })
      if (stale) {
        setDraft(null)
        setEditing(false)
        void client.invalidateQueries({ queryKey: ['book-glossary', bookId, from, to] })
      }
    },
  })

  if (!hasPair) {
    return (
      <section className="book-section" aria-labelledby="book-glossary-title">
        <h2 className="book-section-title" id="book-glossary-title">
          {t('book.glossary')}
        </h2>
        <p className="book-notice">{t('book.glossaryNoPair')}</p>
      </section>
    )
  }

  const terms = glossary.data?.terms ?? []
  const rows = draft ?? terms
  const draftCount = draftProposal.data?.terms.length ?? 0

  const startEditing = () => {
    setDraft(terms.map((term) => ({ ...term })))
    setEditing(true)
    setNotice(null)
  }

  const updateRow = (index: number, patch: Partial<GlossaryTerm>) => {
    setDraft((current) => {
      const base = current ?? terms
      return base.map((term, at) => (at === index ? { ...term, ...patch } : term))
    })
  }

  const removeRow = (index: number) => {
    setDraft((current) => {
      const base = current ?? terms
      return base.filter((_, at) => at !== index)
    })
  }

  const addRow = () => {
    setDraft((current) => [
      ...(current ?? terms),
      { source_term: '', target_term: '', kind: '', notes: '' },
    ])
  }

  return (
    <section className="book-section" aria-labelledby="book-glossary-title">
      <div className="book-section-head">
        <h2 className="book-section-title" id="book-glossary-title">
          {t('book.glossary')}
        </h2>
        <span className="book-run-meta">
          {glossary.data ? t('book.glossaryVersion', { version: fa(glossary.data.version) }) : null}
        </span>
      </div>

      <p className="book-section-note">{t('book.glossaryHint')}</p>

      {/* An edit cannot reach a run that already happened. Say it where the
          edit button is, not in a footnote. */}
      {locked ? <p className="book-notice">{t('book.glossaryLocked')}</p> : null}

      {notice ? (
        <p
          role={notice.tone === 'error' ? 'alert' : 'status'}
          className={`alert ${notice.tone === 'ok' ? 'alert-info' : 'alert-error'}`}
        >
          {notice.text}
        </p>
      ) : null}

      {glossary.isPending ? (
        <div className="skeleton" style={{ height: 96 }} />
      ) : glossary.isError ? (
        <p role="alert" className="alert alert-error">
          {glossary.error instanceof Error ? glossary.error.message : t('book.loadError')}
        </p>
      ) : terms.length === 0 && !editing ? (
        <p className="book-notice">{t('book.glossaryEmpty')}</p>
      ) : editing ? (
        <div className="book-term-editor">
          {rows.map((term, index) => (
            <div className="book-term-row" key={`${term.source_term}-${index}`}>
              <label>
                <span className="label">{t('book.glossarySource')}</span>
                <input
                  className="field"
                  value={term.source_term}
                  dir="auto"
                  onChange={(event) => updateRow(index, { source_term: event.target.value })}
                />
              </label>
              <label>
                <span className="label">{t('book.glossaryTarget')}</span>
                <input
                  className="field"
                  value={term.target_term}
                  dir="auto"
                  onChange={(event) => updateRow(index, { target_term: event.target.value })}
                />
              </label>
              <label>
                <span className="label">{t('book.glossaryNotes')}</span>
                <input
                  className="field"
                  value={term.notes ?? ''}
                  dir="auto"
                  onChange={(event) => updateRow(index, { notes: event.target.value })}
                />
              </label>
              <button
                type="button"
                className="btn btn-ghost"
                aria-label={t('book.glossaryRemove', { term: term.source_term || '—' })}
                onClick={() => removeRow(index)}
              >
                ✕
              </button>
            </div>
          ))}

          <div className="book-actions">
            <button type="button" className="btn btn-secondary" onClick={addRow}>
              {t('book.glossaryAdd')}
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={save.isPending}
              onClick={() =>
                /* The server rejects a row with an empty side, and a duplicate
                   source term. Filtering the blanks here keeps the obvious
                   mistake local instead of turning it into a 400. */
                save.mutate(
                  rows.filter(
                    (term) => term.source_term.trim() && term.target_term.trim(),
                  ),
                )
              }
            >
              {save.isPending ? t('book.glossarySaving') : t('book.glossarySave')}
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => {
                setEditing(false)
                setDraft(null)
              }}
            >
              {t('book.glossaryCancel')}
            </button>
          </div>
        </div>
      ) : (
        <>
          <ul className="book-glossary-terms">
            {terms.map((term, index) => (
              <li className="book-term" key={`${term.source_term}-${index}`}>
                <span className="book-term-source" dir="auto">
                  {term.source_term}
                </span>
                <span className="book-term-target" dir="auto">
                  {term.target_term}
                </span>
                {term.notes ? (
                  <span className="book-term-note" dir="auto">
                    {term.notes}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>

          <div className="book-actions">
            <button type="button" className="btn btn-secondary" onClick={startEditing}>
              {t('book.glossaryEdit')}
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              disabled={propose.isPending}
              onClick={() => propose.mutate()}
            >
              {propose.isPending ? t('book.glossarySaving') : t('cal.suggestTerms')}
            </button>
            {draftCount > 0 ? (
              <button type="button" className="btn btn-ghost" onClick={() => setReviewing(true)}>
                {t('book.glossaryReview')} ({fa(draftCount)})
              </button>
            ) : null}
          </div>
        </>
      )}

      {reviewing ? (
        <GlossaryReview
          bookId={bookId}
          from={from}
          to={to}
          onClose={() => setReviewing(false)}
          onApproved={(message) => {
            setReviewing(false)
            setNotice({ text: message, tone: 'ok' })
            void client.invalidateQueries({ queryKey: ['book-glossary', bookId, from, to] })
          }}
          onError={(message) => setNotice({ text: message, tone: 'error' })}
        />
      ) : null}
    </section>
  )
}
