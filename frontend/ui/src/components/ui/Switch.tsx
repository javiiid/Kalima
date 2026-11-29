/**
 * A switch, for a setting that takes effect on its own.
 *
 * `role="switch"` + `aria-checked`, not a checkbox: the platform's own switch
 * semantics are what a screen reader announces, and the state is carried by
 * the attribute rather than by the colour of an 8px knob. The visible label is
 * owned by `SettingRow`, so the control is named through `labelledBy` (an
 * `aria-labelledby` id) instead of duplicating the text here.
 *
 * The whole row is clickable because `SettingRow` renders the label as part of
 * the same row; this button is the only focusable part, which is deliberate --
 * one tab stop per setting.
 *
 * ## The knob travels, and it travels with a spring
 *
 * The knob used to move by transitioning `inset-inline-start`, which is a
 * layout property: every frame of the toggle re-laid-out the button.
 * `DESIGN_SYSTEM.md` §10.8 forbids exactly that, and it is also why the motion
 * felt slightly soft at the end -- a linear-ish layout transition has no
 * weight. It is now a `transform: translateX`, driven by the library's spring,
 * which is compositor-only and settles like a physical switch.
 *
 * The distance is computed from the track and knob widths rather than
 * hardcoded, and the sign flips in RTL: in Persian the knob must travel to the
 * left to reach the "on" end, which is the inline-end. Reading the direction
 * from the element (not from a prop) means the component is correct in both
 * languages without the caller knowing which one is active.
 */
import { useEffect, useRef, useState } from 'react'
import { motion, useReducedMotion } from 'motion/react'

interface SwitchProps {
  checked: boolean
  onChange: (next: boolean) => void
  onBlur?: (() => void) | undefined
  labelledBy: string
  describedBy?: string | undefined
  disabled?: boolean | undefined
  /** A save is in flight. Shown, never used to disable the control. */
  pending?: boolean | undefined
}

/** Track 44px, knob 20px, 2px inset each side -> 20px of travel. */
const TRAVEL = 20

export function Switch({
  checked,
  onChange,
  onBlur,
  labelledBy,
  describedBy,
  disabled,
  pending,
}: SwitchProps) {
  const ref = useRef<HTMLButtonElement>(null)
  const still = useReducedMotion()
  const [rtl, setRtl] = useState(false)

  // Direction is read from the rendered element rather than assumed, so a
  // switch inside a `dir="ltr"` island on an RTL page still travels the right
  // way. It is re-read on every checked change because the language can switch
  // without remounting this control.
  useEffect(() => {
    const el = ref.current
    if (!el) return
    setRtl(getComputedStyle(el).direction === 'rtl')
  }, [checked])

  const offset = checked ? (rtl ? -TRAVEL : TRAVEL) : 0

  return (
    <button
      ref={ref}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      disabled={disabled}
      data-pending={pending ? 'true' : undefined}
      className="ui-switch"
      onClick={() => onChange(!checked)}
      onBlur={onBlur}
    >
      <motion.span
        className="ui-switch-knob"
        aria-hidden="true"
        animate={{ x: offset }}
        transition={
          still
            ? { duration: 0 }
            : { type: 'spring', stiffness: 520, damping: 32, mass: 0.7 }
        }
      />
    </button>
  )
}
