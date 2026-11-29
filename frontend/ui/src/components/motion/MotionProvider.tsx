/**
 * The app-wide motion configuration.
 *
 * WHY IT EXISTS
 * -------------
 * `motion/react` ships `MotionConfig`, which is the single place to say "honour
 * the user's reduced-motion preference" and "these are the default transition
 * settings". Without it, every component has to remember both, and the ones
 * that forget are the ones a vestibular-sensitive reader hits first.
 *
 * THE TWO SWITCHES
 * ----------------
 * This product already has two independent ways to ask for stillness, and both
 * predate the library:
 *
 *   1. `prefers-reduced-motion: reduce` — the OS setting. `reducedMotion="user"`
 *      makes the library collapse transform and layout animations for it.
 *   2. `[data-motion='off']` on `<html>` — the in-app "animations off"
 *      preference written by `useMotion`. CSS honours it in `ui.css`; this
 *      provider is what makes the JS-driven motion honour it too, so a reader
 *      who turned animation off in Settings does not get a spring-animated
 *      dialog on top of a static page.
 *
 * The second is read through a `MutationObserver` rather than a context,
 * because `useMotion` writes the attribute directly on `<html>` and is used by
 * pages that do not sit under this provider's tree in a way that would let them
 * share state. Watching the attribute is one observer for the whole app and it
 * cannot get out of step with what the CSS is doing.
 */
import { useEffect, useState, type ReactNode } from 'react'
import { MotionConfig } from 'motion/react'
import { transitions } from '@/lib/motion.ts'

function motionOff(): boolean {
  if (typeof document === 'undefined') return false
  return document.documentElement.dataset.motion === 'off'
}

export function MotionProvider({ children }: { children: ReactNode }) {
  const [off, setOff] = useState(motionOff)

  useEffect(() => {
    const root = document.documentElement
    const observer = new MutationObserver(() => setOff(motionOff()))
    observer.observe(root, { attributes: true, attributeFilter: ['data-motion'] })
    // The attribute may have been written between first render and this effect.
    setOff(motionOff())
    return () => observer.disconnect()
  }, [])

  return (
    <MotionConfig
      /* `user` = follow `prefers-reduced-motion`. `always` = collapse
         everything, which is what the in-app switch asks for. */
      reducedMotion={off ? 'always' : 'user'}
      transition={transitions.base}
    >
      {children}
    </MotionConfig>
  )
}
