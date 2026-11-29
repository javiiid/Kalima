import { useCallback, useEffect, useId, useRef } from 'react'
import type { ReactNode } from 'react'

/**
 * A native `<dialog>` for the two destructive confirmations.
 *
 * Native rather than a div overlay because the browser already owns the focus
 * trap, the `Esc` key and the inert background. The page owns the copy and the
 * action; this owns only the mechanics.
 *
 * ## The exit animation
 *
 * A native dialog has no exit: `close()` removes it from the top layer on the
 * same frame, so the panel disappears rather than leaving. The entrance was
 * already animated (`jbt-scale-in` in `tokens.css`), which made the asymmetry
 * obvious -- a dialog that arrives and then blinks out.
 *
 * The fix is the Web Animations API: `close()` is deferred until the exit
 * animation resolves. It is done here rather than with `AnimatePresence`
 * because the element is in the browser's top layer, not in React's tree, so a
 * library exit would unmount the React child while the native dialog was still
 * painted -- the panel would freeze mid-animation.
 *
 * `prefers-reduced-motion` skips the wait entirely: the dialog closes on the
 * same frame, which is the correct behaviour for a reader who asked for
 * stillness. A rejected `animate()` (an old engine) also closes immediately,
 * so this can never trap a dialog open.
 */
interface ConfirmDialogProps {
  open: boolean
  title: string
  children: ReactNode
  confirmLabel: string
  cancelLabel: string
  onConfirm: () => void
  onCancel: () => void
  danger?: boolean | undefined
  confirmDisabled?: boolean | undefined
  busy?: boolean | undefined
}

export function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel,
  cancelLabel,
  onConfirm,
  onCancel,
  danger,
  confirmDisabled,
  busy,
}: ConfirmDialogProps) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  // Guards against a second close request landing while the exit is playing.
  const closing = useRef(false)

  const close = useCallback(() => {
    const dialog = ref.current
    if (!dialog || !dialog.open || closing.current) return

    const still =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches

    if (still || typeof dialog.animate !== 'function') {
      dialog.close()
      return
    }

    closing.current = true
    const animation = dialog.animate(
      [
        { opacity: 1, transform: 'scale(1) translateY(0)' },
        { opacity: 0, transform: 'scale(0.97) translateY(4px)' },
      ],
      { duration: 150, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'forwards' },
    )
    animation.finished
      .then(() => dialog.close())
      .catch(() => dialog.close())
      .finally(() => {
        closing.current = false
      })
  }, [])

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) close()
  }, [open, close])

  return (
    <dialog
      ref={ref}
      className="confirm-dialog"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault()
        onCancel()
      }}
      onClose={() => {
        if (open) onCancel()
      }}
    >
      <h2 id={titleId} className="confirm-dialog-title">
        {title}
      </h2>
      <div className="confirm-dialog-body">{children}</div>
      <div className="confirm-dialog-actions">
        <button type="button" className="btn btn-ghost" onClick={onCancel} disabled={busy}>
          {cancelLabel}
        </button>
        <button
          type="button"
          className={danger ? 'btn btn-danger' : 'btn btn-primary'}
          onClick={onConfirm}
          disabled={confirmDisabled || busy}
        >
          {confirmLabel}
        </button>
      </div>
    </dialog>
  )
}
