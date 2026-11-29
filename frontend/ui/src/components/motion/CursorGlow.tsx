/**
 * The cursor-following light.
 *
 * WHERE THIS COMES FROM
 * ---------------------
 * Craft's `Hero.tsx` → `MouseSpotlightInner`:
 *
 *     const rawX = useMotionValue(window.innerWidth / 2)
 *     const rawY = useMotionValue(window.innerHeight / 2)
 *     const x = useSpring(rawX, { damping: 25, stiffness: 80 })
 *     const y = useSpring(rawY, { damping: 25, stiffness: 80 })
 *     window.addEventListener("mousemove", e => { rawX.set(e.clientX); rawY.set(e.clientY) }, { passive: true })
 *     <motion.div className="fixed w-[700px] h-[700px] rounded-full"
 *       style={{ background: "radial-gradient(circle, rgba(139,92,246,0.10) 0%, rgba(109,40,217,0.05) 40%, transparent 70%)",
 *                left: x, top: y, translateX: "-50%", translateY: "-50%" }} />
 *
 * The technique is kept exactly: two motion values written by one passive
 * `mousemove`, each run through `useSpring` so the light eases toward the
 * pointer instead of teleporting, and a single fixed layer translated to the
 * result. Nothing here re-renders React on pointer move — the motion values
 * drive the transform directly, which is the whole reason the reference does
 * it this way.
 *
 * WHAT CHANGED, AND WHY
 * ---------------------
 * 1. **The colour is Kalima's, not violet.** Craft hardcodes
 *    `rgba(139,92,246,…)`. This product's primary is orange (`#e8501a`), and
 *    `motion.css` §12 already establishes the rule for the ported Craft
 *    surfaces: derive from `--color-primary` with `color-mix`, never a literal.
 *    A violet glow on an orange product is the "unrelated clone" failure the
 *    brief names. The gradient is built in CSS (`--cursor-glow-*`) so it
 *    follows the theme, and the contrast audit can still see what it is made
 *    of.
 *
 * 2. **It is scoped to the product surface, not the whole document.** Craft
 *    puts it in a landing hero. Here it sits inside `AppShell`, so it lights
 *    the dashboard, library, monitor and reader — every surface with the rail —
 *    and never the standalone landing or auth pages, which have their own
 *    fixed ink world. "Across the relevant application surfaces" is the brief's
 *    wording, and this is what that means concretely.
 *
 * 3. **It is `pointer-events: none` and `aria-hidden`, and it cannot overflow.**
 *    The layer is `position: fixed` with `inset: 0` and `overflow: hidden`, so
 *    the 700px disc is clipped by the viewport rather than by the document.
 *    A fixed element contributes nothing to scroll extent, so there is no
 *    horizontal or vertical overflow to introduce.
 *
 * 4. **Touch and reduced motion turn it off.** `(pointer: coarse)` means there
 *    is no hover to follow and a light that chases a finger fights the scroll;
 *    `prefers-reduced-motion` means a large moving surface is exactly what the
 *    reader asked not to have. The in-app "animations off" switch
 *    (`[data-motion='off']`) is honoured too, through the same
 *    `MutationObserver` pattern `MotionProvider` uses — the attribute is
 *    written on `<html>` by `useMotion`, so watching it is one observer rather
 *    than a context that pages outside the provider could not share.
 *
 * 5. **One listener, added once.** The `mousemove` handler is attached in an
 *    effect with `{ passive: true }` and removed on unmount. It writes two
 *    motion values and nothing else — no state, no re-render.
 */
import { useEffect, useState } from 'react'
import { motion, useMotionValue, useSpring } from 'motion/react'

function coarsePointer(): boolean {
  if (typeof window === 'undefined') return true
  return window.matchMedia('(pointer: coarse)').matches
}

function motionOff(): boolean {
  if (typeof document === 'undefined') return false
  return document.documentElement.dataset.motion === 'off'
}

export function CursorGlow() {
  const [enabled, setEnabled] = useState(() => !coarsePointer() && !motionOff())

  // The OS preference is a live query, not a mount-time read: a reader who
  // turns reduced motion on mid-session should stop seeing it without a reload.
  useEffect(() => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)')
    const coarse = window.matchMedia('(pointer: coarse)')

    const sync = () => setEnabled(!coarse.matches && !reduce.matches && !motionOff())
    sync()

    reduce.addEventListener('change', sync)
    coarse.addEventListener('change', sync)

    // The in-app switch writes `data-motion` on <html>; watching the attribute
    // keeps this in step with what the CSS is doing.
    const observer = new MutationObserver(sync)
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-motion'],
    })

    return () => {
      reduce.removeEventListener('change', sync)
      coarse.removeEventListener('change', sync)
      observer.disconnect()
    }
  }, [])

  // Centre of the viewport to start, so the light is already somewhere sensible
  // on the first pointer move rather than springing in from a corner.
  const rawX = useMotionValue(typeof window === 'undefined' ? 0 : window.innerWidth / 2)
  const rawY = useMotionValue(typeof window === 'undefined' ? 0 : window.innerHeight / 2)

  // Craft's numbers, kept: damping 25 / stiffness 80 is what makes the light
  // trail the pointer with weight instead of sticking to it.
  const x = useSpring(rawX, { damping: 25, stiffness: 80 })
  const y = useSpring(rawY, { damping: 25, stiffness: 80 })

  useEffect(() => {
    if (!enabled) return
    const onMove = (event: MouseEvent) => {
      rawX.set(event.clientX)
      rawY.set(event.clientY)
    }
    window.addEventListener('mousemove', onMove, { passive: true })
    return () => window.removeEventListener('mousemove', onMove)
  }, [enabled, rawX, rawY])

  if (!enabled) return null

  return (
    <div className="cursor-glow-layer" aria-hidden="true">
      <motion.div className="cursor-glow" style={{ left: x, top: y }} />
    </div>
  )
}
