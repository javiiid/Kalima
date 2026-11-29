/**
 * The empty state, as a surface rather than a sentence.
 *
 * Every list in the product has three states and the middle one used to be a
 * single muted line (`<p class="empty">`). An empty page is the first page a
 * new account sees, so it has to explain the next action and look intentional.
 *
 * The illustration is drawn here, not imported: the app ships no icon package,
 * and four line drawings do not justify one. `aria-hidden` on the drawing; the
 * heading is the accessible name.
 */
import type { ReactNode } from 'react'

export type EmptyIcon = 'book' | 'monitor' | 'search' | 'spark' | 'inbox'

export interface EmptyStateProps {
  icon?: EmptyIcon
  title: string
  body?: ReactNode
  action?: ReactNode
  secondary?: ReactNode
  /** A tighter variant for an empty tab inside a populated page. */
  compact?: boolean
}

function Glyph({ name }: { name: EmptyIcon }) {
  const common = {
    width: 28,
    height: 28,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.5,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
    focusable: false,
  }
  if (name === 'monitor') {
    return (
      <svg {...common}>
        <rect x="2.5" y="3.5" width="19" height="13" rx="2" />
        <path d="M8 20.5h8M12 16.5v4" />
        <path d="m7 11 2.5-2.5 2.5 2 3-3.5" />
      </svg>
    )
  }
  if (name === 'search') {
    return (
      <svg {...common}>
        <circle cx="11" cy="11" r="8" />
        <path d="m21 21-4.3-4.3" />
      </svg>
    )
  }
  if (name === 'spark') {
    return (
      <svg {...common}>
        <path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1" />
        <circle cx="12" cy="12" r="3.2" />
      </svg>
    )
  }
  if (name === 'inbox') {
    return (
      <svg {...common}>
        <path d="m22 12-4-8H6l-4 8v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2z" />
        <path d="M2 12h5l2 3h6l2-3h5" />
      </svg>
    )
  }
  return (
    <svg {...common}>
      <path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H19a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H6.5a1 1 0 0 1 0-5H20" />
      <path d="M8 7h8M8 11h6" />
    </svg>
  )
}

export function EmptyState({
  icon = 'inbox',
  title,
  body,
  action,
  secondary,
  compact = false,
}: EmptyStateProps) {
  return (
    <div className={`empty-state${compact ? ' empty-state-compact' : ''}`}>
      <span className="empty-state-glyph" aria-hidden="true">
        <Glyph name={icon} />
      </span>
      <div className="empty-state-copy">
        <h2 className="empty-state-title">{title}</h2>
        {body ? <p className="empty-state-body">{body}</p> : null}
        {action || secondary ? (
          <div className="empty-state-actions">
            {action}
            {secondary}
          </div>
        ) : null}
      </div>
    </div>
  )
}