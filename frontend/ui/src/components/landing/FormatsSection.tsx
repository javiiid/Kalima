/**
 * The formats strip — every format Kalima actually reads and writes, as a
 * scroll-driven marquee.
 *
 * WHAT THIS IS A PORT OF
 * ----------------------
 * Theorem's landing page has a full-bleed band of enormous format names
 * separated by accent squares, drifting horizontally as the reader scrolls:
 *
 *     .formats { border-block: 1px solid var(--color-text); overflow: hidden }
 *     .formats-track { display: inline-flex; gap: .35em;
 *                      font-size: clamp(64px, 11vw, 176px); letter-spacing: -.05em }
 *     .formats-track span.dim { color: var(--color-line) }  -- alternating
 *     .formats-track i { background: var(--color-accent); width: .18em; height: .18em }
 *
 *     gsap.fromTo(track, { xPercent: 0 }, { xPercent: -50, ease: 'none',
 *       scrollTrigger: { trigger: '[data-formats]', start: 'top bottom',
 *                        end: 'bottom top', scrub: true } })
 *
 * The full-bleed band, the hairline rules above and below, the oversized type,
 * the alternating dim/bright words, the accent squares between them, and the
 * scroll-scrubbed drift are all reproduced. The engine is not: Kalima has no
 * animation library, so the scrub is `useScrollProgress` in `through` mode
 * publishing a 0..1 number that CSS turns into a translate.
 *
 * WHY THE TRACK IS DUPLICATED
 * ---------------------------
 * The reference animates to `xPercent: -50` on a track that contains its list
 * twice, so the second copy lands exactly where the first started and the loop
 * is seamless. Same here: `FORMATS` is rendered twice, `aria-hidden` on the
 * second copy so a screen reader hears the list once.
 *
 * THE CONTENT IS THE REAL LIST
 * ----------------------------
 * The words are not decoration. They are the formats the backend actually
 * produces (`OUTPUT_FORMATS` in `app/output/formats.py`) and the ones the
 * upload field actually accepts (`.epub,.pdf,.txt,.zip`). Nothing here is a
 * format Kalima does not handle — inventing one would be the one thing this
 * section cannot do, since its entire job is to state a capability.
 */
import type { StringKey } from '@/i18n/fa.ts'
import { useScrollProgress } from '@/hooks/useScrollProgress'

type T = (key: StringKey, vars?: Record<string, string | number>) => string

interface Props {
  t: T
}

/**
 * Every format, in the order a book moves through the product: what goes in,
 * then what comes out.
 *
 * `dim` alternates so the eye reads the row as a rhythm rather than a list,
 * which is the reference's own treatment (`span.dim`). The alternation is
 * positional, not semantic — no format is being played down.
 */
const FORMATS = [
  { label: 'TXT', dim: false },
  { label: 'ZIP', dim: true },
  { label: 'EPUB', dim: false },
  { label: 'PDF', dim: true },
  { label: 'DOCX', dim: false },
  { label: 'Markdown', dim: true },
  { label: 'SRT', dim: false },
  { label: 'JSON', dim: true },
] as const

export function FormatsSection({ t }: Props) {
  /*
    `through` mode: 0 when the band's top reaches the viewport bottom, 1 when
    its bottom reaches the viewport top — the element's whole journey across
    the screen, which is exactly the reference's `start: 'top bottom',
    end: 'bottom top'`.
  */
  const stripRef = useScrollProgress<HTMLDivElement>({
    property: '--k-fmt-p',
    mode: 'through',
  })

  return (
    <section className="k-formats" id="formats" aria-labelledby="k-fmt-heading">
      <h2 className="k-sr-only" id="k-fmt-heading">
        {t('landing.fmt.heading')}
      </h2>

      <div className="k-formats-strip" ref={stripRef}>
        <div className="k-formats-track">
          {[0, 1].map((copy) => (
            <div className="k-formats-run" key={copy} aria-hidden={copy === 1}>
              {FORMATS.map((format, index) => (
                <span className="k-formats-cell" key={`${copy}-${format.label}`}>
                  {index > 0 || copy > 0 ? (
                    <i className="k-formats-dot" aria-hidden="true" />
                  ) : null}
                  <span className={format.dim ? 'k-formats-word is-dim' : 'k-formats-word'}>
                    {format.label}
                  </span>
                </span>
              ))}
            </div>
          ))}
        </div>
      </div>

      <div className="k-container">
        <p className="k-formats-note">{t('landing.fmt.note')}</p>
      </div>
    </section>
  )
}
