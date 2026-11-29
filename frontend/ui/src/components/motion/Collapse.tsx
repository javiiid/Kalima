/**
 * A height-animated collapsible that can also *exit*.
 *
 * WHY NOT `.collapsible`
 * ----------------------
 * `tokens.css` already has a `.collapsible` that animates `grid-template-rows`
 * from `0fr` to `1fr`, and it is the right tool for a disclosure that is always
 * in the tree and merely open or closed. It has one gap: when the whole block
 * is conditionally rendered (`{open && <Panel/>}`) there is nothing to animate
 * out, so the panel vanishes.
 *
 * This component covers that case: the content mounts and unmounts, and both
 * directions animate. It uses `height: auto` via the library's measured
 * animation rather than `grid-template-rows`, because the content is not in the
 * DOM when the exit starts and a grid track cannot measure something absent.
 *
 * WHICH TO USE
 * ------------
 *   * Always rendered, just open/closed  -> `.collapsible` (no JS, no observer)
 *   * Conditionally rendered             -> this component
 *
 * Both honour reduced motion: the library collapses the height animation, and
 * the content appears or disappears immediately.
 */
import { AnimatePresence, motion } from 'motion/react'
import type { ReactNode } from 'react'
import { ease, duration } from '@/lib/motion.ts'

interface CollapseProps {
  open: boolean
  children: ReactNode
  /** Applied to the animating wrapper, not the inner content. */
  className?: string
  /** Applied to the inner content div. */
  innerClassName?: string
}

export function Collapse({ open, children, className, innerClassName }: CollapseProps) {
  return (
    <AnimatePresence initial={false}>
      {open ? (
        <motion.div
          key="collapse"
          className={className}
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: 'auto', opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          transition={{
            height: { duration: duration.slow, ease: ease.out },
            /* Opacity finishes first on the way in and starts first on the way
               out, so the content is never a half-transparent smear at the
               bottom edge of a collapsing box. */
            opacity: { duration: duration.fast, ease: ease.out },
          }}
          style={{ overflow: 'hidden' }}
        >
          <div className={innerClassName}>{children}</div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  )
}
