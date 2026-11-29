import { Link } from 'react-router-dom'
import type { LibraryBook } from '@/lib/api'
import { fa, faBytes } from '@/lib/format'
import { bookShelf, coverInitials } from '@/lib/library'
import { useLanguage } from '@/i18n/useLanguage.ts'
import type { StringKey } from '@/i18n/fa.ts'

/** The three shelves, as dictionary keys. A `shelf` is a closed union, so a
 *  template literal would need a cast to satisfy `t()`; this map is the honest
 *  version of that cast. */
const SHELF_LABEL: Record<'want' | 'reading' | 'finished', StringKey> = {
  want: 'library.shelf.want',
  reading: 'library.shelf.reading',
  finished: 'library.shelf.finished',
}

/**
 * The header band of the book workspace.
 *
 * Carries exactly one `<h1>` (DESIGN_SYSTEM.md §9.1) and only facts the server
 * actually sent: title, author, size, shelf, and the language pair of the most
 * recent run. A book that has never been translated has no pair, so none is
 * shown -- inventing "EN → FA" for an upload whose languages were never chosen
 * would be the kind of plausible lie this page exists to avoid.
 */
export function BookHeader({
  book,
  pair,
  translationCount,
}: {
  book: LibraryBook
  pair: { from: string; to: string }
  translationCount: number
}) {
  const { t } = useLanguage()
  const shelf = bookShelf(book)

  return (
    <header className="book-header">
      <Link to="/library" className="book-back">
        ← {t('book.back')}
      </Link>

      <div className="book-header-main">
        <div className="book-header-cover" aria-hidden="true">
          {book.cover_path ? (
            <img src={book.cover_path} alt="" loading="lazy" />
          ) : (
            coverInitials(book)
          )}
        </div>

        <div className="book-header-text">
          <p className="book-eyebrow">
            {t('book.eyebrow')}
          </p>
          <h1 className="book-header-title">{book.title}</h1>

          <div className="book-header-meta">
            <span>{book.author || t('book.unknownAuthor')}</span>
            <span aria-hidden="true">·</span>
            <span>{faBytes(book.size_bytes)}</span>
            {pair.from && pair.to ? (
              <>
                <span aria-hidden="true">·</span>
                <span dir="ltr">
                  {pair.from} → {pair.to}
                </span>
              </>
            ) : null}
          </div>

          <div className="book-header-badges badge-group">
            <span className="badge badge-info">
              {t('book.translationsCount', { count: fa(translationCount) })}
            </span>
            {shelf ? (
              <span className={shelf === 'finished' ? 'badge badge-success' : 'badge'}>
                {t(SHELF_LABEL[shelf])}
              </span>
            ) : null}
            {book.readable ? (
              <span className="badge badge-info">{t('library.readableBadge')}</span>
            ) : null}
          </div>
        </div>
      </div>
    </header>
  )
}
