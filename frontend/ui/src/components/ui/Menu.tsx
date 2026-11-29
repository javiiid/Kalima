/**
 * A menu surface — Craft's `DropdownMenu`, rebuilt on this project's primitives.
 *
 * WHERE THIS COMES FROM
 * ---------------------
 * The reference is `src/components/ui/dropdown-menu.tsx` in the Craft repo
 * (MIT), which is shadcn's wrapper around `@radix-ui/react-dropdown-menu`. The
 * *appearance* is ported from it almost literally:
 *
 *   content    rounded-xl | border border-white/10 | bg-card | p-1
 *              shadow-[0_8px_32px_rgba(0,0,0,0.6)] | sideOffset 4
 *              open:  fade-in-0 zoom-in-95 slide-in-from-<opposite-side>-2
 *   item       rounded-sm px-2 py-1.5 text-sm gap-2, focus:bg-white/5
 *   label      px-2 py-1.5 text-xs font-semibold text-muted-foreground
 *   separator  -mx-1 my-1 h-px
 *   shortcut   ml-auto text-xs tracking-widest opacity-60
 *
 * WHY NOT RADIX
 * -------------
 * `AGENTS.md` §5 forbids a second primitive system, and this project's
 * `components/ui/*` is hand-built on purpose (see the note at the top of
 * `Tooltip.tsx`, which made the same call for the same reason). What Radix
 * actually contributes to a menu is a bounded, well-understood list:
 *
 *   * a roving `tabIndex`, so the whole menu is one tab stop;
 *   * `ArrowUp`/`ArrowDown`/`Home`/`End` moving the highlight and wrapping;
 *   * `Escape` closing and returning focus to the trigger;
 *   * `Tab` closing (a menu is not a dialog; tabbing out of it should leave);
 *   * dismissal on a pointer-down outside the surface;
 *   * `role="menu"` / `role="menuitem"` wiring.
 *
 * That is small enough to own honestly, and owning it keeps the focus
 * behaviour in the same file as the markup that depends on it.
 *
 * WHY IT IS CONTROLLED AND ANCHORED, NOT A CLONING TRIGGER
 * --------------------------------------------------------
 * The obvious API is `trigger={<button/>}`, with the menu cloning the element
 * to attach `onClick` and `aria-expanded`. That breaks the moment the trigger
 * is *also* wrapped by `Tooltip`, which clones its child for the same reason:
 * two `cloneElement` calls on one element, and whichever runs last silently
 * wins. The account control needs both. So the trigger owns its own state and
 * passes `open`/`onOpenChange` down, and the surface positions itself against
 * an `anchorRef` instead of reaching for the trigger's DOM node.
 *
 * This is also the more honest contract: `aria-haspopup` and `aria-expanded`
 * belong on the button that has the click handler, so they are set there.
 *
 * WHAT IT DELIBERATELY DOES NOT DO
 * --------------------------------
 * No submenus, no checkbox items, no typeahead. Nothing in this product asks
 * for them, and an unused branch in a focus manager is a bug waiting for a
 * caller. Add them when a caller needs them.
 *
 * POSITIONING
 * -----------
 * `position: fixed`, measured against the anchor when it opens, so the surface
 * escapes the rail's `overflow: hidden` — the same reason `Tooltip` does it.
 * The side is chosen by the caller (`bottom` for a header control, `top` for
 * the rail footer), and the horizontal edge follows the document direction, so
 * the menu lines up with its anchor in both RTL and LTR without a second code
 * path.
 */
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { presenceSlideDown, presenceSlideUp } from '@/lib/motion.ts'

/** Which edge the surface opens from. `top` = it grows upward. */
export type MenuSide = 'top' | 'bottom'

/**
 * The narrowest a menu may be, in px.
 *
 * Kept as a number here and mirrored by `.menu-surface`'s `min-width` in
 * `motion.css`, because the viewport clamp needs the real width before the
 * surface has rendered. A caller that widens the menu with a class must raise
 * this too, or the clamp will let it run off the edge.
 */
const MIN_WIDTH = 192

interface MenuProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** The element the surface is positioned against. */
  anchorRef: RefObject<HTMLElement | null>
  children: ReactNode
  side?: MenuSide
  /** Accessible name for the menu surface itself. */
  label: string
  /** `start` lines the menu up with the anchor's reading-start edge. */
  align?: 'start' | 'end'
  /** A class for the surface, for a caller that needs a width. */
  className?: string
  /**
   * The surface's minimum width in px, if the caller widens it beyond the
   * default. The viewport clamp needs the real width before the surface has
   * rendered, so a caller that widens the menu must say so here.
   */
  minWidth?: number
}

/** Every focusable item inside the surface, in DOM order. */
function items(root: HTMLElement | null): HTMLElement[] {
  if (!root) return []
  return Array.from(
    root.querySelectorAll<HTMLElement>('[role="menuitem"], [role="menuitemradio"]'),
  ).filter((node) => node.getAttribute('aria-disabled') !== 'true')
}

export function Menu({
  open,
  onOpenChange,
  anchorRef,
  children,
  side = 'bottom',
  align = 'start',
  label,
  className,
  minWidth = MIN_WIDTH,
}: MenuProps) {
  const id = useId()
  const [pos, setPos] = useState<{
    top?: number
    bottom?: number
    left: number
    width: number
  } | null>(null)
  const surfaceRef = useRef<HTMLDivElement | null>(null)

  const close = useCallback(
    (refocus = false) => {
      onOpenChange(false)
      if (refocus) anchorRef.current?.focus()
    },
    [onOpenChange, anchorRef],
  )

  /**
   * Measured on open, not on every render: a closed menu has no box, and the
   * anchor only moves when the layout does — which closes the menu anyway.
   *
   * The upward case anchors with `bottom`, not `top` plus a `translateY(-100%)`
   * transform. The surface's height is not known before it renders, and a
   * transform would be overwritten by the presence variant's own `y` animation
   * (motion owns `transform`). Anchoring the bottom edge needs neither.
   */
  useLayoutEffect(() => {
    if (!open) return
    const el = anchorRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const gap = 4
    const width = rect.width
    // The document direction decides which edge "start" means, so the menu
    // lines up with its anchor in Persian and in English without a branch at
    // the call site.
    const rtl = getComputedStyle(el).direction === 'rtl'
    const startEdge = rtl ? rect.right - width : rect.left
    const endEdge = rtl ? rect.left : rect.right - width
    let left = align === 'start' ? startEdge : endEdge

    /* Clamp to the viewport. The rail sits on the inline-end edge, so a menu
       that is wider than its trigger and aligned to the trigger's start edge
       pushes past the screen edge in LTR — measured here at 1280px, where a
       16rem menu on a 15rem rail ran 32px off the right. A menu that is half
       off-screen is a menu with unclickable rows. */
    const margin = 8
    const menuWidth = Math.max(width, minWidth)
    const maxLeft = window.innerWidth - menuWidth - margin
    left = Math.min(Math.max(left, margin), Math.max(margin, maxLeft))

    setPos(
      side === 'top'
        ? { bottom: window.innerHeight - rect.top + gap, left, width }
        : { top: rect.bottom + gap, left, width },
    )
  }, [open, side, align, anchorRef, minWidth])

  // Move focus into the menu when it opens, so a keyboard user lands on the
  // first item rather than back at the top of the document.
  useEffect(() => {
    if (!open) return
    items(surfaceRef.current)[0]?.focus()
  }, [open])

  useEffect(() => {
    if (!open) return

    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node
      if (surfaceRef.current?.contains(target)) return
      if (anchorRef.current?.contains(target)) return
      onOpenChange(false)
    }

    const onKeyDown = (event: KeyboardEvent) => {
      const root = surfaceRef.current
      if (!root) return
      const list = items(root)
      const current = list.indexOf(document.activeElement as HTMLElement)

      switch (event.key) {
        case 'Escape':
          event.preventDefault()
          event.stopPropagation()
          close(true)
          return
        case 'Tab':
          // A menu is not a dialog. Tabbing out of it should leave, not trap.
          onOpenChange(false)
          return
        case 'ArrowDown':
          event.preventDefault()
          list[(current + 1) % list.length]?.focus()
          return
        case 'ArrowUp':
          event.preventDefault()
          list[(current - 1 + list.length) % list.length]?.focus()
          return
        case 'Home':
          event.preventDefault()
          list[0]?.focus()
          return
        case 'End':
          event.preventDefault()
          list[list.length - 1]?.focus()
          return
        default:
      }
    }

    // A surface pinned to a fixed coordinate is wrong the moment the page
    // moves, so any scroll closes it rather than leaving it floating.
    const onScroll = () => onOpenChange(false)

    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', onScroll)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onScroll)
    }
  }, [open, close, onOpenChange, anchorRef])

  return (
    <AnimatePresence>
      {open && pos ? (
        <motion.div
          id={id}
          ref={surfaceRef}
          role="menu"
          aria-label={label}
          className={`menu-surface${className ? ` ${className}` : ''}`}
          data-side={side}
          variants={side === 'top' ? presenceSlideUp : presenceSlideDown}
          initial="hidden"
          animate="visible"
          exit="exit"
          style={{
            position: 'fixed',
            ...(pos.top !== undefined ? { top: pos.top } : { bottom: pos.bottom }),
            left: pos.left,
            width: pos.width,
          }}
        >
          {children}
        </motion.div>
      ) : null}
    </AnimatePresence>
  )
}

/** A section label. Craft's `DropdownMenuLabel`. */
export function MenuLabel({ children }: { children: ReactNode }) {
  return <div className="menu-label">{children}</div>
}

/** A hairline between groups. Craft's `DropdownMenuSeparator`. */
export function MenuSeparator() {
  return <div className="menu-separator" role="separator" />
}

/** The trailing hint on an item. Craft's `DropdownMenuShortcut`. */
export function MenuShortcut({ children }: { children: ReactNode }) {
  return <span className="menu-shortcut">{children}</span>
}

interface MenuItemProps {
  children: ReactNode
  onSelect: () => void
  /** Renders in the destructive colour, for sign-out. */
  destructive?: boolean
  /** Trailing hint text, right-aligned. */
  shortcut?: ReactNode
}

/**
 * A menu row.
 *
 * `role="menuitem"` with `tabIndex={-1}`: the menu itself is one tab stop and
 * the arrow keys move within it, which is the contract a menu announces. Making
 * every row a tab stop would put six of them in the tab order of a page.
 */
export function MenuItem({ children, onSelect, destructive, shortcut }: MenuItemProps) {
  return (
    <button
      type="button"
      role="menuitem"
      tabIndex={-1}
      className={`menu-item${destructive ? ' menu-item-destructive' : ''}`}
      onClick={onSelect}
    >
      {children}
      {shortcut ? <MenuShortcut>{shortcut}</MenuShortcut> : null}
    </button>
  )
}

interface MenuRadioItemProps {
  children: ReactNode
  selected: boolean
  onSelect: () => void
}

/**
 * A menu row that states which of a set is current — the theme and language
 * choices.
 *
 * `role="menuitemradio"` with `aria-checked`, and a check mark as well as the
 * fill: status is never carried by colour alone (`AGENTS.md` §4).
 */
export function MenuRadioItem({ children, selected, onSelect }: MenuRadioItemProps) {
  return (
    <button
      type="button"
      role="menuitemradio"
      aria-checked={selected}
      tabIndex={-1}
      className="menu-item menu-item-radio"
      onClick={onSelect}
    >
      <span className="menu-radio-check" aria-hidden="true">
        {selected ? <CheckMark /> : null}
      </span>
      {children}
    </button>
  )
}

function CheckMark() {
  return (
    <svg
      width={14}
      height={14}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="m5 13 4 4L19 7" />
    </svg>
  )
}
