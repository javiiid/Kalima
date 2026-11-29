import type { ReactNode } from 'react'

/**
 * The page header: one heading, an optional sub-line, an optional action.
 *
 * ## Why this exists
 *
 * Every page hand-rolled the same three lines before this:
 *
 *   <header className="mb-6">
 *     <h1 className="text-[length:var(--text-h1)] font-extrabold tracking-tight">…</h1>
 *     <p className="mt-1 text-[length:var(--text-small)]" style={{ color: '…muted' }}>…</p>
 *   </header>
 *
 * Fourteen pages, and they had already drifted: some carried
 * `tracking-tight`, some did not; the sub-line was `mt-1` in one place and
 * `mt-2` in another; the action was `items-end` on one page and `items-center`
 * on the next. None of those is a bug on its own, and together they are why
 * the product read as fourteen pages rather than one.
 *
 * The header is also the one place DESIGN_SYSTEM.md §5.5 fixes the rhythm:
 * title → first content block is `--spacing-5`, and the title is `--text-h1`
 * at weight 800, never `--text-display` (that is the landing hero only).
 *
 * ## What it deliberately does not do
 *
 * It does not draw a card, a border or a background. A header is a heading;
 * the library and account pages carry a *band* instead, and that band is a
 * page-level decision living in their own stylesheets. Wrapping this in a
 * surface would give every page a card it did not ask for.
 *
 * It does not own the `<main>` element or the page gutter — `.page` does that,
 * and a page that is not `.page` (the landing surface) must not inherit it.
 */
export function PageHeader({
  title,
  subtitle,
  eyebrow,
  actions,
  /**
   * An id for the heading. Pages that label a region with `aria-labelledby`
   * need it; everything else can leave it out.
   */
  titleId,
}: {
  title: ReactNode
  subtitle?: ReactNode
  /** A small uppercase line above the title. Used sparingly — two pages. */
  eyebrow?: ReactNode
  /** Buttons or a status pill, aligned to the header's inline end. */
  actions?: ReactNode
  titleId?: string
}) {
  return (
    <header className="page-header">
      <div className="page-header-text">
        {eyebrow ? <p className="page-header-eyebrow">{eyebrow}</p> : null}
        <h1 id={titleId} className="page-header-title">
          {title}
        </h1>
        {subtitle ? <p className="page-header-sub">{subtitle}</p> : null}
      </div>
      {actions ? <div className="page-header-actions">{actions}</div> : null}
    </header>
  )
}
