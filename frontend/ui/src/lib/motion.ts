/**
 * The application's motion vocabulary — Craft's architecture, Kalima's numbers.
 *
 * WHERE THIS COMES FROM
 * ---------------------
 * This is a port of the `motion.ts` central configuration from the Craft
 * reference (MIT). The *structure* is the reference's: one `ease` table, one
 * `duration` table, a `transitions` map, entrance variants, stagger containers,
 * interactive variants, presence variants, scroll reveal and the error shake.
 * That structure is the point — it is what stops the product having eleven
 * different ideas about how a card should arrive.
 *
 * WHAT CHANGED, AND WHY
 * ---------------------
 * 1. **The curves are Kalima's, not Craft's.** The reference's `spring` curve
 *    is `[0.16, 1, 0.3, 1]`; this project's default is
 *    `cubic-bezier(0.22, 1, 0.36, 1)` (`--ease-out` in `tokens.css`), and
 *    `DESIGN_SYSTEM.md` §10.3 names it as the curve for ~90% of everything.
 *    Using two different "default" curves would mean a JS-driven entrance and a
 *    CSS-driven hover settle differently, which reads as sloppy rather than
 *    subtle. The same numbers are repeated here as cubic-bezier tuples so the
 *    two layers cannot drift.
 *
 * 2. **The durations are Kalima's.** The reference's `normal` is 0.4s. That is
 *    slower than this product's own table (§10.3: dropdown 180–240ms, dialog
 *    200–280ms). A 400ms dialog is the "sluggish" case that table warns about,
 *    so `base` is 0.2s and the reference's slower values survive as `slow` /
 *    `slower` for the places that genuinely want weight.
 *
 * 3. **`hoverGlow` is brand-mapped.** The reference hardcodes
 *    `rgba(139, 92, 246, 0.3)` — Craft's violet. Kalima's primary is periwinkle
 *    (`#a8b9f5`), so the glow is built from `--color-primary` at runtime in
 *    `motion.css` instead. A borrowed glow on a product with its own accent is
 *    the exact failure mode §7 of the brief names.
 *
 * 4. **Reduced motion is honoured in one place.** `useReducedMotion` from
 *    `motion/react` is the source of truth, and `MotionConfig` at the app root
 *    sets `reducedMotion="user"`. Every variant here is then automatically
 *    collapsed by the library. The app's own "animations off" switch
 *    (`[data-motion='off']`) is handled by `MotionProvider` in
 *    `components/motion/MotionProvider.tsx`, which forces the same collapse.
 *
 * WHY A LIBRARY AT ALL
 * --------------------
 * `DESIGN_SYSTEM.md` §10.2 says "there is no animation library" and asks for a
 * proposal before adding one. That proposal has since been made and accepted:
 * `motion@14` is already a dependency and `Sidebar001` already imports it. This
 * file is the central configuration that proposal was missing — without it the
 * library gets used ad hoc, which is the outcome §10.8 exists to prevent.
 */
import type { Transition, Variants } from 'motion/react'

// ─── Curves ──────────────────────────────────────────────────────────────────
// Mirrored from `tokens.css` `@theme`. Keep the two in step: a JS entrance and
// a CSS hover that use different curves are visible as a hitch at the seam.
export const ease = {
  /** `--ease-out`. The default: decisive, settles. 90% of everything. */
  out: [0.22, 1, 0.36, 1] as const,
  /** `--ease-in-out`. A thing that moves and comes back. */
  inOut: [0.65, 0, 0.35, 1] as const,
  /** `--ease-spring`. One element arriving with weight. Use sparingly. */
  spring: [0.34, 1.56, 0.64, 1] as const,
  /** `--motion-spring` in `motion.css`: the softer overshoot for surfaces. */
  soft: [0.34, 1.4, 0.64, 1] as const,
  linear: 'linear' as const,
} as const

// ─── Durations (seconds — the library's unit) ────────────────────────────────
export const duration = {
  /** 100ms — button press feedback. */
  instant: 0.1,
  /** 150ms — hover, colour, border. */
  fast: 0.15,
  /** 200ms — dropdown, tooltip, tab indicator. */
  base: 0.2,
  /** 260ms — dialog, page transition. */
  slow: 0.26,
  /** 400ms — panel expand, complex layout. */
  slower: 0.4,
  /** 600ms — delivery cover resolve. */
  reveal: 0.6,
  /** 800ms — translation stage transition. */
  cinematic: 0.8,
  /** 1100ms — delivery reveal. */
  celebration: 1.1,
} as const

// ─── Base transitions ────────────────────────────────────────────────────────
export const transitions = {
  /** The default. Use this unless there is a reason not to. */
  base: { duration: duration.base, ease: ease.out },
  fast: { duration: duration.fast, ease: ease.out },
  slow: { duration: duration.slow, ease: ease.out },
  /** A single element arriving with weight. */
  spring: { duration: duration.slower, ease: ease.spring },
  soft: { duration: duration.slow, ease: ease.soft },
  /** Height/auto transitions: no overshoot, or the content clips. */
  size: { duration: duration.slow, ease: ease.out },
} as const satisfies Record<string, Transition>

// ─── Entrance variants ───────────────────────────────────────────────────────
// Distances are small on purpose. Past ~20px a list entrance reads as the page
// sliding rather than the content arriving (the same note as `motion.css`).

export const fadeUp: Variants = {
  hidden: { opacity: 0, y: 14 },
  visible: { opacity: 1, y: 0, transition: transitions.base },
}

export const fadeDown: Variants = {
  hidden: { opacity: 0, y: -14 },
  visible: { opacity: 1, y: 0, transition: transitions.base },
}

export const fadeIn: Variants = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: transitions.base },
}

export const fadeBlur: Variants = {
  hidden: { opacity: 0, filter: 'blur(6px)', y: 10 },
  visible: { opacity: 1, filter: 'blur(0px)', y: 0, transition: transitions.slow },
}

export const scaleIn: Variants = {
  hidden: { opacity: 0, scale: 0.96 },
  visible: { opacity: 1, scale: 1, transition: transitions.soft },
}

export const scaleInBounce: Variants = {
  hidden: { opacity: 0, scale: 0.9 },
  visible: { opacity: 1, scale: 1, transition: transitions.spring },
}

export const slideInStart: Variants = {
  hidden: { opacity: 0, x: -20 },
  visible: { opacity: 1, x: 0, transition: transitions.base },
}

export const slideInEnd: Variants = {
  hidden: { opacity: 0, x: 20 },
  visible: { opacity: 1, x: 0, transition: transitions.base },
}

// ─── Stagger containers ──────────────────────────────────────────────────────
// 45ms matches `--motion-stagger` in `motion.css`: under the ~80ms threshold
// where a sequence stops reading as one gesture and starts reading as a queue.

export const staggerContainer: Variants = {
  hidden: {},
  visible: { transition: { staggerChildren: 0.045, delayChildren: 0 } },
}

export const staggerContainerFast: Variants = {
  hidden: {},
  visible: { transition: { staggerChildren: 0.03, delayChildren: 0 } },
}

export const staggerContainerSlow: Variants = {
  hidden: {},
  visible: { transition: { staggerChildren: 0.08, delayChildren: 0.05 } },
}

/** Compose with any entrance variant: `staggerItem` is the workhorse. */
export const staggerItem: Variants = fadeUp

// ─── Interactive variants ────────────────────────────────────────────────────
// Restrained: the reference's `hoverLift` is -4px; this product's own rule
// (`motion.css`) is -1px for a card and 1.015 for a scale. A 4px lift on every
// card in a 40-row library is a page that wobbles.

export const hoverLift = { y: -2, transition: transitions.fast }
export const hoverScale = { scale: 1.015, transition: transitions.fast }
export const tapScale = { scale: 0.975, transition: { duration: duration.instant, ease: ease.out } }

// ─── Presence variants (AnimatePresence) ─────────────────────────────────────

export const presenceFade: Variants = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: transitions.fast },
  exit: { opacity: 0, transition: transitions.fast },
}

export const presenceScale: Variants = {
  hidden: { opacity: 0, scale: 0.96 },
  visible: { opacity: 1, scale: 1, transition: transitions.soft },
  exit: { opacity: 0, scale: 0.97, transition: transitions.fast },
}

/** A surface opening downward: dropdowns, popovers, menus. */
export const presenceSlideDown: Variants = {
  hidden: { opacity: 0, y: -6, scale: 0.97 },
  visible: { opacity: 1, y: 0, scale: 1, transition: transitions.soft },
  exit: { opacity: 0, y: -4, scale: 0.98, transition: transitions.fast },
}

/** A surface opening upward: the rail footer's popovers. */
export const presenceSlideUp: Variants = {
  hidden: { opacity: 0, y: 6, scale: 0.97 },
  visible: { opacity: 1, y: 0, scale: 1, transition: transitions.soft },
  exit: { opacity: 0, y: 4, scale: 0.98, transition: transitions.fast },
}

/** Toasts: arrive from the inline-end edge, leave the same way. */
export const presenceToast: Variants = {
  hidden: { opacity: 0, y: 12, scale: 0.97 },
  visible: { opacity: 1, y: 0, scale: 1, transition: transitions.soft },
  exit: { opacity: 0, y: 8, scale: 0.98, transition: transitions.fast },
}

// ─── Scroll reveal ───────────────────────────────────────────────────────────

export const sectionReveal: Variants = {
  hidden: { opacity: 0, y: 22 },
  visible: { opacity: 1, y: 0, transition: { duration: duration.slower, ease: ease.out } },
}

// ─── Choreography ────────────────────────────────────────────────────────────

export const heroContainer: Variants = {
  hidden: {},
  visible: { transition: { staggerChildren: 0.07, delayChildren: 0.05 } },
}

export const heroItem: Variants = {
  hidden: { opacity: 0, y: 18 },
  visible: { opacity: 1, y: 0, transition: { duration: duration.slower, ease: ease.out } },
}

// ─── Error shake ─────────────────────────────────────────────────────────────
// The reference's array-keyframe shake, kept because it is the one motion in
// the set that carries meaning rather than delight: a rejected action.

export const shake: Variants = {
  hidden: { x: 0 },
  visible: {
    x: [0, -6, 6, -4, 4, -2, 0],
    transition: { duration: 0.4, ease: 'easeInOut' },
  },
}

// ─── Shared layout ───────────────────────────────────────────────────────────
// The `layoutId` transition used by the active tab indicator, the segmented
// control's thumb and the rail's active bar. One constant so all three travel
// at the same speed — a tab that slides at a different rate to a segment is the
// kind of inconsistency nobody can name but everybody feels.

export const layoutSpring: Transition = {
  type: 'spring',
  stiffness: 420,
  damping: 38,
  mass: 0.9,
}
