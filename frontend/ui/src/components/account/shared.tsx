/**
 * Pieces every account page shares (phase 1).
 *
 * The account is seven routes now; the section shell, the readout row, the
 * readiness ring and the figure tiles are the vocabulary they all speak.
 * Keeping them in one module means a route page assembles sections without
 * importing from a sibling page. The label dictionaries the panels read live
 * in `lib/accountLabels.ts` -- a component module exports components only.
 */
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { fa } from '@/lib/format'
import { useLanguage } from '@/i18n/useLanguage.ts'
import { Glyph, type GlyphName } from '@/components/Glyph'

/* ------------------------------------------------------------------ */
/* Section shell and readouts                                          */
/* ------------------------------------------------------------------ */

export function Section({
  id,
  icon,
  title,
  action,
  note,
  children,
}: {
  id: string
  icon: GlyphName
  title: string
  action?: ReactNode | undefined
  note?: string | undefined
  children: ReactNode
}) {
  return (
    <section id={id} className="surface-card acc-section p-5" aria-labelledby={`${id}-heading`}>
      <div className="acc-section-head">
        <h2 id={`${id}-heading`} className="acc-h2">
          <Glyph name={icon} size={18} />
          {title}
        </h2>
        {action}
      </div>
      {children}
      {note ? <p className="acc-note">{note}</p> : null}
    </section>
  )
}

export function Readout({ label, value }: { label: string; value: string }) {
  return (
    <div className="acc-readout">
      <span className="data-label">{label}</span>
      {/* `break-all` rather than truncate: a base URL or a token prefix that
          gets ellipsised is worse than one that wraps, because the reader cannot
          tell how much is missing. */}
      <strong className="data-value break-all" title={value}>
        {value}
      </strong>
    </div>
  )
}

/**
 * The one-line header a sub-page opens with.
 *
 * The identity band with the ring lives on the overview only; every other
 * route needs exactly one `h1` and one sentence saying what the page decides.
 */
export function PageHead({ title, note }: { title: string; note: string }) {
  return (
    <header className="acc-pagehead">
      <h1 className="acc-pagehead-title">{title}</h1>
      <p className="acc-pagehead-note">{note}</p>
    </header>
  )
}

export function ReadinessRing({ percent, caption }: { percent: number; caption: string }) {
  const { t } = useLanguage()
  const radius = 38
  const circumference = 2 * Math.PI * radius
  const offset = circumference * (1 - Math.min(100, Math.max(0, percent)) / 100)
  return (
    <div className="acc-ring-wrap">
      <svg
        className="acc-ring"
        viewBox="0 0 96 96"
        role="img"
        aria-label={t('account.readiness.aria', { percent: fa(percent) })}
      >
        <circle className="acc-ring-track" cx="48" cy="48" r={radius} fill="none" strokeWidth="7" />
        <circle
          className="acc-ring-value"
          cx="48"
          cy="48"
          r={radius}
          fill="none"
          strokeWidth="7"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          transform="rotate(-90 48 48)"
        />
        <text className="acc-ring-label" x="48" y="54">
          {t('account.ring.percent', { percent: fa(percent) })}
        </text>
      </svg>
      <span className="acc-ring-caption">{caption}</span>
    </div>
  )
}

export function Tile({
  to,
  label,
  value,
  hint,
}: {
  to: string
  label: string
  value: number
  hint: string
}) {
  return (
    <Link to={to} className="acc-tile">
      <span className="acc-tile-edge" aria-hidden="true" />
      <span className="acc-tile-label">{label}</span>
      <strong className="acc-tile-value">{fa(value)}</strong>
      <span className="acc-tile-hint">{hint}</span>
    </Link>
  )
}
