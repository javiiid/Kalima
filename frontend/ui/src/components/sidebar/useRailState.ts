/**
 * The rail's width state — the stateful half.
 *
 * Ported from RIVA's `SidebarContext`. The pure derivation lives in
 * `railState.ts` so it can be tested without a DOM; this file only adds the
 * React state and the pointer handlers.
 *
 * ## The two states, and why they are separate
 *
 * `collapsed` is the rail's resting state; `hovered` is the pointer's temporary
 * claim. The rail renders `collapsed && !hovered`, so:
 *
 *   - at rest + pointer out → collapsed
 *   - at rest + pointer in  → expanded (temporary)
 *
 * The rail now always rests collapsed, because the manual toggle is gone: there
 * is no second state for a button to switch to. `hovered` is therefore the only
 * thing that ever changes, and the derivation still goes through `collapsed`
 * because that is what makes the hover a *claim about* a resting state rather
 * than the state itself — the shape RIVA has, and the shape that keeps a
 * resting-expanded rail expressible later.
 *
 * ## Why the pointer handlers are on the rail, not on each row
 *
 * A pointer moving from one nav row to the next fires `mouseleave` on the first
 * row before `mouseenter` on the second. If the expand state were driven by the
 * rows, that gap would collapse the rail mid-travel — the flicker the brief
 * calls out. Putting both handlers on the rail's own box means the pointer
 * never leaves it while it is inside, so the state is stable across children.
 */
import { useCallback, useEffect, useState, type FocusEvent } from 'react'
import { useReducedMotion, useSpring, useTransform, type MotionValue } from 'motion/react'
import { RAIL_INSET, isRailCollapsed, railWidth } from './railState.ts'

/**
 * RIVA's `SPRING_SOFT`, verbatim (`lib/motion/tokens.ts` in the reference:
 * `{ type: 'spring', stiffness: 300, damping: 26 }`).
 *
 * This is the whole character of the interaction. A duration curve would ease
 * into the target and stop; this settles into it with a little weight, which is
 * what makes the rail feel like a physical drawer rather than a CSS transition.
 */
const RAIL_SPRING = { type: 'spring', stiffness: 300, damping: 26 } as const

export interface RailState {
  /** The rail's resting state. Always collapsed — hover is the only interaction. */
  collapsed: boolean
  /** Whether the pointer is currently over the rail. Never persisted. */
  hovered: boolean
  /**
   * The rail's expanded state, in the form the panel wants.
   *
   * The glass panel takes `expanded` rather than deriving it, so it stays a
   * dumb presentational component and remains testable.
   *
   * This is `!visuallyCollapsed`, NOT `hovered`. They were the same value while
   * the rail could only rest collapsed; now that the panel's own button can pin
   * it open, `hovered` alone reports a pinned-open rail as collapsed — the
   * panel rendered its 68px layout inside a 240px aside, and the footer's
   * account row kept its expanded text and overflowed the rail.
   */
  expanded: boolean
  /** `collapsed && !hovered` — what the rail is actually showing. */
  visuallyCollapsed: boolean
  /** The width the rail is animating to, in px. */
  width: number
  /**
   * The width the rail is animating *through*, frame by frame.
   *
   * This is the single source both halves of the shell read: the rail binds it
   * to its own `width`, and `AppShell` subscribes to it to publish
   * `--rail-width` for the content offset. One spring, one number — which is
   * the only way the content can stay welded to the rail's edge while it moves.
   * The earlier arrangement animated the rail with this spring and the content
   * with a separate 260ms CSS ease, so the two curves diverged mid-flight and
   * the content visibly detached from the rail before catching up.
   */
  widthMotion: MotionValue<number>
  /**
   * The rail's full footprint — panel width plus its inline inset — animating
   * through the same spring. This is what the content column clears; the panel
   * is 8px narrower than the space it occupies.
   */
  footprintMotion: MotionValue<number>
  /** Pointer entered the rail. */
  onPointerEnter: () => void
  /** Pointer left the rail. */
  onPointerLeave: () => void
  onFocusCapture: () => void
  onBlurCapture: (event: FocusEvent<HTMLElement>) => void
}

export function useRailState(): RailState {
  /* The resting state, and it is a constant again. Hover is the only
     interaction: the panel's collapse button was removed by the refinements
     brief, which also says not to introduce another way to toggle. Keeping a
     `useState` here would be state nothing can write. */
  const collapsed = true
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)

  const active = hovered || focused
  const target = railWidth(collapsed, active)
  const widthMotion = useSpring(target, RAIL_SPRING)
  /* The footprint is derived from the same spring, not a second one: a second
     spring would settle on a different curve and the content would drift off
     the rail's edge mid-flight. */
  const footprintMotion = useTransform(widthMotion, (value) => value + RAIL_INSET)

  /* Reduced motion: the width still changes, it just arrives at once. A spring
     is not covered by `MotionConfig`'s `reducedMotion` (that collapses the
     `animate` prop of motion components, not a `useSpring` value), so the
     preference has to be honoured here or a vestibular-sensitive reader gets
     the one animation in the shell that ignores their setting.

     Both switches count, exactly as they do in `useAnimatedHeight` and
     `MotionProvider`: the OS preference, and the in-app "animations off" switch
     that writes `data-motion='off'` on `<html>`. `useReducedMotion` only reads
     the first, so the attribute is watched here too. */
  const still = useReducedMotion()
  const [motionOff, setMotionOff] = useState(
    () => typeof document !== 'undefined' && document.documentElement.dataset.motion === 'off',
  )

  useEffect(() => {
    const root = document.documentElement
    const observer = new MutationObserver(() => setMotionOff(root.dataset.motion === 'off'))
    observer.observe(root, { attributes: true, attributeFilter: ['data-motion'] })
    return () => observer.disconnect()
  }, [])

  const instant = still || motionOff
  useEffect(() => {
    if (instant) widthMotion.jump(target)
    else widthMotion.set(target)
  }, [target, instant, widthMotion])

  /* The rail is desktop-only (`hidden` below `lg`), so a hover state left set
     by a pointer that then resized the window would keep the rail expanded at a
     width where it is not rendered. Clearing it on resize is cheap and removes
     the whole class of "stuck expanded" reports. Unconditional: `setHovered`
     with the value it already holds is a no-op in React, so there is no need to
     read the current state through a ref to decide. */
  useEffect(() => {
    const onResize = () => setHovered(false)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  const onPointerEnter = useCallback(() => setHovered(true), [])
  const onPointerLeave = useCallback(() => setHovered(false), [])
  const onFocusCapture = useCallback(() => setFocused(true), [])
  const onBlurCapture = useCallback((event: FocusEvent<HTMLElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(false)
  }, [])
  /* The button is authoritative. Collapsing while the pointer is still over the
     rail would otherwise be undone on the next frame by `hovered`, so the click
     also drops the hover claim — the rail collapses under the pointer and stays
     collapsed until the pointer leaves and comes back, which is the hover
     contract the rest of the shell already has. */

  return {
    collapsed,
    hovered,
    expanded: !isRailCollapsed(collapsed, active),
    visuallyCollapsed: isRailCollapsed(collapsed, active),
    width: target,
    widthMotion,
    footprintMotion,
    onPointerEnter,
    onPointerLeave,
    onFocusCapture,
    onBlurCapture,
  }
}
