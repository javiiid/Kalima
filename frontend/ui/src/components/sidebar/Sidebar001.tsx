/**
 * Sidebar001 — the navigation rail, ported from the supplied reference.
 *
 * WHAT THIS IS
 * ------------
 * A near-verbatim port of the `Sidebar001` component set: the same provider
 * pair (`EffectsProvider` / `HoverProvider`), the same scroll-to-active hook,
 * the same hover highlight, the same item / separator / group / section /
 * content / header / footer split, and the same pointer-driven resize. The
 * spring values, the opacity choreography, the horizontal lift and the
 * `layoutId` active bar are the reference's own numbers, not re-tuned.
 *
 * WHAT CHANGED, AND WHY
 * ---------------------
 * 1. **Logical properties instead of `left` / `right`.** Kalima is RTL by
 *    default and the rail sits on the inline-start edge — the right in Persian,
 *    the left in English. The reference is written in physical coordinates, so
 *    a literal copy would put the tick marks, the active bar and the resize
 *    handle on the wrong edge in the product's default language. Every
 *    `left`/`right`/`ml`/`pl` here is the inline-start equivalent, which
 *    reproduces the reference exactly in LTR and mirrors correctly in RTL.
 *    The resize delta is direction-aware for the same reason.
 *
 * 2. **Colour comes from Kalima's tokens, through `sidebar.css`.** The
 *    reference names `bg-accent/50`, `bg-accent-pro` and `bg-foreground/30`,
 *    which are shadcn-style role names this project does not have. Each maps to
 *    the semantic token that already carries that job (`--color-primary-subtle`
 *    for the wash, `--color-primary` for the bar, `--color-text-primary` for the
 *    hairlines). No hex, no Tailwind colour utilities — the repo's rule.
 *
 * 3. **The resting opacity floor is raised from 0.55 to 0.72** (and the
 *    dimmed-on-hover step from 0.30 to 0.60). At the reference's values the
 *    label measures ~2.9:1 against the ivory surface, which fails WCAG AA, and
 *    this project enforces AA by test. The choreography is unchanged — a quiet
 *    list that lifts one row to full strength — but the quiet end is readable.
 *
 * 4. **`<Link>` instead of `<a href>`.** A plain anchor reloads the whole app
 *    and drops the warm React Query cache; `frontend/AGENTS.md` requires the
 *    router link for internal routes.
 *
 * 5. **The resize handle is a real separator.** The reference's handle is a
 *    bare `div` with pointer listeners, so it cannot be reached or operated
 *    from the keyboard. It is now `role="separator"` with arrow-key support.
 *
 * 6. **`Sidebar001Item` takes an optional `icon`.** Kalima's destinations all
 *    carry one and dropping them would lose product identity. Omitted, the item
 *    renders exactly as the reference does.
 *
 * NOT CHANGED: the spring constants, the `layoutId`, the `AnimatePresence`
 * expand/collapse, the chevron rotation, the idle-callback scroll, the
 * localStorage effects key, and the 160 / 240 / 400 width bounds.
 */
import * as React from 'react'
import {
  createContext,
  memo,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react'
import { Link } from 'react-router-dom'
import { motion, AnimatePresence, MotionConfig } from 'motion/react'
import { ChevronRight } from 'lucide-react'

const MotionChevron = motion.create(ChevronRight)

/** The reference's own key, kept verbatim so the preference survives the port. */
const EFFECTS_KEY = 'sidebar-001-effects'

/** Joined class names. The reference imports `cn` from shadcn's `lib/utils`;
 *  this project has no such module and one call site does not justify `clsx`. */
function cn(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ')
}

/**
 * Whether the app's own "animations off" switch is on.
 *
 * `useMotion` writes `data-motion` onto `<html>` and `ui.css` collapses every
 * duration to 0.01ms from it. The reference's effects flag is a second,
 * sidebar-local switch; this makes the global one able to turn the sidebar's
 * effects off too, so a reader who has already asked for no motion is not asked
 * again.
 */
function globalMotionOff(): boolean {
  if (typeof document === 'undefined') return false
  return document.documentElement.dataset.motion === 'off'
}

// ─── Effects context ──────────────────────────────────────────────────────────

const EffectsContext = createContext<{ enabled: boolean; toggle: () => void }>({
  enabled: true,
  toggle: () => {},
})

function EffectsProvider({
  children,
  defaultEnabled = true,
}: {
  children: React.ReactNode
  defaultEnabled?: boolean
}) {
  const [enabled, setEnabled] = useState(() => {
    if (typeof window === 'undefined') return defaultEnabled
    try {
      const stored = localStorage.getItem(EFFECTS_KEY)
      if (stored !== null) return stored === 'true'
    } catch {
      // Private mode: fall through to the default for this visit.
    }
    return defaultEnabled && !globalMotionOff()
  })

  const toggle = useCallback(() => {
    setEnabled((prev) => {
      const next = !prev
      try {
        localStorage.setItem(EFFECTS_KEY, String(next))
      } catch {
        // Private mode: the choice lives in memory for this visit.
      }
      return next
    })
  }, [])

  const value = useMemo(() => ({ enabled, toggle }), [enabled, toggle])
  return <EffectsContext.Provider value={value}>{children}</EffectsContext.Provider>
}

export function useSidebar001Effects() {
  return useContext(EffectsContext)
}

// ─── Hover context ────────────────────────────────────────────────────────────

/**
 * The hovered row's box, measured from the scroll container.
 *
 * `inlineStart` rather than `left`: it is the distance from the container's
 * inline-start edge, which is the right-hand edge in RTL. The highlight spans
 * from there to the inline-end edge, so one number describes the box in both
 * directions.
 */
interface HoverRect {
  top: number
  height: number
  inlineStart: number
}

const HoverContext = createContext<{
  hovered: string | null
  hoverRect: HoverRect | null
  containerRef: React.RefObject<HTMLDivElement | null>
  setHovered: (id: string | null, rect?: HoverRect | null) => void
}>({
  hovered: null,
  hoverRect: null,
  containerRef: { current: null },
  setHovered: () => {},
})

function HoverProvider({
  children,
  containerRef,
}: {
  children: React.ReactNode
  containerRef: React.RefObject<HTMLDivElement | null>
}) {
  const [hovered, setHoveredId] = useState<string | null>(null)
  const [hoverRect, setHoverRect] = useState<HoverRect | null>(null)

  const setHovered = useCallback((id: string | null, rect?: HoverRect | null) => {
    setHoveredId(id)
    setHoverRect(rect ?? null)
  }, [])

  const value = useMemo(
    () => ({ hovered, hoverRect, containerRef, setHovered }),
    [hovered, hoverRect, containerRef, setHovered],
  )

  return <HoverContext.Provider value={value}>{children}</HoverContext.Provider>
}

/**
 * Measures an element's box relative to the scroll container, in inline terms.
 *
 * `getComputedStyle(...).direction` is read per measurement rather than cached:
 * the language switch flips `dir` on `<html>` without remounting the rail, and a
 * cached direction would leave the highlight on the wrong edge until reload.
 */
function measure(el: HTMLElement, container: HTMLElement): HoverRect {
  const elRect = el.getBoundingClientRect()
  const containerRect = container.getBoundingClientRect()
  const rtl = getComputedStyle(container).direction === 'rtl'
  return {
    top: elRect.top - containerRect.top,
    height: elRect.height,
    inlineStart: rtl
      ? containerRect.right - elRect.right
      : elRect.left - containerRect.left,
  }
}

// ─── Scroll to active ─────────────────────────────────────────────────────────

function useScrollToActive(active: boolean) {
  const ref = useRef<HTMLDivElement>(null)
  const scrolled = useRef(false)

  useEffect(() => {
    if (!active || scrolled.current || !ref.current) return
    scrolled.current = true
    const el = ref.current
    const schedule =
      typeof requestIdleCallback !== 'undefined'
        ? (cb: () => void) => requestIdleCallback(cb)
        : (cb: () => void) => setTimeout(cb, 100)
    const cancel =
      typeof cancelIdleCallback !== 'undefined' ? cancelIdleCallback : clearTimeout
    const id = schedule(() => {
      const viewport = el.closest('[data-scroll-viewport]')
      if (!(viewport instanceof HTMLElement)) return
      const vpRect = viewport.getBoundingClientRect()
      const elRect = el.getBoundingClientRect()
      const offset = elRect.top - vpRect.top - vpRect.height / 2 + elRect.height / 2
      if (Math.abs(offset) > 40) viewport.scrollBy({ top: offset, behavior: 'smooth' })
    })
    return () => cancel(id as number)
  }, [active])

  useEffect(() => {
    if (!active) scrolled.current = false
  }, [active])

  return ref
}

// ─── HoverHighlight ───────────────────────────────────────────────────────────

function HoverHighlight() {
  const { hoverRect, hovered } = useContext(HoverContext)
  const { enabled } = useContext(EffectsContext)

  return (
    <AnimatePresence>
      {enabled && hovered && hoverRect && (
        <motion.div
          key="sb001-hover-bg"
          className="sb-hover pointer-events-none absolute z-0 rounded-md"
          style={{ insetInlineEnd: 0 }}
          initial={false}
          animate={{
            top: hoverRect.top + 2,
            height: hoverRect.height - 4,
            insetInlineStart: hoverRect.inlineStart,
            opacity: 1,
          }}
          exit={{ opacity: 0 }}
          transition={{ type: 'spring', stiffness: 300, damping: 30 }}
        />
      )}
    </AnimatePresence>
  )
}

// ─── Sidebar001Item ───────────────────────────────────────────────────────────

export interface Sidebar001ItemProps {
  href: string
  label: React.ReactNode
  isActive: boolean
  isNew?: boolean | undefined
  /** Kalima extension: the destination's glyph. Omitted, the item is text-only
   *  exactly as the reference draws it. */
  icon?: React.ReactNode | undefined
  className?: string | undefined
  onClick?: React.MouseEventHandler<HTMLAnchorElement> | undefined
}

/**
 * One destination.
 *
 * The exported name is a `function` declaration and the `memo` sits one level
 * in, rather than `export const X = memo(...)`. Vite's Fast Refresh refuses a
 * module that exports a component *and* a plain value, and a `const` holding a
 * memo reads as the latter: `tests/fast-refresh.test.ts` fails on it, and in
 * the browser every save reloads the page instead of hot-swapping the rail.
 * The memo still guards the row's own subtree, which is what the reference's
 * `memo` was for.
 */
export function Sidebar001Item(props: Sidebar001ItemProps) {
  return <Sidebar001ItemRow {...props} />
}

const Sidebar001ItemRow = memo(function Sidebar001ItemRow({
  href,
  label,
  isActive,
  isNew,
  icon,
  className,
  onClick,
}: Sidebar001ItemProps) {
  const { hovered, setHovered, containerRef } = useContext(HoverContext)
  const isHovered = hovered === href
  const itemRef = useScrollToActive(isActive)

  /* The reference's choreography, with its floor raised so the quiet end still
     clears AA (see the file header, point 3). */
  const opacity = isActive ? 1 : hovered !== null ? (isHovered ? 1 : 0.6) : 0.72
  const x = isActive ? 8 : isHovered ? 6 : 0

  return (
    <div className="relative">
      {isActive && (
        <motion.span
          layoutId="sb001-active-bar"
          className="sb-active-bar pointer-events-none absolute start-[4px] top-1/2 z-10 h-[1.8px] -translate-y-1/2 rounded-full"
          animate={{ width: 23 }}
          transition={{ type: 'spring', stiffness: 800, damping: 40 }}
        />
      )}

      <motion.span
        className="sb-tick-strong pointer-events-none absolute start-0 top-1/2 h-px -translate-y-1/2"
        animate={{ width: isActive ? 0 : isHovered ? 26 : 18 }}
        transition={{ type: 'spring', stiffness: 600, damping: 30 }}
      />
      <motion.span className="sb-tick pointer-events-none absolute top-1/4 h-px w-[13px] start-0" />
      <motion.span className="sb-tick pointer-events-none absolute top-0 h-px w-[16px] start-0" />
      <motion.span className="sb-tick pointer-events-none absolute top-3/4 h-px w-[13px] start-0" />

      <motion.div
        ref={itemRef}
        animate={{ opacity, x }}
        transition={{ type: 'spring', stiffness: 700, damping: 30 }}
        /* `inline-start`, not `left`. The row lifts 6–8px toward its reading
           direction, so the transform has to grow from the edge it is
           anchored to. `left center` is a *physical* origin: in RTL the row
           would scale out of its far corner and appear to slide the wrong way.
           The logical keyword resolves per direction with no JS. */
        style={{ transformOrigin: 'inline-start center' }}
      >
        <Link
          to={href}
          onClick={onClick}
          /* The active bar is a picture; this is the state. Without it the
             current page is carried by colour and position alone, which a
             screen reader never hears and which `DESIGN_SYSTEM.md` §9 rules
             out. `NavLink` used to set this for the rail; the item owns its
             own link now, so it sets it itself. */
          aria-current={isActive ? 'page' : undefined}
          onMouseEnter={() => {
            const el = itemRef.current
            const container = containerRef.current
            if (el && container) {
              setHovered(href, measure(el, container))
            } else {
              setHovered(href)
            }
          }}
          onMouseLeave={() => setHovered(null)}
          className={cn(
            'sb-item relative flex items-center gap-2 ms-2 ps-4 py-1.5 text-sm select-none',
            className,
          )}
        >
          {icon && (
            <span className="sb-item-icon relative z-1 shrink-0" aria-hidden="true">
              {icon}
            </span>
          )}
          {/* No `dir` override here: the label is Persian in the Persian UI and
              Latin in the English one, so it must inherit the document's
              direction — a forced `ltr` would render a Persian label backwards.
              The `truncate`-in-RTL hazard AGENTS.md records is about Latin text
              inside an RTL line, which this is not. */}
          <span className="sb-item-label relative z-1 truncate">{label}</span>
          {isNew && <span className="sb-new size-1.5 shrink-0 rounded-full" />}
        </Link>
      </motion.div>
    </div>
  )
})

// ─── Sidebar001Separator ──────────────────────────────────────────────────────

export function Sidebar001Separator({
  children,
  className,
}: {
  children?: React.ReactNode
  className?: string | undefined
}) {
  return (
    <div className={cn('sb-separator mt-2 px-0 py-3.5 text-sm font-medium', className)}>
      {children}
    </div>
  )
}

// ─── Sidebar001Group ──────────────────────────────────────────────────────────

export interface Sidebar001GroupProps {
  label: React.ReactNode
  children: React.ReactNode
  defaultOpen?: boolean
  icon?: React.ReactNode
  className?: string | undefined
}

/**
 * An expandable group.
 *
 * Kalima's information architecture is flat — seven peer destinations, no
 * parent/child relation between them (`DESIGN_SYSTEM.md` §7.1) — so the shipped
 * rail does not use this. It is kept whole rather than trimmed because it is
 * part of the reference's contract, and because the `[PROPOSED]` IA in §7.2
 * would need it the day it is adopted.
 */
export function Sidebar001Group({
  label,
  children,
  defaultOpen = false,
  icon,
  className,
}: Sidebar001GroupProps) {
  const [isOpen, setIsOpen] = useState(defaultOpen)
  const id = useId()
  const { setHovered, containerRef } = useContext(HoverContext)
  const buttonRef = useRef<HTMLButtonElement>(null)

  const handleMouseEnter = useCallback(() => {
    const el = buttonRef.current
    const container = containerRef.current
    if (el && container) {
      setHovered(id, measure(el, container))
    } else {
      setHovered(id)
    }
  }, [id, setHovered, containerRef])

  const handleMouseLeave = useCallback(() => {
    setHovered(null)
  }, [setHovered])

  return (
    <div className={cn('flex flex-col', className)}>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setIsOpen((v) => !v)}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        aria-expanded={isOpen}
        className="sb-group-trigger relative z-1 flex w-full items-center gap-1.5 py-1.5 pe-2 text-start select-none"
      >
        {icon ? (
          <>
            <span className="sb-group-icon shrink-0 [&_svg]:size-3.5">{icon}</span>
            <span className="sb-group-label flex-1 text-sm">{label}</span>
            <MotionChevron
              size={14}
              strokeWidth={2.5}
              className="sb-chevron me-1 shrink-0"
              animate={{ rotate: isOpen ? 90 : 0 }}
              transition={{ type: 'spring', stiffness: 500, damping: 30 }}
            />
          </>
        ) : (
          <>
            <MotionChevron
              size={11}
              strokeWidth={2.5}
              className="sb-chevron shrink-0"
              animate={{ rotate: isOpen ? 90 : 0 }}
              transition={{ type: 'spring', stiffness: 500, damping: 30 }}
            />
            <span className="sb-group-label text-sm">{label}</span>
          </>
        )}
      </button>

      <AnimatePresence initial={false}>
        {isOpen && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 420, damping: 34 }}
            style={{ overflow: 'hidden' }}
          >
            <div className="flex flex-col ps-3">{children}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

// ─── Sidebar001Section ────────────────────────────────────────────────────────

export function Sidebar001Section({
  label,
  children,
  className,
}: {
  label?: React.ReactNode
  children: React.ReactNode
  className?: string | undefined
}) {
  return (
    <div className={cn('flex flex-col', className)}>
      {label && <Sidebar001Separator>{label}</Sidebar001Separator>}
      {children}
    </div>
  )
}

// ─── Sidebar001Content ────────────────────────────────────────────────────────

export function Sidebar001Content({
  children,
  className,
}: {
  children: React.ReactNode
  className?: string | undefined
}) {
  const containerRef = useContext(HoverContext).containerRef

  return (
    <div className={cn('no-scrollbar flex-1 overflow-y-auto py-4', className)} data-scroll-viewport>
      <div ref={containerRef} className="relative px-1">
        <HoverHighlight />
        {children}
      </div>
    </div>
  )
}

// ─── Sidebar001 (with resize) ─────────────────────────────────────────────────

export interface Sidebar001Props {
  children: React.ReactNode
  className?: string | undefined
  defaultEffectsEnabled?: boolean | undefined
  /** Initial width in px. Default: 240 */
  defaultWidth?: number | undefined
  /** Min resize width in px. Default: 160 */
  minWidth?: number | undefined
  /** Max resize width in px. Default: 400 */
  maxWidth?: number | undefined
  /** Accessible name for the resize handle. */
  resizeLabel?: string | undefined
}

const DEFAULT_WIDTH = 240
const MIN_WIDTH = 160
const MAX_WIDTH = 400
/** One arrow-key step. 16px is two spacing steps, small enough to land on a
 *  width you meant and large enough not to need twenty presses. */
const KEY_STEP = 16

export function Sidebar001({
  children,
  className,
  defaultEffectsEnabled = true,
  defaultWidth = DEFAULT_WIDTH,
  minWidth = MIN_WIDTH,
  maxWidth = MAX_WIDTH,
  resizeLabel,
}: Sidebar001Props) {
  const containerRef = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(defaultWidth)
  const dragging = useRef(false)
  const startX = useRef(0)
  const startW = useRef(0)

  /**
   * The rail is resizable, so the content offset cannot be a fixed class.
   * `--sidebar-width` is published on `<html>` and `sidebar.css` reads it for
   * `#content` above `lg`. It is only set once the width differs from the
   * default, so at 240px the shell's own `lg:ms-60` still governs and there is
   * exactly one owner of the offset at a time.
   */
  useEffect(() => {
    const root = document.documentElement
    if (width === defaultWidth) {
      root.style.removeProperty('--sidebar-width')
      return
    }
    root.style.setProperty('--sidebar-width', `${width}px`)
    return () => {
      root.style.removeProperty('--sidebar-width')
    }
  }, [width, defaultWidth])

  const clamp = useCallback(
    (next: number) => Math.min(maxWidth, Math.max(minWidth, next)),
    [minWidth, maxWidth],
  )

  /** +1 in LTR, -1 in RTL: the rail is on the inline-start edge, so widening it
   *  means dragging away from that edge, which is the other direction. */
  const directionSign = useCallback((): number => {
    const node = containerRef.current
    if (!node) return 1
    return getComputedStyle(node).direction === 'rtl' ? -1 : 1
  }, [])

  const onPointerDown = useCallback(
    (e: React.PointerEvent) => {
      e.preventDefault()
      dragging.current = true
      startX.current = e.clientX
      startW.current = width
      e.currentTarget.setPointerCapture(e.pointerId)
    },
    [width],
  )

  const onPointerMove = useCallback(
    (e: React.PointerEvent) => {
      if (!dragging.current) return
      setWidth(clamp(startW.current + (e.clientX - startX.current) * directionSign()))
    },
    [clamp, directionSign],
  )

  const onPointerUp = useCallback((e: React.PointerEvent) => {
    dragging.current = false
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId)
    }
  }, [])

  const onKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      const forward = e.key === 'ArrowRight'
      const back = e.key === 'ArrowLeft'
      if (!forward && !back) return
      e.preventDefault()
      const step = (forward ? KEY_STEP : -KEY_STEP) * directionSign()
      setWidth((w) => clamp(w + step))
    },
    [clamp, directionSign],
  )

  return (
    <MotionConfig reducedMotion="user">
      <EffectsProvider defaultEnabled={defaultEffectsEnabled}>
        <HoverProvider containerRef={containerRef}>
          <aside
            ref={containerRef}
            /* No `relative` here. The caller decides how the rail is
               positioned (`fixed` in the app shell), and a base `relative`
               would win over the caller's `fixed` on CSS source order rather
               than on class order — which left the rail only as tall as its
               content, with the footer floating under the nav instead of
               sitting at the bottom. The resize handle is `absolute`, so the
               root still has to be a containing block; `fixed` and `relative`
               both are, and the caller supplies one of them. */
            className={cn('sb-root h-full shrink-0 flex-col', className)}
            style={{ width }}
          >
            {children}

            {/* Resize handle. `inset-inline-end` because the rail is anchored to
                the inline-start edge: the free edge is the other one. */}
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label={resizeLabel}
              aria-valuenow={width}
              aria-valuemin={minWidth}
              aria-valuemax={maxWidth}
              tabIndex={0}
              className="sb-handle group/handle absolute end-0 top-0 z-20 h-full w-1 cursor-col-resize"
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
              onKeyDown={onKeyDown}
            >
              <div className="sb-handle-line absolute end-0 top-0 h-full w-px" />
            </div>
          </aside>
        </HoverProvider>
      </EffectsProvider>
    </MotionConfig>
  )
}

// ─── Sidebar001Header ─────────────────────────────────────────────────────────

export function Sidebar001Header({
  children,
  className,
}: {
  children?: React.ReactNode
  className?: string | undefined
}) {
  return <div className={cn('shrink-0 px-3 pt-4 pb-2', className)}>{children}</div>
}

// ─── Sidebar001Footer ─────────────────────────────────────────────────────────

export function Sidebar001Footer({
  children,
  className,
}: {
  children?: React.ReactNode
  className?: string | undefined
}) {
  return <div className={cn('sb-footer shrink-0 px-3 pt-2 pb-4', className)}>{children}</div>
}

export default Sidebar001
