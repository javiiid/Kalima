import { Link } from 'react-router-dom'
import { useLanguage } from '@/i18n/useLanguage.ts'
import { fa, faBytes, faDate } from '@/lib/format'
import type { Job } from '@/lib/api'
import '@/styles/delivery.css'

/**
 * The delivery moment.
 *
 * Rendered only when the server has reported `completed` **and** handed over a
 * real `download` path -- `processingStage()` decides that, and returns
 * `finishing` rather than `delivered` when the output file is missing. So this
 * component never announces a book that does not exist.
 *
 * The copy is deliberately not "job completed". A person receives a book; the
 * job is the machinery that made it. The title is shown because that is what
 * they recognise, and the facts are the ones the server actually sent: page
 * count is not among them, because the backend does not report one.
 *
 * Every action here is a real link to a real server route. Nothing is
 * optimistic, and nothing is disabled behind the animation -- the reveal is
 * decoration over controls that are live from the first frame.
 */
export function DeliveryReveal({ job, onShowOutputs }: { job: Job; onShowOutputs?: () => void }) {
  const { t } = useLanguage()

  /* `download` is guaranteed by the caller's stage check, but the guard keeps
     the component honest if it is ever rendered from somewhere else. */
  if (!job.download) return null

  const assets = Object.entries(job.asset_downloads ?? {}).filter(([name]) => name !== 'main')

  return (
    <section className="deliver" aria-labelledby="deliver-title">
      <div className="deliver-cover" aria-hidden="true">
        <svg viewBox="0 0 120 160" role="presentation" focusable="false">
          {/* the finished book */}
          <rect className="deliver-cover-body" x="14" y="12" width="92" height="136" rx="4" />
          <line className="deliver-cover-spine" x1="30" y1="14" x2="30" y2="146" />
          {[0, 1, 2, 3].map((index) => (
            <rect
              key={index}
              className="deliver-cover-line"
              x="40"
              y={40 + index * 16}
              width={index === 3 ? 34 : 48}
              height="4"
              rx="2"
            />
          ))}
          {/* the mark, drawn once */}
          {/*
            Drawn with the shared `motion-draw` primitive (`motion.css` §13)
            rather than a bespoke keyframe. `--m-draw-length` is the path's real
            length: 44,96 -> 56,108 -> 78,84 is 16.97 + 33.23 = 49.53. The old
            rule hardcoded 34, so the stroke finished drawing before the path
            did and the tail snapped in -- a small thing that reads as a stutter
            at the one moment the product is meant to feel finished.
          */}
          <path
            className="deliver-check motion-draw"
            d="M44 96 L56 108 L78 84"
            style={{ '--m-draw-length': 49.53 } as React.CSSProperties}
          />
        </svg>
      </div>

      <div className="deliver-body">
        <span className="deliver-eyebrow">{t('deliver.eyebrow')}</span>
        <h2 className="deliver-title" id="deliver-title" role="status" aria-live="polite">
          {t('deliver.title')}
        </h2>
        {/* The filename is data, not a label: a real one runs to 150 characters
            of Latin inside an RTL page, so it carries its own direction and
            wraps instead of widening the card. */}
        <p className="deliver-book" dir="ltr" title={job.filename}>
          {job.filename}
        </p>

        <ul className="deliver-facts">
          <li className="deliver-fact">
            <span className="deliver-fact-label">{t('deliver.languages')}</span>
            <span className="deliver-fact-value">
              {job.source_language} → {job.target_language}
            </span>
          </li>
          {job.progress?.total ? (
            <li className="deliver-fact">
              <span className="deliver-fact-label">{t('deliver.sections')}</span>
              <span className="deliver-fact-value">{fa(job.progress.total)}</span>
            </li>
          ) : null}
          <li className="deliver-fact">
            <span className="deliver-fact-label">{t('deliver.size')}</span>
            <span className="deliver-fact-value">{faBytes(job.file_size)}</span>
          </li>
          <li className="deliver-fact">
            <span className="deliver-fact-label">{t('deliver.finished')}</span>
            <span className="deliver-fact-value">{faDate(job.updated_at)}</span>
          </li>
        </ul>

        <div className="deliver-actions">
          <a className="btn btn-primary" href={job.download}>
            {t('deliver.download')}
          </a>
          {job.reader ? (
            <Link className="btn btn-secondary" to={job.reader}>
              {t('deliver.read')}
            </Link>
          ) : null}
          {assets.length > 0 ? (
            /* "N more outputs" is a count, so it must lead to all of them. It
               used to be an `<a href={assets[0][1]}>`: a button labelled with a
               number that downloaded exactly one file and left the rest
               unreachable from here. The Files tab lists every download with
               its real label, so the count opens that instead. */
            onShowOutputs ? (
              <button type="button" className="btn btn-secondary" onClick={onShowOutputs}>
                {t('deliver.moreOutputs', { count: fa(assets.length) })}
              </button>
            ) : (
              <a className="btn btn-secondary" href={assets[0]?.[1]}>
                {t('deliver.moreOutputs', { count: fa(assets.length) })}
              </a>
            )
          ) : null}
          <Link className="btn btn-ghost" to="/workspace">
            {t('deliver.another')}
          </Link>
        </div>
      </div>
    </section>
  )
}
