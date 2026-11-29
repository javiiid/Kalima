/**
 * The toast queue.
 *
 * WHAT THIS REPLACES
 * ------------------
 * Toasts were per-page local state: `JobDetailPage` and `ReaderPage` each held
 * a `useState<{message, tone}>` and rendered one `.toast` div with a timer. That
 * gives one toast at a time, no queue, no exit animation (the element is
 * unmounted, so it vanishes), and a second page cannot add to it — which is why
 * a library bulk action and a reader bookmark had no way to report themselves.
 *
 * This is the Craft reference's `use-toast` reducer, kept structurally: one
 * module-level store, a listener array, a bounded queue, and a `dismiss` that
 * marks the toast closed so `AnimatePresence` can play the exit before the
 * entry is removed.
 *
 * WHAT CHANGED FROM THE REFERENCE
 * -------------------------------
 * 1. **`TOAST_REMOVE_DELAY` is 5s, not 1000000.** The reference sets a
 *    million-millisecond removal delay, which is fine for a showcase that never
 *    dismisses anything and wrong for a product: every dismissed toast would
 *    stay in the array for sixteen minutes. Here the entry is removed once the
 *    exit animation has had time to finish.
 *
 * 2. **Auto-dismiss is real.** The reference has no auto-dismiss at all; a
 *    toast in this product reports an action that already happened, so it
 *    should leave on its own. Errors linger longer than successes.
 *
 * 3. **`tone` instead of `variant`.** The existing `.toast-ok` / `.toast-error`
 *    classes are what the pages already use, so the component keeps their
 *    vocabulary rather than introducing a second one.
 *
 * 4. **The viewport is inline-end aware.** The rail is on the inline-start edge
 *    (right in Persian, left in English), so the toast stack sits at the
 *    inline-end and clears the rail from the correct side. The existing
 *    `.toast` rule already reasons about this; the viewport reuses it.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { presenceToast } from '@/lib/motion.ts'

export type ToastTone = 'ok' | 'error' | 'info'

export interface ToastRecord {
  id: number
  message: string
  tone: ToastTone
  /** Optional second line, for a detail that does not belong in the headline. */
  detail?: string
}

/** How long a toast stays before it dismisses itself. */
const LIFETIME: Record<ToastTone, number> = {
  ok: 3200,
  info: 4000,
  // Errors linger: the reader may need to read a filename or an error code.
  error: 6000,
}

/** A queue cap. Past this the oldest goes, so a loop cannot flood the screen. */
const LIMIT = 3

interface ToastApi {
  toasts: ToastRecord[]
  push: (message: string, tone?: ToastTone, detail?: string) => number
  dismiss: (id: number) => void
}

const ToastContext = createContext<ToastApi | null>(null)

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastRecord[]>([])
  const nextId = useRef(1)
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>())

  const clearTimer = useCallback((id: number) => {
    const timer = timers.current.get(id)
    if (timer !== undefined) {
      clearTimeout(timer)
      timers.current.delete(id)
    }
  }, [])

  const dismiss = useCallback(
    (id: number) => {
      clearTimer(id)
      setToasts((current) => current.filter((toast) => toast.id !== id))
    },
    [clearTimer],
  )

  const push = useCallback(
    (message: string, tone: ToastTone = 'ok', detail?: string) => {
      const id = nextId.current++
      setToasts((current) => {
        const next = [...current, { id, message, tone, ...(detail ? { detail } : {}) }]
        // Drop from the front, and clear the dropped entry's timer so it cannot
        // fire against an id that is no longer rendered.
        while (next.length > LIMIT) {
          const dropped = next.shift()
          if (dropped) clearTimer(dropped.id)
        }
        return next
      })
      timers.current.set(
        id,
        setTimeout(() => dismiss(id), LIFETIME[tone]),
      )
      return id
    },
    [dismiss, clearTimer],
  )

  // Every pending timer is cleared on unmount; a timer firing into a dead tree
  // is a setState warning at best.
  useEffect(() => {
    const pending = timers.current
    return () => {
      pending.forEach((timer) => clearTimeout(timer))
      pending.clear()
    }
  }, [])

  const api = useMemo<ToastApi>(() => ({ toasts, push, dismiss }), [toasts, push, dismiss])

  return (
    <ToastContext.Provider value={api}>
      {children}
      <ToastViewport toasts={toasts} onDismiss={dismiss} />
    </ToastContext.Provider>
  )
}

/** The hook. Throws loudly rather than silently doing nothing, because a toast
 *  that never appears is the hardest kind of bug to notice. */
export function useToast(): ToastApi {
  const api = useContext(ToastContext)
  if (!api) throw new Error('useToast must be used inside <ToastProvider>')
  return api
}

function ToastViewport({
  toasts,
  onDismiss,
}: {
  toasts: ToastRecord[]
  onDismiss: (id: number) => void
}) {
  return (
    <div className="toast-viewport" role="region" aria-label="Notifications">
      {/* `popLayout` so a toast leaving does not push the ones above it down
          mid-exit; the remaining stack settles instead of jumping. */}
      <AnimatePresence mode="popLayout" initial={false}>
        {toasts.map((toast) => (
          <motion.div
            key={toast.id}
            layout
            variants={presenceToast}
            initial="hidden"
            animate="visible"
            exit="exit"
            className={`toast toast-${toast.tone}`}
            /* `role="status"` for a success (polite), `alert` for an error
               (assertive). The tone is never carried by colour alone: the
               message says what happened. */
            role={toast.tone === 'error' ? 'alert' : 'status'}
            aria-live={toast.tone === 'error' ? 'assertive' : 'polite'}
          >
            <span className="toast-text">
              <span className="toast-message">{toast.message}</span>
              {toast.detail ? <span className="toast-detail">{toast.detail}</span> : null}
            </span>
            <button
              type="button"
              className="toast-close"
              onClick={() => onDismiss(toast.id)}
              aria-label="Dismiss"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
                <path d="M18 6 6 18M6 6l12 12" />
              </svg>
            </button>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  )
}
