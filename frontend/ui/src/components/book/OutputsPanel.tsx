import { Link } from 'react-router-dom'
import type { BookTranslation } from '@/lib/book'
import { outputsOf } from '@/lib/book'
import { assetLabel, faBytes } from '@/lib/format'
import { useLanguage } from '@/i18n/useLanguage.ts'

/**
 * Every output this run produced, with a link that works.
 *
 * ## Why the links come from `asset_downloads`
 *
 * `assets` is the map of server *paths*; only `asset_downloads` carries URLs a
 * browser can fetch. Rendering the wrong one produced dead links in an earlier
 * draft of the monitor, and the same mistake here would be worse: this panel
 * exists specifically so a translator can collect the files.
 *
 * ## What it does not claim
 *
 * It does not assume all seven formats exist. It renders whatever the server
 * returned, which for one run may be the main file alone. A run with no assets
 * yet says so rather than showing an empty grid.
 */
export function OutputsPanel({ translation }: { translation: BookTranslation }) {
  const { t } = useLanguage()
  const outputs = outputsOf(translation)
  const assets = translation.job?.assets ?? {}

  return (
    <section className="book-section" aria-labelledby="book-outputs-title">
      <div className="book-section-head">
        <h2 className="book-section-title" id="book-outputs-title">
          {t('book.outputs')}
        </h2>
        <Link className="calibration-back book-back" to={`/jobs/${translation.jobId}`}>
          {t('book.outputsFull')}
        </Link>
      </div>

      {outputs.length === 0 ? (
        <p className="book-notice">{t('book.outputsEmpty')}</p>
      ) : (
        <>
          <p className="book-section-note">{t('book.outputsHint')}</p>
          <div className="book-outputs">
            {outputs.map(([name, href]) => {
              /* The raw `assets` value is a byte count on some entries and a
                 path on others, so it is only shown when it parses as one. */
              const raw = assets[name]
              const size = raw && /^\d+$/.test(raw) ? faBytes(Number(raw)) : ''
              const label = assetLabel(name)
              return (
                <a
                  key={name}
                  className="book-output"
                  href={href}
                  aria-label={t('monitor.assets.downloadAria', { name: label })}
                >
                  <span className="book-output-name">{label}</span>
                  <span className="book-output-meta" dir="ltr">
                    {size || name}
                  </span>
                </a>
              )
            })}
          </div>
        </>
      )}
    </section>
  )
}
