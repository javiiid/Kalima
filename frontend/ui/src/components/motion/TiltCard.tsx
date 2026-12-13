/**
 * The 3D tilt card, the cursor spotlight, and the animated border beam.
 *
 * WHERE THESE COME FROM
 * ---------------------
 * All three are the Craft reference's `ExperimentalSection` techniques, ported
 * to this product's constraints:
 *
 *   * **Tilt** — CSS `perspective` plus two spring-driven rotations that follow
 *     the pointer, with the card easing flat on leave.
 *   * **Spotlight** — a radial gradient positioned at the pointer, so the
 *     surface catches light as the cursor crosses it.
 *   * **Border beam** — a conic gradient rotating around the border, masked to
 *     the 1px edge.
 *
 * WHAT CHANGED FROM THE REFERENCE
 * -------------------------------
 * 1. **The reference uses `useSpring` + `useTransform` and a
 *    `radial-gradient(... rawGlowX.get() ...)` string.** That last part is a
 *    bug in the original: `get()` is read once during render, so the gradient
 *    string never updates as the pointer moves — only the rotation does. Here
 *    the spotlight position is two `motionValue`s bound through `useMotionTemplate`,
 *    which is the supported way to get a live gradient.
 *
 * 2. **The reference's tilt is ±9deg (`(x - 0.5) * 18`).** Past ~8deg text
 *    shears and a card with real content reads as a novelty — the same note
 *    `useCardTilt` already records for the auth card. This is ±5deg.
 *
 * 3. **The reference's idle "breathing" loop (`y: [0, -4, 0]`, 3s, infinite)
 *    is not ported.** `DESIGN_SYSTEM.md` §10.1 removes motion that exists only
 *    to decorate, and a grid of six cards all bobbing on their own phase is
 *    exactly that. The card is still alive on hover, which is when it matters.
 *
 * 4. **The glow is `--color-primary`, not violet.** Craft's `rgba(139,92,246)`
 *    is its brand; Kalima's is periwinkle. The colour comes from the token, so it
 *    follows the theme and the contrast audit can see it.
 *
 * WHEN IT DOES NOTHING
 * --------------------
 * Touch (`pointer: coarse`) and reduced motion: the card renders flat and the
 * spotlight stays centred. The `useReducedMotion` hook covers the second; the
 * first is a media query read once at mount, because a tilt that follows a
 * finger fights the scroll.
 */
import { useCallback, useRef, type ReactNode } from 'react'
import {
  motion,
  useMotionTemplate,
  useMotionValue,
  useReducedMotion,
  useSpring,
} from 'motion/react'
import { ease, duration } from '@/lib/motion.ts'

const MAX_TILT = 5

function isCoarsePointer(): boolean {
  if (typeof window === 'undefined') return true
  return window.matchMedia('(pointer: coarse)').matches
}

interface TiltCardProps {
  children: ReactNode
  className?: string
  /** Adds the cursor-tracking radial highlight. */
  spotlight?: boolean
  /** Adds the rotating conic border. */
  beam?: boolean
  /** Depth of the content layer, in px. 0 disables the 3D lift. */
  depth?: number
}

export function TiltCard({
  children,
  className,
  spotlight = true,
  beam = false,
  depth = 12,
}: TiltCardProps) {
  const ref = useRef<HTMLDivElement>(null)
  const still = useReducedMotion()
  const flat = still || isCoarsePointer()

  const rotateX = useSpring(0, { stiffness: 220, damping: 22, mass: 0.6 })
  const rotateY = useSpring(0, { stiffness: 220, damping: 22, mass: 0.6 })

  // Percentages, so the gradient is resolution-independent.
  const glowX = useMotionValue(50)
  const glowY = useMotionValue(50)
  const glow = useMotionTemplate`radial-gradient(circle at ${glowX}% ${glowY}%, var(--tilt-spotlight) 0%, transparent 60%)`

  const onMove = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (flat) return
      const el = ref.current
      if (!el) return
      const rect = el.getBoundingClientRect()
      if (rect.width === 0 || rect.height === 0) return
      const x = (event.clientX - rect.left) / rect.width
      const y = (event.clientY - rect.top) / rect.height
      rotateY.set((x - 0.5) * MAX_TILT * 2)
      rotateX.set(-(y - 0.5) * MAX_TILT * 2)
      glowX.set(x * 100)
      glowY.set(y * 100)
    },
    [flat, rotateX, rotateY, glowX, glowY],
  )

  const onLeave = useCallback(() => {
    rotateX.set(0)
    rotateY.set(0)
    glowX.set(50)
    glowY.set(50)
  }, [rotateX, rotateY, glowX, glowY])

  return (
    <motion.div
      ref={ref}
      className={className}
      onPointerMove={onMove}
      onPointerLeave={onLeave}
      {...(flat ? {} : { style: { perspective: 900, transformStyle: 'preserve-3d' as const } })}
      {...(flat ? {} : { whileHover: { y: -2 } })}
      transition={{ duration: duration.fast, ease: ease.out }}
      data-tilt={flat ? 'off' : 'on'}
    >
      <motion.div
        className="tilt-inner"
        {...(flat
          ? {}
          : { style: { rotateX, rotateY, transformStyle: 'preserve-3d' as const } })}
      >
        {beam ? <BorderBeam /> : null}
        {spotlight ? (
          <motion.span
            className="tilt-spotlight"
            aria-hidden="true"
            style={{ background: glow, opacity: flat ? 0 : 1 }}
          />
        ) : null}
        <div
          className="tilt-content"
          style={flat || depth === 0 ? undefined : { transform: `translateZ(${depth}px)` }}
        >
          {children}
        </div>
      </motion.div>
    </motion.div>
  )
}

/**
 * A conic gradient rotating around a 1px border.
 *
 * The mask is what makes it a border rather than a spinning disc: the gradient
 * is painted across the whole box, then everything except the outer 1px ring is
 * masked away. `padding-box`/`border-box` in the composite mask is the
 * standard trick and it needs no extra element.
 *
 * It is `aria-hidden` and purely decorative, and it is `animation`-driven so
 * the blanket reduced-motion rule in `tokens.css` stops it with no branch here.
 */
export function BorderBeam({ duration: seconds = 6 }: { duration?: number }) {
  return (
    <span
      className="tilt-beam"
      aria-hidden="true"
      style={{ animationDuration: `${seconds}s` }}
    />
  )
}

/**
 * A spotlight that follows the pointer across a *surface*, without tilt.
 *
 * Separate from `TiltCard` because they answer different questions: the tilt
 * says "this is an object", the spotlight says "this is a surface catching
 * light". A large panel wants the second and would look absurd with the first.
 */
export function Spotlight({
  children,
  className,
}: {
  children: ReactNode
  className?: string
}) {
  const ref = useRef<HTMLDivElement>(null)
  const still = useReducedMotion()
  const x = useMotionValue(50)
  const y = useMotionValue(50)
  const background = useMotionTemplate`radial-gradient(600px circle at ${x}% ${y}%, var(--tilt-spotlight) 0%, transparent 45%)`

  const onMove = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (still || isCoarsePointer()) return
      const el = ref.current
      if (!el) return
      const rect = el.getBoundingClientRect()
      if (rect.width === 0 || rect.height === 0) return
      x.set(((event.clientX - rect.left) / rect.width) * 100)
      y.set(((event.clientY - rect.top) / rect.height) * 100)
    },
    [still, x, y],
  )

  return (
    <div ref={ref} className={className} onPointerMove={onMove}>
      <motion.span className="spotlight-layer" aria-hidden="true" style={{ background }} />
      {children}
    </div>
  )
}
