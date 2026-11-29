/**
 * Scroll-triggered reveal, and the stagger container that goes with it.
 *
 * WHY THIS REPLACES `IntersectionObserver` + A CLASS
 * --------------------------------------------------
 * The landing page already has `useReveal`, which toggles a class and lets CSS
 * play `k-rise`. That works, but it has two limits this component fixes:
 *
 *   * The class approach cannot stagger *children* without a CSS rule per
 *     index (`:nth-child(1..8)`), so a nine-item grid either stops staggering
 *     or needs a ninth rule.
 *   * It cannot animate on exit, and it cannot hand a child its own delay
 *     without the child knowing its index.
 *
 * `whileInView` from the library does the same job with the observer built in,
 * and `staggerChildren` on the parent gives every child its delay for free.
 *
 * THE ACCESSIBILITY CONTRACT
 * --------------------------
 * `once: true` — a section that re-animates every time it scrolls back into
 * view is a section that flickers while you read it. The reveal is an arrival,
 * not a state.
 *
 * The content is in the DOM from the first paint. `hidden` is an opacity and a
 * translate, never `display: none`, so a screen reader, a find-in-page and a
 * search engine all see the text whether or not it has animated yet. Under
 * reduced motion `MotionConfig` collapses the transform and the opacity lands
 * immediately, so the content is simply there.
 */
import { motion, useReducedMotion } from 'motion/react'
import type { ReactNode } from 'react'
import { fadeUp, staggerContainer, sectionReveal } from '@/lib/motion.ts'

interface RevealProps {
  children: ReactNode
  className?: string
  /** Fraction of the element that must be visible. Default: a little. */
  amount?: number
  /** Margin around the viewport, so the reveal starts just before the edge. */
  margin?: string
  /** Delay in seconds, for a hand-tuned sequence. */
  delay?: number
  as?: 'div' | 'section' | 'li' | 'article' | 'header' | 'footer'
}

/**
 * One element that fades and rises as it enters the viewport.
 *
 * Use for a section header, a single card, a call to action. For a *list*, use
 * `RevealGroup` so the children stagger instead of arriving together.
 */
export function Reveal({
  children,
  className,
  amount = 0.15,
  margin = '0px 0px -60px 0px',
  delay = 0,
  as = 'div',
}: RevealProps) {
  const still = useReducedMotion()
  const Component = motion[as]

  return (
    <Component
      className={className}
      initial="hidden"
      whileInView="visible"
      viewport={{ once: true, amount, margin }}
      variants={sectionReveal}
      {...(delay ? { transition: { delay } } : {})}
      /* Reduced motion: skip the observer entirely and render visible, so
         there is no window where the content is at opacity 0 waiting for a
         scroll event that may never come. */
      {...(still ? { initial: 'visible', animate: 'visible' } : {})}
    >
      {children}
    </Component>
  )
}

/**
 * A container whose direct children stagger in.
 *
 * Every child must be a `motion.*` element carrying `variants={staggerItem}` —
 * `RevealItem` does that. The container itself does not animate; it only
 * schedules its children, which is why it is safe to wrap a grid in it.
 */
export function RevealGroup({
  children,
  className,
  amount = 0.1,
  margin = '0px 0px -60px 0px',
  fast = false,
  as = 'div',
}: Omit<RevealProps, 'delay'> & { fast?: boolean }) {
  const still = useReducedMotion()
  const Component = motion[as]

  return (
    <Component
      className={className}
      initial="hidden"
      whileInView="visible"
      viewport={{ once: true, amount, margin }}
      variants={fast ? { hidden: {}, visible: { transition: { staggerChildren: 0.03 } } } : staggerContainer}
      {...(still ? { initial: 'visible', animate: 'visible' } : {})}
    >
      {children}
    </Component>
  )
}

/** A child of `RevealGroup`. Carries the item variant; adds nothing else. */
export function RevealItem({
  children,
  className,
  as = 'div',
}: {
  children: ReactNode
  className?: string
  as?: 'div' | 'li' | 'article'
}) {
  const Component = motion[as]
  return (
    <Component className={className} variants={fadeUp}>
      {children}
    </Component>
  )
}
