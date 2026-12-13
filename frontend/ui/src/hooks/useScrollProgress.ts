/**
 * Scroll progress, written to a CSS custom property.
 *
 * WHY A CUSTOM PROPERTY AND NOT STATE
 * -----------------------------------
 * A scroll handler that calls `setState` re-renders the subtree on every frame
 * the reader scrolls. On a landing page with four scroll-linked bands that is
 * hundreds of reconciliations for a value the DOM already knows how to consume.
 * This writes one number onto one element and lets CSS drive whatever reads it,
 * so React is not in the loop at all after mount.
 *
 * WHY ONE rAF
 * -----------
 * `scroll` fires far more often than the compositor paints. The listener does
 * nothing but schedule a frame; the measurement happens at most once per frame.
 * The listener is passive, so it can never block the scroll itself.
 *
 * WHY THE MEASUREMENT IS NOT CACHED
 * ---------------------------------
 * `getBoundingClientRect` is a layout read, and reading it inside a rAF that
 * also writes a style is the classic layout-thrash. The write here is a custom
 * property on a single element, which does not invalidate layout, so the read
 * on the next frame is cheap. Caching the element's offset instead would break
 * the moment the page reflows (a font loads, a mobile bar slides away, an image
 * resolves) and the numbers would silently drift.
 *
 * REDUCED MOTION
 * --------------
 * The hook does not animate anything; it publishes a number. The CSS that
 * consumes it is what must respect the preference, and `landing.css` does: every
 * scroll-linked rule sits inside `prefers-reduced-motion: no-preference`, so
 * under reduce the property is simply never read and the layout is the resting
 * layout. The hook still runs, because a property nobody reads costs nothing —
 * but it also writes a settled value on mount so a static screenshot is correct.
 */

import { useEffect, useRef } from 'react'
import type { RefObject } from 'react'

export type ScrollProgressMode =
  /** 0 when the element's top reaches the viewport bottom, 1 when its bottom
   *  reaches the viewport top. The element's whole journey across the screen. */
  | 'through'
  /** 0 when the element's top reaches the viewport bottom, 1 when its top
   *  reaches the viewport top. For a band whose *arrival* is the story. */
  | 'enter'
  /** 0 when the element's top reaches the viewport top, 1 when its bottom
   *  reaches the viewport bottom. For a sticky band that is pinned while it
   *  plays: progress is how far through the pinned region the reader is. */
  | 'pin'

export interface ScrollProgressOptions {
  /** The custom property to write. Defaults to `--k-progress`. */
  property?: string
  mode?: ScrollProgressMode
  /** Clamp the value into this range instead of 0..1. */
  from?: number
  to?: number
  /**
   * `pin` mode only: a selector for the sticky child inside this element.
   *
   * The child is what defines the pinned window, and both halves come from it:
   * its height (a sticky box releases when the containing block's bottom
   * reaches `top + childHeight`, so travel is `containerHeight - childHeight`)
   * and its computed `top` (the offset it pins at). Reading both from the
   * element itself means the hook and the CSS cannot drift — no rem value is
   * restated in JavaScript, so a changed `top` or a scaled root font is
   * followed automatically.
   *
   * Without it, `pin` measures against the viewport and the element's full
   * height, which is only correct for a child pinned at `top: 0` and exactly
   * one viewport tall.
   */
  pinChild?: string
}

/**
 * Publish an element's scroll progress as a CSS custom property.
 *
 * Returns the ref the element must carry. Nothing is returned as a value: read
 * the property in CSS (`var(--k-progress)`), never in React.
 */
export function useScrollProgress<T extends HTMLElement>(
  options: ScrollProgressOptions = {},
): RefObject<T | null> {
  const { property = '--k-progress', mode = 'through', from = 0, to = 1, pinChild } = options
  const ref = useRef<T | null>(null)

  useEffect(() => {
    const el = ref.current
    if (!el) return

    let frame: number | null = null

    /*
      `pin` mode marks the element so CSS can gate scroll-driven hiding on the
      hook actually having run. Same reasoning as `is-armed` in `useReveal`: a
      rule that hides content must never apply unless something is running to
      un-hide it. If this effect never runs, no attribute, and the section's
      resting layout is what the reader gets.
    */
    if (mode === 'pin') el.setAttribute('data-pinned', '')

    const write = (value: number) => {
      const clamped = value < 0 ? 0 : value > 1 ? 1 : value
      const scaled = from + (to - from) * clamped
      el.style.setProperty(property, scaled.toFixed(4))
    }

    const measure = () => {
      frame = null
      const rect = el.getBoundingClientRect()
      const vh = window.innerHeight || document.documentElement.clientHeight

      let value: number
      if (mode === 'enter') {
        // Distance travelled from "top at the viewport bottom" to "top at the
        // viewport top". The element's own height is irrelevant here, which is
        // what makes it stable for a band taller than the screen.
        value = (vh - rect.top) / vh
      } else if (mode === 'pin') {
        /*
          How far the element's top has passed its pin point, over the distance
          the sticky child actually stays held for.

          The child pins when the element's top reaches `pinOffset`, and
          releases when the element's bottom reaches `pinOffset + childHeight`.
          Both edges move together, so the distance between those two moments
          is `elementHeight - childHeight` — not the element's full height.
          Measuring the full height (the old behaviour) put 1 well past the
          release, so anything driven by the number finished after the section
          had already started to leave.
        */
        const child = pinChild ? el.querySelector<HTMLElement>(pinChild) : null
        const top = child ? parseFloat(window.getComputedStyle(child).top) || 0 : 0
        const held = child ? child.offsetHeight : vh
        const travel = Math.max(rect.height - held, 1)
        value = (top - rect.top) / travel
      } else {
        // 'through': the element's centre crossing the viewport's centre would
        // be 0.5. Using top/bottom edges instead means a short element reaches
        // 1 before it leaves, which is what a reveal wants.
        const travel = vh + rect.height
        value = (vh - rect.top) / travel
      }

      write(value)
    }

    const schedule = () => {
      if (frame !== null) return
      frame = window.requestAnimationFrame(measure)
    }

    // Settle on mount so the first paint (and any screenshot) is correct even
    // if the reader never scrolls.
    measure()

    window.addEventListener('scroll', schedule, { passive: true })
    window.addEventListener('resize', schedule, { passive: true })

    return () => {
      if (frame !== null) window.cancelAnimationFrame(frame)
      window.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', schedule)
      el.style.removeProperty(property)
      el.removeAttribute('data-pinned')
    }
  }, [property, mode, from, to, pinChild])

  return ref
}
