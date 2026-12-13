/**
 * The argument — why a book is not a long string.
 *
 * WHY THIS SECTION EXISTS
 * -----------------------
 * The page demonstrated the product well and never stated the problem. A
 * visitor could see six languages and a workshop and still ask the obvious
 * question: why not paste the book into a translation box?
 *
 * The answer is the whole product thesis, so it gets its own band rather than
 * another paragraph: a translation box sees text, and a book is not text. It
 * has chapters, a voice, terms that must not drift, and a reader on the other
 * side. Every claim here is a real behaviour of the implementation — the
 * glossary is snapshotted at job start, the profile is sealed after samples,
 * jobs resume from the last committed chapter — not a marketing flourish.
 *
 * WHY IT IS A COMPARISON AND NOT THREE CARDS
 * ------------------------------------------
 * The point is a difference, and a difference is only legible side by side.
 * Two columns, the same book, the same question, two outcomes. The left column
 * is deliberately quiet and the right one carries the accent, because the
 * section is arguing for one of them.
 *
 * The left column is not a strawman and does not name a competitor: it
 * describes what any single-pass text translation does, which is true of the
 * category rather than of a product.
 *
 * NO MOTION
 * ---------
 * The left column used to demonstrate the limitation with a travelling band of
 * two hairlines that swept down the four rows, dimming the lines outside it.
 * That was removed on request: it drew two lines straight through the card's
 * own text, and the list was already making the argument in words.
 *
 * The section is now two static columns. Nothing is hidden behind an
 * animation, so there is no reduced-motion branch to keep in sync.
 */
import type { StringKey } from '@/i18n/fa.ts'
import { CheckIcon, FileIcon } from './LandingIcons'

type T = (key: StringKey, vars?: Record<string, string | number>) => string

interface Props {
  t: T
}

const DIFFERENCES = [
  { key: 'chapters', snippet: 'landing.arg.snippet.chapters', book: 'landing.arg.book.chapters' },
  { key: 'voice', snippet: 'landing.arg.snippet.voice', book: 'landing.arg.book.voice' },
  { key: 'terms', snippet: 'landing.arg.snippet.terms', book: 'landing.arg.book.terms' },
  { key: 'interrupt', snippet: 'landing.arg.snippet.interrupt', book: 'landing.arg.book.interrupt' },
] as const satisfies readonly { key: string; snippet: StringKey; book: StringKey }[]

export function ArgumentSection({ t }: Props) {
  return (
    <section className="k-section k-arg" id="argument">
      <div className="k-container">
        <div className="k-section-head">
          <div className="k-section-head-copy">
            <p className="k-eyebrow">
              <span className="k-eyebrow-dot" aria-hidden="true" />
              {t('landing.arg.eyebrow')}
            </p>
            <h2>{t('landing.arg.title')}</h2>
          </div>
          <p className="k-section-lead">{t('landing.arg.sub')}</p>
        </div>

        <div className="k-arg-grid" data-reveal-group>
          {/* The question, stated once, above both answers. */}
          <div className="k-arg-question" data-reveal>
            <FileIcon size={13} />
            <span>{t('landing.arg.question')}</span>
          </div>

          <div className="k-arg-col k-arg-col--snippet" data-reveal>
            <h3>{t('landing.arg.snippet.title')}</h3>
            <p className="k-arg-col-lead">{t('landing.arg.snippet.lead')}</p>

            {/*
              The list, and nothing else.

              This column used to carry a travelling "context window": two
              hairlines that swept down the four rows as the reader scrolled,
              dimming the lines outside them. It was removed on request. The
              column now states the limitation in words only, which is what the
              list was always doing anyway — the band was a second, louder
              version of the same sentence, and it drew two lines straight
              through the card's own text.
            */}
            <div className="k-arg-list-wrap">
              <ul className="k-arg-list">
                {DIFFERENCES.map((row) => (
                  <li key={row.key}>{t(row.snippet)}</li>
                ))}
              </ul>
            </div>
            {/* The conclusion of the column, not decoration: the window is the
                whole argument, so the column says what a window implies. */}
            <p className="k-arg-foot">{t('landing.arg.snippet.foot')}</p>
          </div>

          <div className="k-arg-col k-arg-col--book" data-reveal>
            <h3>{t('landing.arg.book.title')}</h3>
            <p className="k-arg-col-lead">{t('landing.arg.book.lead')}</p>
            <ul className="k-arg-list k-arg-list--book">
              {DIFFERENCES.map((row) => (
                <li key={row.key}>
                  <CheckIcon size={13} />
                  <span>{t(row.book)}</span>
                </li>
              ))}
            </ul>
            <p className="k-arg-foot k-arg-foot--book">{t('landing.arg.book.foot')}</p>
          </div>
        </div>
      </div>
    </section>
  )
}
