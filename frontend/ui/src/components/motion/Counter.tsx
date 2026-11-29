/**
 * A number that arrives, driven by the library instead of a hand-rolled spring.
 *
 * WHY THERE ARE TWO OF THESE
 * --------------------------
 * `useCountUp` already exists and is tested (`lib/countup.ts` pins the
 * integrator's stability, convergence and no-overshoot). It is not being
 * replaced: it is the right tool for a figure that must be exact on every
 * frame and whose math has to be reachable by `node --test`.
 *
 * This is the *display* variant for figures where the destination is the only
 * contract and the journey is decoration — a dashboard total, a landing-page
 * statistic. It uses the library's spring so it shares the app's motion
 * vocabulary, and it formats through `Intl` so a Persian reader gets Persian
 * digits rather than Latin ones.
 *
 * Both honour reduced motion by placing the value at its target immediately, so
 * neither can leave a wrong number on screen.
 */
import { useEffect, useRef } from 'react'
import { animate, motion, useInView, useMotionValue, useReducedMotion, useTransform } from 'motion/react'
import { ease } from '@/lib/motion.ts'

interface CounterProps {
  value: number
  /** Formats the in-flight value. Default: locale-grouped integer. */
  format?: (n: number) => string
  className?: string
  /** Only start when scrolled into view. Default true. */
  onView?: boolean
  duration?: number
  /** Rendered before/after the number, e.g. a unit or a percent sign. */
  prefix?: string
  suffix?: string
}

export function Counter({
  value,
  format,
  className,
  onView = true,
  duration = 0.9,
  prefix,
  suffix,
}: CounterProps) {
  const ref = useRef<HTMLSpanElement>(null)
  const inView = useInView(ref, { once: true, amount: 0.4 })
  const still = useReducedMotion()

  const count = useMotionValue(still ? value : 0)
  const text = useTransform(count, (latest) =>
    format ? format(latest) : Math.round(latest).toLocaleString(),
  )

  useEffect(() => {
    if (still) {
      count.set(value)
      return
    }
    if (onView && !inView) return
    const controls = animate(count, value, { duration, ease: ease.out })
    return () => controls.stop()
  }, [value, inView, onView, still, duration, count])

  return (
    <span ref={ref} className={className}>
      {prefix}
      {/* The accessible value is the final number, not the in-flight one: a
          screen reader must not announce a count-up as a series of updates. */}
      <motion.span aria-hidden="true">{text}</motion.span>
      <span className="sr-only">{format ? format(value) : Math.round(value).toLocaleString()}</span>
      {suffix}
    </span>
  )
}
