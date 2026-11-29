/**
 * Magnetic pull for the primary call-to-action.
 *
 * WHY A HOOK AND NOT A LIBRARY
 * ----------------------------
 * Same reasoning as `useCardTilt`: the effect is "read the pointer's offset
 * from the element's centre, write two custom properties, ease back on
 * leave". That is a `pointermove` listener and two CSS variables. A motion
 * library would add a dependency to a bundle that deliberately hand-rolls its
 * animation, and the reduced-motion contract would still have to be honoured
 * by hand.
 *
 * WHAT IT WRITES
 * --------------
 * It never sets `transform`. It writes `--magnet-x` and `--magnet-y` (in px)
 * onto the element, and `motion.css` composes them with the hover lift and
 * press scale. One owner for the transform, which is what stops the hook and
 * the stylesheet fighting the moment either changes.
 *
 * WHERE IT IS ALLOWED
 * -------------------
 * One or two primary actions per page, never a list, never a nav item. A
 * magnetic element is a small promise that this is *the* thing to press; a
 * page where everything pulls is a page where nothing does.
 *
 * WHEN IT DOES NOTHING
 * --------------------
 *   * Coarse pointers (touch). There is no hover, and a pull that follows a
 *     finger fights the scroll.
 *   * `prefers-reduced-motion: reduce`. Movement that tracks the pointer is
 *     exactly what that setting exists to stop.
 *   * The in-app "animations off" preference (`[data-motion='off']`).
 *   * Keyboard focus: no pointer, so the element stays put.
 *
 * The listener is attached to the element itself. Unlike the auth card's tilt
 * there is no rotation, so the element cannot rotate out from under the
 * cursor and the edge-flicker problem does not arise.
 */
import { useEffect, type RefObject } from 'react'

/** Pixels of travel at the element's edge. 4px is enough to feel alive and
 *  small enough that the label never visibly leaves its own hit area. */
const MAX_PULL = 4
/** How far the pointer may travel before the pull is at maximum, as a
 *  fraction of the element's half-size. Below 1 the edges saturate early,
 *  which feels responsive without making the centre feel dead. */
const SATURATION = 0.9

export function useMagnetic<T extends HTMLElement>(ref: RefObject<T | null>): void {
  useEffect(() => {
    const node = ref.current
    if (!node) return

    // Read once at mount rather than per event: neither query changes
    // mid-gesture, and reading `matchMedia` inside a pointermove handler is a
    // layout query per frame.
    const coarse = window.matchMedia('(pointer: coarse)')
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
    if (coarse.matches || reduced.matches) return
    if (document.documentElement.dataset.motion === 'off') return

    let frame = 0
    let pendingX = 0
    let pendingY = 0

    const apply = () => {
      frame = 0
      node.style.setProperty('--magnet-x', `${pendingX.toFixed(2)}px`)
      node.style.setProperty('--magnet-y', `${pendingY.toFixed(2)}px`)
    }

    const onMove = (event: PointerEvent) => {
      const rect = node.getBoundingClientRect()
      if (rect.width === 0 || rect.height === 0) return
      // -1..1 from the centre, then clamped by the saturation factor.
      const nx = ((event.clientX - rect.left) / rect.width - 0.5) * 2
      const ny = ((event.clientY - rect.top) / rect.height - 0.5) * 2
      pendingX = Math.max(-1, Math.min(1, nx / SATURATION)) * MAX_PULL
      pendingY = Math.max(-1, Math.min(1, ny / SATURATION)) * MAX_PULL

      // One write per frame. A pointermove can fire several times per frame
      // and each write invalidates style; coalescing keeps it at frame rate.
      if (frame === 0) frame = requestAnimationFrame(apply)
    }

    const onLeave = () => {
      if (frame !== 0) {
        cancelAnimationFrame(frame)
        frame = 0
      }
      // Clearing the properties hands the transform back to the stylesheet's
      // resting value, which is what makes the return ease rather than snap.
      node.style.removeProperty('--magnet-x')
      node.style.removeProperty('--magnet-y')
    }

    node.addEventListener('pointermove', onMove)
    node.addEventListener('pointerleave', onLeave)
    // A pointer that leaves the window never fires pointerleave on the node.
    window.addEventListener('blur', onLeave)

    return () => {
      if (frame !== 0) cancelAnimationFrame(frame)
      node.removeEventListener('pointermove', onMove)
      node.removeEventListener('pointerleave', onLeave)
      window.removeEventListener('blur', onLeave)
      node.style.removeProperty('--magnet-x')
      node.style.removeProperty('--magnet-y')
    }
  }, [ref])
}
