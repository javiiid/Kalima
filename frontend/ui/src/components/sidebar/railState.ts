/**
 * The rail's width state — the pure half.
 *
 * ## Where this comes from
 *
 * Ported from the RIVA project's `SidebarContext` (`riva-backup-2026-11-08-15-48/
 * frontend/components/layout/SidebarContext.tsx`), which is the reference for
 * the hover-expand interaction. RIVA keeps two separate pieces of state and
 * derives a third from them:
 *
 *     collapsed            the rail's resting state
 *     hovered              the pointer's temporary claim
 *     displayedCollapsed   collapsed && !hovered
 *
 * That derivation is the whole contract: hovering expands the resting rail
 * without ever writing a preference, and leaving drops `hovered` back to false
 * so the resting state reappears untouched. A rail that is already expanded has
 * `collapsed === false`, so `hovered` cannot change anything — hovering never
 * collapses it.
 *
 * ## Why there is no manual toggle any more
 *
 * The rail used to carry a collapse button that wrote `collapsed` to storage.
 * It is gone: the rail now rests collapsed and expands on hover, so there is no
 * second state for a button to switch to and nothing to persist. `collapsed` is
 * therefore a constant `true` rather than a stored preference, and the storage
 * helpers that used to back it are gone with the button.
 *
 * The derivation is kept exactly as RIVA has it, because `collapsed` is still
 * the thing `hovered` overrides — collapsing it to "just use hovered" would
 * make a future resting-expanded state impossible to express, and it would stop
 * the hover handlers from being a claim *about* a resting state.
 *
 * ## Why it lives in a `.ts` file
 *
 * `node --test` cannot load a `.tsx`, so the decision would be untestable if it
 * sat inside the component. `tests/rail-hover.test.ts` reads this module
 * directly. The component imports the same functions, so the test and the
 * product cannot drift.
 */

/** The rail's resting state. Always collapsed now that the toggle is gone. */
export type RailCollapsed = boolean

/**
 * The expanded width in px.
 *
 * This is Kalima's own rail width, not RIVA's 248. The rail is `w-60` (15rem =
 * 240px) today and the whole shell — the content offset, the toast inset, the
 * account menu's clamp — is built around that number. Keeping it means the
 * port changes the *interaction* without changing the resting design, which is
 * what "port the behaviour, not the dimensions" asks for.
 */
export const RAIL_WIDTH_EXPANDED = 240

/**
 * The collapsed width in px.
 *
 * RIVA's 76 is kept verbatim. It is not arbitrary: it is wide enough for a
 * 1.75rem avatar plus the rail's own inline padding, which is the widest thing
 * that has to survive the collapse.
 */
export const RAIL_WIDTH_COLLAPSED = 76

/**
 * The rail's inline padding, in px — `ps-2` on the `<aside>` that holds it.
 *
 * The panel is inset from the viewport edge by this much so the glass has
 * somewhere to breathe, which means the space the rail actually occupies is
 * the panel's width *plus* this padding. The content offset has to clear the
 * whole footprint: publishing only the panel width leaves the panel's outer
 * 8px sitting under the content's edge.
 */
export const RAIL_INSET = 8

/**
 * The width the rail should animate to.
 *
 * `collapsed && !hovered` — RIVA's `displayedCollapsed`, negated. Written as a
 * width rather than a boolean because that is what the component animates and
 * what the content offset reads.
 */
export function railWidth(collapsed: RailCollapsed, hovered: boolean): number {
  return collapsed && !hovered ? RAIL_WIDTH_COLLAPSED : RAIL_WIDTH_EXPANDED
}

/**
 * Whether the rail is visually collapsed right now.
 *
 * The same derivation as `railWidth`, in the form the label animation wants.
 * Kept as its own export so a caller never has to compare widths to answer a
 * boolean question.
 */
export function isRailCollapsed(collapsed: RailCollapsed, hovered: boolean): boolean {
  return collapsed && !hovered
}
