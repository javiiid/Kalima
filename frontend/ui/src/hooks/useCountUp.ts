/**
 * A number that arrives instead of appearing.
 *
 * WHY THIS EXISTS
 * ---------------
 * The dashboard's four figures are the first thing a reader looks at, and they
 * were the last thing on the page that did not move. A tile that snaps from
 * `…` to `12` reads as a page finishing loading; a tile whose number settles
 * into place reads as a figure being *reported*. That is the whole difference,
 * and it is worth the ~40 lines.
 *
 * WHY A SPRING AND NOT A DURATION
 * -------------------------------
 * A fixed-duration tween has to pick a duration before it knows the distance:
 * 0 -> 12 and 0 -> 4,000 want different ones, and whichever you pick is wrong
 * for the other. A spring is distance-agnostic -- it starts fast and eases into
 * the target, so a big number takes longer without anyone choosing a number for
 * it.
 *
 * THE MATH IS NOT HERE
 * --------------------
 * It is in `lib/countup.ts`, because it was wrong when it lived in this file and
 * nothing could see it: the integrator diverged to 1e14 and `tsc`, `oxlint` and
 * the contrast audit all passed. Pure math in `lib/` is the only thing
 * `node --test` can reach. This file is now just the React wrapper -- the frame
 * loop, the state, and the preference checks.
 *
 * WHY `setState` AND NOT A DIRECT DOM WRITE
 * -----------------------------------------
 * Writing `textContent` from the frame loop would avoid the re-render, but it
 * fights React: the next render of the tile (a refetch, a locale change) would
 * reset the text to the stale child value and the loop would not restart,
 * because its dependency did not change. The component that uses this hook is a
 * single small tile, so the re-render is a few dozen nodes at most.
 *
 * WHEN IT DOES NOTHING
 * --------------------
 *   * `prefers-reduced-motion: reduce` -- a number counting up is motion, and
 *     the setting exists to stop exactly this.
 *   * `[data-motion='off']` -- the in-app "animations off" preference.
 *   * A `null` target -- the caller is showing `…` or `—`, and there is no
 *     number to arrive at.
 *
 * In all three cases the value is placed at its target immediately, so the
 * figure is correct and merely does not travel. Nothing here can leave a tile
 * showing a wrong number: the loop always terminates at exactly `target`.
 */
import { useEffect, useRef, useState } from 'react'
import { stepSpring, type SpringState } from '@/lib/countup.ts'

function prefersStill(): boolean {
  if (typeof window === 'undefined') return true
  if (document.documentElement.dataset.motion === 'off') return true
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/**
 * Returns the current integer to display for `target`.
 *
 * Mounts at 0 and springs to the target, so a tile counts up on first paint.
 * A later change of `target` springs from wherever the value currently is,
 * which is what makes a refetch read as the figure *updating* rather than the
 * tile reloading.
 */
export function useCountUp(target: number | null | undefined): number {
  const [display, setDisplay] = useState(0)
  const state = useRef<SpringState>({ value: 0, velocity: 0 })
  const frame = useRef(0)

  useEffect(() => {
    if (frame.current !== 0) {
      cancelAnimationFrame(frame.current)
      frame.current = 0
    }

    if (target === null || target === undefined) return

    if (prefersStill()) {
      state.current = { value: target, velocity: 0 }
      setDisplay(target)
      return
    }

    // Already there: do not schedule a loop that would immediately rest.
    if (state.current.value === target && state.current.velocity === 0) {
      setDisplay(target)
      return
    }

    let last = performance.now()

    const tick = (now: number) => {
      const result = stepSpring(state.current, target, now - last)
      last = now
      state.current = result.state

      if (result.atRest) {
        setDisplay(target)
        frame.current = 0
        return
      }

      // Rounded, not floored: the last visible step should be the nearest
      // integer to where the spring actually is, or a count to 12 ends on 11.
      setDisplay(Math.round(result.state.value))
      frame.current = requestAnimationFrame(tick)
    }

    frame.current = requestAnimationFrame(tick)

    return () => {
      if (frame.current !== 0) {
        cancelAnimationFrame(frame.current)
        frame.current = 0
      }
    }
  }, [target])

  return display
}
