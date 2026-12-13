/**
 * The statement — a book is not a long string.
 *
 * WHAT THIS IS A PORT OF
 * ----------------------
 * Theorem's landing page (`theorem.fundaments.work`) has a pinned statement
 * band driven by `jc()` in `_astro/motion.1A_Dz6kt.js`:
 *
 *     const tl = gsap.timeline({
 *       scrollTrigger: { trigger: el, start: 'top top', end: '+=160%', pin: true, scrub: 0.6 },
 *     })
 *     tl.fromTo(text, { scale: 0.86, autoAlpha: 0.25 },
 *                      { scale: 1, autoAlpha: 1, ease: 'none', duration: 0.6 })
 *     lines.forEach((line, i) => {
 *       tl.to(line, { backgroundSize: '100% 0.42em', ease: 'none', duration: 1 })
 *       tl.to(md[i], { autoAlpha: 1, x: 0, duration: 0.3, ease: 'power2.out' })
 *     })
 *     tl.to({}, { duration: 0.4 })
 *
 * The composition, the geometry, the 0.42em highlight wash, the per-line
 * sweep, the mono readout that lands one line at a time, and the pin length
 * are all reproduced here. What is NOT reproduced is GSAP: Kalima has no
 * animation library and adding one for a single band is not a trade this
 * codebase makes. The same timeline is expressed as scroll progress in CSS.
 *
 * HOW THE PIN WORKS WITHOUT GSAP
 * ------------------------------
 * `pin: true, end: '+=160%'` means: hold the band still for 160% of the
 * viewport height of scrolling. That is exactly what a sticky child inside a
 * tall parent does natively:
 *
 *     .k-stmt-track { height: calc(100svh + 160svh) }   <- the scroll distance
 *     .k-stmt       { position: sticky; top: 0; height: 100svh }
 *
 * `useScrollProgress` in `pin` mode measures `-top / (height - viewport)`,
 * which over that track is 0 at the moment the band reaches the top of the
 * screen and 1 at the moment it releases. So the number IS the pinned
 * timeline's playhead, and it is written to `--k-stmt-p` once per frame
 * without React ever re-rendering.
 *
 * `scrub: 0.6` is GSAP's catch-up smoothing. Here it is a short transition on
 * the properties the timeline drives, which gives the same lag without a
 * tween engine.
 *
 * THE TIMELINE, NORMALISED
 * ------------------------
 * GSAP positions are in seconds; the CSS needs 0..1. Total is
 * 0.6 + 3 * (1 + 0.3) + 0.4 = 4.9, so each cue is divided by 4.9 and handed to
 * the line as inline custom properties. Keeping the arithmetic in one place
 * (below) means the CSS never hardcodes a cue and the two cannot drift.
 *
 * REDUCED MOTION
 * --------------
 * Theorem guards the whole module with `prefers-reduced-motion` and returns
 * before building any timeline; its CSS then draws every highlight at full
 * width. Same here: the track collapses to its natural height, nothing is
 * pinned, no line is dimmed, and every highlight and readout line is already
 * at its end state. The section is a static three-line statement that still
 * makes the argument.
 */
import type { StringKey } from '@/i18n/fa.ts'
import { useScrollProgress } from '@/hooks/useScrollProgress'

type T = (key: StringKey, vars?: Record<string, string | number>) => string

interface Props {
  t: T
}

/**
 * The three beats, and the readout line each one lands.
 *
 * The giant type is the product's promise in three steps; the mono block is
 * the evidence for each step, appearing as that step is highlighted. One
 * `>` line per beat, exactly as the reference pairs `Read it.` with
 * `> Read it. #thesis`.
 */
const BEATS = [
  { line: 'landing.stmt.line1', md: 'landing.stmt.md1', tag: 'landing.stmt.tag1' },
  { line: 'landing.stmt.line2', md: 'landing.stmt.md2', tag: 'landing.stmt.tag2' },
  { line: 'landing.stmt.line3', md: 'landing.stmt.md3', tag: 'landing.stmt.tag3' },
] as const satisfies readonly { line: StringKey; md: StringKey; tag: StringKey }[]

/* --- the reference timeline, in GSAP seconds ------------------------------ */
const TEXT_DUR = 0.6
const HIGHLIGHT_DUR = 1
const READOUT_DUR = 0.3
const TAIL_DUR = 0.4
const TOTAL = TEXT_DUR + BEATS.length * (HIGHLIGHT_DUR + READOUT_DUR) + TAIL_DUR

/** Cue boundaries for one beat, normalised to the timeline's 0..1. */
function cue(index: number) {
  const highlightStart = TEXT_DUR + index * (HIGHLIGHT_DUR + READOUT_DUR)
  const readoutStart = highlightStart + HIGHLIGHT_DUR
  return {
    '--k-stmt-hl-a': (highlightStart / TOTAL).toFixed(5),
    '--k-stmt-hl-w': (HIGHLIGHT_DUR / TOTAL).toFixed(5),
    '--k-stmt-md-a': (readoutStart / TOTAL).toFixed(5),
    '--k-stmt-md-w': (READOUT_DUR / TOTAL).toFixed(5),
  } as React.CSSProperties
}

export function StatementSection({ t }: Props) {
  /*
    The ref sits on the TRACK, not on the sticky band. `pin` mode measures
    `height - viewport`, and the track is the element whose height is the
    scroll distance; measuring the sticky child would give a travel of zero
    and a progress that never moves.
  */
  const trackRef = useScrollProgress<HTMLDivElement>({
    property: '--k-stmt-p',
    mode: 'pin',
  })

  return (
    <div className="k-stmt-track" ref={trackRef}>
      <section className="k-stmt" id="statement" aria-labelledby="k-stmt-heading">
        <div className="k-container k-stmt-inner">
          {/*
            The heading is real text, not `aria-hidden` decoration: it is the
            section's whole argument, so a screen reader should get it in
            reading order. The reference hides it and puts the words in an
            `aria-label`; that reads the same to assistive tech and loses the
            heading semantics, which is a regression, not a fidelity gain.
          */}
          <div className="k-stmt-text-wrap">
            <h2 className="k-stmt-text" id="k-stmt-heading">
              {BEATS.map((beat, index) => (
                <span className="k-stmt-line" key={beat.line} style={cue(index)}>
                  <span className="k-stmt-wash">{t(beat.line)}</span>
                </span>
              ))}
            </h2>
          </div>

          {/*
            The readout. Decorative in the sense that it repeats the heading in
            another notation, so it is hidden from assistive tech rather than
            read twice. It is not decorative visually: it is the evidence.
          */}
          <div className="k-stmt-md" aria-hidden="true">
            <p className="k-stmt-md-file">{t('landing.stmt.book')}</p>
            <p className="k-stmt-md-rule">---</p>
            {BEATS.map((beat, index) => (
              <p className="k-stmt-md-line" key={beat.md} style={cue(index)}>
                <span className="k-stmt-md-caret">&gt;</span> {t(beat.md)}{' '}
                <span className="k-stmt-md-tag">{t(beat.tag)}</span>
              </p>
            ))}
          </div>
        </div>

        <div className="k-stmt-caption">
          <div className="k-container k-stmt-caption-inner">
            <p className="k-stmt-caption-copy">{t('landing.stmt.caption')}</p>
            <p className="k-stmt-caption-hint">{t('landing.stmt.hint')}</p>
          </div>
        </div>
      </section>
    </div>
  )
}
