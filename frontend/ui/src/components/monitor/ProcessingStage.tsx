import { useLanguage } from '@/i18n/useLanguage.ts'
import type { CSSProperties } from 'react'
import { fa, faDuration } from '@/lib/format'
import { processingStage, stageLabelKey, type ProcessingStage } from '@/lib/processing'
import type { Job } from '@/lib/api'
import '@/styles/processing.css'

/**
 * The signature processing surface.
 *
 * ## What it is allowed to claim
 *
 * Every number on this card comes from `processingStage()`, which derives it
 * from the server's own `progress` counts. The illustration picks its beat from
 * the same object. There is no timer, no `setInterval`, and no local progress
 * state anywhere in this file -- so the picture and the numbers cannot drift,
 * and neither can advance while the server is idle.
 *
 * Three beats are drawn, not the five in DESIGN_SYSTEM.md §10.5. The two that
 * are missing are missing on purpose:
 *
 * - "Understanding content" is not a backend event. The chunker runs inside the
 *   request that starts the job; there is no status for it.
 * - "Quality review" never runs in this flow at all. `quality_report` is
 *   rejected by `CalibrationService.create`, so there is no QA pass to depict.
 *
 * A five-beat animation would be the most convincing lie in the product. Three
 * honest beats are worth more than five pretty ones.
 *
 * ## Why it renders nothing for a finished book
 *
 * A delivered or failed run gets `DeliveryReveal` / the error panel instead.
 * This component returns null for those, so a completed job cannot show a
 * "translating" illustration underneath its own download button.
 */
export function ProcessingStage({ job }: { job: Job }) {
  const { t, dir } = useLanguage()
  const stage = processingStage(job)

  /* Terminal states own their own composition. */
  if (stage.id === 'delivered' || stage.id === 'failed' || stage.id === 'cancelled') {
    return null
  }

  const title = t(stageLabelKey(stage) as Parameters<typeof t>[0])
  const note = t(`${stageLabelKey(stage)}.note` as Parameters<typeof t>[0])

  return (
    <section
      className="proc"
      data-stage={stage.id}
      aria-labelledby="proc-title"
      // The live region is on the title only. Putting it on the whole card
      // would re-announce the illustration's markup on every poll.
      aria-live="off"
    >
      <div className={`proc-art${dir === 'rtl' ? ' is-rtl' : ''}`} aria-hidden="true">
        <BookDiagram stage={stage} />
      </div>

      <div className="proc-body">
        <span className="proc-eyebrow">{t('process.eyebrow')}</span>
        <h2 className="proc-title" id="proc-title" role="status" aria-live="polite">
          {title}
        </h2>
        <p className="proc-note">{note}</p>

        {stage.determinate ? (
          <>
            <div
              className="proc-track"
              role="progressbar"
              aria-valuenow={stage.percent}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label={t('process.progressAria')}
            >
              <div className="proc-fill" style={{ width: `${stage.percent}%` }} />
            </div>
            <ul className="proc-figures">
              <li className="proc-figure">
                <span className="proc-figure-label">{t('process.sections')}</span>
                <span className="proc-figure-value">
                  {t('process.ofSections', {
                    done: fa(stage.completed),
                    total: fa(stage.total),
                  })}
                </span>
              </li>
              <li className="proc-figure">
                <span className="proc-figure-label">{t('process.percent')}</span>
                <span className="proc-figure-value">{`${fa(stage.percent)}${t('process.percentSign')}`}</span>
              </li>
              {stage.etaSeconds !== null ? (
                <li className="proc-figure">
                  <span className="proc-figure-label">{t('process.remaining')}</span>
                  <span className="proc-figure-value">{faDuration(stage.etaSeconds)}</span>
                </li>
              ) : null}
            </ul>
          </>
        ) : (
          <>
            {/* No bar, no counts, no ETA: the server has not counted anything
                yet, so there is nothing honest to put in them. The sweep says
                "working" and claims nothing more. */}
            <div className="proc-track is-indeterminate" aria-hidden="true">
              <div className="proc-fill" />
            </div>
            <p className="proc-note">{t('process.uncounted')}</p>
          </>
        )}
      </div>
    </section>
  )
}

/**
 * The book, as two pages and a travelling light.
 *
 * Pure SVG so it scales with the card and needs no asset. Every animated
 * element is a `<rect>` or `<circle>` moved with `transform`, which the
 * compositor handles without touching layout.
 *
 * The shapes are static markup; the CSS decides what moves, keyed off
 * `data-stage` on the parent. That keeps the beat logic in one place (the
 * stylesheet) and the state logic in another (`processingStage`), with the
 * component only joining them.
 */
function BookDiagram({ stage }: { stage: ProcessingStage }) {
  /* Source page lines, target page lines. Deliberately unequal lengths: two
     identical columns read as a mirror, and the point of the diagram is that
     the right-hand page is different text. */
  const sourceLines = [96, 84, 96, 72, 90, 60]
  const targetLines = [88, 96, 76, 92, 64, 84]

  return (
    <svg viewBox="0 0 220 160" role="presentation" focusable="false">
      {/* the pair, as two leaves of one book */}
      <rect className="proc-page proc-page-source" x="18" y="24" width="88" height="112" rx="3" />
      <rect className="proc-page proc-page-target" x="114" y="24" width="88" height="112" rx="3" />

      {/* the gutter */}
      <line className="proc-spine" x1="110" y1="26" x2="110" y2="134" />

      {/* page edges, so the pair reads as a book rather than two boxes */}
      <rect className="proc-page-edge" x="22" y="20" width="88" height="112" rx="3" />
      <rect className="proc-page-edge" x="110" y="20" width="88" height="112" rx="3" />

      {/* source text */}
      {sourceLines.map((width, index) => (
        <rect
          key={`s${index}`}
          className="proc-line"
          x="30"
          y={40 + index * 15}
          width={width * 0.72}
          height="4"
          rx="2"
        />
      ))}

      {/* target text */}
      {targetLines.map((width, index) => (
        <rect
          key={`t${index}`}
          className="proc-line proc-line-target"
          x="126"
          y={40 + index * 15}
          width={width * 0.72}
          height="4"
          rx="2"
          style={{ '--i': index } as CSSProperties}
        />
      ))}

      {/* the scanning band, used only while the text is being prepared */}
      <rect className="proc-scan" x="22" y="34" width="88" height="14" rx="4" />

      {/* the travelling light, used only while translating. Seven particles,
          inside the 6-12 the design system allows. `--i` feeds the 80ms
          stagger in processing.css; see the note there for why an index beats
          `nth-child`. */}
      {[0, 1, 2, 3, 4, 5, 6].map((index) => (
        <circle
          key={`p${index}`}
          className="proc-particle"
          cx="104"
          cy={44 + index * 15}
          r="2.5"
          style={{ '--i': index } as CSSProperties}
        />
      ))}

      {/* A quiet marker of which beat we are on: one dot per backed beat, the
          current one filled. It is a diagram, not a progress bar -- the real
          bar is beside it. */}
      {[0, 1, 2].map((index) => (
        <circle
          key={`b${index}`}
          cx={96 + index * 14}
          cy="148"
          r={index === beatIndex(stage) ? 3 : 2}
          fill="currentColor"
          opacity={index === beatIndex(stage) ? 0.85 : 0.28}
          style={{ color: 'var(--color-primary)' }}
        />
      ))}
    </svg>
  )
}

/** Which of the three backed beats is current, 0-based. */
function beatIndex(stage: ProcessingStage): number {
  switch (stage.id) {
    case 'waiting':
    case 'preparing':
      return 0
    case 'translating':
      return 1
    default:
      return 2
  }
}
