/**
 * One indicator that slides between a row of items.
 *
 * WHY A MEASURED INDICATOR AND NOT A PER-ITEM UNDERLINE
 * ----------------------------------------------------
 * The tab strip used to draw its own underline on whichever tab was selected,
 * so switching tabs was two underlines blinking rather than one mark moving.
 * A single mark that travels is the whole difference between "a state changed"
 * and "you moved along a row" -- and the row is a sequence, which is the point
 * of a tab strip here.
 *
 * WHY IT WRITES CUSTOM PROPERTIES
 * -------------------------------
 * Same reasoning as `useScrollProgress` and `useMagnetic`: the hook publishes
 * two numbers (`--k-ind-x`, `--k-ind-w`) and CSS owns the motion. React is not
 * in the loop, so the slide is a compositor transform rather than a re-render
 * per frame, and the duration and easing live next to the rule that uses them.
 *
 * WHY IT IS MEASURED AT ALL
 * -------------------------
 * The items are text buttons whose widths depend on the language, the font, and
 * the viewport. Any fixed geometry would be wrong in Persian, wrong after the
 * webfont lands, and wrong on a phone. So it measures the real boxes, and
 * re-measures on resize and on `document.fonts.ready` -- a strip measured
 * before Geist arrives is a strip whose indicator is 8px off.
 *
 * THE ARMING STEP
 * ---------------
 * The indicator is invisible until the first measurement has been committed,
 * and the transition is only switched on one frame later. Without that, the
 * first paint animates the mark from the container's left edge to the selected
 * tab, which reads as a glitch on load rather than as an entrance. It is the
 * same arm-then-animate contract `useReveal` uses: nothing is hidden or moved
 * until the code that can move it is actually running.
 *
 * Items are found by `[data-ind-item]` rather than by child index, so the
 * indicator element itself can live inside the container without shifting
 * every index by one.
 */
import { useEffect, useRef } from 'react'

export function useSlidingIndicator<T extends HTMLElement>(activeIndex: number) {
  const ref = useRef<T | null>(null)
  const armed = useRef(false)

  useEffect(() => {
    const container = ref.current
    if (!container) return

    let frame: number | null = null

    const measure = () => {
      frame = null
      const items = container.querySelectorAll<HTMLElement>('[data-ind-item]')
      const item = items[activeIndex]
      if (!item) return

      const box = container.getBoundingClientRect()
      const rect = item.getBoundingClientRect()
      // A hidden strip (a collapsed mobile menu, a display:none parent) has no
      // geometry to measure; leave the last good value in place.
      if (rect.width === 0) return

      container.style.setProperty('--k-ind-x', `${(rect.left - box.left).toFixed(2)}px`)
      container.style.setProperty('--k-ind-w', `${rect.width.toFixed(2)}px`)

      if (armed.current) return
      armed.current = true
      // Commit the geometry first, then enable the transition, so the mark is
      // already in position when it becomes visible.
      requestAnimationFrame(() => {
        container.dataset.indicator = 'on'
      })
    }

    const schedule = () => {
      if (frame !== null) return
      frame = requestAnimationFrame(measure)
    }

    measure()

    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(schedule)
    // The container's own box does not change when the copy inside it does, so
    // observing only the container misses the case that actually happens: the
    // reader switches language, every tab gets a new width, and the mark is
    // left measuring the strip as it was in the other script. Observe the
    // items themselves as well.
    observer?.observe(container)
    container.querySelectorAll<HTMLElement>('[data-ind-item]').forEach((item) => observer?.observe(item))
    window.addEventListener('resize', schedule, { passive: true })
    // The webfont lands after first paint and every item's width changes with
    // it. `fonts` is absent in a non-browser test environment.
    document.fonts?.ready.then(schedule).catch(() => {})

    return () => {
      if (frame !== null) cancelAnimationFrame(frame)
      observer?.disconnect()
      window.removeEventListener('resize', schedule)
    }
  }, [activeIndex])

  return ref
}
