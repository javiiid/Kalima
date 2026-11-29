/**
 * A tooltip with the behaviour a tooltip needs and nothing else.
 *
 * WHY NOT A LIBRARY PRIMITIVE
 * ---------------------------
 * Craft uses `@radix-ui/react-tooltip`. This project has no Radix and a
 * hand-built primitive layer (`components/ui/*`), and adding a second primitive
 * system is the "competing design systems" failure `AGENTS.md` §5 forbids. What
 * Radix actually provides here is small enough to own: a delay before showing,
 * a grace period so moving between two triggers does not flicker, dismissal on
 * `Escape`, and dismissal on scroll or pointer-down.
 *
 * THE BEHAVIOUR THAT MATTERS
 * --------------------------
 *   * **Delay in, grace out.** 400ms before it appears (so a cursor crossing a
 *     toolbar does not strobe), and 120ms of grace after leaving, so moving
 *     from one icon to the next keeps it open.
 *   * **`Escape` closes it.** A tooltip that cannot be dismissed is a tooltip
 *     covering the thing you were reading.
 *   * **Never the only source of a name.** The trigger keeps its own
 *     `aria-label`; the tooltip is `role="tooltip"` and wired through
 *     `aria-describedby`, so it is a *description*, not the name. That is the
 *     difference between a tooltip and a label that only exists on hover.
 *   * **Touch shows nothing.** There is no hover, and a tap that opens a
 *     tooltip is a tap that did not do what it looked like it would.
 *
 * The tooltip is positioned with `position: fixed` and measured against the
 * trigger, so it escapes `overflow: hidden` ancestors (the rail is one).
 */
import {
  cloneElement,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { presenceFade } from '@/lib/motion.ts'

const SHOW_DELAY = 400
const HIDE_GRACE = 120

type Side = 'top' | 'bottom' | 'start' | 'end'

interface TooltipProps {
  label: ReactNode
  children: ReactElement<Record<string, unknown>>
  side?: Side
  /** Skip the delay, for a trigger whose label is genuinely needed at once. */
  instant?: boolean
}

export function Tooltip({ label, children, side = 'top', instant = false }: TooltipProps) {
  const id = useId()
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null)
  const triggerRef = useRef<HTMLElement | null>(null)
  const showTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const hideTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  const clearTimers = useCallback(() => {
    if (showTimer.current) clearTimeout(showTimer.current)
    if (hideTimer.current) clearTimeout(hideTimer.current)
  }, [])

  const show = useCallback(() => {
    clearTimers()
    showTimer.current = setTimeout(() => setOpen(true), instant ? 0 : SHOW_DELAY)
  }, [clearTimers, instant])

  const hide = useCallback(() => {
    clearTimers()
    hideTimer.current = setTimeout(() => setOpen(false), HIDE_GRACE)
  }, [clearTimers])

  // Position is measured when the tooltip opens, not while it is closed: a
  // closed tooltip has no box, and measuring on every scroll is wasted work.
  useLayoutEffect(() => {
    if (!open) return
    const el = triggerRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const gap = 8
    const next =
      side === 'top'
        ? { top: rect.top - gap, left: rect.left + rect.width / 2 }
        : side === 'bottom'
          ? { top: rect.bottom + gap, left: rect.left + rect.width / 2 }
          : side === 'start'
            ? { top: rect.top + rect.height / 2, left: rect.left - gap }
            : { top: rect.top + rect.height / 2, left: rect.right + gap }
    setPos(next)
  }, [open, side])

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    // A tooltip pinned to a fixed coordinate is wrong the moment anything
    // moves, so any scroll or pointer-down closes it rather than leaving it
    // floating over the wrong control.
    const onDismiss = () => setOpen(false)
    document.addEventListener('keydown', onKey)
    window.addEventListener('scroll', onDismiss, true)
    window.addEventListener('pointerdown', onDismiss, true)
    return () => {
      document.removeEventListener('keydown', onKey)
      window.removeEventListener('scroll', onDismiss, true)
      window.removeEventListener('pointerdown', onDismiss, true)
    }
  }, [open])

  useEffect(() => clearTimers, [clearTimers])

  const trigger = cloneElement(children, {
    ref: (node: HTMLElement | null) => {
      triggerRef.current = node
      // Preserve a ref the caller already put on the element.
      const existing = (children as unknown as { ref?: unknown }).ref
      if (typeof existing === 'function') (existing as (n: HTMLElement | null) => void)(node)
      else if (existing && typeof existing === 'object') {
        ;(existing as { current: HTMLElement | null }).current = node
      }
    },
    'aria-describedby': open ? id : undefined,
    onPointerEnter: (event: React.PointerEvent) => {
      // Touch fires pointerenter on tap; there is no hover intent to honour.
      if (event.pointerType === 'touch') return
      show()
      ;(children.props as { onPointerEnter?: (e: React.PointerEvent) => void }).onPointerEnter?.(event)
    },
    onPointerLeave: (event: React.PointerEvent) => {
      if (event.pointerType === 'touch') return
      hide()
      ;(children.props as { onPointerLeave?: (e: React.PointerEvent) => void }).onPointerLeave?.(event)
    },
    onFocus: (event: React.FocusEvent) => {
      // Keyboard focus shows it immediately: the reader has already committed
      // to the control, so the delay has nothing to protect them from.
      setOpen(true)
      ;(children.props as { onFocus?: (e: React.FocusEvent) => void }).onFocus?.(event)
    },
    onBlur: (event: React.FocusEvent) => {
      setOpen(false)
      ;(children.props as { onBlur?: (e: React.FocusEvent) => void }).onBlur?.(event)
    },
  })

  return (
    <>
      {trigger}
      <AnimatePresence>
        {open && pos ? (
          <motion.span
            id={id}
            role="tooltip"
            className="tooltip"
            data-side={side}
            variants={presenceFade}
            initial="hidden"
            animate="visible"
            exit="exit"
            style={{
              position: 'fixed',
              top: pos.top,
              left: pos.left,
              transform:
                side === 'top'
                  ? 'translate(-50%, -100%)'
                  : side === 'bottom'
                    ? 'translate(-50%, 0)'
                    : side === 'start'
                      ? 'translate(-100%, -50%)'
                      : 'translate(0, -50%)',
            }}
          >
            {label}
          </motion.span>
        ) : null}
      </AnimatePresence>
    </>
  )
}
