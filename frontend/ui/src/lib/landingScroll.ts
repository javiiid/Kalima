/**
 * Landing section scrolling — the "click a nav link, land on the section" move.
 *
 * WHY THIS IS A MODULE AND NOT THREE LINES IN THE COMPONENT
 * --------------------------------------------------------
 * Three things go wrong with a bare `scrollIntoView()` on this page, and each
 * one is a decision worth testing:
 *
 *   1. **The sticky nav covers the heading.** `.k-nav` is `position: sticky;
 *      top: 0` at a 72px minimum height. The clearance is owned once, by
 *      `html { scroll-padding-top: 80px }` in `tokens.css` — the same rule that
 *      keeps a sticky header off a focused element for WCAG 2.2. Because
 *      `scrollIntoView({ block: 'start' })` honours `scroll-padding` on the
 *      scroll container, the heading lands below the bar without this module
 *      computing an offset at all.
 *
 *      It must not compute one. `scroll-padding-top` (container) and
 *      `scroll-margin-top` (target) are *additive*: an 84px margin on the
 *      section on top of the 80px padding put the heading 91px below the bar
 *      on the real page. One owner for the bar's height.
 *
 *   2. **`scrollIntoView` cannot be told to respect the user's motion
 *      preference.** `behavior: 'smooth'` is unconditional, so the value is
 *      chosen here from the same media query the CSS answers to.
 *
 *   3. **Focus has to move too.** A pointer user sees the scroll; a keyboard
 *      or screen-reader user does not. Moving focus to the section (with
 *      `preventScroll`, because the scroll is already handled) is what makes
 *      the jump announce itself.
 *
 * Craft's `Nav.tsx` does the simple version — `href="#features"` plus
 * `html { scroll-behavior: smooth }` — and that is the right shape. This is the
 * same interaction with the focus step added, because this page's nav is sticky
 * and a plain anchor jump would leave the heading under it.
 */

/** Whether the reader has asked for less motion. Read per call, not cached:
 *  the OS setting can change while the page is open. */
export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** The scroll behaviour to ask for, from the reader's preference. */
export function scrollBehavior(): ScrollBehavior {
  return prefersReducedMotion() ? 'auto' : 'smooth'
}

/**
 * Scroll to a landing section and move focus there.
 *
 * Returns `false` when the id names nothing on the page, so the caller can fall
 * back to the browser's own anchor behaviour instead of swallowing the click.
 *
 * The URL hash is updated with `history.pushState`, which writes the fragment
 * *without* triggering a second, instant jump — `location.hash = id` would
 * scroll natively and fight the smooth scroll already in flight. `replaceState`
 * is used when the hash is already this section, so clicking the same link
 * twice does not stack history entries.
 */
export function scrollToSection(id: string): boolean {
  if (typeof document === 'undefined') return false
  const target = document.getElementById(id)
  if (!target) return false

  // `block: 'start'` + the global `scroll-padding-top` is what clears the
  // sticky bar. No offset is computed here — see the note at the top.
  target.scrollIntoView({ behavior: scrollBehavior(), block: 'start' })

  // Focus for the keyboard/screen-reader path. `preventScroll` so this does not
  // cancel the smooth scroll that was just started.
  if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1')
  target.focus({ preventScroll: true })

  const hash = `#${id}`
  if (window.location.hash === hash) {
    window.history.replaceState(null, '', hash)
  } else {
    window.history.pushState(null, '', hash)
  }
  return true
}
